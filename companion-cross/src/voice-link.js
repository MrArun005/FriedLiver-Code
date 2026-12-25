// The connection to the FriedLiver window voice goes to: the pipe (a socket on Linux) named in its link file in
// ~/.friedliver/companion, opened with that window's token. Lines go out in order; answers come back checked.
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const voice = require('./voice');

const DIR = path.join(os.homedir(), '.friedliver', 'companion');
/**
 * How long a typed line waits for the editor's `got` before it counts as not sent ('unanswered'). The editor answers as
 * soon as it has read the line (host/voiceLink.ts), so this is long only for an editor busy starting up.
 */
const ACK_MS = 8000;
/** Of an answer that has not come whole yet, from a window that only waits, at most this much is kept. */
const MAX_WAITING = 64 * 1024;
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
    /** Whether the editor on this socket answers `got`: undefined until its `ready`, then what that said. */
    this.acks = undefined;
    /** Typed lines written and waiting for their `got`: id -> { answer, timer }. */
    this.awaiting = new Map();
    /** The windows talked to since the start: a stop goes to each, not only to the one in front now. */
    this.used = new Map();
    /**
     * The windows told to wait, by address: { socket, on (undefined until it answered), going (told to go on, not answered
     * yet), skip (answers still due to a "go on" that a newer "wait" overtook) }; empty when none is.
     */
    this.holding = new Map();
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
        this.used.set(link.address, link);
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
          if (this.socket === socket) this.heard(r);
          // `got` is the link's own: it settles a typed line and is never shown.
          if (r.type === 'ready' && r.held) this.holding.set(link.address, { socket, on: true });
          if (['stopped', 'done', 'error'].includes(r.type) && !r.working) this.holding.delete(link.address);
          if (r.type === 'held' && this.holding.has(link.address)) this.heldBy(link.address, r);
          else if (r.type !== 'got') this.onReply(r);
        }
      });
      socket.on('close', () => { if (this.holding.get(link.address)?.socket === socket) this.heldBy(link.address, { type: 'held', on: false, over: true }); if (this.socket === socket) { this.socket = null; this.link = null; this.answerAll('lost'); } });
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
      if (!ok) answer('start');
      else this.writeAcked(l.text, l.id).then(answer);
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

  /**
   * Stop, now: on the connection there is, and to every other window still running that was talked to before (the
   * person may have brought another window forward since a task began). Never starts or waits for FriedLiver.
   */
  stopAll() {
    this.dropHeld();
    const told = this.write(voice.wire.stop());
    const waited = this.holding;
    this.holding = new Map();
    for (const link of this.used.values()) {
      if (told && this.link && this.link.address === link.address) continue;
      // On the connection its "wait" came by, so that it is stopped before that one closes.
      const h = waited.get(link.address);
      if (h && !h.socket.destroyed && h.socket.writable) { h.socket.end(voice.wire.stop()); continue; }
      if (!runs(link.pid)) { this.used.delete(link.address); continue; }
      const s = net.connect(link.address, () => s.end(voice.wire.hello(link.token) + voice.wire.stop()));
      s.on('error', () => {});
      s.resume();
      s.setTimeout(3000, () => s.destroy());
    }
    return told;
  }

  /**
   * "Wait": like a stop, to every window that was talked to. The other windows' connections stay open while they wait,
   * so that each knows the Companion that can say "go on" is still there. Answered once for all of them (heldBy).
   */
  holdAll() {
    const told = this.write(voice.wire.hold());
    const again = (h, socket) => ({ socket, on: h && !h.going ? h.on : undefined, going: false, skip: h ? (h.skip || 0) + (h.going ? 1 : 0) : 0 });
    if (told) this.holding.set(this.link.address, again(this.holding.get(this.link.address), this.socket));
    for (const link of this.used.values()) {
      if (told && this.link.address === link.address) continue;
      if (!runs(link.pid)) { this.used.delete(link.address); continue; }
      const had = this.holding.get(link.address);
      if (had && !had.going && !had.socket.destroyed) { had.socket.write(voice.wire.hold()); continue; }
      const s = net.connect(link.address, () => s.write(voice.wire.hello(link.token) + voice.wire.hold()));
      this.holding.set(link.address, { socket: s, on: undefined });
      const gone = () => { if (this.holding.get(link.address)?.socket === s) this.heldBy(link.address, { type: 'held', on: false, over: true }); };
      let buffer = '';
      s.setEncoding('utf8');
      s.on('data', (chunk) => {
        const lines = (buffer + chunk).split('\n');
        buffer = lines.pop().slice(-MAX_WAITING);
        for (const l of lines) { const r = voice.parseReply(l.trim()); if (r && r.type === 'held' && this.holding.get(link.address)?.socket === s) this.heldBy(link.address, r); }
      });
      s.on('error', () => {});
      s.on('close', gone);
    }
    return told || this.holding.size > 0;
  }

  /** A window answered a "wait", or what it held is over: the Companion hears it once, for all windows. */
  heldBy(address, r) {
    const h = this.holding.get(address);
    if (!r.on && h.skip) { h.skip--; return; }
    if (h.going && r.on) return;
    if (r.on) {
      const before = [...this.holding.values()].some((x) => x.on);
      const again = h.on;
      h.on = true;
      if (!before || again) this.onReply(r);
      return;
    }
    this.holding.delete(address);
    if (h.socket !== this.socket) h.socket.end();
    if (![...this.holding.values()].some((x) => x.on !== false)) this.onReply(r);
  }

  /** "Go on": to every window that waits. The one in front answers when it does; the others are done with. */
  goAll() {
    for (const [address, h] of [...this.holding]) {
      if (h.socket.destroyed) { this.holding.delete(address); continue; }
      if (h.socket === this.socket) { h.socket.write(voice.wire.go()); h.going = true; continue; }
      this.holding.delete(address);
      h.socket.end(voice.wire.go());
    }
    if (!this.holding.size) this.onReply({ type: 'held', on: false });
  }

  get open() { return !!(this.socket && !this.socket.destroyed); }

  /** What the editor's reply says about typed lines waiting: `got` settles one; a `ready` without acks, all of them. */
  heard(r) {
    if (r.type === 'got') this.answer(r.id, 'sent');
    else if (r.type === 'ready') {
      this.acks = r.acks;
      // An older editor never answers `got`: written is all that can be known there, as before.
      if (!r.acks) this.answerAll('sent');
    }
  }

  /**
   * Writes a line and answers how it went: 'lost' when nothing listens; without an id, or to an older editor whose
   * `ready` said it never answers, 'sent' once written; with an id, 'sent' only on the editor's `got` for it,
   * 'unanswered' when none came within ackMs, 'lost' when the link closed first.
   */
  writeAcked(text, id) {
    if (!this.write(text)) return Promise.resolve('lost');
    if (!id || this.acks === false) return Promise.resolve('sent');
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.answer(id, 'unanswered'), this.ackMs);
      timer.unref?.();
      this.awaiting.set(id, { answer: resolve, timer });
    });
  }

  answer(id, how) {
    const w = this.awaiting.get(id);
    if (!w) return;
    this.awaiting.delete(id);
    clearTimeout(w.timer);
    w.answer(how);
  }

  answerAll(how) { for (const id of [...this.awaiting.keys()]) this.answer(id, how); }

  /** A new id for a typed line the editor is to answer `got` for. */
  newId() { return `t${crypto.randomBytes(6).toString('hex')}`; }

  write(text) {
    if (!this.open) return false;
    this.socket.write(text);
    return true;
  }

  send(text) { this.deliverHow(text); }

  /**
   * Send a line and say whether it reached the editor: true once it was written to the editor's socket (at once, or,
   * held while FriedLiver starts, once it listens), false when nothing listens, the start failed, or Stop dropped it.
   */
  deliver(text) { return this.deliverHow(text).then((how) => how === 'sent'); }

  /**
   * As deliver(), saying how it went: 'sent', 'start' (FriedLiver did not start), 'stopped' (Stop dropped it), 'lost',
   * or, for a line with an `id` (wire.typed(text, id)), 'unanswered': written, but FriedLiver never said it got it
   * (writeAcked). Only 'sent' may clear a draft.
   */
  deliverHow(text, id) {
    if (!text) return Promise.resolve('lost');
    if (this.startTimer && !this.open) {
      if (this.held.length >= 1000) return Promise.resolve('lost');
      return new Promise((resolve) => { this.held.push({ text, id }); this.heldDone.push(resolve); });
    }
    return this.writeAcked(text, id);
  }

  close() {
    // One that holds work stays connected: it is where "go on" and "stop" must go.
    if (this.socket) { if (this.holding.get(this.link?.address)?.socket !== this.socket) this.socket.destroy(); this.socket = null; this.link = null; }
    this.answerAll('lost');
  }
}

const START_HIDDEN_FILE = 'start-hidden';

module.exports = { VoiceLink, current, START_HIDDEN_FILE, ACK_MS };
