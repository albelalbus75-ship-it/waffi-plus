import React, { useMemo } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  BarChart3,
  Package,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { SALE_UNIT_CONFIG } from '../../domain/model/erpTypes';
import {
  CURRENCY_CONFIGS,
  formatMinorAmount,
  getTodayIsoDate,
} from '../../core/formatting/formatters';
import { AppCard } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import {
  buildCashBoxLedger,
  calculateProfitAndLoss,
} from '../../core/erp/accountingUtils';
import { useLedger } from '../../state/LedgerContext';

function shiftIsoDate(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export const AccountingDashboardSection: React.FC<{
  displayCurrency: Currency;
}> = ({ displayCurrency }) => {
  const { snapshot } = useLedger();
  const erp = useErpData();
  const { items, invoices, customers, suppliers, currencySettings } = erp;
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const today = getTodayIsoDate();
  const monthPrefix = today.slice(0, 7);

  const activeSaleInvoices = useMemo(
    () => invoices.filter((inv) => inv.type === 'SALE' && inv.status !== 'CANCELLED'),
    [invoices]
  );

  const metrics = useMemo(() => {
    let todaySalesMinor = 0;
    let monthSalesMinor = 0;

    for (const inv of activeSaleInvoices) {
      const val = convertMinorBySettings(
        inv.totalMinor,
        inv.currency,
        displayCurrency,
        currencySettings
      );
      if (inv.date === today) todaySalesMinor += val;
      if (inv.date.startsWith(monthPrefix)) monthSalesMinor += val;
    }

    const pnl = calculateProfitAndLoss(erp, displayCurrency);
    const cashLedger = buildCashBoxLedger(erp, displayCurrency);

    const customerDebtMinor = customers.reduce(
      (sum, c) =>
        sum +
        convertMinorBySettings(
          c.debtMinor,
          c.currency,
          displayCurrency,
          currencySettings
        ),
      0
    );

    const supplierDebtMinor = suppliers.reduce(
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

    const inventoryValueMinor = items.reduce(
      (sum, it) =>
        sum +
        convertMinorBySettings(
          Math.round(it.purchasePriceMinor * it.quantity),
          it.currency,
          displayCurrency,
          currencySettings
        ),
      0
    );

    return {
      todaySalesMinor,
      monthSalesMinor,
      netProfitMinor: pnl.netProfitMinor,
      customerDebtMinor,
      supplierDebtMinor,
      cashBalanceMinor: cashLedger.currentBalanceMinor,
      inventoryValueMinor,
    };
  }, [
    activeSaleInvoices,
    erp,
    customers,
    suppliers,
    items,
    today,
    monthPrefix,
    displayCurrency,
    currencySettings,
  ]);

  const last30Days = useMemo(() => {
    const days: Array<{ date: string; dayNum: string; totalMinor: number }> = [];
    for (let offset = -29; offset <= 0; offset++) {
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
      days.push({
        date: dateStr,
        dayNum: dateStr.slice(8, 10),
        totalMinor,
      });
    }
    return days;
  }, [activeSaleInvoices, today, displayCurrency, currencySettings]);

  const max30DayMinor = useMemo(
    () => Math.max(1, ...last30Days.map((d) => d.totalMinor)),
    [last30Days]
  );

  const top5Items = useMemo(() => {
    const map = new Map<
      string,
      { itemId: string; itemName: string; soldPieces: number; revenueMinor: number }
    >();
    for (const inv of activeSaleInvoices) {
      for (const line of inv.items) {
        const netQty = Math.max(0, line.quantity - (line.returnedQty ?? 0));
        if (netQty <= 0) continue;
        const mult =
          line.unitMultiplier ?? (line.unit ? SALE_UNIT_CONFIG[line.unit].multiplier : 1);
        const pieces = Math.round(netQty * mult * 100) / 100;
        const rev = convertMinorBySettings(
          Math.round(netQty * line.unitPriceMinor),
          inv.currency,
          displayCurrency,
          currencySettings
        );
        const cur = map.get(line.itemId) ?? {
          itemId: line.itemId,
          itemName: line.itemName,
          soldPieces: 0,
          revenueMinor: 0,
        };
        cur.soldPieces += pieces;
        cur.revenueMinor += rev;
        map.set(line.itemId, cur);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.soldPieces - a.soldPieces)
      .slice(0, 5);
  }, [activeSaleInvoices, displayCurrency, currencySettings]);

  const maxTopSold = useMemo(
    () => Math.max(1, ...top5Items.map((i) => i.soldPieces)),
    [top5Items]
  );

  return (
    <div className="space-y-5">
      {/* Top 6 Accounting KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {/* Card 1: Today & Monthly Sales */}
        <AppCard className="bg-gradient-to-br from-[#0B3D2E] to-[#0F523E] text-white border-[#C9A227]/70">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold text-[#E2C15A]">
              {isAr ? 'مبيعات اليوم / الشهر' : "Today / Month Sales"}
            </span>
            <TrendingUp className="w-4 h-4 text-[#C9A227]" />
          </div>
          <div dir="ltr" className="text-2xl font-extrabold font-num w-fit">
            {formatMinorAmount(metrics.todaySalesMinor, displayCurrency, lang)}
          </div>
          <div className="text-xs text-emerald-100/90 mt-1.5 font-num flex items-center gap-1.5">
            <span>{isAr ? 'مبيعات الشهر:' : 'This Month:'}</span>
            <strong dir="ltr">
              {formatMinorAmount(metrics.monthSalesMinor, displayCurrency, lang)}
            </strong>
          </div>
        </AppCard>

        {/* Card 2: Net Profit */}
        <AppCard>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'صافي الربح' : 'Net Profit'}
            </span>
            <TrendingUp
              className={`w-4 h-4 ${
                metrics.netProfitMinor >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600'
              }`}
            />
          </div>
          <div
            dir="ltr"
            className={`text-2xl font-extrabold font-num w-fit ${
              metrics.netProfitMinor >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatMinorAmount(metrics.netProfitMinor, displayCurrency, lang, {
              showSign: true,
            })}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {isAr
              ? 'مبيعات - تكلفة البضاعة - مصاريف'
              : 'Sales - COGS - Expenses'}
          </p>
        </AppCard>

        {/* Card 3: Customer Debts (Receivables) */}
        <AppCard>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي ديون الزبائن (لك)' : 'Customer Receivables'}
            </span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div
            dir="ltr"
            className="text-2xl font-extrabold font-num text-emerald-700 dark:text-emerald-400 w-fit"
          >
            {formatMinorAmount(metrics.customerDebtMinor, displayCurrency, lang)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {isAr ? 'لك عند الناس (الزبائن)' : 'Owed by customers'}
          </p>
        </AppCard>

        {/* Card 4: Supplier Debts (Payables) */}
        <AppCard>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي ديون الموردين (عليك)' : 'Supplier Payables'}
            </span>
            <ArrowUpRight className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <div
            dir="ltr"
            className={`text-2xl font-extrabold font-num w-fit ${
              metrics.supplierDebtMinor > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-800 dark:text-white'
            }`}
          >
            {formatMinorAmount(metrics.supplierDebtMinor, displayCurrency, lang)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {isAr ? 'عليك للناس (الموردين)' : 'Owed to suppliers'}
          </p>
        </AppCard>

        {/* Card 5: Cash Box Balance */}
        <AppCard>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'رصيد الصندوق (الكاش في الدرج)' : 'Cash Box Balance'}
            </span>
            <Wallet className="w-4 h-4 text-[#C9A227]" />
          </div>
          <div
            dir="ltr"
            className={`text-2xl font-extrabold font-num w-fit ${
              metrics.cashBalanceMinor >= 0
                ? 'text-[#0B3D2E] dark:text-[#E2C15A]'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatMinorAmount(metrics.cashBalanceMinor, displayCurrency, lang)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {isAr ? 'صافي حركة الكاش الداخل والخارج' : 'Net cash inflows - outflows'}
          </p>
        </AppCard>

        {/* Card 6: Current Inventory Value */}
        <AppCard>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'قيمة المخزون الحالية' : 'Current Inventory Value'}
            </span>
            <Package className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
          </div>
          <div
            dir="ltr"
            className="text-2xl font-extrabold font-num text-slate-900 dark:text-white w-fit"
          >
            {formatMinorAmount(metrics.inventoryValueMinor, displayCurrency, lang)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 font-num">
            {isAr ? `${items.length} صنف بسعر الشراء` : `${items.length} items at cost`}
          </p>
        </AppCard>
      </div>

      {/* 2 Charts: Last 30 Days Sales + Top 5 Best-Selling Items */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 30-Day Sales Chart */}
        <AppCard className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <BarChart3 className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span>{isAr ? 'مبيعات آخر 30 يوم' : 'Last 30 Days Sales'}</span>
            </div>
            <span className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              {CURRENCY_CONFIGS[displayCurrency].nameAr}
            </span>
          </div>

          <div className="flex items-end gap-1 h-40 pt-3 overflow-x-auto">
            {last30Days.map((day, idx) => {
              const pct =
                day.totalMinor > 0
                  ? Math.max(10, Math.round((day.totalMinor / max30DayMinor) * 100))
                  : 4;
              const isToday = day.date === today;
              return (
                <div
                  key={day.date}
                  className="flex-1 min-w-[8px] flex flex-col items-center justify-end h-full gap-1"
                  title={`${day.date}: ${formatMinorAmount(
                    day.totalMinor,
                    displayCurrency,
                    lang
                  )}`}
                >
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className={`w-full rounded-t transition-all ${
                        day.totalMinor > 0
                          ? isToday
                            ? 'bg-[#C9A227]'
                            : 'bg-[#0B3D2E] dark:bg-emerald-500'
                          : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  {(idx % 5 === 0 || isToday) && (
                    <span className="text-[9px] font-num text-slate-400">
                      {day.dayNum}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </AppCard>

        {/* Top 5 Best-Selling Items */}
        <AppCard className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Award className="w-4 h-4 text-[#C9A227]" />
              <span>{isAr ? 'أكثر 5 أصناف مبيعاً' : 'Top 5 Selling Items'}</span>
            </div>
            <span className="text-xs font-num text-slate-400">
              {isAr ? 'بالكمية' : 'By Qty'}
            </span>
          </div>

          {top5Items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد مبيعات مسجلة بعد.' : 'No sales recorded yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {top5Items.map((it, idx) => {
                const widthPct = Math.max(8, Math.round((it.soldPieces / maxTopSold) * 100));
                return (
                  <div key={it.itemId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                        {idx + 1}. {it.itemName}
                      </span>
                      <span className="font-num font-bold text-[#0B3D2E] dark:text-[#E2C15A] shrink-0">
                        {it.soldPieces} {isAr ? 'حبة' : 'pcs'} ·{' '}
                        <span dir="ltr">
                          {formatMinorAmount(it.revenueMinor, displayCurrency, lang)}
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-l from-[#0B3D2E] to-[#C9A227]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </AppCard>
      </div>
    </div>
  );
};
