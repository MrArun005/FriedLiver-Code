// Opening an app as a person does (friedliver.system.openLikeAPerson): its Dock icon when it runs, else ⌘Space, its
// name, Return once search lists it by exactly that name; directly in the background, with the setting off, or when
// that way fails (saying why); never after a Stop. The helpers are mocked here (the Mac's); CI's Mac and Windows
// desktops run it for real (appControlTasks.test.ts).
import { mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { barItemFor, firstHit, macBrowserOf, searchHitFor, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import type { WorkMode } from '../src/shared/appControlMode';

const signal = new AbortController().signal;
const UI = '/app/bin/friedliver-ui';
const SCREEN = '/app/bin/friedliver-screen';
const OPEN = '/usr/bin/open';
const BUNDLES: Record<string, { pid: number; name: string }> = { 'com.apple.dock': { pid: 650, name: 'Dock' }, 'com.apple.Spotlight': { pid: 660, name: 'Spotlight' } };

interface Over {
  notesRunning: boolean;
  notesFront?: boolean;
  byHand?: boolean;
  mode?: WorkMode;
  dock?: object[];
  /** What Spotlight lists after the name is typed. */
  hits?: string[];
  /** The same, by how many times it has been read (1 first). */
  hitsAt?: (read: number) => string[];
  failType?: boolean;
  /** Asked for this many times before Spotlight is up (a Mac just started). */
  slowSpotlight?: number;
  stopWhileTyping?: boolean;
  openWaitMs?: number;
}

function control(o: Over) {
  const apps = mkdtempSync(path.join(os.tmpdir(), 'fl-apps-'));
  mkdirSync(path.join(apps, 'Notes.app'));
  const runs: Exec[] = [];
  let slow = o.slowSpotlight ?? 0;
  let reads = 0;
  let enteredOn = '';
  const running = JSON.stringify({
    apps: [{ name: 'Finder', pid: 701 }, ...(o.slowSpotlight ? [] : [{ name: 'Spotlight', pid: 660 }]), { name: 'Dock', pid: 650 }, ...(o.notesRunning ? [{ name: 'Notes', pid: 702 }] : [])],
    windows: o.notesRunning ? [{ id: 91, app: 'Notes', pid: 702, title: 'Notes' }] : [],
  });
  const sys: SystemControl = new SystemControl({
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [apps],
    uiHelper: UI,
    uiSettleMs: 0,
    ...(o.openWaitMs !== undefined ? { openWaitMs: o.openWaitMs } : {}),
    ...(o.byHand !== undefined ? { openLikeAPerson: () => o.byHand! } : {}),
    ...(o.mode ? { whileIWork: () => o.mode! } : {}),
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      const ok = (v: object) => ({ code: 0, stdout: `${JSON.stringify({ trusted: true, ...v })}\n`, stderr: '' });
      if (e.file === SCREEN) return ok({ ok: true });
      if (e.file === UI) {
        switch (e.args[0]) {
          case 'read':
            // The Dock answers with a window number, as the real one does (CI 50576551067).
            if (e.args[1] === '650') return ok({ title: '', window: '5', nodes: o.dock ?? [{ id: '0', role: 'list', name: 'Dock' }, { id: '0.0', role: 'dock item', name: 'Finder' }, { id: '0.1', role: 'dock item', name: 'Notes' }] });
            if (e.args[1] === '660') return ok({ title: 'Spotlight', nodes: [{ id: '0', role: 'search field', name: 'Spotlight Search' }, ...(o.hitsAt?.(++reads) ?? o.hits ?? ['Notes']).map((name, i) => ({ id: `0.${i + 1}`, role: 'row', name }))] });
            return ok({ title: '', nodes: [] });
          case 'describe':
            return ok({ role: 'dock item', name: 'Notes' });
          case 'focused':
            // The person's app has the keyboard, not Notes, unless the test says Notes is in front.
            // Notes keeps a focused field of its own in the background too (as Mac apps do): only `front` says it is in front.
            return ok(e.args[1] === '702' ? { role: 'text area', name: '', front: !!o.notesFront } : { role: 'search field', name: 'Spotlight Search', front: true });
          case 'keys':
            if (e.args[3] === 'return') enteredOn = (o.hitsAt?.(reads) ?? o.hits ?? ['Notes'])[0];
            return ok({ ok: true });
          case 'type':
            if (o.stopWhileTyping) sys.stop('Stopped by the person (Esc twice).');
            return o.failType ? ok({ error: 'nowindow' }) : ok({ ok: true });
          default:
            return ok({ ok: true });
        }
      }
      if (e.file === '/usr/bin/osascript' && /runningApplicationsWithBundleIdentifier/.test(e.args.join(' '))) {
        const want = JSON.parse(e.env?.FL_DATA ?? '{}') as { bundle: string };
        if (want.bundle === 'com.apple.Spotlight' && slow-- > 0) return { code: 0, stdout: 'null', stderr: '' };
        return { code: 0, stdout: BUNDLES[want.bundle] ? JSON.stringify(BUNDLES[want.bundle]) : 'null', stderr: '' };
      }
      if (e.file === OPEN) return { code: 0, stdout: '', stderr: '' };
      return { code: 0, stdout: running, stderr: '' };
    },
  });
  const ui = () => runs.filter((r) => r.file === UI).map((r) => r.args[0]);
  const keys = () => runs.filter((r) => r.file === UI && r.args[0] === 'keys').map((r) => r.args[3]);
  return { sys, runs, ui, keys, enteredOn: () => enteredOn, opened: () => runs.filter((r) => r.file === OPEN) };
}

const open = async (c: ReturnType<typeof control>) => (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal);

describe('opening an app as a person does', () => {
  it('not running: ⌘Space, its name typed into Spotlight, Return once Spotlight lists it; never opened behind the scenes', async () => {
    const c = control({ notesRunning: false, byHand: true });
    expect(await open(c)).toBe('Notes: Opened with Spotlight (⌘Space, its name, Return), as a person would.');
    expect(c.runs.some((r) => r.file === SCREEN && r.args.join(' ') === 'hotkey spotlight')).toBe(true);
    const typed = c.runs.find((r) => r.file === UI && r.args[0] === 'type');
    expect(typed?.args[1], 'typed into Spotlight').toBe('660');
    expect(typed?.input).toBe('Notes');
    // The list was read before Return was pressed.
    const readAt = c.runs.findIndex((r) => r.file === UI && r.args[0] === 'read' && r.args[1] === '660');
    const returnAt = c.runs.findIndex((r) => r.file === UI && r.args[0] === 'keys' && r.args[3] === 'return');
    expect(readAt).toBeGreaterThan(-1);
    expect(returnAt).toBeGreaterThan(readAt);
    expect(c.opened()).toEqual([]);
  });

  it('Spotlight slow to come up: waited for, typed into once; never up: opened directly', async () => {
    const c = control({ notesRunning: false, byHand: true, slowSpotlight: 3 });
    expect(await open(c)).toBe('Notes: Opened with Spotlight (⌘Space, its name, Return), as a person would.');
    expect(c.ui().filter((x) => x === 'type')).toHaveLength(1);
    const never = control({ notesRunning: false, byHand: true, slowSpotlight: 1000 });
    expect(await open(never)).toMatch(/Opened directly: .*“Spotlight” isn't running/);
    expect(never.ui()).not.toContain('type');
  });

  it('Spotlight does not list it by that name: no Return, search is closed with Escape, and it is opened directly', async () => {
    const c = control({ notesRunning: false, byHand: true, hits: ['Notes.txt', 'Notes Helper', 'Search the web for “Notes”'] });
    expect(await open(c)).toBe('Opened Notes. (Opened directly: Spotlight did not list “Notes” first, but “Notes.txt”.)');
    expect(c.keys()).toEqual(['escape']);
    expect(c.opened().map((r) => r.args[0])).toEqual(['-a']);
  });

  it('a result that comes in late below the app does not void the Return, which opens the first: pressed once', async () => {
    let voided = 0;
    for (let late = 2; late <= 8; late++) {
      const c = control({ notesRunning: false, byHand: true, hitsAt: (n) => (n >= late ? ['Notes', 'Console'] : ['Notes']) });
      expect(await open(c), `late at read ${late}`).toBe('Notes: Opened with Spotlight (⌘Space, its name, Return), as a person would.');
      expect(c.keys(), `late at read ${late}`).toEqual(['return']);
      expect(c.opened()).toEqual([]);
      expect(c.enteredOn(), `late at read ${late}`).toBe('Notes');
      voided += c.sys.authority.tally.changed;
    }
    expect(voided).toBe(0);
  });

  it('Return opens what is first, so the app has to be: not one below another result, before or after the Return was voided', async () => {
    for (const top of ['Notes for Monday.docx', 'Console'])
      for (let late = 1; late <= 8; late++) {
        const c = control({ notesRunning: false, byHand: true, hitsAt: (n) => (n >= late ? [top, 'Notes'] : ['Notes']) });
        const said = await open(c);
        // Pressed only while it was still the first; from then on nothing of the list is opened.
        if (said.includes('Opened directly')) expect(c.keys(), `${top} at read ${late}`).toEqual(['escape']);
        else expect(c.enteredOn(), `${top} at read ${late}`).toBe('Notes');
      }
  });

  it('what is typed in the box is no result', () => {
    const box = { role: 'search field', name: 'Spotlight Search', value: 'Notes' };
    expect(firstHit([{ role: 'window', name: 'Spotlight' }, box])).toBeUndefined();
    expect(firstHit([box, { role: 'heading', name: 'Top Hit' }, { role: 'text', name: 'Indexing…' }, { role: 'text', name: 'Applications' }, { role: 'row', name: '' }, { role: 'text', name: 'Notes' }])?.name).toBe('Notes');
  });

  it('what the search says of itself is no result, and a document called so is one', async () => {
    const c = control({ notesRunning: false, byHand: true, hits: ['Indexing…', 'Notes'] });
    expect(await open(c)).toBe('Notes: Opened with Spotlight (⌘Space, its name, Return), as a person would.');
    const d = control({ notesRunning: false, byHand: true, hits: ['Indexing plan.docx', 'Notes'] });
    expect(await open(d)).toContain('but “Indexing plan.docx”');
    expect(d.keys()).toEqual(['escape']);
  });

  it('a list that goes on growing below the app gets its Return', async () => {
    const c = control({ notesRunning: false, byHand: true, hitsAt: (n) => ['Notes', `Result ${n}`] });
    expect(await open(c)).toMatch(/^Notes: Opened with Spotlight/);
    expect(c.keys()).toEqual(['return']);
    expect(c.enteredOn()).toBe('Notes');
  });

  it('a list whose first never stands still gets no Return on another, however often it is tried', async () => {
    let voided = 0;
    for (const every of [2, 3, 4, 5]) {
      const c = control({ notesRunning: false, byHand: true, hitsAt: (n) => (n % every ? ['Notes'] : [`Result ${n}`, 'Notes']) });
      await open(c);
      if (c.keys().includes('return')) expect(c.enteredOn(), `every ${every}`).toBe('Notes');
      voided += c.sys.authority.tally.changed;
    }
    expect(voided, 'another first came between the approval and the Return at least once').toBeGreaterThan(0);
  });

  it('the app gone from the list when it changed: no Return', async () => {
    for (let late = 2; late <= 8; late++) {
      const c = control({ notesRunning: false, byHand: true, hitsAt: (n) => (n >= late ? ['Console'] : ['Notes']) });
      const said = await open(c);
      if (c.sys.authority.tally.changed) {
        expect(said).toBe('Opened Notes. (Opened directly: Spotlight did not list “Notes” first, but “Console”.)');
        expect(c.keys()).toEqual(['escape']);
      }
    }
  });

  it('running, in front or not: Spotlight all the same, as a person opens it', async () => {
    for (const notesFront of [false, true]) {
      const c = control({ notesRunning: true, notesFront, byHand: true });
      expect(await open(c)).toBe('Notes: Opened with Spotlight (⌘Space, its name, Return), as a person would.');
      expect(c.runs.some((r) => r.file === UI && r.args[0] === 'act')).toBe(false);
      expect(c.opened()).toEqual([]);
    }
  });

  it('running and not listed by Spotlight: its icon in the Dock is pressed', async () => {
    for (const notesFront of [false, true]) {
      const c = control({ notesRunning: true, notesFront, byHand: true, hits: ['Notes.txt'] });
      expect(await open(c)).toBe('Notes: Opened from its icon in the Dock, as a person would.');
      const pressed = c.runs.find((r) => r.file === UI && r.args[0] === 'act');
      expect(pressed?.args.slice(0, 4)).toEqual(['act', '650', '0.1', 'press']);
      // The Dock is never pinned as a window to work in: the press is not refused as "window gone".
      expect(pressed?.env?.FL_UI_WINDOW).toBeUndefined();
      expect(c.keys()).toEqual(['escape']);
      expect(c.opened()).toEqual([]);
    }
  });

  it('knows the browser macOS opens links with', () => {
    expect(macBrowserOf(JSON.stringify([{ LSHandlerURLScheme: 'mailto', LSHandlerRoleAll: 'com.apple.mail' }, { LSHandlerURLScheme: 'https', LSHandlerRoleAll: 'com.google.chrome' }]))).toBe('Google Chrome');
    for (const none of ['', '[]', 'no such key', '[{"LSHandlerURLScheme":"https","LSHandlerRoleAll":"org.unknown"}]']) expect(macBrowserOf(none)).toBe('Safari');
  });

  it('running but not in the Dock: Spotlight, as for one that is not running', async () => {
    const c = control({ notesRunning: true, byHand: true, dock: [{ id: '0', role: 'list', name: 'Dock' }, { id: '0.0', role: 'dock item', name: 'Finder' }] });
    expect(await open(c)).toBe('Notes: Opened with Spotlight (⌘Space, its name, Return), as a person would.');
  });

  it('when a step fails, search is closed and it is opened directly, saying why', async () => {
    const c = control({ notesRunning: false, byHand: true, failType: true });
    expect(await open(c)).toMatch(/^Opened Notes\. \(Opened directly: Spotlight did not work here \(.+\)\.\)$/);
    expect(c.keys()).toEqual(['escape']);
    expect(c.opened().map((r) => r.args[0])).toEqual(['-a']);
  });

  it('a Stop or take-over while it goes: nothing more is done, and the app is not opened behind the person\'s back', async () => {
    const c = control({ notesRunning: false, byHand: true, stopWhileTyping: true });
    await expect(open(c)).rejects.toThrow(/Stopped by the person/);
    expect(c.opened()).toEqual([]);
    expect(c.keys()).not.toContain('return');
  });

  it('its window not up after the visible way: opened directly, saying so', async () => {
    const c = control({ notesRunning: false, byHand: true, openWaitMs: 300 });
    expect(await open(c)).toMatch(/is still starting.*\(Opened directly: the visible way did not bring its window up\.\)$/s);
    expect(c.opened()).toHaveLength(1);
  });

  it('opened directly with the setting off or unset, and while agents work in the background', async () => {
    for (const o of [{ byHand: false }, {}, { byHand: true, mode: 'background' as const }]) {
      const c = control({ notesRunning: false, ...o });
      expect(await open(c), JSON.stringify(o)).toBe('Opened Notes.');
      expect(c.opened()).toHaveLength(1);
      expect(c.ui()).toEqual([]);
    }
  });

  it('a Dock icon, taskbar button or search hit by its exact name, never one that only starts the same', () => {
    expect(barItemFor({ role: 'dock item', name: 'Notes' }, 'Notes', true)).toBe(true);
    expect(barItemFor({ role: 'dock item', name: 'notes' }, 'Notes.app', true)).toBe(true);
    expect(barItemFor({ role: 'dock item', name: 'Notes Pro' }, 'Notes', true)).toBe(false);
    expect(barItemFor({ role: 'text', name: 'Notes' }, 'Notes', true)).toBe(false);
    expect(barItemFor({ role: 'button', name: 'Notepad - 1 running window' }, 'Notepad', false)).toBe(true);
    expect(barItemFor({ role: 'button', name: 'Notepad' }, 'Notepad', false)).toBe(true);
    expect(barItemFor({ role: 'button', name: 'Notepad++ - 1 running window' }, 'Notepad', false)).toBe(false);
    expect(barItemFor({ role: 'button', name: 'Notes - 2 running windows' }, 'Notes', true)).toBe(false);
    expect(searchHitFor({ role: 'row', name: 'TextEdit' }, 'TextEdit')).toBe(true);
    expect(searchHitFor({ role: 'list item', name: 'Notepad, App' }, 'Notepad')).toBe(true);
    expect(searchHitFor({ role: 'row', name: 'TextEdit Help' }, 'TextEdit')).toBe(false);
    expect(searchHitFor({ role: 'row', name: 'Notes.txt' }, 'Notes')).toBe(false);
    expect(searchHitFor({ role: 'row', name: 'Notepad++, App' }, 'Notepad')).toBe(false);
  });
});
