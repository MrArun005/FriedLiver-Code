const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, clipboard, screen, shell, safeStorage, nativeTheme, globalShortcut, desktopCapturer, powerMonitor, net, dialog } = require('electron');
// The packaged app's check of Maya's voice (scripts/check-package.js): only that runs, then it quits.
if (process.env.COMPANION_MAYA_SELFTEST) return require('./maya-selftest.js').run(process.env.COMPANION_MAYA_SELFTEST);
const path = require('path');
const fs = require('fs');
const os = require('os');
const chars = require('./characters');
const { Vault } = require('./vault');
const alive = require('./alive');
const ocr = require('./ocr');
const reach = require('./reach');
const reachOS = require('./reach-os');
const claudeHooks = require('./claude-hooks');
const menuModel = require('./menu-model');
const voice = require('./voice');
const voiceWin = require('./voice-win');
const voiceLinux = require('./voice-linux');
const wakeLinux = require('./wake-linux');
const whisper = require('./whisper');
const ear = require('./ear');
const maya = require('./maya.js');
const blurLinux = require('./blur-linux.js');
const { quickReply } = require('./quick-replies.js');
const { MayaHost } = require('./maya-host.js');
const wake = require('./wake');
const wakeControls = require('./wake-controls');
const { VoiceLink, current: voiceLinkCurrent } = require('./voice-link');
const notes = require('./notes');
const ownCommands = require('./own-commands');
const followUpCheck = require('./followUp');
const notesWin = require('./notes-win');
const notesLinux = require('./notes-linux');
const autostartLinux = require('./autostart-linux');
const switchKeys = require('./switch-shortcut');
const setup = require('./setup');
const island = require('./island');
const feedback = require('./feedback');
const behind = require('./behind');
const ears = require('./ears');
const { Keywords } = require('./keywords');
const { Timing } = require('./timing');
/** The Companion's last actions by name only, for Send Feedback (feedback.js). */
const recent = new feedback.Recent();
const updates = require('./updates');
const { execFile, execFileSync, spawn } = require('child_process');

/**
 * On Windows, the Companion's windows ask to be left out of screen pictures (WDA_EXCLUDEFROMCAPTURE through
 * setContentProtection), so FriedLiver's whole-screen screenshots for an agent (system_screen) show what is under them,
 * never the Companion itself or its passwords window. Only the Companion's own windows: never the IDE's main window,
 * which would then be black in the person's own screen sharing (docs/ACTION-COVERAGE.md). Not on the Mac, where
 * FriedLiver leaves its processes out of the picture itself and this would also hide them from screen sharing.
 */
function protectFromCapture(win) {
  if (process.platform === 'win32') win.setContentProtection(true);
}

// Windows: the Companion's pages answer UI Automation natively, as Edge's do (Chromium's UiaProvider, which Electron
// leaves off): Narrator, FriedLiver's own app control and a person's automation read its setup window's buttons and text.
// The tree is only built while something asks, and holds nothing MSAA did not already expose; password boxes say so.
if (process.platform === 'win32') app.commandLine.appendSwitch('enable-features', 'UiaProvider');

const BUILTIN_DIR = path.join(__dirname, 'characters');
const USER_DATA = app.getPath('userData');
const SETTINGS_FILE = path.join(USER_DATA, 'settings.json');
// An error nothing caught is written to errors.log and the Companion goes on. Electron's own answer, a modal error box,
// stops the main process until someone closes it: a tray app with nobody at the screen then answers nothing (CI's
// first-launch check saw the setup's Done and FriedLiver's choice go unanswered).
const ERRORS_FILE = path.join(USER_DATA, 'errors.log');
function logError(kind, err) {
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.appendFileSync(ERRORS_FILE, `${new Date().toISOString()} ${kind}: ${err && err.stack ? err.stack : String(err)}\n`);
  } catch { /* best effort */ }
}
process.on('uncaughtException', (err) => logError('uncaught', err));
process.on('unhandledRejection', (err) => logError('unhandled rejection', err));
// One press summons the character: brings it out if it is peeking, and plays its move.
const DEFAULT_SHORTCUT = process.platform === 'darwin' ? 'Command+Shift+Space' : 'Control+Shift+Space';

// ---------- settings (where it sits, which character, the folder you picked) ----------
let settings = loadSettings();
function loadSettings() {
  try {
    return { character: null, charactersFolder: null, openAtLogin: false, reactions: true, wander: true, shortcut: DEFAULT_SHORTCUT, voiceShortcut: voice.DEFAULT_SHORTCUT, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) };
  } catch {
    // A friendly default for a fresh install: this user's characters repo, if it is there.
    const guess = path.join(os.homedir(), 'FriedLiverCharacters');
    return { character: null, charactersFolder: fs.existsSync(guess) ? guess : null, openAtLogin: false, reactions: true, shortcut: DEFAULT_SHORTCUT, voiceShortcut: voice.DEFAULT_SHORTCUT };
  }
}
function saveSettings() {
  try { fs.mkdirSync(USER_DATA, { recursive: true }); fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2)); } catch { /* best effort */ }
}

const vault = new Vault(path.join(USER_DATA, 'vault.json'), safeStorage);

// ---------- the clipboard you copied, in memory only ----------
const clip = { texts: [], images: [] }; // images: { dataURL, size } newest first
const CLIP_TEXT_MAX = 50, CLIP_IMG_MAX = 10, CLIP_TEXT_BYTES = 100_000;
let lastText = '';
let lastImageHash = '';
function watchClipboard() {
  // Read for the first time here, once the app is ready: asked any earlier, the clipboard stays empty for good on Linux.
  lastText = clipboard.readText();
  { const now = clipboard.readImage(); if (!now.isEmpty()) lastImageHash = `${now.toPNG().length}`; } // what was copied before it started is not news
  setInterval(() => {
    const text = clipboard.readText();
    if (text && text !== lastText) {
      lastText = text;
      // A password manager marks its copy concealed (nspasteboard.org); never keep that. macOS only — a
      // best-effort check, since other platforms do not surface the mark.
      const concealed = process.platform === 'darwin' && (clipboard.read('org.nspasteboard.ConcealedType') || clipboard.read('org.nspasteboard.TransientType'));
      if (!concealed && !passwordValues.has(text) && Buffer.byteLength(text, 'utf8') <= CLIP_TEXT_BYTES) {
        clip.texts = [text, ...clip.texts.filter((t) => t !== text)].slice(0, CLIP_TEXT_MAX);
        react('copy');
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
          react('copy-picture');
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
  const area = alive.stageArea(process.platform, screen.getPrimaryDisplay());
  characterWin = new BrowserWindow({
    x: area.x, y: area.y, width: area.width, height: area.height,
    transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, fullscreenable: false, show: false,
    // ponytail: one window is both the resting pet and the full-screen stage a move flies across
    webPreferences: { preload: path.join(__dirname, 'preload-character.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  protectFromCapture(characterWin);
  harden(characterWin);
  if (process.env.COMPANION_DEBUG) characterWin.webContents.on('console-message', (_e, _level, message) => console.log('page:', message));
  characterWin.setAlwaysOnTop(true, 'screen-saver');
  characterWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  characterWin.setIgnoreMouseEvents(true, { forward: true }); // clicks pass through, but for the patches the page reports (see watchPointer)
  characterWin.loadFile(path.join(__dirname, 'character.html'));
  // The helper hidden (orbOnly, the default): it is kept, out of sight, and never shown.
  characterWin.once('ready-to-show', () => { if (!orbOnly()) characterWin.show(); });
  // A reloaded page starts out of the know: tell it again if an agent is waiting.
  characterWin.webContents.on('did-finish-load', () => { if (keepingClear) characterWin?.webContents.send('keep-clear', true); });
  // Follow a screen that changes size or resolution.
  screen.on('display-metrics-changed', fitToScreen);
  screen.on('display-added', fitToScreen);
  screen.on('display-removed', fitToScreen);
}
function fitToScreen() {
  if (!characterWin) return;
  const b = alive.stageArea(process.platform, screen.getPrimaryDisplay());
  characterWin.setBounds(b);
  characterWin.webContents.send('fit', b);
}

// What the renderer needs to draw: the chosen character, the moves, and the screen.
function stageData() {
  const roots = settings.charactersFolder ? [settings.charactersFolder] : [];
  const all = chars.characters(BUILTIN_DIR, roots);
  const chosen = withPower(all.find((c) => c.file === settings.character) || all.find((c) => c.builtIn) || all[0] || null);
  return { chosen, moves: chars.moves(BUILTIN_DIR, roots).join('\n;\n') };
}
// Shows the characters folder supplies, as [name, menu title], told by the page; it is a folder's script, so checked.
let shows = [];
ipcMain.on('shows', (_e, list) => {
  shows = Array.isArray(list) ? list.filter((s) => Array.isArray(s) && typeof s[0] === 'string' && typeof s[1] === 'string').slice(0, 20) : [];
  refreshTray();
});
// A show gets every character's pictures; it picks its own cast from them.
function playShow(name) {
  const roots = settings.charactersFolder ? [settings.charactersFolder] : [];
  const cast = chars.characters(BUILTIN_DIR, roots).map((c) => ({ id: c.id, idle: c.idle, run: c.run || c.idle }));
  characterWin?.webContents.send('show', name, cast);
}
// A character's power goes with its name: Thor's lightning, Spider-Man's web, sparks for one without.
function withPower(c) { return c ? { ...c, power: alive.powerFor(c.id) } : c; }
let powersCode = '';
try { powersCode = fs.readFileSync(path.join(__dirname, 'powers.js'), 'utf8'); } catch { /* it rests without them */ }
// The page cannot load modules: the tested throw and stroll are handed to it as their own source.
powersCode += `\n;window.COMPANION_FALL = (() => { const GRAVITY = ${alive.GRAVITY}, BOUNCE = ${alive.BOUNCE}; return ${alive.fall.toString()}; })();`
  + `\nwindow.COMPANION_STROLL = (x, max) => (${alive.strollTarget.toString()})(x, max, Math.random);`
  + `\nwindow.COMPANION_CLEAR = (() => { const TOAST_ZONE = ${JSON.stringify(alive.TOAST_ZONE)}; const toastZone = ${alive.toastZone.toString()}; const clearOf = ${alive.clearOf.toString()}; return (x, size, width, max) => clearOf(x, size, toastZone(width), max); })();`;
const STROLL_AFTER = process.env.COMPANION_STROLL_MS ? process.env.COMPANION_STROLL_MS.split(',').map(Number) : null;
function usePower() { characterWin?.webContents.send('power'); }

// The helper's look: only how it looks. Its name is never the wake word; the Companion answers to Maya.
function chooseCharacter(file) {
  settings.character = file;
  saveSettings();
  characterWin?.webContents.send('character', stageData().chosen);
  refreshTray();
}

// ---------- the tray menu: everything it does, reliable on all three platforms ----------
function menuTemplate() {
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
    submenu: list.map((c) => ({ label: c.name, type: 'radio', checked: c.file === current, click: () => { chooseCharacter(c.file); shareChoice(); } })),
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

  const shelfItems = shelf.items.map((i) => (i.kind === 'file'
    ? { label: i.name, toolTip: i.path, click: () => shell.showItemInFolder(i.path) }
    : { label: `“${i.name}”`, click: () => copyBackText(i.text) }));
  if (!shelfItems.length) shelfItems.push({ label: 'Drop files or text on the character', enabled: false }, { label: 'A few now, a few later — then drag them all out', enabled: false });
  else shelfItems.push({ type: 'separator' }, { label: 'Clear Shelf', click: () => { shelf.clear(); shelfChanged(); } });

  const timerItems = [];
  if (timer) timerItems.push({ label: `${alive.remaining(timer.endsAt - Date.now())} left of ${alive.minutesLabel(timer.minutes)}`, enabled: false }, { label: 'Cancel Timer', click: cancelTimer }, { type: 'separator' });
  for (const min of alive.TIMER_PRESETS) timerItems.push({ label: alive.minutesLabel(min), click: () => startTimer(min) });

  const playingItems = [];
  if (playing.track) {
    playingItems.push({ label: alive.label(alive.trackLine(playing.track) || 'Something is playing', 60), enabled: false }, { type: 'separator' },
      { label: playing.track.playing ? 'Pause' : 'Play', click: () => media('PlayPause') },
      { label: 'Next', click: () => media('Next') }, { label: 'Previous', click: () => media('Previous') });
  } else playingItems.push({ label: process.platform === 'linux' ? 'Nothing is playing' : 'Shown on Linux for now', enabled: false });

  // In the order of a busy day: what talks to your agents first, then what it keeps for you, then itself.
  // The helper's looks: how it looks, never a name to say (the wake word is always "Hey Maya").
  const sets = characterItems.length > 1 ? characterItems.flatMap((set) => [{ type: 'separator' }, { label: `Look: ${set.label}`, enabled: false }, ...set.submenu])
    : characterItems.length ? [{ type: 'separator' }, { label: 'Look', enabled: false }, ...characterItems[0].submenu] : [{ type: 'separator' }, { label: 'No looks found', enabled: false }];
  // What is used every day, as the approved board has it; everything else is one step in, under More.
  const waiting = agents.filter((c) => c.status === 'needs-you').length;
  const keyed = (label, accel) => (accel ? `${label}  (${prettyAccel(accel)})` : label);
  const more = [
    ...(VOICE.ok ? [{ label: keyed('Start or Stop a Session', voice.SESSION_SHORTCUT), glyph: 'mic', click: () => voiceSession() }] : []),
    { ...claudeCodeItem(), glyph: 'bell' },
    { type: 'separator' },
    { label: 'Clipboard', glyph: 'clipboard', submenu: clipItems },
    { label: shelf.items.length ? `Shelf (${shelf.items.length})` : 'Shelf', glyph: 'tray', submenu: shelfItems },
    { label: 'Capture', glyph: 'camera', submenu: [
      { label: 'Capture a Region', click: () => capture('picture') },
      { label: 'Copy Text from the Screen', click: () => capture('text') },
    ] },
    { label: timer ? `Timer  ${alive.remaining(timer.endsAt - Date.now())}` : 'Timer', glyph: 'timer', submenu: timerItems },
    { label: 'Now Playing', glyph: 'music', submenu: playingItems },
    // The helper: a small character for the tools (capture, copy, the shelf, reading aloud); how it looks is the list.
    { label: 'Helper', glyph: 'face', submenu: [
      { label: 'Show the Helper (capture, copy, read)', type: 'checkbox', checked: !orbOnly(), enabled: islandOn(), click: (item) => setOrbOnly(!item.checked) },
      { type: 'separator' },
      { label: 'Do Its Move', click: () => characterWin?.webContents.send('do-move') },
      { label: 'Use Its Power', click: usePower },
      ...shows.map(([name, title]) => ({ label: title, click: () => playShow(name) })),
      { type: 'separator' },
      { label: 'Reactions', type: 'checkbox', checked: settings.reactions !== false, click: (item) => { settings.reactions = item.checked; saveSettings(); } },
      { label: 'Wander About', type: 'checkbox', checked: settings.wander !== false, click: (item) => { settings.wander = item.checked; saveSettings(); sendMood(); } },
      ...sets,
    ] },
    { type: 'separator' },
    ...updateItems(),
    { label: 'Send Feedback…', click: () => sendFeedback() },
    { label: 'Quit', click: () => app.quit() },
  ];
  return [
    { label: VOICE.ok ? keyed('Talk', voice.voiceShortcut(settings.voiceShortcut)) : `Talk — ${VOICE.why}`, glyph: 'mic', enabled: VOICE.ok, click: () => voiceToggle() },
    ...(VOICE.ok ? [{ label: 'Type to Maya', glyph: 'plus', click: () => typeToMaya() }] : []),
    { label: waiting ? `What needs you  ${waiting}` : 'What needs you', glyph: 'people', submenu: agentItems() },
    { type: 'separator' },
    ...notesMenuItems(),
    { label: 'Passwords', glyph: 'key', submenu: vaultItems },
    { label: 'Send to an app', glyph: 'send', submenu: [
      ...connections.all.map((c) => ({ label: `${c.name}…`, click: () => openPrompt({ mode: 'prompt', key: c.key }) })),
      ...(connections.all.length ? [{ type: 'separator' }] : [{ label: 'Connect an app, then type prompts into it from here', enabled: false }]),
      { label: 'Connect an Open App…', click: () => openPrompt({ mode: 'connect' }) },
    ] },
    { type: 'separator' },
    ...(update.available ? [{ label: update.working ? `Downloading ${update.available.version}…` : `Update to ${update.available.version} and Restart`, enabled: !update.working, click: installUpdate }] : []),
    ...(VOICE.ok ? [{ label: settings.wakeMuted ? 'Start listening' : 'Stop listening', click: () => toggleWakeMute() }] : []),
    { label: 'Settings', submenu: [
      { label: 'Set Up Companion…', click: openSetup },
      ...(process.platform === 'linux' ? [] : [{ label: 'Set Up App Control in FriedLiver…', click: () => shell.openExternal(setup.EDITOR_SETUP).catch(() => say('I could not find FriedLiver to open')) }]),
      { type: 'separator' },
      { label: 'Open at Login', type: 'checkbox', checked: settings.openAtLogin, click: toggleLogin },
      { label: 'Choose Characters Folder…', click: chooseFolder },
      { type: 'separator' },
      { label: `Summon: ${prettyAccel(settings.shortcut)}`, enabled: false },
      ...(VOICE.ok ? [{ type: 'separator' }, { label: 'Hold to Talk', enabled: false },
        ...voice.SHORTCUTS.map((accel) => ({ label: prettyAccel(accel), type: 'radio', checked: voice.voiceShortcut(settings.voiceShortcut) === accel, click: () => setVoiceShortcut(accel) })),
        { label: 'Off', type: 'radio', checked: voice.voiceShortcut(settings.voiceShortcut) === '', click: () => setVoiceShortcut('off') },
        { label: 'Switch Voice ⇄ Typing', submenu: [...switchKeys.choices().map((accel) => ({ label: prettyAccel(accel), type: 'radio', checked: switchShortcutNow() === accel, click: () => setSwitchShortcut(accel) })),
          { label: 'Off', type: 'radio', checked: switchShortcutNow() === '', click: () => setSwitchShortcut('off') }] },
        { label: 'Heard on this PC only; the audio is never kept', enabled: false },
        { type: 'separator' }, { label: 'Wake Word', enabled: false },
        ...(WAKE ? [
        { label: settings.wakeWord ? wake.listeningLine(wakeNameNow()) : `Listen for “${wakeSaid()}”`, type: 'checkbox', checked: !!settings.wakeWord, click: (item) => setWake(item.checked) },
        ...(LINUX_VOICE ? [{ label: voiceLinux.WAKE_OPT_IN_NOTE, enabled: false }] : []),
        ] : []),
        { label: 'Maya at the Top of the Screen', type: 'checkbox', checked: islandOn(), click: (item) => setIsland(item.checked) },
      { label: 'Put Maya Back at the Top', enabled: islandOn() && !!settings.islandPos, click: islandToTop },
        ...(VOICE.ok ? [{ label: 'Mute the Microphone', type: 'checkbox', checked: !!settings.wakeMuted, accelerator: wakeControls.MUTE_SHORTCUT, click: toggleWakeMute }] : []),
        // "Stop" and "wait" without her name, while she speaks or a task runs (ears.js).
        ...(VOICE.ok ? [{ label: 'Hear “Stop” While I Talk or Work', type: 'checkbox', checked: settings.stopByVoice !== false, click: (item) => { settings.stopByVoice = item.checked; saveSettings(); earsUpdate(); } }, ...(behind.places().length ? [{ label: 'Keep FriedLiver Running Behind Me', type: 'checkbox', checked: settings.behind !== false, click: (item) => { settings.behind = item.checked; saveSettings(); behindFailed = false; if (item.checked) startBehind(); } }] : [])] : []),
        ...(WAKE ? [
        // Windows' own: dictation beside its wake grammar. On Linux whisper already hears everything as itself.
        ...(WIN_VOICE ? [{ label: 'Fewer False Wakes', type: 'checkbox', checked: wakeStrictNow(), click: (item) => { settings.wakeStrict = item.checked; saveSettings(); wakeRename(); } }] : []),
        { label: 'Sensitivity', submenu: wakeControls.SENSITIVITIES.map((s) => ({ label: wakeControls.TITLES[s], type: 'radio', checked: wakeControls.sensitivity(settings.wakeSensitivity) === s, click: () => { settings.wakeSensitivity = s; saveSettings(); } })) },
        ...(LINUX_VOICE ? voiceLinux.wakeMenuLines(wakeWordOn() ? linuxNotReady() : '').map((label) => ({ label, enabled: false })) : [{ label: 'Its own small recognizer listens while on', enabled: false }]),
        ] : []),
        { type: 'separator' },
        { label: 'Accurate Speech (whisper.cpp, on this PC)', type: 'checkbox', checked: settings.accurateSpeech !== false, enabled: !!whisper.findBinary(), click: (item) => setAccurateSpeech(item.checked) },
        { label: whisperNow.getting ? 'Getting the model…' : whisperNow.state === 'ready' ? 'Model ready; the audio is never kept' : 'Downloaded once, checked by SHA-256', enabled: false },
        ...(WIN_VOICE && ear.find() ? [{ label: "Windows' Own Recognizer (after a restart)", type: 'checkbox', checked: settings.windowsEar === true, click: (item) => { settings.windowsEar = item.checked; saveSettings(); say('Restart Maya and she listens that way.', { sticky: true }); } }] : []),
        { label: 'Hearing', enabled: settings.accurateSpeech !== false && !!whisper.findBinary(), submenu: [
          ...Object.entries(whisper.HEARINGS).map(([id, h]) => ({ label: `${h.title}: ${h.menu}`, type: 'radio', checked: whisper.hearing(settings.hearing) === id, click: () => setHearing(id) })),
        ] },
        { label: 'Voice', enabled: settings.speakReplies !== false, submenu: [
          { label: mayaDir() ? 'Maya (made on this PC)' : maya.downloaded() ? (mayaGetting ? 'Maya (downloading her voice…)' : 'Maya (downloads her voice once)') : 'Maya (not in this copy)', type: 'radio', enabled: !!mayaDir() || maya.downloaded(), checked: mayaOn(), click: () => setVoice('maya') },
          { label: process.platform === 'win32' ? "Windows' Voice" : "The System's Voice", type: 'radio', checked: !mayaOn(), click: () => setVoice('system') },
        ] },
        { label: 'Maya Assistant (ChatGPT + App Control)', type: 'checkbox', checked: !!settings.mayaAssistant, click: item => {
          stopChat();
          settings.mayaAssistant = item.checked;
          taskEpoch++;
          saveSettings();
          say(item.checked ? 'Maya can read and operate apps through FriedLiver. Review permissions in the editor.' : 'Maya Assistant off.', { sticky: true });
        } },
        { label: 'ChatGPT Answers (Codex)', type: 'checkbox', checked: !!settings.codexChat, click: item => {
          stopChat();
          settings.codexChat = item.checked;
          saveSettings();
          say(item.checked ? 'Questions go to ChatGPT. Test routing is a separate option.' : 'Back to FriedLiver.', { sticky: true });
        } },
        { label: 'Maya Project Tasks (Codex)', type: 'checkbox', checked: !!settings.projectTasks, click: item => {
          settings.projectTasks = item.checked;
          saveSettings();
          say(item.checked ? 'Use ChatGPT Answers and open one trusted folder in FriedLiver.' : 'Project routing off.', { sticky: true });
        } },
        { label: 'Route Test Commands to FriedLiver', type: 'checkbox', checked: !!settings.routeTests, click: item => {
          settings.routeTests = item.checked;
          saveSettings();
          say(item.checked ? 'Test commands use the open editor’s agent and permissions. Choose Codex there for ChatGPT sign-in.' : 'Test routing off.', { sticky: true });
        } },
        { label: 'Speak Replies', type: 'checkbox', checked: settings.speakReplies !== false, click: (item) => { settings.speakReplies = item.checked; saveSettings(); say(item.checked ? "I'll say my answers aloud." : "I'll answer on screen only.", { sticky: true }); } },
        // Listening on after an answer goes with the wake word (spokeReply): Windows and Linux.
        ...(WAKE ? [{ label: 'Keep Listening', submenu: voice.TALK_WINDOWS.map((sec) => ({ label: sec ? (sec < 60 ? `${sec} seconds of quiet` : `${sec / 60} minute${sec > 60 ? 's' : ''} of quiet`) : 'Off: the name each time', type: 'radio', checked: voice.talkWindowMs(settings) === sec * 1000, click: () => setTalkSeconds(sec) })) }] : [])] : []),
      ...notesSettingsItems(),
      { type: 'separator' },
      { label: 'Check for Updates Automatically', type: 'checkbox', checked: settings.autoUpdate !== false, click: (item) => { settings.autoUpdate = item.checked; saveSettings(); } },
    ] },
    { label: 'More', submenu: more },
  ];
}
function buildMenu() { return Menu.buildFromTemplate(menuModel.native(menuTemplate())); }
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
  // macOS and Windows do this through the app; Linux has no such API in Electron: the XDG autostart entry (autostart-linux.js).
  if (process.platform !== 'linux') { app.setLoginItemSettings({ openAtLogin: item.checked }); return; }
  const r = autostartLinux.setOpenAtLogin(item.checked);
  if (!r.ok) { settings.openAtLogin = autostartLinux.isOpenAtLogin(); saveSettings(); say(r.why, { sticky: true }); refreshTray(); }
}

function openPasswords() {
  if (passwordsWin) { passwordsWin.focus(); return; }
  passwordsWin = new BrowserWindow({
    width: 320, height: 420, resizable: false, title: 'Companion Passwords', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload-passwords.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  protectFromCapture(passwordsWin);
  harden(passwordsWin);
  passwordsWin.loadFile(path.join(__dirname, 'passwords.html'));
  passwordsWin.once('ready-to-show', () => passwordsWin.show());
  passwordsWin.on('closed', () => { passwordsWin = null; });
}

// ---------- the pointer: a see-through window that takes clicks only on the patches its page reports ----------
// The page says where the character, its bubble and its shelf are. On macOS and Windows the window ignores the
// mouse except while the pointer is on one of them; the pointer is read here, so it is also known while
// something is dragged over the window. Linux cannot do that (a window that ignores the mouse hears nothing,
// and the pointer's place is not kept up to date), so there the window is cut to those patches while the
// character rests, and is whole — and ignores the mouse — while a move is on the stage.
const hot = { rects: [], stage: false, held: false, on: false };
const SHAPE_PAD = 14; // room for a shadow
function applyHot() {
  if (!characterWin || characterWin.isDestroyed() || process.platform !== 'linux') return;
  const b = characterWin.getBounds();
  if (hot.stage || !hot.rects.length) {
    characterWin.setShape(hot.stage ? [{ x: 0, y: 0, width: b.width, height: b.height }] : [{ x: 0, y: 0, width: 1, height: 1 }]);
    characterWin.setIgnoreMouseEvents(true);
    return;
  }
  characterWin.setShape(hot.rects.map((r) => {
    const x = Math.max(0, Math.floor(r.x - SHAPE_PAD)), y = Math.max(0, Math.floor(r.y - SHAPE_PAD));
    return { x, y, width: Math.max(1, Math.min(b.width, Math.ceil(r.x + r.width + SHAPE_PAD)) - x), height: Math.max(1, Math.min(b.height, Math.ceil(r.y + r.height + SHAPE_PAD)) - y) };
  }));
  characterWin.setIgnoreMouseEvents(false);
}
function watchPointer() {
  if (process.platform === 'linux') return;
  setInterval(() => {
    if (orbOnly() || !characterWin || characterWin.isDestroyed()) return;
    const p = screen.getCursorScreenPoint();
    const b = characterWin.getBounds();
    const on = hot.held || alive.inAny({ x: p.x - b.x, y: p.y - b.y }, hot.rects);
    if (on !== hot.on) {
      hot.on = on;
      characterWin.setIgnoreMouseEvents(!on, { forward: true });
      // Windows lets the taskbar (also always on top) come above it after a click there: back on top as the pointer arrives.
      if (on && process.platform === 'win32') characterWin.moveTop();
    }
  }, 50);
}

// ---------- what it says, and when it reacts ----------
function say(text, opts = {}) {
  // The helper hidden: what it would say shows a moment in the orb's chip instead.
  if (orbOnly()) { islandNote = { text: String(text || '').slice(0, 160), until: Date.now() + (opts.sticky ? 9000 : 5000) }; islandUpdate(); return; }
  characterWin?.webContents.send('say', { text, sticky: !!opts.sticky, hop: !!opts.hop, action: opts.action || '' });
}
let lastReact = 0;
function react(kind) {
  if (settings.reactions === false || Date.now() - lastReact < 4000) return; // a run of copies gets one nod, not ten
  lastReact = Date.now();
  say(kind === 'copy-picture' ? 'Got the picture' : 'Got it', { hop: true });
}
let battery = null;

// ---------- the shelf ----------
const SHELF_FILE = path.join(USER_DATA, 'shelf.json');
const shelf = new alive.Shelf((() => { try { return JSON.parse(fs.readFileSync(SHELF_FILE, 'utf8')); } catch { return []; } })());
shelf.prune(fs.existsSync);
let shelfView = [];
const dragIcon = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 48, height: 48 });
const iconCache = new Map();
async function iconFor(item) {
  if (item.kind !== 'file') return null;
  if (iconCache.has(item.path)) return iconCache.get(item.path);
  let url = null;
  try {
    if (chars.isPicture(item.path) && path.extname(item.path).toLowerCase() !== '.svg' && fs.statSync(item.path).size <= 20_000_000) {
      const img = nativeImage.createFromPath(item.path);
      if (!img.isEmpty()) url = img.resize({ height: 64 }).toDataURL();
    }
    if (!url) url = (await app.getFileIcon(item.path, { size: 'normal' })).toDataURL();
  } catch { /* a chip with a letter on it */ }
  iconCache.set(item.path, url);
  return url;
}
async function shelfChanged() {
  try { fs.mkdirSync(USER_DATA, { recursive: true }); fs.writeFileSync(SHELF_FILE, JSON.stringify(shelf)); } catch { /* best effort */ }
  const view = [];
  for (const item of shelf.items) view.push({ id: item.id, kind: item.kind, name: item.name, icon: await iconFor(item) });
  shelfView = view;
  characterWin?.webContents.send('shelf', shelfView);
  refreshTray();
}

// ---------- a timer ----------
let timer = null; // { minutes, endsAt, handle }
function startTimer(minutes) {
  cancelTimer(true);
  const endsAt = Date.now() + minutes * 60_000;
  timer = { minutes, endsAt, handle: setTimeout(() => {
    timer = null;
    characterWin?.webContents.send('timer', 0);
    characterWin?.webContents.send('summon');
    setTimeout(usePower, 900); // once it is out and standing
    say(`Time's up — ${alive.minutesLabel(minutes)}`, { sticky: true });
    refreshTray();
  }, minutes * 60_000) };
  characterWin?.webContents.send('timer', endsAt);
  say(`${alive.minutesLabel(minutes)}, starting now`, { hop: true });
  refreshTray();
}
function cancelTimer(quiet) {
  if (!timer) return;
  clearTimeout(timer.handle);
  timer = null;
  characterWin?.webContents.send('timer', 0);
  if (quiet !== true) say('Timer cancelled');
  refreshTray();
}

// ---------- what is playing (Linux, through the desktop's own media interface) ----------
const playing = { player: null, track: null, line: '' };
function gdbus(args) {
  return new Promise((resolve) => execFile('gdbus', ['call', '--session', ...args], { timeout: 3000 }, (err, out) => resolve(err ? '' : out)));
}
async function readPlaying() {
  const players = alive.mprisPlayers(await gdbus(['--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.ListNames']));
  let found = null;
  for (const player of players) {
    const track = alive.mprisTrack(await gdbus(['--dest', player, '--object-path', '/org/mpris/MediaPlayer2', '--method', 'org.freedesktop.DBus.Properties.GetAll', 'org.mpris.MediaPlayer2.Player']));
    if (track && (!found || (track.playing && !found.track.playing))) found = { player, track };
  }
  playing.player = found ? found.player : null;
  playing.track = found ? found.track : null;
  const line = found && found.track.playing ? alive.trackLine(found.track) : '';
  if (line && line !== playing.line && settings.reactions !== false) say(`♪ ${alive.label(line, 60)}`);
  playing.line = line;
  sendMood();
}
function watchPlaying() {
  if (process.platform !== 'linux') return;
  readPlaying();
  setInterval(readPlaying, 5000);
}
async function media(method) {
  if (!playing.player) return;
  await gdbus(['--dest', playing.player, '--object-path', '/org/mpris/MediaPlayer2', '--method', `org.mpris.MediaPlayer2.Player.${method}`]);
  setTimeout(readPlaying, 400);
}

/** A command said to the Companion itself (own-commands.js): done, and said aloud as an answer is. */
async function runOwnCommand(cmd) {
  let line = ownCommands.doneLine(cmd, alive.minutesLabel);
  if (cmd.kind === 'timer') { startTimer(cmd.minutes); speakReply({ type: 'said', text: line }); return; }
  if (cmd.kind === 'cancel-timer') { if (timer) cancelTimer(true); else line = 'No timer is running'; }
  if (cmd.kind === 'clear-shelf') { shelf.clear(); shelfChanged(); }
  if (cmd.kind === 'media') {
    if (process.platform === 'win32') {
      const r = await reachOS.media(cmd.action);
      if (r === 'none') line = 'Nothing is playing';
      else if (r !== 'ok') line = "The player didn't take that";
    } else if (process.platform === 'linux' && playing.player) {
      await media({ play: 'Play', pause: 'Pause', next: 'Next', previous: 'Previous' }[cmd.action] || 'PlayPause');
    } else line = 'Nothing is playing';
  }
  say(line);
  speakReply({ type: 'said', text: line });
}

// ---------- its mood: asleep when you are away, dancing while music plays, strolling otherwise ----------
const IDLE_SECONDS = Number(process.env.COMPANION_IDLE_SECONDS) || 180;
let asleep = false;
function mood() { return { asleep, dancing: !!(playing.track && playing.track.playing), wander: settings.wander !== false }; }
function sendMood() { characterWin?.webContents.send('mood', mood()); }
function watchIdle() {
  setInterval(() => {
    const now = powerMonitor.getSystemIdleTime() >= IDLE_SECONDS;
    if (now !== asleep) { asleep = now; sendMood(); }
  }, 2000);
}

// ---------- the editor's agents: FriedLiver says which chats work, wait for you or are done ----------
// Read from the feed files the editor writes (one to each of its windows). The Companion is told; it approves
// nothing — it speaks up, and a click brings the editor forward, where the answer is given.
const FEED_DIR = path.join(os.homedir(), '.friedliver', 'companion');
let agents = [];
let agentsSeen = false;
let keepingClear = false; // told the pet to keep out of the notification's corner
function runs(pid) { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } }
function readAgents() {
  let texts = [];
  try {
    texts = fs.readdirSync(FEED_DIR).filter((f) => /^feed-\d+\.json$/.test(f)).slice(0, 20).map((f) => {
      try { const p = path.join(FEED_DIR, f); return fs.statSync(p).size <= 200_000 ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; }
    });
  } catch { /* the editor has not written one: no agents to speak of */ }
  const now = alive.readFeeds(texts, runs);
  const news = alive.feedNews(agentsSeen ? agents : now.filter((c) => c.status !== 'needs-you'), now);
  agents = now;
  agentsSeen = true;
  for (const item of news) {
    if (item.kind === 'needs-you') {
      characterWin?.webContents.send('summon-quiet');
      say(`${item.text} — click to go there`, { sticky: true, hop: true, action: 'editor' });
    } else if (settings.reactions !== false || item.kind === 'error') {
      say(item.text, { hop: item.kind === 'done', action: 'editor' });
    }
    // The orb acknowledges a task that finished ("Claude finished: …") a moment once she is idle.
    if (item.kind === 'done') islandAck = { text: item.text, at: Date.now(), shown: 0 };
  }
  if (news.length) refreshTray();
  // While one waits, its card is in the editor's notification at the bottom right: the pet stays out of that corner.
  const waiting = now.some((c) => c.status === 'needs-you');
  if (waiting !== keepingClear) { keepingClear = waiting; characterWin?.webContents.send('keep-clear', waiting); }
}
function watchAgents() { readAgents(); setInterval(readAgents, 1500); }
function agentItems() {
  if (!agents.length) return [{ label: 'No chats running in FriedLiver', enabled: false }, { label: 'Open FriedLiver', click: () => openEditor() }];
  const order = { 'needs-you': 0, error: 1, working: 2, done: 3 };
  const items = [...agents].sort((a, b) => order[a.status] - order[b.status]).slice(0, 15).map((c) => ({
    label: `${alive.statusMark(c.status, c.state, c.undone)}  ·  ${c.agent}: ${alive.label(c.ask || c.title, 44)}`, click: () => openEditor(island.chatLink(c.id)),
  }));
  return [...items, { type: 'separator' }, { label: 'Open FriedLiver', click: () => openEditor() }];
}
// The editor registers this address for itself; opening it brings its window forward.
function openEditor(link = island.EDITOR_LINK) { shell.openExternal(link).catch(() => say('I could not find FriedLiver to open')); }

// ---------- Claude Code: it tells the Companion when it has finished, or needs you ----------
// Wherever Claude Code runs — a terminal, VS Code, Antigravity — it can run a command when it stops. Turned on
// from the menu, the Companion adds such a command to Claude Code's own settings (and takes it out again when
// turned off): a small script that drops what Claude Code says into a folder here. Nothing leaves the computer.
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const CLAUDE_SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const HOOK_DIR = path.join(os.homedir(), '.friedliver', 'companion');
const HOOK_EVENTS = path.join(HOOK_DIR, 'events');
const HOOK_SCRIPT = path.join(HOOK_DIR, `${claudeHooks.MARKER}.${process.platform === 'win32' ? 'ps1' : 'sh'}`);
function readClaudeSettings() {
  try { return JSON.parse(fs.readFileSync(CLAUDE_SETTINGS, 'utf8')); } catch (err) { return err.code === 'ENOENT' ? {} : null; } // null: there, but not ours to rewrite
}
function claudeCodeOn() { const s = readClaudeSettings(); return !!s && claudeHooks.hasHooks(s); }
function claudeCodeItem() {
  return { label: 'Claude Notifications', type: 'checkbox', checked: claudeCodeOn(), click: (item) => setClaudeCode(item.checked) };
}
function setClaudeCode(on) {
  const settingsNow = readClaudeSettings();
  if (!settingsNow) { say('I could not read Claude Code\'s settings, so I left them alone', { sticky: true }); refreshTray(); return; }
  try {
    if (on) {
      fs.mkdirSync(HOOK_EVENTS, { recursive: true, mode: 0o700 });
      fs.writeFileSync(HOOK_SCRIPT, claudeHooks.hookScript(HOOK_EVENTS, process.platform), { mode: 0o700 });
    }
    const next = on ? claudeHooks.addHooks(settingsNow, claudeHooks.hookCommand(HOOK_SCRIPT, process.platform)) : claudeHooks.removeHooks(settingsNow);
    fs.mkdirSync(CLAUDE_DIR, { recursive: true });
    const part = `${CLAUDE_SETTINGS}.companion.part`;
    fs.writeFileSync(part, JSON.stringify(next, null, 2) + '\n');
    fs.renameSync(part, CLAUDE_SETTINGS); // whole or not at all
    say(on ? 'Claude notifications are on. Chats already open need a restart to start telling me.' : 'Claude notifications are off');
  } catch (err) {
    console.error('claude code settings', err);
    say('I could not change Claude Code\'s settings', { sticky: true });
  }
  refreshTray();
}
// What Claude Code has said, waiting to be shown: the card on screen and those behind it.
const cards = new Map();
let nextCard = 1;
function readClaudeEvents() {
  let names;
  try { names = fs.readdirSync(HOOK_EVENTS).filter((f) => f.endsWith('.json')).sort().slice(0, 50); } catch { return; }
  for (const name of names) {
    const file = path.join(HOOK_EVENTS, name);
    let event = null;
    try {
      const stat = fs.statSync(file);
      // One from long ago (the Companion was not running) is not news any more.
      if (stat.size <= 400_000 && Date.now() - stat.mtimeMs < 120_000) event = claudeHooks.parseEvent(fs.readFileSync(file, 'utf8'));
    } catch { /* gone already */ }
    try { fs.unlinkSync(file); } catch { /* another time */ }
    if (!event) continue;
    // A chat that speaks again replaces what it said before: one card to a chat.
    for (const [id, old] of cards) if (old.session && old.session === event.session) cards.delete(id);
    const id = nextCard++;
    cards.set(id, { ...event, at: Date.now() });
    if (cards.size > 12) cards.delete(cards.keys().next().value);
    showCards(true);
  }
}
// The cards show over the character's head, built like the system's notifications. They have a small window
// of their own, kept just above the character wherever it stands: it can take the keyboard (a reply is typed
// on the card), which the character's see-through window cannot.
const CARDS_WIDTH = 392, CARDS_SHOWN = 3;
let cardsWin = null;
let cardsHeight = 140;
function placeCards() {
  if (!cardsWin || cardsWin.isDestroyed() || !characterWin) return;
  const win = characterWin.getBounds();
  const area = screen.getDisplayMatching(win).workArea;
  // Centred on the character, its foot just over the character's head; kept on the screen.
  const head = petBox ? { x: win.x + petBox.x + petBox.width / 2, y: win.y + petBox.y } : { x: area.x + area.width - CARDS_WIDTH / 2 - 8, y: area.y + area.height - 120 };
  const height = Math.max(60, Math.min(cardsHeight, head.y - area.y - 4));
  const x = Math.max(area.x + 4, Math.min(area.x + area.width - CARDS_WIDTH - 4, Math.round(head.x - CARDS_WIDTH / 2)));
  cardsWin.setBounds({ x, y: Math.round(head.y - height + 6), width: CARDS_WIDTH, height: Math.round(height) });
  cardsWin.webContents.send('tail', Math.round(head.x - x)); // where the character is under it, for the card's tail
}
function cardsView() {
  const list = [...cards.entries()].reverse(); // newest first
  return {
    cards: list.slice(0, CARDS_SHOWN).map(([id, c]) => ({ id, kind: c.kind, project: c.project, text: c.text, full: c.full, at: c.at })),
    more: Math.max(0, list.length - CARDS_SHOWN),
  };
}
function showCards(fresh) {
  characterWin?.webContents.send('holding', cards.size > 0); // it stands still while it holds them up
  if (!cards.size) { cardsWin?.hide(); return; }
  if (fresh) characterWin?.webContents.send('nudge'); // the character comes out and hops: something came
  if (cardsWin) { cardsWin.webContents.send('cards', cardsView()); placeCards(); if (!cardsWin.isVisible()) cardsWin.showInactive(); return; }
  cardsWin = new BrowserWindow({
    width: CARDS_WIDTH, height: 140, x: 0, y: 0,
    frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Companion Notifications',
    webPreferences: { preload: path.join(__dirname, 'preload-cards.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  protectFromCapture(cardsWin);
  harden(cardsWin);
  cardsWin.setAlwaysOnTop(true, 'screen-saver');
  cardsWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  cardsWin.loadFile(path.join(__dirname, 'cards.html'));
  cardsWin.once('ready-to-show', () => { placeCards(); cardsWin.showInactive(); }); // it arrives without taking the keyboard from what you are doing
  cardsWin.on('closed', () => { cardsWin = null; });
}
/**
 * A card the moment Claude Code drops a file (the folder is watched), and every second besides, in case a watch
 * misses one or the folder is made after the Companion started.
 */
let claudeWatch = null;
function watchClaudeFolder() {
  if (claudeWatch) return;
  try {
    claudeWatch = fs.watch(HOOK_EVENTS, () => { clearTimeout(watchClaudeFolder.soon); watchClaudeFolder.soon = setTimeout(readClaudeEvents, 30); });
    claudeWatch.on('error', () => { try { claudeWatch.close(); } catch { /* gone */ } claudeWatch = null; });
  } catch { claudeWatch = null; } // not made yet: tried again each second
}
function watchClaudeCode() { watchClaudeFolder(); setInterval(() => { watchClaudeFolder(); readClaudeEvents(); }, 1000); }
const fromCards = (e) => cardsWin && e.sender === cardsWin.webContents;
ipcMain.handle('cards:state', (e) => (fromCards(e) ? cardsView() : null));
ipcMain.on('cards:focus', (e) => { if (fromCards(e)) { cardsWin.focus(); cardsWin.webContents.focus(); } });
ipcMain.on('cards:size', (e, height) => {
  if (!fromCards(e) || !Number.isFinite(height)) return;
  cardsHeight = Math.ceil(height);
  placeCards();
});
// The window that shows a card's project: its folder's name in a window's title, among the apps you connected first.
async function windowOf(event) {
  const available = await reachOS.available();
  if (!available.ok) return { error: available.why };
  const win = claudeHooks.windowFor(event, await reachOS.list(), connections.all.map((c) => c.key));
  return win ? { win } : { error: `I could not find a window for ${event.project}` };
}
ipcMain.on('cards:act', async (e, id, action) => {
  if (!fromCards(e)) return;
  const event = cards.get(id);
  if (action === 'clear') cards.clear();
  else if (action === 'dismiss') cards.delete(id);
  if (action === 'show' && event && event.kind === 'notes') {
    shell.openPath(event.file).then((err) => { if (err) say(err); });
    cards.delete(id);
  } else if (action === 'show' && event) {
    const found = await windowOf(event);
    if (found.win) { reachOS.raise(found.win.id); cards.delete(id); } else say(found.error);
  }
  showCards();
});
// A reply typed on the card goes to that project's window, wherever it is: nothing to pick, nothing to open.
ipcMain.handle('cards:reply', async (e, id, text) => {
  if (!fromCards(e)) return null;
  const event = cards.get(id);
  const prompt = reach.cleanPrompt(text);
  if (!event || !prompt) return { error: 'Nothing to send.' };
  if (sending) return { error: 'Still sending the last one.' };
  const found = await windowOf(event);
  if (!found.win) return { error: found.error };
  // Replying is your word to reach into that app: it is connected now if it was not.
  if (connections.add({ key: found.win.app, name: reach.prettyName(found.win.name), pasteKeys: reach.defaultPaste(`${found.win.app} ${found.win.name}`, process.platform) })) saveConnections();
  const reached = await sendPrompt(connections.get(found.win.app), [found.win], prompt);
  if (!reached) return { error: `I could not reach ${event.project}'s window` };
  cards.delete(id);
  showCards();
  return { ok: true };
});

// ---------- prompting other apps: a prompt typed here goes into the window you pick ----------
// Only on your word: what you typed, into windows you chose, of an app you connected. The prompt is pasted
// (your clipboard is put back) and sent with the key set for that app.
const connections = new reach.Connections(settings.connections);
function saveConnections() { settings.connections = connections.toJSON(); saveSettings(); refreshTray(); }
let promptWin = null;
let promptFor = { mode: 'connect', key: '', preferred: '', quote: '' };
function openPrompt(what) {
  recent.add('prompt: opened');
  promptFor = { mode: what.mode, key: what.key || '', preferred: what.preferred || '', quote: what.quote || '' };
  if (promptWin) { promptWin.reload(); promptWin.show(); promptWin.focus(); return; }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  promptWin = new BrowserWindow({
    width: PROMPT_WIDTH, height: 200, x: Math.round(area.x + area.width / 2 - PROMPT_WIDTH / 2), y: Math.round(area.y + area.height * 0.24),
    frame: false, transparent: true, hasShadow: false, // the page draws its own rounded card and shadow
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
    title: 'Prompt an App',
    webPreferences: { preload: path.join(__dirname, 'preload-prompt.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  protectFromCapture(promptWin);
  promptWin.setMenuBarVisibility(false);
  harden(promptWin);
  promptWin.loadFile(path.join(__dirname, 'prompt.html'));
  promptWin.once('ready-to-show', () => { promptWin.show(); promptWin.focus(); });
  promptWin.on('closed', () => { promptWin = null; });
}
const PROMPT_WIDTH = 640;
const fromPrompt = (e) => promptWin && e.sender === promptWin.webContents;
// The page says how tall its card is; the window is kept just that tall.
ipcMain.on('reach:size', (e, height) => {
  if (!fromPrompt(e) || !Number.isFinite(height)) return;
  const b = promptWin.getBounds();
  promptWin.setBounds({ x: b.x, y: b.y, width: PROMPT_WIDTH, height: Math.max(120, Math.min(620, Math.ceil(height))) });
});
async function promptState() {
  const available = await reachOS.available();
  const open = available.ok ? await reachOS.list() : [];
  if (promptFor.mode === 'connect') {
    return { mode: 'connect', available, apps: reach.openApps(open).map((a) => ({ ...a, connected: !!connections.get(a.key) })) };
  }
  const windows = open.filter((w) => w.app === promptFor.key);
  return { mode: 'prompt', available, connection: connections.get(promptFor.key), windows, labels: claudeHooks.chipLabels(windows.map((w) => w.title)), preferred: promptFor.preferred, quote: promptFor.quote, submits: reach.SUBMITS, connected: connections.all.map((c) => ({ key: c.key, name: c.name })) };
}
ipcMain.handle('reach:state', (e) => (fromPrompt(e) ? promptState() : null));
ipcMain.handle('reach:connect', async (e, key) => {
  if (!fromPrompt(e)) return null;
  // Only an app that really has a window open now can be connected.
  const app = reach.openApps(await reachOS.list()).find((a) => a.key === key);
  if (app && connections.add({ key: app.key, name: app.name, pasteKeys: reach.defaultPaste(`${app.key} ${app.name}`, process.platform) })) { saveConnections(); say(`Connected to ${app.name}`, { hop: true }); promptFor = { mode: 'prompt', key: app.key, preferred: '', quote: '' }; }
  return promptState();
});
ipcMain.handle('reach:update', async (e, key, change) => {
  if (!fromPrompt(e) || !change || typeof change !== 'object') return null;
  const ok = connections.update(key, { ...(typeof change.submit === 'string' ? { submit: change.submit } : {}), ...(typeof change.focusKeys === 'string' ? { focusKeys: change.focusKeys } : {}), ...(typeof change.pasteKeys === 'string' ? { pasteKeys: change.pasteKeys } : {}) });
  if (!ok) return { refused: true };
  saveConnections();
  return promptState();
});
ipcMain.handle('reach:raise', (e, id) => (fromPrompt(e) ? reachOS.raise(String(id)) : false));
ipcMain.handle('reach:disconnect', (e, key) => { if (!fromPrompt(e)) return; connections.remove(String(key)); saveConnections(); promptWin?.close(); });
ipcMain.on('reach:close', (e) => { if (fromPrompt(e)) promptWin?.close(); });
ipcMain.handle('reach:switch', (e, what) => { if (!fromPrompt(e) || !what) return null; promptFor = { mode: what.mode === 'connect' ? 'connect' : 'prompt', key: String(what.key || ''), preferred: '', quote: '' }; return promptState(); });
let sending = false;
/**
 * Pastes `prompt` into the given windows of a connected app and sends it with that app's key. The clipboard is
 * borrowed and put back. Returns how many windows took it.
 */
async function sendPrompt(connection, targets, prompt) {
  sending = true;
  const kept = clipboard.readText();
  lastText = prompt; // borrowed for the paste: not something you copied
  clipboard.writeText(prompt);
  let reached = 0;
  try {
    for (const target of targets) {
      if (await reachOS.pasteInto(target.id, { focus: reach.parseCombo(connection.focusKeys), paste: reach.pasteCombo(connection), submit: reach.submitCombo(connection.submit) })) reached++;
    }
  } finally {
    await new Promise((r) => setTimeout(r, 500)); // the last paste has been taken
    lastText = kept;
    clipboard.writeText(kept);
    sending = false;
  }
  return reached;
}
ipcMain.handle('reach:send', async (e, key, ids, text) => {
  if (!fromPrompt(e)) return null;
  const connection = connections.get(String(key));
  const prompt = reach.cleanPrompt(text);
  if (!connection || !prompt || !Array.isArray(ids)) return { error: 'Nothing to send.' };
  if (sending) return { error: 'Still sending the last one.' };
  // The windows are looked up again: only ones that are open now, and that belong to this app, are typed into.
  const open = (await reachOS.list()).filter((w) => w.app === connection.key);
  const targets = open.filter((w) => ids.map(String).includes(w.id));
  if (!targets.length) return { error: `${connection.name} has no such window open any more.` };
  // The first window is brought forward while this one still has the keyboard (Windows asks for that), then this one goes.
  setTimeout(() => promptWin?.hide(), 150);
  const reached = await sendPrompt(connection, targets, prompt);
  promptWin?.close();
  say(reached === 0 ? `I could not reach ${connection.name}` : reached === 1 ? `Sent to ${connection.name}` : `Sent to ${reached} windows of ${connection.name}`, { hop: reached > 0 });
  return { reached };
});

// ---------- capture: a region of the screen as a picture, or the text in it ----------
let captureWin = null;
let pendingShot = null; // { image, dataURL, scale, mode }
async function capture(mode) {
  recent.add('capture: started');
  if (captureWin) return;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = display.scaleFactor || 1;
  // The character is not part of the picture.
  characterWin?.setOpacity(0);
  await new Promise((r) => setTimeout(r, 120));
  let image = null;
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) } });
    const source = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
    if (source && !source.thumbnail.isEmpty()) image = source.thumbnail;
  } catch { /* told below */ }
  characterWin?.setOpacity(1);
  if (!image) { say('I could not see the screen — allow screen recording for Companion', { sticky: true }); return; }
  pendingShot = { image, dataURL: image.toDataURL(), scale: image.getSize().width / display.bounds.width, mode };
  captureWin = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
    frame: false, resizable: false, movable: false, skipTaskbar: true, fullscreenable: false, show: false, backgroundColor: '#000',
    webPreferences: { preload: path.join(__dirname, 'preload-capture.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  protectFromCapture(captureWin);
  harden(captureWin);
  captureWin.setAlwaysOnTop(true, 'screen-saver');
  captureWin.loadFile(path.join(__dirname, 'capture.html'));
  captureWin.once('ready-to-show', () => { captureWin.show(); captureWin.focus(); });
  captureWin.on('closed', () => { captureWin = null; });
}
async function finishCapture(rect) {
  const shot = pendingShot;
  pendingShot = null;
  captureWin?.close();
  const crop = shot && alive.cropRect(rect, shot.scale, shot.image.getSize());
  if (!crop) return;
  const piece = shot.image.crop(crop);
  if (shot.mode === 'picture') {
    copyBackImage(piece.toDataURL());
    const size = piece.getSize();
    clip.images = [{ dataURL: piece.toDataURL(), size: `${size.width} × ${size.height}` }, ...clip.images].slice(0, CLIP_IMG_MAX);
    say('Picture copied', { hop: true });
    refreshTray();
    return;
  }
  say('Reading…');
  try {
    const text = await ocr.readText(piece.toPNG(), path.join(USER_DATA, 'ocr'));
    if (!text) { say('No text there that I can read'); return; }
    copyBackText(text);
    clip.texts = [text, ...clip.texts.filter((t) => t !== text)].slice(0, CLIP_TEXT_MAX);
    say(`Copied: ${alive.label(text, 48)}`, { hop: true });
    refreshTray();
  } catch (err) {
    console.error('reading text', err);
    say('I could not read that');
  }
}

// ---------- voice: talk to FriedLiver through the character ----------
// Hold the shortcut (Ctrl+Alt+Space unless changed) or click the mic on the bar and say what to do. The words are
// recognized on this PC (voice-win.js) and stream to the FriedLiver window most recently in front as they come;
// the editor starts the agent once the first clause is clear and passes the rest to the same request. "Stop"
// stops it. The audio is never kept. On Linux (voice-linux.js) whisper hears the request through Chromium's own
// microphone, and her name too (wake-linux.js): Linux has no speech recognizer of its own to listen for it.
const VOICE = voice.support();
/** Windows: its speech helper (voice-win.js) hears the wake word and hold-to-talk's release, and Ctrl+Alt+T switches. */
const WIN_VOICE = VOICE.ok && process.platform === 'win32';
/** Linux: whisper through Chromium's microphone (voice-linux.js), the wake word too (wake-linux.js). */
const LINUX_VOICE = VOICE.ok && process.platform === 'linux';
/**
 * The Companion's own ear (ear.js), in the installer on Windows: it hears with the app's own microphone, her name too, and
 * needs neither PowerShell nor Windows' recognizer nor a download. Settings › Windows' Own Recognizer goes back to those.
 */
const EAR = (WIN_VOICE && settings.windowsEar !== true) || process.env.COMPANION_EAR ? ear.find() : null;
/** Heard through Chromium's microphone: Linux, and Windows with the ear. */
const OWN_MIC = LINUX_VOICE || (VOICE.ok && !!EAR);
let earNow = null;
const theEar = () => (earNow = earNow || new ear.Ear(EAR));
/** Whether her name can wake her here: Windows and Linux (voice.wakeSupport). */
const WAKE = VOICE.ok && voice.wakeSupport();
/** The wake word is on: turned on, where there is one. On Windows exactly settings.wakeWord. */
const wakeWordOn = () => WAKE && !!settings.wakeWord;
/** The talk shortcut as the menu writes it ("Ctrl Alt Space"), or '' when it is off. */
function talkShortcutLabel() { const a = voice.voiceShortcut(settings.voiceShortcut); return a ? prettyAccel(a) : ''; }
const nextUtterance = voice.utteranceIds();
/**
 * A conversation (voice.talkWindowMs): after the name, it listens again as soon as a request is sent and after each
 * answer is said, with no name and no click, until the person is quiet that long or says "that's all".
 */
let talkUntil = 0;
/** Saying an answer until about then (the voice says when it ends; this is in case it never does). */
let speakingUntil = 0;
/**
 * After she finished speaking, her last words may still be in the room and the microphone (the sound plays on after the
 * page says it ended, and echoes): heard as her own voice until then. 600 ms is a first value, not measured.
 */
let echoUntil = 0;
const ECHO_MS = 600;
/** Whether Maya's own voice may be in the microphone now: every listener drops it (Linux report: it became a request). */
const herVoice = () => Date.now() < speakingUntil || Date.now() < echoUntil;
const talking = () => talkUntil > Date.now();
function extendTalk() { const ms = voice.talkWindowMs(settings); talkUntil = ms ? Date.now() + ms : 0; }
function setTalkSeconds(sec) {
  settings.talkSeconds = sec; settings.keepListening = sec > 0; saveSettings();
  if (!sec) talkUntil = 0;
  say(sec ? `After you talk I'll keep listening until ${sec < 60 ? sec + ' seconds' : sec / 60 + ' minute' + (sec > 60 ? 's' : '')} of quiet, or you say “that's all”: no name needed.` : "I'll wait for the name each time.", { sticky: true });
}
/** A request went, or an answer was said: listen again, without the name, while the conversation lasts. */
function listenOnInTalk(ms = 600) {
  setTimeout(() => { if (!readingChat && talking() && Date.now() > speakingUntil) spokeReply(false); }, ms);
}
/** Whether the last thing said back was a question (followUpCheck.asks): then the next words are its answer. */
let lastReplyAsked = false;
/** The last words sent to the editor as a final, and when: words that go on from them are not background talk. */
let lastSentWords = null;
/** Whether words heard in a follow-up (no name) go to the editor: followUp.js, with what the recognizer said of them. */
function followUpVerdict(text, e) {
  const v = followUpCheck.judge({ text, confidence: e.confidence, named: !!e.named, names: wakeNames(), bare: wakeBareNow(), asked: !!voiceNow.asked, continues: followUpCheck.continuesLast(lastSentWords) });
  // Said while she was still talking (bargeIn): it silenced her, and starts nothing unless it was said to her by name.
  return voiceNow.over && v.why !== 'named' ? { send: false, why: 'said over her' } : v;
}
/**
 * Words heard after an answer without the name that do not read as a request to her (followUpCheck.judge): background
 * talk. Nothing of it reached the editor (its partials were held). The conversation stays open for the rest of the
 * window it already had, not longer: dropped words never extend it, so a talking room cannot keep the microphone open;
 * when that time is up, it ends quietly as a follow-up that heard nothing does. While she is talking it does not
 * listen again here: the answer's end (spokeReply) does.
 */
function followUpDropped(why) {
  const id = voiceNow.utterance;
  const heard = String(voiceNow.words || '').trim();
  const shown = heard.length > 40 ? `${heard.slice(0, 39)}…` : heard;
  if (id) voiceLink?.send(voice.wire.cancel(id));
  recent.add(`voice: not a request, dropped (${why})`);
  voiceStopped();
  // Said over her while work runs: it waits, and she asks what to do with it.
  askWait();
  if (!talking()) { talkUntil = 0; hideVoicePanel(); return; }
  setTimeout(() => {
    if (!talking() || voiceNow.utterance || Date.now() <= speakingUntil || Date.now() - islandStoppedAt < ISLAND_QUIET_MS) { if (!voiceNow.utterance) hideVoicePanel(); return; }
    if (!voice.talkWindowMs(settings) || !wakeWordOn() || settings.wakeMuted || notesNow.id) { hideVoicePanel(); return; }
    listener?.wakeOff(true);
    wakeListening = false;
    // The panel says what was not sent and that it still listens, so a dropped follow-up is never a silent mystery.
    voiceStart('toggle', null, true, '', true).then(() => {
      if (!voiceNow.utterance || !voiceNow.followUp || voiceNow.heardAny) return;
      voiceNow.status = `Not sent: “${shown}” didn't sound like a request. Still listening…`;
      voiceUpdate();
      if (orbOnly()) say(`Not sent: “${shown}” didn't sound like a request`);
    });
  }, 300);
}
const voiceNow = { utterance: null, seq: 0, mode: 'toggle', to: null, pressedAt: 0, startedAt: 0, lastWords: 0, heardAny: false, words: '', status: '', listening: false, level: 0, sent: [], prefix: '', draft: '', typeFocus: false };
/** Whether the request runs in the editor (its started/sent until stopped, done or an error): the session shortcut stops it then. */
let voiceRunning = false;
const { testTask, stopTests, projectTask } = require('./test-tasks');
let taskEpoch = 0;
let sendingTest = false;
function stoppingTests(text) {
  return settings.codexChat && (settings.routeTests || voiceLink?.projectPinned) && (sendingTest || voiceRunning) && !chat.busy && stopTests(text);
}
function routedProject(text) {
  return (settings.mayaAssistant || (settings.codexChat && settings.projectTasks)) ? projectTask(text) : null;
}
function routedTest(text) {
  return !settings.mayaAssistant && settings.codexChat && settings.routeTests ? testTask(text) : null;
}
const { CodexChat } = require('./codex-chat');
const chatSpeech = [];
let readingChat = false;
function readNextChat() {
  if (readingChat || !chatSpeech.length) return;
  if (settings.speakReplies === false || (voiceNow.listening && (!voiceNow.followUp || voiceNow.heardAny))) {
    chatSpeech.length = 0;
    return;
  }
  readingChat = true;
  speakReply({ type: 'said', text: chatSpeech.shift() });
}

const chat = new CodexChat(reply => {
  if (reply.speech && settings.speakReplies !== false) {
    chatSpeech.push(reply.speech);
    readNextChat();
  }
  if (reply.type === 'delta') {
    voiceNow.status = reply.text;
    voiceUpdate();
    return;
  }
  if (reply.type === 'said') voiceReply({ type: 'done' });
  if (reply.type === 'error') hush();
  voiceReply(reply, reply.type === 'said');
});

function askChat(text) {
  if (!text.trim()) return false;
  if (chat.busy || sendingTest || voiceRunning) { say('Please wait for the current request or stop it first.'); return false; }
  hush();
  voiceReply({ type: 'started', agent: 'Codex', text }, true);
  return chat.ask(text);
}

function stopChat() {
  const active = chat.busy || readingChat;
  if (active) hush();
  chat.stop();
  if (active) voiceReply({ type: 'stopped' });
  return active;
}

let voiceLink = null;
let listener = null;
let voiceWatch = null;
let voiceHide = null;
let voiceFinishing = null;
let voicePanel = null;
let voicePanelHeight = 170;
let activeVoiceShortcut = null;
const VOICE_WIDTH = 392;

function registerVoiceShortcut() {
  if (activeVoiceShortcut) { globalShortcut.unregister(activeVoiceShortcut); activeVoiceShortcut = null; }
  const accel = VOICE.ok ? voice.voiceShortcut(settings.voiceShortcut) : '';
  if (!accel) return;
  try {
    // Down starts listening; the helper says when Space is let go (Electron hears only the press). Held keys repeat: ignored.
    // Linux: no helper to say when the keys are let go, so the press starts listening hands-free (the pause ends it)
    // and a later press sends it; a held key's repeats are ignored (voiceLinux.pressAction).
    const onPress = !OWN_MIC ? () => { if (!voiceNow.utterance) voiceStart('hold'); else if (voiceNow.mode === 'toggle') voiceFinish(); }
      : () => { const act = voiceLinux.pressAction(linuxPresses, Date.now(), !!voiceNow.utterance); if (act === 'start') voiceStart('toggle'); else if (act === 'finish') voiceFinish(); };
    if (globalShortcut.register(accel, onPress)) activeVoiceShortcut = accel;
    else say(`${prettyAccel(accel)} is taken by another app. Pick another under Settings › Hold to Talk.`, { sticky: true });
  } catch { /* an accelerator this Electron cannot register */ }
}
function setVoiceShortcut(accel) { settings.voiceShortcut = accel; saveSettings(); registerVoiceShortcut(); refreshTray(); if (LINUX_VOICE) wakeShown(); }
/** The Voice ⇄ Typing shortcut (switch-shortcut.js): Ctrl+Alt+T on Windows, Ctrl+Alt+Y on Linux, or the one chosen. */
let activeSwitchShortcut = null;
const switchShortcutNow = () => (VOICE.ok ? switchKeys.switchShortcut(settings.switchShortcut) : '');
function registerSwitchShortcut() {
  if (activeSwitchShortcut) { globalShortcut.unregister(activeSwitchShortcut); activeSwitchShortcut = null; }
  const accel = switchShortcutNow();
  if (!accel) return;
  try {
    if (globalShortcut.register(accel, voiceSwitch)) activeSwitchShortcut = accel;
    else say(`${prettyAccel(accel)} is taken by another app. Pick another under Settings › Switch Voice ⇄ Typing.`, { sticky: true });
  } catch { /* an accelerator this Electron cannot register */ }
}
function setSwitchShortcut(accel) { settings.switchShortcut = accel; saveSettings(); registerSwitchShortcut(); refreshTray(); }
/** The Linux talk shortcut's last press (voiceLinux.pressAction). */
const linuxPresses = { last: 0 };

function voiceState() { return { listening: voiceNow.listening, words: voice.tail(voiceNow.sofar || voiceNow.words), status: voiceNow.status, level: voiceNow.level, tail: voiceTail, offerTyping: !!voiceNow.offerTyping }; }
function voiceUpdate() { if (voicePanel && !voicePanel.isDestroyed()) voicePanel.webContents.send('voice:state', voiceState()); }

/** keepWindow: listening again after dropped words (followUpDropped): the conversation's window is not extended. */
async function voiceStart(mode, to = null, followUp = false, prefix = '', keepWindow = false) {
  if (!VOICE.ok) { say(VOICE.why, { sticky: true }); return; }
  if (voiceNow.utterance) return;
  // Linux: whisper is the only recognizer there, so it must be ready first; what is missing is said.
  if (OWN_MIC) { const why = linuxNotReady(); if (why) { whisperPrepare(); say(why, { sticky: true }); return; } }
  if (notesNow.id) { say('Taking notes: say "stop taking notes", or click the red dot', { sticky: true }); return; }
  clearTimeout(voiceHide);
  // You talk: it stops talking. Listening again after her answer, the echo of it is still dropped (spokeReply).
  const echo = followUp ? echoUntil : 0;
  hush();
  echoUntil = echo;
  if (mayaOn() && settings.speakReplies !== false) mayaHost().warm();
  else if (settings.speakReplies !== false) mayaFetch();
  voiceLinkReady();
  // No FriedLiver window listens: start it; what is said meanwhile goes once it listens.
  const direct = !!(settings.mayaAssistant || settings.codexChat);
  if (direct && (settings.mayaAssistant || settings.routeTests || settings.projectTasks)) await voiceLink.connect();
  if (!direct && !(await voiceLink.connect()) && !startEditorForVoice()) { say('Install FriedLiver first: I pass what you say to its agents.', { sticky: true }); return; }
  listener = listener || makeListener();
  const now = Date.now();
  // A follow-up's words go to the editor only once they read as a request to her (followUpCheck.judge): `accepted`.
  controlReply = null;
  Object.assign(voiceNow, { controlled: null, over: false, spoke: false, direct, utterance: nextUtterance(), seq: 0, mode, to, followUp, accepted: !followUp, asked: followUp && lastReplyAsked, front: wakeFront, pressedAt: now, startedAt: now, lastWords: now, heardAny: false, gotAudio: false, offerTyping: false, words: voice.clean(prefix), listening: true, level: 0, sent: [], prefix: voice.clean(prefix),
    status: followUp ? "Listening… say “that's all” when you're done" : settings.mayaAssistant ? 'Talking to Maya Assistant' : direct ? 'Talking to ChatGPT' : talkingTo() });
  characterWin?.webContents.send('listening', true);
  showVoicePanel();
  if (!keepWindow) extendTalk();
  recent.add('voice: listening');
  listener.start(mode === 'hold');
  clearInterval(voiceWatch);
  // Hands-free (a click on the mic): done after a pause once something was said, or a long silence; never past two minutes.
  voiceWatch = setInterval(() => {
    if (!voiceNow.utterance || voiceFinishing) return;
    // Listening, but no sound at all came from a microphone (none there): said as the shortcut says it, not "Listening…"
    // that quietly closes (a tester saw the menu's "Talk to FriedLiver" do that with no microphone).
    if (!voiceNow.gotAudio && Date.now() - voiceNow.startedAt > NO_AUDIO_MS) { voiceEvent({ kind: 'error', code: 'audio', message: voice.NO_AUDIO }); return; }
    // The person has just begun to speak: the quiet before that is not theirs. It counted, so in a conversation left open
    // for more than 12 s the request was cut off after its first word ("Hey Maya," … "open Gnumeric").
    if (!voiceNow.spoke && listener && listener.endsItself && listener.speaking) { voiceNow.spoke = true; voiceNow.lastWords = Date.now(); }
    const quiet = Date.now() - voiceNow.lastWords;
    // whisper's listener ends the request itself by the quiet in the sound (longer after words that stop mid-thought):
    // its words come only at pauses, so 2.5 s from them could end a request while the person was still talking. Here
    // only a long stretch with no pause at all ends it (a loud room); 12 s is a first value, not measured.
    const endsItself = !!(listener && listener.endsItself && listener.speaking);
    const wordsQuiet = endsItself ? 12_000 : 2500;
    // Speech heard counts as something said even before its words come: "Hey Maya." alone gives none (the name is taken
    // off), and on a slow computer whisper's words for the rest came 11-13 s after the wake (CI's Linux runner, run
    // 50904364487), past the 8 s for nothing said, so the request was sent empty. And while whisper works on the words,
    // the clock does not end it: the listener ends it once they come.
    if (endsItself && listener.busy) return;
    const heard = voiceNow.heardAny || endsItself;
    if (Date.now() - voiceNow.startedAt > 120_000 || (voiceNow.mode === 'toggle' && (heard ? quiet > wordsQuiet : quiet > (voiceNow.followUp ? Math.max(6000, talkUntil - voiceNow.startedAt) : 8000)))) voiceFinish();
  }, 250);
}
// ---------- accurate speech: whisper.cpp on this PC (whisper.js) ----------
// The model is downloaded once, on first use, from Hugging Face at a pinned commit into userData/whisper, its SHA-256
// checked before it is used; the progress shows in the character's bubble. Until then, or with whisper-cli missing or
// Settings › Accurate Speech off, Windows' own recognizer hears the request as before. On Windows the wake word is always
// Windows' own; on Linux whisper hears it too (wake-linux.js), once the model is here.
// Settings › Hearing (whisper.HEARINGS) picks how: Fast (base.en, one guess), Better (the same model, beam search) or
// Best (small.en, 190 MB). A model not here yet is downloaded and checked the same way; meanwhile the model already
// here hears, with the choice's beam search, or Windows' recognizer when there is none.
const WHISPER_DIR = path.join(USER_DATA, 'whisper');
/**
 * state: off | ready (a model is in use: model is its file, modelId its id); getting: the model on its way (an id);
 * checking: looking at the models here now; refused: a download that failed, not tried again for a while.
 */
const whisperNow = { state: 'off', bin: null, model: null, modelId: null, failed: 0, getting: null, checking: false, refused: null };
/** A failed download is tried again after this long, or at once when the Hearing choice changes. */
const WHISPER_RETRY_MS = 10 * 60_000;
function whisperWanted() { return VOICE.ok && settings.accurateSpeech !== false && !!whisper.findBinary(); }
/** The models Hearing can use, Fast's first: one of them already here hears while another is downloaded. */
const hearingModels = () => [...new Set([whisper.DEFAULT_MODEL, ...Object.values(whisper.HEARINGS).map((h) => h.model)])];
/** This model hears from the next request on: an idle listener is replaced now. */
function whisperUse(id) {
  Object.assign(whisperNow, { state: 'ready', bin: whisper.findBinary(), model: whisper.modelPath(whisper.homeOf(WHISPER_DIR, id), id), modelId: id });
  if (listener && !voiceNow.utterance) { listener.dispose(); listener = null; wakeListen(); }
  // Linux: her name waited for the model (wakeListen); it listens now.
  else if (OWN_MIC && !voiceNow.utterance) wakeListen();
  refreshTray();
}
async function whisperPrepare() {
  if (!whisperWanted() || whisperNow.checking || whisperNow.getting) return;
  const choice = whisper.hearingOptions(settings.hearing);
  const want = choice.modelId;
  if (whisperNow.state === 'ready' && whisperNow.modelId === want) return;
  if (whisperNow.refused && whisperNow.refused.id === want && Date.now() - whisperNow.refused.at < WHISPER_RETRY_MS) return;
  // Re-entry (whisperUse makes a listener, which calls this) waits on `checking` and `getting`.
  whisperNow.checking = true;
  try {
    if (await whisper.modelReady(whisper.homeOf(WHISPER_DIR, want), want)) { whisperUse(want); return; }
    whisperNow.getting = want;
    if (whisperNow.state !== 'ready') {
      for (const id of hearingModels()) if (id !== want && (await whisper.modelReady(whisper.homeOf(WHISPER_DIR, id), id))) { whisperUse(id); break; }
    }
  } catch (err) {
    console.error('whisper model', err);
    return;
  } finally {
    whisperNow.checking = false;
  }
  const title = whisper.HEARINGS[choice.hearing].title;
  const total = Math.round(whisper.MODELS[want].bytes / 1e6);
  const meanwhile = () => (whisperNow.state === 'ready' || EAR ? 'I hear you meanwhile' : WIN_VOICE ? "Windows' recognizer listens meanwhile" : "voice works once it's here");
  try {
    let shown = -1;
    say(`Getting the speech model for ${want === whisper.DEFAULT_MODEL ? 'accurate voice' : `${title} hearing`} (${total} MB, once); ${meanwhile()}.`, { sticky: true });
    refreshTray();
    await whisper.download(WHISPER_DIR, {
      id: want,
      fetchImpl: (url, o) => net.fetch(url, o),
      onProgress: ({ got, total: all }) => { const pct = Math.floor((got / all) * 10) * 10; if (pct !== shown && pct < 100) { shown = pct; say(`Getting the speech model: ${pct}% of ${total} MB`, { sticky: true }); } },
    });
    if (!(await whisper.modelReady(whisper.homeOf(WHISPER_DIR, want), want))) throw new Error('the model did not match its checksum');
    whisperNow.getting = null;
    whisperNow.refused = null;
    say(want === whisper.DEFAULT_MODEL ? 'Accurate voice is ready: heard on this PC by whisper.cpp; the audio is never kept.' : `${title} hearing is ready: heard on this PC by whisper.cpp; the audio is never kept.`, { sticky: true });
    // The choice may have changed while it came.
    if (whisper.hearingOptions(settings.hearing).modelId === want) whisperUse(want);
    else { refreshTray(); whisperPrepare(); }
  } catch (err) {
    whisperNow.getting = null;
    whisperNow.refused = { id: want, at: Date.now() };
    console.error('whisper model', err);
    say(`Couldn't get the speech model: ${voice.modelError(err && err.message)}; ${whisperNow.state === 'ready' || EAR ? 'I keep hearing you without it' : WIN_VOICE ? "Windows' recognizer listens instead" : 'voice waits for it; try again later'}.`, { sticky: true });
    refreshTray();
  }
}
/**
 * What was said lately (whisper.remember): the requests as the editor took them and Maya's spoken answers, in memory
 * only, for whisper's prompt (whisper.conversation keeps the last few minutes).
 */
let saidLately = [];
/** The listener for the next request: whisper when it is ready (and has not failed twice), else Windows' recognizer. */
function makeListener() {
  whisperPrepare();
  // Linux: whisper, through Chromium's microphone (voice-linux.js) instead of Windows' helper, which also listens for
  // her name with whisper (linuxWake); voiceStart and wakeListen have checked that whisper is ready (linuxNotReady).
  if (OWN_MIC) {
    return new voiceWin.WhisperListener(voiceEvent, {
      bin: whisperNow.bin, model: whisperNow.model, names: () => wakeNames(), apps: () => (EAR ? voiceWin.hintApps() : []),
      ...(EAR ? { transcribeImpl: hearRequest, live: (pcm) => theEar().hear(pcm, wakeNames().map((n) => `Hey ${n}`)) } : {}),
      recent: () => whisper.conversation(saidLately),
      hearing: () => whisper.hearingOptions(settings.hearing),
      onFailure: (err) => { whisperNow.failed++; console.error('whisper', err); if (whisperNow.failed >= 2) { listener?.dispose(); listener = null; say(`Voice is off: ${linuxNotReady()}`, { sticky: true }); wakeShown(); } },
      helper: (onEvent) => new voiceLinux.LinuxMic(onEvent, { open: linuxMic().open, wake: linuxWake(), onSilent: WIN_VOICE ? micSilent : null }),
      muted: herVoice,
      pauseMs: listenerPause,
      stays: () => talking() && wakeWordOn() && !settings.wakeMuted,
    });
  }
  if (whisperNow.state === 'ready' && whisperNow.failed < 2 && settings.accurateSpeech !== false) {
    return new voiceWin.WhisperListener(voiceEvent, {
      bin: whisperNow.bin, model: whisperNow.model, names: () => wakeNames(),
      apps: () => (voiceWin.hintApps().length ? voiceWin.hintApps() : voiceWin.knownApps()),
      recent: () => whisper.conversation(saidLately),
      hearing: () => whisper.hearingOptions(settings.hearing),
      onFailure: (err) => { whisperNow.failed++; console.error('whisper', err); if (whisperNow.failed >= 2) { listener?.dispose(); listener = null; say("Accurate speech stopped: the speech engine failed twice. Windows' recognizer listens instead; Settings › Hearing tries it again.", { sticky: true }); } },
      muted: herVoice,
      pauseMs: listenerPause,
      stays: () => talking() && wakeWordOn() && !settings.wakeMuted,
    });
  }
  return new voiceWin.WinListener(voiceEvent);
}
/** The microphone is open for a request and gives nothing at all (muted, or another one is Windows' default): said, with its settings. */
function micSilent() { if (voiceNow.utterance) say(voice.SILENT_MIC.text, { sticky: true, action: voice.SILENT_MIC.action }); }
/** With the ear: a plain "open YouTube" is known in some 50 ms; the rest goes to whisper once its model is here (ear.js). */
const hearRequest = (pcm, options) => ear.request(theEar(), pcm, {
  apps: [...voiceWin.hintApps(), ...voiceWin.knownApps()], names: wakeNames(),
  whisper: whisperNow.state === 'ready' && whisperNow.failed < 2 && settings.accurateSpeech !== false ? (sound) => whisper.transcribe(sound, options) : null,
  onFailure: (err) => { whisperNow.failed++; console.error('whisper', err); },
});
/** '' when a request can be heard now, else what to say (voiceLinux.notReady). With the ear it always can. */
function linuxNotReady() {
  if (EAR) return '';
  return voiceLinux.notReady({ bin: !!whisper.findBinary(), accurate: settings.accurateSpeech !== false, state: whisperNow.state, getting: whisperNow.getting, failed: whisperNow.failed });
}
/**
 * Linux: what hears her name (wake-linux.js WakeSpotter): each stretch of speech, alone, by whisper with the model in
 * use, its words' probabilities for the Sensitivity. Never while she speaks; right after a Stop it does (a new request). whisper
 * failing counts as for a request (twice: voice says so, and the wake word waits: wakeListen).
 */
function linuxWake() {
  return {
    names: () => wakeNames(),
    bare: () => wakeBareNow(),
    transcribe: (pcm, promptText) => {
      const at = Date.now();
      const heard = EAR ? ear.name(theEar(), pcm, promptText ? wakeNames() : []) : whisper.transcribe(pcm, { bin: whisperNow.bin, model: whisperNow.model, promptText, full: true, threads: whisper.threadsNow(4), timeoutMs: 15_000 });
      // With COMPANION_DEBUG: each stretch whisper heard while listening for her name (the Linux Hey Maya check prints it).
      if (process.env.COMPANION_DEBUG) heard.then((r) => console.log(`wake word: ${pcm.length} B heard as "${(r && r.text) || ''}" (${((r && r.words) || []).slice(0, 3).map((w) => `${w.word} ${Number(w.p).toFixed(2)}`).join(', ')}) in ${Date.now() - at} ms`), () => {});
      return heard;
    },
    // Not the orb's quiet after a stop: that keeps her from listening again by herself; her name said is a new request.
    allowed: () => !herVoice() && !voiceNow.utterance && !notesNow.id,
    onFailure: (err) => {
      whisperNow.failed++;
      console.error('whisper (wake word)', err);
      if (whisperNow.failed >= 2) { wakeListen(); say(linuxNotReady(), { sticky: true }); }
    },
  };
}
/** Linux: the microphone through Chromium (voiceLinux.chromiumMic), made on first use and kept. */
let linuxMicNow = null;
function linuxMic() {
  if (!linuxMicNow) linuxMicNow = voiceLinux.chromiumMic(require('electron'), __dirname);
  return linuxMicNow;
}
// ---------- "stop" and "wait" without her name (ears.js) ----------
// While she speaks or a task voice started runs, a microphone of its own with the browser's echo cancelling (Windows
// too: the helper's has none) hears only a few words: they stop, hold, or let go of what was held. Nothing heard here
// ever becomes a request or an answer. Shown on the orb and in the tray while it is open; muted, it is not.
const her = new ears.HerVoice({ listen: (samples, rate, done) => spotter().hear(samples, rate, done) });
/** Kept from one answer to the next: whether her own sound comes back to the microphone at all. */
const echoGuard = new ears.EchoGuard(her, { none: settings.noEcho === true, onChange: (none) => { settings.noEcho = none; saveSettings(); } });
const timing = new Timing({ print: process.env.COMPANION_DEBUG ? (l) => console.log(l) : null });
let earsMic = null;
let earsNow = null;
/** The open microphone ({ close }), 'opening', or null. */
let earsOpen = null;
let earsRefusedAt = 0;
let earsFailed = 0;
/** Told to wait, from the moment that is sent: the editor begins no step until "go on", a stop or a new request. */
let held = false;
let editorHolds = false;
/** Held since then because a voice came, or a word that may be "stop" or "wait", before it is known what was said. */
let probing = 0;
/** What the person did not ask for aloud (that hold, and its end) is not told aloud either. */
let quietGo = false;
/** What she says instead of "Waiting." when the editor answers the next "wait". */
let waitSays = '';
/** A "stop" went to FriedLiver though nothing was known to run: its "stopped" is not told, unless something did. */
let quietStop = false;
/** "Go on" with no name counts this long after the "wait": later, it may be a television that says "Continue". */
const GO_MS = 30_000;
let waitedAt = 0;
/** The last request left at this time and the editor has not answered it yet: a stop must reach it too. */
let sentAt = 0;
let runningAt = 0;
let stopTelling = null;
const SENT_WAIT_MS = 15_000;
/**
 * How soon the open conversation's listener looks at the words. While a task runs the ears look at the same sound first,
 * for "stop": two recognizers at once made each take twice as long (measured on 4 cores), so this one waits for them.
 */
function listenerPause() { return voiceNow.followUp && earsOpen && taskRuns() ? 700 : 300; }
/** Something voice started runs, waits, or is on its way: what "stop" is for. */
function taskRuns() {
  if (voiceLink?.starting && (voiceLink.held || []).length) return true;
  if (!voiceLink?.open) return false;
  const now = Date.now();
  return held || now - sentAt < SENT_WAIT_MS || (voiceRunning && (island.stillWorking(runningAt, now) || island.tasksNow(agents).working > 0));
}
const earsBusy = () => herVoice() || taskRuns();
function earsWanted() {
  return VOICE.ok && settings.stopByVoice !== false && !settings.wakeMuted && !notesNow.id && ((whisperNow.state === 'ready' && whisperNow.failed < 2 && earsFailed < 3) || spotter()?.ready)
    && Date.now() - earsRefusedAt > 30_000 && (Date.now() < speakingUntil || taskRuns());
}
/** The small recognizer for "stop" and "wait" (keywords.js): kept once started, so it is there at the first word. */
let spotterNow = null;
function spotter() {
  if (!spotterNow) {
    const { utilityProcess } = require('electron');
    spotterNow = new Keywords({ fork: () => utilityProcess.fork(path.join(__dirname, 'keywords-worker.js'), [], { serviceName: 'Companion: hears “stop”', stdio: 'ignore' }), onFailure: (err) => console.error('stop words', err.message) });
  }
  spotterNow.start();
  return spotterNow;
}
/** Closed while she was paused for a voice: she does not stay paused. */
function earsOff() {
  earsNow?.stop();
  if (probing && !hushedAt) askWait();
  if (hushedAt) { her.goOn(); herSoundHeld(false); }
}
function earsUpdate() {
  // Whatever became of what was being heard: a hold the person did not ask for is not kept without a word.
  if (probing && Date.now() - probing > 6000 && !hushedAt && !voiceNow.utterance) askWait();
  if (!earsWanted()) {
    if (!earsOpen) return;
    earsOff();
    if (earsOpen !== 'opening') earsOpen.close();
    earsOpen = null;
    islandUpdate();
    wakeShown();
    return;
  }
  if (earsOpen) return;
  if (!earsMic) earsMic = voiceLinux.chromiumMic(require('electron'), __dirname, { partition: 'companion-ears-mic', echo: true });
  if (!earsNow) {
    earsNow = new ears.ControlEars({
      her,
      // While the person talks to her in a request of their own, that listener hears "stop" too (voiceEvent); in the
      // open conversation while a task runs, these are sooner.
      allowed: () => !voiceNow.utterance || Date.now() < speakingUntil || (!!voiceNow.followUp && taskRuns()),
      spot: spotter(),
      onPause: probe,
      onResume: probed,
      onUnsure: askWait,
      transcribe: (pcm, { plain = false } = {}) => whisperNow.state !== 'ready' ? Promise.resolve({ text: '' }) : whisper.transcribe(pcm, { bin: whisperNow.bin, model: whisperNow.model, promptText: plain ? '' : ears.PROMPT, threads: whisper.threadsNow(4), timeoutMs: 4000 }).then((r) => { earsFailed = 0; if (process.env.COMPANION_DEBUG) console.log(`ears: ${r.ms} ms for ${Math.round(pcm.length / 32)} ms "${r.text}"`); return r; }),
      onControl: (e) => { if (process.env.COMPANION_DEBUG) console.log(`ears: ${e.means} by ${e.by} ${e.at - e.wordEndAt} ms "${e.heard}"`); controlSaid(e.means, e.wordEndAt, true, e.heard); },
      // She falls silent and no further step begins, before anybody knows what is being said.
      onHush: () => { herSoundHeld(true); probe(); },
      onGoOn: () => { herSoundHeld(false); probed(); },
      onWords: ({ text, sound }) => bargeIn(text, sound),
      onDropped: (why, text) => { if (process.env.COMPANION_DEBUG) console.log(`ears: ${why}${text ? ` "${text}"` : ''}`); },
      onFailure: (err) => { earsFailed++; console.error('whisper (stop)', err); if (earsFailed >= 3) say('I can’t hear “stop” while I talk or work now: click me to stop.', { sticky: true }); },
    });
  }
  const opening = (earsOpen = 'opening');
  let resampler = null;
  let rawResampler = null;
  let src = null;
  const lost = (message) => {
    console.error('ears microphone', message);
    if (src && earsOpen !== src) return;
    earsRefusedAt = Date.now();
    earsOff();
    earsOpen = null;
    islandUpdate();
    wakeShown();
  };
  earsMic.open({
    onAudio: (floats, rate, raw) => {
      if (!resampler || resampler.from !== rate) [resampler, rawResampler] = [new voiceLinux.Resampler(rate), new voiceLinux.Resampler(rate)];
      const clean = resampler.push(floats);
      earsNow.push(echoGuard.pick(clean, raw && rawResampler.push(raw)));
    },
    onError: lost,
  }).then((s) => {
    src = s;
    // Not wanted any more by the time it opened.
    if (earsOpen !== opening || !earsWanted()) { s.close(); if (earsOpen === opening) earsOpen = null; return; }
    earsOpen = s;
    earsNow.start();
    islandUpdate();
    wakeShown();
  }, (err) => { if (earsOpen === opening) lost(err.message); });
}
/** Somebody may be saying "stop" or "wait": FriedLiver begins no further step until that is known. Nothing is said of it. */
function probe() {
  if (held || !editorHolds || !taskRuns()) return;
  probing = Date.now();
  held = true;
  voiceLink.holdAll(true);
  islandUpdate();
}
/** It was nothing of the kind: the work goes on. */
function probed() {
  if (!probing) return;
  probing = 0;
  held = false;
  quietGo = true;
  voiceLink?.goAll(true);
  islandUpdate();
}
/** Nobody can tell what was said: the work stays held, and the person is asked. */
function askWait() {
  if (probing) waitAsked('I heard you and I’m waiting. Say “go on”, or “stop”.');
}
/** The work is held for the person from here on: only they end it, and nothing heard since turns it into a noise's hold. */
function waitAsked(says = '') {
  probing = 0;
  quietGo = false;
  waitSays = says;
  waitedAt = Date.now();
  held = voiceLink.holdAll();
  islandUpdate();
  if (held) return;
  const text = 'I can’t reach FriedLiver to let it wait: say “stop”, or look at its window.';
  say(text);
  speakReply({ type: 'said', text });
}
/** Somebody speaks over her: her sound pauses at once; it goes on when that was nothing (ears.js). */
let hushedAt = 0;
let waitingReply = null;
function herSoundHeld(on) {
  if (on) { hushedAt = Date.now(); speakingUntil = Math.max(speakingUntil, Date.now() + 10_000); }
  else if (hushedAt) { speakingUntil += Date.now() - hushedAt; hushedAt = 0; }
  timing.hushed(on);
  characterWin?.webContents.send('maya-hold', on);
  if (on || !waitingReply) return;
  const r = waitingReply;
  waitingReply = null;
  speakReply(r);
}
/**
 * Words over her that are no "stop" or "wait": she stays silent. Where a conversation goes on without her name (Keep
 * Listening), it is heard to its end, from its first word, and goes on only when it was said to her by name ("Maya, the
 * other file"); other words are shown as not sent, and she listens for the next as after any answer. Hearing alone
 * starts nothing here: it may be a television.
 */
async function bargeIn(text, sound) {
  recent.add('voice: spoken over');
  if (process.env.COMPANION_DEBUG) console.log(`ears: spoken over "${text}"`);
  hush();
  // The listening after her last answer had just begun, and took this for the end of her voice: it begins anew, with these words.
  if (voiceNow.utterance && voiceNow.followUp && !voiceNow.heardAny) { listener?.cancel(); voiceLink?.send(voice.wire.cancel(voiceNow.utterance)); voiceStopped(); }
  if (!voice.talkWindowMs(settings) || !wakeWordOn() || settings.wakeMuted || voiceNow.utterance || notesNow.id) { askWait(); return; }
  listener?.wakeOff(true);
  wakeListening = false;
  await voiceStart('toggle', null, true);
  if (voiceNow.utterance && voiceNow.followUp) { voiceNow.over = true; listener?.before?.(sound); }
  sound.fill(0);
}
/** The request being heard was only one of these words: it ends, and what the editor said of it meanwhile is said. */
function controlEnds() {
  listener?.cancel();
  voiceLink?.send(voice.wire.cancel(voiceNow.utterance));
  voiceStopped();
  hideVoicePanel();
  const r = controlReply;
  controlReply = null;
  if (r) speakReply(r);
}
let controlReply = null;
/** "Stop", "wait" or "go on" was said while she spoke or a task ran. It only ever ends, holds or lets go. */
function controlSaid(means, wordEndAt = Date.now(), byEars = false, heard = voiceNow.words) {
  const speaking = Date.now() < speakingUntil;
  const running = taskRuns();
  if (means === 'go' ? !held : !speaking && !running && !herVoice()) return;
  if (means === 'go' && byEars && Date.now() - waitedAt > GO_MS && !/\b(?:ma+y+a|mya|maia|my a)\b/i.test(String(heard))) { say('Still waiting: say “Maya, go on”, or “stop”.'); return; }
  recent.add(`voice: ${means}`);
  timing.stopping(means, wordEndAt, speaking);
  hush();
  // Taken from an open conversation: that listener goes on, since more may come ("Stop. Open Notes instead"); the same
  // words alone in the end are not taken twice (voiceEvent, controlEnds).
  if (voiceNow.utterance && byEars && !speaking) voiceNow.controlled = means;
  else if (voiceNow.utterance) controlEnds();
  probing = 0;
  if (means === 'go') {
    held = quietGo = false;
    if (!voiceLink?.goAll()) voiceReply({ type: 'held', on: false, lost: true });
    return;
  }
  if (!running) {
    // Nothing is known to run: she is only silent. FriedLiver hears the "stop" all the same, in case that is wrong, and
    // it is told only when something did run (voiceReply).
    if (means === 'stop' && voiceLink?.open) { quietStop = true; voiceLink.stopAll(); }
    listenOnInTalk();
    return;
  }
  if (means === 'wait') {
    // Said again: what was asked since the last one waits too.
    if (editorHolds) waitAsked();
    else say('This FriedLiver can’t wait in the middle: say “stop” to stop it.');
    return;
  }
  held = quietGo = quietStop = false;
  waitSays = '';
  sentAt = 0;
  lastSentWords = null;
  workingSince = 0;
  islandAck = null;
  voiceLink?.stopAll();
  islandUpdate();
}
/** What the editor's reply changes for the ears, before it is said. */
function earsReply(r) {
  if (['started', 'sent', 'said', 'error', 'stopped'].includes(r.type)) { sentAt = 0; timing.mark('taken'); }
  if (r.type === 'ready') { editorHolds = !!r.holds; if (r.held) { held = true; waitedAt = Date.now(); } }
  if (r.type === 'held') { held = r.on; timing.stopped('stopped'); }
  if (r.type === 'acted') timing.mark('action');
  if (r.type === 'said' && !stopTelling) timing.mark('result');
  if (['stopped', 'done', 'error'].includes(r.type) && !r.working) { held = false; probing = 0; }
  clearTimeout(stopTelling);
  stopTelling = null;
  if (r.type === 'stopped') {
    timing.stopped('stopped');
    // What was already done is coming; if it does not, she still says that it stopped.
    if (r.telling) stopTelling = setTimeout(() => { stopTelling = null; speakReply({ type: 'stopped' }); }, 2500);
  }
}

/** Linux notes (notes-linux.js): a microphone of their own (its own partition) and the PC's sound, heard by whisper. */
let linuxNotesMic = null;
function linuxNotesListener() {
  if (!linuxNotesMic) linuxNotesMic = voiceLinux.chromiumMic(require('electron'), __dirname, { partition: 'companion-notes-mic' });
  return new notesLinux.LinuxNotesListener(notesEvent, {
    openMic: linuxNotesMic.open,
    transcribe: (pcm) => whisper.transcribe(pcm, { bin: whisperNow.bin, model: whisperNow.model, threads: wakeLinux.threads(), timeoutMs: 60_000 }),
  });
}
function setAccurateSpeech(on) {
  settings.accurateSpeech = !!on;
  saveSettings();
  if (!voiceNow.utterance && listener) { listener.dispose(); listener = null; wakeListen(); }
  if (on) whisperPrepare();
  refreshTray();
}
/** What each Hearing choice is, as said when it is picked. */
const HEARING_SAY = {
  fast: 'One guess with the quick model.',
  better: 'Five guesses at once with the same model: more work, so slower.',
  best: 'The larger model, five guesses at once: the slowest.',
};
/** Settings › Hearing: saved, used from the next request; a model not here yet is downloaded (whisperPrepare). */
function setHearing(value) {
  const id = whisper.hearing(value);
  settings.hearing = id;
  saveSettings();
  if (whisperNow.refused && whisperNow.refused.id === whisper.HEARINGS[id].model) whisperNow.refused = null;
  // whisper-cli failing twice put requests back on Windows' recognizer for this run: another choice gets its own chance.
  const wasOff = whisperNow.failed >= 2;
  whisperNow.failed = 0;
  if (wasOff && !voiceNow.utterance && listener) { listener.dispose(); listener = null; wakeListen(); }
  say(`Hearing: ${whisper.HEARINGS[id].title}. ${HEARING_SAY[id]}`, { sticky: true });
  // The beam search follows at once (the listener asks for it each time); a model not here yet, once it is (whisperUse).
  whisperPrepare();
  refreshTray();
}
/** How long listening may go without any sound from a microphone before it says there is none (ms). */
const NO_AUDIO_MS = 4000;
function voiceToggle() { if (voiceNow.utterance) voiceFinish(); else voiceStart('toggle'); }

// The wake word: "Hey Maya" (Settings › Wake Word, off until turned on). Its own small recognizer (voice-win.js) on
// Windows, whisper on each stretch of speech on Linux (wake-linux.js), listens while it is on and the microphone is
// free; once it hears the phrase, the request is heard as for hold-to-talk, and afterwards it listens again. The tray
// says it listens; Windows shows its microphone-in-use icon too.
/**
 * The name it answers to: Maya, always. Not the helper's look, and not a name of the person's own: a wakeName kept by
 * an older version is left in the settings and not read.
 */
function wakeNameNow() { return wake.MAYA; }
/**
 * Fewer False Wakes: off unless chosen, as her name alone wakes her: on CI's runner "Jarvis, open Notepad" did not wake
 * it with both (dictation did not give the name first), where it did with the wake grammar alone.
 */
function wakeStrictNow() {
  if (typeof settings.wakeStrict === 'boolean') return settings.wakeStrict;
  return false;
}

/**
 * Her name alone wakes her, always ("Maya, open Notepad", "Maya, Maya"), as well as "Hey Maya": only as the first
 * thing said ("I told Maya" does not), and at the stricter confidence of wakeControls.barePasses. The Name Alone
 * switch of before is gone; a wakeBare kept by an older version is not read.
 */
function wakeBareNow() { return wake.bareAllowed(wakeNameNow()); }
/** What the screen says to say: "Hey Maya" (her name alone works too). */
function wakeSaid() { return wake.wakePhrase(wakeNameNow()); }
/** How she is woken changed (Fewer False Wakes): the wake grammar and the listening line follow at once. */
function wakeRename() {
  listener?.wakeOff();
  wakeListen();
  refreshTray();
  if (!wakeWordOn()) return;
  say(wake.listeningLine(wakeNameNow()), { sticky: true });
}
function wakeListen() {
  if (!VOICE.ok || !wakeWordOn() || settings.wakeMuted || voiceNow.utterance || notesNow.id) { listener?.wakeOff(); wakeListening = false; wakeShown(); return; }
  // Linux: whisper hears her name, so it waits for the model (whisperUse calls this again once it is here).
  if (OWN_MIC && linuxNotReady()) { listener?.wakeOff(); wakeListening = false; whisperPrepare(); wakeShown(); return; }
  if (WIN_VOICE) voiceWin.setWakeName(wakeNames(), wakeBareNow(), wakeStrictNow());
  listener = listener || makeListener();
  listener.wakeOn();
  wakeListening = true;
  wakeShown();
}
/** Every name that wakes it: its own, and the named agents of the FriedLiver window voice goes to ("Hey Pilot"). */
function wakeNames() {
  let agents = [];
  try { agents = (voiceLinkCurrent() || {}).agents || []; } catch { /* no window: its own name only */ }
  return [wakeNameNow(), ...agents];
}
let wakeListening = false;
/** The tray says whether the wake word listens, always (wake-controls.js). */
function wakeShown() {
  const state = wakeControls.indicator({ on: wakeWordOn(), muted: !!settings.wakeMuted, listening: wakeListening });
  // Linux: says how her name is heard, why it waits, and how to talk while it is off.
  // The microphone open for "stop" is said here too: the orb may be turned off.
  if (earsOpen) { tray?.setToolTip('Companion · Microphone on, only for “stop” and “wait”, heard on this PC, nothing kept'); return; }
  tray?.setToolTip(LINUX_VOICE ? voiceLinux.trayWords(state, wakeSaid(), talkShortcutLabel(), wakeWordOn() ? linuxNotReady() : '') : wakeControls.trayWords(state, wakeSaid()));
}
/**
 * The one control of the microphone: Ctrl+Alt+M from any app, the button on the orb, or the menu. Muted, every
 * microphone of hers is closed at once: the one for her name, for a request being heard (dropped, nothing of it is
 * sent), for "stop" and "wait", and for notes, which end. Only holding the talk key, or clicking to talk, opens one again.
 */
function toggleWakeMute() {
  settings.wakeMuted = !settings.wakeMuted;
  const began = Date.now();
  if (settings.wakeMuted) {
    if (voiceNow.utterance) voiceClose();
    if (notesNow.id) notesStop();
  }
  listener?.wakeOff();
  earsUpdate();
  wakeListen();
  islandUpdate();
  if (process.env.COMPANION_DEBUG) console.log(`microphone: ${settings.wakeMuted ? 'muted' : 'on again'} in ${Date.now() - began} ms`);
  saveSettings();
  say(settings.wakeMuted ? 'Microphone muted. Ctrl+Alt+M, or the microphone on the orb, to hear again.' : wakeWordOn() ? wake.listeningLine(wakeNameNow()) : 'Microphone on again.', { sticky: true });
  refreshTray();
}
app.whenReady().then(() => { try { globalShortcut.register(wakeControls.MUTE_SHORTCUT, toggleWakeMute); } catch { /* taken: the menu item still mutes */ } });
function setWake(on) {
  if (on && !WAKE) { say(VOICE.why, { sticky: true }); return; }
  settings.wakeWord = !!on;
  saveSettings();
  listener?.wakeOff();
  wakeListen();
  refreshTray();
  say(on ? `${wake.listeningLine(wakeNameNow())}. Say it, then what you want; heard on this PC only.${LINUX_VOICE ? ` ${voiceLinux.WAKE_PRIVACY}` : ''}` : 'The wake word is off.', { sticky: true });
}
// ---------- the first launch: the wake word ("Hey Maya"), the microphone ----------
// Shown on launch until finished once (settings.setupDone); Settings › Set Up Companion… opens it again. Then FriedLiver's
// own setup (friedliver://…/setup) picks the agent and app control and tries it. The wake word on or off and the
// helper's look are shared with FriedLiver through ~/.friedliver/companion/setup.json (setup.js): the newer choice wins,
// from either side.
let setupWin = null;
let setupA11y = false;
function openSetup() {
  if (setupWin) { setupWin.show(); setupWin.focus(); return; }
  // Its controls readable by UI Automation while it shows (screen readers Chromium does not detect, FriedLiver's own
  // app control, a person's automation); turned back off when it closes, unless something else had turned it on.
  if (process.platform === 'win32' && !app.isAccessibilitySupportEnabled()) { app.setAccessibilitySupportEnabled(true); setupA11y = true; }
  const area = screen.getPrimaryDisplay().workArea;
  setupWin = new BrowserWindow({
    // As tall as the screen allows (it scrolls on a small one), never past the work area.
    width: 620, height: Math.min(680, area.height - 40), x: Math.round(area.x + area.width / 2 - 310), y: Math.round(area.y + Math.max(20, (area.height - Math.min(680, area.height - 40)) / 2)),
    resizable: false, minimizable: true, maximizable: false, fullscreenable: false, show: false, title: 'Set Up Companion',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload-setup.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  setupWin.setMenuBarVisibility(false);
  harden(setupWin);
  setupWin.loadFile(path.join(__dirname, 'setup.html'));
  setupWin.once('ready-to-show', () => { setupWin.show(); setupWin.focus(); });
  setupWin.on('closed', () => {
    setupWin = null;
    if (setupA11y) { app.setAccessibilitySupportEnabled(false); setupA11y = false; }
  });
}
/** Windows' microphone switches, read with reg.exe (nothing changed); 'none' where there is nothing to read. */
function micNow() {
  if (process.platform !== 'win32') return Promise.resolve('none');
  const one = (key) => new Promise((resolve) => execFile('reg.exe', ['query', key, '/v', 'Value'], { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? null : setup.regValue(out))));
  return Promise.all(setup.MIC_KEYS.map(one)).then((vals) => setup.micState(vals));
}
/** Not chosen yet: on Windows the setup's wake word row starts ticked, and Done turns it on (setup:done). */
const wakeUnchosen = () => WAKE && settings.wakeWord === undefined;
/** Not chosen yet, where it starts on: Windows. On Linux, for now, the row starts unticked and Done leaves it off. */
const wakeStartsTicked = () => wakeUnchosen() && voiceLinux.wakeStartsOn(process.platform);
/** The editor's setup writes the wake word on with any look: on Linux, for now, that "on" is not taken (setup.adopt). */
const WAKE_OPT_IN = !voiceLinux.wakeStartsOn(process.platform);
async function setupView() {
  return {
    platform: process.platform,
    phrase: wakeSaid(),
    wakeWord: wakeWordOn() || wakeStartsTicked(),
    // What the setup's wake word row says when it cannot be turned on (it is greyed then).
    voice: VOICE.ok ? (WAKE ? '' : 'Her name cannot wake her here.') : VOICE.why,
    // Linux: that "Hey Maya" works best there for now, and how her name is heard there, under the row (setup.html).
    note: LINUX_VOICE ? `${voiceLinux.WAKE_OPT_IN_NOTE}. ${voiceLinux.WAKE_PRIVACY}` : EAR ? voiceLinux.WAKE_PRIVACY.replace('On Linux, while', 'While') : '',
    mic: await micNow(),
    done: !!settings.setupDone,
  };
}
/** The Companion's own choice (the wake word, the helper's look), written for FriedLiver's setup to show (and remembered as already adopted). */
function shareChoice() {
  const id = setup.builtInId(settings.character || (stageData().chosen || {}).file);
  if (!id) return;
  const at = Date.now();
  if (setup.writeShared({ character: id, wake: !!settings.wakeWord, at })) { settings.sharedSetupAt = at; saveSettings(); }
}
/** At start, before the helper can show: the shared choice, taken without a word. */
function adoptSharedQuietly() {
  const patch = setup.adopt(settings, setup.readShared(), { optIn: WAKE_OPT_IN });
  if (!patch) return;
  Object.assign(settings, patch);
  saveSettings();
}
/** FriedLiver's setup changed the wake word (or the helper's look): take it, and say what she listens for now. */
function adoptShared() {
  const patch = setup.adopt(settings, setup.readShared(), { optIn: WAKE_OPT_IN });
  if (!patch) return;
  const wasOn = wakeWordOn();
  Object.assign(settings, patch);
  saveSettings();
  characterWin?.webContents.send('character', stageData().chosen);
  listener?.wakeOff();
  wakeListen();
  refreshTray();
  if (wakeWordOn() && VOICE.ok) say(`${wake.listeningLine(wakeNameNow())}. Say it, then what you want; heard on this PC only.`, { sticky: true });
  else if (wasOn) say('The wake word is off.', { sticky: true });
  setupWin?.webContents.send('setup:changed');
}
const fromSetup = (e) => setupWin && e.sender === setupWin.webContents;
ipcMain.handle('setup:view', (e) => (fromSetup(e) ? setupView() : null));
ipcMain.on('setup:wake', (e, on) => {
  if (!fromSetup(e)) return;
  setWake(!!on);
  shareChoice();
  setupWin?.webContents.send('setup:changed');
});
ipcMain.on('setup:mic', (e) => { if (fromSetup(e) && process.platform === 'win32') shell.openExternal(setup.MIC_PANE).catch(() => {}); });
ipcMain.on('setup:editor', (e) => {
  if (!fromSetup(e)) return;
  shell.openExternal(setup.EDITOR_SETUP).catch(() => say('I could not find FriedLiver to open'));
});
ipcMain.on('setup:done', (e) => {
  if (!fromSetup(e)) return;
  // The wake word row was shown ticked and left so: Done turns it on (the person turned it off before: it stays off).
  // On Linux, for now, it was shown unticked: left so, it stays off.
  if (wakeStartsTicked()) { setWake(true); shareChoice(); }
  settings.setupDone = true;
  saveSettings();
  setupWin.close();
  refreshTray();
});
ipcMain.on('setup:close', (e) => { if (fromSetup(e)) setupWin.close(); });
/** That's all: the helper sends what it heard as the end of this utterance. */
function voiceFinish() {
  if (!voiceNow.utterance || voiceFinishing) return;
  listener?.stop();
  // The listener did not end it in time (whisper slow): it ends here with the words so far, and the listener is dropped
  // first, so its own final, when it comes, cannot end the next request too and send these words again.
  // While whisper still works on the words it waits for them (whisper has a time limit of its own): a held request has
  // no words before that, so ending it here sent it empty on a slow computer.
  const giveUp = () => {
    if (voiceNow.utterance && listener && listener.busy) { voiceFinishing = setTimeout(giveUp, 250); return; }
    voiceFinishing = null;
    if (!voiceNow.utterance) return;
    listener?.cancel();
    voiceEvent({ kind: 'final', text: voiceNow.words });
  };
  voiceFinishing = setTimeout(giveUp, 5000);
}
/** Dropped: what was not sent is not sent, and the panel goes. */
function voiceClose() {
  if (voiceNow.utterance) { listener?.cancel(); voiceLink?.send(voice.wire.cancel(voiceNow.utterance)); }
  voiceStopped();
  hideVoicePanel();
}
function voiceStopped() {
  clearInterval(voiceWatch); voiceWatch = null;
  clearTimeout(voiceFinishing); voiceFinishing = null;
  voiceNow.utterance = null;
  voiceNow.listening = false;
  voiceNow.level = 0;
  characterWin?.webContents.send('listening', false);
  voiceUpdate();
  // The microphone is free again: the wake word listens again, when it is on.
  setTimeout(wakeListen, 400);
}
/** The request so far is only "stop", "wait" or "go on", and there is something it is for: done here. */
function controlHeard(e) {
  const said = voiceNow.to ? null : ears.controlWord(voiceNow.words, true);
  if (!said) return false;
  if (voiceNow.controlled === said) { controlEnds(); listenOnInTalk(); return true; }
  if (said === 'go' ? !held : !earsBusy()) return false;
  controlSaid(said, e.wordEndAt);
  return true;
}
let lastVoiceLevel = 0;
let wakeFront = '';
function voiceEvent(e) {
  const id = voiceNow.utterance;
  if (voiceNow.sofar && (e.kind === 'partial' || e.kind === 'final' || e.kind === 'error' || !id)) voiceNow.sofar = '';
  switch (e.kind) {
    // What she hears while they still speak: shown, and nothing more (the words that count come at the pause).
    case 'sofar':
      if (!id) return;
      voiceNow.sofar = voice.withDraft(voiceNow.prefix, e.text);
      voiceUpdate();
      return;
    case 'partial':
      if (!id) return;
      // A typed draft the person switched from comes first (voiceSwitch).
      voiceNow.words = voice.withDraft(voiceNow.prefix, e.text);
      if (e.text) { voiceNow.heardAny = true; voiceNow.lastWords = Date.now(); }
      // After an answer, without the name: held here until the words read as a request to her (the editor acts on a
      // partial that holds still, so a held one must not reach it); only then do they go and keep the conversation on.
      if (!voiceNow.accepted && e.text) voiceNow.accepted = followUpVerdict(voiceNow.words, e).send;
      if (!voiceNow.accepted) { voiceUpdate(); return; }
      if (voiceNow.followUp) voiceNow.words = followUpCheck.withoutMisheardName(voiceNow.words);
      if (e.text) extendTalk();
      // "Stop" at a pause (whisper's words come only at one): now, not after the longer quiet that ends a request ("hold
      // on" looks unfinished, so it waited 3 s).
      if (listener?.endsItself && controlHeard(e)) return;
      if (!voiceNow.direct) voiceLink?.send(voice.wire.partial(id, voiceNow.seq++, voiceNow.words, voiceNow.to));
      voiceUpdate();
      return;
    case 'final': {
      if (!id) return;
      if (e.text) voiceNow.words = voice.withDraft(voiceNow.prefix, e.text);
      // "Stop", "wait", "go on" on their own while something runs: as the ears take them (not "Hey Pilot, stop").
      if (controlHeard(e)) return;
      // "That's all, "thanks, bye": done talking. The Companion's own, never sent; the name wakes it again.
      if (voice.endsTalk(voiceNow.words)) {
        voiceLink?.send(voice.wire.cancel(id));
        talkUntil = 0;
        voiceStopped();
        hideVoicePanel();
        say(wakeWordOn() ? `Okay. Say “${wakeSaid()}” when you need me.` : 'Okay.');
        return;
      }
      // Said over her and not by name: not even one of the Companion's own commands below.
      if (voiceNow.over && String(voiceNow.words || '').trim()) {
        const v = followUpVerdict(voiceNow.words, e);
        if (!v.send) { followUpDropped(v.why); return; }
      }
      // "Set a timer for 5 minutes", "pause the music", "next song", "clear the shelf": the Companion's own, done here at
      // once and never sent; the conversation goes on.
      const own = ownCommands.ownCommand(voiceNow.words);
      if (own) {
        voiceLink?.send(voice.wire.cancel(id));
        voiceStopped();
        hideVoicePanel();
        runOwnCommand(own).then(() => listenOnInTalk());
        return;
      }
      // "Take notes", "stop taking notes", "notes so far": the Companion's own, never sent as a request.
      const cmd = notes.notesCommand(voiceNow.words);
      if (cmd) {
        voiceLink?.send(voice.wire.cancel(id));
        voiceStopped();
        hideVoicePanel();
        if (cmd === 'start') notesStart(); else if (cmd === 'stop') notesStop(); else notesSoFar();
        return;
      }
      // After an answer, without the name, and nothing of it taken yet: words that do not read as a request to her
      // ("That no one", "atlanta and": the room) are dropped, and it listens on for the rest of the window.
      if (!voiceNow.accepted && String(voiceNow.words || '').trim()) {
        const verdict = followUpVerdict(voiceNow.words, e);
        if (!verdict.send) { followUpDropped(verdict.why); return; }
        voiceNow.accepted = true;
        extendTalk();
      }
      if (voiceNow.followUp) voiceNow.words = followUpCheck.withoutMisheardName(voiceNow.words);
      if (voiceNow.direct) {
        if ((settings.mayaAssistant && voiceNow.words.trim()) || routedProject(voiceNow.words) || routedTest(voiceNow.words) || stoppingTests(voiceNow.words)) {
          const request = voiceNow.words;
          voiceStopped();
          setDraft(request);
          void voiceTypeHow(request, e.front || voiceNow.front);
          return;
        }
        if (settings.codexChat && voiceNow.words.trim() && !askChat(voiceNow.words)) {
          setDraft(voiceNow.words);
          voiceStopped();
          return;
        }
      } else {
        sendWords(voice.wire.final(id, voiceNow.seq++, voiceNow.words, voiceNow.to, e.front || voiceNow.front, e.wordEndAt && Date.now() - e.wordEndAt), !!String(voiceNow.words || '').trim());
        if (String(voiceNow.words || '').trim()) { sentAt = Date.now(); timing.heard(e.wordEndAt); }
      }
      // It began with the typed draft (voiceSwitch, the box's Talk instead, Ctrl+Alt+F): sent with it, the draft goes.
      if (voice.sentWithDraft({ draft: voiceNow.draft, prefix: voiceNow.prefix })) setDraft('');
      // Heard sound but no words: said, out loud in the bubble and on the panel, which stays up with typing offered.
      const caught = !!String(voiceNow.words || '').trim();
      // Stopped mid-thought ("Hi, please open")? The next words may be its rest (followUpCheck.continuesLast).
      if (caught) lastSentWords = { text: voiceNow.words, at: Date.now() };
      // A follow-up after an answer that heard nothing: that was all; the panel goes quietly.
      if (!caught && voiceNow.followUp) { talkUntil = 0; voiceStopped(); hideVoicePanel(); return; }
      if (!caught) { voiceNow.status = voice.NOT_CAUGHT; voiceNow.offerTyping = true; say(voice.NOT_CAUGHT, { sticky: true }); }
      voiceStopped();
      // At once: what is said right after is heard from its first word (voice-win.js goesOn).
      if (caught) listenOnInTalk(100);
      voiceHideSoon(caught ? undefined : voice.NOT_CAUGHT_MS);
      if (!caught && voicePanel && !voicePanel.isDestroyed()) { voicePanel.show(); voicePanel.focus(); }
      return;
    }
    // Speech began: a request waiting in FriedLiver for its rest waits for these words (wire.speaking).
    case 'speech':
      if (id && voiceNow.followUp) voiceLink?.send(voice.wire.speaking(id));
      return;
    case 'level':
      if (id) voiceNow.gotAudio = true;
      if (!id || Date.now() - lastVoiceLevel < 33) return;
      lastVoiceLevel = Date.now();
      voiceNow.level = e.level;
      characterWin?.webContents.send('voice-level', e.level);
      voiceUpdate();
      return;
    case 'wake':
      // "Hey <name>": the request is heard as when the mic is clicked (the helper turned the wake word off), once its
      // confidence reaches the chosen sensitivity; below it, the wake word listens again.
      wakeListening = false;
      // Her own voice saying her name (Windows' wake recognizer hears the speakers too): not a wake.
      if (!id && herVoice()) { setTimeout(wakeListen, 200); return; }
      {
        // A named agent's name ("Hey Pilot") sends the request to that agent; the Companion's own name, to the usual one.
        // Her name alone ("Maya, …", "Maya, Maya") counts as the first thing said, at a stricter confidence (barePasses).
        const heard = wake.matchWakeAny(e.heard, wakeNames(), wakeBareNow());
        // Linux's confidence is whisper's (wake-linux.js), measured against its own thresholds (wake-controls.js).
        const engine = OWN_MIC ? 'whisper' : 'system';
        const passes = heard && ((e.called && wakeControls.calledPasses(settings.wakeSensitivity, e.confidence)) || (heard.bare
          ? wakeControls.barePasses(settings.wakeSensitivity, e.confidence, engine)
          : wakeControls.wakePasses(settings.wakeSensitivity, e.confidence, engine)));
        if (!id && passes) {
          wakeFront = e.front || '';
          setTimeout(() => { wakeFront = ''; }, 3000);
          voiceStart('toggle', heard.name !== wakeNameNow() ? heard.name : null);
        }
        else if (!id) setTimeout(wakeListen, 200);
      }
      return;
    case 'released':
      if (!id || voiceNow.mode !== 'hold') return;
      // A quick tap keeps listening hands-free, as a click on the mic does.
      if (Date.now() - voiceNow.pressedAt < 350) { voiceNow.mode = 'toggle'; voiceNow.lastWords = Date.now(); return; }
      voiceFinish();
      return;
    case 'error':
      if (id) { listener?.cancel(); voiceLink?.send(voice.wire.cancel(id)); }
      voiceStopped();
      hideVoicePanel();
      { const m = voice.micMessage(e.message); say(m.text, { sticky: true, ...(m.action ? { action: m.action } : {}) }); }
      return;
    default:
  }
}
function talkingTo() {
  if (voiceLink?.starting) return 'Starting FriedLiver…';
  return voiceLink?.workspace ? `Talking to FriedLiver · ${voiceLink.workspace}` : 'Talking to FriedLiver';
}
/**
 * No FriedLiver window listens: start FriedLiver (its link), with the note that keeps its Setup and Welcome pages
 * and voice chats off screen. What is said meanwhile is held and sent once it listens (voice-link.js).
 */
/**
 * FriedLiver works behind her (behind.js): started with no window as soon as she is there, started again when it ends
 * without having been closed. Only one that says it can be; the menu turns it off, then it starts at the first word.
 */
const behindNow = new behind.Behind({ restart: startBehind, say: (text, aloud) => { say(text, { sticky: true }); if (aloud) speakReply({ type: 'said', text }); } });
const behindProgram = () => (behindFailed ? null : settings.behind !== false && settings.setupDone ? behind.find() : null);
/** It did not come up with no window: started from now on as before there was that way, until it is turned on again. */
let behindFailed = false;
const openFriedLiver = () => shell.openExternal('friedliver://open');
/** …at once when something was said for it; what only Maya's own start wanted waits for the next request. */
function openInstead() {
  behindFailed = true;
  if (!voiceNow.utterance && !voiceLink.held?.length) throw new Error('FriedLiver did not start behind Maya');
  return openFriedLiver();
}
function voiceLinkReady() {
  voiceLink ||= new VoiceLink(voiceReply, undefined, { onGone: (link) => { if (behindProgram()) behindNow.gone(link); } });
  return voiceLink;
}
/** With no window; resolves whether it listens. */
async function startBehind() {
  const program = behindProgram();
  if (!program) return false;
  if (await voiceLinkReady().connect()) return true;
  if (voiceLink.starting) return voiceLink.whenStarted(); // the person's words, or her own, started it already
  // The person may have begun to speak meanwhile: then they hear that it did not start.
  return new Promise((done) => { voiceLink.startEditor(() => behind.start(program), (ok) => { if (!ok && voiceNow.utterance) editorMissing(); done(ok); }, { behind: true, instead: openInstead }); });
}
function editorMissing() {
  if (voiceNow.utterance) { listener?.cancel(); voiceStopped(); hideVoicePanel(); }
  say('FriedLiver did not start: open it, then try again.', { sticky: true });
}
/** What was said, to FriedLiver. It may have been closed since she began to listen: `words` start it again and are held till then. */
async function sendWords(line, words) {
  if (!words || !voiceLink || voiceLink.open || voiceLink.starting) { voiceLink?.send(line); return; }
  if ((await voiceLink.connect()) || startEditorForVoice()) voiceLink.send(line);
}
function startEditorForVoice() {
  const program = behindProgram();
  return voiceLink.startEditor(() => (program ? behind.start(program) : openFriedLiver()), (ok) => {
    if (!ok) { editorMissing(); return; }
    if (voicePanel && voicePanel.isVisible()) { voiceNow.status = talkingTo(); voiceUpdate(); }
  }, { behind: !!program, instead: program ? openInstead : null });
}
/** Whose sound she is to make now (maya.js; null: the system's voice): the end of the one before it is not the end of hers. */
let answerNow = null;
/** Speak Replies (on unless turned off): the answer said aloud with Windows' own voice, never while the mic listens. */
function speakReply(r) {
  if (settings.speakReplies === false) return;
  const words = voice.spokenReply(r);
  if (!words) return;
  if (process.env.COMPANION_DEBUG) console.log(`maya says: ${words}`);
  // Somebody speaks over her and it is not known yet what they say: shown now, and said only if that was nothing.
  if (hushedAt) { waitingReply = r; return; }
  // The ears took "stop" from what is being heard now: said once that has ended (controlEnds).
  if (voiceNow.listening && voiceNow.controlled) { controlReply = r; return; }
  if (voiceNow.listening) {
    // Listening for more in a conversation and nothing said yet: the mic pauses for the answer, then listens again
    // (spokeReply). While the person is talking, the answer is only shown: it never talks over them.
    if (!voiceNow.followUp || voiceNow.heardAny) return;
    listener?.cancel();
    voiceLink?.send(voice.wire.cancel(voiceNow.utterance));
    voiceStopped();
  }
  speakingUntil = Date.now() + Math.min(60_000, 3000 + words.length * 90);
  her.next();
  setTimeout(earsUpdate, 0);
  answerNow = null;
  // A named agent still appears on the panel. Keep the spoken start short.
  const samples = settings.voice !== 'system' && quickReply(r.type === 'started' ? 'On it.' : words);
  if (samples) {
    mayaNow?.cancel();
    answerNow = --quickSequence;
    her.said({ text: r.type === 'started' ? 'On it.' : words, samples, rate: maya.RATE });
    characterWin?.webContents.send('maya', { id: answerNow, samples, rate: maya.RATE, last: true });
    return;
  }
  if (!mayaOn()) { mayaFetch(); her.said({ text: words }); characterWin?.webContents.send('speak', words); return; }
  const host = mayaHost();
  const id = answerNow = host.say(words, {
    onPiece: (p) => { speakingUntil = Math.max(speakingUntil, Date.now() + 15_000 + (hushedAt ? 5000 : 0)); her.said({ text: p.text, samples: p.samples, rate: p.rate }); characterWin?.webContents.send('maya', { id, samples: p.samples, rate: p.rate, last: p.last }); },
    // Nothing said yet: the system's voice says it instead; cut off midway, the rest is only shown.
    onError: (err, pieces) => { console.error('maya', err.message); if (!pieces) { if (answerNow === id) answerNow = null; her.said({ text: words }); characterWin?.webContents.send('speak', words); } },
  });
}
function hush() { readingChat = false; chatSpeech.length = 0; hushedAt = 0; waitingReply = null; her.cut(); speakingUntil = 0; echoUntil = 0; mayaNow?.cancel(); characterWin?.webContents.send('speak', ''); }
/**
 * Maya, the Companion's own voice (maya.js): on by default where this copy carries her model, made in her own process
 * (maya-worker.js) so the app's memory stays small; the process ends after a quiet spell.
 */
let quickSequence = 0;
let mayaNow = null;
let mayaFound;
/** Linux: her voice is downloaded here on first use (maya.download), not shipped; once here it works offline. */
const MAYA_DOWNLOAD_DIR = path.join(USER_DATA, 'maya');
function mayaDir() {
  if (mayaFound === undefined) {
    const places = [process.env.COMPANION_MAYA_DIR, app.isPackaged ? path.join(process.resourcesPath, 'maya') : null, maya.downloaded() ? MAYA_DOWNLOAD_DIR : null, path.join(__dirname, '..', 'vendor', 'maya')];
    mayaFound = places.find((p) => p && maya.present(p)) || null;
  }
  return mayaFound;
}
function mayaOn() { return settings.voice !== 'system' && !!mayaDir() && !mayaNow?.broken; }
/** Her voice is wanted but not here yet on a copy that downloads it (Linux): get it; the system's voice speaks meanwhile. */
let mayaGetting = null;
let mayaRefusedAt = 0;
function mayaFetch() {
  if (mayaGetting || !maya.downloaded() || settings.voice === 'system' || mayaDir()) return;
  if (Date.now() - mayaRefusedAt < 10 * 60_000) return;
  const total = Math.round(Object.values(maya.FILES).reduce((a, f) => a + f.bytes, 0) / 1e6);
  let shown = -1;
  say(`Downloading Maya's voice… (${total} MB, once); the system's voice speaks meanwhile.`, { sticky: true });
  mayaGetting = maya.download(MAYA_DOWNLOAD_DIR, {
    fetchImpl: (url, o) => net.fetch(url, o),
    onProgress: ({ got, total: all }) => { const pct = Math.floor((got / all) * 10) * 10; if (pct !== shown && pct < 100) { shown = pct; say(`Downloading Maya's voice… ${pct}% of ${total} MB`, { sticky: true }); } },
  }).then(() => {
    mayaFound = undefined;
    if (mayaNow) mayaNow.broken = null;
    say(mayaDir() ? "Maya's voice is here: made on this PC from now on, offline." : "Maya's voice didn't come through; the system's voice speaks for now.", { sticky: true });
    refreshTray();
  }, (err) => {
    mayaRefusedAt = Date.now();
    console.error('maya download', err);
    say(`Couldn't download Maya's voice: ${voice.modelError(err && err.message)}; the system's voice speaks for now.`, { sticky: true });
  }).finally(() => { mayaGetting = null; });
}
function mayaHost() {
  if (!mayaNow) {
    const { utilityProcess } = require('electron');
    mayaNow = new MayaHost({ fork: () => utilityProcess.fork(path.join(__dirname, 'maya-worker.js'), [`--maya-dir=${mayaDir()}`], { serviceName: 'Companion: Maya voice', stdio: 'ignore' }) });
  }
  return mayaNow;
}
function setVoice(v) {
  settings.voice = v; saveSettings();
  if (mayaNow) { mayaNow.broken = null; if (v === 'system') mayaNow.stop(); }
  say(v === 'maya' ? "Hi, I'm Maya. I'll say my answers in this voice." : "I'll use the system's voice.", { sticky: true });
  speakReply({ type: 'said', text: v === 'maya' ? "Hi, I'm Maya." : 'This is the system voice.' });
  refreshTray();
}
/**
 * Keep Listening (on unless turned off; with the wake word on): once an answer has been said in full, it listens for
 * more without the name, as in a conversation, for as long as Keep Listening says. Silence or "that's all" ends it.
 */
/** `aloud`: she did speak just now, so her echo is dropped for a moment; else nothing of what is said is. */
function spokeReply(aloud = true) {
  speakingUntil = 0;
  if (aloud) echoUntil = Date.now() + ECHO_MS;
  if (continueChatSpeech()) return;
  if (Date.now() - islandStoppedAt < ISLAND_QUIET_MS) return;
  resumeListening();
}
function continueChatSpeech() {
  if (readingChat) {
    readingChat = false;
    if (chatSpeech.length) { readNextChat(); return true; }
  }
  return chat.busy;
}
function resumeListening() {
  if (!voice.talkWindowMs(settings) || !wakeWordOn() || settings.wakeMuted || voiceNow.utterance || notesNow.id) return;
  listener?.wakeOff(true);
  wakeListening = false;
  voiceStart('toggle', null, true);
}
function voiceReply(r, silent = false) {
  if (notesReply(r)) return;
  if (voiceLink && r.type === 'started' && ['Maya Project', 'Maya Assistant'].includes(r.agent)) voiceLink.projectPinned = true;
  behindNow.heard(r);
  // A hold that the person did not ask for in words, or its end: kept, not told.
  if (r.type === 'held' && !r.lost && (r.quiet || (r.on ? probing : quietGo || probing) || (r.nothing && waitSays))) {
    if (!r.on) waitSays = '';
    earsReply(r);
    if (!r.on) { probing = 0; quietGo = false; }
    islandUpdate();
    return;
  }
  if (r.type === 'stopped') {
    const nothing = quietStop && !r.telling && !r.working;
    quietStop = false;
    if (nothing) { earsReply(r); return; }
  }
  if (r.type === 'held') {
    quietGo = false;
    if (r.on && waitSays && !r.lost && !r.unsure) r = { ...r, says: waitSays };
    waitSays = '';
  }
  // The request as the editor took it, and her answers: whisper's prompt for the next words (whisper.conversation).
  if ((r.type === 'started' || r.type === 'sent' || r.type === 'said') && r.text) saidLately = whisper.remember(saidLately, r.text);
  islandAck = island.ackAfter(islandAck, workingSince, r, Date.now());
  workingSince = island.workingAfter(workingSince, r, Date.now());
  // An answer that asks something ("Which file?"): the next words heard without the name are its answer.
  if (voice.spokenReply(r)) lastReplyAsked = r.type === 'said' && followUpCheck.asks(r.text);
  earsReply(r);
  if (!silent) speakReply(r);
  voiceRunning = voice.runningAfter(voiceRunning, r);
  if (r.type === 'started' || r.type === 'sent') runningAt = Date.now();
  earsUpdate();
  // What the editor took of this utterance: switching to typing keeps only the rest (voice.draftAfter).
  if ((r.type === 'started' || r.type === 'sent') && voiceNow.utterance) voiceNow.sent.push(r.text);
  if (r.type === 'stopped' || r.type === 'done') recent.add(`voice: ${r.type}`);
  const line = voice.sayReply(r);
  if (!line) return;
  if (r.type === 'ready' && voiceNow.listening) return; // it already says where it talks to
  if (voicePanel && voicePanel.isVisible()) {
    voiceNow.status = line;
    voiceUpdate();
    if (!voiceNow.listening) voiceHideSoon();
  } else if (r.type !== 'ready') say(line);
}
/**
 * The session shortcut (Ctrl+Alt+F): starts a session (the panel, listening); while it listens, that's all; while the
 * request runs, stop it, as Skydive's same shortcut does.
 */
function voiceSession() {
  const action = voice.sessionAction({ listening: !!voiceNow.utterance, running: voiceRunning || sendingTest });
  recent.add(`session: ${action}`);
  if (action === 'start') voiceStart('toggle', null, false, voiceNow.draft);
  else if (action === 'finish') voiceFinish();
  else {
    taskEpoch++;
    if (stopChat()) return;
    // Nothing held while FriedLiver starts may run after this stop.
    voiceLink?.stopAll();
    voiceNow.status = 'Stopping…';
    showVoicePanel();
    voiceUpdate();
  }
}
/**
 * The switch shortcut (Ctrl+Alt+T): from listening to the typing field, with what was heard and not sent yet in it;
 * from typing back to listening, with the typed draft as the start of what is said. One session, nothing sent twice.
 */
function typeToMaya() {
  // Her bar's own field; without it, the voice panel's (which going from voice to typing opens).
  if (!voiceNow.utterance && orbOnly() && islandWin && !islandWin.isDestroyed()) islandWin.webContents.send('island:type', voiceNow.draft);
  else if (voiceNow.utterance) voiceSwitch();
  else { voiceNow.typeFocus = !(voicePanel && !voicePanel.isDestroyed()); showVoicePanel(); clearTimeout(voiceHide); if (voicePanel && !voicePanel.isDestroyed()) { voicePanel.focus(); voicePanel.webContents.send('voice:set-draft', { text: voiceNow.draft, focus: true }); } }
}
function voiceSwitch() {
  if (!VOICE.ok) { say(VOICE.why, { sticky: true }); return; }
  if (voiceNow.utterance) {
    // The one draft: what was typed, then what was heard and not sent (voice.switchDraft).
    const draft = voice.switchDraft({ draft: voiceNow.draft, prefix: voiceNow.prefix, words: voiceNow.words, sent: voiceNow.sent });
    listener?.cancel();
    voiceLink?.send(voice.wire.cancel(voiceNow.utterance));
    voiceStopped();
    // The helper hidden (no panel): the orb's type box takes the keyboard, with the draft in it; it keeps the draft.
    if (orbOnly() && islandWin && !islandWin.isDestroyed()) {
      voiceNow.words = '';
      recent.add('switch: typing');
      setDraft(draft, { from: 'island' });
      islandWin.webContents.send('island:type', voiceNow.draft);
      return;
    }
    setDraft(draft, { from: 'panel' });
    // No panel yet: what is sent before its page has loaded may not reach it, so its field gets the draft once it shows.
    voiceNow.typeFocus = !(voicePanel && !voicePanel.isDestroyed());
    voiceNow.words = '';
    voiceNow.status = activeSwitchShortcut ? `Typing — ${prettyAccel(activeSwitchShortcut)} to talk again` : 'Typing — the menu’s Switch Voice ⇄ Typing talks again';
    recent.add('switch: typing');
    showVoicePanel();
    clearTimeout(voiceHide);
    if (voicePanel && !voicePanel.isDestroyed()) {
      voicePanel.focus();
      voicePanel.webContents.focus();
      voicePanel.webContents.send('voice:set-draft', { text: voiceNow.draft, focus: true });
    }
    return;
  }
  // From typing: it listens with the draft as the start of what is said. The draft stays (in the field and the box)
  // until the spoken request that carries it is sent, so a start that does not happen, or a stop, loses nothing.
  recent.add('switch: voice');
  voiceStart('toggle', null, false, voiceNow.draft);
}
/**
 * The one draft (voiceNow.draft): the voice panel's field and the orb's type box both show it and write it
 * (voice:draft, island:draft). Only a send FriedLiver took (voiceTypeHow), a spoken request that began with it
 * (voice.sentWithDraft), or Escape/× (the panel's, the box's) empty it. `from`: the one that changed it, not told again.
 */
function setDraft(text, { from = null } = {}) {
  voiceNow.draft = voice.clean(text);
  if (from !== 'panel' && voicePanel && !voicePanel.isDestroyed()) voicePanel.webContents.send('voice:set-draft', { text: voiceNow.draft, focus: false });
  if (from !== 'island' && islandWin && !islandWin.isDestroyed()) islandWin.webContents.send('island:set-draft', voiceNow.draft);
}
/** Send Feedback…: the person reads what goes into the issue, then GitHub's own form opens; nothing is sent from here. */
async function sendFeedback() {
  const { url, body } = feedback.issueUrl({ product: 'FriedLiver Companion', version: app.getVersion(), os: `${os.type()} ${os.release()}`, arch: process.arch, actions: recent.items });
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'Send Feedback',
    message: 'This is all that goes into the issue. Nothing is sent until you submit it on GitHub.',
    detail: body,
    buttons: ['Open GitHub Issue', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response === 0) await shell.openExternal(url);
}
/** Typed into the panel: the same request gets it, as spoken words would. True only once FriedLiver has it (voiceTypeHow). */
async function voiceType(text) { return (await voiceTypeHow(text)) === 'sent'; }
/** Why something typed was not sent, as the orb's line and the panel say it. */
const TYPED_NOT_SENT = {
  none: 'Not sent: install FriedLiver, or open it, and try again',
  start: 'Not sent: FriedLiver did not start. Open it, and try again',
  stopped: 'Not sent: you stopped it before FriedLiver started',
  lost: 'Not sent: FriedLiver closed. Open it, and try again',
  unanswered: "Not sent: FriedLiver didn't answer. Your words are kept; check FriedLiver before you send them again",
};
/**
 * Typed into the panel or the orb's box: 'sent' only once FriedLiver said it got the line (its `got`; from an older
 * FriedLiver that never says, once written; while FriedLiver starts, once it listens and the held line went out);
 * else why not: 'empty', 'none' (nothing to start), 'start' (it did not start), 'stopped' (Stop dropped it while
 * FriedLiver started), 'lost' (the link closed under it) or 'unanswered' (written, no `got` in time: the draft stays).
 */
async function voiceTypeHow(text, front) {
  const t = voice.clean(text);
  if (!t) return 'empty';
  if (stoppingTests(t)) {
    taskEpoch++;
    voiceLink?.stopAll();
    hush();
    return typedAccepted();
  }
  const project = routedProject(t);
  const task = routedTest(t);
  const assistant = settings.mayaAssistant && !project;
  if (assistant && /^(?:please )?(?:stop|cancel)(?: the task)?[.!]?$/i.test(t)) {
    await islandStop();
    return typedAccepted();
  }
  if (task || project || assistant) {
    const control = project && ['status', 'stop'].includes(project.action);
    if (sendingTest || chat.busy || (voiceRunning && !control && !assistant)) {
      say('Please wait for the current request or stop it first.');
      return 'none';
    }
    sendingTest = true;
    try {
      const epoch = taskEpoch;
      voiceLinkReady();
      const connected = await voiceLink.connect(project?.target || '');
      if (epoch !== taskEpoch || !(assistant ? settings.mayaAssistant : project ? routedProject(t) : routedTest(t))) return 'none';
      if (assistant && !connected && !startEditorForVoice()) {
        say('Open FriedLiver to use Maya Assistant.');
        return 'none';
      }
      if (!assistant && (!connected || !voiceLink.workspace)) {
        voiceNow.status = 'Open the project in FriedLiver first.';
        voiceUpdate();
        say(voiceNow.status);
        return 'none';
      }
      const id = voiceLink.newId();
      voiceNow.words = t;
      voiceNow.status = assistant ? 'Sending to Maya Assistant…' : 'Sending request to ' + voiceLink.workspace;
      voiceUpdate();
      const message = assistant ? voice.wire.assistant(t, id, front) : project ? voice.wire.project(project, id) : voice.wire.typed(task, id);
      const how = await voiceLink.deliverHow(message, id);
      if (how !== 'sent') {
        voiceNow.status = TYPED_NOT_SENT[how] || TYPED_NOT_SENT.lost;
        voiceUpdate();
        return how;
      }
      if (voice.clean(voiceNow.draft) === t) return typedAccepted();
      return 'sent';
    } finally { sendingTest = false; }
  }
  if (settings.codexChat) {
    if (!askChat(t)) return 'none';
    voiceNow.words = t;
    return typedAccepted();
  }
  voiceLinkReady();
  if (!(await voiceLink.connect()) && !startEditorForVoice()) { voiceNow.status = 'Install FriedLiver first'; voiceUpdate(); return 'none'; }
  const id = voiceLink.newId();
  const delivered = voiceLink.deliverHow(voice.wire.typed(t, id), id);
  recent.add('voice: typed');
  voiceNow.words = t;
  voiceNow.status = voiceLink.starting ? 'Starting FriedLiver…' : 'Sending…';
  voiceUpdate();
  const how = await delivered;
  if (how !== 'sent') {
    recent.add(`voice: typed, not sent (${how})`);
    voiceNow.status = TYPED_NOT_SENT[how] || TYPED_NOT_SENT.lost;
    voiceUpdate();
    return how;
  }
  return typedAccepted();
}
function typedAccepted() {
  setDraft('');
  voiceHideSoon(20_000);
  return 'sent';
}
function voiceHideSoon(ms = 8000) {
  clearTimeout(voiceHide);
  voiceHide = setTimeout(() => { if (!voiceNow.listening && !(voicePanel && voicePanel.isFocused())) hideVoicePanel(); }, ms);
}

// The panel: a small window of its own just over the character's head (it can take the keyboard for typing,
// which the character's see-through window cannot), shown without taking the keyboard.
let voiceTail = VOICE_WIDTH / 2;
function placeVoicePanel() {
  if (!voicePanel || voicePanel.isDestroyed() || !characterWin) return;
  const win = characterWin.getBounds();
  const area = screen.getDisplayMatching(win).workArea;
  const head = petBox ? { x: win.x + petBox.x + petBox.width / 2, y: win.y + petBox.y } : { x: area.x + area.width - VOICE_WIDTH / 2 - 8, y: area.y + area.height - 150 };
  const height = Math.max(100, Math.min(voicePanelHeight, head.y - area.y - 4));
  const x = Math.max(area.x + 4, Math.min(area.x + area.width - VOICE_WIDTH - 4, Math.round(head.x - VOICE_WIDTH / 2)));
  voicePanel.setBounds({ x, y: Math.round(head.y - height + 4), width: VOICE_WIDTH, height: Math.round(height) });
  voiceTail = Math.round(head.x - x);
}
function showVoicePanel() {
  // The helper hidden: the orb listens and shows the words; no panel over the helper.
  if (orbOnly()) return;
  if (voicePanel && !voicePanel.isDestroyed()) { placeVoicePanel(); voiceUpdate(); if (!voicePanel.isVisible()) voicePanel.showInactive(); return; }
  voicePanel = new BrowserWindow({
    width: VOICE_WIDTH, height: voicePanelHeight, x: 0, y: 0,
    frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Talk to FriedLiver',
    webPreferences: { preload: path.join(__dirname, 'preload-voice.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  harden(voicePanel);
  voicePanel.setAlwaysOnTop(true, 'screen-saver');
  voicePanel.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  voicePanel.loadFile(path.join(__dirname, 'voice.html'));
  voicePanel.once('ready-to-show', () => {
    placeVoicePanel(); voicePanel.showInactive(); voiceUpdate();
    // A draft from before the panel was there (the orb's box, a switch to typing as it opened): in its field now.
    if (voiceNow.draft || voiceNow.typeFocus) voicePanel.webContents.send('voice:set-draft', { text: voiceNow.draft, focus: !!voiceNow.typeFocus });
    voiceNow.typeFocus = false;
  });
  voicePanel.on('closed', () => { voicePanel = null; });
}
function hideVoicePanel() { clearTimeout(voiceHide); if (voicePanel && !voicePanel.isDestroyed()) voicePanel.hide(); }
const fromVoice = (e) => voicePanel && e.sender === voicePanel.webContents;
ipcMain.handle('voice:state', (e) => (fromVoice(e) ? voiceState() : null));
ipcMain.on('voice:size', (e, height) => { if (fromVoice(e) && Number.isFinite(height)) { voicePanelHeight = Math.ceil(height); placeVoicePanel(); voiceUpdate(); } });
ipcMain.on('voice:focus', (e) => { if (fromVoice(e)) { clearTimeout(voiceHide); voicePanel.focus(); voicePanel.webContents.focus(); } });
// Sent from the field: it keeps the draft until FriedLiver has it (then setDraft empties it), and gets it back if not.
ipcMain.on('voice:type', (e, text) => {
  if (!fromVoice(e) || typeof text !== 'string') return;
  voiceType(text).catch((err) => logError('voice type', err)).finally(() => {
    if (voicePanel && !voicePanel.isDestroyed()) voicePanel.webContents.send('voice:set-draft', { text: voiceNow.draft, focus: false });
  });
});
// What is in the typing field, as it is typed: the draft the switch to voice keeps.
ipcMain.on('voice:draft', (e, text) => { if (fromVoice(e) && typeof text === 'string') setDraft(text, { from: 'panel' }); });
// ✕ or Escape on the panel: stop listening and discard the draft, as the orb's × and Escape do.
ipcMain.on('voice:close', (e) => { if (fromVoice(e)) { voiceClose(); setDraft(''); } });
ipcMain.on('voice:finish', (e) => { if (fromVoice(e)) voiceFinish(); });

/** COMPANION_VOICE_DEMO: the listening state with these words arriving, without a microphone or an editor, for CI's picture. */
function voiceDemo(words) {
  Object.assign(voiceNow, { utterance: 'demo', listening: true, words: '', status: 'Talking to FriedLiver · shop', level: 0.5, mode: 'toggle' });
  characterWin?.webContents.send('listening', true);
  showVoicePanel();
  const parts = words.split(/\s+/).filter(Boolean);
  parts.forEach((_, i) => setTimeout(() => {
    voiceNow.words = parts.slice(0, i + 1).join(' ');
    voiceNow.level = 0.35 + 0.5 * Math.abs(Math.sin(i + 1));
    characterWin?.webContents.send('voice-level', voiceNow.level);
    if (i === parts.length - 1) voiceNow.status = `Claude is on it: ${words}`;
    voiceUpdate();
  }, 300 * (i + 1)));
}

// ---------- Maya at the top (island.js): the orange orb at the top centre, with Listen and Stop ----------
let islandWin = null;
let islandLast = '';
let islandTick = null;
/** When the work voice started began, by the editor's replies (island.workingAfter); 0 when none runs. */
let workingSince = 0;
const islandOn = () => settings.mayaTop !== false;
/**
 * Only the orb, the helper hidden: on unless Helper › Show the Helper (capture, copy, read) is ticked, which stores
 * orbOnly: false (the setting's name from when the switch said "Only Maya", so an install that showed the character
 * still shows the helper). With the orb on and the helper hidden, the helper and the voice panel never show; with
 * the orb off the helper shows, so something of the Companion is always on the screen.
 */
const orbOnly = () => islandOn() && settings.orbOnly !== false;
/** What the character would have said, shown a moment in the orb's chip while only the orb shows. */
let islandNote = null;
function setOrbOnly(on) {
  settings.orbOnly = !!on; saveSettings();
  if (orbOnly()) { characterWin?.hide(); hideVoicePanel(); } else characterWin?.showInactive();
  islandUpdate(); refreshTray();
}
/** "Done" after a request ran, shown a moment once she is idle again (island.ackAfter, island.ackNow). */
let islandAck = null;
function islandState() {
  const now = Date.now();
  const input = { voiceOk: VOICE.ok, wakeOn: wakeWordOn(), muted: !!settings.wakeMuted, hearing: !!voiceNow.listening, level: voiceNow.level,
    held, ears: !!earsOpen, wakes: wakeListening, speaking: now < speakingUntil, working: island.stillWorking(workingSince, now), name: wakeNameNow(), bare: false, tasks: agents }; // it says "Hey Maya"; her name alone wakes her too
  const ack = island.ackNow(islandAck, island.view(input).busy, now);
  islandAck = ack.ack;
  const v = island.view({ ...input, ack: ack.text });
  // The words as they are heard, and a passing note: shown in the chip, the only place there is with only the orb.
  const note = islandNote && Date.now() < islandNote.until ? islandNote.text : '';
  return { ...v, words: voiceNow.listening ? voice.clean(voiceNow.words || '').slice(-90) : '', note };
}
function islandUpdate() {
  if (!islandWin || islandWin.isDestroyed()) return;
  const s = islandState();
  const key = JSON.stringify(s);
  if (key === islandLast) return;
  islandLast = key;
  islandWin.webContents.send('island:state', s);
}
/** Where the orb goes: where the person dragged it, if that spot is still on a screen; else the top centre. */
function islandBounds() {
  return island.restore(settings.islandPos, screen.getAllDisplays(), screen.getPrimaryDisplay().workArea);
}
function placeIsland() { if (islandWin && !islandWin.isDestroyed()) islandWin.setBounds(islandBounds()); }
function islandToTop() { settings.islandPos = null; saveSettings(); placeIsland(); }
function showIsland() {
  if (!islandOn()) return hideIsland();
  if (islandWin && !islandWin.isDestroyed()) { placeIsland(); if (!islandWin.isVisible()) islandWin.showInactive(); return; }
  islandWin = new BrowserWindow({
    ...islandBounds(),
    frame: false, transparent: true, hasShadow: false, resizable: false, movable: true, minimizable: false, maximizable: false, fullscreenable: false,
    // Never takes the keyboard: a click on Stop or Listen leaves the app you (or an agent) type into in front.
    skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, title: 'Maya',
    webPreferences: { preload: path.join(__dirname, 'preload-island.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  harden(islandWin);
  islandWin.setAlwaysOnTop(true, 'screen-saver');
  islandWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Clicks go through to the app below, except over the orb or the open pill (island:hover). Linux: a window that
  // ignores the mouse hears nothing there (see the pointer above), so it is cut to the parts the page reports
  // (island:shape) and takes their clicks; until the page says, to a pixel.
  if (process.platform === 'linux') islandWin.setShape([{ x: 0, y: 0, width: 1, height: 1 }]);
  else islandWin.setIgnoreMouseEvents(true, { forward: true });
  islandWin.loadFile(path.join(__dirname, 'island.html'));
  islandWin.once('ready-to-show', () => {
    islandLast = ''; islandUpdate(); islandWin.showInactive();
    // KDE under X11: blur behind the orb (blur-linux.js); elsewhere nothing.
    blurLinux.apply(islandWin, { onError: (err) => console.error('blur', err.message) });
    // The one draft, typed before the orb was there (the voice panel): in its box.
    if (voiceNow.draft) islandWin.webContents.send('island:set-draft', voiceNow.draft);
  });
  islandWin.on('closed', () => { islandWin = null; islandTyping = false; islandHover = false; islandDragFrom = null; });
  clearInterval(islandTick);
  // Listening's level and the end of an answer change by themselves: looked at often, sent only when they changed.
  islandTick = setInterval(islandUpdate, 150);
}
function hideIsland() { clearInterval(islandTick); islandTick = null; if (islandWin && !islandWin.isDestroyed()) islandWin.close(); islandWin = null; }
function setIsland(on) { settings.mayaTop = !!on; saveSettings(); if (on) showIsland(); else hideIsland(); if (orbOnly()) characterWin?.hide(); else characterWin?.showInactive(); refreshTray(); }
/** Listen: talk now without her name; while she listens, send what was said. Muted, it listens again first. */
function islandListen() {
  if (voiceNow.utterance) { voiceFinish(); return; }
  if (settings.wakeMuted) toggleWakeMute();
  // With a draft in the box (Talk instead): what is said goes after it, as the switch shortcut does.
  voiceStart('toggle', null, false, voiceNow.draft);
}
/**
 * Stop: she stops talking and listening at once, and every task voice started stops (the editor's own "stop", as
 * saying it does). Nothing is approved or undone by it; FriedLiver not open, there is nothing of its to stop.
 */
/** When the orb last stopped her; for ISLAND_QUIET_MS after it nothing listens again by itself (spokeReply). */
let islandStoppedAt = 0;
const ISLAND_QUIET_MS = 30_000;
async function islandStop() {
  islandStoppedAt = Date.now();
  // While FriedLiver starts, what was said or typed waits for it: dropped now, so nothing runs after this stop (the
  // editor's own stop below goes only where something already arrived).
  voiceLink?.dropHeld();
  taskEpoch++;
  stopChat();
  hush();
  if (voiceNow.utterance) voiceClose();
  held = false;
  probing = 0;
  sentAt = 0;
  talkUntil = 0;
  workingSince = 0;
  islandAck = null;
  islandUpdate();
  voiceLinkReady();
  // The editor's own stop: every task voice started stops, and anything queued behind it is dropped. In the windows talked
  // to before too: another one may have come to the front since (connect goes to that one).
  if (!voiceLink.stopAll() && (await voiceLink.connect())) voiceLink.send(voice.wire.stop());
}
/**
 * End session: Stop, and she no longer listens for her name (muted) until you click her or unmute her. Late replies
 * from the editor are still said in the chat, never acted on here.
 */
async function islandEnd() {
  await islandStop();
  if (wakeWordOn() && !settings.wakeMuted) toggleWakeMute();
  islandUpdate();
}
const fromIsland = (e) => islandWin && !islandWin.isDestroyed() && e.sender === islandWin.webContents;
ipcMain.handle('island:state', (e) => (fromIsland(e) ? islandState() : null));
ipcMain.on('island:listen', (e) => { if (fromIsland(e)) islandListen(); });
ipcMain.on('island:stop', (e) => { if (fromIsland(e)) islandStop().catch((err) => logError('island stop', err)); });
ipcMain.on('island:mute', (e) => { if (fromIsland(e)) toggleWakeMute(); });
ipcMain.on('island:end', (e) => { if (fromIsland(e)) islandEnd().catch((err) => logError('island end', err)); });
// A task that needs you: its line brings the editor forward with that chat and its card in view, where it is answered
// (the Companion approves nothing).
ipcMain.on('island:open', (e) => { if (fromIsland(e)) openEditor(island.openLink(agents)); });
// The box's draft as it changes (typed, Escape, ×, sent): the one draft, shared with the voice panel (setDraft).
ipcMain.on('island:draft', (e, text) => { if (fromIsland(e) && typeof text === 'string') setDraft(text, { from: 'island' }); });
// Dragging the orb: the page sends how far the pointer moved from where the drag began; let go, the spot is kept.
// Kept on the screen it is dragged over, with room under the orb for the type box and the chip (island.clampTo).
let islandDragFrom = null;
ipcMain.on('island:drag', (e, dx, dy) => {
  if (!fromIsland(e) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  islandDragFrom = islandDragFrom || islandWin.getBounds();
  const want = { x: islandDragFrom.x + dx, y: islandDragFrom.y + dy };
  const area = screen.getDisplayNearestPoint({ x: Math.round(want.x + island.WIDTH / 2), y: Math.round(want.y + 20) }).workArea;
  const at = island.clampTo(want, area);
  islandWin.setPosition(at.x, at.y);
});
ipcMain.on('island:dragEnd', (e) => {
  if (!fromIsland(e) || !islandDragFrom) return;
  islandDragFrom = null;
  const b = islandWin.getBounds();
  settings.islandPos = { x: b.x, y: b.y };
  saveSettings();
});
/** The pointer is on the orb, the box or the chip (the page's island:hover). */
let islandHover = false;
ipcMain.on('island:hover', (e, on) => {
  if (!fromIsland(e)) return;
  islandHover = !!on;
  if (!islandTyping && process.platform !== 'linux') islandWin.setIgnoreMouseEvents(!islandHover, { forward: true });
});
/**
 * The type box: only while it is in use does the orb's window take the keyboard (and every click in it); closed, the
 * window goes back to never taking focus, and clicks go through again, except where the pointer still is on it.
 */
let islandTyping = false;
/**
 * Linux: a window made with focusable: false is one the window manager leaves alone, and setFocusable does nothing
 * there, so the type box looked ready while the keys went to the app behind. The keyboard is given to it directly
 * (xdotool, as FriedLiver's Linux helper has it), and back to the window that had it when the box closes.
 */
let islandKeysFrom = '';
function islandKeyboard(on) {
  const xdotool = (...args) => new Promise((resolve) => execFile('xdotool', args, { timeout: 2000 }, (err, out) => resolve(err ? '' : String(out).trim())));
  if (!on) { const back = islandKeysFrom; islandKeysFrom = ''; if (back) xdotool('windowfocus', back); return; }
  const own = String(islandWin.getNativeWindowHandle().readUInt32LE(0));
  xdotool('getwindowfocus').then((had) => {
    if (!islandTyping || !islandWin || islandWin.isDestroyed()) return;
    if (/^\d+$/.test(had) && had !== own) islandKeysFrom = had;
    xdotool('windowfocus', own);
  });
}
ipcMain.on('island:typing', (e, on) => {
  if (!fromIsland(e)) return;
  islandTyping = !!on;
  islandWin.setFocusable(islandTyping);
  if (process.platform !== 'linux') islandWin.setIgnoreMouseEvents(!(islandTyping || islandHover), { forward: true });
  if (islandTyping) { islandWin.focus(); islandWin.webContents.focus(); }
  if (process.platform === 'linux') islandKeyboard(islandTyping);
});
// Linux: the window is cut to the orb, and to the box and the chip while they show (island.html shapeNow).
ipcMain.on('island:shape', (e, rects) => {
  if (!fromIsland(e) || process.platform !== 'linux' || !Array.isArray(rects)) return;
  const b = islandWin.getBounds();
  const parts = rects.slice(0, 4).filter((r) => r && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0).map((r) => {
    const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
    return { x, y, width: Math.max(1, Math.min(b.width - x, Math.ceil(r.width))), height: Math.max(1, Math.min(b.height - y, Math.ceil(r.height))) };
  });
  islandWin.setShape(parts.length ? parts : [{ x: 0, y: 0, width: 1, height: 1 }]);
});
// What was typed there goes to FriedLiver as a request, the way the voice panel's typing field sends it: true once
// FriedLiver has it (the page then clears the draft; while FriedLiver starts, that is once it listens), false when it
// could not be (it did not start, or Stop came first: the draft stays, and the chip says why).
ipcMain.handle('island:send', async (e, text) => {
  if (!fromIsland(e) || typeof text !== 'string' || !voice.clean(text)) return false;
  const before = workingSince;
  workingSince = Date.now();
  islandAck = null;
  islandUpdate();
  let how = 'lost';
  try { how = await voiceTypeHow(text); } catch (err) { logError('island send', err); }
  if (how !== 'sent') {
    workingSince = before;
    islandNote = { text: TYPED_NOT_SENT[how] || TYPED_NOT_SENT.lost, until: Date.now() + 9000 };
    islandUpdate();
  }
  return how === 'sent';
});

// ---------- take notes of a call: both sides, heard on this PC, notes made by FriedLiver's agent ----------
// The microphone is "You", what the PC plays (the rest of the call, through Windows' loopback) is "Others". Both
// become text here (notes-win.js); the audio is never written anywhere. When you stop, the text goes to the
// FriedLiver window, whose agent makes the notes, saved as Markdown with the transcript folded under them. If
// FriedLiver is not open, the transcript is saved and the notes are made when it is. Not on Linux yet.
const NOTES = notes.support();
const pendingNotes = new notes.Pending(path.join(USER_DATA, 'pending-notes'));
const notesNow = { id: null, started: 0, transcript: null, file: '', helper: null, tick: null, stopping: null, you: false, others: false, demo: false };
const notesAsked = new Map(); // call id -> when its notes were last asked for
let notesBadge = null;
let activeNotesShortcut = null;
const notesFolder = () => settings.notesFolder || notes.defaultFolder();

function registerNotesShortcut() {
  if (activeNotesShortcut) { globalShortcut.unregister(activeNotesShortcut); activeNotesShortcut = null; }
  if (!NOTES.ok || settings.notesShortcut === 'off') return;
  try { if (globalShortcut.register(notes.DEFAULT_SHORTCUT, () => notesToggle())) activeNotesShortcut = notes.DEFAULT_SHORTCUT; } catch { /* taken */ }
}
function notesToggle() { if (notesNow.id) notesStop(); else notesStart(); }

/** The one-time sheet: others in the call can't see it listening. Resolves true for "I'll tell them". */
let consentWin = null;
function askNotesConsent() {
  if (consentWin && !consentWin.isDestroyed()) { consentWin.focus(); return Promise.resolve(false); }
  return new Promise((resolve) => {
    consentWin = new BrowserWindow({
      width: 400, height: 200, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true,
      title: notes.CONSENT.title, show: false, autoHideMenuBar: true, backgroundColor: nativeTheme.shouldUseDarkColors ? '#161617' : '#ffffff',
      webPreferences: { preload: path.join(__dirname, 'preload-consent.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    harden(consentWin);
    consentWin.setMenu(null);
    consentWin.loadFile(path.join(__dirname, 'consent.html'));
    consentWin.once('ready-to-show', () => { consentWin.show(); consentWin.focus(); });
    let answered = false;
    const answer = (ok) => { if (answered) return; answered = true; ipcMain.removeListener('consent:answer', onAnswer); resolve(ok); if (consentWin && !consentWin.isDestroyed()) consentWin.close(); };
    const onAnswer = (e, ok) => { if (consentWin && e.sender === consentWin.webContents) answer(ok === true); };
    ipcMain.on('consent:answer', onAnswer);
    consentWin.on('closed', () => { consentWin = null; answer(false); });
  });
}
ipcMain.handle('consent:text', () => notes.CONSENT);

async function notesStart() {
  recent.add('notes: started');
  if (!NOTES.ok) { say(NOTES.why, { sticky: true }); return; }
  if (notesNow.id) return;
  if (LINUX_VOICE && linuxNotReady()) { say(linuxNotReady(), { sticky: true }); return; } // Linux: whisper hears the notes
  if (!(await notes.consentGate(settings, askNotesConsent, (v) => { settings.notesConsent = v; saveSettings(); }))) { say('Not taking notes'); return; }
  if (notesNow.id) return;
  if (voiceNow.utterance) voiceClose(); // the mic is the notes' now
  listener?.wakeOff();
  const started = Date.now();
  Object.assign(notesNow, { id: notes.callId(started), started, transcript: new notes.Transcript(started), file: '', you: false, others: false, demo: false });
  notesNow.helper = process.platform === 'linux' ? linuxNotesListener() : new notesWin.NotesListener(notesEvent);
  try { Promise.resolve(notesNow.helper.start()).catch((err) => notesFailed(String(err.message || err))); } catch (err) { notesFailed(String(err.message || err)); return; }
  notesShown(true);
}

function notesShown(on) {
  characterWin?.webContents.send('notes', on);
  clearInterval(notesNow.tick);
  notesNow.tick = on ? setInterval(() => { notesBadgeUpdate(); refreshTray(); }, 1000) : null;
  if (on) showNotesBadge(); else hideNotesBadge();
  refreshTray();
}

function notesEvent(e) {
  if (!notesNow.id || notesNow.demo) return;
  const t = notesNow.transcript;
  switch (e.kind) {
    case 'listening':
      notesNow.you = e.you; notesNow.others = e.others;
      if (!e.others) say("I can't hear the PC's sound, so only your side is in the notes", { sticky: true });
      else if (!e.you) say("No microphone: only the others' side is in the notes", { sticky: true });
      notesBadgeUpdate();
      return;
    case 'hearing': t.hear(e.who, e.text); notesBadgeUpdate(); return;
    case 'said': {
      t.add(e.who, e.text, notesNow.started + e.at);
      // "Stop taking notes", said into your microphone, stops it.
      const cmd = e.who === 'you' ? notes.notesCommand(e.text) : null;
      if (cmd === 'stop') notesStop();
      else if (cmd === 'so-far') notesSoFar();
      notesBadgeUpdate();
      return;
    }
    case 'level': if (notesBadge && !notesBadge.isDestroyed()) notesBadge.webContents.send('notes:level', e); return;
    case 'error':
      if (e.who) return; // one side is missing: said with `listening`
      notesFailed(e.message);
      return;
    case 'stopped': notesFinish(); return;
    case 'exit': if (notesNow.id) { if (notesNow.stopping) notesFinish(); else notesFailed(e.message || 'The notes helper stopped'); } return;
    default:
  }
}
function notesFailed(raw) {
  // A microphone that did not start is said in plain words (voice.js micMessage), with a link to its settings.
  const m = voice.micMessage(raw);
  const message = m.text;
  const link = m.action ? { action: m.action } : {};
  const had = notesNow.transcript && !notesNow.transcript.empty;
  if (had) { notesFinish(); say(`Notes stopped: ${message}`, { sticky: true, ...link }); return; }
  notesNow.helper?.stop();
  notesNow.id = null;
  notesShown(false);
  say(message, { sticky: true, ...link });
}

/** One click: stop listening; the notes are made from what was heard. */
function notesStop() {
  recent.add('notes: stopped');
  if (!notesNow.id || notesNow.stopping) return;
  if (notesNow.demo) { notesNow.id = null; notesShown(false); return; }
  notesNow.helper?.stop();
  notesNow.stopping = setTimeout(notesFinish, 12000); // the helper says `stopped`; if it does not, this
  notesBadgeUpdate();
  setTimeout(wakeListen, 13000); // the wake word, once the notes have let the microphone go
}

function notesFinish() {
  if (!notesNow.id) return;
  clearTimeout(notesNow.stopping); notesNow.stopping = null;
  const call = { id: notesNow.id, started: notesNow.started, ended: Date.now(), segments: notesNow.transcript.ordered(), path: '' };
  notesNow.id = null;
  notesShown(false);
  if (!call.segments.length) { say("I didn't hear anything, so there are no notes", { sticky: true }); return; }
  try {
    fs.mkdirSync(notesFolder(), { recursive: true });
    call.path = path.join(notesFolder(), notes.freeName(notesFolder(), notes.fileName(new Date(call.started))));
    fs.writeFileSync(call.path, notes.markdown({ segments: call.segments, started: call.started, ended: call.ended, waiting: 'FriedLiver is making the notes…' }));
    pendingNotes.save(call);
  } catch (err) { say(`I couldn't save the notes: ${err.message}`, { sticky: true }); return; }
  askForNotes(call, false);
}

/** "Notes so far": the agent makes notes of what was heard until now; listening goes on. */
function notesSoFar() {
  if (!notesNow.id || notesNow.transcript.empty) { say(notesNow.id ? 'Nothing heard yet' : 'Not taking notes'); return; }
  const call = { id: notesNow.id, started: notesNow.started, ended: Date.now(), segments: notesNow.transcript.ordered(), path: '' };
  askForNotes(call, true);
}

async function askForNotes(call, partial) {
  voiceLinkReady();
  if (!(await voiceLink.connect())) {
    if (!partial) {
      writeNotesFile(call, null, "FriedLiver wasn't open: the notes will be made when it is. The transcript is below.");
      say('Transcript saved. I\'ll make the notes when FriedLiver is open', { sticky: true });
    } else say('Open FriedLiver first: its agent makes the notes', { sticky: true });
    return;
  }
  notesAsked.set(call.id, Date.now());
  voiceLink.send(voice.wire.notes(call.id, partial, call.started, call.ended, call.segments));
  say(partial ? 'Making the notes so far…' : 'Making the notes…');
}

function writeNotesFile(call, markdownNotes, waiting) {
  if (!call.path) return false;
  try { fs.writeFileSync(call.path, notes.markdown({ notes: markdownNotes, segments: call.segments, started: call.started, ended: call.ended, waiting })); return true; } catch (err) { say(`I couldn't save the notes: ${err.message}`, { sticky: true }); return false; }
}

/** The editor's answers about notes. True when it was one. */
function notesReply(r) {
  if (r.type === 'notes-working') return true;
  if (r.type !== 'notes' && r.type !== 'notes-error') return false;
  const call = pendingNotes.all().find((c) => c.id === r.id);
  if (r.type === 'notes-error') { say(`No notes: ${r.message}`, { sticky: true }); notesAsked.delete(r.id); return true; }
  if (r.partial) {
    // The notes so far: a file of their own beside the call's, replaced each time they are asked for.
    if (!notesNow.id || notesNow.id !== r.id) return true;
    const dir = notesFolder();
    try {
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, notes.fileName(new Date(notesNow.started)).replace(/\.md$/, ' (so far).md'));
      fs.writeFileSync(file, notes.markdown({ notes: r.markdown, segments: notesNow.transcript.ordered(), started: notesNow.started, ended: Date.now() }));
      addNotesCard(r.id, file, 'Notes so far ready');
    } catch (err) { say(`I couldn't save the notes: ${err.message}`, { sticky: true }); }
    return true;
  }
  if (!call) return true; // already saved
  if (writeNotesFile(call, r.markdown)) { pendingNotes.done(call.id); notesAsked.delete(call.id); addNotesCard(call.id, call.path, 'Notes ready'); }
  return true;
}

/** Calls whose notes were not made (FriedLiver was closed, or did not answer): asked again once it is open. */
async function retryPendingNotes() {
  const waiting = pendingNotes.all().filter((c) => Date.now() - (notesAsked.get(c.id) || 0) > 10 * 60_000);
  if (!waiting.length) return;
  voiceLinkReady();
  if (!(await voiceLink.connect())) return;
  for (const call of waiting) {
    if (!fs.existsSync(call.path)) { pendingNotes.done(call.id); continue; } // you deleted it: nothing to fill in
    notesAsked.set(call.id, Date.now());
    voiceLink.send(voice.wire.notes(call.id, false, call.started, call.ended, call.segments));
  }
}

function addNotesCard(id, file, title) {
  for (const [k, old] of cards) if (old.session === `notes:${id}`) cards.delete(k);
  cards.set(nextCard++, { kind: 'notes', project: title, session: `notes:${id}`, text: path.basename(file), full: file, file, at: Date.now() });
  showCards(true);
}

// The dot that says it is listening: always on top, beside the character, and stopping is one click on it.
// The window is the pill (280 × 44) with the room the page leaves around it for its shadow (look.css .room).
const BADGE_W = 312, BADGE_H = 76, BADGE_SIDE = 16, BADGE_MID = 26;
function placeNotesBadge() {
  if (!notesBadge || notesBadge.isDestroyed() || !characterWin) return;
  const win = characterWin.getBounds();
  const area = screen.getDisplayMatching(win).workArea;
  const pet = petBox ? { x: win.x + petBox.x, y: win.y + petBox.y, w: petBox.width, h: petBox.height } : { x: area.x + area.width - 120, y: area.y + area.height - 110, w: 100, h: 100 };
  let x = Math.round(pet.x - BADGE_W + BADGE_SIDE - 6);
  if (x < area.x + 4 - BADGE_SIDE) x = Math.round(pet.x + pet.w - BADGE_SIDE + 6);
  x = Math.max(area.x + 4, Math.min(area.x + area.width - BADGE_W - 4, x));
  const y = Math.max(area.y + 4, Math.min(area.y + area.height - BADGE_H - 4, Math.round(pet.y + pet.h / 2 - BADGE_MID)));
  notesBadge.setBounds({ x, y, width: BADGE_W, height: BADGE_H });
}
function notesBadgeState() {
  const t = notesNow.transcript;
  return { label: notes.indicator(Date.now() - notesNow.started), stopping: !!notesNow.stopping, you: notesNow.you, others: notesNow.others, heard: t ? (t.live.others || t.live.you || (t.segments.at(-1) || {}).text || '') : '' };
}
function notesBadgeUpdate() { if (notesBadge && !notesBadge.isDestroyed()) notesBadge.webContents.send('notes:state', notesBadgeState()); }
function showNotesBadge() {
  if (notesBadge && !notesBadge.isDestroyed()) { placeNotesBadge(); notesBadge.showInactive(); notesBadgeUpdate(); return; }
  notesBadge = new BrowserWindow({
    width: BADGE_W, height: BADGE_H, x: 0, y: 0, frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false,
    fullscreenable: false, closable: false, skipTaskbar: false, alwaysOnTop: true, show: false, focusable: false, title: 'Companion is taking notes',
    webPreferences: { preload: path.join(__dirname, 'preload-notes.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  harden(notesBadge);
  notesBadge.setAlwaysOnTop(true, 'screen-saver');
  notesBadge.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  notesBadge.loadFile(path.join(__dirname, 'notes.html'));
  notesBadge.once('ready-to-show', () => { placeNotesBadge(); notesBadge.showInactive(); notesBadgeUpdate(); });
  // It can't be hidden while notes are taken: minimized or hidden, it comes back.
  const back = () => { if (notesNow.id && notesBadge && !notesBadge.isDestroyed()) setTimeout(() => { if (notesNow.id) { notesBadge.restore(); notesBadge.showInactive(); } }, 200); };
  notesBadge.on('hide', back);
  notesBadge.on('minimize', back);
}
function hideNotesBadge() { if (notesBadge && !notesBadge.isDestroyed()) { notesBadge.setClosable(true); notesBadge.destroy(); } notesBadge = null; }
const fromBadge = (e) => notesBadge && !notesBadge.isDestroyed() && e.sender === notesBadge.webContents;
ipcMain.handle('notes:state', (e) => (fromBadge(e) ? notesBadgeState() : null));
ipcMain.on('notes:stop', (e) => { if (fromBadge(e)) notesStop(); });

function chooseNotesFolder() {
  const { dialog } = require('electron');
  const picked = dialog.showOpenDialogSync({ title: 'Folder for meeting notes', defaultPath: notesFolder(), properties: ['openDirectory', 'createDirectory'] });
  if (picked && picked[0]) { settings.notesFolder = picked[0]; saveSettings(); refreshTray(); }
}

function notesMenuItems() {
  if (!NOTES.ok) return [{ label: `Take notes in a call — ${NOTES.why}`, glyph: 'record', enabled: false }];
  const label = notesNow.id ? `Stop taking notes  ${notes.clock(Date.now() - notesNow.started)}` : 'Take notes in a call';
  return [{ label, glyph: 'record', click: notesToggle }, ...(notesNow.id ? [{ label: 'Notes so far', click: notesSoFar }] : [])];
}
function notesSettingsItems() {
  if (!NOTES.ok) return [];
  return [{ type: 'separator' }, { label: 'Meeting Notes', enabled: false },
    { label: `Save Notes in “${path.basename(notesFolder())}”…`, click: chooseNotesFolder },
    { label: 'Open the Notes Folder', click: () => { fs.mkdirSync(notesFolder(), { recursive: true }); shell.openPath(notesFolder()); } },
    { label: `Shortcut ${prettyAccel(notes.DEFAULT_SHORTCUT)}`, type: 'checkbox', checked: settings.notesShortcut !== 'off', click: (item) => { settings.notesShortcut = item.checked ? 'on' : 'off'; saveSettings(); registerNotesShortcut(); } },
    { label: 'Heard on this PC only; the audio is never kept', enabled: false }];
}

/** COMPANION_NOTES_DEMO: `consent` shows the one-time sheet; `recording` the indicator running, with words, for CI's pictures. */
function notesDemo(what) {
  if (what === 'consent') { askNotesConsent(); return; }
  const started = Date.now() - 754_000; // "12:34"
  Object.assign(notesNow, { id: 'ndemo', started, transcript: new notes.Transcript(started), you: true, others: true, demo: true });
  notesNow.transcript.add('others', 'Can you send the draft by Friday?', Date.now() - 9000);
  notesNow.transcript.hear('others', 'and loop in the design team');
  notesShown(true);
}

// ---------- IPC from the renderers ----------
ipcMain.on('bubble', (e, action) => {
  if (!fromCharacter(e)) return;
  if (action === 'editor') openEditor();
  else if (action === 'sound-settings' && process.platform === 'win32') shell.openExternal('ms-settings:sound').catch(() => {});
  else if (action === 'mic-settings' && process.platform === 'win32') shell.openExternal(setup.MIC_PANE).catch(() => {});
});
ipcMain.handle('stage', () => ({ ...stageData(), voice: { ...VOICE, shortcut: prettyAccel(voice.voiceShortcut(settings.voiceShortcut)) }, notes: { ...NOTES, shortcut: prettyAccel(notes.DEFAULT_SHORTCUT), on: !!notesNow.id }, powers: powersCode, strollAfter: STROLL_AFTER, mood: mood(), shelf: shelfView, timerEndsAt: timer ? timer.endsAt : 0, greeting: settings.reactions !== false ? alive.greeting(new Date().getHours()) : '' }));
// Only the character window speaks on these channels.
const fromCharacter = (e) => characterWin && e.sender === characterWin.webContents;
let petBox = null; // where the character stands in its window, as its page last said
ipcMain.on('hot', (e, rects, stage, pet) => {
  if (!fromCharacter(e) || !Array.isArray(rects)) return;
  const moved = JSON.stringify(pet) !== JSON.stringify(petBox);
  petBox = pet && [pet.x, pet.y, pet.width, pet.height].every(Number.isFinite) ? pet : null;
  if (moved) { placeCards(); placeNotesBadge(); if (voicePanel && voicePanel.isVisible()) { placeVoicePanel(); voiceUpdate(); } }
  hot.rects = rects.filter((r) => r && [r.x, r.y, r.width, r.height].every(Number.isFinite)).slice(0, 80);
  hot.stage = !!stage;
  applyHot();
});
ipcMain.on('hold', (e, on) => { if (fromCharacter(e)) hot.held = !!on; });
// The character's own menu is drawn: a panel beside it, in the hand of its notifications. (The tray keeps the
// system's menu, with the same things in the same order.)
const MENU_WIDTH = 312;
let menuWin = null;
let menuNow = { items: [], handlers: new Map(), open: [] };
let menuShownAt = 0;
function openMenu(list) {
  menuNow = menuModel.number(menuTemplate());
  // From the bar: straight to that list (the way back leads to everything else).
  menuNow.open = list ? menuModel.way(menuNow.items, list) : [];
  if (menuWin) { menuWin.webContents.send('menu', { items: menuNow.items, open: menuNow.open }); return; } // it says how tall it is, then it is shown
  menuWin = new BrowserWindow({
    width: MENU_WIDTH, height: 320, x: 0, y: 0,
    frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Companion Menu',
    webPreferences: { preload: path.join(__dirname, 'preload-menu.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  protectFromCapture(menuWin);
  harden(menuWin);
  menuWin.setAlwaysOnTop(true, 'screen-saver');
  menuWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  menuWin.loadFile(path.join(__dirname, 'menu.html'));
  menuWin.on('blur', () => { if (Date.now() - menuShownAt > 300) closeMenu(); }); // a click anywhere else puts it away
  menuWin.on('closed', () => { menuWin = null; });
}
function closeMenu() { if (menuWin && menuWin.isVisible()) menuWin.hide(); }
const fromMenu = (e) => menuWin && e.sender === menuWin.webContents;
ipcMain.handle('menu:state', (e) => (fromMenu(e) ? { items: menuNow.items, open: menuNow.open } : null));
ipcMain.on('menu:size', (e, height) => {
  if (!fromMenu(e) || !Number.isFinite(height) || !characterWin) return;
  const win = characterWin.getBounds();
  const area = screen.getDisplayMatching(win).workArea;
  const pet = petBox ? { x: win.x + petBox.x, y: win.y + petBox.y, width: petBox.width, height: petBox.height } : { x: area.x + area.width - 140, y: area.y + area.height - 140, width: 120, height: 140 };
  // Beside the notifications too, when it is holding some up: never over them.
  if (cardsWin && cardsWin.isVisible()) {
    const held = cardsWin.getBounds();
    const left = Math.min(pet.x, held.x + 8), right = Math.max(pet.x + pet.width, held.x + held.width - 8);
    pet.x = left; pet.width = right - left;
  }
  menuWin.setBounds(menuModel.place(pet, area, MENU_WIDTH, Math.ceil(height)));
  if (!menuWin.isVisible()) { menuShownAt = Date.now(); menuWin.show(); menuWin.focus(); menuWin.webContents.focus(); }
});
ipcMain.on('menu:close', (e) => { if (fromMenu(e)) closeMenu(); });
ipcMain.on('menu:pick', (e, id, checked) => {
  if (!fromMenu(e)) return;
  const chosen = menuNow.handlers.get(id);
  if (!chosen) return;
  if (chosen.type !== 'checkbox') closeMenu(); // a switch flips where it is; anything else is done with the menu
  try { chosen.click({ checked: !!checked }); } catch (err) { console.error('menu', err); }
});
ipcMain.on('context-menu', (e) => { if (fromCharacter(e)) openMenu(); });
ipcMain.on('bar', (e, name) => { if (fromCharacter(e)) openMenu(typeof name === 'string' ? name : null); });
// The character window said an answer in full (Keep Listening).
ipcMain.on('sound', (e, on) => { if (e.sender !== characterWin?.webContents) return; if (process.env.COMPANION_DEBUG) console.log(`maya: sound ${on ? 'on' : 'off'}`); if (on) timing.mark('sound'); else timing.stopped('silent'); });
ipcMain.on('spoke', (e, id) => { if (e.sender !== characterWin?.webContents) return; if (process.env.COMPANION_DEBUG) console.log('maya: said in full'); if ((id ?? null) === answerNow) spokeReply(); });
ipcMain.on('voice', (e, action) => {
  if (!fromCharacter(e)) return;
  if (action === 'toggle') voiceToggle();
  else if (action === 'finish') voiceFinish();
});
ipcMain.on('notes', (e, action) => { if (fromCharacter(e) && action === 'toggle') notesToggle(); });
ipcMain.on('battery', (e, now) => {
  if (!fromCharacter(e)) return;
  const line = alive.batteryLine(battery, now);
  battery = now;
  if (line) say(line, { sticky: true, hop: true });
});
ipcMain.on('shelf:drop', async (e, dropped) => {
  if (!fromCharacter(e) || !dropped) return;
  const files = (Array.isArray(dropped.files) ? dropped.files : []).filter((p) => typeof p === 'string' && fs.existsSync(p));
  const added = shelf.addFiles(files) + (!files.length && shelf.addText(dropped.text) ? 1 : 0);
  await shelfChanged();
  if (added) say(shelf.items.length === 1 ? 'Holding it' : `Holding ${shelf.items.length} things`, { hop: true });
  if (added && settings.reactions !== false) usePower();
});
ipcMain.on('shelf:remove', (e, id) => { if (fromCharacter(e)) { shelf.remove(id); shelfChanged(); } });
ipcMain.on('shelf:clear', (e) => { if (fromCharacter(e)) { shelf.clear(); shelfChanged(); } });
ipcMain.on('shelf:copy', (e, id) => { const item = fromCharacter(e) && shelf.get(id); if (item && item.kind === 'text') { copyBackText(item.text); say('Copied'); } });
// Dragging out: one file, or every file on the shelf at once. The page names an item it was shown; it never gives a path.
ipcMain.on('shelf:drag', (e, id) => {
  if (!fromCharacter(e)) return;
  shelf.prune(fs.existsSync);
  const files = id === 'all' ? shelf.files() : [shelf.get(id)].filter((i) => i && i.kind === 'file').map((i) => i.path);
  if (!files.length) return;
  e.sender.startDrag({ file: files[0], files, icon: dragIcon });
});
ipcMain.handle('capture:shot', (e) => (captureWin && e.sender === captureWin.webContents && pendingShot ? pendingShot.dataURL : null));
ipcMain.on('capture:done', (e, rect) => { if (captureWin && e.sender === captureWin.webContents) finishCapture(rect); });
ipcMain.on('bring-out-state', (_e, placed) => { settings.placed = placed; });

// The vault answers only the passwords window — not the character window, and not a page that is not ours.
const fromPasswords = (e) => passwordsWin && e.sender === passwordsWin.webContents;
ipcMain.handle('vault:available', (e) => (fromPasswords(e) ? vault.available() : false));
ipcMain.handle('vault:list', (e) => (fromPasswords(e) ? vault.list() : []));
ipcMain.handle('vault:add', (e, entry) => { if (!fromPasswords(e)) throw new Error('not allowed'); vault.add(entry); refreshTray(); return vault.list(); });
ipcMain.handle('vault:remove', (e, id) => { if (!fromPasswords(e)) throw new Error('not allowed'); vault.remove(id); refreshTray(); return vault.list(); });
ipcMain.handle('vault:copy', (e, id) => { if (!fromPasswords(e)) return false; const ok = copyPassword(vault.password(id)); if (ok) notify('Password copied'); return ok; });

// ---------- updates: from this repo's "companion-v…" GitHub releases only (updates.js) ----------
// 20 s after start and every 6 hours (Settings → Check for Updates Automatically turns that off; the menu's Check for
// Updates still works). Install downloads the setup (Windows) or AppImage (Linux), checks it against the SHA-256
// GitHub recorded for it, and restarts into it. Anything else opens the release page.
const UPDATE_LOG = path.join(os.tmpdir(), 'friedliver-companion-update.log');
const update = { available: null, status: null, working: false };
function updateItems() {
  const items = [];
  if (update.available) {
    items.push({ label: update.working ? `Downloading ${update.available.version}…` : `Update to ${update.available.version} and Restart`, glyph: 'download', enabled: !update.working, click: installUpdate });
    items.push({ label: "What's New", click: () => shell.openExternal(update.available.page) });
  } else items.push({ label: 'Check for Updates', click: () => checkForUpdate(true) });
  items.push({ label: update.status || `Version ${app.getVersion()}`, enabled: false }, { type: 'separator' });
  return items;
}
async function checkForUpdate(userAsked) {
  if (update.working) return;
  if (userAsked) { update.status = 'Checking…'; refreshTray(); }
  try {
    const found = updates.newest(await updates.fetchReleases(fetch), app.getVersion(), process.platform);
    const fresh = found && (!update.available || found.version !== update.available.version);
    update.available = found;
    update.status = found ? null : `Version ${app.getVersion()} is the newest`;
    if (fresh) say(`Companion ${found.version} is out: Update in my menu`, { sticky: false });
  } catch (err) {
    console.error('update check', err);
    if (userAsked) update.status = "Couldn't reach GitHub to check";
  }
  refreshTray();
}
/** How this copy can install an update: 'windows' (the NSIS setup's install), 'appimage', or null (the release page). */
function updateRoute() {
  if (!app.isPackaged) return null;
  if (process.platform === 'win32') return updates.windowsInstallFor(process.execPath, fs.existsSync) ? 'windows' : null;
  if (process.platform === 'linux' && process.env.APPIMAGE && path.isAbsolute(process.env.APPIMAGE)) return 'appimage';
  return null;
}
async function installUpdate() {
  const release = update.available;
  if (!release || update.working) return;
  const route = updateRoute();
  if (!route) { update.status = 'Opened the release page: this copy updates by hand'; refreshTray(); shell.openExternal(release.page); return; }
  update.working = true;
  update.status = `Downloading ${release.version}…`;
  refreshTray();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-update-'));
  const file = path.join(work, release.asset.name);
  try {
    let shown = 0;
    await updates.downloadVerified(fetch, release.asset.url, file, release.asset, (bytes) => {
      const pct = Math.floor((bytes / release.asset.size) * 100);
      if (pct >= shown + 10) { shown = pct; update.status = `Downloading ${release.version}… ${pct}%`; }
    });
    if (route === 'appimage') {
      updates.replaceAppImage(process.env.APPIMAGE, file);
      fs.rmSync(work, { recursive: true, force: true });
      fs.writeFileSync(UPDATE_LOG, `PAGE ${release.page}\nRESULT ok ${release.version}\n`);
      // Started once this copy has quit, so the new one gets the single-instance lock.
      app.relaunch({ execPath: process.env.APPIMAGE, args: [] });
    } else {
      const install = updates.windowsInstallFor(process.execPath, fs.existsSync);
      const script = path.join(work, 'install.ps1');
      fs.writeFileSync(script, updates.windowsInstallScript({ pid: process.pid, dir: install.dir, exe: install.exe, setup: file, work, log: UPDATE_LOG, version: release.version, page: release.page }));
      updates.launchWindowsScript(script, { execFileSync, spawn });
    }
    app.quit();
  } catch (err) {
    fs.rmSync(work, { recursive: true, force: true });
    console.error('update', err);
    update.working = false;
    update.status = `Update not installed: ${err.message}`;
    refreshTray();
    say(`I couldn't update: ${err.message}`, { sticky: true });
  }
}
/** What the last install did, said once on the next start: a failure with Download Manually / Show Log. */
async function reportLastUpdate() {
  let text;
  try { text = fs.readFileSync(UPDATE_LOG, 'utf8'); fs.renameSync(UPDATE_LOG, `${UPDATE_LOG}.last`); } catch { return; }
  const result = updates.readResult(text);
  if (result && result.ok) { say(`Updated to Companion ${result.detail}`); return; }
  const { dialog } = require('electron');
  const why = (result && result.detail) || 'the install script did not finish';
  const { response } = await dialog.showMessageBox({ type: 'error', title: 'Companion', message: "The Companion couldn't update itself", detail: `${why}. This version is unchanged; you can download the new one from its release page.`, buttons: ['Download Manually', 'Show Log', 'Close'], defaultId: 0, cancelId: 2 });
  if (response === 0) shell.openExternal(updates.pageFrom(text));
  if (response === 1) shell.openPath(`${UPDATE_LOG}.last`);
}
function startUpdateChecks() {
  setTimeout(reportLastUpdate, 3000);
  setTimeout(() => { if (settings.autoUpdate !== false) checkForUpdate(false); }, 20_000);
  setInterval(() => { if (settings.autoUpdate !== false) checkForUpdate(false); }, 6 * 60 * 60 * 1000);
}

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
    // Warm installed voices off the UI thread. Never initiate a download on launch.
    setTimeout(() => {
      if (settings.speakReplies !== false && mayaOn()) mayaHost().warm();
    }, 1500).unref();
    tray.setToolTip('Companion');
    tray.setContextMenu(buildMenu());
    tray.on('click', () => tray.popUpContextMenu());
    require('electron').session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    // The character FriedLiver's setup chose, taken before the character first shows (never Bolt first, then Fox).
    adoptSharedQuietly();
    createCharacterWindow();
    registerShortcut(settings.shortcut);
    watchClipboard();
    watchPointer();
    watchPlaying();
    watchAgents();
    watchClaudeCode();
    watchIdle();
    reachOS.prepare(path.join(USER_DATA, 'reach'));
    if (VOICE.ok) voiceWin.prepare(path.join(USER_DATA, 'voice'));
    registerVoiceShortcut();
    // One session by voice or typing: start it (and pressed again during a run, stop it); switch between the two.
    if (VOICE.ok) {
      try { if (!globalShortcut.register(voice.SESSION_SHORTCUT, voiceSession)) say(`${prettyAccel(voice.SESSION_SHORTCUT)} is taken by another app; the tray menu does the same.`); } catch { /* an accelerator this Electron cannot register */ }
      // Ctrl+Alt+T on Windows; not on Linux, where Ubuntu's desktop opens a terminal with it (switch-shortcut.js).
      registerSwitchShortcut();
    }
    if (VOICE.ok) { whisper.watchCpu(); setTimeout(wakeListen, 1500); setInterval(earsUpdate, 250); }
    // Linux: the autostart entry follows the AppImage when it was moved or updated (autostart-linux.js).
    if (process.platform === 'linux' && settings.openAtLogin) autostartLinux.setOpenAtLogin(true);
    setTimeout(startBehind, 3000);
    setTimeout(showIsland, 1200);
    screen.on('display-metrics-changed', placeIsland);
    screen.on('display-added', placeIsland);
    screen.on('display-removed', placeIsland);
    if (NOTES.ok) { notesWin.prepare(path.join(USER_DATA, 'notes')); registerNotesShortcut(); setInterval(() => { retryPendingNotes().catch(() => {}); }, 30_000); setTimeout(() => { retryPendingNotes().catch(() => {}); }, 5000); }
    if (process.env.COMPANION_NOTES_DEMO) setTimeout(() => notesDemo(process.env.COMPANION_NOTES_DEMO), 2500);
    if (process.env.COMPANION_VOICE_DEMO) setTimeout(() => voiceDemo(process.env.COMPANION_VOICE_DEMO), 2500);
    // COMPANION_SAY: an answer said aloud as Speak Replies says one, without an editor, for a check of the voice.
    if (process.env.COMPANION_SAY) setTimeout(() => speakReply({ type: 'said', text: process.env.COMPANION_SAY }), 2500);
    shelfChanged();
    startUpdateChecks();
    setInterval(refreshTray, 2000); // the clipboard menu shows what has been copied since
    // A character chosen in FriedLiver's setup comes over by itself; the first launch shows the setup.
    setTimeout(adoptShared, 1000);
    setInterval(adoptShared, 2000);
    // And at once when FriedLiver writes it.
    // A watcher's own error (the folder removed, Windows' change buffer overflowing) is ignored: the poll goes on.
    try { fs.watch(path.dirname(setup.sharedPath()), (_e, name) => { if (!name || String(name) === 'setup.json') setTimeout(adoptShared, 100); }).on('error', () => {}); } catch { /* no folder yet: the poll above finds it */ }
    if (setup.shouldShow(settings)) setTimeout(openSetup, 1500);
    nativeTheme.on('updated', () => characterWin?.webContents.send('theme', nativeTheme.shouldUseDarkColors));
  });
  app.on('window-all-closed', () => { /* a tray app stays up with no windows */ });
  app.on('will-quit', () => { behindNow.stop(); globalShortcut.unregisterAll(); ocr.stop().catch(() => {}); listener?.dispose(); earsMic?.dispose(); linuxMicNow?.dispose(); notesNow.helper?.stop(); linuxNotesMic?.dispose(); chat.stop(); voiceLink?.close(); mayaNow?.stop(); });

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
