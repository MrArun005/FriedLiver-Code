// App control on Linux asks less and checks as much: the app's identity is used again only while it is certain
// (host/system.ts).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';

const UI = '/app/bin/friedliver-ui';
type Control = { role: string; name: string; dialog?: string };

/** A calculator as the helper sees it: `press` lists what was really pressed. */
function desk(controls: Record<string, Control>, over: { app?: string; onPress?: (id: string) => void } = {}) {
  const state = { controls, pressed: [] as string[], runs: [] as Exec[], start: '100', apps: [{ name: over.app ?? 'Calc', pid: 701, path: '/usr/bin/calc' }] };
  const described = (id: string) => {
    const c = state.controls[id];
    return c ? { trusted: true, role: c.role, name: c.name, secure: false, disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: c.dialog ?? '', default: '' } : { trusted: true, error: 'gone' };
  };
  const answer = (e: Exec): object => {
    const [cmd, , ...rest] = e.args;
    if (cmd === 'apps') return { apps: state.apps, windows: state.apps.map((a, i) => ({ id: 50 + i, app: a.name, pid: a.pid, title: a.name })) };
    if (cmd === 'read') return { trusted: true, title: 'Calc', window: '50', windows: ['50'], nodes: Object.entries(state.controls).map(([id, c]) => ({ id, role: c.role, name: c.name })) };
    if (cmd === 'describe') return rest.length > 1 ? { trusted: true, many: Object.fromEntries(rest.map((id) => [id, described(id)])) } : described(rest[0]);
    if (cmd === 'act') {
      const now = described(rest[0]);
      if ('error' in now) return now;
      if (e.env?.FL_UI_EXPECT && JSON.stringify(now) !== JSON.stringify(JSON.parse(e.env.FL_UI_EXPECT))) return { trusted: true, error: 'changed' };
      state.pressed.push(state.controls[rest[0]]!.name);
      over.onPress?.(rest[0]);
    }
    return { trusted: true, ok: true };
  };
  const sys = new SystemControl({
    platform: 'linux',
    env: { DISPLAY: ':99', PATH: '/usr/bin' },
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    uiHelper: UI,
    appControl: () => 'doit',
    processStart: () => state.start,
    run: async (e): Promise<ExecResult> => {
      state.runs.push(e);
      return { code: 0, stdout: `${JSON.stringify(answer(e))}\n`, stderr: '' };
    },
  });
  const count = (cmd: string) => state.runs.filter((r) => r.args[0] === cmd).length;
  const signal = new AbortController().signal;
  const read = async () => (await sys.prepare({ tool: 'system_ui_read', app: state.apps[0]!.name })).run(signal);
  const plan = (ids: string[]) => sys.prepare({ tool: 'system_ui_plan', app: state.apps[0]!.name, steps: ids.map((id) => ({ do: 'press' as const, id })) });
  return { sys, state, count, read, plan, signal };
}
const keys = (): Record<string, Control> => ({ '0.1': { role: 'button', name: 'One' }, '0.2': { role: 'button', name: 'Two' }, '0.3': { role: 'button', name: 'Three' } });

describe('the app a name means, used again', () => {
  it('is not looked up again for the next step, and is once the process is another', async () => {
    const d = desk(keys());
    await d.read();
    const before = d.count('apps');
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBe(before);
    // The same number, another process: looked up again.
    d.state.start = '200';
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBeGreaterThan(before);
  });

  it('is forgotten when the person stops app control, and when an app is focused', async () => {
    const d = desk(keys());
    await d.read();
    d.sys.stop();
    d.sys.resume();
    const before = d.count('apps');
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBeGreaterThan(before);
    const then = d.count('apps');
    await d.sys.prepare({ tool: 'system_focus', app: 'Calc' });
    const after = d.count('apps');
    expect(after).toBeGreaterThan(then);
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBeGreaterThan(after);
  });

  it("never lets a step into FriedLiver's own window", async () => {
    const d = desk(keys(), { app: 'FriedLiver' });
    for (let i = 0; i < 2; i++) await expect(d.read()).rejects.toThrow(/own windows/);
    // system_open can open FriedLiver, and keeps what it opened: not that.
    const opened = d.sys as unknown as { keepIdentity(name: string, app: object, windows: object[]): void };
    opened.keepIdentity('FriedLiver', { name: 'FriedLiver', pid: 701 }, [{ id: 50, app: 'FriedLiver', pid: 701, title: '' }]);
    await expect(d.read()).rejects.toThrow(/own windows/);
  });
});
