// The window app control works in (a tester's run, 2026-12-17: with two Notepads open, the tools acted on the old one
// and overwrote its unsaved shopping list, with no card). The window system_open opened, or system_ui_read read, is
// named in every later request; when it is gone the request is refused, never done in the app's other window. Typing
// or filling over a document's words asks unless the person asked for them to be replaced. Programs mocked.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { PS, PS_LOADER, SystemControl, type Exec, type ExecResult, type Prepared } from '../src/host/system';
import { askedToReplace, askedToWrite, isSelectAll, OVERWRITE_WORDS, replacesText } from '../src/shared/appControlMode';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { parseKeys, SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';

const signal = new AbortController().signal;

function decodePs(e: Exec): { script: string; data: Record<string, unknown> } {
  const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  if (command !== PS_LOADER) return { script: command, data: JSON.parse(Buffer.from(e.input!, 'base64').toString('utf8')) as Record<string, unknown> };
  const [script, data] = e.input!.split('\n');
  return { script: Buffer.from(script, 'base64').toString('utf8'), data: JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as Record<string, unknown> };
}

/** Two Notepads (two processes, as on Windows 10 and Server): 601 the old one with the unsaved list, 602 the new one. */
function twoNotepads(reply: (call: string, data: Record<string, unknown>) => object | undefined, running = [{ id: 601, name: 'notepad', title: '*Untitled - Notepad' }, { id: 602, name: 'notepad', title: 'Untitled - Notepad' }]) {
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
      if (script.includes('Get-Process')) return { code: 0, stdout: JSON.stringify(running), stderr: '' };
      const call = /\[FlUi\]::(\w+)\(/.exec(script)![1];
      calls.push({ call, data });
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...reply(call, data) })}\r\n`, stderr: '' };
    },
  });
  return { sys, calls };
}

describe('the window app control works in (Windows)', () => {
  it('every request after the first read names the window read; the scripts pin it before the call', async () => {
    const { sys, calls } = twoNotepads((call, d) =>
      call === 'Read' ? { title: 'Untitled - Notepad', window: d.window ?? '2002', nodes: [{ id: '0', role: 'window', name: 'Untitled - Notepad' }, { id: '0.0', role: 'text area', name: 'Text Editor' }] } : call === 'Describe' ? { role: 'text area', name: 'Text Editor' } : { ok: true },
    );
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    expect(calls[0].data.window).toBeUndefined();
    await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.0', action: 'focus' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'ctrl+s' })).run(signal);
    const after = calls.slice(1);
    expect(after.map((c) => c.call)).toEqual(expect.arrayContaining(['Describe', 'Act', 'Keys']));
    for (const c of after) expect(c.data, c.call).toMatchObject({ window: '2002' });
    // On Windows the handle is set in FlUi before each call, and a window that is gone answers so (no other window instead).
    for (const op of ['uiRead', 'uiDescribe', 'uiAct', 'uiKeys', 'uiWindow', 'uiPoint', 'uiPointer', 'uiFocused', 'uiType', 'uiRetype'] as const) {
      expect(PS[op], op).toMatch(/\[FlUi\]::Pin = \[long\]\('0' \+ \$d\.window\)/);
      expect(PS[op], op).toMatch(/\$gone = \[FlUi\]::Gone\(\[int\]\$d\.pid\)/);
    }
    expect(PS.uiRead).toMatch(/static bool PinGone\(int pid\)/);
    expect(PS.uiRead).toMatch(/if \(Pin != 0\) \{\s+if \(PinGone\(pid\)\) return null;/);
  });

  it('a closed app\'s number given to another app: nothing of the old one is held against the new (CI: Settings got Notepad\'s)', async () => {
    const running = [{ id: 601, name: 'notepad', title: '*edit.txt - Notepad' }];
    const { sys, calls } = twoNotepads((call, d) => (call !== 'Read' ? {} : d.window === '2002' && running[0].name !== 'notepad' ? { error: 'window-gone' } : { title: running[0].title, window: running[0].name === 'notepad' ? '2002' : '3003', nodes: [{ id: '0', role: 'window', name: running[0].title }] }), running);
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    running[0] = { id: 601, name: 'SystemSettings', title: 'Settings' };
    await expect((await sys.prepare({ tool: 'system_ui_read', app: 'SystemSettings' })).run(signal)).resolves.toContain('Settings');
    expect(calls.at(-1)!.data.window).toBeUndefined();
  });

  it('a window that is gone: refused with a clear message, nothing done in the other window; a fresh read picks again', async () => {
    let gone = false;
    const { sys, calls } = twoNotepads((call, d) =>
      gone && d.window === '2002' ? { error: 'window-gone' } : call === 'Read' ? { title: 'Shopping list - Notepad', window: d.window ?? (gone ? '1001' : '2002'), nodes: [{ id: '0', role: 'window', name: 'x' }] } : call === 'Describe' ? { role: 'button', name: 'Save' } : { ok: true },
    );
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    gone = true;
    await expect(sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1', action: 'press' })).rejects.toThrow(/The window FriedLiver was working in \(“Shopping list - Notepad”\) is closed or gone\. Nothing was done, and nothing was done in another window of the app instead\. Read the app again/);
    expect(calls.filter((c) => c.call === 'Act')).toEqual([]);
    // The agent reads again: the window in front now, which it sees before acting.
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    expect(calls.at(-1)!.data.window).toBeUndefined();
    await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1', action: 'press' })).run(signal);
    expect(calls.filter((c) => c.call === 'Act')).toMatchObject([{ data: { window: '1001' } }]);
  });

  it('two Notepads: the one read last is the one acted in, not the first in the process list', async () => {
    const { sys, calls } = twoNotepads((call, d) => (call === 'Read' ? { title: 'Untitled - Notepad', window: '2002', nodes: [{ id: '0', role: 'window', name: 'x' }] } : call === 'Describe' ? { role: 'button', name: 'Save' } : { ok: true, pid: d.pid }));
    const read = await sys.prepare({ tool: 'system_ui_read', app: 'notepad' });
    expect(read.target).toBe('app:notepad');
    // A Notepad the read reached by its pid (as system_open's new one is): 602.
    (sys as unknown as { lastPid: Map<string, number> }).lastPid.set('notepad', 602);
    await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1', action: 'press' })).run(signal);
    expect(calls.filter((c) => c.call === 'Act').map((c) => c.data.pid)).toEqual([602]);
  });
});

describe('the window app control works in (Mac)', () => {
  it('the helper is told the window by FL_UI_WINDOW after a read', async () => {
    const runs: Exec[] = [];
    const sys = new SystemControl({
      platform: 'darwin',
      home: '/Users/me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      uiHelper: '/app/bin/friedliver-ui',
      run: async (e): Promise<ExecResult> => {
        runs.push(e);
        if (e.file !== '/app/bin/friedliver-ui') return { code: 0, stdout: JSON.stringify({ apps: [{ name: 'TextEdit', pid: 70 }], windows: [] }), stderr: '' };
        const reply = e.args[0] === 'read' ? { title: 'Untitled', window: '4242', nodes: [{ id: '0', role: 'window', name: 'Untitled' }] } : e.args[0] === 'describe' ? { role: 'button', name: 'Bold' } : { ok: true };
        return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...reply })}\n`, stderr: '' };
      },
    });
    await (await sys.prepare({ tool: 'system_ui_read', app: 'TextEdit' })).run(signal);
    expect(runs.find((e) => e.args[0] === 'read')!.env?.FL_UI_WINDOW).toBeUndefined();
    await (await sys.prepare({ tool: 'system_ui_act', app: 'TextEdit', id: '0.1', action: 'press' })).run(signal);
    const helper = runs.filter((e) => e.file === '/app/bin/friedliver-ui' && e.args[0] !== 'read');
    expect(helper.map((e) => e.args[0])).toEqual(expect.arrayContaining(['describe', 'act']));
    for (const e of helper) expect(e.env?.FL_UI_WINDOW, e.args[0]).toBe('4242');
  });
});

describe('typing or filling over a document\'s words asks', () => {
  it('the rules: a text area that holds words, replaced by text without them; appending is no overwrite', () => {
    expect(replacesText('text area', 'Shopping list\nmilk\neggs', 'call mom')).toBe(true);
    expect(replacesText('text area', 'Shopping list\nmilk\neggs', 'Shopping list\nmilk\neggs\nbread')).toBe(false);
    expect(replacesText('text area', '', 'call mom')).toBe(false);
    expect(replacesText('text area', undefined, 'call mom')).toBe(false);
    expect(replacesText('text field', 'old search', 'new search')).toBe(false);
    expect(isSelectAll(parseKeys('ctrl+a'))).toBe(true);
    expect(isSelectAll(parseKeys('cmd+a'))).toBe(true);
    expect(isSelectAll(parseKeys('ctrl+s'))).toBe(false);
    expect(askedToReplace('Replace the text in Notepad with my new list')).toBe(true);
    expect(askedToReplace('clear the note and write: call mom')).toBe(true);
    expect(askedToReplace('Fix the spelling mistake "writting" in letter.txt and save')).toBe(true);
    expect(askedToReplace('correct my typos')).toBe(true);
    expect(askedToReplace('fix a meeting with Sam and note it')).toBe(false);
    expect(askedToReplace('Open Notepad and write my shopping list')).toBe(false);
  });

  it('a fill of Notepad\'s text with words in it, and select all then typing, are marked; an empty document is not', async () => {
    let value = 'Shopping list\nmilk\neggs';
    const { sys } = twoNotepads((call) =>
      call === 'Read' ? { title: 'Untitled - Notepad', window: '2002', nodes: [{ id: '0', role: 'window', name: 'x' }, { id: '0.0', role: 'text area', name: 'Text Editor', value }] } : call === 'Describe' ? { role: 'text area', name: 'Text Editor' } : call === 'PtFocused' ? { role: 'text area', name: 'Text Editor' } : { ok: true },
    );
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.0', action: 'set_value', value: 'call mom' })).overwrite).toBe(true);
    expect((await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.0', action: 'set_value', value: `${value}\nbread` })).overwrite).toBeUndefined();
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'call mom' })).overwrite).toBeUndefined();
    await (await sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'ctrl+a' })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'call mom' })).overwrite).toBe(true);
    expect((await sys.prepare({ tool: 'system_ui_plan', app: 'notepad', steps: [{ do: 'keys', keys: 'ctrl+a' }, { do: 'type', text: 'call mom' }] })).overwrite).toBe(true);
    // A new, empty Notepad: nothing to lose.
    value = '';
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'call mom' })).overwrite).toBeUndefined();
    expect((await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.0', action: 'set_value', value: 'call mom' })).overwrite).toBeUndefined();
  });

  it('what the document holds now counts, not an earlier read: a new, empty tab after Ctrl+N is no overwrite', async () => {
    // Read with a document that holds words, then Ctrl+N: the window shows a new, empty tab, its text area the same id.
    let value = 'Shopping list\nmilk\neggs';
    const { sys } = twoNotepads((call, d) =>
      call === 'Read'
        ? { title: 'Untitled - Notepad', window: '2002', nodes: [{ id: '0', role: 'window', name: 'x' }, { id: '0.0', role: 'text area', name: 'Text Editor', value }] }
        : call === 'Describe'
          ? { role: 'text area', name: 'Text Editor' }
          : call === 'PtFocused'
            ? { role: 'text area', name: 'Text Editor' }
            : call === 'Keys' && d.send === '^n'
              ? ((value = ''), { ok: true })
              : { ok: true },
    );
    await (await sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'ctrl+n' })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.0', action: 'set_value', value: 'Hello from Maya' })).overwrite).toBeUndefined();
    await (await sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'ctrl+a' })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Hello from Maya' })).overwrite).toBeUndefined();
    expect((await sys.prepare({ tool: 'system_ui_plan', app: 'notepad', steps: [{ do: 'keys', keys: 'ctrl+a' }, { do: 'type', text: 'Hello from Maya' }] })).overwrite).toBeUndefined();
    // Words in it again: it is an overwrite again, and says what it writes.
    value = 'Shopping list';
    expect(await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.0', action: 'set_value', value: 'Hello from Maya' })).toMatchObject({ overwrite: true, writes: ['Hello from Maya'] });
    expect(await sys.prepare({ tool: 'system_ui_type', app: 'notepad', text: 'Hello from Maya' })).toMatchObject({ overwrite: true, writes: ['Hello from Maya'] });
  });

  it('askedToWrite: a verb that writes, and the very text in the person\'s words', () => {
    expect(askedToWrite('Maya, open Notepad and type Hello from Maya', ['Hello from Maya.'])).toBe(true);
    expect(askedToWrite('write "call mom" in my note', ['Call mom\n'])).toBe(true);
    // Text the agent made up is not in their words.
    expect(askedToWrite('Open Notepad and write a poem about the sea', ['The sea is wide and blue'])).toBe(false);
    // Their words without a request to write anything.
    expect(askedToWrite('Hello from Maya', ['Hello from Maya'])).toBe(false);
    // Part of a word is not the word ("may" in "Maya").
    expect(askedToWrite('type Hello from Maya', ['Hello from May'])).toBe(false);
    expect(askedToWrite('type Hello', [])).toBe(false);
    expect(askedToWrite('type Hello', [''])).toBe(false);
  });

  function bridge(words: string, prepared: Prepared, extra: { handsFree?: boolean; handsFreeOverwrite?: boolean } = {}) {
    const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: 'Task', cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0, approval: 'full' as const };
    let state: AppState = reduce(reduce(EMPTY_STATE, { t: 'created', chat }), { t: 'items', chatId: chat.id, items: [{ kind: 'user', text: words, images: [] }] });
    let n = 0;
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    const host: ToolHost = {
      get state() {
        return state;
      },
      policy: () => 'ask',
      dispatch: (action) => void (state = reduce(state, action)),
      id: (prefix) => `${prefix}-${++n}`,
      notify: () => {},
      consultation: () => undefined,
      consult: async () => '',
      message: () => {},
      cancel: async () => {},
      system: { settings: () => ({ enabled: true, fullAutoAllowed: true, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools, ...extra }), prepare: async () => prepared, audit: () => {}, done: () => {} },
    };
    const requests = new BridgeRequests(host);
    const cards = () => state.chats[0].items.filter((i): i is BridgeItem => i.kind === 'bridge' && i.state === 'awaiting' && !i.auto);
    return { requests, cards, chatId: chat.id };
  }
  const fill: Prepared = { tool: 'system_ui_act', target: 'app:notepad', text: 'Fill text area “Text Editor” with “call mom”', summary: 'Fill', risk: 'none', overwrite: true, run: async () => 'Done.' };
  const call: SystemCall = { tool: 'system_ui_act', app: 'notepad', id: '0.0', action: 'set_value', value: 'call mom' };

  it('in Do it, an overwrite stops on a card saying so; the person\'s own "replace" lets it go', async () => {
    const b = bridge('Write "call mom" in Notepad', fill);
    const step = b.requests.call(b.chatId, call, signal);
    for (let i = 0; i < 50 && !b.cards().length; i++) await new Promise((r) => setTimeout(r, 10));
    expect(b.cards()).toHaveLength(1);
    expect(b.cards()[0]).toMatchObject({ once: true, guard: OVERWRITE_WORDS });
    b.requests.answer(b.cards()[0].requestId, 'allow');
    await expect(step).resolves.toMatch(/Done/);
    const asked = bridge('Replace the text in Notepad with "call mom"', fill);
    await expect(asked.requests.call(asked.chatId, call, signal)).resolves.toMatch(/Done/);
    expect(asked.cards()).toHaveLength(0);
  });

  /** Waits for a card or the step's answer, whichever comes first. */
  async function cardOrDone(b: ReturnType<typeof bridge>, step: Promise<string>): Promise<'card' | 'done'> {
    let done = false;
    void step.then(() => (done = true), () => (done = true));
    for (let i = 0; i < 100 && !done && !b.cards().length; i++) await new Promise((r) => setTimeout(r, 10));
    return b.cards().length ? 'card' : 'done';
  }

  it('hands-free with handsFreeOverwrite: an overwrite with the text the person asked for goes without the card; anything else still asks', async () => {
    const asked = { ...fill, writes: ['call mom'] };
    const on = bridge('Write "call mom" in Notepad', asked, { handsFree: true, handsFreeOverwrite: true });
    const step = on.requests.call(on.chatId, call, signal);
    expect(await cardOrDone(on, step)).toBe('done');
    await expect(step).resolves.toMatch(/Done/);
    // The setting off (hands-free alone): the card, as before.
    const off = bridge('Write "call mom" in Notepad', asked, { handsFree: true });
    expect(await cardOrDone(off, off.requests.call(off.chatId, call, signal))).toBe('card');
    expect(off.cards()[0]).toMatchObject({ once: true, guard: OVERWRITE_WORDS });
    // Text the person did not say: the card.
    const made = bridge('Write a note to my mom in Notepad', asked, { handsFree: true, handsFreeOverwrite: true });
    expect(await cardOrDone(made, made.requests.call(made.chatId, call, signal))).toBe('card');
    // Without hands-free the setting does nothing.
    const careful = bridge('Write "call mom" in Notepad', asked, { handsFreeOverwrite: true });
    expect(await cardOrDone(careful, careful.requests.call(careful.chatId, call, signal))).toBe('card');
    // Deleting still asks with the setting on: only the overwrite card is skipped.
    const del: Prepared = { ...asked, risk: 'caution', overwrite: undefined };
    const caution = bridge('Write "call mom" in Notepad', del, { handsFree: true, handsFreeOverwrite: true });
    expect(await cardOrDone(caution, caution.requests.call(caution.chatId, call, signal))).toBe('card');
  });
});

describe('a window the app opens itself is followed', () => {
  it('from the taskbar too, which stands above every window: a folder opened since is taken wherever it stands (Windows)', () => {
    // The desktop's own process shows both. The rule is the script's (compiled by Windows itself), so its text is held here.
    expect(PS.uiRead).toMatch(/bool shell = Looks && IsTaskbar\(ph\);\s+foreach \(var h in TopWindows\(pid\)\) \{\s+if \(h == ph\) \{ if \(shell\) continue; break; \}\s+if \(shell && !NewFolder\(ph, h\)\) continue;/);
    // Only the taskbar's two windows: the desktop is under every window, and what is in front of it is told as for any.
    expect(PS.uiRead).toMatch(/static bool IsTaskbar\(IntPtr h\) \{ var c = ClassOf\(h\); return c == "Shell_TrayWnd" \|\| c == "Shell_SecondaryTrayWnd"; \}/);
    // Only a read of the whole window goes there; whatever else is asked before it is refused.
    expect(PS.uiRead).toContain("[FlUi]::Looks = ($d.from -eq '-')");
    for (const other of [PS.uiAct, PS.uiKeys, PS.uiType, PS.uiPointer, PS.uiPoint, PS.uiFocused, PS.uiDescribe]) expect(other).toContain('[FlUi]::Looks = $false');
    expect(PS.uiRead).toContain('!Looks && FolderSince(pid) ? Answer("error", "window-new")');
  });
  it('Duplicate or New: the helper is told the windows seen, follows a new one, and later steps act in it', async () => {
    const runs: Exec[] = [];
    let reads = 0;
    const sys = new SystemControl({
      platform: 'darwin',
      home: '/Users/me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      uiHelper: '/app/bin/friedliver-ui',
      run: async (e): Promise<ExecResult> => {
        runs.push(e);
        if (e.file !== '/app/bin/friedliver-ui') return { code: 0, stdout: JSON.stringify({ apps: [{ name: 'TextEdit', pid: 70 }], windows: [] }), stderr: '' };
        // The first read: the original window; the second: the helper followed the duplicate the app opened.
        const reply = e.args[0] === 'read' ? (++reads === 1 ? { title: 'notes', window: '4242', windows: ['4242'] } : { title: 'notes copy', window: '5151', windows: ['5151', '4242'] }) : e.args[0] === 'describe' ? { role: 'button', name: 'Bold' } : { ok: true };
        return { code: 0, stdout: `${JSON.stringify({ trusted: true, nodes: [{ id: '0', role: 'window', name: 'w' }], ...reply })}\n`, stderr: '' };
      },
    });
    await (await sys.prepare({ tool: 'system_ui_read', app: 'TextEdit' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_read', app: 'TextEdit' })).run(signal);
    expect(runs.filter((e) => e.args[0] === 'read')[1].env).toMatchObject({ FL_UI_WINDOW: '4242', FL_UI_KNOWN: '4242' });
    await (await sys.prepare({ tool: 'system_ui_act', app: 'TextEdit', id: '0.1', action: 'press' })).run(signal);
    const act = runs.find((e) => e.args[0] === 'act')!;
    expect(act.env).toMatchObject({ FL_UI_WINDOW: '5151' });
    expect(act.env!.FL_UI_KNOWN!.split(',').sort()).toEqual(['4242', '5151']);
  });
});
