import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { FileOpener } from '@capacitor-community/file-opener';
import { LocalLedgerDatabase } from '../../data/local/database';
import {
  buildFullLocalBackup,
  FullLocalBackupPayload,
  FullLocalBackupSummary,
  importFullLocalBackup,
  parseFullLocalBackup,
} from '../backup/fullLocalBackup';
import { getWaffiDesktopBridge } from '../sync/desktopSyncBridge';
import { APP_VERSION } from '../../version';

export const GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/albelalbus75-ship-it/waffi-plus/releases/latest';

export const WAFFI_LATEST_APK_URL =
  'https://github.com/albelalbus75-ship-it/waffi-plus/releases/latest/download/waffi-plus.apk';

const AUTO_UPDATE_ENABLED_KEY = 'waffi_auto_update_check_enabled';
const LAST_AUTO_CHECK_DATE_KEY = 'waffi_last_auto_update_check_ymd';
const PRE_UPDATE_BACKUP_STORAGE_KEY = 'waffi_plus_pre_update_backup_v1';

export interface AppReleaseInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseName: string;
  releaseNotes: string;
  downloadUrl: string;
  assetSizeBytes?: number;
  publishedAt?: string;
}

export type UpdateCheckResult =
  | {
      status: 'update_available';
      release: AppReleaseInfo;
    }
  | {
      status: 'up_to_date';
      currentVersion: string;
      latestVersion: string;
      publishedAt?: string;
      releaseNotes?: string;
      message: string;
    }
  | {
      status: 'offline';
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

export interface InstallUpdateResult {
  success: boolean;
  platform: 'android' | 'electron' | 'web';
  downloadedFilePath?: string;
  needsUnknownSourcesPermission?: boolean;
  message: string;
}

export interface PreUpdateBackupMeta {
  createdAt: string;
  fromVersion: string;
  savedLocation: string;
  summary: FullLocalBackupSummary;
}

export function normalizeVersionString(raw: string): string {
  return (raw || '').trim().replace(/^v/i, '').split('-')[0].trim();
}

export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersionString(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = normalizeVersionString(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function getAutoUpdateCheckEnabled(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_UPDATE_ENABLED_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoUpdateCheckEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_UPDATE_ENABLED_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
  const bridge = getWaffiDesktopBridge();
  if (bridge?.updaterSetAutoCheck) {
    void bridge.updaterSetAutoCheck(enabled);
  }
}

function getTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shouldRunDailyAutoUpdateCheck(): boolean {
  if (!getAutoUpdateCheckEnabled()) return false;
  try {
    const lastYmd = localStorage.getItem(LAST_AUTO_CHECK_DATE_KEY);
    return lastYmd !== getTodayYmd();
  } catch {
    return false;
  }
}

export function markDailyAutoUpdateCheckDone(): void {
  try {
    localStorage.setItem(LAST_AUTO_CHECK_DATE_KEY, getTodayYmd());
  } catch {
    // ignore storage errors
  }
}

/**
 * Automatic pre-update safety backup before downloading/installing any update.
 * Never deletes live data; saves into localStorage + Electron userData/backup or Android Documents/waffi-plus/backup.
 */
export async function createPreUpdateSafetyBackup(
  db: LocalLedgerDatabase
): Promise<PreUpdateBackupMeta> {
  const payload = buildFullLocalBackup(db);
  const json = JSON.stringify(payload, null, 2);
  const fileName = `waffi-plus-pre-update-v${APP_VERSION}-${getTodayYmd()}.json`;
  let savedLocation = 'localStorage';

  try {
    localStorage.setItem(
      PRE_UPDATE_BACKUP_STORAGE_KEY,
      JSON.stringify({
        createdAt: payload.exportedAt,
        fromVersion: APP_VERSION,
        payload,
      })
    );
  } catch {
    // ignore quota warning if localStorage is full; disk save still runs
  }

  const bridge = getWaffiDesktopBridge();
  if (bridge?.savePreUpdateBackup) {
    const res = await bridge.savePreUpdateBackup(fileName, json);
    if (res.ok && res.path) {
      savedLocation = res.path;
    }
  } else if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.writeFile({
        path: `waffi-plus/backup/${fileName}`,
        data: json,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      savedLocation = `Documents/waffi-plus/backup/${fileName}`;
    } catch {
      try {
        await Filesystem.writeFile({
          path: `backup/${fileName}`,
          data: json,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
          recursive: true,
        });
        savedLocation = `Cache/backup/${fileName}`;
      } catch {
        // localStorage snapshot already saved
      }
    }
  }

  return {
    createdAt: payload.exportedAt,
    fromVersion: APP_VERSION,
    savedLocation,
    summary: payload.summary,
  };
}

export function getPreUpdateBackupMeta(): PreUpdateBackupMeta | null {
  try {
    const raw = localStorage.getItem(PRE_UPDATE_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      createdAt?: string;
      fromVersion?: string;
      payload?: FullLocalBackupPayload;
    };
    if (!parsed.payload || !parsed.payload.summary) return null;
    return {
      createdAt: parsed.createdAt || parsed.payload.exportedAt,
      fromVersion: parsed.fromVersion || parsed.payload.appVersion || APP_VERSION,
      savedLocation: 'localStorage + backup',
      summary: parsed.payload.summary,
    };
  } catch {
    return null;
  }
}

export function restorePreUpdateSafetyBackup(
  db: LocalLedgerDatabase
): FullLocalBackupSummary {
  const raw = localStorage.getItem(PRE_UPDATE_BACKUP_STORAGE_KEY);
  if (!raw) {
    throw new Error('لا توجد نسخة احتياطية مسجلة لما قبل التحديث.');
  }
  const parsed = JSON.parse(raw) as { payload?: unknown };
  const validPayload = parseFullLocalBackup(JSON.stringify(parsed.payload));
  return importFullLocalBackup(validPayload, db);
}

/**
 * Checks GitHub Releases API for the latest release of waffi-plus and selects the platform asset.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      message: 'تحقق من اتصالك بالإنترنت للمتابعة.',
    };
  }

  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);

    const response = await fetch(GITHUB_LATEST_RELEASE_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    window.clearTimeout(timeoutId);

    if (response.status === 404) {
      return {
        status: 'up_to_date',
        currentVersion: APP_VERSION,
        latestVersion: APP_VERSION,
        message: 'أنت على أحدث نسخة ✅',
      };
    }

    if (!response.ok) {
      return {
        status: 'error',
        message: 'تحقق من اتصالك بالإنترنت وحاول مجدداً.',
      };
    }

    const data = (await response.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
    };

    const rawTag = (data.tag_name || data.name || APP_VERSION).trim();
    const latestVersion = normalizeVersionString(rawTag) || APP_VERSION;

    const desktopBridge = getWaffiDesktopBridge();
    const isDesktop = Boolean(desktopBridge?.isElectron);
    const desktopArch = desktopBridge?.arch === 'ia32' ? '32bit' : '64bit';

    const preferredAsset = isDesktop
      ? data.assets?.find(
          (a) =>
            typeof a.name === 'string' &&
            a.name.toLowerCase().includes(desktopArch) &&
            a.name.toLowerCase().endsWith('.exe')
        ) ||
        data.assets?.find(
          (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.exe')
        )
      : data.assets?.find(
          (a) =>
            typeof a.name === 'string' &&
            (a.name.toLowerCase() === 'waffi-plus.apk' ||
              a.name.toLowerCase().endsWith('.apk')) &&
            typeof a.browser_download_url === 'string'
        );

    if (compareSemver(latestVersion, APP_VERSION) > 0) {
      return {
        status: 'update_available',
        release: {
          currentVersion: APP_VERSION,
          latestVersion,
          tagName:
            rawTag.startsWith('v') || rawTag.startsWith('V')
              ? rawTag
              : `v${latestVersion}`,
          releaseName: data.name || `v${latestVersion}`,
          releaseNotes:
            data.body?.trim() || 'تحسينات في الأداء وإصلاحات عامة لتطبيق وَفّي بلس.',
          downloadUrl: preferredAsset?.browser_download_url || WAFFI_LATEST_APK_URL,
          assetSizeBytes: preferredAsset?.size,
          publishedAt: data.published_at,
        },
      };
    }

    return {
      status: 'up_to_date',
      currentVersion: APP_VERSION,
      latestVersion,
      publishedAt: data.published_at,
      releaseNotes: data.body?.trim(),
      message: 'أنت على أحدث نسخة ✅',
    };
  } catch {
    return {
      status: 'offline',
      message: 'تحقق من اتصالك بالإنترنت وحاول مجدداً.',
    };
  }
}

export async function openDownloadedApkInstaller(
  filePath: string
): Promise<InstallUpdateResult> {
  try {
    await FileOpener.open({
      filePath,
      contentType: 'application/vnd.android.package-archive',
      openWithDefault: true,
    });
    return {
      success: true,
      platform: 'android',
      downloadedFilePath: filePath,
      message: 'تم فتح حزمة التحديث لتثبيتها فوق النسخة الحالية بدون حذف البيانات.',
    };
  } catch (openErr) {
    const errMsg =
      openErr instanceof Error ? openErr.message.toLowerCase() : String(openErr).toLowerCase();
    const isPermission =
      errMsg.includes('permission') ||
      errMsg.includes('unknown') ||
      errMsg.includes('install') ||
      errMsg.includes('denied');

    return {
      success: false,
      platform: 'android',
      downloadedFilePath: filePath,
      needsUnknownSourcesPermission: true,
      message: isPermission
        ? 'يرجى تفعيل إذن «تثبيت التطبيقات غير المعروفة» لتطبيق وَفّي بلس من إعدادات أندرويد ثم اضغط «إعادة التشغيل والتثبيت».'
        : 'تعذر فتح المثبت تلقائياً. تأكد من منح إذن التثبيت ثم حاول مجدداً.',
    };
  }
}

/**
 * In-app APK download with real progress reporting -> saves to Documents/Cache -> opens Android PackageInstaller via FileProvider.
 * Never opens external browser for native Android or Electron!
 */
export async function downloadAndInstallAppUpdate(
  downloadUrl: string,
  onProgress: (percent: number) => void
): Promise<InstallUpdateResult> {
  const targetUrl = downloadUrl || WAFFI_LATEST_APK_URL;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      success: false,
      platform: Capacitor.isNativePlatform() ? 'android' : 'web',
      message: 'تحقق من اتصالك بالإنترنت وحاول مجدداً.',
    };
  }

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    let progressHandle: { remove: () => Promise<void> } | null = null;
    try {
      onProgress(2);
      progressHandle = await Filesystem.addListener('progress', (status) => {
        if (status.contentLength && status.contentLength > 0) {
          const pct = Math.min(
            99,
            Math.max(1, Math.round((status.bytes / status.contentLength) * 100))
          );
          onProgress(pct);
        }
      });

      const fileName = 'waffi-plus.apk';
      let resolvedPath: string | undefined;

      // Try Downloads/Documents first, then fallback to Cache (covered by FileOpenerProvider)
      try {
        const dlRes = await Filesystem.downloadFile({
          url: targetUrl,
          path: `Download/${fileName}`,
          directory: Directory.ExternalStorage,
          progress: true,
        });
        resolvedPath = dlRes.path;
        if (!resolvedPath) {
          const uriRes = await Filesystem.getUri({
            path: `Download/${fileName}`,
            directory: Directory.ExternalStorage,
          });
          resolvedPath = uriRes.uri;
        }
      } catch {
        const cacheRes = await Filesystem.downloadFile({
          url: targetUrl,
          path: fileName,
          directory: Directory.Cache,
          progress: true,
        });
        resolvedPath = cacheRes.path;
        if (!resolvedPath) {
          const uriRes = await Filesystem.getUri({
            path: fileName,
            directory: Directory.Cache,
          });
          resolvedPath = uriRes.uri;
        }
      }

      onProgress(100);
      if (!resolvedPath) {
        throw new Error('تعذر تحديد مسار ملف التحديث المحمّل.');
      }

      return await openDownloadedApkInstaller(resolvedPath);
    } catch (err) {
      return {
        success: false,
        platform: 'android',
        message:
          err instanceof Error
            ? `فشل تحميل التحديث (${err.message}). بياناتك لم تتأثر.`
            : 'فشل تحميل التحديث. تحقق من اتصالك وحاول مجدداً.',
      };
    } finally {
      if (progressHandle) {
        try {
          await progressHandle.remove();
        } catch {
          // ignore cleanup
        }
      }
    }
  }

  return {
    success: false,
    platform: 'web',
    message:
      'التحديث التلقائي المباشر داخل التطبيق متاح في نسخة سطح المكتب (ويندوز) ونسخة الأندرويد (APK).',
  };
}
