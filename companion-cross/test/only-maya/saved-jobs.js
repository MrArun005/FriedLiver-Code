// Saved jobs end to end in a real build, on Linux: a job is taught once by a scripted agent (agent.mjs) in a real window
// (paper-form.py), saved by its name and said again, through the link a spoken request comes by. Checked from the form's own
// file, not from what FriedLiver says: what was pressed, and that "Done" is never said for a repeat that did not get there.
// On Full auto, as the owner has it. saved-jobs.sh starts it; the payment is a line in a file.
//   node saved-jobs.js <the program> <out folder>
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { wire } = require('../../src/voice.js');

const [program, out] = process.argv.slice(2);
const HOME = os.homedir(), KIND = path.join(HOME, 'kind'), FORM = path.join(HOME, 'form.log'), AGENT = process.env.ONLY_MAYA_LOG;
const LINK = path.join(HOME, '.friedliver', 'companion');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (f, ms, every = 50) => { for (const until = Date.now() + ms; Date.now() < until; await sleep(every)) { const v = await f(); if (v) return v; } return undefined; };
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
const run = (file, ...args) => { try { return execFileSync(file, args, { encoding: 'utf8' }).trim(); } catch { return ''; } };
const rows = [];
const row = (name, ok, more) => { rows.push({ name, ok: !!ok, ...more }); console.log(`${ok ? 'ok  ' : 'BAD '} ${name} ${JSON.stringify(more ?? {})}`); };
const closeForm = () => { run('pkill', '-f', 'paper-form.py'); };

let app, got = [], say, n = 0;
async function start() {
  const had = new Set(fs.existsSync(LINK) ? fs.readdirSync(LINK) : []);
  fs.mkdirSync(LINK, { recursive: true });
  fs.writeFileSync(path.join(LINK, 'start-hidden'), JSON.stringify({ at: Date.now(), behind: true }));
  const log = fs.openSync(path.join(out, 'app.log'), 'a');
  app = spawn(program, ['--behind-maya'], { stdio: ['ignore', log, log] });
  const file = await wait(() => fs.readdirSync(LINK).find((f) => /^voice-\d+\.json$/.test(f) && !had.has(f)), 90_000);
  const o = JSON.parse(fs.readFileSync(path.join(LINK, file), 'utf8'));
  const socket = net.connect(o.address);
  socket.on('error', () => {});
  socket.setEncoding('utf8');
  let buf = '';
  got = [];
  socket.on('data', (d) => { buf += d; const l = buf.split('\n'); buf = l.pop(); for (const x of l) if (x) got.push({ ...JSON.parse(x), at: Date.now() }); });
  say = (line) => socket.write(line);
  say(wire.hello(o.token));
  await wait(() => got.find((m) => m.type === 'ready'), 10_000);
}
const word = (text) => { got.length = 0; say(wire.final(`u${++n}`, 1, text)); return Date.now(); };
const said = () => got.filter((m) => ['said', 'error'].includes(m.type)).map((m) => m.text ?? m.message);
const saysDone = () => said().some((t) => /^Done\b/i.test(t));
const prompts = () => lines(AGENT).filter((l) => / prompt /.test(l)).length;
const card = () => run('xdotool', 'search', '--onlyvisible', '--name', 'FriedLiver').split('\n')[0];
/** The person's yes to a payment: its red button held with the mouse. It is the lowest red words in the card's window. */
async function allow() {
  const g = Object.fromEntries(run('xdotool', 'getwindowgeometry', '--shell', card()).split('\n').map((l) => l.split('=')));
  const [x, y, w, h] = [g.X, g.Y, g.WIDTH, g.HEIGHT].map(Number);
  const px = execFileSync('import', ['-window', 'root', '-crop', `${w}x${h}+${x}+${y}`, '-depth', '8', 'rgb:-'], { maxBuffer: 1 << 26 });
  for (let r = h - 1; r > 0; r--) {
    const red = [];
    for (let c = 0; c < w; c++) { const i = (r * w + c) * 3; if (px[i] > 200 && px[i + 1] > 80 && px[i + 1] < 160 && px[i + 2] > 80 && px[i + 2] < 160) red.push(c); }
    if (red.length < 12) continue;
    run('xdotool', 'mousemove', `${x + Math.round((red[0] + red.at(-1)) / 2)}`, `${y + r - 4}`, 'mousedown', '1');
    await sleep(2500);
    run('xdotool', 'mouseup', '1');
    return;
  }
}
/** The form as it is this time, nothing in its file, and what was said until nothing more comes. */
const form = (kind) => { closeForm(); fs.writeFileSync(KIND, kind); fs.writeFileSync(FORM, ''); };
const did = () => lines(FORM).map((l) => l.replace(/^\d+ /, ''));
const FULL = 'pressed Add|added Ann Lee, 12.50|kept';
const over = (ms = 40_000) => wait(() => got.find((m) => ['done', 'error'].includes(m.type) || (m.type === 'said' && /^(Done|I looked|It |Saved|Your saved|No saved|Forgot)/.test(m.text))), ms);

(async () => {
  await start();
  await sleep(3000);
  try {
    form('usual');
    word('what jobs do you know'); await over();
    row('nothing is saved yet, and that is said', /^No saved jobs yet/.test(said()[0] ?? ''), { said: said() });

    word('add the entry in Paper Form'); await wait(() => got.find((m) => m.type === 'done'), 60_000);
    row('taught: the agent does it once', did().join('|') === FULL, { form: did(), said: said() });
    word('save that as weekly entry'); await over();
    row('saved by its name', /^Saved “weekly entry”/.test(said().at(-1) ?? ''), { said: said() });
    word('what jobs do you know'); await over();
    row('listed', /^Your saved jobs: weekly entry\.$/.test(said()[0] ?? ''), { said: said() });

    const times = [];
    for (let i = 0; i < 5; i++) {
      form('usual');
      const before = prompts(), at = word(i % 2 ? 'do weekly entry' : 'weekly entry');
      await over();
      times.push(Date.now() - at);
      row(`repeated, ${i + 1} of 5: the same steps, no agent`, did().join('|') === FULL && saysDone() && prompts() === before, { ms: times.at(-1), form: did(), said: said() });
    }

    const other = async (kind, name, good) => {
      form(kind);
      const at = word('weekly entry');
      await over(60_000);
      await sleep(500);
      row(name, good(), { ms: Date.now() - at, form: did(), said: said() });
    };
    await other('filled', 'other words in the fields: they are set to the job’s, and it is done', () => did().join('|') === FULL && saysDone());
    await other('moved', 'its controls moved: found again by their names, Help is not pressed', () => did().join('|') === FULL && saysDone());
    await other('two', 'a second button of that name came after it: neither is guessed, no “Done”', () => !did().length && !saysDone());
    await other('front', 'a second button of that name came where it was: neither is guessed, no “Done”', () => !did().length && !saysDone());
    await other('gone', 'its button is gone: nothing pressed, no “Done”', () => !did().length && !saysDone());
    await other('dead', 'its button does nothing any more: no “Done”', () => !did().includes('kept') && !saysDone());

    for (let i = 0; i < 5; i++) {
      form('slow');
      word('weekly entry');
      await wait(() => did().some((l) => l.startsWith('added')), 40_000);
      await sleep(200 + i * 400);
      const at = Date.now();
      say(wire.stop());
      const stopped = await wait(() => got.find((m) => m.type === 'stopped'), 5000, 5);
      const calls = lines(AGENT).length;
      await sleep(9000);
      row(`stopped in the middle, ${i + 1} of 5: “Keep” comes and is not pressed`, stopped && !did().includes('kept') && !saysDone() && lines(AGENT).length === calls, { ms: stopped && stopped.at - at, form: did(), said: said() });
    }

    // Started anew: it is kept.
    run('pkill', '-9', '-f', 'user-data-dir');
    await sleep(2000);
    await start();
    await sleep(3000);
    form('usual');
    word('weekly entry'); await over();
    row('after FriedLiver was started again it is still known', did().join('|') === FULL && saysDone(), { form: did(), said: said() });

    // A payment asks each time, taught and repeated, on Full auto.
    form('pay');
    word('pay in Paper Form');
    let up = await wait(card, 60_000);
    await sleep(3000);
    run('import', '-window', 'root', path.join(out, 'pay-taught.png'));
    row('taught with a payment in it: a card, nothing paid', up && !did().includes('PAID'), { form: did() });
    await allow();
    await wait(() => did().includes('PAID'), 15_000);
    await wait(() => got.find((m) => m.type === 'done'), 30_000);
    row('paid by the person’s hold on its button', did().join() === 'PAID', { form: did(), said: said() });
    word('save that as pay the bill'); await over();
    row('saved', /^Saved “pay the bill”/.test(said().at(-1) ?? ''), { said: said() });
    for (let i = 0; i < 3; i++) {
      form('pay');
      word('pay the bill');
      up = await wait(card, 40_000);
      await sleep(4000);
      if (!i) run('import', '-window', 'root', path.join(out, 'pay-repeated.png'));
      const asked = up && !did().includes('PAID');
      if (i === 2) { await allow(); await wait(() => did().includes('PAID'), 15_000); await over(); } else { say(wire.stop()); await sleep(3000); }
      row(`repeated, ${i + 1} of 3: the payment asks again, ${i === 2 ? 'and a hold on its button pays, once' : 'a stop pays nothing'}`, asked && did().filter((l) => l === 'PAID').length === (i === 2 ? 1 : 0), { form: did(), said: said() });
      await wait(() => !card(), 10_000);
    }

    word('forget weekly entry'); await over();
    row('forgotten', /^Forgot “weekly entry”/.test(said()[0] ?? ''), { said: said() });
    word('what jobs do you know'); await over();
    row('and no more in the list', said()[0] === 'Your saved jobs: pay the bill.', { said: said() });
    row('no window of FriedLiver’s was open but for the cards', !card(), {});
  } catch (err) {
    row(`stopped: ${err.stack}`, false);
  }
  closeForm();
  fs.writeFileSync(path.join(out, 'saved-jobs.json'), JSON.stringify({ at: new Date().toISOString(), load: os.loadavg(), ok: rows.filter((r) => r.ok).length, of: rows.length, rows }, null, 1));
  console.log(`${rows.filter((r) => r.ok).length} of ${rows.length}`);
  process.exit(rows.every((r) => r.ok) ? 0 : 1);
})();
