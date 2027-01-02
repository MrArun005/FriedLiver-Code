// Her whole app on a real desktop, used with a real mouse and keyboard, with a pretend agent in Claude's place and a
// pretend model at an address of its own: everything a person can do with her but talking (test/voice has that).
//   node test/live.js <pictures folder> [her program, if it is a built one]
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { launch, hands, wait, LINUX } = require('./real');
const screen = require('./screen');
const shop = require('./shop');

const shots = path.resolve(process.argv[2] || 'shots');
const built = process.argv[3] && path.resolve(process.argv[3]);
const here = path.join(__dirname, '..');
const ext = path.join(here, '..', 'extensions', 'friedliver-agents');
const ORB = 'orb.html', WIN = 'window.html', BOX = LINUX ? 'type:orb.html' : ORB;

/** Claude's place on the PATH: the repository's pretend agent, as its tests use it. */
function pretend(dir) {
  const { buildSync } = require(path.join(ext, 'node_modules', 'esbuild'));
  buildSync({ entryPoints: [path.join(here, '..', 'agent-core', 'demo', 'fakeAgent.mjs')], outfile: path.join(dir, 'agent.js'), bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent', nodePaths: [path.join(ext, 'node_modules')] });
  // It says back the person's own words only, not the notes that come with them; and "pay" presses the
  // shop's button (test/shop.js) with her own tools, as a real agent would.
  let agent = fs.readFileSync(path.join(dir, 'agent.js'), 'utf8');
  const put = (was, now) => { assert.equal(agent.split(was).length, 2, was); agent = agent.replace(was, () => now); };
  put('${text}${imageCount', '${command}${imageCount');
  put('if (command === "chats") {', `if (command === "pay") {
      try {
        const apps = await useTool(sessionId, "system_apps", {});
        const seen = await useTool(sessionId, "system_ui_read", { app: "mayashop" });
        const id = (/(#[^ ]+) button "Place order"/i.exec(seen) || [])[1];
        if (!id) throw new Error("no button in: " + seen + apps);
        await useTool(sessionId, "system_ui_act", { app: "mayashop", id, action: "press", effect: "pay" });
        await say(client, sessionId, "It is ordered.");
      } catch (err) { if (err.message === "cancelled") return { stopReason: "cancelled" }; await say(client, sessionId, "Nothing ordered: " + err.message); }
    } else if (command === "chats") {`);
  fs.writeFileSync(path.join(dir, 'agent.js'), agent);
  for (const name of ['claude-agent-acp', 'claude']) {
    if (LINUX) fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'agent.js')}" "$@"\n`, { mode: 0o755 });
    else fs.writeFileSync(path.join(dir, `${name}.cmd`), `@echo off\r\n"${process.execPath}" "${path.join(dir, 'agent.js')}" %*\r\n`);
  }
}
/** A model online, with a key. */
function model() {
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer k-very-secret') return void res.writeHead(401).end();
    if (req.url === '/v1/models') return void res.end(JSON.stringify({ data: [{ id: 'small-one' }, { id: 'large-one' }] }));
    req.resume().on('end', () => res.end(JSON.stringify({ choices: [{ message: { content: 'Said by the small one.' } }] })));
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}/v1`, close: () => { server.closeAllConnections(); server.close(); } })));
}
const engines = () => (LINUX
  ? execFileSync('sh', ['-c', 'pgrep -f "[d]ist/maya.js --root" || true'], { encoding: 'utf8' })
  : execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -ne 'powershell.exe' -and $_.CommandLine -like '*maya.js*--root*' } | ForEach-Object { $_.ProcessId }"], { encoding: 'utf8' })).trim().split(/\s+/).filter(Boolean).map(Number);

async function main() {
  fs.mkdirSync(shots, { recursive: true });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-live-'));
  const bin = path.join(home, 'bin'), data = path.join(home, 'data');
  fs.mkdirSync(bin);
  pretend(bin);
  const online = await model();
  const env = { ...process.env, ...(LINUX ? { HOME: home, SHELL: '/bin/sh' } : {}) };
  const PATH = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  env[PATH] = `${bin}${path.delimiter}${env[PATH]}`;
  const program = built ?? require('electron');
  const args = [...(built ? [] : [here]), ...(LINUX ? ['--no-sandbox'] : []), '--data', data];
  const again = (...more) => new Promise((resolve, reject) => spawn(program, [...args, ...more], { env, stdio: 'ignore' }).once('exit', resolve).once('error', reject));
  const rows = () => { try { return fs.readFileSync(path.join(data, 'data', 'logs', 'requests.csv'), 'utf8'); } catch { return ''; } };
  const settings = () => JSON.parse(fs.readFileSync(path.join(data, 'data', 'settings.json'), 'utf8'));
  let n = 0;
  const shot = (name) => screen(path.join(shots, `live-${String(++n).padStart(2, '0')}-${name}.png`));
  const ok = (what) => console.log(`ok  ${what}`);

  assert.deepEqual(engines(), [], 'another engine of hers runs already');
  let maya = await launch(program, args, env);
  const shown = async (name = WIN) => !!(await maya.window(name))?.shown;
  const says = (text, ms) => maya.until(`"${text}" under her button`, async () => (await maya.text(ORB)).includes(text), ms);
  const has = (text, ms) => maya.until(`"${text}" in her window`, async () => (await maya.text(WIN)).includes(text), ms);
  const still = async (is, why) => { for (let i = 0; i < 8; i++) { assert.ok(await is(), why); await wait(100); } };
  try {
    // ---- the first start
    await maya.until('the welcome', async () => await shown() && (await maya.text(WIN)).includes('Hi, I’m Maya'));
    await maya.until('Start can be pressed', () => maya.page(WIN, () => document.querySelector('[data-key=start]')?.disabled === false), 30_000);
    await wait(500);
    shot('welcome');
    const shortcut = /Call me any time with (.+)/.exec(await maya.text(WIN))?.[1].trim();
    assert.match(shortcut ?? '', /^(Ctrl|Alt) (Alt|Shift) Space$/, 'a shortcut was free');
    // The pretend agent takes its words as they are typed only where she asks at each step.
    await maya.click(WIN, 'At each step');
    await maya.click(WIN, 'Start');
    await says(`Click to talk · ${shortcut} to type`);
    assert.equal(await shown(), false);
    await maya.until('the settings are kept', () => settings().agent === 'claude' && settings().asks === 'steps');
    assert.equal(engines().length, 1);
    ok('the first start: the welcome, what she thinks with, and how to call her');

    // ---- typed, by the shortcut
    const keys = shortcut.toLowerCase().replaceAll(' ', '+');
    const box = (typing) => maya.until(typing ? 'the type box has the keyboard' : 'the type box is gone', async () => {
      const w = await maya.window(BOX);
      const focused = w?.shown && w.focused && await maya.page(BOX, () => document.activeElement?.id === 'ask' && !document.getElementById('box').hidden);
      return !!focused === typing;
    });
    await hands.move(300, 700);
    await hands.press(keys);
    await box(true);
    await hands.type('hello there');
    shot('typed');
    await hands.press('Return');
    await box(false);
    await says('You said: hello there');
    shot('answered');
    await maya.until('its row in the log', () => /,hello there,typed,done,/.test(rows()));
    assert.equal(await shown(), false, 'nothing opened by itself');
    ok('asked in writing with the shortcut: answered under the button, and in the log as typed');

    await hands.press(keys);
    await box(true);
    await hands.type('not this');
    await hands.press('Escape');
    await box(false);
    await hands.press(keys);
    await box(true);
    assert.equal(await maya.page(BOX, () => document.getElementById('ask').value), '');
    await hands.press('Escape');
    await box(false);
    ok('Escape closes the type box and keeps nothing');

    const ask = async (words) => {
      await hands.press(keys);
      await box(true);
      await hands.type(words);
      await hands.press('Return');
    };

    // ---- a question: a line, and its card only when that is clicked
    await hands.move(300, 700);
    await ask('ask-user');
    await says('Maya needs you');
    await still(async () => !(await shown()), 'a card opened by itself');
    shot('question-waits');
    await maya.click(ORB, { css: '#chip' });
    await maya.until('the card under the button', shown);
    await has('Which store');
    await wait(300);
    shot('question-card');
    const orb = await maya.window(ORB), card = await maya.window(WIN);
    assert.ok(card.y >= orb.y + 70 && card.y < orb.y + 110 && Math.abs(card.x + card.width / 2 - orb.x - orb.width / 2) <= 1, 'the card is under the button');
    await maya.click(WIN, 'Hide');
    await maya.until('the card is hidden', async () => !(await shown()));
    await says('Maya needs you');
    await maya.click(ORB, { css: '#chip' });
    await maya.until('the card again', shown);
    assert.equal(await maya.page(WIN, () => document.querySelector('[data-key=go]').disabled), true, 'an answer with nothing picked');
    await maya.click(WIN, 'SQLite');
    await maya.click(WIN, 'Answer');
    await says('You answered: SQLite');
    assert.equal(await shown(), false);
    ok('a question waits under the button, opens by a click, hides by ×, and is answered with what was picked');

    // ---- a payment in a real app: only by holding
    const paid = path.join(home, 'paid');
    const till = shop(home, paid);
    try {
      await wait(1500);
      await ask('pay');
      await says('Maya needs you', 30_000);
      await maya.click(ORB, { css: '#chip' });
      await maya.until('the card', shown);
      await has('Hold to pay');
      await has('Spends money');
      const hold = await maya.spot(WIN, { css: '.hold' });
      await hands.click(...hold);
      await maya.page(WIN, () => { document.querySelector('.hold').focus(); document.querySelector('.hold').click(); });
      await hands.press('Return');
      await hands.move(...hold);
      await hands.down();
      await wait(400);
      shot('held-a-little');
      await hands.move(hold[0] - 150, hold[1]);
      await wait(900);
      await hands.up();
      await still(async () => !fs.existsSync(paid) && (await maya.text(WIN)).includes('Hold to pay'), 'a click, a key or a hold that left the button paid');
      await hands.move(...hold);
      await hands.down();
      await wait(1300);
      await has('Let go');
      shot('held-long-enough');
      assert.ok(!fs.existsSync(paid));
      await hands.up();
      await maya.until('the order is placed', () => fs.existsSync(paid), 30_000);
      await says('It is ordered.', 30_000);
      shot('paid');
      ok('a payment in a real app: a click, a key and a broken hold do nothing; a second of holding pays');
    } finally {
      till.kill();
    }
    fs.rmSync(paid);
    const second = shop(home, paid);
    try {
      await wait(1500);
      await ask('pay');
      await says('Maya needs you', 30_000);
      await maya.click(ORB, { css: '#chip' });
      await maya.until('the card', shown);
      await maya.click(WIN, 'Don’t allow');
      await says('Nothing ordered', 30_000);
      assert.ok(!fs.existsSync(paid));
      ok('“Don’t allow” pays nothing');
    } finally {
      second.kill();
    }

    // ---- at work: the list, taking one off, and stopping
    await ask('wait');
    await says('Thinking…');
    await maya.main((e) => { e.Menu.prototype.popup = function () { globalThis.herMenu = this; }; e.shell.showItemInFolder = (f) => { globalThis.herLog = f; }; });
    await maya.click(ORB, { css: '#orb' }, true);
    const labels = await maya.until('her menu', () => maya.main(() => globalThis.herMenu?.items.map((i) => i.label)));
    assert.deepEqual(labels, ['Open Maya', 'Stop', 'Start or Stop the Demo', '', 'Settings', 'Show the Log', 'Put Maya Back at the Top', 'Quit Maya']);
    const choose = (label) => maya.main((_e, l) => void globalThis.herMenu.items.find((i) => i.label === l).click(), label);
    await choose('Open Maya');
    await maya.until('her window, with the keyboard', async () => (await maya.window(WIN)).focused);
    await has('Thinking…');
    for (const [words, next] of [['after that find the newest PDF', 'find the newest PDF'], ['then play some calm jazz', 'play some calm jazz']]) {
      await hands.type(words);
      await hands.press('Return');
      await has(next);
    }
    await says('2 next');
    await wait(300);
    shot('at-work-with-a-list');
    await maya.click(WIN, 'Take off: play some calm jazz');
    await maya.until('it is off the list', () => maya.page(WIN, () => document.querySelectorAll('.job').length === 1));
    // A word about the job at hand goes to it, and ends this one; then the list goes on.
    await hands.type('use the blue one');
    await hands.press('Return');
    await maya.until('the next on her list is done', () => /,(after that )?find the newest PDF,[a-z]*,done,/.test(rows()));
    assert.doesNotMatch(rows(), /^[^,]*,play some calm jazz,/m);
    await maya.until('the answer in her window', async () => await shown() && (await maya.text(WIN)).includes('You said: find the newest PDF'));
    await wait(300);
    shot('answer-in-her-window');
    await hands.type('wait');
    await hands.press('Return');
    await maya.until('her window leaves the screen to the work', async () => !(await shown()));
    await says('Thinking…');
    await choose('Open Maya');
    await maya.until('the stop sign', () => maya.page(WIN, () => !!document.querySelector('[title=Stop]')));
    await maya.click(WIN, 'Stop');
    await maya.until('stopped', () => /,wait,typed,stopped,/.test(rows()));
    ok('while she works more can be asked: a list, one taken off it, a word about the job at hand; and she is stopped');
    await maya.click(WIN, 'New chat');
    await has('New chat. What should I do?');
    await hands.press('Escape');
    await maya.until('her window is hidden', async () => !(await shown()));
    await choose('Show the Log');
    assert.equal(await maya.main(() => globalThis.herLog), path.join(data, 'data', 'logs', 'requests.csv'));
    ok('the menu: every item of the Mac’s; Open and the Log do what they say');

    // The stop square under the pointer, and the box that follows it.
    await ask('wait');
    await says('Thinking…');
    await maya.click(ORB, { css: '#orb' });
    await box(true);
    shot('stopped-and-asked');
    await maya.until('stopped', () => (rows().match(/,wait,typed,stopped,/g) ?? []).length === 2);
    await hands.press('Escape');
    await box(false);
    ok('a click on the button while she works stops her and asks what now');

    // ---- dragged, and back
    await hands.move(300, 700);
    const at = await maya.spot(ORB, { css: '#orb' }), from = await maya.window(ORB);
    await hands.move(...at);
    await hands.down();
    for (const k of [0.2, 0.5, 0.8, 1]) await hands.move(at[0] - 200 * k, at[1] + 300 * k);
    await hands.up();
    const to = await maya.window(ORB);
    assert.ok(Math.abs(to.x - from.x + 200) < 6 && Math.abs(to.y - from.y - 300) < 6, `dragged from ${from.x},${from.y} to ${to.x},${to.y}`);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'app.json'), 'utf8')).orb, { x: to.x, y: to.y });
    await choose('Put Maya Back at the Top');
    await maya.until('she is at the top again', async () => (await maya.window(ORB)).y === from.y);
    ok('dragged, she stays there; the menu puts her back');

    // ---- settings, and a model of one's own
    await choose('Settings');
    await has('Asks you');
    await maya.click(WIN, 'For money only');
    await maya.click(WIN, 'Behind');
    await maya.click(WIN, 'Small requests');
    await maya.until('they are kept', () => { const s = settings(); return s.asks === 'money' && s.works === 'background' && s.small === false; });
    await maya.click(WIN, { css: '[data-key=models]' });
    await has('Online, with your own key');
    await maya.page(WIN, () => { const s = document.querySelector('select'); s.selectedIndex = s.options.length - 1; s.dispatchEvent(new Event('change')); });
    await maya.click(WIN, { css: '[data-key=address]' });
    await hands.type(online.url);
    await maya.click(WIN, { css: '[data-key=key]' });
    await hands.type('k-wrong');
    await maya.click(WIN, 'Connect');
    await has('The key was not accepted.');
    await maya.click(WIN, { css: '[data-key=key]' });
    await hands.type('k-very-secret');
    await hands.press('Return');
    await has('small-one');
    await wait(300);
    shot('models');
    await maya.click(WIN, 'small-one');
    await maya.until('the model is kept', () => settings().own?.model === 'small-one' && settings().agent === 'own');
    await hands.press('Escape');
    await ask('hello');
    await says('Said by the small one.', 30_000);
    for (const f of fs.readdirSync(data, { recursive: true, withFileTypes: true })) if (f.isFile()) {
      let all = '';
      try { all = fs.readFileSync(path.join(f.parentPath ?? f.path, f.name), 'latin1'); } catch { /* one Chromium holds */ }
      assert.ok(!all.includes('k-very-secret'), `the key is readable in ${f.name}`);
    }
    ok('settings are kept; a model at any address answers, a wrong key is said, and the key is readable in no file');

    // ---- an app, for real, with no model at all
    if (!LINUX) {
      await choose('Settings');
      await maya.click(WIN, 'In front');
      await hands.press('Escape');
      await ask('open notepad');
      const pads = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq notepad.exe', '/NH'], { encoding: 'utf8' }).toLowerCase().includes('notepad.exe');
      await maya.until('Notepad is open', pads, 40_000);
      await maya.until('the log has it', () => /,open notepad,typed,done,/.test(rows()), 30_000);
      await wait(1000);
      shot('opened-notepad');
      execFileSync('taskkill', ['/IM', 'notepad.exe', '/F'], { stdio: 'ignore' });
      ok('“open notepad” opened Notepad');
    }

    // ---- her engine gone, and back
    const [engine] = engines();
    process.kill(engine, 'SIGKILL');
    await says('stopped and started again');
    await maya.until('a new engine', () => engines().length === 1 && engines()[0] !== engine);
    ok('her engine killed: said, and a new one runs');

    // ---- one of her only
    await hands.move(300, 700);
    assert.equal(await again(), 0);
    await maya.until('started again, she opens', shown);
    await hands.press('Escape');
    await maya.until('hidden', async () => !(await shown()));
    assert.equal(await again('--type'), 0);
    await box(true);
    await hands.press('Escape');
    assert.equal(engines().length, 1);
    ok('started again she is opened, and with --type asks; there is only one of her');

    await choose('Quit Maya');
    maya.letGo();
    await Promise.race([maya.ended(), wait(10_000).then(() => { throw new Error('she did not quit'); })]);
    for (let i = 0; engines().length && i < 30; i++) await wait(200);
    assert.deepEqual(engines(), [], 'her engine stayed after she quit');
    ok('she quits, and her engine with her');

    // ---- the next start
    maya = await launch(program, args, env);
    await maya.until('her button', () => shown(ORB));
    await maya.until('her engine', () => engines().length === 1);
    await wait(2000);
    assert.equal(await shown(), false, 'no welcome a second time, and no window');
    // Where the desktop has no keyring (a bare X server) the key was kept in memory only, and is gone: as her page says.
    const kept = fs.readFileSync(path.join(data, 'keys.json'), 'utf8') !== '{}';
    assert.ok(kept || LINUX, 'Windows always keeps a key');
    await ask('hello');
    if (kept) await says('Said by the small one.', 30_000);
    else {
      await says('key', 30_000);
      await maya.until('the log says why', () => /,hello,typed,error,/.test(rows()));
    }
    ok(`the next start: no welcome, the settings are there, and the key ${kept ? 'too' : 'is not (no keyring here)'}`);
    if (/TypeError|ReferenceError|Unhandled/.test(maya.said)) throw new Error(maya.said);
    console.log(rows());
  } catch (err) {
    try { shot('failed'); } catch { /* no screen */ }
    console.error(rows());
    const logs = path.join(data, 'data', 'logs');
    for (const f of fs.existsSync(logs) ? fs.readdirSync(logs).filter((x) => x.endsWith('.jsonl')) : []) console.error(fs.readFileSync(path.join(logs, f), 'utf8').trim().split('\n').slice(-20).join('\n'));
    throw err;
  } finally {
    await maya.main((e) => void setTimeout(() => e.app.quit(), 100)).catch(() => {});
    maya.letGo();
    await Promise.race([maya.ended(), wait(6000).then(() => maya.child.kill())]);
    online.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
