const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, clipboard, screen, safeStorage, nativeTheme, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const chars = require('./characters');
const { Vault } = require('./vault');

const BUILTIN_DIR = path.join(__dirname, 'characters');
const USER_DATA = app.getPath('userData');
const SETTINGS_FILE = path.join(USER_DATA, 'settings.json');
// One press summons the character: brings it out if it is peeking, and plays its move.
const DEFAULT_SHORTCUT = process.platform === 'darwin' ? 'Command+Shift+Space' : 'Control+Shift+Space';

// ---------- settings (where it sits, which character, the folder you picked) ----------
let settings = loadSettings();
function loadSettings() {
  try {
    return { character: null, charactersFolder: null, openAtLogin: false, shortcut: DEFAULT_SHORTCUT, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) };
  } catch {
    // A friendly default for a fresh install: this user's characters repo, if it is there.
    const guess = path.join(os.homedir(), 'FriedLiverCharacters');
    return { character: null, charactersFolder: fs.existsSync(guess) ? guess : null, openAtLogin: false, shortcut: DEFAULT_SHORTCUT };
  }
}
function saveSettings() {
  try { fs.mkdirSync(USER_DATA, { recursive: true }); fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2)); } catch { /* best effort */ }
}

const vault = new Vault(path.join(USER_DATA, 'vault.json'), safeStorage);

// ---------- the clipboard you copied, in memory only ----------
const clip = { texts: [], images: [] }; // images: { dataURL, size } newest first
const CLIP_TEXT_MAX = 50, CLIP_IMG_MAX = 10, CLIP_TEXT_BYTES = 100_000;
let lastText = clipboard.readText();
let lastImageHash = '';
function watchClipboard() {
  setInterval(() => {
    const text = clipboard.readText();
    if (text && text !== lastText) {
      lastText = text;
      // A password manager marks its copy concealed (nspasteboard.org); never keep that. macOS only — a
      // best-effort check, since other platforms do not surface the mark.
      const concealed = process.platform === 'darwin' && (clipboard.read('org.nspasteboard.ConcealedType') || clipboard.read('org.nspasteboard.TransientType'));
      if (!concealed && !passwordValues.has(text) && Buffer.byteLength(text, 'utf8') <= CLIP_TEXT_BYTES) {
        clip.texts = [text, ...clip.texts.filter((t) => t !== text)].slice(0, CLIP_TEXT_MAX);
      }
    }
    const image = clipboard.readImage();
    if (!image.isEmpty()) {
      const buf = image.toPNG();
      const hash = `${buf.length}`;
      if (hash !== lastImageHash) {
        lastImageHash = hash;
        if (buf.length <= 20_000_000) {
          const size = image.getSize();
          const dataURL = `data:image/png;base64,${buf.toString('base64')}`;
          clip.images = [{ dataURL, size: `${size.width} × ${size.height}` }, ...clip.images.filter((i) => i.dataURL !== dataURL)].slice(0, CLIP_IMG_MAX);
        }
      }
    }
  }, 500);
}
function copyBackText(t) { lastText = t; clipboard.writeText(t); }
// A password goes to the system clipboard to be pasted, but is never kept in the app's own history.
const passwordValues = new Set();
function copyPassword(text) { if (!text) return false; lastText = text; passwordValues.add(text); clipboard.writeText(text); return true; }
function copyBackImage(dataURL) {
  const img = nativeImage.createFromDataURL(dataURL);
  lastImageHash = `${img.toPNG().length}`;
  clipboard.writeImage(img);
}

// ---------- the character: one full-screen, see-through, click-through window ----------
let characterWin = null;
let passwordsWin = null;
let tray = null;

// A window shows only its own local page: no navigating away, no opening new windows.
function harden(win) {
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function createCharacterWindow() {
  const display = screen.getPrimaryDisplay();
  characterWin = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
    transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, fullscreenable: false, show: false,
    // ponytail: one window is both the resting pet and the full-screen stage a move flies across
    webPreferences: { preload: path.join(__dirname, 'preload-character.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  harden(characterWin);
  characterWin.setAlwaysOnTop(true, 'screen-saver');
  characterWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  characterWin.setIgnoreMouseEvents(true, { forward: true }); // clicks pass through; the renderer asks for the character's patch back
  characterWin.loadFile(path.join(__dirname, 'character.html'));
  characterWin.once('ready-to-show', () => characterWin.show());
  // Follow a screen that changes size or resolution.
  screen.on('display-metrics-changed', fitToScreen);
  screen.on('display-added', fitToScreen);
  screen.on('display-removed', fitToScreen);
}
function fitToScreen() {
  if (!characterWin) return;
  const b = screen.getPrimaryDisplay().bounds;
  characterWin.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
  characterWin.webContents.send('fit', b);
}

// What the renderer needs to draw: the chosen character, the moves, and the screen.
function stageData() {
  const roots = settings.charactersFolder ? [settings.charactersFolder] : [];
  const all = chars.characters(BUILTIN_DIR, roots);
  const chosen = all.find((c) => c.file === settings.character) || all.find((c) => c.builtIn) || all[0] || null;
  return { chosen, moves: chars.moves(BUILTIN_DIR, roots).join('\n;\n') };
}

function chooseCharacter(file) {
  settings.character = file;
  saveSettings();
  characterWin?.webContents.send('character', stageData().chosen);
  refreshTray();
}

// ---------- the tray menu: everything it does, reliable on all three platforms ----------
function buildMenu() {
  const roots = settings.charactersFolder ? [settings.charactersFolder] : [];
  const all = chars.characters(BUILTIN_DIR, roots);
  const current = settings.character || (all.find((c) => c.builtIn) || {}).file;

  const bySet = new Map();
  for (const c of all) {
    const key = c.builtIn ? 'Comes with Companion' : (c.group ? chars.displayName(c.group) : 'Yours');
    if (!bySet.has(key)) bySet.set(key, []);
    bySet.get(key).push(c);
  }
  const characterItems = [...bySet.entries()].map(([title, list]) => ({
    label: title,
    submenu: list.map((c) => ({ label: c.name, type: 'radio', checked: c.file === current, click: () => chooseCharacter(c.file) })),
  }));

  const clipItems = [];
  for (const img of clip.images) clipItems.push({ label: `Picture  ${img.size}`, click: () => copyBackImage(img.dataURL) });
  if (clip.images.length && clip.texts.length) clipItems.push({ type: 'separator' });
  for (const t of clip.texts) clipItems.push({ label: labelFor(t), click: () => copyBackText(t), toolTip: t.slice(0, 600) });
  if (!clipItems.length) clipItems.push({ label: 'Nothing copied yet', enabled: false }, { label: 'Kept in memory only, until you quit', enabled: false });
  else clipItems.push({ type: 'separator' }, { label: 'Clear History', click: () => { clip.texts = []; clip.images = []; refreshTray(); } });

  const vaultItems = [];
  if (!vault.available()) vaultItems.push({ label: 'No secure store on this computer', enabled: false });
  else {
    for (const e of vault.list()) vaultItems.push({ label: `${e.site} — ${e.username}`, click: () => { if (copyPassword(vault.password(e.id))) notify(`Password for ${e.username} copied`); } });
    if (!vault.list().length) vaultItems.push({ label: 'No passwords saved yet', enabled: false });
    vaultItems.push({ type: 'separator' }, { label: 'Add / Manage Passwords…', click: openPasswords });
  }

  return Menu.buildFromTemplate([
    { label: 'Do Its Move', click: () => characterWin?.webContents.send('do-move') },
    { type: 'separator' },
    { label: 'Character', submenu: characterItems.length ? characterItems : [{ label: 'No characters found', enabled: false }] },
    { label: 'Clipboard', submenu: clipItems },
    { label: 'Passwords', submenu: vaultItems },
    { type: 'separator' },
    { label: `Summon: ${prettyAccel(settings.shortcut)}`, enabled: false },
    { label: 'Choose Characters Folder…', click: chooseFolder },
    { label: 'Open at Login', type: 'checkbox', checked: settings.openAtLogin, click: toggleLogin },
    { type: 'separator' },
    { label: 'Quit Companion', click: () => app.quit() },
  ]);
}
function refreshTray() { if (tray) tray.setContextMenu(buildMenu()); }

// The one global shortcut: pressed anywhere, the character comes out and does its move.
let activeShortcut = null;
function registerShortcut(accel) {
  if (activeShortcut) { globalShortcut.unregister(activeShortcut); activeShortcut = null; }
  if (!accel) return false;
  try {
    const ok = globalShortcut.register(accel, () => characterWin?.webContents.send('summon'));
    if (ok) activeShortcut = accel;
    return ok;
  } catch { return false; }
}

function prettyAccel(a) {
  if (!a) return 'off';
  return a.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl').replace('Command', 'Cmd').replace('Control', 'Ctrl').split('+').join(' ');
}
function labelFor(text, max = 60) {
  const flat = text.split(/\s+/).filter(Boolean).join(' ');
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}
function notify(body) {
  const { Notification } = require('electron');
  if (Notification.isSupported()) new Notification({ title: 'Companion', body, silent: true }).show();
}

async function chooseFolder() {
  const { dialog } = require('electron');
  const res = await dialog.showOpenDialog({ properties: ['openDirectory'], message: 'Choose the folder that holds your characters.' });
  if (res.canceled || !res.filePaths[0]) return;
  settings.charactersFolder = res.filePaths[0];
  saveSettings();
  characterWin?.webContents.send('reload', stageData());
  refreshTray();
}
function toggleLogin(item) {
  settings.openAtLogin = item.checked;
  saveSettings();
  // macOS and Windows do this through the app; Linux has no such API in Electron.
  if (process.platform !== 'linux') app.setLoginItemSettings({ openAtLogin: item.checked });
  else notify('On Linux, add Companion to your desktop\'s Startup Applications.');
}

function openPasswords() {
  if (passwordsWin) { passwordsWin.focus(); return; }
  passwordsWin = new BrowserWindow({
    width: 440, height: 560, resizable: false, title: 'Companion Passwords', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload-passwords.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  harden(passwordsWin);
  passwordsWin.loadFile(path.join(__dirname, 'passwords.html'));
  passwordsWin.once('ready-to-show', () => passwordsWin.show());
  passwordsWin.on('closed', () => { passwordsWin = null; });
}

// ---------- IPC from the renderers ----------
ipcMain.handle('stage', () => stageData());
ipcMain.on('interactive', (_e, on) => { if (characterWin) characterWin.setIgnoreMouseEvents(!on, { forward: true }); });
ipcMain.on('context-menu', () => tray?.popUpContextMenu(buildMenu()));
ipcMain.on('bring-out-state', (_e, placed) => { settings.placed = placed; });

// The vault answers only the passwords window — not the character window, and not a page that is not ours.
const fromPasswords = (e) => passwordsWin && e.sender === passwordsWin.webContents;
ipcMain.handle('vault:available', (e) => (fromPasswords(e) ? vault.available() : false));
ipcMain.handle('vault:list', (e) => (fromPasswords(e) ? vault.list() : []));
ipcMain.handle('vault:add', (e, entry) => { if (!fromPasswords(e)) throw new Error('not allowed'); vault.add(entry); refreshTray(); return vault.list(); });
ipcMain.handle('vault:remove', (e, id) => { if (!fromPasswords(e)) throw new Error('not allowed'); vault.remove(id); refreshTray(); return vault.list(); });
ipcMain.handle('vault:copy', (e, id) => { if (!fromPasswords(e)) return false; const ok = copyPassword(vault.password(id)); if (ok) notify('Password copied'); return ok; });

// ---------- app lifecycle ----------
const single = app.requestSingleInstanceLock();
if (!single) {
  app.quit();
} else {
  app.on('second-instance', () => characterWin?.webContents.send('do-move'));
  app.whenReady().then(() => {
    if (process.platform === 'darwin') app.dock?.hide();
    const icon = nativeImage.createFromPath(path.join(__dirname, 'trayTemplate.png'));
    if (process.platform === 'darwin') icon.setTemplateImage(true);
    tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 18, height: 18 }));
    tray.setToolTip('Companion');
    tray.setContextMenu(buildMenu());
    tray.on('click', () => tray.popUpContextMenu());
    require('electron').session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    createCharacterWindow();
    registerShortcut(settings.shortcut);
    watchClipboard();
    setInterval(refreshTray, 2000); // the clipboard menu shows what has been copied since
    nativeTheme.on('updated', () => characterWin?.webContents.send('theme', nativeTheme.shouldUseDarkColors));
  });
  app.on('window-all-closed', () => { /* a tray app stays up with no windows */ });
  app.on('will-quit', () => globalShortcut.unregisterAll());

  // Scratch-only: COMPANION_SHOT=dir makes it bring the character out, photograph it, play a move,
  // photograph that, and quit — so a headless check can see what renders.
  if (process.env.COMPANION_SHOT) {
    const dir = process.env.COMPANION_SHOT;
    const shoot = async (name) => {
      const img = await characterWin.webContents.capturePage();
      const flat = require('electron').nativeImage.createFromBuffer(img.toPNG());
      fs.writeFileSync(path.join(dir, name + '.png'), flat.toPNG());
    };
    app.whenReady().then(() => setTimeout(async () => {
      characterWin.webContents.send('summon'); // out + move
      await new Promise(r => setTimeout(r, 1200)); await shoot('mid-move');
      await new Promise(r => setTimeout(r, 4000)); await shoot('resting');
      app.quit();
    }, 2500));
  }
}
