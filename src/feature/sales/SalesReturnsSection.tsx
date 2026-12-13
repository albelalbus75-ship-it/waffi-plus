import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Eye, RotateCcw } from 'lucide-react';
import {
  Currency,
  Language,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import { SALE_UNIT_CONFIG, SalesReturnRecord, SaleUnit } from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  getTodayIsoDate,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';
import { AppButton, AppCard, EmptyState } from '../../core/designsystem/components';
import { recordSalesReturn, useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';
import { ErpDocumentPreviewModal } from '../erp/ErpDocumentPreviewModal';

export const SalesReturnsSection: React.FC<{
  displayCurrency: Currency;
  preselectedInvoiceId?: string | null;
}> = ({ displayCurrency, preselectedInvoiceId }) => {
  const { snapshot, activeUser, useCases, showToast } = useLedger();
  const { invoices, salesReturns, customers, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const activeInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => inv.type === 'SALE' && inv.status !== 'CANCELLED')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [invoices]
  );

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>(
    preselectedInvoiceId || activeInvoices[0]?.id || ''
  );
  const [selectedLineIdx, setSelectedLineIdx] = useState<number>(0);
  const [returnQtyStr, setReturnQtyStr] = useState<string>('1');
  const [date, setDate] = useState<string>(getTodayIsoDate());
  const [notes, setNotes] = useState<string>('');
  const [previewReturn, setPreviewReturn] = useState<SalesReturnRecord | null>(null);

  useEffect(() => {
    if (preselectedInvoiceId) {
      setSelectedInvoiceId(preselectedInvoiceId);
      setSelectedLineIdx(0);
    }
  }, [preselectedInvoiceId]);

  const selectedInvoice = useMemo(
    () => activeInvoices.find((i) => i.id === selectedInvoiceId) ?? activeInvoices[0],
    [activeInvoices, selectedInvoiceId]
  );

  const selectedLine = selectedInvoice?.items[selectedLineIdx] ?? selectedInvoice?.items[0];
  const maxReturnable = selectedLine
    ? Math.max(0, Math.round((selectedLine.quantity - (selectedLine.returnedQty ?? 0)) * 100) / 100)
    : 0;

  const parsedReturnQty = useMemo(() => {
    const clean = normalizeArabicDigits(returnQtyStr).trim();
    if (!clean || !/^\d+(\.\d{1,2})?$/.test(clean)) return 0;
    const val = Number(clean);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 0;
  }, [returnQtyStr]);

  const estimatedRefundMinor = selectedLine
    ? Math.round(parsedReturnQty * selectedLine.unitPriceMinor)
    : 0;

  const handleReturnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice || !selectedLine) return;
    if (parsedReturnQty <= 0 || parsedReturnQty > maxReturnable) {
      showToast(
        isAr
          ? `أدخل كمية مرتجع صالحة (بحد أقصى ${maxReturnable})`
          : `Enter valid return qty (max ${maxReturnable})`,
        'error'
      );
      return;
    }

    try {
      const rec = recordSalesReturn({
        invoiceId: selectedInvoice.id,
        lineIndex: selectedLineIdx,
        returnQty: parsedReturnQty,
        date,
        userName: activeUser?.name ?? 'مدير النظام',
        notes,
      });

      // Also sync reduction to Waffi's original Accounts Ledger if linked
      if (selectedInvoice.partyId && rec.refundTotalMinor > 0) {
        const cust = customers.find((c) => c.id === selectedInvoice.partyId);
        if (cust?.ledgerAccountId) {
          try {
            useCases.recordTransaction({
              accountId: cust.ledgerAccountId,
              type: TransactionType.PAYMENT,
              direction: TransactionDirection.IN,
              amountMinor: rec.refundTotalMinor,
              currency: rec.currency,
              occurredAt: new Date().toISOString(),
              note: `مرتجع مبيعات ${rec.returnNumber} من فاتورة ${rec.invoiceNumber}`,
              confirmCurrencyMismatch: true,
            });
          } catch {
            // ERP customer debt & return journal already persisted
          }
        }
      }

      setReturnQtyStr('1');
      setNotes('');
      setPreviewReturn(rec);
      showToast(
        isAr
          ? `تم اعتماد المرتجع ${rec.returnNumber} وإرجاع ${rec.baseQtyRestored} حبة للمخزون وتسجيل القيد المحاسبي`
          : `Return ${rec.returnNumber} recorded and stock restored`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل المرتجع', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {activeInvoices.length === 0 ? (
        <EmptyState
          icon={<RotateCcw className="w-6 h-6" />}
          title={isAr ? 'لا توجد فواتير مبيعات متاحة للمرتجع' : 'No invoices available for return'}
          description={
            isAr
              ? 'ستظهر الفواتير هنا بعد إتمام البيع في شاشة نقطة البيع.'
              : 'Invoices appear here once sales are completed.'
          }
        />
      ) : (
        <AppCard className="space-y-4">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="w-10 h-10 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {isAr ? 'مرتجع المبيعات' : 'Sales Returns'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'اختر الفاتورة والصنف والكمية المرتجعة؛ يرجع المخزون تلقائياً ويُسجل قيد مرتجع ويُخصم من حساب الزبون'
                  : 'Select invoice and item to restore stock, record a return entry, and credit customer'}
              </p>
            </div>
          </div>

          <form onSubmit={handleReturnSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'اختر الفاتورة *' : 'Select Invoice *'}
                </label>
                <select
                  value={selectedInvoice?.id ?? ''}
                  onChange={(e) => {
                    setSelectedInvoiceId(e.target.value);
                    setSelectedLineIdx(0);
                  }}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                >
                  {activeInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.partyName || 'زبون نقدي'} ({inv.date})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'اختر الصنف من الفاتورة *' : 'Select Item *'}
                </label>
                <select
                  value={selectedLineIdx}
                  onChange={(e) => setSelectedLineIdx(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                >
                  {selectedInvoice?.items.map((l, idx) => {
                    const unitLabel = l.unit
                      ? SALE_UNIT_CONFIG[l.unit].labelAr
                      : 'حبة';
                    const rem = Math.max(0, l.quantity - (l.returnedQty ?? 0));
                    return (
                      <option key={`${l.itemId}_${idx}`} value={idx}>
                        {l.itemName} ({unitLabel}) — المتاح للإرجاع: {rem}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? `كمية المرتجع (الأقصى: ${maxReturnable})` : `Return Qty (Max: ${maxReturnable})`}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={returnQtyStr}
                  onChange={(e) => setReturnQtyStr(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'تاريخ المرتجع' : 'Return Date'}
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div className="md:col-span-5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'سبب / ملاحظة المرتجع' : 'Reason / Notes'}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isAr ? 'اختياري...' : 'Optional...'}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>

              <div className="md:col-span-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-900 dark:text-emerald-200">
                  {isAr ? 'قيمة المرتجع المخصومة:' : 'Return Amount:'}
                </span>
                <span dir="ltr" className="text-sm font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]">
                  {selectedInvoice
                    ? formatMinorAmount(estimatedRefundMinor, selectedInvoice.currency, lang)
                    : '0'}
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <AppButton
                type="submit"
                variant="primary"
                disabled={maxReturnable <= 0}
                icon={<CheckCircle2 className="w-4 h-4 text-[#C9A227]" />}
              >
                {isAr ? 'اعتماد المرتجع وتحديث المخزون والحساب' : 'Approve Sales Return'}
              </AppButton>
            </div>
          </form>
        </AppCard>
      )}

      {/* Sales Returns Log */}
      <AppCard padding="none" className="overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <BookOpen className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>{isAr ? 'سجل مرتجعات المبيعات' : 'Sales Returns History'}</span>
          </div>
          <span className="text-xs font-num text-slate-500">{salesReturns.length}</span>
        </div>

        {salesReturns.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {isAr ? 'لا توجد مرتجعات مسجلة بعد.' : 'No returns recorded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'رقم المرتجع' : 'Return #'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الفاتورة' : 'Invoice'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الزبون' : 'Customer'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الصنف' : 'Item'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الكمية المرتجعة' : 'Qty'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'القيمة' : 'Value'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-4 py-2.5 text-center text-xs font-bold">{isAr ? 'المستند' : 'Voucher'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {salesReturns.map((ret) => {
                  const unitLabel = SALE_UNIT_CONFIG[ret.unit as SaleUnit]?.labelAr ?? 'حبة';
                  const dispVal = convertMinorBySettings(
                    ret.refundTotalMinor,
                    ret.currency,
                    displayCurrency,
                    currencySettings
                  );
                  return (
                    <tr key={ret.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 text-xs font-bold font-num text-[#0B3D2E] dark:text-[#C9A227]">
                        {ret.returnNumber}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-num">{ret.invoiceNumber}</td>
                      <td className="px-4 py-2.5 text-xs font-bold">{ret.partyName || 'زبون نقدي'}</td>
                      <td className="px-4 py-2.5 text-sm font-bold text-slate-900 dark:text-white">
                        {ret.itemName}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-num font-bold text-emerald-700 dark:text-emerald-400">
                        {ret.returnedQty} {unitLabel} (+{ret.baseQtyRestored} حبة)
                      </td>
                      <td className="px-4 py-2.5 text-xs font-bold font-num">
                        <span dir="ltr">{formatMinorAmount(dispVal, displayCurrency, lang)}</span>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-num text-slate-500">
                        {formatDateDisplay(ret.date, lang)}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <AppButton
                          size="sm"
                          variant="outline"
                          icon={<Eye className="w-3.5 h-3.5" />}
                          onClick={() => setPreviewReturn(ret)}
                        >
                          {isAr ? 'معاينة / طباعة' : 'Preview'}
                        </AppButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AppCard>

      <ErpDocumentPreviewModal
        doc={previewReturn ? { kind: 'SALE_RETURN', record: previewReturn } : null}
        onClose={() => setPreviewReturn(null)}
      />
    </div>
  );
};
