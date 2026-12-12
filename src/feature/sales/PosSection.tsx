import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  MessageCircle,
  Minus,
  Package,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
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
  ErpInvoice,
  InventoryItem,
  LOW_STOCK_THRESHOLD,
  PriceTier,
  SALE_UNIT_CONFIG,
  SalePaymentMethod,
  SaleUnit,
} from '../../domain/model/erpTypes';
import {
  formatMinorAmount,
  getTodayIsoDate,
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
  completeSaleInvoice,
  saveCustomerParty,
  useErpData,
} from '../../data/local/erpStore';
import {
  convertMinorBySettings,
  getItemPricingMinor,
} from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';
import { useUsbBarcodeScanner } from '../../core/erp/useUsbBarcodeScanner';
import { BarcodeScannerModal } from '../inventory/BarcodeScannerModal';
import { CategoryIcon } from '../inventory/CategoryIcon';
import {
  getPaymentMethodLabel,
  printSaleInvoice,
  shareSaleInvoiceWhatsApp,
} from './saleInvoiceActions';

interface CartLine {
  lineId: string;
  itemId: string;
  unit: SaleUnit;
  quantity: number;
}

export const PosSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, activeUser, useCases, showToast } = useLedger();
  const { items, categories, customers, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const businessName = snapshot.app_settings.businessName || 'وَفّي - Waffi';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [scannerOpen, setScannerOpen] = useState(false);

  // Cart & Invoice State
  const [cart, setCart] = useState<CartLine[]>([]);
  const [priceTier, setPriceTier] = useState<PriceTier>('RETAIL');
  const [paymentMethod, setPaymentMethod] = useState<SalePaymentMethod>('CASH');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('WALK_IN');
  const [discountMode, setDiscountMode] = useState<DiscountMode>('AMOUNT');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [stockErrorBanner, setStockErrorBanner] = useState<string | null>(null);

  // Quick Add Customer Modal
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  // Completed Sale Receipt Modal
  const [completedInvoice, setCompletedInvoice] = useState<ErpInvoice | null>(null);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  // Also include existing Waffi ledger customers if they aren't yet in erpStore.customers
  const allCustomers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; phone?: string; isLedger?: boolean; ledgerAccountId?: string }>();
    for (const c of customers) {
      if (c.archived) continue;
      map.set(c.id, {
        id: c.id,
        name: c.name,
        phone: c.phone,
        ledgerAccountId: c.ledgerAccountId,
      });
    }
    for (const acc of snapshot.accounts) {
      if (acc.archived || acc.type !== AccountType.CUSTOMER) continue;
      const alreadyLinked = customers.some((c) => c.ledgerAccountId === acc.id);
      if (!alreadyLinked) {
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
  }, [customers, snapshot.accounts]);

  const getBaseUnitPriceInDisplay = (item: InventoryItem, tier: PriceTier): number => {
    const p = getItemPricingMinor(item);
    const rawMinor =
      tier === 'WHOLESALE'
        ? p.wholesaleMinor
        : tier === 'SPECIAL'
        ? p.specialMinor
        : p.retailMinor;
    return convertMinorBySettings(
      rawMinor,
      item.currency,
      displayCurrency,
      currencySettings
    );
  };

  const activeItems = useMemo(() => items.filter((item) => !item.archived), [items]);

  const filteredProducts = useMemo(() => {
    const q = normalizeArabicDigits(searchQuery).trim().toLowerCase();
    return activeItems.filter((item) => {
      if (selectedCategoryId !== 'ALL' && item.categoryId !== selectedCategoryId) {
        return false;
      }
      if (q) {
        const nameMatch = item.name.toLowerCase().includes(q);
        const barcodeMatch = item.barcode
          ? normalizeArabicDigits(item.barcode).toLowerCase().includes(q)
          : false;
        if (!nameMatch && !barcodeMatch) return false;
      }
      return true;
    });
  }, [activeItems, selectedCategoryId, searchQuery]);

  const addItemToCart = (item: InventoryItem) => {
    setStockErrorBanner(null);

    // Check if adding 1 more exceeds stock
    const currentlyUsedBase = cart
      .filter((l) => l.itemId === item.id)
      .reduce((sum, l) => sum + l.quantity * SALE_UNIT_CONFIG[l.unit].multiplier, 0);

    const existingPieceIdx = cart.findIndex(
      (l) => l.itemId === item.id && l.unit === 'PIECE'
    );

    if (currentlyUsedBase + 1 > item.quantity) {
      const msg = `الكمية غير متوفرة، المتوفر ${item.quantity} فقط (${item.name})`;
      setStockErrorBanner(msg);
      showToast(msg, 'error');
      return;
    }

    if (existingPieceIdx >= 0) {
      setCart((prev) =>
        prev.map((l, idx) =>
          idx === existingPieceIdx ? { ...l, quantity: l.quantity + 1 } : l
        )
      );
    } else {
      setCart((prev) => [
        ...prev,
        {
          lineId: `line_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          itemId: item.id,
          unit: 'PIECE',
          quantity: 1,
        },
      ]);
    }
  };

  const handleBarcodeMatch = (code: string) => {
    const matched = items.find(
      (i) => i.barcode && i.barcode.toLowerCase() === code.toLowerCase()
    );
    if (!matched) {
      showToast(
        isAr ? `لا يوجد صنف بالباركود: ${code}` : `No item with barcode: ${code}`,
        'error'
      );
      return;
    }
    if (matched.archived) {
      showToast(
        isAr
          ? `الصنف "${matched.name}" موقوف حالياً ولا يظهر في البيع`
          : `Item "${matched.name}" is stopped`,
        'error'
      );
      return;
    }
    addItemToCart(matched);
    showToast(
      isAr ? `تمت إضافة: ${matched.name}` : `Added: ${matched.name}`,
      'success'
    );
  };

  useUsbBarcodeScanner(!scannerOpen && !newCustomerOpen && !completedInvoice, handleBarcodeMatch);

  const updateCartLine = (lineId: string, patch: Partial<CartLine>) => {
    setStockErrorBanner(null);
    setCart((prev) =>
      prev.map((line) => (line.lineId === lineId ? { ...line, ...patch } : line))
    );
  };

  const removeCartLine = (lineId: string) => {
    setStockErrorBanner(null);
    setCart((prev) => prev.filter((l) => l.lineId !== lineId));
  };

  const enrichedCart = useMemo(() => {
    return cart
      .map((line) => {
        const item = itemMap.get(line.itemId);
        if (!item) return null;
        const mult = SALE_UNIT_CONFIG[line.unit].multiplier;
        const basePrice = getBaseUnitPriceInDisplay(item, priceTier);
        const unitPriceMinor = Math.round(basePrice * mult);
        const lineTotalMinor = Math.round(line.quantity * unitPriceMinor);
        const neededBase = Math.round(line.quantity * mult * 100) / 100;
        return {
          ...line,
          item,
          mult,
          unitPriceMinor,
          lineTotalMinor,
          neededBase,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [cart, itemMap, priceTier, displayCurrency, currencySettings]);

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

  const handleCompleteSale = () => {
    setStockErrorBanner(null);
    if (enrichedCart.length === 0) {
      showToast(isAr ? 'أضف صنفاً واحداً على الأقل للفاتورة' : 'Cart is empty', 'error');
      return;
    }

    // Check aggregated stock availability per item
    const totalNeededByItem = new Map<string, number>();
    for (const line of enrichedCart) {
      totalNeededByItem.set(
        line.itemId,
        (totalNeededByItem.get(line.itemId) ?? 0) + line.neededBase
      );
    }
    for (const [itemId, needed] of totalNeededByItem.entries()) {
      const item = itemMap.get(itemId);
      if (!item) continue;
      if (needed > item.quantity) {
        const msg = `الكمية غير متوفرة، المتوفر ${item.quantity} فقط (${item.name})`;
        setStockErrorBanner(msg);
        showToast(msg, 'error');
        return;
      }
    }

    if (paymentMethod === 'CREDIT' && selectedCustomerId === 'WALK_IN') {
      showToast(
        isAr
          ? 'في الدفع الآجل يجب اختيار زبون من القائمة (أو إضافة زبون جديد)'
          : 'Select a customer for credit sale',
        'error'
      );
      return;
    }

    let resolvedCustomerId: string | undefined;
    let resolvedCustomerName = 'زبون نقدي';
    let resolvedCustomerPhone: string | undefined;
    let resolvedLedgerAccountId: string | undefined;

    if (selectedCustomerId !== 'WALK_IN') {
      const chosen = allCustomers.find((c) => c.id === selectedCustomerId);
      if (chosen) {
        resolvedCustomerName = chosen.name;
        resolvedCustomerPhone = chosen.phone;
        resolvedLedgerAccountId = chosen.ledgerAccountId;
        if (chosen.isLedger) {
          // Ensure mirrored entry in waffi_plus_customers_v1 for unified ERP accounting
          const syncedCust = saveCustomerParty({
            name: chosen.name,
            phone: chosen.phone,
            currency: displayCurrency,
            ledgerAccountId: chosen.ledgerAccountId,
          });
          resolvedCustomerId = syncedCust.id;
        } else {
          resolvedCustomerId = chosen.id;
        }
      }
    }

    try {
      const rawDiscountNum =
        discountMode === 'PERCENT'
          ? Number(normalizeArabicDigits(discountInput).trim()) || 0
          : discountMinor;

      const invoice = completeSaleInvoice({
        cartLines: enrichedCart.map((l) => ({
          itemId: l.itemId,
          unit: l.unit,
          quantity: l.quantity,
          unitPriceMinor: l.unitPriceMinor,
        })),
        priceTier,
        paymentMethod,
        discountMode,
        discountValue: rawDiscountNum,
        currency: displayCurrency,
        customerId: resolvedCustomerId,
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        date: getTodayIsoDate(),
        userName: activeUser?.name ?? 'مدير النظام',
      });

      // Also sync credit sale debt into Waffi's original Accounts Ledger when applicable
      if (paymentMethod === 'CREDIT' && invoice.totalMinor > 0) {
        try {
          let ledgerAccId = resolvedLedgerAccountId;
          if (!ledgerAccId) {
            const existingLedgerAcc = snapshot.accounts.find(
              (a) =>
                !a.archived &&
                a.type === AccountType.CUSTOMER &&
                a.name.trim() === resolvedCustomerName.trim()
            );
            if (existingLedgerAcc) {
              ledgerAccId = existingLedgerAcc.id;
            } else {
              const createdAcc = useCases.saveAccount({
                name: resolvedCustomerName,
                phone: resolvedCustomerPhone,
                type: AccountType.CUSTOMER,
                currency: displayCurrency,
                enabledCurrencies: [displayCurrency],
              });
              ledgerAccId = createdAcc.id;
            }
            if (resolvedCustomerId) {
              saveCustomerParty({
                id: resolvedCustomerId,
                name: resolvedCustomerName,
                phone: resolvedCustomerPhone,
                currency: displayCurrency,
                ledgerAccountId: ledgerAccId,
              });
            }
          }

          useCases.recordTransaction({
            accountId: ledgerAccId,
            type: TransactionType.DEBT,
            direction: TransactionDirection.FOR_ME,
            amountMinor: invoice.totalMinor,
            currency: displayCurrency,
            occurredAt: new Date().toISOString(),
            note: `فاتورة مبيعات آجلة رقم ${invoice.invoiceNumber}`,
            confirmCurrencyMismatch: true,
          });
        } catch {
          // ERP accounting & customer debt are already persisted in localStorage
        }

        showToast(
          `تم تسجيل دين بقيمة ${formatMinorAmount(
            invoice.totalMinor,
            invoice.currency,
            lang
          )} على الزبون (${resolvedCustomerName})`,
          'info'
        );
      } else {
        showToast(
          isAr
            ? `تم إتمام البيع بنجاح (${invoice.invoiceNumber})`
            : `Sale completed (${invoice.invoiceNumber})`,
          'success'
        );
      }

      // Reset current invoice for new customer & open print/WhatsApp modal
      setCart([]);
      setDiscountInput('');
      setSelectedCustomerId('WALK_IN');
      setPaymentMethod('CASH');
      setCompletedInvoice(invoice);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إتمام البيع';
      setStockErrorBanner(msg);
      showToast(msg, 'error');
    }
  };

  const handleQuickAddCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) {
      showToast(isAr ? 'أدخل اسم الزبون' : 'Customer name required', 'error');
      return;
    }
    const created = saveCustomerParty({
      name: newCustName,
      phone: newCustPhone,
      currency: displayCurrency,
    });
    setSelectedCustomerId(created.id);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustomerOpen(false);
    showToast(isAr ? `تمت إضافة الزبون: ${created.name}` : 'Customer added', 'success');
  };

  return (
    <div className="space-y-4">
      {stockErrorBanner && (
        <div
          role="alert"
          className="rounded-2xl border border-red-400 bg-red-50 dark:bg-red-950/50 dark:border-red-800 px-4 py-3 flex items-center gap-3 text-red-800 dark:text-red-200"
        >
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
          <span className="text-sm font-bold">{stockErrorBanner}</span>
        </div>
      )}

      {/* Split POS Layout: Right = Products Grid, Left = Current Invoice */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* RIGHT SIDE (RTL Start): Category Filter + Search + Barcode Scan + Products Grid */}
        <div className="lg:col-span-7 space-y-3">
          <AppCard padding="sm" className="space-y-3">
            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('ALL')}
                className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer glass-6d-base ${
                  selectedCategoryId === 'ALL' ? 'glass-6d-primary' : 'glass-6d-surface'
                }`}
              >
                {isAr ? 'الكل' : 'All'} ({activeItems.length})
              </button>
              {categories.map((cat) => {
                const active = selectedCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer glass-6d-base ${
                      active ? 'glass-6d-primary' : 'glass-6d-surface'
                    }`}
                  >
                    <CategoryIcon icon={cat.icon} className="w-3.5 h-3.5" />
                    <span>{cat.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Search + Camera Barcode Scan */}
            <div className="flex items-center gap-2">
              <SearchBar
                className="flex-1"
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder={
                  isAr
                    ? 'ابحث بالاسم أو امسح الباركود لإضافته...'
                    : 'Search by name or barcode...'
                }
              />
              <AppButton
                variant="primary"
                icon={<Camera className="w-4 h-4 text-[#C9A227]" />}
                onClick={() => setScannerOpen(true)}
              >
                {isAr ? 'مسح باركود' : 'Scan'}
              </AppButton>
            </div>
          </AppCard>

          {/* Products Grid */}
          {filteredProducts.length === 0 ? (
            <AppCard className="text-center py-10 text-sm text-slate-500 dark:text-slate-400">
              {isAr
                ? 'لا توجد أصناف مطابقة. أضف أصنافاً من صفحة المخزون أولاً.'
                : 'No matching products.'}
            </AppCard>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredProducts.map((item) => {
                const cat = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
                const unitPriceDisplay = getBaseUnitPriceInDisplay(item, priceTier);
                const isOut = item.quantity <= 0;
                const isLow = item.quantity < LOW_STOCK_THRESHOLD;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addItemToCart(item)}
                    className={`group text-start rounded-2xl border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2.5 bg-white dark:bg-slate-900 ${
                      isOut
                        ? 'border-red-300/80 dark:border-red-900/60 opacity-75'
                        : 'border-slate-200/90 dark:border-slate-800 hover:border-[#0B3D2E] dark:hover:border-[#C9A227] hover:shadow-md active:scale-[0.98]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="relative h-24 w-full rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                        {item.imageDataUrl ? (
                          <img
                            src={item.imageDataUrl}
                            alt={item.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <div
                            className="w-11 h-11 rounded-xl flex items-center justify-center text-white"
                            style={{ backgroundColor: cat?.color ?? '#0B3D2E' }}
                          >
                            <CategoryIcon icon={cat?.icon ?? 'package'} className="w-5 h-5" />
                          </div>
                        )}

                        <span
                          className={`absolute top-1.5 end-1.5 px-2 py-0.5 rounded-lg text-[10px] font-bold font-num ${
                            isLow
                              ? 'bg-red-600 text-white'
                              : 'bg-black/65 text-white'
                          }`}
                        >
                          {item.quantity} {item.unit || 'حبة'}
                        </span>
                      </div>

                      <div>
                        <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2">
                          {item.name}
                        </div>
                        {item.barcode && (
                          <div className="flex items-center gap-1 text-[10px] text-slate-400 font-num mt-0.5">
                            <Barcode className="w-3 h-3" />
                            <span className="truncate">{item.barcode}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
                      <span
                        dir="ltr"
                        className="text-xs sm:text-sm font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]"
                      >
                        {formatMinorAmount(unitPriceDisplay, displayCurrency, lang)}
                      </span>
                      <span className="w-7 h-7 rounded-lg bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center">
                        <Plus className="w-4 h-4" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* LEFT SIDE (RTL End): Current Invoice Cart */}
        <AppCard className="lg:col-span-5 space-y-4 border-[#C9A227]/60 sticky top-20">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center">
                <ShoppingCart className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? 'الفاتورة الحالية' : 'Current Invoice'}
                </h2>
                <span className="text-[11px] text-slate-500 font-num">
                  {isAr ? `${enrichedCart.length} صنف` : `${enrichedCart.length} line(s)`}
                </span>
              </div>
            </div>

            {enrichedCart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setStockErrorBanner(null);
                }}
                className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
              >
                {isAr ? 'تفريغ السلة' : 'Clear'}
              </button>
            )}
          </div>

          {/* Price Tier Selector */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {isAr ? 'التسعيرة:' : 'Price Tier:'}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'RETAIL', labelAr: 'تجزئة', labelEn: 'Retail' },
                  { id: 'WHOLESALE', labelAr: 'جملة', labelEn: 'Wholesale' },
                  { id: 'SPECIAL', labelAr: 'خاص', labelEn: 'Special' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPriceTier(t.id)}
                  className={`min-h-[34px] px-2 py-1 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                    priceTier === t.id
                      ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                      : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {isAr ? t.labelAr : t.labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* Cart Items */}
          {enrichedCart.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              {isAr
                ? 'اضغط على أي صنف أو امسح الباركود لإضافته إلى الفاتورة'
                : 'Tap any item or scan barcode to add'}
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[320px] overflow-y-auto pe-1">
              {enrichedCart.map((line) => {
                const overStock = line.neededBase > line.item.quantity;
                return (
                  <div
                    key={line.lineId}
                    className={`p-3 rounded-xl border space-y-2 ${
                      overStock
                        ? 'border-red-400 bg-red-50/70 dark:bg-red-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {line.item.name}
                        </div>
                        <div className="text-[11px] font-num text-slate-500 dark:text-slate-400">
                          {isAr ? 'سعر الوحدة: ' : 'Unit: '}
                          <span dir="ltr">
                            {formatMinorAmount(line.unitPriceMinor, displayCurrency, lang)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeCartLine(line.lineId)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-100 dark:hover:bg-red-950/60 cursor-pointer shrink-0"
                        aria-label={isAr ? 'حذف السطر' : 'Remove line'}
                        title={isAr ? 'حذف السطر' : 'Remove line'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {/* Unit Selector */}
                      <select
                        value={line.unit}
                        onChange={(e) =>
                          updateCartLine(line.lineId, {
                            unit: e.target.value as SaleUnit,
                          })
                        }
                        className="min-h-[32px] px-2 py-1 text-xs font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        {(Object.keys(SALE_UNIT_CONFIG) as SaleUnit[]).map((u) => (
                          <option key={u} value={u}>
                            {isAr ? SALE_UNIT_CONFIG[u].labelAr : SALE_UNIT_CONFIG[u].labelEn}
                          </option>
                        ))}
                      </select>

                      {/* Quantity + - */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            line.quantity <= 1
                              ? removeCartLine(line.lineId)
                              : updateCartLine(line.lineId, {
                                  quantity: Math.max(1, line.quantity - 1),
                                })
                          }
                          className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={String(line.quantity)}
                          onChange={(e) => {
                            const val = Number(normalizeArabicDigits(e.target.value));
                            if (Number.isFinite(val) && val > 0) {
                              updateCartLine(line.lineId, { quantity: val });
                            }
                          }}
                          className="w-12 h-7 text-center text-xs font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateCartLine(line.lineId, { quantity: line.quantity + 1 })
                          }
                          className="w-7 h-7 rounded-lg bg-[#0B3D2E] text-white flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Line Total */}
                      <div
                        dir="ltr"
                        className="text-xs font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]"
                      >
                        {formatMinorAmount(line.lineTotalMinor, displayCurrency, lang)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Customer Selector */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {isAr ? 'الزبون:' : 'Customer:'}
            </label>
            <div className="flex items-center gap-2">
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="flex-1 min-h-[38px] px-3 py-1.5 text-xs font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              >
                <option value="WALK_IN">
                  {isAr ? 'زبون نقدي (افتراضي)' : 'Walk-in Cash Customer'}
                </option>
                {allCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
              <AppButton
                size="sm"
                variant="outline"
                icon={<UserPlus className="w-3.5 h-3.5" />}
                onClick={() => setNewCustomerOpen(true)}
                title={isAr ? 'إضافة زبون جديد' : 'Add customer'}
              >
                {isAr ? 'جديد' : 'New'}
              </AppButton>
            </div>
          </div>

          {/* Payment Method */}
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {isAr ? 'طريقة الدفع:' : 'Payment Method:'}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'CASH', labelAr: 'كاش', labelEn: 'Cash' },
                  { id: 'CREDIT', labelAr: 'آجل', labelEn: 'Credit' },
                  { id: 'CARD', labelAr: 'شبكة', labelEn: 'Card' },
                ] as const
              ).map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`min-h-[36px] px-2 py-1 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                    paymentMethod === pm.id
                      ? pm.id === 'CREDIT'
                        ? 'bg-amber-600 text-white border-amber-700'
                        : 'bg-[#0B3D2E] text-white border-[#C9A227]'
                      : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {isAr ? pm.labelAr : pm.labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* Discount & Totals */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300 font-semibold">
                {isAr ? 'الإجمالي قبل الخصم:' : 'Subtotal:'}
              </span>
              <span dir="ltr" className="font-num font-bold text-slate-900 dark:text-white">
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

          <AppButton
            fullWidth
            size="lg"
            variant="primary"
            icon={<CheckCircle2 className="w-5 h-5 text-[#C9A227]" />}
            onClick={handleCompleteSale}
          >
            {isAr ? 'إتمام البيع' : 'Complete Sale'}
          </AppButton>
        </AppCard>
      </div>

      {/* Quick Customer Modal */}
      <AppModal
        open={newCustomerOpen}
        onClose={() => setNewCustomerOpen(false)}
        title={isAr ? 'إضافة زبون جديد' : 'Add Customer'}
        size="md"
      >
        <form onSubmit={handleQuickAddCustomer} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'اسم الزبون *' : 'Customer Name *'}
            </label>
            <input
              type="text"
              autoFocus
              value={newCustName}
              onChange={(e) => setNewCustName(e.target.value)}
              placeholder={isAr ? 'الاسم الكامل للزبون' : 'Customer name'}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'رقم الهاتف / واتساب (اختياري)' : 'Phone / WhatsApp (Optional)'}
            </label>
            <input
              type="text"
              value={newCustPhone}
              onChange={(e) => setNewCustPhone(e.target.value)}
              placeholder="96777xxxxxxx"
              className="w-full min-h-[42px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <AppButton type="submit" fullWidth variant="primary">
              {isAr ? 'حفظ الزبون' : 'Save Customer'}
            </AppButton>
            <AppButton
              type="button"
              fullWidth
              variant="outline"
              onClick={() => setNewCustomerOpen(false)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Post-Sale Print & WhatsApp Modal */}
      <AppModal
        open={Boolean(completedInvoice)}
        onClose={() => setCompletedInvoice(null)}
        title={
          completedInvoice
            ? isAr
              ? `تم إتمام الفاتورة ${completedInvoice.invoiceNumber}`
              : `Invoice ${completedInvoice.invoiceNumber} Completed`
            : ''
        }
        size="md"
      >
        {completedInvoice && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/70 text-center space-y-1">
              <div className="text-xs text-[#E2C15A] font-bold">
                {completedInvoice.partyName || 'زبون نقدي'} ·{' '}
                {getPaymentMethodLabel(completedInvoice.paymentMethod, isAr)}
              </div>
              <div dir="ltr" className="text-2xl font-extrabold font-num">
                {formatMinorAmount(
                  completedInvoice.totalMinor,
                  completedInvoice.currency,
                  lang
                )}
              </div>
              {completedInvoice.paymentMethod === 'CREDIT' && (
                <div className="text-xs font-bold text-amber-300 pt-1">
                  تم تسجيل دين بقيمة{' '}
                  {formatMinorAmount(
                    completedInvoice.totalMinor,
                    completedInvoice.currency,
                    lang
                  )}{' '}
                  على الزبون
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <AppButton
                variant="primary"
                fullWidth
                icon={<Printer className="w-4 h-4 text-[#C9A227]" />}
                onClick={() => {
                  const ok = printSaleInvoice(completedInvoice, businessName, lang);
                  if (!ok) {
                    showToast(
                      isAr ? 'اسمح بفتح النوافذ المنبثقة للطباعة' : 'Allow popups',
                      'error'
                    );
                  }
                }}
              >
                {isAr ? 'طباعة الفاتورة' : 'Print Invoice'}
              </AppButton>

              <AppButton
                variant="success"
                fullWidth
                icon={<MessageCircle className="w-4 h-4" />}
                onClick={() =>
                  shareSaleInvoiceWhatsApp(completedInvoice, businessName, lang)
                }
              >
                {isAr ? 'إرسال واتساب' : 'Send WhatsApp'}
              </AppButton>
            </div>

            <AppButton
              variant="outline"
              fullWidth
              onClick={() => setCompletedInvoice(null)}
            >
              {isAr ? 'فاتورة جديدة' : 'New Customer Invoice'}
            </AppButton>
          </div>
        )}
      </AppModal>

      {/* Camera Barcode Scanner for POS auto-add */}
      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        language={lang}
        onDetected={(code) => {
          const matched = items.find(
            (i) => i.barcode && i.barcode.toLowerCase() === code.toLowerCase()
          );
          if (!matched) {
            showToast(
              isAr ? `لا يوجد صنف بالباركود: ${code}` : `No item with barcode: ${code}`,
              'error'
            );
            return;
          }
          if (matched.archived) {
            showToast(
              isAr
                ? `الصنف "${matched.name}" موقوف حالياً ولا يظهر في البيع`
                : `Item "${matched.name}" is stopped`,
              'error'
            );
            return;
          }
          addItemToCart(matched);
          showToast(
            isAr ? `تمت إضافة: ${matched.name}` : `Added: ${matched.name}`,
            'success'
          );
        }}
      />
    </div>
  );
};
