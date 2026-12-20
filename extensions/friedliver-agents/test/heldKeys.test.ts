// Held keys and waiting (skydive: "bounded key down and up, wait … never leave a held input waiting for another model
// turn"): system_ui_point's `hold` (modifier keys down for that one action, up after it in reverse order, inside the
// helper's own run), the `release` asked for when such a step is cut off, and system_ui_plan's bounded `wait` step.
// The helpers are mocked here; the Mac helper's Swift is built and checked on CI's Mac.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { parseCall } from '../src/bridge/protocol';
import { PS, SystemControl, type Exec, type ExecResult } from '../src/host/system';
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
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...reply(e) })}\n`, stderr: '' };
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
    await p.run(signal);
    const pointer = helper().find((e) => e.args[0] === 'pointer')!;
    expect(JSON.parse(pointer.input!)).toEqual({ window: 77, role: 'cell', name: 'report.pdf', hold: ['cmd', 'shift'] });
    // It went: no release was needed.
    expect(helper().some((e) => e.args[0] === 'release')).toBe(false);
  });

  it('a held step that fails or is cut off is followed by a release of what is still down', async () => {
    const { sys, helper } = mac((e) => (e.args[0] === 'pointer' ? { error: 'the mouse event could not be made' } : e.args[0] === 'release' ? { ok: true } : AREA));
    const p = await sys.prepare({ tool: 'system_ui_point', app: 'Finder', action: 'drag', x: 10, y: 20, toX: 90, toY: 20, hold: ['alt'] });
    await expect(p.run(signal)).rejects.toThrow();
    expect(helper().map((e) => e.args.slice(0, 2))).toContainEqual(['release', '601']);
    // Without held keys, nothing to let go of.
    const plain = mac((e) => (e.args[0] === 'pointer' ? { error: 'the mouse event could not be made' } : AREA));
    await expect((await plain.sys.prepare({ tool: 'system_ui_point', app: 'Finder', action: 'click', x: 10, y: 20 })).run(signal)).rejects.toThrow();
    expect(plain.helper().some((e) => e.args[0] === 'release')).toBe(false);
  });

  it('Windows: the keys go to the pointer script, and release is its own fixed call', () => {
    expect(PS.uiPointer).toContain("[string]$(if ($d.expected -and $d.expected.hold) { @($d.expected.hold) -join ',' } else { '' })");
    expect(PS.uiPointer).toContain('finally { PressHeld(held, true); }');
    expect(PS.uiRelease).toContain('[FlUi]::PtRelease()');
    // Only keys that are down now are let go.
    expect(PS.uiRelease).toContain('GetAsyncKeyState(vk) & 0x8000');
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

  it('stops the plan when it does not come in time, saying what the window shows', async () => {
    const { sys } = mac((e) => (e.args[0] === 'read' ? window('Saving…') : { ok: true }));
    const p = await sys.prepare(parseCall('system_ui_plan', { app: 'Notes', steps: [{ do: 'wait', ms: 400, expect: { title: 'Saved' } }, { do: 'keys', keys: 'cmd+s' }] }) as never);
    expect(await p.run(signal)).toMatch(/^Stopped at step 1 of 2: waited 0\.4 s, but the window's title is “Saving…”, not one with “Saved”\./);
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
