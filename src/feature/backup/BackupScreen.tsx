import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  FolderLock,
  HardDriveDownload,
  HardDriveUpload,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import {
  formatDateTimeDisplay,
  formatFileSize,
  formatMinorAmount,
} from '../../core/formatting/formatters';
import { calculateCurrencySummaries } from '../../domain/calculator/ledgerCalculator';
import { AppButton, AppModal } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';
import {
  AutoBackupFrequency,
  BackupRecordMeta,
  DriveBackupFileItem,
  LinkedGoogleProfile,
  WAFFI_BACKUP_FOLDER_NAME,
  downloadDriveBackupFile,
  getAccountEncryptionSecret,
  googleSignIn,
  listDriveBackups,
  loadAccountBackupMeta,
  saveAccountBackupMeta,
  subscribeGoogleAuth,
  unlinkGoogleAccount,
  uploadEncryptedBackupToDrive,
} from '../../core/backup/googleDriveBackupService';
import { LocalTransferBackupCard } from './LocalTransferBackupCard';

export const BackupScreen: React.FC = () => {
  const { snapshot, useCases, showToast, setActiveTab } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  // Network online/offline detection (works on Android WebView & browser)
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Google Auth State
  const [googleUser, setGoogleUser] = useState<LinkedGoogleProfile | null>(null);
  const [hasValidToken, setHasValidToken] = useState<boolean>(false);
  const [isSigningInState, setIsSigningInState] = useState<boolean>(false);

  // Per-account backup metadata (isolated by Google UID)
  const [backupMeta, setBackupMeta] = useState<BackupRecordMeta>({
    autoBackupFrequency: 'OFF',
    userConsentedAutoBackup: false,
  });

  // Upload progress & status
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  // Restore list & confirmation modal
  const [driveFiles, setDriveFiles] = useState<DriveBackupFileItem[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState<boolean>(false);
  const [showRestoreList, setShowRestoreList] = useState<boolean>(false);
  const [selectedFileForRestore, setSelectedFileForRestore] =
    useState<DriveBackupFileItem | null>(null);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [restoredVerificationModal, setRestoredVerificationModal] = useState<{
    open: boolean;
    accountsCount: number;
    transactionsCount: number;
    summaries: Array<{
      currency: Currency;
      totalForMeMinor: number;
      totalOnMeMinor: number;
      netPositionMinor: number;
    }>;
  } | null>(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isAccountLinked = Boolean(googleUser && hasValidToken);

  // Subscribe to Firebase Google Auth state; clear previous account's files on switch/unlink
  useEffect(() => {
    return subscribeGoogleAuth((profile, tokenAvailable) => {
      setGoogleUser((prev) => {
        if (prev?.uid !== profile?.uid) {
          // Account changed or unlinked -> never show old account's backups
          setDriveFiles([]);
          setShowRestoreList(false);
          setSelectedFileForRestore(null);
        }
        return profile;
      });
      setHasValidToken(tokenAvailable);
      if (profile && tokenAvailable) {
        setBackupMeta(loadAccountBackupMeta(profile.uid));
      } else {
        setBackupMeta({
          autoBackupFrequency: 'OFF',
          userConsentedAutoBackup: false,
        });
      }
    });
  }, []);

  // Check if more than 7 days have passed without a backup
  const overdue7DaysAlert = useMemo(() => {
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    if (!backupMeta.lastBackupAt) {
      // Also check if earliest account/tx is older than 7 days, or warn if no backup exists yet
      return true;
    }
    const elapsed = Date.now() - new Date(backupMeta.lastBackupAt).getTime();
    return elapsed >= sevenDaysMs;
  }, [backupMeta.lastBackupAt]);

  const handleLinkGoogleAccount = async () => {
    if (!isOnline) {
      setErrorMessage(isAr ? 'لا يوجد اتصال بالإنترنت حالياً.' : 'No internet connection.');
      return;
    }
    setErrorMessage(null);
    setIsSigningInState(true);
    try {
      const { user } = await googleSignIn();
      setBackupMeta(loadAccountBackupMeta(user.uid));
      showToast(
        isAr
          ? `تم ربط حساب جوجل (${user.email}) بنجاح`
          : `Linked Google account (${user.email})`,
        'success'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : isAr
          ? 'تعذر ربط حساب جوجل. يرجى المحاولة مرة أخرى.'
          : 'Failed to link Google account.'
      );
    } finally {
      setIsSigningInState(false);
    }
  };

  const handleUnlinkGoogleAccount = async () => {
    setErrorMessage(null);
    await unlinkGoogleAccount();
    setDriveFiles([]);
    setShowRestoreList(false);
    setSelectedFileForRestore(null);
    showToast(
      isAr ? 'تم إلغاء ربط حساب جوجل وإخفاء نسخ الحساب' : 'Google account unlinked',
      'info'
    );
  };

  const handleBackupNow = async () => {
    if (!isAccountLinked || !googleUser) {
      setErrorMessage(
        isAr
          ? 'لا يُسمح بالنسخ الاحتياطي إلا بعد ربط حساب جوجل.'
          : 'Please link your Google account before backing up.'
      );
      return;
    }
    if (!isOnline) {
      setErrorMessage(isAr ? 'لا يوجد اتصال بالإنترنت.' : 'No internet connection.');
      return;
    }

    setErrorMessage(null);
    setIsUploading(true);
    setUploadProgress(5);

    try {
      // 1. Create full database snapshot payload (customers, debts, vouchers, transactions, settings)
      const payload = useCases.createBackupPayload(true);
      setUploadProgress(15);

      // 2. Encrypt payload with AES-256-GCM before uploading
      const secretKey = getAccountEncryptionSecret(googleUser.uid);
      const encryptedEnvelope = await useCases.encryptBackupPayload(payload, secretKey);
      const encryptedJsonString = JSON.stringify(encryptedEnvelope, null, 2);

      const nowIso = new Date().toISOString();
      const stamp = nowIso.replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `waffi-backup-${stamp}.db.json`;

      // 3. Upload to Google Drive -> "Waffi Backup" folder with progress bar
      const result = await uploadEncryptedBackupToDrive({
        encryptedJsonString,
        fileName,
        onProgress: (pct) => setUploadProgress(pct),
      });

      const updatedMeta = saveAccountBackupMeta(googleUser.uid, {
        lastBackupAt: result.createdTime || nowIso,
        lastBackupSizeBytes: result.sizeBytes,
        lastBackupStatus: 'SUCCESS',
        lastBackupError: undefined,
        lastBackupFileName: fileName,
      });
      setBackupMeta(updatedMeta);

      if (showRestoreList) {
        const refreshed = await listDriveBackups();
        setDriveFiles(refreshed);
      }

      showToast(
        isAr
          ? 'تم رفع النسخة الاحتياطية المشفرة إلى Google Drive بنجاح'
          : 'Encrypted backup uploaded to Google Drive successfully',
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isAr
          ? 'فشل رفع النسخة الاحتياطية'
          : 'Backup upload failed';
      setErrorMessage(msg);
      if (googleUser) {
        const updatedMeta = saveAccountBackupMeta(googleUser.uid, {
          lastBackupAt: new Date().toISOString(),
          lastBackupStatus: 'FAILED',
          lastBackupError: msg,
        });
        setBackupMeta(updatedMeta);
      }
    } finally {
      setTimeout(() => {
        setIsUploading(false);
        setUploadProgress(0);
      }, 400);
    }
  };

  const handleAutoBackupChange = (freq: AutoBackupFrequency) => {
    if (!isAccountLinked || !googleUser) return;
    const updated = saveAccountBackupMeta(googleUser.uid, {
      autoBackupFrequency: freq,
      userConsentedAutoBackup: freq !== 'OFF',
    });
    setBackupMeta(updated);
    showToast(
      freq === 'OFF'
        ? isAr
          ? 'تم إيقاف النسخ الاحتياطي التلقائي'
          : 'Auto-backup turned off'
        : isAr
        ? 'تم تفعيل النسخ الاحتياطي التلقائي في الخلفية'
        : 'Background auto-backup enabled',
      'info'
    );
  };

  const handleFetchDriveBackups = useCallback(async () => {
    if (!isAccountLinked || !googleUser) {
      setErrorMessage(
        isAr
          ? 'يرجى ربط حساب جوجل أولاً لعرض واستعادة النسخ الاحتياطية.'
          : 'Link your Google account first to view backups.'
      );
      return;
    }
    if (!isOnline) {
      setErrorMessage(isAr ? 'لا يوجد اتصال بالإنترنت.' : 'No internet connection.');
      return;
    }

    setErrorMessage(null);
    setShowRestoreList(true);
    setIsLoadingFiles(true);
    try {
      const files = await listDriveBackups();
      setDriveFiles(files);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : isAr
          ? 'تعذر جلب قائمة النسخ من Google Drive.'
          : 'Failed to load backups from Google Drive.'
      );
    } finally {
      setIsLoadingFiles(false);
    }
  }, [isAccountLinked, googleUser, isOnline, isAr]);

  const handleConfirmReplaceAndRestore = async () => {
    if (!selectedFileForRestore || !googleUser) return;
    if (!isOnline) {
      setErrorMessage(isAr ? 'لا يوجد اتصال بالإنترنت.' : 'No internet connection.');
      return;
    }

    setIsRestoring(true);
    setErrorMessage(null);

    try {
      const rawContent = await downloadDriveBackupFile(selectedFileForRestore.id);
      const parsed = useCases.parseAndValidateBackup(rawContent);

      let payloadToRestore;
      if (parsed.isEncrypted && parsed.envelope) {
        const secretKey = getAccountEncryptionSecret(googleUser.uid);
        const decrypted = await useCases.decryptBackupEnvelope(parsed.envelope, secretKey);
        const preview = useCases.validateBackupPayload(decrypted);
        payloadToRestore = preview.payload;
      } else if (parsed.preview) {
        payloadToRestore = parsed.preview.payload;
      } else {
        throw new Error(isAr ? 'ملف النسخة الاحتياطية غير صالح.' : 'Invalid backup file.');
      }

      // Restore with full replace as confirmed by user
      const restoreRes = useCases.restoreBackup(payloadToRestore, 'replace');

      // Verify per-currency balances strictly separated (SAR, YER, USD)
      const verifiedSummaries = calculateCurrencySummaries(
        payloadToRestore.accounts,
        payloadToRestore.transactions,
        payloadToRestore.settings.defaultCurrency
      );

      setSelectedFileForRestore(null);
      setRestoredVerificationModal({
        open: true,
        accountsCount: restoreRes.accountsRestored,
        transactionsCount: restoreRes.transactionsRestored,
        summaries: verifiedSummaries.map((s) => ({
          currency: s.currency,
          totalForMeMinor: s.totalForMeMinor,
          totalOnMeMinor: s.totalOnMeMinor,
          netPositionMinor: s.netPositionMinor,
        })),
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : isAr
          ? 'فشلت استعادة النسخة الاحتياطية.'
          : 'Restore failed.'
      );
      setSelectedFileForRestore(null);
    } finally {
      setIsRestoring(false);
    }
  };

  const handleRestartAppAfterRestore = () => {
    setRestoredVerificationModal(null);
    setActiveTab('home');
    window.location.reload();
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* HERO CLOUD HEADER — Waffi Identity (#0B3D2E + #C9A227) */}
      <LocalTransferBackupCard />

      <div className="rounded-3xl bg-[#0B3D2E] text-white p-6 border-b-4 border-[#C9A227] shadow-lg relative overflow-hidden">
        <div className="flex flex-col items-center text-center space-y-3">
          {/* Large Cloud Icon */}
          <div className="w-20 h-20 rounded-3xl bg-white/10 border-2 border-[#C9A227] flex items-center justify-center shadow-inner">
            {isOnline ? (
              <Cloud className="w-11 h-11 text-[#C9A227]" />
            ) : (
              <CloudOff className="w-11 h-11 text-amber-400" />
            )}
          </div>

          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              {isAr ? 'النسخ الاحتياطي السحابي' : 'Cloud Backup & Restore'}
            </h1>
            <p className="text-xs sm:text-sm text-[#C9A227] font-bold mt-1">
              {isAr
                ? `حفظ واستعادة مشفرة (AES-256) في مجلد ${WAFFI_BACKUP_FOLDER_NAME} على Google Drive`
                : `Encrypted (AES-256) backup & restore in ${WAFFI_BACKUP_FOLDER_NAME} on Google Drive`}
            </p>
          </div>

          {/* Clear Connection & Network Status Pill */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {!isOnline ? (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold shadow-xs">
                <WifiOff className="w-4 h-4" />
                <span>{isAr ? 'لا يوجد اتصال' : 'No Connection'}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-900/80 border border-emerald-400/40 text-emerald-200 text-xs font-bold">
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isAr ? 'متصل بالإنترنت' : 'Online'}</span>
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold border ${
                isAccountLinked
                  ? 'bg-[#C9A227]/20 border-[#C9A227] text-[#C9A227]'
                  : 'bg-white/10 border-white/20 text-white/80'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {isAccountLinked
                  ? isAr
                    ? 'حساب جوجل مربوط'
                    : 'Google Account Linked'
                  : isAr
                  ? 'حساب جوجل غير مربوط'
                  : 'Not Linked'}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Offline Banner ("لا يوجد اتصال") */}
      {!isOnline && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-300 dark:border-rose-800 flex items-center gap-3 text-rose-900 dark:text-rose-200">
          <WifiOff className="w-6 h-6 text-rose-600 shrink-0" />
          <div className="text-xs sm:text-sm font-bold">
            <div>{isAr ? 'لا يوجد اتصال' : 'No internet connection'}</div>
            <p className="font-normal text-xs opacity-90 mt-0.5">
              {isAr
                ? 'الشاشة تعمل بدون إنترنت لمعاينة حالة آخر نسخة احتياطية وإعداداتك، وسيتم تفعيل الرفع والاستعادة تلقائياً فور عودة الاتصال.'
                : 'You can view your last backup status offline. Upload and restore will resume once connection returns.'}
            </p>
          </div>
        </div>
      )}

      {/* 7-Day No-Backup Warning Banner */}
      {overdue7DaysAlert && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-3 text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <div className="font-extrabold">
              {isAr
                ? 'تنبيه: مرّ أكثر من 7 أيام بدون نسخة احتياطية سحابية!'
                : 'Alert: More than 7 days since your last cloud backup!'}
            </div>
            <p className="opacity-90">
              {isAr
                ? 'لحماية سجلات العملاء والديون والسندات من الضياع، نوصي بإجراء نسخ احتياطي الآن إلى Google Drive.'
                : 'To protect your customer accounts, debts, and vouchers, please back up now to Google Drive.'}
            </p>
          </div>
        </div>
      )}

      {/* Error Message Banner */}
      {errorMessage && (
        <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center gap-2.5 text-xs font-bold text-red-700 dark:text-red-300">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* SECTION 1: GOOGLE ACCOUNT LINKING */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isAr ? '1. حساب جوجل المرتبط' : '1. Linked Google Account'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'لا يُسمح بالنسخ الاحتياطي أو الاستعادة إلا بعد ربط حساب جوجل'
                : 'Backup and restore require linking your Google account'}
            </p>
          </div>
        </div>

        {!isAccountLinked ? (
          <div className="space-y-3 pt-1">
            {/* Large Official Google Sign-In Button */}
            <button
              type="button"
              disabled={isSigningInState || !isOnline}
              onClick={handleLinkGoogleAccount}
              className="w-full min-h-[54px] px-5 py-3 rounded-2xl bg-[#0B3D2E] hover:bg-[#0B3D2E]/95 text-white border-2 border-[#C9A227] shadow-md flex items-center justify-center gap-3.5 font-extrabold text-sm sm:text-base transition-all cursor-pointer disabled:opacity-50"
            >
              <div className="w-7 h-7 rounded-lg bg-white flex items-center justify-center shrink-0 p-1">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="w-full h-full"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
              </div>
              <span>
                {isSigningInState
                  ? isAr
                    ? 'جاري ربط حساب جوجل...'
                    : 'Linking Google Account...'
                  : isAr
                  ? 'ربط حساب جوجل'
                  : 'Link Google Account'}
              </span>
            </button>
          </div>
        ) : (
          /* Linked Google Profile Card */
          <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-[#0B3D2E]/20 dark:border-[#C9A227]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              {googleUser?.photoURL ? (
                <img
                  src={googleUser.photoURL}
                  alt={googleUser.displayName}
                  referrerPolicy="no-referrer"
                  className="w-13 h-13 rounded-2xl object-cover border-2 border-[#C9A227] shrink-0"
                />
              ) : (
                <div className="w-13 h-13 rounded-2xl bg-[#0B3D2E] text-[#C9A227] border-2 border-[#C9A227] flex items-center justify-center font-extrabold text-lg shrink-0">
                  {googleUser?.displayName?.slice(0, 1).toUpperCase() || 'G'}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-base text-slate-900 dark:text-white truncate">
                    {googleUser?.displayName}
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#0B3D2E] text-[#C9A227]">
                    {isAr ? 'متصل' : 'Linked'}
                  </span>
                </div>
                <p className="text-xs font-num text-slate-600 dark:text-slate-300 truncate mt-0.5">
                  {googleUser?.email}
                </p>
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold mt-0.5">
                  {isAr
                    ? `المجلد المخصص: Google Drive / ${WAFFI_BACKUP_FOLDER_NAME}`
                    : `Target folder: Google Drive / ${WAFFI_BACKUP_FOLDER_NAME}`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleUnlinkGoogleAccount}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isAr ? 'إلغاء الربط' : 'Unlink'}</span>
            </button>
          </div>
        )}
      </div>

      {/* SECTION 2: BACKUP NOW + LAST BACKUP METADATA & PROGRESS BAR */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#0B3D2E]/10 dark:bg-[#C9A227]/15 text-[#0B3D2E] dark:text-[#C9A227] flex items-center justify-center shrink-0">
              <HardDriveUpload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {isAr ? '2. النسخ الاحتياطي إلى Google Drive' : '2. Backup to Google Drive'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? `يشمل جميع العملاء (${snapshot.accounts.length})، الحركات (${snapshot.ledger_transactions.length})، السندات (${snapshot.debt_receipts.length})، والإعدادات بصيغة مشفرة`
                  : `Includes all accounts (${snapshot.accounts.length}), transactions (${snapshot.ledger_transactions.length}), vouchers, and settings (AES-256 encrypted)`}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
            <Lock className="w-3 h-3 text-[#C9A227]" />
            AES-256
          </span>
        </div>

        {/* Last Backup Details Grid (Date, Size, Status) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200/70 dark:border-slate-700">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr ? 'تاريخ آخر نسخة' : 'Last Backup Date'}
            </div>
            <div className="text-xs font-bold font-num text-slate-900 dark:text-white mt-0.5">
              {backupMeta.lastBackupAt
                ? formatDateTimeDisplay(backupMeta.lastBackupAt, lang)
                : isAr
                ? 'لا توجد نسخة بعد'
                : 'No backup yet'}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr ? 'حجم النسخة' : 'Backup Size'}
            </div>
            <div className="text-xs font-bold font-num text-slate-900 dark:text-white mt-0.5">
              {backupMeta.lastBackupSizeBytes
                ? formatFileSize(backupMeta.lastBackupSizeBytes)
                : '—'}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr ? 'حالة آخر نسخة' : 'Last Status'}
            </div>
            <div className="mt-0.5">
              {backupMeta.lastBackupStatus === 'SUCCESS' ? (
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isAr ? 'ناجحة' : 'Success'}
                </span>
              ) : backupMeta.lastBackupStatus === 'FAILED' ? (
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-rose-600 dark:text-rose-400">
                  <XCircle className="w-3.5 h-3.5" />
                  {isAr ? 'فاشلة' : 'Failed'}
                </span>
              ) : (
                <span className="text-xs font-semibold text-slate-400">
                  {isAr ? 'لم يتم الرفع بعد' : 'Not run yet'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Upload Progress Bar */}
        {isUploading && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              <span>
                {isAr
                  ? 'جاري تشفير ورفع النسخة الاحتياطية إلى مجلد Waffi Backup...'
                  : 'Encrypting & uploading backup to Waffi Backup...'}
              </span>
              <span className="font-num">{uploadProgress}%</span>
            </div>
            <div className="w-full h-3 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                style={{ width: `${uploadProgress}%` }}
                className="h-full bg-gradient-to-r from-[#0B3D2E] to-[#C9A227] rounded-full transition-all duration-200"
              />
            </div>
          </div>
        )}

        {/* Backup Now Button (Disabled unless Google account is linked & online) */}
        <button
          type="button"
          disabled={!isAccountLinked || !isOnline || isUploading}
          onClick={handleBackupNow}
          className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-[#0B3D2E] hover:bg-[#0B3D2E]/90 text-white font-extrabold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <HardDriveUpload className="w-4 h-4 text-[#C9A227]" />
          <span>
            {isUploading
              ? isAr
                ? 'جاري النسخ الاحتياطي...'
                : 'Backing up...'
              : isAr
              ? 'نسخ احتياطي الآن'
              : 'Back Up Now'}
          </span>
        </button>
      </div>

      {/* SECTION 3: AUTOMATIC BACKUP SETTINGS */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isAr ? '3. النسخ الاحتياطي التلقائي' : '3. Automatic Background Backup'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'عند توفر الإنترنت، يتم تشفير ورفع النسخة تلقائياً في الخلفية بدون إزعاجك'
                : 'When online, encrypted backups run silently in the background'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {(
            [
              { id: 'OFF', labelAr: 'إيقاف', labelEn: 'Off' },
              { id: 'DAILY', labelAr: 'يومي', labelEn: 'Daily' },
              { id: 'WEEKLY', labelAr: 'أسبوعي', labelEn: 'Weekly' },
              { id: 'ON_CHANGE', labelAr: 'عند كل تغيير مهم', labelEn: 'On Important Change' },
            ] as Array<{ id: AutoBackupFrequency; labelAr: string; labelEn: string }>
          ).map((opt) => {
            const active = backupMeta.autoBackupFrequency === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!isAccountLinked}
                onClick={() => handleAutoBackupChange(opt.id)}
                className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#0B3D2E] text-white border-[#C9A227] shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {isAr ? opt.labelAr : opt.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 4: RESTORE FROM GOOGLE DRIVE */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <HardDriveDownload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {isAr ? '4. استعادة النسخة الاحتياطية' : '4. Restore Backup from Google Drive'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'استعراض النسخ المحفوظة في Google Drive مرتبة بالتاريخ واستعادتها مع ضمان فصل العملات (SAR / YER / USD)'
                  : 'Browse backups from Google Drive sorted by date and restore with verified per-currency balances'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!isAccountLinked || !isOnline || isLoadingFiles}
            onClick={handleFetchDriveBackups}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'استعادة النسخة' : 'Restore Backup'}</span>
          </button>
        </div>

        {/* Backups List from Google Drive */}
        {showRestoreList && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
            {isLoadingFiles ? (
              <div className="p-6 text-center text-xs font-bold text-slate-500">
                {isAr
                  ? 'جاري تحميل قائمة النسخ الاحتياطية من Google Drive...'
                  : 'Loading backups from Google Drive...'}
              </div>
            ) : driveFiles.length === 0 ? (
              <div className="p-6 text-center text-xs font-bold text-slate-500">
                {isAr
                  ? 'لا توجد نسخ احتياطية محفوظة في مجلد Waffi Backup لهذا الحساب حتى الآن.'
                  : 'No backups found in Waffi Backup folder for this Google account.'}
              </div>
            ) : (
              driveFiles.map((file) => (
                <div
                  key={file.id}
                  className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FolderLock className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227] shrink-0" />
                      <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate font-num">
                        {file.name}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 font-num">
                      <span>{formatDateTimeDisplay(file.createdTime, lang)}</span>
                      <span>·</span>
                      <span>{formatFileSize(file.sizeBytes)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedFileForRestore(file)}
                    className="px-3.5 py-1.5 rounded-xl bg-[#0B3D2E] hover:bg-[#0B3D2E]/90 text-[#C9A227] text-xs font-extrabold cursor-pointer shrink-0"
                  >
                    {isAr ? 'استعادة' : 'Restore'}
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* MANDATORY PRIVACY FOOTER NOTE */}
      <div className="p-4 rounded-2xl bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/25 border border-[#C9A227]/50 text-center">
        <p className="text-xs sm:text-sm font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
          بياناتك محفوظة في حسابك في جوجل فقط، ولا نطلع عليها
        </p>
      </div>

      {/* CONFIRMATION MODAL BEFORE RESTORE ("هل تريد استبدال البيانات الحالية؟") */}
      <AppModal
        open={Boolean(selectedFileForRestore)}
        onClose={() => !isRestoring && setSelectedFileForRestore(null)}
        title={isAr ? 'هل تريد استبدال البيانات الحالية؟' : 'Replace Current Data?'}
        subtitle={selectedFileForRestore?.name}
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-extrabold text-sm">
                {isAr ? 'هل تريد استبدال البيانات الحالية؟' : 'Do you want to replace current data?'}
              </p>
              <p>
                {isAr
                  ? 'سيتم استبدال البيانات المحلية الحالية بالنسخة الاحتياطية المختارة من Google Drive وفك تشفيرها والتحقق من جميع أرصدة العملات (SAR / YER / USD) ثم إعادة تشغيل التطبيق.'
                  : 'Current local data will be replaced with the selected Google Drive backup, decrypted, verified across all currencies (SAR / YER / USD), and the app will restart.'}
              </p>
            </div>
          </div>

          {selectedFileForRestore && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs space-y-1 font-num">
              <div>
                <strong>{isAr ? 'الملف:' : 'File:'}</strong> {selectedFileForRestore.name}
              </div>
              <div>
                <strong>{isAr ? 'التاريخ:' : 'Date:'}</strong>{' '}
                {formatDateTimeDisplay(selectedFileForRestore.createdTime, lang)}
              </div>
              <div>
                <strong>{isAr ? 'الحجم:' : 'Size:'}</strong>{' '}
                {formatFileSize(selectedFileForRestore.sizeBytes)}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <AppButton
              variant="outline"
              disabled={isRestoring}
              onClick={() => setSelectedFileForRestore(null)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
            <AppButton
              variant="primary"
              disabled={isRestoring}
              onClick={handleConfirmReplaceAndRestore}
            >
              {isRestoring
                ? isAr
                  ? 'جاري الاستعادة والتحقق...'
                  : 'Restoring...'
                : isAr
                ? 'نعم، استبدال البيانات والاستعادة'
                : 'Yes, Replace & Restore'}
            </AppButton>
          </div>
        </div>
      </AppModal>

      {/* POST-RESTORE CURRENCY VERIFICATION & RESTART MODAL */}
      <AppModal
        open={Boolean(restoredVerificationModal?.open)}
        onClose={handleRestartAppAfterRestore}
        title={
          isAr
            ? 'تمت الاستعادة بنجاح — التحقق من الأرصدة لكل عملة'
            : 'Restore Complete — Per-Currency Balance Verification'
        }
      >
        {restoredVerificationModal && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <div className="font-extrabold">
                  {isAr
                    ? `تمت استعادة ${restoredVerificationModal.accountsCount} حساب و ${restoredVerificationModal.transactionsCount} حركة بنجاح`
                    : `Restored ${restoredVerificationModal.accountsCount} accounts and ${restoredVerificationModal.transactionsCount} transactions`}
                </div>
                <div className="opacity-90 mt-0.5">
                  {isAr
                    ? 'تم التحقق من صحة الأرصدة لكل عملة بشكل مستقل تماماً (SAR / YER / USD) بدون خلط العملات:'
                    : 'Balances verified strictly per currency (SAR / YER / USD) without mixing:'}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              {restoredVerificationModal.summaries.map((s) => (
                <div
                  key={s.currency}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs"
                >
                  <span className="font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227]">
                    {s.currency}
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-num">
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold" dir="ltr">
                      {isAr ? 'لك: ' : 'For you: '}
                      {formatMinorAmount(s.totalForMeMinor, s.currency, lang)}
                    </span>
                    <span className="text-rose-700 dark:text-rose-400 font-bold" dir="ltr">
                      {isAr ? 'عليك: ' : 'On you: '}
                      {formatMinorAmount(s.totalOnMeMinor, s.currency, lang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <AppButton fullWidth variant="primary" onClick={handleRestartAppAfterRestore}>
              {isAr ? 'إعادة تشغيل التطبيق الآن' : 'Restart App Now'}
            </AppButton>
          </div>
        )}
      </AppModal>
    </div>
  );
};
