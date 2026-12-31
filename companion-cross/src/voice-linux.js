// Voice on Linux: say "Hey Maya" (or "Maya" first) with the wake word on, click the orb (or the menu's Talk to
// FriedLiver), or press the talk shortcut, say what to do and stop talking. The request is heard by whisper.cpp on this
// computer, through the same WhisperListener as on Windows (voice-win.js): the same endpointing (vad.js: 300 ms of
// quiet transcribes the words so far, 1.5 s ends it), the same early final, the same partial/final events main.js
// passes to the panel, the orb and the editor link (followUp.js judges listening on after an answer, as on Windows).
// The microphone differs: Windows' helper reads it with waveIn; here it is Chromium's own audio input (getUserMedia in
// a hidden window of the app's own, mic.html), so no other program has to be installed. Its samples come at the audio
// device's rate as floats; they are mixed to one channel by Web Audio (the page's node has one input) and turned into
// 16 kHz mono 16-bit here, the shape whisper-cli and the endpointing take. In memory only: nothing is written.
// The wake word differs too: Windows' System.Speech listens for the name; Linux has no such recognizer, so LinuxMic
// hands the sound to wake-linux.js, which transcribes each stretch of speech with whisper and sends the same `wake`
// event when it starts with the name. Not here: hold-to-talk's "let go" (Electron hears a shortcut's press only;
// Windows' helper watches the key itself). The talk shortcut therefore starts listening and the pause in speech ends
// it, as a click on the orb does; pressed again, it sends what was heard.
// The pure parts (conversion, the shortcut's presses, what the menu says, when voice is ready) are checked by
// test/voice-linux.js (run by test/run.js); the Electron part takes Electron's objects as arguments, so it is checked
// there too with stand-ins. Not yet tried on a real Linux desktop or microphone.
const path = require('path');
const vad = require('./vad');
const { WakeSpotter } = require('./wake-linux');

const RATE = vad.RATE;

/** A float sample (-1..1) as 16-bit, clipped. */
function toInt16(x) {
  const v = Math.round((Number.isFinite(x) ? x : 0) * 32767);
  return v > 32767 ? 32767 : v < -32768 ? -32768 : v;
}

/**
 * Samples at `from` Hz to 16 kHz, as they come (one chunk after another gives what the whole would). Going down, each
 * output sample is the mean of the input samples around it (a box filter, so what is above 8 kHz does not fold back
 * as loudly); going up or at the same rate, straight-line interpolation. Out: 16-bit little-endian PCM in a Buffer.
 */
class Resampler {
  constructor(from, to = RATE) {
    if (!(from > 0) || !(to > 0)) throw new Error('resampler: a rate must be above 0');
    this.from = from;
    this.step = from / to;
    this.carry = [];
    this.pos = 0; // where the next output sample is, in input samples from the start of `carry`
  }

  push(input) {
    const buf = this.carry.length ? this.carry.concat(Array.from(input)) : Array.from(input);
    let out = [];
    let pos = this.pos;
    if (this.step === 1) {
      out = buf;
      this.carry = [];
    } else if (this.step > 1) {
      const half = this.step / 2;
      while (Math.ceil(pos + half) <= buf.length) {
        const a = Math.max(0, Math.ceil(pos - half));
        const b = Math.ceil(pos + half);
        let sum = 0;
        for (let k = a; k < b; k++) sum += buf[k];
        out.push(sum / Math.max(1, b - a));
        pos += this.step;
      }
      const drop = Math.min(buf.length, Math.max(0, Math.floor(pos - half)));
      this.carry = buf.slice(drop);
      this.pos = pos - drop;
    } else {
      while (Math.floor(pos) + 1 < buf.length) {
        const j = Math.floor(pos);
        const f = pos - j;
        out.push(f ? buf[j] * (1 - f) + buf[j + 1] * f : buf[j]);
        pos += this.step;
      }
      const drop = Math.min(buf.length, Math.floor(pos));
      this.carry = buf.slice(drop);
      this.pos = pos - drop;
    }
    const pcm = Buffer.alloc(out.length * 2);
    for (let i = 0; i < out.length; i++) pcm.writeInt16LE(toInt16(out[i]), i * 2);
    return pcm;
  }
}

/** The page's samples as floats: a plain array of numbers (what the page sends) or a Float32Array; else null. */
function asFloats(x) {
  if (x instanceof Float32Array) return x;
  if (!Array.isArray(x) || x.length > 192000) return null;
  const f = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    if (typeof x[i] !== 'number' || !Number.isFinite(x[i])) return null;
    f[i] = x[i];
  }
  return f;
}
/** A sample rate the page may report: 8 kHz to 384 kHz (a sanity bound on what comes over IPC, not a measured one). */
const okRate = (r) => typeof r === 'number' && Number.isFinite(r) && r >= 8000 && r <= 384000;

const SILENT_MS = 4000;
/**
 * The microphone for WhisperListener (its `helper`), answering the commands it sends Windows' helper: `capture-on`
 * opens the microphone and says {capturing: true} once it is open, then hands over {pcm} (16 kHz mono 16-bit) as it
 * comes; `capture-off` closes it and says {capturing: false}. `wake-on` / `wake-off` (wakeOn, wakeOff) listen for
 * the name in that sound, or stop (wake-linux.js, given as `wake`: its options but onWake); its {kind: 'wake', heard,
 * confidence, micMs} goes out as Windows' helper's does. `watch-space` means nothing here (no key watching on Linux).
 * A microphone that does not open says {error, code: 'audio'}, which main.js turns into "No microphone found"
 * (voice.micMessage).
 * open({ onAudio(floats, rate), onError(message) }) resolves { close() } once audio flows, or rejects with why not.
 */
class LinuxMic {
  constructor(onEvent, { open, wake = null, onSilent = null }) {
    this.onEvent = onEvent;
    this.open = open;
    this.onSilent = onSilent; // SILENT_MS of nothing at all since it opened (a muted or wrong microphone), told once an opening
    this.want = false;
    this.gen = 0; // each opening; samples or errors from an older one are dropped
    this.src = null;
    this.resampler = null;
    this.sent = 0; // bytes handed over since the microphone opened: where each piece is, for the wake word's micMs
    this.spotter = wake ? new WakeSpotter({ ...wake, onWake: (e) => this.onEvent(e) }) : null;
  }

  send(word) {
    if (word === 'capture-on') void this.on(); // it says what went wrong itself (fail)
    else if (word === 'capture-off') this.off();
    else if (word === 'wake-on') this.wakeOn();
    else if (word === 'wake-off') this.wakeOff();
  }

  async on() {
    if (this.want) return;
    this.want = true;
    const gen = ++this.gen;
    this.resampler = null;
    let src;
    try {
      src = await this.open({
        onAudio: (floats, rate) => { if (gen === this.gen && this.src) this.audio(floats, rate); },
        onError: (message) => { if (gen === this.gen) this.fail(message); },
      });
    } catch (err) {
      if (gen === this.gen) this.fail(err && err.message ? err.message : String(err));
      return;
    }
    if (gen !== this.gen || !this.want) { try { src.close(); } catch { /* gone */ } return; }
    this.src = src;
    this.sent = 0;
    this.sounded = false;
    this.spotter?.reset();
    this.onEvent({ kind: 'capturing', on: true, front: '' });
  }

  audio(floats, rate) {
    if (!okRate(rate)) return;
    if (!this.resampler || this.resampler.from !== rate) this.resampler = new Resampler(rate);
    const pcm = this.resampler.push(floats);
    if (!pcm.length) return;
    const at = this.sent;
    this.sent += pcm.length;
    if (this.onSilent && !this.sounded) {
      this.sounded = pcm.some((b) => b !== 0);
      if (!this.sounded && this.sent >= RATE * 2 * SILENT_MS / 1000) { this.sounded = true; this.onSilent(); }
    }
    // With COMPANION_DEBUG: the loudest sample of each 5 s, so a microphone that opens but hears nothing shows.
    if (process.env.COMPANION_DEBUG) {
      for (let i = 0; i + 1 < pcm.length; i += 2) this.peak = Math.max(this.peak || 0, Math.abs(pcm.readInt16LE(i)));
      if (Math.floor(this.sent / 160_000) !== Math.floor(at / 160_000)) { console.log(`microphone: loudest ${this.peak || 0} of 32767 in the last 5 s`); this.peak = 0; }
    }
    this.onEvent({ kind: 'pcm', pcm });
    this.spotter?.push(pcm, at);
  }

  off() {
    if (!this.want) return;
    this.want = false;
    this.gen++;
    const src = this.src;
    this.src = null;
    this.resampler = null;
    this.spotter?.reset();
    if (src) { try { src.close(); } catch { /* gone */ } }
    this.onEvent({ kind: 'capturing', on: false });
  }

  fail(message) {
    const src = this.src;
    this.want = false;
    this.gen++;
    this.src = null;
    this.resampler = null;
    this.spotter?.stop();
    if (src) { try { src.close(); } catch { /* gone */ } }
    this.onEvent({ kind: 'error', code: 'audio', message: `The microphone didn't start: ${String(message || 'no reason given').slice(0, 200)}` });
  }

  /** Listens for the name in the sound while the microphone is open (WhisperListener opens it: capture-on). */
  wakeOn() { this.spotter?.start(); }
  wakeOff() { this.spotter?.stop(); }
  dispose() { this.spotter?.stop(); this.off(); }
}

/**
 * The microphone through Chromium: a hidden window (mic.html, preload-mic.js) in a session of its own, in memory only
 * (a partition without "persist:"), which may use the microphone and nothing else; every other window keeps the
 * default session's refusal of all permissions (main.js). The window is made on first use and kept, idle, for the
 * next request; the microphone itself is open only between `open` and `close`.
 * electron: { BrowserWindow, session, ipcMain }; dir: where mic.html and preload-mic.js are.
 * echo: with the browser's echo cancelling, for hearing the person while Maya speaks (ears.js; on Windows too).
 * Returns { open, dispose }: open as LinuxMic takes it.
 */
const PARTITION = 'companion-mic';
function chromiumMic({ BrowserWindow, session, ipcMain }, dir, { timeoutMs = 8000, partition = PARTITION, echo = false } = {}) {
  let win = null;
  let loaded = null;
  let current = null; // { id, onAudio, onError, resolve, reject, timer, started }
  let next = 0;
  // A second microphone (the notes', notes-linux.js) uses a partition of its own: a session has one permission handler.
  const ses = session.fromPartition(partition);
  const mine = (wc) => !!(win && !win.isDestroyed() && wc === win.webContents);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const types = details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
    callback(mine(wc) && permission === 'media' && types.length > 0 && types.every((t) => t === 'audio'));
  });
  ses.setPermissionCheckHandler((wc, permission) => mine(wc) && permission === 'media');

  const settle = (fn) => { const c = current; if (!c) return; clearTimeout(c.timer); fn(c); };
  ipcMain.on('mic:started', (e, id) => {
    if (!mine(e.sender) || !current || current.id !== id || current.started) return;
    if (process.env.COMPANION_DEBUG) console.log(`microphone (${partition}): open`);
    settle((c) => { c.started = true; c.resolve({ close: () => stop(c.id) }); });
  });
  ipcMain.on('mic:audio', (e, id, samples, rate, raw) => {
    if (!mine(e.sender) || !current || current.id !== id || !current.started) return;
    const floats = asFloats(samples);
    if (floats && okRate(rate)) current.onAudio(floats, rate, raw === undefined ? null : asFloats(raw));
  });
  ipcMain.on('mic:error', (e, id, message) => {
    if (!mine(e.sender) || !current || current.id !== id) return;
    const why = String(message || 'no reason given').slice(0, 200);
    // The browser's own words (NotFoundError, NotAllowedError, ...): the bubble says only "No microphone found".
    if (process.env.COMPANION_DEBUG) console.log(`microphone (${partition}): ${why}`);
    settle((c) => { current = null; if (c.started) c.onError(why); else c.reject(new Error(why)); });
  });

  function load() {
    if (win && !win.isDestroyed()) return loaded;
    win = new BrowserWindow({
      show: false, width: 1, height: 1, frame: false, skipTaskbar: true, focusable: false, title: 'Companion microphone',
      // Timers and audio keep running though it is never shown; nothing waits for a click to play or capture.
      webPreferences: { preload: path.join(dir, 'preload-mic.js'), partition, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => {
      win = null;
      loaded = null;
      settle((c) => { current = null; if (c.started) c.onError('the microphone window closed'); else c.reject(new Error('the microphone window closed')); });
    });
    loaded = win.loadFile(path.join(dir, 'mic.html'), ...(echo ? [{ hash: 'echo' }] : []));
    return loaded;
  }

  function stop(id) {
    const c = current;
    if (!c || c.id !== id) return;
    clearTimeout(c.timer);
    current = null;
    // An opening still waiting is answered too, so nothing waits on it for ever.
    if (!c.started) c.reject(new Error('stopped before the microphone opened'));
    if (win && !win.isDestroyed()) win.webContents.send('mic:stop');
    if (process.env.COMPANION_DEBUG) console.log(`microphone (${partition}): closed`);
  }

  async function open({ onAudio, onError }) {
    if (current) stop(current.id);
    await load();
    if (!win || win.isDestroyed()) throw new Error('the microphone window closed');
    const id = ++next;
    return new Promise((resolve, reject) => {
      current = { id, onAudio, onError, resolve, reject, started: false, timer: null };
      current.timer = setTimeout(() => {
        if (!current || current.id !== id) return;
        if (process.env.COMPANION_DEBUG) console.log(`microphone (${partition}): no answer in ${timeoutMs} ms`);
        reject(new Error('no answer from the microphone'));
        stop(id);
      }, timeoutMs);
      win.webContents.send('mic:start', id);
    });
  }

  function dispose() {
    if (current) stop(current.id);
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
    loaded = null;
  }

  return { open, dispose };
}

/**
 * The talk shortcut on Linux: Electron hears its press only, and a key held down may send the press again and again
 * (its repeat). A press while nothing listens starts listening; while it listens, a press counts as "send it" only
 * after PRESS_GAP_MS with no press at all, so holding the keys never sends by itself; anything else is ignored.
 * `state` is kept between presses ({ last }). Returns 'start' | 'finish' | 'ignore'.
 */
const PRESS_GAP_MS = 1000;
function pressAction(state, now, listening) {
  const since = now - (state.last || 0);
  state.last = now;
  if (!listening) return 'start';
  return since >= PRESS_GAP_MS ? 'finish' : 'ignore';
}

// What is said about the wake word on Linux: there it is whisper that listens for her name, so what people say near
// the computer is turned into text on it, a stretch at a time, while the wake word is on (not when muted or off).
/** Said when it is turned on, and under the setup's wake word row. */
const WAKE_PRIVACY = 'On Linux, while it listens, what is said near the computer is turned into text on this PC to hear her name; nothing of it is kept or sent.';
// For now the person turns it on on Linux: "Hey Maya" and "Maya, Maya" wake her there, but the voice bench's "Maya."
// alone is still heard as another word (docs/VOICE.md, The wake word on Linux). Until that is solved it never comes
// on by itself: the setup's row starts unticked, Done leaves it off, and the editor's setup does not turn it on.
/** Under the wake word in the menu and the setup's row on Linux. */
const WAKE_OPT_IN_NOTE = 'Works best as “Hey Maya” on Linux for now';
/** Whether the wake word starts on where the person has not chosen yet: Windows yes, Linux not for now. */
function wakeStartsOn(platform) {
  return platform !== 'linux';
}
/** The menu's lines under Wake Word on Linux (where Windows says its own small recognizer listens). */
function wakeMenuLines(why = '') {
  return [
    'Heard by whisper on this PC, a few seconds at a time',
    'Nothing of it is kept or sent',
    ...(why ? [why] : []),
  ];
}
/**
 * The tray's tooltip on Linux: as Windows' (wake-controls.js trayWords), saying how her name is heard while it listens,
 * why it waits when the speech model is not ready (`why`, notReady), and how to talk when the wake word is off.
 */
function trayWords(state, phrase, shortcutLabel = '', why = '') {
  switch (state) {
    case 'listening': return `Companion · Listening for “${phrase}”, heard by whisper on this PC, nothing kept (Ctrl+Alt+M mutes)`;
    case 'muted': return 'Companion · Wake word muted: not listening (Ctrl+Alt+M listens again)';
    case 'paused': return why ? `Companion · Wake word on, waiting: ${why}` : 'Companion · Wake word on, waiting while the microphone is busy';
    default: return `Companion · Click Maya at the top${shortcutLabel ? ` or press ${shortcutLabel}` : ''} to talk, or turn on Settings › Wake Word`;
  }
}

/**
 * Whether a request can be heard now on Linux, where whisper is the only recognizer: '' when it can, else what to say.
 * { bin: whisper-cli found, accurate: Settings › Accurate Speech on, state: whisperNow.state, getting: a model on its
 * way, failed: how often whisper failed in this run }.
 */
function notReady({ bin, accurate, state, getting, failed }) {
  if (!bin) return "Voice needs whisper-cli, which this copy of the Companion doesn't have.";
  if (!accurate) return 'On Linux voice is heard by Accurate Speech: turn it on under Settings.';
  if (failed >= 2) return "Speech to text didn't work twice; pick a choice under Settings › Hearing to try again.";
  if (state === 'ready') return '';
  if (getting) return "Getting the speech model; voice works once it's here.";
  return 'Getting the speech model ready; try again in a moment.';
}

module.exports = { RATE, toInt16, Resampler, asFloats, okRate, LinuxMic, PARTITION, chromiumMic, PRESS_GAP_MS, pressAction, WAKE_PRIVACY, WAKE_OPT_IN_NOTE, wakeStartsOn, wakeMenuLines, trayWords, notReady };
