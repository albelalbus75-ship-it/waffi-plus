import React, { useMemo, useState } from 'react';
import {
  Ban,
  Banknote,
  Edit3,
  FileSpreadsheet,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import {
  Currency,
  Language,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import { ErpParty, ErpPartyKind } from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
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
  EmptyState,
  SearchBar,
} from '../../core/designsystem/components';
import {
  deleteCustomerParty,
  deleteSupplierParty,
  recordCustomerPayment,
  recordSupplierPayment,
  saveCustomerParty,
  saveSupplierParty,
  toggleCustomerArchived,
  toggleSupplierArchived,
  useErpData,
} from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';

export const PartyDebtSection: React.FC<{
  kind: ErpPartyKind;
  displayCurrency: Currency;
}> = ({ kind, displayCurrency }) => {
  const { snapshot, activeUser, useCases, showToast } = useLedger();
  const { customers, suppliers, invoices, partyPayments, salesReturns, purchaseReturns, currencySettings } =
    useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const isCustomer = kind === 'CUSTOMER';

  const parties = isCustomer ? customers : suppliers;
  const invoiceType = isCustomer ? 'SALE' : 'PURCHASE';

  const [query, setQuery] = useState('');

  // Add / Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ErpParty | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  // Payment Modal
  const [payingParty, setPayingParty] = useState<ErpParty | null>(null);
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payDate, setPayDate] = useState(getTodayIsoDate());
  const [payNotes, setPayNotes] = useState('');

  // Account Statement Modal
  const [statementParty, setStatementParty] = useState<ErpParty | null>(null);

  // Delete Confirmation Modal
  const [pendingDelete, setPendingDelete] = useState<ErpParty | null>(null);

  const partyRows = useMemo(() => {
    return parties.map((party) => {
      const partyInvoices = invoices.filter(
        (inv) =>
          inv.type === invoiceType &&
          inv.status !== 'CANCELLED' &&
          inv.partyId === party.id
      );
      const totalTradeMinor = partyInvoices.reduce(
        (sum, inv) =>
          sum +
          convertMinorBySettings(
            inv.totalMinor,
            inv.currency,
            displayCurrency,
            currencySettings
          ),
        0
      );
      const remainingMinor = convertMinorBySettings(
        party.debtMinor,
        party.currency,
        displayCurrency,
        currencySettings
      );
      const paidMinor = Math.max(0, totalTradeMinor - remainingMinor);
      const allInvoicesCount = invoices.filter(
        (inv) => inv.type === invoiceType && inv.partyId === party.id
      ).length;

      return {
        party,
        totalTradeMinor,
        paidMinor,
        remainingMinor,
        allInvoicesCount,
      };
    });
  }, [parties, invoices, invoiceType, displayCurrency, currencySettings]);

  const filteredRows = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return partyRows.filter((row) => {
      if (!q) return true;
      return (
        row.party.name.toLowerCase().includes(q) ||
        (row.party.phone ? normalizeArabicDigits(row.party.phone).includes(q) : false)
      );
    });
  }, [partyRows, query]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (p: ErpParty) => {
    setEditing(p);
    setName(p.name);
    setPhone(p.phone ?? '');
    setNotes(p.notes ?? '');
    setFormOpen(true);
  };

  const handleSaveParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast(
        isAr
          ? isCustomer
            ? 'اسم الزبون مطلوب'
            : 'اسم المورد مطلوب'
          : 'Name is required',
        'error'
      );
      return;
    }

    if (isCustomer) {
      saveCustomerParty({
        id: editing?.id,
        name,
        phone,
        notes,
        currency: editing?.currency ?? displayCurrency,
      });
    } else {
      saveSupplierParty({
        id: editing?.id,
        name,
        phone,
        notes,
        currency: editing?.currency ?? displayCurrency,
      });
    }

    setFormOpen(false);
    showToast(
      editing
        ? isAr
          ? 'تم التعديل بنجاح'
          : 'Updated'
        : isAr
        ? 'تمت الإضافة بنجاح'
        : 'Added',
      'success'
    );
  };

  const openPayModal = (party: ErpParty) => {
    const debtInDisplay = convertMinorBySettings(
      party.debtMinor,
      party.currency,
      displayCurrency,
      currencySettings
    );
    setPayingParty(party);
    setPayAmountStr(debtInDisplay > 0 ? minorToInputString(debtInDisplay) : '');
    setPayDate(getTodayIsoDate());
    setPayNotes('');
  };

  const handleConfirmPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingParty) return;
    const amountMinor = parseAmountToMinorUnits(payAmountStr, true);
    if (!amountMinor || amountMinor <= 0) {
      showToast(isAr ? 'أدخل مبلغ سداد أكبر من صفر' : 'Enter valid amount', 'error');
      return;
    }

    try {
      const rec = isCustomer
        ? recordCustomerPayment({
            customerId: payingParty.id,
            amountMinor,
            currency: displayCurrency,
            date: payDate,
            userName: activeUser?.name ?? 'مدير النظام',
            notes: payNotes,
          })
        : recordSupplierPayment({
            supplierId: payingParty.id,
            amountMinor,
            currency: displayCurrency,
            date: payDate,
            userName: activeUser?.name ?? 'مدير النظام',
            notes: payNotes,
          });

      if (payingParty.ledgerAccountId) {
        try {
          useCases.recordTransaction({
            accountId: payingParty.ledgerAccountId,
            type: TransactionType.PAYMENT,
            direction: isCustomer ? TransactionDirection.IN : TransactionDirection.OUT,
            amountMinor,
            currency: displayCurrency,
            occurredAt: new Date().toISOString(),
            note: `${rec.paymentNumber}${payNotes ? ` · ${payNotes}` : ''}`,
            confirmCurrencyMismatch: true,
          });
        } catch {
          // ERP debt & cash box are already persisted
        }
      }

      setPayingParty(null);
      showToast(
        isAr
          ? `تم تسجيل السداد (${rec.paymentNumber}) وتحديث الدين والصندوق والقيود المحاسبية`
          : `Payment ${rec.paymentNumber} recorded`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل السداد', 'error');
    }
  };

  const handleToggleArchive = (party: ErpParty) => {
    const updated = isCustomer
      ? toggleCustomerArchived(party.id)
      : toggleSupplierArchived(party.id);
    showToast(
      updated.archived
        ? isAr
          ? `تم إيقاف ${isCustomer ? 'الزبون' : 'المورد'} "${updated.name}"`
          : `Stopped "${updated.name}"`
        : isAr
        ? `تم تفعيل "${updated.name}"`
        : `Activated "${updated.name}"`,
      'info'
    );
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    try {
      if (isCustomer) {
        deleteCustomerParty(pendingDelete.id);
      } else {
        deleteSupplierParty(pendingDelete.id);
      }
      setPendingDelete(null);
      showToast(
        isAr ? (isCustomer ? 'تم حذف الزبون' : 'تم حذف المورد') : 'Deleted',
        'info'
      );
    } catch (err) {
      setPendingDelete(null);
      showToast(err instanceof Error ? err.message : 'لا يمكن الحذف', 'error');
    }
  };

  const statementData = useMemo(() => {
    if (!statementParty) return { invs: [], pays: [], rets: [] };
    const invs = invoices
      .filter((i) => i.type === invoiceType && i.partyId === statementParty.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    const pays = partyPayments
      .filter((p) => p.partyKind === kind && p.partyId === statementParty.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    const rets = (isCustomer ? salesReturns : purchaseReturns)
      .filter((r) => r.partyId === statementParty.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    return { invs, pays, rets };
  }, [statementParty, invoices, invoiceType, partyPayments, kind, isCustomer, salesReturns, purchaseReturns]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SearchBar
          className="flex-1"
          value={query}
          onChange={setQuery}
          placeholder={
            isAr
              ? isCustomer
                ? 'ابحث باسم الزبون أو الجوال...'
                : 'ابحث باسم المورد أو الجوال...'
              : 'Search...'
          }
        />
        <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAdd}>
          {isAr ? (isCustomer ? 'إضافة زبون' : 'إضافة مورد') : 'Add'}
        </AppButton>
      </div>

      {parties.length === 0 ? (
        <EmptyState
          icon={isCustomer ? <Users className="w-6 h-6" /> : <Truck className="w-6 h-6" />}
          title={
            isAr
              ? isCustomer
                ? 'لا يوجد زبائن مسجلون بعد'
                : 'لا يوجد موردون مسجلون بعد'
              : 'No records yet'
          }
          description={
            isAr
              ? isCustomer
                ? 'أضف الزبائن لمتابعة الفواتير الآجلة والدفعات وكشف الحساب.'
                : 'أضف الموردين لمتابعة فواتير الشراء الآجلة والدفعات وكشف الحساب.'
              : 'Add parties to manage debts and statements.'
          }
          action={
            <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAdd}>
              {isAr ? (isCustomer ? 'إضافة زبون' : 'إضافة مورد') : 'Add'}
            </AppButton>
          }
        />
      ) : (
        <AppCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse min-w-[860px]">
              <thead>
                <tr className="bg-[#0B3D2E] text-white border-b-2 border-[#C9A227]">
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الاسم' : 'Name'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'الجوال' : 'Phone'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? (isCustomer ? 'إجمالي مشترياته' : 'إجمالي التوريدات') : 'Total'}
                  </th>
                  <th className="px-4 py-3 text-start text-xs font-bold">{isAr ? 'المدفوع' : 'Paid'}</th>
                  <th className="px-4 py-3 text-start text-xs font-bold">
                    {isAr ? (isCustomer ? 'المتبقي عليه' : 'المتبقي له (عليك)') : 'Remaining'}
                  </th>
                  <th className="px-4 py-3 text-center text-xs font-bold">{isAr ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.map(({ party, totalTradeMinor, paidMinor, remainingMinor, allInvoicesCount }) => {
                  const hasLinks = allInvoicesCount > 0 || remainingMinor > 0;
                  return (
                    <tr
                      key={party.id}
                      className={
                        party.archived
                          ? 'bg-slate-100/70 dark:bg-slate-900/60 opacity-75'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {party.name}
                          </span>
                          {party.archived && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-600 text-white">
                              {isAr ? 'موقوف' : 'Stopped'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-num text-slate-600 dark:text-slate-300">
                        {party.phone ? (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            {party.phone}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold font-num">
                        <span dir="ltr">{formatMinorAmount(totalTradeMinor, displayCurrency, lang)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs font-bold font-num text-emerald-700 dark:text-emerald-400">
                        <span dir="ltr">{formatMinorAmount(paidMinor, displayCurrency, lang)}</span>
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-extrabold font-num ${
                          remainingMinor > 0
                            ? isCustomer
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                            : 'text-slate-400'
                        }`}
                      >
                        <span dir="ltr">{formatMinorAmount(remainingMinor, displayCurrency, lang)}</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          <AppButton
                            size="sm"
                            variant="primary"
                            icon={<Banknote className="w-3.5 h-3.5 text-[#C9A227]" />}
                            onClick={() => openPayModal(party)}
                          >
                            {isAr ? (isCustomer ? 'سداد' : 'سداد للمورد') : 'Pay'}
                          </AppButton>
                          <AppButton
                            size="sm"
                            variant="outline"
                            icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                            onClick={() => setStatementParty(party)}
                          >
                            {isAr ? 'كشف حساب' : 'Statement'}
                          </AppButton>
                          <AppButton
                            size="sm"
                            variant="secondary"
                            icon={<Edit3 className="w-3.5 h-3.5" />}
                            onClick={() => openEdit(party)}
                          >
                            {isAr ? 'تعديل' : 'Edit'}
                          </AppButton>
                          {hasLinks ? (
                            <AppButton
                              size="sm"
                              variant="secondary"
                              icon={
                                party.archived ? (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                ) : (
                                  <Ban className="w-3.5 h-3.5" />
                                )
                              }
                              onClick={() => handleToggleArchive(party)}
                            >
                              {party.archived
                                ? isAr
                                  ? 'تفعيل'
                                  : 'Activate'
                                : isAr
                                ? 'إيقاف'
                                : 'Stop'}
                            </AppButton>
                          ) : (
                            <AppButton
                              size="sm"
                              variant="danger"
                              icon={<Trash2 className="w-3.5 h-3.5" />}
                              onClick={() => setPendingDelete(party)}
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

      {/* Add / Edit Modal */}
      <AppModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={
          editing
            ? isAr
              ? 'تعديل البيانات'
              : 'Edit'
            : isAr
            ? isCustomer
              ? 'إضافة زبون جديد'
              : 'إضافة مورد جديد'
            : 'Add'
        }
        size="md"
      >
        <form onSubmit={handleSaveParty} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'الاسم *' : 'Name *'}
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'الجوال' : 'Phone'}
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'ملاحظات' : 'Notes'}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <AppButton type="submit" fullWidth variant="primary">
              {isAr ? 'حفظ' : 'Save'}
            </AppButton>
            <AppButton type="button" fullWidth variant="outline" onClick={() => setFormOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Debt Payment Modal */}
      <AppModal
        open={Boolean(payingParty)}
        onClose={() => setPayingParty(null)}
        title={
          payingParty
            ? isAr
              ? `${isCustomer ? 'استلام سداد من الزبون' : 'تسجيل سداد للمورد'}: ${payingParty.name}`
              : `Payment: ${payingParty.name}`
            : ''
        }
        size="md"
      >
        {payingParty && (
          <form onSubmit={handleConfirmPayment} className="space-y-3.5">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-600 dark:text-slate-300">
                {isAr ? 'الرصيد المتبقي الحالي:' : 'Current Balance:'}
              </span>
              <span dir="ltr" className="text-sm font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]">
                {formatMinorAmount(
                  convertMinorBySettings(
                    payingParty.debtMinor,
                    payingParty.currency,
                    displayCurrency,
                    currencySettings
                  ),
                  displayCurrency,
                  lang
                )}
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? `مبلغ السداد (${displayCurrency}) *` : `Amount (${displayCurrency}) *`}
              </label>
              <input
                type="text"
                autoFocus
                inputMode="decimal"
                value={payAmountStr}
                onChange={(e) => setPayAmountStr(e.target.value)}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'التاريخ' : 'Date'}
              </label>
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {isAr ? 'ملاحظات (اختياري)' : 'Notes'}
              </label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full min-h-[40px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <AppButton type="submit" fullWidth variant="primary">
                {isAr ? 'تأكيد السداد' : 'Confirm Payment'}
              </AppButton>
              <AppButton
                type="button"
                fullWidth
                variant="outline"
                onClick={() => setPayingParty(null)}
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </AppButton>
            </div>
          </form>
        )}
      </AppModal>

      {/* Statement Modal */}
      <AppModal
        open={Boolean(statementParty)}
        onClose={() => setStatementParty(null)}
        title={
          statementParty
            ? isAr
              ? `كشف حساب: ${statementParty.name}`
              : `Statement: ${statementParty.name}`
            : ''
        }
        size="lg"
      >
        {statementParty && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/60 flex items-center justify-between">
              <div>
                <div className="text-xs text-[#E2C15A]">
                  {isAr
                    ? isCustomer
                      ? 'المتبقي على الزبون (لك):'
                      : 'المتبقي للمورد (عليك):'
                    : 'Remaining Balance:'}
                </div>
                <div dir="ltr" className="text-xl font-extrabold font-num mt-0.5 w-fit">
                  {formatMinorAmount(
                    convertMinorBySettings(
                      statementParty.debtMinor,
                      statementParty.currency,
                      displayCurrency,
                      currencySettings
                    ),
                    displayCurrency,
                    lang
                  )}
                </div>
              </div>
              <AppButton
                size="sm"
                variant="secondary"
                icon={<Printer className="w-3.5 h-3.5" />}
                onClick={() => window.print()}
              >
                {isAr ? 'طباعة' : 'Print'}
              </AppButton>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {statementData.invs.length === 0 &&
              statementData.pays.length === 0 &&
              statementData.rets.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  {isAr ? 'لا توجد حركات أو فواتير مسجلة.' : 'No history yet.'}
                </div>
              ) : (
                <>
                  {statementData.invs.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold font-num text-[#0B3D2E] dark:text-[#C9A227]">
                          {inv.invoiceNumber}
                        </span>{' '}
                        · <span className="font-num">{formatDateDisplay(inv.date, lang)}</span> ·{' '}
                        <span>
                          {inv.paymentMethod === 'CREDIT' ? (isAr ? 'آجل' : 'Credit') : isAr ? 'نقدي' : 'Paid'}
                        </span>
                        {inv.status === 'CANCELLED' && (
                          <span className="ms-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
                            {isAr ? 'ملغية' : 'Cancelled'}
                          </span>
                        )}
                      </div>
                      <span dir="ltr" className="font-bold font-num">
                        {formatMinorAmount(
                          convertMinorBySettings(
                            inv.totalMinor,
                            inv.currency,
                            displayCurrency,
                            currencySettings
                          ),
                          displayCurrency,
                          lang
                        )}
                      </span>
                    </div>
                  ))}
                  {statementData.pays.map((pay) => (
                    <div
                      key={pay.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-emerald-50/50 dark:bg-emerald-950/20"
                    >
                      <div>
                        <span className="font-bold font-num text-emerald-700 dark:text-emerald-400">
                          {pay.paymentNumber}
                        </span>{' '}
                        · <span className="font-num">{formatDateDisplay(pay.date, lang)}</span> ·{' '}
                        {isAr ? 'سداد دفعة' : 'Payment'}
                      </div>
                      <span dir="ltr" className="font-bold font-num text-emerald-700 dark:text-emerald-400">
                        -
                        {formatMinorAmount(
                          convertMinorBySettings(
                            pay.amountMinor,
                            pay.currency,
                            displayCurrency,
                            currencySettings
                          ),
                          displayCurrency,
                          lang
                        )}
                      </span>
                    </div>
                  ))}
                  {statementData.rets.map((ret) => (
                    <div
                      key={ret.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-amber-50/40 dark:bg-amber-950/20"
                    >
                      <div>
                        <span className="font-bold font-num text-amber-700">
                          {ret.returnNumber}
                        </span>{' '}
                        · <span className="font-num">{formatDateDisplay(ret.date, lang)}</span> ·{' '}
                        {isAr ? `مرتجع: ${ret.itemName}` : `Return: ${ret.itemName}`}
                      </div>
                      <span dir="ltr" className="font-bold font-num text-amber-700">
                        -
                        {formatMinorAmount(
                          convertMinorBySettings(
                            ret.refundTotalMinor,
                            ret.currency,
                            displayCurrency,
                            currencySettings
                          ),
                          displayCurrency,
                          lang
                        )}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>

            <AppButton fullWidth variant="outline" onClick={() => setStatementParty(null)}>
              {isAr ? 'إغلاق' : 'Close'}
            </AppButton>
          </div>
        )}
      </AppModal>

      {/* Delete Confirmation Modal */}
      <AppModal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={isAr ? 'تأكيد الحذف' : 'Confirm Delete'}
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
                ? `الاسم: "${pendingDelete?.name ?? ''}" · عدد السجلات المرتبطة: 0`
                : `Name: "${pendingDelete?.name ?? ''}" · Linked records: 0`}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <AppButton fullWidth variant="danger" onClick={handleConfirmDelete}>
              {isAr ? 'نعم، حذف' : 'Yes, Delete'}
            </AppButton>
            <AppButton fullWidth variant="outline" onClick={() => setPendingDelete(null)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </div>
      </AppModal>
    </div>
  );
};
