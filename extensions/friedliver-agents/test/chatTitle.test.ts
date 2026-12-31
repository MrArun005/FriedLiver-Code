// A chat keeps its first title, and cards keep the title they were made under (a tester's run, 2026-12-17: the chat
// renamed itself mid-way to "What's 18% GST…", and its old Notepad approval cards took that title).
import os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import type { Prepared } from '../src/host/system';
import { inbox } from '../src/shared/inbox';
import { bridgeTitle, cardChatTitle, EMPTY_STATE, reduce, type AppState, type BridgeItem, type ChatView } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { disposeCores, gitRepo, makeCore } from './helpers';

afterEach(disposeCores);
const signal = new AbortController().signal;

describe('a chat does not rename itself after its first title', () => {
  it('named after its first real request; a later request keeps it; a greeting first is replaced once', async () => {
    const core = makeCore(await gitRepo());
    const a = await core.createChat('demo');
    await core.send(a.id, 'Open Notepad and write my shopping list');
    expect(core.chat(a.id)!.title).toBe('Open Notepad and write my shopping');
    await core.send(a.id, "What's 18% GST on 2499 in Calculator?");
    expect(core.chat(a.id)!.title).toBe('Open Notepad and write my shopping');
    const b = await core.createChat('demo');
    await core.send(b.id, 'hi');
    expect(core.chat(b.id)!.title).toBe('hi');
    await core.send(b.id, 'Open Notepad and write my shopping list');
    expect(core.chat(b.id)!.title).toBe('Open Notepad and write my shopping');
    await core.send(b.id, 'Use Calculator to work out 18% GST on 2499');
    expect(core.chat(b.id)!.title).toBe('Open Notepad and write my shopping');
    // You rename it: that holds, and the conversation does not change it back.
    core.renameChat(b.id, 'Errands');
    await core.send(b.id, 'Find the weather in Pune please');
    expect(core.chat(b.id)!.title).toBe('Errands');
  });

  it('the agent\'s session title names an untitled chat once, never one that has its title', () => {
    const chat = { id: 'c', agent: 'claude' as const, label: 'Claude', title: 'New chat', cwd: '/w', createdAt: 0, busy: false, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 } as ChatView;
    let s = reduce(EMPTY_STATE, { t: 'created', chat });
    s = reduce(s, { t: 'update', chatId: 'c', update: { sessionUpdate: 'session_info_update', title: 'Shopping list in Notepad' } as never });
    expect(s.chats[0]).toMatchObject({ title: 'Shopping list in Notepad', titled: true });
    s = reduce(s, { t: 'update', chatId: 'c', update: { sessionUpdate: 'session_info_update', title: "What's 18% GST" } as never });
    expect(s.chats[0].title).toBe('Shopping list in Notepad');
    s = reduce(s, { t: 'title', chatId: 'c', title: 'Mine', pinned: true });
    expect(s.chats[0].title).toBe('Mine');
  });

  it('a title an agent made of FriedLiver\'s own words before the message is not taken', () => {
    const chat = { id: 'c', agent: 'codex' as const, label: 'Codex', title: 'Open cricket match', cwd: '/w', createdAt: 0, busy: false, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 } as ChatView;
    const s = reduce(reduce(EMPTY_STATE, { t: 'created', chat }), { t: 'update', chatId: 'c', update: { sessionUpdate: 'session_info_update', title: "<friedliver-project-map> FriedLiver's index of this project" } as never });
    expect(s.chats[0].title).toBe('Open cricket match');
  });

  it('a request says which app it is about, and never stops at its "in"', () => {
    const chat = { id: 'c', title: 'Open cricket match' } as ChatView;
    const says = (tool: string, system: string) => bridgeTitle({ chats: [chat] }, chat, { kind: 'bridge', requestId: 'b', tool, target: { system }, text: '', state: 'allowed' } as BridgeItem, true);
    expect(says('system_ui_read', 'Google Chrome')).toBe('Wants to see what is on screen in Google Chrome');
    expect(says('system_ui_act', 'Google Chrome')).toBe('Wants to use Google Chrome');
    expect(says('system_window', 'Google Chrome')).toBe('Wants to arrange the window of Google Chrome');
    expect(says('system_ui_read', '')).toBe('Wants to see what is on screen');
    expect(says('system_ui_act', '')).toBe('Wants to use an app');
  });
});

describe('cards keep the title they were made under', () => {
  it('stored on the card when it is made; its notification, the inbox and the card read it, not the chat\'s new title', async () => {
    const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: 'Shopping list in Notepad', cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0, approval: 'ask' as const };
    let state: AppState = reduce(reduce(EMPTY_STATE, { t: 'created', chat }), { t: 'items', chatId: chat.id, items: [{ kind: 'user', text: 'Open Notepad and write my shopping list', images: [] }] });
    const notified: string[] = [];
    let n = 0;
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    const prepared: Prepared = { tool: 'system_ui_type', target: 'app:notepad', text: 'Type “milk”', summary: 'Type', risk: 'none', run: async () => 'Typed.' };
    const host: ToolHost = {
      get state() {
        return state;
      },
      policy: () => 'ask',
      dispatch: (action) => void (state = reduce(state, action)),
      id: (prefix) => `${prefix}-${++n}`,
      notify: (x) => void notified.push(x.title),
      consultation: () => undefined,
      consult: async () => '',
      message: () => {},
      cancel: async () => {},
      system: { settings: () => ({ enabled: true, fullAutoAllowed: true, appControl: 'careful', whileIWork: 'pause', secondCheck: 'rules', tools }), prepare: async () => prepared, audit: () => {}, done: () => {} },
    };
    const requests = new BridgeRequests(host);
    const step = requests.call(chat.id, { tool: 'system_ui_type', app: 'notepad', text: 'milk' }, signal);
    step.catch(() => {});
    const card = () => state.chats[0].items.find((i): i is BridgeItem => i.kind === 'bridge')!;
    for (let i = 0; i < 50 && !card(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(card().chatTitle).toBe('Shopping list in Notepad');
    expect(notified[0]).toMatch(/^“Shopping list in Notepad” wants to/);
    // The chat is renamed (by the person) while the card waits.
    state = reduce(state, { t: 'title', chatId: chat.id, title: "What's 18% GST on 2499", pinned: true });
    const now = state.chats[0];
    expect(now.title).toBe("What's 18% GST on 2499");
    expect(bridgeTitle(state, now, card())).toMatch(/^“Shopping list in Notepad” wants to/);
    expect(cardChatTitle(card(), now)).toBe('Shopping list in Notepad');
    expect(inbox(state).entries.map((e) => cardChatTitle(e.item, now))).toEqual(['Shopping list in Notepad']);
    requests.answer(card().requestId, 'deny');
    await expect(step).rejects.toThrow();
  });
});
