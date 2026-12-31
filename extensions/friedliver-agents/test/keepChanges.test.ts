// Which lines the editor marks as the agent's, and where Keep and Undo go (the Editor board).
import { describe, expect, it } from 'vitest';
import { openChanges } from '../src/shared/keepChanges';

const lines = (n: number, blank: number[] = []) => Array.from({ length: n }, (_, i) => (blank.includes(i) ? '' : `line ${i}`));

describe("the agent's changes in the editor", () => {
  it('marks the new lines, and none when the file is as it was', () => {
    expect(openChanges('a\nb\nc\n', 'a\nx\ny\nc\n')?.added).toEqual([[1, 2]]);
    expect(openChanges('a\nb\n', 'a\nb\n')).toBeUndefined();
  });

  it('marks every line of a new file', () => {
    expect(openChanges(null, 'a\nb\n')?.added).toEqual([[0, 1]]);
  });

  it('still offers Keep and Undo when lines were only taken away', () => {
    expect(openChanges('a\nb\nc\n', 'a\nc\n')).toMatchObject({ added: [] });
  });

  it('puts Keep and Undo under a short file, and at the next empty line of a long one', () => {
    expect(openChanges('a\nb\n', 'a\nx\n')?.at).toBe(2);
    const long = lines(80, [40]);
    const before = long.map((l, i) => (i === 35 ? 'old' : l)).join('\n');
    expect(openChanges(before, long.join('\n'))).toEqual({ added: [[35, 35]], at: 40 });
  });
});
