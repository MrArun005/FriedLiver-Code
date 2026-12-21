// "Take notes" on Linux: both sides of a call, heard on this computer, as Windows' helper does (notes-win.js), and
// the same events for main.js: listening, said, level, error, stopped, exit.
//   - "you": the microphone, through Chromium's own audio input in a hidden window, as the Linux voice does
//     (voice-linux.js chromiumMic), in a session of its own so the voice's microphone and this one never share a
//     permission handler.
//   - "others": what the computer plays, from the sound server's monitor of the default output, read with `parec`
//     (PulseAudio's recorder, which PipeWire's PulseAudio server answers too) as raw 16 kHz mono 16-bit samples on
//     its standard output: `--device=@DEFAULT_MONITOR@` is the sound server's own name for "the monitor of the default
//     sink", so the server picks the device and converts the sound, and no file is involved.
// Why parec and not Chromium's getUserMedia on the monitor: Chromium lists a monitor among its audio inputs only
// with its PulseAudio backend, under a label in the desktop's language ("Monitor of …"), so finding the default
// output's monitor there would be a guess at a translated label; @DEFAULT_MONITOR@ is resolved by the server itself.
// Without parec (pulseaudio-utils not installed), only your side is heard and the Companion says so (main.js).
// Each side's sound goes through the same endpointing as a request (vad.js); each stretch of speech that ends in
// PAUSE_MS of quiet (or MAX_MS of speech) is transcribed by whisper (the `transcribe` given), one at a time, and
// comes out as `said`. In memory only: the samples are wiped once transcribed, nothing is written to a file.
// Pure apart from what is passed in (the microphone, the spawn, whisper): test/notes-linux.js checks it with stand-ins.
const fs = require('fs');
const path = require('path');
const vad = require('./vad');
const { Resampler, okRate } = require('./voice-linux');

const BYTES_PER_MS = 32; // 16 kHz mono 16-bit
const FRAME_BYTES = 20 * BYTES_PER_MS; // vad.js's frame
const SLICE_BYTES = 5 * FRAME_BYTES;
/** A stretch of speech ends after this much quiet: a short pause inside a sentence does not cut it. */
const PAUSE_MS = 700;
/** Shorter stretches are not transcribed (a cough, a click). */
const MIN_MS = 300;
/** A stretch is cut and transcribed at this length even while the speech goes on (whisper takes 30 s at most). */
const MAX_MS = 25_000;
/** At most this many stretches wait for whisper; past it the oldest waiting one is dropped (said as a `note`). */
const QUEUE_MAX = 8;
/** The monitor's first samples must come within this long, or the PC's sound is taken as not heard. */
const OTHERS_START_MS = 4000;
/** The monitor through parec: raw samples on standard output, in the shape whisper takes. */
const PAREC_ARGS = ['--device=@DEFAULT_MONITOR@', '--format=s16le', '--rate=16000', '--channels=1', '--raw'];

/** The first `parec` on PATH that can be run, or null. */
function findParec(env = process.env, access = (f) => fs.accessSync(f, fs.constants.X_OK)) {
  for (const dir of String(env.PATH || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const f = path.join(dir, 'parec');
    try { access(f); return f; } catch { /* not here */ }
  }
  return null;
}

/** One side's sound, cut into stretches of speech. push(pcm); onStretch(pcm, atMs) for each; flush() at the end. */
class Side {
  constructor(who, { onStretch, onLevel, pauseMs = PAUSE_MS, minMs = MIN_MS, maxMs = MAX_MS, minRms = 300 }) {
    Object.assign(this, { who, onStretch, onLevel, pauseMs, minMs, maxMs, minRms });
    this.ep = null;
    this.baseMs = 0; // ms of this side's sound before the current endpointer
    this.floor = null;
    this.startMs = -1; // where the current stretch began, in ms of this side's sound
    this.rest = Buffer.alloc(0); // less than a frame, for the next push
    this.lastLevel = -Infinity; // when the level was last said, in ms of this side's sound
  }

  /**
   * In whole 20 ms frames, a tenth of a second at a time: the sound server may hand over seconds at once, with a pause
   * and the next words in one piece, and a stretch is cut at the pause, not in the middle of those words.
   */
  push(pcm) {
    if (!pcm || !pcm.length) return;
    const all = this.rest.length ? Buffer.concat([this.rest, pcm]) : pcm;
    const whole = all.length - (all.length % FRAME_BYTES);
    for (let at = 0; at < whole; at += SLICE_BYTES) this.slice(all.subarray(at, Math.min(whole, at + SLICE_BYTES)));
    this.rest = Buffer.from(all.subarray(whole));
  }

  slice(pcm) {
    if (!this.ep) {
      this.ep = new vad.Endpointer({ pauseMs: this.pauseMs, endMs: 3_600_000, minRms: this.minRms });
      if (this.floor != null) this.ep.floor = this.floor;
    }
    const ep = this.ep;
    for (const ev of ep.push(pcm)) {
      if (ev.type === 'start') this.startMs = this.baseMs + ev.atMs;
      else if (ev.type === 'pause') { this.cut(); return; }
    }
    const t = this.baseMs + ep.nowMs;
    if (t - this.lastLevel >= 100) { this.lastLevel = t; this.onLevel?.(ep.level); } // the badge's meter, ten times a second
    if (this.startMs >= 0 && this.baseMs + ep.nowMs - this.startMs >= this.maxMs) this.cut();
  }

  /** The stretch so far goes to whisper (when long enough); the next one starts with a fresh endpointer. */
  cut() {
    const ep = this.ep;
    if (!ep) return;
    if (this.startMs >= 0) {
      // How long the speech itself was (the endpointer said "start" 3 frames, 60 ms, after it began: vad.js), not the pre-roll.
      const speechMs = ep.speechEndMs - (this.startMs - this.baseMs) + 60;
      if (speechMs >= this.minMs) this.onStretch(Buffer.from(ep.audio()), this.startMs);
    }
    this.baseMs += ep.nowMs;
    this.floor = ep.floor;
    ep.clear();
    this.ep = null;
    this.startMs = -1;
  }

  flush() { this.cut(); }
}

/**
 * Both sides of a call. onEvent gets main.js's notes events. deps:
 *   openMic({ onAudio(floats, rate), onError(message) }) → Promise<{ close() }> (voice-linux.js chromiumMic's open);
 *   transcribe(pcm) → Promise<{ text }> (whisper.transcribe);
 *   spawn (child_process.spawn), parec (its path, or null), now (the clock).
 */
class LinuxNotesListener {
  constructor(onEvent, { openMic, transcribe, spawn = require('child_process').spawn, parec = findParec(), now = Date.now, othersStartMs = OTHERS_START_MS }) {
    Object.assign(this, { onEvent, openMic, transcribe, spawnImpl: spawn, parec, now, othersStartMs });
    this.mic = null;
    this.child = null;
    this.running = false;
    this.stopping = false;
    this.queue = [];
    this.busy = false;
    this.started = 0;
    const side = (who) => new Side(who, { onStretch: (pcm, atMs) => this.stretch(who, pcm, atMs), onLevel: (level) => this.onEvent({ kind: 'level', who, level }) });
    this.sides = { you: side('you'), others: side('others') };
    this.offset = { you: 0, others: 0 }; // when each side's sound began, in ms after start
  }

  /** Opens both sides; says `listening` with which came up, or an error when neither did. */
  async start() {
    if (this.running) return;
    this.running = true;
    this.started = this.now();
    const [you, others] = await Promise.all([this.startMic(), this.startOthers()]);
    if (!this.running) return;
    if (!you && !others) {
      this.running = false;
      this.onEvent({ kind: 'error', who: '', code: 'audio', message: `The microphone didn't start: ${this.micWhy || 'no reason given'}` });
      return;
    }
    this.onEvent({ kind: 'listening', you, others, recognizer: 'whisper' });
  }

  async startMic() {
    let resampler = null;
    try {
      this.mic = await this.openMic({
        onAudio: (floats, rate) => {
          if (!this.running || this.stopping || !okRate(rate)) return;
          if (!resampler || resampler.from !== rate) resampler = new Resampler(rate);
          this.sides.you.push(resampler.push(floats));
        },
        onError: (message) => { this.mic = null; this.onEvent({ kind: 'error', who: 'you', code: 'audio', message: String(message).slice(0, 200) }); },
      });
      this.offset.you = this.now() - this.started;
      if (!this.running) { this.closeMic(); return false; }
      return true;
    } catch (err) {
      this.micWhy = String((err && err.message) || err).slice(0, 200);
      return false;
    }
  }

  startOthers() {
    if (!this.parec) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => { if (!settled) { settled = true; clearTimeout(timer); resolve(ok); } };
      let child;
      try {
        child = this.spawnImpl(this.parec, PAREC_ARGS, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
      } catch { done(false); return; }
      this.child = child;
      const timer = setTimeout(() => { done(false); this.killOthers(); }, this.othersStartMs);
      child.stdout.on('data', (chunk) => {
        if (!settled) { this.offset.others = this.now() - this.started; done(true); }
        if (!this.running || this.stopping) return;
        this.sides.others.push(chunk);
      });
      child.stderr.on('data', () => {}); // read, so the pipe never fills; what it says is not needed
      child.on('error', () => { if (this.child === child) this.child = null; done(false); });
      child.on('exit', () => { if (this.child === child) this.child = null; done(false); });
    });
  }

  /** A stretch, ready: queued for whisper (one at a time). */
  stretch(who, pcm, atMs) {
    this.queue.push({ who, pcm, at: Math.max(0, Math.round(this.offset[who] + atMs)) });
    while (this.queue.length > QUEUE_MAX) {
      const old = this.queue.shift();
      old.pcm.fill(0);
      this.onEvent({ kind: 'note', text: `notes: whisper fell behind; a stretch of ${old.who === 'you' ? 'your' : "the others'"} speech was dropped` });
    }
    this.pump();
  }

  pump() {
    if (this.busy) return;
    const next = this.queue.shift();
    if (!next) { if (this.stopping) this.finish(); return; }
    this.busy = true;
    Promise.resolve()
      .then(() => this.transcribe(next.pcm))
      .then((r) => {
        const text = String((r && r.text) || '').trim();
        if (text) this.onEvent({ kind: 'said', who: next.who, text, at: next.at });
      })
      .catch((err) => this.onEvent({ kind: 'note', text: `notes: whisper failed: ${String((err && err.message) || err).slice(0, 200)}` }))
      .finally(() => { next.pcm.fill(0); this.busy = false; this.pump(); });
  }

  /** That's all: both sides close, what is held is transcribed, then `stopped`. */
  stop() {
    if (!this.running || this.stopping) return;
    this.stopping = true;
    this.closeMic();
    this.killOthers();
    this.sides.you.flush();
    this.sides.others.flush();
    this.pump();
  }

  finish() {
    if (!this.running) return;
    this.running = false;
    this.onEvent({ kind: 'stopped' });
  }

  closeMic() { const m = this.mic; this.mic = null; if (m) { try { m.close(); } catch { /* gone */ } } }
  killOthers() { const c = this.child; this.child = null; if (c) { try { c.kill(); } catch { /* gone */ } } }
}

module.exports = { BYTES_PER_MS, PAUSE_MS, MIN_MS, MAX_MS, QUEUE_MAX, OTHERS_START_MS, PAREC_ARGS, findParec, Side, LinuxNotesListener };
