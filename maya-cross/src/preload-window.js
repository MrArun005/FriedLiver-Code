const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('maya', {
  onState: (fn) => ipcRenderer.on('win:state', (_e, s) => fn(s)),
  onShown: (fn) => ipcRenderer.on('win:shown', () => fn()),
  state: () => ipcRenderer.invoke('win:state'),
  hasKey: (url) => ipcRenderer.invoke('win:has-key', String(url)),
  do: (what, arg) => ipcRenderer.send('win:do', String(what), arg),
});
