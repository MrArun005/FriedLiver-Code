// A click where the person's pointer is (system_ui_point with at: 'pointer'): a spoken "click", "double click" or
// "right click" (shared/instant.ts). FriedLiver's own call, never an agent's; the host reads the pointer once, names
// what is under it as a screen point is named (host/screen.ts), and asks as for any click in that app
// (bridgeRequests.ts). The helper and PowerShell are mocked here: the real click is CI's (appControlCoverage.test.ts).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { plainWindow, weighs } from './letGo';
import { parseCall, pointerHere, type SystemCall } from '../src/bridge/protocol';
import { TOOLS } from '../src/bridge/mcp';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { ScreenControl } from '../src/host/screen';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { RISK_WORDS } from '../src/shared/appControlMode';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';

const signal = new AbortController().signal;
const UI = '/app/bin/friedliver-ui';
const SCREEN = '/app/bin/friedliver-screen';
const click = (action: 'click' | 'double_click' | 'right_click' = 'click'): SystemCall => ({ tool: 'system_ui_point', at: 'pointer', action });
const MAIL = { pid: 702, app: 'Mail', role: 'button', name: 'Archive', area: false, secure: false, display: 0 };

/** A Mac SystemControl whose friedliver-screen answers `answers[command]` (an object, or a function of the run). */
function mac(answers: Record<string, object | ((e: Exec) => object)>) {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiHelper: UI,
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      const a = e.file === SCREEN ? answers[e.args[0]] : undefined;
      const said = e.file === UI && e.args[0] === 'read' && weighs(e.args[4]) ? plainWindow() : typeof a === 'function' ? a(e) : a;
      if (e.file === SCREEN || e.file === UI) return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...said })}\n`, stderr: '' };
      return { code: 0, stdout: JSON.stringify({ apps: [{ name: 'Mail', pid: 702 }], windows: [] }), stderr: '' };
    },
  });
  const screen = (command: string) => runs.filter((r) => r.file === SCREEN && r.args[0] === command);
  return { sys, runs, screen };
}

describe('the call (protocol.ts): FriedLiver\'s own, never an agent\'s', () => {
  it('is exactly a click, double click or right click at the pointer, with nothing else', () => {
    for (const action of ['click', 'double_click', 'right_click'] as const) expect(pointerHere({ tool: 'system_ui_point', at: 'pointer', action })).toEqual({ tool: 'system_ui_point', at: 'pointer', action });
    for (const bad of [
      { tool: 'system_ui_point', at: 'pointer', action: 'move' },
      { tool: 'system_ui_point', at: 'pointer', action: 'drag' },
      { tool: 'system_ui_point', at: 'pointer', action: 'scroll' },
      { tool: 'system_ui_point', at: 'pointer', action: 'path' },
      { tool: 'system_ui_point', at: 'pointer' },
      { tool: 'system_ui_point', at: 'cursor', action: 'click' },
      { tool: 'system_ui_point', at: true, action: 'click' },
      { tool: 'system_ui_point', at: 'pointer', action: 'click', x: 10, y: 20 },
      { tool: 'system_ui_point', at: 'pointer', action: 'click', x: 10 },
      { tool: 'system_ui_point', at: 'pointer', action: 'click', app: 'Mail' },
      { tool: 'system_ui_point', at: 'pointer', action: 'click', screen: true, display: 0 },
      { tool: 'system_ui_point', at: 'pointer', action: 'click', hold: ['shift'] },
      { tool: 'system_ui_point', at: 'pointer', action: 'drag', to_x: 1, to_y: 2 },
      { tool: 'system_ui_type', at: 'pointer', action: 'click' },
      'click',
      null,
    ]) expect(pointerHere(bad), JSON.stringify(bad)).toBeNull();
  });

  it('an agent cannot ask for it: parseCall refuses `at` in every form, and the MCP tool does not offer it', () => {
    for (const args of [
      { at: 'pointer', action: 'click' },
      { app: 'Mail', at: 'pointer', action: 'click' },
      { app: 'Mail', at: 'pointer', action: 'click', x: 1, y: 2 },
      { app: 'Mail', screen: true, at: 'pointer', action: 'click', x: 1, y: 2 },
      { app: 'Mail', at: 'pointer', action: 'move' },
    ]) expect(parseCall('system_ui_point', args), JSON.stringify(args)).toBeNull();
    // The ordinary point is unchanged.
    expect(parseCall('system_ui_point', { app: 'Mail', action: 'click', x: 1, y: 2 })).toEqual({ tool: 'system_ui_point', app: 'Mail', action: 'click', x: 1, y: 2 });
    const schema = TOOLS.find((t) => t.name === 'system_ui_point')!.inputSchema as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties)).not.toContain('at');
  });
});

describe('preparing it (screen.ts): the app under the pointer decides', () => {
  it('reads the pointer, names what is there, and clicks there with what was approved checked again', async () => {
    const m = mac({ here: { display: 0, x: 812, y: 400 }, point: MAIL, pointer: { ok: true } });
    const p = await m.sys.prepare(click());
    expect(p.text).toBe('Click button “Archive” in Mail under the pointer at (812, 400) on display 0');
    expect(p.target).toBe('app:Mail');
    expect(p.risk).toBe('none');
    expect(m.screen('here')[0].args).toEqual(['here']);
    expect(m.screen('point')[0].args.slice(0, 4)).toEqual(['point', '0', '812', '400']);
    // Said back to the person: no advice meant for an agent.
    expect(await p.run(signal)).toBe('Done: Click button “Archive” in Mail under the pointer at (812, 400) on display 0.');
    const pointer = m.screen('pointer')[0];
    expect(pointer.args.slice(0, 5)).toEqual(['pointer', 'click', '0', '812', '400']);
    expect(JSON.parse(pointer.input!)).toEqual({ pid: 702, role: 'button', name: 'Archive' });
  });

  it('double and right clicks go to the helper as themselves', async () => {
    for (const [action, words] of [['double_click', 'Double-click'], ['right_click', 'Right-click']] as const) {
      const m = mac({ here: { display: 1, x: 5, y: 6 }, point: MAIL, pointer: { ok: true } });
      const p = await m.sys.prepare(click(action));
      expect(p.text).toBe(`${words} button “Archive” in Mail under the pointer at (5, 6) on display 1`);
      await p.run(signal);
      expect(m.screen('pointer')[0].args.slice(0, 5)).toEqual(['pointer', action, '1', '5', '6']);
    }
  });

  it('reads the pointer once a call: prepared again (after the card), it is the same spot; a new call reads it anew', async () => {
    let at = { display: 0, x: 812, y: 400 };
    const m = mac({ here: () => at, point: MAIL, pointer: { ok: true } });
    const call = click();
    const first = await m.sys.prepare(call);
    // The person's hand went to the approval card.
    at = { display: 0, x: 1500, y: 900 };
    const again = await m.sys.prepare(call);
    expect(again.text).toBe(first.text);
    expect(m.screen('here')).toHaveLength(1);
    await again.run(signal);
    expect(m.screen('pointer')[0].args.slice(0, 5)).toEqual(['pointer', 'click', '0', '812', '400']);
    expect((await m.sys.prepare(click())).text).toMatch(/at \(1500, 900\)/);
    expect(m.screen('here')).toHaveLength(2);
  });

  it('a secrets app under the pointer is the secrets risk; a Pay button is money', async () => {
    expect((await mac({ here: { display: 0, x: 1, y: 1 }, point: { ...MAIL, pid: 801, app: 'Terminal', role: 'text area', name: 'shell' } }).sys.prepare(click())).risk).toBe('secrets');
    expect((await mac({ here: { display: 0, x: 1, y: 1 }, point: { ...MAIL, name: 'Pay now' } }).sys.prepare(click())).risk).toBe('money');
  });

  it('never clicks FriedLiver, the Companion, a security prompt, a password field, or where no app can be named', async () => {
    const refusals: [object, RegExp][] = [
      [{ error: 'ours' }, /FriedLiver’s own windows/],
      [{ ...MAIL, pid: 705, app: 'FriedLiver' }, /FriedLiver’s own windows/],
      [{ ...MAIL, pid: 706, app: 'FriedLiver Companion' }, /FriedLiver’s own windows/],
      [{ ...MAIL, pid: 706, app: 'Companion' }, /FriedLiver’s own windows/],
      [{ ...MAIL, pid: process.pid, app: 'Code' }, /FriedLiver’s own windows/],
      [{ error: 'prompt', by: 'SecurityAgent' }, /security or permission prompt/],
      [{ secure: true, pid: 702, app: 'Mail' }, /password field/],
      [{ pid: 0, role: '', name: '', area: true }, /Nothing FriedLiver can name/],
    ];
    for (const [point, words] of refusals) {
      const m = mac({ here: { display: 0, x: 1, y: 1 }, point, pointer: { ok: true } });
      await expect(m.sys.prepare(click()), JSON.stringify(point)).rejects.toThrow(words);
      expect(m.screen('pointer')).toEqual([]);
    }
  });

  it('a pointer that cannot be read, or is on no display, is not clicked', async () => {
    for (const [here, words] of [[{ error: 'outside' }, /on no display/], [{ error: 'the pointer could not be read' }, /could not be read/], [{ display: 0, x: -1, y: 2 }, /could not be read/], [{}, /could not be read/]] as const) {
      const m = mac({ here, point: MAIL, pointer: { ok: true } });
      await expect(m.sys.prepare(click()), JSON.stringify(here)).rejects.toThrow(words);
      expect(m.screen('point')).toEqual([]);
      expect(m.screen('pointer')).toEqual([]);
    }
  });

  it('what is under the point changed by the time it acts: the helper refuses and nothing is said done', async () => {
    const m = mac({ here: { display: 0, x: 1, y: 1 }, point: MAIL, pointer: { error: 'changed' } });
    await expect((await m.sys.prepare(click())).run(signal)).rejects.toThrow(/changed after the user approved/);
  });

  it('a call made wrongly inside FriedLiver is refused before anything is read', async () => {
    const m = mac({ here: { display: 0, x: 1, y: 1 }, point: MAIL });
    await expect(m.sys.prepare({ tool: 'system_ui_point', at: 'pointer', action: 'move' } as unknown as SystemCall)).rejects.toThrow(/only click, double_click or right_click/);
    await expect(m.sys.prepare({ tool: 'system_ui_point', at: 'pointer', action: 'click', x: 1, y: 2 } as unknown as SystemCall)).rejects.toThrow(/only click, double_click or right_click/);
    expect(m.screen('here')).toEqual([]);
  });

  /** A Linux ScreenControl whose helper (friedliver-linux.py's screen commands) answers `answers[command]`. */
  const linux = (answers: Record<string, object>) => {
    const runs: Exec[] = [];
    const screen = new ScreenControl({
      platform: 'linux',
      run: async (e) => (runs.push(e), { code: 0, stdout: `${JSON.stringify({ trusted: true, ...answers[e.args[0]] })}\n`, stderr: '' }),
      ps: () => ({ file: 'ps', args: [] }),
      jxa: () => ({ file: 'jxa', args: [] }),
      helper: '/app/bin/friedliver-linux',
      running: async () => ({ apps: [{ name: 'Mail', pid: 702 }] }),
      windowPicture: async () => {},
      guarded: (s, run) => run(s),
    });
    return { screen, runs };
  };

  it('on Linux the helper reads the pointer (`here`) and what is there is named as on the Mac', async () => {
    const { screen, runs } = linux({ here: { display: 1, x: 5, y: 6 }, point: MAIL, pointer: { ok: true } });
    const p = await screen.preparePointer({ tool: 'system_ui_point', at: 'pointer', action: 'click' });
    expect(p.text).toBe('Click button “Archive” in Mail under the pointer at (5, 6) on display 1');
    expect(runs.find((e) => e.args[0] === 'here')?.args).toEqual(['here']);
    expect(runs.find((e) => e.args[0] === 'point')?.args.slice(0, 4)).toEqual(['point', '1', '5', '6']);
    expect(runs.filter((e) => e.args[0] === 'pointer')).toEqual([]);
  });

  it('on Linux under Wayland (the helper answers "wayland") nothing is clicked', async () => {
    const { screen, runs } = linux({ here: { error: 'wayland' } });
    await expect(screen.preparePointer({ tool: 'system_ui_point', at: 'pointer', action: 'click' })).rejects.toThrow(/Wayland session .* nothing was clicked/);
    expect(runs.filter((e) => e.args[0] === 'pointer' || e.args[0] === 'point')).toEqual([]);
  });

  it('on Windows the pointer is read by PowerShell (GetCursorPos) and the click goes as data only', async () => {
    const runs: Exec[] = [];
    const data = (e: Exec) => JSON.parse(Buffer.from((e.input ?? '').split('\n').pop() ?? '', 'base64').toString('utf8') || '{}') as Record<string, unknown>;
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      env: { SystemRoot: 'C:\\Windows' },
      run: async (e): Promise<ExecResult> => {
        runs.push(e);
        const d = data(e);
        const script = Buffer.from((e.input ?? '').split('\n')[0] ?? '', 'base64').toString('utf8');
        if (/\[FlScreen\]::Cursor\(\)/.test(script)) return { code: 0, stdout: JSON.stringify({ display: 1, x: 30, y: 40 }), stderr: '' };
        if ('display' in d && !('action' in d)) return { code: 0, stdout: JSON.stringify({ pid: 4_999_999, app: 'notepad', role: 'button', name: 'Save', area: false, secure: false }), stderr: '' };
        if ('action' in d) return { code: 0, stdout: JSON.stringify({ ok: true }), stderr: '' };
        return { code: 0, stdout: '[]', stderr: '' };
      },
    });
    const p = await sys.prepare(click('right_click'));
    expect(p.text).toBe('Right-click button “Save” in notepad under the pointer at (30, 40) on display 1');
    expect(p.target).toBe('app:notepad');
    await p.run(signal);
    expect(data(runs.at(-1)!)).toMatchObject({ action: 'right_click', display: 1, x: 30, y: 40, expected: { pid: 4_999_999, role: 'button', name: 'Save' } });
  });
});

/** The real approvals (bridgeRequests.ts) over the mocked Mac, for one chat in the given mode. */
function approvals(sys: SystemControl, appControl: 'doit' | 'careful') {
  const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: 'Voice', cwd: os.tmpdir(), createdAt: 0, busy: false, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 };
  let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat });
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
    system: { settings: () => ({ enabled: true, fullAutoAllowed: false, appControl, tools }), prepare: (call) => sys.prepare(call), audit: () => {}, done: () => {} },
  };
  const requests = new BridgeRequests(host);
  const cards = () => state.chats[0].items.filter((i): i is BridgeItem => i.kind === 'bridge');
  const waiting = async () => {
    for (let i = 0; i < 100 && !cards().some((c) => c.state === 'awaiting'); i++) await new Promise((r) => setTimeout(r, 5));
    return cards().find((c) => c.state === 'awaiting');
  };
  return { requests, cards, waiting };
}

describe('the approvals for a click at the pointer (bridgeRequests.ts)', () => {
  it('an app that holds secrets under the pointer is asked for every time, even in Do it, and never remembered', async () => {
    const m = mac({ here: { display: 0, x: 3, y: 4 }, point: { pid: 801, app: 'Terminal', role: 'text area', name: 'shell', area: false, secure: false }, pointer: { ok: true } });
    const a = approvals(m.sys, 'doit');
    const first = a.requests.call('chat-1', click(), signal);
    first.catch(() => {});
    const card = await a.waiting();
    expect(card).toMatchObject({ state: 'awaiting', once: true, guard: RISK_WORDS.secrets, target: { system: 'Terminal' } });
    expect(card?.text).toMatch(/under the pointer/);
    a.requests.answer(card!.requestId, 'deny');
    await expect(first).rejects.toThrow(/did not allow/);
    expect(m.screen('pointer')).toEqual([]);
    // Allowed once, it clicks; the next click there is asked again.
    const second = a.requests.call('chat-1', click(), signal);
    a.requests.answer((await a.waiting())!.requestId, 'allow');
    await expect(second).resolves.toMatch(/^Done: Click text area “shell” in Terminal under the pointer/);
    expect(m.screen('pointer')).toHaveLength(1);
    const third = a.requests.call('chat-1', click(), signal);
    third.catch(() => {});
    expect(await a.waiting()).toMatchObject({ state: 'awaiting', once: true });
  });

  it('an ordinary app goes ahead in Do it as any click there would', async () => {
    const m = mac({ here: { display: 0, x: 3, y: 4 }, point: MAIL, pointer: { ok: true } });
    const a = approvals(m.sys, 'doit');
    await expect(a.requests.call('chat-1', click(), signal)).resolves.toMatch(/(?:^|\n\n)Done: Click button “Archive” in Mail under the pointer/);
    expect(a.cards().at(-1)).toMatchObject({ state: 'allowed', auto: 'Do it' });
  });

  it('careful asks; the person moving the pointer to the card does not move the click', async () => {
    let at = { display: 0, x: 3, y: 4 };
    const m = mac({ here: () => at, point: (e) => (e.args[2] === '3' ? MAIL : { error: 'ours' }), pointer: { ok: true } });
    const a = approvals(m.sys, 'careful');
    const done = a.requests.call('chat-1', click(), signal);
    const card = await a.waiting();
    expect(card?.text).toBe('Click button “Archive” in Mail under the pointer at (3, 4) on display 0');
    at = { display: 0, x: 900, y: 50 };
    a.requests.answer(card!.requestId, 'allow');
    await expect(done).resolves.toMatch(/^Done:/);
    expect(m.screen('pointer')[0].args.slice(0, 5)).toEqual(['pointer', 'click', '0', '3', '4']);
  });

  it('FriedLiver under the pointer is refused before any card', async () => {
    const m = mac({ here: { display: 0, x: 3, y: 4 }, point: { error: 'ours' }, pointer: { ok: true } });
    const a = approvals(m.sys, 'doit');
    await expect(a.requests.call('chat-1', click(), signal)).rejects.toThrow(/FriedLiver’s own windows/);
    expect(a.cards().filter((c) => c.state === 'awaiting')).toEqual([]);
    expect(m.screen('pointer')).toEqual([]);
  });
});
