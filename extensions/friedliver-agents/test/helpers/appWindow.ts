// An app as the Linux helper tells of it, whose window a test changes as the app would (namedSteps.test.ts, saveSteps.test.ts).
import os from 'node:os';
import { expect } from 'vitest';
import { parseCall, type SystemCall } from '../../src/bridge/protocol';
import { SystemControl, type Exec, type ExecResult } from '../../src/host/system';
import type { UiNode } from '../../src/shared/system';

export interface Win { title: string; /** Its number, 50 unless a dialog has one of its own. */ window?: string; nodes: UiNode[]; dialog?: string; truncated?: boolean; menus?: UiNode[] }
const signal = new AbortController().signal;
/** An app whose window is `state.win`; `onDo` is told of every key and press, and may change it. */
export function appWith(win: Win, onDo: (what: string, state: { win: Win; did: string[] }) => void, app = 'Notes', mode: 'doit' | 'careful' = 'doit', home = '/nonexistent-home') {
  const state = { win, did: [] as string[] };
  const described = (id: string) => {
    const n = [...state.win.nodes, ...(state.win.menus ?? [])].find((x) => x.id === id);
    return n ? { trusted: true, role: n.role, name: n.name, secure: false, disabled: !!n.disabled, window: state.win.title, dialog: state.win.dialog ?? '', default: '' } : { trusted: true, error: 'gone' };
  };
  const answer = (e: Exec): object => {
    const [cmd, , ...rest] = e.args;
    const own = state.win.window ?? '50';
    if (e.env?.FL_UI_WINDOW && e.env.FL_UI_WINDOW !== own) return { error: 'window-gone' };
    if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: '/usr/bin/notes' }], windows: [{ id: 50, app, pid: 7, title: state.win.title }] };
    if (cmd === 'read') return { ...(state.win.truncated ? { truncated: true } : {}), title: state.win.title, window: own, windows: [own], nodes: rest[0] === '-' ? [...state.win.nodes, ...(rest[1] === '1' ? (state.win.menus ?? []).filter((n) => n.role !== 'menu item') : [])] : [...state.win.nodes, ...(state.win.menus ?? []).filter((n) => n.id.startsWith(`${rest[0]}.`))].filter((n) => n.id === rest[0] || n.role === 'menu item') };
    if (cmd === 'describe') return rest[0] === '-' ? { role: 'text area', name: '', secure: false, dialog: state.win.dialog ?? '' } : rest.length > 1 ? { many: Object.fromEntries(rest.map((id) => [id, described(id)])) } : described(rest[0]);
    if (cmd === 'act' || cmd === 'keys') {
      const now = cmd === 'act' ? described(rest[0]) : undefined;
      if (now && 'error' in now) return now;
      if (cmd === 'act' && e.env?.FL_UI_EXPECT && JSON.stringify(now) !== JSON.stringify(JSON.parse(e.env.FL_UI_EXPECT))) return { error: 'changed' };
      const what = cmd === 'keys' ? `keys ${rest.join(' ')}` : `${rest[1]} ${[...state.win.nodes, ...(state.win.menus ?? [])].find((n) => n.id === rest[0])!.name}${rest[1] === 'set' ? ` = ${e.input}` : ''}`;
      state.did.push(what);
      if (rest[1] === 'set') state.win = { ...state.win, nodes: state.win.nodes.map((n) => (n.id === rest[0] ? { ...n, value: e.input ?? '' } : n)) };
      onDo(what, state);
      return { ok: true, drew: true };
    }
    return { ok: true };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home, shotsBase: os.tmpdir(), appDirs: [], uiSettleMs: 0, uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', appControl: () => mode, processStart: () => '1', run: async (e): Promise<ExecResult> => ({ code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...answer(e) })}\n` }) });
  const read = async () => (await sys.prepare({ tool: 'system_ui_read', app })).run(signal);
  const plan = async (steps: unknown[]) => {
    const call = parseCall('system_ui_plan', { app, steps }) as SystemCall;
    expect(call, 'the steps are taken').toBeTruthy();
    const p = await sys.prepare(call);
    p.authorize?.('plan');
    return { p, call: call as Extract<SystemCall, { tool: 'system_ui_plan' }>, said: () => p.run(signal) };
  };
  return { sys, state, read, plan };
}
