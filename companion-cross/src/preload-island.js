const { contextBridge, ipcRenderer } = require('electron');

// Maya at the top: what she is doing in, and two buttons out (Listen, Stop). It can approve nothing.
contextBridge.exposeInMainWorld('island', {
  onState: (fn) => ipcRenderer.on('island:state', (_e, state) => fn(state)),
  state: () => ipcRenderer.invoke('island:state'),
  listen: () => ipcRenderer.send('island:listen'),
  stop: () => ipcRenderer.send('island:stop'),
  // The pointer is over the orb (clicks are its own) or left it (clicks go through to the app below).
  hover: (on) => ipcRenderer.send('island:hover', !!on),
});
