// A window's picture by the app's name, and with the answer itself (src/bridge/mcp.ts toolAnswer).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { toolAnswer } from '../src/bridge/mcp';
import { parseCall } from '../src/bridge/protocol';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';

const PNG = Buffer.from('\x89PNG\r\n\x1a\npicture', 'latin1');
const SAID = 'Screenshot of Kate — a.txt\nSaved to /tmp/x/window-1.png. Read that file to see it now: it is deleted after a while.';

describe('a window screenshot', () => {
  it('is asked for by an app or a window id, exactly one of them', () => {
    expect(parseCall('system_screenshot_window', { app: 'Kate' })).toEqual({ tool: 'system_screenshot_window', app: 'Kate' });
    expect(parseCall('system_screenshot_window', { window: 7 })).toEqual({ tool: 'system_screenshot_window', window: 7 });
    expect(parseCall('system_screenshot_window', { app: 'Kate', crop: { x: 0, y: 0, width: 9, height: 9 }, zoom: 2 })).toMatchObject({ app: 'Kate', zoom: 2 });
    for (const bad of [{}, { app: 'Kate', window: 7 }, { app: '' }, { app: 'a\nb' }, { window: -1 }]) expect(parseCall('system_screenshot_window', bad), JSON.stringify(bad)).toBeNull();
  });

  it('comes with the answer, only from the file its own answer names, and only a picture', () => {
    const read: string[] = [];
    const file = (f: string) => (read.push(f), PNG);
    expect(toolAnswer('system_screenshot_window', SAID, file)).toEqual({
      content: [
        { type: 'text', text: expect.stringMatching(/The picture is with this answer, so there is no need to read the file: it is deleted/) },
        { type: 'image', data: PNG.toString('base64'), mimeType: 'image/png' },
      ],
    });
    expect(read).toEqual(['/tmp/x/window-1.png']);
    // What a window says is never a file to read: another tool's answer, or the words inside a line.
    for (const [tool, text] of [['system_ui_read', SAID], ['system_screenshot_window', `Screenshot of ${SAID.split('\n')[1]}`]]) expect(toolAnswer(tool, text, file).content).toHaveLength(1);
    expect(read).toHaveLength(1);
    expect(toolAnswer('system_screenshot_window', SAID, () => Buffer.from('secret')).content).toEqual([{ type: 'text', text: SAID }]);
    expect(toolAnswer('system_screenshot_window', SAID, () => { throw new Error('gone'); }).content).toEqual([{ type: 'text', text: SAID }]);
  });

  it("is of the app's dialog when one is over the window worked in, else of that window", async () => {
    let windows = [{ id: 10, pid: 701, app: 'Kate', title: 'a.txt' }, { id: 11, pid: 701, app: 'Kate', title: 'b.txt' }];
    const shots: string[][] = [];
    const run = async (e: Exec): Promise<ExecResult> => {
      const [cmd] = e.args;
      if (cmd === 'window') shots.push(e.args);
      const say = cmd === 'apps' ? { apps: [{ name: 'Kate', pid: 701, path: '/usr/bin/kate' }], windows } : cmd === 'read' ? { title: 'b.txt', window: '11', windows: ['10', '11'], nodes: [{ id: '0', role: 'window', name: 'b.txt' }] } : { ok: true };
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...say })}\n`, stderr: '' };
    };
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, run });
    const signal = new AbortController().signal;
    const title = async () => (await sys.prepare({ tool: 'system_screenshot_window', app: 'Kate' })).text;
    expect(await title()).toBe('Kate — a.txt');
    await (await sys.prepare({ tool: 'system_ui_read', app: 'Kate' })).run(signal);
    expect(await title()).toBe('Kate — b.txt');
    windows = [{ id: 12, pid: 701, app: 'Kate', title: 'Save As' }, ...windows];
    expect(await title()).toBe('Kate — Save As');
  });
});
