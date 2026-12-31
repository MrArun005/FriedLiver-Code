import { describe, expect, it } from 'vitest';
import { learn, learnedBrief, learnedOf, LEARNED_LIMITS } from '../src/shared/learned';

describe('what Maya learned', () => {
  it('one line each, the new way in place of the old, the oldest go first', () => {
    let notes = learn([], 'Freeze the top row in Excel', 'View\n> Freeze', 1);
    notes = learn(notes, 'freeze the top row in excel.', 'View > Freeze Panes > Freeze Top Row', 2);
    expect(notes).toEqual([{ task: 'freeze the top row in excel.', steps: 'View > Freeze Panes > Freeze Top Row', at: 2 }]);
    for (let i = 0; i < 80; i++) notes = learn(notes, `task ${i}`, 'x', i);
    expect(notes).toHaveLength(LEARNED_LIMITS.kept);
    expect(learnedBrief(notes)!.split('\n')).toHaveLength(LEARNED_LIMITS.told + 1);
    expect(learnedBrief([])).toBeUndefined();
    expect(learnedOf([{ task: 'a' }, 3, notes[0]])).toEqual([notes[0]]);
  });
});
