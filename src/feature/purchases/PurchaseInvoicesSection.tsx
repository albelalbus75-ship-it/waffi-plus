import React, { useMemo, useState } from 'react';
import { Ban, Eye, Receipt, RotateCcw } from 'lucide-react';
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
import { cancelPurchaseInvoice, useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';

export const PurchaseInvoicesSection: React.FC<{
  displayCurrency: Currency;
  onStartReturn: (invoiceId: string) => void;
}> = ({ displayCurrency, onStartReturn }) => {
  const { snapshot, activeUser, showToast } = useLedger();
  const { invoices, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState<ErpInvoice | null>(null);
  const [pendingCancel, setPendingCancel] = useState<ErpInvoice | null>(null);

  const purchaseInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => inv.type === 'PURCHASE')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [invoices]
  );

  const filtered = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return purchaseInvoices.filter((inv) => {
      if (dateFilter && inv.date !== dateFilter) return false;
      if (q) {
        const numMatch = inv.invoiceNumber.toLowerCase().includes(q);
        const suppMatch = (inv.partyName || 'مورد نقدي').toLowerCase().includes(q);
        if (!numMatch && !suppMatch) return false;
      }
      return true;
    });
  }, [purchaseInvoices, query, dateFilter]);

  const handleConfirmCancel = () => {
    if (!pendingCancel) return;
    try {
      const updated = cancelPurchaseInvoice({
        invoiceId: pendingCancel.id,
        userName: activeUser?.name ?? 'مدير النظام',
      });
      setPendingCancel(null);
      if (selectedInvoice?.id === updated.id) {
        setSelectedInvoice(updated);
      }
      showToast(
        isAr
          ? `تم إلغاء فاتورة الشراء ${updated.invoiceNumber} وإرجاع الكميات وتسجيل قيد عكسي`
          : `Purchase invoice ${updated.invoiceNumber} cancelled`,
        'info'
      );
    } catch (err) {
      setPendingCancel(null);
      showToast(err instanceof Error ? err.message : 'تعذر إلغاء الفاتورة', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <AppCard padding="sm" className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <SearchBar
          className="md:col-span-7"
          value={query}
          onChange={setQuery}
          placeholder={
            isAr
              ? 'ابحث باسم المورد أو رقم فاتورة الشراء...'
              : 'Search by supplier or invoice #...'
          }
        />
        <div className="md:col-span-5 flex items-center gap-2">
          <input
            type="date"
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

      {purchaseInvoices.length === 0 ? (
        <EmptyState
          icon={<Receipt className="w-6 h-6" />}
          title={isAr ? 'لا توجد فواتير مشتريات بعد' : 'No purchase invoices yet'}
          description={
            isAr
              ? 'أضف أول فاتورة شراء من تبويب "إضافة فاتورة شراء" لتظهر هنا.'
              : 'Add a purchase invoice to see it listed here.'
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="w-6 h-6" />}
          title={isAr ? 'لا توجد فواتير مطابقة للبحث' : 'No matching invoices'}
          description={isAr ? 'جرّب تغيير المورد أو التاريخ.' : 'Try changing filters.'}
        />
      ) : (
        <AppCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'رقم الفاتورة' : 'Invoice #'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المورد' : 'Supplier'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الإجمالي' : 'Total'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المدفوع' : 'Paid'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المتبقي' : 'Remaining'}</th>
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
                          ? 'bg-red-50/50 dark:bg-red-950/20 opacity-80'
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
                      <td className="px-4 py-3 text-sm font-bold text-slate-900 dark:text-white">
                        {inv.partyName || 'مورد نقدي'}
                      </td>
                      <td className="px-4 py-3 text-xs font-num text-slate-600 dark:text-slate-300">
                        {formatDateDisplay(inv.date, lang)}
                      </td>
                      <td className="px-4 py-3 text-xs font-extrabold font-num">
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
                        <div className="flex items-center justify-center gap-1.5">
                          <AppButton
                            size="sm"
                            variant="outline"
                            icon={<Eye className="w-3.5 h-3.5" />}
                            onClick={() => setSelectedInvoice(inv)}
                          >
                            {isAr ? 'عرض' : 'View'}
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

      {/* Details Modal */}
      <AppModal
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={
          selectedInvoice
            ? isAr
              ? `تفاصيل فاتورة الشراء ${selectedInvoice.invoiceNumber}`
              : `Purchase ${selectedInvoice.invoiceNumber}`
            : ''
        }
        size="lg"
      >
        {selectedInvoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
              <div>
                <span className="text-slate-500">{isAr ? 'المورد:' : 'Supplier:'}</span>{' '}
                <strong className="text-slate-900 dark:text-white">
                  {selectedInvoice.partyName || 'مورد نقدي'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">{isAr ? 'التاريخ:' : 'Date:'}</span>{' '}
                <strong className="font-num">{selectedInvoice.date}</strong>
              </div>
              <div>
                <span className="text-slate-500">{isAr ? 'الحالة:' : 'Status:'}</span>{' '}
                <strong
                  className={
                    selectedInvoice.status === 'CANCELLED' ? 'text-red-600' : 'text-emerald-700'
                  }
                >
                  {selectedInvoice.status === 'CANCELLED'
                    ? isAr
                      ? 'ملغية'
                      : 'Cancelled'
                    : isAr
                    ? 'معتمدة'
                    : 'Active'}
                </strong>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800">
                    <th className="px-3 py-2 text-start">{isAr ? 'الصنف' : 'Item'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'الوحدة' : 'Unit'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'الكمية' : 'Qty'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'المرتجع' : 'Returned'}</th>
                    <th className="px-3 py-2 text-start">{isAr ? 'الإجمالي' : 'Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedInvoice.items.map((l, idx) => (
                    <tr key={`${l.itemId}_${idx}`}>
                      <td className="px-3 py-2 font-bold">{l.itemName}</td>
                      <td className="px-3 py-2">
                        {l.unit
                          ? isAr
                            ? SALE_UNIT_CONFIG[l.unit].labelAr
                            : SALE_UNIT_CONFIG[l.unit].labelEn
                          : 'حبة'}
                      </td>
                      <td className="px-3 py-2 font-num">{l.quantity}</td>
                      <td className="px-3 py-2 font-num text-amber-700">{l.returnedQty ?? 0}</td>
                      <td className="px-3 py-2 font-num font-bold">
                        <span dir="ltr">
                          {formatMinorAmount(l.lineTotalMinor, selectedInvoice.currency, lang)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex justify-between">
                <span>{isAr ? 'الإجمالي النهائي:' : 'Final Total:'}</span>
                <span dir="ltr" className="font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]">
                  {formatMinorAmount(selectedInvoice.totalMinor, selectedInvoice.currency, lang)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{isAr ? 'المدفوع / المتبقي:' : 'Paid / Remaining:'}</span>
                <span dir="ltr" className="font-num font-bold">
                  {formatMinorAmount(selectedInvoice.paidMinor, selectedInvoice.currency, lang)} /{' '}
                  {formatMinorAmount(selectedInvoice.remainingMinor, selectedInvoice.currency, lang)}
                </span>
              </div>
            </div>

            <AppButton fullWidth variant="outline" onClick={() => setSelectedInvoice(null)}>
              {isAr ? 'إغلاق' : 'Close'}
            </AppButton>
          </div>
        )}
      </AppModal>

      {/* Cancel Invoice Confirmation */}
      <AppModal
        open={Boolean(pendingCancel)}
        onClose={() => setPendingCancel(null)}
        title={isAr ? 'تأكيد إلغاء فاتورة الشراء' : 'Confirm Cancel Purchase'}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {isAr
              ? `هل أنت متأكد من إلغاء فاتورة الشراء ${pendingCancel?.invoiceNumber ?? ''}؟ سيتم خصم الكمية المشتراة من المخزون وتسجيل قيد عكسي مع بقاء الفاتورة في السجل بحالة "ملغية".`
              : `Cancel purchase invoice ${pendingCancel?.invoiceNumber ?? ''}?`}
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
