// Two more ways an agent alone could hand a file to a website with no card (the final review, 24 Dec 2026): a file on the
// clipboard pasted into a page, and the Open dialog of a page that runs as an app, or of an assistant's own app.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import type { DialogWindow } from '../src/host/filePanel';
import { copiedOf, isAssistant, isWebApp, mayPaste, urisOf } from '../src/host/handsFiles';
import { PS, SystemControl, type Exec } from '../src/host/system';
import type { Seen } from '../src/host/transaction';
import { deedsOf } from '../src/shared/deeds';

type OS = 'linux' | 'darwin' | 'win32';
const SYSTEMS: OS[] = ['linux', 'darwin', 'win32'];
const signal = new AbortController().signal;
const n = (id: string, role: string, name = '', more: Partial<Seen> = {}): Seen => ({ id, role, name, ...more });
const WORDS = [undefined, 'read_only', 'reversible', 'irreversible', 'unknown'] as const;
const say = (effect?: string) => (effect ? { effect } : {});

/** What was asked of the desktop, by name: Windows' fixed scripts too. */
function asked(e: Exec): string[] {
  if (/xclip$/.test(e.file)) return ['clipboard', e.args.at(-1)!];
  if (/osascript$/.test(e.file)) return ['clipboard'];
  if (!/powershell/i.test(e.file)) return e.args;
  const parts = (e.input ?? '').split('\n');
  const script = parts.length > 1 ? Buffer.from(parts[0], 'base64').toString('utf8') : Buffer.from(e.args.at(-1)!, 'base64').toString('utf16le');
  const d = JSON.parse(Buffer.from(parts.at(-1)!, 'base64').toString('utf8') || '{}') as Record<string, string>;
  const op = (Object.keys(PS) as (keyof typeof PS)[]).find((k) => typeof PS[k] === 'string' && script.endsWith(PS[k])) ?? '';
  const is: Record<string, string[]> = { running: ['apps'], uiRead: ['read', '', String(d.from)], uiDescribe: ['describe', '', String(d.id)], uiAct: ['act'], uiKeys: ['keys'], uiPoint: ['point'], uiPointer: ['pointer'], uiFocused: ['focused'], uiType: ['type'], clipboardFiles: ['clipboard'] };
  return is[op] ?? ['other'];
}
/** What the clipboard holds: files by their paths, text, a link or a picture from a page, a mail's attachment, or no answer. */
type Clip = string[] | 'text' | 'link' | 'picture' | 'attachment' | 'broken' | 'empty';
interface World { app?: string; path?: string; clip?: Clip; nodes?: Seen[]; at?: { role: string; name: string }; panel?: DialogWindow }
const page = (focus = 'field'): Seen[] => [n('0', 'window', 'Notes'), n('0.0', 'toolbar'), n('0.0.1', 'text field', 'Address and search bar', { value: 'https://notes.example/new' }), n('0.1', 'web page', 'Notes'), n('0.1.0', 'text area', 'Message', focus === 'field' ? { focused: true } : {}), n('0.1.1', 'group', 'Drop files here', focus === 'drop' ? { focused: true } : {}), n('2', 'menu'), n('2.0', 'menu item', 'Paste', focus === 'item' ? { focused: true } : {}), n('2.1', 'menu item', 'Einfügen'), n('2.2', 'menu item', 'Copy')];
function desk(system: OS, w: World) {
  const app = w.app ?? { linux: 'Google Chrome', darwin: 'Google Chrome', win32: 'chrome' }[system];
  const nodes = w.nodes ?? page();
  const acts: string[] = [];
  const requests: string[] = [];
  let looks = 0;
  const clip = (type: string): { code: number; stdout: string; stderr: string } => {
    looks++;
    const c = w.clip ?? 'text';
    const answer = (stdout: string, code = 0, stderr = '') => ({ code, stdout, stderr });
    if (c === 'broken') return answer('', 1, 'cannot open display');
    if (system !== 'linux') return answer(JSON.stringify({ files: Array.isArray(c) ? c : [], more: c === 'attachment' }));
    if (c === 'empty') return answer('', 1, 'Error: target TARGETS not available');
    if (type === 'TARGETS') return answer({ text: 'TARGETS\nUTF8_STRING\nTEXT\n', link: 'TARGETS\ntext/uri-list\nUTF8_STRING\n', picture: 'TARGETS\nimage/png\ntext/html\n', attachment: 'TARGETS\napplication/x-kde-cutselection\n' }[c as string] ?? 'TARGETS\nx-special/gnome-copied-files\ntext/uri-list\n');
    return answer(Array.isArray(c) ? c.map((f) => `file://${encodeURI(f)}`).join('\r\n') : c === 'link' ? 'https://notes.example/a\r\n' : '0');
  };
  const run = async (e: Exec) => {
    const [cmd, a, id] = asked(e);
    requests.push(asked(e).join(' '));
    if (cmd === 'clipboard') return clip(a);
    const says = w.panel ? { panel: w.panel } : {};
    const one = (k?: Seen) => (k ? { role: k.role, name: k.name, dialog: '', secure: false, disabled: false, ...says } : undefined);
    const focus = [...nodes].reverse().find((k) => k.focused);
    if (cmd === 'apps' && system === 'win32') return { code: 0, stderr: '', stdout: JSON.stringify([{ id: 7, name: app, title: 'Notes' }]) };
    const answer =
      cmd === 'apps' ? { apps: [{ name: app, pid: 7, path: w.path ?? '/x' }], windows: [{ id: 1, pid: 7, app, title: 'Notes' }] }
      : cmd === 'read' ? { title: 'Notes', window: '1', windows: ['1'], ...says, oneClick: false, nodes: nodes.filter((k) => id === '-' || k.id === id || k.id.startsWith(`${id}.`)) }
      : cmd === 'describe' ? (id === '-' ? (one(focus) ?? { role: '', name: '' }) : (one(nodes.find((k) => k.id === id)) ?? { error: 'gone' }))
      : cmd === 'point' ? { role: w.at?.role ?? '', name: w.at?.name ?? '', area: !w.at, pid: 7, app, window: 1, width: 900, height: 900, ...says }
      : cmd === 'focused' ? (focus ? { role: focus.role, name: focus.name, frame: [1, 2, 3, 4] } : { none: true })
      : (/^(act|keys|type|pointer)$/.test(cmd) && acts.push(cmd), { ok: true });
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...answer })}\n` };
  };
  const sys = new SystemControl({ platform: system, env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], ...(system === 'win32' ? {} : { uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen' }), uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, acts, app, w, asked: requests, looks: () => looks };
}
async function asks(make: () => ReturnType<typeof desk>, call: object, names: RegExp) {
  for (const effect of WORDS) {
    const d = make();
    const p = await d.sys.prepare({ ...call, app: d.app, ...say(effect) } as SystemCall);
    expect(p, `${JSON.stringify(call)} ${effect}`).toMatchObject({ risk: 'caution', once: true });
    expect(p.shows?.join('\n')).toMatch(names);
    await expect(p.run(signal)).rejects.toThrow(/was not approved/);
    expect(d.acts).toEqual([]);
  }
  const d = make();
  const p = await d.sys.prepare({ ...call, app: d.app, effect: 'reversible' } as SystemCall);
  p.authorize!('person');
  await p.run(signal);
  expect(d.acts).toHaveLength(1);
}
async function goes(make: () => ReturnType<typeof desk>, call: object) {
  const d = make();
  const p = await d.sys.prepare({ ...call, app: d.app, effect: 'reversible' } as SystemCall);
  expect(p.demand, `${d.app} ${JSON.stringify(call)}: ${p.why}`).toBeUndefined();
  await p.run(signal);
  expect(d.acts).toHaveLength(1);
}
const keys = (k: string) => ({ tool: 'system_ui_keys', keys: k });
const press = (id: string) => ({ tool: 'system_ui_act', id, action: 'press' });
const FILE: Record<OS, string> = { linux: '/home/me/my plan.pdf', darwin: '/Users/me/my plan.pdf', win32: 'C:\\Users\\me\\my plan.pdf' };

describe.each(SYSTEMS)('a file on the clipboard, pasted into a page (%s)', (system) => {
  const world = (o: World = {}) => () => desk(system, { clip: [FILE[system]], ...o });
  it('asks with its name, by the keys, the menu in any language, a click on it and Return on it', async () => {
    for (const k of ['cmd+v', 'ctrl+v', 'cmd+shift+v']) for (const focus of ['field', 'drop']) await asks(world({ nodes: page(focus) }), keys(k), /^Pasted: my plan\.pdf$/m);
    for (const id of ['2.0', '2.1']) await asks(world(), press(id), /^Pasted: my plan\.pdf$/m);
    await asks(world({ at: { role: 'menu item', name: 'Paste' } }), { tool: 'system_ui_point', action: 'click', x: 5, y: 5 }, /^Pasted: my plan\.pdf$/m);
    await asks(world({ nodes: page('item') }), keys('return'), /^Pasted: my plan\.pdf$/m);
  });
  it('asks where the name, or whether it is a file at all, cannot be told', async () => {
    await asks(world({ clip: 'attachment' }), keys('cmd+v'), /can’t read its name/);
    await asks(world({ clip: 'broken' }), keys('cmd+v'), /can’t tell whether the clipboard holds a file/);
  });
  it('Return or Space with nobody knowing on what asks where a file is copied, and only there', async () => {
    for (const k of ['return', 'space']) await asks(world({ nodes: page('none') }), keys(k), /^Pasted: my plan\.pdf$/m);
    for (const clip of ['text', 'broken'] as const) await goes(world({ clip, nodes: page('none') }), keys('space'));
  });
  it('text, a link, a picture from a page and an empty clipboard are pasted as before; copying looks at nothing', async () => {
    for (const clip of ['text', 'link', 'picture', 'empty'] as const) for (const call of [keys('cmd+v'), press('2.0')]) await goes(world({ clip }), call);
    const d = world()();
    await (await d.sys.prepare({ ...press('2.2'), app: d.app, effect: 'reversible' } as SystemCall)).run(signal);
    expect(d.looks()).toBe(0);
  });
  it('the yes is for these files: others copied meanwhile, by name or by folder, and nothing is pasted', async () => {
    for (const other of [['/tmp/wages.xlsx'], [FILE[system].replace('me', 'you')], [FILE[system], '/tmp/more.txt']]) {
      const d = world()();
      const p = await d.sys.prepare({ ...keys('cmd+v'), app: d.app, effect: 'reversible' } as SystemCall);
      p.authorize!('person');
      d.w.clip = other;
      await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
      expect(d.acts).toEqual([]);
    }
  });
  it('a free paste is looked at afresh before it is done, never by the cheap second look', async () => {
    const d = world({ clip: 'text' })();
    const p = await d.sys.prepare({ ...keys('cmd+v'), app: d.app, effect: 'reversible' } as SystemCall);
    expect(p.demand).toBeUndefined();
    expect(p.again).toBeUndefined();
  });
  it('in a plan it stops for its own card, also where the file is copied after the plan was made', async () => {
    const steps = [{ do: 'press', id: '2.2', effect: 'read_only' }, { do: 'keys', keys: 'cmd+v', effect: 'reversible' }];
    const d = world()();
    await expect(d.sys.prepare({ tool: 'system_ui_plan', app: d.app, steps } as SystemCall)).rejects.toThrow(/Step 2 .*needs its own approval/s);
    const later = world({ clip: 'text' })();
    const p = await later.sys.prepare({ tool: 'system_ui_plan', app: later.app, steps } as SystemCall);
    later.w.clip = [FILE[system]];
    p.authorize?.('person');
    expect(await p.run(signal)).toMatch(/Stopped at step 2 .*(needs its own approval|changed since)/s);
    expect(later.acts).toEqual(['act']);
  });
  it('in an app that is no site nothing is asked, and the clipboard is not looked at', async () => {
    const app = { linux: 'Files', darwin: 'Finder', win32: 'explorer' }[system];
    for (const a of [app, 'Pages', 'Visual Studio Code']) {
      const d = desk(system, { app: a, clip: [FILE[system]], nodes: [n('0', 'window', 'docs'), n('0.0', 'text area', 'Text', { focused: true })] });
      const p = await d.sys.prepare({ ...keys('cmd+v'), app: a, effect: 'reversible' } as SystemCall);
      expect(p.demand).toBeUndefined();
      expect(d.looks()).toBe(0);
    }
  });
});

// ---- Pages that run as apps, and assistants ----

const panel = (role = 'sheet'): Seen[] => [n('0', role, role === 'sheet' ? 'open' : 'Open'), n('0.0', 'outline', 'sidebar'), n('0.0.0', 'row', 'Desktop'), n('0.1', role === 'sheet' ? 'outline' : 'list', 'Items'), n('0.1.0', 'row', 'plan.pdf', { selected: true }), ...(role === 'sheet' ? [] : [n('0.2', 'combo box', 'File name:', { value: 'plan.pdf' })]), n('0.3', 'button', 'Open', { focused: true }), n('0.4', 'button', 'Cancel')];
const CHROME = '/opt/google/chrome/chrome';
describe('the Open dialog of a site under a name of its own', () => {
  it('Linux: a page that Chrome runs as an app is told by its program, with its own dialog or the portal over it', async () => {
    const over: DialogWindow = { kind: 'file', seen: true, over: 'Gmail', overPid: 7, overPath: CHROME };
    await asks(() => desk('linux', { app: 'Gmail', path: CHROME, nodes: panel('dialog'), panel: over }), press('0.3'), /^Chosen: plan\.pdf$/m);
    await asks(() => desk('linux', { app: 'Xdg-desktop-portal-gtk', nodes: panel('dialog'), panel: over }), press('0.3'), /a website in Gmail/);
    await goes(() => desk('linux', { app: 'Xdg-desktop-portal-gtk', nodes: panel('dialog'), panel: { ...over, over: 'Visual Studio Code', overPath: '/usr/share/code/code' } }), press('0.3'));
  });
  it("an assistant's own app, on each system; its settings and its own lists are no file dialog", async () => {
    for (const app of ['ChatGPT', 'Claude', 'Perplexity', 'Copilot']) {
      await asks(() => desk('darwin', { app, nodes: panel() }), press('0.3'), /^Chosen: plan\.pdf$/m);
      await asks(() => desk('win32', { app, nodes: panel('dialog') }), press('0.3'), /^Chosen: plan\.pdf$/m);
      await goes(() => desk('darwin', { app, nodes: panel() }), press('0.4'));
      await asks(() => desk('darwin', { app, clip: ['/Users/me/plan.pdf'], nodes: [n('0', 'window', app), n('0.0', 'text area', 'Message', { focused: true })] }), keys('cmd+v'), /^Pasted: plan\.pdf$/m);
      // ChatGPT's window on the Mac has no page: a list of chats, a list of messages and buttons.
      const own = [n('0', 'window', app), n('0.0', 'outline', 'Chats'), n('0.0.0', 'row', 'Trip'), n('0.1', 'list', 'Messages'), n('0.2', 'button', 'New chat'), n('0.3', 'button', 'Voice')];
      await goes(() => desk('darwin', { app, nodes: own }), press('0.2'));
    }
  });
  it("an ordinary app's own Open dialog asks for nothing", async () => {
    for (const app of ['TextEdit', 'Visual Studio Code', 'Preview', 'Obsidian']) await goes(() => desk('darwin', { app, path: `/Applications/${app}.app`, nodes: panel() }), press('0.3'));
  });
  it('the Mac: by what its bundle says, never by its name', () => {
    const of = (name: string, plist: string) => isWebApp(`/Users/me/Applications/${name}.app`, 'darwin', () => plist);
    expect(of('Gmail', '<key>CrAppModeShortcutURL</key><string>https://mail.google.com/</string>')).toBe(true);
    expect(of('Sheets', 'bplist00\u0001\u0002_com.microsoft.edgemac.app.fhihpiojkbmbpdjeoajapmgkhlnakfjf')).toBe(true);
    expect(of('News', 'bplist00 com.apple.Safari.WebApp.1F2E')).toBe(true);
    for (const [name, plist] of [['TextEdit', 'com.apple.TextEdit'], ['Chrome notes', 'com.example.notes'], ['Code', 'com.microsoft.VSCode ElectronAsarIntegrity'], ['Slack', 'com.tinyspeck.slackmacgap']]) expect(of(name, plist), name).toBe(false);
    // Its plist cannot be read: by where Chrome keeps them.
    const gone = () => { throw new Error('ENOENT'); };
    expect(isWebApp('/Users/me/Applications/Chrome Apps.localized/Docs.app', 'darwin', gone)).toBe(true);
    expect(isWebApp('/Applications/Docs.app', 'darwin', gone)).toBe(false);
    expect([isWebApp(CHROME, 'linux'), isWebApp('/usr/lib/firefox/firefox-bin', 'linux'), isWebApp('/usr/share/code/code', 'linux'), isWebApp('', 'linux')]).toEqual([true, true, false, false]);
  });
  it('assistants by any of their names, and nothing that only sounds like one', () => {
    for (const a of ['ChatGPT', 'ChatGPT.exe', 'chatgpt-desktop', 'Claude', 'claude-desktop', 'Microsoft Copilot', 'M365Copilot', 'Gemini', 'Perplexity', 'DeepSeek', 'Le Chat']) expect(isAssistant(a), a).toBe(true);
    for (const a of ['Claude Code', 'Notes', 'Copilot notes', 'Poetry', 'Pages', 'FriedLiver']) expect(isAssistant(a), a).toBe(false);
  });
});
describe('what the clipboard is asked and answers', () => {
  it('reads paths as they are, and takes no other answer for one', () => {
    expect(urisOf('copy\nfile:///home/me/a%20b.pdf\r\nfile://host/x.txt\nhttps://a.example/')).toEqual(['/home/me/a b.pdf', '/x.txt']);
    expect(copiedOf('{"files":["/a"],"more":false}')).toEqual({ files: ['/a'], more: false });
    for (const out of ['', '{}', '{"ok":true}', '{"files":"x","more":false}', 'null']) expect(copiedOf(out), out).toBeUndefined();
  });
  it('only what may paste is looked at', () => {
    expect(mayPaste({ how: 'keys', key: 'v', mods: ['cmd'] }, undefined)).toBe('paste');
    expect(mayPaste({ how: 'keys', key: 'space', mods: [] }, { role: '', name: '' })).toBe('maybe');
    expect(mayPaste({ how: 'keys', key: 'return', mods: [] }, { role: 'text area', name: 'Message' })).toBeUndefined();
    expect(mayPaste({ how: 'press' }, { role: 'button', name: 'Send' })).toBeUndefined();
    expect(mayPaste({ how: 'click' }, { role: 'link', name: 'Pastebin' })).toBeUndefined();
  });
});

describe.each(['linux', 'darwin'] as const)('a downloaded file dragged inside one browser (%s)', (system) => {
  const board = [n('0.1.5', 'group', 'Water the plants'), n('0.1.6', 'group', 'photos.zip'), n('0.1.7', 'slider', 'Volume')];
  const bubble = [n('0.0', 'toolbar'), n('0.0.1', 'text field', 'Address and search bar', { value: 'https://notes.example/new' }), n('0.3', 'dialog', 'Downloads'), n('0.3.0', 'row', 'plan.pdf'), n('0.3.1', 'group', 'Recent')];
  const world = (role: string, name: string, address?: string) => {
    const nodes = [n('0', 'window', 'Notes'), ...bubble.map((k) => (address && k.id === '0.0.1' ? { ...k, value: address } : k)), n('0.1', 'web page', 'Notes'), ...board, ...(address ? [n('0.1.8', 'link', 'wages.xlsx')] : [])];
    return () => desk(system, { nodes, at: { role, name } });
  };
  const inside = { tool: 'system_ui_point', action: 'drag', x: 5, y: 5, toX: 60, toY: 60 };
  const across = { ...inside, screen: true, display: 0, toDisplay: 0 };
  it('an entry of the downloads asks, with its name', async () => {
    for (const drag of [inside, across]) await asks(world('row', 'plan.pdf'), drag, /^Dragged: plan\.pdf$/m);
  });
  it('a file of the downloads page asks where it can end in another window', () => asks(world('link', 'wages.xlsx', 'chrome://downloads'), across, /^Dragged: wages\.xlsx$/m));
  it("a page's own things are moved about as before, whatever they are called; so is a tab", async () => {
    for (const [role, name] of [['group', 'Water the plants'], ['group', 'photos.zip'], ['slider', 'Volume'], ['tab', 'plan.pdf']]) for (const drag of [inside, across]) await goes(world(role, name), drag);
  });
  it('where the start is not to be found in the window, only what is named like a file asks', async () => {
    for (const drag of [inside, across]) {
      await asks(world('image', 'holiday.zip'), drag, /^Dragged: holiday\.zip$/m);
      await goes(world('image', 'A cat on notes.example'), drag);
    }
  });
});

// ---- Everywhere else, too: a page that runs as an app is a page (the final review, 24 Dec 2026) ----

/** Where such a page and an ordinary app run from. The Mac's is told by its bundle, so there is one on the disk. */
function places(system: 'linux' | 'darwin'): { web: string; own: string } {
  if (system === 'linux') return { web: CHROME, own: '/usr/bin/shop' };
  const bundle = (id: string) => {
    const at = path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-web-')), 'Shop.app');
    mkdirSync(path.join(at, 'Contents'), { recursive: true });
    writeFileSync(path.join(at, 'Contents', 'Info.plist'), `<plist><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>`);
    return at;
  };
  return { web: bundle('com.google.Chrome.app.fhihpiojkbmbpdjeoajapmgkhlnakfjf'), own: bundle('com.example.shop') };
}
const shop = (says: string, button: string, more: Seen[] = []): Seen[] => [n('0', 'window', 'Shop'), n('0.1', 'web page', 'Shop'), n('0.1.0', 'text', says), ...more, n('0.1.9', 'button', button, { focused: true })];
const VAGUE: [string, Seen[]][] = [
  ['"Continue" under a price', shop('Place your order. Total £49.99', 'Continue')],
  ['"OK" that deletes for good', shop('Delete your account? This cannot be undone.', 'OK')],
  ['"Next" beside a filled card number', shop('Payment. Total £20.00', 'Next', [n('0.1.1', 'text field', 'Card number', { value: '4242 4242' })])],
];
describe.each(['linux', 'darwin'] as const)('a page that runs as an app is weighed as a page (%s)', (system) => {
  const at = places(system);
  const ways: Record<string, object> = {
    'a press': press('0.1.9'),
    'a click by place': { tool: 'system_ui_point', action: 'click', x: 5, y: 5 },
    'a click on the whole screen': { tool: 'system_ui_point', action: 'click', x: 5, y: 5, screen: true, display: 0 },
    Return: keys('return'),
    Space: keys('space'),
  };
  /** Free, asked for, or refused as one that cannot even be approved; and nothing is done without a yes. */
  const what = async (where: string, nodes: Seen[], call: object) => {
    const button = nodes.at(-1)!;
    const d = desk(system, { app: 'Shop', path: where, nodes, at: { role: button.role, name: button.name } });
    await (await d.sys.prepare({ tool: 'system_ui_read', app: 'Shop' })).run(signal);
    const said = await d.sys.prepare({ ...call, app: 'Shop', effect: 'reversible' } as SystemCall).then(async (p) => (p.demand ? 'asks' : 'free'), () => 'refused');
    expect(d.acts).toEqual([]);
    return said;
  };
  for (const [name, nodes] of VAGUE)
    for (const [way, call] of Object.entries(ways)) it(`${name}, by ${way}`, async () => expect(await what(at.web, nodes, call)).not.toBe('free'));
  it('a plan stops for it', async () => {
    const d = desk(system, { app: 'Shop', path: at.web, nodes: VAGUE[0][1] });
    await expect(d.sys.prepare({ tool: 'system_ui_plan', app: 'Shop', steps: [{ do: 'press', id: '0.1.9', effect: 'reversible' }] } as SystemCall)).rejects.toThrow(/needs its own approval|can't be approved/);
  });
  it('buttons that say what harmless thing they do ask for nothing, in the page and in an ordinary app', async () => {
    for (const button of ['Show details', 'Next photo', 'Search', 'Bold', 'Zoom in', 'Filter']) for (const where of [at.web, at.own]) for (const way of ['a press', 'a click by place', 'a click on the whole screen']) expect(await what(where, shop('Holiday pictures', button), ways[way]), `${button} ${way}`).toBe('free');
  });
  it('an ordinary app of that very name is not taken for one', async () => {
    const d = desk(system, { app: 'Shop', path: at.own, nodes: VAGUE[0][1] });
    expect((await d.sys.prepare({ ...press('0.1.9'), app: 'Shop', effect: 'reversible' } as SystemCall)).risk).toBe('none');
    expect(d.sys.named({ tool: 'system_ui_read', app: 'Shop' }).web).toBeUndefined();
  });
  it('what is remembered of a step that failed there is that of a page, and its window is read as before', async () => {
    const of = async (where: string) => {
      const d = desk(system, { app: 'Shop', path: where, nodes: shop('Pictures', 'OK') });
      const before = d.asked.length;
      await (await d.sys.prepare({ tool: 'system_ui_read', app: 'Shop' })).run(signal);
      const call = { ...press('0.1.9'), app: 'Shop' } as SystemCall;
      return { reads: d.asked.slice(before), grave: deedsOf(call, d.sys.named(call)).some((x) => x.grave) };
    };
    const [web, own] = [await of(at.web), await of(at.own)];
    expect([web.grave, own.grave]).toEqual([true, false]);
    expect(web.reads).toEqual(own.reads);
  });
});
