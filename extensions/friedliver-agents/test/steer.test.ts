// A new instruction while the agent works (friedliver.agents.whileWorking), end to end with the Demo agent: it
// goes into the running turn at once where the agent takes that, "queue" keeps the old wait, images wait, a refused
// steer keeps the message's place, an app-control step's redirect still gets the words first, and an agent that
// can't take a message mid-turn gets Stop and send now: a clean cancel, then the message with what it was doing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentHub } from '@friedliver/main/agents/hub';
import { interruptedPreface, type AgentCore, type CoreOptions } from '../src/host/core';
import type { SystemHost } from '../src/host/bridgeRequests';
import { SYSTEM_TOOLS } from '../src/shared/system';
import { lastReply, type ChatView, type Item } from '../src/shared/model';
import { disposeCores, gitRepo, makeCore, waitFor } from './helpers';

afterEach(disposeCores);

function core(folder: string, over: Partial<CoreOptions> = {}) {
  const ended: string[] = [];
  const c = makeCore(folder, { ...over, ui: { showReview: () => {}, closeReview: () => {}, askCommand: () => {}, turnEnded: (t) => ended.push(`${t.agent}:${t.stopReason}`) } });
  return { c, ended };
}

const users = (chat: ChatView) => chat.items.filter((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user');
const said = (chat: ChatView) => chat.items.flatMap((i) => (i.kind === 'agent' ? [i.text] : []));
const hubOf = (c: AgentCore) => (c as unknown as { hub: AgentHub }).hub;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A Demo "wait" turn that is running (the agent has it once it says it waits), and its end. */
async function waiting(c: AgentCore, chatId: string): Promise<{ turn: Promise<void> }> {
  const turn = c.send(chatId, 'wait');
  await waitFor(() => c.chat(chatId)!.items.some((i) => i.kind === 'thought'));
  return { turn };
}

describe('a message sent while the agent works', () => {
  it('goes into the running turn at once where the agent takes that, shown as yours, sent while working', async () => {
    const dir = await gitRepo();
    const { c, ended } = core(dir);
    const chat = await c.createChat('demo');
    const { turn } = await waiting(c, chat.id);
    expect(c.chat(chat.id)!.session?.steering).toBe(true);
    // No click: the send itself resolves once the agent took it.
    await c.send(chat.id, 'look at the tests too');
    await turn;
    const view = c.chat(chat.id)!;
    // The Demo's reply in the same turn answers the new instruction: one turn, not a second one.
    expect(said(view)).toContain('Steered: look at the tests too');
    expect(ended).toEqual(['demo:end_turn']);
    expect(users(view).map((u) => [u.text, u.steered ?? false])).toEqual([
      ['wait', false],
      ['look at the tests too', true],
    ]);
    expect(view.queue).toBeUndefined();
  });

  it('keeps the old behaviour under "queue": the message waits until Send now', async () => {
    const dir = await gitRepo();
    const { c } = core(dir, { whileWorking: () => 'queue' });
    const chat = await c.createChat('demo');
    const { turn } = await waiting(c, chat.id);
    const second = c.send(chat.id, 'look at the tests too');
    await waitFor(() => c.chat(chat.id)!.queue?.length === 1);
    await pause(300);
    expect(c.chat(chat.id)!.queue).toHaveLength(1);
    expect(said(c.chat(chat.id)!)).toEqual([]);
    expect(c.chat(chat.id)!.busy).toBe(true);
    await c.sendNow(chat.id, c.chat(chat.id)!.queue![0].id);
    await second;
    await turn;
    expect(said(c.chat(chat.id)!)).toContain('Steered: look at the tests too');
  });

  it('holds a message with images for the end of the turn', async () => {
    const dir = await gitRepo();
    const { c } = core(dir);
    const chat = await c.createChat('demo');
    const { turn } = await waiting(c, chat.id);
    const steer = vi.spyOn(hubOf(c), 'steer');
    const second = c.send(chat.id, 'this screen', [{ name: 'shot.png', mimeType: 'image/png', data: 'iVBORw0KGgo=' }]);
    await waitFor(() => c.chat(chat.id)!.queue?.length === 1);
    await pause(300);
    expect(c.chat(chat.id)!.queue).toEqual([expect.objectContaining({ text: 'this screen', images: 1 })]);
    expect(steer).not.toHaveBeenCalled();
    // A text message after it keeps the order too: it doesn't jump the image.
    const third = c.send(chat.id, 'and then this');
    await waitFor(() => c.chat(chat.id)!.queue?.length === 2);
    await pause(200);
    expect(steer).not.toHaveBeenCalled();
    await c.cancel(chat.id);
    await turn;
    // After Stop they wait; Send on the first goes, and the text after it when that turn ends.
    await pause(200);
    expect(c.chat(chat.id)!.queue).toHaveLength(2);
    await c.sendNow(chat.id, c.chat(chat.id)!.queue![0].id);
    await second;
    await third;
    await waitFor(() => !c.chat(chat.id)!.busy && !c.chat(chat.id)!.queue);
    expect(said(c.chat(chat.id)!).join('\n')).toContain('this screen (+1 image)');
    expect(lastReply(c.chat(chat.id)!)).toBe('You said: and then this');
  });

  it('loses nothing when the agent does not take it: the message keeps its place and is sent later', async () => {
    const dir = await gitRepo();
    const { c } = core(dir);
    const chat = await c.createChat('demo');
    const { turn } = await waiting(c, chat.id);
    const hub = hubOf(c);
    // The agent says no (its turn still on its way), then the call fails outright.
    const steer = vi.spyOn(hub, 'steer').mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('gone'));
    const second = c.send(chat.id, 'first words');
    await waitFor(() => steer.mock.calls.length === 1);
    await pause(100);
    expect(c.chat(chat.id)!.queue?.map((q) => q.text)).toEqual(['first words']);
    const third = c.send(chat.id, 'second words');
    await waitFor(() => steer.mock.calls.length === 2);
    await pause(100);
    expect(c.chat(chat.id)!.queue?.map((q) => q.text)).toEqual(['first words', 'second words']);
    expect(users(c.chat(chat.id)!).map((u) => u.text)).toEqual(['wait']);
    steer.mockRestore();
    // Send now on the first: the running turn takes it. The second goes as the next turn, after this one.
    await c.sendNow(chat.id, c.chat(chat.id)!.queue![0].id);
    await second;
    await turn;
    await third;
    await waitFor(() => !c.chat(chat.id)!.busy);
    const view = c.chat(chat.id)!;
    expect(said(view)).toContain('Steered: first words');
    expect(lastReply(view)).toBe('You said: second words');
    expect(users(view).map((u) => [u.text, u.steered ?? false])).toEqual([
      ['wait', false],
      ['first words', true],
      ['second words', false],
    ]);
  });

  it('sends what the running turn did not take as the next turn, in the order typed', async () => {
    const dir = await gitRepo();
    const { c } = core(dir);
    const chat = await c.createChat('demo');
    const { turn } = await waiting(c, chat.id);
    // The Demo's "wait" takes one message and ends its turn: the second is refused and keeps its place.
    const a = c.send(chat.id, 'one');
    const b = c.send(chat.id, 'two');
    await Promise.all([turn, a, b]);
    await waitFor(() => !c.chat(chat.id)!.busy && !c.chat(chat.id)!.queue);
    const view = c.chat(chat.id)!;
    expect(said(view)).toContain('Steered: one');
    expect(lastReply(view)).toBe('You said: two');
    expect(users(view).map((u) => u.text)).toEqual(['wait', 'one', 'two']);
  });

  it('leaves the words for an app-control step\'s redirect while the step runs, and steers what it did not take after it', async () => {
    const dir = await gitRepo();
    let finish!: (err: Error) => void;
    const system: SystemHost = {
      settings: () => ({ enabled: true, fullAutoAllowed: false, tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as ReturnType<SystemHost['settings']>['tools'] }),
      // The step is under way until the test ends it.
      prepare: () => new Promise((_, reject) => (finish = reject)),
      audit: () => {},
      done: () => {},
    };
    const { c } = core(dir, { system });
    const chat = await c.createChat('demo');
    const { turn } = await waiting(c, chat.id);
    const step = c.bridgeCall(chat.id, { tool: 'system_open', app: 'Notes' }, new AbortController().signal);
    await waitFor(() => !!finish);
    const steer = vi.spyOn(hubOf(c), 'steer');
    const second = c.send(chat.id, 'use the other file instead');
    await waitFor(() => c.chat(chat.id)!.queue?.length === 1);
    await pause(200);
    expect(steer).not.toHaveBeenCalled();
    expect(c.redirectWaiting(chat.id)).toBe(true);
    // The step ends without taking them (system_open has no redirect): the words join the running turn then.
    finish(new Error('not opened'));
    await expect(step).rejects.toThrow('not opened');
    await second;
    await turn;
    expect(said(c.chat(chat.id)!)).toContain('Steered: use the other file instead');
  });
});

describe('"wait" and "stop" while an agent works', () => {
  /** A core whose app steps are counted as they begin. */
  async function acting() {
    const begun: string[] = [];
    const system: SystemHost = {
      settings: () => ({ enabled: true, fullAutoAllowed: false, tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as ReturnType<SystemHost['settings']>['tools'] }),
      prepare: async (call) => (begun.push(call.tool), Promise.reject(new Error('looked at'))),
      audit: () => {},
      done: () => {},
    };
    const { c } = core(await gitRepo(), { system });
    const chat = await c.createChat('demo');
    const { turn } = await waiting(c, chat.id);
    const step = (app: string) => c.bridgeCall(chat.id, { tool: 'system_open', app }, new AbortController().signal).then(() => 'done', (e: Error) => e.message);
    return { c, id: chat.id, turn, begun, step };
  }

  it('a step asked for while held does not even begin until "go on"; one held by a stop never does', async () => {
    const { c, id, turn, begun, step } = await acting();
    c.hold(true);
    const first = step('Notes');
    await pause(100);
    expect(begun).toEqual([]);
    c.hold(false);
    expect(await first).toBe('looked at');
    expect(begun).toHaveLength(1);
    c.hold(true);
    const second = step('Mail');
    c.hold(false, true);
    expect(await second).toContain('Stopped by the person');
    expect(begun).toHaveLength(1);
    await c.cancel(id);
    await turn;
  });

  it('after a stop, a step of the agent that has not ended yet is refused', async () => {
    const { c, id, turn, begun, step } = await acting();
    const ending = c.cancel(id);
    expect(c.chat(id)!.busy).toBe(true);
    expect(await step('Notes')).toContain('Stopped by the person');
    expect(begun).toEqual([]);
    await ending;
    await turn;
  });
});

describe('an agent that cannot take a message while it works', () => {
  it('builds the preface from what it was doing and the new words', () => {
    expect(interruptedPreface('wait', 'use the other file instead')).toBe(
      'You were interrupted while working on: wait. Your progress so far is above. New instruction from the person: use the other file instead. Carry on with this in mind.',
    );
    const long = interruptedPreface(`fix   the\nbug ${'x'.repeat(500)}`, 'stop.');
    expect(long).toMatch(/^You were interrupted while working on: fix the bug x+…\. Your progress so far is above\. New instruction from the person: stop\. Carry on with this in mind\.$/);
    expect(long.length).toBeLessThan(450);
    expect(interruptedPreface('', 'go on')).toContain('working on: your last task.');
  });

  it('queues by default, and Stop and send now cancels the turn, then sends the message with the preface', async () => {
    const dir = await gitRepo();
    process.env.FAKE_AGENT_STEERING = '0';
    try {
      const { c, ended } = core(dir);
      const chat = await c.createChat('demo');
      const { turn } = await waiting(c, chat.id);
      expect(c.chat(chat.id)!.session?.steering).toBeFalsy();
      const steer = vi.spyOn(hubOf(c), 'steer');
      const cancel = vi.spyOn(hubOf(c), 'cancel');
      const prompt = vi.spyOn(hubOf(c), 'prompt');
      const second = c.send(chat.id, 'use the other file instead');
      await waitFor(() => c.chat(chat.id)!.queue?.length === 1);
      // No surprise cancels: it waits on its card.
      await pause(300);
      expect(c.chat(chat.id)!.busy).toBe(true);
      expect(steer).not.toHaveBeenCalled();
      expect(cancel).not.toHaveBeenCalled();
      await c.stopAndSend(chat.id, c.chat(chat.id)!.queue![0].id);
      await turn;
      await second;
      const view = c.chat(chat.id)!;
      // The cancel came first, the old turn ended as stopped, then one new turn with the preface.
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(prompt).toHaveBeenCalledTimes(1);
      expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(prompt.mock.invocationCallOrder[0]);
      expect(ended).toEqual(['demo:cancelled', 'demo:end_turn']);
      const preface = interruptedPreface('wait', 'use the other file instead');
      const sent = prompt.mock.calls[0][1].flatMap((b) => (b.type === 'text' ? [b.text] : []));
      expect(sent.at(-1)).toBe(preface);
      expect(lastReply(view)).toContain(preface);
      // The transcript shows the person's own words, after the stop.
      expect(users(view).map((u) => [u.text, u.steered ?? false])).toEqual([
        ['wait', false],
        ['use the other file instead', false],
      ]);
      const kinds = view.items.filter((i) => i.kind === 'user' || (i.kind === 'notice' && i.text === 'Stopped.')).map((i) => i.kind);
      expect(kinds).toEqual(['user', 'notice', 'user']);
      expect(view.queue).toBeUndefined();
    } finally {
      delete process.env.FAKE_AGENT_STEERING;
    }
  });

  it('keeps the other waiting messages queued behind the one sent, as after Stop', async () => {
    const dir = await gitRepo();
    process.env.FAKE_AGENT_STEERING = '0';
    try {
      const { c } = core(dir);
      const chat = await c.createChat('demo');
      const { turn } = await waiting(c, chat.id);
      const second = c.send(chat.id, 'first');
      const third = c.send(chat.id, 'second');
      await waitFor(() => c.chat(chat.id)!.queue?.length === 2);
      await c.stopAndSend(chat.id, c.chat(chat.id)!.queue![1].id);
      await turn;
      await third;
      // The one sent ran; the other goes when that turn ends normally.
      await second;
      await waitFor(() => !c.chat(chat.id)!.busy && !c.chat(chat.id)!.queue);
      expect(users(c.chat(chat.id)!).map((u) => u.text)).toEqual(['wait', 'second', 'first']);
      expect(lastReply(c.chat(chat.id)!)).toBe('You said: first');
    } finally {
      delete process.env.FAKE_AGENT_STEERING;
    }
  });
});
