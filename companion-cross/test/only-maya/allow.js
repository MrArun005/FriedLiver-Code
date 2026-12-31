// Where "Allow once" is in the card's window, on the screen: the lowest solid blue block that is as large as a button.
//   node allow.js X Y WIDTH HEIGHT  →  "x y" (nothing when there is none)
const { execFileSync } = require('child_process');
const [x, y, w, h] = process.argv.slice(2).map(Number);
const px = execFileSync('import', ['-window', 'root', '-crop', `${w}x${h}+${x}+${y}`, '-depth', '8', 'rgb:-'], { maxBuffer: 1 << 26 });
const blue = (c, r) => { const i = (r * w + c) * 3; return px[i] < 70 && px[i + 1] > 60 && px[i + 1] < 130 && px[i + 2] > 200; };
let best = null, run = 0, from = 0, to = 0;
for (let r = 0; r <= h; r++) {
  // The widest stretch of blue in this row, its white letters left out of account; the card's head is as wide as the card.
  let a = 0, b = 0, start = -1, last = -100;
  if (r < h) for (let c = 0; c < w; c++) if (blue(c, r)) { if (c - last > 24) start = c; last = c; if (last - start > b - a) { a = start; b = last; } }
  const button = b - a > 80 && b - a < w * 0.45;
  if (button) { if (!run) { from = a; to = b; } run++; } else { if (run >= 16) best = [x + Math.round((from + to) / 2), y + r - Math.round(run / 2)]; run = 0; }
}
if (best) console.log(best.join(' '));
