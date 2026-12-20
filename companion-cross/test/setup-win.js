// The first launch on a real Windows desktop: the Companion starts with no settings, its setup window shows by itself,
// and is used through UI Automation as a screen reader or a person's clicks would: it says "Hey Maya" and offers no
// character to pick, the microphone row says what Windows' privacy switches say (read here with reg.exe), Done. The
// settings must then hold the wake word on and the setup finished, and the choice must be shared for FriedLiver's
// setup, with Maya's name. Then FriedLiver's side: the helper's look it writes (Panda) must be taken by the running
// Companion by itself, without changing the name she answers to. Started again, the setup does not show. Pictures of
// the screen are kept.
//   node test/setup-win.js [folder for the pictures]
const assert = require('assert');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const setup = require('../src/setup.js');

if (process.platform !== 'win32') { console.log('setup-win: skipped, Windows only'); process.exit(0); }

const shots = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'companion-setup-')));
fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (script, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 120_000 }).trim();

function picture(name) {
  const file = path.join(shots, `win32-setup-${name}.png`);
  ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:SHOT, [System.Drawing.Imaging.ImageFormat]::Png)`, { SHOT: file });
  return file;
}

// UI Automation on the setup window: find it, list what it shows, press a button by its name (Invoke, else a real
// click at its middle). Fixed script; the name comes in through the environment.
const UIA = String.raw`Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type -Namespace W -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);'
$A = [System.Windows.Automation.AutomationElement]; $S = [System.Windows.Automation.TreeScope]
$win = $null
for ($i = 0; $i -lt 60 -and $win -eq $null; $i++) {
  $win = $A::RootElement.FindFirst($S::Children, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Set Up Companion')))
  if ($win -eq $null) { Start-Sleep -Milliseconds 500 }
}
if ($win -eq $null) { 'NO WINDOW'; exit 0 }
# Every name in the window, through the raw view (Chromium's page sits under its "Chrome Legacy Window").
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
function Names($e, $depth) {
  if ($depth -gt 30) { return }
  $c = $walker.GetFirstChild($e)
  while ($c -ne $null) {
    $n = $c.Current.Name
    if ($n) { $n }
    Names $c ($depth + 1)
    $c = $walker.GetNextSibling($c)
  }
}
if ($env:WHAT -eq 'list') {
  for ($i = 0; $i -lt 20; $i++) {
    $names = @(Names $win 0)
    if ($names -contains 'Done') { break }
    Start-Sleep -Milliseconds 500
  }
  $names -join "\n"; exit 0
}
$b = $null
function Find($e, $depth) {
  if ($depth -gt 30) { return $null }
  $c = $walker.GetFirstChild($e)
  while ($c -ne $null) {
    if ($c.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $c.Current.Name -eq $env:NAME) { return $c }
    $hit = Find $c ($depth + 1)
    if ($hit -ne $null) { return $hit }
    $c = $walker.GetNextSibling($c)
  }
  return $null
}
for ($i = 0; $i -lt 20 -and $b -eq $null; $i++) { $b = Find $win 0; if ($b -eq $null) { Start-Sleep -Milliseconds 500 } }
if ($b -eq $null) { 'NO BUTTON'; exit 0 }
try { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); 'INVOKED' }
catch {
  $r = $b.Current.BoundingRectangle
  [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2))
  Start-Sleep -Milliseconds 300
  [W.M]::mouse_event(2, 0, 0, 0, [System.UIntPtr]::Zero); [W.M]::mouse_event(4, 0, 0, 0, [System.UIntPtr]::Zero)
  'CLICKED'
}`;
const list = () => ps(UIA, { WHAT: 'list' }).split(/\\n|\r?\n/).filter(Boolean);
const press = (name) => ps(UIA, { WHAT: 'press', NAME: name });

// Where Electron keeps the Companion's settings (app.getPath('userData'): its product name, or its package name).
const dirs = ['FriedLiver Companion', 'friedliver-companion'].map((d) => path.join(process.env.APPDATA, d));
const settingsFile = () => dirs.map((d) => path.join(d, 'settings.json')).find((f) => fs.existsSync(f));
const readSettings = () => { const f = settingsFile(); return f ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; };
/** What the Companion logged as errors nothing caught (main.js errors.log), for the log. */
const errorsLogged = () => dirs.map((d) => path.join(d, 'errors.log')).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n').slice(-4000);
const until = async (what, ok, ms = 20_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = what();
    if (ok(v) || Date.now() > end) return v;
    await sleep(500);
  }
};

function regMic() {
  const vals = setup.MIC_KEYS.map((k) => { try { return setup.regValue(execFileSync('reg.exe', ['query', k, '/v', 'Value'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return null; } });
  return { vals, state: setup.micState(vals) };
}

(async () => {
  // A first launch: no settings of the Companion's (kept and put back if this machine had some), no shared choice.
  const backups = [];
  for (const d of dirs) {
    const f = path.join(d, 'settings.json');
    if (fs.existsSync(f)) { backups.push([f, fs.readFileSync(f)]); fs.unlinkSync(f); }
  }
  const shared = setup.sharedPath();
  const sharedBefore = fs.existsSync(shared) ? fs.readFileSync(shared) : null;
  if (sharedBefore) fs.unlinkSync(shared);
  const start = () => spawn(require('electron'), ['.', '--no-sandbox'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
  let app = start();
  try {
    await sleep(6000);
    const names = list();
    console.log('the setup window shows:', names.join(' | '));
    assert.ok(names.length > 1 && !names.includes('NO WINDOW'), 'the setup window opened by itself on the first launch');
    for (const want of ['Done', 'Continue in FriedLiver']) assert.ok(names.includes(want), `it offers ${want}`);
    assert.ok(names.some((n) => n.includes('Hey Maya')), 'it says what to say: Hey Maya');
    for (const look of ['Bolt', 'Fox', 'Owl', 'Panda', 'Thunder']) assert.ok(!names.includes(look), `no character to pick (${look})`);
    // The microphone row says what Windows' switches say.
    const mic = regMic();
    console.log('reg.exe says the microphone switches are', mic.vals, '→', mic.state);
    await sleep(2500);
    const shown = list();
    assert.ok(shown.includes(mic.state === 'granted' ? '✓ On' : 'Off'), `the microphone row says ${mic.state} (${shown.filter((n) => /On|Off|Could not/.test(n)).join(', ')})`);
    if (mic.state === 'missing') assert.ok(shown.includes('Open Microphone Settings'), 'with a button to the privacy page');
    assert.ok(shown.some((n) => n.includes('Windows protected your PC')), 'the SmartScreen note');
    picture('first-launch');

    console.log('Done:', press('Done'));
    const done = await until(readSettings, (s) => s.setupDone === true);
    if (done.setupDone !== true) { console.log('Done not taken; errors logged:', errorsLogged() || 'none'); picture('done-not-taken'); }
    assert.strictEqual(done.setupDone, true, 'the setup is finished');
    assert.strictEqual(done.wakeWord, true, 'the wake word is on');
    assert.deepStrictEqual(list(), ['NO WINDOW'], 'the window closed');
    assert.ok(!('wakeName' in done), 'no name of its own: she is Maya');
    const own = await until(() => setup.readShared(), (s) => s && s.by === 'companion');
    assert.deepStrictEqual(own && [own.by, own.wake, own.name], ['companion', true, 'Maya'], 'the choice is shared for FriedLiver, with her name');

    // FriedLiver's setup writes the helper's look (Panda): the running Companion takes it by itself; she is still Maya.
    fs.mkdirSync(path.dirname(shared), { recursive: true });
    fs.writeFileSync(shared, JSON.stringify({ v: 1, character: 'panda', wake: true, at: Date.now() + 1000, by: 'editor' }));
    const panda = await until(readSettings, (s) => s.character === 'panda.svg', 15_000);
    // What to look at when it was not taken: whether the Companion still runs, and what each side holds now.
    if (panda.character !== 'panda.svg') {
      console.log('not taken: companion running', app.exitCode === null, 'settings', JSON.stringify({ character: panda.character, sharedSetupAt: panda.sharedSetupAt }), 'shared', fs.existsSync(shared) ? fs.readFileSync(shared, 'utf8') : 'none');
      console.log('windows now:', ps(String.raw`Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.ProcessName + ': ' + $_.MainWindowTitle }`).trim().split(/\r?\n/).join(' | '));
      picture('panda-not-taken');
      console.log('errors logged:', errorsLogged() || 'none');
    }
    assert.strictEqual(panda.character, 'panda.svg', 'the helper\'s look chosen in FriedLiver is taken');
    assert.strictEqual(panda.wakeWord, true);
    assert.ok(!('wakeName' in panda), 'the look does not name her');
    await sleep(1500);
    picture('panda-from-friedliver');

    // Started again: finished, so no setup window.
    app.kill();
    await sleep(2000);
    app = start();
    await sleep(8000);
    assert.deepStrictEqual(list(), ['NO WINDOW'], 'not shown again once finished');
    console.log('setup-win: all checks pass; pictures in', shots);
  } finally {
    app.kill();
    await sleep(1000);
    // The runner's later checks start the Companion too: finished, so no window over them, and with the wake word
    // off again, so it isn't listening during them. A machine that had settings gets its own back.
    const f = settingsFile();
    if (!backups.length && f) fs.writeFileSync(f, JSON.stringify({ ...readSettings(), wakeWord: false, setupDone: true }, null, 2));
    for (const [file, data] of backups) fs.writeFileSync(file, data);
    if (sharedBefore) fs.writeFileSync(shared, sharedBefore);
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
