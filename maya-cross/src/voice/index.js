// Talking with her, both ways at once (as maya-app/Sources/Maya/Talk.swift): she listens while she works and while she
// speaks, and is silent when you speak. It runs in Electron's main process; the microphone and the loudspeaker are in a
// hidden window (sound.js), her voice in a process of its own (voices.js), the words are made here (hearing.js).
const { EventEmitter } = require('events');
const path = require('path');
const ear = require('../shared/ear.js');
const { watchCpu } = require('../shared/whisper.js');
const { HerVoice, EchoGuard, envelope } = require('../shared/ears.js');
const { Sound } = require('./sound.js');
const { Voices } = require('./voices.js');
const { Hearing, Exact } = require('./hearing.js');
const { Guest } = require('./demo.js');

/** Nobody talks and nothing runs for this long: the microphone closes, so a talk in the room is not taken for a request. */
const CLOSES_MS = 30_000;
/** What she said may still be in the microphone this long. */
const AFTER_MS = 600;
/** Her voice and the ears are let go after this long with the microphone off. */
const REST_MS = 5 * 60_000;
/** A voice over hers for this long and her sound waits, so the next words are heard clean; words, and she is silent; none
 *  within HELD_MS (a cough, a door), and she goes on where she was. Not more often than twice in one line. */
const OVER_MS = 240;
const HELD_MS = 1500;
const HELD_MAX = 2;
/** What she said last has gone from the microphone after this long, and the echo cancelling has settled after that. */
const CLEAR_MS = 180;
const CLEAN_MS = 4000;
const SPOKEN_MAX = 280;
const STOPS = ['stop', 'stop it', 'stop now'].map((s) => s.split(' ').sort().join(' '));

const bare = (s) => new Set(String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
const isStop = (text) => STOPS.includes([...bare(text)].filter((w) => w !== 'maya' && w !== 'hey').sort().join(' '));

/** The first sentences of an answer, without its marks: the rest is read on screen. */
function spoken(text) {
  const plain = String(text ?? '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`([^`]*)`/g, '$1').replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/g, '$1$2').replace(/^\s*(#{1,6}|[-*+]|>)\s+/gm, '').replace(/\s*\n+\s*/g, ' ').trim();
  if (plain.length <= SPOKEN_MAX) return plain;
  const head = plain.slice(0, SPOKEN_MAX);
  const end = Math.max(...[...'.!?'].map((c) => head.lastIndexOf(c)));
  return end > 0 ? head.slice(0, end + 1) : head;
}
const sentences = (text) => text.match(/[^.!?]+(?:[.!?]+["”’)]*|$)/g)?.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s)) ?? [];
const same = (s) => [...bare(s)].join(' ');

/** Why the microphone does not work, as the person can mend it. */
function micTrouble(err, platform = process.platform) {
  if (/NotAllowed|Permission|Security/.test(err.name)) {
    return platform === 'win32' ? 'Maya may not use the microphone. Allow it in Settings, Privacy & security, Microphone: turn on “Let desktop apps access your microphone”.'
      : 'Maya may not use the microphone. Allow it in your system’s settings, under Privacy or Sound.';
  }
  if (/NotFound|Overconstrained/.test(err.name)) return 'There is no microphone. Plug one in, or turn it on in the sound settings.';
  if (/NotReadable|Abort|Timeout/.test(err.name)) return 'The microphone did not start: another app may be using it.';
  return `The microphone did not start: ${err.message}`;
}

class Talk extends EventEmitter {
  /**
   * dataDir: her folder; resourcesDir: what ships with her; settings(): { small }; maya(): what she is doing now, for the
   * demo; brain: the small local one (src/brain.js), or null. The rest is for the tests.
   */
  constructor({ dataDir, resourcesDir = process.resourcesPath, settings = {}, maya = () => ({}), brain = null, sound, voices, ears, exact, fetchImpl = globalThis.fetch, log = () => {}, closesMs = CLOSES_MS } = {}) {
    super();
    Object.assign(this, { dataDir, resourcesDir, maya, brain, log, closesMs });
    this.settings = typeof settings === 'function' ? settings : () => settings;
    this.now = { mic: 'off', hearing: false, speaking: false, level: 0, words: '', demo: false, note: '', trouble: '' };
    this.sound = sound ?? new Sound();
    const vendor = path.join(__dirname, '..', '..', 'vendor');
    const files = ears === undefined ? ear.find({ ...process.env, COMPANION_EAR: process.env.COMPANION_EAR || path.join(vendor, 'ear') }, resourcesDir) : null;
    this.ears = ears ?? (files && new ear.Ear(files));
    this.voices = voices ?? new Voices({ dir: path.join(dataDir, 'voice'), dirs: [resourcesDir && path.join(resourcesDir, 'maya'), companions()], fork: forked, fetchImpl });
    this.exact = exact ?? new Exact({ dir: path.join(dataDir, 'whisper'), resources: resourcesDir, fetchImpl, log });
    this.her = new HerVoice();
    this.guard = new EchoGuard(this.her);
    this.guest = new Guest({ talk: this, maya: () => this.maya(), brain: () => this.brain });
    this.lines = [];
    this.holds = { on: 0, n: 0 };
    this.reply = 0; // the number of the last line given to her voice
    this.saying = new Set(); // lines on their way or playing: pieces of any other are not played
    this.making = 0; // the one her voice makes now: the next is made while this one plays
    this.hers = new Set();
    this.hersUntil = 0;
    this.streamed = new Set();
    this.streamedLength = 0;
    this.visited = false;
    this.busy = false;
    this.lastUsed = 0;
    this.hearing = new Hearing({
      ear: { hear: (pcm, hints) => this.ears.hear(pcm, hints) }, exact: () => this.exact.run(ear.APPS), hints: () => ['Hey Maya', ...ear.SITES, ...ear.APPS], log, quick: () => this.speaking,
      onLevel: (l) => this.leveled(l), onText: (t, sound) => this.hears(t, sound), onOver: (t, how) => this.finish(t, how),
    });
    this.sound.on('heard', (who, clean, raw) => this.heard(who, clean, raw));
    this.sound.on('lost', () => this.lost());
    this.sound.on('played', (m) => this.played(m));
    this.sound.on('playing', (m) => { if (m.who === 'maya' && this.wait?.id === m.id) { this.emit('mark', 'begins to speak'); this.log(`first sound ${Date.now() - this.wait.from + m.inMs} ms after the words were given`); this.wait = null; } });
    this.sound.on('dumb', (m) => this.played({ who: 'maya', id: m.id }));
  }

  // ---- What the app sees ----

  get state() { const { trouble, ...rest } = this.now; return { ...rest, ...(trouble ? { trouble } : {}) }; }
  get live() { return this.now.mic === 'on'; }
  get speaking() { return this.now.speaking; }
  get demoOn() { return this.now.demo; }

  set(more) {
    const next = { ...this.now, ...more };
    next.hearing = next.mic === 'on' && !next.speaking;
    if (Object.keys(next).every((k) => next[k] === this.now[k])) return;
    this.now = next;
    this.emit('change', this.state);
  }

  /** What is missing, for the person. */
  async check() {
    const access = process.platform === 'win32' ? require('electron').systemPreferences.getMediaAccessStatus('microphone') : 'granted';
    const mic = access !== 'denied' && access !== 'restricted';
    const speech = !!this.ears;
    const voice = !!this.voices.where();
    const trouble = !mic ? micTrouble({ name: 'NotAllowedError' }) : !speech ? 'This copy of Maya cannot hear: its recogniser is missing. Install it again.' : undefined;
    return { mic, speech, voice, ...(trouble ? { trouble } : {}) };
  }

  async open() {
    if (this.now.mic === 'on' || this.now.mic === 'starting') return;
    clearTimeout(this.resting);
    this.set({ mic: 'starting', trouble: '' });
    const opening = (this.opening = {});
    const before = await this.check();
    const why = before.trouble ? { said: before.trouble, denied: !before.mic } : await this.sound.open().then((e) => e && { said: micTrouble(e), denied: e.name === 'NotAllowedError' });
    if (this.opening !== opening) return;
    if (why) return this.set({ mic: why.denied ? 'denied' : 'off', trouble: why.said });
    this.set({ mic: 'on' });
    this.ears.start?.();
    this.unwatch = watchCpu();
    this.lastUsed = Date.now();
    this.ticking = setInterval(() => this.rest(), 1000);
    this.ticking.unref?.();
    this.listen();
    void this.own();
  }

  close() {
    const was = this.now.mic;
    this.opening = null;
    clearInterval(this.ticking);
    this.unwatch?.();
    this.unwatch = null;
    this.sound.close();
    this.hearing.next();
    this.visited = false;
    this.quiet();
    this.set({ mic: 'off', level: 0, words: '' });
    if (was === 'on') {
      clearTimeout(this.resting);
      this.resting = setTimeout(() => { this.voices.rest(); this.ears?.dispose?.(); }, REST_MS);
      this.resting.unref?.();
    }
    if (this.demoOn) this.guest.stop();
  }

  toggleDemo(on = !this.demoOn) { if (on) this.guest.start(); else this.guest.stop(); }

  /** A job of hers is at work: she listens all that time. */
  working(on) {
    if (on && !this.busy) this.fresh();
    this.busy = !!on;
    if (on) this.lastUsed = Date.now();
  }

  dispose() {
    this.close();
    clearTimeout(this.resting);
    this.voices.rest();
    this.ears?.dispose?.();
    this.sound.dispose();
    this.removeAllListeners();
  }

  // ---- Her voice ----

  /**
   * She says it, while the microphone is on: who does not talk to her reads it. `final`: a whole line; else the answer so
   * far, whose whole sentences she says as they are written, each once.
   */
  say(text, { final = true, aside = false } = {}) {
    if (!this.live) return;
    if (!final) {
      const whole = String(text).slice(0, Math.max(...[...String(text).matchAll(/[.!?]["”’)]*(?=\s)/g)].map((m) => m.index + m[0].length), 0));
      for (const s of sentences(spoken(whole))) {
        const key = same(s);
        if (this.streamed.has(key) || this.streamedLength + s.length > SPOKEN_MAX) continue;
        this.streamed.add(key);
        this.streamedLength += s.length;
        this.lines.push(s);
      }
    } else {
      const line = aside ? spoken(text) : sentences(spoken(text)).filter((s) => !this.streamed.has(same(s))).join(' ');
      if (line) this.lines.push(line);
    }
    if (!this.making) this.speak();
  }

  /** She says no more of it; the microphone stays as it is. */
  quiet() {
    this.lines = [];
    this.saying.clear();
    this.making = 0;
    this.wait = null;
    this.voices.cancel('maya');
    this.sound.silence('maya');
    if (this.speaking) this.cutAt = this.holds.on || Date.now();
    this.her.cut();
    this.holds = { on: 0, n: 0 };
    if (this.speaking) this.hersUntil = Date.now() + AFTER_MS;
    this.set({ speaking: false });
  }

  /** Another request: what was said of the last one counts no more. */
  fresh() { this.streamed.clear(); this.streamedLength = 0; }

  /** The next line: made while the one before it still plays, so no quiet falls between two sentences. */
  speak() {
    const line = this.lines.shift();
    if (!line) return;
    const id = ++this.reply;
    this.saying.add(id);
    this.making = id;
    if (!this.speaking) {
      this.wait = { id, from: Date.now() };
      this.her.next();
      this.cutAt = 0;
      this.holds = { on: 0, n: 0 };
    }
    for (const w of bare(line)) this.hers.add(w);
    this.hersUntil = Infinity;
    this.set({ speaking: true });
    const system = () => { if (this.saying.has(id)) { this.her.said({ text: line }); void this.sound.system(id, line); } };
    // Here already and only being loaded: the line waits for it, rather than for a voice this computer may not have.
    if (!this.voices.ready && !this.voices.where()) return system();
    let ended = false;
    this.voices.say('maya', line, {
      onPiece: ({ samples, rate, text, last }) => {
        if (!this.saying.has(id)) return;
        ended ||= last;
        this.her.said({ text, samples, rate });
        void this.sound.play({ who: 'maya', id, samples, rate, last });
      },
      onDone: () => { if (ended) this.made(id); else this.played({ who: 'maya', id }); },
      onError: (_err, pieces) => { if (!pieces) system(); else this.made(id); },
    });
  }

  made(id) {
    if (this.making !== id) return;
    this.making = 0;
    this.speak();
  }

  played({ who, id }) {
    if (who === 'guest') return this.guestPlayed?.(id);
    if (!this.saying.has(id)) return;
    if (!this.holds.on) this.holds.n = 0;
    this.made(id);
    this.saying.delete(id);
    if (!this.saying.size) this.spoke();
  }

  /** She has said all of it: the microphone's words are the person's again. */
  spoke() {
    if (!this.speaking) return;
    this.hersUntil = Date.now() + AFTER_MS;
    this.lastUsed = Date.now();
    this.set({ speaking: false });
    // What was heard of her so far is not the start of what the person says next.
    if (!this.now.words && this.hearing.idle) this.hearing.next();
    setTimeout(() => { if (Date.now() > this.hersUntil) this.hers.clear(); }, AFTER_MS + 100).unref?.();
  }

  /** Her voice made ready, and the exact ears: fetched once. Until then she speaks with the computer's. */
  async own() {
    const why = await this.voices.prepare((p) => this.set({ note: `Fetching my voice: ${p}%` }));
    this.set({ note: why ? `I speak with the computer’s voice for now: ${why}.` : '' });
    this.emit('ready', why);
    if (this.exact.model) return why;
    const late = await this.exact.prepare();
    if (late) this.log(`whisper: ${late}`);
    if (this.settings().small !== false) void this.brain?.prepare?.();
    return why;
  }

  // ---- What she hears ----

  heard(who, clean, raw) {
    if (!this.live || (who === 'guest') !== (this.visited === 'her')) return;
    let pcm = who === 'guest' ? clean : this.guard.pick(clean, raw);
    // Her sound waits or was cut off: the microphone as it is holds the person alone, and the cancelling still bites
    // pieces out of the first words.
    const cut = this.holds.on || this.cutAt;
    if (who === 'mic' && raw && cut && Date.now() - cut > CLEAR_MS && Date.now() - cut < CLEAN_MS) pcm = raw;
    if (who === 'mic' && this.speaking) this.her.heard(pcm);
    this.hearing.push(pcm);
    if (who === 'mic') this.over();
  }

  /** Somebody speaks over her, and it is not her own sound coming back: she waits to hear what it is. */
  over() {
    const { ep } = this.hearing;
    if (this.holds.on) { if (Date.now() - this.holds.on > HELD_MS) this.goOn(); return; }
    if (!this.speaking || this.now.words || this.visited || this.holds.n >= HELD_MAX || !ep.heardSpeech || ep.paused || !this.her.known()) return;
    const sound = Buffer.concat(ep.kept.slice(-OVER_MS / 20));
    const now = Date.now();
    const loud = envelope(sound).filter((v) => v > ep.minRms).length;
    if (loud * 20 < OVER_MS * 0.6) return;
    // Louder than she comes back here. In her first two seconds that is not known, and the echo cancelling has not learnt
    // the room yet: then only words stop her, or she would falter at her own voice.
    if (!this.her.louder(sound, now - OVER_MS, now)) return;
    this.holds = { on: now, n: this.holds.n + 1 };
    this.her.hold();
    this.sound.hold(true);
    this.log('somebody speaks over her: she waits');
  }

  goOn() {
    if (!this.holds.on) return;
    this.holds.on = 0;
    this.her.goOn();
    this.sound.hold(false);
  }

  leveled(level) { this.set({ level: Math.round(level * 50) / 50 }); }

  listen() { this.hearing.next(); this.set({ words: '' }); }

  hears(text, { pcm, from, to }) {
    if (!this.live || text === this.now.words) return undefined;
    // Only words of her own, while she speaks or just after: her voice, not the person's.
    if (!this.visited && !this.now.words && Date.now() < this.hersUntil && ([...bare(text)].every((w) => this.hers.has(w)) || this.her.echoes(text, pcm, from, to))) {
      this.log(`her own words passed over: ${text.split(/\s+/).length}`);
      this.goOn();
      return 'hers';
    }
    if (this.speaking) this.quiet();
    if (!this.now.words) {
      this.emit('begun');
      this.emit('mark', 'first word heard');
    }
    this.lastUsed = Date.now();
    this.set({ words: text });
    // "Stop" waits for no quiet.
    if (isStop(text)) this.finish(text, { ms: 0 });
    return undefined;
  }

  finish(text, how = {}) {
    const all = String(text).trim();
    this.log(`heard whole ${how.ms} ms after the quiet, ${how.exact ? 'whisper' : 'the ear'}`);
    this.visited = false;
    this.listen();
    if (!all) return;
    this.lastUsed = Date.now();
    this.fresh();
    this.exact.remember?.(all);
    this.emit('said', all, this.demoOn ? 'demo' : 'voice');
  }

  rest() {
    if (this.speaking || this.now.words || this.busy || this.demoOn) this.lastUsed = Date.now();
    else if (Date.now() - this.lastUsed > this.closesMs) this.close();
  }

  /** The microphone went (unplugged, or another was chosen): the one there is now, else told. */
  async lost() {
    if (!this.live) return;
    const err = await this.sound.open();
    if (!err) return this.listen();
    this.close();
    this.set({ trouble: micTrouble(err) });
  }

  // ---- The guest of a demo (demo.js) ----

  /** Said aloud by the guest. `toHer`: she hears it as she hears anybody, from the sound itself; else only the room does. */
  async aside(line, { toHer, still = () => true }) {
    if (!this.live || !still()) return;
    this.listen();
    this.visited = toHer ? 'her' : 'room';
    if (toHer) this.hearing.hold();
    this.sound.from(toHer ? 'guest' : 'nobody');
    const turn = this.hearing.turn;
    const id = ++this.visits || (this.visits = 1);
    await new Promise((resolve) => {
      this.guestPlayed = (i) => { if (i === id) resolve(); };
      this.hushGuest = resolve;
      this.voices.say('guest', line, {
        onPiece: ({ samples, rate, last }) => { if (still() && this.live) void this.sound.play({ who: 'guest', id, samples, rate, last }); else resolve(); },
        onError: resolve,
      });
    });
    this.guestPlayed = this.hushGuest = null;
    if (!still() || !this.live) { this.voices.cancel('guest'); this.sound.silence('guest'); this.visited = false; this.sound.from('mic'); if (this.live) this.listen(); return; }
    if (toHer) {
      // The last of it is still on its way from the loudspeaker's side to the ear's.
      await new Promise((r) => setTimeout(r, 250));
      if (this.hearing.turn === turn) await this.hearing.over();
      this.visited = false;
      if (this.live && this.hearing.turn === turn) this.listen();
    } else {
      this.visited = false;
      this.listen();
    }
    this.sound.from('mic');
  }

  hushed() { this.voices.cancel('guest'); this.sound.silence('guest'); this.hushGuest?.(); }
}

/** The Companion's copy of her voice, where that fetched it: the same files. */
function companions() {
  try { return path.join(require('electron').app.getPath('appData'), 'FriedLiver Companion', 'maya'); } catch { return null; }
}
/** The voice's process: Electron's own kind. */
const forked = (script, args) => require('electron').utilityProcess.fork(script, args, { serviceName: 'Maya voice' });

module.exports = { Talk, spoken, sentences, isStop, micTrouble };
