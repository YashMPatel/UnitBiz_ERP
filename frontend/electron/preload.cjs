const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('unitbizDesktop', {
  saveCredentials: (username, password) => ipcRenderer.invoke('credentials:save', username, password),
  loadSavedCredentials: () => ipcRenderer.invoke('credentials:load'),
  clearSavedCredentials: () => ipcRenderer.invoke('credentials:clear'),
});
