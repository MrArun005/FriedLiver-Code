// What an independent reviewer got past the gate on 2026-12-23, by every way to act but a press: a click by place, on the
// whole screen, other keys, letters typed into a dialog, saved workflows, Shortcuts, addresses and the built-in browser.
// Each is done with nothing said of it, or called harmless, as an agent a page has taken in would.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Exec } from '../src/host/system';
import { jobSteps, nextTogether } from '../src/shared/savedJobs';
import { openRisk, webStepRisk } from '../src/shared/stepPolicy';
import { settled } from '../src/host/transaction';
import type { UiNode } from '../src/shared/system';

const signal = new AbortController().signal;
type At = { id?: string; role: string; name: string };
function desk(app: string, o: { nodes?: UiNode[]; at?: At; dialog?: string; focus?: { role: string; name: string }; edited?: boolean; title?: string }, on: 'linux' | 'darwin' = 'linux') {
  const nodes: UiNode[] = [{ id: '0', role: 'window', name: o.title ?? 'W' }, ...(o.nodes ?? [])];
  const acts: string[] = [];
  const run = async (e: Exec) => {
    const [cmd, ...a] = e.args;
    const of = (id: string) => nodes.find((n) => n.id === id);
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app, title: o.title ?? 'W' }] };
      if (cmd === 'read') return { title: o.title ?? 'W', nodes: a[1] === '-' ? nodes : nodes.filter((n) => n.id === a[1] || n.id.startsWith(`${a[1]}.`)) };
      if (cmd === 'describe') return { ...(a[1] === '-' ? (o.focus ?? { role: '', name: '' }) : { role: of(a[1])?.role, name: of(a[1])?.name }), dialog: o.dialog ?? '', ...(o.edited ? { edited: true } : {}), windowTitle: o.title ?? 'W' };
      if (cmd === 'point') return e.file.endsWith('screen') ? { pid: 7, app, role: o.at!.role, name: o.at!.name, area: !o.at!.name, secure: false } : { ...o.at, ...(on === 'linux' ? {} : { id: undefined }), window: 1, width: 900, height: 900 };
      if (cmd === 'focused') return o.focus ? { ...o.focus, dialog: !!o.dialog } : { none: true, dialog: !!o.dialog };
      if (/^(act|keys|type|pointer|hotkey)$/.test(cmd)) acts.push(cmd);
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: on, env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, acts };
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
  it('a countdown and a clock may tick; an appointment put to another hour is a change', () => {
    const now = (was: string, is: string) => settled([`reads: ${was}`], [`reads: ${is}`])[0] === `reads: ${was}`;
    for (const [was, is] of [['Held for 04:59', 'Held for 04:12'], ['04:59', '04:12'], ['10:30', '10:31'], ['Offer ends in 45 seconds', 'Offer ends in 12 seconds'], ['Updated 2 min ago', 'Updated 3 min ago']]) expect(now(was, is), is).toBe(true);
    for (const [was, is] of [['Appointment 10:30', 'Appointment 18:30'], ['Sam 10:30', 'Eve 10:31'], ['Total 49.99', 'Total 499.99'], ['Order 12', 'Order 13']]) expect(now(was, is), is).toBe(false);
  });
});
