import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Lock, Save, ShieldCheck } from 'lucide-react';
import { Currency, Language } from '../../../domain/model/types';
import { OpeningBalanceEntry } from '../../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  getTodayIsoDate,
  minorToInputString,
  normalizeArabicDigits,
  parseAmountToMinorUnits,
} from '../../../core/formatting/formatters';
import { AppButton, AppCard, AppModal, EmptyState } from '../../../core/designsystem/components';
import {
  lockOpeningBalances,
  saveOpeningBalancesDraft,
  useErpData,
} from '../../../data/local/erpStore';
import { convertMinorBySettings } from '../../../core/erp/currencyUtils';
import { useLedger } from '../../../state/LedgerContext';

interface EditableRow {
  itemId: string;
  itemName: string;
  quantityStr: string;
  unitCostStr: string;
  currency: Currency;
}

export const OpeningBalancesSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, activeUser, showToast } = useLedger();
  const { items, openingBalances, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [openingDate, setOpeningDate] = useState(
    openingBalances.openingDate || getTodayIsoDate()
  );
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [confirmLockOpen, setConfirmLockOpen] = useState(false);

  useEffect(() => {
    setOpeningDate(openingBalances.openingDate || getTodayIsoDate());
    const savedMap = new Map(openingBalances.entries.map((e) => [e.itemId, e]));

    if (openingBalances.locked && openingBalances.entries.length > 0) {
      setRows(
        openingBalances.entries.map((e) => ({
          itemId: e.itemId,
          itemName: e.itemName,
          quantityStr: String(e.quantity),
          unitCostStr: minorToInputString(e.unitCostMinor),
          currency: e.currency,
        }))
      );
      return;
    }

    setRows(
      items.map((item) => {
        const existing = savedMap.get(item.id);
        return {
          itemId: item.id,
          itemName: item.name,
          quantityStr: existing ? String(existing.quantity) : String(item.quantity),
          unitCostStr: existing
            ? minorToInputString(existing.unitCostMinor)
            : minorToInputString(item.purchasePriceMinor),
          currency: existing?.currency ?? item.currency,
        };
      })
    );
  }, [items, openingBalances]);

  const computedRows = useMemo(() => {
    return rows.map((row) => {
      const qtyNum = Number(normalizeArabicDigits(row.quantityStr).trim());
      const qty = Number.isFinite(qtyNum) && qtyNum >= 0 ? qtyNum : 0;
      const costMinor = parseAmountToMinorUnits(row.unitCostStr || '0', false) ?? 0;
      const totalMinor = Math.round(qty * costMinor);
      const totalDisplayMinor = convertMinorBySettings(
        totalMinor,
        row.currency,
        displayCurrency,
        currencySettings
      );
      return {
        ...row,
        qty,
        costMinor,
        totalMinor,
        totalDisplayMinor,
      };
    });
  }, [rows, displayCurrency, currencySettings]);

  const grandTotalDisplayMinor = useMemo(
    () => computedRows.reduce((sum, r) => sum + r.totalDisplayMinor, 0),
    [computedRows]
  );

  const buildEntriesPayload = (): OpeningBalanceEntry[] =>
    computedRows.map((r) => ({
      itemId: r.itemId,
      itemName: r.itemName,
      quantity: Math.round(r.qty * 100) / 100,
      unitCostMinor: r.costMinor,
      totalValueMinor: r.totalMinor,
      currency: r.currency,
    }));

  const handleSaveDraft = () => {
    try {
      saveOpeningBalancesDraft({
        openingDate,
        entries: buildEntriesPayload(),
      });
      showToast(
        isAr ? 'تم حفظ مسودة الأرصدة الافتتاحية' : 'Opening balances draft saved',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الحفظ', 'error');
    }
  };

  const handleConfirmLock = () => {
    try {
      lockOpeningBalances({
        openingDate,
        entries: buildEntriesPayload(),
        userName: activeUser?.name ?? 'مدير النظام',
      });
      setConfirmLockOpen(false);
      showToast(
        isAr
          ? 'تم تثبيت الأرصدة الافتتاحية وإقفالها وتسجيل قيد بداية المدة'
          : 'Opening balances locked and posted',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر التثبيت', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <AppCard className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                openingBalances.locked
                  ? 'bg-emerald-700 text-white'
                  : 'bg-[#0B3D2E] text-[#C9A227]'
              }`}
            >
              {openingBalances.locked ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {isAr ? 'الأرصدة الافتتاحية للمخزون' : 'Inventory Opening Balances'}
                </h2>
                {openingBalances.locked && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isAr ? 'مثبت ومقفل' : 'Locked'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'تُستخدم عند افتتاح المحل لإدخال الكمية الحالية وسعر الشراء وقتها؛ لا تُحسب كمشتريات بل كرصيد بداية للمحاسبة والجرد السنوي.'
                  : 'Used at store inception. Counted as opening stock balance, never as purchases.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5">
              <Calendar className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                {isAr ? 'تاريخ البداية:' : 'Start Date:'}
              </span>
              <input
                type="date"
                value={openingDate}
                disabled={openingBalances.locked}
                onChange={(e) => setOpeningDate(e.target.value)}
                className="text-xs font-bold font-num bg-transparent text-slate-900 dark:text-white focus:outline-none disabled:opacity-70"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-[#0B3D2E] text-white border border-[#C9A227]/60">
            <div className="text-xs text-[#E2C15A] font-semibold">
              {isAr ? 'إجمالي قيمة بضاعة أول المدة' : 'Total Opening Stock Value'}
            </div>
            <div dir="ltr" className="text-xl font-extrabold font-num mt-1 w-fit">
              {formatMinorAmount(grandTotalDisplayMinor, displayCurrency, lang)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'عدد الأصناف في الرصيد' : 'Items in Opening Balance'}
            </div>
            <div className="text-xl font-bold font-num text-slate-900 dark:text-white mt-1">
              {computedRows.length}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'حالة القفل المحاسبي' : 'Accounting Lock Status'}
            </div>
            <div className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1.5">
              {openingBalances.locked
                ? isAr
                  ? `تم التثبيت بتاريخ ${formatDateDisplay(openingBalances.openingDate, lang)}`
                  : `Locked (${openingBalances.openingDate})`
                : isAr
                ? 'مفتوح للتعديل (غير مثبت بعد)'
                : 'Draft (Editable)'}
            </div>
          </div>
        </div>

        {!openingBalances.locked && rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <AppButton
              variant="outline"
              icon={<Save className="w-4 h-4" />}
              onClick={handleSaveDraft}
            >
              {isAr ? 'حفظ مسودة' : 'Save Draft'}
            </AppButton>
            <AppButton
              variant="primary"
              icon={<Lock className="w-4 h-4 text-[#C9A227]" />}
              onClick={() => setConfirmLockOpen(true)}
            >
              {isAr ? 'تثبيت الأرصدة' : 'Lock Opening Balances'}
            </AppButton>
          </div>
        )}
      </AppCard>

      {rows.length === 0 ? (
        <EmptyState
          icon={<Lock className="w-6 h-6" />}
          title={isAr ? 'لا توجد أصناف لإدخال أرصدة افتتاحية' : 'No items yet'}
          description={
            isAr
              ? 'أضف الأصناف في قسم "الأصناف" أولاً ثم عد هنا لتحديد الكمية الافتتاحية وسعر الشراء وقتها وتثبيتها.'
              : 'Add items first, then enter opening quantities and purchase cost here.'
          }
        />
      ) : (
        <AppCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[660px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'الصنف' : 'Item'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'الكمية الافتتاحية' : 'Opening Qty'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'سعر الشراء وقتها' : 'Unit Cost'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'إجمالي القيمة' : 'Total Value'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {computedRows.map((row, idx) => (
                  <tr key={row.itemId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 text-sm font-bold text-slate-900 dark:text-white">
                      {row.itemName}
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={openingBalances.locked}
                        value={row.quantityStr}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, quantityStr: val } : r))
                          );
                        }}
                        className="w-28 min-h-[38px] px-3 py-1 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl disabled:bg-slate-100 dark:disabled:bg-slate-800/60"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={openingBalances.locked}
                          value={row.unitCostStr}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, unitCostStr: val } : r))
                            );
                          }}
                          className="w-32 min-h-[38px] px-3 py-1 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl disabled:bg-slate-100 dark:disabled:bg-slate-800/60"
                        />
                        <span className="text-xs font-bold text-slate-500">{row.currency}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-num text-sm font-bold text-[#0B3D2E] dark:text-[#E2C15A]">
                      <span dir="ltr">
                        {formatMinorAmount(row.totalDisplayMinor, displayCurrency, lang)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AppCard>
      )}

      {/* Lock Confirmation Modal */}
      <AppModal
        open={confirmLockOpen}
        onClose={() => setConfirmLockOpen(false)}
        title={isAr ? 'تأكيد تثبيت الأرصدة الافتتاحية' : 'Confirm Lock Opening Balances'}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {isAr
              ? `بعد التثبيت ستُقفل الأرصدة الافتتاحية بتاريخ ${openingDate} ولن تُحتسب كمشتريات، وسيتم اعتمادها كرصيد بداية للمحاسبة وتحديث كميات المخزون بقيمة إجمالية ${formatMinorAmount(grandTotalDisplayMinor, displayCurrency, lang)}. هل أنت متأكد؟`
              : 'Once locked, opening balances cannot be edited and will be posted as opening inventory value.'}
          </p>
          <div className="flex items-center gap-2.5">
            <AppButton fullWidth variant="primary" onClick={handleConfirmLock}>
              {isAr ? 'نعم، تثبيت وإقفال' : 'Yes, Lock Now'}
            </AppButton>
            <AppButton fullWidth variant="outline" onClick={() => setConfirmLockOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </div>
      </AppModal>
    </div>
  );
};
