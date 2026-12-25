// "Save this file as …" as one step (shared/saveSteps.ts, host/system.ts): only a way to say it. Each part is weighed and
// checked as if asked for alone; a file is never overwritten; and "saved" is said only of a file that is there.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseCall } from '../src/bridge/protocol';
import { jobSteps } from '../src/shared/savedJobs';
import { isSaveDialog, neverSaved, otherType, typesFor } from '../src/shared/saveSteps';
import type { UiNode } from '../src/shared/system';
import { appWith, type Win } from './helpers/appWindow';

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
function editor(o: Way = {}, app = 'Notes', mode: 'doit' | 'careful' = 'doit', win = main()) {
  return appWith(win, (what, s) => {
    if (what.startsWith('keys')) s.win = (o.opens ?? ((k) => (/shift/i.test(k) ? saveBox() : undefined)))(what) ?? s.win;
    else if (what === 'press Save') {
      const file = s.win.nodes.find((n) => n.role === 'text field')?.value ?? '';
      (o.onSave ?? ((f, st) => { writeFileSync(f, 'milk'); st.win = main(path.basename(f)); }))(file, s);
    } else o.onOther?.(what, s);
  }, app, mode);
}
const as = (file: string, more: object = {}) => ({ do: 'save_as', path: file, effect: 'reversible', ...more });

describe('saving a document under a name in one step', () => {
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
});

describe('what it never does by itself', () => {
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
