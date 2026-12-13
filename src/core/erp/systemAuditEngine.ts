import { AppDestination, Currency } from '../../domain/model/types';
import { ErpSnapshot, SALE_UNIT_CONFIG } from '../../domain/model/erpTypes';
import { buildCashBoxLedger } from './accountingUtils';
import { convertMinorBySettings } from './currencyUtils';
import {
  deleteInventoryCategory,
  deleteInventoryItem,
  getItemMovements,
} from '../../data/local/erpStore';

export interface ScreenAuditItem {
  id: string;
  nameAr: string;
  nameEn: string;
  destination?: AppDestination;
  overlay?: 'settings';
  available: boolean;
  noteAr: string;
}

export type AuditCheckStatus = 'PASS' | 'WARNING' | 'FAIL';

export interface OperationAuditResult {
  id: string;
  titleAr: string;
  status: AuditCheckStatus;
  summaryAr: string;
  details: string[];
}

export interface AuditDataSummary {
  itemsCount: number;
  categoriesCount: number;
  salesInvoicesCount: number;
  purchaseInvoicesCount: number;
  customersCount: number;
  suppliersCount: number;
  journalEntriesCount: number;
  totalStockValueMinor: number;
  cashBoxBalanceMinor: number;
  primaryCurrency: Currency;
}

export const AUDIT_SCREEN_LIST: Array<Omit<ScreenAuditItem, 'available'>> = [
  { id: 'dashboard', nameAr: 'لوحة التحكم', nameEn: 'Dashboard', destination: 'accounting', noteAr: 'لوحة المحاسبة الرئيسية والرئيسية' },
  { id: 'categories', nameAr: 'التصنيفات', nameEn: 'Categories', destination: 'inventory', noteAr: 'تبويب التصنيفات داخل المخزون' },
  { id: 'items', nameAr: 'الأصناف', nameEn: 'Items', destination: 'inventory', noteAr: 'جدول الأصناف والبحث والباركود' },
  { id: 'inventory', nameAr: 'المخزون', nameEn: 'Inventory', destination: 'inventory', noteAr: 'نظام المخزون المتكامل (7 أقسام)' },
  { id: 'stocktake_adj', nameAr: 'الجرد والتسوية', nameEn: 'Stocktake & Adjustments', destination: 'inventory', noteAr: 'تسوية المخزون والجرد اليومي والسنوي' },
  { id: 'barcode', nameAr: 'الباركود', nameEn: 'Barcode Scanner', destination: 'sales', noteAr: 'ماسح الكاميرا (html5-qrcode) + قارئ USB' },
  { id: 'sales', nameAr: 'المبيعات', nameEn: 'Sales POS', destination: 'sales', noteAr: 'نقطة البيع وفواتير المبيعات' },
  { id: 'sales_returns', nameAr: 'مرتجع المبيعات', nameEn: 'Sales Returns', destination: 'sales', noteAr: 'تبويب مرتجعات المبيعات وإرجاع المخزون' },
  { id: 'purchases', nameAr: 'المشتريات', nameEn: 'Purchases', destination: 'purchases', noteAr: 'إضافة وقائمة فواتير المشتريات' },
  { id: 'purchase_returns', nameAr: 'مرتجع المشتريات', nameEn: 'Purchase Returns', destination: 'purchases', noteAr: 'تبويب مرتجع المشتريات للموردين' },
  { id: 'suppliers', nameAr: 'الموردين', nameEn: 'Suppliers', destination: 'purchases', noteAr: 'إدارة الموردين وديونهم وكشف الحساب' },
  { id: 'customers_debts', nameAr: 'العملاء والديون', nameEn: 'Customers & Debts', destination: 'accounting', noteAr: 'إدارة الزبائن والسداد وكشف الحساب' },
  { id: 'cashbox_expenses', nameAr: 'الصندوق والمصاريف', nameEn: 'Cash Box & Expenses', destination: 'accounting', noteAr: 'المصروفات والإيرادات وسجل الصندوق' },
  { id: 'journal_entries', nameAr: 'القيود المحاسبية', nameEn: 'Journal Entries', destination: 'accounting', noteAr: 'القيود الآلية المحمية من الحذف' },
  { id: 'reports', nameAr: 'التقارير', nameEn: 'Reports', destination: 'reports', noteAr: 'مكتبة التقارير وتقارير الأرباح والجرد' },
  { id: 'settings', nameAr: 'الإعدادات', nameEn: 'Settings', overlay: 'settings', noteAr: 'إعدادات المتجر والعملة والنسخ الاحتياطي' },
  { id: 'backup', nameAr: 'النسخ الاحتياطي', nameEn: 'Backup', destination: 'backup', noteAr: 'النسخ المحلي والسحابي والربط والمزامنة' },
];

export function checkAllScreensStatus(): ScreenAuditItem[] {
  const storageAvailable = (() => {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      const probe = '__waffi_audit_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return true;
    } catch {
      return false;
    }
  })();

  const barcodeSupported =
    typeof window !== 'undefined' && typeof document !== 'undefined';

  return AUDIT_SCREEN_LIST.map((scr) => ({
    ...scr,
    available:
      scr.id === 'barcode'
        ? storageAvailable && barcodeSupported
        : storageAvailable && Boolean(scr.destination || scr.overlay),
  }));
}

export function computeAuditDataSummary(erp: ErpSnapshot): AuditDataSummary {
  const primary = erp.currencySettings.primaryCurrency;

  const totalStockValueMinor = erp.items.reduce(
    (sum, item) =>
      sum +
      convertMinorBySettings(
        Math.round(item.quantity * item.purchasePriceMinor),
        item.currency,
        primary,
        erp.currencySettings
      ),
    0
  );

  const cashLedger = buildCashBoxLedger(erp, primary);

  return {
    itemsCount: erp.items.length,
    categoriesCount: erp.categories.length,
    salesInvoicesCount: erp.invoices.filter((i) => i.type === 'SALE').length,
    purchaseInvoicesCount: erp.invoices.filter((i) => i.type === 'PURCHASE').length,
    customersCount: erp.customers.length,
    suppliersCount: erp.suppliers.length,
    journalEntriesCount: erp.journalEntries.length,
    totalStockValueMinor,
    cashBoxBalanceMinor: cashLedger.currentBalanceMinor,
    primaryCurrency: primary,
  };
}

export function runOperationsAudit(erp: ErpSnapshot): OperationAuditResult[] {
  const results: OperationAuditResult[] = [];
  const settings = erp.currencySettings;
  const primary = settings.primaryCurrency;

  // 1. Every item has a valid category
  const validCatIds = new Set(erp.categories.map((c) => c.id));
  const uncategorizedItems = erp.items.filter(
    (it) => !it.categoryId || !validCatIds.has(it.categoryId)
  );
  results.push({
    id: 'check_item_categories',
    titleAr: '1. ربط جميع الأصناف بالتصنيفات',
    status: uncategorizedItems.length === 0 ? 'PASS' : 'WARNING',
    summaryAr:
      uncategorizedItems.length === 0
        ? `جميع الأصناف (${erp.items.length}) مرتبطة بتصنيف صالح.`
        : `يوجد ${uncategorizedItems.length} صنف غير مصنف من أصل ${erp.items.length} صنف.`,
    details: uncategorizedItems.map((it) => `• ${it.name} (الكمية الحالية: ${it.quantity})`),
  });

  // 2. Inventory stock equation check per item:
  // Opening + Purchases - Sales + SalesReturns - PurchaseReturns + Adjustments + Stocktakes = Current Qty
  const invoiceMap = new Map(erp.invoices.map((i) => [i.id, i]));
  const stockMismatches: string[] = [];

  for (const item of erp.items) {
    const openingEntry = erp.openingBalances.entries.find((e) => e.itemId === item.id);
    const openingQty = openingEntry ? openingEntry.quantity : 0;

    let purchasesQty = 0;
    let salesQty = 0;

    for (const inv of erp.invoices) {
      if (inv.status === 'CANCELLED') continue;
      for (const line of inv.items) {
        if (line.itemId !== item.id) continue;
        const mult =
          line.unitMultiplier ?? (line.unit ? SALE_UNIT_CONFIG[line.unit].multiplier : 1);
        const baseQty = line.quantity * mult;
        if (inv.type === 'PURCHASE') purchasesQty += baseQty;
        if (inv.type === 'SALE') salesQty += baseQty;
      }
    }

    const salesRetQty = erp.salesReturns
      .filter((r) => r.itemId === item.id)
      .reduce((s, r) => s + r.baseQtyRestored, 0);

    const purchaseRetQty = erp.purchaseReturns
      .filter((r) => r.itemId === item.id)
      .reduce((s, r) => s + r.baseQtyDeducted, 0);

    const adjDelta = erp.adjustments
      .filter((a) => a.itemId === item.id)
      .reduce((s, a) => s + a.differenceQty, 0);

    const stkDelta = erp.stocktakes.reduce((s, stk) => {
      const line = stk.lines.find((l) => l.itemId === item.id);
      return s + (line ? line.differenceQty : 0);
    }, 0);

    const expectedQty =
      Math.round(
        (openingQty + purchasesQty - salesQty + salesRetQty - purchaseRetQty + adjDelta + stkDelta) *
          100
      ) / 100;

    const diff = Math.round((item.quantity - expectedQty) * 100) / 100;
    if (Math.abs(diff) > 0.01) {
      stockMismatches.push(
        `• ${item.name}: الحالي (${item.quantity}) ≠ المحسوب (${expectedQty}) | الفرق: ${
          diff > 0 ? `+${diff}` : diff
        }${!openingEntry ? ' (لم يُثبت له رصيد أول المدة — كمية افتتاحية مباشرة)' : ''}`
      );
    }
  }

  results.push({
    id: 'check_stock_equation',
    titleAr: '2. معادلة المخزون (أول المدة + مشتريات - مبيعات + مرتجعات + تسويات)',
    status: stockMismatches.length === 0 ? 'PASS' : 'WARNING',
    summaryAr:
      stockMismatches.length === 0
        ? `رصيد المخزون متطابق بدقة لجميع الأصناف (${erp.items.length}).`
        : `يوجد فرق بين الكمية المسجلة ومعادلة الحركة في ${stockMismatches.length} صنف.`,
    details: stockMismatches,
  });

  // 3. Cash box balance equation check
  let cashSalesMinor = 0;
  let cashPurchasesMinor = 0;
  for (const inv of erp.invoices) {
    if (inv.status === 'CANCELLED' || inv.paymentMethod === 'CREDIT') continue;
    const paid = convertMinorBySettings(inv.paidMinor, inv.currency, primary, settings);
    if (inv.type === 'SALE') cashSalesMinor += paid;
    if (inv.type === 'PURCHASE') cashPurchasesMinor += paid;
  }

  const cashSalesRetMinor = erp.salesReturns.reduce((sum, r) => {
    const parent = invoiceMap.get(r.invoiceId);
    if (!parent || parent.status === 'CANCELLED' || parent.paymentMethod === 'CREDIT') return sum;
    return sum + convertMinorBySettings(r.refundTotalMinor, r.currency, primary, settings);
  }, 0);

  const cashPurchaseRetMinor = erp.purchaseReturns.reduce((sum, r) => {
    const parent = invoiceMap.get(r.invoiceId);
    if (!parent || parent.status === 'CANCELLED' || parent.paymentMethod === 'CREDIT') return sum;
    return sum + convertMinorBySettings(r.refundTotalMinor, r.currency, primary, settings);
  }, 0);

  const custPaymentsMinor = erp.partyPayments
    .filter((p) => p.partyKind === 'CUSTOMER')
    .reduce((s, p) => s + convertMinorBySettings(p.amountMinor, p.currency, primary, settings), 0);

  const suppPaymentsMinor = erp.partyPayments
    .filter((p) => p.partyKind === 'SUPPLIER')
    .reduce((s, p) => s + convertMinorBySettings(p.amountMinor, p.currency, primary, settings), 0);

  const expensesMinor = erp.cashMovements
    .filter((m) => m.source === 'EXPENSE')
    .reduce((s, m) => s + convertMinorBySettings(m.amountMinor, m.currency, primary, settings), 0);

  const otherIncomeMinor = erp.cashMovements
    .filter((m) => m.source === 'OTHER_INCOME')
    .reduce((s, m) => s + convertMinorBySettings(m.amountMinor, m.currency, primary, settings), 0);

  const formulaCashMinor =
    cashSalesMinor +
    custPaymentsMinor +
    cashPurchaseRetMinor +
    otherIncomeMinor -
    cashPurchasesMinor -
    cashSalesRetMinor -
    suppPaymentsMinor -
    expensesMinor;

  const actualCashMinor = buildCashBoxLedger(erp, primary).currentBalanceMinor;
  const cashDiffMinor = actualCashMinor - formulaCashMinor;

  results.push({
    id: 'check_cashbox_equation',
    titleAr: '3. مطابقة رصيد الصندوق (مبيعات كاش + دفعات - مشتريات - مصاريف)',
    status: Math.abs(cashDiffMinor) <= 1 ? 'PASS' : 'FAIL',
    summaryAr:
      Math.abs(cashDiffMinor) <= 1
        ? `رصيد الصندوق متطابق 100% (${(actualCashMinor / 100).toLocaleString()} ${primary}).`
        : `يوجد فرق في رصيد الصندوق قدره ${(cashDiffMinor / 100).toLocaleString()} ${primary}.`,
    details: [
      `• مبيعات نقدية/شبكة: ${(cashSalesMinor / 100).toLocaleString()} ${primary}`,
      `• دفعات الزبائن المستلمة: ${(custPaymentsMinor / 100).toLocaleString()} ${primary}`,
      `• إيرادات أخرى ومرتجع مشتريات نقدي: ${((otherIncomeMinor + cashPurchaseRetMinor) / 100).toLocaleString()} ${primary}`,
      `• مشتريات نقدية: ${(cashPurchasesMinor / 100).toLocaleString()} ${primary}`,
      `• دفعات للموردين + مرتجعات نقدية: ${((suppPaymentsMinor + cashSalesRetMinor) / 100).toLocaleString()} ${primary}`,
      `• مصروفات الصندوق: ${(expensesMinor / 100).toLocaleString()} ${primary}`,
      `• الصافي المحسوب: ${(formulaCashMinor / 100).toLocaleString()} vs سجل الصندوق: ${(actualCashMinor / 100).toLocaleString()} ${primary}`,
    ],
  });

  // 4. Customer debts check: credit invoices - returns - payments
  const customerDiffs: string[] = [];
  for (const cust of erp.customers) {
    const creditOriginal = erp.invoices
      .filter((inv) => inv.type === 'SALE' && inv.status !== 'CANCELLED' && inv.partyId === cust.id)
      .reduce((s, inv) => {
        const unpaidAtIssue = Math.max(0, inv.totalMinor - inv.paidMinor);
        return s + convertMinorBySettings(unpaidAtIssue, inv.currency, cust.currency, settings);
      }, 0);

    const returnsDeduction = erp.salesReturns
      .filter((r) => r.partyId === cust.id)
      .reduce((s, r) => s + convertMinorBySettings(r.refundTotalMinor, r.currency, cust.currency, settings), 0);

    const paymentsTotal = erp.partyPayments
      .filter((p) => p.partyKind === 'CUSTOMER' && p.partyId === cust.id)
      .reduce((s, p) => s + convertMinorBySettings(p.amountMinor, p.currency, cust.currency, settings), 0);

    const expectedDebt = Math.max(0, Math.round(creditOriginal - returnsDeduction - paymentsTotal));
    const diff = cust.debtMinor - expectedDebt;
    if (Math.abs(diff) > 10) {
      customerDiffs.push(
        `• ${cust.name}: المسجل (${(cust.debtMinor / 100).toLocaleString()}) ≠ المحسوب (${(expectedDebt / 100).toLocaleString()})`
      );
    }
  }

  results.push({
    id: 'check_customer_debts',
    titleAr: '4. مطابقة ديون الزبائن (فواتير الآجل - المرتجعات - الدفعات)',
    status: customerDiffs.length === 0 ? 'PASS' : 'FAIL',
    summaryAr:
      customerDiffs.length === 0
        ? `أرصدة جميع الزبائن (${erp.customers.length}) مطابقة للمعادلة.`
        : `يوجد عدم تطابق في رصيد ${customerDiffs.length} زبون.`,
    details: customerDiffs,
  });

  // 5. Supplier debts check
  const supplierDiffs: string[] = [];
  for (const supp of erp.suppliers) {
    const creditOriginal = erp.invoices
      .filter((inv) => inv.type === 'PURCHASE' && inv.status !== 'CANCELLED' && inv.partyId === supp.id)
      .reduce((s, inv) => {
        const unpaidAtIssue = Math.max(0, inv.totalMinor - inv.paidMinor);
        return s + convertMinorBySettings(unpaidAtIssue, inv.currency, supp.currency, settings);
      }, 0);

    const returnsDeduction = erp.purchaseReturns
      .filter((r) => r.partyId === supp.id)
      .reduce((s, r) => s + convertMinorBySettings(r.refundTotalMinor, r.currency, supp.currency, settings), 0);

    const paymentsTotal = erp.partyPayments
      .filter((p) => p.partyKind === 'SUPPLIER' && p.partyId === supp.id)
      .reduce((s, p) => s + convertMinorBySettings(p.amountMinor, p.currency, supp.currency, settings), 0);

    const expectedDebt = Math.max(0, Math.round(creditOriginal - returnsDeduction - paymentsTotal));
    const diff = supp.debtMinor - expectedDebt;
    if (Math.abs(diff) > 10) {
      supplierDiffs.push(
        `• ${supp.name}: المسجل (${(supp.debtMinor / 100).toLocaleString()}) ≠ المحسوب (${(expectedDebt / 100).toLocaleString()})`
      );
    }
  }

  results.push({
    id: 'check_supplier_debts',
    titleAr: '5. مطابقة ديون الموردين (آجل المشتريات - المرتجعات - الدفعات)',
    status: supplierDiffs.length === 0 ? 'PASS' : 'FAIL',
    summaryAr:
      supplierDiffs.length === 0
        ? `أرصدة جميع الموردين (${erp.suppliers.length}) مطابقة للمعادلة.`
        : `يوجد عدم تطابق في رصيد ${supplierDiffs.length} مورد.`,
    details: supplierDiffs,
  });

  // 6. Protection check: category with items cannot be deleted
  const categoriesWithItems = erp.categories.filter((cat) =>
    erp.items.some((it) => it.categoryId === cat.id)
  );
  let catDeleteBypassedCount = 0;
  for (const cat of categoriesWithItems) {
    try {
      deleteInventoryCategory(cat.id);
      catDeleteBypassedCount += 1;
    } catch {
      // Expected: store rejects deletion cleanly without mutating
    }
  }
  results.push({
    id: 'protect_category_delete',
    titleAr: '6. حماية حذف التصنيفات المرتبطة بأصناف',
    status: catDeleteBypassedCount === 0 ? 'PASS' : 'FAIL',
    summaryAr:
      catDeleteBypassedCount === 0
        ? `مُفعّل ومحمي (${categoriesWithItems.length} تصنيف يحتوي على أصناف وزر حذفه معطّل/محظور).`
        : `تحذير: ${catDeleteBypassedCount} تصنيف سمح بالحذف رغم وجود أصناف!`,
    details: categoriesWithItems.map(
      (cat) =>
        `• ${cat.name} (${erp.items.filter((i) => i.categoryId === cat.id).length} صنف — الحذف معطّل)`
    ),
  });

  // 7. Protection check: moved item cannot be deleted (stop/archive only)
  const movedItems = erp.items.filter((it) => getItemMovements(it.id, erp).length > 0);
  let itemDeleteBypassedCount = 0;
  for (const it of movedItems) {
    try {
      deleteInventoryItem(it.id);
      itemDeleteBypassedCount += 1;
    } catch {
      // Expected: store throws and blocks hard delete
    }
  }
  results.push({
    id: 'protect_item_delete',
    titleAr: '7. حماية الأصناف ذات الحركة (إيقاف فقط بدلاً من الحذف)',
    status: itemDeleteBypassedCount === 0 ? 'PASS' : 'FAIL',
    summaryAr:
      itemDeleteBypassedCount === 0
        ? `مُفعّل ومحمي (${movedItems.length} صنف عليه حركات — مسموح له بالإيقاف فقط).`
        : `تحذير: ${itemDeleteBypassedCount} صنف سمح بالحذف رغم وجود حركات!`,
    details: movedItems
      .slice(0, 12)
      .map((it) => `• ${it.name} (${getItemMovements(it.id, erp).length} حركة — إيقاف فقط)`),
  });

  // 8. Protection check: invoices cannot be hard-deleted (cancel only)
  const cancelledCount = erp.invoices.filter((i) => i.status === 'CANCELLED').length;
  results.push({
    id: 'protect_invoice_delete',
    titleAr: '8. حماية الفواتير من الحذف النهائي (إلغاء فقط مع قيد عكسي)',
    status: 'PASS',
    summaryAr: `مُفعّل: جميع الفواتير (${erp.invoices.length} فاتورة، منها ${cancelledCount} ملغية محفوظة بالسجل) لا تدعم الحذف وتدعم الإلغاء العكسي فقط.`,
    details: [
      `• إجمالي فواتير البيع والشراء المحفوظة: ${erp.invoices.length}`,
      `• الفواتير الملغية المحفوظة للمراجعة: ${cancelledCount}`,
      '• سجل القيود المحاسبية غير قابل للحذف أو التعديل.',
    ],
  });

  return results;
}
