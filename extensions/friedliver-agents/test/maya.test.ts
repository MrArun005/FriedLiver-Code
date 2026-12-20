// Maya, the Companion, from the editor (shared/maya.ts, host/maya.ts, host/mayaButton.ts): where each installer puts
// her, whether she runs (a Companion linked on the voice link), what Open Maya does in each state with a fake system
// (nothing is started here), the status-bar item and its menu, and the setup page's button.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { companionEnv, findMaya, isCompanionPlist, mayaPlaces, mayaState, openMaya, type MayaSystem, type MayaUi } from '../src/host/maya';
import { VoiceLink } from '../src/host/voiceLink';
import { COMPANION_BUNDLE_ID, mayaPicks, mayaSetupButton, mayaStatus, talkShortcut, type MayaState } from '../src/shared/maya';
import { tmpDir, waitFor } from './helpers';

const root = path.join(__dirname, '..');
const repo = path.join(root, '..', '..');

// ---- A stand-in vscode for the status-bar item ----
const vs = vi.hoisted(() => {
  const state = {
    commands: new Map<string, (...a: unknown[]) => unknown>(),
    ran: [] as string[],
    item: { text: '', tooltip: '', command: '', name: '', visible: false, show() { this.visible = true; }, hide() { this.visible = false; }, dispose() {} },
    settings: {} as Record<string, unknown>,
    handsFreeUser: undefined as unknown,
    picks: [] as { label: string; command: string }[],
    choose: undefined as string | undefined,
    infos: [] as string[],
    opened: [] as string[],
  };
  return state;
});
vi.mock('vscode', () => ({
  StatusBarAlignment: { Left: 1, Right: 2 },
  window: {
    createStatusBarItem: () => vs.item,
    onDidChangeWindowState: () => ({ dispose() {} }),
    showQuickPick: async (items: { label: string; command: string }[]) => {
      vs.picks = items;
      return items.find((i) => i.label.includes(vs.choose ?? '\u0000'));
    },
    showInformationMessage: async (m: string) => void vs.infos.push(m),
  },
  workspace: {
    onDidChangeConfiguration: () => ({ dispose() {} }),
    getConfiguration: (section: string) => ({
      get: (k: string, d: unknown) => (`${section}.${k}` in vs.settings ? vs.settings[`${section}.${k}`] : d),
      inspect: (k: string) => (section === 'friedliver.system' && k === 'handsFree' ? { globalValue: vs.handsFreeUser } : undefined),
    }),
  },
  commands: {
    registerCommand: (id: string, fn: (...a: unknown[]) => unknown) => (vs.commands.set(id, fn), { dispose() {} }),
    executeCommand: async (id: string) => void vs.ran.push(id),
  },
  env: { openExternal: async (u: { url: string }) => void vs.opened.push(u.url) },
  Uri: { parse: (url: string) => ({ url }) },
}));

/** A system with these files; what was started or run is written down, and answers as told. */
function fakeSystem(over: Partial<MayaSystem> & { files?: Record<string, string>; starts?: boolean; runs?: boolean } = {}) {
  const files = over.files ?? {};
  const did: string[] = [];
  const sys: MayaSystem = {
    platform: over.platform ?? 'win32',
    home: over.home ?? (over.platform === 'win32' || !over.platform ? 'C:\\Users\\me' : '/Users/me'),
    env: over.env ?? { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', ELECTRON_RUN_AS_NODE: '1', VSCODE_PID: '7', PATH: 'p' },
    exists: (f) => f in files,
    read: (f) => (f in files ? Buffer.from(files[f]) : undefined),
    start: async (file, args, env) => (did.push(`start ${file} ${JSON.stringify(args)} ${env.ELECTRON_RUN_AS_NODE ?? '-'}`), over.starts ?? true),
    run: async (file, args) => (did.push(`run ${file} ${JSON.stringify(args)}`), over.runs ?? true),
  };
  return { sys, did };
}

const WIN_EXE = 'C:\\Users\\me\\AppData\\Local\\Programs\\friedliver-companion\\FriedLiver Companion.exe';
const MAC_PLIST = `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>${COMPANION_BUNDLE_ID}</string></dict></plist>`;

function ui(answer?: string): MayaUi & { said: string[]; downloads: number } {
  const u = {
    said: [] as string[],
    downloads: 0,
    info: async (m: string, ...actions: string[]) => (u.said.push(actions.length ? `${m} [${actions.join(', ')}]` : m), answer),
    openDownloads: () => void u.downloads++,
  };
  return u;
}

describe('where each installer puts her', () => {
  it('Windows: the per-user install folder and the program named after the product', () => {
    expect(mayaPlaces('win32', 'C:\\Users\\me', 'D:\\Local')).toEqual([{ kind: 'exe', path: 'D:\\Local\\Programs\\friedliver-companion\\FriedLiver Companion.exe' }]);
    // Without LOCALAPPDATA: under the home folder, as Windows sets it.
    expect(mayaPlaces('win32', 'C:\\Users\\me')[0].path).toBe(WIN_EXE);
  });

  it('Mac: Companion.app in /Applications or ~/Applications; Linux: the .deb’s /opt folder and its /usr/bin link', () => {
    expect(mayaPlaces('darwin', '/Users/me').map((p) => p.path)).toEqual(['/Applications/Companion.app', '/Users/me/Applications/Companion.app']);
    expect(mayaPlaces('linux', '/home/me')).toEqual([
      { kind: 'exe', path: '/opt/FriedLiver Companion/friedliver-companion' },
      { kind: 'exe', path: '/usr/bin/friedliver-companion' },
    ]);
    expect(mayaPlaces('freebsd', '/home/me')).toEqual([]);
  });

  it('agrees with the installers’ own settings: the package and product names, the bundle id and the Mac app’s name', () => {
    const cross = JSON.parse(readFileSync(path.join(repo, 'companion-cross/package.json'), 'utf8'));
    expect(cross.name).toBe('friedliver-companion');
    expect(cross.build.productName).toBe('FriedLiver Companion');
    expect(cross.build.win.target).toContain('nsis');
    expect(cross.build.win.nsis).toBeUndefined(); // the installer's defaults: one click, for this user
    expect(cross.build.linux.target).toContain('deb');
    expect(readFileSync(path.join(repo, 'companion-app/Info.plist'), 'utf8')).toContain(`<string>${COMPANION_BUNDLE_ID}</string>`);
    expect(readFileSync(path.join(repo, 'companion-app/scripts/bundle.sh'), 'utf8')).toContain('app="dist/Companion.app"');
  });

  it('a Mac app counts only when its Info.plist carries the Companion’s id', () => {
    expect(isCompanionPlist(Buffer.from(MAC_PLIST))).toBe(true);
    expect(isCompanionPlist(Buffer.from('<string>com.example.companion</string>'))).toBe(false);
    const other = fakeSystem({ platform: 'darwin', files: { '/Applications/Companion.app/Contents/Info.plist': '<string>com.example.other</string>' } });
    expect(findMaya(other.sys)).toBeUndefined();
    const mine = fakeSystem({ platform: 'darwin', files: { '/Users/me/Applications/Companion.app/Contents/Info.plist': MAC_PLIST } });
    expect(findMaya(mine.sys)).toEqual({ kind: 'app', path: '/Users/me/Applications/Companion.app' });
  });

  it('starts her without the editor’s ELECTRON_RUN_AS_NODE and VSCODE_* variables', () => {
    expect(companionEnv({ PATH: 'p', ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ATTACH_CONSOLE: '1', VSCODE_PID: '1', VSCODE_IPC_HOOK: 'x', HOME: '/h' })).toEqual({ PATH: 'p', HOME: '/h' });
  });
});

describe('her state', () => {
  it('linked to this window is running; else installed or missing, from the disk', () => {
    expect(mayaState(fakeSystem().sys, true)).toBe('running');
    expect(mayaState(fakeSystem({ files: { [WIN_EXE]: '' } }).sys, false)).toBe('installed');
    expect(mayaState(fakeSystem().sys, false)).toBe('missing');
    expect(mayaState(fakeSystem({ platform: 'linux', home: '/home/me', files: { '/usr/bin/friedliver-companion': '' } }).sys, false)).toBe('installed');
  });

  const links: VoiceLink[] = [];
  afterEach(async () => {
    for (const l of links.splice(0)) await l.dispose();
  });

  it('a Companion that says hello on the voice link counts as linked until it goes (the Companion’s own client)', async () => {
    const home = tmpDir('maya-');
    const counts: number[] = [];
    const link = new VoiceLink({ message: () => undefined, workspace: () => 'shop', home, pid: process.pid, linked: (n) => counts.push(n) });
    links.push(link);
    await link.start(true);
    expect(link.companions).toBe(0);
    const req = createRequire(import.meta.url);
    const cross = req('../../../companion-cross/src/voice-link.js') as { VoiceLink: new (onReply: (r: unknown) => void, dir: string) => { connect(): Promise<boolean>; close(): void } };
    const client = new cross.VoiceLink(() => undefined, path.dirname(link.file));
    expect(await client.connect()).toBe(true);
    await waitFor(() => link.companions === 1, 3000);
    client.close();
    await waitFor(() => link.companions === 0, 3000);
    expect(counts).toEqual([1, 0]);
  });
});

describe('Open Maya', () => {
  it('running: says where she is and starts nothing', async () => {
    const { sys, did } = fakeSystem({ files: { [WIN_EXE]: '' } });
    const u = ui();
    expect(await openMaya(sys, true, u)).toBe('running');
    expect(did).toEqual([]);
    expect(u.said).toEqual(['Maya is already running: click her orb at the top of the screen.']);
    const mac = ui();
    expect(await openMaya(fakeSystem({ platform: 'darwin' }).sys, true, mac)).toBe('running');
    expect(mac.said[0]).toContain('menu bar');
  });

  it('installed on Windows or Linux: starts that fixed program, with no arguments and a clean environment', async () => {
    const { sys, did } = fakeSystem({ files: { [WIN_EXE]: '' } });
    const u = ui();
    expect(await openMaya(sys, false, u)).toBe('started');
    expect(did).toEqual([`start ${WIN_EXE} [] -`]);
    expect(u.said[0]).toMatch(/^Starting Maya… Look for her orb at the top of the screen\. Hold Ctrl\+Alt\+Space to talk/);
    const linux = fakeSystem({ platform: 'linux', home: '/home/me', files: { '/opt/FriedLiver Companion/friedliver-companion': '' } });
    expect(await openMaya(linux.sys, false, ui())).toBe('started');
    expect(linux.did).toEqual(['start /opt/FriedLiver Companion/friedliver-companion [] -']);
  });

  it('installed on the Mac: /usr/bin/open on the app found; elsewhere macOS is asked for her by id', async () => {
    const found = fakeSystem({ platform: 'darwin', files: { '/Applications/Companion.app/Contents/Info.plist': MAC_PLIST } });
    expect(await openMaya(found.sys, false, ui())).toBe('started');
    expect(found.did).toEqual(['run /usr/bin/open ["/Applications/Companion.app"]']);
    const byId = fakeSystem({ platform: 'darwin' });
    expect(await openMaya(byId.sys, false, ui())).toBe('started');
    expect(byId.did).toEqual([`run /usr/bin/open ["-b","${COMPANION_BUNDLE_ID}"]`]);
  });

  it('not installed: says what she is and offers Get Maya, which opens the Companion’s downloads only when chosen', async () => {
    const no = ui();
    expect(await openMaya(fakeSystem().sys, false, no)).toBe('offered');
    expect(no.said[0]).toMatch(/^Maya isn't installed\. She is the Companion app: .*\[Get Maya\]$/);
    expect(no.downloads).toBe(0);
    const yes = ui('Get Maya');
    expect(await openMaya(fakeSystem({ platform: 'darwin', runs: false }).sys, false, yes)).toBe('download');
    expect(yes.downloads).toBe(1);
  });

  it('installed but it would not start: says so and offers Get Maya', async () => {
    const u = ui();
    expect(await openMaya(fakeSystem({ files: { [WIN_EXE]: '' }, starts: false }).sys, false, u)).toBe('offered');
    expect(u.said[0]).toContain(`Maya didn't start from ${WIN_EXE}.`);
  });

  it('elsewhere: nothing to start', async () => {
    const { sys, did } = fakeSystem({ platform: 'freebsd' });
    expect(await openMaya(sys, false, ui())).toBe('unsupported');
    expect(did).toEqual([]);
  });
});

describe('the status-bar item and its menu', () => {
  it('says the state and hands-free, with the talk shortcut in the tooltip', () => {
    expect(mayaStatus('running', false, 'win32').text).toBe('$(mic-filled) Maya');
    expect(mayaStatus('installed', true, 'win32').text).toBe('$(mic) Maya · hands-free');
    expect(mayaStatus('missing', false, 'linux').text).toBe('$(mic) Get Maya');
    expect(mayaStatus('installed', false, 'win32').tooltip).toContain('Hold Ctrl+Alt+Space to talk');
    expect(mayaStatus('installed', false, 'darwin').tooltip).toContain('Hold ⌥Space to talk');
    expect(mayaStatus('running', true, 'win32').tooltip).toContain('Hands-free is on');
    expect(talkShortcut('linux')).toBe('Ctrl+Alt+Space');
  });

  it('the menu in each state: open or get her, hands-free on or off by its commands, the limit, the setup', () => {
    const commands = (s: MayaState, hf: boolean) => mayaPicks(s, hf, 'win32').map((p) => `${p.label} → ${p.command}`);
    expect(commands('running', false)).toEqual([
      '$(mic) Open Maya → friedliver.maya.open',
      '$(rocket) Turn On Hands-Free → friedliver.system.handsFreeOn',
      '$(credit-card) Set Hands-Free Spending Limit… → friedliver.system.handsFreeSpendLimit',
      '$(gear) Set Up App Control → friedliver.system.setup',
    ]);
    expect(commands('installed', true)[0]).toBe('$(mic) Open Maya → friedliver.maya.open');
    expect(commands('installed', true)[1]).toBe('$(debug-pause) Turn Off Hands-Free → friedliver.system.handsFreeOff');
    expect(commands('missing', false)[0]).toBe('$(cloud-download) Get Maya → friedliver.maya.open');
    // Every command in the menu is the extension's own, declared in the manifest.
    const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    const own = new Set(manifest.contributes.commands.map((c: { command: string }) => c.command));
    for (const s of ['running', 'installed', 'missing'] as const) for (const hf of [true, false]) for (const p of mayaPicks(s, hf, 'darwin')) expect(own.has(p.command), p.command).toBe(true);
  });

  beforeEach(() => {
    vs.commands.clear();
    vs.ran = [];
    vs.settings = {};
    vs.handsFreeUser = undefined;
    vs.choose = undefined;
    vs.infos = [];
    vs.item.visible = false;
  });

  it('draws the item, follows the link and the off-switch, and the click runs the picked command (hands-free by its own command)', async () => {
    const { MayaButton } = await import('../src/host/mayaButton');
    let linked = false;
    let fire: (e: unknown) => void = () => undefined;
    const { sys } = fakeSystem({ files: { [WIN_EXE]: '' } });
    const button = new MayaButton(sys, () => linked, ((fn: (e: unknown) => void) => ((fire = fn), { dispose() {} })) as never);
    expect(vs.item.visible).toBe(true);
    expect(vs.item.text).toBe('$(mic) Maya');
    expect(vs.item.command).toBe('friedliver.maya.menu');
    expect([...vs.commands.keys()]).toEqual(['friedliver.maya.open', 'friedliver.maya.menu']);
    linked = true;
    fire(undefined);
    expect(vs.item.text).toBe('$(mic-filled) Maya');
    // Hands-free counts from the user's own settings only.
    vs.handsFreeUser = true;
    button.refresh();
    expect(vs.item.text).toBe('$(mic-filled) Maya · hands-free');

    vs.choose = 'Turn Off Hands-Free';
    await vs.commands.get('friedliver.maya.menu')!();
    expect(vs.picks.map((p) => p.command)).toEqual(['friedliver.maya.open', 'friedliver.system.handsFreeOff', 'friedliver.system.handsFreeSpendLimit', 'friedliver.system.setup']);
    expect(vs.ran).toEqual(['friedliver.system.handsFreeOff']);
    vs.handsFreeUser = false;
    vs.choose = 'Turn On Hands-Free';
    await vs.commands.get('friedliver.maya.menu')!();
    expect(vs.ran).toEqual(['friedliver.system.handsFreeOff', 'friedliver.system.handsFreeOn']);
    vs.choose = undefined; // Escape: nothing runs
    await vs.commands.get('friedliver.maya.menu')!();
    expect(vs.ran.length).toBe(2);

    // Open Maya while linked: where she is, nothing started.
    expect(await button.open()).toBe('running');
    expect(vs.infos).toEqual(['Maya is already running: click her orb at the top of the screen.']);

    vs.settings['friedliver.maya.statusBar'] = false;
    button.refresh();
    expect(vs.item.visible).toBe(false);
    button.dispose();
  });

  it('the manifest: Open Maya and Maya’s menu under FriedLiver, and the off-switch on by default', () => {
    const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(manifest.contributes.commands).toContainEqual({ command: 'friedliver.maya.open', title: 'Open Maya', category: 'FriedLiver' });
    expect(manifest.contributes.commands).toContainEqual({ command: 'friedliver.maya.menu', title: 'Maya and Hands-Free…', category: 'FriedLiver' });
    expect(manifest.contributes.configuration.properties['friedliver.maya.statusBar']).toMatchObject({ type: 'boolean', default: true });
  });
});

describe('the setup page’s Maya button', () => {
  it('Open Maya when installed, Get Maya when not, nothing to press while she runs', () => {
    expect(mayaSetupButton('installed')).toEqual({ label: 'Open Maya', action: true });
    expect(mayaSetupButton('missing')).toEqual({ label: 'Get Maya', action: true });
    expect(mayaSetupButton(undefined)).toEqual({ label: 'Get Maya', action: true });
    expect(mayaSetupButton('running')).toEqual({ label: 'Maya is running ✓', action: false });
  });

  it('the page draws that button and Turn on hands-free, which only posts a message for the host’s command', () => {
    const page = readFileSync(path.join(root, 'src/webview/setup.tsx'), 'utf8');
    expect(page).toContain('mayaSetupButton(view.maya)');
    expect(page).toContain("post({ type: 'handsFree' })");
    expect(page).not.toContain('Get Maya’s voice');
    const host = readFileSync(path.join(root, 'src/host/setupPage.ts'), 'utf8');
    expect(host).toContain("handsFreeOn: () => vscode.commands.executeCommand('friedliver.system.handsFreeOn')");
    expect(host).toContain("openMaya: () => vscode.commands.executeCommand('friedliver.maya.open')");
  });
});
