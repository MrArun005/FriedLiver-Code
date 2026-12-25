// whisper.js, vad.js and voice-win.js's WhisperListener, without whisper or a microphone (required by test/run.js).
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const whisper = require('../src/whisper.js');
const vad = require('../src/vad.js');
const voiceWin = require('../src/voice-win.js');
const voice = require('../src/voice.js');

/** `ms` of a 440 Hz tone (loud) or silence, 16 kHz mono 16-bit. */
function sound(ms, loud) {
  const n = (ms * 16000) / 1000;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(loud ? Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 16000)) : (i % 7) - 3, i * 2);
  return b;
}
const chunks = (buf, ms = 50) => { const out = []; for (let i = 0; i < buf.length; i += ms * 32) out.push(buf.subarray(i, i + ms * 32)); return out; };

module.exports = (async () => {
  // ---- the models: pinned, checked ----
  for (const [id, m] of Object.entries(whisper.MODELS)) {
    assert.match(m.sha256, /^[0-9a-f]{64}$/, id);
    assert.ok(whisper.modelUrl(id).startsWith(`https://huggingface.co/ggerganov/whisper.cpp/resolve/${whisper.MODEL_COMMIT}/`), 'a URL at one commit');
  }
  assert.ok(whisper.MODELS[whisper.DEFAULT_MODEL]);

  // ---- the download: hashed as it comes, a wrong checksum leaves nothing ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisper-ci-'));
  const body = crypto.randomBytes(3 * 1024 * 1024 + 17);
  whisper.MODELS['ci-test'] = { file: 'ggml-ci.bin', bytes: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex') };
  const fakeFetch = (bytes) => async (url) => ({ ok: true, status: 200, url: url.replace('huggingface.co', 'cdn.example'), body: (async function* () { for (let i = 0; i < bytes.length; i += 65536) yield bytes.subarray(i, i + 65536); })() });
  const seen = [];
  assert.strictEqual(await whisper.modelReady(dir, 'ci-test'), false, 'not there yet');
  const got = await whisper.download(dir, { id: 'ci-test', fetchImpl: fakeFetch(body), onProgress: (p) => seen.push(p.got) });
  assert.strictEqual(got, whisper.modelPath(dir, 'ci-test'));
  assert.ok(seen.length >= 3 && seen[seen.length - 1] === body.length, 'progress, to the end');
  assert.strictEqual(await whisper.modelReady(dir, 'ci-test'), true, 'there and matching');
  fs.unlinkSync(got);
  const bad = Buffer.from(body); bad[1000] ^= 1;
  await assert.rejects(whisper.download(dir, { id: 'ci-test', fetchImpl: fakeFetch(bad) }), /checksum/);
  assert.deepStrictEqual(fs.readdirSync(dir), [], 'a wrong download leaves no file');
  await assert.rejects(whisper.download(dir, { id: 'ci-test', fetchImpl: fakeFetch(Buffer.concat([body, Buffer.from('x')])) }), /bigger/);
  await assert.rejects(whisper.download(dir, { id: 'ci-test', fetchImpl: fakeFetch(body), url: 'http://huggingface.co/x' }), /HTTPS/);
  fs.writeFileSync(whisper.modelPath(dir, 'ci-test'), bad);
  assert.strictEqual(await whisper.modelReady(dir, 'ci-test'), false, 'a changed model file is not used');
  // One download at a time for each model: asked twice, the same one; another model has its own.
  whisper.MODELS['ci-test-2'] = { ...whisper.MODELS['ci-test'], file: 'ggml-ci-2.bin' };
  const slowFetch = async (url) => ({ ok: true, status: 200, url, body: (async function* () { await new Promise((r) => setTimeout(r, 5)); yield body; })() });
  const d1 = whisper.download(dir, { id: 'ci-test', fetchImpl: slowFetch });
  assert.strictEqual(whisper.download(dir, { id: 'ci-test', fetchImpl: slowFetch }), d1, 'the same model: the download on its way');
  const d2 = whisper.download(dir, { id: 'ci-test-2', fetchImpl: slowFetch });
  assert.notStrictEqual(d2, d1, 'another model: its own download');
  assert.deepStrictEqual(await Promise.all([d1, d2]), [whisper.modelPath(dir, 'ci-test'), whisper.modelPath(dir, 'ci-test-2')]);
  assert.strictEqual(await whisper.modelReady(dir, 'ci-test-2'), true);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  delete whisper.MODELS['ci-test'];
  delete whisper.MODELS['ci-test-2'];

  // ---- Hearing: Fast (as before), Better (beam search), Best (small.en, beam search) ----
  assert.deepStrictEqual(Object.keys(whisper.HEARINGS), ['fast', 'better', 'best']);
  for (const h of Object.values(whisper.HEARINGS)) assert.ok(whisper.MODELS[h.model] && /^[0-9a-f]{64}$/.test(whisper.MODELS[h.model].sha256), `${h.title}: a pinned model`);
  // Settings from before Hearing existed (no key), or a value that is not a choice: Fast, the model and arguments as before.
  const loaded = { character: null, ...JSON.parse('{"wakeWord":true,"accurateSpeech":true}') };
  assert.strictEqual(whisper.hearing(loaded.hearing), 'fast');
  for (const v of [undefined, null, '', 'BEST', 'turbo', 'toString', '__proto__', 5, {}]) assert.strictEqual(whisper.hearing(v), 'fast', String(v));
  for (const v of ['fast', 'better', 'best']) assert.strictEqual(whisper.hearing(v), v);
  assert.strictEqual(whisper.DEFAULT_HEARING, 'fast');
  assert.deepStrictEqual(whisper.hearingOptions(undefined), { hearing: 'fast', modelId: whisper.DEFAULT_MODEL, beam: 1, timeoutMs: 30_000 });
  assert.deepStrictEqual(whisper.hearingOptions('better'), { hearing: 'better', modelId: 'base.en-q8_0', beam: 5, timeoutMs: 60_000 });
  assert.deepStrictEqual(whisper.hearingOptions('best'), { hearing: 'best', modelId: 'small.en-q5_1', beam: 5, timeoutMs: 60_000 });
  // The arguments per choice: only -bs and -bo change; Fast's are exactly the ones used before Hearing existed.
  const argsFor = (v) => { const o = whisper.hearingOptions(v); return whisper.args({ model: whisper.modelPath('M', o.modelId), bytes: 32000 * 3, threads: 4, promptText: 'Hey Maya.', beam: o.beam }); };
  const before = ['-m', whisper.modelPath('M', 'base.en-q8_0'), '-f', '-', '-otxt', '-of', '-', '-np', '-nt', '-l', 'en', '-t', '4', '-bs', '1', '-bo', '1', '-nf', '-sns', '-ac', '512', '--prompt', 'Hey Maya.'];
  assert.deepStrictEqual(argsFor('fast'), before);
  assert.deepStrictEqual(whisper.args({ model: whisper.modelPath('M', 'base.en-q8_0'), bytes: 32000 * 3, threads: 4, promptText: 'Hey Maya.' }), before, 'no beam given: one guess');
  assert.deepStrictEqual(argsFor('better'), before.map((x, i) => (i === 14 || i === 16 ? '5' : x)));
  assert.deepStrictEqual(argsFor('best'), [...before.slice(0, 1), whisper.modelPath('M', 'small.en-q5_1'), ...before.slice(2)].map((x, i) => (i === 14 || i === 16 ? '5' : x)));
  for (const [beam, want] of [[0, '1'], [-3, '1'], ['x', '1'], [2.7, '2'], [99, '8']]) assert.strictEqual(whisper.args({ model: 'm', bytes: 0, threads: 1, beam })[14], want, `beam ${beam}: whisper.cpp allows up to 8 decoders`);

  // ---- the arguments: audio on stdin, text on stdout, nothing on disk ----
  const a = whisper.args({ model: 'm.bin', bytes: 32000 * 3, threads: 4, promptText: 'Hey Maya.' });
  assert.deepStrictEqual(a.slice(0, 7), ['-m', 'm.bin', '-f', '-', '-otxt', '-of', '-']);
  assert.ok(a.includes('-np') && a.includes('-nt'));
  assert.ok(!a.some((x) => /^-o(?:vtt|srt|csv|j|jf|lrc|wts)$/.test(x)), 'no output files');
  assert.strictEqual(whisper.audioContext(32000 * 3), 512);
  assert.strictEqual(whisper.audioContext(32000 * 10), 768);
  assert.strictEqual(whisper.audioContext(32000 * 30), 1500);
  assert.strictEqual(whisper.cleanText(' [BLANK_AUDIO]\n Make the button blue. (music)\n'), 'Make the button blue.');
  assert.strictEqual(whisper.cleanText('Make me a react counter app. Make me a react counter app. Make me a'), 'Make me a react counter app. Make me a');
  assert.strictEqual(whisper.cleanText('Open it. Then close it. Open it.'), 'Open it. Then close it. Open it.', 'only a sentence right after itself');
  const w = whisper.wav(Buffer.alloc(320));
  assert.strictEqual(w.length, 364);
  assert.strictEqual(vad.readWav(w).length, 320, 'its own WAVs read back');
  assert.strictEqual(whisper.wordErrorRate('Make me a React counter app.', 'make me a react counter app'), 0);
  assert.strictEqual(whisper.wordErrorRate('make me a react counter app', 'but we are a tax counter at'), 5 / 6);
  assert.strictEqual(whisper.wordErrorRate('make the button blue', 'make the button'), 1 / 4);
  assert.ok(whisper.prompt(['Maya'], ['Notepad', 'x; rm -rf']).includes('Hey Maya.'));
  assert.ok(!whisper.prompt(['Maya'], ['x; rm -rf']).includes('rm'), 'only plain app names in the prompt');

  // ---- the prompt: hints, then the conversation, then the name, the last two always within what whisper keeps ----
  {
    const bytes = (s) => Buffer.byteLength(s, 'utf8');
    const p = whisper.prompt(['Maya'], ['Spotify', 'Microsoft Edge'], ['Make the button blue.', 'Which blue, light or dark?']);
    assert.strictEqual(p, 'Open VS Code, Chrome, Notepad. Scroll down. Next tab. Pause the music. Next song. Set a timer for 5 minutes. React, Vite, npm. Spotify, Microsoft Edge. Make the button blue. Which blue, light or dark? Hey Maya.');
    assert.strictEqual(whisper.prompt([], []), 'Open VS Code, Chrome, Notepad. Scroll down. Next tab. Pause the music. Next song. Set a timer for 5 minutes. React, Vite, npm.', 'nothing else known: the hints alone');
    assert.ok(whisper.prompt(['Maya', 'Pilot', 'Scout', 'Fourth']).endsWith('Hey Maya. Hey Pilot. Hey Scout.'), 'three names at most');
    assert.ok(!whisper.prompt(['May"a; x'], []).includes('Hey'), 'only plain names');
    assert.ok(whisper.prompt(['Maya'], [], ['open\nnotepad\u0007 now']).includes('open notepad now. Hey Maya.'), 'one line of plain text, closed as a sentence');
    // Long everything: short as a whole, and the name and the newest words always in the last 223 bytes.
    const many = Array.from({ length: 40 }, (_, i) => `Application ${i}`);
    const long = `${'very '.repeat(80)}long reply ending with which file?`;
    const q = whisper.prompt(['Maya', 'Pilot'], many, ['first request said a while ago', long]);
    assert.ok(bytes(q) <= whisper.PROMPT_MAX_BYTES, `at most ${whisper.PROMPT_MAX_BYTES} bytes (${bytes(q)})`);
    const kept = Buffer.from(q, 'utf8').subarray(-whisper.PROMPT_KEPT_BYTES).toString('utf8');
    assert.ok(kept.endsWith('long reply ending with which file? Hey Maya. Hey Pilot.'), kept);
    assert.ok(!q.includes('first request'), 'the conversation is cut from its oldest words');
    assert.strictEqual((q.match(/Application \d+/g) || []).length <= 12, true, 'twelve app names at most');
    assert.ok(q.includes('Application 0, Application 1'), 'apps in the order given');
    const tail = q.slice(q.indexOf('very'));
    assert.ok(bytes(tail) <= whisper.PROMPT_KEPT_BYTES && bytes(tail) >= 150, `the conversation and names fill the kept part (${bytes(tail)} bytes)`);
    // Not ASCII: counted in bytes, never cut inside a character.
    const u = whisper.prompt(['Zoë'], [], ['Öffne die Datei für mich, bitte. '.repeat(10)]);
    const afterHints = u.slice(u.indexOf('React, Vite, npm. ') + 'React, Vite, npm. '.length);
    assert.ok(bytes(afterHints) <= whisper.PROMPT_KEPT_BYTES && bytes(afterHints) > 140 && !u.includes('\ufffd'), afterHints);
    assert.ok(u.endsWith('Hey Zoë.'));
    // What was said lately: twice in a row kept once, the last four, the last two of the last three minutes for the prompt.
    let said = [];
    said = whisper.remember(said, 'Make the button blue.', 1000);
    said = whisper.remember(said, 'Make the button blue.', 2000);
    assert.deepStrictEqual(said, [{ text: 'Make the button blue.', at: 2000 }]);
    for (let i = 0; i < 5; i++) said = whisper.remember(said, `line ${i}`, 3000 + i);
    assert.deepStrictEqual(said.map((s) => s.text), ['line 1', 'line 2', 'line 3', 'line 4']);
    assert.strictEqual(whisper.remember(said, '  \n ', 9000), said, 'nothing said: nothing kept');
    assert.deepStrictEqual(whisper.conversation(said, 3004 + 1000), ['line 3', 'line 4']);
    assert.deepStrictEqual(whisper.conversation(said, 3004 + whisper.CONVERSATION_MS + 1), [], 'a conversation minutes ago is no hint');
    assert.deepStrictEqual(whisper.conversation([{ text: 'from the future', at: 5000 }], 1000), []);
    assert.deepStrictEqual(whisper.conversation(undefined, 1), []);
  }

  // transcribe: the WAV goes to stdin, the text comes back cleaned
  const { EventEmitter } = require('events');
  const { PassThrough } = require('stream');
  let fed = null;
  const fakeSpawn = (bin, args) => {
    const c = new EventEmitter();
    c.stdout = new PassThrough(); c.stderr = new PassThrough();
    c.stdin = new PassThrough(); const parts = [];
    c.stdin.on('data', (d) => parts.push(d));
    c.stdin.on('end', () => { fed = { bin, args, wav: Buffer.concat(parts) }; c.stdout.end(' Make the button blue.\n[BLANK_AUDIO]\n'); setTimeout(() => c.emit('exit', 0), 0); });
    c.kill = () => {};
    return c;
  };
  const t = await whisper.transcribe(sound(1000, true), { bin: 'whisper-cli', model: 'm.bin', spawnImpl: fakeSpawn });
  assert.strictEqual(t.text, 'Make the button blue.');
  assert.strictEqual(fed.wav.toString('latin1', 0, 4), 'RIFF');
  assert.strictEqual(fed.wav.length, 44 + 32000);

  // ---- the end of speech ----
  const ep = new vad.Endpointer({ pauseMs: 300, endMs: 1500 });
  const evs = [];
  for (const c of chunks(Buffer.concat([sound(500, false), sound(800, true), sound(400, false), sound(600, true), sound(1700, false)]))) evs.push(...ep.push(c));
  assert.deepStrictEqual(evs.map((e) => e.type), ['start', 'pause', 'resume', 'pause', 'end']);
  assert.ok(Math.abs(evs[1].atMs - 1600) <= 40, `the pause 300 ms after the speech (${evs[1].atMs})`);
  assert.ok(Math.abs(ep.speechEndMs - 2300) <= 40, `where the speech ended (${ep.speechEndMs})`);
  const kept = ep.audio().length / 32;
  assert.ok(kept > 1800 && kept <= 2400, `the speech with a little before and after (${kept} ms)`);
  ep.clear();
  const quiet = new vad.Endpointer();
  assert.deepStrictEqual(chunks(sound(3000, false)).flatMap((c) => quiet.push(c)), [], 'silence starts nothing');

  // ---- what came after the wake word ----
  assert.strictEqual(voiceWin.stripWake('A Fox. Make me a React counter app.', ['Fox']), 'Make me a React counter app.');
  assert.strictEqual(voiceWin.stripWake('Hey Fox, now test it in Chrome.', ['Fox']), 'now test it in Chrome.');
  assert.strictEqual(voiceWin.stripWake('Fox. Make the button blue.', ['Fox']), 'Make the button blue.');
  // Her name said again at once: every repeat at the start taken off; her name later on stays.
  assert.strictEqual(voiceWin.stripWake('Maya. Maya, open Notes.', ['Maya']), 'open Notes.');
  assert.strictEqual(voiceWin.stripWake('Maya, hey Maya, open Notes.', ['Maya']), 'open Notes.');
  assert.strictEqual(voiceWin.stripWake('Maya Maya', ['Maya']), '');
  // CI's sentence, and what whisper hears after a wake cut at the first name when the name was said twice.
  for (const said of ['Hey Maya open Notepad and type hello', 'Hey Maya, open Notepad and type hello', 'Maya open Notepad and type hello', 'Maya, open Notepad and type hello', 'Maya Maya open Notepad and type hello', 'Maya, Maya, open Notepad and type hello', 'Hey, Maya. Maya, open Notepad and type hello', 'A Maya. Open Notepad and type hello']) {
    assert.match(voiceWin.stripWake(said, ['Maya']), /^open Notepad and type hello$/i, `${said}: the request after the last name`);
  }
  assert.strictEqual(voiceWin.stripWake('Maya, tell Maya hello.', ['Maya']), 'tell Maya hello.');
  assert.strictEqual(voiceWin.stripWake('I told Maya about it.', ['Maya']), 'I told Maya about it.');
  assert.strictEqual(voiceWin.stripWake('Open Firefox.', ['Fox']), 'Open Firefox.');
  assert.strictEqual(voiceWin.stripWake('open Fox app', ['Fox']), 'open Fox app', 'the name later on stays');
  assert.strictEqual(voiceWin.stripWake('Fried Liver, open Notepad.', ['FriedLiver']), 'open Notepad.');
  assert.strictEqual(voiceWin.stripWake('Pay Fox. Make the button blue.', ['Fox']), 'Make the button blue.');
  assert.strictEqual(voiceWin.stripWake('A-Fox. Next tab.', ['Fox']), 'Next tab.');
  assert.strictEqual(voiceWin.stripWake('Run npm install.', ['Fox']), 'Run npm install.', 'a short first word alone is kept');

  // ---- the helper's new lines ----
  assert.deepStrictEqual(voice.parseHelperLine('{"pcm":"AAEC"}'), { kind: 'pcm', pcm: Buffer.from([0, 1, 2]) });
  assert.strictEqual(voice.parseHelperLine('{"pcm":"not base64!"}'), null);
  assert.deepStrictEqual(voice.parseHelperLine('{"capturing":true,"front":"chrome"}'), { kind: 'capturing', on: true, front: 'chrome' });
  assert.deepStrictEqual(voice.parseHelperLine('{"capturing":false,"front":"a\\"b;c"}'), { kind: 'capturing', on: false, front: '' });
  assert.deepStrictEqual(voice.parseHelperLine('{"wake":true,"heard":"hey Fox","confidence":0.9,"endMs":900,"micMs":850,"front":"Code"}'), { kind: 'wake', heard: 'hey Fox', confidence: 0.9, endMs: 900, micMs: 850, front: 'Code' });
  assert.ok(voice.wire.final('u1', 1, 'scroll down', null, 'chrome').includes('"front":"chrome"'));
  assert.ok(!voice.wire.final('u1', 1, 'scroll down', null, 'bad"name').includes('front'));

  // ---- the listener: an early final at the pause, dropped when speech goes on, the wake word's breath kept ----
  const listen = async ({ said, texts, hold = false, wakeFirst = false }) => {
    const sent = [];
    const events = [];
    let feed = null;
    let calls = 0;
    const l = new voiceWin.WhisperListener((e) => events.push(e), {
      bin: 'w', model: 'm', names: () => ['Fox'],
      helper: (onEvent) => { feed = onEvent; return { send: (w) => sent.push(w), wakeOn: () => sent.push('wake-on'), wakeOff: () => sent.push('wake-off'), dispose() {} }; },
      transcribeImpl: async (pcm) => ({ text: texts[Math.min(calls++, texts.length - 1)], ms: 5, bytes: pcm.length }),
    });
    const tick = () => new Promise((r) => setTimeout(r, 0));
    if (wakeFirst) {
      l.wakeOn();
      feed({ kind: 'capturing', on: true, front: 'explorer' });
      for (const c of chunks(said[0])) feed({ kind: 'pcm', pcm: Buffer.from(c) });
      feed({ kind: 'wake', heard: 'hey Fox', confidence: 0.9, endMs: 0, micMs: said[0].length / 32, front: 'chrome' });
      l.start(false);
      for (const part of said.slice(1)) for (const c of chunks(part)) { feed({ kind: 'pcm', pcm: Buffer.from(c) }); await tick(); }
    } else {
      l.start(hold);
      feed({ kind: 'capturing', on: true, front: 'chrome' });
      for (const part of said) for (const c of chunks(part)) { feed({ kind: 'pcm', pcm: Buffer.from(c) }); await tick(); }
    }
    for (let i = 0; i < 5; i++) await tick();
    /** More of the same microphone, as it comes. */
    const more = async (...parts) => { for (const part of parts) for (const c of chunks(part)) { feed({ kind: 'pcm', pcm: Buffer.from(c) }); await tick(); } for (let i = 0; i < 5; i++) await tick(); };
    return { l, sent, events, more, calls: () => calls };
  };
  {
    const r = await listen({ said: [sound(300, false), sound(900, true), sound(600, false)], texts: ['Scroll down.'] });
    const fin = r.events.filter((e) => e.kind === 'final');
    assert.strictEqual(fin.length, 1, 'one final');
    assert.deepStrictEqual({ text: fin[0].text, front: fin[0].front }, { text: 'Scroll down.', front: 'chrome' }, 'the early final, with the app in front');
    assert.ok(r.sent.includes('capture-off'), 'the microphone is let go');
    assert.ok(!r.events.some((e) => e.kind === 'error'));
  }
  {
    // A thought not finished at the pause: no final until the long quiet.
    const r = await listen({ said: [sound(900, true), sound(400, false)], texts: ['make me a'] });
    assert.ok(r.events.some((e) => e.kind === 'partial' && e.text === 'make me a'));
    assert.ok(!r.events.some((e) => e.kind === 'final'), 'no final mid-thought');
    r.l.stop();
    await new Promise((res) => setTimeout(res, 0));
    assert.strictEqual(r.events.filter((e) => e.kind === 'final').length, 1, 'stop sends it, without transcribing again');
    assert.strictEqual(r.calls(), 1);
  }
  {
    // Speech going on after a pause drops that transcript; the next pause has the whole.
    const r = await listen({ said: [sound(600, true), sound(350, false), sound(600, true), sound(500, false)], texts: ['Make me.', 'Make me a React counter app.'] });
    const fin = r.events.filter((e) => e.kind === 'final');
    assert.strictEqual(fin.length, 1);
    assert.ok(r.calls() >= 1);
  }
  {
    // Words that stop mid-thought ("Hi, please open."): no early final though whisper closed the sentence, and the end
    // waits for 3 s of quiet, not 1.5 s.
    const r = await listen({ said: [sound(900, true), sound(2000, false)], texts: ['Hi, please open.'] });
    assert.ok(r.events.some((e) => e.kind === 'partial' && e.text === 'Hi, please open.'), 'the words show');
    assert.ok(!r.events.some((e) => e.kind === 'final'), 'no final 2 s into the pause');
    assert.strictEqual(r.l.speaking, true);
    await r.more(sound(1200, false));
    const fin = r.events.filter((e) => e.kind === 'final');
    assert.strictEqual(fin.length, 1, 'the final after 3 s of quiet');
    assert.strictEqual(fin[0].text, 'Hi, please open.');
    assert.strictEqual(r.l.speaking, false, 'done listening');
  }
  {
    // The person goes on after the pause: one final with the whole, at the next pause (a finished sentence).
    const r = await listen({ said: [sound(900, true), sound(2000, false), sound(900, true), sound(600, false)], texts: ['Hi, please open.', 'Hi, please open YouTube, the Sidemen channel.'] });
    const fin = r.events.filter((e) => e.kind === 'final');
    assert.deepStrictEqual(fin.map((e) => e.text), ['Hi, please open YouTube, the Sidemen channel.']);
  }
  {
    // Finished but with no full stop ("open notepad"): no early final, the end at 1.5 s of quiet as before.
    const r = await listen({ said: [sound(900, true), sound(1700, false)], texts: ['open notepad'] });
    assert.deepStrictEqual(r.events.filter((e) => e.kind === 'final').map((e) => e.text), ['open notepad']);
  }
  {
    // whisper slower than the 1.5 s of quiet: the end waits for its words, then goes by them.
    for (const [text, extraMs, finals] of [['Hi, please open.', 0, 0], ['Hi, please open.', 1400, 1], ['open notepad', 0, 1]]) {
      let release;
      const events = [];
      let feed;
      const l = new voiceWin.WhisperListener((e) => events.push(e), {
        bin: 'w', model: 'm', names: () => [],
        helper: (f) => { feed = f; return { send() {}, wakeOn() {}, wakeOff() {}, dispose() {} }; },
        transcribeImpl: () => new Promise((res) => { release = () => res({ text, ms: 5 }); }),
      });
      const tick = () => new Promise((r) => setTimeout(r, 0));
      const play = async (buf) => { for (const c of chunks(buf)) { feed({ kind: 'pcm', pcm: Buffer.from(c) }); await tick(); } for (let i = 0; i < 5; i++) await tick(); };
      l.start(false);
      feed({ kind: 'capturing', on: true, front: '' });
      await play(Buffer.concat([sound(900, true), sound(1700, false)]));
      assert.ok(!events.some((e) => e.kind === 'final'), 'nothing before the words come');
      release();
      for (let i = 0; i < 5; i++) await tick();
      if (extraMs) await play(sound(extraMs, false));
      assert.strictEqual(events.filter((e) => e.kind === 'final').length, finals, `${text} +${extraMs} ms`);
    }
  }
  {
    // The endpointer's end at a new length: later, and again when it already came at the old one.
    const ep = new vad.Endpointer({ pauseMs: 300, endMs: 1500 });
    const types = (buf) => chunks(buf).flatMap((c) => ep.push(c)).map((e) => e.type);
    assert.deepStrictEqual(types(Buffer.concat([sound(600, true), sound(1000, false)])), ['start', 'pause']);
    ep.setEnd(3000);
    assert.deepStrictEqual(types(sound(1000, false)), [], 'not at 1.5 s');
    assert.deepStrictEqual(types(sound(1100, false)), ['end'], 'at 3 s');
    const again = new vad.Endpointer({ pauseMs: 300, endMs: 1500 });
    assert.deepStrictEqual(chunks(Buffer.concat([sound(600, true), sound(1600, false)])).flatMap((c) => again.push(c)).map((e) => e.type), ['start', 'pause', 'end']);
    again.setEnd(3000);
    assert.deepStrictEqual(chunks(sound(1500, false)).flatMap((c) => again.push(c)).map((e) => e.type), ['end'], 'the end comes again at the new length');
  }
  {
    // Hold to talk: no final until let go.
    const r = await listen({ said: [sound(900, true), sound(600, false)], texts: ['Open Notepad.'], hold: true });
    assert.ok(r.sent.includes('watch-space'));
    assert.ok(!r.events.some((e) => e.kind === 'final'), 'held: no early final');
    await r.l.stop();
    assert.strictEqual(r.events.filter((e) => e.kind === 'final')[0].text, 'Open Notepad.');
  }
  {
    // "Hey Fox, make the button blue" in one breath: the samples after the wake word are the request.
    const r = await listen({ said: [Buffer.concat([sound(200, false), sound(700, true)]), sound(900, true), sound(600, false)], texts: ['Make the button blue.'], wakeFirst: true });
    const fin = r.events.filter((e) => e.kind === 'final');
    assert.strictEqual(fin.length, 1);
    assert.strictEqual(fin[0].front, 'chrome', 'the app in front when the wake word was heard');
    assert.ok(r.sent.indexOf('wake-off') > r.sent.indexOf('wake-on'));
  }
  {
    // whisper failing says so (the app then goes back to Windows' recognizer).
    const events = [];
    let failed = 0;
    let feed;
    const l = new voiceWin.WhisperListener((e) => events.push(e), { bin: 'w', model: 'm', onFailure: () => failed++, helper: (f) => { feed = f; return { send() {}, wakeOn() {}, wakeOff() {}, dispose() {} }; }, transcribeImpl: async () => { throw new Error('no such file'); } });
    l.start(false);
    for (const c of chunks(Buffer.concat([sound(900, true), sound(600, false)]))) feed({ kind: 'pcm', pcm: Buffer.from(c) });
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(failed, 1);
    assert.ok(events.some((e) => e.kind === 'error' && e.code === 'recognition'));
  }

  {
    // The listener asks for the prompt's words and the Hearing choice each time it transcribes.
    const opts = [];
    let feed;
    let beam = 1;
    const l = new voiceWin.WhisperListener(() => {}, {
      bin: 'w', model: 'm', names: () => ['Maya'], apps: () => ['Spotify'], recent: () => ['Which file?'], hearing: () => whisper.hearingOptions(beam === 1 ? 'fast' : 'better'),
      helper: (f) => { feed = f; return { send() {}, wakeOn() {}, wakeOff() {}, dispose() {} }; },
      transcribeImpl: async (pcm, o) => { opts.push(o); return { text: 'The first one.', ms: 5 }; },
    });
    const say = async () => { l.start(false); for (const c of chunks(Buffer.concat([sound(900, true), sound(600, false)]))) feed({ kind: 'pcm', pcm: Buffer.from(c) }); for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
    await say();
    beam = 5;
    await say();
    assert.strictEqual(opts.length, 2);
    assert.ok(opts[0].promptText.endsWith('Spotify. Which file? Hey Maya.'), opts[0].promptText);
    assert.deepStrictEqual([opts[0].beam, opts[0].timeoutMs, opts[1].beam, opts[1].timeoutMs], [1, 30_000, 5, 60_000], 'the choice as it is now');
  }

  // replay: CI's way of hearing a file as the app would
  const rep = await voiceWin.replay(Buffer.concat([sound(400, false), sound(1200, true), sound(800, false)]), { names: ['Fox'], transcribeImpl: async () => ({ text: 'Fox. Make the button blue.', ms: 120 }) });
  assert.deepStrictEqual({ ...rep, latencyMs: Math.round(rep.latencyMs / 20) * 20 }, { text: 'Make the button blue.', whisperMs: 120, latencyMs: 420, early: true, dropped: 0 });
  {
    const seen = [];
    await voiceWin.replay(Buffer.concat([sound(1200, true), sound(800, false)]), { names: ['Maya'], apps: ['Spotify'], beam: 5, timeoutMs: 60_000, transcribeImpl: async (pcm, o) => { seen.push(o); return { text: 'Open Spotify.', ms: 1 }; } });
    assert.deepStrictEqual([seen[0].beam, seen[0].timeoutMs], [5, 60_000], 'replay runs a Hearing choice as the app does');
    assert.ok(seen[0].promptText.endsWith('Spotify. Hey Maya.'));
  }
  // The installed apps people name often first, for the prompt; apps not installed are left out.
  const vocab = require('../src/vocab.js');
  assert.deepStrictEqual(vocab.hintApps(['Zebra Tool.lnk', 'Spotify.lnk', 'Uninstall Foo.lnk', 'notepad.lnk', 'Obsidian.lnk']), ['notepad', 'Spotify', 'Zebra Tool', 'Obsidian']);
  assert.deepStrictEqual(vocab.hintApps([]), []);

  // The voice check (test/voice-check.js, run by hand on a real voice): only its pure parts here; requiring it records nothing.
  const check = require('./voice-check.js');
  assert.deepStrictEqual(check.parseArgs([]), { n: 8, name: 'Maya', options: ['fast', 'better', 'best'], sentences: null, models: null, bin: null });
  assert.deepStrictEqual(check.parseArgs(['--n', '3', '--options', 'Fast, best,turbo', '--name', 'Pilot']).options, ['fast', 'best']);
  assert.strictEqual(check.parseArgs(['--n', '500']).n, 50);
  assert.throws(() => check.parseArgs(['--options', 'turbo']), /--options/);
  assert.throws(() => check.parseArgs(['--upload']), /unknown option/);
  assert.ok(check.SENTENCES.length >= 8 && check.SENTENCES.every((s) => !/\d|'/.test(s)), 'no numbers or contractions to be written another way');
  const sum = check.summarize([{ wer: 0, latencyMs: 800, whisperMs: 500 }, { wer: 0.5, latencyMs: 1000, whisperMs: 700 }, { wer: 0, latencyMs: 900, whisperMs: 600 }]);
  assert.deepStrictEqual(sum, { wer: 0.5 / 3, exact: 2, of: 3, latencyMedian: 900, latencyP90: 1000, whisperMedian: 600 });
  const shown = check.table([{ option: 'best', rows: [{ wer: 0.25, latencyMs: 2000, whisperMs: 1700 }] }]);
  assert.ok(shown.includes('| Best | small.en-q5_1, 5 | 25.0% | 0/1 | 2000 ms / 2000 ms | 1700 ms |'), shown);
  console.log('whisper: ok');
})();
