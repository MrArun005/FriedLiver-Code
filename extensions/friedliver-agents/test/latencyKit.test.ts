// The voice-to-action benchmark's pure part (latencyKit.ts): percentiles, rows, tables, and that what it says is
// what it means to time (an instant command, or a request for the agent).
import { describe, expect, it } from 'vitest';
import { instantCall, matchInstant, matchModeChange } from '../src/shared/instant';
import { isStopPhrase } from '../src/shared/voice';
import { agentSaid, benchApp, instantSaid, latencyMarkdown, latencyTable, percentile, spread, summarize, type LatencySample } from './latencyKit';

const sample = (more: Partial<LatencySample> = {}): LatencySample => ({ ok: true, linkMs: 1, handedMs: 10, dispatchedMs: 20, actedMs: 30, saidMs: 40, card: false, ...more });

describe('percentile (nearest rank)', () => {
  it('takes the ceil(q * n)-th smallest', () => {
    const ten = [10, 1, 9, 2, 8, 3, 7, 4, 6, 5];
    expect(percentile(ten, 0.5)).toBe(5);
    expect(percentile(ten, 0.95)).toBe(10);
    expect(percentile(ten, 0.9)).toBe(9);
    expect(percentile(ten, 1)).toBe(10);
    expect(percentile(ten, 0.01)).toBe(1);
    expect(percentile([3, 1, 2], 0.5)).toBe(2);
    expect(percentile([3, 1, 2], 0.95)).toBe(3);
    expect(percentile([42], 0.5)).toBe(42);
    expect(percentile([42], 0.95)).toBe(42);
  });

  it('is null with nothing to take, and leaves out what is not a number', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([Number.NaN, Number.POSITIVE_INFINITY], 0.5)).toBeNull();
    expect(percentile([1, Number.NaN, 3], 0.5)).toBe(1);
    expect(percentile([1, 2], 0)).toBeNull();
    expect(percentile([1, 2], 1.5)).toBeNull();
  });

  it('does not reorder what it was given', () => {
    const v = [3, 1, 2];
    percentile(v, 0.5);
    expect(v).toEqual([3, 1, 2]);
  });

  it('spread rounds and skips missing moments', () => {
    expect(spread([1.4, null, 2.6, 10.5])).toEqual({ p50: 3, p95: 11, min: 1, max: 11 });
    expect(spread([null, null])).toEqual({ p50: null, p95: null, min: null, max: null });
  });
});

describe('summarize', () => {
  it('leaves warm-ups out, and failed runs out of the percentiles but in the count', () => {
    const row = summarize('Windows', 'instant', 'scroll down', 'scroll down', 'system_ui_keys', [
      sample({ warmUp: true, handedMs: 5000, dispatchedMs: 5000, actedMs: 5000 }),
      sample({ handedMs: 10, dispatchedMs: 100, actedMs: 200 }),
      sample({ handedMs: 30, dispatchedMs: 300, actedMs: 400, card: true }),
      sample({ ok: false, handedMs: 9000, dispatchedMs: null, actedMs: null, note: 'failed' }),
    ]);
    expect(row).toMatchObject({ os: 'Windows', kind: 'instant', name: 'scroll down', tool: 'system_ui_keys', runs: 3, ok: 2, cards: 1 });
    expect(row.handed).toEqual({ p50: 10, p95: 30, min: 10, max: 30 });
    expect(row.dispatched).toEqual({ p50: 100, p95: 300, min: 100, max: 300 });
    expect(row.acted).toEqual({ p50: 200, p95: 400, min: 200, max: 400 });
    // Prepare to done, per step: acted - handed.
    expect(row.step).toEqual({ p50: 190, p95: 370, min: 190, max: 370 });
  });

  it('the checks around a step: its card, and the check again just before acting', () => {
    const row = summarize('Linux', 'instant', 'x', 'x', 'system_ui_keys', [sample({ checkMs: 40, againMs: 10 }), sample({ checkMs: 60, againMs: null })]);
    expect(row.check).toEqual({ p50: 40, p95: 60, min: 40, max: 60 });
    expect(row.again).toEqual({ p50: 10, p95: 10, min: 10, max: 10 });
  });

  it('a row with nothing that worked has no numbers', () => {
    const row = summarize('macOS', 'agent', 'a', 'a', 'system_open', [sample({ ok: false })]);
    expect(row.ok).toBe(0);
    expect(row.acted.p50).toBeNull();
  });
});

describe('the tables', () => {
  const rows = [
    summarize('macOS', 'instant', 'zoom in', 'zoom in', 'system_ui_keys', [sample({ handedMs: 3, dispatchedMs: 120, actedMs: 480 })]),
    summarize('macOS', 'agent', 'agent: a | b', 'x', 'system_open', [sample({ ok: false })]),
  ];

  it('the log table lines up its columns', () => {
    const lines = latencyTable(rows).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^os\s+kind\s+command\s+ok\/runs\s+cards\s+handed p50\s+p95\s+dispatched p50\s+p95\s+acted p50\s+p95\s+step p50\s+p95\s+check p50\s+again p50$/);
    expect(lines[1]).toMatch(/^macOS\s+instant\s+zoom in\s+1\/1\s+0\s+3\s+3\s+120\s+120\s+480\s+480\s+477\s+477\s+-\s+-$/);
    expect(lines[2]).toMatch(/^macOS\s+agent\s+agent: a \| b\s+0\/1\s+0(\s+-){10}$/);
    // Each column starts at the same place on every line.
    const at = (l: string) => l.indexOf('instant') >= 0 ? l.indexOf('instant') : l.indexOf('agent');
    expect(at(lines[1])).toBe(at(lines[2]));
  });

  it('the Markdown table escapes a pipe and says what the columns are', () => {
    const md = latencyMarkdown(rows).split('\n');
    expect(md[0].startsWith('| os | kind | command |')).toBe(true);
    expect(md[1]).toBe('|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|');
    expect(md[3]).toContain('agent: a \\| b');
    expect(md.at(-1)).toMatch(/^ms from the voice final reaching the editor/);
  });
});

describe('what the benchmark says', () => {
  for (const mac of [false, true]) {
    const app = benchApp(mac);
    it(`each instant command is one (${mac ? 'Mac' : 'Windows'}), with the call it is timed for`, () => {
      const said = instantSaid(mac);
      expect(said.map((s) => s.name)).toEqual(['scroll down', 'next tab', 'zoom in', 'press escape', 'type hello', `open ${app.name}`]);
      for (const s of said) {
        const cmd = matchInstant(s.words);
        expect(cmd, s.words).not.toBeNull();
        const plan = instantCall(cmd!, app.front, undefined, mac);
        expect(plan?.call.tool, s.words).toBe(s.tool);
      }
      expect(said.filter((s) => s.cold).map((s) => s.name)).toEqual([`open ${app.name}`]);
    });

    it(`the agent's task is not an instant command, a mode change or a stop (${mac ? 'Mac' : 'Windows'})`, () => {
      const a = agentSaid(mac);
      expect(matchInstant(a.words)).toBeNull();
      expect(matchModeChange(a.words)).toBeNull();
      expect(isStopPhrase(a.words)).toBe(false);
      expect(a.tool).toBe('system_open');
    });
  }
});
