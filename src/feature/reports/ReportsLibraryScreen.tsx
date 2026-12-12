import React, { useMemo, useRef, useState } from 'react';
import {
  AccountEntity,
  AccountType,
  Currency,
  Language,
  LedgerTransactionEntity,
  PRIMARY_ACCOUNT_TYPES,
  TransactionType,
} from '../../domain/model/types';
import {
  buildCollectionPriorityQueue,
  calculateAccountBalancesByCurrency,
  getActiveTransactions,
} from '../../domain/calculator/ledgerCalculator';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatDateTimeDisplay,
  formatMinorAmount,
  getTodayIsoDate,
} from '../../core/formatting/formatters';
import { getStrings } from '../../core/i18n/strings';
import { useLedger } from '../../state/LedgerContext';
import { TransactionVoucherModal } from '../../core/voucher/TransactionVoucherModal';
import {
  exportElementToPdf,
  exportElementToPng,
  exportTabularReportToExcel,
} from '../../core/export/reportExporter';
import {
  FileDown,
  FileSpreadsheet,
  Image as ImageIcon,
  PieChart,
  TrendingUp,
  AlertTriangle,
  BookOpen,
  Calendar,
  Package,
  Share2,
  RotateCcw,
} from 'lucide-react';
import { useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';

type ReportTabId =
  | 'CATEGORY_BALANCES'
  | 'DEBT_COLLECTION_MOVEMENT'
  | 'INCOME_EXPENSE_SUMMARY'
  | 'OVERDUE_DEBTS'
  | 'VOUCHERS_JOURNAL'
  | 'INVENTORY_ACCOUNTING';

export const ReportsLibraryScreen: React.FC = () => {
  const { snapshot, openAccountDetails, showToast } = useLedger();
  const { items: erpItems, openingBalances, journalEntries, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const [activeReport, setActiveReport] = useState<ReportTabId>('CATEGORY_BALANCES');
  const [currencyFilter, setCurrencyFilter] = useState<Currency | 'ALL'>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedVoucher, setSelectedVoucher] = useState<LedgerTransactionEntity | null>(null);
  const [exportingType, setExportingType] = useState<null | 'pdf' | 'png' | 'xlsx'>(null);
  const reportContentRef = useRef<HTMLDivElement | null>(null);

  const accountMap = useMemo(
    () => new Map<string, AccountEntity>(snapshot.accounts.map((a) => [a.id, a])),
    [snapshot.accounts]
  );

  const filteredTx = useMemo(() => {
    return getActiveTransactions(snapshot.ledger_transactions)
      .filter((t) => {
        if (currencyFilter !== 'ALL' && t.currency !== currencyFilter) return false;
        const ymd = t.occurredAt.slice(0, 10);
        if (dateFrom && ymd < dateFrom) return false;
        if (dateTo && ymd > dateTo) return false;
        return true;
      })
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [snapshot.ledger_transactions, currencyFilter, dateFrom, dateTo]);

  const reportTabs: Array<{
    id: ReportTabId;
    titleAr: string;
    titleEn: string;
    Icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'CATEGORY_BALANCES',
      titleAr: 'أرصدة التصنيفات',
      titleEn: 'Category Balances',
      Icon: PieChart,
    },
    {
      id: 'DEBT_COLLECTION_MOVEMENT',
      titleAr: 'حركة الديون والتحصيل',
      titleEn: 'Debt & Collection',
      Icon: FileSpreadsheet,
    },
    {
      id: 'INCOME_EXPENSE_SUMMARY',
      titleAr: 'المصروفات والإيرادات',
      titleEn: 'Income & Expenses',
      Icon: TrendingUp,
    },
    {
      id: 'OVERDUE_DEBTS',
      titleAr: 'الديون المتأخرة',
      titleEn: 'Overdue Debts',
      Icon: AlertTriangle,
    },
    {
      id: 'VOUCHERS_JOURNAL',
      titleAr: 'دفتر السندات اليومي',
      titleEn: 'Vouchers Journal',
      Icon: BookOpen,
    },
    {
      id: 'INVENTORY_ACCOUNTING',
      titleAr: 'المخزون والأرصدة الافتتاحية',
      titleEn: 'Inventory & Opening Balance',
      Icon: Package,
    },
  ];

  const currenciesToShow =
    currencyFilter === 'ALL' ? ALL_CURRENCIES : [currencyFilter];

  const overdueList = useMemo(() => {
    return buildCollectionPriorityQueue(
      snapshot.accounts,
      snapshot.ledger_transactions,
      snapshot.payment_promises,
      getTodayIsoDate()
    ).filter((item) => currencyFilter === 'ALL' || item.currency === currencyFilter);
  }, [
    snapshot.accounts,
    snapshot.ledger_transactions,
    snapshot.payment_promises,
    currencyFilter,
  ]);

  const activeTabMeta = reportTabs.find((t) => t.id === activeReport) ?? reportTabs[0];
  const activeReportTitle = isAr ? activeTabMeta.titleAr : activeTabMeta.titleEn;

  const getReportFileBase = () => {
    const today = getTodayIsoDate();
    return `waffi-${activeReport.toLowerCase()}-${currencyFilter.toLowerCase()}-${today}`;
  };

  const handleExportPdf = async () => {
    if (!reportContentRef.current || exportingType) return;
    setExportingType('pdf');
    try {
      await exportElementToPdf(reportContentRef.current, `${getReportFileBase()}.pdf`, {
        widthPx: 1040,
      });
      showToast(
        isAr ? 'تم تصدير التقرير بصيغة PDF بنجاح' : 'Report exported as PDF',
        'success'
      );
    } catch {
      showToast(isAr ? 'تعذر تصدير التقرير بصيغة PDF' : 'Failed to export PDF', 'error');
    } finally {
      setExportingType(null);
    }
  };

  const handleExportPng = async () => {
    if (!reportContentRef.current || exportingType) return;
    setExportingType('png');
    try {
      await exportElementToPng(reportContentRef.current, `${getReportFileBase()}.png`, {
        widthPx: 1040,
      });
      showToast(
        isAr ? 'تم تصدير التقرير كصورة PNG بنجاح' : 'Report exported as PNG image',
        'success'
      );
    } catch {
      showToast(isAr ? 'تعذر تصدير التقرير كصورة' : 'Failed to export image', 'error');
    } finally {
      setExportingType(null);
    }
  };

  const handleExportExcel = () => {
    if (exportingType) return;
    setExportingType('xlsx');
    try {
      const metaRows: Array<[string, string]> = [
        [isAr ? 'النشاط' : 'Business', snapshot.app_settings.businessName || s.appName],
        [
          isAr ? 'العملة' : 'Currency',
          currencyFilter === 'ALL' ? (isAr ? 'كل العملات' : 'All Currencies') : currencyFilter,
        ],
        [
          isAr ? 'الفترة' : 'Period',
          `${dateFrom || (isAr ? 'من البداية' : 'Start')} → ${dateTo || getTodayIsoDate()}`,
        ],
        [
          isAr ? 'تاريخ التصدير' : 'Exported At',
          formatDateTimeDisplay(new Date().toISOString(), lang),
        ],
      ];

      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];

      if (activeReport === 'CATEGORY_BALANCES') {
        headers = [
          isAr ? 'التصنيف' : 'Category',
          isAr ? 'عدد الحسابات' : 'Accounts',
          isAr ? 'العملة' : 'Currency',
          isAr ? 'لك (دائن لك)' : 'For You',
          isAr ? 'عليك (مدين لك)' : 'On You',
        ];
        for (const type of PRIMARY_ACCOUNT_TYPES) {
          const catAccounts = snapshot.accounts.filter(
            (a) =>
              !a.archived &&
              (type === AccountType.CUSTOMER
                ? a.type === AccountType.CUSTOMER ||
                  a.type === AccountType.GENERAL ||
                  a.type === AccountType.PERSONAL
                : a.type === type)
          );
          for (const curr of currenciesToShow) {
            const cfg = CURRENCY_CONFIGS[curr];
            const divisor = Math.pow(10, cfg.decimals);
            let forMe = 0;
            let onMe = 0;
            for (const acc of catAccounts) {
              const byCurr = calculateAccountBalancesByCurrency(acc.id, filteredTx);
              const bal = byCurr[curr] ?? 0;
              if (bal > 0) forMe += bal;
              else if (bal < 0) onMe += Math.abs(bal);
            }
            rows.push([
              s.accountTypes[type],
              catAccounts.length,
              curr,
              Number((forMe / divisor).toFixed(cfg.decimals)),
              Number((onMe / divisor).toFixed(cfg.decimals)),
            ]);
          }
        }
      } else if (activeReport === 'DEBT_COLLECTION_MOVEMENT') {
        headers = [
          isAr ? 'العملة' : 'Currency',
          isAr ? 'إجمالي الديون المسجلة' : 'Total Debts',
          isAr ? 'إجمالي السداد والتحصيل' : 'Total Collected',
          isAr ? 'نسبة التحصيل %' : 'Collection %',
        ];
        for (const curr of currenciesToShow) {
          const cfg = CURRENCY_CONFIGS[curr];
          const divisor = Math.pow(10, cfg.decimals);
          const currTx = filteredTx.filter((t) => t.currency === curr);
          const totalDebts = currTx
            .filter((t) => t.type === TransactionType.DEBT)
            .reduce((acc, t) => acc + t.amountMinor, 0);
          const totalPayments = currTx
            .filter((t) => t.type === TransactionType.PAYMENT)
            .reduce((acc, t) => acc + t.amountMinor, 0);
          const rate =
            totalDebts > 0 ? Math.min(100, Math.round((totalPayments / totalDebts) * 100)) : 0;
          rows.push([
            curr,
            Number((totalDebts / divisor).toFixed(cfg.decimals)),
            Number((totalPayments / divisor).toFixed(cfg.decimals)),
            `${rate}%`,
          ]);
        }
      } else if (activeReport === 'INCOME_EXPENSE_SUMMARY') {
        headers = [
          isAr ? 'العملة' : 'Currency',
          isAr ? 'إجمالي الإيرادات' : 'Total Income',
          isAr ? 'إجمالي المصروفات' : 'Total Expenses',
          isAr ? 'الصافي' : 'Net',
        ];
        for (const curr of currenciesToShow) {
          const cfg = CURRENCY_CONFIGS[curr];
          const divisor = Math.pow(10, cfg.decimals);
          const currTx = filteredTx.filter((t) => t.currency === curr);
          const totalIncome = currTx
            .filter((t) => t.type === TransactionType.INCOME)
            .reduce((acc, t) => acc + t.amountMinor, 0);
          const totalExpense = currTx
            .filter((t) => t.type === TransactionType.EXPENSE)
            .reduce((acc, t) => acc + t.amountMinor, 0);
          const net = totalIncome - totalExpense;
          rows.push([
            curr,
            Number((totalIncome / divisor).toFixed(cfg.decimals)),
            Number((totalExpense / divisor).toFixed(cfg.decimals)),
            Number((net / divisor).toFixed(cfg.decimals)),
          ]);
        }
      } else if (activeReport === 'OVERDUE_DEBTS') {
        headers = [
          isAr ? 'اسم الحساب' : 'Account',
          isAr ? 'العملة' : 'Currency',
          isAr ? 'أيام التأخير' : 'Overdue Days',
          isAr ? 'المبلغ المستحق' : 'Amount Due',
        ];
        for (const item of overdueList) {
          const cfg = CURRENCY_CONFIGS[item.currency];
          const divisor = Math.pow(10, cfg.decimals);
          rows.push([
            item.account.name,
            item.currency,
            item.overdueDays,
            Number((Math.abs(item.balanceMinor) / divisor).toFixed(cfg.decimals)),
          ]);
        }
      } else if (activeReport === 'VOUCHERS_JOURNAL') {
        headers = [
          isAr ? 'رقم السند' : 'Voucher #',
          isAr ? 'التاريخ والوقت' : 'Date & Time',
          isAr ? 'الحساب' : 'Account',
          isAr ? 'نوع السند' : 'Type',
          isAr ? 'العملة' : 'Currency',
          isAr ? 'المبلغ' : 'Amount',
          isAr ? 'البيان / الملاحظة' : 'Note',
        ];
        for (const tx of filteredTx) {
          const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
          const cfg = CURRENCY_CONFIGS[tx.currency];
          const divisor = Math.pow(10, cfg.decimals);
          rows.push([
            `#${tx.sequenceNumber}`,
            formatDateTimeDisplay(tx.occurredAt, lang),
            acc?.name ?? s.transactionTypes[tx.type],
            s.transactionTypes[tx.type],
            tx.currency,
            Number((tx.amountMinor / divisor).toFixed(cfg.decimals)),
            tx.note || '—',
          ]);
        }
      } else if (activeReport === 'INVENTORY_ACCOUNTING') {
        headers = [
          isAr ? 'رقم القيد / البند' : 'Entry / Item',
          isAr ? 'التاريخ' : 'Date',
          isAr ? 'البيان' : 'Description',
          isAr ? 'المدين' : 'Debit',
          isAr ? 'الدائن' : 'Credit',
          isAr ? 'المبلغ' : 'Amount',
        ];
        const primary = currencySettings.primaryCurrency;
        const openTotal = openingBalances.entries.reduce(
          (sum, e) =>
            sum +
            convertMinorBySettings(e.totalValueMinor, e.currency, primary, currencySettings),
          0
        );
        rows.push([
          isAr ? 'رصيد بداية المخزون' : 'Opening Inventory',
          openingBalances.openingDate,
          openingBalances.locked
            ? isAr
              ? `مثبت (${openingBalances.entries.length} صنف)`
              : 'Locked'
            : isAr
            ? 'مسودة غير مثبتة'
            : 'Draft',
          'حـ/ المخزون (بضاعة أول المدة)',
          'حـ/ رأس المال / الأرصدة الافتتاحية',
          formatMinorAmount(openTotal, primary, lang),
        ]);
        for (const je of journalEntries) {
          rows.push([
            je.entryNumber,
            je.date,
            je.description,
            je.debitAccount,
            je.creditAccount,
            formatMinorAmount(
              convertMinorBySettings(je.amountMinor, je.currency, primary, currencySettings),
              primary,
              lang
            ),
          ]);
        }
      }

      exportTabularReportToExcel({
        title: `${s.appName} — ${activeReportTitle}`,
        sheetName: activeReportTitle,
        headers,
        rows,
        metaRows,
        fileName: `${getReportFileBase()}.xlsx`,
        isAr,
      });
      showToast(
        isAr ? 'تم تصدير التقرير بصيغة Excel بنجاح' : 'Report exported to Excel',
        'success'
      );
    } catch {
      showToast(isAr ? 'تعذر تصدير ملف إكسل' : 'Failed to export Excel', 'error');
    } finally {
      setExportingType(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Export Actions (PDF / Image / Excel) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {isAr ? 'مكتبة التقارير المتنوعة' : 'Reports Library'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'تقارير تفصيلية قابلة للتصدير بصيغة PDF أو صورة أو Excel'
              : 'Detailed reports exportable to PDF, PNG image, or Excel'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={exportingType !== null}
            onClick={() => void handleExportPdf()}
            className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer glass-6d-base glass-6d-primary disabled:opacity-60"
          >
            <FileDown className="w-3.5 h-3.5 text-[#C9A227]" />
            <span>
              {exportingType === 'pdf'
                ? isAr
                  ? 'جارٍ التصدير...'
                  : 'Exporting...'
                : isAr
                ? 'تصدير PDF'
                : 'Export PDF'}
            </span>
          </button>

          <button
            type="button"
            disabled={exportingType !== null}
            onClick={() => void handleExportPng()}
            className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer glass-6d-base glass-6d-surface disabled:opacity-60"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>
              {exportingType === 'png'
                ? isAr
                  ? 'جارٍ التصدير...'
                  : 'Exporting...'
                : isAr
                ? 'تصدير صورة'
                : 'Image'}
            </span>
          </button>

          <button
            type="button"
            disabled={exportingType !== null}
            onClick={handleExportExcel}
            className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer glass-6d-base glass-6d-surface disabled:opacity-60"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>{isAr ? 'تصدير إكسل' : 'Excel'}</span>
          </button>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {reportTabs.map((tab) => {
          const Icon = tab.Icon;
          const active = activeReport === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveReport(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                active
                  ? 'bg-[#0B3D2E] text-white border-[#C9A227] shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#C9A227]' : 'text-slate-500'}`} />
              <span>{isAr ? tab.titleAr : tab.titleEn}</span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar: Currency + Clean Date Range */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-3">
        {/* Currency Filter */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCurrencyFilter('ALL')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              currencyFilter === 'ALL'
                ? 'bg-[#0B3D2E] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {isAr ? 'كل العملات' : 'All Currencies'}
          </button>
          {ALL_CURRENCIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCurrencyFilter(c)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                currencyFilter === c
                  ? 'bg-[#0B3D2E] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {/* Clean Date Range Filter */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-bold text-slate-500">
              {isAr ? 'من' : 'From'}
            </span>
            <input
              type="date"
              dir="ltr"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="text-xs font-num text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1">
            <span className="text-[11px] font-bold text-slate-500">
              {isAr ? 'إلى' : 'To'}
            </span>
            <input
              type="date"
              dir="ltr"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="text-xs font-num text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none"
            />
          </div>
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="p-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition-colors cursor-pointer"
              title={isAr ? 'مسح التاريخ' : 'Reset dates'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Exportable Report Sheet Wrapper (Captured cleanly for PDF & Image export) */}
      <div ref={reportContentRef} dir={isAr ? 'rtl' : 'ltr'} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/60">
          <div>
            <div className="text-sm font-extrabold">{activeReportTitle}</div>
            <div className="text-[11px] text-[#C9A227] font-bold">
              {s.appName}
              {snapshot.app_settings.businessName ? ` — ${snapshot.app_settings.businessName}` : ''}
            </div>
          </div>
          <div className="text-[11px] text-emerald-100/90 font-num">
            {currencyFilter === 'ALL' ? (isAr ? 'كل العملات' : 'All Currencies') : currencyFilter}
            {' · '}
            {dateFrom || (isAr ? 'من البداية' : 'Start')} ← {dateTo || getTodayIsoDate()}
          </div>
        </div>

      {/* Report 1: Category Balances */}
      {activeReport === 'CATEGORY_BALANCES' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {PRIMARY_ACCOUNT_TYPES.map((type) => {
            const catAccounts = snapshot.accounts.filter(
              (a) =>
                !a.archived &&
                (type === AccountType.CUSTOMER
                  ? a.type === AccountType.CUSTOMER ||
                    a.type === AccountType.GENERAL ||
                    a.type === AccountType.PERSONAL
                  : a.type === type)
            );

            return (
              <div
                key={type}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                    {s.accountTypes[type]}
                  </h3>
                  <span className="text-xs font-bold font-num px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {catAccounts.length} {isAr ? 'حساب' : 'accounts'}
                  </span>
                </div>

                <div className="space-y-2">
                  {currenciesToShow.map((curr) => {
                    let forMe = 0;
                    let onMe = 0;
                    for (const acc of catAccounts) {
                      const byCurr = calculateAccountBalancesByCurrency(acc.id, filteredTx);
                      const bal = byCurr[curr] ?? 0;
                      if (bal > 0) forMe += bal;
                      else if (bal < 0) onMe += Math.abs(bal);
                    }
                    return (
                      <div
                        key={curr}
                        className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-200/60 dark:border-slate-700"
                      >
                        <span className="font-extrabold text-slate-700 dark:text-slate-200">
                          {curr}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold font-num" dir="ltr">
                            {isAr ? 'لك: ' : 'For you: '}
                            {formatMinorAmount(forMe, curr, lang)}
                          </span>
                          <span className="text-rose-700 dark:text-rose-400 font-bold font-num" dir="ltr">
                            {isAr ? 'عليك: ' : 'On you: '}
                            {formatMinorAmount(onMe, curr, lang)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Report 2: Debt & Collection Movement */}
      {activeReport === 'DEBT_COLLECTION_MOVEMENT' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {currenciesToShow.map((curr) => {
            const currTx = filteredTx.filter((t) => t.currency === curr);
            const totalDebts = currTx
              .filter((t) => t.type === TransactionType.DEBT)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const totalPayments = currTx
              .filter((t) => t.type === TransactionType.PAYMENT)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const collectionRate =
              totalDebts > 0 ? Math.min(100, Math.round((totalPayments / totalDebts) * 100)) : 0;

            return (
              <div
                key={curr}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227] bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 rounded-lg">
                    {curr}
                  </span>
                  <span className="text-xs font-bold font-num text-slate-500">
                    {isAr ? `نسبة التحصيل: ${collectionRate}%` : `Collection: ${collectionRate}%`}
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1.5 px-2.5 bg-rose-50/70 dark:bg-rose-950/30 rounded-xl text-rose-800 dark:text-rose-300 font-bold">
                    <span>{isAr ? 'إجمالي الديون المسجلة' : 'Total Debts'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalDebts, curr, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 px-2.5 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl text-emerald-800 dark:text-emerald-300 font-bold">
                    <span>{isAr ? 'إجمالي السداد والتحصيل' : 'Total Collected'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalPayments, curr, lang)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Report 3: Income & Expenses Summary */}
      {activeReport === 'INCOME_EXPENSE_SUMMARY' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {currenciesToShow.map((curr) => {
            const currTx = filteredTx.filter((t) => t.currency === curr);
            const totalIncome = currTx
              .filter((t) => t.type === TransactionType.INCOME)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const totalExpense = currTx
              .filter((t) => t.type === TransactionType.EXPENSE)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const net = totalIncome - totalExpense;

            return (
              <div
                key={curr}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227] bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 rounded-lg">
                    {curr}
                  </span>
                  <span
                    dir="ltr"
                    className={`text-xs font-extrabold font-num ${
                      net >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {isAr ? 'الصافي: ' : 'Net: '}
                    {formatMinorAmount(Math.abs(net), curr, lang)}
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1.5 px-2.5 bg-teal-50/70 dark:bg-teal-950/30 rounded-xl text-teal-800 dark:text-teal-300 font-bold">
                    <span>{isAr ? 'إجمالي الإيرادات' : 'Total Income'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalIncome, curr, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 px-2.5 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl text-amber-800 dark:text-amber-300 font-bold">
                    <span>{isAr ? 'إجمالي المصروفات' : 'Total Expenses'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalExpense, curr, lang)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Report 4: Overdue Debts */}
      {activeReport === 'OVERDUE_DEBTS' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
          {overdueList.length === 0 ? (
            <div className="p-8 text-center text-sm font-bold text-slate-500">
              {isAr
                ? 'لا توجد ديون متأخرة أو حسابات تحتاج متابعة حالياً'
                : 'No overdue debts at the moment'}
            </div>
          ) : (
            overdueList.map((item) => (
              <div
                key={`${item.account.id}-${item.currency}`}
                onClick={() => openAccountDetails(item.account.id)}
                className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-sm text-slate-900 dark:text-white">
                    {item.account.name}
                  </p>
                  <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold">
                    {isAr
                      ? `متأخر منذ ${item.overdueDays} يوم`
                      : `${item.overdueDays} days overdue`}
                  </p>
                </div>
                <span className="font-extrabold font-num text-sm text-rose-700 dark:text-rose-400" dir="ltr">
                  {formatMinorAmount(Math.abs(item.balanceMinor), item.currency, lang)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Report 5: Vouchers Journal (Click any voucher to share as image) */}
      {activeReport === 'VOUCHERS_JOURNAL' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
          {filteredTx.length === 0 ? (
            <div className="p-8 text-center text-sm font-bold text-slate-500">
              {isAr ? 'لا توجد سندات مطابقة للفترة المحددة' : 'No matching vouchers'}
            </div>
          ) : (
            filteredTx.map((tx) => {
              const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
              return (
                <div
                  key={tx.id}
                  onClick={() => setSelectedVoucher(tx)}
                  className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-num font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        #{tx.sequenceNumber}
                      </span>
                      <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {acc?.name ?? s.transactionTypes[tx.type]}
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-[#0B3D2E] dark:text-[#C9A227]">
                        {s.transactionTypes[tx.type]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      <span className="font-num" dir="ltr">
                        {formatDateTimeDisplay(tx.occurredAt, lang)}
                      </span>
                      {tx.note ? ` · ${tx.note}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-extrabold font-num text-sm text-slate-900 dark:text-white" dir="ltr">
                      {formatMinorAmount(tx.amountMinor, tx.currency, lang)}
                    </span>
                    <span
                      className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-[#0B3D2E] dark:text-[#C9A227]"
                      title={isAr ? 'عرض ومشاركة السند كصورة' : 'View & Share Voucher Image'}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Report 6: Inventory Opening Balance & Automatic Journal Entries */}
      {activeReport === 'INVENTORY_ACCOUNTING' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/60">
              <div className="text-xs text-[#E2C15A] font-semibold">
                {isAr ? 'رصيد بداية المخزون (أول المدة)' : 'Opening Stock Balance'}
              </div>
              <div dir="ltr" className="text-xl font-extrabold font-num mt-1 w-fit">
                {formatMinorAmount(
                  openingBalances.entries.reduce(
                    (sum, e) =>
                      sum +
                      convertMinorBySettings(
                        e.totalValueMinor,
                        e.currency,
                        currencySettings.primaryCurrency,
                        currencySettings
                      ),
                    0
                  ),
                  currencySettings.primaryCurrency,
                  lang
                )}
              </div>
              <div className="text-[11px] text-emerald-100/80 mt-1">
                {openingBalances.locked
                  ? isAr
                    ? `مثبت بتاريخ ${openingBalances.openingDate} (لا يُحسب كمشتريات)`
                    : `Locked ${openingBalances.openingDate}`
                  : isAr
                  ? 'غير مثبت بعد — ثبّته من تبويب الأرصدة الافتتاحية'
                  : 'Not locked yet'}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
                {isAr ? 'قيمة المخزون الحالية' : 'Current Inventory Value'}
              </div>
              <div dir="ltr" className="text-xl font-extrabold font-num mt-1 w-fit text-slate-900 dark:text-white">
                {formatMinorAmount(
                  erpItems.reduce(
                    (sum, it) =>
                      sum +
                      convertMinorBySettings(
                        Math.round(it.purchasePriceMinor * it.quantity),
                        it.currency,
                        currencySettings.primaryCurrency,
                        currencySettings
                      ),
                    0
                  ),
                  currencySettings.primaryCurrency,
                  lang
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-num">
                {isAr ? `عدد الأصناف: ${erpItems.length}` : `Items: ${erpItems.length}`}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
                {isAr ? 'القيود المحاسبية المسجلة' : 'Journal Entries'}
              </div>
              <div className="text-xl font-extrabold font-num mt-1 text-[#0B3D2E] dark:text-[#C9A227]">
                {journalEntries.length}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {isAr ? 'أرصدة بداية + تسويات + جرد' : 'Opening + Adjustments + Stocktakes'}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-4 py-3 font-bold text-sm text-slate-900 dark:text-white">
              {isAr ? 'سجل القيود المحاسبية للمخزون' : 'Inventory Accounting Entries'}
            </div>
            {journalEntries.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {isAr
                  ? 'لا توجد قيود محاسبية للمخزون بعد.'
                  : 'No inventory journal entries yet.'}
              </div>
            ) : (
              journalEntries.map((je) => (
                <div
                  key={je.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      <span className="font-num text-[#0B3D2E] dark:text-[#C9A227]">
                        {je.entryNumber}
                      </span>{' '}
                      · <span className="font-num">{je.date}</span> · {je.description}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {je.debitAccount} ← {je.creditAccount} ({je.userName})
                    </div>
                  </div>
                  <span
                    dir="ltr"
                    className="font-extrabold font-num text-sm text-[#0B3D2E] dark:text-[#E2C15A] shrink-0"
                  >
                    {formatMinorAmount(
                      convertMinorBySettings(
                        je.amountMinor,
                        je.currency,
                        currencySettings.primaryCurrency,
                        currencySettings
                      ),
                      currencySettings.primaryCurrency,
                      lang
                    )}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      </div>

      {/* Voucher Share Modal */}
      <TransactionVoucherModal
        transaction={selectedVoucher}
        account={selectedVoucher?.accountId ? accountMap.get(selectedVoucher.accountId) : undefined}
        language={lang}
        onClose={() => setSelectedVoucher(null)}
      />
    </div>
  );
};
