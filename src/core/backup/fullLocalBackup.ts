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

type SyncRecordLike = {
  id?: string;
  itemId?: string;
  updatedAt?: string;
  createdAt?: string;
  status?: string;
};

function getRecordStamp(rec: SyncRecordLike): string {
  return rec.updatedAt || rec.createdAt || '';
}

function mergeRecordArrays<T extends SyncRecordLike>(
  localArr: T[],
  incomingArr: unknown
): { merged: T[]; added: number; updated: number } {
  if (!Array.isArray(incomingArr)) {
    return { merged: localArr, added: 0, updated: 0 };
  }
  const map = new Map<string, T>();
  for (let i = 0; i < localArr.length; i += 1) {
    const rec = localArr[i];
    const key = rec.id || rec.itemId || `local_${i}`;
    map.set(key, rec);
  }

  let added = 0;
  let updated = 0;

  for (let i = 0; i < incomingArr.length; i += 1) {
    const inc = incomingArr[i] as T;
    if (!inc || typeof inc !== 'object') continue;
    const key = inc.id || inc.itemId || `inc_${Date.now()}_${i}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, inc);
      added += 1;
      continue;
    }

    // Never un-cancel an invoice if either device cancelled it
    if (existing.status === 'CANCELLED' && inc.status !== 'CANCELLED') {
      continue;
    }
    if (inc.status === 'CANCELLED' && existing.status !== 'CANCELLED') {
      map.set(key, inc);
      updated += 1;
      continue;
    }

    if (getRecordStamp(inc) > getRecordStamp(existing)) {
      map.set(key, inc);
      updated += 1;
    }
  }

  return { merged: Array.from(map.values()), added, updated };
}

export function mergeFullLocalBackup(
  payload: FullLocalBackupPayload,
  db: LocalLedgerDatabase
): { summary: FullLocalBackupSummary; addedCount: number; updatedCount: number } {
  if (typeof window === 'undefined') {
    throw new Error('التخزين المحلي غير متاح.');
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const key of ALL_BACKUP_KEYS) {
    if (key === DB_STORAGE_KEY) continue;
    if (!(key in payload.storage)) continue;
    const incomingVal = payload.storage[key];

    if (key === ERP_STORAGE_KEYS.currencySettings && incomingVal && typeof incomingVal === 'object') {
      const rawLocal = window.localStorage.getItem(key);
      const localObj = rawLocal ? (JSON.parse(rawLocal) as SyncRecordLike) : null;
      const incObj = incomingVal as SyncRecordLike;
      if (!localObj || getRecordStamp(incObj) > getRecordStamp(localObj)) {
        window.localStorage.setItem(key, JSON.stringify(incomingVal));
        updatedCount += 1;
      }
      continue;
    }

    if (key === ERP_STORAGE_KEYS.openingBalances && incomingVal && typeof incomingVal === 'object') {
      const rawLocal = window.localStorage.getItem(key);
      const localOb = rawLocal
        ? (JSON.parse(rawLocal) as { locked?: boolean; entries?: SyncRecordLike[] })
        : { entries: [] };
      const incOb = incomingVal as { locked?: boolean; entries?: SyncRecordLike[] };
      const { merged, added, updated } = mergeRecordArrays(
        Array.isArray(localOb.entries) ? localOb.entries : [],
        incOb.entries
      );
      addedCount += added;
      updatedCount += updated;
      window.localStorage.setItem(
        key,
        JSON.stringify({
          ...localOb,
          ...incOb,
          locked: Boolean(localOb.locked || incOb.locked),
          entries: merged,
        })
      );
      continue;
    }

    if (Array.isArray(incomingVal)) {
      const rawLocal = window.localStorage.getItem(key);
      let localArr: SyncRecordLike[] = [];
      if (rawLocal) {
        try {
          const parsed = JSON.parse(rawLocal);
          if (Array.isArray(parsed)) localArr = parsed as SyncRecordLike[];
        } catch {
          localArr = [];
        }
      }
      const { merged, added, updated } = mergeRecordArrays(localArr, incomingVal);
      addedCount += added;
      updatedCount += updated;
      window.localStorage.setItem(key, JSON.stringify(merged));
    }
  }

  const ledgerData = payload.storage[DB_STORAGE_KEY];
  if (ledgerData && typeof ledgerData === 'object') {
    const incoming = ledgerData as Record<string, unknown>;
    db.runInTransaction((draft) => {
      const mergeField = <T extends SyncRecordLike>(current: T[], incField: unknown): T[] => {
        const res = mergeRecordArrays(current, incField);
        addedCount += res.added;
        updatedCount += res.updated;
        return res.merged;
      };
      draft.accounts = mergeField(draft.accounts as SyncRecordLike[], incoming.accounts) as typeof draft.accounts;
      draft.ledger_transactions = mergeField(
        draft.ledger_transactions as SyncRecordLike[],
        incoming.ledger_transactions
      ) as typeof draft.ledger_transactions;
      draft.attachments = mergeField(
        draft.attachments as SyncRecordLike[],
        incoming.attachments
      ) as typeof draft.attachments;
      draft.cash_accounts = mergeField(
        draft.cash_accounts as SyncRecordLike[],
        incoming.cash_accounts
      ) as typeof draft.cash_accounts;
      draft.payment_promises = mergeField(
        draft.payment_promises as SyncRecordLike[],
        incoming.payment_promises
      ) as typeof draft.payment_promises;
      draft.reminders = mergeField(
        draft.reminders as SyncRecordLike[],
        incoming.reminders
      ) as typeof draft.reminders;
      draft.debt_receipts = mergeField(
        draft.debt_receipts as SyncRecordLike[],
        incoming.debt_receipts
      ) as typeof draft.debt_receipts;
      draft.vouchers = mergeField(
        draft.vouchers as SyncRecordLike[],
        incoming.vouchers
      ) as typeof draft.vouchers;
      draft.debt_payments = mergeField(
        draft.debt_payments as SyncRecordLike[],
        incoming.debt_payments
      ) as typeof draft.debt_payments;
    });
  }

  refreshErpListeners();
  const erp = getErpSnapshot();
  const ledger = db.getSnapshot();
  return {
    addedCount,
    updatedCount,
    summary: {
      itemsCount: erp.items.length,
      categoriesCount: erp.categories.length,
      invoicesCount: erp.invoices.length,
      customersCount: erp.customers.length,
      suppliersCount: erp.suppliers.length,
      journalEntriesCount: erp.journalEntries.length,
      accountsCount: ledger.accounts.length,
      transactionsCount: ledger.ledger_transactions.length,
    },
  };
}
