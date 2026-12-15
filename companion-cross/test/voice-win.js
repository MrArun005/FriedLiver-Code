// Voice on a real Windows desktop: the speech helper (src/voice-win.js) is checked as the app runs it.
//   1. A sentence is spoken into a WAV file by Windows' own voice (System.Speech synthesis), and the helper's
//      recognizer, on this PC only, must hear it.
//   2. The always-running helper starts, says it is ready, and answers "start" with listening or a clear
//      microphone error (a runner has no microphone), then stops cleanly.
//   3. The app is started showing its listening state (COMPANION_VOICE_DEMO) and a picture of the screen is kept.
// When the PC has no speech recognizer installed, (1) is skipped with the reason, as a warning on the run.
//   node test/voice-win.js [folder for the pictures]
const assert = require('assert');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const voice = require('../src/voice.js');
const voiceWin = require('../src/voice-win.js');

if (process.platform !== 'win32') { console.log('voice-win: skipped, Windows only'); process.exit(0); }

const shots = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'companion-voice-')));
fs.mkdirSync(shots, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-check-'));
const SAID = 'open TextEdit and type hello';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (script, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...process.env, ...env }, encoding: 'utf8' });

function takePicture(picture) {
  ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:COMPANION_SHOT_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`, { COMPANION_SHOT_FILE: picture });
}

(async () => {
  voiceWin.prepare(path.join(work, 'helper'));

  // ---- 1. a spoken sentence, from a file, heard on this PC ----
  console.log('recognizers on this PC:', ps('Add-Type -AssemblyName System.Speech; [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | ForEach-Object { $_.Name + " (" + $_.Culture.Name + ")" }').trim() || '(none)');
  const wave = path.join(work, 'said.wav');
  ps(String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.Rate = -1
$s.SetOutputToWaveFile($env:VOICE_WAV)
$s.Speak($env:VOICE_SAID)
$s.Dispose()`, { VOICE_WAV: wave, VOICE_SAID: SAID });
  assert.ok(fs.statSync(wave).size > 10_000, 'Windows spoke the sentence into a file');
  const heard = await voiceWin.transcribeFile(wave);
  if (heard.code === 'unavailable') {
    console.log(`::warning title=Voice check skipped::Windows speech recognition is not installed on this runner, so the recognizer could not be checked: ${heard.error}`);
    console.log(`voice-win: SKIPPED the recognition check (${heard.error})`);
  } else {
    assert.ok(!heard.error, `the recognizer ran: ${heard.error}`);
    console.log(`voice-win: said "${SAID}", heard "${heard.text}"`);
    assert.ok(voice.heard(heard.text, SAID), `heard what was said (got "${heard.text}")`);
  }

  // ---- 2. the helper the app keeps running ----
  const events = [];
  const listener = new voiceWin.WinListener((e) => events.push(e));
  listener.start(false);
  for (let i = 0; i < 80 && !events.some((e) => e.kind === 'listening' || e.kind === 'error'); i++) await sleep(250);
  const ready = events.find((e) => e.kind === 'ready');
  const answer = events.find((e) => e.kind === 'listening' || e.kind === 'error');
  console.log('voice-win: helper said', JSON.stringify(events.filter((e) => e.kind !== 'level').slice(0, 6)));
  assert.ok(answer, 'the helper answered start');
  if (ready) {
    assert.ok(answer.kind === 'listening' || answer.code === 'audio', `listening, or no microphone on this runner (got ${JSON.stringify(answer)})`);
    if (answer.kind === 'listening') {
      listener.stop();
      for (let i = 0; i < 40 && !events.some((e) => e.kind === 'final'); i++) await sleep(250);
      assert.ok(events.some((e) => e.kind === 'final'), 'stop sends the final words');
    }
  } else {
    assert.strictEqual(answer.code, 'unavailable', 'without a recognizer it says so');
  }
  listener.dispose();

  // ---- 3. a picture of the listening state ----
  const app = spawn(require('electron'), ['.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', env: { ...process.env, COMPANION_VOICE_DEMO: SAID } });
  let gone = false;
  app.on('exit', () => { gone = true; });
  try {
    await sleep(11000);
    assert.strictEqual(gone, false, 'the Companion is running');
    const picture = path.join(shots, 'win32-voice-listening.png');
    takePicture(picture);
    assert.ok(fs.statSync(picture).size > 5000, 'a picture of the listening state was kept');
    console.log('voice-win: all checks pass; picture at', picture);
  } finally {
    app.kill();
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
