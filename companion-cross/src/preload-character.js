const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The character window's only bridge: drawing and the pointer. It never sees the password vault — the moves
// it runs come from a folder on disk and are not fully trusted, so they are given nothing to reach.
contextBridge.exposeInMainWorld('companion', {
  stage: () => ipcRenderer.invoke('stage'),
  // The patches of the window that take the pointer, and whether a press is being held.
  hot: (rects, stage, pet) => ipcRenderer.send('hot', rects, stage, pet),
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
  // Speak Replies: words to say aloud ('' stops talking).
  onSpeak: (fn) => ipcRenderer.on('speak', (_e, words) => fn(typeof words === 'string' ? words : '')),
  // Maya's voice: one piece of a reply's sound at a time (24 kHz samples), in order; the last one says so.
  onMaya: (fn) => ipcRenderer.on('maya', (_e, p) => { if (p && p.samples instanceof Float32Array && Number.isFinite(p.rate)) fn({ id: Number(p.id), samples: p.samples, rate: p.rate, last: !!p.last }); }),
  // Somebody speaks over her: her sound pauses (true), or goes on where it was (false).
  onMayaHold: (fn) => ipcRenderer.on('maya-hold', (_e, on) => fn(!!on)),
  // An answer was said in full (not cut off): Keep Listening may listen for more.
  spoke: (id) => ipcRenderer.send('spoke', id),
  // Her sound begins, or was cut off (timing.js: from the last word to her first sound, and to silence).
  sound: (on) => ipcRenderer.send('sound', !!on),
  // A click on a bubble that leads somewhere (to the editor, for an agent that waits).
  bubble: (action) => ipcRenderer.send('bubble', action),
  onPower: (fn) => ipcRenderer.on('power', () => fn()),
  onMood: (fn) => ipcRenderer.on('mood', (_e, mood) => fn(mood)),
  onSummonQuiet: (fn) => ipcRenderer.on('summon-quiet', () => fn()),
  onKeepClear: (fn) => ipcRenderer.on('keep-clear', (_e, on) => fn(!!on)),
  onNudge: (fn) => ipcRenderer.on('nudge', () => fn()),
  onHolding: (fn) => ipcRenderer.on('holding', (_e, on) => fn(on)),
  onTimer: (fn) => ipcRenderer.on('timer', (_e, endsAt) => fn(endsAt)),
  contextMenu: () => ipcRenderer.send('context-menu'),
  // A button of the bar over its head: the list it opens, or 'more' for the whole menu.
  bar: (name) => ipcRenderer.send('bar', name),
  // Talking to FriedLiver: 'toggle' (the mic), 'finish' (a click on it while it listens).
  voice: (action) => ipcRenderer.send('voice', action),
  // Taking notes of a call: 'toggle' (the red tile), and whether it is on (the red dot on the character).
  notes: (action) => ipcRenderer.send('notes', action),
  onNotes: (fn) => ipcRenderer.on('notes', (_e, on) => fn(on)),
  onListening: (fn) => ipcRenderer.on('listening', (_e, on) => fn(on)),
  onVoiceLevel: (fn) => ipcRenderer.on('voice-level', (_e, level) => fn(level)),
  onCharacter: (fn) => ipcRenderer.on('character', (_e, c) => fn(c)),
  onReload: (fn) => ipcRenderer.on('reload', (_e, s) => fn(s)),
  onDoMove: (fn) => ipcRenderer.on('do-move', () => fn()),
  // Shows a characters folder supplies (window.SHOWS): the page says which, the app asks for one by name.
  shows: (list) => ipcRenderer.send('shows', list),
  onShow: (fn) => ipcRenderer.on('show', (_e, name, cast) => fn(name, cast)),
  onSummon: (fn) => ipcRenderer.on('summon', () => fn()),
  onFit: (fn) => ipcRenderer.on('fit', (_e, b) => fn(b)),
  onTheme: (fn) => ipcRenderer.on('theme', (_e, dark) => fn(dark)),
});
