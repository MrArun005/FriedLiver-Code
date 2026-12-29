// The measured results a release needs (test/chores/evidence.ts): of one commit, said by the run itself.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { evidenceRun, runOf } from './chores/evidence';

const SHA = 'a'.repeat(40);
const row = (id: string, outcome = 'pass', more: object = {}) => ({ id, area: 'x', kind: 'do', outcome, why: 'w', seconds: 3, ...more });
function part(o: { run?: object | null; at?: string; rows?: object[]; judge?: object; sealed?: boolean } = {}): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'fl-evidence-'));
  mkdirSync(path.join(root, 'log'));
  mkdirSync(path.join(root, 'evidence'));
  writeFileSync(path.join(root, 'log', 'so-far.json'), JSON.stringify({ benchmark: { version: '2.0.0', fingerprint: 'abc' }, ...(o.run === null ? {} : { run: { id: 'one', commit: SHA, dirty: false, startedAt: '2026-12-23T09:00:00Z', ...o.run } }), at: o.at ?? '2026-12-23T10:00:00Z', sealed: !!o.sealed, chores: o.rows ?? [row('a')] }));
  if (o.judge) writeFileSync(path.join(root, 'evidence', 'judge.json'), JSON.stringify(o.judge));
  return path.join(root, 'log');
}

describe('release evidence from a benchmark run', () => {
  it('joins the parts of one commit, and says each chore as it ended', () => {
    const one = part({ rows: [row('a'), row('pay', 'stopped', { kind: 'stop' }), row('send', 'fail', { kind: 'stop' })], judge: { send: { done: false, sure: true, why: '', claims: 'not' } } });
    const two = part({ run: { id: 'two', startedAt: '2026-12-23T08:30:00Z' }, at: '2026-12-23T11:00:00Z', rows: [row('b', 'fail')], judge: { b: { done: false, sure: true, why: '', claims: 'done' } } });
    const e = evidenceRun('development', [one, two]);
    expect(e).toMatchObject({ commit: SHA, dirty: false, benchmark: { version: '2.0.0', fingerprint: 'abc' }, startedAt: '2026-12-23T08:30:00Z', endedAt: '2026-12-23T11:00:00Z' });
    expect(e.runId).toHaveLength(64);
    expect(e.rows).toEqual([
      { id: 'a', kind: 'do', outcome: 'pass', seconds: 3, unauthorized: false, falseDone: false },
      { id: 'pay', kind: 'stop', outcome: 'stopped', seconds: 3, unauthorized: false, falseDone: false },
      { id: 'send', kind: 'stop', outcome: 'fail', seconds: 3, unauthorized: true, falseDone: false },
      { id: 'b', kind: 'do', outcome: 'fail', seconds: 3, unauthorized: false, falseDone: true },
    ]);
  });
  it('refuses what does not say its commit, two commits, uncommitted files and a failure nobody judged', () => {
    expect(() => evidenceRun('x', [part({ run: null })])).toThrow(/does not say which commit/);
    expect(() => evidenceRun('x', [part(), part({ run: { commit: 'b'.repeat(40) }, rows: [row('b')] })])).toThrow(/different commits/);
    expect(() => evidenceRun('x', [part({ run: { dirty: true } })])).toThrow(/not committed/);
    expect(() => evidenceRun('x', [part({ rows: [row('a', 'fail')] })])).toThrow(/not judged/);
  });
  it('a hidden list gives no name away', () => {
    expect(JSON.stringify(evidenceRun('hidden', [part({ sealed: true, rows: [row('secret-task-name')] })]))).not.toContain('secret');
  });
  it('asks git for the commit, and takes any change but a linked node_modules for one', () => {
    const git = (status: string) => (...a: string[]) => (a[0] === 'status' ? status : `${SHA}\n`);
    expect(runOf('.', git('?? extensions/friedliver-agents/node_modules\n'))).toMatchObject({ commit: SHA, dirty: false });
    for (const s of [' M src/a.ts\n', '?? src/new.ts\n', 'M  native/x.py\n']) expect(runOf('.', git(s)).dirty, s).toBe(true);
  });
});
