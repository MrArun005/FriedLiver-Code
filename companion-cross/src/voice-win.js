// Speech to text on Windows, on the PC itself: the Windows desktop speech recognizer (System.Speech, part of
// Windows), run from a fixed PowerShell script. It was chosen over Windows.Media.SpeechRecognition because that
// API's free dictation goes through Microsoft's online speech service; this one never leaves the computer. The
// audio goes from the microphone to the recognizer and is never written anywhere.
//
// The helper stays running, idle, once voice is first used (loading the recognizer takes a second). Commands go
// in on stdin, one word a line: `start` / `start-watch` (also say when Space is let go: hold to talk), `stop`
// (send what was heard), `cancel`, `quit`. It answers one JSON object a line on stdout (voice.js parseHelperLine):
//   {"ready":true,"recognizer":"…","culture":"en-US"}  {"listening":true}  {"partial":"the words so far"}
//   {"level":0.4}  {"released":true}  {"final":"…"}  {"cancelled":true}  {"error":"…","code":"unavailable|audio|recognition"}
// Nothing it is given is run: the commands are fixed words, and the only argument is a file path for CI's check.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const voice = require('./voice');

const PS_SCRIPT = String.raw`param([string]$Mode = "serve", [string]$Wave = "")
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Speech
$speech = [System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location
Add-Type -ReferencedAssemblies $speech -TypeDefinition @'
using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Speech.Recognition;
using System.Text;
using System.Threading;

public static class FlVoice {
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
  static readonly object Gate = new object();
  static SpeechRecognitionEngine Engine;
  static string Heard = "";
  static string Guess = "";
  static bool Listening = false;
  static long LastLevel = 0;
  static ManualResetEvent Completed = new ManualResetEvent(true);

  static string Str(string s) {
    var b = new StringBuilder("\"");
    foreach (char c in s ?? "") {
      if (c == '"' || c == '\\') { b.Append('\\'); b.Append(c); }
      else if (c < 32 || c == (char)0x2028 || c == (char)0x2029) b.Append(' ');
      else b.Append(c);
    }
    b.Append('"');
    return b.ToString();
  }
  static void Out(string json) { lock (Gate) { Console.Out.WriteLine(json); Console.Out.Flush(); } }
  static string Words() { lock (Gate) { return (Heard + " " + Guess).Trim(); } }

  static RecognizerInfo Pick() {
    var all = SpeechRecognitionEngine.InstalledRecognizers();
    if (all.Count == 0) return null;
    foreach (var r in all) if (r.Culture.Name == CultureInfo.CurrentUICulture.Name) return r;
    foreach (var r in all) if (r.Culture.TwoLetterISOLanguageName == CultureInfo.CurrentUICulture.TwoLetterISOLanguageName) return r;
    foreach (var r in all) if (r.Culture.Name == "en-US") return r;
    return all[0];
  }

  public static bool Load() {
    RecognizerInfo info;
    try { info = Pick(); } catch (Exception e) { Out("{\"error\":" + Str("Speech recognition isn't available on this PC: " + e.Message) + ",\"code\":\"unavailable\"}"); return false; }
    if (info == null) { Out("{\"error\":" + Str("This PC has no speech recognizer installed. Add a speech language in Settings > Time & language > Speech.") + ",\"code\":\"unavailable\"}"); return false; }
    Engine = new SpeechRecognitionEngine(info);
    Engine.LoadGrammar(new DictationGrammar());
    Engine.SpeechHypothesized += delegate(object s, SpeechHypothesizedEventArgs e) {
      lock (Gate) { Guess = e.Result.Text; }
      Out("{\"partial\":" + Str(Words()) + "}");
    };
    Engine.SpeechRecognized += delegate(object s, SpeechRecognizedEventArgs e) {
      lock (Gate) { Heard = (Heard + " " + e.Result.Text).Trim(); Guess = ""; }
      Out("{\"partial\":" + Str(Words()) + "}");
    };
    Engine.SpeechRecognitionRejected += delegate(object s, SpeechRecognitionRejectedEventArgs e) { lock (Gate) { Guess = ""; } };
    Engine.AudioLevelUpdated += delegate(object s, AudioLevelUpdatedEventArgs e) {
      long now = DateTime.UtcNow.Ticks / 10000;
      if (now - LastLevel < 50) return;
      LastLevel = now;
      Out("{\"level\":" + (e.AudioLevel / 100.0).ToString("0.00", CultureInfo.InvariantCulture) + "}");
    };
    Engine.RecognizeCompleted += delegate(object s, RecognizeCompletedEventArgs e) { Completed.Set(); };
    Out("{\"ready\":true,\"recognizer\":" + Str(info.Name) + ",\"culture\":" + Str(info.Culture.Name) + "}");
    return true;
  }

  public static void Start(bool watchSpace) {
    if (Listening) return;
    lock (Gate) { Heard = ""; Guess = ""; }
    try { Engine.SetInputToDefaultAudioDevice(); }
    catch (Exception e) { Out("{\"error\":" + Str("The microphone didn't start: " + e.Message) + ",\"code\":\"audio\"}"); return; }
    Completed.Reset();
    Engine.RecognizeAsync(RecognizeMode.Multiple);
    Listening = true;
    Out("{\"listening\":true}");
    if (watchSpace) {
      var watch = new Thread(delegate() {
        // Hold to talk: the shortcut's Space key going up ends it. Polled, so no keyboard hook is needed.
        while (Listening && (GetAsyncKeyState(0x20) & 0x8000) != 0) Thread.Sleep(25);
        if (Listening) Out("{\"released\":true}");
      });
      watch.IsBackground = true;
      watch.Start();
    }
  }

  public static void Stop(bool cancel) {
    if (!Listening) return;
    Listening = false;
    if (cancel) Engine.RecognizeAsyncCancel(); else Engine.RecognizeAsyncStop();
    Completed.WaitOne(4000);
    try { Engine.SetInputToNull(); } catch (Exception) { }
    if (cancel) Out("{\"cancelled\":true}"); else Out("{\"final\":" + Str(Words()) + "}");
  }

  // CI: a WAV file instead of the microphone, from start to end.
  public static void File(string wave) {
    lock (Gate) { Heard = ""; Guess = ""; }
    Engine.SetInputToWaveFile(wave);
    Completed.Reset();
    Engine.RecognizeAsync(RecognizeMode.Multiple);
    Completed.WaitOne(120000);
    Out("{\"final\":" + Str(Words()) + "}");
  }
}
'@
if (-not [FlVoice]::Load()) { exit 1 }
if ($Mode -eq "file") { [FlVoice]::File($Wave); exit 0 }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null -or $line -eq "quit") { [FlVoice]::Stop($true); break }
  switch ($line.Trim()) {
    "start" { [FlVoice]::Start($false) }
    "start-watch" { [FlVoice]::Start($true) }
    "stop" { [FlVoice]::Stop($false) }
    "cancel" { [FlVoice]::Stop($true) }
  }
}
`;

let psFile = null;
/** PowerShell cannot read a script inside the app's archive: it is written once to a folder of the app's own. */
function prepare(dir) {
  if (process.platform !== 'win32') return null;
  fs.mkdirSync(dir, { recursive: true });
  psFile = path.join(dir, 'voice.ps1');
  try { if (fs.readFileSync(psFile, 'utf8') === PS_SCRIPT) return psFile; } catch { /* written below */ }
  fs.writeFileSync(psFile, PS_SCRIPT);
  return psFile;
}

const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'];

/** Runs the helper and hands each checked line to `onEvent`. */
function runHelper(args, onEvent, onExit) {
  const child = spawn('powershell.exe', [...PS_ARGS, psFile, ...args], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
  let buffer = '';
  let errors = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    if (buffer.length > 64 * 1024) buffer = '';
    for (const l of lines) { const e = voice.parseHelperLine(l.trim()); if (e) onEvent(e); }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { errors = (errors + d).slice(-2000); });
  child.stdin.on('error', () => {});
  child.on('error', (err) => { onEvent({ kind: 'error', code: 'unavailable', message: `The speech helper didn't start: ${err.message}` }); });
  child.on('exit', (code) => onExit && onExit(code, errors));
  return child;
}

/**
 * The microphone, through the helper. `onEvent` gets the helper's events (partial, final, level, released,
 * error…). One helper, started on first use and kept idle between uses.
 */
class WinListener {
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.child = null;
    this.ready = false;
    this.pending = [];
  }

  send(word) {
    if (!this.child) this.boot();
    if (!this.ready) { this.pending.push(word); return; }
    try { this.child.stdin.write(word + '\n'); } catch { /* it exited: told below */ }
  }

  boot() {
    if (!psFile) throw new Error('voice-win: prepare() first');
    this.ready = false;
    this.child = runHelper(['-Mode', 'serve'], (e) => {
      if (e.kind === 'ready') {
        this.ready = true;
        for (const w of this.pending.splice(0)) this.child.stdin.write(w + '\n');
      }
      this.onEvent(e);
    }, (code, errors) => {
      const was = this.child;
      this.child = null;
      this.ready = false;
      this.pending = [];
      if (code !== 0 && was) this.onEvent({ kind: 'error', code: 'unavailable', message: `The speech helper stopped${errors ? `: ${voice.clean(errors).slice(0, 200)}` : ''}` });
    });
  }

  start(watchSpace) { this.send(watchSpace ? 'start-watch' : 'start'); }
  stop() { if (this.child) this.send('stop'); }
  cancel() { if (this.child) this.send('cancel'); }
  dispose() { if (this.child) { try { this.child.stdin.write('quit\n'); } catch { /* gone */ } const c = this.child; setTimeout(() => c.kill(), 1500); this.child = null; } }
}

/** CI: the words in a WAV file, heard by the same recognizer. Resolves { text } or { error, code }. */
function transcribeFile(wave, timeoutMs = 150_000) {
  return new Promise((resolve) => {
    let result = null;
    const child = runHelper(['-Mode', 'file', '-Wave', wave], (e) => {
      if (e.kind === 'final') result = { text: e.text };
      else if (e.kind === 'error' && !result) result = { error: e.message, code: e.code };
      else if (e.kind === 'ready') console.log(`voice: recognizer ${e.recognizer} (${e.culture})`);
    }, (code, errors) => { clearTimeout(timer); resolve(result || { error: `the helper exited with ${code}: ${voice.clean(errors).slice(0, 400)}`, code: 'recognition' }); });
    const timer = setTimeout(() => { child.kill(); resolve(result || { error: 'timed out', code: 'recognition' }); }, timeoutMs);
  });
}

module.exports = { PS_SCRIPT, prepare, WinListener, transcribeFile };
