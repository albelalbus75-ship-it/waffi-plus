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
});
