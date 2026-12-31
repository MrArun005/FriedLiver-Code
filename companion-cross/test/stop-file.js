// "Stop", "wait" and "go on" in the real Companion with no sound device: Chromium plays a WAV file into its own microphone
// (its --use-file-for-fake-audio-capture), the one these words are heard through. Made for GitHub's Windows runners, whose
// audio engine mixes only silence onto a virtual cable and refuses the microphone to waveIn, so nothing played there can
// be heard (test/notes-win.js says so in its log); her name is therefore not tested here, and neither is her own echo.
// What is real: the packaged-like app (electron .), the echo cancelling's path, both recognizers, the voice link, her voice.
// It fails when a word is not taken, when "don't stop" is, or when nothing could be tested. Times are from the end of the
// word by the sound's own clock (the app's log), and until the line came by the link.
//   CI=1 node test/stop-file.js <out folder>        (Windows; Linux under a display)
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const vad = require('../src/vad.js');

const WIN = process.platform === 'win32';
const out = process.argv[2] || 'stop-file';
if (!process.env.CI || !(WIN || (process.platform === 'linux' && process.env.DISPLAY))) { console.log('stop-file: Windows, or Linux under a display, with CI set'); process.exit(0); }
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the sound: each clip, then quiet; the file begins when the microphone opens, and again when it is over ----
const RATE = 16000;
const clip = (name) => vad.readWav(fs.readFileSync(path.join(__dirname, 'fixtures', 'keywords', `lj-${name}.wav`)));
const SAID = [['stop-0', 'stop', 'Stop.'], ['none-0', null, "Don't stop."], ['stop-2', 'stop', 'Cancel.'], ['wait-1', 'wait', 'Hold on.'], ['none-2', null, 'other words'], ['stop-5', 'stop', 'Maya, stop.']];
const GAP_MS = 5000;
let at = 4000;
const parts = [Buffer.alloc(at * 32)];
const plan = SAID.map(([name, means, text]) => {
  const pcm = clip(name);
  let last = 0;
  for (let i = 0; i + 320 <= pcm.length / 2; i += 320) if (vad.rms(pcm, i, i + 320) > 200) last = i + 320;
  const said = { means, text, from: at, wordEnd: at + last / 16 };
  parts.push(pcm, Buffer.alloc(GAP_MS * 32));
  at += pcm.length / 32 + GAP_MS;
  return said;
});
const pcm = Buffer.concat(parts);
const head = Buffer.alloc(44);
head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
const wav = path.resolve(out, 'said.wav');
fs.writeFileSync(wav, Buffer.concat([head, pcm]));

const USER_DATA = path.join((WIN && process.env.APPDATA) || process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), require('../package.json').productName);
const LINK_DIR = path.join(os.homedir(), '.friedliver', 'companion');
const LONG = 'The total of the five prices is four thousand two hundred and ten, and the sheet is saved as costs in your Documents folder. I also set the column to two decimal places, as you asked last time, and the first row stays in view now when you scroll. The old copies are still there in case you want to compare them later, and their names start with the date.';

/** The session shortcut (Ctrl+Alt+F), pressed: it connects her to FriedLiver without her name. */
function press(key) {
  if (WIN) execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);' -Name K -Namespace W; $z = [System.UIntPtr]::Zero; foreach ($k in 17, 18, ${key.toUpperCase().charCodeAt(0)}) { [W.K]::keybd_event($k, 0, 0, $z) }; foreach ($k in ${key.toUpperCase().charCodeAt(0)}, 18, 17) { [W.K]::keybd_event($k, 0, 2, $z) }`]);
  else execFileSync('xdotool', ['key', '--clearmodifiers', `ctrl+alt+${key}`]);
}

(async () => {
  fs.mkdirSync(USER_DATA, { recursive: true });
  // windowsEar: requests through Windows' helper, which hears nothing here. Heard with the app's own microphone (hears-file.js), that
  // one would play the file from its beginning too, and take its first "Stop." for one said later.
  fs.writeFileSync(path.join(USER_DATA, 'settings.json'), JSON.stringify({ windowsEar: true, setupDone: true, wakeWord: false, wakeMuted: false, accurateSpeech: true, hearing: 'fast', speakReplies: true, voice: 'maya', autoUpdate: false }));
  fs.mkdirSync(LINK_DIR, { recursive: true });
  const address = WIN ? `\\\\.\\pipe\\friedliver-voice-${process.pid}-c0ffee` : path.join(LINK_DIR, `voice-${process.pid}.sock`);
  const seen = [];
  let peer = null;
  const say = (o) => peer?.write(`${JSON.stringify({ v: 1, ...o })}\n`);
  const server = net.createServer((s) => {
    s.setEncoding('utf8');
    s.on('error', () => {});
    let buf = '';
    s.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const m = JSON.parse(l);
        seen.push({ at: Date.now(), type: m.type, quiet: m.quiet });
        const quiet = m.quiet ? { quiet: true } : {};
        if (m.type === 'hello') { peer = s; say({ type: 'ready', workspace: 'ci', acks: true, holds: true }); }
        // Something else goes on working: the microphone stays open, so the file goes on where it is.
        if (m.type === 'stop') say({ type: 'stopped', working: true });
        if (m.type === 'hold') say({ type: 'held', on: true, ...quiet });
        if (m.type === 'go') say({ type: 'held', on: false, ...quiet });
      }
    });
  });
  await new Promise((r) => server.listen(address, r));
  fs.writeFileSync(path.join(LINK_DIR, `voice-${process.pid}.json`), JSON.stringify({ version: 1, pid: process.pid, address, token: 'c'.repeat(32), focusedAt: Date.now() }));
  const log = [];
  const app = spawn(require('electron'), ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, COMPANION_DEBUG: '1' } });
  for (const from of [app.stdout, app.stderr]) { from.setEncoding('utf8'); from.on('data', (d) => { for (const l of d.split('\n')) if (l.trim()) log.push({ at: Date.now(), l: l.trim() }); }); }
  const wait = async (f, ms) => { for (const until = Date.now() + ms; Date.now() < until; await sleep(15)) { const v = f(); if (v) return v; } return undefined; };
  const logged = (since, re) => log.find((e) => e.at >= since && re.test(e.l));
  const rows = [];
  const problems = [];
  try {
    await sleep(12_000);
    for (let i = 0; i < 5 && !peer; i++) { press('f'); await wait(() => peer, 8000); }
    if (!peer) throw new Error('the session shortcut did not connect her to FriedLiver');
    // What that press listens to is the file as well: let it end first.
    await wait(() => seen.some((m) => m.type === 'final' || m.type === 'cancel' || m.type === 'stop'), 20_000);
    const ears = () => log.filter((e) => /^microphone \(companion-ears-mic\): (open|closed)/.test(e.l)).at(-1);
    /** Nothing runs and she is silent: the microphone is closed, and has been for a while (opened anew, the file begins again). */
    const settled = async () => {
      say({ type: 'stopped' });
      let since = Date.now();
      return !!(await wait(() => { if (ears() && !/closed$/.test(ears().l)) since = Date.now(); return Date.now() - since > 3500; }, 40_000));
    };
    for (const round of ['a task at work', 'while she speaks']) {
      if (!(await settled())) throw new Error(`${round}: the microphone for these words stayed open with nothing to hear`);
      const began = Date.now();
      say({ type: 'started', agent: 'Claude', text: 'x' });
      const open = await wait(() => logged(began, /^microphone \(companion-ears-mic\): open/), 15_000);
      if (!open) throw new Error(`${round}: the microphone for these words did not open`);
      for (const w of plan) {
        if (round === 'while she speaks') { say({ type: 'said', agent: 'ci', text: LONG }); }
        const from = open.at + w.from;
        await sleep(Math.max(0, open.at + w.wordEnd + GAP_MS - 700 - Date.now()));
        const here = seen.filter((m) => m.at >= from && m.at < from + (w.wordEnd - w.from) + GAP_MS - 800);
        const taken = logged(from, w.means === 'stop' ? /^ears: stop by/ : /^ears: wait by/);
        const asked = here.find((m) => m.type === (w.means === 'stop' ? 'stop' : 'hold') && !m.quiet);
        const first = here.find((m) => m.type === 'hold' || m.type === 'stop');
        // Other words stop nothing. Said while she spoke ("Going on." may still be on her lips), they hold the work and she asks.
        const over = !!logged(from, /^ears: spoken over/);
        const ok = w.means ? !!asked && !!taken && taken.at < from + GAP_MS : !here.some((m) => m.type === 'stop' || (m.type === 'hold' && !m.quiet && round === 'a task at work' && !over));
        const row = { case: round, text: w.text, ok, lineMs: asked && Math.round(asked.at - open.at - w.wordEnd), heldMs: first && Math.round(first.at - open.at - w.wordEnd), app: taken && w.means ? taken.l : undefined, got: here.map((m) => m.type + (m.quiet ? '?' : '')).join(' '), ...(round === 'while she speaks' ? { spoke: !!logged(from - GAP_MS, /^maya: sound on/) } : {}) };
        rows.push(row);
        console.log(JSON.stringify(row));
        if (w.means === 'wait') say({ type: 'held', on: false });
      }
    }
    // The microphone opens as she begins to speak, with nothing of her voice in it, as with headphones: is the first word
    // said over her heard while the echo cancelling still learns the room?
    for (let i = 0; i < 4; i++) {
      if (!(await settled())) break;
      const began = Date.now();
      say({ type: 'said', agent: 'ci', text: LONG });
      const open = await wait(() => logged(began, /^microphone \(companion-ears-mic\): open/), 15_000);
      const from = open && open.at + plan[0].from;
      const spoke = await wait(() => logged(began, /^maya: sound on/), 20_000);
      if (open) await sleep(Math.max(0, open.at + plan[0].wordEnd + 2500 - Date.now()));
      const off = open && log.find((e) => e.at >= from && /^maya: sound off/.test(e.l));
      const row = { case: 'the first word of a new microphone', text: 'Stop.', ok: !!off, silentMs: off && Math.round(off.at - open.at - plan[0].wordEnd), spokeForMs: spoke && open && Math.round(open.at + plan[0].from - spoke.at), got: seen.filter((m) => open && m.at >= from).map((m) => m.type).join(' ') };
      rows.push(row);
      console.log(JSON.stringify(row));
    }
    // Muted with the key: the microphone closes at once, and nothing said then counts.
    say({ type: 'started', agent: 'Claude', text: 'x' });
    await sleep(1500);
    const pressed = Date.now();
    press('m');
    const muted = await wait(() => logged(pressed, /^microphone: muted/), 4000);
    await sleep(12_000);
    const row = { case: 'muted', ok: !!muted && !seen.some((m) => m.at > muted.at + 100 && (m.type === 'stop' || m.type === 'hold')), mutedMs: muted && muted.at - pressed, line: muted && muted.l };
    rows.push(row);
    console.log(JSON.stringify(row));
  } catch (err) {
    problems.push(err.message);
  } finally {
    app.kill();
    server.close();
    fs.writeFileSync(path.join(out, 'stop-file.json'), JSON.stringify(rows, null, 1));
    fs.writeFileSync(path.join(out, 'stop-file.log'), log.map((e) => `${e.at} ${e.l}`).join('\n'));
    for (const f of [address, path.join(LINK_DIR, `voice-${process.pid}.json`)]) { try { fs.unlinkSync(f); } catch { /* gone */ } }
  }
  const bad = rows.filter((r) => !r.ok);
  console.log(`stop-file: ${rows.length - bad.length} of ${rows.length} right`);
  for (const p of problems) console.log(`::error::stop-file: ${p}`);
  for (const r of bad) console.log(`::error::stop-file: ${r.case}: ${r.text || ''} → ${r.got || r.line || 'nothing'}`);
  if (problems.length || bad.length || rows.length < plan.length * 2 + 1) { console.log(log.slice(-40).map((e) => e.l).join('\n')); process.exitCode = 1; }
  process.exit();
})();
