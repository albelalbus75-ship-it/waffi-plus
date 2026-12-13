export enum Currency {
  SAR = 'SAR',
  USD = 'USD',
  YER = 'YER',
}

export enum Language {
  AR = 'ar',
  EN = 'en',
}

export enum ThemeMode {
  LIGHT = 'light',
  DARK = 'dark',
}

export enum AccountType {
  CUSTOMER = 'CUSTOMER',
  SUPPLIER = 'SUPPLIER',
  EXPENSE_ACCOUNT = 'EXPENSE_ACCOUNT',
  REVENUE_ACCOUNT = 'REVENUE_ACCOUNT',
  GENERAL = 'GENERAL',
  PERSONAL = 'PERSONAL',
}

export const PRIMARY_ACCOUNT_TYPES: AccountType[] = [
  AccountType.CUSTOMER,
  AccountType.SUPPLIER,
  AccountType.EXPENSE_ACCOUNT,
  AccountType.REVENUE_ACCOUNT,
];

export enum TransactionType {
  DEBT = 'DEBT',
  PAYMENT = 'PAYMENT',
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE',
  TRANSFER = 'TRANSFER',
  OPENING_BALANCE = 'OPENING_BALANCE',
}

/**
 * FOR_ME: Amount owed TO the user (increases account receivable balance).
 * ON_ME: Amount owed BY the user (increases account payable balance).
 * IN: Money received by user (PAYMENT IN reduces what account owes user, increases cash account; INCOME increases cash account).
 * OUT: Money paid by user (PAYMENT OUT reduces what user owes account, decreases cash account; EXPENSE decreases cash account).
 */
export enum TransactionDirection {
  FOR_ME = 'FOR_ME',
  ON_ME = 'ON_ME',
  IN = 'IN',
  OUT = 'OUT',
}

export enum PromiseStatus {
  DUE_TODAY = 'DUE_TODAY',
  OVERDUE = 'OVERDUE',
  PROMISED = 'PROMISED',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

export enum CashAccountType {
  CASH_VAULT = 'CASH_VAULT',
  BANK_ACCOUNT = 'BANK_ACCOUNT',
  E_WALLET = 'E_WALLET',
}

export enum DebtReceiptType {
  DEBT_VOUCHER = 'DEBT_VOUCHER', // سند دين
  DEBT_RECEIPT = 'DEBT_RECEIPT', // سند استلام دين
}

export enum DebtPaymentMethod {
  CASH = 'CASH', // نقداً
  CHEQUE = 'CHEQUE', // شيك
  INSTALLMENTS = 'INSTALLMENTS', // دفعات / أقساط
  SETTLEMENT = 'SETTLEMENT', // مقاصة / تسوية مباشرة
  OTHER = 'OTHER', // أخرى
}

export type AppDestination =
  | 'home'
  | 'accounts'
  | 'account_types'
  | 'transactions'
  | 'collections'
  | 'finance'
  | 'inventory'
  | 'sales'
  | 'purchases'
  | 'accounting'
  | 'reports'
  | 'backup'
  | 'developer'
  | 'debt_receipt'
  | 'account_statement'
  | 'device_sync'
  | 'system_audit'
  | 'referral';

export interface DebtReceipt {
  id: string;
  type: DebtReceiptType;
  documentNumber: string;
  date: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  creditorName: string;
  creditorPhone: string;
  debtorName: string;
  debtorPhone: string;
  accountNumber: string;
  /** Stored strictly as integer minor units (100 = 1.00) */
  amount: number;
  currency: Currency;
  amountWords: string;
  paymentMethod: DebtPaymentMethod;
  statement: string;
  notes: string;
  witnessName: string;
  linkedAccountId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountStatementRow {
  transactionId: string;
  sequenceNumber: number;
  occurredAt: string;
  type: TransactionType;
  direction: TransactionDirection;
  note: string;
  debitMinor: number;
  creditMinor: number;
  runningBalanceMinor: number;
}

export interface AccountStatement {
  accountId: string;
  accountName: string;
  accountPhone?: string;
  currency: Currency;
  currencyNameAr: string;
  currencyNameEn: string;
  fromDate: string;
  toDate: string;
  openingBalanceMinor: number;
  totalDebitMinor: number;
  totalCreditMinor: number;
  totalPaymentsMinor: number;
  finalBalanceMinor: number;
  transactions: AccountStatementRow[];
  generatedAtIso: string;
}

export interface AccountEntity {
  id: string;
  name: string;
  phone?: string;
  type: AccountType;
  currency: Currency;
  /** Enabled currencies for this account (can be one, multiple, or all currencies) */
  enabledCurrencies?: Currency[];
  notes?: string;
  archived: boolean;
  lastFollowUpAt?: string; // ISO date string
  createdAt: string;
  updatedAt: string;
}

export interface LedgerTransactionEntity {
  id: string;
  sequenceNumber: number;
  accountId?: string; // Required for DEBT, PAYMENT, OPENING_BALANCE; optional for INCOME/EXPENSE; undefined for TRANSFER
  type: TransactionType;
  direction: TransactionDirection;
  /** Stored strictly as integer minor units (e.g., 100 = 1.00) to avoid floating-point errors */
  amountMinor: number;
  currency: Currency;
  occurredAt: string; // ISO datetime string
  note?: string;
  /** Linked CashAccount only when transaction has a cash impact */
  cashAccountId?: string;
  /** Destination CashAccount strictly for same-currency TRANSFER */
  toCashAccountId?: string;
  /** Optional link from a PAYMENT transaction back to its original DEBT transaction */
  linkedDebtTransactionId?: string;
  /** Optional payment method (cash / bank transfer) */
  paymentMethod?: 'CASH' | 'TRANSFER';
  deletedAt?: string; // Soft-delete timestamp
  createdAt: string;
  updatedAt: string;
}

export interface VoucherEntity {
  id: string;
  voucherNumber: string; // e.g., WF-1001
  sequenceNumber: number;
  voucherType: 'RECEIPT' | 'DISBURSEMENT'; // قبض / صرف
  transactionId: string;
  linkedDebtTransactionId?: string;
  accountId?: string;
  accountName: string;
  amountMinor: number;
  currency: Currency;
  date: string; // ISO datetime
  paymentMethod: 'CASH' | 'TRANSFER'; // نقد / تحويل
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DebtPaymentLinkEntity {
  id: string;
  paymentTransactionId: string;
  debtTransactionId: string;
  debtSequenceNumber: number;
  accountId: string;
  amountMinor: number;
  currency: Currency;
  date: string;
  paymentMethod: 'CASH' | 'TRANSFER';
  createdAt: string;
}

export interface AttachmentEntity {
  id: string;
  transactionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Base64 data URL stored locally for offline access */
  dataUrl: string;
  createdAt: string;
}

export interface CashAccountEntity {
  id: string;
  name: string;
  type: CashAccountType;
  currency: Currency;
  /** Opening balance in integer minor units */
  openingBalanceMinor: number;
  notes?: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentPromiseEntity {
  id: string;
  accountId: string;
  transactionId?: string;
  amountMinor: number;
  currency: Currency;
  dueDate: string; // YYYY-MM-DD
  status: PromiseStatus;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderEntity {
  id: string;
  accountId?: string;
  title: string;
  dueAt: string; // ISO datetime
  completed: boolean;
  createdAt: string;
}

export interface AppSettingsEntity {
  id: 'singleton';
  onboardingCompleted: boolean;
  language: Language;
  defaultCurrency: Currency;
  businessName: string;
  businessSubtitle?: string;
  businessPhone?: string;
  businessAddress?: string;
  theme: ThemeMode;
  appLockEnabled: boolean;
  /** Salted SHA-256 hash of PIN — never stored as plaintext */
  appLockPinHash?: string;
  /** Whether fingerprint / biometric unlock is enabled alongside or for App Lock */
  biometricEnabled?: boolean;
  /** Registered WebAuthn or local device biometric credential identifier */
  biometricCredentialId?: string;
  updatedAt: string;
}

export interface DatabaseSnapshot {
  accounts: AccountEntity[];
  ledger_transactions: LedgerTransactionEntity[];
  attachments: AttachmentEntity[];
  cash_accounts: CashAccountEntity[];
  payment_promises: PaymentPromiseEntity[];
  reminders: ReminderEntity[];
  debt_receipts: DebtReceipt[];
  vouchers: VoucherEntity[];
  debt_payments: DebtPaymentLinkEntity[];
  app_settings: AppSettingsEntity;
}

export interface CurrencySummary {
  currency: Currency;
  totalForMeMinor: number;
  totalOnMeMinor: number;
  netPositionMinor: number;
  receivableAccountsCount: number;
  payableAccountsCount: number;
}

export interface OperationsCurrencySummary {
  currency: Currency;
  inflowMinor: number;
  outflowMinor: number;
  netFlowMinor: number;
  debtForMeMinor: number;
  debtOnMeMinor: number;
  count: number;
}

export interface AccountComputedSummary {
  account: AccountEntity;
  balanceMinor: number; // > 0 means owed TO user (لك), < 0 means owed BY user (عليك)
  lastTransactionAt?: string;
  transactionCount: number;
  overduePromisesCount: number;
  dueTodayPromisesCount: number;
  activePromisesCount: number;
  needsFollowUp: boolean;
  followUpStatus?: PromiseStatus;
  priorityScore: number;
}

export interface CollectionPriorityItem {
  account: AccountEntity;
  balanceMinor: number;
  currency: Currency;
  status: PromiseStatus;
  overdueDays: number;
  nextDueDate?: string;
  nearestPromise?: PaymentPromiseEntity;
  lastFollowUpAt?: string;
  priorityScore: number;
}

export interface BackupAttachmentMeta {
  id: string;
  transactionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  dataUrl?: string;
}

export interface BackupPayload {
  backupVersion: number;
  createdAt: string;
  appVersion: string;
  settings: AppSettingsEntity;
  accounts: AccountEntity[];
  transactions: LedgerTransactionEntity[];
  attachmentsMetadata: BackupAttachmentMeta[];
  cashAccounts: CashAccountEntity[];
  paymentPromises: PaymentPromiseEntity[];
  reminders: ReminderEntity[];
  debtReceipts?: DebtReceipt[];
}

export interface EncryptedBackupEnvelope {
  encrypted: true;
  backupVersion: number;
  createdAt: string;
  appVersion: string;
  algorithm: 'AES-GCM';
  kdf: 'PBKDF2-SHA256';
  saltBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
}

export interface BackupPreview {
  backupVersion: number;
  createdAt: string;
  appVersion: string;
  accountsCount: number;
  transactionsCount: number;
  cashAccountsCount: number;
  promisesCount: number;
  remindersCount: number;
  attachmentsCount: number;
  debtReceiptsCount: number;
  payload: BackupPayload;
}

export interface RestoreResult {
  accountsRestored: number;
  transactionsRestored: number;
  cashAccountsRestored: number;
  promisesRestored: number;
  remindersRestored: number;
  attachmentsRestored: number;
  debtReceiptsRestored: number;
}
