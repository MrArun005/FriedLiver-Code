// "Take notes" on a real Windows desktop: the notes helper (src/notes-win.js) is checked as the app runs it.
//   1. Windows speaks a sentence into a WAV (System.Speech synthesis, our own test input). The helper starts
//      listening to both sides; the WAV is played through the default sound output (SoundPlayer), and the
//      helper's "others" side — WASAPI loopback of that output — must hear it.
//   2. No audio file appears anywhere it could write (temp, the helper's folder, the notes folder) during the run.
//   3. The app is started showing the one-time consent sheet, then the "Taking notes" indicator
//      (COMPANION_NOTES_DEMO), and pictures of both are kept.
// A runner without a sound output (or without a speech recognizer) SKIPS (1) with the reason as a warning.
//   node test/notes-win.js [folder for the pictures]
const assert = require('assert');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const voice = require('../src/voice.js');
const notes = require('../src/notes.js');
const notesWin = require('../src/notes-win.js');

if (process.platform !== 'win32') { console.log('notes-win: skipped, Windows only'); process.exit(0); }

const shots = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'companion-notes-')));
fs.mkdirSync(shots, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-check-'));
const SAID = 'can you send the draft by Friday';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (script, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...process.env, ...env }, encoding: 'utf8' });
const skip = (why) => { console.log(`::warning title=Notes check skipped::${why}`); console.log(`notes-win: SKIPPED the loopback check (${why})`); };

/** Audio files under a folder (a few levels down), by path. */
function audioIn(dir, depth = 3) {
  const out = [];
  const walk = (d, n) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && n > 0) walk(p, n - 1);
      else if (e.isFile() && notes.AUDIO.test(e.name)) out.push(p);
    }
  };
  walk(dir, depth);
  return out;
}

function takePicture(picture) {
  ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:COMPANION_SHOT_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`, { COMPANION_SHOT_FILE: picture });
}

async function showing(env, picture, wait = 9000) {
  const app = spawn(require('electron'), ['.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', env: { ...process.env, ...env } });
  let gone = false;
  app.on('exit', () => { gone = true; });
  try {
    await sleep(wait);
    assert.strictEqual(gone, false, 'the Companion is running');
    takePicture(picture);
    assert.ok(fs.statSync(picture).size > 5000, `a picture was kept: ${picture}`);
    console.log('notes-win: picture at', picture);
  } finally {
    app.kill();
    await sleep(1500);
  }
}

(async () => {
  const helperDir = path.join(work, 'helper');
  notesWin.prepare(helperDir);
  console.log('sound outputs:', ps('Get-CimInstance Win32_SoundDevice | ForEach-Object { $_.Name + " (" + $_.Status + ")" }').trim() || '(none)');

  // ---- 1. the far side of a call, played through the speakers, heard through loopback ----
  const wave = path.join(work, 'said.wav'); // our own input: the one audio file there is meant to be
  ps(String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.Rate = -1
$s.SetOutputToWaveFile($env:VOICE_WAV)
$s.Speak($env:VOICE_SAID)
$s.Dispose()`, { VOICE_WAV: wave, VOICE_SAID: SAID });
  assert.ok(fs.statSync(wave).size > 10_000, 'Windows spoke the sentence into a file');
  const before = new Set([...audioIn(os.tmpdir()), wave]);

  const events = [];
  const seen = { you: { loudest: 0, levels: 0, hearing: 0 }, others: { loudest: 0, levels: 0, hearing: 0 } };
  const listener = new notesWin.NotesListener((e) => {
    if (e.kind === 'level') { seen[e.who].levels++; seen[e.who].loudest = Math.max(seen[e.who].loudest, e.level); return; }
    if (e.kind === 'hearing') { seen[e.who].hearing++; return; }
    events.push(e);
  });
  listener.start();
  for (let i = 0; i < 120 && !events.some((e) => e.kind === 'listening' || e.kind === 'exit'); i++) await sleep(250);
  console.log('notes-win: helper said', JSON.stringify(events.slice(0, 6)));
  const up = events.find((e) => e.kind === 'listening');
  const othersError = events.find((e) => e.kind === 'error' && e.who === 'others');
  const fatal = events.find((e) => e.kind === 'error' && !e.who);
  if (!up) {
    if (fatal && fatal.code === 'unavailable') skip(`no speech recognizer on this runner: ${fatal.message}`);
    else if (othersError && (othersError.code === 'nodevice' || othersError.code === 'audio')) skip(`this runner has no sound output to listen to (${othersError.message}), and no microphone`);
    else assert.fail(`the notes helper did not start: ${JSON.stringify(events)}`);
  } else if (!up.others) {
    skip(`this runner's sound output can't be listened to: ${othersError ? othersError.message : 'unknown'}`);
    listener.stop();
  } else {
    console.log(`notes-win: listening — others (loopback) ${up.others}, you (microphone) ${up.you}, recognizer ${up.recognizer}`);
    // Played as a call app plays the other side: through the default output.
    await sleep(1500);
    ps('$p = New-Object System.Media.SoundPlayer $env:VOICE_WAV; $p.PlaySync()', { VOICE_WAV: wave });
    // The recognizers finish a phrase after a pause: give them one.
    const both = () => events.some((e) => e.kind === 'said' && e.who === 'others') && (!up.you || events.some((e) => e.kind === 'said' && e.who === 'you'));
    for (let i = 0; i < 32 && !both(); i++) await sleep(250);
    console.log('notes-win: while it played (SoundPlayer):', JSON.stringify(seen));
    if (seen.others.loudest === 0 && !events.some((e) => e.kind === 'said')) {
      // Nothing came through: Windows' own voice, speaking straight to the default output, as a second way to play.
      ps(String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.Rate = -1
$s.SetOutputToDefaultAudioDevice()
$s.Speak($env:VOICE_SAID)
$s.Dispose()`, { VOICE_SAID: SAID });
      for (let i = 0; i < 32 && !both(); i++) await sleep(250);
      console.log('notes-win: while it played (SpeechSynthesizer to the default output):', JSON.stringify(seen));
    }
    listener.stop();
    for (let i = 0; i < 80 && !events.some((e) => e.kind === 'stopped' || e.kind === 'exit'); i++) await sleep(250);
    console.log('notes-win: helper said after start', JSON.stringify(events.slice(1, 12)));
    const others = events.filter((e) => e.kind === 'said' && e.who === 'others').map((e) => e.text).join(' ');
    const yours = events.filter((e) => e.kind === 'said' && e.who === 'you').map((e) => e.text).join(' ');
    console.log(`notes-win: played "${SAID}"; others heard "${others}"; you (microphone) heard "${yours}"`);
    assert.ok(voice.heard(others, SAID), `the loopback side heard what was played (got "${others}")`);
    // A virtual cable routes what is played into its recording side, the default microphone: then the "You"
    // channel hears the same sentence, through a recognizer of its own.
    if (up.you) {
      console.log(`notes-win: the microphone channel is up (the cable's recording side); it heard "${yours}"`);
      assert.ok(voice.heard(yours, SAID), `the microphone side heard what was routed into it (got "${yours}")`);
    } else console.log('notes-win: no microphone on this runner, so the "You" channel was not checked');
    // What the app makes of it: labelled by side, and the microphone's echo of the speakers is kept once, as Others.
    const t = new notes.Transcript(0);
    for (const e of events) if (e.kind === 'said') t.add(e.who, e.text, e.at);
    const lines = notes.transcriptLines(t.ordered());
    console.log('notes-win: transcript:', JSON.stringify(lines));
    assert.ok(t.ordered().some((g) => g.who === 'others' && voice.heard(g.text, SAID)), 'the sentence is an "Others" piece');
    if (up.you) assert.ok(!t.ordered().some((g) => g.who === 'you' && voice.heard(g.text, SAID)), 'its echo on the microphone is not put down as "You"');
  }
  for (let i = 0; i < 40 && listener.running; i++) await sleep(250);

  // ---- 2. nothing but text: no audio written ----
  const now = [...audioIn(os.tmpdir()), ...audioIn(helperDir), ...audioIn(path.join(os.homedir(), 'Documents', 'FriedLiver Notes'))];
  const fresh = now.filter((p) => !before.has(p));
  assert.deepStrictEqual(fresh, [], `no audio files were written during the run: ${fresh.join(', ')}`);
  console.log('notes-win: no audio files were written during the run');

  // ---- 3. pictures: the one-time sheet, and the indicator ----
  await showing({ COMPANION_NOTES_DEMO: 'consent' }, path.join(shots, 'win32-notes-consent.png'));
  await showing({ COMPANION_NOTES_DEMO: 'recording' }, path.join(shots, 'win32-notes-recording.png'));
  console.log('notes-win: all checks pass');
})().catch((err) => { console.error(err); process.exitCode = 1; });
