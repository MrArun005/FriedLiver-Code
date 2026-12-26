// Fixed 24 kHz mono PCM16 recordings shared with the native Companion.
// Cache only whole phrases. Never discard meaningful text after a status.
const fs = require('fs');
const path = require('path');
const index = require('./maya-replies/index.json');
const clips = new Map();

function quickReply(words) {
  const key = words.trim().toLowerCase().replace(/’/g, "'").replace(/[.!]+$/, '');
  if (!Object.hasOwn(index, key)) return null;
  const file = index[key];
  if (!clips.has(file)) {
    try {
      const b = fs.readFileSync(path.join(__dirname, 'maya-replies', file));
      if (b.length <= 44 || b.length % 2 || b.toString('ascii', 0, 4) !== 'RIFF' ||
          b.toString('ascii', 8, 16) !== 'WAVEfmt ' || b.readUInt32LE(16) !== 16 ||
          b.readUInt16LE(20) !== 1 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== 24000 ||
          b.readUInt16LE(34) !== 16 || b.toString('ascii', 36, 40) !== 'data' ||
          b.readUInt32LE(40) !== b.length - 44) return null;
      const samples = new Float32Array((b.length - 44) / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = b.readInt16LE(44 + i * 2) / 32768;
      clips.set(file, samples);
    } catch { return null; } // normal synthesis remains available
  }
  return clips.get(file);
}

module.exports = { quickReply };
