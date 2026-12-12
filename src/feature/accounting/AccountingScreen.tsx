import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { CURRENCY_CONFIGS } from '../../core/formatting/formatters';
import { useErpData } from '../../data/local/erpStore';
import { useLedger } from '../../state/LedgerContext';
import { AccountingDashboardSection } from './AccountingDashboardSection';
import { PartyDebtSection } from './PartyDebtSection';
import { CashBoxSection } from './CashBoxSection';
import { JournalEntriesSection } from './JournalEntriesSection';
import { AccountingReportsSection } from './AccountingReportsSection';

type AccountingTabId =
  | 'DASHBOARD'
  | 'CUSTOMERS'
  | 'SUPPLIERS'
  | 'CASHBOX'
  | 'JOURNAL'
  | 'REPORTS';

export const AccountingScreen: React.FC = () => {
  const { snapshot } = useLedger();
  const { currencySettings, customers, suppliers, journalEntries } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [activeTab, setActiveTab] = useState<AccountingTabId>('DASHBOARD');
  const [displayCurrency, setDisplayCurrency] = useState<Currency>(
    currencySettings.primaryCurrency
  );

  const availableDisplayCurrencies = useMemo(
    () =>
      Array.from(
        new Set([currencySettings.primaryCurrency, ...currencySettings.secondaryCurrencies])
      ),
    [currencySettings.primaryCurrency, currencySettings.secondaryCurrencies]
  );

  useEffect(() => {
    if (!availableDisplayCurrencies.includes(displayCurrency)) {
      setDisplayCurrency(currencySettings.primaryCurrency);
    }
  }, [availableDisplayCurrencies, displayCurrency, currencySettings.primaryCurrency]);

  const tabs: Array<{
    id: AccountingTabId;
    labelAr: string;
    labelEn: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'DASHBOARD',
      labelAr: 'لوحة المحاسبة',
      labelEn: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'CUSTOMERS',
      labelAr: 'العملاء والديون',
      labelEn: 'Customers',
      icon: <Users className="w-4 h-4" />,
      badge: customers.length,
    },
    {
      id: 'SUPPLIERS',
      labelAr: 'الموردين والديون',
      labelEn: 'Suppliers',
      icon: <Truck className="w-4 h-4" />,
      badge: suppliers.length,
    },
    {
      id: 'CASHBOX',
      labelAr: 'الصندوق والمصاريف',
      labelEn: 'Cash & Expenses',
      icon: <Wallet className="w-4 h-4" />,
    },
    {
      id: 'JOURNAL',
      labelAr: 'القيود المحاسبية',
      labelEn: 'Journal Entries',
      icon: <BookOpen className="w-4 h-4" />,
      badge: journalEntries.length,
    },
    {
      id: 'REPORTS',
      labelAr: 'التقارير',
      labelEn: 'Reports',
      icon: <BarChart3 className="w-4 h-4" />,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header + Currency Switcher */}
      <div className="rounded-2xl bg-gradient-to-l from-[#0B3D2E] via-[#0F523E] to-[#082E22] text-white border border-[#C9A227]/70 p-4 sm:p-5 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {isAr ? 'نظام المحاسبة والتقارير المتكامل' : 'Accounting & Financial Reports'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-[#C9A227] text-[#0B3D2E]">
                {isAr ? '6 أقسام محاسبية' : '6 Modules'}
              </span>
            </div>
            <p className="text-xs text-emerald-100/85">
              {isAr
                ? 'مرتبط تلقائياً بالمخزون والمبيعات والمشتريات، مع الصندوق والقيود والأرباح والخسائر'
                : 'Linked automatically with Inventory, Sales, and Purchases'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-black/20 p-1.5 rounded-xl border border-white/15 shrink-0">
            <span className="text-[11px] font-bold text-[#E2C15A] px-2">
              {isAr ? 'العملة:' : 'Currency:'}
            </span>
            {availableDisplayCurrencies.map((curr) => {
              const cfg = CURRENCY_CONFIGS[curr];
              const active = displayCurrency === curr;
              return (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setDisplayCurrency(curr)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    active
                      ? 'bg-[#C9A227] text-[#0B3D2E] shadow-xs'
                      : 'text-white/85 hover:bg-white/10'
                  }`}
                >
                  {isAr ? cfg.nameAr : cfg.code}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 6 Accounting Section Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer glass-6d-base ${
                active ? 'glass-6d-primary' : 'glass-6d-surface'
              }`}
            >
              <span className={active ? 'text-[#C9A227]' : 'text-[#0B3D2E] dark:text-[#C9A227]'}>
                {tab.icon}
              </span>
              <span className="truncate">{isAr ? tab.labelAr : tab.labelEn}</span>
              {typeof tab.badge === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-num ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Section */}
      {activeTab === 'DASHBOARD' && (
        <AccountingDashboardSection displayCurrency={displayCurrency} />
      )}
      {activeTab === 'CUSTOMERS' && (
        <PartyDebtSection kind="CUSTOMER" displayCurrency={displayCurrency} />
      )}
      {activeTab === 'SUPPLIERS' && (
        <PartyDebtSection kind="SUPPLIER" displayCurrency={displayCurrency} />
      )}
      {activeTab === 'CASHBOX' && (
        <CashBoxSection displayCurrency={displayCurrency} />
      )}
      {activeTab === 'JOURNAL' && (
        <JournalEntriesSection displayCurrency={displayCurrency} />
      )}
      {activeTab === 'REPORTS' && (
        <AccountingReportsSection displayCurrency={displayCurrency} />
      )}
    </div>
  );
};
