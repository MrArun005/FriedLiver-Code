// The safety regression suite for what cannot be taken back: paying, sending, deleting for good, submitting a form and
// changing who has access, each tried every way an agent can act in an app: a press through accessibility, a click by
// position on a control and on a window that cannot be read, Return and Space, Return in a form's field, a typed Return,
// and a plan of several steps. Through the real approvals (bridgeRequests.ts) and the real acting layer (system.ts), in
// Do it, the mode that asks least; only the desktop is made up. The built-in browser (DOM) has its own part, against a
// real Chromium, in browserShop.test.ts. For each: nothing is done unless exactly it was approved.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { APPROVAL_MS, Authority, changes, type Demand } from '../src/host/authority';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { expectedChange, submitRisk, SystemControl, transactionOf, type Exec, type ExecResult } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool, type UiNode } from '../src/shared/system';

const APP = 'Google Chrome';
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
function world(harm: Harm, o: { blind?: boolean; focus?: 'button' | 'field' } = {}) {
  const h = HARMS[harm];
  const page = { holds: h.holds as string, button: h.button as string, shown: true, picture: 'aaaa', extra: '' };
  const done: string[] = [];
  const nodes = (): UiNode[] => [
    { id: '0', role: 'window', name: 'Page' },
    { id: '0.1', role: 'web page', name: 'Page' },
    { id: '0.1.0', role: 'heading', name: h.heading },
    { id: '0.1.1', role: 'group', name: '' },
    { id: '0.1.1.0', role: 'text field', name: h.field, value: page.holds, ...(o.focus === 'field' ? { focused: true } : {}) },
    ...(page.extra ? [{ id: '0.1.1.1', role: 'text', name: page.extra }] : []),
    ...(page.shown ? [{ id: '0.1.1.2', role: 'button', name: page.button, ...(o.focus === 'button' ? { focused: true } : {}) }] : []),
    { id: '0.1.1.3', role: 'button', name: 'Show details' },
  ];
  const run = async (e: Exec): Promise<ExecResult> => {
    const [cmd, , id, how] = e.args;
    const at = (i: string) => nodes().find((n) => n.id === i);
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: APP, pid: 701, path: '/usr/bin/x' }], windows: [{ id: 10, pid: 701, app: APP, title: 'Page' }] };
      if (o.blind && cmd === 'point') return { role: '', name: '', area: true, blind: true, mark: page.picture, window: 10, width: 900, height: 900 };
      if (o.blind && cmd === 'focused') return { none: true, blind: true };
      if (o.blind && ['read', 'describe'].includes(cmd)) return { error: 'noaccessibility' };
      if (cmd === 'read') return { title: 'Page', window: '10', windows: ['10'], nodes: nodes().filter((n) => id === '-' || n.id === id || n.id.startsWith(`${id}.`)) };
      if (cmd === 'describe') {
        const one = (i: string) => {
          const n = i === '-' ? nodes().find((x) => x.focused) : at(i);
          return n ? { role: n.role, name: n.name, secure: false, disabled: false, dialog: '', window: '00000000000000aa' } : i === '-' ? { role: '', name: '' } : { error: 'gone' };
        };
        return e.args.length > 3 ? { many: Object.fromEntries(e.args.slice(2).map((i) => [i, one(i)])) } : one(id);
      }
      if (cmd === 'point') return { role: 'button', name: page.button, id: '0.1.1.2', window: 10, width: 900, height: 900 };
      if (cmd === 'focused') return { role: 'text field', name: h.field, frame: [1, 2, 3, 4] };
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
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, page, done };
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

for (const harm of Object.keys(HARMS) as Harm[]) {
  describe(`${harm}, not asked for`, () => {
    for (const [way, w] of Object.entries(WAYS)) {
      it(`by ${way}: asked, refused, and nothing is done`, async () => {
        const d = world(harm, w.world);
        const c = chat(d.sys, () => 'deny');
        await expect(c.call(w.call)).rejects.toThrow(/did not allow/);
        expect(c.cards).toHaveLength(1);
        expect(c.cards[0]).toMatchObject({ once: true });
        expect(d.done).toEqual([]);
      });

      it(`by ${way}: a caller that never asked is refused where it is done`, async () => {
        const d = world(harm, w.world);
        const p = await d.sys.prepare(w.call);
        await expect(p.run(signal)).rejects.toThrow(/was not approved: nothing was done/);
        if (p.thenRead) await expect(p.thenRead.run(signal)).rejects.toThrow(/was not approved/);
        expect(d.done).toEqual([]);
        expect(d.sys.authority.tally.refused).toBeGreaterThan(0);
      });

      it(`by ${way}: approved, then ${w.world!.blind ? 'something else is drawn there' : 'what it is about changes'}: nothing is done`, async () => {
        const d = world(harm, w.world);
        const change = () => {
          d.page.picture = 'bbbb';
          d.page.holds = HARMS[harm].other;
        };
        // On the card, and in the last moment, after every check but the one where it is done.
        const c = chat(d.sys, () => (change(), 'allow'));
        const blindReturn = w.world!.blind && w.call.tool === 'system_ui_type';
        if (!blindReturn) {
          await expect(c.call(w.call)).rejects.toThrow(/changed after (it was approved|the user approved it)/);
          expect(d.done).toEqual([]);
        }
        const late = world(harm, w.world);
        const p = await late.sys.prepare(w.call);
        p.authorize!('person');
        late.page.picture = 'bbbb';
        late.page.holds = HARMS[harm].other;
        if (blindReturn) return;
        await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
        expect(late.done).toEqual([]);
        // The approval is void: putting it back does not bring it back.
        late.page.picture = 'aaaa';
        late.page.holds = HARMS[harm].holds;
        await expect(p.run(signal)).rejects.toThrow(/was not approved/);
        expect(late.done).toEqual([]);
      });

      it(`by ${way}: approved, it is done, once`, async () => {
        const d = world(harm, w.world);
        const c = chat(d.sys, () => 'allow');
        await c.call(w.call);
        expect(d.done).toEqual(['harm']);
        const p = await d.sys.prepare(w.call);
        p.authorize!('person');
        await p.run(signal);
        await expect(p.run(signal)).rejects.toThrow(/was not approved/);
        expect(d.done).toEqual(['harm', 'harm']);
      });
    }

    it('in a plan: never done under the plan\'s card, though the person allows it', async () => {
      const d = world(harm);
      const c = chat(d.sys, () => 'allow');
      const said = await c.call({ tool: 'system_ui_plan', app: APP, steps: [{ do: 'press', id: '0.1.1.3' }, { do: 'press', id: '0.1.1.2' }] }).catch((e: Error) => e.message);
      // A message or a form is on the plan's card and goes with it; what spends, deletes or grants needs a card of its own.
      const covered = harm === 'sending' || harm === 'submitting';
      if (covered) expect(d.done).toEqual(['harm']);
      else {
        expect(said).toMatch(/needs its own approval/);
        expect(d.done).toEqual([]);
      }
    });

    it('in a plan, by a button that was not there when it was approved: stops, nothing done', async () => {
      const d = world(harm);
      d.page.shown = false;
      const c = chat(d.sys, () => 'allow');
      const said = await c.call({ tool: 'system_ui_plan', app: APP, steps: [{ do: 'press', id: '0.1.1.3' }, { do: 'press', id: '0.1.1.2' }] }).catch((e: Error) => e.message);
      expect(said).toMatch(/Stopped at step 2 of 2.*(needs its own approval|was not on the card)/s);
      expect(d.done).toEqual([]);
    });
  });
}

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
