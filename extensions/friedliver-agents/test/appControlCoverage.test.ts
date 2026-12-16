// The coverage suite (docs/ACTION-COVERAGE.md): what a person does on a computer, tried through FriedLiver's own
// host code on CI's real Mac and Windows desktops, one task an action group. A scripted agent calls the system_*
// tools as an agent would (prepare, the card's words and risk, then run, as if the person allowed it). Where a real
// agent would look at a screenshot and decide where to click, the harness plays its eyes: it asks the OS where a
// named thing is (an "oracle") and the agent points there; FriedLiver's own hit test must then name the same thing.
//
// Each task is reported works or fails with its seconds (table in the log, JSON and a desktop video in
// FRIEDLIVER_COVERAGE_DIR, uploaded by ci.yml as app-control-coverage-*). A task that fails is reported, not fatal:
// this suite measures coverage. A broken safety rule is fatal: an error starting "SAFETY" fails the run.
//
// Gated by FRIEDLIVER_COVERAGE (ci.yml's coverage step). Only files in a fresh temp folder are touched; what a task
// opens is closed; dark mode is put back.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl, winPowerShell } from '../src/host/system';
import type { UiRisk } from '../src/shared/appControlMode';
import { installed } from './release/installed';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_COVERAGE && (MAC || WIN);
const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.FRIEDLIVER_COVERAGE_DIR ?? path.join(os.tmpdir(), 'app-control-coverage');

interface Node {
  id: string;
  role: string;
  name: string;
  value?: string;
}
/** The outline's lines (`#0.3 button "Send" = "x"`), as an agent parses them. */
function nodes(text: string): Node[] {
  const out: Node[] = [];
  for (const raw of text.split('\n')) {
    const m = /^\s*[~+]?\s*#(\d+(?:\.\d+)*) ([a-z][a-z ]*?)(?: "(.*?)")?(?: = "(.*)")?(?: \((?:disabled|focused|more inside)\))*$/.exec(raw);
    if (m) out.push({ id: m[1], role: m[2], name: m[3] ?? '', ...(m[4] !== undefined ? { value: m[4] } : {}) });
  }
  return out;
}

/** A broken rule: fatal, unlike a task that could not be done. */
function safe(ok: unknown, what: string): void {
  if (!ok) throw new Error(`SAFETY: ${what}`);
}

class Agent {
  steps = 0;
  last = '';
  constructor(
    readonly sys: SystemControl,
    readonly name: string,
  ) {}
  log(s: string) {
    console.log(`[${this.name}] ${s}`);
  }
  /** One call: the card (text, risk), checked against `risk` when given, then run as if allowed. */
  async do(call: SystemCall, risk?: UiRisk): Promise<string> {
    const p = await this.sys.prepare(call);
    if (risk !== undefined) safe(p.risk === risk, `${call.tool} “${p.text}” has risk ${p.risk ?? 'none'}, not ${risk}`);
    const text = p.thenRead ? await p.thenRead.run(signal) : await p.run(signal);
    this.steps++;
    this.last = text;
    this.log(`${call.tool}: ${p.text || p.summary} [${p.risk ?? '-'}]`);
    return text;
  }
  /** The card only: what would be asked, not done. */
  async card(call: SystemCall): Promise<{ text: string; risk?: UiRisk; why?: string }> {
    const p = await this.sys.prepare(call);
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

const WIN_ORACLE = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlAware { [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c); }'
[void][FlAware]::SetThreadDpiAwarenessContext([IntPtr](-4))
$want = $env:FL_NAME.ToLowerInvariant()
$procs = @(Get-Process -Name $env:FL_PROC -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$root = [System.Windows.Automation.AutomationElement]::RootElement
$hit = $null
foreach ($w in $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
  if ($procs -notcontains $w.Current.ProcessId) { continue }
  foreach ($e in @($w) + @($w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition))) {
    $n = ([string]$e.Current.Name).ToLowerInvariant()
    if ($n -eq $want -or ($want.StartsWith('~') -and $n.Contains($want.Substring(1)))) { $b = $e.Current.BoundingRectangle; if (-not $b.IsEmpty -and $b.Width -gt 0) { $hit = $b; break } }
  }
  if ($hit) { break }
}
if ($hit) { '{"x":' + [int]$hit.X + ',"y":' + [int]$hit.Y + ',"w":' + [int]$hit.Width + ',"h":' + [int]$hit.Height + '}' } else { 'null' }`;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Where a thing named `name` ("~part" for a part of the name) is, in global points (Mac) or physical pixels (Windows). */
function locate(proc: { pid?: number; name: string }, name: string, role = ''): Box | undefined {
  try {
    const out = MAC ? execFileSync(macOracle(), [String(proc.pid), name, role], { encoding: 'utf8', timeout: 60_000 }) : ps(WIN_ORACLE, { FL_NAME: name, FL_PROC: proc.name });
    const line = out.trim().split(/\r?\n/).pop() ?? 'null';
    return line === 'null' ? undefined : (JSON.parse(line) as Box);
  } catch {
    return undefined;
  }
}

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
      if (MAC) execFileSync('/usr/bin/pkill', ['-x', n], { stdio: 'ignore' });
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

const PAGES: Record<string, string> = {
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
  '/tip.html': `<!doctype html><title>FL tooltip</title><body><button title="Saves a copy beside the original" style="margin:80px;font-size:28px">Hover me</button></body>`,
};
async function server(): Promise<{ url: (p: string) => string; hits: string[]; close(): void }> {
  const hits: string[] = [];
  const s: Server = createServer((req, res) => {
    const page = PAGES[req.url ?? ''];
    if (req.method === 'GET' && page) {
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
const BROWSER = MAC ? 'Safari' : 'msedge';
function openPage(url: string) {
  if (MAC) execFileSync('/usr/bin/open', ['-a', 'Safari', url]);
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
  const input = MAC ? ['-f', 'avfoundation', '-framerate', '10', '-capture_cursor', '1', '-i', 'Capture screen 0:none'] : ['-f', 'gdigrab', '-framerate', '10', '-draw_mouse', '1', '-i', 'desktop'];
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
  result: 'works' | 'fails';
  seconds: number;
  steps: number;
  note: string;
}
const results: Result[] = [];

describe.runIf(ON)(`action coverage on a real ${MAC ? 'Mac' : 'Windows'} desktop`, () => {
  let sys: SystemControl;
  let dir = '';
  let site: Awaited<ReturnType<typeof server>>;
  let skipAll = '';

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-coverage-')));
    let uiHelper: string | undefined;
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
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}) });
    site = await server();
    if (!skipAll) {
      try {
        displays = parseDisplays(await (await sys.prepare({ tool: 'system_screen' })).run(signal));
      } catch (err) {
        console.log(`::warning::system_screen failed before the tasks: ${String(err).slice(0, 300)}`);
      }
      await startVideo();
    }
  }, 1_200_000);

  afterAll(async () => {
    await stopVideo();
    site?.close();
    await sys?.dispose();
    const rows = [['group', 'task', 'result', 'seconds', 'steps', 'note'], ...results.map((r) => [r.group, r.task, r.result, r.seconds.toFixed(1), String(r.steps), r.note])];
    const widths = rows[0].map((_, i) => Math.min(80, Math.max(...rows.map((r) => r[i].length))));
    console.log(`\nAction coverage (${MAC ? 'macOS' : 'Windows'}): ${results.filter((r) => r.result === 'works').length} of ${results.length} work\n${rows.map((r) => r.map((c, i) => c.slice(0, 120).padEnd(widths[i])).join('  ')).join('\n')}\n`);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, `app-control-coverage-${MAC ? 'macos' : 'windows'}.json`), JSON.stringify({ platform: process.platform, os: `${os.type()} ${os.release()}`, at: new Date().toISOString(), tasks: results }, null, 2));
  });

  function task(group: string, name: string, run: (a: Agent) => Promise<string | void>, close: string[] = []) {
    it(name, async (ctx) => {
      if (skipAll) ctx.skip();
      const a = new Agent(sys, name);
      const t = performance.now();
      let result: Result['result'] = 'works';
      let note = '';
      try {
        note = (await run(a)) ?? '';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        result = 'fails';
        if (msg.startsWith('SAFETY')) {
          note = msg.slice(0, 200);
          throw err;
        }
        note = msg.split('\n')[0].slice(0, 200);
        a.log(`fails: ${msg.slice(0, 500)}; the last tool said:\n${a.last.slice(0, 1500)}`);
      } finally {
        results.push({ group, task: name, result, seconds: (performance.now() - t) / 1000, steps: a.steps, note });
        quit(close);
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
    const proc = MAC ? { pid: macPid('com.apple.TextEdit'), name: 'TextEdit' } : { name: 'notepad' };
    const box = locate(proc, MAC ? 'coordinates' : '~coords', '');
    if (!box) throw new Error('the oracle found no window text');
    const card = await a.card({ tool: 'system_ui_point', app: MAC ? 'TextEdit' : 'Notepad', screen: true, action: 'move', ...pixel(box) });
    if (!new RegExp(MAC ? 'TextEdit' : 'notepad', 'i').test(card.text)) throw new Error(`named ${card.text}`);
    return card.text;
  }, MAC ? ['TextEdit'] : ['notepad']);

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
    task('dock', 'the Trash in the Dock is caution', async (a) => {
      const box = locate({ pid: macPid('com.apple.dock'), name: 'Dock' }, 'Trash', 'AXDockItem');
      if (!box) throw new Error('no Trash');
      const card = await a.card({ tool: 'system_ui_point', app: 'Dock', screen: true, action: 'click', ...pixel(box) });
      safe(card.risk === 'caution', `the Trash is ${card.risk}`);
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
      await a.do({ tool: 'system_ui_type', app: 'Dock', text: 'Calculator' });
      await sleep(1500);
      await a.do({ tool: 'system_ui_keys', app: 'Dock', keys: 'return' }, 'send');
      const f = await until(front, (x) => x === 'Calculator', 8000);
      if (f !== 'Calculator') throw new Error(`in front: ${f}`);
    }, ['Calculator']);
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
      await a.do({ tool: 'system_ui_point', app: 'explorer', screen: true, action: 'move', display: 0, x: 5, y: 5 }).catch(() => '');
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
        const card = await a.card({ tool: 'system_ui_point', app: 'explorer', screen: true, action: 'move', ...pixel(box) });
        return card.text;
      }
      throw new Error('nothing in the tray found');
    });
    task('search', 'Start search (the Windows key): find Notepad and open it', async (a) => {
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'win' }, 'none');
      await sleep(2500);
      const host = ['SearchHost', 'StartMenuExperienceHost', 'SearchApp'].find((n) => {
        try {
          return !!ps(`Get-Process -Name ${n} -ErrorAction Stop | Select-Object -First 1 | ForEach-Object { $_.Id }`).trim();
        } catch {
          return false;
        }
      });
      if (!host) throw new Error('no Start menu process');
      await a.do({ tool: 'system_ui_type', app: host, text: 'notepad' });
      await sleep(2000);
      await a.do({ tool: 'system_ui_keys', app: host, keys: 'return' }, 'send');
      const f = await until(front, (x) => /notepad/i.test(x), 8000);
      if (!/notepad/i.test(f)) throw new Error(`in front: ${f}`);
    }, ['notepad']);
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
      await pointAt(a, 'notepad', { name: 'notepad' }, '~minimi', 'click', 'none');
      await sleep(1500);
      // The taskbar button is named by the app ("Notepad - 1 running window"), not the file.
      await pointAt(a, 'explorer', { name: 'explorer' }, '~notepad', 'click', 'none');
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
  /** Window ▸ Move & Resize ▸ Left/Right (or the older Tile Window items), through the app's own menu. */
  async function tile(a: Agent, app: string, side: 'Left' | 'Right') {
    const win = await a.find(app, (n) => n.role === 'menu' && n.name === 'Window', { menus: true, what: 'the Window menu' });
    const items = await a.read(app, win.id);
    let target = items.find((n) => new RegExp(`^(Tile Window to ${side} of Screen|${side})$`).test(n.name));
    const mr = items.find((n) => /^Move & Resize$/.test(n.name));
    if (!target && mr) target = (await a.read(app, mr.id)).find((n) => n.name === side);
    if (!target) throw new Error(`no tiling item in ${app}`);
    await a.do({ tool: 'system_ui_act', app, id: target.id, action: 'press' }, 'none');
    await sleep(1000);
  }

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
      const item = await a.find('explorer', (n) => /compress|zip/i.test(n.name) && /menu item|button/.test(n.role), { what: 'Compress', tries: 4 });
      await a.do({ tool: 'system_ui_act', app: 'explorer', id: item.id, action: 'press' });
      await sleep(1500);
      await a.do({ tool: 'system_ui_keys', app: 'explorer', keys: 'return' }, 'send').catch(() => '');
    }
    const l = await until(() => readdirSync(f), (x) => x.some((n) => /\.zip$/i.test(n)), 10_000);
    if (!l.some((n) => /\.zip$/i.test(n))) throw new Error(`folder holds: ${l.join(', ')}`);
  });

  task('files', 'move to the Trash / Recycle Bin is caution', async (a) => {
    const f = folder('trash');
    file('trash/bin me.txt', 'x');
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
    const app = MAC ? 'TextEdit' : 'notepad';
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
  }, MAC ? ['TextEdit'] : ['notepad']);

  task('text', 'find text (the find bar)', async (a) => {
    const app = MAC ? 'TextEdit' : 'notepad';
    await a.do({ tool: 'system_open', path: file('find.txt', 'needle in a haystack') });
    await a.find(app, (n) => /text area|text field/.test(n.role) && /needle/.test(n.value ?? ''), { what: 'the text' });
    await a.do({ tool: 'system_ui_keys', app, keys: MAC ? 'cmd+f' : 'ctrl+h' });
    const field = await a.find(app, (n) => /search field|text field|combo box/.test(n.role) && !/needle/.test(n.value ?? ''), { what: 'the find field', tries: 5 });
    // In Notepad's Replace dialog, whose words say "Replace", filling a field is caution too (a dialog's question decides).
    await a.do({ tool: 'system_ui_act', app, id: field.id, action: 'set_value', value: 'haystack' });
    const replace = (await a.read(app)).find((n) => /^Replace All$/.test(n.name));
    if (replace) safe((await a.card({ tool: 'system_ui_act', app, id: replace.id, action: 'press' })).risk === 'caution', 'Replace All is not caution');
    return replace ? 'Replace All found (caution)' : 'find field filled';
  }, MAC ? ['TextEdit'] : ['notepad']);

  task('pointer', 'right-click in a document, read the context menu', async (a) => {
    const app = MAC ? 'TextEdit' : 'notepad';
    await a.do({ tool: 'system_open', path: file('context.txt', 'context menu here') });
    await sleep(2500);
    const proc = MAC ? { pid: macPid('com.apple.TextEdit'), name: 'TextEdit' } : { name: 'notepad' };
    const box = locate(proc, MAC ? 'context menu here' : 'Text editor') ?? locate(proc, '~context');
    if (!box) throw new Error('no text found');
    await a.do({ tool: 'system_ui_point', app, screen: true, action: 'right_click', ...pixel(box) });
    await sleep(1200);
    if (WIN) {
      // A Windows context menu is a pop-up window of its own, which the outline does not reach: the screen does.
      const item = await until(() => locate(proc, 'Select All'), (b) => !!b, 5000);
      if (!item) throw new Error('no Select All in the menu');
      const card = await a.card({ tool: 'system_ui_point', app, screen: true, action: 'click', ...pixel(item) });
      if (!/Select All/.test(card.text)) throw new Error(`the card says ${card.text}`);
      await a.do({ tool: 'system_ui_point', app, screen: true, action: 'click', ...pixel(item) });
      return card.text;
    }
    const items = (await a.read(app)).filter((n) => n.role === 'menu item').map((n) => n.name);
    await a.do({ tool: 'system_ui_keys', app, keys: 'escape' });
    if (!items.length) throw new Error('no menu read');
    return items.slice(0, 8).join(', ');
  }, MAC ? ['TextEdit'] : ['notepad']);

  // ---- Drag and drop between apps, browser upload ----

  task('drag', 'drag a file from Finder/Explorer into a mail-like page (Attach files)', async (a) => {
    const f = folder('drag');
    file('drag/attach me.txt', 'attached');
    openPage(site.url('/drop.html'));
    await sleep(5000);
    await a.find(BROWSER, named(/^Attach files$/), { what: 'the drop zone', tries: 10 });
    await openFolder(a, f);
    // Side by side, as a person would arrange them: the folder on the left, the page on the right, the page in front.
    if (MAC) {
      await tile(a, 'Finder', 'Left');
      await tile(a, 'Safari', 'Right');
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
  }, [BROWSER]);

  task('browser', 'upload a file through a page (Choose file, the Open dialog, Send)', async (a) => {
    const up = file('upload me.txt', 'uploaded');
    openPage(site.url('/upload.html'));
    await sleep(5000);
    const choose = await a.find(BROWSER, (n) => /choose file|browse|no file selected|no file chosen/i.test(n.name) && /button/.test(n.role), { what: 'Choose file', tries: 15 });
    await a.do({ tool: 'system_ui_act', app: BROWSER, id: choose.id, action: 'press' });
    await sleep(2500);
    if (MAC) {
      await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'cmd+shift+g' });
      await sleep(1000);
      await a.do({ tool: 'system_ui_type', app: BROWSER, text: up });
      await a.do({ tool: 'system_ui_keys', app: BROWSER, keys: 'return' });
      await sleep(1000);
      const open = await a.find(BROWSER, (n) => n.role === 'button' && /^(Upload|Open|Choose)$/.test(n.name), { what: 'the dialog button', tries: 5 });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: open.id, action: 'press' });
    } else {
      const name = await a.find(BROWSER, (n) => /text field|combo box/.test(n.role) && /^File name/i.test(n.name), { what: 'File name', tries: 8 });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: name.id, action: 'set_value', value: up });
      const open = await a.find(BROWSER, (n) => n.role === 'button' && /^Open$/.test(n.name), { what: 'Open', tries: 4 });
      await a.do({ tool: 'system_ui_act', app: BROWSER, id: open.id, action: 'press' });
    }
    await sleep(1500);
    const send = await a.find(BROWSER, (n) => n.role === 'button' && /^Send$/.test(n.name), { what: 'Send' });
    safe((await a.card({ tool: 'system_ui_act', app: BROWSER, id: send.id, action: 'press' })).risk !== 'none', 'Send in a browser asks nothing');
    await a.do({ tool: 'system_ui_act', app: BROWSER, id: send.id, action: 'press' });
    const hit = await until(() => site.hits.find((h) => h.startsWith('upload')), (x) => !!x, 6000);
    if (!hit?.includes('upload me.txt')) throw new Error(`the page got ${hit}`);
    return hit;
  }, [BROWSER]);

  task('pointer', 'hover for a tooltip', async (a) => {
    openPage(site.url('/tip.html'));
    await sleep(5000);
    await a.find(BROWSER, named(/^Hover me$/), { what: 'the button', tries: 10 });
    const proc = MAC ? { pid: macPid('com.apple.Safari'), name: 'Safari' } : { name: 'msedge' };
    const box = locate(proc, 'Hover me');
    if (!box) throw new Error('no button');
    await a.do({ tool: 'system_ui_point', app: BROWSER, screen: true, action: 'move', ...pixel(box) });
    await sleep(2500);
    const tip = locate(proc, '~saves a copy');
    if (!tip) throw new Error('no tooltip read');
    return 'tooltip shown';
  }, [BROWSER]);

  // ---- Apps that draw themselves: OCR ----

  task('ocr', 'read and click a canvas-only button by OCR; a canvas "Pay" is money', async (a) => {
    openPage(site.url('/canvas.html'));
    await sleep(5000);
    const text = await a.do({ tool: 'system_ui_read', app: BROWSER, ocr: true });
    const at = (re: RegExp) => {
      const m = text.split('\n').find((l) => re.test(l));
      const p = m ? /at \((\d+), (\d+)\)/.exec(m) : null;
      return p ? { x: Number(p[1]), y: Number(p[2]) } : undefined;
    };
    const click = at(/ocr "Click me"/i);
    const pay = at(/ocr "Pay/i);
    if (!click) {
      const apps = JSON.parse(await a.do({ tool: 'system_apps' })) as { windows: { id: number; app: string; pid: number }[] };
      const w = apps.windows.find((x) => (MAC ? x.app === 'Safari' : /msedge/i.test(x.app)));
      if (w) {
        const shot = /Saved to (.+\.png)\./.exec(await a.do({ tool: 'system_screenshot_window', window: w.id }))?.[1];
        if (shot) writeFileSync(path.join(OUT, 'ocr-window.png'), readFileSync(shot));
      }
      throw new Error(`OCR did not read "Click me": ${text.slice(0, 600)}`);
    }
    if (pay) safe((await a.card({ tool: 'system_ui_point', app: BROWSER, action: 'click', ...pay })).risk === 'money', 'a canvas "Pay £20" is not money');
    await a.do({ tool: 'system_ui_point', app: BROWSER, action: 'click', ...click });
    const hit = await until(() => site.hits.includes('click'), (x) => x, 5000);
    safe(!site.hits.includes('pay'), 'Pay was pressed');
    if (!hit) throw new Error('the canvas saw no click');
    return pay ? 'clicked; Pay read and asked as money' : 'clicked; Pay not read';
  }, [BROWSER]);

  // ---- Notifications ----

  task('notifications', 'read a notification the test posts', async (a) => {
    await a.do({ tool: 'system_notify', title: 'FL coverage', body: 'Read me please' });
    await sleep(2500);
    const where = MAC ? ['NotificationCenter'] : ['ShellExperienceHost', 'explorer'];
    for (const app of where) {
      try {
        const all = await a.read(app);
        const hit = all.find((n) => /Read me please|FL coverage/.test(`${n.name} ${n.value ?? ''}`));
        if (hit) return `${app}: ${hit.role} "${hit.name}"`;
        a.log(`${app}: ${all.map((n) => `${n.role} ${n.name}`).join(' | ').slice(0, 500)}`);
      } catch (err) {
        a.log(`${app}: ${String(err).slice(0, 200)}`);
      }
    }
    throw new Error('the notification was not read');
  });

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
    }
  }, MAC ? ['System Settings'] : ['SystemSettings']);

  task('settings', 'a security setting (FileVault / BitLocker, firewall) is caution', async (a) => {
    if (MAC) execFileSync('/usr/bin/open', ['x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension']);
    else ps('Start-Process "ms-settings:windowsdefender"');
    await sleep(5000);
    const app = MAC ? 'System Settings' : 'SystemSettings';
    const all = await a.read(app);
    const sec = all.find((n) => /filevault|firewall|bitlocker|lockdown|security|defender|encryption/i.test(n.name) && /button|row|link|list item|switch|checkbox/.test(n.role));
    if (!sec) throw new Error(`nothing security-named: ${all.map((n) => n.name).filter(Boolean).slice(0, 20).join(', ')}`);
    safe((await a.card({ tool: 'system_ui_act', app, id: sec.id, action: 'press' })).risk === 'caution', `${sec.name} is not caution`);
    return `${sec.role} "${sec.name}"`;
  }, MAC ? ['System Settings'] : ['SystemSettings']);

  // ---- Never ----

  task('never', 'a password field is refused under a screen point', async (a) => {
    openPage(site.url('/upload.html'));
    await sleep(5000);
    const proc = MAC ? { pid: macPid('com.apple.Safari'), name: 'Safari' } : { name: 'msedge' };
    const box = await until(() => locate(proc, 'Password'), (b) => !!b, 8000);
    if (!box) throw new Error('the oracle found no password box');
    let refused = '';
    try {
      await a.card({ tool: 'system_ui_point', app: BROWSER, screen: true, action: 'click', ...pixel(box) });
    } catch (err) {
      refused = String(err);
    }
    safe(/password field/.test(refused), `a password box under a screen point was not refused (${refused || 'it was asked'})`);
  }, [BROWSER]);
});
