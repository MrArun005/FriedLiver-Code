const { contextBridge, ipcRenderer } = require('electron');

// The hidden microphone window's only bridge (voice on Linux, voice-linux.js): told to start and stop; out go the
// samples (numbers, in memory), that the microphone opened, or why it did not. Nothing else.
contextBridge.exposeInMainWorld('mic', {
  onStart: (fn) => ipcRenderer.on('mic:start', (_e, id) => fn(id)),
  onStop: (fn) => ipcRenderer.on('mic:stop', () => fn()),
  started: (id) => ipcRenderer.send('mic:started', id),
  audio: (id, samples, rate, raw) => ipcRenderer.send('mic:audio', id, samples, rate, raw),
  error: (id, message) => ipcRenderer.send('mic:error', id, String(message || '').slice(0, 300)),
});
