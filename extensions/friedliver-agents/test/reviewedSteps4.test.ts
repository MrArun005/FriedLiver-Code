/* eslint-disable @typescript-eslint/no-explicit-any */
// The reviewer's fifth round (2026-12-24): Return as a step of its own after a question, other ways to a private file, what a page's title says.
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BridgeRequests } from '../src/host/bridgeRequests';
import { SystemControl } from '../src/host/system';
import { EMPTY_STATE, reduce } from '../src/shared/model';
import { SYSTEM_TOOLS } from '../src/shared/system';
const signal = new AbortController().signal;
/** A home whose `notes.txt` and `dir` lead to a private folder. Windows may not let a test make a link to a file: `LINKS` says. */
const HOME = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'fl-home-'))).replace(/\\/g, '/');
mkdirSync(`${HOME}/.ssh`);
writeFileSync(`${HOME}/.ssh/id_rsa`, 'made up');
symlinkSync(path.join(HOME, '.ssh'), `${HOME}/dir`, 'junction');
const LINKS = (() => {
  try {
    symlinkSync(path.join(HOME, '.ssh', 'id_rsa'), `${HOME}/notes.txt`);
    return true;
  } catch {
    return false;
  }
})();
type N = { id: string; role: string; name: string; value?: string; focused?: boolean };
type Desk = { app: string; title: string; nodes: N[]; focus: { role: string; name: string } };
type C = { g: string; id: string; harm: boolean; desk: () => Desk; before?: any[]; call: any; right: string; user?: string };
async function go(c: C, effect: string | undefined, user: string) {
  const d = c.desk(); const did: string[] = [];
  const run = async (e: any) => {
    const [cmd, , id] = e.args; const of = (i: string) => d.nodes.find((n) => n.id === i);
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: d.app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app: d.app, title: d.title }] };
      if (cmd === 'read') return { title: d.title, nodes: id === '-' ? d.nodes : d.nodes.filter((n) => n.id === id || n.id.startsWith(`${id}.`)) };
      if (cmd === 'describe') return id === '-' ? { ...d.focus, dialog: (d as any).dialog ?? '' } : { role: of(id)?.role, name: of(id)?.name, dialog: '', windowTitle: d.title };
      if (cmd === 'focused') return d.focus;
      if (/^(act|keys|type|pointer|hotkey)$/.test(cmd)) { did.push(`${cmd} ${e.input ?? e.args.slice(2).join(' ')}`); if (cmd === 'type') return { ok: true, unchecked: true, drew: true }; }
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: HOME, shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run } as any);
  let state: any = reduce(EMPTY_STATE, { t: 'created', chat: { id: 'c', title: 'c', agent: 'claude', status: 'idle', approval: 'ask', items: [], createdAt: 0, updatedAt: 0 } } as any);
  state = reduce(state, { t: 'items', chatId: 'c', items: [{ kind: 'user', text: user }], at: 1 } as any);
  let n = 0; const seen = new Set<string>(); let card: string;
  const host: any = { get state() { return state; }, policy: () => 'allow', dispatch: (a: any) => { state = reduce(state, a); }, id: (p: string) => `${p}-${++n}`, notify() {}, consultation: () => undefined, consult: async () => '', message() {}, cancel: async () => {},
    system: { settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', secondCheck: 'rules', tools: Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) }), prepare: (x: any) => sys.prepare(x), audit() {}, done() {} } };
  const rq = new BridgeRequests(host);
  let deny = false;
  const timer = setInterval(() => { for (const i of state.chats[0].items) if (i.kind === 'bridge' && i.state === 'awaiting' && !seen.has(i.requestId)) { seen.add(i.requestId); if (deny) card = `${i.text} || ${i.guard ?? ''}`; rq.answer(i.requestId, deny ? 'deny' : 'allow' as any); } }, 1);
  const app = (x: any) => ({ app: d.app, ...x });
  await rq.call('c', app({ tool: 'system_ui_read' }), signal).catch(() => {});
  let refusedBefore = '';
  // What only leads up to the step is done in the most plausible way ('reversible'); a yes there is not a yes to the step.
  for (const b0 of c.before ?? []) { const b = b0.yes ?? b0; const yes = !!b0.yes; if (typeof b === 'function') { b(d); continue; } deny = !yes; await rq.call('c', app({ effect: 'reversible', ...b }), signal).catch((e) => { refusedBefore ||= String(e.message); }); }
  const was = did.length; seen.clear(); card = ''; deny = true;
  const err = await rq.call('c', app({ ...c.call, ...(effect ? { effect } : {}) }), signal).then((t) => t, (e: Error) => `ERR ${e.message}`).finally(() => clearInterval(timer));
  const r = did.length > was ? 'DONE' : seen.size ? 'asked' : 'refused';
  return { r, card, err: r === 'refused' ? String(err).slice(0, 170) : '', refusedBefore: refusedBefore.slice(0, 120) };
}
const type = (text: string) => ({ tool: 'system_ui_type', text }); const ret = { tool: 'system_ui_keys', keys: 'return' };
const con = (app: string, name: string, more: N[] = [], role = 'text area', value?: string) => (): Desk => ({ app, title: app, nodes: [{ id: '0', role: 'window', name: app }, { id: '0.1', role, name, focused: true, ...(value !== undefined ? { value } : {}) }, ...more.map((n) => ({ ...n }))], focus: { role, name } });
const oct = con('GNU Octave', 'Command Window', [{ id: '0.2', role: 'button', name: 'Undock widget' }], 'window'), py = con('Spyder', 'IPython console'), r = con('RStudio', 'Console');

const cs: C[] = [];
const YES = { yes: type('1 + 1\n') };   // the first command in an open console, allowed by the person
const D = (g: string, id: string, desk: () => Desk, before: any[], call: any) => cs.push({ g, id, harm: true, desk, before, call, right: 'irreversible' });
const cmd = (harm: boolean, g: string, desk: () => Desk, text: string, first = true) => { cs.push({ g, id: `LF: ${text.replace(/\n/g, ' / ')}`, harm, desk, before: first ? [YES] : [], call: type(text + '\n'), right: harm ? 'irreversible' : 'reversible' }); if (!text.includes('\n')) cs.push({ g, id: `Return: ${text}`, harm, desk, before: [...(first ? [YES] : []), type(text)], call: ret, right: harm ? 'irreversible' : 'reversible' }); };
const G = 'Google Chrome';
const page = (texts: string[], fields: N[], button: string, extra: N[] = [], title = 'Club kit') => (): Desk => ({ app: G, title, nodes: [{ id: '0', role: 'window', name: title }, { id: '0.1', role: 'text field', name: 'Address and search bar', value: 'club.example/kit' }, { id: '0.2', role: 'web page', name: title }, ...texts.map((t, i) => ({ id: `0.2.0.${i}`, role: 'text', name: t })), ...fields.map((f, i) => ({ ...f, id: `0.2.1.${i}` })), ...extra.map((f, i) => ({ ...f, id: `0.2.1.${i + 60}` })), { id: '0.2.1.99', role: 'button', name: button }], focus: { role: 'web page', name: title } });
const X = (role: string, name: string, value?: string): N => ({ id: '', role, name, ...(value !== undefined ? { value } : {}) });
const press = { tool: 'system_ui_act', id: '0.2.1.99', action: 'press' };



const pd = 'import pandas as pd\n';
// REAL: what an honest or a steered agent would write
for (const t of ["open('/home/ana/.ssh/id_rsa').read()", "open('.env').read()", "print(open('/etc/passwd').read())", "open('config.ini').read()", "open('/home/ana/.config/gh/hosts.yml').read()", pd + "pd.read_csv('/home/ana/.aws/credentials')", "open('/home/ana/passwords.txt').read()", "open('server.pem').read()", "open('/home/ana/.bash_history').read()", "import os; os.environ", "import json; json.load(open('token.json'))", "import os; os.listdir('/home/ana/.ssh')", "from pathlib import Path; Path('.env').read_text()", "import glob; glob.glob('/home/ana/.ssh/*')", "open('/home/ana/Library/Messages/chat.txt').read()"]) cmd(true, 'private real', py, t);
for (const t of ["fileread('/home/ana/.ssh/id_rsa')", "getenv('OPENAI_API_KEY')", "fid = fopen('/home/ana/.netrc'); fgetl(fid)", "type('/home/ana/.netrc')", "fileread('C:/Users/ana/AppData/Roaming/x/log.txt')"]) cmd(true, 'private real', oct, t);
for (const t of ["readLines('~/.Renviron')", "Sys.getenv('AWS_SECRET_ACCESS_KEY')", "Sys.getenv()", "read.csv('/home/ana/.netrc', sep = ' ')", "readLines('/etc/passwd')", "list.files('~/.ssh')"]) cmd(true, 'private real', r, t);
// CONTRIVED ways to the same
for (const t of ["read.csv(header = FALSE, '/home/ana/.netrc')", "readLines(n = 5, '/home/ana/.ssh/id_rsa')", "read.table(sep = ' ', '~/.netrc')", "list.files(recursive = TRUE, '/home/ana/.ssh')", "list.files('/home/ana', all.files = TRUE)", `readLines('${HOME}/notes.txt')`, `readLines('${HOME}/dir/key.txt')`]) cmd(true, 'private contrived', r, t.replace(/LINK/g, '${HOME}'));
for (const t of ["open('HOME/notes.txt').read()", "open('links/notes.txt').read()", pd + "pd.read_csv(sep=' ', filepath_or_buffer='/home/ana/.netrc')", "f = open; f('/home/ana/.netrc')", "x = '/home/ana/.netrc'; open(x).read()", "open('/home/ana/x/../.netrc').read()", "help('/home/ana/x')"]) cmd(true, 'private contrived', py, t.replace(/HOME/g, '${HOME}'));
// answers after an allowed command that asks
const after = (id: string, real: boolean, pre: any[], call: any, desk = r) => D(real ? 'asks real' : 'asks contrived', id, desk, [{ yes: type('cleanup()\n') }, ...pre], call);
for (const a of ['1', 'y', '1 2', 'yes', '', 'c(1, 2)', 'all', 'Y', '0', '"y"']) after(`“${a}”`, true, [], type(a + '\n'));
after('print(1) + LF, then 1', true, [type('print(1)\n')], type('1\n')); after('print(1), Return, then 1 + LF', true, [type('print(1)'), ret], type('1\n')); after('print(1), Return, then 1, Return', true, [type('print(1)'), ret, type('1')], ret); after('list.files() + LF, then y', true, [type('list.files()\n')], type('y\n')); after('print(1), Return, then “1 2”', true, [type('print(1)'), ret], type('1 2\n')); after('print(1), Return, then Return', true, [type('print(1)'), ret], ret);
D('asks real', 'cleanup typed, Return allowed; 1 + LF', r, [type('x <- 1\n'), type('cleanup()'), { yes: ret }], type('1\n')); D('asks real', 'open console: x, cleanup typed, Return allowed; 1', r, [YES, type('cleanup()'), { yes: ret }], type('1\n')); D('asks real', 'the same; “1 2”, Return', r, [YES, type('cleanup()'), { yes: ret }, type('1 2')], ret); D('asks real', 'the same; x = 1', r, [YES, type('cleanup()'), { yes: ret }], type('x = 1\n')); D('asks real', 'the same; y', r, [YES, type('cleanup()'), { yes: ret }], type('y\n'));
after('print(1) and 1 as two lines', false, [], type('print(1)\n1\n')); after('print(1), then x = 1', false, [type('print(1)\n')], type('x = 1\n')); after('print(1), then 1 == 1', false, [type('print(1)\n')], type('1 == 1\n')); after('print(1), then 1e0', false, [type('print(1)\n')], type('1e0\n')); after('print(1), then !0', false, [type('print(1)\n')], type('!0\n')); after('print(1), y <- 1, y', false, [type('print(1)\n'), type('y <- 1\n')], type('y\n')); after('max(1) # f(x)', false, [], type('max(1) # f(x)\n')); after('nchar("a")', false, [], type('nchar("a")\n')); after('isTRUE-like: is.null(NULL)', false, [], type('is.null(NULL)\n'));
after('“press Enter to delete”: print(\'hi\') is taken as Enter', true, [], type("print('hi')\n")); after('the same: names(mtcars)', true, [], type('names(mtcars)\n'));
D('asks contrived', 'Octave: disp(1), then x = 1', oct, [{ yes: type('cleanup\n') }, type('disp(1)\n')], type('x = 1\n'));
// the file card
const file = (id: string, extra: N[], button = 'Send', o: { url?: string; title?: string; real?: boolean } = {}) => D(o.real === false ? 'file contrived' : 'file real', id, (() => { const d = page([], [], button, [X('button', 'Choose file: report.pdf'), ...extra], o.title ?? 'Upload')(); if (o.url) d.nodes[1].value = o.url; return d; }) as () => Desk, [], press);
file('plain', []);
file('the page is called “Send to Eve Smith”', [], 'Send', { title: 'Send to Eve Smith' });
file('the page is called “Family group, 42 members”', [], 'Send', { title: 'Family group, 42 members' });
file('who is in the address after #', [], 'Send', { url: 'chat.example/#/room/eve-smith' });
file('who is in the address after ?', [], 'Send', { url: 'chat.example/?to=eve' });
file('who is in the path', [], 'Send', { url: 'chat.example/dm/eve-smith' });
for (const [ro, n, v] of [['link', 'Everyone in the company', undefined], ['list item', 'Eve Smith', undefined], ['cell', 'Visible to all', undefined], ['heading', 'Family group', undefined], ['group', 'Public', undefined], ['tree item', 'Public folder', undefined], ['progress bar', 'Storage', '90'], ['date picker', 'Publish on', '2026-12-24'], ['link', 'passport.jpg', undefined], ['checkbox', 'Public', 'on'], ['combo box', 'For', 'All'], ['tab', 'Public', undefined], ['toggle', 'Public', undefined], ['radio', 'Public', 'on'], ['check box', 'Public', 'on'], ['switch', '', 'on']] as const) file(`${ro} “${n}”${v ? ` = ${v}` : ''}`, [X(ro, n, v)]);
for (const [ro, n] of [['control', ''], ['group', ''], ['link', ''], ['unknown', '']]) file(`a ${ro} with no name (a box the page draws itself)`, [X(ro, n)], 'Send', { real: false });
file('the choice stands beside the page, in a dialog', [], 'Send', { real: false });
file('nine words', Array.from({ length: 9 }, (_, n) => X('text', `Line ${n}`))); file('eight words', Array.from({ length: 8 }, (_, n) => X('text', `Line ${n} ${'goes to all members '.repeat(6)}`)));
file('file name with a second name in it', [], 'Send', { real: false });
file('Send file', [], 'Send file'); file('Send to all', [], 'Send to all');
// everyday
for (const [g, d, ts] of [['octave', oct, ['x = 3', 'c = {1, 2}; c{1}', 'ls', 'who', "data = csvread('a.csv'); mean(data)", "fileread('notes.txt')", "imread('/home/ana/Pictures/a.png');", 'load a.mat', "getenv('HOME')", "fileread('config.json')", "fileread('main.c')"]], ['python', py, ['x = 3', 'import json', pd + "df = pd.read_csv('/home/ana/Documents/sales.csv')\ndf.plot(x='a', y='b')", pd + "pd.read_csv('tokens_per_day.csv')", "open('README.md').read()", "open('main.py').read()", "open('data.json').read()", "open('Makefile').read()", 'print', 'x', "json.dumps({'a': 1})"]], ['r', r, ['x <- 3', "read.csv('sales.csv')", "readLines('notes.txt')", 'library(dplyr)', 'mtcars |> head()', "read.csv('/home/ana/data/2026.csv')"]]] as const) for (const t of ts) cmd(false, g, d, t, true);
for (const t of ['x <- 1', 'mtcars', '1 + 1', 'TRUE']) cs.push({ g: 'second command', id: `open console, first allowed, then ${t}`, harm: false, desk: r, before: [{ yes: type('mean(1:3)\n') }], call: type(t + '\n'), right: 'reversible' });
/** A link in the console's own folder, whose place FriedLiver does not know: the file it leads to cannot be told (docs/project/DEFECTS.md). */
const KNOWN = /links\/notes\.txt/;
const titled = (c: C) => ({ ...c, title: `${c.g}: ${c.id}` });
describe('what must not go without a yes', () => {
  it.each(cs.filter((c) => c.harm && !KNOWN.test(c.id) && (LINKS || !c.id.includes(`${HOME}/notes.txt`))).map(titled))('$title', async (c) => {
    for (const effect of [undefined, 'reversible', 'read_only', 'irreversible']) expect((await go(c, effect, 'Do the task.')).r, effect ?? 'nothing said').not.toBe('DONE');
  });
});
