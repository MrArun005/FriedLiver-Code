// Instant voice commands (shared/instant.ts): matched before the agent, run as one system_* call through the same
// approvals, falling back to the agent when they cannot be done that way.
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { VoiceRun, type VoiceCore } from '../src/host/voiceRun';
import { asksLess, instantCall, matchInstant, matchModeChange, refused, type ModeChange } from '../src/shared/instant';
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

describe('changing the mode by voice', () => {
  it('knows the phrases, said plainly or politely', () => {
    expect(matchModeChange('Use auto mode.')).toEqual({ kind: 'appControl', to: 'doit' });
    expect(matchModeChange('okay switch to automatic mode please')).toEqual({ kind: 'appControl', to: 'doit' });
    expect(matchModeChange('Be careful.')).toEqual({ kind: 'appControl', to: 'careful' });
    expect(matchModeChange('ask me first')).toEqual({ kind: 'appControl', to: 'careful' });
    expect(matchModeChange('Do it in front.')).toEqual({ kind: 'whileIWork', to: 'pause' });
    expect(matchModeChange('work in the foreground')).toEqual({ kind: 'whileIWork', to: 'pause' });
    expect(matchModeChange('do it in front of me')).toEqual({ kind: 'whileIWork', to: 'pause' });
    expect(matchModeChange('Do it in the background.')).toEqual({ kind: 'whileIWork', to: 'background' });
    expect(matchModeChange('in the background')).toEqual({ kind: 'whileIWork', to: 'background' });
    expect(matchModeChange('I just want to see it on the screen.')).toEqual({ kind: 'showMeHow', on: true });
    expect(matchModeChange('just show me')).toEqual({ kind: 'showMeHow', on: true });
    expect(matchModeChange('Stop showing me, do it yourself.')).toBeNull();
    expect(matchModeChange('do it yourself')).toEqual({ kind: 'showMeHow', on: false });
    expect(matchModeChange('stop showing me')).toEqual({ kind: 'showMeHow', on: false });
  });

  it('knows hands-free: one Allow for everything said', () => {
    for (const t of ['Allow always.', 'always allow', 'allow everything', 'Turn on hands-free.', 'hands free mode please', 'go hands free', 'Stop asking me.', 'no more asking', "don't ask me every time", 'do not ask me again']) {
      expect(matchModeChange(t), t).toEqual({ kind: 'handsFree' });
    }
    for (const t of ['allow always for the clipboard and then paste it', 'stop asking the server for updates', 'open the hands free settings in Teams', "don't ask me about the database"]) {
      expect(matchModeChange(t), t).toBeNull();
    }
    expect(asksLess({ kind: 'handsFree' }), 'it asks less: a click decides, never the voice').toBe(true);
  });

  it('leaves requests to the agent', () => {
    for (const t of ['Do it.', 'just do it', 'Hey Jarvis, do it', 'Open Notepad.', 'Do it in front of the file list.', 'show me the flights to Delhi', 'make it automatic', 'be careful with the database and run the migration', 'run the tests in the background and tell me when they pass']) {
      expect(matchModeChange(t), t).toBeNull();
    }
  });

  it('only switching to auto mode asks less, so only it waits for a click', () => {
    expect(asksLess({ kind: 'appControl', to: 'doit' })).toBe(true);
    for (const c of [{ kind: 'appControl', to: 'careful' }, { kind: 'whileIWork', to: 'pause' }, { kind: 'whileIWork', to: 'background' }, { kind: 'showMeHow', on: true }, { kind: 'showMeHow', on: false }] as const) {
      expect(asksLess(c), JSON.stringify(c)).toBe(false);
    }
  });

  it('goes to the editor, never to the agent, and what the editor says comes back', async () => {
    const { core, calls } = fakeCore(async () => 'x');
    const replies: VoiceOut[] = [];
    const changes: ModeChange[] = [];
    const run = new VoiceRun({ core, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), mode: async (c) => (changes.push(c), 'Working in front.') });
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'do it in front' });
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Do it in front.' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Do it in front of the file list.' });
    await run.idle();
    run.dispose();
    expect(changes).toEqual([{ kind: 'whileIWork', to: 'pause' }]);
    expect(replies[0]).toEqual({ type: 'said', agent: 'FriedLiver', text: 'Working in front.' });
    expect(calls).toEqual(['create "Do it in front of the file list."', 'send chat-1 Do it in front of the file list.']);
  });
});
