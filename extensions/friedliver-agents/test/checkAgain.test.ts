// The check again just before acting, made cheap (Prepared.again): the control or the keyboard focus is asked about
// again, and when the app answers exactly as it did for the card, with FriedLiver's own notes on the window unchanged,
// the card's own Prepared is acted on without looking the app up again. Anything else: prepared again in full.
// The helper is mocked here.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { plainWindow, weighs } from './letGo';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { EMPTY_STATE, reduce, type AppState } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import type { SystemCall } from '../src/bridge/protocol';

const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({ apps: [{ name: 'Notes', pid: 501, path: '/Applications/Notes.app' }], windows: [] });
const signal = new AbortController().signal;

function control(over: { alive?: boolean; app?: string } = {}) {
  const runs: Exec[] = [];
  const state = { name: 'Save', focus: 'Body', dialog: '', gone: false };
  const running = over.app ? RUNNING.replace(/Notes/g, over.app) : RUNNING;
  const sys = new SystemControl({
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    uiHelper: HELPER,
    alive: () => over.alive ?? true,
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file !== HELPER) return { code: 0, stdout: running, stderr: '' };
      const [cmd, , id] = e.args;
      const reply =
        cmd === 'describe' && id === '-'
          ? { role: 'text area', name: state.focus, dialog: state.dialog }
          : cmd === 'describe'
            ? { role: 'button', name: state.name, dialog: state.dialog, window: '00000000000000aa' }
            : cmd === 'focused'
              ? { role: 'text area', name: state.focus }
              : cmd === 'read' && weighs(e.args[4])
                ? plainWindow({ role: 'button', name: state.name })
              : cmd === 'read'
                ? { title: 'Notes', nodes: [{ id: '0', role: 'window', name: 'Notes' }] }
                : { ok: true };
      if (state.gone) return { code: 1, stdout: `${JSON.stringify({ trusted: true, error: 'window-gone' })}\n`, stderr: '' };
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...reply })}\n`, stderr: '' };
    },
  });
  const count = (what: (e: Exec) => boolean) => runs.filter(what).length;
  return {
    sys,
    state,
    runs,
    lookups: () => count((e) => e.file !== HELPER),
    asked: (cmd: string) => count((e) => e.file === HELPER && e.args[0] === cmd),
  };
}

const press: SystemCall = { tool: 'system_ui_act', app: 'Notes', id: '0.1', action: 'press' };

describe('the check again before acting, made cheap', () => {
  it('a click whose control reads the same: the card is acted on, the control asked about once more, the app not looked up again', async () => {
    const c = control();
    const p = await c.sys.prepare(press);
    expect([c.lookups(), c.asked('describe')]).toEqual([1, 1]);
    expect(await p.again!()).toBe(p);
    expect([c.lookups(), c.asked('describe')]).toEqual([1, 2]);
  });

  it('the control changed while the card was up: not the card (the caller prepares again in full)', async () => {
    const c = control();
    const p = await c.sys.prepare(press);
    c.state.name = 'Delete All';
    expect(await p.again!()).toBeUndefined();
    // A dialog's question that appeared around the same button counts too.
    const q = await c.sys.prepare(press);
    c.state.dialog = 'Delete everything?';
    expect(await q.again!()).toBeUndefined();
  });

  it("its window closed while the card was up: refused, not prepared again in the app's other window", async () => {
    for (const call of [press, { tool: 'system_ui_type', app: 'Notes', text: 'hello' } satisfies SystemCall]) {
      const c = control();
      const p = await c.sys.prepare(call);
      c.state.gone = true;
      await expect(p.again!()).rejects.toThrow(/closed or gone\. Nothing was done/);
    }
  });

  it('the app quit (its process is gone): not the card, and the helper is not asked', async () => {
    const c = control({ alive: false });
    const p = await c.sys.prepare(press);
    expect(await p.again!()).toBeUndefined();
    expect(c.asked('describe')).toBe(1);
  });

  it("FriedLiver's own notes on the window changed (it was read again meanwhile): not the card", async () => {
    const c = control();
    const p = await c.sys.prepare(press);
    await (await c.sys.prepare({ tool: 'system_ui_read', app: 'Notes' })).run(signal);
    expect(await p.again!()).toBeUndefined();
  });

  it('a vague button in a browser (the page around it is read too) has no cheap check', async () => {
    const c = control({ app: 'Safari' });
    c.state.name = 'Continue';
    const p = await c.sys.prepare({ tool: 'system_ui_act', app: 'Safari', id: '0.1', action: 'press' });
    expect(p.text).toMatch(/Continue/);
    expect(p.again).toBeUndefined();
  });

  it('typing: the same keyboard focus reuses the card; another focus does not; after select all it is prepared in full', async () => {
    const c = control();
    const type: SystemCall = { tool: 'system_ui_type', app: 'Notes', text: 'hello' };
    const p = await c.sys.prepare(type);
    expect(await p.again!()).toBe(p);
    expect([c.lookups(), c.asked('focused')]).toEqual([1, 2]);
    const q = await c.sys.prepare(type);
    c.state.focus = 'To';
    expect(await q.again!()).toBeUndefined();
    await (await c.sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+a' })).run(signal);
    expect((await c.sys.prepare(type)).again).toBeUndefined();
  });

  it('keys: a plain shortcut asks nothing again; Return asks what has the keyboard again', async () => {
    const c = control();
    const bold = await c.sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+b' });
    const helperRuns = c.runs.length;
    expect(await bold.again!()).toBe(bold);
    expect(c.runs.length).toBe(helperRuns);
    const enter = await c.sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'return' });
    expect(c.asked('describe')).toBe(1);
    expect(await enter.again!()).toBe(enter);
    expect(c.asked('describe')).toBe(2);
    c.state.dialog = 'Replace it?';
    expect(await enter.again!()).toBeUndefined();
  });
});

describe('through the approvals', () => {
  function bridgeOver(sys: SystemControl) {
    const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: 'Task', cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 };
    let state: AppState = reduce(reduce(EMPTY_STATE, { t: 'created', chat }), { t: 'items', chatId: chat.id, items: [{ kind: 'user', text: 'Press Save in Notes.', images: [] }] });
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
        settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
        prepare: (call) => (prepares++, sys.prepare(call)),
        paused: () => sys.paused(),
        resume: () => sys.resume(),
        audit: () => {},
        done: () => {},
      },
    };
    return { requests: new BridgeRequests(host), chat, prepares: () => prepares };
  }

  it('a click in Do it is checked again with one helper question, not a second full prepare', async () => {
    const c = control();
    const b = bridgeOver(c.sys);
    expect(await b.requests.call(b.chat.id, press, signal)).toMatch(/(?:^|\n\n)Done: Press button “Save”/);
    expect(b.prepares()).toBe(1);
    expect([c.lookups(), c.asked('describe'), c.asked('act')]).toEqual([1, 2, 1]);
  });

  it('when the control changed in that moment, it is prepared again in full and refused', async () => {
    const c = control();
    const b = bridgeOver(c.sys);
    // The control turns into another one between the card and the act.
    const describe = c.sys.prepare.bind(c.sys);
    let first = true;
    c.sys.prepare = async (call) => {
      const p = await describe(call);
      if (first) c.state.name = 'Delete All';
      first = false;
      return p;
    };
    await expect(b.requests.call(b.chat.id, press, signal)).rejects.toThrow(/changed after the user approved it/);
    expect(b.prepares()).toBe(2);
    expect(c.asked('act')).toBe(0);
  });
});
