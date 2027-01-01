// Everyday commands as said to Maya, with no model, on CI's real desktops (ci.yml "everyday"): each is matched from
// its words (matchQuick, matchInstant), run by the real host code (SystemControl) and then checked by something else
// than what the host answered: the window list, the page's own server, the volume read again.
// Every command's seconds go to a table (the log, the job summary, everyday-<os>.json), warm: a first run that starts
// the helper is timed on its own. A slow command is reported, not failed: the runner is not a person's computer. A
// wrong one fails. The searches on public sites are reported only: a site may refuse a runner.
//
// Gated by FRIEDLIVER_EVERYDAY: it opens and quits Notepad/TextEdit, the browser and a folder window.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { matchQuick, quickRun } from '../src/host/quickTask';
import { SystemControl } from '../src/host/system';
import { instantCall, instantSaid, matchInstant, type Instant } from '../src/shared/instant';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_EVERYDAY;
const OUT = process.env.FRIEDLIVER_EVERYDAY_DIR ?? path.join(os.tmpdir(), 'everyday');
const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const EDITOR = MAC ? 'TextEdit' : 'Notepad';
const BROWSER = MAC ? 'Safari' : 'msedge';

interface Row { said: string; ms: number; target?: number; result: string }
const rows: Row[] = [];
let idle: { cpu: number; mb: number } | undefined;

async function until<T>(read: () => Promise<T> | T, ok: (v: T) => boolean, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v) || Date.now() >= end) return v;
    await sleep(100);
  }
}

describe.runIf(ON)('everyday commands on a real desktop', () => {
  let sys: SystemControl;
  let last: Instant | undefined;
  let server: Server;
  let base = '';
  const hits: Record<string, number> = {};

  const act = async (call: SystemCall, said?: string) => (await sys.prepare(call, said)).run(signal);
  const windows = async () => (await sys.running(signal)).windows;
  const titles = async () => (await windows()).map((w) => `${w.app}: ${w.title}`);
  const showing = (page: string) => until(titles, (t) => t.some((x) => x.includes(page)));

  /** One command as said, in the app in front: how long it took, and what Maya would say. */
  async function say(said: string, front?: string, target = 500): Promise<string> {
    const cmd = matchInstant(said);
    expect(cmd, said).not.toBeNull();
    const plan = instantCall(cmd!, front, last, MAC);
    expect(plan, said).toBeDefined();
    const t = performance.now();
    try {
      const done = await act(plan!.call, said);
      last = plan!.did;
      const answer = instantSaid(plan!.did, done) ?? done;
      rows.push({ said, ms: Math.round(performance.now() - t), target, result: answer.split('\n')[0].slice(0, 110) });
      return answer;
    } catch (err) {
      rows.push({ said, ms: Math.round(performance.now() - t), target, result: `failed: ${String(err instanceof Error ? err.message : err).slice(0, 140)}` });
      throw err;
    }
  }

  /** What is on the screen now, kept with the results. */
  function picture(name: string): void {
    if (!(WIN || MAC)) return;
    mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, `${name.replace(/[^\w]+/g, '-').slice(0, 40)}.png`);
    try {
      if (MAC) execFileSync('/usr/sbin/screencapture', ['-x', file], { timeout: 15_000, stdio: 'ignore' });
      else execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Drawing, System.Windows.Forms; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $m = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($m).CopyFromScreen($b.Left, $b.Top, 0, 0, $m.Size); $m.Save($env:FL_SHOT)'], { env: { ...process.env, FL_SHOT: file }, timeout: 30_000, stdio: 'ignore' });
    } catch {
      // Without a picture.
    }
  }

  afterEach((ctx) => {
    if (ctx.task.result?.state === 'fail') picture(ctx.task.name);
  });

  beforeAll(async () => {
    let uiHelper: string | undefined;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 600_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
    } else if (!WIN) uiHelper = '/bin/true'; // Linux: the volume only, which needs no helper.
    sys = new SystemControl({ home: os.homedir(), shotsBase: mkdtempSync(path.join(os.tmpdir(), 'fl-everyday-')), ...(uiHelper ? { uiHelper } : {}), ...(!WIN && !MAC ? { platform: 'linux' as const, env: { ...process.env, DISPLAY: process.env.DISPLAY ?? ':99' } } : {}), appControl: () => 'doit', whileIWork: () => 'pause', ownCursor: () => true });
    server = createServer((rq, rs) => {
      const page = (rq.url ?? '').slice(1);
      hits[page] = (hits[page] ?? 0) + 1;
      // "slow": the page's title comes late, as a real page's does.
      setTimeout(() => {
        rs.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
        const body = page === 'order' ? `<label>Item <select id=i onchange="fetch('/chose-'+this.value)"><option value="">Choose…</option><option value=scarf>Wool scarf</option><option value=jacket>Rain jacket</option></select></label>` : `<h1>${page}</h1>`;
        rs.end(`<!doctype html><meta charset=utf-8><title>Everyday ${page}</title>${body}`);
      }, page === 'slow' ? 1500 : 0);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (WIN || MAC) {
      const t = performance.now();
      sys.warm();
      await sys.running(signal);
      // warm() goes on after the first answer: what each command needs is compiled.
      await until(() => (sys as unknown as { warming: boolean }).warming, (w) => !w, 40_000);
      rows.push({ said: '(the helper started and warmed up)', ms: Math.round(performance.now() - t), result: '' });
    }
  }, 900_000);

  afterAll(() => {
    server?.close();
    const line = (r: Row) => `| ${r.said} | ${(r.ms / 1000).toFixed(2)} s | ${r.target ? `${(r.target / 1000).toFixed(1)} s ${r.ms <= r.target ? 'met' : '**over**'}` : ''} | ${r.result.replace(/\|/g, '/')} |`;
    const table = [`### Everyday commands, ${os.type()}`, '', '| Said | Took | Target | Answer |', '|---|---|---|---|', ...rows.map(line), ...(idle ? ['', `The helper at rest: ${idle.cpu.toFixed(2)}% of one processor, ${Math.round(idle.mb)} MB.`] : [])].join('\n');
    console.log(table);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, `everyday-${process.platform}.json`), JSON.stringify({ os: `${os.type()} ${os.release()}`, at: new Date().toISOString(), rows, idle }, null, 1));
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n\n`);
  });

  // Windows: a web page's drop-down took what was filled in and stayed on "Choose…".
  it.runIf(WIN)('a drop-down on a web page is chosen from, and says what it has', async () => {
    await act({ tool: 'system_open', url: `${base}/order`, in: 'Microsoft Edge' });
    expect((await showing('Everyday order')).join('\n')).toContain('Everyday order');
    const find = async () => /#([\d.]+) (?:combo box|popup) "Item/.exec(await act({ tool: 'system_ui_read', app: BROWSER }))?.[1];
    const id = await until(find, (x) => !!x, 15_000);
    expect(id, 'the drop-down is in the outline').toBeTruthy();
    const t = performance.now();
    const said = await act({ tool: 'system_ui_act', app: BROWSER, id: id!, action: 'set_value', value: 'Rain jacket' });
    rows.push({ said: '(choose in a drop-down)', ms: Math.round(performance.now() - t), result: said.split('\n')[0].slice(0, 110) });
    expect(said).toMatch(/^Done/);
    // The page itself was told: its own change event, not only what the box shows.
    expect(await until(() => hits['chose-jacket'] ?? 0, (n) => n > 0)).toBeGreaterThan(0);
    await expect(act({ tool: 'system_ui_act', app: BROWSER, id: (await find())!, action: 'set_value', value: 'Umbrella' })).rejects.toThrow(/no choice of that name.*Wool scarf, Rain jacket/);
  }, 120_000);

  it('the volume', async (ctx) => {
    let was: string;
    try {
      was = await act({ tool: 'system_volume', action: 'get' });
    } catch (err) {
      // A runner with no sound device: said, never counted as done. Linux's has one (ci.yml's null sink).
      if (!WIN) throw err;
      console.log(`::warning::No sound device on this runner, the volume was not tried: ${String(err).slice(0, 200)}`);
      rows.push({ said: 'the volume', ms: 0, result: 'not tried: no sound device on this runner' });
      return ctx.skip();
    }
    expect(await say('volume 30')).toBe('Volume 30.');
    expect(await say('turn it up')).toBe('Volume 40.');
    expect(await say('again')).toBe('Volume 50.');
    expect(await say('volume down')).toBe('Volume 40.');
    expect(await say('mute')).toBe('Muted.');
    expect(await act({ tool: 'system_volume', action: 'get' })).toBe('Volume 40 of 100, muted.');
    expect(await say('unmute')).toBe('Volume 40.');
    expect(await say('volume 100%')).toBe('Volume 100.');
    expect(await say('louder')).toBe('Volume 100.');
    await act({ tool: 'system_volume', action: 'set', level: Number(/\d+/.exec(was)![0]) });
  }, 60_000);

  it.runIf(WIN || MAC)('an app and its window', async () => {
    // "… is open" is said only of a window that was seen (instantSaid); without one it is "I opened …".
    expect(await say(`open ${EDITOR}`, undefined, 3000)).toMatch(/^\S.* is open\.$/);
    const front = (await windows()).find((w) => w.app.toLowerCase() === EDITOR.toLowerCase())?.app;
    expect(front).toBeDefined();
    expect(await say('move this window to the left', front, 1000)).toBe('On the left.');
    expect(await say('snap right', front, 1000)).toBe('On the right.');
    expect(await say('maximize this window', front, 1000)).toBe('Maximized.');
    expect(await say('minimize it', front, 1000)).toBe('Minimized.');
    await say('restore the window', front, 1000);
  }, 120_000);

  it.runIf(WIN)('File Explorer is seen to open, by its name and with a folder', async () => {
    expect(await say('open File Explorer', undefined, 3000)).toBe('File Explorer is open.');
    expect((await titles()).filter((t) => /^explorer: ./.test(t))).not.toEqual([]);
  }, 60_000);

  it.runIf(WIN || MAC)('pages: open, back, forward, refresh, a new tab', async () => {
    const go = async (page: string) => {
      const t = performance.now();
      const answer = await act({ tool: 'system_open', url: `${base}/${page}`, ...(MAC ? { in: 'Safari' } : { in: 'Microsoft Edge' }) });
      rows.push({ said: `open the page "${page}"`, ms: Math.round(performance.now() - t), target: 3000, result: answer.slice(0, 160) });
      return answer;
    };
    // The browser's own first run is not what is timed.
    await act({ tool: 'system_open', url: `${base}/first`, in: MAC ? 'Safari' : 'Microsoft Edge' });
    const first = await showing('Everyday first');
    console.log(`After the first page: ${first.join(' | ')}`);
    // Said to show the page only once it does, not the empty tab before it.
    expect(await go('slow')).toContain('Everyday slow');
    // Two pages in one tab: the address is typed where the first one is.
    await act({ tool: 'system_ui_keys', app: BROWSER, keys: MAC ? 'cmd+l' : 'ctrl+l' });
    await act({ tool: 'system_ui_type', app: BROWSER, text: `${base}/two` });
    await act({ tool: 'system_ui_keys', app: BROWSER, keys: 'return' });
    expect((await showing('Everyday two')).join('\n')).toContain('Everyday two');
    await say('go back', BROWSER);
    expect((await showing('Everyday slow')).join('\n')).toContain('Everyday slow');
    await say('go forward', BROWSER);
    expect((await showing('Everyday two')).join('\n')).toContain('Everyday two');
    const before = hits.two;
    await say('refresh the page', BROWSER);
    expect(await until(() => hits.two, (n) => n > before)).toBeGreaterThan(before);
    await say('new tab', BROWSER);
    const gone = await until(async () => (await windows()).filter((w) => w.app === BROWSER).map((w) => w.title), (t) => t.length > 0 && !t.some((x) => /^Everyday/.test(x)));
    expect(gone.some((x) => /^Everyday/.test(x)), gone.join('; ')).toBe(false);
  }, 180_000);

  it.runIf(WIN || MAC)('a search on a named site (reported, never failed: a site may refuse a runner)', async () => {
    for (const said of ['search Taj Mahal on Wikipedia', 'search lo-fi on YouTube', 'search Google for kingfisher']) {
      const t = performance.now();
      let result: string;
      try {
        const end = await quickRun(matchQuick(said)!, act, signal);
        result = 'say' in end ? end.say : `handed to the agent: ${end.agent}`;
      } catch (err) {
        result = `failed: ${String(err instanceof Error ? err.message : err).slice(0, 160)}`;
      }
      rows.push({ said, ms: Math.round(performance.now() - t), target: 5000, result });
      if (!result.startsWith("Here's ")) picture(said);
    }
  }, 180_000);

  it.runIf(WIN)('the helper at rest', async () => {
    const read = () => {
      const o = execFileSync('powershell.exe', ['-NoProfile', '-Command', `$c = Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} and Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID }; $p = Get-Process -Id @($c.ProcessId); ($p | Measure-Object CPU -Sum).Sum; ($p | Measure-Object WorkingSet64 -Sum).Sum`], { encoding: 'utf8' }).trim().split(/\s+/);
      return { cpu: Number(o[0].replace(',', '.')), bytes: Number(o[1]) };
    };
    await sleep(1000);
    const a = read();
    await sleep(15_000);
    const b = read();
    idle = { cpu: ((b.cpu - a.cpu) / 15) * 100, mb: b.bytes / 1024 / 1024 };
    expect(idle.cpu, 'at rest it does nothing').toBeLessThan(2);
  }, 60_000);

  afterAll(() => {
    for (const n of WIN ? ['notepad', 'msedge'] : MAC ? ['TextEdit', 'Safari'] : []) {
      try {
        if (WIN) execFileSync('taskkill.exe', ['/F', '/IM', `${n}.exe`], { stdio: 'ignore' });
        else execFileSync('/usr/bin/pkill', ['-x', n], { stdio: 'ignore' });
      } catch {
        // Not running.
      }
    }
  });
});
