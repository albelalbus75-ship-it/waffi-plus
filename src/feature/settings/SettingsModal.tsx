import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Database,
  Fingerprint,
  Globe,
  Info,
  Loader2,
  Lock,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
} from 'lucide-react';
import { fetchAssistantStatus } from '../../core/assistant/waffiAssistantService';
import {
  GeminiConnectionTestResult,
  hydrateGeminiApiKeyFromDesktop,
  saveGeminiApiKey,
  testGeminiApiConnection,
} from '../../core/assistant/waffiErpAssistant';
import { Currency, Language, ThemeMode } from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';
import { createEmptySnapshot, hashPin } from '../../data/local/database';
import { enrollBiometric } from '../../core/security/biometrics';
import { AppButton, AppModal, WaffiLogoMark } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';
import { APP_VERSION } from '../../version';
import {
  AppReleaseInfo,
  checkForAppUpdate,
  getAutoUpdateCheckEnabled,
  setAutoUpdateCheckEnabled,
} from '../../core/update/appUpdateService';
import { AppUpdateModal } from '../update/AppUpdateModal';
import { UpdatesPanel } from '../update/UpdatesPanel';
import { LocalTransferBackupCard } from '../backup/LocalTransferBackupCard';

export const SettingsModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { snapshot, db, settingsRepo, setActiveOverlay, setActiveTab, showToast, lockApp } = useLedger();
  const settings = snapshot.app_settings;
  const lang = settings.language;
  const isAr = lang === Language.AR;

  const [businessName, setBusinessName] = useState(settings.businessName);
  const [businessSubtitle, setBusinessSubtitle] = useState(
    settings.businessSubtitle ?? 'للجوالات والإكسسوارات'
  );
  const [businessPhone, setBusinessPhone] = useState(settings.businessPhone ?? '');
  const [businessAddress, setBusinessAddress] = useState(settings.businessAddress ?? '');
  const [newPin, setNewPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [bioLoading, setBioLoading] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'GENERAL' | 'UPDATES'>('GENERAL');
  const [assistantConfigured, setAssistantConfigured] = useState<boolean | null>(null);
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [savingGeminiKey, setSavingGeminiKey] = useState(false);
  const [testingGeminiKey, setTestingGeminiKey] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<GeminiConnectionTestResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<{
    kind: 'up_to_date' | 'offline' | 'error';
    text: string;
  } | null>(null);
  const [availableRelease, setAvailableRelease] = useState<AppReleaseInfo | null>(null);
  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState<boolean>(() =>
    getAutoUpdateCheckEnabled()
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    setUpdateFeedback(null);
    setGeminiTestResult(null);
    setAutoUpdateEnabled(getAutoUpdateCheckEnabled());
    void Promise.all([fetchAssistantStatus(), hydrateGeminiApiKeyFromDesktop()]).then(
      ([res, storedKey]) => {
        if (!active) return;
        setAssistantConfigured(res.configured);
        setGeminiApiKeyInput(storedKey);
      }
    );
    return () => {
      active = false;
    };
  }, [open]);

  const handleSaveGeminiKey = async () => {
    setSavingGeminiKey(true);
    setGeminiTestResult(null);
    try {
      const res = await saveGeminiApiKey(geminiApiKeyInput);
      const trimmed = geminiApiKeyInput.trim();
      setAssistantConfigured(Boolean(trimmed));
      if (res.ok) {
        showToast(
          trimmed
            ? isAr
              ? 'تم حفظ مفتاح Gemini بنجاح'
              : 'Gemini API key saved'
            : isAr
            ? 'تم مسح مفتاح Gemini'
            : 'Gemini API key cleared',
          'success'
        );
      } else {
        showToast(res.error || 'تعذر حفظ المفتاح محلياً', 'error');
      }
    } finally {
      setSavingGeminiKey(false);
    }
  };

  const handleTestGeminiConnection = async () => {
    setTestingGeminiKey(true);
    try {
      await saveGeminiApiKey(geminiApiKeyInput);
      const trimmed = geminiApiKeyInput.trim();
      setAssistantConfigured(Boolean(trimmed));
      const result = await testGeminiApiConnection(trimmed);
      setGeminiTestResult(result);
    } finally {
      setTestingGeminiKey(false);
    }
  };

  const handleCheckForUpdates = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateFeedback(null);
    try {
      const result = await checkForAppUpdate();
      if (result.status === 'update_available') {
        setAvailableRelease(result.release);
      } else if (result.status === 'up_to_date') {
        setUpdateFeedback({ kind: 'up_to_date', text: result.message });
      } else if (result.status === 'offline') {
        setUpdateFeedback({ kind: 'offline', text: result.message });
      } else {
        setUpdateFeedback({ kind: 'error', text: result.message });
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleToggleAutoUpdate = () => {
    const next = !autoUpdateEnabled;
    setAutoUpdateEnabled(next);
    setAutoUpdateCheckEnabled(next);
    showToast(
      next
        ? 'تم تفعيل البحث التلقائي عن التحديثات عند فتح التطبيق'
        : 'تم إيقاف البحث التلقائي عن التحديثات عند فتح التطبيق',
      'info'
    );
  };

  const handleSaveBusinessName = () => {
    settingsRepo.updateSettings({
      businessName: businessName.trim(),
      businessSubtitle: businessSubtitle.trim(),
      businessPhone: businessPhone.trim(),
      businessAddress: businessAddress.trim(),
    });
    showToast(isAr ? 'تم تحديث بيانات المحل والفواتير' : 'Business info saved', 'success');
  };

  const handleSetPin = async () => {
    setPinError('');
    const normalized = normalizeArabicDigits(newPin).trim();
    if (!/^\d{4,6}$/.test(normalized)) {
      setPinError(isAr ? 'أدخل رمزاً من 4 إلى 6 أرقام.' : 'Enter a 4 to 6 digit PIN.');
      return;
    }
    const hashed = await hashPin(normalized);
    settingsRepo.updateSettings({
      appLockEnabled: true,
      appLockPinHash: hashed,
    });
    setNewPin('');
    showToast(isAr ? 'تم تفعيل قفل التطبيق برمز PIN بنجاح' : 'App PIN lock enabled', 'success');
  };

  const handleDisablePin = () => {
    const keepLockForBio = Boolean(settings.biometricEnabled);
    settingsRepo.updateSettings({
      appLockEnabled: keepLockForBio,
      appLockPinHash: undefined,
    });
    showToast(
      isAr ? 'تم إيقاف رمز PIN' : 'PIN code disabled',
      'info'
    );
  };

  const handleToggleBiometric = async () => {
    setPinError('');
    if (settings.biometricEnabled) {
      const keepLockForPin = Boolean(settings.appLockPinHash);
      settingsRepo.updateSettings({
        biometricEnabled: false,
        biometricCredentialId: undefined,
        appLockEnabled: keepLockForPin,
      });
      showToast(
        isAr ? 'تم إيقاف فتح التطبيق ببصمة الإصبع' : 'Biometric unlock disabled',
        'info'
      );
      return;
    }

    setBioLoading(true);
    try {
      const res = await enrollBiometric(settings.businessName || 'Waffi');
      if (!res.success) {
        setPinError(
          res.error ||
            (isAr ? 'تعذر تفعيل المصادقة البيومترية.' : 'Could not enroll biometrics.')
        );
        return;
      }
      settingsRepo.updateSettings({
        appLockEnabled: true,
        biometricEnabled: true,
        biometricCredentialId: res.credentialId,
      });
      showToast(
        isAr
          ? 'تم تفعيل فتح التطبيق ببصمة الإصبع / المصادقة البيومترية بنجاح'
          : 'Fingerprint / biometric unlock enabled',
        'success'
      );
    } finally {
      setBioLoading(false);
    }
  };

  const handleResetAll = () => {
    db.runInTransaction((draft) => {
      const empty = createEmptySnapshot();
      draft.accounts = [];
      draft.ledger_transactions = [];
      draft.attachments = [];
      draft.cash_accounts = [];
      draft.payment_promises = [];
      draft.reminders = [];
      draft.debt_receipts = [];
      draft.app_settings = {
        ...empty.app_settings,
        onboardingCompleted: true,
        language: settings.language,
        defaultCurrency: settings.defaultCurrency,
        theme: settings.theme,
      };
    });
    setConfirmReset(false);
    showToast(isAr ? 'تم مسح جميع البيانات المحلية' : 'Local ledger cleared', 'info');
  };

  return (
    <>
    <AppModal
      open={open}
      onClose={onClose}
      title={isAr ? 'الإعدادات والتفضيلات' : 'Settings & Preferences'}
      subtitle={
        isAr
          ? 'تخصيص اللغة، العملة الافتراضية، المظهر، الأمان، والنسخ الاحتياطي'
          : 'Configure language, currency, appearance, security, and backups'
      }
      size="lg"
    >
      <div className="max-h-[78vh] overflow-y-auto px-1 pb-16 pb-safe space-y-5">
        {/* Settings Section Switcher: General vs Updates */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setSettingsTab('GENERAL')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
              settingsTab === 'GENERAL'
                ? 'bg-[#0B3D2E] text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {isAr ? 'الإعدادات العامة والنسخ' : 'General & Backup'}
          </button>
          <button
            type="button"
            onClick={() => setSettingsTab('UPDATES')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              settingsTab === 'UPDATES'
                ? 'bg-[#0B3D2E] text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#C9A227]" />
            <span>{isAr ? 'التحديثات' : 'Updates'}</span>
          </button>
        </div>

        {settingsTab === 'UPDATES' ? (
          <UpdatesPanel />
        ) : (
          <>
        {/* Business Profile (Used on Classic A4 Invoices & Reports) */}
        <div className="space-y-2.5">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {isAr ? 'اسم النشاط التجاري (يظهر في ترويسة الفاتورة)' : 'Business Name'}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder={isAr ? 'مثال: waffi-plus' : 'Your shop or business name'}
              className="flex-1 min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
            <AppButton size="sm" onClick={handleSaveBusinessName}>
              {isAr ? 'حفظ' : 'Save'}
            </AppButton>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={businessSubtitle}
              onChange={(e) => setBusinessSubtitle(e.target.value)}
              placeholder={isAr ? 'النشاط: للجوالات والإكسسوارات' : 'Subtitle'}
              className="min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={businessPhone}
              onChange={(e) => setBusinessPhone(e.target.value)}
              placeholder={isAr ? 'جوال المحل للفواتير' : 'Store Phone'}
              className="min-h-[38px] px-3 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              placeholder={isAr ? 'عنوان المحل للفواتير' : 'Store Address'}
              className="min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Language & Theme */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <Globe className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span>{isAr ? 'اللغة واتجاه الواجهة' : 'Language & Direction'}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => settingsRepo.updateSettings({ language: Language.AR })}
                className={`min-h-[38px] text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  lang === Language.AR
                    ? 'bg-[#0B3D2E] text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                العربية (RTL)
              </button>
              <button
                type="button"
                onClick={() => settingsRepo.updateSettings({ language: Language.EN })}
                className={`min-h-[38px] text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  lang === Language.EN
                    ? 'bg-[#0B3D2E] text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                English (LTR)
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              {settings.theme === ThemeMode.DARK ? (
                <Moon className="w-4 h-4 text-[#C9A227]" />
              ) : (
                <Sun className="w-4 h-4 text-[#C9A227]" />
              )}
              <span>{isAr ? 'مظهر التطبيق' : 'Appearance'}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => settingsRepo.updateSettings({ theme: ThemeMode.LIGHT })}
                className={`min-h-[38px] text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  settings.theme === ThemeMode.LIGHT
                    ? 'bg-[#0B3D2E] text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {isAr ? 'فاتح' : 'Light'}
              </button>
              <button
                type="button"
                onClick={() => settingsRepo.updateSettings({ theme: ThemeMode.DARK })}
                className={`min-h-[38px] text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  settings.theme === ThemeMode.DARK
                    ? 'bg-[#0B3D2E] text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {isAr ? 'داكن' : 'Dark'}
              </button>
            </div>
          </div>
        </div>

        {/* Default Currency */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {isAr ? 'العملة الافتراضية للحسابات الجديدة' : 'Default Currency for New Accounts'}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {ALL_CURRENCIES.map((c) => {
              const active = settings.defaultCurrency === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => settingsRepo.updateSettings({ defaultCurrency: c as Currency })}
                  className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {c} · {isAr ? CURRENCY_CONFIGS[c].symbolAr : CURRENCY_CONFIGS[c].symbolEn}
                </button>
              );
            })}
          </div>
        </div>

        {/* App Lock PIN & Biometric Fingerprint Authentication */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Fingerprint className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span>
                {isAr
                  ? 'بصمة الإصبع وقفل التطبيق'
                  : 'Fingerprint & App Lock'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {settings.appLockEnabled &&
                (Boolean(settings.appLockPinHash) || Boolean(settings.biometricEnabled)) && (
                  <AppButton
                    size="sm"
                    variant="outline"
                    icon={
                      settings.biometricEnabled ? (
                        <Fingerprint className="w-3.5 h-3.5" />
                      ) : (
                        <Lock className="w-3.5 h-3.5" />
                      )
                    }
                    onClick={lockApp}
                  >
                    {isAr ? 'قفل التطبيق بالبصمة الآن' : 'Lock App Now'}
                  </AppButton>
                )}
              {Boolean(settings.appLockPinHash) && (
                <AppButton size="sm" variant="ghost" onClick={handleDisablePin}>
                  {isAr ? 'إلغاء PIN' : 'Remove PIN'}
                </AppButton>
              )}
            </div>
          </div>

          {/* Biometric Fingerprint Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/90">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0B3D2E]/10 dark:bg-[#0B3D2E]/40 text-[#0B3D2E] dark:text-[#C9A227] flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <span>
                    {isAr
                      ? 'فتح التطبيق ببصمة الإصبع / المصادقة البيومترية'
                      : 'Fingerprint / Biometric Unlock'}
                  </span>
                  {settings.biometricEnabled && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                      <CheckCircle2 className="w-3 h-3" />
                      {isAr ? 'مفعّل' : 'Active'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'افتح التطبيق بسرعة وأمان باستخدام مستشعر البصمة أو التعرف البيومتري في جهازك.'
                    : 'Unlock quickly and securely using your device fingerprint or biometric sensor.'}
                </p>
              </div>
            </div>

            <AppButton
              size="sm"
              variant={settings.biometricEnabled ? 'outline' : 'primary'}
              disabled={bioLoading}
              icon={<Fingerprint className="w-3.5 h-3.5" />}
              onClick={handleToggleBiometric}
            >
              {bioLoading
                ? isAr
                  ? 'جارٍ التسجيل...'
                  : 'Enrolling...'
                : settings.biometricEnabled
                ? isAr
                  ? 'إيقاف البصمة'
                  : 'Disable Biometrics'
                : isAr
                ? 'تفعيل البصمة'
                : 'Enable Fingerprint'}
            </AppButton>
          </div>

          {/* PIN Code Input Row */}
          <div className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={newPin}
              onChange={(e) => {
                setNewPin(e.target.value);
                setPinError('');
              }}
              placeholder={
                settings.appLockPinHash
                  ? isAr
                    ? 'تغيير رمز القفل PIN (4-6 أرقام)'
                    : 'Change PIN (4-6 digits)'
                  : isAr
                  ? 'تعيين رمز قفل PIN احتياطي (4-6 أرقام)'
                  : 'Set PIN (4-6 digits)'
              }
              className="flex-1 min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl"
            />
            <AppButton size="sm" variant="outline" onClick={handleSetPin}>
              {isAr ? 'حفظ PIN' : 'Set PIN'}
            </AppButton>
          </div>
          {pinError && <p className="text-xs text-red-600 dark:text-red-400">{pinError}</p>}
        </div>

        {/* مساعد وفّي الذكي — Gemini API Key Settings & Live Connectivity Test */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#0B3D2E] text-[#C9A227] border border-[#C9A227]/60 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  {isAr ? 'المساعد الذكي (Gemini API)' : 'Waffi Smart Assistant (Gemini API)'}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {isAr
                    ? 'احفظ مفتاح Gemini محلياً للذكاء الاصطناعي المتقدم وتفريغ الصوت. بدون مفتاح أو إنترنت، يعمل المساعد تلقائياً في الوضع المحلي من بيانات متجرك.'
                    : 'Save Gemini API Key locally for advanced AI & voice transcription. Works offline seamlessly from local store data.'}
                </p>
              </div>
            </div>

            {assistantConfigured !== null && (
              <span
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  assistantConfigured
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                }`}
              >
                {assistantConfigured
                  ? isAr
                    ? 'مفتاح محفوظ'
                    : 'Key Saved'
                  : isAr
                  ? 'الوضع المحلي'
                  : 'Offline Mode'}
              </span>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
              {isAr ? 'مفتاح Gemini API Key' : 'Gemini API Key'}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <input
                  type={showGeminiKey ? 'text' : 'password'}
                  dir="ltr"
                  value={geminiApiKeyInput}
                  onChange={(e) => {
                    setGeminiApiKeyInput(e.target.value);
                    setGeminiTestResult(null);
                  }}
                  placeholder="AIzaSy..."
                  className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                />
                <button
                  type="button"
                  onClick={() => setShowGeminiKey((v) => !v)}
                  className="absolute inset-y-0 right-2.5 text-[10.5px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showGeminiKey ? 'إخفاء' : 'إظهار'}
                </button>
              </div>
              <div className="flex gap-2 shrink-0">
                <AppButton
                  size="sm"
                  variant="primary"
                  disabled={savingGeminiKey}
                  onClick={() => void handleSaveGeminiKey()}
                >
                  {savingGeminiKey ? 'جارٍ الحفظ...' : 'حفظ'}
                </AppButton>
                <AppButton
                  size="sm"
                  variant="outline"
                  disabled={testingGeminiKey}
                  icon={
                    testingGeminiKey ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )
                  }
                  onClick={() => void handleTestGeminiConnection()}
                >
                  {testingGeminiKey ? 'جارٍ الفحص...' : 'فحص الاتصال'}
                </AppButton>
              </div>
            </div>

            {geminiTestResult && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border ${
                  geminiTestResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                    : geminiTestResult.status === 'offline'
                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                    : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                }`}
              >
                {geminiTestResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{geminiTestResult.message}</span>
              </div>
            )}
          </div>
        </div>

        {/* حول التطبيق — About App Section */}
        <div className="p-4 rounded-2xl bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/25 border border-[#C9A227]/60 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
              <Info className="w-4 h-4" />
              <span>{isAr ? 'حول التطبيق' : 'About App'}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveOverlay('about')}
              className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227] hover:underline cursor-pointer"
            >
              {isAr ? 'تواصل معنا / عرض التفاصيل' : 'Contact Us / View About'}
            </button>
          </div>

          <div className="flex items-start gap-3.5">
            <WaffiLogoMark size={48} />
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-extrabold text-[#0B3D2E] dark:text-white">
                  Waffi - وفّي
                </span>
                <span className="text-xs font-extrabold text-[#C9A227]">
                  وفّي .. دينك واضح
                </span>
              </div>
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-relaxed">
                تطبيق وفّي لتحصيل الديون وإدارة حسابات العملاء متعدد العملات
              </p>

              {/* Check for Updates Button & Current Version */}
              <div className="pt-2 space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    الإصدار الحالي: <span className="font-num">v{APP_VERSION}</span>
                  </div>
                  <AppButton
                    size="sm"
                    variant="primary"
                    disabled={checkingUpdate}
                    icon={
                      checkingUpdate ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )
                    }
                    onClick={handleCheckForUpdates}
                  >
                    {checkingUpdate ? 'جاري البحث عن تحديثات...' : 'البحث عن تحديث جديد'}
                  </AppButton>
                </div>

                {updateFeedback && (
                  <div
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border ${
                      updateFeedback.kind === 'up_to_date'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    {updateFeedback.kind === 'up_to_date' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    <span>{updateFeedback.text}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Automatic Daily Update Check Toggle */}
          <div className="pt-2.5 border-t border-[#C9A227]/30 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                البحث التلقائي عن التحديثات عند فتح التطبيق
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                يفحص التحديثات بصمت مرة واحدة يومياً ويعرض تنبيهاً فقط عند توفر إصدار جديد.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoUpdateEnabled}
              aria-label="البحث التلقائي عن التحديثات عند فتح التطبيق"
              onClick={handleToggleAutoUpdate}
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
        </div>

        {/* Backup & Clear */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <LocalTransferBackupCard />

          <AppButton
            fullWidth
            variant="outline"
            icon={<Database className="w-4 h-4" />}
            onClick={() => {
              onClose();
              setActiveTab('backup');
            }}
          >
            {isAr ? 'فتح شاشة النسخ الاحتياطي الكاملة' : 'Open Full Backup Screen'}
          </AppButton>

          {!confirmReset ? (
            <AppButton
              fullWidth
              variant="ghost"
              className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
              icon={<Trash2 className="w-4 h-4" />}
              onClick={() => setConfirmReset(true)}
            >
              {isAr ? 'مسح كافة البيانات المحلية' : 'Clear All Local Data'}
            </AppButton>
          ) : (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-red-700 dark:text-red-300">
                {isAr
                  ? 'هل أنت متأكد من مسح كل الحسابات والحركات؟'
                  : 'Clear all local accounts and transactions?'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <AppButton size="sm" variant="outline" onClick={() => setConfirmReset(false)}>
                  {isAr ? 'تراجع' : 'Cancel'}
                </AppButton>
                <AppButton size="sm" variant="danger" onClick={handleResetAll}>
                  {isAr ? 'تأكيد المسح' : 'Confirm Clear'}
                </AppButton>
              </div>
            </div>
          )}
        </div>
          </>
        )}
      </div>
    </AppModal>

    <AppUpdateModal
      release={availableRelease}
      onClose={() => setAvailableRelease(null)}
    />
    </>
  );
};
