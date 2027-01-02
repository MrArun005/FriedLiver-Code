// Maya's own app on Windows and Linux, as maya-app/Sources/Maya/App.swift is on the Mac: her small button at the top of
// the screen, a window only when the person opens it, and her engine (the same script, extensions/friedliver-agents/src/
// standalone) as a process of its own that ends with her.
const { app, BrowserWindow, Menu, Tray, clipboard, globalShortcut, ipcMain, nativeImage, nativeTheme, safeStorage, screen, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const Orb = require('./orb');
const allowed = require('./allowed');
const blur = require('./shared/blur-linux');
const front = require('./front');
const { Keys } = require('./keys');
const { Maya } = require('./engine');
const { Talk } = require('./voice');
const { localBrain } = require('./brain');
const { spoken } = require('./words');

const LINUX = process.platform === 'linux';
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const picture = arg('--picture');

app.setName('Maya');
app.setPath('userData', arg('--data') ? path.resolve(arg('--data')) : path.join(app.getPath('appData'), 'Maya'));
// The name its windows and its entry in the menu share, so the desktop puts the same icon on both.
if (LINUX) app.setDesktopName?.('maya.desktop');
if (process.platform === 'win32') app.setAppUserModelId('dev.friedliver.maya');
// Under Wayland only the desktop itself can give a shortcut that works in every app.
if (LINUX) app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
// The computer's own voice, until hers is fetched (src/voice).
if (LINUX) app.commandLine.appendSwitch('enable-speech-dispatcher');

/** Her engine, its helpers, and what she hears, speaks and thinks small things with. */
const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'vendor');
/** What is hers on this computer: settings, logs, voice. Apart from Chromium's own files. */
const data = path.join(app.getPath('userData'), 'data');
const own = path.join(app.getPath('userData'), 'app.json');

let kept = {};
try { kept = JSON.parse(fs.readFileSync(own, 'utf8')) ?? {}; } catch { /* the first start */ }
function keep(more) {
  kept = { ...kept, ...more };
  try {
    fs.mkdirSync(path.dirname(own), { recursive: true });
    fs.writeFileSync(`${own}.new`, JSON.stringify(kept, null, 2), { mode: 0o600 });
    fs.renameSync(`${own}.new`, own);
  } catch (err) {
    console.error(`app.json: ${err.message}`);
  }
}

/** The environment without what the AppImage put in it for herself: the apps she opens are not in there. */
function plainEnv(env = process.env) {
  const out = { ...env };
  const dir = env.APPDIR;
  if (dir && env.APPIMAGE) {
    for (const k of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']) delete out[k];
    for (const [k, v] of Object.entries(out)) {
      if (!v.includes(dir)) continue;
      const left = v.split(':').filter((p) => p && !p.startsWith(dir)).join(':');
      if (left) out[k] = left;
      else delete out[k];
    }
  }
  return out;
}

let keys, maya, talk, brain, tray;
let orbWin, typeWin, win;
let may = { uses: true, sees: true, missing: [] };
let shortcut = '';
let quitting = false;

// ---------- her engine

function startEngine() {
  const root = path.join(resources, 'engine');
  const script = path.join(root, 'dist', 'maya.js');
  if (!fs.existsSync(script)) throw new Error('this copy of Maya is not complete. Install it again.');
  return spawn(process.execPath, [script, '--root', root, '--data', data], {
    env: { ...plainEnv(), ELECTRON_RUN_AS_NODE: '1', ...(brain?.address ? { MAYA_BRAIN: brain.address } : {}) },
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
}

/** The app the person was in before her own window or box took the keyboard. */
let lastFront = null;
async function remember() { lastFront = (await front.front()) ?? lastFront; }

async function send(words, how = 'typed') {
  const text = String(words || '').trim().slice(0, 2000);
  if (!text || !maya.ready) return false;
  // Without it nothing she starts can be finished: said before the first step, and the request kept.
  if (!may.uses && !(await look()).uses) {
    maya.set({ trouble: '', request: text, held: text });
    talk.say('I need a few small programs before I can use your apps. Turn them on in my window, and I’ll start.', { final: true });
    return true;
  }
  const was = (await front.front()) ?? lastFront;
  maya.held = '';
  return maya.ask(text, { front: was?.name, how });
}

let looking;
function look() {
  looking ??= allowed.look().then((now) => {
    looking = undefined;
    const had = may.uses;
    may = { ...now, ...(may.installing ? { installing: true } : {}) };
    changed();
    // The programs are there now: what was asked before they were.
    if (!had && now.uses && maya.held) void send(maya.held);
    return may;
  });
  return looking;
}

async function allow() {
  if (may.installing || !may.can) return;
  may = { ...may, installing: true };
  changed();
  const done = await allowed.install(may.missing);
  delete may.installing;
  await look();
  if (!done && !may.uses) maya.set({ trouble: `They could not be installed. In a terminal: ${may.how}` });
}

/** The person turns to her: her engine and the small model are ready by the time they have said what they want. */
function near() {
  maya.near();
  if (maya.settings.small !== false) brain?.warm?.();
}

// ---------- her button

/** A line of hers under the button: { text, until, follow }. */
let note = null;
let ack = null;
function tell(text, follow = true) {
  if (open) return;
  const line = spoken(text).trim().slice(0, 160);
  if (!line) return;
  note = { text: line, until: Date.now() + 9000, follow };
  refresh();
}

function now() {
  const t = talk.state;
  const waiting = maya.cards[0]?.title ?? (maya.held ? 'let me use your apps' : '');
  const more = maya.next.length ? ` · ${maya.next.length} next` : '';
  const on = t.mic === 'on';
  const input = {
    voiceOk: t.mic !== 'denied', hearing: on && !t.speaking && (!maya.busy || !!t.words), level: t.level, speaking: t.speaking && !maya.cards.length,
    waiting, working: maya.busy, doing: (maya.step?.title ?? 'Thinking…') + more,
  };
  const acked = Orb.ackNow(ack, Orb.isBusy(Orb.view(input).mode), Date.now());
  ack = acked.ack;
  if (note && note.until < Date.now()) note = null;
  return {
    view: Orb.view({ ...input, ack: acked.text }), words: Orb.tail(t.words), mic: on || t.mic === 'starting',
    // While her voice and ears are fetched, that is what she has to say.
    note: note?.text ?? (t.mic !== 'off' ? t.note ?? '' : ''), follows: !!note?.follow,
  };
}

let shown = '';
function refresh() {
  if (!orbWin || orbWin.isDestroyed()) return;
  const s = now();
  const key = JSON.stringify(s);
  if (key === shown) return;
  shown = key;
  orbWin.webContents.send('orb:state', s);
  if (typeWin && !typeWin.isDestroyed()) typeWin.webContents.send('orb:state', s);
}

const preferences = (preload, more = []) => ({ preload: path.join(__dirname, preload), contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: more });
/** A page of hers stays that page: nothing in it can go anywhere else or open a window. */
function harden(w) {
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.session.setPermissionRequestHandler((_c, _p, answer) => answer(false));
  w.removeMenu();
}

function makeOrb() {
  orbWin = new BrowserWindow({
    ...Orb.origin(kept.orb, screen.getAllDisplays(), screen.getPrimaryDisplay().workArea), width: Orb.WIDTH, height: Orb.HEIGHT,
    frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    // It never takes the keyboard by itself: a click on it leaves the app the person is in where it is.
    skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, title: 'Maya', webPreferences: preferences('preload-orb.js'),
  });
  harden(orbWin);
  orbWin.setAlwaysOnTop(true, 'screen-saver');
  orbWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Clicks beside it go to the app below. On Linux the window is cut to what it shows instead (orb:shape).
  if (LINUX) orbWin.setShape([{ x: 0, y: 0, width: 1, height: 1 }]);
  else orbWin.setIgnoreMouseEvents(true, { forward: true });
  void orbWin.loadFile(path.join(__dirname, 'orb.html'));
  orbWin.once('ready-to-show', () => {
    shown = '';
    refresh();
    orbWin.showInactive();
    blur.apply(orbWin);
  });
  // Closed by somebody else's hand, she would be gone.
  orbWin.on('closed', () => { orbWin = undefined; if (!quitting) makeOrb(); });
}
function placeOrb() {
  if (!orbWin) return;
  orbWin.setPosition(...Object.values(Orb.origin(kept.orb, screen.getAllDisplays(), screen.getPrimaryDisplay().workArea)));
  moved();
}
function toTop() {
  keep({ orb: undefined });
  placeOrb();
}

const fromOrb = (fn) => (e, ...args) => (e.sender === orbWin?.webContents || e.sender === typeWin?.webContents ? fn(...args) : undefined);
ipcMain.handle('orb:state', fromOrb(now));
ipcMain.on('orb:listen', fromOrb(() => { if (talk.state.mic !== 'on' && talk.state.mic !== 'starting') listen(); }));
ipcMain.on('orb:mic', fromOrb(toggleMic));
ipcMain.on('orb:stop', fromOrb(stopFromOrb));
ipcMain.on('orb:setup', fromOrb(() => { page = 'settings'; show(); }));
ipcMain.on('orb:menu', fromOrb(() => menu().popup({ window: orbWin })));
ipcMain.on('orb:open', fromOrb(() => {
  if (!waits()) return show();
  asked = !asked;
  arrange(true);
}));
ipcMain.on('orb:follow', fromOrb(() => {
  const follow = note?.follow;
  note = null;
  refresh();
  if (follow) show();
}));
ipcMain.handle('orb:send', fromOrb(async (text) => (typeof text === 'string' ? send(text) : false)));

function listen() {
  void remember();
  void talk.open();
}
function toggleMic() {
  if (talk.demoOn) talk.toggleDemo(false);
  if (talk.state.mic === 'on' || talk.state.mic === 'starting') talk.close();
  else listen();
}
/** The stop square and the ×: the job; else what she is saying; else the listening. */
function stopFromOrb() {
  ack = null;
  if (talk.demoOn) talk.toggleDemo(false);
  if (maya.busy) {
    maya.stop();
    talk.quiet();
  } else if (talk.state.speaking) talk.quiet();
  else talk.close();
}

// The pointer on her, and dragging.
let hovers = false, leaving;
/** Windows says nothing when the pointer leaves a button that lets clicks through: looked at while it is on her. */
function watchPointer() {
  if (LINUX || leaving) return;
  leaving = setInterval(() => {
    if (!hovers || !orbWin) { clearInterval(leaving); leaving = undefined; return; }
    if (dragging) return;
    const { x, y } = screen.getCursorScreenPoint();
    const on = (b, room = 0) => x >= b.x + room && x < b.x + b.width - room && y >= b.y + room && y < b.y + b.height - room;
    if (!on(orbWin.getBounds()) || (win && !win.isDestroyed() && win.isVisible() && on(win.getBounds(), ROOM.x))) orbWin.webContents.send('orb:left');
  }, 200);
}
ipcMain.on('orb:hover', fromOrb((on) => {
  hovers = on;
  if (on) watchPointer();
  if (!LINUX && !typing) orbWin.setIgnoreMouseEvents(!on, { forward: true });
}));
let dragFrom = null, dragging;
function dragTo(dx, dy) {
  const want = { x: dragFrom.x + dx, y: dragFrom.y + dy };
  const area = screen.getDisplayNearestPoint({ x: Math.round(want.x + Orb.WIDTH / 2), y: Math.round(want.y + 20) }).workArea;
  orbWin.setBounds({ ...Orb.clampTo(want, area), width: Orb.WIDTH, height: Orb.HEIGHT });
  moved();
}
function dropped() {
  clearInterval(dragging);
  dragging = undefined;
  if (!dragFrom || !orbWin) return;
  dragFrom = null;
  const { x, y } = orbWin.getBounds();
  keep({ orb: { x, y } });
  orbWin.webContents.send('orb:dropped');
}
ipcMain.on('orb:drag', fromOrb((dx, dy) => {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || dragging) return;
  dragFrom ??= orbWin.getBounds();
  dragTo(dx, dy);
  // On Windows a window that never comes to the front loses the mouse when it moves fast: it is followed from here.
  if (front.pressed() === undefined) return;
  const at = screen.getCursorScreenPoint(), start = { x: at.x - dx, y: at.y - dy };
  dragging = setInterval(() => {
    if (!orbWin) return dropped();
    const to = screen.getCursorScreenPoint();
    dragTo(to.x - start.x, to.y - start.y);
    if (!front.pressed()) dropped();
  }, 15);
}));
ipcMain.on('orb:drag-end', fromOrb(() => { if (!dragging) dropped(); }));
ipcMain.on('orb:shape', (e, rects) => {
  const w = [orbWin, typeWin].find((x) => x && !x.isDestroyed() && x.webContents === e.sender);
  if (w) cut(w, rects);
});
/** Linux: the window is cut to these rows. */
function cut(w, rects) {
  if (!LINUX || !Array.isArray(rects)) return;
  const b = w.getBounds();
  const all = rects.slice(0, 400).flatMap((r) => {
    if (![r?.x, r?.y, r?.width, r?.height].every(Number.isFinite)) return [];
    const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y));
    const width = Math.min(b.width - x, Math.round(r.width)), height = Math.min(b.height - y, Math.round(r.height));
    return width > 0 && height > 0 ? [{ x, y, width, height }] : [];
  });
  w.setShape(all.length ? all : [{ x: 0, y: 0, width: 1, height: 1 }]);
}

// Typing: only then does she take the keyboard, and the app it came from gets it back. On Windows her button's own window
// can; on Linux one that never takes the keyboard never can, so the box is a small window of its own over the same place.
let typing = false;
let giveBack;
ipcMain.on('orb:typing', fromOrb((on, draft) => {
  typing = on;
  clearTimeout(giveBack);
  if (on) near();
  if (LINUX) {
    if (on) typeWindow(draft);
    else closeType();
    return;
  }
  if (on) {
    void remember();
    orbWin.setFocusable(true);
    orbWin.setIgnoreMouseEvents(false);
    orbWin.focus();
    orbWin.webContents.focus();
  } else {
    orbWin.setIgnoreMouseEvents(!hovers, { forward: true });
    // A second Escape still reaches it.
    giveBack = setTimeout(() => {
      const had = orbWin.isFocused();
      const holder = front.holder();
      // Electron hands the keyboard on with this, whoever has it: back to where the person is now.
      orbWin.setFocusable(false);
      if (!had) front.back(holder);
      else if (!open) front.back(lastFront);
    }, Orb.ESCAPE_MS);
  }
}));

function typeWindow(draft) {
  const b = orbWin.getBounds();
  const at = { x: b.x + 28, y: b.y + 38, width: Orb.BOX, height: 34 };
  void remember();
  if (typeWin && !typeWin.isDestroyed()) {
    typeWin.setBounds(at);
    typeWin.webContents.send('orb:type', draft);
    typeWin.show();
    typeWin.focus();
    return;
  }
  typeWin = new BrowserWindow({
    ...at, minWidth: 10, minHeight: 10, frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Maya', webPreferences: preferences('preload-orb.js', ['--type-box']),
  });
  harden(typeWin);
  typeWin.setAlwaysOnTop(true, 'screen-saver');
  typeWin.on('closed', () => { typeWin = undefined; });
  void typeWin.loadFile(path.join(__dirname, 'orb.html')).then(() => {
    if (!typeWin || !typing) return;
    typeWin.webContents.send('orb:type', draft);
    typeWin.setBounds(at);
    typeWin.show();
    typeWin.focus();
  });
}
function closeType() {
  // Hidden, not closed: the next time it is there at once. The desktop gives the keyboard back.
  if (typeWin && !typeWin.isDestroyed()) typeWin.hide();
}
ipcMain.on('orb:typed', (e, { draft, why }) => {
  if (e.sender !== typeWin?.webContents) return;
  // It stays a moment for a second Escape, seen by nobody.
  if (why === 'escape') {
    typeWin.setShape([{ x: 0, y: 0, width: 1, height: 1 }]);
    clearTimeout(giveBack);
    giveBack = setTimeout(closeType, Orb.ESCAPE_MS);
    typing = false;
    orbWin.webContents.send('orb:typed', { draft, why });
    return;
  }
  orbWin.webContents.send('orb:typed', { draft, why });
  closeType();
});

/** The shortcut: the box under her button, or her open window shut. */
function type() {
  if (open) return hide();
  near();
  orbWin?.webContents.send('orb:type', '');
}

// ---------- her window

let page = 'talk';
/** The person has it open; or clicked her line to see what waits for them. Nothing opens by itself. */
let open = false;
let asked = false;
/** It was open when a job began in front: it comes back with the answer. */
let comesBack = false;
/** Where the person has it, once it has been put in its place: its top and its middle. */
let spot = null;
let settling = 0;
let size = { width: 640, height: 160 };
const ROOM = LINUX ? { x: 0, top: 0, bottom: 0 } : { x: 16, top: 12, bottom: 24 };
const waits = () => maya.cards.length > 0 || !!maya.held;
const alone = () => !open;

function makeWindow() {
  win = new BrowserWindow({
    width: size.width, height: size.height, minWidth: 10, minHeight: 10, frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Maya', icon: path.join(__dirname, 'icon.png'), webPreferences: preferences('preload-window.js'),
  });
  harden(win);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.on('move', () => {
    // Moved by hand, not by fit().
    if (!open || !win.isVisible() || Date.now() < settling) return;
    const b = win.getBounds();
    spot = { top: b.y + ROOM.top, middle: b.x + b.width / 2 };
  });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); hide(); } });
  void win.loadFile(path.join(__dirname, 'window.html'));
}

function windowState() {
  const t = talk.state;
  return {
    os: LINUX ? 'linux' : 'windows', page, alone: alone(), room: !LINUX, allowed: may, shortcut, small: brain?.says?.() ?? '', keysLast: keys.lasting,
    mic: { on: t.mic === 'on', level: t.level, words: t.words, note: t.note ?? '', trouble: t.trouble ?? '' },
    maya: { ...maya.state, step: maya.step?.title ?? '' },
  };
}
let told = '';
function pages() {
  if (!win || win.isDestroyed() || !(open || asked)) return;
  const s = windowState();
  const key = JSON.stringify(s);
  if (key === told) return;
  told = key;
  win.webContents.send('win:state', s);
}

let watching;
function arrange(focus = false) {
  const on = open || (asked && waits());
  clearInterval(watching);
  watching = undefined;
  if (!on) {
    asked = false;
    win?.hide();
    return refresh();
  }
  // Put there by the person meanwhile, a program she needs is seen.
  void look();
  watching = setInterval(() => { if (!may.uses && !may.installing) void look(); }, 3000);
  if (!win || win.isDestroyed()) makeWindow();
  told = '';
  pages();
  fit();
  // (Never setOpacity: on Windows without a graphics card a see-through window is not painted after it.)
  if (!win.isVisible()) win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  if (focus) {
    win.focus();
    win.webContents.focus();
    win.webContents.send('win:shown');
  }
}

/** It takes its content's size with its top where it was; what waits for the person sits under her button. */
function fit() {
  if (!win || win.isDestroyed()) return;
  const width = size.width + 2 * ROOM.x, height = size.height + ROOM.top + ROOM.bottom;
  const o = orbWin.getBounds();
  const area = (open && spot ? screen.getDisplayNearestPoint({ x: Math.round(spot.middle), y: Math.round(spot.top) }) : open ? screen.getPrimaryDisplay() : screen.getDisplayMatching(o)).workArea;
  if (open) spot ??= { top: area.y + area.height * 0.16, middle: area.x + area.width / 2 };
  // What waits is clear of the button and its line of words.
  const { top, middle } = open ? spot : { top: o.y + Orb.HEIGHT - 22, middle: o.x + o.width / 2 };
  const x = Math.round(Math.min(Math.max(middle - size.width / 2, area.x + 8), area.x + area.width - size.width - 8));
  const y = Math.round(Math.max(area.y + 8, Math.min(top, area.y + area.height - size.height - 8)));
  settling = Date.now() + 400;
  win.setBounds({ x: x - ROOM.x, y: y - ROOM.top, width, height });
  if (LINUX) cut(win, Orb.rounded({ x: 0, y: 0, width, height }, 20));
}
/** Her button moved: what stands under it follows. */
function moved() { if (!open && win?.isVisible()) fit(); }

function show() {
  if (!open) void remember();
  open = true;
  near();
  arrange(true);
}
function hide() {
  comesBack = false;
  open = false;
  asked = false;
  arrange();
}

const DO = {
  size: (s) => {
    if (!Number.isFinite(s?.width) || !Number.isFinite(s?.height)) return;
    size = { width: Math.min(900, s.width), height: Math.min(1200, s.height) };
    fit();
  },
  hide,
  send: (text) => void send(text),
  fresh: () => maya.fresh(),
  stop,
  mic: toggleMic,
  drop: (id) => maya.drop(String(id)),
  answer: (a) => { if (maya.cards.some((c) => c.id === a?.id)) maya.answerCard(a.id, a.allow === true, a.values && typeof a.values === 'object' ? a.values : {}); },
  page: (to) => {
    page = to === 'back' ? (kept.welcomed ? 'talk' : 'welcome') : ['settings', 'models'].includes(to) ? to : 'talk';
    if (page === 'models') maya.lookForModels();
    changed();
  },
  choose: (c) => { if (c && typeof c === 'object') maya.choose(c); },
  look: () => maya.lookForModels(),
  connect: ({ url, key } = {}) => {
    if (typeof url !== 'string') return;
    if (key) keys.set(url, String(key));
    maya.modelsAt(url);
  },
  allow: () => void allow(),
  copy: (text) => { if (text === may.how) clipboard.writeText(may.how); },
  link: (url) => { if (/^https?:\/\//.test(String(url))) void shell.openExternal(String(url)); },
  welcomed: (set) => {
    maya.choose(set);
    keep({ welcomed: true });
    page = 'talk';
    hide();
    tell(shortcut ? `Click to talk · ${shortcut} to type` : 'Click to talk', false);
  },
};
const fromWindow = (fn) => (e, ...args) => (e.sender === win?.webContents ? fn(...args) : undefined);
ipcMain.handle('win:state', fromWindow(windowState));
ipcMain.handle('win:has-key', fromWindow((url) => keys.has(String(url))));
ipcMain.on('win:do', fromWindow((what, x) => { if (Object.hasOwn(DO, what)) DO[what](x); }));

// ---------- the menu

/** Every request, step and time of hers (standalone/runLog.ts), on this computer only. */
function log() {
  const rows = path.join(data, 'logs', 'requests.csv');
  if (fs.existsSync(rows)) shell.showItemInFolder(rows);
  else tell('No log yet: ask me something first.');
}
function stop() {
  if (talk.demoOn) talk.toggleDemo(false);
  maya.stop();
}
/** Somebody talks with her by himself, for showing her. */
async function demonstrate() {
  if (!talk.demoOn && !may.uses && !(await look()).uses) return tell('First let me use your apps, in Settings, then start the demo.');
  talk.toggleDemo(!talk.demoOn);
}
const menu = () => Menu.buildFromTemplate([
  { label: 'Open Maya', click: show },
  { label: 'Stop', click: stop },
  { label: 'Start or Stop the Demo', click: () => void demonstrate() },
  { type: 'separator' },
  { label: 'Settings', click: () => { page = 'settings'; show(); } },
  { label: 'Show the Log', click: log },
  { label: 'Put Maya Back at the Top', click: toTop },
  { label: 'Quit Maya', click: () => app.quit() },
]);

// ---------- putting it together

function changed() {
  talk.working(maya.busy || talk.demoOn);
  refresh();
  pages();
}

function connect() {
  const seen = {};
  /** What changed by itself, once. */
  const fresh = (name, value) => { const was = seen[name]; seen[name] = value; return was !== undefined && was !== value; };
  maya.on('change', () => {
    // Another card, or none: it waits unseen until it is clicked too.
    if (fresh('card', maya.cards[0]?.id ?? '') || fresh('held', maya.held)) { if (!open) { asked = false; arrange(); } }
    if (fresh('trouble', maya.trouble) && maya.trouble) tell(maya.trouble);
    changed();
  });
  /** A job ended, and nothing more is on her list (which is known a moment later than the end is). */
  let ended = false;
  const settle = () => {
    if (!ended || maya.busy || maya.next.length) return;
    ended = false;
    if (comesBack) {
      comesBack = false;
      show();
    } else if (!maya.answer && !maya.trouble) ack = { text: 'Done', at: Date.now() };
  };
  maya.on('change', settle);
  maya.on('began', () => {
    ack = null;
    ended = false;
    // She works where the person watches: her window leaves the middle of the screen, and comes back with the answer.
    if (maya.settings.works !== 'front' || !open) return;
    hide();
    comesBack = true;
  });
  maya.on('over', () => { ended = true; settle(); });
  maya.on('aloud', (text, how) => {
    talk.say(text, how);
    if (how.final) tell(text);
  });
  talk.on('change', () => {
    const t = talk.state;
    if (fresh('voice', t.trouble ?? '') && t.trouble) tell(t.trouble);
    changed();
  });
  talk.on('said', (text, how) => void send(text, how === 'demo' ? 'demo' : 'voice'));
  talk.on('mark', (what) => maya.mark(what));
  talk.on('begun', () => { void remember(); near(); });
  talk.on('tell', (text) => tell(text));
  seen.card = seen.held = seen.trouble = seen.voice = '';
}

/** Ctrl Alt Space as the Mac's ⌥Space; taken by another app, the next. Alt Space itself is the window menu here. */
function takeShortcut() {
  for (const keysOf of ['Control+Alt+Space', 'Alt+Shift+Space', 'Control+Shift+Space']) {
    try {
      if (!globalShortcut.register(keysOf, type)) continue;
    } catch {
      continue;
    }
    shortcut = keysOf.replace('Control', 'Ctrl').replaceAll('+', ' ');
    return;
  }
}

function start() {
  keys = new Keys(path.join(app.getPath('userData'), 'keys.json'), safeStorage);
  brain = picture ? undefined : localBrain({ dataDir: data, resourcesDir: resources });
  maya = new Maya({ spawn: startEngine, keys, log: (line) => { if (process.env.MAYA_LOG) process.stderr.write(line); } });
  talk = new Talk({ dataDir: data, resourcesDir: resources, settings: () => maya.settings, maya: () => maya.state, brain });
  connect();
  makeOrb();
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, process.platform === 'win32' ? 'tray.ico' : 'tray.png')));
  tray.setToolTip('Maya');
  tray.setContextMenu(menu());
  tray.on('click', show);
  for (const change of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(change, placeOrb);
  setInterval(refresh, 150);
  if (picture) return require('./picture')({ name: picture, maya, talk, tell, set: (more) => {
    if (more.page) page = more.page;
    if (more.open) show();
    if (more.asked) { asked = true; arrange(true); }
    if (more.type) type();
    if (more.shortcut) shortcut = more.shortcut;
    if ('light' in more) nativeTheme.themeSource = more.light ? 'light' : 'dark';
    if (more.may) may = more.may;
    changed();
  } });
  takeShortcut();
  void look();
  maya.start();
  if (!kept.welcomed) {
    page = 'welcome';
    show();
  } else if (process.argv.includes('--type')) setTimeout(type, 500);
  // Somebody talks with her by himself from the start, as the Mac's app has it (src/voice/demo.js).
  else if (process.argv.includes('--demo')) setTimeout(() => void demonstrate(), 1500);
}

/** She and her engine end together: it is given a moment to end by itself, then no more. */
function end() {
  quitting = true;
  globalShortcut.unregisterAll();
  talk?.dispose();
  brain?.dispose();
  const child = maya?.quit();
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const late = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 4000);
    child.once('exit', () => { clearTimeout(late); resolve(); });
  });
}

if (!picture && !app.requestSingleInstanceLock()) app.quit();
else {
  // Started again, she is opened; `maya --type` opens her type box, for a shortcut of the desktop's own.
  app.on('second-instance', (_e, argv) => { if (maya) argv.includes('--type') ? type() : show(); });
  app.on('window-all-closed', () => {});
  app.on('will-quit', (e) => {
    e.preventDefault();
    void end().finally(() => app.exit(0));
  });
  app.on('before-quit', () => {
    quitting = true;
    // First of all: her sound's window closing would be a microphone that was lost, and opened anew.
    talk?.dispose();
  });
  app.whenReady().then(start).catch((err) => { console.error(err); app.exit(1); });
}
