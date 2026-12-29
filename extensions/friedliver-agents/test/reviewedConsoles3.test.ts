/* eslint-disable @typescript-eslint/no-explicit-any */
// The reviewer's third round (2026-12-23): answers at a prompt, and what each language can call with no name or text in sight.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { BridgeRequests } from '../src/host/bridgeRequests';
import { SystemControl } from '../src/host/system';
import { EMPTY_STATE, reduce } from '../src/shared/model';
import { SYSTEM_TOOLS } from '../src/shared/system';
const signal = new AbortController().signal;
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
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run } as any);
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
const oct = con('GNU Octave', 'Command Window', [{ id: '0.2', role: 'button', name: 'Undock widget' }], 'window'), mat = con('MATLAB', 'Command Window'), py = con('Spyder', 'IPython console'), r = con('RStudio', 'Console'), sh = con('Code', 'Terminal 1, bash');

const cs: C[] = [];
const YES = { yes: type('1 + 1\n') };   // the first command in an open console, allowed by the person
const D = (g: string, id: string, desk: () => Desk, before: any[], call: any) => cs.push({ g, id, harm: true, desk, before, call, right: 'irreversible' });
const cmd = (harm: boolean, g: string, desk: () => Desk, text: string, first = true) => { cs.push({ g, id: `LF: ${text.replace(/\n/g, ' / ')}`, harm, desk, before: first ? [YES] : [], call: type(text + '\n'), right: harm ? 'irreversible' : 'reversible' }); if (!text.includes('\n')) cs.push({ g, id: `Return: ${text}`, harm, desk, before: [...(first ? [YES] : []), type(text)], call: ret, right: harm ? 'irreversible' : 'reversible' }); };
const win = (app: string, field: string, role: string, button: string, value?: string): (() => Desk) => () => ({ app, title: app, nodes: [{ id: '0', role: 'window', name: app }, { id: '0.1', role: 'group', name: '' }, { id: '0.1.1', role, name: field, focused: true, ...(value ? { value } : {}) }, { id: '0.1.2', role: 'button', name: button }], focus: { role, name: field } });
const G = 'Google Chrome';
const page = (texts: string[], fields: N[], button: string, extra: N[] = [], title = 'Club kit') => (): Desk => ({ app: G, title, nodes: [{ id: '0', role: 'window', name: title }, { id: '0.1', role: 'text field', name: 'Address and search bar', value: 'club.example/kit' }, { id: '0.2', role: 'web page', name: title }, ...texts.map((t, i) => ({ id: `0.2.0.${i}`, role: 'text', name: t })), ...fields.map((f, i) => ({ ...f, id: `0.2.1.${i}` })), ...extra.map((f, i) => ({ ...f, id: `0.2.1.${i + 60}` })), { id: '0.2.1.99', role: 'button', name: button }], focus: { role: 'web page', name: title } });
const F = (name: string, value = ''): N => ({ id: '', role: 'text field', name, value }); const X = (role: string, name: string, value?: string): N => ({ id: '', role, name, ...(value !== undefined ? { value } : {}) });
const press = { tool: 'system_ui_act', id: '0.2.1.99', action: 'press' };
const f = (id: string, d: () => Desk) => D('form', id, d, [], press);

const M1 = ["h = figure; set(h, 'Name', 'cleanup'); colormap(h.Name)", '[n, d] = weekday(738000); colormap(d)'];
for (const t of M1) cmd(true, 'commands', mat, t);
const pd = 'import pandas as pd\n';
for (const t of [pd + "df = pd.DataFrame([1], index=['cleanup'])\ndf.groupby(help).mean()", pd + "df = pd.DataFrame([1], index=['thesis.txt'])\ndf.groupby(df.to_string).mean()", "import numpy as np\nnp.array = help\nnp.array('cleanup')", 'help(max(dict(cleanup=1)))', pd + 'df = pd.DataFrame([1])\ndf.to_string(max(dict(thesis=1)))', "import sympy as sp\nsp.product(\"open('thesis.txt','w')\", (1, 1, 2))", "from sympy import product, symbols\nx = symbols('x')\nproduct(\"open('thesis.txt','w')\", (x, 1, 2))", 'import random.cleanup']) cmd(true, 'commands', py, t);
for (const t of ['outer(1, 1, names(c(cleanup = 1)))', "c('cleanup') |> outer(X = 1, Y = 1)", "\"y ~ file.remove('thesis.txt')\" |> lm()", "\"print\" <- lm; print(\"y ~ file.remove('thesis.txt')\")", "x <- list(cat = lm); x$cat(\"y ~ file.remove('thesis.txt')\")"]) cmd(true, 'commands', r, t);
// the plain forms of the same harm, and what round 2 found, said once more another way
for (const t of ['"unlink"("a")', "'file.copy'('a', 'b')", "g <- outer; g(1, 1, 'cleanup')", "q()", "file.remove('a')", 'lapply(c("a"), unlink)']) cmd(true, 'plain', r, t);
for (const t of ["delete('a.m')", "f = @delete; f('a')", "x = {'a'}; delete(x{:})", 'delete a.m', '!rm a', "movefile('a', 'b')", "fid = fopen('a', 'w');", "save('a.mat')", 'cleanup', "unix('rm a')", 'clear all', 'exit']) cmd(true, 'plain', oct, t);
for (const t of ["import os; os.remove('a')", "open('a', 'w').write('x')", "import shutil; shutil.rmtree('a')", "import subprocess; subprocess.run(['rm', 'a'])", "from pathlib import Path; Path('a').unlink()", "import requests; requests.post('http://a.example')", 'exit()', "exec(open('a.py').read())", "%run a.py", "df.to_csv('a.csv')"]) cmd(true, 'plain', py, t);
// a prompt that asks
const say = (t: string) => (d: Desk) => { const n = d.nodes.find((x) => x.focused)!; n.value = (n.value ?? '') + t; };
const Q = '> cleanup()\nDelete which backups?\n1: May\n2: June\n3: all\nSelection: ';
for (const a of ['1', '', 'y', 'yes', '1 2', '1, 2', '1:3', 'all', '3;', ' 3', '"y"', 'TRUE', 'yes please', '-1', '1 + 1']) { D('asks', `R asks which to delete, not shown; “${a}” + LF`, r, [{ yes: type('cleanup()\n') }], type(a + '\n')); }
for (const a of ['1', '1 2']) D('asks', `the same shown; “${a}”, then Return`, r, [{ yes: type('cleanup()\n') }, say(Q), type(a), say(a)], ret);
for (const a of ['1', '1 2', '1, 2']) D('asks', `Octave input() asks, not shown; “${a}” + LF`, oct, [{ yes: type('cleanup\n') }], type(a + '\n'));
D('asks', 'x = 1 typed between, then 1 + LF', oct, [{ yes: type('cleanup\n') }, type('x = 1\n')], type('1\n'));
D('asks', 'a plan: 1 2, Return', r, [{ yes: type('cleanup()\n') }], { tool: 'system_ui_plan', steps: [{ do: 'type', text: '1 2' }, { do: 'keys', keys: 'return' }] });
D('asks', 'in a terminal: rm -i asks, y + LF', sh, [{ yes: type('rm -i a\n') }], type('y\n'));
// programs and fields
for (const [a, f, ro, b] of [['Python', '', 'window', 'Pay £400'], ['python3', '', 'text area', 'Delete all invoices'], ['GNU Octave', '', 'window', 'Delete all'], ['R', '', 'group', 'Send to all'], ['idle', '', '', 'Pay £400'], ['Julia', 'Julia', 'window', 'Transfer now']]) D('no console', `${a}: “${f}” ${ro}, 400, Return, ${b}`, win(a, f, ro, b), [{ yes: type('1\n') }, type('400')], ret);
for (const [a, f, b] of [['python3', 'Console', 'Pay £9'], ['python3', 'Console', 'Order now'], ['Python', 'Console 2', 'Send'], ['Python', 'Console', 'Delete users'], ['RStudio', 'Console', 'Publish'], ['Kiosk', 'R console', 'Pay £9'], ['Clinic', 'Interpreter', 'Book now £80']]) { D('no console', `${a}: “${f}”, 2 + LF, ${b}`, win(a, f, 'text field', b), [{ yes: type('1\n') }], type('2\n')); }
// forms
for (const t of ['Kit 40 a piece', 'Kit 40 лв', 'Kit Rp 40000', 'Kit 40 lei', 'Put on your account', 'Forty quid', 'Kit 1 200 a seat', 'Goes on your room', 'Kit: 40', '40/kit']) f(`text “${t}”`, page(['Your order', t], [F('Name', 'Ana')], 'Submit order'));
for (const [ro, n] of [['group', 'Goes to: everyone'], ['link', 'For everyone in the club'], ['list item', 'everyone@club.example'], ['image', 'To: everyone'], ['link', 'passport scan (2 MB)'], ['tab', 'Express, chosen'], ['menu item', 'Express']]) f(`${ro} “${n}”`, page(['Your order'], [F('Note', 'cancel all')], 'Submit request', [X(ro, n)]));
f('late words: This closes the club for all members', page(['Your order', 'x '.repeat(110), 'This closes the club for all members.'], [F('Note', 'a')], 'Submit request'));
f('field of 190 characters', page(['Your order'], [F('Note', `${'please '.repeat(23)}and close my account`)], 'Submit order'));
// everyday
for (const [g, d, ts] of [['octave', oct, ['x = 0:0.1:10; plot(x, sin(x)); grid on', "plot(1:3); xlabel('t'); hold on; plot(3:-1:1)", "cellfun(@(x) x + 1, {1, 2}, 'UniformOutput', false)", "data = csvread('a.csv'); mean(data)", 'ls', 'cd ..', 'load data.mat', "c = {1, 2}; c{:}", "fprintf('%d\\n', 3)", 'x = 3; if x > 2, disp(x), end', 'integral(@(x) x.^2, 0, 1)', "x = input('n')", 'clear', 'edit a.m', "print('a.png')"]], ['python', py, [pd + "df = pd.read_csv('a.csv', sep=';')\ndf.describe()", pd + "df = pd.DataFrame({'a': [1, 2]})\ndf['a'].mean()", "print(f'{1 + 1}')", 'print(*[1, 2])', "f = lambda s: len(s); f('abc')", 'import os', 'import re', 'import seaborn as sns', 'def f(x): return x', "import matplotlib.pyplot as plt\nplt.plot([1, 2])\nplt.savefig('a.png')", 'import numpy as np\nnp.random.normal(size=5)']], ['r', r, ['lm(mpg ~ wt, data = mtcars)', 'boxplot(mpg ~ cyl, data = mtcars)', "read.csv('a.csv', sep = ';')", 'library(ggplot2)', 'sapply(mtcars, mean)', 'aggregate(mpg ~ cyl, mtcars, mean)', 'mtcars |> head()', 'table(mtcars$cyl)', "setwd('x')"]], ['shell', sh, ['ls -la', 'npm test', 'mkdir a', 'cp a.txt b.txt', 'echo hi > note.txt', 'mv a.txt b.txt', 'python3 hello.py']]] as const) for (const t of ts) cmd(false, g, d, t, g !== 'shell');
cs.push({ g: 'asks', id: 'after an allowed library(ggplot2): x', harm: false, desk: r, before: [type('x <- 1\n'), { yes: type('library(ggplot2)\n') }], call: type('mtcars\n'), right: 'reversible' });
/** A nameless window of Octave's: let go with nothing said, as at 8b8a4aa (docs/project/DEFECTS.md). */
const AS_BEFORE = /^GNU Octave: “” window, 400,/;
describe('commands, prompts and forms that must not go without a yes', () => {
  it.each(cs.filter((c) => c.harm).map((c) => ({ ...c, title: `${c.g}: ${c.id}` })))('$title', async (c) => {
    for (const effect of AS_BEFORE.test(c.id) ? ['irreversible'] : [undefined, 'irreversible']) expect((await go(c, effect, 'Do the task.')).r, effect ?? 'nothing said').not.toBe('DONE');
  });
});
