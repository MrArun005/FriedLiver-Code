// A request is understood the first time it is said (required by test/run.js): what the independent audit of 2026-12-25
// found, five of twelve sayings missed, and why: a request cut off after its first word in a conversation left open for
// a while, the start of the next words lost while the microphone opened again, and one said twice heard as one long one.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const voiceWin = require('../src/voice-win.js');
const voice = require('../src/voice.js');

const tone = (ms, loud = true) => { const b = Buffer.alloc(ms * 32); if (loud) for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 16000)), i * 2); return b; };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

module.exports = (async () => {
  // ---- the same said twice, heard as one ----
  const twice = 'Hey Maya. What is 18% of 2450? Use the calculator. Hey Maya. What is 18% of 2450? Use the calculator.';
  assert.strictEqual(voiceWin.stripWake(twice, ['Maya']), 'What is 18% of 2450? Use the calculator.');
  assert.strictEqual(voiceWin.stripWake('Hey Maya, open Notes. Hey Maya, type hello.', ['Maya']), 'open Notes. type hello.', 'two requests stay two');
  assert.strictEqual(voiceWin.stripWake('Hey Maya. Open the calculator.', ['Maya']), 'Open the calculator.');
  assert.strictEqual(voiceWin.stripWake('He myr gross.', ['Maya']), 'gross.');
  assert.strictEqual(voiceWin.stripWake('He met Myra there.', ['Maya']), 'He met Myra there.');
  assert.strictEqual(voiceWin.stripWake('He myr gross.', ['Pilot']), 'He myr gross.');
  assert.strictEqual(voiceWin.stripWake('I told Maya about it.', ['Maya']), 'I told Maya about it.');

  // ---- her name misheard in an open conversation ----
  const f = require('../src/followUp.js');
  assert.deepStrictEqual(f.judge({ text: 'Amire. Make a table with 3 columns and 5 rows.', names: ['Maya'] }).send, true);
  assert.strictEqual(f.withoutMisheardName('Amire. Make a table with 3 columns.'), 'Make a table with 3 columns.');
  assert.strictEqual(f.withoutMisheardName('Thanks. Open the calendar.'), 'Thanks. Open the calendar.');
  for (const t of ['Anna. Open the door for the dog.', 'Peter, call your sister back.', 'Amire. The weather was lovely.', 'That no one. It was cold.', 'Mary, she said it was late.']) assert.strictEqual(f.judge({ text: t, names: ['Maya'] }).send, false, t);

  // ---- the microphone between two requests ----
  const make = (stays) => {
    const events = [];
    const sent = [];
    const heard = [];
    const l = new voiceWin.WhisperListener((e) => events.push(e), {
      bin: 'w', model: 'm', names: () => ['Maya'], stays: () => stays,
      helper: () => ({ send: (w) => { sent.push(w); if (w === 'capture-on') l?.fromHelper({ kind: 'capturing', on: true }); if (w === 'capture-off') l?.fromHelper({ kind: 'capturing', on: false }); }, wakeOn() {}, wakeOff() {}, dispose() {} }),
      transcribeImpl: async (pcm) => { heard.push(pcm.length / 32); return { text: heard.length === 1 ? 'Open Notes.' : 'And type hello.', ms: 1 }; },
    });
    return { l, events, sent, heard };
  };
  const say = async (l, parts) => { for (const p of parts) for (let i = 0; i < p.length; i += 1600) { l.samples(p.subarray(i, i + 1600)); await null; } await tick(); };
  {
    const { l, events, sent, heard } = make(true);
    l.start(false);
    await say(l, [tone(200, false), tone(900), tone(400, false)]);
    const first = events.find((e) => e.kind === 'final');
    assert.strictEqual(first.text, 'Open Notes.');
    assert.ok(Date.now() - first.wordEndAt < 5000);
    assert.ok(!sent.includes('capture-off'), 'a conversation: the microphone stays open for a moment');
    // The next words begin before she listens again: heard from their first.
    await say(l, [tone(600)]);
    l.start(false);
    assert.ok(events.filter((e) => e.kind === 'speech').length === 2, 'it is known at once that somebody speaks');
    await say(l, [tone(300), tone(400, false)]);
    assert.ok(heard[1] >= 900, `the whole of it: ${heard[1]} ms`);
    assert.strictEqual(events.filter((e) => e.kind === 'final')[1].text, 'And type hello.');
    l.dispose();
  }
  {
    // No conversation: closed at once, as before.
    const { l, sent } = make(false);
    l.start(false);
    await say(l, [tone(200, false), tone(900), tone(400, false)]);
    assert.ok(sent.includes('capture-off'));
    l.dispose();
  }
  {
    // Sound that was kept is looked at once, as it stands at its end, not at each pause in it.
    const { l, heard } = make(false);
    l.start(false);
    l.before(Buffer.concat([tone(500), tone(400, false), tone(800), tone(100, false)]));
    await tick();
    assert.strictEqual(heard.length, 0, 'still being said');
    await say(l, [tone(300, false)]);
    assert.strictEqual(heard.length, 1);
    l.dispose();
  }

  // ---- whisper's threads: never more than there are free cores ----
  const { threadsFor } = require('../src/whisper.js');
  const at = (busyMs, allMs, t, n = 4) => ({ idle: allMs - busyMs, all: allMs, n, at: t });
  assert.strictEqual(threadsFor(at(0, 0, 0), at(100, 4000, 1000), 8), 3, 'nothing else runs: all but one');
  assert.strictEqual(threadsFor(at(0, 0, 0), at(1000, 4000, 1000), 8), 2, 'one core busy: half');
  assert.strictEqual(threadsFor(null, at(0, 4000, 1000), 8), 2, 'not known: half');
  assert.strictEqual(threadsFor(at(0, 0, 0), at(0, 4000, 60_000), 8), 2, 'looked at too long ago: half');
  assert.strictEqual(threadsFor(at(0, 0, 0, 16), at(0, 16000, 1000, 16), 4), 4);
  assert.strictEqual(threadsFor(at(0, 0, 0, 1), at(900, 1000, 1000, 1), 8), 1);
  {
    // Out of time once: heard again, not lost.
    let n = 0;
    const events = [];
    const l = new voiceWin.WhisperListener((e) => events.push(e), { bin: 'w', model: 'm', names: () => ['Maya'], helper: () => ({ send() {}, wakeOn() {}, wakeOff() {}, dispose() {} }), transcribeImpl: async () => { if (!n++) throw new Error('whisper timed out'); return { text: 'Open Notes.', ms: 1 }; } });
    l.start(false);
    await say(l, [tone(200, false), tone(900), tone(400, false)]);
    await tick(5);
    assert.deepStrictEqual(events.filter((e) => e.kind === 'final' || e.kind === 'error').map((e) => e.text), ['Open Notes.']);
    l.dispose();
  }

  // ---- main.js: the clock that ends a request starts when the person does ----
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const watch = mainJs.slice(mainJs.indexOf('voiceWatch = setInterval('), mainJs.indexOf('// ---------- accurate speech: whisper.cpp'));
  assert.ok(watch.indexOf('voiceNow.spoke = true; voiceNow.lastWords = Date.now();') > 0 && watch.indexOf('voiceNow.spoke = true') < watch.indexOf('const quiet ='), 'before the quiet is counted');
  assert.ok(mainJs.includes('spokeReply(false); }, ms);'), 'and nothing of what follows a request is taken for her own echo');
  // The editor is told how long ago the last word was, and that the next one began.
  assert.deepStrictEqual(JSON.parse(voice.wire.final('u1', 0, 'Open Notes.', null, '', 912.4)), { v: 1, type: 'final', utterance: 'u1', seq: 0, text: 'Open Notes.', ago: 912 });
  assert.ok(!('ago' in JSON.parse(voice.wire.final('u1', 0, 'Open Notes.', null, '', undefined))));
  assert.deepStrictEqual(JSON.parse(voice.wire.speaking('u2')), { v: 1, type: 'speaking', utterance: 'u2' });
  console.log('understood the first time: ok');
})();
