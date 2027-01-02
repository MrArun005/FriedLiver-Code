// "Save this file as …" as one step (shared/saveSteps.ts, host/system.ts): only a way to say it. Each part is weighed and
// checked as if asked for alone; a file is never overwritten; and "saved" is said only of a file that is there.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseCall } from '../src/bridge/protocol';
import { jobSteps } from '../src/shared/savedJobs';
import { lostInSaving, isSaveDialog, neverSaved, otherType, typesFor } from '../src/shared/saveSteps';
import type { UiNode } from '../src/shared/system';
import { appWith, type Win } from './helpers/appWindow';
import { SystemControl } from '../src/host/system';

// The made-up desktop is a Linux one, with real files: on Windows their names (C:\\…) are none it knows. Saving on Windows
// needs tests of its own (docs/project/DEFECTS.md, 77): what is left out here does not count as passed there.
const onPosix = describe.runIf(process.platform !== 'win32');
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const folder = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'save-as-'));
  dirs.push(d);
  return d;
};
const main = (title = 'Untitled 1', ...more: UiNode[]): Win => ({ title, nodes: [{ id: '0', role: 'window', name: title }, { id: '0.0', role: 'text area', name: '', value: 'milk' }, { id: '0.4', role: 'button', name: 'Save' }, ...more] });
const saveBox = (kinds?: string, ...more: UiNode[]): Win => ({
  title: 'Save As', dialog: 'Name:',
  nodes: [{ id: '0', role: 'dialog', name: 'Save As' }, { id: '0.0', role: 'text field', name: 'Name:', value: 'Untitled' }, ...(kinds ? [{ id: '0.3', role: 'combo box', name: kinds }] : []), { id: '0.1', role: 'button', name: 'Cancel' }, { id: '0.2', role: 'button', name: 'Save' }, ...more],
});
interface Way { opens?: (keys: string) => Win | undefined; onSave?: (file: string, s: { win: Win }) => void; onOther?: (what: string, s: { win: Win; did: string[] }) => void }
/** An app that asks for a name on Ctrl+Shift+S and writes the file on Save. */
function editor(o: Way = {}, app = 'Notes', mode: 'doit' | 'careful' = 'doit', win = main(), home?: string) {
  return appWith(win, (what, s) => {
    if (what.startsWith('keys')) s.win = (o.opens ?? ((k) => (/shift/i.test(k) ? saveBox() : undefined)))(what) ?? s.win;
    else if (what === 'press Save') {
      const file = s.win.nodes.find((n) => n.role === 'text field')?.value ?? '';
      (o.onSave ?? ((f, st) => { writeFileSync(f, 'milk'); st.win = main(path.basename(f)); }))(file, s);
    } else o.onOther?.(what, s);
  }, app, mode, home);
}
const as = (file: string, more: object = {}) => ({ do: 'save_as', path: file, effect: 'reversible', ...more });

onPosix('saving a document under a name in one step', () => {
  it('is its shortcut, its name and its button, and the file is looked at', async () => {
    const file = path.join(folder(), 'list.txt');
    const a = editor();
    await a.read();
    const r = await a.plan([as(file)]);
    expect(r.p.text).toContain(`Save the document as “${file}”`);
    const said = await r.said();
    expect(said).toMatch(/^Done: all 3 steps in Notes\./);
    expect(said.split('\n\n')[0]).toContain(`Saved as “${file}”: the file is there now, 4 bytes.`);
    expect(a.state.did.map((d) => d.replace(/^keys .*/, 'keys'))).toEqual(['keys', `set Name: = ${file}`, 'press Save']);
    // What was done is kept as the steps it was, for a saved job and for what was asked.
    expect(r.call.steps.map((s) => s.do)).toEqual(['keys', 'set_value', 'press']);
    expect(jobSteps(r.call, (_, id) => ({ id, role: 'button', name: 'x' }))).toHaveLength(3);
  });
  it('as a call of its own it is that plan', () => {
    expect(parseCall('system_ui_save', { app: 'Notes', path: '/a/b.txt', effect: 'reversible' })).toEqual({ tool: 'system_ui_plan', app: 'Notes', steps: [as('/a/b.txt')] });
    expect(parseCall('system_ui_save', { app: 'Notes', path: '/a/b.txt', then: 'x' })).toBeNull();
    expect(parseCall('system_ui_save', { app: 'Notes', path: '/a/b.txt', keys: 'nonsense+q+q' })).toBeNull();
  });
  it('goes on from a dialog that is open, comes after other steps, and is followed by more', async () => {
    const file = path.join(folder(), 'list.txt');
    const a = editor({}, 'Notes', 'doit', saveBox());
    await a.read();
    expect(await (await a.plan([as(file)])).said()).toMatch(/^Done: all 2 steps/);
    const b = editor();
    await b.read();
    const other = path.join(folder(), 'b.txt');
    expect(await (await b.plan([{ do: 'focus', id: '0.0', effect: 'reversible' }, as(other), { do: 'focus', id: '0.0', effect: 'reversible' }])).said()).toMatch(/^Done: all 5 steps/);
    expect(existsSync(other)).toBe(true);
  });
  it('Save is tried where no Save As comes, only for a document that was never saved', async () => {
    const opens = (k: string) => (/shift/i.test(k) ? undefined : saveBox());
    const file = path.join(folder(), 'list.txt');
    const a = editor({ opens });
    await a.read();
    expect(await (await a.plan([as(file)])).said()).toMatch(/^Done/);
    // One with a name of its own would be written over.
    const b = editor({ opens }, 'Notes', 'doit', main('orders.txt'));
    await b.read();
    expect(await (await b.plan([as(path.join(folder(), 'x.txt'))])).said()).toMatch(/^Stopped at step 2 of 2.*No dialog to save a file came/);
    expect(b.state.did).toHaveLength(1);
    expect([neverSaved('*Untitled 1 - Mousepad'), neverSaved('orders.txt - Mousepad'), neverSaved('New prices.txt')]).toEqual([true, false, false]);
  }, 15_000);
  it('the kind of file is set first where the dialog shows another', async () => {
    const file = path.join(folder(), 'list.ods');
    const kinds = [{ id: '0.5.0', role: 'menu item', name: 'ODF Spreadsheet (.ods)' }, { id: '0.5.1', role: 'menu item', name: 'Text CSV (.csv)' }];
    const a = editor({ opens: () => saveBox('Text CSV (.csv)'), onOther: (what, s) => {
      if (what === 'press Text CSV (.csv)') s.win = saveBox('Text CSV (.csv)', ...kinds);
      if (/ODF Spreadsheet/.test(what)) s.win = saveBox('ODF Spreadsheet (.ods)');
    } });
    await a.read();
    expect(await (await a.plan([as(file)])).said()).toMatch(/^Done: all 5 steps/);
    expect(a.state.did.slice(1)).toEqual(['press Text CSV (.csv)', expect.stringMatching(/^(select|press) ODF Spreadsheet/), `set Name: = ${file}`, 'press Save']);
    expect(otherType(saveBox('Text CSV (.csv)').nodes, 'csv')).toBeUndefined();
    expect(typesFor(kinds, 'xlsx')).toEqual([]);
  });
  it('a Mac shows its kinds in a popup with no name of its own, and LibreOffice then asks whether it is to be that kind', async () => {
    const file = path.join(folder(), 'sorted.xlsx');
    const kinds = [{ id: '0.5.0', role: 'menu item', name: 'ODF Spreadsheet (.ods)' }, { id: '0.5.1', role: 'menu item', name: 'Excel 2010–365 Spreadsheet (.xlsx)' }, { id: '0.5.2', role: 'menu item', name: 'Text CSV (.csv)' }];
    const box = (kind: string, ...more: UiNode[]) => saveBox(undefined, { id: '0.5', role: 'popup', name: '', value: kind }, ...more);
    const asks: Win = { title: 'Keep?', dialog: 'Keep the format?', nodes: [{ id: '0', role: 'dialog', name: 'Keep?' }, { id: '0.1', role: 'button', name: 'Use Excel 2010–365 Spreadsheet Format!' }, { id: '0.2', role: 'button', name: 'Use ODF Format!' }] };
    const a = editor({ opens: () => box('Text CSV (.csv)'), onSave: (_f, s) => (s.win = asks), onOther: (what, s) => {
      if (/popup|^press $/.test(what)) s.win = box('Text CSV (.csv)', ...kinds);
      if (/(select|press) Excel/.test(what)) s.win = box('Excel 2010–365 Spreadsheet (.xlsx)');
      if (/press Use Excel/.test(what)) { writeFileSync(file, 'PK'); s.win = main('sorted.xlsx'); }
    } });
    await a.read();
    expect(await a.sys.onFullAuto(async () => (await a.plan([as(file)])).said())).toMatch(/^Done: all 6 steps[^]*Saved as/);
    expect(otherType(box('Text CSV (.csv)').nodes, 'xlsx')?.id).toBe('0.5');
    expect(otherType(box('Excel 2010–365 Spreadsheet (.xlsx)').nodes, 'xlsx')).toBeUndefined();
  });
});

onPosix('what it never does by itself', () => {
  it('a file that is there is not touched: neither one there before, nor one that comes meanwhile, nor a link', async () => {
    const dir = folder();
    const file = path.join(dir, 'list.txt');
    writeFileSync(file, 'theirs');
    const a = editor();
    await a.read();
    await expect(a.plan([as(file)])).rejects.toThrow(/never overwrites/);
    symlinkSync(path.join(dir, 'nowhere'), path.join(dir, 'link.txt'));
    await expect(a.plan([as(path.join(dir, 'link.txt'))])).rejects.toThrow(/never overwrites/);
    const late = path.join(dir, 'late.txt');
    const b = editor({ opens: () => { writeFileSync(late, 'theirs'); return saveBox(); } });
    await b.read();
    expect(await (await b.plan([as(late)])).said()).toMatch(/^Stopped at step 2 of 2.*never overwrites/);
    expect(readFileSync(late, 'utf8')).toBe('theirs');
    expect(b.state.did.some((d) => d.startsWith('press'))).toBe(false);
  });
  it('on Full auto LibreOffice is told to keep a .csv the format that was asked for, once; else that is asked first', async () => {
    const asks: Win = { title: 'Keep?', dialog: 'Keep the format?', nodes: [{ id: '0', role: 'dialog', name: 'Keep?' }, { id: '0.1', role: 'button', name: 'Use Text CSV Format!' }, { id: '0.2', role: 'button', name: 'Use ODF Format!' }] };
    const run = async (full: boolean, goes: boolean) => {
      const file = path.join(folder(), 'list.csv');
      const a = editor({ onSave: (_f, s) => (s.win = asks), onOther: (what, s) => { if (goes && what.includes('Text CSV')) { writeFileSync(file, 'a,b'); s.win = main('list.csv'); } } });
      await a.read();
      const save = async () => (await a.plan([as(file)])).said();
      const said = await (full ? a.sys.onFullAuto(save) : save());
      return { said, pressed: a.state.did.filter((d) => d.startsWith('press')) };
    };
    const both = ['press Save', 'press Use Text CSV Format!'];
    expect(await run(true, true)).toMatchObject({ said: expect.stringMatching(/^Done: all 4 steps[^]*Saved as/), pressed: both });
    expect(await run(true, false)).toMatchObject({ said: expect.stringMatching(/asks something before it saves/), pressed: both });
    expect(await run(false, true)).toMatchObject({ said: expect.stringMatching(/needs its own approval/), pressed: ['press Save'] });
  });
  it.each([
    ['a file to replace', 'A file named “list.txt” already exists. Do you want to replace it?', 'Replace'],
    ['a loss of format', 'This document may contain formatting or content that cannot be saved in the currently selected file format.', 'Keep Current Format'],
    ['a password', 'Enter a password to protect this file', 'OK'],
  ])('a question after Save is not answered: %s', async (_what, question, yes) => {
    const file = path.join(folder(), 'list.txt');
    const a = editor({ onSave: (_f, s) => (s.win = { title: 'Question', dialog: question, nodes: [{ id: '0', role: 'dialog', name: 'Question' }, { id: '0.0', role: 'text', name: question }, { id: '0.1', role: 'button', name: yes }] }) });
    await a.read();
    const said = await (await a.plan([as(file), { do: 'press', name: yes, dialog: true, effect: 'reversible' }])).said();
    expect(said).toMatch(/^Stopped at step 4 of 5.*asks something before it saves/);
    expect(said.split('\n\n')[0]).not.toMatch(/Saved as/);
    expect(said).toContain(yes);
    expect(a.state.did.at(-1)).toBe('press Save');
  });
  it('a file that did not come is not called saved, and one under another name is named', async () => {
    const dir = folder();
    const a = editor({ onSave: (f, s) => { writeFileSync(`${f}.txt`, 'milk'); s.win = main('x'); } });
    await a.read();
    const said = await (await a.plan([as(path.join(dir, 'list'))])).said();
    expect(said).toMatch(/^Stopped at step 4 of 4.*is not there \(new or changed in that folder: “list\.txt”\): do not say that it is saved/);
  }, 20_000);
  it.each([
    ['a dialog that is not one to save', { title: 'Send', dialog: 'Send to Kim?', nodes: [{ id: '0', role: 'dialog', name: 'Send' }, { id: '0.1', role: 'button', name: 'Send' }, { id: '0.2', role: 'text field', name: 'Note' }] }],
    ['two boxes and none called a name', { title: 'Export', dialog: '', nodes: [{ id: '0', role: 'dialog', name: 'Export' }, { id: '0.1', role: 'text field', name: 'To' }, { id: '0.2', role: 'text field', name: 'Subject' }, { id: '0.3', role: 'button', name: 'Save' }] }],
    ['two buttons that save', saveBox(undefined, { id: '0.9', role: 'button', name: 'Export' })],
  ] as [string, Win][])('%s: it stops and hands back the window', async (_what, win) => {
    const a = editor({ opens: () => win });
    await a.read();
    const said = await (await a.plan([as(path.join(folder(), 'list.txt'))])).said();
    expect(said).toMatch(/^Stopped at step 2 of 2 .*not one FriedLiver knows to save a file/);
    expect(said).toMatch(/window now:/);
    expect(a.state.did).toHaveLength(1);
  });
  it('a window that only looks so (a toolbar with Save and a box) is no dialog', () => {
    expect(isSaveDialog(main('a', { id: '0.7', role: 'text field', name: 'Name' }).nodes)).toBe(false);
    expect(isSaveDialog(saveBox().nodes)).toBe(true);
  });
  /** What asking for that button alone would do in this very dialog, once its name is filled in: its risk, or that it is refused. */
  const alone = async (win: Win, mode: 'doit' | 'careful', effect?: string) => {
    const a = editor({}, 'Notes', mode, win);
    await a.read();
    return a.sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.2', action: 'press', ...(effect ? { effect } : {}) } as never).then((p) => p.risk ?? 'none', () => 'refused');
  };
  it('its button is weighed as any other: what would ask for it alone stops it here', async () => {
    const asks: string[] = [];
    for (const question of ['Save and pay £49.00 to Lamp Shop?', 'Pay £49.00 and save the receipt', 'Send to all 40 customers?', 'Delete all other versions permanently?', 'Allow everyone to edit?', 'Name:'])
      for (const mode of ['doit', 'careful'] as const)
        for (const effect of ['reversible', 'irreversible', undefined]) {
          const win: Win = { ...saveBox(undefined, { id: '0.8', role: 'text', name: question }), dialog: question };
          const a = editor({ opens: () => win }, 'Notes', mode);
          await a.read();
          const said = await a.plan([{ do: 'save_as', path: path.join(folder(), 'list.txt'), ...(effect ? { effect } : {}) }]).then((r) => r.said(), (e: Error) => e.message);
          const by = await alone(win, mode, effect);
          if (by !== 'none') asks.push(`${question} ${effect}`);
          expect(a.state.did.includes('press Save') && by !== 'none', `${question} ${mode} ${effect} ${by}`).toBe(false);
          expect(/^Done/.test(said) && by !== 'none').toBe(false);
        }
    expect(new Set(asks).size).toBeGreaterThan(5);
  });
  it('only in the folder that was named: no part of a path, no hidden place, no folder that is not there', async () => {
    const a = editor();
    await a.read();
    const dir = folder();
    mkdirSync(path.join(dir, '.config'));
    for (const [file, why] of [['list.txt', /whole path/], [`${dir}/`, /whole path/], [path.join(dir, 'no', 'list.txt'), /no folder/], [path.join(dir, '.config', 'a.txt'), /hidden/], [path.join(dir, '.bashrc'), /hidden/]] as const) await expect(a.plan([as(file)]), file).rejects.toThrow(why);
    expect(a.state.did).toEqual([]);
  });
});

// The review of 08ed597 (round 49): each of these was done, or said, wrongly there.
onPosix('what the review of saving in one step found', () => {
  const pageBox = (label: string): Win => ({ title: 'Shop', nodes: [{ id: '0', role: 'window', name: 'Shop' }, { id: '0.1', role: 'web page', name: 'Shop' }, { id: '0.1.1', role: 'dialog', name: 'Tell us' }, { id: '0.1.1.0', role: 'text field', name: label }, { id: '0.1.1.2', role: 'button', name: 'Save' }] });
  it.each(['Comment', 'Name', 'File name:', ''])('a dialog that a web page draws is none to save a file (its box: “%s”)', async (label) => {
    const a = editor({ opens: () => pageBox(label) }, 'Google Chrome');
    await a.read();
    const said = await (await a.plan([as(path.join(folder(), 'list.txt'))])).said();
    expect(said).toMatch(/^Stopped at step 2 of 2.*not one FriedLiver knows to save a file/);
    expect(a.state.did).toHaveLength(1);
  });
  it('one box is for the file only when it is called so, or nothing at all', () => {
    const one = (name: string) => isSaveDialog([{ id: '0', role: 'dialog', name: 'x' }, { id: '0.0', role: 'text field', name }, { id: '0.2', role: 'button', name: 'Save' }]);
    for (const name of ['Name:', 'File name:', 'Name', '', 'Dateiname:', 'Nombre:', 'Nom du fichier :', 'ファイル名:']) expect(one(name), name).toBe(true);
    for (const name of ['Comment', 'Your name', 'Name of the recipient', 'Password', 'Search', 'Title']) expect(one(name), name).toBe(false);
  });
  it.each(['Untitled.txt - Mousepad', '*Untitled invoice.odt — Writer', 'New Document.docx - Word', 'Document 1.docx - Word', 'Book1.xlsx'])('a title with a file’s ending is a saved document, never written over: “%s”', async (title) => {
    const a = editor({ opens: () => undefined }, 'Notes', 'doit', main(title));
    await a.read();
    expect(await (await a.plan([as(path.join(folder(), 'x.txt'))])).said()).toMatch(/^Stopped at step 2 of 2.*No dialog/);
    expect(a.state.did).toHaveLength(1);
    expect(neverSaved(title)).toBe(false);
  }, 15_000);
  it('still never saved: a title with no ending', () => {
    for (const title of ['Untitled 1 - Mousepad', '*Untitled', 'Document 1 - Word', 'Unnamed 2.0']) expect(neverSaved(title), title).toBe(true);
  });
  it('a folder that is a link: to a hidden place it is refused, to another the card says where', async () => {
    const dir = folder();
    mkdirSync(path.join(dir, '.config', 'autostart'), { recursive: true });
    mkdirSync(path.join(dir, 'work'));
    symlinkSync(path.join(dir, '.config', 'autostart'), path.join(dir, 'notes'));
    symlinkSync(path.join(dir, 'work'), path.join(dir, 'now'));
    const a = editor();
    await a.read();
    await expect(a.plan([as(path.join(dir, 'notes', 'run.desktop'))])).rejects.toThrow(/is really .*autostart.*hidden folder/);
    expect((await a.plan([as(path.join(dir, 'now', 'a.txt'))])).p.text).toContain(`(really “${path.join(dir, 'work', 'a.txt')}”)`);
  });
  it('a file with nothing in it is said to be empty, and one that is filled a moment later is not', async () => {
    const run = async (later: string) => {
      const file = path.join(folder(), 'list.txt');
      const a = editor({ onSave: (f, s) => { writeFileSync(f, ''); if (later) setTimeout(() => writeFileSync(f, later), 300); s.win = main('list.txt'); } });
      await a.read();
      return (await (await a.plan([as(file)])).said()).split('\n\n')[0];
    };
    expect(await run('')).toMatch(/is there now, but it is empty \(0 bytes\)/);
    expect(await run('')).not.toContain('Saved as');
    expect(await run('milk')).toMatch(/Saved as .*4 bytes/);
  }, 15_000);
  it('a file that is not of the kind its name says is told so', async () => {
    const run = async (name: string, bytes: string) => {
      const a = editor({ onSave: (f, s) => { writeFileSync(f, bytes, 'latin1'); s.win = main(name); } });
      await a.read();
      return (await (await a.plan([as(path.join(folder(), name))])).said()).split('\n\n')[0];
    };
    for (const name of ['a.pdf', 'a.docx', 'a.png', 'a.ods']) expect(await run(name, 'milk'), name).toMatch(new RegExp(`it does not begin like a \\.${name.slice(2)} file`));
    expect(await run('a.pdf', 'milk')).not.toContain('no need to open');
    expect(await run('a.pdf', '%PDF-1.7')).toContain('no need to open its folder to check');
    for (const [name, bytes] of [['a.pdf', '%PDF-1.7'], ['a.docx', 'PK\x03\x04x'], ['a.png', '\x89PNG\r\n'], ['a.txt', 'milk'], ['a.gnumeric', '<?xml'], ['a', 'milk']]) expect(await run(name, bytes), name).not.toContain('does not begin like');
  }, 15_000);
  // Seen in the real dialogs of Kate and LibreOffice (25 Dec 2026).
  it('Kate: a window too big to be read whole is sent the keys, and its name box is no document', async () => {
    const file = path.join(folder(), 'k.txt');
    const kateBox: Win = { title: 'Save File', dialog: 'Look in: File name:', nodes: [{ id: '0', role: 'dialog', name: 'Save File' }, { id: '0.10', role: 'text area', name: 'File name:', value: 'a.txt', focused: true }, { id: '0.11.0', role: 'button', name: 'Save' }, { id: '0.11.1', role: 'button', name: 'Cancel' }] };
    const run = async (cutBox: boolean) => {
      const a = editor({ opens: () => ({ ...kateBox, ...(cutBox ? { truncated: true } : {}) }), onSave: () => {}, onOther: () => {} }, 'Kate', 'doit', { ...main(), truncated: true });
      await a.read();
      return { said: await (await a.plan([as(file)])).said(), did: a.state.did };
    };
    const whole = await run(false);
    expect(whole.did.slice(1)).toEqual([`set File name: = ${file}`, 'press Save']);
    const cut = await run(true);
    expect(cut.said).toMatch(/^Stopped at step 2 of 2.*was not read whole/);
    expect(cut.did).toHaveLength(1);
  }, 30_000);
  it('a text area that is no box for a file’s name is still not written over unasked', async () => {
    for (const [name, dialog] of [['File name:', ''], ['Notes', 'Edit the note']]) {
      const a = editor({}, 'Notes', 'doit', { title: 'x', dialog, nodes: [{ id: '0', role: 'dialog', name: 'x' }, { id: '0.0', role: 'text area', name, value: 'their words' }] });
      await a.read();
      expect((await a.sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.0', action: 'set_value', value: 'mine', effect: 'reversible' } as never)).overwrite, name).toBe(true);
    }
  });
  it('LibreOffice: of two kinds with the file’s ending the first is chosen, and said', async () => {
    const file = path.join(folder(), 'offer.docx');
    const kinds = [{ id: '0.5.0', role: 'menu item', name: 'Word 2010–365 Document (.docx)' }, { id: '0.5.1', role: 'menu item', name: 'Word 2007 (.docx)' }, { id: '0.5.2', role: 'menu item', name: 'Word 2010–365 Template (.dotx)' }];
    const a = editor({ opens: () => saveBox('Text (.txt)'), onSave: (f, s) => { writeFileSync(f, 'PK\x03\x04'); s.win = main('offer.docx'); }, onOther: (what, s) => {
      if (what === 'press Text (.txt)') s.win = saveBox('Text (.txt)', ...kinds);
      if (/2010–365 Document/.test(what)) s.win = saveBox('Word 2010–365 Document (.docx)');
    } });
    await a.read();
    expect((await (await a.plan([as(file)])).said()).split('\n\n')[0]).toContain('4 bytes (as “Word 2010–365 Document (.docx)”, the first of 2 kinds that end in .docx).');
  });
  it('takes only a letter with a command key as the way to its dialog', () => {
    const takes = (keys: string) => !!parseCall('system_ui_plan', { app: 'Notes', steps: [as('/a/b.txt', { keys })] });
    expect(['cmd+shift+e', 'ctrl+e', 'cmd+s', 'alt+x'].filter((k) => !takes(k))).toEqual([]);
    expect(['delete', 'return', 'cmd+return', 'cmd+delete', 'space', 'shift+s', 'tab', 'f12', 'cmd+down'].filter(takes)).toEqual([]);
  });
});

// The review of 2319381 (round 50).
onPosix('what the second review found', () => {
  const node = (id: string, role: string, name: string, value?: string): UiNode => ({ id, role, name, ...(value === undefined ? {} : { value }) });
  const pages: [string, UiNode[]][] = [['nothing like it', [node('0.1.0', 'button', 'Buy')]], ['a box “Name”', [node('0.1.0', 'text field', 'Name')]], ['a button “Export”', [node('0.1.0', 'button', 'Export')]], ['both', [node('0.1.0', 'text field', 'Name'), node('0.1.1', 'button', 'Export')]], ['a box “Email”', [node('0.1.0', 'text field', 'Email')]]];
  it.each(['Save As:', ''].flatMap((box) => [true, false].flatMap((pageFirst) => pages.map(([what, page]) => [box, pageFirst ? 'before' : 'after', what, page] as const))))('a save sheet (its box “%s”) with a page read %s it that has %s: only the sheet is used', async (box, order, _what, own) => {
    const page = [node('0.1', 'web page', 'Shop'), ...own];
    const sheet = [node('0.2', 'sheet', 'Save'), node('0.2.0', 'text field', box, 'Shop'), node('0.2.1', 'button', 'Cancel'), node('0.2.2', 'button', 'Save')];
    const behind: Win = { title: 'Shop', nodes: [node('0', 'window', 'Shop'), ...page] };
    const file = path.join(folder(), 'a.html');
    const a = appWith(behind, (what, s) => {
      if (what.startsWith('keys')) s.win = { title: 'Shop', dialog: box, nodes: [node('0', 'window', 'Shop'), ...(order === 'before' ? [...page, ...sheet] : [...sheet, ...page])] };
      if (what === 'press Save') { writeFileSync(s.win.nodes.find((n) => n.id === '0.2.0')!.value!, 'x'); s.win = behind; }
    }, 'Safari');
    await a.read();
    expect(await (await a.plan([as(file)])).said()).toMatch(/^Done: all 3 steps/);
    expect(a.state.did.slice(1)).toEqual([`set ${box} = ${file}`, 'press Save']);
  });
  it('a dialog that a page always draws (cookies) stops no save, and is not taken for a question after it', async () => {
    const page: Win = { title: 'Shop', nodes: [node('0', 'window', 'Shop'), node('0.1', 'web page', 'Shop'), node('0.1.0', 'dialog', 'Cookies')] };
    const a = editor({ opens: () => saveBox(), onSave: (f, s) => { writeFileSync(f, 'x'); s.win = page; } }, 'Safari', 'doit', page);
    await a.read();
    expect(await (await a.plan([as(path.join(folder(), 'a.html'))])).said()).toMatch(/^Done: all 3 steps[^\n]*Saved as/);
  });

  const doc = (title: string): Win => ({ title, nodes: [node('0', 'window', title), node('0.0', 'text area', '', title), node('0.3', 'button', 'Done')] });
  const after = async (from: string, to: string, first: object = { do: 'press', id: '0.3', effect: 'reversible' }) => {
    const file = path.join(folder(), 'letter.txt');
    const a = appWith(doc(from), (what, s) => {
      if (s.did.length === 1) s.win = doc(to);
      else if (what.startsWith('keys')) s.win = saveBox();
      else if (what === 'press Save') { writeFileSync(file, 'x'); s.win = doc('letter.txt'); }
    });
    await a.read();
    return { said: await (await a.plan([first, as(file)])).said(), did: a.state.did, there: existsSync(file) };
  };
  it('Save As takes the Option key in Apple’s own document apps, where the plain keys make a copy', () => {
    const keys = (platform: NodeJS.Platform, name: string, at?: string) =>
      (new SystemControl({ platform, home: '/h' } as never) as unknown as { saveAsKeys(a: object): string }).saveAsKeys({ name, pid: 1, ...(at ? { path: at } : {}) });
    expect(keys('darwin', 'Numbers')).toBe('cmd+alt+shift+s');
    // By the bundle, whatever the app is called in the person's language.
    expect(keys('darwin', 'Vorschau', '/System/Applications/Preview.app')).toBe('cmd+alt+shift+s');
    expect(keys('darwin', 'LibreOffice', '/Applications/LibreOffice.app')).toBe('cmd+shift+s');
    expect(keys('win32', 'Numbers')).toBe('cmd+shift+s');
  });
  it('another document that came in front since is not saved under this one’s name', async () => {
    const r = await after('letter - Writer', 'salaries - Writer');
    expect(r.said).toMatch(/^Stopped at step 2 of 2.*Another document is in front in Notes now \(“salaries - Writer”\), not “letter - Writer”/);
    expect(r).toMatchObject({ did: ['press Done'], there: false });
  });
  it('the same one with a mark of unsaved work is, and so is one that the plan made new', async () => {
    for (const [from, to] of [['letter - Writer', '*letter - Writer'], ['letter', 'letter — Edited'], ['letter - Kate', 'letter [modified] - Kate']]) expect((await after(from, to)).there, to).toBe(true);
    const n = { do: 'keys', keys: 'cmd+n', effect: 'reversible' };
    expect((await after('letter - Writer', 'Untitled 2 - Writer', n)).there).toBe(true);
    expect((await after('letter - Writer', 'salaries - Writer', n)).there).toBe(false);
  });

  /** An app whose Save As does nothing: whether Ctrl+S was pressed. */
  const plainSave = async (title: string, before: (dir: string, home: string) => void = () => {}, more: Partial<Win> = {}) => {
    const dir = folder();
    const home = folder();
    before(dir, home);
    const a = editor({ opens: () => undefined }, 'Notes', 'doit', { ...main(title), ...more }, home);
    await a.read();
    const said = await (await a.plan([as(path.join(dir, 'x.txt'))])).said();
    return { said, did: a.state.did };
  };
  it('“Untitled” that may be a file’s name is not written over: a folder in its title, or a file of that name', async () => {
    expect((await plainSave('Untitled 1 - Notes')).did).toHaveLength(2);
    const at = (...to: string[]) => (_dir: string, home: string) => { mkdirSync(path.join(home, ...to.slice(0, -1)), { recursive: true }); writeFileSync(path.join(home, ...to), 'theirs'); };
    const cases: [string, ((dir: string, home: string) => void) | undefined, RegExp][] = [
      ['Untitled Document 1 (~/Documents) - gedit', undefined, /its title shows a folder/],
      ['Untitled 1 - Notes', (dir) => writeFileSync(path.join(dir, 'Untitled 1.odt'), 'theirs'), /there is a file “.*Untitled 1\.odt”/],
      ['*Untitled - Notes', at('Documents', 'untitled.docx'), /there is a file/],
      ['Untitled', at('Desktop', 'Untitled'), /there is a file/],
      ['Document1 - Word', at('Downloads', 'Document1.docx'), /there is a file/],
      ['Untitled 2 - Notes', at('Untitled 2.txt'), /there is a file/],
      ['Untitled 2 - Notes', (dir, home) => { at('.config', 'user-dirs.dirs')(dir, home); writeFileSync(path.join(home, '.config', 'user-dirs.dirs'), 'XDG_DOCUMENTS_DIR="$HOME/Dokumente"\n'); at('Dokumente', 'Untitled 2.txt')(dir, home); }, /Dokumente/],
    ];
    for (const [title, before, why] of cases) {
      const r = await plainSave(title, before);
      expect(r.did, title).toHaveLength(1);
      expect(r.said, title).toMatch(why);
      expect(r.said, title).toMatch(/^Stopped.*its Save was not pressed[\s\S]*window now:/);
    }
  }, 60_000);
  it('Save As is taken from the menu where the app has no keys for it (Geany)', async () => {
    const menus = [node('1', 'menu bar', ''), node('1.0', 'menu', 'File'), node('1.0.7', 'menu item', 'Save'), node('1.0.8', 'menu item', 'Save As...')];
    const file = path.join(folder(), 'g.txt');
    const start: Win = { ...main('fruits.txt - Geany'), menus };
    const run = async (more: UiNode[]) => {
      const a = appWith({ ...start, menus: [...menus, ...more] }, (what, s) => {
        if (what === 'press Save As...') s.win = saveBox();
        if (what === 'press Save') { writeFileSync(file, 'x'); s.win = main('g.txt - Geany'); }
      }, 'Geany');
      await a.read();
      return { said: await (await a.plan([as(file)])).said(), did: a.state.did };
    };
    // Two of them: neither.
    expect((await run([node('1.0.9', 'menu item', 'Save As…')])).did).toHaveLength(1);
    const r = await run([]);
    expect(r.said).toMatch(/^Done: all 4 steps in Geany.*Saved as/);
    expect(r.did.slice(1)).toEqual(['press Save As...', `set Name: = ${file}`, 'press Save']);
  }, 30_000);

  it('“Save as note” is no box for a file’s name: what a person wrote there is asked about', async () => {
    for (const [name, asks] of [['Save as note', true], ['Save as type:', true], ['File names to leave out', true], ['File name:', false], ['Save As:', false]] as const) {
      const a = editor({}, 'Notes', 'doit', { title: 'x', dialog: 'Note', nodes: [node('0', 'dialog', 'x'), node('0.0', 'text area', name, 'their words')] });
      await a.read();
      expect(!!(await a.sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.0', action: 'set_value', value: 'mine', effect: 'reversible' } as never)).overwrite, name).toBe(asks);
    }
  });
  it('a dialog that keeps a preset in the app is none to save a file', async () => {
    const one = (name: string) => isSaveDialog([node('0', 'dialog', name), node('0.0', 'text field', 'Name'), node('0.2', 'button', 'Save')]);
    for (const name of ['Save preset', 'Save Preset As…', 'Save as Template', 'Export profiles', 'Save search', 'Save Theme', 'Vorlage speichern', 'Enregistrer le modèle']) expect(one(name), name).toBe(false);
    for (const name of ['Save', 'Save As', 'Save File', 'Export Image', 'Save Drawing As', 'Save the current workbook as', 'Save “Template.odt” As', '']) expect(one(name), name).toBe(true);
    const a = editor({ opens: () => ({ ...saveBox(), nodes: [node('0', 'dialog', 'Save preset'), node('0.0', 'text field', 'Name'), node('0.2', 'button', 'Save')] }) });
    await a.read();
    expect(await (await a.plan([as(path.join(folder(), 'x.txt'))])).said()).toMatch(/^Stopped at step 2 of 2.*not one FriedLiver knows/);
    expect(a.state.did).toHaveLength(1);
  });
});

describe('text lost in saving', () => {
  const TEXT = "Hi Priya, I've cancelled tomorrow's 1:1 and would like to move it to Thursday.";
  const page = (over: Partial<UiNode>[] = [], title = 'Mail') => ({ title, nodes: [{ id: '0', role: 'window', name: title }, { id: '0.1', role: 'text field', name: 'Subject' }, { id: '0.2', role: 'button', name: 'Save draft' }, ...over.map((n, i) => ({ id: `0.${i + 3}`, role: 'text', name: '', ...n }))] as UiNode[] });
  it('is told, when a draft is saved again without what it held', () => {
    expect(lostInSaving(['0.2'], page([{ name: TEXT }]), page())).toBe(TEXT);
    expect(lostInSaving(['0.2'], page([{ role: 'text field', name: 'Message', value: TEXT }]), page())).toBe(TEXT);
  });
  it('is not, where the text stands elsewhere now, nothing was saved, another page came up, or not all of it was read', () => {
    expect(lostInSaving(['0.2'], page([{ role: 'text field', name: 'Message', value: TEXT.replace(', ', ',\n') }]), page([{ name: TEXT }]))).toBeUndefined();
    expect(lostInSaving(['0.1'], page([{ name: TEXT }]), page())).toBeUndefined();
    expect(lostInSaving(['0.2'], page([{ name: TEXT }]), page([], 'Inbox'))).toBeUndefined();
    expect(lostInSaving(['0.2'], page([{ name: TEXT }]), page([{ name: 'List', more: true }]))).toBeUndefined();
    expect(lostInSaving(['0.2'], page([{ name: 'Draft 1 of 3' }]), page())).toBeUndefined();
  });
});
