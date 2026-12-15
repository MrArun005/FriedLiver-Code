const { contextBridge, ipcRenderer } = require('electron');

// The one-time notes sheet's only bridge: its words, and the answer.
contextBridge.exposeInMainWorld('consent', {
  text: () => ipcRenderer.invoke('consent:text'),
  answer: (ok) => ipcRenderer.send('consent:answer', ok === true),
});
