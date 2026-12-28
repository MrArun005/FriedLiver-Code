// Run separately from test/run.js. Requires an installed Maya model, no network.
const assert = require('node:assert/strict');
const { Maya } = require('../src/maya');

async function benchmark(dir) {
  if (!dir) throw new Error('Pass the Maya model directory as the first argument.');
  const voice = new Maya({ dir, idleMs: 0 });
  const start = performance.now();
  await voice.load();
  console.log('Model load (ms)', Math.round(performance.now() - start));
  try {
    for (const text of [
      "I've saved your changes, and the updated report is ready for review.",
      "I've checked your project, and the latest version is ready for testing.",
    ]) {
      for (const run of ['first', 'repeat']) {
        const pieces = [];
        const began = performance.now();
        await voice.say(text, { onPiece: ({ samples, rate }) => {
          const readyMs = Math.round(performance.now() - began);
          assert.ok(samples.every(Number.isFinite) && samples.some(x => Math.abs(x) > 0.01));
          pieces.push({ readyMs, audioMs: Math.round(samples.length * 1000 / rate) });
        } });
        assert.ok(pieces.length);
        console.log(JSON.stringify({ text, run, pieces }));
      }
    }
  } finally { voice.unload(); }
}
benchmark(process.argv[2] || process.env.COMPANION_MAYA_DIR).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
