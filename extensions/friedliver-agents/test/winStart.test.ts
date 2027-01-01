// An app opened from Start as a person does (the Windows key, its name, Enter), on CI's own Windows desktop, timed; and that
// Start is never left open, which broke every step after it once (run 50579872061). Never on a person's own computer.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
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
  it('says what Start shows when it is not understood', async () => {
    const shots = process.env.FRIEDLIVER_SHOTS ?? os.tmpdir();
    mkdirSync(shots, { recursive: true });
    // A picture a second by a process of its own, while Start is searched.
    const look = new Promise<void>((done) => {
      const p = spawn('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing,System.Windows.Forms; 1..14 | % { $b = New-Object Drawing.Bitmap 1024,768; [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save('${shots}\\start' + $_ + '-' + (Get-Date -f 'mmssfff') + '.png'); Start-Sleep -m 700 }`], { stdio: 'inherit' });
      p.on('exit', () => done());
    });
    await new Promise((r) => setTimeout(r, 1500));
    const said = await (sys as unknown as { ui(e: unknown, s: AbortSignal): Promise<object> }).ui((sys as unknown as { hostable(op: string, d: object, ms: number): unknown }).hostable('uiStart', { name: 'Character Map' }, 30_000), new AbortController().signal);
    console.log(`START ${JSON.stringify(said)}`);
    await look;
    quit('charmap.exe');
  }, 90_000);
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
