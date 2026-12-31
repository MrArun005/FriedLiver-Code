// The owner's boards, in code: what Search lists, how changes are numbered, the question an approval asks.
import { describe, expect, it } from 'vitest';
import { approvalAnswers, approvalOf, approvalQuestion, moneyFacts, type Approvable } from '../src/shared/approval';
import { numberedChanges } from '../src/shared/diff';
import { discussAnswer } from '../src/shared/discussView';
import type { DiscussionItem } from '../src/shared/discuss';
import type { ChatView } from '../src/shared/model';
import { searchRows } from '../src/shared/searchEverything';

const chat = (id: string, title: string, at: number): ChatView => ({ id, title, cwd: '/w', agent: 'claude', label: 'Claude', items: [], lastActivity: at, status: 'idle' }) as unknown as ChatView;

describe('Search', () => {
  it('lists the tasks and files that match, then offers to start one with the same words', () => {
    const rows = searchRows([chat('a', 'Fix negative amounts', 1), chat('b', 'Book a table', 2)], ['src/money/amounts.ts'], ' amounts ', 60_000);
    expect(rows.map((r) => [r.kind, r.label, r.end])).toEqual([
      ['task', 'Fix negative amounts', '1m'],
      ['file', 'amounts.ts', 'src/money'],
      ['start', 'Start a task: amounts', ''],
    ]);
  });
  it('with nothing typed, only the tasks; with nothing found, Return starts one', () => {
    expect(searchRows([chat('a', 'One', 1)], [], '', 0).map((r) => r.kind)).toEqual(['task']);
    expect(searchRows([], [], 'zzz', 0)).toEqual([{ kind: 'start', group: 'Do', id: 'zzz', label: 'Start a task: zzz', end: 'Return' }]);
  });
});

describe('Review', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`);
  it('numbers what went by the old file and the rest by the new, and marks where lines are left out', () => {
    const after = lines(30);
    after[1] = 'two';
    after.splice(20, 1);
    const c = numberedChanges('a.ts', lines(30).join('\n'), after.join('\n'), 1);
    expect([c.added, c.removed, c.more]).toEqual([1, 2, 0]);
    expect(c.lines.map((l) => `${l.gap ? '…' : ''}${l.n}${l.op}${l.text}`)).toEqual(['1 line 1', '2-line 2', '2+two', '3 line 3', '…20 line 20', '21-line 21', '21 line 22']);
  });
  it('stops at its limit and counts the changed lines not shown', () => {
    const c = numberedChanges('a.ts', '', lines(10).join('\n'), 0, 4);
    expect([c.lines.length, c.more, c.added]).toEqual([4, 6, 10]);
  });
});

describe('an approval', () => {
  const pay = { kind: 'bridge', requestId: 'r', tool: 'system_ui_act', target: { system: 'Google Chrome' }, text: 'Pay £24.30', state: 'awaiting', once: true, money: true } as unknown as Approvable;
  const ask = (item: Approvable) => {
    const a = approvalOf(item, chat('c', 'x', 0));
    return [approvalQuestion(item, a), approvalAnswers(item, a)];
  };
  it('about money asks what and how much, answered in the same words', () => {
    const item = { ...pay, moneyLine: 'Pay Bea · £24.30 · Tally' } as Approvable;
    expect(ask(item)).toEqual(['Pay Bea · £24.30?', { yes: 'Pay £24.30', no: 'Don’t pay' }]);
    expect(moneyFacts(item as never)).toEqual([['On', 'Tally'], ['In', 'Google Chrome']]);
  });
  it('about money whose line is not known still says it is a payment', () => {
    expect(ask({ ...pay, text: 'Press button “Continue” on a page that says “Order total ₹2,499”' } as Approvable)).toEqual(['Make this payment?', { yes: 'Pay', no: 'Don’t pay' }]);
  });
});

it('a finished discussion answers with what most of them hold', () => {
  const said = (by: string, side: string) => ({ by, round: 1, text: `${side} it is.`, stance: { position: side, side, agree: [], disagree: [], confidence: 0.8, parsed: true } });
  const d = { kind: 'discussion', id: 'd', question: 'Postgres or MySQL?', participants: ['claude', 'codex', 'gemini'].map((agent) => ({ agent })), maxRounds: 1, round: 1, state: 'done', turns: [said('claude', 'Postgres'), said('codex', 'Postgres'), said('gemini', 'MySQL')], conclusion: { agreed: [], disagreed: [], next: 'Prototype it', by: 'claude' }, tokens: 0, budget: 1 } as unknown as DiscussionItem;
  const a = discussAnswer(d);
  expect([a.headline, a.why, a.pick]).toEqual(['Use Postgres', 'Prototype it. Two of three agree.', 'Postgres']);
  expect(a.each.map((e) => e.side)).toEqual(['Postgres', 'Postgres', 'MySQL']);
});
