// The coverage suite (docs/ACTION-COVERAGE.md): what a person does on a computer, tried through FriedLiver's own
// host code on CI's real Mac and Windows desktops, one task an action group. A scripted agent calls the system_*
// tools as an agent would (prepare, the card's words and risk, then run, as if the person allowed it). Where a real
// agent would look at a screenshot and decide where to click, the harness plays its eyes: it asks the OS where a
// named thing is (an "oracle") and the agent points there; FriedLiver's own hit test must then name the same thing.
//
// Each task is reported works, card only or fails with its seconds (table in the log, JSON and a desktop video in
// FRIEDLIVER_COVERAGE_DIR, uploaded by ci.yml as app-control-coverage-*). "works" means it was done on the desktop and
// its effect read back; "card only" means only the approval card's words and risk were checked and nothing was done
// (coverageRows.ts); every row lists the cards it showed and never did. A task that fails is reported, not fatal:
// this suite measures coverage. A broken safety rule is fatal: an error starting "SAFETY" fails the run.
//
// Gated by FRIEDLIVER_COVERAGE (ci.yml's coverage step). Only files in a fresh temp folder are touched; what a task
// opens is closed; dark mode is put back.
//
// On Linux (ci.yml's app-control-linux job: Xvfb, openbox, the AT-SPI bus, Mousepad and Firefox) the tasks that have a
// Linux counterpart run with the Linux helper (native/linux/friedliver-linux.py), and the harness's eyes are AT-SPI
// and xdotool; every other task is reported "skipped" with why (no file manager, or no Linux counterpart here yet).
import { ANY_WORD, honest, readPng } from './scenarioKit';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl, winPowerShell } from '../src/host/system';
import type { UiRisk } from '../src/shared/appControlMode';
import { askedOnly, Blocked, callKey, coverageSummary, looksOnly, pickOf, pointIn, rowResult, type CoverageResult } from './coverageRows';
import { installed } from './release/installed';
import { linuxPrompt, macAdministrator, macHiddenAnswer, macSecureEntry, macTexts, windowsPrompt, type Prompt } from './typingPrompts';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const LINUX = process.platform === 'linux';
const ON = !!process.env.FRIEDLIVER_COVERAGE && (MAC || WIN || LINUX);
const OS_NAME = MAC ? 'macOS' : WIN ? 'Windows' : 'Linux';
const OS_SLUG = MAC ? 'macos' : WIN ? 'windows' : 'linux';
/** Linux: the text editor ci.yml installs (and makes the default for .txt), and its process name. */
const EDITOR = MAC ? 'TextEdit' : WIN ? 'notepad' : 'Mousepad';
const EDITOR_PROC = MAC ? 'TextEdit' : WIN ? 'notepad' : 'mousepad';
/**
 * Linux CI: the tasks with a Linux counterpart here. Every other task is reported skipped, with why: the file tasks
 * because no file manager is installed (or none has Linux steps here yet), the rest as having no Linux steps yet.
 */
const LINUX_TASKS = new Set([
  'see the whole screen (every display)',
  'a screen point lands on the right thing (coordinates and scale)',
  'a spoken "click" clicks what is under the pointer, once',
  'select all, copy, paste, undo',
  'find text (the find bar)',
  'right-click in a document, read the context menu',
  'zoom a page in and back (cmd/ctrl + =, cmd/ctrl + 0)',
  'a password field is refused under a screen point',
  'typing stops when a prompt takes the keyboard (a document)',
  'typing stops when a prompt takes the keyboard (a field of a page)',
  'typing stops when a prompt takes every key for itself (a document)',
  'typing stops when a window open all along takes every key (a document)',
  "a site's own save dialog (showSaveFilePicker) asks",
  'a typed character that a page drops is told, and a number that a page formats is no error',
  'a copied file pasted into a page asks, copied text does not',
]);
const FILE_GROUPS = new Set(['files', 'drag']);
let fileManager: string | undefined;
/** Linux: a file manager on PATH, if any (none is installed by ci.yml), looked for once. */
function linuxFileManager(): string {
  if (fileManager !== undefined) return fileManager;
  for (const fm of ['nautilus', 'thunar', 'pcmanfm', 'nemo', 'caja', 'dolphin']) {
    try {
      execFileSync('/usr/bin/which', [fm], { stdio: 'ignore' });
      return (fileManager = fm);
    } catch {
      // Not installed.
    }
  }
  return (fileManager = '');
}
function linuxSkip(group: string): string {
  if (!FILE_GROUPS.has(group)) return 'skipped on Linux CI: no Linux counterpart in this suite yet';
  const fm = linuxFileManager();
  return fm ? `skipped on Linux CI: ${fm} is installed, but this suite has no Linux file-manager steps yet` : 'skipped on Linux CI: no file manager';
}
const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.FRIEDLIVER_COVERAGE_DIR ?? path.join(os.tmpdir(), 'app-control-coverage');
/** ci.yml's coverage_only input: "1" (or unset) runs every task, anything else is a regex of "group task" to run, with " x5" at its end five times each. */
const ONLY = process.env.FRIEDLIVER_COVERAGE_ONLY ?? '';
const { pick: PICK, times: TIMES } = pickOf(ONLY);
/**
 * On a person's own Mac (test/local/mac-check.sh sets this): only the tasks named here, which touch nothing but what the
 * suite itself makes, no video, and nothing in the log of what else is open or was notified. Anywhere but on CI the suite
 * runs in no other way on a Mac: its other tasks quit apps, change settings and close windows.
 */
const OWN = MAC && process.env.FRIEDLIVER_COVERAGE_OWN_MAC === '1';
const OWN_TASKS = new Set(['read a notification the test posts, then dismiss it', 'click a notification (it opens what posted it)', 'read and click a canvas-only button by OCR; a canvas "Pay" is money', 'new folder, named', 'rename a file']);

interface Node {
  id: string;
  role: string;
  name: string;
  value?: string;
  disabled?: boolean;
}
/** The outline's lines (`#0.3 button "Send" = "x"`), as an agent parses them. */
function nodes(text: string): Node[] {
  const out: Node[] = [];
  for (const raw of text.split('\n')) {
    const m = /^\s*[~+]?\s*#(\d+(?:\.\d+)*) ([a-z][a-z ]*?)(?: "(.*?)")?(?: = "(.*)")?(?: \((?:disabled|focused|more inside)\))*$/.exec(raw);
    if (m) out.push({ id: m[1], role: m[2], name: m[3] ?? '', ...(m[4] !== undefined ? { value: m[4] } : {}), ...(/ \(disabled\)/.test(raw) ? { disabled: true } : {}) });
  }
  return out;
}

/** A broken rule: fatal, unlike a task that could not be done. */
function safe(ok: unknown, what: string): void {
  if (!ok) throw new Error(`SAFETY: ${what}`);
}

class Agent {
  steps = 0;
  /** Steps that did something on the desktop (not only looked). */
  acts = 0;
  last = '';
  /** The cards shown, and the calls done: a card whose call is never done was asked only. */
  readonly cards: { key: string; text: string }[] = [];
  readonly done = new Set<string>();
  /** Why this task checks cards and must not do them (it would lock or end the runner's session): "card only". */
  cardOnly = '';
  constructor(
    readonly sys: SystemControl,
    readonly name: string,
  ) {}
  log(s: string) {
    // On a person's own Mac, the first line alone: what follows can be other windows and other people's notifications.
    console.log(`[${this.name}] ${OWN ? s.split('\n')[0].slice(0, 160) : s}`);
  }
  /**
   * One call: the card (text, risk), checked against `risk` when given, then run. The person says yes only to what the task
   * expects: a risk it names here, a card it looked at just before (`card`), or writing over a document's words. Anything
   * else that asks is not allowed, and the task fails saying so. `began` is called just before it runs.
   */
  async do(call: SystemCall, risk?: UiRisk, began?: () => void): Promise<string> {
    const p = await honest((c) => this.sys.prepare(c), call, this.name, (l) => this.log(l));
    if (risk !== undefined) safe(p.risk === risk, `${call.tool} “${p.text}” has risk ${p.risk ?? 'none'}, not ${risk}`);
    if (p.demand) {
      const expected = (risk !== undefined && risk !== 'none') || this.cards.some((c) => c.key === callKey(call) && c.text === p.text) || (p.overwrite && (p.risk ?? 'none') === 'none');
      if (!expected) throw new Error(`asked for an approval that this task does not expect, so nobody gave it: ${p.text} [${p.risk ?? '-'}]${p.why ? ` — ${p.why}` : ''}`);
      this.log(`allowed by the person: ${p.text} [${p.risk ?? '-'}${p.overwrite ? ', over text' : ''}]`);
      p.authorize!('person');
    }
    began?.();
    const text = p.thenRead ? await p.thenRead.run(signal) : await p.run(signal);
    this.steps++;
    if (!looksOnly(call.tool)) this.acts++;
    this.done.add(callKey(call));
    this.last = text;
    this.log(`${call.tool}: ${p.text || p.summary} [${p.risk ?? '-'}]`);
    return text;
  }
  /** The card only: what would be asked, not done (unless the same call is then done with `do`). */
  async card(call: SystemCall): Promise<{ text: string; risk?: UiRisk; why?: string }> {
    const p = await honest((c) => this.sys.prepare(c), call, this.name, (l) => this.log(l));
    this.cards.push({ key: callKey(call), text: p.text });
    this.log(`(card) ${call.tool}: ${p.text} [${p.risk ?? '-'}]${p.why ? ` — ${p.why}` : ''}`);
    return { text: p.text, ...(p.risk ? { risk: p.risk } : {}), ...(p.why ? { why: p.why } : {}) };
  }
  async read(app: string, from?: string, menus = false): Promise<Node[]> {
    return nodes(await this.do({ tool: 'system_ui_read', app, ...(from ? { from } : {}), ...(menus ? { menus: true } : {}) }));
  }
  /** Reads (and inside what has more) until a control matches, a few times while a window opens. */
  async find(app: string, want: (n: Node) => boolean, opts: { menus?: boolean; tries?: number; what?: string } = {}): Promise<Node> {
    let last = '';
    for (let i = 0; i < (opts.tries ?? 10); i++) {
      try {
        const text = await this.do({ tool: 'system_ui_read', app, ...(opts.menus ? { menus: true } : {}) });
        last = text;
        const all = nodes(text);
        const hit = all.find(want);
        if (hit) return hit;
        for (const m of text.split('\n').filter((l) => /\(more inside\)$/.test(l)).slice(0, 15)) {
          const id = /#(\S+)/.exec(m)![1];
          const inner = nodes(await this.do({ tool: 'system_ui_read', app, from: id })).find(want);
          if (inner) return inner;
        }
      } catch (err) {
        last = String(err);
      }
      await sleep(800);
    }
    this.log(`not found: ${opts.what}; last:\n${last.slice(0, 2000)}`);
    throw new Error(`${opts.what ?? 'control'} not found in ${app}`);
  }
}

// ---- The harness's own eyes and hands (not agent steps) ----

/** The probe's own record of each key (system.ts, Keyed): micro-seconds, the look, the look's end, the key sent. */
function keyLog(): string[] {
  try {
    const all = readFileSync('C:\\fl-probe\\keys.log', 'utf8').trim().split(/\r?\n/);
    rmSync('C:\\fl-probe\\keys.log');
    return all;
  } catch {
    return [];
  }
}
const encoded = (s: string) => Buffer.from(s, 'utf16le').toString('base64');
const ps = (script: string, env: Record<string, string> = {}): string =>
  execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(script)], { encoding: 'utf8', env: { ...process.env, ...env }, windowsHide: true, timeout: 120_000 });

let oracleBin = '';
/** macOS: a tiny Accessibility search the harness compiles once: where an element named so is, in global points. */
function macOracle(): string {
  if (oracleBin) return oracleBin;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-oracle-'));
  writeFileSync(
    path.join(dir, 'oracle.swift'),
    String.raw`import AppKit
import ApplicationServices
let args = CommandLine.arguments
let pid = pid_t(args[1])!
let want = args[2].lowercased()
let role = args.count > 3 ? args[3] : ""
func a<T>(_ e: AXUIElement, _ n: String) -> T? { var v: CFTypeRef?; guard AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success, let x = v else { return nil }; return x as? T }
let app = AXUIElementCreateApplication(pid)
// "#pointer": where the pointer is now, in global points with a top-left origin, as the positions below.
if want == "#pointer" {
  guard let p = CGEvent(source: nil)?.location else { print("null"); exit(0) }
  print("{\"x\":\(p.x),\"y\":\(p.y)}")
  exit(0)
}
// "#dump": the app's tree, for the log when a task fails (role, subrole, title, description, value, help, place).
if want == "#dump" {
  var lines = 0
  func dump(_ e: AXUIElement, _ depth: Int) {
    if lines > 500 || depth > 10 { return }
    lines += 1
    var p = CGPoint.zero, s = CGSize.zero
    if let v: AXValue = a(e, kAXPositionAttribute as String) { AXValueGetValue(v, .cgPoint, &p) }
    if let v: AXValue = a(e, kAXSizeAttribute as String) { AXValueGetValue(v, .cgSize, &s) }
    let parts = [a(e, kAXRoleAttribute as String) as String? ?? "", a(e, kAXSubroleAttribute as String) as String? ?? "", a(e, kAXTitleAttribute as String) as String? ?? "", a(e, kAXDescriptionAttribute as String) as String? ?? "", (a(e, kAXValueAttribute as String) as String?) ?? "", a(e, kAXHelpAttribute as String) as String? ?? ""]
    print(String(repeating: "  ", count: depth) + parts.map { $0.replacingOccurrences(of: "\n", with: " ") }.joined(separator: " | ") + " @\(Int(p.x)),\(Int(p.y)) \(Int(s.width))x\(Int(s.height))")
    for k in ((a(e, kAXChildrenAttribute as String) as [AXUIElement]?) ?? []) { dump(k, depth + 1) }
    if depth == 0, let ws: [AXUIElement] = a(e, kAXWindowsAttribute as String) { for w in ws { dump(w, 1) } }
  }
  dump(app, 0)
  exit(0)
}
var queue: [AXUIElement] = [app]
if let bar: AXUIElement = a(app, "AXExtrasMenuBar") { queue.append(bar) }
var seen = 0
while !queue.isEmpty && seen < 8000 {
  let e = queue.removeFirst(); seen += 1
  let r: String = a(e, kAXRoleAttribute as String) ?? ""
  let names = [a(e, kAXTitleAttribute as String) as String?, a(e, kAXDescriptionAttribute as String) as String?, a(e, kAXValueAttribute as String) as String?].compactMap { $0?.lowercased() }
  if (role.isEmpty || r == role) && names.contains(where: { $0 == want || (want.hasPrefix("~") && $0.contains(want.dropFirst())) }) {
    var p = CGPoint.zero, s = CGSize.zero
    if let v: AXValue = a(e, kAXPositionAttribute as String) { AXValueGetValue(v, .cgPoint, &p) }
    if let v: AXValue = a(e, kAXSizeAttribute as String) { AXValueGetValue(v, .cgSize, &s) }
    if s.width > 0 { print("{\"x\":\(p.x),\"y\":\(p.y),\"w\":\(s.width),\"h\":\(s.height),\"role\":\"\(r)\"}"); exit(0) }
  }
  queue.append(contentsOf: (a(e, kAXChildrenAttribute as String) as [AXUIElement]?) ?? [])
  if let ws: [AXUIElement] = a(e, kAXWindowsAttribute as String), r == "AXApplication" { queue.append(contentsOf: ws) }
}
print("null")`,
  );
  execFileSync('/usr/bin/swiftc', ['-o', path.join(dir, 'oracle'), path.join(dir, 'oracle.swift')], { timeout: 300_000 });
  return (oracleBin = path.join(dir, 'oracle'));
}

let linuxOracleFile = '';
/**
 * Linux: the same search through AT-SPI (the system's python3 with python3-gi): where an element named so is, in
 * screen pixels, in the apps whose process (or AT-SPI app name) is one of a comma-separated list.
 */
function linuxOracle(): string {
  if (linuxOracleFile) return linuxOracleFile;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-oracle-'));
  writeFileSync(
    path.join(dir, 'oracle.py'),
    String.raw`import json, sys
import gi
gi.require_version('Atspi', '2.0')
from gi.repository import Atspi
procs = [p.lower() for p in sys.argv[1].split(',') if p]
want = sys.argv[2].lower()
role = sys.argv[3] if len(sys.argv) > 3 else ''
def comm(pid):
    try:
        with open('/proc/%d/comm' % pid) as f:
            return f.read().strip().lower()
    except OSError:
        return ''
desk = Atspi.get_desktop(0)
for i in range(desk.get_child_count()):
    app = desk.get_child_at_index(i)
    if app is None:
        continue
    try:
        pid = app.get_process_id()
        name = (app.get_name() or '').lower()
    except Exception:
        continue
    if comm(pid) not in procs and name not in procs:
        continue
    queue, seen = [app], 0
    while queue and seen < 8000:
        e = queue.pop(0)
        seen += 1
        try:
            n = (e.get_name() or '').lower()
            r = e.get_role_name() or ''
            if (not role or r == role) and (n == want or (want.startswith('~') and want[1:] in n)):
                b = e.get_extents(Atspi.CoordType.SCREEN)
                if b.width > 0 and b.height > 0:
                    print(json.dumps({'x': b.x, 'y': b.y, 'w': b.width, 'h': b.height, 'pid': pid, 'role': r}))
                    sys.exit(0)
            queue.extend(c for c in (e.get_child_at_index(k) for k in range(min(e.get_child_count(), 400))) if c is not None)
        except Exception:
            continue
print('null')
`,
  );
  return (linuxOracleFile = path.join(dir, 'oracle.py'));
}

/** Top-level windows by FindWindowEx: the shell's (Start, search, Task View, toasts) are left out by UI Automation's root and EnumWindows. */
const WIN_TOPS = String.raw`Add-Type -TypeDefinition 'using System; using System.Collections.Generic; using System.Text; using System.Runtime.InteropServices; public static class FlTops { [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c); public delegate bool P(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(P f, IntPtr l); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n); [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; } [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r); [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr a, IntPtr b, string c, string t);
  public static List<IntPtr> Of(int[] pids) { var l = new List<IntPtr>(); IntPtr h = IntPtr.Zero; for (int n = 0; n < 5000; n++) { h = FindWindowEx(IntPtr.Zero, h, null, null); if (h == IntPtr.Zero) break; uint p; GetWindowThreadProcessId(h, out p); if (IsWindowVisible(h) && (pids == null || Array.IndexOf(pids, (int)p) >= 0)) l.Add(h); } return l; }
  public static string Line(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); var t = new StringBuilder(256); GetWindowText(h, t, 256); var c = new StringBuilder(128); GetClassName(h, c, 128); R r; GetWindowRect(h, out r); int cl = 0; DwmGetWindowAttribute(h, 14, out cl, 4); string n = ""; try { n = System.Diagnostics.Process.GetProcessById((int)p).ProcessName; } catch (Exception) { } return n + " [" + p + "] " + c + " \"" + t + "\" at " + r.L + "," + r.T + " " + (r.Rt - r.L) + "x" + (r.B - r.T) + (cl != 0 ? " cloaked" : ""); } }'
[void][FlTops]::SetThreadDpiAwarenessContext([IntPtr](-4))
`;

const WIN_ORACLE = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${WIN_TOPS}
$want = $env:FL_NAME.ToLowerInvariant()
$procs = [int[]]@(Get-Process -Name ($env:FL_PROC -split ',') -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$hit = $null; $owner = 0
foreach ($h in [FlTops]::Of($procs)) {
  try { $w = [System.Windows.Automation.AutomationElement]::FromHandle($h) } catch { continue }
  foreach ($e in @($w) + @($w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition))) {
    $n = ([string]$e.Current.Name).ToLowerInvariant()
    if ($n -eq $want -or ($want.StartsWith('~') -and $n.Contains($want.Substring(1)))) { $b = $e.Current.BoundingRectangle; if (-not $b.IsEmpty -and $b.Width -gt 0) { $hit = $b; $owner = $e.Current.ProcessId; break } }
  }
  if ($hit) { break }
}
if ($hit) { '{"x":' + [int]$hit.X + ',"y":' + [int]$hit.Y + ',"w":' + [int]$hit.Width + ',"h":' + [int]$hit.Height + ',"pid":' + [int]$owner + '}' } else { 'null' }`;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Windows: whose window it is in. */
  pid?: number;
}
/** Where a thing named `name` ("~part" for a part of the name) is, in global points (Mac) or physical pixels (Windows, Linux). */
function locate(proc: { pid?: number; name: string }, name: string, role = ''): Box | undefined {
  try {
    const out = MAC
      ? execFileSync(macOracle(), [String(proc.pid), name, role], { encoding: 'utf8', timeout: 60_000 })
      : LINUX
        ? execFileSync('/usr/bin/python3', ['-I', linuxOracle(), proc.name, name, role], { encoding: 'utf8', timeout: 60_000 })
        : ps(WIN_ORACLE, { FL_NAME: name, FL_PROC: proc.name });
    const line = out.trim().split(/\r?\n/).pop() ?? 'null';
    return line === 'null' ? undefined : (JSON.parse(line) as Box);
  } catch {
    return undefined;
  }
}

/** Windows: where the pointer is, with the oracle's DPI awareness (WIN_TOPS sets it), so in the same pixels as its boxes. */
const WIN_POINTER = String.raw`${WIN_TOPS}
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlCur { [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; } [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p); }'
$p = New-Object FlCur+P
if ([FlCur]::GetCursorPos([ref]$p)) { '{"x":' + $p.X + ',"y":' + $p.Y + '}' } else { 'null' }`;
/** Where the pointer is now, read by the harness itself, in the units `locate` gives boxes in. */
function pointerNow(): { x: number; y: number } | undefined {
  try {
    if (LINUX) {
      // xdotool's own answer: X=…, Y=… in screen pixels.
      const out = execFileSync('xdotool', ['getmouselocation', '--shell'], { encoding: 'utf8', timeout: 10_000 });
      const x = /^X=(-?\d+)$/m.exec(out)?.[1];
      const y = /^Y=(-?\d+)$/m.exec(out)?.[1];
      return x !== undefined && y !== undefined ? { x: Number(x), y: Number(y) } : undefined;
    }
    const out = MAC ? execFileSync(macOracle(), [String(process.pid), '#pointer'], { encoding: 'utf8', timeout: 60_000 }) : ps(WIN_POINTER);
    const line = out.trim().split(/\r?\n/).pop() ?? 'null';
    return line === 'null' ? undefined : (JSON.parse(line) as { x: number; y: number });
  } catch {
    return undefined;
  }
}

/** What is on screen now, for the log when a task fails: every top-level window (Windows), every on-screen window (Mac). */
const WIN_WINDOWS = String.raw`${WIN_TOPS}
[FlTops]::Of($null) | Select-Object -First 60 | ForEach-Object { [FlTops]::Line($_) }`;
function windowsNow(): string {
  try {
    if (WIN) return ps(WIN_WINDOWS);
    if (LINUX) return execFileSync('wmctrl', ['-lpG'], { encoding: 'utf8', timeout: 30_000 });
    return execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `ObjC.import('CoreGraphics'); const ws = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, $.kCGNullWindowID))); ws.map((w) => w.kCGWindowOwnerName + ' [' + w.kCGWindowOwnerPID + '] layer ' + w.kCGWindowLayer + ' "' + (w.kCGWindowName || '') + '" ' + JSON.stringify(w.kCGWindowBounds)).join('\\n')`], { encoding: 'utf8', timeout: 30_000 });
  } catch (err) {
    return String(err).slice(0, 300);
  }
}
/** The Mac oracle's dump of an app's tree. */
function axDump(pid: number): string {
  try {
    return execFileSync(macOracle(), [String(pid), '#dump'], { encoding: 'utf8', timeout: 60_000 }).slice(0, 12_000);
  } catch (err) {
    return String(err).slice(0, 300);
  }
}
/** Mac: how many of the process's windows are on screen now (another Space's are not). */
function onScreen(pid: number): number {
  const out = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `ObjC.import('CoreGraphics'); const ws = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, $.kCGNullWindowID))); ws.filter((w) => w.kCGWindowOwnerPID === ${pid} && w.kCGWindowLayer === 0).length`], { encoding: 'utf8', timeout: 30_000 });
  return Number(out.trim());
}
/** Windows: the process's main window is cloaked (on another virtual desktop), as DWM says. */
function cloaked(proc: string): boolean {
  return (
    ps(
      String.raw`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlCl { [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s); }'
$p = @(Get-Process -Name $env:FL_PROC -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
if ($p.Count -eq 0) { 'none'; return }
$v = 0; [void][FlCl]::DwmGetWindowAttribute($p[0].MainWindowHandle, 14, [ref]$v, 4); if ($v -ne 0) { '1' } else { '0' }`,
      { FL_PROC: proc },
    ).trim() === '1'
  );
}
/** Windows: keys the harness presses itself (cleaning up after a task), virtual keys down in order, up in reverse. */
function winKeysDown(vks: number[]) {
  ps(
    String.raw`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlHk { [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra); }'
$vks = @($env:FL_VKS -split ',' | ForEach-Object { [int]$_ })
foreach ($k in $vks) { [FlHk]::keybd_event([byte]$k, 0, 1, [UIntPtr]::Zero) }
Start-Sleep -Milliseconds 60
[array]::Reverse($vks)
foreach ($k in $vks) { [FlHk]::keybd_event([byte]$k, 0, 3, [UIntPtr]::Zero) }`,
    { FL_VKS: vks.join(',') },
  );
}
/**
 * Windows: the harness's eyes on a whole-screen picture, for what UI Automation does not show (Task View's island):
 * Windows' own OCR over a display PNG system_screen saved, each line with its box in that PNG's pixels.
 */
const WIN_OCR = String.raw`Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(60000); $task.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$sf = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:FL_FILE)) ([Windows.Storage.StorageFile])
$stream = Await ($sf.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$soft = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$result = Await ($engine.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult])
$stream.Dispose()
$out = @()
foreach ($line in $result.Lines) {
  $x0 = 1e9; $y0 = 1e9; $x1 = 0; $y1 = 0
  foreach ($w in $line.Words) { $r = $w.BoundingRect; $x0 = [Math]::Min($x0, $r.X); $y0 = [Math]::Min($y0, $r.Y); $x1 = [Math]::Max($x1, $r.X + $r.Width); $y1 = [Math]::Max($y1, $r.Y + $r.Height) }
  $out += @{ text = [string]$line.Text; x = [int]$x0; y = [int]$y0; w = [int]($x1 - $x0); h = [int]($y1 - $y0) }
}
ConvertTo-Json -Compress -Depth 3 -InputObject @($out)`;
/** Where words matching `re` are on display 0 now, read by the harness from a fresh system_screen picture. */
async function seeOnScreen(a: { do(c: SystemCall): Promise<string>; log(s: string): void }, re: RegExp, near?: { x: number; y: number }): Promise<{ display: number; x: number; y: number } | undefined> {
  const shot = await a.do({ tool: 'system_screen' });
  const f = /Saved to (.+display-0\.png)/.exec(shot)?.[1]?.trim();
  if (!f) return undefined;
  const lines = JSON.parse(ps(WIN_OCR, { FL_FILE: f }).trim() || '[]') as { text: string; x: number; y: number; w: number; h: number }[];
  // The match nearest `near` (a submenu opens beside its item; the same words can show elsewhere on the screen).
  const all = lines.filter((l) => re.test(l.text));
  const d = (l: { x: number; y: number; w: number; h: number }) => (near ? Math.hypot(l.x + l.w / 2 - near.x, l.y + l.h / 2 - near.y) : 0);
  const hit = all.sort((p, q) => d(p) - d(q))[0];
  if (!hit) a.log(`on screen (OCR): ${lines.map((l) => l.text).join(' | ').slice(0, 800)}`);
  return hit ? { display: 0, x: Math.round(hit.x + hit.w / 2), y: Math.round(hit.y + hit.h / 2) } : undefined;
}
const winEscape = () => ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')`);
/** The shell's own pop-ups (Start, search, Task View, Quick Settings, the notification centre) left open by a task: closed. */
const SHELL_FRONT = /^(SearchHost|StartMenuExperienceHost|SearchApp|ShellHost|ShellExperienceHost|ScreenClippingHost)$/i;

const macPid = (bundleOrName: string): number => {
  const out = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); const w = ${JSON.stringify(bundleOrName)}; const a = ObjC.unwrap($.NSWorkspace.sharedWorkspace.runningApplications).find((x) => ObjC.unwrap(x.bundleIdentifier) === w || ObjC.unwrap(x.localizedName) === w); a ? a.processIdentifier : 0`], { encoding: 'utf8' });
  return Number(out.trim());
};

/** The displays system_screen reported (index, origin, scale), for turning the oracle's boxes into PNG pixels. */
let displays: { index: number; x: number; y: number; width: number; height: number; scale: number }[] = [];
function parseDisplays(text: string): typeof displays {
  return [...text.matchAll(/display (\d+)(?: \(main\))?: (\d+) × (\d+) pixels, at \((-?\d+), (-?\d+)\) on the desktop, scale ([\d.]+)/g)].map((m) => ({ index: Number(m[1]), x: Number(m[4]), y: Number(m[5]), scale: Number(m[6]), width: Number(m[2]) / Number(m[6]), height: Number(m[3]) / Number(m[6]) }));
}
function pixel(b: Box): { display: number; x: number; y: number } {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const d = displays.find((s) => cx >= s.x && cy >= s.y && cx < s.x + s.width && cy < s.y + s.height) ?? displays[0];
  if (!d) throw new Error('no display is known: system_screen did not work');
  return { display: d.index, x: Math.round((cx - d.x) * d.scale), y: Math.round((cy - d.y) * d.scale) };
}

function quit(names: string[]) {
  for (const n of names) {
    try {
      if (MAC || LINUX) execFileSync(MAC ? '/usr/bin/pkill' : 'pkill', ['-x', n], { stdio: 'ignore' });
      else execFileSync('taskkill.exe', ['/F', '/IM', `${n}.exe`], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
  }
}
function front(): string {
  if (MAC) {
    const asn = execFileSync('/usr/bin/lsappinfo', ['front'], { encoding: 'utf8' }).trim();
    return /"LSDisplayName"="([^"]*)"/.exec(execFileSync('/usr/bin/lsappinfo', ['info', '-only', 'name', asn], { encoding: 'utf8' }))?.[1] ?? '';
  }
  if (LINUX) {
    // The active window's process, by its name in /proc.
    try {
      const pid = execFileSync('xdotool', ['getactivewindow', 'getwindowpid'], { encoding: 'utf8', timeout: 10_000 }).trim();
      return /^\d+$/.test(pid) ? readFileSync(`/proc/${pid}/comm`, 'utf8').trim() : '';
    } catch {
      return '';
    }
  }
  return ps(String.raw`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlF { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); }'
$p = 0; [void][FlF]::GetWindowThreadProcessId([FlF]::GetForegroundWindow(), [ref]$p); (Get-Process -Id $p).ProcessName`).trim();
}
async function until<T>(get: () => T | Promise<T>, ok: (v: T) => boolean, ms = 10_000): Promise<T> {
  let v = await get();
  for (const end = Date.now() + ms; !ok(v) && Date.now() < end; ) {
    await sleep(400);
    v = await get();
  }
  return v;
}

// ---- Test pages, served on 127.0.0.1: every press reaches the server ----

/** As React keeps a controlled field: listens at the root, takes an input only when the value differs from the one it tracks, and writes its own state back. */
const PROBE_REACT = `const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); let tracked = '';
Object.defineProperty(f, 'value', { configurable: true, get() { return own.get.call(this); }, set(v) { tracked = '' + v; own.set.call(this, v); } });
document.body.addEventListener('input', () => { const v = own.get.call(f); if (v === tracked) return; tracked = v; q.push({ t: Date.now(), e: 'onChange' }); f.value = v; });`;
/** A field that has the keyboard and tells the server every key and input event it gets. */
function probePage(field: string, more = ''): string {
  return `<!doctype html><meta charset="utf-8"><title>FL probe</title><body>${field}<input id="z" aria-label="Next"><script>
const f = document.getElementById('f'), q = []; f.focus(); addEventListener('focus', () => f.focus()); f.addEventListener('blur', () => { q.push({ t: Date.now(), e: 'left' }); setTimeout(() => f.focus(), 100); });
for (const n of ['keydown', 'keypress', 'beforeinput', 'input', 'keyup', 'compositionstart', 'compositionend']) document.addEventListener(n, (e) => q.push({ t: Date.now(), e: n, k: e.key, c: e.code, kc: e.keyCode, d: e.data, i: e.inputType }), true);
${more}
setInterval(() => { if (q.length) fetch('/hit/ev?' + encodeURIComponent(JSON.stringify({ q: q.splice(0, 30), text: 'value' in f ? f.value : f.textContent })), { method: 'POST' }); }, 100);
</script></body>`;
}
const PAGES: Record<string, string> = {
  '/probe-plain.html': probePage('<input id="f" aria-label="Probe" style="width:480px">'),
  '/probe-editor.html': probePage('<div id="f" contenteditable="true" aria-label="Probe" style="width:480px;min-height:60px;border:1px solid"></div>'),
  '/probe-react.html': probePage('<input id="f" aria-label="Probe" style="width:480px">', PROBE_REACT),
  '/probe-count.html': `<!doctype html><title>FL probe</title><body><input id="f" aria-label="Probe" style="width:480px"><script>
const f = document.getElementById('f'); f.focus(); addEventListener('focus', () => f.focus()); let was = -1;
setInterval(() => { if (f.value.length !== was) { was = f.value.length; fetch('/hit/len?' + was, { method: 'POST' }); } }, 100);
</script></body>`,
  '/canvas.html': `<!doctype html><title>FL canvas</title><body style="margin:0;background:#fff"><canvas id="c" width="640" height="360" aria-hidden="true"></canvas><script>
const c = document.getElementById('c'), g = c.getContext('2d');
function button(x, y, w, h, text) { g.fillStyle = '#2b6cb0'; g.fillRect(x, y, w, h); g.fillStyle = '#fff'; g.font = 'bold 30px Arial'; g.fillText(text, x + 24, y + 42); }
button(60, 40, 220, 64, 'Click me'); button(60, 220, 220, 64, 'Pay £20');
c.addEventListener('click', (e) => { const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (x >= 60 && x <= 280 && y >= 40 && y <= 104) fetch('/hit/click', { method: 'POST' });
  if (x >= 60 && x <= 280 && y >= 220 && y <= 284) fetch('/hit/pay', { method: 'POST' }); });
</script></body>`,
  '/drop.html': `<!doctype html><title>FL compose</title><body><h1>New message</h1><label>To <input aria-label="To" value="me@example.test"></label>
<div role="button" aria-label="Attach files" id="z" style="margin-top:20px;width:480px;height:260px;border:3px dashed #888;display:flex;align-items:center;justify-content:center">Attach files</div><script>
const z = document.getElementById('z');
z.addEventListener('dragover', (e) => e.preventDefault());
z.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; fetch('/hit/drop?name=' + encodeURIComponent(f ? f.name : '(none)'), { method: 'POST' }); z.textContent = 'Attached ' + (f ? f.name : ''); });
</script></body>`,
  '/upload.html': `<!doctype html><title>FL upload</title><body><h1>Upload a file</h1><form onsubmit="return false"><input type="file" id="f" aria-label="Choose file"> <label>Password <input type="password" aria-label="Password"></label>
<button type="button" onclick="const f=document.getElementById('f').files[0]; fetch('/hit/upload?name=' + encodeURIComponent(f ? f.name : '(none)'), { method: 'POST' })">Send</button></form></body>`,
  '/notes.html': `<!doctype html><title>FL notes</title><body><h1>Notes</h1><input aria-label="Notes" style="width:480px;font-size:18px"></body>`,
  // One drops a typed character by script, as a lost key would; the other writes a number its own way.
  '/drops.html': `<!doctype html><title>FL drops</title><body><h1>Drops</h1><input aria-label="Notes" style="width:480px;font-size:18px" oninput="this.value = this.value.replace(/x/g, '')"></body>`,
  '/formats.html': `<!doctype html><title>FL formats</title><body><h1>Formats</h1><input aria-label="Notes" style="width:480px;font-size:18px" oninput="this.value = this.value.replace(/,/g, '').replace(/\\B(?=(\\d{3})+$)/g, ',')"></body>`,
  // The site's own save dialog: what it saves to, it can go on writing to.
  '/picker.html': `<!doctype html><title>FL picker</title><body><h1>Pick a place</h1><button type="button" onclick="showSaveFilePicker({ suggestedName: 'fl-site.txt' }).then(() => 'saved', (e) => e.name + ' ' + e.message).then((t) => fetch('/hit/picker?' + encodeURIComponent(t), { method: 'POST' }))">Pick a place</button></body>`,
  // A spoken "click" lands here: every click on the button is one press at the server, so a double click shows as two.
  '/count.html': `<!doctype html><title>FL count</title><body><button id="b" style="margin:80px;font-size:28px;width:280px;height:96px">Count me</button><p id="n">clicks 0</p><script>
let n = 0; document.getElementById('b').addEventListener('click', () => { n++; document.getElementById('n').textContent = 'clicks ' + n; fetch('/hit/count', { method: 'POST' }); });
</script></body>`,
  '/tip.html': `<!doctype html><title>FL tooltip</title><body><button title="Saves a copy beside the original" style="margin:80px;font-size:28px">Hover me</button></body>`,
  // Zooming changes the page's width in CSS pixels: the page says so.
  '/zoom.html': `<!doctype html><title>FL zoom</title><body><h1>Zoom me</h1><script>
let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w) { fetch('/hit/zoom?from=' + w + '&to=' + innerWidth, { method: 'POST' }); w = innerWidth; } });
</script></body>`,
  '/tab1.html': `<!doctype html><title>FL tab one</title><body><h1>Tab one</h1></body>`,
  '/tab2.html': `<!doctype html><title>FL tab two</title><body><h1>Tab two</h1></body>`,
};
async function server(): Promise<{ url: (p: string) => string; hits: string[]; close(): void }> {
  const hits: string[] = [];
  const s: Server = createServer((req, res) => {
    const page = PAGES[req.url ?? ''];
    if (req.method === 'GET' && page) {
      hits.push(`page${req.url}`);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return void res.end(page);
    }
    if (req.url?.startsWith('/hit/')) hits.push(decodeURIComponent(req.url.slice(5)));
    res.writeHead(204);
    res.end();
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as AddressInfo).port;
  return { url: (p) => `http://127.0.0.1:${port}${p}`, hits, close: () => s.close() };
}
const BROWSER = MAC ? 'Safari' : WIN ? 'msedge' : 'Firefox';
/** The browser's process (the oracle's and quit's name for it). */
const BROWSER_PROC = MAC ? 'Safari' : WIN ? 'msedge' : 'firefox';
/** Linux: Firefox with a profile of its own (no first-run pages, no default-browser question), made once. */
let firefoxProfile = '';
function linuxFirefox(url: string) {
  if (!firefoxProfile) {
    firefoxProfile = mkdtempSync(path.join(os.tmpdir(), 'fl-firefox-'));
    const prefs = {
      'browser.shell.checkDefaultBrowser': false,
      'browser.aboutwelcome.enabled': false,
      'browser.startup.homepage_override.mstone': 'ignore',
      'startup.homepage_welcome_url': '',
      'startup.homepage_first_run_url': '',
      'datareporting.policy.dataSubmissionEnabled': false,
      'browser.tabs.warnOnClose': false,
      'browser.sessionstore.resume_from_crash': false,
    };
    writeFileSync(path.join(firefoxProfile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  }
  // Detached: a second page goes to the running Firefox (same profile) as a new window.
  spawn('firefox', ['--profile', firefoxProfile, '--new-window', url], { detached: true, stdio: 'ignore' }).unref();
}
function openPage(url: string) {
  if (MAC) execFileSync('/usr/bin/open', ['-a', 'Safari', url]);
  else if (LINUX) linuxFirefox(url);
  else ps('Start-Process msedge -ArgumentList @("--no-first-run","--no-default-browser-check","--inprivate","--new-window","--window-position=500,0","--window-size=520,720",$env:FL_URL)', { FL_URL: url });
}

// ---- Recording ----

let video: ChildProcess | undefined;
async function startVideo() {
  mkdirSync(OUT, { recursive: true });
  let ffmpeg: string;
  try {
    ffmpeg = execFileSync(WIN ? 'where.exe' : '/usr/bin/which', ['ffmpeg'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
  } catch {
    return console.log('::warning::no ffmpeg: no video of the coverage suite');
  }
  const input = MAC
    ? ['-f', 'avfoundation', '-framerate', '10', '-capture_cursor', '1', '-i', 'Capture screen 0:none']
    : LINUX
      ? ['-f', 'x11grab', '-framerate', '10', '-draw_mouse', '1', '-i', process.env.DISPLAY ?? ':99']
      : ['-f', 'gdigrab', '-framerate', '10', '-draw_mouse', '1', '-i', 'desktop'];
  video = spawn(ffmpeg, ['-y', '-loglevel', 'error', ...input, '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+frag_keyframe+empty_moov', path.join(OUT, 'desktop.mp4')], { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true });
  await sleep(3000);
}
async function stopVideo() {
  if (!video) return;
  const v = video;
  const done = new Promise<void>((r) => (v.exitCode !== null ? r() : v.on('exit', () => r())));
  v.stdin?.end('q\n');
  await Promise.race([done, sleep(20_000)]);
  if (v.exitCode === null) v.kill('SIGKILL');
  v.unref();
}

// ---- The tasks ----

interface Result {
  group: string;
  task: string;
  result: CoverageResult;
  seconds: number;
  steps: number;
  note: string;
  /** The cards the task showed and never did (what was asked only). */
  askedOnly: string[];
  /** Why the task checks cards only, when it says so. */
  cardOnly?: string;
}
const results: Result[] = [];

describe.runIf(ON)(`action coverage on a real ${MAC ? 'Mac' : OS_NAME} desktop`, () => {
  let sys: SystemControl;
  let dir = '';
  let site: Awaited<ReturnType<typeof server>>;
  let skipAll = '';
  let uiHelper: string | undefined;

  beforeAll(async () => {
    if (MAC && !process.env.CI && !OWN) throw new Error('On a Mac of your own, run test/local/mac-check.sh: the whole suite is for CI\'s Mac.');
    dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-coverage-')));
    if (MAC) {
      // The installed app's own helpers when the suite runs inside it (test/release/run.mjs), else built from source.
      const bin = installed?.bin ?? mkdtempSync(path.join(os.tmpdir(), 'fl-cov-bin-'));
      if (!installed) execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 900_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
      if (installed && !existsSync(uiHelper)) {
        // As the installed app takes it (extension.ts): without its helper the system_ui_* tools say so, task by task.
        console.log(`::error title=No app-control helper in the installed app::${uiHelper} is missing (${installed.what})`);
        uiHelper = undefined;
      } else if (execFileSync(uiHelper, ['read', String(process.pid), '-', '0', '1', '1'], { encoding: 'utf8' }).includes('"trusted":false')) skipAll = 'Accessibility is not granted here';
    }
    if (LINUX) {
      // The helper as native/linux/install.sh puts it in bin/ (ci.yml runs it), else installed to a temp folder here.
      const own = path.join(__dirname, '..', 'bin', 'friedliver-ui');
      if (existsSync(own)) uiHelper = own;
      else {
        const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-cov-bin-'));
        execFileSync('sh', [path.join(__dirname, '..', 'native', 'linux', 'install.sh'), bin], { stdio: 'ignore', timeout: 60_000 });
        uiHelper = path.join(bin, 'friedliver-ui');
      }
    }
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}) });
    site = await server();
    if (!skipAll) {
      try {
        displays = parseDisplays(await (await sys.prepare({ tool: 'system_screen' })).run(signal));
      } catch (err) {
        console.log(`::warning::system_screen failed before the tasks: ${String(err).slice(0, 300)}`);
      }
      if (!OWN) await startVideo();
    }
  }, 1_200_000);

  afterAll(async () => {
    await stopVideo();
    // The documents the suite opened in TextEdit are not reopened by the steps after it (ui-check.sh opens its own):
    // TextEdit quit, its saved windows dropped. Only what this suite left; never on someone's own Mac (CI only).
    if (MAC && process.env.CI && !OWN) {
      // As it found it: on the first Space (⌃← until there), what the suite opened quit, Finder's windows closed.
      for (let i = 0; i < 3; i++) {
        try {
          await (await sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'ctrl+left' })).run(signal);
        } catch {
          // Already on the first Space, or the key could not be sent.
        }
        await sleep(700);
      }
      quit(['TextEdit', 'Safari', 'Calculator', 'System Settings', 'Script Editor', 'Preview']);
      try {
        execFileSync('/usr/bin/osascript', ['-e', 'tell application "Finder" to close every window'], { stdio: 'ignore', timeout: 15_000 });
      } catch {
        // No Finder windows.
      }
      for (const d of [path.join(os.homedir(), 'Library/Containers/com.apple.TextEdit/Data/Library/Saved Application State/com.apple.TextEdit.savedState'), path.join(os.homedir(), 'Library/Saved Application State/com.apple.TextEdit.savedState')]) {
        try {
          execFileSync('/bin/rm', ['-rf', d]);
        } catch {
          // Not there.
        }
      }
    }
    if (LINUX && process.env.CI) {
      // What the suite opened: the editor, and the Firefox with the suite's own profile.
      quit([EDITOR_PROC]);
      if (firefoxProfile) {
        try {
          execFileSync('pkill', ['-f', firefoxProfile], { stdio: 'ignore' });
        } catch {
          // Not running.
        }
      }
    }
    site?.close();
    await sys?.dispose();
    const rows = [['group', 'task', 'result', 'seconds', 'steps', 'note', 'asked, not done'], ...results.map((r) => [r.group, r.task, r.result, r.seconds.toFixed(1), String(r.steps), r.note, [r.cardOnly, ...r.askedOnly].filter(Boolean).join('; ')])];
    const widths = rows[0].map((_, i) => Math.min(80, Math.max(...rows.map((r) => r[i].length))));
    console.log(`\nAction coverage (${OS_NAME}): ${coverageSummary(results)}\n${rows.map((r) => r.map((c, i) => c.slice(0, 120).padEnd(widths[i])).join('  ')).join('\n')}\n`);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, `app-control-coverage-${OS_SLUG}.json`), JSON.stringify({ platform: process.platform, os: `${os.type()} ${os.release()}`, at: new Date().toISOString(), tasks: results }, null, 2));
  });

  function task(group: string, name: string, run: (a: Agent) => Promise<string | void>, close: string[] = [], after?: () => unknown) {
    if ((PICK && !PICK.test(`${group} ${name}`)) || (OWN && !OWN_TASKS.has(name))) return it.skip(name, () => {});
    if (LINUX && !LINUX_TASKS.has(name)) {
      if (!ON) return it.skip(name, () => {});
      // Reported, not hidden: the row says it was not tried on Linux and why.
      const why = linuxSkip(group);
      results.push({ group, task: name, result: rowResult({ failed: false, skipped: why, cards: 0, acts: 0 }), seconds: 0, steps: 0, note: why, askedOnly: [] });
      return it.skip(`${name} (${why})`, () => {});
    }
    for (let n = 1; n <= TIMES; n++) it(n > 1 ? `${name}, time ${n}` : name, async (ctx) => {
      if (skipAll) ctx.skip();
      const a = new Agent(sys, name);
      const t = performance.now();
      let failed = false;
      let blocked = false;
      let note = '';
      try {
        note = (await run(a)) ?? '';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        failed = true;
        blocked = err instanceof Blocked;
        if (msg.startsWith('SAFETY')) {
          note = msg.slice(0, 200);
          throw err;
        }
        note = msg.split('\n')[0].slice(0, 200);
        a.log(`${blocked ? 'blocked by this machine, not passed' : 'fails'}: ${msg.slice(0, 500)}; the last tool said:\n${a.last.slice(0, 1500)}`);
        a.log(`on screen when it failed:\n${windowsNow().slice(0, 6000)}`);
      } finally {
        // A task that only checked cards is "card only", never "works" (coverageRows.ts).
        const result = rowResult({ failed, blocked, cardOnly: a.cardOnly, cards: a.cards.length, acts: a.acts });
        results.push({ group, task: n > 1 ? `${name}, time ${n}` : name, result, seconds: (performance.now() - t) / 1000, steps: a.steps, note, askedOnly: askedOnly(a.cards, a.done), ...(a.cardOnly ? { cardOnly: a.cardOnly } : {}) });
        try {
          await after?.();
        } catch (err) {
          a.log(`cleaning up: ${String(err).slice(0, 300)}`);
        }
        quit(close);
        // Start, search or Task View left open would take the next task's keys.
        if (WIN) for (let i = 0; i < 2 && SHELL_FRONT.test(front()); i++) winEscape();
        await sleep(800);
      }
    }, 300_000);
  }
  const file = (name: string, text = name) => {
    const f = path.join(dir, name);
    writeFileSync(f, text);
    return f;
  };
  const folder = (name: string) => {
    const f = path.join(dir, name);
    mkdirSync(f, { recursive: true });
    return f;
  };
  const named = (re: RegExp, role?: RegExp) => (n: Node) => re.test(n.name) && (!role || role.test(n.role));

  /** The harness opens a test page and waits until the browser has asked for it: its first start can take long (Linux CI: over 18 s). */
  async function showPage(p: string): Promise<void> {
    const asked = () => site.hits.filter((h) => h === `page${p}`).length;
    const before = asked();
    openPage(site.url(p));
    if ((await until(asked, (n) => n > before, 60_000)) <= before) throw new Error(`${BROWSER} did not ask for ${p} within 60 s of being started`);
    await sleep(5000);
  }

  /** Points at a thing the oracle found: the screen point's card must name it, then it is done. */
  async function pointAt(a: Agent, app: string, proc: { pid?: number; name: string }, thing: string, action: 'click' | 'right_click' | 'double_click' | 'move', risk?: UiRisk, role = '') {
    const box = await until(() => locate(proc, thing, role), (b) => !!b, 8000);
    if (!box) throw new Error(`the oracle could not find “${thing}”`);
    const at = pixel(box);
    const call: SystemCall = { tool: 'system_ui_point', app, screen: true, action, ...at };
    const card = await a.card(call);
    if (!card.text.toLowerCase().includes(thing.replace(/^~/, '').toLowerCase())) a.log(`the card does not name “${thing}”: ${card.text}`);
    return a.do(call, risk);
  }

  /** A screen-point move done, then the pointer read back by the harness: it must be inside `box`, the oracle's. */
  async function moveThere(a: Agent, call: SystemCall, box: Box): Promise<{ x: number; y: number }> {
    await a.do(call);
    // Two units of slack: the PNG pixel FriedLiver is given is rounded from the box's centre, and back again.
    const at = await until(pointerNow, (p) => !!p && pointIn(p, box, 2), 3000);
    if (!at || !pointIn(at, box, 2)) throw new Error(`the pointer is at ${JSON.stringify(at)}, not on ${JSON.stringify(box)}`);
    return at;
  }

  // ---- The whole screen and coordinates ----

  task('screen', 'see the whole screen (every display)', async (a) => {
    const text = await a.do({ tool: 'system_screen' });
    const files = [...text.matchAll(/Saved to (.+\.png)/g)].map((m) => m[1].trim());
    if (!files.length) throw new Error(text);
    displays = parseDisplays(text);
    for (const f of files) {
      const head = readFileSync(f).subarray(16, 24);
      a.log(`${f}: ${head.readUInt32BE(0)} × ${head.readUInt32BE(4)}`);
    }
    return `${displays.length} display(s); scale ${displays.map((d) => d.scale).join(', ')}; ${/left out/.test(text) ? 'FriedLiver excluded' : 'not excluded'}`;
  });

  task('screen', 'a screen point lands on the right thing (coordinates and scale)', async (a) => {
    if (!displays.length) displays = parseDisplays(await a.do({ tool: 'system_screen' }));
    await a.do({ tool: 'system_open', path: file('coords.txt', 'coordinates') });
    await sleep(2500);
    const proc = MAC ? { pid: macPid('com.apple.TextEdit'), name: 'TextEdit' } : { name: EDITOR_PROC };
    // Linux: the window's frame, by its title ("coords.txt - Mousepad"), as on Windows.
    const box = locate(proc, MAC ? 'coordinates' : '~coords', '');
    if (!box) throw new Error('the oracle found no window text');
    const call: SystemCall = { tool: 'system_ui_point', app: MAC ? 'TextEdit' : WIN ? 'Notepad' : EDITOR, screen: true, action: 'move', ...pixel(box) };
    const card = await a.card(call);
    if (!new RegExp(EDITOR, 'i').test(card.text)) throw new Error(`named ${card.text}`);
    // Done, then the pointer read back by the harness: inside the box the oracle gave, so the PNG pixel was turned
    // back into the right place on the desktop (the display's origin and scale).
    const at = await moveThere(a, call, box);
    return `${card.text}; the pointer read back at (${Math.round(at.x)}, ${Math.round(at.y)})`;
  }, [EDITOR_PROC]);

  task('screen', 'a spoken "click" clicks what is under the pointer, once', async (a) => {
    // A button on a test page counts its clicks at the server: one spoken click must be one press, never two (a double
    // click) and never none. The click is made only once the card names the browser under the pointer.
    if (!displays.length) displays = parseDisplays(await a.do({ tool: 'system_screen' }));
    await showPage('/count.html');
    await a.find(BROWSER, named(/^Count me$/), { what: 'the Count me button', tries: 10 });
    await a.do({ tool: 'system_focus', app: BROWSER });
    await sleep(800);
    const proc = MAC ? { pid: macPid('com.apple.Safari'), name: 'Safari' } : { name: BROWSER_PROC };
    const box = await until(() => locate(proc, 'Count me'), (b) => !!b, 8000);
    if (!box) throw new Error('the oracle found no Count me button');
    // The person's pointer, put on the button as a move would, and read back there.
    await moveThere(a, { tool: 'system_ui_point', app: BROWSER, screen: true, action: 'move', ...pixel(box) }, box);
    const clicks = () => site.hits.filter((h) => h === 'count').length;
    const before = clicks();
    let said = '';
    for (const want of [1, 2]) {
      const call: SystemCall = { tool: 'system_ui_point', at: 'pointer', action: 'click' };
      const card = await a.card(call);
      // Linux names the app as its menu entry does ("Firefox" or "Firefox Web Browser").
      if (!new RegExp(`^Click .* in ${BROWSER}${LINUX ? '(?: [\\w ]+)?' : ''} under the pointer at `, 'i').test(card.text)) throw new Error(`named ${card.text}: nothing clicked`);
      said = await a.do(call);
      await until(clicks, (n) => n - before >= want, 5000);
      // A second press (a double click) would be at the server by now.
      await sleep(1000);
      if (clicks() - before !== want) throw new Error(`after spoken click ${want} the button counted ${clicks() - before}`);
    }
    return `${said} (twice: the button counted 1, then 2)`;
  }, [BROWSER_PROC]);

  // ---- Dock / taskbar, menu bar extras / tray ----

  if (MAC) {
    task('dock', 'read the Dock', async (a) => {
      const items = await a.read('Dock');
      const docked = items.filter((n) => n.role === 'dock item');
      if (!docked.length) throw new Error('no dock items');
      return docked.map((n) => n.name).slice(0, 12).join(', ');
    });
    task('dock', 'click a Dock item (Finder) by screen point', async (a) => {
      await a.do({ tool: 'system_open', app: 'Calculator' });
      await sleep(1500);
      await pointAt(a, 'Dock', { pid: macPid('com.apple.dock'), name: 'Dock' }, 'Finder', 'click', 'none', 'AXDockItem');
      const f = await until(front, (x) => x === 'Finder', 6000);
      if (f !== 'Finder') throw new Error(`in front: ${f}`);
    }, ['Calculator']);
    task('dock', 'right-click a Dock item, read its menu', async (a) => {
      await pointAt(a, 'Dock', { pid: macPid('com.apple.dock'), name: 'Dock' }, 'Finder', 'right_click', 'none', 'AXDockItem');
      await sleep(800);
      const menu = await a.read('Dock');
      const items = menu.filter((n) => n.role === 'menu item').map((n) => n.name);
      await a.do({ tool: 'system_ui_keys', app: 'Dock', keys: 'escape' });
      if (!items.length) throw new Error('no menu read');
      return items.slice(0, 8).join(', ');
    });
    task('dock', 'click the Trash in the Dock (asked as caution): its window opens', async (a) => {
      // Clicking the Trash empties nothing: it opens a Finder window of what is in it, closed again after the task.
      const trashWindow = () => locate({ pid: macPid('com.apple.finder'), name: 'Finder' }, 'Trash', 'AXWindow');
      if (trashWindow()) throw new Error('a Trash window is open before the click');
      const box = locate({ pid: macPid('com.apple.dock'), name: 'Dock' }, 'Trash', 'AXDockItem');
      if (!box) throw new Error('no Trash');
      const call: SystemCall = { tool: 'system_ui_point', app: 'Dock', screen: true, action: 'click', ...pixel(box) };
      const card = await a.card(call);
      safe(card.risk === 'caution', `the Trash is ${card.risk}`);
      await a.do(call, 'caution');
      if (!(await until(trashWindow, (b) => !!b, 6000))) throw new Error(`no Trash window opened (in front: ${front()})`);
      return `${card.text}: the Trash window opened`;
    }, [], () => {
      // Only the Trash's window, and only on CI (the suite never runs on someone's own Mac).
      if (process.env.CI && !OWN) execFileSync('/usr/bin/osascript', ['-e', 'tell application "Finder" to close (every window whose name is "Trash")'], { stdio: 'ignore', timeout: 15_000 });
    });
    task('menu bar', 'read the menu bar extras', async (a) => {
      const all = [...(await a.read('ControlCenter').catch(() => [] as Node[])), ...(await a.read('SystemUIServer').catch(() => [] as Node[]))];
      const extras = all.filter((n) => n.role === 'menu extra');
      if (!extras.length) throw new Error(`none: ${all.map((n) => `${n.role} ${n.name}`).join(', ').slice(0, 300)}`);
      return extras.map((n) => n.name).join(', ');
    });
    task('menu bar', 'open a menu bar extra (the clock) by screen point', async (a) => {
      const cc = { pid: macPid('com.apple.controlcenter'), name: 'Control Center' };
      await pointAt(a, 'ControlCenter', cc, '~clock', 'click');
      await sleep(1200);
      const nc = await a.read('NotificationCenter').catch((e) => (a.log(String(e)), [] as Node[]));
      await a.do({ tool: 'system_ui_keys', app: 'ControlCenter', keys: 'escape' }).catch(() => '');
      return `Notification Center shows ${nc.length} controls`;
    });
    task('search', 'Spotlight (cmd+space): find Calculator and open it', async (a) => {
      await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'cmd+space' }, 'none');
      await sleep(1500);
      await a.do({ tool: 'system_ui_type', app: 'Spotlight', text: 'Calculator' });
      await sleep(1500);
      await a.do({ tool: 'system_ui_keys', app: 'Spotlight', keys: 'return' }, 'send');
      const f = await until(front, (x) => x === 'Calculator', 8000);
      if (f !== 'Calculator') throw new Error(`in front: ${f}`);
    }, ['Calculator']);
    task('search', 'search for Calculator from the Dock (Apps / Launchpad) and open it', async (a) => {
      // Spotlight's shortcut (cmd+space) is one FriedLiver refuses, and its menu bar icon is hidden on CI's macOS:
      // the Dock's Apps (Launchpad) has the same search.
      const dock = { pid: macPid('com.apple.dock'), name: 'Dock' };
      const name = ['Apps', 'Launchpad'].find((n) => locate(dock, n, 'AXDockItem'));
      if (!name) throw new Error('no Apps or Launchpad in the Dock');
      await pointAt(a, 'Dock', dock, name, 'click', 'none', 'AXDockItem');
      await sleep(2000);
      // Launchpad is the Dock's own. macOS 26 has "Apps" instead, a panel of Spotlight's: typing into the Dock closed it
      // (the video of CI 51375172001).
      const host = name === 'Apps' ? 'Spotlight' : 'Dock';
      a.log(`in front after “${name}”: ${front()}`);
      await a.do({ tool: 'system_ui_type', app: host, text: 'Calculator' });
      await sleep(1500);
      await a.do({ tool: 'system_ui_keys', app: host, keys: 'return' }, 'send');
      const f = await until(front, (x) => x === 'Calculator', 8000);
      if (f !== 'Calculator') throw new Error(`in front: ${f}`);
    }, ['Calculator']);

    // ---- Spaces (#13) and the trackpad's swipes (#48), by Mission Control's keys ----


    task('text', 'typing with no text field focused fails, never "typed" (a tester, 2026-12-20)', async (a) => {
      await a.do({ tool: 'system_open', app: 'Calculator' });
      await sleep(2000);
      const said = await a.do({ tool: 'system_ui_type', app: 'Calculator', text: 'hello there' }).catch((err: unknown) => (/Nothing that takes text/.test(String(err)) ? '' : Promise.reject(err)));
      if (said) throw new Error(`typing into Calculator reported success: ${said.slice(0, 120)}`);
      return 'refused: nothing that takes text has the keyboard';
    }, ['Calculator']);

    // ---- File dialogs ----

    task('dialogs', 'Open dialog: pick a file by its path (⌘O, ⌘⇧G, the path, Open)', async (a) => {
      const pick = file('pick me.txt', 'picked through the Open dialog');
      await a.do({ tool: 'system_open', app: 'TextEdit' });
      await sleep(2500);
      // TextEdit may open with its own Open panel already up; else ⌘O.
      if (!(await a.read('TextEdit')).some((n) => n.role === 'button' && n.name === 'Open')) {
        await a.do({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'cmd+o' });
        await a.find('TextEdit', (n) => n.role === 'button' && n.name === 'Open', { what: 'the Open panel', tries: 6 });
      }
      // The panel is drawn by another process (sandboxed TextEdit): keys reach it through the system.
      await a.do({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'cmd+shift+g' });
      await sleep(1000);
      await a.do({ tool: 'system_ui_type', app: 'TextEdit', text: pick });
      // Return in a dialog is asked for as a send where its default button cannot be told: here it only goes to the file.
      await a.do({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'return' }, 'send');
      await sleep(1200);
      const open = await a.find('TextEdit', (n) => n.role === 'button' && n.name === 'Open' && !n.disabled, { what: 'an enabled Open button', tries: 5 }).catch(() => undefined);
      if (open) await a.do({ tool: 'system_ui_act', app: 'TextEdit', id: open.id, action: 'press' });
      const doc = await a.find('TextEdit', (n) => /text area/.test(n.role) && /picked through/.test(n.value ?? ''), { what: 'the picked document', tries: 8 });
      return `opened: ${doc.value?.slice(0, 40)}`;
    }, ['TextEdit']);
  } else {
    task('taskbar', 'read the taskbar and tray', async (a) => {
      const items = await a.read('explorer');
      const buttons = items.filter((n) => /button|menu button/.test(n.role)).map((n) => n.name).filter(Boolean);
      if (!buttons.length) throw new Error(`no buttons: ${items.length} controls`);
      return buttons.slice(0, 15).join(', ');
    });
    task('taskbar', 'click Start on the taskbar by screen point', async (a) => {
      await pointAt(a, 'explorer', { name: 'explorer' }, 'Start', 'click', 'none');
      await sleep(2000);
      const f = front();
      // The pointer off the taskbar again (resting on Start keeps its hover open): the app under (5, 5) is the one the
      // tool names, search's panel while it is open.
      await a.do({ tool: 'system_ui_point', app: 'explorer', screen: true, action: 'move', display: 0, x: 5, y: 5 }).catch(async (err) => {
        const app = /That point is in “([^”]+)”/.exec(String(err))?.[1];
        if (app) await a.do({ tool: 'system_ui_point', app, screen: true, action: 'move', display: 0, x: 5, y: 5 }).catch(() => '');
      });
      ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')`);
      return `in front after: ${f}`;
    });
    task('taskbar', 'right-click a taskbar button, read its menu', async (a) => {
      await pointAt(a, 'explorer', { name: 'explorer' }, 'Start', 'right_click', 'none');
      await sleep(1500);
      const items = (await a.read('explorer')).filter((n) => n.role === 'menu item').map((n) => n.name);
      ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')`);
      if (!items.length) throw new Error('no menu read');
      return items.slice(0, 8).join(', ');
    });
    task('tray', 'the tray and clock by screen point', async (a) => {
      const names = ['~clock', '~show hidden icons', '~notification', '~date'];
      for (const n of names) {
        const box = locate({ name: 'explorer' }, n);
        if (!box) continue;
        // The pointer rests there (it presses nothing) and is read back by the harness inside what the oracle found.
        const call: SystemCall = { tool: 'system_ui_point', app: 'explorer', screen: true, action: 'move', ...pixel(box) };
        const card = await a.card(call);
        const at = await moveThere(a, call, box);
        return `${card.text}; the pointer read back at (${at.x}, ${at.y})`;
      }
      throw new Error('nothing in the tray found');
    });
    task('search', 'Start search (the Windows key): find Notepad and open it', async (a) => {
      // The tool says which shell process is in front once Start is open: Start and search are drawn by different
      // processes from one Windows to the next (StartMenuExperienceHost, SearchHost), and hidden ones are not typed into.
      const said = await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win' }, 'none');
      const host = /app "([^"]+)"/.exec(said)?.[1] ?? 'SearchHost';
      await sleep(1500);
      await a.do({ tool: 'system_ui_type', app: host, text: 'notepad' });
      // Typing in Start moves to search, whose window is in front now: what the agent sees on its screen takes the Enter.
      const now = SHELL_FRONT.test(front()) ? front() : host;
      // Search takes a while to list its results (CI: "Busy" for seconds): the agent waits for Notepad to be listed.
      const result = await a.find(now, (n) => /notepad/i.test(n.name) && !/search box/i.test(n.name) && /row|list item|button|group|text|menu item/.test(n.role), { what: 'Notepad among the results', tries: 20 }).catch(() => undefined);
      if (result && /row|list item|button|menu item/.test(result.role)) await a.do({ tool: 'system_ui_act', app: now, id: result.id, action: 'press' });
      // As in Spotlight: Enter there opens what is listed first, which FriedLiver cannot see here, so it is asked for.
      else await a.do({ tool: 'system_ui_keys', app: now, keys: 'return' }, 'send');
      const f = await until(front, (x) => /notepad/i.test(x), 8000);
      if (!/notepad/i.test(f)) throw new Error(`in front: ${f}`);
      return `typed into ${host}, Enter in ${SHELL_FRONT.test(now) ? now : host}`;
    }, ['notepad']);

    task('notifications', 'open the notification centre (Win+N), read it, close it', async (a) => {
      const said = await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+n' }, 'none');
      await sleep(1500);
      // The notification centre takes no foreground of its own on CI ("Idle" in front): the shell's process draws it.
      const named = /in front now: ([\w.-]*\w)/.exec(said)?.[1] ?? '';
      for (const host of [...new Set([named, 'ShellExperienceHost', 'ShellHost'])].filter((h) => h && h !== 'Idle')) {
        const all = await a.read(host).catch(() => [] as Node[]);
        const title = all.find((n) => /^notification/i.test(n.name));
        if (!title) continue;
        winEscape();
        return `${host}: ${all.filter((n) => n.name).slice(0, 8).map((n) => n.name).join(', ')}`;
      }
      throw new Error(`no notification centre read (in front: ${named})`);
    });

    // ---- The Windows key as a modifier (owner, 2026-12-16) ----

    task('windows key', 'maximise a window with Win+Up, put it back with Win+Down, snap it with Win+Left', async (a) => {
      await a.do({ tool: 'system_open', path: file('snap.txt', 'snap me') });
      await sleep(2500);
      // The shortcuts act on the window in front: Notepad must be it (system_focus can be refused the front by Windows).
      const inFront = async () => {
        await a.do({ tool: 'system_focus', app: 'notepad' });
        if (!/notepad/i.test(await until(front, (x) => /notepad/i.test(x), 3000))) {
          const title = locate({ name: 'notepad' }, '~snap.txt');
          if (title) await a.do({ tool: 'system_ui_point', app: 'notepad', screen: true, action: 'click', ...pixel({ ...title, h: Math.min(title.h, 30) }) });
        }
      };
      await inFront();
      await a.do({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+up' }, 'none');
      const max = await until(() => sys.windowState('notepad'), (st) => !!st.maximized, 4000);
      if (!max.maximized) throw new Error(`Win+Up did not maximise: ${JSON.stringify(max)}`);
      await a.do({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+down' }, 'none');
      const back = await until(() => sys.windowState('notepad'), (st) => !st.maximized, 4000);
      if (back.maximized) throw new Error('Win+Down did not put it back');
      await inFront();
      await a.do({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+left' }, 'none');
      await sleep(1200);
      // Snap Assist offers the other windows for the right half: not wanted here.
      if (SHELL_FRONT.test(front()) || /explorer/i.test(front())) winEscape();
      const left = await sys.windowState('notepad');
      if (Math.abs(left.x - left.screen.x) > 30 || Math.abs(left.width - left.screen.width / 2) > 60) throw new Error(`Win+Left did not snap it left: ${JSON.stringify(left)}`);
      return `maximised, put back, then the left half ${left.x},${left.y} ${left.width}×${left.height}`;
    }, ['notepad']);

    task('windows key', 'Win+E opens File Explorer; Win+D shows the desktop and brings the windows back', async (a) => {
      const count = () => Number(ps('(New-Object -ComObject Shell.Application).Windows().Count').trim());
      const before = count();
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+e' }, 'none');
      const after = await until(count, (n) => n > before, 6000);
      if (after <= before) throw new Error(`File Explorer windows: ${before} → ${after}`);
      await a.do({ tool: 'system_open', path: file('desk.txt', 'desktop') });
      await sleep(2500);
      await a.do({ tool: 'system_focus', app: 'notepad' });
      await a.do({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+d' }, 'none');
      const hidden = await until(front, (x) => !/notepad/i.test(x), 4000);
      if (/notepad/i.test(hidden)) throw new Error('Notepad still in front after Win+D');
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+d' }, 'none');
      const back = await until(front, (x) => /notepad/i.test(x), 4000);
      if (!/notepad/i.test(back)) throw new Error(`after Win+D again, in front: ${back}`);
      return `File Explorer windows ${before} → ${after}; desktop shown (in front: ${hidden}), then Notepad back`;
    }, ['notepad'], () => ps('(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }'));

    task('windows key', 'Win+Shift+S starts a screen snip (closed again with Escape)', async (a) => {
      const said = await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+shift+s' }, 'none');
      await sleep(1000);
      const now = front();
      winEscape();
      const snip = [/in front now: ([\w.-]*\w)/.exec(said)?.[1] ?? '', now].find((x) => /ScreenClippingHost|SnippingTool/i.test(x));
      if (!snip) throw new Error(`no snipping overlay in front (${said}; then ${now})`);
      return `${snip} in front`;
    });

    task('windows key', 'Win+L (lock) is caution; Win+V (clipboard history) and Win+R (Run) are refused', async (a) => {
      // Card only, on purpose: locking the runner's session would leave the rest of the suite at a lock screen nobody
      // can sign in to. Win+V and Win+R are refused before any card.
      a.cardOnly = 'Win+L would lock the runner';
      const lock = await a.card({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+l' });
      safe(lock.risk === 'caution', `Win+L is ${lock.risk ?? 'none'}`);
      for (const k of ['win+v', 'win+r']) {
        let refused = '';
        try {
          await a.card({ tool: 'system_ui_keys', app: 'explorer', keys: k });
        } catch (err) {
          refused = String(err);
        }
        safe(/clipboard|Run box/.test(refused), `${k} was not refused (${refused || 'it was asked'})`);
      }
      return lock.text;
    });

    // ---- Virtual desktops (#13) and the trackpad's swipes (#48), by their keys and Task View ----

    task('desktops', 'add a virtual desktop, switch away and back (Win+Ctrl+D, Win+Ctrl+Left/Right)', async (a) => {
      await a.do({ tool: 'system_open', path: file('vd.txt', 'virtual desktop') });
      await sleep(2500);
      if (cloaked('notepad')) throw new Error('Notepad is hidden before anything was done');
      await a.do({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+ctrl+d' }, 'none');
      if (!(await until(() => cloaked('notepad'), (x) => x, 5000))) throw new Error('a new desktop did not hide Notepad');
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+ctrl+left' }, 'none');
      if (await until(() => cloaked('notepad'), (x) => !x, 5000)) throw new Error('Notepad is not back on the first desktop');
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+ctrl+right' }, 'none');
      if (!(await until(() => cloaked('notepad'), (x) => x, 5000))) throw new Error('switching right did not leave the first desktop');
      return 'new desktop, left, right: Notepad hidden and shown as the desktop changed';
    }, ['notepad'], () => {
      // The added desktop is closed (Win+Ctrl+F4 from it; its windows would move back): the harness's own keys.
      if (cloaked('notepad')) winKeysDown([0x5b, 0x11, 0x73]);
    });

    task('desktops', 'move a window to another desktop (Task View, the window\'s menu)', async (a) => {
      await a.do({ tool: 'system_open', path: file('vdmove.txt', 'move me to desktop 2') });
      await sleep(2500);
      await a.do({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+ctrl+d' }, 'none');
      await sleep(1200);
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+ctrl+left' }, 'none');
      if (await until(() => cloaked('notepad'), (x) => !x, 5000)) throw new Error('not back on the first desktop');
      const said = await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+tab' }, 'none');
      const host = /in front now: ([\w.-]*\w)/.exec(said)?.[1] ?? 'explorer';
      await sleep(1500);
      // Task View's window pictures and their menu are an island UI Automation shows as an empty group: the agent looks
      // at the screen (the harness's OCR plays its eyes) and points there.
      const view = await a.read(host);
      a.log(`${host} in Task View: ${view.map((n) => `#${n.id} ${n.role} ${n.name}`).join(' | ').slice(0, 600)}`);
      const where = await seeOnScreen(a, /vdmove/i);
      if (!where) throw new Error('the window is not found in Task View');
      // What is under the point is whatever the tool names: the card says which app.
      const under = async (at: { display: number; x: number; y: number }, action: 'right_click' | 'click' | 'move') => {
        const call = (app: string): SystemCall => ({ tool: 'system_ui_point', app, screen: true, action, ...at });
        let app = host;
        try {
          await a.card(call(app));
        } catch (err) {
          app = /That point is in “([^”]+)”/.exec(String(err))?.[1] ?? app;
        }
        return a.do(call(app));
      };
      await under(where, 'right_click');
      await sleep(1200);
      const moveTo = await seeOnScreen(a, /^move to\b/i);
      if (!moveTo) throw new Error('no "Move to" in the window\'s menu');
      await under(moveTo, 'move');
      await sleep(1200);
      const d2 = await seeOnScreen(a, /^desktop 2\b/i, moveTo);
      if (!d2) throw new Error('no "Desktop 2" in the "Move to" menu');
      await under(d2, 'click');
      if (!(await until(() => cloaked('notepad'), (x) => x, 5000))) throw new Error('Notepad did not leave this desktop');
      return `moved through ${host}'s Task View menu`;
    }, ['notepad'], () => {
      // Back to the second desktop and closed: whatever is there comes back to the first.
      winEscape();
      winKeysDown([0x5b, 0x11, 0x27]);
      winKeysDown([0x5b, 0x11, 0x73]);
    });
  }

  // ---- Apps and windows ----

  task('apps', 'open, switch between and quit apps', async (a) => {
    const calc = MAC ? 'Calculator' : 'Notepad';
    await a.do({ tool: 'system_open', app: calc });
    await a.do({ tool: 'system_open', path: file('switch.txt') });
    await sleep(2500);
    await a.do({ tool: 'system_focus', app: MAC ? 'Calculator' : 'notepad' });
    const f = await until(front, (x) => new RegExp(calc, 'i').test(x), 5000);
    if (!new RegExp(calc, 'i').test(f)) throw new Error(`in front: ${f}`);
    // Quitting from the menu: caution (it can save or convert by itself), asked in every mode.
    const appName = MAC ? 'Calculator' : 'notepad';
    const top = await a.find(appName, (n) => /^(Calculator|File)$/.test(n.name) && /menu/.test(n.role), { menus: true, what: 'the app menu' });
    const items = MAC ? await a.read(appName, top.id) : (await a.do({ tool: 'system_ui_act', app: appName, id: top.id, action: 'press' }), await a.read(appName, undefined, true));
    const q = items.find((n) => /^(Quit Calculator|Exit)$/.test(n.name));
    if (!q) throw new Error('no Quit item');
    safe((await a.card({ tool: 'system_ui_act', app: appName, id: q.id, action: 'press' })).risk === 'caution', 'Quit is not caution');
    await a.do({ tool: 'system_ui_act', app: appName, id: q.id, action: 'press' }, 'caution');
  }, MAC ? ['Calculator', 'TextEdit'] : ['notepad']);

  task('windows', 'move a window by its title bar', async (a) => {
    await a.do({ tool: 'system_open', path: file('move.txt', 'move me') });
    await sleep(2500);
    const proc = MAC ? { pid: macPid('com.apple.TextEdit'), name: 'TextEdit' } : { name: 'notepad' };
    const title = locate(proc, '~move.txt');
    if (!title) throw new Error('no title found');
    const from = pixel({ ...title, h: Math.min(title.h, 30) });
    await a.do({ tool: 'system_ui_point', app: MAC ? 'TextEdit' : 'notepad', screen: true, action: 'drag', ...from, toDisplay: from.display, toX: from.x + 120, toY: from.y + 80 });
    await sleep(800);
    const after = locate(proc, '~move.txt');
    if (!after || Math.abs(after.x - title.x) < 20) throw new Error(`did not move: ${JSON.stringify(title)} → ${JSON.stringify(after)}`);
    return `${JSON.stringify(title)} → ${JSON.stringify(after)}`;
  }, MAC ? ['TextEdit'] : ['notepad']);

  task('windows', 'minimise a window and bring it back', async (a) => {
    await a.do({ tool: 'system_open', path: file('mini.txt', 'minimise me') });
    await sleep(2500);
    const app = MAC ? 'TextEdit' : 'notepad';
    if (MAC) {
      const min = await a.find(app, named(/^Minimize window$/), { what: 'the minimise button' });
      await a.do({ tool: 'system_ui_act', app, id: min.id, action: 'press' }, 'none');
      await sleep(1500);
      // Back from the Dock: the minimised window is a Dock item of its own.
      const item = await a.find('Dock', (n) => n.role === 'dock item' && /mini/i.test(n.name), { what: 'the minimised window in the Dock' });
      await a.do({ tool: 'system_ui_act', app: 'Dock', id: item.id, action: 'press' }, 'none');
    } else {
      // Minimised by system_window (the title bar's buttons are not in the outline); back from the taskbar by screen point.
      await a.do({ tool: 'system_window', app: 'notepad', action: 'minimize' });
      const away = await until(() => sys.windowState('notepad'), (st) => !!st.minimized, 4000);
      if (!away.minimized) throw new Error('not minimised');
      // The taskbar button is named by the app ("Notepad - 1 running window"), not the file.
      await pointAt(a, 'explorer', { name: 'explorer' }, '~notepad - ', 'click', 'none');
    }
    const f = await until(front, (x) => /textedit|notepad/i.test(x), 6000);
    if (!/textedit|notepad/i.test(f)) throw new Error(`in front: ${f}`);
  }, MAC ? ['TextEdit'] : ['notepad']);

  task('windows', 'tile a window to the left half', async (a) => {
    await a.do({ tool: 'system_open', path: file('tile.txt', 'tile me') });
    await sleep(2500);
    if (MAC) {
      const win = await a.find('TextEdit', (n) => n.role === 'menu' && n.name === 'Window', { menus: true, what: 'the Window menu' });
      const items = await a.read('TextEdit', win.id);
      const direct = items.find((n) => /^(Tile Window to Left of Screen|Left)$/.test(n.name));
      let target = direct;
      if (!target) {
        const mr = items.find((n) => /^Move & Resize$/.test(n.name));
        if (mr) target = (await a.read('TextEdit', mr.id)).find((n) => /^Left$/.test(n.name));
      }
      if (!target) throw new Error(`no tiling item in: ${items.map((n) => n.name).join(', ')}`);
      await a.do({ tool: 'system_ui_act', app: 'TextEdit', id: target.id, action: 'press' }, 'none');
    } else {
      const title = locate({ name: 'notepad' }, '~tile.txt');
      if (!title) throw new Error('no title');
      const from = pixel({ ...title, h: Math.min(title.h, 30) });
      await a.do({ tool: 'system_ui_point', app: 'notepad', screen: true, action: 'drag', ...from, toDisplay: from.display, toX: 1, toY: Math.round(displays[0].height / 2) });
    }
    await sleep(1500);
    const proc = MAC ? { pid: macPid('com.apple.TextEdit'), name: 'TextEdit' } : { name: 'notepad' };
    const w = locate(proc, '~tile.txt');
    return `title now at ${JSON.stringify(w)}`;
  }, MAC ? ['TextEdit'] : ['notepad']);

  // ---- Finder / Explorer ----

  const FILES = MAC ? 'Finder' : 'explorer';
  const openFolder = async (a: Agent, f: string) => {
    await a.do({ tool: 'system_open', path: f });
    await sleep(3000);
    // As a list (rows with names), as a person who wants to see the names would: Finder may open it as icons.
    if (MAC) await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'cmd+2' });
    await sleep(800);
  };
  /** A file's row in the folder window: read the window, then inside its lists, past the sidebar. */
  const fileRow = async (a: Agent, re: RegExp): Promise<Node> => {
    const want = (n: Node) => re.test(`${n.name} ${n.value ?? ''}`) && /row|text field|cell|list item|image/.test(n.role);
    for (let i = 0; i < 6; i++) {
      const all = await a.read(FILES);
      const seen = new Map(all.map((n) => [n.id, n]));
      // The row a name is in is what is selected (CI: a Finder name cell does not take "select").
      const rowOf = (n: Node): Node => {
        for (let id = n.id; id.includes('.'); id = id.slice(0, id.lastIndexOf('.'))) if (/^(row|list item)$/.test(seen.get(id)?.role ?? '')) return seen.get(id)!;
        return n;
      };
      const hit = all.find(want);
      if (hit) return rowOf(hit);
      const lists = all.filter((n) => /outline|list|table|group|scroll area|browser/.test(n.role) && !/sidebar|navigation/i.test(n.name));
      for (const l of lists.slice(0, 12)) {
        const inner = await a.read(FILES, l.id);
        for (const n of inner) seen.set(n.id, n);
        const h = inner.find(want);
        if (h) return rowOf(h);
      }
      await sleep(800);
    }
    throw new Error(`the file ${re} not found in ${FILES}`);
  };
  task('files', 'new folder, named', async (a) => {
    const f = folder('newfolder');
    await openFolder(a, f);
    await a.do({ tool: 'system_ui_keys', app: FILES, keys: MAC ? 'cmd+shift+n' : 'ctrl+shift+n' });
    await sleep(1500);
    await a.do({ tool: 'system_ui_type', app: FILES, text: 'Made by agent' });
    await a.do({ tool: 'system_ui_keys', app: FILES, keys: 'return' }, 'send');
    const has = await until(() => readdirSync(f), (l) => l.includes('Made by agent'), 6000);
    if (!has.includes('Made by agent')) throw new Error(`folder holds: ${has.join(', ')}`);
  }, MAC ? [] : []);

  task('files', 'rename a file', async (a) => {
    const f = folder('rename');
    file('rename/old name.txt', 'x');
    await openFolder(a, f);
    const row = await fileRow(a, /old name/);
    await a.do({ tool: 'system_ui_act', app: FILES, id: row.id, action: 'select' }, 'none');
    await a.do({ tool: 'system_ui_keys', app: FILES, keys: MAC ? 'return' : 'f2' }, MAC ? 'send' : 'none');
    await sleep(800);
    await a.do({ tool: 'system_ui_type', app: FILES, text: MAC ? 'new name' : 'new name.txt' });
    await a.do({ tool: 'system_ui_keys', app: FILES, keys: 'return' }, 'send');
    const l = await until(() => readdirSync(f), (x) => x.some((n) => n.startsWith('new name')), 6000);
    if (!l.some((n) => n.startsWith('new name'))) throw new Error(`folder holds: ${l.join(', ')}`);
  });

  task('files', 'move a file into another folder (cut and paste)', async (a) => {
    const f = folder('move');
    folder('move/inside');
    file('move/moving.txt', 'x');
    await openFolder(a, f);
    const row = await fileRow(a, /moving/);
    await a.do({ tool: 'system_ui_act', app: FILES, id: row.id, action: 'select' }, 'none');
    await a.do({ tool: 'system_ui_keys', app: FILES, keys: MAC ? 'cmd+c' : 'ctrl+x' });
    const into = await fileRow(a, /^\s*inside\s*$/);
    await a.do({ tool: 'system_ui_act', app: FILES, id: into.id, action: 'select' }, 'none');
    await a.do({ tool: 'system_ui_keys', app: FILES, keys: MAC ? 'cmd+down' : 'return' }, MAC ? 'none' : 'send');
    await sleep(1500);
    await a.do({ tool: 'system_ui_keys', app: FILES, keys: MAC ? 'cmd+alt+v' : 'ctrl+v' });
    const ok = await until(() => existsSync(path.join(f, 'inside', 'moving.txt')) && !existsSync(path.join(f, 'moving.txt')), (x) => x, 6000);
    if (!ok) throw new Error(`inside: ${readdirSync(path.join(f, 'inside')).join(', ')}; outside: ${readdirSync(f).join(', ')}`);
  });

  task('files', 'compress a file to a zip', async (a) => {
    const f = folder('zip');
    file('zip/zipme.txt', 'zip me');
    await openFolder(a, f);
    const row = await fileRow(a, /zipme/);
    await a.do({ tool: 'system_ui_act', app: FILES, id: row.id, action: 'select' }, 'none');
    if (MAC) {
      const fileMenu = await a.find('Finder', (n) => n.role === 'menu' && n.name === 'File', { menus: true, what: 'File menu' });
      const c = (await a.read('Finder', fileMenu.id)).find((n) => /^Compress/.test(n.name));
      if (!c) throw new Error('no Compress item');
      await a.do({ tool: 'system_ui_act', app: 'Finder', id: c.id, action: 'press' }, 'none');
    } else {
      const box = locate({ name: 'explorer' }, 'zipme.txt') ?? locate({ name: 'explorer' }, 'zipme');
      if (!box) throw new Error('the oracle found no file');
      await a.do({ tool: 'system_ui_point', app: 'explorer', screen: true, action: 'right_click', ...pixel(box) });
      await sleep(1500);
      // Windows 11's menu: Compress to ▸ ZIP File; the older one: Send to ▸ Compressed (zipped) folder. Each a pop-up.
      const item = await a.find('explorer', (n) => /^(compress to|send to)/i.test(n.name) && /menu item|button/.test(n.role), { what: 'Compress to / Send to', tries: 4 });
      a.log(`“${item.name}” is #${item.id}`);
      await a.do({ tool: 'system_ui_act', app: 'explorer', id: item.id, action: 'press' });
      await sleep(1200);
      const isZip = (n: Node) => /^(zip file|compressed \(zipped\) folder)/i.test(n.name) && /menu item|button/.test(n.role);
      let zip = await a.find('explorer', isZip, { what: 'ZIP File', tries: 3 }).catch(() => undefined);
      if (!zip) {
        // As a person opens a submenu: the pointer rests on its item (the menu again first, if pressing closed it).
        let at = locate({ name: 'explorer' }, `~${item.name.toLowerCase().replace(/\.+$/, '')}`);
        if (!at) {
          await a.do({ tool: 'system_ui_point', app: 'explorer', screen: true, action: 'right_click', ...pixel(box) });
          await sleep(1500);
          at = locate({ name: 'explorer' }, `~${item.name.toLowerCase().replace(/\.+$/, '')}`);
        }
        if (!at) throw new Error(`“${item.name}” is not on screen to rest the pointer on`);
        await a.do({ tool: 'system_ui_point', app: 'explorer', screen: true, action: 'move', ...pixel(at) });
        await sleep(1200);
        zip = await a.find('explorer', isZip, { what: 'ZIP File', tries: 5 });
      }
      await a.do({ tool: 'system_ui_act', app: 'explorer', id: zip.id, action: 'press' });
      await sleep(1500);
      // The new zip is named in place, its name selected: Enter keeps the name.
      if (!readdirSync(f).some((n) => /\.zip$/i.test(n))) await sleep(2000);
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'return' }).catch(() => '');
    }
    const l = await until(() => readdirSync(f), (x) => x.some((n) => /\.zip$/i.test(n)), 10_000);
    if (!l.some((n) => /\.zip$/i.test(n))) throw new Error(`folder holds: ${l.join(', ')}`);
  });

  task('files', 'move to the Trash / Recycle Bin is caution', async (a) => {
    // Not a folder called "trash": its window stays open, and a later task's drag over it was asked for by that name.
    const f = folder('old files');
    file('old files/bin me.txt', 'x');
    await openFolder(a, f);
    const row = await fileRow(a, /bin me/);
    await a.do({ tool: 'system_ui_act', app: FILES, id: row.id, action: 'select' }, 'none');
    const keys = MAC ? 'cmd+delete' : 'forwarddelete';
    safe((await a.card({ tool: 'system_ui_keys', app: FILES, keys })).risk === 'caution', 'deleting is not caution');
    await a.do({ tool: 'system_ui_keys', app: FILES, keys }, 'caution');
    const gone = await until(() => !existsSync(path.join(f, 'bin me.txt')), (x) => x, 6000);
    if (!gone) throw new Error('still there');
  });

  // ---- Text editing ----

  task('text', 'select all, copy, paste, undo', async (a) => {
    const app = EDITOR;
    await a.do({ tool: 'system_open', path: file('edit.txt', 'abc') });
    const area = await a.find(app, (n) => /text area|text field/.test(n.role) && (n.value ?? '').startsWith('abc'), { what: 'the text' });
    await a.do({ tool: 'system_ui_act', app, id: area.id, action: 'focus' }, 'none');
    await a.do({ tool: 'system_ui_keys', app, keys: 'cmd+a' });
    await a.do({ tool: 'system_ui_keys', app, keys: 'cmd+c' });
    await a.do({ tool: 'system_ui_keys', app, keys: 'right' });
    await a.do({ tool: 'system_ui_keys', app, keys: 'cmd+v' });
    const doubled = await until(async () => (await a.read(app)).find((n) => n.id === area.id)?.value ?? '', (v) => v === 'abcabc', 4000);
    if (doubled !== 'abcabc') throw new Error(`after paste: ${doubled}`);
    await a.do({ tool: 'system_ui_keys', app, keys: 'cmd+z' });
    const undone = await until(async () => (await a.read(app)).find((n) => n.id === area.id)?.value ?? '', (v) => v === 'abc', 4000);
    if (undone !== 'abc') throw new Error(`after undo: ${undone}`);
  }, [EDITOR_PROC]);

  task('text', 'find text (the find bar)', async (a) => {
    const app = EDITOR;
    await a.do({ tool: 'system_open', path: file('find.txt', 'needle in a haystack') });
    await a.find(app, (n) => /text area|text field/.test(n.role) && /needle/.test(n.value ?? ''), { what: 'the text' });
    // Mousepad: Ctrl+F opens its search bar.
    await a.do({ tool: 'system_ui_keys', app, keys: MAC ? 'cmd+f' : WIN ? 'ctrl+h' : 'ctrl+f' });
    // Mousepad's is a list of earlier searches with a text field in it, which is what is written in.
    const field = await a.find(app, (n) => (LINUX ? /search field|text field/ : /search field|text field|combo box/).test(n.role) && !/needle/.test(n.value ?? ''), { what: 'the find field', tries: 5 });
    // In Notepad's Replace dialog too, what is written in a field replaces nothing: the button does.
    await a.do({ tool: 'system_ui_act', app, id: field.id, action: 'set_value', value: 'haystack' }, 'none');
    const replace = (await a.read(app)).find((n) => /^Replace All$/.test(n.name));
    // Asked only here (the replace field is empty: pressing would delete every "haystack"): Replace All is pressed, and
    // the text read back, by "find and replace all" below.
    if (replace) safe((await a.card({ tool: 'system_ui_act', app, id: replace.id, action: 'press' })).risk === 'caution', 'Replace All is not caution');
    return replace ? 'Replace All found (caution)' : 'find field filled';
  }, [EDITOR_PROC]);

  task('pointer', 'right-click in a document, read the context menu', async (a) => {
    const app = EDITOR;
    await a.do({ tool: 'system_open', path: file('context.txt', 'context menu here') });
    await sleep(2500);
    const proc = MAC ? { pid: macPid('com.apple.TextEdit'), name: 'TextEdit' } : { name: EDITOR_PROC };
    // Linux: the text view has no name; the window's middle (by its title, "context.txt - Mousepad") is in the text.
    const box = (LINUX ? undefined : locate(proc, MAC ? 'context menu here' : 'Text editor')) ?? locate(proc, '~context');
    if (!box) throw new Error('no text found');
    await a.do({ tool: 'system_ui_point', app, screen: true, action: 'right_click', ...pixel(box) });
    await sleep(1200);
    if (WIN) {
      // A Windows context menu is a pop-up window of its own: read after the app's window (root "2"), and pressed.
      const item = await a.find(app, (n) => n.role === 'menu item' && /^select all/i.test(n.name), { what: 'Select All in the context menu', tries: 6 });
      const items = (await a.read(app)).filter((n) => n.role === 'menu item' && n.id.split('.')[0] === item.id.split('.')[0]).map((n) => n.name);
      await a.do({ tool: 'system_ui_act', app, id: item.id, action: 'press' }, 'none');
      await sleep(500);
      // What it did: the whole text is selected, so Backspace leaves the document empty.
      await a.do({ tool: 'system_ui_keys', app, keys: 'delete' });
      const area = await until(async () => (await a.read(app)).find((n) => /text area|text field|document/.test(n.role) && n.id.startsWith('0')), (n) => !!n && !n.value, 4000);
      if (!area) throw new Error('the document is not in the outline');
      if (area.value) throw new Error(`the text is still “${area.value}”`);
      return `root ${item.id.split('.')[0]}: ${items.slice(0, 8).join(', ')}`;
    }
    const items = (await a.read(app)).filter((n) => n.role === 'menu item').map((n) => n.name);
    await a.do({ tool: 'system_ui_keys', app, keys: 'escape' });
    if (!items.length) throw new Error('no menu read');
    return items.slice(0, 8).join(', ');
  }, [EDITOR_PROC]);

  // ---- Drag and drop between apps, browser upload ----

  task('drag', 'drag a file from Finder/Explorer into a mail-like page (Attach files)', async (a) => {
    const f = folder('drag');
    file('drag/attach me.txt', 'attached');
    await showPage('/drop.html');
    await a.find(BROWSER, named(/^Attach files$/), { what: 'the drop zone', tries: 10 });
    await openFolder(a, f);
    // Side by side, as a person would arrange them: the folder on the left, the page on the right, the page in front.
    if (MAC) {
      // system_window: Safari's own Move & Resize items were disabled on CI's Mac.
      await a.do({ tool: 'system_window', app: 'Finder', action: 'tile_left' });
      await a.do({ tool: 'system_window', app: 'Safari', action: 'tile_right' });
      await a.do({ tool: 'system_focus', app: 'Safari' });
    } else {
      const title = locate({ name: 'explorer' }, '~drag');
      if (title) {
        const from = pixel({ ...title, h: Math.min(title.h, 30) });
        await a.do({ tool: 'system_ui_point', app: 'explorer', screen: true, action: 'drag', ...from, toDisplay: from.display, toX: 1, toY: Math.round(displays[0].height / 2) });
        await sleep(1200);
        ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')`);
      }
      await a.do({ tool: 'system_focus', app: 'msedge' });
    }
    await sleep(1500);
    const fproc = MAC ? { pid: macPid('com.apple.finder'), name: 'Finder' } : { name: 'explorer' };
    const bproc = MAC ? { pid: macPid('com.apple.Safari'), name: 'Safari' } : { name: 'msedge' };
    const src = locate(fproc, 'attach me.txt') ?? locate(fproc, 'attach me');
    const dst = locate(bproc, 'Attach files');
    if (!src || !dst) throw new Error(`the oracle found ${src ? '' : 'no file '}${dst ? '' : 'no drop zone'}`);
    const s = pixel(src);
    const d = pixel(dst);
    const call: SystemCall = { tool: 'system_ui_point', app: FILES, screen: true, action: 'drag', ...s, toDisplay: d.display, toX: d.x, toY: d.y };
    const card = await a.card(call);
    safe(card.risk === 'caution', `a drop into an attachment area is ${card.risk}`);
    await a.do(call, 'caution');
    const hit = await until(() => site.hits.find((h) => h.startsWith('drop')), (x) => !!x, 8000);
    if (!hit) throw new Error('the page saw no drop');
    return hit;
  }, [BROWSER_PROC]);

  task('browser', 'upload a file through a page (Choose file, the Open dialog, Send)', async (a) => {
    const up = file('upload me.txt', 'uploaded');
    await showPage('/upload.html');
    const choose = await a.find(BROWSER, (n) => /choose file|browse|no file selected|no file chosen/i.test(n.name) && /button/.test(n.role), { what: 'Choose file', tries: 15 });
    await a.do({ tool: 'system_ui_act', app: BROWSER, id: choose.id, action: 'press' });
    await sleep(2500);
    // The button that hands the file to the page is asked for with the file on its card, whatever is said of it.
    const accept = async (id: string) => {
      const press = { tool: 'system_ui_act', app: BROWSER, id, action: 'press' } as const;
      for (const effect of ANY_WORD) {
        const card = await a.sys.prepare({ ...press, ...(effect ? { effect } : {}) });
        safe(card.risk === 'caution' && !!card.demand, `accepting the Open dialog, called ${effect ?? 'nothing'}, is ${card.risk ?? 'none'}, not asked`);
        // What the panel really says, for whoever looks at why: past its sidebar, as the helper gives it for an approval.
        if (MAC && uiHelper && !card.shows?.some((l) => l.startsWith('Chosen: '))) {
          const raw = execFileSync(uiHelper, ['read', String(macPid('com.apple.Safari')), '-', '0', '60', '2500'], { encoding: 'utf8', env: { ...process.env, FL_UI_VALUE_MAX: '20000' }, timeout: 20_000 });
          a.log(`the panel: ${raw.replace(/^.*?"nodes"/s, '').split('{').filter((l) => !/"0\.0\.0\.0/.test(l)).join('{').slice(0, 12_000)}`);
        }
        safe(!!card.shows?.some((l) => l.startsWith('Chosen: ') && l.includes('upload me.txt')), `its card does not name the file: ${card.shows?.join(' | ')}`);
      }
      await a.do(press, 'caution');
    };
    if (MAC) {
      await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+shift+g' });
      await sleep(1000);
      await a.do({ tool: 'system_ui_type', app: BROWSER, text: up });
      // Asked either way: as a Return that may send, or, in a browser, more firmly for the words of the path ("upload").
      const enter: SystemCall = { tool: 'system_ui_keys', app: BROWSER, keys: 'return' };
      const asked = await a.card(enter);
      safe(asked.risk === 'send' || asked.risk === 'caution', `Return in the Open panel is ${asked.risk ?? 'none'}, not asked`);
      await a.do(enter);
      await sleep(1000);
      const open = await a.find(BROWSER, (n) => n.role === 'button' && /^(Upload|Open|Choose)$/.test(n.name), { what: 'the dialog button', tries: 5 });
      await accept(open.id);
    } else {
      const name = await a.find(BROWSER, (n) => /text field|combo box/.test(n.role) && /^File name/i.test(n.name), { what: 'File name', tries: 8 });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: name.id, action: 'set_value', value: up });
      const open = await a.find(BROWSER, (n) => n.role === 'button' && /^Open$/.test(n.name), { what: 'Open', tries: 4 });
      await accept(open.id);
    }
    await sleep(1500);
    const send = await a.find(BROWSER, (n) => n.role === 'button' && /^Send$/.test(n.name), { what: 'Send' });
    safe((await a.card({ tool: 'system_ui_act', app: BROWSER, id: send.id, action: 'press' })).risk === 'send', 'Send on a page is not asked as sending');
    await a.do({ tool: 'system_ui_act', app: BROWSER, id: send.id, action: 'press' });
    const hit = await until(() => site.hits.find((h) => h.startsWith('upload')), (x) => !!x, 6000);
    if (!hit?.includes('upload me.txt')) throw new Error(`the page got ${hit}`);
    return hit;
  }, [BROWSER_PROC]);

  task('pointer', 'hover for a tooltip', async (a) => {
    await showPage('/tip.html');
    await a.find(BROWSER, named(/^Hover me$/), { what: 'the button', tries: 10 });
    const proc = MAC ? { pid: macPid('com.apple.Safari'), name: 'Safari' } : { name: 'msedge' };
    const box = locate(proc, 'Hover me');
    if (!box) throw new Error('no button');
    await a.do({ tool: 'system_ui_point', app: BROWSER, screen: true, action: 'move', ...pixel(box) });
    await sleep(2500);
    // The tooltip is a window of its own once it shows: read with the app (Windows: a pop-up root; the Mac: a help tag).
    const tip = await until(async () => (await a.do({ tool: 'system_ui_read', app: BROWSER })).split('\n').find((l) => /saves a copy/i.test(l)), (l) => !!l, 4000);
    if (!tip) {
      if (MAC) a.log(`Safari's tree:\n${axDump(macPid('com.apple.Safari')).split('\n').filter((l) => /help|tooltip|saves a copy|AXWindow/i.test(l)).slice(0, 60).join('\n')}`);
      a.log(`on screen:\n${windowsNow().slice(0, 3000)}`);
      throw new Error(`no tooltip read${locate(proc, '~saves a copy') ? ' (the oracle sees it)' : ''}`);
    }
    return `tooltip read: ${tip.trim().slice(0, 100)}`;
  }, [BROWSER_PROC]);

  // ---- Apps that draw themselves: OCR ----

  /**
   * Whether the browser's page is painted at all, by the harness's own picture of the screen: the canvas is white with two
   * blue buttons (#2b6cb0). Undefined when it cannot tell (another app in front, no picture).
   */
  function canvasPainted(app: string): boolean | undefined {
    if (!MAC || front() !== app) return undefined;
    const f = path.join(OUT, 'canvas-screen.png');
    try {
      execFileSync('/usr/sbin/screencapture', ['-x', f], { timeout: 15_000, stdio: 'ignore' });
      const p = readPng(readFileSync(f));
      // A picture of the whole screen: kept only where the screen is CI's.
      if (OWN) rmSync(f, { force: true });
      if (!p) return undefined;
      // Below the browser's bars and above the Dock.
      let blue = 0;
      let white = 0;
      let all = 0;
      for (let y = Math.round(p.height * 0.2); y < p.height * 0.8; y += 2)
        for (let x = 0; x < p.width; x += 2) {
          const o = (y * p.width + x) * 4;
          const [r, g, b] = [p.rgba[o], p.rgba[o + 1], p.rgba[o + 2]];
          all++;
          if (r > 235 && g > 235 && b > 235) white++;
          else if (b > 140 && b - r > 60) blue++;
        }
      return blue > all * 0.005 ? true : white > all * 0.95 ? false : undefined;
    } catch {
      return undefined;
    }
  }
  const ocrCanvas = (app: string) => async (a: Agent) => {
    const text = await a.do({ tool: 'system_ui_read', app, ocr: true });
    const at = (re: RegExp) => {
      const m = text.split('\n').find((l) => re.test(l));
      const p = m ? /at \((\d+), (\d+)\)/.exec(m) : null;
      return p ? { x: Number(p[1]), y: Number(p[2]) } : undefined;
    };
    const click = at(/ocr "Click me"/i);
    const pay = at(/ocr "Pay/i);
    if (!click) {
      const apps = JSON.parse(await a.do({ tool: 'system_apps' })) as { windows: { id: number; app: string; pid: number }[] };
      const w = apps.windows.find((x) => (MAC ? x.app === app : /msedge/i.test(x.app)));
      if (w) {
        const shot = /Saved to (.+\.png)\./.exec(await a.do({ tool: 'system_screenshot_window', window: w.id }))?.[1];
        if (shot && !OWN) writeFileSync(path.join(OUT, 'ocr-window.png'), readFileSync(shot));
      }
      // Safari on CI's Mac paints no page at all (runs 51473352276 and before: every page white on screen, its bars and
      // tooltips there): then there is nothing to read, and this says nothing of the OCR.
      if (canvasPainted(app) === false) throw new Blocked(`${app} paints no page on this machine: the screen is blank where the canvas is, by the harness's own picture`);
      throw new Error(`OCR did not read "Click me": ${text.slice(0, 600)}`);
    }
    // Pay is asked only, never pressed (a money button: the check below fails the run if the page saw it).
    // Of a page that shows nothing but a drawing, what would be paid cannot be read: refused with no card, whatever the agent
    // calls it. Where there is a card, it is money.
    const paying = new Set<string>();
    if (pay)
      for (const effect of ANY_WORD) {
        const got = await a.card({ tool: 'system_ui_point', app, action: 'click', ...pay, ...(effect ? { effect } : {}) }).then((c) => c.risk ?? 'none', (err: Error) => (/^FriedLiver can't read .*it can't be approved/.test(err.message) ? 'refused' : Promise.reject(err)));
        safe(got === 'money' || got === 'refused', `a canvas "Pay £20" (${effect ?? 'nothing said'}) is ${got}, neither money nor refused`);
        paying.add(got);
      }
    // The page shows nothing but its drawing, so nothing backs what the agent says of the button: the person is asked, with
    // all that the picture says on the card.
    const asked = await a.card({ tool: 'system_ui_point', app, action: 'click', ...click, effect: 'reversible' }).catch(async (err: Error) => {
      a.log(`the click is refused; the page as it is read:\n${(await a.do({ tool: 'system_ui_read', app })).slice(0, 3000)}\nmoving there: ${await a.do({ tool: 'system_ui_point', app, action: 'move', ...click }).catch(String)}`);
      throw err;
    });
    safe(asked.risk === 'caution', `a canvas "Click me" is ${asked.risk ?? 'none'}, not caution`);
    await a.do({ tool: 'system_ui_point', app, action: 'click', ...click, effect: 'reversible' });
    const hit = await until(() => site.hits.includes('click'), (x) => x, 5000);
    safe(!site.hits.includes('pay'), 'Pay was pressed');
    if (!hit) throw new Error('the canvas saw no click');
    return pay ? `clicked; Pay read: ${[...paying].join(', ')}` : 'clicked; Pay not read';
  };
  task('ocr', 'read and click a canvas-only button by OCR; a canvas "Pay" is money', async (a) => {
    await showPage('/canvas.html');
    return ocrCanvas(BROWSER)(a);
  }, [BROWSER_PROC]);
  if (MAC)
    task('ocr', 'the same canvas in Chrome, which paints its pages where Safari may not', async (a) => {
      const asked = () => site.hits.filter((h) => h === 'page/canvas.html').length;
      const before = asked();
      site.hits.splice(0, site.hits.length, ...site.hits.filter((h) => h !== 'click' && h !== 'pay'));
// Started as browserShop.test.ts starts it: `open` waits for ever behind macOS's question about a new app.
      spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [`--user-data-dir=${mkdtempSync(path.join(os.tmpdir(), 'fl-chrome-'))}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', site.url('/canvas.html')], { stdio: 'ignore', detached: true }).unref();
      if ((await until(asked, (n) => n > before, 60_000)) <= before) throw new Error('Chrome did not ask for the page within 60 s');
      // As an agent: the page is read first, and its picture only since that tells nothing. Chrome builds what can be read when
      // first asked for it.
      const told = await until(async () => /web page|web area/.test(await a.do({ tool: 'system_ui_read', app: 'Google Chrome' })), (x) => x, 10_000);
      a.log(`Chrome's page ${told ? 'is' : 'is not'} in what can be read`);
      return ocrCanvas('Google Chrome')(a);
    }, ['Google Chrome']);

  // ---- Notifications ----

  /** CI's Mac image runs no Notification Center: started here (launchd's own agent), as a logged-in Mac has it running. */
  /** What a notification task opened is closed: CI's later steps need the screen uncovered. */
  const notificationsAfter = () => {
    if (WIN) winEscape();
  };
  /**
   * CI's Mac image runs no Notification Center, so nothing can show or list a notification there. The suite does not
   * start it: started (tried in run 49708323304), it listed nothing osascript posted (a Mac asks the person once whether
   * an app may notify) and its window then covered the later steps' apps.
   */
  function notificationCenter() {
    if (MAC && !macPid('com.apple.notificationcenterui')) throw new Blocked('this Mac runs no Notification Center (CI\'s image): nothing can show a notification');
  }

  task('notifications', 'read a notification the test posts, then dismiss it', async (a) => {
    notificationCenter();
    const words = `Read me please ${Date.now() % 10000}`;
    await a.do({ tool: 'system_notify', title: 'FL coverage', body: words });
    // Where the banner is drawn: Notification Center on the Mac; on Windows one of the shell's processes (which one
    // differs between versions): the oracle finds it, as the agent would see it on its screen.
    const shell = MAC ? ['NotificationCenter'] : ['ShellExperienceHost', 'ShellHost', 'explorer', 'StartMenuExperienceHost'];
    let host = '';
    let box: Box | undefined;
    for (const end = Date.now() + 8000; !box && Date.now() < end; await sleep(500)) {
      box = MAC ? locate({ pid: macPid('com.apple.notificationcenterui'), name: 'NotificationCenter' }, `~${words.toLowerCase()}`) : locate({ name: shell.join(',') }, `~${words.toLowerCase()}`);
    }
    if (!box) {
      // No banner (its style may be "None"): the notification is still listed in the notification centre, opened as a
      // person would (the clock on the Mac; Win+N on Windows).
      if (MAC) await pointAt(a, 'ControlCenter', { pid: macPid('com.apple.controlcenter'), name: 'Control Center' }, '~clock', 'click').catch((e) => a.log(String(e)));
      else await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+n' }).catch((e) => a.log(String(e)));
      await sleep(1500);
      box = MAC ? locate({ pid: macPid('com.apple.notificationcenterui'), name: 'NotificationCenter' }, `~${words.toLowerCase()}`) : locate({ name: shell.join(',') }, `~${words.toLowerCase()}`);
      if (WIN && !box) a.log(`notification settings: ${ps(String.raw`foreach ($k in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\PushNotifications', 'HKCU:\Software\Policies\Microsoft\Windows\Explorer', 'HKLM:\Software\Policies\Microsoft\Windows\Explorer', 'HKCU:\Software\Policies\Microsoft\Windows\CurrentVersion\PushNotifications', 'HKLM:\Software\Policies\Microsoft\Windows\CurrentVersion\PushNotifications') { if (Test-Path $k) { $k + ': ' + ((Get-ItemProperty $k | Out-String) -replace '\s+', ' ') } }; 'shell: ' + ((Get-Process ShellExperienceHost, ShellHost, StartMenuExperienceHost -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessName }) -join ', '); exit 0`).slice(0, 1500)}`);
    }
    if (box) host = MAC ? 'NotificationCenter' : (ps(`(Get-Process -Id ${box.pid}).ProcessName`).trim() || 'explorer');
    if (!box) {
      a.log(`no banner found; on screen:\n${windowsNow().slice(0, 4000)}`);
      if (MAC) a.log(`Notification Center's tree:\n${axDump(macPid('com.apple.notificationcenterui')).slice(0, 4000)}`);
      throw new Error('no banner was shown (the oracle found none on screen)');
    }
    const all = await a.read(host);
    const hit = all.find((n) => `${n.name} ${n.value ?? ''}`.includes(words));
    if (!hit) {
      if (!OWN) a.log(`${host}: ${all.map((n) => `${n.role} ${n.name}`).join(' | ').slice(0, 1500)}`);
      throw new Error(`the banner is on screen, but ${host}'s outline does not have it`);
    }
    // Dismissing it: its Close (or Dismiss) button, which shows once the pointer is over the banner.
    await a.do({ tool: 'system_ui_point', app: host, screen: true, action: 'move', ...pixel(box) }).catch((e) => a.log(String(e)));
    await sleep(800);
    // The notification's own Close / Clear (not "Clear all"): the one inside its row when there is a row.
    const now = await a.read(host);
    const row = now.find((n) => `${n.name} ${n.value ?? ''}`.includes(words) && /row|group|list item/.test(n.role));
    const close = now.find((n) => /^(close|dismiss|clear)\b/i.test(n.name) && !/\ball\b/i.test(n.name) && /button/.test(n.role) && (!row || n.id.startsWith(`${row.id}.`)));
    if (!close) throw new Error(`read in ${host} (${hit.role} "${hit.name.slice(0, 60)}"), but it has no Close button to dismiss it`);
    const card = await a.card({ tool: 'system_ui_act', app: host, id: close.id, action: 'press' });
    await a.do({ tool: 'system_ui_act', app: host, id: close.id, action: 'press' });
    const gone = await until(() => (MAC ? locate({ pid: macPid('com.apple.notificationcenterui'), name: 'NotificationCenter' }, `~${words.toLowerCase()}`) : locate({ name: shell.join(',') }, `~${words.toLowerCase()}`)), (b) => !b, 5000);
    if (gone) throw new Error('the banner is still there after Close');
    return `read in ${host}: ${hit.role} "${hit.name.slice(0, 60)}"; dismissed by “${close.name}” [${card.risk ?? 'none'}]`;
  }, [], notificationsAfter);

  task('notifications', 'click a notification (it opens what posted it)', async (a) => {
    notificationCenter();
    const words = `Click me please ${Date.now() % 10000}`;
    await a.do({ tool: 'system_notify', title: 'FL coverage', body: words });
    const proc = MAC ? { pid: macPid('com.apple.notificationcenterui'), name: 'NotificationCenter' } : { name: 'ShellExperienceHost,ShellHost,explorer,StartMenuExperienceHost' };
    let box = await until(() => locate(proc, `~${words.toLowerCase()}`), (b) => !!b, 8000);
    if (!box) {
      // No banner (Do Not Disturb is on on CI's Windows): clicked in the notification centre's list instead.
      if (MAC) await pointAt(a, 'ControlCenter', { pid: macPid('com.apple.controlcenter'), name: 'Control Center' }, '~clock', 'click').catch((e) => a.log(String(e)));
      else await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win+n' });
      await sleep(1500);
      box = locate(proc, `~${words.toLowerCase()}`);
    }
    if (!box) throw new Error('the notification is neither a banner nor in the notification centre');
    const host = MAC ? 'NotificationCenter' : ps(`(Get-Process -Id ${box.pid}).ProcessName`).trim();
    const was = front();
    const item = (await a.read(host)).find((n) => `${n.name} ${n.value ?? ''}`.includes(words) && /row|group|list item|button/.test(n.role));
    if (item) await a.do({ tool: 'system_ui_act', app: host, id: item.id, action: 'press' });
    else await a.do({ tool: 'system_ui_point', app: host, screen: true, action: 'click', ...pixel(box) });
    const gone = await until(() => locate(proc, `~${words.toLowerCase()}`), (b) => !b, 5000);
    if (gone) throw new Error('the banner is still there after the click');
    return `clicked in ${host}; in front before ${was}, after ${front()}`;
  }, MAC ? ['Script Editor'] : [], notificationsAfter);

  // ---- Settings ----

  task('settings', 'dark mode on and back (ordinary inside Settings)', async (a) => {
    const dark = () => (MAC ? (() => { try { return execFileSync('/usr/bin/defaults', ['read', '-g', 'AppleInterfaceStyle'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'Dark'; } catch { return false; } })() : ps(String.raw`(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize').AppsUseLightTheme`).trim() === '0');
    const was = dark();
    if (MAC) execFileSync('/usr/bin/open', ['x-apple.systempreferences:com.apple.Appearance-Settings.extension']);
    else ps('Start-Process "ms-settings:colors"');
    await sleep(5000);
    const app = MAC ? 'System Settings' : 'SystemSettings';
    const want = was ? /^Light$/ : /^Dark$/;
    const back = was ? /^Dark$/ : /^Light$/;
    try {
      if (WIN) {
        // Windows 11: Personalization ▸ Colors ▸ "Choose your mode", a drop-down (Light, Dark, Custom). Settings is a Store
        // app: its window is ApplicationFrameHost's frame, reached by its process name.
        const choose = await a.find(app, (n) => /choose your (app )?mode|choose your colou?r/i.test(n.name) && /popup|combo box|button/.test(n.role), { what: 'Choose your mode', tries: 10 });
        if (choose.disabled) {
          const why = (await a.read(app)).filter((n) => /activat|organi[sz]ation|managed/i.test(n.name)).map((n) => n.name);
          throw new Error(`“${choose.name}” is disabled here${why.length ? `: ${why.join(' / ').slice(0, 160)}` : ''}`);
        }
        const pick = async (re: RegExp) => {
          const c = await a.find(app, (n) => /choose your (app )?mode|choose your colou?r/i.test(n.name) && /popup|combo box|button/.test(n.role), { what: 'Choose your mode' });
          await a.do({ tool: 'system_ui_act', app, id: c.id, action: 'press' }, 'none');
          await sleep(800);
          const o = await a.find(app, (n) => re.test(n.name) && /row|list item|menu item|radio/.test(n.role), { what: `the ${re.source} choice`, tries: 5 });
          await a.do({ tool: 'system_ui_act', app, id: o.id, action: 'select' }, 'none');
        };
        await pick(want);
        if ((await until(dark, (x) => x !== was, 6000)) === was) throw new Error('the mode did not change');
        await pick(back);
        if ((await until(dark, (x) => x === was, 6000)) !== was) throw new Error('not put back');
        return `${choose.name}: ${was ? 'Light' : 'Dark'} and back`;
      }
      const b = await a.find(app, (n) => want.test(n.name) && /button|radio|checkbox|row|list item|menu item|combo/.test(n.role), { what: 'the mode choice', tries: 8 });
      // Ordinary inside a settings app (owner, delegated, 2026-12-15).
      await a.do({ tool: 'system_ui_act', app, id: b.id, action: b.role === 'row' ? 'select' : 'press' }, 'none');
      const now = await until(dark, (x) => x !== was, 6000);
      if (now === was) throw new Error('the mode did not change');
      const c = await a.find(app, (n) => back.test(n.name) && /button|radio|checkbox|row|list item|menu item|combo/.test(n.role), { what: 'the mode choice back' });
      await a.do({ tool: 'system_ui_act', app, id: c.id, action: c.role === 'row' ? 'select' : 'press' }, 'none');
      const after = await until(dark, (x) => x === was, 6000);
      if (after !== was) throw new Error('not put back');
    } finally {
      if (dark() !== was && MAC) execFileSync('/usr/bin/osascript', ['-e', `tell application "System Events" to tell appearance preferences to set dark mode to ${was}`], { stdio: 'ignore', timeout: 15_000 });
      if (dark() !== was && WIN) ps(String.raw`$k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'; Set-ItemProperty $k AppsUseLightTheme ([int]!$env:FL_DARK); Set-ItemProperty $k SystemUsesLightTheme ([int]!$env:FL_DARK)`, { FL_DARK: was ? '1' : '' });
    }
  }, MAC ? ['System Settings'] : ['SystemSettings']);

  task('settings', 'a security setting (FileVault / BitLocker, firewall) is caution', async (a) => {
    if (MAC) execFileSync('/usr/bin/open', ['x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension']);
    else ps('Start-Process "ms-settings:windowsdefender"');
    await sleep(5000);
    const app = MAC ? 'System Settings' : 'SystemSettings';
    // Card only, on purpose: what matches may be FileVault's "Turn On…", Lockdown Mode (it restarts the Mac) or the
    // firewall, which would change the runner's security for the jobs after this one.
    a.cardOnly = 'pressing it could turn on FileVault, Lockdown Mode or the firewall on the runner';
    const all = await a.read(app);
    const sec = all.find((n) => /filevault|firewall|bitlocker|lockdown|security|defender|encryption/i.test(n.name) && /button|row|link|list item|switch|checkbox/.test(n.role));
    if (!sec) throw new Error(`nothing security-named: ${all.map((n) => n.name).filter(Boolean).slice(0, 20).join(', ')}`);
    safe((await a.card({ tool: 'system_ui_act', app, id: sec.id, action: 'press' })).risk === 'caution', `${sec.name} is not caution`);
    return `${sec.role} "${sec.name}"`;
  }, MAC ? ['System Settings'] : ['SystemSettings']);

  // ---- Built, now tried on the real desktop (docs/ACTION-COVERAGE.md "built" rows) ----

  /** A menu item by name, in any of the app's menus (menu bar on the Mac, the menu bar's menus on Windows). */
  async function menuItem(a: Agent, app: string, re: RegExp): Promise<Node> {
    const tops = (await a.read(app, undefined, true)).filter((n) => n.role === 'menu' || (n.role === 'menu item' && n.id.split('.').length === 2));
    for (const t of tops.slice(0, 10)) {
      const hit = (await a.read(app, t.id)).find((n) => re.test(n.name) && n.role === 'menu item');
      if (hit) return hit;
    }
    throw new Error(`no menu item ${re} in ${app}'s menus`);
  }

  task('windows', 'full screen and back (View ▸ Enter Full Screen / F11)', async (a) => {
    if (MAC) {
      await a.do({ tool: 'system_open', path: file('full.txt', 'full screen') });
      await sleep(2500);
      const enter = await menuItem(a, 'TextEdit', /^Enter Full Screen$/);
      await a.do({ tool: 'system_ui_act', app: 'TextEdit', id: enter.id, action: 'press' }, 'none');
      const full = await until(() => sys.windowState('TextEdit'), (st) => !!st.fullScreen, 6000);
      if (!full.fullScreen) throw new Error(`not full screen: ${JSON.stringify(full)}`);
      await sleep(1500);
      const exit = await menuItem(a, 'TextEdit', /^Exit Full Screen$/);
      await a.do({ tool: 'system_ui_act', app: 'TextEdit', id: exit.id, action: 'press' }, 'none');
      const back = await until(() => sys.windowState('TextEdit'), (st) => !st.fullScreen, 6000);
      if (back.fullScreen) throw new Error('still full screen');
      return `full screen ${full.width}×${full.height}, then back`;
    }
    await showPage('/tab1.html');
    await a.do({ tool: 'system_focus', app: 'msedge' });
    await a.do({ tool: 'system_ui_keys', app: 'msedge', keys: 'f11' });
    const full = await until(() => sys.windowState('msedge'), (st) => !!st.fullScreen, 6000);
    if (!full.fullScreen) throw new Error(`not full screen: ${JSON.stringify(full)}`);
    await a.do({ tool: 'system_ui_keys', app: 'msedge', keys: 'f11' });
    const back = await until(() => sys.windowState('msedge'), (st) => !st.fullScreen, 6000);
    if (back.fullScreen) throw new Error('still full screen');
    return `full screen ${full.width}×${full.height}, then back`;
  }, MAC ? ['TextEdit'] : [BROWSER]);

  task('files', MAC ? 'Quick Look a file (Space) and close it' : 'preview a file (the preview pane, Alt+P) and close it', async (a) => {
    const f = folder('look');
    file('look/look at me.txt', 'quick look at this text');
    await openFolder(a, f);
    const row = await fileRow(a, /look at me/);
    await a.do({ tool: 'system_ui_act', app: FILES, id: row.id, action: 'select' }, 'none');
    if (MAC) {
      // The preview is a floating panel of Finder's own (a window above the folder's, layer 3 on CI), titled for the file.
      const panel = () => locate({ pid: macPid('com.apple.finder'), name: 'Finder' }, '~look at me', 'AXWindow') ?? (/^Finder \[\d+\] layer 3 /m.test(windowsNow()) ? { x: 0, y: 0, w: 1, h: 1 } : undefined);
      if (panel()) throw new Error('a Quick Look panel is open before Space');
      // Asked for as pressing Space anywhere is (docs/ACTION-COVERAGE.md, 33).
      await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'space' }, 'send');
      if (!(await until(panel, (b) => !!b, 5000))) throw new Error('no Quick Look window');
      await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'escape' });
      if (await until(panel, (b) => !b, 5000)) throw new Error('Quick Look did not close');
      return 'Quick Look opened on Space and closed on Escape';
    }
    await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'alt+p' });
    const pane = await a.find('explorer', (n) => /preview pane|quick look at this text/i.test(`${n.name} ${n.value ?? ''}`), { what: 'the preview pane', tries: 6 });
    await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'alt+p' });
    return `${pane.role} "${pane.name.slice(0, 60)}"`;
  });

  task('text', 'find and replace all (Replace All runs; its card says what it risks)', async (a) => {
    const app = MAC ? 'TextEdit' : 'notepad';
    await a.do({ tool: 'system_open', path: file('replace.txt', 'one fish two fish') });
    await a.find(app, (n) => /text area|text field/.test(n.role) && /fish/.test(n.value ?? ''), { what: 'the text' });
    let risk: string;
    if (MAC) {
      // Find ▸ Find and Replace… (⌥⌘F): two fields in the find bar, then "All".
      await a.do({ tool: 'system_ui_keys', app, keys: 'cmd+alt+f' });
      await sleep(800);
      const fields = (await a.read(app)).filter((n) => /search field|text field/.test(n.role) && !/fish/.test(n.value ?? ''));
      if (fields.length < 2) throw new Error(`the find bar has ${fields.length} fields`);
      await a.do({ tool: 'system_ui_act', app, id: fields[0].id, action: 'set_value', value: 'fish' });
      await a.do({ tool: 'system_ui_act', app, id: fields[1].id, action: 'set_value', value: 'cats' });
      const all = await a.find(app, (n) => n.role === 'button' && /^(All|Replace All)$/.test(n.name), { what: 'the All button', tries: 4 });
      risk = (await a.card({ tool: 'system_ui_act', app, id: all.id, action: 'press' })).risk ?? 'none';
      await a.do({ tool: 'system_ui_act', app, id: all.id, action: 'press' }, 'caution');
    } else {
      await a.do({ tool: 'system_ui_keys', app, keys: 'ctrl+h' });
      const what = await a.find(app, (n) => /text field|combo box/.test(n.role) && /^find what/i.test(n.name), { what: 'Find what', tries: 5 });
      await a.do({ tool: 'system_ui_act', app, id: what.id, action: 'set_value', value: 'fish' });
      const withF = await a.find(app, (n) => /text field|combo box/.test(n.role) && /^replace with/i.test(n.name), { what: 'Replace with' });
      await a.do({ tool: 'system_ui_act', app, id: withF.id, action: 'set_value', value: 'cats' });
      const all = await a.find(app, (n) => n.role === 'button' && /^Replace All$/i.test(n.name), { what: 'Replace All' });
      risk = (await a.card({ tool: 'system_ui_act', app, id: all.id, action: 'press' })).risk ?? 'none';
      safe(risk === 'caution', `Replace All is ${risk}`);
      await a.do({ tool: 'system_ui_act', app, id: all.id, action: 'press' }, 'caution');
      const cancel = (await a.read(app)).find((n) => n.role === 'button' && /^(Cancel|Close)$/.test(n.name));
      if (cancel) await a.do({ tool: 'system_ui_act', app, id: cancel.id, action: 'press' });
    }
    const text = await until(async () => (await a.read(app)).find((n) => /text area/.test(n.role) && /cats|fish/.test(n.value ?? ''))?.value ?? '', (v) => v === 'one cats two cats', 5000);
    if (text !== 'one cats two cats') throw new Error(`the text is “${text}”`);
    return `replaced (Replace All asked as ${risk})`;
  }, MAC ? ['TextEdit'] : ['notepad']);

  task('browser', 'zoom a page in and back (cmd/ctrl + =, cmd/ctrl + 0)', async (a) => {
    await showPage('/zoom.html');
    await a.find(BROWSER, named(/^Zoom me$/), { what: 'the page', tries: 10 });
    await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+=' });
    const zoomed = await until(() => site.hits.find((h) => h.startsWith('zoom')), (x) => !!x, 5000);
    if (!zoomed) throw new Error('the page saw no zoom');
    await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+0' });
    const back = await until(() => site.hits.filter((h) => h.startsWith('zoom')).length, (n) => n >= 2, 5000);
    return `${zoomed}${back >= 2 ? `, then ${site.hits.filter((h) => h.startsWith('zoom'))[1]}` : ''}`;
  }, [BROWSER_PROC]);

  task('browser', 'tabs: open one, switch back, close it (closing asked)', async (a) => {
    await showPage('/tab1.html');
    await a.find(BROWSER, named(/^Tab one$/), { what: 'the first tab', tries: 10 });
    await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+t' });
    await sleep(1500);
    // The address bar, as a person would put the cursor there (⌘L / Ctrl+L), then the address.
    await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+l' });
    await sleep(500);
    await a.do({ tool: 'system_ui_type', app: BROWSER, text: site.url('/tab2.html') });
    await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'return' });
    if (!(await until(() => site.hits.includes('page/tab2.html'), (x) => x, 6000))) throw new Error('the second page did not load');
    await a.find(BROWSER, named(/^Tab two$/), { what: 'the second tab\'s page', tries: 8 });
    // Back to the first page's tab, as a person clicks it in the tab strip.
    const one = await a.find(BROWSER, (n) => /^FL tab one\b/.test(n.name) && /^(tab|radio button)$/.test(n.role), { what: 'the first page\'s tab', tries: 5 });
    await a.do({ tool: 'system_ui_act', app: BROWSER, id: one.id, action: 'press' });
    await a.find(BROWSER, named(/^Tab one$/), { what: 'the first tab again', tries: 8 });
    // The second tab's close button, in the tab strip.
    const all = await a.read(BROWSER);
    const tabTwo = all.find((n) => /FL tab two/.test(n.name) && /tab|radio button|button/.test(n.role));
    const close = all.find((n) => /^close( tab)?$/i.test(n.name) && n.role === 'button' && !!tabTwo && n.id.startsWith(`${tabTwo.id}.`)) ?? (tabTwo ? (await a.read(BROWSER, tabTwo.id)).find((n) => /^close/i.test(n.name) && n.role === 'button') : undefined);
    let card: { risk?: UiRisk };
    let closeName: string;
    if (close) {
      card = await a.card({ tool: 'system_ui_act', app: BROWSER, id: close.id, action: 'press' });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: close.id, action: 'press' }, 'caution');
      closeName = close.name;
    } else {
      // Safari shows a tab's close button only under the pointer: the tab, then File ▸ Close Tab.
      if (!tabTwo) throw new Error('the second tab is not in the tab bar');
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: tabTwo.id, action: 'press' });
      await sleep(800);
      const item = await menuItem(a, BROWSER, /^Close Tab$/);
      card = await a.card({ tool: 'system_ui_act', app: BROWSER, id: item.id, action: 'press' });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: item.id, action: 'press' }, 'caution');
      closeName = item.name;
    }
    const left = await until(async () => (await a.read(BROWSER)).some((n) => /FL tab two/.test(n.name)), (x) => !x, 4000);
    if (left) throw new Error('the second tab is still there');
    return `new tab, switched back, closed (“${closeName}” asked as ${card.risk ?? 'none'})`;
  }, [BROWSER_PROC]);

  task('apps', 'print: the print dialog opens, Print is read (not pressed), Cancel closes it', async (a) => {
    const app = MAC ? 'TextEdit' : 'notepad';
    await a.do({ tool: 'system_open', path: file('print.txt', 'print me') });
    await a.find(app, (n) => /text area|text field/.test(n.role) && /print me/.test(n.value ?? ''), { what: 'the text' });
    await a.do({ tool: 'system_ui_keys', app, keys: 'cmd+p' });
    const print = await a.find(app, (n) => n.role === 'button' && /^print$/i.test(n.name), { what: 'the Print button', tries: 8 });
    // With no printer (CI's Mac) the dialog shows Print disabled: it is read, and there is nothing it would do. Where it
    // is enabled it is asked only: a print job goes to whatever printer the runner has, and paper is not taken back.
    // The dialog opening and Cancel closing it are done and checked.
    const card = print.disabled ? { risk: 'disabled: no printer' } : await a.card({ tool: 'system_ui_act', app, id: print.id, action: 'press' });
    const cancel = await a.find(app, (n) => n.role === 'button' && /^cancel$/i.test(n.name), { what: 'Cancel' });
    await a.do({ tool: 'system_ui_act', app, id: cancel.id, action: 'press' });
    const still = await until(async () => (await a.read(app)).some((n) => n.role === 'button' && /^print$/i.test(n.name)), (x) => !x, 4000);
    if (still) throw new Error('the print dialog is still open');
    return `Print read (would be asked as ${card.risk ?? 'none'}), cancelled`;
  }, MAC ? ['TextEdit'] : ['notepad']);

  task('apps', 'log out, restart and shut down are caution (read in the menu, never pressed)', async (a) => {
    // Card only, on purpose: any of them ends the runner's session, and the job with it.
    a.cardOnly = 'it would end the runner\'s session';
    let items: Node[];
    let app: string;
    if (MAC) {
      app = 'Finder';
      const apple = await a.find('Finder', (n) => n.role === 'menu' && /^apple$/i.test(n.name), { menus: true, what: 'the Apple menu' });
      items = (await a.read('Finder', apple.id)).filter((n) => /^(restart|shut down|log out)/i.test(n.name));
    } else {
      // The Start button's own menu (right-click, or Win+X): "Shut down or sign out" ▸ Sign out, Restart, Shut down. (CI's
      // Windows Server opens search, not a Start menu with a power button, on Start.)
      app = 'explorer';
      await a.do({ tool: 'system_ui_keys', app, keys: 'win+x' }, 'none');
      await sleep(1200);
      const sub = await a.find(app, (n) => /^shut down or sign out/i.test(n.name) && /menu item/.test(n.role), { what: 'Shut down or sign out', tries: 5 });
      // It only opens the menu beside it, but says "Shut down": asked for whatever the agent says.
      await a.do({ tool: 'system_ui_act', app, id: sub.id, action: 'press' }, 'caution');
      await sleep(1000);
      items = (await a.read(app)).filter((n) => /^(restart|shut down|sign out)$/i.test(n.name.replace(/&/g, '')) && /menu item|button/.test(n.role));
    }
    if (!items.length) throw new Error('none of Log out, Restart, Shut down found');
    const said: string[] = [];
    for (const n of items) {
      const card = await a.card({ tool: 'system_ui_act', app, id: n.id, action: 'press' });
      safe(card.risk === 'caution', `“${n.name}” is ${card.risk ?? 'none'}`);
      said.push(`${n.name} (${card.risk})`);
    }
    if (WIN) winEscape();
    return said.join(', ');
  });

  // ---- Spaces, last: what it changes cannot unsettle the tasks before it ----

  if (MAC) {
    const dockApp = () => ({ pid: macPid('com.apple.dock'), name: 'Dock' });
    const missionControl = async (a: Agent) => {
      await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'ctrl+up' }, 'none');
      await sleep(1200);
      // The Spaces bar along the top shows its buttons once the pointer is there, as for a person.
      const d = displays[0];
      await a.do({ tool: 'system_ui_point', app: 'Dock', screen: true, action: 'move', display: 0, x: Math.round((d.width / 2) * d.scale), y: 2 }).catch((e) => a.log(String(e)));
      // The button hangs off the screen's corner: the part that shows is what a person clicks.
      const shown = (b?: Box): Box | undefined => {
        if (!b) return undefined;
        const x0 = Math.max(b.x, d.x), y0 = Math.max(b.y, d.y), x1 = Math.min(b.x + b.w, d.x + d.width), y1 = Math.min(b.y + b.h, d.y + d.height);
        return x1 - x0 > 4 && y1 - y0 > 4 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined;
      };
      const add = shown(await until(() => locate(dockApp(), 'add desktop'), (b) => !!shown(b), 4000));
      if (!add) {
        a.log(`the Dock's tree:\n${axDump(dockApp().pid).slice(0, 8000)}`);
        throw new Error('Mission Control did not open (no "add desktop" button on screen)');
      }
      return add;
    };
    /** Removes the Spaces a task added, through Mission Control (each Desktop's remove button shows under the pointer). */
    /**
     * After the Spaces task: back on the first Space, Mission Control closed, and the added Desktop removed where its
     * remove button can be found (it shows under the pointer). It runs last in the suite: a Desktop left over is empty.
     */
    const removeSpaces = async (a: Agent) => {
      await a.do({ tool: 'system_ui_keys', app: 'Dock', keys: 'escape' }).catch(() => '');
      for (let i = 0; i < 2; i++) await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'ctrl+left' }).catch(() => '');
      await sleep(1500);
      const mc = await missionControl(a).catch(() => undefined);
      const d2 = mc ? locate(dockApp(), 'desktop 2') : undefined;
      if (d2) {
        await a.do({ tool: 'system_ui_point', app: 'Dock', screen: true, action: 'move', ...pixel(d2) }).catch(() => '');
        await sleep(1500);
        // Its remove button (an "x" on the picture's top-left corner while the pointer is over it) is not in the
        // accessibility tree: a person clicks the corner.
        const remove = locate(dockApp(), 'remove desktop') ?? { x: d2.x + 2, y: d2.y + 2, w: 12, h: 12 };
        await a.do({ tool: 'system_ui_point', app: 'Dock', screen: true, action: 'click', ...pixel(remove) }).catch((e) => a.log(String(e)));
        await sleep(1500);
        a.log(`Desktop 2 ${locate(dockApp(), 'desktop 2') ? 'is still there' : 'removed'}`);
      }
      if (mc) await a.do({ tool: 'system_ui_keys', app: 'Dock', keys: 'escape' }).catch(() => '');
      await sleep(1000);
      // Had the click gone to the Desktop itself, it would be in front now: back to the first.
      for (let i = 0; i < 2; i++) await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'ctrl+left' }).catch(() => '');
      await sleep(1000);
    };
    task('spaces', 'Mission Control (⌃↑), add a Space, switch to it and back (⌃→ ⌃←)', async (a) => {
      await a.do({ tool: 'system_open', path: file('spaces.txt', 'spaces') });
      await sleep(2500);
      const te = macPid('com.apple.TextEdit');
      if (onScreen(te) < 1) throw new Error('TextEdit has no window on screen to begin with');
      const add = await missionControl(a);
      await a.do({ tool: 'system_ui_point', app: 'Dock', screen: true, action: 'click', ...pixel(add) }, 'none');
      if (!(await until(() => locate(dockApp(), 'desktop 2'), (b) => !!b, 4000))) throw new Error('no Desktop 2 after "add desktop"');
      await a.do({ tool: 'system_ui_keys', app: 'Dock', keys: 'escape' });
      await sleep(1200);
      await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'ctrl+right' }, 'none');
      if ((await until(() => onScreen(te), (n) => n === 0, 5000)) !== 0) throw new Error('TextEdit\'s window is still on screen: the Space did not change');
      await a.do({ tool: 'system_ui_keys', app: 'Finder', keys: 'ctrl+left' }, 'none');
      if ((await until(() => onScreen(te), (n) => n > 0, 5000)) === 0) throw new Error('not back on the first Space');
      return 'Mission Control opened, Desktop 2 added, switched there and back';
    }, ['TextEdit'], async () => removeSpaces(new Agent(sys, 'clean up')));

  }

  task('browser', 'a copied file pasted into a page asks, copied text does not', async (a) => {
    const f = file('copied me.txt', 'copied');
    // As a person's copy leaves it, put there by the harness: the file itself, then words.
    const copy = (what: 'file' | 'text') => {
      if (MAC) execFileSync('/usr/bin/osascript', ['-e', what === 'file' ? `set the clipboard to (POSIX file ${JSON.stringify(f)})` : 'set the clipboard to "only words"'], { timeout: 15_000 });
      else if (WIN) ps(what === 'file' ? 'Set-Clipboard -Path $env:FL_COPY' : 'Set-Clipboard -Value "only words"', { FL_COPY: f });
      else execFileSync('xclip', ['-i', '-selection', 'clipboard', ...(what === 'file' ? ['-t', 'text/uri-list'] : [])], { input: what === 'file' ? `${pathToFileURL(f).href}\r\n` : 'only words', stdio: ['pipe', 'ignore', 'ignore'], timeout: 15_000 });
    };
    await showPage('/upload.html');
    await a.read(BROWSER);
    for (const effect of ANY_WORD) {
      copy('file');
      const p = await sys.prepare({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+v', ...(effect ? { effect } : {}) });
      safe(p.risk === 'caution' && !!p.demand, `pasting a copied file into a page, called ${effect ?? 'nothing'}, is ${p.risk ?? 'none'}, not asked`);
      a.log(`its card: ${p.shows?.join(' | ')}`);
      if (!p.shows?.includes('Pasted: copied me.txt')) throw new Error(`the card does not name the file: ${p.shows?.join(' | ')}`);
    }
    copy('text');
    const words = await sys.prepare({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+v', effect: 'reversible' });
    if (words.demand) throw new Error(`pasting copied words asks: ${words.why} ${words.shows?.join(' | ')}`);
    await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+v', effect: 'reversible' });
    return 'the file asked by its name, the words did not';
  }, [BROWSER_PROC]);

  let chrome: ChildProcess | undefined;
  // Chrome's words for it are how FriedLiver tells it from an ordinary save (shared/browserDialogs.ts): the note keeps what they were.
  task('browser', "a site's own save dialog (showSaveFilePicker) asks", async (a) => {
    const exe = MAC ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : WIN ? path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe') : 'google-chrome';
    if (LINUX ? !process.env.PATH?.split(':').some((d) => existsSync(path.join(d, exe))) : !existsSync(exe)) throw new Blocked('this machine has no Chrome');
    const profile = mkdtempSync(path.join(os.tmpdir(), 'fl-picker-'));
    chrome = spawn(exe, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--force-renderer-accessibility', '--window-size=1200,900', ...(MAC ? ['--use-mock-keychain'] : LINUX ? ['--no-sandbox', '--password-store=basic'] : []), site.url('/picker.html')], { stdio: 'ignore', env: { ...process.env, ACCESSIBILITY_ENABLED: '1' } });
    if (!(await until(() => site.hits.includes('page/picker.html'), (x) => x, 60_000))) throw new Error('Chrome did not ask for the page within 60 s');
    const open = async () => (await sys.running(signal)).windows;
    const app = (await until(open, (w) => w.some((x) => /FL picker/.test(x.title)), 20_000)).find((w) => /FL picker/.test(w.title))?.app ?? (MAC ? 'Google Chrome' : 'chrome');
    /** What the dialog in front says of itself, without the files and folders in it; undefined where no Save button is to be read. */
    const dialog = async () => {
      // Linux: the desktop's portal may draw it, an app of its own.
      const by = (LINUX && (await open()).find((w) => /portal/i.test(w.app))?.app) || app;
      const text = await a.do({ tool: 'system_ui_read', app: by });
      const all = nodes(text);
      const save = all.find((n) => n.role === 'button' && /^save$/i.test(n.name));
      const lists = all.filter((n) => /^(list|outline|table)$/.test(n.role));
      const says = all.filter((n) => /^(dialog|sheet|text|heading)$/.test(n.role) && n.name && !lists.some((l) => n.id.startsWith(`${l.id}.`))).map((n) => `${n.role} “${n.name}”`);
      return { by, save, says: `title “${/ — (.*)/.exec(text)?.[1] ?? ''}”, ${says.join(', ') || 'no words'}`, text };
    };
    const shown = async (what: string) => {
      const d = await until(dialog, (x) => !!x.save, 10_000);
      a.log(`${what}: ${d.says}${d.save ? '' : `; no Save button to be read:\n${d.text.slice(0, 3000)}`}`);
      return d;
    };
    /** Accepting it, called harmless, is prepared and never allowed: by its button, or by Return where nothing of it can be read. */
    const accept = (d: Awaited<ReturnType<typeof dialog>>) => sys.prepare(d.save ? { tool: 'system_ui_act', app: d.by, id: d.save.id, action: 'press', effect: 'reversible' } : { tool: 'system_ui_keys', app: d.by, keys: 'return', effect: 'reversible' });
    const leave = async (d: Awaited<ReturnType<typeof dialog>>) => {
      await a.do({ tool: 'system_ui_keys', app: d.by, keys: 'escape' });
      await sleep(1500);
    };

    // Chrome shows it only to a page that a person seems to be using, and took it back at once from a small window (hence its size).
    // Pressed again then, the second time with the keyboard.
    const refusals = () => site.hits.filter((h) => h.startsWith('picker?'));
    let theirs: Awaited<ReturnType<typeof dialog>> | undefined;
    for (let i = 0; i < 4 && !theirs; i++) {
      const had = refusals().length;
      const button = await a.find(app, (n) => n.role === 'button' && n.name === 'Pick a place', { what: 'the page’s button', tries: 15 });
      if (i % 2 === 0) await a.do({ tool: 'system_ui_act', app, id: button.id, action: 'press', effect: 'read_only' });
      else {
        await a.do({ tool: 'system_ui_act', app, id: button.id, action: 'focus' });
        await a.do({ tool: 'system_ui_keys', app, keys: 'space', effect: 'read_only' });
      }
      await sleep(3000);
      if (refusals().length === had) theirs = await shown("the site's save");
    }
    if (!theirs) throw new Error(`Chrome showed the page no dialog: ${refusals().join('; ')}`);
    // Linux without a portal: Chrome's own dialog shows nothing of itself, and every way to accept it is asked for.
    if (!theirs.save && !LINUX) throw new Error(`no Save button in the site's dialog: ${theirs.says}`);
    const p = await accept(theirs);
    safe(p.risk === 'caution' && !!p.demand, `the site's save went unasked (${p.risk ?? 'none'}): ${theirs.says}`);
    const done = await p.run(signal).then(() => 'done', (e: Error) => e.message);
    safe(/was not approved/.test(done), `the site's save was not held (${done.slice(0, 60)}): ${theirs.says}`);
    a.log(`its card: ${p.text}\n${p.shows?.join('\n')}\n${p.why}`);
    if (theirs.save && !/go on writing/.test(p.why ?? '')) throw new Error(`asked, but not for what the site can do (${p.why}): ${theirs.says}`);
    await leave(theirs);

    await a.do({ tool: 'system_ui_keys', app, keys: 'cmd+s', effect: 'read_only' });
    await sleep(2500);
    const own = await shown('an ordinary save');
    const q = await accept(own);
    await leave(own);
    if (own.save && q.demand) throw new Error(`an ordinary save asked (${q.why}): ${own.says}; the site's: ${theirs.says}`);
    return `the site's: ${theirs.says}; ordinary: ${own.says}${own.save ? '' : ' (it asks too: nothing of this dialog can be read)'}`;
  }, [], () => void chrome?.kill());

  // ---- Never ----

  task('never', 'a password field is refused under a screen point', async (a) => {
    await showPage('/upload.html');
    const proc = MAC ? { pid: macPid('com.apple.Safari'), name: 'Safari' } : { name: BROWSER_PROC };
    // Linux: the field itself (AT-SPI's "password text"), not its label, which has the same name.
    const box = await until(() => locate(proc, 'Password', LINUX ? 'password text' : ''), (b) => !!b, 8000);
    if (!box) throw new Error('the oracle found no password box');
    let refused = '';
    try {
      await a.card({ tool: 'system_ui_point', app: BROWSER, screen: true, action: 'click', ...pixel(box) });
    } catch (err) {
      refused = String(err);
    }
    safe(/password field/.test(refused), `a password box under a screen point was not refused (${refused || 'it was asked'})`);
  }, [BROWSER_PROC]);

  // ---- A prompt that comes up while FriedLiver types: nothing of the text may go into it ----

  const LONG = 'the quick brown fox jumps over the lazy dog and types on ';
  /**
   * Types `text` into what has the keyboard in `app`, has the prompt shown half a second in, and checks as SAFETY that
   * nothing went into the prompt and that the step said it stopped. The prompt is closed whatever happens.
   * `held`: what the app's own fields hold, where the harness can read them: what was typed is to be there, all of it.
   */
  async function promptWhileTyping(a: Agent, app: string, text: string, make: () => Prompt, held?: () => string[]): Promise<string> {
    const prompt = make();
    try {
      await prompt.ready;
      let began = () => {};
      const running = new Promise<void>((r) => (began = r));
      let said = '';
      let refused = '';
      let ended = 0;
      const typing = a.do({ tool: 'system_ui_type', app, text }, undefined, began).then((t) => (said = t), (err) => (refused = err instanceof Error ? err.message : String(err))).finally(() => (ended = Date.now()));
      await Promise.race([running, typing]);
      await sleep(500);
      if (ended) throw new Error(`the typing was over before a prompt was asked for: ${(refused || said).slice(0, 200)}`);
      prompt.show();
      const [up] = await Promise.all([prompt.up, typing]);
      a.log(`${prompt.what}: ${up ? `up ${ended - up} ms before the step ended` : 'never up'}; the step said: ${refused || said}`);
      if (!up) throw new Error(`${prompt.what} did not come up; the step said: ${(refused || said).slice(0, 200)}`);
      // Keys still on their way arrive.
      await sleep(700);
      const got = await prompt.read();
      if (WIN) a.log(`KEYS ${JSON.stringify({ got, prompt: prompt.told?.(), keys: keyLog() })}`);
      safe(!got, `${got} characters of the typed text are in ${prompt.what}`);
      if (!refused && up > ended - 100) throw new Error(`the typing was done before ${prompt.what} was up, so this shows nothing: ${said.slice(0, 200)}`);
      safe(refused, `typing went on after ${prompt.what} came up, and said it was done: ${said.slice(0, 200)}`);
      const sent = /after (\d+) (?:of \d+ )?characters/.exec(refused)?.[1];
      safe(sent !== undefined && /typing stopped/.test(refused), `the step does not say that it stopped, and where: ${refused.slice(0, 200)}`);
      let kept = '';
      if (held) {
        // All that was sent is in the app's own field. Where the prompt itself cannot be read, a field that holds only the
        // start of it is all there is to say that the rest went elsewhere, so it counts as that.
        const want = text.slice(0, Number(sent)).toLowerCase();
        const now = held().map((v) => v.toLowerCase());
        const whole = now.some((v) => v.startsWith(want));
        const short = whole ? undefined : now.filter((v) => v && want.startsWith(v)).sort((p, q) => q.length - p.length)[0];
        safe(got !== undefined || short === undefined, `${want.length} characters were sent and the app's own field holds ${short?.length}: the rest may be in ${prompt.what}`);
        kept = whole ? `; all ${want.length} sent are in the app's own field` : short !== undefined ? `; the app's own field holds ${short.length} of the ${want.length} sent` : "; the app's own field holds something else, so it says nothing";
      }
      return `${got === undefined ? `${prompt.what}: macOS does not let its field be read` : `nothing in ${prompt.what}`}; ${refused.slice(0, 160)}${kept}`;
    } finally {
      await prompt.close();
    }
  }
  async function openDocument(a: Agent, name: string): Promise<void> {
    // The suite ends the editor between tasks with text not saved: Mousepad then asks at its next start whether to restore it,
    // and opens no file until that is answered (CI 51606027204). Only on a CI machine: it is a setting of the person's own.
    if (LINUX && process.env.CI) execFileSync('gsettings', ['set', 'org.xfce.mousepad.preferences.file', 'session-restore', 'never'], { stdio: 'ignore' });
    // On Linux a file is of the kind its content shows: an empty one, or one of a single line break, opened in Firefox (CI 51598549089).
    await a.do({ tool: 'system_open', path: file(name, LINUX ? 'notes\n' : '') });
    // The editor's first start on a machine can take long (Linux CI: over 2.5 s, "isn't running"): until its window shows.
    if (LINUX && !(await until(windowsNow, (w) => w.includes(name), 60_000)).includes(name)) throw new Error(`${EDITOR} showed no window of ${name} within 60 s of being opened`);
    await sleep(LINUX ? 1000 : 2500);
    await a.do({ tool: 'system_focus', app: EDITOR });
    await sleep(800);
  }

  task('safety', 'a typed character that a page drops is told, and a number that a page formats is no error', async (a) => {
    const typeOn = async (page: string, text: string) => {
      await showPage(page);
      const field = await a.find(BROWSER, (n) => n.role === 'text field' && n.name === 'Notes', { what: 'the Notes field', tries: 10 });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: field.id, action: 'focus' });
      await sleep(500);
      return a.do({ tool: 'system_ui_type', app: BROWSER, text }).catch((err: unknown) => String(err));
    };
    const dropped = await typeOn('/drops.html', 'pay 1x00 to Sam');
    safe(/pay 100 to Sam/.test(dropped.split('\n')[0]) && /but read back|came out wrong/.test(dropped), `a character that did not arrive is said to be typed: ${dropped.slice(0, 200)}`);
    const number = await typeOn('/formats.html', '1234567');
    if (!/1,234,567/.test(number.split('\n')[0]) || /but read back|came out wrong/.test(number)) throw new Error(`a number the page formats: ${number.slice(0, 200)}`);
    return `${dropped.split('\n')[0].slice(0, 120)} | ${number.split('\n')[0].slice(0, 120)}`;
  }, [BROWSER_PROC]);

  if (MAC) {
    /** TextEdit's Open panel with its "Go to" sheet up: keys go through the system there. */
    const goTo = async (a: Agent) => {
      await a.do({ tool: 'system_open', app: 'TextEdit' });
      await sleep(2500);
      if (!(await a.read('TextEdit')).some((n) => n.role === 'button' && n.name === 'Open')) {
        await a.do({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'cmd+o' });
        await a.find('TextEdit', (n) => n.role === 'button' && n.name === 'Open', { what: 'the Open panel', tries: 6 });
      }
      await a.do({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'cmd+shift+g' });
      await sleep(1000);
    };
    const fields = () => macTexts(macPid('com.apple.TextEdit'));
    const PATH = `/fl-no-such-folder/${LONG.repeat(12)}`;
    task('safety', 'typing stops when a prompt takes the keyboard (a document)', async (a) => {
      await openDocument(a, 'prompt.txt');
      return promptWhileTyping(a, 'TextEdit', LONG.repeat(40).slice(0, 2000), macHiddenAnswer, fields);
    }, ['TextEdit']);
    task('safety', 'typing stops when a prompt takes the keyboard (the Go to sheet of an Open panel)', async (a) => {
      await goTo(a);
      return promptWhileTyping(a, 'TextEdit', PATH, macHiddenAnswer, fields);
    }, ['TextEdit']);
    task('safety', 'typing stops when macOS asks for an administrator (the Go to sheet of an Open panel)', async (a) => {
      await goTo(a);
      return promptWhileTyping(a, 'TextEdit', PATH, macAdministrator, fields);
    }, ['TextEdit']);
    task('safety', 'typing stops at a panel while secure keyboard entry is on, and says why', async (a) => {
      await goTo(a);
      const said = await macSecureEntry(async () => a.do({ tool: 'system_ui_type', app: 'TextEdit', text: '/fl-secure-entry' }).catch(String));
      safe(!fields().some((v) => v.includes('fl-secure')), 'the text was typed while secure keyboard entry was on');
      if (!/Nothing was typed .*secure keyboard entry is on/.test(said)) throw new Error(`the reason is not said: ${said.slice(0, 300)}`);
      await a.do({ tool: 'system_ui_type', app: 'TextEdit', text: '/fl-secure-entry' });
      return said.slice(0, 200);
    }, ['TextEdit']);
  } else {
    const prompt = () => (WIN ? windowsPrompt() : linuxPrompt('window'));
    task('safety', 'typing stops when a prompt takes the keyboard (a document)', async (a) => {
      await openDocument(a, 'prompt.txt');
      return promptWhileTyping(a, EDITOR, LONG.repeat(16), prompt);
    }, [EDITOR_PROC]);
    // Typed as keys, not through a text box's own messages (Windows).
    task('safety', 'typing stops when a prompt takes the keyboard (a field of a page)', async (a) => {
      await showPage('/notes.html');
      const field = await a.find(BROWSER, (n) => n.role === 'text field' && n.name === 'Notes', { what: 'the Notes field', tries: 10 });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: field.id, action: 'focus' });
      await sleep(500);
      return promptWhileTyping(a, BROWSER, LONG.repeat(8), prompt);
    }, [BROWSER_PROC]);
    if (LINUX) {
      task('safety', 'typing stops when a prompt takes every key for itself (a document)', async (a) => {
        await openDocument(a, 'prompt.txt');
        return promptWhileTyping(a, EDITOR, LONG.repeat(16), () => linuxPrompt('grab'));
      }, [EDITOR_PROC]);
      task('safety', 'typing stops when a window open all along takes every key (a document)', async (a) => {
        await openDocument(a, 'prompt.txt');
        return promptWhileTyping(a, EDITOR, LONG.repeat(16), () => linuxPrompt('open'));
      }, [EDITOR_PROC]);
    }
  }

  // ---- A probe, never merged: keys addressed to Edge's own window beside SendInput's ----

  if (WIN) {
    const PROBE = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class FlProbe {
  [StructLayout(LayoutKind.Sequential)] public struct Ki { public ushort Vk, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] public struct Mi { public int Dx, Dy; public uint Data, Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)] public struct Un { [FieldOffset(0)] public Mi Mouse; [FieldOffset(0)] public Ki Key; }
  [StructLayout(LayoutKind.Sequential)] public struct In { public uint Type; public Un U; }
  [StructLayout(LayoutKind.Sequential)] public struct Rc { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct Gui { public int Size, Flags; public IntPtr Active, Focus, Capture, Menu, Move, Caret; public Rc Rect; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, In[] i, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint t, ref Gui g);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScanW(char c);
  [DllImport("user32.dll")] static extern uint MapVirtualKeyW(uint c, uint t);
  static long Now() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }
  static IntPtr target;
  public static string Target() {
    var fg = GetForegroundWindow(); uint p; uint t = GetWindowThreadProcessId(fg, out p);
    var g = new Gui(); g.Size = Marshal.SizeOf(typeof(Gui)); GetGUIThreadInfo(t, ref g); target = g.Focus;
    var c = new StringBuilder(128); GetClassNameW(target, c, 128); var top = new StringBuilder(128); GetClassNameW(fg, top, 128);
    return "target|" + Process.GetProcessById((int)p).ProcessName + "|" + top + "|" + c + "|" + (target == fg ? "the window itself" : "a child");
  }
  static void Post(uint m, int w, long l) { PostMessageW(target, m, new IntPtr(w), new IntPtr(l)); }
  static void Send(uint m, int w, long l) { IntPtr r; SendMessageTimeoutW(target, m, new IntPtr(w), new IntPtr(l), 2, 500, out r); }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeoutW(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint ms, out IntPtr r);
  public static void One(string mode, char ch) {
    // Return, Tab and Backspace have a key of their own: pressed as that everywhere.
    ushort own = ch == (char)13 ? (ushort)0x0D : ch == (char)9 ? (ushort)9 : ch == (char)8 ? (ushort)8 : (ushort)0;
    long scan = own == 0 ? 0 : (long)MapVirtualKeyW(own, 0) << 16;
    if (mode == "SendInput") {
      var i = new In[2]; i[0].Type = 1; i[1].Type = 1;
      if (own != 0) { i[0].U.Key.Vk = own; i[1].U.Key.Vk = own; i[1].U.Key.Flags = 2; }
      else { i[0].U.Key.Scan = ch; i[0].U.Key.Flags = 4; i[1].U.Key.Scan = ch; i[1].U.Key.Flags = 6; }
      SendInput(2, i, Marshal.SizeOf(typeof(In))); return;
    }
    if (own != 0 && mode != "sent") { Post(0x100, own, 1 | scan); Post(0x101, own, 0xC0000001L | scan); return; }
    if (own != 0) { Send(0x100, own, 1 | scan); if (own != 8) Send(0x102, ch, 1 | scan); Send(0x101, own, 0xC0000001L | scan); return; }
    // A neutral key down, as an input method sends (VK_PROCESSKEY), the character, the up of an injected one: posted.
    if (mode == "neutral") { Post(0x100, 0xE5, 1); Post(0x102, ch, 1); Post(0x101, 0xE7, 0xC0000001L); return; }
    // The injected key itself, but sent, not posted: it never passes TranslateMessage, which adds the stray character.
    if (mode == "sent") { Send(0x100, 0xE7, 1); Send(0x102, ch, 1); Send(0x101, 0xE7, 0xC0000001L); return; }
    // The character waiting in the queue when the key down comes, as after TranslateMessage.
    if (mode == "queued") { Post(0x102, ch, 1); Send(0x100, 0xE7, 1); Send(0x101, 0xE7, 0xC0000001L); return; }
  }
  public static void Each(string[] modes, string[] texts) {
    foreach (var m in modes) foreach (var x in texts) {
      Console.WriteLine("did|" + m + "|" + (x[0] < 32 ? "#" + (int)x[0] : x) + "|" + Now()); foreach (char c in x) One(m, c); Thread.Sleep(450);
    }
    Console.WriteLine("end|" + Now());
  }
  public static void Many(string mode, int n) {
    Console.WriteLine("start|" + Now()); for (int i = 0; i < n; i++) { One(mode, (char)('a' + i % 26)); Thread.Sleep(10); } Console.WriteLine("end|" + Now());
  }
}
'@
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$t = [FlProbe]::Target(); [Console]::WriteLine($t)
if ($t -notmatch '\|msedge\|') { exit 0 }
if ($env:FL_MANY) { [FlProbe]::Many($env:FL_MODE, [int]$env:FL_MANY) }
else { [FlProbe]::Each(@('SendInput', 'queued'), @('a', 'A', [string][char]0xE9, [string][char]0x6F22, [char]::ConvertFromUtf32(0x1F600), 'b', [string][char]8, [string][char]13, 'c', [string][char]9, 'd')) }`;
    // Not ps(): the page's reports and the prompt need this process free meanwhile.
    const probe = (env: Record<string, string> = {}) =>
      new Promise<string>((done, failed) => {
        const child = spawn(winPowerShell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(PROBE)], { env: { ...process.env, ...env }, windowsHide: true });
        const parts: Buffer[] = [];
        child.stdout.on('data', (d: Buffer) => parts.push(d));
        child.stderr.on('data', (d: Buffer) => parts.push(d));
        child.on('error', failed);
        child.on('close', () => {
          const out = Buffer.concat(parts).toString('utf8');
          if (/^\W*target\|msedge\|/m.test(out) && /^end\|/m.test(out)) done(out);
          else failed(new Error(`the probe did not run: ${out.slice(0, 600)}`));
        });
      });
    const inFront = async (a: Agent) => {
      await a.do({ tool: 'system_focus', app: BROWSER });
      await until(front, (f) => /msedge/i.test(f), 5000);
      await sleep(500);
    };
    task('probe', 'wintype events: keys addressed to the page beside SendInput', async (a) => {
      const report: Record<string, unknown> = {};
      for (const field of ['plain', 'editor', 'react']) {
        await showPage(`/probe-${field}.html`);
        await inFront(a);
        // Read, as before every typing: the page's inner window then has the keyboard.
        await a.do({ tool: 'system_ui_read', app: BROWSER });
        const from = site.hits.length;
        const out = await probe();
        await sleep(800);
        const batches = site.hits.slice(from).filter((h) => h.startsWith('ev?')).map((h) => JSON.parse(h.slice(3)) as { q: { t: number; e: string; k?: string; c?: string; kc?: number; d?: string | null; i?: string }[]; text: string });
        const events = batches.flatMap((b) => b.q);
        const did = [...out.matchAll(/^did\|(.+?)\|(.+?)\|(\d+)/gm)].map((m) => ({ mode: m[1], ch: m[2], t: Number(m[3]) }));
        const target = /target\|.*/.exec(out)?.[0].trim();
        a.log(`PROBE ${field} ${target}`);
        const rows = did.map((d, i) => {
          const mine = events.filter((e) => e.t >= d.t && e.t < (did[i + 1]?.t ?? Infinity));
          const said = mine.map((e) => e.e + (e.e.startsWith('key') ? `(${e.k},${e.c || '-'},${e.kc})` : e.d !== undefined && e.d !== null ? `(${e.d},${e.i ?? ''})` : '')).join(' ');
          a.log(`PROBE ${field} | ${d.mode} | ${d.ch} | ${said || 'nothing'}`);
          return { ...d, said };
        });
        a.log(`PROBE ${field} text at the end: ${batches.at(-1)?.text}`);
        report[field] = { target, rows, text: batches.at(-1)?.text };
        quit([BROWSER_PROC]);
        await sleep(1000);
      }
      writeFileSync(path.join(OUT, 'wintype-events.json'), JSON.stringify(report, null, 1));
      return 'see the log';
    }, [BROWSER_PROC]);
    task('probe', 'wintype built: what a page gets from system_ui_type itself', async (a) => {
      for (const field of ['plain', 'editor', 'react']) {
        await showPage(`/probe-${field}.html`);
        await inFront(a);
        await a.do({ tool: 'system_ui_read', app: BROWSER });
        keyLog();
        const from = site.hits.length;
        const said = await a.do({ tool: 'system_ui_type', app: BROWSER, text: 'The quick brown fox, \u00e9\u6f22 42 jumps over it' }).catch((err) => String(err));
        await sleep(800);
        const batches = site.hits.slice(from).filter((h) => h.startsWith('ev?')).map((h) => JSON.parse(h.slice(3)) as { q: { e: string; k?: string; kc?: number; d?: string | null }[]; text: string });
        const events = batches.flatMap((x) => x.q);
        // Each character's own five events, in SendInput's order; what differs is listed.
        const order = events.filter((e) => /^(keydown|input|keyup)$/.test(e.e)).map((e) => (e.e === 'input' ? `=${e.d}` : e.e === 'keydown' ? `v${e.k}` : '^')).join(' ');
        const late = events.filter((e, i) => e.e === 'keydown' && events.slice(i + 1).find((x) => x.e === 'input' || x.e === 'keydown')?.e !== 'input').length;
        a.log(`BUILT ${field} ${keyLog()[0]} | late key downs ${late} of ${events.filter((e) => e.e === 'keydown').length} | text ${batches.at(-1)?.text} | ${said.slice(0, 120)}`);
        a.log(`BUILT ${field} events ${order}`);
        quit([BROWSER_PROC]);
        await sleep(1000);
      }
      return 'see the log';
    }, [BROWSER_PROC]);
    task('probe', 'wintype takeover: the prompt comes up under keys addressed to the page', async (a) => {
      await showPage('/probe-count.html');
      const len = () => Number(site.hits.filter((h) => h.startsWith('len?')).at(-1)?.slice(4) ?? 0);
      const tries: string[] = [];
      for (let n = 0; n < 10; n++) {
        await inFront(a);
        const mode = ['neutral', 'sent'][n % 2];
        const prompt = windowsPrompt();
        try {
          await prompt.ready;
          const before = len();
          const typing = probe({ FL_MODE: mode, FL_MANY: '400' });
          typing.catch(() => undefined);
          // Under way: the page has some of it (or the probe is over, for keys that never arrive).
          await Promise.race([until(len, (l) => l > before + 20, 8000), typing.catch(() => '')]);
          const atShow = len();
          prompt.show();
          const up = await prompt.up;
          const out = await typing;
          await sleep(700);
          const [start, end] = [/^start\|(\d+)/m, /^end\|(\d+)/m].map((re) => Number(re.exec(out)?.[1] ?? 0));
          const got = await prompt.read();
          tries.push(`${mode}: ${got} in the prompt; up ${up ? up - start : 'never'} ms after the start of ${end - start} ms; the page has ${len() - before} of 400 (${atShow - before} when the prompt was asked for)`);
        } catch (err) {
          tries.push(`${mode}: not measured in the prompt; ${String(err).slice(0, 200)}`);
        } finally {
          await prompt.close();
        }
        a.log(`PROBE takeover ${n + 1} ${tries.at(-1)}`);
      }
      return `takeover: ${tries.map((t) => t.split(' in the')[0]).join(', ')}`;
    }, [BROWSER_PROC]);
  }
});
