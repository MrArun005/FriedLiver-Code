// How long what a person asks for most takes on a real Mac, and whether it was done: an app opened, a page, a window
// minimized. Run on CI's Mac (.github/workflows/mac-speed.yml) whenever its helper or system.ts changes, so that a step that
// became slow shows at once (a page took 18 s to open, 2027-01-01). Never on a person's own computer.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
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
    if (q.url === '/long') return void r.end(`<title>Long Read</title><nav>${'<a href="/">Menu entry</a> '.repeat(40)}</nav><main>${Array.from({ length: 12 }, (_, i) => `<div><div><div><div><div><div><div><div><div><h2>Part ${i + 1}</h2><p>Sentence number ${i + 1} tells about the <a href="/">green heron</a> and its river, at some length, so that it is an article.</p></div></div></div></div></div></div></div></div></div>`).join('')}</main>`);
    // Slow to answer: the page before it is still up, and loaded.
    if (q.url === '/later') return void setTimeout(() => r.end('<title>Jobs</title><h1>Jobs</h1><p>Seven jobs for a gardener</p><button>Apply</button>'), 900);
    r.end(`<title>${q.url === '/close-me' ? 'Close Me' : q.url === '/shop' ? 'Practice Shop' : 'Practice Page'}</title><h1>Hello</h1><button>Add to cart</button>`);
  });
  const helper = (...args: string[]) => JSON.parse(execFileSync(path.join(bin, 'friedliver-ui'), args, { encoding: 'utf8' }).trim().split('\n').pop()!) as Record<string, unknown>;
  const inFront = () => execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.frontmostApplication.localizedName.js"], { encoding: 'utf8' }).trim();
  const quit = (name: string) => {
    try { execFileSync('/usr/bin/pkill', ['-x', name]); } catch { /* not running */ }
  };
  let steps: string[] = [];
  const timed = async (what: string, call: SystemCall, read = false): Promise<{ ms: number; said: string }> => {
    steps = [];
    const at = Date.now();
    const said = await sys.asAPerson(async () => {
      const p = await sys.prepare(call);
      const signal = new AbortController().signal;
      return read ? p.thenRead!.run(signal) : p.run(signal);
    });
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

  it('a long page comes back with its words, not only its frame', async () => {
    const r = await timed('open a long page', { tool: 'system_open', url: `http://127.0.0.1:${port}/long`, in: 'Google Chrome' }, true);
    const pid = execFileSync('/usr/bin/pgrep', ['-x', 'Google Chrome'], { encoding: 'utf8' }).trim().split('\n')[0];
    const words = helper('words', pid, '4000', '8000') as { text: string; loaded: boolean };
    note(`- words: ${JSON.stringify(words).slice(0, 300)}`);
    expect(words.loaded).toBe(true);
    expect(words.text).toContain('Sentence number 12 tells about the green heron and its river');
    expect(words.text).not.toContain('Menu entry');
    expect(r.said).toContain('Sentence number 12');
  }, 60_000);

  it.each(['Google Chrome', 'Safari'])('a page that is slow to answer is read, not the one before it: %s', async (browser) => {
    if (browser === 'Safari') await timed('open a page in Safari', { tool: 'system_open', url: `http://127.0.0.1:${port}/shop`, in: browser }, true);
    const r = await timed(`open a slow page in ${browser}`, { tool: 'system_open', url: `http://127.0.0.1:${port}/later`, in: browser }, true);
    expect(r.said).toContain('Seven jobs for a gardener');
    expect(r.said).not.toContain('another address');
    if (browser === 'Safari') quit('Safari');
  }, 90_000);

  it('a tab closed with its keys: it has gone, and the one before is there', async () => {
    const windows = () => (JSON.parse(execFileSync(path.join(bin, 'friedliver-screen'), ['apps'], { encoding: 'utf8' }).trim().split('\n').pop()!) as { windows: { app: string; title: string }[] }).windows.filter((w) => w.app === 'Google Chrome' && w.title).map((w) => w.title);
    const before = windows();
    await timed('a tab to close', { tool: 'system_open', url: `http://127.0.0.1:${port}/close-me`, in: 'Google Chrome' });
    expect(windows().join()).toContain('Close Me');
    const r = await timed('close the tab', { tool: 'system_ui_keys', app: 'Google Chrome', keys: 'cmd+w' });
    await new Promise((done) => setTimeout(done, 500));
    expect(windows().join()).not.toContain('Close Me');
    expect(windows()).toHaveLength(before.length);
    expect(r.ms).toBeLessThan(5000);
  }, 60_000);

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
    // Opened again: that very window comes back, and no new one beside it.
    await timed('open Chrome, minimized', { tool: 'system_open', app: 'Google Chrome' });
    const back = JSON.parse(execFileSync(path.join(bin, 'friedliver-screen'), ['apps'], { encoding: 'utf8' }).trim().split('\n').pop()!) as { windows: { app: string; title: string }[] };
    expect(back.windows.filter((w) => w.app === 'Google Chrome' && w.title)).toHaveLength(1);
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

  it('a file, opened in the app that macOS opens it in, comes back with its window', async () => {
    const dir = mkdtempSync(path.join(os.homedir(), 'fl-open-'));
    writeFileSync(path.join(dir, 'hello heron.txt'), 'The heron is home.\n');
    const r = await timed('open a text', { tool: 'system_open', path: path.join(dir, 'hello heron.txt') }, true);
    expect(r.said).toMatch(/in TextEdit\..*its window is up.*The heron is home/s);
    rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it('a second folder opens in the Finder window that is there', async () => {
    const dir = mkdtempSync(path.join(os.homedir(), 'fl-two-'));
    for (const n of ['First', 'Second']) mkdirSync(path.join(dir, n));
    const finders = () => (JSON.parse(execFileSync(path.join(bin, 'friedliver-screen'), ['apps'], { encoding: 'utf8' }).trim().split('\n').pop()!) as { windows: { app: string; title: string }[] }).windows.filter((w) => w.app === 'Finder' && w.title).map((w) => w.title);
    await timed('open a folder', { tool: 'system_open', path: path.join(dir, 'First') });
    const before = finders();
    const r = await timed('open another folder', { tool: 'system_open', path: path.join(dir, 'Second') });
    const after = finders();
    // A file made in a folder that no window shows: shown to who watches, in the same window.
    mkdirSync(path.join(dir, 'Third'));
    await timed('make a file', { tool: 'system_files', action: 'create_file', paths: [path.join(dir, 'Third', 'a.txt')], text: 'a' });
    await new Promise((done) => setTimeout(done, 1500));
    const made = finders();
    note(`- after a file was made: ${made.join(', ')}`);
    note(`- Finder windows: ${before.join(', ')} → ${after.join(', ')}`);
    expect(r.said).toContain('in the Finder window that was open');
    expect(after).toContain('Second');
    expect(after).toHaveLength(before.length);
    expect(made).toContain('Third');
    expect(made).toHaveLength(before.length);
    rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it('a document saved under a name is in the folder that was asked for', async () => {
    const dir = mkdtempSync(path.join(os.homedir(), 'fl-save-'));
    try {
      await timed('open TextEdit', { tool: 'system_open', app: 'TextEdit' });
      await timed('a new document with a line', { tool: 'system_ui_plan', app: 'TextEdit', steps: [{ do: 'keys', keys: 'cmd+n', effect: 'reversible' }, { do: 'wait', ms: 1000 }, { do: 'type', text: 'Herons', effect: 'reversible' }] } as SystemCall);
      const file = path.join(dir, 'birds.rtf');
      const r = await timed('save as', { tool: 'system_ui_plan', app: 'TextEdit', steps: [{ do: 'save_as', path: file, effect: 'reversible' }] } as SystemCall);
      note(`- the save: ${r.said.slice(0, 600).replace(/\s+/g, ' ')}`);
      expect(existsSync(file)).toBe(true);
      expect(r.said).toMatch(/Saved as/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 90_000);

  // Its own job has it (mac-speed.yml): the job above takes no time to install it.
  it.runIf(process.env.FRIEDLIVER_OFFICE === '1')('LibreOffice: a sheet opened from a .csv is saved as .xlsx, in one call', async () => {
    const dir = mkdtempSync(path.join(os.homedir(), 'fl-office-'));
    try {
      const csv = path.join(dir, 'birds.csv');
      const file = path.join(dir, 'birds.xlsx');
      writeFileSync(csv, 'Bird,Count\nHeron,12\nTern,7\n');
      const plan = (steps: unknown[]) => parseCall('system_ui_plan', { app: 'LibreOffice', steps }) as SystemCall;
      // Its first start takes long, and a file it is started with is lost in it: the app first, then the sheet.
      let shown = '';
      const until = async (what: RegExp) => {
        for (let i = 0; i < 25 && !what.test(shown); i++) {
          await new Promise((r) => setTimeout(r, 1000));
          shown = await timed('what LibreOffice shows', { tool: 'system_ui_read', app: 'LibreOffice' } as SystemCall).then((r) => r.said, (e: Error) => e.message);
        }
      };
      execFileSync('/usr/bin/open', ['-a', '/Applications/LibreOffice.app'], { timeout: 60_000 });
      await until(/Calc Spreadsheet/);
      execFileSync('/usr/bin/open', ['-a', '/Applications/LibreOffice.app', csv], { timeout: 60_000 });
      // It asks how the .csv is to be read.
      await until(/Text Import|Separat|birds\.csv/);
      console.log(shown.slice(0, 5000));
      const ok = await sys.onFullAuto(() => timed('the .csv read as it says', plan([{ do: 'press', name: 'OK', role: 'button', effect: 'reversible' }, { do: 'wait', ms: 3000 }])));
      console.log(ok.said.slice(0, 3000));
      // The welcome of a first start stands over the sheet: closed, as a person does once.
      if (/Welcome to LibreOffice/.test(ok.said)) console.log((await sys.onFullAuto(() => timed('the welcome closed', plan([{ do: 'press', name: 'Close window', role: 'button', effect: 'read_only' }, { do: 'wait', ms: 1500 }])))).said.slice(0, 1500));
      const r = await sys.onFullAuto(() => timed('save as .xlsx', plan([{ do: 'save_as', path: file, effect: 'reversible' }])));
      console.log(r.said.slice(0, 6000), readdirSync(dir));
      expect(r.said).toMatch(/Saved as/);
      expect(readFileSync(file).subarray(0, 2).toString()).toBe('PK');
      expect(readFileSync(csv, 'utf8')).toBe('Bird,Count\nHeron,12\nTern,7\n');
    } finally {
      quit('soffice');
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180_000);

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
