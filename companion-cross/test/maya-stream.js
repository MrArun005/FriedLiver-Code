const assert = require('node:assert/strict');
const { Maya, RATE } = require('../src/maya');
const g2p = require('../src/maya-g2p');

module.exports = (async () => {
  const intro = "I've checked your project,";
  const tail = 'and the updated report is ready for review.';
  const text = intro + ' ' + tail;
  assert.deepEqual(g2p.sentences(text), [intro, tail]);
  for (const s of ['Yes, your new report is ready for review.', 'The report is ready for review, finally.']) {
    assert.deepEqual(g2p.sentences(s), [s]);
  }
  assert.deepEqual(g2p.sentences('Done. ' + text), ['Done.', text]);
  const m = new Maya({ idleMs: 0, lexicon: g2p.lexicon() });
  assert.ok(g2p.chunks(m.lexicon, text)[0].phonemes.endsWith('.'));
  m.load = async () => {};
  let calls = 0;
  m.sound = async () => Float32Array.of(++calls);
  const events = [];
  await m.say(text, { onPiece: p => { events.push([p.text, p.last, calls]); p.samples.fill(0); } });
  assert.deepEqual(events, [[intro, false, 1], [tail, true, 2]]);
  await m.say(text, { onPiece: p => assert.equal(p.samples[0], p.last ? 2 : 1) });
  assert.equal(calls, 2);
  await m.say(text, { speed: 1.1 });
  assert.equal(calls, 4);
  let cancelled = false;
  await m.say(text, { speed: 1.2, cancelled: () => cancelled, onPiece: () => { cancelled = true; } });
  assert.equal(calls, 5);
  for (let n = 2; n < 22; n++) await m.say('Hello.', { speed: n / 10 });
  assert.equal(m.recent.size, 16);
  m.unload();
  assert.equal(m.recent.size, 0);
  m.sound = async () => new Float32Array(4 * RATE + 1);
  await m.say('Hello.');
  assert.equal(m.recent.size, 0);
  m.sound = async () => Float32Array.of(NaN);
  await assert.rejects(m.say('Hello.'), /invalid audio/);
  assert.equal(m.recent.size, 0);
  // A sentence the model gives no numbers for is made again a little off, and the rest of the answer is said.
  const speeds = [];
  m.sound = async (_, speed) => { speeds.push(speed); return Float32Array.of(speeds.length === 1 ? NaN : 0.5); };
  const said = [];
  await m.say(text, { onPiece: p => said.push(p.text) });
  assert.deepEqual([said, speeds], [[intro, tail], [1, 0.97, 1]]);
  const { MayaHost } = require('../src/maya-host');
  const host = new MayaHost({ idleMs: 0, fork: () => ({ on() {}, postMessage() {}, kill() {} }) });
  const heard = [];
  const start = () => host.say(text, { onPiece: p => heard.push(p.last) });
  const first = id => host.message({ kind: 'piece', id, leadMs: 120, last: false });
  first(start());
  host.cancel();
  const id = start();
  first(id);
  assert.deepEqual(heard, []);
  host.message({ kind: 'piece', id, last: true });
  assert.deepEqual(heard, [false, true]);
  first(start());
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.deepEqual(heard, [false, true, false]);
  // Broken off after its first piece, the answer still has a last one: the player ends, and she hears her name again.
  heard.length = 0;
  const broken = start();
  host.message({ kind: 'piece', id: broken, last: false });
  host.message({ kind: 'error', id: broken, message: 'Maya returned invalid audio' });
  assert.deepEqual(heard, [false, true]);
  // Before the first one nothing is said: the system's voice says it instead.
  heard.length = 0;
  host.message({ kind: 'error', id: start(), message: 'no model' });
  assert.deepEqual(heard, []);
  host.stop();
  console.log('Maya streaming and bounded cache: ok');
})();
