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

/**
 * Which of several names was said after a greeting ("Hey Pilot, …" with names Thor, Pilot, Scout), the last time one
 * was, and what came after it: { name, rest }, or null. The Companion's own name and the editor's named agents
 * (docs/WORKFORCE.md) all wake it; the longest name wins where two start the same ("Max" and "Max Two").
 */
function matchWakeAny(text, names) {
  let best = null;
  const heard = String(text == null ? '' : text);
  for (const name of [...new Set((names || []).map(cleanName))].sort((a, b) => b.length - a.length)) {
    const m = matchWake(heard, name);
    if (!m) continue;
    const at = heard.length - m.rest.length;
    if (!best || at > best.at) best = { name, rest: m.rest, at };
  }
  return best && { name: best.name, rest: best.rest };
}

/**
 * The name it answers to: the person's own name for it when they set one (an override), else the chosen character's
 * name ("Thor" for thor.svg), else FriedLiver. Clearing the override follows the character again.
 */
function effectiveName(override, characterName) {
  const own = String(override == null ? '' : override).trim();
  if (own) return cleanName(own);
  return cleanName(characterName);
}

/** A name too short for a recognizer to tell apart reliably (under 3 letters): what to say, or ''. */
function nameWarning(name) {
  const letters = (cleanName(name).match(/\p{L}/gu) || []).length;
  return letters < 3 ? `“${cleanName(name)}” is short for a wake word and may be missed or heard by mistake; set a longer name under Wake Word › Name.` : '';
}

module.exports = { matchWakeAny, effectiveName, nameWarning, DEFAULT_NAME, GREETINGS, cleanName, nameForms, wakePhrase, listeningLine, matchWake };
