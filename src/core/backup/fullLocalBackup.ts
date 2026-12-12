import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { DB_STORAGE_KEY, LocalLedgerDatabase } from '../../data/local/database';
import { ERP_STORAGE_KEYS, getErpSnapshot, refreshErpListeners } from '../../data/local/erpStore';
import { getTodayIsoDate } from '../formatting/formatters';
import { triggerBlobDownload } from '../export/reportExporter';
import { APP_VERSION } from '../../version';

export interface FullLocalBackupSummary {
  itemsCount: number;
  categoriesCount: number;
  invoicesCount: number;
  customersCount: number;
  suppliersCount: number;
  journalEntriesCount: number;
  accountsCount: number;
  transactionsCount: number;
}

export interface FullLocalBackupPayload {
  format: 'waffi-plus-full-backup';
  version: number;
  appVersion: string;
  exportedAt: string;
  summary: FullLocalBackupSummary;
  storage: Record<string, unknown>;
}

const ALL_BACKUP_KEYS: string[] = [
  DB_STORAGE_KEY,
  ...Object.values(ERP_STORAGE_KEYS),
];

export function buildFullLocalBackup(db: LocalLedgerDatabase): FullLocalBackupPayload {
  const ledgerSnap = db.getSnapshot();
  const erpSnap = getErpSnapshot();

  const storage: Record<string, unknown> = {};
  if (typeof window !== 'undefined') {
    for (const key of ALL_BACKUP_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) {
        try {
          storage[key] = JSON.parse(raw);
        } catch {
          storage[key] = raw;
        }
      }
    }
  }
  if (!storage[DB_STORAGE_KEY]) {
    storage[DB_STORAGE_KEY] = ledgerSnap;
  }

  return {
    format: 'waffi-plus-full-backup',
    version: 1,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    summary: {
      itemsCount: erpSnap.items.length,
      categoriesCount: erpSnap.categories.length,
      invoicesCount: erpSnap.invoices.length,
      customersCount: erpSnap.customers.length,
      suppliersCount: erpSnap.suppliers.length,
      journalEntriesCount: erpSnap.journalEntries.length,
      accountsCount: ledgerSnap.accounts.length,
      transactionsCount: ledgerSnap.ledger_transactions.length,
    },
    storage,
  };
}

export async function exportFullLocalBackupFile(
  db: LocalLedgerDatabase
): Promise<{ fileName: string; summary: FullLocalBackupSummary }> {
  const payload = buildFullLocalBackup(db);
  const json = JSON.stringify(payload, null, 2);
  const fileName = `waffi-plus-backup-${getTodayIsoDate()}.json`;

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.writeFile({
        path: fileName,
        data: json,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      const uriRes = await Filesystem.getUri({
        path: fileName,
        directory: Directory.Cache,
      });
      await Share.share({
        title: fileName,
        url: uriRes.uri,
        dialogTitle: 'تصدير نسخة وفّي الاحتياطية',
      });
      return { fileName, summary: payload.summary };
    } catch {
      // Fallback to standard blob download if native share is unavailable
    }
  }

  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, fileName);
  return { fileName, summary: payload.summary };
}

export function parseFullLocalBackup(rawText: string): FullLocalBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('ملف النسخة الاحتياطية غير صالح (ليس بصيغة JSON صحيحة).');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as Partial<FullLocalBackupPayload>).format !== 'waffi-plus-full-backup' ||
    !(parsed as Partial<FullLocalBackupPayload>).storage ||
    typeof (parsed as Partial<FullLocalBackupPayload>).storage !== 'object'
  ) {
    throw new Error('هذا الملف ليس نسخة احتياطية صالحة لتطبيق وفّي بلس.');
  }

  return parsed as FullLocalBackupPayload;
}

export function importFullLocalBackup(
  payload: FullLocalBackupPayload,
  db: LocalLedgerDatabase
): FullLocalBackupSummary {
  if (typeof window === 'undefined') {
    throw new Error('التخزين المحلي غير متاح.');
  }

  const allowedKeys = new Set(ALL_BACKUP_KEYS);

  for (const key of ALL_BACKUP_KEYS) {
    if (key === DB_STORAGE_KEY) continue;
    if (key in payload.storage && allowedKeys.has(key)) {
      window.localStorage.setItem(key, JSON.stringify(payload.storage[key]));
    } else {
      window.localStorage.removeItem(key);
    }
  }

  const ledgerData = payload.storage[DB_STORAGE_KEY];
  if (ledgerData && typeof ledgerData === 'object') {
    const incoming = ledgerData as Record<string, unknown>;
    db.runInTransaction((draft) => {
      if (Array.isArray(incoming.accounts)) draft.accounts = incoming.accounts;
      if (Array.isArray(incoming.ledger_transactions))
        draft.ledger_transactions = incoming.ledger_transactions;
      if (Array.isArray(incoming.attachments)) draft.attachments = incoming.attachments;
      if (Array.isArray(incoming.cash_accounts)) draft.cash_accounts = incoming.cash_accounts;
      if (Array.isArray(incoming.payment_promises))
        draft.payment_promises = incoming.payment_promises;
      if (Array.isArray(incoming.reminders)) draft.reminders = incoming.reminders;
      if (Array.isArray(incoming.debt_receipts)) draft.debt_receipts = incoming.debt_receipts;
      if (Array.isArray(incoming.vouchers)) draft.vouchers = incoming.vouchers;
      if (Array.isArray(incoming.debt_payments)) draft.debt_payments = incoming.debt_payments;
      if (incoming.app_settings && typeof incoming.app_settings === 'object') {
        draft.app_settings = {
          ...draft.app_settings,
          ...(incoming.app_settings as typeof draft.app_settings),
        };
      }
    });
  }

  refreshErpListeners();
  const erp = getErpSnapshot();
  const ledger = db.getSnapshot();
  return {
    itemsCount: erp.items.length,
    categoriesCount: erp.categories.length,
    invoicesCount: erp.invoices.length,
    customersCount: erp.customers.length,
    suppliersCount: erp.suppliers.length,
    journalEntriesCount: erp.journalEntries.length,
    accountsCount: ledger.accounts.length,
    transactionsCount: ledger.ledger_transactions.length,
  };
}
