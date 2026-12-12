import React, { useMemo, useState } from 'react';
import {
  Ban,
  Eye,
  MessageCircle,
  Printer,
  Receipt,
  RotateCcw,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { ErpInvoice, SALE_UNIT_CONFIG } from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';
import {
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
  SearchBar,
} from '../../core/designsystem/components';
import { cancelSaleInvoice, useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';
import {
  getPaymentMethodLabel,
  printSaleInvoice,
  shareSaleInvoiceWhatsApp,
} from './saleInvoiceActions';

export const SalesInvoicesSection: React.FC<{
  displayCurrency: Currency;
  onStartReturn: (invoiceId: string) => void;
}> = ({ displayCurrency, onStartReturn }) => {
  const { snapshot, activeUser, showToast } = useLedger();
  const { invoices, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const businessName = snapshot.app_settings.businessName || 'وَفّي - Waffi';

  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState<ErpInvoice | null>(null);
  const [pendingCancel, setPendingCancel] = useState<ErpInvoice | null>(null);

  const saleInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => inv.type === 'SALE')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [invoices]
  );

  const filtered = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return saleInvoices.filter((inv) => {
      if (dateFilter && inv.date !== dateFilter) return false;
      if (q) {
        const numMatch = inv.invoiceNumber.toLowerCase().includes(q);
        const custMatch = (inv.partyName || 'زبون نقدي').toLowerCase().includes(q);
        const dateMatch = inv.date.includes(q);
        if (!numMatch && !custMatch && !dateMatch) return false;
      }
      return true;
    });
  }, [saleInvoices, query, dateFilter]);

  const handleConfirmCancel = () => {
    if (!pendingCancel) return;
    try {
      const updated = cancelSaleInvoice({
        invoiceId: pendingCancel.id,
        userName: activeUser?.name ?? 'مدير النظام',
      });
      setPendingCancel(null);
      if (selectedInvoice?.id === updated.id) {
        setSelectedInvoice(updated);
      }
      showToast(
        isAr
          ? `تم إلغاء الفاتورة ${updated.invoiceNumber} وإرجاع الكميات للمخزون`
          : `Invoice ${updated.invoiceNumber} cancelled and stock restored`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إلغاء الفاتورة', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Search by Customer / Invoice # & Date */}
      <AppCard padding="sm" className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <SearchBar
          className="md:col-span-7"
          value={query}
          onChange={setQuery}
          placeholder={
            isAr
              ? 'ابحث باسم الزبون أو رقم الفاتورة...'
              : 'Search by customer name or invoice #...'
          }
        />
        <div className="md:col-span-5 flex items-center gap-2">
          <input
            type="date"
            aria-label={isAr ? 'تصفية بالتاريخ' : 'Filter by date'}
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="flex-1 min-h-[44px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
          />
          {dateFilter && (
            <AppButton size="sm" variant="outline" onClick={() => setDateFilter('')}>
              {isAr ? 'الكل' : 'All'}
            </AppButton>
          )}
        </div>
      </AppCard>

      {saleInvoices.length === 0 ? (
        <EmptyState
          icon={<Receipt className="w-6 h-6" />}
          title={isAr ? 'لا توجد فواتير مبيعات بعد' : 'No sales invoices yet'}
          description={
            isAr
              ? 'أتمّ أول عملية بيع من شاشة نقطة البيع لتظهر الفاتورة هنا.'
              : 'Complete a sale in POS to see invoices here.'
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="w-6 h-6" />}
          title={isAr ? 'لا توجد فواتير مطابقة للبحث' : 'No matching invoices'}
          description={isAr ? 'جرّب تغيير الزبون أو التاريخ.' : 'Try changing filters.'}
        />
      ) : (
        <AppCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[840px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'رقم الفاتورة' : 'Invoice #'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الزبون' : 'Customer'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الإجمالي' : 'Total'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المدفوع' : 'Paid'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المتبقي' : 'Remaining'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'طريقة الدفع' : 'Method'}</th>
                  <th className="px-4 py-3 text-center text-xs font-bold">{isAr ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((inv) => {
                  const isCancelled = inv.status === 'CANCELLED';
                  const totalDisp = convertMinorBySettings(
                    inv.totalMinor,
                    inv.currency,
                    displayCurrency,
                    currencySettings
                  );
                  const paidDisp = convertMinorBySettings(
                    inv.paidMinor,
                    inv.currency,
                    displayCurrency,
                    currencySettings
                  );
                  const remDisp = convertMinorBySettings(
                    inv.remainingMinor,
                    inv.currency,
                    displayCurrency,
                    currencySettings
                  );

                  return (
                    <tr
                      key={inv.id}
                      className={
                        isCancelled
                          ? 'bg-red-50/50 dark:bg-red-950/20 opacity-75'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold font-num text-[#0B3D2E] dark:text-[#C9A227]">
                            {inv.invoiceNumber}
                          </span>
                          {isCancelled && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-600 text-white">
                              {isAr ? 'ملغية' : 'Cancelled'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-num text-slate-600 dark:text-slate-300">
                        {formatDateDisplay(inv.date, lang)}
                      </td>
                      <td className="px-4 py-3 text-sm font-bold text-slate-900 dark:text-white">
                        {inv.partyName || 'زبون نقدي'}
                      </td>
                      <td className="px-4 py-3 text-xs font-extrabold font-num text-slate-900 dark:text-white">
                        <span dir="ltr">{formatMinorAmount(totalDisp, displayCurrency, lang)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs font-bold font-num text-emerald-700 dark:text-emerald-400">
                        <span dir="ltr">{formatMinorAmount(paidDisp, displayCurrency, lang)}</span>
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-bold font-num ${
                          remDisp > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500'
                        }`}
                      >
                        <span dir="ltr">{formatMinorAmount(remDisp, displayCurrency, lang)}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                            inv.paymentMethod === 'CREDIT'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {getPaymentMethodLabel(inv.paymentMethod, isAr)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <AppButton
                            size="sm"
                            variant="outline"
                            icon={<Eye className="w-3.5 h-3.5" />}
                            onClick={() => setSelectedInvoice(inv)}
                          >
                            {isAr ? 'تفاصيل' : 'View'}
                          </AppButton>
                          {!isCancelled && (
                            <>
                              <AppButton
                                size="sm"
                                variant="secondary"
                                icon={<RotateCcw className="w-3.5 h-3.5" />}
                                onClick={() => onStartReturn(inv.id)}
                              >
                                {isAr ? 'مرتجع' : 'Return'}
                              </AppButton>
                              <AppButton
                                size="sm"
                                variant="danger"
                                icon={<Ban className="w-3.5 h-3.5" />}
                                onClick={() => setPendingCancel(inv)}
                              >
                                {isAr ? 'إلغاء فاتورة' : 'Cancel'}
                              </AppButton>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AppCard>
      )}

      {/* Invoice Details Modal */}
      <AppModal
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={
          selectedInvoice
            ? isAr
              ? `تفاصيل الفاتورة ${selectedInvoice.invoiceNumber}`
              : `Invoice ${selectedInvoice.invoiceNumber}`
            : ''
        }
        size="lg"
      >
        {selectedInvoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
              <div>
                <span className="text-slate-500">{isAr ? 'الزبون:' : 'Customer:'}</span>{' '}
                <strong className="text-slate-900 dark:text-white">
                  {selectedInvoice.partyName || 'زبون نقدي'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">{isAr ? 'التاريخ:' : 'Date:'}</span>{' '}
                <strong className="font-num">{selectedInvoice.date}</strong>
              </div>
              <div>
                <span className="text-slate-500">{isAr ? 'الدفع:' : 'Method:'}</span>{' '}
                <strong>{getPaymentMethodLabel(selectedInvoice.paymentMethod, isAr)}</strong>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <th className="px-3 py-2 text-start">{isAr ? 'الصنف' : 'Item'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'الوحدة' : 'Unit'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'الكمية' : 'Qty'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'المرتجع' : 'Returned'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'الإجمالي' : 'Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedInvoice.items.map((line, i) => (
                    <tr key={`${line.itemId}_${i}`}>
                      <td className="px-3 py-2 font-bold">{line.itemName}</td>
                      <td className="px-3 py-2">
                        {line.unit
                          ? isAr
                            ? SALE_UNIT_CONFIG[line.unit].labelAr
                            : SALE_UNIT_CONFIG[line.unit].labelEn
                          : 'حبة'}
                      </td>
                      <td className="px-3 py-2 font-num">{line.quantity}</td>
                      <td className="px-3 py-2 font-num text-amber-700 dark:text-amber-400">
                        {line.returnedQty ?? 0}
                      </td>
                      <td className="px-3 py-2 font-num font-bold">
                        <span dir="ltr">
                          {formatMinorAmount(
                            line.lineTotalMinor,
                            selectedInvoice.currency,
                            lang
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span>{isAr ? 'الإجمالي قبل الخصم:' : 'Subtotal:'}</span>
                <span dir="ltr" className="font-num font-bold">
                  {formatMinorAmount(selectedInvoice.subtotalMinor, selectedInvoice.currency, lang)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{isAr ? 'الخصم:' : 'Discount:'}</span>
                <span dir="ltr" className="font-num font-bold">
                  {formatMinorAmount(selectedInvoice.discountMinor, selectedInvoice.currency, lang)}
                </span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 text-sm font-extrabold text-[#0B3D2E] dark:text-[#E2C15A]">
                <span>{isAr ? 'الإجمالي النهائي:' : 'Final Total:'}</span>
                <span dir="ltr" className="font-num">
                  {formatMinorAmount(selectedInvoice.totalMinor, selectedInvoice.currency, lang)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <AppButton
                variant="primary"
                icon={<Printer className="w-4 h-4 text-[#C9A227]" />}
                onClick={() => printSaleInvoice(selectedInvoice, businessName, lang)}
              >
                {isAr ? 'طباعة الفاتورة' : 'Print'}
              </AppButton>
              <AppButton
                variant="success"
                icon={<MessageCircle className="w-4 h-4" />}
                onClick={() => shareSaleInvoiceWhatsApp(selectedInvoice, businessName, lang)}
              >
                {isAr ? 'إرسال واتساب' : 'WhatsApp'}
              </AppButton>
            </div>
          </div>
        )}
      </AppModal>

      {/* Cancel Invoice Confirmation */}
      <AppModal
        open={Boolean(pendingCancel)}
        onClose={() => setPendingCancel(null)}
        title={isAr ? 'تأكيد إلغاء الفاتورة' : 'Confirm Cancel Invoice'}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {isAr
              ? `هل أنت متأكد من إلغاء الفاتورة ${pendingCancel?.invoiceNumber ?? ''}؟ سيتم إرجاع الكميات المباعة للمخزون وتعديل حساب الزبون تلقائياً.`
              : `Cancel invoice ${pendingCancel?.invoiceNumber ?? ''}? Sold stock will be restored.`}
          </p>
          <div className="flex items-center gap-2.5">
            <AppButton fullWidth variant="danger" onClick={handleConfirmCancel}>
              {isAr ? 'نعم، إلغاء الفاتورة' : 'Yes, Cancel'}
            </AppButton>
            <AppButton fullWidth variant="outline" onClick={() => setPendingCancel(null)}>
              {isAr ? 'تراجع' : 'Back'}
            </AppButton>
          </div>
        </div>
      </AppModal>
    </div>
  );
};
