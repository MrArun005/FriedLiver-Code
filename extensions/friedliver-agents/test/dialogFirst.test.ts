// Reading a booking page (a tester's Kayak run, 2026-12-17: the booking dialog was past the read limit, and it took
// three more reads to find "Book on EaseMyTrip"). An open web dialog is read first and whole; a read inside a
// container ("more inside") brings everything in it in one call. The real page is in realRun.test.ts (6.).
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { PS, PS_LOADER, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { insideDepth, SYSTEM_LIMITS, uiOutline, type UiNode } from '../src/shared/system';

const signal = new AbortController().signal;

describe('an open web dialog first, whole', () => {
  it('Windows: dialogs found by their ARIA role are walked before the window, and not again after', () => {
    expect(PS.uiRead).toMatch(/LocalizedControlTypeProperty, "dialog"\), new PropertyCondition\(AutomationElement\.LocalizedControlTypeProperty, "alert dialog"/);
    const read = PS.uiRead.slice(PS.uiRead.indexOf('static string ReadOnce('));
    expect(read.indexOf('foreach (var d in Modals(window))')).toBeLessThan(read.indexOf('Walk(start, startId'));
    expect(PS.uiRead).toMatch(/if \(skip\.ContainsKey\(id\)\) return;/);
    // A web dialog is named a dialog whatever control type the browser gives it.
    expect(PS.uiRead).toMatch(/if \(WebDialogKinds\.Contains\(e\.Current\.LocalizedControlType\)\) word = "dialog";/);
  });

  it('the outline lists the dialog and its button first, within the size cap, however long the page behind it', () => {
    const dialog: UiNode[] = [
      { id: '0.0.0.2', role: 'dialog', name: 'Book your flight' },
      { id: '0.0.0.2.0.0.0.0.0.0.0.0.0', role: 'text', name: 'EaseMyTrip ₹9,028' },
      { id: '0.0.0.2.0.0.0.0.0.0.0.0.1', role: 'button', name: 'Book on EaseMyTrip' },
    ];
    const page: UiNode[] = Array.from({ length: 400 }, (_, i) => ({ id: `0.0.0.1.${i}`, role: 'button', name: `View deal ${i + 1} — a long description of this flight and its fare rules` }));
    const text = uiOutline('chrome', 'Flights BOM to DEL', [...dialog, { id: '0', role: 'window', name: 'Flights' }, ...page], true);
    expect(text.indexOf('Book on EaseMyTrip')).toBeGreaterThan(0);
    expect(text.indexOf('Book on EaseMyTrip')).toBeLessThan(text.indexOf('View deal 1 '));
    expect(Buffer.byteLength(text)).toBeLessThan(SYSTEM_LIMITS.uiBytes + 400);
    expect(text).toMatch(/everything inside it comes in that one read\. An open dialog is listed first\./);
  });
});

describe('"more inside" in one call', () => {
  it('a read inside a container goes as deep as an id goes', async () => {
    const runs: { script: string; data: Record<string, unknown> }[] = [];
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      env: { SystemRoot: 'C:\\Windows' },
      run: async (e: Exec): Promise<ExecResult> => {
        const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
        const [script, data] = command === PS_LOADER ? e.input!.split('\n').map((x) => Buffer.from(x, 'base64').toString('utf8')) : [command, Buffer.from(e.input!, 'base64').toString('utf8')];
        if (script.includes('Get-Process')) return { code: 0, stdout: JSON.stringify([{ id: 9, name: 'chrome', title: 'Flights' }]), stderr: '' };
        runs.push({ script, data: JSON.parse(data) as Record<string, unknown> });
        return { code: 0, stdout: JSON.stringify({ trusted: true, title: 'Flights', nodes: [{ id: '0.4', role: 'group', name: 'Results' }] }), stderr: '' };
      },
    });
    await (await sys.prepare({ tool: 'system_ui_read', app: 'chrome', from: '0.4' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_read', app: 'chrome' })).run(signal);
    // (A browser window that shows almost nothing is read again: only the first two requests are these.)
    expect(runs.slice(0, 2).map((r) => [r.data.from, r.data.depth])).toEqual([
      ['0.4', 22],
      ['-', SYSTEM_LIMITS.uiDepth],
    ]);
    expect(insideDepth('0.1.2.3.4.5.6.7.8.9.10.11.12.13.14')).toBe(SYSTEM_LIMITS.uiDepth);
  });
});

describe('a browser behind other windows', () => {
  it('a read that shows only its frame is asked again, and the page comes', async () => {
    let reads = 0;
    const sys = new SystemControl({
      platform: 'win32',
      home: 'C:\\Users\\me',
      shotsBase: os.tmpdir(),
      appDirs: [],
      uiSettleMs: 0,
      env: { SystemRoot: 'C:\\Windows' },
      whileIWork: () => 'background',
      run: async (e: Exec): Promise<ExecResult> => {
        const command = Buffer.from(e.args[e.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
        const script = command === PS_LOADER ? Buffer.from(e.input!.split('\n')[0], 'base64').toString('utf8') : command;
        if (script.includes('Get-Process')) return { code: 0, stdout: JSON.stringify([{ id: 9, name: 'chrome', title: 'Weather in Pune - Google Chrome' }]), stderr: '' };
        reads++;
        const page = Array.from({ length: 14 }, (_, i) => ({ id: `0.0.${i}`, role: 'text', name: i === 3 ? 'Now: 31°C, clear sky' : `line ${i}` }));
        return { code: 0, stdout: JSON.stringify({ trusted: true, title: 'Weather', nodes: [{ id: '0', role: 'window', name: 'Weather' }, ...(reads >= 2 ? page : [])] }), stderr: '' };
      },
    });
    const text = await (await sys.prepare({ tool: 'system_ui_read', app: 'chrome' })).run(signal);
    expect(text).toMatch(/Now: 31°C/);
    expect(reads).toBe(2);
  });
});
