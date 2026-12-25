// Maya never hears herself (required by test/run.js): while she speaks, and a moment after, the microphone's sound is
// silence to whisper's listener, her name in her own voice is no wake, and the Linux wake word waits (main.js herVoice).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const voiceWin = require('../src/voice-win.js');

function tone(ms) {
  const n = (ms * 16000) / 1000;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 16000)), i * 2);
  return b;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

module.exports = (async () => {
  let speaking = true;
  const events = [];
  let transcribed = 0;
  const l = new voiceWin.WhisperListener((e) => events.push(e), {
    bin: 'w', model: 'm', muted: () => speaking,
    helper: () => ({ send() {}, wakeOn() {}, wakeOff() {}, dispose() {} }),
    transcribeImpl: async () => { transcribed++; return { text: 'The report is ready. Want me to email it?', ms: 5 }; },
  });
  l.start(false);
  // Her answer, loud, then a pause: heard as quiet, so nothing is transcribed and nothing is sent.
  for (let i = 0; i < 18; i++) l.samples(tone(50));
  for (let i = 0; i < 10; i++) l.samples(Buffer.alloc(1600));
  for (let i = 0; i < 5; i++) await tick();
  assert.strictEqual(transcribed, 0, 'her voice is not transcribed');
  assert.ok(!events.some((e) => e.kind === 'partial' || e.kind === 'final'), 'nor sent');
  assert.ok(!l.ring.some((r) => r.pcm.some((b) => b !== 0)), 'not kept for a wake word either');
  // She stopped (and the echo time passed): the person is heard.
  speaking = false;
  for (let i = 0; i < 18; i++) l.samples(tone(50));
  for (let i = 0; i < 10; i++) l.samples(Buffer.alloc(1600));
  for (let i = 0; i < 5; i++) await tick();
  assert.strictEqual(transcribed, 1, 'the person is heard');
  l.dispose();

  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.ok(mainJs.includes('const herVoice = () => Date.now() < speakingUntil || Date.now() < echoUntil;'));
  assert.strictEqual(mainJs.split('muted: herVoice,').length - 1, 2, 'both whisper listeners (Windows, Linux) drop her voice');
  assert.ok(mainJs.includes('allowed: () => !herVoice() &&'), 'the Linux wake word waits while she may be heard');
  assert.ok(mainJs.includes('if (!id && herVoice()) { setTimeout(wakeListen, 200); return; }'), "Windows' wake recognizer: her name in her voice is no wake");
  assert.ok(/function spokeReply\(aloud = true\) \{\r?\n\s*speakingUntil = 0;\r?\n\s*if \(aloud\) echoUntil = Date\.now\(\) \+ ECHO_MS;/.test(mainJs), 'after she ends, the echo time');
  // Listening again after her answer hushes first: that must not clear the echo time it has just set.
  assert.ok(/const echo = followUp \? echoUntil : 0;\r?\n\s*hush\(\);\r?\n\s*echoUntil = echo;/.test(mainJs), 'the echo time outlives the hush');
  console.log('Maya does not hear herself: ok');
})();
