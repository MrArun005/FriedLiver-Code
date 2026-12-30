// system_table (shared/tableCall.ts, host/files.ts planTable): spreadsheet files sorted and added up, exactly.
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { planTable, type FilesDeps } from '../src/host/files';
import { doitHarmless } from '../src/shared/system';
import { parseTable, tableDone, type TableCall } from '../src/shared/tableCall';

const isName = (v: unknown): v is string => typeof v === 'string' && !!v;
const call = (c: Omit<TableCall, 'tool' | 'path'>): TableCall => ({ tool: 'system_table', path: '/x/a.csv', ...c });
const done = (text: string, c: Omit<TableCall, 'tool' | 'path'>) => tableDone(call(c), text);

describe('what a call may hold', () => {
  it('takes what the action needs and nothing else', () => {
    const ok = (a: object) => parseTable({ path: '/x/a.csv', ...a }, isName);
    expect(ok({ action: 'sort', column: 'Date', order: 'down', by: null })).toEqual(call({ action: 'sort', column: 'Date', order: 'down' }));
    expect(ok({ action: 'total' })).toEqual(call({ action: 'total' }));
    expect(ok({ action: 'add_column', column: 'Cost', left: 'a', op: 'times', right: 'b' })).toBeTruthy();
    for (const bad of [{ action: 'sort' }, { action: 'sort', column: 'a', order: 'sideways' }, { action: 'sums' }, { action: 'add_column', column: 'c', left: 'a', op: 'divided', right: 'b' }, { action: 'total', by: 'x' }, { action: 'erase' }]) expect(ok(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('a row more', () => {
  const text = 'Item,Price,Date\nToaster,39.00,2026-11-02\nBlender,89.00,2026-12-01\n';
  it('goes to the bottom, above a Total row, and every other cell stays as it was written', () => {
    expect(done(text, { action: 'add_row', values: ['Blender, red', '74.50', '2026-12-30'] }).text).toBe(`${text}"Blender, red",74.50,2026-12-30\n`);
    expect(done('a;b\r\nx;1,50\r\nTotal;1,50', { action: 'add_row', values: ['y', '2,00'] }).text).toBe('a;b\r\nx;1,50\r\ny;2,00\r\nTotal;1,50\r\n');
  });
  it('is refused with another number of cells, with nothing in it, or with a formula', () => {
    expect(() => done(text, { action: 'add_row', values: ['Blender', '1'] })).toThrow(/3 cells .* and this one has 2/);
    expect(() => done(text, { action: 'add_row', values: ['', ' ', ''] })).toThrow(/empty/);
    for (const v of ['=1+1', '@SUM(A1)', '+cmd|x', '-A1']) expect(() => done(text, { action: 'add_row', values: [v, '1', '2'] }), v).toThrow(/formula/);
    expect(done(text, { action: 'add_row', values: ['Refund', '-3.50', '+47 22 33'] }).text).toContain('Refund,-3.50,+47 22 33');
  });
  it('takes its cells and nothing else', () => {
    const ok = (a: object) => parseTable({ path: '/x/a.csv', action: 'add_row', ...a }, isName);
    expect(ok({ values: ['a', ''] })).toEqual(call({ action: 'add_row', values: ['a', ''] }));
    for (const bad of [{}, { values: [] }, { values: 'a' }, { values: [1] }, { values: ['a\nb'] }, { values: ['a'], column: 'x' }]) expect(ok(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('sorting', () => {
  it('keeps the first row, every cell as written, and the line ends', () => {
    const text = '\ufeffFirst,Last,Phone\r\nBo,"Smith, Jr",007\r\nAl,adams,"01 ""x"""\r\nCy,Smith,3\r\n';
    expect(done(text, { action: 'sort', column: 'last' }).text).toBe('\ufeffFirst,Last,Phone\r\nAl,adams,"01 ""x"""\r\nCy,Smith,3\r\nBo,"Smith, Jr",007\r\n');
  });
  it('numbers as numbers, dates as dates, empty ones last, a Total row stays under them', () => {
    expect(done('a,n\nx,10\ny,9.5\nz,\nw,-1\nTotal,18.5', { action: 'sort', column: 'n', order: 'down' }).text).toBe('a,n\nx,10\ny,9.5\nw,-1\nz,\nTotal,18.5');
    expect(done('d\t#\n25/01/2026\t1\n03/02/2025\t2\n', { action: 'sort', column: 'd' }).text).toBe('d\t#\n03/02/2025\t2\n25/01/2026\t1\n');
    expect(done('d,x\n5 March 2026,1\nJan 9 2026,2\n', { action: 'sort', column: 'd' }).text).toBe('d,x\nJan 9 2026,2\n5 March 2026,1\n');
    expect(() => done('d,x\n03/02/2025,1\n01/05/2025,2\n', { action: 'sort', column: 'd' })).toThrow(/two ways/);
  });
  it('says the columns there are, and leaves a broken file alone', () => {
    expect(() => done('a,b\n1,2\n', { action: 'sort', column: 'c' })).toThrow('no column “c”. The columns are “a”, “b”');
    expect(() => done('a,b\n1,2,3\n', { action: 'total' })).toThrow(/Row 2 has 3 cells/);
    expect(() => done('a,b\n1,"2\n', { action: 'total' })).toThrow(/never closed/);
  });
});

describe('sums', () => {
  it('are exact and written as the column is', () => {
    expect(done('Bill,Cost\nA,0.10\nB,0.20\nC,1200.00', { action: 'total' }).text).toBe('Bill,Cost\nA,0.10\nB,0.20\nC,1200.00\nTotal,1200.30\n');
    expect(done('Bill;Cost\nA;1.200,50 \nB;0,25\n', { action: 'total' }).text).toContain('\nTotal;1200,75\n');
    expect(done('n,Bill\n"$1,234.50",A\n$5.50,B\n', { action: 'total', column: 'n' }).text).toContain('\n$1240.00,Total\n');
    expect(() => done('a,b\n1,2\n', { action: 'total' })).toThrow(/Several columns/);
    expect(() => done('a,b\nx,2\ny,n/a\n', { action: 'total', column: 'b' })).toThrow(/plain number/);
    expect(() => done('a,b\nx,2\nTotal,2\n', { action: 'total', column: 'b' })).toThrow(/already a Total row/);
  });
  it('for each group, with the highest; the file is not touched', () => {
    const r = done('Month,State,Amount\nJan,CA,1.5\nJan,NY,2\nFeb,CA,4\n', { action: 'sums', column: 'Amount', by: 'State' });
    expect(r.text).toBeUndefined();
    expect(r.said).toContain('CA: 5.5\nNY: 2\nTotal: 7.5\nHighest: CA (5.5)');
  });
  it('a column from two others, then sorted, then totalled', () => {
    let text = 'Item,Quantity,Price\nA,2,3.50\nB,10,1.25\nC,1.5,2.50\n';
    for (const c of [{ action: 'add_column', column: 'Cost', left: 'Quantity', op: 'times', right: 'Price' }, { action: 'sort', column: 'Cost', order: 'down' }, { action: 'total', column: 'Cost' }] as const) text = done(text, c).text!;
    expect(text).toBe('Item,Quantity,Price,Cost\nB,10,1.25,12.50\nA,2,3.50,7.00\nC,1.5,2.50,3.75\nTotal,,,23.25\n');
  });
});

describe('on the disk', () => {
  let home: string;
  let deps: FilesDeps;
  const binned: [string, string][] = [];
  const signal = new AbortController().signal;
  beforeEach(() => {
    home = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'fl-table-')));
    binned.length = 0;
    deps = { platform: process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux', home, documents: new Set(), sensitive: () => false, trash: async (f) => void (binned.push([path.basename(f), readFileSync(f, 'latin1')]), await rm(f)) };
  });
  afterEach(() => rm(home, { recursive: true, force: true }));
  const file = (text: string, name = 'a.csv') => (writeFileSync(path.join(home, name), text, 'latin1'), path.join(home, name));

  it('puts the file as it was in the bin, then writes the new one, in its own encoding', async () => {
    const f = file('n,x\n2,caf\u00e9\n1,b\n');
    const p = await planTable({ ...call({ action: 'sort', column: 'n' }), path: f }, deps);
    expect(readFileSync(f, 'latin1')).toBe('n,x\n2,caf\u00e9\n1,b\n');
    expect(await p.run(signal)).toMatch(/Saved in .*“a \(before\)\.csv”/s);
    expect(readFileSync(f, 'latin1')).toBe('n,x\n1,b\n2,caf\u00e9\n');
    expect(binned).toEqual([['a (before).csv', 'n,x\n2,caf\u00e9\n1,b\n']]);
    expect(readdirSync(home)).toEqual(['a.csv']);
    expect(doitHarmless('system_table', p.target)).toBe(true);
    expect(await (await planTable({ ...call({ action: 'sort', column: 'n' }), path: f }, deps)).run(signal)).toMatch(/already so/);
  });
  it('changes nothing when the bin does not take the copy, when the file changed meanwhile, or for another kind of file', async () => {
    const f = file('n,x\n2,a\n1,b\n');
    const sort = { ...call({ action: 'sort', column: 'n' }), path: f };
    await expect((await planTable(sort, { ...deps, trash: () => Promise.reject(new Error('no bin')) })).run(signal)).rejects.toThrow(/Nothing was changed.*no bin/);
    expect(readFileSync(f, 'latin1')).toBe('n,x\n2,a\n1,b\n');
    expect(readdirSync(home)).toEqual(['a.csv']);
    const p = await planTable(sort, deps);
    file('n,x\n5,mine\n1,b\n');
    await expect(p.run(signal)).rejects.toThrow(/changed meanwhile/);
    await expect(planTable({ ...sort, path: home }, deps)).rejects.toThrow(/is a folder\. The spreadsheet files in it: .*a\.csv/);
    await expect(planTable({ ...sort, path: file('PK', 'a.xlsx') }, deps)).rejects.toThrow(/\.csv and \.tsv files only/);
  });
});
