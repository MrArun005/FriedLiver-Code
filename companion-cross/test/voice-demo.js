// The voice test demo: voices from outside this machine, through the same code the app hears with, in a page that
// opens in a new window. Windows only (System.Speech finds the wake word).
//   1. Real people talking (CMU ARCTIC: 7 speakers, US, Scottish, Canadian and Indian English; free for any use, see
//      http://festvox.org/cmu_arctic/): half a minute each must not wake it, with and without Fewer False Wakes, and
//      whisper must hear their sentences (word error rate against what they read).
//   2. A neural voice from the internet (Piper en_US-ljspeech-high, public domain: the voice bench's clips, downloaded
//      from its last green run with gh): "Hey Fox. <request>" wakes it and whisper hears the request.
//   3. Windows' own voices: "Hey Jarvis, <command>": the timer, the music and the shelf come out as the commands the
//      Companion does itself, other requests go to the agent; and a person talking, then calling it.
// whisper-cli: where the app looks (vendor/whisper after scripts/build-whisper.sh) or COMPANION_WHISPER_BIN, e.g. the
// one in the released app's resources/whisper. Without it the whisper columns say "not checked".
//   node test/voice-demo.js [--no-open] [--out <folder>]
const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const voiceWin = require('../src/voice-win.js');
const whisper = require('../src/whisper.js');
const vad = require('../src/vad.js');
const wake = require('../src/wake.js');
const wakeControls = require('../src/wake-controls.js');
const ownCommands = require('../src/own-commands.js');

if (process.platform !== 'win32') { console.log('voice-demo: Windows only'); process.exit(0); }

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const cache = path.join(os.tmpdir(), 'friedliver-voice-demo');
const out = path.resolve(opt('--out') || fs.mkdtempSync(path.join(os.tmpdir(), 'voice-demo-')));
const audioDir = path.join(out, 'audio');
fs.mkdirSync(audioDir, { recursive: true });
fs.mkdirSync(cache, { recursive: true });

const ARCTIC = 'http://festvox.org/cmu_arctic/cmu_arctic';
const SPEAKERS = [
  { id: 'ksp', who: 'Indian English, man' },
  { id: 'slt', who: 'US English, woman' },
  { id: 'bdl', who: 'US English, man' },
  { id: 'clb', who: 'US English, woman' },
  { id: 'rms', who: 'US English, man' },
  { id: 'awb', who: 'Scottish English, man' },
  { id: 'jmk', who: 'Canadian English, man' },
];
const LINES = ['a0001', 'a0002', 'a0003', 'a0004', 'a0005', 'a0006'];
const PINS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'voice-demo.pins.json'), 'utf8'));
const NAME = 'Jarvis';
// The ARCTIC prompts (etc/txt.done.data), the same for every speaker.
const READ = {
  a0001: 'Author of the danger trail, Philip Steels, etc.',
  a0002: 'Not at this particular case, Tom, apologized Whittemore.',
  a0003: 'For the twentieth time that evening the two men shook hands.',
  a0004: "Lord, but I'm glad to see you again, Phil.",
  a0005: 'Will we ever forget it.',
  a0006: "God bless 'em, I hope I'll go on seeing them forever.",
};
const COMMANDS = [
  { said: 'Hey Jarvis, set a timer for five minutes.', want: { kind: 'timer', minutes: 5 } },
  { said: 'Hey Jarvis, pause the music.', want: { kind: 'media', action: 'pause' } },
  { said: 'Hey Jarvis, next song.', want: { kind: 'media', action: 'next' } },
  { said: 'Hey Jarvis, cancel the timer.', want: { kind: 'cancel-timer' } },
  { said: 'Hey Jarvis, clear the shelf.', want: { kind: 'clear-shelf' } },
  { said: 'Hey Jarvis, open Notepad and type hello.', want: { agent: 'open Notepad and type hello' } },
];

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ms = (t0) => Date.now() - t0;
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const silence = (seconds) => Buffer.alloc(Math.round(seconds * vad.RATE) * 2);
const keep = (name, pcm) => { const f = path.join(audioDir, name); fs.writeFileSync(f, whisper.wav(pcm)); return f; };
const ps = (script, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...process.env, ...env }, encoding: 'utf8' });

async function fetchPinned(name, url) {
  const file = path.join(cache, name);
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === PINS[name]) return file;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = Buffer.from(await res.arrayBuffer());
      if (sha256(body) !== PINS[name]) throw new Error(`${name} does not match its pinned SHA-256`);
      fs.writeFileSync(file, body);
      return file;
    } catch (e) {
      if (attempt >= 3) throw e;
      await sleep(1000 * attempt);
    }
  }
}

/** The voice bench's Piper clips from its last green run, or null and why not. */
function piperClips() {
  const dir = path.join(cache, 'piper');
  if (fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith('.wav'))) return { dir };
  try {
    const repo = path.join(__dirname, '..', '..');
    const run = execFileSync('gh', ['run', 'list', '--workflow', 'voice-bench.yml', '--status', 'success', '--limit', '1', '--json', 'databaseId', '--jq', '.[0].databaseId'], { cwd: repo, encoding: 'utf8' }).trim();
    if (!/^\d+$/.test(run)) return { why: 'no green voice bench run to take the clips from' };
    execFileSync('gh', ['run', 'download', run, '-n', 'bench-voices', '-D', dir], { cwd: repo, stdio: 'ignore' });
    return { dir, run };
  } catch (e) {
    return { why: `could not download the clips with gh (${String(e.message).split('\n')[0].slice(0, 160)})` };
  }
}

/** Windows speaks it, as the named voice, into a WAV; its 16 kHz samples. */
function speak(voiceName, said) {
  const f = path.join(cache, `say-${sha256(voiceName + said).slice(0, 12)}.wav`);
  if (!fs.existsSync(f)) {
    ps(String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice($env:VOICE_NAME)
$s.Rate = -1
$s.SetOutputToWaveFile($env:VOICE_WAV)
$s.Speak($env:VOICE_SAID)
$s.Dispose()`, { VOICE_NAME: voiceName, VOICE_WAV: f, VOICE_SAID: said });
  }
  return vad.readWav(fs.readFileSync(f));
}

function windowsVoices() {
  return ps('Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like "en-*" } | ForEach-Object { $_.VoiceInfo.Name }')
    .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/** As the app takes a wake: the helper's event, then the same match and threshold main.js applies. */
async function wakeAt(file, names, strict) {
  const t0 = Date.now();
  const r = await voiceWin.wakeFile(file, names, 120_000, false, strict);
  const heard = r.wake ? wake.matchWakeAny(r.heard, names, false) : null;
  const took = heard && wakeControls.wakePasses('normal', r.confidence);
  return { ...r, took: !!took, ms: ms(t0) };
}

/** What whisper hears after the wake word, through the app's endpointing. */
async function afterWake(file, endMs, names, w) {
  if (!w.bin) return null;
  const cut = voiceWin.trimWave(file, path.join(cache, 'cut.wav'), endMs);
  const pcm = cut && vad.readWav(fs.readFileSync(cut));
  if (!pcm) return { text: '', error: 'could not cut the file' };
  return voiceWin.replay(pcm, { bin: w.bin, model: w.model, names });
}

const cleanWords = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').trim();
const wer = (said, heard) => whisper.wordErrorRate(cleanWords(said), cleanWords(heard));
const what = (cmd) => !cmd ? 'nothing' : cmd.kind === 'timer' ? `timer, ${cmd.minutes} min` : cmd.kind === 'media' ? `music: ${cmd.action}` : cmd.kind;

(async () => {
  const started = Date.now();
  const log = (s) => console.log(`voice-demo: ${s}`);
  voiceWin.prepare(path.join(cache, 'helper'));

  // whisper: the binary where the app looks, and the model as the app downloads it.
  const w = { bin: whisper.findBinary() };
  if (w.bin) {
    const dir = path.join(cache, 'whisper');
    w.model = (await whisper.modelReady(dir)) ? whisper.modelPath(dir) : await whisper.download(dir);
    log(`whisper-cli ${w.bin}, model ${whisper.DEFAULT_MODEL}`);
  } else log('whisper-cli not found: set COMPANION_WHISPER_BIN; the whisper columns say "not checked"');

  const sections = [];

  // ---- 1. real people ----
  const people = { id: 'people', title: 'Real people talking', source: 'CMU ARCTIC (Carnegie Mellon University), festvox.org: free for any use, authors credited', rows: [], hear: [] };
  for (const sp of SPEAKERS) {
    const pcms = [];
    for (const line of LINES) {
      const name = `${sp.id}_${line}.wav`;
      const file = await fetchPinned(name, `${ARCTIC}/cmu_us_${sp.id}_arctic/wav/arctic_${line}.wav`);
      const pcm = vad.readWav(fs.readFileSync(file));
      pcms.push(pcm, silence(0.35));
      if (w.bin) {
        const r = await whisper.transcribe(pcm, { bin: w.bin, model: w.model, promptText: whisper.prompt([NAME]) });
        people.hear.push({ speaker: sp, line, said: READ[line], heard: r.text, wer: wer(READ[line], r.text), ms: r.ms, audio: path.basename(keep(`${sp.id}-${line}.wav`, pcm)) });
      }
    }
    const talk = keep(`${sp.id}-talking.wav`, Buffer.concat(pcms));
    const seconds = Buffer.concat(pcms).length / 2 / vad.RATE;
    for (const strict of [false, true]) {
      const r = await wakeAt(talk, [NAME], strict);
      people.rows.push({ speaker: sp, strict, seconds, audio: path.basename(talk), woke: r.took, heard: r.wake ? `${r.heard} (${Math.round((r.confidence || 0) * 100)}%)` : '', error: r.error, ms: r.ms, pass: !r.took && !r.error });
      log(`${sp.id} ${strict ? 'strict' : 'normal'}: ${r.took ? `WOKE on "${r.heard}"` : 'no wake'}${r.error ? ` (${r.error})` : ''}`);
    }
  }
  sections.push(people);

  // ---- 2. the neural voice ----
  const piper = { id: 'piper', title: 'A neural voice from the internet', source: 'Piper en_US-ljspeech-high (public domain), the voice bench’s clips', rows: [] };
  const clips = piperClips();
  if (clips.dir) {
    const said = Object.fromEntries(fs.readFileSync(path.join(__dirname, 'fixtures', 'voice-bench.said.txt'), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')));
    for (const f of fs.readdirSync(clips.dir).filter((x) => x.endsWith('.wav')).sort()) {
      const id = f.replace(/\.wav$/, '');
      const sentence = said[id.replace(/-again$/, '')];
      if (!sentence) continue;
      const want = sentence.replace(/^Hey Fox\.\s*/, '');
      const pcm = vad.readWav(fs.readFileSync(path.join(clips.dir, f)));
      const file = keep(`piper-${id}.wav`, pcm);
      const r = await wakeAt(file, ['Fox'], false);
      const st = await wakeAt(file, ['Fox'], true);
      const h = r.took ? await afterWake(file, r.endMs, ['Fox'], w) : null;
      const e = h ? wer(want, h.text) : null;
      piper.rows.push({ id, said: sentence, strictWoke: st.took, audio: path.basename(file), woke: r.took, confidence: r.confidence, heard: h ? h.text : '', wer: e, latencyMs: h && h.latencyMs, does: h ? what(ownCommands.ownCommand(h.text)) : '', pass: r.took && (h ? e <= 0.25 : true) });
      log(`piper ${id}: ${r.took ? 'woke' : 'MISSED'}${h ? `, heard "${h.text}"` : ''}`);
    }
  } else piper.skipped = clips.why;
  sections.push(piper);

  // ---- 3. Windows' voices: the commands, and talking then calling ----
  const cmds = { id: 'commands', title: 'Commands, start to finish', source: 'Windows’ own voices (System.Speech); the talking is ARCTIC’s', rows: [] };
  const voices = windowsVoices();
  const cases = [];
  for (const v of voices) for (const c of COMMANDS) cases.push({ voice: v, said: c.said, want: c.want, pcm: speak(v, c.said) });
  if (voices.length) {
    const call = { said: 'Hey Jarvis, set a timer for ten minutes.', want: { kind: 'timer', minutes: 10 } };
    for (const sp of ['ksp', 'slt']) {
      const talk = vad.readWav(fs.readFileSync(path.join(cache, `${sp}_a0004.wav`)));
      cases.push({ voice: `${sp} talks, then ${voices[0]} calls`, said: `${READ.a0004} … ${call.said}`, want: call.want, pcm: Buffer.concat([silence(0.4), talk, silence(0.8), speak(voices[0], call.said), silence(0.6)]) });
    }
  }
  for (const [i, c] of cases.entries()) {
    const file = keep(`cmd-${i + 1}.wav`, Buffer.concat([silence(0.5), c.pcm, silence(0.6)]));
    const r = await wakeAt(file, [NAME], false);
    const st = await wakeAt(file, [NAME], true);
    const h = r.took ? await afterWake(file, r.endMs, [NAME], w) : null;
    const got = h ? ownCommands.ownCommand(h.text) : null;
    const pass = r.took && (!h || (c.want.agent ? !got && wer(c.want.agent, h.text) <= 0.25 : JSON.stringify(got) === JSON.stringify(c.want)));
    cmds.rows.push({ voice: c.voice, said: c.said, strictWoke: st.took, audio: path.basename(file), woke: r.took, confidence: r.confidence, heard: h ? h.text : '', want: c.want.agent ? `to the agent: “${c.want.agent}”` : what(c.want), does: h ? (got ? what(got) : `to the agent: “${h.text}”`) : '', latencyMs: h && h.latencyMs, pass });
    log(`${c.voice}: "${c.said}" ${r.took ? 'woke' : 'MISSED'}${h ? ` → ${got ? what(got) : 'agent'}` : ''}`);
  }
  if (!voices.length) cmds.skipped = 'no English Windows voice installed';
  sections.push(cmds);

  const page = path.join(out, 'index.html');
  fs.writeFileSync(page, render(sections, { whisper: w.bin ? whisper.DEFAULT_MODEL : null, seconds: Math.round(ms(started) / 1000), when: new Date().toISOString() }));
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(sections, null, 1));
  log(`done in ${Math.round(ms(started) / 1000)} s: ${page}`);
  if (!argv.includes('--no-open')) spawn('cmd.exe', ['/c', 'start', '""', page], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
})().catch((e) => { console.error(`voice-demo: ${e.stack || e}`); process.exit(1); });

// ---------------------------------------------------------------- the page

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const secs = (n) => (n == null ? '—' : `${(n / 1000).toFixed(1)} s`);
const mark = (pass) => `<span class="v ${pass ? 'ok' : 'bad'}">${pass ? 'pass' : 'fail'}</span>`;
const play = (a) => `<button class="play" type="button" data-src="audio/${esc(a)}" aria-label="Play ${esc(a)}">▶</button>`;

function render(sections, meta) {
  const [people, piper, cmds] = sections;
  const falseWakes = people.rows.filter((r) => r.woke).length;
  const byWho = {};
  for (const h of people.hear) (byWho[h.speaker.id] ||= { sp: h.speaker, w: [] }).w.push(h.wer);
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const allWer = people.hear.length ? avg(people.hear.map((h) => h.wer)) : null;
  const piperOk = piper.rows.filter((r) => r.pass).length;
  const cmdOk = cmds.rows.filter((r) => r.pass).length;
  const lat = [...piper.rows, ...cmds.rows].map((r) => r.latencyMs).filter((x) => x != null).sort((a, b) => a - b);
  const median = lat.length ? lat[Math.floor((lat.length - 1) / 2)] : null;
  const calls = [...piper.rows, ...cmds.rows];
  const strictOk = calls.filter((r) => r.strictWoke).length;
  const total = people.rows.length + piper.rows.length + cmds.rows.length;
  const passed = people.rows.filter((r) => r.pass).length + piperOk + cmdOk;

  const tiles = [
    ['False wakes', `${falseWakes} / ${people.rows.length}`, `${people.rows.length / 2} people, ${Math.round(people.rows.reduce((a, r) => a + r.seconds, 0) / 2)} s of talk, both modes`, falseWakes === 0],
    ['Words whisper missed', meta.whisper ? pct(allWer) : 'not checked', meta.whisper ? `real people, ${people.hear.length} sentences` : 'whisper-cli not found', allWer != null && allWer <= 0.25],
    ['Neural voice', piper.skipped ? 'skipped' : `${piperOk} / ${piper.rows.length}`, piper.skipped || 'woke, then heard the request', !piper.skipped && piperOk === piper.rows.length],
    ['Commands', `${cmdOk} / ${cmds.rows.length}`, 'woke, heard, did the right thing', cmdOk === cmds.rows.length],
    ['Fewer False Wakes still wakes', `${strictOk} / ${calls.length}`, 'every “Hey …” clip, strict mode on', calls.length > 0 && strictOk === calls.length],
    ['Words after you stop', secs(median), 'median, wake word to text', median != null && median <= 1500],
  ];

  const nav = [['summary', 'Summary'], ['people', 'Real people'], ['understanding', 'Understanding them'], ['piper', 'Neural voice'], ['commands', 'Commands'], ['how', 'How it ran']];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Companion voice test demo</title>
<style>
:root {
  --bg: #f4f1ea; --panel: #fffdf8; --ink: #1f1a14; --muted: #6d6458; --line: #e2dbcd; --accent: #b4441c;
  --accent-soft: #f6e2d6; --ok: #1f7a4d; --ok-soft: #dcf1e5; --bad: #b3261e; --bad-soft: #f9dedb; --focus: #2c5fd4;
  --shadow: 0 1px 0 rgba(31, 26, 20, .04), 0 6px 18px -10px rgba(31, 26, 20, .25);
  --sans: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
  --display: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif;
  --mono: "Cascadia Code", "Cascadia Mono", Consolas, monospace;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #16130f; --panel: #1f1b16; --ink: #f1ebe0; --muted: #a89d8d; --line: #342d25; --accent: #f08a5d;
    --accent-soft: #3a2419; --ok: #5fd09a; --ok-soft: #173327; --bad: #ff8a80; --bad-soft: #3d1c19; --focus: #8fb0ff;
    --shadow: 0 1px 0 rgba(0, 0, 0, .3), 0 8px 22px -12px rgba(0, 0, 0, .7); color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --bg: #16130f; --panel: #1f1b16; --ink: #f1ebe0; --muted: #a89d8d; --line: #342d25; --accent: #f08a5d;
  --accent-soft: #3a2419; --ok: #5fd09a; --ok-soft: #173327; --bad: #ff8a80; --bad-soft: #3d1c19; --focus: #8fb0ff;
  --shadow: 0 1px 0 rgba(0, 0, 0, .3), 0 8px 22px -12px rgba(0, 0, 0, .7); color-scheme: dark;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 76px; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 var(--sans); display: grid; grid-template-columns: 232px minmax(0, 1fr); min-height: 100vh; }
a { color: inherit; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
nav { position: sticky; top: 0; height: 100vh; padding: 22px 16px; border-right: 1px solid var(--line); display: flex; flex-direction: column; gap: 4px; }
nav .brand { font: 600 13px/1.2 var(--display); letter-spacing: .08em; text-transform: uppercase; color: var(--accent); margin: 0 10px 18px; }
nav a { text-decoration: none; padding: 8px 10px; border-radius: 8px; color: var(--muted); border-left: 3px solid transparent; }
nav a:hover { background: var(--panel); color: var(--ink); }
nav a.on { color: var(--ink); background: var(--panel); border-left-color: var(--accent); box-shadow: var(--shadow); }
nav .foot { margin-top: auto; display: grid; gap: 8px; }
main { min-width: 0; }
.bar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 14px; padding: 12px 32px; background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
.bar h1 { font: 600 17px/1.2 var(--display); margin: 0; }
.bar .grow { flex: 1; }
.meter { width: 180px; height: 8px; border-radius: 99px; background: var(--line); overflow: hidden; }
.meter i { display: block; height: 100%; background: var(--ok); }
.pill { font: 600 12px/1 var(--mono); padding: 6px 9px; border-radius: 99px; background: var(--panel); border: 1px solid var(--line); }
button, .btn { font: inherit; color: inherit; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; cursor: pointer; }
button:hover { border-color: var(--accent); }
button[aria-pressed="true"] { background: var(--accent-soft); border-color: var(--accent); }
section { padding: 28px 32px 8px; }
h2 { font: 600 24px/1.2 var(--display); margin: 0 0 6px; }
h2 small { font: 500 13px var(--sans); color: var(--muted); margin-left: 8px; }
p, ul { max-width: 74ch; color: var(--muted); margin: 0 0 16px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; }
.tile { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px; box-shadow: var(--shadow); border-top: 4px solid var(--bad); }
.tile.good { border-top-color: var(--ok); }
.tile b { display: block; font: 650 30px/1.1 var(--display); margin: 6px 0 4px; }
.tile span { font-size: 13px; color: var(--muted); }
.tile em { font: 600 12px var(--sans); font-style: normal; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; box-shadow: var(--shadow); }
.card h3 { margin: 0 0 2px; font: 600 15px var(--display); }
.card .sub { font-size: 13px; color: var(--muted); margin-bottom: 10px; }
.wer { display: flex; align-items: center; gap: 10px; font: 600 13px var(--mono); }
.wer .track { flex: 1; height: 8px; background: var(--line); border-radius: 99px; overflow: hidden; }
.wer .track i { display: block; height: 100%; background: var(--accent); }
table { width: 100%; border-collapse: separate; border-spacing: 0; background: var(--panel); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow); }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--line); vertical-align: top; font-size: 14px; }
th { font: 600 12px var(--sans); letter-spacing: .04em; text-transform: uppercase; color: var(--muted); background: color-mix(in srgb, var(--panel) 70%, var(--bg)); }
tr:last-child td { border-bottom: 0; }
td.q { font-family: var(--mono); font-size: 13px; }
.v { font: 700 11px/1 var(--mono); text-transform: uppercase; padding: 5px 8px; border-radius: 99px; }
.v.ok { color: var(--ok); background: var(--ok-soft); }
.v.bad { color: var(--bad); background: var(--bad-soft); }
.play { width: 34px; height: 34px; border-radius: 50%; padding: 0; display: inline-grid; place-items: center; font-size: 12px; }
.play.on { background: var(--accent); border-color: var(--accent); color: #fff; }
.skip { padding: 14px 16px; border: 1px dashed var(--line); border-radius: 12px; color: var(--muted); }
body.fails-only tr.passed { display: none; }
code { font-family: var(--mono); font-size: 13px; background: var(--panel); border: 1px solid var(--line); padding: 1px 5px; border-radius: 5px; }
@media (max-width: 860px) { body { grid-template-columns: 1fr; } nav { display: none; } .bar, section { padding-left: 16px; padding-right: 16px; } }
</style>
</head>
<body>
<nav aria-label="Sections">
  <div class="brand">Companion · voice demo</div>
  ${nav.map(([id, label]) => `<a href="#${id}" data-spy="${id}">${label}</a>`).join('\n  ')}
  <div class="foot">
    <button type="button" id="fails" aria-pressed="false">Show only failures</button>
    <button type="button" id="theme">Theme: system</button>
  </div>
</nav>
<main>
  <div class="bar" role="status">
    <h1>Voice test demo</h1>
    <span class="pill">${passed} / ${total} passed</span>
    <div class="meter" aria-hidden="true"><i style="width:${total ? Math.round((passed / total) * 100) : 0}%"></i></div>
    <span class="grow"></span>
    <span class="pill" id="now">nothing playing</span>
  </div>

  <section id="summary">
    <h2>Summary <small>${esc(meta.when.replace('T', ' ').slice(0, 16))} UTC · ${meta.seconds} s · whisper ${esc(meta.whisper || 'not found')}</small></h2>
    <p>Voices from outside this machine, played into the same code the Companion listens with: the wake word's recognizer, the endpointing and whisper, then the parser that decides what it does itself. Press ▶ on any row to hear what it heard.</p>
    <div class="tiles">
      ${tiles.map(([t, big, sub, good]) => `<div class="tile${good ? ' good' : ''}"><em>${esc(t)}</em><b>${esc(big)}</b><span>${esc(sub)}</span></div>`).join('\n      ')}
    </div>
  </section>

  <section id="people">
    <h2>Real people talking <small>must not wake it</small></h2>
    <p>Each speaker reads six sentences, one after another, with “${NAME}” as the name. Normal is the default; strict is Fewer False Wakes (beta). ${esc(people.source)}.</p>
    <table>
      <thead><tr><th></th><th>Speaker</th><th>Mode</th><th>Length</th><th>Woke on</th><th>Took</th><th>Result</th></tr></thead>
      <tbody>
      ${people.rows.map((r) => `<tr class="${r.pass ? 'passed' : 'failed'}"><td>${play(r.audio)}</td><td><b>${esc(r.speaker.id)}</b><br><span class="sub">${esc(r.speaker.who)}</span></td><td>${r.strict ? 'strict' : 'normal'}</td><td>${r.seconds.toFixed(1)} s</td><td class="q">${esc(r.error || r.heard || '—')}</td><td>${secs(r.ms)}</td><td>${mark(r.pass)}</td></tr>`).join('\n      ')}
      </tbody>
    </table>
  </section>

  <section id="understanding">
    <h2>Understanding them <small>whisper ${esc(meta.whisper || 'not checked')}</small></h2>
    ${people.hear.length ? `<p>Words whisper got wrong, per speaker, against what they read. Lower is better; the app's own target is under 25%.</p>
    <div class="cards">
      ${Object.values(byWho).map(({ sp, w: ws }) => { const a = avg(ws); return `<div class="card"><h3>${esc(sp.id)}</h3><div class="sub">${esc(sp.who)}</div><div class="wer"><div class="track"><i style="width:${Math.min(100, Math.round(a * 100))}%"></i></div>${pct(a)}</div></div>`; }).join('\n      ')}
    </div>
    <p style="margin-top:18px"></p>
    <table>
      <thead><tr><th></th><th>Speaker</th><th>Read</th><th>Whisper heard</th><th>Missed</th><th>Took</th></tr></thead>
      <tbody>
      ${people.hear.map((h) => `<tr class="${h.wer <= 0.25 ? 'passed' : 'failed'}"><td>${play(h.audio)}</td><td>${esc(h.speaker.id)}</td><td>${esc(h.said)}</td><td class="q">${esc(h.heard)}</td><td>${pct(h.wer)}</td><td>${secs(h.ms)}</td></tr>`).join('\n      ')}
      </tbody>
    </table>` : '<div class="skip">Not checked: whisper-cli was not found. Set COMPANION_WHISPER_BIN to the released app\'s resources\\whisper\\whisper-cli.exe.</div>'}
  </section>

  <section id="piper">
    <h2>A neural voice from the internet <small>“Hey Fox”, then the request</small></h2>
    <p>${esc(piper.source)}. Each line is said twice, the second time slower.</p>
    ${piper.skipped ? `<div class="skip">Skipped: ${esc(piper.skipped)}.</div>` : `<table>
      <thead><tr><th></th><th>Said</th><th>Woke</th><th>Strict woke</th><th>Heard after the wake word</th><th>Missed</th><th>It would</th><th>Words after</th><th>Result</th></tr></thead>
      <tbody>
      ${piper.rows.map((r) => `<tr class="${r.pass ? 'passed' : 'failed'}"><td>${play(r.audio)}</td><td>${esc(r.said)}</td><td>${r.woke ? pct(r.confidence) : 'no'}</td><td>${r.strictWoke ? 'yes' : 'no'}</td><td class="q">${esc(r.heard || '—')}</td><td>${pct(r.wer)}</td><td>${esc(r.does === 'nothing' ? 'send it to the agent' : r.does || '—')}</td><td>${secs(r.latencyMs)}</td><td>${mark(r.pass)}</td></tr>`).join('\n      ')}
      </tbody>
    </table>`}
  </section>

  <section id="commands">
    <h2>Commands, start to finish <small>wake, hear, decide</small></h2>
    <p>${esc(cmds.source)}. The timer, the music and the shelf the Companion does itself at once; anything else goes to the agent. The last rows are a person talking first, then calling it.</p>
    ${cmds.skipped ? `<div class="skip">Skipped: ${esc(cmds.skipped)}.</div>` : `<table>
      <thead><tr><th></th><th>Voice</th><th>Said</th><th>Woke</th><th>Strict woke</th><th>Heard</th><th>Should</th><th>Does</th><th>Words after</th><th>Result</th></tr></thead>
      <tbody>
      ${cmds.rows.map((r) => `<tr class="${r.pass ? 'passed' : 'failed'}"><td>${play(r.audio)}</td><td>${esc(r.voice)}</td><td>${esc(r.said)}</td><td>${r.woke ? pct(r.confidence) : 'no'}</td><td>${r.strictWoke ? 'yes' : 'no'}</td><td class="q">${esc(r.heard || '—')}</td><td>${esc(r.want)}</td><td>${esc(r.does || '—')}</td><td>${secs(r.latencyMs)}</td><td>${mark(r.pass)}</td></tr>`).join('\n      ')}
      </tbody>
    </table>`}
  </section>

  <section id="how">
    <h2>How it ran</h2>
    <ul>
      <li>Wake word: the Companion's own System.Speech helper (<code>voice-win.js</code> <code>wakeFile</code>), then the same match and “normal” threshold as the app.</li>
      <li>After the wake: the file cut where the name ended, then the app's endpointing and whisper (<code>replay</code>), as when it listens live.</li>
      <li>What it does: <code>own-commands.js</code>, the parser the app runs on every request.</li>
      <li>Downloads are checked against pinned SHA-256s (<code>test/fixtures/voice-demo.pins.json</code>). Run it again with <code>node test/voice-demo.js</code>.</li>
    </ul>
  </section>
</main>
<script>
const audio = new Audio();
let current = null;
const now = document.getElementById('now');
document.addEventListener('click', (e) => {
  const b = e.target.closest('.play');
  if (!b) return;
  if (current === b && !audio.paused) { audio.pause(); return; }
  if (current) { current.classList.remove('on'); current.textContent = '▶'; }
  current = b;
  audio.src = b.dataset.src;
  audio.play();
});
audio.addEventListener('play', () => { current.classList.add('on'); current.textContent = '❚❚'; now.textContent = 'playing ' + current.dataset.src.replace('audio/', ''); });
const stop = () => { if (current) { current.classList.remove('on'); current.textContent = '▶'; } now.textContent = 'nothing playing'; };
audio.addEventListener('pause', stop);
audio.addEventListener('ended', stop);
const fails = document.getElementById('fails');
fails.addEventListener('click', () => { const on = document.body.classList.toggle('fails-only'); fails.setAttribute('aria-pressed', String(on)); });
const themes = ['system', 'light', 'dark'];
const theme = document.getElementById('theme');
let t = 0;
theme.addEventListener('click', () => { t = (t + 1) % 3; if (t) document.documentElement.dataset.theme = themes[t]; else delete document.documentElement.dataset.theme; theme.textContent = 'Theme: ' + themes[t]; });
const links = [...document.querySelectorAll('nav a[data-spy]')];
const spy = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) links.forEach((a) => a.classList.toggle('on', a.dataset.spy === e.target.id));
}, { rootMargin: '-80px 0px -60% 0px' });
document.querySelectorAll('section[id]').forEach((s) => spy.observe(s));
</script>
</body>
</html>
`;
}
