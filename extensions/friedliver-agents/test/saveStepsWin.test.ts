// "Save this file as …" in one step on Windows (host/system.ts): a made-up Windows desktop and a made-up C: drive, so these
// run on every host. saveSteps.test.ts has the rest, on a Linux desktop with real files.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UiNode } from '../src/shared/system';
import type { Win } from './helpers/appWindow';
import { winAppWith } from './helpers/winWindow';

/** The drive: a file's bytes, `null` for a folder. Every path that is asked for is kept in `asked`. */
const drive = vi.hoisted(() => ({ on: new Map<string, string | null>(), at: new Map<string, number>(), asked: [] as string[] }));
const put = (file: string, text: string | null) => { drive.on.set(file.toLowerCase(), text); drive.at.set(file.toLowerCase(), Date.now()); };
vi.mock('node:fs/promises', async (real) => {
  const fs = await real<typeof import('node:fs/promises')>();
  const of = (p: unknown) => {
    const file = String(p);
    if (!/^([a-z]:|[\\/]{2})/i.test(file)) return undefined;
    drive.asked.push(file);
    const key = file.toLowerCase().replace(/[\\/]+$/, '');
    if (!drive.on.has(key)) throw Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' });
    return { key, text: drive.on.get(key)! };
  };
  const stat = (own: (p: never) => Promise<unknown>) => async (p: never) => {
    const f = of(p);
    return f ? { isFile: () => f.text !== null, isDirectory: () => f.text === null, size: f.text?.length ?? 0, mtimeMs: drive.at.get(f.key) } : own(p);
  };
  return {
    ...fs,
    stat: stat(fs.stat as never),
    lstat: stat(fs.lstat as never),
    realpath: async (p: never) => (of(p) ? String(p) : fs.realpath(p)),
    readdir: async (p: never, ...more: never[]) => {
      const f = of(p);
      if (!f) return fs.readdir(p, ...more);
      return [...drive.on.keys()].filter((k) => k.startsWith(`${f.key}\\`) && !k.slice(f.key.length + 1).includes('\\')).map((k) => (more.length ? { name: k.slice(f.key.length + 1), isFile: () => drive.on.get(k) !== null } : k.slice(f.key.length + 1)));
    },
    open: async (p: never, ...more: never[]) => {
      const f = of(p);
      return f ? { read: async (b: Buffer) => { b.write(f.text ?? '', 'latin1'); return { buffer: b }; }, close: async () => {} } : fs.open(p, ...more);
    },
  };
});

const DIR = 'C:\\Users\\me\\Work';
afterEach(() => { drive.on.clear(); drive.asked.length = 0; });
const node = (id: string, role: string, name: string, value?: string): UiNode => ({ id, role, name, ...(value === undefined ? {} : { value }) });
const main = (title: string): Win => ({ title, nodes: [node('0', 'window', title), node('0.0', 'text area', 'Text editor', 'milk')] });
const box = (type = 'Text documents (*.txt)'): Win => ({
  title: 'Save As', dialog: 'File name:',
  nodes: [node('0', 'dialog', 'Save As'), node('0.0', 'text field', 'File name:', '*.txt'), node('0.1', 'combo box', 'Save as type:', type), node('0.2', 'button', 'Save'), node('0.3', 'button', 'Cancel')],
});
/** Notepad: asks for a name on Ctrl+Shift+S, and `onSave` is what its Save does. */
async function notepad(o: { title?: string; opens?: (keys: string) => Win | undefined; onSave?: (file: string, s: { win: Win }) => void } = {}) {
  [DIR, 'C:\\Users\\me', 'C:\\Users\\me\\Documents'].forEach((d) => put(d, null));
  const a = winAppWith(main(o.title ?? 'Untitled - Notepad'), (what, s) => {
    if (what.startsWith('keys')) s.win = (o.opens ?? (() => box()))(what) ?? s.win;
    if (what === 'press Save') (o.onSave ?? ((f, st) => { put(f, 'milk'); st.win = main(`${f.split('\\').pop()} - Notepad`); }))(s.win.nodes.find((n) => n.id === '0.0')!.value!, s);
  });
  await a.read();
  return a;
}
const as = (path: string) => [{ do: 'save_as', path, effect: 'reversible' }];

describe('saving in one step on Windows', () => {
  it.each([`${DIR}\\list.txt`, 'c:/Users/me/Work/list.txt', '~\\Work\\list.txt'])('takes a whole path and types it in the box for the name: %s', async (asked) => {
    const a = await notepad();
    const said = (await a.plan(as(asked))).split('\n\n')[0];
    expect(said).toMatch(/^Done: all 3 steps in notepad\..*Saved as “c:\\Users\\me\\Work\\list\.txt”: the file is there now, 4 bytes\./i);
    expect(a.state.did.map((d) => d.toLowerCase())).toEqual([expect.stringMatching(/^keys /), `set file name: = ${DIR}\\list.txt`.toLowerCase(), 'press save']);
  });
  it.each([
    ['C:list.txt', /whole path/], ['\\Users\\me\\Work\\list.txt', /begins with a drive/], ['list.txt', /whole path/],
    ['\\\\server\\share\\list.txt', /Network paths/], ['//server/share/list.txt', /Network paths/], ['\\\\?\\C:\\Users\\me\\Work\\list.txt', /Network paths/], ['\\\\.\\C:\\list.txt', /Network paths/],
    [`${DIR}\\list.txt:hidden`, /alternate data stream/], [`${DIR}\\list.txt::$DATA`, /alternate data stream/],
    [`${DIR}\\CON`, /is a device/], [`${DIR}\\nul.txt`, /is a device/], [`${DIR}\\Com1.log`, /is a device/], ['C:\\AUX\\list.txt', /is a device/],
    [`${DIR}\\list.txt.`, /another file/], [`${DIR}\\list?.txt`, /takes no/],
  ])('refuses what is another place or no file, before it looks for it: %s', async (asked, why) => {
    const a = await notepad();
    drive.asked.length = 0;
    await expect(a.plan(as(asked))).rejects.toThrow(why);
    expect(a.state.did).toEqual([]);
    // Only to look for a file on a share sends the person's login there.
    expect(drive.asked).toEqual([]);
  });
  it('names that only look so are taken', async () => {
    for (const name of ['console.txt', 'null.txt', 'com10.txt', 'a.con.txt']) expect(await (await notepad()).plan(as(`${DIR}\\${name}`)), name).toMatch(/^Done/);
  });
  it('a file that is there is never written over, whatever the case of its name, nor one that comes meanwhile', async () => {
    const a = await notepad();
    put(`${DIR}\\List.txt`, 'theirs');
    await expect(a.plan(as(`${DIR}\\list.TXT`))).rejects.toThrow(/never overwrites/);
    const b = await notepad({ opens: () => { put(`${DIR}\\late.txt`, 'theirs'); return box(); } });
    expect(await b.plan(as(`${DIR}\\late.txt`))).toMatch(/^Stopped at step 2 of 2.*never overwrites/);
    expect(b.state.did).toHaveLength(1);
    expect(drive.on.get(`${DIR}\\late.txt`.toLowerCase())).toBe('theirs');
  });
  it('“saved” is said only of a file that is there and holds something; one under another name is named', async () => {
    const none = await notepad({ onSave: (f, s) => { put(`${f}.txt`, 'milk'); s.win = main('x'); } });
    expect(await none.plan(as(`${DIR}\\list`))).toMatch(/^Stopped at step 4 of 4.*is not there \(new or changed in that folder: “list\.txt”\): do not say that it is saved/);
    const empty = await notepad({ onSave: (f, s) => { put(f, ''); s.win = main('x'); } });
    const said = (await empty.plan(as(`${DIR}\\empty.txt`))).split('\n\n')[0];
    expect(said).toMatch(/is empty \(0 bytes\)/);
    expect(said).not.toContain('Saved as');
  }, 20_000);
  it('its question whether to replace a file is not answered', async () => {
    const a = await notepad({ onSave: (_f, s) => (s.win = { title: 'Confirm Save As', dialog: 'list.txt already exists. Do you want to replace it?', nodes: [node('0', 'dialog', 'Confirm Save As'), node('0.1', 'button', 'Yes'), node('0.2', 'button', 'No')] }) });
    expect(await a.plan(as(`${DIR}\\list.txt`))).toMatch(/^Stopped at step 4 of 4.*asks something before it saves/);
    expect(a.state.did.at(-1)).toBe('press Save');
  });
  it('“Untitled” whose ending Windows hides is not written over with Ctrl+S', async () => {
    const opens = () => undefined;
    const a = await notepad({ opens });
    expect(await a.plan(as(`${DIR}\\list.txt`))).toMatch(/No dialog to save a file came/);
    expect(a.state.did).toHaveLength(2);
    const b = await notepad({ opens });
    put('C:\\Users\\me\\Documents\\Untitled.txt', 'theirs');
    expect(await b.plan(as(`${DIR}\\list.txt`))).toMatch(/its Save was not pressed: there is a file/);
    expect(b.state.did).toHaveLength(1);
  }, 30_000);
});
