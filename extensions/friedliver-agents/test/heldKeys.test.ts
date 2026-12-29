// Held keys and waiting (skydive: "bounded key down and up, wait … never leave a held input waiting for another model
// turn"): system_ui_point's `hold` (modifier keys down for that one action, up after it in reverse order, inside the
// helper's own run), the `release` asked for when such a step is cut off, and system_ui_plan's bounded `wait` step.
// The helpers are mocked here; the Mac helper's Swift is built and checked on CI's Mac.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { letGo, plainWindow, weighs } from './letGo';
import { parseCall } from '../src/bridge/protocol';
import { lookAgainMs, PS, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { PLAN_WAIT_MAX_MS, type SystemTool } from '../src/shared/system';

const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({ apps: [{ name: 'Finder', pid: 601, path: '/System/Library/CoreServices/Finder.app' }, { name: 'Notes', pid: 501, path: '/Applications/Notes.app' }], windows: [] });
const AREA = { window: 77, width: 2880, height: 1800, scale: 2, role: 'cell', name: 'report.pdf', area: false, secure: false };
const signal = new AbortController().signal;

/** A Mac SystemControl whose helper answers `reply` (by subcommand); a held pointer step can be made to fail. */
function mac(reply: (e: Exec) => object = () => AREA) {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    appDirs: [],
    uiHelper: HELPER,
    uiSettleMs: 0,
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file !== HELPER) return { code: 0, stdout: RUNNING, stderr: '' };
      const r = (e.args[0] === 'read' && weighs(e.args[4]) ? plainWindow(reply({ ...e, args: ['point', e.args[1], '0', '0'] })) : reply(e)) as object | string;
      // A helper stopped part way (killed on a timeout or a Stop): no answer, no exit code.
      if (r === 'killed') return { code: null, stdout: '', stderr: '' };
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...(r as object) })}\n`, stderr: '' };
    },
  });
  return { sys, helper: () => runs.filter((r) => r.file === HELPER) };
}

describe('system_ui_point with keys held', () => {
  it('takes one to four different modifiers for an action that presses, never for a move', () => {
    expect(parseCall('system_ui_point', { app: 'Finder', x: 10, y: 20, action: 'click', hold: ['cmd'] })).toEqual({ tool: 'system_ui_point', app: 'Finder', action: 'click', x: 10, y: 20, hold: ['cmd'] });
    expect(parseCall('system_ui_point', { app: 'Finder', x: 10, y: 20, action: 'drag', to_x: 50, to_y: 60, hold: ['alt', 'shift'] })).toMatchObject({ action: 'drag', hold: ['alt', 'shift'] });
    expect(parseCall('system_ui_point', { app: 'Finder', x: 10, y: 20, action: 'scroll', dy: 3, hold: ['shift'] })).toMatchObject({ action: 'scroll', hold: ['shift'] });
    expect(parseCall('system_ui_point', { app: 'Preview', action: 'path', points: [[1, 1], [5, 5]], hold: ['shift'] })).toMatchObject({ action: 'path', hold: ['shift'] });
    expect(parseCall('system_ui_point', { app: 'Finder', x: 10, y: 20, action: 'click' })).not.toHaveProperty('hold');
    for (const hold of [[], ['shift', 'shift'], ['fn'], ['win'], 'shift', ['cmd', 'ctrl', 'alt', 'shift', 'cmd'], [1]]) {
      expect(parseCall('system_ui_point', { app: 'Finder', x: 10, y: 20, action: 'click', hold }), JSON.stringify(hold)).toBeNull();
    }
    expect(parseCall('system_ui_point', { app: 'Finder', x: 10, y: 20, action: 'move', hold: ['shift'] })).toBeNull();
    // Not on the whole screen: a held key there would go to whatever is under the point.
    expect(parseCall('system_ui_point', { app: 'Finder', screen: true, x: 10, y: 20, action: 'click', hold: ['shift'] })).toBeNull();
  });

  it('the card says what is held; the helper is told which keys, with what was approved', async () => {
    const { sys, helper } = mac((e) => (e.args[0] === 'pointer' ? { ok: true, window: 77 } : AREA));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Finder', action: 'click', x: 10, y: 20, hold: ['cmd', 'shift'] });
    expect(p.text).toBe('Click cell “report.pdf” at (10, 20) holding ⌘+Shift');
    await letGo(p).run(signal);
    const pointer = helper().find((e) => e.args[0] === 'pointer')!;
    expect(JSON.parse(pointer.input!)).toEqual({ window: 77, role: 'cell', name: 'report.pdf', hold: ['cmd', 'shift'] });
    // It went: no release was needed.
    expect(helper().some((e) => e.args[0] === 'release')).toBe(false);
  });

  it('a held step whose helper was cut off (no answer) is followed by a release of only what that step held', async () => {
    const { sys, helper } = mac((e) => (e.args[0] === 'pointer' ? 'killed' : e.args[0] === 'release' ? { ok: true } : AREA) as object);
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Finder', action: 'drag', x: 10, y: 20, toX: 90, toY: 20, hold: ['alt'] });
    await expect(letGo(p).run(signal)).rejects.toThrow(/did not answer|failed/);
    // Its key, and the left button after its drag: never every key and button that happens to be down.
    expect(helper().find((e) => e.args[0] === 'release')?.args).toEqual(['release', '601', 'alt', '1']);
    const click = mac((e) => (e.args[0] === 'pointer' ? 'killed' : e.args[0] === 'release' ? { ok: true } : AREA) as object);
    await expect(letGo(await click.sys.prepare({ tool: 'system_ui_point', app: 'Finder', action: 'click', x: 10, y: 20, hold: ['shift', 'cmd'] })).run(signal)).rejects.toThrow();
    expect(click.helper().find((e) => e.args[0] === 'release')?.args).toEqual(['release', '601', 'shift,cmd', '0']);
  });

  it('a key that was cut off is followed by a release of what it may have left down', async () => {
    const key = mac((e) => (e.args[0] === 'keys' ? 'killed' : e.args[0] === 'release' ? { ok: true } : { ...AREA, role: 'text area' }) as object);
    await expect(letGo(await key.sys.prepare({ tool: 'system_ui_keys', app: 'Notes', keys: 'cmd+shift+n' })).run(signal)).rejects.toThrow(/did not answer|failed/);
    expect(key.helper().filter((e) => e.args[0] === 'release').map((e) => e.args)).toEqual([['release', '501', 'cmd,shift', '0']]);
  });

  it('a clean refusal (pressed nothing, or let go itself) is not followed by a release; nor is a step that held nothing', async () => {
    for (const error of ['changed', 'covered', 'outside', 'the mouse event could not be made']) {
      const c = mac((e) => (e.args[0] === 'pointer' ? { error } : AREA));
      await expect(letGo(await c.sys.prepare({ tool: 'system_ui_point', app: 'Finder', action: 'drag', x: 10, y: 20, toX: 90, toY: 20, hold: ['alt'] })).run(signal), error).rejects.toThrow();
      expect(c.helper().some((e) => e.args[0] === 'release'), error).toBe(false);
    }
    const plain = mac((e) => (e.args[0] === 'pointer' ? 'killed' : AREA) as object);
    await expect((await plain.sys.prepare({ tool: 'system_ui_point', app: 'Finder', action: 'click', x: 10, y: 20 })).run(signal)).rejects.toThrow();
    expect(plain.helper().some((e) => e.args[0] === 'release')).toBe(false);
  });

  it('Windows: the keys go to the pointer script, and release is its own fixed call', () => {
    expect(PS.uiPointer).toContain("[string]$(if ($d.expected -and $d.expected.hold) { @($d.expected.hold) -join ',' } else { '' })");
    expect(PS.uiPointer).toContain('finally { PressHeld(held, true); }');
    expect(PS.uiRelease).toContain('[FlUi]::PtRelease([string]$d.keys, [bool]$d.mouse)');
    // Only the step's own keys, and only those that are down now; the button only after a drag or a stroke.
    expect(PS.uiRelease).toContain('foreach (ushort vk in held) if ((GetAsyncKeyState(vk) & 0x8000) != 0) down.Add(vk);');
    expect(PS.uiRelease).toContain('if (mouse && (GetAsyncKeyState(0x01) & 0x8000) != 0) SendMouse(MLeftUp, 0, 0, 0);');
    expect(PS.uiRelease).not.toContain('MRightUp, 0, 0, 0);\n      return Answer');
  });
});

describe('system_ui_plan: a bounded wait', () => {
  const window = (title: string) => ({ title, nodes: [{ id: '0', role: 'window', name: title }] });

  it('takes a wait of 100 ms to the limit, with or without something to wait for', () => {
    expect(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 2000, expect: { title: 'Saved' } }] })).toEqual({ tool: 'system_ui_plan', app: 'Notes', steps: [{ do: 'wait', ms: 2000, expect: { title: 'Saved' } }] });
    expect(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 100 }] })).not.toBeNull();
    for (const ms of [99, PLAN_WAIT_MAX_MS + 1, 1.5, '500', undefined]) expect(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms }] }), String(ms)).toBeNull();
    expect(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 500, id: '0.1' }] })).toBeNull();
  });

  it('waits until the window shows what it should, then goes on; the card names the wait', async () => {
    let reads = 0;
    const { sys } = mac((e) => (e.args[0] === 'read' ? window(++reads >= 3 ? 'Saved' : 'Saving…') : { ok: true }));
    const p = await sys.prepare(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 5000, expect: { title: 'Saved' } }] }) as never);
    expect(p.text).toBe('1 steps in Notes:\n1. Wait up to 5 s for a title with “Saved”');
    expect(p.risk).toBe('none');
    const t0 = Date.now();
    expect(await p.run(signal)).toMatch(/^Done: all 1 steps in Notes\./);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it('a step\'s check, and a wait, are looked at again soon, then less often, and for no longer than before', async () => {
    expect([0, 1, 2, 3, 9].map(lookAgainMs)).toEqual([40, 80, 160, 250, 250]);
    const run = async (saved: number, step: object) => {
      const from = Date.now();
      let looks = 0;
      const { sys } = mac((e) => (e.args[0] === 'read' ? (looks++, window(Date.now() - from >= saved ? 'Saved' : 'Saving…')) : { ok: true }));
      const said = await (await sys.prepare(parseCall('system_ui_plan', { app: 'Notes', steps: [step] }) as never)).run(signal);
      return { said, ms: Date.now() - from, looks };
    };
    const keys = { do: 'keys', keys: 'cmd+s', expect: { title: 'Saved' } };
    const soon = await run(100, keys);
    expect(soon.said).toMatch(/^Done: all 1 steps/);
    expect(soon.ms).toBeLessThan(290);
    expect((await run(100, { do: 'wait', ms: 5000, expect: { title: 'Saved' } })).ms).toBeLessThan(240);
    // One that never comes is still waited for as long, looked at as often, and said to be wrong.
    const never = await run(1e9, keys);
    expect(never.said).toMatch(/^Stopped at step 1 of 1: .*not one with “Saved”/);
    expect(never.ms).toBeGreaterThanOrEqual(900);
    expect(never.looks).toBeGreaterThanOrEqual(4);
  });

  it('stops the plan when it does not come in time, saying what the window shows', async () => {
    const { sys } = mac((e) => (e.args[0] === 'read' ? window('Saving…') : { ok: true }));
    const p = await sys.prepare(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 400, expect: { title: 'Saved' } }, { do: 'keys', keys: 'cmd+s' }] }) as never);
    expect(await p.run(signal)).toMatch(/^Stopped at step 1 of 2: waited 0\.4 s, but the window's title is “Saving…”, not one with “Saved”\./);
  });

  it('app control stopped (Esc twice, the Stop button) during a wait ends the plan: the next step is never run', async () => {
    const { sys, helper } = mac((e) => (e.args[0] === 'read' ? window('Notes') : { ok: true }));
    const plan = parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 3000 }, { do: 'keys', keys: 'cmd+s' }] }) as never;
    const running = (await sys.prepare(plan)).run(signal);
    setTimeout(() => sys.stop('Stopped by the person (Esc twice).'), 50);
    const t0 = Date.now();
    await expect(running).rejects.toThrow(/Stopped by the person \(Esc twice\)\. The plan was waiting; nothing more was done\./);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(helper().some((e) => e.args[0] === 'keys')).toBe(false);
    // Halted already: a new plan's wait does not start.
    await expect((await sys.prepare(plan)).run(signal)).rejects.toThrow(/The plan was waiting/);
  });

  it('a plain wait waits, and Stop ends it at once', async () => {
    const { sys } = mac((e) => (e.args[0] === 'read' ? window('Notes') : { ok: true }));
    const plan = parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 300 }] }) as never;
    const t0 = Date.now();
    await (await sys.prepare(plan)).run(signal);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(280);
    const stop = new AbortController();
    const long = (await sys.prepare(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: PLAN_WAIT_MAX_MS }] }) as never)).run(stop.signal);
    setTimeout(() => stop.abort(new Error('Stopped by the person.')), 50);
    const t1 = Date.now();
    await expect(long).rejects.toThrow(/Stopped by the person/);
    expect(Date.now() - t1).toBeLessThan(2000);
  });
});

// Keeps the import used when the tool list changes shape.
export type { SystemTool };
