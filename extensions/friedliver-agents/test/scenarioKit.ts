// Pieces of the owner's scenario test (scenario.test.ts) that are not the scenario itself: the desktop recorder (the
// app-control benchmark's: ffmpeg avfoundation / gdigrab, else screencapture -v, else stills), a PNG reader for the
// drawing check, the tic-tac-toe the "agent" types, the nature drawing's strokes, and the canvas apps shipped for a
// runner that has no drawing app (Freeform is tried first on the Mac, Paint on Windows).
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { winPowerShell } from '../src/host/system';

const MAC = process.platform === 'darwin';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- The recorder (as appControlTasks.test.ts records the benchmark) ----

const SHOT_PS = String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:FL_SHOT_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`;

export class Recorder {
  private video: { proc: ChildProcess; file: string; kind: string } | undefined;
  /** When the video's first frame was asked for (epoch ms), and its file once stopped. */
  startedAt = 0;
  file = '';
  private stills = 0;
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  get kind(): string {
    return this.video?.kind ?? 'stills only';
  }

  /** A picture of the whole desktop, numbered; returns its file (or '' when none could be taken). */
  still(label: string): string {
    const file = path.join(this.dir, `${String(++this.stills).padStart(3, '0')}-${label.replace(/[^\w.-]+/g, '-').slice(0, 70)}.png`);
    try {
      if (MAC) execFileSync('/usr/sbin/screencapture', ['-x', file], { timeout: 15_000, stdio: 'ignore' });
      else execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', SHOT_PS], { env: { ...process.env, FL_SHOT_FILE: file }, timeout: 60_000, stdio: 'ignore', windowsHide: true });
      return existsSync(file) ? file : '';
    } catch {
      return '';
    }
  }

  /** desktop.mp4: ffmpeg (avfoundation on the Mac, gdigrab on Windows), else screencapture -v on the Mac; 10 fps. */
  async start(): Promise<void> {
    const ffmpeg = onPath('ffmpeg');
    const out = path.join(this.dir, 'desktop.mp4');
    const small = ['-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+frag_keyframe+empty_moov'];
    const tries: { kind: string; file: string; cmd: string; args: string[] }[] = [];
    if (MAC && ffmpeg) tries.push({ kind: 'ffmpeg avfoundation', file: out, cmd: ffmpeg, args: ['-y', '-loglevel', 'error', '-f', 'avfoundation', '-framerate', '10', '-capture_cursor', '1', '-i', 'Capture screen 0:none', ...small, out] });
    if (MAC) tries.push({ kind: 'screencapture -v (30 minutes at most)', file: path.join(this.dir, 'desktop.mov'), cmd: '/usr/sbin/screencapture', args: ['-v', '-V', '1800', '-x', '-k', path.join(this.dir, 'desktop.mov')] });
    if (!MAC && ffmpeg) tries.push({ kind: 'ffmpeg gdigrab', file: out, cmd: ffmpeg, args: ['-y', '-loglevel', 'error', '-f', 'gdigrab', '-framerate', '10', '-draw_mouse', '1', '-i', 'desktop', ...small, out] });
    for (const t of tries) {
      const at = Date.now();
      const proc = spawn(t.cmd, t.args, { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true });
      let exited = false;
      proc.on('exit', () => (exited = true));
      proc.on('error', () => (exited = true));
      await sleep(4000);
      if (!exited) {
        this.video = { proc, file: t.file, kind: t.kind };
        this.startedAt = at;
        this.file = t.file;
        console.log(`Recording the desktop with ${t.kind} to ${t.file}`);
        return;
      }
      console.log(`::warning::${t.kind} did not keep recording here`);
    }
    console.log('::warning::No video recorder here: stills only.');
  }

  /** Stops the video so its file is finished ("q" for ffmpeg); whatever does not stop in time is killed. */
  async stop(): Promise<void> {
    if (!this.video) return;
    const { proc, file } = this.video;
    const done = new Promise<void>((r) => (proc.exitCode !== null ? r() : proc.on('exit', () => r())));
    proc.stdin?.end('q\n');
    await Promise.race([done, sleep(30_000)]);
    if (proc.exitCode === null) proc.kill('SIGINT');
    await Promise.race([done, sleep(5_000)]);
    if (proc.exitCode === null) proc.kill('SIGKILL');
    proc.unref();
    console.log(`Video: ${file} (${existsSync(file) ? `${Math.round(statSync(file).size / 1024)} KB` : 'not written'})`);
  }
}

export function onPath(name: string): string | undefined {
  try {
    return execFileSync(MAC ? '/usr/bin/which' : 'where.exe', [name], { encoding: 'utf8' }).split(/\r?\n/)[0].trim() || undefined;
  } catch {
    return undefined;
  }
}

// ---- PNG pixels (8-bit gray, RGB, gray+alpha or RGBA, not interlaced: what screencapture and System.Drawing write) ----

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, row after row. */
  rgba: Buffer;
}

export function readPng(bytes: Buffer): Pixels | null {
  if (bytes.length < 33 || bytes.readUInt32BE(0) !== 0x89504e47) return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const depth = bytes[24];
  const color = bytes[25];
  const interlace = bytes[28];
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[color];
  if (depth !== 8 || !channels || interlace !== 0) return null;
  const idat: Buffer[] = [];
  for (let at = 8; at + 12 <= bytes.length; ) {
    const len = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (type === 'IDAT') idat.push(bytes.subarray(at + 8, at + 8 + len));
    if (type === 'IEND') break;
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rgba = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const filter = raw[start];
    const row = Buffer.from(raw.subarray(start + 1, start + 1 + stride));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[i] = (row[i] + add) & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const s = x * channels;
      if (channels >= 3) {
        rgba[o] = row[s];
        rgba[o + 1] = row[s + 1];
        rgba[o + 2] = row[s + 2];
        rgba[o + 3] = channels === 4 ? row[s + 3] : 255;
      } else {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = row[s];
        rgba[o + 3] = channels === 2 ? row[s + 1] : 255;
      }
    }
    prev = row;
  }
  return { width, height, rgba };
}

/** How many pixels of a box (fractions of each image) differ clearly between two pictures of the same size. */
export function changedPixels(a: Pixels, b: Pixels, box = { x0: 0, y0: 0, x1: 1, y1: 1 }): number {
  if (a.width !== b.width || a.height !== b.height) return -1;
  let n = 0;
  const [x0, x1] = [Math.floor(box.x0 * a.width), Math.ceil(box.x1 * a.width)];
  const [y0, y1] = [Math.floor(box.y0 * a.height), Math.ceil(box.y1 * a.height)];
  for (let y = Math.max(0, y0); y < Math.min(a.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(a.width, x1); x++) {
      const o = (y * a.width + x) * 4;
      const d = Math.abs(a.rgba[o] - b.rgba[o]) + Math.abs(a.rgba[o + 1] - b.rgba[o + 1]) + Math.abs(a.rgba[o + 2] - b.rgba[o + 2]);
      if (d > 90) n++;
    }
  }
  return n;
}

/** Whether a picture is all one colour (a window screenshot of an app that draws on the GPU can come back black). */
export function plain(p: Pixels): boolean {
  const [r, g, b] = [p.rgba[0], p.rgba[1], p.rgba[2]];
  for (let i = 0; i < p.rgba.length; i += 4 * 97) if (Math.abs(p.rgba[i] - r) + Math.abs(p.rgba[i + 1] - g) + Math.abs(p.rgba[i + 2] - b) > 24) return false;
  return true;
}

// ---- What the "agent" types: a tic-tac-toe in one HTML file ----

export const TICTACTOE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Tic-tac-toe</title>
<style>
  body { font-family: system-ui, sans-serif; text-align: center; background: #f4f6fb; color: #1d2330; }
  #board { display: grid; grid-template-columns: repeat(3, 96px); gap: 8px; justify-content: center; margin: 24px; }
  button.cell { width: 96px; height: 96px; font-size: 48px; border-radius: 12px; border: 2px solid #34507a; background: white; }
  #status { font-size: 22px; font-weight: 600; }
</style>
</head>
<body>
<h1>Tic-tac-toe</h1>
<div id="board"></div>
<p id="status" role="status">X to play</p>
<button id="reset">New game</button>
<script>
  const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const status = document.getElementById('status');
  let cells = [];
  let turn = 'X';
  let over = false;
  function winner() {
    for (const [a, b, c] of lines) {
      const v = cells[a].textContent;
      if (v && v === cells[b].textContent && v === cells[c].textContent) return v;
    }
    return cells.every((cell) => cell.textContent) ? 'draw' : '';
  }
  function play(i) {
    if (over || cells[i].textContent) return;
    cells[i].textContent = turn;
    const w = winner();
    if (w === 'draw') { status.textContent = 'Draw!'; over = true; }
    else if (w) { status.textContent = w + ' wins!'; over = true; }
    else { turn = turn === 'X' ? 'O' : 'X'; status.textContent = turn + ' to play'; }
  }
  function reset() {
    const board = document.getElementById('board');
    board.innerHTML = '';
    cells = [];
    turn = 'X';
    over = false;
    status.textContent = 'X to play';
    for (let i = 0; i < 9; i++) {
      const b = document.createElement('button');
      b.className = 'cell';
      b.setAttribute('aria-label', 'Cell ' + (i + 1));
      b.onclick = () => play(i);
      board.appendChild(b);
      cells.push(b);
    }
  }
  document.getElementById('reset').onclick = reset;
  reset();
</script>
</body>
</html>
`;

/** The editor's settings for the run, as a person who types code by hand would have them: nothing typed for them. */
export const EDITOR_SETTINGS = {
  'workbench.startupEditor': 'none',
  'workbench.welcomePage.walkthroughs.openOnInstall': false,
  'workbench.tips.enabled': false,
  'workbench.enableExperiments': false,
  'workbench.editor.languageDetection': false,
  'security.workspace.trust.enabled': false,
  'window.restoreWindows': 'none',
  'update.mode': 'none',
  'telemetry.telemetryLevel': 'off',
  'extensions.ignoreRecommendations': true,
  'chat.disableAIFeatures': true,
  'files.simpleDialog.enable': true,
  'editor.autoClosingBrackets': 'never',
  'editor.autoClosingQuotes': 'never',
  'editor.autoClosingComments': 'never',
  'editor.autoSurround': 'never',
  'editor.autoIndent': 'none',
  'editor.formatOnType': false,
  'editor.quickSuggestions': { other: false, comments: false, strings: false },
  'editor.suggestOnTriggerCharacters': false,
  'editor.wordBasedSuggestions': 'off',
  'editor.acceptSuggestionOnEnter': 'off',
  'editor.parameterHints.enabled': false,
  'editor.inlineSuggest.enabled': false,
  'editor.linkedEditing': false,
  'editor.minimap.enabled': false,
  'html.autoClosingTags': false,
  'html.autoCreateQuotes': false,
  'emmet.showExpandedAbbreviation': 'never',
};

// ---- The nature drawing: strokes in [0, 1]², each at most 200 points ----

const circle = (cx: number, cy: number, r: number, n = 40, from = 0, to = Math.PI * 2): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = from + ((to - from) * i) / n;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  });

/** Sun and rays, two hills, a tree (trunk and crown), a cloud, grass and two birds. */
export function natureStrokes(): { what: string; points: [number, number][] }[] {
  const out: { what: string; points: [number, number][] }[] = [];
  out.push({ what: 'the sun', points: circle(0.82, 0.18, 0.07) });
  // The rays in one stroke: out and back along each, round the sun.
  out.push({ what: 'the rays of the sun', points: Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4).flatMap((t) => [[0.82 + 0.09 * Math.cos(t), 0.18 + 0.09 * Math.sin(t)], [0.82 + 0.13 * Math.cos(t), 0.18 + 0.13 * Math.sin(t)], [0.82 + 0.09 * Math.cos(t), 0.18 + 0.09 * Math.sin(t)]] as [number, number][]) });
  out.push({ what: 'a hill', points: circle(0.3, 0.95, 0.32, 40, Math.PI, Math.PI * 2) });
  out.push({ what: 'another hill', points: circle(0.72, 0.98, 0.3, 40, Math.PI, Math.PI * 2) });
  out.push({ what: 'the trunk of a tree', points: [[0.47, 0.72], [0.47, 0.5], [0.53, 0.5], [0.53, 0.72]] });
  out.push({ what: 'the crown of the tree', points: circle(0.5, 0.4, 0.12, 50) });
  out.push({ what: 'a cloud', points: [...circle(0.22, 0.18, 0.06, 16, Math.PI, Math.PI * 2), ...circle(0.32, 0.15, 0.07, 16, Math.PI, Math.PI * 2), ...circle(0.42, 0.18, 0.06, 16, Math.PI, Math.PI * 2), [0.48, 0.2], [0.16, 0.2]] });
  out.push({ what: 'grass', points: Array.from({ length: 21 }, (_, i) => [0.05 + i * 0.045, i % 2 ? 0.86 : 0.82] as [number, number]) });
  out.push({ what: 'a bird', points: [[0.6, 0.12], [0.63, 0.15], [0.66, 0.12]] });
  out.push({ what: 'another bird', points: [[0.66, 0.24], [0.69, 0.27], [0.72, 0.24]] });
  return out;
}

// ---- Canvas apps for a runner without a drawing app ----

/** macOS: "FL Whiteboard.app" in ~/Applications, built from Swift here: white, a green pen, the stroke count in its title. */
export function buildMacWhiteboard(home: string): string {
  const app = path.join(home, 'Applications', 'FL Whiteboard.app');
  const bin = path.join(app, 'Contents', 'MacOS');
  mkdirSync(bin, { recursive: true });
  const src = path.join(path.dirname(app), 'fl-whiteboard.swift');
  writeFileSync(
    src,
    `import AppKit
final class Canvas: NSView {
    var strokes: [[NSPoint]] = []
    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func draw(_ dirty: NSRect) {
        NSColor.white.setFill()
        bounds.fill()
        NSColor(calibratedRed: 0.12, green: 0.45, blue: 0.22, alpha: 1).setStroke()
        for s in strokes where !s.isEmpty {
            let p = NSBezierPath()
            p.lineWidth = 5
            p.lineCapStyle = .round
            p.lineJoinStyle = .round
            p.move(to: s[0])
            for pt in s.dropFirst() { p.line(to: pt) }
            p.stroke()
        }
    }
    override func mouseDown(with e: NSEvent) { strokes.append([convert(e.locationInWindow, from: nil)]); needsDisplay = true }
    override func mouseDragged(with e: NSEvent) { if !strokes.isEmpty { strokes[strokes.count - 1].append(convert(e.locationInWindow, from: nil)) }; needsDisplay = true }
    override func mouseUp(with e: NSEvent) { window?.title = "FL Whiteboard — \\(strokes.count) strokes" }
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let window = NSWindow(contentRect: NSRect(x: 180, y: 140, width: 960, height: 640), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
window.title = "FL Whiteboard"
window.contentView = Canvas()
window.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
app.run()
`,
  );
  execFileSync('/usr/bin/swiftc', ['-O', '-o', path.join(bin, 'FL Whiteboard'), src], { timeout: 600_000 });
  writeFileSync(
    path.join(app, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>FL Whiteboard</string>
<key>CFBundleIdentifier</key><string>dev.friedliver.test.whiteboard</string>
<key>CFBundleName</key><string>FL Whiteboard</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
`,
  );
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app], { stdio: 'ignore' });
  return app;
}

/** Windows: FLWhiteboard.exe (WinForms, compiled here by PowerShell) and a Start menu shortcut "FL Whiteboard". */
export function buildWinWhiteboard(dir: string): string {
  const exe = path.join(dir, 'FLWhiteboard.exe');
  const cs = String.raw`using System; using System.Drawing; using System.Drawing.Drawing2D; using System.Windows.Forms;
public class FlBoard : Form {
  Bitmap ink; Point last; bool down; int strokes;
  public FlBoard() {
    Text = "FL Whiteboard"; Width = 1000; Height = 700; StartPosition = FormStartPosition.Manual; Left = 140; Top = 90;
    DoubleBuffered = true; BackColor = Color.White;
    ink = new Bitmap(2600, 1700); using (var g = Graphics.FromImage(ink)) g.Clear(Color.White);
    MouseDown += (s, e) => { if (e.Button == MouseButtons.Left) { down = true; last = e.Location; } };
    MouseMove += (s, e) => {
      if (!down) return;
      using (var g = Graphics.FromImage(ink)) using (var p = new Pen(Color.FromArgb(30, 115, 56), 5)) {
        g.SmoothingMode = SmoothingMode.AntiAlias; p.StartCap = LineCap.Round; p.EndCap = LineCap.Round; g.DrawLine(p, last, e.Location);
      }
      last = e.Location; Invalidate();
    };
    MouseUp += (s, e) => { if (down) { down = false; strokes++; Text = "FL Whiteboard - " + strokes + " strokes"; } };
  }
  protected override void OnPaint(PaintEventArgs e) { e.Graphics.DrawImage(ink, 0, 0); }
  [STAThread] public static void Main() { Application.EnableVisualStyles(); Application.Run(new FlBoard()); }
}`;
  const ps = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition $env:FL_CS -ReferencedAssemblies System.Windows.Forms, System.Drawing -OutputAssembly $env:FL_EXE -OutputType WindowsApplication
$programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $programs 'FL Whiteboard.lnk'))
$s.TargetPath = $env:FL_EXE
$s.Save()`;
  execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', ps], { env: { ...process.env, FL_CS: cs, FL_EXE: exe }, timeout: 300_000, windowsHide: true });
  return exe;
}

// ---- What an agent reads: the outline (as appControlTasks.test.ts parses it) ----

export interface OutlineNode {
  id: string;
  role: string;
  name: string;
  value?: string;
  disabled: boolean;
  focused: boolean;
  more: boolean;
}

/** `#0.3 button "New Note" = "milk" (disabled) (focused) (more inside)`, one a line, after the "App — Title" line. */
export function parseOutline(text: string): { title: string; nodes: OutlineNode[] } {
  const lines = text.split('\n');
  const head = lines.findIndex((l, i) => !l.trimStart().startsWith('#') && !!lines[i + 1]?.trimStart().startsWith('#'));
  const title = head >= 0 ? lines[head].split(' — ').slice(1).join(' — ') : '';
  const nodes: OutlineNode[] = [];
  for (const raw of lines) {
    const m = /^\s*[~+]?\s*#(\d+(?:\.\d+)*) (.*)$/.exec(raw);
    if (!m) continue;
    let rest = m[2].replace(/ \(was .*\)$/, '');
    const flags = { disabled: false, focused: false, more: false };
    for (;;) {
      const f = / \((disabled|focused|more inside)\)$/.exec(rest);
      if (!f) break;
      flags[f[1] === 'more inside' ? 'more' : (f[1] as 'disabled' | 'focused')] = true;
      rest = rest.slice(0, f.index);
    }
    const role = /^[a-z][a-z ]*?(?= "| = "|$)/.exec(rest)?.[0] ?? rest;
    rest = rest.slice(role.length);
    let name = '';
    let value: string | undefined;
    if (rest.startsWith(' "')) {
      const split = rest.indexOf('" = "');
      if (split >= 0) {
        name = rest.slice(2, split);
        value = rest.slice(split + 5, -1);
      } else name = rest.slice(2, -1);
    } else if (rest.startsWith(' = "')) value = rest.slice(4, -1);
    nodes.push({ id: m[1], role, name, ...(value !== undefined ? { value } : {}), ...flags });
  }
  return { title, nodes };
}

// ---- The video's sound: the spoken sentences, where the recognizer heard them ----

export interface VoiceClip {
  id: string;
  /** The AIFF or WAV that was fed to the recognizer. */
  file: string;
  /** When it was fed (epoch ms). */
  at: number;
  said: string;
  heard: string;
}

/**
 * desktop-with-voice.mp4: the desktop video with each spoken file mixed in at the moment it was fed to the recognizer
 * (adelay + amix, AAC), and a subtitle line "You: … / Heard: …" for as long as it plays. Returns the file, or ''.
 */
export function muxVoice(rec: Recorder, clips: VoiceClip[]): string {
  const ffmpeg = onPath('ffmpeg');
  if (!ffmpeg || !rec.file || !existsSync(rec.file) || !clips.length) return '';
  const out = path.join(rec.dir, 'desktop-with-voice.mp4');
  const font = MAC ? '/System/Library/Fonts/Supplemental/Arial.ttf' : 'C\\:/Windows/Fonts/arial.ttf';
  const inputs: string[] = ['-i', rec.file];
  const parts: string[] = [];
  const labels: string[] = [];
  let video = '[0:v]';
  clips.forEach((c, i) => {
    inputs.push('-i', c.file);
    const delay = Math.max(0, c.at - rec.startedAt);
    parts.push(`[${i + 1}:a]aresample=44100,adelay=${delay}|${delay}[a${i}]`);
    labels.push(`[a${i}]`);
    // The words go in a file each, so nothing in them is read as filter syntax.
    const text = path.join(rec.dir, `subtitle-${c.id}.txt`);
    writeFileSync(text, `You: ${c.said}\nHeard: ${c.heard || '…'}`);
    const from = delay / 1000;
    const esc = text.replace(/\\/g, '/').replace(/:/g, '\\:');
    parts.push(`${video}drawtext=fontfile='${font}':textfile='${esc}':fontsize=22:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=10:x=(w-text_w)/2:y=h-text_h-30:enable='between(t,${from.toFixed(2)},${(from + 9).toFixed(2)})'[v${i}]`);
    video = `[v${i}]`;
  });
  parts.push(`${labels.join('')}amix=inputs=${clips.length}:normalize=0[aout]`);
  try {
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', parts.join(';'), '-map', video, '-map', '[aout]', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', out], { timeout: 900_000, stdio: ['ignore', 'inherit', 'pipe'] });
    if (existsSync(out)) return out;
  } catch (err) {
    console.log(`::warning::burnt-in subtitles failed (${String((err as { stderr?: Buffer }).stderr ?? err).slice(-400)}); the words go in a subtitle track instead`);
  }
  // Without drawtext: the same sound, and the words as the video's own subtitle track (shown by any player).
  const srt = path.join(rec.dir, 'desktop-with-voice.srt');
  const stamp = (s: number) => `${new Date(Math.max(0, s) * 1000).toISOString().slice(11, 23).replace('.', ',')}`;
  writeFileSync(srt, clips.map((c, i) => { const from = Math.max(0, c.at - rec.startedAt) / 1000; return `${i + 1}\n${stamp(from)} --> ${stamp(from + 9)}\nYou: ${c.said}\nHeard: ${c.heard || '…'}\n`; }).join('\n'));
  const audio = parts.filter((p) => p.includes('adelay') || p.includes('amix')).join(';');
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', ...inputs, '-i', srt, '-filter_complex', audio, '-map', '0:v', '-map', '[aout]', '-map', `${clips.length + 1}:s`, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-c:s', 'mov_text', out], { timeout: 900_000, stdio: 'inherit' });
  return existsSync(out) ? out : '';
}

/** The whiteboard for a runner that cannot reach excalidraw.com: a white canvas that draws while the button is down. */
export const WHITEBOARD_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Whiteboard</title>
<style>html,body{margin:0;height:100%;background:#fff}canvas{display:block;width:100vw;height:100vh;cursor:crosshair}</style></head>
<body><canvas id="c" aria-label="Whiteboard"></canvas><script>
const c = document.getElementById('c'), g = c.getContext('2d');
function size() { c.width = innerWidth; c.height = innerHeight; g.lineWidth = 5; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#1e7338'; }
size(); addEventListener('resize', size);
let down = false;
c.addEventListener('pointerdown', (e) => { down = true; g.beginPath(); g.moveTo(e.offsetX, e.offsetY); });
c.addEventListener('pointermove', (e) => { if (down) { g.lineTo(e.offsetX, e.offsetY); g.stroke(); } });
addEventListener('pointerup', () => { down = false; });
</script></body></html>`;

/**
 * A normal desktop picture, one the system ships with (the runners start on black): macOS through System Events,
 * Windows through SystemParametersInfo(SPI_SETDESKWALLPAPER). Says which, or why not.
 */
export function setWallpaper(): string {
  try {
    if (MAC) {
      const base = '/System/Library/Desktop Pictures';
      const files: string[] = [];
      for (const e of readdirSync(base, { withFileTypes: true })) {
        if (e.isFile() && /\.(heic|jpg|jpeg|png)$/i.test(e.name)) files.push(path.join(base, e.name));
        else if (e.isDirectory() && !/^\./.test(e.name))
          for (const f of readdirSync(path.join(base, e.name))) if (/\.(heic|jpg|jpeg|png)$/i.test(f)) files.push(path.join(base, e.name, f));
      }
      const file = files.find((f) => !/black|dark|night|solid colors/i.test(f)) ?? files[0];
      if (!file) return 'not set: no built-in desktop pictures';
      execFileSync('/usr/bin/osascript', ['-e', `tell application "System Events" to tell every desktop to set picture to (POSIX file "${file.replace(/"/g, '')}")`], { stdio: 'ignore', timeout: 30_000 });
      return file;
    }
    const dir = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Web', 'Wallpaper', 'Windows');
    const file = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(jpg|jpeg|png)$/i.test(f)).map((f) => path.join(dir, f))[0] : undefined;
    if (!file) return 'not set: no built-in wallpaper';
    execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', String.raw`Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class FlWall { [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool SystemParametersInfo(int a, int b, string c, int d); }'
if (-not [FlWall]::SystemParametersInfo(20, 0, $env:FL_WALL, 3)) { exit 1 }`], { stdio: 'ignore', timeout: 30_000, env: { ...process.env, FL_WALL: file } });
    return file;
  } catch (err) {
    return `not set: ${String(err).slice(0, 160)}`;
  }
}

/**
 * Watches Chrome's window title from outside the agent (the test's own observer, not one of FriedLiver's tools), about
 * every 150 ms, to time when a page is on screen without adding a tool call's duration to it. macOS: FriedLiver's
 * helper reads only the window's title (depth 0); Windows: one PowerShell loop over chrome's main window titles.
 */
export class TitleWatch {
  /** [epoch ms, title] at each change. */
  readonly seen: [number, string][] = [];
  private proc?: ChildProcess;
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(private readonly macHelper?: string) {}

  start(): void {
    const note = (title: string) => {
      if (this.seen.at(-1)?.[1] !== title) this.seen.push([Date.now(), title]);
    };
    if (MAC) {
      if (!this.macHelper) return;
      this.timer = setInterval(() => {
        if (this.busy) return;
        this.busy = true;
        const pg = spawn('/usr/bin/pgrep', ['-x', 'Google Chrome']);
        let pid = '';
        pg.stdout.on('data', (c: Buffer) => (pid += c.toString()));
        pg.on('close', () => {
          const first = pid.trim().split('\n')[0];
          if (!first) return void (this.busy = false);
          const r = spawn(this.macHelper!, ['read', first, '-', '0', '0', '1']);
          let out = '';
          r.stdout.on('data', (c: Buffer) => (out += c.toString()));
          r.on('close', () => {
            this.busy = false;
            try {
              const v = JSON.parse(out.trim().split('\n').pop() || '{}') as { title?: string };
              if (typeof v.title === 'string') note(v.title);
            } catch {
              // A read that did not answer: the next one will.
            }
          });
        });
      }, 150);
      this.timer.unref();
      return;
    }
    const script = String.raw`while ($true) { $t = (Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle } | Select-Object -First 1).MainWindowTitle; [Console]::Out.WriteLine([string]$t); [Console]::Out.Flush(); Start-Sleep -Milliseconds 150 }`;
    this.proc = spawn(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    let buf = '';
    this.proc.stdout?.on('data', (c: Buffer) => {
      buf += c.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        note(buf.slice(0, i).trim());
        buf = buf.slice(i + 1);
      }
    });
  }

  /** The first moment after `since` (epoch ms) that the title matched, within `ms`; undefined if it did not. */
  async when(re: RegExp, since: number, ms = 10_000): Promise<number | undefined> {
    const end = Date.now() + ms;
    for (;;) {
      const hit = this.seen.find(([t, title]) => t >= since && re.test(title));
      if (hit) return hit[0];
      if (Date.now() > end) return undefined;
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.proc?.kill();
  }
}

// ---- A clean, real-world start: the apps the tests use quit, their profiles fresh ----

/** The apps the scenario and stores tests use: their macOS names and Windows process names. */
export const TEST_APPS = [
  { mac: 'Google Chrome', win: 'chrome', profile: 'chrome' },
  { mac: 'Visual Studio Code', win: 'Code', profile: 'code' },
  { mac: 'Antigravity', win: 'Antigravity', profile: 'antigravity' },
] as const;
export type TestProfile = (typeof TEST_APPS)[number]['profile'];

const running = (a: (typeof TEST_APPS)[number]): boolean => {
  try {
    if (MAC) execFileSync('/usr/bin/pgrep', ['-f', `${a.mac}.app/Contents/MacOS/`], { stdio: 'ignore' });
    else if (!execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', `@(Get-Process -Name '${a.win}' -ErrorAction SilentlyContinue).Count`], { encoding: 'utf8' }).trim().match(/^[1-9]/)) return false;
    return true;
  } catch {
    return false;
  }
};

/**
 * Quits the given apps as a person does (macOS: the app's own Quit; Windows: closing its windows), waits up to 20 s
 * for each to exit, and only then ends what is left. Returns what was running and what had to be forced.
 */
export async function quitApps(apps: readonly (typeof TEST_APPS)[number][] = TEST_APPS): Promise<{ wereRunning: string[]; forced: string[] }> {
  const wereRunning = apps.filter(running).map((a) => (MAC ? a.mac : a.win));
  for (const a of apps.filter(running)) {
    try {
      // macOS: SIGTERM, which Chrome and VS Code take as a normal quit (no "Restore pages?"). Not AppleScript's quit:
      // telling another app to quit needs the Automation permission, and its prompt stayed over the screen on CI
      // (run 49618075755: the warm-up waited 40 s, then Chrome "did not come to the front").
      if (MAC) execFileSync('/usr/bin/pkill', ['-TERM', '-f', `${a.mac}.app/Contents/MacOS/`], { stdio: 'ignore', timeout: 30_000 });
      else execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', `Get-Process -Name '${a.win}' -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }`], { stdio: 'ignore', timeout: 30_000 });
    } catch {
      // Ended below if it does not go.
    }
  }
  const end = Date.now() + 20_000;
  while (apps.some(running) && Date.now() < end) await new Promise((r) => setTimeout(r, 500));
  const forced = apps.filter(running).map((a) => (MAC ? a.mac : a.win));
  for (const a of apps.filter(running)) {
    try {
      if (MAC) execFileSync('/usr/bin/pkill', ['-9', '-f', `${a.mac}.app/Contents/MacOS/`], { stdio: 'ignore' });
      else execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', `Get-Process -Name '${a.win}' -ErrorAction SilentlyContinue | Stop-Process -Force`], { stdio: 'ignore' });
    } catch {
      // Gone already.
    }
  }
  if (forced.length) await new Promise((r) => setTimeout(r, 2000));
  return { wereRunning, forced };
}

/** Where each app keeps its user data and extensions (VS Code's user-data-dir and extensions-dir, Chrome's profile). */
export function profileDirs(which: TestProfile): string[] {
  const home = os.homedir();
  const support = MAC ? path.join(home, 'Library', 'Application Support') : process.env.APPDATA ?? '';
  if (which === 'chrome') return [MAC ? path.join(support, 'Google', 'Chrome') : path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'User Data')];
  if (which === 'code') return [path.join(support, 'Code'), path.join(home, '.vscode', 'extensions')];
  return [path.join(support, 'Antigravity'), path.join(home, '.antigravity')];
}

/** Each app's user data removed (its restored windows, tabs, files and site storage with it). Returns what was there. */
export function freshProfiles(which: readonly TestProfile[]): string[] {
  const removed: string[] = [];
  for (const p of which) {
    for (const d of profileDirs(p)) {
      if (!existsSync(d)) continue;
      try {
        rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
        removed.push(d);
      } catch (err) {
        removed.push(`${d} (not removed: ${String(err).slice(0, 80)})`);
      }
    }
  }
  return removed;
}

/** The test folders earlier steps of this job left in `base` (named with `prefix`), except `keep`: removed. */
export function clearOldTestFolders(base: string, prefixes: string[], keep: string): string[] {
  const gone: string[] = [];
  if (!existsSync(base)) return gone;
  for (const name of readdirSync(base)) {
    const full = path.join(base, name);
    if (full === keep || !prefixes.some((p) => name.startsWith(p))) continue;
    try {
      rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
      gone.push(name);
    } catch {
      // A file another program still holds: left, said.
      gone.push(`${name} (in use, left)`);
    }
  }
  return gone;
}

// ---- The overlap scenario's game: a React component in a create-vite project ----

export const REACT_TICTACTOE = `import { useState } from 'react';

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function winner(cells) {
  for (const [a, b, c] of LINES) if (cells[a] && cells[a] === cells[b] && cells[a] === cells[c]) return cells[a];
  return null;
}

export default function TicTacToe() {
  const [cells, setCells] = useState(Array(9).fill(''));
  const [turn, setTurn] = useState('X');
  const won = winner(cells);
  const status = won ? \`\${won} wins!\` : cells.every(Boolean) ? 'Draw!' : \`\${turn} to play\`;
  function play(i) {
    if (cells[i] || won) return;
    const next = cells.slice();
    next[i] = turn;
    setCells(next);
    setTurn(turn === 'X' ? 'O' : 'X');
  }
  return (
    <main style={{ textAlign: 'center' }}>
      <h1>Tic-tac-toe</h1>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 96px)', gap: 6, justifyContent: 'center' }}>
        {cells.map((c, i) => (
          <button key={i} aria-label={\`Cell \${i + 1}\`} style={{ width: 96, height: 96, fontSize: 40 }} onClick={() => play(i)}>
            {c}
          </button>
        ))}
      </div>
      <p role="status" style={{ fontSize: 22, fontWeight: 600 }}>{status}</p>
      <button onClick={() => { setCells(Array(9).fill('')); setTurn('X'); }}>New game</button>
    </main>
  );
}
`;

export const REACT_APP = `import TicTacToe from './TicTacToe.jsx';

export default function App() {
  return <TicTacToe />;
}
`;
