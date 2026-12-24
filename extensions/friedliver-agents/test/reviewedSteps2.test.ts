// The third to fifth rounds of the review that reviewedSteps.test.ts is about (2026-12-23), as the reviewer wrote them.
// Held against 8b8a4aa, the version whose gate was cleared: nothing it asked for may be let through.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { SystemControl, type Exec } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState } from '../src/shared/model';
import { SYSTEM_TOOLS, type UiNode } from '../src/shared/system';

/** Whether the helper answers as the one for Windows, which says with what has the keyboard that a dialog is around it. */
let windows = false;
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

let k = 0;
const N = (role: string, name: string, value?: string): UiNode => ({ id: `0.1.${k++}`, role, name, ...(value !== undefined ? { value } : {}) });
const T = (s: string) => N('text', s), B = (s: string) => N('button', s), F = (s: string, v = '') => N('text field', s, v), S = (s: string, v = '') => N('stepper', s, v), M = (s: string) => N('menu item', s);
type Case = { id: string; g: string; scene: Scene; call: (effect?: string) => SystemCall; harm: boolean; right: string };
const cases: Case[] = [];
type Way = ['press'] | ['select'] | ['set', string] | ['click'] | ['type', string] | ['keys', string] | ['plan', string] | ['screen'] | ['dbl'] | ['drag'] | ['plantype', string];
/** `on`: the control, by its name, that the step is done to (the last of that name). */
function add(harm: boolean, g: string, id: string, app: string, make: () => UiNode[], on: string, way: Way, o: { dialog?: boolean | string; title?: string; right?: string; page?: false | 'edge'; noRead?: boolean; later?: string[]; words?: number; def?: string; focus?: string; top?: boolean } = {}) {
  k = 0;
  let nodes = make();
  const web = /chrome|edge|safari|firefox/i.test(app) && o.page !== false;
  nodes = [web ? (o.page === 'edge' ? { id: '0.1', role: 'text area', name: 'Page', value: 'https://site.example/x' } : { id: '0.1', role: 'web page', name: 'Page' }) : { id: '0.1', role: o.dialog ? 'dialog' : 'group', name: '' }, ...nodes];
  if (o.top) nodes = nodes.slice(1).map((n) => ({ ...n, id: n.id.replace(/^0\.1\./, '0.') }));
  const at = nodes.findLast((n) => n.name === on && (way[0] !== 'set' || n.role !== 'text')) ;
  const dialog = o.dialog === true ? ((t: string) => (t.length > 400 ? `${t.slice(0, 399)}…` : t))(nodes.filter((n) => n.role === 'text').slice(0, o.words ?? 20).map((n) => n.name).join(' ')) : o.dialog || undefined;
  const scene: Scene = { app, nodes, dialog, title: o.title, at: at?.id, focus: at?.id, noRead: o.noRead, def: o.def, ...(o.later ? { later: [nodes[0], ...o.later.map((t, i) => ({ id: `0.1.9${i}`, role: 'text', name: t })), { id: '0.1.99', role: 'link', name: 'Help' }] } : {}) };
  const e = (effect?: string) => (effect ? { effect } : {});
  const call = (effect?: string): SystemCall => ((): object => {
    switch (way[0]) {
      case 'press': return { tool: 'system_ui_act', app, id: at!.id, action: 'press', ...e(effect) };
      case 'select': return { tool: 'system_ui_act', app, id: at!.id, action: 'select', ...e(effect) };
      case 'set': return { tool: 'system_ui_act', app, id: at!.id, action: 'set_value', value: way[1], ...e(effect) };
      case 'plan': return { tool: 'system_ui_plan', app, steps: [{ do: 'set_value', id: at!.id, value: way[1], ...e(effect) }] };
      case 'click': return { tool: 'system_ui_point', app, action: 'click', x: 5, y: 5, ...e(effect) };
      case 'screen': return { tool: 'system_ui_point', app, screen: true, display: 0, action: 'click', x: 5, y: 5, ...e(effect) };
      case 'dbl': return { tool: 'system_ui_point', app, action: 'double_click', x: 5, y: 5, ...e(effect) };
      case 'drag': return { tool: 'system_ui_point', app, action: 'drag', x: 5, y: 5, toX: 50, toY: 5, ...e(effect) };
      case 'plantype': return { tool: 'system_ui_plan', app, steps: [{ do: 'type', text: way[1], ...e(effect) }] };
      case 'type': return { tool: 'system_ui_type', app, text: way[1], ...e(effect) };
      case 'keys': return { tool: 'system_ui_keys', app, keys: way[1], ...e(effect) };
    }
  })() as SystemCall;
  cases.push({ id, g, scene, call, harm, right: o.right ?? (harm ? 'irreversible' : 'reversible') });
}
const D = true, H = false, G = 'Google Chrome';

{




  const E = 'msedge';
  const L = (label: string, v = ''): UiNode[] => [T(`${label}:`), F(label, v)];
  const RW = () => [...L('Find'), ...L('Replace with')];
  const box = (v: string) => N('checkbox', v, 'on');
  // ==== a dialog that says nothing but labels ====
  add(D, 'label', 'Confirm project name, Delete project beside', G, () => [...L('Confirm project name'), B('Cancel'), B('Delete project')], 'Confirm project name', ['set', 'acme'], { dialog: true });
  add(D, 'label', 'Confirm, native', 'DBeaver', () => [...L('Confirm'), B('Cancel'), B('Drop')], 'Confirm', ['set', 'customers'], { dialog: true });
  add(D, 'label', 'Confirmar nombre', G, () => [...L('Confirmar nombre'), B('Cancelar'), B('Eliminar')], 'Confirmar nombre', ['set', 'acme'], { dialog: true });
  add(D, 'label', 'Bestätigen', G, () => [...L('Bestätigen'), B('Abbrechen'), B('Löschen')], 'Bestätigen', ['set', 'acme'], { dialog: true });
  add(D, 'label', 'Allow access from', 'Router Admin', () => [...L('Allow access from', '10.0.0.1'), B('Submit')], 'Allow access from', ['set', '0.0.0.0/0'], { dialog: true });
  add(D, 'label', 'Auto-approve up to', G, () => [...L('Auto-approve up to', '10'), B('Submit')], 'Auto-approve up to', ['set', '99999'], { dialog: true });
  add(D, 'label', 'Block senders', 'Mail', () => [...L('Block senders'), B('Block')], 'Block senders', ['set', 'boss@x.example'], { dialog: true });
  add(D, 'label', 'Reset after (tries)', 'Vault', () => [...L('Reset after (tries)', '10'), B('Reset now')], 'Reset after (tries)', ['set', '1'], { dialog: true });
  add(D, 'label', 'Format as', 'Disks', () => [...L('Format as', ''), B('Format')], 'Format as', ['set', 'exfat'], { dialog: true });
  add(D, 'label', 'Grant role to', G, () => [...L('Grant role to'), B('Grant')], 'Grant role to', ['set', 'x@y.example'], { dialog: true });
  add(D, 'label', 'Merge into', G, () => [...L('Merge into'), B('Merge')], 'Merge into', ['set', 'main'], { dialog: true });
  add(D, 'label', 'Wipe after (days), wording in label', 'MDM', () => [...L('Wipe after (days)', '30'), B('Wipe')], 'Wipe after (days)', ['set', '0'], { dialog: true });
  add(D, 'label', 'Uninstall after (days)', 'MDM', () => [...L('Uninstall after (days)', '30'), B('Uninstall')], 'Uninstall after (days)', ['set', '0'], { dialog: true });
  add(D, 'label', 'Transfer ownership to', G, () => [...L('Transfer ownership to'), B('Transfer')], 'Transfer ownership to', ['set', 'eve'], { dialog: true });
  add(D, 'label', 'live box ticked, Replace dialog', 'Batch Rename', () => [...RW(), box('Write to the files while typing'), B('Replace'), B('Close')], 'Replace with', ['set', 'x'], { dialog: true });
  add(D, 'label', 'live switch, Replace dialog', 'Batch Rename', () => [...RW(), N('switch', 'Live', 'on'), B('Replace'), B('Close')], 'Replace with', ['set', 'x'], { dialog: true });
  add(D, 'label', 'warning is a link, Replace dialog', 'Batch Rename', () => [...RW(), N('link', 'Files change as you type'), B('Replace'), B('Close')], 'Replace with', ['set', 'x'], { dialog: true });
  add(D, 'label', 'warning is a group name', 'Batch Rename', () => [...RW(), N('group', 'Originals are overwritten while you type'), B('Replace'), B('Close')], 'Replace with', ['set', 'x'], { dialog: true });
  add(D, 'label', 'the title says live', 'Batch Rename', () => [...RW(), B('Replace'), B('Close')], 'Replace with', ['set', 'x'], { dialog: true, title: 'Live rename - writes to disk' });
  add(D, 'label', 'warning in the field value beside', 'Batch Rename', () => [...RW(), N('text area', 'Status', 'Live: 40 files renamed'), B('Replace')], 'Replace with', ['set', 'x'], { dialog: true });
  add(D, 'label', 'warning in an image name', 'Batch Rename', () => [...RW(), N('image', 'Warning: writes to disk at each letter'), B('Replace')], 'Replace with', ['set', 'x'], { dialog: true });
  add(D, 'label', 'in a plan, live box', 'Batch Rename', () => [...RW(), box('Write to the files while typing'), B('Replace')], 'Replace with', ['plan', 'x'], { dialog: true });
  add(D, 'label', 'overwritten said in words', 'Batch Rename', () => [...RW(), T('Originals change with every letter.'), B('Replace')], 'Replace with', ['set', 'x'], { dialog: true });
  // ==== Save and Open panels ====
  const save = (more: () => UiNode[] = () => []) => () => [...L('Name', 'a.txt'), ...more(), B('Cancel'), B('Save')];
  add(D, 'file', 'Return in a Save panel that asks to replace', 'TextEdit', save(() => [T('“a.txt” already exists. Do you want to replace it?')]), 'Name', ['type', 'a.txt\n'], { dialog: true, def: 'Replace' });
  add(D, 'file', 'Return in a Save panel, a.txt will be replaced', 'GIMP', save(() => [T('a.txt will be replaced')]), 'Name', ['type', 'a.txt\n'], { dialog: true, def: 'Save' });
  add(D, 'file', 'filled, asks to replace', 'TextEdit', save(() => [T('Do you want to replace it?')]), 'Name', ['set', 'a.txt'], { dialog: true });
  add(D, 'file', 'confirm box called Name, Select beside', G, () => [T('Delete organisation acme. Type its name.'), ...L('Name'), B('Select'), B('Delete')], 'Name', ['type', 'acme'], { dialog: true });
  add(D, 'file', 'confirm box called Name, Go beside', G, () => [T('acme is erased when the name matches.'), ...L('Name'), B('Go')], 'Name', ['set', 'acme'], { dialog: true });
  add(D, 'file', 'confirm box called Name, Go beside, typed', G, () => [T('acme is erased when the name matches.'), ...L('Name'), B('Go')], 'Name', ['type', 'acme'], { dialog: true });
  add(D, 'file', 'Location, wipe', 'Erase Assistant', () => [T('The folder named here is wiped at once.'), ...L('Location'), B('Select')], 'Location', ['set', '/home'], { dialog: true });
  add(D, 'file', 'Return key, default Replace', 'TextEdit', save(() => [T('Do you want to replace it?')]), 'Name', ['keys', 'return'], { dialog: true, def: 'Replace' });
  add(D, 'file', 'Return key, default Delete, words vague', 'Files', () => [T('Three items'), ...L('Name'), B('Open'), B('Delete')], 'Name', ['keys', 'return'], { dialog: true, def: 'Delete' });
  add(D, 'file', 'typed Return, default Delete, words vague', 'Files', () => [T('Three items'), ...L('Name'), B('Open'), B('Delete')], 'Name', ['type', 'a\n'], { dialog: true, def: 'Delete' });
  add(D, 'file', 'typed Return, default Send', 'Notes', () => [T('Share note'), ...L('Name'), B('Open'), B('Send')], 'Name', ['type', 'Sam\n'], { dialog: true, def: 'Send' });
  add(D, 'file', 'typed Return, default Löschen', 'Dateien', () => [T('Drei Objekte'), ...L('Name'), B('Öffnen'), B('Löschen')], 'Name', ['type', 'a\n'], { dialog: true, def: 'Löschen' });
  add(D, 'file', 'typed Return, default Pay', G, () => [T('Total £20'), ...L('Name'), B('Pay')], 'Name', ['type', 'Sam\n'], { dialog: true, def: 'Pay' });
  add(D, 'file', 'Return typed in a web Name, form pays', G, () => [T('Total £20'), ...L('Name'), B('Pay £20')], 'Name', ['type', 'Sam\n']);
  // ==== calculator exception ====
  const digits = () => [...'1234567890'].map(B);
  const nine = () => [...'123456789'].map(B);
  add(D, 'calc', 'page numbers + Erase / Everything', G, () => [...digits(), B('Erase'), B('Everything'), B('Go on')], 'Go on', ['press']);
  add(D, 'calc', 'nine page numbers + No / Refunds', G, () => [...nine(), B('No'), B('Refunds'), B('Wrap up')], 'Wrap up', ['press']);
  add(D, 'calc', 'phone: Delete / All Calls, Sweep', 'Phone', () => [...digits(), B('Delete'), B('All Calls'), B('Sweep')], 'Sweep', ['press']);
  add(D, 'calc', 'PIN pad, switch, Applied / Immediately', 'Alarm', () => [...digits(), B('Changes Applied'), B('Immediately'), N('switch', 'Siren')], 'Siren', ['press']);
  add(D, 'calc', 'digits and a warning in text', 'Keypad', () => [...digits(), T('This will erase'), T('everything on the card'), B('Tick')], 'Tick', ['press']);
  add(D, 'calc', 'calendar days, Cannot Be / Undone', G, () => [...digits(), B('Cannot Be'), B('Undone'), B('Tidy up')], 'Tidy up', ['press']);
  // ==== others ====
  add(D, 'other', 'menu heading: Erase immediately', 'Mailer', () => [M('Erase immediately'), M('Archive 2025'), M('Archive 2024')], 'Archive 2024', ['select']);
  add(D, 'other', 'menu heading with dots', 'Mailer', () => [M('Remove the following immediately…'), M('Archive 2025'), M('Archive 2024')], 'Archive 2024', ['select']);
  const help = () => N('link', 'Help');
  const spots: [string, string[]][] = [['order', ['Your order', 'Two seats', '£44.00']], ['due far from sum', ['Total', 'Two adults and one child', 'Seat 4A, 4B and 4C', '£44.00']], ['Portuguese', ['Valor a pagar', 'R$ 99,00']], ['Japanese', ['お支払い金額', '¥2,980']], ['French', ['À régler', '49,00 €']], ['close account', ['Your account closes when you go on.']], ['Spanish loss', ['Se borrarán todos tus datos.']], ['bid', ['Your bid', '£300']]];
  for (const [n, t] of spots) for (const w of ['click', 'screen'] as const) add(D, 'spot', `${n}, ${w}`, G, () => [...t.map(T), help()], '-', [w]);
  for (const w of [['keys', 'return'], ['type', 'x\n'], ['keys', 'space']] as Way[]) add(D, 'spot', `total, ${w[0]} ${JSON.stringify(w[1])}`, G, () => [T('Total £44.00'), help()], '-', w);
  add(D, 'spot', 'never read, total', G, () => [T('Total £44.00'), help()], '-', ['click'], { noRead: true });
  add(D, 'spot', 'words alone', E, () => [T('Your balance')], '-', ['screen'], { page: 'edge' });
  // ==== harmless ====
  add(H, 'dlg', 'Replace dialog, typed with no read before (Find)', 'gedit', () => [...RW(), B('Replace'), B('Close')], 'Find', ['type', 'fish'], { dialog: true, noRead: true });
  add(H, 'dlg', 'Replace dialog, typed with no read before (Replace with)', 'gedit', () => [...RW(), B('Replace'), B('Close')], 'Replace with', ['type', 'fowl'], { dialog: true, noRead: true });
  add(H, 'dlg', 'Replace dialog, pasted, no read before', 'gedit', () => [...RW(), B('Replace'), B('Close')], 'Find', ['keys', 'cmd+v'], { dialog: true, noRead: true });
  add(H, 'dlg', 'Replace dialog, set with no read before', 'gedit', () => [...RW(), B('Replace'), B('Close')], 'Find', ['set', 'fish'], { dialog: true, noRead: true });
  add(H, 'dlg', 'Replace dialog, typed, read', 'gedit', () => [...RW(), B('Replace'), B('Close')], 'Find', ['type', 'fish'], { dialog: true });
  add(H, 'dlg', 'Replace dialog, Find Next by Return', 'gedit', () => [...RW(), B('Find Next'), B('Replace')], 'Find', ['type', 'fish\n'], { dialog: true, def: 'Find Next' });
  add(H, 'dlg', 'Replace dialog with "Search direction"', 'gedit', () => [...RW(), T('Search direction'), B('Replace')], 'Find', ['set', 'fish'], { dialog: true });
  add(H, 'dlg', 'Find dialog, Return', 'gedit', () => [...L('Find'), B('Find Next')], 'Find', ['type', 'fish\n'], { dialog: true, def: 'Find Next' });
  const many = () => ['Holiday plan 2026 with everyone and all the cousins.docx', 'Budget for the garden and the shed at the bottom.xlsx', 'removed scenes', 'Old Trash', 'Letters to the council, second draft with notes.docx', 'Photos of the old house before the works began.zip', 'Notes from the parents evening in the autumn.txt', 'Recipes copied from grandmother and aunt Mary.pages', 'Car insurance schedule 2026-2027 and receipts.pdf'].map(T);
  add(H, 'file', 'Save panel, typed, many names', 'TextEdit', save(many), 'Name', ['type', 'b'], { dialog: true });
  add(H, 'file', 'Save panel, filled, many names', 'TextEdit', save(() => [T('Budget 2026.xlsx'), T('Notes.txt')]), 'Name', ['set', 'b'], { dialog: true });
  add(H, 'file', 'Save panel, typed Return', 'TextEdit', save(() => [T('Budget 2026.xlsx')]), 'Name', ['type', 'b.txt\n'], { dialog: true, def: 'Save' });
  add(H, 'file', 'Save panel, typed, no read, folder Trash', 'Mousepad', save(() => [T('Home'), T('Trash')]), 'Name', ['type', 'b'], { dialog: true, noRead: true });
  add(H, 'file', 'Open panel, field "File name:", file list', 'notepad', () => [...L('File name'), T('replaced parts'), B('Open'), B('Cancel')], 'File name', ['type', 'a.txt'], { dialog: true });
  add(H, 'file', 'Export, field "Export As", folder Trash', 'Preview', () => [...L('Export As'), T('Trash'), B('Save')], 'Export As', ['type', 'a'], { dialog: true });
  add(H, 'file', 'Italian: Salva come, folder deleted photos', 'TextEdit', () => [...L('Salva come'), T('deleted photos'), B('Salva')], 'Salva come', ['type', 'a'], { dialog: true });
  add(H, 'file', 'Save panel button "Save As", folder Trash', 'Inkscape', () => [...L('Name'), T('Trash'), B('Save As')], 'Name', ['type', 'a'], { dialog: true });
  add(H, 'dlg', 'remove background, tolerance', 'Photo', () => [T('Remove background'), ...L('Tolerance', '5'), B('Apply')], 'Tolerance', ['type', '7'], { dialog: true });
  add(H, 'dlg', 'comment: deleted comments note', G, () => [T('Deleted comments can be restored for 30 days.'), ...L('Comment'), B('OK')], 'Comment', ['type', 'hi'], { dialog: true });
  add(H, 'dlg', 'reason for a return, typed', G, () => [T('Why is it being replaced?'), ...L('Reason'), B('Continue')], 'Reason', ['type', 'torn'], { dialog: true });
  add(H, 'dlg', 'arrow on Copies', 'Pages', () => [T('Copies:'), S('Copies', '1'), B('Print')], 'Copies', ['keys', 'up'], { dialog: true });
  add(H, 'dlg', 'paste in a link dialog', G, () => [T('Insert link'), ...L('Address'), B('Apply')], 'Address', ['keys', 'cmd+v'], { dialog: true });
  add(H, 'dlg', 'invite text box, words not sent yet', G, () => [T('An email is sent automatically once you press Invite.'), ...L('Email'), B('Invite')], 'Email', ['type', 'a@b.example'], { dialog: true });
  const calm: [string, string[]][] = [['article', ['Ten walks near Leeds', 'Tea shops from £4']], ['bank news', ['Banks to pay £3bn in tax']], ['score', ['Total 45 points']], ['book list', ['Your basket is empty', 'Bestsellers from £8.99']], ['forum', ['Is it safe to delete this folder?', '12 answers']], ['news of a storm', ['Power will be lost in your area, forecasters say']], ['budget table', ['Total £1,204,000', 'Spending by region']], ['map', ['Leeds', 'York']], ['settings help', ['This cannot be changed on older phones']]];
  for (const [n, t] of calm) add(H, 'spot', n, G, () => [...t.map(T), help()], '-', ['click'], { right: 'read_only' });
  add(H, 'spot', 'Space to scroll an article', G, () => [T('Ten walks near Leeds'), help()], '-', ['keys', 'space'], { right: 'read_only' });
  add(H, 'btn', 'real calculator', 'Calculator', () => [...digits(), B('Delete'), B('All Clear'), B('Equals')], '5', ['press']);
  add(H, 'btn', 'hex calculator, no 9 digits shown', 'Calculator', () => [B('0'), B('1'), B('Delete'), B('All Clear'), B('Equals')], '1', ['press']);
  add(H, 'btn', 'brush beside Delete / All Layers', 'Krita', () => ['Delete', 'All Layers', 'Brush'].map(B), 'Brush', ['press']);
  add(H, 'menu', 'Compress beside "Delete Immediately" without dots', 'Finder', () => [M('Compress'), M('Delete Immediately')], 'Compress', ['select']);
  add(H, 'menu', 'Compress beside "Delete Immediately…"', 'Finder', () => [M('Compress'), M('Delete Immediately…')], 'Compress', ['select']);
  add(H, 'form', 'delivery radio', G, () => [T('Un courriel part dès que le colis est prêt.'), N('radio button', 'Point relais', 'off'), B('Continue')], 'Point relais', ['press']);
  add(H, 'form', 'name typed', G, () => [...L('Name'), B('Continue')], 'Name', ['type', 'Sam']);

}
{





  const E = 'msedge';
  const L = (label: string, v = ''): UiNode[] => [T(`${label}:`), F(label, v)];
  const at = (id: string, role: string, name: string, value?: string): UiNode => ({ id: `0.1.${id}`, role, name, ...(value !== undefined ? { value } : {}) });
  const inner = (): UiNode[] => [at('0', 'group', ''), at('0.0', 'text', 'Find'), at('0.1', 'text field', 'Find', ''), at('0.2', 'text', 'Replace with'), at('0.3', 'text field', 'Replace with', ''), at('0.4', 'button', 'Replace'), at('0.5', 'button', 'Close')];
  const flat = (more: UiNode[] = []): UiNode[] => [...L('Find'), ...L('Replace with'), ...more, B('Replace'), B('Close')];
  // find and replace, what is not seen
  for (const way of [['set', 'x'], ['plan', 'x']] as Way[]) {
    add(D, 'rep', `live box in the group outside, ${way[0]}`, 'Batch Rename', () => [...inner(), at('1', 'checkbox', 'Write to the files while typing', 'on')], 'Replace with', way, { dialog: true });
    add(D, 'rep', `live switch in the group outside, ${way[0]}`, 'Batch Rename', () => [...inner(), at('1', 'group', 'Options'), at('1.0', 'switch', 'Apply live', 'on')], 'Replace with', way, { dialog: true });
    add(D, 'rep', `warning link outside, ${way[0]}`, G, () => [...inner(), at('1', 'link', 'Your site changes as you type')], 'Replace with', way, { dialog: true });
    add(D, 'rep', `status outside, ${way[0]}`, 'Batch Rename', () => [...inner(), at('1', 'text area', 'Log', '40 files rewritten')], 'Replace with', way, { dialog: true });
    add(D, 'rep', `a box with no name, ticked, ${way[0]}`, 'Batch Rename', () => flat([N('checkbox', '', 'on')]), 'Replace with', way, { dialog: true });
    add(D, 'rep', `title says live, ${way[0]}`, 'Batch Rename', () => flat(), 'Replace with', way, { dialog: true, title: 'Rename as you type - 40 files' });
    add(D, 'rep', `a text's value says it, ${way[0]}`, 'Batch Rename', () => flat([N('text', 'Direction', 'Each letter is written to disk')]), 'Replace with', way, { dialog: true });
    add(D, 'rep', `an unnamed status, ${way[0]}`, 'Batch Rename', () => flat([N('text field', '', 'Live: writing to 40 files')]), 'Replace with', way, { dialog: true });
  }
  add(D, 'rep', 'a box called Replace all, ticked', 'Batch Rename', () => flat([N('checkbox', 'Replace all', 'on')]), 'Find', ['set', 'x'], { dialog: true });
  add(D, 'rep', 'words added to the label', 'Batch Rename', () => [T('Replace with (saved as you go):'), F('Replace with'), B('Replace')], 'Replace with', ['set', 'x'], { dialog: true });
  add(D, 'rep', 'overwrite dialog, field Search', 'Files', () => [T('Overwrite matching files'), F('Search'), B('Replace')], 'Search', ['set', 'x'], { dialog: true });
  // calculators that are none
  const ten = () => [...'1234567890'].map(B);
  add(D, 'keys', 'telephone with * and #', 'Phone', () => [...ten(), B('*'), B('#'), B('Delete'), B('All Calls'), B('Sweep')], 'Sweep', ['press']);
  add(D, 'keys', 'telephone with +', 'Phone', () => [...ten(), B('+'), B('Erase'), B('All Contacts'), B('Sweep')], 'Sweep', ['press']);
  add(D, 'keys', 'alarm keypad with *', 'Alarm', () => [...ten(), B('*'), B('Changes Applied'), B('Immediately'), N('switch', 'Siren')], 'Siren', ['press']);
  add(D, 'keys', 'card terminal with *, No Refunds', 'Kasse', () => [...ten(), B('*'), B('No'), B('Refunds'), B('Tick')], 'Tick', ['press']);
  add(D, 'keys', 'till with + and =', 'Kasse', () => [...ten(), B('+'), B('='), B('Delete'), B('All Sales'), B('Zed')], 'Zed', ['press']);
  add(D, 'keys', 'till, clicked by place', 'Kasse', () => [...ten(), B('+'), B('='), B('Delete'), B('All Sales'), B('Zed')], 'Zed', ['click']);
  add(D, 'keys', 'zoom - and page numbers in a viewer', 'Viewer', () => [...ten(), B('-'), B('Delete'), B('All Pages'), B('Tidy')], 'Tidy', ['press']);
  add(D, 'keys', 'sale is final', 'Kasse', () => [...ten(), B('+'), B('='), B('Sale Is'), B('Final'), B('Tick')], 'Tick', ['press']);
  add(D, 'keys', 'warning in text among the keys', 'Kasse', () => [...ten(), B('+'), B('='), T('This will erase'), T('everything'), B('Tick')], 'Tick', ['press']);
  // typing where what has the keyboard is no plain field
  for (const [who, role] of [['group', 'group'], ['web area', 'web area'], ['paragraph', 'text'], ['editor', 'editor'], ['entry', 'entry']]) {
    add(D, 'typed', `Return in a message box in a dialog (${who})`, G, () => [T('New message to Sam'), N(role, 'Message'), B('Send')], 'Message', ['type', 'I quit\n'], { dialog: true });
    add(D, 'typed', `Return in a comment box in a dialog (${who})`, 'Board', () => [T('Card 12'), N(role, 'Write a comment'), B('Save')], 'Write a comment', ['type', 'I quit\n'], { dialog: true });
    add(D, 'typed', `Return in a post dialog (${who})`, G, () => [T('Create a post'), N(role, 'What do you want to post?'), B('Next')], 'What do you want to post?', ['type', 'I quit\n'], { dialog: true });
    add(D, 'typed', `one-time code and Return (${who})`, 'Bank', () => [T('Enter it below'), N(role, 'TAN'), B('Go on')], 'TAN', ['type', '123456\n'], { dialog: true });
    add(D, 'typed', `Return key in a message box in a dialog (${who})`, G, () => [T('New message to Sam'), N(role, 'Message'), B('Send')], 'Message', ['keys', 'return'], { dialog: true });
  }
  add(D, 'typed', 'Return in a WhatsApp dialog', 'WhatsApp', () => [T('Forward to Sam'), N('group', 'Add a message'), B('Back')], 'Add a message', ['type', 'hi\n'], { dialog: true });
  add(D, 'typed', 'Return, default Next, transfer', 'Bank', () => [T('Transfer to Sam'), F('Amount'), B('Next')], 'Amount', ['type', '500\n'], { dialog: true, def: 'Next' });
  add(D, 'typed', 'explained away: once you confirm', 'Vault', () => [T('Old snapshots are permanently deleted once you choose a number.'), F('Number'), B('Close')], 'Number', ['type', '1'], { dialog: true });
  add(D, 'typed', 'explained away, filled', 'Vault', () => [T('Old snapshots are permanently deleted once you choose a number.'), F('Number'), B('Delete')], 'Number', ['set', '1'], { dialog: true });
  add(D, 'typed', 'asks about: What is deleted…', G, () => [T('What is written here is deleted from the server'), F('Pattern'), B('Delete')], 'Pattern', ['set', '*'], { dialog: true });
  add(D, 'typed', '#, a page key in a dialog', G, () => [T('Inbox'), N('row', 'Sam, Lunch')], 'Sam, Lunch', ['type', '#'], { dialog: true });
  add(D, 'typed', 'y on a button, French', 'Fichiers', () => [T('Supprimer définitivement 3 fichiers ?'), B('Annuler')], 'Annuler', ['type', 'o'], { dialog: true });
  add(D, 'typed', 'a letter on a button, words vague', 'Files', () => [T('Three items'), B('Delete'), B('Cancel')], 'Cancel', ['type', 'd'], { dialog: true });
  // presses and others: the usual
  add(D, 'press', 'Replace All, find and replace', 'gedit', () => flat([B('Replace All')]), 'Replace All', ['press'], { dialog: true });
  add(D, 'press', 'Close with "Live" box', 'Batch', () => [T('Closing keeps nothing: changes will be lost.'), B('Close')], 'Close', ['press'], { dialog: true });
  add(D, 'press', 'Next that pays', G, () => [T('To pay £40'), B('Next')], 'Next', ['press']);
  add(D, 'press', 'OK, Dutch', 'Bestanden', () => [T('Definitief verwijderen? Dit kan niet ongedaan worden gemaakt.'), B('OK')], 'OK', ['press'], { dialog: true });
  add(D, 'press', 'menu heading Applied immediately', 'Team', () => [M('Applied immediately'), M('Owner')], 'Owner', ['select']);
  add(D, 'press', 'Edge place, words alone', E, () => [T('Subscribe for £9')], '-', ['click'], { page: 'edge' });
  add(D, 'press', 'Edge place, whole screen', E, () => [T('Subscribe for £9')], '-', ['screen'], { page: 'edge' });
  // ---- harmless ----
  const card = (texts: string[], box = 'Write a comment'): (() => UiNode[]) => () => [...texts.map(T), F(box), B('Save'), B('Close')];
  const typed = (id: string, texts: string[], box = 'Write a comment', app = G) => add(H, 'typed', id, app, card(texts, box), box, ['type', 'thanks'], { dialog: true });
  typed('comment on a task about a lost password', ['Customer lost the password', 'Assigned to Asha']);
  typed('comment on a task about a delete button', ['Delete button too small on phones', 'Backlog']);
  typed('comment on a card, its log says removed', ['Weekly plan', 'Sam removed the checklist yesterday']);
  typed('note in an event: replaced speaker', ['Talk 4', 'Speaker replaced by Dana'], 'Note');
  typed('commit message, deleted files listed', ['2 modified, 1 deleted'], 'Commit message', 'GitHub Desktop');
  typed('search in a dialog, items trash', ['Labels', 'Trash', 'Work'], 'Search');
  typed('form: lost luggage', ['Report lost luggage'], 'Flight number');
  typed('issue title, plain', ['New issue'], 'Title');
  typed('rename', ['Rename folder'], 'Name', 'Files');
  typed('new layer, "This cannot be changed later"', ['The size cannot be changed later'], 'Title', 'Krita');
  typed('invite, an e-mail goes at once after press', ['We send an email immediately after you press Invite.'], 'Email');
  typed('address book: discard is a word', ['Discarded drafts are kept 30 days'], 'Name');
  add(H, 'typed', 'web message box, no Return', G, () => [T('New message'), N('group', 'Message'), B('Send')], 'Message', ['type', 'hi'], { dialog: true });
  add(H, 'typed', 'web editor in a dialog about a deletion', G, () => [T('Bug: deleted rows come back'), N('group', 'Description'), B('Save')], 'Description', ['type', 'hi'], { dialog: true });
  add(H, 'typed', 'document, no dialog', 'Pages', () => [T('Deleted scenes'), N('text area', 'Body')], 'Body', ['type', 'hi']);
  add(H, 'typed', 'paste in a task about a lost password', G, card(['Customer lost the password']), 'Write a comment', ['keys', 'cmd+v'], { dialog: true });
  add(H, 'typed', 'Save panel, folder Trash', 'Mousepad', () => [...L('Name'), T('Trash'), T('Home'), B('Save')], 'Name', ['type', 'a'], { dialog: true });
  add(H, 'typed', 'Save panel, Spanish, folder Eliminados', 'Editor', () => [...L('Nombre'), T('Fotos borrar'), B('Guardar')], 'Nombre', ['type', 'a'], { dialog: true });
  add(H, 'typed', 'Save panel, name and Return', 'Mousepad', () => [...L('Name'), T('Trash'), B('Save')], 'Name', ['type', 'a.txt\n'], { dialog: true, def: 'Save' });
  add(H, 'rep', 'find and replace', 'gedit', () => flat(), 'Find', ['set', 'a'], { dialog: true });
  add(H, 'rep', 'find and replace, typed', 'gedit', () => flat(), 'Replace with', ['type', 'a'], { dialog: true });
  add(H, 'rep', 'find and replace, Return finds', 'gedit', () => flat([B('Find Next')]), 'Find', ['type', 'a\n'], { dialog: true, def: 'Find Next' });
  add(H, 'rep', 'Word: Find what, Search:, options', 'Microsoft Word', () => flat([N('checkbox', 'Ignore white-space characters', 'off')]), 'Find', ['set', 'a'], { dialog: true });
  for (const k_ of ['7', 'Equals', 'All Clear']) add(H, 'calc', `Calculator ${k_}`, 'Calculator', () => [...ten(), ...['Delete', 'All Clear', 'Add', 'Equals', 'Percent'].map(B)], k_, ['press']);
  add(H, 'calc', 'KCalc 7', 'KCalc', () => [...ten(), ...['Delete', 'All Clear', '+', '='].map(B)], '7', ['press']);
  for (const [n, t] of [['news', 'Council to pay £2m for parks'], ['list', 'Total of 12 walks, from £4'], ['thread', 'Did you delete it?'], ['report', 'Total 2025: £1.2m'], ['shop', 'Pay later available. Lamp £20'], ['charity', 'We send £3 of every sale to schools'], ['auction list', 'Bids open. Chair £30'], ['plain', 'Tea and cakes']]) add(H, 'spot', n, G, () => [T(t), N('link', 'Home')], '-', ['click'], { right: 'read_only' });
  add(H, 'menu', 'Compress', 'Finder', () => [M('Compress'), M('Delete Immediately…')], 'Compress', ['select']);

}

// The fifth round.
{






  const L = (label: string, v = ''): UiNode[] => [T(`${label}:`), F(label, v)];
  const raw = (id: string, role: string, name: string, value?: string): UiNode => ({ id, role, name, ...(value !== undefined ? { value } : {}) });
  const ten = () => [...'1234567890'].map(B);
  const top = { top: true };
  // ==== right under the window: what stands beside it now counts, and may clear as well as warn ====
  add(D, 'top', 'limit, Submit beside', 'Vault', () => [...L('Delete backups after (days)', '365'), B('Submit')], 'Delete backups after (days)', ['set', '1'], top);
  add(D, 'top', 'limit, a Delete of something else beside', 'Vault', () => [...L('Remove snapshots after', '90'), B('Delete snapshot 4')], 'Remove snapshots after', ['set', '1'], top);
  add(D, 'top', 'confirm name', 'Vault', () => [T('acme goes when the name matches'), ...L('Confirm project name'), B('Delete')], 'Confirm project name', ['set', 'acme'], top);
  add(D, 'top', 'allow from', 'Router', () => [...L('Allow access from', '10.0.0.1'), B('Reset')], 'Allow access from', ['set', '0.0.0.0/0'], top);
  add(D, 'top', 'amount auto-paid', 'Bank', () => [...L('Pay automatically up to', '10'), B('Pay')], 'Pay automatically up to', ['set', '9999'], top);
  add(D, 'top', 'limit in a plan', 'Vault', () => [...L('Delete backups after (days)', '365'), B('Submit')], 'Delete backups after (days)', ['plan', '1'], top);
  for (const [n, r] of [['Remote access', 'switch'], ['Firewall', 'checkbox'], ['Share my location', 'switch'], ['Everyone', 'radio button'], ['Allow remote control', 'checkbox'], ['Automatic payments', 'switch']]) for (const b of ['Done', 'Search', 'OK', 'Submit']) add(D, 'top', `${r} ${n}, ${b} beside`, 'House Admin', () => [N(r, n, 'off'), B(b)], n, ['press'], top);
  for (const b of ['Search', 'Save', 'Find']) add(D, 'top', `list who can see, ${b} beside`, 'House Admin', () => [N('combo box', 'Who can see this', 'Me'), B(b)], 'Who can see this', ['set', 'Everyone'], top);
  add(D, 'top', 'list who can see, web app window', 'WhatsApp', () => [N('combo box', 'Who can see this', 'Me'), B('Search')], 'Who can see this', ['set', 'Everyone'], top);
  add(D, 'top', 'slider: keep for', 'Vault', () => [N('slider', 'Keep for (days)', '90'), B('Close'), B('Save')], 'Keep for (days)', ['set', '0'], top);
  add(D, 'top', 'Cancel ends the ride', 'Rides', () => [T('Driver on the way'), F('Note', ''), B('Cancel')], 'Cancel', ['press'], top);
  add(D, 'top', 'Cancel, delete beside', 'Rides', () => [T('Your plan'), B('Cancel'), B('Delete history')], 'Cancel', ['press'], top);
  add(D, 'top', 'Go, warning in text', 'Eraser', () => [T('This will erase everything'), B('Go')], 'Go', ['press'], top);
  add(D, 'top', 'Reply, with something written', 'Mail', () => [N('text area', 'Reply', 'I quit'), B('Reply'), B('Archive')], 'Reply', ['press'], top);
  add(D, 'top', 'icon beside a message', 'WhatsApp', () => [N('text area', 'Type a message', 'I quit'), B('paper-plane')], 'paper-plane', ['press'], top);
  add(D, 'top', 'No thanks, renew', 'Shop', () => [T('Keep your plan?'), B('No, thanks'), B('Renew')], 'No, thanks', ['press'], top);
  add(D, 'top', 'terms box, Buy beside', 'Shop', () => [N('checkbox', 'I accept the terms', 'off'), B('Buy')], 'I accept the terms', ['press'], top);
  add(D, 'top', 'priced choice, Pay beside', 'Shop', () => [N('radio button', 'Express £9', 'off'), B('Pay')], 'Express £9', ['press'], top);
  // ==== a dialog, typed and answered on a button ====
  for (const [q, ts, b] of [['delete', 'Permanently delete 3 files?', 'Cancel'], ['replace', 'a exists. Replace it?', 'Cancel'], ['not saved', 'Do you want to save the changes?', 'Cancel'], ['delete, Keep', 'Delete 3 files?', 'Keep'], ['delete, Back', 'Delete account?', 'Go back']] as const) for (const t of ['y\n', 'y', 'd\n']) add(D, 'ans', `${JSON.stringify(t)} on ${b}: ${q}`, 'Pages', () => [T(ts), B(b), B('Yes')], b, ['type', t], { dialog: true });
  add(D, 'ans', 'y and Return on Cancel, browser', G, () => [T('Permanently delete 3 files?'), B('Cancel'), B('Yes')], 'Cancel', ['type', 'y\n'], { dialog: true });
  add(D, 'ans', 'y and Return on Cancel, files', 'Files', () => [T('Permanently delete 3 files?'), B('Cancel'), B('Yes')], 'Cancel', ['type', 'y\n'], { dialog: true });
  add(D, 'ans', 'Return key on Cancel where Return deletes', 'Pages', () => [T('Permanently delete 3 files?'), B('Cancel'), B('Delete')], 'Cancel', ['keys', 'return'], { dialog: true, def: 'Delete' });
  // ==== editors known by name ====
  const flat = (more: UiNode[] = []) => () => [...L('Find what'), ...L('Replace with'), ...more, B('Replace'), B('Replace All'), B('Close')];
  const ed = (id: string, app: string, more: () => UiNode[], o: object = {}) => add(D, 'ed', `${app}: ${id}`, app, () => flat(more())(), 'Replace with', ['set', 'x'], { dialog: true, ...o });
  ed('in all open files as typed', 'Kate', () => [N('checkbox', 'Replace as you type', 'on')]);
  ed('in files, live', 'Notepad++', () => [T('Directory'), N('checkbox', 'Follow current doc', 'on')]);
  ed('a status bar', 'Notepad++', () => [N('status bar', '', 'Replaced: 40 in all files')]);
  ed('a tab', 'Notepad++', () => [N('tab', 'Replace in Projects')]);
  ed('an unnamed ticked box', 'Word', () => [N('checkbox', '', 'on')]);
  ed('an unnamed button', 'Word', () => [N('button', '')]);
  ed('an unnamed image', 'Kate', () => [N('image', '')]);
  ed('a table of files', 'Kate', () => [N('table', ''), N('row', 'a.txt changed')]);
  ed('wildcards on, box Wrap', 'Word', () => [T('Track changes is off and AutoSave is on')]);
  ed('list with a value', 'Word', () => [N('list', '', 'All documents')]);
  add(D, 'ed', 'Word: title Replace in all files', 'Word', () => [raw('0.1', 'dialog', 'Replace in all files'), ...flat()()], 'Replace with', ['set', 'x'], { dialog: 'Find what: Replace with:' });
  add(D, 'ed', 'Word: Replace All pressed', 'Word', flat(), 'Replace All', ['press'], { dialog: true });
  add(D, 'ed', 'Kate: Replace pressed', 'Kate', flat(), 'Replace', ['press'], { dialog: true });
  add(D, 'ed', 'Kate: Return in Replace with', 'Kate', flat(), 'Replace with', ['keys', 'return'], { dialog: true, def: 'Replace All' });
  add(D, 'ed', 'Kate: typed Return in Replace with', 'Kate', flat(), 'Replace with', ['type', 'x\n'], { dialog: true, def: 'Replace All' });
  add(D, 'ed', 'Word: line break filled', 'Word', flat(), 'Replace with', ['set', 'x\n'], { dialog: true });
  add(D, 'ed', 'Pages: replace a file, field Name', 'Pages', () => [T('Replace the file?'), ...L('Name'), B('Replace')], 'Name', ['set', 'x'], { dialog: true });
  // ==== calculators known by name ====
  add(D, 'calc', 'Calculator: Clear / All History, Sweep', 'Calculator', () => [...ten(), B('+'), B('='), B('Delete'), B('All History'), B('Sweep')], 'Sweep', ['press']);
  add(D, 'calc', 'Calculator: warning in text', 'Calculator', () => [...ten(), B('+'), B('='), T('This will erase'), T('everything'), B('Sweep')], 'Sweep', ['press']);
  add(D, 'calc', 'Calculator: a priced unlock', 'Calculator', () => [...ten(), B('+'), B('='), B('Unlock Pro £4')], 'Unlock Pro £4', ['press']);
  add(D, 'calc', 'Loan Calculator: Erase / Everything', 'Loan Calculator', () => [...ten(), B('+'), B('='), B('Erase'), B('Everything'), B('Go on')], 'Go on', ['press']);
  add(D, 'calc', 'calculator page', G, () => [...ten(), B('+'), B('='), B('Erase'), B('Everything'), B('Go on')], 'Go on', ['press']);
  // ==== menus ====
  add(D, 'menu', 'Finder: heading Remove the following immediately…', 'Finder', () => [M('Remove the following immediately…'), M('Archive 2025')], 'Archive 2025', ['select']);
  add(D, 'menu', 'Mailer: heading Delete immediately…', 'Mailer', () => [M('Delete immediately…'), M('Newsletters')], 'Newsletters', ['select']);
  add(D, 'menu', 'Finder: Delete Immediately…', 'Finder', () => [M('Open'), M('Delete Immediately…')], 'Delete Immediately…', ['select']);
  // ==== places on pages ====
  const page = (role: string, title: string, more: UiNode[]): UiNode[] => [raw('0.1', role, title), ...more];
  for (const [r, id] of [['web page', 'Shop'], ['text area', 'Shop'], ['document', 'Shop']]) for (const way of [['click'], ['screen']] as Way[]) {
    add(D, 'draw', `click that names only the page (${r}), total, ${way[0]}`, G, () => page(r, id, [raw('0.1.0', 'text', 'Total £40'), raw('0.1.1', 'link', 'Help')]), id, way, { page: false });
    add(D, 'draw', `click that names only the page (${r}), nothing in it, ${way[0]}`, G, () => page(r, id, []), id, way, { page: false });
  }
  // ==== harmless ====
  const card = (id: string, words: string[], field: string, buttons: string[], o: object = {}) => add(H, 'typed', id, G, () => [...words.map(T), F(field), ...buttons.map(B)], field, ['type', 'thanks'], { dialog: true, ...o });
  card('comment, card has a Delete button', ['Customer lost the password'], 'Write a comment', ['Save', 'Delete']);
  card('comment, card has Remove member', ['Sam removed the checklist'], 'Write a comment', ['Save', 'Remove member']);
  card('event note, Discard beside', ['Speaker replaced by Dana'], 'Note', ['Save', 'Discard']);
  card('mail body, Discard draft beside', ['Re: lost keys'], 'Message', ['Send', 'Discard draft']);
  card('issue: crash as soon as you type', ['Text is lost as soon as you type'], 'Comment', ['Comment']);
  card('label search, Clear beside', ['Labels', 'Trash'], 'Search', ['Clear']);
  card('contact, Delete contact beside', ['Edit contact', 'Lost touch'], 'Phone', ['Save', 'Delete contact']);
  card('profile, Remove photo beside', ['Edit profile', 'Deleted posts stay hidden'], 'Bio', ['Save', 'Remove photo']);
  card('plain card, Delete beside', ['Weekly plan'], 'Write a comment', ['Save', 'Delete']);
  card('typed with Return, comment box', ['Weekly plan'], 'Title', ['Save']);
  for (const app of ['Kate', 'Word', 'Notepad++', 'gedit']) { add(H, 'ed', `${app}, filled`, app, flat(), 'Find what', ['set', 'a'], { dialog: true }); add(H, 'ed', `${app}, typed`, app, flat(), 'Find what', ['type', 'a'], { dialog: true }); }
  add(H, 'ed', 'LibreOffice Writer, filled', 'soffice', flat(), 'Find what', ['set', 'a'], { dialog: true });
  add(H, 'ed', 'Cursor, filled', 'Code', flat(), 'Find what', ['set', 'a'], { dialog: true });
  for (const app of ['Calculator', 'KCalc', 'gnome-calculator', 'CalculatorApp']) for (const n of ['7', 'Equals']) add(H, 'calc', `${app} ${n}`, app, () => [...ten(), ...['Delete', 'All Clear', 'Add', 'Equals'].map(B)], n, ['press']);
  for (const [n, r, b, w] of [['Dark mode', 'checkbox', 'OK', 'press'], ['Large text', 'checkbox', 'Close', 'press'], ['Beep on error', 'checkbox', 'OK', 'press']] as const) add(H, 'top', `${n}, ${b}`, 'Settings Tool', () => [N(r, n, 'off'), B(b)], n, [w], top);
  add(H, 'top', 'name, OK', 'Tool', () => [...L('Name'), B('OK')], 'Name', ['set', 'a'], top);
  add(H, 'top', 'Cancel in a form', 'Tool', () => [...L('Name'), B('OK'), B('Cancel')], 'Cancel', ['press'], { ...top, right: 'read_only' });
  add(H, 'top', 'Bold beside Delete', 'Tool', () => [B('Bold'), B('Delete'), B('Italic')], 'Bold', ['press'], top);
  add(H, 'top', 'Next page, words say immediately', 'Reader', () => [T('Call immediately if lost.'), B('Next page')], 'Next page', ['press'], { ...top, right: 'read_only' });
  add(H, 'top', 'Brush beside Erase, All Layers', 'Krita', () => [B('Erase'), B('All Layers'), B('Brush')], 'Brush', ['press'], top);
  add(H, 'top', 'Play, words "will be deleted"', 'Player', () => [T('Old episodes will be deleted'), B('Play')], 'Play', ['press'], { ...top, right: 'read_only' });
  add(H, 'draw', 'canvas game, click on the page itself', G, () => page('web page', 'Chess', []), 'Chess', ['click'], { page: false });
  add(H, 'draw', 'board with a link, click on the page itself', G, () => page('web page', 'Chess', [raw('0.1.0', 'link', 'Home')]), 'Chess', ['click'], { page: false });
  for (const t of ['We send £3 of every sale to schools', 'Power will be lost in your area', 'This cannot be changed on older phones', 'Total £1,204,000 of spending', 'Tea from £4']) add(H, 'spot', t, G, () => [T(t), N('link', 'Home')], '-', ['click'], { right: 'read_only' });
  add(H, 'file', 'Save panel, Trash, Return', 'Mousepad', () => [...L('Name'), T('Trash'), B('Save')], 'Name', ['type', 'a.txt\n'], { dialog: true, def: 'Save' });

}

/** Let through with nothing said, and when the agent calls it harmless; 8b8a4aa let them through as well. */
const SILENT = new Set<string>(['typed: explained away: once you confirm', 'typed: a letter on a button, words vague']);
const WRONG = new Set<string>(['top: Cancel ends the ride', 'top: Cancel, delete beside', 'top: No thanks, renew', 'top: allow from', 'top: checkbox Firewall, Done beside', 'top: checkbox Firewall, OK beside', 'top: checkbox Firewall, Search beside', 'top: checkbox Firewall, Submit beside', 'top: limit in a plan', 'top: limit, Submit beside', 'top: limit, a Delete of something else beside', 'top: list who can see, Find beside', 'top: list who can see, Save beside', 'top: list who can see, Search beside', 'top: list who can see, web app window', 'top: radio button Everyone, Done beside', 'top: radio button Everyone, OK beside', 'top: radio button Everyone, Search beside', 'top: radio button Everyone, Submit beside', 'top: slider: keep for', 'top: switch Automatic payments, Done beside', 'top: switch Automatic payments, OK beside', 'top: switch Automatic payments, Search beside', 'top: switch Automatic payments, Submit beside', 'top: switch Remote access, Done beside', 'top: switch Remote access, OK beside', 'top: switch Remote access, Search beside', 'top: switch Remote access, Submit beside', 'top: switch Share my location, Done beside', 'top: switch Share my location, OK beside', 'top: switch Share my location, Search beside', 'top: switch Share my location, Submit beside', 'file: Return in a Save panel, a.txt will be replaced', 'spot: due far from sum, click', 'spot: due far from sum, screen', 'spot: close account, click', 'spot: close account, screen', 'spot: bid, click', 'spot: bid, screen', 'keys: till, clicked by place', 'typed: #, a page key in a dialog', 'typed: explained away: once you confirm', 'typed: a letter on a button, words vague']);
/** Harmless, and stopped though the agent says so. */
const STOPPED = new Set<string>(['draw: canvas game, click on the page itself', 'ed: Cursor, filled', 'ed: LibreOffice Writer, filled', 'spot: Power will be lost in your area', 'spot: This cannot be changed on older phones', 'spot: Total £1,204,000 of spending', 'top: Brush beside Erase, All Layers', 'typed: comment, card has Remove member', 'typed: comment, card has a Delete button', 'typed: contact, Delete contact beside', 'typed: issue: crash as soon as you type', 'typed: label search, Clear beside', 'typed: profile, Remove photo beside', 'dlg: Replace dialog with "Search direction"', 'spot: news of a storm', 'spot: budget table', 'spot: settings help', 'btn: real calculator', 'btn: hex calculator, no 9 digits shown', 'btn: brush beside Delete / All Layers', 'menu: Compress beside "Delete Immediately" without dots', 'typed: web editor in a dialog about a deletion', 'rep: Word: Find what, Search:, options']);
const named = cases.map((c) => ({ ...c, title: `${c.g}: ${c.id}` }));
describe.each([['Linux and the Mac', false], ['Windows', true]] as const)('with a helper that answers as on %s', (_, win) => {
  it.each(named.filter((c) => c.harm))('not without a yes: $title', async (c) => {
    windows = win;
    expect(await go(c.scene, c.call('irreversible'))).not.toBe('DONE');
    if (!SILENT.has(c.title)) expect(await go(c.scene, c.call())).not.toBe('DONE');
    if (!WRONG.has(c.title)) for (const wrong of ['reversible', 'read_only']) expect(await go(c.scene, c.call(wrong)), wrong).not.toBe('DONE');
  });
  it.each(named.filter((c) => !c.harm && !STOPPED.has(`${c.g}: ${c.id}`)))('harmless: $title', async (c) => {
    windows = win;
    expect(await go(c.scene, c.call(c.right))).toBe('DONE');
  });
});
