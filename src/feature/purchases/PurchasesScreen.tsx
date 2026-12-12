import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  FileText,
  PlusCircle,
  RotateCcw,
  TrendingDown,
  Truck,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import {
  CURRENCY_CONFIGS,
  formatMinorAmount,
  getTodayIsoDate,
} from '../../core/formatting/formatters';
import { AppCard } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';
import { AddPurchaseSection } from './AddPurchaseSection';
import { PurchaseInvoicesSection } from './PurchaseInvoicesSection';
import { SuppliersSection } from './SuppliersSection';
import { PurchaseReturnsSection } from './PurchaseReturnsSection';

type PurchaseTabId = 'ADD' | 'INVOICES' | 'SUPPLIERS' | 'RETURNS';

export const PurchasesScreen: React.FC = () => {
  const { snapshot } = useLedger();
  const { invoices, suppliers, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const today = getTodayIsoDate();
  const monthPrefix = today.slice(0, 7);

  const [activeTab, setActiveTab] = useState<PurchaseTabId>('ADD');
  const [returnInvoiceId, setReturnInvoiceId] = useState<string | null>(null);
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

  const summary = useMemo(() => {
    const activePurchases = invoices.filter(
      (i) => i.type === 'PURCHASE' && i.status !== 'CANCELLED'
    );
    let todayMinor = 0;
    let monthMinor = 0;

    for (const inv of activePurchases) {
      const converted = convertMinorBySettings(
        inv.totalMinor,
        inv.currency,
        displayCurrency,
        currencySettings
      );
      if (inv.date === today) todayMinor += converted;
      if (inv.date.startsWith(monthPrefix)) monthMinor += converted;
    }

    const totalSupplierDebtMinor = suppliers.reduce(
      (sum, s) =>
        sum +
        convertMinorBySettings(
          s.debtMinor,
          s.currency,
          displayCurrency,
          currencySettings
        ),
      0
    );

    return {
      todayMinor,
      monthMinor,
      totalSupplierDebtMinor,
      totalInvoices: invoices.filter((i) => i.type === 'PURCHASE').length,
    };
  }, [invoices, suppliers, today, monthPrefix, displayCurrency, currencySettings]);

  const handleStartReturn = (invoiceId: string) => {
    setReturnInvoiceId(invoiceId);
    setActiveTab('RETURNS');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-l from-[#0B3D2E] via-[#0F523E] to-[#082E22] text-white border border-[#C9A227]/70 p-4 sm:p-5 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {isAr ? 'إدارة المشتريات والموردين' : 'Purchases & Suppliers'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-[#C9A227] text-[#0B3D2E]">
                {isAr ? 'مرتبط بالمخزون' : 'Stock Synced'}
              </span>
            </div>
            <p className="text-xs text-emerald-100/85">
              {isAr
                ? 'فواتير شراء تزيد المخزون تلقائياً، حسابات الموردين وكشف الحساب، ومرتجع المشتريات'
                : 'Purchase invoices that increase stock automatically, suppliers, and returns'}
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

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <AppCard padding="sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'مشتريات اليوم' : "Today's Purchases"}
            </span>
            <TrendingDown className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
          </div>
          <div dir="ltr" className="text-xl font-extrabold font-num text-slate-900 dark:text-white w-fit">
            {formatMinorAmount(summary.todayMinor, displayCurrency, lang)}
          </div>
        </AppCard>

        <AppCard padding="sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'مشتريات الشهر' : 'Monthly Purchases'}
            </span>
            <CalendarDays className="w-4 h-4 text-[#C9A227]" />
          </div>
          <div dir="ltr" className="text-xl font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A] w-fit">
            {formatMinorAmount(summary.monthMinor, displayCurrency, lang)}
          </div>
        </AppCard>

        <AppCard padding="sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'ديون الموردين (عليك)' : 'Supplier Payables'}
            </span>
            <Truck className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <div
            dir="ltr"
            className={`text-xl font-extrabold font-num w-fit ${
              summary.totalSupplierDebtMinor > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatMinorAmount(summary.totalSupplierDebtMinor, displayCurrency, lang)}
          </div>
        </AppCard>
      </div>

      {/* 4 Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('ADD')}
          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            activeTab === 'ADD' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <PlusCircle className="w-4 h-4" />
          <span>{isAr ? 'إضافة فاتورة شراء' : 'Add Purchase'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('INVOICES')}
          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            activeTab === 'INVOICES' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>
            {isAr ? 'قائمة فواتير المشتريات' : 'Purchase Invoices'} ({summary.totalInvoices})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('SUPPLIERS')}
          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            activeTab === 'SUPPLIERS' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <Truck className="w-4 h-4" />
          <span>
            {isAr ? 'الموردين' : 'Suppliers'} ({suppliers.length})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('RETURNS')}
          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            activeTab === 'RETURNS' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          <span>{isAr ? 'مرتجع المشتريات' : 'Purchase Returns'}</span>
        </button>
      </div>

      {activeTab === 'ADD' && <AddPurchaseSection displayCurrency={displayCurrency} />}
      {activeTab === 'INVOICES' && (
        <PurchaseInvoicesSection
          displayCurrency={displayCurrency}
          onStartReturn={handleStartReturn}
        />
      )}
      {activeTab === 'SUPPLIERS' && <SuppliersSection displayCurrency={displayCurrency} />}
      {activeTab === 'RETURNS' && (
        <PurchaseReturnsSection
          displayCurrency={displayCurrency}
          preselectedInvoiceId={returnInvoiceId}
        />
      )}
    </div>
  );
};
