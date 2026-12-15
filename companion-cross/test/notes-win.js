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

// The WAV, rendered to the default output with WASAPI (shared mode, Windows converting its format), after
// unmuting that output and turning it up. Test-only: says what it found and did.
const PLAYER_PS = String.raw`Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevices { [PreserveSig] int EnumAudioEndpoints(int f, int m, out IntPtr d); [PreserveSig] int GetDefaultAudioEndpoint(int f, int r, out IDevice d); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IClient {
  [PreserveSig] int Initialize(int mode, int flags, long buffer, long period, IntPtr format, IntPtr session);
  [PreserveSig] int GetBufferSize(out uint frames);
  [PreserveSig] int GetStreamLatency(out long l);
  [PreserveSig] int GetCurrentPadding(out uint padding);
  [PreserveSig] int IsFormatSupported(int mode, IntPtr f, out IntPtr c);
  [PreserveSig] int GetMixFormat(out IntPtr f);
  [PreserveSig] int GetDevicePeriod(out long d, out long m);
  [PreserveSig] int Start();
  [PreserveSig] int Stop();
  [PreserveSig] int Reset();
  [PreserveSig] int SetEventHandle(IntPtr h);
  [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}
[ComImport, Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IRender { [PreserveSig] int GetBuffer(uint frames, out IntPtr data); [PreserveSig] int ReleaseBuffer(uint frames, uint flags); }
[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ICapture { [PreserveSig] int GetBuffer(out IntPtr d, out uint f, out uint fl, out ulong p1, out ulong p2); [PreserveSig] int ReleaseBuffer(uint f); [PreserveSig] int GetNextPacketSize(out uint f); }
[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionVolume { [PreserveSig] int SetMasterVolume(float v, ref Guid g); [PreserveSig] int GetMasterVolume(out float v); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid g); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IVolume {
  [PreserveSig] int RegisterControlChangeNotify(IntPtr n);
  [PreserveSig] int UnregisterControlChangeNotify(IntPtr n);
  [PreserveSig] int GetChannelCount(out uint c);
  [PreserveSig] int SetMasterVolumeLevel(float db, ref Guid g);
  [PreserveSig] int SetMasterVolumeLevelScalar(float v, ref Guid g);
  [PreserveSig] int GetMasterVolumeLevel(out float db);
  [PreserveSig] int GetMasterVolumeLevelScalar(out float v);
  [PreserveSig] int SetChannelVolumeLevel(uint c, float db, ref Guid g);
  [PreserveSig] int SetChannelVolumeLevelScalar(uint c, float v, ref Guid g);
  [PreserveSig] int GetChannelVolumeLevel(uint c, out float db);
  [PreserveSig] int GetChannelVolumeLevelScalar(uint c, out float v);
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid g);
  [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
/** Reads one endpoint (loopback of an output, or an input) and keeps the loudest sample, as float or 16-bit. */
class Listen {
  IClient client; ICapture capture; int align, bits; bool isFloat; public double Peak; public long Frames; public string Why = "";
  public Listen(IDevice dev, bool loopback) {
    object o; Guid ic = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    if (dev.Activate(ref ic, 23, IntPtr.Zero, out o) != 0) { Why = "no client"; return; }
    client = (IClient)o; IntPtr fmt; client.GetMixFormat(out fmt);
    int tag = Marshal.ReadInt16(fmt, 0) & 0xFFFF; align = Marshal.ReadInt16(fmt, 12); bits = Marshal.ReadInt16(fmt, 14);
    isFloat = tag == 3 || (tag == 0xFFFE && bits == 32);
    int hr = client.Initialize(0, loopback ? 0x00020000 : 0, 2000000, 0, fmt, IntPtr.Zero);
    if (hr != 0) { Why = "init " + hr.ToString("X"); client = null; return; }
    Guid icc = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"); client.GetService(ref icc, out o); capture = (ICapture)o; client.Start();
  }
  public void Drain() {
    if (capture == null) return;
    uint n;
    while (capture.GetNextPacketSize(out n) == 0 && n > 0) {
      IntPtr d; uint f, fl; ulong a, b;
      if (capture.GetBuffer(out d, out f, out fl, out a, out b) != 0) break;
      byte[] raw = new byte[f * align];
      if ((fl & 2) == 0) Marshal.Copy(d, raw, 0, raw.Length);
      capture.ReleaseBuffer(f); Frames += f;
      for (int i = 0; i + 4 <= raw.Length; i += bits / 8) {
        double v = isFloat ? BitConverter.ToSingle(raw, i) : (bits == 16 ? BitConverter.ToInt16(raw, i) / 32768.0 : BitConverter.ToInt32(raw, i) / 2147483648.0);
        if (Math.Abs(v) > Peak) Peak = Math.Abs(v);
      }
    }
  }
  public string Report() { return capture == null ? "not read (" + Why + ")" : Frames + " frames, peak " + Peak.ToString("0.000"); }
}
public static class FlPlay {
  public static string Play(string wav) {
    byte[] file = File.ReadAllBytes(wav);
    int at = 12, fmtAt = -1, fmtLen = 0, dataAt = -1, dataLen = 0;
    while (at + 8 <= file.Length) {
      string id = System.Text.Encoding.ASCII.GetString(file, at, 4); int len = BitConverter.ToInt32(file, at + 4);
      if (id == "fmt ") { fmtAt = at + 8; fmtLen = len; } else if (id == "data") { dataAt = at + 8; dataLen = Math.Min(len, file.Length - at - 8); }
      at += 8 + len + (len & 1);
    }
    if (fmtAt < 0 || dataAt < 0) return "not a WAV";
    int align = BitConverter.ToInt16(file, fmtAt + 12);
    IntPtr fmt = Marshal.AllocHGlobal(Math.Max(fmtLen, 18));
    Marshal.Copy(file, fmtAt, fmt, fmtLen); if (fmtLen < 18) Marshal.WriteInt16(fmt, 16, 0);
    IDevice dev; ((IDevices)new Enumerator()).GetDefaultAudioEndpoint(0, 0, out dev);
    object o; Guid g = Guid.Empty;
    Guid iv = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A"); dev.Activate(ref iv, 23, IntPtr.Zero, out o);
    var vol = (IVolume)o; bool mute; float level; vol.GetMute(out mute); vol.GetMasterVolumeLevelScalar(out level);
    string report = "output was " + (mute ? "muted" : "not muted") + " at volume " + level.ToString("0.00");
    vol.SetMute(false, ref g); vol.SetMasterVolumeLevelScalar(1f, ref g);
    Guid ic = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"); dev.Activate(ref ic, 23, IntPtr.Zero, out o);
    var client = (IClient)o;
    int hr = client.Initialize(0, unchecked((int)0x88000000), 2000000, 0, fmt, IntPtr.Zero); // shared; Windows converts the WAV's format
    if (hr != 0) return report + "; render setup failed " + hr.ToString("X");
    uint total; client.GetBufferSize(out total);
    Guid ir = new Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"); client.GetService(ref ir, out o);
    var render = (IRender)o;
    Guid isv = new Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8");
    if (client.GetService(ref isv, out o) == 0) {
      var session = (ISessionVolume)o; bool sm; float sv; session.GetMute(out sm); session.GetMasterVolume(out sv);
      report += "; its session was " + (sm ? "muted" : "not muted") + " at " + sv.ToString("0.00");
      session.SetMute(false, ref g); session.SetMasterVolume(1f, ref g);
    }
    // Listening, in this same process, to the output's loopback and to the default input (the cable's other end).
    var back = new Listen(dev, true);
    IDevice input; var inputs = (IDevices)new Enumerator();
    Listen mic = inputs.GetDefaultAudioEndpoint(1, 0, out input) == 0 && input != null ? new Listen(input, false) : null;
    int frames = dataLen / align, sent = 0;
    client.Start();
    while (sent < frames) {
      back.Drain(); if (mic != null) mic.Drain();
      uint padding; client.GetCurrentPadding(out padding);
      int room = (int)(total - padding), n = Math.Min(room, frames - sent);
      if (n > 0) { IntPtr buf; if (render.GetBuffer((uint)n, out buf) == 0) { Marshal.Copy(file, dataAt + sent * align, buf, n * align); render.ReleaseBuffer((uint)n, 0); sent += n; } }
      Thread.Sleep(10);
    }
    for (int i = 0; i < 100; i++) { uint padding; client.GetCurrentPadding(out padding); back.Drain(); if (mic != null) mic.Drain(); if (padding == 0) break; Thread.Sleep(20); }
    for (int i = 0; i < 25; i++) { back.Drain(); if (mic != null) mic.Drain(); Thread.Sleep(20); }
    client.Stop();
    report += "; its own loopback read " + back.Report() + "; the default input read " + (mic == null ? "nothing (none)" : mic.Report());
    return report + "; rendered " + sent + " frames (" + (sent * 1000L / Math.Max(1, BitConverter.ToInt32(file, fmtAt + 4))) + " ms)";
  }
}
'@
[FlPlay]::Play($env:VOICE_WAV)`;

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
  let playedReport = '';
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
      // Nothing came through: the default output's mute and volume are set (and said), and the WAV is rendered
      // straight to that output through WASAPI, the same API the loopback listens with.
      playedReport = ps(PLAYER_PS, { VOICE_WAV: wave }).trim();
      console.log('notes-win: WASAPI render:', playedReport);
      for (let i = 0; i < 32 && !both(); i++) await sleep(250);
      console.log('notes-win: while it played (WASAPI to the default output):', JSON.stringify(seen));
    }
    listener.stop();
    for (let i = 0; i < 80 && !events.some((e) => e.kind === 'stopped' || e.kind === 'exit'); i++) await sleep(250);
    console.log('notes-win: helper said after start', JSON.stringify(events.slice(1, 12)));
    const others = events.filter((e) => e.kind === 'said' && e.who === 'others').map((e) => e.text).join(' ');
    const silent = /own loopback read \d+ frames, peak 0\.000/.test(playedReport) && seen.others.loudest === 0;
    const yours = events.filter((e) => e.kind === 'said' && e.who === 'you').map((e) => e.text).join(' ');
    console.log(`notes-win: played "${SAID}"; others heard "${others}"; you (microphone) heard "${yours}"`);
    if (silent && !others) {
      // The sound card is there and listened to, but nothing played on this runner reaches it: even the player's own
      // loopback of the output it renders to reads only zeros. Nothing to recognize, so this part can't be checked.
      skip(`the virtual sound card is installed and the loopback runs, but this runner's audio engine mixes only silence onto it (${playedReport})`);
    } else {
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
