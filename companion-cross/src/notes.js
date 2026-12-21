// Meeting notes: "Take notes" listens to both sides of a call on this PC — the microphone ("You") and what the PC
// plays ("Others", Windows' loopback of the speakers) — turns them into text here, and when you stop, sends the
// text to FriedLiver, whose agent makes the notes; they are saved as a Markdown file with the transcript under them.
// The audio is never written anywhere and never leaves the PC: only text does. No Electron here: test/run.js
// checks it. See docs/VOICE.md, "Meeting notes".
const fs = require('fs');
const os = require('os');
const path = require('path');

/** The words of the one-time sheet before the first notes. */
const CONSENT = {
  title: 'Before you take notes of a call',
  text: "Others in the call can't see FriedLiver is listening. Many places require you to tell them. Tell them before you start.",
  ok: "I'll tell them",
  cancel: 'Cancel',
};
const CONSENT_VERSION = 1;

/** Whether the sheet must be shown first: until it was agreed to once (this version of it). */
function needsConsent(settings) { return !(settings && settings.notesConsent === CONSENT_VERSION); }

/**
 * Before notes start: the sheet, the first time only. `ask()` shows it and resolves true for "I'll tell them";
 * `agreed()` keeps that. Resolves whether notes may start: nothing listens before this says yes.
 */
async function consentGate(settings, ask, agreed) {
  if (!needsConsent(settings)) return true;
  if (!(await ask())) return false;
  agreed(CONSENT_VERSION);
  return true;
}

/** Whether notes work here, and why not. */
function support(platform = process.platform) {
  if (platform === 'win32') return { ok: true };
  if (platform === 'linux') return { ok: true }; // whisper hears both sides (notes-linux.js); main.js says when it is not ready
  return { ok: false, why: 'On a Mac, use the Mac Companion: it takes notes' };
}

const DEFAULT_SHORTCUT = 'Control+Alt+N';

/** The default folder: Documents\FriedLiver Notes. */
function defaultFolder(home = os.homedir()) { return path.join(home, 'Documents', 'FriedLiver Notes'); }

const letters = (s) => String(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).filter(Boolean);
const AROUND = new Set(['um', 'uh', 'okay', 'ok', 'please', 'now', 'hey', 'just', 'right']);

/** "Take notes", "stop taking notes", "notes so far", said on its own: 'start' | 'stop' | 'so-far' | null (as the editor reads it). */
function notesCommand(text) {
  const w = letters(text);
  while (w.length && AROUND.has(w[0])) w.shift();
  while (w.length && AROUND.has(w[w.length - 1])) w.pop();
  const said = w.join(' ');
  if (/^(start )?(taking|take|make) (meeting |the |some )?notes( of (this|the) (call|meeting))?$/.test(said)) return 'start';
  if (/^(stop|end|finish) (taking |making )?(the )?(meeting )?notes$/.test(said)) return 'stop';
  if (/^(show |make |give me )?(the )?notes so far$/.test(said)) return 'so-far';
  return null;
}

const two = (n) => String(n).padStart(2, '0');
/** "12:34" (or "1:02:05") of a stretch of time. */
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}
/** What the indicator says. */
function indicator(ms) { return `Taking notes · ${clock(ms)}`; }

const MAX_TEXT = 4000;
const clean = (t) => String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT); // eslint-disable-line no-control-regex

/**
 * The call so far, as text: what each side said, with when (from the start). The helper hears the two sides
 * separately — the microphone is "you", the PC's own sound is "others" — so each piece is labelled by where it
 * came from, not guessed.
 */
class Transcript {
  constructor(startedAt) {
    this.started = startedAt;
    this.segments = [];
    this.live = { you: '', others: '' };
  }
  /**
   * A finished piece from one side. Empty or repeated pieces are not kept. Without headphones the microphone
   * also hears the speakers: words on "you" that match what "others" said moments before or after are that
   * echo, and only the "others" piece is kept.
   */
  add(who, text, at) {
    if (who !== 'you' && who !== 'others') return false;
    const t = clean(text);
    this.live[who] = '';
    if (!t) return false;
    const when = Math.max(0, Math.round(at - this.started));
    const last = [...this.segments].reverse().find((g) => g.who === who);
    if (last && last.text === t && when - last.at < 3000) return false;
    const near = (g) => Math.abs(g.at - when) <= ECHO_MS && similar(g.text, t);
    if (who === 'you' && this.segments.some((g) => g.who === 'others' && near(g))) return false;
    if (who === 'others') this.segments = this.segments.filter((g) => !(g.who === 'you' && near(g)));
    this.segments.push({ who, at: when, text: t });
    if (this.segments.length > 20_000) this.segments.shift();
    return true;
  }
  /** Words still being heard on one side. */
  hear(who, text) { if (who === 'you' || who === 'others') this.live[who] = clean(text); }
  /** In time order. */
  ordered() { return [...this.segments].sort((a, b) => a.at - b.at); }
  get empty() { return this.segments.length === 0; }
}

/** How far apart a piece and its echo may be. */
const ECHO_MS = 6000;
const wordSet = (t) => new Set(letters(t));
/** Mostly the same words (the recognizer hears an echo a little differently). */
function similar(a, b) {
  const x = wordSet(a), y = wordSet(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.max(x.size, y.size) >= 0.6;
}

/** "[00:12] You: …" lines. */
function transcriptLines(segments) {
  return [...segments].sort((a, b) => a.at - b.at).map((g) => `[${clock(g.at)}] ${g.who === 'you' ? 'You' : 'Others'}: ${g.text}`);
}

/** "2026-12-15 14.05" — a colon is not allowed in a Windows file name. */
function stamp(date) { return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}.${two(date.getMinutes())}`; }
/** `Meeting notes – 2026-12-15 14.05.md` */
function fileName(date) { return `Meeting notes – ${stamp(date)}.md`; }
/** That name, or "… (2).md" and on when it is taken. */
function freeName(dir, name, exists = (p) => fs.existsSync(p)) {
  if (!exists(path.join(dir, name))) return name;
  const base = name.replace(/\.md$/, '');
  for (let i = 2; i < 1000; i++) { const n = `${base} (${i}).md`; if (!exists(path.join(dir, n))) return n; }
  return `${base} ${Date.now()}.md`;
}

/** Markdown text can't close the <details> block or start HTML of its own in the transcript. */
const safe = (t) => t.replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The file: the agent's notes (or, while they are not made yet, why not), then the transcript in a section
 * that is folded away.
 */
function markdown({ notes, segments, started, ended, waiting }) {
  const title = `# Meeting notes – ${stamp(new Date(started))}`;
  const length = `${clock(Math.max(0, (ended || started) - started))} long`;
  const body = notes ? notes.trim() : `_${waiting || 'The notes are not made yet.'}_`;
  const lines = transcriptLines(segments);
  return [
    title, '', `_${length} · made on this computer by FriedLiver; the audio was not kept._`, '', body, '',
    '<details>', `<summary>Transcript (${lines.length} ${lines.length === 1 ? 'piece' : 'pieces'})</summary>`, '',
    ...(lines.length ? lines.map((l) => `${safe(l)}  `) : ['_Nothing was heard._']), '', '</details>', '',
  ].join('\n');
}

/**
 * Calls whose notes are not made yet (FriedLiver was not open): their text, kept in the app's folder until the
 * editor answers. Text only — there is no audio to keep.
 */
class Pending {
  constructor(dir) { this.dir = dir; }
  file(id) { return path.join(this.dir, `${id.replace(/[^A-Za-z0-9_-]/g, '')}.json`); }
  save(call) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file(call.id), JSON.stringify(call), { mode: 0o600 });
  }
  all() {
    let names;
    try { names = fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')).slice(0, 50); } catch { return []; }
    const out = [];
    for (const n of names) {
      try {
        const c = JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8'));
        if (c && typeof c.id === 'string' && Array.isArray(c.segments) && typeof c.path === 'string') out.push(c);
      } catch { /* a broken one is skipped */ }
    }
    return out.sort((a, b) => a.started - b.started);
  }
  done(id) { try { fs.rmSync(this.file(id), { force: true }); } catch { /* gone */ } }
}

/** Ids for calls: unique enough, and fit the editor's protocol. */
function callId(now = Date.now(), rand = Math.random) { return `n${now.toString(36)}${Math.floor(rand() * 36 ** 4).toString(36)}`; }

/** Audio file kinds — CI checks none of them appear while notes are taken. */
const AUDIO = /\.(wav|wave|aif|aiff|aifc|caf|m4a|mp3|flac|ogg|opus|pcm|raw|wma|webm)$/i;

module.exports = { ECHO_MS, similar, CONSENT, CONSENT_VERSION, needsConsent, consentGate, support, DEFAULT_SHORTCUT, defaultFolder, notesCommand, clock, indicator, Transcript, transcriptLines, stamp, fileName, freeName, markdown, Pending, callId, AUDIO };
