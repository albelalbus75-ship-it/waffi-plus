import { Currency } from '../../domain/model/types';
import { ErpSnapshot } from '../../domain/model/erpTypes';
import { convertMinorBySettings } from './currencyUtils';

export interface UnifiedCashLedgerRow {
  id: string;
  date: string;
  createdAt: string;
  direction: 'IN' | 'OUT';
  typeLabelAr: string;
  description: string;
  amountMinor: number;
  runningBalanceMinor: number;
}

export function buildCashBoxLedger(
  erp: ErpSnapshot,
  displayCurrency: Currency
): {
  rows: UnifiedCashLedgerRow[];
  totalInMinor: number;
  totalOutMinor: number;
  currentBalanceMinor: number;
} {
  const settings = erp.currencySettings;
  const invoiceMap = new Map(erp.invoices.map((i) => [i.id, i]));
  const raw: Array<Omit<UnifiedCashLedgerRow, 'runningBalanceMinor'>> = [];

  for (const inv of erp.invoices) {
    if (inv.status === 'CANCELLED') continue;
    const paidDisplay = convertMinorBySettings(
      inv.paidMinor,
      inv.currency,
      displayCurrency,
      settings
    );
    if (inv.type === 'SALE' && inv.paymentMethod !== 'CREDIT' && paidDisplay > 0) {
      raw.push({
        id: `cash_inv_${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt,
        direction: 'IN',
        typeLabelAr: inv.paymentMethod === 'CARD' ? 'مبيعات شبكة' : 'مبيعات كاش',
        description: `فاتورة مبيعات ${inv.invoiceNumber} (${inv.partyName || 'زبون نقدي'})`,
        amountMinor: paidDisplay,
      });
    } else if (inv.type === 'PURCHASE' && inv.paymentMethod !== 'CREDIT' && paidDisplay > 0) {
      raw.push({
        id: `cash_pur_${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt,
        direction: 'OUT',
        typeLabelAr: 'مشتريات كاش',
        description: `فاتورة مشتريات ${inv.invoiceNumber} (${inv.partyName || 'مورد نقدي'})`,
        amountMinor: paidDisplay,
      });
    }
  }

  for (const ret of erp.salesReturns) {
    const parent = invoiceMap.get(ret.invoiceId);
    if (!parent || parent.status === 'CANCELLED' || parent.paymentMethod === 'CREDIT') continue;
    const amt = convertMinorBySettings(
      ret.refundTotalMinor,
      ret.currency,
      displayCurrency,
      settings
    );
    if (amt > 0) {
      raw.push({
        id: `cash_sret_${ret.id}`,
        date: ret.date,
        createdAt: ret.createdAt,
        direction: 'OUT',
        typeLabelAr: 'مرتجع مبيعات نقدي',
        description: `مرتجع ${ret.returnNumber} (${ret.itemName})`,
        amountMinor: amt,
      });
    }
  }

  for (const ret of erp.purchaseReturns) {
    const parent = invoiceMap.get(ret.invoiceId);
    if (!parent || parent.status === 'CANCELLED' || parent.paymentMethod === 'CREDIT') continue;
    const amt = convertMinorBySettings(
      ret.refundTotalMinor,
      ret.currency,
      displayCurrency,
      settings
    );
    if (amt > 0) {
      raw.push({
        id: `cash_pret_${ret.id}`,
        date: ret.date,
        createdAt: ret.createdAt,
        direction: 'IN',
        typeLabelAr: 'مرتجع مشتريات نقدي',
        description: `مرتجع ${ret.returnNumber} (${ret.itemName})`,
        amountMinor: amt,
      });
    }
  }

  for (const pay of erp.partyPayments) {
    const amt = convertMinorBySettings(
      pay.amountMinor,
      pay.currency,
      displayCurrency,
      settings
    );
    if (amt <= 0) continue;
    raw.push({
      id: `cash_pay_${pay.id}`,
      date: pay.date,
      createdAt: pay.createdAt,
      direction: pay.partyKind === 'CUSTOMER' ? 'IN' : 'OUT',
      typeLabelAr: pay.partyKind === 'CUSTOMER' ? 'سداد زبون' : 'سداد لمورد',
      description: `${pay.paymentNumber} — ${pay.partyName}${pay.notes ? ` (${pay.notes})` : ''}`,
      amountMinor: amt,
    });
  }

  for (const mov of erp.cashMovements) {
    const amt = convertMinorBySettings(
      mov.amountMinor,
      mov.currency,
      displayCurrency,
      settings
    );
    if (amt <= 0) continue;
    raw.push({
      id: `cash_mov_${mov.id}`,
      date: mov.date,
      createdAt: mov.createdAt,
      direction: mov.direction,
      typeLabelAr: mov.source === 'EXPENSE' ? `مصروف: ${mov.category}` : `إيراد: ${mov.category}`,
      description: mov.notes ? `${mov.category} — ${mov.notes}` : mov.category,
      amountMinor: amt,
    });
  }

  const chronological = [...raw].sort((a, b) =>
    a.date !== b.date ? a.date.localeCompare(b.date) : a.createdAt.localeCompare(b.createdAt)
  );

  let running = 0;
  let totalInMinor = 0;
  let totalOutMinor = 0;

  const withBalance: UnifiedCashLedgerRow[] = chronological.map((row) => {
    if (row.direction === 'IN') {
      totalInMinor += row.amountMinor;
      running += row.amountMinor;
    } else {
      totalOutMinor += row.amountMinor;
      running -= row.amountMinor;
    }
    return {
      ...row,
      runningBalanceMinor: running,
    };
  });

  return {
    rows: withBalance.reverse(),
    totalInMinor,
    totalOutMinor,
    currentBalanceMinor: running,
  };
}

export function calculateProfitAndLoss(
  erp: ErpSnapshot,
  displayCurrency: Currency,
  datePrefix?: string
): {
  grossSalesMinor: number;
  salesReturnsMinor: number;
  netSalesMinor: number;
  cogsMinor: number;
  grossProfitMinor: number;
  expensesMinor: number;
  otherIncomeMinor: number;
  netProfitMinor: number;
  netProfitWithOtherIncomeMinor: number;
} {
  const settings = erp.currencySettings;
  const matchesDate = (dateStr: string) =>
    !datePrefix ? true : dateStr.startsWith(datePrefix);

  let grossSalesMinor = 0;
  let cogsMinor = 0;

  for (const inv of erp.invoices) {
    if (inv.type !== 'SALE' || inv.status === 'CANCELLED' || !matchesDate(inv.date)) {
      continue;
    }
    grossSalesMinor += convertMinorBySettings(
      inv.totalMinor,
      inv.currency,
      displayCurrency,
      settings
    );
    for (const line of inv.items) {
      const effectiveQty = Math.max(0, line.quantity - (line.returnedQty ?? 0));
      const lineCost = Math.round(effectiveQty * line.purchasePriceMinor);
      cogsMinor += convertMinorBySettings(
        lineCost,
        inv.currency,
        displayCurrency,
        settings
      );
    }
  }

  let salesReturnsMinor = 0;
  for (const ret of erp.salesReturns) {
    const parent = erp.invoices.find((i) => i.id === ret.invoiceId);
    if (parent?.status === 'CANCELLED' || !matchesDate(ret.date)) continue;
    salesReturnsMinor += convertMinorBySettings(
      ret.refundTotalMinor,
      ret.currency,
      displayCurrency,
      settings
    );
  }

  let expensesMinor = 0;
  let otherIncomeMinor = 0;
  for (const mov of erp.cashMovements) {
    if (!matchesDate(mov.date)) continue;
    const amt = convertMinorBySettings(
      mov.amountMinor,
      mov.currency,
      displayCurrency,
      settings
    );
    if (mov.source === 'EXPENSE') expensesMinor += amt;
    else otherIncomeMinor += amt;
  }

  const netSalesMinor = grossSalesMinor - salesReturnsMinor;
  const grossProfitMinor = netSalesMinor - cogsMinor;
  const netProfitMinor = netSalesMinor - cogsMinor - expensesMinor;
  const netProfitWithOtherIncomeMinor = netProfitMinor + otherIncomeMinor;

  return {
    grossSalesMinor,
    salesReturnsMinor,
    netSalesMinor,
    cogsMinor,
    grossProfitMinor,
    expensesMinor,
    otherIncomeMinor,
    netProfitMinor,
    netProfitWithOtherIncomeMinor,
  };
}
