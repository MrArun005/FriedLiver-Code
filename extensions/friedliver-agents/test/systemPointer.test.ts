// Screen and pointer (system_ui_point, system_ui_type; docs/APP-CONTROL-PLAN.md, phase 4): the argument
// checks, what the card says, what is asked every time, and how the helper is started and its refusals
// turned into words. The helper is mocked here; native/ui-check.sh drives a real TextEdit window on CI's Mac.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { parseCall } from '../src/bridge/protocol';
import { TOOLS } from '../src/bridge/mcp';
import { SystemControl, systemSettings, auditArgs, type Exec, type ExecResult } from '../src/host/system';
import { alwaysAllowable, isUiTool, POINTER_LIMITS, SYSTEM_TOOLS, unsupportedOn, UI_TOOLS } from '../src/shared/system';

const signal = new AbortController().signal;
const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({
  apps: [
    { name: 'Final Cut Pro', pid: 601, path: '/Applications/Final Cut Pro.app' },
    { name: 'Safari', pid: 602 },
    { name: 'Terminal', pid: 603 },
    { name: 'FriedLiver', pid: 604 },
  ],
  windows: [],
});
const AREA = { window: 77, width: 2880, height: 1800, scale: 2, role: 'group', name: '', area: true, secure: false };

function control(reply: (e: Exec) => object | undefined = () => ({ ...AREA }), over: { platform?: NodeJS.Platform; helper?: string | null; code?: number } = {}) {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: over.platform ?? 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    ...(over.helper === null ? {} : { uiHelper: over.helper ?? HELPER }),
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file !== HELPER) return { code: 0, stdout: RUNNING, stderr: '' };
      return { code: over.code ?? 0, stdout: JSON.stringify({ trusted: true, ...reply(e) }) + '\n', stderr: '' };
    },
  });
  return { sys, runs, helper: () => runs.filter((r) => r.file === HELPER) };
}

/** The helper's answer to `point`, `pointer`, `focused` and `type`, by subcommand. */
const by = (answers: Record<string, object | ((e: Exec) => object)>) => (e: Exec) => {
  const a = answers[e.args[0]];
  return typeof a === 'function' ? a(e) : a;
};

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
  it('are system tools that act inside apps: off until turned on, never on Full auto, Mac only', () => {
    for (const t of ['system_ui_point', 'system_ui_type'] as const) {
      expect(SYSTEM_TOOLS).toContain(t);
      expect(UI_TOOLS).toContain(t);
      expect(isUiTool(t)).toBe(true);
      expect(systemSettings(() => undefined).tools[t]).toBe(false);
      expect(unsupportedOn('win')).toContain(t);
      expect(unsupportedOn('mac')).not.toContain(t);
    }
    const on = systemSettings((key) => (key === 'tools' ? { globalValue: { system_ui_point: true } } : undefined));
    expect(on.tools.system_ui_point).toBe(true);
    expect(on.tools.system_ui_type).toBe(false);
  });

  it('are offered to agents with schemas that say how pixels map', () => {
    const point = TOOLS.find((t) => t.name === 'system_ui_point')!;
    const type = TOOLS.find((t) => t.name === 'system_ui_type')!;
    expect(point.description).toMatch(/pixels of that PNG at its full size/);
    expect(point.description).toMatch(/do not halve/);
    expect(point.inputSchema).toMatchObject({ required: ['app', 'x', 'y', 'action'], additionalProperties: false });
    expect(type.inputSchema).toMatchObject({ required: ['app', 'text'], properties: { text: { maxLength: POINTER_LIMITS.text } } });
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
    expect(helper()[1].args).toEqual(['pointer', '601', 'click', '412', '88', '0', '0']);
    expect(JSON.parse(helper()[1].input!)).toEqual({ window: 77, role: 'button', name: 'Export' });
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

  it('in a browser, a click on something the page does not name is treated as caution: it could be a drawn "Pay" button', async () => {
    const unnamed = control(by({ point: AREA }));
    for (const action of ['click', 'double_click', 'right_click'] as const) {
      const p = await unnamed.sys.prepare({ tool: 'system_ui_point', app: 'Safari', action, x: 1, y: 1 });
      expect(p, action).toMatchObject({ risk: 'caution', once: true, why: expect.stringMatching(/can't tell what this is/) });
    }
    // Moving and scrolling press nothing: only the browser's own risk.
    expect(await unnamed.sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'move', x: 1, y: 1 })).toMatchObject({ risk: 'browser' });
    expect(await unnamed.sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'scroll', x: 1, y: 1, dx: 0, dy: 3 })).toMatchObject({ risk: 'browser' });
    // A named link is what its name says; a named "Buy" is money, with money's own words.
    expect(await control(by({ point: { ...AREA, role: 'link', name: 'Flights', area: false } })).sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'click', x: 1, y: 1 })).toMatchObject({ risk: 'browser' });
    const buy = await control(by({ point: { ...AREA, role: 'button', name: 'Buy now', area: false } })).sys.prepare({ tool: 'system_ui_point', app: 'Safari', action: 'click', x: 1, y: 1 });
    expect(buy).toMatchObject({ risk: 'money' });
    expect(buy.why).toBeUndefined();
  });

  it('typing: a newline is Return, which sends; in a browser, the browser', async () => {
    const { sys } = control(by({ focused: { role: 'text area', name: 'Title' } }));
    expect(await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'one two' })).toMatchObject({ risk: 'none', once: false });
    expect(await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'one\ntwo' })).toMatchObject({ risk: 'send', once: true });
    expect(await sys.prepare({ tool: 'system_ui_type', app: 'Safari', text: 'hello' })).toMatchObject({ risk: 'browser', once: true });
    // No outline after typing or pointing: a canvas has none worth reading; the result says to take a screenshot.
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: 'x' })).thenRead).toBeUndefined();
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

  it('never on FriedLiver itself, an app that is not running, off the Mac or without its helper', async () => {
    const click = (app: string) => ({ tool: 'system_ui_point' as const, app, action: 'click' as const, x: 1, y: 1 });
    await expect(control().sys.prepare(click('FriedLiver'))).rejects.toThrow(/its own windows/);
    await expect(control().sys.prepare(click('Spotify'))).rejects.toThrow(/isn't running/);
    await expect(control(undefined, { platform: 'win32' }).sys.prepare(click('Final Cut Pro'))).rejects.toThrow(/macOS only/);
    await expect(control(undefined, { platform: 'linux' }).sys.prepare(click('Final Cut Pro'))).rejects.toThrow(/isn't supported/);
    await expect(control(undefined, { helper: null }).sys.prepare(click('Final Cut Pro'))).rejects.toThrow(/no helper/);
    await expect(control(undefined, { platform: 'win32' }).sys.prepare({ tool: 'system_ui_type', app: 'Notepad', text: 'hi' })).rejects.toThrow(/macOS only/);
  });
});

describe('SystemControl: typing', () => {
  it('names where the text goes, and gives the text on stdin, never as an argument', async () => {
    const nasty = '$(rm -rf ~); `x` "quoted" --flag';
    const { sys, helper } = control(by({ focused: { role: 'text area', name: 'Title', secure: false }, type: { ok: true } }));
    const p = await sys.prepare({ tool: 'system_ui_type', app: 'Final Cut Pro', text: nasty });
    expect(p).toMatchObject({ target: 'app:Final Cut Pro', text: `Type “${nasty}” in text area “Title”`, summary: `Type ${nasty.length} characters in Final Cut Pro`, once: false });
    expect(helper()[0].args).toEqual(['focused', '601']);
    expect(await p.run(signal)).toMatch(/^Typed \d+ characters in Final Cut Pro\. Take a new screenshot/);
    expect(helper()[1].args).toEqual(['type', '601']);
    expect(helper()[1].input).toBe(nasty);
    expect(helper()[1].args.join(' ')).not.toContain('rm -rf');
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
    expect(helper()[1].args).toEqual(['act', '601', '0.3', 'press', token]);
    await (await sys.prepare({ tool: 'system_ui_act', app: 'Final Cut Pro', id: '0.4', action: 'set_value', value: 'v' })).run(signal);
    expect(helper()[3]).toMatchObject({ args: ['act', '601', '0.4', 'set', token], input: 'v' });
    const odd = control(by({ describe: { role: 'button', name: 'Export', window: '--evil' }, act: { ok: true } }));
    await (await odd.sys.prepare({ tool: 'system_ui_act', app: 'Final Cut Pro', id: '0.3', action: 'press' })).run(signal);
    expect(odd.helper()[1].args).toEqual(['act', '601', '0.3', 'press']);
    const gone = control(by({ describe: { role: 'button', name: 'Export', window: token }, act: { error: 'gone' } }));
    await expect((await gone.sys.prepare({ tool: 'system_ui_act', app: 'Final Cut Pro', id: '0.3', action: 'press' })).run(signal)).rejects.toThrow(/not there any more/);
  });
});
