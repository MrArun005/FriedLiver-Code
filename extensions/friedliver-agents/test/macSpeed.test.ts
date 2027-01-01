// How long what a person asks for most takes on a real Mac, and whether it was done: an app opened, a page, a window
// minimized. Run on CI's Mac (.github/workflows/mac-speed.yml) whenever its helper or system.ts changes, so that a step that
// became slow shows at once (a page took 18 s to open, 2027-01-01). Never on a person's own computer.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { spawnRunner, SystemControl, type Exec } from '../src/host/system';

const REAL = process.platform === 'darwin' && !!process.env.CI && process.env.FRIEDLIVER_SYSTEM_SMOKE === '1';
const note = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
};

describe.skipIf(!REAL)('what a person asks for most, on a real Mac', () => {
  let sys: SystemControl;
  let bin = '';
  let port = 0;
  const asked: string[] = [];
  const server = createServer((q, r) => {
    asked.push(q.url ?? '');
    r.setHeader('content-type', 'text/html');
    r.end(`<title>Practice ${q.url === '/shop' ? 'Shop' : 'Page'}</title><h1>Hello</h1><button>Add to cart</button>`);
  });
  const helper = (...args: string[]) => JSON.parse(execFileSync(path.join(bin, 'friedliver-ui'), args, { encoding: 'utf8' }).trim().split('\n').pop()!) as Record<string, unknown>;
  const inFront = () => execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.frontmostApplication.localizedName.js"], { encoding: 'utf8' }).trim();
  const quit = (name: string) => {
    try { execFileSync('/usr/bin/pkill', ['-x', name]); } catch { /* not running */ }
  };
  let steps: string[] = [];
  const timed = async (what: string, call: SystemCall): Promise<{ ms: number; said: string }> => {
    steps = [];
    const at = Date.now();
    const said = await sys.asAPerson(async () => (await sys.prepare(call)).run(new AbortController().signal));
    const ms = Date.now() - at;
    note(`- ${what}: **${ms} ms** (${steps.length} processes) ${said.replace(/\s+/g, ' ').slice(0, 170)}`);
    for (const s of steps) console.log(`    ${s}`);
    return { ms, said };
  };

  beforeAll(async () => {
    bin = mkdtempSync(path.join(os.tmpdir(), 'fl-bin-'));
    execFileSync('/bin/sh', [path.join(__dirname, '..', 'native', 'build.sh'), path.join(bin, 'friedliver-dictate')], { stdio: 'inherit' });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
    const real = spawnRunner('mac');
    sys = new SystemControl({
      platform: 'darwin', home: os.homedir(), shotsBase: os.tmpdir(), uiHelper: path.join(bin, 'friedliver-ui'), openLikeAPerson: () => true,
      openWaitMs: 10_000,
      run: async (e: Exec, signal: AbortSignal) => {
        const at = Date.now();
        const r = await real(e, signal);
        steps.push(`${Date.now() - at} ms ${path.basename(e.file)} ${e.args.filter((a) => a.length < 60).slice(0, 4).join(' ')} ${/"ms"/.test(r.stdout) ? r.stdout.trim().slice(0, 400) : ''}`);
        return r;
      },
    });
  }, 400_000);
  afterAll(async () => {
    quit('Google Chrome');
    // It writes its profile as it goes: gone first, or the folder cannot be cleared away.
    await new Promise((r) => setTimeout(r, 3000));
    server.closeAllConnections();
    server.close();
  });

  it('an app that does not run: Spotlight, its name, Return', async () => {
    quit('TextEdit');
    const r = await timed('open TextEdit, not running', { tool: 'system_open', app: 'TextEdit' });
    expect(r.said).toMatch(/window is up.*with Spotlight/s);
    expect(inFront()).toBe('TextEdit');
    expect(r.ms).toBeLessThan(8000);
  }, 60_000);

  it('an app that runs behind another: to the front', async () => {
    execFileSync('/usr/bin/open', ['-a', 'Finder']);
    await new Promise((r) => setTimeout(r, 1500));
    const r = await timed('open TextEdit, running', { tool: 'system_open', app: 'TextEdit' });
    expect(r.said).toMatch(/in front now/);
    expect(inFront()).toBe('TextEdit');
    expect(r.ms).toBeLessThan(3000);
  }, 60_000);

  it('a page, in Chrome that is open', async () => {
    // Started itself and left running: `open` did not come back on this machine, and the page is served from here.
    spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--no-first-run', '--no-default-browser-check', '--use-mock-keychain', `--user-data-dir=${mkdtempSync(path.join(os.tmpdir(), 'fl-chrome-'))}`, `http://127.0.0.1:${port}/`], { stdio: 'ignore', detached: true }).unref();
    for (let i = 0; i < 60 && !asked.includes('/'); i++) await new Promise((r) => setTimeout(r, 500));
    await new Promise((r) => setTimeout(r, 3000));
    await timed('open Chrome, running', { tool: 'system_open', app: 'Google Chrome' });
    const r = await timed('open a page in Chrome', { tool: 'system_open', url: `http://127.0.0.1:${port}/shop`, in: 'Google Chrome' });
    expect(asked, 'the page was really asked for').toContain('/shop');
    expect(r.said).toMatch(/by typing its address.*Practice Shop/s);
    expect(r.ms).toBeLessThan(6000);
  }, 120_000);

  it('where a person would click for it: the Dock, the address bar, the window’s own buttons', () => {
    const pid = execFileSync('/usr/bin/pgrep', ['-x', 'Google Chrome'], { encoding: 'utf8' }).trim().split('\n')[0];
    const aim = (...a: string[]) => {
      const at = Date.now();
      const r = helper('aim', ...a);
      note(`- aim ${a[1]}: ${Date.now() - at} ms ${JSON.stringify(r)}`);
      return r as { what?: string; frame?: number[] };
    };
    expect(aim(pid, 'address', '/Applications/Google Chrome.app')).toMatchObject({ what: 'address', frame: [expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number)] });
    expect(aim(pid, 'minimize', '-')).toMatchObject({ what: 'button' });
    expect(aim(pid, 'full_screen', '-')).toMatchObject({ what: 'button' });
    // In front already: there is nothing to click for it. An app that is not there has no icon.
    expect(aim('1', 'dock', '/Applications/Google Chrome.app').frame).toBeUndefined();
    expect(aim('1', 'dock', '/Applications/Not There.app').frame).toBeUndefined();
    // Whatever runs has an icon in the Dock while it runs.
    expect(aim('1', 'dock', '/System/Applications/TextEdit.app')).toMatchObject({ what: 'dock' });
  }, 60_000);

  it('a window minimized is off the screen', async () => {
    const r = await timed('minimize Chrome', { tool: 'system_window', app: 'Google Chrome', action: 'minimize' });
    expect(r.said).toMatch(/is minimized/);
    const shown = JSON.parse(execFileSync(path.join(bin, 'friedliver-screen'), ['apps'], { encoding: 'utf8' }).trim().split('\n').pop()!) as { windows: { app: string; title: string }[] };
    expect(shown.windows.filter((w) => w.app === 'Google Chrome' && w.title)).toEqual([]);
    expect(r.ms).toBeLessThan(4000);
    expect(helper('focused', '1')).toBeDefined();
  }, 60_000);

  it('pictures, a PDF, folders and a screenshot, each in one call, shown in Finder', async () => {
    const dir = mkdtempSync(path.join(os.homedir(), 'fl-batch-'));
    try {
      for (const n of ['a', 'b', 'c']) execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '/System/Library/CoreServices/DefaultDesktop.heic', '--resampleWidth', '1600', '--out', path.join(dir, `${n}.jpg`)], { stdio: 'ignore' });
      const small = await timed('resize three pictures', { tool: 'system_files', action: 'resize', paths: ['a', 'b', 'c'].map((n) => path.join(dir, `${n}.jpg`)), size: 400, to: path.join(dir, 'small') });
      expect(small.said).toMatch(/a\.jpg: 400 × \d+, b\.jpg: 400 × \d+, c\.jpg: 400 × \d+/);
      const cut = await timed('crop a picture', { tool: 'system_files', action: 'crop', paths: [path.join(dir, 'a.jpg')], area: { x: 10, y: 20, width: 300, height: 200 } });
      expect(cut.said).toMatch(/a \(cropped\)\.jpg: 300 × 200/);
      writeFileSync(path.join(dir, 'bill.txt'), 'Water bill\nTotal 41.20\n');
      execFileSync('/bin/sh', ['-c', `/usr/sbin/cupsfilter "${path.join(dir, 'bill.txt')}" > "${path.join(dir, 'bill.pdf')}" 2>/dev/null`]);
      const read = await timed('read a PDF and a text', { tool: 'system_files', action: 'read', paths: [path.join(dir, 'bill.pdf'), path.join(dir, 'bill.txt')] });
      expect(read.said.match(/Total 41\.20/g)).toHaveLength(2);
      const shot = await timed('save a screenshot', { tool: 'system_screen', to: path.join(dir, 'shots', 'now.png') });
      expect(shot.said).toMatch(/Saved the screenshot/);
      expect(existsSync(path.join(dir, 'shots', 'now.png'))).toBe(true);
      const made = await timed('create a folder', { tool: 'system_files', action: 'create_folder', paths: [path.join(dir, 'New')] });
      await timed('rename a file', { tool: 'system_files', action: 'rename', paths: [path.join(dir, 'c.jpg')], to: 'd.jpg' });
      await new Promise((r) => setTimeout(r, 500));
      expect(inFront()).toBe('Finder');
      expect(made.ms).toBeLessThan(2000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it('an app quit has gone', async () => {
    const runs = () => { try { return execFileSync('/usr/bin/pgrep', ['-x', 'TextEdit'], { encoding: 'utf8' }).trim(); } catch { return ''; } };
    expect(runs()).not.toBe('');
    const r = await timed('quit TextEdit', { tool: 'system_window', app: 'TextEdit', action: 'quit' });
    expect(r.said).toBe('Done: TextEdit has quit.');
    expect(runs()).toBe('');
    expect(r.ms).toBeLessThan(5000);
  }, 60_000);

  it('dark mode and back, and Wi-Fi said as it is', async () => {
    for (const on of [true, false]) expect((await timed(`dark mode ${on ? 'on' : 'off'}`, { tool: 'system_setting', name: 'dark_mode', on })).said).toMatch(on ? /reports dark mode/ : /reports the light look/);
    // This machine is reached over its cable, and may have no Wi-Fi at all: then that is what is said.
    const wifi = await timed('Wi-Fi on', { tool: 'system_setting', name: 'wifi', on: true }).then((r) => r.said, (e: Error) => e.message);
    note(`- Wi-Fi on: ${wifi}`);
    expect(wifi).toMatch(/^Done: Wi-Fi is on\.$|^This Mac has no Wi-Fi\.$/);
  }, 60_000);

  it('whose the clipboard is: told by the Mac itself', async () => {
    execFileSync('/usr/bin/pbcopy', { input: 'theirs' });
    expect(await sys.clipboardIsOurs()).toBe(false);
    const done = await sys.copying();
    execFileSync('/usr/bin/pbcopy', { input: 'theirs' });
    await done();
    expect(await sys.clipboardIsOurs()).toBe(true);
    execFileSync('/usr/bin/pbcopy', { input: 'theirs' });
    expect(await sys.clipboardIsOurs()).toBe(false);
  });

  it('last: the screen locked', async () => {
    const r = await timed('lock the screen', { tool: 'system_ui_keys', app: 'Finder', keys: 'lock_screen' });
    expect(r.said).toMatch(/^Pressed lock_screen/);
    const locked = () => /CGSSessionScreenIsLocked/.test(execFileSync('/usr/sbin/ioreg', ['-n', 'Root', '-d1', '-a'], { encoding: 'utf8' }));
    for (let i = 0; i < 20 && !locked(); i++) await new Promise((done) => setTimeout(done, 250));
    expect(locked(), 'the Mac itself says that its screen is locked').toBe(true);
  }, 30_000);
});
