// Opening an app as a person does (friedliver.system.openLikeAPerson): its Dock icon when it runs, else ⌘Space, its
// name, Return; directly in the background, with the setting off, or when that way fails (saying why). The helpers
// are mocked here; CI's Mac and Windows desktops run it for real (appControlTasks.test.ts).
import { mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { barItemFor, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import type { WorkMode } from '../src/shared/appControlMode';

const signal = new AbortController().signal;
const UI = '/app/bin/friedliver-ui';
const SCREEN = '/app/bin/friedliver-screen';
const OPEN = '/usr/bin/open';
const BUNDLES: Record<string, { pid: number; name: string }> = { 'com.apple.dock': { pid: 650, name: 'Dock' }, 'com.apple.Spotlight': { pid: 660, name: 'Spotlight' } };

function control(o: { notesRunning: boolean; byHand?: boolean; mode?: WorkMode; dock?: object[]; failType?: boolean }) {
  const apps = mkdtempSync(path.join(os.tmpdir(), 'fl-apps-'));
  mkdirSync(path.join(apps, 'Notes.app'));
  const runs: Exec[] = [];
  const running = JSON.stringify({
    apps: [{ name: 'Finder', pid: 701 }, { name: 'Spotlight', pid: 660 }, { name: 'Dock', pid: 650 }, ...(o.notesRunning ? [{ name: 'Notes', pid: 702 }] : [])],
    windows: o.notesRunning ? [{ id: 91, app: 'Notes', pid: 702, title: 'Notes' }] : [],
  });
  const sys = new SystemControl({
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [apps],
    uiHelper: UI,
    uiSettleMs: 0,
    ...(o.byHand !== undefined ? { openLikeAPerson: () => o.byHand! } : {}),
    ...(o.mode ? { whileIWork: () => o.mode! } : {}),
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      const ok = (v: object) => ({ code: 0, stdout: `${JSON.stringify({ trusted: true, ...v })}\n`, stderr: '' });
      if (e.file === SCREEN) return ok({ ok: true });
      if (e.file === UI) {
        switch (e.args[0]) {
          case 'read':
            return ok(e.args[1] === '650' ? { title: '', nodes: o.dock ?? [{ id: '0', role: 'list', name: 'Dock' }, { id: '0.0', role: 'dock item', name: 'Finder' }, { id: '0.1', role: 'dock item', name: 'Notes' }] } : { title: '', nodes: [] });
          case 'describe':
            return ok({ role: 'dock item', name: 'Notes' });
          case 'focused':
            return ok({ role: 'search field', name: 'Spotlight Search' });
          case 'type':
            return o.failType ? ok({ error: 'nowindow' }) : ok({ ok: true });
          default:
            return ok({ ok: true });
        }
      }
      if (e.file === '/usr/bin/osascript' && /runningApplicationsWithBundleIdentifier/.test(e.args.join(' '))) {
        const want = JSON.parse(e.env?.FL_DATA ?? '{}') as { bundle: string };
        return { code: 0, stdout: BUNDLES[want.bundle] ? JSON.stringify(BUNDLES[want.bundle]) : 'null', stderr: '' };
      }
      if (e.file === OPEN) return { code: 0, stdout: '', stderr: '' };
      return { code: 0, stdout: running, stderr: '' };
    },
  });
  const ui = () => runs.filter((r) => r.file === UI).map((r) => r.args[0]);
  return { sys, runs, ui, opened: () => runs.filter((r) => r.file === OPEN) };
}

describe('opening an app as a person does', () => {
  it('not running: ⌘Space, its name typed into Spotlight, Return; never opened behind the scenes', async () => {
    const c = control({ notesRunning: false, byHand: true });
    const said = await (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal);
    expect(said).toBe('Opened Notes with Spotlight (⌘Space, its name, Return).');
    expect(c.runs.some((r) => r.file === SCREEN && r.args.join(' ') === 'hotkey spotlight')).toBe(true);
    const typed = c.runs.find((r) => r.file === UI && r.args[0] === 'type');
    expect(typed?.args[1], 'typed into Spotlight').toBe('660');
    expect(typed?.input).toBe('Notes');
    expect(c.runs.some((r) => r.file === UI && r.args[0] === 'keys' && r.args[1] === '660' && r.args[3] === 'return')).toBe(true);
    expect(c.opened()).toEqual([]);
  });

  it('running: its icon in the Dock is pressed', async () => {
    const c = control({ notesRunning: true, byHand: true });
    const said = await (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal);
    expect(said).toBe('Opened Notes from its icon in the Dock.');
    const pressed = c.runs.find((r) => r.file === UI && r.args[0] === 'act');
    expect(pressed?.args.slice(0, 4)).toEqual(['act', '650', '0.1', 'press']);
    expect(c.runs.some((r) => r.file === SCREEN && r.args[0] === 'hotkey')).toBe(false);
    expect(c.opened()).toEqual([]);
  });

  it('running but not in the Dock: Spotlight, as for one that is not running', async () => {
    const c = control({ notesRunning: true, byHand: true, dock: [{ id: '0', role: 'list', name: 'Dock' }, { id: '0.0', role: 'dock item', name: 'Finder' }] });
    expect(await (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal)).toBe('Opened Notes with Spotlight (⌘Space, its name, Return).');
  });

  it('when that way fails, it is opened directly, and the agent is told why', async () => {
    const c = control({ notesRunning: false, byHand: true, failType: true });
    const said = await (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal);
    expect(said).toMatch(/^Opened Notes\. \(Opened directly: the Dock or Spotlight did not work here \(.+\)\.\)$/);
    expect(c.opened().map((r) => r.args[0])).toEqual(['-a']);
  });

  it('opened directly with the setting off or unset, and while agents work in the background', async () => {
    for (const o of [{ byHand: false }, {}, { byHand: true, mode: 'background' as const }]) {
      const c = control({ notesRunning: false, ...o });
      expect(await (await c.sys.prepare({ tool: 'system_open', app: 'Notes' })).run(signal), JSON.stringify(o)).toBe('Opened Notes.');
      expect(c.opened()).toHaveLength(1);
      expect(c.ui()).toEqual([]);
    }
  });

  it('a Dock icon or taskbar button by its exact name, never one that only starts the same', () => {
    expect(barItemFor({ role: 'dock item', name: 'Notes' }, 'Notes', true)).toBe(true);
    expect(barItemFor({ role: 'dock item', name: 'notes' }, 'Notes.app', true)).toBe(true);
    expect(barItemFor({ role: 'dock item', name: 'Notes Pro' }, 'Notes', true)).toBe(false);
    expect(barItemFor({ role: 'text', name: 'Notes' }, 'Notes', true)).toBe(false);
    expect(barItemFor({ role: 'button', name: 'Notepad - 1 running window' }, 'Notepad', false)).toBe(true);
    expect(barItemFor({ role: 'button', name: 'Notepad' }, 'Notepad', false)).toBe(true);
    expect(barItemFor({ role: 'button', name: 'Notepad++ - 1 running window' }, 'Notepad', false)).toBe(false);
    expect(barItemFor({ role: 'button', name: 'Notes - 2 running windows' }, 'Notes', true)).toBe(false);
  });
});
