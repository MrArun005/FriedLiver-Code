// A plan on Linux asks less and checks as much: its card's controls in one request, each control checked by the helper
// in the request that acts on it, and the app's identity used again only while it is certain (host/system.ts).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { parseOutline } from '../src/shared/outline';
import { wentHow } from '../src/shared/savedJobs';

const UI = '/app/bin/friedliver-ui';
type Control = { role: string; name: string; value?: string; dialog?: string };

/** A calculator as the helper sees it: `press` lists what was really pressed. */
function desk(controls: Record<string, Control>, over: { app?: string; onPress?: (id: string) => void; notifies?: boolean; answer?: (cmd: string, e: Exec) => object | undefined; cut?: string } = {}) {
  /** `gone`: the window worked in closed; the app's other one answers once it is not asked for by number. */
  const state = { gone: false, card: 'ok' as 'ok' | 'nocard', controls, pressed: [] as string[], runs: [] as Exec[], start: '100', apps: [{ name: over.app ?? 'Calc', pid: 701, path: '/usr/bin/calc' }] };
  const described = (id: string) => {
    const c = state.controls[id];
    return c ? { trusted: true, role: c.role, name: c.name, secure: false, disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: c.dialog ?? '', default: '' } : { trusted: true, error: 'gone' };
  };
  const answer = (e: Exec): object => {
    const [cmd, , ...rest] = e.args;
    const own = over.answer?.(cmd!, e);
    if (own) return own;
    if (cmd === 'say') return state.card === 'ok' ? { trusted: true, ok: true } : { trusted: true, error: 'nocard' };
    if (cmd === 'apps') return { apps: state.apps, windows: state.apps.map((a, i) => ({ id: 50 + i, app: a.name, pid: a.pid, title: a.name })) };
    if (cmd === 'read' && state.gone && e.env?.FL_UI_WINDOW === '50') return { trusted: true, error: 'window-gone' };
    if (cmd === 'read') return { trusted: true, title: 'Calc', window: '50', windows: ['50'], nodes: Object.entries(state.controls).map(([id, c]) => ({ id, role: c.role, name: c.name, ...(c.value ? { value: c.value } : {}) })) };
    if (cmd === 'describe') return rest.length > 1 ? { trusted: true, many: Object.fromEntries(rest.map((id) => [id, described(id)])) } : described(rest[0]);
    if (cmd === 'act') {
      const now = described(rest[0]);
      if ('error' in now) return now;
      if (e.env?.FL_UI_EXPECT && JSON.stringify(now) !== JSON.stringify(JSON.parse(e.env.FL_UI_EXPECT))) return { trusted: true, error: 'changed' };
      state.pressed.push(state.controls[rest[0]]!.name);
      over.onPress?.(rest[0]);
    }
    return { trusted: true, ok: true };
  };
  const sys = new SystemControl({
    platform: 'linux',
    env: { DISPLAY: ':99', PATH: '/usr/bin' },
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiSettleMs: 0,
    uiHelper: UI,
    appControl: () => 'doit',
    processStart: () => state.start,
    run: async (e): Promise<ExecResult> => {
      state.runs.push(e);
      if (e.file.endsWith('notify-send')) return { code: over.notifies ? 0 : 1, stdout: '', stderr: '' };
      // `cut`: the helper is ended while it does this, so it says nothing.
      if (over.cut && e.args[0] === over.cut) return { code: null, stdout: '', stderr: '' };
      return { code: 0, stdout: `${JSON.stringify(answer(e))}\n`, stderr: '' };
    },
  });
  const count = (cmd: string) => state.runs.filter((r) => r.args[0] === cmd).length;
  const signal = new AbortController().signal;
  const read = async () => (await sys.prepare({ tool: 'system_ui_read', app: state.apps[0]!.name })).run(signal);
  const plan = (ids: string[]) => sys.prepare({ tool: 'system_ui_plan', app: state.apps[0]!.name, steps: ids.map((id) => ({ do: 'press' as const, id, effect: 'reversible' as const })) });
  return { sys, state, count, read, plan, signal };
}
const keys = (): Record<string, Control> => ({ '0.1': { role: 'button', name: 'One' }, '0.2': { role: 'button', name: 'Two' }, '0.3': { role: 'button', name: 'Three' } });

describe('a plan on Linux', () => {
  it('describes its controls once for the card, and checks each in the request that presses it', async () => {
    const d = desk(keys());
    await d.read();
    const p = await d.plan(['0.1', '0.2', '0.3']);
    expect(p.text).toContain('1. Press button “One”');
    expect(p.text).toContain('3. Press button “Three”');
    expect(d.count('describe')).toBe(1);
    expect(await p.run(d.signal)).toMatch(/^Done: all 3 steps/);
    expect(d.state.pressed).toEqual(['One', 'Two', 'Three']);
    expect(d.count('describe')).toBe(1);
    for (const r of d.state.runs.filter((x) => x.args[0] === 'act')) expect(JSON.parse(r.env!.FL_UI_EXPECT!)).toMatchObject({ role: 'button', window: 'aaaaaaaaaaaaaaaa' });
  });

  it('says so when the window reads the same after the last step', async () => {
    const same = desk(keys());
    await same.read();
    expect(await (await same.plan(['0.1', '0.2'])).run(same.signal)).toMatch(/^Done: all 2 steps in Calc\. The window reads the same as before them/);
    const moved = desk(keys(), { onPress: () => (moved.state.controls['0.9'] = { role: 'text', name: '12' }) });
    await moved.read();
    expect(await (await moved.plan(['0.1', '0.2'])).run(moved.signal)).toMatch(/^Done: all 2 steps in Calc\.\n/);
  });

  it('says so too when the plan ends in a wait, which used to pass for done', async () => {
    const wait = { do: 'wait' as const, ms: 1 };
    const press = { do: 'press' as const, id: '0.1', effect: 'reversible' as const };
    const same = desk(keys());
    await same.read();
    expect(await (await same.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps: [press, wait] })).run(same.signal)).toMatch(/^Done: all 2 steps in Calc\. The window reads the same as before them/);
    const moved = desk(keys(), { onPress: () => (moved.state.controls['0.9'] = { role: 'text', name: '12' }) });
    await moved.read();
    expect(await (await moved.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps: [press, wait] })).run(moved.signal)).toMatch(/^Done: all 2 steps in Calc\.\n/);
    // A plan that only waits is not expected to change anything.
    expect(await (await same.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps: [wait] })).run(same.signal)).toMatch(/^Done: all 1 steps in Calc\.\n/);
  });

  // LibreCAD's Save box, 3 of 3 in the benchmark's traces: still up at the check's first look, gone at its next. The
  // plan was refused with "Nothing was done" though the drawing was saved, and the agent went to look for it.
  it('tells a step as done where its window closes while it is checked', async () => {
    const run = async (title: string, then: object[] = [], how: 'expect' | 'wait' = 'expect', open = true) => {
      let looks = 0;
      const d = desk(keys(), {
        answer: (cmd, e) => {
          if (cmd !== 'read' || !d.state.pressed.length) return undefined;
          if (e.env?.FL_UI_WINDOW === '50') return ++looks > 1 ? { trusted: true, error: 'window-gone' } : { trusted: true, title: 'Save As', window: '50', windows: ['50'], nodes: [{ id: '0.1', role: 'button', name: 'One' }] };
          return open ? { trusted: true, title: 'plate.dxf - Calc', window: '51', windows: ['51'], nodes: [{ id: '0.1', role: 'button', name: 'One' }] } : { trusted: true, error: 'no-window' };
        },
      });
      await d.read();
      const press = { do: 'press', id: '0.1', effect: 'reversible' };
      const steps = [...(how === 'expect' ? [{ ...press, expect: { title } }] : [press, { do: 'wait', ms: 900, expect: { title } }]), ...then];
      const said = await (await d.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps } as never)).run(d.signal);
      return { said, pressed: d.state.pressed };
    };
    const saved = await run('plate');
    expect(saved.said).toMatch(/^Done: all 1 steps in Calc\. The window they were in closed\./);
    expect(saved.said).toContain('plate.dxf');
    expect((await run('plate', [], 'wait')).said).toMatch(/^Done: all 2 steps in Calc\. The window they were in closed\./);
    // Not what was expected, or no window left to look at: the step was done all the same, and is not said not to be.
    for (const other of [await run('other'), await run('plate', [], 'expect', false)]) {
      expect(other.said).toMatch(/^Stopped at step 1 of 1: after “Press button “One”/);
      expect(other.said).not.toContain('Nothing was done');
      expect(other.pressed).toEqual(['One']);
    }
    // A step after it was meant for the window that closed: never done in the app's other one.
    for (const how of ['expect', 'wait'] as const) {
      const more = await run('plate', [{ do: 'press', id: '0.1', effect: 'reversible' }], how);
      expect(more.said).toMatch(/^Stopped at step \d of \d.*the window it was in closed, and Calc shows what step \d expects\. Step \d was meant for the window that closed, so it was not done\./);
      expect(more.pressed).toEqual(['One']);
    }
  });

  it('says that the last cell of a sheet is still open, which a save would leave out', async () => {
    const run = async (app: string, text: string) => {
      const d = desk({ '0.1': { role: 'text field', name: 'Cell' } }, { app, answer: (cmd) => (cmd === 'focused' ? { trusted: true, role: 'table', name: 'Sheet1', frame: [0, 0, 9, 9] } : cmd === 'type' ? { trusted: true, ok: true, unchecked: true, drew: true } : undefined) });
      await d.read();
      return (await d.sys.prepare({ tool: 'system_ui_plan', app, steps: [{ do: 'type', text, effect: 'reversible' }] })).run(d.signal);
    };
    expect(await run('Gnumeric', '10')).toMatch(/^Done: all 1 steps in Gnumeric\. If the last text went into a cell, that cell is still open: press Return/);
    expect(await run('Gnumeric', '10\n')).not.toContain('still open');
    expect(await run('Mousepad', '10')).not.toContain('still open');
  });

  it('goes on to a button that an earlier step turns on (Save, once the name is in), and weighs it when it gets there', async () => {
    const run = async (name: string, on: boolean, effect: 'reversible' | 'unknown' = 'reversible') => {
      const controls: Record<string, Control> = { '0.1': { role: 'text field', name: 'Name:' }, '0.2': { role: 'button', name } };
      let filled = false;
      const d = desk(controls, {
        app: 'Depot',
        answer: (cmd, e) => {
          if (cmd === 'act' && e.args[3] === 'set') return ((filled = true), (controls['0.1'].value = 'a.txt'), { trusted: true, ok: true });
          const of = (id: string) => ({ trusted: true, role: controls[id].role, name: controls[id].name, secure: false, disabled: id === '0.2' && !(filled && on), window: 'aaaaaaaaaaaaaaaa', dialog: '', default: '' });
          if (cmd === 'describe' && e.args[2] !== '-') return e.args.length > 3 ? { trusted: true, many: Object.fromEntries(e.args.slice(2).map((id) => [id, of(id)])) } : of(e.args[2]);
          return undefined;
        },
      });
      await d.read();
      const p = await d.sys.prepare({ tool: 'system_ui_plan', app: 'Depot', steps: [{ do: 'set_value', id: '0.1', value: 'a.txt', effect: 'reversible' }, { do: 'press', id: '0.2', effect }] });
      return { text: p.text, said: await p.run(d.signal), pressed: d.state.pressed };
    };
    const saved = await run('Save', true);
    expect(saved.text).toContain('2. press #0.2 (button “Save”, off now: checked when it is reached)');
    expect(saved.said).toMatch(/^Done: all 2 steps/);
    expect(saved.pressed).toEqual(['Save']);
    // Never turned on, or one that would have been asked for on its own: not pressed.
    const never = await run('Save', false);
    expect(never.said).toMatch(/^Stopped at step 2 of 2 \(steps 1–1 were done\): #0\.2 is disabled in Depot right now/);
    expect(never.pressed).toEqual([]);
    for (const name of ['Pay now', 'Delete', 'Send']) {
      const r = await run(name, true, name === 'Delete' ? 'unknown' : 'reversible');
      expect(r.said, name).toMatch(/^Stopped at step 2 of 2/);
      expect(r.pressed, name).toEqual([]);
    }
  });

  it('ends a plain wait when the helper sees that the window changed and holds still, says so, and does not wait again after it', async () => {
    const wait = (ms: number) => ({ do: 'wait' as const, ms });
    const press = { do: 'press' as const, id: '0.1', effect: 'reversible' as const };
    const run = async (ended: boolean | undefined, steps: object[]) => {
      const d = desk(keys(), { answer: (cmd) => (cmd === 'settled' ? (ended === undefined ? { trusted: true, error: 'window-gone' } : { trusted: true, ok: true, ended }) : undefined) });
      await d.read();
      const t = Date.now();
      const said = await (await d.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps } as never)).run(d.signal);
      return { said, ms: Date.now() - t, asked: d.state.runs.filter((r) => r.args[0] === 'settled').map((r) => r.args.slice(2)), pressed: d.state.pressed };
    };
    const ready = await run(true, [wait(9000), wait(9000), press]);
    expect(ready.ms).toBeLessThan(1500);
    expect(ready.said).toMatch(/^Done: all 3 steps in Calc\..* The wait of step 1 ended after 0\.\d s of 9, as the window had changed and held still; step 2, another wait, was not needed\./);
    expect(ready.asked).toEqual([['9000', 'any']]);
    expect(ready.pressed).toHaveLength(1);
    // Whatever goes to what has the keyboard waits for another window, not for any change.
    expect((await run(true, [wait(9000), { do: 'keys', keys: 'escape', effect: 'read_only' }])).asked).toEqual([['9000', 'window']]);
    // Nothing changed, or the helper cannot tell: the whole time, as before.
    for (const ended of [false, undefined]) {
      const whole = await run(ended, [wait(1000), wait(1000)]);
      expect(whole.ms, String(ended)).toBeGreaterThanOrEqual(1990);
      expect(whole.said, String(ended)).toMatch(/^Done: all 2 steps in Calc\.\n/);
    }
  });

  it('reads the app’s next window when the plan closed the one it was in', async () => {
    const d = desk(keys(), { onPress: () => (d.state.gone = true) });
    await d.read();
    const steps = [{ do: 'press' as const, id: '0.1', effect: 'reversible' as const }, { do: 'wait' as const, ms: 1 }];
    const said = await (await d.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps })).run(d.signal);
    expect(said).toMatch(/The window it was in closed\. Calc's window now:/);
    expect(said).not.toContain('could not be read');
  });

  it('says how far it got when the app takes no such action, and nothing of it counts as begun', async () => {
    const d = desk(keys(), { answer: (cmd, e) => (cmd === 'act' && e.args[2] === '0.3' ? { trusted: true, error: 'that control does not take this action' } : undefined) });
    await d.read();
    const said = await (await d.plan(['0.1', '0.2', '0.3'])).run(d.signal);
    expect(said).toMatch(/^Stopped at step 3 of 3 \(steps 1–2 were done.*\): The app did not take it: that control does not take this action/);
    expect(d.state.pressed).toHaveLength(2);
    expect(wentHow(said)).toBe('not');
  });

  it('no key goes to another window of the app once the plan closed the one it was in', async () => {
    for (const app of ['Files', 'Mousepad', 'Visual Studio Code'])
      for (const keys of ['delete', 'shift+forwarddelete', 'return', 'space', 'escape'])
        for (const wait of [[], [{ do: 'wait' as const, ms: 1 }]]) {
          const d = desk({ '0.1': { role: 'button', name: 'Save' }, '0.2': { role: 'text field', name: 'Name' } }, {
            app,
            onPress: () => (d.state.gone = true),
            answer: (cmd, e) => (d.state.gone && cmd !== 'apps' && e.env?.FL_UI_WINDOW === '50' ? { trusted: true, error: 'window-gone' } : undefined),
          });
          await d.read();
          const steps = [{ do: 'press' as const, id: '0.1', effect: 'reversible' as const }, ...wait, { do: 'keys' as const, keys, effect: 'reversible' as const }];
          const said = await d.sys.prepare({ tool: 'system_ui_plan', app, steps }).then((x) => x.run(d.signal)).catch((e: Error) => e.message);
          // One that asks for the closed window by its number is refused there.
          expect(d.state.runs.filter((r) => r.args[0] === 'keys' && r.env?.FL_UI_WINDOW !== '50').length, `${app}, ${keys}: ${said.slice(0, 200)}`).toBe(0);
          expect(said, `${app}, ${keys}`).not.toMatch(/^Done/);
        }
  });

  it('presses nothing where another control took the place of the approved one', async () => {
    const d = desk(keys(), { onPress: (id) => id === '0.1' && (d.state.controls['0.2'] = { role: 'button', name: 'Delete everything' }) });
    await d.read();
    const said = await (await d.plan(['0.1', '0.2', '0.3'])).run(d.signal);
    expect(said).toMatch(/^Stopped at step 2 of 3/);
    expect(d.state.pressed).toEqual(['One']);
  });

  it('presses nothing when a dialog came up around the control, or it is gone', async () => {
    const dialog = desk(keys(), { onPress: () => (dialog.state.controls['0.2'] = { role: 'button', name: 'Two', dialog: 'Delete all your files?' }) });
    await dialog.read();
    expect(await (await dialog.plan(['0.1', '0.2'])).run(dialog.signal)).toMatch(/^Stopped at step 2 of 2/);
    expect(dialog.state.pressed).toEqual(['One']);
    const gone = desk(keys(), { onPress: () => delete gone.state.controls['0.2'] });
    await gone.read();
    expect(await (await gone.plan(['0.1', '0.2'])).run(gone.signal)).toMatch(/^Stopped at step 2 of 2.*not there any more/s);
    expect(gone.state.pressed).toEqual(['One']);
  });

  it('still refuses a step that needs its own approval, before anything is pressed', async () => {
    const d = desk({ ...keys(), '0.3': { role: 'button', name: 'Pay now' } });
    await d.read();
    await expect(d.plan(['0.1', '0.2', '0.3'])).rejects.toThrow(/Step 3 .*needs its own approval/);
    expect(d.state.pressed).toEqual([]);
  });

  it('stops at once when the person stops it, with nothing more pressed', async () => {
    const d = desk(keys(), { onPress: () => d.sys.stop() });
    await d.read();
    await expect((await d.plan(['0.1', '0.2', '0.3'])).run(d.signal)).rejects.toThrow(/Stopped/);
    expect(d.state.pressed).toEqual(['One']);
  });
});

describe('a text of several lines, read on one', () => {
  it('says how many it is, and a line break added is a change', async () => {
    const d = desk({ '0.1': { role: 'text area', name: '', value: 'close the gate\nmind the dog' }, '0.2': { role: 'button', name: 'Split' } }, { onPress: () => (d.state.controls['0.1'].value = 'close\nthe gate\nmind the dog') });
    const said = await d.read();
    expect(said).toContain('#0.1 text area = "close the gate\\nmind the dog" (2 lines)');
    expect(parseOutline(said).nodes[0]).toMatchObject({ role: 'text area', value: 'close the gate\\nmind the dog' });
    const p = await d.sys.prepare({ tool: 'system_ui_act', app: 'Calc', id: '0.2', action: 'press', effect: 'reversible' });
    expect(await p.thenRead!.run(d.signal)).toMatch(/~ #0\.1 text area = "close\\nthe gate\\nmind the dog" \(3 lines\)/);
  });

  it('says nothing of one line, and that there are more where it was cut', async () => {
    const d = desk({ '0.1': { role: 'text area', name: '', value: 'one' }, '0.2': { role: 'text area', name: '', value: `a\nb${'c'.repeat(400)}` } });
    const said = await d.read();
    expect(said).toMatch(/#0\.1 text area = "one"$/m);
    expect(said).toMatch(/…" \(2\+ lines\)$/m);
  });
});

describe('a reply on the screen', () => {
  const say = async (d: ReturnType<typeof desk>) => (await d.sys.prepare({ tool: 'system_ui_say', text: '**30 days** from `delivery`', seconds: 20 })).run(d.signal);

  it('is the helper’s own card: the words as data, never in the arguments', async () => {
    const d = desk(keys());
    expect(await say(d)).toMatch(/^Shown on the screen for 20 seconds/);
    const [run] = d.state.runs.filter((r) => r.args[0] === 'say');
    expect(run.args).toEqual(['say']);
    expect(JSON.parse(run.input!)).toEqual({ runs: [{ text: '30 days', bold: true }, { text: ' from ' }, { text: 'delivery', code: true }], seconds: 20 });
  });

  it('is a notification where no card can be drawn, and is not said to be shown where neither is', async () => {
    const d = desk(keys(), { notifies: true });
    d.state.card = 'nocard';
    expect(await say(d)).toMatch(/^Shown as a notification/);
    expect(d.state.runs.at(-1)).toMatchObject({ file: '/usr/bin/notify-send', args: ['--app-name=FriedLiver', '--', 'FriedLiver', '30 days from delivery'] });
    const none = desk(keys());
    none.state.card = 'nocard';
    expect(await say(none)).toMatch(/^Nothing was shown/);
  });
});

describe('the app a name means, used again', () => {
  it('is not looked up again for the next step, and is once the process is another', async () => {
    const d = desk(keys());
    await d.read();
    const before = d.count('apps');
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBe(before);
    // The same number, another process: looked up again.
    d.state.start = '200';
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBeGreaterThan(before);
  });

  it('is forgotten when the person stops app control, and when an app is focused', async () => {
    const d = desk(keys());
    await d.read();
    d.sys.stop();
    d.sys.resume();
    const before = d.count('apps');
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBeGreaterThan(before);
    const then = d.count('apps');
    await d.sys.prepare({ tool: 'system_focus', app: 'Calc' });
    const after = d.count('apps');
    expect(after).toBeGreaterThan(then);
    await d.plan(['0.1', '0.2']);
    expect(d.count('apps')).toBeGreaterThan(after);
  });

  it("never lets a step into FriedLiver's own window", async () => {
    const d = desk(keys(), { app: 'FriedLiver' });
    for (let i = 0; i < 2; i++) await expect(d.read()).rejects.toThrow(/own windows/);
    // system_open can open FriedLiver, and keeps what it opened: not that.
    const opened = d.sys as unknown as { keepIdentity(name: string, app: object, windows: object[]): void };
    opened.keepIdentity('FriedLiver', { name: 'FriedLiver', pid: 701 }, [{ id: 50, app: 'FriedLiver', pid: 701, title: '' }]);
    await expect(d.read()).rejects.toThrow(/own windows/);
  });
});

describe('a plan that types, on Linux', () => {
  const field = { trusted: true, role: 'text field', name: 'Command', secure: false, frame: [1, 1, 9, 9] };
  const steps = (...texts: string[]) => texts.flatMap((text) => [{ do: 'type' as const, text, effect: 'reversible' as const }, { do: 'keys' as const, keys: 'tab', effect: 'reversible' as const }]);
  /** `now`: what has the keyboard; `typed`: what the helper answers to typing. */
  function typing(typed: object, now = () => field as object, value = 'old') {
    const d = desk({ '0.1': { role: 'text field', name: 'Command', value } }, {
      answer: (cmd, e) => (cmd === 'focused' ? now() : cmd === 'describe' && e.args[2] === '-' ? { ...now(), disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: '', default: '' } : cmd === 'type' ? { trusted: true, ok: true, ...typed } : undefined),
    });
    return { ...d, make: (...texts: string[]) => d.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps: steps(...texts) }) };
  }
  it('asks once for its card what has the keyboard, and again before each step it does', async () => {
    const d = typing({ held: true });
    await d.read();
    const p = await d.make('a', 'b', 'c');
    expect([d.count('focused'), d.count('describe')]).toEqual([1, 1]);
    expect(await p.run(d.signal)).toMatch(/^Done: all 6 steps/);
    expect(d.count('type')).toBe(3);
    // Each of the three typed texts, and each of the three keys.
    expect(d.count('focused')).toBeGreaterThanOrEqual(4);
    expect(d.count('describe')).toBeGreaterThanOrEqual(4);
  });
  it('types nothing where the keyboard moved to a password field after its card', async () => {
    let now: object = field;
    const d = typing({ held: true }, () => now);
    await d.read();
    const p = await d.make('a');
    now = { ...field, secure: true };
    expect(await p.run(d.signal)).toMatch(/^Stopped at step 1 of 2: That is a password field/);
    expect(d.count('type')).toBe(0);
  });
  it('reads the window between steps only where the text was not seen to arrive, and once at the end', async () => {
    const reads = async (typed: object) => {
      const d = typing(typed);
      await d.read();
      const p = await d.make('a', 'b');
      const before = d.count('read');
      await p.run(d.signal);
      return d.count('read') - before;
    };
    expect(await reads({ held: true })).toBe(1);
    expect(await reads({ unchecked: true, drew: true })).toBe(1);
    expect(await reads({})).toBe(3);
  });
  it('an empty document’s text counts only when it holds that and nothing else', async () => {
    const reads = async (typed: object) => {
      const d = typing(typed, undefined, '');
      d.state.controls['0.1'] = { role: 'text area', name: 'Command' };
      await d.read();
      const p = await d.make('a', 'b');
      const before = d.count('read');
      await p.run(d.signal);
      return d.count('read') - before;
    };
    expect(await reads({ held: true, whole: true })).toBeLessThan(await reads({ held: true }));
  });
  it('says how much of a text cut off by a prompt was typed, at which step, and does nothing after it', async () => {
    const error = 'a password field took the keyboard, so typing stopped after 3 of 5 characters: the text is not all typed';
    const part = 'Only the first 3 of 5 characters were typed in Calc: a password field took the keyboard';
    let texts = 0;
    const answer = { ok: true, held: true } as Record<string, unknown>;
    const d = typing(answer);
    Object.defineProperty(answer, 'error', { enumerable: true, get: () => (++texts > 1 ? error : undefined) });
    Object.assign(answer, { typed: 3, of: 5 });
    await d.read();
    const said = await (await d.make('a', 'hello', 'b')).run(d.signal);
    expect(said).toContain(`Stopped at step 3 of 6 (steps 1–2 were done): ${part}`);
    expect(said).toMatch(/Do not type the whole text again/);
    // The window as it is now comes with it, as with the other stops.
    expect(said).toMatch(/Calc's window now:/);
    expect(d.count('type')).toBe(2);
    expect(d.count('keys')).toBe(1);
    const alone = (await d.sys.prepare({ tool: 'system_ui_type', app: 'Calc', text: 'hello' })).run(d.signal);
    await expect(alone).rejects.toThrow(part);
    await expect(alone).rejects.not.toThrow(/did not take it/);
  });
  it('lets go of the keys typing or a key may have left down when the helper was ended part way, and only then', async () => {
    for (const cut of ['type', 'keys', '']) {
      const d = desk({ '0.1': { role: 'text field', name: 'Command', value: 'old' } }, { cut, answer: (cmd) => (cmd === 'focused' || cmd === 'describe' ? { ...field, disabled: false, dialog: '', default: '' } : cmd === 'type' ? { trusted: true, error: 'another window took the keyboard', typed: 2, of: 5 } : undefined) });
      await d.read();
      const call = cut === 'keys' ? { tool: 'system_ui_keys' as const, app: 'Calc', keys: 'ctrl+b' } : { tool: 'system_ui_type' as const, app: 'Calc', text: 'hello' };
      await expect((await d.sys.prepare(call)).run(d.signal)).rejects.toThrow(cut ? /did not answer|failed/ : /Only the first 2 of 5/);
      expect(d.state.runs.filter((r) => r.args[0] === 'release').map((r) => r.args.slice(2)), cut).toEqual(cut ? [['typed', '0']] : []);
    }
  });
  it('says what the field shows where the app wrote the text its own way: done, and nothing to do again', async () => {
    const d = typing({ rewritten: '1,234,567', drew: true });
    await d.read();
    expect(await (await d.sys.prepare({ tool: 'system_ui_type', app: 'Calc', text: '1234567' })).run(d.signal)).toMatch(/^Typed 7 characters in Calc; read back, the field shows “1,234,567” there: the app changed how it is written/);
  });
  it('says a text that was stopped before its first character was not typed', async () => {
    const d = typing({ ok: undefined, error: 'another window took the keyboard, so typing stopped after 0 of 5 characters: the text is not all typed', typed: 0, of: 5 });
    await d.read();
    await expect((await d.sys.prepare({ tool: 'system_ui_type', app: 'Calc', text: 'hello' })).run(d.signal)).rejects.toThrow(/^Nothing was typed in Calc: another window took the keyboard/);
  });
  it('stops where nothing took the text', async () => {
    const d = typing({ unchecked: true, drew: false });
    await d.read();
    expect(await (await d.make('a', 'b')).run(d.signal)).toMatch(/^Stopped at step 1 of 4: Not done: 1 characters were typed/);
    expect(d.count('type')).toBe(1);
  });
  /** A dialog that typing opened, `after` that many looks at what has the keyboard; the key's own check is the helper's. */
  function opening(after: number, steps: object[]) {
    let looks = 0, typed = false;
    const sent: string[] = [];
    const now = () => {
      const up = typed && looks >= after;
      return { ...field, ...(up ? { role: 'button', name: 'Delete' } : {}), disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: up ? 'Delete all files for good?' : '', default: up ? 'Delete' : '' };
    };
    const d = desk({ '0.1': { role: 'text field', name: 'Command', value: 'old' } }, {
      answer: (cmd, e) => {
        if (cmd === 'focused' || (cmd === 'describe' && e.args[2] === '-')) {
          const said = now();
          if (typed) looks++;
          return said;
        }
        if (cmd === 'type') return (typed = true), { trusted: true, ok: true, held: true };
        if (cmd !== 'keys') return undefined;
        const want = e.env?.FL_UI_EXPECT ? (JSON.parse(e.env.FL_UI_EXPECT) as Record<string, unknown>) : undefined;
        const is = now() as Record<string, unknown>;
        if (want && ['role', 'name', 'dialog', 'default'].some((k) => (is[k] ?? '') !== (want[k] ?? ''))) return { trusted: true, error: 'changed' };
        sent.push(`${e.args[3]} ${is.dialog as string}`);
        return { trusted: true, ok: true, drew: true };
      },
    });
    return { d, sent, run: async () => (await d.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps } as never)).run(d.signal) };
  }
  it('never sends Return or Space to a dialog that came up after it was looked at', async () => {
    for (const keys of ['return', 'space'])
      for (const after of [0, 1, 2, 3]) {
        const o = opening(after, [{ do: 'type', text: 'x', effect: 'reversible' }, { do: 'keys', keys, effect: 'reversible' }]);
        await o.d.read();
        const said = await o.run().catch(String);
        expect(o.sent.filter((k) => k.includes('Delete')), `${keys} ${after} ${said.split('\n')[0]}`).toEqual([]);
      }
  });
  it('waits for a still window before a key it does not look for', async () => {
    const reads = async (keys: string) => {
      const d = typing({ held: true });
      await d.read();
      const p = await d.sys.prepare({ tool: 'system_ui_plan', app: 'Calc', steps: [{ do: 'type', text: 'x', effect: 'reversible' }, { do: 'keys', keys, effect: 'reversible' }] });
      const before = d.count('read');
      await p.run(d.signal);
      return d.count('read') - before;
    };
    expect(await reads('ctrl+b')).toBeGreaterThan(await reads('tab'));
  });
});

describe('typing on Linux', () => {
  it('asks what has the keyboard once: its dialog comes with it, and is weighed as when it was asked for apart', async () => {
    for (const [dialog, button] of [['', ''], ['Send this to all 40 customers?', 'Send'], ['Delete everything?', 'Delete'], ['Pay £49.00?', 'Pay'], ['Name:', 'Save']]) for (const role of ['text field', 'button', 'list']) for (const text of ['yes', 'yes\n']) {
      const run = async (together: boolean) => {
        const d = desk({ '0.1': { role, name: 'Answer' } }, { answer: (cmd, e) => (cmd === 'focused' ? { trusted: true, role, name: 'Answer', frame: [0, 0, 9, 9], dialog: !!dialog, ...(together ? { asks: dialog, presses: button } : {}) } : cmd === 'describe' && e.args[2] === '-' ? { trusted: true, role, name: 'Answer', secure: false, disabled: false, dialog, default: button } : undefined) });
        await d.read();
        const p = await d.sys.prepare({ tool: 'system_ui_type', app: 'Calc', text, effect: 'reversible' }).then((x) => `${x.risk} ${!!x.demand} ${x.text}`, (e: Error) => e.message);
        return { p, asked: d.state.runs.filter((r) => r.args[0] === 'describe').length };
      };
      const [one, two] = [await run(true), await run(false)];
      expect(one.p, `${dialog} ${role} ${JSON.stringify(text)}`).toBe(two.p);
      expect(one.asked).toBeLessThan(two.asked);
    }
  });
});
