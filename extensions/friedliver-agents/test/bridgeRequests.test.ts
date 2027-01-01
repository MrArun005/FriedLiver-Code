import { approvalOf } from '../src/shared/approval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXTERNAL_CLIENT } from '../src/bridge/protocol';
import { ANSWER_YOURSELF, BLOCKED_AFTER_MS, BridgeRequests, MAX_WAITING_PER_CHAT, WENT_ON, type SystemHost, type ToolHost } from '../src/host/bridgeRequests';
import { BRIDGE_TIMEOUT_MS, EMPTY_STATE, reduce, type Action, type AppState, type ChatView } from '../src/shared/model';
import { DO_IT_FIRST } from '../src/shared/habits';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { memoryPermissions, memoryStore } from './helpers';

const chat = (id: string, over: Partial<ChatView> = {}): ChatView => ({
  id,
  agent: 'demo',
  label: id,
  title: 'Task',
  cwd: '/w',
  createdAt: 0,
  busy: false,
  changedFiles: 0,
  items: [],
  depth: 0,
  files: [],
  lastActivity: 0,
  turns: 0,
  ...over,
});

function host(policy: 'ask' | 'allow' | 'off' = 'ask') {
  let state: AppState = [chat('chat-1'), chat('chat-2')].reduce((s, c) => reduce(s, { t: 'created', chat: c }), EMPTY_STATE);
  let n = 0;
  const h: ToolHost = {
    get state() {
      return state;
    },
    policy: () => policy,
    dispatch: (action: Action) => {
      state = reduce(state, action);
    },
    id: (prefix) => `${prefix}-${++n}`,
    notify: () => {},
    consultation: () => undefined,
    consult: async () => 'answer',
    message: () => {},
    cancel: async () => {},
  };
  return h;
}

describe('agent requests waiting on the user', () => {
  it(`holds at most ${MAX_WAITING_PER_CHAT} per chat and refuses the rest`, async () => {
    const h = host();
    const requests = new BridgeRequests(h);
    const signal = new AbortController().signal;
    const waiting = Array.from({ length: MAX_WAITING_PER_CHAT }, () => requests.call('chat-1', { tool: 'read_chat', chatId: 'chat-2' }, signal));
    await expect(requests.call('chat-1', { tool: 'read_chat', chatId: 'chat-2' }, signal)).rejects.toThrow(/already wait for the user/);
    const items = h.state.chats[0].items.filter((i) => i.kind === 'bridge');
    expect(items).toHaveLength(MAX_WAITING_PER_CHAT);

    // Another chat still gets its own requests through, and answering frees a slot.
    const other = requests.call('chat-2', { tool: 'read_chat', chatId: 'chat-1' }, signal);
    for (const i of items) if (i.kind === 'bridge') requests.answer(i.requestId, 'deny');
    await Promise.all(waiting.map((w) => expect(w).rejects.toThrow(/did not allow/)));
    const next = requests.call('chat-1', { tool: 'read_chat', chatId: 'chat-2' }, signal);
    const latest = h.state.chats[0].items.filter((i) => i.kind === 'bridge').at(-1);
    if (latest?.kind === 'bridge') requests.answer(latest.requestId, 'allow');
    await expect(next).resolves.toContain('chat-2');
    requests.settle('chat-2', true);
    await expect(other).rejects.toThrow(/ended before the user answered/);
  });

  it('never waits under "allow"', async () => {
    const requests = new BridgeRequests(host('allow'));
    const signal = new AbortController().signal;
    for (let i = 0; i < MAX_WAITING_PER_CHAT + 2; i++) {
      await expect(requests.call('chat-1', { tool: 'read_chat', chatId: 'chat-2' }, signal)).resolves.toContain('chat-2');
    }
  });
});

describe('an agent handing its work to another', () => {
  const ask = { tool: 'ask_agent', agent: 'codex', prompt: 'Write the file' } as const;
  function appHost(said: string, policy: 'ask' | 'allow' = 'allow') {
    const h = host(policy);
    h.dispatch({ t: 'items', chatId: 'chat-1', items: [{ kind: 'user', text: said, images: [] }] });
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    h.system = {
      settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', tools }),
      prepare: async () => ({ target: 'app:Editor', text: 'Open Editor', summary: 'Open Editor', risk: 'none', run: async () => 'Opened Editor.' }),
      audit: () => {},
      done: () => {},
    } as unknown as SystemHost;
    const asked: string[] = [];
    h.consult = async (_from, agent) => (asked.push(agent), 'answer');
    const requests = new BridgeRequests(h);
    const signal = new AbortController().signal;
    return { h, asked, requests, call: (c: Parameters<BridgeRequests['call']>[1]) => requests.call('chat-1', c, signal) };
  }

  it('is sent back to do app work itself, with no card, until it tried', async () => {
    const { h, asked, call } = appHost('Save the total in total.txt', 'ask');
    await expect(call(ask)).rejects.toThrow(DO_IT_FIRST);
    await expect(call({ ...ask, agent: 'gemini' })).rejects.toThrow(DO_IT_FIRST);
    expect(h.state.chats[0].items.filter((i) => i.kind === 'bridge')).toEqual([]);
    h.policy = () => 'allow';
    await call({ tool: 'system_open', app: 'Editor' });
    await expect(call(ask)).resolves.toBe('answer');
    expect(asked).toEqual(['codex']);
    // The person's next request starts over.
    h.dispatch({ t: 'items', chatId: 'chat-1', items: [{ kind: 'user', text: 'Now the average', images: [] }] });
    await expect(call(ask)).rejects.toThrow(DO_IT_FIRST);
  });

  it('asks at once when the person spoke of another agent, or answers the offer of one', async () => {
    for (const said of ['Ask Codex to check this', 'get a second opinion on the plan', 'let another agent do it']) await expect(appHost(said).call(ask), said).resolves.toBe('answer');
    // A folder, an address or a file with such a name is not one.
    for (const said of ['Save it in /tmp/claude-0/work.', 'Open http://localhost/gemini/x and copy it', 'Fix the typo in review.txt', 'Put it in C:\\Codex\\notes'])
      await expect(appHost(said).call(ask), said).rejects.toThrow(DO_IT_FIRST);
    const { h, call } = appHost('Save the total');
    h.dispatch({ t: 'items', chatId: 'chat-1', items: [{ kind: 'agent', text: 'Shall I ask Codex?' }, { kind: 'user', text: 'yes', images: [] }] });
    await expect(call(ask)).resolves.toBe('answer');
  });

  it('asks at once from a chat that edits and runs things itself, or with app control off', async () => {
    const { h, call } = appHost('Fix the parser');
    h.dispatch({ t: 'items', chatId: 'chat-1', items: [{ kind: 'tool', id: 't1', title: 'Edit parser.ts', toolKind: 'edit', locations: [] }] });
    await expect(call(ask)).resolves.toBe('answer');
    const off = appHost('Fix the parser');
    off.h.system = undefined;
    await expect(off.call(ask)).resolves.toBe('answer');
  });
});

describe('an agent waiting on one that waits for the person', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** chat-1 asked chat-2, whose turn goes on until `finish`. */
  function consulting(policy: 'ask' | 'allow' = 'allow') {
    const h = host(policy);
    let finish!: (text: string) => void;
    const cancelled: string[] = [];
    h.cancel = async (id) => void cancelled.push(id);
    h.consult = (_from, _agent, text, _to, started) => {
      started('chat-2');
      h.dispatch({ t: 'items', chatId: 'chat-2', items: [{ kind: 'link', linkId: 'l', role: 'consulted', chatId: 'chat-1', agent: 'demo', label: 'chat-1', text, by: 'agent' }] });
      return new Promise((resolve) => (finish = resolve));
    };
    const requests = new BridgeRequests(h);
    const own = new AbortController();
    const asked = requests.call('chat-1', { tool: 'ask_agent', agent: 'demo', prompt: 'Do it' }, own.signal);
    const card = () => h.state.chats[1].items.filter((i) => i.kind === 'bridge').at(-1) as { requestId: string; state: string };
    return { h, requests, asked, own, cancelled, card, finish: (t: string) => finish(t) };
  }

  it('hears what the other waits for and what it did, while the card keeps its whole time', async () => {
    const { h, requests, asked, own, cancelled, card, finish } = consulting();
    await vi.advanceTimersByTimeAsync(0);
    h.dispatch({ t: 'items', chatId: 'chat-2', items: [
      { kind: 'bridge', requestId: 'b0', tool: 'system_open', target: { system: 'app:Editor' }, text: 'Open Editor', state: 'allowed' },
      { kind: 'agent', text: 'The text is in, saving next.' },
    ] });
    h.policy = () => 'ask';
    h.remember = async (f) => f;
    const step = requests.call('chat-2', { tool: 'remember', fact: 'Saved' }, new AbortController().signal);
    const start = Date.now();
    const said = await Promise.all([asked, vi.advanceTimersByTimeAsync(BLOCKED_AFTER_MS + 1000)]).then(([t]) => t);
    expect(Date.now() - start).toBeLessThan(15_000);
    expect(said).toMatch(/\(chat-2\) has not finished: it waits for the person/);
    expect(said).toContain('remember a fact for every agent: Saved');
    expect(said).toContain('Open Editor');
    expect(said).toContain('The text is in, saving next.');
    // The asker's call is over: neither its end nor the wait answers the card or stops the other agent.
    own.abort();
    requests.settle('chat-1', false);
    await vi.advanceTimersByTimeAsync(BRIDGE_TIMEOUT_MS - BLOCKED_AFTER_MS - 5000);
    expect(card().state).toBe('awaiting');
    expect(cancelled).toEqual([]);
    requests.answer(card().requestId, 'allow');
    await expect(step).resolves.toBe(`${WENT_ON}\n\nRemembered: Saved`);
    finish('done');
    await vi.advanceTimersByTimeAsync(0);
    await expect(requests.call('chat-2', { tool: 'list_agents' }, own.signal)).resolves.not.toContain(WENT_ON);
  });

  it('nobody answering is still a no, and stopping the asker still stops the other agent', async () => {
    const { h, requests, asked, cancelled, card } = consulting();
    h.remember = async (f) => f;
    h.policy = () => 'ask';
    await vi.advanceTimersByTimeAsync(0);
    const step = requests.call('chat-2', { tool: 'remember', fact: 'Saved' }, new AbortController().signal).catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(BLOCKED_AFTER_MS + 1000);
    await asked;
    requests.settle('chat-1', true);
    expect(cancelled).toEqual(['chat-2']);
    await vi.advanceTimersByTimeAsync(BRIDGE_TIMEOUT_MS);
    expect(card().state).toBe('denied');
    expect(await step).toMatch(/Nobody answered/);
  });

  it('waits on while the person answers in time, and for as long as the other works', async () => {
    const { h, requests, asked, card, finish } = consulting();
    h.remember = async (f) => f;
    h.policy = () => 'ask';
    await vi.advanceTimersByTimeAsync(0);
    const step = requests.call('chat-2', { tool: 'remember', fact: 'Saved' }, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(BLOCKED_AFTER_MS - 2000);
    requests.answer(card().requestId, 'allow');
    await expect(step).resolves.toBe('Remembered: Saved');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    finish('the answer');
    await expect(asked).resolves.toBe('the answer');
  });

  it('does not let the asked agent pass it on through a card in its own chat', async () => {
    const { h, requests, asked, finish } = consulting();
    await vi.advanceTimersByTimeAsync(0);
    h.dispatch({ t: 'created', chat: chat('chat-3') });
    h.policy = () => 'ask';
    const signal = new AbortController().signal;
    await expect(requests.call('chat-2', { tool: 'ask_agent', agent: 'codex', prompt: 'x' }, signal)).rejects.toThrow(ANSWER_YOURSELF);
    await expect(requests.call('chat-2', { tool: 'send_to_chat', chatId: 'chat-3', message: 'x' }, signal)).rejects.toThrow(ANSWER_YOURSELF);
    expect(h.state.chats[1].items.filter((i) => i.kind === 'bridge')).toEqual([]);
    finish('done');
    await asked;
  });
});

describe('browser tools', () => {
  function browserHost(approval?: 'ask' | 'edits' | 'full', policy: 'ask' | 'allow' | 'off' = 'ask') {
    const h = host(policy);
    if (approval) h.dispatch({ t: 'approval', chatId: 'chat-1', level: approval });
    const done: string[] = [];
    h.browser = async (_chatId, call) => {
      done.push('url' in call ? `${call.tool} ${call.url}` : call.tool);
      return 'ok';
    };
    return { h, done, requests: new BridgeRequests(h), signal: new AbortController().signal };
  }
  const bridgeItems = (h: ToolHost) => h.state.chats[0].items.filter((i) => i.kind === 'bridge');

  it('looks without asking', async () => {
    const { h, done, requests, signal } = browserHost();
    for (const tool of ['browser_snapshot', 'browser_screenshot', 'browser_console'] as const) await expect(requests.call('chat-1', { tool }, signal)).resolves.toBe('ok');
    expect(done).toEqual(['browser_snapshot', 'browser_screenshot', 'browser_console']);
    expect(bridgeItems(h)).toHaveLength(0);
  });

  it('waits for the user before acting, and does nothing when denied', async () => {
    const { h, done, requests, signal } = browserHost('edits');
    const click = requests.call('chat-1', { tool: 'browser_click', text: 'Sign in' }, signal);
    const [item] = bridgeItems(h);
    expect(item).toMatchObject({ tool: 'browser_click', target: { browser: true }, text: '"Sign in"', state: 'awaiting' });
    expect(done).toEqual([]);
    if (item.kind === 'bridge') requests.answer(item.requestId, 'deny');
    await expect(click).rejects.toThrow(/did not allow/);
    expect(done).toEqual([]);
  });

  it('acts at once on Full auto, and still records it in the chat', async () => {
    const { h, done, requests, signal } = browserHost('full');
    await expect(requests.call('chat-1', { tool: 'browser_open', url: 'localhost:3000' }, signal)).resolves.toBe('ok');
    expect(done).toEqual(['browser_open http://localhost:3000/']);
    expect(bridgeItems(h)).toEqual([expect.objectContaining({ tool: 'browser_open', text: 'http://localhost:3000/', state: 'allowed' })]);
  });

  it('asks even when agent-to-agent calls are on "allow": only Full auto skips it', async () => {
    const { h, requests, signal } = browserHost(undefined, 'allow');
    void requests.call('chat-1', { tool: 'browser_reload' }, signal).catch(() => {});
    expect(bridgeItems(h)).toEqual([expect.objectContaining({ state: 'awaiting' })]);
  });

  it('refuses file:, javascript: and the like before asking anyone', async () => {
    const { h, done, requests, signal } = browserHost('full');
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'chrome://gpu', 'devtools://x']) {
      await expect(requests.call('chat-1', { tool: 'browser_open', url }, signal)).rejects.toThrow(/only http and https/);
    }
    expect(done).toEqual([]);
    expect(bridgeItems(h)).toHaveLength(0);
  });

  it('"Allow for this chat" covers later browser actions, not other agents', async () => {
    const { h, done, requests, signal } = browserHost();
    const first = requests.call('chat-1', { tool: 'browser_back' }, signal);
    const [item] = bridgeItems(h);
    if (item.kind === 'bridge') requests.answer(item.requestId, 'allowChat');
    await first;
    await expect(requests.call('chat-1', { tool: 'browser_type', selector: '#q', text: 'hi' }, signal)).resolves.toBe('ok');
    expect(done).toEqual(['browser_back', 'browser_type']);
    void requests.call('chat-1', { tool: 'read_chat', chatId: 'chat-2' }, signal).catch(() => {});
    expect(bridgeItems(h).at(-1)).toMatchObject({ tool: 'read_chat', state: 'awaiting' });
  });

  it('says so when the editor has no browser, and is off with the other tools', async () => {
    const requests = new BridgeRequests(host());
    const signal = new AbortController().signal;
    await expect(requests.call('chat-1', { tool: 'browser_snapshot' }, signal)).rejects.toThrow(/isn't available/);
    const off = browserHost('full', 'off');
    await expect(off.requests.call('chat-1', { tool: 'browser_snapshot' }, signal)).rejects.toThrow(/turned off/);
  });
});

describe('browser requests whose world changed while the user decided', () => {
  function setup() {
    let policy: 'ask' | 'off' = 'ask';
    const h = host();
    h.policy = () => policy;
    const done: string[] = [];
    h.browser = async (_c, call) => (done.push(call.tool), 'ok');
    const requests = new BridgeRequests(h);
    const signal = new AbortController().signal;
    const pending = requests.call('chat-1', { tool: 'browser_reload' }, signal);
    const item = h.state.chats[0].items.find((i) => i.kind === 'bridge')!;
    return { h, done, requests, pending, id: item.kind === 'bridge' ? item.requestId : '', off: () => (policy = 'off') };
  }

  it('does nothing when the tools are turned off mid-approval, even if allowed', async () => {
    const s = setup();
    s.off();
    s.requests.answer(s.id, 'allow');
    await expect(s.pending).rejects.toThrow(/turned off/);
    expect(s.done).toEqual([]);
  });

  it('refuseAll denies everything waiting', async () => {
    const s = setup();
    s.off();
    s.requests.refuseAll();
    await expect(s.pending).rejects.toThrow(/ended before the user answered/);
    expect(s.done).toEqual([]);
  });

  it('does nothing when the chat closed mid-approval', async () => {
    const s = setup();
    s.h.dispatch({ t: 'closed', chatId: 'chat-1' });
    s.requests.answer(s.id, 'allow');
    await expect(s.pending).rejects.toThrow(/closed/);
    expect(s.done).toEqual([]);
  });
});

describe('the external client (Claude Code outside FriedLiver)', () => {
  const S1 = `${EXTERNAL_CLIENT}:${'1'.repeat(32)}`;
  const S2 = `${EXTERNAL_CLIENT}:${'2'.repeat(32)}`;
  const ext = (auto = false) => {
    const h = host();
    const done: string[] = [];
    const asks: { requestId: string; title: string; detail?: string }[] = [];
    const page = { origin: 'http://localhost:3000', password: false };
    h.browser = async (_c, call) => (done.push(call.tool), 'ok');
    h.notify = (a) => void asks.push(a);
    h.externalAutoApprove = () => auto;
    h.browserPage = async () => ({ ...page });
    return { h, done, asks, page, requests: new BridgeRequests(h), signal: new AbortController().signal };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('reaches only the browser tools: not the chats, not the computer (system_*)', async () => {
    const { requests, signal } = ext(true);
    for (const call of [{ tool: 'list_chats' }, { tool: 'list_agents' }, { tool: 'read_chat', chatId: 'chat-1' }, { tool: 'system_clipboard_read' }] as const) {
      await expect(requests.call(S1, call, signal)).rejects.toThrow(/Only the browser_\* tools/);
    }
  });

  it('may paint without asking, but keeps no file among the person\'s own', async () => {
    const { done, requests, signal } = ext(true);
    const marks = [{ box: [0, 0, 9, 9] as [number, number, number, number], fill: '#000000' }];
    await expect(requests.call(S1, { tool: 'browser_draw', marks, saveAs: 'x' }, signal)).rejects.toThrow(/Only FriedLiver's own chats/);
    await expect(requests.call(S1, { tool: 'browser_blender', scene: { things: [{ shape: 'cube' }] }, saveAs: 'x' }, signal)).rejects.toThrow(/Only FriedLiver's own chats/);
    expect(done).toEqual([]);
    await expect(requests.call(S1, { tool: 'browser_draw', marks }, signal)).resolves.toBe('ok');
  });

  it('asks before acting, saying what and where, and does nothing when denied', async () => {
    const { done, asks, requests, signal } = ext();
    await expect(requests.call(S1, { tool: 'browser_snapshot' }, signal)).resolves.toBe('ok');
    const click = requests.call(S1, { tool: 'browser_click', text: 'Buy\u202enow\n' + 'x'.repeat(300) }, signal);
    await tick();
    expect(asks[0].title).toBe('Claude Code wants to click in the browser');
    expect(asks[0].detail).toMatch(/^http:\/\/localhost:3000: click "Buy now x+…"$/);
    expect(asks[0].detail!.length).toBeLessThan(160);
    requests.answer(asks[0].requestId, 'deny');
    await expect(click).rejects.toThrow(/did not allow/);
    expect(done).toEqual(['browser_snapshot']);
  });

  it('shows the URL it opens and the text it types, but never a password', async () => {
    const { asks, page, requests, signal } = ext();
    void requests.call(S1, { tool: 'browser_open', url: 'https://bank.example/pay' }, signal).catch(() => {});
    void requests.call(S1, { tool: 'browser_type', selector: '#q', text: 'hello' }, signal).catch(() => {});
    await tick();
    page.password = true;
    void requests.call(S2, { tool: 'browser_type', selector: '#pw', text: 'hunter2' }, signal).catch(() => {});
    await tick();
    expect(asks.map((a) => a.detail)).toEqual([
      'https://bank.example: open https://bank.example/pay',
      'http://localhost:3000: type "hello" into #q',
      'http://localhost:3000: type •••••••• (a password field) into #pw',
    ]);
    expect(JSON.stringify(asks)).not.toContain('hunter2');
  });

  it('"Allow for this session" holds for that MCP session on that origin only', async () => {
    const { done, asks, page, requests, signal } = ext();
    const first = requests.call(S1, { tool: 'browser_reload' }, signal);
    await tick();
    requests.answer(asks[0].requestId, 'allowChat');
    await first;
    await expect(requests.call(S1, { tool: 'browser_back' }, signal)).resolves.toBe('ok');
    expect(asks).toHaveLength(1);
    void requests.call(S2, { tool: 'browser_back' }, signal).catch(() => {});
    await tick();
    expect(asks).toHaveLength(2);
    page.origin = 'https://other.example';
    void requests.call(S1, { tool: 'browser_back' }, signal).catch(() => {});
    await tick();
    expect(asks).toHaveLength(3);
    expect(done).toEqual(['browser_reload', 'browser_back']);
    requests.forgetExternal();
    page.origin = 'http://localhost:3000';
    void requests.call(S1, { tool: 'browser_back' }, signal).catch(() => {});
    await tick();
    expect(asks).toHaveLength(4);
  });

  it('never acts on another origin than the one approved, once or for the session', async () => {
    const { h, done, asks, page, requests, signal } = ext();
    const origins: (string | undefined)[] = [];
    h.browser = async (_c, call, _s, expect) => (done.push(call.tool), origins.push(expect), 'ok');
    const click = requests.call(S1, { tool: 'browser_click', text: 'Next' }, signal);
    await tick();
    page.origin = 'https://evil.example';
    requests.answer(asks[0].requestId, 'allowChat');
    await expect(click).rejects.toThrow('The page changed to https://evil.example after you approved; ask again.');
    page.origin = 'http://localhost:3000';
    await expect(requests.call(S1, { tool: 'browser_type', selector: '#q', text: 'x' }, signal)).resolves.toBe('ok');
    expect(origins).toEqual(['http://localhost:3000']);
    expect(done).toEqual(['browser_type']);
  });

  it('auto-approves only by setting, and URL rules still apply', async () => {
    const auto = ext(true);
    await expect(auto.requests.call(S1, { tool: 'browser_open', url: 'localhost:3000' }, auto.signal)).resolves.toBe('ok');
    await expect(auto.requests.call(S1, { tool: 'browser_open', url: 'file:///etc/passwd' }, auto.signal)).rejects.toThrow(/only http and https/);
    expect(auto.asks).toEqual([]);
  });
});

describe('"Always allow", remembered for every chat and later session', () => {
  const S1 = `${EXTERNAL_CLIENT}:${'1'.repeat(32)}`;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  function setup(store = memoryPermissions()) {
    const h = host();
    const done: { tool: string; chatId: string; expect?: string }[] = [];
    const asks: { chatId: string; requestId: string; title: string; detail?: string; always?: string }[] = [];
    const page = { origin: 'https://www.irctc.co.in', password: false };
    h.browser = async (chatId, call, _s, expect) => (done.push({ tool: call.tool, chatId, expect }), 'ok');
    h.browserPage = async () => ({ ...page });
    h.lookup = async () => ['93.184.216.34'];
    h.notify = (a) => void asks.push(a);
    h.permissions = store;
    return { h, done, asks, page, store, requests: new BridgeRequests(h), signal: new AbortController().signal };
  }
  const bridgeItems = (h: ToolHost, chatId = 'chat-1') => h.state.chats.find((c) => c.id === chatId)!.items.filter((i) => i.kind === 'bridge');

  it('remembers a website by its exact origin, for every chat, and rechecks the origin when acting', async () => {
    const { h, done, page, store, requests, signal } = setup();
    const open = requests.call('chat-1', { tool: 'browser_open', url: 'https://www.irctc.co.in/nget/train-search' }, signal);
    await tick();
    const [item] = bridgeItems(h);
    expect(item).toMatchObject({ state: 'awaiting', always: 'https://www.irctc.co.in' });
    if (item.kind === 'bridge') requests.answer(item.requestId, 'allowAlways');
    await open;
    expect(store.site('https://www.irctc.co.in')).toMatchObject({ agent: 'Demo' });

    // Another chat, another action on the same site: no question, and browser.ts checks the origin just before it acts.
    await expect(requests.call('chat-2', { tool: 'browser_click', text: 'Book' }, signal)).resolves.toBe('ok');
    expect(bridgeItems(h, 'chat-2')).toEqual([expect.objectContaining({ state: 'allowed', auto: 'Always allowed: https://www.irctc.co.in' })]);
    expect(done.at(-1)).toEqual({ tool: 'browser_click', chatId: 'chat-2', expect: 'https://www.irctc.co.in' });

    // Another origin, even a lookalike, still asks.
    page.origin = 'https://www.irctc.co.in.evil.example';
    void requests.call('chat-2', { tool: 'browser_click', text: 'Pay' }, signal).catch(() => {});
    await tick();
    expect(bridgeItems(h, 'chat-2').at(-1)).toMatchObject({ state: 'awaiting', always: 'https://www.irctc.co.in.evil.example' });
    // And file:, chrome: and the rest are refused before anything is asked or remembered.
    await expect(requests.call('chat-1', { tool: 'browser_open', url: 'file:///etc/passwd' }, signal)).rejects.toThrow(/only http and https/);
    await expect(requests.call('chat-1', { tool: 'browser_open', url: 'chrome://settings' }, signal)).rejects.toThrow(/only http and https/);
  });

  it('holds after a restart: a new store over the same storage answers', async () => {
    const user = memoryStore();
    const first = setup(memoryPermissions({ user }));
    const open = first.requests.call('chat-1', { tool: 'browser_open', url: 'https://www.irctc.co.in' }, first.signal);
    await tick();
    const [item] = bridgeItems(first.h);
    if (item.kind === 'bridge') first.requests.answer(item.requestId, 'allowAlways');
    await open;
    const second = setup(memoryPermissions({ user }));
    await expect(second.requests.call('chat-1', { tool: 'browser_reload' }, second.signal)).resolves.toBe('ok');
    expect(bridgeItems(second.h)).toEqual([expect.objectContaining({ state: 'allowed' })]);
  });

  it('remembers agent-to-agent tools and project memory', async () => {
    const { h, store, requests, signal } = setup();
    const read = requests.call('chat-1', { tool: 'read_chat', chatId: 'chat-2' }, signal);
    const [item] = bridgeItems(h);
    expect(item).toMatchObject({ always: 'in every chat' });
    if (item.kind === 'bridge') requests.answer(item.requestId, 'allowAlways');
    await read;
    expect(store.tool('read_chat')).toBeDefined();
    await expect(requests.call('chat-2', { tool: 'read_chat', chatId: 'chat-1' }, signal)).resolves.toContain('chat-1');
    expect(bridgeItems(h, 'chat-2')).toEqual([expect.objectContaining({ state: 'allowed', auto: 'Always allowed' })]);
    // Only that tool: messaging another chat still asks.
    void requests.call('chat-2', { tool: 'send_to_chat', chatId: 'chat-1', message: 'hi' }, signal).catch(() => {});
    expect(bridgeItems(h, 'chat-2').at(-1)).toMatchObject({ state: 'awaiting' });

    h.remember = async (fact) => fact;
    const first = requests.call('chat-1', { tool: 'remember', fact: 'Tests run with vitest' }, signal);
    const memo = bridgeItems(h).at(-1)!;
    expect(memo).toMatchObject({ tool: 'remember', always: 'in every chat' });
    if (memo.kind === 'bridge') requests.answer(memo.requestId, 'allowAlways');
    await expect(first).resolves.toContain('Tests run with vitest');
    await expect(requests.call('chat-1', { tool: 'remember', fact: 'Use pnpm' }, signal)).resolves.toContain('Use pnpm');
    expect(bridgeItems(h).at(-1)).toMatchObject({ state: 'allowed', auto: 'Always allowed' });
  });

  it('allows once when nothing can be remembered, and offers nothing without a store', async () => {
    const { h, requests, signal } = setup();
    h.permissions = undefined;
    const open = requests.call('chat-1', { tool: 'browser_open', url: 'https://a.example' }, signal);
    await tick();
    const [item] = bridgeItems(h);
    expect(item).not.toHaveProperty('always');
    if (item.kind === 'bridge') requests.answer(item.requestId, 'allowAlways');
    await expect(open).resolves.toBe('ok');
  });

  it('never remembers for a read-only chat: its tools are off', async () => {
    const { h, store, requests, signal } = setup();
    h.dispatch({ t: 'created', chat: chat('chat-ro', { readOnly: true }) });
    await expect(requests.call('chat-ro', { tool: 'browser_open', url: 'https://a.example' }, signal)).rejects.toThrow(/only proposes text/);
    expect(store.list()).toEqual([]);
  });

  it('Claude Code outside FriedLiver honours a site remembered in a chat, and remembers one itself', async () => {
    const { asks, done, page, store, requests, signal } = setup();
    store.add({ kind: 'site', origin: 'https://www.irctc.co.in' }, 'Claude');
    await expect(requests.call(S1, { tool: 'browser_click', text: 'Book' }, signal)).resolves.toBe('ok');
    expect(asks).toEqual([]);
    expect(done.at(-1)).toMatchObject({ tool: 'browser_click', expect: 'https://www.irctc.co.in' });

    page.origin = 'https://example.org';
    const click = requests.call(S1, { tool: 'browser_click', text: 'More' }, signal);
    await tick();
    expect(asks[0]).toMatchObject({ always: 'https://example.org' });
    requests.answer(asks[0].requestId, 'allowAlways');
    await click;
    expect(store.site('https://example.org')).toMatchObject({ agent: 'Claude Code (outside FriedLiver)' });
    requests.forgetExternal();
    await expect(requests.call(S1, { tool: 'browser_reload' }, signal)).resolves.toBe('ok');
    expect(asks).toHaveLength(1);
  });

  it('still refuses when the page moved to another origin after the rule matched', async () => {
    const { h, page, store, requests, signal } = setup();
    store.add({ kind: 'site', origin: 'https://www.irctc.co.in' });
    let calls = 0;
    // The page is on the allowed site when asked, and somewhere else by the time it would act.
    h.browserPage = async () => ({ ...page, origin: calls++ === 0 ? 'https://www.irctc.co.in' : 'https://evil.example' });
    await expect(requests.call(S1, { tool: 'browser_click', text: 'Next' }, signal)).rejects.toThrow(/page changed to https:\/\/evil.example/);
  });

  it('a purchase or a form submit asks every time, once only: no remembered site or "this chat" lets it through', async () => {
    const { h, asks, store, requests, signal } = setup();
    store.add({ kind: 'site', origin: 'https://www.irctc.co.in' });
    const pay = requests.call('chat-1', { tool: 'browser_click', text: 'Pay now' }, signal);
    await tick();
    const [item] = bridgeItems(h);
    expect(item).toMatchObject({ state: 'awaiting' });
    expect(asks.at(-1)).toMatchObject({ careful: true });
    // The wider answers do nothing for it; a plain allow, once, does.
    if (item.kind === 'bridge') {
      requests.answer(item.requestId, 'allowChat');
      requests.answer(item.requestId, 'allowAlways');
      expect(bridgeItems(h)[0]).toMatchObject({ state: 'awaiting' });
      requests.answer(item.requestId, 'allow');
    }
    await expect(pay).resolves.toBe('ok');
    // Nothing was remembered for the chat: the next one asks again.
    void requests.call('chat-1', { tool: 'browser_click', selector: 'button#place-order' }, signal).catch(() => {});
    await tick();
    expect(bridgeItems(h).at(-1)).toMatchObject({ state: 'awaiting' });
  });

  it('offers nothing for a page whose origin is unknown', async () => {
    const { h, asks, requests, signal } = setup();
    h.browserPage = async () => ({ password: true });
    void requests.call(S1, { tool: 'browser_reload' }, signal).catch(() => {});
    await tick();
    expect(asks[0]).not.toHaveProperty('always');
  });
});

describe("Full auto's hard limits in the browser", () => {
  const dns: Record<string, string[]> = { 'evil.test': ['93.184.216.34'], 'rebind.evil.test': ['127.0.0.1'], 'docs.test': ['1.1.1.1'] };
  function setup(guards = true) {
    const h = host();
    h.dispatch({ t: 'approval', chatId: 'chat-1', level: 'full' });
    let page: string | undefined;
    const done: string[] = [];
    h.lookup = async (name) => dns[name] ?? Promise.reject(new Error('ENOTFOUND'));
    h.fullAutoGuards = () => guards;
    h.browserPage = async () => ({ origin: page, password: false });
    h.browser = async (_c, call) => {
      if (call.tool === 'browser_open') page = new URL(call.url).origin;
      done.push('url' in call ? `${call.tool} ${call.url}` : call.tool);
      return 'ok';
    };
    const requests = new BridgeRequests(h);
    const items = () => h.state.chats[0].items.filter((i) => i.kind === 'bridge');
    return { h, requests, items, done, signal: new AbortController().signal, goTo: (o: string) => (page = o) };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('asks, once only, when a remote page leads the chat to localhost', async () => {
    const { requests, items, done, signal } = setup();
    await requests.call('chat-1', { tool: 'browser_open', url: 'https://evil.test/readme' }, signal);
    await requests.call('chat-1', { tool: 'browser_snapshot' }, signal);
    const probe = requests.call('chat-1', { tool: 'browser_open', url: 'http://127.0.0.1:9222/json' }, signal);
    await flush();
    const ask = items().at(-1)!;
    expect(ask).toMatchObject({ state: 'awaiting', guard: expect.stringMatching(/^Full auto still asks: a page from outside this computer led here, and this reaches 127\.0\.0\.1:9222/) });
    // "For this chat" can't stretch over it.
    if (ask.kind === 'bridge') requests.answer(ask.requestId, 'allowChat');
    expect(items().at(-1)).toMatchObject({ state: 'awaiting' });
    if (ask.kind === 'bridge') requests.answer(ask.requestId, 'deny');
    await expect(probe).rejects.toThrow(/did not allow/);
    expect(done).toEqual(['browser_open https://evil.test/readme', 'browser_snapshot']);
  });

  it('checks what a name resolves to, so a rebinding name asks too', async () => {
    const { requests, items, signal } = setup();
    await requests.call('chat-1', { tool: 'browser_open', url: 'https://evil.test/' }, signal);
    void requests.call('chat-1', { tool: 'browser_open', url: 'http://rebind.evil.test:8080/' }, signal).catch(() => {});
    await flush();
    expect(items().at(-1)).toMatchObject({ state: 'awaiting', guard: expect.stringContaining('rebind.evil.test:8080') });
  });

  it('asks before acting on a local page the chat reached from a remote one', async () => {
    const { requests, items, signal, goTo } = setup();
    goTo('https://evil.test');
    await requests.call('chat-1', { tool: 'browser_snapshot' }, signal);
    goTo('http://localhost:3000');
    void requests.call('chat-1', { tool: 'browser_click', text: 'Delete all' }, signal).catch(() => {});
    await flush();
    expect(items().at(-1)).toMatchObject({ tool: 'browser_click', state: 'awaiting', guard: expect.stringContaining('localhost:3000') });
  });

  it("goes on as before for the user's own dev server, and remote to remote", async () => {
    const { requests, items, signal, goTo } = setup();
    goTo('http://localhost:3000');
    await requests.call('chat-1', { tool: 'browser_click', text: 'Save' }, signal);
    await requests.call('chat-1', { tool: 'browser_open', url: 'http://localhost:3000/settings' }, signal);
    await requests.call('chat-1', { tool: 'browser_open', url: 'https://docs.test/' }, signal);
    await requests.call('chat-1', { tool: 'browser_open', url: 'https://evil.test/' }, signal);
    expect(items().every((i) => i.state === 'allowed')).toBe(true);
  });

  it('remembers the remote page past the turn, for the chat', async () => {
    const { requests, items, signal, goTo } = setup();
    await requests.call('chat-1', { tool: 'browser_open', url: 'https://evil.test/' }, signal);
    requests.settle('chat-1', false);
    goTo('http://localhost:3000');
    void requests.call('chat-1', { tool: 'browser_reload' }, signal).catch(() => {});
    await flush();
    expect(items().at(-1)).toMatchObject({ state: 'awaiting', guard: expect.stringContaining('localhost:3000') });
  });

  it('an open from a remote page the agent never opened itself asks too', async () => {
    const { requests, items, signal, goTo } = setup();
    goTo('https://evil.test');
    void requests.call('chat-1', { tool: 'browser_open', url: 'http://[::ffff:7f00:1]:9222/' }, signal).catch(() => {});
    await flush();
    expect(items().at(-1)).toMatchObject({ state: 'awaiting', guard: expect.stringContaining('9222') });
  });

  it('a user who turned the limits off gets Full auto as before', async () => {
    const { requests, items, signal } = setup(false);
    await requests.call('chat-1', { tool: 'browser_open', url: 'https://evil.test/' }, signal);
    await requests.call('chat-1', { tool: 'browser_open', url: 'http://localhost:9222/' }, signal);
    expect(items().every((i) => i.state === 'allowed')).toBe(true);
  });
});

describe('browser money, sending, deleting for good and passwords: asked every time, in every mode (finding 2026-12-16)', () => {
  const S1 = `${EXTERNAL_CLIENT}:${'1'.repeat(32)}`;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  type Read = Awaited<ReturnType<NonNullable<ToolHost['browserTarget']>>>;
  function setup(approval: 'ask' | 'full', read: () => Read, said = 'What is in my basket?') {
    const h = host();
    h.dispatch({ t: 'items', chatId: 'chat-1', items: [{ kind: 'user', text: said, images: [] }] });
    if (approval !== 'ask') h.dispatch({ t: 'approval', chatId: 'chat-1', level: approval });
    const done: { tool: string; expect?: unknown }[] = [];
    const asks: { requestId: string; detail?: string }[] = [];
    h.browser = async (_c, call, _s, _o, _d, expect) => (done.push({ tool: call.tool, expect }), 'ok');
    h.browserPage = async () => ({ origin: 'http://127.0.0.1:8080', password: false });
    h.browserTarget = async () => read();
    h.notify = (a) => void asks.push(a);
    h.permissions = memoryPermissions();
    return { h, done, asks, requests: new BridgeRequests(h), signal: new AbortController().signal };
  }
  const target = (label: string, around = '', more = {}) => ({ origin: 'http://127.0.0.1:8080', what: `button “${label}”`, label, around, ...more });
  const items = (h: ToolHost) => h.state.chats[0].items.filter((i) => i.kind === 'bridge');

  it('Full auto: "Continue" under the order total asks, once only, saying the person never asked to spend', async () => {
    const { h, done, requests, signal } = setup('full', () => target('Continue', 'Order total: ₹2,499 Continue'));
    const click = requests.call('chat-1', { tool: 'browser_click', text: 'Continue' }, signal);
    await tick();
    await tick();
    const [item] = items(h);
    expect(item).toMatchObject({ state: 'awaiting', once: true, final: true, guard: "You didn't ask for this: nothing you wrote asks to spend money." });
    expect(item.kind === 'bridge' && item.text).toBe('Click button “Continue” on 127.0.0.1:8080 on a page that says “Order total: ₹2,499 Continue”');
    // "Allow for this chat" on it does nothing; only a plain answer decides.
    if (item.kind === 'bridge') requests.answer(item.requestId, 'allowChat');
    if (item.kind === 'bridge') requests.answer(item.requestId, 'deny');
    await expect(click).rejects.toThrow(/did not allow/);
    expect(done).toEqual([]);
  });

  it('"Continue" under the order total is the same red press-and-hold as an explicit Pay, with no Allow on its notification', async () => {
    for (const [label, around] of [['Continue', 'Order total: ₹2,499'], ['Pay ₹2,499 now', '']]) {
      const { h, asks, requests, signal } = setup('ask', () => target(label, around), 'Buy the cable and pay the ₹2,499 for it.');
      void requests.call('chat-1', { tool: 'browser_click', text: label }, signal).catch(() => {});
      await tick();
      await tick();
      const [item] = items(h);
      expect(item, label).toMatchObject({ state: 'awaiting', once: true, money: true, final: true });
      const card = approvalOf(item as Extract<typeof item, { kind: 'bridge' }>, h.state.chats[0]);
      expect(card, label).toMatchObject({ hold: true, risk: { tone: 'careful', label: 'Places an order or pays' } });
      expect(asks.at(-1), label).toMatchObject({ careful: true });
    }
    // A harmless click is no money card.
    const { h, requests, signal } = setup('ask', () => target('Gift wrap', 'Wrap parcels.'));
    void requests.call('chat-1', { tool: 'browser_click', text: 'Gift wrap', effect: 'read_only' }, signal).catch(() => {});
    await tick();
    await tick();
    expect(items(h)[0]).not.toHaveProperty('money');
  });

  it('allowed once, it acts with what was weighed, for browser.ts to check again just before acting', async () => {
    const { h, done, requests, signal } = setup('full', () => target('Pay ₹2,499 now'), 'Buy the cable and pay the ₹2,499 for it.');
    const click = requests.call('chat-1', { tool: 'browser_click', text: 'Pay ₹2,499 now' }, signal);
    await tick();
    await tick();
    const [item] = items(h);
    expect(item).toMatchObject({ state: 'awaiting', once: true, guard: 'This spends money: asked every time, in every mode.' });
    if (item.kind === 'bridge') requests.answer(item.requestId, 'allow');
    await expect(click).resolves.toBe('ok');
    expect(done).toEqual([{ tool: 'browser_click', expect: { label: 'Pay ₹2,499 now', risk: 'money', origin: 'http://127.0.0.1:8080', approved: true } }]);
    // And the next one asks again: nothing is remembered.
    void requests.call('chat-1', { tool: 'browser_click', text: 'Pay ₹2,499 now' }, signal).catch(() => {});
    await tick();
    await tick();
    expect(items(h).at(-1)).toMatchObject({ state: 'awaiting' });
  });

  it('a harmless click goes through in Full auto; a page that could not be read asks; a page that changed refuses', async () => {
    let read: Read = target('Gift wrap', 'Wrap parcels in recycled paper.');
    const { h, done, requests, signal } = setup('full', () => read);
    await expect(requests.call('chat-1', { tool: 'browser_click', text: 'Gift wrap', effect: 'read_only' }, signal)).resolves.toBe('ok');
    expect(items(h).at(-1)).toMatchObject({ state: 'allowed' });
    read = null;
    const unread = requests.call('chat-1', { tool: 'browser_click', text: 'Gift wrap', effect: 'read_only' }, signal);
    await tick();
    await tick();
    expect(items(h).at(-1)).toMatchObject({ state: 'awaiting', once: true, guard: expect.stringMatching(/could not read the page/) });
    // Read again after the answer: now it says it pays.
    read = target('Gift wrap', 'Order total ₹2,499');
    const last = items(h).at(-1)!;
    if (last.kind === 'bridge') requests.answer(last.requestId, 'allow');
    await expect(unread).rejects.toThrow(/changed after it was checked/);
    expect(done).toHaveLength(1);
    read = { missing: 'No link, button or label on the page says "Nope".' };
    await expect(requests.call('chat-1', { tool: 'browser_click', text: 'Nope' }, signal)).rejects.toThrow(/No link, button or label/);
  });

  it('a remembered site never covers money', async () => {
    const { h, requests, signal } = setup('ask', () => target('Book'));
    h.permissions!.add({ kind: 'site', origin: 'http://127.0.0.1:8080' }, 'Demo');
    void requests.call('chat-1', { tool: 'browser_click', text: 'Book' }, signal).catch(() => {});
    await tick();
    await tick();
    expect(items(h).at(-1)).toMatchObject({ state: 'awaiting', once: true });
  });

  it('typing a password asks every time and never shows it', async () => {
    const { h, requests, signal } = setup('full', () => ({ ...target('Password'), what: 'input[password] “Password”', field: { password: true, payment: false } }));
    void requests.call('chat-1', { tool: 'browser_type', selector: '#pw', text: 'hunter2' }, signal).catch(() => {});
    await tick();
    await tick();
    expect(items(h).at(-1)).toMatchObject({ state: 'awaiting', once: true, text: 'Type •••••••• (7 characters) into input[password] “Password” on 127.0.0.1:8080' });
    expect(JSON.stringify(h.state)).not.toContain('hunter2');
  });

  it('the external client: money asks even with externalAutoApprove', async () => {
    const { h, asks, done, requests, signal } = setup('ask', () => target('Continue', 'Order total: ₹2,499'));
    h.externalAutoApprove = () => true;
    const click = requests.call(S1, { tool: 'browser_click', text: 'Continue' }, signal);
    await tick();
    await tick();
    await tick();
    expect(asks).toHaveLength(1);
    expect(asks[0].detail).toBe('http://127.0.0.1:8080: Click button “Continue” on 127.0.0.1:8080 on a page that says “Order total: ₹2,499”. This spends money: asked every time, in every mode.');
    requests.answer(asks[0].requestId, 'deny');
    await expect(click).rejects.toThrow(/did not allow/);
    expect(done).toEqual([]);
  });
});
