import React, { useMemo, useState } from 'react';
import {
  Ban,
  Edit3,
  FileSpreadsheet,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Truck,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { ErpParty } from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';
import {
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
  SearchBar,
} from '../../core/designsystem/components';
import {
  deleteSupplierParty,
  saveSupplierParty,
  toggleSupplierArchived,
  useErpData,
} from '../../data/local/erpStore';
import { convertMinorBySettings } from '../../core/erp/currencyUtils';
import { useLedger } from '../../state/LedgerContext';

export const SuppliersSection: React.FC<{ displayCurrency: Currency }> = ({
  displayCurrency,
}) => {
  const { snapshot, showToast } = useLedger();
  const { suppliers, invoices, purchaseReturns, currencySettings } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ErpParty | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  const [pendingDelete, setPendingDelete] = useState<ErpParty | null>(null);
  const [statementSupplier, setStatementSupplier] = useState<ErpParty | null>(null);

  const invoiceCountBySupplier = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of invoices) {
      if (inv.type === 'PURCHASE' && inv.partyId) {
        map.set(inv.partyId, (map.get(inv.partyId) ?? 0) + 1);
      }
    }
    return map;
  }, [invoices]);

  const filteredSuppliers = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return suppliers.filter((s) => {
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.phone ? normalizeArabicDigits(s.phone).includes(q) : false)
      );
    });
  }, [suppliers, query]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (supp: ErpParty) => {
    setEditing(supp);
    setName(supp.name);
    setPhone(supp.phone ?? '');
    setNotes(supp.notes ?? '');
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast(isAr ? 'اسم المورد إلزامي' : 'Supplier name required', 'error');
      return;
    }
    saveSupplierParty({
      id: editing?.id,
      name,
      phone,
      notes,
      currency: editing?.currency ?? displayCurrency,
    });
    setFormOpen(false);
    showToast(
      editing
        ? isAr
          ? 'تم تعديل بيانات المورد'
          : 'Supplier updated'
        : isAr
        ? 'تمت إضافة المورد'
        : 'Supplier added',
      'success'
    );
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    try {
      deleteSupplierParty(pendingDelete.id);
      setPendingDelete(null);
      showToast(isAr ? 'تم حذف المورد' : 'Supplier deleted', 'info');
    } catch (err) {
      setPendingDelete(null);
      showToast(err instanceof Error ? err.message : 'لا يمكن حذف هذا المورد', 'error');
    }
  };

  const handleToggleArchive = (supp: ErpParty) => {
    const updated = toggleSupplierArchived(supp.id);
    showToast(
      updated.archived
        ? isAr
          ? `تم إيقاف المورد "${updated.name}"`
          : `Supplier "${updated.name}" stopped`
        : isAr
        ? `تمت إعادة تفعيل المورد "${updated.name}"`
        : `Supplier "${updated.name}" activated`,
      'info'
    );
  };

  const statementRecords = useMemo(() => {
    if (!statementSupplier) return { invs: [], rets: [] };
    const invs = invoices
      .filter((i) => i.type === 'PURCHASE' && i.partyId === statementSupplier.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    const rets = purchaseReturns
      .filter((r) => r.partyId === statementSupplier.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    return { invs, rets };
  }, [statementSupplier, invoices, purchaseReturns]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SearchBar
          className="flex-1"
          value={query}
          onChange={setQuery}
          placeholder={isAr ? 'ابحث باسم المورد أو الجوال...' : 'Search supplier...'}
        />
        <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAdd}>
          {isAr ? 'إضافة مورد' : 'Add Supplier'}
        </AppButton>
      </div>

      {suppliers.length === 0 ? (
        <EmptyState
          icon={<Truck className="w-6 h-6" />}
          title={isAr ? 'لا يوجد موردون مسجلون بعد' : 'No suppliers yet'}
          description={
            isAr
              ? 'أضف الموردين لمتابعة فواتير المشتريات والرصيد المستحق لكل مورد وكشف حسابه.'
              : 'Add suppliers to track purchases and payables.'
          }
          action={
            <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAdd}>
              {isAr ? 'إضافة أول مورد' : 'Add First Supplier'}
            </AppButton>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 items-stretch">
          {filteredSuppliers.map((supp) => {
            const invCount = invoiceCountBySupplier.get(supp.id) ?? 0;
            const debtDisp = convertMinorBySettings(
              supp.debtMinor,
              supp.currency,
              displayCurrency,
              currencySettings
            );

            return (
              <AppCard
                key={supp.id}
                padding="sm"
                className={`h-full flex flex-col justify-between gap-3 overflow-hidden ${
                  supp.archived ? 'opacity-75 bg-slate-50 dark:bg-slate-900/60' : ''
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center shrink-0">
                        <Truck className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {supp.name}
                          </h3>
                          {supp.archived && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-600 text-white">
                              {isAr ? 'موقوف' : 'Stopped'}
                            </span>
                          )}
                        </div>
                        {supp.phone && (
                          <div className="flex items-center gap-1 text-xs font-num text-slate-500 mt-0.5">
                            <Phone className="w-3 h-3" />
                            <span>{supp.phone}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-num px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                      {invCount} {isAr ? 'فاتورة' : 'inv'}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      {debtDisp > 0
                        ? isAr
                          ? 'الرصيد له (عليك):'
                          : 'Payable (Owed):'
                        : isAr
                        ? 'الرصيد:'
                        : 'Balance:'}
                    </span>
                    <span
                      dir="ltr"
                      className={`font-extrabold font-num ${
                        debtDisp > 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {formatMinorAmount(debtDisp, displayCurrency, lang)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <AppButton
                    size="sm"
                    fullWidth
                    variant="primary"
                    icon={<FileSpreadsheet className="w-3.5 h-3.5 text-[#C9A227]" />}
                    onClick={() => setStatementSupplier(supp)}
                  >
                    {isAr ? 'كشف حساب المورد' : 'Supplier Statement'}
                  </AppButton>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(supp)}
                      className="w-full min-w-0 min-h-[34px] px-2 py-1 rounded-xl bg-white dark:bg-slate-900 border border-[#0B3D2E] dark:border-emerald-500 text-[#0B3D2E] dark:text-emerald-400 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 shrink-0" />
                      <span>{isAr ? 'تعديل' : 'Edit'}</span>
                    </button>

                    {invCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => handleToggleArchive(supp)}
                        className="w-full min-w-0 min-h-[34px] px-2 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        {supp.archived ? (
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Ban className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          {supp.archived
                            ? isAr
                              ? 'تفعيل'
                              : 'Activate'
                            : isAr
                            ? 'إيقاف المورد'
                            : 'Stop'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDelete(supp)}
                        className="w-full min-w-0 min-h-[34px] px-2 py-1 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{isAr ? 'حذف' : 'Delete'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </AppCard>
            );
          })}
        </div>
      )}

      {/* Add / Edit Supplier Modal */}
      <AppModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={
          editing
            ? isAr
              ? 'تعديل بيانات المورد'
              : 'Edit Supplier'
            : isAr
            ? 'إضافة مورد جديد'
            : 'Add Supplier'
        }
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {isAr ? 'اسم المورد *' : 'Supplier Name *'}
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
              {isAr ? 'رقم الجوال' : 'Phone'}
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

      {/* Supplier Account Statement Modal */}
      <AppModal
        open={Boolean(statementSupplier)}
        onClose={() => setStatementSupplier(null)}
        title={
          statementSupplier
            ? isAr
              ? `كشف حساب المورد: ${statementSupplier.name}`
              : `Statement: ${statementSupplier.name}`
            : ''
        }
        size="lg"
      >
        {statementSupplier && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/60 flex items-center justify-between">
              <div>
                <div className="text-xs text-[#E2C15A]">
                  {isAr ? 'الرصيد المستحق للمورد (عليك):' : 'Balance Owed to Supplier:'}
                </div>
                <div dir="ltr" className="text-xl font-extrabold font-num mt-0.5 w-fit">
                  {formatMinorAmount(
                    convertMinorBySettings(
                      statementSupplier.debtMinor,
                      statementSupplier.currency,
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

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {isAr
                  ? `فواتير الشراء (${statementRecords.invs.length}) ومرتجعات المشتريات (${statementRecords.rets.length})`
                  : 'Invoices & Returns'}
              </div>
              {statementRecords.invs.length === 0 && statementRecords.rets.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  {isAr ? 'لا توجد حركات مسجلة لهذا المورد بعد.' : 'No transactions yet.'}
                </p>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                  {statementRecords.invs.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold font-num text-[#0B3D2E] dark:text-[#C9A227]">
                          {inv.invoiceNumber}
                        </span>{' '}
                        · <span className="font-num">{formatDateDisplay(inv.date, lang)}</span>
                        {inv.status === 'CANCELLED' && (
                          <span className="ms-2 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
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
                  {statementRecords.rets.map((ret) => (
                    <div
                      key={ret.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-amber-50/40 dark:bg-amber-950/20"
                    >
                      <div>
                        <span className="font-bold font-num text-amber-700">
                          {ret.returnNumber}
                        </span>{' '}
                        · {ret.itemName} ({ret.returnedQty})
                      </div>
                      <span dir="ltr" className="font-bold font-num text-emerald-700">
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
                </div>
              )}
            </div>

            <AppButton
              fullWidth
              variant="outline"
              onClick={() => setStatementSupplier(null)}
            >
              {isAr ? 'إغلاق' : 'Close'}
            </AppButton>
          </div>
        )}
      </AppModal>

      {/* Delete Confirmation Modal (only when 0 invoices) */}
      <AppModal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={isAr ? 'تأكيد حذف المورد' : 'Confirm Delete Supplier'}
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
                ? `المورد: "${pendingDelete?.name ?? ''}" · عدد السجلات المرتبطة: 0`
                : `Supplier: "${pendingDelete?.name ?? ''}" · Linked records: 0`}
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
