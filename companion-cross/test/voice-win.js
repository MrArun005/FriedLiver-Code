// Voice on a real Windows desktop: the speech helper (src/voice-win.js) is checked as the app runs it.
//   1. Sentences are spoken into WAV files by Windows' own voice (System.Speech synthesis), and the helper's
//      recognizer, on this PC only, must hear them: at least 3 in 4 of the words, and the app's name exactly
//      ("TextEdit", not "text added"), with the command grammar and app-name correction the app uses (vocab.js).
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
const vocab = require('../src/vocab.js');
const wake = require('../src/wake.js');
const wakeControls = require('../src/wake-controls.js');

if (process.platform !== 'win32') { console.log('voice-win: skipped, Windows only'); process.exit(0); }

const shots = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'companion-voice-')));
fs.mkdirSync(shots, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-check-'));
const SAID = 'open TextEdit and type hello';
/** What is said, and the app name that must come back spelled right. */
const SENTENCES = [{ said: SAID, app: 'TextEdit' }, { said: 'open Notepad and type hello', app: 'Notepad' }];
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

  // ---- 1. spoken sentences, from files, heard on this PC ----
  console.log('recognizers on this PC:', ps('Add-Type -AssemblyName System.Speech; [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | ForEach-Object { $_.Name + " (" + $_.Culture.Name + ")" }').trim() || '(none)');
  const startMenu = vocab.startMenuApps();
  console.log(`voice-win: ${startMenu.length} apps in the Start menu (Notepad ${startMenu.some((a) => a.toLowerCase() === 'notepad') ? 'among them' : 'not among them; it comes from the common list'}); the recognizer knows ${voiceWin.knownApps().length} app names`);
  assert.ok(voiceWin.knownApps().includes('TextEdit') && voiceWin.knownApps().includes('Notepad'), 'the vocabulary has the apps the check says');
  for (const [i, { said, app }] of SENTENCES.entries()) {
    const wave = path.join(work, `said-${i}.wav`);
    ps(String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.Rate = -1
$s.SetOutputToWaveFile($env:VOICE_WAV)
$s.Speak($env:VOICE_SAID)
$s.Dispose()`, { VOICE_WAV: wave, VOICE_SAID: said });
    assert.ok(fs.statSync(wave).size > 10_000, 'Windows spoke the sentence into a file');
    const heard = await voiceWin.transcribeFile(wave);
    if (heard.code === 'unavailable') {
      console.log(`::warning title=Voice check skipped::Windows speech recognition is not installed on this runner, so the recognizer could not be checked: ${heard.error}`);
      console.log(`voice-win: SKIPPED the recognition check (${heard.error})`);
      break;
    }
    assert.ok(!heard.error, `the recognizer ran: ${heard.error}`);
    console.log(`voice-win: command grammar ${heard.grammar ? (heard.grammar.loaded ? `loaded (${heard.grammar.apps} app names)` : `off: ${heard.grammar.why}`) : 'not reported'}`);
    for (const p of heard.phrases) console.log(`voice-win:   phrase "${p.text}" from ${p.grammar || '?'} grammar, confidence ${p.confidence ?? '?'}`);
    console.log(`voice-win: said "${said}", recognizer heard "${heard.heard}" (confidence ${heard.confidence ?? '?'}), after app-name correction "${heard.text}"`);
    assert.ok(heard.grammar && heard.grammar.loaded, `the command grammar loaded (${heard.grammar && heard.grammar.why})`);
    assert.ok(voice.heard(heard.text, said), `heard what was said (got "${heard.text}")`);
    assert.ok(heard.text.split(/\s+/).some((w) => w.replace(/[^\p{L}\p{N}]/gu, '') === app), `the app's name came back as ${app} (got "${heard.text}")`);
  }

  // ---- 1b. the wake word: "Hey Maya", then the request ----
  {
    const said = 'Hey Maya, open Notepad and type hello';
    const wave = path.join(work, 'wake.wav');
    ps(String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.Rate = -1
$s.SetOutputToWaveFile($env:VOICE_WAV)
$s.Speak($env:VOICE_SAID)
$s.Dispose()`, { VOICE_WAV: wave, VOICE_SAID: said });
    // FL_WAKE_DEBUG: the helper says each guess on stderr, printed below when it missed (this first, cold run included).
    process.env.FL_WAKE_DEBUG = '1';
    const woke = await voiceWin.wakeFile(wave, 'Maya');
    delete process.env.FL_WAKE_DEBUG;
    if (woke.code === 'unavailable') {
      console.log(`::warning title=Wake word check skipped::no speech recognizer on this runner: ${woke.error}`);
    } else {
      console.log(`voice-win: wake word: ${JSON.stringify({ ...woke, debug: undefined })}`);
      if (!woke.wake) console.log(`voice-win: what it guessed and heard:\n${woke.debug || '(no trace)'}`);
      assert.ok(woke.wake, `the wake grammar heard "Hey Maya" (${woke.error || 'not heard'})`);
      assert.ok(woke.endMs > 0, 'it says where the wake word ends');
      // Said once, heard once: a second name in what the wake grammar heard is the request's first words taken for it.
      assert.ok(!/maya\W+maya/i.test(woke.heard), `the wake grammar heard the name once (got "${woke.heard}")`);
      const rest = voiceWin.trimWave(wave, path.join(work, 'wake-rest.wav'), woke.endMs);
      assert.ok(rest, 'the audio after the wake word');
      const heard = await voiceWin.transcribeFile(rest);
      console.log(`voice-win: after the wake word the recognizer heard "${heard.text}"`);
      assert.ok(!heard.error, heard.error);
      assert.ok(voice.heard(heard.text, 'open Notepad and type hello'), `the request after the wake word (got "${heard.text}")`);
      // A sentence without the wake word does not wake it.
      const quiet = await voiceWin.wakeFile(path.join(work, 'said-1.wav'), 'Maya');
      // The same with Fewer False Wakes, on by default: the wake grammar's early guess or dictation's words, in one breath.
      process.env.FL_WAKE_DEBUG = '1';
      const guarded = await voiceWin.wakeFile(wave, 'Maya', 150_000, false, true);
      delete process.env.FL_WAKE_DEBUG;
      console.log(`voice-win: wake word, fewer false wakes: ${JSON.stringify({ ...guarded, debug: undefined })}`);
      const guardedRest = guarded.wake && voiceWin.trimWave(wave, path.join(work, 'wake-rest-guarded.wav'), guarded.endMs);
      const guardedHeard = guardedRest ? await voiceWin.transcribeFile(guardedRest) : { text: '' };
      console.log(`voice-win: after it the recognizer heard "${guardedHeard.text}"`);
      const guardedOk = guarded.wake && voice.heard(guardedHeard.text, 'open Notepad and type hello');
      if (!guardedOk) console.log(`voice-win: what it guessed and heard:\n${guarded.debug || '(no trace)'}`);
      assert.ok(guarded.wake, `with fewer false wakes the wake grammar heard "Hey Maya" (${guarded.error || 'not heard'})`);
      assert.ok(guardedOk, `with fewer false wakes, the request after the wake word (cut at ${guarded.endMs} ms, ${woke.endMs} without; got "${guardedHeard.text}")`);
      console.log(`voice-win: without the wake word: ${JSON.stringify(quiet)}`);
      assert.ok(!quiet.wake, 'no wake word, no wake');

      // Fewer False Wakes: ordinary speech is not forced into the wake phrase. With the wake grammar alone these
      // came back as "okay <name>" / "hi <name>" at 0.68–0.85; a dictation grammar beside it hears them as themselves.
      const speak = (text, file) => ps(String.raw`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.Rate = -1
$s.SetOutputToWaveFile($env:VOICE_WAV)
$s.Speak($env:VOICE_SAID)
$s.Dispose()`, { VOICE_WAV: file, VOICE_SAID: text });
      for (const [i, text] of ['Open the browser and search for the weather', 'Can you send me the report by tomorrow', 'Okay so let us start the meeting now'].entries()) {
        const f = path.join(work, `ordinary-${i}.wav`);
        speak(text, f);
        for (const bare of [false, true]) {
          const r = await voiceWin.wakeFile(f, 'Maya', 150_000, bare, true);
          console.log(`voice-win: "${text}" (name alone ${bare ? 'on' : 'off'}): ${JSON.stringify(r)}`);
          assert.ok(!r.wake, `ordinary speech does not wake it: "${text}" heard as "${r.heard}"`);
        }
      }

      // The name alone (Wake Word › Name Alone): "Maya, open Notepad" wakes it only when that is on.
      const named = path.join(work, 'name-alone.wav');
      speak('Maya, open Notepad and type hello', named);
      const off = await voiceWin.wakeFile(named, 'Maya', 150_000, false, true); // without the guard the grammar hears "okay Maya"
      const on = await voiceWin.wakeFile(named, 'Maya', 150_000, true); // Name Alone turns the guard off unless chosen (main.js wakeStrictNow)
      console.log(`voice-win: name alone off ${JSON.stringify(off)}, on ${JSON.stringify(on)}`);
      assert.ok(on.wake, `the name alone woke it (${on.error || 'not heard'})`);
      assert.ok(wake.matchWakeAny(on.heard, ['Maya'], true), `what it heard matches the name alone ("${on.heard}")`);
      assert.ok(wakeControls.barePasses('normal', on.confidence), `heard surely enough (${on.confidence})`);
      if (off.wake) assert.ok(!wakeControls.wakePasses('normal', off.confidence) || !wake.matchWakeAny(off.heard, ['Maya']), `off: the name alone does not wake it (heard "${off.heard}" at ${off.confidence})`);
    }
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
