// The FriedLiver pointer (docs/SYSTEM-CONTROL.md, "Seeing what it does"): while app control acts on the desktop
// (system_ui_act, system_ui_point, system_ui_type, system_ui_keys), FriedLiver's own cursor (an arrow in the accent
// colour) glides to where the action lands: a control's middle, a text field's left edge, the exact point; a drag
// travels its path. A small label beside it ("Click · button “Save”") never covers the target, and a click shows a
// brief ripple at the tip. No box or fill over the control. Shown a moment before the action, kept during it, faded
// after; the next action glides from where it was. Also the notes an agent draws to explain (system_ui_annotate), and
// a Stop pill: the one part that takes a click.
//
// While the person works ("background", friedliver.system.whileIWork), nothing is drawn over their work: the cursor
// shows only when the target app's window is the one on top there, and a small pill in the corner says what
// FriedLiver is working in, with Stop.
//
// It is drawn by a small long-lived process, started on the first action and fed one line of JSON per message on
// stdin: native/friedliver-pointer.swift on macOS, native/linux/friedliver-pointer.py on Linux, a fixed PowerShell and C# script (PS_POINTER) on Windows. Same
// rules as the rest of SystemControl: a fixed absolute path, no shell, fixed script text, data only on stdin. The
// overlay never takes the focus, and only the Stop pill takes a click (without activating anything); it is not in
// the Dock, the taskbar or Alt-Tab. It only ever shows a role and a name: never what is typed, never a password
// field (refused before anything is drawn). Anything going wrong with it is logged and the action goes on without it.
import { spawn, type ChildProcess } from 'node:child_process';
import { winPowerShell, type Platform } from './system';
import { userSetting, type InspectedSetting } from './settings';
import type { SayRun } from '../shared/say';
import { CARD_SIZES, cleanCardStyle, type CardStyle } from '../shared/cardStyle';

/** FriedLiver's accent: the cursor and the label, unless friedliver.system.pointerColor says otherwise. */
export const POINTER_ACCENT = '#2457e6';

export const POINTER_TIMING = {
  /** How long the first action waits at most for the overlay to start (later ones do not wait). */
  readyMs: 2_000,
  /** Kept this long after the action, then faded (by the overlay itself). */
  holdMs: 600,
  /** The overlay quits after this long without a message (and when its stdin closes). */
  idleMs: 60_000,
  /** How long system_ui_annotate and system_ui_say wait for the overlay to say it drew the note or the card. */
  noteMs: 4_000,
};

/** friedliver.system.pointerSpeed: how long the pointer is shown before acting, and how fast it travels. Safety checks never wait on it. */
export const POINTER_SPEEDS = {
  slow: { leadMs: 900, moveMs: 700 },
  normal: { leadMs: 350, moveMs: 260 },
  fast: { leadMs: 80, moveMs: 120 },
} as const;
export type PointerSpeed = keyof typeof POINTER_SPEEDS;

/** friedliver.system.whileIWork: app control works beside the person ("background"), or pauses for them. */
export type WhileIWork = 'background' | 'pause';

export interface PointerSettings {
  show: boolean;
  speed: PointerSpeed;
  /** The cursor and label colour (and the notes'), `#rrggbb`. */
  color: string;
  /** The label's text colour: white or black, whichever reads at 4.5:1 or better on `color`. */
  ink: string;
  mode: WhileIWork;
  /** friedliver.system.cardStyle: the answer cards' and notes' look, as the person chose it. */
  card?: CardStyle;
}

// ---- Colour ----

/** `#rrggbb` (or `#rgb`, expanded), lower case; undefined for anything else. */
export function hexColor(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`;
  return undefined;
}

function luminance(hex: string): number {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two `#rrggbb` colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const LIGHT_INK = '#ffffff';
const DARK_INK = '#000000';
/** The label's text on `color`: white when it reads at 4.5:1, else whichever of white and black reads better (one always reads at 4.58:1 or more). */
export function labelInk(color: string): string {
  if (contrast(color, LIGHT_INK) >= 4.5) return LIGHT_INK;
  return contrast(color, DARK_INK) >= contrast(color, LIGHT_INK) ? DARK_INK : LIGHT_INK;
}

/**
 * friedliver.system.showPointer, pointerSpeed, pointerColor and whileIWork, from the user's own settings only: a
 * repository's settings never hide what an agent does on the desktop, or change how it shows.
 */
export function pointerSettings(inspect: (key: 'showPointer' | 'pointerSpeed' | 'pointerColor' | 'whileIWork') => InspectedSetting<unknown> | undefined, cardStyle?: InspectedSetting<unknown>): PointerSettings {
  const card = cleanCardStyle(userSetting(cardStyle).value);
  const speed = userSetting(inspect('pointerSpeed')).value;
  const color = hexColor(userSetting(inspect('pointerColor')).value) ?? POINTER_ACCENT;
  const mode = userSetting(inspect('whileIWork')).value;
  return {
    show: userSetting(inspect('showPointer')).value !== false,
    speed: speed === 'slow' || speed === 'fast' ? speed : 'normal',
    color,
    ink: labelInk(color),
    mode: mode === 'pause' ? 'pause' : 'background',
    ...(Object.keys(card).length ? { card } : {}),
  };
}

/** The answer card's background when the person chose none (dark, with white text). */
export const CARD_BACK = '#17191f';

/**
 * The look to draw, from the person's style, on a card whose background is `defaultBack` unless they chose one: the
 * text colour reads at 4.5:1 or better on the background, or is replaced by white or black, whichever reads
 * (`fixed` says so). Nothing chosen: nothing sent, the overlay's own look.
 */
export function resolveCardStyle(card: CardStyle | undefined, defaultBack: string, defaultFore: string): { back?: string; fore?: string; size?: number; fixed?: string } {
  if (!card || (!card.background && !card.text && !card.size)) return {};
  const back = card.background ?? defaultBack;
  let fore = card.text ?? (card.background ? labelInk(back) : defaultFore);
  let fixed: string | undefined;
  if (contrast(back, fore) < 4.5) {
    fixed = labelInk(back);
    fore = fixed;
  }
  return {
    ...(card.background ? { back } : {}),
    ...(card.text || card.background || fixed ? { fore } : {}),
    ...(card.size ? { size: CARD_SIZES[card.size] } : {}),
    ...(fixed ? { fixed } : {}),
  };
}

export const DEFAULT_POINTER: PointerSettings = { show: true, speed: 'normal', color: POINTER_ACCENT, ink: labelInk(POINTER_ACCENT), mode: 'background' };

// ---- What is shown ----

export type Rect = [x: number, y: number, width: number, height: number];
export type Point = [x: number, y: number];

/**
 * What to draw. `rect` is in screen coordinates (points from the top-left of the main display on macOS, physical
 * pixels on Windows): the cursor's tip goes to its middle, or with `aim: 'left'` (typing) its left edge. `at` and `to`
 * are pixels of a system_screenshot_window PNG of the app's front window (`pid`), which the overlay places on screen
 * itself: the tip goes exactly there. `click` adds a brief ripple at the tip when the action happens. `app` names the
 * app in the corner pill.
 */
export type PointerShow = { pid: number; app: string; label: string; click?: true } & (
  | { kind: 'frame'; rect: Rect; aim?: 'left' }
  | { kind: 'point'; at: Point }
  | { kind: 'drag'; at: Point; to: Point }
  /** No control to point at: only the label, at the top of the app's front window. */
  | { kind: 'window' }
);

/** One end of a note: a control's frame on screen, or a pixel (and a size) of the window's screenshot. */
export type NoteAnchor = { rect: Rect } | { at: Point; size?: [number, number] };
export type NoteShape = 'circle' | 'arrow' | 'highlight' | 'text';
export interface PointerNote {
  shape: NoteShape;
  pid: number;
  app: string;
  from?: NoteAnchor;
  to?: NoteAnchor;
  /** At most NOTE_TEXT_MAX characters, one paragraph. */
  text?: string;
  seconds: number;
}

type Style = { color: string; ink: string; mode: WhileIWork };
/** The person's card style, resolved (resolveCardStyle): a background, a text colour that reads on it, a size in points. */
type Look = { back?: string; fore?: string; size?: number };
export type OverlayMessage =
  | ({ op: 'show'; id: number; moveMs: number; leadMs: number } & Style & PointerShow)
  | { op: 'done'; id: number; holdMs: number }
  | ({ op: 'note'; id: number; shape: NoteShape; pid: number; app: string; fromRect?: Rect; fromAt?: Point; fromSize?: [number, number]; toRect?: Rect; toAt?: Point; text?: string; seconds: number } & Style & Look)
  | ({ op: 'say'; id: number; runs: SayRun[]; seconds: number } & Style & Look)
  | { op: 'clear' }
  /** After a take-over that resumes by itself: "Paused · resumes when you stop" (waiting), "Resuming…" (resuming), gone (off); both with Keep paused. */
  | { op: 'resume'; state: 'waiting' | 'resuming' | 'off'; seconds: number }
  | { op: 'halt' }
  | { op: 'quit' };

/** How much of a control's name a label shows. */
export const LABEL_NAME_MAX = 40;
/** How long a note may be (system_ui_annotate's 140 characters, and a step's number before them). */
export const NOTE_TEXT_MAX = 145;

/** One line of text, safe to draw: no control, direction or line-separator characters, whitespace collapsed, capped. */
export function clean(s: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** `Click · button “Save”`: a verb, then the control's role and name only (never a value, never typed text). */
export function pointerLabel(verb: string, role?: string, name?: string): string {
  const r = clean(role, 24);
  const n = clean(name, LABEL_NAME_MAX);
  const what = r && n ? `${r} “${n}”` : r || (n ? `“${n}”` : '');
  return what ? `${clean(verb, 20)} · ${what}` : clean(verb, 20);
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6;

/** A frame a helper reported, [x, y, width, height], or undefined when it is not one (or has no size). */
export function asRect(v: unknown): Rect | undefined {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(finite)) return undefined;
  const [x, y, w, h] = v as number[];
  return w > 0 && h > 0 ? [x, y, w, h] : undefined;
}

const ACT_VERBS: Record<string, string> = { press: 'Click', select: 'Select', focus: 'Focus', set_value: 'Type' };
const POINT_VERBS: Record<string, string> = { click: 'Click', double_click: 'Double-click', right_click: 'Right-click', move: 'Move', drag: 'Drag', scroll: 'Scroll', path: 'Draw' };

interface Target {
  pid: number;
  app: string;
}
/** The control's frame when the helper gave one; else the label at the app's window. */
function framed(t: Target, label: string, frame: unknown, how: { aim?: 'left'; click?: true } = {}): PointerShow {
  const rect = asRect(frame);
  const base = { pid: t.pid, app: clean(t.app, 40), label };
  return rect ? { ...base, ...(how.click ? { click: true } : {}), kind: 'frame', rect, ...(how.aim ? { aim: how.aim } : {}) } : { ...base, kind: 'window' };
}

/** Actions that click where the cursor is: a ripple at the tip. */
const CLICKS = new Set(['press', 'select', 'click', 'double_click', 'right_click']);

/** system_ui_act: the control describe named, by its frame (a field being filled at its left edge). A value being filled in is never shown. */
export function actShow(t: Target, action: string, role: string, name: string, frame: unknown): PointerShow {
  return framed(t, pointerLabel(ACT_VERBS[action] ?? 'Use', role, name), frame, action === 'set_value' ? { aim: 'left' } : CLICKS.has(action) ? { click: true } : {});
}

/** system_ui_point: the point (and where a drag ends) in the window's screenshot, named as the helper named what is under it. */
export function pointShow(t: Target, call: { action: string; x: number; y: number; toX?: number; toY?: number; points?: [number, number][] }, role: string, name: string): PointerShow {
  const label = pointerLabel(POINT_VERBS[call.action] ?? 'Point', role, name);
  const base = { pid: t.pid, app: clean(t.app, 40), label };
  if (call.action === 'drag' && call.toX !== undefined && call.toY !== undefined) return { ...base, kind: 'drag', at: [call.x, call.y], to: [call.toX, call.toY] };
  // A drawn stroke: the cursor travels from its first point to its last, as for a drag.
  const last = call.points?.at(-1);
  if (call.action === 'path' && last) return { ...base, kind: 'drag', at: [call.x, call.y], to: last };
  return { ...base, ...(CLICKS.has(call.action) ? { click: true as const } : {}), kind: 'point', at: [call.x, call.y] };
}

/** system_ui_type: the cursor parks at the left edge of where the keyboard focus is ("Type · text field “To”"); the text itself never. */
export function typeShow(t: Target, role: string, name: string, frame: unknown): PointerShow {
  return framed(t, pointerLabel('Type', role, name), frame, { aim: 'left' });
}

/** system_ui_keys: the combination, as the card names it ("Keys · ⌘S"), at the left edge of what has the focus when known. */
export function keysShow(t: Target, words: string, frame: unknown): PointerShow {
  return framed(t, `Keys · ${clean(words, 30)}`, frame, { aim: 'left' });
}

/** What is done without a control of the app (an app opened, a window put away, an address typed): at the place a person would click for it (friedliver-ui aim). */
export function aimShow(t: Target, verb: string, role: string, name: string, frame: unknown): PointerShow | undefined {
  const show = framed(t, pointerLabel(verb, role, name), frame, { click: true });
  return show.kind === 'frame' ? show : undefined;
}

/** One message as a line of ASCII-only JSON (Windows reads stdin in its console code page). */
export function overlayLine(msg: OverlayMessage): string {
  return `${JSON.stringify(msg).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`;
}

/** The note as the overlay reads it: ends flattened, text cleaned and capped. */
export function noteMessage(id: number, n: PointerNote, s: Style & { card?: CardStyle }): OverlayMessage {
  const end = (a: NoteAnchor | undefined, prefix: 'from' | 'to') => {
    if (!a) return {};
    if ('rect' in a) return { [`${prefix}Rect`]: a.rect };
    return { [`${prefix}At`]: a.at, ...(prefix === 'from' && a.size ? { fromSize: a.size } : {}) };
  };
  const text = clean(n.text, NOTE_TEXT_MAX);
  // The bubble's look: on the note's colour unless the person chose a background.
  const { back, fore, size } = resolveCardStyle(s.card, s.color, s.ink);
  const look = text ? { ...(back ? { back } : {}), ...(fore ? { fore } : {}), ...(size ? { size } : {}) } : {};
  return { op: 'note', id, shape: n.shape, pid: n.pid, app: clean(n.app, 40), ...end(n.from, 'from'), ...end(n.to, 'to'), ...(text ? { text } : {}), seconds: Math.max(1, Math.min(600, Math.round(n.seconds))), color: s.color, ink: s.ink, mode: s.mode, ...look };
}

// ---- Windows: a fixed PowerShell and C# script, kept running ----

/**
 * The loader in -EncodedCommand, like PS_LOADER in system.ts but for a process that keeps reading: the first line on
 * stdin is the fixed script (base64), every later line one message of data, which only ConvertFrom-Json reads.
 */
export const PS_POINTER_LOADER = String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
. ([scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine().Trim()))))
`;

/**
 * The overlay on Windows. Its windows are layered (per-pixel alpha, UpdateLayeredWindow), topmost, never activated
 * (WS_EX_NOACTIVATE, MA_NOACTIVATE), tool windows owned by a hidden window (so nobody's main window: not in the
 * taskbar, Alt-Tab or system_apps). The pointer and the notes are also WS_EX_TRANSPARENT and answer WM_NCHITTEST with
 * HTTRANSPARENT, so WindowFromPoint and every click go to what is under them; the Stop pill alone takes a click.
 * Per-monitor DPI aware, so it counts the same physical pixels as the pointer tools, and the cursor and label are
 * drawn at the monitor's scale (sharp at 150% and 200%). The UI has its own thread; the
 * script's thread reads the messages. C# 5 (what Add-Type compiles in Windows PowerShell 5.1).
 */
export const PS_POINTER = String.raw`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.Drawing.Drawing2D;
using System.Drawing.Imaging; using System.Drawing.Text; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Forms;

static class FlNative {
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct SZ { public int W, H; }
  [StructLayout(LayoutKind.Sequential)] public struct RC { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential, Pack = 1)] public struct BLEND { public byte Op, Flags, Alpha, Format; }
  [DllImport("user32.dll")] public static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, ref PT pos, ref SZ size, IntPtr src, ref PT srcPos, int key, ref BLEND blend, int flags);
  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr o);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(PT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(PT p, uint flags);
  [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr h, uint affinity);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
}

/// One overlay window: layered, topmost, never activated, owned by a hidden window; click-through unless it is the Stop pill.
public class FlLayer : Form {
  readonly IntPtr owner; readonly bool clickable;
  public Action Clicked;
  public bool On;
  public Rectangle Bounds0;
  public FlLayer(IntPtr owner, bool clickable) { this.owner = owner; this.clickable = clickable; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; }
  protected override CreateParams CreateParams {
    get { var cp = base.CreateParams; cp.ExStyle |= 0x80000 | 0x8 | 0x8000000 | 0x80 | (clickable ? 0 : 0x20); cp.Parent = owner; return cp; }
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override void WndProc(ref Message m) {
    if (!clickable && m.Msg == 0x84) { m.Result = new IntPtr(-1); return; } // WM_NCHITTEST: HTTRANSPARENT
    if (m.Msg == 0x21) { m.Result = new IntPtr(3); return; }                // WM_MOUSEACTIVATE: MA_NOACTIVATE
    if (clickable && m.Msg == 0x202 && Clicked != null) Clicked();          // WM_LBUTTONUP
    base.WndProc(ref m);
  }
  public void Put(Bitmap bmp, int x, int y, byte alpha) {
    IntPtr screen = FlNative.GetDC(IntPtr.Zero), mem = FlNative.CreateCompatibleDC(screen), hb = bmp.GetHbitmap(Color.FromArgb(0)), old = FlNative.SelectObject(mem, hb);
    try {
      var pos = new FlNative.PT { X = x, Y = y }; var size = new FlNative.SZ { W = bmp.Width, H = bmp.Height }; var src = new FlNative.PT();
      var blend = new FlNative.BLEND { Op = 0, Flags = 0, Alpha = alpha, Format = 1 };
      FlNative.UpdateLayeredWindow(Handle, screen, ref pos, ref size, mem, ref src, 0, ref blend, 2);
      // HWND_TOPMOST, without moving, sizing or activating it: SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER.
      FlNative.SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x10 | 0x40 | 0x200);
      On = true; Bounds0 = new Rectangle(x, y, bmp.Width, bmp.Height);
    } finally { FlNative.SelectObject(mem, old); FlNative.DeleteObject(hb); FlNative.DeleteDC(mem); FlNative.ReleaseDC(IntPtr.Zero, screen); }
  }
  public void Off() { if (On) FlNative.ShowWindow(Handle, 0); On = false; }
}

public static class FlPointer {
  /// Whose work the Stop pill names.
  public static string Who = "FriedLiver";
  class Drawn { public int Id; public string Shape; public RectangleF A; public RectangleF B; public bool HasB; public string Text; public DateTime Until; public Color Color, Ink, Back; public float Size; public RectangleF Box; }

  static FlLayer pointer, notesWin, stopWin, sayWin, resumeWin, closeWin;
  // After a take-over that resumes by itself: "waiting" or "resuming" (the pill above Stop, with Keep paused), else "".
  static string resumeState = "", resumeDrawn = "";
  // The note whose × shows (the pointer rests on it), or 0.
  static int closeFor;
  // A reply card (system_ui_say): which one, and until when.
  static int sayId; static DateTime sayUntil = DateTime.MinValue;
  static readonly ManualResetEvent up = new ManualResetEvent(false);
  static readonly object outLock = new object();
  static int idleMs = 60000;
  static DateTime last = DateTime.UtcNow;

  // The cursor: glides from where it last was to the tip (where the action lands); the label stays off what it names.
  static string kind = "", label = "";
  static Color color = Color.FromArgb(0x24, 0x57, 0xe6), ink = Color.White;
  static PointF from, to, now, dragTo; static RectangleF avoid; static bool hasTip, click, showing, wasTip; static int shownId;
  static DateTime moved = DateTime.MinValue, doneAt = DateTime.MaxValue, lastShown = DateTime.MinValue;
  static int holdMs = 600, moveMs = 260, leadMs = 350;
  static readonly List<Drawn> notes = new List<Drawn>();
  // The Stop pill: what it says depends on the mode; shown for a while after each action, or while a run says so.
  static string mode = "background", app = "";
  static DateTime stopUntil = DateTime.MinValue; static bool stopForced; static string stopDrawn = "";

  static void Say(string line) { lock (outLock) { Console.Out.WriteLine(line); Console.Out.Flush(); } }

  public static void Start(int idle, bool capturable) {
    idleMs = idle;
    var t = new Thread(() => {
      try { if (FlNative.SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero) FlNative.SetProcessDPIAware(); } catch (Exception) { try { FlNative.SetProcessDPIAware(); } catch (Exception) { } }
      var owner = new Form(); var oh = owner.Handle; // never shown: the overlay windows' owner
      pointer = new FlLayer(oh, false); notesWin = new FlLayer(oh, false); stopWin = new FlLayer(oh, true);
      sayWin = new FlLayer(oh, true); resumeWin = new FlLayer(oh, true); closeWin = new FlLayer(oh, true);
      foreach (var w in new FlLayer[] { pointer, notesWin, stopWin, sayWin, resumeWin, closeWin }) {
        var h = w.Handle; FlNative.ShowWindow(h, 0);
        // Content protection, like the Companion's windows: left out of screen pictures (WDA_EXCLUDEFROMCAPTURE, else
        // WDA_MONITOR before Windows 10 2004), so system_screen shows what is under the overlay.
        if (!capturable && !FlNative.SetWindowDisplayAffinity(h, 0x11)) FlNative.SetWindowDisplayAffinity(h, 0x1);
      }
      stopWin.Clicked = () => { Say("{\"event\":\"stop\"}"); Halt(); };
      sayWin.Clicked = () => { Say("{\"event\":\"dismissed\",\"id\":" + sayId + "}"); sayWin.Off(); sayUntil = DateTime.MinValue; };
      resumeWin.Clicked = () => { Say("{\"event\":\"keep\"}"); resumeState = ""; };
      closeWin.Clicked = () => {
        int id = closeFor; if (id == 0) return;
        notes.RemoveAll(n => n.Id == id); HideCloser(); PaintNotes();
        Say("{\"event\":\"cleared\",\"id\":" + id + "}");
      };
      var tick = new System.Windows.Forms.Timer(); tick.Interval = 15; tick.Tick += (s, e) => Tick(); tick.Start();
      up.Set();
      Application.Run();
    });
    t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start();
    up.WaitOne();
  }

  static void OnUi(Action a) { last = DateTime.UtcNow; try { pointer.BeginInvoke(a); } catch (Exception) { } }

  static Color Hex(string s, Color fallback) {
    if (s == null || s.Length != 7 || s[0] != '#') return fallback;
    int n; if (!int.TryParse(s.Substring(1), System.Globalization.NumberStyles.HexNumber, null, out n)) return fallback;
    return Color.FromArgb((n >> 16) & 255, (n >> 8) & 255, n & 255);
  }

  /// The app's window as system_screenshot_window captures it on Windows: its main window, in physical pixels.
  static RectangleF WindowOf(int pid) {
    IntPtr h = IntPtr.Zero;
    try { using (var p = Process.GetProcessById(pid)) h = p.MainWindowHandle; } catch (Exception) { }
    FlNative.RC r;
    if (h == IntPtr.Zero || !FlNative.IsWindowVisible(h) || FlNative.IsIconic(h) || !FlNative.GetWindowRect(h, out r) || r.R <= r.L || r.B <= r.T) return RectangleF.Empty;
    return new RectangleF(r.L, r.T, r.R - r.L, r.B - r.T);
  }

  /// Whether that app's window is the one on top at a screen pixel (the overlay's own are transparent to this).
  static bool OnTop(int pid, PointF p) {
    var top = FlNative.WindowFromPoint(new FlNative.PT { X = (int)Math.Round(p.X), Y = (int)Math.Round(p.Y) });
    if (top == IntPtr.Zero) return false;
    var root = FlNative.GetAncestor(top, 2); if (root == IntPtr.Zero) root = top;
    uint owner; FlNative.GetWindowThreadProcessId(root, out owner);
    return owner == (uint)pid;
  }

  static PointF Center(RectangleF r) { return new PointF(r.X + r.Width / 2, r.Y + r.Height / 2); }

  public static void Show(int id, string k, double[] rect, double[] at, double[] dto, int pid, string a, string text, string c, string i, int move, int lead, string m, string aim, bool clicks) {
    OnUi(() => {
      // The tip: a control's middle (a text field's left edge), or the exact pixel; "box" is what the label must not cover.
      PointF tip = PointF.Empty; bool hasT = true; RectangleF box; var win = RectangleF.Empty;
      if (k == "frame" && rect != null && rect.Length == 4 && rect[2] > 0 && rect[3] > 0) {
        box = new RectangleF((float)rect[0], (float)rect[1], (float)rect[2], (float)rect[3]);
        tip = aim == "left" ? new PointF(box.X + Math.Min(8f * Dpi(Center(box)), box.Width / 2), Center(box).Y) : Center(box);
      } else if ((k == "point" || k == "drag") && at != null && at.Length == 2) {
        win = WindowOf(pid); if (win.IsEmpty) { Say("{\"shown\":" + id + ",\"error\":\"nowindow\"}"); return; }
        tip = new PointF(win.X + (float)at[0], win.Y + (float)at[1]); box = new RectangleF(tip.X - 2, tip.Y - 2, 0, 0);
      } else if (k == "window") {
        win = WindowOf(pid); if (win.IsEmpty) { Say("{\"shown\":" + id + ",\"error\":\"nowindow\"}"); return; }
        hasT = false; box = new RectangleF(win.X + 12, win.Y + 34, 0, 0);
      } else return;
      if (hasT) box = RectangleF.Union(box, CursorBox(tip));
      ClearNotes();
      mode = m == "pause" ? "pause" : "background"; app = a ?? "";
      stopUntil = DateTime.UtcNow.AddSeconds(20);
      // In the background, nothing over the person's work: only where that app's window is the one on top.
      if (mode == "background" && !OnTop(pid, hasT ? tip : Center(box))) { showing = false; pointer.Off(); shownId = id; Say("{\"shown\":" + id + ",\"hidden\":true}"); return; }
      dragTo = k == "drag" && dto != null && dto.Length == 2 && !win.IsEmpty ? new PointF(win.X + (float)dto[0], win.Y + (float)dto[1]) : PointF.Empty;
      bool glide = hasT && wasTip && (showing || (DateTime.UtcNow - lastShown).TotalMilliseconds < 3000);
      // Never popping up in place: from where it was, else gliding in from a little up and to the left.
      float s0 = hasT ? Dpi(tip) : 1f;
      from = glide ? now : new PointF(tip.X - 70 * s0, tip.Y - 50 * s0); to = tip; now = from; avoid = box; hasTip = hasT; wasTip = hasT; click = clicks && hasT;
      kind = k; label = text ?? ""; shownId = id;
      color = Hex(c, color); ink = Hex(i, ink); moveMs = Math.Max(0, Math.Min(3000, move)); leadMs = Math.Max(0, Math.Min(3000, lead));
      moved = DateTime.UtcNow; doneAt = DateTime.MaxValue; showing = true;
      Step();
      var pill = LabelAt(to);
      string answer = "{\"shown\":" + id;
      if (hasT) answer += ",\"tip\":[" + (int)Math.Round(to.X) + "," + (int)Math.Round(to.Y) + "]";
      if (label.Length > 0) answer += ",\"label\":[" + (int)Math.Round(pill.X) + "," + (int)Math.Round(pill.Y) + "," + (int)Math.Round(pill.Width) + "," + (int)Math.Round(pill.Height) + "]";
      Say(answer + "}");
    });
  }

  public static void Done(int id, int hold) {
    OnUi(() => { stopUntil = DateTime.UtcNow.AddSeconds(20); if (id == shownId) { holdMs = Math.Max(0, Math.Min(5000, hold)); doneAt = DateTime.UtcNow; } });
  }

  public static void Halt() {
    OnUi(() => { showing = false; pointer.Off(); ClearNotes(); stopForced = false; stopUntil = DateTime.MinValue; stopWin.Off(); stopDrawn = ""; sayWin.Off(); sayUntil = DateTime.MinValue; resumeState = ""; });
  }

  public static void Clear() { OnUi(() => ClearNotes()); }

  static void ClearNotes() { notes.Clear(); notesWin.Off(); HideCloser(); }

  /// After a take-over that resumes by itself: the pill above Stop says so ("waiting", "resuming"), or goes ("off").
  public static void Resume(string state) {
    OnUi(() => { resumeState = state == "waiting" || state == "resuming" ? state : ""; if (resumeState.Length > 0) mode = "pause"; });
  }

  /// A note's ×, while the pointer rests on the note: at its upper-left corner; a click on it clears that note only.
  static void Hover() {
    if (notes.Count == 0) { if (closeFor != 0) HideCloser(); return; }
    var c = Cursor.Position; var p = new PointF(c.X, c.Y);
    if (closeFor != 0 && closeWin.On && RectangleF.Inflate(closeWin.Bounds0, 2, 2).Contains(p)) return;
    int hit = 0; RectangleF box = RectangleF.Empty;
    foreach (var n in notes) if (!n.Box.IsEmpty && RectangleF.Inflate(n.Box, 6, 6).Contains(p) && n.Id > hit) { hit = n.Id; box = n.Box; }
    if (hit == closeFor) return;
    if (hit == 0) { HideCloser(); return; }
    float s = Dpi(new PointF(box.X, box.Y)); int size = (int)Math.Round(22 * s);
    var screen = Screen.FromPoint(new Point((int)box.X, (int)box.Y)).Bounds;
    int x = (int)Math.Round(box.X - size / 2f + 4 * s), y = (int)Math.Round(box.Y - size / 2f + 4 * s);
    x = Math.Max(screen.X + 2, Math.Min(x, screen.Right - size - 2)); y = Math.Max(screen.Y + 2, y);
    using (var bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var b = new SolidBrush(Color.FromArgb(242, 23, 25, 31))) g.FillEllipse(b, 1, 1, size - 2, size - 2);
        using (var edge = new Pen(Color.White, 1.5f * s)) g.DrawEllipse(edge, 1.5f * s, 1.5f * s, size - 3 * s, size - 3 * s);
        using (var pen = new Pen(Color.White, 2f * s)) {
          pen.StartCap = LineCap.Round; pen.EndCap = LineCap.Round; float a = 7 * s, z = size - 7 * s;
          g.DrawLine(pen, a, a, z, z); g.DrawLine(pen, z, a, a, z);
        }
      }
      closeWin.Put(bmp, x, y, 255);
    }
    closeFor = hit;
    Say("{\"closer\":[" + x + "," + y + "," + size + "," + size + "],\"id\":" + hit + "}");
  }

  static void HideCloser() { closeFor = 0; closeWin.Off(); }

  /// Above the Stop pill (bottom middle while paused for the person): "Paused · resumes when you stop  Keep paused", then "Resuming…".
  static void PaintResume() {
    var area = Screen.PrimaryScreen.WorkingArea;
    string lead = resumeState == "resuming" ? "Resuming\u2026" : "Paused \u00b7 resumes when you stop", tail = "Keep paused";
    using (var font = new Font("Segoe UI Semibold", 9f, FontStyle.Regular, GraphicsUnit.Point))
    using (var probe = new Bitmap(1, 1)) using (var pg = Graphics.FromImage(probe)) {
      var ls = pg.MeasureString(lead, font); var ts = pg.MeasureString(tail, font);
      float w = 14 + ls.Width + 10 + ts.Width + 18 + 14, h = Math.Max(30, ls.Height + 12);
      int x = area.X + (area.Width - (int)w) / 2, y = area.Bottom - (int)h - 24 - 30 - 10;
      using (var bmp = new Bitmap((int)Math.Ceiling(w) + 8, (int)Math.Ceiling(h) + 8, PixelFormat.Format32bppArgb)) {
        using (var g = Graphics.FromImage(bmp)) {
          g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
          var pill = new RectangleF(4, 3, w, h);
          using (var p = Round(pill, h / 2)) {
            using (var shadow = new SolidBrush(Color.FromArgb(60, 0, 0, 0))) { g.TranslateTransform(0, 2); g.FillPath(shadow, p); g.TranslateTransform(0, -2); }
            using (var b = new SolidBrush(Color.FromArgb(242, 23, 25, 31))) g.FillPath(b, p);
            using (var edge = new Pen(resumeState == "resuming" ? color : Color.FromArgb(48, 255, 255, 255), 1f)) g.DrawPath(edge, p);
          }
          float tx = pill.X + 14, ty = pill.Y + (h - ls.Height) / 2;
          using (var dim = new SolidBrush(Color.FromArgb(235, 255, 255, 255))) g.DrawString(lead, font, dim, tx, ty);
          var button = new RectangleF(tx + ls.Width + 10, pill.Y + 5, ts.Width + 18, h - 10);
          using (var bp = Round(button, button.Height / 2)) using (var bb = new SolidBrush(color)) g.FillPath(bb, bp);
          using (var white = new SolidBrush(Color.White)) g.DrawString(tail, font, white, button.X + 9, ty);
        }
        resumeWin.Put(bmp, x - 4, y - 3, 255);
        Say("{\"resume\":[" + x + "," + y + "," + (int)w + "," + (int)h + "],\"state\":\"" + resumeState + "\"}");
      }
    }
  }

  /// One end of a note on screen: a control's frame, or a pixel (and size) of the window's screenshot.
  static bool Anchor(double[] rect, double[] at, double[] size, RectangleF win, out RectangleF r) {
    r = RectangleF.Empty;
    if (rect != null && rect.Length == 4) { r = new RectangleF((float)rect[0], (float)rect[1], (float)rect[2], (float)rect[3]); return true; }
    if (at != null && at.Length == 2 && !win.IsEmpty) {
      float w = size != null && size.Length == 2 ? (float)size[0] : 0, h = size != null && size.Length == 2 ? (float)size[1] : 0;
      r = new RectangleF(win.X + (float)at[0], win.Y + (float)at[1], w, h); return true;
    }
    return false;
  }

  public static void Note(int id, string shape, double[] fromRect, double[] fromAt, double[] fromSize, double[] toRect, double[] toAt, int pid, string a, string text, int seconds, string c, string i, string m, string back, string fore, double size) {
    OnUi(() => {
      var win = WindowOf(pid);
      RectangleF A, B; bool hasA = Anchor(fromRect, fromAt, fromSize, win, out A), hasB = Anchor(toRect, toAt, null, win, out B);
      if (!hasA && shape == "text") {
        if (win.IsEmpty) { Say("{\"noted\":" + id + ",\"error\":\"nowindow\"}"); return; }
        A = new RectangleF(win.X + win.Width / 2, win.Y + 48, 0, 0); hasA = true;
      }
      if (!hasA || (shape == "arrow" && !hasB)) { Say("{\"noted\":" + id + ",\"error\":\"nowhere\"}"); return; }
      mode = m == "pause" ? "pause" : "background"; app = a ?? "";
      if (mode == "background" && !OnTop(pid, Center(A))) { Say("{\"noted\":" + id + ",\"hidden\":true}"); return; }
      notes.RemoveAll(n => n.Id == id);
      var noteColor = Hex(c, color);
      // The bubble in the person's card style when they set one (the host keeps its text at 4.5:1 on it).
      notes.Add(new Drawn { Id = id, Shape = shape, A = A, B = B, HasB = hasB, Text = text ?? "", Until = DateTime.UtcNow.AddSeconds(Math.Max(1, Math.Min(600, seconds))), Color = noteColor, Ink = Hex(fore, Hex(i, ink)), Back = Hex(back, noteColor), Size = size >= 11 && size <= 24 ? (float)size : 13f });
      stopUntil = DateTime.UtcNow.AddSeconds(20);
      PaintNotes();
      Say("{\"noted\":" + id + "}");
    });
  }

  public static void Run(bool on) { OnUi(() => { stopForced = on; if (!on) stopUntil = DateTime.MinValue; }); }

  static int ticks;
  static void Tick() {
    if (showing) Step();
    int before = notes.Count;
    notes.RemoveAll(n => n.Until <= DateTime.UtcNow);
    if (notes.Count != before) { if (closeFor != 0 && !notes.Exists(n => n.Id == closeFor)) HideCloser(); PaintNotes(); }
    // Where the pointer rests, every 75 ms or so: a note's × shows while it is over the note.
    if (++ticks % 5 == 0) Hover();
    if (resumeState != resumeDrawn) { resumeDrawn = resumeState; if (resumeState.Length == 0) resumeWin.Off(); else PaintResume(); }
    bool stop = stopForced || DateTime.UtcNow < stopUntil || resumeState.Length > 0;
    string want = !stop ? "" : mode == "pause" || resumeState.Length > 0 ? "pause" : "background:" + app;
    if (want != stopDrawn) { stopDrawn = want; if (want == "") stopWin.Off(); else PaintStop(); }
    if (sayWin.On && DateTime.UtcNow > sayUntil) sayWin.Off();
    if ((DateTime.UtcNow - last).TotalMilliseconds > idleMs && notes.Count == 0 && !stopForced && !sayWin.On && resumeState.Length == 0) Environment.Exit(0);
  }

  static float Lerp(float a, float b, double t) { return (float)(a + (b - a) * t); }

  static void Step() {
    double el = (DateTime.UtcNow - moved).TotalMilliseconds;
    double t = moveMs <= 0 ? 1 : Math.Min(1.0, el / moveMs), e = t < 0.5 ? 4 * t * t * t : 1 - Math.Pow(-2 * t + 2, 3) / 2;
    now = new PointF(Lerp(from.X, to.X, e), Lerp(from.Y, to.Y, e));
    double since = (DateTime.UtcNow - doneAt).TotalMilliseconds;
    double alpha = since < holdMs ? Math.Min(1.0, el / 120.0 + 0.35) : Math.Max(0, 1 - (since - holdMs) / 300.0);
    if (alpha <= 0) { showing = false; lastShown = DateTime.UtcNow; pointer.Off(); return; }
    // A drag: the cursor travels the path to where it lets go while the drag happens.
    PointF tip = now;
    if (kind == "drag" && el > leadMs) { double d = Math.Min(1.0, (el - leadMs) / 600.0); d = d < 0.5 ? 4 * d * d * d : 1 - Math.Pow(-2 * d + 2, 3) / 2; tip = new PointF(Lerp(now.X, dragTo.X, d), Lerp(now.Y, dragTo.Y, d)); }
    // A click: a brief ripple at the tip (220 ms) once the cursor is there, when the action happens.
    double rippleAt = Math.Max(leadMs, moveMs), r = click ? (el - rippleAt) / 220.0 : -1;
    PaintPointer(tip, alpha, r >= 0 && r <= 1 ? r : -1);
  }

  /// Screen pixels per 96-DPI pixel where p is (1 on CI, 1.5 or 2 on scaled monitors).
  static float Dpi(PointF p) {
    try {
      uint x, y; var mon = FlNative.MonitorFromPoint(new FlNative.PT { X = (int)p.X, Y = (int)p.Y }, 2);
      if (FlNative.GetDpiForMonitor(mon, 0, out x, out y) == 0 && x >= 48) return x / 96f;
    } catch (Exception) { }
    return 1f;
  }

  /// The cursor's outline, tip first, about 24 px tall at 96 DPI.
  static readonly PointF[] Arrow = new PointF[] { new PointF(0, 0), new PointF(0, 21), new PointF(5.4f, 16), new PointF(9.2f, 24), new PointF(12.4f, 22.6f), new PointF(8.8f, 14.8f), new PointF(15.4f, 14.8f) };

  /// Where the cursor is drawn with its tip at p, with room for its outline and shadow.
  static RectangleF CursorBox(PointF p) { float s = Dpi(p); return new RectangleF(p.X - 2 * s, p.Y - 2 * s, 20 * s, 29 * s); }

  static Font LabelFont(float s) { return new Font("Segoe UI Semibold", 9f * s, FontStyle.Regular, GraphicsUnit.Point); }

  /// The label beside the cursor at "tip": below what it names, else above it, else beside the cursor; never over the tip.
  static RectangleF LabelAt(PointF tip) {
    if (label.Length == 0) return RectangleF.Empty;
    PointF anchor = hasTip ? tip : new PointF(avoid.X, avoid.Y);
    float s = Dpi(anchor);
    // While the cursor glides, the label keeps its place relative to what it names.
    var box = hasTip ? RectangleF.Union(new RectangleF(avoid.X + (tip.X - to.X), avoid.Y + (tip.Y - to.Y), avoid.Width, avoid.Height), CursorBox(tip)) : avoid;
    using (var font = LabelFont(s)) using (var probe = new Bitmap(1, 1)) using (var g = Graphics.FromImage(probe)) {
      var size = g.MeasureString(label, font);
      var pill = new RectangleF(anchor.X + 4 * s, box.Bottom + 8 * s, (float)Math.Ceiling(size.Width) + 18 * s, (float)Math.Ceiling(size.Height) + 8 * s);
      var screen = Screen.FromPoint(new Point((int)anchor.X, (int)anchor.Y)).Bounds;
      if (pill.Bottom > screen.Bottom - 6) pill.Y = box.Y - 8 * s - pill.Height;
      if (pill.Y < screen.Y + 6 && hasTip) { pill.X = tip.X + 22 * s; pill.Y = tip.Y + 8 * s; }
      // A tall control (a text area): beside the cursor, not far below it.
      if (hasTip && (pill.Y - tip.Y > 64 * s || tip.Y - pill.Bottom > 64 * s)) { pill.X = tip.X + 22 * s; pill.Y = tip.Y + 8 * s; }
      pill.X = Math.Max(screen.X + 6, Math.Min(pill.X, screen.Right - 6 - pill.Width));
      return pill;
    }
  }

  static void PaintPointer(PointF tip, double alpha, double ripple) {
    float s = Dpi(tip);
    var pill = LabelAt(tip);
    var all = hasTip ? RectangleF.Inflate(CursorBox(tip), 4 * s, 4 * s) : RectangleF.Empty;
    if (ripple >= 0) all = RectangleF.Union(all, new RectangleF(tip.X - 20 * s, tip.Y - 20 * s, 40 * s, 40 * s));
    if (!pill.IsEmpty) all = all.IsEmpty ? RectangleF.Inflate(pill, 4, 4) : RectangleF.Union(all, RectangleF.Inflate(pill, 4, 4));
    if (all.IsEmpty) { pointer.Off(); return; }
    int x0, y0;
    using (var bmp = Canvas(all, out x0, out y0)) {
      if (bmp == null) return;
      using (var g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.AntiAlias; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.TranslateTransform(-x0, -y0);
        if (ripple >= 0) {
          float rad = (float)((6 + 10 * ripple) * s); int a = (int)Math.Round(230 * (1 - ripple));
          using (var fill = new SolidBrush(Color.FromArgb(a / 4, color))) g.FillEllipse(fill, tip.X - rad, tip.Y - rad, 2 * rad, 2 * rad);
          using (var pen = new Pen(Color.FromArgb(a, color), 2f * s)) g.DrawEllipse(pen, tip.X - rad, tip.Y - rad, 2 * rad, 2 * rad);
        }
        if (hasTip) {
          // FriedLiver's cursor: a crisp arrow in the accent colour with a thin white outline and a soft shadow.
          var arrow = new PointF[Arrow.Length];
          for (int k = 0; k < Arrow.Length; k++) arrow[k] = new PointF(tip.X + Arrow[k].X * s, tip.Y + Arrow[k].Y * s);
          using (var path = new GraphicsPath()) {
            path.AddPolygon(arrow);
            for (int k = 3; k >= 1; k--) {
              g.TranslateTransform(0, 1.5f * s);
              using (var soft = new Pen(Color.FromArgb(22, 0, 0, 0), k * 2f * s)) { soft.LineJoin = LineJoin.Round; g.DrawPath(soft, path); }
              g.TranslateTransform(0, -1.5f * s);
            }
            using (var b = new SolidBrush(color)) g.FillPath(b, path);
            using (var pen = new Pen(Color.White, 1.5f * s)) { pen.LineJoin = LineJoin.Round; g.DrawPath(pen, path); }
          }
        }
        if (!pill.IsEmpty) using (var font = LabelFont(s)) DrawPill(g, pill, label, font, color, ink);
      }
      pointer.Put(bmp, x0, y0, (byte)Math.Round(255 * alpha));
    }
  }

  static GraphicsPath Round(RectangleF r, float radius) {
    var p = new GraphicsPath(); float d = Math.Max(1, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
    p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
    p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure();
    return p;
  }

  static void DrawPill(Graphics g, RectangleF pill, string text, Font font, Color back, Color fore) {
    using (var p = Round(pill, pill.Height / 2)) {
      using (var shadow = new SolidBrush(Color.FromArgb(50, 0, 0, 0))) { g.TranslateTransform(0, 1.5f); g.FillPath(shadow, p); g.TranslateTransform(0, -1.5f); }
      using (var b = new SolidBrush(Color.FromArgb(247, back))) g.FillPath(b, p);
    }
    using (var f = new SolidBrush(fore)) g.DrawString(text, font, f, pill.X + 9, pill.Y + 4);
  }

  static Bitmap Canvas(RectangleF all, out int x0, out int y0) {
    x0 = (int)Math.Floor(all.X); y0 = (int)Math.Floor(all.Y);
    int w = (int)Math.Ceiling(all.Right) - x0, h = (int)Math.Ceiling(all.Bottom) - y0;
    if (w <= 0 || h <= 0 || w > 16384 || h > 16384) return null;
    return new Bitmap(w, h, PixelFormat.Format32bppArgb);
  }

  static readonly Dictionary<float, Font> noteFonts = new Dictionary<float, Font>();
  /// A note's font at its size (friedliver.system.cardStyle; 10 pt at the default 13).
  static Font NoteFont(Drawn n) {
    float pt = 10f * n.Size / 13f; Font f;
    if (!noteFonts.TryGetValue(pt, out f)) { f = new Font("Segoe UI", pt, FontStyle.Regular, GraphicsUnit.Point); noteFonts[pt] = f; }
    return f;
  }

  static void PaintNotes() {
    if (notes.Count == 0) { notesWin.Off(); return; }
    using (var font = new Font("Segoe UI", 10f, FontStyle.Regular, GraphicsUnit.Point))
    using (var probe = new Bitmap(1, 1)) using (var pg = Graphics.FromImage(probe)) {
      var bubbles = new Dictionary<int, RectangleF>();
      RectangleF all = RectangleF.Empty;
      foreach (var n in notes) {
        RectangleF covers;
        RectangleF shape = n.Shape == "circle" ? (n.A.Width > 0 ? RectangleF.Inflate(n.A, 10, 10) : new RectangleF(n.A.X - 26, n.A.Y - 26, 52, 52)) : RectangleF.Inflate(n.A, 4, 4);
        if (n.Shape == "arrow") shape = RectangleF.FromLTRB(Math.Min(n.A.X, Center(n.B).X), Math.Min(n.A.Y, Center(n.B).Y), Math.Max(n.A.X, Center(n.B).X), Math.Max(n.A.Y, Center(n.B).Y));
        var box = RectangleF.Inflate(shape, 18, 18);
        covers = n.Shape == "text" ? RectangleF.Empty : shape;
        if (n.Text.Length > 0) {
          var s = pg.MeasureString(n.Text, NoteFont(n), (int)(280 * n.Size / 13f));
          var b = new RectangleF(Center(shape).X - (s.Width + 24) / 2, shape.Bottom + 10, (float)Math.Ceiling(s.Width) + 24, (float)Math.Ceiling(s.Height) + 16);
          if (n.Shape == "text") b.Y = n.A.Y;
          var screen = Screen.FromPoint(new Point((int)b.X, (int)b.Y)).WorkingArea;
          if (b.Bottom > screen.Bottom - 4) b.Y = shape.Y - 10 - b.Height;
          b.X = Math.Max(screen.X + 4, Math.Min(b.X, screen.Right - 4 - b.Width));
          bubbles[n.Id] = b;
          box = RectangleF.Union(box, RectangleF.Inflate(b, 6, 6));
          covers = covers.IsEmpty ? b : RectangleF.Union(covers, b);
        }
        // What the note covers on screen: the pointer resting there shows its × (Hover).
        n.Box = covers.IsEmpty ? RectangleF.Inflate(n.A, 4, 4) : covers;
        all = all.IsEmpty ? box : RectangleF.Union(all, box);
      }
      int x0, y0;
      using (var bmp = Canvas(all, out x0, out y0)) {
        if (bmp == null) return;
        using (var g = Graphics.FromImage(bmp)) {
          g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
          g.TranslateTransform(-x0, -y0);
          foreach (var n in notes) {
            using (var glow = new Pen(Color.FromArgb(40, n.Color), 10f)) using (var pen = new Pen(n.Color, 3.5f)) {
              pen.StartCap = LineCap.Round; pen.EndCap = LineCap.Round; glow.StartCap = LineCap.Round; glow.EndCap = LineCap.Round;
              if (n.Shape == "circle") { var r = n.A.Width > 0 ? RectangleF.Inflate(n.A, 10, 10) : new RectangleF(n.A.X - 26, n.A.Y - 26, 52, 52); g.DrawEllipse(glow, r); g.DrawEllipse(pen, r); }
              if (n.Shape == "highlight") using (var p = Round(RectangleF.Inflate(n.A, 3, 3), 6)) using (var fill = new SolidBrush(Color.FromArgb(46, n.Color))) { g.FillPath(fill, p); pen.Width = 2f; g.DrawPath(pen, p); }
              if (n.Shape == "arrow") {
                var b = Center(n.B); var a = n.A.Width > 0 ? Center(n.A) : new PointF(n.A.X, n.A.Y);
                pen.CustomEndCap = new AdjustableArrowCap(4, 4, true);
                g.DrawLine(glow, a, b); g.DrawLine(pen, a, b);
              }
            }
            RectangleF bubble;
            if (bubbles.TryGetValue(n.Id, out bubble)) {
              using (var p = Round(bubble, 10)) {
                using (var shadow = new SolidBrush(Color.FromArgb(55, 0, 0, 0))) { g.TranslateTransform(0, 2); g.FillPath(shadow, p); g.TranslateTransform(0, -2); }
                using (var b = new SolidBrush(Color.FromArgb(248, n.Back))) g.FillPath(b, p);
              }
              using (var f = new SolidBrush(n.Ink)) g.DrawString(n.Text, NoteFont(n), f, new RectangleF(bubble.X + 12, bubble.Y + 8, bubble.Width - 20, bubble.Height - 12));
            }
          }
        }
        notesWin.Put(bmp, x0, y0, 255);
      }
    }
  }

  /// A short reply (system_ui_say) in a card by the corner pill (above it, bottom right), clear of what the pointer last
  /// pointed at (else at the top right); it goes after a click on it or "seconds". Styles: 0 text, 1 bold, 2 code, 3 a line break.
  public static void SayCard(int id, string[] texts, int[] styles, int seconds, string c, string m, string back, string fore, double size) {
    OnUi(() => {
      if (texts == null || styles == null || texts.Length != styles.Length || texts.Length == 0) { Say("{\"said\":" + id + ",\"error\":\"empty\"}"); return; }
      mode = m == "pause" ? "pause" : "background";
      var accentC = Hex(c, color);
      var area = Screen.PrimaryScreen.WorkingArea;
      float s = Dpi(new PointF(area.Right - 10, area.Bottom - 10));
      // The person's card style (friedliver.system.cardStyle): background, text (4.5:1, checked by the host), size.
      var backC = Hex(back, Color.FromArgb(23, 25, 31)); var foreC = Hex(fore, Color.White);
      bool light = 0.2126 * backC.R / 255.0 + 0.7152 * backC.G / 255.0 + 0.0722 * backC.B / 255.0 > 0.5;
      float px = size >= 11 && size <= 24 ? (float)size : 13f, k0 = px / 13f;
      float maxW = 300 * s * k0, lineH = 20 * s * k0, pad = 14 * s, left = 18 * s;
      var fmt = (StringFormat)StringFormat.GenericTypographic.Clone();
      fmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
      using (var plainF = new Font("Segoe UI", px * s, FontStyle.Regular, GraphicsUnit.Pixel))
      using (var boldF = new Font("Segoe UI Semibold", px * s, FontStyle.Regular, GraphicsUnit.Pixel))
      using (var codeF = new Font("Consolas", (px - 0.5f) * s, FontStyle.Regular, GraphicsUnit.Pixel))
      using (var probe = new Bitmap(1, 1)) using (var pg = Graphics.FromImage(probe)) {
        // Words placed on lines, wrapped at maxW.
        var placed = new List<Tuple<string, int, PointF, float>>();
        float x = 0, y = 0, widest = 0;
        for (int k = 0; k < texts.Length; k++) {
          if (styles[k] == 3) { x = 0; y += lineH; continue; }
          var font = styles[k] == 1 ? boldF : styles[k] == 2 ? codeF : plainF;
          foreach (System.Text.RegularExpressions.Match w in System.Text.RegularExpressions.Regex.Matches(texts[k] ?? "", @"\S+\s*|\s+")) {
            string word = w.Value;
            float ww = pg.MeasureString(word, font, PointF.Empty, fmt).Width;
            if (x > 0 && x + pg.MeasureString(word.TrimEnd(), font, PointF.Empty, fmt).Width > maxW) { x = 0; y += lineH; }
            if (x == 0 && word.Trim().Length == 0) continue;
            placed.Add(Tuple.Create(word, styles[k], new PointF(x, y), ww));
            x += ww; widest = Math.Max(widest, x);
          }
        }
        float W = (float)Math.Ceiling(Math.Min(widest, maxW + 40 * s) + left + pad), H = (float)Math.Ceiling(y + lineH + 2 * pad - 4 * s);
        int cx = (int)(area.Right - W - 16 * s), cy = (int)(area.Bottom - 16 * s - 30 * s - 10 * s - H);
        var card = new RectangleF(cx, cy, W, H);
        // Never over what the pointer last pointed at.
        if ((showing || (DateTime.UtcNow - lastShown).TotalMilliseconds < 3000) && card.IntersectsWith(RectangleF.Inflate(avoid, 8 * s, 8 * s))) { cy = (int)(area.Y + 16 * s); card.Y = cy; }
        using (var bmp = new Bitmap((int)W + 8, (int)H + 8, PixelFormat.Format32bppArgb)) {
          using (var g = Graphics.FromImage(bmp)) {
            g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            var box = new RectangleF(4, 3, W, H);
            using (var p = Round(box, 10 * s)) {
              using (var shadow = new SolidBrush(Color.FromArgb(60, 0, 0, 0))) { g.TranslateTransform(0, 2); g.FillPath(shadow, p); g.TranslateTransform(0, -2); }
              using (var b = new SolidBrush(Color.FromArgb(245, backC))) g.FillPath(b, p);
              g.SetClip(p);
              using (var stripe = new SolidBrush(accentC)) g.FillRectangle(stripe, box.X, box.Y, 4 * s, box.Height);
              g.ResetClip();
              using (var edge = new Pen(light ? Color.FromArgb(48, 0, 0, 0) : Color.FromArgb(48, 255, 255, 255), 1f)) g.DrawPath(edge, p);
            }
            using (var white = new SolidBrush(foreC)) using (var codeBack = new SolidBrush(light ? Color.FromArgb(28, 0, 0, 0) : Color.FromArgb(40, 255, 255, 255))) {
              foreach (var t in placed) {
                var font = t.Item2 == 1 ? boldF : t.Item2 == 2 ? codeF : plainF;
                float tx = box.X + left + t.Item3.X, ty = box.Y + pad - 2 * s + t.Item3.Y;
                if (t.Item2 == 2) using (var cb = Round(new RectangleF(tx - 2 * s, ty, pg.MeasureString(t.Item1.TrimEnd(), font, PointF.Empty, fmt).Width + 4 * s, lineH - 2 * s), 3 * s)) g.FillPath(codeBack, cb);
                g.DrawString(t.Item1, font, white, tx, ty + (t.Item2 == 2 ? 1.5f * s : 0), fmt);
              }
            }
          }
          sayWin.Put(bmp, cx - 4, cy - 3, 255);
        }
        sayId = id; sayUntil = DateTime.UtcNow.AddSeconds(Math.Max(1, Math.Min(600, seconds)));
        Say("{\"said\":" + id + ",\"card\":[" + cx + "," + cy + "," + (int)W + "," + (int)H + "]}");
      }
    });
  }

  /// The Stop pill. Working in the background: in the corner by the tray, "FriedLiver · working in Mail  ■ Stop".
  /// Paused for the person: at the bottom of the screen, "■ Stop  Esc Esc" (Esc twice stops only in that mode).
  static void PaintStop() {
    var area = Screen.PrimaryScreen.WorkingArea;
    bool bg = mode == "background";
    string lead = bg ? Who + " · working in " + (app.Length > 0 ? app : "an app") : "";
    using (var font = new Font("Segoe UI Semibold", 9f, FontStyle.Regular, GraphicsUnit.Point))
    using (var probe = new Bitmap(1, 1)) using (var pg = Graphics.FromImage(probe)) {
      float leadW = lead.Length > 0 ? pg.MeasureString(lead, font).Width + 10 : 0;
      string tail = bg ? "Stop" : "Stop    Esc Esc";
      var tailSize = pg.MeasureString(tail, font);
      float w = 14 + leadW + 18 + tailSize.Width + 14, h = Math.Max(30, tailSize.Height + 12);
      int x = bg ? area.Right - (int)w - 16 : area.X + (area.Width - (int)w) / 2, y = area.Bottom - (int)h - (bg ? 16 : 24);
      using (var bmp = new Bitmap((int)Math.Ceiling(w) + 8, (int)Math.Ceiling(h) + 8, PixelFormat.Format32bppArgb)) {
        using (var g = Graphics.FromImage(bmp)) {
          g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
          var pill = new RectangleF(4, 3, w, h);
          using (var p = Round(pill, h / 2)) {
            using (var shadow = new SolidBrush(Color.FromArgb(60, 0, 0, 0))) { g.TranslateTransform(0, 2); g.FillPath(shadow, p); g.TranslateTransform(0, -2); }
            using (var b = new SolidBrush(Color.FromArgb(242, 23, 25, 31))) g.FillPath(b, p);
            using (var edge = new Pen(Color.FromArgb(48, 255, 255, 255), 1f)) g.DrawPath(edge, p);
          }
          float tx = pill.X + 14, ty = pill.Y + (h - tailSize.Height) / 2;
          if (lead.Length > 0) { using (var dim = new SolidBrush(Color.FromArgb(225, 255, 255, 255))) g.DrawString(lead, font, dim, tx, ty); tx += leadW; }
          using (var red = new SolidBrush(Color.FromArgb(238, 68, 68))) g.FillRectangle(red, tx, pill.Y + h / 2 - 5, 10, 10);
          using (var white = new SolidBrush(Color.White)) g.DrawString(tail, font, white, tx + 16, ty);
        }
        stopWin.Put(bmp, x - 4, y - 3, 255);
        Say("{\"stop\":[" + x + "," + y + "," + (int)w + "," + (int)h + "]}");
      }
    }
  }
}
'@
if ($d.name) { [FlPointer]::Who = [string]$d.name }
[FlPointer]::Start([int]$d.idleMs, [bool]$d.capturable)
[Console]::Out.WriteLine('{"ready":true}'); [Console]::Out.Flush()
function FlNums($v) { if ($null -eq $v) { return ,$null }; return ,([double[]]@($v)) }
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line.Trim() -eq '') { continue }
  try { $m = $line | ConvertFrom-Json } catch { continue }
  $op = [string]$m.op
  if ($op -eq 'quit') { break }
  if ($op -eq 'done') { [FlPointer]::Done([int]$m.id, [int]$m.holdMs); continue }
  if ($op -eq 'clear') { [FlPointer]::Clear(); continue }
  if ($op -eq 'halt') { [FlPointer]::Halt(); continue }
  if ($op -eq 'run') { [FlPointer]::Run([bool]$m.on); continue }
  if ($op -eq 'resume') { [FlPointer]::Resume([string]$m.state); continue }
  if ($op -eq 'show') {
    [FlPointer]::Show([int]$m.id, [string]$m.kind, (FlNums $m.rect), (FlNums $m.at), (FlNums $m.to), [int]$m.pid, [string]$m.app, [string]$m.label, [string]$m.color, [string]$m.ink, [int]$m.moveMs, [int]$m.leadMs, [string]$m.mode, [string]$m.aim, [bool]$m.click)
    continue
  }
  if ($op -eq 'say') {
    $texts = New-Object System.Collections.Generic.List[string]; $styles = New-Object System.Collections.Generic.List[int]
    foreach ($r in @($m.runs)) {
      if ($r.br) { $texts.Add(''); $styles.Add(3) } else { $texts.Add([string]$r.text); if ($r.code) { $styles.Add(2) } elseif ($r.bold) { $styles.Add(1) } else { $styles.Add(0) } }
    }
    [FlPointer]::SayCard([int]$m.id, $texts.ToArray(), $styles.ToArray(), [int]$m.seconds, [string]$m.color, [string]$m.mode, [string]$m.back, [string]$m.fore, [double]$m.size)
    continue
  }
  if ($op -eq 'note') {
    [FlPointer]::Note([int]$m.id, [string]$m.shape, (FlNums $m.fromRect), (FlNums $m.fromAt), (FlNums $m.fromSize), (FlNums $m.toRect), (FlNums $m.toAt), [int]$m.pid, [string]$m.app, [string]$m.text, [int]$m.seconds, [string]$m.color, [string]$m.ink, [string]$m.mode, [string]$m.back, [string]$m.fore, [double]$m.size)
  }
}
`;

// ---- The process ----

export interface PointerCommand {
  file: string;
  args: string[];
  /** Written first on stdin (Windows: the script). */
  first?: string;
}

/** How the overlay starts on this platform, or undefined where there is none (a build without the helper; Linux without an X display). `name`: whose it is, on the pill that says what it works in. */
export function pointerCommand(platform: Platform | null, helper: string | undefined, env: NodeJS.ProcessEnv = process.env, idleMs = POINTER_TIMING.idleMs, name = 'FriedLiver'): PointerCommand | undefined {
  const idle = Math.max(1000, Math.round(idleMs));
  if (platform === 'mac') return helper ? { file: helper, args: [String(idle)] } : undefined;
  if (platform === 'linux') return helper && env.DISPLAY && !/^wayland$/i.test(env.XDG_SESSION_TYPE ?? '') ? { file: helper, args: [String(idle), name] } : undefined;
  if (platform !== 'win') return undefined;
  // The idle time is FriedLiver's own number, set before the fixed script as `$d` (as PS_LOADER's data is).
  // The overlay's windows are left out of screen pictures (content protection) unless the host was started with
  // FRIEDLIVER_POINTER_CAPTURABLE=1: CI's overlay checks and recordings, which must see the pointer.
  const capturable = env.FRIEDLIVER_POINTER_CAPTURABLE === '1' ? '$true' : '$false';
  const script = `$d = [pscustomobject]@{ idleMs = ${idle}; capturable = ${capturable}${/^[A-Za-z]{1,20}$/.test(name) && name !== 'FriedLiver' ? `; name = '${name}'` : ''} }\n${PS_POINTER}`;
  return {
    file: winPowerShell(env),
    args: ['-NoProfile', '-NonInteractive', '-NoLogo', '-STA', '-EncodedCommand', Buffer.from(PS_POINTER_LOADER, 'utf16le').toString('base64')],
    first: `${Buffer.from(script, 'utf8').toString('base64')}\n`,
  };
}

export type PointerSpawn = (file: string, args: string[]) => ChildProcess;

export interface PointerOverlayDeps {
  platform: Platform | null;
  /** macOS and Linux: bin/friedliver-pointer. */
  helper?: string;
  /** The app that acts: FriedLiver, or Maya. */
  name?: string;
  /** friedliver.system.showPointer, pointerSpeed, pointerColor, whileIWork (pointerSettings). */
  settings: () => PointerSettings;
  env?: NodeJS.ProcessEnv;
  spawn?: PointerSpawn;
  timing?: Partial<typeof POINTER_TIMING>;
  log?: (line: string) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type OverlayReply = Record<string, unknown>;

/** The overlay process, started when first needed; every failure stays here. */
export class PointerOverlay {
  private child?: ChildProcess;
  private ready?: Promise<boolean>;
  private next = 1;
  /** After a start that failed: not tried again before this time. */
  private brokenUntil = 0;
  private readonly timing: typeof POINTER_TIMING;
  private readonly listeners = new Set<(reply: OverlayReply) => void>();
  private readonly stopListeners = new Set<() => void>();
  private readonly keepListeners = new Set<() => void>();

  constructor(private readonly deps: PointerOverlayDeps) {
    this.timing = { ...POINTER_TIMING, ...deps.timing };
  }

  /** The settings now, or undefined when the pointer is off or there is no overlay here. */
  private settings(): PointerSettings | undefined {
    try {
      const s = this.deps.settings();
      return s.show && pointerCommand(this.deps.platform, this.deps.helper, this.deps.env, this.timing.idleMs, this.deps.name) ? s : undefined;
    } catch {
      return undefined;
    }
  }

  /** Whether the person wants what FriedLiver draws on the screen, whoever draws it (Linux's card is the helper's). */
  wanted(): boolean {
    try {
      return this.deps.settings().show;
    } catch {
      return true;
    }
  }

  enabled(): boolean {
    return !!this.settings();
  }

  /** The overlay's process id while it runs (the real checks make sure it is never what is under the pointer). */
  get pid(): number | undefined {
    return this.child?.pid;
  }

  /** Called when the person clicks the overlay's Stop pill. Returns how to stop listening. */
  onStop(listener: () => void): () => void {
    this.stopListeners.add(listener);
    return () => this.stopListeners.delete(listener);
  }

  /** Called when the person clicks "Keep paused" on the resume pill (after a take-over). Returns how to stop listening. */
  onKeep(listener: () => void): () => void {
    this.keepListeners.add(listener);
    return () => this.keepListeners.delete(listener);
  }

  /**
   * After the person took over in "pause" mode and app control resumes by itself (SystemControl): a clickable pill
   * above the Stop pill, "Paused · resumes when you stop" while their input goes on, then "Resuming…", each with
   * "Keep paused"; gone when it resumed, was kept paused or was stopped. Never takes the focus.
   */
  resumeState(state: 'waiting' | 'resuming' | 'off', quietMs: number): void {
    const seconds = Math.max(0, Math.round(quietMs / 100) / 10);
    if (state === 'off') {
      if (this.child) this.send({ op: 'resume', state, seconds });
      return;
    }
    if (!this.enabled()) return;
    void this.start();
    this.send({ op: 'resume', state, seconds });
  }

  /** Starts the overlay ahead of an action (while the user is asked), so the first one shows in time. */
  warm(): void {
    if (this.enabled()) void this.start();
  }

  private start(): Promise<boolean> {
    if (this.child && this.ready) return this.ready;
    if (Date.now() < this.brokenUntil) return Promise.resolve(false);
    const cmd = pointerCommand(this.deps.platform, this.deps.helper, this.deps.env, this.timing.idleMs, this.deps.name);
    if (!cmd) return Promise.resolve(false);
    const started = Date.now();
    let child: ChildProcess;
    try {
      child = (this.deps.spawn ?? ((file, args) => spawn(file, args, { shell: false, windowsHide: true, stdio: 'pipe' })))(cmd.file, cmd.args);
    } catch (err) {
      this.failed(`could not start: ${err instanceof Error ? err.message : String(err)}`, started);
      return Promise.resolve(false);
    }
    this.child = child;
    this.ready = new Promise<boolean>((resolve) => {
      let buffer = '';
      child.stdout?.on('data', (chunk: string | Buffer) => {
        buffer += String(chunk);
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith('{')) continue;
          let reply: OverlayReply;
          try {
            reply = JSON.parse(line) as OverlayReply;
          } catch {
            continue;
          }
          if (reply.ready === true) resolve(true);
          if (reply.event === 'stop') for (const l of this.stopListeners) l();
          if (reply.event === 'keep') for (const l of this.keepListeners) l();
          for (const l of [...this.listeners]) l(reply);
        }
      });
      child.stderr?.on('data', () => {});
      const gone = (why: string) => {
        if (this.child !== child) return;
        this.child = undefined;
        this.ready = undefined;
        resolve(false);
        // Gone soon after starting: something is wrong with it here; quietly quitting when idle is not.
        if (Date.now() - started < 10_000) this.failed(why, started);
      };
      child.on('error', (err) => gone(`failed: ${err.message}`));
      child.on('exit', (code) => gone(`exited (${code})`));
    });
    child.stdin?.on('error', () => {});
    for (const s of [child.stdin, child.stdout, child.stderr] as ({ unref?: () => void } | null)[]) s?.unref?.();
    child.unref?.();
    if (cmd.first) this.write(cmd.first);
    return this.ready;
  }

  private failed(why: string, started: number): void {
    this.brokenUntil = Date.now() + 5 * 60_000;
    this.deps.log?.(`FriedLiver pointer ${why} after ${Date.now() - started} ms; actions go on without it for now.`);
  }

  private write(text: string): void {
    try {
      this.child?.stdin?.write(text);
    } catch {
      // The process went away: the next action starts it again.
    }
  }

  send(msg: OverlayMessage): void {
    this.write(overlayLine(msg));
  }

  /** Waits for a reply from the overlay, or undefined after `ms`. */
  reply(match: (r: OverlayReply) => boolean, ms: number): Promise<OverlayReply | undefined> {
    return new Promise((resolve) => {
      const l = (r: OverlayReply) => {
        if (!match(r)) return;
        this.listeners.delete(l);
        clearTimeout(t);
        resolve(r);
      };
      const t = setTimeout(() => {
        this.listeners.delete(l);
        resolve(undefined);
      }, ms);
      this.listeners.add(l);
    });
  }

  /**
   * Shows `show`, waits the lead time (friedliver.system.pointerSpeed), runs the action, then lets the overlay fade.
   * The action runs whatever happens here; only what the person sees, and that short wait, depend on the overlay.
   * `follows`: the next of several steps approved together: the person is already watching, so the pointer goes at its
   * quickest (nine Calculator keys waited 3 s for it, 2026-12-29).
   */
  async around<T>(show: PointerShow | undefined, act: () => Promise<T>, follows = false): Promise<T> {
    let id = 0;
    const s = show && this.settings();
    if (show && s) {
      try {
        const ready = this.start();
        id = this.next++;
        const speed = POINTER_SPEEDS[follows && s.speed === 'normal' ? 'fast' : s.speed];
        this.send({ op: 'show', id, ...show, ...speed, color: s.color, ink: s.ink, mode: s.mode });
        const up = await Promise.race([ready, sleep(this.timing.readyMs).then(() => false)]);
        if (up) await sleep(speed.leadMs);
      } catch (err) {
        this.deps.log?.(`FriedLiver pointer: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    try {
      return await act();
    } finally {
      if (id) this.send({ op: 'done', id, holdMs: this.timing.holdMs });
    }
  }

  /**
   * "Working…" in the overlay's pill while a step runs long (no lead wait, nothing pointed at): returns how to take it
   * away. Nothing when the pointer is off.
   */
  working(show: PointerShow): () => void {
    const s = this.settings();
    if (!s) return () => {};
    try {
      this.start();
      const id = this.next++;
      this.send({ op: 'show', id, ...show, ...POINTER_SPEEDS[s.speed], color: s.color, ink: s.ink, mode: s.mode });
      return () => this.send({ op: 'done', id, holdMs: 0 });
    } catch (err) {
      this.deps.log?.(`FriedLiver pointer: ${err instanceof Error ? err.message : String(err)}`);
      return () => {};
    }
  }

  /** Draws a note (system_ui_annotate) and says what became of it. `card`: the style just chosen, when the settings may not have it yet. */
  async note(n: PointerNote, card?: CardStyle): Promise<{ drawn: boolean; why?: 'off' | 'hidden' | 'nowindow' | 'nowhere' | 'noanswer' }> {
    const s = this.settings();
    if (!s) return { drawn: false, why: 'off' };
    const ready = this.start();
    const id = this.next++;
    this.lastNote = id;
    const answer = this.reply((r) => r.noted === id, this.timing.readyMs + this.timing.noteMs);
    this.send(noteMessage(id, n, { ...s, card: card ?? s.card }));
    if (!(await Promise.race([ready, sleep(this.timing.readyMs).then(() => false)]))) return { drawn: false, why: 'noanswer' };
    const r = await answer;
    if (!r) return { drawn: false, why: 'noanswer' };
    if (r.hidden) return { drawn: false, why: 'hidden' };
    if (r.error === 'nowindow' || r.error === 'nowhere') return { drawn: false, why: r.error };
    return { drawn: !r.error };
  }

  /** The id of the last note sent to the overlay: its × and "cleared" event name it. */
  get lastNoteId(): number | undefined {
    return this.lastNote;
  }
  private lastNote?: number;

  /**
   * Shows a reply card (system_ui_say) by the corner pill, clear of where the pointer last acted; it goes after a click
   * on it or `seconds`. Says where it went (screen coordinates), or why nothing was shown.
   */
  async say(runs: SayRun[], seconds: number, style?: CardStyle): Promise<{ shown: boolean; card?: Rect; why?: 'off' | 'noanswer' }> {
    const s = this.settings();
    if (!s) return { shown: false, why: 'off' };
    const ready = this.start();
    const id = this.next++;
    const answer = this.reply((r) => r.said === id, this.timing.readyMs + this.timing.noteMs);
    const { back, fore, size } = resolveCardStyle(style ?? s.card, CARD_BACK, '#ffffff');
    this.send({ op: 'say', id, runs, seconds: Math.max(1, Math.min(600, Math.round(seconds))), color: s.color, ink: s.ink, mode: s.mode, ...(back ? { back } : {}), ...(fore ? { fore } : {}), ...(size ? { size } : {}) });
    if (!(await Promise.race([ready, sleep(this.timing.readyMs).then(() => false)]))) return { shown: false, why: 'noanswer' };
    const r = await answer;
    if (!r || r.error) return { shown: false, why: 'noanswer' };
    const card = asRect(r.card);
    return { shown: true, ...(card ? { card } : {}) };
  }

  /** Takes every note away (system_ui_annotate "clear"). */
  clear(): void {
    if (this.child) this.send({ op: 'clear' });
  }

  /** App control stopped (SystemControl.stop): the pointer, the notes and the Stop pill go away at once. */
  halt(): void {
    if (this.child) this.send({ op: 'halt' });
  }

  /** Closes its stdin: the overlay quits. */
  dispose(): void {
    const child = this.child;
    this.child = undefined;
    this.ready = undefined;
    try {
      child?.stdin?.end();
    } catch {
      // Already gone.
    }
  }
}

/** An action wrapped so the pointer shows it; unchanged without an overlay or anything to show. */
export function pointed<T>(overlay: PointerOverlay | undefined, show: PointerShow | undefined, act: (signal: AbortSignal) => Promise<T>, follows?: () => boolean): (signal: AbortSignal) => Promise<T> {
  if (!overlay || !show) return act;
  overlay.warm();
  return (signal) => overlay.around(show, () => act(signal), follows?.());
}
