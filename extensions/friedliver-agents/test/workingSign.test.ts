// The working sign (a tester's run, 2026-12-17: on a fresh machine the first steps took 9 s with nothing shown):
// "Working…" in the chat from the moment a message is sent, the step in flight named after a second, and the
// overlay's pill while an app-control step runs past a second.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { PointerOverlay, PointerShow } from '../src/host/pointerOverlay';
import { SystemControl, type ExecResult } from '../src/host/system';
import type { ChatView, Item } from '../src/shared/model';
import { SENT_WORKING_MS, WORKING_TOOL_MS, workingLine } from '../src/shared/view';

const chat = (busy: boolean, items: Item[] = []) => ({ busy, items }) as Pick<ChatView, 'busy' | 'items'>;
const tool = (startedAt: number, status = 'in_progress'): Item => ({ kind: 'tool', id: 't1', title: 'Open Notepad', status, locations: [], startedAt });

describe('"Working…" in the chat', () => {
  it('shows the moment a message is sent, before the host says the turn began', () => {
    expect(workingLine(chat(false), 1000, 900)).toBe('Working…');
    expect(workingLine(chat(false), 1000)).toBeUndefined();
    expect(workingLine(chat(false), 900 + SENT_WORKING_MS + 1, 900)).toBeUndefined();
  });

  it('all through the turn, naming a step in flight for more than a second, with how long', () => {
    expect(workingLine(chat(true), 5000)).toBe('Working…');
    expect(workingLine(chat(true, [{ kind: 'user', text: 'open notepad', images: [] }, tool(5000)]), 5000 + WORKING_TOOL_MS)).toBe('Working…');
    expect(workingLine(chat(true, [{ kind: 'user', text: 'open notepad', images: [] }, tool(5000)]), 5000 + 9300)).toBe('Working… · Open Notepad · 9 s');
    // A finished step is not in flight.
    expect(workingLine(chat(true, [tool(5000, 'completed')]), 20_000)).toBe('Working…');
  });

  it('not while a decision waits: its card says so', () => {
    expect(workingLine(chat(true), 5000, undefined, true)).toBeUndefined();
  });
});

describe('the overlay\'s pill while an app-control step runs long', () => {
  function control(ms: number) {
    const shown: PointerShow[] = [];
    let taken = 0;
    const pointer = { working: (s: PointerShow) => (shown.push(s), () => void taken++), warm: () => {}, around: (_s: unknown, act: () => Promise<unknown>) => act() } as unknown as PointerOverlay;
    const sys = new SystemControl({
      platform: 'darwin',
      home: '/Users/me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      uiHelper: '/app/bin/friedliver-ui',
      pointer,
      run: async (e): Promise<ExecResult> => {
        if (e.file !== '/app/bin/friedliver-ui') return { code: 0, stdout: JSON.stringify({ apps: [{ name: 'TextEdit', pid: 70 }], windows: [] }), stderr: '' };
        if (e.args[0] === 'read') await new Promise((r) => setTimeout(r, ms));
        return { code: 0, stdout: `${JSON.stringify({ trusted: true, title: 'Untitled', nodes: [{ id: '0', role: 'window', name: 'Untitled' }] })}\n`, stderr: '' };
      },
    });
    return { sys, shown, taken: () => taken };
  }
  const signal = new AbortController().signal;

  it('says "Working…" in that app after a second, and takes it away when the step ends', async () => {
    const c = control(WORKING_TOOL_MS + 400);
    await (await c.sys.prepare({ tool: 'system_ui_read', app: 'TextEdit' })).run(signal);
    expect(c.shown).toEqual([{ pid: 70, app: 'TextEdit', label: 'Working…', kind: 'window' }]);
    expect(c.taken()).toBe(1);
  });

  it('nothing for a quick step', async () => {
    const c = control(10);
    await (await c.sys.prepare({ tool: 'system_ui_read', app: 'TextEdit' })).run(signal);
    await new Promise((r) => setTimeout(r, WORKING_TOOL_MS + 100));
    expect(c.shown).toEqual([]);
  });
});
