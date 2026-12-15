// "Take notes" on Windows: both sides of a call, heard on this PC. A fixed PowerShell script (no shell, nothing it
// is given is run) hosts two Windows desktop speech recognizers (System.Speech):
//   - "you": the default microphone;
//   - "others": what the PC plays, through WASAPI loopback of the default output device (the far side of the
//     call), converted in memory to 16 kHz mono and fed to the recognizer through a stream that lives in memory.
// The audio is never written to a file and never leaves the PC: only the words come out, one JSON object a line:
//   {"notes":"listening","you":true,"others":true}
//   {"hearing":"the words so far","who":"others"}   {"said":"a finished phrase","who":"you","at":1234,"confidence":0.8}
//   {"level":0.3,"who":"others"}   {"error":"…","code":"nodevice|audio|unavailable","who":"others"}   {"notes":"stopped"}
// Commands on stdin, one word a line: `stop`, `quit`.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const voice = require('./voice');

const NOTES_PS = String.raw`param([string]$Mode = "notes")
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Speech
$speech = [System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location
Add-Type -ReferencedAssemblies $speech -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Speech.AudioFormat;
using System.Speech.Recognition;
using System.Text;
using System.Threading;

// ---- WASAPI loopback: what the PC plays, as it plays it ----
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}
[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient {
  [PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
  [PreserveSig] int GetBufferSize(out uint frames);
  [PreserveSig] int GetStreamLatency(out long latency);
  [PreserveSig] int GetCurrentPadding(out uint padding);
  [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
  [PreserveSig] int GetMixFormat(out IntPtr format);
  [PreserveSig] int GetDevicePeriod(out long def, out long min);
  [PreserveSig] int Start();
  [PreserveSig] int Stop();
  [PreserveSig] int Reset();
  [PreserveSig] int SetEventHandle(IntPtr handle);
  [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
}
[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient {
  [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
  [PreserveSig] int ReleaseBuffer(uint frames);
  [PreserveSig] int GetNextPacketSize(out uint frames);
}

/** Audio for a recognizer, held in memory only: written by the capture, read by the recognizer, then gone. */
public class FeedStream : Stream {
  readonly Queue<byte[]> chunks = new Queue<byte[]>();
  readonly object gate = new object();
  byte[] current; int at; bool finished; long held;
  public void Feed(byte[] bytes) {
    lock (gate) {
      if (finished) return;
      if (held > 16000 * 2 * 30) { while (chunks.Count > 0) { held -= chunks.Dequeue().Length; } } // never more than 30 s behind
      chunks.Enqueue(bytes); held += bytes.Length; Monitor.PulseAll(gate);
    }
  }
  public void Finish() { lock (gate) { finished = true; Monitor.PulseAll(gate); } }
  public override int Read(byte[] buffer, int offset, int count) {
    lock (gate) {
      while ((current == null || at >= current.Length) && chunks.Count == 0 && !finished) Monitor.Wait(gate);
      if (current == null || at >= current.Length) {
        if (chunks.Count == 0) return 0;
        current = chunks.Dequeue(); held -= current.Length; at = 0;
      }
      int n = Math.Min(count, current.Length - at);
      Buffer.BlockCopy(current, at, buffer, offset, n);
      at += n;
      return n;
    }
  }
  public override bool CanRead { get { return true; } }
  public override bool CanSeek { get { return false; } }
  public override bool CanWrite { get { return false; } }
  public override long Length { get { return -1; } }
  public override long Position { get { return 0; } set { } }
  public override void Flush() { }
  public override long Seek(long offset, SeekOrigin origin) { return 0; }
  public override void SetLength(long value) { }
  public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
}

public static class Loopback {
  static volatile bool running;
  static string problem;
  static readonly ManualResetEvent ready = new ManualResetEvent(false);
  public static Action<float> Level = delegate { };
  /** What the sound output gives, for a check to report: its format, and at the end how much came and how loud. */
  public static string Format = "";
  public static long Packets, SilentPackets, Frames;
  public static double Peak;

  /** Starts capturing the default output into feed; null when it runs, else why not. */
  public static string Start(FeedStream feed) {
    running = true;
    var t = new Thread(delegate() { Run(feed); });
    t.IsBackground = true;
    t.SetApartmentState(ApartmentState.MTA);
    t.Start();
    if (!ready.WaitOne(10000)) return "the sound output did not answer";
    return problem;
  }
  public static void Stop() { running = false; }

  static void Fail(string why) { problem = why; ready.Set(); }

  static void Run(FeedStream feed) {
    IAudioClient client = null;
    try {
      var devices = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
      IMMDevice device;
      if (devices.GetDefaultAudioEndpoint(0, 0, out device) != 0 || device == null) { Fail("nodevice:This PC has no sound output to listen to."); return; }
      object o;
      Guid iidClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
      int hr = device.Activate(ref iidClient, 23, IntPtr.Zero, out o);
      if (hr != 0) { Fail("audio:The sound output could not be opened (" + hr.ToString("X") + ")."); return; }
      client = (IAudioClient)o;
      IntPtr fmt;
      client.GetMixFormat(out fmt);
      int tag = Marshal.ReadInt16(fmt, 0) & 0xFFFF;
      int channels = Marshal.ReadInt16(fmt, 2);
      int rate = Marshal.ReadInt32(fmt, 4);
      int align = Marshal.ReadInt16(fmt, 12);
      int bits = Marshal.ReadInt16(fmt, 14);
      bool isFloat = tag == 3;
      if (tag == 0xFFFE) {
        byte[] sub = new byte[16];
        Marshal.Copy(new IntPtr(fmt.ToInt64() + 24), sub, 0, 16);
        isFloat = new Guid(sub) == new Guid("00000003-0000-0010-8000-00aa00389b71");
      }
      Format = (isFloat ? "float" : "pcm") + " " + bits + "-bit, " + channels + " ch, " + rate + " Hz, block " + align;
      hr = client.Initialize(0, 0x00020000, 2000000, 0, fmt, IntPtr.Zero); // shared, loopback, 200 ms
      if (hr != 0) { Fail("audio:Listening to the sound output failed (" + hr.ToString("X") + ")."); return; }
      Guid iidCapture = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
      object c;
      client.GetService(ref iidCapture, out c);
      var capture = (IAudioCaptureClient)c;
      client.Start();
      ready.Set();
      double step = rate / 16000.0, phase = 0, sum = 0; int count = 0;
      var output = new List<byte>(8192);
      byte[] raw = new byte[0];
      long lastLevel = 0;
      while (running) {
        Thread.Sleep(20);
        uint packet;
        while (running && capture.GetNextPacketSize(out packet) == 0 && packet > 0) {
          IntPtr data; uint frames, flags; ulong p1, p2;
          if (capture.GetBuffer(out data, out frames, out flags, out p1, out p2) != 0) break;
          int bytes = (int)frames * align;
          if (raw.Length < bytes) raw = new byte[bytes];
          bool silent = (flags & 2) != 0;
          if (!silent) Marshal.Copy(data, raw, 0, bytes);
          capture.ReleaseBuffer(frames);
          Packets++; Frames += frames; if (silent) SilentPackets++;
          double energy = 0;
          for (int f = 0; f < frames; f++) {
            double s = 0;
            if (!silent) {
              for (int ch = 0; ch < channels; ch++) {
                int o2 = f * align + ch * (bits / 8);
                if (isFloat && bits == 32) s += BitConverter.ToSingle(raw, o2);
                else if (bits == 16) s += BitConverter.ToInt16(raw, o2) / 32768.0;
                else if (bits == 32) s += BitConverter.ToInt32(raw, o2) / 2147483648.0;
                else if (bits == 24) s += ((raw[o2] << 8 | raw[o2 + 1] << 16 | raw[o2 + 2] << 24) >> 8) / 8388608.0;
              }
              s /= channels;
            }
            energy += s * s;
            if (Math.Abs(s) > Peak) Peak = Math.Abs(s);
            sum += s; count++; phase += 1;
            if (phase >= step) {
              double v = Math.Max(-1, Math.Min(1, sum / count));
              short pcm = (short)(v * 32767);
              output.Add((byte)(pcm & 0xFF)); output.Add((byte)((pcm >> 8) & 0xFF));
              phase -= step; sum = 0; count = 0;
            }
          }
          if (output.Count >= 3200) { feed.Feed(output.ToArray()); output.Clear(); }
          long now = DateTime.UtcNow.Ticks / 10000;
          if (frames > 0 && now - lastLevel > 80) { lastLevel = now; Level((float)Math.Min(1, Math.Sqrt(energy / frames) * 4)); }
        }
      }
      if (output.Count > 0) feed.Feed(output.ToArray());
      client.Stop();
    } catch (Exception e) {
      Fail("audio:" + e.Message);
    } finally {
      feed.Finish();
    }
  }
}

public static class FlNotes {
  static readonly object Gate = new object();
  static SpeechRecognitionEngine You, Others;
  static FeedStream Feed;
  static long T0;
  static int Running = 0;
  static readonly ManualResetEvent YouDone = new ManualResetEvent(true), OthersDone = new ManualResetEvent(true);
  static long[] LastLevel = new long[2];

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
  static string Num(double f) { return Math.Max(0, Math.Min(1, f)).ToString("0.00", CultureInfo.InvariantCulture); }
  static long Now() { return DateTime.UtcNow.Ticks / 10000 - T0; }

  static RecognizerInfo Pick() {
    var all = SpeechRecognitionEngine.InstalledRecognizers();
    if (all.Count == 0) return null;
    foreach (var r in all) if (r.Culture.Name == CultureInfo.CurrentUICulture.Name) return r;
    foreach (var r in all) if (r.Culture.TwoLetterISOLanguageName == CultureInfo.CurrentUICulture.TwoLetterISOLanguageName) return r;
    foreach (var r in all) if (r.Culture.Name == "en-US") return r;
    return all[0];
  }

  static SpeechRecognitionEngine Engine(RecognizerInfo info, string who, ManualResetEvent done) {
    var e = new SpeechRecognitionEngine(info);
    e.LoadGrammar(new DictationGrammar());
    e.SpeechHypothesized += delegate(object s, SpeechHypothesizedEventArgs a) { Out("{\"hearing\":" + Str(a.Result.Text) + ",\"who\":\"" + who + "\"}"); };
    e.SpeechRecognized += delegate(object s, SpeechRecognizedEventArgs a) {
      Out("{\"said\":" + Str(a.Result.Text) + ",\"who\":\"" + who + "\",\"at\":" + Now() + ",\"confidence\":" + Num(a.Result.Confidence) + "}");
    };
    if (who == "you") e.AudioLevelUpdated += delegate(object s, AudioLevelUpdatedEventArgs a) { Level(0, a.AudioLevel / 100.0); };
    e.RecognizeCompleted += delegate(object s, RecognizeCompletedEventArgs a) { done.Set(); };
    return e;
  }

  static void Level(int i, double level) {
    long now = Now();
    if (now - LastLevel[i] < 80) return;
    LastLevel[i] = now;
    Out("{\"level\":" + Num(level) + ",\"who\":\"" + (i == 0 ? "you" : "others") + "\"}");
  }

  public static bool Start() {
    RecognizerInfo info;
    try { info = Pick(); } catch (Exception e) { Out("{\"error\":" + Str("Speech recognition isn't available on this PC: " + e.Message) + ",\"code\":\"unavailable\"}"); return false; }
    if (info == null) { Out("{\"error\":" + Str("This PC has no speech recognizer installed. Add a speech language in Settings > Time & language > Speech.") + ",\"code\":\"unavailable\"}"); return false; }
    T0 = DateTime.UtcNow.Ticks / 10000;
    bool others = false, you = false;
    // The other side of the call: what the PC plays.
    Feed = new FeedStream();
    Loopback.Level = delegate(float l) { Level(1, l); };
    string why = Loopback.Start(Feed);
    if (why == null) {
      try {
        Others = Engine(info, "others", OthersDone);
        Others.SetInputToAudioStream(Feed, new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
        OthersDone.Reset();
        Others.RecognizeAsync(RecognizeMode.Multiple);
        others = true;
      } catch (Exception e) { why = "audio:" + e.Message; Loopback.Stop(); }
    }
    if (why != null) {
      int colon = why.IndexOf(':');
      Out("{\"error\":" + Str(why.Substring(colon + 1)) + ",\"code\":\"" + why.Substring(0, colon) + "\",\"who\":\"others\"}");
    }
    // Your side: the microphone.
    try {
      You = Engine(info, "you", YouDone);
      You.SetInputToDefaultAudioDevice();
      YouDone.Reset();
      You.RecognizeAsync(RecognizeMode.Multiple);
      you = true;
    } catch (Exception e) {
      Out("{\"error\":" + Str("The microphone didn't start: " + e.Message) + ",\"code\":\"audio\",\"who\":\"you\"}");
    }
    if (!you && !others) return false;
    Running = 1;
    if (others) Out("{\"note\":" + Str("loopback: " + Loopback.Format) + "}");
    Out("{\"notes\":\"listening\",\"you\":" + (you ? "true" : "false") + ",\"others\":" + (others ? "true" : "false") + ",\"recognizer\":" + Str(info.Name) + "}");
    return true;
  }

  public static void Stop() {
    if (Interlocked.Exchange(ref Running, 0) == 0) return;
    Loopback.Stop();
    if (Feed != null) Feed.Finish();
    try { if (You != null) You.RecognizeAsyncStop(); } catch (Exception) { }
    try { if (Others != null) Others.RecognizeAsyncStop(); } catch (Exception) { }
    YouDone.WaitOne(5000);
    OthersDone.WaitOne(8000);
    try { if (You != null) You.SetInputToNull(); } catch (Exception) { }
    Out("{\"note\":" + Str("loopback: " + Loopback.Packets + " packets (" + Loopback.SilentPackets + " marked silent), " + Loopback.Frames + " frames, peak " + Loopback.Peak.ToString("0.000", CultureInfo.InvariantCulture)) + "}");
    Out("{\"notes\":\"stopped\"}");
  }
}
'@
if (-not [FlNotes]::Start()) { exit 1 }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null -or $line.Trim() -eq "quit" -or $line.Trim() -eq "stop") { [FlNotes]::Stop(); break }
}
`;

let psFile = null;
/** PowerShell cannot read a script inside the app's archive: it is written once to a folder of the app's own. */
function prepare(dir) {
  if (process.platform !== 'win32') return null;
  fs.mkdirSync(dir, { recursive: true });
  psFile = path.join(dir, 'notes.ps1');
  try { if (fs.readFileSync(psFile, 'utf8') === NOTES_PS) return psFile; } catch { /* written below */ }
  fs.writeFileSync(psFile, NOTES_PS);
  return psFile;
}

/**
 * Both sides of a call, through the helper. `onEvent` gets checked events: listening, hearing, said, level,
 * error, stopped, exit.
 */
class NotesListener {
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.child = null;
  }

  start() {
    if (!psFile) throw new Error('notes-win: prepare() first');
    if (this.child) return;
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psFile, '-Mode', 'notes'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    this.child = child;
    let buffer = '';
    let errors = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      if (buffer.length > 64 * 1024) buffer = '';
      for (const l of lines) { const e = voice.parseNotesLine(l.trim()); if (e) this.onEvent(e); }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { errors = (errors + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', (err) => this.onEvent({ kind: 'error', code: 'unavailable', who: '', message: `The notes helper didn't start: ${err.message}` }));
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      this.onEvent({ kind: 'exit', code, message: voice.clean(errors).slice(0, 300) });
    });
  }

  /** That's all: the last words come out, then `stopped`. */
  stop() {
    const c = this.child;
    if (!c) return;
    try { c.stdin.write('stop\n'); } catch { /* gone */ }
    setTimeout(() => { if (this.child === c) c.kill(); }, 15000);
  }

  get running() { return !!this.child; }
}

module.exports = { NOTES_PS, prepare, NotesListener };
