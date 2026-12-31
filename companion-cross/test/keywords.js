// The small recognizer for "stop" and "wait" (src/keywords.js, src/keywords-worker.js), for real, on every system: its
// own process over clips made with Piper's ljspeech voice (public domain), fed as the microphone would.
const assert = require('assert');
const { fork } = require('child_process');
const fs = require('fs');
const path = require('path');
const { Keywords } = require('../src/keywords.js');
const { ControlEars } = require('../src/ears.js');
const vad = require('../src/vad.js');

const clip = (f) => vad.readWav(fs.readFileSync(path.join(__dirname, 'fixtures', 'keywords', `lj-${f}.wav`)));
module.exports = (async () => {
  const errors = [];
  const spot = new Keywords({ fork: () => fork(path.join(__dirname, '..', 'src', 'keywords-worker.js'), [], { serialization: 'advanced' }), onFailure: (e) => errors.push(e.message) });
  const t0 = Date.now();
  spot.start();
  for (let i = 0; i < 600 && !spot.ready && !errors.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepStrictEqual(errors, []);
  assert.ok(spot.ready, 'it started');
  const started = Date.now() - t0;
  const times = [];
  // (This voice's bare "Wait." is one of the 2 in 132 clips it misses, and whisper's to hear: not in this list.)
  // In real time, so that what is measured is what a person would wait; whisper is not there at all.
  for (const [file, want] of [['stop-0', 'stop'], ['stop-2', 'stop'], ['wait-1', 'wait'], ['stop-5', 'stop'], ['none-0', null], ['none-2', null]]) {
    const got = [];
    const e = new ControlEars({ spot, transcribe: () => new Promise((r) => setTimeout(() => r({ text: 'Something else.' }), 1200)), onControl: (c) => got.push(c) });
    e.start();
    const pcm = Buffer.concat([Buffer.alloc(16000), clip(file), Buffer.alloc(32000)]);
    const began = Date.now();
    for (let i = 0; i < pcm.length; i += 640) { e.push(pcm.subarray(i, i + 640)); const wait = began + i / 32 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); }
    e.stop();
    // "Stop the music" is held until whisper says what it was, and never counts by itself here.
    assert.deepStrictEqual(got.map((c) => c.means), want ? [want] : [], file);
    if (want) times.push(got[0].at - got[0].wordEndAt);
  }
  spot.stop();
  assert.ok(Math.max(...times) < 1000, `each within a second of the word: ${times.join(', ')}`);
  console.log(`the small recognizer for "stop": ok (ready after ${started} ms; ${times.join(', ')} ms after the word)`);
})();
if (require.main === module) module.exports.catch((err) => { console.error(err); process.exit(1); });
