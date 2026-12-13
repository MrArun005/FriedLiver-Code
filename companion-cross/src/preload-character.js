const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The character window's only bridge: drawing and the pointer. It never sees the password vault — the moves
// it runs come from a folder on disk and are not fully trusted, so they are given nothing to reach.
contextBridge.exposeInMainWorld('companion', {
  stage: () => ipcRenderer.invoke('stage'),
  // The patches of the window that take the pointer, and whether a press is being held.
  hot: (rects, stage) => ipcRenderer.send('hot', rects, stage),
  hold: (on) => ipcRenderer.send('hold', on),
  battery: (now) => ipcRenderer.send('battery', now),
  // The shelf: what was dropped (files become their paths here, where the page cannot read them), and dragging out.
  shelfDrop: (files, text) => ipcRenderer.send('shelf:drop', { files: (Array.isArray(files) ? files : []).map((f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } }).filter(Boolean), text: typeof text === 'string' ? text : '' }),
  shelfDrag: (id) => ipcRenderer.send('shelf:drag', id),
  shelfRemove: (id) => ipcRenderer.send('shelf:remove', id),
  shelfClear: () => ipcRenderer.send('shelf:clear'),
  shelfCopy: (id) => ipcRenderer.send('shelf:copy', id),
  onShelf: (fn) => ipcRenderer.on('shelf', (_e, items) => fn(items)),
  onSay: (fn) => ipcRenderer.on('say', (_e, line) => fn(line)),
  // A click on a bubble that leads somewhere (to the editor, for an agent that waits).
  bubble: (action) => ipcRenderer.send('bubble', action),
  onPower: (fn) => ipcRenderer.on('power', () => fn()),
  onMood: (fn) => ipcRenderer.on('mood', (_e, mood) => fn(mood)),
  onSummonQuiet: (fn) => ipcRenderer.on('summon-quiet', () => fn()),
  // What Claude Code said when it finished or needs you, and what you chose to do about it.
  onCard: (fn) => ipcRenderer.on('card', (_e, card) => fn(card)),
  card: (id, action) => ipcRenderer.send('card', id, action),
  onTimer: (fn) => ipcRenderer.on('timer', (_e, endsAt) => fn(endsAt)),
  contextMenu: () => ipcRenderer.send('context-menu'),
  onCharacter: (fn) => ipcRenderer.on('character', (_e, c) => fn(c)),
  onReload: (fn) => ipcRenderer.on('reload', (_e, s) => fn(s)),
  onDoMove: (fn) => ipcRenderer.on('do-move', () => fn()),
  onSummon: (fn) => ipcRenderer.on('summon', () => fn()),
  onFit: (fn) => ipcRenderer.on('fit', (_e, b) => fn(b)),
  onTheme: (fn) => ipcRenderer.on('theme', (_e, dark) => fn(dark)),
});
