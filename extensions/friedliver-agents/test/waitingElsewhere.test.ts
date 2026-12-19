import { describe, expect, it } from 'vitest';
import { waitingElsewhere, type ChatView, type Item } from '../src/shared/model';

const asking = (id: string): Item => ({ kind: 'command', commandId: id, commandLine: 'npm test', cwd: '/w', outside: false, state: 'awaiting', output: '' });
const chat = (id: string, items: Item[] = [], over: Partial<ChatView> = {}): ChatView => ({
  id, depth: 0, files: [], lastActivity: 0, turns: 0, agent: 'demo', label: 'Demo', title: id, cwd: '/w', createdAt: 0, busy: false, changedFiles: 0, items, ...over,
});

describe('waitingElsewhere', () => {
  it('is nothing when only the open chat waits, or none does', () => {
    expect(waitingElsewhere({ chats: [chat('a', [asking('c1')]), chat('b')] }, 'a')).toBeUndefined();
    expect(waitingElsewhere({ chats: [] }, 'a')).toBeUndefined();
  });

  it('names the first decision waiting in another chat and counts them all', () => {
    const state = { chats: [chat('a', [asking('c1')]), chat('b', [asking('c2'), asking('c3')]), chat('c', [asking('c4')])] };
    expect(waitingElsewhere(state, 'a')).toEqual({ first: { chatId: 'b', kind: 'command', id: 'c2', title: 'Run npm test' }, count: 3 });
  });

  it('leaves out archived and merged chats', () => {
    const state = { chats: [chat('a'), chat('b', [asking('c2')], { archived: true }), chat('c', [asking('c3')], { merged: true })] };
    expect(waitingElsewhere(state, 'a')).toBeUndefined();
  });

  it('counts every chat when none is open', () => {
    expect(waitingElsewhere({ chats: [chat('a', [asking('c1')])] }, undefined)?.count).toBe(1);
  });
});
