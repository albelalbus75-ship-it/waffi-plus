import {
  AccountType,
  CashAccountType,
  DebtPaymentMethod,
  DebtReceiptType,
  Language,
  PromiseStatus,
  TransactionType,
} from '../../domain/model/types';

export interface AppStrings {
  appName: string;
  appSubtitle: string;
  packageName: string;
  aboutAppTitle: string;
  aboutAppDescription: string;
  nav: {
    home: string;
    accounts: string;
    accountTypes: string;
    transactions: string;
    collections: string;
    finance: string;
    inventory: string;
    sales: string;
    purchases: string;
    accounting: string;
    reports: string;
    debtReceipt: string;
    accountStatement: string;
    deviceSync: string;
    systemAudit: string;
  };
  common: {
    search: string;
    quickAdd: string;
    reminders: string;
    settings: string;
    backup: string;
    save: string;
    cancel: string;
    edit: string;
    delete: string;
    archive: string;
    unarchive: string;
    confirm: string;
    close: string;
    all: string;
    loading: string;
    optional: string;
    required: string;
    notes: string;
    currency: string;
    date: string;
    amount: string;
    phone: string;
    name: string;
    forMe: string;
    onMe: string;
    settled: string;
    viewAll: string;
    back: string;
    noData: string;
  };
  accountTypes: Record<AccountType, string>;
  transactionTypes: Record<TransactionType, string>;
  promiseStatuses: Record<PromiseStatus, string>;
  cashAccountTypes: Record<CashAccountType, string>;
  debtReceiptTypes: Record<DebtReceiptType, string>;
  debtPaymentMethods: Record<DebtPaymentMethod, string>;
  debtStatuses: {
    paid: string;
    pending: string;
    overdue: string;
    dueToday: string;
  };
  needsFollowUp: string;
}

export const STRINGS: Record<Language, AppStrings> = {
  [Language.AR]: {
    appName: 'وَفّي - Waffi',
    appSubtitle: 'وفّي .. دينك واضح',
    packageName: 'com.waffi.app',
    aboutAppTitle: 'حول التطبيق',
    aboutAppDescription: 'تطبيق وفّي لتحصيل الديون وإدارة حسابات العملاء متعدد العملات',
    nav: {
      home: 'الرئيسية',
      accounts: 'الحسابات',
      accountTypes: 'أنواع الحسابات',
      transactions: 'العمليات',
      collections: 'التحصيل',
      finance: 'المالية',
      inventory: 'المخزون',
      sales: 'المبيعات',
      purchases: 'المشتريات',
      accounting: 'المحاسبة',
      reports: 'مكتبة التقارير',
      debtReceipt: 'سند دين / استلام دين',
      accountStatement: 'كشف الحساب',
      deviceSync: 'الربط والمزامنة',
      systemAudit: 'فحص التقدم والعمليات',
    },
    common: {
      search: 'بحث',
      quickAdd: 'إضافة سريعة',
      reminders: 'التذكيرات',
      settings: 'الإعدادات',
      backup: 'النسخ الاحتياطي',
      save: 'حفظ',
      cancel: 'إلغاء',
      edit: 'تعديل',
      delete: 'حذف',
      archive: 'توقيف',
      unarchive: 'تفعيل',
      confirm: 'تأكيد',
      close: 'إغلاق',
      all: 'الكل',
      loading: 'جارٍ التحميل...',
      optional: 'اختياري',
      required: 'إلزامي',
      notes: 'ملاحظات',
      currency: 'العملة',
      date: 'التاريخ',
      amount: 'المبلغ',
      phone: 'رقم الهاتف',
      name: 'الاسم',
      forMe: 'لك',
      onMe: 'عليك',
      settled: 'متوازن',
      viewAll: 'عرض الكل',
      back: 'رجوع',
      noData: 'لا توجد بيانات بعد',
    },
    accountTypes: {
      [AccountType.CUSTOMER]: 'عميل',
      [AccountType.SUPPLIER]: 'مورد',
      [AccountType.EXPENSE_ACCOUNT]: 'مصروفات',
      [AccountType.REVENUE_ACCOUNT]: 'إيرادات',
      [AccountType.GENERAL]: 'عام',
      [AccountType.PERSONAL]: 'شخصي',
    },
    transactionTypes: {
      [TransactionType.DEBT]: 'دين',
      [TransactionType.PAYMENT]: 'سداد',
      [TransactionType.INCOME]: 'دخل',
      [TransactionType.EXPENSE]: 'مصروف',
      [TransactionType.TRANSFER]: 'مناقلة خزينة',
      [TransactionType.OPENING_BALANCE]: 'رصيد افتتاحي',
    },
    promiseStatuses: {
      [PromiseStatus.DUE_TODAY]: 'مستحق اليوم',
      [PromiseStatus.OVERDUE]: 'متأخر',
      [PromiseStatus.PROMISED]: 'قيد الانتظار',
      [PromiseStatus.PAID]: 'تم السداد',
      [PromiseStatus.CANCELLED]: 'ملغي',
    },
    cashAccountTypes: {
      [CashAccountType.CASH_VAULT]: 'خزينة نقدية',
      [CashAccountType.BANK_ACCOUNT]: 'حساب بنكي',
      [CashAccountType.E_WALLET]: 'محفظة إلكترونية',
    },
    debtReceiptTypes: {
      [DebtReceiptType.DEBT_VOUCHER]: 'سند دين',
      [DebtReceiptType.DEBT_RECEIPT]: 'سند استلام دين',
    },
    debtPaymentMethods: {
      [DebtPaymentMethod.CASH]: 'نقداً',
      [DebtPaymentMethod.CHEQUE]: 'شيك',
      [DebtPaymentMethod.INSTALLMENTS]: 'دفعات / أقساط',
      [DebtPaymentMethod.SETTLEMENT]: 'مقاصة / تسوية مباشرة',
      [DebtPaymentMethod.OTHER]: 'أخرى',
    },
    debtStatuses: {
      paid: 'تم السداد',
      pending: 'قيد الانتظار',
      overdue: 'متأخر',
      dueToday: 'مستحق اليوم',
    },
    needsFollowUp: 'يحتاج متابعة',
  },
  [Language.EN]: {
    appName: 'وَفّي - Waffi',
    appSubtitle: 'وفّي .. دينك واضح',
    packageName: 'com.waffi.app',
    aboutAppTitle: 'About App',
    aboutAppDescription: 'تطبيق وفّي لتحصيل الديون وإدارة حسابات العملاء متعدد العملات',
    nav: {
      home: 'Home',
      accounts: 'Accounts',
      accountTypes: 'Account Types',
      transactions: 'Operations',
      collections: 'Collections',
      finance: 'Finance',
      inventory: 'Inventory',
      sales: 'Sales (POS)',
      purchases: 'Purchases',
      accounting: 'Accounting',
      reports: 'Reports Library',
      debtReceipt: 'Debt Receipt',
      accountStatement: 'Account Statement',
      deviceSync: 'Device Sync',
      systemAudit: 'System Audit',
    },
    common: {
      search: 'Search',
      quickAdd: 'Quick Add',
      reminders: 'Reminders',
      settings: 'Settings',
      backup: 'Backup',
      save: 'Save',
      cancel: 'Cancel',
      edit: 'Edit',
      delete: 'Delete',
      archive: 'Stop',
      unarchive: 'Enable',
      confirm: 'Confirm',
      close: 'Close',
      all: 'All',
      loading: 'Loading...',
      optional: 'Optional',
      required: 'Required',
      notes: 'Notes',
      currency: 'Currency',
      date: 'Date',
      amount: 'Amount',
      phone: 'Phone',
      name: 'Name',
      forMe: 'Owed to you',
      onMe: 'You owe',
      settled: 'Settled',
      viewAll: 'View all',
      back: 'Back',
      noData: 'No data yet',
    },
    accountTypes: {
      [AccountType.CUSTOMER]: 'Customer',
      [AccountType.SUPPLIER]: 'Supplier',
      [AccountType.EXPENSE_ACCOUNT]: 'Expenses',
      [AccountType.REVENUE_ACCOUNT]: 'Revenues',
      [AccountType.GENERAL]: 'General',
      [AccountType.PERSONAL]: 'Personal',
    },
    transactionTypes: {
      [TransactionType.DEBT]: 'Debt',
      [TransactionType.PAYMENT]: 'Payment',
      [TransactionType.INCOME]: 'Income',
      [TransactionType.EXPENSE]: 'Expense',
      [TransactionType.TRANSFER]: 'Vault Rebalance',
      [TransactionType.OPENING_BALANCE]: 'Opening Balance',
    },
    promiseStatuses: {
      [PromiseStatus.DUE_TODAY]: 'Due Today',
      [PromiseStatus.OVERDUE]: 'Overdue',
      [PromiseStatus.PROMISED]: 'Pending',
      [PromiseStatus.PAID]: 'Paid',
      [PromiseStatus.CANCELLED]: 'Cancelled',
    },
    cashAccountTypes: {
      [CashAccountType.CASH_VAULT]: 'Cash Vault',
      [CashAccountType.BANK_ACCOUNT]: 'Bank Account',
      [CashAccountType.E_WALLET]: 'E-Wallet',
    },
    debtReceiptTypes: {
      [DebtReceiptType.DEBT_VOUCHER]: 'Debt Voucher',
      [DebtReceiptType.DEBT_RECEIPT]: 'Debt Receipt',
    },
    debtPaymentMethods: {
      [DebtPaymentMethod.CASH]: 'Cash',
      [DebtPaymentMethod.CHEQUE]: 'Cheque',
      [DebtPaymentMethod.INSTALLMENTS]: 'Installments',
      [DebtPaymentMethod.SETTLEMENT]: 'Direct Settlement',
      [DebtPaymentMethod.OTHER]: 'Other',
    },
    debtStatuses: {
      paid: 'Paid',
      pending: 'Pending',
      overdue: 'Overdue',
      dueToday: 'Due Today',
    },
    needsFollowUp: 'Needs Follow-up',
  },
};

export function getStrings(language: Language): AppStrings {
  return STRINGS[language] ?? STRINGS[Language.AR];
}
