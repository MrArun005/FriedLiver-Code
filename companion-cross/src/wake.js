// The wake word: "Hey <name>" starts listening as holding the shortcut does, with a name the person chooses
// ("Hey FriedLiver" by default; "Hey Thor", "Hey IronMan" — any name of one to three words). Off until turned on in
// Settings › Wake Word. Heard on this computer only (voice-win.js: a grammar of just "hey <name>" on Windows' own
// recognizer); while it listens the character shows "Listening for “Hey Thor”" and a mic. No Electron here: the
// matching is tested by test/run.js, and the same rules are CompanionCore's Wake.swift on the Mac.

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

/** What the person says: "Hey Thor". */
function wakePhrase(name) {
  return `Hey ${cleanName(name)}`;
}

/** What the status shows while it listens. */
function listeningLine(name) {
  return `Listening for “${wakePhrase(name)}”`;
}

const fold = (s) => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
const words = (s) => fold(s).split(/[^\p{L}\p{N}']+/u).filter(Boolean);

/**
 * Where "hey <name>" is in what was heard (the last time it was said), and what came after it: the request when it
 * was said in one breath ("Hey Thor, open Notepad" → "open Notepad"). Null when the wake phrase is not there.
 * Matched on words, any case and punctuation; the name may come in its spaced or joined form.
 */
function matchWake(text, name) {
  const heard = String(text == null ? '' : text);
  const tokens = [];
  const re = /[\p{L}\p{N}']+/gu;
  for (let m = re.exec(heard); m; m = re.exec(heard)) tokens.push({ word: fold(m[0]), end: m.index + m[0].length });
  const forms = nameForms(name).map(words).filter((f) => f.length);
  let found = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!GREETINGS.includes(tokens[i].word)) continue;
    for (const f of forms) {
      if (f.every((w, k) => tokens[i + 1 + k]?.word === w)) found = { at: i, end: tokens[i + f.length].end };
    }
  }
  if (!found) return null;
  const rest = heard.slice(found.end).replace(/^[\s,.!?;:—–-]+/u, '').trim();
  return { rest };
}

module.exports = { DEFAULT_NAME, GREETINGS, cleanName, nameForms, wakePhrase, listeningLine, matchWake };
