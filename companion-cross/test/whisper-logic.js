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
  fs.rmSync(dir, { recursive: true, force: true });
  delete whisper.MODELS['ci-test'];

  // ---- the arguments: audio on stdin, text on stdout, nothing on disk ----
  const a = whisper.args({ model: 'm.bin', bytes: 32000 * 3, threads: 4, promptText: 'Hey Fox.' });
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
  assert.ok(whisper.prompt(['Fox'], ['Notepad', 'x; rm -rf']).includes('Hey Fox.'));
  assert.ok(!whisper.prompt(['Fox'], ['x; rm -rf']).includes('rm'), 'only plain app names in the prompt');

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
    return { l, sent, events, calls: () => calls };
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

  // replay: CI's way of hearing a file as the app would
  const rep = await voiceWin.replay(Buffer.concat([sound(400, false), sound(1200, true), sound(800, false)]), { names: ['Fox'], transcribeImpl: async () => ({ text: 'Fox. Make the button blue.', ms: 120 }) });
  assert.deepStrictEqual({ ...rep, latencyMs: Math.round(rep.latencyMs / 20) * 20 }, { text: 'Make the button blue.', whisperMs: 120, latencyMs: 420, early: true, dropped: 0 });
  console.log('whisper: ok');
})();
