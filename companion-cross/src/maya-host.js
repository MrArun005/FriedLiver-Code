// The app's side of Maya's voice: starts maya-worker.js in its own process when a reply is to be said (or a request
// is on its way, so the model is loaded by the time the answer comes), passes the sound on piece by piece, and ends
// the process after a quiet spell so an idle Companion holds none of the model's memory.
// No Electron here: fork() is given (utilityProcess.fork in the app, a stand-in in test/run.js).

/** How long the voice stays loaded after it last spoke: a conversation keeps it, a quiet afternoon does not. */
const IDLE_MS = 5 * 60_000;
/** Samples a second, as maya.js makes them (not taken from there: that would load the voice's runtime here). */
const RATE = 24_000;

/**
 * An answer that broke off after its first pieces ends there, with a moment of quiet as its last one: with no last piece the
 * player waited for it for ever, and she took herself to be speaking still and no longer heard her name.
 */
function cutShort(c) {
  if (c.pieces) c.onPiece?.({ samples: new Float32Array(RATE / 10), rate: RATE, text: '', last: true });
}

class MayaHost {
  /** fork(): a process with postMessage, on('message'), on('exit') and kill(). */
  constructor({ fork, idleMs = IDLE_MS, now = () => Date.now() } = {}) {
    this.fork = fork;
    this.idleMs = idleMs;
    this.now = now;
    this.child = null;
    this.seq = 0;
    this.current = null; // { id, onPiece, onDone, onError, pieces }
    this.idle = null;
    this.broken = null; // why the voice cannot start (in plain words), once it has failed to
  }

  start() {
    if (this.child) return this.child;
    const child = this.fork();
    this.child = child;
    child.on('message', (m) => this.message(m));
    child.on('exit', () => {
      if (this.child !== child) return;
      this.child = null;
      const c = this.current;
      this.current = null;
      // It ended before saying anything (its runtime would not load, say): the system's voice takes over for this run.
      clearTimeout(c?.timer);
      if (c && !c.pieces) this.broken = this.broken || "Maya's voice could not start";
      if (c) { cutShort(c); c.onError?.(new Error("Maya's voice stopped"), c.pieces); }
    });
    this.touch();
    return child;
  }

  /** Load the model now, if it is not: a request is on its way and its answer will be said. */
  warm() {
    if (this.broken) return;
    this.start().postMessage({ kind: 'warm' });
  }

  /**
   * Says text: onPiece({ samples, rate, last }) for each piece in order, then onDone(); onError(err, piecesSoFar) if it
   * fails. A new reply replaces one still being made. Returns the reply's id.
   */
  say(text, { onPiece, onDone, onError } = {}) {
    this.cancel();
    const id = ++this.seq;
    this.current = { id, onPiece, onDone, onError, pieces: 0 };
    this.start().postMessage({ kind: 'say', id, text });
    this.touch();
    return id;
  }

  /** Stop the reply being made (what has played already is the player's to stop). */
  cancel() {
    const c = this.current;
    if (!c) return;
    clearTimeout(c.timer);
    this.current = null;
    this.child?.postMessage({ kind: 'cancel', id: c.id });
  }

  message(m) {
    if (!m || typeof m !== 'object') return;
    this.touch();
    if (m.kind === 'error' && m.id == null) { this.broken = m.message; return; }
    const c = this.current;
    if (!c || m.id !== c.id) return;
    // The worker can block its own timers during inference. Buffer here so
    // playback starts on time, or immediately if the next piece is ready.
    clearTimeout(c.timer);
    if (m.kind === 'piece') {
      c.flush?.();
      if (this.current !== c) return;
      const emit = () => {
        c.flush = null;
        if (this.current !== c) return;
        c.pieces++;
        c.onPiece?.({ samples: m.samples, rate: m.rate, text: String(m.text || ''), last: !!m.last });
      };
      if (!c.pieces && !m.last && m.leadMs > 100) {
        c.flush = emit;
        c.timer = setTimeout(emit, Math.min(2300, m.leadMs));
      } else emit();
      return;
    }
    if (m.kind === 'done') { this.current = null; c.onDone?.(); return; }
    if (m.kind === 'error') {
      this.current = null;
      this.broken = this.broken || (c.pieces ? null : m.message);
      cutShort(c);
      c.onError?.(new Error(m.message), c.pieces);
    }
  }

  touch() {
    clearTimeout(this.idle);
    if (!this.idleMs) return;
    this.idle = setTimeout(() => { if (!this.current) this.stop(); else this.touch(); }, this.idleMs);
    this.idle.unref?.();
  }

  /** End the process: its memory goes back to the system. */
  stop() {
    clearTimeout(this.idle);
    clearTimeout(this.current?.timer);
    const child = this.child;
    this.child = null;
    this.current = null;
    try { child?.kill(); } catch { /* already gone */ }
  }
}

module.exports = { MayaHost, IDLE_MS };
