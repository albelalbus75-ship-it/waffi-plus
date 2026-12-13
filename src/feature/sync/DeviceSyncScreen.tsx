import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CheckCircle2,
  Copy,
  Download,
  HardDrive,
  Laptop,
  Link2,
  MonitorSmartphone,
  Power,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Language } from '../../domain/model/types';
import {
  buildFullLocalBackup,
  exportFullLocalBackupFile,
  FullLocalBackupPayload,
  FullLocalBackupSummary,
  importFullLocalBackup,
  mergeFullLocalBackup,
  parseFullLocalBackup,
} from '../../core/backup/fullLocalBackup';
import {
  DesktopSyncStatus,
  getWaffiDesktopBridge,
} from '../../core/sync/desktopSyncBridge';
import { formatDateTimeDisplay, normalizeArabicDigits } from '../../core/formatting/formatters';
import { AppButton, AppCard, AppModal } from '../../core/designsystem/components';
import { BarcodeScannerModal } from '../inventory/BarcodeScannerModal';
import { useErpData } from '../../data/local/erpStore';
import { useLedger } from '../../state/LedgerContext';

const PAIRED_DESKTOP_STORAGE_KEY = 'waffi_plus_paired_desktop_v1';
const DEVICE_ID_STORAGE_KEY = 'waffi_plus_sync_device_id_v1';

function encodeHeader(v: string): string {
  try {
    return btoa(unescape(encodeURIComponent(v || '')));
  } catch {
    return 'waffi-mobile';
  }
}

function getOrCreateAsciiDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]+$/.test(existing)) {
      return existing;
    }
    const created = `waffi_mob_${Date.now().toString(36)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return 'waffi_mob_default';
  }
}

function sanitizePairCode(raw: string): string {
  return normalizeArabicDigits(raw || '').replace(/[^0-9]/g, '');
}

interface PairedDesktopInfo {
  url: string;
  pin: string;
  deviceName: string;
  lastSyncedAt?: string;
}

type SyncTabMode = 'WIFI_PAIRING' | 'FILE_USB';

export const DeviceSyncScreen: React.FC = () => {
  const { snapshot, db, showToast } = useLedger();
  const erp = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const desktopBridge = useMemo(() => getWaffiDesktopBridge(), []);
  const isElectronDesktop = Boolean(desktopBridge?.isElectron && desktopBridge.syncStartServer);

  const [tab, setTab] = useState<SyncTabMode>('WIFI_PAIRING');
  const [roleView, setRoleView] = useState<'DESKTOP_HOST' | 'MOBILE_CLIENT'>(() =>
    isElectronDesktop ? 'DESKTOP_HOST' : 'MOBILE_CLIENT'
  );

  // Desktop Host State
  const [hostStatus, setHostStatus] = useState<DesktopSyncStatus | null>(null);
  const [selectedHostUrl, setSelectedHostUrl] = useState<string>('');
  const [hostQrDataUrl, setHostQrDataUrl] = useState<string>('');
  const [hostBusy, setHostBusy] = useState(false);

  // Mobile Client State
  const [clientUrl, setClientUrl] = useState<string>(() => {
    try {
      const raw = window.localStorage.getItem(PAIRED_DESKTOP_STORAGE_KEY);
      if (raw) return (JSON.parse(raw) as PairedDesktopInfo).url || '';
    } catch {
      // ignore storage read error
    }
    return '';
  });
  const [clientPin, setClientPin] = useState<string>(() => {
    try {
      const raw = window.localStorage.getItem(PAIRED_DESKTOP_STORAGE_KEY);
      if (raw) return (JSON.parse(raw) as PairedDesktopInfo).pin || '';
    } catch {
      // ignore
    }
    return '';
  });
  const [pairedInfo, setPairedInfo] = useState<{
    deviceName: string;
    summary: FullLocalBackupSummary | null;
    exportedAt: string | null;
  } | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    try {
      const raw = window.localStorage.getItem(PAIRED_DESKTOP_STORAGE_KEY);
      if (raw) return (JSON.parse(raw) as PairedDesktopInfo).lastSyncedAt ?? null;
    } catch {
      return null;
    }
    return null;
  });
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [clientBusy, setClientBusy] = useState(false);

  // File / USB fallback sync state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingFilePayload, setPendingFilePayload] =
    useState<FullLocalBackupPayload | null>(null);

  const localSummary = useMemo(
    () => ({
      itemsCount: erp.items.length,
      invoicesCount: erp.invoices.length,
      customersCount: erp.customers.length,
      suppliersCount: erp.suppliers.length,
      journalEntriesCount: erp.journalEntries.length,
      accountsCount: snapshot.accounts.length,
    }),
    [erp, snapshot.accounts.length]
  );

  // Refresh Desktop sync status & keep snapshot updated while host screen is open
  const refreshHostStatus = useCallback(async () => {
    if (!desktopBridge?.syncGetStatus) return;
    try {
      const st = await desktopBridge.syncGetStatus();
      setHostStatus(st);
      if (!selectedHostUrl && st.primaryUrl) {
        setSelectedHostUrl(st.primaryUrl);
      }
      if (st.running && desktopBridge.syncUpdateSnapshot) {
        await desktopBridge.syncUpdateSnapshot(buildFullLocalBackup(db));
      }
    } catch {
      // ignore if outside Electron
    }
  }, [desktopBridge, db, selectedHostUrl]);

  useEffect(() => {
    void refreshHostStatus();
  }, [refreshHostStatus]);

  // Generate QR code whenever host URL or PIN changes
  useEffect(() => {
    let active = true;
    if (!hostStatus?.running) {
      setHostQrDataUrl('');
      return;
    }
    const urlToEncode = selectedHostUrl || hostStatus.primaryUrl;
    const qrPayload = JSON.stringify({
      app: 'waffi-plus-sync',
      url: urlToEncode,
      pin: hostStatus.pin,
      device: hostStatus.deviceName,
    });
    void QRCode.toDataURL(qrPayload, {
      width: 210,
      margin: 1,
      color: { dark: '#0B3D2E', light: '#FFFFFF' },
    }).then((dataUrl) => {
      if (active) setHostQrDataUrl(dataUrl);
    });
    return () => {
      active = false;
    };
  }, [hostStatus, selectedHostUrl]);

  const handleToggleHostServer = async () => {
    if (!desktopBridge?.syncStartServer || !desktopBridge?.syncStopServer) return;
    setHostBusy(true);
    try {
      if (hostStatus?.running) {
        const next = await desktopBridge.syncStopServer();
        setHostStatus(next);
        showToast(isAr ? 'تم إيقاف خادم المزامنة المحلي' : 'Sync server stopped', 'info');
      } else {
        const snap = buildFullLocalBackup(db);
        const next = await desktopBridge.syncStartServer(snap);
        setHostStatus(next);
        setSelectedHostUrl(next.primaryUrl);
        showToast(
          isAr
            ? `تم تشغيل خادم المزامنة على الشبكة المحلية (رمز الاقتران: ${next.pin})`
            : `Sync server running (PIN: ${next.pin})`,
          'success'
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر تشغيل خادم المزامنة المحلي',
        'error'
      );
    } finally {
      setHostBusy(false);
    }
  };

  const handleRegenPin = async () => {
    if (!desktopBridge?.syncRegeneratePin) return;
    const next = await desktopBridge.syncRegeneratePin();
    setHostStatus(next);
    showToast(isAr ? `تم تجديد رمز الاقتران: ${next.pin}` : `New PIN: ${next.pin}`, 'info');
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(isAr ? `تم نسخ ${label}` : `Copied ${label}`, 'success');
    } catch {
      showToast(text, 'info');
    }
  };

  const normalizeHostUrl = (raw: string): string => {
    let trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    if (!/^https?:\/\//i.test(trimmed)) {
      trimmed = `http://${trimmed}`;
    }
    return trimmed;
  };

  const savePairedStorage = (url: string, pin: string, deviceName: string, syncedAt?: string) => {
    try {
      window.localStorage.setItem(
        PAIRED_DESKTOP_STORAGE_KEY,
        JSON.stringify({
          url,
          pin,
          deviceName,
          lastSyncedAt: syncedAt ?? lastSyncedAt ?? undefined,
        } satisfies PairedDesktopInfo)
      );
    } catch {
      // ignore
    }
  };

  const handleQrDetected = (raw: string) => {
    setQrScanOpen(false);
    try {
      const parsed = JSON.parse(raw) as {
        app?: string;
        url?: string;
        pin?: string;
        device?: string;
      };
      if (parsed.url && parsed.pin) {
        setClientUrl(parsed.url);
        setClientPin(parsed.pin);
        void handleCheckPair(parsed.url, parsed.pin);
        return;
      }
    } catch {
      // fallback if raw URL entered
    }
    setClientUrl(raw);
    showToast(isAr ? 'تم مسح العنوان، أدخل رمز الاقتران واضغط فحص الاتصال' : 'Scanned URL', 'info');
  };

  const buildSafeSyncHeaders = (pin: string, includeContentType = false): Record<string, string> => {
    const cleanPin = sanitizePairCode(pin);
    const deviceLabel = snapshot.app_settings.businessName?.trim() || getOrCreateAsciiDeviceId();
    const headers: Record<string, string> = {
      'X-Pair-Code': cleanPin,
      'X-Device-Id': encodeHeader(deviceLabel),
    };
    if (includeContentType) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  };

  const handleCheckPair = async (overrideUrl?: string, overridePin?: string) => {
    const baseUrl = normalizeHostUrl(overrideUrl ?? clientUrl);
    const pin = sanitizePairCode(overridePin ?? clientPin);
    if (!baseUrl || !pin) {
      showToast(
        isAr ? 'أدخل عنوان الكمبيوتر ورمز الاقتران (6 أرقام)' : 'Enter host URL and PIN',
        'error'
      );
      return;
    }

    setClientBusy(true);
    try {
      const resp = await fetch(`${baseUrl}/api/pair`, {
        method: 'GET',
        headers: buildSafeSyncHeaders(pin, false),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        deviceName?: string;
        summary?: FullLocalBackupSummary | null;
        exportedAt?: string | null;
      };
      if (resp.status === 401) {
        setPairedInfo(null);
        showToast(
          isAr ? 'رمز الاقتران غير صحيح، تحقق من الرمز الظاهر على شاشة الكمبيوتر' : 'Invalid PIN',
          'error'
        );
        return;
      }
      if (!resp.ok || !data.ok) {
        console.log('[Waffi Sync Pair Non-OK]', resp.status, data);
        setPairedInfo(null);
        showToast('تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي', 'error');
        return;
      }
      setClientUrl(baseUrl);
      setClientPin(pin);
      setPairedInfo({
        deviceName: data.deviceName || 'Desktop PC',
        summary: data.summary ?? null,
        exportedAt: data.exportedAt ?? null,
      });
      savePairedStorage(baseUrl, pin, data.deviceName || 'Desktop PC');
      showToast(
        isAr
          ? `تم الاقتران بنجاح بجهاز: ${data.deviceName || 'الكمبيوتر'}`
          : `Paired with ${data.deviceName}`,
        'success'
      );
    } catch (err) {
      console.log('[Waffi Sync Pair Error]', err);
      setPairedInfo(null);
      showToast('تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي', 'error');
    } finally {
      setClientBusy(false);
    }
  };

  const handleSmartTwoWaySync = async () => {
    const baseUrl = normalizeHostUrl(clientUrl);
    const pin = sanitizePairCode(clientPin);
    if (!baseUrl || !pin) {
      showToast(isAr ? 'أتمّ الاقتران أولاً' : 'Pair first', 'error');
      return;
    }

    setClientBusy(true);
    try {
      // 1. Pull desktop snapshot
      const pullResp = await fetch(`${baseUrl}/api/pull`, {
        method: 'GET',
        headers: buildSafeSyncHeaders(pin, false),
      });
      const pullData = (await pullResp.json()) as {
        ok?: boolean;
        error?: string;
        payload?: FullLocalBackupPayload;
      };
      if (!pullResp.ok || !pullData.ok || !pullData.payload) {
        console.log('[Waffi Sync Pull Non-OK]', pullResp.status, pullData);
        showToast(
          pullResp.status === 401
            ? 'رمز الاقتران غير صحيح، تحقق من الرمز وحاول مجدداً'
            : 'تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي',
          'error'
        );
        return;
      }

      // 2. Smart merge locally without deleting existing mobile records
      const mergeRes = mergeFullLocalBackup(pullData.payload, db);

      // 3. Build unified snapshot and push back to Desktop (Arabic names sent strictly inside JSON body)
      const unifiedPayload = buildFullLocalBackup(db);
      const pushResp = await fetch(`${baseUrl}/api/push`, {
        method: 'POST',
        headers: buildSafeSyncHeaders(pin, true),
        body: JSON.stringify({
          payload: unifiedPayload,
          mode: 'MERGE',
          deviceName: snapshot.app_settings.businessName || 'جوال أندرويد',
        }),
      });
      const pushData = (await pushResp.json()) as { ok?: boolean; error?: string };
      if (!pushResp.ok || !pushData.ok) {
        console.log('[Waffi Sync Push Non-OK]', pushResp.status, pushData);
        showToast('تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي', 'error');
        return;
      }

      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      savePairedStorage(baseUrl, pin, pairedInfo?.deviceName || 'Desktop', nowIso);
      showToast(
        isAr
          ? `تمت المزامنة الذكية بنجاح (+${mergeRes.addedCount} سجل جديد، ${mergeRes.updatedCount} محدّث)`
          : 'Two-way smart sync completed',
        'success'
      );
    } catch (err) {
      console.log('[Waffi Sync Two-Way Error]', err);
      showToast('تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي', 'error');
    } finally {
      setClientBusy(false);
    }
  };

  const handlePullFromDesktop = async (mode: 'MERGE' | 'REPLACE') => {
    const baseUrl = normalizeHostUrl(clientUrl);
    const pin = sanitizePairCode(clientPin);
    if (!baseUrl || !pin) return;

    setClientBusy(true);
    try {
      const resp = await fetch(`${baseUrl}/api/pull`, {
        method: 'GET',
        headers: buildSafeSyncHeaders(pin, false),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        payload?: FullLocalBackupPayload;
      };
      if (!resp.ok || !data.ok || !data.payload) {
        console.log('[Waffi Sync Pull Non-OK]', resp.status, data);
        showToast(
          resp.status === 401
            ? 'رمز الاقتران غير صحيح، تحقق من الرمز'
            : 'تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي',
          'error'
        );
        return;
      }

      if (mode === 'REPLACE') {
        const res = importFullLocalBackup(data.payload, db);
        showToast(
          isAr
            ? `تم سحب نسخة الكمبيوتر واستبدال البيانات (${res.itemsCount} صنف، ${res.invoicesCount} فاتورة)`
            : 'Pulled desktop snapshot',
          'success'
        );
      } else {
        const res = mergeFullLocalBackup(data.payload, db);
        showToast(
          isAr
            ? `تم دمج بيانات الكمبيوتر (+${res.addedCount} جديد، ${res.updatedCount} محدّث)`
            : 'Merged desktop data',
          'success'
        );
      }
      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      savePairedStorage(baseUrl, pin, pairedInfo?.deviceName || 'Desktop', nowIso);
    } catch (err) {
      console.log('[Waffi Sync Pull Error]', err);
      showToast('تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي', 'error');
    } finally {
      setClientBusy(false);
    }
  };

  const handlePushToDesktop = async (mode: 'MERGE' | 'REPLACE') => {
    const baseUrl = normalizeHostUrl(clientUrl);
    const pin = sanitizePairCode(clientPin);
    if (!baseUrl || !pin) return;

    setClientBusy(true);
    try {
      const payload = buildFullLocalBackup(db);
      const resp = await fetch(`${baseUrl}/api/push`, {
        method: 'POST',
        headers: buildSafeSyncHeaders(pin, true),
        body: JSON.stringify({
          payload,
          mode,
          deviceName: snapshot.app_settings.businessName || 'جوال أندرويد',
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        console.log('[Waffi Sync Push Non-OK]', resp.status, data);
        showToast(
          resp.status === 401
            ? 'رمز الاقتران غير صحيح، تحقق من الرمز'
            : 'تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي',
          'error'
        );
        return;
      }
      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      savePairedStorage(baseUrl, pin, pairedInfo?.deviceName || 'Desktop', nowIso);
      showToast(
        isAr
          ? 'تم إرسال بيانات الجوال إلى الكمبيوتر بنجاح'
          : 'Pushed mobile data to desktop',
        'success'
      );
    } catch (err) {
      console.log('[Waffi Sync Push Error]', err);
      showToast('تعذر الاتصال، تأكد أن الجوال والكمبيوتر على نفس الواي فاي', 'error');
    } finally {
      setClientBusy(false);
    }
  };

  const handlePickSyncFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setPendingFilePayload(parseFullLocalBackup(text));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'ملف المزامنة غير صالح',
        'error'
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Executive Header */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#0B3D2E] text-white border-2 border-[#C9A227]/70 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#C9A227]/20 border border-[#C9A227] flex items-center justify-center shrink-0">
              <MonitorSmartphone className="w-6 h-6 text-[#C9A227]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold">
                  {isAr
                    ? 'الربط والمزامنة بين تطبيق الأندرويد وسطح المكتب'
                    : 'Android ↔ Desktop Local Pairing & Sync'}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#C9A227] text-[#0B3D2E]">
                  {isAr ? 'بدون إنترنت 100%' : '100% Offline LAN'}
                </span>
              </div>
              <p className="text-xs text-white/85 mt-1 leading-relaxed">
                {isAr
                  ? 'اربط الجوال بالكمبيوتر على نفس شبكة الواي فاي أو نقطة الاتصال لمزامنة الأصناف والفواتير والزبائن والمحاسبة بضغطة زر.'
                  : 'Pair your Android phone and Windows Desktop over local Wi-Fi or hotspot to merge or transfer store data offline.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center shrink-0">
            <div className="px-3 py-2 rounded-xl bg-white/10 border border-white/15">
              <div className="text-[10px] text-[#E2C15A]">{isAr ? 'الأصناف' : 'Items'}</div>
              <div className="text-sm font-extrabold font-num">{localSummary.itemsCount}</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-white/10 border border-white/15">
              <div className="text-[10px] text-[#E2C15A]">{isAr ? 'الفواتير' : 'Invoices'}</div>
              <div className="text-sm font-extrabold font-num">{localSummary.invoicesCount}</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-white/10 border border-white/15">
              <div className="text-[10px] text-[#E2C15A]">{isAr ? 'الأطراف' : 'Parties'}</div>
              <div className="text-sm font-extrabold font-num">
                {localSummary.customersCount + localSummary.suppliersCount}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sync Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('WIFI_PAIRING')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
              tab === 'WIFI_PAIRING'
                ? 'bg-[#0B3D2E] text-white border border-[#C9A227]'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Wifi className="w-4 h-4 text-[#C9A227]" />
            <span>{isAr ? 'الربط عبر الواي فاي المحلي (QR / IP)' : 'Local Wi-Fi Sync'}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('FILE_USB')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
              tab === 'FILE_USB'
                ? 'bg-[#0B3D2E] text-white border border-[#C9A227]'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <HardDrive className="w-4 h-4 text-[#C9A227]" />
            <span>{isAr ? 'مزامنة عبر ملف / USB (بدون شبكة)' : 'File / USB Sync'}</span>
          </button>
        </div>

        {tab === 'WIFI_PAIRING' && (
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setRoleView('DESKTOP_HOST')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                roleView === 'DESKTOP_HOST'
                  ? 'bg-[#0B3D2E] text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Laptop className="w-3.5 h-3.5 text-[#C9A227]" />
              <span>{isAr ? 'وضع الكمبيوتر (المستضيف)' : 'Desktop Host'}</span>
            </button>
            <button
              type="button"
              onClick={() => setRoleView('MOBILE_CLIENT')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                roleView === 'MOBILE_CLIENT'
                  ? 'bg-[#0B3D2E] text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 text-[#C9A227]" />
              <span>{isAr ? 'وضع الجوال أندرويد (العميل)' : 'Mobile Client'}</span>
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: WIFI / LAN PAIRING */}
      {tab === 'WIFI_PAIRING' && roleView === 'DESKTOP_HOST' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <AppCard padding="md" className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-3 h-3 rounded-full ${
                    hostStatus?.running ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
                />
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {isAr ? 'خادم المزامنة على الكمبيوتر' : 'Desktop Local Sync Server'}
                </h2>
              </div>

              {isElectronDesktop ? (
                <AppButton
                  size="sm"
                  variant={hostStatus?.running ? 'danger' : 'primary'}
                  disabled={hostBusy}
                  icon={<Power className="w-4 h-4" />}
                  onClick={() => void handleToggleHostServer()}
                >
                  {hostStatus?.running
                    ? isAr
                      ? 'إيقاف الخادم'
                      : 'Stop Server'
                    : isAr
                    ? 'تشغيل خادم الربط'
                    : 'Start Sync Server'}
                </AppButton>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-[11px] font-bold">
                  {isAr
                    ? 'يعمل خادم الاستضافة داخل برنامج ويندوز (Electron)'
                    : 'Available in Windows Desktop app'}
                </span>
              )}
            </div>

            {!isElectronDesktop ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p className="font-bold text-slate-900 dark:text-white">
                  {isAr
                    ? 'أنت تستخدم حالياً نسخة الجوال / المتصفح:'
                    : 'You are on mobile/browser:'}
                </p>
                <p>
                  {isAr
                    ? 'افتح برنامج وَفّي بلس على الكمبيوتر (ويندوز) وانتقل إلى شاشة "الربط والمزامنة" ثم اضغط "تشغيل خادم الربط" ليظهر لك كود QR وعنوان الشبكة، ثم التقطه من وضع "الجوال أندرويد" هنا.'
                    : 'Open Waffi Plus on Windows Desktop, start the sync server, and scan the QR code from the Mobile Client tab.'}
                </p>
                <AppButton
                  size="sm"
                  variant="primary"
                  icon={<Smartphone className="w-4 h-4 text-[#C9A227]" />}
                  onClick={() => setRoleView('MOBILE_CLIENT')}
                >
                  {isAr ? 'التبديل إلى وضع الجوال للاتصال' : 'Switch to Mobile Client'}
                </AppButton>
              </div>
            ) : !hostStatus?.running ? (
              <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                <WifiOff className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {isAr ? 'خادم المزامنة المحلي متوقف حالياً' : 'Sync server is stopped'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {isAr
                    ? 'اضغط "تشغيل خادم الربط" لتوليد كود QR ورمز الاقتران والربط مع تطبيق الأندرويد عبر نفس شبكة الواي فاي.'
                    : 'Click Start Sync Server to generate QR and PIN.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-500">
                      {isAr ? 'عنوان الشبكة المحلية (LAN URL)' : 'Local Network URL'}
                    </label>
                    <select
                      value={selectedHostUrl}
                      onChange={(e) => setSelectedHostUrl(e.target.value)}
                      dir="ltr"
                      className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      {(hostStatus.ips.length > 0
                        ? hostStatus.ips.map((ip) => `http://${ip.address}:${hostStatus.port}`)
                        : [hostStatus.primaryUrl]
                      ).map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void copyText(selectedHostUrl || hostStatus.primaryUrl, 'العنوان')}
                      className="text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227] flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{isAr ? 'نسخ العنوان' : 'Copy URL'}</span>
                    </button>
                  </div>

                  <div className="p-3 rounded-xl bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/30 border border-[#C9A227]/60 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-500">
                      {isAr ? 'رمز الاقتران (6 أرقام)' : 'Pairing PIN'}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="text-2xl font-extrabold font-num tracking-widest text-[#0B3D2E] dark:text-[#E2C15A]"
                      >
                        {hostStatus.pin}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void copyText(hostStatus.pin, 'الرمز')}
                          className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
                          title={isAr ? 'نسخ' : 'Copy'}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRegenPin()}
                          className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
                          title={isAr ? 'تجديد الرمز' : 'Regenerate PIN'}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Sync Log */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs font-bold">
                    <span>{isAr ? 'سجل المزامنة الواردة والصادرة' : 'Sync Activity Log'}</span>
                    <button
                      type="button"
                      onClick={() => void refreshHostStatus()}
                      className="text-[#0B3D2E] dark:text-[#C9A227] flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{isAr ? 'تحديث' : 'Refresh'}</span>
                    </button>
                  </div>
                  {hostStatus.syncLog.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      {isAr
                        ? 'بانتظار اتصال جهاز الأندرويد...'
                        : 'Waiting for Android connection...'}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto">
                      {hostStatus.syncLog.map((entry) => (
                        <div
                          key={entry.id}
                          className="px-3.5 py-2 text-xs flex items-center justify-between gap-2"
                        >
                          <div>
                            <strong className="text-[#0B3D2E] dark:text-[#E2C15A]">
                              {entry.deviceName}
                            </strong>{' '}
                            ·{' '}
                            <span>
                              {entry.direction === 'PULL_TO_MOBILE'
                                ? isAr
                                  ? 'سحب من الكمبيوتر'
                                  : 'Pulled to mobile'
                                : entry.direction === 'MERGE_FROM_MOBILE'
                                ? isAr
                                  ? 'مزامنة ودمج ذكي من الجوال'
                                  : 'Merged from mobile'
                                : isAr
                                ? 'استلام نسخة كاملة من الجوال'
                                : 'Pushed from mobile'}
                            </span>
                          </div>
                          <span className="font-num text-[11px] text-slate-500">
                            {formatDateTimeDisplay(entry.time, lang)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </AppCard>

          <AppCard padding="md" className="lg:col-span-5 flex flex-col items-center justify-center text-center space-y-3">
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
              <QrCode className="w-4 h-4" />
              <span>{isAr ? 'باركود الاقتران السريع (QR)' : 'Quick Pair QR Code'}</span>
            </div>
            {hostQrDataUrl ? (
              <>
                <div className="p-3 rounded-2xl bg-white border-2 border-[#C9A227] shadow-md">
                  <img src={hostQrDataUrl} alt="Sync Pairing QR" className="w-48 h-48" />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
                  {isAr
                    ? 'افتح "الربط والمزامنة" في تطبيق وفّي بلس على جوال الأندرويد واضغط "مسح QR كود الكمبيوتر".'
                    : 'Scan this QR code from Waffi Plus on Android to connect immediately.'}
                </p>
              </>
            ) : (
              <div className="py-10 px-4 text-xs text-slate-400">
                {isAr
                  ? 'سيظهر كود الاقتران هنا بمجرد تشغيل خادم الربط على الكمبيوتر.'
                  : 'QR code will appear once Desktop server starts.'}
              </div>
            )}
          </AppCard>
        </div>
      )}

      {tab === 'WIFI_PAIRING' && roleView === 'MOBILE_CLIENT' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Pairing Form Card */}
          <AppCard padding="md" className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                <span>{isAr ? 'الاتصال بجهاز الكمبيوتر' : 'Connect to Desktop PC'}</span>
              </h2>
              <AppButton
                size="sm"
                variant="secondary"
                icon={<QrCode className="w-4 h-4" />}
                onClick={() => setQrScanOpen(true)}
              >
                {isAr ? 'مسح QR الكمبيوتر' : 'Scan PC QR'}
              </AppButton>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'عنوان الكمبيوتر على الشبكة (IP / URL)' : 'Desktop LAN URL'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={clientUrl}
                  onChange={(e) => setClientUrl(e.target.value)}
                  placeholder="http://192.168.1.10:47555"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'رمز الاقتران (6 أرقام)' : '6-Digit Pairing PIN'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={6}
                  value={clientPin}
                  onChange={(e) => setClientPin(e.target.value)}
                  placeholder="123456"
                  className="w-full min-h-[42px] px-3.5 py-2 text-base font-extrabold tracking-widest font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <AppButton
                fullWidth
                variant="primary"
                disabled={clientBusy}
                icon={<ShieldCheck className="w-4 h-4 text-[#C9A227]" />}
                onClick={() => void handleCheckPair()}
              >
                {clientBusy
                  ? isAr
                    ? 'جارٍ الاتصال...'
                    : 'Connecting...'
                  : isAr
                  ? 'فحص الاتصال والاقتران'
                  : 'Test Connection & Pair'}
              </AppButton>
            </div>
          </AppCard>

          {/* Sync Actions Card */}
          <AppCard padding="md" className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                <span>{isAr ? 'خيارات المزامنة الفورية' : 'Sync Actions'}</span>
              </h2>
              {pairedInfo && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{pairedInfo.deviceName}</span>
                </span>
              )}
            </div>

            {pairedInfo?.summary && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs space-y-1">
                <div className="font-bold text-emerald-900 dark:text-emerald-200">
                  {isAr ? 'بيانات الكمبيوتر المتصل حالياً:' : 'Connected Desktop Data:'}
                </div>
                <div className="font-num text-emerald-800 dark:text-emerald-300">
                  {isAr
                    ? `${pairedInfo.summary.itemsCount} صنف · ${pairedInfo.summary.invoicesCount} فاتورة · ${pairedInfo.summary.customersCount} زبون · ${pairedInfo.summary.suppliersCount} مورد · ${pairedInfo.summary.journalEntriesCount} قيد`
                    : `${pairedInfo.summary.itemsCount} items · ${pairedInfo.summary.invoicesCount} invoices`}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <AppButton
                fullWidth
                variant="primary"
                disabled={clientBusy || !clientUrl || !clientPin}
                icon={<ArrowLeftRight className="w-4 h-4 text-[#C9A227]" />}
                onClick={() => void handleSmartTwoWaySync()}
              >
                {isAr
                  ? 'مزامنة ذكية ثنائية (دمج الجوال + الكمبيوتر بدون حذف)'
                  : 'Smart 2-Way Merge Sync'}
              </AppButton>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <AppButton
                  fullWidth
                  variant="outline"
                  disabled={clientBusy || !clientUrl || !clientPin}
                  icon={<ArrowDownToLine className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
                  onClick={() => void handlePullFromDesktop('REPLACE')}
                >
                  {isAr ? 'سحب من الكمبيوتر (استبدال)' : 'Pull from Desktop'}
                </AppButton>

                <AppButton
                  fullWidth
                  variant="outline"
                  disabled={clientBusy || !clientUrl || !clientPin}
                  icon={<ArrowUpFromLine className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
                  onClick={() => void handlePushToDesktop('MERGE')}
                >
                  {isAr ? 'إرسال بيانات الجوال للكمبيوتر' : 'Push to Desktop'}
                </AppButton>
              </div>
            </div>

            {lastSyncedAt && (
              <div className="text-[11px] font-num text-slate-500 text-center">
                {isAr ? 'آخر مزامنة ناجحة:' : 'Last synced:'}{' '}
                {formatDateTimeDisplay(lastSyncedAt, lang)}
              </div>
            )}
          </AppCard>
        </div>
      )}

      {/* TAB 2: FILE / USB SYNC FALLBACK */}
      {tab === 'FILE_USB' && (
        <AppCard padding="md" className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isAr
                ? 'المزامنة عبر ملف واحد (كابل USB / بلوتوث / مشاركة ملفات)'
                : 'File / USB Offline Sync'}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {isAr
                ? 'إذا لم تكن هناك شبكة واي فاي مشتركة، صدّر حزمة المزامنة من أحد الجهازين ثم استوردها في الجهاز الآخر مع خيار الدمج الذكي أو الاستبدال الكامل.'
                : 'Export a snapshot file from one device and merge or restore it on the other.'}
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handlePickSyncFile(e)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <AppButton
              fullWidth
              variant="primary"
              icon={<Download className="w-4 h-4 text-[#C9A227]" />}
              onClick={() =>
                void exportFullLocalBackupFile(db).then((res) =>
                  showToast(
                    isAr ? `تم إنشاء ملف المزامنة: ${res.fileName}` : `Saved ${res.fileName}`,
                    'success'
                  )
                )
              }
            >
              {isAr ? 'تصدير حزمة المزامنة من هذا الجهاز' : 'Export Sync File'}
            </AppButton>

            <AppButton
              fullWidth
              variant="outline"
              icon={<Upload className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
              onClick={() => fileInputRef.current?.click()}
            >
              {isAr ? 'استيراد / دمج ملف من الجهاز الآخر' : 'Import / Merge Sync File'}
            </AppButton>
          </div>
        </AppCard>
      )}

      {/* Camera QR Scanner Modal for Pairing */}
      <BarcodeScannerModal
        open={qrScanOpen}
        onClose={() => setQrScanOpen(false)}
        onDetected={handleQrDetected}
        language={lang}
      />

      {/* File Import Mode Modal (Merge vs Replace) */}
      <AppModal
        open={Boolean(pendingFilePayload)}
        onClose={() => setPendingFilePayload(null)}
        title={isAr ? 'اختيار طريقة المزامنة من الملف' : 'Choose File Sync Mode'}
        size="md"
      >
        {pendingFilePayload && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs font-num space-y-1">
              <div>
                {isAr
                  ? `الأصناف: ${pendingFilePayload.summary.itemsCount} · الفواتير: ${pendingFilePayload.summary.invoicesCount}`
                  : `Items: ${pendingFilePayload.summary.itemsCount}`}
              </div>
              <div>
                {isAr
                  ? `الزبائن: ${pendingFilePayload.summary.customersCount} · الموردون: ${pendingFilePayload.summary.suppliersCount} · القيود: ${pendingFilePayload.summary.journalEntriesCount}`
                  : `Customers: ${pendingFilePayload.summary.customersCount}`}
              </div>
            </div>

            <div className="space-y-2">
              <AppButton
                fullWidth
                variant="primary"
                onClick={() => {
                  const res = mergeFullLocalBackup(pendingFilePayload, db);
                  setPendingFilePayload(null);
                  showToast(
                    isAr
                      ? `تم الدمج الذكي بنجاح (+${res.addedCount} سجل جديد، ${res.updatedCount} محدّث)`
                      : 'Merged cleanly',
                    'success'
                  );
                }}
              >
                {isAr
                  ? 'دمج ذكي (إضافة الجديد وتحديث المعدّل دون حذف بيانات الجهاز)'
                  : 'Smart Merge (Keep Both)'}
              </AppButton>

              <AppButton
                fullWidth
                variant="danger"
                onClick={() => {
                  const res = importFullLocalBackup(pendingFilePayload, db);
                  setPendingFilePayload(null);
                  showToast(
                    isAr
                      ? `تم الاستبدال الكامل (${res.itemsCount} صنف، ${res.invoicesCount} فاتورة)`
                      : 'Replaced all data',
                    'info'
                  );
                }}
              >
                {isAr
                  ? 'استبدال كامل لبيانات هذا الجهاز بمحتوى الملف'
                  : 'Full Replace'}
              </AppButton>
            </div>
          </div>
        )}
      </AppModal>
    </div>
  );
};
