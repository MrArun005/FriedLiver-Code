// One request is never sent twice (required by test/run.js). Reproduced: whisper slow to give the words of a request
// main.js already ended by its own clock (voiceFinish's 5 s), and the next request (a follow-up in a conversation)
// began meanwhile; the late words were then the next request's final, so the same words went to FriedLiver twice and
// showed as "1 queued" behind themselves.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const voiceWin = require('../src/voice-win.js');

/** `ms` of a loud 440 Hz tone, 16 kHz mono 16-bit, as the helpers hand the microphone over. */
function tone(ms) {
  const n = (ms * 16000) / 1000;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 16000)), i * 2);
  return b;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A WhisperListener with a stand-in helper; each transcription waits until the test lets it go (`release`). */
function listener() {
  const events = [];
  const sent = [];
  const waiting = [];
  const failing = [];
  const l = new voiceWin.WhisperListener((e) => events.push(e), {
    bin: 'w', model: 'm',
    helper: (onEvent) => ({
      send: (w) => { sent.push(w); if (w === 'capture-on') onEvent({ kind: 'capturing', on: true }); if (w === 'capture-off') onEvent({ kind: 'capturing', on: false }); },
      wakeOn() {}, wakeOff() {}, dispose() {},
    }),
    transcribeImpl: () => new Promise((resolve, reject) => { waiting.push(resolve); failing.push(reject); }),
  });
  const speak = (ms) => { for (let i = 0; i < ms / 50; i++) l.samples(tone(50)); };
  const release = async (text) => { waiting.shift()({ text, ms: 5 }); for (let i = 0; i < 5; i++) await tick(); };
  return { l, events, sent, waiting, failing, speak, release, finals: () => events.filter((e) => e.kind === 'final').map((e) => e.text) };
}

module.exports = (async () => {
  // main.js ends the request by its clock and the next one starts before whisper answers: the late words are dropped.
  {
    const t = listener();
    t.l.start(false);
    t.speak(900);
    t.l.stop(); // voiceFinish: whisper starts on the words
    await tick();
    assert.strictEqual(t.waiting.length, 1, 'whisper is working on them');
    // 5 s later main.js ended it itself with the words it had, and a follow-up began listening.
    t.l.start(false);
    assert.strictEqual(t.sent.filter((w) => w === 'capture-on').length, 2, 'the next request has the microphone');
    await t.release('Open the sales dashboard.');
    assert.deepStrictEqual(t.finals(), [], "the last request's late words are not the next request's final");
    // The next request is heard as usual.
    t.speak(900);
    t.l.stop();
    await tick();
    await t.release('And show the South region.');
    assert.deepStrictEqual(t.finals(), ['And show the South region.'], 'the follow-up is its own final, once');
  }

  // Cancelled while whisper works (main.js's own end now cancels the listener first): no final comes after it.
  {
    const t = listener();
    t.l.start(false);
    t.speak(900);
    t.l.stop();
    await tick();
    t.l.cancel();
    await t.release('Open the sales dashboard.');
    assert.deepStrictEqual(t.finals(), []);
  }

  // As before: a stop with nothing else going on gives one final.
  {
    const t = listener();
    t.l.start(false);
    t.speak(900);
    t.l.stop();
    await tick();
    await t.release('Open the sales dashboard.');
    assert.deepStrictEqual(t.finals(), ['Open the sales dashboard.']);
  }

  // `busy` while whisper works on the words, not before or after: main.js's clock does not end a request meanwhile
  // (CI's Linux runner: "Hey Maya." gave no words, the rest came 11-13 s after the wake, and the clock sent it empty).
  {
    const t = listener();
    t.l.start(false);
    assert.strictEqual(t.l.busy, false, 'not busy before whisper starts');
    t.speak(900);
    t.l.stop();
    await tick();
    assert.strictEqual(t.l.busy, true, 'busy while whisper works');
    await t.release('Open the text editor and type hello.');
    assert.strictEqual(t.l.busy, false, 'not busy once the words came');
    assert.deepStrictEqual(t.finals(), ['Open the text editor and type hello.']);
  }

  // whisper failing on a dropped request does not end the next one, nor keep it busy.
  {
    const t = listener();
    t.l.start(false);
    t.speak(900);
    t.l.stop();
    await tick();
    t.l.cancel();
    t.l.start(false);
    assert.strictEqual(t.l.busy, false, "the last request's work is not this one's");
    t.failing[0](new Error('whisper timed out'));
    for (let i = 0; i < 5; i++) await tick();
    assert.ok(!t.events.some((e) => e.kind === 'error'), 'no error for a dropped request');
    assert.strictEqual(t.l.active, true, 'the next request still listens');
  }

  // main.js: its own end (voiceFinish's fallback) drops the listener before it sends the words it has.
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const finish = mainJs.slice(mainJs.indexOf('function voiceFinish()'), mainJs.indexOf('function voiceClose()'));
  assert.ok(/listener\?\.cancel\(\);\r?\n\s*voiceEvent\(\{ kind: 'final', text: voiceNow\.words \}\);/.test(finish), 'cancelled, then ended with the words so far');
  assert.ok(/listener\.busy\) \{ voiceFinishing = setTimeout\(giveUp, 250\); return; \}/.test(finish), 'not while whisper works on them');
  // Its clock: never while whisper works on a request that heard speech, and speech heard counts as something said.
  assert.ok(/if \(endsItself && listener\.busy\) return;/.test(mainJs), "the clock waits for whisper's words");
  assert.ok(/const heard = voiceNow\.heardAny \|\| endsItself;/.test(mainJs), 'speech heard is something said');
  console.log('one request is sent once: ok');
})();
