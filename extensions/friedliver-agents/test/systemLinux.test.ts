// App control on Linux (X11): the same helper protocol as the Mac's, from native/linux/friedliver-linux.py under the
// names bin/friedliver-ui and bin/friedliver-screen. The helper is mocked here; native/linux/install.sh puts it in bin/.
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { controlPlatform } from '../src/host/controlPlatform';
import { desktopEntryName, LINUX_WAYLAND, linuxAppDirs, linuxControl, linuxWayland, NOT_ON_LINUX, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { unsupportedOn } from '../src/shared/system';

const signal = new AbortController().signal;
const BIN = '/app/bin';
const UI = path.posix.join(BIN, 'friedliver-ui');
const SCREEN = path.posix.join(BIN, 'friedliver-screen');
const APPS = { apps: [{ name: 'Mousepad', pid: 701, path: '/usr/bin/mousepad' }], windows: [{ id: 31457283, app: 'Mousepad', pid: 701, title: 'note.txt - Mousepad' }] };

function control(reply: (e: Exec) => object | undefined = () => undefined, over: { env?: NodeJS.ProcessEnv; helper?: string | null; other?: (e: Exec) => ExecResult; apps?: object } = {}) {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: 'linux',
    env: over.env ?? { DISPLAY: ':99', PATH: '/usr/bin' },
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    ...(over.helper === null ? {} : { uiHelper: over.helper ?? UI }),
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file === SCREEN && e.args[0] === 'apps') return { code: 0, stdout: `${JSON.stringify(over.apps ?? APPS)}\n`, stderr: '' };
      if (e.file === UI || e.file === SCREEN) return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...reply(e) })}\n`, stderr: '' };
      return over.other?.(e) ?? { code: 0, stdout: '', stderr: '' };
    },
  });
  return { sys, runs, ui: () => runs.filter((r) => r.file === UI) };
}

describe('when Linux app control is on', () => {
  it('needs the helper and an X display, or a Wayland session', () => {
    expect(linuxControl('linux', UI, { DISPLAY: ':0' })).toBe(true);
    expect(linuxControl('linux', undefined, { DISPLAY: ':0' })).toBe(false);
    expect(linuxControl('linux', UI, {})).toBe(false);
    expect(linuxControl('darwin', UI, { DISPLAY: ':0' })).toBe(false);
    expect(linuxControl('linux', UI, { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' })).toBe(true);
    expect(linuxControl('linux', undefined, { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' })).toBe(false);
  });

  it('tells a Wayland session as the helper does: XDG_SESSION_TYPE, or a Wayland display with no X one', () => {
    expect(linuxWayland({ XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' })).toBe(true);
    expect(linuxWayland({ WAYLAND_DISPLAY: 'wayland-0' })).toBe(true);
    expect(linuxWayland({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' })).toBe(false);
    expect(linuxWayland({ DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' })).toBe(false);
  });

  it('says "not on Linux" without the helper or without a display, and runs nothing', async () => {
    for (const over of [{ helper: null }, { env: { PATH: '/usr/bin' } }]) {
      const { sys, runs } = control(undefined, over);
      await expect(sys.prepare({ tool: 'system_apps' })).rejects.toThrow(NOT_ON_LINUX);
      expect(runs).toEqual([]);
    }
  });

  it('is off for the shared platform check until a real Linux control turns it on', () => {
    expect(controlPlatform('darwin')).toBe('mac');
    expect(controlPlatform('win32')).toBe('win');
    // Tests name their platform, so they never turn it on: Linux reads as unsupported here.
    expect(controlPlatform('linux')).toBeNull();
  });

  it('leaves out only Shortcuts', () => {
    expect(unsupportedOn('linux')).toEqual(['system_shortcut']);
  });
});

describe('typing on Linux says what happened', () => {
  const type = async (answer: object) => {
    const { sys } = control((e) => (e.args[0] === 'focused' ? { none: true } : e.args[0] === 'type' ? answer : e.args[0] === 'read' ? { title: 'x', nodes: [{ id: '0', role: 'window', name: 'x' }] } : { ok: true }));
    return (await sys.prepare({ tool: 'system_ui_type', app: 'Mousepad', text: 'hello' })).run(signal);
  };

  it('is not done when the app does not say what it holds and its window did not change', async () => {
    expect(await type({ ok: true, unchecked: true, drew: false })).toMatch(/^Not done: 5 characters were typed in Mousepad, but nothing in its window changed/);
  });

  it('is said not to be read back when it could not be, never plain "Typed"', async () => {
    expect(await type({ ok: true, unchecked: true, drew: true })).toMatch(/^Typed 5 characters in Mousepad, not read back: .* its window did change/);
    expect(await type({ ok: true, unchecked: true })).toMatch(/not read back/);
    expect(await type({ ok: true })).toMatch(/^Typed 5 characters in Mousepad\./);
  });

  it('types into an app whose window cannot be read, and says what its picture showed', async () => {
    const { sys } = control((e) => (e.args[0] === 'focused' ? { none: true } : e.args[0] === 'type' ? { ok: true, unchecked: true, drew: true } : { error: 'noaccessibility' }));
    expect(await (await sys.prepare({ tool: 'system_ui_type', app: 'Mousepad', text: 'hello' })).run(signal)).toMatch(/^Typed 5 characters in Mousepad, not read back: .* its window did change/);
  });

  it('names the dialog that has the keyboard', async () => {
    await expect(type({ error: 'notext', dialog: 'Tip of the Day', buttons: ['Next Tip', 'OK'] })).rejects.toThrow(/dialog, “Tip of the Day”, is open in Mousepad .*nothing was typed.*“Next Tip”, “OK”/);
  });

  it('stops a plan at typing that went nowhere: the steps after it are not done', async () => {
    const done: string[] = [];
    const { sys } = control((e) => {
      if (e.args[0] === 'keys') done.push(e.args[2]!);
      return e.args[0] === 'focused' ? { none: true } : e.args[0] === 'type' ? { ok: true, unchecked: true, drew: false } : e.args[0] === 'read' ? { title: 'x', nodes: [{ id: '0', role: 'window', name: 'x' }] } : { ok: true };
    });
    const said = await (await sys.prepare({ tool: 'system_ui_plan', app: 'Mousepad', steps: [{ do: 'type', text: 'hello' }, { do: 'keys', keys: 'ctrl+s' }] })).run(signal);
    expect(said).toMatch(/^Stopped at step 1 of 2: Not done: 5 characters/);
    expect(done).toEqual([]);
  });
});

describe("a page's drop-down", () => {
  it('selected with nothing said to choose is not done, and its choices are told', async () => {
    const box = { id: '0.1', role: 'combo box', name: 'Alert', choices: [{ id: '0.1.0', name: 'None' }, { id: '0.1.1', name: '1 day before' }] };
    const { sys, ui } = control((e) => (e.args[0] === 'read' ? { title: 'x', nodes: [{ id: '0', role: 'window', name: 'x' }, box] } : e.args[0] === 'describe' ? { role: 'combo box', name: 'Alert' } : { ok: true }));
    await (await sys.prepare({ tool: 'system_ui_read', app: 'Mousepad' })).run(signal);
    await expect(sys.prepare({ tool: 'system_ui_act', app: 'Mousepad', id: '0.1', action: 'select' })).rejects.toThrow(/set_value with one of the choices .*“None”, “1 day before”.*Nothing was done/);
    expect(ui().some((e) => e.args[0] === 'act')).toBe(false);
  });
  it('holds the choice that is chosen, where a step expects one', async () => {
    const box = (chosen: string) => ({ id: '0.1', role: 'combo box', name: 'Alert', choices: [{ id: '0.1.0', name: 'None' }, { id: '0.1.1', name: '1 day before' }], chosen });
    const run = async (chosen: string) => {
      const { sys } = control((e) => (e.args[0] === 'read' ? { title: 'x', nodes: [{ id: '0', role: 'window', name: 'x' }, box(chosen)] } : { ok: true }));
      return (await sys.prepare({ tool: 'system_ui_plan', app: 'Mousepad', steps: [{ do: 'wait', ms: 100, expect: { id: '0.1', value: '1 day before' } }] })).run(signal);
    };
    expect(await run('1 day before')).toContain('Done');
    expect(await run('None')).toContain('holds “None”, not “1 day before”');
  });
});

describe('a click by position on Linux says what it did', () => {
  const click = async (drew?: boolean) => {
    const at = { window: 50, role: 'canvas', name: 'board', width: 100, height: 100 };
    const { sys } = control((e) => (e.args[0] === 'point' ? at : e.args[0] === 'pointer' ? { ...at, ok: true, ...(drew === undefined ? {} : { drew }) } : { ok: true }));
    // A picture of the window first, as the pointer tools need.
    (sys as unknown as { shots: Map<number, unknown> }).shots?.set(701, { at: Date.now() });
    return (await sys.prepare({ tool: 'system_ui_point', app: 'Mousepad', action: 'click', x: 5, y: 6 })).run(signal);
  };

  it('is not confirmed when nothing in the window changed, and done when it did', async () => {
    expect(await click(false)).toMatch(/^Not confirmed: Click .* but nothing in its window changed/);
    expect(await click(true)).toMatch(/^Done: Click /);
    // No picture could be taken: as before.
    expect(await click()).toMatch(/^Done: Click /);
  });
});

describe('installed apps on Linux (.desktop files)', () => {
  it('reads an application entry, and skips hidden ones and other types', () => {
    expect(desktopEntryName('[Desktop Entry]\nType=Application\nName=Mousepad\nExec=mousepad %U\n')).toBe('Mousepad');
    expect(desktopEntryName('[Desktop Entry]\nType=Application\nName=X\nNoDisplay=true\n')).toBeUndefined();
    expect(desktopEntryName('[Desktop Entry]\nType=Application\nName=X\nHidden=true\n')).toBeUndefined();
    expect(desktopEntryName('[Desktop Entry]\nType=Link\nName=X\n')).toBeUndefined();
    // Only the [Desktop Entry] group's Name: an action's own name is not the app's.
    expect(desktopEntryName('[Desktop Action new]\nName=New Window\n[Desktop Entry]\nType=Application\nName=Firefox\n')).toBe('Firefox');
  });

  it('looks in XDG_DATA_HOME, then each XDG_DATA_DIRS folder', () => {
    expect(linuxAppDirs('/home/a', { XDG_DATA_HOME: '/d/home', XDG_DATA_DIRS: '/d/one:/d/two' })).toEqual(['/d/home/applications', '/d/one/applications', '/d/two/applications']);
    expect(linuxAppDirs('/home/a', {})).toEqual(['/home/a/.local/share/applications', '/usr/local/share/applications', '/usr/share/applications']);
  });

  it('lists the apps found in those folders by name', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-desktop-'));
    await mkdir(path.join(dir, 'applications'));
    await writeFile(path.join(dir, 'applications', 'mousepad.desktop'), '[Desktop Entry]\nType=Application\nName=Mousepad\n');
    await writeFile(path.join(dir, 'applications', 'hidden.desktop'), '[Desktop Entry]\nType=Application\nName=Hidden\nNoDisplay=true\n');
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':99' }, uiHelper: UI, home: dir, shotsBase: os.tmpdir(), appDirs: [path.join(dir, 'applications')], run: async () => ({ code: 0, stdout: '', stderr: '' }) });
    expect(await sys.installedApps()).toEqual([{ name: 'Mousepad', path: path.join(dir, 'applications', 'mousepad.desktop') }]);
  });
});

describe('Linux tools through the helper', () => {
  it('opens an app, a file and a page through the helper, cut off from its output (no wait until the app quits)', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-desktop-'));
    await mkdir(path.join(dir, 'applications'));
    const entry = path.join(dir, 'applications', 'falkon.desktop');
    await writeFile(entry, '[Desktop Entry]\nType=Application\nName=Falkon\nCategories=Network;WebBrowser;\n');
    const runs: Exec[] = [];
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':99' }, uiHelper: UI, home: dir, shotsBase: os.tmpdir(), appDirs: [path.join(dir, 'applications')], openWaitMs: 0, run: async (e) => (runs.push(e), { code: 0, stdout: '{"trusted": true, "ok": true}\n', stderr: '' }) });
    await (await sys.prepare({ tool: 'system_open', app: 'Falkon' })).run(signal);
    await (await sys.prepare({ tool: 'system_open', url: 'https://example.com/' })).run(signal);
    const launches = runs.filter((e) => e.args[0] === 'launch');
    expect(launches.map((e) => [e.file, ...e.args])).toEqual([
      [UI, 'launch', 'gio', 'launch', entry],
      [UI, 'launch', 'xdg-open', 'https://example.com/'],
    ]);
    expect(runs.some((e) => /\/(gio|xdg-open)$/.test(e.file))).toBe(false);
  });

  it('lists running apps and windows with the screen helper', async () => {
    const { sys, runs } = control();
    const text = await (await sys.prepare({ tool: 'system_apps' })).run(signal);
    expect(text).toContain('Mousepad');
    expect(runs.some((r) => r.file === SCREEN && r.args[0] === 'apps')).toBe(true);
  });

  it('reads an app window with the same read command as the Mac', async () => {
    const { sys, ui } = control((e) => (e.args[0] === 'read' ? { app: 'Mousepad', window: 'note.txt - Mousepad', nodes: [{ id: '0', role: 'window', name: 'note.txt - Mousepad' }] } : undefined));
    await (await sys.prepare({ tool: 'system_ui_read', app: 'Mousepad' })).run(signal);
    const read = ui().find((r) => r.args[0] === 'read');
    expect(read?.args[1]).toBe('701');
  });

  it('works in the window of the app asked for when one process shows two apps (soffice: Calc and Writer)', async () => {
    // The helper lists soffice once under each app it shows; Writer's window is on top.
    const apps = {
      apps: [
        { name: 'LibreOffice Writer', pid: 900, path: '/usr/lib/libreoffice/program/soffice.bin' },
        { name: 'LibreOffice Calc', pid: 900, path: '/usr/lib/libreoffice/program/soffice.bin' },
      ],
      windows: [
        { id: 41943047, app: 'LibreOffice Writer', pid: 900, title: 'Untitled 1 - LibreOffice Writer' },
        { id: 41943050, app: 'LibreOffice Calc', pid: 900, title: 'Untitled 2 - LibreOffice Calc' },
      ],
    };
    const { sys, ui } = control((e) => (e.args[0] === 'read' ? { window: e.env?.FL_UI_WINDOW ?? '41943047', nodes: [{ id: '0', role: 'window', name: 'Untitled 2 - LibreOffice Calc' }] } : undefined), { apps });
    for (const name of ['LibreOffice Calc', 'Calc']) {
      await (await sys.prepare({ tool: 'system_ui_read', app: name })).run(signal);
      const read = ui().filter((r) => r.args[0] === 'read').at(-1);
      expect(read?.args[1], name).toBe('900');
      expect(read?.env?.FL_UI_WINDOW, name).toBe('41943050');
    }
  });

  it('brings an app or a named window to the front with the helper', async () => {
    const { sys, ui } = control();
    await (await sys.prepare({ tool: 'system_focus', app: 'Mousepad' })).run(signal);
    expect(ui().at(-1)?.args).toEqual(['focus', '701']);
    await (await sys.prepare({ tool: 'system_focus', window: 31457283 })).run(signal);
    expect(ui().at(-1)?.args).toEqual(['focus', '701', '31457283']);
  });

  it('says when the app would not come to the front', async () => {
    const { sys } = control((e) => (e.args[0] === 'focus' ? { error: 'background' } : undefined));
    await expect((await sys.prepare({ tool: 'system_focus', app: 'Mousepad' })).run(signal)).rejects.toThrow(/did not come to the front/);
  });

  it('copies through the helper (xclip stays alive there), and reads with xclip', async () => {
    const { sys, ui, runs } = control(undefined, { other: (e) => (e.args.includes('-o') ? { code: 1, stdout: '', stderr: 'Error: target STRING not available' } : { code: 0, stdout: '', stderr: '' }) });
    await (await sys.prepare({ tool: 'system_clipboard_write', text: 'hi there' })).run(signal);
    expect(ui().at(-1)).toMatchObject({ args: ['copy'], input: 'hi there' });
    // xclip answers 1 for an empty clipboard: that is no text, not a failure.
    expect(await (await sys.prepare({ tool: 'system_clipboard_read' })).run(signal)).toMatch(/holds no text/);
    expect(runs.some((r) => r.file === '/usr/bin/xclip' && r.args.includes('-o'))).toBe(true);
  });

  it('turns the helper\'s Linux refusals into words the agent can act on', async () => {
    for (const [error, words] of [
      ['wayland', /Wayland session .*"on Xorg" \(X11\)/],
      ['noaccessibility', /no accessibility tree/],
      ['nowindow', /no window on screen/],
      ['noclipboard', /clipboard did not take/],
    ] as const) {
      const { sys } = control(() => ({ error }));
      const tool = error === 'noclipboard' ? ({ tool: 'system_clipboard_write', text: 'x' } as const) : ({ tool: 'system_ui_read', app: 'Mousepad' } as const);
      await expect((await sys.prepare(tool)).run(signal), error).rejects.toThrow(words);
    }
  });

  it('holds keys with the pointer through the helper, and asks it to let go when a held step is cut off', async () => {
    const AREA = { window: 31457283, width: 800, height: 600, scale: 1, role: 'cell', name: 'a.txt', area: false, secure: false };
    const { sys, ui } = control((e) => (e.args[0] === 'pointer' ? { ok: true } : AREA));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Mousepad', action: 'click', x: 10, y: 20, hold: ['cmd', 'shift'] });
    expect(p.text).toBe('Click cell “a.txt” at (10, 20) holding Ctrl+Shift');
    await p.run(signal);
    expect(JSON.parse(ui().find((e) => e.args[0] === 'pointer')!.input!)).toMatchObject({ hold: ['cmd', 'shift'] });
    expect(ui().some((e) => e.args[0] === 'release')).toBe(false);
    const runs: Exec[] = [];
    const cut = new SystemControl({
      platform: 'linux',
      env: { DISPLAY: ':99' },
      home: '/nonexistent-home',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      uiHelper: UI,
      run: async (e): Promise<ExecResult> => {
        runs.push(e);
        if (e.file === SCREEN) return { code: 0, stdout: `${JSON.stringify(APPS)}\n`, stderr: '' };
        if (e.args[0] === 'pointer') return { code: null, stdout: '', stderr: '' };
        return { code: 0, stdout: `${JSON.stringify({ trusted: true, ok: true, ...AREA })}\n`, stderr: '' };
      },
    });
    await expect((await cut.prepare({ tool: 'system_ui_point', app: 'Mousepad', action: 'drag', x: 10, y: 20, toX: 90, toY: 20, hold: ['alt'] })).run(signal)).rejects.toThrow();
    expect(runs.find((e) => e.args[0] === 'release')?.args).toEqual(['release', '701', 'alt', '1']);
  });

  it('opens an app directly when "like a person" is on, and says why', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-desktop-'));
    await mkdir(path.join(dir, 'applications'));
    await writeFile(path.join(dir, 'applications', 'mousepad.desktop'), '[Desktop Entry]\nType=Application\nName=Mousepad\n');
    const runs: Exec[] = [];
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':99' }, uiHelper: UI, home: dir, shotsBase: os.tmpdir(), appDirs: [path.join(dir, 'applications')], openWaitMs: 0, openLikeAPerson: () => true, run: async (e) => (runs.push(e), { code: 0, stdout: '{"trusted": true, "ok": true}\n', stderr: '' }) });
    expect(await (await sys.prepare({ tool: 'system_open', app: 'Mousepad' })).run(signal)).toMatch(/Opened directly: each Linux desktop has its own app launcher/);
    expect(runs.filter((e) => e.args[0] === 'launch')).toHaveLength(1);
    expect(runs.some((e) => e.args[0] === 'keys' || e.args[0] === 'type')).toBe(false);
  });

  it('under Wayland takes no window picture (it could be of another window) and says why', async () => {
    const { sys, runs } = control(undefined, { env: { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' } });
    await expect(sys.prepare({ tool: 'system_screenshot_window', window: 701 })).rejects.toThrow(LINUX_WAYLAND);
    expect(runs.some((e) => e.file.endsWith('/import'))).toBe(false);
  });

  it('sets the volume with pactl, never past 100, and says what it reads back', async () => {
    let level = 95;
    let muted = true;
    const { sys, runs } = control(undefined, { other: (e) => {
      const [what, , to] = e.args;
      if (what === 'set-sink-volume') level = parseInt(to, 10);
      if (what === 'set-sink-mute') muted = to === '1';
      return { code: 0, stderr: '', stdout: what === 'get-sink-volume' ? `Volume: front-left: 62259 /  ${level}% / -1.34 dB,   front-right: 62259 /  ${level}% / -1.34 dB` : what === 'get-sink-mute' ? `Mute: ${muted ? 'yes' : 'no'}` : '' };
    } });
    const say = async (call: object) => (await sys.prepare({ tool: 'system_volume', ...call } as never)).run(signal);
    expect(await say({ action: 'get' })).toBe('Volume 95 of 100, muted.');
    expect(await say({ action: 'up' })).toBe('Volume 100 of 100.');
    expect(await say({ action: 'down' })).toBe('Volume 90 of 100.');
    expect(await say({ action: 'set', level: 30 })).toBe('Volume 30 of 100.');
    expect(runs.every((e) => e.file === '/usr/bin/pactl')).toBe(true);
  });

  it('does not run Shortcuts on Linux', async () => {
    const { sys } = control();
    await expect(sys.prepare({ tool: 'system_shortcut', name: 'X' })).rejects.toThrow(/macOS only/);
  });
});
