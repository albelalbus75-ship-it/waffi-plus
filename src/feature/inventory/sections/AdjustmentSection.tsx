import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, BookOpen, CheckCircle2, ClipboardEdit, ScanLine } from 'lucide-react';
import { Currency, Language } from '../../../domain/model/types';
import { AdjustmentReason } from '../../../domain/model/erpTypes';
import {
  formatDateDisplay,
  getTodayIsoDate,
  normalizeArabicDigits,
} from '../../../core/formatting/formatters';
import { AppButton, AppCard, EmptyState } from '../../../core/designsystem/components';
import { recordInventoryAdjustment, useErpData } from '../../../data/local/erpStore';
import { formatConvertedMinor } from '../../../core/erp/currencyUtils';
import { useLedger } from '../../../state/LedgerContext';
import { BarcodeScannerModal } from '../BarcodeScannerModal';

const REASON_META: Record<
  AdjustmentReason,
  { labelAr: string; labelEn: string; badge: string }
> = {
  DAMAGE: {
    labelAr: 'تلف',
    labelEn: 'Damage',
    badge: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
  },
  LOSS: {
    labelAr: 'ضياع',
    labelEn: 'Loss',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  ENTRY_ERROR: {
    labelAr: 'خطأ إدخال',
    labelEn: 'Entry Error',
    badge: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  },
};

export const AdjustmentSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, activeUser, showToast } = useLedger();
  const { items, adjustments, journalEntries, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [selectedItemId, setSelectedItemId] = useState<string>(items[0]?.id ?? '');
  const [actualQtyStr, setActualQtyStr] = useState<string>('');
  const [reason, setReason] = useState<AdjustmentReason>('ENTRY_ERROR');
  const [date, setDate] = useState<string>(getTodayIsoDate());
  const [notes, setNotes] = useState<string>('');
  const [scannerOpen, setScannerOpen] = useState(false);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? items[0],
    [items, selectedItemId]
  );

  const parsedActualQty = useMemo(() => {
    const clean = normalizeArabicDigits(actualQtyStr).trim();
    if (!clean || !/^\d+(\.\d{1,2})?$/.test(clean)) return null;
    const val = Number(clean);
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : null;
  }, [actualQtyStr]);

  const diffQty =
    selectedItem && parsedActualQty !== null
      ? Math.round((parsedActualQty - selectedItem.quantity) * 100) / 100
      : null;

  const diffValueMinor =
    selectedItem && diffQty !== null
      ? Math.round(diffQty * selectedItem.purchasePriceMinor)
      : null;

  const adjustmentJournalEntries = useMemo(
    () => journalEntries.filter((je) => je.source === 'ADJUSTMENT'),
    [journalEntries]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    if (parsedActualQty === null) {
      showToast(
        isAr ? 'أدخل الكمية الفعلية الصحيحة (0 أو أكبر)' : 'Enter valid actual quantity',
        'error'
      );
      return;
    }

    try {
      const adj = recordInventoryAdjustment({
        itemId: selectedItem.id,
        actualQty: parsedActualQty,
        reason,
        date,
        userName: activeUser?.name ?? 'مدير النظام',
        notes,
      });

      setActualQtyStr('');
      setNotes('');
      showToast(
        isAr
          ? `تمت التسوية وتحديث كمية "${adj.itemName}" إلى ${adj.actualQty} مع إنشاء القيد المحاسبي`
          : `Adjustment saved and inventory updated to ${adj.actualQty}`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل التسوية', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {items.length === 0 ? (
        <EmptyState
          icon={<ClipboardEdit className="w-6 h-6" />}
          title={isAr ? 'لا توجد أصناف للتسوية' : 'No items to adjust'}
          description={
            isAr
              ? 'أضف أصنافاً في قسم "الأصناف" أولاً لتتمكن من عمل تسوية مخزون.'
              : 'Add items first to perform stock adjustments.'
          }
        />
      ) : (
        <AppCard className="space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center shrink-0">
                <ClipboardEdit className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {isAr ? 'تسوية المخزون (تصحيح الفرق بين الواقع والبرنامج)' : 'Inventory Adjustment'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'يعدّل الكمية في المخزون تلقائياً ويسجل قيداً محاسبياً بالفرق مع السبب والتاريخ والمستخدم'
                    : 'Automatically adjusts inventory quantity and posts an accounting journal entry'}
                </p>
              </div>
            </div>

            <AppButton
              size="sm"
              variant="outline"
              icon={<ScanLine className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
              onClick={() => setScannerOpen(true)}
            >
              {isAr ? 'اختيار بالباركود' : 'Scan'}
            </AppButton>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'اختر الصنف *' : 'Select Item *'}
                </label>
                <select
                  value={selectedItem?.id ?? ''}
                  onChange={(e) => setSelectedItemId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({isAr ? `الكمية: ${it.quantity}` : `Qty: ${it.quantity}`})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'الكمية بالبرنامج' : 'System Qty'}
                </label>
                <div className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold font-num flex items-center justify-between">
                  <span>{selectedItem?.quantity ?? 0}</span>
                  <span className="text-xs text-slate-500">{selectedItem?.unit ?? 'حبة'}</span>
                </div>
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'الكمية الفعلية في المحل *' : 'Actual Counted Qty *'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={actualQtyStr}
                  onChange={(e) => setActualQtyStr(e.target.value)}
                  placeholder={isAr ? 'أدخل العدد الفعلي...' : 'Enter actual count...'}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
                />
              </div>
            </div>

            {diffQty !== null && selectedItem && diffValueMinor !== null && (
              <div
                className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                  diffQty < 0
                    ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                    : diffQty > 0
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-bold">
                  <ArrowLeftRight className="w-4 h-4" />
                  <span>
                    {diffQty < 0
                      ? isAr
                        ? `الفرق: نقص (${diffQty} ${selectedItem.unit})`
                        : `Shortage: ${diffQty}`
                      : diffQty > 0
                      ? isAr
                        ? `الفرق: زيادة (+${diffQty} ${selectedItem.unit})`
                        : `Surplus: +${diffQty}`
                      : isAr
                      ? 'الكمية مطابقة تماماً (فرق: 0)'
                      : 'Exact match (0)'}
                  </span>
                </div>
                <div dir="ltr" className="text-sm font-extrabold font-num">
                  {formatConvertedMinor(
                    diffValueMinor,
                    selectedItem.currency,
                    displayCurrency,
                    currencySettings,
                    lang,
                    { showSign: true }
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'سبب التسوية *' : 'Reason *'}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['DAMAGE', 'LOSS', 'ENTRY_ERROR'] as AdjustmentReason[]).map((r) => {
                    const active = reason === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setReason(r)}
                        className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                            : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {isAr ? REASON_META[r].labelAr : REASON_META[r].labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isAr ? 'تاريخ التسوية' : 'Date'}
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
                  {isAr ? `ملاحظة (المستخدم: ${activeUser?.name ?? 'مدير النظام'})` : 'Notes'}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isAr ? 'سبب تفصيلي إضافي (اختياري)...' : 'Optional note...'}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <AppButton type="submit" variant="primary" icon={<CheckCircle2 className="w-4 h-4" />}>
                {isAr ? 'اعتماد التسوية وإنشاء القيد المحاسبي' : 'Post Adjustment'}
              </AppButton>
            </div>
          </form>
        </AppCard>
      )}

      {/* Adjustment History */}
      <AppCard padding="none" className="overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isAr ? 'سجل تسويات المخزون' : 'Adjustments Log'}
          </h3>
          <span className="text-xs font-num text-slate-500">{adjustments.length}</span>
        </div>

        {adjustments.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'لم يتم تسجيل أي تسويات مخزون بعد.' : 'No adjustments recorded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الصنف' : 'Item'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'بالبرنامج ← الفعلي' : 'Sys → Actual'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'الفرق' : 'Diff'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'السبب' : 'Reason'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'قيمة الفرق' : 'Value'}</th>
                  <th className="px-4 py-2.5 text-start text-xs font-bold">{isAr ? 'المستخدم' : 'User'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {adjustments.map((adj) => {
                  const meta = REASON_META[adj.reason];
                  return (
                    <tr key={adj.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 text-xs font-num text-slate-600 dark:text-slate-300">
                        {formatDateDisplay(adj.date, lang)}
                      </td>
                      <td className="px-4 py-2.5 text-sm font-bold text-slate-900 dark:text-white">
                        {adj.itemName}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-num">
                        {adj.systemQty} ← <span className="font-bold">{adj.actualQty}</span>
                      </td>
                      <td
                        className={`px-4 py-2.5 text-xs font-bold font-num ${
                          adj.differenceQty < 0
                            ? 'text-red-600 dark:text-red-400'
                            : adj.differenceQty > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {adj.differenceQty > 0 ? `+${adj.differenceQty}` : adj.differenceQty}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${meta.badge}`}>
                          {isAr ? meta.labelAr : meta.labelEn}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-bold font-num">
                        <span dir="ltr">
                          {formatConvertedMinor(
                            adj.differenceValueMinor,
                            adj.currency,
                            displayCurrency,
                            currencySettings,
                            lang,
                            { showSign: true }
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                        {adj.userName}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AppCard>

      {/* Auto Journal Entries for Adjustments */}
      {adjustmentJournalEntries.length > 0 && (
        <AppCard className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#0B3D2E] dark:text-[#C9A227]">
            <BookOpen className="w-4 h-4" />
            <span>{isAr ? 'القيود المحاسبية التلقائية للتسويات' : 'Automatic Adjustment Journal Entries'}</span>
          </div>
          <div className="space-y-2">
            {adjustmentJournalEntries.slice(0, 6).map((je) => (
              <div
                key={je.id}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-num font-bold text-[#0B3D2E] dark:text-[#C9A227]">
                    {je.entryNumber}
                  </span>{' '}
                  · <span className="font-semibold text-slate-800 dark:text-slate-100">{je.description}</span>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {isAr ? `من ${je.debitAccount} → إلى ${je.creditAccount}` : `${je.debitAccount} → ${je.creditAccount}`}
                  </div>
                </div>
                <div dir="ltr" className="font-num font-extrabold text-slate-900 dark:text-white shrink-0">
                  {formatConvertedMinor(je.amountMinor, je.currency, displayCurrency, currencySettings, lang)}
                </div>
              </div>
            ))}
          </div>
        </AppCard>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        language={lang}
        onDetected={(code) => {
          const matched = items.find(
            (i) => i.barcode && i.barcode.toLowerCase() === code.toLowerCase()
          );
          if (matched) {
            setSelectedItemId(matched.id);
            showToast(isAr ? `تم اختيار: ${matched.name}` : `Selected: ${matched.name}`, 'success');
          } else {
            showToast(isAr ? `لا يوجد صنف بالباركود ${code}` : `No item for barcode ${code}`, 'error');
          }
        }}
      />
    </div>
  );
};
