// A check on a real desktop (Windows or Linux): the Companion is started, Claude Code's hook is run exactly as
// Claude Code would run it — the Companion's own script, the event on standard input — and the Companion must
// take the events in. A picture of the screen, with the notifications over the character, is kept.
//   node test/cards-live.js [folder for the picture]
const assert = require('assert');
const { execFileSync, execSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const claudeHooks = require('../src/claude-hooks.js');

if (process.platform === 'darwin') { console.log('cards-live: skipped, the Mac has its own app'); process.exit(0); }

const shots = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'companion-cards-')));
fs.mkdirSync(shots, { recursive: true });
const picture = path.join(shots, `${process.platform}-cards.png`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Where the Companion looks (src/main.js), and its hook script as it writes it when notifications are turned on.
const events = path.join(os.homedir(), '.friedliver', 'companion', 'events');
const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'companion-hook-')), `${claudeHooks.MARKER}.${process.platform === 'win32' ? 'ps1' : 'sh'}`);
fs.mkdirSync(events, { recursive: true });
fs.writeFileSync(script, claudeHooks.hookScript(events, process.platform), { mode: 0o700 });
const waiting = () => fs.readdirSync(events).filter((f) => f.endsWith('.json'));
const hook = (event) => execSync(claudeHooks.hookCommand(script, process.platform), { input: JSON.stringify(event), stdio: ['pipe', 'ignore', 'inherit'] });

function takePicture(picture) {
  if (process.platform === 'win32') {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:COMPANION_SHOT_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`], { env: { ...process.env, COMPANION_SHOT_FILE: picture } });
    return;
  }
  try { execFileSync('import', ['-window', 'root', picture], { stdio: 'ignore' }); } catch {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-i', process.env.DISPLAY, '-frames:v', '1', picture]);
  }
}

(async () => {
  const app = spawn(require('electron'), ['.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
  let gone = false;
  app.on('exit', () => { gone = true; });
  try {
    await sleep(8000);
    assert.strictEqual(gone, false, 'the Companion is running');

    // The hook itself, run as Claude Code runs it: each event becomes one whole file, then the Companion takes it.
    for (const f of waiting()) fs.unlinkSync(path.join(events, f));
    const before = Date.now();
    hook({ hook_event_name: 'Stop', cwd: path.join(os.homedir(), 'shop'), session_id: 'live-1', last_assistant_message: 'Added the dark mode toggle to settings and wrote two tests. Both pass.' });
    await sleep(1500);
    hook({ hook_event_name: 'Notification', cwd: path.join(os.homedir(), 'blog'), session_id: 'live-2', message: 'Claude needs your permission to use Bash' });
    console.log('the hook ran twice in', Date.now() - before, 'ms');
    for (let i = 0; i < 40 && waiting().length; i++) await sleep(500);
    assert.deepStrictEqual(waiting(), [], 'the Companion took both events in');
    assert.deepStrictEqual(fs.readdirSync(events).filter((f) => f.endsWith('.part')), [], 'nothing left half written');

    await sleep(2500);
    assert.strictEqual(gone, false, 'and it is still running with the notifications up');
    takePicture(picture);
    assert.ok(fs.statSync(picture).size > 5000, 'a picture of the screen was kept');

    // Its menu, on Windows: a right-click where the character stands (its corner), and a second picture.
    if (process.platform === 'win32') {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', String.raw`Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace W -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);'
$a = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(($a.Width - 229), ($a.Height - 128))
Start-Sleep -Milliseconds 900
[W.M]::mouse_event(8, 0, 0, 0, [System.UIntPtr]::Zero); [W.M]::mouse_event(16, 0, 0, 0, [System.UIntPtr]::Zero)
Start-Sleep -Milliseconds 2500`], { stdio: 'inherit' });
      takePicture(path.join(shots, 'win32-menu.png'));
      assert.strictEqual(gone, false, 'still running with its menu open');

      // Maya at the top, under the pointer: the see-through window must hear the pointer (forwarded moves), so the
      // type box opens under the orb (#107). A picture only: whether the box shows is read from it by a person.
      // island.js place(): the window's middle is the work area's; the orb is 4 + 6 px down and 26 px tall.
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', String.raw`Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace W -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, System.UIntPtr e);'
$a = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(($a.Left + [int]($a.Width / 2) - 1), ($a.Top + 23))
Start-Sleep -Milliseconds 300
[W.M]::mouse_event(1, 1, 0, 0, [System.UIntPtr]::Zero)
Start-Sleep -Milliseconds 1200`], { stdio: 'inherit' });
      takePicture(path.join(shots, 'win32-island-hover.png'));
      assert.strictEqual(gone, false, 'still running with the pointer on Maya');
    }
    console.log('cards-live: all checks pass; picture at', picture);
  } finally {
    app.kill();
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
