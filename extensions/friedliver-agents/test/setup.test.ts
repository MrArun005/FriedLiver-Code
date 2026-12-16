// Set Up App Control (shared/setup.ts, host/permissionCheck.ts): the rows, the panes, the page's messages, and on CI's
// real Mac and Windows (FRIEDLIVER_SYSTEM_SMOKE) that what the checker says matches what the machine has granted:
// macOS's TCC databases for this process's ancestors, Windows' microphone privacy switches read with reg.exe.
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkExec, checkPermissions, MAC_CHECK, WIN_CHECK } from '../src/host/permissionCheck';
import { MAC_BIN, type Exec } from '../src/host/system';
import { parseChecker, parseSetupMessage, readyToAct, SETTINGS_PANES, setupRows } from '../src/shared/setup';

describe('the setup rows', () => {
  it('Mac: Accessibility, Screen Recording, Microphone, Speech Recognition, each with its exact pane', () => {
    const rows = setupRows('mac', { accessibility: 'granted', screen: 'missing', microphone: 'granted', speech: 'bogus' });
    expect(rows.map((r) => [r.key, r.state, r.pane])).toEqual([
      ['accessibility', 'granted', true],
      ['screen', 'missing', true],
      ['microphone', 'granted', true],
      ['speech', 'unknown', true],
    ]);
    expect(SETTINGS_PANES.mac).toEqual({
      accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
      screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
      microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
      speech: 'x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition',
    });
    expect(readyToAct(rows)).toBe(true);
    expect(readyToAct(setupRows('mac', { accessibility: 'missing' }))).toBe(false);
  });

  it('Windows: UI Automation is its self-test (nothing to grant, no pane); the microphone row opens ms-settings:privacy-microphone', () => {
    const rows = setupRows('win', { uia: 'granted', microphone: 'missing' });
    expect(rows.map((r) => [r.key, r.state, r.pane])).toEqual([
      ['uia', 'granted', false],
      ['microphone', 'missing', true],
    ]);
    expect(SETTINGS_PANES.win?.microphone).toBe('ms-settings:privacy-microphone');
    expect(readyToAct(rows)).toBe(true);
    // UI Automation not answering: apps can't be used; the self-test not run reads as unknown, never as granted.
    expect(readyToAct(setupRows('win', { uia: 'missing', microphone: 'granted' }))).toBe(false);
    expect(setupRows('win', { microphone: 'granted' })[0].state).toBe('unknown');
  });

  it('Linux: no rows (not supported yet), and the checker runs nothing', async () => {
    let ran = 0;
    const v = await checkPermissions({ platform: 'linux', run: async () => (ran++, { code: 0, stdout: '', stderr: '' }), now: () => 5 });
    expect(v).toEqual({ platform: 'other', rows: [], at: 5 });
    expect(ran).toBe(0);
  });

  it('the page names a row, never a URL', () => {
    expect(parseSetupMessage({ type: 'open', key: 'screen' })).toEqual({ type: 'open', key: 'screen' });
    expect(parseSetupMessage({ type: 'open', key: 'x-apple.systempreferences:evil' })).toBeNull();
    expect(parseSetupMessage({ type: 'open', url: 'https://x' })).toBeNull();
    expect(parseSetupMessage({ type: 'recheck' })).toEqual({ type: 'recheck' });
    expect(parseChecker('{"accessibility":"granted","screen":"nope","evil":"granted"}')).toEqual({ accessibility: 'granted' });
    expect(parseChecker('not json')).toEqual({});
  });

  it('runs one fixed script: osascript with JXA on the Mac, PowerShell on Windows; an error reads as unknown', async () => {
    const seen: Exec[] = [];
    const mac = await checkPermissions({ platform: 'darwin', run: async (e) => (seen.push(e), { code: 0, stdout: '{"accessibility":"missing","screen":"granted","microphone":"missing","speech":"granted"}\n', stderr: '' }) });
    expect(seen[0].file).toBe(MAC_BIN.osascript);
    expect(seen[0].args.at(-1)).toContain(MAC_CHECK);
    expect(mac.rows.map((r) => r.state)).toEqual(['missing', 'granted', 'missing', 'granted']);
    const win = await checkPermissions({ platform: 'win32', run: async (e) => (seen.push(e), { code: 0, stdout: '{"microphone":"granted","uia":"granted","uiaSeen":"taskbar \\"Taskbar\\" with 4 parts"}', stderr: '' }) });
    expect(seen[1].file).toMatch(/powershell\.exe$/i);
    expect(win.rows.map((r) => r.state)).toEqual(['granted', 'granted']);
    const failed = await checkPermissions({ platform: 'darwin', run: async () => Promise.reject(new Error('boom')) });
    expect(failed.rows.every((r) => r.state === 'unknown')).toBe(true);
    // Read-only: the Mac script never asks (no prompting AX call, no requestAccess), Windows only reads the registry.
    expect(MAC_CHECK).not.toMatch(/Prompt|requestAccess|requestAuthorization|CGRequestScreenCaptureAccess/);
    expect(WIN_CHECK).not.toMatch(/Set-ItemProperty|New-Item|Remove-Item/);
  });
});

const smoke = !!process.env.FRIEDLIVER_SYSTEM_SMOKE;

describe.runIf(process.platform === 'darwin')('the Mac check compiles (osacompile)', () => {
  it('MAC_CHECK', async () => {
    const out = path.join(await mkdtemp(path.join(os.tmpdir(), 'fl-jxa-')), 's.scpt');
    expect(() => execFileSync('/usr/bin/osacompile', ['-l', 'JavaScript', '-o', out, '-e', MAC_CHECK], { stdio: 'pipe' })).not.toThrow();
  });
});

/** This process's ancestors' executables, nearest first (ps), as TCC names clients by path or bundle id. */
function ancestry(): string[] {
  const out: string[] = [];
  let pid = process.pid;
  for (let i = 0; i < 30 && pid > 1; i++) {
    const line = execFileSync('/bin/ps', ['-o', 'ppid=,comm=', '-p', String(pid)], { encoding: 'utf8' }).trim();
    const m = /^(\d+)\s+(.*)$/.exec(line);
    if (!m) break;
    out.push(m[2]);
    pid = Number(m[1]);
  }
  return out;
}

describe.runIf(smoke && process.platform === 'darwin')('on a real Mac: detection matches the TCC state the runner grants', () => {
  it('Accessibility, Screen Recording, Microphone, Speech Recognition', async () => {
    const raw = execFileSync(checkExec('mac').file, checkExec('mac').args, { encoding: 'utf8' });
    console.log('the check printed', raw.trim());
    const view = await checkPermissions();
    const got = Object.fromEntries(view.rows.map((r) => [r.key, r.state]));
    console.log('setup check said', got);
    const SERVICE: Record<string, string> = { accessibility: 'kTCCServiceAccessibility', screen: 'kTCCServiceScreenCapture', microphone: 'kTCCServiceMicrophone', speech: 'kTCCServiceSpeechRecognition' };
    const dbs = [path.join(os.homedir(), 'Library/Application Support/com.apple.TCC/TCC.db'), '/Library/Application Support/com.apple.TCC/TCC.db'];
    const rows: { service: string; client: string; auth: number }[] = [];
    for (const db of dbs) {
      try {
        const out = execFileSync('/usr/bin/sqlite3', ['-separator', '\t', db, 'select service, client, auth_value from access'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        for (const l of out.split('\n').filter(Boolean)) {
          const [service, client, auth] = l.split('\t');
          rows.push({ service, client, auth: Number(auth) });
        }
      } catch (err) {
        console.log(`::warning::could not read ${db}: ${(err as Error).message.split('\n')[0]}`);
      }
    }
    if (!rows.length) {
      console.log('::warning::no TCC database could be read here: the setup check ran but was not compared');
      return;
    }
    const chain = ancestry();
    const names = new Set(chain.flatMap((p) => [p, path.basename(p)]));
    console.log('ancestors', chain);
    console.log('TCC rows for them', rows.filter((r) => names.has(r.client) || names.has(path.basename(r.client))));
    // Accessibility on this runner is checked by ui-check.sh and FRIEDLIVER_REQUIRE_AX too: it must say granted here.
    if (process.env.FRIEDLIVER_REQUIRE_AX) expect(got.accessibility).toBe('granted');
    for (const [key, service] of Object.entries(SERVICE)) {
      const mine = rows.filter((r) => r.service === service && (names.has(r.client) || names.has(path.basename(r.client))));
      if (!mine.length) {
        // No row for any ancestor: nothing to compare (the responsible process may be one ps does not show).
        console.log(`${service}: no row for this process's ancestors; checker said ${got[key]}`);
        continue;
      }
      const expected = mine.some((r) => r.auth === 2) ? 'granted' : 'missing';
      expect(got[key], `${key}: TCC says ${expected} for ${mine.map((r) => r.client).join(', ')}`).toBe(expected);
    }
  });
});

describe.runIf(smoke && process.platform === 'win32')('on a real Windows: the microphone row matches the privacy switches', () => {
  it('reads the same as reg.exe', async () => {
    const base = 'Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';
    const value = (key: string) => {
      try {
        const out = execFileSync('reg.exe', ['query', key, '/v', 'Value'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        return /Value\s+REG_SZ\s+(\S+)/.exec(out)?.[1];
      } catch {
        return undefined;
      }
    };
    const vals = [value(`HKLM\\${base}`), value(`HKCU\\${base}`), value(`HKCU\\${base}\\NonPackaged`)];
    const view = await checkPermissions();
    console.log('reg says', vals, 'setup check said', view.rows);
    expect(view.rows.find((r) => r.key === 'microphone')?.state).toBe(vals.includes('Deny') ? 'missing' : 'granted');
    // UI Automation's self-test reads the runner's taskbar: it must answer on a real desktop.
    expect(view.rows.find((r) => r.key === 'uia')?.state).toBe('granted');
    expect(checkExec('win').file).toMatch(/powershell\.exe$/i);
  });
});
