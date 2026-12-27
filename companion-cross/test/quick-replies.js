const assert = require('node:assert/strict');
const { quickReply } = require('../src/quick-replies');
const index = require('../src/maya-replies/index.json');

const clips = new Set();
for (const phrase of Object.keys(index)) {
  const data = quickReply(phrase);
  assert.ok(data instanceof Float32Array, phrase);
  assert.ok(data.length > 12000 && data.length < 96000);
  assert.ok(data.every(x => Math.abs(x) < 1) && data.some(x => Math.abs(x) > 0.1));
  clips.add(data);
}
assert.equal(clips.size, 100);
assert.equal(quickReply('  I’m on it! '), quickReply('On it.'));
assert.equal(quickReply('All done.'), quickReply('Done.'));
assert.equal(quickReply('Stopped.'), quickReply("Okay, I've stopped."));
for (const text of ['Done?', 'Done. Two tests failed.', 'Stop', 'constructor', '']) {
  assert.equal(quickReply(text), null);
}
console.log('Maya quick replies: ok');
