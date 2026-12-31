// FriedLiver behind Maya in a real build with patches/0250, on Windows, the Mac or Linux: what shows and what does not.
// The app is started as Maya starts it, this script is the Companion on its link, and the agent is agent.mjs. Checked:
// no window (on the Mac no Dock icon either) while it works; a card opens in a small window of FriedLiver's; ended without
// being closed it comes back and tells; an ordinary start shows its window; with nobody there it ends by itself.
//   CI=1 node test/only-maya/behind-live.js <the program> <out folder>
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { wire } = require('../../src/voice.js');

const [program, out = 'behind-live'] = process.argv.slice(2);
if (!process.env.CI || !program) { console.log('behind-live: with CI set, and the program'); process.exit(0); }
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
fs.mkdirSync(out, { recursive: true });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'behind-live-'));
const data = path.join(temp, 'data');
const LINK_DIR = path.join(os.homedir(), '.friedliver', 'companion');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (f, ms, every = 100) => { for (const until = Date.now() + ms; Date.now() < until; await sleep(every)) { const v = await f(); if (v) return v; } return undefined; };
const run = (file, args, input) => { try { return execFileSync(file, args, { encoding: 'utf8', input, timeout: 60_000, stdio: ['pipe', 'pipe', 'pipe'] }).trim(); } catch (err) { return `? ${String(err.message).split('\n')[0]}`; } };
const rows = [];
const row = (name, ok, more) => { rows.push({ name, ok, ...more }); console.log(`${ok ? 'ok  ' : 'BAD '} ${name}${more ? ` ${JSON.stringify(more)}` : ''}`); };

/** The windows of FriedLiver's on the screen: [title, width, height]. */
function windows() {
  if (WIN) {
    const cs = `Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W { delegate bool P(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[StructLayout(LayoutKind.Sequential)] public struct R { public int l, t, r, b; } [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
public static List<string> All(HashSet<uint> pids) { var o = new List<string>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (pids.Contains(p) && IsWindowVisible(h)) { var s = new StringBuilder(200); GetWindowText(h, s, 200); R r; GetWindowRect(h, out r); o.Add(s + "|" + (r.r - r.l) + "|" + (r.b - r.t)); } return true; }, IntPtr.Zero); return o; } }
'@
$p = New-Object 'System.Collections.Generic.HashSet[uint32]'; Get-Process | Where-Object { $_.Path -eq $env:PROGRAM } | ForEach-Object { [void]$p.Add([uint32]$_.Id) }; [W]::All($p)`;
    process.env.PROGRAM = path.resolve(program);
    return run('powershell', ['-NoProfile', '-Command', cs]).split(/\r?\n/).filter(Boolean).map((l) => l.split('|')).filter(([, w, h]) => !(Number(w) < 2 || Number(h) < 2));
  }
  if (MAC) {
    const code = `import CoreGraphics
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in list where (w["kCGWindowOwnerName"] as? String ?? "").contains("FriedLiver") { let b = w["kCGWindowBounds"] as! [String: Any]; print("\\(w["kCGWindowName"] ?? "")|\\(b["Width"]!)|\\(b["Height"]!)|layer \\(w["kCGWindowLayer"]!)") }`;
    const f = path.join(temp, 'windows.swift');
    fs.writeFileSync(f, code);
    return run('swift', [f]).split('\n').filter(Boolean).map((l) => l.split('|'));
  }
  return run('bash', ['-c', `xdotool search --onlyvisible --name . 2>/dev/null | while read w; do p=$(xdotool getwindowpid $w 2>/dev/null) && readlink /proc/$p/exe | grep -qi friedliver && { eval $(xdotool getwindowgeometry --shell $w); echo "$(xdotool getwindowname $w)|$WIDTH|$HEIGHT"; }; done; true`]).split('\n').filter(Boolean).map((l) => l.split('|')).filter(([, w]) => Number(w) > 1);
}
/** On the Mac: whether it has an icon in the Dock ("Foreground") or not ("UIElement"). */
const dock = () => (MAC ? run('bash', ['-c', `lsappinfo info -only ApplicationType "$(lsappinfo list | grep -o '"FriedLiver" ASN:[^ ]*' | head -1 | sed 's/.*ASN/ASN/')"`]) : undefined);
function shot(name) {
  const f = path.resolve(out, `${name}.png`);
  if (WIN) run('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save('${f}')`]);
  else if (MAC) run('screencapture', ['-x', f]);
  else run('import', ['-window', 'root', f]);
}

const mains = [];
function start(behind) {
  if (behind) { fs.mkdirSync(LINK_DIR, { recursive: true }); fs.writeFileSync(path.join(LINK_DIR, 'start-hidden'), JSON.stringify({ at: Date.now(), behind: true })); }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE' && !k.startsWith('VSCODE_')));
  const log = fs.openSync(path.join(out, 'app.log'), 'a');
  const child = spawn(program, [...(behind ? ['--behind-maya'] : []), ...(process.platform === 'linux' ? ['--no-sandbox'] : []), `--user-data-dir=${data}`, `--extensions-dir=${path.join(temp, 'ext')}`], { stdio: ['ignore', log, log], env });
  if (behind) mains.push(child);
  return child;
}
function kill(pid) { if (WIN) run('taskkill', ['/F', '/T', '/PID', String(pid)]); else { run('pkill', ['-9', '-f', data]); } }

/** On the link, as Maya is. */
async function link(after = []) {
  const file = await wait(() => fs.readdirSync(LINK_DIR).filter((f) => /^voice-\d+\.json$/.test(f) && !after.includes(f))[0], 120_000);
  if (!file) return null;
  const o = JSON.parse(fs.readFileSync(path.join(LINK_DIR, file), 'utf8'));
  const got = [];
  const socket = net.connect(o.address);
  const say = (m) => socket.write(`${JSON.stringify({ v: 1, ...m })}\n`);
  let buf = '';
  socket.on('error', () => {});
  socket.setEncoding('utf8');
  socket.on('data', (d) => { buf += d; const l = buf.split('\n'); buf = l.pop(); for (const x of l) if (x) got.push(JSON.parse(x)); });
  socket.write(wire.hello(o.token));
  const ready = await wait(() => got.find((m) => m.type === 'ready'), 10_000);
  return { file, got, say, ready, close: () => socket.destroy() };
}

(async () => {
  fs.mkdirSync(path.join(data, 'User'), { recursive: true });
  fs.writeFileSync(path.join(data, 'User', 'settings.json'), JSON.stringify({ 'friedliver.agents.claude.command': process.execPath, 'friedliver.agents.claude.args': [path.join(__dirname, 'agent.mjs')], 'friedliver.voice.agent': 'claude', 'friedliver.voice.mode': 'agent', 'security.workspace.trust.enabled': false, 'update.mode': 'none', 'telemetry.telemetryLevel': 'off' }));
  try {
    let began = Date.now();
    let app = start(true);
    let maya = await link();
    row('listens', !!maya?.ready, { ms: Date.now() - began });
    if (!maya) throw new Error('it never listened');
    await sleep(12_000);
    shot('1-behind');
    row('no window', windows().length === 0, { windows: windows(), ...(MAC ? { dock: dock() } : {}) });
    if (MAC) row('no icon in the Dock', /UIElement|BackgroundOnly/.test(dock()), { dock: dock() });

    maya.say({ type: 'typed', text: 'Tidy my desktop.', id: 't1' });
    const told = await wait(() => maya.got.find((m) => m.type === 'said' && /needs your click/.test(m.text)), 60_000);
    await sleep(5000);
    shot('2-card');
    const card = windows();
    row('a card opens in a small window of its own', !!told && card.length === 1 && Number(card[0][1]) <= 520, { windows: card, said: told?.text, ...(MAC ? { dock: dock() } : {}) });

    // Ended in the middle of it: it comes back with no window, and says what it was at.
    began = Date.now();
    kill(app.pid);
    maya.close();
    await sleep(1500);
    app = start(true);
    const was = maya.file;
    maya = await link([was]);
    row('back after a crash', !!maya?.ready, { ms: Date.now() - began });
    const crashed = await wait(() => maya?.got.find((m) => m.type === 'said'), 8000);
    row('tells what it was at', /stopped unexpectedly while it worked on “Tidy my desktop/.test(crashed?.text || ''), { said: crashed?.text });
    await sleep(8000);
    row('again no window', windows().length === 0, { windows: windows() });

    // Started by the person as any app: its window shows, and no second one.
    start(false);
    await sleep(12_000);
    shot('3-opened');
    row('an ordinary start shows its window, one', windows().length === 1 && Number(windows()[0][1]) > 520, { windows: windows(), ...(MAC ? { dock: dock() } : {}) });
    kill(app.pid);
    maya.close();
    await sleep(2000);

    // Nobody there: it ends by itself.
    const before = fs.readdirSync(LINK_DIR);
    began = Date.now();
    app = start(true);
    maya = await link(before);
    maya?.close();
    const gone = await wait(() => app.exitCode !== null || app.signalCode !== null, 150_000, 500);
    row('ends by itself when Maya is gone', !!gone && !!maya, { ms: Date.now() - began });
  } catch (err) {
    row(`stopped: ${err.message}`, false);
  } finally {
    for (const m of mains) if (m.exitCode === null) kill(m.pid);
    fs.writeFileSync(path.join(out, 'rows.json'), JSON.stringify(rows, null, 1));
    const logs = path.join(data, 'logs');
    if (fs.existsSync(logs)) fs.cpSync(logs, path.join(out, 'logs'), { recursive: true });
  }
  const bad = rows.filter((r) => !r.ok);
  for (const r of bad) console.log(`::error::behind-live: ${r.name} ${JSON.stringify(r)}`);
  process.exit(bad.length ? 1 : 0);
})();
