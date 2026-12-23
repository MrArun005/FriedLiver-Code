// The fixes from a tester's real run (2026-12-16; real desktop: realRun.test.ts), with programs mocked: app names that
// stick, system_open waiting for the window, Return in a Save As dialog, the person's own approval click, and the
// "finished" notification over the composer.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { plainWindow, weighs } from './letGo';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { hideFinishedToast, composerOnScreen } from '../src/host/surfaceState';
import { SystemControl, type Exec, type ExecResult, type Prepared } from '../src/host/system';
import { appKey, matchRunningApp, processNamesFor } from '../src/shared/appNames';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';

const signal = new AbortController().signal;
const HELPER = '/app/bin/friedliver-ui';

describe('which running app a name means (appNames.ts)', () => {
  const apps = [
    { name: 'win32calc', pid: 10 },
    { name: 'chrome', pid: 20 },
    { name: 'chrome', pid: 21 },
    { name: 'notepad', pid: 30 },
    { name: 'ApplicationFrameHost', pid: 40 },
  ];
  const windows = [
    { pid: 10, title: 'Calculator' },
    { pid: 20, title: 'Weather in Pune - Google Chrome' },
    { pid: 30, title: 'Untitled - Notepad' },
  ];

  it('the exact name first, any case, with or without .exe', () => {
    expect(matchRunningApp('Notepad.exe', apps, windows)?.pid).toBe(30);
    expect(appKey(' Google Chrome.exe ')).toBe('googlechrome');
  });

  it('a display name reaches the process it runs as: Calculator, Chrome, Google Chrome', () => {
    expect(matchRunningApp('Calculator', apps, windows)?.name).toBe('win32calc');
    expect(matchRunningApp('Chrome', apps, windows)?.pid).toBe(20);
    expect(matchRunningApp('Google Chrome', apps, windows)?.pid).toBe(20);
    expect(matchRunningApp('Calculator', [{ name: 'CalculatorApp', pid: 7 }, ...apps])?.name).toBe('CalculatorApp');
    expect(processNamesFor('Calculator')).toEqual(expect.arrayContaining(['calculatorapp', 'win32calc']));
  });

  it('by a window titled with the name, and never a guess between two apps', () => {
    expect(matchRunningApp('Paint 3D', [{ name: 'PaintStudio', pid: 1 }], [{ pid: 1, title: 'Untitled - Paint 3D' }])?.pid).toBe(1);
    expect(matchRunningApp('Note', [{ name: 'notepad', pid: 1 }, { name: 'onenote', pid: 2 }])).toBeUndefined();
    expect(matchRunningApp('Spotify', apps, windows)).toBeUndefined();
    expect(matchRunningApp('', apps, windows)).toBeUndefined();
  });
});

/** Windows with programs mocked: PowerShell answers by its script. */
function winControl(answer: (script: string, data: Record<string, unknown>, n: number) => string, over: { openWaitMs?: number; appDirs?: string[]; decode?: boolean } = {}) {
  const runs: { script: string; data: Record<string, unknown> }[] = [];
  const sys = new SystemControl({
    platform: 'win32',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: over.appDirs ?? [],
    uiSettleMs: 0,
    env: { SystemRoot: 'C:\\Windows' },
    ...(over.openWaitMs !== undefined ? { openWaitMs: over.openWaitMs } : {}),
    run: async (e: Exec): Promise<ExecResult> => {
      const lines = (e.input ?? '').split('\n');
      // A long script comes as the loader with the script itself on stdin's first line: with decode, that script.
      const script = over.decode && lines.length > 1 ? Buffer.from(lines[0], 'base64').toString('utf8') : Buffer.from(e.args[4], 'base64').toString('utf16le');
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(Buffer.from(lines.at(-1) ?? '', 'base64').toString('utf8')) as Record<string, unknown>;
      } catch {
        // No data.
      }
      runs.push({ script, data });
      return { code: 0, stdout: answer(script, data, runs.length), stderr: '' };
    },
  });
  return { sys, runs };
}

describe('a new window of an app already open (Notepad keeps all its windows in one process)', () => {
  it("is not taken for the last one read: typing into it is read back, and fixing it after select all asks nothing", async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(`${os.tmpdir()}/fl-apps-`);
    await writeFile(`${dir}/Notepad.lnk`, '');
    // Setup's Try it left its note open (window 11); the agent's system_open makes a new, empty one (window 12).
    let win = '11';
    const doc: Record<string, string> = { '11': 'Hello from FriedLiver: app control works.', '12': '' };
    const { sys } = winControl(
      (script, data) => {
        if (script.includes('Invoke-Item')) {
          win = '12';
          return '';
        }
        if (script.includes('[FlUi]::PtType')) {
          // The app takes some keys wrong.
          doc[win] = String(data.text).replace('early', 'aarly');
          return '{"trusted":true,"ok":true}';
        }
        if (script.includes('[FlUi]::PtFocused')) return '{"trusted":true,"role":"text area","name":"Text editor","secure":false}';
        if (script.includes('[FlUi]::Keys')) return '{"trusted":true,"ok":true}';
        if (script.includes('[FlUi]::Read(')) {
          const title = win === '11' ? 'Hello from FriedLiver - Notepad' : 'Untitled - Notepad';
          return JSON.stringify({ trusted: true, title, window: win, windows: ['11', '12'], nodes: [{ id: '0', role: 'window', name: title }, { id: '0.0', role: 'text area', name: 'Text editor', value: doc[win] }] });
        }
        if (script.includes('$r = @(Get-Process')) return JSON.stringify([{ id: 30, name: 'Notepad', title: win === '11' ? 'Hello from FriedLiver - Notepad' : 'Untitled - Notepad' }]);
        if (script.includes('ApplicationFrameWindow')) return 'null';
        return '{"trusted":true}';
      },
      { openWaitMs: 5000, appDirs: [dir], decode: true },
    );
    await (await sys.prepare({ tool: 'system_ui_read', app: 'Notepad' })).run(signal);
    expect(await (await sys.prepare({ tool: 'system_open', app: 'Notepad' })).run(signal)).toMatch(/^Opened Notepad: its window is up/);
    const tips = 'Arrive a little early.';
    expect(await (await sys.prepare({ tool: 'system_ui_type', app: 'Notepad', text: tips })).run(signal)).toMatch(/the text area holds “Arrive a little aarly\.”, not what was typed/);
    await (await sys.prepare({ tool: 'system_ui_keys', app: 'Notepad', keys: 'ctrl+a' })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_type', app: 'Notepad', text: tips })).overwrite).toBeUndefined();
  });
});

describe('app names that stick, and system_open that waits (Windows)', () => {
  it('"Calculator" opened, then named so: it is win32calc; no "isn\'t running"', async () => {
    const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(`${os.tmpdir()}/fl-apps-`);
    await mkdir(`${dir}/Accessories`, { recursive: true });
    await writeFile(`${dir}/Accessories/Calculator.lnk`, '');
    let opened = false;
    let polls = 0;
    const { sys } = winControl(
      (script) => {
        if (script.includes('Invoke-Item')) {
          opened = true;
          return '';
        }
        if (script.includes('Get-Process') && !script.includes('ApplicationFrameWindow')) {
          // The window shows on the third look after opening.
          if (opened) polls++;
          return JSON.stringify([{ id: 5, name: 'explorer', title: '' }, ...(opened && polls >= 3 ? [{ id: 77, name: 'win32calc', title: 'Calculator' }] : [])]);
        }
        if (script.includes('ApplicationFrameWindow')) return 'null';
        return '{"trusted":true,"title":"Calculator","nodes":[]}';
      },
      { openWaitMs: 5000, appDirs: [dir] },
    );
    const said = await (await sys.prepare({ tool: 'system_open', app: 'Calculator' })).run(signal);
    expect(said).toMatch(/^Opened Calculator: its window is up \(“Calculator”\)\. It runs as “win32calc”/);
    expect(polls).toBeGreaterThanOrEqual(3);
    expect((await sys.prepare({ tool: 'system_ui_read', app: 'Calculator' })).target).toBe('app:win32calc');
    expect((await sys.prepare({ tool: 'system_ui_read', app: 'calculator' })).target).toBe('app:win32calc');
  });

  it('says "still starting" honestly when no window comes within the wait', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(`${os.tmpdir()}/fl-apps-`);
    await writeFile(`${dir}/Slow App.lnk`, '');
    const { sys } = winControl((script) => (script.includes('Get-Process') && !script.includes('ApplicationFrameWindow') ? '[]' : script.includes('ApplicationFrameWindow') ? 'null' : ''), { openWaitMs: 700, appDirs: [dir] });
    const t = Date.now();
    const said = await (await sys.prepare({ tool: 'system_open', app: 'Slow App' })).run(signal);
    expect(said).toMatch(/^Slow App is still starting: no window of it is up after 1 seconds/);
    expect(Date.now() - t).toBeLessThan(5000);
  });

  it('a page sent to "Google Chrome" waits for its window, and "Google Chrome" then reaches chrome', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(`${os.tmpdir()}/fl-apps-`);
    await writeFile(`${dir}/Google Chrome.lnk`, '');
    let opened = false;
    const { sys } = winControl(
      (script) => {
        if (script.includes('Start-Process -FilePath ([string]$d.path)')) return void (opened = true), '';
        if (script.includes('Get-Process') && !script.includes('ApplicationFrameWindow')) return JSON.stringify(opened ? [{ id: 20, name: 'chrome', title: 'Weather in Pune - Google Chrome' }] : []);
        if (script.includes('ApplicationFrameWindow')) return 'null';
        return '{"trusted":true,"title":"x","nodes":[]}';
      },
      { openWaitMs: 3000, appDirs: [dir] },
    );
    const said = await (await sys.prepare({ tool: 'system_open', url: 'http://127.0.0.1:9/weather', in: 'Google Chrome' })).run(signal);
    expect(said).toMatch(/its window shows “Weather in Pune - Google Chrome” \(the page has started loading/);
    expect((await sys.prepare({ tool: 'system_ui_read', app: 'Google Chrome' })).target).toBe('app:chrome');
    expect((await sys.prepare({ tool: 'system_ui_read', app: 'Chrome' })).target).toBe('app:chrome');
  });

  it('a browser that was not open gets longer to start; one that was open does not, and never coming up is said', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(`${os.tmpdir()}/fl-apps-`);
    await writeFile(`${dir}/Google Chrome.lnk`, '');
    // Its window comes `after` ms from the start, or a window of its own stands there from before.
    const openIn = async (after: number, before: string) => {
      let at = 0;
      const { sys } = winControl(
        (script) => {
          if (script.includes('Start-Process -FilePath ([string]$d.path)')) return void (at = Date.now()), '';
          if (script.includes('Get-Process') && !script.includes('ApplicationFrameWindow')) {
            const title = at && Date.now() - at >= after ? 'Weather in Pune - Google Chrome' : before;
            return JSON.stringify(title ? [{ id: 20, name: 'chrome', title }] : []);
          }
          return script.includes('ApplicationFrameWindow') ? 'null' : '{"trusted":true,"title":"x","nodes":[]}';
        },
        { openWaitMs: 800, appDirs: [dir] },
      );
      return (await sys.prepare({ tool: 'system_open', url: 'http://127.0.0.1:9/weather', in: 'Google Chrome' })).run(signal);
    };
    expect(await openIn(1200, '')).toMatch(/its window shows “Weather in Pune - Google Chrome”/);
    expect(await openIn(60_000, '')).toMatch(/still starting: no browser window showed it after 2 seconds/);
    expect(await openIn(60_000, 'News - Google Chrome')).toMatch(/still starting: no browser window showed it after 1 seconds/);
  }, 15_000);

  it('"Chrome" opens the installed "Google Chrome"; a name that means nothing installed is still refused', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(`${os.tmpdir()}/fl-apps-`);
    await writeFile(`${dir}/Google Chrome.lnk`, '');
    await writeFile(`${dir}/WordPad.lnk`, '');
    const { sys } = winControl(() => '', { appDirs: [dir] });
    expect((await sys.prepare({ tool: 'system_open', app: 'Chrome' })).target).toBe('app:Google Chrome');
    await expect(sys.prepare({ tool: 'system_open', app: 'Word' })).rejects.toThrow(/No installed app is named “Word”/);
  });

  it('a Store app inside ApplicationFrameHost is the app, never the frame', async () => {
    const { sys, runs } = winControl((script) => {
      if (script.includes('ApplicationFrameWindow')) return JSON.stringify({ pid: 88, name: 'CalculatorApp' });
      if (script.includes('Get-Process')) return JSON.stringify([{ id: 40, name: 'ApplicationFrameHost', title: 'Calculator' }]);
      return '{"trusted":true,"title":"Calculator","nodes":[]}';
    });
    expect((await sys.prepare({ tool: 'system_ui_read', app: 'Calculator' })).target).toBe('app:CalculatorApp');
    // One look for the frame, with every process name Calculator may run as.
    const asked = runs.filter((r) => r.script.includes('ApplicationFrameWindow')).map((r) => r.data.names);
    expect(asked).toEqual([expect.arrayContaining(['calculator', 'calculatorapp', 'win32calc'])]);
  });
});

describe('Return in a Save As or Open dialog saves or opens: it is no send', () => {
  const RUNNING = JSON.stringify({ apps: [{ name: 'TextEdit', pid: 501, path: '/System/Applications/TextEdit.app' }], windows: [] });
  const mac = (describe: object) =>
    new SystemControl({
      platform: 'darwin',
      home: '/nonexistent-home',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      uiHelper: HELPER,
      run: async (e): Promise<ExecResult> => ({ code: 0, stdout: e.file === HELPER ? `${JSON.stringify({ trusted: true, ...(e.args[0] === 'read' && weighs(e.args[4]) ? plainWindow(describe) : describe) })}\n` : RUNNING, stderr: '' }),
    });

  it('its default button is Save: nothing risky; what the dialog asks still counts', async () => {
    const save = await mac({ role: 'text field', name: 'Save As:', dialog: 'Save As: Tags: Where:', default: 'Save' }).prepare({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'return' });
    expect(save).toMatchObject({ risk: 'none', once: false });
    const replace = await mac({ role: 'button', name: 'Replace', dialog: '“a.txt” already exists. Do you want to replace it?', default: 'Replace' }).prepare({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'return' });
    expect(replace).toMatchObject({ risk: 'caution' });
  });

  it('a dialog whose default sends still sends; one that cannot be told keeps the risk of a send', async () => {
    expect(await mac({ role: 'text field', name: 'To', dialog: 'Share this file', default: 'Send' }).prepare({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'return' })).toMatchObject({ risk: 'send' });
    expect(await mac({ role: 'text field', name: 'Name', dialog: 'Something' }).prepare({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'return' })).toMatchObject({ risk: 'send' });
  });
});

describe('the person\'s own click on a card', () => {
  /** Real approvals over a system whose `prepare` the test scripts; the chat on Full auto, "Do it", pause. */
  function bridge(prepare: (call: SystemCall, n: number) => Prepared, halted: { reason?: string }) {
    const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: 'Task', cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0, approval: 'full' as const };
    let state: AppState = reduce(reduce(EMPTY_STATE, { t: 'created', chat }), { t: 'items', chatId: chat.id, items: [{ kind: 'user', text: 'save my note', images: [] }] });
    let n = 0;
    let prepares = 0;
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
      system: {
        settings: () => ({ enabled: true, fullAutoAllowed: true, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
        prepare: async (call) => prepare(call, ++prepares),
        paused: () => halted.reason,
        resume: () => void (halted.reason = undefined),
        audit: () => {},
        done: () => {},
      },
    };
    const requests = new BridgeRequests(host);
    const cards = () => state.chats[0].items.filter((i): i is BridgeItem => i.kind === 'bridge' && i.state === 'awaiting' && !i.auto);
    return { requests, cards, chatId: chat.id };
  }

  const typing = (text: string, ran: string[]): Prepared => ({
    tool: 'system_ui_type',
    target: 'app:notepad',
    text,
    steady: 'Type “Trip”',
    summary: 'Type 4 characters in notepad',
    risk: 'none',
    run: async (_s, hooks) => (ran.push(hooks?.approved ?? ''), 'Typed.'),
  });

  it('a take-over seen while the card waited does not hold the step the person then allowed, nor the next', async () => {
    const halted: { reason?: string } = { reason: 'Paused: the person took over (they used the mouse or keyboard).' };
    const ran: string[] = [];
    const b = bridge(() => typing('Type “Trip” in text field “File name:”', ran), halted);
    const step = b.requests.call(b.chatId, { tool: 'system_ui_type', app: 'notepad', text: 'Trip' }, signal);
    for (let i = 0; i < 50 && !b.cards().length; i++) await new Promise((r) => setTimeout(r, 10));
    expect(b.cards()).toHaveLength(1);
    // The person's click elsewhere while it waited, then Allow.
    halted.reason = 'Paused: the person took over (they used the mouse or keyboard).';
    b.requests.answer(b.cards()[0].requestId, 'allow');
    await expect(step).resolves.toMatch(/Typed\./);
    expect(halted.reason).toBeUndefined();
    // The next step goes on unasked (Do it, nothing risky).
    await expect(b.requests.call(b.chatId, { tool: 'system_ui_type', app: 'notepad', text: 'Trip' }, signal)).resolves.toBeTruthy();
    expect(b.cards()).toHaveLength(0);
  });

  it('allowed on its card, a step whose words depend on the front app is checked by its steady words, then in front', async () => {
    const halted: { reason?: string } = { reason: 'Paused: the person took over (they used the mouse or keyboard).' };
    const ran: string[] = [];
    // Shown with Notepad in front ("in text field “File name:”"); after the person's click FriedLiver has the keyboard.
    const b = bridge((_call, n) => (n === 1 ? typing('Type “Trip” in text field “File name:”', ran) : { ...typing('Type “Trip” where the keyboard focus is', ran), unfocused: true }), halted);
    const step = b.requests.call(b.chatId, { tool: 'system_ui_type', app: 'notepad', text: 'Trip' }, signal);
    for (let i = 0; i < 50 && !b.cards().length; i++) await new Promise((r) => setTimeout(r, 10));
    b.requests.answer(b.cards()[0].requestId, 'allow');
    await expect(step).resolves.toBeTruthy();
    // What the card said goes with it: the step checks the field again once Notepad is in front.
    expect(ran).toEqual(['Type “Trip” in text field “File name:”']);
  });

  it('a field that really changed while the app kept the keyboard is still refused', async () => {
    const halted: { reason?: string } = { reason: 'Paused.' };
    const b = bridge((_call, n) => typing(n === 1 ? 'Type “Trip” in text field “File name:”' : 'Type “Trip” in text field “Search”', []), halted);
    const step = b.requests.call(b.chatId, { tool: 'system_ui_type', app: 'notepad', text: 'Trip' }, signal);
    for (let i = 0; i < 50 && !b.cards().length; i++) await new Promise((r) => setTimeout(r, 10));
    b.requests.answer(b.cards()[0].requestId, 'allow');
    await expect(step).rejects.toThrow(/changed after the user approved it/);
  });

  it('a target that really changed is still refused', async () => {
    const halted: { reason?: string } = { reason: 'Paused.' };
    const b = bridge((_call, n) => ({ ...typing('Type “Trip” in text field “File name:”', []), target: n === 1 ? 'app:notepad' : 'app:calc' }), halted);
    const step = b.requests.call(b.chatId, { tool: 'system_ui_type', app: 'notepad', text: 'Trip' }, signal);
    for (let i = 0; i < 50 && !b.cards().length; i++) await new Promise((r) => setTimeout(r, 10));
    b.requests.answer(b.cards()[0].requestId, 'allow');
    await expect(step).rejects.toThrow(/changed after the user approved it/);
  });
});

describe('the "finished" notification never sits over the composer', () => {
  const view = (kind: 'chat' | 'tasks' | 'welcome', visible: boolean, list = false) => ({ kind, list, visible: () => visible }) as never;

  it('a message box is on screen in a visible chat view or the Agent Manager, not in the chat list', () => {
    expect(composerOnScreen([view('chat', true)])).toBe(true);
    expect(composerOnScreen([view('tasks', true)])).toBe(true);
    expect(composerOnScreen([view('chat', true, true), view('chat', false)])).toBe(false);
  });

  it('put away when the person is in the message box, or back in the window with one on screen; never over a decision', () => {
    expect(hideFinishedToast({ finishedUp: true, decisionToasts: 0, composerActive: true })).toBe(true);
    expect(hideFinishedToast({ finishedUp: true, decisionToasts: 0, windowFocused: true, composerVisible: true })).toBe(true);
    expect(hideFinishedToast({ finishedUp: true, decisionToasts: 0, windowFocused: true, composerVisible: false })).toBe(false);
    expect(hideFinishedToast({ finishedUp: false, decisionToasts: 0, composerActive: true })).toBe(false);
    expect(hideFinishedToast({ finishedUp: true, decisionToasts: 1, composerActive: true })).toBe(false);
  });
});
