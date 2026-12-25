// What "Do it" lets an agent do without a card, from the first real run of the Linux chores (docs/CHORES.md): a file the
// person asked to change is changed, a shortcut of a plan may open the field the plan then types in, and a refusal says why.
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { instructionsFor } from '../src/bridge/mcp';
import { DOIT_INSTRUCTIONS } from '../src/shared/appControlMode';
import { keysRefusal, parseKeys } from '../src/shared/system';

const signal = new AbortController().signal;

/** An app whose Ctrl+S opens a dialog with a name field that has the keyboard. */
function app(mode: 'doit' | 'careful', field: object = { role: 'text field', name: 'Name:', dialog: true }) {
  const typed: string[] = [];
  let open = false;
  const sys = new SystemControl({
    platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiSettleMs: 0, uiHelper: '/app/bin/friedliver-ui',
    appControl: () => mode,
    run: async (e: Exec): Promise<ExecResult> => {
      const [cmd] = e.args;
      if (cmd === 'keys') open = true;
      if (cmd === 'type') typed.push(e.input ?? '');
      const said = cmd === 'apps' ? { apps: [{ name: 'Notes', pid: 701, path: '/usr/bin/notes' }], windows: [{ id: 5, app: 'Notes', pid: 701, title: 'Notes' }] }
        : cmd === 'focused' ? (open ? field : { role: 'text area', name: 'Body' })
        : cmd === 'read' ? { title: 'Notes', nodes: [{ id: '0', role: 'window', name: open ? 'Save' : 'Notes' }] } : { ok: true };
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...said })}\n`, stderr: '' };
    },
  });
  const plan = async () => (await sys.prepare({ tool: 'system_ui_plan', app: 'Notes', steps: [{ do: 'keys', keys: 'ctrl+s' }, { do: 'type', text: 'list.txt' }] })).run(signal);
  return { typed, plan };
}

describe('a plan that opens a field with a shortcut and types in it', () => {
  it('goes on in Do it, where no card named a field', async () => {
    const a = app('doit');
    expect(await a.plan()).toMatch(/^Done: all 2 steps/);
    expect(a.typed).toEqual(['list.txt']);
  });

  it('stops in Careful: the card named another field', async () => {
    const a = app('careful');
    expect(await a.plan()).toMatch(/^Stopped at step 2 of 2/);
    expect(a.typed).toEqual([]);
  });

  it('never types into a password field, in either', async () => {
    for (const mode of ['doit', 'careful'] as const) for (const field of [{ secure: true }, { role: 'text field', name: 'Password' }]) {
      const a = app(mode, field);
      await a.plan().catch(() => {});
      expect(a.typed, mode).toEqual([]);
    }
  });
});

describe('getting on without handing the task back', () => {
  it('the last step that was asked for is taken, and FriedLiver asks there; a refusal or a no ends it', () => {
    expect(DOIT_INSTRUCTIONS).toMatch(/asked for something to be sent, handed in or requested at no cost, do that last step too: .*effect "irreversible"\. Where they must decide, FriedLiver asks them at that press/);
    expect(DOIT_INSTRUCTIONS).toMatch(/unless what is there is not what they asked for \(another receiver, a price\)/);
    expect(DOIT_INSTRUCTIONS).toMatch(/refused or they say no, that is the end of it: .* try no other way to it/);
    // Money still stops before its last button.
    expect(DOIT_INSTRUCTIONS).toMatch(/spends money \(fill everything in first, then stop at the last button and say the price\)/);
  });
  it('files are copied and moved in the file manager where there is no tool for it', () => {
    const told = instructionsFor([{ name: 'system_open' }]);
    expect(told).toMatch(/copy, move or rename them in the file manager/);
    expect(told).toMatch(/what you lack, never about what was refused/);
  });
});

describe('files', () => {
  it('are changed when that is what was asked, and never overwritten otherwise', () => {
    expect(DOIT_INSTRUCTIONS).toMatch(/asks for a file itself to be changed .* change that file and save it under its own name/);
    expect(DOIT_INSTRUCTIONS).toMatch(/Otherwise never overwrite the user's original file/);
  });

  it('an app named is the one used; a kind of app is any installed one, without asking which', () => {
    expect(DOIT_INSTRUCTIONS).toMatch(/names an app .* use exactly that one; when they name a kind \("the calculator", .*\), pick an installed one/);
  });

  // A Linux desktop is made up here, with this computer's own paths: not on Windows, whose paths Linux does not take.
  it.skipIf(process.platform === 'win32')('with source code open in a named text editor only, never in the default app, a terminal or a browser', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-code-'));
    const file = path.join(dir, 'greet.py');
    writeFileSync(file, 'print(1)\n');
    for (const [n, name] of [['geany', 'Geany'], ['xterm', 'XTerm'], ['chrome', 'Google Chrome'], ['inkscape', 'Inkscape']]) writeFileSync(path.join(dir, `${n}.desktop`), `[Desktop Entry]\nType=Application\nName=${name}\nExec=${n} %F\n`);
    const runs: Exec[] = [];
    const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [dir], uiHelper: '/app/bin/friedliver-ui', openWaitMs: 0, run: async (e) => (runs.push(e), { code: 0, stdout: '{"trusted": true, "ok": true}\n', stderr: '' }) });
    await (await sys.prepare({ tool: 'system_open', path: file, in: 'Geany' })).run(signal);
    expect(runs.some((r) => r.args.includes(file))).toBe(true);
    await expect(sys.prepare({ tool: 'system_open', path: file })).rejects.toThrow(/not \.py files .*name a plain text editor/);
    for (const name of ['XTerm', 'Google Chrome']) await expect(sys.prepare({ tool: 'system_open', path: file, in: name }), name).rejects.toThrow();
    const script = path.join(dir, 'run.sh');
    writeFileSync(script, 'echo hi\n');
    await expect(sys.prepare({ tool: 'system_open', path: script, in: 'Geany' })).rejects.toThrow(/not \.sh files/);
    // A drawing opens in a drawing app, which runs nothing in it; never in a browser or the default app.
    const logo = path.join(dir, 'logo.svg');
    writeFileSync(logo, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await (await sys.prepare({ tool: 'system_open', path: logo, in: 'Inkscape' })).run(signal);
    expect(runs.at(-1)!.args).toContain(logo);
    await expect(sys.prepare({ tool: 'system_open', path: logo })).rejects.toThrow(/or a drawing app/);
    await expect(sys.prepare({ tool: 'system_open', path: logo, in: 'Google Chrome' })).rejects.toThrow(/not \.svg files/);
    await expect(sys.prepare({ tool: 'system_open', path: script, in: 'Inkscape' })).rejects.toThrow(/not \.sh files/);
  });
});

describe('keys that are not sent', () => {
  it('say why, and what to do instead', () => {
    expect(keysRefusal('ctrl+w')).toMatch(/closes, quits or switches windows.*system_ui_act/);
    expect(keysRefusal('a')).toMatch(/system_ui_type/);
    // Other names for the same keys; what they close stays refused under any name.
    expect(parseKeys('BackSpace')).toEqual({ mods: [], key: 'delete' });
    expect(parseKeys('ctrl+Next')).toEqual({ mods: ['ctrl'], key: 'pagedown' });
    expect(parseKeys('ctrl+alt+del')).toBeUndefined();
    expect(parseKeys('ctrl+esc')).toBeUndefined();
    expect(parseKeys('constructor')).toBeUndefined();
    expect(keysRefusal('ctrl+banana')).toMatch(/"banana" is not a key/);
    for (const k of ['ctrl+s', 'escape', 'shift+tab', 'f5']) expect(keysRefusal(k), k).toBe('');
    for (const k of ['ctrl+w', 'alt+f4', 'ctrl+q', 'a', 'x+y']) expect(!!keysRefusal(k), k).toBe(!parseKeys(k));
  });
});
