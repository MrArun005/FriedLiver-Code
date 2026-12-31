const { contextBridge, ipcRenderer } = require('electron');

// Maya at the top: what she is doing in; out, the orb's own buttons (start, stop, ×), the type box, and going to the
// task that needs you. It can approve nothing: typed words go to FriedLiver as a request, as spoken ones do.
contextBridge.exposeInMainWorld('island', {
  onState: (fn) => ipcRenderer.on('island:state', (_e, state) => fn(state)),
  state: () => ipcRenderer.invoke('island:state'),
  listen: () => ipcRenderer.send('island:listen'),
  stop: () => ipcRenderer.send('island:stop'),
  end: () => ipcRenderer.send('island:end'),
  // The microphone, all of it: off at once, or on again.
  mute: () => ipcRenderer.send('island:mute'),
  open: () => ipcRenderer.send('island:open'),
  // The type box: it takes the keyboard while it is open (and only then), and sends what was typed: true once
  // FriedLiver has it, false when it could not (the draft is kept).
  typing: (on) => ipcRenderer.send('island:typing', !!on),
  send: (text) => ipcRenderer.invoke('island:send', String(text || '')),
  // Switched from voice to typing (the switch shortcut): the box opens with the draft, what was heard and not sent in it.
  onType: (fn) => ipcRenderer.on('island:type', (_e, draft) => fn(String(draft || ''))),
  // The one draft, shared with the voice panel and going to voice (main.js setDraft): the box's changes out, others' in.
  draft: (text) => ipcRenderer.send('island:draft', String(text || '')),
  onDraft: (fn) => ipcRenderer.on('island:set-draft', (_e, draft) => fn(String(draft || ''))),
  // Dragging the orb: how far the pointer moved since the drag began, then where it was let go.
  drag: (dx, dy) => ipcRenderer.send('island:drag', Number(dx), Number(dy)),
  dragEnd: () => ipcRenderer.send('island:dragEnd'),
  // The pointer is over the orb (clicks are its own) or left it (clicks go through to the app below).
  hover: (on) => ipcRenderer.send('island:hover', !!on),
  // Linux: the parts of the window that take clicks (the window is cut to them there).
  shape: (rects) => ipcRenderer.send('island:shape', Array.isArray(rects) ? rects.slice(0, 4).map((r) => ({ x: Number(r.x), y: Number(r.y), width: Number(r.width), height: Number(r.height) })) : []),
});
