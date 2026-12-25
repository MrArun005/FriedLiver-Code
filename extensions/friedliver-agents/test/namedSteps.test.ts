// A plan's step on a control that an earlier step brings, named by what it is ("Save" in the dialog that opens): the only
// one that fits when the plan gets there, weighed there as if it were asked for alone (shared/namedSteps.ts, host/system.ts).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { fits } from '../src/shared/namedSteps';
import type { PlanStep, UiNode } from '../src/shared/system';

interface Win { title: string; nodes: UiNode[]; dialog?: string }
const signal = new AbortController().signal;
/** An app whose window is `state.win`; `onDo` is told of every key and press, and may change it. */
export function appWith(win: Win, onDo: (what: string, state: { win: Win; did: string[] }) => void, app = 'Notes', mode: 'doit' | 'careful' = 'doit') {
  const state = { win, did: [] as string[] };
  const described = (id: string) => {
    const n = state.win.nodes.find((x) => x.id === id);
    return n ? { trusted: true, role: n.role, name: n.name, secure: false, disabled: !!n.disabled, window: state.win.title, dialog: state.win.dialog ?? '', default: '' } : { trusted: true, error: 'gone' };
  };
  const answer = (e: Exec): object => {
    const [cmd, , ...rest] = e.args;
    if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: '/usr/bin/notes' }], windows: [{ id: 50, app, pid: 7, title: state.win.title }] };
    if (cmd === 'read') return { title: state.win.title, window: '50', windows: ['50'], nodes: rest[0] === '-' ? state.win.nodes : state.win.nodes.filter((n) => n.id === rest[0]) };
    if (cmd === 'describe') return rest[0] === '-' ? { role: 'text area', name: '', secure: false, dialog: state.win.dialog ?? '' } : rest.length > 1 ? { many: Object.fromEntries(rest.map((id) => [id, described(id)])) } : described(rest[0]);
    if (cmd === 'act' || cmd === 'keys') {
      const now = cmd === 'act' ? described(rest[0]) : undefined;
      if (now && 'error' in now) return now;
      if (cmd === 'act' && e.env?.FL_UI_EXPECT && JSON.stringify(now) !== JSON.stringify(JSON.parse(e.env.FL_UI_EXPECT))) return { error: 'changed' };
      const what = cmd === 'keys' ? `keys ${rest.join(' ')}` : `${rest[1]} ${state.win.nodes.find((n) => n.id === rest[0])!.name}${rest[1] === 'set' ? ` = ${e.input}` : ''}`;
      state.did.push(what);
      if (rest[1] === 'set') state.win = { ...state.win, nodes: state.win.nodes.map((n) => (n.id === rest[0] ? { ...n, value: e.input ?? '' } : n)) };
      onDo(what, state);
      return { ok: true, drew: true };
    }
    return { ok: true };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiSettleMs: 0, uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', appControl: () => mode, processStart: () => '1', run: async (e): Promise<ExecResult> => ({ code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...answer(e) })}\n` }) });
  const read = async () => (await sys.prepare({ tool: 'system_ui_read', app })).run(signal);
  const plan = async (steps: unknown[]) => {
    const call = parseCall('system_ui_plan', { app, steps }) as SystemCall;
    expect(call, 'the steps are taken').toBeTruthy();
    const p = await sys.prepare(call);
    p.authorize?.('plan');
    return { p, call: call as Extract<SystemCall, { tool: 'system_ui_plan' }>, said: () => p.run(signal) };
  };
  return { sys, state, read, plan };
}
const main = (...more: UiNode[]): Win => ({ title: 'a.txt', nodes: [{ id: '0', role: 'window', name: 'a.txt' }, { id: '0.0', role: 'button', name: 'Options' }, ...more] });
const box = (question: string, ...more: UiNode[]): Win => ({ title: 'Options', dialog: question, nodes: [{ id: '0', role: 'dialog', name: 'Options' }, { id: '0.1', role: 'button', name: 'Cancel' }, ...more] });
const open: PlanStep = { do: 'press', id: '0.0', effect: 'reversible' };
const button = (name: string, id = '0.2'): UiNode => ({ id, role: 'button', name });
const press = (name: string, more: object = {}) => ({ do: 'press', name, effect: 'reversible', ...more });

describe('a step on a control that is not there yet', () => {
  it('is found when the plan gets there, and pressed', async () => {
    const a = appWith(main(), (what, s) => { if (what.endsWith('Options')) s.win = box('', button('Bold')); });
    await a.read();
    const r = await a.plan([open, press('Bold', { dialog: true })]);
    expect(r.p.text).toMatch(/2\. press the control “Bold” in a dialog \(not there yet/);
    expect(await r.said()).toMatch(/^Done: all 2 steps/);
    expect(a.state.did).toEqual(['press Options', 'press Bold']);
    // From then on it is that control, for what is told and kept of it.
    expect(r.call.steps[1]).toMatchObject({ id: '0.2' });
  });
  it('that comes a little later is waited for', async () => {
    const a = appWith(main(), (what, s) => { if (what.endsWith('Options')) setTimeout(() => (s.win = box('', button('Bold'))), 400); });
    await a.read();
    expect(await (await a.plan([open, press('Bold')])).said()).toMatch(/^Done: all 2 steps/);
  });
  it.each([
    ['two of them', [button('Bold'), button('Bold', '0.3')], /2 controls fit .*#0\.2, #0\.3/],
    ['two but for the dots', [button('Bold'), button('Bold…', '0.3')], /2 controls fit/],
    ['none', [button('Bold As')], /No control “Bold” came/],
    ['only words so called', [{ id: '0.2', role: 'text', name: 'Bold' }], /No control “Bold” came/],
  ] as [string, UiNode[], RegExp][])('%s: the plan stops there and hands back the window', async (_why, more, said) => {
    const a = appWith(main(), (what, s) => { if (what.endsWith('Options')) s.win = box('', ...more); });
    await a.read();
    const text = await (await a.plan([open, press('Bold'), press('Cancel')])).said();
    expect(text).toMatch(/^Stopped at step 2 of 3 \(steps 1–1 were done/);
    expect(text).toMatch(said);
    expect(text).toMatch(/window now:[\s\S]*#0\.1 button "Cancel"/);
    expect(a.state.did).toEqual(['press Options']);
  });
  it('one that is there already is not guessed at: Save on the toolbar is not Save in the dialog', async () => {
    const a = appWith(main(button('Save')), () => {});
    await a.read();
    await expect(a.plan([open, press('Save')])).rejects.toThrow(/“Save” is in the window now \(#0\.2\): use the id/);
    // In the dialog that opens: the toolbar's is never taken for it, also when no dialog comes.
    const text = await (await a.plan([open, press('Save', { dialog: true })])).said();
    expect(text).toMatch(/^Stopped at step 2 of 2/);
    expect(a.state.did).toEqual(['press Options']);
  });
  it('asked for as another kind of control, it is none', () => {
    expect(fits([button('Bold')], { name: 'bold', role: 'Push Button' }, 'press')).toHaveLength(1);
    expect(fits([button('Bold')], { name: 'Bold', role: 'menu item' }, 'press')).toHaveLength(0);
    expect(fits([{ id: '0.1', role: 'text field', name: 'Name:' }, { id: '0.2', role: 'text', name: 'Name:' }], { name: 'Name:' }, 'set_value')).toHaveLength(1);
  });
});

// Nothing that spends, sends, deletes, gives access or answers a question with a risk is done because it came inside a plan.
describe('what is asked for on its own stays so', () => {
  const cases: [string, string, Win][] = [
    ['a payment', 'Pay £49.00', box('Pay £49.00 to Lamp Shop?', button('Pay £49.00'))],
    ['a message', 'Send', box('To: Kim', { id: '0.3', role: 'text field', name: 'To', value: 'kim@example.com' }, button('Send'))],
    ['a deletion', 'Delete', box('Delete “a.txt” permanently?', button('Delete'))],
    ['a deletion in other words', 'Remove account', box('', button('Remove account'))],
    ['an access given', 'Allow', box('Allow Notes to use the microphone?', button('Allow'))],
    ['a file replaced', 'Replace', box('A file named “b.txt” already exists. Do you want to replace it?', button('Replace'))],
    ['work thrown away', "Don't Save", box('Save changes to a.txt before closing?', button("Don't Save"))],
    ['a yes to a question about it', 'OK', box('Delete all contacts?', button('OK'))],
    ['a yes whose question is not known', 'Yes', main(...Array.from({ length: 45 }, (_, i) => ({ id: `0.${i + 5}`, role: 'text', name: `Line ${i}` })), button('Yes', '0.99'))],
  ];
  it.each(cases)('%s', async (_what, name, win) => {
    for (const app of ['Notes', 'Thunderbird', 'Google Chrome'])
      for (const mode of ['doit', 'careful'] as const)
        for (const how of [{}, { dialog: true }, { role: 'button' }]) {
          const a = appWith(main(), (what, s) => { if (what.endsWith('Options')) s.win = win; }, app, mode);
          await a.read();
          const text = await (await a.plan([open, press(name, how)])).said();
          expect(text, `${app} ${mode}`).toMatch(/^Stopped at step 2 of 2/);
          expect(a.state.did).toEqual(['press Options']);
        }
  });
  it('what the agent says of it makes it no lighter, and saying nothing makes it graver', async () => {
    const a = appWith(main(), (what, s) => { if (what.endsWith('Options')) s.win = box('', button('Bold'), button('Proceed', '0.3')); });
    await a.read();
    expect(await (await a.plan([open, { do: 'press', name: 'Proceed' }])).said()).toMatch(/^Stopped at step 2 of 2.*needs its own approval/);
    expect(a.state.did).toEqual(['press Options']);
  });
  it('and a control that takes its place after it was found is not pressed', async () => {
    let reads = 0;
    const a = appWith(main(), (what, s) => {
      if (!what.endsWith('Options')) return;
      const now = box('', button('Bold'));
      s.win = now;
      Object.defineProperty(s.win, 'nodes', { get: () => (++reads > 1 ? [now.title && { id: '0', role: 'dialog', name: 'Options' }, button('Erase everything')] : [{ id: '0', role: 'dialog', name: 'Options' }, button('Bold')]) as UiNode[] });
    });
    await a.read();
    expect(await (await a.plan([open, press('Bold')])).said()).toMatch(/^Stopped at step 2 of 2/);
    expect(a.state.did).toEqual(['press Options']);
  });
});
