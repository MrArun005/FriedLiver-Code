import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { ProjectRun, type Checkpoint } from '../src/host/projectRun';
import { parseVoiceMessage, type VoiceOut } from '../src/shared/voice';

function fixture(...results: string[]) {
  let saved: Checkpoint | undefined;
  const replies: VoiceOut[] = [];
  const prompts: string[] = [];
  const data = {
    root: 'Nightfall', auth: true, cancelled: false, starts: 0,
    send: async (_text: string) => {},
  };
  const run = new ProjectRun({
    root: () => data.root, signedIn: async () => data.auth,
    create: async () => String(++data.starts),
    send: async (_, text) => { prompts.push(text); await data.send(text); },
    last: () => {
      const status = results.shift();
      return status ? JSON.stringify({ status, summary: 'Fixture evidence' }) : 'Missing evidence';
    },
    cancel: async () => { data.cancelled = true; },
    waiting: () => false,
    save: async value => { saved = value; },
    read: () => saved, reply: message => replies.push(message),
  });
  return { data, run, replies, prompts, read: () => saved };
}

it('accepts a bounded explicit goal through the wire and keeps ambiguous requests in chat', () => {
  const req = createRequire(import.meta.url);
  const { projectTask } = req('../../../companion-cross/src/test-tasks.js') as { projectTask(text: string): unknown };
  const { wire } = req('../../../companion-cross/src/voice.js') as { wire: { project(goal: unknown, id: string): string } };
  const task = projectTask("Maya, open Nightfall, test the game, find performance issues, fix them, and tell me when it's ready.");
  expect(task).toEqual({ action: 'optimize', target: 'Nightfall' });
  expect(parseVoiceMessage(wire.project(task, 'p1'))).toMatchObject({ type: 'typed', project: task, id: 'p1' });
  for (const text of ['How do I profile the app?', 'Never repair this project', 'open ../etc and run project checks', 'repair this project and push']) {
    expect(projectTask(text)).toBeNull();
  }
  expect(parseVoiceMessage(wire.project({ action: 'publish', target: 'x' }, 'p2'))).toBeNull();
  expect(parseVoiceMessage(wire.project({ action: 'check', target: '../x' }, 'p2'))).toBeNull();
});

it('profiles, fixes and verifies in the same chat, with no repair for inspection-only requests', async () => {
  const f = fixture('issue', 'changed', 'pass');
  await f.run.take('optimize', 'nightfall');
  expect(f.data.starts).toBe(1);
  expect(f.prompts).toHaveLength(3);
  expect(f.prompts[0]).toContain('benchmark');
  expect(f.prompts[1]).toContain('minimal');
  expect(f.prompts[2]).toContain('Verify independently');
  expect(f.read()).toBeUndefined();
  const inspect = fixture('issue');
  await inspect.run.take('profile', '');
  expect(inspect.prompts).toHaveLength(1);
  expect(inspect.replies.at(-2)).toMatchObject({ text: expect.stringContaining('Issues remain') });
});

it('never dispatches on a folder mismatch, missing authentication or a changed root', async () => {
  const f = fixture('issue');
  await f.run.take('repair', 'Another');
  f.data.auth = false;
  await f.run.take('repair', '');
  expect(f.data.starts).toBe(0);
  f.data.auth = true;
  f.data.send = async () => { f.data.root = 'Elsewhere'; };
  await f.run.take('repair', '');
  await f.run.take('resume', '');
  expect(f.prompts).toHaveLength(1);
});

it('caps repairs, pauses on malformed output and rechecks a possibly interrupted edit', async () => {
  const f = fixture('issue', 'changed', 'issue', 'changed', 'issue');
  await f.run.take('repair', '');
  expect(f.prompts).toHaveLength(5);
  expect(f.replies.at(-2)).toMatchObject({ text: expect.stringContaining('Issues remain') });
  const failed = fixture();
  await failed.run.take('repair', '');
  expect(failed.read()?.step).toBe('inspect');
  await failed.run.take('discard', '');
  expect(failed.read()).toBeUndefined();
  const paused = fixture('issue', 'blocked', 'pass');
  await paused.run.take('repair', '');
  expect(paused.read()?.step).toBe('fix');
  await paused.run.take('resume', '');
  expect(paused.prompts[2]).toContain('Verify independently');
  expect(paused.read()).toBeUndefined();
});

it('reports live status, rejects overlaps and stops without sending another turn', async () => {
  const f = fixture('issue');
  f.data.send = async () => {
    await f.run.take('status', '');
    await f.run.take('optimize', '');
    await f.run.take('stop', '');
  };
  await f.run.take('repair', '');
  expect(f.data.cancelled).toBe(true);
  expect(f.prompts).toHaveLength(1);
  expect(f.replies.at(-1)).toEqual({ type: 'done' });
  expect(f.read()?.step).toBe('inspect');
});
