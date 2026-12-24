// "Stop" without her name: while Maya speaks or a task runs, a few words said on their own are heard with no wake word:
// stop and cancel, wait and hold on, and go on after a wait. Nothing else: these ears can only stop, hold, or let go of
// what the person held. They never start a request, answer a card or allow anything, whatever is said (main.js earsHeard).
//
// The microphone is a second one through Chromium (voice-linux.js chromiumMic) with its echo cancelling on, on Windows
// too, so that Maya's own voice (played by this app) is taken out of the sound. It is open only while she speaks or a
// task runs, and the orb shows it (island.js). What is left of her voice is told apart by what she is saying: only when
// her own words hold the very word that was heard is it asked whose it was, by how closely the sound follows hers
// (HerVoice). When that cannot be told, it was the person: stopping wrongly is better than not stopping.
//
// She stops talking as soon as somebody speaks over her: after BARGE_MS of a voice that is not hers her sound pauses
// (onHush). Then whisper says what it was: words, and she stays silent and listens (onWords: what was said goes the way
// of an open conversation, main.js bargeIn); a cough, a door or her own echo, and she goes on where she was (onGoOn).
//
// Each stretch of speech goes to whisper after a short quiet, or in pieces while it goes on (a television). In memory
// only: nothing is written, and what is not one of the words is dropped at once. No Electron here: test/ears.js.
const vad = require('./vad');

const BYTES_PER_MS = 32; // 16 kHz mono 16-bit
/**
 * After this much quiet the words so far are looked at: short, since she must be silent within a second of the word.
 * When the speech goes on, the whole is looked at again at the next quiet; a "stop" or "wait" found in the first part
 * counts all the same while her sound goes on (what goes on may be what is left of it). Else only the whole counts:
 * "Stop" may have been the start of "Stop the music".
 */
const PAUSE_MS = 100;
/** After this much quiet the stretch is over: what comes next is not part of it. */
const END_MS = 350;
/** All cores but one, at most 4: a look is short, and the person waits for it. */
const threads = (cpus = require('os').cpus().length) => Math.max(1, Math.min(4, cpus - 1));
/** Shorter than this cannot be "stop" (a click). */
const MIN_MS = 120;
/** Speech shorter than this may be the start of a word (the "s" of "stop"): looked at only when it is over. */
const WORD_MS = 220;
/** At most this much is transcribed at once: the last of the stretch. */
const MAX_MS = 2500;
/** Speech with no pause is looked at again after this much more of it: less than MAX_MS, so no word falls between two. */
const AGAIN_MS = 1500;
/** A voice over hers for this long pauses her. Short enough to feel at once, longer than a click or a key. */
const BARGE_MS = 160;
/** Paused this long and still nothing that is a word: she goes on. */
const BARGE_WAIT_MS = 4000;
/** Called by name over her own voice: this long for what comes next, then she listens as after "Hey Maya". */
const NAMED_MS = 1500;
/** Paused for nothing this often in one answer (a loud room, an echo that is not taken out): then only words stop her. */
const MISFIRES = 2;
/** What a look holds before and after the voice itself (vad.js preroll, audio(100)). */
const EDGES_MS = 400;
/** A voice over hers this long, of which whisper makes only one of its stock phrases ("Thank you."), still stops her. */
const UNHEARD_MS = 250;
/** The sound kept while she speaks, so that what was said over her is heard from its first word. */
const RECENT_MS = 8000;
/** After a word was taken, the same one is not taken again this soon (its echo, or "stop, stop"). */
const SAME_MS = 1200;

const fold = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '');
const words = (s) => fold(s).replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);

/** Words around one of these that do not change it: "okay stop", "no, cancel that please", "Maya, stop". */
const AROUND = new Set(['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'eh', 'oh', 'okay', 'ok', 'no', 'nope', 'please', 'now', 'hey', 'actually', 'just', 'right', 'oops', 'maya',
  'mya', 'maia', // her name as whisper base.en wrote it on spoken clips
  'and']); // her own last word before it, left in the sound: "And stop."
/** As the editor's isStopPhrase (shared/voice.ts STOPS): both must agree what a stop is (test/ears.js compares). */
const STOPS = new Set(['stop', 'cancel', 'abort', 'halt', 'stop it', 'stop that', 'stop this', 'stop everything', 'stop working', 'cancel it', 'cancel that', 'cancel this', 'cancel everything', 'never mind', 'nevermind',
  // Said to a voice that talks: they only ever end something.
  'stop talking', 'be quiet', 'quiet', 'shut up', 'stop now', 'stop there']);
const WAITS = new Set(['wait', 'hold on', 'wait a moment', 'wait a minute', 'wait a second', 'hang on', 'one moment', 'one second', 'pause']);
const GOES = new Set(['go on', 'carry on', 'continue', 'keep going', 'resume']); // not "go ahead": that is a yes to a card

/** One clause as one of the words: 'stop', 'wait', 'go' or null. */
function clauseMeans(clause) {
  const w = words(clause).filter((x, i, all) => i === 0 || x !== all[i - 1]);
  while (w.length && AROUND.has(w[0])) w.shift();
  while (w.length > 1 && AROUND.has(w[w.length - 1]) && !STOPS.has(w.join(' '))) w.pop();
  if (w.length > 1 && w[0] === 'wait' && STOPS.has(w.slice(1).join(' '))) return 'stop'; // "wait, cancel"
  if (!w.length || w.length > 4) return null;
  const said = w.join(' ');
  return STOPS.has(said) ? 'stop' : WAITS.has(said) ? 'wait' : GOES.has(said) ? 'go' : null;
}

/**
 * What the words heard ask for: 'stop' when any clause of them is a stop on its own ("Stop. Open Notes instead": it
 * only stops), 'wait' or 'go' only when nothing else was said with them; else null ("don't stop", "a bus stop", "stop
 * the music"). `only`: a stop too only when nothing else was said with it (what follows it is a request, main.js).
 */
function controlWord(text, only = false) {
  // "My a stop": "Maya, stop", as whisper base.en wrote it on 3 of 12 spoken clips.
  const clauses = String(text == null ? '' : text).replace(/^\s*my a(?=\s)/i, 'Maya').split(/[.!?;,…\n]+|\s[-–—]\s/).filter((c) => words(c).some((w) => !AROUND.has(w)));
  const means = clauses.map(clauseMeans);
  if (!only && means.includes('stop')) return 'stop';
  if (!means.length || means.some((m) => m !== means[0])) return null;
  return means[0];
}

/** What whisper writes for a noise with no words in it, or for a hum: not somebody talking to her. */
const NOTHING = new Set(['you', 'thank you', 'thanks for watching', 'bye', 'the', 'so', 'i', 'a']);
/** The words in what was heard, none when it is only a sound. */
function realWords(text) {
  const w = words(text).filter((x) => !['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'eh', 'oh'].includes(x));
  return NOTHING.has(w.join(' ')) ? [] : w;
}

/** How loud each 20 ms of 16-bit samples is. */
function envelope(pcm) {
  const out = new Float32Array(Math.floor(pcm.length / 2 / vad.FRAME));
  for (let i = 0; i < out.length; i++) out[i] = vad.rms(pcm, i * vad.FRAME, (i + 1) * vad.FRAME);
  return out;
}

/** How closely two loudness curves move together (-1 to 1); 0 when one of them does not move. */
function alike(a, b, at) {
  let ma = 0, mb = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[at + i]; }
  ma /= n; mb /= n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[at + i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** Her sound reaches the microphone this much later at most (the player's and the microphone's own delays). */
const LAG_MS = 700;
/** From here on the sound follows hers so closely that it is hers. Measured: docs/VOICE.md, "Stop without her name". */
const HERS = 0.8;
/** Her words are kept this long after they were said. */
const KEEP_MS = 5000;

/**
 * What Maya is saying and when, piece by piece, to tell whether a word heard was hers: said(piece) as each piece goes to
 * the player ({ text, samples, rate }; without samples for the system's own voice), cut() when she is silenced.
 */
class HerVoice {
  constructor({ now = Date.now } = {}) { this.now = now; this.pieces = []; this.until = 0; this.heldAt = null; this.answer = 0; }

  /** A new answer begins: cut() ends the one before, and the pauses for nothing are counted again. */
  next() { this.cut(); this.answer++; }

  said({ text = '', samples = null, rate = 24000 }) {
    const at = Math.max(this.now(), this.until);
    let env = null;
    let ms = 400 * Math.max(1, words(text).length);
    if (samples && samples.length) {
      const hop = Math.round(rate / 50);
      env = new Float32Array(Math.floor(samples.length / hop));
      for (let i = 0; i < env.length; i++) { let sum = 0; for (let k = i * hop; k < (i + 1) * hop; k++) sum += samples[k] * samples[k]; env[i] = Math.sqrt(sum / hop); }
      ms = (samples.length / rate) * 1000;
    }
    this.pieces.push({ text, env, at, end: at + ms });
    this.until = at + ms;
    this.pieces = this.pieces.filter((p) => p.end > this.now() - KEEP_MS);
  }

  /** Whether her sound may be in the microphone now. */
  talking() { return this.heldAt != null || this.now() < this.until + LAG_MS; }
  /** Whether what she says now is her own sound, which the echo cancelling takes out (the system's voice is not). */
  known() { const now = this.now(); return this.pieces.some((p) => p.env && p.at <= now && p.end + LAG_MS > now) && !this.pieces.some((p) => !p.env && p.end + LAG_MS > now); }

  /** Paused, and going on: what was not said yet comes that much later. */
  hold() { if (this.heldAt == null) this.heldAt = this.now(); }
  goOn() {
    if (this.heldAt == null) return;
    const late = this.now() - this.heldAt;
    // The piece it paused in is taken as said from here on: its first part is over.
    for (const p of this.pieces) if (p.end > this.heldAt) { if (p.at < this.heldAt && p.env) { p.env = p.env.subarray(Math.floor((this.heldAt - p.at) / 20)); p.at = this.heldAt; } p.at += late; p.end += late; }
    if (this.until > this.heldAt) this.until += late;
    this.heldAt = null;
  }

  cut() { this.until = 0; const now = this.heldAt ?? this.now(); this.heldAt = null; for (const p of this.pieces) p.end = Math.min(p.end, now); }

  /**
   * Whether the stretch heard from `from` to `to` (ms, this clock), taken as `means`, was her own voice. Only where what
   * she was saying then holds a word of that kind; then by how closely the sound follows hers. No sound of hers to
   * compare with (the system's voice): hers.
   */
  spoke(means, pcm, from, to) {
    const then = this.around(from, to);
    const kinds = { stop: /\b(?:stop|cancel|abort|halt|never ?mind|quiet|shut up)\b/, wait: /\b(?:wait|hold on|hang on|one (?:moment|second)|pause)\b/, go: /\b(?:go on|carry on|continue|keep going|resume)\b/ };
    const holds = then.filter((p) => kinds[means].test(fold(p.text)));
    if (!holds.length) return { hers: false, alike: 0 };
    if (holds.some((p) => !p.env)) return { hers: true, alike: 1 };
    const best = this.follows(pcm, to, then);
    return { hers: best >= HERS, alike: Math.round(best * 100) / 100 };
  }

  /** What she was saying then: what she had paused before is not. */
  around(from, to) { const over = this.heldAt ?? Infinity; return this.pieces.filter((p) => p.at < Math.min(to, over) && Math.min(p.end, over) + LAG_MS > from); }

  /** Whether these words, heard then, are her own coming back: most of them are what she was saying, and the sound follows hers. */
  echoes(text, pcm, from, to) {
    const then = this.around(from, to);
    const said = new Set(then.flatMap((p) => words(p.text)));
    const heard = words(text);
    const same = heard.filter((w) => said.has(w)).length / Math.max(1, heard.length);
    if (heard.length >= 4 && same >= 0.8) return true;
    // A few words made of a little of her are often wrong ones ("I can't." of "I could stop…"): then the sound decides.
    return this.follows(pcm, to, then) >= (same >= 0.6 ? 0.6 : HERS);
  }

  /** How closely the sound that ended at `to` follows her loudness then (0 to 1), whatever the delay up to LAG_MS. */
  follows(pcm, to, then) {
    // Her loudness from LAG_MS before the stretch to its end, and the best fit of the stretch in it.
    const mic = envelope(pcm);
    const start = to - mic.length * 20 - LAG_MS;
    const hers = new Float32Array(mic.length + Math.ceil(LAG_MS / 20) + 5);
    for (const p of then) {
      if (!p.env) continue;
      const first = Math.round((p.at - start) / 20);
      for (let i = 0; i < p.env.length; i++) if (first + i >= 0 && first + i < hers.length && p.at + i * 20 < p.end) hers[first + i] = p.env[i];
    }
    let best = 0;
    for (let at = 0; at + mic.length <= hers.length; at++) best = Math.max(best, alike(mic, hers, at));
    return best;
  }
}

/**
 * The ears. push(pcm) with the microphone's sound as it comes; start() / stop(). transcribe(pcm, { plain }) resolves { text };
 * plain: without telling the recognizer the words.
 * allowed(): false while something else hears the person already. her: a HerVoice. onControl({ means, heard, wordEndAt,
 * at }) for a word taken: `wordEndAt` is when the sound of it ended, by this clock. While she speaks: onHush() when
 * somebody speaks over her, then onGoOn() when it was nothing, or onWords({ text, sound }) with the sound since it began. onDropped(why, text) tells the bench.
 */
class ControlEars {
  constructor({ transcribe, onControl, allowed = () => true, her = null, onFailure = () => {}, onDropped = () => {}, onHush = () => {}, onGoOn = () => {}, onWords = () => {}, now = Date.now, pauseMs = PAUSE_MS, endMs = END_MS, minMs = MIN_MS, maxMs = MAX_MS, againMs = AGAIN_MS, minRms = 300 }) {
    Object.assign(this, { transcribe, onControl, allowed, her, onFailure, onDropped, onHush, onGoOn, onWords, now, pauseMs, endMs, minMs, maxMs, againMs, minRms });
    this.part = 0; // goes up when the speech goes on: a look at less of it no longer counts
    this.on = false;
    this.gen = 0;
    this.busy = false;
    this.next = null; // the latest stretch that came while whisper worked: looked at next, older ones are dropped
    this.floor = null;
    this.took = { means: null, at: -Infinity };
    this.barge = null; // { at }: she is paused, and it is not known yet for what
    this.misfires = { answer: -1, n: 0 };
    this.recent = [];
    this.recentBytes = 0;
    this.fresh();
  }

  start() { if (this.on) return; this.on = true; this.gen++; this.floor = null; this.fresh(); }
  stop() { this.on = false; this.gen++; this.next?.pcm.fill(0); this.next = null; this.barge = null; this.forget(); this.fresh(); }
  forget() { for (const p of this.recent) p.fill(0); this.recent = []; this.recentBytes = 0; }
  fresh() { if (this.ep) { this.floor = this.ep.floor; this.ep.clear(); } this.ep = null; this.lookedMs = 0; this.part++; }

  push(pcm) {
    if (!this.on || !pcm || !pcm.length) return;
    if (!this.ep) {
      this.ep = new vad.Endpointer({ pauseMs: this.pauseMs, endMs: this.endMs, minRms: this.minRms });
      if (this.floor != null) this.ep.floor = this.floor;
    }
    const ep = this.ep;
    this.keep(pcm);
    for (const ev of ep.push(pcm)) {
      if (ev.type === 'start') { this.startMs = ev.atMs - 60; this.lookedMs = this.startMs; }
      else if (ev.type === 'resume') this.part++;
      else if (ev.type === 'pause') { if (ep.speechEndMs - this.startMs >= WORD_MS) this.look(ep.audio(100), ep.nowMs - ep.speechEndMs, this.part); }
      else if (ev.type === 'end') {
        const long = ep.speechEndMs - this.startMs;
        if (long >= this.minMs && long < WORD_MS) this.look(ep.audio(100), ep.nowMs - ep.speechEndMs, this.part);
        // The look at it may still be on its way: it counts.
        const { part } = this;
        this.fresh();
        this.part = part;
        // Over, and nobody looks at it (too short), or nothing came of it.
        if (this.barge && !this.barge.named && !this.busy) this.goOn();
        return;
      }
    }
    if (ep.heardSpeech && !ep.paused && !this.barge && ep.speechEndMs - this.startMs >= BARGE_MS && this.mayHush()) {
      this.barge = { at: this.now() };
      this.her.hold();
      this.onHush();
    }
    if (this.barge && !this.busy) {
      const { at, named } = this.barge;
      if (named && !ep.heardSpeech && this.now() - named.at > NAMED_MS) this.words('', named.from);
      else if (!named && this.now() - at > BARGE_WAIT_MS) this.goOn();
    }
    if (ep.heardSpeech && ep.nowMs - this.lookedMs >= this.maxMs) {
      // Still going: its last maxMs, and again after againMs more. A sound that never pauses raises the room's quiet.
      this.look(Buffer.concat(ep.kept), 0, null);
      this.lookedMs = ep.nowMs - (this.maxMs - this.againMs);
      while (ep.keptBytes > this.maxMs * BYTES_PER_MS) { const f = ep.kept.shift(); ep.keptBytes -= f.length; f.fill(0); }
      if (ep.nowMs - this.startMs > 10_000) { const e = [...envelope(Buffer.concat(ep.kept))].sort((a, b) => a - b); ep.floor = Math.max(ep.floor, e[Math.floor(e.length / 10)] || 0); }
    }
  }

  /** The last RECENT_MS while she speaks; dropped once she does not. */
  keep(pcm) {
    if (!this.her?.talking()) { if (this.recent.length) this.forget(); return; }
    this.recent.push(Buffer.from(pcm));
    this.recentBytes += pcm.length;
    while (this.recentBytes > RECENT_MS * BYTES_PER_MS) { const p = this.recent.shift(); this.recentBytes -= p.length; p.fill(0); }
  }

  mayHush() {
    const { her } = this;
    if (!her || !her.known() || !this.allowed()) return false;
    if (this.misfires.answer !== her.answer) this.misfires = { answer: her.answer, n: 0 };
    return this.misfires.n < MISFIRES;
  }

  /** It was nothing: she goes on. */
  goOn() {
    this.barge = null;
    this.misfires.n++;
    this.her.goOn();
    this.onGoOn();
  }

  /** Somebody said other words over her, from `from` on (ms): she stays silent, and what was said is handed on. */
  words(text, from) {
    const since = Math.min(this.recentBytes, Math.ceil(((this.now() - from + 300) * BYTES_PER_MS) / 2) * 2);
    const all = Buffer.concat(this.recent);
    const sound = Buffer.from(all.subarray(all.length - since));
    all.fill(0);
    this.forget();
    this.barge = null;
    this.onWords({ text, sound });
  }

  /** part: the speech as far as it went (`null`: a piece of speech that goes on, which counts whatever comes). */
  look(sound, quietMs, part) {
    const pcm = Buffer.from(sound.subarray(Math.max(0, sound.length - this.maxMs * BYTES_PER_MS)));
    const at = this.now();
    const job = { pcm, part, wordEndAt: at - quietMs, from: at - pcm.length / BYTES_PER_MS, to: at };
    if (this.busy) { this.next?.pcm.fill(0); this.next = job; return; }
    this.run(job);
  }

  async run(job) {
    const gen = this.gen;
    this.busy = true;
    try {
      if (!this.allowed()) { this.onDropped('not now', ''); return; }
      const r = await this.transcribe(job.pcm);
      const text = String((r && r.text) || '').trim();
      if (gen !== this.gen || !this.on || !this.allowed()) return;
      const means = controlWord(text);
      if (!means) {
        if (!this.her?.talking() || !this.her.known() && !this.barge) { this.onDropped('other words', text); return; }
        // A noise, or a voice too short to tell: she goes on. A longer voice that was not understood is somebody all the same.
        const voiceMs = job.pcm.length / BYTES_PER_MS - EDGES_MS;
        if (!realWords(text).length && !(this.barge && words(text).length > 1 && voiceMs >= UNHEARD_MS)) { this.onDropped('no words', text); return; }
        // Only "Maya" or "okay" so far: she stays silent, and what she is told comes next ("Maya … stop"; push).
        if (this.barge && words(text).every((w) => AROUND.has(w))) { this.barge.named ??= { at: this.now(), from: job.from }; this.onDropped('goes on', text); return; }
        if (this.her.echoes(text, job.pcm, job.from, job.to)) { this.onDropped('her own words', text); return; }
        this.words(text, job.from);
        return;
      }
      if (job.part !== null && job.part !== this.part && (means === 'go' || !this.her?.talking() || this.barge)) { this.onDropped('they went on', text); return; }
      // The words whisper is told to expect are what it makes of a loud fan ("Go on.", every time): a "go on" counts only
      // when it hears it without being told.
      if (means === 'go' && controlWord((await this.transcribe(job.pcm, { plain: true }))?.text) !== 'go') { this.onDropped('not sure', text); return; }
      if (gen !== this.gen || !this.on || !this.allowed()) return;
      const whose = this.her ? this.her.spoke(means, job.pcm, job.from, job.to) : { hers: false, alike: 0 };
      if (whose.hers) { this.onDropped(`her own voice (${whose.alike})`, text); return; }
      if (this.took.means === means && this.now() - this.took.at < SAME_MS) return;
      this.took = { means, at: this.now() };
      this.barge = null;
      this.onControl({ means, heard: text, wordEndAt: job.wordEndAt, at: this.now() });
    } catch (err) {
      if (gen === this.gen) {
        this.onFailure(err);
        // Not known what it was: she stays silent, and the open conversation's listener hears it again.
        if (this.barge) this.words('', job.from);
      }
    } finally {
      job.pcm.fill(0);
      this.busy = false;
      const next = this.next;
      this.next = null;
      if (next && this.on) this.run(next);
      else {
        next?.pcm.fill(0);
        // Nothing came of it and the voice is over.
        if (this.on && this.barge && !this.barge.named && (!this.ep || !this.ep.heardSpeech)) this.goOn();
      }
    }
  }
}

/** What whisper is told came before: the words it listens for, as said, so a short "Stop." is not taken for "Up." */
const PROMPT = 'Stop. Cancel that. Wait. Hold on. Go on. Maya, stop.';

module.exports = { BARGE_MS, realWords, controlWord, clauseMeans, envelope, HerVoice, ControlEars, PROMPT, threads, STOPS, WAITS, GOES, PAUSE_MS, MAX_MS, AGAIN_MS, LAG_MS, HERS };
