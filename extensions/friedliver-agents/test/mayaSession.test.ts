import { verifiedReads } from '../src/host/verifiedRead';
import { createRequire } from 'node:module';
import { expect, it, vi } from 'vitest';
import { MayaSession, ScreenTurn, SIGN_IN, type Invoke } from '../src/host/mayaSession';
import { parseVoiceMessage, type VoiceOut } from '../src/shared/voice';

const req = createRequire(import.meta.url);
const { wire } = req('../../../companion-cross/src/voice.js') as { wire: { assistant(t: string, id: string, front?: string): string } };
const { projectTask } = req('../../../companion-cross/src/test-tasks.js') as { projectTask(t: string): unknown };
const prompts = [
  'Where do I turn on dark mode?', 'Can you turn it on for me?',
  'Can you show me where to change the chart type?', 'Turn this into a bar chart and move the legend below it.',
  'Keep the bar chart, but put the legend on the right.',
];

function fixture() {
  const replies: VoiceOut[] = [];
  const deps = {
    signedIn: vi.fn(async () => true), enabled: () => true, create: vi.fn(async () => 'session'),
    available: () => true, send: vi.fn(async (_id: string, _text: string) => {}),
    follow: vi.fn(async () => ({ done: Promise.resolve(), into: 'turn' as const })),
    cancel: vi.fn(async () => {}), waiting: () => false,
    last: () => 'Checked.', reply: (r: VoiceOut) => { replies.push(r); },
  };
  const session = new MayaSession(deps);
  return { session, deps, replies };
}

const read = { tool: 'system_ui_read', app: 'Slides' } as const;
const press = { tool: 'system_ui_act', app: 'Slides', action: 'press', id: '0.2' } as const;
const signal = new AbortController().signal;
it('routes the five guide requests over one wire and one chat, with read-only guidance and verified actions', async () => {
  const { session, deps, replies } = fixture();
  const calls: string[] = [];
  const invoke: Invoke = async call => {
    calls.push(call.tool);
    if (call.tool === 'system_ui_act') expect(call.observation).toBe('o1');
    return 'What Slides shows (observation o1).';
  };
  for (const [index, text] of prompts.entries()) {
    expect(projectTask(text)).toBeNull();
    const msg = parseVoiceMessage(wire.assistant(text, 't1', 'Slides'));
    if (msg?.type !== 'typed' || !msg.assistant) throw new Error('Missing assistant route');
    deps.send.mockImplementationOnce(async (id, prompt) => {
      expect(prompt).toContain(text);
      expect(prompt).toContain('Slides');
      const guard = session.guard(id)!;
      await guard(read, signal, invoke);
      if (index === 0 || index === 2) {
        await expect(guard(press, signal, invoke)).rejects.toThrow('Guidance only');
        await guard({ tool: 'system_ui_annotate', app: 'Slides', shape: 'circle', at: { id: '0.2' } }, signal, invoke);
      } else {
        await guard(press, signal, invoke);
        if (index === 3) await guard(press, signal, invoke);
      }
    });
    await session.take(msg.text, msg.assistant.front);
    await vi.waitFor(() => expect(session.busy).toBe(false), { interval: 5 });
    expect(replies.at(-1)).toMatchObject({ type: 'said', text: 'Checked.' });
  }
  expect(deps.create).toHaveBeenCalledTimes(1);
  expect(calls.filter(x => x === read.tool)).toHaveLength(9);
  expect(calls.filter(x => x === press.tool)).toHaveLength(4);
  expect(deps.signedIn).toHaveBeenCalledTimes(5);
});

it('fails closed on missing login and drops a stale session without replaying a turn', async () => {
  const { session, deps, replies } = fixture();
  deps.signedIn.mockResolvedValueOnce(false);
  await session.take('Open Mail');
  expect(deps.create).not.toHaveBeenCalled();
  deps.send.mockRejectedValueOnce(new Error('Unauthorized'));
  await session.take('Open Mail');
  expect(replies.at(-1)).toMatchObject({ type: 'error', message: SIGN_IN });
  expect(deps.send).toHaveBeenCalledTimes(1);
  await session.take('Hi');
  expect(deps.create).toHaveBeenCalledTimes(2);
});

it('steers active work and ignores stale answers after stop, including delayed sign-in', async () => {
  const { session, deps, replies } = fixture();
  let resolve!: () => void;
  const done = new Promise<void>(r => { resolve = r; });
  deps.send.mockReturnValueOnce(done);
  deps.follow.mockResolvedValueOnce({ done, into: 'turn' });
  await session.take('Turn this into a bar chart');
  const guard = session.guard('session')!;
  await session.take('Actually, put the legend on the right.');
  expect(deps.follow).toHaveBeenCalledTimes(1);
  await session.take('Stop');
  resolve();
  await expect(guard(read, signal, async () => '')).rejects.toThrow();
  await expect(session.guard('session')!(press, signal, async () => '')).rejects.toThrow('inactive');
  expect(session.guard('unrelated')).toBeUndefined();
  expect(deps.cancel).toHaveBeenCalledOnce();
  expect(replies.at(-1)).toEqual({ type: 'stopped' });
  const pending = session.take('Open a document');
  await session.stop();
  await pending;
  expect(deps.send).toHaveBeenCalledTimes(1);
});

it('requires fresh control IDs, refuses non-screen calls and blocks another click if verification fails', async () => {
  const turn = new ScreenTurn(false);
  const invoke: Invoke = async () => 'observation o2';
  await expect(turn.handle({ tool: 'task_checkpoint', clear: true }, signal, invoke)).rejects.toThrow('Only FriedLiver');
  await expect(turn.handle(press, signal, invoke)).rejects.toThrow('Read');
  await turn.handle(read, signal, invoke);
  await expect(turn.handle(press, signal, async c => {
    if (c.tool === read.tool) throw new Error('permission denied');
    return 'sent';
  })).rejects.toThrow('permission denied');
  expect(turn.unverified).toBe(true);
  await expect(turn.handle(press, signal, invoke)).rejects.toThrow('verification');
});

it('acts again after a failed step once that app, and no other, was read again', async () => {
  const turn = new ScreenTurn(false);
  let reads = 0;
  const invoke: Invoke = async c => c.tool === read.tool ? `observation o${++reads}` : 'pressed';
  await turn.handle(read, signal, invoke);
  await expect(turn.handle(press, signal, async () => { throw new Error('Nothing was done. Read the window again'); })).rejects.toThrow('Nothing was done');
  await expect(turn.handle(press, signal, invoke)).rejects.toThrow('verification');
  await turn.handle({ ...read, app: 'Notes' }, signal, invoke);
  expect(turn.unverified).toBe(true);
  await turn.handle(read, signal, async () => 'no observation here');
  expect(turn.unverified).toBe(true);
  await turn.handle(read, signal, invoke);
  expect(turn.unverified).toBe(false);
  await expect(turn.handle(press, signal, invoke)).resolves.toContain('pressed');
});

it('does not let a spoken yes approve a pending card or permit a new action', async () => {
  const { deps, session, replies } = fixture();
  deps.send.mockReturnValueOnce(new Promise<void>(() => {}));
  await session.take('Turn it on.');
  deps.waiting = () => true;
  await session.take('Yes');
  expect(deps.follow).not.toHaveBeenCalled();
  expect(replies.at(-1)).toMatchObject({ type: 'said', text: expect.stringContaining('permission card') });
  await session.stop();
});

it('never reads the screen if app control is disabled', async () => {
  const { deps, session, replies } = fixture();
  deps.enabled = () => false;
  await session.take('Where is dark mode?');
  expect(deps.create).not.toHaveBeenCalled();
  expect(replies.at(-1)).toMatchObject({ type: 'error', message: expect.stringContaining('App Control') });
});

function shortcuts() {
  const { deps, replies } = fixture();
  const quick = {
    create: vi.fn(async () => 'shortcuts'),
    invoke: vi.fn(async (_id: string, _call: Parameters<Invoke>[0], _signal: AbortSignal) => 'Sent'),
    front: vi.fn(async () => 'Browser'),
  };
  return { deps, replies, quick, session: new MayaSession({ ...deps, quick }) };
}

it('runs navigation locally and restricts repeats to the same app', async () => {
  const { session, deps, quick, replies } = shortcuts();
  await session.take('scroll down');
  await session.take('a little more', 'Browser');
  await session.take('again', 'Mail');
  expect(replies.at(-1)?.type).toBe('error');
  await session.take('what did you say?');
  expect(quick.invoke).toHaveBeenCalledTimes(2);
  expect(quick.create).toHaveBeenCalledOnce();
  expect(deps.signedIn).not.toHaveBeenCalled();
  await session.take('Open Notes and summarize the document');
  expect(deps.send).toHaveBeenCalledOnce();
});

it('sets the volume and moves the window with no model, and says only what the result shows', async () => {
  const { session, deps, quick, replies } = shortcuts();
  quick.invoke.mockResolvedValueOnce('Volume 40 of 100.').mockResolvedValueOnce('Volume 50 of 100.').mockResolvedValueOnce("Done: x. Browser's window is minimized.");
  await session.take('turn it up', 'Browser');
  expect(replies.at(-1)).toMatchObject({ type: 'said', text: 'Volume 40.' });
  // Said again from another app: the volume is the computer's.
  await session.take('again', 'Mail');
  expect(replies.at(-1)).toMatchObject({ text: 'Volume 50.' });
  await session.take('minimize this window', 'Browser');
  expect(replies.at(-1)).toMatchObject({ text: 'Minimized.' });
  expect(quick.invoke.mock.calls.map(c => c[1])).toEqual([
    { tool: 'system_volume', action: 'up' },
    { tool: 'system_volume', action: 'up' },
    { tool: 'system_window', app: 'Browser', action: 'minimize' },
  ]);
  expect(deps.send).not.toHaveBeenCalled();
});

it('leaves "go back" outside a browser to the model', async () => {
  const { session, deps, quick } = shortcuts();
  await session.take('go back', 'Mail');
  expect(quick.invoke).not.toHaveBeenCalled();
  expect(deps.send).toHaveBeenCalledOnce();
});

it('answers locally during work without steering or closing it', async () => {
  const { session, deps, replies } = fixture();
  deps.send.mockReturnValueOnce(new Promise<void>(() => {}));
  await session.take('Summarize the document');
  await session.take('Maya, are you still working?');
  expect(replies.at(-1)).toMatchObject({ text: expect.stringContaining('Working') });
  await session.take('what is 15 percent of 200?');
  await session.take('say that again');
  expect(replies.at(-1)).toMatchObject({ text: '30' });
  expect(replies.some(r => r.type === 'done')).toBe(false);
  expect(deps.follow).not.toHaveBeenCalled();
  await session.take('stop working');
  expect(deps.cancel).toHaveBeenCalledOnce();
});

it('stops an in-flight shortcut and suppresses late results and queued actions', async () => {
  const { session, quick, replies } = shortcuts();
  let finish!: (s: string) => void;
  quick.invoke.mockImplementationOnce(() => new Promise(r => { finish = r; }));
  const first = session.take('open calculator');
  const second = session.take('zoom in', 'Browser');
  await vi.waitFor(() => expect(quick.invoke).toHaveBeenCalledOnce());
  await session.stop();
  expect(quick.invoke.mock.calls[0][2].aborted).toBe(true);
  finish('late');
  await Promise.all([first, second]);
  expect(quick.invoke).toHaveBeenCalledOnce();
  expect(replies.at(-1)?.type).toBe('stopped');
});

it('uses the host observation after a covered write without another read', async () => {
  const turn = new ScreenTurn(false);
  await turn.handle(read, signal, async () => 'observation o1');
  const seen: string[] = [];
  const invoke: Invoke = async call => {
    if (call.tool !== 'system_ui_act') throw new Error('duplicate read');
    seen.push(call.observation!);
    verifiedReads.get(call)!.observation = 'o' + (seen.length + 1);
    return 'fresh window';
  };
  await turn.handle(press, signal, invoke);
  await turn.handle(press, signal, invoke);
  expect(seen).toEqual(['o1', 'o2']);
  expect(turn.unverified).toBe(false);
});

it('keeps window contents private and never retries a failed action through a model', async () => {
  const { session, quick, replies, deps } = shortcuts();
  quick.invoke.mockResolvedValueOnce('Done. Private window text').mockRejectedValueOnce(new Error('permission denied'));
  await session.take('zoom in', 'Browser');
  await session.take('repeat that');
  expect(JSON.stringify(replies)).not.toContain('Private');
  expect(quick.invoke).toHaveBeenCalledOnce();
  await session.take('scroll up', 'Browser');
  expect(replies.at(-1)?.type).toBe('error');
  expect(deps.send).not.toHaveBeenCalled();
});
