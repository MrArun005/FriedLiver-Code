// The built Windows app carries whisper-cli (a tester on -22: accurate voice could not run for anyone who installed the
// Companion) and Maya's voice. Checks what is shipped, not the source tree: the unpacked app, the zip and the installer
// each hold resources/whisper/whisper-cli.exe with its checksum, and the program matches it; Maya's model and voice
// match their pinned checksums, her runtime is unpacked beside them with only the Windows x64 binaries, and the C++
// runtime it needs sits beside the program. Last, the unpacked app itself says a sentence in her voice. Run after
// `npm run dist:win`:
//   node scripts/check-package.js [dist dir]
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dist = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
const fail = (why) => { console.error(`::error::${why}`); process.exit(1); };
const WANT = ['whisper-cli.exe', 'whisper-cli.exe.sha256'];
const { FILES } = require('../src/maya.js');
const ORT = path.join('resources', 'app.asar.unpacked', 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6');
const VCRT = ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** whisper-cli.exe and its checksum in a folder that holds the app's files, and the program matches the checksum. */
function checkFolder(root, what) {
  const dir = path.join(root, 'resources', 'whisper');
  for (const f of WANT) if (!fs.existsSync(path.join(dir, f))) fail(`${what}: resources/whisper/${f} is missing`);
  const want = fs.readFileSync(path.join(dir, 'whisper-cli.exe.sha256'), 'utf8').trim().slice(0, 64);
  const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'whisper-cli.exe'))).digest('hex');
  if (got !== want) fail(`${what}: whisper-cli.exe does not match its checksum`);
  console.log(`${what}: whisper-cli.exe (sha256 ${got.slice(0, 12)}…) ok`);
  const whisper = require('../src/whisper.js');
  if (sha(whisper.modelPath(dir)) !== whisper.MODELS[whisper.DEFAULT_MODEL].sha256) fail(`${what}: whisper's model is missing or not the pinned one`);
  // The ear: there, matching its checksum, and it starts (no DLL of its own missing).
  const e = require('../src/ear.js').find({}, path.join(root, 'resources'));
  if (!e || !e.bin.startsWith(root)) fail(`${what}: resources/ear is missing or damaged`);
  if (!/^ready\r?\n/.test(execFileSync(e.bin, [e.model, e.vad, 'en', '2'], { input: '', encoding: 'utf8', timeout: 60_000 }))) fail(`${what}: the ear does not start`);
  for (const m of Object.values(FILES)) {
    const file = path.join(root, 'resources', 'maya', m.file);
    if (!fs.existsSync(file)) fail(`${what}: resources/maya/${m.file} is missing`);
    if (sha(file) !== m.sha256) fail(`${what}: resources/maya/${m.file} does not match its pinned checksum`);
  }
  if (!fs.existsSync(path.join(root, ORT, 'win32', 'x64', 'onnxruntime_binding.node'))) fail(`${what}: Maya's runtime is not unpacked (${ORT}/win32/x64)`);
  for (const other of ['darwin', 'linux', path.join('win32', 'arm64')]) if (fs.existsSync(path.join(root, ORT, other))) fail(`${what}: ${other} binaries of Maya's runtime are shipped for nothing`);
  if (fs.existsSync(path.join(root, ORT, 'win32', 'x64', 'DirectML.dll'))) fail(`${what}: DirectML.dll is shipped though Maya runs on the CPU`);
  for (const dll of VCRT) if (!fs.existsSync(path.join(root, dll))) fail(`${what}: ${dll} is not beside the program`);
  console.log(`${what}: Maya's model, voice, runtime and C++ runtime ok`);
}

/** Unpacks an archive (the zip, or the NSIS installer and the app package inside it) with 7-Zip into a fresh folder. */
function unpack(file) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-pkg-'));
  execFileSync('7z', ['x', '-y', `-o${out}`, file], { stdio: 'ignore' });
  return out;
}

const files = fs.readdirSync(dist);
checkFolder(path.join(dist, 'win-unpacked'), 'the unpacked app');
// The unpacked app says a sentence in Maya's voice, in her own process, as an installed copy would.
{
  const exe = fs.readdirSync(path.join(dist, 'win-unpacked')).find((f) => /\.exe$/i.test(f) && !/uninstall/i.test(f));
  const out = path.join(os.tmpdir(), `maya-selftest-${process.pid}.json`);
  try { execFileSync(path.join(dist, 'win-unpacked', exe), [], { env: { ...process.env, COMPANION_MAYA_SELFTEST: out }, timeout: 180_000, stdio: 'ignore' }); } catch { /* its answer is in the file */ }
  const r = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { error: 'the app wrote no answer' };
  if (r.stopWords !== 'ready') fail(`the unpacked app could not start the recognizer for "stop": ${r.stopWords || r.error}`);
  if (r.error || !r.pieces || r.samples < 24000 * 0.5) fail(`the unpacked app could not speak in Maya's voice: ${r.error || 'too little sound'}`);
  console.log(`the unpacked app spoke in Maya's voice: ${(r.samples / 24000).toFixed(1)} s of sound, the first after ${r.firstMs} ms`);
}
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
console.log("the Windows packages carry whisper-cli and Maya's voice: ok");
