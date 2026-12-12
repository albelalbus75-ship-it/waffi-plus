import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Award,
  FileSpreadsheet,
  Package,
  Printer,
  TrendingUp,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import {
  CURRENCY_CONFIGS,
  formatMinorAmount,
  getTodayIsoDate,
} from '../../core/formatting/formatters';
import { triggerBlobDownload } from '../../core/export/reportExporter';
import { AppButton, AppCard } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { calculateProfitAndLoss } from '../../core/erp/accountingUtils';
import { useLedger } from '../../state/LedgerContext';

type ReportType = 'PNL' | 'STOCK' | 'TOP_PARTIES';
type PeriodFilter = 'TODAY' | 'MONTH' | 'YEAR' | 'ALL';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const AccountingReportsSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, showToast } = useLedger();
  const erp = useErpData();
  const {
    items,
    invoices,
    customers,
    suppliers,
    openingBalances,
    adjustments,
    currencySettings,
  } = erp;

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const today = getTodayIsoDate();

  const [activeReport, setActiveReport] = useState<ReportType>('PNL');
  const [period, setPeriod] = useState<PeriodFilter>('MONTH');

  const datePrefix = useMemo(() => {
    if (period === 'TODAY') return today;
    if (period === 'MONTH') return today.slice(0, 7);
    if (period === 'YEAR') return today.slice(0, 4);
    return undefined;
  }, [period, today]);

  const pnl = useMemo(
    () => calculateProfitAndLoss(erp, displayCurrency, datePrefix),
    [erp, displayCurrency, datePrefix]
  );

  // Stock Accounting Summary:
  // Opening Stock + Purchases - Sales (at cost) + Net Adjustments = Closing Stock
  const stockReport = useMemo(() => {
    const matches = (d: string) => (!datePrefix ? true : d.startsWith(datePrefix));

    const openingStockMinor = openingBalances.entries.reduce(
      (sum, e) =>
        sum +
        convertMinorBySettings(
          e.totalValueMinor,
          e.currency,
          displayCurrency,
          currencySettings
        ),
      0
    );

    const purchasesMinor = invoices
      .filter(
        (i) => i.type === 'PURCHASE' && i.status !== 'CANCELLED' && matches(i.date)
      )
      .reduce(
        (sum, i) =>
          sum +
          convertMinorBySettings(
            i.totalMinor,
            i.currency,
            displayCurrency,
            currencySettings
          ),
        0
      );

    const salesCostMinor = invoices
      .filter((i) => i.type === 'SALE' && i.status !== 'CANCELLED' && matches(i.date))
      .reduce((sum, inv) => {
        const lineSum = inv.items.reduce((ls, line) => {
          const effQty = Math.max(0, line.quantity - (line.returnedQty ?? 0));
          return ls + Math.round(effQty * line.purchasePriceMinor);
        }, 0);
        return (
          sum +
          convertMinorBySettings(
            lineSum,
            inv.currency,
            displayCurrency,
            currencySettings
          )
        );
      }, 0);

    const adjustmentsNetMinor = adjustments
      .filter((a) => matches(a.date))
      .reduce(
        (sum, a) =>
          sum +
          convertMinorBySettings(
            a.differenceValueMinor,
            a.currency,
            displayCurrency,
            currencySettings
          ),
        0
      );

    const currentStockMinor = items.reduce(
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
      openingStockMinor,
      purchasesMinor,
      salesCostMinor,
      adjustmentsNetMinor,
      currentStockMinor,
    };
  }, [
    openingBalances.entries,
    invoices,
    adjustments,
    items,
    datePrefix,
    displayCurrency,
    currencySettings,
  ]);

  const topCustomers = useMemo(() => {
    const map = new Map<
      string,
      { name: string; phone?: string; count: number; totalMinor: number; debtMinor: number }
    >();
    for (const c of customers) {
      map.set(c.id, {
        name: c.name,
        phone: c.phone,
        count: 0,
        totalMinor: 0,
        debtMinor: convertMinorBySettings(
          c.debtMinor,
          c.currency,
          displayCurrency,
          currencySettings
        ),
      });
    }
    for (const inv of invoices) {
      if (inv.type !== 'SALE' || inv.status === 'CANCELLED' || !inv.partyId) continue;
      if (datePrefix && !inv.date.startsWith(datePrefix)) continue;
      const cur = map.get(inv.partyId);
      if (!cur) continue;
      cur.count += 1;
      cur.totalMinor += convertMinorBySettings(
        inv.totalMinor,
        inv.currency,
        displayCurrency,
        currencySettings
      );
    }
    return Array.from(map.values()).sort((a, b) => b.totalMinor - a.totalMinor);
  }, [customers, invoices, datePrefix, displayCurrency, currencySettings]);

  const topSuppliers = useMemo(() => {
    const map = new Map<
      string,
      { name: string; phone?: string; count: number; totalMinor: number; debtMinor: number }
    >();
    for (const s of suppliers) {
      map.set(s.id, {
        name: s.name,
        phone: s.phone,
        count: 0,
        totalMinor: 0,
        debtMinor: convertMinorBySettings(
          s.debtMinor,
          s.currency,
          displayCurrency,
          currencySettings
        ),
      });
    }
    for (const inv of invoices) {
      if (inv.type !== 'PURCHASE' || inv.status === 'CANCELLED' || !inv.partyId) continue;
      if (datePrefix && !inv.date.startsWith(datePrefix)) continue;
      const cur = map.get(inv.partyId);
      if (!cur) continue;
      cur.count += 1;
      cur.totalMinor += convertMinorBySettings(
        inv.totalMinor,
        inv.currency,
        displayCurrency,
        currencySettings
      );
    }
    return Array.from(map.values()).sort((a, b) => b.totalMinor - a.totalMinor);
  }, [suppliers, invoices, datePrefix, displayCurrency, currencySettings]);

  const periodLabelAr =
    period === 'TODAY'
      ? `اليوم (${today})`
      : period === 'MONTH'
      ? `الشهر (${today.slice(0, 7)})`
      : period === 'YEAR'
      ? `السنة (${today.slice(0, 4)})`
      : 'كامل الفترة';

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    if (activeReport === 'PNL') {
      const sheet = XLSX.utils.json_to_sheet([
        { البند: 'الفترة', القيمة: periodLabelAr },
        { البند: 'العملة', القيمة: CURRENCY_CONFIGS[displayCurrency].nameAr },
        {
          البند: 'إجمالي المبيعات',
          القيمة: formatMinorAmount(pnl.grossSalesMinor, displayCurrency, lang),
        },
        {
          البند: 'مرتجعات المبيعات (-)',
          القيمة: formatMinorAmount(pnl.salesReturnsMinor, displayCurrency, lang),
        },
        {
          البند: 'صافي المبيعات',
          القيمة: formatMinorAmount(pnl.netSalesMinor, displayCurrency, lang),
        },
        {
          البند: 'تكلفة البضاعة المباعة (-)',
          القيمة: formatMinorAmount(pnl.cogsMinor, displayCurrency, lang),
        },
        {
          البند: 'المصاريف (-)',
          القيمة: formatMinorAmount(pnl.expensesMinor, displayCurrency, lang),
        },
        {
          البند: 'صافي الربح',
          القيمة: formatMinorAmount(pnl.netProfitMinor, displayCurrency, lang, {
            showSign: true,
          }),
        },
      ]);
      XLSX.utils.book_append_sheet(wb, sheet, 'الأرباح والخسائر');
    } else if (activeReport === 'STOCK') {
      const sheet = XLSX.utils.json_to_sheet([
        {
          البند: 'قيمة المخزون أول المدة (الأرصدة الافتتاحية)',
          القيمة: formatMinorAmount(stockReport.openingStockMinor, displayCurrency, lang),
        },
        {
          البند: 'المشتريات (+)',
          القيمة: formatMinorAmount(stockReport.purchasesMinor, displayCurrency, lang),
        },
        {
          البند: 'المبيعات بسعر التكلفة (-)',
          القيمة: formatMinorAmount(stockReport.salesCostMinor, displayCurrency, lang),
        },
        {
          البند: 'التسويات',
          القيمة: formatMinorAmount(stockReport.adjustmentsNetMinor, displayCurrency, lang, {
            showSign: true,
          }),
        },
        {
          البند: 'قيمة المخزون آخر المدة (الحالية)',
          القيمة: formatMinorAmount(stockReport.currentStockMinor, displayCurrency, lang),
        },
      ]);
      XLSX.utils.book_append_sheet(wb, sheet, 'تقرير الجرد');
    } else {
      const custSheet = XLSX.utils.json_to_sheet(
        topCustomers.map((c) => ({
          الزبون: c.name,
          الجوال: c.phone || '—',
          'عدد الفواتير': c.count,
          'إجمالي المشتريات': formatMinorAmount(c.totalMinor, displayCurrency, lang),
          'المتبقي عليه': formatMinorAmount(c.debtMinor, displayCurrency, lang),
        }))
      );
      const suppSheet = XLSX.utils.json_to_sheet(
        topSuppliers.map((s) => ({
          المورد: s.name,
          الجوال: s.phone || '—',
          'عدد الفواتير': s.count,
          'إجمالي التوريدات': formatMinorAmount(s.totalMinor, displayCurrency, lang),
          'المتبقي له': formatMinorAmount(s.debtMinor, displayCurrency, lang),
        }))
      );
      XLSX.utils.book_append_sheet(wb, custSheet, 'أفضل الزبائن');
      XLSX.utils.book_append_sheet(wb, suppSheet, 'أفضل الموردين');
    }

    const wbArr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbArr], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    triggerBlobDownload(blob, `waffi-report-${activeReport.toLowerCase()}-${today}.xlsx`);
    showToast(isAr ? 'تم تصدير التقرير إلى Excel' : 'Report exported to Excel', 'success');
  };

  const handlePrint = () => {
    let bodyHtml = '';
    if (activeReport === 'PNL') {
      bodyHtml = `
        <h2>تقرير الأرباح والخسائر (${escapeHtml(periodLabelAr)})</h2>
        <table>
          <tr><td>إجمالي المبيعات</td><td>${escapeHtml(formatMinorAmount(pnl.grossSalesMinor, displayCurrency, lang))}</td></tr>
          <tr><td>مرتجعات المبيعات (-)</td><td>${escapeHtml(formatMinorAmount(pnl.salesReturnsMinor, displayCurrency, lang))}</td></tr>
          <tr><td>تكلفة البضاعة المباعة (-)</td><td>${escapeHtml(formatMinorAmount(pnl.cogsMinor, displayCurrency, lang))}</td></tr>
          <tr><td>المصاريف (-)</td><td>${escapeHtml(formatMinorAmount(pnl.expensesMinor, displayCurrency, lang))}</td></tr>
          <tr class="total"><td><strong>صافي الربح</strong></td><td><strong>${escapeHtml(formatMinorAmount(pnl.netProfitMinor, displayCurrency, lang, { showSign: true }))}</strong></td></tr>
        </table>`;
    } else if (activeReport === 'STOCK') {
      bodyHtml = `
        <h2>تقرير الجرد المحاسبي (${escapeHtml(periodLabelAr)})</h2>
        <table>
          <tr><td>قيمة المخزون أول المدة (الأرصدة الافتتاحية)</td><td>${escapeHtml(formatMinorAmount(stockReport.openingStockMinor, displayCurrency, lang))}</td></tr>
          <tr><td>المشتريات (+)</td><td>${escapeHtml(formatMinorAmount(stockReport.purchasesMinor, displayCurrency, lang))}</td></tr>
          <tr><td>المبيعات بسعر التكلفة (-)</td><td>${escapeHtml(formatMinorAmount(stockReport.salesCostMinor, displayCurrency, lang))}</td></tr>
          <tr><td>التسويات</td><td>${escapeHtml(formatMinorAmount(stockReport.adjustmentsNetMinor, displayCurrency, lang, { showSign: true }))}</td></tr>
          <tr class="total"><td><strong>قيمة المخزون آخر المدة (الحالية)</strong></td><td><strong>${escapeHtml(formatMinorAmount(stockReport.currentStockMinor, displayCurrency, lang))}</strong></td></tr>
        </table>`;
    } else {
      bodyHtml = `
        <h2>تقرير أفضل الزبائن والموردين (${escapeHtml(periodLabelAr)})</h2>
        <h3>أفضل الزبائن</h3>
        <table>
          <tr><th>الزبون</th><th>الفواتير</th><th>الإجمالي</th></tr>
          ${topCustomers
            .map(
              (c) =>
                `<tr><td>${escapeHtml(c.name)}</td><td>${c.count}</td><td>${escapeHtml(formatMinorAmount(c.totalMinor, displayCurrency, lang))}</td></tr>`
            )
            .join('')}
        </table>
        <h3>أفضل الموردين</h3>
        <table>
          <tr><th>المورد</th><th>الفواتير</th><th>الإجمالي</th></tr>
          ${topSuppliers
            .map(
              (s) =>
                `<tr><td>${escapeHtml(s.name)}</td><td>${s.count}</td><td>${escapeHtml(formatMinorAmount(s.totalMinor, displayCurrency, lang))}</td></tr>`
            )
            .join('')}
        </table>`;
    }

    const win = window.open('', '_blank', 'width=860,height=700');
    if (!win) {
      showToast(isAr ? 'اسمح بفتح النوافذ المنبثقة للطباعة' : 'Allow popups', 'error');
      return;
    }
    win.document.open();
    win.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>تقارير وفّي</title>
    <style>body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#0f172a}h2{color:#0B3D2E;border-bottom:2px solid #C9A227;padding-bottom:8px}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{border:1px solid #cbd5e1;padding:8px;text-align:right}th{background:#0B3D2E;color:#fff}.total td{background:#f0fdf4;color:#0B3D2E}</style>
    </head><body>${bodyHtml}</body></html>`);
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 250);
  };

  return (
    <div className="space-y-4">
      {/* Report Type + Period Filter + Export */}
      <AppCard padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'PNL', labelAr: 'تقرير الأرباح والخسائر', Icon: TrendingUp },
                { id: 'STOCK', labelAr: 'تقرير الجرد المحاسبي', Icon: Package },
                { id: 'TOP_PARTIES', labelAr: 'أفضل الزبائن والموردين', Icon: Award },
              ] as const
            ).map((tab) => {
              const Icon = tab.Icon;
              const active = activeReport === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveReport(tab.id)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer glass-6d-base ${
                    active ? 'glass-6d-primary' : 'glass-6d-surface'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.labelAr}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <AppButton
              size="sm"
              variant="outline"
              icon={<Printer className="w-3.5 h-3.5" />}
              onClick={handlePrint}
            >
              {isAr ? 'طباعة' : 'Print'}
            </AppButton>
            <AppButton
              size="sm"
              variant="success"
              icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
              onClick={handleExportExcel}
            >
              {isAr ? 'تصدير Excel' : 'Export Excel'}
            </AppButton>
          </div>
        </div>

        {/* Period Filter (Today / Month / Year / All) */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs font-bold text-slate-500">
            {isAr ? 'الفترة:' : 'Period:'}
          </span>
          {(
            [
              { id: 'TODAY', labelAr: 'اليوم' },
              { id: 'MONTH', labelAr: 'الشهر' },
              { id: 'YEAR', labelAr: 'السنة' },
              { id: 'ALL', labelAr: 'الكل' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer border ${
                period === p.id
                  ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                  : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              {p.labelAr}
            </button>
          ))}
        </div>
      </AppCard>

      {/* Report 1: Profit & Loss */}
      {activeReport === 'PNL' && (
        <AppCard className="space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {isAr ? `قائمة الأرباح والخسائر — ${periodLabelAr}` : 'Profit & Loss Statement'}
            </h3>
            <span className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              {CURRENCY_CONFIGS[displayCurrency].nameAr}
            </span>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex justify-between">
              <span className="font-semibold">{isAr ? 'إجمالي المبيعات' : 'Gross Sales'}</span>
              <span dir="ltr" className="font-num font-bold text-emerald-700 dark:text-emerald-400">
                {formatMinorAmount(pnl.grossSalesMinor, displayCurrency, lang)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex justify-between">
              <span className="font-semibold">{isAr ? '(-) مرتجعات المبيعات' : '(-) Sales Returns'}</span>
              <span dir="ltr" className="font-num font-bold text-amber-700 dark:text-amber-400">
                -{formatMinorAmount(pnl.salesReturnsMinor, displayCurrency, lang)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex justify-between">
              <span className="font-semibold">{isAr ? '(-) تكلفة البضاعة المباعة' : '(-) COGS'}</span>
              <span dir="ltr" className="font-num font-bold text-red-600 dark:text-red-400">
                -{formatMinorAmount(pnl.cogsMinor, displayCurrency, lang)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex justify-between">
              <span className="font-semibold">{isAr ? '(-) المصاريف التشغيلية' : '(-) Expenses'}</span>
              <span dir="ltr" className="font-num font-bold text-red-600 dark:text-red-400">
                -{formatMinorAmount(pnl.expensesMinor, displayCurrency, lang)}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/70 flex items-center justify-between">
              <div>
                <div className="text-sm font-extrabold">
                  {isAr ? 'صافي الربح (مبيعات - مرتجعات - تكلفة - مصاريف)' : 'Net Profit'}
                </div>
                {pnl.otherIncomeMinor > 0 && (
                  <div className="text-xs text-emerald-100/80 mt-0.5 font-num">
                    {isAr ? 'إيرادات أخرى إضافية: ' : 'Other income: '}
                    {formatMinorAmount(pnl.otherIncomeMinor, displayCurrency, lang)}
                  </div>
                )}
              </div>
              <div dir="ltr" className="text-2xl font-extrabold font-num text-[#C9A227]">
                {formatMinorAmount(pnl.netProfitMinor, displayCurrency, lang, {
                  showSign: true,
                })}
              </div>
            </div>
          </div>
        </AppCard>
      )}

      {/* Report 2: Inventory Accounting Flow */}
      {activeReport === 'STOCK' && (
        <AppCard className="space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {isAr ? `تقرير الجرد المحاسبي — ${periodLabelAr}` : 'Inventory Accounting Report'}
            </h3>
            <span className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              {CURRENCY_CONFIGS[displayCurrency].nameAr}
            </span>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex justify-between">
              <span className="font-bold text-[#0B3D2E] dark:text-emerald-200">
                {isAr
                  ? 'قيمة المخزون أول المدة (الأرصدة الافتتاحية)'
                  : 'Opening Inventory Balance'}
              </span>
              <span dir="ltr" className="font-num font-extrabold text-[#0B3D2E] dark:text-[#E2C15A]">
                {formatMinorAmount(stockReport.openingStockMinor, displayCurrency, lang)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex justify-between">
              <span className="font-semibold">{isAr ? '(+) المشتريات' : '(+) Purchases'}</span>
              <span dir="ltr" className="font-num font-bold text-blue-700 dark:text-blue-400">
                +{formatMinorAmount(stockReport.purchasesMinor, displayCurrency, lang)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex justify-between">
              <span className="font-semibold">{isAr ? '(-) المبيعات (بتكلفة البضاعة)' : '(-) Sales Cost'}</span>
              <span dir="ltr" className="font-num font-bold text-red-600 dark:text-red-400">
                -{formatMinorAmount(stockReport.salesCostMinor, displayCurrency, lang)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex justify-between">
              <span className="font-semibold">{isAr ? 'التسويات' : 'Adjustments'}</span>
              <span dir="ltr" className="font-num font-bold text-amber-700 dark:text-amber-400">
                {formatMinorAmount(stockReport.adjustmentsNetMinor, displayCurrency, lang, {
                  showSign: true,
                })}
              </span>
            </div>
            <div className="p-4 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/70 flex items-center justify-between">
              <span className="text-sm font-extrabold">
                {isAr ? 'قيمة المخزون آخر المدة (الحالية)' : 'Closing Inventory Value'}
              </span>
              <span dir="ltr" className="text-2xl font-extrabold font-num text-[#C9A227]">
                {formatMinorAmount(stockReport.currentStockMinor, displayCurrency, lang)}
              </span>
            </div>
          </div>
        </AppCard>
      )}

      {/* Report 3: Top Customers & Top Suppliers */}
      {activeReport === 'TOP_PARTIES' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <AppCard padding="none" className="overflow-hidden">
            <div className="px-4 py-3 bg-[#0B3D2E] text-white border-b-2 border-[#C9A227] font-bold text-sm">
              {isAr ? 'أفضل الزبائن' : 'Top Customers'}
            </div>
            {topCustomers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {isAr ? 'لا يوجد زبائن مسجلون بعد.' : 'No customers yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {topCustomers.map((c, idx) => (
                  <div
                    key={`${c.name}_${idx}`}
                    className="px-4 py-3 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-extrabold text-[#0B3D2E] dark:text-[#C9A227] me-2 font-num">
                        #{idx + 1}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">{c.name}</span>
                      <span className="text-slate-400 ms-2 font-num">
                        ({c.count} {isAr ? 'فاتورة' : 'inv'})
                      </span>
                    </div>
                    <span dir="ltr" className="font-extrabold font-num text-emerald-700 dark:text-emerald-400">
                      {formatMinorAmount(c.totalMinor, displayCurrency, lang)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </AppCard>

          <AppCard padding="none" className="overflow-hidden">
            <div className="px-4 py-3 bg-[#0B3D2E] text-white border-b-2 border-[#C9A227] font-bold text-sm">
              {isAr ? 'أفضل الموردين' : 'Top Suppliers'}
            </div>
            {topSuppliers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {isAr ? 'لا يوجد موردون مسجلون بعد.' : 'No suppliers yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {topSuppliers.map((s, idx) => (
                  <div
                    key={`${s.name}_${idx}`}
                    className="px-4 py-3 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-extrabold text-[#0B3D2E] dark:text-[#C9A227] me-2 font-num">
                        #{idx + 1}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">{s.name}</span>
                      <span className="text-slate-400 ms-2 font-num">
                        ({s.count} {isAr ? 'فاتورة' : 'inv'})
                      </span>
                    </div>
                    <span dir="ltr" className="font-extrabold font-num text-blue-700 dark:text-blue-400">
                      {formatMinorAmount(s.totalMinor, displayCurrency, lang)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </AppCard>
        </div>
      )}
    </div>
  );
};
