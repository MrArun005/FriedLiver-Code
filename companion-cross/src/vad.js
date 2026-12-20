// When the person has stopped talking (voice activity detection), for whisper.js: the microphone's samples come in
// as they are heard (16 kHz mono 16-bit, from voice-win.js's helper) and are kept in memory only, from just before
// the speech starts. After a short pause (300 ms) the words so far are transcribed at once, while the person may
// still go on: if they do, that transcript is dropped and the whole is done again at the next pause; if they don't,
// it is the request, about two seconds sooner than waiting out a long silence. Energy-based, with a noise floor that
// follows the room. Pure (time is the audio's own), so test/run.js checks it and CI replays recorded speech through it.

const RATE = 16000;
const FRAME = 320; // 20 ms

/** RMS of 16-bit samples in a Buffer, [from, to) in samples. */
function rms(buf, from, to) {
  let sum = 0;
  for (let i = from; i < to; i++) { const s = buf.readInt16LE(i * 2); sum += s * s; }
  return Math.sqrt(sum / Math.max(1, to - from));
}

class Endpointer {
  constructor({ pauseMs = 300, endMs = 1500, prerollMs = 300, minRms = 300, startFrames = 3 } = {}) {
    Object.assign(this, { pauseMs, endMs, prerollMs, minRms, startFrames });
    this.floor = minRms / 3;
    this.samples = 0; // heard so far, in samples
    this.pending = Buffer.alloc(0); // under one frame
    this.pre = []; // frames before speech, for the pre-roll
    this.kept = []; // frames from the pre-roll on
    this.keptBytes = 0;
    this.run = 0; // loud frames in a row
    this.started = false;
    this.lastSpeech = 0; // ms
    this.paused = false;
    this.ended = false;
    this.level = 0;
  }

  get nowMs() { return Math.round((this.samples * 1000) / RATE); }
  /** Where the speech last ended, in ms of audio. */
  get speechEndMs() { return this.lastSpeech; }
  get heardSpeech() { return this.started; }

  /** Adds samples; returns what happened: [{ type: 'start' | 'pause' | 'resume' | 'end', atMs }]. */
  push(chunk) {
    const events = [];
    const buf = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    let at = 0;
    for (; at + FRAME * 2 <= buf.length; at += FRAME * 2) {
      const frame = Buffer.from(buf.subarray(at, at + FRAME * 2));
      this.samples += FRAME;
      const e = rms(frame, 0, FRAME);
      this.level = Math.min(1, e / 8000);
      const loud = e > Math.max(this.minRms, this.floor * 3);
      if (!loud) this.floor = this.floor * 0.95 + e * 0.05;
      this.run = loud ? this.run + 1 : 0;
      if (this.started) { this.kept.push(frame); this.keptBytes += frame.length; }
      else {
        this.pre.push(frame);
        if (this.pre.length > Math.ceil(this.prerollMs / 20) + this.startFrames) this.pre.shift();
      }
      if (loud && !this.started && this.run >= this.startFrames) {
        this.started = true;
        this.kept = this.pre;
        this.keptBytes = this.kept.reduce((n, f) => n + f.length, 0);
        this.pre = [];
        events.push({ type: 'start', atMs: this.nowMs });
      }
      if (loud && this.started) {
        this.lastSpeech = this.nowMs;
        if (this.paused) { this.paused = false; events.push({ type: 'resume', atMs: this.nowMs }); }
        this.ended = false;
      }
      if (this.started && !loud) {
        const quiet = this.nowMs - this.lastSpeech;
        if (!this.paused && quiet >= this.pauseMs) { this.paused = true; events.push({ type: 'pause', atMs: this.nowMs }); }
        if (!this.ended && quiet >= this.endMs) { this.ended = true; events.push({ type: 'end', atMs: this.nowMs }); }
      }
    }
    this.pending = Buffer.from(buf.subarray(at));
    return events;
  }

  /**
   * How much quiet ends the speech from now on: longer while the words so far stop mid-thought (voice-win.js
   * WhisperListener). The end may come again at the new length, even if it came at the old one.
   */
  setEnd(endMs) {
    if (endMs === this.endMs) return;
    this.endMs = endMs;
    this.ended = false;
  }

  /** The speech kept so far (with its pre-roll), up to where it last ended plus a little quiet. */
  audio(tailMs = 200) {
    const all = Buffer.concat(this.kept);
    const keptStartMs = this.nowMs - (all.length / 2 / RATE) * 1000;
    const until = Math.min(all.length, Math.max(0, Math.round(((this.lastSpeech + tailMs - keptStartMs) * RATE) / 1000)) * 2);
    return all.subarray(0, until);
  }

  /** Forgets everything heard (privacy: nothing outlives the request). */
  clear() { this.kept = []; this.pre = []; this.keptBytes = 0; this.pending = Buffer.alloc(0); }
}

/** A WAV file's samples as 16 kHz mono 16-bit PCM (CI replays recorded speech). Null when it is not 16-bit PCM. */
function readWav(b) {
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') return null;
  let fmt = null;
  let data = null;
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(at + 8), channels: b.readUInt16LE(at + 10), rate: b.readUInt32LE(at + 12), bits: b.readUInt16LE(at + 22) };
    else if (id === 'data') { data = b.subarray(at + 8, Math.min(b.length, at + 8 + size)); break; }
    at += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.format !== 1 || fmt.bits !== 16 || !fmt.channels) return null;
  const n = Math.floor(data.length / 2 / fmt.channels);
  const mono = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < fmt.channels; c++) s += data.readInt16LE((i * fmt.channels + c) * 2);
    mono[i] = s / fmt.channels;
  }
  const outN = Math.floor((n * RATE) / fmt.rate);
  const out = Buffer.alloc(outN * 2);
  for (let i = 0; i < outN; i++) {
    const x = (i * fmt.rate) / RATE;
    const j = Math.floor(x);
    const f = x - j;
    const v = mono[j] * (1 - f) + (j + 1 < n ? mono[j + 1] : mono[j]) * f;
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), i * 2);
  }
  return out;
}

module.exports = { RATE, FRAME, rms, Endpointer, readWav };
