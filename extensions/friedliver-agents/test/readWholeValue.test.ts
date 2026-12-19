// A read inside one control gives its whole text, line breaks kept (a tester's Do it run: a 700-character report set
// into Mousepad read back as 300 characters on one line, so the agent could not check it). Whole-window reads keep the
// short, one-line value. Programs mocked.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { PS, PS_LOADER, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { SYSTEM_LIMITS } from '../src/shared/system';

const signal = new AbortController().signal;
const UI = '/app/bin/friedliver-ui';
const report = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}: incident C:\\ops\\${i}.log closed`).join('\n');

function helperOn(platform: 'darwin' | 'linux', value = report) {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform,
    home: '/home/me',
    env: { DISPLAY: ':99', PATH: '/usr/bin' },
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    uiHelper: UI,
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file !== UI || e.args[0] === 'apps') return { code: 0, stdout: JSON.stringify({ apps: [{ name: 'Mousepad', pid: 70 }], windows: [] }), stderr: '' };
      const nodes = [{ id: '0', role: 'window', name: 'report.md' }, { id: '0.1', role: 'text area', name: '', value }];
      const reply = e.args[0] === 'read' ? { title: 'report.md', window: '9', nodes: e.args[2] === '-' ? nodes : nodes.slice(1) } : { ok: true };
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...reply })}\n`, stderr: '' };
    },
  });
  return { sys, runs };
}

describe('reading a control whole', () => {
  for (const platform of ['darwin', 'linux'] as const) {
    it(`${platform}: a read inside a control asks the helper for its whole text and shows it, line breaks as \\n`, async () => {
      const { sys, runs } = helperOn(platform);
      const whole = await (await sys.prepare({ tool: 'system_ui_read', app: 'Mousepad' })).run(signal);
      const first = runs.find((e) => e.args[0] === 'read')!;
      expect(first.env?.FL_UI_VALUE_MAX).toBeUndefined();
      expect(whole).toContain('Line 1: incident');
      expect(whole).not.toContain('Line 40');
      const one = await (await sys.prepare({ tool: 'system_ui_read', app: 'Mousepad', from: '0.1' })).run(signal);
      const inside = runs.filter((e) => e.args[0] === 'read').at(-1)!;
      expect(inside.env?.FL_UI_VALUE_MAX).toBe(String(SYSTEM_LIMITS.uiReadValue));
      expect(one).toContain('Line 40: incident C:\\\\ops\\\\39.log closed');
      expect(one).toContain('closed\\nLine 2:');
      // Still one line a control in the outline.
      expect(one.split('\n').filter((l) => l.includes('#0.1'))).toHaveLength(1);
    });
  }

  it('the menu bar read keeps the short values', async () => {
    const { sys, runs } = helperOn('linux');
    await (await sys.prepare({ tool: 'system_ui_read', app: 'Mousepad', from: '0', menus: true })).run(signal);
    expect(runs.filter((e) => e.args[0] === 'read').at(-1)!.env?.FL_UI_VALUE_MAX).toBeUndefined();
  });

  it('Windows: the request carries valueMax, and FlUi takes it before every call and keeps line breaks', async () => {
    const datas: Record<string, unknown>[] = [];
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      env: { SystemRoot: 'C:\\Windows' },
      run: async (e): Promise<ExecResult> => {
        const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
        const [script, data] = command === PS_LOADER ? e.input!.split('\n').map((x) => Buffer.from(x, 'base64').toString('utf8')) : [command, Buffer.from(e.input!, 'base64').toString('utf8')];
        if (script.includes('Get-Process')) return { code: 0, stdout: JSON.stringify([{ id: 601, name: 'notepad', title: 'r - Notepad' }]), stderr: '' };
        datas.push(JSON.parse(data) as Record<string, unknown>);
        return { code: 0, stdout: `${JSON.stringify({ trusted: true, title: 'r', window: '7', nodes: [{ id: '0.1', role: 'text area', name: '', value: report }] })}\r\n`, stderr: '' };
      },
    });
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad', from: '0.1' })).run(signal);
    expect(datas[0].valueMax).toBeUndefined();
    expect(datas.at(-1)!.valueMax).toBe(SYSTEM_LIMITS.uiReadValue);
    for (const op of ['uiRead', 'uiDescribe', 'uiAct'] as const) expect(PS[op], op).toMatch(/\[FlUi\]::ValueMax = \[int\]\('0' \+ \$d\.valueMax\)/);
    expect(PS.uiRead).toMatch(/static string Lines\(string s, int max\)/);
    expect(PS.uiRead).toMatch(/GetText\(whole \? most \+ 1 : ValueShort \+ 100\)/);
  });

  it('a whole value is cut at the limit', async () => {
    const long = 'x'.repeat(SYSTEM_LIMITS.uiReadValue + 500);
    const { sys } = helperOn('linux', long);
    const one = await (await sys.prepare({ tool: 'system_ui_read', app: 'Mousepad', from: '0.1' })).run(signal);
    const shown = /= "(x+…)"/.exec(one)![1];
    expect(shown.length).toBe(SYSTEM_LIMITS.uiReadValue);
  });
});
