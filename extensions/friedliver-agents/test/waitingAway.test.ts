// A decision waits while FriedLiver is minimized (a tester's Windows run, 2026-12-17: approvals were hidden with no
// signal): said where the person is, by the system's notification, the overlay's pill and the taskbar flashing.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import type { PointerOverlay } from '../src/host/pointerOverlay';
import { PS, PS_LOADER, SystemControl, waitingWords, type Exec, type ExecResult } from '../src/host/system';

describe('a waiting decision, outside FriedLiver', () => {
  it('the words: what waits, and how to answer it; money is held on its card', () => {
    expect(waitingWords('Claude wants to use Notepad', false)).toEqual({ title: 'FriedLiver is waiting for you', body: 'Claude wants to use Notepad — open FriedLiver to allow or deny.', pill: 'Waiting for you in FriedLiver' });
    expect(waitingWords('Book · ₹9,028 · EaseMyTrip', true).body).toBe('Book · ₹9,028 · EaseMyTrip — open FriedLiver and hold on its card to allow.');
  });

  it('Windows: a notification, FriedLiver\'s taskbar button flashing, and the pill', async () => {
    const scripts: { script: string; data: Record<string, unknown> }[] = [];
    const said: string[] = [];
    const pointer = { say: async (runs: { text: string }[]) => (said.push(runs.map((r) => r.text).join('')), { shown: true }), warm: () => {} } as unknown as PointerOverlay;
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      env: { SystemRoot: 'C:\\Windows' },
      pointer,
      run: async (e: Exec): Promise<ExecResult> => {
        const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
        const [script, data] = command === PS_LOADER ? e.input!.split('\n').map((x) => Buffer.from(x, 'base64').toString('utf8')) : [command, Buffer.from(e.input!, 'base64').toString('utf8')];
        scripts.push({ script, data: JSON.parse(data) as Record<string, unknown> });
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    await sys.waitingAlert({ body: 'Claude wants to use Notepad', careful: false, pids: [4242] });
    expect(scripts.find((s) => s.script.includes('ToastNotificationManager'))?.data).toEqual({ title: 'FriedLiver is waiting for you', body: 'Claude wants to use Notepad — open FriedLiver to allow or deny.', pill: 'Waiting for you in FriedLiver' });
    expect(scripts.find((s) => s.script.includes('FlashWindowEx'))?.data).toEqual({ pids: [4242] });
    expect(PS.flash).toMatch(/FlashWindowEx/);
    expect(said).toEqual(['Waiting for you in FriedLiver']);
  });
});
