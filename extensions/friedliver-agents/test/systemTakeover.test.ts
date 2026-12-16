// While the person works (friedliver.system.whileIWork) and stopping app control: in the background agents act
// without the screen and hold steps that need it; in "pause" the person's own mouse or keys pause the run and Esc
// twice stops it; the Stop command stops it in either. The helper and the input watcher are mocked here; CI's
// runners check the real ones (appControlTasks.test.ts).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import type { WorkMode } from '../src/shared/appControlMode';

const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({ apps: [{ name: 'Notes', pid: 501, path: '/Applications/Notes.app' }], windows: [] });
const WIN_RUNNING = JSON.stringify([{ id: 601, name: 'notepad', title: 'Untitled - Notepad' }]);
const signal = new AbortController().signal;

/** The PowerShell data of a Windows run (behind the loader for the long UI scripts). */
function psData(e: Exec): Record<string, unknown> {
  const lines = e.input!.split('\n');
  return JSON.parse(Buffer.from(lines.at(-1)!, 'base64').toString('utf8'));
}

/**
 * A SystemControl whose helper answers `reply`, may be held (an action that has not finished), and whose input
 * watcher is a function the test calls with "input" or "esc".
 */
function control(over: { platform?: NodeJS.Platform; mode?: WorkMode; reply?: (e: Exec) => object; hold?: (e: Exec) => boolean } = {}) {
  const runs: Exec[] = [];
  let feed: ((line: string) => void) | undefined;
  let watchers = 0;
  let stopped = 0;
  const halts: string[] = [];
  const win = over.platform === 'win32';
  const sys = new SystemControl({
    platform: over.platform ?? 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    env: { SystemRoot: 'C:\\Windows' },
    uiHelper: HELPER,
    ...(over.mode ? { whileIWork: () => over.mode! } : {}),
    onHalt: (m) => halts.push(m),
    watchInput: (line) => {
      watchers++;
      feed = line;
      return () => void stopped++;
    },
    run: (e, s): Promise<ExecResult> => {
      runs.push(e);
      const listing = win ? Buffer.from(e.args[4], 'base64').toString('utf16le').includes('Get-Process') : e.file !== HELPER;
      if (listing) return Promise.resolve({ code: 0, stdout: win ? WIN_RUNNING : RUNNING, stderr: '' });
      const answer = () => ({ code: 0, stdout: `${JSON.stringify({ trusted: true, ...(over.reply?.(e) ?? { ok: true, role: 'button', name: 'Save' }) })}\n`, stderr: '' });
      if (!over.hold?.(e)) return Promise.resolve(answer());
      // Held until the action is cut off, as a real helper is when FriedLiver stops it.
      return new Promise((_resolve, reject) => {
        if (s.aborted) return reject(new Error('aborted'));
        s.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    },
  });
  return { sys, runs, halts, input: (line: string) => feed?.(line), watchers: () => watchers, stopped: () => stopped };
}

const act = { tool: 'system_ui_act', app: 'Notes', id: '0.1', action: 'press' } as const;
const typing = (e: Exec) => e.args[0] === 'type' || e.args[0] === 'act';

describe('pause: the person\'s mouse or keys pause the run', () => {
  it('an action running when the person moves the mouse is cut off, and says so', async () => {
    const c = control({ mode: 'pause', hold: typing });
    const running = (await c.sys.prepare(act)).run(signal);
    await new Promise((r) => setTimeout(r, 0));
    expect(c.watchers()).toBe(1);
    c.input('input');
    await expect(running).rejects.toThrow(/Paused: the person took over .* cut off part way; nothing more was done\. Ask the person/);
    expect(c.sys.paused()).toMatch(/took over/);
    expect(c.halts).toHaveLength(1);
  });

  it('nothing more is done until the person allows it: the next action is refused, reads still work', async () => {
    const c = control({ mode: 'pause' });
    await (await c.sys.prepare(act)).run(signal);
    c.input('input');
    await expect((await c.sys.prepare(act)).run(signal)).rejects.toThrow(/Paused: .* Nothing was done\. Ask the person before you continue/);
    await expect((await c.sys.prepare({ tool: 'system_ui_read', app: 'Notes' })).run(signal)).resolves.toBeTypeOf('string');
    c.sys.resume();
    await expect((await c.sys.prepare(act)).run(signal)).resolves.toMatch(/^Done:/);
  });

  it('Esc twice within 600 ms stops the run; once, it is taking over', async () => {
    const c = control({ mode: 'pause' });
    await (await c.sys.prepare(act)).run(signal);
    c.input('esc');
    expect(c.sys.paused()).toMatch(/took over/);
    c.input('esc');
    expect(c.sys.paused()).toMatch(/Stopped by the person \(Esc twice\)/);
  });
});

describe('pause: FriedLiver\'s own windows are not the person taking over (the tester\'s run, 2026-12-16)', () => {
  it('input into FriedLiver (an approval card, the chat, its notifications, the Stop pill) never pauses, while acting or not', async () => {
    let holding = false;
    const c = control({ mode: 'pause', hold: (e) => holding && typing(e) });
    await (await c.sys.prepare(act)).run(signal);
    c.input('own');
    c.input('ownesc');
    expect(c.sys.paused()).toBeUndefined();
    holding = true;
    const running = (await c.sys.prepare(act)).run(signal);
    await new Promise((r) => setTimeout(r, 0));
    c.input('own');
    expect(c.sys.paused()).toBeUndefined();
    c.sys.stop('done');
    await expect(running).rejects.toThrow(/done/);
  });

  it('the pointer crossing another app on its way to FriedLiver pauses nothing between steps; during an action it does', async () => {
    let holding = false;
    const c = control({ mode: 'pause', hold: (e) => holding && typing(e) });
    await (await c.sys.prepare(act)).run(signal);
    c.input('move');
    expect(c.sys.paused()).toBeUndefined();
    holding = true;
    const running = (await c.sys.prepare(act)).run(signal);
    await new Promise((r) => setTimeout(r, 0));
    c.input('move');
    await expect(running).rejects.toThrow(/took over/);
  });

  it('a click or a key in another app between steps still pauses the run', async () => {
    const c = control({ mode: 'pause' });
    await (await c.sys.prepare(act)).run(signal);
    c.input('input');
    expect(c.sys.paused()).toMatch(/took over/);
  });

  it('Esc twice stops the run wherever it is pressed, FriedLiver\'s window included', async () => {
    const c = control({ mode: 'pause' });
    await (await c.sys.prepare(act)).run(signal);
    c.input('ownesc');
    c.input('ownesc');
    expect(c.sys.paused()).toMatch(/Esc twice/);
  });

  it('knows FriedLiver\'s own processes: this one, its parent (the editor\'s windows) and those the host names', () => {
    const sys = new SystemControl({ platform: 'win32', home: '/x', shotsBase: os.tmpdir(), run: async () => ({ code: 0, stdout: '', stderr: '' }), ownPids: () => [4242, -1, 0] });
    expect(sys.ownPids()).toEqual(expect.arrayContaining([process.pid, process.ppid, 4242]));
    expect(sys.ownPids()).not.toContain(-1);
    expect(sys.ownPids()).not.toContain(0);
  });
});

describe('background (the default): the person keeps working', () => {
  it('their mouse, keys and Esc stop nothing, and no watcher runs just for acting', async () => {
    const c = control({ mode: 'background' });
    await (await c.sys.prepare(act)).run(signal);
    expect(c.watchers()).toBe(0);
    c.input('input');
    c.input('esc');
    c.input('esc');
    expect(c.sys.paused()).toBeUndefined();
  });

  it('acts without bringing the app forward, and puts the person\'s app, focus and pointer back (Mac)', async () => {
    const c = control({ mode: 'background' });
    await (await c.sys.prepare(act)).run(signal);
    const done = c.runs.find((e) => e.args[0] === 'act')!;
    expect(done.env).toEqual({ FL_UI_RESTORE: '1', FL_UI_BACKGROUND: '1' });
    await (await c.sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+s' })).run(signal);
    expect(c.runs.find((e) => e.args[0] === 'keys')!.env).toEqual({ FL_UI_RESTORE: '1' });
    // Reading and describing change nothing, so carry nothing.
    expect(c.runs.filter((e) => e.args[0] === 'describe').every((e) => !e.env)).toBe(true);
  });

  it('the same on Windows, as data to the script', async () => {
    const c = control({ platform: 'win32', mode: 'background' });
    await (await c.sys.prepare({ ...act, app: 'notepad' })).run(signal);
    const acted = c.runs.map(psData).find((d) => d.action === 'press')!;
    expect(acted).toMatchObject({ pid: 601, id: '0.1', action: 'press', background: true, restore: true });
  });

  it('in pause, and without the setting, the helper acts in the foreground as before', async () => {
    for (const mode of ['pause', undefined] as const) {
      const c = control({ ...(mode ? { mode } : {}) });
      await (await c.sys.prepare(act)).run(signal);
      expect(c.runs.find((e) => e.args[0] === 'act')!.env, String(mode)).toBeUndefined();
    }
  });

  it('"when I\'m idle" waits for 5 seconds without the person\'s input, and longer while they keep working', async () => {
    const c = control({ mode: 'background' });
    let done = false;
    const t0 = Date.now();
    const waiting = c.sys.idle(signal, 400).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 250));
    c.input('input');
    await new Promise((r) => setTimeout(r, 300));
    expect(done).toBe(false);
    await waiting;
    expect(Date.now() - t0).toBeGreaterThanOrEqual(650);
  });
});

describe('Stop, in every mode', () => {
  for (const mode of ['background', 'pause'] as const) {
    it(`${mode}: stop() cuts off what is running and holds the next action for the person`, async () => {
      const c = control({ mode, hold: typing });
      const running = (await c.sys.prepare(act)).run(signal);
      await new Promise((r) => setTimeout(r, 0));
      c.sys.stop('Stopped by the person (the Stop button).');
      await expect(running).rejects.toThrow(/Stopped by the person \(the Stop button\)\. It was cut off part way/);
      await expect((await c.sys.prepare(act)).run(signal)).rejects.toThrow(/Stopped by the person/);
      expect(c.halts).toEqual(['Stopped by the person (the Stop button).']);
    });
  }
});
