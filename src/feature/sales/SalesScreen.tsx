import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  FileText,
  Receipt,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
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
import { PosSection } from './PosSection';
import { SalesInvoicesSection } from './SalesInvoicesSection';
import { SalesReturnsSection } from './SalesReturnsSection';

type SalesTabId = 'POS' | 'INVOICES' | 'RETURNS';

function shiftIsoDate(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export const SalesScreen: React.FC = () => {
  const { snapshot } = useLedger();
  const { invoices, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const today = getTodayIsoDate();
  const monthPrefix = today.slice(0, 7);

  const [activeTab, setActiveTab] = useState<SalesTabId>('POS');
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

  const activeSaleInvoices = useMemo(
    () => invoices.filter((inv) => inv.type === 'SALE' && inv.status !== 'CANCELLED'),
    [invoices]
  );

  const salesSummary = useMemo(() => {
    let todayMinor = 0;
    let monthMinor = 0;
    let todayCount = 0;

    for (const inv of activeSaleInvoices) {
      const converted = convertMinorBySettings(
        inv.totalMinor,
        inv.currency,
        displayCurrency,
        currencySettings
      );
      if (inv.date === today) {
        todayMinor += converted;
        todayCount += 1;
      }
      if (inv.date.startsWith(monthPrefix)) {
        monthMinor += converted;
      }
    }

    return {
      todayMinor,
      monthMinor,
      totalCount: activeSaleInvoices.length,
      todayCount,
    };
  }, [activeSaleInvoices, today, monthPrefix, displayCurrency, currencySettings]);

  const last7DaysData = useMemo(() => {
    const days: Array<{ date: string; label: string; totalMinor: number }> = [];
    for (let offset = -6; offset <= 0; offset++) {
      const dateStr = shiftIsoDate(today, offset);
      const totalMinor = activeSaleInvoices
        .filter((inv) => inv.date === dateStr)
        .reduce(
          (sum, inv) =>
            sum +
            convertMinorBySettings(
              inv.totalMinor,
              inv.currency,
              displayCurrency,
              currencySettings
            ),
          0
        );

      const [, mm, dd] = dateStr.split('-');
      days.push({
        date: dateStr,
        label: `${dd}/${mm}`,
        totalMinor,
      });
    }
    return days;
  }, [activeSaleInvoices, today, displayCurrency, currencySettings]);

  const maxDayMinor = useMemo(
    () => Math.max(1, ...last7DaysData.map((d) => d.totalMinor)),
    [last7DaysData]
  );

  const handleStartReturn = (invoiceId: string) => {
    setReturnInvoiceId(invoiceId);
    setActiveTab('RETURNS');
  };

  return (
    <div className="space-y-5">
      {/* Waffi Sales Header + Currency Switcher */}
      <div className="rounded-2xl bg-gradient-to-l from-[#0B3D2E] via-[#0F523E] to-[#082E22] text-white border border-[#C9A227]/70 p-4 sm:p-5 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {isAr ? 'المبيعات ونقطة البيع (الكاشير)' : 'Sales & Point of Sale'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-[#C9A227] text-[#0B3D2E]">
                POS
              </span>
            </div>
            <p className="text-xs text-emerald-100/85">
              {isAr
                ? 'بيع سريع بالباركود أو الشبكة، خصم تلقائي من المخزون، وفواتير آجلة ونقدية مرتبطة بالمحاسبة'
                : 'Fast barcode POS with automatic inventory deduction and accounting integration'}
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

      {/* Top 3 Sales Report KPI Cards + 7-Day Simple Sales Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <AppCard padding="sm" className="flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isAr ? 'مبيعات اليوم' : "Today's Sales"}
              </span>
              <TrendingUp className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div
              dir="ltr"
              className="text-lg sm:text-xl font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A] w-fit"
            >
              {formatMinorAmount(salesSummary.todayMinor, displayCurrency, lang)}
            </div>
            <div className="text-[11px] text-slate-400 font-num mt-1">
              {isAr ? `${salesSummary.todayCount} فاتورة اليوم` : `${salesSummary.todayCount} today`}
            </div>
          </AppCard>

          <AppCard padding="sm" className="flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isAr ? 'مبيعات الشهر' : 'Monthly Sales'}
              </span>
              <CalendarDays className="w-4 h-4 text-[#C9A227]" />
            </div>
            <div
              dir="ltr"
              className="text-lg sm:text-xl font-extrabold font-num text-slate-900 dark:text-white w-fit"
            >
              {formatMinorAmount(salesSummary.monthMinor, displayCurrency, lang)}
            </div>
            <div className="text-[11px] text-slate-400 font-num mt-1">{monthPrefix}</div>
          </AppCard>

          <AppCard padding="sm" className="flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isAr ? 'عدد الفواتير' : 'Invoices Count'}
              </span>
              <Receipt className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            </div>
            <div className="text-2xl font-extrabold font-num text-slate-900 dark:text-white">
              {salesSummary.totalCount}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {isAr ? 'الفواتير المعتمدة' : 'Active invoices'}
            </div>
          </AppCard>
        </div>

        {/* Simple 7-Day Sales Bar Chart */}
        <AppCard padding="sm" className="lg:col-span-6 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <BarChart3 className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span>{isAr ? 'مبيعات آخر 7 أيام' : 'Last 7 Days Sales'}</span>
            </div>
            <span className="text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              {CURRENCY_CONFIGS[displayCurrency].nameAr}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-2 items-end h-24 pt-2">
            {last7DaysData.map((day) => {
              const pct =
                day.totalMinor > 0
                  ? Math.max(12, Math.round((day.totalMinor / maxDayMinor) * 100))
                  : 4;
              const isToday = day.date === today;
              return (
                <div
                  key={day.date}
                  className="flex flex-col items-center justify-end h-full gap-1"
                  title={`${day.date}: ${formatMinorAmount(
                    day.totalMinor,
                    displayCurrency,
                    lang
                  )}`}
                >
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className={`w-full max-w-[28px] rounded-t-lg transition-all ${
                        day.totalMinor > 0
                          ? isToday
                            ? 'bg-gradient-to-t from-[#0B3D2E] to-[#C9A227]'
                            : 'bg-[#0B3D2E]/80 dark:bg-emerald-600/80'
                          : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-num text-slate-500 dark:text-slate-400">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </AppCard>
      </div>

      {/* 3 Sub-Tabs: POS, Invoices List, Sales Returns */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('POS')}
          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            activeTab === 'POS' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          <span>{isAr ? 'نقطة البيع (الكاشير)' : 'POS Cashier'}</span>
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
            {isAr ? 'قائمة فواتير المبيعات' : 'Sales Invoices'} (
            {invoices.filter((i) => i.type === 'SALE').length})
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
          <span>{isAr ? 'مرتجع المبيعات' : 'Sales Returns'}</span>
        </button>
      </div>

      {/* Active Sales View */}
      {activeTab === 'POS' && <PosSection displayCurrency={displayCurrency} />}
      {activeTab === 'INVOICES' && (
        <SalesInvoicesSection
          displayCurrency={displayCurrency}
          onStartReturn={handleStartReturn}
          onNewSale={() => setActiveTab('POS')}
        />
      )}
      {activeTab === 'RETURNS' && (
        <SalesReturnsSection
          displayCurrency={displayCurrency}
          preselectedInvoiceId={returnInvoiceId}
        />
      )}
    </div>
  );
};
