// Verified progress (task_checkpoint, skydive: "save compact checkpoints of verified progress so a context reset does
// not repeat completed work"): what the tool takes, how the chat keeps it, what the agent is told, and that it survives
// a reopened window. The bridge end to end is in systemTakeover.test.ts.
import { describe, expect, it } from 'vitest';
import { BRIDGE_LIMITS, parseCall } from '../src/bridge/protocol';
import { parseSaved } from '../src/host/persist';
import { EMPTY_STATE, MAX_CHECKPOINTS, progressNote, reduce, type ChatView } from '../src/shared/model';

const chat: ChatView = { id: 'chat-1', agent: 'claude', label: 'Claude', title: 'Fill the form', cwd: '/w', createdAt: 1, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 1, turns: 0 };

describe('task_checkpoint', () => {
  it('takes one verified step with what showed it, or clear alone; nothing else', () => {
    expect(parseCall('task_checkpoint', { done: ' Entered 42.10 in Total ', evidence: 'Total reads 42.10' })).toEqual({ tool: 'task_checkpoint', done: 'Entered 42.10 in Total', evidence: 'Total reads 42.10' });
    expect(parseCall('task_checkpoint', { clear: true })).toEqual({ tool: 'task_checkpoint', clear: true });
    for (const bad of [
      {},
      { done: 'Entered it' },
      { done: '', evidence: 'x' },
      { done: 'a', evidence: ' ' },
      { done: 'a\nb', evidence: 'x' },
      { done: 'x'.repeat(BRIDGE_LIMITS.checkpoint + 1), evidence: 'x' },
      { clear: false },
      { clear: true, done: 'a', evidence: 'b' },
    ]) {
      expect(parseCall('task_checkpoint', bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('the chat keeps the newest steps in order, and forgets them for a new goal', () => {
    let state = reduce(EMPTY_STATE, { t: 'created', chat });
    for (let i = 1; i <= MAX_CHECKPOINTS + 2; i++) state = reduce(state, { t: 'progress', chatId: chat.id, add: { done: `Step ${i}`, evidence: `saw ${i}`, at: i } });
    const kept = state.chats[0].progress!;
    expect(kept).toHaveLength(MAX_CHECKPOINTS);
    expect(kept[0].done).toBe('Step 3');
    expect(kept.at(-1)!.done).toBe(`Step ${MAX_CHECKPOINTS + 2}`);
    state = reduce(state, { t: 'progress', chatId: chat.id, clear: true });
    expect(state.chats[0].progress).toBeUndefined();
  });

  it('is told to the agent as a short numbered list, and not at all when there is none', () => {
    expect(progressNote(undefined)).toBe('');
    expect(progressNote([])).toBe('');
    expect(progressNote([{ done: 'Opened the draft form', evidence: 'its title is Expense draft', at: 1 }, { done: 'Entered 42.10 in Total', evidence: 'Total reads 42.10', at: 2 }])).toBe(
      'Verified so far in this task (your task_checkpoint records):\n1. Opened the draft form (seen: its title is Expense draft)\n2. Entered 42.10 in Total (seen: Total reads 42.10)\nDo not do these again. Before any step you are not sure took effect, read the window first.',
    );
  });

  it('survives a reopened window; malformed steps are left out', () => {
    const progress = [{ done: 'Entered 42.10 in Total', evidence: 'Total reads 42.10', at: 2 }, { done: 5, evidence: 'x', at: 3 }, null];
    const raw = { version: 1, state: { ...EMPTY_STATE, chats: [{ ...chat, progress }] }, chats: { [chat.id]: { agent: chat.agent, cwd: chat.cwd } }, nextId: 2, chatCount: {} };
    const back = parseSaved(JSON.parse(JSON.stringify(raw)));
    expect(back?.state.chats[0].progress).toEqual([{ done: 'Entered 42.10 in Total', evidence: 'Total reads 42.10', at: 2 }]);
    const none = parseSaved(JSON.parse(JSON.stringify({ ...raw, state: { ...EMPTY_STATE, chats: [chat] } })));
    expect(none?.state.chats[0].progress).toBeUndefined();
  });
});
