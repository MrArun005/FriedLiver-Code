// The Companion's Windows self-update on a real Windows machine (.github/workflows/win-update.yml). node test/update-win.js
// 1. The install script, started as the Companion starts it (WMI), against a stand-in setup: success, a failing setup,
//    a setup that leaves another version. The installed exes are copies of node.exe and whoami.exe, so versions are real ones.
// 2. COMPANION_UPDATE_E2E=1: a real published Companion (COMPANION_E2E_FROM, default 0.2.1) is installed with its own
//    setup and started; the newest release is found, downloaded and checked as the Companion does it (GitHub's API and
//    recorded SHA-256, GitHub's redirects); the running Companion is ended, and the script must install the new setup,
//    and the new version must be what runs afterwards.
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync, spawn } = require('child_process');
const u = require('../src/updates.js');

if (process.platform !== 'win32') { console.log('update-win: Windows only, skipped'); process.exit(0); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (command, env = {}) => execFileSync(u.windowsPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', env: { ...process.env, ...env }, windowsHide: true }).trim();
const productVersion = (exe) => ps('[string](Get-Item -LiteralPath $env:FL_EXE).VersionInfo.ProductVersion', { FL_EXE: exe });
const runningFrom = (dir) => {
  const out = ps("@(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($env:FL_DIR + '\\', [StringComparison]::OrdinalIgnoreCase) } | Select-Object Id, Path) | ConvertTo-Json -Compress", { FL_DIR: dir });
  if (!out) return [];
  const v = JSON.parse(out);
  return Array.isArray(v) ? v : [v];
};
const killTree = (pid) => { try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } };
async function waitFor(what, probe, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const v = probe();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(500);
  }
}
const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

async function standIn(name, setupBody, expect) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'companion-win-'))); // Long names, as process paths are.
  try {
    const dir = path.join(root, 'friedliver-companion');
    fs.mkdirSync(dir);
    const exe = path.join(dir, 'FriedLiver Companion.exe');
    fs.copyFileSync(process.execPath, exe); // node.exe: a real version ("22.x.y"), and nothing runs it here.
    fs.writeFileSync(path.join(dir, 'Uninstall FriedLiver Companion.exe'), '');
    const install = u.windowsInstallFor(exe, fs.existsSync);
    assert.deepStrictEqual(install, { dir, exe });
    const work = path.join(root, 'update');
    fs.mkdirSync(work);
    const argsFile = path.join(root, 'args.txt');
    const setup = path.join(work, 'setup.cmd');
    // The "new version": a copy of whoami.exe (a copy, so its version is its own, not System32's language resources').
    const fresh = path.join(root, 'new.exe');
    fs.copyFileSync(path.join(SYS, 'whoami.exe'), fresh);
    fs.writeFileSync(setup, setupBody(exe, argsFile, fresh));
    const log = path.join(root, 'update.log');
    const app = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore' });
    const version = productVersion(fresh);
    const script = path.join(work, 'install.ps1');
    fs.writeFileSync(script, u.windowsInstallScript({ pid: app.pid, dir, exe, setup, work, log, version, page: `${u.RELEASES_PAGE}/tag/companion-v9.9.9` }));
    const started = u.launchWindowsScript(script, { execFileSync, spawn });
    assert.strictEqual(started.how, 'wmi', 'started through WMI');
    const readLog = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
    await waitFor('the script to wait', () => readLog().includes('waiting for pid'), 30_000);
    await sleep(1500);
    assert.ok(!fs.existsSync(argsFile), 'nothing runs while the Companion is still open');
    app.kill();
    const result = await waitFor('a result', () => u.readResult(readLog()), 60_000);
    await waitFor('its folder to go', () => !fs.existsSync(work), 10_000);
    expect({ result, text: readLog(), exe, version, argsFile, oldVersion: productVersion(process.execPath) });
    console.log(`update-win ${name}: ok`);
  } finally {
    // What the script relaunched (the node.exe copy waits on its console) goes before its folder.
    for (const p of runningFrom(path.join(root, 'friedliver-companion'))) killTree(p.Id);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  }
}

async function realUpdate() {
  const from = process.env.COMPANION_E2E_FROM || '0.2.1';
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'FriedLiver-Companion-update-e2e' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const tag = await (await fetch(`https://api.github.com/repos/${u.REPO}/releases/tags/companion-v${from}`, { headers })).json();
  // The older release's own setup, checked as an update would be (newest() over just that release).
  const old = u.newest([tag], '0.0.1', 'win32');
  assert.ok(old && old.version === from, `companion-v${from} has a Windows setup with a recorded SHA-256`);
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'companion-e2e-')));
  const oldSetup = path.join(root, old.asset.name);
  await u.downloadVerified(fetch, old.asset.url, oldSetup, old.asset);
  // Run as the update script runs a setup (Start-Process from PowerShell, its exit code read back).
  const runSetup = (file, args) => Number(ps('$p = Start-Process -FilePath $env:FL_SETUP -ArgumentList $env:FL_ARGS -PassThru; $null = $p.Handle; $p.WaitForExit(); [string]$p.ExitCode', { FL_SETUP: file, FL_ARGS: args }));
  const code = runSetup(oldSetup, '/S');
  console.log(`companion-v${from} setup /S exited ${code}`);
  assert.strictEqual(code, 0, `companion-v${from}'s setup installs silently`);
  const location = ps("$k = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'FriedLiver Companion*' } | Select-Object -First 1; [string]$k.InstallLocation")
    || path.join(process.env.LOCALAPPDATA, 'Programs', 'friedliver-companion');
  const exe = path.join(location, 'FriedLiver Companion.exe');
  console.log(`installed ${from} at ${location}: ${productVersion(exe)}`);
  const install = u.windowsInstallFor(exe, fs.existsSync);
  assert.ok(install, 'the setup install is recognized (uninstaller beside the exe)');
  assert.ok([from, `${from}.0`].includes(productVersion(exe)));
  let appPid = 0;
  try {
    // Whatever the setup may have started itself goes first: the Companion under test is the one started here.
    await sleep(5000);
    for (const p of runningFrom(install.dir)) killTree(p.Id);
    const app = spawn(exe, [], { stdio: 'ignore', detached: true });
    appPid = app.pid;
    await waitFor('the old Companion to run', () => runningFrom(install.dir).length > 0, 60_000);

    // The check, as the Companion makes it.
    const release = u.newest(await u.fetchReleases(fetch), from, 'win32');
    assert.ok(release, `a release newer than ${from}`);
    console.log(`updating ${from} -> ${release.version} (${release.asset.name}, sha256 ${release.asset.sha256})`);
    const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'companion-update-')));
    const setup = path.join(work, release.asset.name);
    await u.downloadVerified(fetch, release.asset.url, setup, release.asset);
    const log = path.join(root, 'friedliver-companion-update.log');
    const script = path.join(work, 'install.ps1');
    fs.writeFileSync(script, u.windowsInstallScript({ pid: appPid, dir: install.dir, exe: install.exe, setup, work, log, version: release.version, page: release.page }));
    console.log('script started', u.launchWindowsScript(script, { execFileSync, spawn }));
    await waitFor('the script to wait', () => fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('waiting for pid'), 60_000);
    killTree(appPid); // The Companion quits (app.quit() after starting the script).
    appPid = 0;
    const result = await waitFor('a result', () => fs.existsSync(log) && u.readResult(fs.readFileSync(log, 'utf8')), 600_000);
    console.log(fs.readFileSync(log, 'utf8'));
    assert.deepStrictEqual(result, { ok: true, detail: release.version });
    assert.ok([release.version, `${release.version}.0`].includes(productVersion(install.exe)), 'the new version is installed');
    const relaunched = await waitFor('the new Companion to run', () => { const r = runningFrom(install.dir).filter((p) => p.Path.toLowerCase() === install.exe.toLowerCase()); return r.length && r; }, 60_000);
    await sleep(5000);
    assert.ok(runningFrom(install.dir).some((p) => relaunched.some((r) => r.Id === p.Id)), 'and keeps running');
    await waitFor('its folder to go', () => !fs.existsSync(work), 30_000);
    console.log('update-win real update: ok');
  } finally {
    if (appPid) killTree(appPid);
    for (const p of runningFrom(install.dir)) killTree(p.Id);
    const uninstaller = path.join(install.dir, 'Uninstall FriedLiver Companion.exe');
    if (fs.existsSync(uninstaller)) { try { execFileSync(uninstaller, ['/S'], { timeout: 180_000 }); } catch (err) { console.warn(`uninstall: ${err}`); } }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  }
}

(async () => {
  await standIn('installs', (exe, argsFile, fresh) => `@echo off\r\n>>"${argsFile}" echo %*\r\ncopy /y "${fresh}" "${exe}" >nul\r\nexit /b 0\r\n`, ({ result, text, exe, version, argsFile }) => {
    assert.deepStrictEqual(result, { ok: true, detail: version });
    assert.strictEqual(productVersion(exe), version);
    assert.strictEqual(fs.readFileSync(argsFile, 'utf8').trim(), u.WINDOWS_SETUP_ARGS);
    assert.ok(text.includes('setup exited 0') && text.includes('relaunched'), text);
    assert.strictEqual(u.pageFrom(text), `${u.RELEASES_PAGE}/tag/companion-v9.9.9`);
    assert.notStrictEqual(text.charCodeAt(0), 0xfeff, 'no BOM');
  });
  await standIn('setup fails', (_exe, argsFile) => `@echo off\r\n>>"${argsFile}" echo %*\r\nexit /b 2\r\n`, ({ result, text, exe, oldVersion }) => {
    assert.deepStrictEqual(result, { ok: false, detail: 'the setup failed (exit 2)' });
    assert.strictEqual(productVersion(exe), oldVersion, 'the installed app is untouched');
    assert.ok(text.includes('relaunched'), 'the old one is started again');
  });
  await standIn('wrong version', () => `@echo off\r\nexit /b 0\r\n`, ({ result, version, oldVersion }) => {
    assert.deepStrictEqual(result, { ok: false, detail: `the setup finished but the Companion is ${oldVersion}, not ${version}` });
  });
  if (process.env.COMPANION_UPDATE_E2E === '1') await realUpdate();
  else console.log('update-win: COMPANION_UPDATE_E2E is not 1, the real update is skipped');
})().catch((err) => { console.error(err); process.exitCode = 1; });
