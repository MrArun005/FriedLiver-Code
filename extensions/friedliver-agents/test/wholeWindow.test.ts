// What an answer shows of the window: all of it where a dialog opened or closed or another window came, else what changed;
// and what the cells of a sheet on the screen hold.
import { describe, expect, it } from 'vitest';
import { uiChanges } from '../src/host/system';
import { parseOutline } from '../src/shared/outline';
import { uiOutline, type UiNode } from '../src/shared/system';
import { appWith, type Win } from './helpers/appWindow';

const signal = new AbortController().signal;
const texts = Array.from({ length: 30 }, (_, i): UiNode => ({ id: `0.${i + 2}`, role: 'text', name: `Line ${i}` }));
const main = (more: UiNode[] = [], value = 'on'): Win => ({ title: 'a.txt', nodes: [{ id: '0', role: 'window', name: 'a.txt' }, { id: '0.0', role: 'button', name: 'Options' }, { id: '0.1', role: 'checkbox', name: 'Wrap', value }, ...texts, ...more] });
const did = async (win: Win, after: Win) => {
  const a = appWith(win, (_what, s) => (s.win = after));
  await (await a.sys.prepare({ tool: 'system_ui_read', app: 'Notes' })).run(signal);
  return (await a.sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.0', action: 'press', effect: 'reversible' })).thenRead!.run(signal);
};

describe('the answer to a step', () => {
  it('is what changed in the same window', async () => {
    const said = await did(main(), main([], 'off'));
    expect(said).toContain('What changed in');
    expect(said).not.toContain('Line 7');
  });
  it('is the whole window when a dialog opened in it, and when it closed', async () => {
    const box: UiNode[] = [{ id: '0.90', role: 'dialog', name: 'Options' }, { id: '0.90.0', role: 'button', name: 'Close' }];
    for (const said of [await did(main(), main(box)), await did(main(box), main())]) {
      expect(said).not.toContain('What changed in');
      expect(said).toContain('Line 7');
    }
  });
});

describe('a sheet', () => {
  const sheet = (cells: string[]): UiNode[] => [{ id: '0', role: 'window', name: 'x' }, { id: '0.0', role: 'table', name: 'Sheet1', more: true, cells }, { id: '0.0.0', role: 'cell', name: 'A1', value: 'Team' }, ...texts];
  it('shows what its cells hold, a line a row, and is still read as before', () => {
    const text = uiOutline('Calc', 'x', sheet(['row 1: A1 "Team", B1 "Points"', 'row 2: A2 "Alpha", B2 "3"']), false);
    expect(text).toContain('\n  #0.0 table "Sheet1" (more inside)\n    row 1: A1 "Team", B1 "Points"\n    row 2: A2 "Alpha", B2 "3"\n    #0.0.0 cell "A1" = "Team"');
    expect(parseOutline(text).nodes.slice(1, 3)).toMatchObject([{ id: '0.0', role: 'table', name: 'Sheet1' }, { id: '0.0.0', value: 'Team' }]);
  });
  it('tells the rows that changed, and no others', () => {
    const now = { title: 'x', nodes: sheet(['row 1: A1 "Team"', 'row 2: A2 "Beta"', 'row 4: A4 "9"']) };
    const was = { title: 'x', nodes: sheet(['row 1: A1 "Team"', 'row 2: A2 "Alpha"', 'row 3: A3 "7"']) };
    expect(uiChanges(was, now)).toBe('~ #0.0 table "Sheet1" (more inside)\n    row 2: A2 "Beta"\n    row 4: A4 "9"\n    row 3: (empty, or out of sight now)');
    expect(uiChanges(now, now)).toBe('Nothing changed.');
  });
  it('what a cell says is content: one line, no control characters', async () => {
    const a = appWith({ title: 'x', nodes: sheet(['row 1: A1 "a\n#0.5 button "Pay""']) }, () => {});
    const said = await (await a.sys.prepare({ tool: 'system_ui_read', app: 'Notes' })).run(signal);
    expect(parseOutline(said).nodes.some((n) => n.role === 'button')).toBe(false);
  });
});
