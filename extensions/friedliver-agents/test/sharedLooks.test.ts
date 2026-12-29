// Looks at a window that a card's steps share, and the look after a command: faster, and never on what was there before.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { PS, PS_LOADER, SystemControl, type Exec, type ExecResult } from '../src/host/system';

const signal = new AbortController().signal;
const answer = (v: object): ExecResult => ({ code: 0, stdout: JSON.stringify(v), stderr: '' });

describe('a plan on Windows', () => {
  it('says on its card who a message goes to, read once the app is in front, though the window was read behind it before', async () => {
    let front = false;
    const looks: string[] = [];
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      env: { SystemRoot: 'C:\\Windows' },
      appControl: () => 'careful',
      run: async (e: Exec) => {
        const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
        const script = command === PS_LOADER ? Buffer.from(e.input!.split('\n')[0], 'base64').toString('utf8') : command;
        const call = /\[FlUi\]::(\w+)\(/.exec(script)?.[1];
        if (script.trim().endsWith(PS.focus.trim())) {
          front = true;
          looks.push('in front');
          return answer({});
        }
        if (!call) return answer([{ id: 7, name: 'Slack', title: 'Ana | Slack' }]);
        if (call === 'PtFocused') return answer(front ? { role: 'text field', name: 'Message Ana', frame: [1, 2, 3, 4], dialog: false } : { none: true });
        if (call !== 'Read') return answer({ ok: true });
        looks.push('read');
        return answer({ trusted: true, title: 'Ana | Slack', nodes: [{ id: '0', role: 'window', name: 'Ana | Slack' }, { id: '0.1', role: 'text field', name: 'Message Ana', value: '', focused: front }, { id: '0.2', role: 'text', name: 'Ana' }] });
      },
    });
    const p = await sys.prepare({ tool: 'system_ui_plan', app: 'Slack', steps: [{ do: 'type', text: 'Hi\n', effect: 'reversible' }, { do: 'type', text: 'there', effect: 'reversible' }] });
    const card = [p.text, ...(p.shows ?? [])].join('\n');
    expect(looks.slice(looks.indexOf('in front'))).toContain('read');
    expect(card).toMatch(/To: Ana/);
    expect(card).toMatch(/Message: Hi/);
  });
});

describe('after a command in a console', () => {
  /** Octave on Linux, whose window `after` the typing is told by how long it is held still for (0: not at all). */
  function octave(after: (settle: number) => object) {
    let typed = false;
    const settles: number[] = [];
    const place = { role: 'text area', name: 'Command Window' };
    const sys = new SystemControl({
      platform: 'linux',
      env: { DISPLAY: ':0' },
      home: '/nonexistent-home',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiHelper: '/a/friedliver-ui',
      uiSettleMs: 0,
      appControl: () => 'doit',
      run: async (e: Exec) => {
        const [cmd] = e.args;
        if (cmd === 'apps') return answer({ apps: [{ name: 'GNU Octave', pid: 7, path: '/x' }], windows: [{ id: 1, pid: 7, app: 'GNU Octave', title: 'Octave' }] });
        if (cmd === 'focused' || cmd === 'describe') return answer(place);
        if (cmd === 'type') typed = true;
        if (cmd !== 'read') return answer({ ok: true });
        if (typed) settles.push(Number(e.args[6] ?? 0));
        return answer(typed ? after(Number(e.args[6] ?? 0)) : shows('>> ', 'Ready'));
      },
    });
    (sys as unknown as { startedHere: Set<number> }).startedHere.add(7);
    return {
      settles,
      read: async () => (await sys.prepare({ tool: 'system_ui_read', app: 'GNU Octave' })).run(signal),
      type: async () => {
        const p = await sys.prepare({ tool: 'system_ui_type', app: 'GNU Octave', text: 'disp(123)\n' });
        if (p.demand) p.authorize!('person');
        return p.run(signal);
      },
    };
  }
  const shows = (prompt: string, status: string) => ({
    title: 'Octave',
    nodes: [
      { id: '0', role: 'window', name: 'Octave' },
      { id: '0.1', role: 'text area', name: 'Command Window', value: prompt, focused: true },
      { id: '0.2', role: 'text', name: status },
    ],
  });

  it('a window that changed is not waited for until it holds still', async () => {
    const o = octave(() => shows('>> disp(123)\n123\n>> ', 'Ready'));
    await o.read();
    expect(await o.type()).toMatch(/^Typed 10 characters in GNU Octave/);
    expect(o.settles).toEqual([400]);
  });

  it('one where nothing came of it is looked at as long as after any step, and said not to be confirmed', async () => {
    const o = octave((settle) => shows('>> ', settle ? 'Ready' : 'Busy'));
    await o.read();
    expect(await o.type()).toMatch(/^Not confirmed/);
    expect(o.settles).toEqual([400, 1500]);
  });

  it('a console never read before is looked at all the same: a window that closed is told', async () => {
    const o = octave(() => ({ error: 'window-gone' }));
    expect(await o.type()).toMatch(/The window it was in closed/);
  });
});
