// Talking with her whole app, on a real desktop: a click on her microphone, a person's words from a sound file that
// Chromium takes for the microphone, her answer aloud, and the demo from her menu to its end. Her real voice, ears and
// small brain; a pretend agent in Claude's place. What a loudspeaker and a room do to it is in test/voice.
//   node test/talk.js <pictures folder> <folder of voice/, whisper/ and brain/, filled here if it is empty> [her program]
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launch, hands, wait, LINUX } = require('./real');
const { pretend } = require('./pretend');
const screen = require('./screen');
const { wav } = require('../src/shared/whisper.js');

const shots = path.resolve(process.argv[2] || 'shots');
const models = path.resolve(process.argv[3] || 'models');
const built = process.argv[4] && path.resolve(process.argv[4]);
const here = path.join(__dirname, '..');
const ORB = 'orb.html';
const WORDS = 'Say back what the weather was like in Bengaluru.';

async function main() {
  fs.mkdirSync(shots, { recursive: true });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-talk-'));
  const bin = path.join(home, 'bin'), user = path.join(home, 'data'), data = path.join(user, 'data');
  fs.mkdirSync(bin);
  fs.mkdirSync(data, { recursive: true });
  pretend(bin);
  // Her first start was some time ago.
  fs.writeFileSync(path.join(user, 'app.json'), JSON.stringify({ welcomed: true }));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ agent: 'claude', asks: 'steps', works: 'front', small: true }));
  // What she fetches once is kept between runs; each file is checked by its sum as she takes it.
  for (const f of ['voice', 'whisper', 'brain']) {
    fs.mkdirSync(path.join(models, f), { recursive: true });
    fs.symlinkSync(path.join(models, f), path.join(data, f), 'junction');
  }
  const speech = (name, lines) => {
    const file = path.join(home, name);
    execFileSync(process.execPath, [path.join(__dirname, 'voice', 'speech.js'), path.join(models, 'voice'), file, JSON.stringify(lines), '0.001'], { stdio: 'inherit' });
    return file;
  };
  const env = { ...process.env, ...(LINUX ? { HOME: home, SHELL: '/bin/sh' } : {}) };
  const PATH = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  env[PATH] = `${bin}${path.delimiter}${env[PATH]}`;
  const start = (sound) => launch(built ?? require('electron'), [...(built ? [] : [here]), ...(LINUX ? ['--no-sandbox'] : []), '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${sound}%noloop`, '--data', user], env);
  const rows = () => { try { return fs.readFileSync(path.join(data, 'logs', 'requests.csv'), 'utf8'); } catch { return ''; } };
  const log = () => { const dir = path.join(data, 'logs'); return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join(''); };
  const count = (re) => [...rows().matchAll(re)].length;
  const shot = (name) => screen(path.join(shots, `talk-${name}.png`));
  const ok = (what) => console.log(`ok  ${what}`);
  let maya;
  const text = () => maya.text(ORB);
  const mic = async () => {
    const on = await maya.page(ORB, () => document.getElementById('mic').classList.contains('open'));
    assert.equal(typeof on, 'boolean', 'her button is gone');
    return on;
  };
  /** As a person does: the pointer goes there, she shows that it is on her, and only then it is pressed. */
  const press = async (css, right) => {
    const at = await maya.spot(ORB, { css });
    await hands.move(...at);
    await maya.until('she sees the pointer on her', () => maya.page(ORB, () => !document.getElementById('x').hidden));
    await wait(200);
    await hands.click(...at, right);
  };
  const pressMic = () => press('#mic');
  const quit = async () => {
    const was = maya;
    await was.main((e) => void setTimeout(() => e.app.quit(), 100)).catch(() => {});
    was.letGo();
    return Promise.race([was.ended().then(() => true), wait(8000).then(() => was.child.kill('SIGKILL') && false)]);
  };
  try {
    // ---- a person talks with her
    maya = await start(speech('asks.wav', [[2500, WORDS]]));
    await maya.until('her button', async () => (await maya.window(ORB))?.shown);
    await maya.until('the microphone is off at first', async () => !(await mic()));
    await wait(1500);
    await pressMic();
    await maya.until('the microphone is open', mic);
    await maya.until('the words are under her button as they are heard', async () => /weather|Bengaluru|Bangalore/i.test(await text()), 30_000);
    shot('words');
    await maya.until('she answers aloud', async () => /Maya is talking/.test(await text()), 40_000);
    shot('speaks');
    await maya.until('she listens again when she has said it', async () => /Listening/.test(await text()), 40_000);
    assert.ok(log().includes('"begins to speak"'), 'the log has when her voice began');
    await maya.until('the row of it', () => /,"?[^\n]*weather[^\n]*,voice,done,/i.test(rows()));
    await pressMic();
    await maya.until('the microphone is off', async () => !(await mic()));
    ok('a click on the microphone, words said, an answer spoken; the log has it as voice');
    await pressMic();
    await maya.until('the microphone is open again', mic);
    assert.ok(await quit(), 'she did not quit while the microphone was on');
    ok('she quits while she listens');

    // ---- the demo, from the menu, in a quiet room
    const quiet = path.join(home, 'quiet.wav');
    fs.writeFileSync(quiet, wav(Buffer.alloc(16000 * 2 * 5)));
    maya = await start(quiet);
    await maya.until('her button', async () => (await maya.window(ORB))?.shown);
    await wait(1500);
    await maya.main((e) => { e.Menu.prototype.popup = function () { globalThis.herMenu = this; }; });
    await press('#orb', true);
    await maya.until('her menu', () => maya.main(() => !!globalThis.herMenu));
    const demo = () => maya.main(() => void globalThis.herMenu.items.find((i) => i.label === 'Start or Stop the Demo').click());
    await demo();
    await maya.until('the second voice is heard', () => count(/,demo,/g) >= 1, 150_000);
    shot('demo');
    await maya.until('the demo ran to its end: every scene asked, and the microphone closed after the last', async () => count(/,demo,/g) >= 5 && !(await mic()), 240_000);
    ok('the demo ran to its end by itself; the log has every line of it as demo');
    const all = count(/,demo,/g);
    await demo();
    await maya.until('the demo again', () => count(/,demo,/g) > all, 60_000);
    await demo();
    await maya.until('stopped by the menu', async () => { const n = count(/,demo,/g); await wait(8000); return count(/,demo,/g) === n; }, 40_000);
    ok('the demo starts again and stops from the menu');
    assert.doesNotMatch(maya.said, /TypeError|ReferenceError|Unhandled/);
    console.log(rows());
  } catch (err) {
    try { shot('failed'); } catch { /* no screen */ }
    console.error(rows());
    console.error('ended:', maya?.child.exitCode, maya?.child.signalCode, await maya?.main((e) => e.BrowserWindow.getAllWindows().map((w) => [w.webContents.getURL().slice(-20), w.isVisible(), w.webContents.isCrashed(), w.getBounds()])).catch(String));
    console.error(maya?.said.slice(-3000));
    const logs = path.join(data, 'logs');
    for (const f of fs.existsSync(logs) ? fs.readdirSync(logs).filter((x) => x.endsWith('.jsonl')) : []) console.error(fs.readFileSync(path.join(logs, f), 'utf8').trim().split('\n').slice(-30).join('\n'));
    throw err;
  } finally {
    if (maya) await quit();
    for (const f of ['voice', 'whisper', 'brain']) fs.unlinkSync(path.join(data, f));
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
