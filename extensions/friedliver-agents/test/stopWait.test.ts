// "Stop" and "wait" said while work runs (docs/VOICE.md, "Stop without her name"): the stop acts at once whatever is
// still being handed over, says what was already done from FriedLiver's own record, and what cannot be taken back and may
// have happened is said to be so; "wait" lets no step begin until "go on", and never lets a yes given before it count.
import { describe, expect, it } from 'vitest';
import { CUT_OFF_WORDS, HELD_SINCE, BridgeRequests, type SystemHost, type ToolHost } from '../src/host/bridgeRequests';
import { endedStep, StepLog } from '../src/host/stepLog';
import { VoiceRun, type VoiceCore, type VoiceRunDeps } from '../src/host/voiceRun';
import { EMPTY_STATE, reduce, type AppState, type ChatView } from '../src/shared/model';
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
  it('is told once a request, and only for what voice asked for', async () => {
    const { run, replies } = setup();
    const at = Date.now() + 5;
    const done = (chatId: string, ended: EndedStep['ended'] = 'done') => run.stepped({ at, chatId, what: 'Open Notes', ended, final: false });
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
    expect(replies).toEqual([]);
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

  it('are messages with nothing in them to start or allow', () => {
    expect(parseVoiceMessage('{"v":1,"type":"hold","text":"open Notes"}')).toEqual({ type: 'hold' });
    expect(parseVoiceMessage('{"v":1,"type":"go","id":"card-1"}')).toEqual({ type: 'go' });
  });

  /** One app step through the real requests, with a hold that can be set while it waits. */
  function steps(risk: string) {
    let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', agent: 'demo', label: 'c', title: 'T', cwd: '/w', createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 } as ChatView });
    let n = 0;
    let gone: Promise<void> | undefined;
    let let_ = () => {};
    const ran: string[] = [];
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
    } as unknown as ToolHost;
    h.system = {
      settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'careful', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean> }),
      prepare: async () => ({ tool: 'system_ui_act', target: 'app:Mail', text: 'Press button', summary: 'Press button in Mail', risk, run: async () => (ran.push('ran'), 'Done.') }),
      audit: () => {},
      done: () => {},
    } as unknown as SystemHost;
    const requests = new BridgeRequests(h);
    const hold = () => void (gone = new Promise<void>((r) => (let_ = () => ((gone = undefined), r()))));
    const card = () => state.chats[0].items.find((i) => i.kind === 'bridge' && i.state === 'awaiting') as { requestId: string } | undefined;
    const call = () => requests.call('c', { tool: 'system_ui_act', app: 'Mail', id: '1', action: 'press' } as Parameters<BridgeRequests['call']>[1], new AbortController().signal);
    return { call, card, hold, go: () => let_(), requests, ran };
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
});
