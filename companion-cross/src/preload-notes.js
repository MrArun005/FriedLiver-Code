const { contextBridge, ipcRenderer } = require('electron');

// The notes indicator's only bridge: how long it has listened, and stopping.
contextBridge.exposeInMainWorld('notes', {
  state: () => ipcRenderer.invoke('notes:state'),
  onState: (fn) => ipcRenderer.on('notes:state', (_e, s) => fn(s)),
  stop: () => ipcRenderer.send('notes:stop'),
});
