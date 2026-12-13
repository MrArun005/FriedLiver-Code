import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CompanionFeedFile, companionFeedPath } from '../src/host/companionFeed';
import { COMPANION_FEED_MAX_CHATS, companionFeed, sameFeed } from '../src/shared/companionFeed';
import type { AppState, ChatView, Item } from '../src/shared/model';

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
      { id: 'a', title: 'Task a', agent: 'Claude', status: 'working' },
      { id: 'c', title: 'Task c', agent: 'Claude', status: 'done' },
    ]);
  });

  it('says what a waiting chat waits on, in one line', () => {
    const feed = companionFeed({ chats: [chat('a', { busy: true, items: [command] }), chat('b', { busy: true })] }, 1, 1);
    expect(feed.chats[0]).toEqual({ id: 'a', title: 'Task a', agent: 'Claude', status: 'needs-you', ask: 'Run npm test' });
    expect(feed.chats[1].ask).toBeUndefined();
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
});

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
