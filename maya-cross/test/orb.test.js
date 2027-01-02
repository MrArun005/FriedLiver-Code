// Her button's states, words and places, as companion-app/Tests/CompanionCoreTests/OrbTests.swift has them for the Mac.
const test = require('node:test');
const assert = require('node:assert/strict');
const Orb = require('../src/orb');

const of = (s) => Orb.view(s);

test('the busiest state wins', () => {
  const all = { hearing: true, speaking: true, waiting: 'pay', working: true, ack: 'Done' };
  assert.equal(of(all).mode, 'hearing');
  assert.equal(of({ ...all, hearing: false }).mode, 'speaking');
  assert.equal(of({ ...all, hearing: false, speaking: false }).mode, 'waiting');
  assert.equal(of({ working: true, ack: 'Done' }).mode, 'working');
  assert.equal(of({ ack: 'Done' }).mode, 'done');
  assert.equal(of({}).mode, 'ready');
});
test('without a microphone she still says what she does and needs', () => {
  assert.equal(of({ voiceOk: false }).mode, 'off');
  assert.equal(of({ voiceOk: false, waiting: 'Pay' }).label, 'Maya needs you: Pay');
  assert.equal(of({ voiceOk: false, working: true }).mode, 'working');
});
test('the line says the words heard, the step, a note, and nothing at rest', () => {
  assert.equal(Orb.chip(of({ hearing: true }), { words: ' open chrome ' }).text, '“open chrome”');
  assert.equal(Orb.chip(of({ hearing: true })).text, 'Listening…');
  assert.deepEqual(Orb.chip(of({ working: true, doing: 'Open Calendar' }), { note: 'old' }), { text: 'Open Calendar', dot: '#f4f4f5', shown: true, act: '', opens: true });
  assert.deepEqual(Orb.chip(of({ waiting: 'Pay · ₹499' })), { text: 'Maya needs you: Pay · ₹499', dot: '#f59e0b', shown: true, act: 'Answer', opens: true });
  assert.equal(Orb.chip(of({}), { note: 'Done. It plays.' }).text, 'Done. It plays.');
  assert.equal(Orb.chip(of({})).shown, false);
  assert.equal(Orb.chip(of({}), { sending: true }).text, 'Sending…');
  assert.equal(Orb.chip(of({ waiting: 'Pay' }), { sending: true }).act, 'Answer');
  assert.equal(Orb.spoken(of({ hearing: true }), Orb.chip(of({ hearing: true }), { words: 'one' })), 'Listening…');
});
test('the face: bars, play under the pointer, stop while she is busy', () => {
  assert.equal(Orb.button(of({})).face, 'bars');
  assert.equal(Orb.button(of({}), { onButton: true }).face, 'play');
  assert.deepEqual(Orb.button(of({ hearing: true })), { face: 'bars', live: true, progress: false, amber: false, dim: false, done: false });
  assert.equal(Orb.button(of({ speaking: true }), { onButton: true }).face, 'stop');
  assert.equal(Orb.button(of({ working: true })).progress, true);
  assert.equal(Orb.button(of({ waiting: 'x' })).amber, true);
  assert.equal(Orb.button(of({ working: true }), { typing: true, onButton: true }).face, 'play');
  assert.equal(Orb.buttonLabel(of({ working: true }), false), 'Stop Maya');
});
test('her bars follow the voice only while she hears', () => {
  assert.deepEqual(Orb.barScales(of({ working: true })), [1, 1, 1, 1, 1]);
  assert.equal(Orb.barScales(of({ hearing: true, level: 0 }))[2], 0.4);
  assert.equal(Orb.barScales(of({ hearing: true, level: 5 }))[2], 1);
  assert.equal(of({ hearing: true, level: NaN }).level, 0);
});
test('what closes the type box, and what does not', () => {
  const ready = of({}), working = of({ working: true, doing: 'a' }), waiting = of({ waiting: 'x' });
  assert.equal(Orb.closesTypeBox(ready, working), true);
  assert.equal(Orb.closesTypeBox(working, of({ working: true, doing: 'b' })), false);
  assert.equal(Orb.closesTypeBox(working, waiting), true);
  assert.equal(Orb.closesTypeBox(waiting, waiting), false);
  assert.equal(Orb.closesTypeBox(waiting, of({ waiting: 'y' })), true);
  assert.equal(Orb.closesTypeBox(working, ready), false);
  assert.equal(Orb.typeBox(of({ hearing: true }), true, true), false);
  assert.equal(Orb.stillShut(true, { over: true, onButton: true, moved: false }), true);
  assert.equal(Orb.stillShut(true, { over: true, onButton: true, moved: true }), false);
  assert.equal(Orb.stillShut(true, { over: false, onButton: false, moved: true }), false);
  assert.equal(Orb.secondEscape(1000, 1600), true);
  assert.equal(Orb.secondEscape(1000, 1601), false);
  assert.equal(Orb.secondEscape(null, 5), false);
  assert.equal(Orb.stillOver(false, 1000, 1179), true);
  assert.equal(Orb.stillOver(false, 1000, 1180), false);
  assert.equal(Orb.afterSend('a', 'a', true), '');
  assert.equal(Orb.afterSend('a', 'a', false), 'a');
  assert.equal(Orb.afterSend('ab', 'a', true), null);
});
test('"Done" waits for her to be idle, then shows a moment', () => {
  const first = Orb.ackNow({ text: 'Done', at: 0 }, true, 10);
  assert.equal(first.text, '');
  const shown = Orb.ackNow(first.ack, false, 20);
  assert.equal(shown.text, 'Done');
  assert.equal(Orb.ackNow(shown.ack, false, 20 + 2499).text, 'Done');
  assert.equal(Orb.ackNow(shown.ack, false, 20 + 2500).ack, null);
  assert.equal(Orb.ackNow({ text: 'Done', at: 0 }, false, 60_001).ack, null);
});
test('where she is: the top centre, where she was dragged, never off the screen', () => {
  const area = { x: 0, y: 30, width: 1280, height: 870 };
  const displays = [{ bounds: { x: 0, y: 0, width: 1280, height: 900 }, workArea: area }, { bounds: { x: 1280, y: 0, width: 800, height: 600 }, workArea: { x: 1280, y: 0, width: 800, height: 600 } }];
  assert.deepEqual(Orb.origin(undefined, displays, area), { x: 490, y: 34 });
  assert.deepEqual(Orb.origin({ x: 1400, y: 100 }, displays, area), { x: 1400, y: 100 });
  assert.deepEqual(Orb.origin({ x: 5000, y: 100 }, displays, area), { x: 490, y: 34 });
  assert.deepEqual(Orb.origin({ x: 'a', y: 1 }, displays, area), { x: 490, y: 34 });
  assert.deepEqual(Orb.clampTo({ x: -500, y: -500 }, area), { x: -28, y: 30 });
  assert.deepEqual(Orb.clampTo({ x: 5000, y: 5000 }, area), { x: 1280 - 300 + 28, y: 900 - 106 });
  assert.equal(Orb.isDrag(4, 4), false);
  assert.equal(Orb.isDrag(5, 0), true);
});
test('a long line keeps its end, from the start of a word', () => {
  assert.equal(Orb.tail('short  one'), 'short one');
  const long = Orb.tail('word '.repeat(40), 30);
  assert.ok(long.length <= 30 && long.startsWith('…word') && long.endsWith('word'));
});
test('a rounded shape is whole rows inside its rectangle', () => {
  const rows = Orb.rounded({ x: 10, y: 5, width: 54, height: 26 }, 10);
  assert.equal(rows.reduce((n, r) => n + r.height, 0), 26);
  for (const r of rows) assert.ok(r.x >= 10 && r.x + r.width <= 64 && r.y >= 5 && r.y + r.height <= 31 && r.width > 30);
});
