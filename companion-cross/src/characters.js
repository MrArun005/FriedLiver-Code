// Finding characters and their moves on disk — no Electron here, so it can be reasoned about on its own.
const fs = require('fs');
const path = require('path');

const PICTURE = new Set(['.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp']);
const VIDEO = new Set(['.mp4', '.m4v', '.mov', '.webm']);
const MIME = {
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.m4v': 'video/mp4',
  '.mov': 'video/quicktime', '.webm': 'video/webm',
};
const MAX_PICTURE = 20_000_000;
const MAX_MOVES = 1_000_000;

const ext = (f) => path.extname(f).toLowerCase();
const id = (f) => path.basename(f, path.extname(f)).toLowerCase();
const isPicture = (f) => PICTURE.has(ext(f));
const isVideo = (f) => VIDEO.has(ext(f));

// "spider-man_2.png" -> "Spider Man 2"
function displayName(f) {
  return id(f).split(/[-_ ]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

// `thor-run.svg` beside `thor.svg` is Thor's run-in picture, not a character of its own.
function isRunPicture(file, files) {
  const name = id(file);
  if (!name.endsWith('-run') || (!isPicture(file) && !isVideo(file))) return false;
  const base = name.slice(0, -4);
  return files.some((o) => o !== file && (isPicture(o) || isVideo(o)) && id(o) === base);
}

function runFileFor(file, files) {
  const run = id(file) + '-run';
  return files.find((o) => id(o) === run && isPicture(o)) || null;
}

function dataURL(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.size || stat.size > MAX_PICTURE) return null;
    const e = ext(file);
    if (!MIME[e]) return null;
    return `data:${MIME[e]};base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => !f.startsWith('.'));
  } catch {
    return [];
  }
}

// Each root folder, then the folders right inside it: a set of characters is often kept in its own.
function folders(roots) {
  const seen = new Set();
  const out = [];
  for (const root of roots.filter(Boolean)) {
    for (const dir of [root, ...listDir(root).map((n) => path.join(root, n)).filter((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } })]) {
      const real = fs.existsSync(dir) ? fs.realpathSync(dir) : dir;
      if (!seen.has(real)) { seen.add(real); out.push({ dir, group: dir === root ? '' : path.basename(dir) }); }
    }
  }
  return out;
}

// All the characters from the built-in folder and the user's roots, newest root wins on a name clash.
function characters(builtInDir, roots) {
  const byFile = new Map();
  const add = (dir, group, builtIn) => {
    const files = listDir(dir);
    for (const file of files.filter(isPicture).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))) {
      if (isRunPicture(file, files) || byFile.has(file)) continue;
      const run = runFileFor(file, files);
      byFile.set(file, {
        id: id(file), file, name: displayName(file), group, builtIn,
        idle: dataURL(path.join(dir, file)),
        run: run ? dataURL(path.join(dir, run)) : null,
      });
    }
  };
  add(builtInDir, '', true);
  for (const { dir, group } of folders(roots)) add(dir, group, false);
  return [...byFile.values()].filter((c) => c.idle);
}

// The moves files (code) from the built-in folder first, then the user's, each file once.
function moves(builtInDir, roots) {
  const byName = new Map();
  const take = (dir) => {
    for (const file of listDir(dir).filter((f) => f === 'moves.js' || (f.startsWith('moves-') && f.endsWith('.js')))) {
      if (byName.has(file)) continue;
      try {
        const p = path.join(dir, file);
        if (fs.statSync(p).size > MAX_MOVES) continue;
        byName.set(file, fs.readFileSync(p, 'utf8'));
      } catch { /* skip unreadable */ }
    }
  };
  take(builtInDir);
  for (const { dir } of folders(roots)) take(dir);
  // moves.js (the engine) first, then moves-*.js by name.
  const order = [...byName.keys()].sort((a, b) => (a === 'moves.js' ? 0 : 1) - (b === 'moves.js' ? 0 : 1) || a.localeCompare(b));
  return order.map((n) => byName.get(n));
}

module.exports = { characters, moves, displayName, id, isPicture, isRunPicture, runFileFor, folders };
