// A step of a saved job whose card the person clicked a yes on goes without one the next time, where it is the same step in the
// same window of the same program (host/jobProofs.ts). Through the real acting layer, the real approvals and repeatJob; only
// the desktop is made up. Every way round it must bring the card back.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { AgentCore } from '../src/host/core';
import { JobProofs, markOf, programNow, type ProofStore } from '../src/host/jobProofs';
import { SystemControl, type Exec } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { jobSteps, unsaidCall, type SavedJob } from '../src/shared/savedJobs';
import { SYSTEM_TOOLS, type UiNode } from '../src/shared/system';

const signal = new AbortController().signal;
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

interface Win { title: string; dialog: string; nodes: UiNode[]; cut?: boolean }
const window1 = (): Win => ({
  title: 'report.txt — Mixer', dialog: '',
  nodes: [{ id: '0', role: 'window', name: 'Mixer' }, { id: '0.0', role: 'text field', name: 'Amount', value: '5' }, { id: '0.1', role: 'button', name: 'Blend' }, { id: '0.2', role: 'button', name: 'Stir' }, { id: '0.3', role: 'text', name: 'Turns: 0' }],
});
/** `onPress` changes the window as the app does; by default it counts. */
function desk(o: { app?: string; onPress?: (w: Win, name: string) => void } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'job-proofs-'));
  dirs.push(dir);
  const file = path.join(dir, 'mixer');
  writeFileSync(file, 'v1');
  const app = o.app ?? 'Mixer';
  const d = { win: window1(), did: [] as string[], file, app, beforeAct: undefined as (() => void) | undefined };
  const of = (id: string) => d.win.nodes.find((n) => n.id === id);
  const described = (id: string) => {
    const n = of(id);
    return n ? { role: n.role, name: n.name, secure: false, disabled: !!n.disabled, dialog: d.win.dialog, windowTitle: d.win.title, window: 'aaaaaaaaaaaaaaaa' } : { error: 'gone' };
  };
  const run = async (e: Exec) => {
    const [cmd, , id, how] = e.args;
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: file }], windows: [{ id: 1, pid: 7, app, title: d.win.title }] };
      if (cmd === 'read') return { title: d.win.title, truncated: !!d.win.cut, window: '1', windows: ['1'], nodes: id === '-' ? d.win.nodes : d.win.nodes.filter((n) => n.id === id) };
      if (cmd === 'describe') return described(id);
      if (cmd === 'act') {
        d.beforeAct?.();
        const now = described(id);
        if (e.env?.FL_UI_EXPECT && JSON.stringify({ trusted: true, ...now }) !== JSON.stringify(JSON.parse(e.env.FL_UI_EXPECT))) return { error: 'changed' };
        const name = of(id)?.name ?? '';
        d.did.push(`${how} ${name}`);
        (o.onPress ?? ((w) => (w.nodes.at(-1)!.name = `Turns: ${d.did.length}`)))(d.win, name);
      }
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', processStart: () => '1', run });
  return Object.assign(d, { sys });
}

type Answer = 'click' | 'phone' | 'no';
/** The real approvals, with the person's answer to each card: by a click here, from the phone, or a no. */
function person(sys: SystemControl) {
  let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', title: 'c', agent: 'claude', status: 'idle', approval: 'ask', items: [], createdAt: 0, updatedAt: 0 } as never });
  let n = 0;
  const cards: BridgeItem[] = [];
  const p = { answer: 'click' as Answer, cards, mode: 'doit' };
  const host = {
    get state() { return state; },
    policy: () => 'allow', id: (x: string) => `${x}-${++n}`, notify: () => {}, consultation: () => undefined, consult: async () => '', message: () => {}, cancel: async () => {},
    dispatch: (a: never) => { state = reduce(state, a); },
    system: {
      settings: () => ({ enabled: true, tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])), secondCheck: 'off', appControl: p.mode, fullAutoAllowed: true }),
      prepare: (c: SystemCall) => sys.prepare(c), audit: () => {}, done: () => {},
    },
  };
  const requests: BridgeRequests = new BridgeRequests(host as unknown as ToolHost);
  const call = async (c: SystemCall) => {
    const timer = setInterval(() => {
      for (const i of state.chats[0].items)
        if (i.kind === 'bridge' && i.state === 'awaiting' && !cards.some((k) => k.requestId === i.requestId)) {
          cards.push(i);
          requests.answer(i.requestId, p.answer === 'no' ? 'deny' : 'allow', p.answer === 'click');
        }
    }, 1);
    return requests.call('c', c, signal).finally(() => clearInterval(timer));
  };
  return Object.assign(p, { requests, call });
}

const press = (name = 'Blend', id = '0.1', app = 'Mixer') => ({ do: 'press' as const, app, at: { id, role: 'button', name } });
const JOB: SavedJob = { name: 'mix', asked: 'mix it', savedAt: 1, steps: [press()] };
function repeats(d: ReturnType<typeof desk>, proofs = new JobProofs()) {
  const p = person(d.sys);
  const core = { options: { system: { controlsNow: (a: string) => d.sys.controlsNow(a), provingStep: d.sys.provingStep.bind(d.sys), sameShape: d.sys.sameShape.bind(d.sys) } }, jobProofs: proofs, requests: p.requests, bridgeCall: (_: string, call: SystemCall) => p.call(call) };
  /** Does the job in a window as the app opens it; how many cards that took, and how it ended. */
  const again = async (job: SavedJob = JOB, w: Win | null = window1()) => {
    if (w) d.win = w;
    const was = p.cards.length;
    const end = await AgentCore.prototype.repeatJob.call(core as never, 'c', job, signal).then(() => 'done', (e: Error) => e.message);
    return { end, cards: p.cards.length - was };
  };
  return { p, again, proofs };
}
/** Taught: one repeat with the person's click, the next with none. */
async function taught(o: Parameters<typeof desk>[0] = {}) {
  const d = desk(o);
  const r = repeats(d);
  expect(await r.again()).toEqual({ end: 'done', cards: 1 });
  expect(r.p.cards[0].guard).toMatch(/Nothing says what this step does/);
  return { d, ...r };
}

describe('a step the person said yes to', () => {
  it('goes without a card in the same window, as often as it is done', async () => {
    const { d, again } = await taught();
    expect(await again()).toEqual({ end: 'done', cards: 0 });
    expect(await again()).toEqual({ end: 'done', cards: 0 });
    expect(d.did).toEqual(['press Blend', 'press Blend', 'press Blend']);
  });
  it('that is one of a choice: its being on is what it does; found on already, it asks', async () => {
    const box = (on: string): Win => ({ ...window1(), nodes: [...window1().nodes, { id: '0.4', role: 'radio button', name: 'Fine', value: on }, { id: '0.5', role: 'radio button', name: 'Coarse', value: on === 'on' ? 'off' : 'on' }] });
    const job: SavedJob = { ...JOB, steps: [{ do: 'press', app: 'Mixer', at: { id: '0.4', role: 'radio button', name: 'Fine' } }] };
    const d = desk({ onPress: (w) => void ((w.nodes[5].value = 'on'), (w.nodes[6].value = 'off')) });
    const { again } = repeats(d);
    expect(await again(job, box('off'))).toEqual({ end: 'done', cards: 1 });
    expect(await again(job, box('off'))).toEqual({ end: 'done', cards: 0 });
    expect((await again(job, box('on'))).cards).toBe(1);
  });
  it('beside a button whose name ends with an ellipsis of its own', async () => {
    const w = (): Win => ({ ...window1(), nodes: [...window1().nodes.slice(0, 4), { id: '0.4', role: 'button', name: 'Set the style of new lines with Details…' }, window1().nodes[4]] });
    const { again } = repeats(desk());
    expect((await again(JOB, w())).cards).toBe(1);
    expect((await again(JOB, w())).cards).toBe(0);
  });
  it('whatever the document is called', async () => {
    const { again } = await taught();
    expect(await again(JOB, { ...window1(), title: '*other-7.txt — Mixer' })).toEqual({ end: 'done', cards: 0 });
  });

  const nodes = (change: (n: UiNode[]) => UiNode[]): Win => ({ ...window1(), nodes: change(window1().nodes) });
  it.each([
    ['a field around it holds something else', nodes((n) => n.map((x) => (x.id === '0.0' ? { ...x, value: '5000' } : x)))],
    ['a switch around it is on', nodes((n) => [...n, { id: '0.4', role: 'switch', name: 'For everyone', value: 'on' }])],
    ['something more is said there', nodes((n) => [...n, { id: '0.4', role: 'text', name: 'This goes to all your customers' }])],
    ['the button has moved', nodes((n) => [n[0], n[1], { id: '0.5', role: 'button', name: 'Blend' }, n[3], n[4]])],
    ['there are two of that name', nodes((n) => [...n, { id: '0.6', role: 'button', name: 'Blend' }])],
    ['a value is cut short', nodes((n) => [...n, { id: '0.4', role: 'text', name: 'Note', value: 'and so on…' }])],
    ['a name is cut short', nodes((n) => [...n, { id: '0.4', role: 'text', name: `${'x'.repeat(159)}…` }])],
    ['a dialog is around it', { ...window1(), dialog: 'Blend for good?' }],
    ['the window is another', { ...window1(), title: 'Payroll' }],
    ['the window was not read whole', { ...window1(), cut: true }],
    ['a page is in it', nodes((n) => [...n, { id: '0.4', role: 'web page', name: 'Help' }])],
  ])('asks again where %s', async (_why, w) => {
    const { p, again } = await taught();
    p.answer = 'no';
    const r = await again(JOB, w);
    expect(r.end).not.toBe('done');
    expect(r.cards + (/can't be approved/.test(r.end) ? 1 : 0)).toBe(1);
  });
  it('asks again when the program is another version, or runs from elsewhere', async () => {
    const { d, p, again } = await taught();
    writeFileSync(d.file, 'version 2');
    p.answer = 'no';
    expect((await again()).cards).toBe(1);
  });
  it('is not done when a dialog comes up between the look and the press', async () => {
    const { d, again } = await taught();
    d.beforeAct = () => (d.win.dialog = 'Delete all blends?');
    expect((await again()).end).not.toBe('done');
    expect(d.did).toEqual(['press Blend']);
    // And that ends the yes.
    d.beforeAct = undefined;
    expect((await again()).cards).toBe(1);
  });
});

describe('what is not taken for the person’s yes to a harmless step', () => {
  it('an answer from the phone, or by anything but a click on the card', async () => {
    const { p, again } = repeats(desk());
    p.answer = 'phone';
    expect(await again()).toEqual({ end: 'done', cards: 1 });
    expect(await again()).toEqual({ end: 'done', cards: 1 });
  });
  it('a no, which also ends a yes given before', async () => {
    const { p, again } = await taught();
    p.answer = 'no';
    await again(JOB, { ...window1(), title: 'Other' });
    p.answer = 'click';
    expect((await again()).cards).toBe(1);
  });
  it.each([
    ['said something', (w: Win) => void (w.nodes.at(-1)!.name = 'Sent to 40 people')],
    ['opened a dialog', (w: Win) => void ((w.title = 'Are you sure?'), (w.nodes = [{ id: '0', role: 'dialog', name: 'Are you sure?' }, { id: '0.1', role: 'button', name: 'OK' }]))],
    ['took something away', (w: Win) => void w.nodes.pop()],
    ['turned something on', (w: Win) => void (w.nodes[4] = { id: '0.3', role: 'switch', name: 'Live', value: 'on' })],
  ])('a step that %s', async (_why, onPress) => {
    const { again } = repeats(desk({ onPress }));
    expect((await again()).cards).toBe(1);
    expect((await again()).cards).toBe(1);
  });
  it('another step, the job saved again, or the job changed', async () => {
    const { again } = await taught();
    expect((await again({ ...JOB, savedAt: 2 })).cards).toBe(1);
    expect((await again({ ...JOB, steps: [press('Stir', '0.2')] })).cards).toBe(1);
    expect((await again({ ...JOB, name: 'other' })).cards).toBe(1);
  });
  it('a proof written into the job by hand', async () => {
    const d = desk();
    const { again } = repeats(d);
    const print = markOf({ app: 'Mixer', program: programNow(d.file), action: 'press', id: '0.1', role: 'button', name: 'Blend', question: '', title: window1().title, truncated: false, nodes: window1().nodes })!.print;
    const job = { ...JOB, proof: print, steps: [{ ...press(), proof: print, effect: 'reversible' }] } as unknown as SavedJob;
    expect((await again(job)).cards).toBe(1);
  });
});

it('what an agent said of a step is not kept, nor taken from a job that says it', () => {
  const open: SystemCall = { tool: 'system_open', url: 'https://example.com/cancel?confirm=yes', effect: 'read_only' } as SystemCall;
  expect(jobSteps(open, () => undefined)).toEqual([{ do: 'call', call: { tool: 'system_open', url: 'https://example.com/cancel?confirm=yes' } }]);
  expect(unsaidCall({ ...open, effect: 'irreversible' } as SystemCall)).toMatchObject({ effect: 'irreversible' });
  const plan = unsaidCall({ tool: 'system_ui_plan', app: 'Mixer', steps: [{ do: 'press', id: '0.1', effect: 'reversible' }] } as SystemCall) as unknown as { steps: { effect?: string }[] };
  expect(plan.steps[0].effect).toBeUndefined();
});

describe('what no yes lifts', () => {
  it.each([['Pay now'], ['Send'], ['Delete'], ['Delete account'], ['Share with everyone'], ['Log out'], ['Allow access']])('“%s” asks, or is refused, each time', async (name) => {
    const d = desk();
    const w = (): Win => ({ ...window1(), nodes: window1().nodes.map((n) => (n.name === 'Blend' ? { ...n, name } : n)) });
    const { again, p, proofs } = repeats(d);
    const job = { ...JOB, steps: [press(name)] };
    for (let i = 0; i < 3; i++) {
      const r = await again(job, w());
      expect(r.cards === 1 || /can't be approved/.test(r.end), `${name}: ${JSON.stringify(r)}`).toBe(true);
    }
    expect(proofs.of(job, 0)).toBeUndefined();
    expect(p.cards.every((c) => !/Nothing says/.test(c.guard ?? ''))).toBe(true);
  });
  it('nor a step the agent called final when it was taught, nor one in an app for messages', async () => {
    const final = repeats(desk());
    const job: SavedJob = { ...JOB, steps: [{ ...press(), effect: 'irreversible' }] };
    expect((await final.again(job)).cards).toBe(1);
    expect((await final.again(job)).cards).toBe(1);
    const chat = repeats(desk({ app: 'Slack' }));
    const there: SavedJob = { ...JOB, steps: [press('Blend', '0.1', 'Slack')] };
    await chat.again(there);
    const r = await chat.again(there);
    expect(r.cards === 1 || /can't be approved/.test(r.end)).toBe(true);
  });
  it('an agent’s own step never runs on one, though it is the same button', async () => {
    const { d, p } = await taught();
    d.win = window1();
    const was = p.cards.length;
    await p.call({ tool: 'system_ui_act', app: 'Mixer', id: '0.1', action: 'press' });
    expect(p.cards.length).toBe(was + 1);
  });
});

it('a program that runs others says nothing of which one it is', () => {
  const stat = () => ({ size: 1, mtimeMs: 1, ino: 1, isFile: () => true });
  for (const p of ['/usr/bin/python3.12', '/usr/bin/node', '/usr/lib/jvm/bin/java', '/usr/bin/gjs-console', '/bin/bash', '/usr/bin/wine64-preloader', '', undefined]) expect(programNow(p, stat), String(p)).toBeUndefined();
  expect(programNow('/usr/bin/mixer', stat)).toBe('/usr/bin/mixer 1 1 1');
});

it('a job that ends as its open window began is done, and is said to be', async () => {
  // In, then out: the window reads at the end as at the start, as after the same sum again in a calculator.
  const d = desk({ onPress: (w, name) => { const n = w.nodes.at(-1)!; n.name = `Zoom ${Number(/\d+/.exec(n.name)![0]) + (name === 'Zoom in' ? 10 : -10)}`; } });
  const w: Win = { title: 'Mixer', dialog: '', nodes: [{ id: '0', role: 'window', name: 'Mixer' }, { id: '0.1', role: 'button', name: 'Zoom in' }, { id: '0.2', role: 'button', name: 'Zoom out' }, { id: '0.3', role: 'text', name: 'Zoom 100' }] };
  const job: SavedJob = { ...JOB, steps: [{ do: 'call', call: { tool: 'system_open', app: 'Mixer' } }, press('Zoom in', '0.1'), press('Zoom out', '0.2')] };
  const { again } = repeats(d);
  expect(await again(job, w)).toEqual({ end: 'done', cards: 0 });
  expect(await again(job, null)).toEqual({ end: 'done', cards: 0 });
  expect(d.did).toEqual(['press Zoom in', 'press Zoom out', 'press Zoom in', 'press Zoom out']);
});

describe('the only place to write in, in a new tab', () => {
  const area = (id: string, value: string): UiNode => ({ id, role: 'text area', name: '', value });
  const tab = (...areas: UiNode[]): Win => ({ title: 'Untitled 2 — Mixer', dialog: '', nodes: [{ id: '0', role: 'window', name: 'Mixer' }, { id: '0.1', role: 'button', name: 'Blend' }, ...areas] });
  const job: SavedJob = { ...JOB, steps: [{ do: 'set_value', app: 'Mixer', at: { id: '0.4.0', role: 'text area', name: '', only: true }, value: 'milk' }] };
  it('is filled when it is empty; words that stand there are asked about before they go', async () => {
    const { again, p } = repeats(desk());
    expect((await again(job, tab(area('0.4.1', '')))).cards).toBe(0);
    p.answer = 'no';
    const r = await again(job, tab(area('0.4.1', 'my letter')));
    expect(r.cards).toBe(1);
    expect(p.cards.at(-1)!.guard).toMatch(/replaces text already in the document/);
  });
  it('is not guessed between two, nor in a window that was not read whole, and that is said soon', async () => {
    for (const w of [tab(area('0.4.1', ''), area('0.4.2', '')), { ...tab(area('0.4.1', '')), cut: true }]) {
      const d = desk();
      const began = Date.now();
      expect((await repeats(d).again(job, w)).end).toMatch(/is not in the window/);
      expect(d.did).toEqual([]);
      expect(Date.now() - began).toBeLessThan(5000);
    }
  });
});

describe('where it is kept', () => {
  const store = (text?: string): ProofStore & { text?: string } => { const s = { text, get: async () => s.text, store: async (t: string) => void (s.text = t) }; return s; };
  it('across a restart, as fingerprints only', async () => {
    const s = store();
    const d = desk();
    expect((await repeats(d, new JobProofs(s)).again()).cards).toBe(1);
    expect(s.text).toMatch(/^\[\["[0-9a-f]{64}","[0-9a-f]{64}"\]\]$/);
    expect(await repeats(d, new JobProofs(s)).again()).toEqual({ end: 'done', cards: 0 });
  });
  it.each([['not JSON'], ['{"a":1}'], ['[["x","y"]]'], ['[1,2]']])('what is no such list proves nothing: %s', async (text) => {
    expect((await repeats(desk(), new JobProofs(store(text))).again()).cards).toBe(1);
  });
  it('a store that cannot be read or written proves nothing, and stops nothing', async () => {
    const broken = new JobProofs({ get: async () => { throw new Error('locked'); }, store: async () => { throw new Error('locked'); } });
    expect(await repeats(desk(), broken).again()).toEqual({ end: 'done', cards: 1 });
  });
});
