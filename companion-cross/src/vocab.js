// What the Windows speech recognizer is told to expect, and how near-misses on app names are put right.
// All of it stays on this PC: the names come from the Start menu (the same .lnk shortcuts `system_apps` lists),
// the list is handed to the speech helper as a file in the app's own folder, and nothing is sent anywhere.
//
// System.Speech's dictation alone hears "open TextEdit" as "open text added". Two things help:
//   1. A grammar beside dictation (voice-win.js): a command word, then optionally an app name from this list,
//      then free dictation. The recognizer prefers it when the words fit it.
//   2. When the recognizer itself is unsure (confidence below CORRECT_BELOW), a run of 1–3 words right after a
//      command word ("open …", "switch to …", "in …") that sounds like an app name and is spelled close to it
//      is replaced with that name. Apps spoken in pieces ("note pad", "text edit") get their own spelling back.
const fs = require('fs');
const path = require('path');

/** Words that start a request, or say where it goes; an app name is looked for right after these. */
const LEADS = ['open', 'launch', 'start', 'run', 'switch to', 'go to', 'close', 'quit', 'focus', 'show', 'use', 'in', 'into', 'on', 'from', 'with', 'using'];
/** Command words people say to FriedLiver; the grammar starts with one of them. */
const COMMANDS = [
  'open', 'launch', 'start', 'run', 'switch to', 'go to', 'close', 'quit', 'focus', 'show',
  'type', 'write', 'reply', 'reply to', 'send', 'save', 'stop', 'cancel', 'click', 'search', 'search for', 'find',
  'email', 'copy', 'paste', 'undo', 'scroll', 'select', 'delete', 'rename', 'move', 'create', 'make', 'new', 'read', 'check',
];
/** Apps people name often, here or on a Mac (instructions get written for both), beside the installed ones. */
const COMMON_APPS = [
  'Notepad', 'WordPad', 'Paint', 'Calculator', 'File Explorer', 'Explorer', 'Settings', 'Control Panel', 'Task Manager',
  'Command Prompt', 'PowerShell', 'Terminal', 'Windows Terminal', 'Snipping Tool', 'Photos', 'Mail', 'Calendar',
  'Outlook', 'Teams', 'Word', 'Excel', 'PowerPoint', 'OneNote', 'OneDrive', 'Edge', 'Microsoft Edge', 'Chrome',
  'Google Chrome', 'Firefox', 'Slack', 'Zoom', 'Spotify', 'Discord', 'WhatsApp', 'Telegram', 'Notion', 'Figma',
  'VS Code', 'Visual Studio Code', 'Visual Studio', 'GitHub Desktop', 'FriedLiver', 'Companion',
  'TextEdit', 'Finder', 'Safari', 'Notes', 'Preview', 'Messages', 'Reminders', 'Pages', 'Numbers', 'Keynote',
];
/** Start-menu entries that are not apps anyone opens by name. */
const NOT_APPS = /\b(uninstall|uninstaller|readme|read me|help|manual|documentation|website|web site|release notes|license|changelog|support|faq|on the web)\b/i;
const MAX_APPS = 300;

const letters = (s) => String(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');

/** A name the grammar can take: letters, digits, spaces and a little punctuation, 2–40 characters. */
function tidyName(raw) {
  const name = String(raw).replace(/\.lnk$/i, '').replace(/[™®©]/g, '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 40 || NOT_APPS.test(name)) return '';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .&+'-]*$/u.test(name) || !/\p{L}{2}/u.test(name)) return '';
  return name;
}

/** App names from shortcut file names: cleaned, without duplicates (by letters), at most MAX_APPS. */
function appNames(rawNames, max = MAX_APPS) {
  const seen = new Set();
  const out = [];
  for (const raw of rawNames) {
    const name = tidyName(raw);
    const key = letters(name);
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

/** The Start menu's shortcut names on this PC (all users and this user), as `system_apps` finds them. */
function startMenuApps(env = process.env) {
  const roots = [env.ProgramData || env.PROGRAMDATA, env.APPDATA].filter((d) => d && path.win32.isAbsolute(d))
    .map((d) => path.join(d, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  const names = [];
  for (const root of roots) {
    let entries;
    try { entries = fs.readdirSync(root, { recursive: true }); } catch { continue; }
    for (const rel of entries) {
      const rels = String(rel);
      if (/\.lnk$/i.test(rels) && rels.split(/[\\/]/).length <= 4) names.push(path.basename(rels));
      if (names.length >= 2000) break;
    }
  }
  return appNames(names);
}

/**
 * App names for whisper's prompt (whisper.js prompt, which takes the first that fit): the installed apps people name
 * often first, in COMMON_APPS' order, then the other installed ones. Apps that are not installed are left out.
 */
function hintApps(installed = []) {
  const have = new Map(appNames(installed).map((n) => [letters(n), n]));
  const common = COMMON_APPS.map((n) => have.get(letters(n))).filter(Boolean);
  return [...new Set([...common, ...have.values()])];
}

/** What the speech helper is told: the installed apps first, then the common ones; and the command words. */
function vocabulary(installed = []) {
  return { apps: appNames([...installed, ...COMMON_APPS]), commands: [...COMMANDS] };
}

/** The ways a name may be said: as written, and in its pieces ("TextEdit" → "Text Edit", "VS Code" → "V S Code"). */
function spokenForms(name) {
  const split = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  return [...new Set([name, split])];
}

/** The helper's vocabulary file: one `app` or `command` a line, tab-separated, nothing else in it. */
function vocabFile(vocab) {
  const lines = [];
  for (const a of vocab.apps) for (const s of spokenForms(a)) lines.push(`app\t${s}`);
  for (const c of vocab.commands) lines.push(`command\t${c}`);
  return lines.join('\n') + '\n';
}

// ---- Near-miss correction ----

/** A rough sound key: consonant shapes, vowels dropped after the first letter, repeats once ("text added" ≈ "TextEdit"). */
function soundKey(text) {
  let s = letters(text).replace(/[0-9]/g, '');
  if (!s) return '';
  s = s.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks')
    .replace(/z/g, 's').replace(/d/g, 't').replace(/b/g, 'p').replace(/g/g, 'k').replace(/v/g, 'f');
  const first = s[0];
  const rest = s.slice(1).replace(/[aeiouyhw]/g, '');
  return (first + rest).replace(/(.)\1+/g, '$1');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/**
 * How well `heard` (1–3 words) stands for the app `name`: 1 for the same letters, less for a near-miss, 0 for none.
 * A near-miss must sound the same (soundKey) and be spelled at most half different, or be spelled at most a
 * fifth different; names under four letters only ever match exactly.
 */
function nameMatch(heard, name) {
  const h = letters(heard);
  const n = letters(name);
  if (!h || !n) return 0;
  if (h === n) return 1;
  if (n.length < 4 || h.length < n.length * 0.6 || h.length > n.length * 1.5) return 0;
  const d = levenshtein(h, n) / Math.max(h.length, n.length);
  if (d <= 0.2) return 1 - d;
  if (d <= 0.5 && soundKey(heard) === soundKey(name)) return 0.9 - d;
  return 0;
}

/** Below this the recognizer was unsure, and near-misses on app names are corrected. */
const CORRECT_BELOW = 0.8;

/**
 * The transcript with app names put right: a run of 1–3 words right after a lead word ("open", "switch to",
 * "in"…) that is an app name said in pieces, or — when `confidence` is below CORRECT_BELOW, or unknown — a
 * near-miss of one. Everything else is left as it was heard.
 */
function correctAppNames(text, apps, confidence) {
  const unsure = !(typeof confidence === 'number' && confidence >= CORRECT_BELOW);
  const tokens = [...String(text).matchAll(/\S+/g)].map((m) => ({ word: m[0], at: m.index }));
  const bare = (w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const leadAt = new Set();
  for (let i = 0; i < tokens.length; i++) {
    for (const lead of LEADS) {
      const parts = lead.split(' ');
      if (parts.every((p, k) => tokens[i + k] && bare(tokens[i + k].word) === p)) leadAt.add(i + parts.length);
    }
  }
  const edits = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!leadAt.has(i)) continue;
    let best = null;
    for (let len = 1; len <= 3 && i + len <= tokens.length; len++) {
      const span = tokens.slice(i, i + len);
      // An app name does not run across a comma or a full stop.
      if (span.slice(0, -1).some((t) => /[,.;!?]$/.test(t.word))) break;
      const heard = span.map((t) => bare(t.word)).join(' ');
      for (const app of apps) {
        const score = nameMatch(heard, app);
        if (!score || (score < 1 && !unsure)) continue;
        if (score === 1 && letters(heard) === letters(app) && span.map((t) => t.word).join(' ').replace(/[,.;!?]+$/, '') === app) continue; // already right
        if (!best || score > best.score || (score === best.score && len > best.len)) best = { score, len, app };
      }
    }
    if (best) {
      const span = tokens.slice(i, i + best.len);
      const tailPunct = /[,.;!?]+$/.exec(span[span.length - 1].word)?.[0] ?? '';
      edits.push({ from: span[0].at, to: span[span.length - 1].at + span[span.length - 1].word.length, text: best.app + tailPunct });
      i += best.len - 1;
    }
  }
  let out = String(text);
  for (const e of edits.reverse()) out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}

module.exports = { LEADS, COMMANDS, COMMON_APPS, MAX_APPS, CORRECT_BELOW, tidyName, appNames, startMenuApps, hintApps, vocabulary, spokenForms, vocabFile, soundKey, levenshtein, nameMatch, correctAppNames };
