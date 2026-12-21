// The connection to the FriedLiver window voice goes to: the pipe (a socket on Linux) named in its link file in
// ~/.friedliver/companion, opened with that window's token. Lines go out in order; answers come back checked.
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const voice = require('./voice');

const DIR = path.join(os.homedir(), '.friedliver', 'companion');
/** How long a line with an id waits for the editor's `got` before it counts as not confirmed. */
const ACK_MS = 5000;
/** A new id for a line the editor is to confirm: short, and only the letters parseReply's id allows. */
function lineId() { return `t${crypto.randomBytes(6).toString('hex')}`; }
function runs(pid) { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } }

/** The editor window to talk to now, or null when none listens. */
function current(dir = DIR) {
  let texts = [];
  try {
    texts = fs.readdirSync(dir).filter((f) => /^voice-\d+\.json$/.test(f)).slice(0, 20).map((f) => {
      try { const p = path.join(dir, f); return fs.statSync(p).size <= 16_000 ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; }
    });
  } catch { /* no editor has written one */ }
  return voice.pickLink(texts, runs);
}

class VoiceLink {
  constructor(onReply, dir = DIR, { ackMs = ACK_MS } = {}) {
    this.onReply = onReply;
    this.dir = dir;
    this.ackMs = ackMs;
    this.socket = null;
    this.link = null;
    /** Whether the editor on this socket answers `got`: undefined until its `ready` says, true or false after. */
    this.acks = undefined;
    /** Lines written with an id, waiting for `got`: id -> { resolve, timer }. */
    this.pending = new Map();
  }

  /** Connected to the window most recently in front (reconnecting when that changed). Resolves false when none listens. */
  connect() {
    const link = current(this.dir);
    if (!link) { this.close(); return Promise.resolve(false); }
    if (this.socket && !this.socket.destroyed && this.link && this.link.pid === link.pid && this.link.address === link.address) return Promise.resolve(true);
    this.close();
    return new Promise((resolve) => {
      const socket = net.connect(link.address);
      let buffer = '';
      const fail = () => { if (this.socket === socket) this.close(); resolve(false); };
      socket.once('error', fail);
      socket.once('connect', () => {
        socket.off('error', fail);
        socket.on('error', () => { if (this.socket === socket) this.close(); });
        this.socket = socket;
        this.link = link;
        this.acks = undefined;
        socket.write(voice.wire.hello(link.token));
        resolve(true);
      });
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => {
        buffer += chunk;
        if (buffer.length > 2 * 1024 * 1024) { socket.destroy(); return; } // a call's notes fit in one line
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const l of lines) {
          const r = voice.parseReply(l.trim());
          if (!r) continue;
          // `got` is the link's own business: it settles a line, and is not a reply to show.
          if (r.type === 'got') { if (this.socket === socket) this.settle(r.id, 'sent'); continue; }
          if (r.type === 'ready' && this.socket === socket) {
            this.acks = r.acks;
            // An older editor never answers `got`: written is all that can be known, as before.
            if (!r.acks) for (const id of [...this.pending.keys()]) this.settle(id, 'sent');
          }
          this.onReply(r);
        }
      });
      socket.on('close', () => { if (this.socket === socket) { this.socket = null; this.link = null; this.settleAll('lost'); } });
    });
  }

  get workspace() { return this.socket && this.link ? this.link.workspace : null; }

  /** FriedLiver is starting for voice: what is sent waits until it listens. */
  get starting() { return !!this.startTimer; }

  /**
   * No FriedLiver window listens: start it with `open` (friedliver://open), leaving the one-time note that keeps its
   * Setup and Welcome pages and voice chats off screen (the editor's host/startHidden.ts; on Windows its window still
   * shows), and poll until it listens, up to `waitMs`. What is sent meanwhile is held, in order, and sent then.
   * `done(ok)` says how it went; false drops what was held (and each line's deliver() answers false: 'start').
   */
  startEditor(open, done = () => {}, { waitMs = 30_000, everyMs = 300, now = Date.now } = {}) {
    if (this.startTimer) return true;
    this.held = [];
    this.heldDone = [];
    this.onStarted = done;
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const note = path.join(this.dir, START_HIDDEN_FILE);
      try { fs.rmSync(note, { force: true }); } catch { /* never write through a link left there */ }
      fs.writeFileSync(note, JSON.stringify({ at: now() }), { mode: 0o600, flag: 'wx' });
    } catch { /* the editor then opens as usual */ }
    const began = now();
    this.startTimer = setInterval(async () => {
      if (this.polling) return;
      this.polling = true;
      try {
        if (await this.connect()) this.startEnded(true);
        else if (now() - began > waitMs) this.startEnded(false);
      } finally { this.polling = false; }
    }, everyMs);
    Promise.resolve().then(open).catch(() => this.startEnded(false));
    return true;
  }

  startEnded(ok) {
    if (!this.startTimer) return;
    clearInterval(this.startTimer);
    this.startTimer = null;
    const lines = this.held || [];
    const answers = this.heldDone || [];
    this.held = [];
    this.heldDone = [];
    // After the hello connect() wrote, on the same socket; each deliver() is answered once its line is written.
    lines.forEach((l, i) => {
      const answer = answers[i] || (() => {});
      if (!ok) return answer('start');
      if (l.id) return void this.writeConfirmed(l.text, l.id).then(answer);
      answer(this.write(l.text) ? 'sent' : 'lost');
    });
    this.onStarted(ok);
  }

  /**
   * Stop: nothing said or typed before it may still go to the editor once it starts. What is held is dropped; a
   * start still in progress goes on, and what is sent after this is held as before. How many lines were dropped;
   * each deliver() of them answers false ('stopped').
   */
  dropHeld() {
    const answers = this.heldDone || [];
    const n = (this.held || []).length;
    this.held = [];
    this.heldDone = [];
    for (const answer of answers) if (answer) answer('stopped');
    return n;
  }

  get open() { return !!(this.socket && !this.socket.destroyed); }

  write(text) {
    if (!this.open) return false;
    this.socket.write(text);
    return true;
  }

  send(text) { this.deliverHow(text); }

  /** A new id for a line to be confirmed (wire.typed(text, id)). */
  newId() { return lineId(); }

  /**
   * Writes a line that carries `id` and answers once the editor confirms it: 'sent' on its `got` (or, from an older
   * editor whose `ready` says it never confirms, once written), 'lost' when the link closes first or nothing listens,
   * 'unconfirmed' when no `got` came within ackMs. Only 'sent' may clear a draft.
   */
  writeConfirmed(text, id) {
    if (!this.write(text)) return Promise.resolve('lost');
    if (this.acks === false) return Promise.resolve('sent');
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.settle(id, 'unconfirmed'), this.ackMs);
      timer.unref?.();
      this.pending.set(id, { resolve, timer });
    });
  }

  settle(id, how) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    p.resolve(how);
  }

  settleAll(how) { for (const id of [...this.pending.keys()]) this.settle(id, how); }

  /**
   * Send a line and say whether it reached the editor: true once it was written to the editor's socket (at once, or,
   * held while FriedLiver starts, once it listens), false when nothing listens, the start failed, or Stop dropped it.
   */
  deliver(text) { return this.deliverHow(text).then((how) => how === 'sent'); }

  /**
   * As deliver(), saying how it went: 'sent', 'start' (FriedLiver did not start), 'stopped' (Stop dropped it), 'lost',
   * or, for a line with an `id`, 'unconfirmed' (written, but the editor did not say it took it: writeConfirmed).
   */
  deliverHow(text, id) {
    if (!text) return Promise.resolve('lost');
    if (this.startTimer && !this.open) {
      if (this.held.length >= 1000) return Promise.resolve('lost');
      return new Promise((resolve) => { this.held.push({ text, id }); this.heldDone.push(resolve); });
    }
    if (id) return this.writeConfirmed(text, id);
    return Promise.resolve(this.write(text) ? 'sent' : 'lost');
  }

  close() {
    if (this.socket) { this.socket.destroy(); this.socket = null; this.link = null; }
    this.settleAll('lost');
  }
}

const START_HIDDEN_FILE = 'start-hidden';

module.exports = { VoiceLink, current, START_HIDDEN_FILE, ACK_MS };
