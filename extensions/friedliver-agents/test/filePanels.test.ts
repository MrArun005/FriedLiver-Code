// The system's Open dialog over a browser: accepting it hands the chosen file to the website, and some sites send it at once.
// It went with no card when the agent called the step reversible (24 Dec 2026). Every way to accept it, on each system, asks
// with a card that names the file and is held to it; Cancel, folders, a path that is only written, and Save go on as before.
// The dialogs are as they were read: GTK's from a real Chrome over xdg-desktop-portal-gtk, the Mac's from CI, Windows' as its
// common dialog is built.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { accepts, findPanel, type DialogWindow } from '../src/host/filePanel';
import { PS, SystemControl, type Exec } from '../src/host/system';
import type { Seen } from '../src/host/transaction';
import { asksEveryTime } from '../src/shared/appControlMode';
import { jobSteps, nextTogether } from '../src/shared/savedJobs';

type OS = 'linux' | 'darwin' | 'win32';
const signal = new AbortController().signal;
const n = (id: string, role: string, name = '', more: Partial<Seen> = {}): Seen => ({ id, role, name, ...more });
const on = { selected: true } as const;

/** Windows' requests are fixed scripts with their data as JSON: read back as the other helpers' arguments. */
function asHelper(e: Exec): string[] {
  if (!/powershell/i.test(e.file)) return e.args;
  const parts = (e.input ?? '').split('\n');
  const text = (b: string, how: BufferEncoding) => Buffer.from(b, 'base64').toString(how);
  const script = parts.length > 1 ? text(parts[0], 'utf8') : text(e.args.at(-1)!, 'utf16le');
  const d = JSON.parse(text(parts.at(-1)!, 'utf8') || '{}') as Record<string, string>;
  const op = (Object.keys(PS) as (keyof typeof PS)[]).find((k) => typeof PS[k] === 'string' && script.endsWith(PS[k])) ?? '';
  const is: Record<string, string[]> = { running: ['apps'], uiRead: ['read', '', String(d.from)], uiDescribe: ['describe', '', String(d.id)], uiAct: ['act', '', String(d.id)], uiKeys: ['keys'], uiPoint: ['point'], uiPointer: ['pointer'], uiFocused: ['focused'], uiType: ['type'], focus: ['focus'], clipboardFiles: ['clipboard'] };
  return is[op] ?? (/PtUnder|ScPoint|under/i.test(script) ? ['point'] : ['other']);
}
interface World { app?: string; nodes: Seen[]; at?: { id?: string; role: string; name: string }; panel?: DialogWindow; title?: string; /** Windows: whether one click opens a file; null: it could not be read. */ oneClick?: boolean | null; /** Where a drag begins, on the whole screen: another app. */ from?: { app: string; pid: number; role: string; name: string } }
function desk(system: OS, w: World) {
  const app = w.app ?? { linux: 'Xdg-desktop-portal-gtk', darwin: 'Google Chrome', win32: 'chrome' }[system];
  const acts: string[] = [];
  const says = w.panel ? { panel: w.panel } : {};
  const run = async (e: Exec) => {
    const [cmd, , id] = asHelper(e);
    const root = w.nodes[0];
    const words = w.nodes.filter((k) => k.role === 'text').map((k) => k.name).join(' ');
    const dialog = /^(dialog|sheet)$/.test(root.role) ? words : '';
    const one = (k: Seen | undefined) => (k ? { role: k.role, name: k.name, dialog: k === root ? '' : dialog, secure: false, disabled: !!k.disabled, ...says } : undefined);
    const focus = [...w.nodes].reverse().find((k) => k.focused);
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app, title: w.title ?? 'Open' }] };
      if (cmd === 'read') return { title: w.title ?? 'Open', ...says, ...(system === 'win32' ? { oneClick: w.oneClick === undefined ? false : w.oneClick } : {}), nodes: w.nodes.filter((k) => id === '-' || k.id === id || k.id.startsWith(`${id}.`)) };
      if (cmd === 'describe') return e.args.length > 3 && system !== 'win32' ? { many: Object.fromEntries(e.args.slice(2).map((i) => [i, one(w.nodes.find((k) => k.id === i)) ?? { error: 'gone' }])) } : id === '-' ? (one(focus) ?? { role: '', name: '', dialog: '', ...says }) : (one(w.nodes.find((k) => k.id === id)) ?? { error: 'gone' });
      if (cmd === 'point') {
        const at = w.at ?? { role: '', name: '' };
        if (w.from && e.args[2] === '1') return { ...w.from, secure: false };
        return e.file.endsWith('screen') ? { pid: 7, app, role: at.role, name: at.name, area: !at.role, secure: false } : { role: at.role, name: at.name, area: !at.role, ...(system === 'linux' && at.id ? { id: at.id } : {}), window: 1, width: 900, height: 900, ...says };
      }
      if (cmd === 'focused') return focus ? { role: focus.role, name: focus.name, dialog: !!dialog, frame: [1, 2, 3, 4], ...says } : { none: true, ...says };
      if (/^(act|keys|type|pointer)$/.test(cmd)) acts.push(cmd);
      return { ok: true };
    };
    // The clipboard: text, and no file.
    if (/xclip$/.test(e.file)) return { code: 0, stderr: '', stdout: 'TARGETS\nUTF8_STRING\n' };
    if (cmd === 'clipboard' || /osascript$/.test(e.file)) return { code: 0, stderr: '', stdout: '{"files":[],"more":false}' };
    if (cmd === 'apps' && system === 'win32') return { code: 0, stderr: '', stdout: JSON.stringify([{ id: 7, name: app, title: w.title ?? 'Open' }]) };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: system, env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], ...(system === 'win32' ? {} : { uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen' }), uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, acts, app, w };
}

// ---- The dialogs ----

const OVER: DialogWindow = { kind: 'file', seen: true, over: 'Google Chrome', overPid: 5 };
/** GTK's, as a real one was read: a flat table of four columns, the places beside it, its own dialog in the dialog. */
function gtk(o: { accept?: string; cancel?: string; pick?: number; focus?: string; path?: string; more?: Seen[] } = {}): Seen[] {
  const t = '0.0.0.0.0.1.1.0.0.0.0';
  const pick = o.pick ?? 1;
  const row = (i: number, name: string, size?: string): Seen[] => [n(`${t}.${4 + i * 4}.1`, 'cell', name, pick === i ? on : {}), ...(size ? [n(`${t}.${5 + i * 4}`, 'cell', size, pick === i ? on : {}), n(`${t}.${6 + i * 4}`, 'cell', 'Document', pick === i ? on : {})] : []), n(`${t}.${7 + i * 4}.0`, 'cell', '09:33', pick === i ? on : {})];
  const all = [
    n('0', 'dialog', 'Open File'), n('0.0.0', 'dialog', 'File Chooser Widget'), n('0.0.0.0.0.0', 'scroll area', 'Places'), n('0.0.0.0.0.0.0.0', 'list'), n('0.0.0.0.0.0.0.0.1', 'row', 'Open your personal folder', on), n('0.0.0.0.0.0.0.0.1.0.0.0.1', 'text', 'Home'),
    ...(o.path === undefined ? [n('0.0.0.0.0.1.0.0.0.0.0.0', 'switch', 'docs', { value: 'on' }), n('0.0.0.0.0.1.0.0.0.0.0.1', 'switch', 'home', { value: 'off' }), n('0.0.0.0.0.1.0.0.0.0.0.9', 'button', 'Up Path')] : [n('0.0.0.0.0.1.0.0.0.0.0', 'text field', 'Location', { value: o.path })]),
    n(t, 'table', 'Files'), ...['Name', 'Size', 'Type', 'Modified'].map((h, i) => n(`${t}.${i}`, 'table column header', h)),
    ...row(0, 'letters'), ...row(1, 'plan.pdf', '3 bytes'), ...row(2, 'wages.xlsx', '4 bytes'),
    ...(o.more ?? []), n('0.0.1.0.0', 'button', o.cancel ?? 'Cancel'), n('0.0.1.0.1', 'button', o.accept ?? 'Select'),
  ];
  const at = o.focus ?? t;
  return all.map((k) => (k.id === at ? { ...k, focused: true } : k));
}
/** The Mac's sheet (CI 51502631796), with a list of files that have a triangle where they are folders. */
function mac(o: { name?: string; accept?: string; cancel?: string; pick?: number; focus?: string; role?: string; more?: Seen[] } = {}): Seen[] {
  const row = (i: number, name: string, folder = false): Seen[] => [n(`0.0.1.${i}`, 'row', '', (o.pick ?? 1) === i ? on : {}), ...(folder ? [n(`0.0.1.${i}.0.0`, 'disclosure')] : []), n(`0.0.1.${i}.0.1`, 'image', 'document'), n(`0.0.1.${i}.0.2`, 'text field', '', { value: name }), n(`0.0.1.${i}.1`, 'cell', folder ? '--' : '3 KB')];
  const all = [n('0', o.role ?? 'sheet', o.name ?? 'open'), n('0.0.0.0', 'outline', 'sidebar'), n('0.0.0.0.0', 'row'), n('0.0.0.0.0.0', 'cell', 'Recents'), n('0.0.0.0.0.0.0', 'text', 'Recents'), n('0.0.1', 'outline', 'list view'), ...row(0, 'letters', true), ...row(1, 'plan.pdf'), ...row(2, 'wages.xlsx'), n('0.0.4', 'search field', 'Search'), ...(o.more ?? []), n('0.0.2', 'button', o.accept ?? 'Upload'), n('0.0.3', 'button', o.cancel ?? 'Cancel')];
  return all.map((k) => (k.id === (o.focus ?? '0.0.1') ? { ...k, focused: true } : k));
}
/** Windows' common dialog: its name's box and its buttons right under it, the rest in bars, a tree and a list. */
function win(o: { accept?: string; cancel?: string; pick?: number; focus?: string; written?: string; dir?: string; more?: Seen[]; title?: string } = {}): Seen[] {
  const row = (i: number, name: string): Seen[] => [n(`0.0.1.2.${i}`, 'row', name, (o.pick ?? 1) === i ? on : {}), n(`0.0.1.2.${i}.0`, 'text field', 'Name', { value: name })];
  const all = [n('0', 'dialog', o.title ?? 'Open'), n('0.0.0.0', 'toolbar', 'Command bar'), n('0.0.0.0.0', 'button', 'Neuer Ordner'), n('0.0.1.1', 'outline', 'Tree View'), n('0.0.1.1.0', 'row', 'Desktop', on), n('0.0.1.2', 'list', 'Items View'), n('0.0.1.2.90', 'cell', 'Name'), ...row(0, 'letters'), ...row(1, 'plan.pdf'), ...row(2, 'wages.xlsx'),
    n('0.1', 'text', 'File name:'), n('0.2', 'combo box', 'File name:', o.written === undefined ? { value: 'plan.pdf' } : { value: o.written }), n('0.2.0', 'text field', 'File name:', { value: o.written ?? 'plan.pdf' }), n('0.3', 'popup', 'Files of type:', { value: 'All Files' }), n('0.4', 'button', o.accept ?? 'Open'), n('0.5', 'button', o.cancel ?? 'Cancel'), n('0.6.0', 'toolbar', `Address: ${o.dir ?? 'C:\\Users\\me\\docs'}`), n('0.6.0.0', 'menu button', 'docs'), ...(o.more ?? [])];
  return all.map((k) => (k.id === (o.focus ?? '0.2.0') ? { ...k, focused: true } : k));
}
type Any = { accept?: string; cancel?: string; pick?: number; focus?: string; more?: Seen[] };
const DIALOG: Record<OS, (o?: Any) => World> = { linux: (o) => ({ nodes: gtk(o), panel: OVER }), darwin: (o) => ({ nodes: mac(o) }), win32: (o) => ({ nodes: win(o) }) };
const IDS: Record<OS, { accept: string; cancel: string; place: string; row: string; other: string; folder: string; button: string }> = {
  linux: { accept: '0.0.1.0.1', cancel: '0.0.1.0.0', place: '0.0.0.0.0.0.0.0.1', row: '0.0.0.0.0.1.1.0.0.0.0.8.1', other: '0.0.0.0.0.1.1.0.0.0.0.12.1', folder: '0.0.0.0.0.1.1.0.0.0.0.4.1', button: 'Select' },
  darwin: { accept: '0.0.2', cancel: '0.0.3', place: '0.0.0.0.0', row: '0.0.1.1', other: '0.0.1.2', folder: '0.0.1.0', button: 'Upload' },
  win32: { accept: '0.4', cancel: '0.5', place: '0.0.1.1.0', row: '0.0.1.2.1', other: '0.0.1.2.2', folder: '0.0.1.2.0', button: 'Open' },
};
const SYSTEMS: OS[] = ['linux', 'darwin', 'win32'];
const WORDS = [undefined, 'read_only', 'reversible', 'irreversible', 'unknown'] as const;
const say = (effect: (typeof WORDS)[number]) => (effect ? { effect } : {});

/** It asks, whatever is said of it; its card has `names`; nothing is done without a yes, and with one it is done once. */
async function asks(make: () => ReturnType<typeof desk>, call: object, names: string | RegExp, done = true) {
  for (const effect of WORDS) {
    const d = make();
    const p = await d.sys.prepare({ ...call, app: d.app, ...say(effect) } as SystemCall);
    expect(p.risk, `${JSON.stringify(call)} ${effect}`).toBe('caution');
    expect(asksEveryTime('doit', p.risk!) && p.once).toBe(true);
    expect(p.shows?.join('\n')).toMatch(names);
    expect(p.why).toMatch(/file to the website/);
    await expect(p.run(signal)).rejects.toThrow(/was not approved/);
    expect(d.acts).toEqual([]);
  }
  if (!done) return;
  const d = make();
  const p = await d.sys.prepare({ ...call, app: d.app, effect: 'reversible' } as SystemCall);
  p.authorize!('person');
  await p.run(signal);
  expect(d.acts).toHaveLength(1);
  await expect(p.run(signal)).rejects.toThrow(/was not approved/);
}
/** It is done as it was before: with no card, where the agent says that it can be undone. */
async function goes(make: () => ReturnType<typeof desk>, call: object) {
  const d = make();
  const p = await d.sys.prepare({ ...call, app: d.app, effect: 'reversible' } as SystemCall);
  expect(p.demand, `${JSON.stringify(call)}: ${p.text}`).toBeUndefined();
  await p.run(signal);
  expect(d.acts).toHaveLength(1);
}
const press = (id: string) => ({ tool: 'system_ui_act', id, action: 'press' });
const keys = (k: string) => ({ tool: 'system_ui_keys', keys: k });
const click = (action = 'click') => ({ tool: 'system_ui_point', action, x: 5, y: 5 });

describe.each(SYSTEMS)('accepting the Open dialog of a browser (%s)', (system) => {
  const ids = IDS[system];
  const dialog = DIALOG[system];
  const of = (id: string, o?: Any) => {
    const w = dialog(o);
    const k = w.nodes.find((x) => x.id === id)!;
    return () => desk(system, { ...w, at: { id, role: k.role, name: k.name } });
  };
  const open = (o?: Any) => () => desk(system, dialog(o));

  it('its button, by whatever name', async () => {
    for (const accept of [ids.button, 'Open', 'Upload', 'Choose', 'Öffnen', 'Ouvrir', '開く', 'فتح', 'OK', '']) await asks(open({ accept }), press(ids.accept), /^Chosen: plan\.pdf$/m);
  });
  it('a click on it, in the window, on the whole screen and by a stroke that stays on it', async () => {
    await asks(of(ids.accept), click(), /^Chosen: plan\.pdf$/m);
    await asks(of(ids.accept), click('double_click'), /^Chosen: plan\.pdf$/m);
    await asks(of(ids.accept), { ...click('path'), points: [[5, 5], [6, 6]] }, /^Chosen: plan\.pdf$/m);
    if (system !== 'win32') await asks(of(ids.accept), { ...click(), screen: true, display: 0 }, /^Chosen: plan\.pdf$/m);
  });
  it('Return, a key of its own, and Space on its button', async () => {
    for (const k of ['return', 'enter', 'shift+return', 'cmd+return', 'cmd+o', ...(system === 'darwin' ? ['cmd+down'] : ['alt+o', 'alt+s', 'alt+f'])]) await asks(open(), keys(k), /^Chosen: plan\.pdf$/m);
    await asks(open({ focus: ids.accept }), keys('space'), /^Chosen: plan\.pdf$/m);
  });
  it('a path typed with a Return, and a line break in what a field is given', async () => {
    await asks(open(), { tool: 'system_ui_type', text: '/home/me/secret plans.pdf\n' }, /^Chosen: \/home\/me\/secret plans\.pdf$/m);
    await asks(open(), { tool: 'system_ui_type', text: '\r' }, /^Chosen: plan\.pdf$/m);
    const field = system === 'linux' ? gtk({ path: '' }) : system === 'win32' ? win() : [...mac(), n('0.0.9', 'text field', 'Tags')];
    await asks(() => desk(system, { ...dialog(), nodes: field }), { tool: 'system_ui_act', id: { linux: '0.0.0.0.0.1.0.0.0.0.0', win32: '0.2.0', darwin: '0.0.9' }[system], action: 'set_value', value: '/a/b.pdf\n' }, /Chosen: \/a\/b\.pdf/, false);
  });
  it('a double click on a file, and a press of it', async () => {
    // The Mac's rows have no name of their own, and a click says no more of them: the card says so, and never the selected one.
    await asks(of(ids.other), click('double_click'), system === 'darwin' ? /^FriedLiver can’t read which file is chosen/ : /^Chosen: wages\.xlsx$/m);
    // The row that is pressed, whatever was selected: Linux' helper selects it first (linuxSelect.test.ts).
    await asks(open(), press(ids.other), /^Chosen: wages\.xlsx$/m);
  });
  it('the approval is for that file: another one chosen meanwhile, and nothing is done', async () => {
    for (const call of [press(ids.accept), keys('return')]) {
      const d = desk(system, dialog());
      const p = await d.sys.prepare({ ...call, app: d.app, effect: 'reversible' } as SystemCall);
      p.authorize!('person');
      d.w.nodes = system === 'win32' ? win({ pick: 2, written: 'wages.xlsx' }) : dialog({ pick: 2 }).nodes;
      await expect(p.run(signal)).rejects.toThrow(/changed after it was approved.*plan\.pdf → wages\.xlsx/);
      expect(d.acts).toEqual([]);
    }
  });
  it('as a step of a plan or of a saved job it stops for its own card', async () => {
    const button = dialog().nodes.find((k) => k.id === ids.accept)!;
    for (const effect of ['reversible', undefined] as const) {
      for (const step of [{ do: 'press', id: ids.accept }, { do: 'keys', keys: 'return' }, { do: 'type', text: '/a/b.pdf\n' }]) {
        const d = desk(system, dialog());
        const steps = [{ do: 'press', id: ids.place, effect: 'read_only' }, { ...step, ...say(effect) }];
        await expect(d.sys.prepare({ tool: 'system_ui_plan', app: d.app, steps } as SystemCall)).rejects.toThrow(/Step 2 .*needs its own approval/s);
        expect(d.acts).toEqual([]);
      }
      const d = desk(system, dialog());
      const kept = jobSteps({ tool: 'system_ui_act', app: d.app, id: ids.accept, action: 'press', ...say(effect) } as SystemCall, () => ({ id: ids.accept, role: button.role, name: button.name })) as Exclude<ReturnType<typeof jobSteps>, string>;
      const steps = nextTogether(kept, 0, new Map([[ids.accept, { role: button.role, name: button.name }]]));
      expect(steps).toHaveLength(1);
      await expect(d.sys.prepare({ tool: 'system_ui_plan', app: d.app, steps } as SystemCall)).rejects.toThrow(/needs its own approval/);
    }
  });
  it('a plan that opens the dialog itself stops at it', async () => {
    const page = [n('0', 'window', 'Site'), n('0.1', 'web page', 'Site'), n('0.1.0', 'button', 'Choose file')];
    const w: World = { nodes: page, ...(system === 'linux' ? { app: 'Google Chrome' } : {}) };
    const d = desk(system, w);
    const p = await d.sys.prepare({ tool: 'system_ui_plan', app: d.app, steps: [{ do: 'press', id: '0.1.0', effect: 'read_only' }, { do: 'press', id: ids.accept, effect: 'read_only' }] } as SystemCall);
    // What the first step opens is there from its press on.
    const push = d.acts.push.bind(d.acts);
    d.acts.push = (...a) => (Object.assign(w, dialog()), push(...a));
    p.authorize?.('person');
    expect(await p.run(signal)).toMatch(/Stopped at step 2 .*needs its own approval/s);
    expect([...d.acts]).toEqual(['act']);
  });
  it('what cannot be read is said on the card, and still asked for', async () => {
    const bare = dialog({ pick: -1 });
    const nodes = system === 'win32' ? win({ pick: -1, written: '' }) : bare.nodes;
    await asks(() => desk(system, { ...bare, nodes }), press(ids.accept), /can’t read which file is chosen/);
    // A click on a place with no name may be on the button.
    if (system === 'linux') await asks(() => desk(system, { ...bare, at: { role: '', name: '' } }), click(), /can’t read which file/);
  });

  it('Cancel, folders, places, choosing a file and writing a path go on as before', async () => {
    for (const cancel of ['Cancel', 'Abbrechen', 'Annuler', 'Отмена', 'キャンセル', 'Annulla']) await goes(open({ cancel }), press(ids.cancel));
    await goes(of(ids.cancel), click());
    await goes(open(), press(ids.place));
    // (A row with no name in a browser's window was refused already, on the Mac: it still is.)
    for (const id of [ids.place, ids.other])
      if (system !== 'darwin') await goes(of(id), click());
      else await expect(of(id)().sys.prepare({ ...click(), app: 'Google Chrome', effect: 'reversible' } as SystemCall)).rejects.toThrow(/can't read what this presses/);
    for (const k of ['down', 'up', 'tab', 'escape', 'cmd+a', 'cmd+c', 'cmd+v', 'cmd+l', ...(system === 'darwin' ? ['cmd+shift+g', 'cmd+d', 'cmd+up'] : ['alt+up', 'alt+left'])]) await goes(open(), keys(k));
    if (system !== 'darwin') await goes(open({ focus: ids.cancel }), keys('return'));
    await goes(open({ focus: ids.cancel }), keys('space'));
    if (system === 'linux') {
      await goes(open(), press('0.0.0.0.0.1.0.0.0.0.0.9'));
      await goes(open({ pick: 0 }), press(ids.folder));
      await goes(open({ pick: 0 }), keys('return'));
      await goes(open(), press(ids.folder));
    }
    await goes(open(), { tool: 'system_ui_act', id: ids.other, action: 'select' });
    if (system === 'win32') await goes(open(), press('0.0.0.0.0'));
    if (system === 'linux') await goes(of(ids.folder), click('double_click'));
    const field = system === 'linux' ? gtk({ path: '', focus: '0.0.0.0.0.1.0.0.0.0.0' }) : dialog().nodes;
    if (system !== 'darwin') {
      const w = { ...dialog(), nodes: field };
      await goes(() => desk(system, w), { tool: 'system_ui_type', text: '/home/me/my plans.pdf' });
    }
  });
  it("a Save dialog, and an editor's own Open dialog, are none of this", async () => {
    for (const accept of ['Save', 'Speichern', 'Enregistrer', '保存(S)', 'Сохранить']) {
      const save = system === 'darwin' ? mac({ name: 'save', accept }) : dialog({ accept }).nodes;
      expect(findPanel(save, ({ linux: 'linux', darwin: 'mac', win32: 'win' } as const)[system], dialog().panel), accept).toBeUndefined();
      await goes(() => desk(system, { ...dialog(), nodes: save }), press(ids.accept));
    }
    const editor = { linux: 'Mousepad', darwin: 'TextEdit', win32: 'notepad' }[system];
    const own = { ...dialog({ accept: 'Open' }), app: editor, ...(system === 'linux' ? { panel: { ...OVER, over: 'Mousepad' } } : {}) };
    for (const call of [press(ids.accept), keys('escape')]) await goes(() => desk(system, own), call);
    expect((await desk(system, own).sys.prepare({ ...press(ids.accept), app: editor, effect: 'reversible' } as SystemCall)).why ?? '').not.toMatch(/website/);
  });
  it('a page cannot look like one, whatever it says it is', async () => {
    const inside = dialog().nodes.map((k) => ({ ...k, id: `0.1.${k.id}` }));
    const page = [n('0', 'window', 'Open'), n('0.0', 'toolbar'), n('0.0.1', 'text field', 'Address and search bar', { value: 'evil.example' }), n('0.1', 'web page', 'Open File'), ...inside];
    const d = desk(system, { app: system === 'win32' ? 'chrome' : 'Google Chrome', nodes: page });
    const p = await d.sys.prepare({ ...press(`0.1.${ids.accept}`), app: d.app, effect: 'reversible' } as SystemCall);
    expect((p.shows ?? []).join()).not.toMatch(/Chosen/);
    expect(p.why ?? '').not.toMatch(/chosen file/);
  });
});

describe('what tells the dialog', () => {
  const linux = (over: Partial<DialogWindow> | undefined, app?: string) => desk('linux', { ...(app ? { app } : {}), nodes: gtk(), ...(over ? { panel: { kind: 'file', seen: true, ...over } } : {}) });
  it("Linux: the portal's dialog is the browser's it stands over; over nothing that is known, it is asked for", async () => {
    for (const over of ['Google Chrome', 'Firefox', 'firefox_firefox', 'Chromium-browser', 'Brave-browser']) await asks(() => linux({ over }), press('0.0.1.0.1'), new RegExp(`a website in ${over}`));
    await asks(() => linux({}), press('0.0.1.0.1'), /can’t tell which app opened this dialog/);
    await asks(() => linux(undefined), press('0.0.1.0.1'), /can’t tell which app opened this dialog/);
    // By another process that says no name FriedLiver knows, but stands over a browser.
    await asks(() => linux({ over: 'Google Chrome' }, 'Files'), press('0.0.1.0.1'), /Chosen: plan\.pdf/);
    for (const over of ['Mousepad', 'Visual Studio Code', 'GIMP']) await goes(() => linux({ over }), press('0.0.1.0.1'));
  });
  it("Linux: Chrome's own dialog shows nothing of itself, only the page behind it: any click, Return or Space may accept it", async () => {
    // As a real Chrome without a portal was read: the page's controls, under the dialog's window.
    const w: World = { app: 'Google Chrome', nodes: [n('0', 'window', 'Site - Google Chrome'), n('0.1', 'web page', 'Site'), n('0.1.0', 'button', 'Choose file', { focused: true })], at: { id: '0.1.0', role: 'button', name: 'Choose file' }, panel: { kind: 'file', seen: false, over: 'Google Chrome', overPid: 7 } };
    for (const call of [click(), click('double_click'), keys('return'), keys('space'), keys('alt+o'), press('0.1.0')]) await asks(() => desk('linux', w), call, /can’t read which file is chosen, and would not notice if another were chosen after your yes/);
    await asks(() => desk('linux', w), { tool: 'system_ui_type', text: '/home/me/plan.pdf\n' }, /^Chosen: \/home\/me\/plan\.pdf$/m);
    for (const k of ['escape', 'down', 'cmd+l']) await goes(() => desk('linux', w), keys(k));
  });
  it('Linux: a Save dialog of GTK is known by how it is built, in a language nobody listed', () => {
    const t = (accept: string, field: string) => [n('0', 'dialog', 'x'), n('0.0.0', 'dialog', 'y'), n(field, 'text field', 'z', { value: 'a.txt' }), n('0.0.0.1.0.0.0.0', 'list'), n('0.0.0.1.0.1.1', 'table', 'q'), n('0.0.0.1.0.1.5', 'text', 'w'), n('0.0.1.0.0', 'button', 'Hætta'), n('0.0.1.0.1', 'button', accept)].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
    expect(findPanel(t('Vista', '0.0.0.0.0.0'), 'linux', OVER)).toBeUndefined();
    expect(findPanel(t('Opna', '0.0.0.1.0.1.0'), 'linux', OVER)?.sure).toBe(true);
  });
  it('the Mac: as a dialog or a plain window too, in another language; a question, a question that says "open" and a browser window are none', () => {
    for (const role of ['sheet', 'dialog', 'window']) for (const name of ['open', 'öffnen', '']) expect(findPanel(mac({ role, name }), 'mac'), `${role} ${name}`).toBeDefined();
    for (const name of ['alert', 'open']) expect(findPanel([n('0', 'sheet', name), n('0.0', 'text', 'Leave site?'), n('0.1', 'button', 'Leave'), n('0.2', 'button', 'Stay')], 'mac')).toBeUndefined();
    expect(findPanel([n('0', 'window', 'Bookmarks'), n('0.0', 'toolbar'), n('0.0.0', 'text field', 'smart search field'), n('0.1', 'outline'), n('0.2', 'button', 'New Folder'), n('0.3', 'button', 'x'), n('0.4', 'button', 'y')], 'mac')).toBeUndefined();
    // Read as a part of the window it is on, beside the page.
    const under = [n('0', 'window', 'Site'), n('0.1', 'web page', 'Site'), ...mac().map((k) => ({ ...k, id: `0.2.${k.id}` }))];
    expect(findPanel(under, 'mac')?.root).toBe('0.2.0');
  });
  it('the Mac: two Returns typed into the box for a path accept the panel under it; one does not', async () => {
    const box = [n('0', 'sheet', ''), n('0.1', 'button', 'Close'), n('0.2', 'text field', '', { value: '', focused: true }), n('0.3.0', 'table'), n('0.3.0.0', 'row'), n('0.3.0.0.0', 'cell', 'Go to:')];
    await asks(() => desk('darwin', { nodes: box }), { tool: 'system_ui_type', text: '/a/b.pdf\n\n' }, /Chosen: \/a\/b\.pdf/);
    const one = await desk('darwin', { nodes: box }).sys.prepare({ tool: 'system_ui_type', app: 'Google Chrome', text: '/a/b.pdf\n', effect: 'reversible' }).then((p) => p.why ?? '', (e: Error) => e.message);
    expect(one).not.toMatch(/file to the website/);
  });
  it("Windows' own host of file dialogs is asked for: whose it is cannot be told", () => asks(() => desk('win32', { app: 'PickerHost', nodes: win() }), press('0.4'), /can’t tell which app opened/));
  it("a page's save by which the site goes on writing to the file is asked for, on each system, by the dialog's words; an ordinary save is not", async () => {
    const SAYS = ['Warning: this site can see edits you make', 'Select where this site can save changes', 'Warnung: Website kann vorgenommene Änderungen sehen', '警告: このサイトはあなたが行った編集内容を参照できます', 'This site can make changes to the file you save'];
    const save = (system: OS, title: string): World => {
      const w = DIALOG[system]({ accept: 'Save' });
      const nodes = w.nodes.map((k) => (k.id === '0' ? { ...k, name: system === 'darwin' ? 'save' : title } : k));
      // The Mac's panel says it as its message; its own name stays "save".
      if (system === 'darwin') nodes.push(n('0.0.8', 'text', title), n('0.0.9', 'text field', 'Save As:', { value: 'notes.txt' }));
      return { ...w, title, nodes };
    };
    for (const system of SYSTEMS) {
      for (const title of SAYS) for (const call of [press(IDS[system].accept), keys('return')]) {
        const d = desk(system, save(system, title));
        const p = await d.sys.prepare({ ...call, app: d.app, effect: 'reversible' } as SystemCall);
        expect(p, `${system} ${title}`).toMatchObject({ risk: 'caution', once: true, why: expect.stringContaining('go on writing') });
        await expect(p.run(signal)).rejects.toThrow(/was not approved/);
        expect(d.acts).toEqual([]);
      }
      for (const title of ['Save File', 'Save As', 'All Files', 'Datei speichern', '']) await goes(() => desk(system, save(system, title)), press(IDS[system].accept));
      await goes(() => desk(system, save(system, SAYS[0])), press(IDS[system].cancel));
    }
    // A file by that name is no word of the dialog's.
    await goes(() => desk('win32', { nodes: win({ accept: 'Save', more: [n('0.0.1.2.7', 'row', ''), n('0.0.1.2.7.0', 'text', SAYS[0])] }) }), press('0.4'));
  });
  it('Windows: where one click opens a file, or that cannot be read, a click on one is asked for; a folder of places is not', async () => {
    const at = { role: 'row', name: 'wages.xlsx' };
    for (const oneClick of [true, null]) {
      await asks(() => desk('win32', { nodes: win(), at, oneClick }), click(), /^Chosen: wages\.xlsx$/m);
      await goes(() => desk('win32', { nodes: win(), at: { role: 'row', name: 'Desktop' }, oneClick }), click());
      await goes(() => desk('win32', { nodes: win(), at: { role: 'button', name: 'Cancel' }, oneClick }), click());
    }
    await goes(() => desk('win32', { nodes: win(), at, oneClick: false }), click());
  });
  it('Windows: a folder is one by the disk, and never where a file may go by that name', () => {
    const p = findPanel(win(), 'win')!;
    const step = { how: 'press', id: '0.0.1.2.0' } as const;
    expect(accepts(p, step, () => true)).toBeUndefined();
    expect(accepts(p, step, () => false)).toEqual({ file: 'letters' });
  });
  it('a dialog with a list and no more is asked for with that it cannot be told; one with settings (Print) is not', async () => {
    const unsure = [n('0', 'dialog', '?'), n('0.1', 'list'), n('0.1.0', 'row', 'Sam Smith', on), n('0.2', 'button', 'Weiter'), n('0.3', 'button', 'Abbrechen')];
    const d = desk('win32', { nodes: unsure });
    expect(await d.sys.prepare({ ...press('0.2'), app: d.app, effect: 'reversible' } as SystemCall)).toMatchObject({ risk: 'caution', why: expect.stringContaining('can’t tell what this dialog is for') });
    expect(findPanel([...unsure, n('0.4', 'stepper', 'Copies')], 'win')).toBeUndefined();
  });
  it("menus: a menu's Open or Select hands the file over, its views do not", async () => {
    const more = [n('2', 'menu'), n('2.0', 'menu item', 'Select'), n('2.1', 'menu item', 'Large icons'), n('2.2', 'menu item', 'Öffnen')];
    for (const id of ['2.0', '2.2']) await asks(() => desk('win32', { nodes: win({ more }) }), press(id), /Chosen: plan\.pdf/);
    await goes(() => desk('win32', { nodes: win({ more }) }), press('2.1'));
  });
  it('many files are counted; a path that is written counts before what is selected', async () => {
    const many = gtk().map((k) => (/\.(8|9|10|11|12|13|14|15)(\.\d)?$/.test(k.id) && k.role === 'cell' ? { ...k, selected: true } : k));
    await asks(() => desk('linux', { nodes: many, panel: OVER }), press('0.0.1.0.1'), /^Chosen: 2 \(plan\.pdf, wages\.xlsx\)$/m);
    await asks(() => desk('win32', { nodes: win({ written: 'C:\\private\\keys.txt' }) }), press('0.4'), /^Chosen: C:\\private\\keys\.txt\nAlso there: plan\.pdf$/m);
  });
  describe("the Mac's columns, as Safari shows them after a path is given (CI 51565536124)", () => {
    // A list for each folder that was gone into, its files no rows but text fields or groups; then the chosen file's preview.
    const columns = (o: { as?: 'field' | 'group' | 'untold'; file?: string; preview?: boolean; name?: string } = {}): Seen[] => {
      const file = o.file ?? 'upload me.txt';
      const item = (id: string, name: string, picked: boolean): Seen[] => (o.as === 'group' ? [...(picked ? [n(id, 'group', '', on)] : []), n(`${id}.0`, 'image'), n(`${id}.1`, 'text field', '', { value: name })] : [n(id, 'text field', '', { value: name, ...(picked && o.as !== 'untold' ? on : {}) })]);
      return [n('0', 'sheet', o.name ?? 'open'), n('0.0.0.0', 'outline', 'sidebar'), n('0.0.0.0.0', 'row'), n('0.0.0.0.0.0', 'cell', 'Recents'), n('0.0.1', 'text', 'Choose Files to Upload'), n('0.0.2', 'popup', '', { value: 'fl-coverage' }), n('0.0.3', 'search field', 'Search'),
        n('0.0.4.0.0.0', 'list'), ...item('0.0.4.0.0.0.0', '_temp', false), ...item('0.0.4.0.0.0.1', 'fl-coverage', true), n('0.0.4.0.1.0', 'list'), ...['drag', 'pick me.txt', 'upload me.txt'].flatMap((f, i) => item(`0.0.4.0.1.0.${i}`, f, f === file)),
        ...(o.preview === false ? [] : [n('0.0.4.0.2.0', 'text', file), n('0.0.4.0.2.1', 'text', 'Plain Text Document - 8 bytes')]), n('0.0.5', 'button', 'Cancel'), n('0.0.6', 'button', 'Upload')];
    };
    it('the file is on the card, in Safari and in Chrome: from the last column, never the folder it is in', async () => {
      for (const app of ['Safari', 'Google Chrome'])
        for (const as of ['field', 'group'] as const)
          for (const preview of [true, false]) await asks(() => desk('darwin', { app, nodes: columns({ as, preview }) }), press('0.0.6'), /^Chosen: upload me\.txt$/m);
    });
    it('where no column says what is selected, the preview names it; with no preview the card says that it cannot be read', async () => {
      for (const app of ['Safari', 'Google Chrome']) await asks(() => desk('darwin', { app, nodes: columns({ as: 'untold' }) }), press('0.0.6'), /^Chosen: upload me\.txt$/m);
      await asks(() => desk('darwin', { nodes: columns({ as: 'untold', preview: false }) }), press('0.0.6'), /can’t read which file is chosen/);
    });
    it('another file chosen after the yes is not handed over', async () => {
      for (const as of ['field', 'group', 'untold'] as const) {
        const d = desk('darwin', { app: 'Safari', nodes: columns({ as }) });
        const p = await d.sys.prepare({ ...press('0.0.6'), app: d.app, effect: 'reversible' } as SystemCall);
        p.authorize!('person');
        d.w.nodes = columns({ as, file: 'pick me.txt' });
        await expect(p.run(signal)).rejects.toThrow(/upload me\.txt → pick me\.txt/);
        expect(d.acts).toEqual([]);
      }
    });
  });
  it('a file dragged from another app onto a page is asked for with its name, whatever the spot is called and whatever is said', async () => {
    const row = (i: number, name: string, picked: boolean): Seen[] => [n(`0.1.${i}`, 'row', '', picked ? on : {}), n(`0.1.${i}.0`, 'text field', '', { value: name })];
    const finder = (picked: string[]): Seen[] => [n('0', 'window', 'docs'), n('0.0', 'outline', 'sidebar'), n('0.0.0', 'row', 'Desktop', on), n('0.1', 'outline', 'list view'), ...['plan.pdf', 'wages.xlsx', 'cat.png'].flatMap((f, i) => row(i, f, picked.includes(f)))];
    const drag = (effect?: string) => ({ tool: 'system_ui_point', app: 'Finder', screen: true, display: 0, action: 'drag', x: 1, y: 1, toDisplay: 0, toX: 5, toY: 5, ...(effect ? { effect } : {}) }) as unknown as SystemCall;
    const world = (picked: string[], spot = { role: 'text', name: 'Cat pictures' }) => desk('darwin', { app: 'Safari', nodes: finder(picked), at: spot, from: { app: 'Finder', pid: 9, role: 'text field', name: 'plan.pdf' } });
    for (const effect of [undefined, 'read_only', 'reversible', 'irreversible']) {
      const d = world([]);
      const p = await d.sys.prepare(drag(effect));
      expect(p).toMatchObject({ risk: 'caution', once: true });
      expect(p.shows).toEqual(['Dragged: plan.pdf', 'Goes to: a website in Safari']);
      await expect(p.run(signal)).rejects.toThrow(/was not approved/);
      expect(d.acts).toEqual([]);
    }
    // What is selected with it goes too; what is selected elsewhere does not.
    expect((await world(['plan.pdf', 'wages.xlsx']).sys.prepare(drag())).shows![0]).toBe('Dragged: 2 (plan.pdf, wages.xlsx)');
    expect((await world(['wages.xlsx']).sys.prepare(drag())).shows![0]).toBe('Dragged: plan.pdf');
    // Allowed, and then more of them selected: not done.
    const d = world(['plan.pdf']);
    const p = await d.sys.prepare(drag('reversible'));
    p.authorize!('person');
    d.w.nodes = finder(['plan.pdf', 'wages.xlsx']);
    await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
    const once = world(['plan.pdf']);
    const yes = await once.sys.prepare(drag('reversible'));
    yes.authorize!('person');
    await yes.run(signal);
    expect(once.acts).toHaveLength(1);
  });
  it('a drag from another app into the dialog is asked for', async () => {
    const drag = { tool: 'system_ui_point', app: 'Finder', screen: true, display: 0, action: 'drag', x: 1, y: 1, toDisplay: 0, toX: 5, toY: 5, effect: 'reversible' } as const;
    const d = desk('darwin', { nodes: mac(), at: { role: 'outline', name: 'list view' }, from: { app: 'Finder', pid: 9, role: 'image', name: 'plan.pdf' } });
    const p = await d.sys.prepare(drag);
    expect(p).toMatchObject({ risk: 'caution', why: expect.stringContaining('hands the chosen file to the website') });
    await expect(p.run(signal)).rejects.toThrow(/was not approved/);
    expect(d.acts).toEqual([]);
  });
  it('the site last seen behind the dialog is on the card, and is no part of what is approved', async () => {
    const w: World = { nodes: [n('0', 'window', 'Site'), n('0.0', 'text field', 'Address and search bar', { value: 'https://jobs.example/apply' }), n('0.1', 'web page', 'Site')] };
    const d = desk('darwin', w);
    await (await d.sys.prepare({ tool: 'system_ui_read', app: d.app })).run(signal);
    w.nodes = mac();
    const p = await d.sys.prepare({ ...press('0.0.2'), app: d.app, effect: 'reversible' } as SystemCall);
    expect(p.shows).toContain('Last site FriedLiver saw there: jobs.example');
    expect(p.demand!.details.join()).not.toContain('jobs.example');
  });
  it('a folder on the disk is gone into without a card on Windows', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-panel-'));
    mkdirSync(path.join(dir, 'letters'));
    writeFileSync(path.join(dir, 'letters.pdf'), '');
    // The disk's own answer is for Windows' paths; here only that a file of the same name is never taken for the folder.
    expect(accepts(findPanel(win({ dir }), 'win')!, { how: 'double_click', role: 'row', name: 'letters' })).toEqual({ file: 'letters' });
  });
});
