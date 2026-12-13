const { contextBridge, ipcRenderer } = require('electron');

// The notification cards' only bridge: what Claude Code said, and what you did about it.
contextBridge.exposeInMainWorld('cards', {
  state: () => ipcRenderer.invoke('cards:state'),
  onCards: (fn) => ipcRenderer.on('cards', (_e, view) => fn(view)),
  size: (height) => ipcRenderer.send('cards:size', height),
  onTail: (fn) => ipcRenderer.on('tail', (_e, x) => fn(x)),
  // The cards arrive without taking the keyboard; a click on a reply field asks for it.
  focus: () => ipcRenderer.send('cards:focus'),
  act: (id, action) => ipcRenderer.send('cards:act', id, action),
  reply: (id, text) => ipcRenderer.invoke('cards:reply', id, text),
});
