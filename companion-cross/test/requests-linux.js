// Requests said to the real Companion on Linux, one after another with quiet of different lengths between them, and
// sentences that are not for her: how many are understood the first time, how long after the last word, and what is taken
// that should not be. Like test/stop-linux.js: a silent sound output whose copy is the microphone, a stand-in FriedLiver.
//   CI=1 node test/requests-linux.js <list.json> <sink name> <out folder> [companion folder] [busy cores]
// list.json: [{ file, kind: 'req' | 'not', text, end (ms of its last word), gap (s of quiet before it), voice, speed, snr }].
// `busy cores` runs that many loops beside it, as a computer at work is. Use a HOME of its own.
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { wordErrorRate } = require('../src/whisper.js');

const [list, sink, out, app = path.join(__dirname, '..'), busy = '0'] = process.argv.slice(2);
if (process.platform !== 'linux' || !process.env.CI || !process.env.DISPLAY) { console.log('requests-linux: Linux only, under a display, with CI set'); process.exit(0); }
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER_DATA = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), require('../package.json').productName);
const LINK_DIR = path.join(os.homedir(), '.friedliver', 'companion');
/** Numbers as whisper writes them count as the words said. */
const NUMBERS = { 3: 'three', 5: 'five', 14: 'fourteen' };
const plain = (s) => s.replace(/\b\d+\b/g, (d) => NUMBERS[d] || d);

(async () => {
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(path.join(USER_DATA, 'settings.json'), JSON.stringify({ setupDone: true, wakeWord: true, wakeMuted: false, wakeSensitivity: 'normal', accurateSpeech: true, hearing: 'fast', speakReplies: false, autoUpdate: false }));
  fs.mkdirSync(LINK_DIR, { recursive: true });
  const address = path.join(LINK_DIR, `voice-${process.pid}.sock`);
  const seen = [];
  const server = net.createServer((s) => {
    s.setEncoding('utf8');
    s.on('error', () => {});
    const say = (o) => s.write(`${JSON.stringify({ v: 1, ...o })}\n`);
    let buf = '';
    s.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const m = JSON.parse(l);
        seen.push({ at: Date.now(), ...m, token: undefined });
        if (m.type === 'hello') say({ type: 'ready', workspace: 'ci', acks: true, holds: true });
        if (m.type === 'final' && m.text) { setTimeout(() => say({ type: 'started', agent: 'Claude', text: m.text }), 300); setTimeout(() => { say({ type: 'said', agent: 'Claude', text: 'Done.' }); say({ type: 'done' }); }, 1500); }
      }
    });
  });
  await new Promise((r) => server.listen(address, r));
  fs.writeFileSync(path.join(LINK_DIR, `voice-${process.pid}.json`), JSON.stringify({ version: 1, pid: process.pid, address, token: 'c'.repeat(32), focusedAt: Date.now() }));
  const hogs = Array.from({ length: Number(busy) }, () => spawn(process.execPath, ['-e', 'for (;;);'], { stdio: 'ignore' }));
  const log = fs.openSync(path.join(out, 'requests.log'), 'w');
  const child = spawn(require('electron'), ['.', '--no-sandbox'], { cwd: app, stdio: ['ignore', log, log], env: { ...process.env, COMPANION_DEBUG: '1' } });
  const rows = [];
  try {
    await sleep(14_000);
    for (const c of JSON.parse(fs.readFileSync(list, 'utf8'))) {
      await sleep(c.gap * 1000);
      const from = Date.now();
      const last = from + c.end;
      await new Promise((r) => spawn('paplay', [`--device=${sink}`, c.file]).on('exit', r));
      const got = () => seen.filter((m) => m.at > from && m.type === 'final' && m.text);
      const until = last + (c.kind === 'req' ? 9000 : 5000);
      while (Date.now() < until && !got().length) await sleep(20);
      const f = got()[0];
      const wer = f ? wordErrorRate(plain(c.text), plain(f.text)) : 1;
      const row = { kind: c.kind, text: c.text, voice: c.voice, speed: c.speed, snr: c.snr, gap: c.gap, heard: f ? f.text : null, wer: Math.round(wer * 100) / 100, ms: f ? f.at - last : null };
      // When the editor would hand it on (shared/voice.ts): 1.5 s after it came, or once 1.2 s of quiet have passed in all.
      if (f) row.goes = row.ms + (f.ago === undefined ? 1500 : Math.max(0, Math.min(1500, 1200 - f.ago)));
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  } finally {
    child.kill();
    for (const h of hogs) h.kill('SIGKILL');
    server.close();
    fs.writeFileSync(path.join(out, 'requests.json'), JSON.stringify(rows, null, 1));
    for (const f of [address, path.join(LINK_DIR, `voice-${process.pid}.json`)]) { try { fs.unlinkSync(f); } catch { /* gone */ } }
  }
  const mid = (a, p = 0.5) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null; };
  const req = rows.filter((r) => r.kind === 'req');
  const got = req.filter((r) => r.wer <= 0.2);
  const not = rows.filter((r) => r.kind === 'not');
  console.log(`understood the first time: ${got.length} of ${req.length} (every word: ${req.filter((r) => !r.wer).length}); nothing came of ${req.filter((r) => !r.heard).length}`);
  console.log(`last word to the words: middle ${mid(got.map((r) => r.ms))} ms, 19 of 20 ${mid(got.map((r) => r.ms), 0.95)} ms; to the start of the work: ${mid(got.map((r) => r.goes))} / ${mid(got.map((r) => r.goes), 0.95)} ms`);
  console.log(`taken though not for her: ${not.filter((r) => r.heard).length} of ${not.length}`);
})().catch((err) => { console.error(err); process.exitCode = 1; });
