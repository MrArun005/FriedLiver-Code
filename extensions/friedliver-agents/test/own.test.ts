// What Maya does in FriedLiver itself with no model (shared/own.ts), in both voice paths.
import { describe, expect, it, vi } from 'vitest';
import { OWN_COMMANDS, pickChoice, signInRest } from '../src/shared/ownSettings';
import { parseAccountsMessage } from '../src/shared/accounts';
import { matchOwn, type Own } from '../src/shared/own';
import { MayaSession } from '../src/host/mayaSession';
import { VoiceRun, type VoiceCore } from '../src/host/voiceRun';
import type { AgentKey } from '../src/shared/model';
import { DEFAULT_VOICE_TIMING, type VoiceOut } from '../src/shared/voice';

describe('what is asked of FriedLiver itself', () => {
  it('knows an agent chosen, however it is said', () => {
    for (const t of ['use claude', 'Use Claude.', 'Maya, use Claude', 'no, use claude instead of codex', 'switch to Claude', 'please switch back to claude', 'go with claude from now on', 'I said use claude', 'use Claude not Codex', 'always use Claude Code'])
      expect(matchOwn(t), t).toEqual({ do: 'agent', agent: 'claude' });
    expect(matchOwn('use chat gpt')).toEqual({ do: 'agent', agent: 'codex' });
    expect(matchOwn('Use Claude to open YouTube.')).toEqual({ do: 'agent', agent: 'claude', rest: 'open YouTube.' });
    expect(matchOwn('use claude and find me a flight to Delhi')).toEqual({ do: 'agent', agent: 'claude', rest: 'find me a flight to Delhi' });
    expect(matchOwn('Find me a flight to Delhi using Claude')).toEqual({ do: 'agent', agent: 'claude', rest: 'Find me a flight to Delhi' });
  });

  it('leaves alone what only mentions an agent', () => {
    for (const t of ['open Claude', 'what is Claude', 'make an app using Gemini', 'use Chrome', 'switch to Slack', 'tell Codex to stop', 'use claude.ai', 'write to Claude Dupont'])
      expect(matchOwn(t, 'FriedLiver'), t).toBeNull();
  });

  it('shows its own places at once when it is in front or named, and leaves the same words to other apps', () => {
    const cases: [string, Own][] = [
      ['Open settings.', { do: 'settings', section: 'general' }],
      ['new task', { do: 'show', what: 'home' }],
      ['go back to the starting screen', { do: 'show', what: 'home' }],
      ['show me all tasks', { do: 'show', what: 'tasks' }],
      ['dark mode please', { do: 'theme', to: 'dark' }],
      ['switch to light mode', { do: 'theme', to: 'light' }],
      ['hide the sidebar', { do: 'show', what: 'sidebar' }],
      ['full screen', { do: 'show', what: 'fullScreen' }],
      ['zoom in', { do: 'show', what: 'zoomIn' }],
      ['archive this chat', { do: 'archive' }],
    ];
    for (const [t, own] of cases) {
      expect(matchOwn(t, 'FriedLiver'), t).toEqual(own);
      expect(matchOwn(t, 'Safari'), t).toBeNull();
      expect(matchOwn(t), t).toBeNull();
    }
    expect(matchOwn('open settings in FriedLiver', 'Safari')).toEqual({ do: 'settings', section: 'general' });
    expect(matchOwn('open fried liver settings', 'Safari')).toEqual({ do: 'settings', section: 'general' });
    expect(matchOwn('agent view', 'Safari')).toEqual({ do: 'show', what: 'agentView' });
    expect(matchOwn('stop all agents')).toEqual({ do: 'stopAgents' });
  });

  it('never decides anything, nor takes a request that goes on', () => {
    for (const t of ['accept all edits', 'reject the changes', 'allow it', 'delete this chat', 'settings of the printer are wrong, fix them', 'open system settings', 'search for red shoes', 'open the terminal and run the tests', 'stop'])
      expect(matchOwn(t, 'FriedLiver'), t).toBeNull();
  });
});

const settle = () => new Promise((r) => setTimeout(r, 5));

describe('Maya with the agent the person chose', () => {
  it('her own chat: a new one with that agent, no Codex sign-in asked, and the request goes there', async () => {
    let agent = 'codex';
    const replies: VoiceOut[] = [];
    const made: string[] = [];
    const sent: string[] = [];
    const session = new MayaSession({
      signedIn: async () => true, enabled: () => true, agent: () => agent,
      own: async (own) => { if (own.do === 'agent') agent = own.agent; return { said: 'Claude it is, from now on.' }; },
      create: async () => { made.push(agent); return `${agent}-${made.length}`; },
      available: () => true, send: async (id) => { sent.push(id); }, follow: async () => ({ done: Promise.resolve(), into: 'turn' as const }),
      cancel: async () => {}, waiting: () => false, last: () => 'Checked.', reply: (r) => { replies.push(r); },
    });
    await session.take('What is a noun?');
    await vi.waitFor(() => expect(session.busy).toBe(false));
    await session.take('use claude');
    expect(replies.at(-1)).toMatchObject({ type: 'said', text: 'Claude it is, from now on.' });
    expect(sent).toHaveLength(1);
    await session.take('What is a verb?');
    await vi.waitFor(() => expect(session.busy).toBe(false));
    await session.take('use codex to explain adverbs');
    await vi.waitFor(() => expect(session.busy).toBe(false));
    expect(made).toEqual(['codex', 'claude', 'codex']);
    expect(sent).toEqual(['codex-1', 'claude-2', 'codex-3']);
  });

  function voice(front?: string) {
    let agent: AgentKey = 'codex';
    let n = 0;
    const calls: string[] = [];
    const chats = new Map<string, { busy: boolean; label: string; agent: AgentKey }>();
    const core = {
      async createChat(a: AgentKey) { const id = `${a}-${++n}`; chats.set(id, { busy: false, label: a, agent: a }); return { id, label: a }; },
      chat: (id: string) => chats.get(id),
      async send(id: string, text: string) { calls.push(`${id}: ${text}`); },
      async followUp(id: string, text: string) { calls.push(`${id}+ ${text}`); return { into: 'next' as const, done: Promise.resolve() }; },
      async cancel(id: string) { calls.push(`cancel ${id}`); chats.get(id)!.busy = false; },
      clearQueue: () => {},
    } as unknown as VoiceCore;
    const own = vi.fn(async (o: Own) => { if (o.do === 'agent') agent = o.agent; return o.do === 'account' ? { said: 'Signing in.', then: signInRest('Antigravity') } : { said: 'ok' }; });
    const run = new VoiceRun({ core, agent: () => agent, chosen: () => agent, own, timing: { ...DEFAULT_VOICE_TIMING, unfinishedMs: 0, continueMs: 0 }, show: () => {}, reply: () => {} });
    let u = 0;
    const say = async (text: string) => { await run.take({ type: 'final', utterance: `u${++u}`, seq: 0, text, ...(front ? { front } : {}) }); await settle(); };
    return { say, calls, chats, own };
  }

  it('the voice chat: "use Claude" sticks, and the next request is never the old agent\'s', async () => {
    const { say, calls } = voice();
    await say('Find the cheapest flight to Delhi.');
    await say('Use Claude.');
    await say('Find a hotel near the airport there.');
    await say('Use Codex to compare the prices of both.');
    expect(calls).toEqual(['codex-1: Find the cheapest flight to Delhi.', 'claude-2: Find a hotel near the airport there.', 'codex-3: compare the prices of both.']);
  });

  it('a sign-in: started by FriedLiver, and the browser part goes to her as a request', async () => {
    const { say, calls } = voice();
    await say('Sign Google Antigravity in.');
    expect(calls).toEqual([`codex-1: ${signInRest('Antigravity')}`]);
  });

  it('also while the old agent still works: it goes on, and a stop still stops it', async () => {
    const { say, calls, chats } = voice();
    await say('Find the cheapest flight to Delhi.');
    chats.get('codex-1')!.busy = true;
    await say('Use Claude.');
    await say('Find a hotel near the airport there.');
    expect(calls.at(-1)).toBe('claude-2: Find a hotel near the airport there.');
    await say('Stop.');
    expect(calls).toContain('cancel codex-1');
  });

  it('a place in FriedLiver opens without any agent', async () => {
    const { say, calls, own } = voice('FriedLiver');
    await say('Open settings.');
    expect(own).toHaveBeenCalledWith({ do: 'settings', section: 'general' });
    expect(calls).toEqual([]);
  });
});

describe('every setting by its words', () => {
  const own = (t: string) => matchOwn(t, 'FriedLiver');
  const send = (t: string) => { const o = own(t); return o?.do === 'set' ? o.send : o; };

  it('switches, choices and buttons are the messages the page itself sends', () => {
    const said: [string, unknown[]][] = [
      ['turn off notifications', [{ type: 'setPlain', key: 'notify.finished', value: false }, { type: 'setPlain', key: 'notify.decisions', value: false }]],
      ['Tell me when a task is done', [{ type: 'setPlain', key: 'notify.finished', value: true }]],
      ["don't tell me when a task is done", [{ type: 'setPlain', key: 'notify.finished', value: false }]],
      ['turn notifications back on', [{ type: 'setPlain', key: 'notify.finished', value: true }, { type: 'setPlain', key: 'notify.decisions', value: true }]],
      ['turn hands-free off again', [{ type: 'setSystem', key: 'handsFree', value: false }]],
      ['turn app control off', [{ type: 'setSystem', key: 'enabled', value: false }]],
      ['turn off hands-free', [{ type: 'setSystem', key: 'handsFree', value: false }]],
      ['text size 15', [{ type: 'setPlain', key: 'chat.fontSize', value: 15 }]],
      ['open links in my browser', [{ type: 'setLinks', mode: 'external' }]],
      ['let new chats ask first', [{ type: 'setPlain', key: 'approvals.default', value: 'ask' }]],
      ['turn on official docs first', [{ type: 'setResearch', change: { key: 'preferOfficialDocs', value: true } }]],
      ['at most 5 pages per question', [{ type: 'setResearch', change: { key: 'maxPages', value: 5 } }]],
      ['set my spending limit', [{ type: 'run', what: 'spendLimit' }]],
      ['connect my phone', [{ type: 'run', what: 'phone' }]],
      ['clear history', [{ type: 'clearHistory' }]],
      ['turn off screenshot the whole screen', [{ type: 'setSystem', key: 'system_screen', value: false }]],
    ];
    for (const [t, want] of said) {
      expect(send(t), t).toEqual(want);
      for (const m of want) expect(parseAccountsMessage(m, ['claude']), t).toEqual(m);
    }
    expect(own('text size 40')).toBeNull();
    // In another app they are that app's, unless FriedLiver is named.
    expect(matchOwn('turn off notifications', 'Slack')).toBeNull();
    expect(matchOwn('turn off notifications in FriedLiver', 'Slack')).toMatchObject({ do: 'set' });
  });

  it('every command the model is told of is understood, as it stands', () => {
    const none = OWN_COMMANDS.filter((c) => !own(c.replace(/<(?:name|level)>/, 'high')));
    expect(none).toEqual([]);
  });

  it("an agent's model and effort, by the name it offers", () => {
    expect(own("set Claude's model to Opus")).toEqual({ do: 'default', agent: 'claude', key: 'model', value: 'opus' });
    for (const s of ['change your model to Sonnet', 'use sonnet', 'switch to sonnet', 'use sonnet from now on', 'change the model to sonnet please']) expect(own(s), s).toEqual({ do: 'default', key: 'model', value: 'sonnet' });
    expect(own('set codex effort to high')).toEqual({ do: 'default', agent: 'codex', key: 'thought_level', value: 'high' });
    const models = [{ value: 'default', name: 'Default' }, { value: 'opus[1m]', name: 'Opus 5' }, { value: 'sonnet', name: 'Sonnet 5' }];
    expect(pickChoice(models, 'opus')?.value).toBe('opus[1m]');
    expect(pickChoice(models, 'sonnet 5')?.value).toBe('sonnet');
    expect(pickChoice(models, 'gemini')).toBeUndefined();
  });

  it('signing in and out, wherever it is said', () => {
    for (const t of ['Sign in to Antigravity', 'sign Google Antigravity in', 'log in to Google Antigravity please', 'Maya, sign me in to antigravity']) expect(matchOwn(t, 'Finder'), t).toEqual({ do: 'account', what: 'signIn', agent: 'antigravity' });
    expect(matchOwn('login to claude')).toEqual({ do: 'account', what: 'signIn', agent: 'claude' });
    expect(matchOwn('sign out of codex')).toEqual({ do: 'account', what: 'signOut', agent: 'codex' });
    expect(matchOwn('am I signed in to codex?')).toEqual({ do: 'account', what: 'check', agent: 'codex' });
    // The app or the site, and the agent's own program in front: Maya's, on screen.
    for (const t of ['login to the claude app', 'sign in to claude.com', 'sign in to GitHub', 'sign in to Gmail']) expect(matchOwn(t), t).toBeNull();
    expect(matchOwn('sign in to Claude', 'Claude')).toBeNull();
    // What she then does in the browser was asked for: Allow there is not "you didn't ask for this".
    expect(matchOwn(signInRest('Antigravity'))).toBeNull();
  });
});
