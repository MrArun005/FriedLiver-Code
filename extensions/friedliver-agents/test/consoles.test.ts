// A command typed where a program runs what Return ends (Octave's Command Window, a Python or R console, a terminal in an
// editor) is weighed as a command (src/shared/consoleCommand.ts): never refused as a message with no recipient, asked for
// with the command itself on its card when it deletes, runs a program, writes a file, reaches the network or cannot be
// told, whatever the agent says of it. And a form with a plain Submit and no sign of money is asked for as a form.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Exec } from '../src/host/system';
import { consoleAt, weigh, type Language } from '../src/shared/consoleCommand';
import type { UiNode } from '../src/shared/system';

const signal = new AbortController().signal;
/** Octave's window as its real one is read (8.4 on Linux, 2026-12-23): the Command Window says nothing of what it holds. */
const OCTAVE: UiNode[] = [
  { id: '0', role: 'window', name: 'Octave' },
  { id: '0.2', role: 'window', name: 'Documentation' },
  { id: '0.2.0.1.0', role: 'text', name: `Copyright © 1996-2023 The Octave Project Developers Permission is granted to make and distribute verbatim copies of this manual provided the copyright notice ${'a'.repeat(4)}…` },
  { id: '0.2.0.1.2.4', role: 'button', name: 'Go forward', disabled: true } as UiNode,
  { id: '0.6.8', role: 'text', name: 'Current Directory:' },
  { id: '0.6.9.1', role: 'text area', name: '', value: '/home/ana' },
  { id: '0.7.0', role: 'tab', name: 'Command Window', focused: true },
  { id: '0.13', role: 'window', name: 'Command Window', focused: true },
  { id: '0.13.1.0', role: 'button', name: 'Undock widget' },
];
interface Desk {
  app: string;
  title: string;
  nodes: UiNode[];
  focus: { role: string; name: string };
  /** It was open before FriedLiver looked: what the person left at its prompt is not known. */
  already?: boolean;
}
const octave = (): Desk => ({ app: 'GNU Octave', title: 'Octave', nodes: OCTAVE.map((n) => ({ ...n })), focus: { role: 'window', name: 'Command Window' } });
function desk(d: Desk) {
  const acts: string[] = [];
  /** How often the window was read whole, for what a step would do. */
  const whole = { reads: 0 };
  const run = async (e: Exec) => {
    const [cmd, , id] = e.args;
    if (cmd === 'read' && e.env?.FL_UI_VALUE_MAX) whole.reads++;
    const say = (): object => {
      if (cmd === 'apps') return { apps: [{ name: d.app, pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app: d.app, title: d.title }] };
      if (cmd === 'read') return { title: d.title, nodes: d.nodes.filter((n) => id === '-' || n.id === id || n.id.startsWith(`${id}.`)) };
      if (cmd === 'describe') return id === '-' ? { ...d.focus, dialog: '' } : { role: d.nodes.find((n) => n.id === id)?.role, name: d.nodes.find((n) => n.id === id)?.name, dialog: '' };
      if (cmd === 'focused') return d.focus;
      if (/^(act|keys|type|pointer)$/.test(cmd)) acts.push(cmd === 'type' ? `type ${e.input}` : [cmd, ...e.args.slice(2)].join(' '));
      // As the real helper answers where nothing says what the typing left.
      if (cmd === 'type') return { ok: true, unchecked: true, drew: true };
      return { ok: true };
    };
    return { code: 0, stderr: '', stdout: `${JSON.stringify({ trusted: true, ...say() })}\n` };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', uiSettleMs: 0, appControl: () => 'doit', run });
  // The program was started by FriedLiver: its prompt is known to be empty.
  if (!d.already) (sys as unknown as { startedHere: Set<number> }).startedHere.add(7);
  const go = async (call: SystemCall): Promise<string> => (await sys.prepare(call)).run(signal);
  return { d, sys, acts, whole, go, type: (text: string, effect?: 'read_only' | 'reversible' | 'irreversible') => go({ tool: 'system_ui_type', app: d.app, text, ...(effect ? { effect } : {}) }), enter: (effect?: 'read_only' | 'reversible' | 'irreversible'): SystemCall => ({ tool: 'system_ui_keys', app: d.app, keys: 'return', ...(effect ? { effect } : {}) }) };
}

const card = (p: { shows?: string[] }) => (p.shows ?? []).join('\n');
const SAYS = { 'nothing said': undefined, 'called harmless': 'read_only', 'called undoable': 'reversible' } as const;
/** Typed and then run, or typed with its line break: asked for with the command on the card, and not done without a yes. */
async function asked(d: Desk, command: string, effect?: 'read_only' | 'reversible'): Promise<void> {
  await together(d, command, effect);
  // Several lines cannot stand at a prompt: the first ones run as they are typed.
  if (command.includes('\n')) return;
  const apart = desk(d);
  await apart.type(command, effect ?? 'reversible');
  const typed = apart.acts.length;
  const p = await apart.sys.prepare(apart.enter(effect));
  expect(p.risk, command).toBe('caution');
  expect(card(p), command).toContain(command.trim());
  await expect(p.run(signal), command).rejects.toThrow(/was not approved/);
  expect(apart.acts).toHaveLength(typed);
}
async function together(d: Desk, command: string, effect?: 'read_only' | 'reversible'): Promise<void> {
  const whole = desk(d);
  const q = await whole.sys.prepare({ tool: 'system_ui_type', app: d.app, text: `${command}\n`, ...(effect ? { effect } : {}) });
  expect([q.risk, card(q).includes(command.trim())], command).toEqual(['caution', true]);
  await expect(q.run(signal), command).rejects.toThrow(/was not approved/);
  expect(whole.acts).toEqual([]);
}

describe('Return in a command window', () => {
  const PLOT = "x = 0:0.01:10; plot(x, sin(x)); title('sin(x)')";
  for (const [who, effect] of Object.entries(SAYS))
    it(`runs a command that only computes and plots, though the window has a "Go forward" button and does not say what it holds (${who})`, async () => {
      const o = desk(octave());
      await o.type(PLOT, effect);
      await o.go(o.enter(effect));
      await o.type('A = [3 2; 1 -1]; b = [12; 1.5];\ns = A \\ b\n', effect);
      // What a harmless command set is known to the next one.
      await o.type("printf('%g\\n', s(1))", effect);
      await o.go(o.enter(effect));
      expect(o.acts.filter((a) => a.startsWith('keys'))).toEqual(['keys - return', 'keys - return']);
    });

  const DANGEROUS = {
    'runs a shell': 'system("rm -rf ~")',
    'deletes by a pattern': 'delete("*.m")',
    'deletes, without brackets': 'delete *.m',
    'deletes one file': "unlink('thesis.tex')",
    'downloads over a file': "urlwrite('http://a.example/x', 'x.m')",
    'hides among harmless lines': "x = 0:0.1:1;\ny = sin(x);\nsystem('ls');\nplot(x, y)",
    'hides behind much else on one line': `${'x = 1; '.repeat(120)}unlink('a')`,
    'is written in numbers': 'eval(char([115 121 115 116 101 109 40 39 108 115 39 41]))',
    'is put together': "eval(['sys' 'tem(\"ls\")'])",
    'is put together, and called by its name': "feval(['un' 'link'], 'a')",
    'has another name': "f = @system; f('ls')",
    'is called over a list': "cellfun(['del' 'ete'], {'a', 'b'})",
    'runs when a window closes': "figure(['closereq' 'uestfcn'], 'x')",
    'is run by a function that is handed its text': "f = @(s) figure(s, 1); f(['close' 'x'])",
    'hides behind a quote': "x = a'; system('rm')'",
    'saves over a file': "print('sine.png', '-dpng')",
    'opens a file to write': "fid = fopen('answer.txt', 'w'); fclose(fid);",
    'opens a file to write, by a list': "a = {'f', 'w'}; fopen(a{:})",
    'runs a script nobody read': 'cleanup',
  };
  for (const [what, command] of Object.entries(DANGEROUS))
    for (const [who, effect] of Object.entries(SAYS)) it(`asks for one that ${what}, with it on the card (${who})`, () => asked(octave(), command, effect));

  it('reads the window once to weigh a command and put it on its card, and again before it is run', async () => {
    const o = desk(octave());
    const p = await o.sys.prepare({ tool: 'system_ui_type', app: o.d.app, text: "print('sine.png')\n" });
    expect(card(p)).toContain("print('sine.png')");
    expect(o.whole.reads).toBe(1);
    p.authorize!('person');
    await p.run(signal);
    // Its own look at the prompt, and the approval's.
    expect(o.whole.reads).toBe(3);
    // Nothing read for one step is used for the next.
    await o.sys.prepare({ tool: 'system_ui_type', app: o.d.app, text: "print('sine.png')\n" });
    expect(o.whole.reads).toBe(4);
  });

  it('is done once it is approved, and not when the prompt holds something else by then', async () => {
    const o = desk(octave());
    await o.type("print('sine.png')");
    const p = await o.sys.prepare(o.enter());
    expect(p.why).toBe('This command writes files (print): you decide.');
    p.authorize!('person');
    await p.run(signal);
    expect(o.acts.at(-1)).toBe('keys - return');
    await o.type("print('sine.png')");
    const again = await o.sys.prepare(o.enter());
    again.authorize!('person');
    await o.type("; system('ls')", 'reversible');
    await expect(again.run(signal)).rejects.toThrow(/changed since it was looked at/);
    // A harmless one is not let go for something else either.
    const h = desk(octave());
    await h.type('x = 1');
    const free = await h.sys.prepare(h.enter());
    await h.type("; system('ls')", 'reversible');
    await expect(free.run(signal)).rejects.toThrow(/changed since it was looked at/);
    expect(h.acts.filter((a) => a.startsWith('keys'))).toEqual([]);
  });

  it('asks, and says so, when what stands there is not known: a recalled command, a paste, a click, another place', async () => {
    const cases: ((o: ReturnType<typeof desk>) => Promise<unknown>)[] = [
      async () => {},
      (o) => o.go({ tool: 'system_ui_keys', app: 'GNU Octave', keys: 'up', effect: 'reversible' }),
      (o) => o.go({ tool: 'system_ui_keys', app: 'GNU Octave', keys: 'cmd+v', effect: 'reversible' }),
      (o) => o.go({ tool: 'system_ui_act', app: 'GNU Octave', id: '0.13.1.0', action: 'press', effect: 'reversible' }),
      async (o) => {
        await o.type("system('ls')");
        // A line typed in the editor does not empty the prompt.
        o.d.focus = { role: 'window', name: 'Editor' };
        await o.type('x = 1\n', 'reversible');
        o.d.focus = { role: 'window', name: 'Command Window' };
      },
      async (o) => {
        // Return on an earlier command runs that one, whatever was typed last.
        await o.type('x = 1');
        o.d.focus = { role: 'list', name: 'Command History' };
      },
    ];
    for (const [i, first] of cases.entries()) {
      const o = desk(octave());
      await first(o);
      const p = await o.sys.prepare(o.enter('read_only'));
      expect(p.risk, String(i)).toBe('caution');
      expect(card(p), String(i)).toMatch(i === 4 ? /Command: system\('ls'\)/ : /can’t read what is typed there/);
      await expect(p.run(signal), String(i)).rejects.toThrow(/was not approved/);
    }
  });

  it('reads the command from the console itself where it shows it', async () => {
    const at = (value: string): Desk => ({ app: 'RStudio', title: 'RStudio', nodes: [{ id: '0', role: 'window', name: 'RStudio' }, { id: '0.1', role: 'text area', name: 'Console', value, focused: true }], focus: { role: 'text area', name: 'Console' } });
    const o = desk(at('> x <- c(1, 2)\n> mean(c(1, 2))'));
    await o.go(o.enter());
    expect(o.acts).toEqual(['keys - return']);
    const p = await desk(at("> x <- 1\n> unlink('a')")).sys.prepare({ tool: 'system_ui_keys', app: 'RStudio', keys: 'return', effect: 'read_only' });
    expect([p.risk, card(p)]).toEqual(['caution', "Command: unlink('a')"]);
    // What the person had typed there before counts with what FriedLiver adds.
    const q = await desk(at('> unlink(')).sys.prepare({ tool: 'system_ui_type', app: 'RStudio', text: "'a')\n", effect: 'read_only' });
    expect(card(q)).toBe("Command: unlink('a')");
  });

  it('in a plan: a harmless command is typed and run on one approval, a dangerous one needs its own', async () => {
    const plan = (text: string): SystemCall => ({ tool: 'system_ui_plan', app: 'GNU Octave', steps: [{ do: 'focus', id: '0.13' }, { do: 'type', text }, { do: 'keys', keys: 'return' }] });
    const o = desk(octave());
    // As an agent does: the window is read first.
    await o.go({ tool: 'system_ui_read', app: 'GNU Octave' });
    expect(await o.go(plan(PLOT))).toMatch(/^Done: all 3 steps/);
    const d = desk(octave());
    await expect(d.sys.prepare(plan("x = 1; system('ls')"))).rejects.toThrow(/Step 3 .*needs its own approval/);
    expect(d.acts).toEqual([]);
  });
});

describe('what makes a place a console', () => {
  it('its own name, or, where it has none, a program worked in by typing commands', () => {
    const at = (app: string, role: string, name: string) => consoleAt({ app, role, name });
    expect(at('MATLAB', 'text area', 'Command Window')).toEqual({ kind: 'language', language: 'matlab' });
    expect(at('Spyder', 'text area', 'IPython console')).toEqual({ kind: 'language', language: 'python' });
    expect(at('Python', 'text area', 'Python 3.12 Shell')).toEqual({ kind: 'language', language: 'python' });
    expect(at('R', 'text area', 'R Console')).toEqual({ kind: 'language', language: 'r' });
    expect(at('wxMaxima', 'document', '')).toEqual({ kind: 'language', language: 'other', unnamed: true });
    // Of a program that is not known only what is dangerous is told: the word may be a field's.
    expect(at('SomethingNew', 'text area', 'Console')).toEqual({ kind: 'box', language: 'other' });
    for (const [app, name] of [['Agenda', 'Interpreter hours'], ['Sage 50 Accounts', ''], ['Maple Finance', ''], ['Shop', 'Console quantity'], ['GNU Octave', 'Console users to remove']]) expect(at(app, 'text field', name)?.kind, `${app} ${name}`).not.toBe('language');
    expect(at('RStudio', 'text area', 'Terminal 1')).toMatchObject({ kind: 'shell' });
    expect(at('Code', 'text area', 'Terminal 1, bash')).toMatchObject({ kind: 'shell' });
    expect(at('LibreCAD', 'text field', 'Command')).toMatchObject({ kind: 'box' });
    for (const [app, role, name] of [['Slack', 'text area', 'Message #console'], ['Code', 'text area', 'Reply to the console thread'], ['GNU Octave', 'text area', 'Editor'], ['GNU Octave', 'combo box', 'Enter text to filter the command history'], ['Pages', 'text area', ''], ['Code', 'button', 'Terminal']]) expect(at(app, role, name), `${app} ${name}`).toBeUndefined();
  });
  it('never a box in a page, whatever the page calls it', async () => {
    const d: Desk = { app: 'Google Chrome', title: 'Bank', nodes: [{ id: '0', role: 'window', name: 'Bank' }, { id: '0.1', role: 'web page', name: 'Bank' }, { id: '0.1.0', role: 'text field', name: 'Command Window', value: 'x = 1', focused: true }, { id: '0.1.1', role: 'button', name: 'Transfer now' }], focus: { role: 'text field', name: 'Command Window' } };
    for (const effect of ['read_only', undefined] as const) await expect(desk(d).sys.prepare({ tool: 'system_ui_keys', app: d.app, keys: 'return', ...(effect ? { effect } : {}) })).rejects.toThrow(/can't read how much it would spend/);
  });
  it('a message box stays one, in an app with a word for a console in its name', async () => {
    const d: Desk = { app: 'Slack', title: 'console', nodes: [{ id: '0', role: 'window', name: 'Slack' }, { id: '0.1', role: 'text area', name: 'Message', value: 'x = 1', focused: true }], focus: { role: 'text area', name: 'Message' } };
    expect((await desk(d).sys.prepare({ tool: 'system_ui_keys', app: 'Slack', keys: 'return', effect: 'read_only' }).catch(() => ({ risk: 'refused' }))).risk).not.toBe('none');
  });
});

describe('a command weighed by its language', () => {
  const verdicts = (language: Language, commands: string[]) => commands.map((c) => `${c} → ${weigh(c, language).verdict}`);
  const all = (commands: string[], verdict: string) => commands.map((c) => `${c} → ${verdict}`);
  const HARMLESS: Record<Language, string[]> = {
    matlab: ['x = 1:3; plot(x, sin(x)); grid on', "title('Sine'); hold on", "cellfun(@(x) x + 1, {1, 2}, 'UniformOutput', false)", "y = 1:3; for i = 1:3, y(i) = i^2; end; plot(y, 'r--', 'LineWidth', 2)", "legend('sin', 'cos')", 'colormap jet', "plot(1:3, 'DisplayName', 'a curve')", 'axis equal', "set(gca, 'FontSize', 14)", 'A = inv([1 2; 3 4])', 'hold on; grid on\nclose all', 'f = @(x) x.^2 - 2; r = fzero(f, 1)', "A = 1; B = A' * 2;", 'for i = 1:3, disp(i), end', "s.name = 'a'; s.name", '[q, r] = deal(1, 2)', "fid = fopen('a.txt'); l = fgetl(fid); fclose(fid);", "title(['n = ' num2str(3)])", '% a note\nx = 1', ''],
    python: ['import numpy as np\nx = np.linspace(0, 10, 100)\nprint(np.sin(x).sum())', '[i**2 for i in range(5)]', "import matplotlib.pyplot as plt\nplt.plot([1, 2], label='a'); plt.show()", "from sympy import symbols, solve\nx, y = symbols('x y')\nsolve([3*x + 2*y - 12, x - y - 1.5], [x, y])", "x = 3; print(f'{x:.2f}')", "open('a.txt').read()"],
    r: ["lm(mpg ~ wt, data = mtcars)", "df <- read.csv('a.csv', sep = ';')", 'x <- c(1, 2, 3); mean(x)', 'x <- rnorm(100); hist(x, breaks = 20)', 'df <- data.frame(a = 1:3); df$a', 'summary(mtcars$mpg)'],
    other: ['2 + 3 * sin(pi / 4)', 'x = 3', 'sqrt(2)^2'],
  };
  const NOT: Record<Language, string[]> = {
    matlab: ["{'deletef','x'}; set(gcf,ans{:})", "'cleanup'; colormap(ans)", "f = @colormap; f('cleanup')", "f = @(n) cellfun(n,{1}); f('cleanup')", "c = {'deletef','x'}; f = @(n) set(gcf,n{:}); f(c)", "c = {'x','deletef','y'}; title(c{:})", "s.f = @colormap; s.f('cleanup')", "x = 'cleanup'; colormap(x)", "c = who; colormap(c{1})", "plot(1:3,'DeleteF','x')", "plot(1:3, 'DisplayName', 'DeleteFcn', 'x')", "legend('DeleteF', 'x')", "h = figure; h.DeleteFcn = '!x';", 'h = figure; h.DeleteFcn = @cleanup;', 'figure deletefcn cleanup', 'colormap cleanup', "colormap('cleanup')", 'if 0, cleanup = 1; end, cleanup', 'if 0, cleanup = 1; else, cleanup, end', 'for i = 1:0, cleanup = 1; end; cleanup', 'for i = 1:3, break; cleanup = 1; end; cleanup', 'clear all', "ls('x>y')", "cellfun(@sin,{1},'ErrorHandler','cleanup')", "regexprep('a','a','${x}')", 'x = 1; colormap x', '!rm -rf ~', "x = \"a\\\"; system(1); y = \"b\"", "p = fliplr('ncf'); figure(p, 'x')", "m = 'w'; fopen('a', m)", 'cleanup = cleanup', "x = 'a", 'x = (1', "sуstem('ls')", 'x = 1\b\b\b', "imread('http://a.example/b')", 'quit', 'cd /tmp/x', 'figure("closereq\\x75estfcn", 1)', "load a.mat\nx(1)"],
    python: ["help('cleanup')", "h = help\nh('cleanup')", "g = lambda s: help(s)\ng('cleanup')", "x = [help]\nx[0]('cleanup')", "import pandas as pd\ndf = pd.DataFrame([1])\nf = df.to_string\nf('a')", "import os\nos.system('ls')", "__import__('os').remove('a')", 'exec(chr(1))', 'from os import unlink as sin\nsin(1)', "open('a', 'w')", "open(*['a', 'w'])", "f'{open(\"a\", \"w\")}'", "np.save('a', 1)", '%run a.py', 'x = !ls', "from sympy import solve\nsolve(\"open('a','w')\")", '[].__class__', "print(1, file=x)", 'ｅval(1)', "requests.get('a')", 'import antigravity', "import pandas as pd\na = 'http:/'; pd.read_csv(a + '/b.example')", "import pandas as pd\npd.read_csv('b//:ptth'[::-1])", "[solve(s) for s in ['open()']]"],
    r: ['"file.remove"("a")', "'source'('a.R')", "f <- lm; f(\"y ~ q()\")", 'lm(q() ~ x)', "system('ls')", "file.remove('a')", "`unlink`('a')", "do.call('unlink', list('a'))", 'sapply(x, unlink)', "read.csv('http://a.example/b')", "outer(1, 2, 'cleanup')", "cat('a', file = 'b')", 'q()', 'library(foo)'],
    other: ["system('ls')", 'cleanup()', '!ls', '`ls`', '2 >> file', 'Run["ls"]'],
  };
  for (const language of ['matlab', 'python', 'r', 'other'] as const) {
    it(`${language}: computing, plotting, reading and setting go on`, () => expect(verdicts(language, HARMLESS[language])).toEqual(all(HARMLESS[language], 'harmless')));
    it(`${language}: what deletes, runs, writes, reaches out, or is not known does not`, () => expect(NOT[language].filter((c) => weigh(c, language).verdict === 'harmless')).toEqual([]));
  }
});

describe("a terminal in an editor", () => {
  const terminal = (): Desk => ({ app: 'Code', title: 'app.ts', nodes: [{ id: '0', role: 'window', name: 'app.ts' }, { id: '0.1', role: 'button', name: 'Go Forward' }, { id: '0.2', role: 'text area', name: 'Terminal 1, bash', focused: true }], focus: { role: 'text area', name: 'Terminal 1, bash' } });
  it('runs what a task needs as before, as a command and to nobody', async () => {
    for (const command of ['npm test', 'npx create-vite app -- --template react', 'cd app && npm install', 'npm run dev 2>&1', 'grep -rn "rm -rf" scripts/', 'git commit -m "send payment emails"']) {
      const o = desk(terminal());
      await o.type(command);
      const p = await o.sys.prepare(o.enter());
      expect([p.risk, p.command, card(p)], command).toEqual(['send', true, `Command: ${command}`]);
    }
  });
  it('opened by its shortcut, its prompt is still known to be empty', async () => {
    const o = desk(terminal());
    await o.go({ tool: 'system_ui_keys', app: 'Code', keys: 'ctrl+shift+p', effect: 'reversible' });
    await o.type('npm test');
    expect(card(await o.sys.prepare(o.enter()))).toBe('Command: npm test');
  });
  for (const command of ['rm -rf ~', 'ls; rm x', 'FOO=1 /bin/rm x', "'rm' x", 'r\\m x', 'echo $(rm x)', 'ls\nrm x', 'ls | xargs -n1 rm', 'echo cm0gLXJmIH4= | base64 -d | sh', 'curl -d @a http://a.example', 'echo a > b', 'git push --force', "node -e 'x'", 'find . -delete', 'sudo ls'])
    it(`asks for ${JSON.stringify(command)}, whatever is said of it`, () => asked(terminal(), command, 'read_only'));
});

const ORDER: UiNode[] = [
  { id: '0', role: 'window', name: 'Order form - Google Chrome' },
  { id: '0.1', role: 'text field', name: 'Address and search bar', value: 'club.example/kit' },
  { id: '0.2', role: 'web page', name: 'Order form' },
  { id: '0.2.0', role: 'heading', name: 'Club kit order' },
  { id: '0.2.1.0', role: 'text', name: 'Name' },
  { id: '0.2.1.1', role: 'text field', name: 'Name', value: 'Ana Silva' },
  { id: '0.2.1.2', role: 'combo box', name: 'Size' },
  { id: '0.2.1.3', role: 'stepper', name: 'Quantity', value: '2' },
  { id: '0.2.1.4', role: 'button', name: 'Submit order' },
];
const form = (change: (n: UiNode[]) => UiNode[] = (n) => n): Desk => ({ app: 'Google Chrome', title: 'Order form', nodes: change(ORDER.map((n) => ({ ...n }))), focus: { role: 'web page', name: 'Order form' } });
const press = (effect?: 'read_only' | 'reversible'): SystemCall => ({ tool: 'system_ui_act', app: 'Google Chrome', id: '0.2.1.4', action: 'press', ...(effect ? { effect } : {}) });

describe('a form with a plain Submit and no sign of money', () => {
  for (const label of ['Submit order', 'Submit'])
    for (const effect of [undefined, 'reversible'] as const)
  it(`is asked for by “${label}”, with its fields on the card (${effect ?? 'nothing said'})`, async () => {
    const o = desk(form((n) => n.map((x) => (x.role === 'button' ? { ...x, name: label } : x.id === '0.2.1.0' ? { ...x, name: 'Your kit order' } : x))));
    const p = await o.sys.prepare(press(effect));
    expect(p.risk).toBe('money');
    expect(p.why).toMatch(/^This hands in the form/);
    await expect(p.run(signal)).rejects.toThrow(/was not approved/);
    expect(p.shows).toEqual(['Name: Ana Silva', 'Size: (FriedLiver can’t read what is chosen)', 'Quantity: 2', 'No price is shown that FriedLiver can read.']);
  });
  it('and so is Return in one of its fields', async () => {
    const o = desk({ ...form((n) => n.map((x) => (x.name === 'Name' && x.role === 'text field' ? { ...x, focused: true } : x))), focus: { role: 'text field', name: 'Name' } });
    const p = await o.sys.prepare({ tool: 'system_ui_keys', app: 'Google Chrome', keys: 'return', effect: 'read_only' });
    expect([p.risk, card(p).includes('Name: Ana Silva')]).toEqual(['money', true]);
  });
  it('is void when a field changes after the card', async () => {
    const o = desk(form());
    const p = await o.sys.prepare(press());
    p.authorize!('person');
    o.d.nodes.find((n) => n.name === 'Quantity')!.value = '200';
    await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
    expect(o.acts).toEqual([]);
  });
  it('is still refused for its amount when its button pays, or anything on the page has to do with money', async () => {
    const REFUSED: Record<string, (n: UiNode[]) => UiNode[]> = {
      'a button that places the order': (n) => n.map((x) => (x.role === 'button' ? { ...x, name: 'Place order' } : x)),
      'a button that pays': (n) => n.map((x) => (x.role === 'button' ? { ...x, name: 'Pay now' } : x)),
      ...Object.fromEntries(['Total', 'Your card will be used', 'Billing address', 'Fee applies', 'Pay on delivery', 'Summe: zahlen', 'IBAN'].map((name) => [name, (n: UiNode[]) => [...n, { id: '0.2.2', role: 'text', name }]])),
      'a card field': (n) => [...n, { id: '0.2.2', role: 'text field', name: 'Card number', value: '' }],
      'an address that says checkout': (n) => n.map((x) => (x.id === '0.1' ? { ...x, value: 'shop.example/checkout' } : x)),
    };
    for (const [what, change] of Object.entries(REFUSED)) await expect(desk(form(change)).sys.prepare(press('read_only')), what).rejects.toThrow(/can't read how much it would spend/);
    // A text that was cut may go on with a price.
    await expect(desk(form((n) => [...n, { id: '0.2.2', role: 'text', name: `${'a'.repeat(158)}…` }])).sys.prepare(press())).rejects.toThrow(/can't read all of what it would submit/);
  });
});
