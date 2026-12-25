// "Stop" said over Maya, for real, on Linux and Windows: the real Companion (electron ., under a display) speaks with her own voice
// into a silent sound output whose copy is the microphone, so the microphone hears her as from a loudspeaker; spoken
// clips are played into the same output over her. A stand-in FriedLiver on the voice link starts each answer or task and
// notes when "stop" arrives. Counts are printed, not only passes, and every time is from the end of the word in the clip
// (from when it was given to the player, so the player's own delay counts against her).
//   CI=1 node test/stop-live.js <clips.json> <sink name> <out folder> [turns]
// clips.json: [{ file, kind: 'hey' | 'stop' | 'wait' | 'go' | 'none', text, voice }] (16 kHz mono WAV). It writes the
// Companion's settings and the voice link's folder in this user's home: use a HOME of its own. Windows (CI's runner, whose
// virtual cable's playback is the default output and its recording the default microphone): `windows` for clips.json and
// `-` for the sink; it makes its clips itself.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const vad = require('../src/vad.js');

const WIN = process.platform === 'win32';
const [list, sink, out, turns = '12'] = process.argv.slice(2);
if (!process.env.CI || !(WIN || (process.platform === 'linux' && process.env.DISPLAY))) { console.log('stop-live: Linux under a display, or Windows, with CI set'); process.exit(0); }
/** Windows: the clips of the repository, and Windows' own two voices saying more (System.Speech, into the runner's temp). */
function windowsClips() {
  const dir = path.join(__dirname, 'fixtures', 'keywords');
  const made = [['stop-0', 'stop', 'Stop.'], ['stop-2', 'stop', 'Cancel.'], ['stop-5', 'stop', 'Maya, stop.'], ['wait-1', 'wait', 'Hold on.'], ['none-0', 'none', "Don't stop."]].map(([f, kind, text]) => ({ file: path.join(dir, `lj-${f}.wav`), kind, text, voice: 'lj' }));
  const say = [['hey', 'Hey Maya, open Notepad.'], ['stop', 'Stop.'], ['stop', 'Stop it.'], ['stop', 'Cancel that.'], ['wait', 'Wait.'], ['wait', 'Hold on.'], ['go', 'Go on.'], ['none', 'The stop button is red.']];
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-live-'));
  const jobs = ['Microsoft David Desktop', 'Microsoft Zira Desktop'].flatMap((voice, v) => say.map(([kind, text], i) => ({ kind, text, voice, file: path.join(temp, `${v}-${i}.wav`) })));
  fs.writeFileSync(path.join(temp, 'jobs.json'), JSON.stringify(jobs));
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($j in (Get-Content -Raw $env:JOBS | ConvertFrom-Json)) { $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice($j.voice); $s.SetOutputToWaveFile($j.file, $f); $s.Speak($j.text); $s.Dispose() }`], { env: { ...process.env, JOBS: path.join(temp, 'jobs.json') }, stdio: 'inherit' });
  return [...jobs, ...made];
}
const clips = list === 'windows' ? windowsClips() : JSON.parse(fs.readFileSync(list, 'utf8'));
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER_DATA = path.join((WIN && process.env.APPDATA) || process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), require('../package.json').productName);
const LINK_DIR = path.join(os.homedir(), '.friedliver', 'companion');

/** Long answers with none of the words in them, and one that is full of them. */
const LONG = ['The total of the five prices is four thousand two hundred and ten, and the sheet is saved as costs in your Documents folder. I also set the column to two decimal places, as you asked last time, and the first row stays in view now when you scroll.',
  'The first file has twelve rows and the second one has forty, so it took a little longer than before. Both are in the folder on your desktop, the names start with the date, and the old copies are still there in case you want to compare them later.'];
const WORDY = [
  'Say stop to end it, or wait to hold it. Stop. Wait. Cancel. Those are the words I listen for while I talk.',
  'I could stop here, or go on with the second file. Say cancel if you do not want that.',
  'Stop. That is what the red button says. The other one says cancel, and it waits for you.',
  'I had to wait for the window, then the upload stopped twice. Hold on, it is done now.',
  'Wait. The bus stop is on the second page, not on the first. Never mind, I found it.',
]; // she says them herself, alone and in sentences

/** Where the speech ends in a clip, in ms. */
function speechEnd(file) {
  const pcm = vad.readWav(fs.readFileSync(file));
  let last = 0;
  for (let i = 0; i + 320 <= pcm.length / 2; i += 320) if (vad.rms(pcm, i, i + 320) > 200) last = i + 320;
  return last / 16;
}

/** And where it starts. */
function speechStart(file) {
  const pcm = vad.readWav(fs.readFileSync(file));
  for (let i = 0; i + 320 <= pcm.length / 2; i += 320) if (vad.rms(pcm, i, i + 320) > 200) return i / 16;
  return 0;
}

(async () => {
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(path.join(USER_DATA, 'settings.json'), JSON.stringify({ setupDone: true, wakeWord: true, wakeMuted: false, wakeSensitivity: 'high', accurateSpeech: true, hearing: 'fast', speakReplies: true, voice: 'maya', autoUpdate: false }));
  fs.mkdirSync(LINK_DIR, { recursive: true });
  const address = WIN ? `\\\\.\\pipe\\stop-live-${process.pid}` : path.join(LINK_DIR, `voice-${process.pid}.sock`);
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
        seen.push({ at: Date.now(), ...m, token: undefined });
        if (m.type === 'hello') { peer = s; say({ type: 'ready', workspace: 'ci', acks: true, holds: true }); }
        if (m.type === 'stop') say({ type: 'stopped' });
        if (m.type === 'hold') say({ type: 'held', on: true });
        if (m.type === 'go') say({ type: 'held', on: false });
      }
    });
  });
  await new Promise((r) => server.listen(address, r));
  fs.writeFileSync(path.join(LINK_DIR, `voice-${process.pid}.json`), JSON.stringify({ version: 1, pid: process.pid, address, token: 'c'.repeat(32), focusedAt: Date.now() }));

  const log = [];
  const app = spawn(require('electron'), ['.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, COMPANION_DEBUG: '1' } });
  for (const from of [app.stdout, app.stderr]) { from.setEncoding('utf8'); from.on('data', (d) => { for (const l of d.split('\n')) if (l.trim()) log.push({ at: Date.now(), l }); }); }
  /** Windows: one player for all, so that a clip begins when it is asked for and not when PowerShell has started. */
  let player = null;
  if (WIN) {
    player = spawn('powershell', ['-NoProfile', '-Command', "while ($l = [Console]::In.ReadLine()) { $p = New-Object System.Media.SoundPlayer $l; $p.Load(); [Console]::Out.WriteLine('begins'); $p.PlaySync(); [Console]::Out.WriteLine('over') }"], { stdio: ['pipe', 'pipe', 'inherit'] });
    player.stdout.setEncoding('utf8');
  }
  /** Plays a clip; `wordEnd`: when its last word ended, by this clock, counted from when it was given to the player. */
  const play = async (c) => {
    if (!WIN) { const now = Date.now(); const p = spawn('paplay', [`--device=${sink}`, c.file]); return { began: now + speechStart(c.file), wordEnd: now + speechEnd(c.file), over: new Promise((r) => p.on('exit', r)) }; }
    let over;
    const done = new Promise((r) => { over = r; });
    const now = await new Promise((r) => {
      const hear = (d) => { if (/begins/.test(d)) r(Date.now()); if (/over/.test(d)) { player.stdout.off('data', hear); over(); } };
      player.stdout.on('data', hear);
      player.stdin.write(`${c.file}\n`);
    });
    return { began: now + speechStart(c.file), wordEnd: now + speechEnd(c.file), over: done };
  };
  const since = (at, type) => seen.find((m) => m.at >= at && m.type === type);
  const logged = (at, re) => log.find((e) => e.at >= at && re.test(e.l));
  const wait = async (f, ms) => { for (const until = Date.now() + ms; Date.now() < until; await sleep(15)) { const v = f(); if (v) return v; } return undefined; };
  const of = (kind) => clips.filter((c) => c.kind === kind);
  const rows = [];
  const row = (r) => { rows.push(r); console.log(JSON.stringify(r)); };
  const quietNow = async () => { say({ type: 'stopped' }); await sleep(2600); };
  try {
    await sleep(12_000);
    for (const c of [...of('hey'), ...of('hey')]) { if (peer) break; await play(c); await wait(() => peer, 12_000); }
    if (!peer) throw new Error('she was not woken: nothing connected');
    await wait(() => seen.some((m) => m.type === 'final'), 12_000);
    await quietNow();
    const n = Number(turns);
    const parts = new Set((process.env.PARTS || 'over,her,others,work').split(','));
    let k = 0;
    const began = async (text) => {
      const at = Date.now();
      say({ type: 'said', agent: 'ci', text });
      return wait(() => logged(at, /^maya: sound on/), 15_000);
    };
    // 1. "Stop", "cancel" and "wait" over her, in turn by every voice; a task runs too. held: when FriedLiver was told to
    // begin no further step (its "hold", or the stop itself); taken: when the word was known for what it is.
    const said = [...of('stop'), ...of('wait')];
    const word = async (name, c, p, from) => {
      const kind = c.kind;
      const known = await wait(() => logged(from, kind === 'stop' ? /^ears: stop by/ : /^ears: wait by/), 6000);
      if (kind === 'stop') await wait(() => since(from, 'stop'), 400);
      const first = seen.find((m) => m.at >= from && (m.type === 'hold' || m.type === 'stop'));
      const stop = since(from, 'stop');
      const let_ = since(from, 'go');
      const paused = log.find((e) => e.at >= from && /^maya: sound off/.test(e.l));
      return { case: name, voice: c.voice, text: c.text, ok: !!known && !let_ && (kind === 'stop' ? !!stop : !!first && !stop), heldMs: first && first.at - p.wordEnd, takenMs: known && (kind === 'stop' && stop ? stop.at : known.at) - p.wordEnd, by: known && / by (\w+)/.exec(known.l)[1], ...(let_ ? { let: true } : {}), silentMs: paused && paused.at - p.wordEnd };
    };
    for (let i = 0; parts.has('over') && i < n; i++) {
      const c = said[(i * 5) % said.length];
      say({ type: 'started', agent: 'Claude', text: 'x' });
      await sleep(300);
      const asked = Date.now();
      if (!(await began(LONG[i % LONG.length]))) { row({ case: 'over her', error: 'she did not speak' }); continue; }
      const beganMs = Date.now() - asked;
      await sleep(1000 + 130 * (k++ % 7));
      const from = Date.now();
      const p = await play(c);
      row({ ...(await word('over her', c, p, from)), beganMs });
      await p.over;
      await quietNow();
    }
    // 2. Nobody speaks but her, her words full of "stop" and "wait".
    const answers = Number(process.env.ANSWERS || Math.max(4, n / 3));
    for (let i = 0; parts.has('her') && i < answers; i++) {
      say({ type: 'started', agent: 'Claude', text: 'x' });
      await sleep(300);
      const at = Date.now();
      const text = i % 6 === 5 ? LONG[0] : WORDY[i % 6];
      await began(text);
      const end = await wait(() => logged(at, /^maya: said in full/), 30_000);
      row({ case: i % 6 === 5 ? 'only her' : 'only her, saying the words', text: text.slice(0, 30), ok: !!end && !since(at, 'stop') && !since(at, 'hold'), stopped: !!since(at, 'stop'), held: !!since(at, 'hold'), pauses: log.filter((e) => e.at >= at && /^maya: sound off/.test(e.l)).length });
      await quietNow();
    }
    // 3. Sentences that only hold the words, over her.
    for (let i = 0; parts.has('others') && i < n; i++) {
      const others = of('none').filter((x) => !/^(stop|cancel|wait|hold)/i.test(x.text));
      const c = others[(i * 13 + 1) % others.length];
      say({ type: 'started', agent: 'Claude', text: 'x' });
      await sleep(300);
      const at = Date.now();
      await began(LONG[i % LONG.length]);
      await sleep(1500);
      const p = await play(c);
      await p.over;
      await sleep(4500);
      const off = log.find((e) => e.at >= p.began - 50 && /^maya: sound off/.test(e.l));
      // Silent; the work held and staying so until she is told (she asks); and nothing sent on: it was not said to her by name.
      row({ case: 'other words over her', voice: c.voice, text: c.text, ok: !!off && !since(at, 'stop') && !!since(at, 'hold') && !since(at, 'go') && !seen.some((m) => m.at >= at && m.type === 'final' && m.text), held: !!since(at, 'hold'), asked: !!off && log.some((e) => e.at > off.at + 200 && /^maya: sound on/.test(e.l)), fromVoiceMs: off && off.at - p.began, sent: seen.filter((m) => m.at >= at && m.type === 'final' && m.text).map((m) => m.text) });
      await quietNow();
    }
    // 4. A task at work, nobody talking: the words; and after a wait, "go on".
    for (let i = 0; parts.has('work') && i < n; i++) {
      say({ type: 'started', agent: '', text: 'x' });
      await sleep(3500);
      const c = said[(i * 11 + 3) % said.length]; // (not a multiple of 7: that many clips each voice has)
      const from = Date.now();
      const p = await play(c);
      const r = await word('a task at work', c, p, from);
      if (c.kind === 'wait' && r.ok) { await sleep(3500); const g = of('go')[(i * 3) % of('go').length]; const q = await play(g); const on = await wait(() => since(q.wordEnd - 400, 'go'), 4000); r.go = !!on; r.goMs = on && on.at - q.wordEnd; r.goVoice = g.voice; }
      row(r);
      await quietNow();
    }
    // 5. Muted with the key: how soon the microphone for these words is closed, and that they do nothing then.
    if (process.env.MUTE_KEY) {
      say({ type: 'started', agent: '', text: 'x' });
      await sleep(3000);
      const at = Date.now();
      if (WIN) execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);' -Name K -Namespace W; $z = [System.UIntPtr]::Zero; foreach ($k in 17, 18, 77) { [W.K]::keybd_event($k, 0, 0, $z) }; foreach ($k in 77, 18, 17) { [W.K]::keybd_event($k, 0, 2, $z) }`]);
      else spawn('xdotool', ['key', '--clearmodifiers', 'ctrl+alt+m']);
      const off = await wait(() => logged(at, /^microphone: muted/), 4000);
      const from = Date.now();
      const p = await play(of('stop')[0]);
      await sleep(4000);
      await p.over;
      row({ case: 'muted', ok: !!off && !since(from, 'stop') && !since(from, 'hold') && !logged(from, /^ears: /), mutedMs: off && off.at - at, line: off && off.l });
    }
  } finally {
    player?.kill();
    app.kill();
    server.close();
    fs.writeFileSync(path.join(out, 'stop-live.json'), JSON.stringify(rows, null, 1));
    fs.writeFileSync(path.join(out, 'stop-live.log'), log.map((e) => `${e.at} ${e.l}`).join('\n'));
    for (const f of [address, path.join(LINK_DIR, `voice-${process.pid}.json`)]) { try { fs.unlinkSync(f); } catch { /* gone */ } }
  }
  const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)];
  for (const name of [...new Set(rows.map((r) => r.case))]) {
    const some = rows.filter((r) => r.case === name);
    const times = (f) => { const a = some.map((r) => r[f]).filter(Number.isFinite); return a.length ? `, ${f} p50 ${pct(a, 0.5)} p95 ${pct(a, 0.95)} max ${Math.max(...a)}` : ''; };
    console.log(`${name}: ${some.filter((r) => r.ok).length}/${some.length}${times('beganMs')}${times('silentMs')}${times('heldMs')}${times('takenMs')}${times('goMs')}`);
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
