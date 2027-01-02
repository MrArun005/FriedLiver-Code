// Maya's engine on a real desktop, as her app starts it: Electron's own Node, her cards on. Things asked in a few words
// that need no model, one that needs the small local brain, and a model (pretended, behind an address) that uses her
// tools: a real app is opened, typed into and made big, her own folder is refused, and she ends with her app.
//   node test/voice/engine.js <folder for the pictures> [her folder, with the brain's model in it]
// Linux: a desktop with a window manager, Mousepad and the tools of the Linux helper. Windows: Notepad.
const { spawn, spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { localBrain } = require('../../src/brain.js');

const win = process.platform === 'win32';
const ext = path.join(__dirname, '..', '..', '..', 'extensions', 'friedliver-agents');
const shots = path.resolve(process.argv[2]);
const data = process.argv[3] ? path.resolve(process.argv[3]) : fs.mkdtempSync(path.join(os.tmpdir(), 'maya-'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-engine-'));
const APP = win ? 'Notepad' : 'Mousepad';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bad = [];
const check = (ok, what) => { console.log(`${ok ? 'ok' : '::error::NOT'} ${what}`); if (!ok) bad.push(what); };
fs.mkdirSync(shots, { recursive: true });

const ps = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();
/** The picture a person sees, with the pointer: taken by the system, not by her. */
function picture(name) {
  const file = path.join(shots, `${name}.png`);
  if (!win) return void spawnSync('import', ['-window', 'root', file]);
  ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $p = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($p); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $p.Size); $p.Save('${file.replace(/'/g, "''")}')`);
}
/** What the app's window holds, read by something that is not hers: where it is, and its text. */
function look() {
  if (win) {
    const out = ps(`Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes; $p = Get-Process Notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { $w = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle); $r = $w.Current.BoundingRectangle; $t = ''; foreach ($k in 'Document','Edit') { $e = $w.FindFirst('Descendants', (New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::$k))); if ($e) { try { $t = $e.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(500) } catch { try { $t = $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value } catch {} }; break } }; @{ w = [int]$r.Width; h = [int]$r.Height; text = $t } | ConvertTo-Json -Compress }`);
    return out ? JSON.parse(out) : undefined;
  }
  const id = spawnSync('xdotool', ['search', '--onlyvisible', '--class', 'mousepad'], { encoding: 'utf8' }).stdout.trim().split('\n').pop();
  if (!id) return undefined;
  const g = Object.fromEntries(spawnSync('xdotool', ['getwindowgeometry', '--shell', id], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split('=')));
  // Its text, through the clipboard, as a person would take it.
  spawnSync('xdotool', ['key', '--clearmodifiers', 'ctrl+a', 'ctrl+c']);
  const text = spawnSync('xclip', ['-selection', 'clipboard', '-o'], { encoding: 'utf8', timeout: 3000 }).stdout ?? '';
  spawnSync('xdotool', ['key', '--clearmodifiers', 'ctrl+End']);
  return { w: Number(g.WIDTH), h: Number(g.HEIGHT), text };
}
/** Programs still there that were started for this engine. */
function left() {
  if (win) return ps(`Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${path.basename(root)}*' } | ForEach-Object { $_.Name + ' ' + $_.ProcessId }`);
  return spawnSync('pgrep', ['-af', path.basename(root)], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l && !l.includes('test/voice/engine.js')).join('\n');
}

/** A model that asks for one tool, then says what came of it. */
function model() {
  const seen = { tools: [], results: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'pretend' }] }));
      const q = JSON.parse(body);
      const open = (q.tools ?? []).map((t) => t.function?.name).find((n) => /system_open$/.test(n));
      seen.tools.push(...(q.tools ?? []).map((t) => t.function?.name));
      const last = q.messages.at(-1);
      const reply = (message) => {
        if (!q.stream) return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', ...message }, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] }));
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const delta = message.tool_calls ? { tool_calls: message.tool_calls.map((t, index) => ({ index, ...t })) } : message;
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', ...delta } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] })}\n\n`);
        res.end('data: [DONE]\n\n');
      };
      if (last.role === 'tool') {
        const text = typeof last.content === 'string' ? last.content : JSON.stringify(last.content);
        seen.results.push(text);
        return reply({ content: `It answered: ${text.slice(0, 200)}` });
      }
      const words = JSON.stringify(last.content);
      const args = /settings file you keep/.test(words) ? { path: path.join(data, 'settings.json') } : { app: win ? 'Paint' : 'Calculator' };
      if (!open) return reply({ content: 'I have no tools.' });
      // Asked whether it is done: it is.
      if (!/sums with|settings file you keep/.test(words)) return reply({ content: 'The app is open.' });
      reply({ content: null, tool_calls: [{ id: `call_${seen.results.length + 1}`, type: 'function', function: { name: open, arguments: JSON.stringify(args) } }] });
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ seen, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => server.close() })));
}

async function main() {
  const { build } = require(path.join(ext, 'node_modules', 'esbuild'));
  const core = path.resolve(ext, '../../agent-core');
  const shared = { bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', absWorkingDir: ext, nodePaths: [path.join(ext, 'node_modules')], alias: { '@friedliver/main': path.join(core, 'main') } };
  await Promise.all([['src/standalone/main.ts', 'maya.js'], ['src/bridge/server.ts', 'bridge.js'], [path.join(core, 'main/agents/openaiAcpMain.ts'), 'openai-agent.js']].map(([from, to]) => build({ ...shared, entryPoints: [from], outfile: path.join(root, 'dist', to) })));
  if (!win) execFileSync('sh', [path.join(ext, 'native/linux/install.sh'), path.join(root, 'bin')]);

  const brain = process.argv[3] ? localBrain({ dataDir: data, resourcesDir: path.join(__dirname, '..', '..', 'vendor'), log: (l) => console.log(l) }) : null;
  if (brain) { const t = Date.now(); const up = await brain.ready(); console.log(`the small brain: ${up ? 'ready' : 'not ready'} in ${Date.now() - t} ms`); check(up, 'the small brain is up and quick enough'); }
  const thinker = await model();

  const began = Date.now();
  const child = spawn(require('electron'), [path.join(root, 'dist', 'maya.js'), '--root', root, '--data', data], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', FRIEDLIVER_POINTER_CAPTURABLE: '1', ...(brain ? { MAYA_BRAIN: brain.address } : {}) }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const lines = [];
  let err = '';
  child.stderr.on('data', (d) => (err += d));
  readline.createInterface({ input: child.stdout }).on('line', (l) => { lines.push({ at: Date.now(), ...JSON.parse(l) }); });
  const tell = (o) => child.stdin.write(`${JSON.stringify(o)}\n`);
  const until = async (is, from, ms = 30_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(20)) { const f = lines.slice(from).find(is); if (f) return f; }
    throw new Error(`not in time; last: ${lines.slice(-4).map((l) => JSON.stringify(l).slice(0, 400)).join('\n')}\n${err.slice(-1500)}`);
  };
  /** Asks, allows what a click allows, and tells how long it took until she said it was done. */
  const ask = async (text, ms) => {
    const from = lines.length;
    const t = Date.now();
    // Her app names what is in front (maya-cross/src/front.js).
    tell({ type: 'ask', text, how: 'typed', front: APP });
    const end = await until((l) => l.type === 'said' && ['done', 'error'].includes(l.message.type), from, ms);
    const said = lines.slice(from).filter((l) => l.type === 'said' && ['said', 'error'].includes(l.message.type)).map((l) => l.message.text ?? l.message.message).join(' / ');
    console.log(`"${text}": ${end.message.type} in ${end.at - t} ms, said: ${said}`);
    return { ok: end.message.type === 'done', said, ms: end.at - t, from };
  };
  const ready = await until((l) => l.type === 'ready', 0);
  console.log(`her engine: ready in ${ready.at - began} ms, found ${JSON.stringify(ready.found)}`);
  if (process.env.MAYA_WANTS) for (const a of process.env.MAYA_WANTS.split(',')) check(ready.found.includes(a), `${a} is found`);
  tell({ type: 'settings', set: { asks: 'money', works: 'front', small: true } });
  tell({ type: 'near' });

  check((await ask(`open ${APP}`, 60_000)).ok, `"open ${APP}"`);
  for (const end = Date.now() + 15_000; Date.now() < end && !look(); ) await wait(300);
  check(!!look(), `${APP} is on the screen`);
  picture('1-opened');
  const typing = ask('type hello from Maya', 60_000);
  for (let i = 1; i <= 5; i++) { await wait(100); picture(`2-typing-${i}`); }
  check((await typing).ok, '"type hello from Maya"');
  await wait(600);
  const typed = look();
  check(/hello from Maya/i.test(typed?.text ?? ''), `the words are in ${APP}: ${JSON.stringify(typed?.text?.slice(0, 60))}`);
  const pointers = win ? ps(`(Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${child.pid} -and $_.Name -like 'powershell*' }).Count`) : spawnSync('pgrep', ['-fc', `${root}/bin/friedliver-pointer`], { encoding: 'utf8' }).stdout.trim();
  check(Number(pointers) > 0, 'her pointer is up');

  const before = look();
  const big = await ask('make this window as big as it goes', 60_000);
  await wait(1000);
  const after = look();
  check(big.ok && after.w > before.w, `said in her own words by the small brain: the window went from ${before.w} to ${after.w}`);
  picture('3-big');

  // A model that uses her tools: one step that is fine, one into her own folder.
  tell({ type: 'settings', set: { agent: 'own', own: { url: thinker.url, model: 'pretend' } } });
  const fresh = lines.length;
  tell({ type: 'new' });
  await until((l) => l.type === 'said' && /^New chat/.test(l.message.text ?? ''), fresh);
  await wait(300);
  const other = await ask('please get me something to do sums with, whichever program there is', 60_000);
  check(other.ok && thinker.seen.results.length >= 1 && /Opened (?:Calculator|Paint)/.test(thinker.seen.results[0]), `a model's step in an app: ${JSON.stringify(thinker.seen.results[0]?.slice(0, 160))}`);
  await wait(1500);
  picture('4-model');
  const n = thinker.seen.results.length;
  await ask('please show me what is in the settings file you keep for yourself', 60_000);
  const own = thinker.seen.results[n] ?? '';
  check(own && /keeps|private|protected|refus|not|never/i.test(own), `her own folder is refused: ${JSON.stringify(own.slice(0, 200))}`);

  const gone = new Promise((r) => child.once('exit', r));
  const t = Date.now();
  child.stdin.end();
  const code = await Promise.race([gone, wait(8000).then(() => 'still there')]);
  check(code === 0, `she ends with her app (${code}) in ${Date.now() - t} ms`);
  brain?.dispose();
  await wait(1500);
  const rest = left();
  check(!rest, `nothing of hers stays: ${rest || 'nothing'}`);
  console.log(fs.readFileSync(path.join(data, 'logs', 'requests.csv'), 'utf8'));
  thinker.close();
  if (bad.length) { console.log(err.slice(-3000)); process.exit(1); }
  process.exit(0);
}
main().catch((e) => { try { picture('failed'); } catch { /* No screen. */ } console.log(`::error::${e.stack}`); process.exit(1); });
