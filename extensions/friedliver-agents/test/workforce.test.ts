// Named agents and the desktop lock (docs/WORKFORCE.md): the lock serializes screen steps across agents, first come
// first served, and never deadlocks (a waiter that is cancelled leaves, a step that throws or runs too long lets go);
// a sentence goes to the agent it names and to no other, similar names included; "Hey Pilot, stop" stops only Pilot;
// and on the Demo agent two named agents work at the same time, each in its own folder, and both finish.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { DesktopLock, needsDesktop, screenWaitText } from '../src/host/desktopLock';
import { MachineLock } from '../src/host/machineLock';
import type { Prepared } from '../src/host/system';
import { VoiceRun } from '../src/host/voiceRun';
import { Workforce } from '../src/host/workforce';
import { EMPTY_STATE, reduce, type AppState, type ChatView } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { DEFAULT_VOICE_TIMING, type VoiceOut } from '../src/shared/voice';
import { cleanCrewName, crewView, isStatusQuestion, roleAllows, routeWords, statusLine, toolGroup, type CrewMember } from '../src/shared/workforce';
import { disposeCores, gitRepo, makeCore, waitFor } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const never = new AbortController().signal;

afterAll(() => disposeCores());

describe('the desktop lock', () => {
  it('runs screen steps one at a time, first come first served', async () => {
    const lock = new DesktopLock();
    const log: string[] = [];
    let inside = 0;
    let most = 0;
    const step = (name: string, ms: number) =>
      lock.hold({ chatId: name, name }, never, async () => {
        inside++;
        most = Math.max(most, inside);
        log.push(`${name} in`);
        await sleep(ms);
        log.push(`${name} out`);
        inside--;
        return name;
      });
    const done = await Promise.all([step('Pilot', 30), step('Forge', 5), step('Scout', 10)]);
    expect(done).toEqual(['Pilot', 'Forge', 'Scout']);
    expect(most).toBe(1);
    expect(log).toEqual(['Pilot in', 'Pilot out', 'Forge in', 'Forge out', 'Scout in', 'Scout out']);
    expect(lock.state()).toEqual({ waiting: [] });
    // The last to hold it is remembered after it let go: a stop or a take-over pauses that task.
    expect(lock.lastHolder()).toBe('Scout');
  });

  it('the task the person just spoke to goes first in line, never ahead of the holder, and only for a while', async () => {
    let now = 0;
    let spoken: { chatId: string; at: number } | undefined = { chatId: 'flight', at: 0 };
    const lock = new DesktopLock({ now: () => now, spokenTo: () => spoken });
    const order: string[] = [];
    const held = await lock.acquire({ chatId: 'game', name: 'game' }, never);
    const take = (chatId: string) => lock.acquire({ chatId, name: chatId }, never).then(async (l) => { order.push(chatId); await l.release(); });
    const waits = [take('game'), take('board'), take('flight'), take('flight')];
    expect(lock.state().waiting.map((w) => w.chatId)).toEqual(['flight', 'flight', 'game', 'board']);
    await held.release();
    await Promise.all(waits);
    expect(order).toEqual(['flight', 'flight', 'game', 'board']);
    // Twenty seconds on, first come first served again.
    now = 20_001;
    const held2 = await lock.acquire({ chatId: 'game', name: 'game' }, never);
    const later = [take('board'), take('flight')];
    expect(lock.state().waiting.map((w) => w.chatId)).toEqual(['board', 'flight']);
    spoken = undefined;
    await held2.release();
    await Promise.all(later);
  });

  it('a step that is done acting lets go early: the next one goes while it reads', async () => {
    const lock = new DesktopLock();
    const log: string[] = [];
    let reading!: () => void;
    const first = lock.hold({ chatId: 'game', name: 'game' }, never, async (_s, letGo) => {
      log.push('keys');
      letGo();
      letGo(); // twice is once
      await new Promise<void>((r) => (reading = r));
      log.push('read done');
    });
    const second = lock.hold({ chatId: 'flight', name: 'flight' }, never, async () => void log.push('flight opens'));
    await second;
    expect(log).toEqual(['keys', 'flight opens']);
    reading();
    await first;
    expect(log).toEqual(['keys', 'flight opens', 'read done']);
    expect(lock.state()).toEqual({ waiting: [] });
  });

  it('tells a waiter who uses the screen, and shows who waits', async () => {
    const lock = new DesktopLock();
    const told: string[] = [];
    const first = await lock.acquire({ chatId: 'a', name: 'Pilot' }, never);
    const second = lock.acquire({ chatId: 'b', name: 'Forge' }, never, (h) => told.push(h));
    const third = lock.acquire({ chatId: 'c', name: 'Scout' }, never, (h) => told.push(`scout sees ${h}`));
    expect(lock.state()).toMatchObject({ holder: { chatId: 'a', name: 'Pilot' }, waiting: [{ chatId: 'b', name: 'Forge' }, { chatId: 'c', name: 'Scout' }] });
    expect(told).toEqual(['Pilot', 'scout sees Pilot']);
    first.release();
    const two = await second;
    // Scout now waits for Forge, and hears so once.
    expect(told).toEqual(['Pilot', 'scout sees Pilot', 'scout sees Forge']);
    two.release();
    two.release(); // twice is once
    (await third).release();
    expect(lock.state()).toEqual({ waiting: [] });
    expect(screenWaitText('Pilot')).toBe('Waiting for the screen (Pilot is using it)');
  });

  it('a waiter that is cancelled leaves the line, holds nothing, and the next one goes', async () => {
    const lock = new DesktopLock();
    const first = await lock.acquire({ chatId: 'a', name: 'Pilot' }, never);
    const stop = new AbortController();
    const cancelled = lock.acquire({ chatId: 'b', name: 'Forge' }, stop.signal);
    const third = lock.acquire({ chatId: 'c', name: 'Scout' }, never);
    stop.abort(new Error('Stopped by the person.'));
    await expect(cancelled).rejects.toThrow('Stopped by the person.');
    expect(lock.state().waiting.map((w) => w.name)).toEqual(['Scout']);
    first.release();
    const t = await third;
    expect(lock.state().holder?.name).toBe('Scout');
    t.release();
    // Already cancelled: refused at once, never queued.
    await expect(lock.acquire({ chatId: 'd', name: 'Warden' }, stop.signal)).rejects.toThrow('Stopped by the person.');
    expect(lock.state()).toEqual({ waiting: [] });
  });

  it('never deadlocks: a step that throws lets go, a step cancelled while it runs lets go, one that runs too long is cut off', async () => {
    const lock = new DesktopLock({ maxHoldMs: 60 });
    await expect(lock.hold({ chatId: 'a', name: 'Pilot' }, never, async () => Promise.reject(new Error('the app crashed')))).rejects.toThrow('the app crashed');
    expect(lock.state().holder).toBeUndefined();

    const stop = new AbortController();
    const running = lock.hold({ chatId: 'a', name: 'Pilot' }, stop.signal, (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
    const next = lock.hold({ chatId: 'b', name: 'Forge' }, never, async () => 'Forge went');
    stop.abort(new Error('cancelled'));
    await expect(running).rejects.toThrow('cancelled');
    await expect(next).resolves.toBe('Forge went');

    // A step that ignores everything and never ends: after the longest hold its signal aborts and the next goes anyway.
    let cutOff = '';
    void lock.hold({ chatId: 'a', name: 'Pilot' }, never, (signal) => {
      signal.addEventListener('abort', () => (cutOff = String((signal.reason as Error).message)));
      return new Promise(() => {});
    });
    const after = await lock.hold({ chatId: 'b', name: 'Forge' }, never, async () => 'Forge went after');
    expect(after).toBe('Forge went after');
    expect(cutOff).toMatch(/Pilot held the screen for more than 0 seconds/);
  });

  it('is taken by steps that use the real screen, mouse or keyboard, and not by background, read or file steps', () => {
    const ui = (over: object) => ({ app: 'TextEdit', ...over }) as SystemCall;
    const yes: [SystemCall, 'background' | 'pause'][] = [
      [ui({ tool: 'system_ui_type', text: 'hi' }), 'background'],
      [ui({ tool: 'system_ui_keys', keys: 'cmd+s' }), 'background'],
      [ui({ tool: 'system_ui_point', action: 'click', x: 1, y: 1 }), 'background'],
      [ui({ tool: 'system_ui_act', id: '0.1', action: 'focus' }), 'background'],
      [ui({ tool: 'system_ui_act', id: '0.1', action: 'press' }), 'pause'],
      [ui({ tool: 'system_window', action: 'maximize' }), 'background'],
      [{ tool: 'system_focus', app: 'Notes' }, 'background'],
      [{ tool: 'system_open', app: 'Notes' }, 'background'],
      [ui({ tool: 'system_ui_plan', steps: [{ do: 'press', id: '0.1' }] }), 'pause'],
      [ui({ tool: 'system_ui_plan', steps: [{ do: 'focus', id: '0.1' }] }), 'background'],
    ];
    for (const [call, work] of yes) expect(needsDesktop(call, work), `${call.tool} ${work}`).toBe(true);
    const no: [SystemCall, 'background' | 'pause'][] = [
      [ui({ tool: 'system_ui_act', id: '0.1', action: 'press' }), 'background'],
      [ui({ tool: 'system_ui_act', id: '0.1', action: 'set_value', value: 'x' }), 'background'],
      [ui({ tool: 'system_ui_read' }), 'pause'],
      [ui({ tool: 'system_ui_plan', steps: [{ do: 'press', id: '0.1' }] }), 'background'],
      [{ tool: 'system_apps' }, 'pause'],
      [{ tool: 'system_screen' }, 'pause'],
      [{ tool: 'system_clipboard_read' }, 'pause'],
      [{ tool: 'system_screenshot_window', window: 3 }, 'pause'],
      [{ tool: 'system_notify', title: 'a', body: 'b' }, 'pause'],
    ];
    for (const [call, work] of no) expect(needsDesktop(call, work), `${call.tool} ${work}`).toBe(false);
    // A plan that types needs the screen in the background too (prepare says so).
    expect(needsDesktop(ui({ tool: 'system_ui_plan', steps: [{ do: 'press', id: '0.1' }] }), 'background', true)).toBe(true);
  });
});

/** Two chats through the real BridgeRequests, with app control mocked: what ran when, and what each chat showed. */
function bridgeWithLock(work: 'background' | 'pause', stepMs = 40, where?: () => string) {
  const chat = (id: string, crew: string): ChatView => ({ id, agent: 'claude', label: 'Claude', title: crew, cwd: '/tmp', createdAt: 0, busy: true, changedFiles: 0, items: [{ kind: 'user', text: 'type it', images: [] }], depth: 0, files: [], lastActivity: 0, turns: 0, crew, approval: 'ask' });
  let state: AppState = [chat('c1', 'Pilot'), chat('c2', 'Forge')].reduce((s, c) => reduce(s, { t: 'created', chat: c }), EMPTY_STATE);
  const shown: { chatId: string; text?: string }[] = [];
  const spans: { chatId: string; start: number; end: number }[] = [];
  const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
  let n = 0;
  const lock = new DesktopLock();
  const host: ToolHost = {
    get state() {
      return state;
    },
    policy: () => 'ask',
    dispatch: (a) => void (state = reduce(state, a)),
    id: (p) => `${p}-${++n}`,
    notify: () => {},
    consultation: () => undefined,
    consult: async () => '',
    message: () => {},
    cancel: async () => {},
    screenWait: (chatId, text) => {
      shown.push({ chatId, ...(text ? { text } : {}) });
      state = reduce(state, { t: 'screenWait', chatId, ...(text ? { text } : {}) });
    },
    system: {
      settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork: work, secondCheck: 'rules', tools }),
      desktop: lock,
      idle: async () => {},
      prepare: async (call): Promise<Prepared> => ({
        tool: call.tool,
        target: `app:${'app' in call ? call.app : ''}`,
        text: where ? `${call.tool} ${where()}` : call.tool,
        ...(where ? { steady: call.tool } : {}),
        summary: call.tool,
        risk: 'none',
        run: async () => {
          const span = { chatId: '', start: Date.now(), end: 0 };
          spans.push(span);
          await sleep(stepMs);
          span.end = Date.now();
          return 'done';
        },
      }),
      audit: () => {},
      done: () => {},
    },
  };
  const requests = new BridgeRequests(host);
  /** Allows every card as it comes (the person, quickly). */
  const allowAll = setInterval(() => {
    for (const c of state.chats) for (const i of c.items) if (i.kind === 'bridge' && i.state === 'awaiting') requests.answer(i.requestId, 'allowIdle');
  }, 2);
  const call = (chatId: string, c: SystemCall, signal = never) => requests.call(chatId, c, signal);
  return { call, spans, shown, lock, state: () => state, done: () => clearInterval(allowAll) };
}

describe('screen steps of two agents through the host', () => {
  it('typing by two agents at once takes turns, and the one waiting shows who uses the screen', async () => {
    const b = bridgeWithLock('background');
    const typing: SystemCall = { tool: 'system_ui_type', app: 'TextEdit', text: 'hello' };
    const results = await Promise.all([b.call('c1', typing), b.call('c2', { ...typing, app: 'Notepad' }), b.call('c1', typing)]);
    b.done();
    expect(results.every((r) => r.includes('done'))).toBe(true);
    const sorted = [...b.spans].sort((x, y) => x.start - y.start);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].start, 'a screen step began before the one before it ended').toBeGreaterThanOrEqual(sorted[i - 1].end);
    expect(b.shown.some((s) => s.text === 'Waiting for the screen (Pilot is using it)' || s.text === 'Waiting for the screen (Forge is using it)')).toBe(true);
    // Every wait shown is cleared again.
    expect(b.state().chats.map((c) => c.screenWait)).toEqual([undefined, undefined]);
    expect(b.lock.state()).toEqual({ waiting: [] });
  });

  it('background presses and value sets of two agents run side by side: they never take the screen', async () => {
    const b = bridgeWithLock('background', 60);
    const press = (app: string): SystemCall => ({ tool: 'system_ui_act', app, id: '0.1', action: 'set_value', value: 'x' });
    await Promise.all([b.call('c1', press('TextEdit')), b.call('c2', press('Notepad'))]);
    b.done();
    const [x, y] = b.spans;
    expect(Math.max(x.start, y.start)).toBeLessThan(Math.min(x.end, y.end));
    expect(b.shown).toEqual([]);
  });

  it('after waiting, typing still goes where only the focus wording changed (Windows names the field only while its app is in front); without a wait, any change is refused', async () => {
    let front = 'c1';
    const b = bridgeWithLock('background', 60, () => (front === 'c2' ? 'in text field “Characters to copy”' : 'where the keyboard focus is'));
    const typing: SystemCall = { tool: 'system_ui_type', app: 'charmap', text: 'hello' };
    const first = b.call('c1', typing);
    await waitFor(() => b.lock.state().holder?.name === 'Pilot', 2000);
    front = 'c2'; // approved while charmap was in front
    const second = b.call('c2', typing);
    await waitFor(() => b.state().chats[1].screenWait !== undefined, 2000);
    front = 'c1'; // Pilot's step brought its own app forward meanwhile
    await first;
    await expect(second).resolves.toContain('done');
    expect(b.spans).toHaveLength(2);
    b.done();
    let n = 0;
    const c = bridgeWithLock('background', 5, () => (n++ === 0 ? 'in text field “To”' : 'in text field “Bcc”'));
    await expect(c.call('c1', typing)).rejects.toThrow('What this would act on changed after the user approved it.');
    c.done();
  });

  it('a step stopped while it waits for the screen is not run, and the screen is not held', async () => {
    const b = bridgeWithLock('background', 80);
    const typing: SystemCall = { tool: 'system_ui_type', app: 'TextEdit', text: 'hello' };
    const stop = new AbortController();
    const first = b.call('c1', typing);
    await waitFor(() => b.lock.state().holder?.name === 'Pilot', 2000);
    const second = b.call('c2', typing, stop.signal);
    await waitFor(() => b.state().chats[1].screenWait === 'Waiting for the screen (Pilot is using it)', 2000);
    stop.abort(new Error('Stopped by the person.'));
    await expect(second).rejects.toThrow();
    await first;
    b.done();
    expect(b.spans).toHaveLength(1);
    expect(b.state().chats[1].screenWait).toBeUndefined();
    expect(b.lock.state()).toEqual({ waiting: [] });
  });
});

describe('whom a sentence is for', () => {
  const names = ['Pilot', 'Forge', 'Scout', 'Warden', 'Max', 'Maxine', 'Max Two'];
  it('a name at the start, with or without a greeting', () => {
    expect(routeWords('Hey Pilot, work on another React project', names)).toEqual({ kind: 'task', name: 'Pilot', text: 'work on another React project' });
    expect(routeWords('pilot: run the tests', names)).toEqual({ kind: 'task', name: 'Pilot', text: 'run the tests' });
    expect(routeWords('Okay Scout find the best PDF library', names)).toEqual({ kind: 'task', name: 'Scout', text: 'find the best PDF library' });
    expect(routeWords('Hey Forge', names)).toEqual({ kind: 'task', name: 'Forge', text: '' });
  });
  it('similar names never take each other’s words', () => {
    expect(routeWords('Hey Max, open the notes', names)).toMatchObject({ name: 'Max', text: 'open the notes' });
    expect(routeWords('Hey Maxine, open the notes', names)).toMatchObject({ name: 'Maxine', text: 'open the notes' });
    expect(routeWords('Max Two, open the notes', names)).toMatchObject({ name: 'Max Two', text: 'open the notes' });
    expect(routeWords('MaxTwo, open the notes', names)).toMatchObject({ name: 'Max Two' });
    expect(routeWords('Maximum effort on the build', names)).toEqual({ kind: 'none', text: 'Maximum effort on the build' });
    expect(routeWords('Forgery is a crime', names)).toEqual({ kind: 'none', text: 'Forgery is a crime' });
    expect(routeWords('Pilots fly planes', names)).toEqual({ kind: 'none', text: 'Pilots fly planes' });
  });
  it('a name said inside the sentence routes nothing', () => {
    expect(routeWords('ask Pilot about the API', names)).toEqual({ kind: 'none', text: 'ask Pilot about the API' });
    expect(routeWords('open TextEdit and type hello', names)).toEqual({ kind: 'none', text: 'open TextEdit and type hello' });
  });
  it('stop and how is it going, for that agent', () => {
    expect(routeWords('Hey Pilot, stop', names)).toEqual({ kind: 'stop', name: 'Pilot' });
    expect(routeWords('Forge, cancel that', names)).toEqual({ kind: 'stop', name: 'Forge' });
    expect(routeWords('Hey Pilot, stop the dev server', names)).toEqual({ kind: 'task', name: 'Pilot', text: 'stop the dev server' });
    expect(routeWords("Hey Scout, how's it going?", names)).toEqual({ kind: 'status', name: 'Scout' });
    expect(routeWords('Warden what are you working on', names)).toEqual({ kind: 'status', name: 'Warden' });
    expect(isStatusQuestion('how is the work going')).toBe(true);
    expect(isStatusQuestion('how do I center a div')).toBe(false);
  });
  it('the wake word’s name, when the Companion heard it', () => {
    expect(routeWords('work on the API', names, 'Forge')).toEqual({ kind: 'task', name: 'Forge', text: 'work on the API' });
    expect(routeWords('stop', names, 'Forge')).toEqual({ kind: 'stop', name: 'Forge' });
    expect(routeWords('work on the API', names, 'Thor')).toEqual({ kind: 'none', text: 'work on the API' });
  });
  it('a new agent only when the person says so', () => {
    expect(routeWords('Hey Jarvis, start a new project', names)).toEqual({ kind: 'none', text: 'Hey Jarvis, start a new project' });
    expect(routeWords('New agent Jarvis, start a new project and make a PDF with pdfkit', names)).toEqual({ kind: 'create', name: 'Jarvis', text: 'start a new project and make a PDF with pdfkit' });
    expect(routeWords('hey, create an agent called Night Owl: watch the logs', names)).toEqual({ kind: 'create', name: 'Night Owl', text: 'watch the logs' });
    expect(routeWords('make a new agent named Friday', names)).toEqual({ kind: 'create', name: 'Friday', text: '' });
    expect(routeWords('new agent Pilot, run it', names)).toEqual({ kind: 'task', name: 'Pilot', text: 'run it' });
  });
  it('names are kept clean', () => {
    expect(cleanCrewName('  night   owl ')).toBe('Night Owl');
    for (const bad of ['', 'x', '1abc', 'a b c', 'y'.repeat(30), 7]) expect(cleanCrewName(bad)).toBeNull();
  });
  it('roles say which tools an agent may use', () => {
    expect(roleAllows(undefined, 'apps')).toBe(true);
    expect(roleAllows('research', 'browser')).toBe(true);
    expect(roleAllows('research', 'code')).toBe(false);
    expect(roleAllows('review', 'browser')).toBe(false);
    expect(roleAllows('build', 'apps')).toBe(false);
    expect(toolGroup('system_ui_type')).toBe('apps');
    expect(toolGroup('browser_open')).toBe('browser');
    expect(toolGroup('ask_agent')).toBe('agents');
    expect(toolGroup('remember')).toBeUndefined();
  });
});

/** A core that only records what is asked of it: chats, turns that stay busy until cancelled. */
function fakeCore() {
  const chats = new Map<string, ChatView>();
  const sent: { chatId: string; text: string }[] = [];
  const cancelled: string[] = [];
  let n = 0;
  return {
    sent,
    cancelled,
    chats,
    createChat: async (agent: 'demo', o: { title?: string; cwd?: string; crew?: string; role?: string }) => {
      const id = `chat-${++n}`;
      chats.set(id, { id, agent, label: 'Demo', title: o.title ?? '', cwd: o.cwd ?? '', createdAt: 0, busy: false, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0, crew: o.crew });
      return { id, label: 'Demo' };
    },
    chat: (id: string) => chats.get(id),
    send: async (chatId: string, text: string) => {
      sent.push({ chatId, text });
      chats.set(chatId, { ...chats.get(chatId)!, busy: true });
    },
    followUp: async (chatId: string, text: string) => {
      sent.push({ chatId, text });
      return { into: 'turn' as const, done: Promise.resolve() };
    },
    cancel: async (chatId: string) => {
      cancelled.push(chatId);
      chats.set(chatId, { ...chats.get(chatId)!, busy: false });
    },
    clearQueue: () => {},
  };
}

describe('talking to named agents by voice', () => {
  function setup() {
    const core = fakeCore();
    let saved: CrewMember[] | undefined;
    // A real folder: giving work makes the agent's folder when it is missing.
    const shop = mkdtempSync(path.join(os.tmpdir(), 'fl-shop-'));
    const wf = new Workforce({ core, load: () => saved, save: (m) => void (saved = m), folders: () => [shop], defaultAgent: () => 'demo' });
    const replies: VoiceOut[] = [];
    const stops: (string | undefined)[] = [];
    // No wait after a final (VoiceSession joins a request said with a pause): these tests are about where words go.
    const run = new VoiceRun({ core, agent: () => 'demo', show: () => {}, reply: (m) => replies.push(m), crew: wf, timing: { ...DEFAULT_VOICE_TIMING, unfinishedMs: 0, continueMs: 0 } });
    run.onStop({ voiceStop: (id) => void stops.push(id) });
    return { core, wf, run, replies, stops, shop, saved: () => saved };
  }

  it('starts with the four original names, and keeps the person’s', () => {
    const { wf, saved } = setup();
    expect(wf.names()).toEqual(['Pilot', 'Forge', 'Scout', 'Warden']);
    wf.add('Friday', { role: 'build' });
    expect(saved()!.map((m) => m.name)).toEqual(['Pilot', 'Forge', 'Scout', 'Warden', 'Friday']);
    expect(() => wf.add('friday')).toThrow('There is already an agent called Friday.');
  });

  it('"Hey Pilot, …" and "Hey Forge, …" each start that agent’s own chat in its folder; "Hey Pilot, stop" stops only Pilot', async () => {
    const { core, wf, run, replies, stops, shop } = setup();
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Hey Pilot, work on another React project' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'Hey Forge, build the PDF report' });
    const pilot = wf.find('Pilot')!.chatId!;
    const forge = wf.find('Forge')!.chatId!;
    expect(pilot).not.toBe(forge);
    expect(core.chats.get(pilot)).toMatchObject({ crew: 'Pilot', busy: true, cwd: shop });
    expect(core.sent).toEqual([
      { chatId: pilot, text: 'work on another React project' },
      { chatId: forge, text: 'build the PDF report' },
    ]);
    expect(replies.filter((r) => r.type === 'started')).toEqual([
      { type: 'started', agent: 'Pilot', text: 'work on another React project' },
      { type: 'started', agent: 'Forge', text: 'build the PDF report' },
    ]);
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Hey Pilot, stop' });
    expect(core.cancelled).toEqual([pilot]);
    expect(core.chats.get(forge)!.busy).toBe(true);
    // App control as a whole was not stopped for one agent's stop.
    expect(stops).toEqual([]);
    expect(replies.at(-1)).toEqual({ type: 'said', agent: 'Pilot', text: 'Pilot stopped. The others keep working.' });
  });

  it('the name, a pause, then the request: the request goes to that agent; and the wake word’s name routes too', async () => {
    const { core, wf, run, replies } = setup();
    // "Hey Scout", then a pause. Before, the name holding still for half a second was sent on its own ("Scout is
    // listening."); now nothing is sent while the person may still be talking.
    await run.take({ type: 'partial', utterance: 'u1', seq: 0, text: 'Hey Scout' });
    await new Promise((r) => setTimeout(r, 700));
    await run.idle();
    expect(replies).toEqual([]);
    // The rest of the same utterance, as the Companion revises it: the request goes to Scout at the final.
    await run.take({ type: 'final', utterance: 'u1', seq: 1, text: 'Hey Scout, compare PDF libraries' });
    expect(core.sent.at(-1)).toEqual({ chatId: wf.find('Scout')!.chatId, text: 'compare PDF libraries' });
    // The name alone as a whole utterance: Scout says it listens.
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'Hey Scout' });
    await run.idle();
    expect(replies.at(-1)).toEqual({ type: 'said', agent: 'Scout', text: 'Scout is listening.' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: 'review the diff', to: 'Warden' });
    expect(core.sent.at(-1)).toEqual({ chatId: wf.find('Warden')!.chatId, text: 'review the diff' });
  });

  it('"how\'s it going" answers from that agent; words for no one still go to the voice chat', async () => {
    const { core, wf, run, replies } = setup();
    await run.take({ type: 'final', utterance: 'u1', seq: 0, text: 'Hey Forge, build the API' });
    await run.take({ type: 'final', utterance: 'u2', seq: 0, text: "Hey Forge, how's it going?" });
    expect(replies.at(-1)).toEqual({ type: 'said', agent: 'Forge', text: 'Forge is working on “build the API”.' });
    await run.take({ type: 'final', utterance: 'u3', seq: 0, text: 'open TextEdit and type hello' });
    expect(replies.at(-1)).toMatchObject({ type: 'started', agent: 'Demo' });
    expect(core.chats.get(run.voiceChat!)!.crew).toBeUndefined();
    expect(wf.views().find((v) => v.name === 'Forge')).toMatchObject({ state: 'working', task: 'build the API' });
  });

  it('"new agent Jarvis, …" adds Jarvis and gives it the task', async () => {
    const { core, wf, run } = setup();
    await run.take({ type: 'typed', text: 'new agent Jarvis, start a new project and make a PDF with pdfkit' });
    expect(wf.names()).toContain('Jarvis');
    expect(core.sent.at(-1)).toEqual({ chatId: wf.find('Jarvis')!.chatId, text: 'start a new project and make a PDF with pdfkit' });
  });

  it('pause stops its turn and holds it; resume tells it to go on', async () => {
    const { core, wf } = setup();
    const pilot = wf.find('Pilot')!;
    await wf.assign(pilot.id, 'build it');
    await wf.pause(pilot.id);
    expect(core.cancelled).toEqual([pilot.chatId ?? wf.find('Pilot')!.chatId]);
    expect(wf.views()[0].state).toBe('paused');
    await wf.resume(pilot.id);
    expect(core.sent.at(-1)!.text).toMatch(/^The person paused you and now resumed you/);
    expect(wf.views()[0].state).toBe('working');
  });

  it('the status line says what it does and what waits for you', () => {
    const chat: ChatView = { id: 'c', agent: 'demo', label: 'Demo', title: 'Ship it', cwd: '/w', createdAt: 0, busy: true, changedFiles: 0, items: [{ kind: 'tool', id: 't', title: 'npm test', locations: [] }], depth: 0, files: [], lastActivity: 0, turns: 0, screenWait: 'Waiting for the screen (Forge is using it)' };
    const v = crewView({ id: 'm', name: 'Pilot', role: 'all', chatId: 'c' }, chat, 'shop', 'Claude');
    expect(v).toMatchObject({ state: 'waiting-screen', activity: 'Waiting for the screen (Forge is using it)' });
    expect(statusLine(v)).toBe('Pilot is waiting for the screen on “Ship it”. Now: Waiting for the screen (Forge is using it).');
    expect(statusLine(crewView({ id: 'm', name: 'Scout', role: 'research' }, undefined, 'shop', 'Claude'))).toBe('Scout is free: no task yet.');
  });
});

describe('two named agents on the Demo agent', () => {
  it('work at the same time, each in its own folder and chat, and both finish', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    let saved: CrewMember[] | undefined;
    const wf = new Workforce({ core, load: () => saved, save: (m) => void (saved = m), folders: () => [dir], defaultAgent: () => 'demo' });
    wf.update(wf.find('Pilot')!.id, { folder: path.join(dir, 'pilot-app') });
    wf.update(wf.find('Forge')!.id, { folder: path.join(dir, 'forge-app') });
    // "wait" works until steered or stopped: both are running at once before either is let go.
    const a = await wf.assign(wf.find('Pilot')!.id, 'wait');
    const b = await wf.assign(wf.find('Forge')!.id, 'wait');
    // Both turns under way: the Demo agent has begun each (its thought), so words can go into a running turn.
    await waitFor(() => [a, b].every((x) => !!core.chat(x.chatId)?.busy && core.chat(x.chatId)!.items.some((i) => i.kind === 'thought')));
    expect(a.chatId).not.toBe(b.chatId);
    expect(core.chat(a.chatId)).toMatchObject({ crew: 'Pilot', cwd: path.join(dir, 'pilot-app') });
    expect(core.chat(b.chatId)).toMatchObject({ crew: 'Forge', cwd: path.join(dir, 'forge-app') });
    expect(wf.views().filter((v) => v.state === 'working').map((v) => v.name)).toEqual(['Pilot', 'Forge']);
    // Words for Pilot go into Pilot's running turn, not Forge's.
    const steered = await wf.assign(wf.find('Pilot')!.id, 'and add a README');
    expect(steered.into).toBe('turn');
    await waitFor(() => !core.chat(a.chatId)!.busy, 20_000);
    expect(core.chat(b.chatId)!.busy).toBe(true);
    const pilotSaid = core.chat(a.chatId)!.items.flatMap((i) => (i.kind === 'agent' ? [i.text] : []));
    expect(pilotSaid).toContain('Steered: and add a README');
    await wf.assign(wf.find('Forge')!.id, 'and finish up');
    await waitFor(() => !core.chat(b.chatId)!.busy, 20_000);
    expect(core.chat(b.chatId)!.items.flatMap((i) => (i.kind === 'agent' ? [i.text] : []))).toContain('Steered: and finish up');
    expect(core.chat(a.chatId)!.items.flatMap((i) => (i.kind === 'agent' ? [i.text] : []))).not.toContain('Steered: and finish up');
    // A real project each, in its own folder, at the same time: the Demo agent's "project" builds calc/ in its folder.
    const p = await wf.assign(wf.find('Pilot')!.id, 'project');
    const f = await wf.assign(wf.find('Forge')!.id, 'project');
    await waitFor(() => !!core.chat(p.chatId)?.busy && !!core.chat(f.chatId)?.busy, 10_000);
    await waitFor(() => !core.chat(p.chatId)!.busy && !core.chat(f.chatId)!.busy, 60_000);
    expect(existsSync(path.join(dir, 'pilot-app', 'calc'))).toBe(true);
    expect(existsSync(path.join(dir, 'forge-app', 'calc'))).toBe(true);
    expect(wf.views().slice(0, 2).map((v) => [v.name, v.state, v.turns])).toEqual([
      ['Pilot', 'idle', 2],
      ['Forge', 'idle', 2],
    ]);
  }, 120_000);

  it('a Reviewer may not change files: its write is refused, the file stays as it was', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    let saved: CrewMember[] | undefined;
    const wf = new Workforce({ core, load: () => saved, save: (m) => void (saved = m), folders: () => [dir], defaultAgent: () => 'demo' });
    const warden = wf.find('Warden')!;
    const r = await wf.assign(warden.id, 'edit notes.txt');
    await waitFor(() => core.chat(r.chatId)!.turns > 0 || (!core.chat(r.chatId)!.busy && core.chat(r.chatId)!.items.some((i) => i.kind === 'agent')), 20_000);
    await waitFor(() => !core.chat(r.chatId)!.busy, 20_000);
    expect(core.chat(r.chatId)!.role).toBe('review');
    expect(existsSync(path.join(dir, 'notes.txt')) ? readFileSync(path.join(dir, 'notes.txt'), 'utf8') : '(none)').not.toMatch(/demo/i);
    const said = JSON.stringify(core.chat(r.chatId)!.items);
    expect(said).toMatch(/Warden is a Reviewer: it may not edit files or run commands/);
  }, 60_000);
});

describe('the desktop lock across FriedLiver windows (a lock file)', () => {
  const lockFile = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-mlock-')), 'desktop.lock');
  /** Another process that holds the lock file like a FriedLiver window would, until killed or `ms` pass. */
  const otherWindow = (file: string, ms: number) => {
    const child = spawn(process.execPath, ['-e', `
      const fs = require('fs');
      fs.writeFileSync(${JSON.stringify(file)}, JSON.stringify({ pid: process.pid, token: 'other', name: 'Scout', since: Date.now(), beat: Date.now() }), { flag: 'wx' });
      const beat = setInterval(() => fs.writeFileSync(${JSON.stringify(file)}, JSON.stringify({ pid: process.pid, token: 'other', name: 'Scout', since: Date.now(), beat: Date.now() })), 50);
      process.stdout.write('held\\n');
      setTimeout(() => { clearInterval(beat); fs.unlinkSync(${JSON.stringify(file)}); process.exit(0); }, ${ms});
    `], { stdio: ['ignore', 'pipe', 'inherit'] });
    const held = new Promise<void>((r) => child.stdout.once('data', () => r()));
    return { child, held, exited: new Promise<void>((r) => child.once('exit', () => r())) };
  };

  it('two windows take turns: a step in one never runs while the other’s does, and the waiting one says who has it', async () => {
    const file = lockFile();
    const a = new DesktopLock({ machine: new MachineLock({ file, pollMs: 10 }) });
    const b = new DesktopLock({ machine: new MachineLock({ file, pollMs: 10 }) });
    const spans: { who: string; start: number; end: number }[] = [];
    const told: string[] = [];
    const step = (lock: DesktopLock, who: string) =>
      lock.hold({ chatId: who, name: who }, never, async () => {
        const s = { who, start: Date.now(), end: 0 };
        spans.push(s);
        await sleep(40);
        s.end = Date.now();
      }, (h) => told.push(`${who} waits for ${h}`));
    await Promise.all([step(a, 'Pilot'), step(b, 'Forge'), step(a, 'Scout'), step(b, 'Warden')]);
    const sorted = [...spans].sort((x, y) => x.start - y.start);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].start).toBeGreaterThanOrEqual(sorted[i - 1].end);
    expect(sorted).toHaveLength(4);
    expect(told.some((t) => / waits for \w+ \(another window\)$/.test(t))).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it('waits for another process holding it, then goes; shows it as held elsewhere meanwhile', async () => {
    const file = lockFile();
    const other = otherWindow(file, 400);
    await other.held;
    const lock = new DesktopLock({ machine: new MachineLock({ file, pollMs: 10 }) });
    const told: string[] = [];
    const t = Date.now();
    const went = lock.hold({ chatId: 'p', name: 'Pilot' }, never, async () => Date.now(), (h) => told.push(h));
    await waitFor(() => lock.state().elsewhere === 'Scout (another window)', 2000);
    expect(lock.state().waiting.map((w) => w.name)).toEqual(['Pilot']);
    const at = await went;
    await other.exited;
    expect(at - t).toBeGreaterThanOrEqual(300);
    expect(told).toEqual(['Scout (another window)']);
  });

  it('a window that crashed while holding it never blocks the others', async () => {
    const file = lockFile();
    const other = otherWindow(file, 60_000);
    await other.held;
    other.child.kill('SIGKILL');
    await other.exited;
    expect(existsSync(file)).toBe(true);
    const lock = new DesktopLock({ machine: new MachineLock({ file, pollMs: 10 }) });
    await expect(lock.hold({ chatId: 'p', name: 'Pilot' }, never, async () => 'went')).resolves.toBe('went');
  });

  it('a holder whose heartbeat stopped (frozen) is taken over once it is stale', async () => {
    const file = lockFile();
    // Timed from the heartbeat itself: a slow disk before the wait starts changes nothing.
    const beat = Date.now() - 300;
    writeFileSync(file, JSON.stringify({ pid: process.pid, token: 'frozen', name: 'Scout', since: beat - 60_000, beat }));
    const lock = new DesktopLock({ machine: new MachineLock({ file, pollMs: 10, staleMs: 500, beatMs: 100 }) });
    await lock.hold({ chatId: 'p', name: 'Pilot' }, never, async () => {});
    expect(Date.now() - beat).toBeGreaterThanOrEqual(600);
    expect(existsSync(file)).toBe(false);
  });

  it('after the computer slept, a holder that goes on keeps the screen though its heartbeat is old', async () => {
    const file = lockFile();
    const lock = { pid: process.pid, token: 'awake', name: 'Scout', since: Date.now() - 60_000, beat: Date.now() - 60_000 };
    writeFileSync(file, JSON.stringify(lock));
    const stop = new AbortController();
    const waits = new MachineLock({ file, pollMs: 5, staleMs: 5000, beatMs: 400 }).acquire('Pilot', stop.signal);
    waits.catch(() => {});
    await new Promise((r) => setTimeout(r, 60));
    writeFileSync(file, JSON.stringify({ ...lock, beat: Date.now() }));
    await new Promise((r) => setTimeout(r, 600));
    expect((JSON.parse(readFileSync(file, 'utf8')) as { token: string }).token).toBe('awake');
    stop.abort(new Error('Stopped by the person.'));
    await expect(waits).rejects.toThrow('Stopped by the person.');
  });

  it('a step stopped while another window has the screen leaves the line; the next one here goes once it is free', async () => {
    const file = lockFile();
    const other = otherWindow(file, 300);
    await other.held;
    const lock = new DesktopLock({ machine: new MachineLock({ file, pollMs: 10 }) });
    const stop = new AbortController();
    const first = lock.hold({ chatId: 'p', name: 'Pilot' }, stop.signal, async () => 'Pilot went');
    const second = lock.hold({ chatId: 'f', name: 'Forge' }, never, async () => 'Forge went');
    await waitFor(() => !!lock.state().elsewhere, 2000);
    stop.abort(new Error('Stopped by the person.'));
    await expect(first).rejects.toThrow('Stopped by the person.');
    await expect(second).resolves.toBe('Forge went');
    await other.exited;
  });

  it('on Windows, a lock that is just being taken away is waited for; a folder that never lets one be made is an error', async () => {
    const refuse = (code: string) => Object.assign(new Error(`${code}: operation not permitted`), { code });
    const file = lockFile();
    let refusals = 3;
    const create = async (f: string, words: string) => {
      if (refusals-- > 0) throw refuse('EPERM');
      writeFileSync(f, words, { flag: 'wx' });
    };
    let kept = 2;
    const remove = async (f: string) => {
      if (kept-- > 0) throw refuse('EBUSY');
      rmSync(f);
    };
    const go = await new MachineLock({ file, pollMs: 5, platform: 'win32', create, remove }).acquire('Pilot', never);
    expect(refusals).toBe(-1);
    await go();
    expect(existsSync(file)).toBe(false);
    const never_ = async () => Promise.reject(refuse('EPERM'));
    await expect(new MachineLock({ file, pollMs: 5, staleMs: 60, platform: 'win32', create: never_ }).acquire('Pilot', never)).rejects.toThrow('EPERM');
    // Elsewhere the same words mean what they say.
    await expect(new MachineLock({ file, pollMs: 5, platform: 'linux', create: never_ }).acquire('Pilot', never)).rejects.toThrow('EPERM');
  });

  it('a heartbeat on its way when the lock is let go of never writes over the next holder; a lock left blank is taken away', async () => {
    const file = lockFile();
    const at = { file, pollMs: 1, beatMs: 1, staleMs: 400, alive: () => true };
    let inside = 0;
    let most = 0;
    let wrong = 0;
    await Promise.all(
      [1, 2, 3].map(async (pid) => {
        const lock = new MachineLock({ ...at, pid });
        for (let n = 0; n < 40; n++) {
          const go = await lock.acquire(`w${pid}`, never);
          most = Math.max(most, ++inside);
          await new Promise((r) => setTimeout(r, 3));
          const says = await lock.read();
          if (says && says.pid !== pid) wrong++;
          inside--;
          await go();
        }
      }),
    );
    expect({ most, wrong }).toEqual({ most: 1, wrong: 0 });
    writeFileSync(file, '');
    await (await new MachineLock({ file, pollMs: 5, staleMs: 60 }).acquire('Pilot', never))();
    expect(existsSync(file)).toBe(false);
  });
});
