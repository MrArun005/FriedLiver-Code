// Instant voice commands (shared/instant.ts): matched before the agent, run as one system_* call through the same
// approvals, falling back to the agent when they cannot be done that way.
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { VoiceRun, type VoiceCore } from '../src/host/voiceRun';
import { instantCall, matchInstant, refused } from '../src/shared/instant';
import { parseKeys } from '../src/shared/system';
import { parseVoiceMessage, type VoiceOut } from '../src/shared/voice';

describe('the instant grammar', () => {
  it('knows the short commands, said plainly or politely', () => {
    expect(matchInstant('Scroll down.')).toEqual({ kind: 'scroll', dir: 'down', little: false });
    expect(matchInstant('scroll up a little please')).toEqual({ kind: 'scroll', dir: 'up', little: true });
    expect(matchInstant('Next tab.')).toEqual({ kind: 'tab', dir: 'next' });
    expect(matchInstant('go to the previous tab')).toEqual({ kind: 'tab', dir: 'previous' });
    expect(matchInstant('Again.')).toEqual({ kind: 'again' });
    expect(matchInstant('do that again')).toEqual({ kind: 'again' });
    expect(matchInstant('A little more.')).toEqual({ kind: 'more', little: true });
    expect(matchInstant('Open Notepad.')).toEqual({ kind: 'open', app: 'Notepad' });
    expect(matchInstant('okay, open visual studio code')).toEqual({ kind: 'open', app: 'Visual Studio Code' });
  });

  it('leaves everything else to the agent', () => {
    for (const t of ['Make me a React counter app.', 'Open the settings in VS Code.', 'open it', 'open a new file', 'Open Notepad and type hello.', 'scroll down to the comments and summarize them', 'stop', 'next', '']) {
      expect(matchInstant(t), t).toBeNull();
    }
  });

  it('becomes one call in the app in front; again and more repeat the last', () => {
    expect(instantCall({ kind: 'scroll', dir: 'down', little: false }, 'chrome')?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'pagedown' });
    expect(instantCall({ kind: 'scroll', dir: 'up', little: true }, 'chrome')?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'up' });
    expect(instantCall({ kind: 'tab', dir: 'previous' }, 'msedge')?.call).toEqual({ tool: 'system_ui_keys', app: 'msedge', keys: 'ctrl+shift+tab' });
    expect(instantCall({ kind: 'open', app: 'Notepad' }, undefined)?.call).toEqual({ tool: 'system_open', app: 'Notepad' });
    expect(instantCall({ kind: 'scroll', dir: 'down', little: false }, undefined), 'no app in front: the agent').toBeUndefined();
    const last = { kind: 'scroll', dir: 'down', little: false } as const;
    expect(instantCall({ kind: 'again' }, 'chrome', last)?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'pagedown' });
    expect(instantCall({ kind: 'more', little: true }, 'chrome', last)?.call).toEqual({ tool: 'system_ui_keys', app: 'chrome', keys: 'down' });
    expect(instantCall({ kind: 'again' }, 'chrome')).toBeUndefined();
    expect(instantCall({ kind: 'more', little: false }, 'chrome', { kind: 'tab', dir: 'next' })).toBeUndefined();
    // Every key it sends is one system_ui_keys accepts.
    for (const k of ['pagedown', 'pageup', 'up', 'down', 'ctrl+tab', 'ctrl+shift+tab']) expect(parseKeys(k), k).toBeDefined();
    expect(refused('The user did not allow this. Carry on without it.')).toBe(true);
    expect(refused('"chrome" isn\'t running.')).toBe(false);
  });

  it('reads the app in front from the Companion, checked', () => {
    const line = (o: object) => JSON.stringify({ v: 1, ...o });
    expect(parseVoiceMessage(line({ type: 'final', utterance: 'u1', seq: 0, text: 'scroll down', front: 'chrome' }))).toMatchObject({ front: 'chrome' });
    expect(parseVoiceMessage(line({ type: 'final', utterance: 'u1', seq: 0, text: 'scroll down', front: 'a;b"c' }))).not.toHaveProperty('front');
  });
});

function fakeCore(answer: (call: SystemCall) => Promise<string>) {
  const calls: string[] = [];
  const chats = new Map<string, { busy: boolean; label: string }>();
  let n = 0;
  const core: VoiceCore = {
    async createChat(_agent, options) {
      const id = `chat-${++n}`;
      chats.set(id, { busy: false, label: 'Claude' });
      calls.push(`create "${options?.title}"`);
      return { id, label: 'Claude' };
    },
    chat: (id) => chats.get(id),
    async send(id, text) {
      calls.push(`send ${id} ${text}`);
    },
    async followUp(id, text) {
      calls.push(`followUp ${id} ${text}`);
      return { into: 'next', done: Promise.resolve() };
    },
    async cancel() {},
    clearQueue() {},
    async bridgeCall(id, call) {
      calls.push(`${id} ${JSON.stringify(call)}`);
      return answer(call);
    },
  };
  return { core, calls };
}

describe('instant commands in the editor', () => {
  it('runs them with no agent turn, repeats them, and sends everything else to the agent', async () => {
    const { core, calls } = fakeCore(async (c) => (c.tool === 'system_ui_keys' ? `Pressed ${c.keys} in ${c.app}.` : 'Opened.'));
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m) });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'scroll down' });
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Scroll down.', front: 'chrome' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'A little more.', front: 'chrome' });
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Make the button blue.' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual([
      'create "Scroll down."',
      'chat-1 {"tool":"system_ui_keys","app":"chrome","keys":"pagedown"}',
      'chat-1 {"tool":"system_ui_keys","app":"chrome","keys":"down"}',
      'followUp chat-1 Make the button blue.',
    ]);
    expect(replies.slice(0, 2)).toEqual([
      { type: 'said', agent: 'FriedLiver', text: 'Pressed pagedown in chrome.' },
      { type: 'said', agent: 'FriedLiver', text: 'Pressed down in chrome.' },
    ]);
  });

  it('hands the words to the agent when the command cannot be done, but not when the person said no', async () => {
    const { core, calls } = fakeCore(async (c) => {
      if (c.tool === 'system_open') throw new Error('No app named "Fox Paint" is installed.');
      throw new Error('The user did not allow this. Carry on without it, or ask the user about it in your reply.');
    });
    const replies: VoiceOut[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m) });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Open Fox Paint.' });
    await run.idle();
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Next tab.', front: 'chrome' });
    await run.idle();
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Scroll down.' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual([
      'create "Open Fox Paint."',
      'chat-1 {"tool":"system_open","app":"Fox Paint"}',
      'followUp chat-1 Open Fox Paint.',
      'chat-1 {"tool":"system_ui_keys","app":"chrome","keys":"ctrl+tab"}',
      // No app in front: the agent.
      'followUp chat-1 Scroll down.',
    ]);
    expect(replies).toContainEqual({ type: 'error', message: 'The user did not allow this. Carry on without it, or ask the user about it in your reply.' });
  });

  it('is off without the system tools, and for a named agent', async () => {
    const { core, calls } = fakeCore(async () => 'x');
    const plain = { ...core, bridgeCall: undefined };
    const run = new VoiceRun({ core: plain, agent: () => 'claude', show: () => {}, reply: () => {} });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Scroll down.', front: 'chrome' });
    await run.idle();
    run.dispose();
    expect(calls).toEqual(['create "Scroll down."', 'send chat-1 Scroll down.']);
  });
});
