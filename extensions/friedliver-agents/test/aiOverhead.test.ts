// Turns an agent need not take: what it can say in one call is taken in one, and what a computer cannot do is not offered.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { handle, instructionsFor, NO_OCR, omittedTools, toolsFor } from '../src/bridge/mcp';
import { parseCall } from '../src/bridge/protocol';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';

const allOn = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
const omitOn = (platform: 'mac' | 'win' | 'linux') => omittedTools({ platform, system: { enabled: true, tools: allOn }, index: true });
const reads = (omit: string[]) => toolsFor(omit).find((t) => t.name === 'system_ui_read')!.inputSchema as { properties: Record<string, object> };

describe('text from a picture', () => {
  it('is not offered on Linux, which has none, and is elsewhere', () => {
    expect(omitOn('linux')).toContain(NO_OCR);
    expect(Object.keys(reads(omitOn('linux')).properties)).toEqual(['app', 'from', 'menus']);
    for (const p of ['mac', 'win'] as const) expect(reads(omitOn(p)).properties).toHaveProperty('ocr');
    // The list everyone else is given is not touched.
    expect(reads([]).properties).toHaveProperty('ocr');
  });

  it('is not spoken of there either', () => {
    const told = (omit: string[]) => (handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, false, omit) as { reply: { result: { instructions: string } } }).reply.result.instructions;
    expect(told(omitOn('linux'))).not.toMatch(/ocr/i);
    expect(told(omitOn('linux'))).toMatch(/system_ui_read: its outline is text/);
    expect(told(omitOn('mac'))).toMatch(/ocr: true/);
  });
});

it('says to take plain steps at once, to think after a failure or before what cannot be taken back, and to end briefly', () => {
  const told = instructionsFor([{ name: 'system_ui_act' }]);
  expect(told).toMatch(/plain step[\s\S]*do not deliberate[\s\S]*Think longer only after a step failed or was not confirmed[\s\S]*cannot be taken back[\s\S]*anything that was not done or not checked/);
  expect(instructionsFor([{ name: 'index_read' }])).not.toMatch(/deliberate/);
});

describe('opening', () => {
  it('begins with the app the person named, and the list is for choosing one', () => {
    expect(instructionsFor([{ name: 'system_open' }, { name: 'system_apps' }])).toMatch(/begin with system_open and that name[\s\S]*List the apps \(system_apps\) only when you must choose/);
    expect(instructionsFor([{ name: 'system_open' }])).not.toMatch(/system_apps/);
  });

  it('takes a file or a link with the app beside it as what it says: exactly that app', () => {
    expect(parseCall('system_open', { path: '/d/a.csv', app: 'Notes App' })).toEqual({ tool: 'system_open', path: '/d/a.csv', in: 'Notes App' });
    expect(parseCall('system_open', { path: '/d/a.csv', app: 'Notes App', in: 'Notes App', effect: 'read_only' })).toMatchObject({ path: '/d/a.csv', in: 'Notes App' });
    expect(parseCall('system_open', { url: 'https://example.com', app: 'Some Browser' })).toEqual({ tool: 'system_open', url: 'https://example.com', in: 'Some Browser' });
  });

  it('still takes nothing that says two things', () => {
    expect(parseCall('system_open', { path: '/d/a.csv', app: 'One', in: 'Two' })).toBeNull();
    expect(parseCall('system_open', { path: '/d/a.csv', url: 'https://example.com', app: 'One' })).toBeNull();
    expect(parseCall('system_open', { path: '/d/a.csv', app: 7 })).toBeNull();
    expect(parseCall('system_open', { app: 'One', in: 'One' })).toBeNull();
  });
});

it('a window numbered 0 beside an app’s name is none; alone, or with a real number, it is refused as before', () => {
  expect(parseCall('system_screenshot_window', { app: 'Notes App', window: 0 })).toEqual({ tool: 'system_screenshot_window', app: 'Notes App' });
  expect(parseCall('system_screenshot_window', { window: 0 })).toBeNull();
  expect(parseCall('system_screenshot_window', { app: 'Notes App', window: 4 })).toBeNull();
});

describe('choosing in a menu on Linux', () => {
  const desk = (item: { role: string; name: string; dialog?: string }) => {
    const acts: string[][] = [];
    const described = { trusted: true, secure: false, disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: '', default: '', ...item };
    const sys = new SystemControl({
      platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiSettleMs: 0, uiHelper: '/ui', appControl: () => 'doit', processStart: () => '1',
      run: async (e: Exec): Promise<ExecResult> => {
        const cmd = e.args[0];
        if (cmd === 'act') acts.push(e.args.slice(2, 4));
        const answer = cmd === 'apps' ? { apps: [{ name: 'Writer', pid: 7, path: '/usr/bin/w' }], windows: [{ id: 50, app: 'Writer', pid: 7, title: 'W' }] }
          : cmd === 'read' ? { trusted: true, title: 'W', window: '50', windows: ['50'], nodes: [{ id: '0.1', role: item.role, name: item.name }] }
          : cmd === 'describe' ? described : { trusted: true, ok: true };
        return { code: 0, stdout: `${JSON.stringify(answer)}\n`, stderr: '' };
      },
    });
    const act = (action: 'select' | 'press', effect: 'read_only' | 'reversible' = 'read_only') => sys.prepare({ tool: 'system_ui_act', app: 'Writer', id: '0.1', action, effect });
    return { sys, acts, act };
  };

  it('is pressing: marking it alone left the menu open and was said to be done', async () => {
    const d = desk({ role: 'menu item', name: 'Landscape' });
    const p = await d.act('select');
    expect(p.text).toBe('Press menu item “Landscape”');
    await p.run(new AbortController().signal);
    expect(d.acts).toEqual([['0.1', 'press']]);
  });

  it('is weighed as the press it is', async () => {
    // Refused, asked or let go: the same words either way.
    const of = (p: Promise<{ risk?: string; text: string; once?: boolean }>) => p.then((x) => [x.risk, x.text, x.once], (e: Error) => e.message);
    for (const name of ['Delete account', 'Pay now', 'Empty Trash', 'Landscape']) {
      const d = desk({ role: 'menu item', name });
      const [chosen, pressed] = [await of(d.act('select')), await of(d.act('press'))];
      expect(chosen, name).toEqual(pressed);
      if (name !== 'Landscape') expect(JSON.stringify(chosen), name).toMatch(/caution|money|can't be approved/);
    }
  });

  it('a row or a tab is still selected', async () => {
    const d = desk({ role: 'row', name: 'a.txt' });
    const p = await d.act('select');
    await p.run(new AbortController().signal);
    expect(d.acts).toEqual([['0.1', 'select']]);
  });
});
