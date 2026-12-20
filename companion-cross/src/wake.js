// The wake word: "Hey Maya" starts listening as holding the shortcut does. The Companion answers to Maya only; the
// helper (the small character with the capture, copy and read tools) has a look, never a name you say. The editor's
// named agents ("Hey Pilot", docs/WORKFORCE.md) wake it too. Off until turned on in Settings › Wake Word. Heard on
// this computer only (voice-win.js: a grammar of just "hey <name>" on Windows' own recognizer); while it listens the
// orb shows "Listening for “Hey Maya”". No Electron here: the matching is tested by test/run.js, and the same rules
// are CompanionCore's Wake.swift on the Mac.

/** The one name the Companion answers to (the editor's firstRun.ts MAYA, the Mac's FirstRun.maya). */
const MAYA = 'Maya';
/** What a name that cannot be used (empty, too long, no letters) is cleaned to: an agent's name, say. */
const DEFAULT_NAME = 'FriedLiver';
/** The greetings that count: what a recognizer makes of "hey" said quickly too. */
const GREETINGS = ['hey', 'hi', 'hay', 'okay', 'ok'];

/** The name as kept: letters, digits, spaces, an apostrophe or hyphen; 1–30 characters, at most three words; else the default. */
function cleanName(name) {
  const flat = String(name == null ? '' : name).normalize('NFC').replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!flat || flat.length > 30 || flat.split(' ').length > 3 || !/\p{L}/u.test(flat)) return DEFAULT_NAME;
  return flat;
}

/** "FriedLiver" is also said "Fried Liver", "IronMan" "Iron Man": the ways a recognizer may spell the name. */
function nameForms(name) {
  const n = cleanName(name);
  const spaced = n.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
  const joined = n.replace(/[\s-]+/g, '');
  return [...new Set([n, spaced, joined, n.replace(/-/g, ' ')].map((f) => f.trim()).filter(Boolean))];
}

/** What the person says: "Hey Maya", or just "Maya" when the name alone wakes it (Wake Word › Name Alone). */
function wakePhrase(name, bare = false) {
  return bare ? cleanName(name) : `Hey ${cleanName(name)}`;
}

/** What the status shows while it listens. */
function listeningLine(name, bare = false) {
  return `Listening for “${wakePhrase(name, bare)}”`;
}

/**
 * Whether a name may wake it alone, without "hey": at least 4 letters, so a short word said in passing ("Max",
 * "Ana") does not wake it. Shorter names still wake with the greeting.
 */
function bareAllowed(name) {
  return (cleanName(name).match(/\p{L}/gu) || []).length >= 4;
}

const fold = (s) => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
const words = (s) => fold(s).split(/[^\p{L}\p{N}']+/u).filter(Boolean);

/**
 * Where "hey <name>" is in what was heard (the last time it was said), and what came after it: the request when it
 * was said in one breath ("Hey Thor, open Notepad" → "open Notepad"). Null when the wake phrase is not there.
 * Matched on words, any case and punctuation; the name may come in its spaced or joined form.
 * With bare (the name alone wakes it), the name as the first words heard counts too ("Maya, open Notepad"), never a
 * name in the middle of a sentence ("I told Maya"); a greeting before it still counts, and wins. The name said again
 * right after ("Maya, Maya, open Notes", "Hey Maya, hey Maya"), with or without a greeting, wakes it once: the request
 * is what follows the last of them, "" for the name alone. { rest }, with bare: true for the name alone.
 */
function matchWake(text, name, bare = false) {
  const heard = String(text == null ? '' : text);
  const tokens = [];
  const re = /[\p{L}\p{N}']+/gu;
  for (let m = re.exec(heard); m; m = re.exec(heard)) tokens.push({ word: fold(m[0]), end: m.index + m[0].length });
  const forms = nameForms(name).map(words).filter((f) => f.length);
  /** The name's words from token at, or 0 when they are not there. */
  const nameAt = (at) => (forms.find((f) => f.every((w, k) => tokens[at + k]?.word === w)) || []).length;
  let found = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!GREETINGS.includes(tokens[i].word)) continue;
    const n = nameAt(i + 1);
    if (n) found = { at: i, next: i + 1 + n };
  }
  if (!found && bare && bareAllowed(name)) {
    const n = nameAt(0);
    if (n) found = { at: 0, next: n, bare: true };
  }
  if (!found) return null;
  // The name again, at once (a greeting before it or not): taken with the first.
  for (;;) {
    const greeted = GREETINGS.includes(tokens[found.next]?.word) ? 1 : 0;
    const n = nameAt(found.next + greeted);
    if (!n) break;
    found.next += greeted + n;
  }
  const end = tokens[found.next - 1].end;
  const rest = heard.slice(end).replace(/^[\s,.!?;:—–-]+/u, '').trim();
  return found.bare ? { rest, bare: true } : { rest };
}

/**
 * Which of several names was said after a greeting ("Hey Pilot, …" with names Maya, Pilot, Scout), the last time one
 * was, and what came after it: { name, rest }, or null. The Companion's own name and the editor's named agents
 * (docs/WORKFORCE.md) all wake it; the longest name wins where two start the same ("Max" and "Max Two").
 */
function matchWakeAny(text, names, bare = false) {
  let best = null;
  const heard = String(text == null ? '' : text);
  for (const name of [...new Set((names || []).map(cleanName))].sort((a, b) => b.length - a.length)) {
    const m = matchWake(heard, name, bare);
    if (!m) continue;
    const at = heard.length - m.rest.length;
    if (!best || at > best.at) best = { name, rest: m.rest, at, bare: !!m.bare };
  }
  return best && (best.bare ? { name: best.name, rest: best.rest, bare: true } : { name: best.name, rest: best.rest });
}

module.exports = { matchWakeAny, MAYA, DEFAULT_NAME, GREETINGS, cleanName, nameForms, wakePhrase, listeningLine, matchWake, bareAllowed };
