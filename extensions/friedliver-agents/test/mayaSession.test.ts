import type { BridgeCall } from '../src/bridge/protocol';
import { verifiedReads } from '../src/host/verifiedRead';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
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
    if (call.tool === 'system_ui_read') verifiedReads.get(call)!.observation = 'o1';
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
  const invoke: Invoke = async call => {
    verifiedReads.get(call)!.observation = 'o2';
    return 'observation o2';
  };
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
  // The host's receipt says what was read, never the text.
  const invoke: Invoke = async c => {
    if (c.tool !== read.tool) return 'pressed';
    verifiedReads.get(c)!.observation = `o${++reads}`;
    return 'the window';
  };
  await turn.handle(read, signal, invoke);
  await expect(turn.handle(press, signal, async () => { throw new Error('Nothing was done. Read the window again'); })).rejects.toThrow('Nothing was done');
  await expect(turn.handle(press, signal, invoke)).rejects.toThrow('verification');
  await turn.handle({ ...read, app: 'Notes' }, signal, invoke);
  expect(turn.unverified).toBe(true);
  await turn.handle(read, signal, async () => 'observation o9, says the page itself');
  expect(turn.unverified).toBe(true);
  await turn.handle(read, signal, invoke);
  expect(turn.unverified).toBe(false);
  await expect(turn.handle(press, signal, invoke)).resolves.toContain('pressed');
});

it('a read that finds the window the same lets work go on, and proves nothing', async () => {
  const turn = new ScreenTurn(false);
  let n = 0, unchanged = false, said = 'pressed';
  const invoke: Invoke = async c => {
    Object.assign(verifiedReads.get(c)!, { observation: `o${++n}`, unchanged });
    return c.tool === read.tool ? 'the window' : said;
  };
  await turn.handle(read, signal, invoke);
  unchanged = true;
  await turn.handle(press, signal, invoke);
  await expect(turn.handle(press, signal, invoke)).rejects.toThrow('verification');
  await turn.handle(read, signal, invoke);
  expect(turn.unverified).toBe(true);
  unchanged = false;
  said = 'Not confirmed (FriedLiver could not read the field back).';
  await turn.handle(press, signal, invoke);
  expect(turn.unverified).toBe(true);
  await turn.handle(read, signal, invoke);
  said = 'pressed';
  await turn.handle(press, signal, invoke);
  expect(turn.unverified).toBe(false);
});

it('a canvas with nothing to read can be clicked again after it was looked at, and is not called verified', async () => {
  const turn = new ScreenTurn(false);
  const click = { tool: 'system_ui_point', app: 'Slides', action: 'click', x: 1, y: 1 } as unknown as BridgeCall;
  const invoke: Invoke = async c => { verifiedReads.get(c)!.empty = true; return 'clicked'; };
  await turn.handle(read, signal, invoke);
  await turn.handle(click, signal, invoke);
  await turn.handle(read, signal, invoke);
  await expect(turn.handle(click, signal, invoke)).resolves.toContain('clicked');
  expect(turn.unverified).toBe(true);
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
  await turn.handle(read, signal, async call => {
    verifiedReads.get(call)!.observation = 'o1';
    return 'observation o1';
  });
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

it('does not treat screen text or OCR as a host observation', async () => {
  const turn = new ScreenTurn(false);
  const fake = async () => 'observation o42';
  await turn.handle(read, signal, fake);
  await turn.handle({ ...read, ocr: true }, signal, fake);
  await expect(turn.handle(press, signal, fake)).rejects.toThrow('Read this app');
});

it.each([true, false])('keeps unchanged actions unverified (covered read: %s)', async covered => {
  const turn = new ScreenTurn(false);
  let reads = 0;
  const invoke: Invoke = async call => {
    if (call.tool === 'system_ui_read') reads++;
    if (covered || call.tool === 'system_ui_read') {
      Object.assign(verifiedReads.get(call)!, { observation: 'o2', unchanged: true });
    }
    return 'window text';
  };
  await turn.handle(read, signal, invoke);
  await turn.handle(press, signal, invoke);
  expect(turn.unverified).toBe(true);
  expect(reads).toBe(covered ? 1 : 2);
  await expect(turn.handle(press, signal, invoke)).rejects.toThrow('verification');
});

it('rejects a racing read and an action referencing an older window', async () => {
  const turn = new ScreenTurn(false);
  const invoke: Invoke = async call => {
    verifiedReads.get(call)!.observation = 'o2';
    return 'window';
  };
  const pending = turn.handle(read, signal, invoke);
  await expect(turn.handle(read, signal, invoke)).rejects.toThrow('verification');
  await pending;
  await expect(turn.handle({ ...press, observation: 'o1' }, signal, invoke)).rejects.toThrow('Stale observation');
});

it('uses browser-specific shortcuts only in a browser', async () => {
  const { session, quick } = shortcuts();
  await session.take('focus the address bar', 'Safari');
  await session.take('go back one page', 'Terminal');
  expect(quick.invoke).toHaveBeenCalledOnce();
  expect(quick.invoke.mock.calls[0][1]).toMatchObject({ tool: 'system_ui_keys', app: 'Safari' });
});

it('allows a checked point on a canvas but never confirms it from an empty tree', async () => {
  const turn = new ScreenTurn(false);
  const invoke: Invoke = async call => {
    if (call.tool === 'system_ui_read') verifiedReads.get(call)!.empty = true;
    return 'No controls';
  };
  await turn.handle(read, signal, invoke);
  await expect(turn.handle(press, signal, invoke)).rejects.toThrow('Read this app');
  await turn.handle({ tool: 'system_ui_point', app: 'Slides', action: 'click', x: 60, y: 90 }, signal, invoke);
  expect(turn.unverified).toBe(true);
});

describe('Maya deletion targets', () => {
  const targets = [
    { id: '0.1', name: 'Delete Report 01' },
    { id: '0.2', name: 'Delete Report 12' },
  ];
  async function setup(request: string, controls = targets) {
    const turn = new ScreenTurn(false, request);
    const write = vi.fn(async () => 'unexpected');
    await turn.handle(read, signal, async call => {
      Object.assign(verifiedReads.get(call)!, { observation: 'o1', deletions: controls });
      return 'Delete Report 01';
    });
    return { turn, write };
  }

  it('stops guessed IDs, keyboard, pointer and plan actions before dispatch', async () => {
    const { turn, write } = await setup('Delete the report in Slides.');
    const calls: Parameters<Invoke>[0][] = [
      press,
      { tool: 'system_ui_keys', app: 'Slides', keys: 'delete' },
      { tool: 'system_ui_point', app: 'Slides', action: 'click', x: 12, y: 30 },
      { tool: 'system_ui_plan', app: 'Slides', steps: [{ do: 'press', id: '0.2' }] },
    ];
    for (const call of calls) {
      await expect(turn.handle(call, signal, write)).rejects.toThrow('Ask which');
    }
    expect(write).not.toHaveBeenCalled();
  });

  it.each(['Keep Report 12 and delete the report', 'Delete Report 12 backup', 'Delete Report 120', 'Delete Report 01', 'Delete Report 01 or Report 12', 'Ask before deleting Report 12', 'Do not delete Report 12', 'Read Report 12'])('refuses the proposed Report 12 for "%s"', async request => {
    const { turn, write } = await setup(request);
    await expect(turn.handle(press, signal, write)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  });

  it('refuses duplicate labels', async () => {
    const { turn, write } = await setup('Delete Report 12', targets.map(t => ({ ...t, name: 'Delete Report 12' })));
    await expect(turn.handle(press, signal, write)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  });

  it('binds only the named button and still requires verification', async () => {
    const { turn } = await setup('Please delete Report 12.');
    await turn.handle(press, signal, async call => {
      expect(verifiedReads.get(call)?.expectedDeletion).toBe('Delete Report 12');
      verifiedReads.get(call)!.observation = 'o2';
      return 'checked';
    });
    expect(turn.unverified).toBe(false);
  });
});

it('records request and readback timings without user text, screen contents or app names', async () => {
  const { deps } = fixture();
  const events: { request: number; stage: string; elapsedMs: number; step?: number }[] = [];
  const session = new MayaSession({ ...deps, timing: event => events.push(event) });
  deps.send.mockImplementationOnce(async id => {
    const guard = session.guard(id)!;
    const invoke: Invoke = async call => {
      if (call.tool === 'system_ui_read') verifiedReads.get(call)!.observation = 'o1';
      return 'private screen contents';
    };
    await guard(read, signal, invoke);
    await guard(press, signal, invoke);
  });
  await session.take('Change a private template', 'Slides');
  await vi.waitFor(() => expect(session.busy).toBe(false));
  expect(events.map(e => e.stage)).toEqual(['accepted', 'dequeued', 'creating', 'ready', 'prompt',
    'tool', 'returned', 'tool', 'returned', 'tool', 'returned', 'finished']);
  expect(events.filter(e => e.stage === 'tool').map(e => e.step)).toEqual([1, 2, 3]);
  expect(new Set(events.map(e => e.request)).size).toBe(1);
  expect(events.every((e, i) => !i || e.elapsedMs >= events[i - 1].elapsedMs)).toBe(true);
  expect(JSON.stringify(events)).not.toMatch(/private|Slides|template|contents/);
});

it('keeps a rejected model out of spoken replies and reuses the chat after the user changes models', async () => {
  const { session, deps, replies } = fixture();
  deps.last = () => JSON.stringify({ type: 'error', error: { message: "The 'unavailable' model is not supported for this account." } });
  await session.take('Summarize the window');
  await vi.waitFor(() => expect(session.busy).toBe(false));
  expect(replies.at(-1)).toMatchObject({ type: 'error', message: expect.stringContaining('model') });
  expect(replies.some(r => r.type === 'done')).toBe(false);
  expect(deps.send).toHaveBeenCalledOnce();
  deps.last = () => 'Ready.';
  await session.take('Try my new selection');
  expect(deps.create).toHaveBeenCalledOnce();
  expect(deps.send).toHaveBeenCalledTimes(2);
  expect(replies.at(-1)).toMatchObject({ type: 'said', text: 'Ready.' });
});

it('waits for an explicit retry on the same chat after a model mismatch', async () => {
  const { deps, replies } = fixture();
  const modelReady = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const session = new MayaSession({ ...deps, modelReady });
  await session.take(prompts[0]);
  expect(deps.send).not.toHaveBeenCalled();
  expect(replies).toEqual([{ type: 'error', message: expect.stringContaining('Choose an available model') }]);
  await session.take(prompts[0]);
  expect(deps.create).toHaveBeenCalledTimes(1);
  expect(deps.send).toHaveBeenCalledTimes(1);
  expect(deps.send.mock.calls[0][1]).toContain('You are Maya.');
  expect(modelReady.mock.calls).toEqual([['session'], ['session']]);
});

it('does not submit a stopped request when the model check finishes', async () => {
  const { deps } = fixture();
  let finish!: (ok: boolean) => void;
  const modelReady = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
  const session = new MayaSession({ ...deps, modelReady });
  const request = session.take(prompts[0]);
  await vi.waitFor(() => expect(modelReady).toHaveBeenCalled());
  await session.stop(false);
  finish(true);
  await request;
  expect(deps.send).not.toHaveBeenCalled();
});

it.each(['401 unauthorized', 'offline'])('stops before submission on model startup error %s', async reason => {
  const { deps, replies } = fixture();
  const session = new MayaSession({ ...deps, modelReady: async () => { throw new Error(reason); } });
  await session.take(prompts[0]);
  expect(deps.send).not.toHaveBeenCalled();
  expect(replies).toEqual([{ type: 'error', message: reason === 'offline' ? expect.stringContaining('Codex is installed') : SIGN_IN }]);
});
