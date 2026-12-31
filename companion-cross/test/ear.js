// The ear (src/ear.js): what it is asked and how it answers, with a stand-in for the program; and with the real one, where
// scripts/build-ear.sh has built it, that it starts and hears nothing in silence.
const assert = require('assert');
const { spawn } = require('child_process');
const ear = require('../src/ear.js');

(async () => {
  const known = [...ear.SITES, ...ear.APPS, 'Visual Studio Code'];
  for (const t of ['Open YouTube.', 'Hey Maya, open YouTube.', 'Hey Maya open chrome', 'open you tube', 'Go to YouTube', 'close Notepad.', 'Open visual studio code', 'Maya, open WhatsApp']) assert.ok(ear.plain(t, known), t);
  for (const t of ['Open the tube.', 'Open Chrome and go to YouTube.', 'Open crow.', 'Open Notepad and type hello.', 'YouTube', 'What time is it?', '', 'Do not open Chrome']) assert.ok(!ear.plain(t, known), t);

  const m = (t) => ear.mend(t, ['Maya']);
  assert.strictEqual(m('Heymeyer opened YouTube.'), 'Hey Maya open YouTube.');
  assert.strictEqual(m('Hey, Meier, what time is it?'), 'Hey Maya, what time is it?');
  assert.strictEqual(m('Meyer, what time is it?'), 'Maya, what time is it?');
  for (const t of ['The mayor opened the new road.', 'I met Meyer', 'Hey Mark, opened it?', 'Mayors opened it', 'Meyer is here']) assert.strictEqual(m(t), t);
  assert.strictEqual(ear.mend('Hey Meyer.', ['Fox']), 'Hey Meyer.', 'only for her name');

  // Which of the two answers.
  const fake = (text) => ({ hear: async () => { if (text === null) throw new Error('gone'); return { text, ms: 1 }; } });
  const whisper = async () => ({ text: 'whisper', ms: 2 });
  assert.strictEqual((await ear.request(fake('Open YouTube.'), Buffer.alloc(2), { whisper })).text, 'Open YouTube.', 'plain: at once');
  assert.strictEqual((await ear.request(fake('Open Notepad and type a low.'), Buffer.alloc(2), { whisper })).text, 'whisper');
  assert.strictEqual((await ear.request(fake('Write a note'), Buffer.alloc(2), {})).text, 'Write a note', 'no model yet: its own words');
  let told = 0;
  assert.strictEqual((await ear.request(fake('Write a note'), Buffer.alloc(2), { whisper: async () => { throw new Error('no'); }, onFailure: () => told++ })).text, 'Write a note', 'whisper failed: what was said is not lost');
  assert.strictEqual(told, 1);
  assert.strictEqual((await ear.request(fake(null), Buffer.alloc(2), { whisper })).text, 'whisper', 'the ear failed');
  await assert.rejects(ear.request(fake(null), Buffer.alloc(2), {}));
  assert.deepStrictEqual((await ear.name(fake('Hey Maya!'), Buffer.alloc(2), ['Maya'])).words.map((w) => w.word), ['Hey', 'Maya']);

  // The program: answers in the order asked; one that ends fails what waits, and the next request starts it anew.
  const program = `process.stdout.write('ready\\n');let b=Buffer.alloc(0);process.stdin.on('data',d=>{b=Buffer.concat([b,d]);while(b.length>=8){const h=b.readUInt32LE(0),p=b.readUInt32LE(4);if(b.length<8+h+p)return;const w=b.toString('utf8',8,8+h);b=b.subarray(8+h+p);if(w==='die')process.exit(3);process.stdout.write(w+':'+p+'\\n');}})`;
  let starts = 0;
  const e = new ear.Ear({}, { spawnImpl: (_b, _a, o) => { starts++; return spawn(process.execPath, ['-e', program], o); } });
  const [a, b] = await Promise.all([e.hear(Buffer.alloc(200_000), ['x|y']), e.hear(Buffer.alloc(4))]);
  assert.deepStrictEqual([a.text, b.text], ['x y:200000', ':4']);
  await assert.rejects(e.hear(Buffer.alloc(2), ['die']), /exited with 3/);
  assert.strictEqual((await e.hear(Buffer.alloc(6), ['again'])).text, 'again:6');
  assert.strictEqual(starts, 2);
  e.dispose();
  const stuck = new ear.Ear({}, { timeoutMs: 300, spawnImpl: (_b, _a, o) => spawn(process.execPath, ['-e', 'setInterval(()=>{},1e3)'], o) });
  await assert.rejects(stuck.hear(Buffer.alloc(2)), /timed out/);

  const files = ear.find({});
  if (files) {
    const real = new ear.Ear(files);
    assert.strictEqual((await real.hear(Buffer.alloc(32_000), ['Maya'])).text, '', 'silence');
    real.dispose();
  }
  console.log(`the ear${files ? '' : ' (not built here: with a stand-in)'}: ok`);
})().catch((err) => { console.error(err); process.exitCode = 1; });
