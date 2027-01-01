// The one line per request in FriedLiver's log: where a request's time went, and nothing it was about.
import { describe, expect, it } from 'vitest';
import { timingLine, type MayaTiming } from '../src/host/mayaTiming';

type Event = Parameters<MayaTiming>[0];
const lines = (...events: [Event['stage'], number, number?, Event['tool']?][]) => {
  const out: string[] = [];
  const on = timingLine((l) => out.push(l));
  for (const [stage, elapsedMs, step, tool] of events) on({ request: 7, stage, elapsedMs, step, tool });
  return out;
};

describe('where a request’s time went', () => {
  it('parts getting ready, thinking, tools and waiting for an answer', () => {
    expect(lines(['accepted', 0], ['prompt', 500], ['tool', 2000, 1, 'system_open'], ['returned', 3000, 1, 'system_open'],
      ['tool', 4000, 2, 'system_files'], ['approval', 4100, 2, 'system_files'], ['answered', 9100, 2, 'system_files'], ['returned', 9300, 2, 'system_files'], ['finished', 10000]))
      .toEqual(['Maya request 7 ended after 10000 ms · until ready 500 ms · thinking 3200 ms · tools 1300 ms (system_files ×1 5300 ms, system_open ×1 1000 ms) · waiting for your answer 5000 ms']);
  });
  it('says what needed no model, and what was stopped; one line each', () => {
    expect(lines(['accepted', 0], ['shortcut', 10], ['tool', 12, 1, 'system_open'], ['returned', 412, 1, 'system_open'], ['finished', 420])).toEqual(['Maya request 7 done without a model after 420 ms · until ready 0 ms · tools 400 ms (system_open ×1 400 ms)']);
    expect(lines(['accepted', 0], ['prompt', 100], ['stopped', 300])).toEqual(['Maya request 7 stopped after 300 ms · until ready 100 ms · thinking 200 ms · tools 0 ms']);
  });
});
