// Where FriedLiver's own evidence shows that a step loses nothing (shared/kept.ts), no card; every part of it missing, one.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { isFileType, isFindReplace, keptLine, offersTypes, opensFindReplace, savesFile } from '../src/shared/kept';

type Node = { id: string; role: string; name: string; value?: string; focused?: boolean; oneLine?: boolean };
const signal = new AbortController().signal;
const field = (o: Partial<Node> = {}): Node => ({ id: '0.1', role: 'text field', name: 'Width', value: '300', focused: true, oneLine: true, ...o });

describe('the words of one line, kept', () => {
  it('are known where the system says it is one line and it was read whole', () => {
    expect(keptLine([{ id: '0', role: 'window', name: 'W', focused: true }, field()])).toEqual({ id: '0.1', role: 'text field', name: 'Width', value: '300' });
    expect(keptLine([field({ role: 'stepper' })])).toMatchObject({ value: '300' });
  });
  it.each([
    ['its kind says one line, the system does not', { oneLine: undefined }],
    ['a document', { role: 'text area' }],
    ['a paragraph', { role: 'text' }],
    ['a value that was not read', { value: undefined }],
    ['a value cut short', { value: `${'x'.repeat(299)}…` }],
    ['a value too long to be whole', { value: 'x'.repeat(300) }],
    ['several lines', { value: 'milk\neggs' }],
    ['a password', { name: 'Password' }],
    ['a code', { name: 'One-time code' }],
    ['no keyboard', { focused: false }],
  ])('are not: %s', (_why, o) => expect(keptLine([field(o as Partial<Node>)])).toBeUndefined());
  it('are not in a page, nor where two fields have the keyboard', () => {
    expect(keptLine([{ id: '0', role: 'web page', name: 'Notes' }, field()])).toBeUndefined();
    expect(keptLine([field(), field({ id: '0.2', role: 'text area', name: 'Body' })])).toBeUndefined();
  });
});

describe('a kind of file', () => {
  it.each(['Rich Text Format (.rtf)', 'AbiWord (.abw, .zabw, abw.gz)', 'Web page (*.html; *.htm)', 'Text CSV (.csv)'])('%s', (n) => expect(isFileType(n)).toBe(true));
  it.each(['Format', 'Format disk', 'Delete everything (.txt)', 'Replace all (.csv)', 'Send to all (.rtf)', 'Erase (now)', 'Shell script (.sh)', 'Program (*.exe)', 'Rich Text Format (.rtf) and delete the rest', 'Format (C:)', '(.rtf)', ''])('not: %s', (n) => expect(isFileType(n)).toBe(false));
  it('in a list of nothing else', () => {
    const items = (...names: string[]) => names.map((name, i) => ({ id: `0.${i}`, role: 'menu item', name }));
    const rtf = 'Rich Text Format (.rtf)';
    expect(offersTypes(items('Automatically Detected', rtf, 'Text (.txt)'), rtf)).toBe(true);
    expect(offersTypes(items(rtf, 'Text (.txt)', 'Delete'), rtf)).toBe(false);
    expect(offersTypes(items(rtf), rtf)).toBe(false);
    expect(offersTypes(items('PDF (.pdf)', 'Text (.txt)'), rtf)).toBe(false);
    expect(offersTypes([...items(rtf, 'Text (.txt)'), { id: '1', role: 'menu', name: 'File' }], rtf)).toBe(false);
  });
  it('of a dialog that has a box for a name and a button that saves', () => {
    const box = { id: '0.0', role: 'text field', name: 'Name:' };
    expect(savesFile([box, { id: '0.1', role: 'button', name: 'Save' }])).toBe(true);
    expect(savesFile([box, { id: '0.1', role: 'button', name: 'Send' }])).toBe(false);
    expect(savesFile([{ id: '0.1', role: 'button', name: 'Save' }])).toBe(false);
  });
});

/** An app as the Linux helper tells of it. `nodes` is its window; `typed` and `acts` what was really done. */
function desk(start: Node[], o: { app?: string; path?: string; dialog?: string; onAct?: (id: string) => void; saysNo?: boolean } = {}) {
  const state = { nodes: start, typed: [] as string[], acts: [] as string[][], readFails: false, truncated: false };
  const app = o.app ?? 'Drawing';
  const is = (n: Node | undefined) => (n ? { trusted: true, role: n.role, name: n.name, secure: false, disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: o.dialog ?? '', default: '' } : { trusted: true, error: 'gone' });
  const sys = new SystemControl({
    platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiSettleMs: 0, uiHelper: '/ui', appControl: () => 'doit', processStart: () => '1',
    run: async (e: Exec): Promise<ExecResult> => {
      const [cmd, , id] = e.args;
      const held = state.nodes.find((n) => n.focused && !/window|dialog/.test(n.role));
      const answer = (): object => {
        if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: o.path ?? '/usr/bin/drawing' }], windows: [{ id: 50, app, pid: 7, title: app }] };
        if (cmd === 'read') return state.readFails ? { trusted: true, error: 'gone' } : { trusted: true, title: app, window: '50', windows: ['50'], nodes: id === '-' ? state.nodes : state.nodes.filter((n) => n.id === id), truncated: state.truncated };
        if (cmd === 'focused') return held ? { trusted: true, role: held.role, name: held.name, secure: false } : { trusted: true, none: true };
        if (cmd === 'describe') return is(id === '-' ? held : state.nodes.find((n) => n.id === id));
        if (cmd === 'type') {
          state.typed.push(e.input ?? '');
          if (held) held.value = e.input;
        }
        if (cmd === 'act') {
          state.acts.push(e.args.slice(2, 4));
          if (e.args[3] === 'set') state.nodes.find((n) => n.id === id)!.value = e.input;
          o.onAct?.(id);
        }
        return { trusted: true, ok: true };
      };
      return { code: 0, stdout: `${JSON.stringify(answer())}\n`, stderr: '' };
    },
  });
  const all = async () => {
    await (await sys.prepare({ tool: 'system_ui_read', app })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_keys', app, keys: 'ctrl+a', effect: 'reversible' })).run(signal);
  };
  const type = (text = '600') => sys.prepare({ tool: 'system_ui_type', app, text, effect: 'reversible' });
  return { sys, state, all, type, app };
}

describe('select all, then typing', () => {
  it('over a field of one line that was read whole asks nothing, and is taken back whole', async () => {
    const d = desk([field()]);
    await d.all();
    const p = await d.type();
    expect(p.overwrite).toBeUndefined();
    await p.run(signal);
    expect(d.state.typed).toEqual(['600']);
    expect(d.sys.undoable()).toMatchObject({ kind: 'value' });
    await d.sys.undo(signal);
    expect(d.state.nodes[0].value).toBe('300');
  });

  it.each([
    ['a document', [field({ role: 'text area', name: '', value: 'my list' })], {}],
    ['a field the system does not call one line', [field({ oneLine: undefined })], {}],
    ['a value cut short', [field({ value: `${'x'.repeat(299)}…` })], {}],
    ['a page', [{ id: '0', role: 'web page', name: 'Notes' }, field()], {}],
    ['a browser', [field()], { app: 'Google Chrome', path: '/opt/google/chrome/chrome' }],
    ['an app for messages', [field()], { app: 'Slack' }],
  ] as [string, Node[], object][])('over %s still asks', async (_why, nodes, o) => {
    const d = desk([...nodes, { id: '0.9', role: 'text area', name: '', value: 'my words' }], o);
    await d.all();
    expect((await d.type()).overwrite).toBe(true);
  });

  it('that ends with Return asks as before', async () => {
    const d = desk([field(), { id: '0.9', role: 'text area', name: '', value: 'my words' }]);
    await d.all();
    expect((await d.type('600\n')).overwrite).toBe(true);
  });

  it('asks where the window cannot be read, and types nothing where the field changed since', async () => {
    const d = desk([field(), { id: '0.9', role: 'text area', name: '', value: 'my words' }]);
    await d.all();
    const p = await d.type();
    d.state.nodes[0].value = '450';
    await expect(p.run(signal)).rejects.toThrow(/changed since it was read. Nothing was typed/);
    d.state.nodes = [field({ focused: false }), { id: '0.9', role: 'text area', name: '', value: 'my words', focused: true }];
    await expect(p.run(signal)).rejects.toThrow(/Nothing was typed/);
    expect(d.state.typed).toEqual([]);
  });

  it('keeps every other reason to ask: a field whose dialog says it counts at once', async () => {
    const d = desk([field({ name: 'Delete backups older than (days)' })], { dialog: 'Old backups are deleted permanently as you type. Delete backups older than (days)' });
    await d.all();
    expect((await d.type('1')).risk).toBe('caution');
  });
});

describe('the list of file types of a dialog that saves', () => {
  const RTF = 'Rich Text Format (.rtf)';
  const dialog = 'Name: Save file as type:';
  const box: Node[] = [{ id: '0.0', role: 'text field', name: 'Name:', value: 'story.txt' }, { id: '0.1', role: 'button', name: 'Save' }, { id: '0.2', role: 'combo box', name: 'Text (.txt)' }];
  const list = (...more: string[]): Node[] => ['Text (.txt)', RTF, ...more].map((name, i) => ({ id: `0.${i}`, role: 'menu item', name }));
  const open = async (o: { from?: Node[]; to?: Node[]; dialog?: string; app?: string; path?: string } = {}) => {
    const d = desk(o.from ?? box, { dialog: o.dialog ?? dialog, app: o.app, path: o.path, onAct: (id) => id === '0.2' && (d.state.nodes = o.to ?? list()) });
    await (await d.sys.prepare({ tool: 'system_ui_read', app: d.app })).run(signal);
    await (await d.sys.prepare({ tool: 'system_ui_act', app: d.app, id: '0.2', action: 'press', effect: 'read_only' })).run(signal);
    await (await d.sys.prepare({ tool: 'system_ui_read', app: d.app })).run(signal);
    const choose = (id = '0.1', effect: 'read_only' | 'reversible' | 'irreversible' = 'reversible') => d.sys.prepare({ tool: 'system_ui_act', app: d.app, id, action: 'press', effect });
    return { d, choose };
  };

  it('is chosen from without a card', async () => {
    expect((await (await open()).choose()).risk).toBe('none');
  });
  it('and as well when the agent calls that selecting: it is pressed, or the list would stay open', async () => {
    const { d } = await open();
    const p = await d.sys.prepare({ tool: 'system_ui_act', app: d.app, id: '0.1', action: 'select', effect: 'read_only' });
    expect(p.risk).toBe('none');
    await p.run(signal);
    expect(d.state.acts.at(-1)).toEqual(['0.1', 'press']);
  });
  it('asks when the agent itself says it is final', async () => {
    expect((await (await open()).choose('0.1', 'irreversible')).risk).toBe('caution');
  });
  it.each([
    ['holds something that is no kind of file', { to: list('Delete the original') }],
    ['was opened in a dialog that does not save', { from: [box[0], { ...box[1], name: 'Send' }, box[2]] }],
    ['is not a list of file types', { from: [box[0], box[1], { ...box[2], name: 'What to do' }] }],
  ])('asks where it %s', async (_why, o) => expect((await (await open(o)).choose()).risk).toBe('caution'));
  it('is never let go in a browser', async () => {
    const page = await open({ app: 'Google Chrome', path: '/opt/google/chrome/chrome' });
    await expect(page.choose()).rejects.toThrow(/can't be approved/);
  });
  it('asks where the window was cut short, or another step came between', async () => {
    const cut = await open();
    cut.d.state.truncated = true;
    expect((await cut.choose()).risk).toBe('caution');
    const later = await open();
    await (await later.d.sys.prepare({ tool: 'system_ui_keys', app: later.d.app, keys: 'down', effect: 'read_only' })).run(signal);
    expect((await later.choose()).risk).toBe('caution');
  });
  it('leaves every other item of a menu as it was', async () => {
    const d = desk(list('Format disk'), { dialog });
    expect((await d.sys.prepare({ tool: 'system_ui_act', app: d.app, id: '0.2', action: 'press', effect: 'reversible' })).risk).toBe('caution');
    expect((await d.sys.prepare({ tool: 'system_ui_act', app: d.app, id: '0.1', action: 'press', effect: 'reversible' })).risk).toBe('caution');
  });
});

describe('LibreOffice’s Find and Replace', () => {
  const question = 'Search For Replace With Component Label Find: Replace: Component Label Entire cells Direction: Search in:';
  const SOFFICE = '/usr/lib/libreoffice/program/soffice.bin';
  // As the Linux helper read it from LibreOffice 24.2 on 24 Dec 2026.
  const all = (): Node[] =>
    (
      [
        ['dialog', 'Find and Replace'], ['group', 'Search For'], ['checkbox', 'Match case'], ['checkbox', 'Whole words only'], ['text', 'Find:'], ['text field', ''], ['switch', ''], ['group', 'Replace With'], ['text', 'Replace:'], ['text field', ''], ['switch', ''],
        ['button', 'Find All'], ['button', 'Find Previous'], ['button', 'Find Next'], ['button', 'Replace'], ['button', 'Replace All'], ['switch', 'Other options'], ['checkbox', 'Regular expressions'], ['button', 'Format...'], ['button', 'Help'], ['button', 'Close'],
      ] as [string, string][]
    ).map(([role, name], i) => ({ id: i ? `0.${i}` : '0', role, name }));
  const at = (nodes: Node[], role: string, name: string) => nodes.find((n) => n.role === role && n.name === name)!.id;
  const step = async (nodes: Node[], what: ['set', string] | ['press', string], o: { path?: string; effect?: 'reversible' | 'irreversible'; app?: string } = {}) => {
    const d = desk(nodes, { app: o.app ?? 'LibreOffice Writer', path: o.path ?? SOFFICE, dialog: question });
    await (await d.sys.prepare({ tool: 'system_ui_read', app: d.app })).run(signal);
    const id = what[0] === 'set' ? at(nodes, 'text field', '') : at(nodes, 'button', what[1]);
    const effect = o.effect ?? 'reversible';
    return (await d.sys.prepare(what[0] === 'set' ? { tool: 'system_ui_act', app: d.app, id, action: 'set_value', value: what[1], effect } : { tool: 'system_ui_act', app: d.app, id, action: 'press', effect })).risk;
  };

  it('is filled and closed without a card; Replace All still asks', async () => {
    expect(await step(all(), ['set', 'Northwind'])).toBe('none');
    expect(await step(all(), ['press', 'Close'])).toBe('none');
    expect(await step(all(), ['press', 'Replace All'])).toBe('caution');
    expect(await step(all(), ['press', 'Replace'])).toBe('caution');
  });
  it('asks where the agent says it is final, or the program is another', async () => {
    expect(await step(all(), ['set', 'Northwind'], { effect: 'irreversible' })).toBe('caution');
    expect(await step(all(), ['set', 'Northwind'], { path: '/usr/bin/other' })).toBe('caution');
  });
  it.each([
    ['a box it does not have', { id: '0.90', role: 'checkbox', name: 'Apply to all files' }],
    ['a warning', { id: '0.90', role: 'text', name: 'Changes are written as you type' }],
    ['a third field', { id: '0.90', role: 'text field', name: '' }],
    ['a control of a kind it does not have', { id: '0.90', role: 'link', name: 'Find' }],
  ])('asks where there is %s', async (_why, more) => {
    expect(isFindReplace([...all(), more])).toBe(false);
    expect(await step([...all(), more], ['set', 'Northwind'])).toBe('caution');
  });
  it('is opened by its own name only, in LibreOffice', async () => {
    expect(opensFindReplace('switch', 'Find and Replace')).toBe(true);
    for (const n of ['Replace', 'Replace All', 'Find and Replace All', 'Find and Replace in all files']) expect(opensFindReplace('button', n), n).toBe(false);
    const nodes: Node[] = [{ id: '0.1', role: 'switch', name: 'Find and Replace' }];
    const opened = async (path: string) => {
      const d = desk(nodes, { app: 'LibreOffice Writer', path });
      return (await d.sys.prepare({ tool: 'system_ui_act', app: d.app, id: '0.1', action: 'press', effect: 'read_only' })).risk;
    };
    expect(await opened(SOFFICE)).toBe('none');
    expect(await opened('/usr/bin/other')).toBe('caution');
  });
});
