const { contextBridge, ipcRenderer } = require('electron');

// The capture window's only bridge: the picture of the screen it shows, and the region dragged on it.
contextBridge.exposeInMainWorld('capture', {
  shot: () => ipcRenderer.invoke('capture:shot'),
  done: (rect) => ipcRenderer.send('capture:done', rect),
});
