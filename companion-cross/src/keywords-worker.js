// The small recognizer behind src/keywords.js, in a process of its own (Electron's utilityProcess; a plain Node child in
// the tests): it takes sound and answers with the phrases of keywords/keywords.txt it heard, nothing else. In
// memory only. In: { kind: 'open', id }, { kind: 'sound', id, samples } (16 kHz, -1 to 1), { kind: 'close', id }.
// { kind: 'hear', id, samples }: sound that is at hand, all at once. Out: { kind: 'heard', id, words }, { kind: 'ready' }, { kind: 'word', id, means, phrase, firstMs, lastMs } (ms into that stretch), { kind: 'error', message }.
const fs = require('fs');
const path = require('path');

const port = process.parentPort;
const send = port ? (m) => port.postMessage(m) : (m) => process.send(m);
const dir = /[\\/]app\.asar[\\/]/.test(__dirname) ? path.join(process.resourcesPath, 'keywords') : path.join(__dirname, '..', 'keywords');
let spotter = null;
let now = null; // { id, streams }
/**
 * The model looks at 320 ms at a time, and a short word that falls badly across two looks is missed: 15 of 132 spoken clips.
 * So each stretch is heard twice, the second time half a look later: 2 of 132 (docs/VOICE.md).
 */
const SHIFTS_MS = [0, 160];

function end() {
  for (const s of now?.streams || []) s.free();
  now = null;
}

const streams = () => SHIFTS_MS.map((ms) => { const s = spotter.createStream(); if (ms) s.acceptWaveform(16000, new Float32Array(ms * 16)); return s; });

/** One of the two looks takes sound; found(word) for each phrase in it. */
function look(stream, i, samples, found) {
  stream.acceptWaveform(16000, samples);
  while (spotter.isReady(stream)) {
    spotter.decode(stream);
    const r = spotter.getResult(stream);
    if (!r.keyword) continue;
    const cut = r.keyword.indexOf('_');
    const ms = (t) => Math.round((t || 0) * 1000) - SHIFTS_MS[i];
    found({ means: r.keyword.slice(0, cut), phrase: r.keyword.slice(cut + 1).replace(/_/g, ' '), firstMs: ms(r.timestamps[0]), lastMs: ms(r.timestamps[r.timestamps.length - 1]) });
    spotter.reset(stream);
  }
}

/** Sound at hand, a little at a time: the microphone's comes first. */
function hear({ id, samples }) {
  const two = streams();
  const words = [];
  const LEAD = 300; // a word at the very start is heard only after a little quiet
  for (const s of two) s.acceptWaveform(16000, new Float32Array(LEAD * 16));
  let at = 0;
  const some = () => {
    const part = at < samples.length ? samples.subarray(at, at + 5120) : new Float32Array(8000);
    two.forEach((s, i) => look(s, i, part, (w) => words.push({ ...w, firstMs: w.firstMs - LEAD, lastMs: w.lastMs - LEAD })));
    if (at < samples.length) { at += 5120; setImmediate(some); return; }
    for (const s of two) s.free();
    send({ kind: 'heard', id, words });
  };
  some();
}

function take(m) {
  if (!m || typeof m !== 'object' || !spotter) return;
  if (m.kind === 'hear') { hear(m); return; }
  if (m.kind === 'open') { end(); now = { id: m.id, streams: streams() }; return; }
  if (!now || m.id !== now.id) return;
  if (m.kind === 'close') { end(); return; }
  if (m.kind !== 'sound') return;
  const { id } = now;
  now.streams.forEach((stream, i) => look(stream, i, m.samples, (w) => send({ kind: 'word', id, ...w })));
}

try {
  // Real files, beside the app's archive (package.json extraResources), which this recognizer cannot read into.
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
