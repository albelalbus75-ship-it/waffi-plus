import { useEffect, useState } from 'react';
import { Currency } from '../../domain/model/types';
import {
  AccountingJournalEntry,
  AdjustmentReason,
  AnnualStocktakeSummary,
  CashMovementRecord,
  CategoryIconName,
  DiscountMode,
  ErpInvoice,
  ErpInvoiceLine,
  ErpParty,
  ErpSnapshot,
  InventoryAdjustment,
  InventoryCategory,
  InventoryCurrencySettings,
  InventoryItem,
  ItemMovementEntry,
  JournalSource,
  OpeningBalanceEntry,
  OpeningBalanceState,
  PartyPaymentRecord,
  PriceTier,
  PurchaseReturnRecord,
  SALE_UNIT_CONFIG,
  SalePaymentMethod,
  SaleUnit,
  SalesReturnRecord,
  StocktakeLine,
  StocktakeRecord,
  StocktakeType,
} from '../../domain/model/erpTypes';
import { getTodayIsoDate } from '../../core/formatting/formatters';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';

export const ERP_STORAGE_KEYS = {
  items: 'waffi_plus_items_v1',
  categories: 'waffi_plus_categories_v1',
  currencySettings: 'waffi_plus_inventory_currency_v1',
  openingBalances: 'waffi_plus_opening_balances_v1',
  adjustments: 'waffi_plus_adjustments_v1',
  stocktakes: 'waffi_plus_stocktakes_v1',
  journalEntries: 'waffi_plus_journal_entries_v1',
  invoices: 'waffi_plus_invoices_v1',
  salesReturns: 'waffi_plus_sales_returns_v1',
  purchaseReturns: 'waffi_plus_purchase_returns_v1',
  cashMovements: 'waffi_plus_cash_movements_v1',
  partyPayments: 'waffi_plus_party_payments_v1',
  suppliers: 'waffi_plus_suppliers_v1',
  customers: 'waffi_plus_customers_v1',
} as const;

type Listener = (snapshot: ErpSnapshot) => void;
const listeners = new Set<Listener>();

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readArray<T>(key: string): T[] {
  const parsed = readJson<unknown>(key, []);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

function writeJson<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `تعذر الحفظ في التخزين المحلي: ${err.message}`
        : 'تعذر الحفظ في التخزين المحلي'
    );
  }
}

export function createDefaultCurrencySettings(): InventoryCurrencySettings {
  return {
    primaryCurrency: Currency.YER,
    secondaryCurrencies: [Currency.SAR, Currency.USD],
    exchangeRates: {
      [Currency.YER]: 1,
      [Currency.SAR]: 140,
      [Currency.USD]: 530,
    },
    updatedAt: new Date().toISOString(),
  };
}

function createDefaultCategories(): InventoryCategory[] {
  const now = new Date().toISOString();
  const seeds: Array<{ name: string; icon: CategoryIconName; color: string }> = [
    { name: 'جوالات', icon: 'smartphone', color: '#0B3D2E' },
    { name: 'اكسسوارات', icon: 'sparkles', color: '#C9A227' },
    { name: 'شواحن', icon: 'plug', color: '#0284C7' },
    { name: 'كيابل', icon: 'cable', color: '#7C3AED' },
    { name: 'سماعات', icon: 'headphones', color: '#059669' },
  ];
  return seeds.map((seed, idx) => ({
    id: `cat_default_${idx + 1}`,
    name: seed.name,
    icon: seed.icon,
    color: seed.color,
    createdAt: now,
    updatedAt: now,
  }));
}

function ensureCategoriesInitialized(): InventoryCategory[] {
  if (typeof window === 'undefined') return createDefaultCategories();
  const raw = window.localStorage.getItem(ERP_STORAGE_KEYS.categories);
  if (raw === null) {
    const defaults = createDefaultCategories();
    writeJson(ERP_STORAGE_KEYS.categories, defaults);
    return defaults;
  }
  return readArray<InventoryCategory>(ERP_STORAGE_KEYS.categories);
}

function ensureCurrencySettingsInitialized(): InventoryCurrencySettings {
  const defaults = createDefaultCurrencySettings();
  if (typeof window === 'undefined') return defaults;
  const raw = window.localStorage.getItem(ERP_STORAGE_KEYS.currencySettings);
  if (!raw) {
    writeJson(ERP_STORAGE_KEYS.currencySettings, defaults);
    return defaults;
  }
  const parsed = readJson<Partial<InventoryCurrencySettings>>(ERP_STORAGE_KEYS.currencySettings, defaults);
  const primary = parsed.primaryCurrency ?? Currency.YER;
  const secondary = Array.isArray(parsed.secondaryCurrencies)
    ? parsed.secondaryCurrencies.filter((c) => c !== primary)
    : [Currency.SAR, Currency.USD].filter((c) => c !== primary);
  return {
    primaryCurrency: primary,
    secondaryCurrencies: secondary,
    exchangeRates: {
      ...defaults.exchangeRates,
      ...(parsed.exchangeRates ?? {}),
      [primary]: 1,
    },
    updatedAt: parsed.updatedAt ?? defaults.updatedAt,
  };
}

function normalizeItem(raw: InventoryItem): InventoryItem {
  return {
    ...raw,
    unit: raw.unit?.trim() || 'حبة',
    wholesalePriceMinor: raw.wholesalePriceMinor ?? raw.salePriceMinor,
    specialPriceMinor: raw.specialPriceMinor ?? raw.salePriceMinor,
  };
}

function getOpeningBalancesState(): OpeningBalanceState {
  const fallback: OpeningBalanceState = {
    openingDate: getTodayIsoDate(),
    locked: false,
    entries: [],
  };
  const stored = readJson<Partial<OpeningBalanceState>>(ERP_STORAGE_KEYS.openingBalances, fallback);
  return {
    openingDate: stored.openingDate || fallback.openingDate,
    locked: Boolean(stored.locked),
    lockedAt: stored.lockedAt,
    lockedBy: stored.lockedBy,
    entries: Array.isArray(stored.entries) ? stored.entries : [],
  };
}

export function getErpSnapshot(): ErpSnapshot {
  return {
    items: readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem),
    categories: ensureCategoriesInitialized(),
    currencySettings: ensureCurrencySettingsInitialized(),
    openingBalances: getOpeningBalancesState(),
    adjustments: readArray<InventoryAdjustment>(ERP_STORAGE_KEYS.adjustments),
    stocktakes: readArray<StocktakeRecord>(ERP_STORAGE_KEYS.stocktakes),
    journalEntries: readArray<AccountingJournalEntry>(ERP_STORAGE_KEYS.journalEntries),
    invoices: readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices),
    salesReturns: readArray<SalesReturnRecord>(ERP_STORAGE_KEYS.salesReturns),
    purchaseReturns: readArray<PurchaseReturnRecord>(ERP_STORAGE_KEYS.purchaseReturns),
    cashMovements: readArray<CashMovementRecord>(ERP_STORAGE_KEYS.cashMovements),
    partyPayments: readArray<PartyPaymentRecord>(ERP_STORAGE_KEYS.partyPayments),
    suppliers: readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers),
    customers: readArray<ErpParty>(ERP_STORAGE_KEYS.customers),
  };
}

export function refreshErpListeners(): void {
  notifyListeners();
}

function notifyListeners(): void {
  const snap = getErpSnapshot();
  listeners.forEach((listener) => listener(snap));
}

if (typeof window !== 'undefined') {
  const watchedKeys = new Set<string>(Object.values(ERP_STORAGE_KEYS));
  window.addEventListener('storage', (event) => {
    if (event.key && watchedKeys.has(event.key)) {
      notifyListeners();
    }
  });
}

export function useErpData(): ErpSnapshot {
  const [snapshot, setSnapshot] = useState<ErpSnapshot>(() => getErpSnapshot());

  useEffect(() => {
    const listener: Listener = (next) => setSnapshot(next);
    listeners.add(listener);
    setSnapshot(getErpSnapshot());
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return snapshot;
}

/* ============================================================================
 * 1. Inventory Currency Settings
 * ==========================================================================*/
export function saveCurrencySettings(input: {
  primaryCurrency: Currency;
  secondaryCurrencies: Currency[];
  exchangeRates: Record<Currency, number>;
}): InventoryCurrencySettings {
  const nextSecondary = Array.from(
    new Set(input.secondaryCurrencies.filter((c) => c !== input.primaryCurrency))
  );
  const nextRates: Record<Currency, number> = {
    [Currency.YER]: Math.max(0.0001, Number(input.exchangeRates[Currency.YER]) || 1),
    [Currency.SAR]: Math.max(0.0001, Number(input.exchangeRates[Currency.SAR]) || 1),
    [Currency.USD]: Math.max(0.0001, Number(input.exchangeRates[Currency.USD]) || 1),
    [input.primaryCurrency]: 1,
  };
  const saved: InventoryCurrencySettings = {
    primaryCurrency: input.primaryCurrency,
    secondaryCurrencies: nextSecondary,
    exchangeRates: nextRates,
    updatedAt: new Date().toISOString(),
  };
  writeJson(ERP_STORAGE_KEYS.currencySettings, saved);
  notifyListeners();
  return saved;
}

/* ============================================================================
 * 2. Categories
 * ==========================================================================*/
export function saveInventoryCategory(input: {
  id?: string;
  name: string;
  color: string;
  icon: CategoryIconName;
}): InventoryCategory {
  const trimmed = input.name.trim();
  if (!trimmed) throw new Error('اسم التصنيف مطلوب.');

  const categories = ensureCategoriesInitialized();
  const now = new Date().toISOString();
  const idx = input.id ? categories.findIndex((c) => c.id === input.id) : -1;

  const saved: InventoryCategory =
    idx >= 0
      ? {
          ...categories[idx],
          name: trimmed,
          color: input.color,
          icon: input.icon,
          updatedAt: now,
        }
      : {
          id: createId('cat'),
          name: trimmed,
          color: input.color,
          icon: input.icon,
          createdAt: now,
          updatedAt: now,
        };

  const next =
    idx >= 0 ? categories.map((c, i) => (i === idx ? saved : c)) : [saved, ...categories];
  writeJson(ERP_STORAGE_KEYS.categories, next);
  notifyListeners();
  return saved;
}

export function deleteInventoryCategory(categoryId: string): void {
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items);
  const linkedCount = items.filter((item) => item.categoryId === categoryId).length;
  if (linkedCount > 0) {
    throw new Error(
      `لا يمكن حذف التصنيف، يوجد ${linkedCount} أصناف مرتبطة به`
    );
  }
  const categories = ensureCategoriesInitialized().filter((c) => c.id !== categoryId);
  writeJson(ERP_STORAGE_KEYS.categories, categories);
  notifyListeners();
}

/* ============================================================================
 * 3 & 4. Items & 4-Tier Pricing + Bulk Category Pricing
 * ==========================================================================*/
export interface SaveInventoryItemInput {
  id?: string;
  name: string;
  barcode?: string;
  categoryId?: string;
  unit?: string;
  imageDataUrl?: string;
  quantity: number;
  purchasePriceMinor: number;
  wholesalePriceMinor?: number;
  salePriceMinor: number;
  specialPriceMinor?: number;
  currency: Currency;
  notes?: string;
}

export function saveInventoryItem(input: SaveInventoryItemInput): InventoryItem {
  const now = new Date().toISOString();
  const trimmedName = input.name.trim();
  if (!trimmedName) throw new Error('اسم الصنف مطلوب.');
  if (!Number.isFinite(input.quantity) || input.quantity < 0) {
    throw new Error('الكمية يجب أن تكون رقماً غير سالب.');
  }
  if (!Number.isFinite(input.purchasePriceMinor) || input.purchasePriceMinor < 0) {
    throw new Error('سعر الشراء يجب أن يكون قيمة غير سالبة.');
  }
  if (!Number.isFinite(input.salePriceMinor) || input.salePriceMinor < 0) {
    throw new Error('سعر البيع يجب أن يكون قيمة غير سالبة.');
  }

  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const existingIdx = input.id ? items.findIndex((i) => i.id === input.id) : -1;

  const retail = Math.round(input.salePriceMinor);
  const wholesale =
    input.wholesalePriceMinor !== undefined ? Math.round(input.wholesalePriceMinor) : retail;
  const special =
    input.specialPriceMinor !== undefined ? Math.round(input.specialPriceMinor) : retail;

  const saved: InventoryItem =
    existingIdx >= 0
      ? {
          ...items[existingIdx],
          name: trimmedName,
          barcode: input.barcode?.trim() || undefined,
          categoryId: input.categoryId || undefined,
          unit: input.unit?.trim() || 'حبة',
          imageDataUrl: input.imageDataUrl,
          quantity: Math.round(input.quantity * 100) / 100,
          purchasePriceMinor: Math.round(input.purchasePriceMinor),
          wholesalePriceMinor: wholesale,
          salePriceMinor: retail,
          specialPriceMinor: special,
          currency: input.currency,
          notes: input.notes?.trim() || undefined,
          updatedAt: now,
        }
      : {
          id: createId('item'),
          name: trimmedName,
          barcode: input.barcode?.trim() || undefined,
          categoryId: input.categoryId || undefined,
          unit: input.unit?.trim() || 'حبة',
          imageDataUrl: input.imageDataUrl,
          quantity: Math.round(input.quantity * 100) / 100,
          purchasePriceMinor: Math.round(input.purchasePriceMinor),
          wholesalePriceMinor: wholesale,
          salePriceMinor: retail,
          specialPriceMinor: special,
          currency: input.currency,
          notes: input.notes?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };

  const nextItems =
    existingIdx >= 0
      ? items.map((item, idx) => (idx === existingIdx ? saved : item))
      : [saved, ...items];

  writeJson(ERP_STORAGE_KEYS.items, nextItems);
  notifyListeners();
  return saved;
}

export function getItemMovements(itemId: string, snap?: ErpSnapshot): ItemMovementEntry[] {
  const data = snap ?? getErpSnapshot();
  const movements: ItemMovementEntry[] = [];

  // Opening balance
  const openEntry = data.openingBalances.entries.find((e) => e.itemId === itemId);
  if (openEntry && (data.openingBalances.locked || openEntry.quantity > 0)) {
    movements.push({
      id: `mov_open_${itemId}`,
      date: data.openingBalances.openingDate,
      type: 'OPENING_BALANCE',
      labelAr: 'رصيد افتتاحي',
      reference: data.openingBalances.locked ? 'مثبت' : 'مسودة',
      qtyDelta: openEntry.quantity,
    });
  }

  // Sales & Purchases Invoices
  for (const inv of data.invoices) {
    for (const line of inv.items) {
      if (line.itemId !== itemId) continue;
      const mult =
        line.unitMultiplier ?? (line.unit ? SALE_UNIT_CONFIG[line.unit].multiplier : 1);
      const baseQty = Math.round(line.quantity * mult * 100) / 100;
      if (inv.type === 'SALE') {
        movements.push({
          id: `mov_inv_${inv.id}_${itemId}`,
          date: inv.date,
          type: 'SALE',
          labelAr: 'فاتورة مبيعات',
          reference: `${inv.invoiceNumber} (${inv.partyName || 'زبون نقدي'})`,
          qtyDelta: -baseQty,
        });
        if (inv.status === 'CANCELLED') {
          const unreturned = Math.max(0, line.quantity - (line.returnedQty ?? 0));
          movements.push({
            id: `mov_invc_${inv.id}_${itemId}`,
            date: inv.cancelledAt?.slice(0, 10) ?? inv.date,
            type: 'SALE_CANCEL',
            labelAr: 'إلغاء فاتورة مبيعات',
            reference: inv.invoiceNumber,
            qtyDelta: Math.round(unreturned * mult * 100) / 100,
          });
        }
      } else if (inv.type === 'PURCHASE') {
        movements.push({
          id: `mov_pur_${inv.id}_${itemId}`,
          date: inv.date,
          type: 'PURCHASE',
          labelAr: 'فاتورة مشتريات',
          reference: `${inv.invoiceNumber} (${inv.partyName || 'مورد'})`,
          qtyDelta: baseQty,
        });
        if (inv.status === 'CANCELLED') {
          const unreturned = Math.max(0, line.quantity - (line.returnedQty ?? 0));
          movements.push({
            id: `mov_purc_${inv.id}_${itemId}`,
            date: inv.cancelledAt?.slice(0, 10) ?? inv.date,
            type: 'PURCHASE_CANCEL',
            labelAr: 'إلغاء فاتورة مشتريات',
            reference: inv.invoiceNumber,
            qtyDelta: -Math.round(unreturned * mult * 100) / 100,
          });
        }
      }
    }
  }

  // Sales returns
  for (const ret of data.salesReturns) {
    if (ret.itemId !== itemId) continue;
    movements.push({
      id: `mov_sret_${ret.id}`,
      date: ret.date,
      type: 'SALE_RETURN',
      labelAr: 'مرتجع مبيعات',
      reference: `${ret.returnNumber} (${ret.invoiceNumber})`,
      qtyDelta: ret.baseQtyRestored,
      notes: ret.notes,
    });
  }

  // Purchase returns
  for (const ret of data.purchaseReturns) {
    if (ret.itemId !== itemId) continue;
    movements.push({
      id: `mov_pret_${ret.id}`,
      date: ret.date,
      type: 'PURCHASE_RETURN',
      labelAr: 'مرتجع مشتريات',
      reference: `${ret.returnNumber} (${ret.invoiceNumber})`,
      qtyDelta: -ret.baseQtyDeducted,
      notes: ret.notes,
    });
  }

  // Adjustments
  for (const adj of data.adjustments) {
    if (adj.itemId !== itemId) continue;
    movements.push({
      id: `mov_adj_${adj.id}`,
      date: adj.date,
      type: 'ADJUSTMENT',
      labelAr: 'تسوية مخزون',
      reference: REASON_LABELS[adj.reason],
      qtyDelta: adj.differenceQty,
      notes: adj.notes,
    });
  }

  // Stocktakes
  for (const stk of data.stocktakes) {
    const line = stk.lines.find((l) => l.itemId === itemId);
    if (!line) continue;
    movements.push({
      id: `mov_stk_${stk.id}_${itemId}`,
      date: stk.date,
      type: 'STOCKTAKE',
      labelAr: stk.type === 'ANNUAL' ? 'جرد سنوي' : 'جرد يومي',
      reference: `الفعلي: ${line.actualQty}`,
      qtyDelta: line.differenceQty,
    });
  }

  return movements.sort((a, b) => b.date.localeCompare(a.date));
}

export function toggleItemArchived(itemId: string): InventoryItem {
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const idx = items.findIndex((i) => i.id === itemId);
  if (idx < 0) throw new Error('الصنف غير موجود.');
  const updated: InventoryItem = {
    ...items[idx],
    archived: !items[idx].archived,
    updatedAt: new Date().toISOString(),
  };
  writeJson(
    ERP_STORAGE_KEYS.items,
    items.map((it, i) => (i === idx ? updated : it))
  );
  notifyListeners();
  return updated;
}

export function deleteInventoryItem(itemId: string): void {
  const movements = getItemMovements(itemId);
  if (movements.length > 0) {
    throw new Error(
      `لا يمكن حذف الصنف نهائياً لوجود ${movements.length} حركة مرتبطة به. يمكنك إيقاف الصنف بدلاً من حذفه.`
    );
  }
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).filter(
    (item) => item.id !== itemId
  );
  writeJson(ERP_STORAGE_KEYS.items, items);
  notifyListeners();
}

export type PriceTierTarget = 'purchase' | 'wholesale' | 'retail' | 'special';

export function bulkUpdateCategoryPrices(input: {
  categoryId: string | 'ALL';
  percentDelta: number;
  targets: PriceTierTarget[];
}): number {
  if (!Number.isFinite(input.percentDelta) || input.percentDelta === 0) {
    throw new Error('أدخل نسبة مئوية غير صفرية.');
  }
  if (input.targets.length === 0) {
    throw new Error('اختر سعراً واحداً على الأقل للتعديل.');
  }

  const multiplier = 1 + input.percentDelta / 100;
  if (multiplier < 0) {
    throw new Error('نسبة الخصم لا يمكن أن تتجاوز 100%.');
  }

  const now = new Date().toISOString();
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  let updatedCount = 0;

  const nextItems = items.map((item) => {
    const matchesCategory =
      input.categoryId === 'ALL' || item.categoryId === input.categoryId;
    if (!matchesCategory) return item;

    updatedCount += 1;
    const scale = (val: number) => Math.max(0, Math.round(val * multiplier));
    return {
      ...item,
      purchasePriceMinor: input.targets.includes('purchase')
        ? scale(item.purchasePriceMinor)
        : item.purchasePriceMinor,
      wholesalePriceMinor: input.targets.includes('wholesale')
        ? scale(item.wholesalePriceMinor ?? item.salePriceMinor)
        : item.wholesalePriceMinor ?? item.salePriceMinor,
      salePriceMinor: input.targets.includes('retail')
        ? scale(item.salePriceMinor)
        : item.salePriceMinor,
      specialPriceMinor: input.targets.includes('special')
        ? scale(item.specialPriceMinor ?? item.salePriceMinor)
        : item.specialPriceMinor ?? item.salePriceMinor,
      updatedAt: now,
    };
  });

  writeJson(ERP_STORAGE_KEYS.items, nextItems);
  notifyListeners();
  return updatedCount;
}

/* ============================================================================
 * Journal Entry Helper (Automatic Accounting Entries)
 * ==========================================================================*/
function appendJournalEntry(input: {
  date: string;
  source: JournalSource;
  referenceId: string;
  description: string;
  debitAccount: string;
  creditAccount: string;
  amountMinor: number;
  currency: Currency;
  userName: string;
}): AccountingJournalEntry {
  const existing = readArray<AccountingJournalEntry>(ERP_STORAGE_KEYS.journalEntries);
  const nextNumber = `JE-${1001 + existing.length}`;
  const entry: AccountingJournalEntry = {
    id: createId('je'),
    entryNumber: nextNumber,
    date: input.date,
    source: input.source,
    referenceId: input.referenceId,
    description: input.description,
    debitAccount: input.debitAccount,
    creditAccount: input.creditAccount,
    amountMinor: Math.abs(Math.round(input.amountMinor)),
    currency: input.currency,
    userName: input.userName,
    createdAt: new Date().toISOString(),
  };
  writeJson(ERP_STORAGE_KEYS.journalEntries, [entry, ...existing]);
  return entry;
}

/* ============================================================================
 * 5. Opening Balances
 * ==========================================================================*/
export function saveOpeningBalancesDraft(input: {
  openingDate: string;
  entries: OpeningBalanceEntry[];
}): OpeningBalanceState {
  const current = getOpeningBalancesState();
  if (current.locked) {
    throw new Error('الأرصدة الافتتاحية مثبتة ومقفلة بالفعل.');
  }
  const next: OpeningBalanceState = {
    openingDate: input.openingDate || getTodayIsoDate(),
    locked: false,
    entries: input.entries,
  };
  writeJson(ERP_STORAGE_KEYS.openingBalances, next);
  notifyListeners();
  return next;
}

export function lockOpeningBalances(input: {
  openingDate: string;
  entries: OpeningBalanceEntry[];
  userName: string;
}): OpeningBalanceState {
  const current = getOpeningBalancesState();
  if (current.locked) {
    throw new Error('الأرصدة الافتتاحية مثبتة بالفعل.');
  }

  const currencySettings = ensureCurrencySettingsInitialized();
  const primary = currencySettings.primaryCurrency;
  const now = new Date().toISOString();
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const entryMap = new Map(input.entries.map((e) => [e.itemId, e]));

  // Sync opening quantities & unit costs into Inventory items (does NOT count as purchases)
  const nextItems = items.map((item) => {
    const entry = entryMap.get(item.id);
    if (!entry) return item;
    return {
      ...item,
      quantity: Math.max(0, Math.round(entry.quantity * 100) / 100),
      purchasePriceMinor: Math.max(0, Math.round(entry.unitCostMinor)),
      updatedAt: now,
    };
  });
  writeJson(ERP_STORAGE_KEYS.items, nextItems);

  const normalizedEntries: OpeningBalanceEntry[] = input.entries.map((e) => ({
    ...e,
    quantity: Math.max(0, Math.round(e.quantity * 100) / 100),
    unitCostMinor: Math.max(0, Math.round(e.unitCostMinor)),
    totalValueMinor: Math.round(e.quantity * e.unitCostMinor),
  }));

  const lockedState: OpeningBalanceState = {
    openingDate: input.openingDate || getTodayIsoDate(),
    locked: true,
    lockedAt: now,
    lockedBy: input.userName,
    entries: normalizedEntries,
  };
  writeJson(ERP_STORAGE_KEYS.openingBalances, lockedState);

  const totalInPrimaryMinor = normalizedEntries.reduce(
    (sum, e) => sum + convertMinorBySettings(e.totalValueMinor, e.currency, primary, currencySettings),
    0
  );

  if (totalInPrimaryMinor > 0) {
    appendJournalEntry({
      date: lockedState.openingDate,
      source: 'OPENING_BALANCE',
      referenceId: 'opening_balance',
      description: `قيد إثبات الأرصدة الافتتاحية للمخزون بتاريخ ${lockedState.openingDate} (${normalizedEntries.length} صنف)`,
      debitAccount: 'حـ/ المخزون (بضاعة أول المدة)',
      creditAccount: 'حـ/ رأس المال / الأرصدة الافتتاحية',
      amountMinor: totalInPrimaryMinor,
      currency: primary,
      userName: input.userName,
    });
  }

  notifyListeners();
  return lockedState;
}

/* ============================================================================
 * 6. Inventory Adjustment (التسوية + تعديل المخزون + قيد محاسبي تلقائي)
 * ==========================================================================*/
const REASON_LABELS: Record<AdjustmentReason, string> = {
  DAMAGE: 'تلف',
  LOSS: 'ضياع',
  ENTRY_ERROR: 'خطأ إدخال',
};

export function recordInventoryAdjustment(input: {
  itemId: string;
  actualQty: number;
  reason: AdjustmentReason;
  date: string;
  userName: string;
  notes?: string;
}): InventoryAdjustment {
  if (!Number.isFinite(input.actualQty) || input.actualQty < 0) {
    throw new Error('الكمية الفعلية يجب أن تكون 0 أو أكبر.');
  }

  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const idx = items.findIndex((i) => i.id === input.itemId);
  if (idx < 0) throw new Error('الصنف غير موجود.');

  const item = items[idx];
  const systemQty = item.quantity;
  const actualQty = Math.round(input.actualQty * 100) / 100;
  const differenceQty = Math.round((actualQty - systemQty) * 100) / 100;
  const differenceValueMinor = Math.round(differenceQty * item.purchasePriceMinor);
  const now = new Date().toISOString();

  // Auto-update inventory quantity
  const updatedItems = items.map((it, i) =>
    i === idx ? { ...it, quantity: actualQty, updatedAt: now } : it
  );
  writeJson(ERP_STORAGE_KEYS.items, updatedItems);

  const adjId = createId('adj');
  const reasonLabel = REASON_LABELS[input.reason];

  let journalEntryId: string | undefined;
  if (differenceValueMinor !== 0) {
    const isShortage = differenceQty < 0;
    const je = appendJournalEntry({
      date: input.date || getTodayIsoDate(),
      source: 'ADJUSTMENT',
      referenceId: adjId,
      description: `تسوية مخزون (${reasonLabel}) للصنف "${item.name}" — فرق ${differenceQty > 0 ? `+${differenceQty}` : differenceQty}`,
      debitAccount: isShortage
        ? `حـ/ خسائر وعجز المخزون (${reasonLabel})`
        : 'حـ/ المخزون',
      creditAccount: isShortage
        ? 'حـ/ المخزون'
        : `حـ/ فائض تسوية المخزون (${reasonLabel})`,
      amountMinor: Math.abs(differenceValueMinor),
      currency: item.currency,
      userName: input.userName,
    });
    journalEntryId = je.id;
  }

  const adjustment: InventoryAdjustment = {
    id: adjId,
    itemId: item.id,
    itemName: item.name,
    systemQty,
    actualQty,
    differenceQty,
    unitCostMinor: item.purchasePriceMinor,
    differenceValueMinor,
    currency: item.currency,
    reason: input.reason,
    notes: input.notes?.trim() || undefined,
    date: input.date || getTodayIsoDate(),
    userName: input.userName,
    journalEntryId,
    createdAt: now,
  };

  const existingAdj = readArray<InventoryAdjustment>(ERP_STORAGE_KEYS.adjustments);
  writeJson(ERP_STORAGE_KEYS.adjustments, [adjustment, ...existingAdj]);
  notifyListeners();
  return adjustment;
}

/* ============================================================================
 * 7. Daily & Annual Stocktake (اعتماد الجرد + تعديل المخزون + قيد محاسبي)
 * ==========================================================================*/
export function approveStocktake(input: {
  type: StocktakeType;
  date: string;
  year?: number;
  userName: string;
  displayCurrency: Currency;
  countedQuantities: Record<string, number>;
  annualSummary?: AnnualStocktakeSummary;
}): StocktakeRecord {
  const currencySettings = ensureCurrencySettingsInitialized();
  const primary = currencySettings.primaryCurrency;
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const now = new Date().toISOString();

  const lines: StocktakeLine[] = [];
  let totalSystemPrimary = 0;
  let totalActualPrimary = 0;
  let totalDiffPrimary = 0;
  let totalShortageAbsPrimary = 0;

  const updatedItems = items.map((item) => {
    const rawActual = input.countedQuantities[item.id];
    const actualQty =
      rawActual !== undefined && Number.isFinite(rawActual) && rawActual >= 0
        ? Math.round(rawActual * 100) / 100
        : item.quantity;
    const differenceQty = Math.round((actualQty - item.quantity) * 100) / 100;
    const matchStatus =
      differenceQty === 0 ? 'MATCHED' : differenceQty > 0 ? 'SURPLUS' : 'SHORTAGE';
    const diffValueMinor = Math.round(differenceQty * item.purchasePriceMinor);

    const sysPrimary = convertMinorBySettings(
      Math.round(item.quantity * item.purchasePriceMinor),
      item.currency,
      primary,
      currencySettings
    );
    const actPrimary = convertMinorBySettings(
      Math.round(actualQty * item.purchasePriceMinor),
      item.currency,
      primary,
      currencySettings
    );
    const diffPrimary = actPrimary - sysPrimary;

    totalSystemPrimary += sysPrimary;
    totalActualPrimary += actPrimary;
    totalDiffPrimary += diffPrimary;
    if (diffPrimary < 0) {
      totalShortageAbsPrimary += Math.abs(diffPrimary);
    }

    lines.push({
      itemId: item.id,
      itemName: item.name,
      barcode: item.barcode,
      systemQty: item.quantity,
      actualQty,
      differenceQty,
      matchStatus,
      unitCostMinor: item.purchasePriceMinor,
      differenceValueMinor: diffValueMinor,
      currency: item.currency,
    });

    return differenceQty !== 0 ? { ...item, quantity: actualQty, updatedAt: now } : item;
  });

  writeJson(ERP_STORAGE_KEYS.items, updatedItems);

  const shortageRatePercent =
    totalSystemPrimary > 0
      ? Math.round((totalShortageAbsPrimary / totalSystemPrimary) * 10000) / 100
      : 0;

  const totalSystemDisplay = convertMinorBySettings(
    totalSystemPrimary,
    primary,
    input.displayCurrency,
    currencySettings
  );
  const totalActualDisplay = convertMinorBySettings(
    totalActualPrimary,
    primary,
    input.displayCurrency,
    currencySettings
  );
  const totalDiffDisplay = totalActualDisplay - totalSystemDisplay;

  const stocktakeId = createId('stk');
  const record: StocktakeRecord = {
    id: stocktakeId,
    type: input.type,
    date: input.date || getTodayIsoDate(),
    year: input.year,
    userName: input.userName,
    displayCurrency: input.displayCurrency,
    lines,
    totalSystemValueMinor: totalSystemDisplay,
    totalActualValueMinor: totalActualDisplay,
    totalDifferenceValueMinor: totalDiffDisplay,
    shortageRatePercent,
    annualSummary: input.annualSummary,
    createdAt: now,
  };

  const existing = readArray<StocktakeRecord>(ERP_STORAGE_KEYS.stocktakes);
  writeJson(ERP_STORAGE_KEYS.stocktakes, [record, ...existing]);

  if (totalDiffPrimary !== 0) {
    const isShortage = totalDiffPrimary < 0;
    const label = input.type === 'ANNUAL' ? 'الجرد السنوي' : 'الجرد اليومي';
    appendJournalEntry({
      date: record.date,
      source: input.type === 'ANNUAL' ? 'ANNUAL_STOCKTAKE' : 'DAILY_STOCKTAKE',
      referenceId: stocktakeId,
      description: `قيد تسوية فروقات ${label} بتاريخ ${record.date}`,
      debitAccount: isShortage ? `حـ/ عجز ${label}` : 'حـ/ المخزون',
      creditAccount: isShortage ? 'حـ/ المخزون' : `حـ/ فائض ${label}`,
      amountMinor: Math.abs(totalDiffPrimary),
      currency: primary,
      userName: input.userName,
    });
  }

  notifyListeners();
  return record;
}

/* ============================================================================
 * 8. Customers & Sales (POS, Invoices, Cancellations, Returns)
 * ==========================================================================*/
export function saveCustomerParty(input: {
  id?: string;
  name: string;
  phone?: string;
  currency: Currency;
  ledgerAccountId?: string;
  archived?: boolean;
  notes?: string;
}): ErpParty {
  const trimmedName = input.name.trim();
  if (!trimmedName) throw new Error('اسم الزبون مطلوب.');

  const now = new Date().toISOString();
  const customers = readArray<ErpParty>(ERP_STORAGE_KEYS.customers);
  const idx = input.id ? customers.findIndex((c) => c.id === input.id) : -1;

  const saved: ErpParty =
    idx >= 0
      ? {
          ...customers[idx],
          name: trimmedName,
          phone: input.phone?.trim() || undefined,
          currency: input.currency,
          ledgerAccountId: input.ledgerAccountId ?? customers[idx].ledgerAccountId,
          archived: input.archived ?? customers[idx].archived,
          notes: input.notes?.trim() || undefined,
          updatedAt: now,
        }
      : {
          id: createId('cust'),
          kind: 'CUSTOMER',
          name: trimmedName,
          phone: input.phone?.trim() || undefined,
          debtMinor: 0,
          currency: input.currency,
          ledgerAccountId: input.ledgerAccountId,
          archived: false,
          notes: input.notes?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };

  const next =
    idx >= 0 ? customers.map((c, i) => (i === idx ? saved : c)) : [saved, ...customers];
  writeJson(ERP_STORAGE_KEYS.customers, next);
  notifyListeners();
  return saved;
}

export function toggleCustomerArchived(customerId: string): ErpParty {
  const customers = readArray<ErpParty>(ERP_STORAGE_KEYS.customers);
  const idx = customers.findIndex((c) => c.id === customerId);
  if (idx < 0) throw new Error('الزبون غير موجود.');
  const updated: ErpParty = {
    ...customers[idx],
    archived: !customers[idx].archived,
    updatedAt: new Date().toISOString(),
  };
  writeJson(
    ERP_STORAGE_KEYS.customers,
    customers.map((c, i) => (i === idx ? updated : c))
  );
  notifyListeners();
  return updated;
}

export function deleteCustomerParty(customerId: string): void {
  const customers = readArray<ErpParty>(ERP_STORAGE_KEYS.customers);
  const target = customers.find((c) => c.id === customerId);
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const linkedInvoices = invoices.filter(
    (inv) => inv.type === 'SALE' && inv.partyId === customerId
  ).length;
  if (linkedInvoices > 0 || (target && target.debtMinor > 0)) {
    throw new Error(
      `لا يمكن حذف الزبون لوجود رصيد أو فواتير مرتبطة به (${linkedInvoices} فاتورة). يمكنك إيقاف الزبون فقط.`
    );
  }
  writeJson(
    ERP_STORAGE_KEYS.customers,
    customers.filter((c) => c.id !== customerId)
  );
  notifyListeners();
}

export interface CompleteSaleInput {
  cartLines: Array<{
    itemId: string;
    unit: SaleUnit;
    quantity: number;
    unitPriceMinor: number;
  }>;
  priceTier: PriceTier;
  paymentMethod: SalePaymentMethod;
  discountMode: DiscountMode;
  discountValue: number;
  currency: Currency;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  date?: string;
  userName: string;
  notes?: string;
}

export function completeSaleInvoice(input: CompleteSaleInput): ErpInvoice {
  if (input.cartLines.length === 0) {
    throw new Error('الفاتورة فارغة، أضف صنفاً واحداً على الأقل.');
  }

  const currencySettings = ensureCurrencySettingsInitialized();
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const itemMap = new Map(items.map((i) => [i.id, i]));

  // Aggregate base quantity demand per item across cart lines
  const requiredByItem = new Map<string, number>();
  for (const line of input.cartLines) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      throw new Error('كمية الصنف يجب أن تكون أكبر من صفر.');
    }
    const mult = SALE_UNIT_CONFIG[line.unit].multiplier;
    const baseQty = Math.round(line.quantity * mult * 100) / 100;
    requiredByItem.set(line.itemId, (requiredByItem.get(line.itemId) ?? 0) + baseQty);
  }

  // Validate stock availability before mutating
  for (const [itemId, neededBase] of requiredByItem.entries()) {
    const item = itemMap.get(itemId);
    if (!item) throw new Error('أحد الأصناف المختارة غير موجود في المخزون.');
    if (neededBase > item.quantity) {
      throw new Error(
        `الكمية غير متوفرة، المتوفر ${item.quantity} فقط (${item.name})`
      );
    }
  }

  if (input.paymentMethod === 'CREDIT' && !input.customerId && !input.customerName?.trim()) {
    throw new Error('لإتمام البيع الآجل، يرجى اختيار زبون من قائمة الزبائن.');
  }

  const now = new Date().toISOString();
  const invoiceDate = input.date || getTodayIsoDate();

  let subtotalMinor = 0;
  let totalPurchaseCostMinor = 0;
  const invoiceLines: ErpInvoiceLine[] = input.cartLines.map((line) => {
    const item = itemMap.get(line.itemId)!;
    const mult = SALE_UNIT_CONFIG[line.unit].multiplier;
    const baseQtyDeducted = Math.round(line.quantity * mult * 100) / 100;
    const unitPriceMinor = Math.max(0, Math.round(line.unitPriceMinor));
    const unitPurchaseMinor = convertMinorBySettings(
      Math.round(item.purchasePriceMinor * mult),
      item.currency,
      input.currency,
      currencySettings
    );
    const lineTotalMinor = Math.round(line.quantity * unitPriceMinor);
    subtotalMinor += lineTotalMinor;
    totalPurchaseCostMinor += Math.round(line.quantity * unitPurchaseMinor);

    return {
      itemId: item.id,
      itemName: item.name,
      barcode: item.barcode,
      unit: line.unit,
      unitMultiplier: mult,
      quantity: Math.round(line.quantity * 100) / 100,
      baseQtyDeducted,
      unitPriceMinor,
      purchasePriceMinor: unitPurchaseMinor,
      lineTotalMinor,
      returnedQty: 0,
    };
  });

  const rawDiscountVal = Math.max(0, Number(input.discountValue) || 0);
  const discountMinor =
    input.discountMode === 'PERCENT'
      ? Math.min(subtotalMinor, Math.round((subtotalMinor * Math.min(100, rawDiscountVal)) / 100))
      : Math.min(subtotalMinor, Math.round(rawDiscountVal));

  const totalMinor = Math.max(0, subtotalMinor - discountMinor);
  const isCredit = input.paymentMethod === 'CREDIT';
  const paidMinor = isCredit ? 0 : totalMinor;
  const remainingMinor = isCredit ? totalMinor : 0;
  const profitMinor = totalMinor - totalPurchaseCostMinor;

  // Deduct stock quantities
  const updatedItems = items.map((item) => {
    const deduct = requiredByItem.get(item.id);
    if (!deduct) return item;
    return {
      ...item,
      quantity: Math.max(0, Math.round((item.quantity - deduct) * 100) / 100),
      updatedAt: now,
    };
  });
  writeJson(ERP_STORAGE_KEYS.items, updatedItems);

  const existingInvoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const saleCount = existingInvoices.filter((inv) => inv.type === 'SALE').length;
  const invoiceNumber = `SAL-${1001 + saleCount}`;
  const invoiceId = createId('inv');

  const resolvedPartyName = input.customerName?.trim() || 'زبون نقدي';
  const invoice: ErpInvoice = {
    id: invoiceId,
    invoiceNumber,
    type: 'SALE',
    partyId: input.customerId,
    partyName: resolvedPartyName,
    partyPhone: input.customerPhone?.trim() || undefined,
    sellerName: input.userName?.trim() || 'البائع',
    priceTier: input.priceTier,
    paymentMethod: input.paymentMethod,
    discountMode: input.discountMode,
    discountValue: rawDiscountVal,
    items: invoiceLines,
    subtotalMinor,
    discountMinor,
    totalMinor,
    paidMinor,
    remainingMinor,
    profitMinor,
    currency: input.currency,
    paymentStatus: isCredit ? 'CREDIT' : 'PAID',
    status: 'ACTIVE',
    date: invoiceDate,
    notes: input.notes?.trim() || undefined,
    createdAt: now,
  };

  writeJson(ERP_STORAGE_KEYS.invoices, [invoice, ...existingInvoices]);

  // Update customer debt if CREDIT
  if (isCredit && input.customerId && remainingMinor > 0) {
    const customers = readArray<ErpParty>(ERP_STORAGE_KEYS.customers);
    const updatedCustomers = customers.map((c) => {
      if (c.id !== input.customerId) return c;
      const addedDebtInCustCurr = convertMinorBySettings(
        remainingMinor,
        input.currency,
        c.currency,
        currencySettings
      );
      return {
        ...c,
        debtMinor: Math.round(c.debtMinor + addedDebtInCustCurr),
        updatedAt: now,
      };
    });
    writeJson(ERP_STORAGE_KEYS.customers, updatedCustomers);
  }

  // Record automatic accounting journal entry
  if (totalMinor > 0) {
    appendJournalEntry({
      date: invoiceDate,
      source: isCredit ? 'SALE_CREDIT' : 'SALE_CASH',
      referenceId: invoiceId,
      description: isCredit
        ? `فاتورة مبيعات آجلة ${invoiceNumber} للزبون "${resolvedPartyName}"`
        : `فاتورة مبيعات (${input.paymentMethod === 'CARD' ? 'شبكة' : 'كاش'}) ${invoiceNumber}`,
      debitAccount: isCredit
        ? `حـ/ الذمم المدينة - ${resolvedPartyName}`
        : input.paymentMethod === 'CARD'
        ? 'حـ/ البنك / الشبكة'
        : 'حـ/ الصندوق',
      creditAccount: 'حـ/ المبيعات',
      amountMinor: totalMinor,
      currency: input.currency,
      userName: input.userName,
    });
  }

  notifyListeners();
  return invoice;
}

export function cancelSaleInvoice(input: {
  invoiceId: string;
  userName: string;
}): ErpInvoice {
  const currencySettings = ensureCurrencySettingsInitialized();
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const invIdx = invoices.findIndex((inv) => inv.id === input.invoiceId);
  if (invIdx < 0) throw new Error('الفاتورة غير موجودة.');

  const inv = invoices[invIdx];
  if (inv.status === 'CANCELLED') {
    throw new Error('هذه الفاتورة ملغاة مسبقاً.');
  }

  const now = new Date().toISOString();
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const restoreByItem = new Map<string, number>();

  for (const line of inv.items) {
    const remainingQty = Math.max(0, line.quantity - (line.returnedQty ?? 0));
    if (remainingQty <= 0) continue;
    const mult = line.unitMultiplier ?? (line.unit ? SALE_UNIT_CONFIG[line.unit].multiplier : 1);
    const baseRestore = Math.round(remainingQty * mult * 100) / 100;
    restoreByItem.set(line.itemId, (restoreByItem.get(line.itemId) ?? 0) + baseRestore);
  }

  const updatedItems = items.map((item) => {
    const restore = restoreByItem.get(item.id);
    if (!restore) return item;
    return {
      ...item,
      quantity: Math.round((item.quantity + restore) * 100) / 100,
      updatedAt: now,
    };
  });
  writeJson(ERP_STORAGE_KEYS.items, updatedItems);

  // Reverse remaining credit debt on customer
  if (inv.partyId && inv.remainingMinor > 0) {
    const customers = readArray<ErpParty>(ERP_STORAGE_KEYS.customers);
    const updatedCustomers = customers.map((c) => {
      if (c.id !== inv.partyId) return c;
      const deductInCustCurr = convertMinorBySettings(
        inv.remainingMinor,
        inv.currency,
        c.currency,
        currencySettings
      );
      return {
        ...c,
        debtMinor: Math.max(0, Math.round(c.debtMinor - deductInCustCurr)),
        updatedAt: now,
      };
    });
    writeJson(ERP_STORAGE_KEYS.customers, updatedCustomers);
  }

  const cancelled: ErpInvoice = {
    ...inv,
    status: 'CANCELLED',
    cancelledAt: now,
  };
  const nextInvoices = invoices.map((x, idx) => (idx === invIdx ? cancelled : x));
  writeJson(ERP_STORAGE_KEYS.invoices, nextInvoices);

  if (inv.totalMinor > 0) {
    appendJournalEntry({
      date: getTodayIsoDate(),
      source: 'SALE_CANCEL',
      referenceId: inv.id,
      description: `إلغاء فاتورة مبيعات ${inv.invoiceNumber} وإرجاع البضاعة للمخزون`,
      debitAccount: 'حـ/ المبيعات (إلغاء)',
      creditAccount:
        inv.remainingMinor > 0
          ? `حـ/ الذمم المدينة - ${inv.partyName ?? 'الزبون'}`
          : 'حـ/ الصندوق',
      amountMinor: inv.totalMinor,
      currency: inv.currency,
      userName: input.userName,
    });
  }

  notifyListeners();
  return cancelled;
}

export function recordSalesReturn(input: {
  invoiceId: string;
  lineIndex: number;
  returnQty: number;
  date?: string;
  userName: string;
  notes?: string;
}): SalesReturnRecord {
  if (!Number.isFinite(input.returnQty) || input.returnQty <= 0) {
    throw new Error('كمية المرتجع يجب أن تكون أكبر من صفر.');
  }

  const currencySettings = ensureCurrencySettingsInitialized();
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const invIdx = invoices.findIndex((i) => i.id === input.invoiceId);
  if (invIdx < 0) throw new Error('الفاتورة غير موجودة.');

  const inv = invoices[invIdx];
  if (inv.status === 'CANCELLED') {
    throw new Error('لا يمكن عمل مرتجع لفاتورة ملغاة.');
  }

  const line = inv.items[input.lineIndex];
  if (!line) throw new Error('الصنف غير موجود في الفاتورة.');

  const alreadyReturned = line.returnedQty ?? 0;
  const maxReturnable = Math.round((line.quantity - alreadyReturned) * 100) / 100;
  const qtyToReturn = Math.round(input.returnQty * 100) / 100;

  if (qtyToReturn > maxReturnable) {
    throw new Error(`الكمية المتاحة للإرجاع من هذا الصنف هي ${maxReturnable} فقط.`);
  }

  const now = new Date().toISOString();
  const returnDate = input.date || getTodayIsoDate();
  const unit: SaleUnit = line.unit ?? 'PIECE';
  const mult = line.unitMultiplier ?? SALE_UNIT_CONFIG[unit].multiplier;
  const baseQtyRestored = Math.round(qtyToReturn * mult * 100) / 100;
  const refundTotalMinor = Math.round(qtyToReturn * line.unitPriceMinor);

  // Restore inventory stock
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const nextItems = items.map((item) =>
    item.id === line.itemId
      ? {
          ...item,
          quantity: Math.round((item.quantity + baseQtyRestored) * 100) / 100,
          updatedAt: now,
        }
      : item
  );
  writeJson(ERP_STORAGE_KEYS.items, nextItems);

  // Update invoice line & remaining balance
  const nextLines = inv.items.map((l, idx) =>
    idx === input.lineIndex
      ? { ...l, returnedQty: Math.round(((l.returnedQty ?? 0) + qtyToReturn) * 100) / 100 }
      : l
  );
  const nextRemaining = Math.max(0, inv.remainingMinor - refundTotalMinor);
  const nextInvoice: ErpInvoice = {
    ...inv,
    items: nextLines,
    remainingMinor: nextRemaining,
    paymentStatus: nextRemaining === 0 && inv.paidMinor > 0 ? 'PAID' : inv.paymentStatus,
  };
  writeJson(
    ERP_STORAGE_KEYS.invoices,
    invoices.map((x, idx) => (idx === invIdx ? nextInvoice : x))
  );

  // Deduct from customer debt if customer is linked
  if (inv.partyId && refundTotalMinor > 0) {
    const customers = readArray<ErpParty>(ERP_STORAGE_KEYS.customers);
    const updatedCustomers = customers.map((c) => {
      if (c.id !== inv.partyId) return c;
      const deductInCustCurr = convertMinorBySettings(
        refundTotalMinor,
        inv.currency,
        c.currency,
        currencySettings
      );
      return {
        ...c,
        debtMinor: Math.max(0, Math.round(c.debtMinor - deductInCustCurr)),
        updatedAt: now,
      };
    });
    writeJson(ERP_STORAGE_KEYS.customers, updatedCustomers);
  }

  const existingReturns = readArray<SalesReturnRecord>(ERP_STORAGE_KEYS.salesReturns);
  const returnNumber = `RET-${1001 + existingReturns.length}`;
  const returnId = createId('ret');

  const je = appendJournalEntry({
    date: returnDate,
    source: 'SALE_RETURN',
    referenceId: returnId,
    description: `مرتجع مبيعات ${returnNumber} من الفاتورة ${inv.invoiceNumber} — ${line.itemName} (${qtyToReturn})`,
    debitAccount: 'حـ/ مردودات المبيعات',
    creditAccount: inv.partyId
      ? `حـ/ الذمم المدينة - ${inv.partyName ?? 'الزبون'}`
      : 'حـ/ الصندوق',
    amountMinor: refundTotalMinor,
    currency: inv.currency,
    userName: input.userName,
  });

  const record: SalesReturnRecord = {
    id: returnId,
    returnNumber,
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    partyId: inv.partyId,
    partyName: inv.partyName,
    itemId: line.itemId,
    itemName: line.itemName,
    unit,
    unitMultiplier: mult,
    returnedQty: qtyToReturn,
    baseQtyRestored,
    unitPriceMinor: line.unitPriceMinor,
    refundTotalMinor,
    currency: inv.currency,
    date: returnDate,
    userName: input.userName,
    notes: input.notes?.trim() || undefined,
    journalEntryId: je.id,
    createdAt: now,
  };

  writeJson(ERP_STORAGE_KEYS.salesReturns, [record, ...existingReturns]);
  notifyListeners();
  return record;
}

/* ============================================================================
 * 9. Suppliers & Purchases (Invoices, Cancellations, Returns)
 * ==========================================================================*/
export function saveSupplierParty(input: {
  id?: string;
  name: string;
  phone?: string;
  currency: Currency;
  ledgerAccountId?: string;
  archived?: boolean;
  notes?: string;
}): ErpParty {
  const trimmedName = input.name.trim();
  if (!trimmedName) throw new Error('اسم المورد مطلوب.');

  const now = new Date().toISOString();
  const suppliers = readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers);
  const idx = input.id ? suppliers.findIndex((s) => s.id === input.id) : -1;

  const saved: ErpParty =
    idx >= 0
      ? {
          ...suppliers[idx],
          name: trimmedName,
          phone: input.phone?.trim() || undefined,
          currency: input.currency,
          ledgerAccountId: input.ledgerAccountId ?? suppliers[idx].ledgerAccountId,
          archived: input.archived ?? suppliers[idx].archived,
          notes: input.notes?.trim() || undefined,
          updatedAt: now,
        }
      : {
          id: createId('supp'),
          kind: 'SUPPLIER',
          name: trimmedName,
          phone: input.phone?.trim() || undefined,
          debtMinor: 0,
          currency: input.currency,
          ledgerAccountId: input.ledgerAccountId,
          archived: false,
          notes: input.notes?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };

  const next =
    idx >= 0 ? suppliers.map((s, i) => (i === idx ? saved : s)) : [saved, ...suppliers];
  writeJson(ERP_STORAGE_KEYS.suppliers, next);
  notifyListeners();
  return saved;
}

export function toggleSupplierArchived(supplierId: string): ErpParty {
  const suppliers = readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers);
  const idx = suppliers.findIndex((s) => s.id === supplierId);
  if (idx < 0) throw new Error('المورد غير موجود.');
  const updated: ErpParty = {
    ...suppliers[idx],
    archived: !suppliers[idx].archived,
    updatedAt: new Date().toISOString(),
  };
  writeJson(
    ERP_STORAGE_KEYS.suppliers,
    suppliers.map((s, i) => (i === idx ? updated : s))
  );
  notifyListeners();
  return updated;
}

export function deleteSupplierParty(supplierId: string): void {
  const suppliers = readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers);
  const target = suppliers.find((s) => s.id === supplierId);
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const linkedInvoices = invoices.filter(
    (inv) => inv.type === 'PURCHASE' && inv.partyId === supplierId
  ).length;
  if (linkedInvoices > 0 || (target && target.debtMinor > 0)) {
    throw new Error(
      `لا يمكن حذف المورد لوجود رصيد أو فواتير شراء مرتبطة به (${linkedInvoices} فاتورة). يمكنك إيقاف المورد فقط.`
    );
  }
  writeJson(
    ERP_STORAGE_KEYS.suppliers,
    suppliers.filter((s) => s.id !== supplierId)
  );
  notifyListeners();
}

export interface CompletePurchaseInput {
  cartLines: Array<{
    itemId: string;
    unit: SaleUnit;
    quantity: number;
    unitPurchasePriceMinor: number;
  }>;
  paymentMethod: 'CASH' | 'CREDIT';
  discountMode: DiscountMode;
  discountValue: number;
  currency: Currency;
  supplierId?: string;
  supplierName?: string;
  supplierPhone?: string;
  date?: string;
  userName: string;
  notes?: string;
}

export function completePurchaseInvoice(input: CompletePurchaseInput): ErpInvoice {
  if (input.cartLines.length === 0) {
    throw new Error('فاتورة الشراء فارغة، أضف صنفاً واحداً على الأقل.');
  }
  if (input.paymentMethod === 'CREDIT' && !input.supplierId && !input.supplierName?.trim()) {
    throw new Error('في الشراء الآجل يجب اختيار المورد.');
  }

  const currencySettings = ensureCurrencySettingsInitialized();
  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const itemMap = new Map(items.map((i) => [i.id, i]));

  const addedByItem = new Map<string, { qty: number; latestUnitCostInItemCurr: number }>();

  let subtotalMinor = 0;
  const invoiceLines: ErpInvoiceLine[] = input.cartLines.map((line) => {
    const item = itemMap.get(line.itemId);
    if (!item) throw new Error('أحد الأصناف غير موجود في المخزون.');
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      throw new Error('كمية الشراء يجب أن تكون أكبر من صفر.');
    }

    const mult = SALE_UNIT_CONFIG[line.unit].multiplier;
    const baseQtyAdded = Math.round(line.quantity * mult * 100) / 100;
    const unitPurchasePriceMinor = Math.max(0, Math.round(line.unitPurchasePriceMinor));
    const lineTotalMinor = Math.round(line.quantity * unitPurchasePriceMinor);
    subtotalMinor += lineTotalMinor;

    const perPieceCostInItemCurr = convertMinorBySettings(
      Math.round(unitPurchasePriceMinor / mult),
      input.currency,
      item.currency,
      currencySettings
    );
    const prev = addedByItem.get(item.id);
    addedByItem.set(item.id, {
      qty: Math.round(((prev?.qty ?? 0) + baseQtyAdded) * 100) / 100,
      latestUnitCostInItemCurr: perPieceCostInItemCurr,
    });

    return {
      itemId: item.id,
      itemName: item.name,
      barcode: item.barcode,
      unit: line.unit,
      unitMultiplier: mult,
      quantity: Math.round(line.quantity * 100) / 100,
      baseQtyDeducted: baseQtyAdded,
      unitPriceMinor: unitPurchasePriceMinor,
      purchasePriceMinor: unitPurchasePriceMinor,
      lineTotalMinor,
      returnedQty: 0,
    };
  });

  const rawDiscount = Math.max(0, Number(input.discountValue) || 0);
  const discountMinor =
    input.discountMode === 'PERCENT'
      ? Math.min(subtotalMinor, Math.round((subtotalMinor * Math.min(100, rawDiscount)) / 100))
      : Math.min(subtotalMinor, Math.round(rawDiscount));

  const totalMinor = Math.max(0, subtotalMinor - discountMinor);
  const isCredit = input.paymentMethod === 'CREDIT';
  const paidMinor = isCredit ? 0 : totalMinor;
  const remainingMinor = isCredit ? totalMinor : 0;

  const now = new Date().toISOString();
  const invoiceDate = input.date || getTodayIsoDate();

  // Increase inventory quantities automatically
  const updatedItems = items.map((item) => {
    const added = addedByItem.get(item.id);
    if (!added) return item;
    return {
      ...item,
      quantity: Math.round((item.quantity + added.qty) * 100) / 100,
      purchasePriceMinor:
        added.latestUnitCostInItemCurr > 0
          ? added.latestUnitCostInItemCurr
          : item.purchasePriceMinor,
      updatedAt: now,
    };
  });
  writeJson(ERP_STORAGE_KEYS.items, updatedItems);

  const existingInvoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const purCount = existingInvoices.filter((inv) => inv.type === 'PURCHASE').length;
  const invoiceNumber = `PUR-${1001 + purCount}`;
  const invoiceId = createId('pur');
  const resolvedSupplierName = input.supplierName?.trim() || 'مورد نقدي';

  const invoice: ErpInvoice = {
    id: invoiceId,
    invoiceNumber,
    type: 'PURCHASE',
    partyId: input.supplierId,
    partyName: resolvedSupplierName,
    partyPhone: input.supplierPhone?.trim() || undefined,
    paymentMethod: input.paymentMethod,
    discountMode: input.discountMode,
    discountValue: rawDiscount,
    items: invoiceLines,
    subtotalMinor,
    discountMinor,
    totalMinor,
    paidMinor,
    remainingMinor,
    profitMinor: 0,
    currency: input.currency,
    paymentStatus: isCredit ? 'CREDIT' : 'PAID',
    status: 'ACTIVE',
    date: invoiceDate,
    notes: input.notes?.trim() || undefined,
    createdAt: now,
  };
  writeJson(ERP_STORAGE_KEYS.invoices, [invoice, ...existingInvoices]);

  // Update supplier payable debt if CREDIT
  if (isCredit && input.supplierId && remainingMinor > 0) {
    const suppliers = readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers);
    const updatedSuppliers = suppliers.map((s) => {
      if (s.id !== input.supplierId) return s;
      const addedInSuppCurr = convertMinorBySettings(
        remainingMinor,
        input.currency,
        s.currency,
        currencySettings
      );
      return {
        ...s,
        debtMinor: Math.round(s.debtMinor + addedInSuppCurr),
        updatedAt: now,
      };
    });
    writeJson(ERP_STORAGE_KEYS.suppliers, updatedSuppliers);
  }

  // Record automatic accounting journal entry
  if (totalMinor > 0) {
    appendJournalEntry({
      date: invoiceDate,
      source: isCredit ? 'PURCHASE_CREDIT' : 'PURCHASE_CASH',
      referenceId: invoiceId,
      description: isCredit
        ? `فاتورة مشتريات آجلة ${invoiceNumber} من المورد "${resolvedSupplierName}"`
        : `فاتورة مشتريات نقدية ${invoiceNumber}`,
      debitAccount: 'حـ/ المشتريات (المخزون)',
      creditAccount: isCredit
        ? `حـ/ الذمم الدائنة - ${resolvedSupplierName}`
        : 'حـ/ الصندوق',
      amountMinor: totalMinor,
      currency: input.currency,
      userName: input.userName,
    });
  }

  notifyListeners();
  return invoice;
}

export function cancelPurchaseInvoice(input: {
  invoiceId: string;
  userName: string;
}): ErpInvoice {
  const currencySettings = ensureCurrencySettingsInitialized();
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const invIdx = invoices.findIndex((i) => i.id === input.invoiceId);
  if (invIdx < 0) throw new Error('فاتورة الشراء غير موجودة.');

  const inv = invoices[invIdx];
  if (inv.status === 'CANCELLED') {
    throw new Error('هذه الفاتورة ملغية مسبقاً.');
  }

  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const deductByItem = new Map<string, number>();

  for (const line of inv.items) {
    const remainingQty = Math.max(0, line.quantity - (line.returnedQty ?? 0));
    if (remainingQty <= 0) continue;
    const mult = line.unitMultiplier ?? (line.unit ? SALE_UNIT_CONFIG[line.unit].multiplier : 1);
    const baseDeduct = Math.round(remainingQty * mult * 100) / 100;
    deductByItem.set(line.itemId, (deductByItem.get(line.itemId) ?? 0) + baseDeduct);
  }

  for (const [itemId, needed] of deductByItem.entries()) {
    const it = itemMap.get(itemId);
    if (it && it.quantity < needed) {
      throw new Error(
        `لا يمكن إلغاء الفاتورة لأن الكمية المتوفرة من "${it.name}" (${it.quantity}) أقل من الكمية المطلوب خصمها (${needed}).`
      );
    }
  }

  const now = new Date().toISOString();
  const updatedItems = items.map((it) => {
    const deduct = deductByItem.get(it.id);
    if (!deduct) return it;
    return {
      ...it,
      quantity: Math.max(0, Math.round((it.quantity - deduct) * 100) / 100),
      updatedAt: now,
    };
  });
  writeJson(ERP_STORAGE_KEYS.items, updatedItems);

  // Reverse supplier debt if any
  if (inv.partyId && inv.remainingMinor > 0) {
    const suppliers = readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers);
    const updatedSuppliers = suppliers.map((s) => {
      if (s.id !== inv.partyId) return s;
      const deductInSuppCurr = convertMinorBySettings(
        inv.remainingMinor,
        inv.currency,
        s.currency,
        currencySettings
      );
      return {
        ...s,
        debtMinor: Math.max(0, Math.round(s.debtMinor - deductInSuppCurr)),
        updatedAt: now,
      };
    });
    writeJson(ERP_STORAGE_KEYS.suppliers, updatedSuppliers);
  }

  const cancelled: ErpInvoice = {
    ...inv,
    status: 'CANCELLED',
    cancelledAt: now,
  };
  writeJson(
    ERP_STORAGE_KEYS.invoices,
    invoices.map((x, idx) => (idx === invIdx ? cancelled : x))
  );

  if (inv.totalMinor > 0) {
    appendJournalEntry({
      date: getTodayIsoDate(),
      source: 'PURCHASE_CANCEL',
      referenceId: inv.id,
      description: `قيد عكسي لإلغاء فاتورة مشتريات ${inv.invoiceNumber}`,
      debitAccount:
        inv.remainingMinor > 0
          ? `حـ/ الذمم الدائنة - ${inv.partyName ?? 'المورد'}`
          : 'حـ/ الصندوق',
      creditAccount: 'حـ/ المشتريات (إلغاء)',
      amountMinor: inv.totalMinor,
      currency: inv.currency,
      userName: input.userName,
    });
  }

  notifyListeners();
  return cancelled;
}

export function recordPurchaseReturn(input: {
  invoiceId: string;
  lineIndex: number;
  returnQty: number;
  date?: string;
  userName: string;
  notes?: string;
}): PurchaseReturnRecord {
  if (!Number.isFinite(input.returnQty) || input.returnQty <= 0) {
    throw new Error('كمية المرتجع يجب أن تكون أكبر من صفر.');
  }

  const currencySettings = ensureCurrencySettingsInitialized();
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const invIdx = invoices.findIndex((i) => i.id === input.invoiceId);
  if (invIdx < 0) throw new Error('فاتورة الشراء غير موجودة.');

  const inv = invoices[invIdx];
  if (inv.status === 'CANCELLED') {
    throw new Error('لا يمكن عمل مرتجع لفاتورة ملغية.');
  }

  const line = inv.items[input.lineIndex];
  if (!line) throw new Error('الصنف غير موجود في الفاتورة.');

  const alreadyReturned = line.returnedQty ?? 0;
  const maxReturnable = Math.round((line.quantity - alreadyReturned) * 100) / 100;
  const qtyToReturn = Math.round(input.returnQty * 100) / 100;
  if (qtyToReturn > maxReturnable) {
    throw new Error(`لا يمكن إرجاع كمية أكبر من المشتراة. المتاح للإرجاع: ${maxReturnable} فقط.`);
  }

  const unit: SaleUnit = line.unit ?? 'PIECE';
  const mult = line.unitMultiplier ?? SALE_UNIT_CONFIG[unit].multiplier;
  const baseQtyDeducted = Math.round(qtyToReturn * mult * 100) / 100;

  const items = readArray<InventoryItem>(ERP_STORAGE_KEYS.items).map(normalizeItem);
  const targetItem = items.find((i) => i.id === line.itemId);
  if (!targetItem) throw new Error('الصنف غير موجود في المخزون.');
  if (targetItem.quantity < baseQtyDeducted) {
    throw new Error(
      `الكمية المتوفرة في المخزون (${targetItem.quantity}) أقل من المطلوب خصمه للمرتجع (${baseQtyDeducted}).`
    );
  }

  const now = new Date().toISOString();
  const returnDate = input.date || getTodayIsoDate();
  const refundTotalMinor = Math.round(qtyToReturn * line.unitPriceMinor);

  // Decrease inventory stock
  const nextItems = items.map((item) =>
    item.id === line.itemId
      ? {
          ...item,
          quantity: Math.max(0, Math.round((item.quantity - baseQtyDeducted) * 100) / 100),
          updatedAt: now,
        }
      : item
  );
  writeJson(ERP_STORAGE_KEYS.items, nextItems);

  // Update invoice line & remaining supplier payable
  const nextLines = inv.items.map((l, idx) =>
    idx === input.lineIndex
      ? { ...l, returnedQty: Math.round(((l.returnedQty ?? 0) + qtyToReturn) * 100) / 100 }
      : l
  );
  const nextRemaining = Math.max(0, inv.remainingMinor - refundTotalMinor);
  const nextInvoice: ErpInvoice = {
    ...inv,
    items: nextLines,
    remainingMinor: nextRemaining,
    paymentStatus: nextRemaining === 0 && inv.paidMinor > 0 ? 'PAID' : inv.paymentStatus,
  };
  writeJson(
    ERP_STORAGE_KEYS.invoices,
    invoices.map((x, idx) => (idx === invIdx ? nextInvoice : x))
  );

  // Reduce supplier payable debt if supplier linked
  if (inv.partyId && refundTotalMinor > 0) {
    const suppliers = readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers);
    const updatedSuppliers = suppliers.map((s) => {
      if (s.id !== inv.partyId) return s;
      const deductInSuppCurr = convertMinorBySettings(
        refundTotalMinor,
        inv.currency,
        s.currency,
        currencySettings
      );
      return {
        ...s,
        debtMinor: Math.max(0, Math.round(s.debtMinor - deductInSuppCurr)),
        updatedAt: now,
      };
    });
    writeJson(ERP_STORAGE_KEYS.suppliers, updatedSuppliers);
  }

  const existingReturns = readArray<PurchaseReturnRecord>(ERP_STORAGE_KEYS.purchaseReturns);
  const returnNumber = `PRET-${1001 + existingReturns.length}`;
  const returnId = createId('pret');

  const je = appendJournalEntry({
    date: returnDate,
    source: 'PURCHASE_RETURN',
    referenceId: returnId,
    description: `مرتجع مشتريات ${returnNumber} من الفاتورة ${inv.invoiceNumber} — ${line.itemName} (${qtyToReturn})`,
    debitAccount: inv.partyId
      ? `حـ/ الذمم الدائنة - ${inv.partyName ?? 'المورد'}`
      : 'حـ/ الصندوق',
    creditAccount: 'حـ/ مردودات المشتريات',
    amountMinor: refundTotalMinor,
    currency: inv.currency,
    userName: input.userName,
  });

  const record: PurchaseReturnRecord = {
    id: returnId,
    returnNumber,
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    partyId: inv.partyId,
    partyName: inv.partyName,
    itemId: line.itemId,
    itemName: line.itemName,
    unit,
    unitMultiplier: mult,
    returnedQty: qtyToReturn,
    baseQtyDeducted,
    unitPriceMinor: line.unitPriceMinor,
    refundTotalMinor,
    currency: inv.currency,
    date: returnDate,
    userName: input.userName,
    notes: input.notes?.trim() || undefined,
    journalEntryId: je.id,
    createdAt: now,
  };

  writeJson(ERP_STORAGE_KEYS.purchaseReturns, [record, ...existingReturns]);
  notifyListeners();
  return record;
}

/* ============================================================================
 * 10. Accounting: Party Debt Payments & Cash Box (Expenses / Other Incomes)
 * ==========================================================================*/
export function recordCustomerPayment(input: {
  customerId: string;
  amountMinor: number;
  currency: Currency;
  date?: string;
  userName: string;
  notes?: string;
}): PartyPaymentRecord {
  if (!Number.isFinite(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('أدخل مبلغ سداد أكبر من صفر.');
  }

  const currencySettings = ensureCurrencySettingsInitialized();
  const customers = readArray<ErpParty>(ERP_STORAGE_KEYS.customers);
  const idx = customers.findIndex((c) => c.id === input.customerId);
  if (idx < 0) throw new Error('الزبون غير موجود.');

  const cust = customers[idx];
  const now = new Date().toISOString();
  const payDate = input.date || getTodayIsoDate();
  const amount = Math.round(input.amountMinor);

  const deductInCustCurr = convertMinorBySettings(
    amount,
    input.currency,
    cust.currency,
    currencySettings
  );

  const updatedCustomers = customers.map((c, i) =>
    i === idx
      ? {
          ...c,
          debtMinor: Math.max(0, Math.round(c.debtMinor - deductInCustCurr)),
          updatedAt: now,
        }
      : c
  );
  writeJson(ERP_STORAGE_KEYS.customers, updatedCustomers);

  // Reduce remaining balances on customer's open SALE invoices (oldest first)
  let remainingToApply = amount;
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const nextInvoices = [...invoices]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((inv) => {
      if (
        remainingToApply <= 0 ||
        inv.type !== 'SALE' ||
        inv.status === 'CANCELLED' ||
        inv.partyId !== cust.id ||
        inv.remainingMinor <= 0
      ) {
        return inv;
      }
      const applyInInvCurr = convertMinorBySettings(
        remainingToApply,
        input.currency,
        inv.currency,
        currencySettings
      );
      const settledInInvCurr = Math.min(inv.remainingMinor, applyInInvCurr);
      const settledInPayCurr = convertMinorBySettings(
        settledInInvCurr,
        inv.currency,
        input.currency,
        currencySettings
      );
      remainingToApply = Math.max(0, remainingToApply - settledInPayCurr);
      const nextRem = Math.max(0, inv.remainingMinor - settledInInvCurr);
      return {
        ...inv,
        paidMinor: inv.paidMinor + settledInInvCurr,
        remainingMinor: nextRem,
        paymentStatus: nextRem === 0 ? ('PAID' as const) : ('PARTIAL' as const),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  writeJson(ERP_STORAGE_KEYS.invoices, nextInvoices);

  const existingPayments = readArray<PartyPaymentRecord>(ERP_STORAGE_KEYS.partyPayments);
  const paymentNumber = `RCPT-${1001 + existingPayments.length}`;
  const payId = createId('pay');

  const je = appendJournalEntry({
    date: payDate,
    source: 'CUSTOMER_PAYMENT',
    referenceId: payId,
    description: `سند قبض ${paymentNumber} — سداد من الزبون "${cust.name}"`,
    debitAccount: 'حـ/ الصندوق',
    creditAccount: `حـ/ الذمم المدينة - ${cust.name}`,
    amountMinor: amount,
    currency: input.currency,
    userName: input.userName,
  });

  const record: PartyPaymentRecord = {
    id: payId,
    paymentNumber,
    partyKind: 'CUSTOMER',
    partyId: cust.id,
    partyName: cust.name,
    amountMinor: amount,
    currency: input.currency,
    date: payDate,
    userName: input.userName,
    notes: input.notes?.trim() || undefined,
    journalEntryId: je.id,
    createdAt: now,
  };

  writeJson(ERP_STORAGE_KEYS.partyPayments, [record, ...existingPayments]);
  notifyListeners();
  return record;
}

export function recordSupplierPayment(input: {
  supplierId: string;
  amountMinor: number;
  currency: Currency;
  date?: string;
  userName: string;
  notes?: string;
}): PartyPaymentRecord {
  if (!Number.isFinite(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('أدخل مبلغ سداد أكبر من صفر.');
  }

  const currencySettings = ensureCurrencySettingsInitialized();
  const suppliers = readArray<ErpParty>(ERP_STORAGE_KEYS.suppliers);
  const idx = suppliers.findIndex((s) => s.id === input.supplierId);
  if (idx < 0) throw new Error('المورد غير موجود.');

  const supp = suppliers[idx];
  const now = new Date().toISOString();
  const payDate = input.date || getTodayIsoDate();
  const amount = Math.round(input.amountMinor);

  const deductInSuppCurr = convertMinorBySettings(
    amount,
    input.currency,
    supp.currency,
    currencySettings
  );

  const updatedSuppliers = suppliers.map((s, i) =>
    i === idx
      ? {
          ...s,
          debtMinor: Math.max(0, Math.round(s.debtMinor - deductInSuppCurr)),
          updatedAt: now,
        }
      : s
  );
  writeJson(ERP_STORAGE_KEYS.suppliers, updatedSuppliers);

  // Reduce remaining balances on open PURCHASE invoices
  let remainingToApply = amount;
  const invoices = readArray<ErpInvoice>(ERP_STORAGE_KEYS.invoices);
  const nextInvoices = [...invoices]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((inv) => {
      if (
        remainingToApply <= 0 ||
        inv.type !== 'PURCHASE' ||
        inv.status === 'CANCELLED' ||
        inv.partyId !== supp.id ||
        inv.remainingMinor <= 0
      ) {
        return inv;
      }
      const applyInInvCurr = convertMinorBySettings(
        remainingToApply,
        input.currency,
        inv.currency,
        currencySettings
      );
      const settledInInvCurr = Math.min(inv.remainingMinor, applyInInvCurr);
      const settledInPayCurr = convertMinorBySettings(
        settledInInvCurr,
        inv.currency,
        input.currency,
        currencySettings
      );
      remainingToApply = Math.max(0, remainingToApply - settledInPayCurr);
      const nextRem = Math.max(0, inv.remainingMinor - settledInInvCurr);
      return {
        ...inv,
        paidMinor: inv.paidMinor + settledInInvCurr,
        remainingMinor: nextRem,
        paymentStatus: nextRem === 0 ? ('PAID' as const) : ('PARTIAL' as const),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  writeJson(ERP_STORAGE_KEYS.invoices, nextInvoices);

  const existingPayments = readArray<PartyPaymentRecord>(ERP_STORAGE_KEYS.partyPayments);
  const paymentNumber = `SPAY-${1001 + existingPayments.length}`;
  const payId = createId('spay');

  const je = appendJournalEntry({
    date: payDate,
    source: 'SUPPLIER_PAYMENT',
    referenceId: payId,
    description: `سند صرف ${paymentNumber} — سداد للمورد "${supp.name}"`,
    debitAccount: `حـ/ الذمم الدائنة - ${supp.name}`,
    creditAccount: 'حـ/ الصندوق',
    amountMinor: amount,
    currency: input.currency,
    userName: input.userName,
  });

  const record: PartyPaymentRecord = {
    id: payId,
    paymentNumber,
    partyKind: 'SUPPLIER',
    partyId: supp.id,
    partyName: supp.name,
    amountMinor: amount,
    currency: input.currency,
    date: payDate,
    userName: input.userName,
    notes: input.notes?.trim() || undefined,
    journalEntryId: je.id,
    createdAt: now,
  };

  writeJson(ERP_STORAGE_KEYS.partyPayments, [record, ...existingPayments]);
  notifyListeners();
  return record;
}

export function recordCashExpenseOrIncome(input: {
  source: 'EXPENSE' | 'OTHER_INCOME';
  category: string;
  amountMinor: number;
  currency: Currency;
  date?: string;
  userName: string;
  notes?: string;
}): CashMovementRecord {
  if (!Number.isFinite(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('أدخل مبلغاً أكبر من صفر.');
  }
  const cat = input.category.trim();
  if (!cat) throw new Error('التصنيف / البيان مطلوب.');

  const now = new Date().toISOString();
  const moveDate = input.date || getTodayIsoDate();
  const amount = Math.round(input.amountMinor);
  const moveId = createId(input.source === 'EXPENSE' ? 'exp' : 'inc');
  const isExpense = input.source === 'EXPENSE';

  const je = appendJournalEntry({
    date: moveDate,
    source: isExpense ? 'EXPENSE' : 'OTHER_INCOME',
    referenceId: moveId,
    description: isExpense
      ? `مصروف (${cat})${input.notes ? ` — ${input.notes.trim()}` : ''}`
      : `إيراد (${cat})${input.notes ? ` — ${input.notes.trim()}` : ''}`,
    debitAccount: isExpense ? `حـ/ مصاريف - ${cat}` : 'حـ/ الصندوق',
    creditAccount: isExpense ? 'حـ/ الصندوق' : `حـ/ إيرادات أخرى - ${cat}`,
    amountMinor: amount,
    currency: input.currency,
    userName: input.userName,
  });

  const record: CashMovementRecord = {
    id: moveId,
    direction: isExpense ? 'OUT' : 'IN',
    source: input.source,
    category: cat,
    amountMinor: amount,
    currency: input.currency,
    date: moveDate,
    userName: input.userName,
    notes: input.notes?.trim() || undefined,
    journalEntryId: je.id,
    createdAt: now,
  };

  const existing = readArray<CashMovementRecord>(ERP_STORAGE_KEYS.cashMovements);
  writeJson(ERP_STORAGE_KEYS.cashMovements, [record, ...existing]);
  notifyListeners();
  return record;
}
