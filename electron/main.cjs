const { app, BrowserWindow, Menu, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');

// Disable hardware acceleration immediately before app becomes ready to prevent instant crashes on older GPUs
app.disableHardwareAcceleration();

app.setName('Waffi Plus');

// Keep user data persistent in a stable local directory for 100% offline localStorage storage
const persistentUserData = path.join(app.getPath('appData'), 'waffi-plus');
app.setPath('userData', persistentUserData);

let mainWindow = null;
let userRequestedClose = false;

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

app.on('before-quit', () => {
  userRequestedClose = true;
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
