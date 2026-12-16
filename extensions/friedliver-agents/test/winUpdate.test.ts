// The Windows self-update on a real Windows machine (CI's windows runner: .github/workflows/win-update.yml).
// 1. The install script itself, started as updates.ts starts it (WMI), against a stand-in setup: success, a failing
//    setup, a setup that installs the wrong version. Runs on any Windows.
// 2. FRIEDLIVER_WIN_UPDATE_E2E=1: a real published FriedLiver (FRIEDLIVER_E2E_FROM, default v1.142.0-17) is installed
//    with its own per-user setup and started; the latest release is found, downloaded and verified exactly as the app
//    does it (GitHub's API, SHA256SUMS.txt, GitHub's redirects), the running app is ended, and the script must install
//    the new setup, and the new version must be what runs afterwards.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkForUpdate,
  downloadVerified,
  fetchSums,
  launchWindowsScript,
  parseRelease,
  pickInstaller,
  readInstallResult,
  releasePageFrom,
  sumFor,
  windowsInstallFor,
  windowsInstallScript,
  windowsPowerShell,
  windowsSetupArgs,
  type Release,
} from '../src/host/updateCheck';

const isWin = process.platform === 'win32';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAGE = 'https://github.com/MrArun005/FriedLiver-Code/releases/tag/v9.9.9';

async function waitFor<T>(what: string, probe: () => T | null | undefined | false, ms: number): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = probe();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(500);
  }
}

/** Processes whose executable is inside `dir`: id and path. */
function runningFrom(dir: string): { Id: number; Path: string }[] {
  const out = execFileSync(
    windowsPowerShell(),
    ['-NoProfile', '-NonInteractive', '-Command', `@(Get-Process | Where-Object { $p = [string]$_.Path; $p.Length -gt 0 -and $p.StartsWith($env:FL_DIR + '\\', [StringComparison]::OrdinalIgnoreCase) } | Select-Object Id, Path) | ConvertTo-Json -Compress`],
    { encoding: 'utf8', env: { ...process.env, FL_DIR: dir }, windowsHide: true },
  ).trim();
  if (!out) return [];
  const parsed = JSON.parse(out) as { Id: number; Path: string } | { Id: number; Path: string }[];
  return Array.isArray(parsed) ? parsed : [parsed];
}

const killTree = (pid: number) => {
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // Already gone.
  }
};

describe.runIf(isWin)('Windows install script (stand-in setup, started through WMI)', () => {
  const roots: string[] = [];
  const apps: ChildProcess[] = [];
  afterEach(async () => {
    for (const a of apps.splice(0)) a.kill();
    // The relaunched stand-in may still hold its folder for a moment.
    await sleep(1000);
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  }, 60_000);

  /** An installed FriedLiver (a harmless stand-in exe, the uninstaller's name, product.json) and a stand-in setup. */
  const fixture = (setupBody: (productJson: string, argsFile: string) => string) => {
    // Long names (never C:\\Users\\RUNNER~1): process paths are compared with these.
    const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'fl-win-')));
    roots.push(root);
    const dir = path.join(root, 'FriedLiver');
    const appDir = path.join(dir, 'resources', 'app');
    mkdirSync(appDir, { recursive: true });
    // whoami.exe: exits at once, so the relaunch leaves nothing running from the folder.
    copyFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe'), path.join(dir, 'FriedLiver.exe'));
    writeFileSync(path.join(dir, 'unins000.exe'), '');
    const productJson = path.join(appDir, 'product.json');
    writeFileSync(productJson, JSON.stringify({ nameShort: 'FriedLiver', friedliverVersion: '1.0.0-1' }));
    const install = windowsInstallFor(appDir, existsSync);
    expect(install).toEqual({ dir, exe: path.join(dir, 'FriedLiver.exe') });
    const work = path.join(root, 'update');
    mkdirSync(work);
    const argsFile = path.join(root, 'setup-args.txt');
    const setup = path.join(work, 'setup.cmd');
    writeFileSync(setup, setupBody(productJson, argsFile));
    const log = path.join(root, 'friedliver-update.log');
    // The "running app": the script must wait for it to exit.
    const app = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore' });
    apps.push(app);
    const script = path.join(work, 'install.ps1');
    writeFileSync(script, windowsInstallScript({ pid: app.pid!, dir, exe: install!.exe, setup, work, log, version: '9.9.9', page: PAGE }));
    const readLog = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
    const version = () => (JSON.parse(readFileSync(productJson, 'utf8')) as { friedliverVersion: string }).friedliverVersion;
    return { root, dir, work, log, script, app, argsFile, readLog, version };
  };

  const ok = (productJson: string, argsFile: string) => `@echo off\r\n>>"${argsFile}" echo %*\r\n>"${productJson}" echo {"friedliverVersion":"9.9.9"}\r\nexit /b 0\r\n`;

  it('waits for the app, runs the setup unattended into its folder, checks the version, relaunches and cleans up', async () => {
    const f = fixture(ok);
    const started = launchWindowsScript(f.script, { execFileSync, spawn });
    expect(started.how).toBe('wmi');
    await waitFor('the script to start waiting', () => f.readLog().includes('waiting for pid'), 30_000);
    await sleep(2000);
    // Still waiting: the app has not quit, so nothing was installed.
    expect(f.version()).toBe('1.0.0-1');
    expect(existsSync(f.argsFile)).toBe(false);
    f.app.kill();
    await waitFor('a result', () => readInstallResult(f.readLog()), 60_000);
    await waitFor('its folder to go', () => !existsSync(f.work), 10_000);

    const text = f.readLog();
    expect(readInstallResult(text)).toEqual({ ok: true, detail: '9.9.9' });
    expect(releasePageFrom(text)).toBe(PAGE);
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(f.version()).toBe('9.9.9');
    const args = readFileSync(f.argsFile, 'utf8');
    for (const flag of ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/MERGETASKS=!runcode', `/DIR="${f.dir}"`]) expect(args).toContain(flag);
    expect(text).toContain('setup exited 0');
    expect(text).toContain(`relaunched ${path.join(f.dir, 'FriedLiver.exe')}`);
  }, 120_000);

  it('a setup that fails: says why, leaves the app as it was, relaunches it and cleans up', async () => {
    const f = fixture((_p, argsFile) => `@echo off\r\n>>"${argsFile}" echo %*\r\nexit /b 5\r\n`);
    launchWindowsScript(f.script, { execFileSync, spawn });
    f.app.kill();
    await waitFor('a result', () => readInstallResult(f.readLog()), 60_000);
    await waitFor('its folder to go', () => !existsSync(f.work), 10_000);
    expect(readInstallResult(f.readLog())).toEqual({ ok: false, detail: 'the setup failed (exit 5)' });
    expect(f.version()).toBe('1.0.0-1');
    expect(f.readLog()).toContain('relaunched');
  }, 120_000);

  it('a setup that installs another version is a failure', async () => {
    const f = fixture((productJson) => `@echo off\r\n>"${productJson}" echo {"friedliverVersion":"1.0.0-2"}\r\nexit /b 0\r\n`);
    launchWindowsScript(f.script, { execFileSync, spawn });
    f.app.kill();
    await waitFor('a result', () => readInstallResult(f.readLog()), 60_000);
    expect(readInstallResult(f.readLog())).toEqual({ ok: false, detail: 'the setup finished but FriedLiver is 1.0.0-2, not 9.9.9' });
  }, 120_000);
});

const e2e = isWin && process.env.FRIEDLIVER_WIN_UPDATE_E2E === '1';

describe.runIf(e2e)('Windows self-update end to end (real releases)', () => {
  const FROM = process.env.FRIEDLIVER_E2E_FROM || 'v1.142.0-17';
  const API = 'https://api.github.com/repos/MrArun005/FriedLiver-Code/releases';
  const root = e2e ? realpathSync.native(mkdtempSync(path.join(tmpdir(), 'fl-e2e-'))) : '';
  const dir = path.join(root, 'FriedLiver');
  let appPid = 0;

  afterEach(() => {
    if (appPid) killTree(appPid);
    for (const p of e2e && existsSync(dir) ? runningFrom(dir) : []) killTree(p.Id);
    if (existsSync(path.join(dir, 'unins000.exe'))) {
      try {
        execFileSync(path.join(dir, 'unins000.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { timeout: 180_000 });
      } catch (err) {
        console.warn(`uninstall: ${String(err)}`);
      }
    }
  }, 300_000);

  const api = async (url: string) => {
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'FriedLiver-update-e2e' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
  };
  /** As updates.ts does it: the setup for this machine, checked against SHA256SUMS.txt. */
  const fetchSetup = async (release: Release, into: string) => {
    const asset = pickInstaller(release, 'win32', process.arch);
    if (!asset) throw new Error(`no setup for ${process.arch} in ${release.version}`);
    const sha256 = sumFor(await fetchSums(fetch, release), asset.name);
    if (!sha256) throw new Error(`SHA256SUMS.txt has no ${asset.name}`);
    mkdirSync(into, { recursive: true });
    const file = path.join(into, asset.name);
    await downloadVerified(fetch, asset.url, file, { size: asset.size, sha256 });
    return file;
  };
  const installedVersion = () => {
    const candidates = [path.join(dir, 'resources', 'app'), ...readdirSync(dir).map((d) => path.join(dir, d, 'resources', 'app'))];
    const appRoot = candidates.find((c) => existsSync(path.join(c, 'product.json')));
    if (!appRoot) throw new Error(`no product.json under ${dir}`);
    return { appRoot, version: (JSON.parse(readFileSync(path.join(appRoot, 'product.json'), 'utf8')) as { friedliverVersion: string }).friedliverVersion };
  };

  it('installs an older release, finds the latest, verifies it and updates the running app to it', async () => {
    // 1. The older release, installed with its own per-user setup (the flags the update uses) and started.
    const old = parseRelease(await api(`${API}/tags/${FROM}`));
    expect(old).not.toBeNull();
    const oldSetup = await fetchSetup(old!, path.join(root, 'old'));
    // The update's own flags (windowsSetupArgs), as separate arguments.
    expect(windowsSetupArgs(dir, 'C:\\l.log').startsWith('/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /MERGETASKS=!runcode ')).toBe(true);
    execFileSync(oldSetup, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/MERGETASKS=!runcode', `/DIR=${dir}`, `/LOG=${path.join(root, 'old-setup.log')}`], { timeout: 600_000 });
    const before = installedVersion();
    expect(before.version).toBe(old!.version);
    const install = windowsInstallFor(before.appRoot, existsSync);
    expect(install?.dir.toLowerCase()).toBe(dir.toLowerCase());
    const data = path.join(root, 'data');
    const app = spawn(install!.exe, ['--user-data-dir', path.join(data, 'user'), '--extensions-dir', path.join(data, 'ext'), '--skip-welcome', '--disable-workspace-trust'], { stdio: 'ignore', detached: true });
    appPid = app.pid!;
    await waitFor('the old app to be running', () => runningFrom(dir).length >= 2, 60_000);

    // 2. The update check, as the app runs it: the latest release is newer than the installed one.
    const offered: Release[] = [];
    // Retried a few times: a runner's network can drop one request (the app's own retry is its next check).
    let check = 'failed';
    for (let attempt = 0; attempt < 4 && check === 'failed'; attempt++) {
      if (attempt) await sleep(10_000);
      check = await checkForUpdate({ current: before.version, fetch, offered: new Set(), notify: (r) => offered.push(r), log: (l) => console.log(l) });
    }
    expect(check).toBe('newer');
    const latest = offered[0];
    console.log(`updating ${before.version} -> ${latest.version}`);

    // 3. Install: downloaded and verified, then the script, started as updates.ts starts it.
    const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'friedliver-update-')));
    const setup = await fetchSetup(latest, work);
    const log = path.join(root, 'friedliver-update.log');
    const script = path.join(work, 'install.ps1');
    writeFileSync(script, windowsInstallScript({ pid: appPid, dir: install!.dir, exe: install!.exe, setup, work, log, version: latest.version, page: latest.url }));
    const started = launchWindowsScript(script, { execFileSync, spawn });
    console.log(`install script started (${started.how}, pid ${started.pid})`);
    await waitFor('the script to wait for the app', () => existsSync(log) && readFileSync(log, 'utf8').includes('waiting for pid'), 60_000);
    // The app quits (workbench.action.quit in the app; here its process tree is ended).
    killTree(appPid);
    appPid = 0;
    const result = await waitFor('a result', () => existsSync(log) && readInstallResult(readFileSync(log, 'utf8')), 900_000);
    const text = readFileSync(log, 'utf8');
    console.log(text);
    expect(result).toEqual({ ok: true, detail: latest.version });
    expect(releasePageFrom(text)).toBe(latest.url);

    // 4. The new version is installed, and it is what runs now.
    expect(installedVersion().version).toBe(latest.version);
    const relaunched = await waitFor('the new app to be running', () => runningFrom(dir).filter((p) => p.Path.toLowerCase() === install!.exe.toLowerCase()).length > 0 && runningFrom(dir), 60_000);
    await sleep(5000);
    expect(runningFrom(dir).some((p) => relaunched.some((r) => r.Id === p.Id))).toBe(true);
    await waitFor('its folder to go', () => !existsSync(work), 30_000);
  }, 1_800_000);
});
