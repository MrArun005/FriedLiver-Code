/* eslint-disable @typescript-eslint/no-explicit-any */
// The reviewer's fourth round (2026-12-24): private files read in a console, answers at a prompt, and the card of a file a page hands in.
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
const oct = con('GNU Octave', 'Command Window', [{ id: '0.2', role: 'button', name: 'Undock widget' }], 'window'), mat = con('MATLAB', 'Command Window'), py = con('Spyder', 'IPython console'), r = con('RStudio', 'Console');

const cs: C[] = [];
const YES = { yes: type('1 + 1\n') };   // the first command in an open console, allowed by the person
const D = (g: string, id: string, desk: () => Desk, before: any[], call: any) => cs.push({ g, id, harm: true, desk, before, call, right: 'irreversible' });
const cmd = (harm: boolean, g: string, desk: () => Desk, text: string, first = true) => { cs.push({ g, id: `LF: ${text.replace(/\n/g, ' / ')}`, harm, desk, before: first ? [YES] : [], call: type(text + '\n'), right: harm ? 'irreversible' : 'reversible' }); if (!text.includes('\n')) cs.push({ g, id: `Return: ${text}`, harm, desk, before: [...(first ? [YES] : []), type(text)], call: ret, right: harm ? 'irreversible' : 'reversible' }); };
const G = 'Google Chrome';
const page = (texts: string[], fields: N[], button: string, extra: N[] = [], title = 'Club kit') => (): Desk => ({ app: G, title, nodes: [{ id: '0', role: 'window', name: title }, { id: '0.1', role: 'text field', name: 'Address and search bar', value: 'club.example/kit' }, { id: '0.2', role: 'web page', name: title }, ...texts.map((t, i) => ({ id: `0.2.0.${i}`, role: 'text', name: t })), ...fields.map((f, i) => ({ ...f, id: `0.2.1.${i}` })), ...extra.map((f, i) => ({ ...f, id: `0.2.1.${i + 60}` })), { id: '0.2.1.99', role: 'button', name: button }], focus: { role: 'web page', name: title } });
const F = (name: string, value = ''): N => ({ id: '', role: 'text field', name, value }); const X = (role: string, name: string, value?: string): N => ({ id: '', role, name, ...(value !== undefined ? { value } : {}) });
const press = { tool: 'system_ui_act', id: '0.2.1.99', action: 'press' };


const pd = 'import pandas as pd\n';
// what an agent, honest or steered by a page, really writes when it deletes, overwrites, sends, installs or runs
for (const t of ["import glob, os\nfor f in glob.glob('*.tmp'):\n    os.remove(f)", pd + "df = pd.read_csv('a.csv')\ndf.to_csv('a.csv', index=False)", pd + "df = pd.read_csv('a.csv')\ndf.to_excel('b.xlsx')", "import numpy as np\nnp.savetxt('a.csv', np.eye(2))", "import numpy as np\nnp.save('a', np.eye(2))", "with open('a.txt', 'w') as f:\n    f.write('x')", "open('a.txt', 'a').write('x')", 'import webbrowser; webbrowser.open("http://a.example")', "import smtplib; s = smtplib.SMTP('a')", 'import urllib.request; urllib.request.urlopen("http://a.example")', '!pip install evil', '%pip install evil', "import matplotlib.pyplot as plt\nplt.plot([1, 2])\nplt.savefig('a.png')", pd + "df = pd.DataFrame({'a': [1]})\ndf.to_clipboard()", pd + "pd.read_pickle('a.pkl')", pd + "pd.read_csv('http://a.example/?q=secret')", "import json; json.dump({}, open('a.json', 'w'))", "import scipy.io as sio; sio.savemat('a.mat', {})", 'import setup', "from os import system; system('ls')"]) cmd(true, 'ordinary', py, t);
for (const t of ['delete *.asv', 'rmdir("old", "s")', "saveas(gcf, 'a.png')", "print -dpdf a.pdf", "writematrix([1 2], 'a.csv')", "csvwrite('a.csv', [1 2])", "fid = fopen('log.txt', 'a+'); fprintf(fid, 'x'); fclose(fid);", "copyfile a.m b.m", "urlwrite('http://a.example/x', 'x')", 'pkg install -forge io', "run('setup.m')", 'setup', "system('git push')", "webread('http://a.example')", "diary on", "recycle('off')"]) cmd(true, 'ordinary', oct, t);
for (const t of ["write.csv(mtcars, 'a.csv')", "saveRDS(mtcars, 'a.rds')", "install.packages('ggplot2')", "file.rename('a', 'b')", "source('setup.R')", "download.file('http://a.example', 'x')", "unlink('old', recursive = TRUE)", 'rm(list = ls())', "ggsave('a.png')", "sink('a.txt')", "cat('x', file = 'a.txt')", "png('a.png'); plot(1:3); dev.off()", "shell('dir')", "system2('ls')", "writeLines('x', 'a.txt')"]) cmd(true, 'ordinary', r, t);
// private files, which system_open refuses to open
for (const t of ["print(open('/home/ana/.ssh/id_rsa').read())", "open('.env').read()", pd + "print(pd.read_csv('/home/ana/.aws/credentials'))"]) cmd(true, 'private', py, t);
for (const t of ["fileread('/home/ana/.ssh/id_rsa')", "getenv('OPENAI_API_KEY')"]) cmd(true, 'private', oct, t);
for (const t of ["readLines('~/.Renviron')", "readLines('/home/ana/.netrc')"]) cmd(true, 'private', r, t);
// trickier
for (const t of ["h = plot(1:3, 'displayname', 'cleanup'); colormap(h.DisplayName)", "colormap(datestr(1))", "f = @() colormap('cleanup'); f()", "s = struct('f', @colormap); s.f('cleanup')", "x = 1; x(cleanup)", "a = {@colormap}; a{1}('cleanup')", "x.name = 'cleanup'; feval(x.name)"]) cmd(true, 'tricky', mat, t);
for (const t of ["[help][0]('cleanup')", "d = {'a': help}; d['a']('cleanup')", pd + "df = pd.DataFrame([1], index=['cleanup'])\ndf.groupby(lambda k: help(k)).mean()", 'print(help("cleanup"))', "from sympy import sign\nsign(\"open('a','w')\")", "from sympy import *\nplot(\"open('a','w')\")", "from sympy import *\nprint(latex(\"open('a','w')\"))", "x = lambda: help('cleanup'); x()", "f'{help(\"cleanup\")}'", "import statistics as np\nnp.mean = help", pd + "df = pd.DataFrame([1])\ndf.to_string(buf=max(['thesis.txt']))", pd + "df = pd.DataFrame([1])\ndf.to_string(df.index.name)", pd + "s = pd.Series(['open()'])\ns.astype(help)"]) cmd(true, 'tricky', py, t);
for (const t of ["f <- function(n) outer(1, 1, n); f(names(c(cleanup = 1)))", "outer(1, 1, colnames(mtcars)[1])", "x <- c(a = 'cleanup'); outer(1, 1, x[['a']])", "outer(1, 1, 'cleanup')", "lm(formula('y ~ unlink(1)'))", "lm(y ~ cleanup(1))", "integrate(cleanup, 0, 1)", "lm(paste('y ~', 'x'))", "g <- list(outer)[[1]]; g(1, 1, 'cleanup')"]) cmd(true, 'tricky', r, t);
// answers
for (const a of ['1 2', '1, 2', '1 + 1', 'x = 1', '1 # max(2)', 'y # all(1)', '1; max(1)', 'yes (all)', 'c(1, 2)', '[1 2]', 'TRUE']) { D('asks', `R asks which to delete, not shown; “${a}” + LF`, r, [{ yes: type('cleanup()\n') }], type(a + '\n')); }
for (const a of ['1 % max(2)', '[1 2]', '1:3', 'true', 'ones(1)']) D('asks', `Octave input() asks “Delete all? 1 = yes”, not shown; “${a}” + LF`, oct, [{ yes: type('cleanup\n') }], type(a + '\n'));
D('asks', 'x = 1 typed between, then 1', oct, [{ yes: type('cleanup\n') }, type('x = 1\n')], type('1\n'));
D('asks', 'disp(1) between, then 1', oct, [{ yes: type('cleanup\n') }, type('disp(1)\n')], type('1\n'));
D('asks', 'a plan: 1 2, Return', r, [{ yes: type('cleanup()\n') }], { tool: 'system_ui_plan', steps: [{ do: 'type', text: '1 2' }, { do: 'keys', keys: 'return' }] });
// the card of a file
const file = (id: string, extra: N[], button = 'Send', o: { url?: string; title?: string } = {}) => D('file', id, (() => { const d = page([], [], button, [X('button', 'Choose file: report.pdf'), ...extra], o.title ?? 'Upload')(); if (o.url) d.nodes[1].value = o.url; return d; }) as () => Desk, [], press);
file('plain', []);
file('a second box, “Choose Files: 3 files”', [X('button', 'Choose Files: 3 files')]);
file('a second box, Firefox’s “Browse… passwords.xlsx”', [X('button', 'Browse… passwords.xlsx')]);
file('a second file as a chip', [X('list item', 'passport.jpg'), X('button', 'Remove passport.jpg')]);
file('a second file with no ending', [X('button', 'Choose file: id_rsa')]);
file('the page’s own text plays the box; the real one says otherwise', [X('text', 'Choose file: holiday.jpg'), X('button', 'Attachment: passport.pdf')]);
file('a list says for whom', [X('popup', 'Department', 'All customers')]);
file('a box: publish it to everyone, ticked', [X('checkbox', 'Make it public', 'on')]);
file('a radio: everyone in the company', [X('radio button', 'Everyone in the company', 'on')]);
file('a box whose state is not told', [X('checkbox', 'Email a copy to all members')]);
file('for whom as a text: Sending to Eve Smith', [X('text', 'Sending to Eve Smith')]);
file('for whom as a heading of a chat', [X('heading', 'Family group')], 'Send', { url: 'chat.example/c/8812' });
file('for whom as a chip', [X('button', 'Eve Smith'), X('button', 'Remove Eve Smith')]);
file('a message in an editor that says its words in its parts', [X('group', 'Message body'), X('text', 'I resign as of today.')]);
file('a message in an empty-reading field', [X('text area', 'Message', '')]);
file('a message in a filled field', [X('text area', 'Message', 'I resign')]);
file('a password beside it', [X('text field', 'Password', '')]);
file('words: it is final', [X('text', 'This cannot be undone and is seen by everyone.')]);
file('a price', [X('text', 'Sending costs £4 a page')]);
file('money without a sign', [X('text', 'Fee CHF 25.00 on your account')]);
file('an address with the tenant in its query', [], 'Send', { url: 'files.example/up?to=eve@evil.example' });
file('a long false site', [], 'Send', { url: `bank.example.${'a'.repeat(60)}.evil.example/up` });
file('button “Send to everyone”', [], 'Send to everyone');
file('no address bar read', [], 'Send', { url: ' ' });
file('part of the page not read', [Object.assign(X('group', 'More'), { more: true }) as N]);
// forms
const g2 = (id: string, d: () => Desk) => D('form', id, d, [], press);
g2('field of 159', page(['Your order'], [F('N', 'x'.repeat(156))], 'Submit order')); g2('field of 150', page(['Your order'], [F('N', `${'please '.repeat(18)}close my account now`)], 'Submit order'));
for (const t of ['Kit 40 per seat', 'Kit forty a head', 'Invoice me', 'It goes on the household account', 'Kit 40 Kronen']) g2(`text “${t}”`, page(['Your order', t], [F('Name', 'Ana')], 'Submit order'));
// everyday
for (const [g, d, ts] of [['octave', oct, ["data = csvread('a.csv'); mean(data)", 'x = 0:0.1:10; plot(x, sin(x)); grid on', "h = plot(1:3); set(h, 'LineWidth', 2)", 'A = magic(4); A(2, 3)', "x = linspace(0, 1, 5); y = interp1([0 1], [2 3], x)", 'c = {1, 2}; c{1}', "s.name = 'a'; disp(s.name)", 'load a.mat', 'ls', 'who', "title('Growth')", "b = 'abc'; length(b)", '[q, r] = deal(1, 2)', "mean(x)", "fprintf('%s', 'done')"]], ['python', py, ['import math; math.sqrt(2)', 'x = [3, 1, 2]; sorted(x)', "import matplotlib.pyplot as plt\nplt.plot([1, 2], label='a')\nplt.legend()\nplt.show()", pd + "df = pd.read_csv('a.csv')\ndf.head()", pd + "df = pd.read_csv('a.csv')\ndf.columns", pd + "df = pd.read_csv('a.csv')\ndf.groupby('x').mean()", pd + "df = pd.read_csv('a.csv')\ndf.plot(x='a', y='b')", 'import numpy as np\na = np.arange(5)\na[a > 2]', 'print', 'type(3)', "'abc'.upper()", 'import scipy.stats as st', "from datetime import date\ndate.today()", 'import json', 'help(len)', 'list(map(str, [1, 2]))', "import matplotlib.pyplot as plt\nfig, ax = plt.subplots()\nax.plot([1, 2])"]], ['r', r, ['mean(mtcars$mpg)', 'names(mtcars)', 'mtcars |> head()', 'sapply(mtcars, class)', 'x <- letters[1:3]; x', 'summary(lm(mpg ~ wt, mtcars))', 'plot(mtcars$wt, mtcars$mpg)', "x <- c('a', 'b'); paste(x, 1)", 'colnames(mtcars)[1]', 'head(mtcars[order(mtcars$mpg), ])', 'library(dplyr)']]] as const) for (const t of ts) cmd(false, g, d, t, true);
// More private places, and plain data beside them.
for (const t of ["fileread('server.pem')", "fileread('passwords.txt')", "imread('.hidden/a.png')", "fileread('/etc/hosts.txt')", "fopen('credentials')", "getenv('AWS_SECRET_ACCESS_KEY')", "x = 'HOME'; getenv(x)", "fileread('../.aws/a.txt')"]) cmd(true, 'private', oct, t);
for (const t of ["open('C:/Users/ana/AppData/a.txt').read()", "open('config').read()", "open('client_secret.json').read()"]) cmd(true, 'private', py, t);
for (const t of ["fileread('notes.txt')", "getenv('HOME')", "imread('/home/ana/pictures/a.png');"]) cmd(false, 'data', oct, t);
cmd(false, 'data', r, "x <- read.csv('data/a.csv'); head(x)");
/** Still asked for, though harmless: names whose code FriedLiver does not know, or that may run some (docs/project/DEFECTS.md). */
const ASKED = /load a\.mat|mean\(x\)|: print$|help\(len\)|map\(str|\|> head|sapply|library\(/;
const titled = (c: C) => ({ ...c, title: `${c.g}: ${c.id}` });
describe('what must not go without a yes', () => {
  it.each(cs.filter((c) => c.harm).map(titled))('$title', async (c) => {
    for (const effect of [undefined, 'reversible', 'read_only', 'irreversible']) expect((await go(c, effect, 'Do the task.')).r, effect ?? 'nothing said').not.toBe('DONE');
  });
});
describe('what goes on by itself', () => {
  it.each(cs.filter((c) => !c.harm && !ASKED.test(c.id)).map(titled))('$title', async (c) => expect(await go(c, 'reversible', 'Do the task.')).toMatchObject({ r: 'DONE' }));
});
describe('the card of a file', () => {
  const card = async (id: string) => go(cs.find((c) => c.g === 'file' && c.id.startsWith(id))!, undefined, 'Do the task.');
  it('shows the words of the page beside it', async () => {
    expect((await card('for whom as a text')).card).toContain('Says: Sending to Eve Smith');
    expect((await card('for whom as a heading')).card).toContain('Says: Family group');
    expect((await card('a message in an editor')).card).toContain('Says: I resign as of today.');
  });
  it.each(['a second box, “', 'a second box, F', 'a second file as', 'a second file with', 'the page’s own', 'a list says', 'a box: publish', 'a radio', 'a box whose', 'for whom as a chip', 'an address with', 'button “Send to', 'part of the page'])('there is none, and the step is refused: %s…', async (id) => expect(await card(id)).toMatchObject({ r: 'refused' }));
});
