// What is said, as words, on this computer: the microphone's sound comes in, the words so far come out while they are said
// (the small quick ear, shared/ear.js), and the whole request when they are over (whisper, shared/whisper.js, which is more
// exact; the ear's own words until whisper is here, or where it is late). Nothing is written and nothing leaves the computer.
const vad = require('../shared/vad.js');
const ear = require('../shared/ear.js');
const whisper = require('../shared/whisper.js');
const { realWords } = require('../shared/ears.js');

/** This much quiet ends a request, as on the Mac (Talk.swift quiet). */
const QUIET_MS = 800;
/** After this much of it whisper begins on what was said so far: most of the time it is the whole, and ready in time. */
const PAUSE_MS = 250;
/** New words are looked for after this much more sound. */
const LOOK_MS = 200;
/** Called by name and nothing more yet, or stopped in the middle of a thought: this much quiet. */
const CALLED_MS = 2500;
const MIDDLE_MS = 1500;
const CALLED = /^(?:(?:hey|hi|hello|ok|okay|so|um|uh|maya)[\s,.!?…]*)+$/i;
const MIDDLE = /(?:\b(?:and|or|but|then|to|the|a|an|of|with|for|in|on|at|from|by|my|your|called|about)|,)\W*$/i;
/** Whisper may be this late after the end; then the ear's words are taken. */
const LATE_MS = 2500;
/** The ear looks at this much sound at most; what came before it is kept as it was heard. */
const PART_MS = 12_000;
const MS = 32; // bytes of 16 kHz 16-bit sound

class Hearing {
  /**
   * ear: { hear(pcm, hints) → { text } }; exact(pcm) → { text }, or null while it is not here.
   * onText(text, { pcm, from, to }): the words so far, with the sound they were made of; it answers 'hers' when they are
   * Maya's own voice, which is then forgotten. onLevel(0..1). onOver(text): a request, whole.
   */
  constructor({ ear, exact = () => null, hints = () => [], quick, onText, onOver, onLevel = () => {}, now = Date.now, log = () => {}, quietMs = QUIET_MS }) {
    Object.assign(this, { ear, exact, hints, quick, onText, onOver, onLevel, now, log, quietMs });
    this.next();
  }

  /** Forgets what was heard and listens anew. */
  next() {
    const floor = this.ep?.floor;
    this.ep?.clear();
    this.ep = new vad.Endpointer({ pauseMs: PAUSE_MS, endMs: this.quietMs });
    if (floor !== undefined) this.ep.floor = floor;
    this.turn = (this.turn || 0) + 1;
    this.looked = 0;
    this.looking = false;
    this.text = '';
    this.before = '';
    this.cutMs = 0;
    this.best = null; // whisper's words for the sound up to `until`
    this.held = false;
    this.ending = false;
  }

  /** Somebody whose pauses do not end what he says (a demo's guest): over() says when he is done. */
  hold() { this.held = true; }

  push(pcm) {
    const level = Math.min(1, (vad.rms(pcm, 0, pcm.length >> 1) / 32768) * 8);
    this.onLevel(level);
    const { ep } = this;
    for (const e of ep.push(pcm)) {
      if (this.ep !== ep) return;
      if (e.type === 'start') this.looked = e.atMs;
      else if (e.type === 'pause') { this.look(true); this.sure(); }
      else if (e.type === 'end' && !this.held) this.end();
    }
    if (ep.heardSpeech && !ep.paused && ep.nowMs - this.looked >= (this.quick?.() ? 120 : LOOK_MS)) this.look();
  }

  /** The words so far. One look at a time; a pause looks again at the whole. */
  async look(pause = false) {
    if (this.looking) { this.again = this.again || pause; return; }
    const { turn, ep } = this;
    this.looking = true;
    this.looked = ep.nowMs;
    const whole = ep.audio(200);
    const pcm = whole.subarray(Math.max(0, this.cutMs * MS));
    const to = this.now();
    let text = '';
    try {
      text = ear.mend((await this.ear.hear(Buffer.from(pcm), this.hints())).text, ['Maya']).trim();
    } catch (err) { this.log(`ear: ${err.message}`); }
    if (process.env.MAYA_VOICE_TRACE) this.log(`L ${pcm.length/32} ms of sound in ${this.now()-to}: ${text} turn ${turn===this.turn}`);
    if (turn !== this.turn) return;
    this.looking = false;
    if (realWords(text).length) {
      const all = `${this.before} ${text}`.trim();
      if (this.onText(all, { pcm, from: to - pcm.length / MS, to }) === 'hers') { if (turn === this.turn) this.forget(whole.length); return; }
      if (turn !== this.turn) return;
      this.text = all;
      ep.setEnd(CALLED.test(all) ? CALLED_MS : MIDDLE.test(all) ? MIDDLE_MS : this.quietMs);
      // A long request: its first part is settled at a pause, and the ear goes on from there.
      if (pause && pcm.length > PART_MS * MS) { this.before = all; this.cutMs = Math.floor(whole.length / MS); }
    }
    if (this.again) { this.again = false; void this.look(true); } else if (this.waitsForWords) { const go = this.waitsForWords; this.waitsForWords = null; go(); }
  }

  /** Maya's own voice up to here: not the start of what the person says next. */
  forget(bytes) {
    const { ep } = this;
    let gone = Math.max(0, bytes - 400 * MS);
    while (gone > 0 && ep.kept.length > 1) { gone -= ep.kept[0].length; ep.keptBytes -= ep.kept[0].length; ep.kept.shift(); }
    this.best = null;
    if (ep.paused || ep.ended) this.next();
  }

  /** Whisper on what was said so far: dropped when more is said. */
  sure() {
    const run = this.exact();
    if (!run) return;
    const { ep, turn } = this;
    const until = ep.speechEndMs;
    const best = (this.best = { until, from: this.now(), text: null, done: null });
    best.done = run(ep.audio(200)).then(
      (r) => { if (turn === this.turn) best.text = realWords(r.text).length ? r.text.trim() : ''; },
      (err) => { this.log(`whisper: ${err.message}`); best.failed = true; },
    );
  }

  /** The person is done: whisper's words for all of it, else the ear's. */
  async end() {
    if (this.ending) return;
    this.ending = true;
    const { ep, turn } = this;
    const ended = this.now();
    // The ear's look at the whole may still be on its way.
    if (this.looking) await Promise.race([new Promise((r) => { this.waitsForWords = r; }), sleep(LATE_MS)]);
    if (turn !== this.turn) return;
    const heard = this.text;
    // Nothing that is words: a door, a cough, the room.
    if (!heard) return this.next();
    let text = heard;
    if (!ear.plain(heard, [...ear.SITES, ...ear.APPS])) {
      if (!this.best || this.best.until !== ep.speechEndMs) this.sure();
      const { best } = this;
      if (best) await Promise.race([best.done, sleep(Math.max(0, LATE_MS - (this.now() - ended)))]);
      if (turn !== this.turn) return;
      if (best?.text) text = best.text;
    }
    this.onOver(text, { ms: this.now() - ended, exact: text !== heard });
  }

  /** He has said it (see hold): what is still being made of it comes now. */
  async over() {
    this.look(true);
    await this.end();
  }

  /** Nothing heard yet, and nobody speaking. */
  get idle() { return !this.ep.heardSpeech || (!this.text && this.ep.paused); }
}

const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });

/** Whisper here: its program, and its model fetched once into `dir`. */
class Exact {
  constructor({ dir, resources, fetchImpl, log = () => {} }) {
    Object.assign(this, { dir, resources, fetchImpl, log });
    this.bin = whisper.findBinary({ ...process.env, COMPANION_WHISPER_BIN: process.env.COMPANION_WHISPER_BIN || path(resources) }, resources);
    this.model = null;
    this.said = [];
  }

  async prepare(onProgress) {
    if (!this.bin) return 'the exact recogniser is not in this copy';
    const home = whisper.homeOf(this.dir, undefined, this.resources);
    try {
      if (!(await whisper.modelReady(home))) await whisper.download(home, { fetchImpl: this.fetchImpl, onProgress });
      this.model = whisper.modelPath(home);
      return null;
    } catch (err) { return err.message; }
  }

  /** What was said lately helps with the next words. */
  remember(text) { this.said = whisper.remember(this.said, text); }

  run(apps) {
    if (!this.model) return null;
    return (pcm) => whisper.transcribe(pcm, { bin: this.bin, model: this.model, promptText: whisper.prompt(['Maya'], apps, whisper.conversation(this.said)) });
  }
}
function path(resources) {
  return resources && require('path').join(resources, 'whisper', process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli');
}

module.exports = { Hearing, Exact, QUIET_MS };
