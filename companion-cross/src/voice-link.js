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
/** A window that has not answered "wait" or "go on" by then: the person is told that it cannot be told. */
const HELD_MS = 2000;
function runs(pid) { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } }

/** The editor window to talk to now, or null when none listens. */
function current(dir = DIR, target = '') {
  let texts = [];
  try {
    texts = fs.readdirSync(dir).filter((f) => /^voice-\d+\.json$/.test(f)).slice(0, 20).map((f) => {
      try { const p = path.join(dir, f); return fs.statSync(p).size <= 16_000 ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; }
    });
  } catch { /* no editor has written one */ }
  return voice.pickLink(texts, runs, target);
}

class VoiceLink {
  constructor(onReply, dir = DIR, { ackMs = ACK_MS, heldMs = HELD_MS, onGone = () => {} } = {}) {
    this.onReply = onReply;
    this.dir = dir;
    this.ackMs = ackMs;
    this.heldMs = heldMs;
    /** The window's side closed (not this one's): { pid, file }. */
    this.onGone = onGone;
    this.socket = null;
    this.link = null;
    /** Whether the editor on this socket answers `got`: undefined until its `ready`, then what that said. */
    this.acks = undefined;
    /** Typed lines written and waiting for their `got`: id -> { answer, timer }. */
    this.awaiting = new Map();
    /** The windows talked to since the start: a stop goes to each, not only to the one in front now. */
    this.used = new Map();
    /**
     * The windows told to wait, by address: { socket, on (whether it said that it holds), due (it has not answered the
     * latest "wait" yet), going (told to go on, not answered yet), skip (answers still due to a "go on" that a newer
     * "wait" overtook) }; empty when none is.
     */
    this.holding = new Map();
    /** The latest "wait" was one nobody asked for yet (a voice came); and whether it was answered to the Companion. */
    this.quiet = false;
    this.told = false;
    this.heldTimer = null;
  }

  /** Connected to the window most recently in front (reconnecting when that changed). Resolves false when none listens. */
  connect(target = '') {
    if (this.projectPinned) return Promise.resolve(!!this.open);
    const link = current(this.dir, target);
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
          if (this.socket === socket) {
            if (r.type === 'done' || r.type === 'stopped' || r.type === 'error') this.projectPinned = false;
            this.heard(r);
          }
          // `got` is the link's own: it settles a typed line and is never shown.
          if (r.type === 'ready' && r.held) this.holding.set(link.address, { socket, on: true });
          if (['stopped', 'done', 'error'].includes(r.type) && !r.working) this.holding.delete(link.address);
          if (r.type === 'held' && this.holding.has(link.address)) this.heldBy(link.address, r);
          else if (r.type !== 'got') this.onReply(r);
        }
      });
      socket.on('close', () => { this.lostHold(link.address, socket); if (this.socket === socket) { this.close(); this.onGone({ pid: link.pid, file: path.join(this.dir, `voice-${link.pid}.json`) }); } });
    });
  }

  get workspace() { return this.socket && this.link ? this.link.workspace : null; }

  /** FriedLiver is starting for voice: what is sent waits until it listens. */
  get starting() { return !!this.startTimer; }
  /** Once that start has ended: whether it listens. */
  whenStarted() { return this.startTimer ? new Promise((done) => { (this.waiters ||= []).push(done); }) : Promise.resolve(this.open); }

  /**
   * No FriedLiver window listens: start it with `open` (friedliver://open), leaving the one-time note that keeps its
   * Setup and Welcome pages and voice chats off screen (the editor's host/startHidden.ts; on Windows its window still
   * shows), and poll until it listens, up to `waitMs`. What is sent meanwhile is held, in order, and sent then.
   * `behind`: it is started with no window at all (behind.js), and ends by itself some time after she is gone.
   * `instead`: tried once, as a start of its own, when `open` failed or nothing listened after `insteadMs`.
   * `done(ok)` says how it went; false drops what was held (and each line's deliver() answers false: 'start').
   */
  startEditor(open, done = () => {}, { waitMs = 30_000, everyMs = 300, now = Date.now, behind = false, instead = null, insteadMs = 20_000 } = {}) {
    if (this.startTimer) return true;
    this.held = [];
    this.heldDone = [];
    this.onStarted = done;
    const noteIt = (hidden) => {
      try {
        fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
        const note = path.join(this.dir, START_HIDDEN_FILE);
        try { fs.rmSync(note, { force: true }); } catch { /* never write through a link left there */ }
        fs.writeFileSync(note, JSON.stringify({ at: now(), ...(hidden ? { behind: true } : {}) }), { mode: 0o600, flag: 'wx' });
      } catch { /* the editor then opens as usual */ }
    };
    noteIt(behind);
    let began = now();
    /** The other way, once; false when there is none left. */
    const other = () => {
      const way = instead;
      instead = null;
      if (!way || !this.startTimer) return false;
      began = now();
      noteIt(false);
      Promise.resolve().then(way).catch(() => this.startEnded(false));
      return true;
    };
    this.startTimer = setInterval(async () => {
      if (this.polling) return;
      this.polling = true;
      try {
        if (await this.connect()) this.startEnded(true);
        else if (instead && now() - began > insteadMs) other();
        else if (now() - began > waitMs) this.startEnded(false);
      } finally { this.polling = false; }
    }, everyMs);
    Promise.resolve().then(open).catch(() => { if (!other()) this.startEnded(false); });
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
    (this.waiters || []).splice(0).forEach((done) => done(ok));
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
    clearTimeout(this.heldTimer);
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
   * so that each knows the Companion that can say "go on" is still there. Answered once for all of them (heldBy); when
   * one has not answered by heldMs, that is told (`unsure`), whatever the others said. `quiet`: voice.wire.hold. False
   * when there is no window to tell.
   */
  holdAll(quiet = false) {
    const told = this.write(voice.wire.hold(quiet));
    this.quiet = quiet;
    this.told = false;
    const again = (h, socket) => ({ socket, on: !!h && !h.going && !!h.on, due: true, going: false, skip: h ? (h.skip || 0) + (h.going ? 1 : 0) : 0 });
    if (told) this.holding.set(this.link.address, again(this.holding.get(this.link.address), this.socket));
    for (const link of this.used.values()) {
      if (told && this.link.address === link.address) continue;
      if (!runs(link.pid)) { this.used.delete(link.address); continue; }
      const had = this.holding.get(link.address);
      if (had && !had.socket.destroyed) { this.holding.set(link.address, again(had, had.socket)); had.socket.write(voice.wire.hold(quiet)); continue; }
      const s = net.connect(link.address);
      s.write(voice.wire.hello(link.token) + voice.wire.hold(quiet)); // now, so that a "go on" said before it is connected comes after it
      this.holding.set(link.address, again(undefined, s));
      let buffer = '';
      s.setEncoding('utf8');
      s.on('data', (chunk) => {
        const lines = (buffer + chunk).split('\n');
        buffer = lines.pop().slice(-MAX_WAITING);
        for (const l of lines) { const r = voice.parseReply(l.trim()); if (r && r.type === 'held' && this.holding.get(link.address)?.socket === s) this.heldBy(link.address, r); }
      });
      s.on('error', () => {});
      s.on('close', () => this.lostHold(link.address, s));
    }
    this.watchHeld((h) => h.due, { type: 'held', on: true, unsure: true });
    return told || this.holding.size > 0;
  }

  /** After heldMs, once: some window has not answered (`waits`), so `tell` is said. */
  watchHeld(waits, tell) {
    clearTimeout(this.heldTimer);
    this.heldTimer = setTimeout(() => {
      const silent = [...this.holding].filter(([, h]) => waits(h));
      if (!silent.length) return;
      // Told to go on and silent: there is nothing more to wait for from it.
      if (!tell.on) for (const [address, h] of silent) { this.holding.delete(address); if (h.socket !== this.socket) h.socket.end(); }
      if (!this.quiet || !tell.on) this.onReply(this.quiet ? { ...tell, quiet: true } : tell);
    }, this.heldMs);
    this.heldTimer.unref?.();
  }

  /** A window answered a "wait", or what it held is over: the Companion hears it once, for all windows. */
  heldBy(address, r) {
    const h = this.holding.get(address);
    // Answers to a "wait" and a "go on" that a newer "wait" overtook.
    if (h.skip) { if (!r.on) h.skip--; return; }
    if (h.going && r.on) return;
    if (r.on) {
      h.on = true;
      if (r.quiet && !this.quiet) return; // still the noise's, and the person said "wait" since
      h.due = false;
      if (!this.told) { this.told = true; this.onReply(r); }
      return;
    }
    this.holding.delete(address);
    if (h.socket !== this.socket) h.socket.end();
    if (!this.holding.size) this.onReply(r);
  }

  /**
   * The connection to a window that was told to wait broke. When it had said that it holds, it still does, and asks the
   * person on its own screen (the editor's voiceRun.ts left).
   */
  lostHold(address, socket) {
    const h = this.holding.get(address);
    if (h?.socket !== socket) return;
    this.holding.delete(address);
    if (h.on || h.due || h.going) this.onReply({ type: 'held', on: [...this.holding.values()].some((x) => !x.going), lost: true });
  }

  /**
   * "Go on": to every window that waits; told once, when each has answered (or has not, by heldMs). False when no window
   * could be told: nothing goes on then, and nothing is said here. `quiet`: ends a quiet hold (voice.wire.go).
   */
  goAll(quiet = false) {
    this.quiet = quiet;
    let told = false;
    for (const [address, h] of [...this.holding]) {
      if (h.socket.destroyed || !h.socket.writable) { this.holding.delete(address); continue; }
      h.socket.write(voice.wire.go(quiet));
      h.going = true;
      told = true;
    }
    this.watchHeld((h) => h.going, { type: 'held', on: false, unsure: true });
    return told;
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
    const lostProject = this.projectPinned;
    this.projectPinned = false;
    // One that holds work stays connected: it is where "go on" and "stop" must go.
    if (this.socket) { if (this.holding.get(this.link?.address)?.socket !== this.socket) this.socket.destroy(); this.socket = null; this.link = null; }
    this.answerAll('lost');
    if (lostProject) this.onReply({ type: 'error', message: 'Project connection lost. Check FriedLiver before resuming.' });
  }
}

const START_HIDDEN_FILE = 'start-hidden';

module.exports = { VoiceLink, current, START_HIDDEN_FILE, ACK_MS };
