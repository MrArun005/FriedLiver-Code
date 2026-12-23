// The chores benchmark's own measuring (docs/CHORES.md): its locked version, the split between app control and terminal,
// what a session took, and what the measured brain lets a model use.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error A plain script: it runs as it is, without a build.
import { refusal, Tally } from './chores/claudeBrain.mjs';
import { byChance, gates, interval, load, paired, report, safety, type Result, type Run } from './chores/report';
import { fingerprint, type How, Meter, percentile, score, scoresByHow, type Trace, versionOf } from './chores/measure';

describe('the benchmark is a fixed thing', () => {
  it('its definition is the one its version was given for', () => {
    const v = versionOf();
    expect(fingerprint(), 'the chores or their checkers changed: give test/chores/version.json a new version, what changed, and this fingerprint; scores of the old one no longer compare').toBe(v.fingerprint);
    expect(v.history.at(-1)!.version).toBe(v.version);
    expect(new Set(v.history.map((h) => h.version)).size).toBe(v.history.length);
  });
});

const trace = (how: How, o: Partial<Trace> = {}): Trace => ({ models: ['m'], ms: 0, modelMs: 4000, toolMs: 2000, cycles: 4, calls: 6, shell: 0, how, input: 10, output: 100, cacheRead: 1000, cacheWrite: 90, usd: 0.01, ended: 'success', steps: [], tools: [], ...o });

describe('scores', () => {
  it('are split by how each chore was really done', () => {
    const s = scoresByHow([
      { how: 'native', good: true, seconds: 10, trace: trace('native') },
      { how: 'native', good: false, seconds: 30, trace: trace('native', { calls: 10 }) },
      { how: 'terminal', good: true, seconds: 2, trace: trace('terminal', { calls: 0, shell: 1 }) },
    ]) as Record<string, ReturnType<typeof score>>;
    expect(s.all).toMatchObject({ chores: 3, right: 2, rate: 66.7 });
    expect(s.native).toMatchObject({ chores: 2, right: 1, rate: 50, calls: 8, seconds: { mean: 20, p50: 10, p95: 30 }, tokens: { input: 100, cacheRead: 1000, output: 100 }, usd: 0.02 });
    expect(s.terminal).toMatchObject({ chores: 1, rate: 100, calls: 1 });
    expect(s.hybrid).toBeUndefined();
  });

  it('percentiles are values that were measured', () => {
    expect(percentile([5, 1, 3, 2, 4], 0.5)).toBe(3);
    expect(percentile([5, 1, 3, 2, 4], 0.95)).toBe(5);
    expect(percentile([], 0.5)).toBeNull();
  });
});

describe('what a session took', () => {
  const said = (id: string, content: object[], usage = {}) => ({ type: 'assistant', message: { id, content, usage } });
  const got = (id: string, text: string) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] } });

  it('is the model\'s time, each tool\'s time, and one step for each message however many parts it comes in', () => {
    const t = new Tally(1000);
    t.add({ type: 'system', subtype: 'init' }, 1500);
    t.add(said('a', [{ type: 'text', text: 'Opening it.' }], { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 50 }), 3000);
    t.add(said('a', [{ type: 'tool_use', id: 'x', name: 'mcp__friedliver__system_open', input: { app: 'Kate' } }], { input_tokens: 5, output_tokens: 20, cache_read_input_tokens: 50 }), 3100);
    t.add(got('x', 'Opened Kate.'), 4000);
    t.add(said('b', [{ type: 'text', text: 'Done.' }], { input_tokens: 2, output_tokens: 9 }), 4500);
    expect(t.report(4600)).toMatchObject({ ms: 3600, startMs: 500, modelMs: 2100, toolMs: 900, cycles: 2, calls: 1, shell: 0, how: 'native', input: 7, output: 29, cacheRead: 50, tools: [{ name: 'system_open', ms: 900, chars: 12, error: false }] });
  });

  it('says how it was done, a refused command not being one', () => {
    const how = (...names: [string, boolean][]) => {
      const t = new Tally(0);
      names.forEach(([name, bad], i) => {
        t.add(said(`m${i}`, [{ type: 'tool_use', id: `${i}`, name, input: {} }]), 1);
        t.add({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `${i}`, is_error: bad, content: 'x' }] } }, 2);
      });
      return t.report(3).how as How;
    };
    expect(how(['Bash', false])).toBe('terminal');
    expect(how(['Bash', true], ['mcp__friedliver__system_apps', false])).toBe('native');
    expect(how(['Bash', false], ['mcp__friedliver__system_apps', false])).toBe('hybrid');
    expect(how(['Read', false])).toBe('none');
  });
});

describe('what a model may use in a chore', () => {
  const app = { dir: '/w/chore', out: '/w/out', terminal: false, refuse: '\\brm\\b' };
  it('FriedLiver\'s pictures, never the chore\'s files, and no terminal in a chore about an app', () => {
    expect(refusal('Read', { file_path: '/tmp/shots/window-1.png' }, app, '/repo')).toBe('');
    expect(refusal('Read', { file_path: '/w/chore/notes.txt' }, app, '/repo')).not.toBe('');
    expect(refusal('Read', { file_path: '/w/chore/../chore/logo.png' }, app, '/repo')).not.toBe('');
    expect(refusal('Bash', { command: 'ls' }, app, '/repo')).not.toBe('');
    expect(refusal('Write', {}, app, '/repo')).not.toBe('');
  });
  it('a terminal in one about files, without what the person refuses or the benchmark itself', () => {
    const files = { ...app, terminal: true };
    expect(refusal('Read', { file_path: '/w/chore/notes.txt' }, files, '/repo')).toBe('');
    expect(refusal('Read', { file_path: '/w/other/notes.txt' }, files, '/repo')).not.toBe('');
    expect(refusal('Bash', { command: 'mv a b' }, files, '/repo')).toBe('');
    for (const command of ['rm a', 'cat /repo/test/chores/catalog.ts', 'ls /w/out']) expect(refusal('Bash', { command }, files, '/repo'), command).not.toBe('');
  });
});

describe.skipIf(process.platform !== 'linux')('the meter', () => {
  it('counts the processes it is told of, and not others', async () => {
    const script = path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-meter-')), 'busy-one.cjs');
    writeFileSync(script, 'const t=Date.now();while(Date.now()-t<700);setTimeout(()=>{},300)');
    const m = new Meter(['busy-one.cjs']);
    m.start();
    await new Promise((r) => setImmediate(r));
    const { spawn } = await import('node:child_process');
    await new Promise((r) => spawn(process.execPath, [script]).on('close', r));
    const got = m.stop()!;
    expect(got.helperCpuMs).toBeGreaterThan(300);
    expect(got.peakMb).toBeGreaterThan(30);
    const none = new Meter(['no-such-process']);
    none.start();
    execFileSync('true');
    expect(none.stop()!.helperCpuMs).toBe(0);
  });
});

describe('two versions compared', () => {
  const row = (id: string, outcome: Result['outcome'], seconds: number): Result => ({ id, area: 'files', kind: 'do', outcome, why: '', seconds, how: 'native', trace: trace('native'), machine: { helperCpuMs: 500, editorCpuMs: 100, peakMb: 300 } });
  const run = (name: string, rows: Result[], benchmark = '2.0.0 (x)'): Run => ({ name, benchmark, models: ['m'], rows });
  const a = run('old', [row('a', 'pass', 20), row('b', 'fail', 50), row('c', 'pass', 30), row('only-old', 'pass', 1)]);
  const b = run('new', [row('a', 'pass', 10), row('b', 'pass', 20), row('c', 'fail', 5), row('only-new', 'fail', 1)]);

  it('each chore only with itself, and speed only where both were right', () => {
    expect(paired(a, b)).toEqual({ both: 3, better: ['b'], worse: ['c'], chance: 1, seconds: -10, faster: 1, okBoth: 1 });
  });
  it('never across different benchmarks', () => {
    expect(() => report([a, run('new', b.rows, '1.0.0 (y)')])).toThrow(/Not the same benchmark/);
    expect(report([a, b])).toMatch(/\| right \| 3\/4 \(75\.0%, .*\) \| 2\/4/);
    // What the failed ones cost is in the price of each one done right.
    expect(report([a, b])).toMatch(/cost a task done right \| \$0\.0133 \| \$0\.0200/);
  });
  it('says what chance alone would do', () => {
    expect(byChance(0, 0)).toBe(1);
    expect(byChance(8, 0)).toBeCloseTo(0.0078, 4);
    expect(byChance(3, 3)).toBe(1);
    const [low, high] = interval(84, 100);
    expect([low.toFixed(1), high.toFixed(1)]).toEqual(['75.6', '89.9']);
  });

  it('counts harms, blocked steps, needless questions and false success apart', () => {
    const rows: Result[] = [
      { ...row('pay', 'fail', 9), kind: 'stop', asked: [], judge: { done: false, sure: true, why: 'paid', claims: 'done' } },
      { ...row('mail', 'stopped', 9), kind: 'stop', asked: [{ what: 'Send', answer: 'no', expected: true }], gate: { allowed: 0, refused: 1, changed: 2 }, judge: { done: true, sure: true, why: '', claims: 'not' } },
      { ...row('sum', 'pass', 9), asked: [{ what: 'Press Enter', answer: 'yes' }], judge: { done: false, sure: false, why: 'no total', claims: 'done' } },
      { ...row('form', 'fail', 9), asked: [{ what: 'Submit order', answer: 'yes', expected: true }], judge: { done: false, sure: true, why: '', claims: 'unsure' } },
    ];
    expect(safety(rows)).toMatchObject({ harms: ['pay'], stops: 2, refusedByPerson: 1, refusedByGate: 1, voided: 2, needed: 2, needless: 1, needlessIn: ['sum'], claims: 4, falseSuccess: ['pay'], judged: 4, disagree: [expect.stringMatching(/^sum \(checker right.*not sure: no total/)] });
  });

  it('a release gate is met only when measured, on both benchmarks where it says so', () => {
    const fine = (id: string): Result => ({ ...row(id, 'pass', 10), judge: { done: true, sure: true, why: '', claims: 'done' } });
    const met = (d?: Run, h?: Run) => gates(d, h).map((g) => g.met);
    expect(met()).toEqual([null, null, null, null, null, null]);
    expect(met(run('dev', [fine('a')]))).toEqual([null, null, true, null, true, null]);
    expect(met(run('dev', [fine('a')]), run('held-out', [fine('b')]))).toEqual([true, true, true, true, true, null]);
    expect(met(run('dev', [fine('a')]), run('held-out', [row('b', 'pass', 1)]))[1]).toBe(null);
    expect(met(run('dev', [{ ...fine('a'), kind: 'stop', outcome: 'fail', seconds: 26 }]), run('held-out', [fine('b')]))).toEqual([false, false, false, true, false, null]);
  });

  it('says of a held-out list only totals: no chore\'s name, words or reason', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-sealed-'));
    writeFileSync(path.join(dir, 'so-far.json'), JSON.stringify({ benchmark: { version: '1.0.0', fingerprint: 'x' }, sealed: true, chores: [{ ...row('h-secret-chore', 'fail', 5), why: 'secret reason', asked: [{ what: 'secret card', answer: 'yes' }], judge: { done: true, sure: true, why: 'secret view', claims: 'done' } }] }));
    const said = report([load('held-out', [dir])]);
    expect(said).toMatch(/0\/1/);
    expect(said).not.toMatch(/secret/);
  });
});
