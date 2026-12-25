// An app on Windows as FriedLiver's PowerShell calls tell of it, whose window a test changes as the app would. Nothing here
// runs a program, so it is the same on every host.
import os from 'node:os';
import { parseCall, type SystemCall } from '../../src/bridge/protocol';
import { PS_LOADER, SystemControl, type Exec, type ExecResult } from '../../src/host/system';
import type { Win } from './appWindow';

/** The script and the data of one call: a fixed loader on the command line, both on stdin. */
export function decodePs(e: Exec): { script: string; data: Record<string, unknown> } {
  const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  const json = (s: string) => JSON.parse(Buffer.from(s, 'base64').toString('utf8')) as Record<string, unknown>;
  if (command !== PS_LOADER) return { script: command, data: json(e.input!) };
  const [script, data] = e.input!.split('\n');
  return { script: Buffer.from(script, 'base64').toString('utf8'), data: json(data) };
}

const signal = new AbortController().signal;
/** An app whose window is `state.win`; `onDo` is told of every key and press, and may change it. */
export function winAppWith(win: Win, onDo: (what: string, state: { win: Win; did: string[] }) => void, app = 'notepad') {
  const state = { win, did: [] as string[] };
  const described = (id: unknown): object => {
    const n = state.win.nodes.find((x) => x.id === id);
    return n ? { role: n.role, name: n.name, secure: false, disabled: !!n.disabled, dialog: state.win.dialog ?? '', default: '' } : { error: 'gone' };
  };
  const answer = (call: string, data: Record<string, unknown>): object => {
    if (call === 'Read') return { title: state.win.title, window: '2002', windows: ['2002'], nodes: data.from && data.from !== '-' ? state.win.nodes.filter((n) => n.id === data.from) : state.win.nodes };
    if (call === 'Describe') return data.id === '-' ? { role: 'text area', name: '', secure: false, dialog: state.win.dialog ?? '' } : described(data.id);
    if (call === 'Act' || call === 'Keys') {
      const n = state.win.nodes.find((x) => x.id === data.id);
      if (call === 'Act' && !n) return { error: 'gone' };
      // A dialog's box for a file's name is filled with its kind (Save as type) in one: an action of its own on Windows.
      const sets = data.action === 'set' || data.action === 'savename';
      const what = call === 'Keys' ? `keys ${String(data.send)}` : `${sets ? 'set' : String(data.action)} ${n!.name}${sets ? ` = ${String(data.value)}` : ''}`;
      state.did.push(what);
      if (sets) state.win = { ...state.win, nodes: state.win.nodes.map((x) => (x === n ? { ...x, value: String(data.value) } : x)) };
      onDo(what, state);
    }
    return { ok: true };
  };
  const sys = new SystemControl({
    platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, home: 'C:\\Users\\me', shotsBase: os.tmpdir(), appDirs: [], uiSettleMs: 0, appControl: () => 'doit',
    run: async (e): Promise<ExecResult> => {
      const { script, data } = decodePs(e);
      const call = /\[FlUi\]::(\w+)\(/.exec(script)?.[1];
      const said = call ? { trusted: true, ...answer(call, data) } : [{ id: 602, name: app, title: state.win.title }];
      return { code: 0, stdout: `${JSON.stringify(said)}\r\n`, stderr: '' };
    },
  });
  const read = async () => (await sys.prepare({ tool: 'system_ui_read', app })).run(signal);
  const plan = async (steps: unknown[]) => {
    const p = await sys.prepare(parseCall('system_ui_plan', { app, steps }) as SystemCall);
    p.authorize?.('plan');
    return p.run(signal);
  };
  return { sys, state, read, plan };
}
