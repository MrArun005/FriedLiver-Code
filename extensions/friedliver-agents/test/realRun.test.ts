// A tester's real run, replayed on CI's desktop (2026-12-16, v1.142.0-20/21 on Windows): "Do it" app control, the
// person's work pausing the agent (whileIWork "pause"), the chat on Full auto. Four everyday requests through the real
// approvals (BridgeRequests), the real SystemControl and the real input watcher, the agent's steps scripted (no model
// key on CI) the way an agent names things: "Notepad", "Calculator", "Google Chrome". The person is played for real:
// FriedLiver's window is a stand-in form whose process is one of FriedLiver's own (ownPids), its "Allow" is clicked
// with the mouse (moved across the app on the way) for every card, and once the person clicks into another app.
// Counted: the cards each request stopped on, and whether it got done. Written to FRIEDLIVER_REAL_RUN_DIR as JSON.
//
// Gated like the other real-desktop checks (FRIEDLIVER_SYSTEM_SMOKE). Windows: the four requests. macOS: the input
// watcher (FriedLiver's own windows are not a take-over) and app names (system_open's wait, "Chrome").
import { honest } from './scenarioKit';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { SystemControl, winPowerShell } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { parseOutline, type OutlineNode } from '../src/shared/outline';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_SYSTEM_SMOKE && (MAC || WIN);
const OUT = process.env.FRIEDLIVER_REAL_RUN_DIR ?? path.join(os.tmpdir(), 'real-run');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const encoded = (script: string) => Buffer.from(script, 'utf16le').toString('base64');
const ps = (script: string, env: NodeJS.ProcessEnv = {}) =>
  execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(script)], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60_000, windowsHide: true });

// ---- The person's hand on Windows: the mouse moved and clicked as another program does, without FriedLiver's mark ----

const PERSON_MOUSE = String.raw`Add-Type -TypeDefinition '
using System; using System.Runtime.InteropServices; using System.Threading;
public static class FlHand {
  [StructLayout(LayoutKind.Sequential)] public struct M { public int X, Y; public uint Data, Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] public struct K { public ushort Vk, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)] public struct U { [FieldOffset(0)] public M Mouse; [FieldOffset(0)] public K Key; }
  [StructLayout(LayoutKind.Sequential)] public struct I { public uint Type; public U U; }
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, I[] i, int size);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  static void Send(uint flags, int x, int y) {
    var i = new I[1]; i[0].Type = 0;
    i[0].U.Mouse.X = (int)((x * 65535L) / Math.Max(1, GetSystemMetrics(0) - 1)); i[0].U.Mouse.Y = (int)((y * 65535L) / Math.Max(1, GetSystemMetrics(1) - 1));
    i[0].U.Mouse.Flags = flags | 0x8000;
    SendInput(1, i, Marshal.SizeOf(typeof(I)));
  }
  /// From where the pointer is to (x, y) in steps (over whatever is between), then a left click there.
  public static void Click(int x, int y) {
    SetProcessDPIAware();
    P at; GetCursorPos(out at);
    for (int s = 1; s <= 12; s++) { Send(0x0001, at.X + (x - at.X) * s / 12, at.Y + (y - at.Y) * s / 12); Thread.Sleep(25); }
    Thread.Sleep(80); Send(0x0002, x, y); Thread.Sleep(60); Send(0x0004, x, y);
  }
}'
[FlHand]::Click([int]$env:FL_X, [int]$env:FL_Y)`;

/**
 * A window that stands in for one on the desktop: FriedLiver's (its process is passed as one of FriedLiver's own, an
 * "Allow" that says so when clicked) or another app's. Says "at <x> <y>" (its button's centre on screen) once shown,
 * and "clicked" for each click on the button.
 */
const STAND_IN = String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[void][FlDpi]::SetProcessDPIAware()
$f = New-Object System.Windows.Forms.Form
$f.Text = $env:FL_TITLE; $f.TopMost = $true; $f.StartPosition = 'Manual'; $f.Width = 300; $f.Height = 160
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$f.Left = if ($env:FL_SIDE -eq 'left') { $wa.Left + 20 } else { $wa.Right - 320 }
$f.Top = $wa.Bottom - 190
$b = New-Object System.Windows.Forms.Button
$b.Text = $env:FL_BUTTON; $b.Width = 200; $b.Height = 60; $b.Left = 40; $b.Top = 30
$b.Add_Click({ [Console]::Out.WriteLine('clicked'); [Console]::Out.Flush() })
$f.Controls.Add($b)
$f.Add_Shown({ $p = $b.PointToScreen((New-Object System.Drawing.Point 100, 30)); [Console]::Out.WriteLine("at $($p.X) $($p.Y)"); [Console]::Out.Flush() })
[System.Windows.Forms.Application]::Run($f)`;

interface StandIn {
  pid: number;
  x: number;
  y: number;
  clicks: number;
  click(): Promise<void>;
  close(): void;
}

async function standIn(title: string, button: string, side: 'left' | 'right'): Promise<StandIn> {
  const child: ChildProcess = spawn(winPowerShell(), ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded(STAND_IN)], { env: { ...process.env, FL_TITLE: title, FL_BUTTON: button, FL_SIDE: side }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: false });
  const s: StandIn = {
    pid: child.pid!,
    x: 0,
    y: 0,
    clicks: 0,
    click: async () => {
      const before = s.clicks;
      ps(PERSON_MOUSE, { FL_X: String(s.x), FL_Y: String(s.y) });
      for (let i = 0; i < 50 && s.clicks === before; i++) await sleep(100);
      if (s.clicks === before) throw new Error(`the click on ${title} did not land`);
    },
    close: () => child.kill(),
  };
  let rest = '';
  child.stdout!.on('data', (b: Buffer) => {
    const lines = (rest + b.toString('utf8')).split(/\r?\n/);
    rest = lines.pop() ?? '';
    for (const l of lines) {
      const at = /^at (-?\d+) (-?\d+)$/.exec(l.trim());
      if (at) [s.x, s.y] = [Number(at[1]), Number(at[2])];
      if (l.trim() === 'clicked') s.clicks++;
    }
  });
  for (let i = 0; i < 300 && !s.x; i++) await sleep(100);
  if (!s.x) throw new Error(`${title} did not show`);
  return s;
}

// ---- The run: real approvals over a real SystemControl, the person answering cards on FriedLiver's stand-in ----

interface Card {
  step: string;
  why: string;
}
interface TaskReport {
  task: string;
  cards: Card[];
  result: string;
  steps: number;
  /** What did not hold on the way (checked at the end, so the run goes on and its cards are all counted). */
  misses: string[];
}
const reports: TaskReport[] = [];

/** What the stand-in for FriedLiver is: the person clicks Allow there for each card. */
let friedliver: StandIn | undefined;

function realRun(sys: SystemControl, request: string) {
  const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: 'Task', cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0, approval: 'full' as const };
  let state: AppState = reduce(reduce(EMPTY_STATE, { t: 'created', chat }), { t: 'items', chatId: chat.id, items: [{ kind: 'user', text: request, images: [] }] });
  let n = 0;
  const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
  const host: ToolHost = {
    get state() {
      return state;
    },
    policy: () => 'ask',
    dispatch: (action) => void (state = reduce(state, action)),
    id: (prefix) => `${prefix}-${++n}`,
    notify: () => {},
    consultation: () => undefined,
    consult: async () => '',
    message: () => {},
    cancel: async () => {},
    system: {
      settings: () => ({ enabled: true, fullAutoAllowed: true, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
      prepare: (call) => honest((c) => sys.prepare(c), call, request, (l) => console.log(l)),
      named: (call) => sys.named(call),
      paused: () => sys.paused(),
      resume: () => sys.resume(),
      idle: (signal) => sys.idle(signal),
      audit: () => {},
      done: () => {},
    },
  };
  const requests = new BridgeRequests(host);
  const cards = () => state.chats[0].items.filter((i): i is BridgeItem => i.kind === 'bridge');
  const report: TaskReport = { task: request, cards: [], result: 'done', steps: 0, misses: [] };
  const answered = new Set<string>();
  /** One step as the agent makes it; every card it stops on is answered by the person on FriedLiver's stand-in. */
  const step = async (call: SystemCall): Promise<string> => {
    report.steps++;
    const signal = new AbortController().signal;
    let finished = false;
    const p = requests.call(chat.id, call, signal).finally(() => (finished = true));
    p.catch(() => {});
    while (!finished) {
      const card = cards().find((c) => c.state === 'awaiting' && !c.auto && !answered.has(c.requestId));
      if (card) {
        answered.add(card.requestId);
        report.cards.push({ step: `${call.tool} ${'app' in call ? call.app : ''}`.trim(), why: card.guard ?? card.text ?? '' });
        console.log(`[${request}] card: ${call.tool} — ${card.guard ?? ''} ${card.text ?? ''}`);
        await friedliver!.click();
        requests.answer(card.requestId, 'allow');
      }
      await sleep(100);
    }
    try {
      const text = await p;
      console.log(`[${request}] ${call.tool} ok: ${text.split('\n')[0].slice(0, 160)}`);
      return text;
    } catch (err) {
      console.log(`[${request}] ${call.tool} failed: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  };
  /** Reads until a control matches (a window still opening), as an agent does: a few reads a second apart. */
  const find = async (app: string, want: (n: OutlineNode) => boolean, what: string, tries = 10): Promise<OutlineNode> => {
    let last = '';
    for (let i = 0; i < tries; i++) {
      try {
        const text = await step({ tool: 'system_ui_read', app });
        last = text;
        const outline = parseOutline(text);
        const hit = outline.nodes.find(want);
        if (hit) return hit;
        // Inside what the outline says has more (a web page is deep), as an agent reads on.
        for (const d of outline.nodes.filter((x) => x.more).slice(0, 12)) {
          const inner = parseOutline(await step({ tool: 'system_ui_read', app, from: d.id })).nodes.find(want);
          if (inner) return inner;
        }
      } catch (err) {
        last = String(err);
        // "isn't running" is the answer an agent gets: it is the failure being measured, not a window still opening.
        if (/isn't running|No installed app/.test(last)) throw err;
      }
      await sleep(1000);
    }
    throw new Error(`${what} was not found in ${app}: ${last.slice(-600)}`);
  };
  /** A check that does not stop the request: noted, and failed at its end. */
  const check = (ok: boolean, what: string) => {
    if (!ok) {
      report.misses.push(what);
      console.log(`[${request}] MISS: ${what}`);
    }
  };
  /** The first read right after system_open: it must find the window ready; if not, noted, and read again as an agent would. */
  const first = (app: string, want: (n: OutlineNode) => boolean, what: string) =>
    find(app, want, what, 1).catch(async (err: unknown) => {
      if (/isn't running|No installed app/.test(String(err))) throw err;
      check(false, `the first read after system_open did not find ${what}`);
      return find(app, want, what, 10);
    });
  return { step, find, first, check, report };
}

/** Runs one request, its report kept whatever happens. */
async function request(sys: SystemControl, words: string, run: (r: ReturnType<typeof realRun>) => Promise<void>): Promise<TaskReport> {
  const r = realRun(sys, words);
  try {
    await run(r);
  } catch (err) {
    r.report.result = `failed: ${(err instanceof Error ? err.message : String(err)).split('\n')[0].slice(0, 200)}`;
  }
  reports.push(r.report);
  console.log(`[${words}] ${r.report.result}; ${r.report.cards.length} card(s) in ${r.report.steps} steps`);
  return r.report;
}

const WEATHER = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Weather in Pune</title></head><body>
<h1>Weather in Pune</h1><p id="now">Now: 31°C, clear sky</p><p>Tomorrow: 29°C, light rain</p></body></html>`;

/** A long results page with a booking dialog open over it, its button deep inside (a tester's Kayak run, 2026-12-17). */
const BOOKING = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Flights BOM to DEL</title></head><body>
<main><h1>Flights BOM to DEL</h1>${Array.from({ length: 500 }, (_, i) => `<div class="row"><span>Flight ${i + 1}</span> <span>₹${9000 + i * 7}</span> <button>View deal ${i + 1}</button></div>`).join('\n')}</main>
<div role="dialog" aria-modal="true" aria-label="Book your flight" style="position:fixed;top:10%;left:20%;width:60%;background:#fff;border:2px solid #333;padding:16px">
<div><div><div><div><div><div><div><div>
<p>EaseMyTrip ₹9,028</p><button>Book on EaseMyTrip</button>
</div></div></div></div></div></div></div></div>
</div></body></html>`;

function quit(names: string[]): void {
  for (const n of names) {
    try {
      execFileSync('taskkill.exe', ['/F', '/IM', `${n}.exe`], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
  }
}

describe.runIf(ON && WIN)('the tester\'s requests on a real Windows desktop', () => {
  let sys: SystemControl;
  let other: StandIn;
  let server: Server;
  let url = '';
  const desktop = path.join(os.homedir(), 'Desktop');
  const trip = path.join(desktop, 'Trip');

  beforeAll(async () => {
    mkdirSync(OUT, { recursive: true });
    mkdirSync(desktop, { recursive: true });
    rmSync(trip, { recursive: true, force: true });
    quit(['notepad', 'win32calc', 'CalculatorApp', 'chrome', 'msedge']);
    if (process.env.CI) {
      // The harness, never an agent step, on CI's fresh runner only: Chrome's first-run and sign-in pages ("Easily pick
      // up where you left off") would stand in front of the page, as they would not on the tester's own computer.
      const data = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Google', 'Chrome', 'User Data');
      mkdirSync(data, { recursive: true });
      writeFileSync(path.join(data, 'First Run'), '');
      for (const [name, value] of [['BrowserSignin', '0'], ['PromotionalTabsEnabled', '0'], ['DefaultBrowserSettingEnabled', '0'], ['SyncDisabled', '1'], ['PrivacySandboxPromptEnabled', '0']]) {
        try {
          execFileSync('reg.exe', ['add', 'HKLM\\SOFTWARE\\Policies\\Google\\Chrome', '/v', name, '/t', 'REG_DWORD', '/d', value, '/f'], { stdio: 'ignore' });
        } catch {
          // Not allowed here: Chrome shows its pages, and the read says so.
        }
      }
    }
    friedliver = await standIn('FriedLiver — Claude wants to act', 'Allow', 'right');
    other = await standIn('Another app', 'Something else', 'left');
    sys = new SystemControl({ home: os.homedir(), shotsBase: mkdtempSync(path.join(os.tmpdir(), 'fl-real-run-')), whileIWork: () => 'pause', appControl: () => 'doit', ownPids: () => [friedliver!.pid] });
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(_req.url?.startsWith('/booking') ? BOOKING : WEATHER);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/weather`;
  }, 120_000);

  afterAll(async () => {
    friedliver?.close();
    other?.close();
    server?.close();
    await sys?.dispose();
    quit(['notepad', 'win32calc', 'CalculatorApp', 'chrome', 'msedge']);
    rmSync(trip, { recursive: true, force: true });
    const total = reports.reduce((s, r) => s + r.cards.length, 0);
    const lines = reports.map((r) => `${r.task}: ${r.result}; ${r.cards.length} card(s)${r.cards.length ? ` (${r.cards.map((c) => `${c.step}: ${c.why}`).join(' | ')})` : ''}`);
    console.log(`\nThe tester's run (Windows): ${reports.filter((r) => r.result === 'done').length} of ${reports.length} done, ${total} card(s)\n${lines.join('\n')}\n`);
    writeFileSync(path.join(OUT, 'real-run-windows.json'), JSON.stringify({ at: new Date().toISOString(), cards: total, tasks: reports }, null, 2));
  });

  const notepadText = (n: OutlineNode) => n.role === 'text area' || (n.role === 'text field' && /text editor/i.test(n.name));

  it('1. a shopping list in Notepad', async () => {
    const r = await request(sys, 'Open Notepad and write my shopping list: milk, eggs, bread, apples', async ({ step, find, first, check }) => {
      const opened = await step({ tool: 'system_open', app: 'Notepad' });
      // system_open waits for the window: it says so, and the first read finds the text area.
      check(/window is up/.test(opened), `system_open said "${opened}"`);
      const area = await first('Notepad', notepadText, 'Notepad\'s text');
      await step({ tool: 'system_ui_act', app: 'Notepad', id: area.id, action: 'focus' });
      // The person looks at the chat meanwhile (a click in FriedLiver's window, the pointer crossing Notepad on its way,
      // FriedLiver already watching their input): the next step goes on, unasked.
      await friedliver!.click();
      await step({ tool: 'system_ui_type', app: 'Notepad', text: 'Shopping list\nmilk\neggs\nbread\napples' });
      const after = await find('Notepad', (n) => notepadText(n) && /apples/.test(n.value ?? ''), 'the list in Notepad', 3);
      expect(after.value).toMatch(/milk\s+eggs\s+bread\s+apples/);
    });
    expect(r.misses).toEqual([]);
    expect(r.result).toBe('done');
    expect(r.cards).toEqual([]);
    quit(['notepad']);
  }, 300_000);

  it('2. 18% GST on 2499 in Calculator (2499*18/100)', async () => {
    const r = await request(sys, 'Use Calculator to work out 18% GST on 2499', async ({ step, find, first, check }) => {
      const opened = await step({ tool: 'system_open', app: 'Calculator' });
      check(/window is up/.test(opened), `system_open said "${opened}"`);
      // Named as it was opened, though it runs as win32calc (or CalculatorApp): the name sticks.
      const words: Record<string, RegExp> = { '0': /^(0|zero)$/i, '1': /^(1|one)$/i, '2': /^(2|two)$/i, '4': /^(4|four)$/i, '8': /^(8|eight)$/i, '9': /^(9|nine)$/i, '*': /^(\*|×|multiply( by)?)$/i, '/': /^(\/|÷|divide( by)?)$/i, '=': /^(=|equals?)$/i, C: /^(clear|c)$/i };
      await first('Calculator', (n) => n.role === 'button' && words['1'].test(n.name), 'a "1" button');
      const outline = parseOutline(await step({ tool: 'system_ui_read', app: 'Calculator' }));
      const id = (k: string) => {
        const b = outline.nodes.find((n) => n.role === 'button' && words[k].test(n.name));
        if (!b) throw new Error(`no "${k}" button`);
        return b.id;
      };
      for (const k of ['C', '2', '4', '9', '9', '*', '1', '8', '/', '1', '0', '0', '=']) {
        await step({ tool: 'system_ui_act', app: 'Calculator', id: id(k), action: 'press' });
        // The person clicks FriedLiver's chat part way: the presses go on, unasked.
        if (k === '*') await friedliver!.click();
      }
      const shown = await find('Calculator', (n) => n.role !== 'button' && /449[.,]82/.test(`${n.name} ${n.value ?? ''}`), 'the answer 449.82', 4);
      expect(`${shown.name} ${shown.value ?? ''}`).toMatch(/449[.,]82/);
    });
    expect(r.misses).toEqual([]);
    expect(r.result).toBe('done');
    expect(r.cards).toEqual([]);
    quit(['win32calc', 'CalculatorApp']);
  }, 300_000);

  it('3. the weather, from a local page in the browser', async () => {
    const installed = JSON.parse(await (await sys.prepare({ tool: 'system_apps' })).run(new AbortController().signal)) as { installed: string[] };
    const browser = installed.installed.find((n) => /^google chrome$/i.test(n)) ?? installed.installed.find((n) => /^microsoft edge$/i.test(n));
    expect(browser, installed.installed.join(', ')).toBeDefined();
    const r = await request(sys, `What's the weather in Pune? Look at ${url} in ${browser}`, async ({ step, find, check }) => {
      const opened = await step({ tool: 'system_open', url, in: browser! });
      check(/started loading|window shows/.test(opened), `system_open said "${opened}"`);
      // Named as the person named it ("Google Chrome"), though it runs as chrome.exe.
      const now = await find(browser!, (n) => /31\s*°C/.test(`${n.name} ${n.value ?? ''}`), 'the temperature on the page', 8);
      expect(now.name).toMatch(/31\s*°C/);
    });
    expect(r.misses).toEqual([]);
    expect(r.result).toBe('done');
    expect(r.cards).toEqual([]);
    quit(['chrome', 'msedge']);
  }, 300_000);

  it('4. a Trip folder on the Desktop and a note in it, through Save As', async () => {
    const r = await request(sys, 'In Notepad write "passport, charger, tickets" and save it as note.txt in a new folder called Trip on my Desktop', async ({ step, find }) => {
      await step({ tool: 'system_open', app: 'Notepad' });
      const area = await find('Notepad', notepadText, 'Notepad\'s text', 3);
      await step({ tool: 'system_ui_act', app: 'Notepad', id: area.id, action: 'set_value', value: 'passport, charger, tickets' });
      await step({ tool: 'system_ui_keys', app: 'Notepad', keys: 'ctrl+s' });
      const fileName = (n: OutlineNode) => n.role === 'text field' && /^File name/i.test(n.name);
      let name = await find('Notepad', fileName, 'the Save As dialog\'s file name', 6);
      await step({ tool: 'system_ui_act', app: 'Notepad', id: name.id, action: 'set_value', value: desktop });
      // Return in Save As goes to that folder: it saves or opens, it never "sends", so Do it does not stop for it.
      await step({ tool: 'system_ui_keys', app: 'Notepad', keys: 'return' });
      await sleep(1000);
      const newFolder = await find('Notepad', (n) => n.role === 'button' && /^New folder$/i.test(n.name), 'the dialog\'s New folder button', 6);
      // The person clicks FriedLiver's chat while the dialog is up: FriedLiver's window is in front now, and what follows
      // must still reach Notepad's Save As (the dialog is Notepad's front window), and goes on unasked.
      await friedliver!.click();
      await step({ tool: 'system_ui_act', app: 'Notepad', id: newFolder.id, action: 'press' });
      await sleep(1000);
      // The new folder waits to be named, "New folder" selected: typed over, then Return.
      await step({ tool: 'system_ui_type', app: 'Notepad', text: 'Trip\n' });
      for (let i = 0; i < 20 && !existsSync(trip); i++) await sleep(300);
      expect(existsSync(trip)).toBe(true);
      name = await find('Notepad', fileName, 'the file name again', 4);
      await step({ tool: 'system_ui_act', app: 'Notepad', id: name.id, action: 'set_value', value: 'Trip' });
      // The person clicks into another app meanwhile: that is taking over, so the next step asks (the one card here).
      // Allowed on FriedLiver's card, whose click moved the keyboard to FriedLiver, it is not refused as "the target
      // changed", and the key reaches the dialog behind FriedLiver.
      await other.click();
      await step({ tool: 'system_ui_keys', app: 'Notepad', keys: 'return' });
      await sleep(1000);
      name = await find('Notepad', fileName, 'the file name inside Trip', 4);
      await step({ tool: 'system_ui_act', app: 'Notepad', id: name.id, action: 'set_value', value: 'note.txt' });
      await step({ tool: 'system_ui_keys', app: 'Notepad', keys: 'return' });
      const note = path.join(trip, 'note.txt');
      for (let i = 0; i < 30 && !existsSync(note); i++) await sleep(300);
      expect(readFileSync(note, 'utf8').replace(/^\uFEFF/, '')).toBe('passport, charger, tickets');
    });
    expect(r.misses).toEqual([]);
    expect(r.result).toBe('done');
    // Only the take-over into another app asks; the person's clicks on FriedLiver never do.
    expect(r.cards.map((c) => c.why)).toEqual([expect.stringMatching(/took over/)]);
    quit(['notepad']);
  }, 600_000);

  // A tester's run (2026-12-17): with FriedLiver minimized, a waiting approval gave no sign at all. FriedLiver's window
  // (its stand-in) is really minimized; the person must be told by the system's notification, and the window stays down.
  it('8. FriedLiver minimized: a waiting decision is said by the system\'s notification', async () => {
    const MIN = String.raw`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlMin { [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); }'
$p = Get-Process -Id ([int]$env:FL_PID)
if ($env:FL_ACT -eq 'min') { [void][FlMin]::ShowWindow($p.MainWindowHandle, 6); Start-Sleep -Milliseconds 500 }
if ($env:FL_ACT -eq 'restore') { [void][FlMin]::ShowWindow($p.MainWindowHandle, 9) }
[FlMin]::IsIconic($p.MainWindowHandle)`;
    const HISTORY = String.raw`[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
$h = [Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($app)
@($h | ForEach-Object { $_.Content.GetXml() }) -join "
"`;
    try {
      expect(ps(MIN, { FL_PID: String(friedliver!.pid), FL_ACT: 'min' }).trim()).toBe('True');
      await sys.waitingAlert({ body: 'Claude wants to use Notepad', careful: false, pids: [friedliver!.pid] });
      await sleep(1500);
      const shown = ps(HISTORY);
      console.log(`[minimized] toast history: ${shown.slice(0, 400)}`);
      expect(shown).toMatch(/FriedLiver is waiting for you/);
      // (Windows' toast may show the dash as a hyphen.)
      expect(shown).toMatch(/Claude wants to use Notepad [—-] open FriedLiver to allow or deny\./);
      // Said, not pulled up over the person's work: still minimized.
      expect(ps(MIN, { FL_PID: String(friedliver!.pid), FL_ACT: 'check' }).trim()).toBe('True');
    } finally {
      ps(MIN, { FL_PID: String(friedliver!.pid), FL_ACT: 'restore' });
    }
  }, 120_000);

  // A tester's run (2026-12-17): working in the background, Chrome behind another window looked empty to the agent.
  it('7. in the background, a browser behind another window is still listed and read', async () => {
    const installed = JSON.parse(await (await sys.prepare({ tool: 'system_apps' })).run(new AbortController().signal)) as { installed: string[] };
    const browser = installed.installed.find((n) => /^google chrome$/i.test(n)) ?? installed.installed.find((n) => /^microsoft edge$/i.test(n));
    expect(browser, installed.installed.join(', ')).toBeDefined();
    const bg = new SystemControl({ home: os.homedir(), shotsBase: mkdtempSync(path.join(os.tmpdir(), 'fl-real-run-')), whileIWork: () => 'background', appControl: () => 'doit', ownPids: () => [friedliver!.pid] });
    try {
      const r = await request(bg, `What's the weather on ${url}? (${browser} is behind my other work)`, async ({ step, find }) => {
        await step({ tool: 'system_open', url, in: browser! });
        await sleep(2000);
        // The person goes back to their own app: the browser is behind it now.
        await other.click();
        const apps = JSON.parse(await step({ tool: 'system_apps' })) as { running: string[] };
        expect(apps.running.map((a) => a.toLowerCase())).toEqual(expect.arrayContaining([expect.stringMatching(/^(chrome|msedge)$/)]));
        const now = await find(browser!, (n) => /31\s*°C/.test(`${n.name} ${n.value ?? ''}`), 'the temperature, with the browser behind', 3);
        expect(now.name).toMatch(/31\s*°C/);
      });
      expect(r.result).toBe('done');
    } finally {
      await bg.dispose();
      quit(['chrome', 'msedge']);
    }
  }, 300_000);

  // A tester's Kayak run (2026-12-17): the booking dialog was past the read limit; it took 3 more reads to find its button.
  it('6. a booking dialog over a long page: one read of the window has the dialog first, its button included', async () => {
    const installed = JSON.parse(await (await sys.prepare({ tool: 'system_apps' })).run(new AbortController().signal)) as { installed: string[] };
    const browser = installed.installed.find((n) => /^google chrome$/i.test(n)) ?? installed.installed.find((n) => /^microsoft edge$/i.test(n));
    expect(browser, installed.installed.join(', ')).toBeDefined();
    const booking = url.replace(/\/weather$/, '/booking');
    const r = await request(sys, `Book the cheapest flight on ${booking} in ${browser} (stop before paying)`, async ({ step }) => {
      await step({ tool: 'system_open', url: booking, in: browser! });
      let outline: ReturnType<typeof parseOutline> | undefined;
      let reads = 0;
      // The page loading: a whole-window read a second apart until it shows the page; never a read inside a container.
      for (; reads < 10; reads++) {
        outline = parseOutline(await step({ tool: 'system_ui_read', app: browser! }));
        if (outline.nodes.some((n) => /Flight 1\b|Book your flight/.test(n.name))) break;
        await sleep(1000);
      }
      const nodes = outline!.nodes;
      const button = nodes.findIndex((n) => n.role === 'button' && /Book on EaseMyTrip/.test(n.name));
      expect(button, nodes.slice(0, 40).map((n) => `${n.id} ${n.role} ${n.name}`).join('\n')).toBeGreaterThanOrEqual(0);
      // The dialog comes before the page behind it.
      const dialog = nodes.findIndex((n) => n.role === 'dialog' && /Book your flight/.test(n.name));
      expect(dialog).toBeGreaterThanOrEqual(0);
      expect(dialog).toBeLessThan(nodes.findIndex((n) => /View deal 1\b/.test(n.name)) >>> 0);
    });
    expect(r.result).toBe('done');
    quit(['chrome', 'msedge']);
  }, 300_000);

  // A tester's run (2026-12-17): with two Notepads open, the tools acted on the old one and overwrote its unsaved list.
  it('5. two Notepads: work in the new one, the old one\'s unsaved list is untouched; replacing that list asks', async () => {
    quit(['notepad']);
    // The person's own Notepad with an unsaved list, made by another chat (its own SystemControl).
    const theirs = new SystemControl({ home: os.homedir(), shotsBase: mkdtempSync(path.join(os.tmpdir(), 'fl-real-run-')), whileIWork: () => 'pause', appControl: () => 'doit', ownPids: () => [friedliver!.pid] });
    try {
      const old = realRun(theirs, 'Open Notepad and write my shopping list');
      await old.step({ tool: 'system_open', app: 'Notepad' });
      const oldArea = await old.find('Notepad', notepadText, 'the first Notepad\'s text');
      await old.step({ tool: 'system_ui_act', app: 'Notepad', id: oldArea.id, action: 'set_value', value: 'Shopping list\nmilk\neggs' });
      const r = await request(sys, 'Open a new Notepad and write: call mom', async ({ step, find, first, check }) => {
        await step({ tool: 'system_open', app: 'Notepad' });
        const area = await first('Notepad', notepadText, 'the new Notepad\'s text');
        check(!/milk/.test(area.value ?? ''), `the first read showed the old Notepad: ${area.value ?? ''}`);
        await step({ tool: 'system_ui_act', app: 'Notepad', id: area.id, action: 'focus' });
        // The person looks at the chat: Notepad is no longer in front, and the old one may be next behind FriedLiver.
        await friedliver!.click();
        await step({ tool: 'system_ui_type', app: 'Notepad', text: 'call mom' });
        const after = await find('Notepad', (n) => notepadText(n) && /call mom/.test(n.value ?? ''), 'the note in the new Notepad', 3);
        expect(after.value).not.toMatch(/milk/);
      });
      expect(r.misses).toEqual([]);
      expect(r.result).toBe('done');
      // Nothing about the person's list asks; only the harness's own click may read as a take-over (as in 4.).
      expect(r.cards.filter((c) => !/took over/.test(c.why))).toEqual([]);
      // The old one still holds the list, and nothing else.
      const kept = await old.find('Notepad', (n) => notepadText(n) && /milk/.test(n.value ?? ''), 'the list in the first Notepad', 3);
      expect(kept.value).toMatch(/Shopping list\s+milk\s+eggs/);
      expect(kept.value).not.toMatch(/call mom/);
      // Filling that list with other words replaces it: it asks, though the chat is in Do it.
      const replace = realRun(theirs, 'Put bread in my list');
      await replace.step({ tool: 'system_ui_act', app: 'Notepad', id: kept.id, action: 'set_value', value: 'bread' });
      expect(replace.report.cards.map((c) => c.why)).toEqual([expect.stringMatching(/replaces text already in the document/)]);
    } finally {
      await theirs.dispose();
      quit(['notepad']);
    }
  }, 600_000);
});

// ---- macOS: the input watcher and app names ----

describe.runIf(ON && MAC)('FriedLiver\'s own windows and app names on a real Mac', () => {
  let helper = '';
  let poster = '';
  beforeAll(() => {
    const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-real-run-'));
    execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 600_000 });
    helper = path.join(bin, 'friedliver-ui');
    writeFileSync(path.join(bin, 'click.swift'), [
      'import CoreGraphics',
      'let x = Double(CommandLine.arguments[1])!, y = Double(CommandLine.arguments[2])!',
      'let src = CGEventSource(stateID: .hidSystemState)',
      'for t in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] { CGEvent(mouseEventSource: src, mouseType: t, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left)!.post(tap: .cghidEventTap); usleep(80000) }',
    ].join('\n'));
    execFileSync('/usr/bin/swiftc', ['-o', path.join(bin, 'click'), path.join(bin, 'click.swift')], { timeout: 300_000 });
    poster = path.join(bin, 'click');
  }, 900_000);

  it('a click in FriedLiver\'s window is "own"; a click in another app is the person taking over', async () => {
    // A document, so TextEdit's window is its own (not the open panel another process draws for it).
    const doc = path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-real-run-')), 'friedliver.txt');
    writeFileSync(doc, 'FriedLiver stands in here');
    execFileSync('/usr/bin/open', ['-a', 'TextEdit', doc]);
    execFileSync('/usr/bin/open', ['-a', 'Calculator']);
    await sleep(4000);
    const pid = (name: string) => Number(execFileSync('/usr/bin/pgrep', ['-x', name], { encoding: 'utf8' }).trim().split('\n')[0]);
    const frame = (name: string) =>
      execFileSync('/usr/bin/osascript', ['-e', `tell application "System Events" to tell process "${name}" to get {position, size} of window 1`], { encoding: 'utf8' }).trim().split(/,\s*/).map(Number);
    // TextEdit plays FriedLiver here: its pid is passed as one of FriedLiver's own.
    const watch = spawn(helper, ['watch', String(process.pid), String(pid('TextEdit'))], { stdio: ['pipe', 'pipe', 'ignore'] });
    const lines: string[] = [];
    watch.stdout.on('data', (b: Buffer) => lines.push(...b.toString('utf8').split('\n').filter(Boolean)));
    for (let i = 0; i < 50 && !lines.includes('ready'); i++) await sleep(100);
    expect(lines).toContain('ready');
    const click = async (name: string) => {
      execFileSync('/usr/bin/osascript', ['-e', `tell application "${name}" to activate`]);
      await sleep(800);
      const [x, y, w, h] = frame(name);
      lines.length = 0;
      execFileSync(poster, [String(x + w / 2), String(y + Math.min(h - 10, 60))]);
      await sleep(800);
      return [...lines];
    };
    const own = await click('TextEdit');
    expect(own).toContain('own');
    expect(own).not.toContain('input');
    const theirs = await click('Calculator');
    expect(theirs).toContain('input');
    watch.stdin.end();
    watch.kill();
    execFileSync('/usr/bin/pkill', ['-x', 'Calculator']);
    execFileSync('/usr/bin/pkill', ['-x', 'TextEdit']);
  }, 120_000);

  it('system_open waits for the window, and the name it was given reaches the app', async () => {
    const sys = new SystemControl({ home: os.homedir(), shotsBase: mkdtempSync(path.join(os.tmpdir(), 'fl-real-run-')), uiHelper: helper });
    const said = await (await sys.prepare({ tool: 'system_open', app: 'Calculator' })).run(new AbortController().signal);
    expect(said).toMatch(/window is up/);
    // "calculator" in another case, and Chrome by its short name where it is installed.
    expect((await sys.prepare({ tool: 'system_ui_read', app: 'calculator' })).target).toBe('app:Calculator');
    // TextEdit, named with a space and in another case.
    await (await sys.prepare({ tool: 'system_open', app: 'TextEdit' })).run(new AbortController().signal);
    expect((await sys.prepare({ tool: 'system_ui_read', app: 'text edit' })).target).toBe('app:TextEdit');
    execFileSync('/usr/bin/pkill', ['-x', 'TextEdit']);
    // Chrome by its short name, where this runner can start it (its copy may not open before the scenario's step has).
    const chrome = existsSync('/Applications/Google Chrome.app') ? await sys.prepare({ tool: 'system_open', app: 'Chrome' }).then((p) => p.run(new AbortController().signal)).catch((err: unknown) => (console.log(`::warning::Chrome did not open here: ${String(err)}`), '')) : '';
    if (chrome) {
      expect((await sys.prepare({ tool: 'system_ui_read', app: 'Chrome' })).target).toBe('app:Google Chrome');
      execFileSync('/usr/bin/osascript', ['-e', 'quit app "Google Chrome"']);
    }
    execFileSync('/usr/bin/pkill', ['-x', 'Calculator']);
    await sys.dispose();
  }, 120_000);
});
