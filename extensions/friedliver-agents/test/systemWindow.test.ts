// system_window (tile, full screen, maximize, restore, minimize) and system_ui_point's drawn stroke (`path`): the
// argument checks, the card, the helper's requests and the second check in the background, with the helper (on
// Windows, PowerShell) mocked; then, where FRIEDLIVER_SYSTEM_SMOKE is set on CI's Mac and Windows runners, the real
// helper on real windows: a window tiled left and right, maximized, made full screen, minimized and restored, and a
// stroke drawn in a canvas.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { plainWindow, weighs } from './letGo';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { TOOLS } from '../src/bridge/mcp';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { PS, PS_LOADER, powershell, spawnRunner, SystemControl, systemSettings, windowPlace, windowWords, type Exec, type ExecResult, type WindowState } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { isUiTool, POINTER_LIMITS, smoothPath, SYSTEM_TOOLS, type SystemTool, WINDOW_ACTIONS } from '../src/shared/system';
import { windowCheck } from '../src/shared/secondCheck';

const signal = new AbortController().signal;
const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({ apps: [{ name: 'Google Chrome', pid: 601 }, { name: 'Code', pid: 602 }, { name: 'FriedLiver', pid: 604 }], windows: [] });
const SCREEN = { x: 0, y: 25, width: 1920, height: 1050 };
const AREA = { window: 77, width: 1800, height: 1000, scale: 1, role: 'group', name: '', area: true, secure: false };

function control(reply: (e: Exec) => object | undefined, platform: NodeJS.Platform = 'darwin') {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform,
    home: platform === 'win32' ? 'C:\\Users\\me' : '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiHelper: HELPER,
    ...(platform === 'win32' ? { env: { SystemRoot: 'C:\\Windows' } } : {}),
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (platform === 'win32') {
        const { script, data } = decodePs(e);
        if (script.includes('Get-Process') && !script.includes('[FlWin]') && !script.includes('[FlUi]')) return { code: 0, stdout: JSON.stringify([{ id: 701, name: 'chrome', title: 'Chrome' }, { id: 703, name: 'FriedLiver', title: 'FriedLiver' }]), stderr: '' };
        if (script === PS.uiRead && weighs(data.depth)) return { code: 0, stdout: JSON.stringify({ trusted: true, ...plainWindow({ words: 'A board to draw on' }) }) + '\r\n', stderr: '' };
        return { code: 0, stdout: JSON.stringify(reply({ ...e, input: JSON.stringify({ script, data }) }) ?? {}) + '\r\n', stderr: '' };
      }
      if (e.args.join(' ').includes('NSRunningApplication.running')) return { code: 0, stdout: JSON.stringify(reply(e)), stderr: '' };
      if (e.file !== HELPER) return { code: 0, stdout: RUNNING, stderr: '' };
      if (e.args[0] === 'read' && weighs(e.args[4])) return { code: 0, stdout: JSON.stringify({ trusted: true, ...plainWindow() }) + '\n', stderr: '' };
      return { code: 0, stdout: JSON.stringify({ trusted: true, ...reply(e) }) + '\n', stderr: '' };
    },
  });
  return { sys, runs, helper: () => runs.filter((r) => r.file === HELPER) };
}

function decodePs(e: Exec): { script: string; data: Record<string, unknown> } {
  const i = e.args.indexOf('-EncodedCommand');
  const command = Buffer.from(e.args[i + 1], 'base64').toString('utf16le');
  if (command !== PS_LOADER) return { script: command, data: JSON.parse(Buffer.from(e.input!, 'base64').toString('utf8')) };
  const [script, data] = e.input!.split('\n');
  return { script: Buffer.from(script, 'base64').toString('utf8'), data: JSON.parse(Buffer.from(data, 'base64').toString('utf8')) };
}

describe('system_window arguments and lists', () => {
  it('takes an app and one of the six actions, nothing else', () => {
    for (const action of WINDOW_ACTIONS) expect(parseCall('system_window', { app: 'Google Chrome', action })).toEqual({ tool: 'system_window', app: 'Google Chrome', action });
    for (const bad of [{ app: 'Chrome' }, { app: 'Chrome', action: 'close' }, { app: 'Chrome', action: 'tile_left', x: 1 }, { action: 'maximize' }, { app: 'Chr\nome', action: 'maximize' }]) {
      expect(parseCall('system_window', bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('acts inside other apps: on by default, offered with its actions, on the Mac and Windows', () => {
    expect(SYSTEM_TOOLS).toContain('system_window');
    expect(isUiTool('system_window')).toBe(true);
    expect(systemSettings(() => undefined).tools.system_window).toBe(true);
    const tool = TOOLS.find((t) => t.name === 'system_window')!;
    expect(tool.description).toMatch(/tile_left/);
    expect(tool.description).toMatch(/FriedLiver's own windows are refused/);
    expect(tool.inputSchema).toMatchObject({ required: ['app', 'action'], properties: { action: { enum: [...WINDOW_ACTIONS] } } });
  });

  it('says where a window is on its screen, within a few points', () => {
    const at = (x: number, y: number, width: number, height: number, more: Partial<WindowState> = {}): WindowState => ({ x, y, width, height, screen: SCREEN, ...more });
    expect(windowPlace(at(0, 25, 960, 1050))).toBe('the left half');
    expect(windowPlace(at(960, 25, 960, 1050))).toBe('the right half');
    expect(windowPlace(at(0, 25, 1920, 1050))).toBe('the whole screen');
    // A quarter each: one screen split four ways.
    expect(windowPlace(at(0, 25, 960, 525))).toBe('the top-left quarter');
    expect(windowPlace(at(960, 25, 960, 525))).toBe('the top-right quarter');
    expect(windowPlace(at(0, 550, 960, 525))).toBe('the bottom-left quarter');
    expect(windowPlace(at(960, 550, 960, 525))).toBe('the bottom-right quarter');
    expect(windowPlace(at(0, 0, 1920, 1080, { fullScreen: true }))).toBe('full screen');
    expect(windowPlace(at(200, 200, 800, 600))).toBe('');
    expect(windowWords('Chrome', at(960, 25, 960, 1050))).toBe("Chrome's window is now 960 × 1050 at (960, 25), the right half; the screen's usable area is 1920 × 1050.");
    expect(windowWords('Chrome', at(0, 0, 0, 0, { minimized: true }))).toBe("Chrome's window is minimized.");
  });
});

describe('SystemControl: system_window', () => {
  it('on the Mac: the helper arranges the front window, risk none, and says where it is now', async () => {
    const { sys, helper } = control(() => ({ ok: true, x: 0, y: 25, width: 960, height: 1050, screen: SCREEN, fullScreen: false, minimized: false }));
    const p = await sys.prepare({ tool: 'system_window', app: 'google chrome', action: 'tile_left' });
    expect(p).toMatchObject({ target: 'app:Google Chrome', text: "Tile Google Chrome's window to the left half of the screen", risk: 'none', once: false });
    expect(helper()).toEqual([]);
    expect(await p.run(signal)).toBe("Done: Tile Google Chrome's window to the left half of the screen. Google Chrome's window is now 960 × 1050 at (0, 25), the left half; the screen's usable area is 1920 × 1050.");
    expect(helper()[0].args).toEqual(['arrange', '601', 'tile_left']);
    for (const action of WINDOW_ACTIONS.filter((a) => a !== 'quit')) expect((await sys.prepare({ tool: 'system_window', app: 'Code', action })).text).toMatch(/Code's window/);
    expect(await sys.windowState('Code')).toMatchObject({ width: 960 });
    expect(helper().at(-1)!.args).toEqual(['arrange', '602', 'frame']);
  });

  it('quits an app by asking it, never by force, and says so only once it has gone', async () => {
    let gone = true;
    let script = '';
    const { sys } = control((e) => ((script = e.args.join(' ')), { gone }));
    const quit = await sys.prepare({ tool: 'system_window', app: 'Code', action: 'quit' });
    expect(quit).toMatchObject({ target: 'app:Code', text: 'Quit Code (it asks first about anything not saved)' });
    expect(await quit.run(signal)).toBe('Done: Code has quit.');
    expect(script).toMatch(/app\.terminate;/);
    expect(script).not.toMatch(/forceTerminate/);
    gone = false;
    await expect((await sys.prepare({ tool: 'system_window', app: 'Code', action: 'quit' })).run(signal)).rejects.toThrow(/still open.*not saved/);
    await expect(sys.prepare({ tool: 'system_window', app: 'FriedLiver', action: 'quit' })).rejects.toThrow(/its own windows/);
    const win = control(() => ({ ok: true }), 'win32');
    await expect(win.sys.prepare({ tool: 'system_window', app: 'chrome', action: 'quit' })).rejects.toThrow(/only on the Mac/);
  });

  it("refuses FriedLiver's own windows and says what the helper refused", async () => {
    const { sys } = control(() => ({ error: 'nowindow' }));
    await expect(sys.prepare({ tool: 'system_window', app: 'FriedLiver', action: 'maximize' })).rejects.toThrow(/its own windows/);
    await expect((await sys.prepare({ tool: 'system_window', app: 'Code', action: 'maximize' })).run(signal)).rejects.toThrow(/did not take it: nowindow/);
  });

  it('on Windows: the fixed script with the action as data, behind the loader', async () => {
    let seen: { script: string; data: Record<string, unknown> } | undefined;
    const { sys } = control((e) => {
      seen = JSON.parse(e.input!) as typeof seen;
      return { ok: true, x: 960, y: 0, width: 960, height: 1040, screen: { x: 0, y: 0, width: 1920, height: 1040 }, maximized: false, minimized: false, fullScreen: false };
    }, 'win32');
    const p = await sys.prepare({ tool: 'system_window', app: 'chrome', action: 'tile_right' });
    expect(await p.run(signal)).toMatch(/the right half/);
    // Short enough to go inline after the prelude: the fixed script, the action only in the data.
    expect(seen!.script.endsWith(PS.uiArrange)).toBe(true);
    expect(seen!.data).toEqual({ pid: 701, action: 'tile_right' });
    // Placed on the work area by SetWindowPos and ShowWindow on the process's main window; nothing pressed or typed.
    for (const part of ['SetWindowPos', 'ShowWindow', 'GetMonitorInfo', 'DwmGetWindowAttribute', 'MainWindowHandle']) expect(PS.uiArrange).toContain(part);
    expect(PS.uiArrange).not.toMatch(/SendInput|SendKeys|keybd_event/);
    const e = powershell(PS.uiArrange, { pid: 1, action: 'maximize' }, { SystemRoot: 'C:\\Windows' });
    expect([e.file, ...e.args].join(' ').length).toBeLessThan(30_000);
  });
});

describe('the second check for system_window in the background', () => {
  it('moving windows is grounded only in the person\'s words', () => {
    expect(windowCheck('split the window and open Chrome')).toBeUndefined();
    expect(windowCheck('open both in full window')).toBeUndefined();
    expect(windowCheck('maximize Chrome')).toBeUndefined();
    expect(windowCheck('find the cheapest flight to Delhi')).toMatch(/^You didn't ask for this: nothing you wrote asks to move or resize windows/);
  });

  function bridge(request: string, whileIWork: 'background' | 'pause') {
    const { sys } = control(() => ({ ok: true, x: 0, y: 25, width: 960, height: 1050, screen: SCREEN }));
    const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: 'Task', cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 };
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
      system: { settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork, secondCheck: 'rules', tools }), prepare: (call) => sys.prepare(call), audit: () => {}, done: () => {} },
    };
    const requests = new BridgeRequests(host);
    const cards = () => state.chats[0].items.filter((i): i is BridgeItem => i.kind === 'bridge');
    return { requests, cards, chat };
  }

  const call: SystemCall = { tool: 'system_window', app: 'Code', action: 'tile_left' };

  it('in the background, asks with "You didn\'t ask for this" when the person never asked to arrange windows', async () => {
    const { requests, cards, chat } = bridge('look up the cheapest flight to Delhi', 'background');
    let ran = false;
    const p = requests.call(chat.id, call, signal).then(() => (ran = true), () => undefined);
    for (let i = 0; i < 100 && !cards().length; i++) await new Promise((r) => setTimeout(r, 10));
    expect(cards()[0]).toMatchObject({ state: 'awaiting', once: true });
    expect(cards()[0].guard).toMatch(/^You didn't ask for this/);
    requests.answer(cards()[0].requestId, 'deny');
    await p;
    expect(ran).toBe(false);
  });

  it('goes ahead when the person asked for it in their own words, or when FriedLiver may use the screen', async () => {
    for (const [request, mode] of [['split the window and open Chrome', 'background'], ['look up a flight', 'pause']] as const) {
      const { requests, cards, chat } = bridge(request, mode);
      expect(await requests.call(chat.id, call, signal)).toMatch(/(?:^|\n\n)Done: Tile Code's window to the left half/);
      expect(cards()[0]).toMatchObject({ state: 'allowed', auto: 'Do it' });
    }
  });
});

describe('system_ui_point path: a drawn stroke', () => {
  it('takes 2 to 200 whole-pixel points; x and y, if given, are the first', () => {
    const points = [[10, 20], [30, 40], [50, 45]];
    expect(parseCall('system_ui_point', { app: 'Paint', action: 'path', points })).toEqual({ tool: 'system_ui_point', app: 'Paint', action: 'path', x: 10, y: 20, points });
    expect(parseCall('system_ui_point', { app: 'Paint', action: 'path', x: 10, y: 20, points })).not.toBeNull();
    const many = Array.from({ length: POINTER_LIMITS.pathPoints }, (_, i) => [i, i]);
    expect(parseCall('system_ui_point', { app: 'Paint', action: 'path', points: many })).not.toBeNull();
    for (const bad of [
      { points: [[1, 1]] },
      { points: [...many, [1, 1]] },
      { points: [[1, 1], [2.5, 2]] },
      { points: [[1, 1], [-1, 2]] },
      { points: [[1, 1], [2, 2, 3]] },
      { points: '1,1;2,2' },
      { points: [[1, 1], [2, 2]], x: 5, y: 1 },
      { points: [[1, 1], [2, 2]], to_x: 3 },
    ]) {
      expect(parseCall('system_ui_point', { app: 'Paint', action: 'path', ...bad }), JSON.stringify(bad)).toBeNull();
    }
  });

  it('is smoothed: a curve through the points, ends kept, inside their box, a point every few pixels', () => {
    const pts: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];
    const s = smoothPath(pts);
    expect(s[0]).toEqual([0, 0]);
    expect(s.at(-1)).toEqual([0, 100]);
    expect(s.length).toBeGreaterThan(60);
    for (const [x, y] of s) expect(x >= 0 && x <= 100 && y >= 0 && y <= 100 && Number.isInteger(x) && Number.isInteger(y)).toBe(true);
    for (let i = 1; i < s.length; i++) expect(Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1])).toBeLessThanOrEqual(8);
    expect(smoothPath(Array.from({ length: 200 }, (_, i) => [i * 100, (i % 2) * 3000] as [number, number])).length).toBeLessThanOrEqual(POINTER_LIMITS.pathSmoothed);
  });

  it('on the Mac: both ends looked at first, then the smoothed stroke on stdin, as a drag on its card', async () => {
    const { sys, helper } = control((e) => (e.args[0] === 'point' ? AREA : { ok: true, window: 77 }));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Code', action: 'path', x: 10, y: 20, points: [[10, 20], [200, 20], [200, 300]] });
    expect(p).toMatchObject({ text: 'Draw a stroke through 3 points from (10, 20) to (200, 300) on an unnamed area', risk: 'none' });
    expect(helper().map((e) => e.args)).toEqual([['point', '602', '10', '20'], ['point', '602', '200', '300']]);
    await p.run(signal);
    const act = helper().at(-1)!;
    expect(act.args).toEqual(['pointer', '602', 'path', '10', '20', '0', '0']);
    const sent = JSON.parse(act.input!) as { window: number; role: string; name: string; path: [number, number][] };
    expect(sent).toMatchObject({ window: 77, role: 'group', name: '' });
    expect(sent.path[0]).toEqual([10, 20]);
    expect(sent.path.at(-1)).toEqual([200, 300]);
    expect(sent.path.length).toBeGreaterThan(50);
  });

  it('refuses a point outside the window, and a stroke that ends on a password field or a Pay button asks', async () => {
    const { sys } = control(() => AREA);
    await expect(sys.prepare({ tool: 'system_ui_point', app: 'Code', action: 'path', x: 10, y: 20, points: [[10, 20], [5000, 20]] })).rejects.toThrow(/outside Code's front window/);
    const secure = control((e) => (e.args[0] === 'point' && e.args[2] === '300' ? { ...AREA, secure: true } : AREA));
    await expect(secure.sys.prepare({ tool: 'system_ui_point', app: 'Code', action: 'path', x: 10, y: 20, points: [[10, 20], [300, 300]] })).rejects.toThrow(/password field/);
    const pay = control((e) => (e.args[0] === 'point' && e.args[2] === '300' ? { ...AREA, role: 'button', name: 'Pay now', area: false } : AREA));
    expect(await pay.sys.prepare({ tool: 'system_ui_point', app: 'Code', action: 'path', x: 10, y: 20, points: [[10, 20], [300, 300]] })).toMatchObject({ risk: 'money', once: true });
  });

  it('on Windows: the stroke as "x,y;x,y" data for PtPointer, which checks every point and lets go', async () => {
    const seen: { script: string; data: Record<string, unknown> }[] = [];
    const { sys } = control((e) => {
      const d = JSON.parse(e.input!) as { script: string; data: Record<string, unknown> };
      seen.push(d);
      return d.script === PS.uiPoint ? { ...AREA, shot: 701 } : { ok: true };
    }, 'win32');
    await (await sys.prepare({ tool: 'system_ui_point', app: 'chrome', action: 'path', x: 1, y: 2, points: [[1, 2], [40, 50]] })).run(signal);
    const act = seen.at(-1)!;
    expect(act.script).toBe(PS.uiPointer);
    expect(act.data).toMatchObject({ pid: 701, action: 'path', x: 1, y: 2 });
    expect((act.data.expected as { path: number[][] }).path[0]).toEqual([1, 2]);
    expect(PS.uiPointer).toContain('$d.expected.path');
    for (const part of ['static List<int[]> Stroke(string path)', 'static bool Draw(List<int[]> screen)', '"path" }']) expect(PS.uiPointer).toContain(part);
  });
});

// ---- Real windows (CI's Mac and Windows runners) ----

const SMOKE = !!process.env.FRIEDLIVER_SYSTEM_SMOKE;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.runIf(SMOKE && process.platform === 'darwin')('system_window and a drawn stroke on a real Mac', () => {
  let sys: SystemControl;
  let helper = '';
  beforeAll(() => {
    const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
    execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 900_000 });
    helper = path.join(bin, 'friedliver-ui');
    sys = new SystemControl({ home: os.homedir(), shotsBase: os.tmpdir(), uiHelper: helper });
  }, 900_000);
  afterAll(() => {
    for (const app of ['TextEdit', 'FL Whiteboard']) {
      try {
        execFileSync('/usr/bin/pkill', ['-x', app]);
      } catch {
        // Not running.
      }
    }
  });

  it('tiles TextEdit left and right, maximizes it, makes it full screen, minimizes and restores it', async () => {
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-window-')), 'window.txt');
    writeFileSync(file, 'arranged by FriedLiver');
    execFileSync('/usr/bin/open', ['-a', 'TextEdit', file]);
    await sleep(4000);
    let said = '';
    const run = async (action: (typeof WINDOW_ACTIONS)[number]) => {
      said = await (await sys.prepare({ tool: 'system_window', app: 'TextEdit', action })).run(signal);
      const now = await sys.windowState('TextEdit');
      console.log(`${action}: ${said} ${JSON.stringify(now)}`);
      return now;
    };
    expect(windowPlace(await run('tile_left'))).toBe('the left half');
    expect(windowPlace(await run('tile_right'))).toBe('the right half');
    expect(windowPlace(await run('maximize'))).toBe('the whole screen');
    expect((await run('full_screen')).fullScreen).toBe(true);
    expect((await run('restore')).fullScreen).toBe(false);
    // Read back from the same window it minimized (a minimized window is no longer the app's main window, so a fresh
    // read can land on another TextEdit window).
    await run('minimize');
    expect(said).toMatch(/TextEdit's window is minimized\./);
    const back = await run('restore');
    expect(back.minimized).toBe(false);
    expect(back.width).toBeGreaterThan(100);
  }, 120_000);

  it('50 reads of Chrome in a row: its page stays in the outline and Chrome still comes to the front', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-chrome-reads-'));
    const page = path.join(dir, 'probe.html');
    writeFileSync(page, '<!doctype html><title>Probe page</title><h1>Probe heading</h1><button>Probe button</button>');
    // As the scenario's setup does before Chrome's first start: without it, macOS's first-open question for an app
    // from the internet (a CoreServicesUIAgent window) came up over Chrome here and stayed on top for every later step
    // (CI 49698263541: this test hung, then coverage and both scenarios found that window over Chrome).
    try {
      execFileSync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', '/Applications/Google Chrome.app'], { stdio: 'ignore' });
    } catch {
      // Not quarantined, or not ours to change: the reads below say if Chrome cannot be used.
    }
    // Its own profile, so nothing of the runner's Chrome comes into it.
    execFileSync('/usr/bin/open', ['-na', 'Google Chrome', '--args', `--user-data-dir=${path.join(dir, 'profile')}`, '--no-first-run', '--no-default-browser-check', page]);
    try {
      let first = -1;
      for (let i = 0; i < 40 && first < 0; i++, await sleep(250)) {
        const out = await (await sys.prepare({ tool: 'system_ui_read', app: 'Google Chrome' })).run(signal).catch(() => '');
        if (out.includes('Probe button')) first = i;
      }
      expect(first, 'Chrome\'s page came into the outline').toBeGreaterThanOrEqual(0);
      const missing: number[] = [];
      for (let i = 0; i < 50; i++) {
        const out = await (await sys.prepare({ tool: 'system_ui_read', app: 'Google Chrome' })).run(signal);
        if (!out.includes('Probe button')) missing.push(i);
      }
      expect(missing, 'reads whose outline lost the page').toEqual([]);
      execFileSync('/usr/bin/open', ['-a', 'Finder']);
      await sleep(1000);
      expect(await (await sys.prepare({ tool: 'system_focus', app: 'Google Chrome' })).run(signal)).toMatch(/in front/);
    } finally {
      try {
        execFileSync('/usr/bin/pkill', ['-TERM', '-f', `user-data-dir=${path.join(dir, 'profile')}`]);
      } catch {
        // Gone already.
      }
    }
  }, 300_000);

  it('draws a stroke in a canvas: the pen goes down, moves along it and comes up', async () => {
    const { buildMacWhiteboard } = await import('./scenarioKit');
    const app = buildMacWhiteboard(os.homedir());
    execFileSync('/usr/bin/open', [app]);
    await sleep(4000);
    const shot = await (await sys.prepare({ tool: 'system_ui_point', app: 'FL Whiteboard', action: 'move', x: 300, y: 300 })).run(signal);
    expect(shot).toMatch(/^Done/);
    const points = Array.from({ length: 40 }, (_, i) => [100 + i * 15, 300 + Math.round(80 * Math.sin(i / 4))] as [number, number]);
    const p = await sys.prepare(parseCall('system_ui_point', { app: 'FL Whiteboard', action: 'path', points }) as SystemCall);
    expect(p.text).toMatch(/^Draw a stroke through 40 points/);
    await p.run(signal);
    let title = '';
    for (let i = 0; i < 20 && !/1 strokes/.test(title); i++, await sleep(250)) {
      const out = await (await sys.prepare({ tool: 'system_ui_read', app: 'FL Whiteboard' })).run(signal);
      title = out.split('\n').find((l) => l.startsWith('FL Whiteboard — ')) ?? out.slice(0, 200);
    }
    expect(title).toMatch(/FL Whiteboard — 1 strokes/);
  }, 600_000);
});

describe.runIf(SMOKE && process.platform === 'win32')('system_window and a drawn stroke on a real Windows desktop', () => {
  let child: ChildProcess | undefined;
  let pid = 0;
  async function call<T = Record<string, unknown>>(script: string, data: object): Promise<T & { error?: string; ok?: boolean }> {
    const r = await spawnRunner('win')({ ...powershell(script, { pid, ...data }), timeoutMs: 120_000 }, signal);
    expect(r.code, r.stderr).toBe(0);
    return JSON.parse(r.stdout.trim().split('\n').pop()!);
  }

  beforeAll(async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-window-'));
    const form = path.join(dir, 'form.ps1');
    // A window to arrange, with a pad that counts what the pen does in it: moves with the button down, and strokes.
    writeFileSync(
      form,
      String.raw`Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.Form
$f.Text = 'FriedLiver window smoke'; $f.Width = 640; $f.Height = 480; $f.StartPosition = 'Manual'; $f.Left = 200; $f.Top = 120
$pad = New-Object System.Windows.Forms.Panel
$pad.Dock = 'Fill'; $pad.BackColor = 'White'
$out = New-Object System.Windows.Forms.Label
$out.Dock = 'Top'; $out.Text = 'moves 0 strokes 0'
$script:down = $false; $script:moves = 0; $script:strokes = 0
$pad.Add_MouseDown({ if ($_.Button -eq 'Left') { $script:down = $true } })
$pad.Add_MouseMove({ if ($script:down) { $script:moves++ } })
$pad.Add_MouseUp({ if ($script:down) { $script:down = $false; $script:strokes++; $out.Text = 'moves ' + $script:moves + ' strokes ' + $script:strokes } })
$f.Controls.AddRange(@($pad, $out))
[void]$f.ShowDialog()`,
    );
    child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', form], { stdio: 'ignore', windowsHide: false });
    pid = child.pid!;
    for (let i = 0; i < 60; i++, await sleep(500)) {
      const w = await call<{ width?: number }>(PS.uiWindow, {}).catch(() => ({}) as { width?: number });
      if (w.width) break;
    }
  }, 120_000);
  afterAll(() => child?.kill());

  it('tiles the window left and right, maximizes it, covers the monitor, minimizes and restores it', async () => {
    const arrange = async (action: string) => {
      const r = await call<WindowState & { monitor: { width: number; height: number } }>(PS.uiArrange, { action });
      console.log(`${action}: ${JSON.stringify(r)}`);
      expect(r.error).toBeUndefined();
      return r;
    };
    expect(windowPlace(await arrange('tile_left'))).toBe('the left half');
    expect(windowPlace(await arrange('tile_right'))).toBe('the right half');
    for (const q of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) expect(windowPlace(await arrange('tile_' + q.replace('-', '_')))).toBe('the ' + q + ' quarter');
    expect((await arrange('maximize')).maximized).toBe(true);
    const full = await arrange('full_screen');
    expect(full.fullScreen).toBe(true);
    expect([full.width, full.height]).toEqual([full.monitor.width, full.monitor.height]);
    expect((await arrange('minimize')).minimized).toBe(true);
    const back = await arrange('restore');
    expect(back.minimized).toBe(false);
    expect((await arrange('frame')).minimized).toBe(false);
  }, 120_000);

  it('draws a stroke in the pad: down, every point, up', async () => {
    await call(PS.uiArrange, { action: 'tile_left' });
    const win = await call<{ width: number; height: number; id: number }>(PS.uiWindow, {});
    const points = Array.from({ length: 30 }, (_, i) => [Math.round(win.width * 0.2) + i * 8, Math.round(win.height * 0.5) + Math.round(40 * Math.sin(i / 3))] as [number, number]);
    const seen = await call<{ window: number; role: string; name: string }>(PS.uiPoint, { x: points[0][0], y: points[0][1] });
    const r = await call(PS.uiPointer, { action: 'path', x: points[0][0], y: points[0][1], a: 0, b: 0, expected: { window: seen.window, role: seen.role, name: seen.name, path: smoothPath(points) } });
    expect(r).toMatchObject({ ok: true });
    let label = '';
    for (let i = 0; i < 20 && !/strokes 1/.test(label); i++, await sleep(250)) {
      const read = await call<{ nodes: { name: string }[] }>(PS.uiRead, { from: '-', menus: false, depth: 8, nodes: 100 });
      label = read.nodes.map((n) => n.name).find((n) => /^moves \d+ strokes \d+$/.test(n)) ?? '';
    }
    console.log(`the pad says "${label}"`);
    expect(label).toMatch(/strokes 1$/);
    expect(Number(/moves (\d+)/.exec(label)![1])).toBeGreaterThan(20);
  }, 120_000);
});

describe('Undo last action for system_window (appUndo.ts windowUndoable)', () => {
  it('full screen is taken back by restore, only while the window is still full screen', async () => {
    let full = false;
    const { sys, helper } = control((e) => {
      if (e.args[2] === 'full_screen') full = true;
      if (e.args[2] === 'restore') full = false;
      return { ok: true, x: 0, y: 0, width: 1920, height: 1080, screen: SCREEN, fullScreen: full, minimized: false };
    });
    await (await sys.prepare({ tool: 'system_window', app: 'Code', action: 'full_screen' })).run(signal);
    expect(sys.undoable()).toMatchObject({ kind: 'window' });
    expect(await sys.undo(signal)).toMatch(/^Restored Code's window/);
    expect(helper().at(-1)!.args).toEqual(['arrange', '602', 'restore']);
    // Already full screen before: nothing to take back. Tiling: not offered.
    full = true;
    await (await sys.prepare({ tool: 'system_window', app: 'Code', action: 'full_screen' })).run(signal);
    expect(sys.undoable()).toBeUndefined();
    await (await sys.prepare({ tool: 'system_window', app: 'Code', action: 'tile_left' })).run(signal);
    expect(sys.undoable()).toBeUndefined();
  });
});

describe("the Mac's Wi-Fi", () => {
  const wifi = (ports: string, state: string) => {
    const ran: string[][] = [];
    const sys = new SystemControl({
      platform: 'darwin', home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: HELPER,
      run: async (e): Promise<ExecResult> => {
        ran.push([e.file, ...e.args]);
        return { code: 0, stdout: e.args[0] === '-listallhardwareports' ? ports : e.args[0] === '-getairportpower' ? `Wi-Fi Power (en1): ${state}\n` : '', stderr: '' };
      },
    });
    return { ran, turn: async (on: boolean) => (await sys.prepare({ tool: 'system_setting', name: 'wifi', on })).run(signal) };
  };
  const PORTS = 'Hardware Port: Ethernet\nDevice: en0\nEthernet Address: 00\n\nHardware Port: Wi-Fi\nDevice: en1\nEthernet Address: 01\n';
  it('is switched on its own device, and said only as the Mac then reports it', async () => {
    const off = wifi(PORTS, 'Off');
    expect(await off.turn(false)).toBe('Done: Wi-Fi is off.');
    expect(off.ran[1]).toEqual(['/usr/sbin/networksetup', '-setairportpower', 'en1', 'off']);
    await expect(off.turn(true)).rejects.toThrow(/did not take it: Wi-Fi is still off/);
    await expect(wifi('Hardware Port: Ethernet\nDevice: en0\n', 'On').turn(true)).rejects.toThrow('This Mac has no Wi-Fi.');
  });
});
