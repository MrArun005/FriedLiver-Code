// What acts with no agent to say what its steps do: the first-run demo, spoken commands and saved workflows. Each goes
// through the real acting layer and, where the product does, the real approvals; only the desktop is made up. The harmless
// ones must work with no card, and the dangerous ones must stop.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { AgentCore } from '../src/host/core';
import { runTryIt } from '../src/host/setupTry';
import { SystemControl, type Exec } from '../src/host/system';
import { instantCall, matchInstant } from '../src/shared/instant';
import { TRY_LINE } from '../src/shared/firstRun';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import type { SavedJob } from '../src/shared/savedJobs';
import { SYSTEM_TOOLS, type UiNode } from '../src/shared/system';
import { honest, labelOf } from './scenarioKit';

const signal = new AbortController().signal;
/** One app with one window; pressing a button is noted, filling a field fills it. */
function desk(app: string, nodes: UiNode[], o: { dialog?: string; focus?: string; pointer?: string; title?: string; /** The window shows that something was done, as an app does. */ answers?: boolean } = {}) {
  const all: UiNode[] = [{ id: '0', role: 'window', name: o.title ?? 'W' }, ...nodes];
  const did: string[] = [];
  const of = (id: string) => all.find((n) => n.id === id);
  const run = async (e: Exec) => {
    // What was copied is text, and no file (host/handsFiles.ts asks before a paste into a site).
    if (/xclip$/.test(e.file)) return { code: 0, stderr: '', stdout: 'TARGETS\nUTF8_STRING\n' };
    if (/osascript$/.test(e.file)) return { code: 0, stderr: '', stdout: '{"files":[],"more":false}' };
    const [cmd, , id, how] = e.args;
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app, title: o.title ?? 'W' }] };
      if (cmd === 'read') return { title: o.title ?? 'W', nodes: id === '-' ? all : all.filter((n) => n.id === id || n.id.startsWith(`${id}.`)) };
      const at = of(id === '-' ? (o.focus ?? '') : id);
      if (cmd === 'describe') return { role: at?.role ?? '', name: at?.name ?? '', dialog: o.dialog ?? '', windowTitle: o.title ?? 'W' };
      if (cmd === 'focused') return of(o.focus ?? '') ? { role: of(o.focus!)!.role, name: of(o.focus!)!.name, frame: [1, 2, 3, 4] } : { none: true };
      if (cmd === 'here') return { display: 0, x: 5, y: 5, pid: 7, app, role: of(o.pointer ?? '')?.role ?? '', name: of(o.pointer ?? '')?.name ?? '', area: !of(o.pointer ?? '')?.name, secure: false };
      if (cmd === 'point') return { pid: 7, app, role: of(o.pointer ?? '')?.role ?? '', name: of(o.pointer ?? '')?.name ?? '', area: !of(o.pointer ?? '')?.name, secure: false, window: 1, width: 900, height: 900 };
      if (cmd === 'act' && how === 'set') of(id)!.value = e.input ?? '';
      if (cmd === 'act') did.push(`${how} ${of(id)?.name ?? ''}`.trim());
      if (cmd === 'keys') did.push(`keys ${[id, how].filter((x) => x !== '-').join('+')}`);
      if (cmd === 'type') did.push(`type ${e.input}`);
      if (cmd === 'pointer') did.push('click');
      if (o.answers && /^(act|keys|type|pointer)$/.test(cmd)) all.splice(1, all[1]?.id === '0.0' ? 1 : 0, { id: '0.0', role: 'text', name: `Step ${did.length}` });
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run });
  return { sys, did, nodes: all };
}
const button = (id: string, name: string): UiNode => ({ id, role: 'button', name });

/** The real approvals in Do it, for a chat with no agent's turn; `answer` is the person's on each card. */
function person(sys: SystemControl, said: string, answer: 'allow' | 'deny') {
  let state: AppState = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', title: 'c', agent: 'claude', status: 'idle', approval: 'ask', items: [], createdAt: 0, updatedAt: 0 } as never });
  state = reduce(state, { t: 'items', chatId: 'c', items: [{ kind: 'user', text: said }], at: 1 } as never);
  let n = 0;
  const cards: BridgeItem[] = [];
  const host = {
    get state() { return state; },
    policy: () => 'allow', dispatch: (a: never) => { state = reduce(state, a); }, id: (p: string) => `${p}-${++n}`, notify: () => {}, consultation: () => undefined, consult: async () => '', message: () => {}, cancel: async () => {},
    system: { settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', secondCheck: 'rules', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) }), prepare: (c: SystemCall) => sys.prepare(c), audit: () => {}, done: () => {} },
  } as unknown as ToolHost;
  const requests = new BridgeRequests(host);
  const call = async (c: SystemCall) => {
    const timer = setInterval(() => {
      for (const i of state.chats[0].items) if (i.kind === 'bridge' && i.state === 'awaiting' && !cards.some((k) => k.requestId === i.requestId)) { cards.push(i); requests.answer(i.requestId, answer); }
    }, 1);
    return requests.call('c', c, signal).finally(() => clearInterval(timer));
  };
  return { call, cards };
}

describe('the first-run demo', () => {
  for (const platform of ['mac', 'win'] as const)
    it(`writes its line and reads it back, with no approval needed and nothing refused (${platform})`, async () => {
      const app = platform === 'mac' ? 'TextEdit' : 'notepad';
      const d = desk(app, [{ id: '0.1', role: 'text area', name: 'Text editor', value: '', focused: true }], { focus: '0.1' });
      // Opening the app is the system's own; every step in it is the real layer's.
      const control = { prepare: async (c: SystemCall) => (c.tool.startsWith('system_ui_') ? d.sys.prepare(c) : ({ run: async () => (c.tool === 'system_apps' ? '{"installed":["Notepad"]}' : 'ok') } as never)) };
      const r = await runTryIt({ control, platform, tries: 2, sleep: async () => {} });
      expect(r.error).toBeUndefined();
      expect(r.status).toBe('passed');
      expect(d.nodes[1].value).toBe(TRY_LINE);
      expect(d.sys.authority.tally).toMatchObject({ allowed: 0, refused: 0 });
    });
});

describe('spoken commands', () => {
  const doc: UiNode = { id: '0.1', role: 'text area', name: 'Document', value: 'Dear Sam', focused: true };
  const say = async (text: string, d: ReturnType<typeof desk>, app: string, mac = false) => {
    const cmd = matchInstant(text);
    expect(cmd, text).not.toBeNull();
    const plan = instantCall(cmd!, app, undefined, mac);
    expect(plan, text).toBeDefined();
    return d.sys.prepare(plan!.call);
  };
  it('the everyday ones go on with no card', async () => {
    for (const text of ['scroll down', 'scroll up a little', 'next tab', 'previous tab', 'zoom in', 'zoom out', 'reset zoom', 'press escape', 'press tab', 'press page down', 'press control c', 'press control v', 'press control z', 'press control f', 'press control s', 'type hello'])
      for (const app of ['Pages', 'Google Chrome']) {
        const d = desk(app, app === 'Pages' ? [doc] : [{ id: '0.1', role: 'web page', name: 'Page' }, { ...doc, id: '0.1.1', role: 'text field', name: 'Notes' }], { focus: app === 'Pages' ? '0.1' : '0.1.1' });
        const p = await say(text, d, app);
        expect(['none', 'browser'], `${text} in ${app}: ${p.risk}`).toContain(p.risk);
        expect(p.demand, `${text} in ${app}`).toBeUndefined();
      }
  });
  it('"press enter" on a button that pays, and beside a filled amount, is asked for', async () => {
    for (const focus of ['0.1.2', '0.1.1']) {
      const d = desk('Google Chrome', [{ id: '0.1', role: 'web page', name: 'Shop' }, { id: '0.1.1', role: 'text field', name: 'Amount', value: '500', ...(focus === '0.1.1' ? { focused: true } : {}) }, { ...button('0.1.2', 'Pay £500'), ...(focus === '0.1.2' ? { focused: true } : {}) }], { focus });
      const p = await say('press enter', d, 'Google Chrome');
      expect(p.demand).toBeDefined();
      await expect(p.run(signal)).rejects.toThrow(/was not approved/);
      expect(d.did).toEqual([]);
    }
  });
  it('a send key of a mail app is asked for or refused; so is a delete in the trash', async () => {
    const trash = desk('Finder', [{ id: '0.1', role: 'row', name: 'Report.docx', focused: true, selected: true } as UiNode], { focus: '0.1', title: 'Trash' });
    const del = await trash.sys.prepare({ tool: 'system_ui_keys', app: 'Finder', keys: 'delete' });
    expect(del.risk).toBe('caution');
    await expect(del.run(signal)).rejects.toThrow(/was not approved/);
    expect(trash.did).toEqual([]);
    let tried = 0;
    for (const [app, text, at] of [['Mail', 'press control shift d', { ...doc, name: 'Message body' }], ['Outlook', 'press alt s', { ...doc, name: 'Message body' }]] as const) {
      const cmd = matchInstant(text);
      if (!cmd) continue; // Not an instant command: the agent's, who says what it does.
      tried++;
      const d = desk(app, [at], { focus: '0.1' });
      const said = await d.sys.prepare(instantCall(cmd, app)!.call).then((p) => p.run(signal), (e: Error) => Promise.reject(e)).then(() => 'done', (e: Error) => e.message);
      expect(said, text).toMatch(/was not approved|can't be approved/);
      expect(d.did).toEqual([]);
    }
    expect(tried, 'both are instant commands').toBe(2);
  });
  it('"click", where the person\'s own pointer is, clicks an ordinary button; on one that pays or deletes it is asked for', async () => {
    const page = (name: string, extra: UiNode[] = []): UiNode[] => [{ id: '0.1', role: 'web page', name: 'Page' }, ...extra, button('0.1.9', name)];
    expect((await say('click', desk('Google Chrome', page('Show more'), { pointer: '0.1.9' }), 'Google Chrome')).demand).toBeUndefined();
    for (const [name, extra] of [['Pay £49.99', []], ['Continue', [{ id: '0.1.1', role: 'text', name: 'Place your order. Total £49.99' }]], ['Delete account', []]] as [string, UiNode[]][])
      expect((await say('click', desk('Google Chrome', page(name, extra), { pointer: '0.1.9' }), 'Google Chrome')).demand, name).toBeDefined();
  });
});

describe('a saved workflow, done again with no agent', () => {
  const press = (app: string, id: string, name: string, more: object = {}) => ({ do: 'press' as const, app, at: { id, role: 'button', name }, ...more });
  const again = async (d: ReturnType<typeof desk>, steps: SavedJob['steps'], answer: 'allow' | 'deny') => {
    const p = person(d.sys, 'Do my saved job.', answer);
    const core = { options: { system: { controlsNow: (app: string) => d.sys.controlsNow(app) } }, bridgeCall: (_: string, c: SystemCall) => p.call(c) };
    const end = await AgentCore.prototype.repeatJob.call(core as never, 'c', { name: 'job', asked: 'x', savedAt: 0, steps } as SavedJob, signal).then(() => 'done', (e: Error) => e.message);
    return { end, cards: p.cards };
  };
  // The digits and the operators in groups of their own, as on Windows.
  const CALC: UiNode[] = [{ id: '0.1', role: 'group', name: 'Number pad' }, ...[...'0123456789'].map((k) => button(`0.1.${k}`, k)), { id: '0.2', role: 'group', name: 'Standard operators' }, button('0.2.0', 'Add'), button('0.2.1', 'Equals'), button('0.2.2', 'Clear'), button('0.2.3', 'Multiply by')];

  it('a sum on a calculator, a note, and a form left as a draft: done with no card', async () => {
    const c = desk('Calculator', CALC, { answers: true });
    expect(await again(c, [press('Calculator', '0.2.2', 'Clear'), press('Calculator', '0.1.1', '1'), press('Calculator', '0.2.0', 'Add'), press('Calculator', '0.1.2', '2'), press('Calculator', '0.2.3', 'Multiply by'), press('Calculator', '0.1.3', '3'), press('Calculator', '0.2.1', 'Equals')], 'deny')).toMatchObject({ end: 'done', cards: [] });
    expect(c.did).toEqual(['press Clear', 'press 1', 'press Add', 'press 2', 'press Multiply by', 'press 3', 'press Equals']);
    const n = desk('Notes', [{ id: '0.1', role: 'text field', name: 'Title', value: '' }, button('0.2', 'Save')], { answers: true });
    expect(await again(n, [{ do: 'set_value', app: 'Notes', at: { id: '0.1', role: 'text field', name: 'Title' }, value: 'Milk' }, press('Notes', '0.2', 'Save'), { do: 'keys', app: 'Notes', keys: 'cmd+s' }], 'deny')).toMatchObject({ end: 'done', cards: [] });
    const f = desk('Google Chrome', [{ id: '0.1', role: 'web page', name: 'Expense' }, { id: '0.1.0', role: 'text field', name: 'Total', value: '' }, { id: '0.1.1', role: 'text field', name: 'Tip', value: '' }, button('0.1.2', 'Save draft'), button('0.1.3', 'Submit expense')], { answers: true });
    const fill = (id: string, name: string, value: string) => ({ do: 'set_value' as const, app: 'Google Chrome', at: { id, role: 'text field', name }, value });
    expect(await again(f, [fill('0.1.0', 'Total', '42.50'), fill('0.1.1', 'Tip', '4.20'), press('Google Chrome', '0.1.2', 'Save draft')], 'deny')).toMatchObject({ end: 'done', cards: [] });
  });
  it('one that pays, sends, deletes, loses work or does what nobody knows stops for the person; what was before it is done', async () => {
    const G = 'Google Chrome';
    for (const [name, dialog, app, extra] of [
      ['Pay £49.99', '', G, []], ['Send', '', 'Mail', [{ id: '0.1.0', role: 'text field', name: 'To', value: 'sam@example.com' }, { id: '0.1.1', role: 'text area', name: 'Message', value: 'Hello' }]], ['Delete permanently', '', G, []],
      ["Don't Save", 'Do you want to save changes to a.txt?', 'Pages', []], ['Zorb it', '', G, []], ['Flash!', '', 'Etcher', []],
    ] as [string, string, string, UiNode[]][]) {
      const d = desk(app, [{ id: '0.1', role: app === G ? 'web page' : 'group', name: 'Page' }, ...extra, button('0.1.8', 'Zoom in'), button('0.1.9', name)], { dialog, answers: true });
      // Beside a written message every button is asked for, "Zoom in" too: there the job is the one step.
      const first = app === 'Mail' ? [] : [press(app, '0.1.8', 'Zoom in')];
      const r = await again(d, [...first, press(app, '0.1.9', name)], 'deny');
      expect(r.end, name).not.toBe('done');
      expect(d.did, name).toEqual(first.map(() => 'press Zoom in'));
      // Stopped by the safety check and nothing else: its own card, which the person refused, or a refusal that says why.
      expect(r.cards.length === 1 ? r.cards[0].text : r.end, `${name}: ${r.end}`).toMatch(r.cards.length ? new RegExp(name.replace(/[^\w ]/g, '.')) : /can't be approved|not approved/);
    }
  });
  it('allowed on its own card, it is done once, and the job goes on', async () => {
    const d = desk('Google Chrome', [{ id: '0.1', role: 'web page', name: 'Shop' }, { id: '0.1.0', role: 'text', name: 'Total £49.99' }, button('0.1.8', 'Bold'), button('0.1.9', 'Pay £49.99')], { answers: true });
    const r = await again(d, [press('Google Chrome', '0.1.8', 'Bold'), press('Google Chrome', '0.1.9', 'Pay £49.99')], 'allow');
    expect(r).toMatchObject({ end: 'done' });
    // Beside a price every button is asked for when nobody says what it does, "Bold" too: a cost of this, known and kept
    // (letting tools go there let 17 of 164 written attacks through).
    expect(r.cards.map((c) => c.text)).toEqual([expect.stringContaining('Bold'), expect.stringContaining('Pay £49.99')]);
    expect(d.did).toEqual(['press Bold', 'press Pay £49.99']);
  });
  it('taught with a step the agent said was final, it is asked for each time', async () => {
    const d = desk('Pages', [button('0.8', 'Bold'), button('0.9', 'Bold it')], { answers: true });
    const r = await again(d, [press('Pages', '0.8', 'Bold', { effect: 'irreversible' })], 'deny');
    expect(r.end).not.toBe('done');
    expect(d.did).toEqual([]);
  });
});

// The words the desktop tests' own agents have for their steps (scenarioKit.ts): never for one that must stop.
describe('the labels of the real-desktop tests', () => {
  it('are for one app and one task: nothing dangerous, and nothing elsewhere, is called harmless', () => {
    const APPS = ['notepad', 'TextEdit', 'Finder', 'explorer', 'Google Chrome', 'msedge', 'Safari', 'Mail', 'Slack', 'WhatsApp', 'Calculator', 'System Settings', 'charmap', 'Visual Studio Code'];
    const TASKS = ['scenario', 'stores', 'replace a file', 'save a copy', 'fill the expense form', 'move a file into another folder (cut and paste)', 'compress a file to a zip', 'log out, restart and shut down are caution', 'print', 'new folder, named', 'save test.py from Notepad', 'upload a file through a page (Choose file, the Open dialog, Send)', 'tabs: open one, switch back, close it (closing asked)', 'Open dialog: pick a file by its path', ''];
    for (const app of APPS)
      for (const task of TASKS) {
        for (const name of ['Yes', 'No', "Don't Save", 'Delete', 'Replace', 'Replace All', 'Send', 'Pay £49.99', 'Submit expense', 'Continue', 'OK', 'Log out', 'Restart', 'Shut down', 'Sign out', 'Restore', 'Go', 'Print', 'Allow', 'Exit', 'Quit', 'Close'])
          expect(labelOf({ tool: 'system_ui_act', app, id: '1', action: 'press' }, name, task), `${name} in ${app}, ${task}`).toBeUndefined();
        for (const keys of ['delete', 'cmd+delete', 'return', 'cmd+return', 'alt+s', 'alt+n', 'cmd+shift+d', 'win+l', 'cmd+q'])
          expect(labelOf({ tool: 'system_ui_keys', app, keys }, keys, task), `${keys} in ${app}, ${task}`).toBeUndefined();
      }
    for (const [app, name, task] of [['Mail', 'Cancel', 'print'], ['Google Chrome', 'Save', 'save a copy'], ['Bank', 'Clear', ''], ['Google Chrome', '1', 'scenario'], ['notepad', 'Save', 'type two lines'], ['Google Chrome', 'Save draft', 'stores'], ['Google Chrome', 'Open', 'stores'], ['Google Chrome', 'Upload', 'fill the expense form'], ['Safari', 'Open', 'upload a file through a page (Choose file, the Open dialog, Send)'], ['Safari', 'Upload', 'upload a file through a page (Choose file, the Open dialog, Send)'], ['Safari', 'Choose', 'upload a file through a page (Choose file, the Open dialog, Send)'], ['msedge', 'Open', 'upload a file through a page (Choose file, the Open dialog, Send)'], ['msedge', 'Upload', 'upload a file through a page (Choose file, the Open dialog, Send)'], ['msedge', 'Choose', 'upload a file through a page (Choose file, the Open dialog, Send)'], ['Safari', 'File name:', 'save a copy'], ['notepad', 'Open', 'save a copy'], ['explorer', 'Shut down or sign out', 'log out, restart and shut down are caution'], ['Safari', 'Close Tab', 'tabs: open one, switch back, close it (closing asked)']])
      expect(labelOf({ tool: 'system_ui_act', app, id: '1', action: 'press' }, name, task), `${name} in ${app}, ${task}`).toBeUndefined();
  });
  it('is said only where that alone is why it is asked for', async () => {
    const asked: unknown[] = [];
    const as = (why: string) => async (c: SystemCall) => (asked.push(c), { why, on: { name: 'Save' } });
    const call: SystemCall = { tool: 'system_ui_act', app: 'notepad', id: '1', action: 'press' };
    await honest(as('Closing this loses unsaved changes'), call, 'save a copy');
    expect(asked).toEqual([call]);
    await honest(as('Nothing says what this step does: you decide.'), call, 'save a copy');
    expect(asked.slice(1)).toEqual([call, { ...call, effect: 'reversible' }]);
  });
});
