const { contextBridge, ipcRenderer } = require('electron');

// The hidden sound window's only bridge (sound.js): told to open and close the microphone, to play and to be silent; out
// go the samples heard (in memory), and what opened, played or failed. Nothing else.
contextBridge.exposeInMainWorld('sound', {
  on: (fn) => ipcRenderer.on('maya-sound', (_e, m) => fn(m)),
  tell: (m) => ipcRenderer.send('maya-sound', m),
  heard: (who, clean, raw) => ipcRenderer.send('maya-heard', who, clean, raw),
});
