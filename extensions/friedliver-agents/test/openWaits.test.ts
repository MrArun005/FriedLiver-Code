// system_open goes on as soon as what it opened is there. In 100 chores of 2026-12-23 about 13 files opened with no app
// named took the whole five seconds of the Linux helper's wait, and nearly every table opened in LibreOffice Calc the ten
// seconds of FriedLiver's own, after which it said that no window was up while one was.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SystemControl, type Exec } from '../src/host/system';

const signal = new AbortController().signal;
type Win = { id: number; app: string; pid: number; title: string };

describe('a file opened in an app it was named', () => {
  /** What is on screen once the file was opened; `was`: before. */
  async function open(after: Win[], was: Win[] = [], waits = 400): Promise<{ said: string; ms: number }> {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-open-waits-'));
    writeFileSync(path.join(dir, 'calc.desktop'), '[Desktop Entry]\nType=Application\nName=LibreOffice Calc\nExec=libreoffice --calc %U\n');
    const file = path.join(dir, 'parts.csv');
    writeFileSync(file, 'a,b\n1,2\n');
    let windows = was;
    const run = async (e: Exec) => {
      if (e.args[0] === 'launch') windows = after;
      const say = e.args[0] === 'apps' ? { apps: [...new Map(windows.map((w) => [w.pid, { name: w.app, pid: w.pid, path: '/x' }])).values()], windows } : { ok: true, ready: true };
      return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say })}\n` };
    };
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [dir], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, openWaitMs: waits, run });
    const p = await sys.prepare({ tool: 'system_open', path: file, in: 'LibreOffice Calc' });
    const t = performance.now();
    return { said: await p.run(signal), ms: performance.now() - t };
  }
  const asks: Win = { id: 7, app: 'LibreOffice', pid: 50, title: 'Text Import - [parts.csv]' };

  it.skipIf(process.platform === 'win32')('is there when its first window asks about the file, under the suite\'s name', async () => {
    for (const was of [[], [{ id: 3, app: 'LibreOffice', pid: 50, title: 'Text Import - [other.csv]' }]]) {
      const r = await open([asks, ...was], was, 5000);
      expect(r.said).toContain('Opened LibreOffice Calc: its window is up (“Text Import - [parts.csv]”)');
      expect(r.ms).toBeLessThan(2500);
    }
  });
  it.skipIf(process.platform === 'win32')("is not there for another program's window, one of another file, or one that was there before", async () => {
    for (const [after, was] of [
      [[{ ...asks, app: 'AbiWord' }], []],
      [[{ ...asks, app: 'Libre' }], []],
      [[{ ...asks, title: 'Text Import - [other.csv]' }], []],
      [[asks], [asks]],
    ] as [Win[], Win[]][])
      expect((await open(after, was)).said, JSON.stringify(after)).toContain('is still starting: no window of it is up');
  });
});

describe.runIf(process.platform === 'linux')('the Linux helper starting a file\'s own app', () => {
  const helper = path.join(__dirname, '..', 'native', 'linux', 'friedliver-linux.py');
  /** The helper's own launch, with an xdg-open that goes on running as an app does, and the windows X lists. */
  function launch(windows: string, app: string): { ms: number; out: string } {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-launch-'));
    const xdg = path.join(dir, 'xdg-open');
    writeFileSync(xdg, `#!/bin/sh\n${app}\n`);
    chmodSync(xdg, 0o755);
    const py = `import sys, time, importlib.util
spec = importlib.util.spec_from_file_location('fl', ${JSON.stringify(helper)})
fl = importlib.util.module_from_spec(spec); spec.loader.exec_module(fl)
fl.ARGS = ['launch', 'xdg-open', '/tmp/a.txt']
fl.LAUNCHERS = {'gio': '/bin/false', 'xdg-open': ${JSON.stringify(xdg)}}
fl.LAUNCH_WAIT_S = 1.5
start = time.monotonic()
fl.stacking = lambda: ${windows}
try:
    fl.launch()
except fl.Finished:
    pass`;
    const t = performance.now();
    let out: string;
    try {
      out = execFileSync('python3', ['-I', '-B', '-c', py], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', DISPLAY: ':9', FL_LINUX_REEXEC: '1' } });
    } catch (err) {
      out = String((err as { stdout?: string }).stdout ?? '') + String((err as { stderr?: string }).stderr ?? '');
    }
    return { ms: performance.now() - t, out };
  }
  it('answers when a new window is up, not when the app quits or the wait is over', () => {
    const r = launch('[1, 2] if time.monotonic() - start > 0.3 else [1]', 'sleep 4');
    expect(r.out).toContain('"ok": true');
    expect(r.ms).toBeLessThan(1300);
  });
  it('without a new window it waits as before, and a failure is still said', () => {
    const none = launch('[1]', 'sleep 4');
    expect(none.out).toContain('"ok": true');
    expect(none.ms).toBeGreaterThan(1400);
    expect(launch('[1]', 'echo "no application for it" >&2; exit 3').out).toContain('no application for it');
  });
});
