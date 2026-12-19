// Maya's voice, for real: the model shipped with the app (vendor/maya, from scripts/fetch-maya.js) is run in its own
// process inside Electron, as the app runs it, and what she says is heard back by the app's accurate speech
// (whisper.cpp): at most a quarter of the words may be heard wrong. How long the first piece took, and how fast the
// sound is made against how long it plays, are printed, and checked against generous limits for a CI runner.
//   node test/maya-live.js
const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const maya = require('../src/maya.js');
const whisper = require('../src/whisper.js');
const g2p = require('../src/maya-g2p.js');

const DIR = process.env.COMPANION_MAYA_DIR || path.join(__dirname, '..', 'vendor', 'maya');
const SAID = 'Done. Notepad is open with three tips for your first day, and eighteen percent of two thousand four hundred fifty is four hundred forty-one.';

if (!maya.present(DIR)) {
  if (process.env.CI) { console.error(`::error::Maya's model is not in ${DIR}: run node scripts/fetch-maya.js first`); process.exit(1); }
  console.log(`maya-live: skipped, no model in ${DIR} (node scripts/fetch-maya.js)`);
  process.exit(0);
}

/** 24 kHz float samples to 16 kHz 16-bit PCM, for whisper. */
function to16k(samples) {
  const n = Math.floor(samples.length * 16000 / 24000);
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const x = i * 1.5, a = Math.floor(x), f = x - a;
    const v = (samples[a] || 0) * (1 - f) + (samples[a + 1] || 0) * f;
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2);
  }
  return pcm;
}

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-live-'));
  const out = path.join(work, 'result.json');
  const electron = require('electron');
  execFileSync(electron, [path.join(__dirname, 'maya-electron.js'), `--out=${out}`, `--maya-dir=${DIR}`, `--text=${SAID}`], { stdio: 'inherit', timeout: 240_000 });
  const r = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.strictEqual(r.error, null, `Maya said nothing: ${r.error}`);
  assert.ok(r.pieces.length >= 2 && r.pieces.at(-1).last, 'the reply came in pieces, the last one marked');
  const samples = r.pieces.flatMap((p) => p.samples);
  const playMs = samples.length / maya.RATE * 1000;
  const madeMs = r.pieces.at(-1).atMs;
  console.log(`maya-live: loaded in ${r.loadMs} ms; first piece after ${r.pieces[0].atMs} ms; ${r.pieces.length} pieces, ${Math.round(playMs)} ms of speech made in ${madeMs} ms (${(madeMs / playMs).toFixed(2)}x)`);
  assert.ok(playMs > 4000, 'the whole reply was said');
  assert.ok(r.pieces[0].atMs < 8000, 'the first piece is ready to play within 8 s of the answer');
  assert.ok(madeMs / playMs < 2, 'made at least half as fast as it plays');
  // Heard back by the app's own accurate speech.
  const bin = whisper.findBinary();
  if (!bin) {
    if (process.env.CI) { console.error('::error::whisper-cli is not built: run scripts/build-whisper.sh first'); process.exit(1); }
    console.log('maya-live: hearing it back skipped, no whisper-cli here');
    return;
  }
  const model = await whisper.download(path.join(work, 'whisper'));
  const heard = await whisper.transcribe(to16k(samples), { bin, model, timeoutMs: 120_000 });
  // whisper writes numbers as digits ("18%"): both sides are compared as words.
  const wer = whisper.wordErrorRate(g2p.normalize(SAID), g2p.normalize(heard.text));
  console.log(`maya-live: whisper heard "${heard.text}" (${(wer * 100).toFixed(0)}% of words wrong)`);
  assert.ok(wer <= 0.25, 'whisper understands what Maya said');
  fs.rmSync(work, { recursive: true, force: true });
  console.log('maya-live: ok');
})().catch((e) => { console.error(e); process.exit(1); });
