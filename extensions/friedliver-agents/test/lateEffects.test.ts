// After a step on Linux, a window that has not changed yet is looked at again for a moment (SystemControl.thenRead): a slow
// app's answer is told as what the step did, and a quick one costs no fixed pause.
import os from 'node:os';
import { expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';

const signal = new AbortController().signal;

/** A window with one button; its label changes `lateMs` after the press (never when undefined). Pressing moves the keyboard to it. */
function app(lateMs?: number) {
  let pressed = 0;
  let reads = 0;
  const run = async (e: Exec): Promise<ExecResult> => {
    const say = (o: object): ExecResult => ({ code: 0, stdout: `${JSON.stringify({ trusted: true, ...o })}\n`, stderr: '' });
    if (e.args[0] === 'apps') return say({ apps: [{ name: 'Notes', pid: 701, path: '/usr/bin/notes' }], windows: [{ id: 5, app: 'Notes', pid: 701, title: 'Notes' }] });
    if (e.args[0] === 'read') {
      reads++;
      const done = pressed && lateMs !== undefined && Date.now() - pressed >= lateMs;
      return say({ title: 'Notes', window: '5', windows: ['5'], nodes: [{ id: '0', role: 'window', name: 'Notes' }, { id: '0.0', role: 'button', name: done ? 'Pressed now' : 'Save draft', ...(pressed ? { focused: true } : {}) }] });
    }
    if (e.args[0] === 'describe') return say({ role: 'button', name: 'Save draft', window: '5' });
    if (e.args[0] === 'act') {
      pressed = Date.now();
      return say({ ok: true });
    }
    return say({});
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [], uiHelper: '/a/friedliver-ui', screenHelper: '/a/friedliver-screen', appControl: () => 'doit', run, watchInput: () => () => {} });
  return {
    async press() {
      await (await sys.prepare({ tool: 'system_ui_read', app: 'Notes' })).run(signal);
      const p = await sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.0', action: 'press' });
      reads = 0;
      const text = await p.thenRead!.run(signal);
      return { text, reads };
    },
  };
}

it('tells a quick change after one read', async () => {
  const { text, reads } = await app(0).press();
  expect(text).toContain('Pressed now');
  expect(reads).toBe(1);
});

it('looks again for a slow change, and tells it against the window as it was', async () => {
  const { text } = await app(400).press();
  expect(text).toContain('Pressed now');
  expect(text).not.toContain('Not confirmed');
});

it('stops looking after a moment when only the keyboard moved', async () => {
  const from = Date.now();
  const { text } = await app().press();
  expect(text).not.toContain('Pressed now');
  expect(Date.now() - from).toBeLessThan(3000);
});
