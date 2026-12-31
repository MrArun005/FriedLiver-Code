// Voice on Linux (src/voice-linux.js), without Electron, whisper or a microphone (required by test/run.js): the
// samples' conversion to 16 kHz mono 16-bit, the end of speech on made-up sound through the same listener as Windows,
// the microphone window's permissions and messages with stand-ins for Electron, the talk shortcut's presses, what
// the menu and the tray say, and which listener main.js makes on each platform. The wake word: test/wake-linux.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vl = require('../src/voice-linux.js');
const vad = require('../src/vad.js');
const voice = require('../src/voice.js');
const voiceWin = require('../src/voice-win.js');

/** `ms` of a 440 Hz tone at a quarter of full scale (loud) or a faint hiss, as floats at `rate`. */
function floats(ms, loud, rate = 48000) {
  const n = Math.round((ms * rate) / 1000);
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = loud ? 0.25 * Math.sin((2 * Math.PI * 440 * i) / rate) : ((i % 7) - 3) / 32768;
  return f;
}
const join = (parts) => { const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };
const split = (f, size) => { const out = []; for (let i = 0; i < f.length; i += size) out.push(f.subarray(i, i + size)); return out; };
const rms16 = (b) => { let s = 0; const n = b.length / 2; for (let i = 0; i < n; i++) { const v = b.readInt16LE(i * 2); s += v * v; } return Math.sqrt(s / Math.max(1, n)); };
const tick = () => new Promise((r) => setTimeout(r, 0));

module.exports = (async () => {
  // ---- floats to 16-bit ----
  assert.deepStrictEqual([vl.toInt16(0), vl.toInt16(1), vl.toInt16(-1), vl.toInt16(2), vl.toInt16(-2), vl.toInt16(NaN)], [0, 32767, -32767, 32767, -32768, 0]);

  // ---- to 16 kHz: the length, the loudness, and chunks give what the whole gives ----
  {
    const tone = floats(1000, true, 48000);
    const whole = new vl.Resampler(48000).push(tone);
    assert.ok(Math.abs(whole.length / 2 - 16000) <= 2, `48 kHz → 16 kHz: ${whole.length / 2} samples for a second`);
    const want = 0.25 * 32767 / Math.SQRT2;
    assert.ok(Math.abs(rms16(whole) - want) / want < 0.03, `a 440 Hz tone keeps its loudness (${rms16(whole).toFixed(0)} against ${want.toFixed(0)})`);
    const r = new vl.Resampler(48000);
    const pieces = Buffer.concat(split(tone, 4096).map((c) => r.push(c)));
    assert.ok(pieces.equals(whole.subarray(0, pieces.length)) && whole.length - pieces.length <= 4, 'chunk by chunk as the page sends them = all at once');
    const odd = new vl.Resampler(44100);
    const parts = Buffer.concat(split(floats(1000, true, 44100), 1000).map((c) => odd.push(c)));
    assert.ok(Math.abs(parts.length / 2 - 16000) <= 2, `44.1 kHz → 16 kHz: ${parts.length / 2}`);
    const same = new vl.Resampler(16000).push(Float32Array.from([0, 0.5, -0.5, 1]));
    assert.deepStrictEqual([0, 1, 2, 3].map((i) => same.readInt16LE(i * 2)), [0, 16384, -16383, 32767], "16 kHz in: the samples as they are (x 32767, rounded)");
    const up2 = new vl.Resampler(8000);
    const upAll = Buffer.concat(split(floats(1000, true, 8000), 333).map((c) => up2.push(c)));
    assert.ok(Math.abs(upAll.length / 2 - 16000) <= 3, `8 kHz → 16 kHz: ${upAll.length / 2}`);
    assert.throws(() => new vl.Resampler(0));
  }

  // ---- what the page may send ----
  assert.deepStrictEqual(Array.from(vl.asFloats([0.5, -0.25])), [0.5, -0.25]);
  assert.strictEqual(vl.asFloats([0.5, NaN]), null);
  assert.strictEqual(vl.asFloats([0.5, '1']), null);
  assert.strictEqual(vl.asFloats('0.5'), null);
  const f32 = new Float32Array(3);
  assert.strictEqual(vl.asFloats(f32), f32);
  assert.deepStrictEqual([vl.okRate(48000), vl.okRate(44100), vl.okRate(16000), vl.okRate(4000), vl.okRate(NaN), vl.okRate('48000')], [true, true, true, false, false, false]);

  // ---- the end of speech, on made-up sound through the conversion (vad.js's thresholds, as on Windows) ----
  {
    const r = new vl.Resampler(48000);
    const ep = new vad.Endpointer({ pauseMs: 300, endMs: 1500 });
    const evs = [];
    for (const c of split(join([floats(500, false), floats(800, true), floats(400, false), floats(600, true), floats(1700, false)]), 4096)) evs.push(...ep.push(r.push(c)));
    assert.deepStrictEqual(evs.map((e) => e.type), ['start', 'pause', 'resume', 'pause', 'end'], 'speech, a pause, more speech, the end');
    assert.ok(Math.abs(evs[1].atMs - 1600) <= 40, `the pause 300 ms after the speech (${evs[1].atMs})`);
    assert.ok(Math.abs(evs[4].atMs - (2300 + 1500)) <= 40, `the end 1.5 s after it (${evs[4].atMs})`);
    const quiet = new vad.Endpointer();
    const r2 = new vl.Resampler(48000);
    assert.deepStrictEqual(split(floats(3000, false), 4096).flatMap((c) => quiet.push(r2.push(c))), [], 'a faint hiss starts nothing');
  }

  // ---- the microphone for WhisperListener: the same events as Windows' helper, through Chromium's samples ----
  const listen = async ({ said, texts, open }) => {
    const events = [];
    let calls = 0;
    let feed = null;
    let closed = 0;
    const opener = open || (async ({ onAudio }) => { feed = onAudio; return { close: () => { closed++; } }; });
    const l = new voiceWin.WhisperListener((e) => events.push(e), {
      bin: 'w', model: 'm', names: () => ['Maya'],
      helper: (onEvent) => new vl.LinuxMic(onEvent, { open: opener }),
      transcribeImpl: async (pcm) => ({ text: texts[Math.min(calls++, texts.length - 1)], ms: 5, bytes: pcm.length }),
    });
    l.start(false);
    for (let i = 0; i < 3; i++) await tick();
    if (feed) for (const c of split(join(said), 4096)) { feed(c, 48000); await tick(); }
    for (let i = 0; i < 5; i++) await tick();
    return { l, events, calls: () => calls, closed: () => closed };
  };
  {
    const r = await listen({ said: [floats(300, false), floats(900, true), floats(600, false)], texts: ['Scroll down.'] });
    const kinds = r.events.map((e) => e.kind);
    assert.strictEqual(kinds[0], 'listening');
    assert.ok(kinds.includes('level'), 'the orb gets the loudness');
    const fin = r.events.filter((e) => e.kind === 'final');
    assert.strictEqual(fin.length, 1, 'one final');
    assert.strictEqual(fin[0].text, 'Scroll down.', 'the early final at the pause');
    assert.strictEqual(fin[0].front, undefined, 'no app in front is claimed on Linux');
    assert.strictEqual(r.closed(), 1, 'the microphone is let go once the request is heard');
    assert.ok(!kinds.includes('error'));
  }
  {
    // A thought not finished at the pause ("make me a"): the partial, and no final after 1.5 s of quiet (before, there
    // was one): it waits for 3 s, in case more is coming. Then the final, without transcribing again.
    const early = await listen({ said: [floats(900, true), floats(1700, false)], texts: ['make me a'] });
    assert.ok(early.events.some((e) => e.kind === 'partial' && e.text === 'make me a'));
    assert.ok(!early.events.some((e) => e.kind === 'final'), 'no final at 1.7 s of quiet');
    early.l.stop();
    const r = await listen({ said: [floats(900, true), floats(3200, false)], texts: ['make me a'] });
    const fin = r.events.filter((e) => e.kind === 'final');
    assert.deepStrictEqual([fin.length, fin[0] && fin[0].text, r.calls()], [1, 'make me a', 1]);
    // A finished thought without a full stop: the final after 1.5 s of quiet, as before.
    const done = await listen({ said: [floats(900, true), floats(1700, false)], texts: ['open the terminal'] });
    assert.deepStrictEqual(done.events.filter((e) => e.kind === 'final').map((e) => e.text), ['open the terminal']);
  }
  {
    // No microphone: said as main.js says it (voice.micMessage), and nothing is left open.
    const r = await listen({ said: [], texts: [''], open: async () => { throw new Error('NotFoundError: Requested device not found'); } });
    const err = r.events.find((e) => e.kind === 'error');
    assert.deepStrictEqual([err.code, err.message], ['audio', "The microphone didn't start: NotFoundError: Requested device not found"]);
    assert.match(voice.micMessage(err.message, 'linux').text, /^No microphone found — check your sound settings/);
  }
  {
    // Let go before the microphone opened: it is closed as soon as it opens, and never said to be capturing.
    const events = [];
    let release;
    let closed = 0;
    const mic = new vl.LinuxMic((e) => events.push(e), { open: () => new Promise((res) => { release = () => res({ close: () => { closed++; } }); }) });
    mic.send('capture-on');
    mic.send('capture-on');
    mic.send('wake-off');
    mic.send('watch-space');
    mic.send('capture-off');
    release();
    await tick(); await tick();
    assert.deepStrictEqual([closed, events.some((e) => e.kind === 'capturing' && e.on)], [1, false]);
    // An error after it opened (the device went away): said once; later samples are dropped.
    let onAudio;
    let onError;
    const m2 = new vl.LinuxMic((e) => events.push(e), { open: async (o) => { ({ onAudio, onError } = o); return { close() {} }; } });
    events.length = 0;
    m2.send('capture-on');
    await tick(); await tick();
    onError('the device went away');
    onAudio(floats(100, true), 48000);
    assert.deepStrictEqual(events.map((e) => e.kind), ['capturing', 'error']);
    m2.dispose();
  }

  // ---- the microphone window, with stand-ins for Electron ----
  {
    const sent = [];
    const ipc = {};
    let allow;
    let check;
    let partition;
    class FakeWin {
      constructor(opts) {
        this.opts = opts;
        this.destroyed = false;
        this.closedFns = [];
        this.webContents = { send: (...a) => sent.push(a), on() {}, setWindowOpenHandler() {} };
        FakeWin.made = (FakeWin.made || 0) + 1;
        FakeWin.last = this;
      }
      isDestroyed() { return this.destroyed; }
      loadFile(file) { this.file = file; return Promise.resolve(); }
      on(ev, fn) { if (ev === 'closed') this.closedFns.push(fn); }
      destroy() { this.destroyed = true; for (const fn of this.closedFns) fn(); }
    }
    const electron = {
      BrowserWindow: FakeWin,
      session: { fromPartition: (p) => { partition = p; return { setPermissionRequestHandler: (fn) => { allow = fn; }, setPermissionCheckHandler: (fn) => { check = fn; } }; } },
      ipcMain: { on: (ch, fn) => { ipc[ch] = fn; } },
    };
    const m = vl.chromiumMic(electron, '/app/src', { timeoutMs: 30 });
    assert.strictEqual(partition, 'companion-mic', 'its own session, in memory (no "persist:")');
    const got = [];
    const errors = [];
    const opening = m.open({ onAudio: (f, rate) => got.push([f.length, rate]), onError: (why) => errors.push(why) });
    await tick();
    const win = FakeWin.last;
    const wc = win.webContents;
    const other = {};
    const wp = win.opts.webPreferences;
    assert.deepStrictEqual([win.opts.show, wp.sandbox, wp.contextIsolation, wp.nodeIntegration, wp.partition, path.basename(wp.preload), path.basename(win.file)], [false, true, true, false, 'companion-mic', 'preload-mic.js', 'mic.html']);
    // Only that window, only the microphone.
    const ask = (w, perm, types) => { let ok = null; allow(w, perm, (v) => { ok = v; }, { mediaTypes: types }); return ok; };
    assert.deepStrictEqual([ask(wc, 'media', ['audio']), ask(wc, 'media', ['video']), ask(wc, 'media', ['audio', 'video']), ask(wc, 'media', []), ask(other, 'media', ['audio']), ask(wc, 'geolocation', ['audio'])], [true, false, false, false, false, false]);
    assert.deepStrictEqual([check(wc, 'media'), check(other, 'media'), check(wc, 'notifications')], [true, false, false]);
    assert.deepStrictEqual(sent.pop(), ['mic:start', 1]);
    ipc['mic:started']({ sender: other }, 1);
    ipc['mic:started']({ sender: wc }, 1);
    const src = await opening;
    ipc['mic:audio']({ sender: wc }, 1, [0.1, 0.2, 0.3], 48000);
    ipc['mic:audio']({ sender: other }, 1, [0.1], 48000);
    ipc['mic:audio']({ sender: wc }, 1, [0.1], 1);
    ipc['mic:audio']({ sender: wc }, 9, [0.1], 48000);
    ipc['mic:audio']({ sender: wc }, 1, ['x'], 48000);
    assert.deepStrictEqual(got, [[3, 48000]], 'only its own samples, from that window, for this opening');
    src.close();
    assert.deepStrictEqual(sent.pop(), ['mic:stop']);
    ipc['mic:audio']({ sender: wc }, 1, [0.1], 48000);
    assert.strictEqual(got.length, 1, 'nothing after it is closed');
    // No microphone: the page's reason.
    const failing = m.open({ onAudio() {}, onError() {} });
    await tick();
    assert.deepStrictEqual(sent.pop(), ['mic:start', 2]);
    ipc['mic:error']({ sender: wc }, 2, 'NotFoundError: Requested device not found');
    await assert.rejects(failing, /NotFoundError: Requested device not found/);
    // No answer at all: given up, and the page told to stop.
    await assert.rejects(m.open({ onAudio() {}, onError() {} }), /no answer from the microphone/);
    assert.deepStrictEqual(sent.pop(), ['mic:stop']);
    assert.strictEqual(FakeWin.made, 1, 'one window, kept between requests');
    // A new opening while one still waits: the waiting one is answered, never left hanging.
    const waiting = m.open({ onAudio() {}, onError() {} });
    await tick();
    const next = m.open({ onAudio() {}, onError() {} });
    await assert.rejects(waiting, /stopped before the microphone opened/);
    await tick();
    ipc['mic:started']({ sender: wc }, sent.pop()[1]);
    (await next).close();
    // The window gone while listening: said.
    const again = m.open({ onAudio() {}, onError: (why) => errors.push(why) });
    await tick();
    ipc['mic:started']({ sender: wc }, sent.pop()[1]);
    await again;
    m.dispose();
    assert.deepStrictEqual([win.destroyed, errors], [true, []], 'quitting closes it without an error');
  }

  // ---- the talk shortcut: a held key's repeats never send ----
  {
    const s = { last: 0 };
    const t0 = 100_000;
    assert.strictEqual(vl.pressAction(s, t0, false), 'start');
    assert.strictEqual(vl.pressAction(s, t0 + 600, true), 'ignore', "a held key's first repeat");
    for (let t = t0 + 640; t < t0 + 5000; t += 40) assert.strictEqual(vl.pressAction(s, t, true), 'ignore', 'repeats while held');
    assert.strictEqual(vl.pressAction(s, t0 + 7000, true), 'finish', 'pressed again after letting go: send it');
    assert.strictEqual(vl.pressAction(s, t0 + 7100, false), 'start', 'nothing listening: start');
  }

  // ---- what the menu, the tray and the setup say on Linux: how her name is heard there ----
  assert.deepStrictEqual(vl.wakeMenuLines(), ['Heard by whisper on this PC, a few seconds at a time', 'Nothing of it is kept or sent']);
  assert.strictEqual(vl.wakeMenuLines('Getting the speech model; voice works once it\'s here.')[2], 'Getting the speech model; voice works once it\'s here.', 'why it waits');
  assert.match(vl.WAKE_PRIVACY, /what is said near the computer is turned into text on this PC to hear her name; nothing of it is kept or sent/);
  assert.strictEqual(vl.trayWords('listening', 'Hey Maya'), 'Companion · Listening for “Hey Maya”, heard by whisper on this PC, nothing kept (Ctrl+Alt+M mutes)');
  assert.match(vl.trayWords('muted', 'Hey Maya'), /muted: not listening/);
  assert.strictEqual(vl.trayWords('paused', 'Hey Maya', '', 'Getting the speech model ready; try again in a moment.'), 'Companion · Wake word on, waiting: Getting the speech model ready; try again in a moment.');
  assert.match(vl.trayWords('paused', 'Hey Maya'), /microphone is busy/);
  assert.strictEqual(vl.trayWords('off', 'Hey Maya', 'Ctrl Alt Space'), 'Companion · Click Maya at the top or press Ctrl Alt Space to talk, or turn on Settings › Wake Word');
  assert.ok(!vl.trayWords('off', 'Hey Maya', '').includes('press'), 'the shortcut turned off is not offered');

  // ---- when a request can be heard on Linux (whisper is the only recognizer there) ----
  const ready = { bin: true, accurate: true, state: 'ready', getting: null, failed: 0 };
  assert.strictEqual(vl.notReady(ready), '');
  assert.match(vl.notReady({ ...ready, bin: false }), /needs whisper-cli/);
  assert.match(vl.notReady({ ...ready, accurate: false }), /turn it on under Settings/);
  assert.match(vl.notReady({ ...ready, failed: 2 }), /Hearing to try again/);
  assert.match(vl.notReady({ ...ready, state: 'off', getting: 'base.en-q8_0' }), /^Getting the speech model;/);
  assert.match(vl.notReady({ ...ready, state: 'off' }), /try again in a moment/);

  // ---- which listener main.js makes: Linux gets whisper through LinuxMic; Windows' lines are as they were ----
  {
    const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
    assert.ok(/const WAKE = VOICE\.ok && voice\.wakeSupport\(\);/.test(main));
    const make = main.slice(main.indexOf('function makeListener() {'), main.indexOf('function linuxNotReady() {'));
    assert.ok(/if \(OWN_MIC\) \{\s+return new voiceWin\.WhisperListener\(voiceEvent, \{[\s\S]*helper: \(onEvent\) => new voiceLinux\.LinuxMic\(onEvent, \{ open: linuxMic\(\)\.open, wake: linuxWake\(\), onSilent: WIN_VOICE \? micSilent : null \}\),/.test(make), 'Linux: whisper with Chromium\'s microphone, her name too (test/wake-linux.js)');
    assert.ok(make.includes('  return new voiceWin.WinListener(voiceEvent);\r\n}') || make.includes('  return new voiceWin.WinListener(voiceEvent);\n}'), "Windows: whisper, else its own recognizer, as before");
    assert.ok(main.includes("!OWN_MIC ? () => { if (!voiceNow.utterance) voiceStart('hold'); else if (voiceNow.mode === 'toggle') voiceFinish(); }"), "Windows' hold-to-talk as before");
    assert.ok(/if \(OWN_MIC\) \{ const why = linuxNotReady\(\); if \(why\) \{ whisperPrepare\(\); say\(why, \{ sticky: true \}\); return; \} \}/.test(main), 'Linux says what is missing before listening');
    assert.ok(main.includes('voiceLinux.trayWords(state, wakeSaid(), talkShortcutLabel(), wakeWordOn() ? linuxNotReady() : \'\')'), 'the tray says how her name is heard there');
    assert.ok(!/settings\.wakeWord &&|!settings\.wakeWord \|\|/.test(main), 'the wake word counts only where there is one (wakeWordOn)');
    // The page: the raw microphone (as the endpointing was tuned on), audio only, nothing else.
    const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'mic.html'), 'utf8');
    assert.ok(page.includes('getUserMedia({ audio: { channelCount: 1, echoCancellation: echo, noiseSuppression: false, autoGainControl: false }, video: false })'));
    assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|MediaRecorder|indexedDB|localStorage/.test(page), 'it records nothing and sends nothing but to the app');
    const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload-mic.js'), 'utf8');
    assert.deepStrictEqual([...preload.matchAll(/ipcRenderer\.(?:send|on)\('([^']+)'/g)].map((x) => x[1]).sort(), ['mic:audio', 'mic:error', 'mic:start', 'mic:started', 'mic:stop']);
  }
  console.log('voice on Linux: ok');
})();
