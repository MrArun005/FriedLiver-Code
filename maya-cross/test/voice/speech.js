// Spoken test sound as files: the lines of a person, said by the guest's voice (Kokoro am_michael) and put in one 16 kHz
// WAV with quiet between, as a microphone would hear them. Made before the app starts, in a plain Node.
//   node test/voice/speech.js <folder with her model> <out.wav> <json: [[start ms, "words"], …]> [room noise, 0..1] [ms of a short tone]
const fs = require('fs');
const path = require('path');
const { Maya, RATE, download, FILES, trimmed } = require('../../src/shared/maya.js');
const { wav } = require('../../src/shared/whisper.js');
const { GUEST } = require('../../src/voice/voices.js');

async function speaker(dir) {
  await download(dir, { files: { ...FILES, guest: GUEST } });
  const maya = new Maya({ dir, idleMs: 0 });
  await maya.load();
  const b = fs.readFileSync(path.join(dir, GUEST.file));
  maya.voice = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  return async (text) => {
    const parts = [];
    await maya.say(text, { speed: 1.02, onPiece: ({ samples }) => { for (const s of trimmed(samples, { head: 60, tail: 120 })) parts.push(s); } });
    // 24 kHz to 16 kHz, straight between the samples.
    const out = new Float32Array(Math.floor((parts.length * 2) / 3));
    for (let i = 0; i < out.length; i++) { const x = i * 1.5, j = Math.floor(x); out[i] = parts[j] * (1 - x + j) + (parts[j + 1] ?? 0) * (x - j); }
    return out;
  };
}

/** [[startMs, words]] → { pcm, ends: [ms each line ends at] } */
async function timeline(dir, lines, noise = 0, click = 0) {
  const say = await speaker(dir);
  const made = [];
  for (const [at, text] of lines) made.push({ at, samples: await say(text) });
  const length = Math.max(0, ...made.map((m) => m.at + (m.samples.length / 16000) * 1000)) + 60_000;
  const all = new Float32Array(Math.ceil(length * 16));
  for (let i = 0; i < all.length; i++) all[i] = (Math.random() - 0.5) * 2 * noise;
  for (const m of made) for (let i = 0; i < m.samples.length; i++) all[m.at * 16 + i] += m.samples[i];
  // A short tone that says when the sound began: a player takes its time to start.
  if (click) for (let i = 0; i < 1600; i++) all[click * 16 + i] += 0.5 * Math.sin(i * 0.4);
  const pcm = Buffer.alloc(all.length * 2);
  for (let i = 0; i < all.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(all[i] * 32767))), i * 2);
  return { pcm, ends: made.map((m) => m.at + Math.round(m.samples.length / 16)) };
}
module.exports = { timeline, speaker, RATE };

if (require.main === module) {
  const [dir, out, lines, noise, click] = process.argv.slice(2);
  timeline(dir, JSON.parse(lines), Number(noise) || 0, Number(click) || 0).then(({ pcm, ends }) => {
    fs.writeFileSync(out, wav(pcm));
    fs.writeFileSync(`${out}.json`, JSON.stringify(ends));
  });
}
