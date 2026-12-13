import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  FolderKanban,
  Play,
  Receipt,
  ShieldCheck,
  Truck,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Language } from '../../domain/model/types';
import { formatMinorAmount, getTodayIsoDate } from '../../core/formatting/formatters';
import {
  checkAllScreensStatus,
  computeAuditDataSummary,
  OperationAuditResult,
  runOperationsAudit,
} from '../../core/erp/systemAuditEngine';
import { AppButton, AppCard } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { useLedger } from '../../state/LedgerContext';

export const SystemAuditScreen: React.FC = () => {
  const { snapshot, setActiveTab, setActiveOverlay, showToast } = useLedger();
  const erp = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const screens = useMemo(() => checkAllScreensStatus(), []);
  const dataSummary = useMemo(() => computeAuditDataSummary(erp), [erp]);

  const [auditResults, setAuditResults] = useState<OperationAuditResult[] | null>(null);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);

  const handleRunAudit = () => {
    const res = runOperationsAudit(erp);
    setAuditResults(res);
    setLastRunAt(new Date().toLocaleTimeString('en-GB'));
    const failCount = res.filter((r) => r.status === 'FAIL').length;
    const warnCount = res.filter((r) => r.status === 'WARNING').length;
    if (failCount === 0 && warnCount === 0) {
      showToast(
        isAr ? 'اكتمل الفحص: جميع العمليات والقواعد سليمة 100%' : 'All checks passed',
        'success'
      );
    } else {
      showToast(
        isAr
          ? `اكتمل الفحص: ${res.filter((r) => r.status === 'PASS').length} سليم · ${warnCount} ملاحظة · ${failCount} فرق`
          : 'Audit completed with notes',
        failCount > 0 ? 'error' : 'info'
      );
    }
  };

  const handleExportExcel = () => {
    const ops = auditResults ?? runOperationsAudit(erp);

    const screenRows = screens.map((scr, idx) => ({
      '#': idx + 1,
      الشاشة: scr.nameAr,
      الحالة: scr.available ? '✅ موجودة وتعمل' : '❌ غير متاحة',
      الوصف: scr.noteAr,
    }));

    const opsRows = ops.map((op) => ({
      الفحص: op.titleAr,
      النتيجة:
        op.status === 'PASS'
          ? '✅ سليم'
          : op.status === 'WARNING'
          ? '⚠️ تنبيه / مراجعة'
          : '❌ فرق / خلل',
      الملخص: op.summaryAr,
      التفاصيل: op.details.join(' | '),
    }));

    const summaryRows = [
      { المؤشر: 'عدد الأصناف', القيمة: dataSummary.itemsCount },
      { المؤشر: 'عدد التصنيفات', القيمة: dataSummary.categoriesCount },
      { المؤشر: 'عدد فواتير البيع', القيمة: dataSummary.salesInvoicesCount },
      { المؤشر: 'عدد فواتير الشراء', القيمة: dataSummary.purchaseInvoicesCount },
      { المؤشر: 'عدد الزبائن', القيمة: dataSummary.customersCount },
      { المؤشر: 'عدد الموردين', القيمة: dataSummary.suppliersCount },
      { المؤشر: 'عدد القيود المحاسبية', القيمة: dataSummary.journalEntriesCount },
      {
        المؤشر: `إجمالي قيمة المخزون (${dataSummary.primaryCurrency})`,
        القيمة: dataSummary.totalStockValueMinor / 100,
      },
      {
        المؤشر: `رصيد الصندوق (${dataSummary.primaryCurrency})`,
        القيمة: dataSummary.cashBoxBalanceMinor / 100,
      },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(screenRows), 'فحص الشاشات');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(opsRows), 'فحص العمليات');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'فحص البيانات');
    XLSX.writeFile(wb, `waffi-plus-system-audit-${getTodayIsoDate()}.xlsx`);
    showToast(
      isAr ? 'تم تصدير تقرير فحص النظام الشامل إلى Excel' : 'Audit report exported',
      'success'
    );
  };

  const activeCount = screens.filter((s) => s.available).length;
  const passCount = auditResults ? auditResults.filter((r) => r.status === 'PASS').length : 0;

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#0B3D2E] text-white border-2 border-[#C9A227]/70 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#C9A227]/20 border border-[#C9A227] flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-6 h-6 text-[#C9A227]" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold">
              {isAr ? 'فحص التقدم والعمليات الشامل' : 'System Progress & Operations Audit'}
            </h1>
            <p className="text-xs text-white/85 mt-1 leading-relaxed">
              {isAr
                ? 'تحقق في مكان واحد من جاهزية جميع شاشات النظام، ودقة المعادلات المحاسبية والمخزنية، وقواعد الحماية من الحذف.'
                : 'Verify all screens, inventory/cash/debt accounting equations, and deletion protections.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <AppButton
            variant="secondary"
            icon={<Play className="w-4 h-4 text-[#0B3D2E]" />}
            onClick={handleRunAudit}
          >
            {isAr ? 'تشغيل الفحص' : 'Run Audit'}
          </AppButton>
          <AppButton
            variant="outline"
            className="bg-white/10 text-white border-white/30 hover:bg-white/20"
            icon={<FileSpreadsheet className="w-4 h-4 text-[#C9A227]" />}
            onClick={handleExportExcel}
          >
            {isAr ? 'تصدير تقرير الفحص' : 'Export Audit Report'}
          </AppButton>
        </div>
      </div>

      {/* SECTION 1: SCREENS CHECK */}
      <AppCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {isAr ? '1. فحص الشاشات (هل موجودة وتشتغل؟)' : '1. Screens Availability Audit'}
            </h2>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-xs font-extrabold font-num">
            ✅ {activeCount} / {screens.length}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {screens.map((scr) => (
            <div
              key={scr.id}
              className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                scr.available
                  ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50'
                  : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <span className="text-base leading-none mt-0.5 shrink-0" aria-hidden="true">
                  {scr.available ? '✅' : '❌'}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {isAr ? scr.nameAr : scr.nameEn}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {scr.noteAr}
                  </div>
                </div>
              </div>

              {scr.available && (
                <button
                  type="button"
                  onClick={() => {
                    if (scr.overlay === 'settings') {
                      setActiveOverlay('settings');
                    } else if (scr.destination) {
                      setActiveTab(scr.destination);
                    }
                  }}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227] hover:bg-emerald-50 inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                >
                  <span>{isAr ? 'فتح' : 'Open'}</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </AppCard>

      {/* SECTION 2: OPERATIONS & ACCOUNTING INTEGRITY AUDIT */}
      <AppCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {isAr
                  ? '2. فحص العمليات والمعادلات المحاسبية والحماية'
                  : '2. Operations & Accounting Integrity'}
              </h2>
            </div>
            {lastRunAt && (
              <div className="text-[11px] text-slate-500 font-num mt-0.5">
                {isAr ? `آخر تشغيل للفحص: ${lastRunAt} · ناجح ${passCount}/${auditResults?.length ?? 8}` : `Last run: ${lastRunAt}`}
              </div>
            )}
          </div>

          <AppButton
            size="sm"
            variant="primary"
            icon={<Play className="w-3.5 h-3.5 text-[#C9A227]" />}
            onClick={handleRunAudit}
          >
            {isAr ? 'تشغيل الفحص' : 'Run Audit'}
          </AppButton>
        </div>

        {!auditResults ? (
          <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
            <ClipboardCheck className="w-8 h-8 text-[#0B3D2E] dark:text-[#C9A227] mx-auto" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {isAr
                ? 'اضغط "تشغيل الفحص" للتحقق من جميع المعادلات المحاسبية والمخزنية وقواعد الحماية'
                : 'Click Run Audit to check all accounting equations and safeguards'}
            </div>
            <AppButton
              variant="primary"
              icon={<Play className="w-4 h-4 text-[#C9A227]" />}
              onClick={handleRunAudit}
            >
              {isAr ? 'تشغيل الفحص الآن' : 'Run Audit Now'}
            </AppButton>
          </div>
        ) : (
          <div className="space-y-3">
            {auditResults.map((res) => {
              const isPass = res.status === 'PASS';
              const isWarn = res.status === 'WARNING';
              return (
                <div
                  key={res.id}
                  className={`p-3.5 rounded-xl border space-y-2 ${
                    isPass
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                      : isWarn
                      ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800'
                      : 'bg-red-50/70 dark:bg-red-950/30 border-red-300 dark:border-red-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isPass ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : isWarn ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                        {res.titleAr}
                      </span>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                        isPass
                          ? 'bg-emerald-600 text-white'
                          : isWarn
                          ? 'bg-amber-500 text-white'
                          : 'bg-red-600 text-white'
                      }`}
                    >
                      {isPass
                        ? isAr
                          ? 'سليم ✅'
                          : 'PASS'
                        : isWarn
                        ? isAr
                          ? 'تنبيه ⚠️'
                          : 'WARNING'
                        : isAr
                        ? 'فرق / خلل ❌'
                        : 'FAIL'}
                    </span>
                  </div>

                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {res.summaryAr}
                  </div>

                  {res.details.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 text-[11px] font-num space-y-1 text-slate-700 dark:text-slate-300">
                      {res.details.map((line, i) => (
                        <div key={`${res.id}_d_${i}`}>{line}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </AppCard>

      {/* SECTION 3: LIVE DATA AUDIT CARDS */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {isAr ? '3. فحص البيانات والإحصائيات الحية' : '3. Live Data Metrics'}
          </h2>
          <AppButton
            size="sm"
            variant="primary"
            icon={<FileSpreadsheet className="w-4 h-4 text-[#C9A227]" />}
            onClick={handleExportExcel}
          >
            {isAr ? 'تصدير تقرير الفحص' : 'Export Excel Report'}
          </AppButton>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <AppCard padding="sm">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'عدد الأصناف' : 'Items'}</span>
              <Boxes className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            </div>
            <div className="text-xl font-extrabold font-num text-slate-900 dark:text-white">
              {dataSummary.itemsCount}
            </div>
          </AppCard>

          <AppCard padding="sm">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'عدد التصنيفات' : 'Categories'}</span>
              <FolderKanban className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            </div>
            <div className="text-xl font-extrabold font-num text-slate-900 dark:text-white">
              {dataSummary.categoriesCount}
            </div>
          </AppCard>

          <AppCard padding="sm">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'فواتير البيع' : 'Sales Invoices'}</span>
              <Receipt className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-xl font-extrabold font-num text-emerald-700 dark:text-emerald-400">
              {dataSummary.salesInvoicesCount}
            </div>
          </AppCard>

          <AppCard padding="sm">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'فواتير الشراء' : 'Purchase Invoices'}</span>
              <Truck className="w-4 h-4 text-amber-700" />
            </div>
            <div className="text-xl font-extrabold font-num text-amber-700 dark:text-amber-400">
              {dataSummary.purchaseInvoicesCount}
            </div>
          </AppCard>

          <AppCard padding="sm">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'عدد الزبائن' : 'Customers'}</span>
              <Users className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            </div>
            <div className="text-xl font-extrabold font-num text-slate-900 dark:text-white">
              {dataSummary.customersCount}
            </div>
          </AppCard>

          <AppCard padding="sm">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'عدد الموردين' : 'Suppliers'}</span>
              <Truck className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            </div>
            <div className="text-xl font-extrabold font-num text-slate-900 dark:text-white">
              {dataSummary.suppliersCount}
            </div>
          </AppCard>

          <AppCard padding="sm">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'عدد القيود' : 'Journal Entries'}</span>
              <BookOpen className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            </div>
            <div className="text-xl font-extrabold font-num text-slate-900 dark:text-white">
              {dataSummary.journalEntriesCount}
            </div>
          </AppCard>

          <AppCard padding="sm" className="border-[#C9A227]/60">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'إجمالي قيمة المخزون' : 'Stock Value'}</span>
              <Boxes className="w-4 h-4 text-[#C9A227]" />
            </div>
            <div dir="ltr" className="text-base font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A] w-fit">
              {formatMinorAmount(dataSummary.totalStockValueMinor, dataSummary.primaryCurrency, lang)}
            </div>
          </AppCard>

          <AppCard padding="sm" className="border-[#C9A227]/60 col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>{isAr ? 'رصيد الصندوق' : 'Cash Balance'}</span>
              <Wallet className="w-4 h-4 text-[#C9A227]" />
            </div>
            <div dir="ltr" className="text-base font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A] w-fit">
              {formatMinorAmount(dataSummary.cashBoxBalanceMinor, dataSummary.primaryCurrency, lang)}
            </div>
          </AppCard>
        </div>
      </div>
    </div>
  );
};
