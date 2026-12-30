// LibreOffice's process is called "LibreOffice" while it asks how to import a file, and "LibreOffice Calc" after: the name
// an agent read its window under goes on meaning it (11 turns of the Skydive chores were lost to "isn't running").
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { SystemControl, type Exec } from '../src/host/system';

const signal = new AbortController().signal;
function desk() {
  const state = { app: 'LibreOffice', pid: 7, also: '' };
  const run = async (e: Exec) => {
    const say = e.args[0] === 'apps' ? { apps: [state.also, state.app].filter(Boolean).map((name) => ({ name, pid: state.pid, path: '/x' })), windows: [{ id: 9, app: state.app, pid: state.pid, title: 'a.csv' }, ...(state.also ? [{ id: 10, app: state.also, pid: state.pid, title: 'b.odt' }] : [])] } : { title: 'a.csv', window: '9', nodes: [{ id: '0', role: 'window', name: 'a.csv' }, { id: '0.1', role: 'button', name: 'OK' }] };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say })}\n` };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, run });
  return { state, read: async (app: string) => (await sys.prepare({ tool: 'system_ui_read', app })).run(signal) };
}

describe.skipIf(process.platform === 'win32')('an app whose name grows longer while it runs', () => {
  it('is still meant by the name its window was read under', async () => {
    const d = desk();
    await d.read('LibreOffice');
    d.state.app = 'LibreOffice Calc';
    expect(await d.read('LibreOffice')).toContain("What LibreOffice Calc's window shows");
  });
  it('is the one in front where the process shows two that begin so', async () => {
    const d = desk();
    await d.read('LibreOffice');
    d.state.also = 'LibreOffice Writer';
    d.state.app = 'LibreOffice Calc';
    expect(await d.read('LibreOffice')).toContain("What LibreOffice Calc's window shows");
  });
  it('is not where that name was never read, the process is another, or the name is a different one', async () => {
    const d = desk();
    d.state.app = 'LibreOffice Calc';
    await expect(d.read('LibreOffice')).rejects.toThrow(/isn't running/);
    const e = desk();
    await e.read('LibreOffice');
    Object.assign(e.state, { app: 'LibreOffice Calc', pid: 8 });
    await expect(e.read('LibreOffice')).rejects.toThrow(/isn't running/);
    const f = desk();
    f.state.app = 'LibreOffice Writer';
    await f.read('LibreOffice Writer');
    f.state.app = 'LibreOffice Calc';
    await expect(f.read('LibreOffice Writer')).rejects.toThrow(/isn't running/);
  });
});
