// Windows 11's own Calculator, Notepad, Paint and Snipping Tool are Store apps: Start lists them (Get-StartApps) but
// they have no Start menu shortcut file, so system_open could not find them by name. They are now in the installed
// list, opened by their AppID through explorer's shell:AppsFolder, and a shortcut wins where an app has both.
import os from 'node:os';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { PS, parseStoreApps, storeAppId, SystemControl, type Exec } from '../src/host/system';

const CALC = 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App';
const NOTEPAD = 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App';

function control(storeApps: { name: string; id: string }[], appDirs: string[] = []) {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: 'win32',
    home: '/nonexistent-home',
    shotsBase: os.tmpdir(),
    env: { SystemRoot: 'C:\\Windows' },
    appDirs,
    storeApps,
    run: async (e) => (runs.push(e), { code: 0, stdout: '', stderr: '' }),
  });
  return { sys, runs };
}

/** The script (after the prelude) and the data of a one-off PowerShell run. */
function decoded(e: Exec): { script: string; data: unknown } {
  const script = Buffer.from(e.args.at(-1)!, 'base64').toString('utf16le');
  return { script, data: JSON.parse(Buffer.from(String(e.input), 'base64').toString('utf8')) };
}

describe('Store apps (Windows)', () => {
  it('reads only well-formed names and AppIDs from Get-StartApps', () => {
    expect(parseStoreApps(JSON.stringify([{ name: 'Calculator', id: CALC }, { name: 'Notepad', id: NOTEPAD }]))).toEqual([
      { name: 'Calculator', id: CALC },
      { name: 'Notepad', id: NOTEPAD },
    ]);
    // One app: ConvertTo-Json prints an object, not a list.
    expect(parseStoreApps(JSON.stringify({ name: 'Paint', id: 'Microsoft.Paint_8wekyb3d8bbwe!App' }))).toHaveLength(1);
    for (const id of ['Chrome', 'C:\\Windows\\notepad.exe', 'x_8wekyb3d8bbwe!App & calc', '{6D809377}\\Notepad++\\notepad++.exe', 'a_b!c'])
      expect(parseStoreApps(JSON.stringify([{ name: 'X', id }])), id).toEqual([]);
    expect(parseStoreApps('not json')).toEqual([]);
    expect(parseStoreApps('')).toEqual([]);
    expect(parseStoreApps(JSON.stringify([{ name: '\u0007', id: CALC }]))).toEqual([]);
  });

  it('knows a Store app path only in its own form', () => {
    expect(storeAppId(`shell:AppsFolder\\${CALC}`)).toBe(CALC);
    expect(storeAppId('C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Calculator.lnk')).toBeUndefined();
    expect(storeAppId('shell:AppsFolder\\..\\..\\cmd.exe')).toBeUndefined();
  });

  it('lists them, and opens one by name through its AppID', async () => {
    const { sys, runs } = control([{ name: 'Calculator', id: CALC }, { name: 'Notepad', id: NOTEPAD }]);
    expect(await sys.installedApps()).toEqual([
      { name: 'Calculator', path: `shell:AppsFolder\\${CALC}` },
      { name: 'Notepad', path: `shell:AppsFolder\\${NOTEPAD}` },
    ]);
    await (await sys.prepare({ tool: 'system_open', app: 'calculator' })).run(new AbortController().signal);
    const { script, data } = decoded(runs.at(-1)!);
    expect(script).toContain(PS.openStoreApp);
    expect(data).toEqual({ id: CALC });
    // The AppID is checked again in PowerShell before explorer is asked to open it.
    expect(PS.openStoreApp).toContain("-notmatch '^[A-Za-z0-9.-]+_[a-z0-9]{13}![A-Za-z0-9._-]+$'");
    expect(PS.openStoreApp).toContain("Start-Process -FilePath 'explorer.exe'");
  });

  it('a Start menu shortcut wins where an app has both', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-store-'));
    await mkdir(path.join(dir, 'Accessories'), { recursive: true });
    await writeFile(path.join(dir, 'Accessories', 'Notepad.lnk'), '');
    const { sys } = control([{ name: 'Notepad', id: NOTEPAD }, { name: 'Calculator', id: CALC }], [dir]);
    const apps = await sys.installedApps();
    expect(apps.find((a) => a.name === 'Notepad')?.path).toBe(path.join(dir, 'Accessories', 'Notepad.lnk'));
    expect(apps.find((a) => a.name === 'Calculator')?.path).toBe(`shell:AppsFolder\\${CALC}`);
  });

  it('a Store app is never handed a page to open', async () => {
    const { sys } = control([{ name: 'Microsoft Edge Beta', id: 'Microsoft.MicrosoftEdge.Beta_8wekyb3d8bbwe!App' }]);
    await expect(sys.prepare({ tool: 'system_open', url: 'https://example.com', in: 'Microsoft Edge Beta' })).rejects.toThrow(/Store app|isn't a web browser/);
  });
});
