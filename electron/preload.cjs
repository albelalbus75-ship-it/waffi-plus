const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('waffiDesktop', {
  isElectron: true,
  platform: process.platform,
  arch: process.arch,
  syncStartServer: (payload) => ipcRenderer.invoke('waffi-sync-start', payload),
  syncStopServer: () => ipcRenderer.invoke('waffi-sync-stop'),
  syncRegeneratePin: () => ipcRenderer.invoke('waffi-sync-regen-pin'),
  syncGetStatus: () => ipcRenderer.invoke('waffi-sync-status'),
  syncUpdateSnapshot: (payload) => ipcRenderer.invoke('waffi-sync-update-snapshot', payload),
  onSyncIncoming: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('waffi-sync-incoming', handler);
    return () => ipcRenderer.removeListener('waffi-sync-incoming', handler);
  },
  updaterCheck: () => ipcRenderer.invoke('waffi-updater-check'),
  updaterDownload: () => ipcRenderer.invoke('waffi-updater-download'),
  updaterInstallAndRestart: () => ipcRenderer.invoke('waffi-updater-install'),
  updaterSetAutoCheck: (enabled) => ipcRenderer.invoke('waffi-updater-set-auto', enabled),
  savePreUpdateBackup: (fileName, content) =>
    ipcRenderer.invoke('waffi-save-preupdate-backup', { fileName, content }),
  saveGeminiApiKey: (key) => ipcRenderer.invoke('waffi-save-gemini-key', key),
  loadGeminiApiKey: () => ipcRenderer.invoke('waffi-load-gemini-key'),
  onUpdaterEvent: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('waffi-updater-event', handler);
    return () => ipcRenderer.removeListener('waffi-updater-event', handler);
  },
});
