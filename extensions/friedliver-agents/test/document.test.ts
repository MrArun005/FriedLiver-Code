// system_document (shared/documentCall.ts, host/files.ts planDocument, host/officeHelper.ts): documents changed by LibreOffice with no window.
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { planDocument, type FilesDeps, type OfficeJob } from '../src/host/files';
import { zipOf } from '../src/host/zip';
import { officePrograms, officeWorker } from '../src/host/office';
import { spawnRunner, systemPlatform } from '../src/host/system';
import { documentProblem, parseDocument, type DocumentCall, type DocumentStep } from '../src/shared/documentCall';

const isName = (v: unknown): v is string => typeof v === 'string' && !!v;
const go = new AbortController().signal;
const HERE = systemPlatform(process.platform) ?? 'linux';
let dir: string;
beforeEach(() => void (dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'fl-document-')))));
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('what a call may hold', () => {
  const why = (file: string, ...steps: object[]) => documentProblem({ path: file, steps });
  it('takes each step with what it needs, and says what is wrong with one', () => {
    expect(why('/x/a.ods', { do: 'cells', at: 'A1', rows: [['a', 1, null, true]] }, { do: 'sort', by: 'Revenue', descending: true }, { do: 'freeze', rows: 1, sheet: null })).toBeUndefined();
    expect(why('/x/a.odt', { do: 'write', text: '# Goal\nWords' }, { do: 'format', find: ['A', 'B'], as: 'Heading 1' })).toBeUndefined();
    expect(why('/x/a.odp', { do: 'slides', slides: [{ title: 'One', lines: ['a'] }] })).toBeUndefined();
    expect(why('/x/a.ods', { do: 'write', text: 'x' })).toMatch(/step 1 “write” is not one for this file, which takes cells, sort/);
    expect(why('/x/a.ods', { do: 'sort' })).toMatch(/needs `by`/);
    expect(why('/x/a.ods', { do: 'sort', by: 'A', run: 'x' })).toMatch(/takes no `run`/);
    expect(why('/x/a.ods', { do: 'cells', at: 'A1' })).toMatch(/needs `rows` or `fill`/);
    expect(why('/x/a.ods', { do: 'pivot', rows: ['A'] })).toMatch(/one of `sum`/);
    expect(why('/x/a.ods', { do: 'constructor' })).toMatch(/is not one/);
    expect(why('/x/a.sh', { do: 'cells', at: 'A1', rows: [['x']] })).toMatch(/works on \.ods/);
    expect(documentProblem({ path: '/x/a.ods', save_as: '/x/a.sh' })).toMatch(/can be saved as/);
  });
  it('is read whole or not at all', () => {
    expect(parseDocument({ path: '/x/a.ods', steps: null, save_as: null }, isName)).toEqual({ tool: 'system_document', path: '/x/a.ods' });
    expect(parseDocument({ path: '/x/a.ods', steps: [{ do: 'sort' }] }, isName)).toBeNull();
    expect(parseDocument({ path: '/x/a.ods', macro: 'x' }, isName)).toBeNull();
  });
});

describe('the file itself', () => {
  let binned: string[];
  let jobs: OfficeJob[];
  let during: () => void;
  const deps = (): FilesDeps => ({
    platform: HERE, home: dir, documents: new Set(), sensitive: (f) => f.includes('.ssh'),
    trash: async (f) => { binned.push(path.basename(f)); await rm(f); },
    office: async (job) => { jobs.push(job); during(); return { holds: 'cells', notes: [], ...(job.as ? { bytes: Buffer.from(`new ${job.as}`) } : {}) }; },
  });
  beforeEach(() => { binned = []; jobs = []; during = () => undefined; });
  const plan = (c: Omit<DocumentCall, 'tool'>, d = deps()) => planDocument({ tool: 'system_document', ...c }, d);
  const steps: DocumentStep[] = [{ do: 'cells', at: 'A1', rows: [['x']] }];
  const at = (n: string) => path.join(dir, n);

  it('is replaced only once LibreOffice is done, and the one before goes to the bin', async () => {
    writeFileSync(at('a.ods'), 'old');
    const p = await plan({ path: at('a.ods'), steps });
    expect(p.text).toContain('cells: at A1, rows [["x"]]');
    expect(p.text).toMatch(/goes to the (?:Trash|Recycle Bin)/);
    expect(readFileSync(at('a.ods'), 'utf8')).toBe('old');
    expect(await p.run(go)).toMatch(/Done: all 1 steps.*“a \(before\)\.ods”/);
    expect(readFileSync(at('a.ods'), 'utf8')).toBe('new ods');
    expect(binned).toEqual(['a (before).ods']);
  });
  it('is left alone when it changed meanwhile, is open in an app, or LibreOffice fails', async () => {
    writeFileSync(at('a.ods'), 'old');
    during = () => writeFileSync(at('a.ods'), 'theirs');
    await expect((await plan({ path: at('a.ods'), steps })).run(go)).rejects.toThrow(/changed meanwhile/);
    expect(readFileSync(at('a.ods'), 'utf8')).toBe('theirs');
    during = () => { throw new Error('Nothing was changed. no'); };
    await expect((await plan({ path: at('a.ods'), steps })).run(go)).rejects.toThrow(/Nothing was changed/);
    during = () => writeFileSync(at('.~lock.a.ods#'), '');
    await expect((await plan({ path: at('a.ods'), steps })).run(go)).rejects.toThrow(/open in an app/);
    await expect(plan({ path: at('a.ods'), steps })).rejects.toThrow(/open in an app/);
    expect(readFileSync(at('a.ods'), 'utf8')).toBe('theirs');
    expect(readdirSync(dir).sort()).toEqual(['.~lock.a.ods#', 'a.ods']);
    // Only read, or saved as another: its window does not matter.
    expect(await (await plan({ path: at('a.ods') })).run(go)).toMatch(/holds:/);
    await (await plan({ path: at('a.ods'), save_as: at('a.pdf') })).run(go);
    expect(readFileSync(at('a.pdf'), 'utf8')).toBe('new pdf');
  });
  it('makes a new one, and never writes over another', async () => {
    await (await plan({ path: at('n.odt'), steps: [{ do: 'write', text: 'x' }] })).run(go);
    expect(jobs[0].bytes).toBeUndefined();
    expect(readFileSync(at('n.odt'), 'utf8')).toBe('new odt');
    writeFileSync(at('b.odt'), 'mine');
    await expect(plan({ path: at('n.odt'), save_as: at('b.odt') })).rejects.toThrow(/already a file/);
    const late = await plan({ path: at('n.odt'), save_as: at('c.odt') });
    writeFileSync(at('c.odt'), 'mine');
    await expect(late.run(go)).rejects.toThrow();
    expect(readFileSync(at('c.odt'), 'utf8')).toBe('mine');
    await expect(plan({ path: at('none.odt') })).rejects.toThrow(/no file/);
    await expect(plan({ path: at('.ssh/a.odt'), steps: [{ do: 'write', text: 'x' }] })).rejects.toThrow();
  });
  it('says to use the app where there is no LibreOffice', async () => {
    await expect(plan({ path: at('a.ods'), steps }, { ...deps(), office: undefined })).rejects.toThrow(/open it with system_open/);
  });
});

const at = officePrograms(HERE);
// Everywhere with LibreOffice (on Linux with python3-uno too); CI's documents job says it must be there.
const has = existsSync(at.soffice) && existsSync(at.python) && (HERE !== 'linux' || existsSync('/usr/lib/python3/dist-packages/uno.py'));
it.runIf(process.env.FRIEDLIVER_OFFICE === '1')('LibreOffice is on this machine', () => expect(has, JSON.stringify(at)).toBe(true));
describe.skipIf(!has)('LibreOffice itself', () => {
  const plan = async (c: Omit<DocumentCall, 'tool'>) =>
    planDocument({ tool: 'system_document', ...c }, {
      platform: HERE, home: dir, documents: new Set(), sensitive: () => false, trash: (f) => rm(f), office: await officeWorker(HERE, process.env, spawnRunner(HERE), path.resolve(__dirname, '../bin/friedliver-office')),
    });
  const run = async (c: Omit<DocumentCall, 'tool'>) => (await plan(c)).run(go);
  it('does a sheet: cells, formulas, sorting, looks, freezing, a rule, a chart and a pivot table by month', async () => {
    const said = await run({
      path: path.join(dir, 's.ods'),
      steps: [
        { do: 'cells', at: 'A1', rows: [['Date', 'Region', 'Revenue', 'Late'], ['2026-01-05', 'North', 120.5, 3], ['2026-02-07', 'South', 80, 45], ['2026-02-09', 'North', 60, 31]] },
        { do: 'sort', by: 'Revenue' },
        { do: 'cells', at: 'A5', rows: [['Total', null, '=SUM(C2:C4)']] },
        { do: 'cells', at: 'E2:E4', fill: '=IF(D2>30,1,0)' },
        { do: 'format', range: '1', bold: true },
        { do: 'freeze', rows: 1 },
        { do: 'highlight', range: 'Late', when: '>30', background: '#ff0000' },
        { do: 'chart', range: 'B1:C4', type: 'bar', title: 'By region' },
        { do: 'pivot', rows: ['Region'], columns: ['Date by month'], sum: 'Revenue' },
      ],
    });
    expect(said).toMatch(/2\t2026-02-09\tNorth\t60\t31\t1 \{=IF\(D2>30;1;0\)\}/);
    expect(said).toContain('260.5 {=SUM(C2:C4)}');
    expect(said).toContain('**Date**\t**Region**');
    expect(said).toMatch(/bar chart “By region” of B1:C4/);
    expect(said).toContain('frozen: 1 rows, 0 columns');
    expect(said).toMatch(/highlight .*over 30 \(background #ff0000\)/);
    expect(said).toMatch(/North\t120\.5\t60\t\*\*180\.5\*\*/);
  }, 90_000);
  it('takes a column by its name also when that reads like a cell, and a row by its number', async () => {
    const said = await run({ path: path.join(dir, 'q.ods'), steps: [{ do: 'cells', at: 'A1', rows: [['Who', 'Q1'], ['a', 2], ['b', 1]] }, { do: 'sort', by: 'Q1' }, { do: 'format', range: '1', bold: true }] });
    expect(said).toContain('1\t**Who**\t**Q1**\n2\tb\t1\n3\ta\t2');
  }, 90_000);
  it('does a text and a presentation, and saves one as another kind', async () => {
    const t = path.join(dir, 't.odt');
    const said = await run({ path: t, steps: [{ do: 'write', text: '# Goal\nGet **more** users.\n1. one\nEnd' }, { do: 'format', find: ['End'], as: 'Heading 1' }, { do: 'format', font: 'Times New Roman', size: 12, spacing: 2 }, { do: 'contents' }] });
    expect(said).toMatch(/\[Heading 1.*\] Goal/);
    expect(said).toMatch(/spacing 2; bold: more\] Get more users\./);
    expect(said).toMatch(/\[Heading 1.*\] End/);
    expect(said).toContain('Contents tables: 1');
    await run({ path: t, save_as: path.join(dir, 't.pdf') });
    expect(readFileSync(path.join(dir, 't.pdf')).subarray(0, 5).toString()).toBe('%PDF-');
    expect(await run({ path: path.join(dir, 'p.odp'), steps: [{ do: 'slides', slides: [{ title: 'One', lines: ['a', 'b'] }, { title: 'Two', lines: ['c'] }, { title: 'Alone', lines: [] }] }] })).toMatch(/Slide 1: One \| a \/ b\nSlide 2: Two \| c\nSlide 3: Alone/);
  }, 90_000);
  it('leaves a .csv as it was but for what changes: its separator, 80.00, 007 and its dates', async () => {
    const f = path.join(dir, 'b.csv');
    writeFileSync(f, 'Code;Sum;When;Dec\n007;80.00;1/2/2026;\n012;390.10;11/30/2026;\n');
    await run({ path: f, steps: [{ do: 'cells', at: 'D2', rows: [[129.95], ['=B3+1']] }, { do: 'sort', by: 'Sum', descending: true }] });
    expect(readFileSync(f, 'utf8')).toBe('Code;Sum;When;Dec\n012;390.10;11/30/2026;391.1\n007;80.00;1/2/2026;129.95\n');
    writeFileSync(f, '\uFEFFA,B\r\n1,"two\nlines"\r\n');
    await run({ path: f, steps: [{ do: 'cells', at: 'A3', rows: [[2, 'x']] }] });
    expect(readFileSync(f, 'utf8')).toBe('\uFEFFA,B\r\n1,"two\nlines"\r\n2,x\r\n');
    await expect(run({ path: f, steps: [{ do: 'freeze', rows: 1 }] })).rejects.toThrow(/would be lost/);
  }, 90_000);
  it('works on files other programs made: an .ods of nothing but its cells, and not one that is no document', async () => {
    const f = path.join(dir, 'o.ods');
    const xml = '<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="A"><table:table-row><table:table-cell office:value-type="string"><text:p>Who</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>';
    const type = 'application/vnd.oasis.opendocument.spreadsheet';
    const list = `<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="${type}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
    writeFileSync(f, zipOf([['mimetype', type], ['content.xml', xml], ['META-INF/manifest.xml', list]].map(([name, text]) => ({ name, data: Buffer.from(text) }))));
    expect(await run({ path: f })).toContain('1\tWho');
    expect(await run({ path: f, steps: [{ do: 'cells', at: 'A2', rows: [['Ann']] }, { do: 'freeze', rows: 1 }] })).toMatch(/frozen: 1 rows[^]*2\tAnn/);
    expect(await run({ path: f, steps: [{ do: 'cells', at: 'A3', rows: [['Bo']] }] })).toContain('frozen: 1 rows');
    writeFileSync(path.join(dir, 'bad.xlsx'), Buffer.from([0x50, 0x4b, 3, 4, 9, 9, 9]));
    await expect(run({ path: path.join(dir, 'bad.xlsx'), steps: [{ do: 'freeze', rows: 1 }] })).rejects.toThrow(/Nothing was changed/);
  }, 90_000);
  it('writes no formula that reaches out, and then changes nothing', async () => {
    const f = path.join(dir, 'x.csv');
    writeFileSync(f, 'a,b\n1,2\n');
    for (const bad of ['=WEBSERVICE("http://x.example")', "='file:///etc/passwd'#$Sheet1.A1", '=DDE("soffice";"x";"y")', '=HYPERLINK("http://x.example")'])
      await expect(run({ path: f, steps: [{ do: 'cells', at: 'C2', rows: [[bad]] }] }), bad).rejects.toThrow(/reaches outside/);
    expect(readFileSync(f, 'utf8')).toBe('a,b\n1,2\n');
    expect(readdirSync(dir).filter((n) => n !== 'x.csv')).toEqual([]);
  }, 90_000);
  it('puts pictures in a report and on a slide, and they stay in the file it is saved as', async () => {
    const shot = path.join(dir, 'shot.png');
    writeFileSync(shot, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAYCAIAAAAH5iiXAAAAKElEQVR4nGNQSDgwIIhh1OJRi0ctHrV41OJRi0ctHrV41OJRi4ePxQCCE7A9LNAl6gAAAABJRU5ErkJggg==', 'base64'));
    const t = path.join(dir, 'r.docx');
    expect(await run({ path: t, steps: [{ do: 'write', text: '# Report\nFirst' }, { do: 'picture', file: shot, title: 'The page' }, { do: 'write', text: 'Second' }, { do: 'picture', file: shot }] })).toMatch(/Pictures: 2/);
    const said = await run({ path: path.join(dir, 'p.pptx'), steps: [{ do: 'slides', slides: [{ title: 'One', lines: ['a'], picture: shot }, { title: 'Two', picture: shot }] }] });
    expect(said).toMatch(/Slide 1 \(1 picture\): One \| a[^]*Slide 2 \(1 picture\): Two/);
    await expect(plan({ path: t, steps: [{ do: 'picture', file: path.join(dir, 'none.png') }] })).rejects.toThrow(/no file/);
  }, 90_000);
  it('takes LibreOffice with it when it is stopped', async () => {
    const stop = new AbortController();
    const p = await plan({ path: path.join(dir, 'q.odt'), steps: [{ do: 'write', text: 'x' }] });
    const run = p.run(stop.signal);
    setTimeout(() => stop.abort(), 250);
    await expect(run).rejects.toThrow();
    expect(existsSync(path.join(dir, 'q.odt'))).toBe(false);
    expect(readdirSync(os.tmpdir()).filter((n) => n.startsWith('friedliver-office-'))).toEqual([]);
  }, 90_000);
});
