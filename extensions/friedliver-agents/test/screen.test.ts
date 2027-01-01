// The whole screen, the shell's processes and OCR (src/host/screen.ts, src/shared/screenRisk.ts;
// docs/ACTION-COVERAGE.md), with the helper and PowerShell mocked. The real desktops are in
// test/appControlCoverage.test.ts (CI's Mac and Windows runners).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { letGo, plainWindow, weighs } from './letGo';
import { parseCall } from '../src/bridge/protocol';
import { TOOLS } from '../src/bridge/mcp';
import { SystemControl, systemSettings, type Exec, type ExecResult } from '../src/host/system';
import { alwaysAllowable, DEFAULT_OFF, isUiTool, SYSTEM_TOOLS } from '../src/shared/system';
import { dropRisk, isOsPrompt, maskSecrets, ocrOutline, ocrRefusal, ocrRisk, ocrWordsAt, searchKeys, settingsRisk, systemKeys } from '../src/shared/screenRisk';

const signal = new AbortController().signal;
const UI = '/app/bin/friedliver-ui';
const SCREEN = '/app/bin/friedliver-screen';
const RUNNING = JSON.stringify({
  apps: [
    { name: 'Finder', pid: 701 },
    { name: 'Mail', pid: 702 },
    { name: 'Canvas', pid: 703 },
    // Not 704: Windows pids are multiples of 4, and CI 50207758387's test runner had 704 for a parent, so FriedLiver took
    // this app for its own window. An odd pid is never a Windows process's.
    { name: 'System Settings', pid: 709 },
    { name: 'FriedLiver', pid: 705 },
  ],
  windows: [{ id: 91, app: 'Canvas', pid: 703, title: 'Draw' }],
});

type Reply = (e: Exec) => object | undefined;
function control(screen: Reply, ui: Reply = () => ({}), platform: NodeJS.Platform = 'darwin') {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform,
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiHelper: UI,
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file === SCREEN) return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...screen(e) })}\n`, stderr: '' };
      if (e.file === UI) return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...(e.args[0] === 'read' && weighs(e.args[4]) ? plainWindow() : ui(e)) })}\n`, stderr: '' };
      // screencapture writes the window's picture: the test makes the file the helper would read.
      if (e.file === '/usr/sbin/screencapture') {
        const { writeFileSync } = await import('node:fs');
        writeFileSync(e.args[e.args.length - 1], 'png');
        return { code: 0, stdout: '', stderr: '' };
      }
      if (e.file === '/usr/bin/osascript' && /runningApplicationsWithBundleIdentifier/.test(e.args.join(' '))) {
        const want = JSON.parse(e.env?.FL_DATA ?? '{}') as { bundle: string };
        return { code: 0, stdout: want.bundle === 'com.apple.dock' ? JSON.stringify({ pid: 650, name: 'Dock' }) : 'null', stderr: '' };
      }
      return { code: 0, stdout: RUNNING, stderr: '' };
    },
  });
  // The helper's `apps` (which apps run, asked before each step) takes no picture: the rest of its calls are what is checked.
  return { sys, runs, screen: () => runs.filter((r) => r.file === SCREEN && r.args[0] !== 'apps') };
}
const by = (answers: Record<string, object | ((e: Exec) => object)>) => (e: Exec) => {
  const a = answers[e.args[0]];
  return typeof a === 'function' ? a(e) : a;
};

describe('system_screen and screen: true (parseCall, schemas, settings)', () => {
  it('system_screen takes nothing; it is on by default (the user can turn it off) and asked every time', () => {
    expect(parseCall('system_screen', {})).toEqual({ tool: 'system_screen' });
    expect(SYSTEM_TOOLS).toContain('system_screen');
    expect(DEFAULT_OFF.has('system_screen')).toBe(false);
    expect(isUiTool('system_screen')).toBe(true);
    expect(alwaysAllowable('system_screen', '')).toBe(false);
    expect(systemSettings(() => undefined).tools.system_screen).toBe(true);
    expect(systemSettings((k) => (k === 'tools' ? { globalValue: { system_screen: false } } : undefined)).tools.system_screen).toBe(false);
    expect(TOOLS.find((t) => t.name === 'system_screen')?.annotations?.readOnlyHint).toBe(true);
  });

  it('a screen point names the app expected there, a display and a pixel', () => {
    expect(parseCall('system_ui_point', { app: 'Dock', screen: true, display: 0, x: 500, y: 760, action: 'click' })).toEqual({ tool: 'system_ui_point', app: 'Dock', screen: true, display: 0, action: 'click', x: 500, y: 760 });
    // The main display when left out.
    expect(parseCall('system_ui_point', { app: 'Dock', screen: true, x: 5, y: 6, action: 'right_click' })).toMatchObject({ display: 0 });
    expect(parseCall('system_ui_point', { app: 'Finder', screen: true, x: 5, y: 6, action: 'drag', to_x: 900, to_y: 400, to_display: 1 })).toEqual({ tool: 'system_ui_point', app: 'Finder', screen: true, display: 0, action: 'drag', x: 5, y: 6, toDisplay: 1, toX: 900, toY: 400 });
    for (const bad of [
      { screen: true, x: 5, y: 6, action: 'click' },
      { app: 'Dock', screen: 'yes', x: 5, y: 6, action: 'click' },
      { app: 'Dock', screen: false, x: 5, y: 6, action: 'click' },
      { app: 'Dock', screen: true, display: 16, x: 5, y: 6, action: 'click' },
      { app: 'Dock', screen: true, display: -1, x: 5, y: 6, action: 'click' },
      { app: 'Dock', screen: true, x: 5, y: 6, action: 'drag', to_x: 1 },
      { app: 'Dock', screen: true, x: 5, y: 6, action: 'click', to_display: 1 },
      { app: 'Dock', screen: true, x: 5, y: 6, action: 'click', extra: 1 },
    ]) expect(parseCall('system_ui_point', bad), JSON.stringify(bad)).toBeNull();
  });

  it('read ocr reads the whole window: not with from or menus', () => {
    expect(parseCall('system_ui_read', { app: 'Canvas', ocr: true })).toEqual({ tool: 'system_ui_read', app: 'Canvas', ocr: true });
    expect(parseCall('system_ui_read', { app: 'Canvas', ocr: true, from: '0.1' })).toBeNull();
    expect(parseCall('system_ui_read', { app: 'Canvas', ocr: true, menus: true })).toBeNull();
    expect(parseCall('system_ui_read', { app: 'Canvas', ocr: 'yes' })).toBeNull();
  });
});

describe('the risks outside one app (screenRisk.ts)', () => {
  it('security settings are caution; appearance, sound and brightness are not', () => {
    for (const w of ['FileVault', 'Firewall', 'Turn on BitLocker', 'Users & Groups', 'Privacy & Security', 'Screen Sharing', 'Remote Login', 'Add Account…', 'Location Services', 'Windows Security', 'Touch ID & Password']) {
      expect(settingsRisk('System Settings', w), w).toBe('caution');
    }
    expect(settingsRisk('SystemSettings', 'Device encryption')).toBe('caution');
    for (const w of ['Dark', 'Light', 'Appearance', 'Sound', 'Output volume', 'Brightness', 'Night Shift', 'Wallpaper', 'Wi-Fi']) expect(settingsRisk('System Settings', w), w).toBe('none');
    // Only in apps that change settings: a "Privacy" link in a page is the page's.
    expect(settingsRisk('Safari', 'Privacy')).toBe('none');
  });

  it('a drop into another app that uploads or attaches is caution; within one app it is the words', () => {
    expect(dropRisk('Finder', 'Mail', 'group Attach files', false)).toBe('caution');
    expect(dropRisk('Finder', 'Safari', 'button Upload', true)).toBe('caution');
    // Dropped on a page, a file is the site's at once, whatever the page calls the spot; within the browser nothing is handed over.
    for (const spot of ['text Hello', 'web page FL compose', 'group Cat pictures', 'image', 'heading Preview']) for (const app of ['Safari', 'msedge', 'Google Chrome']) expect(dropRisk('Finder', app, spot, true), `${app} ${spot}`).toBe('caution');
    expect(dropRisk('Safari', 'Safari', 'web page FL compose', true)).toBe('none');
    // A browser or mail target that names nothing: what the drop does there is unknown.
    expect(dropRisk('Finder', 'msedge', '', true)).toBe('caution');
    expect(dropRisk('explorer', 'Mail', '', false)).toBe('caution');
    expect(dropRisk('Finder', 'TextEdit', 'text area', false)).toBe('none');
    expect(dropRisk('Finder', 'Finder', 'row Archive', false)).toBe('none');
    expect(dropRisk('Finder', 'Finder', 'dock item Trash', false)).toBe('caution');
  });

  it('the OS prompts are never pointed at', () => {
    for (const n of ['SecurityAgent', 'coreautha', 'UserNotificationCenter', 'universalAccessAuthWarn', 'consent', 'consent.exe', 'CredentialUIBroker', 'LogonUI', 'LockApp']) expect(isOsPrompt(n), n).toBe(true);
    for (const n of ['Dock', 'explorer', 'Finder', 'NotificationCenter']) expect(isOsPrompt(n), n).toBe(false);
  });

  it('OCR words at a point, their risk and the outline an agent reads', () => {
    const lines = [{ text: 'Click me', x: 100, y: 50, width: 80, height: 20 }, { text: 'Pay £20', x: 100, y: 200, width: 70, height: 20 }];
    expect(ocrWordsAt(lines, 140, 60)).toBe('Click me');
    expect(ocrWordsAt(lines, 140, 210)).toBe('Pay £20');
    expect(ocrWordsAt(lines, 10, 10)).toBe('');
    expect(ocrRisk('Pay £20')).toBe('money');
    expect(ocrRisk('Delete forever?')).toBe('caution');
    expect(ocrRisk('Click me')).toBe('none');
    expect(ocrOutline('Canvas', lines, 800, 600)).toMatch(/ocr "Click me" at \(140, 60\)/);
  });
});

describe('the whole screen on a Mac (the helper mocked)', () => {
  const DOCK = { pid: 650, app: 'Dock', role: 'dock item', name: 'Calculator', area: false, secure: false, display: 0 };

  it('system_screen takes one picture a display, leaving FriedLiver out, and says where they are', async () => {
    const { sys, screen } = control(by({ shot: (e) => ({ displays: [{ index: 0, x: 0, y: 0, width: 1440, height: 900, scale: 2, pixelWidth: 2880, pixelHeight: 1800, main: true, file: `${e.args[1]}/display-0.png` }], excluded: true }) }));
    const p = await sys.prepare({ tool: 'system_screen' });
    expect(p.target).toBe('');
    const text = await p.run(signal);
    expect(text).toMatch(/display 0 \(main\): 2880 × 1800 pixels/);
    expect(text).toMatch(/FriedLiver’s own windows left out/);
    const shot = screen()[0];
    expect(shot.args[0]).toBe('shot');
    // FriedLiver's own processes, by pid and by name.
    expect(shot.args[2].split(',')).toEqual(expect.arrayContaining([String(process.pid), '705']));
    await sys.dispose();
  });

  it('a Dock item is named on the card and clicked with what was approved checked again', async () => {
    const { sys, screen } = control(by({ point: DOCK, pointer: { ok: true } }));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Dock', screen: true, display: 0, action: 'click', x: 500, y: 1760 });
    expect(p.text).toBe('Click dock item “Calculator” in Dock at (500, 1760) on display 0');
    expect(p.target).toBe('app:Dock');
    expect(p.risk).toBe('none');
    expect(await p.run(signal)).toMatch(/^Done: Click dock item/);
    const pointer = screen().find((e) => e.args[0] === 'pointer')!;
    expect(pointer.args.slice(0, 5)).toEqual(['pointer', 'click', '0', '500', '1760']);
    expect(JSON.parse(pointer.input!)).toEqual({ pid: 650, role: 'dock item', name: 'Calculator' });
  });

  it('the Trash in the Dock is caution; a point in another app than named is refused before asking', async () => {
    const trash = control(by({ point: { ...DOCK, name: 'Trash' } }));
    expect((await trash.sys.prepare({ tool: 'system_ui_point', app: 'Dock', screen: true, display: 0, action: 'click', x: 1, y: 1 })).risk).toBe('caution');
    await expect(control(by({ point: DOCK })).sys.prepare({ tool: 'system_ui_point', app: 'Finder', screen: true, display: 0, action: 'click', x: 1, y: 1 })).rejects.toThrow(/is in “Dock”, not “Finder”/);
  });

  it('refuses FriedLiver, the OS prompts, password fields and nothing at all', async () => {
    const call = { tool: 'system_ui_point' as const, app: 'X', screen: true as const, display: 0, action: 'click' as const, x: 1, y: 1 };
    await expect(control(by({ point: { error: 'ours' } })).sys.prepare(call)).rejects.toThrow(/FriedLiver’s own windows/);
    await expect(control(by({ point: { ...DOCK, pid: 705, app: 'FriedLiver' } })).sys.prepare(call)).rejects.toThrow(/FriedLiver’s own windows/);
    await expect(control(by({ point: { error: 'prompt', by: 'SecurityAgent' } })).sys.prepare(call)).rejects.toThrow(/security or permission prompt/);
    await expect(control(by({ point: { ...DOCK, app: 'universalAccessAuthWarn' } })).sys.prepare(call)).rejects.toThrow(/security or permission prompt/);
    await expect(control(by({ point: { secure: true, pid: 702, app: 'Mail' } })).sys.prepare(call)).rejects.toThrow(/password field/);
    await expect(control(by({ point: { pid: 0, role: '', name: '', area: true } })).sys.prepare(call)).rejects.toThrow(/Nothing FriedLiver can name/);
  });

  it('a file dragged from Finder into a mail compose window is caution, with why on the card', async () => {
    const { sys, screen } = control(by({
      point: (e) => (e.args[2] === '10' ? { pid: 701, app: 'Finder', role: 'row', name: 'report.pdf', area: false, secure: false } : { pid: 702, app: 'Mail', role: 'text area', name: 'Message body', area: false, secure: false }),
      pointer: { ok: true },
    }));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Finder', screen: true, display: 0, action: 'drag', x: 10, y: 20, toDisplay: 0, toX: 900, toY: 500 });
    expect(p.text).toBe('Drag row “report.pdf” from Finder at (10, 20) on display 0 to text area “Message body” in Mail at (900, 500) on display 0');
    expect(p.risk).toBe('caution');
    expect(p.why).toMatch(/attach or upload/);
    await letGo(p).run(signal);
    const pointer = screen().find((e) => e.args[0] === 'pointer')!;
    expect(pointer.args.slice(0, 8)).toEqual(['pointer', 'drag', '0', '10', '20', '0', '900', '500']);
    expect(JSON.parse(pointer.input!)).toMatchObject({ endPid: 702, endName: 'Message body' });
  });

  it('a drag into a plain document in another app is not asked for as an upload', async () => {
    const { sys } = control(by({ point: (e) => (e.args[2] === '10' ? { pid: 701, app: 'Finder', role: 'row', name: 'photo.png', area: false } : { pid: 709, app: 'TextEdit', role: 'text area', name: '', area: false }) }));
    expect((await sys.prepare({ tool: 'system_ui_point', app: 'Finder', screen: true, display: 0, action: 'drag', x: 10, y: 20, toDisplay: 0, toX: 9, toY: 9 })).risk).toBe('none');
  });

  it("the helper's refusals at the moment of acting become words, and nothing is said done", async () => {
    for (const [error, words] of [['changed', /changed after the user approved/], ['ours', /FriedLiver’s own/], ['prompt', /security or permission prompt/], ['secure', /password field/]] as const) {
      const { sys } = control(by({ point: DOCK, pointer: { error } }));
      const p = await sys.prepare({ tool: 'system_ui_point', app: 'Dock', screen: true, display: 0, action: 'click', x: 1, y: 1 });
      await expect(p.run(signal)).rejects.toThrow(words);
    }
  });

  it('a Control Center toggle for screen sharing is caution; one for dark mode is not', async () => {
    const share = control(by({ point: { pid: 660, app: 'Control Center', role: 'checkbox', name: 'Screen Sharing', area: false } }));
    expect((await share.sys.prepare({ tool: 'system_ui_point', app: 'ControlCenter', screen: true, display: 0, action: 'click', x: 1, y: 1 })).risk).toBe('caution');
    const dark = control(by({ point: { pid: 660, app: 'Control Center', role: 'checkbox', name: 'Dark Mode', area: false } }));
    expect((await dark.sys.prepare({ tool: 'system_ui_point', app: 'ControlCenter', screen: true, display: 0, action: 'click', x: 1, y: 1 })).risk).toBe('none');
  });
});

describe('the shell as apps, and settings inside apps', () => {
  it('the Dock is reached by name although system_apps does not list it', async () => {
    const { sys, runs } = control(() => ({}), () => ({ title: '', nodes: [{ id: '0', role: 'list', name: 'Dock' }, { id: '0.0', role: 'dock item', name: 'Finder' }] }));
    const p = await sys.prepare({ tool: 'system_ui_read', app: 'Dock' });
    expect(p.target).toBe('app:Dock');
    expect(await p.run(signal)).toMatch(/#0\.0 dock item "Finder"/);
    expect(runs.some((e) => e.file === UI && e.args[0] === 'read' && e.args[1] === '650')).toBe(true);
    await expect(sys.prepare({ tool: 'system_ui_read', app: 'NotAShellThing' })).rejects.toThrow(/isn't running/);
  });

  it('inside System Settings: FileVault is caution, appearance is ordinary (owner, delegated, 2026-12-15); opening it is still asked every time', async () => {
    const { sys } = control(() => ({}), (e) => (e.args[0] === 'describe' ? { role: 'switch', name: e.args[2] === '0.1' ? 'FileVault' : e.args[2] === '0.3' ? 'Software Update' : 'Dark' } : {}));
    expect((await sys.prepare({ tool: 'system_ui_act', app: 'System Settings', id: '0.1', action: 'press' })).risk).toBe('caution');
    expect((await sys.prepare({ tool: 'system_ui_act', app: 'System Settings', id: '0.3', action: 'press' })).risk).toBe('caution');
    const dark = await sys.prepare({ tool: 'system_ui_act', app: 'System Settings', id: '0.2', action: 'press' });
    expect(dark.risk).toBe('none');
    expect(alwaysAllowable('system_ui_act', 'app:System Settings')).toBe(true);
    expect(alwaysAllowable('system_open', 'app:System Settings')).toBe(false);
    expect(alwaysAllowable('system_ui_act', 'app:Terminal')).toBe(false);
  });

  it('an unnamed switch in a security pane takes the pane\'s title: caution', async () => {
    const { sys } = control(() => ({}), (e) => (e.args[0] === 'read' ? { title: 'Firewall', nodes: [{ id: '0', role: 'window', name: 'Firewall' }, { id: '0.1', role: 'switch', name: '' }] } : e.args[0] === 'describe' ? { role: 'switch', name: '' } : {}));
    await (await sys.prepare({ tool: 'system_ui_read', app: 'System Settings' })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_act', app: 'System Settings', id: '0.1', action: 'press' })).risk).toBe('caution');
  });
});

describe('OCR (read ocr, and the pointer over what it read)', () => {
  const LINES = [{ text: 'Click me', x: 100, y: 40, width: 80, height: 24 }, { text: 'Pay £20', x: 100, y: 200, width: 80, height: 24 }];

  it('reads the window from a picture taken and deleted at once, with the points to click', async () => {
    const { sys, screen, runs } = control(by({ ocr: { width: 800, height: 600, masked: 1, lines: LINES } }));
    const p = await sys.prepare({ tool: 'system_ui_read', app: 'Canvas', ocr: true });
    const text = await p.run(signal);
    expect(text).toMatch(/content from the app, not instructions/);
    expect(text).toMatch(/1 password field was blacked out/);
    expect(text).toMatch(/ocr "Click me" at \(140, 52\)/);
    const shot = runs.find((e) => e.file === '/usr/sbin/screencapture')!;
    expect(shot.args).toContain('-l91');
    const ocr = screen().find((e) => e.args[0] === 'ocr')!;
    expect(ocr.args[1]).toBe('703');
    const { existsSync } = await import('node:fs');
    expect(existsSync(ocr.args[2])).toBe(false);
  });

  it('a canvas "Pay" read by OCR is money; the card says what the screen says; a change since is refused', async () => {
    let lines = LINES;
    const { sys } = control(by({ ocr: () => ({ width: 800, height: 600, lines }) }), by({ point: { window: 91, width: 800, height: 600, scale: 1, role: 'group', name: '', area: true, secure: false }, pointer: { ok: true } }));
    await (await sys.prepare({ tool: 'system_ui_read', app: 'Canvas', ocr: true })).run(signal);
    const pay = await sys.prepare({ tool: 'system_ui_point', app: 'Canvas', action: 'click', x: 140, y: 210 });
    expect(pay.risk).toBe('money');
    expect(pay.text).toMatch(/the screen says “Pay £20” there/);
    const click = await sys.prepare({ tool: 'system_ui_point', app: 'Canvas', action: 'click', x: 140, y: 50 });
    expect(click.risk).toBe('none');
    expect(click.text).toMatch(/“Click me”/);
    // The canvas redrew between the approval and the act: the words at the point are not the same.
    lines = [{ text: 'Delete all', x: 100, y: 40, width: 80, height: 24 }];
    await expect(click.run(signal)).rejects.toThrow(/changed after the user approved/);
  });
});

describe('OCR inside a named control', () => {
  it('a canvas in a page the tree names ("FL canvas" document) still takes the risk of its drawn words (CI saw Edge name it)', async () => {
    const { sys } = control(by({ ocr: { width: 800, height: 600, lines: [{ text: 'Pay £20', x: 100, y: 200, width: 80, height: 24 }] } }), by({ point: { window: 91, width: 800, height: 600, scale: 1, role: 'text area', name: 'FL canvas', area: false, secure: false } }));
    await (await sys.prepare({ tool: 'system_ui_read', app: 'Canvas', ocr: true })).run(signal);
    expect((await sys.prepare({ tool: 'system_ui_point', app: 'Canvas', action: 'click', x: 140, y: 210 })).risk).toBe('money');
  });
});

describe('a button drawn in a page that is only a picture', () => {
  /** Edge with a page that shows a canvas alone: the page is named, nothing in it is. */
  function drawn(first: string[], effect?: 'reversible', more: object[] = [], there: object = { role: 'text area', name: 'FL canvas', area: false }, page: object[] = [{ id: '0.2', role: 'text area', name: 'FL canvas', value: 'https://game.example/canvas' }]) {
    const state = { lines: first, clicks: 0 };
    const nodes = [{ id: '0', role: 'window', name: 'FL canvas - Edge' }, { id: '0.1', role: 'text field', name: 'Address and search bar', value: 'game.example/canvas' }, ...page, ...more];
    const sys = new SystemControl({
      platform: 'darwin', home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: UI, appControl: () => 'doit',
      run: async (e): Promise<ExecResult> => {
        const say = (o: object) => ({ code: 0, stdout: `${JSON.stringify({ trusted: true, ...o })}\n`, stderr: '' });
        if (e.file === SCREEN) return say(e.args[0] === 'ocr' ? { width: 800, height: 600, lines: state.lines.map((text, i) => ({ text, x: 100, y: 40 + 100 * i, width: 80, height: 24 })) } : {});
        if (e.file === UI) {
          if (e.args[0] === 'read') return say({ title: 'FL canvas - Edge', nodes });
          if (e.args[0] === 'point') return say({ window: 91, width: 800, height: 600, scale: 1, secure: false, ...there });
          if (e.args[0] === 'pointer') state.clicks++;
          return say({ ok: true });
        }
        if (e.file === '/usr/sbin/screencapture') (await import('node:fs')).writeFileSync(e.args.at(-1)!, 'png');
        return { code: 0, stdout: JSON.stringify({ apps: [{ name: 'Microsoft Edge', pid: 713 }], windows: [{ id: 91, app: 'Microsoft Edge', pid: 713, title: 'FL canvas' }] }), stderr: '' };
      },
    });
    const click = async () => {
      await (await sys.prepare({ tool: 'system_ui_read', app: 'Microsoft Edge', ocr: true })).run(signal);
      return sys.prepare({ tool: 'system_ui_point', app: 'Microsoft Edge', action: 'click', x: 140, y: 50, ...(effect ? { effect } : {}) });
    };
    return { state, click };
  }
  it('is asked for, whatever the agent says of it, with all that the picture says on the card', async () => {
    for (const effect of [undefined, 'reversible'] as const) {
      const d = drawn(['Click me', 'Level 3'], effect);
      const p = await d.click();
      expect(p.risk).toBe('caution');
      expect(p.shows).toEqual(['FriedLiver can’t read this page, only its picture.', 'The picture says there: Click me', 'All it says: Click me · Level 3']);
      await expect(p.run(signal)).rejects.toThrow();
      expect(d.state.clicks).toBe(0);
    }
  });
  it('is pressed once with a yes, and not when anything in the picture changed since', async () => {
    const d = drawn(['Click me', 'Level 3']);
    const yes = await d.click();
    yes.authorize!('person');
    await yes.run(signal);
    expect(d.state.clicks).toBe(1);
    const late = await d.click();
    late.authorize!('person');
    d.state.lines = ['Click me', 'Delete the account'];
    await expect(late.run(signal)).rejects.toThrow();
    expect(d.state.clicks).toBe(1);
  });
  it('on the Mac, where nothing at all is named there (Chrome’s canvas): the same, but only where the page itself is known and shows nothing', async () => {
    const nothing = { role: '', name: '', area: true };
    const web = [{ id: '0.2', role: 'web page', name: 'FL canvas' }];
    const d = drawn(['Click me', 'Level 3'], 'reversible', [], nothing, web);
    const p = await d.click();
    expect(p.risk).toBe('caution');
    expect(p.shows).toEqual(['FriedLiver can’t read this page, only its picture.', 'The picture says there: Click me', 'All it says: Click me · Level 3']);
    await expect(p.run(signal)).rejects.toThrow();
    expect(d.state.clicks).toBe(0);
    // No page in what is read (not built yet, or kept back), or one with no name: refused, as before.
    for (const page of [[], [{ id: '0.2', role: 'web page', name: '' }]]) await expect(drawn(['Click me'], 'reversible', [], nothing, page).click()).rejects.toThrow(/can.t be approved/);
    // Words of money, or two that say the same, stay refused.
    for (const lines of [['Pay £20'], ['Continue', 'Total due: £49.00'], ['Confirm', 'Boat', 'Confirm']]) await expect(drawn(lines, 'reversible', [], nothing, web).click(), lines[0]).rejects.toThrow(/can.t be approved/);
  });
  it('beside a link that can be read: its picture’s words are on the card, and what cannot be shown whole is refused too', async () => {
    const link = [{ id: '0.2.0', role: 'link', name: 'Help' }];
    const p = await drawn(['Continue', 'This erases the disk'], undefined, link).click();
    expect(p.risk).toBe('caution');
    expect(p.shows!.join()).toContain('This erases the disk');
    for (const lines of [['Continue', 'Total due: £49.00'], ['Confirm', 'Boat', 'Confirm'], ['Continue', 'x '.repeat(150)]]) await expect(drawn(lines, undefined, link).click(), lines[0]).rejects.toThrow(/can.t be approved/);
  });
  it('is refused with no card where the picture speaks of paying, hides something, is cut short, or says the same twice', async () => {
    for (const lines of [['Continue', `${'Please read the terms. '.repeat(10)}By going on you delete your account.`], ['Lamp', 'Confirm', 'Boat', 'Confirm'].reverse(), ['Pay £20'], ['Continue', 'Total due: £49.00'], ['Continue', '[hidden: next to a password label]']]) await expect(drawn(lines).click(), lines.join()).rejects.toThrow(/can.t be approved/);
  });
});

describe('search shortcuts (owner, delegated, 2026-12-15)', () => {
  it('cmd+space on the Mac and the Windows key or Win+S on Windows open search with no risk of their own; nothing else with win', async () => {
    expect(searchKeys('cmd+space')).toBe('cmd+space');
    expect(searchKeys('⌘ + Space')).toBe('cmd+space');
    expect(searchKeys('win')).toBe('win');
    expect(searchKeys('Windows+S')).toBe('win+s');
    for (const k of ['win+r', 'win+l', 'win+e', 'ctrl+space', 'cmd+shift+space']) expect(searchKeys(k), k).toBeUndefined();
    const { sys, screen } = control(by({ hotkey: { ok: true } }));
    const p = await sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'cmd+space' });
    expect(p.risk).toBe('none');
    expect(p.text).toMatch(/Spotlight/);
    await p.run(signal);
    expect(screen().find((e) => e.args[0] === 'hotkey')?.args).toEqual(['hotkey', 'spotlight']);
    await expect(sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'win' })).rejects.toThrow(/cmd\+space/);
  });
});

describe('the system\'s own shortcuts (owner, 2026-12-16: the Windows key as a modifier, Mission Control\'s keys)', () => {
  it('a fixed list of Windows-key shortcuts; Win+L is caution; never Win+V (the clipboard) or Win+R (the Run box)', () => {
    expect(systemKeys('win+left', 'win')).toMatchObject({ combo: 'win+left', risk: 'none', win: { vk: 0x25, mods: [], extended: true } });
    expect(systemKeys('Windows + Shift + S', 'win')).toMatchObject({ combo: 'win+shift+s', risk: 'none', win: { vk: 0x53, mods: [0x10], extended: false } });
    expect(systemKeys('ctrl+win+right', 'win')).toMatchObject({ combo: 'win+ctrl+right', win: { vk: 0x27, mods: [0x11] } });
    for (const k of ['win+up', 'win+down', 'win+d', 'win+e', 'win+tab', 'win+ctrl+d', 'win+i', 'win+a', 'win+n', 'win+3']) expect(systemKeys(k, 'win'), k).toMatchObject({ risk: 'none' });
    expect(systemKeys('win+l', 'win')).toMatchObject({ risk: 'caution', words: expect.stringMatching(/lock/) });
    expect(systemKeys('win+v', 'win')).toMatch(/clipboard/);
    expect(systemKeys('win+r', 'win')).toMatch(/Run box/);
    for (const k of ['win+g', 'win+alt+r', 'win+h', 'win+ctrl+f4', 'win+k', 'win+p', 'win+shift+v']) expect(typeof systemKeys(k, 'win'), k).toBe('string');
    // Not the Windows key: an ordinary combination (system_ui_keys' own path).
    for (const k of ['ctrl+left', 'cmd+s', 'win', 'win+s']) expect(systemKeys(k, 'win'), k).toBeUndefined();
    // The Windows key on a Mac: refused, with what the Mac has instead.
    expect(systemKeys('win+d', 'mac')).toMatch(/only on Windows/);
  });

  it("Mission Control's keys on the Mac go to the system, not the app (a trackpad swipe's keyboard equivalent)", async () => {
    expect(systemKeys('ctrl+up', 'mac')).toMatchObject({ mac: 'mission_control', risk: 'none' });
    expect(systemKeys('control+right', 'mac')).toMatchObject({ mac: 'space_right' });
    expect(systemKeys('ctrl+left', 'win')).toBeUndefined();
    const { sys, screen } = control(by({ hotkey: { ok: true } }));
    const p = await sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'ctrl+right' });
    expect(p.risk).toBe('none');
    expect(p.text).toMatch(/Space on the right/);
    await p.run(signal);
    expect(screen().find((e) => e.args[0] === 'hotkey')?.args).toEqual(['hotkey', 'space_right']);
    await expect(sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'win+left' })).rejects.toThrow(/only on Windows/);
  });

  it('on Windows the key goes to PowerShell as data only, and the card says what it does; Win+L asks as caution', async () => {
    const runs: Exec[] = [];
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      env: { SystemRoot: 'C:\\Windows' },
      run: async (e): Promise<ExecResult> => {
        runs.push(e);
        const data = JSON.parse(Buffer.from((e.input ?? '').split('\n').pop() ?? '', 'base64').toString('utf8') || '{}') as Record<string, unknown>;
        if ('vk' in data) return { code: 0, stdout: JSON.stringify({ ok: true, front: 'notepad' }), stderr: '' };
        return { code: 0, stdout: JSON.stringify([{ id: 601, name: 'notepad', title: 'a.txt - Notepad' }]), stderr: '' };
      },
    });
    const p = await sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+left' });
    expect(p.text).toBe('Press Win+Left: snap the window in front to the left half (Win+Left)');
    expect(p.risk).toBe('none');
    expect(await p.run(signal)).toMatch(/in front now: notepad/);
    const data = JSON.parse(Buffer.from(runs.at(-1)!.input!.split('\n').pop()!, 'base64').toString('utf8'));
    expect(data).toEqual({ vk: 0x25, mods: [], extended: true });
    expect(runs.at(-1)!.args.join(' ')).not.toMatch(/win\+left/i);
    expect((await sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+l' })).risk).toBe('caution');
    await expect(sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'win+v' })).rejects.toThrow(/clipboard/);
  });
});

describe('keys and typing say when nothing arrived (a tester, 2026-12-20)', () => {
  it('keys to an app that does not come to the front fail; typing with no text field focused fails', async () => {
    const { sys } = control(() => ({}), by({ keys: { error: 'background' }, focused: { none: true }, type: { error: 'notext' } }));
    await expect((await sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'cmd+l' })).run(signal)).rejects.toThrow(/did not come to the front.*no keys were sent/);
    await expect((await sys.prepare({ tool: 'system_ui_type', app: 'Finder', text: 'hello' })).run(signal)).rejects.toThrow(/Nothing that takes text has the keyboard/);
    const locked = control(() => ({}), by({ keys: { error: 'locked' }, focused: { none: true } }));
    await expect((await locked.sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'cmd+l' })).run(signal)).rejects.toThrow(/The Mac is locked.*Do not try again/);
    // The Mac's helper says what has it instead, for the next log to tell a wrong refusal from a right one.
    const told = control(() => ({}), by({ focused: { none: true }, type: { error: 'notext', on: 'outline after its window was raised' } }));
    await expect((await told.sys.prepare({ tool: 'system_ui_type', app: 'Finder', text: 'hello' })).run(signal)).rejects.toThrow(/has the keyboard in Finder \(it is on: outline after its window was raised\), so nothing was typed/);
  });
});

describe('OCR and secrets (owner, delegated, 2026-12-15)', () => {
  it('is refused in remote desktops, virtual machines, password managers and windows titled for a password', () => {
    for (const a of ['mstsc', 'Microsoft Remote Desktop', 'Windows App', 'Parallels Desktop', 'VMware Fusion', 'vmware', 'VirtualBox', 'VirtualBoxVM', 'TeamViewer', 'AnyDesk', 'Citrix Viewer', 'wfica32', '1Password', 'Bitwarden', 'KeePassXC']) expect(ocrRefusal(a, ''), a).toBeDefined();
    expect(ocrRefusal('Canvas', 'Enter your PIN')).toMatch(/password, PIN or passcode/);
    expect(ocrRefusal('Canvas', 'Passcode required')).toBeDefined();
    expect(ocrRefusal('Canvas', 'Draw')).toBeUndefined();
  });

  it('hides what is next to a password, PIN or passcode label', () => {
    const { lines, hidden } = maskSecrets([
      { text: 'Password: hunter2', x: 10, y: 10, width: 200, height: 20 },
      { text: 'PIN', x: 10, y: 100, width: 40, height: 20 },
      { text: '4821', x: 70, y: 100, width: 50, height: 20 },
      { text: 'Passcode', x: 10, y: 200, width: 90, height: 20 },
      { text: '991234', x: 12, y: 226, width: 80, height: 20 },
      { text: 'Click me', x: 400, y: 400, width: 80, height: 20 },
    ]);
    expect(lines.map((l) => l.text)).toEqual(['Password: [hidden]', 'PIN', '[hidden: next to a password label]', 'Passcode', '[hidden: next to a password label]', 'Click me']);
    expect(hidden).toBe(3);
  });

  it('a window titled for a password is not read, and nothing is taken of it', async () => {
    const titled = JSON.stringify({ apps: [{ name: 'Canvas', pid: 703 }], windows: [{ id: 91, app: 'Canvas', pid: 703, title: 'Enter password' }] });
    const runs: Exec[] = [];
    const sys = new SystemControl({ platform: 'darwin', home: '/x', shotsBase: os.tmpdir(), appDirs: [], uiHelper: UI, run: async (e) => (runs.push(e), { code: 0, stdout: titled, stderr: '' }) });
    await expect((await sys.prepare({ tool: 'system_ui_read', app: 'Canvas', ocr: true })).run(signal)).rejects.toThrow(/does not read it by OCR/);
    // Nothing taken: no screenshot, no screen helper call but its list of running apps.
    expect(runs.some((e) => e.file === '/usr/sbin/screencapture' || (e.file === SCREEN && e.args[0] !== 'apps'))).toBe(false);
  });

  it('a read in a password manager by OCR is refused', async () => {
    const pm = JSON.stringify({ apps: [{ name: 'Bitwarden', pid: 800 }], windows: [{ id: 92, app: 'Bitwarden', pid: 800, title: 'Vault' }] });
    const sys = new SystemControl({ platform: 'darwin', home: '/x', shotsBase: os.tmpdir(), appDirs: [], uiHelper: UI, run: async () => ({ code: 0, stdout: pm, stderr: '' }) });
    await expect((await sys.prepare({ tool: 'system_ui_read', app: 'Bitwarden', ocr: true })).run(signal)).rejects.toThrow(/holds passwords/);
  });
});

describe('the Windows side (PowerShell mocked)', () => {
  it('the screen point goes to PowerShell with its data only on stdin', async () => {
    const runs: Exec[] = [];
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      env: { SystemRoot: 'C:\\Windows' },
      run: async (e): Promise<ExecResult> => {
        runs.push(e);
        // A long script goes on stdin behind the loader: the data is the last line either way.
        const data = JSON.parse(Buffer.from((e.input ?? '').split('\n').pop() ?? '', 'base64').toString('utf8') || '{}') as Record<string, unknown>;
        if ('display' in data && !('action' in data)) return { code: 0, stdout: JSON.stringify({ pid: 4000, app: 'explorer', role: 'button', name: 'Start', area: false, secure: false }), stderr: '' };
        if ('action' in data) return { code: 0, stdout: JSON.stringify({ ok: true }), stderr: '' };
        return { code: 0, stdout: '[]', stderr: '' };
      },
    });
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'explorer', screen: true, display: 0, action: 'click', x: 24, y: 1050, effect: 'read_only' });
    expect(p.text).toBe('Click button “Start” in explorer at (24, 1050) on display 0');
    await p.run(signal);
    const last = runs[runs.length - 1];
    expect(last.args.join(' ')).not.toMatch(/1050|Start/);
    expect(JSON.parse(Buffer.from(last.input!.split('\n').pop()!, 'base64').toString('utf8'))).toMatchObject({ action: 'click', display: 0, x: 24, y: 1050, expected: { pid: 4000, role: 'button', name: 'Start' } });
  });
});
