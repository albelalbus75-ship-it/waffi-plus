const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('waffiDesktop', {
  isElectron: true,
  platform: process.platform,
  arch: process.arch,
});
