// An app just opened shows its frame, or a splash, before its controls are there: a read waits for them (SystemControl.readWindow).
import os from 'node:os';
import { expect, it } from 'vitest';
import { SystemControl } from '../src/host/system';
import { decodePs } from './helpers/winWindow';

const FRAME = [{ id: '0', role: 'window', name: 'Eclipse' }];
const signal = new AbortController().signal;

function app(thereAt: number, goneUntil = 0) {
  let reads = 0;
  const sys = new SystemControl({
    platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, home: 'C:\\Users\\me', shotsBase: os.tmpdir(), appDirs: [], appControl: () => 'doit',
    run: async (e) => {
      const { script } = decodePs(e);
      if (!/\[FlUi\]::Read\(/.test(script)) return { code: 0, stdout: JSON.stringify([{ id: 602, name: 'Eclipse', title: 'Eclipse' }]), stderr: '' };
      reads++;
      if (reads <= goneUntil) return { code: 0, stdout: JSON.stringify({ trusted: true, error: 'gone' }), stderr: '' };
      return { code: 0, stdout: JSON.stringify({ trusted: true, title: 'Eclipse', window: '7', nodes: reads < thereAt ? FRAME : [...FRAME, { id: '0.1', role: 'button', name: 'Run' }] }), stderr: '' };
    },
  });
  return { reads: () => reads, read: async () => (await sys.prepare({ tool: 'system_ui_read', app: 'Eclipse' })).run(signal) };
}

it('waits for the controls of an app that is still starting', async () => {
  const w = app(4);
  expect(await w.read()).toContain('button "Run"');
  expect(w.reads()).toBe(4);
});

it('is not held up again and again by an app that never shows any', async () => {
  const w = app(Infinity);
  await w.read();
  await w.read();
  const n = w.reads();
  await w.read();
  expect(w.reads()).toBe(n + 1);
}, 15_000);

it('reads a window again that changed while it was read', async () => {
  expect(await app(1, 2).read()).toContain('button "Run"');
  await expect(app(1, 9).read()).rejects.toThrow('not there any more');
});
