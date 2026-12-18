// Reaching into other apps, the part that talks to the system: which windows are open, bringing one forward,
// and pressing keys in it. Windows does it through PowerShell (user32 and SendKeys, both part of Windows);
// Linux through wmctrl and xdotool on X11. Nothing here is given text to run: window ids are checked to be
// numbers and shortcuts are built from a parsed shortcut, never passed through from what was typed.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const reach = require('./reach');

const run = (file, args, timeout = 8000) => new Promise((resolve) => {
  execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4_000_000 }, (err, stdout) => resolve({ ok: !err, out: String(stdout || '') }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Windows ----------
const PS_SCRIPT = String.raw`param([string]$Action = "list", [string]$Hwnd = "0", [string]$Focus = "", [string]$Submit = "", [string]$PasteKeys = "^v", [string]$Media = "")
$ErrorActionPreference = "Stop"
# The music, through Windows' own media sessions (what the volume flyout shows): one of four fixed calls, never more.
if ($Action -eq "media") {
  $call = @{ play = "TryPlayAsync"; pause = "TryPauseAsync"; next = "TrySkipNextAsync"; previous = "TrySkipPreviousAsync" }[$Media]
  if (-not $call) { "bad"; exit 0 }
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${"`"}1' } | Select-Object -First 1
  $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $t = $asTask.MakeGenericMethod([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]).Invoke($null, @([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync())); $null = $t.Wait(5000)
  $session = $t.Result.GetCurrentSession()
  if ($null -eq $session) { "none"; exit 0 }
  $done = $asTask.MakeGenericMethod([bool]).Invoke($null, @($session.$call())); $null = $done.Wait(5000)
  if ($done.Result) { "ok" } else { "no" }
  exit 0
}
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class CompanionWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  // The windows a person would call windows: shown, titled, not a tool window, not owned by another.
  public static List<string[]> List() {
    var found = new List<string[]>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int n = GetWindowTextLength(h);
      if (n == 0 || GetWindow(h, 4) != IntPtr.Zero || (GetWindowLong(h, -20) & 0x80) != 0) return true;
      var s = new StringBuilder(n + 1);
      GetWindowText(h, s, n + 1);
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      found.Add(new string[] { h.ToInt64().ToString(), pid.ToString(), s.ToString() });
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static bool Front(IntPtr h) {
    if (!IsWindow(h)) return false;
    if (IsIconic(h)) ShowWindow(h, 9);
    SetForegroundWindow(h);
    if (GetForegroundWindow() != h) {
      // Windows lets an app bring a window forward only right after it received input: an empty key event counts.
      keybd_event(0, 0, 0, UIntPtr.Zero); keybd_event(0, 0, 2, UIntPtr.Zero);
      SetForegroundWindow(h);
    }
    for (int i = 0; i < 20 && GetForegroundWindow() != h; i++) System.Threading.Thread.Sleep(25);
    return GetForegroundWindow() == h;
  }
}
"@
if ($Action -eq "list") {
  $names = @{}
  $rows = foreach ($w in [CompanionWin]::List()) {
    $procId = [int]$w[1]
    if (-not $names.ContainsKey($procId)) { try { $names[$procId] = (Get-Process -Id $procId).ProcessName + ".exe" } catch { $names[$procId] = "" } }
    [pscustomobject]@{ id = $w[0]; pid = $procId; app = $names[$procId]; title = $w[2] }
  }
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  if ($rows) { ConvertTo-Json -InputObject @($rows) -Compress } else { "[]" }
  exit 0
}
$front = [CompanionWin]::Front([IntPtr][long]$Hwnd)
if (-not $front) { "not-front"; exit 0 }
if ($Action -eq "raise") { "ok"; exit 0 }
Add-Type -AssemblyName System.Windows.Forms
Start-Sleep -Milliseconds 300
if ($Focus) { [System.Windows.Forms.SendKeys]::SendWait($Focus); Start-Sleep -Milliseconds 250 }
[System.Windows.Forms.SendKeys]::SendWait($PasteKeys); Start-Sleep -Milliseconds 300
if ($Submit) { [System.Windows.Forms.SendKeys]::SendWait($Submit); Start-Sleep -Milliseconds 150 }
"ok"
`;

let psFile = null;
/** PowerShell cannot read a script inside the app's archive: it is written once to a folder of the app's own. */
function prepare(dir) {
  if (process.platform !== 'win32') return;
  fs.mkdirSync(dir, { recursive: true });
  psFile = path.join(dir, 'reach.ps1');
  try { if (fs.readFileSync(psFile, 'utf8') === PS_SCRIPT) return; } catch { /* written below */ }
  fs.writeFileSync(psFile, PS_SCRIPT);
}
const ps = (args, timeout) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psFile, ...args], timeout);

// ---------- Linux (X11) ----------
/**
 * `wmctrl -lpx` prints: id  desktop  pid  instance.Class  host  title…
 * The class can hold spaces ("antigravity ide.Antigravity IDE"), so the columns are not simply split on
 * blanks: the class runs up to this computer's name, which is the next column. `host` is os.hostname().
 */
function parseWmctrl(out, host) {
  const rows = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(.*)$/i);
    if (!m || m[2] === '-1') continue; // desktop -1: a panel or the desktop itself
    const rest = m[4];
    let cls, title;
    const at = host ? rest.indexOf(` ${host} `) : -1;
    const atEnd = host && rest.endsWith(` ${host}`) ? rest.length - host.length - 1 : -1;
    if (at >= 0) { cls = rest.slice(0, at); title = rest.slice(at + host.length + 2); }
    else if (atEnd >= 0) { cls = rest.slice(0, atEnd); title = ''; }
    else { const parts = rest.match(/^(\S+)\s+(\S+)\s?(.*)$/); if (!parts) continue; cls = parts[1]; title = parts[3]; } // another computer's window: best effort
    cls = cls.trim();
    const dot = cls.indexOf('.');
    // The instance tells apps apart; the class after the dot is how the app writes its own name.
    rows.push({ id: m[1], pid: Number(m[3]), app: dot > 0 ? cls.slice(0, dot) : cls, label: dot > 0 ? cls.slice(dot + 1) : '', title });
  }
  return rows;
}

// ---------- both ----------
const validId = (id) => /^(0x[0-9a-f]+|\d+)$/i.test(String(id));

/** Whether this computer can do it, and if not, what is missing. */
async function available() {
  if (process.platform === 'win32') return { ok: true };
  if (process.platform === 'linux') {
    if (process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) return { ok: false, why: 'This works on X11; Wayland does not let one app type into another' };
    const [w, x] = await Promise.all([run('wmctrl', ['-m']), run('xdotool', ['version'])]);
    return w.ok && x.ok ? { ok: true } : { ok: false, why: 'Install wmctrl and xdotool to prompt other apps' };
  }
  return { ok: false, why: 'On a Mac, use the Mac Companion: it has this built in' };
}

/** The open windows of every app but this one: [{ id, pid, app, name, title }]. */
async function list(ownPid = process.pid) {
  if (process.platform === 'win32') {
    const res = await ps(['-Action', 'list'], 15000);
    return res.ok ? reach.parseWindows(res.out, ownPid) : [];
  }
  const res = await run('wmctrl', ['-lpx']);
  return res.ok ? reach.parseWindows(JSON.stringify(parseWmctrl(res.out, require('os').hostname())), ownPid) : [];
}

/** Brings a window forward. Returns whether it is in front now. */
async function raise(id) {
  if (!validId(id)) return false;
  if (process.platform === 'win32') return (await ps(['-Action', 'raise', '-Hwnd', String(Number(id))])).out.trim() === 'ok';
  return (await run('xdotool', ['windowactivate', '--sync', String(id)], 4000)).ok;
}

/**
 * Brings a window forward and presses, in order: the app's shortcut to its prompt box (if it has one), paste
 * (Ctrl+V, or the app's own paste shortcut),
 * and the key that sends (if any). The prompt must already be on the clipboard. Returns whether the window
 * came forward and the keys were pressed.
 */
async function pasteInto(id, { focus, submit, paste } = {}) {
  const pasteKeys = paste || { key: 'v', ctrl: true, shift: false, alt: false };
  if (!validId(id)) return false;
  if (process.platform === 'win32') {
    const args = ['-Action', 'send', '-Hwnd', String(Number(id))];
    args.push('-PasteKeys', reach.toSendKeys(pasteKeys));
    if (focus) args.push('-Focus', reach.toSendKeys(focus));
    if (submit) args.push('-Submit', reach.toSendKeys(submit));
    return (await ps(args, 15000)).out.trim() === 'ok';
  }
  if (!(await run('xdotool', ['windowactivate', '--sync', String(id)], 4000)).ok) return false;
  await sleep(300);
  const key = (combo) => run('xdotool', ['key', '--clearmodifiers', reach.toXdotool(combo)], 4000);
  if (focus) { await key(focus); await sleep(250); }
  await key(pasteKeys);
  await sleep(300);
  if (submit) { await key(submit); await sleep(150); }
  return true;
}

/** The music on Windows: play, pause, next or previous in the current media session. "ok", "none" (nothing plays), "no" or "bad". */
async function media(action) {
  if (process.platform !== 'win32' || !['play', 'pause', 'next', 'previous'].includes(action)) return 'bad';
  const r = await ps(['-Action', 'media', '-Media', action], 15000);
  return r.ok ? (r.out.trim().split(/\r?\n/).pop() || 'no') : 'no';
}

module.exports = { prepare, available, list, raise, pasteInto, parseWmctrl, media, PS_SCRIPT };
