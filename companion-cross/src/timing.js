// How long each part of a spoken request takes, counted from when the last word ended (by the sound itself): to the
// words, Maya's first sound, the first step done in an app, and the result; and from "stop" to her silence and to the
// editor's "stopped". In memory only: the last few, never the words. With COMPANION_DEBUG each is printed as one line.
// No Electron here: test/ears.js.
const KEEP = 50;

class Timing {
  constructor({ now = Date.now, print = null } = {}) { this.now = now; this.print = print; this.done = []; this.open = null; this.stop = null; }

  /** A request was heard: its last word ended at `wordEndAt` (unknown: counted from now, and said so). */
  heard(wordEndAt) {
    this.finish();
    this.open = { what: 'request', from: Number.isFinite(wordEndAt) ? wordEndAt : this.now(), ...(Number.isFinite(wordEndAt) ? {} : { rough: true }) };
    this.mark('words');
  }

  /** One of words, taken, sound, action, result: the first of each counts. */
  mark(name) {
    const r = this.open;
    if (!r || r[name] !== undefined) return;
    r[name] = Math.round(this.now() - r.from);
    if (name === 'result') this.finish();
  }

  /** Her sound paused or was cut because somebody spoke: her silence after a "stop" counts from there. */
  hushed(on) { this.hushedAt = on ? this.now() : null; }

  finish() { if (this.open) this.keep(this.open); this.open = null; }

  /** "Stop" (or "wait") was taken: the word ended at wordEndAt. `speaking`: she was, so her silence is waited for. */
  stopping(means, wordEndAt, speaking) {
    if (means === 'stop') this.finish();
    if (this.stop) this.keep(this.stop);
    // Already silent since she was spoken over: usually before the word ended, so below 0.
    const silent = speaking && this.hushedAt ? { silent: Math.round(this.hushedAt - wordEndAt) } : {};
    this.hushedAt = null;
    this.stop = { what: means, from: wordEndAt, taken: Math.round(this.now() - wordEndAt), ...silent, wants: [...(speaking ? ['silent'] : []), 'stopped'] };
  }

  /** silent: her sound was cut; stopped: the editor said it stopped (or holds). */
  stopped(name) {
    const r = this.stop;
    if (!r || r[name] !== undefined) return;
    r[name] = Math.round(this.now() - r.from);
    if (r.wants.every((w) => r[w] !== undefined)) { this.keep(r); this.stop = null; }
  }

  keep(r) {
    const rest = { ...r };
    delete rest.from;
    delete rest.wants;
    this.done = [...this.done, rest].slice(-KEEP);
    this.print?.(`timing: ${JSON.stringify(rest)}`);
  }
}

module.exports = { Timing };
