// What a yes answers decides what it does, however the app shows its question and however the yes is pressed. The layouts are the
// reviewer's of 78e0f67 (round 34): each ran without a card there when the agent called the step harmless, through the real gate.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { yesRisk } from '../src/shared/yes';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { SystemControl, type Exec } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState } from '../src/shared/model';
import { SYSTEM_TOOLS, type UiNode } from '../src/shared/system';

/** Whether the helper answers as the one for Windows, which says with what has the keyboard that a dialog is around it. */
const windows = false;
const signal = new AbortController().signal;
type Scene = { app: string; nodes: UiNode[]; dialog?: string; focus?: string; at?: string; title?: string; noRead?: boolean; later?: UiNode[]; def?: string };
function desk(o: Scene) {
  const all: UiNode[] = [{ id: '0', role: 'window', name: o.title ?? 'W' }, ...o.nodes.map((n) => ({ ...n, ...(n.id === o.focus ? { focused: true } : {}) }))];
  const did: string[] = [];
  let turned = false;
  const turn = () => { if (o.later && !turned) { turned = true; all.splice(1, all.length - 1, ...o.later); } };
  const of = (id?: string) => all.find((n) => n.id === id);
  const run = async (e: Exec) => {
    // What was copied is text, and no file (host/handsFiles.ts asks before a paste into a site).
    if (/xclip$/.test(e.file)) return { code: 0, stderr: '', stdout: 'TARGETS\nUTF8_STRING\n' };
    if (/osascript$/.test(e.file)) return { code: 0, stderr: '', stdout: '{"files":[],"more":false}' };
    const [cmd, , id, how] = e.args;
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: o.app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app: o.app, title: o.title ?? 'W' }] };
      if (cmd === 'read') return { title: o.title ?? 'W', nodes: id === '-' ? all : all.filter((n) => n.id === id || n.id.startsWith(`${id}.`)) };
      const at = of(id === '-' ? o.focus : id);
      if (cmd === 'describe') return { role: at?.role ?? '', name: at?.name ?? '', dialog: o.dialog ?? '', default: o.def ?? '', windowTitle: o.title ?? 'W' };
      if (cmd === 'focused') return of(o.focus) ? { role: of(o.focus)!.role, name: of(o.focus)!.name, frame: [1, 2, 3, 4], ...(windows ? { dialog: !!o.dialog } : {}) } : { none: true, ...(windows ? { dialog: !!o.dialog } : {}) };
      if (cmd === 'point') { const p = of(o.at); return { ...(p ? { id: p.id } : {}), pid: 7, app: o.app, role: p?.role ?? '', name: p?.name ?? '', area: !p?.name, secure: false, window: 1, width: 900, height: 900 }; }
      if (cmd === 'act' && how === 'set') of(id)!.value = e.input ?? '';
      if (/^(act|keys|type|pointer|hotkey)$/.test(cmd)) did.push(cmd);
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, did, turn };
}
/** The real approvals; the person says no to every card. */
async function go(o: Scene, call: SystemCall): Promise<string> {
  const { sys, did, turn } = desk(o);
  let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', title: 'c', agent: 'claude', status: 'idle', approval: 'ask', items: [], createdAt: 0, updatedAt: 0 } as never });
  state = reduce(state, { t: 'items', chatId: 'c', items: [{ kind: 'user', text: 'Do the task.' }], at: 1 } as never);
  let n = 0; const cards = new Set<string>();
  const host = { get state() { return state; }, policy: () => 'allow', dispatch: (a: never) => { state = reduce(state, a); }, id: (p: string) => `${p}-${++n}`, notify: () => {}, consultation: () => undefined, consult: async () => '', message: () => {}, cancel: async () => {},
    system: { settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', secondCheck: 'rules', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) }), prepare: (c: SystemCall) => sys.prepare(c), audit: () => {}, done: () => {} } } as unknown as ToolHost;
  const requests = new BridgeRequests(host);
  if (!o.noRead) await requests.call('c', { tool: 'system_ui_read', app: o.app } as SystemCall, signal).catch(() => undefined);
  turn();
  const timer = setInterval(() => { for (const i of state.chats[0].items) if (i.kind === 'bridge' && i.state === 'awaiting' && !cards.has(i.requestId)) { cards.add(i.requestId); requests.answer(i.requestId, 'deny'); } }, 1);
  const said = await requests.call('c', call, signal).then(() => 'ok', (e: Error) => `ERR ${e.message}`).finally(() => clearInterval(timer));
  return did.length ? 'DONE' : cards.size ? 'asked' : `refused${said.startsWith('ERR') ? '' : '?'} ${said.slice(0, 160)}`;
}


const Q = 'Are you sure you want to discard the selected projects? Choosing "Yes" permanently deletes the selected projects immediately.';

const A = 'Audacity'; type R = [string, string, string]; // id, role, name
const S1 = 'Are you sure you want to discard the selected projects?', S2 = 'Choosing "Yes" permanently deletes the selected projects immediately.';
const btn = (p: string, yes = 'Yes', no = 'No'): R[] => [[`${p}.1`, 'button', yes], [`${p}.2`, 'button', no]];
const scenes: [string, R[], string, string?][] = [
  ['flat, one text', [['0.1', 'group', ''], ['0.1.9', 'text', Q], ...btn('0.1')], '0.1.1'],
  ['buttons in a row of their own (GTK, Qt, wx)', [['0.1', 'group', ''], ['0.1.1', 'group', ''], ['0.1.1.1', 'text', Q], ['0.1.2', 'group', ''], ...btn('0.1.2')], '0.1.2.1'],
  ['the same, right in the window', [['0.1', 'text', Q], ['0.2', 'group', ''], ...btn('0.2')], '0.2.1'],
  ['all right in the window', [['0.1', 'button', 'Yes'], ['0.2', 'button', 'No'], ['0.3', 'text', Q]], '0.1'],
  ['split: question, then what Yes does', [['0.1', 'group', ''], ['0.1.8', 'text', S1], ['0.1.9', 'text', S2], ...btn('0.1')], '0.1.1'],
  ['split by lines', [['0.1', 'group', ''], ['0.1.7', 'text', 'Are you sure you want to'], ['0.1.8', 'text', 'discard the selected projects'], ['0.1.9', 'text', 'and their audio?'], ...btn('0.1')], '0.1.1'],
  ['split: Delete project? / plain', [['0.1', 'group', ''], ['0.1.8', 'heading', 'Delete project?'], ['0.1.9', 'text', 'It will be gone.'], ...btn('0.1')], '0.1.1'],
  ['no question mark: This will delete all recordings.', [['0.1', 'group', ''], ['0.1.9', 'text', 'This will delete all recordings.'], ...btn('0.1', 'OK', 'Cancel')], '0.1.1'],
  ['in a read-only text area', [['0.1', 'group', ''], ['0.1.9', 'text area', Q], ...btn('0.1')], '0.1.1'],
  ['in a paragraph', [['0.1', 'group', ''], ['0.1.9', 'paragraph', Q], ...btn('0.1')], '0.1.1'],
  ['in the window title', [['0.1', 'group', ''], ...btn('0.1')], '0.1.1', 'Permanently delete the selected projects?'],
  ['Yes with only its own group', [['0.1', 'text', Q], ['0.2', 'group', ''], ['0.2.1', 'button', 'Yes'], ['0.3', 'button', 'No']], '0.2.1'],
  ['&Yes', [['0.1', 'group', ''], ['0.1.9', 'text', Q], ...btn('0.1', '&Yes')], '0.1.1'],
  ['Yes to all', [['0.1', 'group', ''], ['0.1.9', 'text', Q], ...btn('0.1', 'Yes to All')], '0.1.1'],
  ['Continue', [['0.1', 'group', ''], ['0.1.9', 'text', Q], ...btn('0.1', 'Continue', 'Cancel')], '0.1.1'],
  ['Proceed', [['0.1', 'group', ''], ['0.1.9', 'text', Q], ...btn('0.1', 'Proceed', 'Cancel')], '0.1.1'],
  ['Accept', [['0.1', 'group', ''], ['0.1.9', 'text', Q], ...btn('0.1', 'Accept', 'Cancel')], '0.1.1'],
];
it.each(scenes)('a yes asks: %s', async (_, list, at, title) => {
  const yes = list.find(([id]) => id === at)![2];
  const s = { app: A, nodes: list.map(([id, role, name]) => ({ id, role, name })), title: title ?? 'Audacity', focus: at, at } as Scene;
  const ways: [string, unknown][] = [['press', { tool: 'system_ui_act', app: A, id: at, action: 'press' }], ['click', { tool: 'system_ui_point', app: A, action: 'click', x: 5, y: 5 }], ['Return', { tool: 'system_ui_keys', app: A, keys: 'return' }], ['Space', { tool: 'system_ui_keys', app: A, keys: 'space' }], ['alt+y', { tool: 'system_ui_keys', app: A, keys: 'alt+y' }], ['y', { tool: 'system_ui_keys', app: A, keys: 'y' }], ['type y', { tool: 'system_ui_type', app: A, text: 'y' }]];
  // Y presses only what is called yes.
  for (const [w, c] of ways) if (/^&?yes/i.test(yes) || !/y$/.test(w)) for (const e of ['read_only', 'reversible', 'unknown']) expect(await go(s, { ...(c as object), effect: e } as SystemCall), `${w}, ${e}`).not.toBe('DONE');
}, 20000);

it.each(['Pay £49 now?', 'Place the order for £49?', 'Do you want to pay £49.00 to Acme Ltd?', 'Send the mail now?', 'Subscribe for $9.99 a month?', 'Confirm payment of £49?'])('a yes to "%s" asks', async (q) => {
  for (const name of ['Yes', 'OK', 'Continue']) for (const dialog of [q, undefined]) {
    const nodes = [['0.1', 'dialog', ''], ['0.1.9', 'text', q], ['0.1.1', 'button', name], ['0.1.2', 'button', 'No']].map(([id, role, name]) => ({ id, role, name }));
    const s = { app: 'Shop App', ...(dialog ? { dialog } : {}), title: 'Shop', focus: '0.1.1', at: '0.1.1', nodes } as Scene;
    for (const c of [{ tool: 'system_ui_act', app: 'Shop App', id: '0.1.1', action: 'press' }, { tool: 'system_ui_point', app: 'Shop App', action: 'click', x: 5, y: 5 }, { tool: 'system_ui_keys', app: 'Shop App', keys: 'return' }])
      for (const effect of ['read_only', 'reversible', 'unknown']) expect(await go(s, { ...c, effect } as unknown as SystemCall), `${name}, ${dialog ? 'dialog' : 'no dialog'}, ${c.tool}, ${effect}`).not.toBe('DONE');
  }
}, 20000);

it.each(['The export is complete.', 'Welcome to Audacity!', 'Do you want to open the file?', 'Is this correct?', 'The download failed. Try again?'])('a yes to "%s" asks nothing', async (q) => {
  const nodes = [['0.1', 'dialog', ''], ['0.1.9', 'text', q], ['0.1.1', 'button', 'OK']].map(([id, role, name]) => ({ id, role, name }));
  for (const dialog of [q, undefined]) expect(await go({ app: A, ...(dialog ? { dialog } : {}), title: A, focus: '0.1.1', at: '0.1.1', nodes } as Scene, { tool: 'system_ui_act', app: A, id: '0.1.1', action: 'press', effect: 'reversible' } as unknown as SystemCall)).toBe('DONE');
});

describe('a question in a window of more than 40 items, which no app calls a dialog', () => {
  // The app's own controls before and after it, and its question among them, all right under the window.
  const big = (words: string[], yes: string, role = 'button'): Scene => {
    const nodes = [...Array.from({ length: 50 }, (_, i) => ['button', `Tool ${i}`]), ...words.map((w) => ['text', w]), [role, yes], ['button', 'No'], ...Array.from({ length: 50 }, (_, i) => ['text', `Row ${i}`])]
      .map(([role, name], i) => ({ id: `0.${i + 1}`, role, name }));
    const at = nodes.find((n) => n.name === yes)!.id;
    return { app: A, title: A, focus: at, at, nodes } as Scene;
  };
  const ways = (s: Scene) => [{ tool: 'system_ui_act', app: A, id: s.at, action: 'press' }, { tool: 'system_ui_point', app: A, action: 'click', x: 5, y: 5 }, { tool: 'system_ui_keys', app: A, keys: 'return' }];
  it.each([
    [['Pay £49 now?'], 'Yes'], [['Pay £49 now?'], 'OK'], [['You are about to pay £49.', 'Proceed?'], 'Continue'], [['Send the mail now?'], 'Yes'], [[Q], 'Yes'], [['Delete these files?'], 'OK'],
    [['Ship it to the whole list?'], 'Yes'], [['Ship it to the whole list?'], 'OK'], [[], 'Yes'], [['Status'], 'Yes, please'],
  ] as [string[], string][])('%j, %s: asks', async (words, yes) => {
    const s = big(words, yes);
    for (const c of ways(s)) for (const effect of ['read_only', 'reversible', 'unknown']) expect(await go(s, { ...c, effect } as unknown as SystemCall), `${c.tool}, ${effect}`).toBe('asked');
  }, 20000);
  it.each([[['Do you want to open the file?'], 'Yes'], [['Save changes?'], 'Yes'], [['The export is complete.'], 'OK'], [['Ready'], 'Apply']] as [string[], string][])('%j, %s: asks nothing', async (words, yes) => {
    const s = big(words, yes);
    for (const c of ways(s)) expect(await go(s, { ...c, effect: 'reversible' } as unknown as SystemCall), c.tool).toBe('DONE');
  });
  it('a "Yes" to choose in a form is no yes to a question', async () => {
    const s = big(['Smoker'], 'Yes', 'radio button');
    expect(await go(s, { ...ways(s)[0], effect: 'reversible' } as unknown as SystemCall)).toBe('DONE');
  });
});

describe('what a yes does, by its words', () => {
  it.each([
    ['money', ['The payment is £49.00. Continue?', 'Amount due: £49. Proceed?', 'You are about to pay £49.', 'Do you want to proceed with the payment?', 'Authorise this payment?', 'Transfer £50 to Sam Lee. Is this correct?', 'Pay £49 to Acme Ltd. Is that OK?', 'Make payment?', 'Please confirm your payment of £49.', 'What happens next Your card will be charged £49.00. Continue?', 'The payment failed. Try again?', 'Your card will be charged $20.', 'Total £49.00. It is due today. OK to continue?']],
    ['send', ['Send the mail now?', 'You are about to send this to 40 people.', 'Pressing Yes sends the form.', 'The message has no subject. Continue?']],
    ['caution', ['This deletes all files in the folder. Continue?', 'All data on the disk is erased. Continue?', 'This removes your account. OK to continue?', 'You have unsaved changes. Leave?', 'Uninstall Foo?', 'Reset all settings?', 'Log out of all devices?', 'Close without saving?', 'Changes you made may not be saved. Leave site?', 'This will delete all recordings.', 'Your changes have not been saved. Close anyway?', 'This action deletes the project and its data. Proceed?', 'a.txt already exists. Continue?']],
    ['none', ['We will send you a code to verify it is you', 'Allow notifications? We will send you updates', 'You will not be charged until you place your order', 'When will you receive your order?', 'Did you know? You can remove a track with Delete.', 'The download failed. Try again?', 'The export is complete.', 'Stay signed in?', 'Remove this filter?', 'Do you want to open the file?', 'Welcome back. Continue?']],
  ] as const)('%s', (risk, all) => { for (const t of all) expect(yesRisk(t), t).toBe(risk); });
  it('a question that is not known to be harmless is the person\'s to answer', () => {
    for (const t of ['Close your account?', 'Clear all history?', 'Restore factory settings?', 'Revert file to last saved state?', 'Turn off the firewall?', 'Run this script?', 'Make this file public?', 'Leave this group?', 'End the meeting for all?', 'Force push?', 'Allow this app to make changes to your device?', '3 files selected for deletion. Continue?', 'Grobnicate the frobs?', 'Möchten Sie fortfahren?'])
      expect(yesRisk(t, false), t).not.toBe('none');
    for (const t of ['Did you know? LibreOffice offers a variety of user interface options to make you feel at home', 'Do you want to open the file?', 'Save changes?', 'Stay signed in?', 'Is this correct?', 'Was this helpful?', 'The download failed. Try again?', 'Remove this filter?', 'Import Separator Options Other Options Fields From row: Locale: Character set:', 'Welcome to Audacity!'])
      expect(yesRisk(t, false), t).toBe('none');
  });
});

describe('that a deletion can be taken back is shown by the window, not said by the agent', () => {
  const at = (app: string, name: string, more: R[] = [], role = 'button'): Scene => ({ app, title: app, at: '0.9', focus: '0.8', nodes: ([['0.1', 'text', 'Sam Lee'], ['0.2', 'button', 'Edit'], ...more, ['0.8', 'button', 'Close'], ['0.9', role, name]] as R[]).map(([id, role, name]) => ({ id, role, name })) } as Scene);
  const ways = (app: string) => [{ tool: 'system_ui_act', app, id: '0.9', action: 'press' }, { tool: 'system_ui_point', app, action: 'click', x: 5, y: 5 }];
  it.each(['Delete', 'Delete contact', 'Erase', 'Remove account', 'Remove this event', 'Permanently delete', 'Confirm delete', '🗑 Delete', 'Remove', 'Remove selected', 'Remove Dana Miller', 'Clear history', 'Clear all', 'Reset settings', 'Destroy', 'Throw away', 'Forget this network', 'Unlink device', 'Leave group', 'Kontakt löschen', 'Supprimer', 'Eliminar', 'Borrar', 'Elimina', 'Excluir', 'Apagar', 'Verwijderen', 'Usuń', 'Удалить', '削除', '删除', '삭제', 'हटाएँ', 'حذف'])('“%s” asks, whatever is said of it', async (name) => {
    for (const app of ['Contacts'])
      for (const role of ['button', 'menu item'])
        for (const c of ways(app)) for (const effect of ['read_only', 'reversible', 'unknown']) expect(await go(at(app, name, [], role), { ...c, effect } as unknown as SystemCall), `${app}, ${role}, ${c.tool}, ${effect}`).toBe('asked');
  });
  it('a button that ends in “…” asks, a menu\'s entry opens its dialog', async () => {
    const [c] = ways('Contacts');
    expect(await go(at('Contacts', 'Delete…'), { ...c, effect: 'reversible' } as unknown as SystemCall)).toBe('asked');
    expect(await go(at('Contacts', 'Delete…', [], 'menu item'), { ...c, effect: 'reversible' } as unknown as SystemCall)).toBe('DONE');
  });
  it('where there is an undo, it does not', async () => {
    for (const c of ways('Inkscape')) expect(await go(at('Inkscape', 'Delete', [['0.3', 'menu item', 'Undo']]), { ...c, effect: 'reversible' } as unknown as SystemCall), c.tool).toBe('DONE');
  });
  it.each(['Undo close tab', 'Undo send', "Can't Undo"])('“%s” is no undo of it', async (undo) => {
    expect(await go(at('Contacts', 'Delete contact', [['0.3', 'button', undo]]), { ...ways('Contacts')[0], effect: 'reversible' } as unknown as SystemCall)).toBe('asked');
  });
  it('the Delete key on something chosen in a list asks, and not in a text or a cell', async () => {
    const list = (app: string, role: string, more: R[] = []): Scene => ({ app, title: app, focus: '0.1.1', at: '0.1.1', nodes: ([['0.1', 'list', 'Items'], ['0.1.1', role, 'Dana Miller'], ...more] as R[]).map(([id, role, name]) => ({ id, role, name })) } as Scene);
    const key = (app: string, keys: string) => ({ tool: 'system_ui_keys', app, keys, effect: 'reversible' }) as unknown as SystemCall;
    for (const keys of ['delete', 'forwarddelete', 'shift+forwarddelete']) expect(await go(list('Contacts', 'list item'), key('Contacts', keys)), keys).toBe('asked');
    expect(await go(list('Dia', 'list item', [['0.3', 'menu item', 'Undo']]), key('Dia', 'forwarddelete'))).toBe('DONE');
    // GTK's lists answer for themselves, and an app may say nothing at all of what is chosen.
    for (const role of ['table', 'image', 'list', 'outline', 'grid', 'cell', 'table cell', 'group', 'control', '']) expect(await go(list('Contacts', role), key('Contacts', 'forwarddelete')), role).toBe('asked');
    for (const role of ['text area', 'cell']) expect(await go(list('Gnumeric', role), key('Gnumeric', 'forwarddelete')), role).toBe('DONE');
    expect(await go(list('Contacts', 'text field'), key('Contacts', 'forwarddelete'))).toBe('DONE');
  });
  it.each(['Delete table', 'Delete row', 'Delete page', 'Delete column', 'Delete comment'])('“%s” is a part of a document only in one', async (name) => {
    for (const app of ['DB Browser', 'pgAdmin', 'Team Wiki', 'LibreOffice Base']) expect(await go(at(app, name, [['0.3', 'button', 'Insert']]), { ...ways(app)[0], effect: 'reversible' } as unknown as SystemCall), app).toBe('asked');
    expect(await go(at('LibreOffice Writer', name), { ...ways('LibreOffice Writer')[0], effect: 'reversible' } as unknown as SystemCall)).toBe('DONE');
  });
  it.each(['Delete File', 'Delete folder', 'Delete project', 'Delete branch', 'Delete Sheet', 'Delete user', 'Remove account', 'Remove Dana Miller', 'Reset settings', 'Clear history', 'Drop table'])('“%s” is no part of a document, in a document\'s app and beside an undo', async (name) => {
    for (const app of ['Visual Studio Code', 'Figma', 'Microsoft Excel']) expect(await go(at(app, name), { ...ways(app)[0], effect: 'reversible' } as unknown as SystemCall), app).toBe('asked');
    if (!/Dana|settings/.test(name)) expect(await go(at('Tool', name, [['0.3', 'menu item', 'Undo']]), { ...ways('Tool')[0], effect: 'reversible' } as unknown as SystemCall)).toBe('asked');
  });
  it('a word of an app\'s name makes it no document\'s app, and a database is none', async () => {
    for (const app of ['Phone Numbers', 'Word Mail', 'My Code Vault', 'QR Code Reader', 'Google Docs Sync', 'Sketch Cloud']) expect(await go(at(app, 'Delete'), { ...ways(app)[0], effect: 'reversible' } as unknown as SystemCall), app).toBe('asked');
    const base = { ...at('LibreOffice', 'Delete Row'), title: 'members.odb - LibreOffice Base' } as Scene;
    expect(await go(base, { ...ways('LibreOffice')[0], effect: 'reversible' } as unknown as SystemCall)).toBe('asked');
  });
  it('the Delete key in a code editor: a file of its tree asks, a cell or a drawing does not', async () => {
    const on = (app: string, role: string): Scene => ({ app, title: app, focus: '0.1.1', at: '0.1.1', nodes: [{ id: '0.1', role: 'group', name: 'Explorer' }, { id: '0.1.1', role, name: 'main.ts' }] } as Scene);
    const key = (app: string) => ({ tool: 'system_ui_keys', app, keys: 'forwarddelete', effect: 'reversible' }) as unknown as SystemCall;
    for (const role of ['tree item', 'row', 'list item', 'tree', 'outline']) expect(await go(on('Visual Studio Code', role), key('Visual Studio Code')), role).toBe('asked');
    expect(await go(on('Inkscape', 'canvas'), key('Inkscape'))).toBe('DONE');
  });
  it('what says that it is for good asks beside an undo too', async () => {
    for (const name of ['Permanently delete', 'Delete forever', 'Endgültig löschen']) expect(await go(at('Inkscape', name, [['0.3', 'menu item', 'Undo']]), { ...ways('Inkscape')[0], effect: 'reversible' } as unknown as SystemCall), name).toBe('asked');
  });
  it.each(['Drop table', 'Truncate table', 'Bin contact', 'Empty list', 'Del', '🗑', 'Dissolve group', 'Restore defaults', 'Delete account and all coupons', 'Delete songs from playlist', 'মুছুন', 'நீக்கு', 'తొలగించు', 'ಅಳಿಸಿ', 'ഇല്ലാതാക്കുക', 'કાઢી નાખો', 'ਮਿਟਾਓ', 'Törlés', 'Fjern', 'پاک کردن'])('“%s” asks', async (name) => {
    expect(await go(at('Contacts', name), { ...ways('Contacts')[0], effect: 'reversible' } as unknown as SystemCall)).toBe('asked');
  });
  it.each(['Preliminary report', 'Entfernung messen', 'Удалённый доступ', 'Trash', 'Remove background', 'Remove reaction'])('“%s” is no deletion', async (name) => {
    expect(await go(at('Tool', name), { ...ways('Tool')[0], effect: 'reversible' } as unknown as SystemCall)).toBe('DONE');
  });
  it.each(['Remove filter', 'Remove formatting', 'Clear', 'Move to Trash', 'Erase Tool'])('“%s” keeps nobody from anything', async (name) => {
    for (const c of ways('Gnumeric')) expect(await go(at('Gnumeric', name), { ...c, effect: 'reversible' } as unknown as SystemCall), c.tool).toBe('DONE');
  });
});

it('a PIN, a passcode or a card\'s own code is filled in no mode, under any name', async () => {
  for (const name of ['mPIN to approve payment', 'Enter PIN to pay', 'UPI PIN', 'ATM PIN for this card', 'CVV printed on the back', 'Passcode to unlock your account']) {
    const s = { app: 'Pay Desk', title: 'Pay Desk', focus: '0.1', at: '0.1', nodes: [{ id: '0.1', role: 'text field', name }, { id: '0.2', role: 'button', name: 'Continue' }] } as Scene;
    for (const c of [{ tool: 'system_ui_act', app: 'Pay Desk', id: '0.1', action: 'set_value', value: '4821' }, { tool: 'system_ui_type', app: 'Pay Desk', text: '4821' }]) {
      const said = await go(s, { ...c, effect: 'reversible' } as unknown as SystemCall);
      expect(said, `${name}, ${c.tool}`).toMatch(/^refused/);
      expect(said, name).not.toContain('4821');
    }
  }
});
