// The FriedLiver pointer (host/pointerOverlay.ts, native/friedliver-pointer.swift, PS_POINTER) and system_ui_annotate
// (shared/annotate.ts, host/annotate.ts): what is sent to the overlay, that nothing secret is, that the setting turns it
// off, that a broken overlay never stops an action, the colours, speeds and Stop event. The overlay process is faked
// here; on CI's Mac and Windows runners (FRIEDLIVER_SYSTEM_SMOKE) the block at the end shows the real one over a real
// window, takes full-screen screenshots, checks the cursor's pixels at the target (and no box around the control), clicks
// through it and clicks its Stop pill.
import { EventEmitter } from 'node:events';
import { execFileSync, spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCall } from '../src/bridge/protocol';
import { TOOLS } from '../src/bridge/mcp';
import {
  actShow,
  contrast,
  DEFAULT_POINTER,
  hexColor,
  keysShow,
  labelInk,
  LABEL_NAME_MAX,
  overlayLine,
  pointed,
  pointerCommand,
  pointerLabel,
  PointerOverlay,
  pointerSettings,
  pointShow,
  POINTER_ACCENT,
  POINTER_SPEEDS,
  PS_POINTER,
  PS_POINTER_LOADER,
  type OverlayReply,
  type PointerSettings,
  type PointerShow,
  typeShow,
} from '../src/host/pointerOverlay';
import { PS, powershell, spawnRunner, SystemControl, systemSettings, TEACH_REFUSAL, winPowerShell, type Exec, type ExecResult, type SystemDeps } from '../src/host/system';
import { parseSay, SAY_LIMITS, sayRuns } from '../src/shared/say';
import { DEFAULT_OFF, SYSTEM_TOOLS, UI_TOOLS } from '../src/shared/system';

const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HELPER = '/app/bin/friedliver-ui';
const POINTER = '/app/bin/friedliver-pointer';
const RUNNING = JSON.stringify({ apps: [{ name: 'Mail', pid: 501, path: '/Applications/Mail.app' }, { name: 'FriedLiver', pid: 504 }], windows: [] });

// ---- A fake overlay process: records every line, answers as the real one does ----

interface Fake {
  spawned: { file: string; args: string[] }[];
  lines: () => Record<string, unknown>[];
  raw: () => string;
  child?: ChildProcess & { stdout: PassThrough };
}

function fakeSpawn(opts: { ready?: boolean; fail?: 'throw' | 'exit'; hidden?: boolean } = {}): { spawn: (file: string, args: string[]) => ChildProcess; fake: Fake } {
  let raw = '';
  const fake: Fake = { spawned: [], lines: () => raw.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Record<string, unknown>), raw: () => raw };
  const spawn = (file: string, args: string[]): ChildProcess => {
    fake.spawned.push({ file, args });
    if (opts.fail === 'throw') throw new Error('spawn EACCES');
    const child = new EventEmitter() as ChildProcess & { stdout: PassThrough };
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    Object.assign(child, { stdin, stdout, stderr: new PassThrough(), pid: 4242, unref: () => {}, kill: () => true });
    fake.child = child;
    stdin.on('data', (b: Buffer) => {
      const text = b.toString('utf8');
      raw += text;
      for (const line of text.split('\n')) {
        if (!line.startsWith('{')) continue;
        const m = JSON.parse(line) as { op: string; id?: number };
        if (m.op === 'show') stdout.write(`${JSON.stringify(opts.hidden ? { shown: m.id, hidden: true } : { shown: m.id })}\n`);
        if (m.op === 'note') stdout.write(`${JSON.stringify(opts.hidden ? { noted: m.id, hidden: true } : { noted: m.id })}\n`);
        if (m.op === 'say') stdout.write(`${JSON.stringify({ said: m.id, card: [700, 46, 300, 64] })}\n`);
      }
    });
    setTimeout(() => {
      if (opts.fail === 'exit') child.emit('exit', 1);
      else if (opts.ready !== false) stdout.write('{"ready":true}\n');
    }, 5);
    return child;
  };
  return { spawn, fake };
}

const fast = { readyMs: 200, noteMs: 500 };
function overlay(settings: Partial<PointerSettings> = {}, opts: Parameters<typeof fakeSpawn>[0] = {}, platform: 'mac' | 'win' = 'mac') {
  const { spawn, fake } = fakeSpawn(opts);
  const logs: string[] = [];
  const o = new PointerOverlay({ platform, helper: POINTER, settings: () => ({ ...DEFAULT_POINTER, speed: 'fast', ...settings }), spawn, timing: fast, log: (l) => logs.push(l), env: { SystemRoot: 'C:\\Windows' } });
  return { o, fake, logs };
}

/** A Mac SystemControl with the fake helper and the fake overlay. */
function control(reply: (e: Exec) => object | undefined, pointer?: PointerOverlay, more: Partial<SystemDeps> = {}) {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    ...more,
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    uiHelper: HELPER,
    ...(pointer ? { pointer } : {}),
    // No input watcher in these tests: nothing of the person's to watch.
    watchInput: () => () => {},
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file !== HELPER) return { code: 0, stdout: RUNNING, stderr: '' };
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...reply(e) })}\n`, stderr: '' };
    },
  });
  return { sys, runs };
}

describe('what the pointer says', () => {
  it('names a control by role and name only, on one line, short', () => {
    expect(pointerLabel('Click', 'button', 'Save')).toBe('Click · button “Save”');
    expect(pointerLabel('Type', 'text field', 'To')).toBe('Type · text field “To”');
    expect(pointerLabel('Click', '', '')).toBe('Click');
    expect(pointerLabel('Click', 'button', '')).toBe('Click · button');
    const long = pointerLabel('Click', 'link', 'x'.repeat(200));
    expect(long).toBe(`Click · link “${'x'.repeat(LABEL_NAME_MAX - 1)}…”`);
    expect(pointerLabel('Click', 'button', 'a\nb\u202ec\u0007d')).toBe('Click · button “a b c d”');
  });

  it('sends ASCII-only JSON lines (Windows reads stdin in its console code page)', () => {
    const line = overlayLine({ op: 'show', id: 1, kind: 'frame', rect: [1, 2, 3, 4], pid: 5, app: 'Mail', label: 'Keys · ⌘S “名前”', moveMs: 1, leadMs: 2, color: POINTER_ACCENT, ink: '#ffffff', mode: 'background' });
    expect(line).toMatch(/^[\x20-\x7e]+\n$/);
    expect(JSON.parse(line).label).toBe('Keys · ⌘S “名前”');
  });

  it('points the cursor at a control by its frame (a field at its left edge), else labels its window; a click ripples', () => {
    const t = { pid: 9, app: 'Mail' };
    expect(actShow(t, 'press', 'button', 'Send', [10, 20, 30, 40])).toEqual({ pid: 9, app: 'Mail', label: 'Click · button “Send”', click: true, kind: 'frame', rect: [10, 20, 30, 40] });
    expect(actShow(t, 'set_value', 'text field', 'To', [10, 20, 30, 40])).toEqual({ pid: 9, app: 'Mail', label: 'Type · text field “To”', kind: 'frame', rect: [10, 20, 30, 40], aim: 'left' });
    expect(actShow(t, 'focus', 'text field', 'To', [10, 20, 30, 40])).not.toHaveProperty('click');
    expect(typeShow(t, 'text field', 'To', [10, 20, 30, 40])).toMatchObject({ kind: 'frame', aim: 'left', label: 'Type · text field “To”' });
    expect(typeShow(t, 'text field', 'To', [10, 20, 30, 40])).not.toHaveProperty('click');
    expect(pointShow(t, { action: 'click', x: 1, y: 2 }, 'button', 'Go')).toMatchObject({ kind: 'point', at: [1, 2], click: true });
    expect(pointShow(t, { action: 'move', x: 1, y: 2 }, '', '')).not.toHaveProperty('click');
    expect(pointShow(t, { action: 'drag', x: 1, y: 2, toX: 3, toY: 4 }, '', '')).toEqual({ pid: 9, app: 'Mail', label: 'Drag', kind: 'drag', at: [1, 2], to: [3, 4] });
    expect(actShow(t, 'set_value', 'text field', 'To', 'nope')).toEqual({ pid: 9, app: 'Mail', label: 'Type · text field “To”', kind: 'window' });
    expect(actShow(t, 'press', 'button', 'x', [1, 2, 0, 4]).kind).toBe('window');
    expect(actShow(t, 'press', 'button', 'x', [1, 2, Infinity, 4]).kind).toBe('window');
    expect(keysShow(t, '⌘S', undefined)).toMatchObject({ kind: 'window', label: 'Keys · ⌘S' });
  });
});

describe('the pointer around an action', () => {
  it('shows the control before acting, keeps it during, lets it fade after; never the value typed in', async () => {
    const { o, fake } = overlay();
    // The field holds what was filled when it is read back after.
    const field = { nodes: [{ id: '0.3', role: 'text field', name: 'Password hint', value: 'my secret plans 1234' }] };
    const { sys } = control((e) => (e.args[0] === 'describe' ? { role: 'text field', name: 'Password hint', frame: [100, 200, 300, 24] } : e.args[0] === 'read' ? field : { ok: true }), o);
    const p = await sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.3', action: 'set_value', value: 'my secret plans 1234' });
    const order: string[] = [];
    fake.child!.stdin!.on('data', (b: Buffer) => order.push(...b.toString().split('\n').filter(Boolean).map((l) => (JSON.parse(l) as { op: string }).op)));
    const before = Date.now();
    expect(await p.run(signal)).toMatch(/^Done: Fill text field “Password hint” with “my secret plans 1234” in Mail\./);
    expect(Date.now() - before).toBeGreaterThanOrEqual(POINTER_SPEEDS.fast.leadMs - 5);
    const [show, done] = fake.lines();
    expect(show).toMatchObject({ op: 'show', kind: 'frame', rect: [100, 200, 300, 24], aim: 'left', pid: 501, app: 'Mail', label: 'Type · text field “Password hint”', color: POINTER_ACCENT, ink: '#ffffff', mode: 'background', ...POINTER_SPEEDS.fast });
    expect(done).toMatchObject({ op: 'done', id: show.id, holdMs: 600 });
    expect(order).toEqual(['show', 'done']);
    expect(fake.raw()).not.toContain('secret');
    expect(fake.raw()).not.toContain('1234');
  });

  it('types without ever sending the text: only "Type" and where the focus is', async () => {
    const { o, fake } = overlay();
    const { sys } = control((e) => (e.args[0] === 'focused' ? { role: 'text field', name: 'To', secure: false, frame: [5, 6, 7, 8] } : { ok: true }), o);
    const p = await sys.prepare({ tool: 'system_ui_type', app: 'Mail', text: 'hunter2 is my password' });
    await p.run(signal);
    expect(fake.lines()[0]).toMatchObject({ op: 'show', kind: 'frame', rect: [5, 6, 7, 8], aim: 'left', label: 'Type · text field “To”' });
    expect(fake.raw()).not.toMatch(/hunter2|password/);
  });

  it('shows a point as a pixel of the window, and a drag from one to the other', async () => {
    const { o, fake } = overlay();
    const { sys } = control((e) => (e.args[0] === 'point' ? { window: 7, width: 800, height: 600, scale: 2, role: 'button', name: 'Export', area: false, secure: false } : { ok: true }), o);
    await (await sys.prepare({ tool: 'system_ui_point', app: 'Mail', action: 'click', x: 40, y: 50 })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_point', app: 'Mail', action: 'drag', x: 1, y: 2, toX: 300, toY: 400 })).run(signal);
    const shows = fake.lines().filter((l) => l.op === 'show');
    expect(shows[0]).toMatchObject({ kind: 'point', at: [40, 50], pid: 501, label: 'Click · button “Export”', click: true });
    expect(shows[1]).toMatchObject({ kind: 'drag', at: [1, 2], to: [300, 400], label: 'Drag · button “Export”' });
  });

  it('never draws on a password field: refused before anything is sent', async () => {
    const { o, fake } = overlay();
    const { sys } = control((e) => (e.args[0] === 'describe' ? { secure: true } : e.args[0] === 'focused' ? { secure: true } : { ok: true }), o);
    await expect(sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.3', action: 'set_value', value: 'x' })).rejects.toThrow(/password field/);
    await expect(sys.prepare({ tool: 'system_ui_type', app: 'Mail', text: 'x' })).rejects.toThrow(/password field/);
    expect(fake.lines()).toEqual([]);
  });

  it('off (friedliver.system.showPointer): nothing is started or sent, and the action does not wait', async () => {
    const { o, fake } = overlay({ show: false, speed: 'slow' });
    const { sys } = control((e) => (e.args[0] === 'describe' ? { role: 'button', name: 'Go', frame: [1, 1, 1, 1] } : { ok: true }), o);
    const p = await sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press', effect: 'read_only' });
    const t = Date.now();
    await p.run(signal);
    expect(Date.now() - t).toBeLessThan(POINTER_SPEEDS.slow.leadMs);
    expect(fake.spawned).toEqual([]);
  });

  it('a broken overlay never stops the action: it cannot start, it exits at once, or it never answers', async () => {
    for (const opts of [{ fail: 'throw' as const }, { fail: 'exit' as const }, { ready: false }]) {
      const { o, fake, logs } = overlay({}, opts);
      const { sys, runs } = control((e) => (e.args[0] === 'describe' ? { role: 'button', name: 'Go', frame: [1, 1, 5, 5] } : { ok: true }), o);
      const p = await sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press', effect: 'read_only' });
      expect(await p.run(signal), JSON.stringify(opts)).toMatch(/^Done: Press button “Go” in Mail\./);
      expect(runs.filter((r) => r.args[0] === 'act')).toHaveLength(1);
      if (opts.fail) {
        expect(logs.join('\n')).toMatch(/FriedLiver pointer .*actions go on without it/);
        // Not tried again for a while: one start for two actions.
        await (await sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press', effect: 'read_only' })).run(signal);
        expect(fake.spawned).toHaveLength(1);
      }
    }
  });

  it('an action that fails still lets the pointer fade, and the error is the action\'s', async () => {
    const { o, fake } = overlay();
    await expect(o.around({ kind: 'window', pid: 1, app: 'Mail', label: 'Click' }, async () => Promise.reject(new Error('the app refused')))).rejects.toThrow('the app refused');
    expect(fake.lines().map((l) => l.op)).toEqual(['show', 'done']);
  });

  it('starts while the user is asked (at prepare), once, and is reused', async () => {
    const { o, fake } = overlay();
    const { sys } = control((e) => (e.args[0] === 'describe' ? { role: 'button', name: 'Go', frame: [1, 1, 5, 5] } : { ok: true }), o);
    await sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press', effect: 'read_only' });
    expect(fake.spawned).toEqual([{ file: POINTER, args: ['60000'] }]);
    for (let i = 0; i < 3; i++) await (await sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press', effect: 'read_only' })).run(signal);
    expect(fake.spawned).toHaveLength(1);
    expect(fake.lines().filter((l) => l.op === 'show').map((l) => l.id)).toEqual([1, 2, 3]);
  });

  it('the speed decides how long it is shown first and how fast it moves', async () => {
    for (const speed of ['slow', 'normal', 'fast'] as const) {
      const { o, fake } = overlay({ speed });
      const t = Date.now();
      await o.around({ kind: 'window', pid: 1, app: 'Mail', label: 'Click' }, async () => undefined);
      const took = Date.now() - t;
      expect(took, speed).toBeGreaterThanOrEqual(POINTER_SPEEDS[speed].leadMs - 5);
      expect(took, speed).toBeLessThan(POINTER_SPEEDS[speed].leadMs + 400);
      expect(fake.lines()[0]).toMatchObject(POINTER_SPEEDS[speed]);
    }
    expect(POINTER_SPEEDS).toEqual({ slow: { leadMs: 900, moveMs: 700 }, normal: { leadMs: 350, moveMs: 260 }, fast: { leadMs: 80, moveMs: 120 } });
  });

  it('the next step of several goes at the quickest, except where the person chose slow', async () => {
    for (const [speed, want] of [['normal', 'fast'], ['fast', 'fast'], ['slow', 'slow']] as const) {
      const { o, fake } = overlay({ speed });
      await o.around({ kind: 'window', pid: 1, app: 'Mail', label: 'Click' }, async () => undefined, true);
      expect(fake.lines()[0], speed).toMatchObject(POINTER_SPEEDS[want]);
    }
  });

  it('the Stop pill reaches SystemControl.onStop, and halt and clear go to the overlay', async () => {
    const { o, fake } = overlay();
    const { sys } = control(() => ({ ok: true }), o);
    let stops = 0;
    const off = sys.onStop(() => stops++);
    await o.around({ kind: 'window', pid: 1, app: 'Mail', label: 'Click' }, async () => undefined);
    fake.child!.stdout.write('{"event":"stop"}\n');
    await sleep(10);
    expect(stops).toBe(1);
    off();
    fake.child!.stdout.write('{"event":"stop"}\n');
    await sleep(10);
    expect(stops).toBe(1);
    o.halt();
    o.clear();
    expect(fake.lines().slice(-2).map((l) => l.op)).toEqual(['halt', 'clear']);
    // Without an overlay there is nothing to listen to.
    expect(() => control(() => ({}))[`sys`].onStop(() => {})()).not.toThrow();
  });

  it('wraps nothing without an overlay or a show', () => {
    const act = async () => 'x';
    expect(pointed(undefined, { kind: 'window', pid: 1, app: 'a', label: 'b' }, act)).toBe(act);
    expect(pointed(overlay().o, undefined, act)).toBe(act);
  });
});

describe('settings: showPointer, pointerSpeed, pointerColor, whileIWork', () => {
  it('come from the user only; a repository cannot hide the pointer or change how it shows', () => {
    expect(pointerSettings(() => undefined)).toEqual({ show: true, speed: 'normal', color: POINTER_ACCENT, ink: '#ffffff', mode: 'background' });
    const workspace = pointerSettings(() => ({ workspaceValue: 'x' }));
    expect(workspace).toEqual(DEFAULT_POINTER);
    const mine: Record<string, unknown> = { showPointer: false, pointerSpeed: 'slow', pointerColor: '#000000', whileIWork: 'pause' };
    expect(pointerSettings((k) => ({ workspaceValue: mine[k] }))).toEqual(DEFAULT_POINTER);
    expect(pointerSettings((k) => ({ globalValue: { showPointer: false, pointerSpeed: 'slow', pointerColor: '#FFCC00', whileIWork: 'pause' }[k] }))).toEqual({ show: false, speed: 'slow', color: '#ffcc00', ink: '#000000', mode: 'pause' });
    const odd: Record<string, unknown> = { pointerSpeed: 'warp', pointerColor: 'red; drop', whileIWork: 'never' };
    expect(pointerSettings((k) => ({ globalValue: odd[k] }))).toMatchObject({ speed: 'normal', color: POINTER_ACCENT, mode: 'background' });
    expect(systemSettings(() => undefined).showPointer).toBe(true);
    expect(systemSettings((k) => (k === 'showPointer' ? { workspaceValue: false } : undefined)).showPointer).toBe(true);
    expect(systemSettings((k) => (k === 'showPointer' ? { globalValue: false } : undefined)).showPointer).toBe(false);
  });

  it('the label reads at 4.5:1 or better on any colour', () => {
    expect(hexColor('#ABC')).toBe('#aabbcc');
    expect(hexColor('#2457E6')).toBe('#2457e6');
    for (const bad of ['', 'blue', '#12345', '#1234567', 'url(x)', 7]) expect(hexColor(bad), String(bad)).toBeUndefined();
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 0);
    expect(contrast(POINTER_ACCENT, labelInk(POINTER_ACCENT))).toBeGreaterThanOrEqual(4.5);
    for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
      const c = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      expect(contrast(c, labelInk(c)), c).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('are declared in package.json, user (machine) scoped', () => {
    const props = (JSON.parse(readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { contributes: { configuration: { properties: Record<string, { default: unknown; scope: string; enum?: string[] }> }[] | { properties: Record<string, { default: unknown; scope: string; enum?: string[] }> } } }).contributes.configuration;
    const all = Object.assign({}, ...(Array.isArray(props) ? props : [props]).map((c) => c.properties)) as Record<string, { default: unknown; scope: string; enum?: string[] }>;
    expect(all['friedliver.system.showPointer']).toMatchObject({ default: true, scope: 'machine' });
    expect(all['friedliver.system.pointerSpeed']).toMatchObject({ default: 'normal', scope: 'machine', enum: ['slow', 'normal', 'fast'] });
    expect(all['friedliver.system.pointerColor']).toMatchObject({ default: POINTER_ACCENT, scope: 'machine' });
    expect(all['friedliver.system.whileIWork']).toMatchObject({ default: 'background', scope: 'machine', enum: ['background', 'pause'] });
  });
});

describe('the overlay process', () => {
  it('on macOS is the helper by its absolute path, nothing but the idle time as an argument', () => {
    expect(pointerCommand('mac', POINTER)).toEqual({ file: POINTER, args: ['60000'] });
    expect(pointerCommand('mac', undefined)).toBeUndefined();
    expect(pointerCommand(null, POINTER)).toBeUndefined();
  });

  it('on Windows is a fixed loader in -EncodedCommand; the fixed script is the first line on stdin, then data only', () => {
    const c = pointerCommand('win', undefined, { SystemRoot: 'C:\\Windows' })!;
    expect(c.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(c.args.slice(0, -1)).toEqual(['-NoProfile', '-NonInteractive', '-NoLogo', '-STA', '-EncodedCommand']);
    expect(Buffer.from(c.args.at(-1)!, 'base64').toString('utf16le')).toBe(PS_POINTER_LOADER);
    expect(c.first).toMatch(/^[A-Za-z0-9+/]+=*\n$/);
    expect(Buffer.from(c.first!, 'base64').toString('utf8')).toBe(`$d = [pscustomobject]@{ idleMs = 60000; capturable = $false }\n${PS_POINTER}`);
  });

  it('on Windows is left out of screen pictures (content protection, as the Companion), unless CI asks to see it', () => {
    expect(PS_POINTER).toContain('SetWindowDisplayAffinity(h, 0x11)');
    expect(PS_POINTER).toContain('if (!capturable && !FlNative.SetWindowDisplayAffinity(h, 0x11)) FlNative.SetWindowDisplayAffinity(h, 0x1);');
    expect(PS_POINTER).toContain('[FlPointer]::Start([int]$d.idleMs, [bool]$d.capturable)');
    const first = (env: NodeJS.ProcessEnv) => Buffer.from(pointerCommand('win', undefined, { SystemRoot: 'C:\\Windows', ...env })!.first!, 'base64').toString('utf8');
    expect(first({})).toContain('capturable = $false');
    expect(first({ FRIEDLIVER_POINTER_CAPTURABLE: 'yes' })).toContain('capturable = $false');
    expect(first({ FRIEDLIVER_POINTER_CAPTURABLE: '1' })).toContain('capturable = $true');
  });

  it('on Windows never takes the focus or a click, except the Stop pill, and is nobody\'s main window', () => {
    // WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW, and WS_EX_TRANSPARENT unless clickable.
    expect(PS_POINTER).toContain('cp.ExStyle |= 0x80000 | 0x8 | 0x8000000 | 0x80 | (clickable ? 0 : 0x20)');
    expect(PS_POINTER).toContain('if (!clickable && m.Msg == 0x84) { m.Result = new IntPtr(-1); return; }');
    expect(PS_POINTER).toContain('if (m.Msg == 0x21) { m.Result = new IntPtr(3); return; }');
    expect(PS_POINTER).toContain('cp.Parent = owner');
    expect(PS_POINTER).toContain('ShowWithoutActivation { get { return true; } }');
    expect(PS_POINTER).toMatch(/pointer = new FlLayer\(oh, false\); notesWin = new FlLayer\(oh, false\); stopWin = new FlLayer\(oh, true\)/);
    // The cursor, not a box: PaintPointer draws the arrow, the label and a ripple of at most 220 ms; no rounded rectangle.
    const paint = PS_POINTER.slice(PS_POINTER.indexOf('static void PaintPointer('), PS_POINTER.indexOf('static GraphicsPath Round('));
    expect(paint).toContain('g.FillPath(b, path)');
    expect(paint).not.toMatch(/[^.]Round\(|DashStyle|\bring\b/);
    expect(PS_POINTER).toContain('(el - rippleAt) / 220.0');
    // C# 5, as Windows PowerShell 5.1 compiles it.
    const cs = PS_POINTER.slice(PS_POINTER.indexOf("@'"), PS_POINTER.indexOf("'@"));
    expect(cs).not.toMatch(/\?\.|\$"|\bnameof\(|=> \{ get|\bout var\b/);
    // Data reaches the script only through ConvertFrom-Json.
    expect(PS_POINTER).toContain('$m = $line | ConvertFrom-Json');
    expect(PS_POINTER).not.toMatch(/Invoke-Expression|iex |Start-Process|\$ExecutionContext/);
  });

  it('the macOS helper is built and signed with the others, and never activates or takes the mouse but for Stop', () => {
    const swift = readFileSync(path.join(__dirname, '..', 'native', 'friedliver-pointer.swift'), 'utf8');
    expect(swift).toContain('app.setActivationPolicy(.accessory)');
    expect(swift).toContain('styleMask: [.borderless, .nonactivatingPanel]');
    expect(swift).toContain('panel.ignoresMouseEvents = !clickable');
    expect(swift).toContain('[.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]');
    expect(swift).toMatch(/override var canBecomeKey: Bool \{ false \}/);
    expect(swift).not.toMatch(/\.activate\(|makeKeyAndOrderFront|sharingType/);
    // The cursor, not a box: no ring layer, a ripple under 250 ms.
    expect(swift).not.toMatch(/\bring\b|endRing|lineDashPattern/);
    expect(swift).toContain('group.duration = 0.22');
    const build = readFileSync(path.join(__dirname, '..', 'native', 'build.sh'), 'utf8');
    expect(build).toContain('-typecheck "$here/friedliver-pointer.swift"');
    expect(build).toContain('codesign --force --sign - --identifier com.friedliver.pointer "$pointer"');
    expect(readFileSync(path.join(__dirname, '..', '..', '..', 'scripts', 'build.mjs'), 'utf8')).toContain("identifier: 'com.friedliver.pointer'");
  });
});

describe('system_ui_annotate', () => {
  it('is a UI tool, on by default (the user can turn it off), with a schema', () => {
    expect(SYSTEM_TOOLS).toContain('system_ui_annotate');
    expect(UI_TOOLS).toContain('system_ui_annotate');
    expect(DEFAULT_OFF.has('system_ui_annotate')).toBe(false);
    expect(systemSettings(() => undefined).tools.system_ui_annotate).toBe(true);
    expect(systemSettings((k) => (k === 'tools' ? { globalValue: { system_ui_annotate: false } } : undefined)).tools.system_ui_annotate).toBe(false);
    const tool = TOOLS.find((t) => t.name === 'system_ui_annotate')!;
    expect(tool.description).toMatch(/never clicks or types/);
    expect((tool.inputSchema as { required: string[] }).required).toEqual(['shape']);
  });

  it('parses only well-formed shapes', () => {
    const ok = (a: object) => parseCall('system_ui_annotate', a);
    expect(ok({ shape: 'clear' })).toEqual({ tool: 'system_ui_annotate', shape: 'clear' });
    expect(ok({ app: 'Mail', shape: 'circle', id: '0.3', text: 'This one', seconds: 30 })).toEqual({ tool: 'system_ui_annotate', app: 'Mail', shape: 'circle', at: { id: '0.3' }, text: 'This one', seconds: 30 });
    expect(ok({ app: 'Mail', shape: 'arrow', x: 1, y: 2, to_id: '0.1' })).toEqual({ tool: 'system_ui_annotate', app: 'Mail', shape: 'arrow', at: { x: 1, y: 2 }, to: { id: '0.1' } });
    expect(ok({ app: 'Mail', shape: 'highlight', x: 1, y: 2, width: 30, height: 40 })).toMatchObject({ at: { x: 1, y: 2 }, size: { width: 30, height: 40 } });
    expect(ok({ app: 'Mail', shape: 'highlight', id: '0.2' })).toMatchObject({ at: { id: '0.2' } });
    expect(ok({ app: 'Mail', shape: 'text', text: 'Click Save next' })).toEqual({ tool: 'system_ui_annotate', app: 'Mail', shape: 'text', text: 'Click Save next' });
    for (const bad of [
      {},
      { shape: 'circle' },
      { app: 'Mail', shape: 'circle' },
      { app: 'Mail', shape: 'circle', id: '0.1', x: 1, y: 2 },
      { app: 'Mail', shape: 'circle', x: 1 },
      { app: 'Mail', shape: 'circle', id: '0..1' },
      { app: 'Mail', shape: 'arrow', id: '0.1' },
      { app: 'Mail', shape: 'highlight', x: 1, y: 2 },
      { app: 'Mail', shape: 'highlight', id: '0.1', width: 3, height: 4 },
      { app: 'Mail', shape: 'text' },
      { app: 'Mail', shape: 'text', text: 'x'.repeat(141) },
      { app: 'Mail', shape: 'text', text: 'two\nlines' },
      { app: 'Mail', shape: 'text', text: 'rtl \u202e trick' },
      { app: 'Mail', shape: 'circle', id: '0.1', seconds: 0 },
      { app: 'Mail', shape: 'circle', id: '0.1', seconds: 121 },
      { app: 'Mail', shape: 'circle', id: '0.1', click: true },
      { app: 'Mail', shape: 'clear', id: '0.1' },
      { app: 'Mail', shape: 'scribble', id: '0.1' },
    ]) {
      expect(ok(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('draws at a control\'s frame or a pixel, asks nothing, and never acts', async () => {
    const { o, fake } = overlay({ color: '#e65a24', ink: labelInk('#e65a24') });
    const { sys, runs } = control((e) => (e.args[0] === 'describe' ? { role: 'button', name: 'Save', frame: [10, 20, 80, 24] } : e.args[0] === 'point' ? { window: 3, role: 'group', name: '', area: true, secure: false } : { ok: true }), o);
    const p = await sys.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'circle', at: { id: '0.4' }, text: 'Save is here' });
    expect(p).toMatchObject({ target: 'app:Mail', text: 'Circle button “Save” with “Save is here”', risk: 'none' });
    expect(await p.run(signal)).toMatch(/^Drawn: Circle button “Save” with “Save is here” in Mail\. It stays for 20 seconds/);
    expect(fake.lines()[0]).toMatchObject({ op: 'note', shape: 'circle', pid: 501, fromRect: [10, 20, 80, 24], text: 'Save is here', seconds: 20, color: '#e65a24' });
    const arrow = await sys.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'arrow', at: { x: 5, y: 6 }, to: { id: '0.4' }, seconds: 5 });
    await arrow.run(signal);
    expect(fake.lines()[1]).toMatchObject({ op: 'note', shape: 'arrow', fromAt: [5, 6], toRect: [10, 20, 80, 24], seconds: 5 });
    const area = await sys.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'highlight', at: { x: 5, y: 6 }, size: { width: 50, height: 10 } });
    await area.run(signal);
    expect(fake.lines()[2]).toMatchObject({ shape: 'highlight', fromAt: [5, 6], fromSize: [50, 10] });
    // Only describe and point: never act, keys, pointer or type.
    expect(runs.filter((r) => r.file === HELPER).map((r) => r.args[0]).every((c) => c === 'describe' || c === 'point')).toBe(true);
    await (await sys.prepare({ tool: 'system_ui_annotate', shape: 'clear' })).run(signal);
    expect(fake.lines().at(-1)).toEqual({ op: 'clear' });
  });

  it('refuses password fields and FriedLiver itself, and says when nothing could be drawn', async () => {
    const { o } = overlay();
    const { sys } = control((e) => (e.args[0] === 'describe' ? { secure: true } : e.args[0] === 'point' ? { secure: true } : {}), o);
    await expect(sys.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'circle', at: { id: '0.4' } })).rejects.toThrow(/password field/);
    await expect(sys.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'circle', at: { x: 1, y: 2 } })).rejects.toThrow(/password field/);
    await expect(sys.prepare({ tool: 'system_ui_annotate', app: 'FriedLiver', shape: 'text', text: 'hi' })).rejects.toThrow(/its own windows/);
    const off = control(() => ({}), overlay({ show: false }).o).sys;
    expect(await (await off.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'text', text: 'hi' })).run(signal)).toMatch(/turned the FriedLiver pointer off/);
    const covered = control(() => ({}), overlay({}, { hidden: true }).o).sys;
    expect(await (await covered.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'text', text: 'hi' })).run(signal)).toMatch(/another window covers Mail/);
    const none = control(() => ({})).sys;
    expect(await (await none.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'text', text: 'hi' })).run(signal)).toMatch(/no pointer overlay/);
  });
});

describe('teach mode ("Show me how")', () => {
  it('annotate takes a step number and a wait, only at a place', () => {
    const ok = (a: object) => parseCall('system_ui_annotate', a);
    expect(ok({ app: 'Mail', shape: 'circle', id: '0.3', text: 'Click Save', step: 1, wait: 60 })).toEqual({ tool: 'system_ui_annotate', app: 'Mail', shape: 'circle', at: { id: '0.3' }, text: 'Click Save', step: 1, wait: 60 });
    for (const bad of [
      { app: 'Mail', shape: 'text', text: 'Click Save', wait: 10 },
      { app: 'Mail', shape: 'circle', id: '0.3', step: 0 },
      { app: 'Mail', shape: 'circle', id: '0.3', step: 51 },
      { app: 'Mail', shape: 'circle', id: '0.3', wait: 121 },
      { app: 'Mail', shape: 'circle', id: '0.3', wait: 1.5 },
    ]) {
      expect(ok(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('refuses clicking, typing, keys and plans in the host while it is on; reading and drawing still go', async () => {
    let teach = true;
    const { sys, runs } = control((e) => (e.args[0] === 'describe' ? { role: 'button', name: 'Save', frame: [1, 1, 5, 5] } : e.args[0] === 'read' ? { title: 'Mail', nodes: [] } : { ok: true }), undefined, { teach: () => teach });
    for (const call of [
      { tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press' },
      { tool: 'system_ui_keys', app: 'Mail', keys: 'cmd+s' },
      { tool: 'system_ui_point', app: 'Mail', action: 'click', x: 1, y: 1 },
      { tool: 'system_ui_type', app: 'Mail', text: 'hi' },
      { tool: 'system_ui_plan', app: 'Mail', steps: [{ do: 'press', id: '0.1' }] },
    ]) {
      const parsed = parseCall(call.tool, Object.fromEntries(Object.entries(call).filter(([k]) => k !== 'tool')))!;
      expect(parsed, call.tool).not.toBeNull();
      await expect(sys.prepare(parsed as never), call.tool).rejects.toThrow("Teach mode: show, don't do.");
    }
    expect(TEACH_REFUSAL).toMatch(/system_ui_annotate/);
    // Nothing reached the app's controls.
    expect(runs.filter((r) => r.file === HELPER).map((r) => r.args[0])).toEqual([]);
    await expect(sys.prepare({ tool: 'system_ui_read', app: 'Mail' })).resolves.toMatchObject({ tool: 'system_ui_read' });
    await expect(sys.prepare({ tool: 'system_ui_annotate', app: 'Mail', shape: 'circle', at: { id: '0.1' } })).resolves.toMatchObject({ risk: 'none' });
    teach = false;
    await expect(sys.prepare({ tool: 'system_ui_act', app: 'Mail', id: '0.1', action: 'press', effect: 'read_only' })).resolves.toMatchObject({ tool: 'system_ui_act' });
  });

  it('a step: the cursor glides to the control, a numbered note, then it waits for the person and says what changed', async () => {
    const { o, fake } = overlay();
    let reads = 0;
    const { sys, runs } = control(
      (e) => {
        if (e.args[0] === 'describe') return { role: 'button', name: 'Layers', frame: [100, 200, 80, 24] };
        if (e.args[0] === 'read') {
          reads++;
          // The person clicks Layers after a moment: a panel opens.
          return { title: 'Photos', nodes: [{ id: '0', role: 'button', name: 'Layers' }, ...(reads > 3 ? [{ id: '1', role: 'group', name: 'Layers panel' }] : [])] };
        }
        return {};
      },
      o,
      { teach: () => true, teachPollMs: 20 },
    );
    const p = await sys.prepare(parseCall('system_ui_annotate', { app: 'Mail', shape: 'circle', id: '0.4', text: 'Click Layers', step: 1, wait: 10 }) as never);
    expect(p.text).toBe('Step 1: Circle button “Layers” with “1. Click Layers”, then wait up to 10 s for the person to do it');
    const said = await p.run(signal);
    expect(said).toMatch(/^Step 1 done: the person did it \(Mail's window changed\)\./);
    expect(said).toMatch(/Layers panel/);
    const ops = fake.lines();
    expect(ops[0]).toMatchObject({ op: 'show', kind: 'frame', rect: [100, 200, 80, 24], label: '' });
    expect(ops[0]).not.toHaveProperty('click');
    expect(ops[1]).toMatchObject({ op: 'note', shape: 'circle', fromRect: [100, 200, 80, 24], text: '1. Click Layers', seconds: 20 });
    expect(ops.slice(2).map((l) => l.op)).toEqual(['clear', 'done']);
    // It only ever read and described: nothing clicked or typed.
    expect(new Set(runs.filter((r) => r.file === HELPER).map((r) => r.args[0]))).toEqual(new Set(['describe', 'read']));
  });

  it('a step not done in time says so; a stop ends the wait at once', async () => {
    const reply = (e: Exec) => (e.args[0] === 'describe' ? { role: 'button', name: 'Layers', frame: [1, 2, 3, 4] } : e.args[0] === 'read' ? { title: 'Photos', nodes: [] } : {});
    const late = control(reply, overlay().o, { teachPollMs: 20 }).sys;
    const t = Date.now();
    expect(await (await late.prepare(parseCall('system_ui_annotate', { app: 'Mail', shape: 'circle', id: '0.4', text: 'Click Layers', step: 2, wait: 1 }) as never)).run(signal)).toMatch(/^Step 2 is not done yet: nothing changed in Mail's window for 1 seconds/);
    expect(Date.now() - t).toBeGreaterThanOrEqual(1000);
    const { sys } = control(reply, overlay().o, { teachPollMs: 20 });
    const waiting = (await sys.prepare(parseCall('system_ui_annotate', { app: 'Mail', shape: 'circle', id: '0.4', text: 'Click Layers', step: 3, wait: 60 }) as never)).run(signal);
    await sleep(200);
    sys.stop('Stopped by the person (the Stop button on screen).');
    expect(await waiting).toMatch(/^Stopped: the person stopped app control before step 3 was done/);
  });

  it('comes from the user only, and turns on reading, drawing and replies', () => {
    // The user turned the reading, drawing and reply tools off (all are on by default): teach mode turns those three on.
    const off = { system_ui_read: false, system_ui_annotate: false, system_ui_say: false, system_ui_act: false, system_ui_type: false };
    const at = (where: 'globalValue' | 'workspaceValue' | 'defaultValue') => systemSettings((k) => (k === 'showMeHow' ? { [where]: true } : k === 'tools' ? { globalValue: off } : undefined));
    expect(at('globalValue')).toMatchObject({ showMeHow: true, tools: { system_ui_read: true, system_ui_annotate: true, system_ui_say: true, system_ui_act: false, system_ui_type: false } });
    expect(at('workspaceValue')).toMatchObject({ showMeHow: false, tools: { system_ui_annotate: false, system_ui_say: false } });
    expect(at('defaultValue').showMeHow).toBe(false);
    const pkg = JSON.parse(readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    const props = pkg.contributes.configuration.properties ?? Object.assign({}, ...pkg.contributes.configuration.map((c: { properties: object }) => c.properties));
    expect(props['friedliver.system.showMeHow']).toMatchObject({ type: 'boolean', default: false, scope: 'machine' });
    expect(pkg.contributes.commands).toContainEqual(expect.objectContaining({ command: 'friedliver.system.showMeHow', category: 'FriedLiver' }));
    expect(TOOLS.find((t) => t.name === 'system_ui_annotate')!.description).toMatch(/To teach .*`step`.*`wait`/);
  });
});

describe('replies on the screen (system_ui_say)', () => {
  it('is a UI tool, on by default (the user can turn it off), with a schema', () => {
    expect(SYSTEM_TOOLS).toContain('system_ui_say');
    expect(UI_TOOLS).toContain('system_ui_say');
    expect(systemSettings(() => undefined).tools.system_ui_say).toBe(true);
    const tool = TOOLS.find((t) => t.name === 'system_ui_say')!;
    expect(tool.description).toMatch(/never clicks or types/);
    expect((tool.inputSchema as { required: string[] }).required).toEqual(['text']);
  });

  it('parses short markdown-lite text only', () => {
    expect(parseSay({ text: '  **Layers** is in `Window`\r\nthen close it  ' })).toEqual({ tool: 'system_ui_say', text: '**Layers** is in `Window`\nthen close it' });
    expect(parseSay({ text: 'ok', seconds: 30 })).toEqual({ tool: 'system_ui_say', text: 'ok', seconds: 30 });
    expect(parseCall('system_ui_say', { text: 'ok' })).toEqual({ tool: 'system_ui_say', text: 'ok' });
    for (const bad of [{}, { text: '' }, { text: '   ' }, { text: 'x'.repeat(SAY_LIMITS.text + 1) }, { text: Array(SAY_LIMITS.lines + 1).fill('a').join('\n') }, { text: 'tab\there' }, { text: 'rtl ‮ trick' }, { text: 'a b' }, { text: 'ok', seconds: 0 }, { text: 'ok', seconds: 61 }, { text: 'ok', app: 'Mail' }, { text: 7 }]) {
      expect(parseSay(bad as Record<string, unknown>), JSON.stringify(bad)).toBeNull();
    }
  });

  it('turns bold, code and line breaks into runs; anything else stays text', () => {
    expect(sayRuns('**Layers** is in `Window ▸ Layers`\nthen close it')).toEqual([{ text: 'Layers', bold: true }, { text: ' is in ' }, { text: 'Window ▸ Layers', code: true }, { br: true }, { text: 'then close it' }]);
    expect(sayRuns('a **b and `c` d** e')).toEqual([{ text: 'a ' }, { text: 'b and `c` d', bold: true }, { text: ' e' }]);
    expect(sayRuns('`**not bold**`')).toEqual([{ text: '**not bold**', code: true }]);
    expect(sayRuns('2 * 3 ** 4 and a lone `')).toEqual([{ text: '2 * 3 ** 4 and a lone `' }]);
    expect(sayRuns('one\n\nthree')).toEqual([{ text: 'one' }, { br: true }, { br: true }, { text: 'three' }]);
  });

  it('shows the card through the overlay, asks nothing, never acts, and says when it could not', async () => {
    const { o, fake } = overlay();
    const { sys, runs } = control(() => ({}), o);
    const p = await sys.prepare({ tool: 'system_ui_say', text: '**Layers** is in `Window`' });
    expect(p).toMatchObject({ tool: 'system_ui_say', target: '', risk: 'none', text: 'Show on the screen: “**Layers** is in `Window`”' });
    expect(await p.run(signal)).toMatch(/^Shown on the screen for 12 seconds/);
    expect(fake.lines()[0]).toEqual({ op: 'say', id: 1, runs: [{ text: 'Layers', bold: true }, { text: ' is in ' }, { text: 'Window', code: true }], seconds: 12, color: POINTER_ACCENT, ink: '#ffffff', mode: 'background' });
    expect(runs.filter((r) => r.file === HELPER)).toEqual([]);
    const off = control(() => ({}), overlay({ show: false }).o).sys;
    expect(await (await off.prepare({ tool: 'system_ui_say', text: 'hi' })).run(signal)).toMatch(/turned the FriedLiver pointer off/);
    const none = control(() => ({})).sys;
    expect(await (await none.prepare({ tool: 'system_ui_say', text: 'hi' })).run(signal)).toMatch(/no pointer overlay/);
    expect(await (await control(() => ({}), overlay({}, { ready: false }).o).sys.prepare({ tool: 'system_ui_say', text: 'hi' })).run(signal)).toMatch(/did not answer/);
  });

  it('the overlays draw it as a clickable card that never takes the focus, and lay out bold, code and breaks', () => {
    expect(PS_POINTER).toContain('sayWin = new FlLayer(oh, true);');
    expect(PS_POINTER).toContain('[FlPointer]::SayCard([int]$m.id, $texts.ToArray(), $styles.ToArray(), [int]$m.seconds, [string]$m.color, [string]$m.mode, [string]$m.back, [string]$m.fore, [double]$m.size)');
    expect(PS_POINTER).toMatch(/if \(sayWin\.On && DateTime\.UtcNow > sayUntil\) sayWin\.Off\(\);/);
    const swift = readFileSync(path.join(__dirname, '..', 'native', 'friedliver-pointer.swift'), 'utf8');
    expect(swift).toContain('let cardPanel = makePanel(clickable: true)');
    expect(swift).toContain('case "say": say(m)');
    expect(swift).toContain('reply(["event": "dismissed", "id": self.cardId])');
  });
});

// ---- On a real desktop (CI's Mac and Windows runners) ----

/** An 8-bit RGB or RGBA PNG, not interlaced (what screencapture and System.Drawing write), as RGBA pixels. */
function decodePng(bytes: Buffer): { width: number; height: number; px: (x: number, y: number) => [number, number, number] } {
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const depth = bytes[24];
  const color = bytes[25];
  if (depth !== 8 || (color !== 2 && color !== 6) || bytes[28] !== 0) throw new Error(`PNG depth ${depth}, colour ${color}, interlace ${bytes[28]}: not read here`);
  const idat: Buffer[] = [];
  for (let at = 8; at + 12 <= bytes.length; ) {
    const len = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (type === 'IDAT') idat.push(bytes.subarray(at + 8, at + 8 + len));
    if (type === 'IEND') break;
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = color === 6 ? 4 : 3;
  const stride = width * bpp;
  const out = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      if (f === 1) row[i] = (row[i] + a) & 255;
      else if (f === 2) row[i] = (row[i] + b) & 255;
      else if (f === 3) row[i] = (row[i] + ((a + b) >> 1)) & 255;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        row[i] = (row[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    row.copy(out, y * stride);
    prev = row;
  }
  return { width, height, px: (x, y) => [out[y * stride + x * bpp], out[y * stride + x * bpp + 1], out[y * stride + x * bpp + 2]] };
}

/** Pixels of a colour (within a tolerance) in a rectangle of an image. */
type Box = { x: number; y: number; w: number; h: number };
function countColour(img: ReturnType<typeof decodePng>, r: Box, hex: string, tol = 48, skip: Box[] = []): number {
  const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let n = 0;
  for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(img.height, r.y + r.h); y++) {
    for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(img.width, r.x + r.w); x++) {
      if (skip.some((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h)) continue;
      const p = img.px(x, y);
      if (Math.abs(p[0] - want[0]) <= tol && Math.abs(p[1] - want[1]) <= tol && Math.abs(p[2] - want[2]) <= tol) n++;
    }
  }
  return n;
}

const SMOKE = !!process.env.FRIEDLIVER_SYSTEM_SMOKE;
const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const OUT = process.env.FRIEDLIVER_POINTER_DIR ?? path.join(os.tmpdir(), 'app-control-pointer');
const ORANGE = '#e65a24';

describe.runIf(SMOKE && (MAC || WIN))(`the real FriedLiver pointer on ${MAC ? 'macOS' : 'Windows'} (CI smoke)`, () => {
  let settings: PointerSettings = { ...DEFAULT_POINTER };
  let pointer: PointerOverlay;
  let target = { pid: 0, app: '' };
  /** The control the checks ring: its frame on screen (points on the Mac, pixels on Windows). */
  let frame: [number, number, number, number] = [0, 0, 0, 0];
  /** Screen pixels per frame unit, and the window (screen units) a window screenshot shows. */
  let scale = 1;
  let windowRect = { x: 0, y: 0, w: 0, h: 0 };
  let shoot: (file: string) => void;
  let shootWindow: (file: string) => void;
  let clickAt: (x: number, y: number) => void;
  /** Moves the real pointer there (no click), as the person resting it on something. */
  let moveTo: (x: number, y: number) => void;
  let clickThrough: () => Promise<boolean>;
  let windowFromPoint: (x: number, y: number) => number = () => 0;
  /** The process that owns the window in front (has the keyboard): the overlay must never become it. */
  let frontPid: () => number = () => 0;
  /** The main screen, in frame units. */
  let screen = { w: 0, h: 0 };
  let child: ChildProcess | undefined;
  let helper = '';
  let tmp = '';
  /** The Mac's text area (its id), for a lesson's step the "person" then does by typing. */
  let areaId = '';

  const save = (name: string) => path.join(OUT, name);
  const img = (file: string) => decodePng(readFileSync(file));
  const band = (r: [number, number, number, number], pad: number) => ({ x: (r[0] - pad) * scale, y: (r[1] - pad) * scale, w: (r[2] + 2 * pad) * scale, h: (r[3] + 2 * pad) * scale });
  /** Where the cursor is drawn with its tip at `t` (screen pixels of a full-screen screenshot), outline and shadow included. */
  const cursorAt = (t: number[], pad = 0) => ({ x: (t[0] - 4 - pad) * scale, y: (t[1] - 4 - pad) * scale, w: (26 + 2 * pad) * scale, h: (34 + 2 * pad) * scale });
  const pixels = (r: number[]) => ({ x: r[0] * scale, y: r[1] * scale, w: r[2] * scale, h: r[3] * scale });
  const overlaps = (a: number[], b: number[]) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

  /** Shows `show`, takes the screenshots while it is up, then lets it fade. */
  async function showAndShoot(show: PointerShow, name: string, also?: () => Promise<void> | void): Promise<OverlayReply> {
    const shown = pointer.reply((r) => 'shown' in r, 15_000);
    let reply: OverlayReply | undefined;
    await pointer.around(show, async () => {
      reply = await shown;
      await sleep(400);
      shoot(save(`${name}.png`));
      await also?.();
    });
    return reply ?? {};
  }

  beforeAll(async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-pointer-')));
    tmp = dir;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-pointer-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'inherit', timeout: 900_000 });
      helper = path.join(bin, 'friedliver-ui');
      pointer = new PointerOverlay({ platform: 'mac', helper: path.join(bin, 'friedliver-pointer'), settings: () => settings, timing: { readyMs: 10_000 }, log: (l) => console.log(l) });
      const file = path.join(dir, 'pointer.txt');
      // A long document: the text view's own frame is far taller than what shows, so the pointer must use the visible part.
      writeFileSync(file, `The FriedLiver pointer rings this text.\n${Array.from({ length: 400 }, (_, i) => `line ${i + 2}`).join('\n')}\n`);
      execFileSync('/usr/bin/open', ['-a', 'TextEdit', file]);
      let pid = 0;
      for (let i = 0; i < 40 && !pid; i++, await sleep(500)) pid = Number(execFileSync('/usr/bin/pgrep', ['-x', 'TextEdit'], { encoding: 'utf8' }).split('\n')[0]) || 0;
      expect(pid).toBeGreaterThan(0);
      await sleep(3000);
      const ui = (...args: string[]) => JSON.parse(execFileSync(helper, args, { encoding: 'utf8' }).trim().split('\n').pop()!) as Record<string, unknown>;
      const outline = ui('read', String(pid), '-', '0', '14', '400') as { trusted: boolean; nodes: { id: string; role: string }[] };
      expect(outline.trusted, 'Accessibility is granted on the runner').toBe(true);
      const area = outline.nodes.find((n) => n.role === 'text area')!;
      expect(area, JSON.stringify(outline.nodes.slice(0, 30))).toBeDefined();
      const d = ui('describe', String(pid), area.id) as { frame?: [number, number, number, number] };
      console.log('describe', JSON.stringify(d));
      expect(d.frame, 'describe gives the frame on screen').toHaveLength(4);
      frame = d.frame!;
      areaId = area.id;
      const w = ui('window', String(pid)) as { id: number; x: number; y: number; width: number; height: number; scale: number };
      scale = w.scale;
      windowRect = { x: w.x, y: w.y, w: w.width, h: w.height };
      target = { pid, app: 'TextEdit' };
      shoot = (f) => execFileSync('/usr/sbin/screencapture', ['-x', f], { timeout: 30_000 });
      shootWindow = (f) => execFileSync('/usr/sbin/screencapture', ['-x', '-o', `-l${w.id}`, f], { timeout: 30_000 });
      const clicker = path.join(bin, 'click');
      writeFileSync(
        `${clicker}.swift`,
        `import CoreGraphics\nimport Foundation\nlet p = CGPoint(x: Double(CommandLine.arguments[1])!, y: Double(CommandLine.arguments[2])!)\nlet s = CGEventSource(stateID: .hidSystemState)\nfor t in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] { CGEvent(mouseEventSource: s, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap); usleep(120000) }\n`,
      );
      execFileSync('/usr/bin/swiftc', ['-o', clicker, `${clicker}.swift`], { stdio: 'inherit', timeout: 600_000 });
      clickAt = (x, y) => execFileSync(clicker, [String(x), String(y)]);
      const mover = path.join(bin, 'move');
      writeFileSync(
        `${mover}.swift`,
        `import CoreGraphics\nimport Foundation\nlet p = CGPoint(x: Double(CommandLine.arguments[1])!, y: Double(CommandLine.arguments[2])!)\nCGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap)\nusleep(120000)\n`,
      );
      execFileSync('/usr/bin/swiftc', ['-o', mover, `${mover}.swift`], { stdio: 'inherit', timeout: 600_000 });
      moveTo = (x, y) => execFileSync(mover, [String(x), String(y)]);
      frontPid = () => Number(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier"], { encoding: 'utf8' }).trim());
      // Click through the cursor with the pointer tool itself, in the middle of the visible text: its "covered" check
      // runs with the overlay up, and a click moves the caret off a selection, so typing then adds instead of replacing.
      clickThrough = async () => {
        ui('keys', String(pid), 'cmd', 'a');
        await sleep(300);
        const cx = Math.round((frame[0] - w.x + frame[2] / 2) * w.scale);
        const cy = Math.round((frame[1] - w.y + frame[3] / 2) * w.scale);
        const under = ui('point', String(pid), String(cx), String(cy)) as { window: number; role: string; name: string };
        const shown = pointer.reply((r) => 'shown' in r, 15_000);
        const clicked = pointer.around({ kind: 'point', pid, app: 'TextEdit', at: [cx, cy], label: 'Click · text area' }, async () => {
          await shown;
          await sleep(150);
          shoot(save('pointer-click.png'));
          const r = execFileSync(helper, ['pointer', String(pid), 'click', String(cx), String(cy), '0', '0'], { input: JSON.stringify({ window: under.window, role: under.role, name: under.name }), encoding: 'utf8' });
          return JSON.parse(r.trim().split('\n').pop()!) as { ok?: boolean; error?: string; by?: string };
        });
        const result = await clicked;
        console.log('click through the overlay:', JSON.stringify(result));
        expect(result.error, `the click was ${result.error} (by ${result.by}): the overlay must not cover the app`).toBeUndefined();
        execFileSync(helper, ['type', String(pid)], { input: ' +click' });
        await sleep(600);
        const v = (ui('read', String(pid), '-', '0', '14', '400') as { nodes: { role: string; value?: string }[] }).nodes.find((n) => n.role === 'text area')?.value ?? '';
        console.log('text after the click and typing:', JSON.stringify(v));
        return v.toLowerCase().startsWith('the friedliver pointer') && v.includes('+click');
      };
    } else {
      pointer = new PointerOverlay({ platform: 'win', settings: () => settings, timing: { readyMs: 60_000 }, log: (l) => console.log(l) });
      const form = path.join(dir, 'form.ps1');
      writeFileSync(
        form,
        String.raw`Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.Form
$f.Text = 'FriedLiver pointer overlay'; $f.Width = 520; $f.Height = 360; $f.StartPosition = 'Manual'; $f.Left = 160; $f.Top = 140; $f.TopMost = $true
$out = New-Object System.Windows.Forms.Label
$out.Text = 'clicks 0'; $out.Left = 20; $out.Top = 200; $out.Width = 300
$script:n = 0
$go = New-Object System.Windows.Forms.Button
$go.Text = 'Count'; $go.Left = 140; $go.Top = 90; $go.Width = 200; $go.Height = 60
$go.Add_Click({ $script:n++; $out.Text = 'clicks ' + $script:n })
$f.Controls.AddRange(@($go, $out))
[System.Windows.Forms.Application]::Run($f)
`,
      );
      child = nodeSpawn(winPowerShell(), ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', form], { stdio: 'ignore' });
      const pid = child.pid!;
      const call = async (script: string, data: object) => {
        const r = await spawnRunner('win')({ ...powershell(script, { pid, ...data }), timeoutMs: 120_000 }, signal);
        expect(r.code, r.stderr).toBe(0);
        return JSON.parse(r.stdout.trim().split('\n').pop()!) as Record<string, unknown>;
      };
      let nodes: { id: string; role: string; name: string }[] = [];
      for (let i = 0; i < 90 && !nodes.some((n) => n.name === 'Count'); i++, await sleep(1000)) {
        try {
          nodes = ((await call(PS.uiRead, { from: '-', menus: false, depth: 14, nodes: 400 })) as { nodes: typeof nodes }).nodes ?? [];
        } catch {
          // Not up yet.
        }
      }
      const button = nodes.find((n) => n.name === 'Count')!;
      expect(button, JSON.stringify(nodes)).toBeDefined();
      const d = (await call(PS.uiDescribe, { id: button.id })) as { frame?: [number, number, number, number] };
      console.log('describe', JSON.stringify(d));
      expect(d.frame, 'Describe gives the frame on screen').toHaveLength(4);
      frame = d.frame!;
      const w = (await call(PS.uiWindow, {})) as { x: number; y: number; width: number; height: number };
      windowRect = { x: w.x, y: w.y, w: w.width, h: w.height };
      target = { pid, app: 'powershell' };
      const ps = (script: string, env: Record<string, string>) => execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 120_000, windowsHide: true });
      const DPI = String.raw`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlT { [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c); [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; } [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p); [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); public static uint Front() { uint id; GetWindowThreadProcessId(GetForegroundWindow(), out id); return id; } public static uint Owner(int x, int y) { var p = new P(); p.X = x; p.Y = y; var h = GetAncestor(WindowFromPoint(p), 2); uint id; GetWindowThreadProcessId(h, out id); return id; } }'
[void][FlT]::SetThreadDpiAwarenessContext([IntPtr](-4))
`;
      shoot = (f) =>
        void ps(
          `${DPI}Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:FL_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`,
          { FL_FILE: f },
        );
      shootWindow = (f) => {
        const e = powershell(PS.screenshot, { pid, file: f });
        execFileSync(e.file, e.args, { input: e.input, timeout: 120_000, windowsHide: true });
      };
      frontPid = () => Number(ps(`${DPI}[FlT]::Front()`, {}).trim());
      windowFromPoint = (x, y) => Number(ps(`${DPI}[FlT]::Owner([int]$env:FL_X, [int]$env:FL_Y)`, { FL_X: String(x), FL_Y: String(y) }).trim());
      clickAt = (x, y) => void ps(`${DPI}[void][FlT]::SetCursorPos([int]$env:FL_X, [int]$env:FL_Y); Start-Sleep -Milliseconds 150; [FlT]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [FlT]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)`, { FL_X: String(x), FL_Y: String(y) });
      moveTo = (x, y) => void ps(`${DPI}[void][FlT]::SetCursorPos([int]$env:FL_X, [int]$env:FL_Y); Start-Sleep -Milliseconds 150`, { FL_X: String(x), FL_Y: String(y) });
      // Click through the ring with the pointer tool itself: its "covered" check (WindowFromPoint) runs with the overlay up.
      clickThrough = async () => {
        const at = { x: Math.round(frame[0] - w.x + frame[2] / 2), y: Math.round(frame[1] - w.y + frame[3] / 2) };
        const under = await call(PS.uiPoint, at);
        const shown = pointer.reply((r) => 'shown' in r, 30_000);
        const result = await pointer.around({ kind: 'point', pid, app: 'powershell', at: [at.x, at.y], label: 'Click · button “Count”' }, async () => {
          await shown;
          await sleep(150);
          shoot(save('pointer-click.png'));
          const sx = Math.round(frame[0] + frame[2] / 2);
          const sy = Math.round(frame[1] + frame[3] / 2);
          const owner = windowFromPoint(sx, sy);
          console.log(`WindowFromPoint at the cursor's tip: pid ${owner} (form ${pid}, overlay ${pointer.pid})`);
          expect(owner).toBe(pid);
          return call(PS.uiPointer, { action: 'click', ...at, a: 0, b: 0, expected: { window: under.window, role: under.role, name: under.name } });
        });
        console.log('click through the overlay:', JSON.stringify(result));
        expect(result.error, `the click was ${result.error} (by ${result.by})`).toBeUndefined();
        for (let i = 0; i < 20; i++, await sleep(250)) {
          const now = ((await call(PS.uiRead, { from: '-', menus: false, depth: 14, nodes: 400 })) as { nodes: { name: string }[] }).nodes;
          if (now.some((n) => n.name === 'clicks 1')) return true;
        }
        return false;
      };
    }
  }, 1_200_000);

  afterAll(() => {
    pointer?.dispose();
    child?.kill();
    if (MAC) {
      try {
        execFileSync('/usr/bin/pkill', ['-x', 'TextEdit']);
      } catch {
        // Gone.
      }
    }
  });

  it('points the cursor at the control in the accent colour, with no box around it, and the window screenshot the agent reads is without it', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'background' };
    let stop: OverlayReply | undefined;
    const stopShown = pointer.reply((r) => Array.isArray(r.stop), 30_000).then((r) => (stop = r));
    const frontBefore = frontPid();
    let frontWhileShown = 0;
    const middle = [frame[0] + frame[2] / 2, frame[1] + frame[3] / 2];
    const reply = await showAndShoot({ kind: 'frame', rect: frame, click: true, pid: target.pid, app: target.app, label: `Click · ${MAC ? 'text area' : 'button “Count”'}` }, 'pointer-cursor', async () => {
      frontWhileShown = frontPid();
      shootWindow(save('pointer-window-shot.png'));
      if (WIN) {
        // The cursor itself: WindowFromPoint goes through it to the form.
        const owner = windowFromPoint(Math.round(middle[0] + 3), Math.round(middle[1] + 10));
        console.log(`WindowFromPoint on the cursor: pid ${owner} (overlay ${pointer.pid})`);
        expect(owner).not.toBe(pointer.pid);
        expect(owner).toBe(target.pid);
      }
    });
    console.log('shown:', JSON.stringify(reply));
    expect(reply, 'shown over the app, which is on top').toMatchObject({ shown: expect.any(Number), tip: expect.any(Array), label: expect.any(Array) });
    const tip = reply.tip as number[];
    const label = reply.label as number[];
    // The control's frame is the part that shows (a long document's text view is clipped to its scroll area and window),
    // and the tip is on its middle (the click point): within the central third of the visible control.
    console.log(`visible control ${JSON.stringify(frame)} in window ${JSON.stringify(windowRect)}`);
    expect(frame[0], 'visible: left').toBeGreaterThanOrEqual(windowRect.x - 1);
    expect(frame[1], 'visible: top').toBeGreaterThanOrEqual(windowRect.y - 1);
    expect(frame[0] + frame[2], 'visible: right').toBeLessThanOrEqual(windowRect.x + windowRect.w + 1);
    expect(frame[1] + frame[3], 'visible: bottom').toBeLessThanOrEqual(windowRect.y + windowRect.h + 1);
    expect(Math.abs(tip[0] - middle[0]), 'tip x in the central third').toBeLessThanOrEqual(frame[2] / 6);
    expect(Math.abs(tip[1] - middle[1]), 'tip y in the central third').toBeLessThanOrEqual(frame[3] / 6);
    expect(Math.abs(tip[0] - middle[0]), 'tip x').toBeLessThanOrEqual(1);
    expect(Math.abs(tip[1] - middle[1]), 'tip y').toBeLessThanOrEqual(1);
    expect(overlaps(label, [tip[0] - 2, tip[1] - 2, 20, 29]), 'the label is off the cursor').toBe(false);
    // A control that leaves room above or below (the button on Windows): the label is off it altogether.
    if (frame[3] < 200) expect(overlaps(label, frame), 'the label is off the control').toBe(false);
    const full = img(save('pointer-cursor.png'));
    screen = { w: full.width / scale, h: full.height / scale };
    const near = countColour(full, cursorAt(tip), POINTER_ACCENT);
    console.log(`accent cursor pixels at the tip: ${near} (screen ${full.width} × ${full.height}, scale ${scale})`);
    expect(near).toBeGreaterThan(60);
    // No box or ring: around the control's edges, away from the cursor and the label, nothing in the accent colour.
    const edge = countColour(full, band(frame, 12), POINTER_ACCENT, 48, [{ ...band(frame, -12) }, cursorAt(tip, 4), pixels([label[0] - 4, label[1] - 4, label[2] + 8, label[3] + 8])]);
    console.log(`accent pixels around the control's edges: ${edge}`);
    expect(edge).toBeLessThan(60);
    const shot = img(save('pointer-window-shot.png'));
    const inShot = countColour(shot, { x: (tip[0] - windowRect.x - 4) * scale, y: (tip[1] - windowRect.y - 4) * scale, w: 26 * scale, h: 34 * scale }, POINTER_ACCENT);
    console.log(`accent pixels where the cursor is, in the window screenshot: ${inShot}`);
    expect(inShot).toBe(0);
    await stopShown;
    expect(stop?.stop, 'the Stop pill showed').toHaveLength(4);
    // Never the focus: the app in front is the same with the cursor and the pill up, and it is never the overlay.
    console.log(`front app: pid ${frontBefore} before, ${frontWhileShown} while shown (overlay ${pointer.pid})`);
    expect(frontWhileShown).not.toBe(pointer.pid);
    expect(frontWhileShown).toBe(frontBefore);
  }, 300_000);

  it('typing parks the cursor at the field\'s left edge, the label beside it', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'pause' };
    const reply = await showAndShoot({ kind: 'frame', rect: frame, aim: 'left', pid: target.pid, app: target.app, label: `Type · ${MAC ? 'text area' : 'button “Count”'}` }, 'pointer-type');
    console.log('shown:', JSON.stringify(reply));
    const tip = reply.tip as number[];
    expect(tip, 'a tip').toHaveLength(2);
    expect(Math.abs(tip[0] - (frame[0] + Math.min(8, frame[2] / 2))), 'at the left edge').toBeLessThanOrEqual(1);
    expect(Math.abs(tip[1] - (frame[1] + frame[3] / 2))).toBeLessThanOrEqual(1);
    const near = countColour(img(save('pointer-type.png')), cursorAt(tip), POINTER_ACCENT);
    console.log(`accent cursor pixels at the field's left edge: ${near}`);
    expect(near).toBeGreaterThan(60);
    expect(overlaps(reply.label as number[], [tip[0] - 2, tip[1] - 2, 20, 29])).toBe(false);
  }, 300_000);

  it('clicks through the overlay: the click reaches the app underneath', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'pause' };
    expect(await clickThrough()).toBe(true);
    const img0 = img(save('pointer-click.png'));
    // The cursor sat where the click went: the middle of the visible control.
    const middle = [frame[0] + frame[2] / 2, frame[1] + frame[3] / 2];
    const at = countColour(img0, cursorAt(middle), POINTER_ACCENT);
    console.log(`accent cursor pixels at the click point (the visible control's middle): ${at}`);
    expect(at).toBeGreaterThan(60);
  }, 300_000);

  it('draws an annotation in the chosen colour, and nothing over another app\'s window while the person works', async () => {
    settings = { ...DEFAULT_POINTER, color: ORANGE, ink: labelInk(ORANGE), mode: 'pause' };
    const drawn = await pointer.note({ shape: 'circle', pid: target.pid, app: target.app, from: { rect: frame }, text: 'This is what the agent means', seconds: 20 });
    expect(drawn).toEqual({ drawn: true });
    await sleep(500);
    shoot(save('pointer-annotate.png'));
    const n = countColour(img(save('pointer-annotate.png')), band(frame, 30), ORANGE);
    console.log(`orange pixels around the annotated control: ${n}`);
    expect(n).toBeGreaterThan(60);
    pointer.clear();
    // Outside the app's window (to its right, or below it): in the background, nothing is drawn there.
    settings = { ...DEFAULT_POINTER, mode: 'background' };
    const w = windowRect;
    const spots: [number, number][] = [[w.x + w.w + 30, w.y + 40], [w.x + 40, w.y + w.h + 30], [w.x - 60, w.y + 40], [w.x + 40, w.y - 60]];
    const spot = spots.find(([x, y]) => x > 0 && y > 40 && x + 30 < screen.w && y + 30 < screen.h - 60) ?? spots[0];
    const outside: [number, number, number, number] = [spot[0], spot[1], 30, 30];
    expect(await pointer.note({ shape: 'circle', pid: target.pid, app: target.app, from: { rect: outside }, seconds: 5 })).toEqual({ drawn: false, why: 'hidden' });
  }, 300_000);

  it('the Stop pill takes a click, without the focus, and says stop', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'background' };
    const stopped = new Promise<boolean>((resolve) => {
      const off = pointer.onStop(() => (off(), resolve(true)));
      setTimeout(() => resolve(false), 30_000);
    });
    // From nothing shown, so the pill is drawn afresh and says where it is.
    pointer.halt();
    await sleep(500);
    let rect: number[] = [];
    const stopShown = pointer.reply((r) => Array.isArray(r.stop), 30_000).then((r) => (rect = (r?.stop as number[]) ?? []));
    await showAndShoot({ kind: 'frame', rect: frame, pid: target.pid, app: target.app, label: 'Click' }, 'pointer-stop-pill-cursor', async () => {
      await stopShown;
      await sleep(300);
      shoot(save('pointer-stop-pill.png'));
    });
    expect(rect).toHaveLength(4);
    const pill = img(save('pointer-stop-pill.png'));
    const dark = countColour(pill, { x: rect[0] * scale, y: rect[1] * scale, w: rect[2] * scale, h: rect[3] * scale }, '#17191f', 24);
    console.log(`the Stop pill at ${JSON.stringify(rect)}: ${dark} dark pixels`);
    expect(dark).toBeGreaterThan(100);
    const frontBefore = frontPid();
    clickAt(Math.round(rect[0] + rect[2] - 30), Math.round(rect[1] + rect[3] / 2));
    expect(await stopped).toBe(true);
    await sleep(300);
    // The click on the pill took nothing from the app in front.
    const frontAfter = frontPid();
    console.log(`front app: pid ${frontBefore} before the click on Stop, ${frontAfter} after (overlay ${pointer.pid})`);
    expect(frontAfter).not.toBe(pointer.pid);
    expect(frontAfter).toBe(frontBefore);
  }, 300_000);

  /** FriedLiver's host code over the real helper (Mac) or UI Automation (Windows), with this overlay, in teach mode. */
  const teacher = () => new SystemControl({ home: os.homedir(), shotsBase: tmp, ...(MAC ? { uiHelper: helper } : {}), pointer, teach: () => true, teachPollMs: 300 });

  it('a reply card by the corner pill: dark, with the accent stripe, never over the control just pointed at, and a click puts it away without the focus', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'background' };
    const sys = teacher();
    let card: number[] = [];
    let said = '';
    const frontBefore = frontPid();
    shoot(save('say-before.png'));
    // Right after the cursor pointed at the control: the card must keep clear of it.
    await pointer.around({ kind: 'frame', rect: frame, pid: target.pid, app: target.app, label: 'Click' }, async () => {
      const shown = pointer.reply((r) => 'said' in r, 15_000).then((r) => (card = (r?.card as number[]) ?? []));
      said = await (await sys.prepare(parseCall('system_ui_say', { text: '**Layers** is under `Window ▸ Layers`.\nClick this card to close it.' }) as never)).run(signal);
      await shown;
      await sleep(400);
      shoot(save('say-card.png'));
    });
    console.log(`reply card at ${JSON.stringify(card)}: ${said}`);
    expect(said).toMatch(/^Shown on the screen for 12 seconds/);
    expect(card).toHaveLength(4);
    expect(overlaps(card, frame), 'the card is off the control').toBe(false);
    const shot = img(save('say-card.png'));
    const dark = countColour(shot, pixels(card), '#17191f', 24);
    const stripe = countColour(shot, pixels([card[0], card[1], 6, card[3]]), POINTER_ACCENT);
    const white = countColour(shot, pixels(card), '#ffffff', 40);
    console.log(`the card: ${dark} dark, ${stripe} accent (stripe), ${white} white (text) pixels`);
    expect(dark).toBeGreaterThan(500);
    expect(stripe).toBeGreaterThan(20);
    expect(white).toBeGreaterThan(40);
    const gone = pointer.reply((r) => r.event === 'dismissed', 15_000);
    clickAt(Math.round(card[0] + card[2] / 2), Math.round(card[1] + card[3] / 2));
    expect(await gone, 'a click puts it away').toMatchObject({ event: 'dismissed' });
    await sleep(400);
    shoot(save('say-card-gone.png'));
    // Where the card was looks as it did before it came.
    const before = img(save('say-before.png'));
    const after = img(save('say-card-gone.png'));
    const r0 = pixels(card);
    let same = 0;
    let all = 0;
    for (let y = Math.max(0, Math.floor(r0.y)); y < Math.min(after.height, r0.y + r0.h); y++) {
      for (let x = Math.max(0, Math.floor(r0.x)); x < Math.min(after.width, r0.x + r0.w); x++) {
        const a = before.px(x, y);
        const b = after.px(x, y);
        all++;
        if (Math.abs(a[0] - b[0]) <= 30 && Math.abs(a[1] - b[1]) <= 30 && Math.abs(a[2] - b[2]) <= 30) same++;
      }
    }
    console.log(`where the card was, after the click: ${same} of ${all} pixels as before it came`);
    expect(same / all, 'nothing left where the card was').toBeGreaterThan(0.9);
    const frontAfter = frontPid();
    console.log(`front app: pid ${frontBefore} before the card, ${frontAfter} after the click on it (overlay ${pointer.pid})`);
    expect(frontAfter).toBe(frontBefore);
  }, 300_000);

  it('teach mode: clicking is refused; a step glides the cursor there, circles it with a numbered note, and goes on when the person does it', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'pause' };
    const sys = teacher();
    let app = target.app;
    let id = areaId;
    let place = frame;
    let doIt: () => void = () => void execFileSync(helper, ['type', String(target.pid)], { input: ' +taught' });
    let charmap: ChildProcess | undefined;
    if (WIN) {
      // The person's app here is Character Map (a plain Win32 app); the test form, always on top, is closed first.
      child?.kill();
      child = undefined;
      charmap = nodeSpawn('charmap.exe', [], { stdio: 'ignore' });
      app = 'charmap';
      let outline = '';
      for (let i = 0; i < 60 && !/button "Select"/.test(outline); i++, await sleep(1000)) {
        try {
          outline = await (await sys.prepare({ tool: 'system_ui_read', app })).run(signal);
        } catch {
          // Not up yet.
        }
      }
      id = /#([\d.]+) button "Select"/.exec(outline)?.[1] ?? '';
      expect(id, outline).not.toBe('');
      const r = await spawnRunner('win')({ ...powershell(PS.uiDescribe, { pid: charmap.pid, id }), timeoutMs: 120_000 }, signal);
      place = (JSON.parse(r.stdout.trim().split('\n').pop()!) as { frame: [number, number, number, number] }).frame;
      expect(place, r.stdout).toHaveLength(4);
      doIt = () => clickAt(Math.round(place[0] + place[2] / 2), Math.round(place[1] + place[3] / 2));
    }
    try {
      // The host refuses to act in teach mode, before anything reaches the app.
      await expect(sys.prepare({ tool: 'system_ui_act', app, id, action: 'press' })).rejects.toThrow("Teach mode: show, don't do.");
      const step = await sys.prepare(parseCall('system_ui_annotate', { app, shape: 'circle', id, text: MAC ? 'Type here' : 'Click Select', step: 1, wait: 60 }) as never);
      const noted = pointer.reply((r) => 'noted' in r, 30_000);
      const running = step.run(signal);
      expect(await noted, 'the note was drawn').toMatchObject({ noted: expect.any(Number) });
      await sleep(600);
      shoot(save('teach-step.png'));
      const shot = img(save('teach-step.png'));
      const middle = [place[0] + place[2] / 2, place[1] + place[3] / 2];
      const cursor = countColour(shot, cursorAt(middle), POINTER_ACCENT);
      const circle = countColour(shot, band(place, 30), POINTER_ACCENT, 48, [cursorAt(middle, 4)]);
      console.log(`teach step: ${cursor} accent cursor pixels at the control's middle, ${circle} more around it (circle and note)`);
      expect(cursor).toBeGreaterThan(60);
      expect(circle).toBeGreaterThan(60);
      // The person does the step themselves; the lesson notices.
      doIt();
      const said = await running;
      console.log(`after the person's step: ${said.split('\n')[0]}`);
      expect(said).toMatch(/^Step 1 done: the person did it/);
      await sleep(500);
      shoot(save('teach-step-done.png'));
    } finally {
      charmap?.kill();
    }
    console.log(`Screenshots in ${OUT}`);
  }, 300_000);

  it('a reply card in the person\'s look: their background, text that reads on it, and a larger size', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'background' };
    pointer.halt();
    await sleep(300);
    const runs = [{ text: 'The answer, in the look you asked for.' }];
    const plain = pointer.reply((r) => 'said' in r, 15_000);
    expect((await pointer.say(runs, 30)).shown).toBe(true);
    const a = ((await plain)?.card as number[]) ?? [];
    pointer.halt();
    await sleep(300);
    const styled = pointer.reply((r) => 'said' in r, 15_000);
    // White text asked for on yellow, which would not read: the host sends black instead.
    expect((await pointer.say(runs, 30, { background: '#ffd60a', text: '#ffffff', size: 'x-large' })).shown).toBe(true);
    const b = ((await styled)?.card as number[]) ?? [];
    await sleep(400);
    shoot(save('say-styled.png'));
    console.log(`default card ${JSON.stringify(a)}, styled card ${JSON.stringify(b)}`);
    expect(b).toHaveLength(4);
    const shot = img(save('say-styled.png'));
    const yellow = countColour(shot, pixels(b), '#ffd60a', 30);
    const ink = countColour(shot, pixels(b), '#000000', 60);
    const white = countColour(shot, pixels(b), '#ffffff', 30);
    console.log(`the styled card: ${yellow} yellow, ${ink} black (text), ${white} white pixels`);
    expect(yellow, 'the person\'s background').toBeGreaterThan(500);
    expect(ink, 'text that reads on it (black, not the white asked for)').toBeGreaterThan(40);
    expect(b[3], 'larger text: a taller card').toBeGreaterThan(a[3]);
    pointer.halt();
  }, 120_000);

  it('a note clears with the × at its upper-left corner, shown while the pointer rests on it; the app in front stays in front', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'pause' };
    pointer.halt();
    await sleep(500);
    // Away from where the note will be, so the × is not up before the person points at it.
    moveTo(Math.max(5, Math.round(screen.w) - 40), Math.max(5, Math.round(screen.h) - 40));
    const frontBefore = frontPid();
    const drawn = await pointer.note({ shape: 'circle', pid: target.pid, app: target.app, from: { rect: frame }, text: 'Rest the pointer here, then click the ×', seconds: 120 });
    const noteId = pointer.lastNoteId;
    console.log('note:', JSON.stringify(drawn), noteId);
    expect(drawn.drawn, 'the note was drawn').toBe(true);
    await sleep(600);
    shoot(save('note-close-before.png'));
    const before = countColour(img(save('note-close-before.png')), band(frame, 30), POINTER_ACCENT);
    console.log(`accent pixels of the note around the control: ${before}`);
    expect(before).toBeGreaterThan(60);
    // The person rests the pointer on the note: its × shows at the note's upper-left corner.
    const closer = pointer.reply((r) => Array.isArray(r.closer) && r.id === noteId, 20_000);
    moveTo(Math.round(frame[0] + frame[2] / 2), Math.round(frame[1] + Math.min(frame[3] / 2, 40)));
    const c = await closer;
    console.log('the × showed:', JSON.stringify(c));
    expect(c?.closer, 'the × showed when the pointer rested on the note').toHaveLength(4);
    const x = c!.closer as number[];
    const cx = x[0] + x[2] / 2;
    const cy = x[1] + x[3] / 2;
    // At the note's upper-left: left of the control's left edge (the circle is outside it) and above its middle.
    expect(cx, 'the × is at the note\'s left').toBeLessThanOrEqual(frame[0] + 8);
    expect(cy, 'the × is at the note\'s top').toBeLessThanOrEqual(frame[1] + frame[3] / 2);
    await sleep(300);
    shoot(save('note-close-hover.png'));
    const shot = img(save('note-close-hover.png'));
    const dark = countColour(shot, pixels(x), '#17191f', 30);
    const white = countColour(shot, pixels(x), '#ffffff', 40);
    console.log(`the ×: ${dark} dark and ${white} white pixels`);
    expect(dark, 'the × is drawn (dark disc)').toBeGreaterThan(20);
    expect(white, 'the × is drawn (white cross and ring)').toBeGreaterThan(10);
    // A real click on it: the note goes, nothing else is clicked, and the app in front stays in front.
    const cleared = pointer.reply((r) => r.event === 'cleared', 20_000);
    clickAt(Math.round(cx), Math.round(cy));
    expect(await cleared, 'a click on the × cleared that note').toMatchObject({ event: 'cleared', id: noteId });
    await sleep(600);
    shoot(save('note-close-after.png'));
    const after = countColour(img(save('note-close-after.png')), band(frame, 30), POINTER_ACCENT);
    console.log(`accent pixels around the control after the click: ${after}`);
    expect(after, 'the note is gone').toBeLessThan(Math.max(30, before / 10));
    const frontAfter = frontPid();
    console.log(`front app: pid ${frontBefore} before, ${frontAfter} after the click on the × (overlay ${pointer.pid})`);
    expect(frontAfter).not.toBe(pointer.pid);
    expect(frontAfter).toBe(frontBefore);
  }, 300_000);

  it('after the person takes over, the resume pill says so and "Resuming…" when they stop; Keep paused takes a real click without the focus', async () => {
    settings = { ...DEFAULT_POINTER, mode: 'pause' };
    pointer.halt();
    await sleep(300);
    // FriedLiver's host code with this overlay; the person's input lines come from the test here (the real watcher's
    // own take-over and resume are in appControlTasks.test.ts).
    let feed: (line: string) => void = () => {};
    let resumed = '';
    const sys = new SystemControl({ home: os.homedir(), shotsBase: tmp, ...(MAC ? { uiHelper: helper } : {}), pointer, whileIWork: () => 'pause', autoResume: () => ({ mode: 'auto', quietMs: 2500 }), onResume: (m) => (resumed = m), watchInput: (line) => ((feed = line), () => {}) });
    await sys.idle(signal, 1);
    // 1. Taken over, then quiet: "Paused · resumes when you stop", then "Resuming…", then it resumes and the pill goes.
    const waiting = pointer.reply((r) => Array.isArray(r.resume) && r.state === 'waiting', 20_000);
    const resuming = pointer.reply((r) => Array.isArray(r.resume) && r.state === 'resuming', 30_000);
    feed('input');
    expect(sys.paused()).toMatch(/took over/);
    const w = await waiting;
    console.log('waiting:', JSON.stringify(w));
    expect(w?.resume, 'the pill showed while the person works').toHaveLength(4);
    await sleep(400);
    shoot(save('resume-waiting.png'));
    const pill = w!.resume as number[];
    const shot = img(save('resume-waiting.png'));
    const dark = countColour(shot, pixels(pill), '#17191f', 24);
    const accent = countColour(shot, pixels(pill), POINTER_ACCENT);
    console.log(`the resume pill: ${dark} dark, ${accent} accent (Keep paused) pixels`);
    expect(dark).toBeGreaterThan(100);
    expect(accent).toBeGreaterThan(40);
    const r = await resuming;
    console.log('resuming:', JSON.stringify(r));
    shoot(save('resume-resuming.png'));
    expect(await sys.resumed(signal), 'it resumed by itself').toBe(true);
    expect(sys.paused()).toBeUndefined();
    expect(resumed).toMatch(/^Resumed/);
    // 2. Taken over again: the person clicks Keep paused (a real click), without the focus; it stays paused.
    const again = pointer.reply((m) => Array.isArray(m.resume) && m.state === 'waiting', 20_000);
    const kept = pointer.reply((m) => m.event === 'keep', 30_000);
    feed('input');
    const p2 = (await again)!.resume as number[];
    const frontBefore = frontPid();
    const willResume = sys.resumed(signal);
    clickAt(Math.round(p2[0] + p2[2] - 40), Math.round(p2[1] + p2[3] / 2));
    expect(await kept, 'Keep paused took the click').toMatchObject({ event: 'keep' });
    expect(await willResume, 'it does not resume by itself').toBe(false);
    expect(sys.paused()).toMatch(/keep it paused/);
    expect(sys.resumesByItself()).toBe(false);
    await sleep(3500);
    expect(sys.paused(), 'still paused after the quiet time').toMatch(/keep it paused/);
    shoot(save('resume-kept.png'));
    const frontAfter = frontPid();
    console.log(`front app: pid ${frontBefore} before Keep paused, ${frontAfter} after (overlay ${pointer.pid})`);
    expect(frontAfter).not.toBe(pointer.pid);
    expect(frontAfter).toBe(frontBefore);
    sys.resume();
    await sys.dispose();
  }, 300_000);

  it.runIf(WIN)('on Windows is left out of whole-screen pictures by default (content protection, as the Companion)', async () => {
    // The steps above run with FRIEDLIVER_POINTER_CAPTURABLE=1 so their screenshots see it; this overlay is the shipped one.
    const shown = pointer;
    pointer = new PointerOverlay({ platform: 'win', settings: () => settings, timing: { readyMs: 60_000 }, log: (l) => console.log(l), env: { ...process.env, FRIEDLIVER_POINTER_CAPTURABLE: '' } });
    try {
      // "pause" draws whatever is over the form after the steps above (background hides the cursor over another app's
      // window); what is checked here is only that a screen picture leaves the drawn cursor out.
      settings = { ...DEFAULT_POINTER, mode: 'pause' };
      const reply = await showAndShoot({ kind: 'frame', rect: frame, pid: target.pid, app: target.app, label: 'Click' }, 'pointer-protected');
      console.log('shown with content protection:', JSON.stringify(reply));
      const tip = reply.tip as number[];
      expect(tip, `drawn (${JSON.stringify(reply)})`).toHaveLength(2);
      const near = countColour(img(save('pointer-protected.png')), cursorAt(tip), POINTER_ACCENT);
      console.log(`accent cursor pixels at the tip with content protection: ${near}`);
      expect(near).toBeLessThan(10);
    } finally {
      pointer.dispose();
      pointer = shown;
    }
  }, 120_000);
});