const { contextBridge, ipcRenderer } = require('electron');

// The wake word's name window: its only bridge is the name now and saving a new one.
contextBridge.exposeInMainWorld('wake', {
  name: () => ipcRenderer.invoke('wake:name'),
  save: (name) => ipcRenderer.send('wake:save', name),
  close: () => ipcRenderer.send('wake:close'),
});
