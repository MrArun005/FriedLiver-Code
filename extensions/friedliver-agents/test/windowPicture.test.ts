// A window's picture by the app's name, and with the answer itself (src/bridge/mcp.ts toolAnswer).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { toolAnswer } from '../src/bridge/mcp';
import { parseCall } from '../src/bridge/protocol';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { py, python } from './linuxPy';

const PNG = Buffer.from('\x89PNG\r\n\x1a\npicture', 'latin1');
const SAID = 'Screenshot of Kate — a.txt\nSaved to /tmp/x/window-1.png. Read that file to see it now: it is deleted after a while.';

describe('a window screenshot', () => {
  it('is asked for by an app or a window id, exactly one of them', () => {
    expect(parseCall('system_screenshot_window', { app: 'Kate' })).toEqual({ tool: 'system_screenshot_window', app: 'Kate' });
    expect(parseCall('system_screenshot_window', { window: 7 })).toEqual({ tool: 'system_screenshot_window', window: 7 });
    expect(parseCall('system_screenshot_window', { app: 'Kate', crop: { x: 0, y: 0, width: 9, height: 9 }, zoom: 2 })).toMatchObject({ app: 'Kate', zoom: 2 });
    for (const bad of [{}, { app: 'Kate', window: 7 }, { app: '' }, { app: 'a\nb' }, { window: -1 }]) expect(parseCall('system_screenshot_window', bad), JSON.stringify(bad)).toBeNull();
  });

  it('comes with what was done in an app that names no controls, only from a picture FriedLiver took', () => {
    const file = '/tmp/friedliver-window-shots-ab12Cd/window-4.png';
    const said = (at: string) => `Done: Click at (3, 4) in GIMP.\n\nScreenshot of GIMP\nSaved to ${at}. Read that file to see it now: it is deleted after a while.`;
    for (const tool of ['system_ui_plan', 'system_ui_point', 'system_open']) expect(toolAnswer(tool, said(file), () => PNG).content, tool).toHaveLength(2);
    // An app's own words may look like that line.
    expect(toolAnswer('system_ui_plan', said('/home/kim/secret.png'), () => PNG).content).toHaveLength(1);
    expect(toolAnswer('system_ui_read', said(file), () => PNG).content).toHaveLength(1);
  });

  it('is worked by a plan of its pixels', () => {
    const steps = (raw: object[]) => (parseCall('system_ui_plan', { app: 'GIMP', steps: raw }) as { steps: object[] } | null)?.steps;
    expect(steps([{ do: 'click', x: 3, y: 4 }, { do: 'double_click', x: 3, y: 4 }, { do: 'drag', x: 1, y: 2, to_x: 30, to_y: 40, effect: 'reversible' }])).toEqual([
      { do: 'click', x: 3, y: 4 }, { do: 'double_click', x: 3, y: 4 }, { do: 'drag', x: 1, y: 2, toX: 30, toY: 40, effect: 'reversible' },
    ]);
    for (const bad of [{ do: 'click', x: 3 }, { do: 'click', x: -1, y: 2 }, { do: 'drag', x: 1, y: 2 }, { do: 'click', x: 1, y: 2, id: '0.1' }]) expect(steps([bad]), JSON.stringify(bad)).toBeUndefined();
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

describe.runIf(python)("the Linux helper's own picture of a window", () => {
  it('is a PNG of exactly the pixels X gave', () => {
    expect(py(`
import struct, zlib
data = bytes(range(3 * 2 * 4))
png = h.png_of(3, 2, data)
at, parts = 8, {}
while at < len(png):
    n, kind = struct.unpack('>I4s', png[at:at + 8])
    body = png[at + 8:at + 8 + n]
    parts[kind.decode()] = body
    assert struct.unpack('>I', png[at + 8 + n:at + 12 + n])[0] == zlib.crc32(kind + body)
    at += 12 + n
print(json.dumps([png[:8].hex(), list(struct.unpack('>IIBBBBB', parts['IHDR'])), list(zlib.decompress(parts['IDAT']))]))`)).toEqual([
      '89504e470d0a1a0a',
      [3, 2, 8, 2, 0, 0, 0],
      // No filter, then red, green and blue of each pixel: X gives blue, green, red and one more.
      [0, 2, 1, 0, 6, 5, 4, 10, 9, 8, 0, 14, 13, 12, 18, 17, 16, 22, 21, 20],
    ]);
  });

  it('is had of a window that reaches past the screen: the part that shows, at its place, the rest black', () => {
    // A screen of 10 by 8, each pixel its own value; a window of 6 by 6 at every place around and on it.
    expect(py(`
W, H, bad, seen = 10, 8, 0, 0
h.root_size = lambda: {'width': W, 'height': H}
class Lib:
    def pixels(self, w, wide, high, left=0, top=0):
        assert g['x'] + left >= 0 and g['y'] + top >= 0 and g['x'] + left + wide <= W and g['y'] + top + high <= H, 'X gives nothing past the screen'
        return b''.join(bytes([(g['y'] + top + y) * W + g['x'] + left + x + 1] * 4) for y in range(high) for x in range(wide))
for x in range(-8, 12):
    for y in range(-8, 10):
        g = {'x': x, 'y': y, 'width': 6, 'height': 6}
        got = h.on_screen(Lib(), 1, g)
        want = b''.join(bytes([(y + j) * W + x + i + 1 if 0 <= x + i < W and 0 <= y + j < H else 0] * 4) for j in range(6) for i in range(6))
        bad += got != (want if any(want) else None)
        seen += got is not None
print(json.dumps([bad, seen]))`)).toEqual([0, 195]);
  });
});
