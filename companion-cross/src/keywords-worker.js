// The small recognizer behind src/keywords.js, in a process of its own (Electron's utilityProcess; a plain Node child in
// the tests): it takes sound and answers with the phrases of src/keywords/keywords.txt it heard, nothing else. In
// memory only. In: { kind: 'open', id }, { kind: 'sound', id, samples } (16 kHz, -1 to 1), { kind: 'close', id }.
// Out: { kind: 'ready' }, { kind: 'word', id, means, phrase, firstMs, lastMs } (ms into that stretch), { kind: 'error', message }.
const fs = require('fs');
const path = require('path');

const port = process.parentPort;
const send = port ? (m) => port.postMessage(m) : (m) => process.send(m);
const dir = path.join(__dirname, 'keywords').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
let spotter = null;
let now = null; // { id, stream }

function end() {
  now?.stream.free();
  now = null;
}

function take(m) {
  if (!m || typeof m !== 'object' || !spotter) return;
  if (m.kind === 'open') { end(); now = { id: m.id, stream: spotter.createStream() }; return; }
  if (!now || m.id !== now.id) return;
  if (m.kind === 'close') { end(); return; }
  if (m.kind !== 'sound') return;
  now.stream.acceptWaveform(16000, m.samples);
  while (spotter.isReady(now.stream)) {
    spotter.decode(now.stream);
    const r = spotter.getResult(now.stream);
    if (!r.keyword) continue;
    const cut = r.keyword.indexOf('_');
    send({ kind: 'word', id: now.id, means: r.keyword.slice(0, cut), phrase: r.keyword.slice(cut + 1).replace(/_/g, ' '), firstMs: Math.round((r.timestamps[0] || 0) * 1000), lastMs: Math.round((r.timestamps[r.timestamps.length - 1] || 0) * 1000) });
    spotter.reset(now.stream);
  }
}

try {
  // Real files: they are kept out of the app archive (package.json asarUnpack), which this recognizer cannot read into.
  const file = (f) => path.join(dir, f);
  spotter = require('sherpa-onnx').createKws({
    featConfig: { samplingRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder: file('encoder.int8.onnx'), decoder: file('decoder.int8.onnx'), joiner: file('joiner.int8.onnx') }, tokens: file('tokens.txt'), provider: 'cpu', numThreads: 1, debug: 0 },
    maxActivePaths: 4,
    numTrailingBlanks: 1,
    // Low on purpose: a word taken by mistake only pauses or stops, a missed one does not (docs/VOICE.md).
    keywordsScore: 1.5,
    keywordsThreshold: 0.1,
    keywords: fs.readFileSync(file('keywords.txt'), 'utf8').trim(),
  });
  // The first look is the slowest: spent on silence.
  take({ kind: 'open', id: 0 });
  take({ kind: 'sound', id: 0, samples: new Float32Array(16000) });
  end();
  if (port) port.on('message', (e) => take(e.data));
  else process.on('message', take);
  send({ kind: 'ready' });
} catch (err) {
  send({ kind: 'error', message: String((err && err.message) || err).slice(0, 300) });
}
