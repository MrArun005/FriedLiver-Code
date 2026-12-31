// The wake word on Linux: "Hey Maya", or "Maya" as the first thing said, heard by whisper.cpp, since Linux has no
// speech recognizer of its own to listen for a name (Windows uses System.Speech, voice-win.js; the Mac its own,
// companion-app). While the wake word is on and not muted, the microphone stays open (voice-linux.js LinuxMic) and its
// sound goes through the same endpointing as a request (vad.js). Each stretch of speech that ends in a short stretch of
// quiet, or its first 3 s while it goes on, is transcribed alone by whisper (short audio, so whisper's encoder looks
// at little: whisper.audioContext) and matched as on Windows and the Mac (wake.matchWakeAny: the name first, or after
// "hey"; "I told Maya" and "Mayan ruins" do not wake her; a repeated name is taken once). Heard: the same `wake` event
// Windows' helper sends, with where in the microphone's sound the request starts (micMs), so WhisperListener hears
// the request from there (its ring of the last 8 s): the whole stretch again when words came after the name ("Maya,
// open Notes" is not said twice; the name is taken off the front, voice-win.js stripWake), else from where the name
// ended. Not heard: the sound is dropped at once. In memory only: nothing is written, nothing leaves the computer.
// Cost guards: stretches under 250 ms are not transcribed, at most the first 3 s of one is, one whisper at a time
// (a stretch that ends while one runs is dropped), none while Maya speaks or in the orb's quiet after a stop.
// Pure (whisper and the clock are passed in): test/wake-linux.js checks it; CI's voice bench runs it with whisper.
const vad = require('./vad');
const wake = require('./wake');
const { opensRequest } = require('./followUp');

const BYTES_PER_MS = 32; // 16 kHz mono 16-bit
/** What the endpointing counts as one stretch of speech: it ends after this much quiet (longer than a request's 300 ms, so a short pause inside a sentence does not start a new one, where "Maya" would count as said first). */
const PAUSE_MS = 500;
// Leave space for a breath after a short greeting. Whisper has little context
// to score an isolated name. Longer sentences keep the usual endpoint.
const GREETING_PAUSE_MS = 750;
/** Shorter than this, a stretch cannot hold "Maya" (a cough, a click): not transcribed. A first value, not measured. */
const MIN_MS = 250;
/** Only the first this much of a stretch is transcribed: the name comes first, or it does not count. */
const MAX_MS = 3000;
/** A stretch with no pause in it this long is the room's own sound (a fan, music): the quiet is measured again from it. */
const NOISE_MS = 10_000;
/** After a wake, nothing else wakes her this long (the request is being heard). */
const HOLD_MS = 2000;
/** whisper's threads for the wake word: at most half the computer's cores, at most 4, so it never takes them all. */
const threads = (cpus = require('os').cpus().length) => Math.max(1, Math.min(4, Math.floor(cpus / 2)));

const fold = (s) => String(s).normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
const WORD = /[\p{L}\p{N}']+/gu;

/**
 * The words whisper is told came before: the wake phrase for each name ("Hey Maya."), as a request's prompt ends
 * (whisper.prompt), so it spells hers as written. Not the bare name: on CI's spoken clips (Piper's ljspeech voice) whisper
 * base.en heard "Hey Meyer, open notes", "Myr. Scroll down" and "I told Meyer" with "Maya." before them, and "Hey Maya",
 * "Maya, Maya, scroll down" and "I told Maya" with "Hey Maya." (whisper-cli v1.9.6, each stretch as WakeSpotter cuts it).
 * With a request in it, then the phrase alone: on 30 spoken "Hey Maya" clips (5 requests, 6 speeds, one Piper voice,
 * 2026-12-22) it woke her 24 times against 17 with "Hey Maya." only, and as often on the 27 others (sentences, noise).
 */
function wakePrompt(names) {
  const kept = [...new Set((names || []).map(wake.cleanName))].filter((n) => /^[\p{L}\p{N} .'-]{1,24}$/u.test(n)).slice(0, 3);
  return kept.map((n) => `Hey ${n}, open Notes. Hey ${n}.`).join(' ');
}

/**
 * A variant for the bench to try against a bare "Maya.": each name alone, then with the greeting ("Maya. Hey Maya.").
 * With "Hey Maya." whisper base.en heard CI's clip of "Maya." alone as "Fire." on each of the voice bench's Linux runs
 * 50662978821, 50707896109, 50709149890 and 50775728823. Not what the app uses until the bench shows it helps a bare
 * "Maya." without costing the other clips (test/wake-linux-bench.js runs every clip with both and reports both).
 */
function wakePromptBare(names) {
  const kept = [...new Set((names || []).map(wake.cleanName))].filter((n) => /^[\p{L}\p{N} .'-]{1,24}$/u.test(n)).slice(0, 3);
  return kept.map((n) => `${n}. Hey ${n}.`).join(' ');
}

/**
 * The words before a second look: with the phrase said last (wakePrompt), whisper at times takes the "Hey Maya" it hears for
 * the one it was told of, and writes only what follows ("Open the text editor…": 10 of 120 voices, 2026-12-30). With a
 * request last it does not; it spells her name worse, so it is asked second.
 */
function wakePromptAgain(names) {
  return wakePrompt(names).replace(/ Hey [^,.]+\.$/, '');
}
/** That is suspected when nothing of the name was heard and whisper was less sure than this of its first word. */
const SWALLOWED = 0.8;

/**
 * "Hey" as whisper base.en wrote it on CI's Linux runner: "Pay Maya." and "Pay Maya. Open the text editor." for "Hey
 * Maya, open the text editor and type hello" (run 50911116529, every play of that clip), and "A Maya, open…" (run 52737654546; 4 of 60 clips of that voice). Only what was seen
 * is here.
 */
const MISHEARD = ['pay', 'a'];
/** Below this, whisper was not sure that it heard that word. */
const DOUBTED = 0.8;

/**
 * What whisper heard, { text, words }, with a misheard greeting put right ("Pay Maya. Open Notes." → "Hey Maya. Open
 * Notes."), or null when there is none. Only as the first word, with the name right after it and the name ending there
 * (a mark or nothing follows), so "Pay Maya back tomorrow" and "I'll pay Maya" stay as they are. The misheard word is
 * left out of `words`, so how sure whisper was is judged on the name (wakeConfidence): its sureness of the wrong word
 * says nothing about the right one.
 */
function mendGreeting({ text, words } = {}, names) {
  const heard = String(text || '').trim();
  const first = /^([\p{L}']+)[\s,.!?-]+/u.exec(heard);
  if (!first || !MISHEARD.includes(fold(first[1]))) return null;
  const after = heard.slice(first[0].length);
  const forms = (names || []).flatMap((n) => wake.nameForms(n)).map(fold);
  const lined = Array.isArray(words) && words.length && fold(words[0].word) === fold(first[1]);
  // No mark: only where whisper itself doubted the word and a request follows ("Pay Maya write a short note…", pay 0.40).
  const doubted = !!lined && words[0].p < DOUBTED;
  if (!forms.some((f) => { const rest = fold(after).startsWith(f) ? fold(after).slice(f.length) : null; return rest !== null && (/^\s*(?:[,.!?;:]|$)/.test(rest) || (doubted && /^\s/.test(rest) && opensRequest(rest.trim()))); })) return null;
  return { text: `Hey ${after}`, after, words: lined ? words.slice(1) : undefined };
}

/**
 * How sure whisper was of the wake phrase: the mean probability of its words (the greeting and the name, each word's
 * least sure token: whisper.fullResult), as Windows' helper takes the mean confidence of the name's words. `words`
 * are whisper's, `text` what it heard, `rest` what came after the name (wake.matchWakeAny). Undefined when whisper's
 * words do not line up with the text (then only High sensitivity takes "hey Maya", and the name alone never wakes
 * her: wake-controls.js).
 */
function wakeConfidence(words, text, rest, names) {
  const heard = String(text || '');
  const before = heard.slice(0, Math.max(0, heard.length - String(rest || '').length)).match(WORD) || [];
  if (!before.length || !Array.isArray(words) || words.length < before.length) return undefined;
  for (let i = 0; i < before.length; i++) if (fold(words[i].word) !== fold(before[i])) return undefined;
  const known = new Set([...wake.GREETINGS, ...(names || []).flatMap((n) => wake.nameForms(n)).flatMap((f) => fold(f).match(WORD) || [])]);
  const ps = [];
  for (let i = before.length - 1; i >= 0 && known.has(fold(before[i])); i--) ps.push(words[i].p);
  if (!ps.length || ps.some((p) => typeof p !== 'number' || !Number.isFinite(p))) return undefined;
  return ps.reduce((a, b) => a + b, 0) / ps.length;
}

/** Whether a request follows the name in the same breath, with a mark between ("Hey Maya, open Notes."): said to her. */
function calledOn(text, rest) {
  const heard = String(text || '');
  return !!rest && /[,.!?;:]\s*$/.test(heard.slice(0, heard.length - rest.length));
}

/** How sure whisper was of the least sure word of `rest`, the words after the name; 0 when that cannot be told. */
function leastSure(words, rest) {
  const n = (String(rest || '').match(WORD) || []).length;
  const last = Array.isArray(words) && n && words.length >= n ? words.slice(-n).map((w) => w.p) : [];
  return last.length && last.every((p) => typeof p === 'number' && Number.isFinite(p)) ? Math.min(...last) : 0;
}

/**
 * The name alone, run on into a word that tells about her or goes on a list, is not said to her: "Maya and ruins" (what
 * whisper made of "Mayan ruins", as sure as 0.9), "Maya is away", "Maya said so". After a mark ("Maya, is it raining?")
 * it is.
 */
const ABOUT_HER = /^(?:and|or|is|was|has|had|said|says|who|which|told|went|'s)\b/i;
function aboutHer(text, m) {
  if (!m || !m.bare || !ABOUT_HER.test(m.rest)) return false;
  const heard = String(text);
  return /[\p{L}\p{N}]\s+$/u.test(heard.slice(0, heard.length - m.rest.length));
}

/**
 * "Hey, my order arrived" is "Hey Maya order arrived." to a whisper that was told to expect "Hey Maya" (32 of 192 spoken
 * sentences without her name woke her). Heard once more without being told, it writes what was said: "Hey, my order
 * arrived.", "Hey, may I ask …", "Hey, Mia, …"; and "Hey Meyer", "Pay mire" for her name (docs/VOICE.md). So a name with
 * more words after it that do not begin as a request does is heard a second time, and these are not her name.
 */
function anotherWord(plain) {
  const w = (String(plain || '').match(WORD) || []).map(fold);
  return /^(?:my|may|mia)$/.test(w[wake.GREETINGS.includes(w[0]) ? 1 : 0] || '') || w[0] === 'himia';
}

/**
 * Listens for the name in the microphone's sound. push(pcm, at) with each piece as it comes (16 kHz mono 16-bit, `at`
 * its byte offset since the microphone opened); start() / stop(). transcribe(pcm, promptText) resolves whisper's
 * { text, words } (whisper.transcribe with full); prompt(names) is what whisper is told came before (wakePrompt).
 * allowed(): false while she must not wake (Maya speaking, the
 * quiet after a stop). onWake(event) gets { kind: 'wake', heard, confidence, micMs, endMs }; onFailure(err) a
 * whisper that failed. When the whole stretch was heard with words after the name, the event has them too: `rest`,
 * `restSure` (leastSure) and `spokeUntilMs` (where the speech ended), so the request need not be transcribed again.
 * `stats` counts what happened to each stretch, for the tests and the bench.
 */
class WakeSpotter {
  constructor({ transcribe, names = () => [wake.MAYA], bare = () => true, allowed = () => true, onWake = () => {}, onFailure = () => {}, now = Date.now, pauseMs, minMs = MIN_MS, maxMs = MAX_MS, noiseMs = NOISE_MS, holdMs = HOLD_MS, minRms = 300, prompt = wakePrompt, promptAgain = wakePromptAgain } = {}) {
    Object.assign(this, { transcribe, names, bare, allowed, onWake, onFailure, now, pauseMs, minMs, maxMs, noiseMs, holdMs, minRms, prompt, promptAgain });
    this.on = false;
    this.ep = null;
    this.base = 0; // the byte offset of the endpointer's first sample
    this.seg = null; // { startMs, allowed, judged, quietest }
    this.floor = null; // the room's quiet, carried from one stretch to the next
    this.busy = false;
    this.gen = 0;
    this.lastWake = -Infinity;
    this.stats = { stretches: 0, short: 0, busy: 0, held: 0, transcribed: 0, wakes: 0, notWake: 0, failed: 0, again: 0 };
  }

  start() { if (this.on) return; this.on = true; this.reset(); }
  stop() { this.on = false; this.gen++; this.reset(); }
  /** Forgets the sound so far (the microphone closed, or it starts again). */
  reset() { if (this.ep) this.ep.clear(); this.ep = null; this.seg = null; }

  push(pcm, at) {
    if (!this.on || !pcm || !pcm.length) return;
    if (!this.ep) {
      this.ep = new vad.Endpointer({ pauseMs: this.pauseMs ?? GREETING_PAUSE_MS, endMs: 3_600_000, minRms: this.minRms });
      if (this.floor != null) this.ep.floor = this.floor;
      this.base = at;
    }
    const ep = this.ep;
    for (const ev of ep.push(pcm)) {
      if (ev.type === 'start') this.seg = { startMs: ev.atMs, allowed: !!this.allowed(), judged: false, quietest: Infinity };
      else if (ev.type === 'pause') {
        if (this.seg && !this.seg.judged) this.judge(false);
        this.next(ep.floor);
        return;
      }
    }
    const seg = this.seg;
    if (!seg) return;
    if (this.pauseMs == null && ep.speechEndMs - seg.startMs >= 900) ep.pauseMs = PAUSE_MS;
    seg.quietest = Math.min(seg.quietest, vad.rms(pcm, 0, Math.floor(pcm.length / 2)));
    const long = ep.nowMs - seg.startMs;
    if (!seg.judged && long + 60 >= this.maxMs) this.judge(true);
    if (seg.judged) {
      // Judged and still going: its sound is not needed any more.
      ep.kept = [];
      ep.keptBytes = 0;
      if (long >= this.noiseMs) this.next(Math.max(ep.floor, seg.quietest));
    }
  }

  /** The stretch is over: the next one starts with a fresh endpointer and the room's quiet as measured. */
  next(floor) {
    this.floor = floor;
    this.reset();
  }

  /** One stretch, ended (or its first maxMs): transcribed when it may hold the name, else dropped. */
  judge(long) {
    const ep = this.ep;
    const seg = this.seg;
    seg.judged = true;
    this.stats.stretches++;
    // The speech began 3 frames (60 ms) before the endpointer said so (vad.js startFrames).
    const speechMs = long ? this.maxMs : ep.speechEndMs - seg.startMs + 60;
    if (speechMs < this.minMs) { this.stats.short++; return; }
    if (!seg.allowed || !this.allowed() || this.now() - this.lastWake < this.holdMs) { this.stats.held++; return; }
    if (this.busy) { this.stats.busy++; return; }
    const all = ep.audio();
    const startBytes = this.base + ep.samples * 2 - ep.keptBytes;
    const pcm = Buffer.from(all.subarray(0, Math.min(all.length, this.maxMs * BYTES_PER_MS)));
    const endBytes = startBytes + pcm.length;
    const spokeUntilMs = Math.round(this.base / BYTES_PER_MS + ep.speechEndMs);
    const gen = this.gen;
    const names = this.names();
    this.busy = true;
    this.stats.transcribed++;
    Promise.resolve()
      .then(() => this.transcribe(pcm, this.prompt(names)))
      .then((r) => {
        const first = r && Array.isArray(r.words) ? r.words[0] : null;
        if (gen !== this.gen || !this.on || !first || !(first.p < SWALLOWED)) return r;
        const forms = names.flatMap((n) => wake.nameForms(n)).map(fold);
        if (forms.some((f) => fold(r.text).includes(f))) return r;
        this.stats.again++;
        return this.transcribe(pcm, this.promptAgain(names));
      })
      .then(async (r) => {
        if (gen !== this.gen || !this.on) return;
        const said = String((r && r.text) || '').trim();
        const mended = mendGreeting(r || {}, names);
        const text = mended ? mended.text : said;
        const m = wake.matchWakeAny(text, names, !!this.bare());
        if (!m || aboutHer(text, m)) { this.stats.notWake++; return; }
        if (m.name === wake.MAYA && m.rest && !opensRequest(m.rest)) {
          const plain = await this.transcribe(pcm, '');
          if (gen !== this.gen || !this.on) return;
          if (anotherWord(plain && plain.text)) { this.stats.notWake++; return; }
        }
        if (!this.allowed()) { this.stats.held++; return; }
        // Words after the name: the request is heard from the start of the stretch (the name is taken off its front);
        // the name alone: from where it ended, so the quiet after it is not taken for the end of a request.
        const cut = Math.floor((m.rest ? startBytes : endBytes) / BYTES_PER_MS);
        this.lastWake = this.now();
        this.stats.wakes++;
        this.onWake({ kind: 'wake', heard: text, confidence: mended ? wakeConfidence(mended.words, mended.after, m.rest, names) : wakeConfidence(r.words, text, m.rest, names), called: calledOn(text, m.rest), micMs: cut, endMs: cut, ...(!long && m.rest ? { rest: m.rest, restSure: leastSure(r.words, m.rest), spokeUntilMs } : {}) });
      })
      .catch((err) => { if (gen === this.gen) { this.stats.failed++; this.onFailure(err); } })
      .finally(() => { pcm.fill(0); this.busy = false; });
  }
}

module.exports = { BYTES_PER_MS, PAUSE_MS, MIN_MS, MAX_MS, NOISE_MS, HOLD_MS, threads, wakePrompt, wakePromptBare, mendGreeting, wakePromptAgain, calledOn, wakeConfidence, leastSure, aboutHer, anotherWord, WakeSpotter };
