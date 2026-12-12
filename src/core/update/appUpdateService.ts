import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { FileOpener } from '@capacitor-community/file-opener';
import { APP_VERSION } from '../../version';

export const GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/albelalbus75-ship-it/waffi-plus/releases/latest';

export const WAFFI_LATEST_APK_URL =
  'https://github.com/albelalbus75-ship-it/waffi-plus/releases/latest/download/waffi-plus.apk';

const AUTO_UPDATE_ENABLED_KEY = 'waffi_auto_update_check_enabled';
const LAST_AUTO_CHECK_DATE_KEY = 'waffi_last_auto_update_check_ymd';

export interface AppReleaseInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseName: string;
  releaseNotes: string;
  downloadUrl: string;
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
  platform: 'android' | 'web';
  needsUnknownSourcesPermission?: boolean;
  message: string;
}

/**
 * Strips leading "v"/"V" and whitespace from a release tag (e.g. "v1.1.0" -> "1.1.0").
 */
export function normalizeVersionString(raw: string): string {
  return (raw || '').trim().replace(/^v/i, '').split('-')[0].trim();
}

/**
 * Compares two semantic version strings (a vs b).
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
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
    if (raw === null) return true; // Enabled by default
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
 * Checks GitHub Releases API for the latest version of Waffi and compares it with APP_VERSION.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      message: 'فشل الاتصال، تحقق من اتصالك بالإنترنت وحاول مجدداً',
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
        message: 'أنت تستخدم أحدث إصدار من تطبيق وفّي',
      };
    }

    if (!response.ok) {
      return {
        status: 'error',
        message: 'فشل الاتصال، تحقق من اتصالك بالإنترنت وحاول مجدداً',
      };
    }

    const data = (await response.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };

    const rawTag = (data.tag_name || data.name || APP_VERSION).trim();
    const latestVersion = normalizeVersionString(rawTag) || APP_VERSION;

    if (compareSemver(latestVersion, APP_VERSION) > 0) {
      const apkAsset = data.assets?.find(
        (asset) =>
          typeof asset.name === 'string' &&
          (asset.name.toLowerCase().endsWith('.apk') || asset.name.toLowerCase().includes('waffi-release.apk')) &&
          typeof asset.browser_download_url === 'string'
      );

      return {
        status: 'update_available',
        release: {
          currentVersion: APP_VERSION,
          latestVersion,
          tagName: rawTag.startsWith('v') || rawTag.startsWith('V') ? rawTag : `v${latestVersion}`,
          releaseName: data.name || `v${latestVersion}`,
          releaseNotes:
            data.body?.trim() || 'تحسينات في الأداء وإصلاحات عامة لتطبيق وفّي.',
          downloadUrl: apkAsset?.browser_download_url || WAFFI_LATEST_APK_URL,
          publishedAt: data.published_at,
        },
      };
    }

    return {
      status: 'up_to_date',
      currentVersion: APP_VERSION,
      latestVersion,
      message: 'أنت تستخدم أحدث إصدار من تطبيق وفّي',
    };
  } catch {
    return {
      status: 'offline',
      message: 'فشل الاتصال، تحقق من اتصالك بالإنترنت وحاول مجدداً',
    };
  }
}

/**
 * Safely opens a URL in a new tab without using window.open (iframe-safe).
 */
export function openExternalDownloadInNewTab(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Downloads the latest APK with live progress updates and launches installation:
 * - Android (Capacitor): downloads APK to Cache via Filesystem.downloadFile with progress events,
 *   then opens it via FileOpener with APK MIME type (prompting for unknown-sources permission if needed).
 * - Web: shows progress feedback and opens the direct APK download link in a new tab.
 * Never touches or deletes any user data.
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
      message: 'لا يوجد اتصال، تحقق من الإنترنت وحاول مجدداً',
    };
  }

  // Native Android (Capacitor) flow: Download APK with progress + open with FileOpener
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    let progressHandle: { remove: () => Promise<void> } | null = null;
    try {
      onProgress(5);
      progressHandle = await Filesystem.addListener('progress', (status) => {
        if (status.contentLength && status.contentLength > 0) {
          const pct = Math.min(99, Math.max(1, Math.round((status.bytes / status.contentLength) * 100)));
          onProgress(pct);
        }
      });

      const fileName = 'waffi-release.apk';
      const downloadRes = await Filesystem.downloadFile({
        url: targetUrl,
        path: fileName,
        directory: Directory.Cache,
        progress: true,
      });

      onProgress(100);

      let filePath = downloadRes.path;
      if (!filePath) {
        const uriRes = await Filesystem.getUri({
          path: fileName,
          directory: Directory.Cache,
        });
        filePath = uriRes.uri;
      }

      try {
        await FileOpener.open({
          filePath,
          contentType: 'application/vnd.android.package-archive',
          openWithDefault: true,
        });
        return {
          success: true,
          platform: 'android',
          message: 'اكتمل التحميل، تم فتح ملف التحديث للتثبيت.',
        };
      } catch (openErr) {
        const errMsg = openErr instanceof Error ? openErr.message.toLowerCase() : String(openErr).toLowerCase();
        const isPermission =
          errMsg.includes('permission') ||
          errMsg.includes('unknown') ||
          errMsg.includes('install') ||
          errMsg.includes('denied');

        return {
          success: false,
          platform: 'android',
          needsUnknownSourcesPermission: true,
          message: isPermission
            ? 'يرجى السماح بإذن «تثبيت التطبيقات من مصادر غير معروفة» لتطبيق وفّي من إعدادات الجهاز ثم اضغط «تحديث الآن» مرة أخرى.'
            : 'تم تحميل ملف التحديث، يرجى السماح بإذن التثبيت من مصادر غير معروفة أو فتح الرابط مباشرة من المتصفح.',
        };
      }
    } catch {
      // Fallback to browser download if native download fails (e.g. network redirect)
      openExternalDownloadInNewTab(targetUrl);
      return {
        success: true,
        platform: 'android',
        message: 'تم فتح رابط تحميل التحديث في المتصفح لإكمال التثبيت.',
      };
    } finally {
      if (progressHandle) {
        try {
          await progressHandle.remove();
        } catch {
          // ignore listener cleanup errors
        }
      }
    }
  }

  // Web Browser flow: animate brief preparation progress and open direct APK download in a new tab
  onProgress(20);
  await new Promise((r) => window.setTimeout(r, 180));
  onProgress(65);
  await new Promise((r) => window.setTimeout(r, 180));
  onProgress(100);
  openExternalDownloadInNewTab(targetUrl);

  return {
    success: true,
    platform: 'web',
    message: 'تم فتح رابط تحميل التحديث في تبويب جديد.',
  };
}
