// Speech to text on Windows, on the PC itself: the Windows desktop speech recognizer (System.Speech, part of
// Windows), run from a fixed PowerShell script. It was chosen over Windows.Media.SpeechRecognition because that
// API's free dictation goes through Microsoft's online speech service; this one never leaves the computer. The
// audio goes from the microphone to the recognizer and is never written anywhere.
//
// The helper stays running, idle, once voice is first used (loading the recognizer takes a second). Commands go
// in on stdin, one word a line: `start` / `start-watch` (also say when Space is let go: hold to talk), `stop`
// (send what was heard), `cancel`, `wake-on` / `wake-off` (the wake word, below), `quit`. It answers one JSON object a line on stdout (voice.js parseHelperLine):
//   {"ready":true,"recognizer":"…","culture":"en-US"}  {"listening":true}  {"partial":"the words so far"}
//   {"level":0.4}  {"released":true}  {"final":"…"}  {"cancelled":true}  {"error":"…","code":"unavailable|audio|recognition"}
//   {"grammar":"loaded","apps":120} or {"grammar":"off","why":"…"}  {"phrase":"…","grammar":"commands","confidence":0.91}
// Partials and finals carry "confidence" (the least sure phrase in them, 0–1) when the recognizer gave one.
// Beside dictation, a grammar of command words and app names (vocab.js, from a file in the app's own folder) makes
// "open TextEdit" come back as that, not "open text added"; near-misses it still makes are put right by vocab.js.
// The wake word (wake.js): a second recognizer whose only grammar is "hey <name>" (the name's forms from a file in
// the app's folder), listening continuously while it is on. A grammar that small costs little CPU, far less than
// dictation; it says {"wake":true,"confidence":…,"endMs":…} when it hears it, and the app then listens as for
// hold-to-talk (the wake recognizer is turned off meanwhile, so one has the microphone at a time).
// Nothing it is given is run: the commands are fixed words, and the arguments are file paths (the vocabulary,
// the wake word's names, and the WAV for CI's check).
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const voice = require('./voice');
const vocab = require('./vocab');
const wake = require('./wake');

const PS_SCRIPT = String.raw`param([string]$Mode = "serve", [string]$Wave = "", [string]$Vocab = "", [string]$Wake = "")
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Speech
$speech = [System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location
Add-Type -ReferencedAssemblies $speech -TypeDefinition @'
using System;
using System.Collections.Generic;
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
  static float HeardConf = 1f;
  static float GuessConf = 1f;
  static bool AnyConf = false;
  static bool Listening = false;
  static long LastLevel = 0;
  static ManualResetEvent Completed = new ManualResetEvent(true);
  static SpeechRecognitionEngine WakeEngine;
  static RecognizerInfo Info;
  static bool Waking = false;
  static ManualResetEvent WakeCompleted = new ManualResetEvent(true);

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
  static string Num(float f) { return Math.Max(0f, Math.Min(1f, f)).ToString("0.00", CultureInfo.InvariantCulture); }
  /** The words so far, and how sure the recognizer was of the least sure of them. */
  static string Said(string kind) {
    lock (Gate) {
      string words = (Heard + " " + Guess).Trim();
      string json = "{\"" + kind + "\":" + Str(words);
      if (AnyConf) json += ",\"confidence\":" + Num(Guess.Length > 0 ? Math.Min(HeardConf, GuessConf) : HeardConf);
      return json + "}";
    }
  }
  static void Reset() { lock (Gate) { Heard = ""; Guess = ""; HeardConf = 1f; GuessConf = 1f; AnyConf = false; } }

  /** Command words, then maybe an app, maybe "and", then anything; or anything, then "in" an app. From the vocabulary file. */
  static void LoadCommands(string vocab, CultureInfo culture) {
    if (String.IsNullOrEmpty(vocab)) { Out("{\"grammar\":\"off\",\"why\":\"no vocabulary\"}"); return; }
    try {
      var apps = new List<string>();
      var commands = new List<string>();
      foreach (string line in System.IO.File.ReadAllLines(vocab)) {
        string[] p = line.Split('\t');
        if (p.Length != 2) continue;
        string w = p[1].Trim();
        if (w.Length < 1 || w.Length > 60) continue;
        if (p[0] == "app" && !apps.Contains(w)) apps.Add(w);
        else if (p[0] == "command" && !commands.Contains(w)) commands.Add(w);
      }
      if (commands.Count == 0) { Out("{\"grammar\":\"off\",\"why\":\"no command words\"}"); return; }
      var free = new GrammarBuilder(); free.Culture = culture; free.AppendDictation();
      var lead = new GrammarBuilder(new Choices(commands.ToArray())); lead.Culture = culture;
      if (apps.Count > 0) lead.Append(new GrammarBuilder(new Choices(apps.ToArray())), 0, 1);
      // "open TextEdit and type hello": the joining word is said plainly, not left to dictation (which hears "in").
      lead.Append(new GrammarBuilder(new Choices("and", "then", "and then")), 0, 1);
      lead.Append(free, 0, 1);
      var commandGrammar = new Grammar(lead); commandGrammar.Name = "commands"; commandGrammar.Weight = 1.0f; commandGrammar.Priority = 10;
      Engine.LoadGrammar(commandGrammar);
      if (apps.Count > 0) {
        var inApp = new GrammarBuilder(); inApp.Culture = culture;
        inApp.Append(free);
        inApp.Append(new Choices("in", "into", "on", "to", "with", "using", "from"));
        inApp.Append(new Choices(apps.ToArray()));
        var whereGrammar = new Grammar(inApp); whereGrammar.Name = "in-app"; whereGrammar.Weight = 1.0f; whereGrammar.Priority = 5;
        Engine.LoadGrammar(whereGrammar);
      }
      Out("{\"grammar\":\"loaded\",\"apps\":" + apps.Count + ",\"commands\":" + commands.Count + "}");
    } catch (Exception e) {
      Out("{\"grammar\":\"off\",\"why\":" + Str(e.GetType().Name + ": " + e.Message) + "}");
    }
  }

  static RecognizerInfo Pick() {
    var all = SpeechRecognitionEngine.InstalledRecognizers();
    if (all.Count == 0) return null;
    foreach (var r in all) if (r.Culture.Name == CultureInfo.CurrentUICulture.Name) return r;
    foreach (var r in all) if (r.Culture.TwoLetterISOLanguageName == CultureInfo.CurrentUICulture.TwoLetterISOLanguageName) return r;
    foreach (var r in all) if (r.Culture.Name == "en-US") return r;
    return all[0];
  }

  /** The wake word's own recognizer: "hey" (or hi, okay) then one of the name's forms, from the file (one a line). */
  static bool LoadWake(string file) {
    try {
      if (WakeEngine != null) { try { WakeEngine.Dispose(); } catch (Exception) { } WakeEngine = null; }
      if (String.IsNullOrEmpty(file) || !System.IO.File.Exists(file)) { Out("{\"error\":\"no wake word is set\",\"code\":\"recognition\"}"); return false; }
      var names = new List<string>();
      foreach (string line in System.IO.File.ReadAllLines(file)) { string n = line.Trim(); if (n.Length > 0 && n.Length <= 40 && !names.Contains(n)) names.Add(n); }
      if (names.Count == 0) { Out("{\"error\":\"no wake word is set\",\"code\":\"recognition\"}"); return false; }
      WakeEngine = new SpeechRecognitionEngine(Info);
      var phrase = new GrammarBuilder(new Choices("hey", "hi", "okay")); phrase.Culture = Info.Culture;
      phrase.Append(new Choices(names.ToArray()));
      var g = new Grammar(phrase); g.Name = "wake";
      WakeEngine.LoadGrammar(g);
      WakeEngine.SpeechRecognized += delegate(object s, SpeechRecognizedEventArgs e) {
        if (e.Result.Confidence < 0.5f) return;
        long end = 0;
        try { end = (long)(e.Result.Audio.AudioPosition + e.Result.Audio.Duration).TotalMilliseconds; } catch (Exception) { }
        Out("{\"wake\":true,\"heard\":" + Str(e.Result.Text) + ",\"confidence\":" + Num(e.Result.Confidence) + ",\"endMs\":" + end.ToString(CultureInfo.InvariantCulture) + "}");
      };
      WakeEngine.RecognizeCompleted += delegate(object s, RecognizeCompletedEventArgs e) { WakeCompleted.Set(); };
      return true;
    } catch (Exception e) { Out("{\"error\":" + Str("The wake word didn't start: " + e.Message) + ",\"code\":\"recognition\"}"); return false; }
  }

  public static void WakeOn(string file) {
    if (Waking || Listening) return;
    if (!LoadWake(file)) return;
    try { WakeEngine.SetInputToDefaultAudioDevice(); }
    catch (Exception e) { Out("{\"error\":" + Str("The microphone didn't start: " + e.Message) + ",\"code\":\"audio\"}"); return; }
    WakeCompleted.Reset();
    WakeEngine.RecognizeAsync(RecognizeMode.Multiple);
    Waking = true;
    Out("{\"waking\":true}");
  }

  public static void WakeOff() {
    if (!Waking) return;
    Waking = false;
    try { WakeEngine.RecognizeAsyncCancel(); WakeCompleted.WaitOne(3000); WakeEngine.SetInputToNull(); } catch (Exception) { }
    Out("{\"waking\":false}");
  }

  // CI: the wake word in a WAV file, start to end; each time it is heard, then {"wakeDone":true}.
  public static void WakeFile(string file, string wave) {
    if (!LoadWake(file)) { Out("{\"wakeDone\":true}"); return; }
    WakeEngine.SetInputToWaveFile(wave);
    WakeCompleted.Reset();
    WakeEngine.RecognizeAsync(RecognizeMode.Multiple);
    WakeCompleted.WaitOne(120000);
    Out("{\"wakeDone\":true}");
  }

  public static bool Load(string vocab) {
    RecognizerInfo info;
    try { info = Pick(); } catch (Exception e) { Out("{\"error\":" + Str("Speech recognition isn't available on this PC: " + e.Message) + ",\"code\":\"unavailable\"}"); return false; }
    if (info == null) { Out("{\"error\":" + Str("This PC has no speech recognizer installed. Add a speech language in Settings > Time & language > Speech.") + ",\"code\":\"unavailable\"}"); return false; }
    Info = info;
    Engine = new SpeechRecognitionEngine(info);
    var dictation = new DictationGrammar(); dictation.Name = "dictation";
    Engine.LoadGrammar(dictation);
    LoadCommands(vocab, info.Culture);
    Engine.SpeechHypothesized += delegate(object s, SpeechHypothesizedEventArgs e) {
      lock (Gate) { Guess = e.Result.Text; GuessConf = e.Result.Confidence; AnyConf = true; }
      Out(Said("partial"));
    };
    Engine.SpeechRecognized += delegate(object s, SpeechRecognizedEventArgs e) {
      lock (Gate) { Heard = (Heard + " " + e.Result.Text).Trim(); Guess = ""; HeardConf = Math.Min(HeardConf, e.Result.Confidence); AnyConf = true; }
      Out("{\"phrase\":" + Str(e.Result.Text) + ",\"grammar\":" + Str(e.Result.Grammar == null ? "" : e.Result.Grammar.Name) + ",\"confidence\":" + Num(e.Result.Confidence) + "}");
      Out(Said("partial"));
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
    // One recognizer has the microphone at a time: the wake word waits while the request is heard.
    WakeOff();
    Reset();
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
    if (cancel) Out("{\"cancelled\":true}"); else Out(Said("final"));
  }

  // CI: a WAV file instead of the microphone, from start to end.
  public static void File(string wave) {
    Reset();
    Engine.SetInputToWaveFile(wave);
    Completed.Reset();
    Engine.RecognizeAsync(RecognizeMode.Multiple);
    Completed.WaitOne(120000);
    lock (Gate) { Guess = ""; }
    Out(Said("final"));
  }
}
'@
if (-not [FlVoice]::Load($Vocab)) { exit 1 }
if ($Mode -eq "file") { [FlVoice]::File($Wave); exit 0 }
if ($Mode -eq "wakefile") { [FlVoice]::WakeFile($Wake, $Wave); exit 0 }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null -or $line -eq "quit") { [FlVoice]::Stop($true); break }
  switch ($line.Trim()) {
    "start" { [FlVoice]::Start($false) }
    "start-watch" { [FlVoice]::Start($true) }
    "stop" { [FlVoice]::Stop($false) }
    "cancel" { [FlVoice]::Stop($true) }
    "wake-on" { [FlVoice]::WakeOn($Wake) }
    "wake-off" { [FlVoice]::WakeOff() }
  }
}
`;

let psFile = null;
let vocabPath = null;
let wakePath = null;
let apps = [];
/** Writes `text` to `file` unless it already says that. */
function keep(file, text) {
  try { if (fs.readFileSync(file, 'utf8') === text) return; } catch { /* written below */ }
  fs.writeFileSync(file, text);
}
/**
 * PowerShell cannot read a script inside the app's archive: it is written once to a folder of the app's own,
 * beside the vocabulary (the Start menu's apps and the command words; `installed` stands in for the Start menu).
 */
function prepare(dir, installed) {
  if (process.platform !== 'win32') return null;
  fs.mkdirSync(dir, { recursive: true });
  psFile = path.join(dir, 'voice.ps1');
  keep(psFile, PS_SCRIPT);
  let names = installed;
  if (!names) { try { names = vocab.startMenuApps(); } catch { names = []; } }
  const v = vocab.vocabulary(names);
  apps = v.apps;
  vocabPath = path.join(dir, 'vocab.txt');
  keep(vocabPath, vocab.vocabFile(v));
  wakePath = path.join(dir, 'wake.txt');
  return psFile;
}

/**
 * The wake word's names, for the helper: each name's forms, one a line ("Fried Liver", "FriedLiver"), for the
 * Companion's own name and the editor's named agents ("Hey Pilot"). Read each time it turns on.
 */
function setWakeName(names) {
  if (!wakePath) throw new Error('voice-win: prepare() first');
  const all = (Array.isArray(names) ? names : [names]).flatMap((n) => wake.nameForms(n));
  keep(wakePath, [...new Set(all)].join('\n') + '\n');
  return wakePath;
}

/** The app names the recognizer was told about (for correcting near-misses). */
function knownApps() { return apps; }

/** A partial or final with near-miss app names put right; other events as they are. */
function corrected(e) {
  if ((e.kind !== 'partial' && e.kind !== 'final') || !e.text) return e;
  const text = vocab.correctAppNames(e.text, apps, e.confidence);
  return text === e.text ? e : { ...e, text, heard: e.text };
}

const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'];

/** Runs the helper and hands each checked line to `onEvent`. */
function runHelper(args, onEvent, onExit) {
  const all = [...args, ...(vocabPath ? ['-Vocab', vocabPath] : []), ...(wakePath && !args.includes('-Wake') ? ['-Wake', wakePath] : [])];
  const child = spawn('powershell.exe', [...PS_ARGS, psFile, ...all], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
  let buffer = '';
  let errors = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    if (buffer.length > 64 * 1024) buffer = '';
    for (const l of lines) { const e = voice.parseHelperLine(l.trim()); if (e) onEvent(corrected(e)); }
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
  /** Listens for "hey <name>" (setWakeName first) until wakeOff or a start. */
  wakeOn() { this.send('wake-on'); }
  wakeOff() { if (this.child) this.send('wake-off'); }
  stop() { if (this.child) this.send('stop'); }
  cancel() { if (this.child) this.send('cancel'); }
  dispose() { if (this.child) { try { this.child.stdin.write('quit\n'); } catch { /* gone */ } const c = this.child; setTimeout(() => c.kill(), 1500); this.child = null; } }
}

/**
 * CI: the words in a WAV file, heard by the same recognizer and corrected the same way. Resolves
 * { text, heard (before correction), confidence, phrases, grammar } or { error, code }.
 */
function transcribeFile(wave, timeoutMs = 150_000) {
  return new Promise((resolve) => {
    let result = null;
    const phrases = [];
    let grammar = null;
    const child = runHelper(['-Mode', 'file', '-Wave', wave], (e) => {
      if (e.kind === 'final') result = { text: e.text, heard: e.heard ?? e.text, confidence: e.confidence, phrases, grammar };
      else if (e.kind === 'error' && !result) result = { error: e.message, code: e.code };
      else if (e.kind === 'ready') console.log(`voice: recognizer ${e.recognizer} (${e.culture})`);
      else if (e.kind === 'phrase') phrases.push(e);
      else if (e.kind === 'grammar') grammar = e;
    }, (code, errors) => { clearTimeout(timer); resolve(result || { error: `the helper exited with ${code}: ${voice.clean(errors).slice(0, 400)}`, code: 'recognition' }); });
    const timer = setTimeout(() => { child.kill(); resolve(result || { error: 'timed out', code: 'recognition' }); }, timeoutMs);
  });
}

/**
 * CI: where "hey <name>" is said in a WAV file, heard by the wake word's own recognizer. Resolves
 * { wake: true, heard, confidence, endMs } (the first time it is heard, endMs where it ends in the audio),
 * { wake: false } or { wake: false, error, code }.
 */
function wakeFile(wave, name, timeoutMs = 150_000) {
  const file = setWakeName(name);
  return new Promise((resolve) => {
    let result = null;
    const child = runHelper(['-Mode', 'wakefile', '-Wave', wave, '-Wake', file], (e) => {
      if (e.kind === 'wake' && !result) result = { wake: true, heard: e.heard, confidence: e.confidence, endMs: e.endMs };
      else if (e.kind === 'error' && !result) result = { wake: false, error: e.message, code: e.code };
    }, (code, errors) => { clearTimeout(timer); resolve(result || (code === 0 ? { wake: false } : { wake: false, error: `the helper exited with ${code}: ${voice.clean(errors).slice(0, 400)}`, code: 'recognition' })); });
    const timer = setTimeout(() => { child.kill(); resolve(result || { wake: false, error: 'timed out', code: 'recognition' }); }, timeoutMs);
  });
}

/**
 * A PCM WAV file from `fromMs` on (CI: what was said after the wake word, as listening would start then). Returns the
 * new file, or null when the file is not a PCM WAV this can cut.
 */
function trimWave(src, dst, fromMs) {
  const b = fs.readFileSync(src);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') return null;
  let fmt = null;
  let data = null;
  for (let at = 12; at + 8 <= b.length; ) {
    const id = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') fmt = { at: at + 8, size };
    else if (id === 'data') { data = { at: at + 8, size: Math.min(size, b.length - at - 8) }; break; }
    at += 8 + size + (size % 2);
  }
  if (!fmt || !data) return null;
  const byteRate = b.readUInt32LE(fmt.at + 8);
  const align = b.readUInt16LE(fmt.at + 12) || 1;
  const skip = Math.min(data.size, Math.floor((byteRate * Math.max(0, fromMs)) / 1000 / align) * align);
  const pcm = b.subarray(data.at + skip, data.at + data.size);
  const head = Buffer.alloc(12 + 8 + fmt.size + 8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(head.length - 8 + pcm.length, 4);
  head.write('WAVE', 8, 'latin1');
  head.write('fmt ', 12, 'latin1');
  head.writeUInt32LE(fmt.size, 16);
  b.copy(head, 20, fmt.at, fmt.at + fmt.size);
  head.write('data', 20 + fmt.size, 'latin1');
  head.writeUInt32LE(pcm.length, 24 + fmt.size);
  fs.writeFileSync(dst, Buffer.concat([head, pcm]));
  return dst;
}

module.exports = { PS_SCRIPT, prepare, knownApps, corrected, WinListener, transcribeFile, setWakeName, wakeFile, trimWave };
