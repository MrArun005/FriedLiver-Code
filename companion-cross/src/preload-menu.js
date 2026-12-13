const { contextBridge, ipcRenderer } = require('electron');

// The drawn menu's only bridge: the list to show, and which item you chose.
contextBridge.exposeInMainWorld('menu', {
  state: () => ipcRenderer.invoke('menu:state'),
  onMenu: (fn) => ipcRenderer.on('menu', (_e, items) => fn(items)),
  size: (height) => ipcRenderer.send('menu:size', height),
  pick: (id, checked) => ipcRenderer.send('menu:pick', id, checked),
  close: () => ipcRenderer.send('menu:close'),
});
