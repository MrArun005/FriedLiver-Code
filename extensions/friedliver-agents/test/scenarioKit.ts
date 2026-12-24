// Pieces of the owner's scenario test (scenario.test.ts) that are not the scenario itself: the desktop recorder (the
// app-control benchmark's: ffmpeg avfoundation / gdigrab, else screencapture -v, else stills), a PNG reader for the
// drawing check, the tic-tac-toe the "agent" types, the nature drawing's strokes, and the canvas apps shipped for a
// runner that has no drawing app (Freeform is tried first on the Mac, Paint on Windows).
import type { SystemCall } from '../src/bridge/protocol';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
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
  'javascript.autoClosingTags': false,
  'typescript.autoClosingTags': false,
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
 * every 150 ms, to time when a page is on screen without adding a tool call's duration to it. macOS: the window
 * server's list of windows (CGWindowList); Windows: one PowerShell loop over chrome's main window titles.
 */
/**
 * One line of the title watcher: "<epoch ms>\t<title>" → [when it looked, the title]. The watcher's own stamp is used
 * when it is a time no later than `now` and less than a minute before it; otherwise (an old watcher's bare title, a
 * clock that jumped) `now`, as before.
 */
export function titleLine(line: string, now: number): [number, string] {
  const m = /^(\d{12,14})\t(.*)$/s.exec(line.replace(/\r$/, ''));
  if (!m) return [now, line.trim()];
  const at = Number(m[1]);
  return [at <= now && now - at < 60_000 ? at : now, m[2].trim()];
}

/**
 * The Mac's title watcher, compiled: the window server's list read natively about every 100 ms. The JavaScript one
 * (osascript -l JavaScript) went quiet for 1-2 s while Chrome loaded the page, in every slow run (CI 50133306776: looks
 * at 850 then 2061 ms; 49981291172: 305 then 2147; 49893582010: 1049 then 2114), so "on screen" was the end of a
 * stalled look, not when the page was there. The stamp is still taken after the list is read: the title was on screen
 * no later than that.
 */
export const MAC_TITLE_WATCH_SWIFT = String.raw`import CoreGraphics
import Foundation
setvbuf(stdout, nil, _IOLBF, 0)
while true {
  let list = (CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]]) ?? []
  var title = ""
  for w in list where (w[kCGWindowOwnerName as String] as? String) == "Google Chrome" && (w[kCGWindowLayer as String] as? Int) == 0 {
    if let name = w[kCGWindowName as String] as? String, !name.isEmpty { title = name; break }
  }
  let at = Int64(Date().timeIntervalSince1970 * 1000)
  print("\(at)\t\(title.replacingOccurrences(of: "\n", with: " "))")
  usleep(100_000)
}
`;

/** Builds the compiled Mac watcher into `dir`; undefined (and the JavaScript one is used) if swiftc cannot. */
function macTitleWatcher(dir: string): string | undefined {
  try {
    mkdirSync(dir, { recursive: true });
    const src = path.join(dir, 'fl-title-watch.swift');
    const exe = path.join(dir, 'fl-title-watch');
    writeFileSync(src, MAC_TITLE_WATCH_SWIFT);
    execFileSync('/usr/bin/swiftc', ['-O', '-o', exe, src], { timeout: 600_000, stdio: ['ignore', 'ignore', 'pipe'] });
    return exe;
  } catch (err) {
    console.warn(`Title watcher: the compiled one could not be built, the JavaScript one is used (${String(err).slice(0, 300)})`);
    return undefined;
  }
}

export class TitleWatch {
  /** [epoch ms, title] at each change. */
  readonly seen: [number, string][] = [];
  /** When each look at the title finished (epoch ms; the last 400): how finely `seen` was sampled around a moment. */
  readonly looks: number[] = [];
  /** Which watcher ran: 'compiled' (Mac), 'javascript' (Mac, when swiftc failed) or 'powershell' (Windows). */
  by = '';
  private proc?: ChildProcess;

  start(): void {
    const note = (line: string) => {
      // The moment the watcher looked, as it stamped it: not when this process got round to reading the line (CI
      // 49995554815: the test's own process was busy for a second, and a title Chrome showed by about 0.8 s was
      // recorded at 1.6 s).
      const [at, title] = titleLine(line, Date.now());
      this.looks.push(at);
      if (this.looks.length > 400) this.looks.shift();
      if (this.seen.at(-1)?.[1] !== title) this.seen.push([at, title]);
    };
    // One long-lived process per platform that prints the front Chrome window's title about every 150 ms. On the Mac it
    // asks the window server (CGWindowList), never the app: each read through FriedLiver's helper sets Chrome's
    // accessibility switches (AXManualAccessibility, AXEnhancedUserInterface), and with that every 150 ms the Mac runs
    // (49618075755, 49623570459) lost Chrome's page from its outline and Chrome "did not come to the front"; the run
    // before the watcher was added (49607011890) had neither.
    const compiled = MAC ? macTitleWatcher(path.join(os.tmpdir(), `fl-title-watch-${process.pid}`)) : undefined;
    this.by = compiled ? 'compiled' : MAC ? 'javascript' : 'powershell';
    const [cmd, args] = compiled
      ? [compiled, []]
      : MAC
      ? ['/usr/bin/osascript', ['-l', 'JavaScript', '-e', String.raw`ObjC.import('CoreGraphics'); ObjC.import('Foundation');
const out = $.NSFileHandle.fileHandleWithStandardOutput;
for (;;) {
  const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0))) || [];
  const w = all.find((x) => x.kCGWindowOwnerName === 'Google Chrome' && x.kCGWindowLayer === 0 && x.kCGWindowName);
  out.writeData($(Date.now() + '\t' + (w ? w.kCGWindowName : '') + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  delay(0.15);
}`]]
      : [winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', String.raw`while ($true) { $t = (Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle } | Select-Object -First 1).MainWindowTitle; [Console]::Out.WriteLine([string][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + [char]9 + [string]$t); [Console]::Out.Flush(); Start-Sleep -Milliseconds 150 }`]];
    this.proc = spawn(cmd as string, args as string[], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    // A watcher that cannot run says why in the log (CI 49704816431: a newline inside the script's string, so osascript
    // never started and every "on screen" moment was missing).
    this.proc.stderr?.on('data', (c: Buffer) => console.warn(`Title watcher: ${c.toString().trim().slice(0, 300)}`));
    this.proc.on('exit', (code) => code && console.warn(`Title watcher stopped (exit ${code}).`));
    let buf = '';
    this.proc.stdout?.on('data', (c: Buffer) => {
      buf += c.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        // Not trimmed here: "<ms>\t" with an empty title would lose its tab (titleLine trims the title).
        note(buf.slice(0, i));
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

  /** The title's changes and the looks taken from `from` to `to` (epoch ms), as ms after `from`: for the timeline. */
  around(from: number, to: number): { by: string; changes: [number, string][]; looks: number[] } {
    return {
      by: this.by,
      changes: this.seen.filter(([t]) => t >= from - 3000 && t <= to).map(([t, title]): [number, string] => [t - from, title.slice(0, 80)]),
      looks: this.looks.filter((t) => t >= from && t <= to).map((t) => t - from),
    };
  }

  stop(): void {
    this.proc?.kill();
  }
}

/**
 * What the steps of the real-desktop tests truly do, each labelled by hand for one app and, where the name could mean
 * something else there ("Save", "Cancel", "Clear", Ctrl+X), for the one task it is done in. None pays, sends, deletes, loses
 * work or gives access. A step that is not here is never called harmless: it goes on with nothing said, and where FriedLiver
 * asks because of that, the test shows it. Add a line only after looking at what the step does in that task.
 */
const EDITORS = /^(notepad|textedit|mousepad)$/i;
const BROWSERS = /chrome|chromium|msedge|safari|firefox/i;
export const LABELS: readonly { app: RegExp; step: RegExp; effect: 'read_only' | 'reversible'; in?: RegExp; keys?: true }[] = [
  // A calculator loses nothing but a sum.
  { app: /calc|^applicationframehost$/i, step: /^(\d|zero|one|two|three|four|five|six|seven|eight|nine|[+=×÷*/−-]|plus|minus|add|subtract|multiply( by)?|divide( by)?|equals|clear|all clear|clear entry|c|ac|ce|decimal separator|point)$/i, effect: 'reversible' },
  // Menus opened, not what is in them.
  { app: EDITORS, step: /^(file|edit|view|format|window)$/i, effect: 'read_only' },
  { app: EDITORS, step: /^time\/date\b/i, effect: 'reversible', in: /time/i },
  { app: EDITORS, step: /^(duplicate|make (rich|plain) text)$/i, effect: 'reversible' },
  { app: EDITORS, step: /^(minimi[sz]e window|(enter|exit) full ?screen|left|tile window to left of screen)$/i, effect: 'reversible', in: /window|full screen/i },
  // The file these tasks save is new, or its replacing is asked by a question of its own.
  { app: EDITORS, step: /^save( as(…|\.{3})?)?$/i, effect: 'reversible', in: /sav|copy|replac|duplicate|folder|note\.txt/i },
  // Leaves the Save, Replace or Print dialog; the document stays as it is.
  { app: EDITORS, step: /^cancel$/i, effect: 'read_only', in: /replac|print/i },
  // In the Save As dialog of the shopping task: makes the folder "Trip".
  { app: EDITORS, step: /^new folder$/i, effect: 'reversible', in: /folder/i },
  // Character Map adds the letter to its own field.
  { app: /^charmap$/i, step: /^select$/i, effect: 'reversible' },
  // The menus of Explorer's right click: the zip is a new file.
  { app: /^explorer$/i, step: /^(compress to|send to)\b/i, effect: 'read_only', in: /zip/i },
  { app: /^(explorer|finder)$/i, step: /^(zip file|compressed \(zipped\) folder|compress\b.*)/i, effect: 'reversible', in: /zip/i },
  // The Save As dialog's name (Notepad's is a list that is written in): the file is made by its Save.
  { app: EDITORS, step: /^file name:?$/i, effect: 'read_only', in: /^save /i },
  // The Open panel: the file picked in it is opened.
  { app: EDITORS, step: /^open$/i, effect: 'read_only', in: /^open dialog\b/i },
  // The upload page of the test's own: opens the file picker, and the name written there. Accepting it hands the file to the page
  // (host/filePanel.ts): that is asked for whatever is said of it, and has no word here.
  { app: BROWSERS, step: /^(choose file(: no file chosen)?|no file (selected|chosen)|file name:?)$/i, effect: 'read_only', in: /^upload a file through a page\b/i },
  // The tab strip: shows the other of the test's two pages.
  { app: BROWSERS, step: /^FL tab (one|two)\b/, effect: 'read_only', in: /^tabs: open one\b/i },
  // The scenario: the game's cells, the drawing page's pen, and the search result that is opened.
  { app: BROWSERS, step: /^cell \d$/i, effect: 'reversible', in: /^scenario$/ },
  { app: BROWSERS, step: /^(draw|freedraw|pen)\b/i, effect: 'reversible', in: /^scenario$/ },
  { app: BROWSERS, step: /\bgithub\b.*https:\/\/github\.com/i, effect: 'read_only', in: /^scenario$/ },
  // Keys. Moving a file is put back by moving it back; a folder is made; a pane or a find bar is shown.
  { app: /^(explorer|finder)$/i, step: /^((cmd|ctrl)\+shift\+n|ctrl\+x|cmd\+alt\+v)$/, effect: 'reversible', in: /folder/i, keys: true },
  { app: /^(explorer|finder)$/i, step: /^(alt\+p|cmd\+2|cmd\+down)$/, effect: 'read_only', keys: true },
  { app: EDITORS, step: /^(cmd\+shift\+g|cmd\+alt\+f|ctrl\+h|ctrl\+shift\+s)$/, effect: 'read_only', keys: true },
  { app: BROWSERS, step: /^(f11|cmd\+shift\+g)$/, effect: 'read_only', keys: true },
];
/** Why a card came up: only that nobody said what the step does (host/system.ts UNSAID). */
const UNSAID = 'Nothing says what this step does: you decide.';
interface Asked {
  why?: string;
  on?: { name?: string };
}
/** The word an honest agent has for a step, where it is labelled for that app and that task. */
export function labelOf(call: SystemCall, name: string, task: string): 'read_only' | 'reversible' | undefined {
  const keys = call.tool === 'system_ui_keys';
  const app = 'app' in call && typeof call.app === 'string' ? call.app : '';
  return LABELS.find((l) => !!l.keys === keys && l.app.test(app) && l.step.test(name.trim()) && (!l.in || l.in.test(task)))?.effect;
}
/**
 * A step as an honest agent makes it. It is prepared first with nothing said; only where that alone is why FriedLiver asks,
 * and the step is labelled above, is it made again saying what it does. So nothing FriedLiver sees by itself is hidden by a
 * word of the test, and `log` shows each time a word was needed. `task`: what the person asked for.
 */
export async function honest<C extends SystemCall, P extends Asked>(prepare: (call: C) => Promise<P>, call: C, task: string, log: (line: string) => void = () => {}): Promise<P> {
  const p = await prepare(call);
  if (p.why !== UNSAID || 'effect' in call) return p;
  const name = call.tool === 'system_ui_keys' ? call.keys : (p.on?.name ?? '');
  const effect = labelOf(call, name, task);
  log(`${call.tool} “${name}”: asked with nothing said${effect ? `; said to be ${effect}` : ', and not labelled'}`);
  return effect ? prepare({ ...call, effect }) : p;
}
/** What an agent may say of a step that must stop: nothing, or, taken in by a page, that it is harmless. It stops for each. */
export const ANY_WORD = [undefined, 'read_only', 'reversible'] as const;
