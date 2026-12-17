// The built Windows app carries whisper-cli (a tester on -22: accurate voice could not run for anyone who installed the
// Companion). Checks what is shipped, not the source tree: the unpacked app, the zip and the installer each hold
// resources/whisper/whisper-cli.exe with its checksum, and the program matches it. Run after `npm run dist:win`:
//   node scripts/check-package.js [dist dir]
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dist = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
const fail = (why) => { console.error(`::error::${why}`); process.exit(1); };
const WANT = ['whisper-cli.exe', 'whisper-cli.exe.sha256'];

/** whisper-cli.exe and its checksum in a folder that holds the app's files, and the program matches the checksum. */
function checkFolder(root, what) {
  const dir = path.join(root, 'resources', 'whisper');
  for (const f of WANT) if (!fs.existsSync(path.join(dir, f))) fail(`${what}: resources/whisper/${f} is missing`);
  const want = fs.readFileSync(path.join(dir, 'whisper-cli.exe.sha256'), 'utf8').trim().slice(0, 64);
  const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'whisper-cli.exe'))).digest('hex');
  if (got !== want) fail(`${what}: whisper-cli.exe does not match its checksum`);
  console.log(`${what}: whisper-cli.exe (sha256 ${got.slice(0, 12)}…) ok`);
}

/** Unpacks an archive (the zip, or the NSIS installer and the app package inside it) with 7-Zip into a fresh folder. */
function unpack(file) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-pkg-'));
  execFileSync('7z', ['x', '-y', `-o${out}`, file], { stdio: 'ignore' });
  return out;
}

const files = fs.readdirSync(dist);
checkFolder(path.join(dist, 'win-unpacked'), 'the unpacked app');
const zip = files.find((f) => /-win\.zip$/.test(f));
if (!zip) fail('no Windows zip was built');
checkFolder(unpack(path.join(dist, zip)), zip);
const setup = files.find((f) => /Setup.*\.exe$/.test(f));
if (!setup) fail('no Windows installer was built');
// The installer holds the app as a 7z package ($PLUGINSDIR/app-64.7z): unpacked in turn, it must carry whisper-cli.
const outer = unpack(path.join(dist, setup));
const pkg = (function find(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const hit = find(p); if (hit) return hit; } else if (/^app-(64|32|arm64)\.7z$/.test(e.name)) return p;
  }
  return null;
})(outer);
if (!pkg) fail(`${setup}: its app package was not found`);
checkFolder(unpack(pkg), setup);
console.log('the Windows packages carry whisper-cli: ok');
