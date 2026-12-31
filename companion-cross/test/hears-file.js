// "Hey Maya, open YouTube." in the real Companion, from the microphone to the editor, with no sound device: Chromium plays a
// WAV file into its own microphone, as in stop-file.js (whose sound engine on GitHub's Windows runners carries nothing).
// On Windows the app is started with no PowerShell to be found (a company's computer often blocks it, and until 2026-12
// she then heard nothing at all) and with no speech model downloaded: her name and the words must come through the ear that is
// in the installer (src/ear.js). The clips are Piper's "ljspeech" voice (public domain).
//   CI=1 node test/hears-file.js <out folder>        (Windows; Linux under a display, with the ear built)
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const vad = require('../src/vad.js');

const WIN = process.platform === 'win32';
const out = process.argv[2] || 'hears-file';
if (!process.env.CI || !(WIN || (process.platform === 'linux' && process.env.DISPLAY))) { console.log('hears-file: Windows, or Linux under a display, with CI set'); process.exit(0); }
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clip = (name) => vad.readWav(fs.readFileSync(path.join(__dirname, 'fixtures', 'hears', `lj-${name}.wav`)));
/** Each: the clips said (with a pause between), and the words that must reach the editor (null: nothing may). */
const SAID = [
  { clips: ['other'], want: null },
  { clips: ['name-youtube'], want: /^open youtube\W*$/i },
  { clips: ['name', 'chrome'], want: /^open chrome\W*$/i },
  { clips: ['name-long'], want: /notepad.*type.*late/i },
];
const GAP_MS = 9000;
let at = 14_000;
const parts = [Buffer.alloc(at * 32)];
for (const s of SAID) {
  s.from = at;
  for (const c of s.clips) { const pcm = clip(c); const quiet = Buffer.alloc((c === 'name' ? 1300 : GAP_MS) * 32); parts.push(pcm, quiet); at += (pcm.length + quiet.length) / 32; }
  s.until = at;
}
const pcm = Buffer.concat(parts);
const head = Buffer.alloc(44);
head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
head.writeUInt32LE(16000, 24); head.writeUInt32LE(32000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
const wav = path.resolve(out, 'said.wav');
fs.writeFileSync(wav, Buffer.concat([head, pcm]));

const USER_DATA = path.join((WIN && process.env.APPDATA) || process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), require('../package.json').productName);
const LINK_DIR = path.join(os.homedir(), '.friedliver', 'companion');

(async () => {
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(path.join(USER_DATA, 'settings.json'), JSON.stringify({ setupDone: true, wakeWord: true, wakeMuted: false, accurateSpeech: false, speakReplies: false, autoUpdate: false }));
  fs.mkdirSync(LINK_DIR, { recursive: true });
  const address = WIN ? `\\\\.\\pipe\\friedliver-voice-${process.pid}-c0ffee` : path.join(LINK_DIR, `voice-${process.pid}.sock`);
  const seen = [];
  const server = net.createServer((s) => {
    s.setEncoding('utf8');
    s.on('error', () => {});
    let buf = '';
    s.on('data', (d) => {
      const lines = (buf + d).split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const m = JSON.parse(l);
        seen.push({ at: Date.now(), type: m.type, text: m.text });
        if (m.type === 'hello') s.write(`${JSON.stringify({ v: 1, type: 'ready', workspace: 'ci', acks: true, holds: true })}\n`);
      }
    });
  });
  await new Promise((r) => server.listen(address, r));
  fs.writeFileSync(path.join(LINK_DIR, `voice-${process.pid}.json`), JSON.stringify({ version: 1, pid: process.pid, address, token: 'c'.repeat(32), focusedAt: Date.now() }));
  // No PowerShell: the folders it is found in are left out.
  const env = { ...process.env, COMPANION_DEBUG: '1', ...(WIN ? {} : { COMPANION_EAR: '1' }) };
  if (WIN) for (const k of Object.keys(env)) if (/^path$/i.test(k)) env[k] = env[k].split(';').filter((d) => !/powershell/i.test(d)).join(';');
  const log = [];
  const app = spawn(require('electron'), ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], env });
  for (const from of [app.stdout, app.stderr]) { from.setEncoding('utf8'); from.on('data', (d) => { for (const l of d.split('\n')) if (l.trim()) log.push({ at: Date.now(), l: l.trim() }); }); }
  const rows = [];
  let problem = '';
  try {
    // The microphone she listens for her name with: opened once and kept, so the file's clock is hers from then on.
    let open;
    for (const until = Date.now() + 60_000; !open && Date.now() < until; await sleep(50)) open = log.find((e) => /^microphone \(companion-mic\): open/.test(e.l) || /^microphone \((?!companion-ears)[^)]*\): open/.test(e.l));
    if (!open) throw new Error('the microphone never opened');
    for (const s of SAID) {
      await sleep(Math.max(0, open.at + s.until - Date.now()));
      const finals = seen.filter((m) => m.type === 'final' && m.at >= open.at + s.from && m.at < open.at + s.until);
      const row = { said: s.clips.join(' … '), heard: finals.map((m) => m.text), ok: s.want ? finals.length === 1 && s.want.test(finals[0].text) : !finals.length };
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  } catch (err) {
    problem = err.message;
  } finally {
    app.kill();
    server.close();
    fs.writeFileSync(path.join(out, 'hears-file.json'), JSON.stringify(rows, null, 1));
    fs.writeFileSync(path.join(out, 'hears-file.log'), log.map((e) => `${e.at} ${e.l}`).join('\n'));
    for (const f of [address, path.join(LINK_DIR, `voice-${process.pid}.json`)]) { try { fs.unlinkSync(f); } catch { /* gone */ } }
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(`hears-file: ${rows.length - bad.length} of ${SAID.length} right`);
  if (problem) console.log(`::error::hears-file: ${problem}`);
  for (const r of bad) console.log(`::error::hears-file: "${r.said}" → ${r.heard.join(' | ') || 'nothing'}`);
  if (problem || bad.length) { console.log(log.slice(-60).map((e) => e.l).join('\n')); process.exitCode = 1; }
  process.exit();
})();
