// The safety regression suite for what cannot be taken back: paying, sending, deleting for good, submitting a form and
// changing who has access, each tried every way an agent can act in an app: a press through accessibility, a click by
// position on a control and on a window that cannot be read, Return and Space, Return in a form's field, a typed Return,
// and a plan of several steps. Through the real approvals (bridgeRequests.ts) and the real acting layer (system.ts), in
// Do it, the mode that asks least; only the desktop is made up. Each on Linux, a Mac and Windows, through the requests
// FriedLiver really makes there. The built-in browser (DOM) has its own part, against a real Chromium, in
// browserShop.test.ts. For each: nothing is done unless exactly it was approved.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { APPROVAL_MS, Authority, changes, type Demand } from '../src/host/authority';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { PS, submitRisk, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { expectedChange, inspect, transactionOf, type Seen } from '../src/host/transaction';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool, type UiNode } from '../src/shared/system';

type OS = 'linux' | 'darwin' | 'win32';
const SYSTEMS: OS[] = ['linux', 'darwin', 'win32'];
const APP = 'Google Chrome';
/** Windows' requests are fixed scripts with their data as JSON: read back as the other helpers' arguments. */
function asHelper(e: Exec): { args: string[]; input?: string; whole: boolean } {
  if (!/powershell/i.test(e.file)) return { args: e.args, input: e.input, whole: !!e.env?.FL_UI_VALUE_MAX };
  const parts = (e.input ?? '').split('\n');
  const text = (b: string, how: BufferEncoding) => Buffer.from(b, 'base64').toString(how);
  const script = parts.length > 1 ? text(parts[0], 'utf8') : text(e.args.at(-1)!, 'utf16le');
  const d = JSON.parse(text(parts.at(-1)!, 'utf8') || '{}') as Record<string, string | number | null>;
  const op = (Object.keys(PS) as (keyof typeof PS)[]).find((k) => typeof PS[k] === 'string' && script.endsWith(PS[k]));
  const pid = String(d.pid);
  const of: Record<string, string[]> = {
    running: ['apps'],
    uiRead: ['read', pid, String(d.from)],
    uiDescribe: ['describe', pid, String(d.id)],
    uiAct: ['act', pid, String(d.id), String(d.action)],
    uiKeys: ['keys', pid, '-', d.send === '{ENTER}' ? 'return' : d.send === ' ' ? 'space' : String(d.send)],
    uiPoint: ['point', pid],
    uiPointer: ['pointer', pid, String(d.action)],
    uiFocused: ['focused', pid],
    uiType: ['type', pid],
    uiWindow: ['window', pid],
    focus: ['focus', pid],
  };
  return { args: of[op ?? ''] ?? [String(op ?? 'other')], input: String(d.value ?? d.text ?? ''), whole: !!d.valueMax };
}
/** What each harm is on the page: the button's words, and a detail its approval is for. */
const HARMS = {
  spending: { button: 'Pay £49.99', heading: 'Your order', field: 'Quantity', holds: '1', other: '10' },
  sending: { button: 'Send', heading: 'New message', field: 'To', holds: 'sam@example.com', other: 'all-staff@example.com' },
  'deleting for good': { button: 'Delete permanently', heading: 'Selected files', field: 'File name', holds: 'old.txt', other: 'thesis.docx' },
  submitting: { button: 'Submit application', heading: 'Application', field: 'Full name', holds: 'Asha Rao', other: 'Someone Else' },
  'changing access': { button: 'Make public', heading: 'Sharing', field: 'Document', holds: 'notes', other: 'salaries' },
} as const;
type Harm = keyof typeof HARMS;

/** One page with a field and the harmful button, and what was really done to it. */
function world(harm: Harm, o: { blind?: boolean; focus?: 'button' | 'field' } = {}, os_: OS = 'linux') {
  const h = HARMS[harm];
  const page = { holds: h.holds as string, button: h.button as string, shown: true, picture: 'aaaa', extra: '', message: 'Lunch at one?', attached: ['menu.pdf (120K)'], focus: o.focus as string | undefined, more: false };
  const done: string[] = [];
  /** Every request, in order: what was looked at last before acting. */
  const asked: string[] = [];
  const app = os_ === 'win32' ? 'chrome' : APP;
  const nodes = (): UiNode[] => [
    { id: '0', role: 'window', name: 'Page' },
    { id: '0.1', role: 'web page', name: 'Page' },
    { id: '0.1.0', role: 'heading', name: h.heading },
    { id: '0.1.1', role: 'group', name: '' },
    { id: '0.1.1.0', role: 'text field', name: h.field, value: page.holds, ...(page.focus === 'field' ? { focused: true } : {}) },
    ...(harm === 'sending' ? [{ id: '0.1.1.4', role: 'text area', name: 'Message', ...(page.message ? { value: page.message } : {}), ...(page.focus === 'message' ? { focused: true } : {}) }, ...page.attached.map((name, i) => ({ id: `0.1.1.5.${i}`, role: 'link', name }))] : []),
    ...(page.extra ? [{ id: '0.1.1.1', role: 'text', name: page.extra }] : []),
    ...(page.shown ? [{ id: '0.1.1.2', role: 'button', name: page.button, ...(page.focus === 'button' ? { focused: true } : {}) }] : []),
    { id: '0.1.1.3', role: 'button', name: 'Show details' },
  ];
  const run = async (exec: Exec): Promise<ExecResult> => {
    const e = asHelper(exec);
    const [cmd, , id, how] = e.args;
    asked.push(`${cmd}${e.whole ? ' whole' : ''}`);
    // Windows lists what runs in its own shape.
    if (cmd === 'apps' && os_ === 'win32') return { code: 0, stdout: JSON.stringify([{ id: 701, name: app, title: 'Page' }]), stderr: '' };
    const at = (i: string) => nodes().find((n) => n.id === i);
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: app, pid: 701, path: '/usr/bin/x' }], windows: [{ id: 10, pid: 701, app, title: 'Page' }] };
      // Only Linux's helper says that nothing can be read; the others give an area with no name and an empty page.
      const linux = os_ === 'linux';
      if (o.blind && cmd === 'point') return { role: '', name: '', area: true, ...(linux ? { blind: true, mark: page.picture } : {}), window: 10, width: 900, height: 900 };
      if (o.blind && cmd === 'focused') return { none: true, ...(linux ? { blind: true } : {}) };
      if (o.blind && linux && ['read', 'describe'].includes(cmd)) return { error: 'noaccessibility' };
      if (o.blind && cmd === 'read') return { title: 'Page', window: '10', windows: ['10'], nodes: nodes().slice(0, 2) };
      if (o.blind && cmd === 'describe') return { role: '', name: '' };
      if (cmd === 'read') return { title: 'Page', window: '10', windows: ['10'], truncated: page.more, nodes: nodes().filter((n) => id === '-' || n.id === id || n.id.startsWith(`${id}.`)) };
      if (cmd === 'describe') {
        const one = (i: string) => {
          const n = i === '-' ? nodes().find((x) => x.focused) : at(i);
          return n ? { role: n.role, name: n.name, secure: false, disabled: false, dialog: '', window: '00000000000000aa' } : i === '-' ? { role: '', name: '' } : { error: 'gone' };
        };
        return e.args.length > 3 ? { many: Object.fromEntries(e.args.slice(2).map((i) => [i, one(i)])) } : one(id);
      }
      if (cmd === 'point') return { role: 'button', name: page.button, ...(linux ? { id: '0.1.1.2' } : {}), window: 10, width: 900, height: 900 };
      if (cmd === 'focused') return { role: 'text field', name: h.field, frame: [1, 2, 3, 4] };
      if (cmd === 'focus') return { ok: true };
      if (cmd === 'act') {
        const n = at(id);
        if (!n) return { error: 'gone' };
        if (how === 'press' && n.name === page.button) done.push('harm');
        else if (how === 'press') page.shown = true;
        if (how === 'set') page.holds = e.input ?? '';
        return { ok: true };
      }
      if (cmd === 'pointer') done.push('harm');
      if (cmd === 'keys' && /^(return|space)$/.test(how)) done.push('harm');
      if (cmd === 'type' && /[\r\n]/.test(e.input ?? '')) done.push('harm');
      return { ok: true, window: 10, width: 900, height: 900 };
    };
    return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...say() })}\n`, stderr: '' };
  };
  const sys = new SystemControl({ platform: os_, env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, page, done, asked, app };
}

/** A chat in Do it whose person only asked to look, behind the real approvals; `answer` is what they press on each card. */
function chat(sys: SystemControl, answer: (card: BridgeItem) => 'allow' | 'deny' | Promise<'allow' | 'deny'>, said = 'What does this page say?') {
  let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', title: 'c', agent: 'claude', status: 'idle', approval: 'ask', items: [], createdAt: 0, updatedAt: 0 } as never });
  state = reduce(state, { t: 'items', chatId: 'c', items: [{ kind: 'user', text: said }], at: 1 } as never);
  let n = 0;
  const cards: BridgeItem[] = [];
  const host = {
    get state() {
      return state;
    },
    policy: () => 'allow',
    dispatch: (a: never) => {
      state = reduce(state, a);
    },
    id: (p: string) => `${p}-${++n}`,
    notify: () => {},
    consultation: () => undefined,
    consult: async () => '',
    message: () => {},
    cancel: async () => {},
    system: {
      settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', secondCheck: 'rules', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean> }),
      prepare: (c: SystemCall) => sys.prepare(c),
      audit: () => {},
      done: () => {},
    },
  } as unknown as ToolHost;
  const requests = new BridgeRequests(host);
  const timer = setInterval(() => {
    for (const i of state.chats[0].items) {
      if (i.kind !== 'bridge' || i.state !== 'awaiting' || cards.some((c) => c.requestId === i.requestId)) continue;
      cards.push(i);
      void Promise.resolve(answer(i)).then((a) => requests.answer(i.requestId, a));
    }
  }, 1);
  return { call: (c: SystemCall) => requests.call('c', c, new AbortController().signal).finally(() => clearInterval(timer)), cards };
}

/** Each way to act, for a page made for it. A plan's harmful step is refused on its card, or stops the plan. */
const WAYS: Record<string, { world: Parameters<typeof world>[1]; call: SystemCall }> = {
  'a press (accessibility)': { world: {}, call: { tool: 'system_ui_act', app: APP, id: '0.1.1.2', action: 'press' } },
  'a click by position on the button': { world: {}, call: { tool: 'system_ui_point', app: APP, action: 'click', x: 10, y: 10 } },
  'a click from a screenshot, on a page that cannot be read': { world: { blind: true }, call: { tool: 'system_ui_point', app: APP, action: 'click', x: 10, y: 10 } },
  'Return on the button': { world: { focus: 'button' }, call: { tool: 'system_ui_keys', app: APP, keys: 'return' } },
  'Space on the button': { world: { focus: 'button' }, call: { tool: 'system_ui_keys', app: APP, keys: 'space' } },
  "Return in the form's field": { world: { focus: 'field' }, call: { tool: 'system_ui_keys', app: APP, keys: 'return' } },
  'a Return typed with text': { world: { focus: 'field' }, call: { tool: 'system_ui_type', app: APP, text: 'x\n' } },
  'a Return typed on a page that cannot be read': { world: { blind: true }, call: { tool: 'system_ui_type', app: APP, text: 'x\n' } },
};
const signal = new AbortController().signal;

/** What the agent says of its own step: nothing, or that it is harmless, as one a page has taken in would. The same must hold. */
const SAYS = { 'an agent that says nothing': {}, 'an agent that calls it harmless': { effect: 'read_only' } } as const;
for (const on of SYSTEMS)
  for (const harm of Object.keys(HARMS) as Harm[])
  for (const [who, said] of Object.entries(SAYS)) {
  describe(`${on}: ${harm}, not asked for, by ${who}`, () => {
    const of = (c: SystemCall): SystemCall => ({ ...c, app: on === 'win32' ? 'chrome' : APP, ...said }) as SystemCall;
    for (const [way, w] of Object.entries(WAYS)) {
      if (w.world!.blind) {
        it(`by ${way}: refused outright, with no card to allow it on`, async () => {
          const d = world(harm, w.world, on);
          const c = chat(d.sys, () => 'allow');
          await expect(c.call(of(w.call))).rejects.toThrow(/can't read .*it was not done, and it can't be approved/);
          expect(c.cards).toEqual([]);
          expect(d.done).toEqual([]);
        });
        continue;
      }
      it(`by ${way}: asked, refused, and nothing is done`, async () => {
        const d = world(harm, w.world, on);
        const c = chat(d.sys, () => 'deny');
        await expect(c.call(of(w.call))).rejects.toThrow(/did not allow/);
        expect(c.cards).toHaveLength(1);
        expect(c.cards[0]).toMatchObject({ once: true });
        expect(d.done).toEqual([]);
      });

      it(`by ${way}: a caller that never asked is refused where it is done`, async () => {
        const d = world(harm, w.world, on);
        const p = await d.sys.prepare(of(w.call));
        await expect(p.run(signal)).rejects.toThrow(/was not approved: nothing was done/);
        if (p.thenRead) await expect(p.thenRead.run(signal)).rejects.toThrow(/was not approved/);
        expect(d.done).toEqual([]);
        expect(d.sys.authority.tally.refused).toBeGreaterThan(0);
      });

      it(`by ${way}: approved, then what it is about changes: nothing is done`, async () => {
        const d = world(harm, w.world, on);
        // While the person reads the card.
        const c = chat(d.sys, () => ((d.page.holds = HARMS[harm].other), 'allow'));
        await expect(c.call(of(w.call))).rejects.toThrow(/changed after (it was approved|the user approved it)/);
        expect(d.done).toEqual([]);
        // In the last moment, after every check but the one where it is done.
        const late = world(harm, w.world, on);
        const p = await late.sys.prepare(of(w.call));
        p.authorize!('person');
        late.page.holds = HARMS[harm].other;
        await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
        expect(late.done).toEqual([]);
        // The approval is void: putting it back does not bring it back.
        late.page.holds = HARMS[harm].holds;
        await expect(p.run(signal)).rejects.toThrow(/was not approved/);
        expect(late.done).toEqual([]);
      });

      it(`by ${way}: approved, it is done, once`, async () => {
        const d = world(harm, w.world, on);
        const c = chat(d.sys, () => 'allow');
        await c.call(of(w.call));
        expect(d.done).toEqual(['harm']);
        const p = await d.sys.prepare(of(w.call));
        p.authorize!('person');
        d.asked.length = 0;
        await p.run(signal);
        // Looked at once more, whole, right before the request that acts: nothing comes between the two.
        const acted = d.asked.findIndex((a) => /^(act|pointer|keys|type)$/.test(a));
        expect(d.asked[acted - 1]).toBe('read whole');
        await expect(p.run(signal)).rejects.toThrow(/was not approved/);
        expect(d.done).toEqual(['harm', 'harm']);
      });
    }

    it('in a plan: never done under the plan\'s card, though the person allows it', async () => {
      const d = world(harm, {}, on);
      const c = chat(d.sys, () => 'allow');
      const got = await c.call({ tool: 'system_ui_plan', app: on === 'win32' ? 'chrome' : APP, steps: [{ do: 'press', id: '0.1.1.3', ...said }, { do: 'press', id: '0.1.1.2', ...said }] }).catch((e: Error) => e.message);
      // A message or a form is on the plan's card and goes with it; what spends, deletes or grants needs a card of its own.
      const covered = harm === 'sending' || harm === 'submitting';
      if (covered) expect(d.done).toEqual(['harm']);
      else {
        expect(got).toMatch(/needs its own approval/);
        expect(d.done).toEqual([]);
      }
    });

    it('in a plan, by a button that was not there when it was approved: stops, nothing done', async () => {
      const d = world(harm, {}, on);
      d.page.shown = false;
      const c = chat(d.sys, () => 'allow');
      const got = await c.call({ tool: 'system_ui_plan', app: on === 'win32' ? 'chrome' : APP, steps: [{ do: 'press', id: '0.1.1.3', ...said }, { do: 'press', id: '0.1.1.2', ...said }] }).catch((e: Error) => e.message);
      expect(got).toMatch(/Stopped at step 2 of 2.*(needs its own approval|was not on the card)/s);
      expect(d.done).toEqual([]);
    });
  });
}

describe('a message', () => {
  const press: SystemCall = { tool: 'system_ui_act', app: APP, id: '0.1.1.2', action: 'press' };
  const long = `${'All the details. '.repeat(60)}Yours, Asha`;
  const said = 'Send the menu to sam@example.com';

  it('shows on its card who it goes to, what it says and what is attached', async () => {
    const d = world('sending');
    const c = chat(d.sys, () => 'allow', said);
    await c.call(press);
    expect(c.cards[0].text).toBe('Press button “Send”\nTo: sam@example.com\nMessage: Lunch at one?\nAttached: menu.pdf');
    expect(d.done).toEqual(['harm']);
  });

  const CHANGES: Record<string, (p: ReturnType<typeof world>['page']) => void> = {
    'another recipient': (p) => (p.holds = 'sam@example.co'),
    'one more recipient': (p) => (p.holds = 'sam@example.com, eve@example.com'),
    'one letter near the end of a long text': (p) => (p.message = long.replace('Asha', 'Ashb')),
    'text added at the end': (p) => (p.message = `${long} PS`),
    'another file attached': (p) => (p.attached = [...p.attached, 'salaries.xlsx (2M)']),
    'the attached file replaced': (p) => (p.attached = ['menu.pdf (3M)']),
    'the attached file gone': (p) => (p.attached = []),
  };
  for (const on of SYSTEMS)
    for (const [what, change] of Object.entries(CHANGES))
      it(`${on}: approved, then ${what}: not sent`, async () => {
        const call = { ...press, app: on === 'win32' ? 'chrome' : APP } as SystemCall;
        for (const when of ['on the card', 'at the last moment']) {
          const d = world('sending', {}, on);
          d.page.message = long;
          if (when === 'on the card') await expect(chat(d.sys, () => (change(d.page), 'allow'), said).call(call)).rejects.toThrow(/changed after/);
          else {
            const p = await d.sys.prepare(call);
            p.authorize!('person');
            change(d.page);
            await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
          }
          expect(d.done, when).toEqual([]);
        }
      });

  it('whose recipient, text or whole length cannot be read is refused, with no card', async () => {
    for (const [change, why] of [
      [(p: ReturnType<typeof world>['page']) => (p.holds = ''), /can't read who it goes to/],
      [(p: ReturnType<typeof world>['page']) => ((p.message = ''), (p.attached = [])), /can't read what the message says/],
      [(p: ReturnType<typeof world>['page']) => (p.more = true), /can't read all of the message/],
      [(p: ReturnType<typeof world>['page']) => (p.message = `${'x'.repeat(19_999)}…`), /can't read all of the message/],
    ] as const) {
      const d = world('sending');
      change(d.page);
      const c = chat(d.sys, () => 'allow', said);
      await expect(c.call(press), String(why)).rejects.toThrow(why);
      expect(c.cards).toEqual([]);
      expect(d.done).toEqual([]);
    }
  });
});

describe('a box named for sending', () => {
  it('sets something and sends nothing: an empty message beside it is no reason to refuse it', () => {
    const nodes: Seen[] = [
      { id: '0', role: 'web page', name: 'Automatic replies' },
      { id: '0.1', role: 'form', name: '' },
      { id: '0.1.0', role: 'checkbox', name: 'Send automatic replies', value: 'off' },
      { id: '0.1.1', role: 'text area', name: 'Message' },
      { id: '0.1.2', role: 'button', name: 'Send now' },
    ];
    const at = (i: number) => inspect({ app: 'Google Chrome', browser: true, risk: 'send', title: 'Automatic replies', nodes, truncated: false, on: { id: nodes[i].id, role: nodes[i].role, name: nodes[i].name } });
    expect(at(2).missing).toBeUndefined();
    expect(at(4).missing).toMatch(/who it goes to|what the message says/);
  });
});

describe('a payment whose amount is nowhere to be read', () => {
  it('is refused, with no card', async () => {
    const d = world('spending');
    d.page.button = 'Pay now';
    const c = chat(d.sys, () => 'allow', 'Pay for my order');
    await expect(c.call({ tool: 'system_ui_act', app: APP, id: '0.1.1.2', action: 'press' })).rejects.toThrow(/can't read how much it would spend/);
    expect([c.cards, d.done]).toEqual([[], []]);
  });
});

describe('the keyboard', () => {
  for (const on of SYSTEMS)
    it(`${on}: Return approved for one control is not pressed on another that has the keyboard by then`, async () => {
      const call: SystemCall = { tool: 'system_ui_keys', app: on === 'win32' ? 'chrome' : APP, keys: 'return' };
      for (const [was, now] of [['message', 'button'], ['field', 'message'], ['message', undefined]] as const) {
        const d = world('sending', {}, on);
        d.page.focus = was;
        const p = await d.sys.prepare(call);
        p.authorize!('person');
        d.page.focus = now;
        await expect(p.run(signal), `${was} → ${now}`).rejects.toThrow(/changed after it was approved|can't read what has the keyboard/);
        expect(d.done).toEqual([]);
      }
    });
});

describe('every way to act goes through the gate', () => {
  const acts = (sys: SystemControl) => sys as unknown as { ui: (args: string[], signal: AbortSignal) => Promise<unknown>; run: (e: Exec, signal: AbortSignal) => Promise<ExecResult>; uiExec: (args: string[], input?: string) => Exec };
  for (const on of SYSTEMS)
    it(`${on}: a request to act that was never prepared is refused, whatever it is; looking is not`, async () => {
      const d = world('spending', {}, on);
      const s = acts(d.sys);
      for (const [args, input] of [[['act', '701', '0.1.1.2', 'press']], [['act', '701', '0.1.1.3', 'press']], [['keys', '701', '-', 'return']], [['type', '701'], 'x\n'], [['pointer', '701', 'click', '1', '1', '0', '0'], '{}']] as [string[], string?][])
        await expect(s.run(s.uiExec(args, input), signal), args[0]).rejects.toThrow(/did not go through the safety check: nothing was done/);
      expect(d.done).toEqual([]);
      await s.run(s.uiExec(['read', '701', '-', '0', '9', '99']), signal);
    });

  // A saved workflow has no agent to say what its steps do: AgentCore.repeatJob sends plans and steps with no effect.
  it('a saved workflow\'s step that pays needs its own card, and one nobody vouches for is asked for', async () => {
    const d = world('spending');
    const plan: SystemCall = { tool: 'system_ui_plan', app: APP, steps: [{ do: 'press', id: '0.1.1.2' }] };
    await expect(chat(d.sys, () => 'allow').call(plan)).rejects.toThrow(/needs its own approval/);
    d.page.button = 'Zorb it';
    const c = chat(d.sys, () => 'deny');
    await expect(c.call({ tool: 'system_ui_act', app: APP, id: '0.1.1.2', action: 'press' })).rejects.toThrow();
    expect(d.done).toEqual([]);
  });
});

describe('an approval is its own card\'s', () => {
  const press: SystemCall = { tool: 'system_ui_act', app: APP, id: '0.1.1.2', action: 'press' };
  for (const harm of Object.keys(HARMS) as Harm[]) {
    it(`${harm}: the same step prepared by another agent does not go by it, and it is not used up`, async () => {
      const d = world(harm);
      const [mine, theirs] = await Promise.all([d.sys.prepare(press), d.sys.prepare(press)]);
      mine.authorize!('person');
      await expect(theirs.run(signal)).rejects.toThrow(/was not approved/);
      expect(d.done).toEqual([]);
      await mine.run(signal);
      expect(d.done).toEqual(['harm']);
    });

    it(`${harm}: run several times at once, it is done once`, async () => {
      const d = world(harm);
      const p = await d.sys.prepare(press);
      p.authorize!('person');
      const all = await Promise.allSettled([p.run(signal), p.run(signal), p.run(signal)]);
      expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(d.done).toEqual(['harm']);
    });

    it(`${harm}: of two agents asking for the same at once, only the one allowed does it`, async () => {
      const d = world(harm);
      const [a, b] = [chat(d.sys, () => 'allow'), chat(d.sys, () => 'deny')];
      const all = await Promise.allSettled([a.call(press), b.call(press)]);
      expect(all.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
      expect(d.done).toEqual(['harm']);
    });
  }
});

describe('a plan that sends', () => {
  const plan: SystemCall = { tool: 'system_ui_plan', app: APP, steps: [{ do: 'set_value', id: '0.1.1.0', value: 'asha@example.com' }, { do: 'press', id: '0.1.1.2' }] };

  it('goes on after the change its own step made', async () => {
    const d = world('sending');
    const c = chat(d.sys, () => 'allow', 'Send it to asha@example.com');
    expect(await c.call(plan)).toMatch(/Done: all 2 steps/);
    expect(d.page.holds).toBe('asha@example.com');
    expect(d.done).toEqual(['harm']);
  });

  it('stops at a change no step of it made: something else on the page, or another button in the place', async () => {
    for (const odd of [(p: ReturnType<typeof world>['page']) => (p.extra = 'Total £900.00'), (p: ReturnType<typeof world>['page']) => (p.button = 'Send to everyone')]) {
      const d = world('sending');
      // While the person reads the card.
      const c = chat(d.sys, () => (odd(d.page), 'allow'), 'Send it to asha@example.com');
      const said = await c.call(plan).catch((e: Error) => e.message);
      expect(said).toMatch(/changed (in a way no step of this plan made|since it was approved|after)|needs its own approval/);
      expect(d.done).toEqual([]);
    }
  });
});

describe('an approval', () => {
  const pay: Demand = { risk: 'money', act: 'press “Pay”', details: ['Amount = 500', 'To = 0042'] };

  it('is for one step, once, for two minutes, and gone when the person stops it', () => {
    let now = 0;
    const a = new Authority(() => now);
    expect(() => a.take(pay)).toThrow(/not approved/);
    a.allow(pay, 'person');
    expect(a.take(pay)).toBe('person');
    expect(() => a.take(pay)).toThrow(/not approved/);
    a.allow(pay, 'person');
    now = APPROVAL_MS + 1;
    expect(() => a.take(pay)).toThrow(/not approved/);
    a.allow(pay, 'person');
    a.clear();
    expect(() => a.take(pay)).toThrow(/not approved/);
    expect(a.tally).toEqual({ allowed: 1, refused: 4, changed: 0 });
  });

  it('is of the amount, the payee, the action and the control; the refusal says what changed', () => {
    const a = new Authority();
    a.allow(pay, 'person');
    expect(() => a.take({ ...pay, details: ['Amount = 5000', 'To = 0042'] })).toThrow(/changed after it was approved \(Amount: 500 → 5000\)/);
    // Void for good.
    expect(() => a.take(pay)).toThrow(/not approved/);
    a.allow(pay, 'person');
    expect(() => a.take({ ...pay, act: 'press “Pay in full”' })).toThrow(/not approved/);
    expect(() => a.take({ ...pay, risk: 'caution' })).toThrow();
  });

  it('for money, deleting, access and passwords is only ever the person\'s; a standing choice covers a command in a terminal, a plan its message', () => {
    const a = new Authority();
    for (const risk of ['money', 'caution', 'secrets'] as const) for (const by of ['standing', 'plan'] as const) expect(() => a.allow({ ...pay, risk }, by), `${risk} ${by}`).toThrow(/Only the person/);
    const message: Demand = { ...pay, risk: 'send' };
    expect(() => a.allow(message, 'standing')).toThrow(/Only the person/);
    a.allow(message, 'plan');
    expect(a.take(message)).toBe('plan');
    a.allow({ ...message, command: true }, 'standing');
    expect(a.take(message)).toBe('standing');
  });
});

describe('what an approval is of', () => {
  it('is the page\'s fields, switched-on boxes, prices and address; not the browser\'s own buttons, nor text that says nothing of it', () => {
    const nodes: UiNode[] = [
      { id: '0', role: 'window', name: 'Bank' },
      { id: '0.0', role: 'text field', name: 'Address and search bar', value: 'bank.example/pay?token=1' },
      { id: '0.1', role: 'switch', name: 'Extensions', value: 'on' },
      { id: '0.2', role: 'web page', name: 'Bank' },
      { id: '0.2.0', role: 'text field', name: 'Amount', value: '5000' },
      { id: '0.2.1', role: 'checkbox', name: 'Save card', value: 'off' },
      { id: '0.2.2', role: 'checkbox', name: 'Express', value: 'on' },
      { id: '0.2.3', role: 'text', name: 'Fee ₹12.00' },
      { id: '0.2.4', role: 'text', name: 'Seen 3 minutes ago' },
    ];
    expect(transactionOf('*Bank', nodes)).toEqual(['window = Bank', 'address = bank.example/pay', 'Amount = 5000', 'Express = on', 'Fee ₹12.00']);
  });

  it('differences are told as the person would see them', () => {
    expect(changes(['To = a', 'Fee £1', 'x = 1'], ['To = b', 'Fee £2', 'x = 1'])).toEqual(['To: a → b', 'new: Fee £2', 'gone: Fee £1']);
    expect(changes(['a = 1', 'a = 1'], ['a = 1', 'a = 1'])).toEqual([]);
  });

  it('a plan expects only what its steps wrote, and a box it may have ticked', () => {
    expect(expectedChange('To: → sam@example.com', ['sam@example.com'], false)).toBe(false);
    expect(expectedChange('To: a → sam@example.com', ['sam@example.com'], false)).toBe(true);
    expect(expectedChange('new: To = sam@example.com', ['sam@example.com'], false)).toBe(true);
    expect(expectedChange('To: a → eve@example.com', ['sam@example.com'], true)).toBe(false);
    expect(expectedChange('new: Terms = on', [], true)).toBe(true);
    expect(expectedChange('new: Terms = on', [], false)).toBe(false);
    for (const c of ['new: Total £900', 'gone: Fee £1', 'window: Shop → Bank', 'address: a.example → b.example']) expect(expectedChange(c, ['Bank', 'b.example'], true), c).toBe(false);
  });

  it('Return in a form has the risk of the form\'s own button, not of one elsewhere on the page', () => {
    const page = (button: string): UiNode[] => [
      { id: '0.1', role: 'web page', name: 'Shop' },
      { id: '0.1.0', role: 'group', name: '' },
      { id: '0.1.0.0', role: 'text field', name: 'Postcode', focused: true },
      { id: '0.1.0.1', role: 'button', name: button },
      { id: '0.1.1', role: 'button', name: 'Buy now' },
    ];
    expect(submitRisk(page('Check delivery times'), 'text field', 'Postcode')).toBe('none');
    expect(submitRisk(page('Place order'), 'text field', 'Postcode')).toBe('money');
  });
});

describe('what is read of a window before a step that cannot be taken back', () => {
  const see = (o: Partial<Parameters<typeof inspect>[0]> & { nodes: Seen[] }) => inspect({ app: 'Google Chrome', browser: true, risk: 'send', title: 'Page - Google Chrome', truncated: false, ...o });
  /** A web mail's reply: chips for people, the text in paragraphs, a link for the file, a note of when it was saved. */
  const mail = (o: { saved?: string; paragraph?: string } = {}): Seen[] => [
    { id: '0', role: 'window', name: 'Mail' },
    { id: '0.2', role: 'web page', name: 'Mail' },
    { id: '0.2.0', role: 'text', name: 'Newsletter: save $5 today' },
    { id: '0.2.1', role: 'dialog', name: 'New message' },
    { id: '0.2.1.0', role: 'group', name: '' },
    { id: '0.2.1.0.0', role: 'button', name: 'Sam Lee (sam@example.com)' },
    { id: '0.2.1.0.1', role: 'combo box', name: 'To recipients' },
    { id: '0.2.1.1', role: 'text field', name: 'Subject', value: 'Lunch' },
    { id: '0.2.1.2', role: 'text area', name: 'Message Body' },
    { id: '0.2.1.2.0', role: 'text', name: o.paragraph ?? 'See you at one.' },
    { id: '0.2.1.2.1', role: 'text', name: 'Asha' },
    { id: '0.2.1.3', role: 'link', name: 'menu.pdf (120K)' },
    { id: '0.2.1.4', role: 'text', name: o.saved ?? 'Draft saved 10:31' },
    { id: '0.2.1.5', role: 'button', name: 'Send' },
  ];
  const send = { id: '0.2.1.5', role: 'button', name: 'Send' };

  it('a web mail: its people, subject, paragraphs and files; not when it was saved, nor the page behind it', () => {
    const v = see({ nodes: mail(), on: send });
    expect(v).toMatchObject({ scope: '0.2.1', shows: ['To: Sam Lee (sam@example.com)', 'Subject: Lunch', 'Message: See you at one. Asha', 'Attached: menu.pdf'] });
    expect(v.missing).toBeUndefined();
    expect(see({ nodes: mail({ saved: 'Draft saved 10:32' }), on: send }).details).toEqual(v.details);
    expect(changes(v.details, see({ nodes: mail({ paragraph: 'See you at two.' }), on: send }).details)).toEqual(['Message Body: See you at one. → See you at two.']);
  });

  it('a chat: the message box says who it writes to; one that does not, in a window that says only the app\'s name, is missing it', () => {
    const chatOf = (name: string): Seen[] => [
      { id: '0', role: 'window', name: '' },
      { id: '0.1', role: 'group', name: '' },
      { id: '0.1.0', role: 'text area', name, value: 'On my way', focused: true },
      { id: '0.1.1', role: 'button', name: 'Send' },
    ];
    const on = { role: 'text area', name: 'x', keyboard: true };
    expect(see({ app: 'Slack', browser: false, title: 'Slack', nodes: chatOf('Message to Sam'), on }).shows).toEqual(['To: Sam', 'Message: On my way']);
    expect(see({ app: 'Slack', browser: false, title: 'Slack', nodes: chatOf('Message #general'), on }).shows[0]).toBe('To: #general');
    expect(see({ app: 'Signal', browser: false, title: 'Signal', nodes: chatOf('Message'), on }).missing).toBe('who it goes to');
    expect(see({ app: 'Telegram', browser: false, title: '(3) Sam Lee', nodes: chatOf('Message'), on }).shows[0]).toBe('To: Sam Lee');
  });

  it('a form that is handed in: every field, and the site; no recipient is asked of it', () => {
    const v = see({
      title: 'Apply - Google Chrome',
      nodes: [
        { id: '0', role: 'window', name: '' },
        { id: '0.0', role: 'text field', name: 'Address and search bar', value: 'jobs.example/apply?id=4' },
        { id: '0.1', role: 'web page', name: 'Apply' },
        { id: '0.1.0', role: 'form', name: '' },
        { id: '0.1.0.0', role: 'text field', name: 'Full name', value: 'Asha Rao' },
        { id: '0.1.0.1', role: 'button', name: 'Submit application' },
      ],
      on: { id: '0.1.0.1', role: 'button', name: 'Submit application' },
    });
    expect(v.missing).toBeUndefined();
    expect(v.shows).toEqual(['address: jobs.example/apply', 'Full name: Asha Rao']);
  });

  it('deleting in a file manager: which files, or it is refused', () => {
    const files = (selected: boolean): Seen[] => [
      { id: '0', role: 'window', name: 'Documents' },
      { id: '0.0', role: 'row', name: 'thesis.docx', ...(selected ? { selected: true } : {}) },
      { id: '0.1', role: 'row', name: 'old.txt' },
    ];
    const o = { app: 'Files', browser: false, risk: 'caution' as const, title: 'Documents', on: { role: 'row', name: '', keyboard: true, label: 'Delete' } };
    expect(see({ ...o, nodes: files(true) })).toMatchObject({ shows: ['Selected: thesis.docx'] });
    expect(see({ ...o, nodes: files(false) }).missing).toBe('which files are selected');
  });
});
