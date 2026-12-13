// Reaching into other apps, as plain logic (tested on its own): the apps you connected, shortcuts as each
// system's key-sender wants them, and the list of open windows as the system reports it.

const MAX_CONNECTIONS = 12;
// What is pressed after the prompt is pasted.
const SUBMITS = { enter: 'Enter', 'ctrl+enter': 'Ctrl Enter', none: 'Nothing (I send it myself)' };

/** The apps the character is connected to, each once, in the order you made them. */
class Connections {
  constructor(saved) {
    this.all = [];
    for (const c of Array.isArray(saved) ? saved : []) this.add(c);
  }
  add(c) {
    if (!c || typeof c.key !== 'string' || !c.key || this.all.length >= MAX_CONNECTIONS || this.get(c.key)) return false;
    this.all.push({
      key: c.key,
      name: typeof c.name === 'string' && c.name ? c.name.slice(0, 60) : c.key,
      focusKeys: typeof c.focusKeys === 'string' && parseCombo(c.focusKeys) ? c.focusKeys : '',
      // The app's own paste shortcut when it is not Ctrl+V: a terminal's Ctrl+Shift+V or Shift+Insert. Empty for Ctrl+V.
      pasteKeys: typeof c.pasteKeys === 'string' && parseCombo(c.pasteKeys) ? c.pasteKeys : '',
      submit: Object.prototype.hasOwnProperty.call(SUBMITS, c.submit) ? c.submit : 'enter',
    });
    return true;
  }
  get(key) { return this.all.find((c) => c.key === key) || null; }
  remove(key) { this.all = this.all.filter((c) => c.key !== key); }
  /** Changes a connection's settings; a shortcut it cannot read is refused. Returns whether it was changed. */
  update(key, change) {
    const c = this.get(key);
    if (!c) return false;
    if (change.submit !== undefined) { if (!Object.prototype.hasOwnProperty.call(SUBMITS, change.submit)) return false; c.submit = change.submit; }
    for (const field of ['focusKeys', 'pasteKeys']) {
      if (change[field] === undefined) continue;
      const keys = String(change[field]).trim();
      if (keys && !parseCombo(keys)) return false;
      c[field] = keys;
    }
    return true;
  }
  toJSON() { return this.all; }
}

const NAMED = new Set(['enter', 'tab', 'space', 'esc', 'backspace', 'delete', 'insert', 'home', 'end', 'up', 'down', 'left', 'right', ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`)]);
const ALIASES = { return: 'enter', escape: 'esc', ins: 'insert', cmd: 'ctrl', command: 'ctrl', control: 'ctrl', option: 'alt', opt: 'alt', del: 'delete' };

/** A shortcut as you would write it ("ctrl+shift+l", "Ctrl + Enter") → { key, ctrl, shift, alt }; null when it names no key. */
function parseCombo(text) {
  const parts = String(text || '').toLowerCase().split(/[+\s]+/).filter(Boolean).map((p) => ALIASES[p] || p);
  const combo = { key: '', ctrl: false, shift: false, alt: false };
  for (const part of parts) {
    if (part === 'ctrl' || part === 'shift' || part === 'alt') combo[part] = true;
    else if (!combo.key && (NAMED.has(part) || /^[a-z0-9]$/.test(part) || /^[`\-=[\];',./\\]$/.test(part))) combo.key = part;
    else return null; // two keys, or one it does not know
  }
  return combo.key ? combo : null;
}

/** The shortcut for Windows' SendKeys: ^ is Ctrl, + is Shift, % is Alt; named keys go in braces. */
function toSendKeys(combo) {
  const named = { enter: '{ENTER}', tab: '{TAB}', space: ' ', esc: '{ESC}', backspace: '{BACKSPACE}', delete: '{DELETE}', insert: '{INSERT}', home: '{HOME}', end: '{END}', up: '{UP}', down: '{DOWN}', left: '{LEFT}', right: '{RIGHT}' };
  let key = named[combo.key] || (/^f\d+$/.test(combo.key) ? `{${combo.key.toUpperCase()}}` : combo.key);
  if (/^[+^%~(){}[\]]$/.test(key)) key = `{${key}}`; // characters SendKeys reads as commands
  return `${combo.ctrl ? '^' : ''}${combo.shift ? '+' : ''}${combo.alt ? '%' : ''}${key}`;
}

/** The shortcut for xdotool on Linux: "ctrl+shift+l", with its own names for the keys. */
function toXdotool(combo) {
  const named = { enter: 'Return', tab: 'Tab', space: 'space', esc: 'Escape', backspace: 'BackSpace', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End', up: 'Up', down: 'Down', left: 'Left', right: 'Right',
    '`': 'grave', '-': 'minus', '=': 'equal', '[': 'bracketleft', ']': 'bracketright', ';': 'semicolon', "'": 'apostrophe', ',': 'comma', '.': 'period', '/': 'slash', '\\': 'backslash' };
  const key = named[combo.key] || (/^f\d+$/.test(combo.key) ? combo.key.toUpperCase() : combo.key);
  return [combo.ctrl && 'ctrl', combo.shift && 'shift', combo.alt && 'alt', key].filter(Boolean).join('+');
}

/** The key pressed to send, as a combo; null for "nothing". */
/**
 * The paste shortcut a newly connected app starts with. On Linux a terminal does not paste with Ctrl+V:
 * Ctrl+Shift+V in most, Shift+Insert in xterm. Everything else, and every app on Windows, starts with Ctrl+V ('').
 */
function defaultPaste(appKey, platform) {
  if (platform !== 'linux') return '';
  const key = String(appKey).toLowerCase();
  if (/xterm|rxvt/.test(key)) return 'shift+insert';
  return /term|konsole|kitty|alacritty|tilix|wezterm|foot|ghostty|claude-code/.test(key) ? 'ctrl+shift+v' : '';
}

/** The paste shortcut of a connection: its own, or Ctrl+V. */
function pasteCombo(connection) { return parseCombo(connection && connection.pasteKeys) || { key: 'v', ctrl: true, shift: false, alt: false }; }

function submitCombo(submit) { return submit === 'none' ? null : parseCombo(submit === 'ctrl+enter' ? 'ctrl+enter' : 'enter'); }

/**
 * The open windows, from what the system's lister printed: one JSON array of { id, pid, app, title }.
 * `app` is what tells apps apart (the program's name on Windows, the window class on Linux). Our own
 * windows (`ownPid`) are left out, and anything that is not a window with a title.
 */
function parseWindows(text, ownPid) {
  let list;
  try { list = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(list)) list = list && typeof list === 'object' ? [list] : []; // PowerShell prints one window as a bare object
  const out = [];
  for (const w of list.slice(0, 200)) {
    if (!w || typeof w.title !== 'string' || !w.title.trim() || typeof w.app !== 'string' || !w.app) continue;
    const id = String(w.id || ''), pid = Number(w.pid);
    if (!/^(0x[0-9a-f]+|\d+)$/i.test(id) || pid === ownPid) continue;
    out.push({ id, pid, app: w.app.toLowerCase(), name: typeof w.label === 'string' && w.label.trim() ? w.label.trim() : w.app, title: w.title.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200) }); // eslint-disable-line no-control-regex
  }
  return out;
}

/** The apps that have windows open, each once, by name: what "Connect an Open App" offers. */
function openApps(windows) {
  const by = new Map();
  for (const w of windows) {
    if (!by.has(w.app)) by.set(w.app, { key: w.app, name: prettyName(w.name), count: 0 });
    by.get(w.app).count++;
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** "antigravity.exe" → "Antigravity"; "agent-chat" → "Agent Chat". */
function prettyName(app) {
  return String(app).replace(/\.exe$/i, '').split(/[-_.\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || String(app);
}

/** Names for a list: each window by its title, cut short; the same title twice told apart. */
function windowLabels(windows, max = 48) {
  const seen = new Map();
  return windows.map((w) => {
    const flat = w.title.split(/\s+/).filter(Boolean).join(' ');
    const base = flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
    seen.set(base, (seen.get(base) || 0) + 1);
    return seen.get(base) === 1 ? base : `${base} (${seen.get(base)})`;
  });
}

/** A prompt as it is sent: edges trimmed; null when there is nothing to send, or it is too long to be a prompt. */
function cleanPrompt(text) {
  const t = String(text || '').trim();
  return !t || Buffer.byteLength(t, 'utf8') > 50_000 ? null : t;
}

module.exports = { Connections, SUBMITS, MAX_CONNECTIONS, parseCombo, toSendKeys, toXdotool, submitCombo, pasteCombo, defaultPaste, parseWindows, openApps, prettyName, windowLabels, cleanPrompt };
