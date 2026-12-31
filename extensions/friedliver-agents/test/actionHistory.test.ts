// The action history (shared/actionHistory.ts, host/actionHistory.ts) and Undo's rules (shared/appUndo.ts):
// what is kept, what is never shown, pictures only while they exist, and what can be taken back.
import { describe, expect, it } from 'vitest';
import { ActionHistory, HISTORY_KEY } from '../src/host/actionHistory';
import type { SystemRecord } from '../src/host/bridgeRequests';
import { parseAccountsMessage } from '../src/shared/accounts';
import { callSecrets, cannotUndo, filterRows, HISTORY_MAX, scrubbed, stillFrom } from '../src/shared/actionHistory';
import { fileMenuUndo, findUndoItem, restorableValue } from '../src/shared/appUndo';

const store = () => {
  const m = new Map<string, unknown>();
  return { m, get: <T,>(k: string) => m.get(k) as T | undefined, update: async (k: string, v: unknown) => void m.set(k, v) };
};
const rec = (over: Partial<SystemRecord> = {}): SystemRecord => ({
  at: 1000,
  chatId: 'chat-1',
  chat: 'Reply to Priya',
  agent: 'Claude',
  call: { tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press' },
  target: 'app:Mail',
  summary: 'Press button “Bold” in Mail',
  risk: 'none',
  by: 'you',
  ok: true,
  ...over,
});

describe('what the history keeps and shows', () => {
  it('never keeps what was typed or filled, even where an error quotes it', async () => {
    const s = store();
    const h = new ActionHistory(s, () => false);
    h.add(rec({ call: { tool: 'system_ui_type', app: 'Notes', text: 'my diary entry' }, target: 'app:Notes', summary: 'Type 14 characters in Notes', ok: false, error: 'Notes said “my diary entry” could not be typed' }));
    h.add(rec({ call: { tool: 'system_ui_plan', app: 'Mail', steps: [{ do: 'set_value', id: '0.1', value: 'hunter2-ish' }] }, summary: 'Run 1 steps in Mail' }));
    const saved = JSON.stringify(s.m.get(HISTORY_KEY));
    const shown = JSON.stringify(await h.view());
    for (const t of [saved, shown]) {
      expect(t).not.toContain('my diary entry');
      expect(t).not.toContain('hunter2');
      expect(t).toContain('(14 characters)');
    }
  });

  it('shows a window picture from the temp store while it exists, then "picture deleted"; never copies it', async () => {
    let live = true;
    const h = new ActionHistory(store(), () => live, undefined, undefined, async () => Buffer.from('PNG'));
    h.add(rec({ call: { tool: 'system_screenshot_window', window: 7 }, target: 'app:Paint', summary: 'Screenshot Paint', result: 'Screenshot of Paint\nSaved to /tmp/friedliver-window-shots-x/1.png. Read that file to see it now: …' }));
    h.add(rec({ call: { tool: 'system_ui_point', app: 'Paint', action: 'click', x: 1, y: 2 }, target: 'app:Paint', summary: 'Click at (1, 2) in Paint' }));
    let v = await h.view();
    expect(v.rows.map((r) => r.picture)).toEqual([{ url: `data:image/png;base64,${Buffer.from('PNG').toString('base64')}` }, { url: expect.stringMatching(/^data:image\/png/) }]);
    live = false;
    v = await h.view();
    expect(v.rows.map((r) => r.picture)).toEqual(['deleted', 'deleted']);
    // After a restart (a new store from what was saved) the file name is gone too: still "picture deleted".
    const s = store();
    const again = new ActionHistory(s, () => true);
    again.add(rec({ call: { tool: 'system_screenshot_window', window: 7 }, result: 'x\nSaved to /tmp/a.png. Read that file' }));
    const reborn = new ActionHistory(s, () => true);
    expect((await reborn.view()).rows[0].picture).toBe('deleted');
    expect(JSON.stringify(s.m.get(HISTORY_KEY))).not.toContain('/tmp/a.png');
  });

  it('keeps the newest HISTORY_MAX, filters by chat and app, and marks the undoable entry', async () => {
    let seq = 1;
    const h = new ActionHistory(store(), () => false, () => ({ seq }));
    for (let i = 0; i < HISTORY_MAX + 5; i++) h.add(rec({ at: i, call: { tool: 'system_open', app: 'Notes' }, target: 'app:Notes' }));
    expect(h.all()).toHaveLength(HISTORY_MAX);
    const e = h.add(rec({ call: { tool: 'system_ui_act', app: 'Mail', id: '0.2', action: 'set_value', value: 'x' }, chatId: 'chat-2' }));
    expect(e.undo).toBe('value');
    expect((await h.view()).undoable).toBe(e.id);
    expect(filterRows(h.all(), 'chat-2', '')).toHaveLength(1);
    expect(filterRows(h.all(), '', 'Notes')).toHaveLength(HISTORY_MAX - 1);
    seq = 2; // something else is the last action now: the entry is no longer undoable
    expect(h.undoEntry()).toBeUndefined();
    h.markUndone(e.id);
    expect(h.all().at(-1)!.undone).toBe(true);
  });

  it('helpers: stills, secrets, cannot-undo, page messages', () => {
    expect(stillFrom('Screenshot of X\nSaved to C:\\Temp\\a b\\1.png. Read that file to see it')).toBe('C:\\Temp\\a b\\1.png');
    expect(stillFrom('Saved to /x.png')).toBeUndefined();
    expect(callSecrets({ tool: 'system_ui_act', value: 'ab', steps: [{ text: 'abc' }] })).toEqual(['abc', 'ab']);
    expect(scrubbed('typed abc here', ['abc'])).toBe('typed (3 characters) here');
    expect(cannotUndo('money', 'Continue')).toBe(true);
    expect(cannotUndo('send', 'Press Send')).toBe(true);
    expect(cannotUndo('caution', 'Press button “Delete Permanently”')).toBe(true);
    expect(cannotUndo('caution', 'Press button “Empty Trash”')).toBe(true);
    expect(cannotUndo('caution', 'Press button “Close”')).toBe(false);
    expect(cannotUndo('none', 'Press Send')).toBe(false);
    expect(parseAccountsMessage({ type: 'undoAction', id: 'h1' }, [])).toEqual({ type: 'undoAction' });
    expect(parseAccountsMessage({ type: 'clearHistory' }, [])).toEqual({ type: 'clearHistory' });
    expect(parseAccountsMessage({ type: 'open', url: 'x' }, [])).toBeNull();
  });
});

describe('what Undo can take back (appUndo.ts)', () => {
  it('puts back a one-line field read whole, nothing else', () => {
    expect(restorableValue({ role: 'text field', name: 'To', value: 'sam@example.com' })).toBe('sam@example.com');
    expect(restorableValue({ role: 'text field', name: '' })).toBe('');
    // A value equal to the field's name is left out by the helpers: unknown, so not restored.
    expect(restorableValue({ role: 'text field', name: 'Subject' })).toBeUndefined();
    expect(restorableValue({ role: 'text area', name: '', value: 'one line' })).toBeUndefined();
    expect(restorableValue({ role: 'text field', name: '', value: `${'x'.repeat(299)}…` })).toBeUndefined();
    expect(restorableValue(undefined)).toBeUndefined();
  });

  it('presses the app’s Undo only when its title names what the agent did', () => {
    const menu = (name: string, disabled = false) => [
      { id: '1.2', role: 'menu bar item', name: 'Edit' },
      { id: '1.2.0.0', role: 'menu item', name, ...(disabled ? { disabled } : {}) },
      { id: '1.2.0.1', role: 'menu item', name: 'Redo' },
    ];
    expect(findUndoItem(menu('Undo Typing'), 'typing')).toEqual({ id: '1.2.0.0', name: 'Undo Typing' });
    expect(findUndoItem(menu('Undo Rename'), 'rename')).toEqual({ id: '1.2.0.0', name: 'Undo Rename' });
    expect(findUndoItem(menu('Undo Move of “a.txt”'), 'move')).toMatchObject({ id: '1.2.0.0' });
    expect(findUndoItem(menu('Undo Paste'), 'typing')).toMatchObject({ why: expect.stringContaining('does not name') });
    expect(findUndoItem(menu('Undo'), 'rename')).toMatchObject({ why: expect.stringContaining('does not name') });
    expect(findUndoItem(menu('Undo Typing', true), 'typing')).toMatchObject({ why: expect.stringContaining('not available') });
    expect(findUndoItem([], 'typing')).toMatchObject({ why: expect.stringContaining('no Undo') });
    expect(fileMenuUndo('Finder', 'Rename')).toBe('rename');
    expect(fileMenuUndo('Finder', 'Move to Trash')).toBeUndefined();
    expect(fileMenuUndo('explorer', 'Move to…')).toBe('move');
    expect(fileMenuUndo('Notes', 'Rename')).toBeUndefined();
  });
});
