import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CompanionFeedFile, companionFeedPath } from '../src/host/companionFeed';
import { COMPANION_FEED_MAX_CHATS, cardAsk, companionFeed, sameFeed } from '../src/shared/companionFeed';
import { STOPPED_TEXT, stateLine, taskState, type AppState, type ChatView, type Item } from '../src/shared/model';

function chat(id: string, over: Partial<ChatView> = {}): ChatView {
  return { id, agent: 'claude', label: 'Claude', title: `Task ${id}`, cwd: '/w', createdAt: 1, busy: false, changedFiles: 0, items: [], turns: 1, ...over } as ChatView;
}
const command: Item = { kind: 'command', commandId: 'c1', commandLine: 'npm test', cwd: '/w', outside: false, state: 'awaiting', output: '' };

describe('the Companion feed', () => {
  it('says which chats work, wait or are done, and leaves out the unused and the read-only', () => {
    const state = { chats: [chat('a', { busy: true }), chat('b', { turns: 0 }), chat('c'), chat('d', { readOnly: true, busy: true })] };
    const feed = companionFeed(state, 5, 42);
    expect(feed).toMatchObject({ version: 1, pid: 42, updatedAt: 5 });
    expect(feed.chats).toEqual([
      { id: 'a', title: 'Task a', agent: 'Claude', status: 'working', state: 'working' },
      { id: 'c', title: 'Task c', agent: 'Claude', status: 'done', state: 'done' },
    ]);
  });

  it('says of a done chat when its answer tells that something was not done', () => {
    const said = (text: string) => companionFeed({ chats: [chat('a', { items: [{ kind: 'agent', text } as Item] })] }, 1, 1).chats[0].undone;
    expect(said("I couldn't set the lamp.")).toBe(true);
    expect(said('Set the lamp to 40 %.')).toBeUndefined();
  });

  it('says what a waiting chat waits on, in one line', () => {
    const feed = companionFeed({ chats: [chat('a', { busy: true, items: [command] }), chat('b', { busy: true })] }, 1, 1);
    expect(feed.chats[0]).toEqual({ id: 'a', title: 'Task a', agent: 'Claude', status: 'needs-you', state: 'waiting', ask: 'Run npm test · Task a' });
    expect(feed.chats[1].ask).toBeUndefined();
  });

  it('a card waiting in a voice chat says what it asks first, then which chat (the orb shows only the start)', () => {
    // A Linux run: the orb said "Claude needs you: “Open Notes. Type hel…" and never what was asked.
    const typeCard: Item = { kind: 'bridge', requestId: 'r1', tool: 'system_ui_type', target: { system: 'kate' }, text: 'hello', state: 'awaiting' };
    const voice = chat('v', { busy: true, title: 'Open Notes. Type hello. Then save it as todo.txt', items: [typeCard] });
    const feed = companionFeed({ chats: [voice] }, 1, 1);
    expect(feed.chats[0].ask).toBe('Wants to type in kate · Open Notes. Type hello. Then…');
    expect(cardAsk({ chats: [voice] }, voice)).toBe('Wants to type in kate');
    expect(cardAsk({ chats: [voice] }, chat('w', { busy: true }))).toBeUndefined();
  });

  it('carries titles as one short line and never the conversation', () => {
    const long = chat('a', { busy: true, title: `Fix\nthe\tlogin ${'x'.repeat(300)}`, items: [{ kind: 'agent', text: 'SECRET conversation text' } as Item] });
    const feed = companionFeed({ chats: [long] }, 1, 1);
    expect(feed.chats[0].title.startsWith('Fix the login x')).toBe(true);
    expect(feed.chats[0].title.length).toBe(120);
    expect(JSON.stringify(feed)).not.toContain('SECRET');
  });

  it('keeps the newest chats when there are very many', () => {
    const state = { chats: Array.from({ length: COMPANION_FEED_MAX_CHATS + 4 }, (_, i) => chat(`c${i}`, { busy: true })) };
    const feed = companionFeed(state, 1, 1);
    expect(feed.chats).toHaveLength(COMPANION_FEED_MAX_CHATS);
    expect(feed.chats.at(-1)?.id).toBe(`c${COMPANION_FEED_MAX_CHATS + 3}`);
  });

  it('is the same feed when only the clock moved', () => {
    const state = { chats: [chat('a', { busy: true })] };
    expect(sameFeed(companionFeed(state, 1, 1), companionFeed(state, 99, 1))).toBe(true);
    expect(sameFeed(companionFeed(state, 1, 1), companionFeed({ chats: [chat('a')] }, 1, 1))).toBe(false);
    expect(sameFeed(undefined, companionFeed(state, 1, 1))).toBe(false);
  });

  it('keeps queued, paused, stopped and failed tasks apart from working and done ones', () => {
    const stopped: Item = { kind: 'notice', tone: 'info', text: STOPPED_TEXT };
    const failed: Item = { kind: 'notice', tone: 'error', text: 'Claude could not start' };
    const state = {
      chats: [
        chat('queued', { busy: true, screenWait: 'Waiting for the screen (Codex is using it)' }),
        chat('paused', { busy: true }),
        chat('working', { busy: true }),
        chat('stopped', { items: [stopped] }),
        chat('failed', { items: [failed] }),
        chat('done'),
      ],
    };
    const states = (ctx = {}) => companionFeed(state, 1, 1, ctx).chats.map((c) => [c.id, c.state, c.status]);
    expect(states({ halted: 'Stopped by the person (Esc twice).', screenChat: 'paused' })).toEqual([
      ['queued', 'queued', 'working'],
      ['paused', 'paused', 'working'],
      ['working', 'working', 'working'],
      ['stopped', 'stopped', 'done'],
      ['failed', 'failed', 'error'],
      ['done', 'done', 'done'],
    ]);
    // Nothing halted: the chat that held the screen works on.
    expect(states({ screenChat: 'paused' })[1]).toEqual(['paused', 'working', 'working']);
  });

  it('says what a working like-a-person task does on screen, from its look-up notes, and nothing for others', () => {
    const notes = (...done: string[]) => done.map((d, i) => ({ done: d, evidence: 'seen', at: i }));
    const looking = chat('a', { busy: true, likeAPerson: true, progress: notes('Opened Excel', 'Looking it up: support.microsoft.com') });
    const back = chat('b', { busy: true, likeAPerson: true, progress: notes('Looking it up: support.microsoft.com', 'Back to: freeze the top row') });
    const plain = chat('c', { busy: true, likeAPerson: true, progress: notes('Opened Excel') });
    const typed = chat('d', { busy: true, progress: notes('Looking it up: support.microsoft.com') });
    const finished = chat('e', { likeAPerson: true, progress: notes('Looking it up: support.microsoft.com') });
    const feed = companionFeed({ chats: [looking, back, plain, typed, finished] }, 1, 1);
    expect(feed.chats.map((c) => c.doing)).toEqual(['Looking it up in support.microsoft.com…', 'Back to freeze the top row', undefined, undefined, undefined]);
    // Only that line of the notes: never what showed it.
    expect(JSON.stringify(feed)).not.toContain('seen');
  });

  it('a task card says it is queued or stopped', () => {
    expect(stateLine(chat('q', { busy: true, screenWait: 'Waiting for the screen (Codex is using it)' })).text).toBe('Queued · Waiting for the screen (Codex is using it)');
    const stopped: Item = { kind: 'notice', tone: 'info', text: STOPPED_TEXT };
    expect(stateLine(chat('s', { items: [stopped] })).text).toBe('Stopped');
    expect(stateLine(chat('s', { items: [stopped], queue: [{ id: 'm', text: 'next' } as never, { id: 'n', text: 'more' } as never] })).text).toBe('Stopped · 2 messages waiting');
    expect(taskState(chat('n', { turns: 0 }))).toBeUndefined();
  });});

describe('the Companion feed file', () => {
  it('is written for you alone, rewritten only when something changed, removed when sharing is off or the editor closes', async () => {
    const home = await mkdtemp(path.join(os.tmpdir(), 'feed-'));
    const file = companionFeedPath(home, 7);
    expect(file).toBe(path.join(home, '.friedliver', 'companion', 'feed-7.json'));
    let state: AppState = { chats: [chat('a', { busy: true })], images: [], links: [] };
    let on = true;
    const feed = new CompanionFeedFile(() => state, () => on, undefined, file, 1);
    await feed.flush();
    const first = JSON.parse(await readFile(file, 'utf8'));
    expect(first.chats[0]).toMatchObject({ id: 'a', status: 'working' });
    if (process.platform !== 'win32') {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    }
    expect(await readdir(path.dirname(file))).toEqual(['feed-7.json']); // no half-written file left beside it

    await feed.flush();
    expect(JSON.parse(await readFile(file, 'utf8')).updatedAt).toBe(first.updatedAt); // nothing new: not rewritten

    state = { ...state, chats: [chat('a')] };
    await feed.flush();
    expect(JSON.parse(await readFile(file, 'utf8')).chats[0].status).toBe('done');

    on = false;
    await feed.flush();
    await expect(stat(file)).rejects.toThrow();
    on = true;
    await feed.flush();
    await feed.dispose();
    await expect(stat(file)).rejects.toThrow();
    await rm(home, { recursive: true, force: true });
  });
});
