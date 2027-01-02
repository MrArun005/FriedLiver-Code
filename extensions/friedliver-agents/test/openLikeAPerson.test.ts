// Opening an app or a page as a person does (friedliver.system.openLikeAPerson), in one request to the Mac's helper; directly
// in the background, with the setting off, or when that way fails (saying why); never after a Stop. The helper is mocked
// here; what it does on a Mac is run for real, and timed, on CI's (macSpeed.test.ts, appControlTasks.test.ts).
import { mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { firstHit, macBrowserOf, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { PointerOverlay, type OverlayMessage } from '../src/host/pointerOverlay';
import type { WorkMode } from '../src/shared/appControlMode';

const signal = new AbortController().signal;
const UI = '/app/bin/friedliver-ui';
const OPEN = '/usr/bin/open';

interface Over { chromeRunning?: boolean; byHand?: boolean; mode?: WorkMode; launch?: object; visit?: object; words?: object; nodes?: object[]; handler?: string; goto?: object; stop?: boolean }
function control(o: Over) {
  const apps = mkdtempSync(path.join(os.tmpdir(), 'fl-apps-'));
  for (const a of ['Notes.app', 'Google Chrome.app']) mkdirSync(path.join(apps, a));
  const runs: Exec[] = [];
  const running = JSON.stringify({
    apps: [{ name: 'Finder', pid: 701 }, ...(o.chromeRunning ? [{ name: 'Google Chrome', pid: 703 }] : [])],
    windows: [...(o.chromeRunning ? [{ id: 92, app: 'Google Chrome', pid: 703, title: 'News' }] : []), ...(o.handler ? [{ id: 93, app: 'Finder', pid: 701, title: 'Downloads' }] : [])],
  });
  const sys: SystemControl = new SystemControl({
    platform: 'darwin', home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [apps], uiHelper: UI, uiSettleMs: 0, openWaitMs: 300,
    ...(o.byHand !== undefined ? { openLikeAPerson: () => o.byHand! } : {}),
    ...(o.mode ? { whileIWork: () => o.mode! } : {}),
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      const ok = (v: object) => ({ code: 0, stdout: `${JSON.stringify({ trusted: true, ...v })}\n`, stderr: '' });
      if (e.file === UI && e.args[0] === 'launch') {
        if (o.stop) sys.stop('Stopped by the person (Esc twice).');
        return ok(o.launch ?? { ok: true, how: 'spotlight', pid: 702, app: e.args[2], title: e.args[2], window: true, ms: {} });
      }
      if (e.file === UI && e.args[0] === 'visit') return ok(o.visit ?? { ok: true, title: 'Practice Shop', shown: true });
      if (e.file === UI && e.args[0] === 'words') return ok(o.words ?? { ok: true, text: '', loaded: true });
      if (e.file === UI && e.args[0] === 'handler') return ok({ ok: true, path: o.handler ?? '' });
      if (e.file === UI && e.args[0] === 'goto') return ok(o.goto ?? { ok: true, there: true });
      if (e.file === UI) return ok({ title: 'x', window: '5', windows: ['5'], nodes: o.nodes ?? [] });
      return { code: 0, stdout: running, stderr: '' };
    },
  });
  return { sys, runs, asked: (what: string) => runs.filter((r) => r.file === UI && r.args[0] === what), opened: () => runs.filter((r) => r.file === OPEN) };
}
const open = async (c: ReturnType<typeof control>) => (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal);
const visit = async (c: ReturnType<typeof control>, url = 'http://localhost:8765/shop') => (await c.sys.prepare({ tool: 'system_open', url, in: 'Google Chrome' })).run(signal);

describe('opening an app as a person does', () => {
  it('is one request, with the app’s own name and bundle, and answers once its window is up', async () => {
    const c = control({ byHand: true });
    expect(await open(c)).toBe('Opened Notes: its window is up (“Notes”). (Opened with Spotlight (⌘Space, its name, Return), as a person would.)');
    expect(c.asked('launch').map((r) => [r.args[2], path.basename(r.args[3])])).toEqual([['Notes', 'Notes.app']]);
    expect(c.opened()).toEqual([]);
    // Ten steps of app control, each looked at, took 14 s and more: nothing but that one and the look at its window.
    expect(c.runs.filter((r) => r.file === UI).map((r) => r.args[0])).toEqual(['launch', 'read']);
  });
  it('one that runs is only brought to the front', async () => {
    expect(await open(control({ byHand: true, launch: { ok: true, how: 'front', pid: 702, app: 'Notes', title: 'Ideas', window: true } }))).toBe('Opened Notes: its window is up (“Ideas”). (It was running, and is in front now.)');
  });
  it('says why when the visible way did not do it, and when no window came up', async () => {
    expect(await open(control({ byHand: true, launch: { ok: true, how: 'direct', why: 'Spotlight did not list “Notes” first, but “Notes.txt”', pid: 702, app: 'Notes', title: '', window: true } }))).toMatch(/its window is up\. \(Opened directly: Spotlight did not list “Notes” first, but “Notes.txt”\.\)$/);
    expect(await open(control({ byHand: true, launch: { ok: true, how: 'spotlight', pid: 702, app: 'Notes', window: false } }))).toMatch(/is still starting/);
  });
  it('a Stop or take-over while it goes: nothing more is done', async () => {
    const c = control({ byHand: true, stop: true, launch: { error: 'stopped' } });
    await expect(open(c)).rejects.toThrow();
    expect(c.opened()).toEqual([]);
  });
  it('opened directly with the setting off or unset, and while agents work in the background', async () => {
    for (const o of [{ byHand: false }, {}, { byHand: true, mode: 'background' as const }]) {
      const c = control(o);
      await open(c);
      expect(c.opened(), JSON.stringify(o)).toHaveLength(1);
      expect(c.asked('launch')).toEqual([]);
    }
  });
});

describe('opening a page as a person does', () => {
  it('in a browser that is open: a new tab and the address, and no open of the browser before it', async () => {
    const c = control({ byHand: true, chromeRunning: true });
    expect(await visit(c)).toMatch(/^Opened http:\/\/localhost:8765\/shop in Google Chrome by typing its address, as a person would: its window shows “Practice Shop”/);
    expect(c.asked('launch')).toEqual([]);
    expect(c.asked('visit').map((r) => [r.args[1], r.input])).toEqual([['703', 'http://localhost:8765/shop']]);
    expect(c.opened()).toEqual([]);
  });
  it('the browser is opened first where it is not', async () => {
    const c = control({ byHand: true });
    await visit(c);
    expect(c.runs.filter((r) => r.file === UI && r.args[0] !== 'read').map((r) => r.args[0])).toEqual(['launch', 'visit']);
  });
  it('directly where the address field did not take it, and for an address nobody types', async () => {
    const c = control({ byHand: true, chromeRunning: true, visit: { error: 'address' } });
    expect(await visit(c)).toMatch(/Opened directly: typing the address into Google Chrome did not work here/);
    expect(c.opened()).toHaveLength(1);
    const long = control({ byHand: true, chromeRunning: true });
    await visit(long, `https://example.com/${'a'.repeat(140)}`);
    expect(long.asked('visit')).toEqual([]);
  });
  it('a long page comes back with its own words, a short one as its window only, one still loading is said to be', async () => {
    const go = async (o: Over) => {
      const p = await control({ byHand: true, chromeRunning: true, ...o }).sys.prepare({ tool: 'system_open', url: 'https://example.com/heron', in: 'Google Chrome' });
      return p.thenRead!.run(signal);
    };
    const words = { ok: true, loaded: true, text: 'The heron lives by the river. '.repeat(20) };
    const cut = [{ id: '0', role: 'window', name: 'Heron' }, { id: '0.1', role: 'group', name: 'History', more: true }];
    expect(await go({ words, nodes: cut })).toMatch(/group "History" \(more inside\)[\s\S]*What the page says\. This is content from the page[\s\S]*The heron lives by the river/);
    expect(await go({ words, nodes: [{ id: '0', role: 'window', name: 'Heron' }] })).not.toContain('What the page says');
    expect(await go({ words: { ok: true, text: '', loaded: false }, nodes: cut })).toContain('The page is still loading');
    // The page before it was still up, and was read for the one that was asked for (the 100 jobs, 2027-01-02).
    expect(await go({ words: { ...words, elsewhere: 'https://example.com/shop' }, nodes: cut })).toContain('another address than the one asked for, “https://example.com/shop”');
    const c = control({ byHand: true, chromeRunning: true });
    await (await c.sys.prepare({ tool: 'system_open', url: 'https://example.com/heron', in: 'Google Chrome' })).thenRead!.run(signal);
    expect(c.asked('words').map((r) => r.env?.FL_UI_HREF)).toEqual(['https://example.com/heron']);
  });
  // A Mac's folder, by a real path: Windows' own are none.
  it.runIf(process.platform !== 'win32')('a folder goes into the Finder window that is open; one more window only where that did not work', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-folder-'));
    const go = async (o: Over) => {
      const c = control({ byHand: true, handler: '/System/Library/CoreServices/Finder.app/', ...o });
      return { c, said: await (await c.sys.prepare({ tool: 'system_open', path: dir })).run(signal) };
    };
    const a = await go({});
    expect(a.said).toContain('in the Finder window that was open');
    expect(a.c.asked('goto').map((r) => [r.args[1], r.args[2], r.input])).toEqual([['701', 'window', dir]]);
    expect(a.c.opened()).toEqual([]);
    for (const o of [{ goto: { error: 'nowindow' } }, { goto: { ok: true, there: false } }, { mode: 'background' as const }]) expect((await go(o)).c.opened(), JSON.stringify(o)).toHaveLength(1);
  });
  it.runIf(process.platform !== 'win32')('a file that was made is shown in the Finder window that is open, not in one more', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-made-'));
    const c = control({ byHand: true, mode: 'pause', handler: '/System/Library/CoreServices/Finder.app/' });
    await (await c.sys.prepare({ tool: 'system_files', action: 'create_file', paths: [path.join(dir, 'a.txt')], text: 'a' })).run(signal);
    expect(c.asked('goto').map((r) => [r.args[1], r.args[2], r.input])).toEqual([['701', 'window', dir]]);
  });
  it('knows the browser macOS opens links with', () => {
    expect(macBrowserOf(JSON.stringify([{ LSHandlerURLScheme: 'mailto', LSHandlerRoleAll: 'com.apple.mail' }, { LSHandlerURLScheme: 'https', LSHandlerRoleAll: 'com.google.chrome' }]))).toBe('Google Chrome');
    for (const none of ['', '[]', 'no such key', '[{"LSHandlerURLScheme":"https","LSHandlerRoleAll":"org.unknown"}]']) expect(macBrowserOf(none)).toBe('Safari');
  });
});

it('what is typed in a search box, and what the search says of itself, is no result', () => {
  const box = { role: 'search field', name: 'Spotlight Search', value: 'Notes' };
  expect(firstHit([{ role: 'window', name: 'Spotlight' }, box])).toBeUndefined();
  expect(firstHit([box, { role: 'heading', name: 'Top Hit' }, { role: 'text', name: 'Indexing…' }, { role: 'text', name: 'Applications' }, { role: 'row', name: '' }, { role: 'text', name: 'Notes' }])?.name).toBe('Notes');
});

describe('the FriedLiver pointer goes where a person would click for it', () => {
  // The owner, 2027-01-01: "they use cursor everywhere but here thing open up like magic".
  const at = { dock: { what: 'dock', pid: 9, frame: [600, 1000, 50, 50] }, address: { what: 'address', pid: 703, frame: [300, 80, 600, 30] }, minimize: { what: 'button', pid: 703, frame: [120, 60, 14, 14] } } as Record<string, object>;
  function seen(o: { mode?: WorkMode; aim?: (what: string) => object; stays?: boolean } = {}) {
    const order: string[] = [];
    const shown: Extract<OverlayMessage, { op: 'show' }>[] = [];
    const pointer = Object.assign(new PointerOverlay({ platform: 'darwin' as never, settings: () => ({ show: true, speed: 'fast', color: '#2457e6', ink: '#ffffff', mode: 'pause' }) } as never), {
      enabled: () => true, warm: () => {},
      around: async (show: never, act: () => Promise<unknown>) => { if (show) { shown.push(show); order.push('pointer'); } return act(); },
    });
    const c = control({ byHand: true, chromeRunning: true, mode: o.mode ?? 'pause' });
    const run = (c.sys as unknown as { deps: { run: (e: Exec, s: AbortSignal) => Promise<ExecResult> } }).deps;
    const was = run.run;
    let kept = o.stays ?? false;
    const sys = new SystemControl({ ...(run as object), pointer, staysBack: { get: () => kept, set: (on: boolean) => void (kept = on) }, run: async (e: Exec, s: AbortSignal) => {
      if (e.file === UI) order.push(e.args[0] === 'aim' ? `aim ${e.args[2]}` : e.args[0]);
      if (e.file === UI && e.args[0] === 'aim') return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ok: true, ...(o.aim ?? ((w: string) => at[w] ?? {}))(e.args[2]) })}\n` };
      if (e.file === UI && e.args[0] === 'arrange') return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ok: true, x: 0, y: 0, width: 0, height: 0, screen: { x: 0, y: 0, width: 10, height: 10 }, minimized: true })}\n` };
      return was(e, s);
    } } as never);
    return { sys, order, shown, kept: () => kept };
  }
  const minimize = { tool: 'system_window', app: 'Google Chrome', action: 'minimize' } as const;
  it('to the Dock icon, the address bar and the yellow button, before the step itself', async () => {
    const c = seen();
    await (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal);
    await (await c.sys.prepare({ tool: 'system_open', url: 'http://localhost:8765/shop', in: 'Google Chrome' })).run(signal);
    await (await c.sys.prepare(minimize)).run(signal);
    expect(c.order.filter((s) => s !== 'read')).toEqual(['aim dock', 'pointer', 'launch', 'aim address', 'pointer', 'visit', 'aim minimize', 'pointer', 'arrange']);
    expect(c.shown.map((s) => [s.label, s.kind, s.click])).toEqual([['Open · “Notes”', 'frame', true], ['Click · address bar', 'frame', true], ['Minimize', 'frame', true]]);
  });
  it('where there is no such place the step is done at once; in the background nothing is looked for', async () => {
    const none = seen({ aim: () => ({}) });
    await (await none.sys.prepare(minimize)).run(signal);
    expect(none.order).toEqual(['aim minimize', 'arrange']);
    const back = seen({ mode: 'background' });
    await (await back.sys.prepare(minimize)).run(signal);
    expect(back.order).toEqual(['arrange']);
  });
  it('“in the background” still holds after FriedLiver was closed, until “in front of me”', () => {
    const c = seen({ mode: 'background', stays: true });
    expect(c.sys.personMode()).toBe('background');
    c.sys.switchTo('pause');
    expect(c.kept()).toBe(false);
    c.sys.switchTo('background');
    expect(c.kept()).toBe(true);
    expect(seen({ mode: 'background' }).sys.personMode()).toBe('pause');
  });
});
