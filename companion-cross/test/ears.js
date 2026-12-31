// "Stop" and "wait" without her name (src/ears.js, required by test/run.js): which words count, that nothing else ever
// does, that her own voice is told from the person's, and how the times are counted. The real recognizer is run over
// spoken clips by test/ears-bench.js.
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const ears = require('../src/ears.js');
const { Timing } = require('../src/timing.js');
const { VoiceLink } = require('../src/voice-link.js');
const voice = require('../src/voice.js');

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Speech-like sound: bursts whose loudness changes, from a seed. */
function speech(ms, seed = 1, gain = 6000) {
  const n = ms * 16;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / 16000;
    const loud = 0.55 + 0.45 * Math.sin(2 * Math.PI * (2.3 + seed) * t + seed * 2) * Math.sin(2 * Math.PI * (1.1 + seed / 3) * t);
    b.writeInt16LE(Math.round(gain * loud * Math.sin(2 * Math.PI * (180 + 40 * seed) * t)), i * 2);
  }
  return b;
}
const quiet = (ms) => Buffer.alloc(ms * 32);

module.exports = (async () => {
  // ---- which words ----
  const is = (want, list, only) => { for (const t of list) assert.strictEqual(ears.controlWord(t, only), want, `${JSON.stringify(t)} → ${want}`); };
  is('stop', ['Stop.', 'stop', 'STOP!', 'Okay, stop.', 'No, no, stop!', 'Maya, stop.', 'My a stop.', 'And stop.', 'Mya stop.', 'Hey Maya, cancel that.', 'Cancel.', 'Cancel that, please.', 'Stop, stop, stop.', 'Never mind.', 'Wait, cancel.', 'wait cancel', 'Stop. Open Notes instead.', 'Stop talking.', 'Be quiet.', 'Stop now.',
    // Whatever follows (docs/project/A-PLUS-REQUIREMENTS.md, 7: a needless stop is better than one that did nothing).
    'Stop the server.', 'Stop the payment.', 'Stop sending.', 'Stop right there.', 'Stop, don\'t send it.', 'Stop don\'t send it', 'Cancel the order.', 'Cancel my subscription email.', 'stop and then open notes', 'Stop. Go on.', 'Yes, stop.']);
  is('wait', ['Wait.', 'Hold on.', 'Hang on!', 'Maya, wait.', 'Okay, hold on.', 'Wait a second.', 'Wait. Wait.',
    'Wait, don\'t send it.', 'Wait, not that one.', 'Hold on a second.', 'Hold on a minute.', 'Just a second.', 'Hold it.', 'Pause it.', 'Don\'t send it!', 'No, don\'t!', 'Don’t do that.', 'No, no, no!', 'Not yet.', 'Wait for the bus.', 'Hold on to it.', 'Wait. Open Notes.', 'Go on, wait.']);
  // Asked for in more words, by anybody and to her.
  for (const only of [false, true]) {
    is('stop', ['I said stop.', 'Can you stop?', 'Can you stop that please?', 'Will you stop?', 'You can stop now.', 'You should stop.', 'Maya, can you stop?', 'Maya, I want you to stop.', 'Let\'s stop here.', 'That\'s enough.', 'Enough.', 'Quit.', 'Quit it.'], only);
    is('wait', ['Could you wait?', 'Please can you wait a second?', 'I said wait.', 'Freeze.'], only);
  }
  is('stop', ['Can you stop the payment to Dana?']);
  is('go', ['Go on.', 'Okay, go on.', 'Continue.', 'Carry on.']);
  is(null, ["Don't stop.", 'Don’t stop.', 'There is a bus stop.', 'A bus stop', 'He told me to stop.', 'Nonstop.', 'I can\'t wait.', 'The weight is wrong.', '', 'um', 'Okay.', 'Maya.', 'Go on. Delete it.', 'Go on then.', 'No.', 'Don\'t worry about it.', 'Don\'t wait for me.',
    // The Companion's own commands, about something else.
    'Stop the music.', 'Pause the music.', 'Stop the timer.', 'Cancel my timer.', 'Stop taking notes.', 'Stop listening.',
    // Words that allow something are none of these: they never reach anything from here.
    'Yes.', 'Go ahead.', 'Allow it.', 'Do it.', 'Okay, go ahead.', 'Yes, 47.', 'Send it.', 'Open Notes.', 'You can go on now.', 'Can you continue?',
    'Can you stop the music?', 'You can cancel any time.']);
  is(null, ['Can you cancel my subscription on the site?', 'Could you wait for the download and open it?'], true);
  // What whisper wrote where the small recognizer heard one of the words.
  for (const [want, list] of [['stop', ['Top.', 'I think you should top.', 'Can you stop?']], ['wait', ['Weight.', 'Can you please weight?']], ['ask', ['He told me to stop.', 'Make that stop.', 'You can cancel any time.', 'Somebody wait.']],
    [null, ["Don't stop.", 'Do not stop.', 'A bus stop.', 'There is a bus stop.', 'The stop button is red.', 'The weight is wrong.', "I can't wait.", 'They put me on hold.', 'Open Notes.', 'Stop the music.', 'Maya, stop the timer.', 'Can you stop the music?', 'Stop listening.', '']]]) for (const t of list) assert.strictEqual(ears.spottedWord(t), want, t);
  is(null, ['Stop. Open Notes instead.', 'stop and then open notes'], true);
  is('stop', ['No, stop.', 'Stop! Stop it!'], true);
  // The editor's own stops are all stops here (shared/voice.ts STOPS).
  const ts = fs.readFileSync(path.join(__dirname, '..', '..', 'extensions', 'friedliver-agents', 'src', 'shared', 'voice.ts'), 'utf8');
  const theirs = [...ts.slice(ts.indexOf('const STOPS = new Set(['), ts.indexOf(']);', ts.indexOf('const STOPS = new Set(['))).matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] || m[2]);
  assert.ok(theirs.length > 10 && theirs.every((s) => ears.controlWord(s) === 'stop'), 'every stop the editor knows');

  // ---- the ears: short, at a pause, one of the words or nothing ----
  let clock = 100_000;
  let says = 'Stop.';
  const run = async (sounds, over = {}) => {
    const got = [];
    const looked = [];
    const e = new ears.ControlEars({ now: () => clock, onControl: (c) => got.push(c), transcribe: async (pcm) => { looked.push(pcm.length / 32); return { text: typeof says === 'function' ? says(looked.length) : says }; }, ...over });
    e.start();
    for (const s of sounds) for (let i = 0; i < s.length; i += 640) { clock += 20; e.push(s.subarray(i, i + 640)); await null; if (i % 6400 === 0) await tick(); }
    for (let i = 0; i < 5; i++) await tick();
    return { got, looked, e };
  };
  let r = await run([quiet(300), speech(400), quiet(600)]);
  assert.strictEqual(r.got.length, 1);
  assert.strictEqual(r.got[0].means, 'stop');
  assert.ok(r.got[0].at - r.got[0].wordEndAt >= 100 && r.got[0].at - r.got[0].wordEndAt <= 160, `the quiet waited: ${r.got[0].at - r.got[0].wordEndAt} ms`);
  // The same word again at once is one stop; "wait" then "stop" are two.
  r = await run([quiet(300), speech(400), quiet(300), speech(400), quiet(300)]);
  assert.strictEqual(r.got.length, 1, 'stop, stop');
  says = (n) => (n === 1 ? 'Wait.' : 'Stop.');
  r = await run([quiet(300), speech(400), quiet(300), speech(400), quiet(300)]);
  assert.deepStrictEqual(r.got.map((g) => g.means), ['wait', 'stop']);
  // The speech goes on before its words are known: a stop counts while she speaks, else only the whole.
  {
    const waits = [];
    const e = await run([quiet(300), speech(400), quiet(160), speech(500, 3), quiet(500)], { transcribe: () => new Promise((ok) => waits.push(ok)) });
    waits[0]({ text: 'Go on.' });
    await tick();
    waits[1]?.({ text: 'Go on without me.' });
    await tick();
    assert.strictEqual(waits.length, 2);
    assert.strictEqual(e.got.length, 0);
    says = 'Stop.';
    const talks = { talking: () => true, known: () => false, spoke: () => ({ hers: false }) };
    const s = await run([quiet(300), speech(400), quiet(160), speech(900, 3), quiet(500)], { transcribe: () => new Promise((ok) => setTimeout(() => ok({ text: 'Stop.' }), 5)), her: talks });
    await tick(20);
    assert.strictEqual(s.got.length, 1, 'while she speaks');
    const held = [];
    const m = await run([quiet(300), speech(400), quiet(160), speech(500, 3), quiet(500)], { transcribe: () => new Promise((ok) => held.push(ok)) });
    held[0]({ text: 'Stop.' });
    await tick();
    held[1]({ text: 'Stop the payment.' });
    await tick();
    assert.strictEqual(m.got.length, 1, '"Stop … the payment": one stop, at its first word');
  }
  // The recognizer slower than the quiet that ends it: it still counts.
  {
    let ok = () => {};
    const e = await run([quiet(300), speech(400), quiet(900)], { transcribe: () => new Promise((r) => (ok = r)) });
    ok({ text: 'Stop.' });
    await tick();
    assert.strictEqual(e.got.length, 1);
  }
  // "Go on" made of a fan by a recognizer that was told to expect it: not one.
  assert.strictEqual((await run([quiet(300), speech(400), quiet(900)], { transcribe: async (_pcm, o) => ({ text: o?.plain ? '' : 'Go on.' }) })).got.length, 0);
  assert.strictEqual((await run([quiet(300), speech(400), quiet(900)], { transcribe: async () => ({ text: 'Go on.' }) })).got.length, 1);
  // A click is nothing; silence runs no recognizer.
  says = 'Stop.';
  assert.strictEqual((await run([quiet(300), speech(60), quiet(3000)])).looked.length, 0);
  // Talk with no pause (a television): looked at in pieces of at most 2.5 s that overlap, and nothing kept beyond.
  says = (n) => (n === 3 ? 'and then stop. Please' : 'and so the match goes');
  r = await run([quiet(300), speech(9000), quiet(400)]);
  assert.ok(r.looked.length >= 4 && r.looked.every((ms) => ms <= 2500), r.looked.join());
  assert.deepStrictEqual(r.got.map((g) => g.means), [], '"then stop" in a sentence is not one');
  says = (n) => (n === 3 ? 'no. Stop!' : 'and so the match goes');
  assert.deepStrictEqual((await run([quiet(300), speech(9000), quiet(400)])).got.map((g) => g.means), ['stop']);
  // Not while something else listens; not once closed, even when the words come later.
  says = 'Stop.';
  assert.strictEqual((await run([quiet(300), speech(400), quiet(600)], { allowed: () => false })).got.length, 0);
  let late = () => {};
  const closed = await run([quiet(300), speech(400), quiet(600)], { transcribe: () => new Promise((ok) => (late = ok)) });
  closed.e.stop();
  late({ text: 'Stop.' });
  await tick();
  assert.strictEqual(closed.got.length, 0, 'closed: what was still being heard is dropped');
  // Recognition that fails says so and goes on.
  let failed = 0;
  r = await run([quiet(300), speech(400), quiet(300), speech(400), quiet(300)], { transcribe: async () => { if (!failed) throw new Error('x'); return { text: 'Stop.' }; }, onFailure: () => failed++ });
  assert.deepStrictEqual([failed, r.got.length], [1, 1]);

  // ---- slower than the talk: every stretch is looked at, none dropped for a newer one ----
  for (const lag of [900, 1500, 3000]) {
    const texts = ['We should call them.', 'Stop.', 'Did you hear that?', 'Yes I did.'];
    const sounds = [speech(900, 1), speech(400, 2), speech(900, 3), speech(900, 4)];
    const marks = sounds.map((x) => x.subarray(x.length - 6400, x.length - 6336).toString('latin1'));
    const q = await run([quiet(300), ...sounds.flatMap((x) => [x, quiet(500)]), quiet(5000)], { transcribe: async (pcm) => { const h = pcm.toString('latin1'); const until = clock + lag; while (clock < until) await tick(); return { text: texts.filter((_, i) => h.includes(marks[i])).join(' ') }; } });
    assert.deepStrictEqual(q.got.map((g) => g.means), ['stop'], `a recognizer that takes ${lag} ms`);
  }

  // ---- the small recognizer: a phrase counts before whisper has looked, and the work waits where it alone cannot tell ----
  {
    const phrase = async (w, sounds, text, more = {}) => {
      const log = [];
      let hear = null;
      const spot = { open: (f) => ((hear = f), true), push: () => {}, settle: () => { if (w && hear) { const f = hear; hear = null; f(w); } }, close: () => {} };
      const { got } = await run(sounds, { spot, transcribe: async () => { for (let i = 0; i < 3; i++) await tick(); return { text }; }, onPause: () => log.push('pause'), onResume: () => log.push('resume'), onUnsure: () => log.push('unsure'), ...more });
      return [...log, ...got.map((g) => `${g.means} by ${g.by}`)];
    };
    const stop = { means: 'stop', phrase: 'STOP', firstMs: 500, lastMs: 700 };
    const said = [quiet(300), speech(400), quiet(900)];
    assert.deepStrictEqual(await phrase(stop, said, 'Up.'), ['pause', 'stop by small'], 'said on its own: taken, whatever whisper makes of it');
    assert.deepStrictEqual(await phrase({ ...stop, means: 'wait', phrase: 'WAIT' }, said, 'Stop.'), ['pause', 'wait by small', 'stop by whisper'], 'whisper may still make a stop of a wait');
    assert.deepStrictEqual(await phrase({ ...stop, means: 'none', phrase: 'DONT STOP' }, said, "Don't stop."), []);
    const long = [quiet(300), speech(1500), quiet(900)]; // the word is over long before the voice
    assert.deepStrictEqual(await phrase(stop, long, 'The stop button is red.'), ['pause', 'resume']);
    assert.deepStrictEqual(await phrase(stop, long, 'Stop the payment to Dana.'), ['pause', 'stop by whisper']);
    // Heard, and the words hold it: taken when it is plain, asked about when it is not, never let go without a word.
    const late = { ...stop, firstMs: 1500, lastMs: 1700 };
    assert.deepStrictEqual(await phrase(late, long, 'I think you should top.'), ['pause', 'stop by whisper']);
    assert.deepStrictEqual(await phrase({ ...late, means: 'wait', phrase: 'WAIT' }, long, 'Can you please weight?'), ['pause', 'wait by whisper']);
    assert.deepStrictEqual(await phrase(late, long, 'He told me to stop.'), ['pause', 'unsure']);
    assert.deepStrictEqual(await phrase(late, long, "Please don't stop."), ['pause', 'resume']);
    assert.deepStrictEqual(await phrase(late, long, 'We met at the bus stop.'), ['pause', 'resume']);
    assert.deepStrictEqual(await phrase(late, long, 'Open the red one.'), ['pause', 'resume']);
    assert.deepStrictEqual(await phrase({ ...stop, firstMs: 1500, lastMs: 1700 }, long, ''), ['pause', 'unsure'], 'nobody can tell: it stays held');
    assert.deepStrictEqual(await phrase(stop, long, ''), ['pause', 'stop by small']);
  }

  // ---- her own voice ----
  const asHers = (pcm) => { const f = new Float32Array(Math.floor((pcm.length / 2) * 1.5)); for (let i = 0; i < f.length; i++) f[i] = pcm.readInt16LE(Math.min(pcm.length - 2, Math.floor(i / 1.5) * 2)) / 32768; return f; };
  const mine = speech(900, 2);
  const whose = async (text, sound, extra = {}) => {
    const her = new ears.HerVoice({ now: () => clock });
    her.said({ text, ...(extra.noSound ? {} : { samples: asHers(mine), rate: 24000 }) });
    return (await run([quiet(160), sound, quiet(600)], { her })).got.length;
  };
  assert.strictEqual(await whose('Stop.', mine), 0, 'her own "stop", 160 ms later in the room: not a stop');
  assert.strictEqual(await whose('Stop.', speech(500, 5)), 1, "the person's, while she says the same word: a stop");
  assert.strictEqual(await whose('Stopped.', mine), 0, 'her own "Stopped.", heard as "Stop.": not a stop, or it goes round for ever');
  assert.strictEqual(await whose('Stopped.', speech(500, 5)), 1, "the person's, over it");
  assert.strictEqual(await whose('The report is ready.', mine), 1, 'she says no such word: whoever it was, it stops');
  assert.strictEqual(await whose('Say stop to end it.', mine, { noSound: true }), 0, "the system's voice says it, with no sound to compare: hers");
  assert.strictEqual(await whose('It is saved.', mine, { noSound: true }), 1);
  // Silenced: what she would have said later no longer counts.
  const her = new ears.HerVoice({ now: () => clock });
  her.said({ text: 'First.', samples: asHers(mine), rate: 24000 });
  her.said({ text: 'Stop.', samples: asHers(mine), rate: 24000 });
  her.cut();
  clock += 1500;
  assert.strictEqual(her.spoke('stop', mine, clock - 900, clock).hers, false);

  // ---- somebody speaks over her: she pauses at once; words keep her silent, anything else and she goes on ----
  const over = async (text, person, { answer = 'The report is ready and saved.', then = 900, more = {} } = {}) => {
    const h = new ears.HerVoice({ now: () => clock });
    h.next();
    h.said({ text: answer, samples: asHers(Buffer.concat([speech(3000, 2), speech(3000, 1)])), rate: 24000 });
    const log = [];
    const began = clock;
    let handed = null;
    const { got } = await run([quiet(500), ...person, quiet(then)], { her: h, transcribe: async () => ({ text }), onHush: () => log.push(['hush', clock - began]), onGoOn: () => log.push(['go on', clock - began]), onWords: (w) => { handed = w; h.cut(); log.push(['words', clock - began]); }, ...more });
    return { got, log, handed, h };
  };
  let o = await over('Actually the other file.', [speech(900, 5)]);
  assert.deepStrictEqual(o.log.map((l) => l[0]), ['hush', 'words']);
  assert.ok(o.log[0][1] >= 500 + ears.BARGE_MS && o.log[0][1] <= 500 + 260, `silent ${o.log[0][1] - 500} ms after the voice began`);
  assert.ok(o.handed.sound.length / 32 >= 900 && o.handed.sound.length / 32 <= 1500, 'from its first word');
  assert.strictEqual(o.got.length, 0);
  // A stop: paused, then stopped; not gone on in between.
  o = await over('Stop.', [speech(400, 5)]);
  assert.deepStrictEqual([o.log.map((l) => l[0]), o.got.map((g) => g.means)], [['hush'], ['stop']]);
  // A cough, a hum, whisper's "Thank you." for a noise: she goes on where she was, and after two such only words stop her.
  for (const text of ['', 'Hmm.', 'Thank you.']) assert.deepStrictEqual((await over(text, [speech(220, 5)])).log.map((l) => l[0]), ['hush', 'go on'], JSON.stringify(text));
  o = await over('', [speech(300, 5), quiet(700), speech(300, 5), quiet(700), speech(300, 5), quiet(700), speech(300, 5)]);
  assert.strictEqual(o.log.filter((l) => l[0] === 'hush').length, 2, 'a loud room does not keep pausing her');
  // A longer voice whisper only makes "Thank you." of: somebody all the same.
  assert.deepStrictEqual((await over('Thank you.', [speech(700, 5)])).log.map((l) => l[0]), ['hush', 'words']);
  // Her name, then the stop: she stays silent in between, and it is a stop. Her name alone: she listens.
  let nth = 0;
  o = await over('', [speech(400, 5), quiet(700), speech(400, 5)], { more: { transcribe: async () => ({ text: nth++ ? 'Stop.' : 'Maya.' }) } });
  assert.deepStrictEqual([o.log.map((l) => l[0]), o.got.map((g) => g.means)], [['hush'], ['stop']]);
  assert.deepStrictEqual((await over('Maya.', [speech(400, 5)], { then: 2600 })).log.map((l) => l[0]), ['hush', 'words']);
  // A click does not pause her; the system's voice, which no echo cancelling takes out, is never paused by sound alone.
  assert.deepStrictEqual((await over('', [speech(80, 5)])).log, []);
  {
    const h = new ears.HerVoice({ now: () => clock });
    h.said({ text: 'The report is ready and it is saved in your folder now.' });
    const log = [];
    await run([quiet(300), speech(900, 5), quiet(600)], { her: h, transcribe: async () => ({ text: 'something else' }), onHush: () => log.push('hush'), onWords: () => log.push('words') });
    assert.deepStrictEqual(log, []);
  }
  // Her own words coming back are nobody's: she goes on.
  o = await over('The report is ready and saved.', [speech(900, 5)]);
  assert.deepStrictEqual(o.log.map((l) => l[0]), ['hush', 'go on']);
  // A recognizer that fails: not known what it was, so she stays silent and it is heard again.
  o = await over('', [speech(400, 5)], { then: 6000, more: { transcribe: async () => { throw new Error('x'); } } });
  assert.deepStrictEqual(o.log.map((l) => l[0]), ['hush', 'words']);
  // Paused and going on: what she says later comes that much later.
  {
    const h = new ears.HerVoice({ now: () => clock });
    const at = clock;
    h.said({ text: 'One.', samples: new Float32Array(24000).fill(0.1) });
    h.said({ text: 'Stop.', samples: new Float32Array(24000).fill(0.1) });
    clock = at + 500; h.hold();
    clock = at + 2500; h.goOn();
    assert.deepStrictEqual(h.pieces.map((p) => [p.at - at, p.end - at]), [[2500, 3000], [3000, 4000]]);
    assert.strictEqual(h.until - at, 4000);
  }

  // ---- the times ----
  let t = 0;
  const lines = [];
  const timing = new Timing({ now: () => t, print: (l) => lines.push(l) });
  t = 850; timing.heard(0);
  t = 1500; timing.mark('taken'); timing.mark('sound');
  t = 1900; timing.mark('sound');
  t = 3000; timing.mark('action');
  t = 9000; timing.mark('result'); timing.mark('action');
  assert.deepStrictEqual(timing.done, [{ what: 'request', words: 850, taken: 1500, sound: 1500, action: 3000, result: 9000 }]);
  t = 10_700; timing.stopping('stop', 10_000, true);
  t = 10_710; timing.stopped('silent');
  t = 10_760; timing.stopped('stopped');
  assert.deepStrictEqual(timing.done[1], { what: 'stop', taken: 700, silent: 710, stopped: 760 });
  timing.hushed(true);
  t = 11_000; timing.stopping('stop', 10_900, true);
  t = 11_050; timing.stopped('stopped');
  assert.deepStrictEqual(timing.done[2], { what: 'stop', taken: 100, silent: -140, stopped: 150 }, 'silent before the word had ended');
  assert.ok(lines.length === 3 && lines.every((l) => l.startsWith('timing: {')));

  // ---- a stop reaches every window that was talked to ----
  if (process.platform !== 'win32') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ears-link-'));
    const got = { a: '', b: '' };
    const servers = {};
    const window = async (name, focusedAt) => {
      const address = path.join(dir, `voice-${name === 'a' ? 1 : 2}.sock`);
      if (!servers[name]) { servers[name] = net.createServer((s) => { s.setEncoding('utf8'); s.on('data', (d) => (got[name] += d)); s.on('error', () => {}); }); await new Promise((ok) => servers[name].listen(address, ok)); }
      fs.writeFileSync(path.join(dir, `voice-${name === 'a' ? 1 : 2}.json`), JSON.stringify({ version: 1, pid: process.pid, address, token: name.repeat(32), focusedAt }));
    };
    await window('a', 1);
    const link = new VoiceLink(() => {}, dir);
    assert.ok(await link.connect());
    await window('b', 2);
    assert.ok(await link.connect(), 'the other window came to the front');
    assert.strictEqual(link.stopAll(), true);
    for (let i = 0; i < 50 && !(got.a.split('"stop"').length > 1 && got.b.includes('"stop"')); i++) await tick(10);
    assert.ok(got.a.includes('"stop"') && got.b.includes('"stop"'), 'both were told');
    assert.strictEqual(new VoiceLink(() => {}, path.join(dir, 'none')).stopAll(), false, 'none to tell');
    link.close();
    for (const s of Object.values(servers)) s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // ---- "wait" reaches them too, their connections stay open while they wait, and the answer comes once for all ----
  if (process.platform !== 'win32') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ears-hold-'));
    const windows = {};
    /** A window that answers as the editor does; `busy`: something of voice's runs there. */
    const window = async (name, focusedAt, busy) => {
      const w = (windows[name] ??= { log: [], held: false, busy, open: 0, address: path.join(dir, `voice-${name}.sock`) });
      if (!w.server) {
        w.server = net.createServer((c) => {
          w.open++;
          w.last = c;
          c.setEncoding('utf8');
          c.on('error', () => {});
          c.on('close', () => { w.open--; });
          c.on('data', (d) => {
            for (const l of w.mute ? [] : d.split('\n').filter(Boolean)) {
              const { type } = JSON.parse(l);
              w.log.push(type);
              const reply = (o) => c.write(`${JSON.stringify({ v: 1, ...o })}\n`);
              if (type === 'hello') reply({ type: 'ready', workspace: name, holds: true, ...(w.held ? { held: true } : {}) });
              if (type === 'hold') { w.held = w.busy; reply({ type: 'held', on: w.busy, ...(w.busy ? {} : { nothing: true }) }); }
              if (type === 'go' && w.held) { w.held = false; reply({ type: 'held', on: false }); }
              if (type === 'stop') { w.held = false; w.busy = false; reply({ type: 'stopped' }); }
            }
          });
        });
        await new Promise((ok) => w.server.listen(w.address, ok));
      }
      fs.writeFileSync(path.join(dir, `voice-${name}.json`), JSON.stringify({ version: 1, pid: process.pid, address: w.address, token: name.repeat(32), focusedAt }));
      return w;
    };
    const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await tick(10); assert.ok(f(), f.toString()); };
    for (const front of [true, false]) {
      // The work runs in window 1; 2 is in front, with work of its own or none.
      const replies = [];
      const heard = () => replies.filter((r) => r.type === 'held');
      const a = await window('1', 1, true), b = await window('2', 0, front);
      a.busy = true; b.busy = front;
      const link = new VoiceLink((r) => replies.push(r), dir);
      await link.connect();
      await window('2', 2, front);
      await link.connect();
      link.holdAll();
      await until(() => a.held && b.held === front && heard().length === 1);
      assert.deepStrictEqual(heard(), [{ type: 'held', on: true }], 'once');
      assert.strictEqual(a.open, 1, 'its connection stays, so it knows who can say "go on"');
      link.goAll();
      await until(() => !a.held && !b.held && heard().length === 2);
      assert.strictEqual(heard()[1].on, false);
      // Held and let go before either was answered: the last word holds.
      link.holdAll(); link.goAll(); link.holdAll();
      await until(() => a.held && b.held === front);
      await tick(50);
      assert.strictEqual(heard().at(-1).on, true);
      link.stopAll();
      await until(() => !a.busy && !b.busy && !a.held);
      assert.ok(a.log.lastIndexOf('stop') > a.log.lastIndexOf('hold'), 'stopped where it waited, before that connection closed');
      link.close();
      await until(() => a.open === 0);
    }
    // Neither has anything running: said so. A Companion that connects to a window that holds knows it.
    const none = [];
    const link = new VoiceLink((r) => none.push(r), dir);
    await link.connect();
    link.holdAll();
    await until(() => none.some((r) => r.type === 'held'));
    assert.deepStrictEqual(none.at(-1), { type: 'held', on: false, nothing: true });
    link.close();
    windows['2'].held = true;
    const back = [];
    const again = new VoiceLink((r) => back.push(r), dir);
    await again.connect();
    await until(() => back.length);
    assert.strictEqual(back[0].held, true);
    assert.strictEqual(again.goAll(), true);
    await until(() => !windows['2'].held);
    again.close();
    // A window that never answers: that it cannot be told, not that it waits; the same for "go on"; a noise's hold is not
    // told. One whose connection broke still holds: nobody says "Going on.".
    const mute = await window('3', 9, true);
    mute.mute = true;
    const said = [];
    const m = new VoiceLink((r) => said.push(r), dir, { heldMs: 80 });
    await m.connect();
    assert.strictEqual(m.holdAll(), true);
    await until(() => said.length === 1);
    assert.deepStrictEqual(said[0], { type: 'held', on: true, unsure: true });
    assert.ok(/can’t tell/.test(voice.spokenReply(said[0])) && /can’t tell/.test(voice.sayReply(said[0])));
    assert.strictEqual(m.goAll(), true);
    await until(() => said.length === 2);
    assert.deepStrictEqual(said[1], { type: 'held', on: false, unsure: true });
    m.holdAll(true);
    await tick(150);
    assert.strictEqual(said.length, 2);
    m.holdAll();
    mute.last.destroy();
    await until(() => said.length === 3);
    assert.deepStrictEqual(said[2], { type: 'held', on: false, lost: true });
    assert.strictEqual(m.goAll(), false);
    await tick(20);
    assert.strictEqual(said.length, 3);
    assert.ok(!said.some((r) => /Going on|^Waiting/.test(voice.spokenReply(r))));
    m.close();
    for (const w of Object.values(windows)) w.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // ---- with headphones: nothing of her comes back, so the sound as it is counts, until it does ----
  {
    let now = 50_000;
    const her = new ears.HerVoice({ now: () => now });
    const guard = new ears.EchoGuard(her);
    const long = speech(9000, 3);
    her.said({ text: 'A long answer.', samples: asHers(long), rate: 24000 });
    const clean = (n) => Buffer.alloc(n, 1), faint = Buffer.alloc(640);
    /** `ms` of `raw(at)`; how many of the pieces were taken as they are. */
    const over = (ms, raw) => { let n = 0; for (let t = 0; t < ms; t += 20) { const r = raw(now - 50_000); now += 20; if (guard.pick(clean(r.length), r) === r) n++; } return n; };
    assert.strictEqual(over(2900, () => faint), 0, 'not known yet: her sound may still be on its way');
    assert.ok(over(900, () => faint) > 10, 'nothing came back');
    const person = speech(700, 6);
    assert.strictEqual(over(680, (at) => person.subarray((at % 640) * 32, (at % 640) * 32 + 640)), 34, 'the person speaks over her: every bit of it as it is');
    assert.ok(over(1500, (at) => long.subarray((at - 100) * 32, (at - 100) * 32 + 640)) < 40, 'the headphones came off: her own sound is in it');
    assert.strictEqual(over(500, (at) => long.subarray((at - 100) * 32, (at - 100) * 32 + 640)), 0);
    assert.strictEqual(guard.pick(faint, null), faint, 'only one sound: that one');
    // Remembered from the last time: right from her first word, and put right when it is not so any more.
    const changes = [];
    const next = new ears.HerVoice({ now: () => now });
    const again = new ears.EchoGuard(next, { none: true, onChange: (n) => changes.push(n) });
    next.said({ text: 'Another answer.', samples: asHers(long), rate: 24000 });
    const began = now;
    const taken = (ms, raw) => { let n = 0; for (let t = 0; t < ms; t += 20) { const r = raw(now - began); now += 20; if (again.pick(clean(r.length), r) === r) n++; } return n; };
    assert.strictEqual(taken(400, () => faint), 20);
    assert.ok(taken(1500, (at) => long.subarray((at - 100) * 32, (at - 100) * 32 + 640)) < 40);
    assert.deepStrictEqual(changes, [false]);
  }

  // ---- main.js: what is heard here only ends, holds or lets go ----
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
  const cutOut = (from, to) => { const i = mainJs.indexOf(from), j = mainJs.indexOf(to); assert.ok(i > 0 && j > i, from); return mainJs.slice(i, j); };
  // (Words over her that are none of these are bargeIn's, below.)
  const part = cutOut('function earsWanted()', '/** Somebody speaks over her: her sound') + cutOut('/** The request being heard was only one', "/** What the editor's reply changes for the ears");
  assert.ok(part.length > 500);
  assert.deepStrictEqual([...new Set([...part.matchAll(/voice\.wire\.(\w+)/g)].map((m) => m[1]))].sort(), ['cancel'], 'stop, wait and go on by stopAll, holdAll, goAll');
  assert.ok(!/voiceStart|voiceType|wire\.(final|typed|partial)|startEditor/.test(part), 'never a request');
  assert.ok(part.includes('!settings.wakeMuted') && part.includes('Date.now() < speakingUntil || taskRuns()'), 'muted: closed; else only while she speaks or a task runs');
  assert.ok(mainJs.includes("partition: 'companion-ears-mic', echo: true"), 'with the echo cancelled');
  assert.ok(mainJs.includes('held, ears: !!earsOpen,'), 'and the orb shows it');
  {
    // The person's "wait" and a noise's hold, in every order: probe and probed never touch what the person asked for.
    const code = cutOut('function probe()', '/** Somebody speaks over her: her sound') + cutOut('/** "Stop", "wait" or "go on" was said while', '/** Linux notes (notes-linux.js)') + cutOut('function taskRuns()', 'const earsBusy') + cutOut('function voiceReply(r, silent = false)', '/**\n * The session shortcut');
    const nothing = () => {};
    const sent = [], said = [];
    const ctx = {
      setTimeout, clearTimeout, Date, String, GO_MS: 30000, SENT_WAIT_MS: 15000, runningAt: Date.now(), stopTelling: null, speakingUntil: 0, lastSentWords: null, workingSince: 0, islandAck: null, agents: [], saidLately: [], lastReplyAsked: false,
      voiceNow: { utterance: null, sent: [] }, recent: { add: nothing }, timing: { stopping: nothing, mark: nothing, stopped: nothing }, behindNow: { heard: nothing }, hush: nothing, herVoice: () => false, listenOnInTalk: nothing, islandUpdate: nothing, earsUpdate: nothing, controlEnds: nothing, notesReply: () => false,
      island: { stillWorking: () => true, tasksNow: () => ({ working: 1 }), ackAfter: () => null, workingAfter: () => 1 }, whisper: { remember: () => [] }, followUpCheck: { asks: () => false }, voicePanel: null, voice,
      say: nothing, speakReply: (r) => { const w = voice.spokenReply(r); if (w) said.push(w); },
      voiceLink: { open: true, starting: false, holdAll: (q) => (sent.push(q ? 'hold?' : 'hold'), ctx.there), goAll: (q) => (sent.push(q ? 'go?' : 'go'), ctx.there), stopAll: () => sent.push('stop') },
    };
    require('vm').createContext(ctx);
    require('vm').runInContext(code, ctx);
    const on = { type: 'held', on: true }, off = { type: 'held', on: false }, onQ = { ...on, quiet: true }, offQ = { ...off, quiet: true };
    const go = (steps, now = {}) => {
      sent.length = said.length = 0;
      Object.assign(ctx, { held: false, editorHolds: true, probing: 0, quietGo: false, quietStop: false, speakingUntil: 0, waitSays: '', waitedAt: 0, voiceRunning: true, sentAt: 0, there: true }, now);
      for (const s of steps) if (typeof s === 'object') ctx.voiceReply(s); else if (['stop', 'wait', 'go'].includes(s)) ctx.controlSaid(s, Date.now(), true, s); else ctx[s]();
      return [sent.join(' '), said.join(' '), ctx.held];
    };
    const asks = 'I heard you and I’m waiting. Say “go on”, or “stop”.';
    assert.deepStrictEqual(go(['wait', on, 'go', off]), ['hold go', 'Waiting. Going on.', false]);
    assert.deepStrictEqual(go(['wait', 'probe', 'probed', on]), ['hold', 'Waiting.', true], 'a noise before the editor answered');
    assert.deepStrictEqual(go(['wait', 'probe', on, 'probed', 'probe', 'probed']), ['hold', 'Waiting.', true]);
    assert.deepStrictEqual(go(['wait', 'probe', 'askWait', on]), ['hold', 'Waiting.', true]);
    assert.deepStrictEqual(go(['probe', onQ, 'probed', offQ]), ['hold? go?', '', false], 'a noise only');
    assert.deepStrictEqual(go(['probe', on, 'probed', off]), ['hold? go?', '', false], 'with an editor that knows no quiet hold');
    assert.deepStrictEqual(go(['probe', 'wait', onQ, 'probed', on]), ['hold? hold', 'Waiting.', true]);
    assert.deepStrictEqual(go(['probe', onQ, 'probed', 'wait', on, 'go', off]), ['hold? go? hold go', 'Waiting. Going on.', false]);
    assert.deepStrictEqual(go(['probe', onQ, 'askWait', on, 'probed']), ['hold? hold', asks, true], 'told to the editor as a wait of the person');
    assert.deepStrictEqual(go(['wait', { type: 'held', on: false, nothing: true }]), ['hold', 'Nothing is running.', false]);
    assert.deepStrictEqual(go(['wait', { ...on, unsure: true }])[2], true, 'not known: "go on" and "stop" still count');
    assert.match(go(['wait', { ...on, unsure: true }])[1], /^I can’t tell whether it waits/);
    assert.match(go(['wait'], { there: false })[1], /^I can’t reach FriedLiver to let it wait/);
    assert.match(go(['go'], { held: true, waitedAt: Date.now(), there: false })[1], /^I lost the connection/);
    // Only talking, as far as she knows: FriedLiver hears the "stop" too, and says so only when something did run.
    const talks = () => ({ voiceRunning: false, speakingUntil: Date.now() + 1000 });
    assert.deepStrictEqual(go(['stop', { type: 'stopped' }], talks()), ['stop', '', false]);
    assert.deepStrictEqual(go(['stop', { type: 'stopped' }, { type: 'stopped' }], talks()), ['stop', 'Stopped.', false]);
    assert.deepStrictEqual(go(['wait'], talks()), ['', '', false]);
    assert.deepStrictEqual(go(['wait', on, 'stop', { type: 'stopped' }]), ['hold stop', 'Waiting. Stopped.', false]);
  }
  const barge = mainJs.slice(mainJs.indexOf('async function bargeIn('), mainJs.indexOf('/** The request being heard was only one'));
  assert.ok(barge.includes("await voiceStart('toggle', null, true);"), 'spoken over: heard as an open conversation is, which followUp.js judges');
  assert.ok(!/wire\.(final|typed|partial)|voiceType/.test(barge), 'and never sent from here');
  assert.ok(barge.includes('voiceNow.over = true;') && mainJs.includes("return voiceNow.over && v.why !== 'named' ? { send: false, why: 'said over her' } : v;"), 'only what was said to her by name goes on');
  // Words over the last of her voice, where the listening after her answer has just begun and dropped them as hers: it begins
  // anew with them (a request by name was lost there). One that has heard words keeps them.
  for (const heardAny of [false, true]) {
    const did = [];
    const voiceNow = { utterance: 'u1', followUp: true, heardAny };
    const listener = { cancel: () => did.push('cancel'), wakeOff: () => {}, before: (s) => did.push(`from ${s.length}`) };
    const names = { recent: { add() {} }, hush() {}, voice: { talkWindowMs: () => 1, wire: { cancel: () => 'c' } }, settings: {}, wakeWordOn: () => true, voiceNow, notesNow: {}, askWait: () => did.push('ask'), listener, voiceLink: { send() {} }, voiceStopped: () => { voiceNow.utterance = null; }, voiceStart: async () => { did.push('start'); Object.assign(voiceNow, { utterance: 'u2', followUp: true }); } };
    await new Function(...Object.keys(names), `let wakeListening; ${barge.slice(0, barge.lastIndexOf('}') + 1)} return bargeIn('Maya, the other file', Buffer.alloc(4));`)(...Object.values(names));
    assert.deepStrictEqual(did, heardAny ? ['ask'] : ['cancel', 'start', 'from 4']);
  }
  console.log('"stop" and "wait" without her name: ok');
})();
