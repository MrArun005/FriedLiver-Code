// The Companion's first launch (docs/SYSTEM-CONTROL.md, "First-run setup"): pick a character, whose name is the wake
// word, turn the wake word on, see the microphone's privacy switch (Windows), then go on in FriedLiver's own setup for
// the agent, app control and the try-it task. No Electron here: test/run.js checks it, and test/setup-win.js drives the
// real window on Windows.
//
// The character is shared with FriedLiver through ~/.friedliver/companion/setup.json (the editor's
// src/host/setupShare.ts and shared/firstRun.ts write and read the same file): the newer one wins. It names a built-in
// character and whether the wake word listens, nothing else; it can't approve anything, and the Companion says out loud
// what it listens for when it changes.
const fs = require('fs');
const os = require('os');
const path = require('path');

/** The characters that come with the Companion (src/characters, companion-app/Resources/characters). */
const BUILT_IN = ['bolt', 'fox', 'jas', 'owl', 'panda', 'skip', 'smash', 'thunder'];

const sharedPath = (home = os.homedir()) => path.join(home, '.friedliver', 'companion', 'setup.json');

/** The one name the setup offers to say instead of the character's (the editor's firstRun.ts MAYA). */
const MAYA = 'Maya';

/** The shared file, checked: a built-in character, a boolean, a time, and Maya's name or nothing; anything else is null. */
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
    fs.writeFileSync(part, JSON.stringify({ v: 1, character: choice.character, wake: !!choice.wake, at: choice.at, by: 'companion', ...(choice.name === MAYA ? { name: MAYA } : {}) }), { mode: 0o600 });
    fs.renameSync(part, file);
    return true;
  } catch {
    return false;
  }
}

/**
 * What a newer shared choice changes in the Companion's settings: the character (its built-in file), the wake word on
 * or off, and the wake word's name: Maya's (alone wakes it, with Fewer False Wakes on), or the character's again.
 * Null when there is nothing new.
 */
function adopt(settings, shared) {
  if (!shared || shared.at <= (Number(settings.sharedSetupAt) || 0)) return null;
  const maya = shared.name === MAYA ? { wakeName: MAYA, wakeBare: true, wakeStrict: true } : { wakeName: '' };
  return { character: `${shared.character}.svg`, wakeWord: shared.wake, ...maya, sharedSetupAt: shared.at };
}

/** The built-in id of a chosen character file ("fox.svg" → "fox"), or null for one of your own. */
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
