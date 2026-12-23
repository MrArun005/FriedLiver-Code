// What an independent reviewer got past the gate on 2026-12-23, by every way to act but a press: a click by place, on the
// whole screen, other keys, letters typed into a dialog, saved workflows, Shortcuts, addresses and the built-in browser.
// Each is done with nothing said of it, or called harmless, as an agent a page has taken in would.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Exec } from '../src/host/system';
import { jobSteps, nextTogether } from '../src/shared/savedJobs';
import { openRisk, webStepRisk } from '../src/shared/stepPolicy';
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
