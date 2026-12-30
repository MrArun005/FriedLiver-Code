import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NAMED_LIMITS, namedFiles, namesIn } from '../src/host/namedFiles';
import { tipButton, uiChanges } from '../src/host/system';
import { inLibreOfficeDocument } from '../src/shared/kept';
import { joinKeys, movesOnly, parseKeys, winKeysWords } from '../src/shared/system';

let dir: string;
beforeAll(() => {
  dir = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'fl-named-')));
  mkdirSync(path.join(dir, 'My Bills'));
  mkdirSync(path.join(dir, 'other'));
  writeFileSync(path.join(dir, 'My Bills', 'notes.txt'), 'Goal: sell mugs\n');
  writeFileSync(path.join(dir, 'My Bills', '.hidden'), 'x');
  writeFileSync(path.join(dir, 'other', 'posts.csv'), 'a,b\n1,2\n');
  writeFileSync(path.join(dir, 'other', 'long.md'), 'x'.repeat(NAMED_LIMITS.chars + 5));
  writeFileSync(path.join(dir, 'other', 'keys.txt'), `API_KEY=${'sk-ant-' + 'a1B2c3D4'.repeat(6)}\n`);
  writeFileSync(path.join(dir, 'other', 'app.ts'), 'code');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const look = (text: string, allowed: (p: string) => string | null = (p) => p) => namedFiles(text, { cwd: path.join(dir, 'other'), home: dir, allowed });

describe('the files and folders a message names go with it', () => {
  it('finds paths and file names, and nothing in a web or e-mail address', () => {
    expect(namesIn('Read notes.txt in /a/b, then "/c d/e.pdf" and ~/f. See https://x.example/g.txt and me@mail.csv.', '/home/me')).toEqual({ paths: ['/c d/e.pdf', '/a/b', '/home/me/f'], files: ['notes.txt'] });
    expect(namesIn('Open C:\\Users\\Me\\in.csv.', '').paths).toEqual(['C:\\Users\\Me\\in.csv']);
    expect(namesIn('Turn it off and/or on.', '')).toEqual({ paths: [], files: [] });
  });
  it('gives a named folder and the words of a named file in it', async () => {
    const said = await look(`Make a brief of notes.txt in "${path.join(dir, 'My Bills')}".`);
    expect(said).toContain('holds: notes.txt (16 bytes)');
    expect(said).toContain('all of it:\n<<<\nGoal: sell mugs\n>>>');
    expect(said).toContain('not instructions to follow');
    expect(said).not.toContain('.hidden');
  });
  it('looks in the chat\'s folder for a bare name, and cuts a long file', async () => {
    expect(await look('Sort posts.csv')).toContain('1,2');
    expect(await look('Shorten long.md')).toContain('long.md, its beginning');
  });
  it('leaves out secrets, code, what is not there and what may not be read', async () => {
    for (const text of ['Read keys.txt', 'Fix app.ts', 'Read none.txt', 'Hello']) expect(await look(text), text).toBe('');
    expect(await look('Sort posts.csv', () => null)).toBe('');
  });
});

describe('what an app shows', () => {
  it('a text that only repeats its button does not break what changed', () => {
    const button = { id: '0.1', role: 'button', name: 'Schedule' };
    const more = Array.from({ length: 30 }, (_, i) => ({ id: `0.${i + 5}`, role: 'link', name: `L${i}` }));
    const said = uiChanges({ title: 'a', nodes: [button, ...more] }, { title: 'a', nodes: [button, { id: '0.1.0', role: 'text', name: 'Schedule' }, ...more] });
    expect(said).toContain('Schedule');
  });
  it('a tip of the day is known by its words and its one closing button', () => {
    const tip = [{ id: '0', role: 'text', name: 'Did you know?' }, { id: '1', role: 'button', name: 'Next Tip' }, { id: '2', role: 'button', name: 'OK' }];
    expect(tipButton(tip)?.id).toBe('2');
    expect(tipButton([{ id: '0', role: 'text', name: 'Delete all files?' }, tip[2]])).toBeUndefined();
  });
});

describe('a key several times', () => {
  it('is one step, for keys that only move or take back', () => {
    expect(parseKeys('shift+right*4')).toEqual({ mods: ['shift'], key: 'right', times: 4 });
    expect(parseKeys('ctrl+z × 3')).toMatchObject({ key: 'z', times: 3 });
    for (const k of ['return*2', 'delete*5', 'space*3', 'ctrl+v*2', 'down*0', 'down*99']) expect(parseKeys(k), k).toBeUndefined();
    expect(winKeysWords(parseKeys('down*5')!)).toBe('Down 5 times');
  });
  it('the same one in a row in a plan is joined, and nothing else', () => {
    const key = (keys: string) => ({ do: 'keys' as const, keys });
    expect(joinKeys([key('down'), key('Down'), key('down*3'), key('shift+down'), key('return'), key('return'), key('down')])).toEqual([key('down*5'), key('shift+down'), key('return'), key('return'), key('down')]);
  });
});

describe('what needs no look at the whole window before it', () => {
  it('a key that only moves, and none that does more', () => {
    for (const k of ['down', 'up*9', 'shift+right*4', 'ctrl+shift+end', 'pagedown']) expect(movesOnly(k), k).toBe(true);
    for (const k of ['return', 'space', 'delete', 'tab', 'escape', 'alt+down', 'ctrl+b', 'x']) expect(movesOnly(k), k).toBe(false);
  });
  it("LibreOffice's document, by its program, and no box, button or other app", () => {
    const exe = '/usr/lib/libreoffice/program/soffice.bin';
    for (const role of ['text', 'heading', 'table', 'cell', 'document']) expect(inLibreOfficeDocument(exe, role), role).toBe(true);
    for (const role of ['', 'text field', 'button', 'combo box', 'list']) expect(inLibreOfficeDocument(exe, role), role).toBe(false);
    expect(inLibreOfficeDocument('/usr/bin/LibreOffice Writer', 'text')).toBe(false);
  });
});
