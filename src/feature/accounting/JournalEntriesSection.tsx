import React, { useMemo, useState } from 'react';
import { BookOpen, Lock } from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { JournalSource } from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';
import { AppCard, FilterChipRow, SearchBar } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';

type SourceGroupFilter =
  | 'ALL'
  | 'SALES'
  | 'PURCHASES'
  | 'PAYMENTS'
  | 'CASHBOX'
  | 'INVENTORY';

const SALES_SOURCES = new Set<JournalSource>([
  'SALE_CASH',
  'SALE_CREDIT',
  'SALE_CANCEL',
  'SALE_RETURN',
]);
const PURCHASE_SOURCES = new Set<JournalSource>([
  'PURCHASE_CASH',
  'PURCHASE_CREDIT',
  'PURCHASE_CANCEL',
  'PURCHASE_RETURN',
]);
const PAYMENT_SOURCES = new Set<JournalSource>([
  'CUSTOMER_PAYMENT',
  'SUPPLIER_PAYMENT',
]);
const CASHBOX_SOURCES = new Set<JournalSource>(['EXPENSE', 'OTHER_INCOME']);

export const JournalEntriesSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot } = useLedger();
  const { journalEntries, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<SourceGroupFilter>('ALL');

  const filtered = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return journalEntries.filter((je) => {
      if (groupFilter === 'SALES' && !SALES_SOURCES.has(je.source)) return false;
      if (groupFilter === 'PURCHASES' && !PURCHASE_SOURCES.has(je.source)) return false;
      if (groupFilter === 'PAYMENTS' && !PAYMENT_SOURCES.has(je.source)) return false;
      if (groupFilter === 'CASHBOX' && !CASHBOX_SOURCES.has(je.source)) return false;
      if (
        groupFilter === 'INVENTORY' &&
        (SALES_SOURCES.has(je.source) ||
          PURCHASE_SOURCES.has(je.source) ||
          PAYMENT_SOURCES.has(je.source) ||
          CASHBOX_SOURCES.has(je.source))
      ) {
        return false;
      }

      if (q) {
        const matchNum = je.entryNumber.toLowerCase().includes(q);
        const matchDesc = je.description.toLowerCase().includes(q);
        const matchDeb = je.debitAccount.toLowerCase().includes(q);
        const matchCred = je.creditAccount.toLowerCase().includes(q);
        if (!matchNum && !matchDesc && !matchDeb && !matchCred) return false;
      }
      return true;
    });
  }, [journalEntries, groupFilter, query]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-[#0B3D2E] dark:text-emerald-200">
        <Lock className="w-4 h-4 text-[#C9A227] shrink-0" />
        <span>
          {isAr
            ? 'القيود المحاسبية تُنشأ تلقائياً لكل عملية (بيع، شراء، مرتجع، تسوية، مصروف، سداد) وهي محمية للعرض والمراجعة فقط ولا يمكن حذفها أبداً.'
            : 'Journal entries are auto-generated and strictly read-only for audit integrity.'}
        </span>
      </div>

      <AppCard padding="sm" className="space-y-3">
        <SearchBar
          value={query}
          onChange={setQuery}
          placeholder={
            isAr
              ? 'ابحث برقم القيد أو البيان أو الحساب (مدين / دائن)...'
              : 'Search by entry #, description, or account...'
          }
        />

        <FilterChipRow
          selected={groupFilter}
          onSelect={setGroupFilter}
          options={[
            { value: 'ALL', label: isAr ? 'الكل' : 'All', count: journalEntries.length },
            { value: 'SALES', label: isAr ? 'المبيعات والمرتجع' : 'Sales' },
            { value: 'PURCHASES', label: isAr ? 'المشتريات' : 'Purchases' },
            { value: 'PAYMENTS', label: isAr ? 'السداد والقبض' : 'Payments' },
            { value: 'CASHBOX', label: isAr ? 'المصاريف والإيرادات' : 'Expenses/Rev' },
            { value: 'INVENTORY', label: isAr ? 'المخزون والجرد' : 'Inventory' },
          ]}
        />
      </AppCard>

      <AppCard padding="none" className="overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <BookOpen className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>{isAr ? 'دفتر اليومية — القيود المحاسبية' : 'Accounting Journal'}</span>
          </div>
          <span className="text-xs font-num text-slate-500">{filtered.length}</span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {isAr ? 'لا توجد قيود محاسبية مطابقة.' : 'No matching journal entries.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'رقم القيد' : 'Entry #'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'البيان' : 'Description'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'مدين' : 'Debit'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'دائن' : 'Credit'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المبلغ' : 'Amount'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((je) => {
                  const amt = convertMinorBySettings(
                    je.amountMinor,
                    je.currency,
                    displayCurrency,
                    currencySettings
                  );
                  return (
                    <tr key={je.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 text-xs font-extrabold font-num text-[#0B3D2E] dark:text-[#C9A227]">
                        {je.entryNumber}
                      </td>
                      <td className="px-4 py-3 text-xs font-num text-slate-600 dark:text-slate-300">
                        {formatDateDisplay(je.date, lang)}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-slate-900 dark:text-white max-w-[260px]">
                        {je.description}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        {je.debitAccount}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-amber-800 dark:text-amber-300">
                        {je.creditAccount}
                      </td>
                      <td className="px-4 py-3 text-xs font-extrabold font-num text-slate-900 dark:text-white">
                        <span dir="ltr">{formatMinorAmount(amt, displayCurrency, lang)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AppCard>
    </div>
  );
};
