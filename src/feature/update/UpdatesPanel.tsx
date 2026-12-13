import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  HardDrive,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { Language } from '../../domain/model/types';
import { formatDateDisplay, formatFileSize } from '../../core/formatting/formatters';
import {
  AppReleaseInfo,
  checkForAppUpdate,
  createPreUpdateSafetyBackup,
  downloadAndInstallAppUpdate,
  getAutoUpdateCheckEnabled,
  getPreUpdateBackupMeta,
  openDownloadedApkInstaller,
  PreUpdateBackupMeta,
  restorePreUpdateSafetyBackup,
  setAutoUpdateCheckEnabled,
} from '../../core/update/appUpdateService';
import { getWaffiDesktopBridge } from '../../core/sync/desktopSyncBridge';
import { AppButton, WaffiLogoMark } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';
import { APP_VERSION } from '../../version';

export const UpdatesPanel: React.FC = () => {
  const { snapshot, db, showToast } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const desktopBridge = getWaffiDesktopBridge();
  const isElectron = Boolean(desktopBridge?.isElectron);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState<boolean>(() =>
    getAutoUpdateCheckEnabled()
  );

  const [checking, setChecking] = useState(false);
  const [latestRelease, setLatestRelease] = useState<AppReleaseInfo | null>(null);
  const [upToDateInfo, setUpToDateInfo] = useState<{
    version: string;
    publishedAt?: string;
    releaseNotes?: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadedReady, setDownloadedReady] = useState(false);
  const [androidDownloadedPath, setAndroidDownloadedPath] = useState<string | null>(null);

  const [preBackupMeta, setPreBackupMeta] = useState<PreUpdateBackupMeta | null>(() =>
    getPreUpdateBackupMeta()
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Listen to real Electron electron-updater progress & completion events
  useEffect(() => {
    if (!desktopBridge?.onUpdaterEvent) return;
    return desktopBridge.onUpdaterEvent((ev) => {
      if (ev.type === 'checking') {
        setChecking(true);
      } else if (ev.type === 'available') {
        setChecking(false);
        setUpToDateInfo(null);
        setErrorMessage(null);
        setLatestRelease((prev) => ({
          currentVersion: APP_VERSION,
          latestVersion: ev.info?.version || prev?.latestVersion || APP_VERSION,
          tagName: `v${ev.info?.version || prev?.latestVersion || APP_VERSION}`,
          releaseName: `وفّي بلس v${ev.info?.version || prev?.latestVersion || APP_VERSION}`,
          releaseNotes:
            ev.info?.releaseNotes ||
            prev?.releaseNotes ||
            'تحديث جديد متاح لتطبيق وَفّي بلس.',
          downloadUrl: prev?.downloadUrl || '',
          assetSizeBytes: ev.info?.totalSizeBytes || prev?.assetSizeBytes,
          publishedAt: ev.info?.releaseDate || prev?.publishedAt,
        }));
      } else if (ev.type === 'not-available') {
        setChecking(false);
        setLatestRelease(null);
        setUpToDateInfo({ version: ev.info?.version || APP_VERSION });
      } else if (ev.type === 'progress') {
        setDownloading(true);
        setDownloadProgress(ev.percent ?? 0);
      } else if (ev.type === 'downloaded') {
        setDownloading(false);
        setDownloadProgress(100);
        setDownloadedReady(true);
        showToast(
          isAr
            ? 'تم تحميل التحديث بنجاح! اضغط «إعادة التشغيل والتثبيت»'
            : 'Update downloaded! Click Restart & Install',
          'success'
        );
      } else if (ev.type === 'error') {
        setChecking(false);
        setDownloading(false);
        setErrorMessage(
          ev.message ||
            (isAr ? 'فشل التحديث. بياناتك محمية في النسخة الاحتياطية.' : 'Update failed.')
        );
      }
    });
  }, [desktopBridge, isAr, showToast]);

  const handleToggleAuto = () => {
    const next = !autoUpdateEnabled;
    setAutoUpdateEnabled(next);
    setAutoUpdateCheckEnabled(next);
    showToast(
      next
        ? isAr
          ? 'تم تفعيل التحديث التلقائي عند فتح التطبيق'
          : 'Auto-update enabled'
        : isAr
        ? 'تم تعطيل التحديث التلقائي'
        : 'Auto-update disabled',
      'info'
    );
  };

  const handleCheckForUpdates = async () => {
    if (!isOnline || checking) return;
    setChecking(true);
    setErrorMessage(null);
    setDownloadedReady(false);
    setDownloadProgress(0);

    try {
      // Query GitHub Releases for release date, notes, and asset size across all platforms
      const apiRes = await checkForAppUpdate();

      if (apiRes.status === 'offline' || apiRes.status === 'error') {
        setErrorMessage(apiRes.message);
        return;
      }

      if (apiRes.status === 'up_to_date') {
        setLatestRelease(null);
        setUpToDateInfo({
          version: apiRes.latestVersion,
          publishedAt: apiRes.publishedAt,
          releaseNotes: apiRes.releaseNotes,
        });
        return;
      }

      // Update is available via GitHub API; also trigger native Electron updaterCheck when packaged
      setLatestRelease(apiRes.release);
      setUpToDateInfo(null);

      if (isElectron && desktopBridge?.updaterCheck) {
        const elecRes = await desktopBridge.updaterCheck();
        if (!elecRes.ok && elecRes.error && elecRes.error !== 'DEV_UNPACKAGED') {
          setErrorMessage(elecRes.error);
        }
      }
    } finally {
      setChecking(false);
    }
  };

  const handleUpdateNow = async () => {
    if (!isOnline || downloading) return;
    setErrorMessage(null);
    setDownloading(true);
    setDownloadProgress(1);

    try {
      // Rule 4: ALWAYS create an automatic pre-update backup in backup folder before updating
      const backupMeta = await createPreUpdateSafetyBackup(db);
      setPreBackupMeta(backupMeta);
      showToast(
        isAr
          ? 'تم حفظ نسخة احتياطية تلقائية قبل بدء التحديث'
          : 'Pre-update backup created',
        'info'
      );

      if (isElectron && desktopBridge?.updaterDownload) {
        const dl = await desktopBridge.updaterDownload();
        if (!dl.ok) {
          setDownloading(false);
          setErrorMessage(
            dl.error ||
              (isAr
                ? 'تعذر تحميل التحديث عبر مثبت ويندوز. يمكنك الاستعادة من النسخة الاحتياطية.'
                : 'Electron download failed')
          );
        }
        return;
      }

      if (!latestRelease) {
        setDownloading(false);
        return;
      }

      const res = await downloadAndInstallAppUpdate(latestRelease.downloadUrl, (pct) => {
        setDownloadProgress(pct);
      });

      setDownloading(false);
      if (res.downloadedFilePath) {
        setAndroidDownloadedPath(res.downloadedFilePath);
        setDownloadedReady(true);
      }
      if (!res.success) {
        setErrorMessage(res.message);
      } else {
        showToast(res.message, 'success');
      }
    } catch (err) {
      setDownloading(false);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'فشل التحديث. بياناتك محفوظة ويمكن استعادتها من النسخة الاحتياطية.'
      );
    }
  };

  const handleRestartAndInstall = async () => {
    if (isElectron && desktopBridge?.updaterInstallAndRestart) {
      await desktopBridge.updaterInstallAndRestart();
      return;
    }
    if (androidDownloadedPath) {
      const res = await openDownloadedApkInstaller(androidDownloadedPath);
      if (!res.success) {
        setErrorMessage(res.message);
      }
    }
  };

  const handleRestorePreUpdateBackup = () => {
    try {
      const res = restorePreUpdateSafetyBackup(db);
      showToast(
        isAr
          ? `تمت استعادة النسخة الاحتياطية بنجاح (${res.itemsCount} صنف، ${res.invoicesCount} فاتورة)`
          : 'Restored pre-update backup',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذرت الاستعادة', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Banner: Current Version */}
      <div className="p-4 rounded-2xl bg-[#0B3D2E] text-white border-2 border-[#C9A227]/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <WaffiLogoMark size={46} />
          <div>
            <div className="text-sm font-extrabold">
              {isAr ? 'التحديثات التلقائية لـ وَفّي بلس' : 'Waffi Plus Updates'}
            </div>
            <div className="text-xs text-[#E2C15A] font-num font-bold mt-0.5">
              {isAr ? 'النسخة الحالية المثبتة:' : 'Current Version:'} v{APP_VERSION}
            </div>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
            isOnline ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40' : 'bg-red-500/25 text-red-100 border border-red-400/50'
          }`}
        >
          {isOnline ? <CheckCircle2 className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          <span>{isOnline ? (isAr ? 'متصل بالإنترنت' : 'Online') : isAr ? 'غير متصل' : 'Offline'}</span>
        </span>
      </div>

      {/* Offline Guard: Hide update buttons and prompt user */}
      {!isOnline ? (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-center gap-3 text-amber-900 dark:text-amber-200">
          <WifiOff className="w-6 h-6 text-amber-600 shrink-0" />
          <div className="text-xs space-y-0.5">
            <div className="font-extrabold">
              {isAr ? 'تحقق من اتصالك بالإنترنت' : 'Check your internet connection'}
            </div>
            <div className="text-amber-800 dark:text-amber-300">
              {isAr
                ? 'لا يمكن التحقق من التحديثات أو تحميلها بدون اتصال بالإنترنت، بينما يعمل التطبيق بالكامل بدون نت.'
                : 'Internet is required only to check and download app updates.'}
            </div>
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {isAr ? 'فحص التحديثات المباشر' : 'Direct Update Check'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'يتحقق من آخر إصدار رسمي ويثبت التحديث بدون حذف بياناتك.'
                  : 'Checks latest release and updates cleanly without touching store data.'}
              </div>
            </div>

            <AppButton
              size="sm"
              variant="primary"
              disabled={checking || downloading}
              icon={
                checking ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#C9A227]" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-[#C9A227]" />
                )
              }
              onClick={() => void handleCheckForUpdates()}
            >
              {checking
                ? isAr
                  ? 'جارٍ الفحص...'
                  : 'Checking...'
                : isAr
                ? 'التحقق من وجود تحديث'
                : 'Check for Updates'}
            </AppButton>
          </div>

          {/* Up-to-date State */}
          {upToDateInfo && !latestRelease && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-1">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>أنت على أحدث نسخة ✅ (v{upToDateInfo.version})</span>
              </div>
              {upToDateInfo.publishedAt && (
                <div className="text-[11px] font-num text-emerald-700 dark:text-emerald-300">
                  {isAr ? 'تاريخ الإصدار:' : 'Published:'}{' '}
                  {formatDateDisplay(upToDateInfo.publishedAt.slice(0, 10), lang)}
                </div>
              )}
            </div>
          )}

          {/* Available Release Details */}
          {latestRelease && (
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border-2 border-[#C9A227]/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#0B3D2E] dark:text-[#E2C15A]">
                  <Sparkles className="w-4 h-4 text-[#C9A227]" />
                  <span>
                    {isAr
                      ? `يتوفر تحديث جديد: v${latestRelease.latestVersion}`
                      : `Update Available: v${latestRelease.latestVersion}`}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-[11px] font-num text-slate-500">
                  {latestRelease.publishedAt && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {formatDateDisplay(latestRelease.publishedAt.slice(0, 10), lang)}
                    </span>
                  )}
                  {latestRelease.assetSizeBytes && latestRelease.assetSizeBytes > 0 && (
                    <span className="inline-flex items-center gap-1 font-bold text-[#0B3D2E] dark:text-[#C9A227]">
                      <HardDrive className="w-3.5 h-3.5" />
                      {formatFileSize(latestRelease.assetSizeBytes)}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                <div className="font-bold text-[#0B3D2E] dark:text-[#C9A227] mb-1">
                  {isAr ? 'ملاحظات التحديث (Release Notes):' : 'Release Notes:'}
                </div>
                {latestRelease.releaseNotes.replace(/\*\*/g, '')}
              </div>

              {/* Download Progress Bar % */}
              {(downloading || downloadedReady) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold font-num">
                    <span className="text-[#0B3D2E] dark:text-[#E2C15A]">
                      {downloadedReady
                        ? isAr
                          ? 'تم تحميل التحديث وجاهز للتثبيت'
                          : 'Download complete'
                        : isAr
                        ? 'جارٍ تحميل ملف التحديث...'
                        : 'Downloading update...'}
                    </span>
                    <span className="text-[#0B3D2E] dark:text-[#C9A227]">{downloadProgress}%</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full bg-[#0B3D2E] dark:bg-[#C9A227] transition-all duration-300 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(0, downloadProgress))}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {!downloadedReady ? (
                  <AppButton
                    fullWidth
                    variant="primary"
                    disabled={downloading}
                    icon={
                      downloading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#C9A227]" />
                      ) : (
                        <Download className="w-4 h-4 text-[#C9A227]" />
                      )
                    }
                    onClick={() => void handleUpdateNow()}
                  >
                    {downloading
                      ? isAr
                        ? `جارٍ التحميل (${downloadProgress}%)...`
                        : `Downloading (${downloadProgress}%)...`
                      : isAr
                      ? 'تحديث الآن'
                      : 'Update Now'}
                  </AppButton>
                ) : (
                  <AppButton
                    fullWidth
                    variant="success"
                    icon={<RotateCcw className="w-4 h-4" />}
                    onClick={() => void handleRestartAndInstall()}
                  >
                    {isAr ? 'إعادة التشغيل والتثبيت' : 'Restart & Install'}
                  </AppButton>
                )}
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
      )}

      {/* Auto-Update on Launch Option */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-slate-900 dark:text-white">
            {isAr ? 'تحديث تلقائي عند فتح التطبيق' : 'Auto-check on app launch'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'يفحص التحديثات الجديدة تلقائياً عند توفر الإنترنت دون المساس ببيانات المحل.'
              : 'Checks automatically when online without touching store data.'}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoUpdateEnabled}
          aria-label="تحديث تلقائي عند فتح التطبيق"
          onClick={handleToggleAuto}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            autoUpdateEnabled ? 'bg-[#0B3D2E]' : 'bg-slate-300 dark:bg-slate-600'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              autoUpdateEnabled
                ? isAr
                  ? '-translate-x-6'
                  : 'translate-x-6'
                : isAr
                ? '-translate-x-1'
                : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Data Protection & Pre-Update Backup Safety Card */}
      <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 space-y-2.5">
        <div className="flex items-start gap-2 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-extrabold">
              {isAr
                ? 'حماية كاملة لبيانات المحل أثناء التحديث'
                : 'Full Data Protection During Updates'}
            </div>
            <p className="text-[11px] leading-relaxed">
              {isAr
                ? 'جميع بياناتك محفوظة في userData / localStorage ولن تُحذف أبداً، كما يتم إنشاء نسخة احتياطية تلقائية في مجلد backup قبل كل تحديث.'
                : 'Store data stays in userData/localStorage and an automatic safety backup is created before every update.'}
            </p>
          </div>
        </div>

        {preBackupMeta && (
          <div className="pt-2 border-t border-emerald-200/80 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-num">
              <History className="w-3.5 h-3.5" />
              <span>
                {isAr
                  ? `آخر نسخة تلقائية قبل التحديث: v${preBackupMeta.fromVersion} (${preBackupMeta.summary.itemsCount} صنف، ${preBackupMeta.summary.invoicesCount} فاتورة)`
                  : `Last pre-update backup: v${preBackupMeta.fromVersion}`}
              </span>
            </div>
            <AppButton
              size="sm"
              variant="outline"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={handleRestorePreUpdateBackup}
            >
              {isAr ? 'استعادة نسخة ما قبل التحديث' : 'Restore Pre-Update Backup'}
            </AppButton>
          </div>
        )}
      </div>
    </div>
  );
};
