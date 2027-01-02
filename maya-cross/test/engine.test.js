// What her window knows from her engine's lines, and what is sent back (src/engine.js), with a pretend engine.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { Maya } = require('../src/engine');

function made(keys) {
  const engines = [];
  const maya = new Maya({ keys, spawn: () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), sent: [] });
    child.stdin.on('data', (d) => child.sent.push(...String(d).trim().split('\n').map((l) => JSON.parse(l))));
    child.say = async (...lines) => { for (const l of lines) child.stdout.write(`${JSON.stringify(l)}\n`); await new Promise(setImmediate); };
    engines.push(child);
    return child;
  } });
  const heard = [];
  for (const e of ['began', 'over']) maya.on(e, () => heard.push(e));
  maya.on('aloud', (text, how) => heard.push([text, how.final]));
  maya.start();
  return { maya, engines, heard, get engine() { return engines.at(-1); } };
}
const ready = { type: 'ready', settings: { agent: 'codex', asks: 'money', works: 'front', small: true }, found: ['codex'] };
const view = (more) => ({ type: 'view', busy: false, cards: [], steps: [], answer: '', next: [], asked: '', ...more });

test('ready: her settings and the agents found; then she looks for models here', async () => {
  const m = made();
  await m.engine.say(ready);
  assert.equal(m.maya.ready, true);
  assert.equal(m.maya.settings.agent, 'codex');
  assert.deepEqual(m.maya.found, ['codex']);
  assert.deepEqual(m.engine.sent, [{ type: 'models' }]);
});
test('a line cut in two is one line, and nonsense is passed over', async () => {
  const m = made();
  m.engine.stdout.write('not json\n{"type":"rea');
  m.engine.stdout.write('dy"}\n');
  await new Promise(setImmediate);
  assert.equal(m.maya.ready, true);
});
test('a request from its words to its answer', async () => {
  const m = made();
  await m.engine.say(ready);
  assert.equal(m.maya.ask('  ', { how: 'typed' }), false);
  assert.equal(m.maya.ask(' open notes ', { how: 'typed', front: 'chrome' }), true);
  await m.engine.say({ type: 'said', message: { type: 'started', agent: 'Codex', text: 'open notes' } }, view({ busy: true, steps: [{ id: '1', title: 'Open Notes', state: 'running' }], asked: 'open notes' }));
  assert.deepEqual(m.engine.sent.at(-1), { type: 'ask', text: 'open notes', how: 'typed', front: 'chrome' });
  assert.equal(m.maya.busy, true);
  assert.equal(m.maya.step.title, 'Open Notes');
  await m.engine.say(view({ answer: 'Notes is open.' }), { type: 'said', message: { type: 'said', agent: 'Codex', text: 'Notes is open.' } }, { type: 'said', message: { type: 'done' } });
  assert.equal(m.maya.answer, 'Notes is open.');
  assert.deepEqual(m.heard, ['began', ['Notes is open.', true], 'over']);
});
test('an answer with no step is said as it is written; one with steps when it is whole', async () => {
  const m = made();
  await m.engine.say(ready, view({ busy: true, answer: 'An ounce' }), view({ busy: true, answer: 'An ounce is 28 grams.' }), view({ busy: true, answer: 'An ounce is 28 grams. Now', steps: [{ id: '1', title: 'x', state: 'running' }] }));
  assert.deepEqual(m.heard, [['An ounce', false], ['An ounce is 28 grams.', false]]);
});
test('a card is said once; a question by its own words; what is beside the job is a note', async () => {
  const m = made();
  const pay = { id: 'a', kind: 'bridge', title: 'Pay ₹499', detail: '', hold: true, money: true };
  const which = { id: 'b', kind: 'question', title: 'Which Dana?', detail: '', hold: false, money: false };
  await m.engine.say(ready, view({ busy: true, cards: [pay] }), view({ busy: true, cards: [pay] }), view({ busy: true, cards: [pay, which] }), { type: 'said', message: { type: 'said', text: 'About 28 grams.', aside: true } });
  assert.deepEqual(m.heard.map((x) => x[0]), ['I need your OK. Pay ₹499', 'Which Dana?', 'About 28 grams.']);
  assert.equal(m.maya.note, 'About 28 grams.');
  m.maya.answerCard('a', 'yes');
  assert.deepEqual(m.engine.sent.at(-1), { type: 'answer', id: 'a', allow: false, values: {} }, 'only a true that is a true allows');
});
test('an error is said, and ends the job', async () => {
  const m = made();
  await m.engine.say(ready, { type: 'said', message: { type: 'started', text: 'x' } }, { type: 'said', message: { type: 'error', message: 'Claude is not signed in.' } });
  assert.equal(m.maya.trouble, 'Claude is not signed in.');
  assert.equal(m.maya.busy, false);
  assert.deepEqual(m.heard, ['began', 'over']);
});
test('a key goes to its own address only, before the settings that need it', async () => {
  const m = made({ get: (url) => (url === 'https://a/v1' ? 'secret' : undefined) });
  await m.engine.say(ready);
  m.maya.choose({ agent: 'own', own: { url: 'https://a/v1', model: 'm' }, extra: 1 });
  assert.deepEqual(m.engine.sent.slice(-2), [{ type: 'key', url: 'https://a/v1', key: 'secret' }, { type: 'settings', set: { agent: 'own', own: { url: 'https://a/v1', model: 'm' }, asks: 'money', works: 'front', small: true } }]);
  m.maya.modelsAt('https://b/v1');
  assert.deepEqual(m.engine.sent.at(-1), { type: 'models', url: 'https://b/v1' });
  assert.ok(!JSON.stringify(m.maya.state).includes('secret'));
});
test('stopped by itself she starts again, says so once something was asked, and gives up after four', async () => {
  const m = made();
  await m.engine.say(ready);
  m.maya.ask('open notes', { how: 'typed' });
  await m.engine.say(view({ busy: true, cards: [{ id: 'a', kind: 'bridge', title: 'x' }] }));
  m.engine.emit('exit');
  assert.equal(m.engines.length, 2);
  assert.match(m.maya.trouble, /stopped and started again/);
  assert.deepEqual([m.maya.ready, m.maya.busy, m.maya.cards.length], [false, false, 0]);
  m.engine.emit('exit');
  m.engine.emit('exit');
  m.maya.trouble = '';
  m.engine.emit('exit');
  assert.equal(m.engines.length, 4);
  assert.match(m.maya.trouble, /keeps stopping/);
});
test('quitting closes its input and starts nothing', () => {
  const m = made();
  m.maya.quit();
  assert.equal(m.engine.stdin.writableEnded, true);
  m.engine.emit('exit');
  assert.equal(m.engines.length, 1);
});
test('an engine that cannot be started is said, not thrown', () => {
  const maya = new Maya({ spawn: () => { throw new Error('this copy of Maya is not complete. Install it again.'); } });
  maya.start();
  assert.equal(maya.trouble, 'Maya could not start: this copy of Maya is not complete. Install it again.');
});
