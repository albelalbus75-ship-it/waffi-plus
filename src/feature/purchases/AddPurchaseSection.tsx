import React, { useMemo, useState } from 'react';
import {
  Barcode,
  Camera,
  CheckCircle2,
  Minus,
  PackagePlus,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  UserPlus,
} from 'lucide-react';
import {
  AccountType,
  Currency,
  Language,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  DiscountMode,
  InventoryItem,
  SALE_UNIT_CONFIG,
  SaleUnit,
} from '../../domain/model/erpTypes';
import {
  formatMinorAmount,
  getTodayIsoDate,
  minorToInputString,
  normalizeArabicDigits,
  parseAmountToMinorUnits,
} from '../../core/formatting/formatters';
import {
  AppButton,
  AppCard,
  AppModal,
  SearchBar,
} from '../../core/designsystem/components';
import {
  completePurchaseInvoice,
  saveInventoryItem,
  saveSupplierParty,
  useErpData,
} from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';
import { useUsbBarcodeScanner } from '../../core/erp/useUsbBarcodeScanner';
import { BarcodeScannerModal } from '../inventory/BarcodeScannerModal';
import { CategoryIcon } from '../inventory/CategoryIcon';

interface PurchaseCartLine {
  lineId: string;
  itemId: string;
  unit: SaleUnit;
  quantity: number;
  unitCostStr: string;
}

export const AddPurchaseSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, activeUser, useCases, showToast } = useLedger();
  const { items, categories, suppliers, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [searchQuery, setSearchQuery] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  const [cart, setCart] = useState<PurchaseCartLine[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('CASH_SUPPLIER');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CREDIT'>('CASH');
  const [discountMode, setDiscountMode] = useState<DiscountMode>('AMOUNT');
  const [discountInput, setDiscountInput] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(getTodayIsoDate());
  const [notes, setNotes] = useState('');

  // Quick Add Supplier Modal
  const [newSuppOpen, setNewSuppOpen] = useState(false);
  const [newSuppName, setNewSuppName] = useState('');
  const [newSuppPhone, setNewSuppPhone] = useState('');

  // Quick Add New Product Modal
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemBarcode, setNewItemBarcode] = useState('');
  const [newItemCatId, setNewItemCatId] = useState(categories[0]?.id ?? '');
  const [newItemCost, setNewItemCost] = useState('');
  const [newItemSale, setNewItemSale] = useState('');

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const activeSuppliers = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; phone?: string; isLedger?: boolean; ledgerAccountId?: string }
    >();
    for (const s of suppliers) {
      if (s.archived) continue;
      map.set(s.id, {
        id: s.id,
        name: s.name,
        phone: s.phone,
        ledgerAccountId: s.ledgerAccountId,
      });
    }
    for (const acc of snapshot.accounts) {
      if (acc.archived || acc.type !== AccountType.SUPPLIER) continue;
      const linked = suppliers.some((s) => s.ledgerAccountId === acc.id);
      if (!linked) {
        map.set(`ledger_${acc.id}`, {
          id: `ledger_${acc.id}`,
          name: acc.name,
          phone: acc.phone,
          isLedger: true,
          ledgerAccountId: acc.id,
        });
      }
    }
    return Array.from(map.values());
  }, [suppliers, snapshot.accounts]);

  const filteredItems = useMemo(() => {
    const q = normalizeArabicDigits(searchQuery).trim().toLowerCase();
    return items.filter((item) => {
      if (q) {
        const nameMatch = item.name.toLowerCase().includes(q);
        const barcodeMatch = item.barcode?.toLowerCase().includes(q) ?? false;
        if (!nameMatch && !barcodeMatch) return false;
      }
      return true;
    });
  }, [items, searchQuery]);

  const addToPurchaseCart = (item: InventoryItem) => {
    const defaultCostMinor = convertMinorBySettings(
      item.purchasePriceMinor,
      item.currency,
      displayCurrency,
      currencySettings
    );
    const existingIdx = cart.findIndex(
      (l) => l.itemId === item.id && l.unit === 'PIECE'
    );
    if (existingIdx >= 0) {
      setCart((prev) =>
        prev.map((l, idx) =>
          idx === existingIdx ? { ...l, quantity: l.quantity + 1 } : l
        )
      );
    } else {
      setCart((prev) => [
        ...prev,
        {
          lineId: `pline_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          itemId: item.id,
          unit: 'PIECE',
          quantity: 1,
          unitCostStr: minorToInputString(defaultCostMinor),
        },
      ]);
    }
  };

  useUsbBarcodeScanner(!scannerOpen && !newSuppOpen && !newItemOpen, (code) => {
    const matched = items.find(
      (i) => i.barcode && i.barcode.toLowerCase() === code.toLowerCase()
    );
    if (matched) {
      addToPurchaseCart(matched);
      showToast(isAr ? `تمت إضافة: ${matched.name}` : `Added: ${matched.name}`, 'success');
    } else {
      showToast(isAr ? `لا يوجد صنف بالباركود: ${code}` : `No item for ${code}`, 'error');
    }
  });

  const updateLine = (lineId: string, patch: Partial<PurchaseCartLine>) => {
    setCart((prev) =>
      prev.map((l) => (l.lineId === lineId ? { ...l, ...patch } : l))
    );
  };

  const handleUnitChange = (line: PurchaseCartLine, nextUnit: SaleUnit) => {
    const item = itemMap.get(line.itemId);
    if (!item) {
      updateLine(line.lineId, { unit: nextUnit });
      return;
    }
    const baseCostMinor = convertMinorBySettings(
      item.purchasePriceMinor,
      item.currency,
      displayCurrency,
      currencySettings
    );
    const nextMult = SALE_UNIT_CONFIG[nextUnit].multiplier;
    updateLine(line.lineId, {
      unit: nextUnit,
      unitCostStr: minorToInputString(Math.round(baseCostMinor * nextMult)),
    });
  };

  const removeLine = (lineId: string) => {
    setCart((prev) => prev.filter((l) => l.lineId !== lineId));
  };

  const enrichedCart = useMemo(() => {
    return cart
      .map((line) => {
        const item = itemMap.get(line.itemId);
        if (!item) return null;
        const unitCostMinor = parseAmountToMinorUnits(line.unitCostStr || '0', false) ?? 0;
        const lineTotalMinor = Math.round(line.quantity * unitCostMinor);
        return {
          ...line,
          item,
          unitCostMinor,
          lineTotalMinor,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [cart, itemMap]);

  const subtotalMinor = useMemo(
    () => enrichedCart.reduce((sum, l) => sum + l.lineTotalMinor, 0),
    [enrichedCart]
  );

  const discountMinor = useMemo(() => {
    const clean = normalizeArabicDigits(discountInput).trim();
    if (!clean) return 0;
    if (discountMode === 'PERCENT') {
      const pct = Math.max(0, Math.min(100, Number(clean) || 0));
      return Math.round((subtotalMinor * pct) / 100);
    }
    const amt = parseAmountToMinorUnits(clean, false) ?? 0;
    return Math.min(subtotalMinor, Math.max(0, amt));
  }, [discountInput, discountMode, subtotalMinor]);

  const finalTotalMinor = Math.max(0, subtotalMinor - discountMinor);

  const handleCompletePurchase = () => {
    if (enrichedCart.length === 0) {
      showToast(isAr ? 'أضف صنفاً واحداً على الأقل لفاتورة الشراء' : 'Purchase cart is empty', 'error');
      return;
    }
    if (paymentMethod === 'CREDIT' && selectedSupplierId === 'CASH_SUPPLIER') {
      showToast(
        isAr
          ? 'في الشراء الآجل يجب اختيار مورد من القائمة (أو إضافة مورد جديد)'
          : 'Select a supplier for credit purchase',
        'error'
      );
      return;
    }

    let resolvedSupplierId: string | undefined;
    let resolvedSupplierName = 'مورد نقدي';
    let resolvedSupplierPhone: string | undefined;
    let resolvedLedgerAccId: string | undefined;

    if (selectedSupplierId !== 'CASH_SUPPLIER') {
      const chosen = activeSuppliers.find((s) => s.id === selectedSupplierId);
      if (chosen) {
        resolvedSupplierName = chosen.name;
        resolvedSupplierPhone = chosen.phone;
        resolvedLedgerAccId = chosen.ledgerAccountId;
        if (chosen.isLedger) {
          const synced = saveSupplierParty({
            name: chosen.name,
            phone: chosen.phone,
            currency: displayCurrency,
            ledgerAccountId: chosen.ledgerAccountId,
          });
          resolvedSupplierId = synced.id;
        } else {
          resolvedSupplierId = chosen.id;
        }
      }
    }

    try {
      const rawDiscount =
        discountMode === 'PERCENT'
          ? Number(normalizeArabicDigits(discountInput).trim()) || 0
          : discountMinor;

      const invoice = completePurchaseInvoice({
        cartLines: enrichedCart.map((l) => ({
          itemId: l.itemId,
          unit: l.unit,
          quantity: l.quantity,
          unitPurchasePriceMinor: l.unitCostMinor,
        })),
        paymentMethod,
        discountMode,
        discountValue: rawDiscount,
        currency: displayCurrency,
        supplierId: resolvedSupplierId,
        supplierName: resolvedSupplierName,
        supplierPhone: resolvedSupplierPhone,
        date: purchaseDate,
        userName: activeUser?.name ?? 'مدير النظام',
        notes,
      });

      // Sync credit purchase payable into Waffi's original Accounts Ledger when applicable
      if (paymentMethod === 'CREDIT' && invoice.totalMinor > 0) {
        try {
          let ledgerAccId = resolvedLedgerAccId;
          if (!ledgerAccId) {
            const existingAcc = snapshot.accounts.find(
              (a) =>
                !a.archived &&
                a.type === AccountType.SUPPLIER &&
                a.name.trim() === resolvedSupplierName.trim()
            );
            if (existingAcc) {
              ledgerAccId = existingAcc.id;
            } else {
              const createdAcc = useCases.saveAccount({
                name: resolvedSupplierName,
                phone: resolvedSupplierPhone,
                type: AccountType.SUPPLIER,
                currency: displayCurrency,
                enabledCurrencies: [displayCurrency],
              });
              ledgerAccId = createdAcc.id;
            }
            if (resolvedSupplierId) {
              saveSupplierParty({
                id: resolvedSupplierId,
                name: resolvedSupplierName,
                phone: resolvedSupplierPhone,
                currency: displayCurrency,
                ledgerAccountId: ledgerAccId,
              });
            }
          }

          useCases.recordTransaction({
            accountId: ledgerAccId,
            type: TransactionType.DEBT,
            direction: TransactionDirection.ON_ME,
            amountMinor: invoice.totalMinor,
            currency: displayCurrency,
            occurredAt: new Date().toISOString(),
            note: `فاتورة مشتريات آجلة رقم ${invoice.invoiceNumber}`,
            confirmCurrencyMismatch: true,
          });
        } catch {
          // ERP supplier debt & journal entry are already saved in localStorage
        }
      }

      setCart([]);
      setDiscountInput('');
      setNotes('');
      setSelectedSupplierId('CASH_SUPPLIER');
      setPaymentMethod('CASH');

      showToast(
        paymentMethod === 'CREDIT'
          ? `تم حفظ فاتورة الشراء ${invoice.invoiceNumber} وزيادة المخزون وتسجيل دين للمورد ${resolvedSupplierName}`
          : `تم حفظ فاتورة الشراء ${invoice.invoiceNumber} وزيادة الكمية في المخزون تلقائياً`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ فاتورة الشراء', 'error');
    }
  };

  const handleQuickAddSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSuppName.trim()) {
      showToast(isAr ? 'أدخل اسم المورد' : 'Supplier name required', 'error');
      return;
    }
    const created = saveSupplierParty({
      name: newSuppName,
      phone: newSuppPhone,
      currency: displayCurrency,
    });
    setSelectedSupplierId(created.id);
    setNewSuppName('');
    setNewSuppPhone('');
    setNewSuppOpen(false);
    showToast(isAr ? `تمت إضافة المورد: ${created.name}` : 'Supplier added', 'success');
  };

  const handleQuickAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) {
      showToast(isAr ? 'أدخل اسم الصنف' : 'Item name required', 'error');
      return;
    }
    const cost = parseAmountToMinorUnits(newItemCost || '0', false) ?? 0;
    const sale = parseAmountToMinorUnits(newItemSale || '0', false) ?? cost;
    const saved = saveInventoryItem({
      name: newItemName,
      barcode: newItemBarcode,
      categoryId: newItemCatId || undefined,
      unit: 'حبة',
      quantity: 0,
      purchasePriceMinor: cost,
      salePriceMinor: sale,
      currency: displayCurrency,
    });
    addToPurchaseCart(saved);
    setNewItemName('');
    setNewItemBarcode('');
    setNewItemCost('');
    setNewItemSale('');
    setNewItemOpen(false);
    showToast(
      isAr ? `تم إنشاء الصنف "${saved.name}" وإضافته لفاتورة الشراء` : 'Item created',
      'success'
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* RIGHT: Inventory Items Picker + Add New Item */}
        <div className="lg:col-span-6 space-y-3">
          <AppCard padding="sm" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? 'اختر الأصناف للشراء' : 'Select Items to Purchase'}
              </h2>
              <AppButton
                size="sm"
                variant="outline"
                icon={<PackagePlus className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />}
                onClick={() => setNewItemOpen(true)}
              >
                {isAr ? 'صنف جديد' : 'New Item'}
              </AppButton>
            </div>

            <div className="flex items-center gap-2">
              <SearchBar
                className="flex-1"
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder={
                  isAr ? 'ابحث باسم الصنف أو الباركود...' : 'Search item by name or barcode...'
                }
              />
              <AppButton
                variant="primary"
                icon={<Camera className="w-4 h-4 text-[#C9A227]" />}
                onClick={() => setScannerOpen(true)}
              >
                {isAr ? 'مسح' : 'Scan'}
              </AppButton>
            </div>
          </AppCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {filteredItems.map((item) => {
              const cat = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
              const costDisp = convertMinorBySettings(
                item.purchasePriceMinor,
                item.currency,
                displayCurrency,
                currencySettings
              );
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => addToPurchaseCart(item)}
                  className="text-start p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-[#0B3D2E] dark:hover:border-[#C9A227] transition-all cursor-pointer flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: cat?.color ?? '#0B3D2E' }}
                    >
                      <CategoryIcon icon={cat?.icon ?? 'package'} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] font-num text-slate-500 flex items-center gap-2">
                        <span>
                          {isAr ? `متوفر: ${item.quantity}` : `Stock: ${item.quantity}`}
                        </span>
                        {item.barcode && (
                          <span className="inline-flex items-center gap-0.5">
                            <Barcode className="w-3 h-3" />
                            {item.barcode}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-end shrink-0">
                    <div
                      dir="ltr"
                      className="text-xs font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]"
                    >
                      {formatMinorAmount(costDisp, displayCurrency, lang)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {isAr ? 'آخر شراء' : 'Last cost'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* LEFT: Current Purchase Invoice */}
        <AppCard className="lg:col-span-6 space-y-4 border-[#C9A227]/60 sticky top-20">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? 'فاتورة شراء جديدة' : 'New Purchase Invoice'}
                </h2>
                <span className="text-[11px] text-slate-500">
                  {isAr
                    ? 'تزيد الكمية في المخزون تلقائياً عند الحفظ'
                    : 'Increases inventory stock automatically'}
                </span>
              </div>
            </div>
            <input
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="px-2.5 py-1 text-xs font-num bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>

          {/* Supplier Selector */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {isAr ? 'المورد:' : 'Supplier:'}
            </label>
            <div className="flex items-center gap-2">
              <select
                value={selectedSupplierId}
                onChange={(e) => setSelectedSupplierId(e.target.value)}
                className="flex-1 min-h-[40px] px-3 py-1.5 text-xs font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              >
                <option value="CASH_SUPPLIER">
                  {isAr ? 'مورد نقدي (شراء مباشر)' : 'Cash Supplier'}
                </option>
                {activeSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.phone ? `(${s.phone})` : ''}
                  </option>
                ))}
              </select>
              <AppButton
                size="sm"
                variant="outline"
                icon={<UserPlus className="w-3.5 h-3.5" />}
                onClick={() => setNewSuppOpen(true)}
              >
                {isAr ? 'مورد جديد' : 'New'}
              </AppButton>
            </div>
          </div>

          {/* Cart Lines */}
          {enrichedCart.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              {isAr
                ? 'اضغط على أي صنف من اليمين أو أضف صنفاً جديداً لإدراجه في فاتورة الشراء'
                : 'Select an item to add to the purchase invoice'}
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[320px] overflow-y-auto pe-1">
              {enrichedCart.map((line) => (
                <div
                  key={line.lineId}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {line.item.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeLine(line.lineId)}
                      className="p-1 text-red-600 hover:bg-red-100 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-4">
                      <select
                        value={line.unit}
                        onChange={(e) =>
                          handleUnitChange(line, e.target.value as SaleUnit)
                        }
                        className="w-full min-h-[34px] px-2 py-1 text-xs font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        {(Object.keys(SALE_UNIT_CONFIG) as SaleUnit[]).map((u) => (
                          <option key={u} value={u}>
                            {isAr
                              ? SALE_UNIT_CONFIG[u].labelAr
                              : SALE_UNIT_CONFIG[u].labelEn}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-4 flex items-center gap-1 justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          line.quantity <= 1
                            ? removeLine(line.lineId)
                            : updateLine(line.lineId, {
                                quantity: Math.max(1, line.quantity - 1),
                              })
                        }
                        className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={String(line.quantity)}
                        onChange={(e) => {
                          const val = Number(normalizeArabicDigits(e.target.value));
                          if (Number.isFinite(val) && val > 0) {
                            updateLine(line.lineId, { quantity: val });
                          }
                        }}
                        className="w-11 h-7 text-center text-xs font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateLine(line.lineId, { quantity: line.quantity + 1 })
                        }
                        className="w-7 h-7 rounded-lg bg-[#0B3D2E] text-white flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="col-span-4">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.unitCostStr}
                        onChange={(e) =>
                          updateLine(line.lineId, { unitCostStr: e.target.value })
                        }
                        title={isAr ? 'سعر الشراء للوحدة' : 'Unit purchase price'}
                        className="w-full min-h-[34px] px-2 py-1 text-xs font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-center"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {isAr
                        ? `سيضاف للمخزون: +${
                            line.quantity * SALE_UNIT_CONFIG[line.unit].multiplier
                          } حبة`
                        : `+${line.quantity * SALE_UNIT_CONFIG[line.unit].multiplier} pcs`}
                    </span>
                    <span
                      dir="ltr"
                      className="font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]"
                    >
                      {formatMinorAmount(line.lineTotalMinor, displayCurrency, lang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Payment Method: Cash vs Credit */}
          <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {isAr ? 'طريقة الدفع:' : 'Payment Method:'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('CASH')}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  paymentMethod === 'CASH'
                    ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {isAr ? 'كاش (يخصم من الصندوق)' : 'Cash (Deduct Vault)'}
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('CREDIT')}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  paymentMethod === 'CREDIT'
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {isAr ? 'آجل (دين للمورد في المحاسبة)' : 'Credit (Supplier Payable)'}
              </button>
            </div>
          </div>

          {/* Discount & Totals */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300 font-semibold">
                {isAr ? 'الإجمالي قبل الخصم:' : 'Subtotal:'}
              </span>
              <span dir="ltr" className="font-num font-bold">
                {formatMinorAmount(subtotalMinor, displayCurrency, lang)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-slate-300 font-semibold">
                {isAr ? 'الخصم:' : 'Discount:'}
              </span>
              <div className="flex items-center gap-1.5">
                <div className="flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setDiscountMode('AMOUNT')}
                    className={`px-2 py-1 text-[11px] font-bold cursor-pointer ${
                      discountMode === 'AMOUNT'
                        ? 'bg-[#0B3D2E] text-white'
                        : 'bg-white dark:bg-slate-950 text-slate-600'
                    }`}
                  >
                    {isAr ? 'مبلغ' : 'Amt'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountMode('PERCENT')}
                    className={`px-2 py-1 text-[11px] font-bold cursor-pointer ${
                      discountMode === 'PERCENT'
                        ? 'bg-[#0B3D2E] text-white'
                        : 'bg-white dark:bg-slate-950 text-slate-600'
                    }`}
                  >
                    %
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="0"
                  className="w-20 min-h-[32px] px-2 py-1 text-xs font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-center"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                {isAr ? 'الإجمالي النهائي:' : 'Final Total:'}
              </span>
              <span
                dir="ltr"
                className="text-lg font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]"
              >
                {formatMinorAmount(finalTotalMinor, displayCurrency, lang)}
              </span>
            </div>
          </div>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={isAr ? 'ملاحظات فاتورة الشراء (اختياري)...' : 'Notes (optional)...'}
            className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
          />

          <AppButton
            fullWidth
            size="lg"
            variant="primary"
            icon={<CheckCircle2 className="w-5 h-5 text-[#C9A227]" />}
            onClick={handleCompletePurchase}
          >
            {isAr ? 'حفظ فاتورة الشراء وزيادة المخزون' : 'Save Purchase Invoice'}
          </AppButton>
        </AppCard>
      </div>

      {/* Quick Add Supplier Modal */}
      <AppModal
        open={newSuppOpen}
        onClose={() => setNewSuppOpen(false)}
        title={isAr ? 'إضافة مورد جديد' : 'Add Supplier'}
        size="md"
      >
        <form onSubmit={handleQuickAddSupplier} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'اسم المورد *' : 'Supplier Name *'}
            </label>
            <input
              type="text"
              autoFocus
              value={newSuppName}
              onChange={(e) => setNewSuppName(e.target.value)}
              placeholder={isAr ? 'اسم الشركة أو المورد' : 'Supplier name'}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'رقم الجوال (اختياري)' : 'Phone (Optional)'}
            </label>
            <input
              type="text"
              value={newSuppPhone}
              onChange={(e) => setNewSuppPhone(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <AppButton type="submit" fullWidth variant="primary" icon={<Truck className="w-4 h-4" />}>
              {isAr ? 'حفظ المورد' : 'Save Supplier'}
            </AppButton>
            <AppButton type="button" fullWidth variant="outline" onClick={() => setNewSuppOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Quick Add New Item Modal */}
      <AppModal
        open={newItemOpen}
        onClose={() => setNewItemOpen(false)}
        title={isAr ? 'إضافة صنف جديد للمخزون والشراء' : 'Quick Add Item'}
        size="md"
      >
        <form onSubmit={handleQuickAddItem} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'اسم الصنف *' : 'Item Name *'}
            </label>
            <input
              type="text"
              autoFocus
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'الباركود' : 'Barcode'}
              </label>
              <input
                type="text"
                value={newItemBarcode}
                onChange={(e) => setNewItemBarcode(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'التصنيف' : 'Category'}
              </label>
              <select
                value={newItemCatId}
                onChange={(e) => setNewItemCatId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              >
                <option value="">{isAr ? 'بدون تصنيف' : 'None'}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'سعر الشراء' : 'Purchase Price'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={newItemCost}
                onChange={(e) => setNewItemCost(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'سعر البيع' : 'Sale Price'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={newItemSale}
                onChange={(e) => setNewItemSale(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <AppButton type="submit" fullWidth variant="primary">
              {isAr ? 'حفظ وإضافة للفاتورة' : 'Save & Add'}
            </AppButton>
            <AppButton type="button" fullWidth variant="outline" onClick={() => setNewItemOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        language={lang}
        onDetected={(code) => {
          const matched = items.find(
            (i) => i.barcode && i.barcode.toLowerCase() === code.toLowerCase()
          );
          if (matched) {
            addToPurchaseCart(matched);
            showToast(isAr ? `تمت إضافة: ${matched.name}` : `Added: ${matched.name}`, 'success');
          } else {
            showToast(isAr ? `لا يوجد صنف بالباركود: ${code}` : `No item for ${code}`, 'error');
          }
        }}
      />
    </div>
  );
};
