// A check that only Windows can run: the real thing, on a real desktop. Two windows are opened, each with a
// prompt box; the Companion's own code lists them, brings each forward, pastes a prompt and presses Enter;
// each window must have received it. A picture of the screen is kept beside this file's output.
//   node test/reach-win.js [folder for the picture]
const assert = require('assert');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const reach = require('../src/reach.js');
const reachOS = require('../src/reach-os.js');

if (process.platform !== 'win32') { console.log('reach-win: skipped, this is not Windows'); process.exit(0); }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-reach-'));
const shots = path.resolve(process.argv[2] || dir);
fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (script, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...process.env, ...env }, encoding: 'utf8' });

// A stand-in for an agent app's window: a prompt box; Enter hands over what is in it and shows it.
const target = path.join(dir, 'target.ps1');
fs.writeFileSync(target, String.raw`param([string]$Title, [string]$Out, [int]$X)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$f = New-Object System.Windows.Forms.Form
$f.Text = $Title; $f.Width = 460; $f.Height = 240; $f.StartPosition = 'Manual'; $f.Left = $X; $f.Top = 90
$log = New-Object System.Windows.Forms.Label
$log.Dock = 'Fill'; $log.Font = New-Object System.Drawing.Font('Segoe UI', 12); $log.Text = 'Waiting for a prompt...'
$t = New-Object System.Windows.Forms.TextBox
$t.Dock = 'Bottom'; $t.Font = $log.Font
$t.Add_KeyDown({ if ($_.KeyCode -eq 'Enter') { [IO.File]::WriteAllText($Out, $t.Text); $log.Text = 'Received: ' + $t.Text; $t.Text = ''; $_.SuppressKeyPress = $true } })
$f.Controls.Add($log); $f.Controls.Add($t)
$f.Add_Shown({ $t.Focus() })
[System.Windows.Forms.Application]::Run($f)
`);

const names = ['project-one', 'project-two'];
const outs = names.map((n) => path.join(dir, `${n}.txt`));
const children = names.map((n, i) => spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', target, '-Title', `${n} - Companion Test`, '-Out', outs[i], '-X', String(60 + i * 500)], { stdio: 'ignore' }));

(async () => {
  try {
    reachOS.prepare(path.join(dir, 'reach'));
    assert.deepStrictEqual(await reachOS.available(), { ok: true });

    // The two windows show up in the list, under the program that owns them.
    let mine = [];
    for (let i = 0; i < 40 && mine.length < 2; i++) {
      await sleep(500);
      mine = (await reachOS.list()).filter((w) => w.title.endsWith('- Companion Test'));
    }
    console.log('windows found:', mine.map((w) => `${w.app} | ${w.title}`));
    assert.strictEqual(mine.length, 2, 'both windows are listed');
    assert.ok(mine.every((w) => w.app === 'powershell.exe'), 'each under its program');
    assert.deepStrictEqual(reach.openApps(mine), [{ key: 'powershell.exe', name: 'Powershell', count: 2 }]);
    mine.sort((a, b) => a.title.localeCompare(b.title));

    // The same prompt into each, one after the other: pasted, then Enter.
    const prompt = 'Add a dark mode toggle (to settings) + tests ~ 100%';
    ps('Set-Clipboard -Value $env:COMPANION_PROMPT', { COMPANION_PROMPT: prompt });
    for (const w of mine) {
      assert.strictEqual(await reachOS.pasteInto(w.id, { submit: reach.submitCombo('enter') }), true, `${w.title} came forward and took the keys`);
    }
    await sleep(600);

    ps(String.raw`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:COMPANION_SHOT_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`, { COMPANION_SHOT_FILE: path.join(shots, 'windows-reach.png') });

    for (const [i, out] of outs.entries()) {
      assert.strictEqual(fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '(nothing)', prompt, `${names[i]} received the prompt, whole`);
    }

    // With a shortcut to press first, and nothing pressed after: the prompt is left in the box, unsent.
    fs.unlinkSync(outs[0]);
    assert.strictEqual(await reachOS.pasteInto(mine[0].id, { focus: reach.parseCombo('ctrl+a'), submit: reach.submitCombo('none') }), true);
    await sleep(400);
    assert.strictEqual(fs.existsSync(outs[0]), false, 'with "nothing" after pasting, it is not sent');

    // A window that is gone, and an id that is not an id, are refused rather than typed at.
    assert.strictEqual(await reachOS.pasteInto('1', { submit: reach.submitCombo('enter') }), false);
    assert.strictEqual(await reachOS.pasteInto('1; calc', {}), false);
    assert.strictEqual(await reachOS.raise(mine[1].id), true);

    console.log('reach-win: all checks pass; picture at', path.join(shots, 'windows-reach.png'));
  } finally {
    for (const c of children) c.kill();
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
