import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  MessageCircle,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { ErpParty, ErpPartyKind } from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  getTodayIsoDate,
  normalizeArabicDigits,
  sanitizePhoneForLink,
} from '../../core/formatting/formatters';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { escapeDocHtml, getPaymentMethodLabel } from '../../core/erp/erpDocumentPrinter';
import { AppButton, AppModal, WaffiLogoMark } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { useLedger } from '../../state/LedgerContext';

interface StatementLedgerRow {
  id: string;
  date: string;
  createdAt: string;
  docType: 'INVOICE' | 'UPFRONT_PAY' | 'PAYMENT' | 'RETURN';
  docTypeLabel: string;
  reference: string;
  description: string;
  debitMinor: number;
  creditMinor: number;
  runningBalanceMinor: number;
  isCancelled?: boolean;
}

export const PartyStatementModal: React.FC<{
  party: ErpParty | null;
  kind: ErpPartyKind;
  displayCurrency: Currency;
  onClose: () => void;
}> = ({ party, kind, displayCurrency, onClose }) => {
  const { snapshot, showToast } = useLedger();
  const {
    invoices,
    partyPayments,
    salesReturns,
    purchaseReturns,
    currencySettings,
  } = useErpData();

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const isCustomer = kind === 'CUSTOMER';
  const businessName = snapshot.app_settings.businessName || 'وَفّي بلس - Waffi Plus';

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const statement = useMemo(() => {
    if (!party) {
      return {
        allRows: [] as StatementLedgerRow[],
        filteredRows: [] as StatementLedgerRow[],
        openingBeforeFromMinor: 0,
        totalDebitMinor: 0,
        totalPaymentsMinor: 0,
        totalReturnsMinor: 0,
        closingBalanceMinor: 0,
      };
    }

    const invoiceType = isCustomer ? 'SALE' : 'PURCHASE';
    const rawEvents: Array<Omit<StatementLedgerRow, 'runningBalanceMinor'>> = [];

    for (const inv of invoices) {
      if (inv.type !== invoiceType || inv.partyId !== party.id) continue;
      const isCancelled = inv.status === 'CANCELLED';
      const totalConverted = convertMinorBySettings(
        inv.totalMinor,
        inv.currency,
        displayCurrency,
        currencySettings
      );
      const paidConverted = convertMinorBySettings(
        inv.paidMinor,
        inv.currency,
        displayCurrency,
        currencySettings
      );

      rawEvents.push({
        id: `inv_${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt,
        docType: 'INVOICE',
        docTypeLabel: isAr
          ? isCustomer
            ? 'فاتورة مبيعات'
            : 'فاتورة مشتريات'
          : isCustomer
          ? 'Sales Invoice'
          : 'Purchase Invoice',
        reference: inv.invoiceNumber,
        description: `${inv.items.length} ${isAr ? 'أصناف' : 'items'} · ${getPaymentMethodLabel(
          inv.paymentMethod,
          isAr
        )}${inv.notes ? ` · ${inv.notes}` : ''}`,
        debitMinor: isCancelled ? 0 : totalConverted,
        creditMinor: 0,
        isCancelled,
      });

      if (!isCancelled && paidConverted > 0) {
        rawEvents.push({
          id: `upfront_${inv.id}`,
          date: inv.date,
          createdAt: `${inv.createdAt}_z`,
          docType: 'UPFRONT_PAY',
          docTypeLabel: isAr ? 'دفعة مقدمة بالفاتورة' : 'Invoice Payment',
          reference: inv.invoiceNumber,
          description: isAr
            ? `سداد فوري عند إصدار الفاتورة ${inv.invoiceNumber}`
            : `Paid on invoice ${inv.invoiceNumber}`,
          debitMinor: 0,
          creditMinor: paidConverted,
        });
      }
    }

    for (const pay of partyPayments) {
      if (pay.partyKind !== kind || pay.partyId !== party.id) continue;
      const amountConv = convertMinorBySettings(
        pay.amountMinor,
        pay.currency,
        displayCurrency,
        currencySettings
      );
      rawEvents.push({
        id: `pay_${pay.id}`,
        date: pay.date,
        createdAt: pay.createdAt,
        docType: 'PAYMENT',
        docTypeLabel: isAr ? 'سند سداد' : 'Payment Voucher',
        reference: pay.paymentNumber,
        description: pay.notes || (isAr ? 'سداد دفعة من الحساب' : 'Account payment'),
        debitMinor: 0,
        creditMinor: amountConv,
      });
    }

    const partyReturns = isCustomer ? salesReturns : purchaseReturns;
    for (const ret of partyReturns) {
      if (ret.partyId !== party.id) continue;
      const retConv = convertMinorBySettings(
        ret.refundTotalMinor,
        ret.currency,
        displayCurrency,
        currencySettings
      );
      rawEvents.push({
        id: `ret_${ret.id}`,
        date: ret.date,
        createdAt: ret.createdAt,
        docType: 'RETURN',
        docTypeLabel: isAr ? 'إشعار مرتجع' : 'Return Note',
        reference: ret.returnNumber,
        description: `${ret.itemName} (${ret.returnedQty}) · ${
          isAr ? `فاتورة ${ret.invoiceNumber}` : `Inv ${ret.invoiceNumber}`
        }${ret.notes ? ` · ${ret.notes}` : ''}`,
        debitMinor: 0,
        creditMinor: retConv,
      });
    }

    rawEvents.sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return a.createdAt.localeCompare(b.createdAt);
    });

    let running = 0;
    const allRows: StatementLedgerRow[] = rawEvents.map((ev) => {
      running += ev.debitMinor - ev.creditMinor;
      return { ...ev, runningBalanceMinor: running };
    });

    const q = normalizeArabicDigits(searchQuery).trim().toLowerCase();
    let openingBeforeFromMinor = 0;
    if (fromDate) {
      for (const r of allRows) {
        if (r.date < fromDate) {
          openingBeforeFromMinor = r.runningBalanceMinor;
        }
      }
    }

    const filteredRows = allRows.filter((row) => {
      if (fromDate && row.date < fromDate) return false;
      if (toDate && row.date > toDate) return false;
      if (q) {
        const refHit = row.reference.toLowerCase().includes(q);
        const descHit = row.description.toLowerCase().includes(q);
        const typeHit = row.docTypeLabel.toLowerCase().includes(q);
        if (!refHit && !descHit && !typeHit) return false;
      }
      return true;
    });

    const totalDebitMinor = filteredRows.reduce((s, r) => s + r.debitMinor, 0);
    const totalPaymentsMinor = filteredRows
      .filter((r) => r.docType === 'PAYMENT' || r.docType === 'UPFRONT_PAY')
      .reduce((s, r) => s + r.creditMinor, 0);
    const totalReturnsMinor = filteredRows
      .filter((r) => r.docType === 'RETURN')
      .reduce((s, r) => s + r.creditMinor, 0);

    const closingBalanceMinor =
      !fromDate && !toDate && !q
        ? convertMinorBySettings(
            party.debtMinor,
            party.currency,
            displayCurrency,
            currencySettings
          )
        : filteredRows.length > 0
        ? filteredRows[filteredRows.length - 1].runningBalanceMinor
        : openingBeforeFromMinor;

    return {
      allRows,
      filteredRows,
      openingBeforeFromMinor,
      totalDebitMinor,
      totalPaymentsMinor,
      totalReturnsMinor,
      closingBalanceMinor,
    };
  }, [
    party,
    invoices,
    partyPayments,
    salesReturns,
    purchaseReturns,
    isCustomer,
    kind,
    displayCurrency,
    currencySettings,
    fromDate,
    toDate,
    searchQuery,
    isAr,
  ]);

  if (!party) return null;

  const handlePrintStatement = () => {
    const win = window.open('', '_blank', 'width=920,height=780');
    if (!win) {
      showToast(
        isAr ? 'يرجى السماح بالنوافذ المنبثقة للطباعة' : 'Allow popups to print',
        'error'
      );
      return;
    }

    const rowsHtml = statement.filteredRows
      .map(
        (r, i) => `<tr>
          <td class="num">${i + 1}</td>
          <td class="num">${escapeDocHtml(formatDateDisplay(r.date, lang))}</td>
          <td><strong>${escapeDocHtml(r.reference)}</strong><div class="sub">${escapeDocHtml(r.docTypeLabel)}</div></td>
          <td>${escapeDocHtml(r.description)}${
            r.isCancelled ? ` <span class="badge-cancel">${isAr ? 'ملغية' : 'Cancelled'}</span>` : ''
          }</td>
          <td class="num" dir="ltr">${r.debitMinor > 0 ? escapeDocHtml(formatMinorAmount(r.debitMinor, displayCurrency, lang)) : '-'}</td>
          <td class="num" dir="ltr">${r.creditMinor > 0 ? escapeDocHtml(formatMinorAmount(r.creditMinor, displayCurrency, lang)) : '-'}</td>
          <td class="num" dir="ltr"><strong>${escapeDocHtml(formatMinorAmount(r.runningBalanceMinor, displayCurrency, lang))}</strong></td>
        </tr>`
      )
      .join('');

    const html = `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${escapeDocHtml(isAr ? `كشف حساب - ${party.name}` : `Statement - ${party.name}`)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  body { font-family: Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; padding: 20px; font-size: 12px; }
  .num { font-variant-numeric: tabular-nums; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #C9A227; padding-bottom: 12px; margin-bottom: 14px; }
  .brand { font-size: 20px; font-weight: 800; color: #0B3D2E; }
  .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #0B3D2E; color: #C9A227; font-weight: 800; font-size: 12px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
  .kpi .lbl { font-size: 10.5px; color: #64748b; }
  .kpi .val { font-size: 14px; font-weight: 800; color: #0B3D2E; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th { background: #0B3D2E; color: #fff; padding: 8px; text-align: ${isAr ? 'right' : 'left'}; border-bottom: 2px solid #C9A227; }
  td { border-bottom: 1px solid #e2e8f0; padding: 7px 8px; vertical-align: top; }
  .sub { font-size: 10px; color: #64748b; }
  .badge-cancel { background: #dc2626; color: #fff; padding: 1px 6px; border-radius: 4px; font-size: 9.5px; font-weight: 700; }
  .signs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; margin-top: 26px; padding-top: 12px; border-top: 1px dashed #cbd5e1; text-align: center; font-size: 11px; color: #475569; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <div class="brand">${escapeDocHtml(businessName)}</div>
      <div style="margin-top:4px;font-weight:700;">${escapeDocHtml(party.name)}${
        party.phone ? ` · ${escapeDocHtml(party.phone)}` : ''
      }</div>
    </div>
    <div style="text-align:end;">
      <span class="badge">${escapeDocHtml(
        isAr
          ? isCustomer
            ? 'كشف حساب زبون'
            : 'كشف حساب مورد'
          : 'Account Statement'
      )}</span>
      <div class="num" style="margin-top:4px;font-size:11px;color:#475569;">${escapeDocHtml(
        formatDateDisplay(getTodayIsoDate(), lang)
      )}</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="lbl">${isAr ? 'إجمالي الفواتير' : 'Total Invoiced'}</div><div class="val num" dir="ltr">${escapeDocHtml(formatMinorAmount(statement.totalDebitMinor, displayCurrency, lang))}</div></div>
    <div class="kpi"><div class="lbl">${isAr ? 'المدفوعات' : 'Payments'}</div><div class="val num" dir="ltr">${escapeDocHtml(formatMinorAmount(statement.totalPaymentsMinor, displayCurrency, lang))}</div></div>
    <div class="kpi"><div class="lbl">${isAr ? 'المرتجعات' : 'Returns'}</div><div class="val num" dir="ltr">${escapeDocHtml(formatMinorAmount(statement.totalReturnsMinor, displayCurrency, lang))}</div></div>
    <div class="kpi"><div class="lbl">${isAr ? (isCustomer ? 'المتبقي على الزبون (لك)' : 'المتبقي للمورد (عليك)') : 'Net Balance'}</div><div class="val num" dir="ltr">${escapeDocHtml(formatMinorAmount(statement.closingBalanceMinor, displayCurrency, lang))}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>${isAr ? 'التاريخ' : 'Date'}</th>
        <th>${isAr ? 'المرجع / النوع' : 'Ref / Type'}</th>
        <th>${isAr ? 'البيان' : 'Description'}</th>
        <th>${isAr ? 'مدين' : 'Debit'}</th>
        <th>${isAr ? 'دائن' : 'Credit'}</th>
        <th>${isAr ? 'الرصيد التراكمي' : 'Balance'}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="signs">
    <div>${isAr ? 'توقيع المحاسب' : 'Accountant'}<div style="margin-top:22px;border-bottom:1px solid #94a3b8;width:70%;margin-inline:auto;"></div></div>
    <div>${isAr ? 'مصادقة صاحب الحساب' : 'Party Approval'}<div style="margin-top:22px;border-bottom:1px solid #94a3b8;width:70%;margin-inline:auto;"></div></div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 260);
  };

  const handleExportExcel = () => {
    const rows = statement.filteredRows.map((r, i) => ({
      '#': i + 1,
      التاريخ: r.date,
      النوع: r.docTypeLabel,
      المرجع: r.reference,
      البيان: r.isCancelled ? `${r.description} (ملغية)` : r.description,
      مدين: r.debitMinor / 100,
      دائن: r.creditMinor / 100,
      'الرصيد التراكمي': r.runningBalanceMinor / 100,
      العملة: displayCurrency,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'كشف حساب');
    XLSX.writeFile(wb, `statement-${party.name}-${getTodayIsoDate()}.xlsx`);
    showToast(isAr ? 'تم تصدير كشف الحساب إلى Excel' : 'Statement exported', 'success');
  };

  const handleShareWhatsApp = () => {
    const msg = `*${isAr ? (isCustomer ? 'كشف حساب زبون' : 'كشف حساب مورد') : 'Account Statement'} - ${businessName}*\n${
      isAr ? 'الاسم:' : 'Name:'
    } ${party.name}\n${isAr ? 'إجمالي الفواتير:' : 'Invoices:'} ${formatMinorAmount(
      statement.totalDebitMinor,
      displayCurrency,
      lang
    )}\n${isAr ? 'المدفوعات:' : 'Payments:'} ${formatMinorAmount(
      statement.totalPaymentsMinor,
      displayCurrency,
      lang
    )}\n${isAr ? 'المرتجعات:' : 'Returns:'} ${formatMinorAmount(
      statement.totalReturnsMinor,
      displayCurrency,
      lang
    )}\n*${
      isAr
        ? isCustomer
          ? 'الرصيد المتبقي (لك):'
          : 'الرصيد المتبقي (عليك):'
        : 'Net Balance:'
    } ${formatMinorAmount(statement.closingBalanceMinor, displayCurrency, lang)}*`;

    const phoneClean = party.phone ? sanitizePhoneForLink(party.phone).replace(/^\+/, '') : '';
    const url = phoneClean
      ? `https://wa.me/${phoneClean}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <AppModal
      open={Boolean(party)}
      onClose={onClose}
      title={
        isAr
          ? `كشف حساب ${isCustomer ? 'الزبون' : 'المورد'}: ${party.name}`
          : `Account Statement: ${party.name}`
      }
      size="xl"
    >
      <div className="space-y-4">
        {/* Executive Statement Header */}
        <div className="p-4 rounded-2xl bg-[#0B3D2E] text-white border-2 border-[#C9A227]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <WaffiLogoMark size={44} />
            <div>
              <div className="text-xs font-bold text-[#E2C15A]">{businessName}</div>
              <div className="text-base sm:text-lg font-extrabold">{party.name}</div>
              <div className="text-[11px] text-white/80 font-num">
                {party.phone ? party.phone : isAr ? 'بدون رقم جوال' : 'No phone'} ·{' '}
                {isAr
                  ? isCustomer
                    ? 'حساب زبون'
                    : 'حساب مورد'
                  : isCustomer
                  ? 'Customer'
                  : 'Supplier'}
              </div>
            </div>
          </div>

          <div className="text-start sm:text-end">
            <div className="text-[11px] font-bold text-[#E2C15A]">
              {isAr
                ? isCustomer
                  ? 'صافي المتبقي على الزبون (لك):'
                  : 'صافي المتبقي للمورد (عليك):'
                : 'Net Closing Balance:'}
            </div>
            <div dir="ltr" className="text-2xl font-extrabold font-num mt-0.5 w-fit sm:ms-auto">
              {formatMinorAmount(statement.closingBalanceMinor, displayCurrency, lang)}
            </div>
          </div>
        </div>

        {/* 4 Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] text-slate-500">{isAr ? 'إجمالي الفواتير' : 'Invoiced'}</div>
            <div dir="ltr" className="text-sm font-extrabold font-num text-slate-900 dark:text-white mt-0.5 w-fit">
              {formatMinorAmount(statement.totalDebitMinor, displayCurrency, lang)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
              {isAr ? 'إجمالي المدفوعات' : 'Payments'}
            </div>
            <div dir="ltr" className="text-sm font-extrabold font-num text-emerald-700 dark:text-emerald-400 mt-0.5 w-fit">
              {formatMinorAmount(statement.totalPaymentsMinor, displayCurrency, lang)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
            <div className="text-[11px] text-amber-800 dark:text-amber-300">
              {isAr ? 'إجمالي المرتجعات' : 'Returns'}
            </div>
            <div dir="ltr" className="text-sm font-extrabold font-num text-amber-700 dark:text-amber-400 mt-0.5 w-fit">
              {formatMinorAmount(statement.totalReturnsMinor, displayCurrency, lang)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/30 border border-[#C9A227]/60">
            <div className="text-[11px] text-[#0B3D2E] dark:text-[#E2C15A] font-bold">
              {isAr ? 'عدد الحركات' : 'Entries'}
            </div>
            <div className="text-sm font-extrabold font-num text-[#0B3D2E] dark:text-white mt-0.5">
              {statement.filteredRows.length}
            </div>
          </div>
        </div>

        {/* Filters & Action Buttons */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              {isAr ? 'من تاريخ' : 'From'}
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              {isAr ? 'إلى تاريخ' : 'To'}
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="lg:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              {isAr ? 'بحث في الحركات' : 'Search'}
            </label>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isAr ? 'رقم الفاتورة أو البيان...' : 'Reference or notes...'}
              className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="lg:col-span-2">
            {(fromDate || toDate || searchQuery) && (
              <AppButton
                fullWidth
                size="sm"
                variant="outline"
                icon={<RotateCcw className="w-3.5 h-3.5" />}
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setSearchQuery('');
                }}
              >
                {isAr ? 'إعادة' : 'Reset'}
              </AppButton>
            )}
          </div>
        </div>

        {/* Chronological Running Balance Ledger Table */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-80 overflow-y-auto">
          {statement.filteredRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {isAr ? 'لا توجد حركات مطابقة في كشف الحساب.' : 'No statement rows found.'}
            </div>
          ) : (
            <table className="w-full text-start border-collapse text-xs min-w-[680px]">
              <thead className="sticky top-0 z-10">
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-3 py-2.5 text-start">#</th>
                  <th className="px-3 py-2.5 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-3 py-2.5 text-start">{isAr ? 'النوع والمرجع' : 'Ref'}</th>
                  <th className="px-3 py-2.5 text-start">{isAr ? 'البيان' : 'Details'}</th>
                  <th className="px-3 py-2.5 text-start">{isAr ? 'مدين' : 'Debit'}</th>
                  <th className="px-3 py-2.5 text-start">{isAr ? 'دائن' : 'Credit'}</th>
                  <th className="px-3 py-2.5 text-start">{isAr ? 'الرصيد التراكمي' : 'Balance'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {statement.filteredRows.map((row, idx) => (
                  <tr
                    key={row.id}
                    className={
                      row.isCancelled
                        ? 'bg-red-50/40 dark:bg-red-950/20 opacity-75'
                        : row.docType === 'PAYMENT' || row.docType === 'UPFRONT_PAY'
                        ? 'bg-emerald-50/35 dark:bg-emerald-950/15'
                        : row.docType === 'RETURN'
                        ? 'bg-amber-50/35 dark:bg-amber-950/15'
                        : ''
                    }
                  >
                    <td className="px-3 py-2 font-num text-slate-400">{idx + 1}</td>
                    <td className="px-3 py-2 font-num whitespace-nowrap">
                      {formatDateDisplay(row.date, lang)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-bold font-num text-[#0B3D2E] dark:text-[#C9A227]">
                        {row.reference}
                      </div>
                      <div className="text-[10px] text-slate-500">{row.docTypeLabel}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                      <span>{row.description}</span>
                      {row.isCancelled && (
                        <span className="ms-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
                          {isAr ? 'ملغية' : 'Cancelled'}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-num font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      <span dir="ltr">
                        {row.debitMinor > 0
                          ? formatMinorAmount(row.debitMinor, displayCurrency, lang)
                          : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-num font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      <span dir="ltr">
                        {row.creditMinor > 0
                          ? formatMinorAmount(row.creditMinor, displayCurrency, lang)
                          : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-num font-extrabold text-[#0B3D2E] dark:text-[#E2C15A] whitespace-nowrap">
                      <span dir="ltr">
                        {formatMinorAmount(row.runningBalanceMinor, displayCurrency, lang)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Print / Export / Share Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <AppButton
            variant="primary"
            icon={<Printer className="w-4 h-4 text-[#C9A227]" />}
            onClick={handlePrintStatement}
          >
            {isAr ? 'طباعة كشف الحساب (A4)' : 'Print Statement'}
          </AppButton>
          <AppButton
            variant="outline"
            icon={<FileSpreadsheet className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
            onClick={handleExportExcel}
          >
            {isAr ? 'تصدير Excel' : 'Export Excel'}
          </AppButton>
          <AppButton
            variant="success"
            icon={<MessageCircle className="w-4 h-4" />}
            onClick={handleShareWhatsApp}
          >
            {isAr ? 'إرسال واتساب' : 'Send WhatsApp'}
          </AppButton>
        </div>
      </div>
    </AppModal>
  );
};
