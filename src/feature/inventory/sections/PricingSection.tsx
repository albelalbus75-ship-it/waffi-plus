import React, { useMemo, useState } from 'react';
import { Percent, Save, Tag, TrendingUp } from 'lucide-react';
import { Currency, Language } from '../../../domain/model/types';
import { InventoryItem } from '../../../domain/model/erpTypes';
import {
  formatMinorAmount,
  minorToInputString,
  normalizeArabicDigits,
  parseAmountToMinorUnits,
} from '../../../core/formatting/formatters';
import { AppButton, AppCard, AppModal, EmptyState, SearchBar } from '../../../core/designsystem/components';
import {
  bulkUpdateCategoryPrices,
  PriceTierTarget,
  saveInventoryItem,
  useErpData,
} from '../../../data/local/erpStore';
import { formatConvertedMinor, getItemPricingMinor } from '../../../core/erp/currencyUtils';
import { useLedger } from '../../../state/LedgerContext';

export const PricingSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, showToast } = useLedger();
  const { items, categories, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string>('ALL');

  // Bulk price update state
  const [bulkCategoryId, setBulkCategoryId] = useState<string>('ALL');
  const [bulkPercent, setBulkPercent] = useState<string>('10');
  const [bulkTargets, setBulkTargets] = useState<PriceTierTarget[]>([
    'wholesale',
    'retail',
    'special',
  ]);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);

  // Single item edit modal
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [pPurchase, setPPurchase] = useState('');
  const [pWholesale, setPWholesale] = useState('');
  const [pRetail, setPRetail] = useState('');
  const [pSpecial, setPSpecial] = useState('');

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const filteredItems = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return items.filter((item) => {
      if (catFilter !== 'ALL' && item.categoryId !== catFilter) return false;
      if (q) {
        const nameMatch = item.name.toLowerCase().includes(q);
        const barcodeMatch = item.barcode?.toLowerCase().includes(q) ?? false;
        if (!nameMatch && !barcodeMatch) return false;
      }
      return true;
    });
  }, [items, catFilter, query]);

  const affectedItemsCount = useMemo(
    () =>
      items.filter(
        (i) => bulkCategoryId === 'ALL' || i.categoryId === bulkCategoryId
      ).length,
    [items, bulkCategoryId]
  );

  const toggleTarget = (target: PriceTierTarget) => {
    setBulkTargets((prev) =>
      prev.includes(target) ? prev.filter((t) => t !== target) : [...prev, target]
    );
  };

  const parsedBulkPercent = useMemo(() => {
    const val = Number(normalizeArabicDigits(bulkPercent).trim());
    return Number.isFinite(val) ? val : NaN;
  }, [bulkPercent]);

  const handleBulkRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedBulkPercent) || parsedBulkPercent === 0) {
      showToast(isAr ? 'أدخل نسبة مئوية صحيحة غير صفرية' : 'Enter non-zero percentage', 'error');
      return;
    }
    if (bulkTargets.length === 0) {
      showToast(isAr ? 'اختر فئة سعر واحدة على الأقل' : 'Select at least one price tier', 'error');
      return;
    }
    if (affectedItemsCount === 0) {
      showToast(isAr ? 'لا توجد أصناف ضمن هذا التصنيف' : 'No items in selected category', 'info');
      return;
    }
    setConfirmBulkOpen(true);
  };

  const handleBulkConfirm = () => {
    try {
      const count = bulkUpdateCategoryPrices({
        categoryId: bulkCategoryId,
        percentDelta: parsedBulkPercent,
        targets: bulkTargets,
      });
      setConfirmBulkOpen(false);
      showToast(
        isAr
          ? `تم تحديث أسعار ${count} صنف بنسبة ${parsedBulkPercent > 0 ? `+${parsedBulkPercent}` : parsedBulkPercent}%`
          : `Updated ${count} item(s) by ${parsedBulkPercent}%`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تعديل الأسعار', 'error');
    }
  };

  const openPriceEdit = (item: InventoryItem) => {
    const p = getItemPricingMinor(item);
    setEditingItem(item);
    setPPurchase(minorToInputString(p.purchaseMinor));
    setPWholesale(minorToInputString(p.wholesaleMinor));
    setPRetail(minorToInputString(p.retailMinor));
    setPSpecial(minorToInputString(p.specialMinor));
  };

  const handleSaveItemPrices = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const purchase = parseAmountToMinorUnits(pPurchase, false);
    const wholesale = parseAmountToMinorUnits(pWholesale, false);
    const retail = parseAmountToMinorUnits(pRetail, false);
    const special = parseAmountToMinorUnits(pSpecial, false);

    if (purchase === null || wholesale === null || retail === null || special === null) {
      showToast(isAr ? 'تأكد من إدخال قيم صالحة للأسعار الأربعة' : 'Enter valid prices', 'error');
      return;
    }

    saveInventoryItem({
      ...editingItem,
      purchasePriceMinor: purchase,
      wholesalePriceMinor: wholesale,
      salePriceMinor: retail,
      specialPriceMinor: special,
    });
    setEditingItem(null);
    showToast(isAr ? 'تم حفظ أسعار الصنف الأربعة' : '4-tier prices updated', 'success');
  };

  const tierOptions: Array<{ key: PriceTierTarget; labelAr: string; labelEn: string }> = [
    { key: 'purchase', labelAr: 'سعر الشراء', labelEn: 'Purchase' },
    { key: 'wholesale', labelAr: 'سعر الجملة', labelEn: 'Wholesale' },
    { key: 'retail', labelAr: 'سعر التجزئة', labelEn: 'Retail' },
    { key: 'special', labelAr: 'السعر الخاص (للمميزين)', labelEn: 'Special' },
  ];

  return (
    <div className="space-y-5">
      {/* Bulk Category Pricing Card */}
      <AppCard className="border-[#C9A227]/60 bg-gradient-to-br from-emerald-50/40 to-amber-50/25 dark:from-emerald-950/20 dark:to-slate-900 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center shrink-0">
            <Percent className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {isAr ? 'تعديل أسعار جماعي (%)' : 'Bulk Category Price Adjustment (%)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'ارفع أو اخفض أسعار تصنيف كامل بنسبة واحدة (مثلاً: ارفع أسعار الشواحن 10%)'
                : 'Raise or lower all prices of a whole category by a percentage'}
            </p>
          </div>
        </div>

        <form onSubmit={handleBulkRequest} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'التصنيف المستهدف' : 'Target Category'}
              </label>
              <select
                value={bulkCategoryId}
                onChange={(e) => setBulkCategoryId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              >
                <option value="ALL">{isAr ? 'كل الأصناف' : 'All Items'}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'النسبة % (موجب للرفع، سالب للخصم)' : 'Percentage %'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={bulkPercent}
                onChange={(e) => setBulkPercent(e.target.value)}
                placeholder="10"
                className="w-full min-h-[42px] px-3.5 py-2 text-sm font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              />
            </div>

            <div className="flex items-end">
              <AppButton type="submit" fullWidth variant="primary" icon={<TrendingUp className="w-4 h-4" />}>
                {isAr
                  ? `تطبيق على (${affectedItemsCount}) صنف`
                  : `Apply to ${affectedItemsCount} item(s)`}
              </AppButton>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {isAr ? 'الأسعار المشمولة:' : 'Included tiers:'}
            </span>
            {tierOptions.map((opt) => {
              const checked = bulkTargets.includes(opt.key);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => toggleTarget(opt.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                      : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {isAr ? opt.labelAr : opt.labelEn}
                </button>
              );
            })}
          </div>
        </form>
      </AppCard>

      {/* Filter & 4-Price Matrix Table */}
      <AppCard padding="sm" className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <SearchBar
          className="md:col-span-7"
          value={query}
          onChange={setQuery}
          placeholder={isAr ? 'ابحث باسم الصنف أو الباركود...' : 'Search item...'}
        />
        <div className="md:col-span-5">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
          >
            <option value="ALL">{isAr ? 'جميع التصنيفات' : 'All Categories'}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </AppCard>

      {filteredItems.length === 0 ? (
        <EmptyState
          icon={<Tag className="w-6 h-6" />}
          title={isAr ? 'لا توجد أصناف لعرض التسعيرة' : 'No items to price'}
          description={isAr ? 'أضف أصنافاً من قسم الأصناف أولاً.' : 'Add items first.'}
        />
      ) : (
        <AppCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الصنف' : 'Item'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? '1. سعر الشراء' : '1. Purchase'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? '2. بيع جملة' : '2. Wholesale'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? '3. بيع تجزئة' : '3. Retail'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? '4. بيع خاص (مميز)' : '4. Special'}</th>
                  <th className="px-4 py-3 text-center text-xs font-bold">{isAr ? 'تعديل' : 'Edit'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredItems.map((item) => {
                  const p = getItemPricingMinor(item);
                  const cat = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {item.name}
                        </div>
                        {cat && (
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {cat.name}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-num text-sm text-slate-700 dark:text-slate-300">
                        <span dir="ltr">
                          {formatConvertedMinor(p.purchaseMinor, item.currency, displayCurrency, currencySettings, lang)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-num text-sm font-semibold text-blue-700 dark:text-blue-400">
                        <span dir="ltr">
                          {formatConvertedMinor(p.wholesaleMinor, item.currency, displayCurrency, currencySettings, lang)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-num text-sm font-bold text-[#0B3D2E] dark:text-[#E2C15A]">
                        <span dir="ltr">
                          {formatConvertedMinor(p.retailMinor, item.currency, displayCurrency, currencySettings, lang)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-num text-sm font-semibold text-amber-700 dark:text-amber-400">
                        <span dir="ltr">
                          {formatConvertedMinor(p.specialMinor, item.currency, displayCurrency, currencySettings, lang)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <AppButton size="sm" variant="outline" onClick={() => openPriceEdit(item)}>
                          {isAr ? 'تعديل الأسعار' : 'Edit Prices'}
                        </AppButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AppCard>
      )}

      {/* Single Item 4-Prices Edit Modal */}
      <AppModal
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title={isAr ? `تسعيرة: ${editingItem?.name ?? ''}` : `Pricing: ${editingItem?.name ?? ''}`}
        subtitle={
          editingItem
            ? isAr
              ? `عملة الصنف: ${editingItem.currency}`
              : `Item currency: ${editingItem.currency}`
            : undefined
        }
        size="md"
      >
        <form onSubmit={handleSaveItemPrices} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'سعر الشراء' : 'Purchase Price'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={pPurchase}
                onChange={(e) => setPPurchase(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'سعر البيع جملة' : 'Wholesale Price'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={pWholesale}
                onChange={(e) => setPWholesale(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'سعر البيع تجزئة' : 'Retail Price'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={pRetail}
                onChange={(e) => setPRetail(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'سعر البيع الخاص' : 'Special Price'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={pSpecial}
                onChange={(e) => setPSpecial(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-2">
            <AppButton type="submit" fullWidth variant="primary" icon={<Save className="w-4 h-4" />}>
              {isAr ? 'حفظ الأسعار' : 'Save Prices'}
            </AppButton>
            <AppButton type="button" fullWidth variant="outline" onClick={() => setEditingItem(null)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Bulk Confirmation Modal */}
      <AppModal
        open={confirmBulkOpen}
        onClose={() => setConfirmBulkOpen(false)}
        title={isAr ? 'تأكيد تعديل الأسعار الجماعي' : 'Confirm Bulk Price Update'}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {isAr
              ? `سيتم تعديل (${bulkTargets.map((t) => tierOptions.find((o) => o.key === t)?.labelAr).join('، ')}) لعدد ${affectedItemsCount} صنف في "${bulkCategoryId === 'ALL' ? 'كل الأصناف' : categoryMap.get(bulkCategoryId)?.name ?? ''}" بنسبة ${parsedBulkPercent > 0 ? `+${parsedBulkPercent}` : parsedBulkPercent}%. هل تريد المتابعة؟`
              : `Update ${affectedItemsCount} item(s) by ${parsedBulkPercent}%?`}
          </p>
          <div className="flex items-center gap-2.5">
            <AppButton fullWidth variant="primary" onClick={handleBulkConfirm}>
              {isAr ? 'تأكيد التطبيق' : 'Confirm'}
            </AppButton>
            <AppButton fullWidth variant="outline" onClick={() => setConfirmBulkOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </div>
      </AppModal>
    </div>
  );
};
