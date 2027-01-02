// "Stop" and "wait" said while work runs (docs/VOICE.md, "Stop without her name"): the stop acts at once whatever is
// still being handed over, says what was already done from FriedLiver's own record, and what cannot be taken back and may
// have happened is said to be so; "wait" lets no step begin until "go on", and never lets a yes given before it count.
import { describe, expect, it, vi } from 'vitest';
import { CUT_OFF_WORDS, HELD_SINCE, BridgeRequests, type SystemHost, type ToolHost } from '../src/host/bridgeRequests';
import { AgentCore, JobStopped } from '../src/host/core';
import { endedStep, StepLog } from '../src/host/stepLog';
import { VoiceRun, type VoiceCore, type VoiceRunDeps } from '../src/host/voiceRun';
import { brokeOff, EMPTY_STATE, reduce, type AppState, type ChatView } from '../src/shared/model';
import { stoppedLine, type EndedStep } from '../src/shared/stopped';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { parseVoiceMessage, type VoiceIn, type VoiceOut } from '../src/shared/voice';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const typed = (text: string): VoiceIn => ({ type: 'typed', text });

function setup(over: Partial<VoiceCore> = {}, deps: Partial<VoiceRunDeps> = {}) {
  const calls: string[] = [];
  const chats = new Map<string, { busy: boolean; label: string }>();
  const core: VoiceCore = {
    async createChat() {
      const id = `chat-${chats.size + 1}`;
      chats.set(id, { busy: false, label: 'Claude' });
      calls.push(`create ${id}`);
      return { id, label: 'Claude' };
    },
    chat: (id) => chats.get(id),
    send: (id, text) => {
      calls.push(`send ${text}`);
      chats.get(id)!.busy = true;
      return new Promise(() => {});
    },
    followUp: async (id, text) => (calls.push(`followUp ${text}`), (chats.get(id)!.busy = true), { into: 'turn', done: new Promise(() => {}) }),
    cancel: async (id) => {
      calls.push(`cancel ${id}`);
      chats.get(id)!.busy = false;
    },
    clearQueue: (id) => void calls.push(`clearQueue ${id}`),
    hold: (on, stopped) => void calls.push(`hold ${on}${stopped ? ' stopped' : ''}`),
    ...over,
  };
  const replies: VoiceOut[] = [];
  const run = new VoiceRun({ core, timing: { stopStableMs: 500, minWords: 2, unfinishedMs: 0, continueMs: 0 }, agent: () => 'claude', show: () => {}, reply: (m) => replies.push(m), ...deps });
  run.onStop({ voiceStop: () => void calls.push('halt') });
  return { run, core, calls, chats, replies };
}

describe('a turn that broke off', () => {
  const asked = (text: string) => ({ kind: 'user', text }) as ChatView['items'][number];
  const error = (detail?: string) => ({ kind: 'notice', tone: 'error', text: 'small-one stopped', ...(detail ? { detail } : {}) }) as ChatView['items'][number];
  const ended = async (items: ChatView['items']) => {
    const s = setup({
      chat: (id) => (id === 'chat-1' ? { busy: false, label: 'Claude', items } : undefined),
      send: async () => {},
      lastReplyOf: () => '',
    });
    await s.run.take(typed('open the expense sheet'));
    await tick(5);
    s.run.dispose();
    return s.replies;
  };

  it('is said as what went wrong, never as "Done."', async () => {
    const replies = await ended([asked('open the expense sheet'), error('http://127.0.0.1:9/v1/chat/completions answered HTTP 401:')]);
    expect(replies.filter((r) => r.type === 'said')).toEqual([]);
    expect(replies.find((r) => r.type === 'error')).toMatchObject({ message: 'The key for 127.0.0.1:9 was not accepted. Look at it in Settings.' });
  });

  it('any other reason is told with its first line', () => {
    expect(brokeOff([asked('x'), error('It went away.\nat line 3')])).toBe('small-one stopped: It went away.');
    expect(brokeOff([asked('x'), error()])).toBe('small-one stopped');
  });

  it('an answer given, or an error before the last request, is no break', () => {
    const said = { kind: 'agent', text: 'The sheet is open.' } as ChatView['items'][number];
    expect(brokeOff([asked('x'), said, error('late')])).toBeUndefined();
    expect(brokeOff([asked('x'), error('once'), asked('again'), said])).toBeUndefined();
  });
});

describe('a stop acts at once', () => {
  it('halts app control before it waits for the agent to end', async () => {
    let end = () => {};
    const { run, calls, replies } = setup({ cancel: (id) => (calls.push(`cancel ${id}`), new Promise((r) => (end = r))) });
    await run.take(typed('open the expense sheet'));
    calls.length = 0;
    void run.take({ type: 'stop' });
    // In the same call: nothing was awaited.
    expect(calls).toEqual(['halt', 'clearQueue chat-1', 'cancel chat-1']);
    expect(replies.at(-1)).toEqual({ type: 'stopped' });
    end();
    run.dispose();
  });

  it('and nothing says “still working” after it', async () => {
    vi.useFakeTimers();
    try {
      const { run, chats, replies } = setup();
      void run.take(typed('[Maya test task] open the shop'));
      await vi.advanceTimersByTimeAsync(0);
      void run.take({ type: 'stop' });
      // Another request makes the same chat busy again before the first one's time is up.
      await vi.advanceTimersByTimeAsync(100);
      chats.get('chat-1')!.busy = true;
      expect((run as unknown as { updates: Map<string, unknown> }).updates.size).toBe(0);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(replies.filter((r) => r.type === 'said')).toEqual([]);
      run.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a request whose chat is still being made never goes', async () => {
    let made = () => {};
    const { run, calls, chats, replies } = setup({
      createChat: async () => {
        await new Promise<void>((r) => (made = r));
        chats.set('chat-1', { busy: false, label: 'Claude' });
        return { id: 'chat-1', label: 'Claude' };
      },
    });
    void run.take(typed('delete the draft'));
    void run.take(typed('and empty the bin'));
    await tick();
    void run.take({ type: 'stop' });
    expect(calls).toContain('halt');
    made();
    await run.idle();
    run.dispose();
    expect(calls.filter((c) => /^(send|followUp)/.test(c))).toEqual([]);
    expect(replies.map((r) => r.type)).toEqual(['stopped']);
  });

  it('nor one whose window is still being read', async () => {
    let read = () => {};
    const { run, calls } = setup({ lookFirst: () => new Promise<void>((r) => (read = r)) });
    void run.take(typed('delete the draft'));
    await tick();
    void run.take({ type: 'stop' });
    read();
    await run.idle();
    run.dispose();
    expect(calls.some((c) => c.startsWith('send'))).toBe(false);
  });

  it('stops the named agents voice gave work to; "Hey Pilot, stop" only that one', async () => {
    const stops: string[] = [];
    const crew: VoiceRunDeps['crew'] = {
      route: (text, to) => (to === 'Pilot' ? { kind: 'task', name: 'Pilot', text } : { kind: 'none', text }),
      find: (name) => (name === 'Pilot' ? { id: 'p', name } : undefined),
      add: () => ({ id: 'p', name: 'Pilot' }),
      assign: async () => ({ chatId: 'pilot-chat', into: 'new' as const }),
      stop: async (id) => void stops.push(id),
      status: () => '',
    };
    const { run, calls, chats } = setup({}, { crew });
    chats.set('pilot-chat', { busy: true, label: 'Pilot' });
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'fix the tests', to: 'Pilot' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'stop', to: 'Pilot' });
    expect(stops).toEqual(['p']);
    expect(calls).not.toContain('halt');
    await run.take({ type: 'stop' });
    run.dispose();
    expect(calls).toEqual(expect.arrayContaining(['halt', 'cancel pilot-chat']));
  });
});

describe('what was already done is said', () => {
  const step = (what: string, over: Partial<EndedStep> = {}): EndedStep => ({ at: Date.now() + 5, chatId: 'chat-1', what, ended: 'done', final: false, ...over });

  it('after the step under way has ended, and not once the person asked for more', async () => {
    let stepping = true;
    const steps = [step('Open Mail')];
    const { run, replies } = setup({ stepping: () => stepping }, { stepsSince: () => steps });
    await run.take(typed('email Dana'));
    void run.take({ type: 'stop' });
    expect(replies.at(-1)).toEqual({ type: 'stopped', telling: true });
    await tick(60);
    expect(replies.at(-1)!.type).toBe('stopped');
    steps.push(step('Click button “Send” in Mail', { ended: 'cut', final: true }));
    stepping = false;
    await tick(60);
    const said = replies.at(-1);
    expect(said).toMatchObject({ type: 'said' });
    expect((said as { text: string }).text).toBe("Stopped. This may have gone through: Click button “Send” in Mail. Please check; I won't do it again. One step was done: Open Mail.");
    stepping = true;
    await run.take(typed('open notes'));
    void run.take({ type: 'stop' });
    await run.take(typed('open the calendar'));
    stepping = false;
    await tick(60);
    run.dispose();
    expect(replies.filter((r) => r.type === 'said')).toHaveLength(1);
  });

  it('in words that fit, worst first; nothing done is said too', () => {
    expect(stoppedLine({ steps: [] })).toBe('Stopped. Nothing was done in an app yet.');
    expect(stoppedLine({ steps: [step('Open Notes'), step('Type 5 characters in Notes')] })).toBe('Stopped. 2 steps were done, the last: Type 5 characters in Notes.');
    expect(stoppedLine({ steps: [step('Draw a stroke', { ended: 'cut' })] })).toBe('Stopped. This step may be half done: Draw a stroke.');
    expect(stoppedLine({ steps: [], running: true })).toContain("can't say yet");
    expect(stoppedLine({ steps: [], also: true })).toBe('Stopped. It also ran commands, changed files or used the browser; the chat shows what.');
    const long = stoppedLine({ steps: [step('x '.repeat(200)), step('Pay '.repeat(80), { ended: 'cut', final: true })], also: true, running: true });
    expect(long.length).toBeLessThanOrEqual(300);
    expect(long).toContain('may have gone through');
  });

  it('is told from how each step ended', () => {
    const e = (over: object) => endedStep({ at: 1, chatId: 'c', call: { tool: 'system_open', app: 'Notes' }, summary: 'Open Notes.', ok: true, ...over } as Parameters<typeof endedStep>[0])?.ended;
    expect(e({ result: 'Opened Notes.' })).toBe('done');
    expect(e({ result: 'Not done: Open Notes. The person…' })).toBeUndefined();
    expect(e({ result: 'Not confirmed: Click …' })).toBe('unsure');
    expect(e({ call: { tool: 'system_ui_read', app: 'Notes' } })).toBeUndefined();
    expect(e({ ok: false, error: 'Stopped by the person. Nothing was done. Ask the person before you continue.' })).toBeUndefined();
    expect(e({ ok: false, error: `Stopped. It was cut off part way; nothing more was done. ${CUT_OFF_WORDS}` })).toBe('cut');
    expect(e({ ok: false, error: 'The user did not allow this.' })).toBeUndefined();
    const log = new StepLog();
    log.add({ at: 5, chatId: 'a', call: { tool: 'system_open', app: 'Notes' }, summary: 'Open Notes', ok: true, result: 'Opened.' });
    expect(log.since(new Set(['a']), 5)).toHaveLength(1);
    expect(log.since(new Set(['a']), 6)).toHaveLength(0);
    expect(log.since(new Set(['b']), 0)).toHaveLength(0);
  });
});

describe('the first step of a request', () => {
  it('a plan that stopped part way is only what it did before that', () => {
    const plan = (result: string) => {
      const e = endedStep({ at: 1, chatId: 'c', call: { tool: 'system_ui_plan', app: 'Mail', steps: [] }, summary: '5 steps in Mail, ending with Click button “Send”', ok: true, final: true, result } as unknown as Parameters<typeof endedStep>[0]);
      return stoppedLine({ steps: e ? [e] : [] });
    };
    expect(plan('Stopped at step 1 of 5: That control is not there any more. Step 1 was not done.')).toBe('Stopped. Nothing was done in an app yet.');
    expect(plan('Stopped at step 3 of 5 (steps 1–2 were done): the person sent a new instruction, so steps 3–5 were not run.')).toBe('Stopped. Done: the first 2 steps of 5 in Mail, not the rest.');
    expect(plan('Stopped at step 5 of 5 (steps 1–4 were done): after “Click Send”, nothing changed')).toBe('Stopped. This may have gone through: step 5 of 5 in Mail. Please check; I won\'t do it again.');
    expect(plan('5 steps done.')).toContain('ending with Click button “Send”');
  });

  it('is told once a request, and only for what voice asked for', async () => {
    const { run, replies } = setup();
    // (Each step at its own moment: one fixed 5 ms ahead was before the request where the computer was busy.)
    const done = (chatId: string, ended: EndedStep['ended'] = 'done') => run.stepped({ at: Date.now(), chatId, what: 'Open Notes', ended, final: false });
    done('chat-1');
    await run.take(typed('open notes'));
    done('chat-9');
    done('chat-1', 'cut');
    expect(replies.filter((r) => r.type === 'acted')).toHaveLength(0);
    done('chat-1');
    done('chat-1');
    run.dispose();
    expect(replies.filter((r) => r.type === 'acted')).toHaveLength(1);
  });
});

describe('"wait" and "go on"', () => {
  it('hold what runs and let it go; a stop refuses what waited, a new request lets it go', async () => {
    const { run, calls, replies } = setup();
    void run.take({ type: 'hold' });
    expect(calls).toEqual([]); // nothing runs: nothing to hold
    void run.take({ type: 'go' });
    expect(replies).toEqual([{ type: 'held', on: false, nothing: true }]); // and that is said
    replies.length = 0;
    await run.take(typed('open the expense sheet'));
    calls.length = 0;
    void run.take({ type: 'hold' });
    void run.take({ type: 'go' });
    void run.take({ type: 'go' });
    expect(calls).toEqual(['hold true', 'hold false']);
    void run.take({ type: 'hold' });
    await run.take(typed('no, the other one'));
    expect(calls.slice(2)).toEqual(['hold true', 'hold false', 'followUp no, the other one']);
    void run.take({ type: 'hold' });
    void run.take({ type: 'stop' });
    expect(calls).toContain('hold false stopped');
    run.dispose();
    expect(replies.filter((r) => r.type === 'held')).toEqual([true, false, true, false, true].map((on) => ({ type: 'held', on })));
  });

  it('a wait just after a request is for that request: while its chat is made, while the window is read, while its words wait for their rest', async () => {
    // The chat being made.
    let made = () => {};
    const a = setup({
      createChat: async () => {
        await new Promise<void>((r) => (made = r));
        a.chats.set('chat-1', { busy: false, label: 'Claude' });
        return { id: 'chat-1', label: 'Claude' };
      },
    });
    void a.run.take(typed('email the report to Dana'));
    await tick(5);
    void a.run.take({ type: 'hold' });
    expect(a.replies).toEqual([{ type: 'held', on: true }]);
    made();
    await tick(20);
    expect(a.calls).toEqual(['hold true']);
    void a.run.take({ type: 'go' });
    await a.run.idle();
    expect(a.calls).toEqual(['hold true', 'hold false', 'send email the report to Dana']);
    a.run.dispose();
    // The window being read; then stopped instead: it never goes.
    let read = () => {};
    const b = setup({ lookFirst: () => new Promise<void>((r) => (read = r)) });
    void b.run.take(typed('email the report to Dana'));
    await tick(5);
    void b.run.take({ type: 'hold' });
    read();
    await tick(20);
    void b.run.take({ type: 'stop' });
    await b.run.idle();
    expect(b.calls.filter((c) => c.startsWith('send'))).toEqual([]);
    expect(b.calls).toContain('hold false stopped');
    b.run.dispose();
    // Its words waiting for their rest, with nothing else running and with another task at work.
    for (const busy of [false, true]) {
      const c = setup({}, { timing: { stopStableMs: 500, minWords: 2, unfinishedMs: 120, continueMs: 80 } });
      if (busy) await c.run.take(typed('open the expense sheet'));
      c.calls.length = c.replies.length = 0;
      void c.run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Email the report to Dana.' });
      await tick(20);
      void c.run.take({ type: 'hold' });
      await tick(250);
      expect(c.calls.filter((x) => !x.startsWith('create'))).toEqual(['hold true']);
      expect(c.replies).toEqual([{ type: 'held', on: true }]);
      void c.run.take({ type: 'go' });
      await c.run.idle();
      expect(c.calls.at(-1)).toMatch(/^(send|followUp) Email the report to Dana\.$/);
      c.run.dispose();
    }
  });

  it('only words begun after it let go of it, and what is no work neither waits nor lets go', async () => {
    const { run, calls, replies } = setup({}, { timing: { stopStableMs: 500, minWords: 2, unfinishedMs: 0, continueMs: 0 }, mode: async () => 'Careful from now on.' });
    await run.take(typed('open the expense sheet'));
    void run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'and email' });
    void run.take({ type: 'hold' });
    void run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'and email it to Dana' });
    void run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'be careful' });
    await tick(30);
    expect(calls.filter((c) => /hold false|email/.test(c))).toEqual([]);
    expect(replies).toContainEqual({ type: 'said', agent: 'FriedLiver', text: 'Careful from now on.' });
    void run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'no, the other sheet' });
    await run.idle();
    expect(calls.filter((c) => /hold false|followUp/.test(c))).toEqual(['hold false', 'followUp and email it to Dana', 'followUp no, the other sheet']);
    run.dispose();
  });

  it('ends with the work it held, and is asked about on the screen when nobody can say "go on" any more', async () => {
    const a = setup();
    await a.run.take(typed('open the expense sheet'));
    void a.run.take({ type: 'hold' });
    a.chats.get('chat-1')!.busy = false; // its agent gave up
    await expect.poll(() => a.replies.at(-1), { timeout: 2000 }).toEqual({ type: 'held', on: false, over: true });
    expect(a.calls.slice(-2)).toEqual(['hold true', 'hold false']);
    a.run.dispose();
    // The link is gone, or voice was switched off: held until the person answers; without a way to ask, refused.
    for (const [answer, last] of [[true, 'hold false'], [false, 'hold false stopped'], [undefined, 'hold false stopped']] as const) {
      let say = (_go: boolean) => {};
      const b = setup({}, answer === undefined ? {} : { askHeld: () => new Promise<boolean>((r) => (say = r)) });
      await b.run.take(typed('open the expense sheet'));
      void b.run.take({ type: 'hold' });
      if (answer !== undefined) {
        b.run.left();
        await tick(5);
        expect(b.calls.filter((c) => c.startsWith('hold false'))).toEqual([]);
        expect(b.run.state).toEqual({ working: true, held: true });
        say(answer);
        await tick(5);
      } else b.run.dispose();
      expect(b.calls.filter((c) => c.startsWith('hold')).at(-1)).toBe(last);
      b.run.dispose();
    }
  });

  it('one of two tasks stopped or failed: told that the other works on, so "stop" and "wait" are still for it', async () => {
    const chats = ['one', 'two'];
    const s = setup(
      { chat: (id) => (chats.includes(id) ? { busy: true, label: id } : s.chats.get(id)) },
      {
        crew: {
          names: () => ['Pilot', 'Scout'],
          find: (n: string) => ({ id: n, name: n }),
          route: (t: string) => (/pilot, stop/i.test(t) ? { kind: 'stop', name: 'Pilot' } : /pilot/i.test(t) ? { kind: 'task', name: 'Pilot', text: t.replace(/^(hey )?pilot,? ?/i, '') } : /scout/i.test(t) ? { kind: 'task', name: 'Scout', text: t.replace(/^(hey )?scout,? ?/i, '') } : { kind: 'none' }),
          assign: async (id: string) => ({ chatId: id === 'Pilot' ? 'one' : 'two', into: 'new' }),
          stop: async () => void chats.shift(),
          status: () => '',
        } as unknown as VoiceRunDeps['crew'],
      },
    );
    await s.run.take(typed('hey pilot, work on the API'));
    await s.run.take(typed('hey scout, read the docs'));
    void s.run.take({ type: 'hold' });
    await s.run.take(typed('hey pilot, stop'));
    await tick(5);
    expect(s.replies.find((r) => r.type === 'stopped')).toEqual({ type: 'stopped', working: true });
    expect(s.calls).not.toContain('hold false'); // and the other one is still held
    s.run.dispose();
  });

  it('are messages with nothing in them to start or allow', () => {
    expect(parseVoiceMessage('{"v":1,"type":"hold","text":"open Notes"}')).toEqual({ type: 'hold' });
    expect(parseVoiceMessage('{"v":1,"type":"go","id":"card-1","quiet":"yes"}')).toEqual({ type: 'go' });
  });

  /** One app step through the real requests, with a hold that can be set while it waits. */
  function steps(risk: string, slow = 0, extra: Partial<ToolHost> = {}) {
    let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', agent: 'demo', label: 'c', title: 'T', cwd: '/w', createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 } as ChatView });
    let n = 0;
    let looks = 0;
    let holds = 0;
    let asked = false;
    let gone: Promise<void> | undefined;
    let let_ = () => {};
    const ran: string[] = [];
    let during = async () => {};
    type Hooks = { redirected(): boolean };
    let plan: ((hooks: Hooks) => Promise<string>) | undefined;
    const h = {
      get state() {
        return state;
      },
      policy: () => 'ask',
      dispatch: (a: Parameters<typeof reduce>[1]) => void (state = reduce(state, a)),
      id: (p: string) => `${p}-${++n}`,
      notify: () => {},
      consultation: () => undefined,
      consult: async () => '',
      message: () => {},
      cancel: async () => {},
      held: () => gone,
      holding: () => !!gone,
      holds: () => holds,
      askedToWait: () => asked,
      ...extra,
    } as unknown as ToolHost;
    h.system = {
      settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'careful', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean> }),
      prepare: async () => (looks++ && slow && (await tick(slow)), { tool: 'system_ui_act', target: 'app:Mail', text: 'Press button', summary: 'Press button in Mail', risk, run: async (_s: unknown, hooks: Hooks) => (ran.push('ran'), await during(), plan ? plan(hooks) : 'Done.') }),
      audit: () => {},
      done: () => {},
    } as unknown as SystemHost;
    const requests = new BridgeRequests(h);
    const hold = (quiet = false) => void (holds += quiet ? 0 : 1, asked = !quiet, gone = new Promise<void>((r) => (let_ = () => ((gone = undefined), r()))));
    const card = () => state.chats[0].items.find((i) => i.kind === 'bridge' && i.state === 'awaiting') as { requestId: string } | undefined;
    const call = () => requests.call('c', { tool: 'system_ui_act', app: 'Mail', id: '1', action: 'press' } as Parameters<BridgeRequests['call']>[1], new AbortController().signal);
    return { call, card, hold, count: () => void (holds++, (asked = true)), running: (f: () => Promise<void>) => void (during = f), plan: (f: typeof plan) => void (plan = f), go: () => let_(), requests, ran };
  }

  it('a step allowed while held waits, then goes', async () => {
    const s = steps('app');
    const done = s.call();
    await expect.poll(() => s.card()).toBeTruthy();
    s.hold();
    s.requests.answer(s.card()!.requestId, 'allow');
    await tick(30);
    expect(s.ran).toEqual([]);
    s.go();
    await done;
    expect(s.ran).toEqual(['ran']);
  });

  it('a hold for a noise takes no yes away, and one that turned out to be "wait" does', async () => {
    for (const risk of ['send', 'money', 'caution', 'app'])
      for (const real of [false, true]) {
        const s = steps(risk);
        const done = s.call();
        done.catch(() => {});
        await expect.poll(() => s.card()).toBeTruthy();
        s.hold(true);
        s.requests.answer(s.card()!.requestId, 'allow');
        await tick(20);
        expect(s.ran).toEqual([]);
        if (real) s.count();
        s.go();
        if (real && risk !== 'app') await expect(done).rejects.toThrow(HELD_SINCE);
        else expect((await done, s.ran)).toEqual(['ran']);
      }
  });

  it('a quiet hold is told as one, and its end never ends a wait the person asked for', async () => {
    const { run, calls, replies } = setup({ hold: (on, stopped, quiet) => void calls.push(`hold ${on}${stopped ? ' stopped' : ''}${quiet ? ' quiet' : ''}`) });
    await run.take(typed('open the expense sheet'));
    calls.length = replies.length = 0;
    void run.take({ type: 'hold', quiet: true });
    void run.take({ type: 'go', quiet: true });
    void run.take({ type: 'hold', quiet: true });
    void run.take({ type: 'hold' });
    void run.take({ type: 'go', quiet: true });
    expect(calls).toEqual(['hold true quiet', 'hold false', 'hold true quiet', 'hold true']);
    expect(replies.map((r) => ({ ...r, type: undefined }))).toEqual([{ on: true, quiet: true }, { on: false, quiet: true }, { on: true, quiet: true }, { on: true }, { on: true }]);
    expect(run.state.held).toBe(true);
    void run.take({ type: 'go' });
    expect(replies.at(-1)).toEqual({ type: 'held', on: false });
    run.dispose();
    // The core counts only what was asked for; a wait said during a quiet hold is one.
    const core = Object.assign(Object.create(AgentCore.prototype) as AgentCore, { holds: 0 }) as unknown as { hold: AgentCore['hold']; holds: number; holding?: { asked: boolean } };
    core.hold(true, false, true);
    expect([core.holds, core.holding?.asked]).toEqual([0, false]);
    core.hold(true);
    expect([core.holds, core.holding?.asked]).toEqual([1, true]);
    core.hold(false);
    expect(core.holding).toBeUndefined();
  });

  it('a plan cut off by a noise is told as that, not as a new instruction, and one cut off by "wait" as that', async () => {
    for (const real of [false, true]) {
      const s = steps('app');
      s.plan(async (hooks) => {
        s.hold(true);
        const cut = hooks.redirected();
        if (real) s.count();
        s.go();
        return cut ? 'Stopped at step 2 of 3 (step 1 was done): the person sent a new instruction, so steps 2–3 were not run.' : 'Done.';
      });
      const done = s.requests.call('c', { tool: 'system_ui_plan', app: 'Mail', steps: [] } as unknown as Parameters<BridgeRequests['call']>[1], new AbortController().signal);
      await expect.poll(() => s.card()).toBeTruthy();
      s.requests.answer(s.card()!.requestId, 'allow');
      expect(await done).toMatch(real ? /The person asked you to wait/ : /because a voice was heard.*nobody sent a new request/);
    }
  });

  it('a plan cut off by "wait" comes back only at "go on", told to do the rest, so that its agent does not end meanwhile', async () => {
    const s = steps('app');
    s.plan(async (hooks) => {
      s.hold();
      return hooks.redirected() ? 'Stopped at step 2 of 3 (step 1 was done).' : 'Done.';
    });
    let back = '';
    const done = s.requests.call('c', { tool: 'system_ui_plan', app: 'Mail', steps: [] } as unknown as Parameters<BridgeRequests['call']>[1], new AbortController().signal).then((r) => (back = String(r)));
    await expect.poll(() => s.card()).toBeTruthy();
    s.requests.answer(s.card()!.requestId, 'allow');
    await expect.poll(() => s.ran).toEqual(['ran']);
    await tick(60);
    expect(back).toBe('');
    s.go();
    await done;
    expect(back).toMatch(/has now said to go on\. Read the window again and do the rest now/);
  });

  it('says that a step still ends only when one acts, not when it waits for a yes', async () => {
    for (const acting of [false, true]) {
      const { run, replies } = setup({ stepping: () => true, acting: () => acting });
      await run.take(typed('open the expense sheet'));
      void run.take({ type: 'hold' });
      expect(replies.at(-1)).toEqual({ type: 'held', on: true, ...(acting ? { running: true } : {}) });
      run.dispose();
    }
    let end = () => {};
    const s = steps('app');
    s.running(() => new Promise<void>((r) => (end = r)));
    const done = s.call();
    await expect.poll(() => s.card()).toBeTruthy();
    expect(s.requests.acting('c')).toBe(false);
    s.requests.answer(s.card()!.requestId, 'allow');
    await expect.poll(() => s.requests.acting('c')).toBe(true);
    end();
    await done;
    expect(s.requests.acting('c')).toBe(false);
  });

  it('but one that cannot be taken back is asked about again: "go on" is not its yes', async () => {
    for (const risk of ['send', 'money', 'caution']) {
      const s = steps(risk);
      const done = s.call();
      done.catch(() => {});
      await expect.poll(() => s.card()).toBeTruthy();
      s.hold();
      s.requests.answer(s.card()!.requestId, 'allow');
      await tick(20);
      s.go();
      await expect(done).rejects.toThrow(HELD_SINCE);
      expect(s.ran).toEqual([]);
    }
  });

  it('a click on Allow after the "wait" is the latest word: it ends the wait and the step is done, once', async () => {
    for (const risk of ['send', 'money', 'app']) {
      const s = steps(risk, 0, { goOn: () => s.go() });
      const done = s.call();
      await expect.poll(() => s.card()).toBeTruthy();
      s.hold();
      s.requests.answer(s.card()!.requestId, 'allow');
      await done;
      expect(s.ran, risk).toEqual(['ran']);
    }
  });

  it('also when it is said while an approved step is looked at a second time, even if it is over by then', async () => {
    for (const risk of ['send', 'money', 'caution', 'app'])
      for (const short of [false, true]) {
        const s = steps(risk, 60);
        const done = s.call().then(
          () => 'done',
          (e: Error) => e.message,
        );
        await expect.poll(() => s.card()).toBeTruthy();
        s.requests.answer(s.card()!.requestId, 'allow');
        await tick(20); // the second look is on its way
        s.hold();
        if (short) s.go();
        await tick(100);
        if (!short) expect(s.ran, risk).toEqual([]);
        s.go();
        expect(await done, risk).toBe(risk === 'app' ? 'done' : HELD_SINCE);
        expect(s.ran, risk).toEqual(risk === 'app' ? ['ran'] : []);
      }
  });

  it('a browser step waits as a step in an app does', async () => {
    for (const [button, runs] of [['Next page', 1], ['Place order', 0]] as const) {
      const clicked: string[] = [];
      const s = steps('app', 0, {
        browser: async () => (clicked.push('b'), 'clicked'),
        browserTarget: async () => ({ label: button, what: `button “${button}”`, around: runs ? '' : 'Total $90', origin: 'https://shop.test' }),
        browserPage: async () => ({ origin: 'https://shop.test', password: false }),
      } as unknown as Partial<ToolHost>);
      const done = s.requests.call('c', { tool: 'browser_click', text: button } as Parameters<BridgeRequests['call']>[1], new AbortController().signal).catch(() => {});
      await expect.poll(() => s.card()).toBeTruthy();
      s.hold();
      s.requests.answer(s.card()!.requestId, 'allow');
      await tick(40);
      expect(clicked).toEqual([]);
      s.go();
      await done;
      expect(clicked).toHaveLength(runs);
    }
  });
});

describe('the hold in the core', () => {
  /** AgentCore's own hold, bridgeCall and repeatJob, over requests that only note what reached them. */
  function core(busy: boolean) {
    const ran: string[] = [];
    const c = Object.create(AgentCore.prototype) as AgentCore & Record<string, unknown>;
    Object.assign(c, {
      stopping: new Set(), discussing: new Set(), jobRecords: new Map(), appSteps: new Map(), holds: 0,
      chat: () => ({ id: 'c', busy, items: [] }),
      steerWaiting: () => {},
      options: { system: { controlsNow: async () => [], runs: async () => true } },
      requests: { hasBegun: () => false, call: async (_id: string, call: { tool: string; url?: string; app?: string }) => (ran.push(call.app ?? call.url ?? call.tool), 'Done.') },
    });
    return { c, ran };
  }
  const signal = () => new AbortController().signal;

  it('an agent whose tool call may have run out of time during a long wait: its step is not done at "go on"', async () => {
    vi.useFakeTimers();
    try {
      for (const [busy, ms, runs] of [[true, 5_000, 1], [true, 61_000, 0], [false, 61_000, 1]] as const) {
        const { c, ran } = core(busy); // not busy: the person's own command or saved job, which nobody gives up on
        c.hold(true);
        const step = c.bridgeCall('c', { tool: 'system_open', app: 'Notes' }, signal()).then(() => 'done', (e: Error) => e.message);
        await vi.advanceTimersByTimeAsync(ms);
        expect(ran).toEqual([]);
        c.hold(false);
        const said = await step;
        expect(ran, `${busy} ${ms}`).toHaveLength(runs);
        if (!runs) expect(said).toMatch(/Nothing was done\. Read the window again/);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('a saved job stops between its steps, goes on at "go on", and is refused by a stop', async () => {
    const steps = ['One', 'Two', 'Three'].map((app) => ({ do: 'call' as const, call: { tool: 'system_open' as const, app } }));
    for (const stopped of [false, true]) {
      const { c, ran } = core(false);
      const { requests } = c as unknown as { requests: { call: (id: string, call: { app?: string }) => Promise<string> } };
      const inner = requests.call;
      requests.call = async (id, call) => {
        if (call.app === 'Two') c.hold(true); // said while the second step is done
        return inner(id, call);
      };
      const job = c.repeatJob('c', { name: 'morning', asked: '', steps, savedAt: 0 } as unknown as Parameters<AgentCore['repeatJob']>[1], signal()).then(() => 'done', (e: unknown) => (e instanceof JobStopped ? `stopped after ${e.done}` : String(e)));
      await tick(50);
      expect(ran.filter((x) => x !== 'system_focus').at(-1)).toBe('Two');
      c.hold(false, stopped);
      expect(await job).toBe(stopped ? 'stopped after 2' : 'done');
      expect(ran.includes('Three')).toBe(!stopped);
    }
  });
});
