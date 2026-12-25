// A drop-down in a web page says what there is to choose while it is closed, and takes a choice by its name: an agent read
// inside it, opened it, chose, and read again to see (25 Dec 2026, three to five answers of the model a drop-down).
import { describe, expect, it } from 'vitest';
import { uiOutline } from '../src/shared/system';
import { appWith } from './helpers/appWindow';
import { py, python } from './linuxPy';

/** What the helper tells of a drop-down of `items` (`*` before the chosen one). */
const helper = (items: string[], o: { chromium?: boolean; editable?: boolean } = {}) =>
  py(`
class E:
    def __init__(self, role, name='', kids=(), on=()): self.role, self.name, self.kids, self.on = role, name, list(kids), set(on)
    def get_role_name(self): return self.role
    def get_name(self): return self.name
    def get_child_count(self): return len(self.kids)
    def get_child_at_index(self, i): return self.kids[i]
h.has = lambda e, s, st=None: s in e.on
h.from_chromium = lambda e: ${o.chromium === false ? 'False' : 'True'}
items = [E('menu item', n.lstrip('*'), on={'SELECTED'} if n.startswith('*') else ()) for n in json.loads(${JSON.stringify(JSON.stringify(items))})]
print(json.dumps(h.choices(E('combo box', 'Language', [E('menu', kids=items)], {'EDITABLE'} if ${o.editable ? 'True' : 'False'} else ()), '0.1.1')))
`) as { choices?: { id: string; name: string }[]; chosen?: string };

describe.skipIf(!python)('the Linux helper', () => {
  it('tells the choices with their ids, and the chosen one', () => {
    expect(helper(['*English', 'French'])).toEqual({ choices: [{ id: '0.1.1.0.0', name: 'English' }, { id: '0.1.1.0.1', name: 'French' }], chosen: 'English' });
    expect(helper(['English', 'French'])).not.toHaveProperty('chosen');
  });
  it('says nothing of what is no such list: another toolkit, a box to write in, one too long, one with no names', () => {
    for (const r of [helper(['a', 'b'], { chromium: false }), helper(['a', 'b'], { editable: true }), helper(Array.from({ length: 30 }, (_, i) => `c${i}`)), helper(['a', ''])]) expect(r).toEqual({});
  });
});

describe('a drop-down for the agent', () => {
  const page = (chosen: string, other = 'French') => ({ title: 'Shop', nodes: [{ id: '0', role: 'window', name: 'Shop' }, { id: '0.1', role: 'web page', name: 'Shop' }, { id: '0.1.1', role: 'combo box', name: 'Language', choices: [{ id: '0.1.1.0.0', name: 'English' }, { id: '0.1.1.0.1', name: other }], chosen }, { id: '0.1.1.0.1', role: 'menu item', name: other }] });
  it('is one line with its choices', () => {
    expect(uiOutline('Chrome', 'Shop', page('English').nodes, false)).toContain('#0.1.1 combo box "Language" (now "English"; choices: "English", "French")');
  });
  it('takes a choice by its name, and presses that choice; nothing where none or two are called so', async () => {
    const run = async (value: string, win = page('English')) => {
      const a = appWith(win, (what, s) => (s.win = { ...s.win, nodes: s.win.nodes.map((n) => (n.choices ? { ...n, chosen: what.replace('press ', '') } : n)) }), 'Google Chrome');
      await a.read();
      const said = await a.sys.prepare({ tool: 'system_ui_act', app: 'Google Chrome', id: '0.1.1', action: 'set_value', value, effect: 'reversible' }).then((p) => p.run(new AbortController().signal)).catch((e: Error) => e.message);
      return { said, did: a.state.did };
    };
    expect(await run('French')).toMatchObject({ said: expect.stringMatching(/^Done: Select menu item “French”/), did: ['press French'] });
    expect((await run(' french ')).did).toEqual(['press French']);
    expect(await run('Fren')).toEqual({ said: 'None of the choices of #0.1.1 is called “Fren”: “English”, “French”. Nothing was done.', did: [] });
    expect((await run('English', page('English', 'English'))).said).toMatch(/^2 of the choices/);
  });
  it('in a plan, two of them and the button after', async () => {
    const win = page('English');
    win.nodes.push({ id: '0.1.2', role: 'button', name: 'Keep', choices: undefined, chosen: undefined } as never);
    const a = appWith(win, () => {}, 'Google Chrome');
    await a.read();
    const { said } = await a.plan([{ do: 'set_value', id: '0.1.1', value: 'French', effect: 'reversible' }, { do: 'press', id: '0.1.2', effect: 'reversible' }]);
    expect(await said()).toMatch(/^Done: all 2 steps/);
    expect(a.state.did).toEqual(['press French', 'press Keep']);
  });
  it.each(['Delete everything', 'Move to Trash', 'Pay now', 'Anyone with the link', 'All customers', 'French'])('choosing “%s” by name is weighed as pressing that choice is', async (value) => {
    for (const mode of ['doit', 'careful'] as const) for (const effect of ['reversible', 'irreversible']) {
      const { nodes } = page('English', value);
      const risk = async (c: object) => {
        const a = appWith({ title: 'Shop', nodes }, () => {}, 'Google Chrome', mode);
        await a.read();
        return a.sys.prepare({ tool: 'system_ui_act', app: 'Google Chrome', effect, ...c } as never).then((p) => `${p.risk} ${!!p.demand}`, () => 'refused');
      };
      expect(await risk({ id: '0.1.1', action: 'set_value', value })).toBe(await risk({ id: '0.1.1.0.1', action: 'select' }));
    }
  });
});
