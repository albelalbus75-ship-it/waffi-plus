import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  HardDrive,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { formatDateDisplay, formatFileSize } from '../../core/formatting/formatters';
import { Language } from '../../domain/model/types';
import { AppButton, AppModal, WaffiLogoMark } from '../../core/designsystem/components';
import {
  AppReleaseInfo,
  createPreUpdateSafetyBackup,
  downloadAndInstallAppUpdate,
  openDownloadedApkInstaller,
} from '../../core/update/appUpdateService';
import { getWaffiDesktopBridge } from '../../core/sync/desktopSyncBridge';
import { useLedger } from '../../state/LedgerContext';

interface AppUpdateModalProps {
  release: AppReleaseInfo | null;
  onClose: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({ release, onClose }) => {
  const { snapshot, db, showToast } = useLedger();
  const lang = snapshot.app_settings.language;

  const desktopBridge = getWaffiDesktopBridge();
  const isElectron = Boolean(desktopBridge?.isElectron);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [downloadedReady, setDownloadedReady] = useState(false);
  const [downloadedApkPath, setDownloadedApkPath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setIsDownloading(false);
    setProgress(0);
    setDownloadedReady(false);
    setDownloadedApkPath(null);
    setErrorMsg(null);
  }, [release?.latestVersion, release?.downloadUrl]);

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

  useEffect(() => {
    if (!desktopBridge?.onUpdaterEvent) return;
    return desktopBridge.onUpdaterEvent((ev) => {
      if (ev.type === 'progress') {
        setIsDownloading(true);
        setProgress(ev.percent ?? 0);
      } else if (ev.type === 'downloaded') {
        setIsDownloading(false);
        setProgress(100);
        setDownloadedReady(true);
      } else if (ev.type === 'error') {
        setIsDownloading(false);
        setErrorMsg(ev.message || 'تعذر تحميل التحديث.');
      }
    });
  }, [desktopBridge]);

  const handleUpdateNow = async () => {
    if (!release || !isOnline || isDownloading) return;
    setErrorMsg(null);
    setIsDownloading(true);
    setProgress(2);

    try {
      await createPreUpdateSafetyBackup(db);
      showToast('تم أخذ نسخة احتياطية تلقائية قبل التحديث', 'info');

      if (isElectron && desktopBridge?.updaterDownload) {
        const dl = await desktopBridge.updaterDownload();
        if (!dl.ok) {
          setIsDownloading(false);
          setErrorMsg(dl.error || 'تعذر تحميل تحديث سطح المكتب.');
        }
        return;
      }

      const res = await downloadAndInstallAppUpdate(release.downloadUrl, (pct) => {
        setProgress(pct);
      });
      setIsDownloading(false);
      if (res.downloadedFilePath) {
        setDownloadedApkPath(res.downloadedFilePath);
        setDownloadedReady(true);
      }
      if (!res.success) {
        setErrorMsg(res.message);
      }
    } catch (err) {
      setIsDownloading(false);
      setErrorMsg(err instanceof Error ? err.message : 'فشل تحميل التحديث.');
    }
  };

  const handleRestartAndInstall = async () => {
    if (isElectron && desktopBridge?.updaterInstallAndRestart) {
      await desktopBridge.updaterInstallAndRestart();
      return;
    }
    if (downloadedApkPath) {
      const res = await openDownloadedApkInstaller(downloadedApkPath);
      if (!res.success) {
        setErrorMsg(res.message);
      }
    }
  };

  return (
    <AppModal
      open={Boolean(release)}
      onClose={onClose}
      title={release ? `يتوفر تحديث جديد v${release.latestVersion}` : 'تحديث التطبيق'}
      subtitle={
        release
          ? `الإصدار الحالي v${release.currentVersion} ← الإصدار الجديد v${release.latestVersion}`
          : undefined
      }
      size="md"
    >
      {release && (
        <div className="space-y-4">
          {/* Header Banner */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/70">
            <WaffiLogoMark size={46} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-[#C9A227] text-xs font-extrabold">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>يتوفر تحديث جديد v{release.latestVersion}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-100/90 font-num">
                <span>الحالي: v{release.currentVersion}</span>
                {release.publishedAt && (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {formatDateDisplay(release.publishedAt.slice(0, 10), lang || Language.AR)}
                  </span>
                )}
                {release.assetSizeBytes && release.assetSizeBytes > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <HardDrive className="w-3 h-3" />
                    {formatFileSize(release.assetSizeBytes)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Release Notes */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="text-xs font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
              ما الجديد:
            </div>
            <div className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-28 overflow-y-auto">
              {release.releaseNotes.replace(/\*\*/g, '')}
            </div>
          </div>

          {/* Download Progress */}
          {(isDownloading || downloadedReady) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold font-num">
                <span className="text-[#0B3D2E] dark:text-[#E2C15A]">
                  {downloadedReady ? 'تم تحميل التحديث ✅' : 'جارٍ تحميل التحديث داخل التطبيق...'}
                </span>
                <span>{progress}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full bg-[#0B3D2E] dark:bg-[#C9A227] transition-all duration-300 rounded-full"
                  style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Data Safety Notice */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              يتم إنشاء نسخة احتياطية تلقائية قبل التحديث ولن تُحذف بيانات المحل نهائياً.
            </span>
          </div>

          {/* Offline Notice or Action Buttons */}
          {!isOnline ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900 flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
              <span>تحقق من اتصالك بالإنترنت لتحميل التحديث.</span>
            </div>
          ) : (
            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <AppButton fullWidth variant="outline" onClick={onClose}>
                لاحقاً
              </AppButton>
              {!downloadedReady ? (
                <AppButton
                  fullWidth
                  variant="primary"
                  disabled={isDownloading}
                  icon={
                    isDownloading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#C9A227]" />
                    ) : (
                      <Download className="w-4 h-4 text-[#C9A227]" />
                    )
                  }
                  onClick={() => void handleUpdateNow()}
                >
                  {isDownloading ? `جارٍ التحميل (${progress}%)...` : 'تحديث الآن'}
                </AppButton>
              ) : (
                <AppButton
                  fullWidth
                  variant="success"
                  icon={
                    downloadedApkPath ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <RotateCcw className="w-4 h-4" />
                    )
                  }
                  onClick={() => void handleRestartAndInstall()}
                >
                  إعادة التشغيل والتثبيت
                </AppButton>
              )}
            </div>
          )}
        </div>
      )}
    </AppModal>
  );
};
