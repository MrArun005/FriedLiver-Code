// What a chat's first request brings along, so that its agent's first answer can be the first step: the main app tools
// without a search for them (Claude), and the names of the apps, which nearly every task in an app asked for first.
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handle, IN_FRONT, TOOLS } from '../src/bridge/mcp';
import { appsNote } from '../src/host/core';
import type { SystemHost } from '../src/host/bridgeRequests';
import { lastReply } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { disposeCores, gitRepo, makeCore } from './helpers';

afterEach(disposeCores);

const listed = (...how: [boolean, string[], boolean?]) => (handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, ...how) as unknown as { reply: { result: { tools: { name: string; _meta?: unknown }[] } } }).reply.result.tools;

describe('the app tools, there from the start', () => {
  it('marks the main ones in a chat that works in apps, and changes nothing else of the list', () => {
    const first = listed(false, [], true).filter((t) => t._meta);
    expect(first.map((t) => t.name).sort()).toEqual(['browser_click', 'browser_snapshot', 'browser_type', 'system_apps', 'system_document', 'system_files', 'system_focus', 'system_open', 'system_screenshot_window', 'system_table', 'system_ui_act', 'system_ui_keys', 'system_ui_plan', 'system_ui_point', 'system_ui_read', 'system_ui_save', 'system_ui_type', 'system_window']);
    for (const t of first) expect(t._meta).toEqual({ 'anthropic/alwaysLoad': true });
    expect(listed(false, [], true).map(({ _meta, ...t }) => t)).toEqual(TOOLS);
  });

  it('not in other chats, not for an external client, and never one that is turned off', () => {
    expect(listed(false, []).some((t) => t._meta)).toBe(false);
    expect(listed(true, [], true).some((t) => t._meta)).toBe(false);
    expect(listed(false, ['system_open'], true).map((t) => t.name)).not.toContain('system_open');
  });
});

it("brings the person's Blender link into a chat voice began, and into no other", async () => {
  const claudeConfig = path.join(await mkdtemp(path.join(os.tmpdir(), 'flx-')), '.claude.json');
  await writeFile(claudeConfig, JSON.stringify({ mcpServers: { blender: { command: 'uvx', args: ['blender-mcp'] }, other: { command: 'x' } } }));
  const core = makeCore(await gitRepo(), { bridgeScript: '/nonexistent/bridge.js', claudeConfig, policy: () => 'allow' } as never);
  const names = async (o?: object) => {
    const { id } = await core.createChat('claude', o as never);
    await core.send(id, 'hello');
    return (await (core as unknown as { serversFor(id: string, http: boolean): Promise<{ name: string }[]> }).serversFor(id, false)).map((s) => s.name);
  };
  expect(await names({ likeAPerson: true })).toEqual(['friedliver', 'blender']);
  expect(await names()).toEqual(['friedliver']);
  expect(await names({ readOnly: true })).toEqual([]);
});

describe('the names of the apps, with the first request', () => {
  const APPS = JSON.stringify({ installed: ['Kate', 'Mousepad'], running: ['Mousepad'], windows: [{ id: 3, app: 'Mousepad', pid: 9, title: 'My diagnosis.txt' }] });

  it('are names only: no title of a window, and cut where there are very many', () => {
    const note = appsNote(APPS);
    expect(note).toContain('Installed: ["Kate","Mousepad"]');
    expect(note).toContain('Running: ["Mousepad"]');
    expect(note).not.toContain('diagnosis');
    const many = appsNote(JSON.stringify({ installed: Array.from({ length: 2000 }, (_, i) => `Application ${i}`), running: [] }));
    expect(many.length).toBeLessThan(4800);
    expect(many).toMatch(/and \d+ more \(system_apps lists all\)/);
  });

  const setup = async (over: { appControl?: string; enabled?: boolean; off?: boolean; slow?: boolean; policy?: 'off' | 'allow' } = {}) => {
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, !(over.off && t === 'system_apps')])) as Record<SystemTool, boolean>;
    const asked: string[] = [];
    const cards: string[] = [];
    const system = {
      settings: () => ({ enabled: over.enabled ?? true, fullAutoAllowed: false, appControl: over.appControl ?? 'doit', tools }),
      prepare: async (call: { tool: string }) => {
        asked.push(call.tool);
        return { target: '', text: 'List apps and windows', summary: 'List apps and windows', once: false, run: async () => (over.slow ? await new Promise<string>((r) => setTimeout(() => r(APPS), 700)) : APPS) };
      },
      audit: () => {},
      done: () => {},
    } as unknown as SystemHost;
    const core = makeCore(await gitRepo(), { system, bridgeScript: '/nonexistent/bridge.js', policy: () => over.policy ?? 'allow', ui: { showReview: () => {}, closeReview: () => {}, askBridge: (a: { title: string }) => cards.push(a.title) } } as never);
    const say = async (id: string, text: string) => {
      await core.send(id, text);
      return lastReply(core.chat(id)!);
    };
    return { core, asked, cards, say };
  };

  it('go with the first request of a chat voice began, on Do it, once, and each chat hears them for itself', async () => {
    const { core, asked, cards, say } = await setup();
    const a = await core.createChat('claude', { likeAPerson: true });
    expect(await say(a.id, 'open kate')).toContain('Installed: ["Kate","Mousepad"]');
    expect(await say(a.id, 'and close it')).not.toContain('Installed:');
    expect(asked).toEqual(['system_apps']);
    const b = await core.createChat('claude', { likeAPerson: true });
    const said = await say(b.id, 'hello there');
    expect(said).toContain('Installed:');
    expect(said).not.toContain('open kate');
    expect(asked).toEqual(['system_apps', 'system_apps']);
    expect(cards).toEqual([]);
  });

  it("the person's words stand apart from what FriedLiver adds to them", async () => {
    const { core } = await setup();
    const chat = await core.createChat('claude', { likeAPerson: true });
    await core.send(chat.id, 'change my nickname to Rocky', [], { context: 'The window in front says: Hello' });
    expect(lastReply(core.chat(chat.id)!)).toMatch(/Hello\s*\n\nWhat the person asks now:\nchange my nickname to Rocky/);
  });

  it('a document is made in one go for what was spoken to Maya, in front of the person too', async () => {
    const { core } = await setup();
    const here = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...here, value: 'darwin' });
    const off = (id: string) => (core as unknown as { omittedTools(id: string): string[] }).omittedTools(id);
    (core as unknown as { inFront(): boolean }).inFront = () => true;
    try {
      const maya = off((await core.createChat('claude', { likeAPerson: true })).id);
      expect(maya).not.toContain('system_document');
      expect(maya).not.toContain(IN_FRONT);
      expect(off((await core.createChat('claude')).id)).toContain(IN_FRONT);
    } finally {
      Object.defineProperty(process, 'platform', here);
    }
  });

  it('do not go with a chat that was typed: it may be about code alone', async () => {
    const { core, asked, cards, say } = await setup();
    const chat = await core.createChat('claude');
    expect(await say(chat.id, 'open kate')).not.toContain('Installed:');
    expect([asked, cards]).toEqual([[], []]);
  });

  it('are left out, and nothing is asked, where listing apps would ask, is off, or the chat only answers', async () => {
    for (const over of [{ appControl: 'careful' }, { appControl: 'readOnly' }, { enabled: false }, { off: true }, { policy: 'off' as const }]) {
      const { core, asked, cards, say } = await setup(over);
      const chat = await core.createChat('claude', { likeAPerson: true });
      expect(await say(chat.id, 'open kate'), JSON.stringify(over)).not.toContain('Installed:');
      expect([asked, cards], JSON.stringify(over)).toEqual([[], []]);
    }
    const { core, asked, say } = await setup();
    const ro = await core.createChat('claude', { readOnly: true });
    expect(await say(ro.id, 'open kate')).not.toContain('Installed:');
    expect(asked).toEqual([]);
  });

  it('hold a request up for less than half a second, and a late list is no failed step in the chat', async () => {
    const { core, say } = await setup({ slow: true });
    const chat = await core.createChat('claude', { likeAPerson: true });
    expect(await say(chat.id, 'open kate')).not.toContain('Installed:');
    await new Promise((r) => setTimeout(r, 800));
    expect(core.chat(chat.id)!.items.filter((i) => i.kind === 'bridge').map((i) => (i as { state: string }).state)).toEqual(['allowed']);
  });
});

describe('office documents, in the words a session starts with', () => {
  const said = (omit: string[]) => (handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, false, omit, true) as unknown as { reply: { result: { instructions: string } } }).reply.result.instructions;
  it('are changed directly in the background and in the window in front, and left out without the tool', () => {
    expect(said([])).toMatch(/changed and exported with system_document/);
    expect(said([IN_FRONT])).toMatch(/changed in the window of its app/);
    expect(said([IN_FRONT])).not.toMatch(/changed and exported with system_document/);
    expect(said(['system_document'])).not.toContain('system_document');
  });
});
