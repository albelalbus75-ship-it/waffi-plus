import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  Play,
  Printer,
  ScanLine,
} from 'lucide-react';
import { Currency, Language } from '../../../domain/model/types';
import {
  AnnualStocktakeSummary,
  LOW_STOCK_THRESHOLD,
  StocktakeMatchStatus,
  StocktakeRecord,
  StocktakeType,
} from '../../../domain/model/erpTypes';
import {
  CURRENCY_CONFIGS,
  formatDateDisplay,
  formatMinorAmount,
  getTodayIsoDate,
  normalizeArabicDigits,
} from '../../../core/formatting/formatters';
import { triggerBlobDownload } from '../../../core/export/reportExporter';
import {
  AppButton,
  AppCard,
  EmptyState,
  SearchBar,
} from '../../../core/designsystem/components';
import { approveStocktake, useErpData } from '../../../data/local/erpStore';
import { convertMinorBySettings } from '../../../core/erp/currencyUtils';
import { useLedger } from '../../../state/LedgerContext';
import { BarcodeScannerModal } from '../BarcodeScannerModal';

type SubMode = 'DAILY' | 'ANNUAL' | 'REPORTS';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const StocktakeReportsSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, activeUser, showToast } = useLedger();
  const {
    items,
    categories,
    currencySettings,
    openingBalances,
    adjustments,
    stocktakes,
    invoices,
    journalEntries,
  } = useErpData();

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const today = getTodayIsoDate();
  const currentYear = new Date().getFullYear();

  const [subMode, setSubMode] = useState<SubMode>('DAILY');
  const [sessionActive, setSessionActive] = useState(false);
  const [sessionType, setSessionType] = useState<StocktakeType>('DAILY');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [countsInput, setCountsInput] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const startSession = (type: StocktakeType) => {
    const initial: Record<string, string> = {};
    for (const item of items) {
      initial[item.id] = String(item.quantity);
    }
    setCountsInput(initial);
    setSessionType(type);
    setSessionActive(true);
    setSearchQuery('');
  };

  const stocktakePreviewLines = useMemo(() => {
    return items.map((item) => {
      const raw = normalizeArabicDigits(countsInput[item.id] ?? String(item.quantity)).trim();
      const parsed = raw !== '' && /^\d+(\.\d{1,2})?$/.test(raw) ? Number(raw) : item.quantity;
      const actualQty = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : item.quantity;
      const diffQty = Math.round((actualQty - item.quantity) * 100) / 100;
      const matchStatus: StocktakeMatchStatus =
        diffQty === 0 ? 'MATCHED' : diffQty > 0 ? 'SURPLUS' : 'SHORTAGE';

      const sysDisplayMinor = convertMinorBySettings(
        Math.round(item.quantity * item.purchasePriceMinor),
        item.currency,
        displayCurrency,
        currencySettings
      );
      const actDisplayMinor = convertMinorBySettings(
        Math.round(actualQty * item.purchasePriceMinor),
        item.currency,
        displayCurrency,
        currencySettings
      );
      const diffDisplayMinor = actDisplayMinor - sysDisplayMinor;

      return {
        item,
        actualQty,
        diffQty,
        matchStatus,
        sysDisplayMinor,
        actDisplayMinor,
        diffDisplayMinor,
      };
    });
  }, [items, countsInput, displayCurrency, currencySettings]);

  const filteredPreviewLines = useMemo(() => {
    const q = normalizeArabicDigits(searchQuery).trim().toLowerCase();
    if (!q) return stocktakePreviewLines;
    return stocktakePreviewLines.filter(
      (l) =>
        l.item.name.toLowerCase().includes(q) ||
        (l.item.barcode?.toLowerCase().includes(q) ?? false)
    );
  }, [stocktakePreviewLines, searchQuery]);

  const previewTotals = useMemo(() => {
    let matchedCount = 0;
    let surplusCount = 0;
    let shortageCount = 0;
    let totalSysMinor = 0;
    let totalActMinor = 0;
    let totalDiffMinor = 0;
    let shortageAbsMinor = 0;

    for (const l of stocktakePreviewLines) {
      if (l.matchStatus === 'MATCHED') matchedCount += 1;
      else if (l.matchStatus === 'SURPLUS') surplusCount += 1;
      else shortageCount += 1;

      totalSysMinor += l.sysDisplayMinor;
      totalActMinor += l.actDisplayMinor;
      totalDiffMinor += l.diffDisplayMinor;
      if (l.diffDisplayMinor < 0) shortageAbsMinor += Math.abs(l.diffDisplayMinor);
    }

    const shortageRatePercent =
      totalSysMinor > 0 ? Math.round((shortageAbsMinor / totalSysMinor) * 10000) / 100 : 0;

    return {
      matchedCount,
      surplusCount,
      shortageCount,
      totalSysMinor,
      totalActMinor,
      totalDiffMinor,
      shortageRatePercent,
    };
  }, [stocktakePreviewLines]);

  const annualSummary = useMemo((): AnnualStocktakeSummary => {
    const yearPrefix = `${selectedYear}-`;

    const openingValueMinor = openingBalances.entries.reduce(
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

    const purchasesValueMinor = invoices
      .filter((inv) => inv.type === 'PURCHASE' && inv.date.startsWith(yearPrefix))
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

    const salesValueMinor = invoices
      .filter((inv) => inv.type === 'SALE' && inv.date.startsWith(yearPrefix))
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

    const adjustmentsNetMinor = adjustments
      .filter((adj) => adj.date.startsWith(yearPrefix))
      .reduce(
        (sum, adj) =>
          sum +
          convertMinorBySettings(
            adj.differenceValueMinor,
            adj.currency,
            displayCurrency,
            currencySettings
          ),
        0
      );

    const closingValueMinor = sessionActive
      ? previewTotals.totalActMinor
      : stocktakePreviewLines.reduce((sum, l) => sum + l.sysDisplayMinor, 0);

    return {
      openingValueMinor,
      purchasesValueMinor,
      salesValueMinor,
      adjustmentsNetMinor,
      closingValueMinor,
      shortageRatePercent: previewTotals.shortageRatePercent,
    };
  }, [
    selectedYear,
    openingBalances.entries,
    invoices,
    adjustments,
    displayCurrency,
    currencySettings,
    sessionActive,
    previewTotals,
    stocktakePreviewLines,
  ]);

  const handleApproveSession = () => {
    const counted: Record<string, number> = {};
    for (const l of stocktakePreviewLines) {
      counted[l.item.id] = l.actualQty;
    }

    const record = approveStocktake({
      type: sessionType,
      date: today,
      year: sessionType === 'ANNUAL' ? selectedYear : undefined,
      userName: activeUser?.name ?? 'مدير النظام',
      displayCurrency,
      countedQuantities: counted,
      annualSummary: sessionType === 'ANNUAL' ? annualSummary : undefined,
    });

    setSessionActive(false);
    showToast(
      isAr
        ? `تم اعتماد ${record.type === 'ANNUAL' ? 'الجرد السنوي' : 'الجرد اليومي'} وتحديث كميات المخزون تلقائياً`
        : 'Stocktake approved and inventory updated',
      'success'
    );
  };

  const handleExportExcel = (record?: StocktakeRecord) => {
    const targetLines = record
      ? record.lines.map((l) => ({
          name: l.itemName,
          barcode: l.barcode || '-',
          systemQty: l.systemQty,
          actualQty: l.actualQty,
          diffQty: l.differenceQty,
          status:
            l.matchStatus === 'MATCHED'
              ? 'مطابق'
              : l.matchStatus === 'SURPLUS'
              ? 'زيادة'
              : 'نقص',
          diffValue: formatMinorAmount(
            convertMinorBySettings(
              l.differenceValueMinor,
              l.currency,
              displayCurrency,
              currencySettings
            ),
            displayCurrency,
            lang,
            { showSign: true }
          ),
        }))
      : stocktakePreviewLines.map((l) => ({
          name: l.item.name,
          barcode: l.item.barcode || '-',
          systemQty: l.item.quantity,
          actualQty: l.actualQty,
          diffQty: l.diffQty,
          status:
            l.matchStatus === 'MATCHED'
              ? 'مطابق'
              : l.matchStatus === 'SURPLUS'
              ? 'زيادة'
              : 'نقص',
          diffValue: formatMinorAmount(l.diffDisplayMinor, displayCurrency, lang, {
            showSign: true,
          }),
        }));

    const rows = targetLines.map((l) => ({
      الصنف: l.name,
      الباركود: l.barcode,
      'الكمية الدفترية': l.systemQty,
      'الكمية الفعلية': l.actualQty,
      الفرق: l.diffQty,
      الحالة: l.status,
      'قيمة الفرق': l.diffValue,
    }));

    const summary = record?.annualSummary ?? annualSummary;
    const summaryRows = [
      { البند: 'السنة / التاريخ', القيمة: record?.date ?? `${selectedYear} (${today})` },
      { البند: 'عملة التقرير', القيمة: CURRENCY_CONFIGS[displayCurrency].nameAr },
      {
        البند: 'قيمة المخزون أول السنة',
        القيمة: formatMinorAmount(summary.openingValueMinor, displayCurrency, lang),
      },
      {
        البند: 'المشتريات خلال السنة',
        القيمة: formatMinorAmount(summary.purchasesValueMinor, displayCurrency, lang),
      },
      {
        البند: 'المبيعات خلال السنة',
        القيمة: formatMinorAmount(summary.salesValueMinor, displayCurrency, lang),
      },
      {
        البند: 'التسويات',
        القيمة: formatMinorAmount(summary.adjustmentsNetMinor, displayCurrency, lang, {
          showSign: true,
        }),
      },
      {
        البند: 'قيمة المخزون آخر السنة',
        القيمة: formatMinorAmount(summary.closingValueMinor, displayCurrency, lang),
      },
      { البند: 'نسبة العجز %', القيمة: `${summary.shortageRatePercent}%` },
    ];

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    const wsLines = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص الجرد');
    XLSX.utils.book_append_sheet(wb, wsLines, 'تفاصيل الأصناف');

    const wbArray = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbArray], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    triggerBlobDownload(blob, `تقرير-جرد-وفّي-${record?.date ?? today}.xlsx`);
    showToast(isAr ? 'تم تصدير تقرير الجرد إلى Excel' : 'Exported to Excel', 'success');
  };

  const handlePrintStocktake = (record?: StocktakeRecord) => {
    const summary = record?.annualSummary ?? annualSummary;
    const lines = record
      ? record.lines.map((l) => ({
          name: l.itemName,
          systemQty: l.systemQty,
          actualQty: l.actualQty,
          diffQty: l.differenceQty,
          status:
            l.matchStatus === 'MATCHED'
              ? 'مطابق'
              : l.matchStatus === 'SURPLUS'
              ? 'زيادة'
              : 'نقص',
          diffValue: formatMinorAmount(
            convertMinorBySettings(
              l.differenceValueMinor,
              l.currency,
              displayCurrency,
              currencySettings
            ),
            displayCurrency,
            lang,
            { showSign: true }
          ),
        }))
      : stocktakePreviewLines.map((l) => ({
          name: l.item.name,
          systemQty: l.item.quantity,
          actualQty: l.actualQty,
          diffQty: l.diffQty,
          status:
            l.matchStatus === 'MATCHED'
              ? 'مطابق'
              : l.matchStatus === 'SURPLUS'
              ? 'زيادة'
              : 'نقص',
          diffValue: formatMinorAmount(l.diffDisplayMinor, displayCurrency, lang, {
            showSign: true,
          }),
        }));

    const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>تقرير الجرد - وفّي</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; padding: 24px; color: #0f172a; }
  .header { border-bottom: 3px solid #C9A227; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: center; }
  .title { font-size: 20px; font-weight: bold; color: #0B3D2E; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 18px; }
  .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; }
  .box .lbl { font-size: 11px; color: #475569; }
  .box .val { font-size: 15px; font-weight: bold; margin-top: 4px; color: #0B3D2E; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: #0B3D2E; color: #fff; padding: 8px; text-align: right; }
  td { border-bottom: 1px solid #e2e8f0; padding: 7px 8px; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="title">تقرير جرد المخزون — وَفّي بلس</div>
      <div>التاريخ: ${escapeHtml(record?.date ?? today)} | العملة: ${escapeHtml(CURRENCY_CONFIGS[displayCurrency].nameAr)}</div>
    </div>
    <div>المستخدم: ${escapeHtml(record?.userName ?? activeUser?.name ?? 'مدير النظام')}</div>
  </div>
  <div class="grid">
    <div class="box"><div class="lbl">المخزون أول السنة</div><div class="val">${escapeHtml(formatMinorAmount(summary.openingValueMinor, displayCurrency, lang))}</div></div>
    <div class="box"><div class="lbl">المشتريات خلال السنة</div><div class="val">${escapeHtml(formatMinorAmount(summary.purchasesValueMinor, displayCurrency, lang))}</div></div>
    <div class="box"><div class="lbl">المبيعات خلال السنة</div><div class="val">${escapeHtml(formatMinorAmount(summary.salesValueMinor, displayCurrency, lang))}</div></div>
    <div class="box"><div class="lbl">التسويات</div><div class="val">${escapeHtml(formatMinorAmount(summary.adjustmentsNetMinor, displayCurrency, lang, { showSign: true }))}</div></div>
    <div class="box"><div class="lbl">المخزون آخر السنة</div><div class="val">${escapeHtml(formatMinorAmount(summary.closingValueMinor, displayCurrency, lang))}</div></div>
    <div class="box"><div class="lbl">نسبة العجز</div><div class="val">${summary.shortageRatePercent}%</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>الصنف</th>
        <th>بالبرنامج</th>
        <th>الفعلي</th>
        <th>الفرق</th>
        <th>الحالة</th>
        <th>قيمة الفرق</th>
      </tr>
    </thead>
    <tbody>
      ${lines
        .map(
          (l) => `<tr>
        <td>${escapeHtml(l.name)}</td>
        <td>${l.systemQty}</td>
        <td>${l.actualQty}</td>
        <td>${l.diffQty}</td>
        <td>${escapeHtml(l.status)}</td>
        <td>${escapeHtml(l.diffValue)}</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) {
      showToast(isAr ? 'اسمح بفتح النوافذ المنبثقة للطباعة' : 'Allow popups to print', 'error');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 250);
  };

  // Diverse Inventory Reports Data
  const categoryValuationRows = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        color: string;
        itemsCount: number;
        totalQty: number;
        costMinor: number;
        retailMinor: number;
      }
    >();

    for (const item of items) {
      const cat = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
      const key = cat?.id ?? 'UNCATEGORIZED';
      const cur = map.get(key) ?? {
        name: cat?.name ?? (isAr ? 'بدون تصنيف' : 'Uncategorized'),
        color: cat?.color ?? '#64748B',
        itemsCount: 0,
        totalQty: 0,
        costMinor: 0,
        retailMinor: 0,
      };
      cur.itemsCount += 1;
      cur.totalQty += item.quantity;
      cur.costMinor += convertMinorBySettings(
        Math.round(item.purchasePriceMinor * item.quantity),
        item.currency,
        displayCurrency,
        currencySettings
      );
      cur.retailMinor += convertMinorBySettings(
        Math.round(item.salePriceMinor * item.quantity),
        item.currency,
        displayCurrency,
        currencySettings
      );
      map.set(key, cur);
    }
    return Array.from(map.values());
  }, [items, categoryMap, displayCurrency, currencySettings, isAr]);

  const lowStockReportItems = useMemo(
    () => items.filter((i) => i.quantity < LOW_STOCK_THRESHOLD),
    [items]
  );

  return (
    <div className="space-y-5">
      {/* Sub-mode tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setSubMode('DAILY');
            setSessionActive(false);
          }}
          className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            subMode === 'DAILY' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>{isAr ? 'الجرد اليومي' : 'Daily Stocktake'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubMode('ANNUAL');
            setSessionActive(false);
          }}
          className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            subMode === 'ANNUAL' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <CalendarRange className="w-4 h-4" />
          <span>{isAr ? 'الجرد السنوي' : 'Annual Stocktake'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubMode('REPORTS');
            setSessionActive(false);
          }}
          className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer glass-6d-base ${
            subMode === 'REPORTS' ? 'glass-6d-primary' : 'glass-6d-surface'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>{isAr ? 'تقارير المخزون المتنوعة' : 'Inventory Reports'}</span>
        </button>
      </div>

      {/* DAILY / ANNUAL STOCKTAKE VIEW */}
      {(subMode === 'DAILY' || subMode === 'ANNUAL') && (
        <div className="space-y-4">
          {/* Annual Comprehensive Summary */}
          {subMode === 'ANNUAL' && (
            <AppCard className="space-y-4 border-[#C9A227]/60">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {isAr ? 'الملخص السنوي الشامل للمخزون' : 'Annual Inventory Summary'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'بضاعة أول السنة، المشتريات، المبيعات، التسويات، آخر السنة، ونسبة العجز'
                      : 'Opening stock, purchases, sales, adjustments, closing stock, and shortage rate'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="min-h-[38px] px-3 py-1 text-xs font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                  <AppButton
                    size="sm"
                    variant="outline"
                    icon={<Printer className="w-3.5 h-3.5" />}
                    onClick={() => handlePrintStocktake()}
                  >
                    {isAr ? 'طباعة تقرير الجرد' : 'Print Report'}
                  </AppButton>
                  <AppButton
                    size="sm"
                    variant="success"
                    icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                    onClick={() => handleExportExcel()}
                  >
                    {isAr ? 'تصدير Excel' : 'Export Excel'}
                  </AppButton>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr ? 'قيمة المخزون أول السنة' : 'Opening Stock'}
                  </div>
                  <div dir="ltr" className="text-base font-bold font-num mt-1 w-fit text-slate-900 dark:text-white">
                    {formatMinorAmount(annualSummary.openingValueMinor, displayCurrency, lang)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr ? 'المشتريات خلال السنة' : 'Annual Purchases'}
                  </div>
                  <div dir="ltr" className="text-base font-bold font-num mt-1 w-fit text-blue-700 dark:text-blue-400">
                    {formatMinorAmount(annualSummary.purchasesValueMinor, displayCurrency, lang)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr ? 'المبيعات خلال السنة' : 'Annual Sales'}
                  </div>
                  <div dir="ltr" className="text-base font-bold font-num mt-1 w-fit text-emerald-700 dark:text-emerald-400">
                    {formatMinorAmount(annualSummary.salesValueMinor, displayCurrency, lang)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr ? 'التسويات' : 'Adjustments'}
                  </div>
                  <div dir="ltr" className="text-base font-bold font-num mt-1 w-fit text-amber-700 dark:text-amber-400">
                    {formatMinorAmount(annualSummary.adjustmentsNetMinor, displayCurrency, lang, {
                      showSign: true,
                    })}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[#0B3D2E] text-white border border-[#C9A227]/60">
                  <div className="text-xs text-[#E2C15A]">
                    {isAr ? 'قيمة المخزون آخر السنة' : 'Closing Stock'}
                  </div>
                  <div dir="ltr" className="text-base font-extrabold font-num mt-1 w-fit">
                    {formatMinorAmount(annualSummary.closingValueMinor, displayCurrency, lang)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-800">
                  <div className="text-xs text-red-700 dark:text-red-300">
                    {isAr ? 'نسبة العجز' : 'Shortage Rate'}
                  </div>
                  <div className="text-base font-extrabold font-num text-red-600 dark:text-red-400 mt-1">
                    {annualSummary.shortageRatePercent}%
                  </div>
                </div>
              </div>
            </AppCard>
          )}

          {/* Start Stocktake Banner or Active Session */}
          {!sessionActive ? (
            <AppCard className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {subMode === 'DAILY'
                    ? isAr
                      ? 'الجرد اليومي للمخزون'
                      : 'Daily Inventory Count'
                    : isAr
                    ? 'إجراء الجرد السنوي الشامل'
                    : 'Run Annual Stocktake'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'عدّ الكمية الفعلية لكل صنف وسيظهر لك فوراً (مطابق / زيادة / نقص) وقيمة الفرق مع تعديل المخزون تلقائياً عند الاعتماد.'
                    : 'Count physical quantities and see matched/surplus/shortage variances before approval.'}
                </p>
              </div>

              <AppButton
                variant="primary"
                icon={<Play className="w-4 h-4 text-[#C9A227]" />}
                disabled={items.length === 0}
                onClick={() => startSession(subMode)}
              >
                {subMode === 'DAILY'
                  ? isAr
                    ? 'بدء جرد اليوم'
                    : 'Start Today Stocktake'
                  : isAr
                  ? 'بدء الجرد السنوي'
                  : 'Start Annual Stocktake'}
              </AppButton>
            </AppCard>
          ) : (
            <div className="space-y-4">
              {/* Live Session Summary + Approve */}
              <AppCard className="space-y-3 border-[#C9A227]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 font-num">
                      {isAr ? `مطابق: ${previewTotals.matchedCount}` : `Matched: ${previewTotals.matchedCount}`}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 font-num">
                      {isAr ? `زيادة: ${previewTotals.surplusCount}` : `Surplus: ${previewTotals.surplusCount}`}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300 font-num">
                      {isAr ? `نقص: ${previewTotals.shortageCount}` : `Shortage: ${previewTotals.shortageCount}`}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-num">
                      {isAr ? 'قيمة الفرق: ' : 'Diff Value: '}
                      <span dir="ltr">
                        {formatMinorAmount(previewTotals.totalDiffMinor, displayCurrency, lang, {
                          showSign: true,
                        })}
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <AppButton
                      size="sm"
                      variant="primary"
                      icon={<CheckCircle2 className="w-4 h-4" />}
                      onClick={handleApproveSession}
                    >
                      {isAr ? 'اعتماد الجرد' : 'Approve Stocktake'}
                    </AppButton>
                    <AppButton
                      size="sm"
                      variant="outline"
                      onClick={() => setSessionActive(false)}
                    >
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </AppButton>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <SearchBar
                    className="flex-1"
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder={isAr ? 'ابحث باسم الصنف أو الباركود أثناء الجرد...' : 'Search item...'}
                  />
                  <AppButton
                    variant="outline"
                    icon={<ScanLine className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
                    onClick={() => setScannerOpen(true)}
                  >
                    {isAr ? 'مسح للعدّ (+1)' : 'Scan (+1)'}
                  </AppButton>
                </div>
              </AppCard>

              <AppCard padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-start border-collapse min-w-[740px]">
                    <thead>
                      <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                        <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الصنف' : 'Item'}</th>
                        <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'بالبرنامج' : 'System'}</th>
                        <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الكمية الفعلية' : 'Actual'}</th>
                        <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الفرق' : 'Diff'}</th>
                        <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الحالة' : 'Status'}</th>
                        <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'قيمة الفرق' : 'Diff Value'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredPreviewLines.map((line) => (
                        <tr key={line.item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 text-sm font-bold text-slate-900 dark:text-white">
                            {line.item.name}
                          </td>
                          <td className="px-4 py-2.5 text-sm font-num text-slate-600 dark:text-slate-300">
                            {line.item.quantity}
                          </td>
                          <td className="px-4 py-2.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={countsInput[line.item.id] ?? String(line.item.quantity)}
                              onChange={(e) =>
                                setCountsInput((prev) => ({
                                  ...prev,
                                  [line.item.id]: e.target.value,
                                }))
                              }
                              className="w-24 min-h-[36px] px-2.5 py-1 text-sm font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                            />
                          </td>
                          <td
                            className={`px-4 py-2.5 text-sm font-bold font-num ${
                              line.diffQty < 0
                                ? 'text-red-600'
                                : line.diffQty > 0
                                ? 'text-blue-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {line.diffQty > 0 ? `+${line.diffQty}` : line.diffQty}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                                line.matchStatus === 'MATCHED'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : line.matchStatus === 'SURPLUS'
                                  ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                              }`}
                            >
                              {line.matchStatus === 'MATCHED'
                                ? isAr
                                  ? 'مطابق'
                                  : 'Matched'
                                : line.matchStatus === 'SURPLUS'
                                ? isAr
                                  ? 'زيادة'
                                  : 'Surplus'
                                : isAr
                                ? 'نقص'
                                : 'Shortage'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-xs font-bold font-num">
                            <span dir="ltr">
                              {formatMinorAmount(line.diffDisplayMinor, displayCurrency, lang, {
                                showSign: true,
                              })}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AppCard>
            </div>
          )}

          {/* Past Stocktake History */}
          {stocktakes.length > 0 && (
            <AppCard padding="none" className="overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? 'سجل الجرد المعتمد' : 'Approved Stocktakes'}
                </h3>
                <span className="text-xs font-num text-slate-500">{stocktakes.length}</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {stocktakes.slice(0, 8).map((stk) => (
                  <div
                    key={stk.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[#0B3D2E] text-[#C9A227]">
                          {stk.type === 'ANNUAL'
                            ? isAr
                              ? `جرد سنوي ${stk.year ?? ''}`
                              : `Annual ${stk.year ?? ''}`
                            : isAr
                            ? 'جرد يومي'
                            : 'Daily'}
                        </span>
                        <span className="font-num">{formatDateDisplay(stk.date, lang)}</span>
                        <span className="text-slate-500">· {stk.userName}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-num mt-1">
                        {isAr ? `عدد الأصناف: ${stk.lines.length} · نسبة العجز: ${stk.shortageRatePercent}%` : `Items: ${stk.lines.length}`}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <AppButton
                        size="sm"
                        variant="outline"
                        icon={<Printer className="w-3.5 h-3.5" />}
                        onClick={() => handlePrintStocktake(stk)}
                      >
                        {isAr ? 'طباعة' : 'Print'}
                      </AppButton>
                      <AppButton
                        size="sm"
                        variant="success"
                        icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                        onClick={() => handleExportExcel(stk)}
                      >
                        Excel
                      </AppButton>
                    </div>
                  </div>
                ))}
              </div>
            </AppCard>
          )}
        </div>
      )}

      {/* DIVERSE INVENTORY REPORTS */}
      {subMode === 'REPORTS' && (
        <div className="space-y-4">
          {items.length === 0 ? (
            <EmptyState
              icon={<BarChart3 className="w-6 h-6" />}
              title={isAr ? 'لا توجد بيانات للتقارير بعد' : 'No report data'}
              description={isAr ? 'أضف أصنافاً لعرض تقارير التقييم والنواقص والقيود.' : 'Add items first.'}
            />
          ) : (
            <>
              {/* Category Valuation Report */}
              <AppCard padding="none" className="overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isAr ? 'تقرير تقييم المخزون حسب التصنيف' : 'Valuation by Category'}
                  </h3>
                  <span className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227]">
                    {CURRENCY_CONFIGS[displayCurrency].nameAr}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-start border-collapse min-w-[620px]">
                    <thead>
                      <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                        <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'التصنيف' : 'Category'}</th>
                        <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الأصناف' : 'Items'}</th>
                        <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الكمية' : 'Qty'}</th>
                        <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'التكلفة (شراء)' : 'Cost'}</th>
                        <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'القيمة (بيع)' : 'Retail'}</th>
                        <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الربح المتوقع' : 'Est. Profit'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {categoryValuationRows.map((row) => (
                        <tr key={row.name}>
                          <td className="px-4 py-2.5 text-sm font-bold flex items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: row.color }}
                            />
                            <span>{row.name}</span>
                          </td>
                          <td className="px-4 py-2.5 text-xs font-num">{row.itemsCount}</td>
                          <td className="px-4 py-2.5 text-xs font-num font-bold">{row.totalQty}</td>
                          <td className="px-4 py-2.5 text-xs font-num">
                            <span dir="ltr">{formatMinorAmount(row.costMinor, displayCurrency, lang)}</span>
                          </td>
                          <td className="px-4 py-2.5 text-xs font-num font-bold text-[#0B3D2E] dark:text-[#E2C15A]">
                            <span dir="ltr">{formatMinorAmount(row.retailMinor, displayCurrency, lang)}</span>
                          </td>
                          <td className="px-4 py-2.5 text-xs font-num font-bold text-emerald-700 dark:text-emerald-400">
                            <span dir="ltr">
                              {formatMinorAmount(
                                row.retailMinor - row.costMinor,
                                displayCurrency,
                                lang,
                                { showSign: true }
                              )}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AppCard>

              {/* Low Stock Report */}
              <AppCard className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-red-700 dark:text-red-300">
                    <AlertTriangle className="w-4 h-4" />
                    <span>{isAr ? 'تقرير الأصناف الناقصة (أقل من 5)' : 'Low Stock Items Report'}</span>
                  </div>
                  <span className="text-xs font-bold font-num px-2 py-0.5 rounded-lg bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">
                    {lowStockReportItems.length}
                  </span>
                </div>
                {lowStockReportItems.length === 0 ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                    {isAr ? 'ممتاز! جميع الأصناف متوفرة بكمية 5 فأكثر.' : 'All items have sufficient stock.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {lowStockReportItems.map((it) => (
                      <div
                        key={it.id}
                        className="p-3 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-800 flex items-center justify-between"
                      >
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {it.name}
                        </span>
                        <span className="text-xs font-extrabold font-num text-red-600 dark:text-red-400 shrink-0">
                          {it.quantity} {it.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </AppCard>

              {/* Accounting Journal Entries Report */}
              <AppCard className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-[#0B3D2E] dark:text-[#C9A227]">
                    <BookOpen className="w-4 h-4" />
                    <span>
                      {isAr
                        ? 'سجل القيود المحاسبية التلقائية للمخزون'
                        : 'Inventory Automatic Journal Entries'}
                    </span>
                  </div>
                  <span className="text-xs font-num text-slate-500">{journalEntries.length}</span>
                </div>

                {journalEntries.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'تظهر هنا القيود المحاسبية تلقائياً عند تثبيت الأرصدة الافتتاحية أو عمل تسوية مخزون أو اعتماد جرد.'
                      : 'Journal entries appear automatically when locking opening balances, adjusting stock, or approving stocktakes.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {journalEntries.slice(0, 12).map((je) => (
                      <div
                        key={je.id}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">
                            <span className="font-num text-[#0B3D2E] dark:text-[#C9A227]">
                              {je.entryNumber}
                            </span>{' '}
                            · {formatDateDisplay(je.date, lang)} · {je.description}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {je.debitAccount} ← {je.creditAccount} ({je.userName})
                          </div>
                        </div>
                        <div dir="ltr" className="font-num font-extrabold text-[#0B3D2E] dark:text-[#E2C15A] shrink-0">
                          {formatMinorAmount(
                            convertMinorBySettings(
                              je.amountMinor,
                              je.currency,
                              displayCurrency,
                              currencySettings
                            ),
                            displayCurrency,
                            lang
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </AppCard>
            </>
          )}
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        language={lang}
        onDetected={(code) => {
          const matched = items.find(
            (i) => i.barcode && i.barcode.toLowerCase() === code.toLowerCase()
          );
          if (!matched) {
            showToast(isAr ? `لا يوجد صنف بالباركود ${code}` : `No item for barcode ${code}`, 'error');
            return;
          }
          setCountsInput((prev) => {
            const cur = Number(normalizeArabicDigits(prev[matched.id] ?? '0')) || 0;
            return { ...prev, [matched.id]: String(cur + 1) };
          });
          showToast(
            isAr ? `تم عدّ +1 للصنف: ${matched.name}` : `Counted +1: ${matched.name}`,
            'success'
          );
        }}
      />
    </div>
  );
};
