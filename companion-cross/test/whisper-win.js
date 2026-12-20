// Accurate speech on a real Windows desktop: whisper.cpp as the app runs it (src/whisper.js, src/vad.js, voice-win.js).
//   1. The model is downloaded as on first use (pinned URL, progress, SHA-256 checked) into a fresh user-data folder.
//   2. Sentences Windows speaks into files are heard through the app's endpointing and whisper: 3 in 4 of the words, the
//      app's name spelled right, and the words within 1.5 s of the end of the speech (the target; median of the runs).
//   3. "Hey Maya, …": the wake word's own recognizer (System.Speech, as before) finds where it ends; whisper hears the rest.
//   4. Live, through the helper the app keeps running: the microphone's samples come (or it says why not: a runner has no
//      microphone until the virtual cable is installed); with the cable, the sentence is played and the request comes
//      back from the wake word on. No audio file is written anywhere by any of it.
//   node test/whisper-win.js [folder for the pictures]
const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const voice = require('../src/voice.js');
const voiceWin = require('../src/voice-win.js');
const whisper = require('../src/whisper.js');
const vad = require('../src/vad.js');
const speakWin = require('./speak-win.js');

if (process.platform !== 'win32') { console.log('whisper-win: skipped, Windows only'); process.exit(0); }

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'whisper-check-'));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'whisper-userdata-'));
const started = Date.now();
const SENTENCES = [{ said: 'open TextEdit and type hello', app: 'TextEdit' }, { said: 'open Notepad and type hello', app: 'Notepad' }, { said: 'make me a React counter app', app: null }, { said: 'scroll down', app: null }];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (script, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...process.env, ...env }, encoding: 'utf8' });
/** Windows' voice says it into the file; "Maya" from her name's sounds (speak-win.js: its spelling is misheard). */
const speak = (wave, said) => { const how = ps(speakWin.SPEAK_PS, speakWin.speakEnv(said, wave)).trim(); if (how) console.log(`${how}: "${said}"`); };
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)];

(async () => {
  const bin = whisper.findBinary();
  assert.ok(bin, 'whisper-cli is built (scripts/build-whisper.sh) and found where the app looks');
  console.log(`whisper-win: whisper-cli at ${bin}; ${os.cpus().length} CPUs (${os.cpus()[0]?.model})`);
  voiceWin.prepare(path.join(work, 'helper'));

  // ---- 1. the model, as on first use ----
  const dir = path.join(userData, 'whisper');
  const progress = [];
  const t0 = Date.now();
  const model = await whisper.download(dir, { onProgress: (p) => progress.push(p.got) });
  console.log(`whisper-win: model downloaded in ${Date.now() - t0} ms, ${progress.length} progress reports`);
  assert.strictEqual(model, whisper.modelPath(dir));
  assert.ok(progress.length > 10 && progress[progress.length - 1] === whisper.MODELS[whisper.DEFAULT_MODEL].bytes, 'progress to the end');
  assert.ok(await whisper.modelReady(dir), 'the model matches its pinned SHA-256');
  assert.deepStrictEqual(fs.readdirSync(dir), [path.basename(model)], 'only the model: no partial file left');

  // ---- 2. sentences, heard through the endpointing and whisper ----
  const latencies = [];
  for (const [i, { said, app }] of SENTENCES.entries()) {
    const wave = path.join(work, `said-${i}.wav`);
    speak(wave, said);
    const pcm = vad.readWav(fs.readFileSync(wave));
    assert.ok(pcm && pcm.length > 16000, 'Windows spoke it into a file');
    const r = await voiceWin.replay(pcm, { bin, model, names: ['Maya'] });
    const fixed = voiceWin.corrected({ kind: 'final', text: r.text });
    console.log(`whisper-win: said "${said}", whisper heard "${r.text}"${fixed.heard ? ` → "${fixed.text}"` : ''}; ${r.latencyMs} ms after the speech (whisper ${r.whisperMs} ms${r.early ? ', early final' : ''})`);
    assert.ok(voice.heard(fixed.text, said), `heard what was said (got "${fixed.text}")`);
    if (app) assert.ok(fixed.text.split(/\s+/).some((w) => w.replace(/[^\p{L}\p{N}]/gu, '') === app), `the app's name came back as ${app} (got "${fixed.text}")`);
    latencies.push(r.latencyMs);
  }
  // Once more each, warm, as in the app after its first request.
  for (let i = 0; i < SENTENCES.length; i++) latencies.push((await voiceWin.replay(vad.readWav(fs.readFileSync(path.join(work, `said-${i}.wav`))), { bin, model, names: ['Maya'] })).latencyMs);
  console.log(`whisper-win: end of speech to words, median ${median(latencies)} ms, all ${JSON.stringify(latencies)}`);
  assert.ok(median(latencies) < 1500, `the words within 1.5 s of the end of the speech (median ${median(latencies)} ms)`);

  // ---- 3. "Hey Maya, …": the wake word by System.Speech, the request by whisper ----
  const wakeWave = path.join(work, 'wake.wav');
  speak(wakeWave, 'Hey Maya, open Notepad and type hello');
  const woke = await voiceWin.wakeFile(wakeWave, 'Maya');
  if (woke.code === 'unavailable') console.log(`::warning title=Wake word check skipped::no speech recognizer on this runner: ${woke.error}`);
  else {
    assert.ok(woke.wake, `the wake grammar heard "Hey Maya" (${woke.error || 'not heard'})`);
    const pcm = vad.readWav(fs.readFileSync(wakeWave)).subarray(woke.endMs * 32);
    const r = await voiceWin.replay(pcm, { bin, model, names: ['Maya'] });
    console.log(`whisper-win: after the wake word whisper heard "${r.text}" (${r.latencyMs} ms)`);
    assert.ok(voice.heard(r.text, 'open Notepad and type hello'), `the request after the wake word (got "${r.text}")`);
  }

  // ---- 4. live, through the helper the app runs ----
  const events = [];
  const listener = new voiceWin.WhisperListener((e) => events.push(e), { bin, model, names: () => ['Maya'] });
  listener.wakeOn();
  for (let i = 0; i < 120 && !events.some((e) => e.kind === 'error') && !listener.capturing; i++) await sleep(250);
  const micError = events.find((e) => e.kind === 'error');
  console.log(`whisper-win: the helper ${listener.capturing ? 'takes the microphone\'s samples' : `says ${JSON.stringify(micError)}`}`);
  assert.ok(listener.capturing || (micError && micError.code === 'audio'), 'samples from the microphone, or a clear microphone error');
  if (listener.capturing) {
    const before = listener.capturedBytes;
    await sleep(1500);
    assert.ok(listener.capturedBytes - before >= 32 * 1000, `samples keep coming (${listener.capturedBytes - before} bytes in 1.5 s)`);
    // With the virtual cable (its playback side is the default output), what is played is what the microphone hears.
    ps('$p = New-Object System.Media.SoundPlayer $env:VOICE_WAV; $p.PlaySync()', { VOICE_WAV: wakeWave });
    const playedAt = Date.now();
    for (let i = 0; i < 40 && !events.some((e) => e.kind === 'wake'); i++) await sleep(250);
    const wakeEvent = events.find((e) => e.kind === 'wake');
    if (!wakeEvent) console.log('::warning title=Live whisper check skipped::the wake word was not heard through the runner\'s sound device (no virtual cable, or it carries only silence)');
    else {
      listener.start(false);
      for (let i = 0; i < 40 && !events.some((e) => e.kind === 'final' || e.kind === 'error'); i++) await sleep(250);
      const fin = events.find((e) => e.kind === 'final');
      console.log(`whisper-win: live: wake ${JSON.stringify(wakeEvent)}, then ${JSON.stringify(fin || events.find((e) => e.kind === 'error'))}, ${Date.now() - playedAt} ms after the playback ended`);
      assert.ok(fin, 'a final after the wake word');
      assert.ok(voice.heard(fin.text, 'open Notepad and type hello'), `live, the request from the wake word on (got "${fin.text}")`);
    }
  }
  listener.dispose();
  await sleep(1500);

  // ---- no audio written anywhere: the temp folder and the user data hold no new sound files but the test's own ----
  const fresh = [];
  const look = (d, depth) => {
    let list;
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (p === work) continue;
      if (e.isDirectory() && depth < 3) look(p, depth + 1);
      else if (e.isFile() && /\.(wav|pcm|raw|mp3|ogg|flac|webm)$/i.test(e.name)) { try { if (fs.statSync(p).mtimeMs >= started) fresh.push(p); } catch { /* gone */ } }
    }
  };
  look(os.tmpdir(), 0);
  look(userData, 0);
  assert.deepStrictEqual(fresh, [], 'no audio file was written');
  fs.rmSync(userData, { recursive: true, force: true });
  console.log('whisper-win: all checks pass');
})().catch((err) => { console.error(err); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 2000));
