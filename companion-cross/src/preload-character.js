const { contextBridge, ipcRenderer } = require('electron');

// The character window's only bridge: drawing and the pointer. It never sees the password vault — the moves
// it runs come from a folder on disk and are not fully trusted, so they are given nothing to reach.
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
});
