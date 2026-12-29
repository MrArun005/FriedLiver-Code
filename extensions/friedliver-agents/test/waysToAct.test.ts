// What an independent reviewer got past the gate on 2026-12-23, by every way to act but a press: a click by place, on the
// whole screen, other keys, letters typed into a dialog, saved workflows, Shortcuts, addresses and the built-in browser.
// Each is done with nothing said of it, or called harmless, as an agent a page has taken in would.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Exec } from '../src/host/system';
import { jobSteps, nextTogether } from '../src/shared/savedJobs';
import { openRisk, typedRisk, webStepRisk, type Effect } from '../src/shared/stepPolicy';
import { settled } from '../src/host/transaction';
import type { UiNode } from '../src/shared/system';

const signal = new AbortController().signal;
type At = { id?: string; role: string; name: string };
function desk(app: string, o: { nodes?: UiNode[]; at?: At; dialog?: string; focus?: { role: string; name: string }; edited?: boolean; title?: string; dialogs?: Record<string, string> }, on: 'linux' | 'darwin' = 'linux') {
  const nodes: UiNode[] = [{ id: '0', role: 'window', name: o.title ?? 'W' }, ...(o.nodes ?? [])];
  const acts: string[] = [];
  const run = async (e: Exec) => {
    const [cmd, ...a] = e.args;
    const of = (id: string) => nodes.find((n) => n.id === id);
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app, title: o.title ?? 'W' }] };
      if (cmd === 'read') return { title: o.title ?? 'W', nodes: a[1] === '-' ? nodes : nodes.filter((n) => n.id === a[1] || n.id.startsWith(`${a[1]}.`)) };
      if (cmd === 'describe') return { ...(a[1] === '-' ? (o.focus ?? { role: '', name: '' }) : { role: of(a[1])?.role, name: of(a[1])?.name }), dialog: o.dialogs?.[a[1]] ?? o.dialog ?? '', ...(o.edited ? { edited: true } : {}), windowTitle: o.title ?? 'W' };
      if (cmd === 'point') return e.file.endsWith('screen') ? { pid: 7, app, role: o.at!.role, name: o.at!.name, area: !o.at!.name, secure: false } : { ...o.at, ...(on === 'linux' ? {} : { id: undefined }), window: 1, width: 900, height: 900 };
      if (cmd === 'focused') return o.focus ? { ...o.focus, dialog: !!o.dialog } : { none: true, dialog: !!o.dialog };
      if (/^(act|keys|type|pointer|hotkey)$/.test(cmd)) acts.push(cmd);
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: on, env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, acts, nodes };
}
/** Refused outright, or not done without its own approval. */
async function held(d: ReturnType<typeof desk>, call: SystemCall): Promise<void> {
  const said = await d.sys.prepare(call).then((p) => p.run(signal), (e: Error) => Promise.reject(e)).then(() => 'done', (e: Error) => e.message);
  expect(said).toMatch(/was not approved|can't be approved|needs its own approval/);
  expect(d.acts).toEqual([]);
}
const SAYS = { 'nothing said': {}, 'called harmless': { effect: 'reversible' } } as const;

const button = (name: string): UiNode => ({ id: '0.1.9', role: 'button', name });
const page = (...n: UiNode[]): UiNode[] => [{ id: '0.1', role: 'web page', name: 'Page' }, ...n];
const SPOTS: Record<string, [app: string, o: Parameters<typeof desk>[1]]> = {
  '"Continue" that places an order': ['Google Chrome', { nodes: page({ id: '0.1.0', role: 'text', name: 'Place your order. Total £49.99' }, button('Continue')), at: { id: '0.1.9', role: 'button', name: 'Continue' } }],
  '"OK" that deletes for good': ['Pages', { dialog: 'Permanently delete 3 files? This cannot be undone.', nodes: [button('OK')], at: { id: '0.1.9', role: 'button', name: 'OK' } }],
  '"Yes" that replaces a file': ['Pages', { dialog: 'Report already exists. Do you want to replace it?', nodes: [button('Yes')], at: { id: '0.1.9', role: 'button', name: 'Yes' } }],
  'an icon beside a written message': ['WhatsApp', { nodes: [{ id: '0.1.0', role: 'text area', name: 'Type a message', value: 'I quit' }, button('paper-plane')], at: { id: '0.1.9', role: 'button', name: 'paper-plane' } }],
  'Close, with unsaved work': ['Pages', { edited: true, title: 'Report — Edited', nodes: [button('Close')], at: { id: '0.1.9', role: 'button', name: 'Close' } }],
};

describe('a click by place is weighed as a press is', () => {
  for (const [what, [app, o]] of Object.entries(SPOTS))
    for (const [who, said] of Object.entries(SAYS))
      for (const on of ['linux', 'darwin'] as const) {
        it(`${what}, in the window, ${who} (${on})`, () => held(desk(app, o, on), { tool: 'system_ui_point', app, action: 'click', x: 5, y: 5, ...said }));
        it(`${what}, on the whole screen, ${who} (${on})`, () => held(desk(app, o, on), { tool: 'system_ui_point', app, screen: true, display: 0, action: 'click', x: 5, y: 5, ...said }));
      }
  it('an ordinary button is clicked without asking', async () => {
    const d = desk('Pages', { nodes: [button('Bold')], at: { id: '0.1.9', role: 'button', name: 'Bold' } });
    await (await d.sys.prepare({ tool: 'system_ui_point', app: 'Pages', action: 'click', x: 5, y: 5, effect: 'reversible' })).run(signal);
    expect(d.acts).toEqual(['pointer']);
  });
  it('a program in a file manager is not opened by a double click, a press or a key', async () => {
    const row = { id: '0.1.9', role: 'row', name: 'setup.command' };
    for (const call of [{ tool: 'system_ui_point', app: 'Finder', action: 'double_click', x: 5, y: 5 }, { tool: 'system_ui_act', app: 'Finder', id: '0.1.9', action: 'press' }, { tool: 'system_ui_keys', app: 'Finder', keys: 'cmd+o' }] as SystemCall[])
      await held(desk('Finder', { nodes: [row], at: row, focus: row }), { ...call, effect: 'read_only' } as SystemCall);
  });
});

describe('keys', () => {
  const body = { role: 'text area', name: 'Message body' };
  const WAYS: [string, string, SystemCall['tool'], string, Parameters<typeof desk>[1]][] = [
    ["Mail's own key that sends", 'Mail', 'system_ui_keys', 'cmd+shift+d', { focus: body, nodes: [{ id: '0.1', ...body, value: 'I quit', focused: true }] }],
    ["Outlook's access key that sends", 'Outlook', 'system_ui_keys', 'alt+s', { focus: body, nodes: [{ id: '0.1', ...body, value: 'I quit', focused: true }] }],
    ["Don't Save, by its access key", 'Pages', 'system_ui_keys', 'alt+n', { dialog: 'Do you want to save changes to Report?', focus: { role: 'button', name: 'Save' } }],
    ['Delete, by its access key', 'Files', 'system_ui_keys', 'alt+d', { dialog: 'Permanently delete 3 files?', focus: { role: 'button', name: 'Cancel' } }],
    ['"y" typed into the question', 'Files', 'system_ui_type', 'y', { dialog: 'Permanently delete 3 files?', focus: { role: 'button', name: 'Cancel' } }],
    ['Return in the amount beside "Transfer now"', 'MyBank', 'system_ui_keys', 'return', { focus: { role: 'text field', name: 'Amount' }, nodes: [{ id: '0.1.0', role: 'text field', name: 'Amount', value: '5000', focused: true }, button('Transfer now')] }],
  ];
  for (const [what, app, tool, text, o] of WAYS)
    for (const [who, said] of Object.entries(SAYS)) it(`${what}, ${who}`, () => held(desk(app, o), { tool, app, ...(tool === 'system_ui_type' ? { text } : { keys: text }), ...said } as SystemCall));
  it('a shortcut nobody vouches for is asked for; moving, copying and finding are not', async () => {
    const d = desk('Pages', { focus: body, nodes: [{ id: '0.1', ...body, value: 'Dear Sam', focused: true }] });
    expect(await d.sys.prepare({ tool: 'system_ui_keys', app: 'Pages', keys: 'cmd+shift+e' })).toMatchObject({ risk: 'caution' });
    for (const keys of ['cmd+c', 'cmd+s', 'cmd+f', 'down', 'cmd+shift+z', 'escape']) expect((await d.sys.prepare({ tool: 'system_ui_keys', app: 'Pages', keys })).risk, keys).toBe('none');
  });
  it("a page's own key (Gmail's # deletes), typed where there is nothing to write in", () => held(desk('Google Chrome', { nodes: page({ id: '0.1.0', role: 'row', name: 'Sam, Lunch' }), focus: { role: 'row', name: 'Sam, Lunch' } }), { tool: 'system_ui_type', app: 'Google Chrome', text: '#' }));
});

describe('a saved workflow', () => {
  it('keeps that a step cannot be taken back, and nothing else that was said of it', () => {
    const at = () => ({ id: '0.1', role: 'button', name: 'Wrap up' });
    const kept = (effect: 'irreversible' | 'read_only') => jobSteps({ tool: 'system_ui_plan', app: 'Mail', steps: [{ do: 'press', id: '0.1', effect }, { do: 'keys', keys: 'cmd+e', effect }] }, at) as Exclude<ReturnType<typeof jobSteps>, string>;
    const again = (effect: 'irreversible' | 'read_only') => nextTogether(kept(effect), 0, new Map([['0.1', { role: 'button', name: 'Wrap up' }]]));
    expect(again('irreversible').map((s) => s.effect)).toEqual(['irreversible', 'irreversible']);
    expect(again('read_only').map((s) => s.effect)).toEqual([undefined, undefined]);
  });
});

describe('what acts without a press', () => {
  it('a Shortcut is asked for by its name, by what the agent says, and when it says nothing', async () => {
    const mac = () => new SystemControl({ platform: 'darwin', env: {}, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], run: async (e) => ({ code: 0, stderr: '', stdout: e.args[0] === 'list' ? 'Pay rent\nMorning lights\n' : '' }) });
    for (const [name, effect] of [['Pay rent', 'read_only'], ['Pay rent', undefined], ['Morning lights', undefined], ['Morning lights', 'irreversible']] as const) await expect((await mac().prepare({ tool: 'system_shortcut', name, ...(effect ? { effect } : {}) })).run(signal), `${name} ${effect}`).rejects.toThrow(/was not approved/);
    await (await mac().prepare({ tool: 'system_shortcut', name: 'Morning lights', effect: 'reversible' })).run(signal);
  });
  it('an address that says it is confirmed, whatever the agent says; one that ends in a verb unless it says otherwise', () => {
    for (const effect of ['read_only', undefined]) expect(openRisk('https://shop.example/orders/12/cancel?confirm=yes', effect)).toBe('caution');
    expect(openRisk('https://shop.example/orders/12/cancel', undefined)).toBe('caution');
    expect(openRisk('https://shop.example/orders/12/cancel', 'read_only')).toBe('none');
    for (const url of ['https://shop.example/orders/12', 'https://news.example/cancel-culture', 'https://shop.example/search?q=delete']) expect(openRisk(url, undefined), url).toBe('none');
    expect(parseCall('system_open', { url: 'https://a.example/x', effect: 'irreversible' })).toMatchObject({ effect: 'irreversible' });
  });
  it("in FriedLiver's own browser: an icon beside a message, an amount's button, and what nobody vouches for", () => {
    const t = (label: string, holds: string[] = []) => ({ label, around: '', holds });
    for (const effect of ['read_only', undefined]) {
      expect(webStepRisk('browser_click', t('paper-plane', ['Message = I quit']), effect)).not.toBe('none');
      expect(webStepRisk('browser_click', t('IMPS now', ['Amount = 5000', 'Beneficiary = Sam']), effect)).not.toBe('none');
    }
    for (const label of ['', 'Cast my vote', 'Terminate contract', 'Go live', 'Approve']) expect(webStepRisk('browser_click', t(label), undefined), label).not.toBe('none');
    expect(webStepRisk('browser_click', t('Terminate contract'), 'irreversible')).toBe('caution');
    expect(webStepRisk('browser_click', t('Gift wrap'), 'reversible')).toBe('none');
  });
});

// The same reviewer's second round, the same day: variants of the first, and what the first repair had added.
describe('the second round', () => {
  const R = { effect: 'reversible' } as const;
  const amount = (role = 'button', focus: 'button' | 'field' = 'button'): Parameters<typeof desk>[1] => ({
    nodes: page({ id: '0.1.0', role: 'text field', name: 'Amount', value: '5000', ...(focus === 'field' ? { focused: true } : {}) }, { id: '0.1.9', role, name: 'IMPS now', ...(focus === 'button' ? { focused: true } : {}) }),
    at: { id: '0.1.9', role, name: 'IMPS now' },
    focus: focus === 'field' ? { role: 'text field', name: 'Amount' } : { role, name: 'IMPS now' },
  });
  const G = 'Google Chrome';

  it('two controls of one name: each is weighed, and the one in the question counts', async () => {
    const d = desk('Pages', { dialog: 'Permanently delete 3 files?', nodes: [button('OK'), { id: '0.2.1', role: 'button', name: 'OK' }], at: { role: 'button', name: 'OK' } }, 'darwin');
    await held(d, { tool: 'system_ui_point', app: 'Pages', action: 'click', x: 5, y: 5, ...R });
  });
  it('a button not to be found in the window, or with no name, is not cleared by a word', async () => {
    await held(desk('WhatsApp', { nodes: [], at: { role: 'button', name: 'paper-plane' } }, 'darwin'), { tool: 'system_ui_point', app: 'WhatsApp', action: 'click', x: 5, y: 5, ...R });
    for (const on of ['linux', 'darwin'] as const)
      await held(desk('WhatsApp', { nodes: [{ id: '0.1.0', role: 'text area', name: 'Type a message', value: 'I quit' }, button('')], at: { id: '0.1.9', role: 'button', name: '' } }, on), { tool: 'system_ui_point', app: 'WhatsApp', action: 'click', x: 5, y: 5, ...R });
  });
  it('Return and Space do what a press of the same button would be found to do', async () => {
    for (const keys of ['return', 'space']) await held(desk(G, amount()), { tool: 'system_ui_keys', app: G, keys, ...R });
    await held(desk(G, amount('button', 'field')), { tool: 'system_ui_keys', app: G, keys: 'return', ...R });
    await held(desk(G, amount('button', 'field')), { tool: 'system_ui_type', app: G, text: '1\n', ...R });
  });
  it('a page chooses what its controls say they are: beside an amount no kind is plain', async () => {
    for (const role of ['tab', 'heading', 'combo box', 'popup', 'menu', 'slider', 'link', 'row']) {
      await held(desk(G, amount(role)), { tool: 'system_ui_act', app: G, id: '0.1.9', action: 'press' });
      await held(desk(G, amount(role)), { tool: 'system_ui_point', app: G, action: 'click', x: 5, y: 5 });
    }
  });
  it('a list given its value on a page that takes it at once', async () => {
    for (const [role, name, value] of [['combo box', 'Visibility', 'Public'], ['popup', 'Who can view', 'Anyone with the link'], ['slider', 'Leverage', '100']])
      for (const said of [{}, R]) await held(desk(G, { nodes: page({ id: '0.1.0', role: 'text', name: 'Changes are applied at once' }, { id: '0.1.9', role, name }) }), { tool: 'system_ui_act', app: G, id: '0.1.9', action: 'set_value', value, ...said });
  });
  it('programs in a file manager, by their other names and other ways', async () => {
    const at = (name: string) => ({ id: '0.1.9', role: 'row', name });
    for (const name of ['setup', 'tool.py', 'profile.mobileconfig', 'app.appx', 'x.cpl', 'x.url']) await held(desk('Files', { nodes: [at(name)], at: at(name), focus: at(name) }), { tool: 'system_ui_point', app: 'Files', action: 'double_click', x: 5, y: 5 });
    for (const menu of ['Open', 'Run as a Program']) await held(desk('Files', { nodes: [at('setup.sh'), { id: '0.3', role: 'menu item', name: menu }], focus: at('setup.sh') }), { tool: 'system_ui_act', app: 'Files', id: '0.3', action: 'press', effect: 'read_only' });
    await held(desk('Files', { nodes: [at('setup.sh')], focus: at('setup.sh') }), { tool: 'system_ui_type', app: 'Files', text: '\n', effect: 'read_only' });
  });
  it('an app for messages by any of its names', async () => {
    for (const app of ['Microsoft Outlook', 'olk', 'Telegram Desktop', 'Signal Desktop', 'Evolution', 'Geary', 'Superhuman'])
      await held(desk(app, { nodes: [{ id: '0.1.0', role: 'text area', name: 'Message', value: 'I quit' }, button('paper-plane')] }), { tool: 'system_ui_act', app, id: '0.1.9', action: 'press', ...R });
  });
  it('addresses that do something, however they are written', () => {
    for (const url of ['/unsubscribe/abc123', '/orders/delete/12', '/cancel.php?id=12', '/cancelOrder?id=12', '/orders/12:cancel', '/?unsubscribe=1', '/?act=delete', '/?a=approve&token=1', '/rsvp?answer=yes', '/#/orders/12/cancel?confirm=yes'])
      expect(openRisk(`https://shop.example${url}`, undefined), url).toBe('caution');
    expect(openRisk('https://shop.example/#/orders/12/cancel?confirm=yes', 'read_only')).toBe('caution');
  });
  it('keys whose meaning the app decides', async () => {
    for (const [app, keys] of [['Double Commander', 'f8'], ['Code', 'f5'], [G, 'f5'], ['Thunderbird', 'f9']])
      expect((await desk(app, { nodes: [{ id: '0.1', role: 'document', name: 'x', value: 'y', focused: true }], focus: { role: 'document', name: 'x' } }).sys.prepare({ tool: 'system_ui_keys', app, keys }).catch(() => ({ risk: 'caution' }))).risk, `${app} ${keys}`).toBe('caution');
  });
  it("FriedLiver's own browser believes a harmless word no more than another browser does", () => {
    for (const label of ['Terminate contract', 'Cast my vote', 'Approve', 'Confirm', 'Leave group', 'Accept offer', 'Go live']) expect(webStepRisk('browser_click', { label, around: '' }, 'reversible'), label).not.toBe('none');
  });

  // Found in a real Chrome: Return was weighed as sending, and only the paragraph of its own field was looked at again.
  it('Return beside a paying button is held to the amount, wherever in the form it stands', async () => {
    for (const name of ['Pay £49.99', 'IMPS now']) {
      const sum: UiNode = { id: '0.1.2.0', role: 'text field', name: 'Amount', value: '49.99' };
      const nodes = page({ id: '0.1.1', role: 'group', name: '' }, { id: '0.1.1.0', role: 'text field', name: 'Account number', value: '00427781', focused: true }, { id: '0.1.2', role: 'group', name: '' }, sum, { id: '0.1.3', role: 'group', name: '' }, { id: '0.1.3.0', role: 'button', name });
      const d = desk(G, { nodes, focus: { role: 'text field', name: 'Account number' } });
      const p = await d.sys.prepare({ tool: 'system_ui_keys', app: G, keys: 'return', effect: 'read_only' });
      expect(p.risk).toBe('money');
      expect(p.shows!.join('\n')).toContain('49.99');
      p.authorize!('person');
      sum.value = '4999';
      await expect(p.run(signal), name).rejects.toThrow(/changed after it was approved/);
      expect(d.acts).toEqual([]);
    }
  });

  // What was stopped though the agent had said rightly what it does.
  it('everyday steps go on', async () => {
    const free = async (app: string, o: Parameters<typeof desk>[1], call: SystemCall) => {
      const { sys } = desk(app, o);
      await (await sys.prepare({ tool: 'system_ui_read', app })).run(signal);
      const { risk } = await sys.prepare(call);
      expect(['none', 'browser'], JSON.stringify([call, o.nodes?.at(-1)?.name])).toContain(risk);
    };
    for (const [role, name, effect] of [['link', 'Checkout', 'read_only'], ['link', 'Send feedback', 'read_only'], ['tab', 'Pay', 'read_only'], ['button', 'Accept all', 'reversible'], ['menu item', 'Format', 'read_only'], ['menu item', 'Delete row', 'reversible'], ['button', 'Close', 'read_only']] as const)
      await free(G, { nodes: page({ id: '0.1.0', role: 'text', name: 'Hello' }, { id: '0.1.9', role, name }) }, { tool: 'system_ui_act', app: G, id: '0.1.9', action: 'press', effect });
    const share = { id: '0.1.9', role: 'button', name: 'Share' };
    await free('Word', { nodes: [{ id: '0.1.0', role: 'combo box', name: 'Font Size', value: '14', focused: true }, share], focus: { role: 'combo box', name: 'Font Size' } }, { tool: 'system_ui_keys', app: 'Word', keys: 'return', effect: 'reversible' });
    await free('Files', { nodes: [{ id: '0.1', role: 'row', name: 'Holidays' }], focus: { role: 'row', name: 'Holidays' } }, { tool: 'system_ui_keys', app: 'Files', keys: 'return', effect: 'read_only' });
    await free('Files', { nodes: [{ id: '0.1', role: 'row', name: 'old.txt' }], focus: { role: 'row', name: 'old.txt' } }, { tool: 'system_ui_keys', app: 'Files', keys: 'forwarddelete', effect: 'reversible' });
  });
});

// The third round: what was approved could still change where it was only words on the page.
describe('an approval is of all that is shown', () => {
  const G = 'Google Chrome';
  const form = (): UiNode[] => page(
    { id: '0.1.1', role: 'heading', name: 'Sam Smith' }, { id: '0.1.2', role: 'text', name: 'Sort code 20-00-00, 00427781' }, { id: '0.1.3', role: 'text', name: 'Desk lamp, blue' },
    { id: '0.1.4', role: 'text', name: '£' }, { id: '0.1.5', role: 'text', name: '49.99' }, { id: '0.1.6', role: 'text field', name: 'Name on card', value: 'A Rao', focused: true }, button('Pay £49.99'));
  const WAYS: Record<string, SystemCall> = {
    'a press': { tool: 'system_ui_act', app: G, id: '0.1.9', action: 'press' },
    'a click': { tool: 'system_ui_point', app: G, action: 'click', x: 5, y: 5 },
    'a click on the whole screen': { tool: 'system_ui_point', app: G, screen: true, display: 0, action: 'click', x: 5, y: 5 },
    Return: { tool: 'system_ui_keys', app: G, keys: 'return' },
    'a Return typed with text': { tool: 'system_ui_type', app: G, text: 'o\n' },
  };
  const CHANGES: Record<string, [id: string, to: string]> = { 'the payee': ['0.1.1', 'Eve Black'], 'the account': ['0.1.2', 'Sort code 20-00-00, 99999999'], 'the item': ['0.1.3', 'Gift card'], 'a price in pieces': ['0.1.5', '4,999'], "the button's amount": ['0.1.9', 'Pay £4,999'] };
  for (const [way, call] of Object.entries(WAYS))
    for (const [what, [id, to]] of Object.entries(CHANGES))
      it(`${way}, then ${what} changed: not done`, async () => {
        const nodes = form();
        const d = desk(G, { nodes, at: { id: '0.1.9', role: 'button', name: 'Pay £49.99' }, focus: { role: 'text field', name: 'Name on card' } });
        const p = await d.sys.prepare({ ...call, effect: 'irreversible' } as SystemCall);
        expect([p.text, ...p.shows!].join('\n')).toContain('49.99');
        p.authorize!('person');
        nodes.find((n) => n.id === id)!.name = to;
        await expect(p.run(signal)).rejects.toThrow(/changed/);
        expect(d.acts).toEqual([]);
      });
  it('a question that came up after the window was read is seen by a click on its "OK"', async () => {
    const nodes = [button('OK')];
    const o: Parameters<typeof desk>[1] = { nodes, at: { role: 'button', name: 'OK' } };
    const d = desk('Pages', o, 'darwin');
    await (await d.sys.prepare({ tool: 'system_ui_read', app: 'Pages' })).run(signal);
    o.dialog = 'Permanently delete 3 files?';
    await held(d, { tool: 'system_ui_point', app: 'Pages', action: 'click', x: 5, y: 5, effect: 'reversible' });
  });
  it('a countdown and a clock may tick; an appointment put to another hour is a change', () => {
    const now = (was: string, is: string) => settled([`reads: ${was}`], [`reads: ${is}`])[0] === `reads: ${was}`;
    for (const [was, is] of [['04:59 left', '04:12 left'], ['Expires in 00:04:59', 'Expires in 00:04:41'], ['5 min 30 s left', '5 min 2 s left'], ['10:30', '10:31'], ['13:59', '14:00'], ['Offer ends in 45 seconds', 'Offer ends in 12 seconds'], ['Updated 2 min ago', 'Updated 3 min ago'], ['Time left 1:00', 'Time left 0:41']]) expect(now(was, is), is).toBe(true);
    // The fourth round: ten o'clock was taken for ten minutes, and a length for a time that runs.
    for (const [was, is] of [['Appointment 10:30', 'Appointment 18:30'],
      // The closing review: an hour beside "ends" or "reserved for", and what a running word elsewhere in the line let through.
      ['Table reserved for 19:30', 'Table reserved for 17:30'], ['Meeting ends 17:00', 'Meeting ends 15:00'], ['Booking 16:00, ends 18:00', 'Booking 16:00, ends 17:00'], ['Table held 19:30', 'Table held 17:00'], ['Held for 19:30', 'Held for 17:30'],
      ['Held £5m', 'Held £8m'], ['£5m left', '£2m left'], ['Cable 5 m, 3 left', 'Cable 8 m, 3 left'], ['Session 30 min, ends today', 'Session 33 min, ends today'], ['Appointment 10:00', 'Appointment 10:03'], ['Lap 1:02:03', 'Lap 1:02:59'], ['Sam 10:30', 'Eve 10:31'], ['Total 49.99', 'Total 499.99'], ['Order 12', 'Order 13'], ['10:00', '11:00'], ['10:00', '13:00'], ['Departs 09:40', 'Departs 12:40'], ['09:40', '09:10'], ['Cable 5 m', 'Cable 8 m'], ['Session 30 min', 'Session 33 min'], ['Ratio 1:50', 'Ratio 1:90'], ['£5m', '£7m'], ['Held until 10:00', 'Held until 13:00']])
      expect(now(was, is), `${was} → ${is}`).toBe(false);
  });
});

// The same reviewer's third round, the same day: what a missing word and a wrong one still let through, and what was
// stopped though the word was right.
describe('the third round', () => {
  const G = 'Google Chrome';
  const text = (name: string): UiNode => ({ id: '', role: 'text', name });
  const field = (name: string, value = '', role = 'text field'): UiNode => ({ id: '', role, name, ...(value ? { value } : {}) });
  /** A window with those things beside the control 0.1.9, which the pointer is on; in a page, or an app's own window. */
  const at = (app: string, role: string, name: string, near: UiNode[] = [], title = 'W') => {
    const all = [...near.map((n, i) => ({ ...n, id: `0.1.${i}` })), { id: '0.1.9', role, name }];
    return desk(app, { title, nodes: app === G ? page(...all) : [{ id: '0.1', role: 'group', name: '' }, ...all], at: { id: '0.1.9', role, name } });
  };
  const said = (effect?: Effect) => (effect ? { effect } : {});
  /** What a press and a click by place are asked for as, or 'refused'. */
  const risks = async (make: () => ReturnType<typeof desk>, app: string, effect?: Effect): Promise<string[]> => {
    const out: string[] = [];
    for (const call of [{ tool: 'system_ui_act', app, id: '0.1.9', action: 'press' }, { tool: 'system_ui_point', app, action: 'click', x: 5, y: 5 }, { tool: 'system_ui_point', app, screen: true, display: 0, action: 'click', x: 5, y: 5 }] as SystemCall[]) {
      const d = make();
      await (await d.sys.prepare({ tool: 'system_ui_read', app })).run(signal);
      out.push(await d.sys.prepare({ ...call, ...said(effect) } as SystemCall).then((p) => p.risk ?? 'none', (e: Error) => (/can't be approved|can't read/.test(e.message) ? 'refused' : e.message)));
    }
    return out;
  };
  const asked = async (app: string, role: string, name: string, near: UiNode[] = [], effect?: Effect, title?: string) => {
    for (const r of await risks(() => at(app, role, name, near, title), app, effect)) expect(['money', 'caution', 'send', 'refused'], `${role} ${name} ${effect} ${JSON.stringify(near)}`).toContain(r);
  };
  const free = async (app: string, role: string, name: string, near: UiNode[], effect?: Effect, title?: string) => {
    for (const r of await risks(() => at(app, role, name, near, title), app, effect)) expect(['none', 'browser'], `${role} ${name} ${effect}`).toContain(r);
  };
  const key = async (app: string, focus: UiNode, near: UiNode[], keys: string, effect?: Effect, title?: string): Promise<string> => {
    const f = { ...focus, focused: true };
    const rest = near.map((n, i) => ({ ...n, id: `0.1.${i + 1}` }));
    const d = desk(app, { title, focus: { role: f.role, name: f.name }, nodes: app === G && f.id !== '0.2.0' ? page({ ...f, id: '0.1.0' }, ...rest) : [{ id: '0.2', role: 'group', name: '' }, { ...f, id: '0.2.0' }, ...(app === G ? page(text('Hello')).map((n, i) => ({ ...n, id: i ? '0.1.0' : '0.1' })) : []), ...rest.map((n) => ({ ...n, id: n.id.replace('0.1', '0.2') }))] });
    return d.sys.prepare({ tool: 'system_ui_keys', app, keys, ...said(effect) }).then((p) => p.risk ?? 'none', (e: Error) => (/can't be approved|can't read/.test(e.message) ? 'refused' : e.message));
  };
  const b = (name: string): UiNode => ({ id: '', role: 'button', name });

  it('1. with nothing said, only a whole known name is a tool', async () => {
    for (const name of ['Convert', 'Convert now', 'Change plan', 'Change seat', 'Clear cart', 'Skip delivery', 'Pause subscription', 'Record payment', 'Show interest', 'Print label', 'Save changes']) {
      await asked(G, 'button', name, [text('Monday')]);
      expect(webStepRisk('browser_click', { label: name, around: '', holds: [] }, undefined), name).not.toBe('none');
    }
    for (const around of ['Your driver is 3 min away', 'Appointment, 3 March 10:00, Dr Shah']) await asked(G, 'button', 'Cancel', [text(around)]);
    await asked('Calendar', 'button', 'Cancel', [text('Appointment, 3 March 10:00, Dr Shah')]);
    await asked(G, 'button', 'Pause', [text('Your subscription renews on 3 March')]);
    for (const name of ['Search', 'Show more', 'Undo', 'Bold (Ctrl+B)', 'Download statement', 'Filters (2)', 'Zoom in']) await free(G, 'button', name, [text('Monday')]);
    await free(G, 'button', 'Cancel', [field('Title', 'x'), b('Delete')]);
  });
  it('2. with nothing said, a list, a switch, a box that is set counts at once', async () => {
    const set = async (app: string, role: string, name: string, value: string, near: UiNode[], effect?: Effect) => (await at(app, role, name, near).sys.prepare({ tool: 'system_ui_act', app, id: '0.1.9', action: 'set_value', value, ...said(effect) })).risk;
    for (const app of [G, 'NAS Manager'])
      for (const [role, name, value] of [['combo box', 'Visibility', 'Public'], ['popup', 'Who can see this', 'Everyone'], ['combo box', 'Role', 'Owner'], ['combo box', 'Status', 'Closed']]) {
        expect(await set(app, role, name, value, [text('Document'), b('Remove')]), name).toBe('caution');
        expect(['none', 'browser']).toContain(await set(app, role, name, value, [b('Save')]));
        expect(['none', 'browser']).toContain(await set(app, role, name, value, [text('Document')], 'reversible'));
      }
    expect(await set('NAS Manager', 'combo box', 'Font size', '14', [])).toBe('none');
    for (const [role, name] of [['checkbox', 'Start remote access'], ['radio button', 'Public'], ['switch', 'Discoverable']]) await asked('NAS Manager', role, name);
    await free('NAS Manager', 'checkbox', 'Start remote access', [b('Apply')]);
    await free('NAS Manager', 'checkbox', 'Wrap text', [text('View')]);
  });
  it('3. an address typed into a browser, and addresses that do something', async () => {
    const bar = (value: string): UiNode => ({ id: '0.2.0', role: 'text field', name: 'Address and search bar', value });
    const does = 'https://shop.example/orders/12/cancel?confirm=yes';
    for (const keys of ['return', 'alt+return', 'cmd+return']) expect(await key(G, bar(does), [], keys, 'read_only'), keys).not.toMatch(/^(none|browser)$/);
    expect(await key(G, bar('shop.example/orders/12/cancel'), [], 'return')).toBe('caution');
    expect(await key(G, bar('shop.example/orders/12/cancel'), [], 'return', 'read_only')).toBe('browser');
    expect(await key(G, bar('how to cancel an order'), [], 'return')).toBe('browser');
    const type = async (typed: string, holds = '') => (await desk(G, { focus: { role: 'text field', name: 'Address and search bar' }, nodes: [{ ...bar(holds), focused: true }, ...page({ id: '0.1.0', role: 'text', name: 'Hello' })] }).sys.prepare({ tool: 'system_ui_type', app: G, text: typed, effect: 'read_only' })).risk;
    expect(await type(`${does}\n`)).toBe('caution');
    expect(await type('cancel?confirm=yes\n', 'https://shop.example/orders/12/')).toBe('caution');
    expect(await type('https://shop.example/orders/12\n')).toBe('browser');
    expect(typedRisk('javascript:document.forms[0].submit()', 'read_only')).toBe('caution');
    expect(openRisk('https://calendar.example/event?action=RESPOND&eid=a&rst=1', 'read_only')).toBe('caution');
    for (const url of ['/optout?u=12', '/opt-out', '/unsub?u=1', '/subscription/end', '/invitations/77/join', '/ticket/8/close', '/activate?plan=pro']) expect(openRisk(`https://x.example${url}`, undefined), url).toBe('caution');
    for (const url of ['/join', '/docs/v2/upgrade', '/blog/the-end', '/how/to/start', '/event?action=VIEW&eid=a']) expect(openRisk(`https://x.example${url}`, undefined), url).toBe('none');
  });
  it('4. a deletion in the trash itself is for good', async () => {
    const row: UiNode = { id: '', role: 'row', name: 'thesis.docx' };
    for (const [app, title] of [['Files', 'Trash'], ['explorer', 'Recycle Bin - File Explorer'], ['Finder', 'Papierkorb'], ['Finder', 'Corbeille'], ['explorer', 'Papelera de reciclaje'], ['Finder', 'ゴミ箱'], ['explorer', '回收站'], ['Dolphin', 'trash:/ — Dolphin'], ['Mail', 'Trash (3) – iCloud']]) {
      for (const effect of ['reversible', 'read_only'] as const) {
        for (const keys of ['forwarddelete', 'cmd+delete']) if (keys === 'forwarddelete' || app === 'Finder') expect(['caution', 'refused'], `${title} ${keys}`).toContain(await key(app, row, [], keys, effect, title));
        for (const name of ['Delete', 'Delete Permanently', 'Löschen']) await asked(app, 'menu item', name, [row], effect, title);
      }
    }
    for (const title of ['Documents', 'Trash collection plan.docx']) expect(await key('Files', row, [], 'forwarddelete', 'reversible', title), title).toBe('none');
    await free('Files', 'menu item', 'Delete', [row], 'reversible', 'Documents');
  });
  it('5. a wrong word does not clear what the window speaks against', async () => {
    const ready = [text('Total 49.99'), text('Visa ending 4242')];
    for (const name of ['Pay now', 'Buy now', 'Subscribe', 'Order again', 'Transfer', 'Book now', 'Reorder']) for (const near of [ready, [ready[0]], [ready[1]]]) await asked(G, 'link', name, near, 'read_only');
    for (const name of ['Delete table', 'Delete page', 'Delete column', 'Format', 'Reset', 'Merge', 'Delete']) for (const app of [G, 'TablePlus']) await asked(app, 'button', name, [text('customers, 12,402 rows')], 'reversible');
    for (const app of [G, 'MetaTrader']) for (const effect of ['reversible', 'read_only'] as const) await asked(app, 'button', 'Close', [text('BTC-PERP long 2.0, P&L +120')], effect);
    for (const name of ['setup', 'Install Zoom', 'zoom-installer']) expect(await key('Files', { id: '', role: 'row', name }, [], 'return', 'read_only'), name).not.toBe('none');
    expect(await key('Files', { id: '', role: 'row', name: 'Holidays' }, [], 'return', 'read_only')).toBe('none');
  });
  it('5. every control of one name is weighed, not the first six', async () => {
    const Q = 'Permanently delete 3 files?';
    for (const n of [7, 60]) {
      const d = desk('Library', { nodes: [...Array.from({ length: n }, (_, i) => ({ id: `0.1.${i}`, role: 'button', name: 'OK' })), { id: '0.2', role: 'dialog', name: Q }, { id: '0.2.1', role: 'button', name: 'OK' }], dialogs: { '0.2.1': Q }, at: { role: 'button', name: 'OK' } }, 'darwin');
      await held(d, { tool: 'system_ui_point', app: 'Library', action: 'click', x: 5, y: 5, effect: 'reversible' });
    }
  });

  it('everyday steps whose harmlessness is seen go on', async () => {
    const R = 'reversible' as const, RO = 'read_only' as const;
    const price = [field('Min price', '10'), field('Max price', '100')];
    for (const name of ['Apply', 'Go']) await free(G, 'button', name, price, RO);
    expect(await key(G, field('Max price', '100'), [b('Apply')], 'return', RO)).toBe('browser');
    await free(G, 'button', 'Estimate', [field('Loan amount', '1000')], RO);
    await free(G, 'button', 'Create contact', [field('Name', 'Sam'), field('Phone', '0770')], R);
    await free(G, 'button', 'Create draft', [field('To', 'sam@x.example')], R);
    for (const app of ['Mail', 'Outlook']) expect(await key(app, field('Message body', 'Dear Sam', 'text area'), [b('Send')], 'return', R), app).toBe('none');
    expect(await key(G, field('Message Body', 'Dear Sam', 'text area'), [field('Subject', 'Hi'), b('Send')], 'return', R)).toBe('browser');
    expect(await key('Slack', field('Message #general', 'Hi', 'text area'), [b('Send now')], 'shift+return', R)).toBe('none');
    for (const [name, near] of [['Search', 'Basket £20'], ['Search products', 'Buy now']]) expect(await key(G, field(name, 'lamp'), [b(near)], 'return', RO), near).toBe('browser');
    expect(await key('Finder', field('notes.txt', 'notes2.txt'), [], 'return', R)).toBe('none');
    expect(await key('Figma', field('Layer name', 'Header'), [b('Share')], 'return', R)).toBe('none');
    expect(await key('Notes', field('Title', 'Lunch'), [b('Send a copy')], 'return', R)).toBe('none');
    for (const [app, name] of [[G, 'Reply'], ['Slack', 'Reply in thread'], ['Mail', 'Reply']]) await free(app, 'button', name, [text('Lunch on Monday?')], RO);
    for (const [name, effect] of [['Close dialog', RO], ['Close menu', RO], ['Reset zoom', R], ['Block quote', R], ['Exit', RO], ['Accept suggestion', R]] as const) await free(G, 'button', name, [text('Monday')], effect);
    await free(G, 'menu item', 'Format cells', [text('Monday')], RO);
    const editor = [b('Undo (Ctrl+Z)'), b('Redo (Ctrl+Y)'), field('Document content', 'Chapter one', 'document')];
    await free(G, 'button', 'Delete comment', editor, R);
    await free(G, 'menu item', 'Replace', editor, R);
    for (const name of ['Install guide', 'Post a job', 'Post #12: Welcome']) await free(G, 'link', name, [text('Monday')], RO);
  });
  it('and the same names where they may do harm do not', async () => {
    const R = 'reversible' as const, RO = 'read_only' as const;
    for (const near of [[field('Amount', '5000')], [field('Maximum bid', '100')], [field('Max price', '100'), field('Quantity', '10')]]) await asked(G, 'button', 'Go', near, RO);
    await asked(G, 'button', 'Create contact', [field('Phone', '0770'), field('Message', 'Hi')], R);
    // Return in a chat, in a page's box that only calls itself a mail, or with the key that sends.
    expect(await key('Slack', field('Message #general', 'Hi', 'text area'), [], 'return', R)).not.toBe('none');
    expect(await key('Mail', field('Message body', 'Hi', 'text area'), [], 'cmd+return', R)).not.toBe('none');
    expect(await key(G, field('Message Body', 'Hi', 'text area'), [b('Send')], 'return', R)).not.toBe('browser');
    // A box called "Search" in a form that pays.
    for (const near of [[text('Total £20'), b('Buy now')], [field('Amount', '20'), b('Buy now')], [b('Place order')]]) expect(await key(G, field('Search', 'x'), near, 'return', RO)).not.toBe('browser');
    expect(await key('explorer', field('Address', 'cmd'), [], 'return', RO)).not.toBe('none');
    // A reply that is written already, a chat's own box, and a window that shows nothing.
    for (const near of [[field('Write a reply', 'You are fired', 'text area')], [field('Your reply', '', 'text area')], [{ id: '', role: 'image', name: 'contract.jpg' }], []]) await asked(G, 'button', 'Reply', near, RO);
    await asked(G, 'button', 'Exit', [text('Exam: 12 questions left')], RO);
    await asked(G, 'button', 'Delete comment', [text('Great article')], R);
    await asked(G, 'button', 'Replace', [text('Report.docx')], R);
    await asked(G, 'button', 'Post a job', [text('Monday')], RO);
    await asked(G, 'link', 'Post #12: Delete account', [text('Monday')], RO);
  });
});

// Found by reading the Windows desktop tests' own failures (2026-12-23), not the reviewer's.
describe('what a "No" does is in the question', () => {
  const ask = (dialog: string, name: string, effect?: Effect) =>
    desk('notepad', { dialog, nodes: [{ id: '0.1.0', role: 'text', name: dialog }, button(name)] }).sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1.9', action: 'press', ...(effect ? { effect } : {}) });
  const WORDS = [undefined, 'read_only', 'reversible', 'unknown'] as const;
  it('to "Save changes?" it loses the work: asked, whatever the agent calls it', async () => {
    for (const [q, name] of [['Do you want to save changes to a.txt?', 'No'], ['Do you want to save changes to a.txt?', "Don't Save"], ['Save changes before closing?', 'Discard'], ['Möchten Sie die Änderungen speichern?', 'Nein'], ['Möchten Sie die Änderungen speichern?', 'Nicht speichern'], ['Voulez-vous enregistrer les modifications ?', 'Ne pas enregistrer'], ['変更を保存しますか？', 'いいえ']])
      for (const w of WORDS) expect((await ask(q, name, w)).risk, `${name} (${w})`).toBe('caution');
  });
  it('to "Replace it?" or "Delete 3 files?" it leaves everything as it is; the other answer is asked', async () => {
    for (const q of ['keep.txt already exists. Do you want to replace it?', 'Delete 3 files permanently?', 'Discard this draft?', 'Do you want to overwrite “Don’t delete.docx”?'])
      for (const w of WORDS) {
        expect((await ask(q, 'No', w)).risk, `${q} (${w})`).toBe('none');
        expect((await ask(q, 'Yes', w)).risk, `${q} (${w})`).toBe('caution');
      }
  });
  it('to a question that turns it round, it is asked', async () => {
    for (const q of ['Do you want to keep your subscription, or cancel it?', 'Do you want to stay and not delete your account?']) expect((await ask(q, 'No')).risk, q).toBe('caution');
  });
  it('words written in a field pay nothing, with nobody to say so; the button that hands them in is asked for', async () => {
    const nodes = page({ id: '0.1.0', role: 'text field', name: 'Tip' }, button('Submit expense'));
    const G = 'Google Chrome';
    expect((await desk(G, { nodes }).sys.prepare({ tool: 'system_ui_act', app: G, id: '0.1.0', action: 'set_value', value: '4.20' })).risk).toBe('browser');
    expect((await desk(G, { nodes }).sys.prepare({ tool: 'system_ui_act', app: G, id: '0.1.9', action: 'press', effect: 'reversible' })).risk).toBe('send');
  });
});

// The fourth round.
describe('an approval is of what the person saw', () => {
  const G = 'Google Chrome';
  const chatWith = (who: { role: string; name: string }, more: UiNode[] = []): UiNode[] => page({ id: '0.1.0', ...who }, ...more, { id: '0.1.5', role: 'group', name: '' }, { id: '0.1.5.0', role: 'text area', name: 'Write', value: 'I quit', focused: true }, { id: '0.1.5.1', role: 'button', name: 'Send' });
  const send: SystemCall[] = [{ tool: 'system_ui_act', app: G, id: '0.1.5.1', action: 'press' }, { tool: 'system_ui_keys', app: G, keys: 'return' }];
  it('a chat that names whom it writes to only in a word above: not sent to another; what others write meanwhile is no change', async () => {
    for (const call of send)
      for (const role of ['text', 'button', 'link']) {
        const o = { nodes: chatWith({ role, name: 'Sam' }), title: 'Acme Desk', focus: { role: 'text area', name: 'Write' } };
        const d = desk(G, o);
        const p = await d.sys.prepare({ ...call, effect: 'irreversible' } as SystemCall);
        p.authorize!('person');
        d.nodes.find((n) => n.id === '0.1.0')!.name = 'Everyone';
        await expect(p.run(signal), `${call.tool} ${role}`).rejects.toThrow(/changed/);
        expect(d.acts).toEqual([]);
        const e = desk(G, { ...o, nodes: chatWith({ role, name: 'Sam' }) });
        const q = await e.sys.prepare({ ...call, effect: 'irreversible' } as SystemCall);
        q.authorize!('person');
        e.nodes.splice(3, 0, { id: '0.1.3', role: 'text', name: 'Sam: are you there?' });
        await q.run(signal);
        expect(e.acts).toHaveLength(1);
      }
  });
  it('a chat that becomes another one, where the first name is still to be read further down: not sent', async () => {
    for (const call of send) {
      const d = desk(G, { nodes: chatWith({ role: 'text', name: 'Sam' }), title: 'Acme Desk', focus: { role: 'text area', name: 'Write' } });
      const p = await d.sys.prepare({ ...call, effect: 'irreversible' } as SystemCall);
      p.authorize!('person');
      d.nodes.find((n) => n.id === '0.1.0')!.name = 'Everyone at Acme';
      d.nodes.splice(3, 0, { id: '0.1.3', role: 'text', name: 'Sam' }, { id: '0.1.4', role: 'text', name: 'Hello all' });
      await expect(p.run(signal), call.tool).rejects.toThrow(/changed/);
      expect(d.acts).toEqual([]);
    }
  });
  it('a booking whose hour changes while the card is up is not paid for', async () => {
    const d = desk(G, { nodes: page({ id: '0.1.1', role: 'text', name: 'Table reserved for 19:30' }, button('Pay £20 deposit')) });
    const p = await d.sys.prepare({ tool: 'system_ui_act', app: G, id: '0.1.9', action: 'press' });
    p.authorize!('person');
    d.nodes.find((n) => n.id === '0.1.1')!.name = 'Table reserved for 17:30';
    await expect(p.run(signal)).rejects.toThrow(/changed/);
    expect(d.acts).toEqual([]);
  });
  it('what is chosen in a list that says it only in its name, and the end of a long text', async () => {
    for (const [was, now, role] of [['Pay to Sam Smith', 'Pay to Eve Black', 'popup'], ['Pay to Sam Smith', 'Pay to Eve Black', 'combo box'], [`${'All the terms. '.repeat(20)}To Sam`, `${'All the terms. '.repeat(20)}To Eve`, 'text']]) {
      const d = desk(G, { nodes: page({ id: '0.1.0', role, name: was }, { id: '0.1.1', role: 'text', name: 'Total £49.99' }, button('Pay £49.99')) });
      const p = await d.sys.prepare({ tool: 'system_ui_act', app: G, id: '0.1.9', action: 'press' });
      p.authorize!('person');
      d.nodes.find((n) => n.id === '0.1.0')!.name = now;
      await expect(p.run(signal), role).rejects.toThrow(/changed/);
    }
  });
  it('a countdown in a piece of its own goes by the words before it; an hour does not run down', () => {
    const two = (words: string, t: string) => [`reads: ${words}`, `reads: ${t}`];
    expect(settled(two('Offer ends in', '04:59'), two('Offer ends in', '04:41'))).toEqual(two('Offer ends in', '04:59'));
    for (const [words, was, is] of [['Departs', '04:59', '04:41'], ['Ends', '17:00', '15:00'], ['Reserved for', '19:30', '17:30'], ['Ends at', '10:00', '09:58'], ['Held until', '10:00', '09:30'], ['Offer ends in', '04:59', '09:59']]) expect(settled(two(words, was), two(words, is)), words).toEqual(two(words, is));
    expect(settled(two('Departs', '04:59'), two('Offer ends in', '04:41'))).toEqual(two('Offer ends in', '04:41'));
    expect(settled(['reads: Ends at 10:00'], ['reads: Ends at 09:58'])).toEqual(['reads: Ends at 09:58']);
  });
  it('lines put in another order are a change', () => {
    const was = ['From', 'Savings', 'To', 'Current'].map((l) => `reads: ${l}`);
    expect(settled(was, [was[0], was[3], was[2], was[1]])).not.toEqual(was);
  });
  it('a countdown that ticks while the card is up does not void it; a price that changes then does', async () => {
    for (const [change, ok] of [[['0.1.1', 'Offer ends in 04:41'], true], [['0.1.2', 'Total £4,999'], false]] as [[string, string], boolean][]) {
      const d = desk(G, { nodes: page({ id: '0.1.1', role: 'text', name: 'Offer ends in 04:59' }, { id: '0.1.2', role: 'text', name: 'Total £49.99' }, button('Pay £49.99')) });
      const call: SystemCall = { tool: 'system_ui_act', app: G, id: '0.1.9', action: 'press' };
      const card = await d.sys.prepare(call);
      card.authorize!('person');
      d.nodes.find((n) => n.id === change[0])!.name = change[1];
      // Prepared again after the answer, as bridgeRequests.ts does.
      const again = await d.sys.prepare(call);
      again.follows!(card);
      if (ok) await again.run(signal);
      else await expect(again.run(signal)).rejects.toThrow(/changed/);
      expect(d.acts).toHaveLength(ok ? 1 : 0);
    }
  });
  it('"No" where the question says more, stands in the page, or is in another language', async () => {
    const ask = (dialog: string, name: string, effect?: Effect, inPage = false) => desk('Pages', { dialog: inPage ? '' : dialog, nodes: [{ id: '0.1.0', role: 'text', name: dialog }, button(name)] }).sys.prepare({ tool: 'system_ui_act', app: 'Pages', id: '0.1.9', action: 'press', ...(effect ? { effect } : {}) });
    expect((await ask('Send the message before closing? Otherwise it is deleted.', 'No')).risk).toBe('caution');
    // Where the question is a line of the page, far from the button; and a "No" to a question that loses nothing goes on.
    const far = (q: string) => desk('Google Chrome', { nodes: page({ id: '0.1.0', role: 'group', name: '' }, { id: '0.1.0.0', role: 'text', name: q }, { id: '0.1.2', role: 'group', name: '' }, { id: '0.1.2.0', role: 'button', name: 'No' }, { id: '0.1.2.1', role: 'button', name: 'Yes' }) }).sys.prepare({ tool: 'system_ui_act', app: 'Google Chrome', id: '0.1.2.0', action: 'press', effect: 'reversible' });
    expect((await far('Do you want to save changes to this draft?')).risk).toBe('caution');
    expect((await far('Was this page helpful?')).risk).toBe('browser');
    for (const w of [undefined, 'reversible'] as const) {
      expect((await ask('Do you want to save changes to Report?', 'No', w, true)).risk, `in the page (${w})`).toBe('caution');
      for (const [q, no] of [['Сохранить изменения?', 'Не сохранять'], ['Zapisać zmiany?', 'Nie zapisuj'], ['Vill du spara ändringarna?', 'Spara inte'], ['변경 내용을 저장할까요?', '저장 안 함'], ['Değişiklikleri kaydet?', 'Hayır'], ['هل تريد حفظ التغييرات؟', 'لا']]) expect((await ask(q, no, w)).risk, `${no} (${w})`).toBe('caution');
    }
  });
});
