const { contextBridge, ipcRenderer } = require('electron');

// The first-launch setup window: what it shows, and the few things it can ask (the wake word on or off, the
// microphone's settings page, FriedLiver's own setup, done). Nothing else.
contextBridge.exposeInMainWorld('setup', {
  view: () => ipcRenderer.invoke('setup:view'),
  wake: (on) => ipcRenderer.send('setup:wake', !!on),
  mic: () => ipcRenderer.send('setup:mic'),
  editor: () => ipcRenderer.send('setup:editor'),
  done: () => ipcRenderer.send('setup:done'),
  close: () => ipcRenderer.send('setup:close'),
  onChanged: (fn) => ipcRenderer.on('setup:changed', () => fn()),
});
