import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CalendarCheck2,
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  FileSpreadsheet,
  FolderKanban,
  Headphones,
  Home,
  Info,
  LogOut,
  Menu,
  MonitorSmartphone,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  X,
  AlertCircle,
  Gift,
} from 'lucide-react';
import { App as CapacitorApp } from '@capacitor/app';
import { shareWaffiApp } from './core/share/shareApp';
import { AppDestination, Language } from './domain/model/types';
import { getStrings } from './core/i18n/strings';
import { AppButton, AppModal, BrandLogo, WaffiLogoMark } from './core/designsystem/components';
import { FirebaseErrorBoundary } from './core/firebase/FirebaseErrorBoundary';
import { LedgerProvider, useLedger } from './state/LedgerContext';
import { WaffiLoginScreen } from './feature/auth/WaffiLoginScreen';
import {
  ContactSupportModal,
  DeveloperContactScreen,
} from './feature/auth/DeveloperContactScreen';
import { AppLockScreen } from './feature/lock/AppLockScreen';
import { HomeScreen } from './feature/home/HomeScreen';
import { AccountsScreen } from './feature/accounts/AccountsScreen';
import { AccountTypesScreen } from './feature/accounts/AccountTypesScreen';
import { AccountDetailsScreen } from './feature/accounts/AccountDetailsScreen';
import { AccountFormModal } from './feature/accounts/AccountFormModal';
import { TransactionsScreen } from './feature/transactions/TransactionsScreen';
import { TransactionFormModal } from './feature/transactions/TransactionFormModal';
import { CollectionsScreen } from './feature/collections/CollectionsScreen';
import { FinanceScreen } from './feature/finance/FinanceScreen';
import { InventoryScreen } from './feature/inventory/InventoryScreen';
import { SalesScreen } from './feature/sales/SalesScreen';
import { PurchasesScreen } from './feature/purchases/PurchasesScreen';
import { AccountingScreen } from './feature/accounting/AccountingScreen';
import { ReportsLibraryScreen } from './feature/reports/ReportsLibraryScreen';
import { AccountStatementScreen } from './feature/statement/AccountStatementScreen';
import { SettingsModal } from './feature/settings/SettingsModal';
import { BackupScreen } from './feature/backup/BackupScreen';
import { DeviceSyncScreen } from './feature/sync/DeviceSyncScreen';
import { SystemAuditScreen } from './feature/audit/SystemAuditScreen';
import {
  buildFullLocalBackup,
  importFullLocalBackup,
  mergeFullLocalBackup,
} from './core/backup/fullLocalBackup';
import { getWaffiDesktopBridge } from './core/sync/desktopSyncBridge';
import { RemindersModal } from './feature/reminders/RemindersModal';
import { GlobalSearchModal } from './feature/search/GlobalSearchModal';
import { WaffiAssistantWidget } from './feature/assistant/WaffiAssistantWidget';
import { ReferralDashboardModal } from './feature/referral/ReferralDashboardModal';
import { ReferralScreen } from './feature/referral/ReferralScreen';
import { APP_VERSION } from './version';
import {
  AppReleaseInfo,
  checkForAppUpdate,
  markDailyAutoUpdateCheckDone,
  shouldRunDailyAutoUpdateCheck,
} from './core/update/appUpdateService';
import { AppUpdateModal } from './feature/update/AppUpdateModal';

const AboutAppModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onOpenContactSupport: () => void;
  language: Language;
}> = ({ open, onClose, onOpenContactSupport, language }) => {
  const isAr = language === Language.AR;

  return (
    <AppModal open={open} onClose={onClose} title={isAr ? 'حول التطبيق' : 'About App'} size="md">
      <div className="space-y-5 text-center py-3">
        <div className="flex flex-col items-center space-y-3">
          <WaffiLogoMark size={76} />
          <h2 className="text-2xl font-extrabold text-[#0B3D2E] dark:text-white tracking-tight">
            Waffi - وفّي
          </h2>
          <div className="text-xs font-extrabold text-[#C9A227]">وفّي .. دينك واضح</div>
        </div>

        <div className="p-4 rounded-2xl bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/25 border border-[#C9A227]/50 text-center">
          <p className="text-sm sm:text-base font-bold text-[#0B3D2E] dark:text-white leading-relaxed">
            تطبيق وفّي لتحصيل الديون وإدارة حسابات العملاء متعدد العملات
          </p>
        </div>

        <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
          {isAr ? 'رقم الإصدار:' : 'Version:'} <span className="font-num">v{APP_VERSION}</span>
        </div>

        <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
          <AppButton
            fullWidth
            variant="primary"
            onClick={() => {
              onClose();
              onOpenContactSupport();
            }}
          >
            {isAr ? 'تواصل معنا' : 'Contact Us'}
          </AppButton>
          <AppButton fullWidth variant="outline" onClick={onClose}>
            {isAr ? 'إغلاق' : 'Close'}
          </AppButton>
        </div>
      </div>
    </AppModal>
  );
};

const WaffiShell: React.FC = () => {
  const {
    snapshot,
    db,
    authReady,
    firebaseUser,
    activeUser,
    cloudSyncStatus,
    completeLogin,
    logoutUser,
    triggerCloudSyncNow,
    activeTab,
    setActiveTab,
    selectedAccountId,
    activeOverlay,
    setActiveOverlay,
    accountModalState,
    closeAccountModal,
    transactionModalState,
    openTransactionModal,
    closeTransactionModal,
    toasts,
    showToast,
    dismissToast,
    isLocked,
  } = useLedger();

  const [sideMenuOpen, setSideMenuOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [assistantOpenRequest, setAssistantOpenRequest] = useState(false);
  const [autoUpdateRelease, setAutoUpdateRelease] = useState<AppReleaseInfo | null>(null);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  useEffect(() => {
    const handleBackButton = async () => {
      if (activeOverlay) {
        setActiveOverlay(null);
        return;
      }
      if (accountModalState.open) {
        closeAccountModal();
        return;
      }
      if (transactionModalState.open) {
        closeTransactionModal();
        return;
      }
      if (activeTab === 'home') {
        setExitConfirmOpen(true);
      } else {
        setActiveTab('home');
      }
    };

    const listenerPromise = CapacitorApp.addListener('backButton', () => {
      void handleBackButton();
    });

    return () => {
      listenerPromise.then((l: { remove: () => Promise<void> }) => l.remove()).catch(() => {});
    };
  }, [activeTab, activeOverlay, accountModalState.open, transactionModalState.open]);

  useEffect(() => {
    if (!authReady || !activeUser || isLocked) return;
    if (!shouldRunDailyAutoUpdateCheck()) return;

    let active = true;
    markDailyAutoUpdateCheckDone();

    void checkForAppUpdate().then((result) => {
      if (active && result.status === 'update_available') {
        setAutoUpdateRelease(result.release);
      }
    });

    return () => {
      active = false;
    };
  }, [authReady, activeUser, isLocked]);

  useEffect(() => {
    const bridge = getWaffiDesktopBridge();
    if (!bridge?.onSyncIncoming) return;
    const unsubscribe = bridge.onSyncIncoming((incoming) => {
      try {
        if (incoming.mode === 'REPLACE') {
          const res = importFullLocalBackup(incoming.payload, db);
          showToast(
            `تم استلام واستبدال البيانات من ${incoming.deviceName} (${res.itemsCount} صنف)`,
            'info'
          );
        } else {
          const res = mergeFullLocalBackup(incoming.payload, db);
          showToast(
            `تمت المزامنة والدمج من ${incoming.deviceName} (+${res.addedCount} سجل، ${res.updatedCount} محدّث)`,
            'success'
          );
        }
        if (bridge.syncUpdateSnapshot) {
          void bridge.syncUpdateSnapshot(buildFullLocalBackup(db));
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'تعذر دمج بيانات المزامنة الواردة',
          'error'
        );
      }
    });
    return unsubscribe;
  }, [db, showToast]);

  const handleShareApp = async () => {
    const result = await shareWaffiApp();
    if (result === 'copied') {
      showToast('تم نسخ رابط التحميل', 'success');
    }
  };

  const settings = snapshot.app_settings;
  const lang = settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const pendingRemindersCount = useMemo(
    () => snapshot.reminders.filter((r) => !r.completed).length,
    [snapshot.reminders]
  );

  // Wait for Firebase Auth readiness before rendering login or workspace
  if (!authReady) {
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        className="min-h-[100dvh] bg-[#0B3D2E] text-white flex flex-col items-center justify-center gap-4 p-6"
      >
        <WaffiLogoMark size={64} />
        <div className="text-lg font-extrabold tracking-tight">وَفّي - Waffi</div>
        <div className="w-6 h-6 border-2 border-[#C9A227] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Unified Login & First-Run Admin Setup Screen (Firebase Google Sign-In + Local Auth)
  if (!activeUser) {
    return (
      <WaffiLoginScreen
        businessName={settings.businessName}
        biometricEnabled={Boolean(settings.biometricEnabled)}
        biometricCredentialId={settings.biometricCredentialId}
        onLoginSuccess={completeLogin}
      />
    );
  }

  // Optional App PIN / Biometric lock
  if (isLocked) {
    return <AppLockScreen />;
  }

  // Primary navigation destinations with Home (الرئيسية) placed in the exact center (index 2 of 5)
  const primaryNavItems: Array<{
    id: AppDestination;
    label: string;
    icon: React.ReactNode;
    isCenterHome?: boolean;
  }> = [
    { id: 'accounts', label: s.nav.accounts, icon: <Users className="w-4 h-4" /> },
    { id: 'transactions', label: s.nav.transactions, icon: <ArrowLeftRight className="w-4 h-4" /> },
    {
      id: 'home',
      label: s.nav.home,
      icon: <Home className="w-5 h-5" />,
      isCenterHome: true,
    },
    { id: 'collections', label: s.nav.collections, icon: <CalendarCheck2 className="w-4 h-4" /> },
    { id: 'finance', label: s.nav.finance, icon: <Wallet className="w-4 h-4" /> },
  ];

  // Store & Accounting Modules (المخزون، المبيعات، المشتريات، المحاسبة)
  const storeNavItems: Array<{
    id: AppDestination;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'inventory',
      label: s.nav.inventory,
      icon: <Package className="w-4 h-4" />,
    },
    {
      id: 'sales',
      label: s.nav.sales,
      icon: <ShoppingCart className="w-4 h-4" />,
    },
    {
      id: 'purchases',
      label: s.nav.purchases,
      icon: <Truck className="w-4 h-4" />,
    },
    {
      id: 'accounting',
      label: s.nav.accounting,
      icon: <BookOpen className="w-4 h-4" />,
    },
  ];

  // Secondary Modules: Account Types, Reports Library, Official Account Statement, and Cloud Backup
  const secondaryNavItems: Array<{
    id: AppDestination;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'account_types',
      label: s.nav.accountTypes,
      icon: <FolderKanban className="w-4 h-4" />,
    },
    {
      id: 'reports',
      label: s.nav.reports,
      icon: <BarChart3 className="w-4 h-4" />,
    },
    {
      id: 'account_statement',
      label: s.nav.accountStatement,
      icon: <FileSpreadsheet className="w-4 h-4" />,
    },
    {
      id: 'device_sync',
      label: s.nav.deviceSync,
      icon: <MonitorSmartphone className="w-4 h-4" />,
    },
    {
      id: 'system_audit',
      label: s.nav.systemAudit,
      icon: <ClipboardCheck className="w-4 h-4" />,
    },
  ];

  const renderMainScreen = () => {
    if (activeTab === 'accounts' && selectedAccountId) {
      return <AccountDetailsScreen accountId={selectedAccountId} />;
    }
    switch (activeTab) {
      case 'home':
        return <HomeScreen />;
      case 'accounts':
        return <AccountsScreen />;
      case 'account_types':
        return <AccountTypesScreen />;
      case 'transactions':
        return <TransactionsScreen />;
      case 'collections':
        return <CollectionsScreen />;
      case 'finance':
        return <FinanceScreen />;
      case 'inventory':
        return <InventoryScreen />;
      case 'sales':
        return <SalesScreen />;
      case 'purchases':
        return <PurchasesScreen />;
      case 'accounting':
        return <AccountingScreen />;
      case 'reports':
        return <ReportsLibraryScreen />;
      case 'backup':
        return <BackupScreen />;
      case 'device_sync':
        return <DeviceSyncScreen />;
      case 'system_audit':
        return <SystemAuditScreen />;
      case 'developer':
        return <DeveloperContactScreen onBack={() => setActiveTab('home')} />;
      case 'account_statement':
        return <AccountStatementScreen />;
      case 'referral':
        return <ReferralScreen />;
      default:
        return <HomeScreen />;
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-[100dvh] bg-[#F4F7FB] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row"
    >
      {/* Slide-over Side Menu Drawer (القائمة الجانبية: تحتوي على مكتبة التقارير، نوع الحساب، الإعدادات، وحول التطبيق) */}
      {sideMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex"
          onClick={() => setSideMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full shadow-2xl border-e border-slate-200 dark:border-slate-800 flex flex-col justify-between overflow-y-auto"
          >
            <div>
              {/* Drawer Header */}
              <div className="p-4 bg-[#0B3D2E] text-white border-b-4 border-[#C9A227] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <WaffiLogoMark size={38} />
                  <div>
                    <div className="font-extrabold text-sm text-white">وَفّي - Waffi</div>
                    <div className="text-[11px] font-bold text-[#C9A227]">وفّي .. دينك واضح</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSideMenuOpen(false)}
                  className="p-1.5 rounded-xl text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Drawer Links */}
              <div className="p-3 space-y-4">
                <div className="space-y-1.5">
                  <div className="px-2 py-1 text-[11px] font-bold text-slate-400">
                    {isAr ? 'إدارة المتجر والمحاسبة' : 'Store & Accounting'}
                  </div>
                  {storeNavItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setSideMenuOpen(false);
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0B3D2E] text-white'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className={active ? 'text-[#C9A227]' : 'text-[#0B3D2E] dark:text-[#C9A227]'}>
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <div className="px-2 py-1 text-[11px] font-bold text-slate-400">
                    {isAr ? 'التقارير والتصنيفات' : 'Reports & Categories'}
                  </div>
                  {secondaryNavItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setSideMenuOpen(false);
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0B3D2E] text-white'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className={active ? 'text-[#C9A227]' : 'text-[#0B3D2E] dark:text-[#C9A227]'}>
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <div className="px-2 py-1 text-[11px] font-bold text-slate-400">
                    {isAr ? 'الإعدادات والنظام' : 'Settings & System'}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSideMenuOpen(false);
                      setActiveOverlay('settings');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                    <span>{s.common.settings}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSideMenuOpen(false);
                      setActiveTab('backup');
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold transition-colors cursor-pointer ${
                      activeTab === 'backup'
                        ? 'bg-[#0B3D2E] text-white'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Cloud
                      className={`w-4 h-4 ${
                        activeTab === 'backup' ? 'text-[#C9A227]' : 'text-[#0B3D2E] dark:text-[#C9A227]'
                      }`}
                    />
                    <span>{s.common.backup}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSideMenuOpen(false);
                      setAssistantOpenRequest(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Bot className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                    <span>{isAr ? 'مساعد وفّي الذكي' : 'Waffi AI Assistant'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSideMenuOpen(false);
                      setActiveTab('referral');
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold transition-colors cursor-pointer ${
                      activeTab === 'referral'
                        ? 'bg-[#0B3D2E] text-white'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Gift
                      className={`w-4 h-4 ${
                        activeTab === 'referral' ? 'text-[#C9A227]' : 'text-[#0B3D2E] dark:text-[#C9A227]'
                      }`}
                    />
                    <span>{isAr ? 'برنامج الإحالة والأرباح' : 'Refer & Earn'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSideMenuOpen(false);
                      setActiveTab('developer');
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold transition-colors cursor-pointer ${
                      activeTab === 'developer'
                        ? 'bg-[#0B3D2E] text-white'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Headphones
                      className={`w-4 h-4 ${
                        activeTab === 'developer'
                          ? 'text-[#C9A227]'
                          : 'text-[#0B3D2E] dark:text-[#C9A227]'
                      }`}
                    />
                    <span>{isAr ? 'الدعم الفني / المطور' : 'Developer & Support'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSideMenuOpen(false);
                      void handleShareApp();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                    <span>{isAr ? 'مشاركة التطبيق' : 'Share App'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSideMenuOpen(false);
                      setActiveOverlay('about');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Info className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                    <span>{isAr ? 'حول التطبيق' : 'About App'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="p-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {activeUser.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {firebaseUser
                      ? cloudSyncStatus === 'syncing'
                        ? 'جارٍ المزامنة مع Firebase...'
                        : cloudSyncStatus === 'synced'
                        ? 'متصل بمزامنة Firebase'
                        : 'حساب Firebase'
                      : 'حساب محلي بدون إنترنت'}
                  </div>
                </div>
                {firebaseUser && (
                  <button
                    type="button"
                    onClick={() => void triggerCloudSyncNow()}
                    title={isAr ? 'مزامنة الآن' : 'Sync now'}
                    className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B3D2E] dark:text-[#C9A227] hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        cloudSyncStatus === 'syncing' ? 'animate-spin' : ''
                      }`}
                    />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setSideMenuOpen(false);
                  void logoutUser();
                }}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Desktop Sidebar Navigation */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-e border-slate-200/90 dark:border-slate-800 sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="cursor-pointer focus-visible:outline-none"
          >
            <BrandLogo language={lang} />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-4 overflow-y-auto" aria-label="Main Navigation">
          <div className="space-y-2">
            {primaryNavItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl flex items-center gap-3 text-xs font-bold cursor-pointer glass-6d-base ${
                    item.isCenterHome
                      ? active
                        ? 'glass-6d-home-center scale-[1.02]'
                        : 'glass-6d-surface border-[#C9A227]/70 dark:border-[#C9A227]/70 text-[#0B3D2E] dark:text-[#C9A227]'
                      : active
                      ? 'glass-6d-primary'
                      : 'glass-6d-surface'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                  {item.isCenterHome && (
                    <span className="ms-auto text-[10px] px-1.5 py-0.5 rounded-md bg-white/20 text-current">
                      ★
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="px-2 py-0.5 text-[11px] font-bold text-slate-400 dark:text-slate-500">
              {isAr ? 'إدارة المتجر والمحاسبة' : 'Store & Accounting'}
            </div>
            {storeNavItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl flex items-center gap-3 text-xs font-bold cursor-pointer glass-6d-base ${
                    active ? 'glass-6d-primary' : 'glass-6d-surface'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="px-2 py-0.5 text-[11px] font-bold text-slate-400 dark:text-slate-500">
              {isAr ? 'التقارير والتصنيفات' : 'Reports & Categories'}
            </div>
            {secondaryNavItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl flex items-center gap-3 text-xs font-bold cursor-pointer glass-6d-base ${
                    active ? 'glass-6d-primary' : 'glass-6d-surface'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {activeUser.name}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {firebaseUser
                  ? cloudSyncStatus === 'syncing'
                    ? 'جارٍ المزامنة...'
                    : 'مزامنة Firebase نشطة'
                  : 'وضع محلي'}
              </div>
            </div>
            {firebaseUser && (
              <button
                type="button"
                onClick={() => void triggerCloudSyncNow()}
                title={isAr ? 'مزامنة Firebase الآن' : 'Sync Firebase'}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0B3D2E] dark:text-[#C9A227] hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`}
                />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer glass-6d-base ${
                activeTab === 'backup' ? 'glass-6d-primary' : 'glass-6d-surface'
              }`}
            >
              <Cloud className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span className="truncate">{s.common.backup}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveOverlay('settings')}
              className="min-h-[36px] px-2.5 py-1.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface"
            >
              <Settings className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span className="truncate">{s.common.settings}</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('developer')}
              className={`min-h-[34px] px-2 py-1.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer glass-6d-base ${
                activeTab === 'developer' ? 'glass-6d-primary' : 'glass-6d-surface'
              }`}
            >
              <Headphones className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span className="truncate">{isAr ? 'المطور' : 'Support'}</span>
            </button>
            <button
              type="button"
              onClick={() => void logoutUser()}
              className="min-h-[34px] px-2 py-1.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="truncate">{isAr ? 'خروج' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top App Bar (شريط العنوان) — Side Menu Trigger + Brand + Quick Actions */}
        <header className="sticky top-0 z-30 min-h-14 pt-[env(safe-area-inset-top)] bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-b border-[#C9A227]/40 dark:border-[#0B3D2E] px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Side Menu Button (القائمة الجانبية) */}
            <button
              type="button"
              onClick={() => setSideMenuOpen(true)}
              aria-label={isAr ? 'القائمة الجانبية' : 'Side Menu'}
              title={isAr ? 'القائمة الجانبية' : 'Side Menu'}
              className="w-[36px] h-[36px] rounded-xl flex items-center justify-center cursor-pointer glass-6d-base glass-6d-surface text-[#0B3D2E] dark:text-[#C9A227]"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className="lg:hidden cursor-pointer"
              aria-label={s.appName}
            >
              <BrandLogo language={lang} />
            </button>
            <div className="hidden lg:flex lg:items-center lg:gap-2.5 min-w-0">
              <span className="text-sm font-extrabold text-[#0B3D2E] dark:text-white truncate">
                {s.appName}
              </span>
              <span className="text-xs font-bold text-[#C9A227] truncate">
                {s.appSubtitle}
              </span>
              {settings.businessName && (
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                  · {settings.businessName}
                </span>
              )}
            </div>
          </div>

          {/* Condensed Top Bar Actions (Settings & About moved to Side Menu Drawer) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveOverlay('search')}
              aria-label={s.common.search}
              title={s.common.search}
              className="w-[34px] h-[34px] sm:w-auto sm:px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{s.common.search}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveOverlay('reminders')}
              aria-label={s.common.reminders}
              title={s.common.reminders}
              className="relative w-[34px] h-[34px] rounded-xl flex items-center justify-center cursor-pointer glass-6d-base glass-6d-surface"
            >
              <Bell className="w-3.5 h-3.5" />
              {pendingRemindersCount > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[10px] font-num font-bold flex items-center justify-center shadow-xs">
                  {pendingRemindersCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openTransactionModal()}
              aria-label={s.common.quickAdd}
              className="min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 glass-6d-base glass-6d-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'حركة' : 'Add'}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-28 lg:pb-10">
          {renderMainScreen()}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar — 6D Glass Dock with Home (الرئيسية) in the Center */}
      <nav
        aria-label="Bottom Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 glass-6d-dock pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center max-w-xl mx-auto px-2 gap-1.5">
          {primaryNavItems.map((item) => {
            const active = activeTab === item.id;
            if (item.isCenterHome) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative -mt-4 h-[52px] rounded-2xl flex flex-col items-center justify-center gap-0.5 cursor-pointer glass-6d-base ${
                    active
                      ? 'glass-6d-home-center scale-105'
                      : 'glass-6d-surface border-[#C9A227]/80 dark:border-[#C9A227]/80 text-[#0B3D2E] dark:text-[#C9A227]'
                  }`}
                >
                  {item.icon}
                  <span className="text-[10px] font-bold leading-tight truncate max-w-full px-1">
                    {item.label}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl cursor-pointer glass-6d-base ${
                  active
                    ? 'glass-6d-primary font-bold'
                    : 'glass-6d-surface text-slate-600 dark:text-slate-300 font-semibold'
                }`}
              >
                {item.icon}
                <span className="text-[10px] leading-tight truncate max-w-full px-0.5">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Overlays */}
      <AccountFormModal
        open={accountModalState.open}
        editAccountId={accountModalState.editAccountId}
        onClose={closeAccountModal}
      />
      <TransactionFormModal
        open={transactionModalState.open}
        preset={transactionModalState.preset}
        onClose={closeTransactionModal}
      />
      <SettingsModal
        open={activeOverlay === 'settings'}
        onClose={() => setActiveOverlay(null)}
      />
      <RemindersModal
        open={activeOverlay === 'reminders'}
        onClose={() => setActiveOverlay(null)}
      />
      <GlobalSearchModal
        open={activeOverlay === 'search'}
        onClose={() => setActiveOverlay(null)}
      />
      <ReferralDashboardModal
        open={activeOverlay === 'referral'}
        onClose={() => setActiveOverlay(null)}
      />
      <AppModal
        open={exitConfirmOpen}
        onClose={() => setExitConfirmOpen(false)}
        title={isAr ? 'تأكيد الخروج' : 'Confirm Exit'}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200">
            {isAr ? 'هل أنت متأكد من الخروج من التطبيق؟' : 'Are you sure you want to exit the app?'}
          </p>
          <div className="flex items-center gap-2.5 pt-2">
            <AppButton
              fullWidth
              variant="danger"
              onClick={() => {
                void CapacitorApp.exitApp();
              }}
            >
              {isAr ? 'نعم، خروج' : 'Yes, Exit'}
            </AppButton>
            <AppButton
              fullWidth
              variant="outline"
              onClick={() => setExitConfirmOpen(false)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </div>
      </AppModal>
      <AboutAppModal
        open={activeOverlay === 'about'}
        onClose={() => setActiveOverlay(null)}
        onOpenContactSupport={() => setSupportModalOpen(true)}
        language={lang}
      />
      <ContactSupportModal
        isOpen={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
      />
      <WaffiAssistantWidget
        showFloatingTriggers={activeTab === 'home'}
        onOpenSupport={() => setSupportModalOpen(true)}
        externalOpen={assistantOpenRequest}
        onExternalOpenHandled={() => setAssistantOpenRequest(false)}
      />
      <AppUpdateModal
        release={autoUpdateRelease}
        onClose={() => setAutoUpdateRelease(null)}
      />

      {/* One-shot Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 start-4 end-4 sm:start-auto sm:end-6 z-50 flex flex-col gap-2 max-w-sm ms-auto pointer-events-none"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold ${
                toast.type === 'error'
                  ? 'bg-red-600 text-white border-red-700'
                  : toast.type === 'info'
                  ? 'bg-slate-900 text-white border-slate-800 dark:bg-slate-800'
                  : 'bg-[#0B3D2E] text-white border-[#C9A227]'
              }`}
            >
              <div className="flex items-center gap-2">
                {toast.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : toast.type === 'info' ? (
                  <Info className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{toast.text}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="p-0.5 opacity-80 hover:opacity-100 cursor-pointer"
                aria-label="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <FirebaseErrorBoundary>
      <LedgerProvider>
        <WaffiShell />
      </LedgerProvider>
    </FirebaseErrorBoundary>
  );
}
