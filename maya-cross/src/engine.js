// Her engine, and what it says: the same Node script her Mac app runs (extensions/friedliver-agents/src/standalone),
// spoken to in JSON lines over its own input and output (wire.ts). maya-app/Sources/Maya/Engine.swift in this app's words.
const { EventEmitter } = require('events');

const NOTHING = { ready: false, busy: false, request: '', cards: [], steps: [], answer: '', next: [], note: '', trouble: '', held: '', found: [], here: [], online: null };
const SETTINGS = { agent: 'claude', asks: 'steps', works: 'front', small: true };
const KEPT = 64 * 1024 * 1024;

/**
 * Events: 'change'; 'began', a job begins, also one off the list; 'over', it ended; 'aloud' (text, { final }), what she
 * says when she is talked with.
 */
class Maya extends EventEmitter {
  /** spawn() starts the engine and gives its process; keys: { get(url) } (keys.js). */
  constructor({ spawn, keys = { get: () => undefined }, log = () => {} }) {
    super();
    Object.assign(this, { start_: spawn, keys, log }, structuredClone(NOTHING), { settings: { ...SETTINGS } });
    this.starts = 0;
    this.quitting = false;
  }

  /** What the pages show. */
  get state() {
    const out = { settings: this.settings };
    for (const k of Object.keys(NOTHING)) out[k] = this[k];
    return out;
  }
  get step() { return this.steps.findLast((s) => s.state === 'running') ?? this.steps.at(-1); }

  set(more) {
    Object.assign(this, more);
    this.emit('change');
  }

  start() {
    let child;
    try {
      child = this.start_();
    } catch (err) {
      return this.set({ trouble: `Maya could not start: ${err.message}` });
    }
    this.child = child;
    this.starts++;
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buffer += d;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      if (buffer.length > KEPT) buffer = '';
      for (const line of lines) {
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m && typeof m === 'object') this.heard(m);
      }
    });
    child.stderr?.on('data', (d) => this.log(String(d)));
    child.stdin.on('error', () => {});
    let over = false;
    const ended = (err) => {
      if (over) return;
      over = true;
      if (err) this.log(`engine: ${err.message}\n`);
      this.ended();
    };
    child.once('error', ended);
    child.once('exit', () => ended());
  }

  /** She ends with the app: the engine ends when its input closes. */
  quit() {
    this.quitting = true;
    this.child?.stdin.end();
    return this.child;
  }

  ended() {
    this.child = undefined;
    this.set({ ready: false, busy: false, cards: [] });
    if (this.quitting) return;
    if (this.starts < 4) {
      this.start();
      this.set({ trouble: this.request ? 'Maya stopped and started again. Look at what was done before you ask again.' : '' });
    } else if (!this.trouble) this.set({ trouble: 'Maya keeps stopping. Quit her and open her again.' });
  }

  heard(l) {
    if (l.settings) this.settings = { ...SETTINGS, ...l.settings };
    if (l.found) this.found = l.found;
    if (l.type === 'ready') {
      // Its key before anything is asked of it.
      if (this.settings.own) this.giveKey(this.settings.own.url);
      this.ready = true;
      this.lookForModels();
    } else if (l.type === 'models') {
      const places = (l.places ?? []).map(({ name, url, models }) => ({ name, url, models }));
      if (l.url) this.online = { url: l.url, models: places[0]?.models ?? [], ...(l.trouble ? { trouble: l.trouble } : {}) };
      else this.here = places;
    } else if (l.type === 'failed') this.trouble = typeof l.message === 'string' ? l.message : 'Maya could not start.';
    else if (l.type === 'view') {
      const waited = new Set(this.cards.map((c) => c.id));
      const wrote = this.answer;
      Object.assign(this, { cards: l.cards ?? [], steps: l.steps ?? [], answer: l.answer ?? '', busy: !!l.busy, next: l.next ?? [] });
      if (l.asked) this.request = l.asked;
      const card = this.cards.find((c) => !waited.has(c.id));
      if (card) this.emit('aloud', card.kind === 'question' ? card.title : `I need your OK. ${card.title}`, { final: true });
      // An answer being written, before any step: said as it comes.
      else if (this.busy && !this.steps.length && this.answer && this.answer !== wrote) this.emit('aloud', this.answer, { final: false });
    } else if (l.type === 'said') this.told(l.message);
    this.emit('change');
  }

  told(m) {
    if (!m) return;
    if (m.type === 'started' || m.type === 'sent') {
      const was = this.busy;
      this.busy = true;
      if (!was) this.emit('began');
    } else if (m.type === 'said') {
      if (!m.text) return;
      // An instant thing ("Volume down.") has no chat of its own to show.
      if (m.aside) this.note = m.text;
      else if (!this.answer) this.answer = m.text;
      this.emit('aloud', m.text, { final: true, aside: !!m.aside });
    } else if (m.type === 'error') {
      this.trouble = m.message ?? 'That did not work.';
      this.busy = false;
      this.emit('over');
    } else if (m.type === 'done' || m.type === 'stopped') {
      this.busy = false;
      this.emit('over');
    }
  }

  tell(o) { if (this.child?.stdin.writable) this.child.stdin.write(`${JSON.stringify(o)}\n`); }

  ask(words, { front, how }) {
    const text = String(words).trim();
    if (!text || !this.ready) return false;
    this.trouble = '';
    this.note = '';
    if (!this.busy) Object.assign(this, { request: text, answer: '', steps: [] });
    this.tell({ type: 'ask', text, how, ...(front ? { front } : {}) });
    this.emit('change');
    return true;
  }

  /** A moment for the log: the first word heard, she begins to speak. */
  mark(what) { if (this.ready) this.tell({ type: 'mark', what }); }
  /** Words are on their way: what can be made ready before them, is. */
  near() { if (this.ready) this.tell({ type: 'near' }); }
  stop() { this.tell({ type: 'stop' }); }
  drop(id) { this.tell({ type: 'drop', id }); }
  fresh() {
    this.tell({ type: 'new' });
    this.set({ held: '', request: '', answer: '', steps: [], trouble: '', note: '' });
  }
  answerCard(id, allow, values = {}) { this.tell({ type: 'answer', id, allow: allow === true, values }); }

  lookForModels() { this.tell({ type: 'models' }); }
  modelsAt(url) {
    this.giveKey(url);
    this.set({ online: null });
    this.tell({ type: 'models', url });
  }
  giveKey(url) {
    const key = this.keys.get(url);
    if (key) this.tell({ type: 'key', url, key });
  }
  choose(change) {
    const { agent, own, asks, works, small } = { ...this.settings, ...change };
    this.settings = { agent, ...(own ? { own } : {}), asks, works, small };
    if (own) this.giveKey(own.url);
    this.tell({ type: 'settings', set: this.settings });
    this.emit('change');
  }
}

module.exports = { Maya };
