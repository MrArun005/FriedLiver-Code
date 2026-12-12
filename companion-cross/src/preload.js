const { contextBridge, ipcRenderer } = require('electron');

// The only bridge between a renderer and the app: a named, fixed set of calls. No Node in the pages.
contextBridge.exposeInMainWorld('companion', {
  stage: () => ipcRenderer.invoke('stage'),
  setInteractive: (on) => ipcRenderer.send('interactive', on),
  contextMenu: () => ipcRenderer.send('context-menu'),
  onCharacter: (fn) => ipcRenderer.on('character', (_e, c) => fn(c)),
  onReload: (fn) => ipcRenderer.on('reload', (_e, s) => fn(s)),
  onDoMove: (fn) => ipcRenderer.on('do-move', () => fn()),
  onSummon: (fn) => ipcRenderer.on('summon', () => fn()),
  onFit: (fn) => ipcRenderer.on('fit', (_e, b) => fn(b)),
  onTheme: (fn) => ipcRenderer.on('theme', (_e, dark) => fn(dark)),

  vault: {
    available: () => ipcRenderer.invoke('vault:available'),
    list: () => ipcRenderer.invoke('vault:list'),
    add: (entry) => ipcRenderer.invoke('vault:add', entry),
    remove: (id) => ipcRenderer.invoke('vault:remove', id),
    copy: (id) => ipcRenderer.invoke('vault:copy', id),
  },
});
