// Draws Maya's sign, her five voice bars as an M on a dark tile, as maya-app/scripts/icon.swift does on the Mac, into
// src/icon.png (the app, its installer), src/tray.png and src/tray.ico. Run by hand when the sign changes; what it makes
// is in git, and test/icons.test.js draws it again and compares.
//   node scripts/icons.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { MARK } = require('../src/orb');

const inRound = (x, y, r) => {
  if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return false;
  const dx = Math.max(r.x + r.r - x, x - (r.x + r.w - r.r), 0), dy = Math.max(r.y + r.r - y, y - (r.y + r.h - r.r), 0);
  return dx * dx + dy * dy <= r.r * r.r;
};

/** RGBA of one picture. `small`: for a tray, the tile fills it and the sign is as large as it can be. */
function draw(size, small) {
  const inset = small ? 0 : size * 0.1;
  const side = size - 2 * inset;
  const tile = { x: inset, y: inset, w: side, h: side, r: side * 0.225 };
  const high = side * (small ? 0.62 : 0.525), wide = high * (small ? 0.15 : 0.125);
  const bars = MARK.map(([top, bottom], i) => ({ x: size / 2 - high / 2 + (i * (high - wide)) / 4, y: size / 2 - high / 2 + high * (0.04 + top * 0.92), w: wide, h: high * 0.92 * (bottom - top), r: wide / 2 }));
  const fine = size > 256 ? 3 : 8;
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let on = 0, light = 0;
    for (let a = 0; a < fine; a++) for (let b = 0; b < fine; b++) {
      const at = [x + (a + 0.5) / fine, y + (b + 0.5) / fine];
      if (!inRound(...at, tile)) continue;
      on++;
      light += bars.some((r) => inRound(...at, r)) ? 245 : 43 - (25 * (at[1] - inset)) / side;
    }
    if (on) px.set([Math.round(light / on), Math.round(light / on), Math.round(light / on), Math.round((255 * on) / (fine * fine))], (y * size + x) * 4);
  }
  return px;
}

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function png(size, px) {
  const chunk = (type, body) => {
    const all = Buffer.concat([Buffer.from(type), body]);
    const out = Buffer.alloc(all.length + 8);
    out.writeUInt32BE(body.length);
    all.copy(out, 4);
    out.writeUInt32BE((all.reduce((c, b) => CRC[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0, all.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size);
  head.writeUInt32BE(size, 4);
  head.set([8, 6], 8);
  const rows = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.concat([Buffer.from([0]), px.subarray(y * size * 4, (y + 1) * size * 4)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function ico(sizes) {
  const files = sizes.map((s) => png(s, draw(s, true)));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  files.forEach((f, i) => {
    head.set([sizes[i] % 256, sizes[i] % 256, 0, 0, 1, 0, 32, 0], 6 + 16 * i);
    head.writeUInt32LE(f.length, 14 + 16 * i);
    head.writeUInt32LE(at, 18 + 16 * i);
    at += f.length;
  });
  return Buffer.concat([head, ...files]);
}

const FILES = { 'icon.png': () => png(512, draw(512, false)), 'tray.png': () => png(44, draw(44, true)), 'tray.ico': () => ico([16, 20, 24, 32, 48]) };
if (require.main === module) for (const [name, make] of Object.entries(FILES)) fs.writeFileSync(path.join(__dirname, '..', 'src', name), make());
module.exports = { FILES, draw };
