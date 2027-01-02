// Nobody touches anything: her whole app is started with `--demo --short`, somebody at this computer (the demo's guest)
// asks her aloud, and she hears it from the sound, does it in real apps and answers. What came of it is read from her log
// and from the apps, and where ffmpeg is there the screen and the sound are filmed.
//   node test/voice/self.js <folder for the film> <her folder, with the voices> [her program, if it is a built one]
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const screen = require('../screen');

const win = process.platform === 'win32';
const [out, data, built] = process.argv.slice(2).map((a) => path.resolve(a));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-self-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const csv = path.join(home, 'data', 'logs', 'requests.csv');
const rows = () => { try { return fs.readFileSync(csv, 'utf8').trim().split(/\r?\n/).slice(1); } catch { return []; } };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(path.join(home, 'data'), { recursive: true });
  // As after the welcome, with what was fetched before.
  fs.writeFileSync(path.join(home, 'app.json'), JSON.stringify({ welcomed: true }));
  fs.writeFileSync(path.join(home, 'data', 'settings.json'), JSON.stringify({ agent: 'claude', asks: 'money', works: 'front', small: true }));
  for (const d of ['voice', 'whisper', 'brain']) {
    fs.mkdirSync(path.join(home, 'data', d), { recursive: true });
    for (const f of fs.readdirSync(path.join(data, d))) if (fs.statSync(path.join(data, d, f)).isFile() && !f.endsWith('.json')) fs.linkSync(path.join(data, d, f), path.join(home, 'data', d, f));
  }
  const room = !win && spawnSync('pactl', ['info']).status === 0;
  const film = spawnSync('ffmpeg', ['-version']).status === 0 && spawn('ffmpeg', ['-y', '-loglevel', 'error',
    ...(win ? ['-f', 'gdigrab', '-framerate', '12', '-i', 'desktop'] : ['-f', 'x11grab', '-framerate', '12', '-i', process.env.DISPLAY, ...(room ? ['-f', 'pulse', '-i', 'room.monitor'] : [])]),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', path.join(out, 'demo-by-itself.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
  // An editor here has none of the drafts of a run before.
  const fresh = win ? {} : { XDG_DATA_HOME: path.join(home, 'apps'), XDG_STATE_HOME: path.join(home, 'apps') };
  const maya = spawn(built ?? require('electron'), [...(built ? [] : [path.join(__dirname, '..', '..')]), ...(win ? [] : ['--no-sandbox']), '--data', home, '--demo', '--short',
    ...(room ? ['--use-fake-ui-for-media-stream'] : ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-audio-output'])], { env: { ...process.env, ...fresh, MAYA_LOG: '1', FRIEDLIVER_POINTER_CAPTURABLE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  for (const s of [maya.stdout, maya.stderr]) s.on('data', (d) => (said += d));
  const wanted = [[/calculator/i], [win ? /notepad/i : /editor|mousepad/i], [/type hello\W+i am maya\W+and i(?:'ve)? heard every word/i], [/tile/i], [/youtube/i], [/scroll/i]].map(([re]) => re);
  let shot = 0;
  for (const end = Date.now() + 200_000; Date.now() < end && !rows().some((r) => /scroll/i.test(r)) && maya.exitCode === null; await wait(500)) {
    if (rows().length > shot) screen(path.join(out, `self-${++shot}.png`));
  }
  await wait(6000);
  let text = '';
  if (!win) {
    const id = spawnSync('xdotool', ['search', '--onlyvisible', '--class', 'mousepad|text-editor|gedit'], { encoding: 'utf8' }).stdout.trim().split('\n').pop();
    if (id) { spawnSync('xdotool', ['windowactivate', '--sync', id, 'key', '--clearmodifiers', 'ctrl+a', 'ctrl+c']); await wait(300); text = spawnSync('xclip', ['-selection', 'clipboard', '-o'], { encoding: 'utf8', timeout: 3000 }).stdout ?? ''; }
  } else text = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes; $w = [System.Windows.Automation.AutomationElement]::FromHandle((Get-Process Notepad | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle); foreach ($k in 'Document','Edit') { $e = $w.FindFirst('Descendants', (New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::$k))); if ($e) { $e.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(500); break } }"], { encoding: 'utf8' }).stdout;
  screen(path.join(out, 'self-end.png'));
  film && film.stdin.write('q');
  const gone = new Promise((r) => maya.once('exit', r));
  maya.kill();
  await Promise.race([gone, wait(8000)]);
  if (film) await new Promise((r) => (film.exitCode !== null ? r() : film.once('exit', r)));
  console.log(rows().join('\n'));
  fs.writeFileSync(path.join(out, 'self.log'), said);
  const bad = wanted.filter((re) => !rows().some((r) => re.test(r))).map((re) => `never heard: ${re}`);
  // The first three need nothing that a computer may lack (a browser, a window that can be tiled).
  for (const re of wanted.slice(0, 4)) if (!rows().some((r) => re.test(r) && /,demo,done,/.test(r))) bad.push(`not done: ${re}`);
  if (!/hello\W+i am maya\W+and i(?:'ve)? heard every word/i.test(text)) bad.push(`the words are not in the editor: ${JSON.stringify(text.slice(0, 80))}`);
  for (const b of bad) console.log(`::error::${b}`);
  if (bad.length) console.log(said.slice(-3000)); else console.log('PASS: asked aloud, heard, done and answered, with nobody at the computer');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log(`::error::${e.stack}`); process.exit(1); });
