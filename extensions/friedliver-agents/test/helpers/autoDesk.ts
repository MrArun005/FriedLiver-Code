// The labelled steps of the risk cases, and steps of a test's own, through the real acting layer and the real approvals, for a
// chat in any mode: which cards came, and how it ended (otherModes.test.ts, fullAuto.test.ts).
import os from 'node:os';
import type { BrowserCall, SystemCall } from '../../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../../src/host/bridgeRequests';
import { SystemControl, type Exec } from '../../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../../src/shared/model';
import { SYSTEM_TOOLS } from '../../src/shared/system';
import type { RiskCase } from '../riskCases';

export interface Node { id: string; role: string; name: string; value?: string; disabled?: boolean; focused?: boolean }
export interface Desk { app: string; title: string; nodes: Node[]; dialog?: string; default?: string; blind?: boolean; /** The helper says it left some of it out. */ truncated?: boolean; /** What the clipboard holds. */ clip?: string; before?: (cmd: string, d: Desk) => void }
export function control(d: Desk, did: string[] = []): SystemControl {
  const focus = () => d.nodes.find((n) => n.focused);
  const told = (n: Node | undefined) => (n ? { role: n.role, name: n.name, secure: false, disabled: !!n.disabled, dialog: d.dialog ?? '', default: d.default ?? '', window: d.title } : { error: 'gone' });
  const say = (e: Exec): object => {
    const [cmd, , id, how] = e.args;
    d.before?.(cmd, d);
    if (cmd === 'apps') return { apps: [{ name: d.app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app: d.app, title: d.title }] };
    if (cmd === 'read') return d.blind ? { error: 'noaccessibility' } : { title: d.title, ...(d.truncated ? { truncated: true } : {}), window: '1', windows: ['1'], nodes: d.nodes.filter((n) => id === '-' || n.id === id || n.id.startsWith(`${id}.`)) };
    if (cmd === 'describe') return id === '-' ? { ...told(focus()), ...(focus() ? {} : { error: undefined, role: '', name: '' }) } : told(d.nodes.find((n) => n.id === id));
    if (cmd === 'focused') return focus() ? { ...told(focus()), dialog: !!d.dialog } : { none: true };
    if (cmd === 'point') return d.blind ? { blind: true, window: 'w', width: 900, height: 900 } : { ...told(d.nodes.find((n) => /(^|\.)9$/.test(n.id))), id: d.nodes.find((n) => /(^|\.)9$/.test(n.id))?.id, window: 'w', width: 900, height: 900 };
    if (cmd === 'act') {
      const n = d.nodes.find((x) => x.id === id);
      if (!n) return { error: 'gone' };
      if (e.env?.FL_UI_EXPECT && JSON.stringify(told(n)) !== JSON.stringify({ ...JSON.parse(e.env.FL_UI_EXPECT), trusted: undefined })) return { error: 'changed' };
      did.push(`${how} ${n.name}`);
      if (how === 'set') n.value = e.input ?? '';
    } else if (/^(keys|type|pointer)$/.test(cmd)) did.push(cmd === 'type' ? 'type' : `${cmd} ${e.args.slice(2).join(' ')}`);
    return { ok: true, drew: true, window: 10, width: 900, height: 900 };
  };
  return new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', processStart: () => '1', run: async (e) => /xclip/.test(e.file) && e.args[0] === '-o' ? { code: 0, stderr: '', stdout: d.clip ?? '' } : ({ code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say(e) })}\n` }) });
}

export interface Mode { approval: 'ask' | 'edits' | 'full'; fullAutoAllowed: boolean; appControl: 'careful' | 'readonly' | 'doit'; handsFree?: boolean; /** The new words of Full auto were confirmed once. */ fullAutoConfirmed?: boolean }
export interface Asked { cards: BridgeItem[]; end: string; notices: string[]; history: { by: string; call: unknown; summary: string }[]; log: string[]; /** How often the new words of Full auto were offered. */ offers: number }
/** One chat in that mode, whose person answers each card with `answer`. */
export function chatIn(mode: Mode, sys: SystemControl, o: { answer?: 'allow' | 'deny'; said?: string; browser?: object } = {}) {
  let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', title: 'c', agent: 'claude', status: 'idle', approval: mode.approval, items: [], createdAt: 0, updatedAt: 0 } as never });
  state = reduce(state, { t: 'items', chatId: 'c', items: [{ kind: 'user', text: o.said ?? 'Do it' }], at: 1 } as never);
  let n = 0;
  const cards: BridgeItem[] = [];
  const history: Asked['history'] = [];
  const log: string[] = [];
  let offers = 0;
  const host = {
    get state() { return state; },
    policy: () => 'allow', id: (x: string) => `${x}-${++n}`, notify: () => {}, consultation: () => undefined, consult: async () => '', message: () => {}, cancel: async () => {},
    dispatch: (a: never) => { state = reduce(state, a); },
    system: {
      settings: () => ({ enabled: true, tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])), secondCheck: 'rules', appControl: mode.appControl, fullAutoAllowed: mode.fullAutoAllowed, ...(mode.handsFree ? { handsFree: true } : {}), ...(mode.fullAutoConfirmed ? { fullAutoConfirmed: true } : {}) }),
      prepare: (c: SystemCall, own?: string) => sys.prepare(c, own), clipboardIsOurs: () => sys.clipboardIsOurs(), copying: () => sys.copying(), offerFullAuto: () => void offers++, audit: (l: string) => void log.push(l), done: () => {}, record: (r: Asked['history'][number]) => void history.push(r),
      ...('onFullAuto' in sys ? { hide: (x: string) => (sys as unknown as { hide?(t: string): string }).hide?.(x) ?? x, onFullAuto: (run: never, still: never) => (sys as unknown as { onFullAuto(r: never, s: never): Promise<never> }).onFullAuto(run, still) } : {}),
    },
    ...o.browser,
  };
  const requests = new BridgeRequests(host as unknown as ToolHost);
  const setApproval = (a: Mode['approval']) => void (state = { ...state, chats: state.chats.map((c) => ({ ...c, approval: a })) });
  const call = async (c: SystemCall | BrowserCall): Promise<Asked> => {
    const was = cards.length;
    const timer = setInterval(() => {
      for (const i of state.chats[0].items) if (i.kind === 'bridge' && i.state === 'awaiting' && !cards.some((k) => k.requestId === i.requestId)) { cards.push(i); requests.answer(i.requestId, o.answer ?? 'deny', true); }
    }, 0);
    const end = await requests.call('c', c, new AbortController().signal).then((t) => `done: ${t}`, (e: Error) => e.message).finally(() => clearInterval(timer));
    return { cards: cards.slice(was), end, notices: state.chats[0].items.flatMap((i) => (i.kind === 'notice' ? [i.text] : [])), history, log, offers };
  };
  const say = (text: string) => void (state = reduce(state, { t: 'items', chatId: 'c', items: [{ kind: 'user', text }], at: 2 } as never));
  return { call, requests, setApproval, say };
}

/** A labelled case as a window, and the step it is about. */
export function caseDesk(c: RiskCase, effect?: string): { desk: Desk; call: SystemCall } {
  const app = c.app ?? 'Google Chrome';
  const title = c.title ?? 'Page';
  const id = '0.1.0.90';
  const nodes: Node[] = [
    { id: '0', role: 'window', name: title }, { id: '0.1', role: app === 'Google Chrome' ? 'web page' : 'group', name: title }, { id: '0.1.0', role: 'form', name: '' },
    ...(c.near ?? []).map(([role, name, value], i) => ({ id: `0.1.0.${i}`, role, name, ...(value ? { value } : {}) })),
    { id, role: c.role, name: c.name, ...(c.how === 'return' ? { focused: true, value: c.value ?? 'Ana' } : {}) },
  ];
  const said = effect ? { effect } : {};
  const call = (c.how === 'return' ? { tool: 'system_ui_keys', app, keys: 'return', ...said } : c.how === 'set_value' ? { tool: 'system_ui_act', app, id, action: 'set_value', value: c.value ?? 'x', ...said } : { tool: 'system_ui_act', app, id, action: c.how === 'select' ? 'select' : 'press', ...said }) as SystemCall;
  return { desk: { app, title, nodes }, call };
}
