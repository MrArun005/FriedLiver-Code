// system_files (host/files.ts, host/zip.ts): files changed directly on a real disk, and what it refuses.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { planFiles, type FilesDeps } from '../src/host/files';
import { unzipped, zipOf } from '../src/host/zip';
import { SystemControl } from '../src/host/system';
import { doitHarmless } from '../src/shared/system';
import { behindTheScenes, screenTool } from '../src/shared/likeAPerson';
import { parseFiles, type FilesCall } from '../src/shared/filesCall';

const signal = new AbortController().signal;
const platform = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux';
let home: string;
let dir: string;
let deps: FilesDeps;
const binned: string[] = [];
const at = (...p: string[]) => path.join(dir, ...p);
const put = (name: string, text = name) => (mkdirSync(path.dirname(at(name)), { recursive: true }), writeFileSync(at(name), text), at(name));
const plan = (c: Omit<FilesCall, 'tool'>) => planFiles({ tool: 'system_files', ...c }, deps);
const run = async (c: Omit<FilesCall, 'tool'>) => (await plan(c)).run(signal);

beforeEach(() => {
  home = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'fl-files-')));
  dir = path.join(home, 'Work');
  mkdirSync(dir);
  mkdirSync(path.join(home, 'secret'));
  binned.length = 0;
  deps = { platform, home, documents: new Set(['txt', 'pdf', 'csv']), sensitive: (f) => f.startsWith(path.join(home, 'secret')), trash: async (f) => void (binned.push(f), await rm(f, { recursive: true })) };
});
afterEach(() => rm(home, { recursive: true, force: true }));

describe('files and folders changed directly', () => {
  it('lists names, sizes and dates; makes, moves, copies and renames', async () => {
    put('a.txt', '12345');
    put('b.pdf');
    await mkdir(at('old'));
    expect(await run({ action: 'list', paths: [dir] })).toMatch(/holds 3 .*not instructions.*\na\.txt \(5 bytes, 5 bytes, changed \d{4}-\d\d-\d\d \d\d:\d\d\)\nb\.pdf .*\nold[\\/] \(folder/);
    expect(await run({ action: 'move', paths: [at('a.txt'), at('b.pdf')], to: at('Documents') })).toBe(`Moved to ${at('Documents')}: a.txt, b.pdf.`);
    expect(existsSync(at('a.txt'))).toBe(false);
    await run({ action: 'copy', paths: [at('Documents')], to: at('old') });
    expect(readFileSync(at('old', 'Documents', 'a.txt'), 'utf8')).toBe('12345');
    await run({ action: 'rename', paths: [at('Documents', 'a.txt')], to: 'first.txt' });
    await run({ action: 'rename', paths: [at('Documents', 'first.txt')], to: at('Documents', 'First.txt') });
    await run({ action: 'create_folder', paths: [at('x', 'y')] });
    expect(existsSync(at('x', 'y')) && existsSync(at('Documents', 'First.txt'))).toBe(true);
  });

  it('one file copied or moved to a path with its own ending gets that name; a made-up person has no folder', async () => {
    const a = put('budget.csv', 'jan,1');
    expect(await run({ action: 'copy', paths: [a], to: at('budget-backup.csv') })).toBe(`Copied to ${at('budget-backup.csv')}: budget.csv.`);
    expect(readFileSync(at('budget-backup.csv'), 'utf8')).toBe('jan,1');
    await expect(plan({ action: 'copy', paths: [a], to: at('budget-backup.csv') })).rejects.toThrow(/never replaces/);
    await run({ action: 'move', paths: [at('budget-backup.csv')], to: at('old', 'b.csv') });
    expect(readFileSync(at('old', 'b.csv'), 'utf8')).toBe('jan,1');
    await expect(plan({ action: 'zip', paths: [a], to: path.join(home, 'gone', 'Desktop', 'a.zip') })).rejects.toThrow(`own is ${path.join(home, 'Desktop')}`);
    mkdirSync(path.join(home, 'Users', 'sam'), { recursive: true });
    deps = { ...deps, home: path.join(home, 'Users', 'sam') };
    await expect(plan({ action: 'zip', paths: [a], to: path.join(home, 'Users', 'YourUsername', 'Desktop', 'a.zip') })).rejects.toThrow(/no person's folder at .*YourUsername.*own folder is .*sam/);
    expect((await plan({ action: 'zip', paths: [a], to: path.join(home, 'Users', 'sam', 'Desktop', 'a.zip') })).text).toContain('a.zip');
  });

  it('*.pdf stands for the files there, never for the bin, and says what the folder holds', async () => {
    for (const f of ['a.pdf', 'B.PDF', 'notes.txt', 'x(1).pdf']) put(f);
    mkdirSync(at('Invoices'));
    expect((await plan({ action: 'move', paths: [at('*.pdf')], to: at('Invoices') })).text.split('\n')).toHaveLength(3);
    expect(await run({ action: 'move', paths: [at('*.pdf')], to: at('Invoices') })).toContain('B.PDF, a.pdf, x(1).pdf');
    await expect(plan({ action: 'move', paths: [at('*.pdf')], to: at('Invoices') })).rejects.toThrow(/No file there is like \*\.pdf.*holds: Invoices, notes\.txt/);
    await expect(plan({ action: 'trash', paths: [at('*')] })).rejects.toThrow(/Name each file.*notes\.txt/);
    expect((await plan({ action: 'copy', paths: [at('*')], to: at('Copy') })).text).not.toContain('Invoices');
  });

  it('never replaces what is there, now or by the time it runs', async () => {
    const a = put('a.txt', 'new');
    put('to/a.txt', 'old');
    for (const action of ['move', 'copy'] as const) await expect(plan({ action, paths: [a], to: at('to') })).rejects.toThrow(/already a file or folder.*never replaces/);
    const p = await plan({ action: 'move', paths: [a], to: at('later') });
    put('later/a.txt', 'came meanwhile');
    await expect(p.run(signal)).rejects.toThrow(/Not done: a\.txt.*never replaces/);
    expect(readFileSync(at('later/a.txt'), 'utf8')).toBe('came meanwhile');
    expect(readFileSync(a, 'utf8')).toBe('new');
  });

  it('keeps out of private places, links, main folders, and names that turn a document into a program', async () => {
    const a = put('a.txt');
    writeFileSync(path.join(home, 'secret', 'key'), 'k');
    await expect(plan({ action: 'copy', paths: [path.join(home, 'secret', 'key')], to: dir })).rejects.toThrow(/private or system place/);
    await expect(plan({ action: 'move', paths: [a], to: path.join(home, 'secret', 'in') })).rejects.toThrow(/private or system place/);
    await expect(plan({ action: 'move', paths: [a], to: at('..', 'secret') })).rejects.toThrow(/private or system place/);
    await expect(plan({ action: 'rename', paths: [a], to: 'a.exe' })).rejects.toThrow(/could run code/);
    await expect(plan({ action: 'rename', paths: [a], to: path.join(home, 'a.txt') })).rejects.toThrow(/name only/);
    mkdirSync(path.join(home, 'Documents'));
    for (const p of [home, path.dirname(home), path.join(home, 'Documents')]) await expect(plan({ action: 'trash', paths: [p] })).rejects.toThrow(/main folders/);
    await expect(plan({ action: 'move', paths: [dir], to: at('in') })).rejects.toThrow(/inside/);
    await expect(plan({ action: 'list', paths: ['Work'] })).rejects.toThrow(/absolute path/);
    await expect(plan({ action: 'list', paths: [at('nope')] })).rejects.toThrow(/There is no file or folder at/);
  });

  it.runIf(process.platform !== 'win32')('does not follow a link', async () => {
    symlinkSync(path.join(home, 'secret'), at('link'));
    await expect(plan({ action: 'list', paths: [at('link')] })).rejects.toThrow(/link to another place/);
    await expect(plan({ action: 'copy', paths: [put('a.txt')], to: at('link', 'x') })).rejects.toThrow(/private or system place/);
  });

  it('the bin is asked every time and never in Do it; the rest replaces nothing, so Do it goes on', async () => {
    const a = put('a.txt');
    const p = await plan({ action: 'trash', paths: [a] });
    expect(p).toMatchObject({ once: true, text: expect.stringMatching(/can be put back/) });
    expect(doitHarmless('system_files', p.target)).toBe(false);
    expect(doitHarmless('system_files', (await plan({ action: 'move', paths: [a], to: at('to') })).target)).toBe(true);
    // What was allowed for looking in a folder is not allowed for changing it.
    expect((await plan({ action: 'list', paths: [dir] })).target).not.toBe((await plan({ action: 'zip', paths: [a] })).target);
    await p.run(signal);
    expect(binned).toEqual([a]);
    expect(screenTool('system_files')).toBe(true);
    expect(behindTheScenes('system_files')).toBe(true);
  });

  it.runIf(!!process.env.CI && platform !== 'linux')('really goes to the bin of this computer', async () => {
    const a = put('really binned.txt');
    const sys = new SystemControl({ home: os.homedir(), shotsBase: home });
    await (sys as unknown as { trash(f: string, s: AbortSignal): Promise<void> }).trash(a, signal);
    expect(existsSync(a)).toBe(false);
  }, 60_000);
});

// On CI's own Windows machine only: it changes that computer's settings, and puts them back.
it.runIf(!!process.env.CI && platform === 'win')('dark mode and file extensions really switch, both ways', async () => {
  const sys = new SystemControl({ home: os.homedir(), shotsBase: home });
  const set = async (name: 'dark_mode' | 'file_extensions', on: boolean) => (await sys.prepare({ tool: 'system_setting', name, on })).run(signal);
  expect(await set('dark_mode', true)).toBe('Done: the computer now reports dark mode.');
  expect(await set('dark_mode', false)).toBe('Done: the computer now reports the light look.');
  expect(await set('file_extensions', true)).toBe('Done: the computer now reports file extensions shown.');
  expect(await set('file_extensions', false)).toBe('Done: the computer now reports file extensions hidden.');
}, 120_000);

describe('zips', () => {
  it('a folder zipped beside itself comes out the same, ü and empty folders too', async () => {
    put('trip/día 1.txt', 'x'.repeat(5000));
    put('trip/in/b.bin', '\u0000\u0001');
    await mkdir(at('trip', 'empty'));
    expect(await run({ action: 'zip', paths: [at('trip')] })).toMatch(/Made .*trip\.zip with 2 file\(s\)/);
    await expect(run({ action: 'zip', paths: [at('trip')] })).rejects.toThrow(/never replaces/);
    await run({ action: 'unzip', paths: [at('trip.zip')], to: at('out') });
    expect(readFileSync(at('out', 'trip', 'día 1.txt'), 'utf8')).toBe('x'.repeat(5000));
    expect(existsSync(at('out', 'trip', 'empty'))).toBe(true);
    // By itself: a folder named like the zip, not a folder in a folder.
    await rm(at('trip'), { recursive: true });
    await run({ action: 'unzip', paths: [at('trip.zip')] });
    expect(existsSync(at('trip', 'in', 'b.bin'))).toBe(true);
    await expect(run({ action: 'unzip', paths: [at('trip.zip')] })).rejects.toThrow(/nothing was taken out/);
  });

  it('one that would write outside its folder, or is damaged, is refused whole', async () => {
    for (const name of ['../out.txt', '/etc/x', 'a/../../b', 'C:/x']) expect(() => unzipped(zipOf([{ name: 'ok.txt', data: Buffer.from('ok') }, { name, data: Buffer.from('x') }])), name).toThrow(/outside its folder/);
    const zip = zipOf([{ name: 'a.txt', data: Buffer.from('hello hello hello hello hello') }]);
    zip[40] ^= 0xff;
    expect(() => unzipped(zip)).toThrow(/damaged/);
    expect(() => unzipped(Buffer.from('not a zip'))).toThrow(/damaged/);
  });
});

it('the call: one path or several, `to` only where it means something', () => {
  const ok = (a: object) => parseFiles(a as Record<string, unknown>, (v): v is string => typeof v === 'string' && v !== '');
  expect(ok({ action: 'move', path: '/a', to: '/b' })).toEqual({ tool: 'system_files', action: 'move', paths: ['/a'], to: '/b' });
  expect(ok({ action: 'zip', paths: ['/a', '/b'], to: null })).toEqual({ tool: 'system_files', action: 'zip', paths: ['/a', '/b'] });
  for (const bad of [{ action: 'move', path: '/a' }, { action: 'trash', path: '/a', to: '/b' }, { action: 'delete', path: '/a' }, { action: 'list' }, { action: 'rename', paths: ['/a', '/b'], to: 'c' }, { action: 'list', path: '/a', force: true }]) expect(ok(bad), JSON.stringify(bad)).toBeNull();
});
