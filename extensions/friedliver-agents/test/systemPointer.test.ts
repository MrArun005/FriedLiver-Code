// Screen and pointer (system_ui_point, system_ui_type; docs/APP-CONTROL-PLAN.md, phase 4): the argument
// checks, what the card says, what is asked every time, and how the helper is started and its refusals
// turned into words. The helper (on Windows, PowerShell) is mocked here; native/ui-check.sh drives a real TextEdit
// window on CI's Mac, and the smoke block at the end a real WinForms window on CI's Windows.
import os from 'node:os';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { letGo, plainWindow, weighs } from './letGo';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { TOOLS } from '../src/bridge/mcp';
import { SystemControl, calculatorKeys, systemSettings, auditArgs, type Exec, type ExecResult } from '../src/host/system';
import { powershell, PS, PS_LOADER, spawnRunner, winPowerShell } from '../src/host/system';
import { ScreenControl } from '../src/host/screen';
import { alwaysAllowable, isUiTool, POINTER_LIMITS, SYSTEM_TOOLS, unsupportedOn, UI_TOOLS } from '../src/shared/system';

const signal = new AbortController().signal;
const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({
  apps: [
    { name: 'Final Cut Pro', pid: 601, path: '/Applications/Final Cut Pro.app' },
    { name: 'Safari', pid: 602 },
    { name: 'Terminal', pid: 603 },
    { name: 'FriedLiver', pid: 604 },
    { name: 'Code', pid: 605 },
    { name: 'Microsoft Teams', pid: 606 },
    { name: 'Slack', pid: 607 },
  ],
  windows: [],
});
const AREA = { window: 77, width: 2880, height: 1800, scale: 2, role: 'group', name: '', area: true, secure: false };

function control(reply: (e: Exec) => object | undefined = () => ({ ...AREA }), over: { platform?: NodeJS.Platform; helper?: string | null; code?: number } = {}) {
  const runs: Exec[] = [];
  let last = '-';
  const sys = new SystemControl({
    platform: over.platform ?? 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    ...(over.helper === null ? {} : { uiHelper: over.helper ?? HELPER }),
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file !== HELPER) return { code: 0, stdout: RUNNING, stderr: '' };
      const answer = e.args[0] === 'read' && weighs(e.args[4]) ? plainWindow({ ...(reply({ ...e, args: ['describe', e.args[1], last] }) ?? reply({ ...e, args: ['point', e.args[1], '0', '0'] })) as object, ...shown }) : reply(e);
      if (e.args[0] === 'describe') last = e.args[2];
      return { code: over.code ?? 0, stdout: JSON.stringify({ trusted: true, ...answer }) + '\n', stderr: '' };
    },
  });
  return { sys, runs, helper: () => runs.filter((r) => r.file === HELPER) };
}

/** The helper's answer to `point`, `pointer`, `focused` and `type`, by subcommand. */
const by = (answers: Record<string, object | ((e: Exec) => object)>) => (e: Exec) => {
  const a = answers[e.args[0]];
  return typeof a === 'function' ? a(e) : a;
};

/** What the page says where a step is weighed: a checkout unless a test says otherwise. */
const shown: { words?: string } = {};
afterEach(() => delete shown.words);

describe('system_ui_point arguments (parseCall)', () => {
  it('takes an app, a pixel and one action', () => {
    for (const action of ['click', 'double_click', 'right_click', 'move']) {
      expect(parseCall('system_ui_point', { app: 'Final Cut Pro', x: 412, y: 88, action })).toEqual({ tool: 'system_ui_point', app: 'Final Cut Pro', action, x: 412, y: 88 });
    }
    expect(parseCall('system_ui_point', { app: 'Maps', x: 0, y: POINTER_LIMITS.coord, action: 'click' })).not.toBeNull();
  });

  it('a drag needs where to let go, and only a drag takes it', () => {
    expect(parseCall('system_ui_point', { app: 'Maps', x: 120, y: 640, action: 'drag', to_x: 480, to_y: 640 })).toEqual({ tool: 'system_ui_point', app: 'Maps', action: 'drag', x: 120, y: 640, toX: 480, toY: 640 });
    expect(parseCall('system_ui_point', { app: 'Maps', x: 120, y: 640, action: 'drag', to_x: 480 })).toBeNull();
    expect(parseCall('system_ui_point', { app: 'Maps', x: 120, y: 640, action: 'drag' })).toBeNull();
    expect(parseCall('system_ui_point', { app: 'Maps', x: 120, y: 640, action: 'click', to_x: 480, to_y: 640 })).toBeNull();
    expect(parseCall('system_ui_point', { app: 'Maps', x: 120, y: 640, action: 'drag', to_x: 480, to_y: 640, dy: 3 })).toBeNull();
  });

  it('a scroll takes whole lines, within bounds, and at least one of them', () => {
    expect(parseCall('system_ui_point', { app: 'Maps', x: 300, y: 400, action: 'scroll', dy: 5 })).toEqual({ tool: 'system_ui_point', app: 'Maps', action: 'scroll', x: 300, y: 400, dx: 0, dy: 5 });
    expect(parseCall('system_ui_point', { app: 'Maps', x: 300, y: 400, action: 'scroll', dx: -2, dy: -50 })).toEqual({ tool: 'system_ui_point', app: 'Maps', action: 'scroll', x: 300, y: 400, dx: -2, dy: -50 });
    for (const bad of [{}, { dy: 0 }, { dy: 0, dx: 0 }, { dy: 51 }, { dx: -51 }, { dy: 1.5 }, { dy: '3' }, { dy: 3, to_x: 1 }]) {
      expect(parseCall('system_ui_point', { app: 'Maps', x: 300, y: 400, action: 'scroll', ...bad }), JSON.stringify(bad)).toBeNull();
    }
    expect(parseCall('system_ui_point', { app: 'Maps', x: 300, y: 400, action: 'click', dy: 3 })).toBeNull();
  });

  it('refuses points that are not whole pixels in range, unknown actions and anything extra', () => {
    for (const [x, y] of [[-1, 0], [0, -1], [1.5, 2], [POINTER_LIMITS.coord + 1, 0], ['10', 10], [null, 10], [10, undefined]]) {
      expect(parseCall('system_ui_point', { app: 'Maps', x, y, action: 'click' }), `${x},${y}`).toBeNull();
    }
    expect(parseCall('system_ui_point', { app: 'Maps', x: 1, y: 1, action: 'tap' })).toBeNull();
    expect(parseCall('system_ui_point', { app: 'Maps', x: 1, y: 1 })).toBeNull();
    expect(parseCall('system_ui_point', { app: 'Maps', x: 1, y: 1, action: 'click', button: 'middle' })).toBeNull();
    expect(parseCall('system_ui_point', { app: 'Maps', x: 1, y: 1, action: 'move', window: 3 })).toBeNull();
    expect(parseCall('system_ui_point', { x: 1, y: 1, action: 'click' })).toBeNull();
    expect(parseCall('system_ui_point', { app: 'Ma\nps', x: 1, y: 1, action: 'click' })).toBeNull();
  });
});

describe('system_ui_type arguments (parseCall)', () => {
  it('takes text up to its limit, newlines included', () => {
    expect(parseCall('system_ui_type', { app: 'Final Cut Pro', text: 'Opening title' })).toEqual({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'Opening title' });
    expect(parseCall('system_ui_type', { app: 'Notes', text: 'line one\nline two' })).not.toBeNull();
    expect(parseCall('system_ui_type', { app: 'Notes', text: 'x'.repeat(POINTER_LIMITS.text) })).not.toBeNull();
    expect(parseCall('system_ui_type', { app: 'Notes', text: 'x'.repeat(POINTER_LIMITS.text + 1) })).toBeNull();
    expect(POINTER_LIMITS.text).toBeLessThan(10_000);
  });

  it('refuses empty text, control characters, direction overrides and anything extra', () => {
    for (const bad of ['', 'a\u0000b', 'a\u001bb', 'tab\there', 'cr\r\n', 'x‮y', 'x y', 'x\u0085y', 5, undefined]) {
      expect(parseCall('system_ui_type', { app: 'Notes', text: bad }), JSON.stringify(bad)).toBeNull();
    }
    expect(parseCall('system_ui_type', { app: 'Notes', text: 'hi', id: '0.1' })).toBeNull();
    expect(parseCall('system_ui_type', { text: 'hi' })).toBeNull();
  });
});

describe('the two tools in the lists', () => {
  it('are system tools that act inside apps: on by default (the user can turn them off), never on Full auto, on the Mac and Windows', () => {
    for (const t of ['system_ui_point', 'system_ui_type'] as const) {
      expect(SYSTEM_TOOLS).toContain(t);
      expect(UI_TOOLS).toContain(t);
      expect(isUiTool(t)).toBe(true);
      expect(systemSettings(() => undefined).tools[t]).toBe(true);
      expect(unsupportedOn('win')).not.toContain(t);
      expect(unsupportedOn('other')).toContain(t);
      expect(unsupportedOn('mac')).not.toContain(t);
    }
    const off = systemSettings((key) => (key === 'tools' ? { globalValue: { system_ui_point: false } } : undefined));
    expect(off.tools.system_ui_point).toBe(false);
    expect(off.tools.system_ui_type).toBe(true);
  });

  it('are offered to agents with schemas that say how pixels map', () => {
    const point = TOOLS.find((t) => t.name === 'system_ui_point')!;
    const type = TOOLS.find((t) => t.name === 'system_ui_type')!;
    expect(point.description).toMatch(/pixels of that PNG at its full size/);
    expect(point.description).toMatch(/do not halve/);
    expect(point.inputSchema).toMatchObject({ required: ['app', 'x', 'y', 'action', 'effect'], additionalProperties: false });
    expect(type.inputSchema).toMatchObject({ required: ['app', 'text', 'effect'], properties: { text: { maxLength: POINTER_LIMITS.text } } });
  });

  it('logs typed text as its length only', () => {
    expect(auditArgs({ tool: 'system_ui_type', app: 'Notes', text: 'secret plans' })).toBe('{"app":"Notes","text":"<12 chars>"}');
  });

  it('are always-askable per app, except in apps that are always asked', () => {
    expect(alwaysAllowable('system_ui_point', 'app:Final Cut Pro')).toBe(true);
    expect(alwaysAllowable('system_ui_point', 'app:Terminal')).toBe(false);
    expect(alwaysAllowable('system_ui_type', 'app:1Password')).toBe(false);
  });
});

describe('SystemControl: the pointer', () => {
  it('names what is under the point on the card, then clicks there with what was approved on stdin', async () => {
    const { sys, helper } = control(by({ point: { ...AREA, role: 'button', name: 'Export', area: false }, pointer: { ok: true, window: 77 } }));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'final cut pro', action: 'click', x: 412, y: 88 });
    expect(p).toMatchObject({ target: 'app:Final Cut Pro', text: 'Click button “Export” at (412, 88)', summary: 'Click button “Export” at (412, 88) in Final Cut Pro', once: false });
    expect(helper()[0]).toMatchObject({ file: HELPER, args: ['point', '601', '412', '88'] });
    const text = await p.run(signal);
    const acted = helper().find((e) => e.args[0] === 'pointer')!;
    expect(acted.args).toEqual(['pointer', '601', 'click', '412', '88', '0', '0']);
    expect(JSON.parse(acted.input!)).toEqual({ window: 77, role: 'button', name: 'Export' });
    expect(text).toMatch(/^Done: Click button “Export” at \(412, 88\) in Final Cut Pro\. Take a new screenshot \(system_screenshot_window, window 77\) before the next step/);
  });

  it('says "an unnamed area" for a canvas, and words every action', async () => {
    const { sys, helper, runs } = control(by({ point: AREA, pointer: { ok: true } }));
    const words = async (call: Parameters<SystemControl['prepare']>[0]) => (await sys.prepare(call)).text;
    expect(await words({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'double_click', x: 5, y: 6 })).toBe('Double-click an unnamed area at (5, 6)');
    expect(await words({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'right_click', x: 5, y: 6 })).toBe('Right-click an unnamed area at (5, 6)');
    expect(await words({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'move', x: 5, y: 6 })).toBe('Move the pointer to an unnamed area at (5, 6)');
    expect(await words({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'drag', x: 120, y: 640, toX: 480, toY: 640 })).toBe('Drag from (120, 640) to (480, 640) on an unnamed area');
    expect(await words({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'scroll', x: 300, y: 400, dx: 0, dy: 5 })).toBe('Scroll down 5 at (300, 400) over an unnamed area');
    expect(await words({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'scroll', x: 300, y: 400, dx: -2, dy: -1 })).toBe('Scroll up 1 and left 2 at (300, 400) over an unnamed area');
    const unnamed = control(by({ point: { ...AREA, role: 'slider', name: '', area: false } }));
    expect((await unnamed.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 1, y: 1 })).text).toBe('Click an unnamed slider at (1, 1)');
    // A drag looks at both ends before asking; the helper gets where to let go, a scroll its lines.
    runs.length = 0;
    const drag = await sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'drag', x: 120, y: 640, toX: 480, toY: 641 });
    expect(helper().map((e) => e.args)).toEqual([['point', '601', '120', '640'], ['point', '601', '480', '641']]);
    await drag.run(signal);
    expect(helper()[2].args).toEqual(['pointer', '601', 'drag', '120', '640', '480', '641']);
    await (await sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'scroll', x: 3, y: 4, dx: -2, dy: 7 })).run(signal);
    expect(helper().at(-1)!.args).toEqual(['pointer', '601', 'scroll', '3', '4', '-2', '7']);
  });

  it('asks every time in a browser, or on a control that sends, deletes or pays, but not to only move there', async () => {
    const send = control(by({ point: { ...AREA, role: 'button', name: 'Send', area: false } }));
    expect((await send.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 1, y: 1 })).once).toBe(true);
    expect((await send.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'double_click', x: 1, y: 1 })).once).toBe(true);
    expect((await send.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'move', x: 1, y: 1 })).once).toBe(false);
    const browser = control(by({ point: AREA }));
    expect((await browser.sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'scroll', x: 1, y: 1, dx: 0, dy: 3 })).once).toBe(true);
    expect((await browser.sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'move', x: 1, y: 1 })).once).toBe(true);
  });

  it('says what acting risks, for the mode to decide: the name under the point, either end of a drag, and the app', async () => {
    const at = (name: string) => control(by({ point: (e: Exec) => ({ ...AREA, role: 'button', name: e.args[2] === '9' ? 'Delete Clip' : name, area: false }) }));
    const point = async (c: ReturnType<typeof control>, action: 'click' | 'move' | 'scroll', app = 'Final Cut Pro') =>
      c.sys.prepare(action === 'scroll' ? { tool: 'system_ui_point', app, action, x: 1, y: 1, dx: 0, dy: 3 } : { tool: 'system_ui_point', app, action, x: 1, y: 1 });
    expect(await point(at('Pay $12.00'), 'click')).toMatchObject({ risk: 'money', once: true });
    expect(await point(at('Send'), 'click')).toMatchObject({ risk: 'send', once: true });
    expect(await point(at('Send'), 'move')).toMatchObject({ risk: 'none', once: false });
    expect(await point(at('Export'), 'click')).toMatchObject({ risk: 'none', once: false });
    expect(await point(at('Export'), 'click', 'Terminal')).toMatchObject({ risk: 'secrets', once: true });
    // A drag from a harmless clip onto "Delete Clip" deletes.
    const drag = await at('Clip 1').sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'drag', x: 1, y: 1, toX: 9, toY: 9 });
    expect(drag).toMatchObject({ risk: 'caution', once: true });
    // An unnamed area of an app (a timeline) is nothing in particular.
    expect(await point(control(by({ point: AREA })), 'click')).toMatchObject({ risk: 'none', once: false });
  });

  it('in a browser, a spot the page does not name is the browser\'s risk only (owner, 2026-12-15): money still stops', async () => {
    const unnamed = control(by({ point: AREA }));
    // Beside a total it may be the button that pays, drawn or left out of what can be read (review of 2026-12-23).
    for (const action of ['click', 'double_click', 'right_click'] as const) expect(await unnamed.sys.prepare({ tool: 'system_ui_point', app: 'Safari', action, x: 1, y: 1, effect: 'read_only' }), action).toMatchObject({ risk: 'money', once: true });
    shown.words = 'Desk lamp £12.00';
    for (const action of ['click', 'double_click', 'right_click', 'move'] as const) {
      expect(await unnamed.sys.prepare({ tool: 'system_ui_point', app: 'Safari', action, x: 1, y: 1, effect: 'read_only' }), action).toMatchObject({ risk: 'browser', once: true });
    }
    expect(await control(by({ point: { ...AREA, role: 'button', name: 'Continue', area: false } })).sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'click', x: 1, y: 1, effect: 'read_only' })).toMatchObject({ risk: 'caution' }); // vague, and the page around it cannot be read
    expect(await control(by({ point: { ...AREA, role: 'button', name: 'Buy now', area: false } })).sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'click', x: 1, y: 1 })).toMatchObject({ risk: 'money', once: true });
    expect(await control(by({ point: { ...AREA, role: 'button', name: 'Pay $12.00', area: false } })).sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'click', x: 1, y: 1 })).toMatchObject({ risk: 'money' });
  });

  it('typing: a newline is Return, which sends; in a browser, the browser', async () => {
    const { sys } = control(by({ focused: { role: 'text area', name: 'Title' } }));
    expect(await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'one two' })).toMatchObject({ risk: 'none', once: false });
    expect(await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'one\ntwo' })).toMatchObject({ risk: 'send', once: true });
    expect(await sys.prepare({ tool: 'system_ui_type', app: 'Safari', text: 'hello' })).toMatchObject({ risk: 'browser', once: true });
    // No outline after typing or pointing: a canvas has none worth reading; the result says to take a screenshot.
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'x' })).thenRead).toBeUndefined();
  });

  it('typing code into an editor is no send, even with "send(" and newlines in it; Return in a Teams composer is', async () => {
    const code = 'function go() {\n  socket.send("post");\n}\n';
    const vs = control(by({ focused: { role: 'text area', name: 'Untitled-1' } }));
    expect(await vs.sys.prepare({ tool: 'system_ui_type', app: 'Code', text: code })).toMatchObject({ risk: 'none', once: false });
    const teams = control(by({ focused: { role: 'text area', name: 'Type a message' } }));
    expect(await teams.sys.prepare({ tool: 'system_ui_type', app: 'Microsoft Teams', text: 'see you\n' })).toMatchObject({ risk: 'send' });
    const slack = control(by({ focused: { role: 'text area', name: 'Message #general' } }));
    expect(await slack.sys.prepare({ tool: 'system_ui_type', app: 'Slack', text: 'hi\n' })).toMatchObject({ risk: 'send' });
  });

  it('what the user approved is what runs: a control that changed under the point is a different request', async () => {
    let name = 'Archive';
    const { sys } = control(by({ point: () => ({ ...AREA, role: 'button', name, area: false }) }));
    const before = await sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 9, y: 9 });
    name = 'Delete Project';
    const after = await sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 9, y: 9 });
    expect(after.text).not.toBe(before.text);
    expect(after.once).toBe(true);
  });

  it('cleans what the app says before it reaches the card', async () => {
    const { sys } = control(by({ point: { ...AREA, role: 'but\nton', name: 'O‮K\u0000\nSend', area: false } }));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 1, y: 1 });
    expect(p.text).toBe('Click but ton “O K Send” at (1, 1)');
    expect(p.once).toBe(true);
  });

  it('refuses a password field under the point or where a drag ends', async () => {
    const secure = control(by({ point: { ...AREA, secure: true } }));
    await expect(secure.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 1, y: 1 })).rejects.toThrow(/password field/);
    const end = control(by({ point: (e) => (e.args[2] === '9' ? { ...AREA, secure: true } : AREA) }));
    await expect(end.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'drag', x: 1, y: 1, toX: 9, toY: 9 })).rejects.toThrow(/password field/);
    const late = control(by({ point: AREA, pointer: { error: 'secure' } }));
    await expect((await late.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 1, y: 1 })).run(signal)).rejects.toThrow(/password field/);
  });

  it('turns the helper refusals into what to do next', async () => {
    const outside = control(by({ point: { error: 'outside', window: 77, width: 2880, height: 1800 } }));
    await expect(outside.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 5000, y: 1 })).rejects.toThrow(
      "That point is outside Final Cut Pro's front window, which is 2880 × 1800 pixels in its screenshot (window 77), so nothing was done.",
    );
    const nowindow = control(by({ point: { error: 'nowindow' } }));
    await expect(nowindow.sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 1, y: 1 })).rejects.toThrow(/no window on screen.*system_focus/);
    const refusals: [object, RegExp][] = [
      [{ error: 'background' }, /did not come to the front.*system_focus/],
      [{ error: 'locked' }, /The Mac is locked.*Do not try again/],
      [{ error: 'covered', by: 'Mess‮ages' }, /Another app's window \(Mess ages\) is on top of Final Cut Pro there.*never clicks through/],
      [{ error: 'changed' }, /changed after the user approved it/],
      [{ error: 'outside', width: 10, height: 20 }, /outside Final Cut Pro's front window, which is 10 × 20 pixels/],
      [{ error: 'the mouse event could not be made' }, /did not take it: the mouse event could not be made/],
    ];
    for (const [reply, words] of refusals) {
      const { sys } = control(by({ point: AREA, pointer: reply }));
      await expect((await sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 1, y: 1 })).run(signal)).rejects.toThrow(words);
    }
  });

  it('says what to do when macOS has not allowed it, or the helper fails', async () => {
    await expect(control(() => ({ trusted: false })).sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'move', x: 1, y: 1 })).rejects.toThrow(/Privacy & Security → Accessibility/);
    await expect(control(() => ({}), { code: 2 }).sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'move', x: 1, y: 1 })).rejects.toThrow(/helper for app controls failed/);
  });

  it('never on FriedLiver itself, an app that is not running, on Linux or on the Mac without its helper', async () => {
    const click = (app: string) => ({ tool: 'system_ui_point' as const, app, action: 'click' as const, x: 1, y: 1 });
    await expect(control().sys.prepare(click('FriedLiver'))).rejects.toThrow(/its own windows/);
    await expect(control().sys.prepare(click('Spotify'))).rejects.toThrow(/isn't running/);
    await expect(control(undefined, { platform: 'linux' }).sys.prepare(click('Final Cut Pro'))).rejects.toThrow(/isn't supported/);
    await expect(control(undefined, { helper: null }).sys.prepare(click('Final Cut Pro'))).rejects.toThrow(/no helper/);
    await expect(control(undefined, { platform: 'linux' }).sys.prepare({ tool: 'system_ui_type', app: 'Notepad', text: 'hi' })).rejects.toThrow(/isn't supported/);
  });
});

describe('SystemControl: typing', () => {
  it('after waiting for another agent\'s screen step: types only into the field on the card, looked at again with the app in front', async () => {
    // What the helper says has the focus, as the test changes it: the field on the card, none (another app in front), another field.
    let focus: object = { role: 'text field', name: 'To' };
    const { sys, helper } = control(by({ focused: () => focus, type: { ok: true } }));
    const call = { tool: 'system_ui_type', app: 'Final Cut Pro', text: 'ana@example.com' } as const;
    const card = await sys.prepare(call);
    expect(card.text).toBe('Type “ana@example.com” in text field “To”');
    focus = { none: true };
    const after = await sys.prepare(call);
    // Only the front-dependent wording differs: what the bridge compares after a wait is the same.
    expect(after.text).toBe('Type “ana@example.com” where the keyboard focus is');
    expect(after.steady).toBe(card.steady);
    // In front, the focus is another field now: refused, nothing typed.
    focus = { role: 'text field', name: 'Bcc' };
    await expect(after.run(signal, { approved: card.text })).rejects.toThrow('What this would type into changed after the user approved it (now: in text field “Bcc”). Nothing was typed.');
    expect(helper().some((e) => e.args[0] === 'type')).toBe(false);
    // The field on the card: typed.
    focus = { role: 'text field', name: 'To' };
    expect(await after.run(signal, { approved: card.text })).toMatch(/^Typed 15 characters/);
    expect(helper().filter((e) => e.args[0] === 'type')).toHaveLength(1);
    // A card that named no field approved typing wherever the focus is.
    focus = { none: true };
    const loose = await sys.prepare(call);
    focus = { role: 'text field', name: 'Bcc' };
    expect(await (await sys.prepare(call)).run(signal, { approved: loose.text })).toMatch(/^Typed/);
  });

  it('names where the text goes, and gives the text on stdin, never as an argument', async () => {
    const nasty = '$(rm -rf ~); `x` "quoted" --flag';
    const { sys, helper } = control(by({ focused: { role: 'text area', name: 'Title', secure: false }, type: { ok: true } }));
    const p = await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: nasty });
    expect(p).toMatchObject({ target: 'app:Final Cut Pro', text: `Type “${nasty}” in text area “Title”`, summary: `Type ${nasty.length} characters in Final Cut Pro`, once: false });
    expect(helper()[0].args).toEqual(['focused', '601']);
    expect(await p.run(signal)).toMatch(/^Typed \d+ characters in Final Cut Pro, not read back: the field does not say what it holds[^.]*\. Take a new screenshot/);
    // The dialog around the field, if any, is asked for: only Windows says with what has the keyboard that there is one.
    expect(helper()[1].args).toEqual(['describe', '601', '-']);
    expect(helper()[2].args).toEqual(['type', '601']);
    expect(helper()[2].input).toBe(nasty);
    for (const h of helper()) expect(h.args.join(' ')).not.toContain('rm -rf');
  });

  it('says where the focus is when nothing has a name', async () => {
    const none = control(by({ focused: { none: true } }));
    expect((await none.sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'a' })).text).toBe('Type “a” where the keyboard focus is');
    const unnamed = control(by({ focused: { role: 'group', name: '' } }));
    expect((await unnamed.sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'a' })).text).toBe('Type “a” in the focused group');
  });

  it('asks every time for a newline (Return) and in a browser', async () => {
    const { sys } = control(by({ focused: { role: 'text area', name: '' } }));
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'one\ntwo' })).once).toBe(true);
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'one two' })).once).toBe(false);
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'Safari', text: 'hello' })).once).toBe(true);
  });

  it('refuses a password field, before asking and again when it types', async () => {
    const secure = control(by({ focused: { secure: true } }));
    await expect(secure.sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'hunter2' })).rejects.toThrow(/password field/);
    expect(secure.helper()).toHaveLength(1);
    const late = control(by({ focused: { role: 'text field', name: 'Name' }, type: { error: 'secure' } }));
    await expect((await late.sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'x' })).run(signal)).rejects.toThrow(/password field/);
    const background = control(by({ focused: { role: 'text field', name: 'Name' }, type: { error: 'background' } }));
    await expect((await background.sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'x' })).run(signal)).rejects.toThrow(/did not come to the front/);
  });
});

describe('SystemControl: an id is used in the window it was read in', () => {
  it('passes the window describe named on to act, and only a token of the helper own shape', async () => {
    const token = '0123456789abcdef';
    const { sys, helper } = control(by({ describe: { role: 'button', name: 'Export', window: token }, act: { ok: true } }));
    await (await sys.prepare({ tool: 'system_ui_act', app: 'Final Cut Pro', id: '0.3', action: 'press' })).run(signal);
    const acts = () => helper().filter((e) => e.args[0] === 'act');
    expect(acts()[0].args).toEqual(['act', '601', '0.3', 'press', token]);
    await (await sys.prepare({ tool: 'system_ui_act', app: 'Final Cut Pro', id: '0.4', action: 'set_value', value: 'v' })).run(signal);
    expect(acts()[1]).toMatchObject({ args: ['act', '601', '0.4', 'set', token], input: 'v' });
    const odd = control(by({ describe: { role: 'button', name: 'Export', window: '--evil' }, act: { ok: true } }));
    await (await odd.sys.prepare({ tool: 'system_ui_act', app: 'Final Cut Pro', id: '0.3', action: 'press' })).run(signal);
    expect(odd.helper().find((e) => e.args[0] === 'act')!.args).toEqual(['act', '601', '0.3', 'press']);
    const gone = control(by({ describe: { role: 'button', name: 'Export', window: token }, act: { error: 'gone' } }));
    await expect((await gone.sys.prepare({ tool: 'system_ui_act', app: 'Final Cut Pro', id: '0.3', action: 'press' })).run(signal)).rejects.toThrow(/not there any more/);
  });
});

// ---- Windows: the same tools as fixed PowerShell templates (PS.uiWindow, uiPoint, uiPointer, uiFocused, uiType) ----

const WIN_RUNNING = JSON.stringify([
  { id: 701, name: 'mspaint', title: 'Untitled - Paint' },
  { id: 702, name: 'msedge', title: 'Checkout' },
  { id: 703, name: 'FriedLiver', title: 'FriedLiver' },
]);
const WIN_AREA = { window: 655_362, shot: 701, width: 1936, height: 1096, scale: 1, role: 'group', name: '', area: true, secure: false };

/** A Windows run's script and data, decoded: the fixed loader on the command line, script and data on stdin. */
function decodePs(e: Exec): { command: string; script: string; data: Record<string, unknown> } {
  const i = e.args.indexOf('-EncodedCommand');
  const command = Buffer.from(e.args[i + 1], 'base64').toString('utf16le');
  if (command !== PS_LOADER) return { command, script: command, data: JSON.parse(Buffer.from(e.input!, 'base64').toString('utf8')) };
  expect(e.input).toMatch(/^[A-Za-z0-9+/]+=*\n[A-Za-z0-9+/]+=*$/);
  const [script, data] = e.input!.split('\n');
  return { command, script: Buffer.from(script, 'base64').toString('utf8'), data: JSON.parse(Buffer.from(data, 'base64').toString('utf8')) };
}

/** A Windows SystemControl: the process list from PS.running, each [FlUi]:: call answered by `reply`. */
function winControl(reply: (call: string, data: Record<string, unknown>) => object | undefined = () => ({ ...WIN_AREA })) {
  const runs: Exec[] = [];
  let last = '-';
  const sys = new SystemControl({
    platform: 'win32',
    home: 'C:\\Users\\me',
    shotsBase: os.tmpdir(),
    appDirs: [],
    env: { SystemRoot: 'C:\\Windows' },
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      const { script, data } = decodePs(e);
      if (script.includes('Get-Process') && !script.includes('[FlUi]::')) return { code: 0, stdout: WIN_RUNNING, stderr: '' };
      const call = /\[FlUi\]::(\w+)\(/.exec(script)![1];
      const seen = () => (reply('Describe', { ...data, id: last }) ?? reply('PtPoint', data)) as object;
      const answer = call === 'Read' && weighs(data.depth) ? plainWindow({ ...seen(), ...shown }) : reply(call, data);
      if (call === 'Describe') last = String(data.id);
      return { code: 0, stdout: JSON.stringify({ trusted: true, ...answer }) + '\r\n', stderr: '' };
    },
  });
  const ui = () => runs.map((e) => ({ e, ...decodePs(e) })).filter((r) => r.script.includes('[FlUi]::'));
  return { sys, runs, ui };
}

const winBy = (answers: Record<string, object | ((data: Record<string, unknown>) => object)>) => (call: string, data: Record<string, unknown>) => {
  const a = answers[call];
  return typeof a === 'function' ? a(data) : a;
};

describe('SystemControl: the pointer on Windows', () => {
  it('names what is under the pixel, then acts with what was approved, all as data behind the fixed loader', async () => {
    const { sys, ui } = winControl(winBy({ PtPoint: { ...WIN_AREA, role: 'button', name: 'Export', area: false }, PtPointer: { ...WIN_AREA, ok: true } }));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'MSPaint.exe', action: 'click', x: 412, y: 88 });
    expect(p).toMatchObject({ target: 'app:mspaint', text: 'Click button “Export” at (412, 88)', risk: 'none', once: false });
    const point = ui()[0];
    expect(point.e.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(point.command).toBe(PS_LOADER);
    expect(point.script).toBe(PS.uiPoint);
    expect(point.data).toEqual({ pid: 701, x: 412, y: 88 });
    // The screenshot's id on Windows is the process id: that is what the agent is told to screenshot next.
    expect(await p.run(signal)).toMatch(/^Done: Click button “Export” at \(412, 88\) in mspaint\. Take a new screenshot \(system_screenshot_window, window 701\)/);
    const act = ui().at(-1)!;
    expect(act.script).toBe(PS.uiPointer);
    expect(act.data).toEqual({ pid: 701, action: 'click', x: 412, y: 88, a: 0, b: 0, expected: { window: 655_362, role: 'button', name: 'Export' } });
  });

  it('gives a drag where to let go and a scroll its notches, and words them as on the Mac', async () => {
    const { sys, ui } = winControl(winBy({ PtPoint: WIN_AREA, PtPointer: { ok: true } }));
    const drag = await sys.prepare({ tool: 'system_ui_point', app: 'mspaint', action: 'drag', x: 120, y: 640, toX: 480, toY: 641 });
    expect(drag.text).toBe('Drag from (120, 640) to (480, 641) on an unnamed area');
    expect(ui().map((r) => r.data)).toEqual([{ pid: 701, x: 120, y: 640 }, { pid: 701, x: 480, y: 641 }]);
    await drag.run(signal);
    expect(ui().at(-1)!.data).toMatchObject({ action: 'drag', x: 120, y: 640, a: 480, b: 641 });
    const scroll = await sys.prepare({ tool: 'system_ui_point', app: 'mspaint', action: 'scroll', x: 3, y: 4, dx: -2, dy: 7 });
    expect(scroll.text).toBe('Scroll down 7 and left 2 at (3, 4) over an unnamed area');
    await scroll.run(signal);
    expect(ui().at(-1)!.data).toMatchObject({ action: 'scroll', x: 3, y: 4, a: -2, b: 7 });
  });

  it('types text given only as data: never in the command line or the script', async () => {
    const nasty = '$(Remove-Item C:\\ -Recurse); `x` "quoted" \'single\' @\' here\n\'@ 名前';
    const { sys, ui } = winControl(winBy({ PtFocused: { role: 'text field', name: 'Title', secure: false }, PtType: { ok: true } }));
    const p = await sys.prepare({ tool: 'system_ui_type', app: 'mspaint', text: nasty });
    expect(p).toMatchObject({ text: `Type “${nasty}” in text field “Title”`, risk: 'send', once: true });
    expect(ui()[0]).toMatchObject({ script: PS.uiFocused, data: { pid: 701 } });
    expect(await letGo(p).run(signal)).toMatch(/^Typed \d+ characters in mspaint, not read back: the field does not say what it holds[^.]*\. Take a new screenshot/);
    // The typing (the window is read after it, to check it did something).
    const typed = ui().filter((c) => c.script === PS.uiType).at(-1)!;
    expect(typed.script).toBe(PS.uiType);
    expect(typed.data).toEqual({ pid: 701, text: nasty });
    expect(typed.e.args.join(' ')).not.toContain('Remove-Item');
    expect(typed.script).not.toContain('Remove-Item');
    expect(typed.script).not.toContain('名前');
  });

  it('turns every refusal into the same words as on the Mac', async () => {
    const outside = winControl(winBy({ PtPoint: { error: 'outside', window: 655_362, shot: 701, width: 1936, height: 1096 } }));
    await expect(outside.sys.prepare({ tool: 'system_ui_point', app: 'mspaint', action: 'click', x: 5000, y: 1 })).rejects.toThrow(
      "That point is outside mspaint's front window, which is 1936 × 1096 pixels in its screenshot (window 701), so nothing was done.",
    );
    const refusals: [object, RegExp][] = [
      [{ error: 'nowindow' }, /mspaint has no window on screen\. Bring it to the front with system_focus/],
      [{ error: 'background' }, /mspaint did not come to the front, so nothing was done/],
      [{ error: 'covered', by: 'Teams' }, /Another app's window \(Teams\) is on top of mspaint there.*never clicks through/],
      [{ error: 'changed' }, /What is under that point in mspaint changed after the user approved it/],
      [{ error: 'secure' }, /That is a password field\. FriedLiver does not click into, read or fill those/],
      [{ error: 'gone' }, /What was under that point in mspaint is not there any more/],
      [{ error: 'the mouse event could not be made' }, /The app did not take it: the mouse event could not be made/],
    ];
    for (const [reply, words] of refusals) {
      const { sys } = winControl(winBy({ PtPoint: WIN_AREA, PtPointer: reply }));
      await expect((await sys.prepare({ tool: 'system_ui_point', app: 'mspaint', action: 'click', x: 1, y: 1 })).run(signal)).rejects.toThrow(words);
    }
    await expect(winControl(winBy({ PtPoint: { ...WIN_AREA, secure: true } })).sys.prepare({ tool: 'system_ui_point', app: 'mspaint', action: 'click', x: 1, y: 1 })).rejects.toThrow(/password field/);
    expect(calculatorKeys('247.35 ÷ 3 × 2 − 1=')).toBe('247.35 / 3 * 2 - 1=');
    await expect(winControl(winBy({ PtFocused: { secure: true } })).sys.prepare({ tool: 'system_ui_type', app: 'mspaint', text: 'x' })).rejects.toThrow(/password field/);
    const late = winControl(winBy({ PtFocused: { none: true }, PtType: { error: 'secure' } }));
    const typing = await late.sys.prepare({ tool: 'system_ui_type', app: 'mspaint', text: 'x' });
    expect(typing.text).toBe('Type “x” where the keyboard focus is');
    await expect(typing.run(signal)).rejects.toThrow(/password field/);
  });

  it('names the same risks: an unnamed thing clicked in a browser is the browser\'s risk only (owner, 2026-12-15)', async () => {
    const { sys } = winControl(winBy({ PtPoint: WIN_AREA }));
    expect(await sys.prepare({ tool: 'system_ui_point', app: 'msedge', action: 'click', x: 1, y: 1, effect: 'read_only' })).toMatchObject({ risk: 'money' });
    shown.words = 'Desk lamp £12.00';
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'msedge', action: 'click', x: 1, y: 1, effect: 'read_only' });
    expect(p).toMatchObject({ risk: 'browser', once: true });
    expect(await sys.prepare({ tool: 'system_ui_point', app: 'msedge', action: 'move', x: 1, y: 1 })).toMatchObject({ risk: 'browser' });
    const pay = winControl(winBy({ PtPoint: { ...WIN_AREA, role: 'button', name: 'Pay now', area: false } }));
    expect(await pay.sys.prepare({ tool: 'system_ui_point', app: 'mspaint', action: 'click', x: 1, y: 1 })).toMatchObject({ risk: 'money', once: true });
    await expect(winControl().sys.prepare({ tool: 'system_ui_point', app: 'FriedLiver', action: 'click', x: 1, y: 1 })).rejects.toThrow(/its own windows/);
  });

  it('the templates are FlUi with the pointer methods added, behind the loader, and fit on a command line', () => {
    for (const name of ['uiWindow', 'uiPoint', 'uiPointer', 'uiFocused', 'uiType', 'uiRetype'] as const) {
      const script = PS[name];
      expect(script, name).toContain('public static string PtPointer(');
      // The whole FlUi class: the pointer methods use its names for roles and its way into the foreground.
      expect(script, name).toContain('public static string Keys(int pid, string send)');
      const e = powershell(script, { pid: 1 }, { SystemRoot: 'C:\\Windows' });
      expect(Buffer.from(e.args.at(-1)!, 'base64').toString('utf16le'), name).toBe(PS_LOADER);
      expect([e.file, ...e.args].join(' ').length, name).toBeLessThan(30_000);
    }
    // read, act and keys are as they were.
    for (const name of ['uiRead', 'uiDescribe', 'uiAct', 'uiKeys'] as const) expect(PS[name], name).not.toContain('PtPointer');
  });
});

/**
 * CI's Windows runner (ci.yml sets FRIEDLIVER_SYSTEM_SMOKE): the real templates against a real WinForms window this
 * test starts, with a button that counts clicks, a text box, a password box, a pad that reports double clicks, right
 * clicks and drags, and a long list whose first visible row is shown in a label. The form writes where its controls
 * are on screen, so the test can turn them into pixels of the window's screenshot.
 */
describe.runIf(process.platform === 'win32' && !!process.env.FRIEDLIVER_SYSTEM_SMOKE)('the real pointer templates (Windows CI smoke)', () => {
  type Rect = { x: number; y: number; w: number; h: number };
  type Win = { id: number; shot: number; x: number; y: number; width: number; height: number; scale: number; dpi: number };
  let child: import('node:child_process').ChildProcess | undefined;
  let pid = 0;
  let dir = '';
  let rects: Record<string, Rect> = {};
  let win: Win;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function call<T = Record<string, unknown>>(script: string, data: object): Promise<T & { trusted?: boolean; error?: string; ok?: boolean }> {
    const r = await spawnRunner('win')({ ...powershell(script, { pid, ...data }), timeoutMs: 120_000 }, signal);
    expect(r.code, r.stderr).toBe(0);
    return JSON.parse(r.stdout.trim().split('\n').pop()!);
  }
  type Node = { id: string; role: string; name: string; value?: string };
  const read = async () => (await call<{ nodes: Node[] }>(PS.uiRead, { from: '-', menus: false, depth: 14, nodes: 400 })).nodes;
  /** A label's text, once it matches (the form updates on its own thread). */
  async function label(match: RegExp): Promise<string> {
    let seen = '';
    for (let i = 0; i < 20; i++, await sleep(250)) {
      seen = (await read()).map((n) => n.name).find((n) => match.test(n)) ?? '';
      if (seen) return seen;
    }
    return seen;
  }
  /** The centre of a control (or a point inside it), as a pixel of the window's screenshot. */
  const at = (name: string, dx?: number, dy?: number) => ({ x: rects[name].x - win.x + (dx ?? Math.floor(rects[name].w / 2)), y: rects[name].y - win.y + (dy ?? Math.floor(rects[name].h / 2)) });
  async function point(p: { x: number; y: number }) {
    return call<{ window: number; role: string; name: string; area: boolean; secure: boolean; width: number; height: number }>(PS.uiPoint, p);
  }
  async function pointer(action: string, p: { x: number; y: number }, ab: [number, number] = [0, 0], expected?: object) {
    let e = expected;
    if (!e) {
      const seen = await point(p);
      e = { window: seen.window, role: seen.role, name: seen.name };
    }
    return call(PS.uiPointer, { action, x: p.x, y: p.y, a: ab[0], b: ab[1], expected: e });
  }

  beforeAll(async () => {
    const { mkdtempSync, writeFileSync, existsSync, readFileSync } = await import('node:fs');
    const { spawn } = await import('node:child_process');
    const path = await import('node:path');
    dir = mkdtempSync(path.join(os.tmpdir(), 'fl-pointer-'));
    const form = path.join(dir, 'form.ps1');
    writeFileSync(
      form,
      String.raw`Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.Form
$f.Text = 'FriedLiver pointer smoke'; $f.Width = 460; $f.Height = 420; $f.StartPosition = 'Manual'; $f.Left = 120; $f.Top = 90; $f.TopMost = $true
$name = New-Object System.Windows.Forms.TextBox
$name.AccessibleName = 'Name'; $name.Left = 10; $name.Top = 10; $name.Width = 300
$pw = New-Object System.Windows.Forms.TextBox
$pw.UseSystemPasswordChar = $true; $pw.AccessibleName = 'Secret'; $pw.Text = 'hunter2'; $pw.Left = 10; $pw.Top = 45; $pw.Width = 300
$out = New-Object System.Windows.Forms.Label
$out.Text = 'nothing yet'; $out.Left = 130; $out.Top = 85; $out.Width = 300
$script:n = 0
$go = New-Object System.Windows.Forms.Button
$go.Text = 'Count'; $go.Left = 10; $go.Top = 80; $go.Width = 100
$go.Add_Click({ $script:n++; $out.Text = 'clicks ' + $script:n })
$pad = New-Object System.Windows.Forms.Panel
$pad.Left = 10; $pad.Top = 120; $pad.Width = 300; $pad.Height = 80; $pad.BorderStyle = 'FixedSingle'; $pad.BackColor = 'LightGray'
$script:downX = 0
$pad.Add_MouseDown({ $script:downX = $_.X; if ($_.Button -eq 'Right') { $out.Text = 'right'; [void]$pw.Focus() } })
$pad.Add_MouseUp({ if ($_.Button -eq 'Left' -and [Math]::Abs($_.X - $script:downX) -ge 20) { $out.Text = 'dragged ' + ($_.X - $script:downX) } })
$pad.Add_DoubleClick({ $out.Text = 'double' })
$list = New-Object System.Windows.Forms.ListBox
$list.Left = 10; $list.Top = 210; $list.Width = 300; $list.Height = 120; $list.IntegralHeight = $false
foreach ($i in 1..200) { [void]$list.Items.Add('item ' + $i) }
$top = New-Object System.Windows.Forms.Label
$top.Left = 320; $top.Top = 210; $top.Width = 120; $top.Text = 'top 0'
$t = New-Object System.Windows.Forms.Timer
$t.Interval = 100; $t.Add_Tick({ $top.Text = 'top ' + $list.TopIndex }); $t.Start()
# The pad first and the labels last: Windows names an unnamed pane after a label next to it in z-order.
$f.Controls.AddRange(@($pad, $name, $pw, $go, $list, $out, $top))
$f.Add_Shown({
  $r = @{}
  foreach ($c in @(@('name', $name), @('pw', $pw), @('go', $go), @('pad', $pad), @('list', $list))) {
    $s = $c[1].RectangleToScreen($c[1].ClientRectangle)
    $r[$c[0]] = @{ x = $s.X; y = $s.Y; w = $s.Width; h = $s.Height }
  }
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'rects.json'), (ConvertTo-Json -Compress -InputObject $r))
})
[System.Windows.Forms.Application]::Run($f)
`,
    );
    child = spawn(winPowerShell(), ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', form], { stdio: 'ignore' });
    pid = child.pid!;
    const file = path.join(dir, 'rects.json');
    for (let i = 0; i < 90; i++) {
      await sleep(1000);
      if (!existsSync(file)) continue;
      try {
        const w = await call<Win>(PS.uiWindow, {});
        if (w.error) continue;
        win = w;
        rects = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        console.log('window', JSON.stringify(win), 'controls', JSON.stringify(rects));
        return;
      } catch {
        // Not up yet.
      }
    }
  }, 300_000);

  afterAll(() => {
    child?.kill();
  });

  it("the window's frame is the screenshot's size, and a point names what is under it", async () => {
    expect(win.shot).toBe(pid);
    expect(win.width).toBeGreaterThan(300);
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const file = path.join(dir, 'shot.png');
    const r = await spawnRunner('win')({ ...powershell(PS.screenshot, { pid, file }), timeoutMs: 120_000 }, signal);
    expect(r.code, r.stderr).toBe(0);
    const png = readFileSync(file);
    console.log('screenshot', png.readUInt32BE(16), png.readUInt32BE(20), 'window', win.width, win.height, 'dpi', win.dpi);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([win.width, win.height]);
    expect(await point(at('name'))).toMatchObject({ role: 'text field', name: 'Name', secure: false, window: win.id, width: win.width, height: win.height });
    expect(await point(at('go'))).toMatchObject({ role: 'button', name: 'Count', secure: false });
    const pad = await point(at('pad'));
    console.log('under the pad', JSON.stringify(pad));
    expect(pad).toMatchObject({ role: 'group', name: '', area: true, secure: false });
    expect(await point(at('pw'))).toMatchObject({ secure: true });
    expect(await point({ x: win.width + 5, y: 5 })).toMatchObject({ error: 'outside', width: win.width, height: win.height, shot: pid });
  }, 300_000);

  it('a click on the button counts; a stale expectation is refused and clicks nothing', async () => {
    expect(await pointer('click', at('go'))).toMatchObject({ ok: true });
    expect(await label(/^clicks /)).toBe('clicks 1');
    expect(await pointer('click', at('go'), [0, 0], { window: win.id, role: 'button', name: 'Send' })).toMatchObject({ error: 'changed' });
    expect(await pointer('click', at('go'), [0, 0], { window: win.id + 1, role: 'button', name: 'Count' })).toMatchObject({ error: 'changed' });
    await sleep(500);
    expect(await label(/^clicks /)).toBe('clicks 1');
  }, 300_000);

  it('a click into the text box, then typed text, read back through system_ui_read', async () => {
    expect(await pointer('click', at('name'))).toMatchObject({ ok: true });
    expect(await call(PS.uiFocused, {})).toMatchObject({ role: 'text field', name: 'Name', secure: false });
    const text = `typed here "q" $(x) 名前`;
    // The text box is read before and after the typing (empty, then the text).
    expect(await call(PS.uiType, { text })).toMatchObject({ trusted: true, ok: true, before: '', after: text });
    let value = '';
    for (let i = 0; i < 20 && value !== text; i++, await sleep(250)) value = (await read()).find((n) => n.role === 'text field' && n.name === 'Name')?.value ?? '';
    expect(value).toBe(text);
  }, 300_000);

  it('a double click, a drag and a wheel scroll each do what they say', async () => {
    expect(await pointer('double_click', at('pad'))).toMatchObject({ ok: true });
    expect(await label(/^double$/)).toBe('double');
    const from = at('pad', 20, 40);
    expect(await pointer('drag', from, [from.x + 100, from.y])).toMatchObject({ ok: true });
    expect(await label(/^dragged /)).toBe('dragged 100');
    expect(await pointer('scroll', at('list'), [0, 5])).toMatchObject({ ok: true });
    const down = Number((await label(/^top [1-9]/)).slice(4));
    expect(down).toBeGreaterThan(0);
    expect(await pointer('scroll', at('list'), [0, -2])).toMatchObject({ ok: true });
    let up = down;
    for (let i = 0; i < 20 && up >= down; i++, await sleep(250)) up = Number(((await read()).find((n) => /^top \d+$/.test(n.name))?.name ?? 'top 999').slice(4));
    expect(up).toBeLessThan(down);
  }, 300_000);

  it('a right click (here it moves the focus to the password box), then typing is refused, and Escape', async () => {
    expect(await pointer('right_click', at('pad'))).toMatchObject({ ok: true });
    expect(await label(/^right$/)).toBe('right');
    expect(await call(PS.uiFocused, {})).toEqual({ trusted: true, secure: true });
    expect(await call(PS.uiType, { text: 'leak' })).toEqual({ trusted: true, error: 'secure' });
    expect(await call(PS.uiKeys, { send: '{ESC}' })).toEqual({ trusted: true, ok: true });
  }, 300_000);

  it('refuses the password box, a point outside, a drag that ends outside, and control characters', async () => {
    const pw = at('pw');
    expect(await call(PS.uiPointer, { action: 'click', x: pw.x, y: pw.y, a: 0, b: 0, expected: null })).toEqual({ trusted: true, error: 'secure' });
    expect(await call(PS.uiPointer, { action: 'click', x: win.width + 3, y: 3, a: 0, b: 0, expected: null })).toMatchObject({ error: 'outside', width: win.width });
    const pad = at('pad');
    expect(await call(PS.uiPointer, { action: 'drag', x: pad.x, y: pad.y, a: win.width * 2, b: pad.y, expected: null })).toMatchObject({ error: 'outside' });
    expect(await call(PS.uiType, { text: 'a\tb' })).toMatchObject({ error: expect.stringMatching(/not text/) });
    expect(await call(PS.uiPointer, { action: 'tap', x: 1, y: 1, a: 0, b: 0, expected: null })).toMatchObject({ error: expect.stringMatching(/not an action/) });
  }, 300_000);

  it('a spoken "click" where the pointer is: read with GetCursorPos, named, and clicked through screen.ts', async () => {
    // The pointer put on the button the way the form counts its own rectangles (both in the same, unaware, process
    // coordinates); `here` reads it back per-monitor aware, as the click will be made.
    const go = rects.go;
    const moved = await spawnRunner('win')({ ...powershell(String.raw`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point([int]$d.x, [int]$d.y)
ConvertTo-Json -Compress -InputObject @{ ok = $true }`, { x: go.x + Math.floor(go.w / 2), y: go.y + Math.floor(go.h / 2) }), timeoutMs: 120_000 }, signal);
    expect(moved.code, moved.stderr).toBe(0);
    const screen = new ScreenControl({
      platform: 'win',
      run: spawnRunner('win'),
      ps: (script, data, timeoutMs) => ({ ...powershell(script, data), timeoutMs: timeoutMs ?? 120_000 }),
      jxa: () => {
        throw new Error('not on Windows');
      },
      running: async () => ({ apps: [] }),
      windowPicture: async () => {
        throw new Error('not used');
      },
      guarded: (s, run) => run(s),
    });
    // Each spoken click counts exactly once. The label is read after a click (before one, with the pointer just moved,
    // the window read has missed it), so the second click is measured against the first.
    const count = async (): Promise<number> => {
      const seen = await label(/^clicks \d+$/);
      expect(seen, 'the Count label').toMatch(/^clicks \d+$/);
      return Number(seen.slice(7));
    };
    const clickHere = async () => {
      const p = await screen.preparePointer({ tool: 'system_ui_point', at: 'pointer', action: 'click' });
      console.log('click at the pointer', p.text, p.risk);
      expect(p.text).toMatch(/^Click button “Count” in powershell under the pointer at \(\d+, \d+\) on display \d+$/);
      // The form runs in PowerShell, an app that runs commands: asked every time, whatever the mode.
      expect(p.risk).toBe('secrets');
      expect(await p.run(signal)).toMatch(/^Done: Click button “Count”/);
    };
    await clickHere();
    const first = await count();
    await clickHere();
    let after = 0;
    for (let i = 0; i < 20 && after !== first + 1; i++, await sleep(250)) after = await count();
    expect(after).toBe(first + 1);
  }, 300_000);
});

describe('a browser page that cannot be read (Linux: no accessibility tree)', () => {
  const page = (o: { app?: string; blind?: boolean } = {}) =>
    new SystemControl({
      platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/app/bin/friedliver-ui', uiSettleMs: 0,
      run: async (e) => ({
        code: 0, stderr: '',
        stdout: `${JSON.stringify(e.args[0] === 'apps' ? { apps: [{ name: o.app ?? 'Google Chrome', pid: 701, path: '/usr/bin/x' }], windows: [] } : { trusted: true, ok: true, role: '', name: '', area: true, none: true, ...(o.blind === false ? plainWindow(shown) : { blind: true }), window: 1, width: 900, height: 900 })}\n`,
      }),
    });
  const click = (app = 'Google Chrome'): SystemCall => ({ tool: 'system_ui_point', app, action: 'click', x: 101, y: 507 });

  it('any click or typed Return in it is refused, and cannot be approved: it may be "Transfer now"', async () => {
    await expect(page().prepare(click())).rejects.toThrow(/can't read what this presses.*it can't be approved/);
    await expect(page().prepare({ tool: 'system_ui_type', app: 'Google Chrome', text: '5000\n' })).rejects.toThrow(/can't read what this presses/);
  });

  it('looking, scrolling and typing without Return are as before; so is an unnamed spot on a page that can be read, and another app', async () => {
    for (const call of [{ ...click(), action: 'move' }, { tool: 'system_ui_point', app: 'Google Chrome', action: 'scroll', x: 1, y: 1, dx: 0, dy: 3 }, { tool: 'system_ui_type', app: 'Google Chrome', text: '5000', effect: 'read_only' }] as SystemCall[]) expect((await page().prepare(call)).risk, JSON.stringify(call)).toBe('browser');
    expect((await page({ blind: false }).prepare({ ...click(), effect: 'read_only' } as SystemCall)).risk).toBe('money');
    shown.words = 'Desk lamp £12.00';
    expect((await page({ blind: false }).prepare({ ...click(), effect: 'read_only' } as SystemCall)).risk).toBe('browser');
    // Said nothing of: an unnamed spot of a page may be anything.
    expect((await page({ blind: false }).prepare(click())).risk).toBe('caution');
    expect((await page({ app: 'GIMP' }).prepare(click('GIMP'))).risk).toBe('none');
  });
});
