// Maya's one chat grew to 938,000 tokens over 100 jobs, all of it read again at each step: past a size it goes on in a fresh
// session, and the person sees the same chat.
import { afterEach, expect, it } from 'vitest';
import { FRESH_AT, type AgentCore } from '../src/host/core';
import { freshHistory } from '../src/host/transcript';
import { lastReply, type ChatView, type Item } from '../src/shared/model';
import { forThisJob, heldBack } from '../src/shared/sendHold';
import { disposeCores, gitRepo, makeCore } from './helpers';

afterEach(disposeCores);

const session = (core: AgentCore, id: string) => (core as unknown as { hub: { sessionId(id: string): string | undefined } }).hub.sessionId(id);
const grow = (core: AgentCore, id: string, to: number) => (core as unknown as { contextUsed: Map<string, number> }).contextUsed.set(id, to);
/** Says the agent holds `to` tokens by the time its turn ends. */
async function say(core: AgentCore, id: string, text: string, to: number) {
  const sent = core.send(id, text);
  const t = setInterval(() => grow(core, id, to), 1);
  await sent.finally(() => clearInterval(t));
  return lastReply(core.chat(id)!);
}

it('a chat that works like a person goes on in a fresh session once it has grown, told its brief and what was said', async () => {
  const core = makeCore(await gitRepo());
  const { id } = await core.createChat('claude', { likeAPerson: true });
  await say(core, id, 'open kate', FRESH_AT - 1);
  const first = session(core, id);
  expect(first).toBeDefined();
  const plain = await say(core, id, 'write herons', FRESH_AT - 1);
  expect(session(core, id)).toBe(first);
  expect(plain).not.toContain('goes on in a new session');
  await say(core, id, 'save it', FRESH_AT);
  expect(session(core, id)).not.toBe(first);
  const next = await say(core, id, 'close it', 1000);
  for (const had of ['goes on in a new session', 'User: open kate', 'User: write herons', 'User: save it', 'close it']) expect(next).toContain(had);
  // The same chat to the person: every message, and no word about it.
  expect(core.chat(id)!.items.flatMap((i) => (i.kind === 'user' ? [i.text] : []))).toEqual(['open kate', 'write herons', 'save it', 'close it']);
  expect(core.chat(id)!.items.some((i) => i.kind === 'notice')).toBe(false);
  // Once: the one after that is an ordinary message.
  expect(await say(core, id, 'thanks', 1000)).not.toContain('goes on in a new session');
});

it('a typed chat about code keeps its session, whatever its size', async () => {
  const core = makeCore(await gitRepo());
  const { id } = await core.createChat('claude');
  await say(core, id, 'hello', FRESH_AT * 5);
  const first = session(core, id);
  await say(core, id, 'hello again', FRESH_AT * 5);
  expect(session(core, id)).toBe(first);
});

it('a chat whose agent asked something keeps its session: the answer belongs to the question', async () => {
  const core = makeCore(await gitRepo());
  const { id } = await core.createChat('claude', { likeAPerson: true });
  await say(core, id, 'hello', 10);
  const first = session(core, id);
  await say(core, id, 'which of the two?', FRESH_AT);
  expect(lastReply(core.chat(id)!)).toMatch(/\?\W*$/);
  expect(session(core, id)).toBe(first);
});

it('what the person said not to send is still held back in the fresh session, and its agent is told', async () => {
  const core = makeCore(await gitRepo());
  const { id } = await core.createChat('claude', { likeAPerson: true });
  await say(core, id, 'write the mail to Ann but do not send it', FRESH_AT);
  const words = (core as unknown as { requests: { allWords(chat: ChatView): string[] } }).requests.allWords(core.chat(id)!);
  expect(heldBack(forThisJob(words), { what: 'message', words: 'Send' })).toBe(true);
  expect(await say(core, id, 'make it shorter', 1000)).toContain('do not send it');
  expect(core.chat(id)!.items.filter((i) => i.kind === 'user')).toHaveLength(2);
});

it('between "wait" and "go on" the session stays: the work that waits is its own', async () => {
  const core = makeCore(await gitRepo());
  const { id } = await core.createChat('claude', { likeAPerson: true });
  await say(core, id, 'hello', 10);
  const first = session(core, id);
  core.hold(true);
  await say(core, id, 'one moment', FRESH_AT);
  expect(session(core, id)).toBe(first);
  core.hold(false);
  await say(core, id, 'go on', FRESH_AT);
  expect(session(core, id)).not.toBe(first);
});

it('carries the last messages whole and the earlier requests in short, and stays small', () => {
  const items = Array.from({ length: 100 }, (_, i) => [{ kind: 'user', text: `job ${i} ${'x'.repeat(3000)}` }, { kind: 'agent', text: `did ${i} ${'y'.repeat(3000)}` }]).flat() as unknown as Item[];
  const said = freshHistory({ label: 'Claude', cwd: '/w', items } as unknown as ChatView);
  expect(said.length).toBeLessThan(24_000);
  for (const has of ['job 99', 'did 99', 'job 96', 'job 95', 'job 66']) expect(said).toContain(has);
  for (const not of ['job 65 ', 'did 95']) expect(said).not.toContain(not);
  expect(freshHistory({ label: 'Claude', cwd: '/w', items: [] } as unknown as ChatView)).toBe('');
});

it('a rule said long ago is carried whole, and only the rules are', () => {
  const rule = `Write to Ann. ${'z'.repeat(300)} And never send email without asking me`;
  const texts = [rule, 'From now on call me Sam', ...Array.from({ length: 80 }, (_, i) => `job ${i}`)];
  const said = freshHistory({ label: 'Claude', cwd: '/w', items: texts.flatMap((text) => [{ kind: 'user', text }, { kind: 'agent', text: 'done' }]) } as unknown as ChatView);
  for (const has of ['never send email without asking me', 'From now on call me Sam', 'still holds', 'job 79', 'job 50']) expect(said).toContain(has);
  expect(said).not.toContain('job 20\n');
  const many = Array.from({ length: 200 }, (_, i) => ({ kind: 'user', text: `never ${i} ${'x'.repeat(900)}` })) as unknown as Item[];
  expect(freshHistory({ label: 'Claude', cwd: '/w', items: many } as unknown as ChatView).length).toBeLessThan(40_000);
});
