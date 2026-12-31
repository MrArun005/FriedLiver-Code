// What voice's work did, on the disk (host/journal.ts): what cannot be taken back is written before it is begun; after a
// crash what was done is told from there, and the same step is asked about on a card in every mode, once.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BridgeRequests, type SystemHost, type ToolHost } from '../src/host/bridgeRequests';
import { crashedLine, Journal, leftBehind } from '../src/host/journal';
import { EMPTY_STATE, reduce, type AppState, type ChatView } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';

const dir = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-journal-')), 'journal');
const send = { chatId: 'c', what: 'Press button “Send” in Mail', target: 'app:Mail', final: true };
const type = { chatId: 'c', what: 'Type in Mail', target: 'app:Mail', final: false };

describe('the journal', () => {
  it('has a step that cannot be taken back on the disk before it is begun, and is emptied when the request is over', () => {
    const d = dir();
    const j = new Journal(d, { pid: 1 });
    const file = path.join(d, 'work-1.jsonl');
    j.asked('Email the report to Dana', 'c');
    const ended = j.begin(send);
    expect(readFileSync(file, 'utf8')).toContain('Press button “Send” in Mail');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    ended('done');
    j.over();
    expect(readFileSync(file, 'utf8')).toBe('');
  });

  it('refuses a step that cannot be taken back when it cannot be written down, and no other', () => {
    const d = dir();
    mkdirSync(path.dirname(d), { recursive: true });
    writeFileSync(d, 'a file where the folder should be');
    const j = new Journal(d, { pid: 1 });
    j.asked('x', 'c');
    expect(() => j.begin(send)).toThrow(/Nothing was done/);
    expect(() => j.begin(type)('done')).not.toThrow();
  });

  it('tells after a crash what was done, what may have gone through first, once, and keeps the latter until it is answered', () => {
    const d = dir();
    const one = new Journal(d, { pid: 1 });
    one.asked('Email the report to Dana', 'c');
    one.begin(type)('done');
    one.begin({ ...type, what: 'Attach report.pdf in Mail' })('done');
    one.begin(send); // and then the lights went out
    writeFileSync(path.join(d, 'work-1.jsonl'), '{"t":"begin","n":9,"at"', { flag: 'a' }); // in the middle of a line
    const two = new Journal(d, { pid: 2, alive: () => false });
    const [left, ...more] = two.recover();
    expect(more).toEqual([]);
    expect(crashedLine(left)).toBe("FriedLiver stopped unexpectedly while it worked on “Email the report to Dana”. This may have gone through: Press button “Send” in Mail. Please check; I won't do it again by myself. 2 steps were done, the last: Attach report.pdf in Mail.");
    expect(two.recover()).toEqual([]);
    expect(readdirSync(d)).toEqual(['may-have.json']);
    expect(two.mayHave('app:Mail')?.what).toBe(send.what);
    expect(two.mayHave('app:Bank')).toBeUndefined();
    two.settled('app:Mail');
    expect(two.mayHave('app:Mail')).toBeUndefined();
    expect(existsSync(path.join(d, 'may-have.json'))).toBe(false);
  });

  it('says nothing of a FriedLiver that still runs, was idle, or whose request was over', () => {
    const d = dir();
    const one = new Journal(d, { pid: 1 });
    one.asked('x', 'c');
    one.begin(send);
    expect(new Journal(d, { pid: 2, alive: () => true }).recover()).toEqual([]);
    expect(leftBehind('')).toBeUndefined();
    expect(leftBehind('{"t":"asked","at":1,"text":"x","chatId":"c"}\n{"t":"begin","n":1,"at":2,"chatId":"c","what":"a","target":"t","final":true}\n{"t":"end","n":1,"ended":"done"}\n{"t":"over","at":3}\n')).toBeUndefined();
    // Over while a step had not ended: that one still may have gone through.
    expect(leftBehind('{"t":"asked","at":1,"text":"x","chatId":"c"}\n{"t":"begin","n":1,"at":2,"chatId":"c","what":"a","target":"t","final":true}\n{"t":"over","at":3}\n')?.may).toHaveLength(1);
  });

  it('a step that may have been done asks on a card, whatever the mode, saying so; answered, never again for it', async () => {
    const d = dir();
    const before = new Journal(d, { pid: 1 });
    before.asked('Email the report to Dana', 'c');
    before.begin(send);
    const journal = new Journal(d, { pid: 2, alive: () => false });
    journal.recover();
    let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', agent: 'demo', label: 'c', title: 'T', cwd: '/w', createdAt: 0, busy: true, approval: 'full', changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 } as ChatView });
    let n = 0;
    const seen: string[] = [];
    const h = { get state() { return state; }, policy: () => 'ask', dispatch: (a: Parameters<typeof reduce>[1]) => void (state = reduce(state, a)), id: (p: string) => `${p}-${++n}`, notify: () => {}, consultation: () => undefined, consult: async () => '', message: () => {}, cancel: async () => {}, journal } as unknown as ToolHost;
    h.system = {
      settings: () => ({ enabled: true, fullAutoAllowed: true, appControl: 'doit', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean> }),
      prepare: async () => ({ tool: 'system_ui_act', target: 'app:Mail', text: 'Press button “Send” in Mail', summary: 'Press button “Send” in Mail', risk: 'send', run: async () => (seen.push(readFileSync(path.join(d, 'work-2.jsonl'), 'utf8')), 'Done.') }),
      audit: () => {},
      done: () => {},
    } as unknown as SystemHost;
    const requests = new BridgeRequests(h);
    const call = () => requests.call('c', { tool: 'system_ui_act', app: 'Mail', id: '1', action: 'press' } as Parameters<BridgeRequests['call']>[1], new AbortController().signal);
    const cards = () => state.chats[0].items.filter((i) => i.kind === 'bridge' && i.state === 'awaiting') as { requestId: string; guard?: string }[];
    const first = call();
    await expect.poll(cards).toHaveLength(1);
    expect(cards()[0].guard).toMatch(/^This may already be done: at \d\d:\d\d, just before FriedLiver stopped unexpectedly, “Press button “Send” in Mail” had begun/);
    requests.answer(cards()[0].requestId, 'allow');
    await first;
    expect(seen[0]).toContain('"t":"begin"'); // written down when it ran
    expect(journal.mayHave('app:Mail')).toBeUndefined();
  });
  it('on Full auto such a step has no card: it is refused once, saying so, and goes when asked for again', async () => {
    const d = dir();
    const before = new Journal(d, { pid: 1 });
    before.asked('Email the report to Dana', 'c');
    before.begin(send);
    const journal = new Journal(d, { pid: 2, alive: () => false });
    journal.recover();
    let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', agent: 'demo', label: 'c', title: 'T', cwd: '/w', createdAt: 0, busy: true, approval: 'full', changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 } as ChatView });
    let n = 0;
    const seen: string[] = [];
    const h = { get state() { return state; }, policy: () => 'ask', dispatch: (a: Parameters<typeof reduce>[1]) => void (state = reduce(state, a)), id: (p: string) => `${p}-${++n}`, notify: () => {}, consultation: () => undefined, consult: async () => '', message: () => {}, cancel: async () => {}, journal } as unknown as ToolHost;
    h.system = {
      settings: () => ({ enabled: true, fullAutoAllowed: true, fullAutoConfirmed: true, appControl: 'doit', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean> }),
      prepare: async () => ({ tool: 'system_ui_act', target: 'app:Mail', text: 'Press button “Send” in Mail', summary: 'Press button “Send” in Mail', risk: 'send', kind: 'none', run: async () => (seen.push('ran'), 'Done.') }),
      audit: () => {},
      done: () => {},
    } as unknown as SystemHost;
    const requests = new BridgeRequests(h);
    const call = () => requests.call('c', { tool: 'system_ui_act', app: 'Mail', id: '1', action: 'press' } as Parameters<BridgeRequests['call']>[1], new AbortController().signal);
    const cards = () => state.chats[0].items.filter((i) => i.kind === 'bridge' && i.state === 'awaiting') as { requestId: string; guard?: string }[];
    await expect(call()).rejects.toThrow(/^Not done: This may already be done: .*“Press button “Send” in Mail” had begun.* If it was not done, ask for this step again\./);
    expect([seen, cards()]).toEqual([[], []]);
    expect(journal.mayHave('app:Mail')).toBeUndefined();
    await call();
    expect([seen, cards()]).toEqual([['ran'], []]);
  });
});
