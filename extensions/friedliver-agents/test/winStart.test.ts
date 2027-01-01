// An app opened from Start as a person does (the Windows key, its name, Enter), on CI's own Windows desktop, timed; and that
// Start is never left open, which broke every step after it once (run 50579872061). Never on a person's own computer.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import os from 'node:os';
import { afterAll, describe, expect, it } from 'vitest';
import { SystemControl } from '../src/host/system';

const REAL = process.platform === 'win32' && !!process.env.CI && process.env.FRIEDLIVER_SYSTEM_SMOKE === '1';
const note = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
};

describe.skipIf(!REAL)('opening apps from Start, on a real Windows desktop', () => {
  const sys = new SystemControl({ home: os.homedir(), shotsBase: os.tmpdir(), openLikeAPerson: () => true });
  const quit = (exe: string) => {
    try { execFileSync('taskkill', ['/f', '/im', exe], { stdio: 'ignore' }); } catch { /* not running */ }
  };
  afterAll(() => ['notepad.exe', 'mspaint.exe', 'charmap.exe'].forEach(quit));
  const open = async (app: string) => {
    const at = Date.now();
    const said = await sys.asAPerson(async () => (await sys.prepare({ tool: 'system_open', app })).run(new AbortController().signal));
    note(`- open ${app}: **${Date.now() - at} ms** ${said.replace(/\s+/g, ' ').slice(0, 260)}`);
    return said;
  };
  // This machine was made a minute ago, and its Search loads for the first time: on a computer in use it has long done so.
  it('Search is loaded, as on a computer in use', () => {
    execFileSync('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; 1..2 | % { [Windows.Forms.SendKeys]::SendWait('^{ESC}'); Start-Sleep 2; [Windows.Forms.SendKeys]::SendWait('paint'); Start-Sleep 12; [Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1; [Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1 }"], { stdio: 'inherit' });
  }, 90_000);
  it('answers how it went', async () => {
    const inside = sys as unknown as { ui(e: unknown, s: AbortSignal): Promise<object>; hostable(op: string, d: object, ms: number): unknown };
    console.log(`START ${JSON.stringify(await inside.ui(inside.hostable('uiStart', { name: 'Character Map' }, 30_000), new AbortController().signal))}`);
    quit('charmap.exe');
  }, 60_000);
  for (const [app, exe] of [['Notepad', 'notepad.exe'], ['Character Map', 'charmap.exe'], ['Notepad', 'notepad.exe']] as const)
    it(`${app}: its window comes up, and Start is closed`, async () => {
      quit(exe);
      const said = await open(app);
      expect(said).toMatch(/its window is up/);
      const shell = await sys.prepare({ tool: 'system_apps' }).then((p) => p.run(new AbortController().signal));
      expect(shell.toLowerCase()).toContain(exe.replace('.exe', ''));
      expect(said, 'by the visible way').toMatch(/from Start/);
    }, 90_000);
});
