// The coverage suite's rows (coverageRows.ts): a task that only checked an approval card is never reported as "works".
import { describe, expect, it } from 'vitest';
import { askedOnly, callKey, coverageSummary, looksOnly, pickOf, pointIn, rowResult } from './coverageRows';

describe('callKey', () => {
  it('is the same whatever order the fields were written in', () => {
    expect(callKey({ tool: 'system_ui_act', app: 'TextEdit', id: '0.3', action: 'press' })).toBe(callKey({ action: 'press', id: '0.3', app: 'TextEdit', tool: 'system_ui_act' }));
  });
  it('differs when a value differs', () => {
    expect(callKey({ tool: 'system_ui_point', at: 'pointer', action: 'click' })).not.toBe(callKey({ tool: 'system_ui_point', at: 'pointer', action: 'double_click' }));
    expect(callKey({ x: 1, y: 2 })).not.toBe(callKey({ x: 2, y: 1 }));
  });
});

describe('pickOf', () => {
  it('reads the tasks, and how many times each is run', () => {
    expect(pickOf('')).toEqual({ times: 1 });
    expect(pickOf('1')).toEqual({ times: 1 });
    expect(pickOf('typing stops')).toEqual({ pick: /typing stops/i, times: 1 });
    expect(pickOf('the Go to sheet x8')).toEqual({ pick: /the Go to sheet/i, times: 8 });
    expect(pickOf('1 x3')).toEqual({ times: 3 });
    expect(pickOf('Go to x500').times).toBe(20);
    expect(pickOf('max5')).toEqual({ pick: /max5/i, times: 1 });
  });
});

describe('askedOnly', () => {
  const quit = { key: callKey({ tool: 'system_ui_act', id: '1' }), text: 'Press “Quit”' };
  const pay = { key: callKey({ tool: 'system_ui_point', x: 5 }), text: 'Click “Pay £20”' };
  it('lists the cards whose call was never done', () => {
    expect(askedOnly([quit, pay], new Set([quit.key]))).toEqual(['Click “Pay £20”']);
  });
  it('lists nothing when every card was then done', () => {
    expect(askedOnly([quit, pay], new Set([quit.key, pay.key]))).toEqual([]);
    expect(askedOnly([], new Set())).toEqual([]);
  });
  it('names a card shown twice once', () => {
    expect(askedOnly([pay, pay, quit], new Set())).toEqual(['Click “Pay £20”', 'Press “Quit”']);
  });
});

describe('rowResult', () => {
  it('fails when the task threw, whatever else', () => {
    expect(rowResult({ failed: true, cards: 0, acts: 3 })).toBe('fails');
    expect(rowResult({ failed: true, cardOnly: 'it would lock the runner', cards: 1, acts: 0 })).toBe('fails');
  });
  it('is blocked, never passed and never counted as a pass, when the machine cannot do it', () => {
    expect(rowResult({ failed: true, blocked: true, cards: 1, acts: 3 })).toBe('blocked');
    expect(coverageSummary([{ result: 'works' }, { result: 'blocked' }])).toBe('1 of 2 work, 0 card only (asked, not done), 0 fail, 1 blocked by this machine (not passed)');
  });
  it('is card only when the task says so, even after other steps', () => {
    expect(rowResult({ failed: false, cardOnly: 'it would shut the runner down', cards: 3, acts: 2 })).toBe('card only');
  });
  it('is card only when a card was shown and nothing was done but looking', () => {
    expect(rowResult({ failed: false, cards: 1, acts: 0 })).toBe('card only');
  });
  it('works when something was done', () => {
    expect(rowResult({ failed: false, cards: 2, acts: 1 })).toBe('works');
    expect(rowResult({ failed: false, cards: 0, acts: 4 })).toBe('works');
  });
  it('works for a task that only looks and shows no card (reading is what it checks)', () => {
    expect(rowResult({ failed: false, cards: 0, acts: 0 })).toBe('works');
  });
  it('is skipped when it was not tried, whatever else (never works, never fails)', () => {
    expect(rowResult({ failed: false, skipped: 'skipped on Linux CI: no file manager', cards: 0, acts: 0 })).toBe('skipped');
    expect(rowResult({ failed: true, skipped: 'skipped on Linux CI: no file manager', cards: 1, acts: 2 })).toBe('skipped');
  });
});

describe('looksOnly', () => {
  it('is true for the tools that only look', () => {
    for (const t of ['system_ui_read', 'system_screen', 'system_apps', 'system_screenshot_window']) expect(looksOnly(t)).toBe(true);
  });
  it('is false for the tools that act', () => {
    for (const t of ['system_ui_point', 'system_ui_act', 'system_ui_keys', 'system_ui_type', 'system_open', 'system_focus', 'system_window', 'system_notify']) expect(looksOnly(t)).toBe(false);
  });
});

describe('coverageSummary', () => {
  it('counts card-only rows apart from the ones that work', () => {
    expect(coverageSummary([{ result: 'works' }, { result: 'card only' }, { result: 'fails' }, { result: 'works' }])).toBe('2 of 4 work, 1 card only (asked, not done), 1 fail');
    expect(coverageSummary([])).toBe('0 of 0 work, 0 card only (asked, not done), 0 fail');
  });
  it('counts skipped rows apart, and says so only when there are some', () => {
    expect(coverageSummary([{ result: 'works' }, { result: 'skipped' }, { result: 'skipped' }])).toBe('1 of 3 work, 0 card only (asked, not done), 0 fail, 2 skipped');
  });
});

describe('pointIn', () => {
  const box = { x: 100, y: 50, w: 40, h: 20 };
  it('is inside the box, edges included', () => {
    expect(pointIn({ x: 120, y: 60 }, box)).toBe(true);
    expect(pointIn({ x: 100, y: 50 }, box)).toBe(true);
    expect(pointIn({ x: 140, y: 70 }, box)).toBe(true);
  });
  it('is not just outside it, unless within the slack', () => {
    expect(pointIn({ x: 99, y: 60 }, box)).toBe(false);
    expect(pointIn({ x: 141, y: 60 }, box)).toBe(false);
    expect(pointIn({ x: 120, y: 71 }, box)).toBe(false);
    expect(pointIn({ x: 99, y: 60 }, box, 2)).toBe(true);
    expect(pointIn({ x: 143, y: 72 }, box, 2)).toBe(false);
  });
});
