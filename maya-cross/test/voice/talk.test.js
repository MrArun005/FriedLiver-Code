// What she does with what she hears and says, without a microphone, a model or a window: the sound side and her voice are
// stand-ins. The same with real sound is run.js.      node --test test/voice/*.test.js
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { Talk, spoken, isStop, micTrouble } = require('../../src/voice/index.js');
const { Voices } = require('../../src/voice/voices.js');
const { Guest, SCENES, reaction, question } = require('../../src/voice/demo.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
class Out extends EventEmitter {
  constructor() { super(); this.did = []; this.err = null; }
  async open() { this.did.push('open'); return this.err; }
  close() { this.did.push('close'); }
  async play(p) { this.did.push(`play ${p.id}${p.last ? ' last' : ''}`); }
  async system(_id, text) { this.did.push(`system ${text}`); }
  hold(on) { this.did.push(`hold ${on}`); }
  silence(who) { this.did.push(`silence ${who}`); }
  from() {}
  dispose() {}
}
class Mouth {
  constructor() { this.ready = true; this.said = []; this.here = '/voice'; }
  where() { return this.here; }
  async prepare() { return null; }
  say(who, text, on) { this.said.push(text); this.on = on; }
  done() { const on = this.on; on.onPiece({ samples: new Float32Array(2400), rate: 24000, text: '', last: true }); on.onDone(); }
  cancel() {}
  rest() {}
}
async function made(more = {}) {
  const sound = new Out(), voices = new Mouth(), told = [];
  const talk = new Talk({ dataDir: os.tmpdir(), resourcesDir: null, sound, voices, ears: { hear: async () => '', start() {}, dispose() {} }, exact: { model: 'x', run: () => null }, ...more });
  talk.check = async () => ({ mic: true, speech: true, voice: true });
  talk.on('said', (t, how) => told.push([t, how]));
  return { talk, sound, voices, told };
}
const sure = { pcm: Buffer.alloc(0), from: 0, to: 0 };

test('an answer is said as it is written, each sentence once, the next made while the last one plays', async (t) => {
  const { talk, sound, voices } = await made();
  t.after(() => talk.dispose());
  talk.say('Nobody listens.');
  assert.deepEqual(voices.said, [], 'the microphone is off: it is read, not said');
  await talk.open();
  talk.say('Three meetings clash. I mo', { final: false });
  assert.deepEqual(voices.said, ['Three meetings clash.']);
  talk.say('Three meetings clash. I moved one. Nothing wa', { final: false });
  assert.equal(voices.said.length, 1, 'one at a time');
  voices.done();
  assert.deepEqual(voices.said, ['Three meetings clash.', 'I moved one.'], 'made before the first has played');
  sound.emit('played', { who: 'maya', id: 1 });
  assert.equal(talk.speaking, true);
  voices.done();
  talk.say('Three meetings clash. I moved one. Nothing was sent.');
  assert.equal(voices.said.at(-1), 'Nothing was sent.');
  sound.emit('played', { who: 'maya', id: 2 });
  assert.equal(talk.speaking, true, 'the last sentence is on its way');
  voices.done();
  sound.emit('played', { who: 'maya', id: 3 });
  assert.equal(talk.speaking, false);
});

test('the first words of a person silence her, and what she would have said next is not said', async (t) => {
  const { talk, sound, voices, told } = await made();
  t.after(() => talk.dispose());
  await talk.open();
  talk.say('I am looking at your calendar. Then I look at the letters.', { final: true });
  talk.say('And one more thing.');
  talk.hears('open the browser', sure);
  assert.equal(talk.speaking, false);
  assert.ok(sound.did.includes('silence maya'));
  const n = voices.said.length;
  voices.done();
  assert.equal(voices.said.length, n);
  assert.ok(!sound.did.some((d) => d.startsWith('play')), 'a piece that comes late is not played');
  talk.finish('open the browser');
  assert.deepEqual(told, [['open the browser', 'voice']]);
});

test('her own words in the microphone are not the person’s', async (t) => {
  const { talk, told } = await made();
  t.after(() => talk.dispose());
  await talk.open();
  talk.say('Your report is open in the writer.');
  assert.equal(talk.hears('report is open', sure), 'hers');
  assert.equal(talk.speaking, true);
  assert.deepEqual(told, []);
});

test('"stop" is taken at once', async (t) => {
  const { talk, told } = await made();
  t.after(() => talk.dispose());
  await talk.open();
  talk.hears('Hey Maya, stop!', sure);
  assert.deepEqual(told, [['Hey Maya, stop!', 'voice']]);
  for (const s of ['stop', 'Stop it.', 'Maya, stop now']) assert.ok(isStop(s), s);
  for (const s of ['stop the music', 'do not stop', '']) assert.ok(!isStop(s), s);
});

test('the microphone closes after the quiet, and not while a job works', async (t) => {
  const { talk, sound } = await made({ closesMs: 50 });
  t.after(() => talk.dispose());
  await talk.open();
  talk.working(true);
  await wait(80);
  talk.rest();
  assert.equal(talk.live, true);
  talk.working(false);
  await wait(80);
  talk.rest();
  assert.equal(talk.state.mic, 'off');
  assert.ok(sound.did.includes('close'));
});

test('no microphone, and one that may not be used, are told in plain words', async (t) => {
  const { talk, sound } = await made();
  t.after(() => talk.dispose());
  sound.err = { name: 'NotFoundError' };
  await talk.open();
  assert.equal(talk.state.mic, 'off');
  assert.match(talk.state.trouble, /no microphone/);
  sound.err = { name: 'NotAllowedError' };
  await talk.open();
  assert.equal(talk.state.mic, 'denied');
  assert.match(micTrouble({ name: 'NotAllowedError' }, 'win32'), /Settings, Privacy & security, Microphone/);
  sound.err = null;
  await talk.open();
  assert.equal(talk.state.mic, 'on');
  assert.equal(talk.state.trouble, undefined);
});

test('a line waits for her voice while it is being loaded, and the computer’s speaks only where hers is not here', async (t) => {
  const { talk, sound, voices } = await made();
  t.after(() => talk.dispose());
  await talk.open();
  voices.ready = false;
  talk.say('The first answer.');
  assert.deepEqual(voices.said, ['The first answer.']);
  talk.quiet();
  voices.here = undefined;
  talk.say('The second one.');
  assert.ok(sound.did.includes('system The second one.'));
});

test('an answer is spoken without its marks, and a long one only in its first sentences', () => {
  assert.equal(spoken('**Done.** See [the file](http://x/y) and `npm test`.\n```\ncode\n```'), 'Done. See the file and npm test.');
  const long = spoken('One sentence here. '.repeat(40));
  assert.ok(long.length <= 280 && long.endsWith('.'));
});

test('a file that is not the pinned one is never used', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-voice-'));
  const voices = new Voices({ dir, fork: () => assert.fail('nothing to start'), fetchImpl: async () => new Response('something else') });
  assert.ok(await voices.prepare());
  assert.equal(voices.where(), undefined);
  assert.equal(voices.ready, false);
});

test('what the small brain makes up for the guest is a short remark or a question that only asks', () => {
  assert.equal(reaction('Oh, that sounds lovely. And more.'), 'Oh, that sounds lovely.');
  assert.equal(reaction('What now?'), null);
  assert.equal(question('How do you find your way around an app?'), 'How do you find your way around an app?');
  for (const q of ['Open the door?', 'What should I buy or order?', 'Nice.', 'Why not send it to everybody?']) assert.equal(question(q), null, q);
});

test('the demo asks its scenes in turn, asks beside a job at work, and ends by itself', async () => {
  const asked = [], maya = { busy: false, request: '', answer: '' };
  const talk = Object.assign(new EventEmitter(), {
    live: true, speaking: false, state: {}, demo: null,
    set(s) { this.demo = s.demo; }, voices: { seat: async () => null }, hushed() {}, close() { this.live = false; },
    async aside(line, { toHer }) {
      if (!toHer) return;
      asked.push(line);
      if (maya.busy) return;
      Object.assign(maya, { busy: true, request: line });
      setTimeout(() => Object.assign(maya, { busy: false, answer: `Done: ${line}` }), 400);
    },
  });
  const guest = new Guest({ talk, maya: () => maya, brain: () => null, slow: 0.01 });
  guest.start();
  for (const end = Date.now() + 20_000; guest.run && Date.now() < end; ) await wait(50);
  assert.deepEqual(asked, SCENES.flatMap((s) => [s.ask, ...(s.beside ? [s.beside] : [])]));
  assert.equal(talk.demo, false);
  assert.equal(talk.live, false);
});

test('the demo goes on where a question and its answer are the same as before, and done too quickly to be seen', async () => {
  const asked = [], first = SCENES[0].ask, maya = { busy: false, request: first, answer: `Done: ${first}` };
  const talk = Object.assign(new EventEmitter(), {
    live: true, speaking: false, state: {}, demo: null,
    set(s) { this.demo = s.demo; }, voices: { seat: async () => null }, hushed() {}, close() { this.live = false; },
    async aside(line, { toHer }) { if (toHer) { asked.push(line); this.emit('said', line, 'demo'); Object.assign(maya, { request: line, answer: `Done: ${line}` }); } },
  });
  const guest = new Guest({ talk, maya: () => maya, brain: () => null, slow: 0.01 });
  guest.start();
  for (const end = Date.now() + 20_000; guest.run && Date.now() < end; ) await wait(50);
  assert.deepEqual(asked, SCENES.map((s) => s.ask));
  assert.equal(talk.listenerCount('said'), 0);
});

test('a small brain left running by a Maya that was ended by force is ended at the next start, and no other program', { skip: !process.env.MAYA_BRAIN_DIR && 'needs the model: MAYA_BRAIN_DIR' }, async () => {
  const { spawnSync, spawn } = require('node:child_process');
  const dir = process.env.MAYA_BRAIN_DIR;
  const code = `const b = require(${JSON.stringify(path.join(__dirname, '../../src/brain.js'))}).localBrain({ dataDir: ${JSON.stringify(dir)}, resourcesDir: null }); b.ready().then(() => process.stdout.write('up'))`;
  const first = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => first.stdout.once('data', r));
  const { pid } = JSON.parse(fs.readFileSync(path.join(dir, 'brain', 'running.json'), 'utf8'));
  first.kill('SIGKILL');
  await new Promise((r) => first.once('exit', r));
  process.kill(pid, 0);
  spawnSync(process.execPath, ['-e', `${code.replace("process.stdout.write('up')", 'b.dispose()')}`], { timeout: 90_000 });
  await wait(500);
  assert.throws(() => process.kill(pid, 0));
  assert.equal(fs.existsSync(path.join(dir, 'brain', 'running.json')), false);
});

for (const slow of [0, 3000]) test(`a guest who pauses in the middle is heard to the end, not up to his pause${slow ? ', on a busy computer too' : ''}`, async () => {
  const { Hearing } = require('../../src/voice/hearing.js');
  const loud = (ms) => { const b = Buffer.alloc(ms * 32); for (let i = 0; i < ms * 16; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i * 0.3)), i * 2); return b; };
  const quiet = (ms) => Buffer.alloc(ms * 32);
  const words = (pcm) => (pcm.length > 1600 * 32 ? 'hello I am Maya and I heard every word' : 'hello I am Maya');
  let whole, busy = false;
  const h = new Hearing({ ear: { hear: async (pcm) => { if (busy) await wait(slow); return { text: words(pcm) }; } }, exact: () => async (pcm) => { if (busy) await wait(slow); return { text: `${words(pcm)}.` }; }, onText: () => {}, onOver: (t) => { whole = t; } });
  h.hold();
  const push = async (pcm) => { for (let i = 0; i < pcm.length; i += 1024) { h.push(pcm.subarray(i, i + 1024)); await new Promise(setImmediate); } };
  await push(quiet(500));
  await push(loud(900));
  await push(quiet(1000));
  busy = slow > 0;
  await push(loud(900));
  await push(quiet(150));
  await h.over();
  assert.equal(whole, 'hello I am Maya and I heard every word.');
});
