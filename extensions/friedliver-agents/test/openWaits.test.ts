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

describe.skipIf(process.platform === 'win32')('a page opened that a window shows already', () => {
  /** Chrome shows `title` with `bar` in its address bar, before and after. */
  async function again(bar: string, waits = 5000, app = 'Google Chrome'): Promise<{ said: string; ms: number }> {
    const windows: Win[] = [{ id: 7, app, pid: 50, title: 'Depot - Google Chrome' }];
    const run = async (e: Exec) => {
      const say = e.args[0] === 'apps' ? { apps: [{ name: app, pid: 50, path: '/x' }], windows } : e.args[0] === 'read' ? { title: windows[0].title, window: '7', nodes: [{ id: '0', role: 'window', name: windows[0].title }, { id: '0.1', role: 'text field', name: 'Address and search bar', value: bar }] } : { ok: true };
      return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say })}\n` };
    };
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, openWaitMs: waits, links: () => 'external', run });
    const p = await sys.prepare({ tool: 'system_open', url: 'http://depot.example/boxes/' });
    const t = performance.now();
    return { said: await p.run(signal), ms: performance.now() - t };
  }
  it('is there when the address bar says so: its title is no new one, and ten seconds passed for it', async () => {
    const r = await again('depot.example/boxes');
    expect(r.said).toContain('its window shows that address, “Depot - Google Chrome”');
    expect(r.ms).toBeGreaterThan(1000);
    expect(r.ms).toBeLessThan(2600);
  });
  it("the same where the browser's window goes by another name than the browser (25 s were waited for nothing)", async () => {
    const r = await again('depot.example/boxes', 5000, 'Chromium-browser');
    expect(r.said).toMatch(/its window shows that address|the same title as before/);
    expect(r.ms).toBeLessThan(2900);
  });
  it('is not there while the address bar shows another one', async () => {
    for (const bar of ['depot.example/boxes/2', 'evil.example/?depot.example/boxes', '']) expect((await again(bar, 1500)).said, bar).toContain('the page is still starting');
  });
});

describe.skipIf(process.platform === 'win32')("a page opened in the person's own browser", () => {
  async function open(o: { entry?: string; loaded?: boolean; title?: string; waits?: number }) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-open-page-'));
    writeFileSync(path.join(dir, 'chrome.desktop'), '[Desktop Entry]\nType=Application\nName=Google Chrome\nExec=chrome %U\n');
    writeFileSync(path.join(dir, 'kate.desktop'), '[Desktop Entry]\nType=Application\nName=Kate\nExec=kate %U\n');
    let windows: Win[] = [];
    const asked: string[][] = [];
    const run = async (e: Exec) => {
      asked.push(e.args);
      if (e.args[0] === 'launch') windows = [{ id: 7, app: 'Google Chrome', pid: 50, title: o.title ?? 'Boxes - Google Chrome' }];
      const say = { apps: { apps: windows.map((w) => ({ name: w.app, pid: w.pid, path: '/x' })), windows }, handler: { entry: o.entry ?? 'chrome.desktop' }, loaded: { ok: true, loaded: o.loaded ?? true }, read: { title: 'Depot', window: '7', nodes: Array.from({ length: 14 }, (_, i) => ({ id: `0.${i}`, role: 'text', name: `There are ${i} boxes` })) } }[e.args[0]] ?? { ok: true };
      return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say })}\n` };
    };
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [dir], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, openWaitMs: o.waits ?? 3000, links: () => 'external', run });
    const p = await sys.prepare({ tool: 'system_open', url: 'http://depot.example/boxes' });
    return { p, asked, said: await (p.thenRead ? p.thenRead.run(signal) : p.run(signal)) };
  }
  it('is handed back once it has loaded, so that it is not read in another step', async () => {
    const r = await open({});
    expect(r.p).toMatchObject({ target: 'url:http://depot.example', text: 'http://depot.example/boxes', thenRead: { risk: 'browser', target: 'app:Google Chrome' } });
    expect(r.said).toMatch(/^Opened http:\/\/depot\.example\/boxes in Google Chrome: its window shows “Boxes - Google Chrome” Its window now \(up to date|^Opened http:\/\/depot\.example\/boxes in Google Chrome: its window shows “Boxes - Google Chrome”\. Its window now/);
    expect(r.said).toContain('There are 13 boxes');
    expect(r.said).not.toContain('read it with system_ui_read');
    const at = (cmd: string) => r.asked.findIndex((a) => a[0] === cmd && (cmd !== 'read' || a.length === 7));
    expect(at('loaded')).toBeGreaterThan(0);
    expect(at('read')).toBeGreaterThan(at('loaded'));
    expect((await open({ loaded: false })).said).toContain('The page is still loading after 4 s: more may come.');
  });
  it('with a tab that never says a title is waited for 5 s from when it came up, however long the browser may take to start', async () => {
    const t = performance.now();
    expect((await open({ title: 'Untitled - Google Chrome', waits: 6000 })).said).toContain('its window shows “Untitled - Google Chrome”');
    expect(performance.now() - t).toBeLessThan(8000);
  }, 20_000);
  it('goes as before where the browser is not known', async () => {
    for (const entry of ['', 'kate.desktop']) {
      const r = await open({ entry });
      expect(r.p.thenRead, entry).toBeUndefined();
      expect(r.asked, entry).toContainEqual(['launch', 'xdg-open', 'http://depot.example/boxes']);
    }
  });
});

describe.skipIf(process.platform === 'win32')('a file opened with no app named', () => {
  /** The desktop opens it in Calc (`entry`), which was running before if `was`. */
  async function open(entry: string, was: Win[] = [], after: Win[] = [{ id: 9, app: 'LibreOffice Calc', pid: 50, title: 'parts.csv' }]) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-open-own-'));
    writeFileSync(path.join(dir, 'calc.desktop'), '[Desktop Entry]\nType=Application\nName=LibreOffice Calc\nExec=libreoffice --calc %U\n');
    writeFileSync(path.join(dir, 'term.desktop'), '[Desktop Entry]\nType=Application\nName=Terminal\nExec=xterm\n');
    const file = path.join(dir, 'parts.csv');
    writeFileSync(file, 'a,b\n1,2\n');
    let windows = was;
    const launched: string[][] = [];
    const run = async (e: Exec) => {
      if (e.args[0] === 'launch') {
        launched.push(e.args.slice(1));
        windows = [...after, ...was];
      }
      const say = e.args[0] === 'apps' ? { apps: [...new Map(windows.map((w) => [w.pid, { name: w.app, pid: w.pid, path: '/x' }])).values()], windows } : e.args[0] === 'handler' ? { entry } : { ok: true, ready: true };
      return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say })}\n` };
    };
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [dir], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, openWaitMs: 5000, run });
    const p = await sys.prepare({ tool: 'system_open', path: file });
    const t = performance.now();
    return { target: p.target, said: await p.run(signal), ms: performance.now() - t, launched, file, dir };
  }
  it("is opened in the desktop's own app for it, and its window waited for", async () => {
    const r = await open('calc.desktop');
    expect(r.launched).toEqual([['gio', 'launch', path.join(r.dir, 'calc.desktop'), r.file]]);
    expect(r.target).toBe(`file:${r.file}`);
    expect(r.said).toContain('in LibreOffice Calc. Opened LibreOffice Calc: its window is up (“parts.csv”)');
  });
  it('is there at once when an app that was running opens a new window for it', async () => {
    const r = await open('calc.desktop', [{ id: 3, app: 'LibreOffice Calc', pid: 50, title: 'other.csv' }]);
    expect(r.said).toContain('its window is up (“parts.csv”)');
    expect(r.ms).toBeLessThan(900);
  });
  it('goes as before where the app is not known, or is one FriedLiver does not work in', async () => {
    for (const entry of ['', 'gone.desktop', '../calc.desktop', 'term.desktop']) {
      const r = await open(entry);
      expect(r.launched, entry).toEqual([['xdg-open', r.file]]);
      expect(r.said, entry).toBe(`Opened ${r.file}.`);
    }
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
