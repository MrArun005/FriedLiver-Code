// "Stop", "cancel", "wait" and "hold on" as they are said: a small recognizer (keywords-worker.js) that knows a few
// phrases and nothing else, several times quicker than whisper and never waiting for it. ears.js gives it each stretch
// of speech as it comes and decides what a phrase heard is worth. Nothing leaves this computer.
// No Electron here: fork() is given (utilityProcess.fork in the app, child_process.fork in the tests).
class Keywords {
  /** fork(): a process with postMessage or send, on('message'), on('exit') and kill(). */
  constructor({ fork, onFailure = () => {} }) {
    this.fork = fork;
    this.onFailure = onFailure;
    this.child = null;
    this.ready = false;
    this.failed = 0;
    this.id = 0;
    this.opened = null; // { id, onWord }
    this.hearing = new Map();
  }

  start() {
    if (this.child || this.failed >= 3) return;
    const child = (this.child = this.fork());
    const lost = (message) => {
      if (this.child !== child) return;
      this.child = null;
      this.ready = false;
      this.opened = null;
      for (const done of this.hearing.values()) done([]);
      this.hearing.clear();
      this.failed++;
      this.onFailure(new Error(message));
      try { child.kill(); } catch { /* gone */ }
    };
    child.on('message', (m) => {
      if (this.child !== child || !m) return;
      if (m.kind === 'ready') { this.ready = true; this.failed = 0; }
      else if (m.kind === 'error') lost(m.message);
      else if (m.kind === 'heard') { this.hearing.get(m.id)?.(m.words); this.hearing.delete(m.id); }
      else if (m.kind === 'word' && this.opened && m.id === this.opened.id) this.opened.onWord(m);
    });
    child.on('exit', () => lost('the recognizer for “stop” ended'));
  }

  tell(m) { if (this.child.postMessage) this.child.postMessage(m); else this.child.send(m); }

  /** A new stretch of speech: onWord({ means, phrase, firstMs, lastMs }) for each phrase in it. False when it is not ready. */
  open(onWord) {
    this.start();
    if (!this.ready) { this.opened = null; return false; }
    this.opened = { id: ++this.id, onWord };
    this.tell({ kind: 'open', id: this.id });
    return true;
  }

  /** Its sound, 16 kHz mono 16-bit. */
  push(pcm) {
    if (!this.opened || !pcm.length) return;
    const samples = new Float32Array(pcm.length >> 1);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    this.tell({ kind: 'sound', id: this.opened.id, samples });
  }

  /** Quiet after the words so far, so that they are decided now and not when as much quiet has really passed. */
  settle(ms = 500) { if (this.opened) this.tell({ kind: 'sound', id: this.opened.id, samples: new Float32Array(ms * 16) }); }

  close() {
    if (!this.opened) return;
    this.tell({ kind: 'close', id: this.opened.id });
    this.opened = null;
  }

  /** The phrases in sound that is at hand (her own voice): done(words) with the same as open's onWord; [] when not ready. */
  hear(samples, rate, done) {
    this.start();
    if (!this.ready) { done([]); return; }
    const n = Math.floor((samples.length * 16000) / rate);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i * rate) / 16000, j = Math.floor(x); out[i] = samples[j] * (1 - (x - j)) + (samples[j + 1] || 0) * (x - j); }
    const id = ++this.id;
    this.hearing.set(id, done);
    this.tell({ kind: 'hear', id, samples: out });
  }

  stop() {
    const child = this.child;
    this.child = null;
    this.ready = false;
    this.opened = null;
    try { child?.kill(); } catch { /* gone */ }
  }
}

module.exports = { Keywords };
