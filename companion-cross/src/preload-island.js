const { contextBridge, ipcRenderer } = require('electron');

// Maya at the top: what she is doing in; out, the orb's own buttons (start, stop, ×), the type box after a stop, and
// going to the task that needs you. It can approve nothing: typed words go to FriedLiver as a request, as spoken ones do.
contextBridge.exposeInMainWorld('island', {
  onState: (fn) => ipcRenderer.on('island:state', (_e, state) => fn(state)),
  state: () => ipcRenderer.invoke('island:state'),
  listen: () => ipcRenderer.send('island:listen'),
  stop: () => ipcRenderer.send('island:stop'),
  end: () => ipcRenderer.send('island:end'),
  open: () => ipcRenderer.send('island:open'),
  // The type box: it takes the keyboard while it is open (and only then), and sends what was typed.
  typing: (on) => ipcRenderer.send('island:typing', !!on),
  send: (text) => ipcRenderer.send('island:send', String(text || '')),
  // Dragging the orb: how far the pointer moved since the drag began, then where it was let go.
  drag: (dx, dy) => ipcRenderer.send('island:drag', Number(dx), Number(dy)),
  dragEnd: () => ipcRenderer.send('island:dragEnd'),
  // The pointer is over the orb (clicks are its own) or left it (clicks go through to the app below).
  hover: (on) => ipcRenderer.send('island:hover', !!on),
});