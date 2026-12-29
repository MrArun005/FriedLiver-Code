// A plan's step on a control that an earlier step brings, named by what it is ("Save" in the dialog that opens): the only
// one that fits when the plan gets there, weighed there as if it were asked for alone (shared/namedSteps.ts, host/system.ts).
import { describe, expect, it } from 'vitest';
import { TOOLS } from '../src/bridge/mcp';
import { fits } from '../src/shared/namedSteps';
import type { PlanStep, UiNode } from '../src/shared/system';
import { appWith, type Win } from './helpers/appWindow';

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

// The review of 08ed597 (round 49).
describe('the same name twice', () => {
  const asks = (q: string) => box('', { id: '0.8', role: 'text', name: q }, button('OK'));
  const ok = { do: 'press', name: 'OK', dialog: true, effect: 'reversible' };
  const run = async (after: (s: { win: Win }) => void) => {
    const on: string[] = [];
    const a = appWith(main(), (what, s) => {
      if (what.endsWith('Options')) s.win = asks('Width');
      if (!what.endsWith('OK')) return;
      on.push(s.win.nodes.find((n) => n.id === '0.8')!.name);
      if (on.length === 1) after(s);
    });
    await a.read();
    return { said: await (await a.plan([open, ok, ok])).said(), on };
  };
  it('a dialog that is slow to close is not pressed again: the next one is', async () => {
    const r = await run((s) => setTimeout(() => (s.win = asks('Height')), 500));
    expect(r.on).toEqual(['Width', 'Height']);
    expect(r.said).toMatch(/^Done: all 3 steps/);
  });
  it('nor one that does not close', async () => {
    const r = await run(() => {});
    expect(r.on).toEqual(['Width']);
    expect(r.said).toMatch(/^Stopped at step 3 of 3.*still the one the last press was on.*not pressed again/);
  }, 15_000);
  it('nor one whose field alone changed', async () => {
    const r = await run((s) => (s.win = { ...s.win, nodes: s.win.nodes.map((n) => (n.id === '0.1' ? { ...n, focused: true } : n)) }));
    expect(r.on).toEqual(['Width']);
  }, 15_000);
});
it('the tools say to go on from an answer only where it shows the window', () => {
  for (const name of ['system_ui_act', 'system_ui_plan']) {
    const words = TOOLS.find((t) => t.name === name)!.description;
    expect(words).toMatch(/When the answer shows the window as it is afterwards, go on from that without reading it again/);
    expect(words).not.toMatch(/do not read the window again/);
  }
});
