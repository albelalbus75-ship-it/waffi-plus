import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  MinusCircle,
  PlusCircle,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  getTodayIsoDate,
  parseAmountToMinorUnits,
} from '../../core/formatting/formatters';
import { AppButton, AppCard, AppModal } from '../../core/designsystem/components';
import {
  recordCashExpenseOrIncome,
  useErpData,
} from '../../data/local/erpStore';
import { buildCashBoxLedger } from '../../core/erp/accountingUtils';
import { useLedger } from '../../state/LedgerContext';

export const CashBoxSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, activeUser, showToast } = useLedger();
  const erp = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const cashLedger = useMemo(
    () => buildCashBoxLedger(erp, displayCurrency),
    [erp, displayCurrency]
  );

  const [modalMode, setModalMode] = useState<'EXPENSE' | 'OTHER_INCOME' | null>(null);
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [amountStr, setAmountStr] = useState('');
  const [date, setDate] = useState(getTodayIsoDate());
  const [notes, setNotes] = useState('');

  const openModal = (mode: 'EXPENSE' | 'OTHER_INCOME') => {
    setModalMode(mode);
    setCategory(
      mode === 'EXPENSE' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0]
    );
    setAmountStr('');
    setDate(getTodayIsoDate());
    setNotes('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalMode) return;
    const amountMinor = parseAmountToMinorUnits(amountStr, true);
    if (!amountMinor || amountMinor <= 0) {
      showToast(isAr ? 'أدخل مبلغاً صحيحاً أكبر من صفر' : 'Enter valid amount', 'error');
      return;
    }

    try {
      recordCashExpenseOrIncome({
        source: modalMode,
        category,
        amountMinor,
        currency: displayCurrency,
        date,
        userName: activeUser?.name ?? 'مدير النظام',
        notes,
      });
      setModalMode(null);
      showToast(
        modalMode === 'EXPENSE'
          ? isAr
            ? 'تم تسجيل المصروف وخصمه من الصندوق وإنشاء القيد المحاسبي'
            : 'Expense recorded'
          : isAr
          ? 'تم تسجيل الإيراد وإضافته للصندوق وإنشاء القيد المحاسبي'
          : 'Revenue recorded',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الحفظ', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Cash Box Summary + Actions */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-stretch">
        <AppCard className="md:col-span-4 bg-gradient-to-br from-[#0B3D2E] to-[#0F523E] text-white border-[#C9A227]/70 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#E2C15A]">
              {isAr ? 'رصيد الصندوق الحالي (الكاش)' : 'Current Cash Balance'}
            </span>
            <Wallet className="w-5 h-5 text-[#C9A227]" />
          </div>
          <div dir="ltr" className="text-2xl font-extrabold font-num mt-2 w-fit">
            {formatMinorAmount(cashLedger.currentBalanceMinor, displayCurrency, lang)}
          </div>
        </AppCard>

        <AppCard className="md:col-span-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي الداخل للصندوق' : 'Total Cash In'}
            </span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div
            dir="ltr"
            className="text-xl font-extrabold font-num text-emerald-700 dark:text-emerald-400 mt-2 w-fit"
          >
            +{formatMinorAmount(cashLedger.totalInMinor, displayCurrency, lang)}
          </div>
        </AppCard>

        <AppCard className="md:col-span-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي الخارج والمصاريف' : 'Total Cash Out'}
            </span>
            <ArrowUpRight className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <div
            dir="ltr"
            className="text-xl font-extrabold font-num text-red-600 dark:text-red-400 mt-2 w-fit"
          >
            -{formatMinorAmount(cashLedger.totalOutMinor, displayCurrency, lang)}
          </div>
        </AppCard>
      </div>

      {/* Add Expense / Add Revenue Buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        <AppButton
          variant="danger"
          icon={<MinusCircle className="w-4 h-4" />}
          onClick={() => openModal('EXPENSE')}
        >
          {isAr ? 'إضافة مصروف' : 'Add Expense'}
        </AppButton>
        <AppButton
          variant="primary"
          icon={<PlusCircle className="w-4 h-4 text-[#C9A227]" />}
          onClick={() => openModal('OTHER_INCOME')}
        >
          {isAr ? 'إضافة إيراد (غير المبيعات)' : 'Add Other Revenue'}
        </AppButton>
      </div>

      {/* Cash Movements Table */}
      <AppCard padding="none" className="overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>{isAr ? 'سجل حركة الصندوق (الداخل والخارج)' : 'Cash Box Movement Log'}</span>
          </div>
          <span className="text-xs font-num text-slate-500">{cashLedger.rows.length}</span>
        </div>

        {cashLedger.rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {isAr
              ? 'لا توجد حركات نقدية في الصندوق بعد.'
              : 'No cash movements recorded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الحركة' : 'Type'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'التصنيف / البيان' : 'Description'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المبلغ' : 'Amount'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الرصيد بعد الحركة' : 'Running Balance'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cashLedger.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 text-xs font-num text-slate-600 dark:text-slate-300">
                      {formatDateDisplay(row.date, lang)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                          row.direction === 'IN'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        }`}
                      >
                        {row.direction === 'IN' ? (
                          <ArrowDownLeft className="w-3 h-3" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3" />
                        )}
                        {row.typeLabelAr}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-slate-900 dark:text-white">
                      {row.description}
                    </td>
                    <td
                      className={`px-4 py-3 text-xs font-extrabold font-num ${
                        row.direction === 'IN'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      <span dir="ltr">
                        {row.direction === 'IN' ? '+' : '-'}
                        {formatMinorAmount(row.amountMinor, displayCurrency, lang)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-bold font-num text-[#0B3D2E] dark:text-[#E2C15A]">
                      <span dir="ltr">
                        {formatMinorAmount(row.runningBalanceMinor, displayCurrency, lang)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AppCard>

      {/* Add Expense / Revenue Modal */}
      <AppModal
        open={modalMode !== null}
        onClose={() => setModalMode(null)}
        title={
          modalMode === 'EXPENSE'
            ? isAr
              ? 'إضافة مصروف جديد'
              : 'Add Expense'
            : isAr
            ? 'إضافة إيراد جديد (غير المبيعات)'
            : 'Add Other Revenue'
        }
        size="md"
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'التصنيف *' : 'Category *'}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            >
              {(modalMode === 'EXPENSE' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map(
                (cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? `المبلغ (${displayCurrency}) *` : `Amount (${displayCurrency}) *`}
              </label>
              <input
                type="text"
                autoFocus
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
                className="w-full min-h-[42px] px-3.5 py-2 text-sm font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'التاريخ' : 'Date'}
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'البيان / ملاحظة (اختياري)' : 'Description (Optional)'}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                modalMode === 'EXPENSE'
                  ? isAr
                    ? 'مثال: إيجار المحل لشهر ديسمبر'
                    : 'e.g. Store rent'
                  : isAr
                  ? 'مثال: إيراد صيانة فورية'
                  : 'e.g. Repair service'
              }
              className="w-full min-h-[40px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>

          <div className="flex items-center gap-2 pt-2">
            <AppButton
              type="submit"
              fullWidth
              variant={modalMode === 'EXPENSE' ? 'danger' : 'primary'}
            >
              {modalMode === 'EXPENSE'
                ? isAr
                  ? 'حفظ المصروف وخصم الصندوق'
                  : 'Save Expense'
                : isAr
                ? 'حفظ الإيراد وإضافة للصندوق'
                : 'Save Revenue'}
            </AppButton>
            <AppButton
              type="button"
              fullWidth
              variant="outline"
              onClick={() => setModalMode(null)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>
    </div>
  );
};
