// Never "Done" without checking it worked (owner, 2026-12-16): after a press, a fill or keys in an app, FriedLiver
// reads the window again once it holds still and compares; a filled field is read back; a window that changed during
// a step makes the next step check its id still names the same control. The helper is mocked here, as an app that
// does or does not react; the real desktops run the same code in the coverage suite on CI's Mac and Windows.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { letGo } from './letGo';
import { JXA, SystemControl, type Exec, type ExecResult } from '../src/host/system';

const signal = new AbortController().signal;
const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({ apps: [{ name: 'Notes', pid: 501, path: '/Applications/Notes.app' }], windows: [] });

type Node = { id: string; role: string; name: string; value?: string };
/** A Notes window the mocked app changes as it is acted on: `onAct` is the app's reaction. */
function app(nodes: Node[], onAct: (e: Exec, nodes: Node[]) => Node[] = (_e, n) => n, focus?: object) {
  let window = nodes;
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    uiHelper: HELPER,
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file !== HELPER) return { code: 0, stdout: e.args.some((a) => a === JXA.running) ? RUNNING : RUNNING, stderr: '' };
      let out: object = { ok: true };
      if (e.args[0] === 'describe') out = window.find((n) => n.id === e.args[2]) ?? { error: 'gone' };
      else if (e.args[0] === 'focused' && focus) out = focus;
      else if (e.args[0] === 'read') out = { title: 'Shopping', nodes: e.args[2] === '-' ? window : window.filter((n) => n.id === e.args[2]) };
      else if (e.args[0] === 'act' || e.args[0] === 'keys' || e.args[0] === 'type') window = onAct(e, window).map((n) => ({ ...n }));
      return { code: 0, stdout: JSON.stringify({ trusted: true, ...out }) + '\n', stderr: '' };
    },
  });
  return { sys, reads: () => runs.filter((r) => r.file === HELPER && r.args[0] === 'read') };
}

const NOTES: Node[] = [
  { id: '0', role: 'window', name: 'Shopping' },
  { id: '0.1', role: 'text field', name: 'Title', value: 'tea' },
  { id: '0.2', role: 'button', name: 'Add' },
  { id: '0.3', role: 'button', name: 'Bold' },
];
const read = async (sys: SystemControl) => (await sys.prepare({ tool: 'system_ui_read', app: 'Notes' })).run(signal);
const press = async (sys: SystemControl, id: string) => (await sys.prepare({ tool: 'system_ui_act', app: 'Notes', id, action: 'press', effect: 'reversible' })).run(signal);
const fill = async (sys: SystemControl, id: string, value: string) => (await sys.prepare({ tool: 'system_ui_act', app: 'Notes', id, action: 'set_value', value })).run(signal);

describe('a press or keys that changed nothing is not reported as done', () => {
  it('press: the window read again once it holds still, compared with the one the agent read', async () => {
    const { sys, reads } = app(NOTES, (e, n) => (e.args[2] === '0.2' ? [...n, { id: '0.4', role: 'row', name: 'milk' }] : n));
    await read(sys);
    expect(await press(sys, '0.2')).toMatch(/^Done: Press button “Add” in Notes\. Read the window again/);
    // Held until still: the settle time is passed to the helper.
    expect(reads().at(-1)!.args.at(-1)).toBe('1500');
    await read(sys);
    expect(await press(sys, '0.3')).toBe("Not confirmed: Press button “Bold” in Notes, but nothing in Notes's window changed afterwards, so it may not have worked. Read the window again to check before the next step.");
  });

  it('keys: the same', async () => {
    const { sys } = app(NOTES);
    await read(sys);
    expect(await (await sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+b' })).run(signal)).toMatch(/^Not confirmed: Pressed ⌘B in Notes, but nothing in Notes's window changed afterwards/);
  });

  it('typing that no field took (nothing in the window changed) is not "Typed N characters"', async () => {
    const { sys } = app(NOTES);
    await read(sys);
    expect(await (await sys.prepare({ tool: 'system_ui_type', app: 'Notes', text: 'milk' })).run(signal)).toMatch(/^Not confirmed: Typed 4 characters in Notes, but nothing in Notes's window changed afterwards/);
  });

    it('with the window read back to the agent, the same: "Not confirmed" before what it shows', async () => {
    const { sys } = app(NOTES);
    await read(sys);
    const p = await sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.3', action: 'press', effect: 'reversible' });
    expect(await p.thenRead!.run(signal)).toMatch(/^Not confirmed: Press button “Bold” in Notes, but nothing[\s\S]*Nothing changed\.$/);
  });
});

describe('typing into an empty document is read back', () => {
  const NOTE: Node[] = [
    { id: '0', role: 'window', name: 'Untitled' },
    { id: '0.0', role: 'text area', name: 'Text editor', value: '' },
  ];
  const typing = (shows: (typed: string) => string) => app(NOTE, (e, nodes) => nodes.map((x) => (x.id === '0.0' ? { ...x, value: shows(e.input ?? '') } : x)));
  const type = async (sys: SystemControl, text: string) => letGo(await sys.prepare({ tool: 'system_ui_type', app: 'Notes', text })).run(signal);
  const TIPS = '1. Arrive a little early and get settled.\n2. Introduce yourself.';

  it('holds what was typed (line breaks and spacing aside): typed, no warning', async () => {
    const { sys } = typing((t) => t.replace(/\n/g, '\r'));
    await read(sys);
    const said = await type(sys, TIPS);
    expect(said).toMatch(/^Typed 64 characters in Notes\./);
    expect(said).not.toMatch(/not what was typed/);
  });

  it('holds something else (keys the app took wrong, as a tester saw in Notepad): the agent is told what it holds', async () => {
    const { sys } = typing(() => '1. Arrive   little aarly ddd eet eettled. . Introduce yourself.');
    await read(sys);
    expect(await type(sys, TIPS)).toBe(
      'Typed 64 characters in Notes. But read back, the text area holds “1. Arrive little aarly ddd eet eettled. . Introduce yourself.”, not what was typed: some keys did not arrive as sent. Fix the text (for example select all and type it again), then read the window to check it before saying it is done.',
    );
  });

  it('a document never read and holding only the typing afterwards is checked too', async () => {
    const good = typing((t) => t);
    expect(await type(good.sys, TIPS)).not.toMatch(/not what was typed/);
    const bad = typing(() => '1. Arrive   little aarly');
    expect(await type(bad.sys, TIPS)).toMatch(/the text area holds “1\. Arrive little aarly”, not what was typed/);
  });

  it('the agent typing over all of its own new document again (to fix it) is not asked about as replacing text; the person\'s is', async () => {
    const keys = async (sys: SystemControl) => (await sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+a' })).run(signal);
    const mine = typing(() => '1. Arrive   little aarly');
    await read(mine.sys);
    await type(mine.sys, TIPS);
    await read(mine.sys);
    await keys(mine.sys);
    const again = await mine.sys.prepare({ tool: 'system_ui_type', app: 'Notes', text: TIPS });
    expect(again.overwrite).toBeUndefined();
    const theirs = app([{ id: '0', role: 'window', name: 'Notes' }, { id: '0.0', role: 'text area', name: 'Text editor', value: 'their notes' }]);
    await read(theirs.sys);
    await keys(theirs.sys);
    expect((await theirs.sys.prepare({ tool: 'system_ui_type', app: 'Notes', text: TIPS })).overwrite).toBe(true);
  });

  it("select all in a dialog's one-line field (Save As's file name) replaces only that name: not asked about; the same field outside a dialog is", async () => {
    const keys = async (sys: SystemControl) => (await sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+a' })).run(signal);
    const doc: Node[] = [{ id: '0', role: 'window', name: 'Notes' }, { id: '0.0', role: 'text area', name: 'Text editor', value: 'their notes' }];
    const save = app(doc, undefined, { role: 'text field', name: 'File name:', secure: false, dialog: true });
    await read(save.sys);
    await keys(save.sys);
    expect((await save.sys.prepare({ tool: 'system_ui_type', app: 'Notes', text: 'C:/work/tips.txt' })).overwrite).toBeUndefined();
    // A Save As dialog's folder path box, the dialog itself unseen (CI's VS Code): a path, not the document.
    const folder = app(doc, undefined, { role: 'text field', name: 'Folder path - Save As', secure: false, dialog: false });
    await read(folder.sys);
    await keys(folder.sys);
    expect((await folder.sys.prepare({ tool: 'system_ui_type', app: 'Notes', text: 'C:/work/tips.txt' })).overwrite).toBeUndefined();
    const field = app(doc, undefined, { role: 'text field', name: 'Editor', secure: false, dialog: false });
    await read(field.sys);
    await keys(field.sys);
    expect((await field.sys.prepare({ tool: 'system_ui_type', app: 'Notes', text: 'C:/work/tips.txt' })).overwrite).toBe(true);
  });

  it('read back cut short is checked only as far as it goes; a document that held text before is not checked', async () => {
    const long = 'word '.repeat(100).trim();
    const cut = typing((t) => `${t.slice(0, 280)}…`);
    await read(cut.sys);
    expect(await type(cut.sys, long)).not.toMatch(/not what was typed/);
    const full = app([{ id: '0', role: 'window', name: 'Notes' }, { id: '0.0', role: 'text area', name: 'Text editor', value: 'old' }], (e, nodes) => nodes.map((x) => (x.id === '0.0' ? { ...x, value: `old${e.input ?? ''}` } : x)));
    await read(full.sys);
    expect(await type(full.sys, 'milk')).not.toMatch(/not what was typed/);
  });
});

describe('a filled field is read back', () => {
  it('holds what was filled: done; the app kept something else: the step fails', async () => {
    const takes = app(NOTES, (e, n) => (e.args[3] === 'set' ? n.map((x) => (x.id === e.args[2] ? { ...x, value: e.input } : x)) : n));
    await read(takes.sys);
    expect(await fill(takes.sys, '0.1', 'milk')).toMatch(/^Done: Fill text field “Title” with “milk” in Notes\./);
    const refuses = app(NOTES);
    await read(refuses.sys);
    await expect(fill(refuses.sys, '0.1', 'milk')).rejects.toThrow(/^Filled text field “Title” in Notes, but read back it holds “tea”, not what was filled: the app did not take it/);
  });

  it('a paragraph that gives its words as its name (LibreOffice Impress) is read there: done, or what it reads now', async () => {
    const slide = [{ id: '0', role: 'window', name: 'Impress' }, { id: '0.1', role: 'text', name: 'Paragraph: 0 Click to add Title' }];
    const named = (say: (e: Exec) => string) => app(slide, (e, n) => (e.args[3] === 'set' ? n.map((x) => (x.id === '0.1' ? { ...x, name: say(e) } : x)) : n));
    expect(await fill(named((e) => `Paragraph: 0 ${e.input}`).sys, '0.1', 'Next steps')).toMatch(/^Done: /);
    expect(await fill(named(() => 'Paragraph: 0 Nxet').sys, '0.1', 'Next steps')).toMatch(/^Not confirmed \(.* now reads “Paragraph: 0 Nxet”\)/);
  });

  it('a field that formats what it is given (a phone number) or cuts it short (…) still holds it', async () => {
    const phone = app(NOTES, (e, n) => (e.args[3] === 'set' ? n.map((x) => (x.id === '0.1' ? { ...x, value: '(555) 123-4567' } : x)) : n));
    expect(await fill(phone.sys, '0.1', '5551234567')).toMatch(/^Done: /);
    const long = app(NOTES, (e, n) => (e.args[3] === 'set' ? n.map((x) => (x.id === '0.1' ? { ...x, value: 'A long note about…' } : x)) : n));
    expect(await fill(long.sys, '0.1', 'A long note about the shopping list for Friday')).toMatch(/^Done: /);
  });
});

describe('the window changed during a step: the next one checks its id first', () => {
  it('an id that now names another control is refused, nothing done; the same control, or after a read, goes on', async () => {
    // Pressing Add puts a row where Bold was.
    const { sys } = app(NOTES, (e, n) => (e.args[2] === '0.2' && e.args[0] === 'act' ? [n[0], n[1], n[2], { id: '0.3', role: 'row', name: 'milk' }, { id: '0.4', role: 'button', name: 'Bold' }] : n));
    await read(sys);
    expect(await press(sys, '0.2')).toMatch(/^Done: /);
    await expect(sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.3', action: 'press', effect: 'reversible' })).rejects.toThrow(/^Notes's window changed after the last step: #0\.3 is now row “milk”, not the button “Bold” you read\. Nothing was done\. Read the window again/);
    // Add is still Add.
    await expect(sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.2', action: 'press', effect: 'reversible' })).resolves.toBeDefined();
    await read(sys);
    await expect(sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.4', action: 'press', effect: 'reversible' })).resolves.toBeDefined();
  });
});
