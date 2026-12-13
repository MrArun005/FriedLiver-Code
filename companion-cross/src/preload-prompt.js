const { contextBridge, ipcRenderer } = require('electron');

// The prompt window's only bridge: the apps and windows to choose from, and the prompt to send.
contextBridge.exposeInMainWorld('reach', {
  state: () => ipcRenderer.invoke('reach:state'),
  connect: (key, name) => ipcRenderer.invoke('reach:connect', key, name),
  send: (key, ids, text) => ipcRenderer.invoke('reach:send', key, ids, text),
  update: (key, change) => ipcRenderer.invoke('reach:update', key, change),
  raise: (id) => ipcRenderer.invoke('reach:raise', id),
  disconnect: (key) => ipcRenderer.invoke('reach:disconnect', key),
  close: () => ipcRenderer.send('reach:close'),
  size: (height) => ipcRenderer.send('reach:size', height),
  switchTo: (what) => ipcRenderer.invoke('reach:switch', what),
});
