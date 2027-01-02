// Maya's own log (src/standalone/runLog.ts): what a request took, and where the time went.
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatView } from '../src/shared/model';
import { COLUMNS, RunLog } from '../src/standalone/runLog';
import type { Card, Step } from '../src/standalone/wire';

const made = () => {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-log-')), 'logs');
  let now = Date.parse('2027-01-02T10:00:00Z');
  const log = new RunLog(dir, () => now);
  const rows = () => readFileSync(path.join(dir, 'requests.csv'), 'utf8').trimEnd().split('\n').slice(1).map((l) => {
    const cells = [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1]!).slice(0, COLUMNS.length);
    return Object.fromEntries(COLUMNS.map((c, i) => [c, cells[i]])) as Record<(typeof COLUMNS)[number], string>;
  });
  const events = () => readFileSync(path.join(dir, 'maya-2027-01-02.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { what: string; took?: number; title?: string; run?: number });
  return { dir, log, rows, events, later: (ms: number) => void (now += ms) };
};
const chat = (usage: number[] = []) => ({ agent: 'claude', usageLog: usage.map((at) => ({ at, input: 10, output: 5, cacheRead: 100, cacheWrite: 1 })) }) as unknown as ChatView;
const step = (id: string, state: Step['state'], title = `Step ${id}`): Step => ({ id, title, state });
const pay: Card = { id: 'c', kind: 'bridge', title: 'Pay ₹499', detail: '', hold: true, money: true };

describe('the log of what she did', () => {
  it('has a row to a request, and every millisecond of it is thinking, doing or waiting', () => {
    const { log, rows, events, later, dir } = made();
    const old = [step('before', 'done')];
    log.look(chat(), old, []);
    log.ask('order the coffee, please', 'voice');
    later(200); log.heard({ type: 'started', agent: 'Claude', text: 'order the coffee, please' });
    later(1800); log.look(chat(), [...old, step('1', 'running', 'Open Chrome')], []);
    later(500); log.look(chat(), [...old, step('1', 'done', 'Opened Chrome')], []);
    later(1000); log.look(chat(), [...old, step('1', 'done'), step('2', 'running')], []);
    later(100); log.look(chat(), [...old, step('1', 'done'), step('2', 'running')], [pay]);
    later(4000); log.answered('c', true); log.look(chat(), [...old, step('1', 'done'), step('2', 'running')], []);
    later(400); log.look(chat([Date.parse('2027-01-02T10:00:07Z')]), [...old, step('1', 'done'), step('2', 'failed')], [], 'It did not go through.');
    later(1000); log.heard({ type: 'said', agent: 'Maya', text: 'It did not go through.' }); log.heard({ type: 'done', undone: true });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      request: '"order the coffee, please"', how: 'voice', ended: 'not done', 'total s': '9.00', 'first step s': '2.00', 'first words s': '8.00', 'thinking s': '4.00', 'doing s': '1.00',
      'waiting for you s': '4.00', steps: '2', 'failed steps': '1', cards: '1', 'payment cards': '1', 'tokens in': '111', 'tokens out': '5', agent: 'claude',
    });
    expect(events().filter((e) => e.what === 'step ended')).toMatchObject([{ title: 'Opened Chrome', took: 500 }, { took: 4500 }]);
    expect(events().map((e) => e.what)).toEqual(['asked', 'started', 'step began', 'step ended', 'step began', 'card', 'card answered', 'card closed', 'step ended', 'first words', 'said', 'ended']);
    if (process.platform !== 'win32') expect(statSync(path.join(dir, 'requests.csv')).mode & 0o077).toBe(0);
  });

  it('has the instant ones, the stopped, the failed and the next of her list, each its own', () => {
    const { log, rows, later } = made();
    log.ask('open TextEdit', 'voice'); later(40); const ended = log.step('system_open'); later(5000); ended(true, 'Open TextEdit'); later(160); log.heard({ type: 'said', agent: 'Maya', text: 'TextEdit is open.' }); log.heard({ type: 'done' });
    log.ask('=find a flight', 'typed'); log.heard({ type: 'started', agent: 'Claude', text: '=find a flight' });
    later(1000); log.ask('what is an ounce', 'voice'); later(700); log.heard({ type: 'said', agent: 'Maya', text: '28 grams.', aside: true });
    later(8300); log.heard({ type: 'stopped' }); log.heard({ type: 'done' });
    later(10); log.heard({ type: 'started', agent: 'Claude', text: 'email Dana' });
    later(2000); log.heard({ type: 'error', message: 'Claude is not signed in' });
    expect(rows().map((r) => [r.request, r.how, r.ended, r['total s']])).toEqual([['open TextEdit', 'voice', 'done', '5.20'], ["'=find a flight", 'typed', 'stopped', '10.00'], ['email Dana', 'list', 'error', '2.00']]);
    expect(rows()[0]).toMatchObject({ steps: '1', 'first step s': '0.04', 'first words s': '5.20', 'doing s': '5.00', 'thinking s': '0.20' });
    expect(rows()[2]!.error).toBe('Claude is not signed in');
  });

  it('words said into the job at work are not the name of the next of her list', () => {
    const { log, later, rows } = made();
    log.ask('open Notes', 'typed'); later(10); log.heard({ type: 'started', text: 'open Notes' } as never);
    later(1000); log.ask('in a new window', 'typed'); later(10); log.heard({ type: 'sent', text: 'in a new window', into: 'turn' });
    later(500); log.heard({ type: 'done' });
    later(10); log.heard({ type: 'started', text: 'find the newest PDF' } as never); later(500); log.heard({ type: 'done' });
    expect(rows().map((r) => r.request)).toEqual(['open Notes', 'find the newest PDF']);
  });

  it('what is asked in an open chat is a run of its own, though it is only told as sent', () => {
    const { log, rows, later } = made();
    log.ask('wait', 'typed'); later(50); log.heard({ type: 'sent', text: 'wait', into: 'turn' });
    later(1000); log.ask('after that find the newest PDF', 'typed');
    later(1000); log.heard({ type: 'done' });
    later(10); log.heard({ type: 'sent', text: 'after that find the newest PDF', into: 'turn' });
    later(3000); log.heard({ type: 'sent', text: 'quickly', into: 'turn' }); log.heard({ type: 'done' });
    expect(rows().map((r) => [r.request, r.ended])).toEqual([['wait', 'done'], ['after that find the newest PDF', 'done']]);
    // From when it was asked, as any just said.
    expect(rows()[1]!['total s']).toBe('4.01');
  });
});
