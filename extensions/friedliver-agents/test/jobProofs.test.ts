// A step of a saved job whose card the person clicked a yes on goes without one the next time, where it is the same step in the
// same window of the same program (host/jobProofs.ts). Through the real acting layer, the real approvals and repeatJob; only
// the desktop is made up. Every way round it must bring the card back.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { AgentCore } from '../src/host/core';
import { JobProofs, markOf, programNow, saysOnlyLook, type ProofStore, type WholeNode } from '../src/host/jobProofs';
import { SystemControl, type Exec } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { jobSteps, unsaidCall, type SavedJob } from '../src/shared/savedJobs';
import { SYSTEM_TOOLS, type UiNode } from '../src/shared/system';

const signal = new AbortController().signal;
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

interface Win { title: string; dialog: string; nodes: WholeNode[]; cut?: boolean; others?: unknown[] }
const window1 = (): Win => ({
  title: 'report.txt — Mixer', dialog: '',
  nodes: [{ id: '0', role: 'window', name: 'Mixer' }, { id: '0.0', role: 'text field', name: 'Amount', value: '5' }, { id: '0.1', role: 'radio button', name: 'Fine', value: 'off' }, { id: '0.2', role: 'radio button', name: 'Coarse', value: 'on' }, { id: '0.3', role: 'text', name: 'Turns: 0' }],
});
/** As the helper tells of the whole window in one number. */
const printOf = (w: Win): string => createHash('sha256').update(JSON.stringify([w.title, w.nodes, w.others])).digest('hex');
/** One of a choice is on, the others are off. */
const choose = (w: Win, name: string): void => w.nodes.forEach((n) => { if (n.role === 'radio button') n.value = n.name === name ? 'on' : 'off'; });
/** `onPress` changes the window as the app does; by default it chooses. */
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
      if (cmd === 'read') return { title: d.win.title, truncated: !!d.win.cut, window: '1', windows: ['1'], ...(e.env?.FL_UI_PRINT ? { print: d.win.cut ? '' : printOf(d.win), others: d.win.others ?? [] } : {}), nodes: (id === '-' ? d.win.nodes : d.win.nodes.filter((n) => n.id === id)).map((n) => (e.env?.FL_UI_VALUE_MAX ? n : { ...n, selected: undefined })) };
      if (cmd === 'describe') return described(id);
      if (cmd === 'act') {
        d.beforeAct?.();
        const now = described(id);
        if (e.env?.FL_UI_EXPECT && JSON.stringify({ trusted: true, ...now }) !== JSON.stringify(JSON.parse(e.env.FL_UI_EXPECT))) return { error: 'changed' };
        if (e.env?.FL_UI_EXPECT_WINDOW && e.env.FL_UI_EXPECT_WINDOW !== printOf(d.win)) return { error: 'changed' };
        const name = of(id)?.name ?? '';
        d.did.push(`${how} ${name}`);
        (o.onPress ?? choose)(d.win, name);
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
  const p = { answer: 'click' as Answer, cards, mode: 'doit', before: undefined as (() => void) | undefined, /** What a step's answer says besides. */ says: undefined as ((said: string, c: SystemCall) => string) | undefined };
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
          p.before?.();
          requests.answer(i.requestId, p.answer === 'no' ? 'deny' : 'allow', p.answer === 'click');
        }
    }, 1);
    return requests.call('c', c, signal).finally(() => clearInterval(timer));
  };
  return Object.assign(p, { requests, call });
}

const press = (name = 'Fine', id = '0.1', app = 'Mixer', role = 'radio button') => ({ do: 'press' as const, app, at: { id, role, name } });
const JOB: SavedJob = { name: 'mix', asked: 'mix it', savedAt: 1, steps: [press()] };
function repeats(d: ReturnType<typeof desk>, proofs = new JobProofs()) {
  const p = person(d.sys);
  const core = { options: { system: { controlsNow: (a: string) => d.sys.controlsNow(a), provingStep: d.sys.provingStep.bind(d.sys), sameShape: d.sys.sameShape.bind(d.sys) } }, jobProofs: proofs, requests: p.requests, bridgeCall: async (_: string, call: SystemCall) => { const said = await p.call(call); return call.tool === 'system_ui_act' && p.says ? p.says(said, call) : said; } };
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
    expect(d.did).toEqual(['press Fine', 'press Fine', 'press Fine']);
  });
  it('found on already, it asks', async () => {
    const { again } = await taught();
    const w = window1();
    choose(w, 'Fine');
    expect((await again(JOB, w)).cards).toBe(1);
  });
  it('whose click on the card took the keyboard from the app', async () => {
    const w = (): Win => ({ ...window1(), nodes: window1().nodes.map((n) => (n.id === '0.0' ? { ...n, focused: true } : n)) });
    const d = desk();
    const { again, p } = repeats(d);
    p.before = () => d.win.nodes.forEach((n) => delete n.focused);
    expect((await again(JOB, w())).cards).toBe(1);
    expect((await again(JOB, w())).cards).toBe(0);
    // Where the keyboard is elsewhere from the start, it is another window.
    expect((await again(JOB, { ...w(), nodes: w().nodes.map((n) => ({ ...n, focused: n.id === '0.3' })) })).cards).toBe(1);
  });
  it('beside a button whose name ends with an ellipsis of its own', async () => {
    const w = (): Win => ({ ...window1(), nodes: [...window1().nodes.slice(0, 4), { id: '0.4', role: 'button', name: 'Set the style of new lines with Details…' }, window1().nodes[4]] });
    const { again } = repeats(desk());
    expect((await again(JOB, w())).cards).toBe(1);
    expect((await again(JOB, w())).cards).toBe(0);
  });
  it('with the document changed since, or another number on one that has no name', async () => {
    const { again } = await taught();
    expect((await again(JOB, { ...window1(), title: '*report.txt — Mixer' })).cards).toBe(0);
    const d = desk();
    const r = repeats(d);
    expect((await r.again(JOB, { ...window1(), title: 'Untitled — Mixer' })).cards).toBe(1);
    expect((await r.again(JOB, { ...window1(), title: 'Untitled 7 — Mixer' })).cards).toBe(0);
  });
  it.each([['notes.txt — Mixer'], ['report.txt.bak — Mixer'], ['report 2.txt — Mixer'], ['Mail to eve@evil.com — Mixer'], ['bank.com — Mixer'], ['report.txt £9999.00 — Mixer'], ['Payroll'], ['']])('asks where the title is another: %s', async (title) => {
    const { again } = await taught();
    expect((await again(JOB, { ...window1(), title })).cards).toBe(1);
  });

  const nodes = (change: (n: UiNode[]) => UiNode[]): Win => ({ ...window1(), nodes: change(window1().nodes) });
  it.each([
    ['a field around it holds something else', nodes((n) => n.map((x) => (x.id === '0.0' ? { ...x, value: '5000' } : x)))],
    ['a switch around it is on', nodes((n) => [...n, { id: '0.4', role: 'switch', name: 'For everyone', value: 'on' }])],
    ['something more is said there', nodes((n) => [...n, { id: '0.4', role: 'text', name: 'This goes to all your customers' }])],
    ['it has moved', nodes((n) => [n[0], n[1], { ...n[2], id: '0.5' }, n[3], n[4]])],
    ['another row is chosen', nodes((n) => [...n, { id: '0.4', role: 'row', name: 'Invoice Acme', selected: true }])],
    ['there are two of that name', nodes((n) => [...n, { id: '0.6', role: 'radio button', name: 'Fine', value: 'off' }])],
    ['a text is too long to be read whole', nodes((n) => [...n, { id: '0.4', role: 'text area', name: 'Note', value: `${'x'.repeat(19_999)}…` }])],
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
  it.each(['selected', 'focused'] as const)('asks again where another row is %s', async (how) => {
    const rows = (n: number): Win => nodes((all) => [...all, ...['Invoice Acme', 'Invoice Beta'].map((name, i) => ({ id: `0.4.${i}`, role: 'row', name, ...(i === n ? { [how]: true } : {}) }))]);
    const { again } = repeats(desk());
    expect([(await again(JOB, rows(0))).cards, (await again(JOB, rows(0))).cards, (await again(JOB, rows(1))).cards]).toEqual([1, 0, 1]);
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
    expect(d.did).toEqual(['press Fine']);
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
  it.each([
    ['a field changes', (d: ReturnType<typeof desk>) => void (d.win.nodes[1].value = '5000')],
    ['a warning appears', (d: ReturnType<typeof desk>) => void d.win.nodes.push({ id: '0.9', role: 'text', name: 'This sends to all' })],
    ['the title changes', (d: ReturnType<typeof desk>) => void (d.win.title = 'Payroll')],
    ['another row is chosen', (d: ReturnType<typeof desk>) => void d.win.nodes.push({ id: '0.9', role: 'row', name: 'Invoice Beta', selected: true })],
  ])('a press before which, after the last look, %s: it is not done', async (_why, change) => {
    const { d, again } = await taught();
    d.beforeAct = () => change(d);
    expect((await again()).end).not.toBe('done');
    expect(d.did).toEqual(['press Fine']);
  });
  it('a no, which also ends a yes given before', async () => {
    const { p, again } = await taught();
    p.answer = 'no';
    await again(JOB, { ...window1(), title: 'Other' });
    p.answer = 'click';
    expect((await again()).cards).toBe(1);
  });
  it.each([
    ['said something', (w: Win) => (choose(w, 'Fine'), void (w.nodes.at(-1)!.name = 'Sent to 40 people'))],
    ['changed a number', (w: Win) => (choose(w, 'Fine'), void (w.nodes.at(-1)!.name = 'Turns: 7'))],
    ['opened a dialog', (w: Win) => void ((w.title = 'Are you sure?'), (w.nodes = [{ id: '0', role: 'dialog', name: 'Are you sure?' }, { id: '0.1', role: 'button', name: 'OK' }]))],
    ['took something away', (w: Win) => (choose(w, 'Fine'), void w.nodes.pop())],
    ['turned something on', (w: Win) => (choose(w, 'Fine'), void (w.nodes[4] = { id: '0.3', role: 'switch', name: 'Live', value: 'on' }))],
  ])('a step that %s', async (_why, onPress) => {
    const { again } = repeats(desk({ onPress }));
    expect((await again()).cards).toBe(1);
    expect((await again()).cards).toBe(1);
  });
  const two = (): Win => ({ ...window1(), nodes: [window1().nodes[0], ...(['Quality:Coarse:Fine', 'Visibility:Private:Public'] as const).flatMap((g, i) => { const [name, a, b] = g.split(':'); return [{ id: `0.${i + 5}`, role: 'group', name }, { id: `0.${i + 5}.1`, role: 'radio button', name: a, value: 'on' }, { id: `0.${i + 5}.2`, role: 'radio button', name: b, value: 'off' }]; })] });
  const flip = (w: Win, ...names: string[]) => w.nodes.forEach((n) => { if (names.includes(n.name)) n.value = n.value === 'on' ? 'off' : 'on'; });
  it('one that chooses in another group too; in its own alone, it is', async () => {
    const job: SavedJob = { ...JOB, steps: [press('Fine', '0.5.2')] };
    const own = repeats(desk({ onPress: (w) => flip(w, 'Coarse', 'Fine') }));
    expect((await own.again(job, two())).cards).toBe(1);
    expect((await own.again(job, two())).cards).toBe(0);
    const both = repeats(desk({ onPress: (w) => flip(w, 'Coarse', 'Fine', 'Private', 'Public') }));
    expect((await both.again(job, two())).cards).toBe(1);
    expect((await both.again(job, two())).cards).toBe(1);
  });
  // Two choices side by side under one parent, told apart by nothing: FriedLiver cannot say which button is of which.
  const flat = (): Win => ({ ...window1(), nodes: [...window1().nodes, { id: '0.4', role: 'radio button', name: 'Private', value: 'on' }, { id: '0.5', role: 'radio button', name: 'Public', value: 'off' }] });
  it.each([
    ['turns Public on', ['Fine', 'Coarse', 'Public']],
    ['turns Private off', ['Fine', 'Coarse', 'Private']],
    ['moves the other choice', ['Fine', 'Coarse', 'Private', 'Public']],
    ['moves only the other choice', ['Fine', 'Private', 'Public']],
  ])('one that also %s, in a second choice under the same parent', async (_why, names) => {
    const { again } = repeats(desk({ onPress: (w) => flip(w, ...names) }));
    expect([(await again(JOB, flat())).cards, (await again(JOB, flat())).cards]).toEqual([1, 1]);
  });
  it('and one that does so only the next time is not called done', async () => {
    let n = 0;
    const { again } = repeats(desk({ onPress: (w) => flip(w, 'Fine', 'Coarse', ...(++n === 2 ? ['Private', 'Public'] : [])) }));
    expect(await again(JOB, flat())).toEqual({ end: 'done', cards: 1 });
    expect(await again(JOB, flat())).toEqual({ end: expect.stringMatching(/changed something else this time/), cards: 0 });
    expect((await again(JOB, flat())).cards).toBe(1);
  });
  /** A choice of two under a name: in a group so called, under a line of text, or with the text after it. */
  const named = (how: string, about: string, value: string): Win => ({ ...window1(), nodes: [
    window1().nodes[0], { id: '0.0', role: 'text field', name: 'Notes', value: '' }, ...(how === 'text before' ? [{ id: '0.1', role: 'text', name: about }] : []), { id: '0.2', role: 'group', name: how === 'group' ? about : '' },
    { id: '0.2.0', role: 'radio button', name: value, value: 'off' }, { id: '0.2.1', role: 'radio button', name: 'Other', value: 'on' }, ...(how === 'text after' ? [{ id: '0.3', role: 'text', name: about }] : []),
  ] });
  const learns = async (w: () => Win, value: string) => {
    const { again } = repeats(desk({ onPress: choose }));
    const job: SavedJob = { ...JOB, steps: [press(value, '0.2.0')] };
    return [(await again(job, w())).cards, (await again(job, w())).cards];
  };
  it.each([['Subscription plan', 'Standard'], ['Firewall security level', 'Low'], ['Allow access for others', 'Full'], ['Delivery', 'Standard'], ['Send reports', 'Large'], ['Reactor pressure', 'High'], ['Account type', 'Basic'], ['Share with everyone', 'Single'], ['Zugriff', 'Full'], ['अनुमति', 'Full']])('a harmless word under “%s”: %s', async (about, value) => {
    for (const how of ['group', 'text before', ...(/^[A-Z]\w* \w/.test(about) ? ['text after'] : [])]) expect(await learns(() => named(how, about, value), value), how).toEqual([1, 1]);
  });
  it('a harmless word in a window about more', async () => expect(await learns(() => ({ ...named('group', '', 'Low'), title: 'Firewall' }), 'Low')).toEqual([1, 1]));
  it('under a name that is about looks it is learned', async () => {
    for (const about of ['Quality', 'Page view', '']) expect(await learns(() => named('group', about, 'Low'), 'Low'), about).toEqual([1, 0]);
  });
  it('a box that is ticked in a list, or another window of the app that came up', async () => {
    const list = (tick: string): Win => ({ ...window1(), nodes: [...window1().nodes, { id: '0.9', role: 'table', name: '' }, { id: '0.9.0', role: 'cell', name: '', tick }] });
    const { again } = repeats(desk({ onPress: (w, name) => { choose(w, name); w.nodes.at(-1)!.tick = 'on'; } }));
    expect([(await again(JOB, list('off'))).cards, (await again(JOB, list('off'))).cards]).toEqual([1, 1]);
    const more = repeats(desk({ onPress: (w, name) => { choose(w, name); w.others = [['Confirm', 200, 80]]; } }));
    expect([(await more.again()).cards, (await more.again()).cards]).toEqual([1, 1]);
  });
  it('a switch or a box that turns a choice elsewhere', async () => {
    const w = (): Win => ({ ...two(), nodes: [...two().nodes, { id: '0.9', role: 'switch', name: 'Grid', value: 'off' }] });
    const job: SavedJob = { ...JOB, steps: [press('Grid', '0.9', 'Mixer', 'switch')] };
    const other = repeats(desk({ onPress: (x) => flip(x, 'Grid', 'Private', 'Public') }));
    expect([(await other.again(job, w())).cards, (await other.again(job, w())).cards]).toEqual([1, 1]);
    const alone = repeats(desk({ onPress: (x) => flip(x, 'Grid') }));
    expect([(await alone.again(job, w())).cards, (await alone.again(job, w())).cards]).toEqual([1, 0]);
  });
  it('one that did more the next time: it is not called done, and the yes ends', async () => {
    let n = 0;
    const d = desk({ onPress: (w, name) => { choose(w, name); if (++n === 2) w.nodes.push({ id: '0.9', role: 'text', name: 'Sent to all customers' }); } });
    const { again } = repeats(d);
    expect(await again()).toEqual({ end: 'done', cards: 1 });
    const second = await again();
    expect(second).toMatchObject({ cards: 0, end: expect.stringMatching(/changed something else this time/) });
    expect((await again()).cards).toBe(1);
  });
  // A repeat stops on a step that was not seen to work (savedJobs.ts), whoever said yes to it, and learns nothing from one.
  describe.each([
    ['Not confirmed: Press radio button “Fine” in Mixer, but nothing in Mixer’s window changed afterwards, so it may not have worked.', /^Not confirmed/],
    ['Done: Press radio button “Fine” in Mixer. Step 1 changed nothing FriedLiver could see.', /nothing was seen to change after/],
  ])('a step of which it is said: %s', (words, why) => {
    it('on a yes given before, it is not called done', async () => {
      const { d, p, again } = await taught();
      p.says = () => words;
      expect(await again()).toEqual({ end: expect.stringMatching(why), cards: 0 });
      expect(d.did).toEqual(['press Fine', 'press Fine']);
    });
    it('with a yes given now, that yes is not kept', async () => {
      const { p, again, proofs } = repeats(desk());
      p.says = () => words;
      expect(await again()).toEqual({ end: expect.stringMatching(why), cards: 1 });
      expect(proofs.of(JOB, 0)).toBeUndefined();
      p.says = undefined;
      expect(await again()).toEqual({ end: 'done', cards: 1 });
    });
  });
  it.each(
    ['Public', 'Everyone', 'For everyone', 'Microphone', 'Charge', 'Settle', 'Sign', 'Betalen', 'Оплатить', 'Transmit', 'Dispatch', 'Broadcast', 'Stuur', 'Move to Bin', 'Verwijderen', 'Удалить', '모두 삭제', 'Run', 'Execute', 'Push', 'Yes', 'OK', 'Continue', 'Live', 'Record', 'Sync', 'Camera', 'Location', 'Shared', '公開', 'عام', 'Ρublic', 'Fine and publish', 'Bold move', '', 'R', '…'],
  )('a control called “%s”', async (name) => {
    expect(saysOnlyLook(name)).toBe(false);
    for (const role of ['switch', 'button']) {
      const w = (): Win => ({ ...window1(), nodes: [...window1().nodes, { id: '0.9', role, name, ...(role === 'switch' ? { value: 'off' } : {}) }] });
      const { again, proofs } = repeats(desk({ onPress: (x) => void (role === 'switch' ? (x.nodes.at(-1)!.value = 'on') : (x.nodes[4].name = 'Turns: 1')) }));
      const job: SavedJob = { ...JOB, steps: [press(name, '0.9', 'Mixer', role)] };
      await again(job, w());
      expect(proofs.of(job, 0), role).toBeUndefined();
    }
  });
  it('a plain button, by whatever name: nothing it shows says that this was all', async () => {
    const w = (): Win => ({ ...window1(), nodes: [...window1().nodes, { id: '0.9', role: 'button', name: 'Smooth' }] });
    const { again } = repeats(desk({ onPress: (x) => void (x.nodes[4].name = 'Turns: 1') }));
    const job: SavedJob = { ...JOB, steps: [press('Smooth', '0.9', 'Mixer', 'button')] };
    expect([(await again(job, w())).cards, (await again(job, w())).cards]).toEqual([1, 1]);
  });
  it('another step, the job saved again, or the job changed', async () => {
    const { again } = await taught();
    expect((await again({ ...JOB, savedAt: 2 })).cards).toBe(1);
    expect((await again({ ...JOB, steps: [press('Coarse', '0.2')] })).cards).toBe(1);
    expect((await again({ ...JOB, name: 'other' })).cards).toBe(1);
  });
  it('a proof written into the job by hand', async () => {
    const d = desk();
    const { again } = repeats(d);
    const print = markOf({ app: 'Mixer', program: programNow(d.file), action: 'press', id: '0.1', role: 'radio button', name: 'Fine', question: '', title: window1().title, truncated: false, window: printOf(window1()), nodes: window1().nodes })!.print;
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
    const w = (): Win => ({ ...window1(), nodes: window1().nodes.map((n) => (n.name === 'Fine' ? { ...n, role: 'button', value: undefined, name } : n)) });
    const { again, p, proofs } = repeats(d);
    const job = { ...JOB, steps: [press(name, '0.1', 'Mixer', 'button')] };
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
    const there: SavedJob = { ...JOB, steps: [press('Fine', '0.1', 'Slack')] };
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
  for (const p of ['pypy3', 'pythonw', 'julia', 'R', 'octave-gui', 'luajit', 'guile', 'racket', 'erl', 'beam.smp', 'qemu-system-x86_64', 'VirtualBoxVM', 'zenity', 'yad', 'kdialog', 'busybox', 'AppRun', 'ld-linux-x86-64.so.2', 'nw', 'godot', 'steam', 'soffice.bin', 'matlab', 'wineserver', 'dart', 'jupyter', 'electron28', 'chrome', 'code']) expect(programNow(`/usr/bin/${p}`, stat), p).toBeUndefined();
  for (const p of ['/usr/bin/python3.12', '/usr/bin/node', '/usr/lib/jvm/bin/java', '/usr/bin/gjs-console', '/bin/bash', '/usr/bin/wine64-preloader', '', undefined]) expect(programNow(p, stat), String(p)).toBeUndefined();
  expect(programNow('/usr/bin/mixer', stat)).toBe('/usr/bin/mixer 1 1 1');
});

it('a job that ends as its open window began is done, and is said to be', async () => {
  // In, then out: the window reads at the end as at the start, as after the same sum again in a calculator.
  const d = desk({ onPress: (w, name) => { const n = w.nodes.at(-1)!; n.name = `Zoom ${Number(/\d+/.exec(n.name)![0]) + (name === 'Zoom in' ? 10 : -10)}`; } });
  const w: Win = { title: 'Mixer', dialog: '', nodes: [{ id: '0', role: 'window', name: 'Mixer' }, { id: '0.1', role: 'button', name: 'Zoom in' }, { id: '0.2', role: 'button', name: 'Zoom out' }, { id: '0.3', role: 'text', name: 'Zoom 100' }] };
  const job: SavedJob = { ...JOB, steps: [{ do: 'call', call: { tool: 'system_open', app: 'Mixer' } }, press('Zoom in', '0.1', 'Mixer', 'button'), press('Zoom out', '0.2', 'Mixer', 'button')] };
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
