import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Barcode,
  Boxes,
  Camera,
  Edit3,
  History,
  ImagePlus,
  Package,
  Plus,
  RotateCcw,
  ScanLine,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { Currency, Language } from '../../../domain/model/types';
import {
  DEFAULT_UNITS,
  InventoryItem,
  LOW_STOCK_THRESHOLD,
} from '../../../domain/model/erpTypes';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatMinorAmount,
  minorToInputString,
  normalizeArabicDigits,
  parseAmountToMinorUnits,
} from '../../../core/formatting/formatters';
import {
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
  FilterChipRow,
  SearchBar,
} from '../../../core/designsystem/components';
import {
  deleteInventoryItem,
  getItemMovements,
  saveInventoryItem,
  toggleItemArchived,
  useErpData,
} from '../../../data/local/erpStore';
import {
  convertMinorBySettings,
  formatConvertedMinor,
  getItemPricingMinor,
} from '../../../core/erp/currencyUtils';
import { useLedger } from '../../../state/LedgerContext';
import { useUsbBarcodeScanner } from '../../../core/erp/useUsbBarcodeScanner';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import { CategoryIcon } from '../CategoryIcon';

type StockFilter = 'ALL' | 'LOW_STOCK' | 'IN_STOCK';

interface ItemFormState {
  name: string;
  barcode: string;
  categoryId: string;
  unit: string;
  imageDataUrl: string;
  quantity: string;
  purchasePrice: string;
  wholesalePrice: string;
  salePrice: string;
  specialPrice: string;
  currency: Currency;
  notes: string;
}

interface ItemFormErrors {
  name?: string;
  quantity?: string;
  purchasePrice?: string;
  salePrice?: string;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة'));
      img.onload = () => {
        const maxSide = 240;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const ItemsSection: React.FC<{
  displayCurrency: Currency;
  selectedCategoryFilter?: string;
  onCategoryFilterChange?: (catId: string) => void;
}> = ({
  displayCurrency,
  selectedCategoryFilter,
  onCategoryFilterChange,
}) => {
  const { snapshot, showToast } = useLedger();
  const erpSnapshot = useErpData();
  const { items, categories, currencySettings } = erpSnapshot;
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [query, setQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    selectedCategoryFilter ?? 'ALL'
  );
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');

  useEffect(() => {
    if (selectedCategoryFilter !== undefined) {
      setSelectedCategoryId(selectedCategoryFilter);
    }
  }, [selectedCategoryFilter]);

  const handleCategoryChange = (catId: string) => {
    setSelectedCategoryId(catId);
    onCategoryFilterChange?.(catId);
  };

  const [scannerTarget, setScannerTarget] = useState<'search' | 'form' | null>(null);
  const [movementsItem, setMovementsItem] = useState<InventoryItem | null>(null);

  useUsbBarcodeScanner(scannerTarget === null && !movementsItem, (code) => {
    setQuery(code);
    showToast(isAr ? `تم مسح الباركود: ${code}` : `Scanned: ${code}`, 'info');
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState<ItemFormState>({
    name: '',
    barcode: '',
    categoryId: '',
    unit: 'حبة',
    imageDataUrl: '',
    quantity: '0',
    purchasePrice: '',
    wholesalePrice: '',
    salePrice: '',
    specialPrice: '',
    currency: currencySettings.primaryCurrency,
    notes: '',
  });
  const [formErrors, setFormErrors] = useState<ItemFormErrors>({});
  const [pendingDeleteItem, setPendingDeleteItem] = useState<InventoryItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const lowStockItems = useMemo(
    () => items.filter((item) => item.quantity < LOW_STOCK_THRESHOLD),
    [items]
  );

  const inStockItems = useMemo(
    () => items.filter((item) => item.quantity >= LOW_STOCK_THRESHOLD),
    [items]
  );

  const totalUnits = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const totalStockDisplayValueMinor = useMemo(() => {
    return items.reduce(
      (sum, item) =>
        sum +
        convertMinorBySettings(
          Math.round(item.purchasePriceMinor * item.quantity),
          item.currency,
          displayCurrency,
          currencySettings
        ),
      0
    );
  }, [items, displayCurrency, currencySettings]);

  const filteredItems = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return items.filter((item) => {
      if (stockFilter === 'LOW_STOCK' && item.quantity >= LOW_STOCK_THRESHOLD) return false;
      if (stockFilter === 'IN_STOCK' && item.quantity < LOW_STOCK_THRESHOLD) return false;
      if (selectedCategoryId !== 'ALL') {
        if (selectedCategoryId === 'UNCATEGORIZED') {
          if (item.categoryId) return false;
        } else if (item.categoryId !== selectedCategoryId) {
          return false;
        }
      }
      if (q) {
        const nameMatch = item.name.toLowerCase().includes(q);
        const barcodeMatch = item.barcode
          ? normalizeArabicDigits(item.barcode).toLowerCase().includes(q)
          : false;
        const catName = item.categoryId ? categoryMap.get(item.categoryId)?.name ?? '' : '';
        const catMatch = catName.toLowerCase().includes(q);
        const notesMatch = item.notes ? item.notes.toLowerCase().includes(q) : false;
        if (!nameMatch && !barcodeMatch && !catMatch && !notesMatch) return false;
      }
      return true;
    });
  }, [items, stockFilter, selectedCategoryId, query, categoryMap]);

  const openAddModal = () => {
    setEditingItem(null);
    setForm({
      name: '',
      barcode: '',
      categoryId: categories[0]?.id ?? '',
      unit: 'حبة',
      imageDataUrl: '',
      quantity: '1',
      purchasePrice: '',
      wholesalePrice: '',
      salePrice: '',
      specialPrice: '',
      currency: currencySettings.primaryCurrency,
      notes: '',
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const openEditModal = (item: InventoryItem) => {
    const pricing = getItemPricingMinor(item);
    setEditingItem(item);
    setForm({
      name: item.name,
      barcode: item.barcode ?? '',
      categoryId: item.categoryId ?? '',
      unit: item.unit || 'حبة',
      imageDataUrl: item.imageDataUrl ?? '',
      quantity: String(item.quantity),
      purchasePrice: minorToInputString(pricing.purchaseMinor),
      wholesalePrice: minorToInputString(pricing.wholesaleMinor),
      salePrice: minorToInputString(pricing.retailMinor),
      specialPrice: minorToInputString(pricing.specialMinor),
      currency: item.currency,
      notes: item.notes ?? '',
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setForm((f) => ({ ...f, imageDataUrl: dataUrl }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحميل الصورة', 'error');
    }
    e.target.value = '';
  };

  const parseQuantityValue = (raw: string): number | null => {
    const normalized = normalizeArabicDigits(raw).trim().replace(/,/g, '');
    if (!normalized || !/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
    const val = Number(normalized);
    if (!Number.isFinite(val) || val < 0) return null;
    return Math.round(val * 100) / 100;
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: ItemFormErrors = {};

    if (!form.name.trim()) {
      errors.name = isAr ? 'اسم الصنف إلزامي.' : 'Item name is required.';
    }

    const parsedQty = parseQuantityValue(form.quantity);
    if (parsedQty === null) {
      errors.quantity = isAr ? 'أدخل كمية صحيحة (0 أو أكبر).' : 'Valid quantity required.';
    }

    const parsedPurchase = parseAmountToMinorUnits(form.purchasePrice, false);
    if (parsedPurchase === null || parsedPurchase < 0) {
      errors.purchasePrice = isAr ? 'أدخل سعر شراء صحيحاً.' : 'Valid purchase price required.';
    }

    const parsedRetail = parseAmountToMinorUnits(form.salePrice, false);
    if (parsedRetail === null || parsedRetail < 0) {
      errors.salePrice = isAr ? 'أدخل سعر بيع تجزئة صحيحاً.' : 'Valid retail price required.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    const parsedWholesale = form.wholesalePrice.trim()
      ? parseAmountToMinorUnits(form.wholesalePrice, false) ?? parsedRetail!
      : parsedRetail!;
    const parsedSpecial = form.specialPrice.trim()
      ? parseAmountToMinorUnits(form.specialPrice, false) ?? parsedRetail!
      : parsedRetail!;

    try {
      saveInventoryItem({
        id: editingItem?.id,
        name: form.name,
        barcode: form.barcode,
        categoryId: form.categoryId || undefined,
        unit: form.unit || 'حبة',
        imageDataUrl: form.imageDataUrl || undefined,
        quantity: parsedQty!,
        purchasePriceMinor: parsedPurchase!,
        wholesalePriceMinor: parsedWholesale,
        salePriceMinor: parsedRetail!,
        specialPriceMinor: parsedSpecial,
        currency: form.currency,
        notes: form.notes,
      });

      setFormOpen(false);
      showToast(
        editingItem
          ? isAr
            ? 'تم تعديل بيانات الصنف'
            : 'Item updated'
          : isAr
          ? 'تمت إضافة الصنف إلى المخزون'
          : 'Item added to inventory',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الصنف', 'error');
    }
  };

  const handleConfirmDelete = () => {
    if (!pendingDeleteItem) return;
    try {
      deleteInventoryItem(pendingDeleteItem.id);
      setPendingDeleteItem(null);
      showToast(isAr ? 'تم حذف الصنف من المخزون' : 'Item deleted', 'info');
    } catch (err) {
      setPendingDeleteItem(null);
      showToast(err instanceof Error ? err.message : 'لا يمكن حذف هذا الصنف', 'error');
    }
  };

  const handleToggleArchive = (item: InventoryItem) => {
    const updated = toggleItemArchived(item.id);
    showToast(
      updated.archived
        ? isAr
          ? `تم إيقاف الصنف "${updated.name}" (لن يظهر في البيع ويبقى في التقارير)`
          : `Item "${updated.name}" stopped`
        : isAr
        ? `تمت إعادة تفعيل الصنف "${updated.name}"`
        : `Item "${updated.name}" activated`,
      'info'
    );
  };

  return (
    <div className="space-y-4">
      {/* Header Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {isAr ? 'دليل الأصناف والمخزون' : 'Inventory Items'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-num">
            {isAr
              ? `إجمالي الأصناف: ${items.length} · نواقص (< 5): ${lowStockItems.length}`
              : `Total items: ${items.length} · Low stock (< 5): ${lowStockItems.length}`}
          </p>
        </div>

        <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAddModal}>
          {isAr ? 'إضافة صنف' : 'Add Item'}
        </AppButton>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <AppCard padding="sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'عدد الأصناف' : 'Total Items'}
            </span>
            <Package className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
          </div>
          <div className="text-xl font-bold font-num text-slate-900 dark:text-white">
            {items.length}
          </div>
        </AppCard>

        <AppCard padding="sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي الكميات' : 'Total Quantity'}
            </span>
            <Boxes className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="text-xl font-bold font-num text-slate-900 dark:text-white">
            {totalUnits}
          </div>
        </AppCard>

        <AppCard
          padding="sm"
          className={
            lowStockItems.length > 0
              ? 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30'
              : ''
          }
        >
          <div className="flex items-center justify-between mb-1">
            <span
              className={`text-xs font-semibold ${
                lowStockItems.length > 0
                  ? 'text-red-700 dark:text-red-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isAr ? 'نقص المخزون (< 5)' : 'Low Stock (< 5)'}
            </span>
            <AlertTriangle
              className={`w-4 h-4 ${
                lowStockItems.length > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400'
              }`}
            />
          </div>
          <div
            className={`text-xl font-bold font-num ${
              lowStockItems.length > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {lowStockItems.length}
          </div>
        </AppCard>

        <AppCard padding="sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr
                ? `قيمة المخزون (${CURRENCY_CONFIGS[displayCurrency].symbolAr})`
                : `Stock Value (${displayCurrency})`}
            </span>
            <TrendingUp className="w-4 h-4 text-[#C9A227]" />
          </div>
          <div
            dir="ltr"
            className="text-lg sm:text-xl font-bold font-num text-[#0B3D2E] dark:text-[#E2C15A] truncate w-fit"
          >
            {formatMinorAmount(totalStockDisplayValueMinor, displayCurrency, lang)}
          </div>
        </AppCard>
      </div>

      {/* Red Low-Stock Alert Banner */}
      {lowStockItems.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-red-300 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-red-800 dark:text-red-200">
                {isAr
                  ? `تنبيه نقص المخزون: يوجد ${lowStockItems.length} صنف بكمية أقل من 5`
                  : `Low Stock Alert: ${lowStockItems.length} item(s) below 5`}
              </div>
              <div className="text-xs text-red-700/90 dark:text-red-300/90 mt-0.5">
                {lowStockItems
                  .slice(0, 4)
                  .map((i) => `${i.name} (${i.quantity})`)
                  .join(' · ')}
                {lowStockItems.length > 4 ? ' ...' : ''}
              </div>
            </div>
          </div>

          <AppButton
            size="sm"
            variant={stockFilter === 'LOW_STOCK' ? 'secondary' : 'danger'}
            onClick={() =>
              setStockFilter((prev) => (prev === 'LOW_STOCK' ? 'ALL' : 'LOW_STOCK'))
            }
          >
            {stockFilter === 'LOW_STOCK'
              ? isAr
                ? 'عرض الكل'
                : 'Show All'
              : isAr
              ? 'عرض النواقص فقط'
              : 'View Low Stock'}
          </AppButton>
        </div>
      )}

      {/* Search by Name / Barcode / Category + Stock Filter */}
      <AppCard padding="sm" className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-7 flex items-center gap-2">
            <SearchBar
              className="flex-1"
              value={query}
              onChange={setQuery}
              placeholder={
                isAr
                  ? 'ابحث بالاسم أو الباركود أو التصنيف...'
                  : 'Search by name, barcode, or category...'
              }
            />
            <AppButton
              size="md"
              variant="outline"
              icon={<ScanLine className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
              onClick={() => setScannerTarget('search')}
              title={isAr ? 'بحث بمسح الباركود بالكاميرا' : 'Search by barcode scan'}
            >
              <span className="hidden sm:inline">{isAr ? 'مسح' : 'Scan'}</span>
            </AppButton>
          </div>

          <div className="md:col-span-5">
            <select
              aria-label={isAr ? 'تصفية حسب التصنيف' : 'Filter by category'}
              value={selectedCategoryId}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
            >
              <option value="ALL">{isAr ? 'جميع التصنيفات' : 'All Categories'}</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
              <option value="UNCATEGORIZED">{isAr ? 'بدون تصنيف' : 'Uncategorized'}</option>
            </select>
          </div>
        </div>

        <FilterChipRow
          selected={stockFilter}
          onSelect={setStockFilter}
          options={[
            { value: 'ALL', label: isAr ? 'الكل' : 'All', count: items.length },
            {
              value: 'LOW_STOCK',
              label: isAr ? 'أقل من 5 (تنبيه)' : 'Low Stock (< 5)',
              count: lowStockItems.length,
            },
            {
              value: 'IN_STOCK',
              label: isAr ? 'متوفر (5 فأكثر)' : 'In Stock (5+)',
              count: inStockItems.length,
            },
          ]}
        />
      </AppCard>

      {/* Items Table */}
      {items.length === 0 ? (
        <EmptyState
          icon={<Package className="w-6 h-6" />}
          title={isAr ? 'المخزون فارغ حالياً' : 'Inventory is empty'}
          description={
            isAr
              ? 'أضف أول صنف مع الباركود والتصنيف والوحدة والأسعار الأربعة، وسيتم حفظه محلياً وتنبيهك عند انخفاض الكمية عن 5.'
              : 'Add your first item with barcode, category, unit, and pricing.'
          }
          action={
            <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAddModal}>
              {isAr ? 'إضافة أول صنف' : 'Add First Item'}
            </AppButton>
          }
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={<Package className="w-6 h-6" />}
          title={isAr ? 'لا توجد أصناف مطابقة' : 'No matching items'}
          description={isAr ? 'جرّب تعديل كلمات البحث أو الفلاتر.' : 'Try resetting filters.'}
          action={
            <AppButton
              variant="outline"
              onClick={() => {
                setQuery('');
                setSelectedCategoryId('ALL');
                setStockFilter('ALL');
              }}
            >
              {isAr ? 'إعادة ضبط البحث' : 'Reset'}
            </AppButton>
          }
        />
      ) : (
        <AppCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'الصنف / الباركود' : 'Item / Barcode'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'التصنيف' : 'Category'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'الكمية / الوحدة' : 'Qty / Unit'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'سعر الشراء' : 'Purchase Price'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? 'سعر البيع' : 'Sale Price'}
                  </th>
                  <th className="px-4 py-3 text-center text-xs font-bold">
                    {isAr ? 'الإجراءات' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredItems.map((item) => {
                  const isLowStock = item.quantity < LOW_STOCK_THRESHOLD;
                  const isOut = item.quantity === 0;
                  const category = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
                  const pricing = getItemPricingMinor(item);
                  const movements = getItemMovements(item.id, erpSnapshot);
                  const hasMovements = movements.length > 0;

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        item.archived
                          ? 'bg-slate-100/80 dark:bg-slate-900/60 opacity-75'
                          : isLowStock
                          ? 'bg-red-50/75 hover:bg-red-100/70 dark:bg-red-950/25 dark:hover:bg-red-950/40'
                          : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-3 align-middle">
                        <div className="flex items-center gap-3">
                          {item.imageDataUrl ? (
                            <img
                              src={item.imageDataUrl}
                              alt={item.name}
                              className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                isLowStock
                                  ? 'bg-red-100 text-red-600 dark:bg-red-950/70 dark:text-red-400'
                                  : 'bg-[#0B3D2E]/10 text-[#0B3D2E] dark:bg-[#C9A227]/15 dark:text-[#C9A227]'
                              }`}
                            >
                              {isLowStock ? (
                                <AlertTriangle className="w-4 h-4" />
                              ) : (
                                <Package className="w-4 h-4" />
                              )}
                            </div>
                          )}

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-slate-900 dark:text-white">
                                {item.name}
                              </span>
                              {item.archived && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-600 text-white">
                                  {isAr ? 'موقوف' : 'Stopped'}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              {item.barcode && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-num text-slate-500 dark:text-slate-400">
                                  <Barcode className="w-3 h-3" />
                                  {item.barcode}
                                </span>
                              )}
                              {item.notes && (
                                <span className="text-[11px] text-slate-400 truncate max-w-[160px]">
                                  · {item.notes}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        {category ? (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-white shadow-2xs"
                            style={{ backgroundColor: category.color }}
                          >
                            <CategoryIcon icon={category.icon} className="w-3.5 h-3.5" />
                            <span>{category.name}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {isAr ? 'غير مصنف' : 'Uncategorized'}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-bold font-num tabular-nums ${
                              isLowStock
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {item.quantity} {item.unit || 'حبة'}
                          </span>
                          {isLowStock && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-red-600 text-white">
                              <AlertTriangle className="w-3 h-3" />
                              {isOut
                                ? isAr
                                  ? 'نفذت الكمية'
                                  : 'Out'
                                : isAr
                                ? 'أقل من 5'
                                : 'Low (< 5)'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <span
                          dir="ltr"
                          className="text-sm font-semibold font-num tabular-nums text-slate-700 dark:text-slate-300"
                        >
                          {formatConvertedMinor(
                            pricing.purchaseMinor,
                            item.currency,
                            displayCurrency,
                            currencySettings,
                            lang
                          )}
                        </span>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-col gap-0.5">
                          <span
                            dir="ltr"
                            className="text-sm font-bold font-num tabular-nums text-[#0B3D2E] dark:text-[#E2C15A] w-fit"
                          >
                            {formatConvertedMinor(
                              pricing.retailMinor,
                              item.currency,
                              displayCurrency,
                              currencySettings,
                              lang
                            )}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-num">
                            {isAr ? 'جملة: ' : 'W: '}
                            {formatConvertedMinor(
                              pricing.wholesaleMinor,
                              item.currency,
                              displayCurrency,
                              currencySettings,
                              lang
                            )}
                            {' · '}
                            {isAr ? 'خاص: ' : 'S: '}
                            {formatConvertedMinor(
                              pricing.specialMinor,
                              item.currency,
                              displayCurrency,
                              currencySettings,
                              lang
                            )}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          <AppButton
                            size="sm"
                            variant="outline"
                            icon={<Edit3 className="w-3.5 h-3.5" />}
                            onClick={() => openEditModal(item)}
                          >
                            {isAr ? 'تعديل' : 'Edit'}
                          </AppButton>
                          <AppButton
                            size="sm"
                            variant="secondary"
                            icon={<History className="w-3.5 h-3.5" />}
                            onClick={() => setMovementsItem(item)}
                          >
                            {isAr ? `حركاته (${movements.length})` : `Moves (${movements.length})`}
                          </AppButton>
                          {hasMovements ? (
                            <AppButton
                              size="sm"
                              variant={item.archived ? 'success' : 'secondary'}
                              icon={
                                item.archived ? (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                ) : (
                                  <Ban className="w-3.5 h-3.5" />
                                )
                              }
                              onClick={() => handleToggleArchive(item)}
                            >
                              {item.archived
                                ? isAr
                                  ? 'تفعيل'
                                  : 'Activate'
                                : isAr
                                ? 'إيقاف الصنف'
                                : 'Stop'}
                            </AppButton>
                          ) : (
                            <AppButton
                              size="sm"
                              variant="danger"
                              icon={<Trash2 className="w-3.5 h-3.5" />}
                              onClick={() => setPendingDeleteItem(item)}
                            >
                              {isAr ? 'حذف' : 'Delete'}
                            </AppButton>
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

      {/* Add / Edit Item Modal */}
      <AppModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={
          editingItem
            ? isAr
              ? 'تعديل بيانات الصنف'
              : 'Edit Item'
            : isAr
            ? 'إضافة صنف جديد'
            : 'Add New Item'
        }
        size="lg"
      >
        <form onSubmit={handleSaveSubmit} className="space-y-4">
          {/* Image Picker + Name */}
          <div className="flex items-start gap-3">
            <div className="shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleImagePick(e)}
              />
              {form.imageDataUrl ? (
                <div className="relative w-16 h-16">
                  <img
                    src={form.imageDataUrl}
                    alt="Item preview"
                    className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, imageDataUrl: '' }))}
                    className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer shadow-xs"
                    aria-label="Remove image"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-16 h-16 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#0B3D2E] dark:hover:border-[#C9A227] flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-[#0B3D2E] dark:hover:text-[#C9A227] cursor-pointer transition-colors"
                >
                  <ImagePlus className="w-5 h-5" />
                  <span className="text-[10px] font-bold">
                    {isAr ? 'صورة' : 'Photo'}
                  </span>
                </button>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'اسم الصنف *' : 'Item Name *'}
              </label>
              <input
                type="text"
                autoFocus
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder={isAr ? 'مثال: شاحن سريع أنكر 65W' : 'e.g. Anker 65W Charger'}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              />
              {formErrors.name && (
                <p className="text-xs font-semibold text-red-600 mt-1">{formErrors.name}</p>
              )}
            </div>
          </div>

          {/* Barcode + Camera Scan */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'الباركود' : 'Barcode'}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={form.barcode}
                onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                placeholder={isAr ? 'أدخل الباركود أو امسحه بالكاميرا' : 'Enter or scan barcode'}
                className="flex-1 min-h-[42px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              />
              <AppButton
                type="button"
                variant="outline"
                icon={<Camera className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
                onClick={() => setScannerTarget('form')}
              >
                {isAr ? 'مسح بالكاميرا' : 'Scan'}
              </AppButton>
            </div>
          </div>

          {/* Category + Basic Unit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'التصنيف' : 'Category'}
              </label>
              <select
                value={form.categoryId}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              >
                <option value="">{isAr ? 'بدون تصنيف' : 'Uncategorized'}</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'الوحدة الأساسية' : 'Basic Unit'}
              </label>
              <select
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              >
                {DEFAULT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quantity + Currency */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'الكمية *' : 'Quantity *'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={form.quantity}
                onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              />
              {formErrors.quantity && (
                <p className="text-xs font-semibold text-red-600 mt-1">{formErrors.quantity}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'عملة الصنف' : 'Item Currency'}
              </label>
              <select
                value={form.currency}
                onChange={(e) =>
                  setForm((f) => ({ ...f, currency: e.target.value as Currency }))
                }
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
              >
                {ALL_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {isAr
                      ? `${CURRENCY_CONFIGS[c].nameAr} (${c})`
                      : `${CURRENCY_CONFIGS[c].nameEn} (${c})`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4 Prices */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-3">
            <div className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              {isAr ? 'التسعيرة (4 أسعار للصنف)' : '4-Tier Pricing'}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'سعر الشراء *' : 'Purchase Price *'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.purchasePrice}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, purchasePrice: e.target.value }))
                  }
                  placeholder="0"
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
                />
                {formErrors.purchasePrice && (
                  <p className="text-[11px] font-semibold text-red-600 mt-0.5">
                    {formErrors.purchasePrice}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'سعر البيع تجزئة *' : 'Retail Price *'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.salePrice}
                  onChange={(e) => setForm((f) => ({ ...f, salePrice: e.target.value }))}
                  placeholder="0"
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
                />
                {formErrors.salePrice && (
                  <p className="text-[11px] font-semibold text-red-600 mt-0.5">
                    {formErrors.salePrice}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'سعر البيع جملة' : 'Wholesale Price'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.wholesalePrice}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, wholesalePrice: e.target.value }))
                  }
                  placeholder={isAr ? 'نفس التجزئة إن تُرك فارغاً' : 'Defaults to retail'}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'سعر البيع الخاص (مميز)' : 'Special Price'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.specialPrice}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, specialPrice: e.target.value }))
                  }
                  placeholder={isAr ? 'نفس التجزئة إن تُرك فارغاً' : 'Defaults to retail'}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'ملاحظات (اختياري)' : 'Notes (Optional)'}
            </label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder={isAr ? 'رف، مورد، أو مواصفات إضافية' : 'Shelf or details'}
              className="w-full min-h-[40px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
            />
          </div>

          <div className="flex items-center gap-2.5 pt-2">
            <AppButton type="submit" fullWidth variant="primary">
              {editingItem
                ? isAr
                  ? 'حفظ التعديلات'
                  : 'Save Changes'
                : isAr
                ? 'إضافة للمخزون'
                : 'Add Item'}
            </AppButton>
            <AppButton
              type="button"
              fullWidth
              variant="outline"
              onClick={() => setFormOpen(false)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Item Movements Modal */}
      <AppModal
        open={Boolean(movementsItem)}
        onClose={() => setMovementsItem(null)}
        title={
          movementsItem
            ? isAr
              ? `حركات الصنف: ${movementsItem.name}`
              : `Movements: ${movementsItem.name}`
            : ''
        }
        size="lg"
      >
        {movementsItem && (() => {
          const itemMovs = getItemMovements(movementsItem.id, erpSnapshot);
          return (
            <div className="space-y-3">
              {itemMovs.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  {isAr
                    ? 'لا توجد أي حركات مسجلة على هذا الصنف حتى الآن.'
                    : 'No movements recorded for this item yet.'}
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <table className="w-full text-start text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#0B3D2E] text-white">
                        <th className="px-3 py-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                        <th className="px-3 py-2 text-start">{isAr ? 'العملية' : 'Type'}</th>
                        <th className="px-3 py-2 text-start">{isAr ? 'المرجع' : 'Ref'}</th>
                        <th className="px-3 py-2 text-start">{isAr ? 'التغيير' : 'Delta'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {itemMovs.map((mov) => (
                        <tr key={mov.id}>
                          <td className="px-3 py-2 font-num text-slate-600 dark:text-slate-300">
                            {mov.date}
                          </td>
                          <td className="px-3 py-2 font-bold">{mov.labelAr}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {mov.reference}
                          </td>
                          <td
                            className={`px-3 py-2 font-num font-bold ${
                              mov.qtyDelta > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : mov.qtyDelta < 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {mov.qtyDelta > 0 ? `+${mov.qtyDelta}` : mov.qtyDelta}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <AppButton
                fullWidth
                variant="outline"
                onClick={() => setMovementsItem(null)}
              >
                {isAr ? 'إغلاق' : 'Close'}
              </AppButton>
            </div>
          );
        })()}
      </AppModal>

      {/* Delete Confirmation Modal (only when 0 movements) */}
      <AppModal
        open={Boolean(pendingDeleteItem)}
        onClose={() => setPendingDeleteItem(null)}
        title={isAr ? 'تأكيد حذف الصنف' : 'Confirm Delete'}
        size="md"
      >
        <div className="space-y-4">
          <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
            <p className="font-bold text-red-700 dark:text-red-400">
              {isAr
                ? 'هل أنت متأكد؟ هذا الإجراء لا يمكن التراجع عنه'
                : 'Are you sure? This action cannot be undone'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-num">
              {isAr
                ? `الصنف: "${pendingDeleteItem?.name ?? ''}" · عدد السجلات المرتبطة: 0`
                : `Item: "${pendingDeleteItem?.name ?? ''}" · Linked records: 0`}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <AppButton fullWidth variant="danger" onClick={handleConfirmDelete}>
              {isAr ? 'نعم، حذف' : 'Yes, Delete'}
            </AppButton>
            <AppButton
              fullWidth
              variant="outline"
              onClick={() => setPendingDeleteItem(null)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </div>
      </AppModal>

      {/* Camera Barcode Scanner */}
      <BarcodeScannerModal
        open={scannerTarget !== null}
        onClose={() => setScannerTarget(null)}
        language={lang}
        onDetected={(code) => {
          if (scannerTarget === 'search') {
            setQuery(code);
          } else if (scannerTarget === 'form') {
            setForm((f) => ({ ...f, barcode: code }));
          }
          showToast(
            isAr ? `تم التقاط الباركود: ${code}` : `Scanned barcode: ${code}`,
            'success'
          );
        }}
      />
    </div>
  );
};
