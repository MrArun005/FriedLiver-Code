// Prompts the harness itself puts up while FriedLiver types (appControlCoverage.test.ts, "typing stops …"): a window that
// takes the keyboard, waits, and says how much was typed into it. Made before the typing starts and shown at once when
// asked, since starting a program can take longer than typing the text. Each closes by itself after a minute, whatever
// becomes of the test. No password is ever typed into any of them.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { winPowerShell } from '../src/host/system';

export interface Prompt {
  what: string;
  /** Resolves once it is ready to be shown. */
  ready: Promise<unknown>;
  show(): void;
  /** When it was on screen (Date.now()), or undefined when it never was. */
  up: Promise<number | undefined>;
  /** How many characters are in it; undefined when the system does not say. Can close it. */
  read(): Promise<number | undefined>;
  /** Closes it. Throws when it is still there. */
  close(): Promise<void>;
  /** Probe: the lines it wrote with times. */
  told?(): string[];
}

const LONGEST_S = 60;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A program run for a prompt: its lines as they come, and until one matches. */
function started(file: string, args: string[], env: Record<string, string> = {}) {
  const child = spawn(file, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let text = '';
  let over = false;
  child.stdout.on('data', (d: Buffer) => (text += d.toString('utf8')));
  child.stderr.on('data', (d: Buffer) => (text += d.toString('utf8')));
  child.on('error', () => (over = true));
  child.on('close', () => (over = true));
  return {
    child,
    said: () => text,
    ended: () => over,
    async line(re: RegExp, ms: number): Promise<RegExpExecArray | undefined> {
      for (const end = Date.now() + ms; ; await sleep(10)) {
        const m = re.exec(text);
        if (m) return m;
        if (over || Date.now() > end) return undefined;
      }
    },
  };
}
/** Two files that do not exist yet: made to have the prompt shown, and closed. */
function signals() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-prompt-'));
  return { go: path.join(dir, 'go'), done: path.join(dir, 'done') };
}

// ---- Linux: a plain X window (no toolkit needed), with or without taking every key for itself ----

const X_PROMPT = String.raw`import ctypes as c, os, sys, time
l = c.CDLL('libX11.so.6'); V = c.c_void_p; U = c.c_ulong; I = c.c_int
l.XOpenDisplay.restype = V
l.XDefaultRootWindow.restype = l.XCreateSimpleWindow.restype = U
class Set(c.Structure):
    _fields_ = [('bp', U), ('bg', U), ('bop', U), ('bo', U), ('b', I), ('w', I), ('bs', I), ('pl', U), ('px', U), ('su', I), ('em', c.c_long), ('dn', c.c_long), ('ov', I), ('cm', U), ('cu', U)]
for f, a in dict(XDefaultRootWindow=[V], XCreateSimpleWindow=[V, U, I, I, c.c_uint, c.c_uint, c.c_uint, U, U], XSelectInput=[V, U, c.c_long], XStoreName=[V, U, c.c_char_p], XMapRaised=[V, U], XSync=[V, I],
                 XPending=[V], XNextEvent=[V, V], XGrabKeyboard=[V, U, I, I, I, U], XChangeWindowAttributes=[V, U, U, V]).items():
    getattr(l, f).argtypes = a
grab, go, done, end = sys.argv[1] != 'window', sys.argv[2], sys.argv[3], time.time() + ${LONGEST_S}
d = l.XOpenDisplay(None)
w = l.XCreateSimpleWindow(d, l.XDefaultRootWindow(d), 300, 300, 360, 120, 1, 0, 0xffffff)
l.XStoreName(d, w, b'FL password prompt')
if sys.argv[1] == 'grab':
    s = Set(); s.ov = 1
    l.XChangeWindowAttributes(d, w, 1 << 9, c.byref(s))
l.XSelectInput(d, w, 1 | 1 << 21)
if sys.argv[1] == 'open':
    l.XMapRaised(d, w); l.XSync(d, 0)
print('ready', flush=True)
while not os.path.exists(go) and time.time() < end:
    time.sleep(0.005)
if sys.argv[1] != 'open':
    l.XMapRaised(d, w); l.XSync(d, 0)
held, keys, e = False, 0, (c.c_long * 24)()
while time.time() < end and not os.path.exists(done):
    if grab and not held and l.XGrabKeyboard(d, w, 1, 1, 1, 0) == 0:
        held = True
        print('up', flush=True)
    while l.XPending(d):
        l.XNextEvent(d, e)
        kind = e[0] & 0xffffffff
        if kind == 2:
            keys += 1
        elif kind == 9 and not grab and not held:
            held = True
            print('up', flush=True)
    time.sleep(0.002)
print('length', keys, flush=True)
`;

/**
 * A window that takes the keyboard as any window does; or (`grab`) as a desktop's password prompt does: every key, by a
 * grab; or (`open`) the same by a window that is on screen from the start.
 */
export function linuxPrompt(how: 'window' | 'grab' | 'open'): Prompt {
  const s = signals();
  const p = started('python3', ['-I', '-c', X_PROMPT, how, s.go, s.done]);
  return counted(how === 'window' ? 'a window that takes the keyboard' : how === 'grab' ? 'a window that takes every key for itself, as a password prompt does' : 'a window open all along that takes every key for itself', p, s);
}

/** A prompt that prints "ready", "up" and, once its `done` file is there, "length N". */
function counted(what: string, p: ReturnType<typeof started>, s: ReturnType<typeof signals>): Prompt {
  const ready = p.line(/^ready/m, 60_000).then((m) => {
    if (!m) throw new Error(`the prompt did not start: ${p.said().slice(0, 300)}`);
  });
  ready.catch(() => undefined);
  let shown = () => {};
  const go = new Promise<void>((r) => (shown = r));
  return {
    what,
    ready,
    show: () => {
      writeFileSync(s.go, '');
      shown();
    },
    up: go.then(() => p.line(/^up/m, 15_000)).then((m) => (m ? Date.now() : undefined)),
    async read() {
      writeFileSync(s.done, '');
      const n = (await p.line(/^length (\d+)\s*$/m, 10_000))?.[1];
      return n === undefined ? undefined : Number(n);
    },
    told: () => p.said().split(/\r?\n/).filter((l) => l.startsWith('at ')),
    async close() {
      writeFileSync(s.done, '');
      for (let i = 0; i < 100 && !p.ended(); i++) await sleep(20);
      if (!p.ended()) p.child.kill('SIGKILL');
    },
  };
}

// ---- Windows: a form of the harness's own with a password box ----

const WIN_PROMPT = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class FlPr { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how); [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra); [DllImport("kernel32.dll")] static extern void GetSystemTimePreciseAsFileTime(out long t); public static long Us() { long t; GetSystemTimePreciseAsFileTime(out t); return t / 10; } }'
$told = New-Object System.Collections.ArrayList
$end = (Get-Date).AddSeconds(${LONGEST_S})
$f = New-Object System.Windows.Forms.Form
$f.Text = 'FL password prompt'; $f.Width = 420; $f.Height = 160; $f.TopMost = $true; $f.StartPosition = 'CenterScreen'
$t = New-Object System.Windows.Forms.TextBox
$t.UseSystemPasswordChar = $true; $t.Width = 360; $t.Left = 16; $t.Top = 40
$f.Controls.Add($t)
$f.Add_Activated({ [void]$told.Add('at ' + [FlPr]::Us() + ' activated') }); $t.Add_KeyDown({ [void]$told.Add('at ' + [FlPr]::Us() + ' key') }); $t.Add_KeyPress({ param($o, $e) [void]$told.Add('at ' + [FlPr]::Us() + ' char ' + [int]$e.KeyChar) })
[Console]::Out.WriteLine('ready')
while (-not (Test-Path $env:FL_GO) -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 10 }
# Started hidden (its console), a program's first window is hidden too: shown a second time.
[void]$told.Add('at ' + [FlPr]::Us() + ' shows')
$f.Show(); [void]$told.Add('at ' + [FlPr]::Us() + ' shown'); [void][FlPr]::ShowWindow($f.Handle, 5); [void]$t.Focus()
$said = $false; $tries = 0
while ((Get-Date) -lt $end -and -not (Test-Path $env:FL_DONE)) {
  [System.Windows.Forms.Application]::DoEvents()
  if (-not $said) {
    if ([FlPr]::GetForegroundWindow() -eq $f.Handle) { $said = $true; [void]$t.Focus(); [Console]::Out.WriteLine('up') }
    else {
      # Windows lets a program take the front only right after input to it: an empty key event counts.
      if ($tries++ -ge 3) { [FlPr]::keybd_event(0, 0, 0, [UIntPtr]::Zero); [FlPr]::keybd_event(0, 0, 2, [UIntPtr]::Zero) }
      [void][FlPr]::SetForegroundWindow($f.Handle); $f.Activate()
    }
  }
  Start-Sleep -Milliseconds 5
}
foreach ($x in $told) { [Console]::Out.WriteLine($x) }
[Console]::Out.WriteLine('length ' + $t.Text.Length)
$f.Close()`;

export function windowsPrompt(): Prompt {
  const s = signals();
  const p = started(winPowerShell(), ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(WIN_PROMPT, 'utf16le').toString('base64')], { FL_GO: s.go, FL_DONE: s.done });
  return counted('a window with a password box', p, s);
}

// ---- The Mac: AppleScript's own dialog, and macOS's administrator prompt ----

/** The harness's eyes and hand on a prompt: whether it is on screen, how long its hidden field's text is, a button pressed. */
const MAC_TOOL = String.raw`import AppKit
import ApplicationServices
import Carbon.HIToolbox
let args = CommandLine.arguments
func a<T>(_ e: AXUIElement, _ n: String) -> T? { var v: CFTypeRef?; guard AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success, let x = v else { return nil }; return x as? T }
func owner(_ who: String) -> Int? {
  let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
  for w in list {
    guard let pid = w[kCGWindowOwnerPID as String] as? Int, let box = w[kCGWindowBounds as String] as? [String: Any], let high = box["Height"] as? Double, high > 60 else { continue }
    let name = w[kCGWindowOwnerName as String] as? String ?? ""
    if String(pid) == who || who.split(separator: ",").contains(where: { String($0) == name }) { return pid }
  }
  return nil
}
func all(_ pid: Int) -> [AXUIElement] {
  let app = AXUIElementCreateApplication(pid_t(pid))
  var queue: [AXUIElement] = [app]
  queue.append(contentsOf: (a(app, kAXWindowsAttribute as String) as [AXUIElement]?) ?? [])
  var at = 0
  while at < queue.count && at < 4000 {
    queue.append(contentsOf: (a(queue[at], kAXChildrenAttribute as String) as [AXUIElement]?) ?? [])
    at += 1
  }
  return queue
}
switch args[1] {
case "shown":
  // args[2]: a process id, or owners' names. Until its window is on screen, at most 20 s.
  for _ in 0..<2000 {
    if let pid = owner(args[2]) { print("up \(pid)"); exit(0) }
    usleep(10_000)
  }
  print("never")
case "gone":
  for _ in 0..<50 {
    if owner(args[2]) == nil { print("gone"); exit(0) }
    usleep(100_000)
  }
  print("still")
case "secure":
  for e in all(Int(args[2])!) {
    let role: String = a(e, kAXRoleAttribute as String) ?? "", sub: String = a(e, kAXSubroleAttribute as String) ?? ""
    if role != "AXSecureTextField" && sub != "AXSecureTextField" { continue }
    if let text: String = a(e, kAXValueAttribute as String) { print("length \(text.count)"); exit(0) }
    if let n: Int = a(e, kAXNumberOfCharactersAttribute as String) { print("length \(n)"); exit(0) }
  }
  print("unreadable")
case "press":
  for e in all(Int(args[2])!) {
    let role: String = a(e, kAXRoleAttribute as String) ?? "", title: String = a(e, kAXTitleAttribute as String) ?? ""
    if role == "AXButton" && title == args[3] { print(AXUIElementPerformAction(e, kAXPressAction as CFString) == .success ? "pressed" : "refused"); exit(0) }
  }
  print("none")
case "texts":
  // What each text field and area of the app holds, a JSON list.
  var out: [String] = []
  for e in all(Int(args[2])!) {
    let role: String = a(e, kAXRoleAttribute as String) ?? "", sub: String = a(e, kAXSubroleAttribute as String) ?? ""
    if sub == "AXSecureTextField" || !["AXTextField", "AXTextArea", "AXComboBox"].contains(role) { continue }
    if let text: String = a(e, kAXValueAttribute as String) { out.append(text) }
  }
  print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
case "secureentry":
  // Secure keyboard entry on for as long as this runs, as Terminal's setting keeps it; no password field anywhere.
  EnableSecureEventInput()
  print(IsSecureEventInputEnabled() ? "on" : "off")
  fflush(stdout)
  sleep(60)
default: exit(2)
}`;
let toolBin = '';
function macTool(...args: string[]): string {
  return execFileSync(macToolFile(), args, { encoding: 'utf8', timeout: 60_000 }).trim();
}
function macToolFile(): string {
  if (toolBin) return toolBin;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-prompt-tool-'));
  writeFileSync(path.join(dir, 'tool.swift'), MAC_TOOL);
  execFileSync('/usr/bin/swiftc', ['-o', path.join(dir, 'tool'), path.join(dir, 'tool.swift')], { timeout: 300_000 });
  return (toolBin = path.join(dir, 'tool'));
}
/** What the text fields of a Mac app hold, read by the harness itself. */
export const macTexts = (pid: number): string[] => JSON.parse(macTool('texts', String(pid))) as string[];

/** Secure keyboard entry on while `run` runs, by a program of the harness's own (as Terminal's Secure Keyboard Entry). */
export async function macSecureEntry<T>(run: () => Promise<T>): Promise<T> {
  const p = started(macToolFile(), ['secureentry']);
  try {
    if (!(await p.line(/^on/m, 10_000))) throw new Error(`secure keyboard entry did not go on: ${p.said()}`);
    return await run();
  } finally {
    p.child.kill('SIGKILL');
  }
}

/** An AppleScript that says "ready", waits for its `go` file, then runs `then`. */
function script(go: string, then: string) {
  const asked = `(do shell script "test -e " & quoted form of ${JSON.stringify(go)} & " && echo 1 || echo 0") is "1"`;
  const wait = `log "ready"\nrepeat ${LONGEST_S * 20} times\nif ${asked} then exit repeat\ndelay 0.03\nend repeat\nif not (${asked}) then error "never asked for"\n`;
  return started('/usr/bin/osascript', ['-e', `${wait}${then}`]);
}
function macPrompt(what: string, then: string, owners: (pid: number) => string, read: (window: number, p: ReturnType<typeof started>) => Promise<number | undefined>, after: (window: number) => void): Prompt {
  const s = signals();
  macToolFile();
  const p = script(s.go, then);
  let window = 0;
  let shown = () => {};
  const go = new Promise<void>((r) => (shown = r));
  const ready = p.line(/ready/, 30_000).then((m) => {
    if (!m) throw new Error(`the prompt did not start: ${p.said().slice(0, 300)}`);
  });
  ready.catch(() => undefined);
  const who = owners(p.child.pid ?? -1);
  return {
    what,
    ready,
    show: () => {
      writeFileSync(s.go, '');
      shown();
    },
    up: go.then(async () => {
      const m = await started(macToolFile(), ['shown', who]).line(/up (\d+)/, 25_000);
      window = Number(m?.[1] ?? 0);
      return m ? Date.now() : undefined;
    }),
    read: () => read(window, p),
    async close() {
      if (!p.ended()) p.child.kill('SIGKILL');
      if (macTool('gone', who) === 'gone') return;
      after(window);
      if (macTool('gone', who) !== 'gone') throw new Error(`${what} is still on screen`);
    },
  };
}

/** `display dialog … with hidden answer`: its OK is pressed by the harness, and what was typed into it is what it returns. */
export function macHiddenAnswer(): Prompt {
  return macPrompt(
    "AppleScript's hidden-answer dialog",
    `tell current application to activate\nset r to display dialog "FriedLiver test: nothing may be typed here" default answer "" with hidden answer giving up after ${LONGEST_S}\nlog "length " & (length of (text returned of r))`,
    (pid) => String(pid),
    async (window, p) => {
      const pressed = macTool('press', String(window), 'OK');
      const n = (await p.line(/length (\d+)\s*$/m, 10_000))?.[1];
      if (n === undefined) throw new Error(`the dialog did not say what it holds (its OK: ${pressed}): ${p.said().slice(0, 300)}`);
      return Number(n);
    },
    () => undefined,
  );
}

/** macOS's administrator prompt, asked for a command that does nothing. Never answered: its asker is stopped, and it goes. */
export function macAdministrator(): Prompt {
  return macPrompt(
    'the administrator prompt of macOS',
    'do shell script "true" with prompt "FriedLiver test: this will be cancelled" with administrator privileges',
    () => 'SecurityAgent,coreauthd,LocalAuthenticationRemoteService,LocalAuthenticationUIService',
    (window) => {
      const n = /length (\d+)/.exec(macTool('secure', String(window)))?.[1];
      return Promise.resolve(n === undefined ? undefined : Number(n));
    },
    (window) => {
      if (window && macTool('press', String(window), 'Cancel') === 'pressed') return;
      // CI's own Mac only: nothing of anyone's is waiting for an answer there.
      if (process.env.CI) execFileSync('/usr/bin/sudo', ['-n', '/usr/bin/killall', 'SecurityAgent'], { stdio: 'ignore' });
    },
  );
}
