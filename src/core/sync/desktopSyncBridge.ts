import { FullLocalBackupPayload, FullLocalBackupSummary } from '../backup/fullLocalBackup';

export interface LanIpInfo {
  name: string;
  address: string;
}

export interface SyncLogEntry {
  id: string;
  time: string;
  direction: 'PULL_TO_MOBILE' | 'MERGE_FROM_MOBILE' | 'PUSH_FROM_MOBILE';
  deviceName: string;
  summary?: FullLocalBackupSummary;
}

export interface DesktopSyncStatus {
  running: boolean;
  port: number;
  pin: string;
  deviceName: string;
  ips: LanIpInfo[];
  primaryUrl: string;
  hasPayload: boolean;
  summary: FullLocalBackupSummary | null;
  syncLog: SyncLogEntry[];
}

export interface IncomingSyncEvent {
  payload: FullLocalBackupPayload;
  mode: 'MERGE' | 'REPLACE';
  deviceName: string;
  receivedAt: string;
}

export interface ElectronUpdaterEvent {
  type: 'checking' | 'available' | 'not-available' | 'progress' | 'downloaded' | 'error';
  info?: {
    version?: string;
    releaseDate?: string;
    releaseNotes?: string;
    totalSizeBytes?: number;
  };
  percent?: number;
  transferred?: number;
  total?: number;
  bytesPerSecond?: number;
  message?: string;
}

export interface WaffiDesktopBridge {
  isElectron: boolean;
  platform: string;
  arch: string;
  syncStartServer?: (payload: FullLocalBackupPayload) => Promise<DesktopSyncStatus>;
  syncStopServer?: () => Promise<DesktopSyncStatus>;
  syncRegeneratePin?: () => Promise<DesktopSyncStatus>;
  syncGetStatus?: () => Promise<DesktopSyncStatus>;
  syncUpdateSnapshot?: (payload: FullLocalBackupPayload) => Promise<{ ok: boolean }>;
  onSyncIncoming?: (cb: (event: IncomingSyncEvent) => void) => () => void;
  updaterCheck?: () => Promise<{ ok: boolean; version?: string; error?: string }>;
  updaterDownload?: () => Promise<{ ok: boolean; error?: string }>;
  updaterInstallAndRestart?: () => Promise<{ ok: boolean }>;
  updaterSetAutoCheck?: (enabled: boolean) => Promise<{ ok: boolean; autoCheck: boolean }>;
  savePreUpdateBackup?: (
    fileName: string,
    content: string
  ) => Promise<{ ok: boolean; path?: string; directory?: string; error?: string }>;
  saveGeminiApiKey?: (key: string) => Promise<{ ok: boolean; error?: string }>;
  loadGeminiApiKey?: () => Promise<{ ok: boolean; key: string; error?: string }>;
  onUpdaterEvent?: (cb: (event: ElectronUpdaterEvent) => void) => () => void;
}

export function getWaffiDesktopBridge(): WaffiDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { waffiDesktop?: WaffiDesktopBridge };
  return win.waffiDesktop ?? null;
}
