const { app, BrowserWindow, ipcMain, Menu, Notification, safeStorage, session, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (err) {
  console.log('[Waffi Plus] electron-updater load warning:', err && err.message ? err.message : err);
}

// Disable hardware acceleration immediately before app becomes ready to prevent instant crashes on older GPUs
app.disableHardwareAcceleration();

app.setName('Waffi Plus');

// Keep user data persistent in a stable local directory for 100% offline localStorage storage
const persistentUserData = path.join(app.getPath('appData'), 'waffi-plus');
app.setPath('userData', persistentUserData);

let mainWindow = null;
let userRequestedClose = false;

const syncServerState = {
  server: null,
  running: false,
  port: 47555,
  pin: String(Math.floor(100000 + Math.random() * 900000)),
  deviceName: os.hostname() || 'Waffi-Desktop',
  latestPayload: null,
  syncLog: [],
};

function getLocalLanIps() {
  const ips = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    const entries = ifaces[name] || [];
    for (const entry of entries) {
      if (entry && entry.family === 'IPv4' && !entry.internal) {
        ips.push({ name, address: entry.address });
      }
    }
  }
  return ips;
}

function getSyncStatusSnapshot() {
  const ips = getLocalLanIps();
  return {
    running: syncServerState.running,
    port: syncServerState.port,
    pin: syncServerState.pin,
    deviceName: syncServerState.deviceName,
    ips,
    primaryUrl: ips[0]
      ? `http://${ips[0].address}:${syncServerState.port}`
      : `http://127.0.0.1:${syncServerState.port}`,
    hasPayload: Boolean(syncServerState.latestPayload),
    summary: syncServerState.latestPayload?.summary ?? null,
    syncLog: syncServerState.syncLog.slice(0, 20),
  };
}

function decodeSafeHeader(val) {
  if (!val || typeof val !== 'string') return '';
  try {
    const bin = Buffer.from(val, 'base64').toString('binary');
    return decodeURIComponent(escape(bin));
  } catch {
    return val;
  }
}

function writeJsonResponse(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Device-Id, X-Pair-Code',
  });
  res.end(JSON.stringify(body));
}

function startLanSyncServer(initialPayload) {
  if (initialPayload) {
    syncServerState.latestPayload = initialPayload;
  }
  if (syncServerState.server && syncServerState.running) {
    return Promise.resolve(getSyncStatusSnapshot());
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Device-Id, X-Pair-Code',
        });
        res.end();
        return;
      }

      const urlPath = (req.url || '/').split('?')[0];
      const reqPin = String(req.headers['x-pair-code'] || req.headers['x-waffi-pin'] || '').trim();
      const rawDeviceHeader = String(req.headers['x-device-id'] || '').trim();
      const clientDevice = decodeSafeHeader(rawDeviceHeader) || 'Android Device';

      if (req.method === 'GET' && urlPath === '/api/ping') {
        writeJsonResponse(res, 200, {
          ok: true,
          app: 'waffi-plus',
          deviceName: syncServerState.deviceName,
          port: syncServerState.port,
        });
        return;
      }

      if (reqPin !== syncServerState.pin) {
        writeJsonResponse(res, 401, { ok: false, error: 'رمز الاقتران غير صحيح (Invalid PIN)' });
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/pair') {
        writeJsonResponse(res, 200, {
          ok: true,
          deviceName: syncServerState.deviceName,
          exportedAt: syncServerState.latestPayload?.exportedAt ?? null,
          summary: syncServerState.latestPayload?.summary ?? null,
        });
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/pull') {
        if (!syncServerState.latestPayload) {
          writeJsonResponse(res, 404, { ok: false, error: 'لا توجد بيانات جاهزة على سطح المكتب بعد' });
          return;
        }
        syncServerState.syncLog.unshift({
          id: `log_${Date.now()}`,
          time: new Date().toISOString(),
          direction: 'PULL_TO_MOBILE',
          deviceName: clientDevice,
          summary: syncServerState.latestPayload.summary,
        });
        writeJsonResponse(res, 200, { ok: true, payload: syncServerState.latestPayload });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/push') {
        const chunks = [];
        let totalBytes = 0;
        req.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes <= 25 * 1024 * 1024) {
            chunks.push(chunk);
          }
        });
        req.on('end', () => {
          if (totalBytes > 25 * 1024 * 1024) {
            writeJsonResponse(res, 413, { ok: false, error: 'حجم البيانات كبير جداً' });
            return;
          }
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const incomingPayload = parsed?.payload;
            const bodyDeviceName =
              typeof parsed?.deviceName === 'string' && parsed.deviceName.trim()
                ? parsed.deviceName.trim()
                : clientDevice;
            const mode = parsed?.mode === 'REPLACE' ? 'REPLACE' : 'MERGE';
            if (
              !incomingPayload ||
              incomingPayload.format !== 'waffi-plus-full-backup' ||
              !incomingPayload.storage
            ) {
              writeJsonResponse(res, 400, { ok: false, error: 'حزمة مزامنة غير صالحة' });
              return;
            }
            const logEntry = {
              id: `log_${Date.now()}`,
              time: new Date().toISOString(),
              direction: mode === 'MERGE' ? 'MERGE_FROM_MOBILE' : 'PUSH_FROM_MOBILE',
              deviceName: bodyDeviceName,
              summary: incomingPayload.summary,
            };
            syncServerState.syncLog.unshift(logEntry);
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('waffi-sync-incoming', {
                payload: incomingPayload,
                mode,
                deviceName: bodyDeviceName,
                receivedAt: logEntry.time,
              });
            }
            writeJsonResponse(res, 200, {
              ok: true,
              receivedAt: logEntry.time,
              desktopPayload: syncServerState.latestPayload,
            });
          } catch (err) {
            writeJsonResponse(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : 'Invalid JSON',
            });
          }
        });
        return;
      }

      writeJsonResponse(res, 404, { ok: false, error: 'Not found' });
    });

    const listenOnPort = (portToTry) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && portToTry !== 0) {
          listenOnPort(0);
        } else {
          reject(err);
        }
      });
      server.listen(portToTry, '0.0.0.0', () => {
        const addr = server.address();
        syncServerState.server = server;
        syncServerState.running = true;
        syncServerState.port = typeof addr === 'object' && addr ? addr.port : portToTry;
        resolve(getSyncStatusSnapshot());
      });
    };

    listenOnPort(47555);
  });
}

function stopLanSyncServer() {
  return new Promise((resolve) => {
    if (!syncServerState.server) {
      syncServerState.running = false;
      resolve(getSyncStatusSnapshot());
      return;
    }
    syncServerState.server.close(() => {
      syncServerState.server = null;
      syncServerState.running = false;
      resolve(getSyncStatusSnapshot());
    });
  });
}

ipcMain.handle('waffi-sync-start', async (_event, payload) => startLanSyncServer(payload));
ipcMain.handle('waffi-sync-stop', async () => stopLanSyncServer());
ipcMain.handle('waffi-sync-regen-pin', async () => {
  syncServerState.pin = String(Math.floor(100000 + Math.random() * 900000));
  return getSyncStatusSnapshot();
});
ipcMain.handle('waffi-sync-status', async () => getSyncStatusSnapshot());
ipcMain.handle('waffi-sync-update-snapshot', async (_event, payload) => {
  if (payload) {
    syncServerState.latestPayload = payload;
  }
  return { ok: true, hasPayload: Boolean(syncServerState.latestPayload) };
});

process.on('uncaughtException', (error) => {
  console.log('[Waffi Plus] Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason) => {
  console.log('[Waffi Plus] Unhandled Rejection:', reason);
});

function resolveAppAsset(relativeFromRoot) {
  const candidates = [
    path.join(process.resourcesPath || '', relativeFromRoot),
    path.join(__dirname, '..', relativeFromRoot),
    path.join(app.getAppPath(), relativeFromRoot),
    path.join(__dirname, relativeFromRoot),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return path.join(__dirname, '..', relativeFromRoot);
}

function createMainWindow() {
  const iconPath = resolveAppAsset(path.join('public', 'pwa-512x512.png'));

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 880,
    minHeight: 600,
    show: true,
    title: 'وَفّي بلس - Waffi Plus',
    icon: fs.existsSync(iconPath) ? iconPath : resolveAppAsset('pwa-512x512.png'),
    backgroundColor: '#0B3D2E',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.show();
  mainWindow.focus();

  mainWindow.on('close', () => {
    userRequestedClose = true;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.log('[Waffi Plus] did-fail-load:', { errorCode, errorDescription, validatedURL });
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.log('[Waffi Plus] render-process-gone:', details);
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      console.log(`[Waffi Plus Renderer Error] (${sourceId}:${line}): ${message}`);
    }
  });

  // Allow child print windows (about:blank) while opening external links (e.g. WhatsApp) in system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || url.startsWith('blob:')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_START_URL;
  const isDev = !app.isPackaged || Boolean(devUrl);

  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }

  if (devUrl) {
    console.log('[Waffi Plus] Loading dev URL:', devUrl);
    mainWindow.loadURL(devUrl).catch((err) => {
      console.log('[Waffi Plus] Failed to load dev URL:', err);
    });
  } else {
    const indexPath = resolveAppAsset(path.join('dist', 'index.html'));
    console.log('[Waffi Plus] Loading index.html from:', indexPath, 'exists:', fs.existsSync(indexPath));
    if (fs.existsSync(indexPath)) {
      mainWindow.loadFile(indexPath).catch((err) => {
        console.log('[Waffi Plus] Failed to load index.html:', err);
      });
    } else {
      const missingHtml = `<!doctype html><html dir="rtl" lang="ar"><body style="font-family:sans-serif;padding:24px;background:#0B3D2E;color:#fff;"><h2>تعذر العثور على ملفات الواجهة</h2><p>المسار المفحوص: ${indexPath}</p></body></html>`;
      void mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(missingHtml)}`);
    }
  }
}

function emitUpdaterEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('waffi-updater-event', payload);
  }
}

function getUpdaterConfigPath() {
  return path.join(persistentUserData, 'updater-prefs.json');
}

function readAutoCheckEnabled() {
  try {
    const raw = fs.readFileSync(getUpdaterConfigPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed.autoCheck !== false;
  } catch {
    return true;
  }
}

function writeAutoCheckEnabled(enabled) {
  try {
    fs.mkdirSync(persistentUserData, { recursive: true });
    fs.writeFileSync(getUpdaterConfigPath(), JSON.stringify({ autoCheck: Boolean(enabled) }), 'utf8');
  } catch {
    // ignore pref write errors
  }
}

function setupElectronAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    emitUpdaterEvent({ type: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    const totalSizeBytes = Array.isArray(info.files)
      ? info.files.reduce((sum, f) => sum + (Number(f.size) || 0), 0)
      : 0;
    emitUpdaterEvent({
      type: 'available',
      info: {
        version: info.version,
        releaseDate: info.releaseDate,
        releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
        totalSizeBytes,
      },
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    emitUpdaterEvent({
      type: 'not-available',
      info: { version: info?.version || app.getVersion() },
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    emitUpdaterEvent({
      type: 'progress',
      percent: Math.round(Number(progress.percent) || 0),
      transferred: Number(progress.transferred) || 0,
      total: Number(progress.total) || 0,
      bytesPerSecond: Number(progress.bytesPerSecond) || 0,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    emitUpdaterEvent({
      type: 'downloaded',
      info: {
        version: info?.version || '',
      },
    });
    try {
      if (Notification.isSupported()) {
        const n = new Notification({
          title: 'تحديث وَفّي بلس جاهز',
          body: 'تم تحميل التحديث، اضغط لإعادة التشغيل',
        });
        n.on('click', () => {
          autoUpdater.quitAndInstall(false, true);
        });
        n.show();
      }
    } catch {
      // ignore desktop notification errors
    }
  });

  autoUpdater.on('error', (err) => {
    emitUpdaterEvent({
      type: 'error',
      message: err && err.message ? err.message : String(err),
    });
  });
}

setupElectronAutoUpdater();

ipcMain.handle('waffi-updater-check', async () => {
  if (!autoUpdater) {
    return { ok: false, error: 'وحدة التحديث التلقائي غير متوفرة.' };
  }
  if (!app.isPackaged) {
    return { ok: false, error: 'DEV_UNPACKAGED' };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    return { ok: true, version: result?.updateInfo?.version || app.getVersion() };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('waffi-updater-download', async () => {
  if (!autoUpdater || !app.isPackaged) {
    return { ok: false, error: 'التحميل التلقائي يعمل في النسخة المثبتة على ويندوز.' };
  }
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('waffi-updater-install', async () => {
  if (!autoUpdater) return { ok: false };
  userRequestedClose = true;
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return { ok: true };
});

ipcMain.handle('waffi-updater-set-auto', async (_event, enabled) => {
  writeAutoCheckEnabled(enabled);
  return { ok: true, autoCheck: Boolean(enabled) };
});

function getGeminiKeyFilePath() {
  return path.join(persistentUserData, 'gemini-key.json');
}

ipcMain.handle('waffi-save-gemini-key', async (_event, rawKey) => {
  try {
    fs.mkdirSync(persistentUserData, { recursive: true });
    const cleanKey = String(rawKey || '').trim();
    const targetPath = getGeminiKeyFilePath();
    if (!cleanKey) {
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
      return { ok: true };
    }
    if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(cleanKey).toString('base64');
      fs.writeFileSync(targetPath, JSON.stringify({ encrypted: true, value: encrypted }), 'utf8');
    } else {
      const encoded = Buffer.from(cleanKey, 'utf8').toString('base64');
      fs.writeFileSync(targetPath, JSON.stringify({ encrypted: false, value: encoded }), 'utf8');
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('waffi-load-gemini-key', async () => {
  try {
    const targetPath = getGeminiKeyFilePath();
    if (!fs.existsSync(targetPath)) {
      return { ok: true, key: '' };
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.value !== 'string') {
      return { ok: true, key: '' };
    }
    if (parsed.encrypted && safeStorage && typeof safeStorage.decryptString === 'function') {
      const decrypted = safeStorage.decryptString(Buffer.from(parsed.value, 'base64'));
      return { ok: true, key: decrypted.trim() };
    }
    const decoded = Buffer.from(parsed.value, 'base64').toString('utf8');
    return { ok: true, key: decoded.trim() };
  } catch (err) {
    return { ok: false, key: '', error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('waffi-save-preupdate-backup', async (_event, payload) => {
  try {
    const backupDir = path.join(persistentUserData, 'backup');
    fs.mkdirSync(backupDir, { recursive: true });
    const safeName = String(payload?.fileName || `pre-update-${Date.now()}.json`).replace(
      /[^a-zA-Z0-9._-]/g,
      '-'
    );
    const fullPath = path.join(backupDir, safeName);
    fs.writeFileSync(fullPath, String(payload?.content || '{}'), 'utf8');
    return { ok: true, path: fullPath, directory: backupDir };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

app.on('before-quit', () => {
  userRequestedClose = true;
  if (syncServerState.server) {
    try {
      syncServerState.server.close();
    } catch {
      // ignore close errors during quit
    }
  }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  // Grant camera / media permissions automatically for html5-qrcode barcode scanning on Windows
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'media' || permission === 'mediaKeySystem') {
      return true;
    }
    return false;
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'mediaKeySystem') {
      callback(true);
      return;
    }
    callback(false);
  });

  createMainWindow();

  if (app.isPackaged && autoUpdater && readAutoCheckEnabled()) {
    setTimeout(() => {
      autoUpdater.checkForUpdatesAndNotify().catch((err) => {
        console.log('[Waffi Plus] startup checkForUpdatesAndNotify error:', err?.message || err);
      });
    }, 3500);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      userRequestedClose = false;
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && userRequestedClose) {
    app.quit();
  }
});
