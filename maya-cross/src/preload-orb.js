const { contextBridge, ipcRenderer } = require('electron');

const on = (name) => (fn) => ipcRenderer.on(`orb:${name}`, (_e, x) => fn(x));
contextBridge.exposeInMainWorld('maya', {
  linux: process.platform === 'linux',
  /** The window that holds only the type box (Linux: main.js typeWindow). */
  alone: process.argv.includes('--type-box'),
  onState: on('state'),
  onType: on('type'),
  onTyped: on('typed'),
  onDropped: on('dropped'),
  onLeft: on('left'),
  state: () => ipcRenderer.invoke('orb:state'),
  listen: () => ipcRenderer.send('orb:listen'),
  stop: () => ipcRenderer.send('orb:stop'),
  mic: () => ipcRenderer.send('orb:mic'),
  open: () => ipcRenderer.send('orb:open'),
  follow: () => ipcRenderer.send('orb:follow'),
  setUp: () => ipcRenderer.send('orb:setup'),
  menu: () => ipcRenderer.send('orb:menu'),
  typing: (on, draft) => ipcRenderer.send('orb:typing', !!on, String(draft || '')),
  done: (o) => ipcRenderer.send('orb:typed', { draft: String(o.draft || ''), why: String(o.why || '') }),
  send: (text) => ipcRenderer.invoke('orb:send', String(text || '')),
  hover: (on) => ipcRenderer.send('orb:hover', !!on),
  drag: (dx, dy) => ipcRenderer.send('orb:drag', Number(dx), Number(dy)),
  dragEnd: () => ipcRenderer.send('orb:drag-end'),
  shape: (rects) => ipcRenderer.send('orb:shape', rects),
});
