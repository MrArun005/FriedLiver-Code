// Typing read back on Windows (src/shared/typedCheck.ts and SystemControl's typedBack): a live test ended with "Hello
// from ya" in Windows 11 Notepad for a request to type "Hello from Maya". The helper reads the focused field before
// and after typing; this checks what FriedLiver makes of those reads, and what it does next. PowerShell is mocked:
// nothing here touches the desktop.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { PS, PS_LOADER, SystemControl, systemSettings, type Exec, type ExecResult } from '../src/host/system';
import { TYPED_CASES } from './typedCases';
import { letGo } from './letGo';
import { outcome } from '../src/shared/deeds';
import { checkTyped, flatLines, holdsTyped, missingFrom } from '../src/shared/typedCheck';

const signal = new AbortController().signal;

describe('checkTyped: what a field read before and after typing says', () => {
  it('holds the text where it was typed: at the end, in the middle, over a selection', () => {
    expect(checkTyped('', 'Hello from Maya', 'Hello from Maya')).toEqual({ kind: 'ok' });
    expect(checkTyped('Shopping list\n', 'Shopping list\nmilk', 'milk')).toEqual({ kind: 'ok' });
    expect(checkTyped('Dear , thanks', 'Dear Ana, thanks', 'Ana')).toEqual({ kind: 'ok' });
    // Typed over a selected word ("old" selected, "new" typed).
    expect(checkTyped('the old way', 'the new way', 'new')).toEqual({ kind: 'ok' });
    // Typed into runs of the same letter: any place it fits counts.
    expect(checkTyped('aaaa', 'aaaaa', 'a')).toEqual({ kind: 'ok' });
    expect(checkTyped('abab', 'ababab', 'ab')).toEqual({ kind: 'ok' });
  });

  it('what an app changes by itself is not a key gone wrong: a capital, curly quotes, a completion after the text', () => {
    expect(checkTyped('', 'Hello there', 'hello there')).toEqual({ kind: 'ok' });
    expect(checkTyped('', 'say \u201chi\u201d \u2013 it\u2019s fine', 'say "hi" - it\'s fine')).toEqual({ kind: 'ok' });
    // An address bar completes inline after what was typed; an editor closes a bracket.
    expect(checkTyped('', 'google.com', 'goo')).toEqual({ kind: 'ok' });
    expect(checkTyped('call', 'call()', '(')).toEqual({ kind: 'ok' });
    // A letter lost is still a letter lost, in any case.
    expect(checkTyped('', 'hello from ya', 'Hello from Maya')).toMatchObject({ kind: 'wrong', missing: 'Ma' });
  });

  it('counts line breaks one way: an Edit box holds CRLF, a rich edit CR, the typed text LF', () => {
    expect(flatLines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
    expect(checkTyped('first\r\n', 'first\r\nmilk\r\neggs', 'milk\neggs')).toEqual({ kind: 'ok' });
    // A rich edit's text ends in its last paragraph's mark: typed on the empty last line.
    expect(checkTyped('first\r\r', 'first\rmilk\reggs\r', 'milk\neggs')).toEqual({ kind: 'ok' });
  });

  it('the live test: "Ma" did not arrive, and in an empty field the fix is clear', () => {
    expect(checkTyped('', 'Hello from ya', 'Hello from Maya')).toEqual({ kind: 'wrong', landed: 'Hello from ya', missing: 'Ma', fixed: 'Hello from Maya' });
    // Typed at the end of a document: only that part landed wrong, and the rest is kept.
    expect(checkTyped('Notes:\n', 'Notes:\nHello from ya', 'Hello from Maya')).toEqual({ kind: 'wrong', landed: 'Hello from ya', missing: 'Ma', fixed: 'Notes:\nHello from Maya' });
  });

  it('keys taken as another character: what landed, no "missing", the fix still clear', () => {
    expect(checkTyped('', 'Arrive a little aarly.', 'Arrive a little early.')).toEqual({ kind: 'wrong', landed: 'Arrive a little aarly.', fixed: 'Arrive a little early.' });
    // Nothing arrived at all.
    expect(checkTyped('abc', 'abc', 'xyz')).toEqual({ kind: 'wrong', landed: '', missing: 'xyz' });
  });

  it('no fix where the place it landed is not clear, or a selection was typed over', () => {
    // Nothing landed in "aa": before, between or after the two letters are all possible, and each gives other text.
    const nowhere = checkTyped('aa', 'aa', 'b');
    expect(nowhere).toMatchObject({ kind: 'wrong', landed: '', missing: 'b' });
    expect(nowhere).not.toHaveProperty('fixed');
    // A selection ("old") went, and something else came: what the field should hold is not known for sure.
    const over = checkTyped('the old way', 'the nw way', 'new');
    expect(over).toMatchObject({ kind: 'wrong', missing: 'e' });
    expect(over).not.toHaveProperty('fixed');
  });

  it('cannot tell without both reads (a field with no value or text, or a Mac helper that sends none)', () => {
    expect(checkTyped(undefined, 'x', 'x')).toEqual({ kind: 'unknown' });
    expect(checkTyped('x', null, 'x')).toEqual({ kind: 'unknown' });
  });

  it('a character lost in the middle is told; what the app writes its own way is not', () => {
    for (const c of TYPED_CASES) {
      const { kind } = checkTyped(c.before, c.after, c.typed, c.at);
      // "123,456" after 56 was typed at "1,234": either word is true.
      expect(kind === 'ok' || (kind === 'rewritten' && c.is === 'in') ? 'in' : kind, `${c.typed} in ${c.before}: ${c.after}`).toBe(c.is);
    }
    // Without the cursor's place too, but for a run of one letter, where a letter typed over would look the same.
    for (const c of TYPED_CASES.filter((c) => c.is === 'wrong' && c.before !== 'aaaa')) expect(checkTyped(c.before, c.after, c.typed).kind, c.after).toBe('wrong');
  });

  it('the pieces', () => {
    expect(holdsTyped('', 'abc', 'abc')).toBe(true);
    expect(holdsTyped('abc', 'abc', '')).toBe(true);
    expect(holdsTyped('abc', 'ab', 'x')).toBe(false);
    expect(missingFrom('Hello from Maya', 'Hello from ya')).toBe('Ma');
    expect(missingFrom('abc', 'abc')).toBeUndefined();
    expect(missingFrom('abc', 'abd')).toBeUndefined();
  });
});

/** A Run's script and data, decoded: the fixed loader on the command line, script and data on stdin. */
function decodePs(e: Exec): { script: string; data: Record<string, unknown> } {
  const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  if (command !== PS_LOADER) return { script: command, data: JSON.parse(Buffer.from(e.input!, 'base64').toString('utf8')) as Record<string, unknown> };
  const [script, data] = e.input!.split('\n');
  return { script: Buffer.from(script, 'base64').toString('utf8'), data: JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as Record<string, unknown> };
}

/** Notepad on Windows, its helper answered by `reply` (the window read shows `doc()` in its text area). */
function notepad(reply: Record<string, (data: Record<string, unknown>) => object>, doc: () => string) {
  const calls: { call: string; data: Record<string, unknown> }[] = [];
  const sys = new SystemControl({
    platform: 'win32',
    home: 'C:\\Users\\me',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    env: { SystemRoot: 'C:\\Windows' },
    run: async (e): Promise<ExecResult> => {
      const { script, data } = decodePs(e);
      if (script.includes('Get-Process') && !script.includes('[FlUi]::')) return { code: 0, stdout: JSON.stringify([{ id: 801, name: 'notepad', title: 'Untitled - Notepad' }]), stderr: '' };
      const call = /\[FlUi\]::(\w+)\(/.exec(script)![1];
      calls.push({ call, data });
      const answer =
        reply[call]?.(data) ??
        (call === 'Read' ? { title: 'Untitled - Notepad', nodes: [{ id: '0', role: 'window', name: 'Untitled - Notepad' }, { id: '0.0', role: 'text area', name: 'Text editor', value: doc() }] } : call === 'PtFocused' ? { role: 'text area', name: 'Text editor', secure: false } : { ok: true });
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...answer })}\r\n`, stderr: '' };
    },
  });
  return { sys, calls };
}

describe('typing on Windows is read back', () => {
  it('through the text box\'s own messages: read back, it holds the text', async () => {
    let doc = '';
    const { sys, calls } = notepad({ PtType: (d) => ((doc = String(d.text)), { ok: true, via: 'message', before: '', after: doc, settable: false }) }, () => doc);
    const said = await (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Hello from Maya' })).run(signal);
    expect(said).toMatch(/^Typed 15 characters in notepad, and read back: the field holds them\./);
    expect(calls.map((c) => c.call)).not.toContain('PtRetype');
  });

  it('a line that lost a letter on its way gets no Return, and the answer says so (CI 52599901405: "--template eact" was run)', async () => {
    const line = 'npm create vite@latest counter -- --template react';
    const error = 'the line did not all arrive in the field, so Return was not pressed';
    const { sys, calls } = notepad({ PtType: () => ({ error, typed: line.length, of: line.length + 1 }) }, () => line.replace('react', 'eact'));
    await expect((await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: `${line}\n` })).run(signal)).rejects.toThrow(`Only the first ${line.length} of ${line.length + 1} characters were typed in notepad: ${error}.`);
    expect(calls.filter((c) => c.call === 'PtType')).toHaveLength(1);
    // The helper looks at the field between the line and its Return, and has one way in for text typed as keys.
    const looks = PS.uiType.slice(PS.uiType.indexOf('static string KeyedLine('), PS.uiType.indexOf('static int Sent;'));
    const order = ['Keyed(pid, taker, line, 0)', 'Lacks(had, has, line, KeyFirst)', error, 'Keyed(pid, taker, text.Substring(line.Length), line.Length)'].map((x) => looks.indexOf(x));
    expect(order.every((n, i) => n > (order[i - 1] ?? -1))).toBe(true);
    expect(PS.uiType).toContain(': KeyedLine(pid, taker, text, now, had);');
  });

  it('as keys, with keys lost in a field whose value can be set: put right once, then read back', async () => {
    let doc = '';
    const { sys, calls } = notepad(
      {
        PtType: () => ((doc = 'Hello from ya'), { ok: true, via: 'keys', before: '', after: doc, settable: true }),
        PtRetype: (d) => ((doc = String(d.value)), { ok: true, after: doc }),
      },
      () => doc,
    );
    const said = await (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Hello from Maya' })).run(signal);
    expect(calls.find((c) => c.call === 'PtRetype')?.data).toMatchObject({ pid: 801, expected: 'Hello from ya', value: 'Hello from Maya' });
    expect(said).toMatch(/^Typed 15 characters in notepad; read back, “Ma” had not arrived, so FriedLiver set the field to what was typed and read it back: it holds it now\./);
    expect(doc).toBe('Hello from Maya');
    // The script that puts it right is a fixed one, its text only data.
    expect(PS.uiRetype).toContain('[FlUi]::PtRetype([int]$d.pid, [string]$d.expected, [string]$d.value)');
  });

  it('as keys, in a document with no value to set: never "Typed", it says what landed and what did not arrive', async () => {
    const { sys, calls } = notepad({ PtType: () => ({ ok: true, via: 'keys', before: '', after: 'Hello from ya', settable: false }) }, () => 'Hello from ya');
    const said = await (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Hello from Maya' })).run(signal);
    expect(said).toBe('Typed 15 characters in notepad, but read back the field shows “Hello from ya” where “Hello from Maya” was typed (“Ma” did not arrive): some keys did not arrive as sent. Read the window to see what it holds, then fix only what is wrong before saying it is done.');
    expect(calls.map((c) => c.call)).not.toContain('PtRetype');
  });

  it('a number the field writes its own way is no error, and is not set back to what was typed', async () => {
    const { sys, calls } = notepad({ PtType: () => ({ ok: true, via: 'keys', before: '', after: '1,234,567', at: [0, 0], settable: true }) }, () => '1,234,567');
    const said = await (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: '1234567' })).run(signal);
    expect(said).toMatch(/^Typed 7 characters in notepad; read back, the field shows “1,234,567” there: the app changed how it is written/);
    expect(calls.map((c) => c.call)).not.toContain('PtRetype');
  });

  it('text that ends with Return, typed as keys, is not judged by what the field holds after it was sent', async () => {
    const type = async (doc: string) => (await notepad({ PtType: () => ({ ok: true, via: 'keys', before: '', after: '', settable: true }) }, () => doc).sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'hello\n' })).run(signal);
    expect(await type('What stood there before')).toMatch(/^Typed 6 characters in notepad, not read back: it ends with Return/);
    // The window's one document holds just that: it was read there.
    expect(await type('hello')).toMatch(/^Typed 6 characters in notepad\./);
  });

  it('a fix the field refuses (it changed since): said, not retried', async () => {
    const { sys, calls } = notepad(
      {
        PtType: () => ({ ok: true, via: 'keys', before: '', after: 'Hello from ya', settable: true }),
        PtRetype: () => ({ error: 'the field changed since it was read' }),
      },
      () => 'Hello from ya',
    );
    const said = await (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Hello from Maya' })).run(signal);
    expect(said).toMatch(/but read back the field shows “Hello from ya” where “Hello from Maya” was typed \(“Ma” did not arrive\)/);
    expect(calls.filter((c) => c.call === 'PtRetype')).toHaveLength(1);
  });

  it('one letter in a page\'s own area is a key for it; in a field that dropped it, it is lost', async () => {
    const type = async (role: string, back: object) => (await notepad({ PtFocused: () => ({ role, name: 'Board', secure: false }), PtType: () => ({ ok: true, via: 'keys', settable: false, ...back }) }, () => 'x').sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'q' })).run(signal);
    for (const back of [{ before: null, after: null }, { before: '', after: '' }]) expect(await type('group', back)).toMatch(/Pressed “q” in notepad: no text field had the keyboard \(it was in a group\)/);
    expect(await type('text field', { before: '', after: '' })).toMatch(/but read back the field shows nothing where “q” was typed/);
    expect(await type('group', { before: '', after: '', settable: true })).toMatch(/but read back the field shows nothing/);
  });

  it('an editor that never gives its text (VS Code: "" before and after): not read, and no key is said to be lost', async () => {
    // As in the owner's scenario on Windows (CI 51606027204): both parts arrived, and the file held all of it.
    const { sys } = notepad({ PtType: () => ({ ok: true, via: 'keys', before: '', after: '', settable: true }) }, () => '');
    const type = async (text: string) => (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text })).run(signal);
    expect(await type('<html>\n<body>\n')).toMatch(/not read back: it ends with Return/);
    const said = await type('</body>\n</html>');
    expect(said).toMatch(/^Typed 15 characters in notepad, not read back: the field shows nothing, before the typing or after, so it may not say what it holds\./);
    expect(said).not.toContain('did not arrive');
    // Lines were typed there: one more line is no different.
    expect(await type('the end')).toMatch(/not read back/);
  });

  it('a field that has said what it holds, or that no lines were typed in, and is empty after typing: the text is lost, and said so', async () => {
    let back = { before: '', after: 'a\nb' };
    const { sys } = notepad({ PtType: () => ({ ok: true, via: 'keys', ...back, settable: false }) }, () => '');
    const type = async (text: string) => (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text })).run(signal);
    expect(await type('a\nb')).toMatch(/read back: the field holds them/);
    back = { before: '', after: '' };
    expect(await type('c\nd')).toMatch(/^Typed 3 characters in notepad, but read back the field shows nothing where /);
    const fresh = notepad({ PtType: () => ({ ok: true, via: 'keys', before: '', after: '', settable: false }) }, () => '');
    expect(await (await fresh.sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Sam' })).run(signal)).toMatch(/but read back the field shows nothing/);
    // A text box's own messages put it in whole: "" after them is what it holds.
    const box = notepad({ PtType: () => ({ ok: true, via: 'message', before: '', after: '', settable: false }) }, () => '');
    expect(await (await box.sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'a\nb' })).run(signal)).toMatch(/but read back the field shows nothing/);
  });

  it('a field that could not be read (no value, or too long) is said not to be read back', async () => {
    const { sys } = notepad({ PtType: () => ({ ok: true, via: 'keys', before: null, after: null, settable: false }) }, () => 'Notes of before, and Hello from Maya');
    expect(await (await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Hello from Maya' })).run(signal)).toMatch(/^Typed 15 characters in notepad, not read back: the field does not say what it holds, or holds too much to compare\. Take a new screenshot/);
  });
});

describe('typing on the Mac is read back', () => {
  const typed = async (text: string, back: object, focus: object = { role: 'text field', name: 'To' }) => {
    const sys = new SystemControl({
      platform: 'darwin',
      home: '/nonexistent-home',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiHelper: '/app/bin/friedliver-ui',
      uiSettleMs: 0,
      run: async (e): Promise<ExecResult> => {
        if (!e.file.endsWith('friedliver-ui')) return { code: 0, stdout: JSON.stringify({ apps: [{ name: 'Notes', pid: 501, path: '/Applications/Notes.app' }], windows: [] }), stderr: '' };
        const answer = e.args[0] === 'type' ? back : e.args[0] === 'read' ? { title: 'W', nodes: [{ id: '0', role: 'window', name: 'W' }, { id: '0.0', role: 'text field', name: 'To', value: 'x' }] } : { ...focus, secure: false };
        return { code: 0, stdout: `${JSON.stringify({ trusted: true, ok: true, ...answer })}\n`, stderr: '' };
      },
    });
    return letGo(await sys.prepare({ tool: 'system_ui_type', app: 'Notes', text })).run(signal);
  };
  it('one letter where no text field has the keyboard is a key for the page, and no lost text', async () => {
    const none = { before: '', after: '', at: [0, 0] };
    const page = { role: 'group', name: 'Selected shape actions' };
    expect(await typed('q', none, page)).toMatch(/Pressed “q” in Notes: no text field had the keyboard \(it was in a group\), so it went to the window as a key, and nothing was written/);
    // A real field that dropped it, by its kind or by what the helper says of it; a cell; and more than one letter.
    expect(await typed('q', none)).toMatch(/but read back the field shows nothing where “q” was typed/);
    expect(await typed('q', { ...none, editable: true }, page)).toMatch(/but read back the field shows nothing/);
    expect(await typed('5', none, { role: 'cell', name: 'B2' })).toMatch(/but read back the field shows nothing/);
    expect(await typed('Dear Sam', none, page)).toMatch(/but read back the field shows nothing where “Dear Sam” was typed/);
  });
  it('a character lost in the middle is never "Typed"', async () => {
    for (const c of TYPED_CASES.filter((c) => c.is === 'wrong')) expect(await typed(c.typed, { before: c.before, after: c.after, at: c.at }), c.after).toMatch(/^Typed \d+ characters in Notes, but read back the field shows /);
    expect(await typed('1200.50', { before: '', after: '120.50', at: [0, 0] })).toContain('shows “120.50” where “1200.50” was typed (“0” did not arrive)');
  });
  it('all of it there, or written the app\'s own way, is no error', async () => {
    expect(await typed('Dear Sam,', { before: '', after: 'Dear Sam,', at: [0, 0] })).toMatch(/^Typed 9 characters in Notes, and read back: the field holds them/);
    expect(await typed('1234567', { before: '', after: '1,234,567', at: [0, 0] })).toMatch(/^Typed 7 characters in Notes; read back, the field shows “1,234,567” there/);
  });
  it('what could not be checked is said: no value or cursor, or too long; a text that ends in Return', async () => {
    const unread = async (text: string) => {
      const said = (await typed(text, {})).split('\n')[0];
      // The words the ledger of what was done knows: not taken for done, and not for failed.
      const { did, left } = outcome({ tool: 'system_ui_type', app: 'Notes', text }, said, { named: () => undefined });
      return { said, written: did.some((d) => d.kind === 'write'), failed: left.some((d) => !d.unsure) };
    };
    expect(await unread('hello')).toEqual({ said: expect.stringMatching(/^Typed 5 characters in Notes, not read back: the field does not say what it holds, or holds too much to compare\./), written: false, failed: false });
    expect(await unread('hello\n')).toEqual({ said: expect.stringMatching(/^Typed 6 characters in Notes, not read back: it ends with Return, which can send it or move on\./), written: false, failed: false });
    // Its lines were seen in the field all the same: nothing to add.
    expect(await typed('hello\n', { before: '', after: 'hello\n', at: [0, 0] })).toMatch(/^Typed 6 characters in Notes, and read back: the field holds them/);
  });
});

describe('friedliver.system.handsFreeOverwrite', () => {
  it('the user\'s own value only, and only with hands-free on', () => {
    const settings = (values: Record<string, unknown>, where: 'globalValue' | 'workspaceValue' = 'globalValue') => systemSettings((k) => (k in values ? { [where]: values[k] } : undefined));
    expect(settings({ handsFree: true, handsFreeOverwrite: true }).handsFreeOverwrite).toBe(true);
    expect(settings({ handsFree: false, handsFreeOverwrite: true }).handsFreeOverwrite).toBe(false);
    expect(settings({ handsFree: true }).handsFreeOverwrite).toBe(false);
    expect(settings({ handsFree: true, handsFreeOverwrite: true }, 'workspaceValue').handsFreeOverwrite).toBe(false);
  });
});
