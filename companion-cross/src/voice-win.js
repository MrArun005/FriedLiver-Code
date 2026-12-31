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
// For whisper (whisper.js): `capture-on` / `capture-off` hand over the microphone's own samples, {"pcm":"<base64>"}
// every 50 ms (16 kHz mono 16-bit, in memory only) after {"capturing":true,"front":"<app in front>"}; `watch-space`
// says when Space is let go meanwhile; the wake word's line then also says where it ended in them ("micMs").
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
using System.Diagnostics;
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
      // A first line of "*": the name alone wakes it too (the greeting is optional).
      // A line of "!": Fewer False Wakes (on by default): dictation beside the wake grammar, so ordinary speech is heard as itself.
      bool bare = false, strict = false;
      foreach (string line in System.IO.File.ReadAllLines(file)) { string n = line.Trim(); if (n == "*") { bare = true; continue; } if (n == "!") { strict = true; continue; } if (n.Length > 0 && n.Length <= 40 && !names.Contains(n)) names.Add(n); }
      if (names.Count == 0) { Out("{\"error\":\"no wake word is set\",\"code\":\"recognition\"}"); return false; }
      WakeEngine = new SpeechRecognitionEngine(Info);
      var phrase = new GrammarBuilder(); phrase.Culture = Info.Culture;
      phrase.Append(new Choices("hey", "hi", "okay"), bare ? 0 : 1, 1);
      // The name once, never "once or twice": a grammar fits whatever follows to its own words, and with a second name
      // allowed it took the request's first words for it (CI: "Hey Maya, open Notepad and type hello" came back as
      // "hey Maya Maya" ending at 2035 ms, leaving "And type hello"; "hey Thor" had ended at 868 ms). The name said
      // again ("Maya, Maya, open Notes") is taken off the words after the wake instead (stripWake, wake.matchWake).
      phrase.Append(new Choices(names.ToArray()));
      var g = new Grammar(phrase); g.Name = "wake";
      WakeEngine.LoadGrammar(g);
      // Everything else people say, so ordinary speech is heard as itself and not forced into the wake phrase: with the
      // wake grammar alone, "open the browser and search for the weather" came back as "okay <name>" at 0.85.
      if (strict) { try { var other = new DictationGrammar(); other.Name = "other"; WakeEngine.LoadGrammar(other); } catch (Exception) { } }
      // guess: the wake grammar's early guess in this utterance, when it already held the name; cleared once the
      // utterance ends (not on SpeechDetected, which CI's runner raised after the first guess on a cold start). Said in one breath ("Hey Thor, open Notepad and type hello"), dictation may
      // take the whole sentence in the end and garble the name ("paperwork all the notepad"), but the wake grammar's
      // early guess held "hey Thor" (0.58); for ordinary speech its guesses never got past the greeting alone ("okay").
      string guess = null; float guessSure = 0f; long guessEnd = 0;
      WakeEngine.SpeechHypothesized += delegate(object s, SpeechHypothesizedEventArgs e) {
        if (WakeDebug) Console.Error.WriteLine("wake-debug guess " + (e.Result.Grammar == null ? "?" : e.Result.Grammar.Name) + " " + e.Result.Confidence.ToString("0.00", CultureInfo.InvariantCulture) + " " + e.Result.Text);
        if (!strict || guess != null || e.Result.Grammar == null || e.Result.Grammar.Name != "wake" || e.Result.Confidence < GuessFloor) return;
        if (NameEnd(e.Result, names) < 0) return;
        guess = e.Result.Text; guessSure = e.Result.Confidence;
        // Where the guess ends, should hearing the utterance again fail (it did on CI's runner, and the whole sentence
        // was taken for the wake word): the guess's own audio, else how far the recognizer had heard when it guessed.
        guessEnd = 0;
        try { if (e.Result.Audio != null) guessEnd = (long)(e.Result.Audio.AudioPosition + e.Result.Audio.Duration).TotalMilliseconds; } catch (Exception) { }
        if (guessEnd <= 0) { try { guessEnd = (long)WakeEngine.RecognizerAudioPosition.TotalMilliseconds; } catch (Exception) { } }
        if (WakeDebug) Console.Error.WriteLine("wake-debug guess ends " + guessEnd.ToString(CultureInfo.InvariantCulture) + " ms");
      };
      // The utterance ended: the wake grammar's own result, the phrase in dictation's words, or an early guess, timed
      // by hearing the utterance's audio again with the wake grammar alone (where the name ends: what follows is the request).
      EventHandler<RecognitionEventArgs> ended = delegate(object s, RecognitionEventArgs e) {
        if (WakeDebug && e.Result != null) Console.Error.WriteLine("wake-debug " + (e is SpeechRecognizedEventArgs ? "heard " : "rejected ") + (e.Result.Grammar == null ? "?" : e.Result.Grammar.Name) + " " + e.Result.Confidence.ToString("0.00", CultureInfo.InvariantCulture) + " " + e.Result.Text);
        string guessed = guess; float guessedSure = guessSure; long guessedEnd = guessEnd;
        guess = null;
        if (e.Result == null) return;
        long end = 0;
        float sure = e.Result.Confidence;
        string heard = e.Result.Text;
        bool recognized = e is SpeechRecognizedEventArgs && e.Result.Grammar != null;
        int last; float wordsSure; string said;
        if (recognized && e.Result.Grammar.Name == "wake") {
          try { end = (long)(e.Result.Audio.AudioPosition + e.Result.Audio.Duration).TotalMilliseconds; } catch (Exception) { }
        } else if (strict && recognized && WakeIn(e.Result, names, bare, out last, out wordsSure, out said)) {
          sure = wordsSure; heard = said;
          end = WakeEndIn(e.Result.Audio, phrase);
          if (end <= 0) end = WordsEnd(e.Result, last);
        } else if (guessed != null) {
          sure = guessedSure; heard = guessed;
          end = WakeEndIn(e.Result.Audio, phrase);
          if (WakeDebug) Console.Error.WriteLine("wake-debug heard again: " + end.ToString(CultureInfo.InvariantCulture) + " ms");
          if (end <= 0) end = guessedEnd;
          if (end <= 0) { try { end = (long)(e.Result.Audio.AudioPosition + e.Result.Audio.Duration).TotalMilliseconds; } catch (Exception) { } }
        } else return;
        if (sure < (heard == guessed ? GuessFloor : 0.5f)) return;
        TellWake(heard, sure, end);
      };
      WakeEngine.SpeechRecognized += delegate(object s, SpeechRecognizedEventArgs e) { ended(s, e); };
      WakeEngine.SpeechRecognitionRejected += delegate(object s, SpeechRecognitionRejectedEventArgs e) { ended(s, e); };
      WakeEngine.RecognizeCompleted += delegate(object s, RecognizeCompletedEventArgs e) { WakeCompleted.Set(); };
      return true;
    } catch (Exception e) { Out("{\"error\":" + Str("The wake word didn't start: " + e.Message) + ",\"code\":\"recognition\"}"); return false; }
  }

  /** FL_WAKE_DEBUG=1 (CI, when a wake check fails): each guess and result of the wake recognizer, on stderr. */
  static readonly bool WakeDebug = Environment.GetEnvironmentVariable("FL_WAKE_DEBUG") == "1";

  /**
   * The least confidence an early guess holding the name needs. Real wakes were guessed at 0.57-0.78 on a laptop and
   * at 0.30 to 0.50 on CI's runner (printed rounded: the 0.30 one was not taken at a floor of 0.3). Ordinary speech
   * never had a guess with the name in it at any confidence: 7 people reading 20 s each (test/voice-demo.js) and 17
   * sentences that the wake grammar alone took for "okay/hi Jarvis". The Companion's sensitivity decides above this
   * (Normal 0.45, Low 0.75: wake-controls.js).
   */
  const float GuessFloor = 0.2f;

  static void TellWake(string heard, float sure, long end) {
    // Where it ended in the microphone's own samples too, when they are being taken (whisper: what follows is the request).
    string mic = "";
    if (Capturing && WakeStartTicks > 0) mic = ",\"micMs\":" + Math.Max(0L, end - (MicStartTicks - WakeStartTicks) * 1000 / Stopwatch.Frequency).ToString(CultureInfo.InvariantCulture);
    Out("{\"wake\":true,\"heard\":" + Str(heard) + ",\"confidence\":" + Num(sure) + ",\"endMs\":" + end.ToString(CultureInfo.InvariantCulture) + mic + ",\"front\":" + Str(Front()) + "}");
  }

  /** Where "hey <name>" ends in an utterance's audio (ms in the whole stream), heard again by the wake grammar alone; 0 when it cannot say. */
  static long WakeEndIn(RecognizedAudio audio, GrammarBuilder phrase) {
    if (audio == null) return 0;
    try {
      using (var ms = new System.IO.MemoryStream())
      using (var again = new SpeechRecognitionEngine(Info)) {
        audio.WriteToWaveStream(ms); ms.Position = 0;
        again.LoadGrammar(new Grammar(phrase));
        again.SetInputToWaveStream(ms);
        var r = again.Recognize();
        if (r != null && r.Audio != null) return (long)(audio.AudioPosition + r.Audio.AudioPosition + r.Audio.Duration).TotalMilliseconds;
      }
    } catch (Exception) { }
    return 0;
  }

  /** Where words 0..last end in the audio (ms), or 0 when the recognizer cannot say. */
  static long WordsEnd(RecognitionResult r, int last) {
    try { var w = r.GetAudioForWordRange(r.Words[0], r.Words[last]); return (long)(w.AudioPosition + w.Duration).TotalMilliseconds; }
    catch (Exception) { }
    try { return (long)(r.Audio.AudioPosition + r.Audio.Duration).TotalMilliseconds; } catch (Exception) { return 0; }
  }

  /** The index of a name's last word in a wake-grammar result ("hey Thor" → 1), or -1 when it holds no name yet ("hey"). */
  static int NameEnd(RecognitionResult r, List<string> names) {
    var words = new List<string>();
    foreach (RecognizedWordUnit u in r.Words) words.Add(Plain(u.Text));
    foreach (string name in names) {
      var parts = new List<string>();
      foreach (string p in name.Split(' ')) { string q = Plain(p); if (q.Length > 0) parts.Add(q); }
      if (parts.Count == 0) continue;
      for (int at = 0; at + parts.Count <= words.Count; at++) {
        bool all = true;
        for (int k = 0; k < parts.Count; k++) if (words[at + k] != parts[k]) { all = false; break; }
        if (all) return at + parts.Count - 1;
      }
    }
    return -1;
  }

  static string Plain(string w) {
    var b = new System.Text.StringBuilder();
    foreach (char c in w.ToLowerInvariant()) if (Char.IsLetterOrDigit(c) || c == '\'') b.Append(c);
    return b.ToString();
  }

  /**
   * The wake phrase in dictation's words: a greeting then a name's words anywhere; at the very start, a word
   * dictation writes for a quick "hey" ("the", "a", "they") then the name; with bare, the name
   * as the first words. sure: the name's own words' confidence; said: "hey <name> <the rest>" (or "<name> <the rest>"
   * when bare), as wake.js matches it.
   */
  static bool WakeIn(RecognitionResult r, List<string> names, bool bare, out int last, out float sure, out string said) {
    last = -1; sure = 0f; said = "";
    var words = new List<string>();
    foreach (RecognizedWordUnit u in r.Words) words.Add(Plain(u.Text));
    string[] greetings = { "hey", "hi", "hay", "okay", "ok" };
    string[] heyHeard = { "the", "a", "he", "they", "eh", "ay" };
    foreach (string name in names) {
      var parts = new List<string>();
      foreach (string p in name.Split(' ')) { string q = Plain(p); if (q.Length > 0) parts.Add(q); }
      if (parts.Count == 0) continue;
      for (int at = 0; at + parts.Count <= words.Count; at++) {
        bool greeted = at > 0 && (Array.IndexOf(greetings, words[at - 1]) >= 0 || (at == 1 && Array.IndexOf(heyHeard, words[0]) >= 0));
        if (!greeted && !(bare && at == 0)) continue;
        bool all = true;
        for (int k = 0; k < parts.Count; k++) if (words[at + k] != parts[k]) { all = false; break; }
        if (!all) continue;
        last = at + parts.Count - 1;
        float sum = 0f;
        for (int k = at; k <= last; k++) sum += r.Words[k].Confidence;
        sure = sum / parts.Count;
        var b = new System.Text.StringBuilder(greeted ? "hey " + name : name);
        for (int k = last + 1; k < r.Words.Count; k++) b.Append(" ").Append(r.Words[k].Text);
        said = b.ToString();
        return true;
      }
    }
    return false;
  }

  public static void WakeOn(string file) {
    if (Waking || Listening) return;
    if (!LoadWake(file)) return;
    try { WakeEngine.SetInputToDefaultAudioDevice(); }
    catch (Exception e) { Out("{\"error\":" + Str("The microphone didn't start: " + e.Message) + ",\"code\":\"audio\"}"); return; }
    WakeCompleted.Reset();
    WakeEngine.RecognizeAsync(RecognizeMode.Multiple);
    WakeStartTicks = Stopwatch.GetTimestamp();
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


  // ---- The microphone's own samples, for whisper (whisper.js), while voice-win.js asks for them: 16 kHz mono 16-bit,
  // 50 ms at a time, out as base64 on stdout. Held in memory only, here and in the app; never written anywhere. ----
  [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr h, uint dev, byte[] fmt, IntPtr cb, IntPtr inst, uint flags);
  [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr h, IntPtr hdr, uint size);
  [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(IntPtr h, IntPtr hdr, uint size);
  [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr h, IntPtr hdr, uint size);
  [DllImport("winmm.dll")] static extern int waveInStart(IntPtr h);
  [DllImport("winmm.dll")] static extern int waveInReset(IntPtr h);
  [DllImport("winmm.dll")] static extern int waveInClose(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  static volatile bool Capturing = false;
  static Thread MicThread;
  static long WakeStartTicks = 0;
  static long MicStartTicks = 0;
  const int Bufs = 8;
  const int BufBytes = 1600;

  /** The app in front (its process name), for the editor's instant commands ("scroll down" there). */
  static string Front() {
    try {
      uint pid;
      GetWindowThreadProcessId(GetForegroundWindow(), out pid);
      return pid == 0 ? "" : System.Diagnostics.Process.GetProcessById((int)pid).ProcessName;
    } catch (Exception) { return ""; }
  }

  public static void CaptureOn() {
    if (Capturing) return;
    var fmt = new byte[18];
    BitConverter.GetBytes((short)1).CopyTo(fmt, 0);
    BitConverter.GetBytes((short)1).CopyTo(fmt, 2);
    BitConverter.GetBytes(16000).CopyTo(fmt, 4);
    BitConverter.GetBytes(32000).CopyTo(fmt, 8);
    BitConverter.GetBytes((short)2).CopyTo(fmt, 12);
    BitConverter.GetBytes((short)16).CopyTo(fmt, 14);
    var ready = new AutoResetEvent(false);
    IntPtr h;
    int r = waveInOpen(out h, 0xFFFFFFFF, fmt, ready.SafeWaitHandle.DangerousGetHandle(), IntPtr.Zero, 0x00050000);
    if (r != 0) { ready.Dispose(); Out("{\"error\":" + Str("The microphone didn't start (waveIn error " + r + ")") + ",\"code\":\"audio\"}"); return; }
    int size = IntPtr.Size == 8 ? 48 : 32;
    int recAt = IntPtr.Size + 4;
    int flagsAt = IntPtr.Size * 2 + 8;
    var hdrs = new IntPtr[Bufs];
    for (int i = 0; i < Bufs; i++) {
      hdrs[i] = Marshal.AllocHGlobal(size);
      for (int k = 0; k < size; k++) Marshal.WriteByte(hdrs[i], k, 0);
      Marshal.WriteIntPtr(hdrs[i], 0, Marshal.AllocHGlobal(BufBytes));
      Marshal.WriteInt32(hdrs[i], IntPtr.Size, BufBytes);
      waveInPrepareHeader(h, hdrs[i], (uint)size);
      waveInAddBuffer(h, hdrs[i], (uint)size);
    }
    Capturing = true;
    MicStartTicks = Stopwatch.GetTimestamp();
    waveInStart(h);
    Out("{\"capturing\":true,\"front\":" + Str(Front()) + "}");
    MicThread = new Thread(delegate() {
      int next = 0;
      var bytes = new byte[BufBytes];
      while (Capturing) {
        ready.WaitOne(200);
        while (Capturing) {
          IntPtr hd = hdrs[next];
          if ((Marshal.ReadInt32(hd, flagsAt) & 1) == 0) break;
          int n = Marshal.ReadInt32(hd, recAt);
          if (n > 0) { Marshal.Copy(Marshal.ReadIntPtr(hd, 0), bytes, 0, n); Out("{\"pcm\":\"" + Convert.ToBase64String(bytes, 0, n) + "\"}"); }
          waveInUnprepareHeader(h, hd, (uint)size);
          Marshal.WriteInt32(hd, flagsAt, 0);
          Marshal.WriteInt32(hd, recAt, 0);
          waveInPrepareHeader(h, hd, (uint)size);
          waveInAddBuffer(h, hd, (uint)size);
          next = (next + 1) % Bufs;
        }
      }
      waveInReset(h);
      for (int i = 0; i < Bufs; i++) {
        waveInUnprepareHeader(h, hdrs[i], (uint)size);
        IntPtr data = Marshal.ReadIntPtr(hdrs[i], 0);
        for (int k = 0; k < BufBytes; k++) Marshal.WriteByte(data, k, 0);
        Marshal.FreeHGlobal(data);
        Marshal.FreeHGlobal(hdrs[i]);
      }
      Array.Clear(bytes, 0, bytes.Length);
      waveInClose(h);
      ready.Dispose();
    });
    MicThread.IsBackground = true;
    MicThread.Start();
  }

  public static void CaptureOff() {
    if (!Capturing) return;
    Capturing = false;
    if (MicThread != null) MicThread.Join(3000);
    MicThread = null;
    Out("{\"capturing\":false}");
  }

  /** Hold to talk while the samples are taken: Space going up ends it. */
  public static void WatchSpace() {
    var watch = new Thread(delegate() {
      while (Capturing && (GetAsyncKeyState(0x20) & 0x8000) != 0) Thread.Sleep(25);
      if (Capturing) Out("{\"released\":true}");
    });
    watch.IsBackground = true;
    watch.Start();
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
  if ($line -eq $null -or $line -eq "quit") { [FlVoice]::CaptureOff(); [FlVoice]::Stop($true); break }
  switch ($line.Trim()) {
    "start" { [FlVoice]::Start($false) }
    "start-watch" { [FlVoice]::Start($true) }
    "stop" { [FlVoice]::Stop($false) }
    "cancel" { [FlVoice]::Stop($true) }
    "wake-on" { [FlVoice]::WakeOn($Wake) }
    "wake-off" { [FlVoice]::WakeOff() }
    "capture-on" { [FlVoice]::CaptureOn() }
    "capture-off" { [FlVoice]::CaptureOff() }
    "watch-space" { [FlVoice]::WatchSpace() }
  }
}
`;

let psFile = null;
let vocabPath = null;
let wakePath = null;
let apps = [];
let installedApps = []; // the Start menu's (or `installed`), for whisper's prompt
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
  installedApps = vocab.hintApps(names);
  vocabPath = path.join(dir, 'vocab.txt');
  keep(vocabPath, vocab.vocabFile(v));
  wakePath = path.join(dir, 'wake.txt');
  return psFile;
}

/**
 * The wake word's names, for the helper: each name's forms, one a line ("Fried Liver", "FriedLiver"), for the
 * Companion's own name and the editor's named agents ("Hey Pilot"). Read each time it turns on.
 */
/** bare: the name alone wakes it too, when a name is long enough (wake.bareAllowed); the helper reads a first line of "*". */
function setWakeName(names, bare = false, strict = false) {
  if (!wakePath) throw new Error('voice-win: prepare() first');
  const list = Array.isArray(names) ? names : [names];
  const all = list.flatMap((n) => wake.nameForms(n));
  const head = (bare && list.some(wake.bareAllowed) ? '*\n' : '') + (strict ? '!\n' : '');
  keep(wakePath, head + [...new Set(all)].join('\n') + '\n');
  return wakePath;
}

/** The app names the recognizer was told about (for correcting near-misses). */
function knownApps() { return apps; }
/** The installed apps for whisper's prompt, those people name often first (vocab.hintApps). */
function hintApps() { return installedApps; }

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
  child.stderr.on('data', (d) => { errors = (errors + d).slice(process.env.FL_WAKE_DEBUG === '1' ? -16000 : -2000); });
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
function wakeFile(wave, name, timeoutMs = 150_000, bare = false, strict = false) {
  const file = setWakeName(name, bare, strict);
  return new Promise((resolve) => {
    let result = null;
    const child = runHelper(['-Mode', 'wakefile', '-Wave', wave, '-Wake', file], (e) => {
      if (e.kind === 'wake' && !result) result = { wake: true, heard: e.heard, confidence: e.confidence, endMs: e.endMs };
      else if (e.kind === 'error' && !result) result = { wake: false, error: e.message, code: e.code };
    }, (code, errors) => { clearTimeout(timer); const debug = process.env.FL_WAKE_DEBUG === '1' ? { debug: errors } : {}; resolve(result ? { ...result, ...debug } : (code === 0 ? { wake: false, ...debug } : { wake: false, error: `the helper exited with ${code}: ${voice.clean(errors).slice(0, 400)}`, code: 'recognition' })); });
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


// ---------- whisper (whisper.js): the wake word stays with the recognizer above; the request is transcribed here ----------
const whisper = require('./whisper');
const vad = require('./vad');
const unfinished = require('./unfinished');

// "Hey" as whisper may write it when it hears the end of it: "A Fox", "Pay Fox", "A-Fox" (a short word, then the name).
const GREETING = /^(?:okay|\p{L}{1,3})[\s,.!?-]+/iu;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The name at the very start of text, with what follows it up to the next word, as a pattern; one per name form. */
const nameHeads = (names) => names.flatMap((x) => wake.nameForms(x)).map((n) => new RegExp(`^${escapeRe(n).replace(/\s+/g, '\\s*')}(?![\\p{L}\\p{N}])[\\s,.!?]*`, 'iu'));
/** The name said again at once ("Maya, Maya, open Notes", "Maya, hey Maya, …"): every repeat at the start taken off. */
function dropRepeats(text, heads) {
  for (let t = text; ;) {
    const g = t.replace(/^(?:hey|hi|hay|okay|ok)[\s,.!?-]+/iu, '');
    const re = heads.find((h) => h.test(g));
    if (!re) return t;
    t = g.replace(re, '');
  }
}
/**
 * "Hey Maya" as whisper base.en wrote it on spoken clips ("He myr gross."): the greeting and one of these spellings, at the
 * very start. Only in what is heard after she was woken: the wake word itself is not made any easier.
 */
const HEARD_AS_MAYA = /^(?:hey|he|hay|hi|ey|pay)[\s,.!?-]+(?:myr|meyer|mayer|mya|maia)(?![\p{L}\p{N}'])/iu;
const lettersOf = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/**
 * What was said after her name, when she was called more than once ("Hey Maya, what is …? Hey Maya, what is …?": nothing
 * had come of the first, and both were heard as one): each of them, the same said again only once. Null when once.
 */
function sayings(text, names) {
  const forms = names.flatMap((x) => wake.nameForms(x)).map((n) => escapeRe(n).replace(/\s+/g, '\\s*')).join('|');
  if (!forms) return null;
  const said = text.split(new RegExp(`(?:${wake.GREETINGS.join('|')})[\\s,.!?-]+(?:${forms})(?![\\p{L}\\p{N}])[\\s,.!?]*`, 'iu')).slice(1).map((x) => x.trim()).filter((x) => lettersOf(x));
  return said.length < 2 ? null : said.filter((x, i) => !i || lettersOf(x) !== lettersOf(said[i - 1])).join(' ');
}

/**
 * What came after the wake word, when whisper heard the end of it too ("…Fox. Make the button blue." → "Make the
 * button blue."), the name said again right after it taken off too ("Maya. Maya, open Notes." → "open Notes.").
 */
function stripWake(text, names) {
  const t = names.some((n) => wake.cleanName(n) === wake.MAYA) ? String(text || '').trim().replace(HEARD_AS_MAYA, 'Hey Maya') : String(text || '').trim();
  const all = sayings(t, names);
  if (all) return all;
  const m = wake.matchWakeAny(t, names);
  if (m && t.length - m.rest.length <= 40) return m.rest;
  const heads = nameHeads(names);
  for (const head of [t, t.replace(GREETING, '')]) {
    const re = heads.find((h) => h.test(head));
    if (re) return dropRepeats(head.replace(re, ''), heads);
  }
  return t;
}
/** Whisper ends a finished sentence with its mark; a cut-off thought usually has none. */
const finished = (text) => /[.?!]["')\]]?$/.test(text);

const RING_MS = 8000;
/** After a request in a conversation, the microphone stays open this long for what comes at once. */
const STAY_MS = 2000;
const BYTES_PER_MS = 32;
/** With COMPANION_DEBUG: what the listener did with a wake and what whisper heard (the Linux Hey Maya check prints it). */
const debug = (...a) => { if (process.env.COMPANION_DEBUG) console.log('listener:', ...a); };

const LIVE_MS = 600;
/**
 * Same events as WinListener (listening, partial, final, level, released, wake, error…), with the words from whisper.
 * The helper's wake word listens as before and the helper also hands over the microphone's samples (`capture-on`),
 * kept in a short ring in memory (8 s) so a request said in the same breath as "Hey Fox" is heard from its first word.
 * Hands-free (the wake word, a click on the mic): at the first 300 ms pause the words so far are transcribed; when
 * whisper says the sentence is finished and the person has not gone on, that is the final, at once ("early final").
 * Words that stop mid-thought ("Hi, please open.", "find the": unfinished.js) are never an early final, and the end
 * waits for longEndMs of quiet instead of endMs, so a pause in the middle of a request does not end it.
 * Holding the shortcut: transcribed when it is let go. Nothing is written anywhere; the samples go when it is done.
 * It ends the utterance itself, by the quiet in the sound (`endsItself`): main.js does not end it by the time of its
 * last words, which come only at pauses.
 */
class WhisperListener {
  /**
   * names, apps, recent: for whisper's prompt (whisper.prompt), asked each time; recent is what was said lately.
   * hearing: the Hearing choice's { beam, timeoutMs } (whisper.hearingOptions), asked each time.
   * pauseMs: the quiet after which the words so far are transcribed (a number, or asked at each start).
   * endMs: the quiet that ends a request; longEndMs: the quiet that ends one whose words stop mid-thought.
   */
  constructor(onEvent, { bin, model, names = () => [], apps = () => [], recent = () => [], hearing = () => ({}), transcribeImpl = whisper.transcribe, pauseMs = 300, endMs = 1500, longEndMs = 3000, onFailure = () => {}, live = null, helper, muted = () => false, stays = () => false } = {}) {
    // muted(): true while Maya's own voice may be in the microphone (main.js herVoice): that sound is heard as quiet.
    Object.assign(this, { onEvent, bin, model, names, apps, recent, hearing, transcribeImpl, pauseMs, endMs, longEndMs, onFailure, muted, stays, live });
    this.goesOn = null; // where the last request ended, while the microphone stays open after it
    this.closing = null;
    this.waking = false;
    this.wakeWords = null;
    this.epBase = 0; // the byte of the capture its endpointer began at
    this.endsItself = true;
    this.passing = null; // the gen whose words are being made at a pause
    this.quietCame = null; // the gen whose long quiet came while its words were being made
    this.helper = helper ? helper((e) => this.fromHelper(e)) : new WinListener((e) => this.fromHelper(e));
    this.ring = [];
    this.ringBytes = 0;
    this.capturedBytes = 0; // since capture-on
    this.capturing = false;
    this.wakeCut = null; // { at: byte offset in the capture, time }
    this.active = false;
    this.turn = 0; // bumps at each start: what whisper still does for an earlier request is not this one's
    this.gen = 0; // bumps when the speech goes on: older transcripts are dropped
    this.best = null; // { gen, text }
    this.namedText = null; // the last words whisper heard after the name (namedMark)
    this.front = '';
    this.working = 0; // transcriptions on their way for this request (busy)
  }

  fromHelper(e) {
    switch (e.kind) {
      case 'pcm': return this.samples(e.pcm);
      case 'capturing':
        this.capturing = e.on;
        if (e.on) { this.capturedBytes = 0; this.ring = []; this.ringBytes = 0; if (e.front) this.front = e.front; }
        return;
      case 'wake':
        if (e.front) this.front = e.front;
        this.wakeWords = typeof e.rest === 'string' ? { text: e.rest, sure: Number(e.restSure) || 0, untilMs: e.spokeUntilMs } : null;
        this.wakeCut = this.capturing && Number.isSafeInteger(e.micMs) ? { at: e.micMs * BYTES_PER_MS, time: Date.now() } : null;
        debug(`wake "${e.heard || ''}" micMs ${e.micMs} capturing ${this.capturing} captured ${this.capturedBytes} B, ring ${this.ringBytes} B`);
        return this.onEvent(e);
      // The recognizer's own words are not used here.
      case 'partial': case 'final': case 'phrase': case 'listening': case 'level': return undefined;
      default: return this.onEvent(e);
    }
  }

  samples(pcm) {
    // Her own voice is never a request or the start of one: silence in its place, so the timing stays as it was.
    if (this.muted()) pcm = Buffer.alloc(pcm.length);
    this.ring.push({ at: this.capturedBytes, pcm });
    this.capturedBytes += pcm.length;
    this.ringBytes += pcm.length;
    while (this.ringBytes > RING_MS * BYTES_PER_MS && this.ring.length > 1) { const old = this.ring.shift(); old.pcm.fill(0); this.ringBytes -= old.pcm.length; }
    if (this.active) this.feed(pcm);
  }

  /** Sound that was kept, all at once: only how things stand at its end counts, not every pause in it (each cost a run of whisper). */
  catchUp(pieces) {
    this.catching = true;
    for (const p of pieces) this.feed(p);
    this.catching = false;
    const { ep } = this;
    if (!ep || !ep.heardSpeech || this.hold) return;
    if (ep.paused) this.pass();
    if (this.active && this.ep === ep && ep.ended) this.quiet();
  }

  feed(pcm) {
    const heard = this.ep.heardSpeech;
    const events = this.ep.push(pcm);
    if (!heard && this.ep.heardSpeech) this.onEvent({ kind: 'speech' });
    if (this.live && !this.catching) void this.soFar();
    if (this.catching) { for (const ev of events) if (ev.type === 'resume') this.gen++; return; }
    this.onEvent({ kind: 'level', level: this.ep.level });
    for (const ev of events) {
      if (ev.type === 'resume') this.gen++;
      else if (ev.type === 'pause' && !this.hold) this.pass();
      else if (ev.type === 'end' && !this.hold) this.quiet();
    }
  }

  /** While they still speak, the words so far by the quick ear (`live`), to be shown and nothing else: {kind: 'sofar'}. */
  async soFar() {
    const { ep, turn } = this;
    if (this.glancing || !ep.heardSpeech || ep.paused || Date.now() - (this.glanced || 0) < LIVE_MS) return;
    this.glancing = true;
    this.glanced = Date.now();
    try {
      const said = stripWake((await this.live(Buffer.from(ep.audio()))).text, this.names());
      if (this.active && turn === this.turn && this.ep === ep && !ep.paused && said) this.onEvent({ kind: 'sofar', text: said });
    } catch { /* the words come at the pause all the same */ }
    this.glancing = false;
  }

  /** Speech heard just before this listening began (over Maya: main.js bargeIn): the start of the request. */
  before(pcm) { if (this.active) this.catchUp([pcm]); }

  /** Whether speech was heard in this utterance: from then on it ends itself (`endsItself`). */
  get speaking() { return !!(this.active && this.ep && this.ep.heardSpeech); }

  /**
   * The pause: the words so far, at once. A finished sentence with no more speech is the final; words that stop
   * mid-thought are not, and the end then waits for the longer quiet.
   */
  async pass() {
    const gen = this.gen;
    this.passing = gen;
    const text = this.known() ?? await this.words();
    if (this.passing === gen) this.passing = null;
    if (text == null || !this.active || gen !== this.gen) return;
    this.best = { gen, text };
    this.onEvent(corrected({ kind: 'partial', text, ...this.wordEnd(), ...this.namedMark(text) }));
    // Taken as "stop" (main.js controlHeard): it was cancelled there.
    if (!this.active) return;
    const open = unfinished.isUnfinished(text);
    const wasLong = !!this.ep && this.ep.endMs === this.longEndMs;
    if (this.ep) this.ep.setEnd(open ? this.longEndMs : this.endMs);
    if (!this.hold && finished(text) && !open) return this.done(text);
    // The quiet that ends it came while these words were being made: it ends now, unless they stop mid-thought and
    // the longer quiet has not passed yet (it ends then: quiet()).
    if (this.quietCame === gen) {
      this.quietCame = null;
      if (!open || wasLong) this.stop();
    }
  }

  /** The quiet that ends the speech: the final, unless the words so far stop mid-thought and want the longer quiet. */
  quiet() {
    const gen = this.gen;
    if (this.passing === gen) { this.quietCame = gen; return; }
    const b = this.best && this.best.gen === gen ? this.best : null;
    if (b && unfinished.isUnfinished(b.text) && this.ep && this.ep.endMs !== this.longEndMs) { this.ep.setEnd(this.longEndMs); return; }
    this.stop();
  }

  /**
   * The words the wake word's own look heard after the name, when nothing was said since and it was sure of each: the
   * same sound need not be transcribed again (about a second). Else null.
   */
  known() {
    const w = this.wakeWords;
    this.wakeWords = null;
    if (!w || w.sure < 0.5 || !finished(w.text) || Math.abs(this.epBase / BYTES_PER_MS + this.ep.speechEndMs - w.untilMs) > 150) return null;
    this.namedText = w.text;
    debug(`the words are known from the wake word: "${w.text}"`);
    return w.text;
  }

  /** { named: true } when these words came after the name, taken off the front (stripWake): said to her by name. */
  namedMark(text) { return this.namedText != null && text === this.namedText ? { named: true } : {}; }

  /** whisper is working on this utterance's words now: main.js does not end it by its clock meanwhile. */
  get busy() { return this.active && this.working > 0; }

  async words(again = false) {
    const audio = this.ep.audio();
    if (!audio.length) { debug('words: the endpointer kept no audio'); return ''; }
    const turn = this.turn;
    this.working++;
    try {
      const { beam, timeoutMs } = this.hearing() || {};
      const r = await this.transcribeImpl(Buffer.from(audio), { bin: this.bin, model: this.model, promptText: whisper.prompt(this.names(), this.apps(), this.recent()), ...(beam ? { beam } : {}), ...(timeoutMs ? { timeoutMs } : {}) });
      const said = stripWake(r.text, this.names());
      debug(`whisper on ${audio.length} B: "${r.text}" -> "${said}"`);
      if (turn === this.turn && said !== String(r.text || '').trim()) this.namedText = said;
      return said;
    } catch (err) {
      // The request it was for is over (dropped, or the next one began): its failure does not end the next one.
      if (!this.active || turn !== this.turn) return null;
      // Out of time on a busy computer: once more, before what was said is lost.
      if (/timed out/.test(String(err && err.message)) && !again) return this.words(true);
      this.onFailure(err);
      this.onEvent({ kind: 'error', code: 'recognition', message: `Speech to text didn't work: ${voice.clean(err.message).slice(0, 200)}` });
      this.end();
      return null;
    } finally {
      if (turn === this.turn) this.working--;
    }
  }

  /** { wordEndAt }: when the last word ended, by the sound itself; what the times are counted from (timing.js). */
  wordEnd() { return this.ep && this.ep.heardSpeech ? { wordEndAt: Date.now() - (this.ep.nowMs - this.ep.speechEndMs) } : {}; }

  done(text) {
    const ended = this.wordEnd();
    // In a conversation the microphone stays open for a moment, so that what is said before she listens again is not
    // lost (start): its beginning was cut off.
    const from = this.ep && this.ep.heardSpeech ? this.epBase + (this.ep.speechEndMs + 200) * BYTES_PER_MS : null;
    const stays = from != null && this.capturing && !!this.stays();
    this.end(stays);
    this.goesOn = stays ? { at: from, time: Date.now() } : null;
    if (stays) { clearTimeout(this.closing); this.closing = setTimeout(() => { if (!this.active && !this.waking) this.helper.send('capture-off'); }, STAY_MS); this.closing.unref?.(); }
    this.onEvent(corrected({ kind: 'final', text, ...ended, ...(this.front ? { front: this.front } : {}), ...this.namedMark(text) }));
  }

  end(stays = false) {
    this.active = false;
    this.gen++;
    this.ep?.clear();
    this.ep = null;
    if (!stays) this.helper.send('capture-off');
  }

  start(watchSpace) {
    // Still active here only when a stop waits for whisper's words while main.js has already ended that request by
    // its own clock and begun the next one: those words are the last request's. They are dropped (stop and pass check
    // the gen), and this one starts afresh; before, it did not start at all, and the late words ended it as its own
    // final, so the last request went to FriedLiver twice.
    const stale = this.active;
    if (stale) { this.gen++; this.ep?.clear(); }
    this.turn++;
    this.working = 0;
    this.active = true;
    this.hold = !!watchSpace;
    this.best = null;
    this.namedText = null;
    this.passing = null;
    this.quietCame = null;
    this.ep = new vad.Endpointer({ pauseMs: typeof this.pauseMs === 'function' ? this.pauseMs() : this.pauseMs, endMs: this.endMs });
    this.helper.send('wake-off');
    // The stop sent capture-off; the helper may not have said so yet. Asking again is harmless (both helpers ignore it).
    if (!this.capturing || stale) this.helper.send('capture-on');
    if (this.hold) this.helper.send('watch-space');
    this.onEvent({ kind: 'listening' });
    // Said in one breath with the wake word: from where the wake word ended.
    // Or going on from the last request, from where that ended.
    const cut = this.wakeCut && Date.now() - this.wakeCut.time < 6000 ? this.wakeCut.at : this.goesOn && this.capturing && Date.now() - this.goesOn.time < STAY_MS ? this.goesOn.at : null;
    if (!this.wakeCut) this.wakeWords = null;
    this.wakeCut = null;
    this.goesOn = null;
    clearTimeout(this.closing);
    this.epBase = cut ?? this.capturedBytes;
    let fed = 0;
    if (cut != null) {
      const kept = [];
      for (const r of this.ring) { const from = Math.max(0, cut - r.at); if (from < r.pcm.length) { fed += r.pcm.length - from; kept.push(r.pcm.subarray(from)); } }
      if (kept.length && cut < this.ring[0].at) this.epBase = this.ring[0].at;
      this.catchUp(kept);
    }
    debug(`start: cut ${cut} B, ring from ${this.ring.length ? this.ring[0].at : '-'} to ${this.capturedBytes} B, fed ${fed} B, capturing ${this.capturing}`);
  }

  async stop() {
    if (!this.active) return;
    const gen = this.gen;
    const ready = this.best && this.best.gen === gen ? this.best.text : null;
    this.helper.send('capture-off');
    const text = ready != null ? ready : await this.words();
    // Dropped, or a new request started while whisper worked (start): not this one's final.
    if (text == null || !this.active || gen !== this.gen) return;
    this.done(text);
  }

  cancel() {
    if (!this.active) return;
    this.end();
    this.onEvent({ kind: 'cancelled' });
  }

  wakeOn() { this.waking = true; this.helper.wakeOn(); this.helper.send('capture-on'); }
  /** stays: a request is about to be heard, so the microphone stays open. */
  wakeOff(stays = false) { this.waking = false; this.helper.wakeOff(); if (!stays && !this.active && this.capturing) this.helper.send('capture-off'); }
  dispose() { clearTimeout(this.closing); this.active = false; this.ring = []; this.helper.dispose(); }
}

/**
 * CI: speech from a file through the same endpointing and whisper, as the app would hear it live. At each pause the
 * words so far are transcribed (timed); speech going on drops them. Resolves { text, latencyMs (from the end of the
 * speech to the words: the pause waited plus whisper's time), whisperMs, early (the final came at a pause, before a
 * long silence), dropped (transcripts dropped because speech went on) }. apps, recent: for the prompt, as the app
 * gives them; beam, timeoutMs: a Hearing choice's (whisper.hearingOptions), else Fast's.
 */
async function replay(pcm, { bin, model, names = [], apps = [], recent = [], beam = 1, timeoutMs = 30_000, pauseMs = 300, chunkMs = 50, transcribeImpl = whisper.transcribe } = {}) {
  const promptText = whisper.prompt(names, apps, recent);
  const ep = new vad.Endpointer({ pauseMs });
  let last = null;
  let dropped = 0;
  for (let at = 0; at < pcm.length; at += chunkMs * BYTES_PER_MS) {
    for (const ev of ep.push(pcm.subarray(at, Math.min(pcm.length, at + chunkMs * BYTES_PER_MS)))) {
      if (ev.type === 'resume' && last) { dropped++; last = null; }
      if (ev.type === 'pause') {
        const r = await transcribeImpl(Buffer.from(ep.audio()), { bin, model, promptText, beam, timeoutMs });
        last = { text: stripWake(r.text, names), whisperMs: r.ms, waited: ev.atMs - ep.speechEndMs };
      }
    }
  }
  if (!last) {
    const r = await transcribeImpl(Buffer.from(ep.audio()), { bin, model, promptText, beam, timeoutMs });
    last = { text: stripWake(r.text, names), whisperMs: r.ms, waited: pauseMs };
  }
  return { text: last.text, whisperMs: last.whisperMs, latencyMs: last.waited + last.whisperMs, early: finished(last.text) && !unfinished.isUnfinished(last.text), dropped };
}

module.exports = { PS_SCRIPT, prepare, knownApps, hintApps, corrected, WinListener, WhisperListener, replay, stripWake, transcribeFile, setWakeName, wakeFile, trimWave };
