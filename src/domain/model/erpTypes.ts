import { Currency } from './types';

export const LOW_STOCK_THRESHOLD = 5;

export const DEFAULT_UNITS = ['حبة', 'علبة', 'كرتون', 'طقم', 'متر', 'كيلو'] as const;

export type CategoryIconName =
  | 'smartphone'
  | 'sparkles'
  | 'plug'
  | 'cable'
  | 'headphones'
  | 'package'
  | 'tag'
  | 'watch'
  | 'battery'
  | 'speaker'
  | 'shield';

export interface InventoryCurrencySettings {
  primaryCurrency: Currency;
  secondaryCurrencies: Currency[];
  /** Number of primaryCurrency units per 1 unit of each currency */
  exchangeRates: Record<Currency, number>;
  updatedAt: string;
}

export interface InventoryCategory {
  id: string;
  name: string;
  color: string;
  icon: CategoryIconName;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  barcode?: string;
  categoryId?: string;
  unit: string;
  imageDataUrl?: string;
  quantity: number;
  purchasePriceMinor: number;
  wholesalePriceMinor?: number;
  /** Retail sale price (kept as salePriceMinor for backward compatibility) */
  salePriceMinor: number;
  specialPriceMinor?: number;
  currency: Currency;
  archived?: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItemMovementEntry {
  id: string;
  date: string;
  type:
    | 'OPENING_BALANCE'
    | 'SALE'
    | 'SALE_CANCEL'
    | 'SALE_RETURN'
    | 'PURCHASE'
    | 'PURCHASE_CANCEL'
    | 'PURCHASE_RETURN'
    | 'ADJUSTMENT'
    | 'STOCKTAKE';
  labelAr: string;
  reference: string;
  qtyDelta: number;
  notes?: string;
}

export interface OpeningBalanceEntry {
  itemId: string;
  itemName: string;
  quantity: number;
  unitCostMinor: number;
  totalValueMinor: number;
  currency: Currency;
}

export interface OpeningBalanceState {
  openingDate: string;
  locked: boolean;
  lockedAt?: string;
  lockedBy?: string;
  entries: OpeningBalanceEntry[];
}

export type AdjustmentReason = 'DAMAGE' | 'LOSS' | 'ENTRY_ERROR';

export interface InventoryAdjustment {
  id: string;
  itemId: string;
  itemName: string;
  systemQty: number;
  actualQty: number;
  differenceQty: number;
  unitCostMinor: number;
  differenceValueMinor: number;
  currency: Currency;
  reason: AdjustmentReason;
  notes?: string;
  date: string;
  userName: string;
  journalEntryId?: string;
  createdAt: string;
}

export type StocktakeType = 'DAILY' | 'ANNUAL';
export type StocktakeMatchStatus = 'MATCHED' | 'SURPLUS' | 'SHORTAGE';

export interface StocktakeLine {
  itemId: string;
  itemName: string;
  barcode?: string;
  systemQty: number;
  actualQty: number;
  differenceQty: number;
  matchStatus: StocktakeMatchStatus;
  unitCostMinor: number;
  differenceValueMinor: number;
  currency: Currency;
}

export interface AnnualStocktakeSummary {
  openingValueMinor: number;
  purchasesValueMinor: number;
  salesValueMinor: number;
  adjustmentsNetMinor: number;
  closingValueMinor: number;
  shortageRatePercent: number;
}

export interface StocktakeRecord {
  id: string;
  type: StocktakeType;
  date: string;
  year?: number;
  userName: string;
  displayCurrency: Currency;
  lines: StocktakeLine[];
  totalSystemValueMinor: number;
  totalActualValueMinor: number;
  totalDifferenceValueMinor: number;
  shortageRatePercent: number;
  annualSummary?: AnnualStocktakeSummary;
  createdAt: string;
}

export type JournalSource =
  | 'OPENING_BALANCE'
  | 'ADJUSTMENT'
  | 'DAILY_STOCKTAKE'
  | 'ANNUAL_STOCKTAKE'
  | 'SALE_CASH'
  | 'SALE_CREDIT'
  | 'SALE_CANCEL'
  | 'SALE_RETURN'
  | 'PURCHASE_CASH'
  | 'PURCHASE_CREDIT'
  | 'PURCHASE_CANCEL'
  | 'PURCHASE_RETURN'
  | 'CUSTOMER_PAYMENT'
  | 'SUPPLIER_PAYMENT'
  | 'EXPENSE'
  | 'OTHER_INCOME';

export interface AccountingJournalEntry {
  id: string;
  entryNumber: string;
  date: string;
  source: JournalSource;
  referenceId: string;
  description: string;
  debitAccount: string;
  creditAccount: string;
  amountMinor: number;
  currency: Currency;
  userName: string;
  createdAt: string;
}

export type ErpPartyKind = 'CUSTOMER' | 'SUPPLIER';

export interface ErpParty {
  id: string;
  kind: ErpPartyKind;
  name: string;
  phone?: string;
  debtMinor: number;
  currency: Currency;
  ledgerAccountId?: string;
  archived?: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type SaleUnit = 'PIECE' | 'DOZEN' | 'CARTON';

export const SALE_UNIT_CONFIG: Record<
  SaleUnit,
  { labelAr: string; labelEn: string; multiplier: number }
> = {
  PIECE: { labelAr: 'حبة', labelEn: 'Piece', multiplier: 1 },
  DOZEN: { labelAr: 'درزن (12)', labelEn: 'Dozen (12)', multiplier: 12 },
  CARTON: { labelAr: 'كرتون (24)', labelEn: 'Carton (24)', multiplier: 24 },
};

export type PriceTier = 'RETAIL' | 'WHOLESALE' | 'SPECIAL';
export type SalePaymentMethod = 'CASH' | 'CREDIT' | 'CARD';
export type DiscountMode = 'AMOUNT' | 'PERCENT';

export type ErpInvoiceType = 'SALE' | 'PURCHASE';
export type ErpPaymentStatus = 'PAID' | 'PARTIAL' | 'CREDIT';
export type ErpInvoiceStatus = 'ACTIVE' | 'CANCELLED';

export interface ErpInvoiceLine {
  itemId: string;
  itemName: string;
  barcode?: string;
  unit?: SaleUnit;
  unitMultiplier?: number;
  quantity: number;
  baseQtyDeducted?: number;
  unitPriceMinor: number;
  purchasePriceMinor: number;
  lineTotalMinor: number;
  returnedQty?: number;
}

export interface ErpInvoice {
  id: string;
  invoiceNumber: string;
  type: ErpInvoiceType;
  partyId?: string;
  partyName?: string;
  partyPhone?: string;
  sellerName?: string;
  priceTier?: PriceTier;
  paymentMethod?: SalePaymentMethod;
  discountMode?: DiscountMode;
  discountValue?: number;
  items: ErpInvoiceLine[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor?: number;
  totalMinor: number;
  paidMinor: number;
  remainingMinor: number;
  profitMinor: number;
  currency: Currency;
  paymentStatus: ErpPaymentStatus;
  status?: ErpInvoiceStatus;
  cancelledAt?: string;
  date: string;
  notes?: string;
  createdAt: string;
}

export interface SalesReturnRecord {
  id: string;
  returnNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  partyId?: string;
  partyName?: string;
  itemId: string;
  itemName: string;
  unit: SaleUnit;
  unitMultiplier: number;
  returnedQty: number;
  baseQtyRestored: number;
  unitPriceMinor: number;
  refundTotalMinor: number;
  currency: Currency;
  date: string;
  userName: string;
  notes?: string;
  journalEntryId?: string;
  createdAt: string;
}

export interface PurchaseReturnRecord {
  id: string;
  returnNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  partyId?: string;
  partyName?: string;
  itemId: string;
  itemName: string;
  unit: SaleUnit;
  unitMultiplier: number;
  returnedQty: number;
  baseQtyDeducted: number;
  unitPriceMinor: number;
  refundTotalMinor: number;
  currency: Currency;
  date: string;
  userName: string;
  notes?: string;
  journalEntryId?: string;
  createdAt: string;
}

export const EXPENSE_CATEGORIES = [
  'إيجار',
  'كهرباء وماء',
  'رواتب وأجور',
  'صيانة',
  'مواصلات وشحن',
  'اتصالات وإنترنت',
  'أخرى',
] as const;

export const INCOME_CATEGORIES = [
  'إيراد خدمات وصيانة',
  'عمولات',
  'إيراد إيجار',
  'إيراد متنوع',
] as const;

export interface CashMovementRecord {
  id: string;
  direction: 'IN' | 'OUT';
  source: 'EXPENSE' | 'OTHER_INCOME';
  category: string;
  amountMinor: number;
  currency: Currency;
  date: string;
  userName: string;
  notes?: string;
  journalEntryId?: string;
  createdAt: string;
}

export interface PartyPaymentRecord {
  id: string;
  paymentNumber: string;
  partyKind: ErpPartyKind;
  partyId: string;
  partyName: string;
  amountMinor: number;
  currency: Currency;
  date: string;
  userName: string;
  notes?: string;
  journalEntryId?: string;
  createdAt: string;
}

export interface ErpSnapshot {
  items: InventoryItem[];
  categories: InventoryCategory[];
  currencySettings: InventoryCurrencySettings;
  openingBalances: OpeningBalanceState;
  adjustments: InventoryAdjustment[];
  stocktakes: StocktakeRecord[];
  journalEntries: AccountingJournalEntry[];
  invoices: ErpInvoice[];
  salesReturns: SalesReturnRecord[];
  purchaseReturns: PurchaseReturnRecord[];
  cashMovements: CashMovementRecord[];
  partyPayments: PartyPaymentRecord[];
  suppliers: ErpParty[];
  customers: ErpParty[];
}
