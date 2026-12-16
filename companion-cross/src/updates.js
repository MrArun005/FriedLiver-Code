// Updates for the cross-platform Companion, from this repository's GitHub releases only ("companion-v…", the same
// releases the Mac Companion reads; companion-release.yml makes them). No update server and no electron-updater: one
// anonymous GET to GitHub's API, then the installer itself, downloaded over https from this repo's release downloads
// and GitHub's asset hosts only (every redirect checked), its size and SHA-256 checked against what GitHub recorded for
// the asset at upload ("digest": "sha256:…"). A release whose asset has no such digest is not offered.
//
// Windows: the NSIS setup runs silently from a small PowerShell script once the Companion has quit, which checks the
// installed version and starts the Companion again. Linux: an AppImage replaces itself (a rename, after the check).
// Anything else (a .deb, a zip, running from source) gets the release page.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { once } = require('events');

const REPO = 'MrArun005/FriedLiver-Code';
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
const TAG_PREFIX = 'companion-v';
const PRODUCT = 'FriedLiver Companion';
const TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/** "0.2.0" (or "companion-v0.2.0", "v0.2.0") → [0, 2, 0]; 1 to 4 numbers. Null for anything else. */
function parseVersion(text) {
  if (typeof text !== 'string') return null;
  let t = text.trim();
  if (t.startsWith(TAG_PREFIX)) t = t.slice(TAG_PREFIX.length);
  else if (t.startsWith('v')) t = t.slice(1);
  const parts = t.split('.');
  if (parts.length < 1 || parts.length > 4 || !parts.every((p) => /^\d{1,6}$/.test(p))) return null;
  return parts.map(Number);
}

/** Negative when a is older, 0 when the same (0.2 = 0.2.0), positive when newer; null when either isn't a version. */
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** https from this repo's release downloads, or the hosts GitHub sends those to. Every redirect hop is held to this. */
function isAllowedDownload(text) {
  let u;
  try { u = new URL(text); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  if (u.hostname === 'github.com') return u.pathname.startsWith(`/${REPO}/releases/download/`) && !u.pathname.includes('..');
  return u.hostname === 'objects.githubusercontent.com' || u.hostname === 'release-assets.githubusercontent.com';
}

/** "sha256:<64 hex>" → the hex, lower case; anything else → null. */
function sha256FromDigest(digest) {
  const m = typeof digest === 'string' ? /^sha256:([0-9a-fA-F]{64})$/.exec(digest) : null;
  return m ? m[1].toLowerCase() : null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The installer this Companion can install itself, from a release's asset names (electron-builder's, with GitHub's
 * spaces turned into dots): the Windows setup ("FriedLiver.Companion.Setup.0.3.0.exe"), the Linux AppImage
 * ("FriedLiver.Companion-0.3.0.AppImage"). Null elsewhere.
 */
function installerPattern(platform, version) {
  const v = escapeRe(version);
  if (platform === 'win32') return new RegExp(`^FriedLiver[ .-]Companion[ .-]Setup[ .-]${v}\\.exe$`, 'i');
  if (platform === 'linux') return new RegExp(`^FriedLiver[ .-]Companion-${v}\\.AppImage$`, 'i');
  return null;
}

/**
 * The newest published Companion release in GitHub's "list releases" JSON that is newer than `current` and carries
 * this platform's installer with a recorded SHA-256. Drafts, pre-releases and the editor's own releases are passed
 * over; links only ever go to this repo. Returns { version, tag, page, asset: { name, size, url, sha256 } } or null.
 */
function newest(list, current, platform) {
  if (!Array.isArray(list)) return null;
  let best = null;
  for (const r of list) {
    if (!r || typeof r.tag_name !== 'string' || !r.tag_name.startsWith(TAG_PREFIX) || r.draft === true || r.prerelease === true) continue;
    const version = r.tag_name.slice(TAG_PREFIX.length);
    if (!parseVersion(version) || !(compareVersions(version, current) > 0)) continue;
    const pattern = installerPattern(platform, version);
    if (!pattern) continue;
    const a = (Array.isArray(r.assets) ? r.assets : []).find((x) => x && typeof x.name === 'string' && pattern.test(x.name));
    if (!a || typeof a.browser_download_url !== 'string' || !Number.isSafeInteger(a.size) || a.size <= 0) continue;
    if (!a.browser_download_url.startsWith(`https://github.com/${REPO}/releases/download/${r.tag_name}/`) || !isAllowedDownload(a.browser_download_url)) continue;
    const sha256 = sha256FromDigest(a.digest);
    if (!sha256) continue;
    const page = typeof r.html_url === 'string' && r.html_url.startsWith(`${RELEASES_PAGE}/`) && !/[\s"'<>]/.test(r.html_url) ? r.html_url : RELEASES_PAGE;
    if (!best || compareVersions(version, best.version) > 0) best = { version, tag: r.tag_name, page, asset: { name: a.name, size: a.size, url: a.browser_download_url, sha256 } };
  }
  return best;
}

/** GitHub's release list, or throws. */
async function fetchReleases(fetchFn) {
  const res = await fetchFn(RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'FriedLiver-Companion-update-check', 'X-GitHub-Api-Version': '2022-11-28' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_RESPONSE_BYTES) throw new Error('Response too large');
  return JSON.parse(text);
}

/** GET with redirects followed by hand, so every hop is held to the allowlist. */
async function getAllowed(fetchFn, url) {
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedDownload(url)) throw new Error(`Download URL not allowed: ${url}`);
    const res = await fetchFn(url, { redirect: 'manual', headers: { 'User-Agent': 'FriedLiver-Companion-update' } });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) { url = new URL(location, url).toString(); continue; }
    if (!res.ok || !res.body) throw new Error(`Download failed: ${res.status}`);
    return res;
  }
  throw new Error('Too many redirects');
}

/** Streams url to dest, checking size and SHA-256 as it goes. On any mismatch dest is deleted and this throws. */
async function downloadVerified(fetchFn, url, dest, expected, progress) {
  const out = fs.createWriteStream(dest, { mode: 0o600, flags: 'wx' });
  await once(out, 'open');
  const done = new Promise((resolve, reject) => { out.on('finish', resolve); out.on('error', reject); });
  try {
    const res = await getAllowed(fetchFn, url);
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    for await (const chunk of res.body) {
      bytes += chunk.length;
      if (bytes > expected.size) throw new Error('Download is larger than the release says (size mismatch)');
      hash.update(chunk);
      if (!out.write(chunk)) await once(out, 'drain');
      if (progress) progress(bytes);
    }
    out.end();
    await done;
    if (bytes !== expected.size) throw new Error(`Download size mismatch: ${bytes} of ${expected.size} bytes`);
    if (hash.digest('hex') !== String(expected.sha256).toLowerCase()) throw new Error("Checksum mismatch: the download is not what GitHub recorded for this release");
  } catch (err) {
    out.destroy();
    await fs.promises.rm(dest, { force: true });
    throw err;
  }
}

/** The outcome the install script left in its log: its last RESULT line, or null. */
function readResult(log) {
  const lines = String(log).split('\n').filter((l) => l.startsWith('RESULT '));
  const m = /^RESULT (ok|failed) ?(.*)$/.exec(lines[lines.length - 1] || '');
  return m ? { ok: m[1] === 'ok', detail: m[2] } : null;
}

/** The release page the log names on its PAGE line; this repo's releases otherwise. */
function pageFrom(log) {
  const m = /^PAGE (\S+)$/m.exec(String(log));
  return m && m[1].startsWith(`${RELEASES_PAGE}/`) && !/["'<>]/.test(m[1]) ? m[1] : RELEASES_PAGE;
}

// ---------- Windows ----------

/** Where the NSIS setup installed this Companion: the exe's folder, when the setup's uninstaller is beside it. Else null (the zip). */
function windowsInstallFor(execPath, exists) {
  const w = path.win32;
  if (typeof execPath !== 'string' || !/^[A-Za-z]:[\\/]/.test(execPath)) return null;
  const exe = w.normalize(execPath);
  const dir = w.dirname(exe);
  if (/["\r\n]/.test(exe) || !exists(exe) || !exists(w.join(dir, `Uninstall ${PRODUCT}.exe`))) return null;
  return { dir, exe };
}

/** electron-builder's NSIS setup, unattended (/S), as an update (--updated keeps the user's shortcut choices). */
const WINDOWS_SETUP_ARGS = '/S --updated';

const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * PowerShell that installs a verified setup once the Companion has quit: waits for its process (then up to 60 s for
 * anything else running from its folder; never kills it), runs the setup silently, checks the installed exe's version
 * is the new one, starts the Companion again (the new one, or the old one when anything failed) and removes its own
 * folder. Each step goes to LOG (UTF-8, \n): a PAGE line, the setup's exit code, then RESULT ok/failed.
 */
function windowsInstallScript(p) {
  if (!Number.isSafeInteger(p.pid) || p.pid <= 4) throw new Error('bad pid');
  if (!parseVersion(p.version) || !/^[\d.]+$/.test(p.version)) throw new Error('bad version');
  const w = path.win32;
  for (const x of [p.dir, p.exe, p.setup, p.work, p.log]) if (typeof x !== 'string' || !/^[A-Za-z]:[\\/]/.test(x) || /[\r\n"]/.test(x)) throw new Error(`bad path: ${x}`);
  if (w.dirname(w.normalize(p.exe)).toLowerCase() !== w.normalize(p.dir).toLowerCase()) throw new Error('the app must be in the install folder');
  return `# FriedLiver Companion update: written by the Companion, runs once, removes its folder.
$ErrorActionPreference = 'Stop'
$AppPid = ${p.pid}
$Dir = ${psq(w.normalize(p.dir))}
$Exe = ${psq(w.normalize(p.exe))}
$Setup = ${psq(p.setup)}
$Work = ${psq(p.work)}
$Log = ${psq(p.log)}
$Version = ${psq(p.version)}
$Page = ${psq(pageFrom(`PAGE ${p.page}`))}
function Write-Line([string]$Text) { [IO.File]::AppendAllText($Log, $Text + "\`n", (New-Object Text.UTF8Encoding $false)) }
function Say([string]$Text) { Write-Line ((Get-Date -Format 'yyyy-MM-ddTHH:mm:ss') + ' ' + $Text) }
function Finish([bool]$Ok, [string]$Detail, [bool]$Relaunch = $true) {
  if ($Ok) { Write-Line "RESULT ok $Detail" } else { Say $Detail; Write-Line "RESULT failed $Detail" }
  if ($Relaunch -and (Test-Path -LiteralPath $Exe)) {
    try { Start-Process -FilePath $Exe -WorkingDirectory $Dir | Out-Null; Say "relaunched $Exe" } catch { Say "could not relaunch $Exe ($_)" }
  }
  Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue
  if ($Ok) { exit 0 } else { exit 1 }
}
function Get-Installed {
  if (-not (Test-Path -LiteralPath $Exe)) { return '' }
  return [string](Get-Item -LiteralPath $Exe).VersionInfo.ProductVersion
}
function Get-Running { @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($Dir + '\\', [StringComparison]::OrdinalIgnoreCase) }) }
[IO.File]::WriteAllText($Log, "PAGE $Page\`n", (New-Object Text.UTF8Encoding $false))
Say "install script started: $Version into $Dir (waiting for pid $AppPid)"
trap { Finish $false "the install script stopped: $_" }
$i = 0
while (Get-Process -Id $AppPid -ErrorAction SilentlyContinue) {
  $i++; if ($i -gt 120) { Finish $false 'the Companion did not quit within 120 s' $false }
  Start-Sleep -Seconds 1
}
$j = 0
while (($left = Get-Running).Count -gt 0) {
  $j++; if ($j -gt 60) { Finish $false ("the Companion is still running (" + (($left | ForEach-Object { $_.Id }) -join ', ') + ')') $false }
  Start-Sleep -Seconds 1
}
$before = Get-Installed
Say "the Companion quit after $i s (others after $j s); running the setup over $before"
$proc = Start-Process -FilePath $Setup -ArgumentList ${psq(WINDOWS_SETUP_ARGS)} -PassThru
$null = $proc.Handle # Keeps the exit code readable once it has exited.
if (-not $proc.WaitForExit(600000)) { Finish $false 'the setup did not finish within 10 minutes' $false }
$code = $proc.ExitCode
Say "setup exited $code"
if ($code -ne 0) { Finish $false "the setup failed (exit $code)" }
$after = Get-Installed
Say "installed version: $after"
if ($after -ne $Version -and $after -ne "$Version.0") { Finish $false "the setup finished but the Companion is $after, not $Version" }
Finish $true $Version
`;
}

function windowsPowerShell(env = process.env) {
  return path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/**
 * Starts a .ps1 so that quitting the Companion can't stop it: through WMI's Win32_Process.Create (no parent in the
 * app's process tree or job), hidden; where WMI is unavailable, a detached child. Returns { how, pid }.
 */
function launchWindowsScript(script, deps, env = process.env) {
  const ps = windowsPowerShell(env);
  const command = `"${ps}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${script}"`;
  try {
    const out = deps.execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command',
      "$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:FRIEDLIVER_UPDATE_COMMAND; ProcessStartupInformation = $si }; if ($r.ReturnValue -ne 0) { exit 3 }; [Console]::Out.Write($r.ProcessId)"],
      { env: { ...env, FRIEDLIVER_UPDATE_COMMAND: command }, encoding: 'utf8', timeout: 30_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const pid = Number(String(out).trim());
    if (Number.isSafeInteger(pid) && pid > 0) return { how: 'wmi', pid };
  } catch { /* WMI off or refused: the detached child below */ }
  const child = deps.spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return { how: 'spawn', pid: child.pid || 0 };
}

// ---------- Linux (AppImage) ----------

/**
 * Puts a verified AppImage (`fresh`, already downloaded and checked) in place of the running one (`appImage`, from
 * $APPIMAGE): copied beside it first, made executable, then renamed over it, so the old file is replaced in one step
 * or not at all. Throws (and leaves the old file) when it can't.
 */
function replaceAppImage(appImage, fresh) {
  if (!path.isAbsolute(appImage) || !appImage.endsWith('.AppImage')) throw new Error('not an AppImage');
  const tmp = path.join(path.dirname(appImage), `.${path.basename(appImage)}.update-${process.pid}`);
  try {
    fs.copyFileSync(fresh, tmp, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, appImage);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

module.exports = {
  REPO, RELEASES_API, RELEASES_PAGE, TAG_PREFIX, WINDOWS_SETUP_ARGS,
  parseVersion, compareVersions, isAllowedDownload, sha256FromDigest, installerPattern, newest, fetchReleases,
  downloadVerified, readResult, pageFrom, windowsInstallFor, windowsInstallScript, windowsPowerShell, launchWindowsScript, replaceAppImage,
};
