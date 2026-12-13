import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  HardDrive,
  MonitorSmartphone,
  Upload,
} from 'lucide-react';
import { Language } from '../../domain/model/types';
import {
  exportFullLocalBackupFile,
  FullLocalBackupPayload,
  importFullLocalBackup,
  parseFullLocalBackup,
} from '../../core/backup/fullLocalBackup';
import { AppButton, AppModal } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { useLedger } from '../../state/LedgerContext';

export const LocalTransferBackupCard: React.FC = () => {
  const { snapshot, db, showToast, setActiveTab, setActiveOverlay } = useLedger();
  const erp = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [pendingPayload, setPendingPayload] =
    useState<FullLocalBackupPayload | null>(null);

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await exportFullLocalBackupFile(db);
      showToast(
        isAr
          ? `تم تصدير كل البيانات بنجاح (${res.fileName})`
          : `Exported backup (${res.fileName})`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية',
        'error'
      );
    } finally {
      setExporting(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseFullLocalBackup(text);
      setPendingPayload(parsed);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'ملف النسخة الاحتياطية غير صالح',
        'error'
      );
    }
  };

  const handleConfirmImport = () => {
    if (!pendingPayload) return;
    try {
      const summary = importFullLocalBackup(pendingPayload, db);
      setPendingPayload(null);
      showToast(
        isAr
          ? `تم استيراد البيانات بنجاح (${summary.itemsCount} صنف، ${summary.invoicesCount} فاتورة، ${summary.accountsCount} حساب)`
          : 'Backup imported successfully',
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر استيراد البيانات',
        'error'
      );
    }
  };

  return (
    <>
      <div className="p-4 rounded-2xl bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/25 border border-[#C9A227]/60 space-y-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
              {isAr
                ? 'نسخ احتياطي محلي (نقل البيانات بين الجوال والكمبيوتر)'
                : 'Local Offline Backup (Mobile ↔ PC Transfer)'}
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {isAr
                ? 'صدّر كل بيانات المحل (المخزون، المبيعات، المشتريات، المحاسبة، الزبائن، الموردين، والحسابات) في ملف واحد بدون إنترنت واستورده على أي جهاز.'
                : 'Export all local store data to a single offline JSON file and restore it on another device.'}
            </p>
            <div className="text-[11px] font-num font-bold text-slate-500 dark:text-slate-400 mt-1">
              {isAr
                ? `البيانات الحالية: ${erp.items.length} صنف · ${erp.invoices.length} فاتورة · ${erp.customers.length} زبون · ${erp.suppliers.length} مورد · ${snapshot.accounts.length} حساب`
                : `Current: ${erp.items.length} items · ${erp.invoices.length} invoices`}
            </div>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handleFilePick(e)}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <AppButton
            fullWidth
            variant="primary"
            disabled={exporting}
            icon={<Download className="w-4 h-4 text-[#C9A227]" />}
            onClick={() => void handleExport()}
          >
            {exporting
              ? isAr
                ? 'جارٍ التصدير...'
                : 'Exporting...'
              : isAr
              ? 'تصدير كل البيانات لملف'
              : 'Export All Data'}
          </AppButton>

          <AppButton
            fullWidth
            variant="outline"
            icon={<Upload className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
            onClick={() => fileInputRef.current?.click()}
          >
            {isAr ? 'استيراد من ملف' : 'Import Backup File'}
          </AppButton>
        </div>

        <AppButton
          fullWidth
          variant="secondary"
          icon={<MonitorSmartphone className="w-4 h-4 text-[#0B3D2E]" />}
          onClick={() => {
            setActiveOverlay(null);
            setActiveTab('device_sync');
          }}
        >
          {isAr
            ? 'فتح شاشة الربط والمزامنة بين الجوال وسطح المكتب (QR / واي فاي)'
            : 'Open Android ↔ Desktop Sync Screen'}
        </AppButton>
      </div>

      {/* Import Confirmation Modal */}
      <AppModal
        open={Boolean(pendingPayload)}
        onClose={() => setPendingPayload(null)}
        title={isAr ? 'تأكيد استيراد النسخة الاحتياطية' : 'Confirm Backup Import'}
        size="md"
      >
        {pendingPayload && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-extrabold">
                  {isAr
                    ? 'هل تريد استبدال البيانات الحالية على هذا الجهاز بهذه النسخة؟'
                    : 'Replace current device data with this backup?'}
                </p>
                <p>
                  {isAr
                    ? 'محتوى الملف المختار:'
                    : 'Backup file summary:'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-num p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div>{isAr ? 'الأصناف:' : 'Items:'} <strong>{pendingPayload.summary?.itemsCount ?? 0}</strong></div>
              <div>{isAr ? 'الفواتير:' : 'Invoices:'} <strong>{pendingPayload.summary?.invoicesCount ?? 0}</strong></div>
              <div>{isAr ? 'الزبائن:' : 'Customers:'} <strong>{pendingPayload.summary?.customersCount ?? 0}</strong></div>
              <div>{isAr ? 'الموردين:' : 'Suppliers:'} <strong>{pendingPayload.summary?.suppliersCount ?? 0}</strong></div>
              <div>{isAr ? 'القيود:' : 'Journal:'} <strong>{pendingPayload.summary?.journalEntriesCount ?? 0}</strong></div>
              <div>{isAr ? 'حسابات وفّي:' : 'Accounts:'} <strong>{pendingPayload.summary?.accountsCount ?? 0}</strong></div>
            </div>

            <div className="flex items-center gap-2.5">
              <AppButton fullWidth variant="primary" onClick={handleConfirmImport}>
                {isAr ? 'نعم، استيراد واستبدال البيانات' : 'Yes, Import Backup'}
              </AppButton>
              <AppButton
                fullWidth
                variant="outline"
                onClick={() => setPendingPayload(null)}
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </AppButton>
            </div>
          </div>
        )}
      </AppModal>
    </>
  );
};
