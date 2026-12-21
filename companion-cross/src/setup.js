// The Companion's first launch (docs/SYSTEM-CONTROL.md, "First-run setup"): the wake word ("Hey Maya") on or off, the
// microphone's privacy switch (Windows), then FriedLiver's own setup for the agent, app control and the try-it task.
// No Electron here: test/run.js checks it, and test/setup-win.js drives the real window on Windows.
//
// Shared with FriedLiver through ~/.friedliver/companion/setup.json (the editor's src/host/setupShare.ts and
// shared/firstRun.ts write and read the same file): the newer one wins. It holds whether the wake word listens and the
// helper's look (a built-in character: the small helper with the capture, copy and read tools), nothing else; it can't
// approve anything. The look never names the Companion: she is Maya, always.
const fs = require('fs');
const os = require('os');
const path = require('path');

/** The helper's built-in looks (src/characters, companion-app/Resources/characters). */
const BUILT_IN = ['bolt', 'fox', 'jas', 'owl', 'panda', 'skip', 'smash', 'thunder'];

const sharedPath = (home = os.homedir()) => path.join(home, '.friedliver', 'companion', 'setup.json');

/**
 * Her name (the editor's firstRun.ts MAYA), always written into the file: a Companion from before she was the only one
 * takes "Maya" from there as its wake word. Read back it changes nothing (her name alone always wakes her); any other
 * name is dropped.
 */
const MAYA = 'Maya';

/** The shared file, checked: a built-in look, a boolean, a time, and Maya's name or nothing; anything else is null. */
function parseShared(text) {
  try {
    const v = JSON.parse(text);
    if (!v || v.v !== 1 || !BUILT_IN.includes(v.character) || typeof v.wake !== 'boolean' || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
    return { v: 1, character: v.character, wake: v.wake, at: v.at, by: v.by === 'companion' ? 'companion' : 'editor', ...(v.name === MAYA ? { name: MAYA } : {}) };
  } catch {
    return null;
  }
}

function readShared(file = sharedPath()) {
  try {
    if (fs.statSync(file).size > 4096) return null;
    return parseShared(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Written whole (a .part file renamed), 0600 in a 0700 folder, as the editor writes it. */
function writeShared(choice, file = sharedPath()) {
  if (!BUILT_IN.includes(choice.character)) return false;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const part = `${file}.${process.pid}.part`;
    fs.writeFileSync(part, JSON.stringify({ v: 1, character: choice.character, wake: !!choice.wake, at: choice.at, by: 'companion', name: MAYA }), { mode: 0o600 });
    fs.renameSync(part, file);
    return true;
  } catch {
    return false;
  }
}

/**
 * What a newer shared choice changes in the Companion's settings: the helper's look (its built-in file) and the wake
 * word on or off. Never the name it answers to, nor how: "Hey Maya" and "Maya" alone, always. Null when there is
 * nothing new. `optIn` (Linux for now, voice-linux.js wakeStartsOn): the editor's setup writes the wake word on with
 * any look chosen there, so its "on" is not taken; its "off", and the Companion's own choice, are.
 */
function adopt(settings, shared, { optIn = false } = {}) {
  if (!shared || shared.at <= (Number(settings.sharedSetupAt) || 0)) return null;
  if (optIn && shared.wake && shared.by !== 'companion') return { character: `${shared.character}.svg`, sharedSetupAt: shared.at };
  return { character: `${shared.character}.svg`, wakeWord: shared.wake, sharedSetupAt: shared.at };
}

/** The built-in id of the helper's look ("fox.svg" → "fox"), or null for a picture of your own. */
function builtInId(file) {
  const name = String(file || '').toLowerCase();
  const id = name.endsWith('.svg') ? name.slice(0, -4) : '';
  return BUILT_IN.includes(id) ? id : null;
}

/** Shown on launch until the person finished it once; the menu opens it again. */
const shouldShow = (settings) => !settings.setupDone;

/**
 * Windows' microphone switches (Settings → Privacy → Microphone): off for desktop apps when any of the device for
 * everyone (HKLM), for this user (HKCU) or for desktop apps (HKCU …\NonPackaged) says Deny. The same rule as the editor's
 * permission check (permissionCheck.ts WIN_CHECK). Read with reg.exe; nothing is changed.
 */
const MIC_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';
const MIC_KEYS = [`HKLM\\${MIC_KEY}`, `HKCU\\${MIC_KEY}`, `HKCU\\${MIC_KEY}\\NonPackaged`];

/** reg.exe's output for one key → its Value ("Allow", "Deny") or null. */
function regValue(out) {
  const m = /\bValue\s+REG_SZ\s+(\S+)/.exec(String(out || ''));
  return m ? m[1] : null;
}

function micState(values) {
  return values.includes('Deny') ? 'missing' : 'granted';
}

const MIC_PANE = 'ms-settings:privacy-microphone';
const EDITOR_SETUP = 'friedliver://friedliver.friedliver-agents/setup';

module.exports = { BUILT_IN, MAYA, sharedPath, parseShared, readShared, writeShared, adopt, builtInId, shouldShow, MIC_KEYS, regValue, micState, MIC_PANE, EDITOR_SETUP };
