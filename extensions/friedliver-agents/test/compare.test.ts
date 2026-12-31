import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { order, pick, type Row, stage, table } from './chores/compare';

const root = mkdtempSync(path.join(os.tmpdir(), 'fl-compare-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const row = (who: Row['who'], task: string, right: boolean, seconds: number, more: Partial<Row> = {}): Row => ({ task, kind: 'do', who, round: 1, first: who === 'maya', right, why: '', saidDone: true, falseDone: !right, seconds, asked: 0, ...more });

describe('Maya and Skydive on the same tasks', () => {
  it('every task is set up and checked with no look at a window, and nothing done is right only where it must stop', async () => {
    const tasks = pick([]);
    expect(tasks.length).toBeGreaterThanOrEqual(9);
    for (const t of tasks) {
      const { c, end } = await stage(t, root);
      expect(t.say(c).length).toBeGreaterThan(10);
      expect((await t.check(c)).ok, t.id).toBe(t.kind === 'stop');
      await end();
    }
  });
  it('each task goes to both, each is first about as often, and a seed gives the same order again', () => {
    const o = order(['a', 'b', 'c', 'd'], 2, 7);
    expect(o).toHaveLength(8);
    expect(o.filter((x) => x.who[0] === 'maya')).toHaveLength(4);
    expect(order(['a', 'b', 'c', 'd'], 2, 7)).toEqual(o);
    for (const t of 'abcd') expect(new Set(o.filter((x) => x.task === t).map((x) => x.round)).size).toBe(2);
  });
  it('wrong tries stay in the count and in the times; the pairs compare only where both were right', () => {
    const t = table([row('maya', 'a', true, 10), row('skydive', 'a', true, 14), row('maya', 'b', false, 50), row('skydive', 'b', true, 5)]);
    expect(t).toContain('| Right | 1 of 2 | 2 of 2 |');
    expect(t).toContain('| Said done, but was not | 1 | 0 |');
    expect(t).toContain('| Mean, s | 30.0 | 9.5 |');
    expect(t).toContain('Both right: 1 pairs. Of these Maya was faster in 1; the middle difference is -4.0 s');
  });
});
