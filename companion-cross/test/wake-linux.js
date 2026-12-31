// The wake word on Linux (src/wake-linux.js), without whisper or a microphone (required by test/run.js): which
// stretches of speech are transcribed (too short, too long, one at a time, never while she speaks), what wakes her
// ("Hey Maya open Notes", "Maya open Notes", "Maya Maya") and what does not ("I told Maya about it", "Mayan ruins"),
// how sure whisper was, the sound dropped once heard, the request handed on to the listener through LinuxMic and
// WhisperListener as main.js wires them, and what main.js does with it on Linux (read from its source).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const wl = require('../src/wake-linux.js');
const vl = require('../src/voice-linux.js');
const voiceWin = require('../src/voice-win.js');
const whisper = require('../src/whisper.js');
const wake = require('../src/wake.js');

/** `ms` of a 440 Hz tone (loud: amplitude `amp`) or a faint hiss, 16 kHz mono 16-bit. */
function sound(ms, loud, amp = 8000) {
  const n = (ms * 16000) / 1000;
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(loud ? Math.round(amp * Math.sin((2 * Math.PI * 440 * i) / 16000)) : (i % 7) - 3, i * 2);
  return b;
}
/** The same as floats at 48 kHz (what Chromium's page sends). */
function floats(ms, loud, rate = 48000) {
  const n = Math.round((ms * rate) / 1000);
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = loud ? 0.25 * Math.sin((2 * Math.PI * 440 * i) / rate) : ((i % 7) - 3) / 32768;
  return f;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const ticks = async (n = 5) => { for (let i = 0; i < n; i++) await tick(); };
/** whisper's words for a text, each as sure as `p` (whisper.fullResult's shape). */
const wordsOf = (text, p = 0.9) => (text.match(/[\p{L}\p{N}']+/gu) || []).map((word) => ({ word, p }));

/** A spotter fed `parts` ([ms, loud]) in 50 ms pieces; whisper answers `texts` in turn. */
async function spot(parts, texts, opts = {}) {
  const woke = [];
  const heard = [];
  let calls = 0;
  const s = new wl.WakeSpotter({
    transcribe: async (pcm, promptText) => { heard.push({ pcm, bytes: pcm.length, promptText }); const text = texts[Math.min(calls++, texts.length - 1)]; return { text, words: wordsOf(text) }; },
    onWake: (e) => woke.push(e),
    ...opts,
  });
  s.start();
  let at = 0;
  for (const [ms, loud, amp] of parts) {
    const b = sound(ms, loud, amp);
    for (let i = 0; i < b.length; i += 1600) { const piece = b.subarray(i, i + 1600); s.push(piece, at); at += piece.length; }
    await ticks(2);
  }
  await ticks();
  return { s, woke, heard, calls: () => calls };
}

module.exports = (async () => {
  // ---- the prompt: only the names ----
  assert.strictEqual(wl.wakePrompt(['Maya']), 'Hey Maya, open Notes. Hey Maya.', 'the wake phrase, as a request\'s prompt ends');
  assert.strictEqual(wl.wakePrompt(['Maya', 'Pilot', 'Maya']), 'Hey Maya, open Notes. Hey Maya. Hey Pilot, open Notes. Hey Pilot.');
  assert.strictEqual(wl.wakePrompt([]), '');
  const about = (text) => wl.aboutHer(text, require('../src/wake').matchWakeAny(text, ['Maya'], true));
  for (const said of ['Maya and ruins are old.', 'Maya is away today.', 'Maya said so.']) assert.strictEqual(about(said), true, said);
  for (const said of ['Maya, is it raining?', 'Maya open Notes', 'Hey Maya and open Notes', 'Maya.', 'Maya. Is it late?']) assert.strictEqual(about(said), false, said);
  assert.strictEqual(wl.wakePromptBare(['Maya']), 'Maya. Hey Maya.', 'the bench\'s variant: the name alone, then with the greeting');
  assert.strictEqual(wl.wakePromptBare(['Maya', 'Pilot']), 'Maya. Hey Maya. Pilot. Hey Pilot.');
  assert.strictEqual(wl.threads(16), 4, 'at most 4 threads');
  assert.strictEqual(wl.threads(4), 2, 'half the cores');
  assert.strictEqual(wl.threads(1), 1);

  // ---- how sure whisper was of the wake phrase: its words, not the request's ----
  {
    const words = [{ word: 'Hey', p: 0.9 }, { word: 'Maya', p: 0.7 }, { word: 'open', p: 0.2 }, { word: 'Notes', p: 0.3 }];
    assert.strictEqual(wl.wakeConfidence(words, 'Hey Maya, open Notes.', 'open Notes.', ['Maya']).toFixed(2), '0.80');
    const so = [{ word: 'So', p: 0.1 }, { word: 'hey', p: 0.6 }, { word: 'Maya', p: 0.8 }];
    assert.strictEqual(wl.wakeConfidence(so, 'So hey Maya.', '', ['Maya']).toFixed(2), '0.70', 'words before the greeting do not count');
    assert.strictEqual(wl.wakeConfidence([{ word: 'Maya', p: 0.95 }, { word: 'Maya', p: 0.85 }], 'Maya, Maya.', '', ['Maya']).toFixed(2), '0.90');
    assert.strictEqual(wl.wakeConfidence([{ word: 'Hay', p: 0.9 }], 'Hey Maya.', '', ['Maya']), undefined, 'words that do not line up: unknown');
    assert.strictEqual(wl.wakeConfidence([{ word: 'Maya', p: NaN }], 'Maya.', '', ['Maya']), undefined, 'no probability: unknown');
    assert.strictEqual(wl.wakeConfidence(undefined, 'Maya.', '', ['Maya']), undefined);
  }

  // ---- whisper's JSON (-ojf): the text and each word's least sure token; its own marks left out ----
  {
    const json = JSON.stringify({ systeminfo: 'x', transcription: [{ text: ' Hey Maya, open Notes.', tokens: [
      { text: '[_BEG_]', p: 0.99 }, { text: ' Hey', p: 0.91 }, { text: ' May', p: 0.8 }, { text: 'a', p: 0.6 }, { text: ',', p: 0.2 },
      { text: ' open', p: 0.95 }, { text: ' Notes', p: 0.9 }, { text: '.', p: 0.97 }, { text: '[_TT_75]', p: 0.5 }] }] });
    const r = whisper.fullResult(json);
    assert.strictEqual(r.text, 'Hey Maya, open Notes.');
    assert.deepStrictEqual(r.words.map((w) => [w.word, w.p]), [['Hey', 0.91], ['Maya', 0.6], ['open', 0.95], ['Notes', 0.9]]);
    const blank = whisper.fullResult(JSON.stringify({ transcription: [{ tokens: [{ text: ' [BLANK_AUDIO]', p: 0.5 }] }] }));
    assert.deepStrictEqual([blank.text, blank.words], ['', []], 'non-speech marks are not words');
    assert.strictEqual(whisper.fullResult('Hey Maya'), null, 'plain text is not that JSON');
    assert.strictEqual(whisper.fullResult('{"x":1}'), null);
    // The arguments: -ojf instead of -otxt, the rest as for a request.
    const plain = whisper.args({ model: 'm', bytes: 32000, threads: 2, promptText: 'Maya.' });
    const full = whisper.args({ model: 'm', bytes: 32000, threads: 2, promptText: 'Maya.', full: true });
    assert.deepStrictEqual(full, plain.map((a) => (a === '-otxt' ? '-ojf' : a)));
    assert.ok(full.includes('-of') && full[full.indexOf('-of') + 1] === '-', 'to stdout, never a file');
  }

  // ---- whisper's JSON as whisper-cli v1.9.6 writes it ----
  // examples/cli/cli.cpp output_json (line 625 on): one object (710), "systeminfo" (711), "model", "params" (the model's
  // path, its quotes and backslashes escaped and nothing else: escape_double_quotes_and_backslashes, 522-547), "result",
  // then "transcription" (739): each segment (748) has "timestamps", "offsets", "text" (750) and, with -ojf, "tokens"
  // (753): each token (786) "text" (787), "timestamps" and "offsets" only when whisper.cpp timed it (790), "id" (792),
  // "p" (793), "t_dtw" (794). Tab indents, one value a line. Every token is written, whisper's own too: the segment
  // printer skips ids from whisper_token_eot on (399), this writer does not. The segment below is a real run's, token for
  // token (whisper-cli v1.9.6, base.en q8_0, -ojf with this file's other arguments, the voice bench's "Hey Maya. Open
  // Notes." clip as WakeSpotter cut it, prompt "Hey Maya."), "<|endoftext|>" (50256) and its odd first timestamp included.
  {
    const T = (n) => '\t'.repeat(n);
    const times = (n, from, to, fromMs, toMs) => [`${T(n)}"timestamps": {`, `${T(n + 1)}"from": "${from}",`, `${T(n + 1)}"to": "${to}"`, `${T(n)}},`,
      `${T(n)}"offsets": {`, `${T(n + 1)}"from": ${fromMs},`, `${T(n + 1)}"to": ${toMs}`, `${T(n)}},`];
    const tok = ([text, id, p, at], last) => [`${T(4)}{`, `${T(5)}"text": "${text}",`, ...(at ? times(5, at[0], at[0], at[1], at[1]) : []),
      `${T(5)}"id": ${id},`, `${T(5)}"p": ${p},`, `${T(5)}"t_dtw": -1`, `${T(4)}}${last ? '' : ','}`];
    const json = (text, tokens) => ['{',
      `${T(1)}"systeminfo": "WHISPER : COREML = 0 | OPENVINO = 0 | CPU : SSE3 = 1 | SSSE3 = 1 | AVX = 1 | AVX2 = 1 | F16C = 1 | FMA = 1 | BMI2 = 1 | REPACK = 1 | ",`,
      `${T(1)}"model": {`, `${T(2)}"type": "base",`, `${T(2)}"multilingual": false,`, `${T(2)}"vocab": 51864,`,
      `${T(2)}"audio": {`, `${T(3)}"ctx": 1500,`, `${T(3)}"state": 512,`, `${T(3)}"head": 8,`, `${T(3)}"layer": 6`, `${T(2)}},`,
      `${T(2)}"text": {`, `${T(3)}"ctx": 448,`, `${T(3)}"state": 512,`, `${T(3)}"head": 8,`, `${T(3)}"layer": 6`, `${T(2)}},`,
      `${T(2)}"mels": 80,`, `${T(2)}"ftype": 7`, `${T(1)}},`,
      `${T(1)}"params": {`, `${T(2)}"model": "C:\\\\models\\\\ggml-base.en-q8_0.bin",`, `${T(2)}"language": "en",`, `${T(2)}"translate": false`, `${T(1)}},`,
      `${T(1)}"result": {`, `${T(2)}"language": "en"`, `${T(1)}},`,
      `${T(1)}"transcription": [`, `${T(2)}{`, ...times(3, '00:-16:-47,-260', '00:00:02,580', -1007260, 2580),
      `${T(3)}"text": "${text}",`, `${T(3)}"tokens": [`, ...tokens.flatMap((t, i) => tok(t, i === tokens.length - 1)),
      `${T(3)}]`, `${T(2)}}`, `${T(1)}]`, '}', ''].join('\n');
    const end = ['<|endoftext|>', 50256, 0.98851, ['00:00:02,580', 2580]];
    const out = json(' Hey Maya. Open notes.', [[' Hey', 14690, 0.776504], [' Maya', 26041, 0.707222], ['.', 13, 0.623975],
      [' Open', 4946, 0.944389], [' notes', 4710, 0.598316], ['.', 13, 0.919617], end]);
    assert.strictEqual(JSON.parse(out).params.model, 'C:\\models\\ggml-base.en-q8_0.bin', 'the sample is the JSON whisper-cli writes');
    const r = whisper.fullResult(out);
    assert.strictEqual(r.text, 'Hey Maya. Open notes.', 'the words only: "<|endoftext|>" is whisper\'s own mark, not said');
    assert.deepStrictEqual(r.words.map((w) => [w.word, w.p]), [['Hey', 0.776504], ['Maya', 0.707222], ['Open', 0.944389], ['notes', 0.598316]], 'no "endoftext" word');
    assert.deepStrictEqual(whisper.fullResult(out.replace(/\n/g, '\r\n')), r, 'the same with Windows\' line ends (its stdout in text mode)');
    // What the spotter makes of it: her name first, the request after it, how sure whisper was of "Hey Maya".
    const m = wake.matchWakeAny(r.text, ['Maya'], true);
    assert.deepStrictEqual([m.name, m.rest], ['Maya', 'Open notes.']);
    assert.strictEqual(wl.wakeConfidence(r.words, r.text, m.rest, ['Maya']), (0.776504 + 0.707222) / 2);
    // The name alone: nothing after it. Before, "<|endoftext|>" was kept and taken for words said after her name.
    const alone = whisper.fullResult(json(' Maya.', [[' Maya', 26041, 0.707222], ['.', 13, 0.623975], end]));
    assert.deepStrictEqual([alone.text, alone.words], ['Maya.', [{ word: 'Maya', p: 0.707222 }]]);
    assert.deepStrictEqual(wake.matchWakeAny(alone.text, ['Maya'], true), { name: 'Maya', rest: '', bare: true });
    // Whisper's other marks, as whisper.cpp names the tokens it adds itself (src/whisper.cpp whisper_model_load).
    const marks = whisper.fullResult(json(' Maya.', [['[_BEG_]', 50363, 0.5], [' Maya', 26041, 0.9], ['.', 13, 0.9], ['[_TT_42]', 50405, 0.5], end]));
    assert.deepStrictEqual([marks.text, marks.words.map((w) => w.word)], ['Maya.', ['Maya']]);
  }

  // ---- what wakes her, and where the request starts ----
  {
    const parts = [[400, false], [440, true], [600, false], [1000, true], [900, false]];
    const r = await spot(parts, ['Hey Maya. Open the text editor and type hello.']);
    assert.strictEqual(r.calls(), 1, 'keep a short greeting and the following command together');
    assert.ok(r.heard[0].bytes >= 2000 * wl.BYTES_PER_MS);
    assert.ok(r.woke[0].micMs < 200, 'replay the complete request');
    const separate = await spot(parts, ['Hello.', 'Open Notes.'], { pauseMs: 500 });
    assert.strictEqual(separate.calls(), 2, 'respect a caller-specified endpoint');
  }
  {
    // "Hey Maya open Notes": one stretch (900 ms), then quiet. Transcribed once, with the names as the prompt.
    const r = await spot([[500, false], [900, true], [800, false]], ['Hey Maya, open Notes.']);
    assert.strictEqual(r.calls(), 1);
    assert.strictEqual(r.heard[0].promptText, 'Hey Maya, open Notes. Hey Maya.');
    assert.strictEqual(r.woke.length, 1, 'woken');
    const e = r.woke[0];
    assert.deepStrictEqual([e.kind, e.heard], ['wake', 'Hey Maya, open Notes.']);
    assert.strictEqual(e.confidence.toFixed(2), '0.90');
    // Words after the name: the request is heard from the start of the stretch (300 ms of pre-roll before the speech),
    // so it is not said twice.
    assert.ok(e.micMs >= 140 && e.micMs <= 240, `from the start of the stretch (${e.micMs} ms)`);
    assert.strictEqual(e.endMs, e.micMs);
    assert.ok(r.heard[0].pcm.every((x) => x === 0), 'the sound whisper had is dropped (zeroed) once heard');
  }
  {
    const r = await spot([[400, false], [700, true], [800, false]], ['Maya, open Notes.']);
    assert.deepStrictEqual(r.woke.map((e) => e.heard), ['Maya, open Notes.'], 'her name first wakes her');
  }
  {
    // "Maya, Maya": the name alone (said twice): the request is heard from where the name ended, not from the start.
    const r = await spot([[400, false], [700, true], [800, false]], ['Maya, Maya.']);
    assert.strictEqual(r.woke.length, 1);
    assert.ok(r.woke[0].micMs >= 1250 && r.woke[0].micMs <= 1350, `from the end of the name (${r.woke[0].micMs} ms)`);
  }
  for (const text of ['I told Maya about it.', 'Mayan ruins are old.', 'Hey mayan.', '', 'Open Notes.']) {
    const r = await spot([[400, false], [900, true], [800, false]], [text]);
    assert.deepStrictEqual([r.calls(), r.woke.length, r.s.stats.notWake], [1, 0, 1], `"${text}" does not wake her`);
    assert.ok(r.heard[0].pcm.every((x) => x === 0), 'not a wake: its sound is dropped at once');
  }
  {
    // "Hey" misheard as "Pay" (CI's Linux runner, run 50911116529): it wakes her, handed on as "Hey Maya", and how sure
    // whisper was is the name's, not that of the wrong word. Paying Maya, said in a sentence, does not.
    const quietly = async () => ({ text: 'Pay Maya. Open the text editor.', words: [{ word: 'Pay', p: 0.2 }, { word: 'Maya', p: 0.8 }, { word: 'Open', p: 0.9 }, { word: 'the', p: 0.9 }, { word: 'text', p: 0.9 }, { word: 'editor', p: 0.9 }] });
    const r = await spot([[500, false], [900, true], [800, false]], [''], { transcribe: quietly, bare: () => false });
    assert.deepStrictEqual(r.woke.map((e) => [e.heard, e.confidence]), [['Hey Maya. Open the text editor.', 0.8]]);
    assert.ok(r.woke[0].micMs >= 140 && r.woke[0].micMs <= 240, 'the request is heard from the start of the stretch');
    assert.strictEqual(voiceWin.stripWake('Pay Maya. Open the text editor and type hello.', ['Maya']), 'Open the text editor and type hello.', 'and the name is taken off it, misheard again');
    const alone = await spot([[500, false], [900, true], [800, false]], ['Pay Maya.']);
    assert.deepStrictEqual(alone.woke.map((e) => e.heard), ['Hey Maya.']);
    // With no mark after her name: only a word whisper doubted, before a request (a played clip, 2026-12-31: pay 0.40 to 0.52).
    const doubt = (text, p) => wl.mendGreeting({ text, words: text.split(' ').map((word, i) => ({ word, p: i ? 0.9 : p })) }, ['Maya'])?.text;
    assert.strictEqual(doubt('Pay Maya write a short note in the text.', 0.4), 'Hey Maya write a short note in the text.');
    assert.strictEqual(doubt('Pay Maya write a short note in the text.', 0.9), undefined);
    assert.deepStrictEqual(['Pay Maya back tomorrow.', 'Pay Maya ten pounds.', 'Pay Mayan taxes.', 'A Maya temple.'].map((t) => doubt(t, 0.3)), [undefined, undefined, undefined, undefined]);
    const unsure = wl.mendGreeting({ text: 'Pay Maya.', words: [{ word: 'Maya', p: 0.9 }] }, ['Maya']);
    assert.strictEqual(unsure.words, undefined, 'words that do not line up: unknown, as without the misheard word');
    for (const text of ['Pay Maya back tomorrow.', "I'll pay Maya.", 'Pay Mayan.', 'Pay Mayan taxes.', 'Pay the bill, Maya.', 'Pay.', 'Say Maya.']) {
      const no = await spot([[400, false], [900, true], [800, false]], [text]);
      assert.strictEqual(no.woke.length, 0, `"${text}" does not wake her`);
    }
  }
  {
    // "A Maya, open…" for "Hey Maya, open…", as unsure as whisper was of it on CI: with a request in the same breath it counts.
    const unsure = async () => ({ text: 'A Maya. Open the text editor.', words: [{ word: 'A', p: 0.29 }, { word: 'Maya', p: 0.27 }, { word: 'Open', p: 0.98 }, { word: 'the', p: 0.98 }, { word: 'text', p: 0.98 }, { word: 'editor', p: 0.98 }] });
    const r = await spot([[500, false], [900, true], [800, false]], [''], { transcribe: unsure });
    assert.deepStrictEqual(r.woke.map((e) => [e.heard, e.confidence, e.called]), [['Hey Maya. Open the text editor.', 0.27, true]]);
    const wc = require('../src/wake-controls.js');
    assert.ok(wc.calledPasses('normal', 0.27) && !wc.calledPasses('low', 0.27) && !wc.calledPasses('normal', 0.1) && !wc.calledPasses('high', undefined));
    assert.ok(!wl.calledOn('Hey Maya.', '') && !wl.calledOn('Maya temple is old.', 'temple is old.') && wl.calledOn('Hey Maya, stop.', 'stop.'), 'a hum heard as her name brings no request');
    for (const text of ['A Maya temple is very old.', 'A mayor. Open the gate.', 'The Maya built cities.']) {
      const no = await spot([[400, false], [900, true], [800, false]], [text]);
      assert.strictEqual(no.woke.length, 0, `"${text}" does not wake her`);
    }
  }
  {
    // The name swallowed: heard again, with a request last in the prompt. Once, and only when whisper was unsure of its first word.
    const asked = [];
    const swallow = (p, then) => async (_pcm, promptText) => {
      asked.push(promptText);
      return asked.length === 1 ? { text: 'Open the text editor.', words: [{ word: 'Open', p }, { word: 'the', p: 0.9 }, { word: 'text', p: 0.9 }, { word: 'editor', p: 0.9 }] } : { text: then, words: then.match(/\w+/g).map((word) => ({ word, p: 0.8 })) };
    };
    const r = await spot([[500, false], [900, true], [800, false]], [''], { transcribe: swallow(0.5, 'Hey Maya, open the text editor.') });
    assert.deepStrictEqual(r.woke.map((e) => e.heard), ['Hey Maya, open the text editor.']);
    assert.deepStrictEqual(asked, ['Hey Maya, open Notes. Hey Maya.', 'Hey Maya, open Notes.']);
    asked.length = 0;
    assert.strictEqual((await spot([[500, false], [900, true], [800, false]], [''], { transcribe: swallow(0.5, 'Open the text editor.') })).woke.length, 0);
    assert.strictEqual(asked.length, 2);
    asked.length = 0;
    await spot([[500, false], [900, true], [800, false]], [''], { transcribe: swallow(0.95, 'Hey Maya, open the text editor.') });
    assert.strictEqual(asked.length, 1, 'a sentence whisper was sure of is heard once');
  }
  {
    // A named agent's name wakes her too (main.js sends the request to it).
    const r = await spot([[400, false], [700, true], [800, false]], ['Hey Pilot, run the tests.'], { names: () => ['Maya', 'Pilot'] });
    assert.deepStrictEqual(r.woke.map((e) => e.heard), ['Hey Pilot, run the tests.']);
    assert.strictEqual(r.heard[0].promptText, 'Hey Maya, open Notes. Hey Maya. Hey Pilot, open Notes. Hey Pilot.');
  }
  {
    // The bench's variant prompt goes to whisper when given (wake-linux-bench.js); the app keeps wakePrompt.
    const r = await spot([[400, false], [700, true], [800, false]], ['Maya.'], { prompt: wl.wakePromptBare });
    assert.strictEqual(r.heard[0].promptText, 'Maya. Hey Maya.');
    assert.deepStrictEqual(r.woke.map((e) => e.heard), ['Maya.']);
  }

  // ---- told to expect her name, whisper writes it for "my" and "may I": heard once more without being told ----
  {
    const parts = [[500, false], [900, true], [800, false]];
    for (const [first, plain, wakes, calls] of [
      ['Hey Maya order arrived.', 'Hey, my order arrived.', 0, 2],
      ['Hey Maya, ask you something.', 'Hey, may I ask you something?', 0, 2],
      ['Hey Maya, how are you?', 'Hey, Mia, how are you?', 0, 2],
      ['Hey Maya, how are you?', 'Hey Meyer, how are you?', 1, 2],
      ['Hey Maya, what time is it?', '', 1, 2],
      ['Hey Maya, open the text editor.', 'Hey, my order arrived.', 1, 1], // begins as a request: not asked twice, no later
      ['Hey Maya, please scroll down.', '', 1, 1],
      ['Hey Maya.', 'Hey, my', 1, 1],
    ]) {
      const r = await spot(parts, [first, plain]);
      assert.deepStrictEqual([r.woke.length, r.calls()], [wakes, calls], `${first} / ${plain}`);
      if (calls === 2) assert.strictEqual(r.heard[1].promptText, '');
    }
  }

  // ---- cost: what is never transcribed ----
  {
    const r = await spot([[400, false], [120, true], [800, false]], ['Maya.']);
    assert.deepStrictEqual([r.calls(), r.s.stats.short, r.woke.length], [0, 1, 0], 'a click or a cough (under 250 ms) is not transcribed');
    const quiet = await spot([[5000, false]], ['Maya.']);
    assert.deepStrictEqual([quiet.calls(), quiet.s.stats.stretches], [0, 0], 'silence: nothing to transcribe');
  }
  {
    // Talking on and on: only its first 3 s are transcribed, once, while it is still going; nothing more until a pause.
    const r = await spot([[300, false], [7000, true], [800, false]], ['So I was saying that the build was broken.']);
    assert.strictEqual(r.calls(), 1, 'one whisper for the whole stretch');
    assert.ok(r.heard[0].bytes <= wl.MAX_MS * 32, `at most 3 s of sound (${r.heard[0].bytes / 32} ms)`);
    assert.strictEqual(r.woke.length, 0);
    const named = await spot([[300, false], [5000, true], [800, false]], ['Maya, open the browser and search for']);
    assert.strictEqual(named.woke.length, 1, 'a request said in one long breath after her name wakes her at 3 s');
  }
  {
    // One whisper at a time: a stretch that ends while one runs is dropped, not queued.
    let release;
    let calls = 0;
    const woke = [];
    const s = new wl.WakeSpotter({ transcribe: () => { calls++; return new Promise((res) => { release = () => res({ text: 'Hey Maya.', words: wordsOf('Hey Maya.') }); }); }, onWake: (e) => woke.push(e) });
    s.start();
    let at = 0;
    const feed = (b) => { for (let i = 0; i < b.length; i += 1600) { s.push(b.subarray(i, i + 1600), at); at += 1600; } };
    feed(Buffer.concat([sound(300, false), sound(600, true), sound(900, false), sound(600, true), sound(900, false)]));
    await ticks();
    assert.deepStrictEqual([calls, s.stats.busy], [1, 1], 'the second stretch is dropped while the first is heard');
    release();
    await ticks();
    assert.strictEqual(woke.length, 1);
    feed(Buffer.concat([sound(600, true), sound(900, false)]));
    await ticks();
    assert.strictEqual(s.stats.held, 1, 'nothing wakes her again right after a wake');
  }
  {
    // Never while Maya speaks or in the orb's quiet after a stop (main.js allowed()): not even transcribed.
    const r = await spot([[400, false], [700, true], [800, false]], ['Hey Maya.'], { allowed: () => false });
    assert.deepStrictEqual([r.calls(), r.woke.length, r.s.stats.held], [0, 0, 1]);
    // She starts speaking while whisper hears it: no wake.
    let ok = true;
    let releaseText;
    const woke = [];
    const s = new wl.WakeSpotter({ transcribe: () => new Promise((res) => { releaseText = () => res({ text: 'Hey Maya.', words: wordsOf('Hey Maya.') }); }), allowed: () => ok, onWake: (e) => woke.push(e) });
    s.start();
    const b = Buffer.concat([sound(300, false), sound(700, true), sound(900, false)]);
    for (let i = 0; i < b.length; i += 1600) s.push(b.subarray(i, i + 1600), i);
    await ticks();
    ok = false;
    releaseText();
    await ticks();
    assert.strictEqual(woke.length, 0, 'she began talking meanwhile: not woken');
    // Stopped (muted, a request started) while whisper hears it: no wake either.
    const s2 = new wl.WakeSpotter({ transcribe: () => new Promise((res) => { releaseText = () => res({ text: 'Hey Maya.', words: wordsOf('Hey Maya.') }); }), onWake: (e) => woke.push(e) });
    s2.start();
    for (let i = 0; i < b.length; i += 1600) s2.push(b.subarray(i, i + 1600), i);
    await ticks();
    s2.stop();
    releaseText();
    await ticks();
    assert.strictEqual(woke.length, 0, 'stopped meanwhile: not woken');
    s2.push(b, 0);
    assert.strictEqual(s2.ep, null, 'stopped: the sound is not even looked at');
  }
  {
    // whisper failing is said to main.js (it counts it as for a request).
    const errs = [];
    const s = new wl.WakeSpotter({ transcribe: async () => { throw new Error('whisper exited with 1'); }, onFailure: (e) => errs.push(e.message) });
    s.start();
    const b = Buffer.concat([sound(300, false), sound(700, true), sound(900, false)]);
    for (let i = 0; i < b.length; i += 1600) s.push(b.subarray(i, i + 1600), i);
    await ticks();
    assert.deepStrictEqual(errs, ['whisper exited with 1']);
  }
  {
    // The room's own steady sound (a fan) that never pauses: after 10 s the quiet is measured from it, so it stops
    // counting as speech, and memory does not grow meanwhile; louder speech over it is heard again.
    const r = await spot([[300, false], [12_000, true], [2000, true], [600, true, 30000], [800, false]], ['', 'Hey Maya.']);
    assert.strictEqual(r.calls(), 2, `the fan once, then the voice over it (${r.calls()})`);
    assert.strictEqual(r.woke.length, 1);
  }

  // ---- through LinuxMic and WhisperListener, as main.js wires them: the request is handed on ----
  const wired = async (spotText, listenText, sure = 0.95) => {
    const events = [];
    let feed = null;
    const listenHeard = [];
    let mic = null;
    const l = new voiceWin.WhisperListener((e) => events.push(e), {
      bin: 'w', model: 'm', names: () => ['Maya'],
      helper: (onEvent) => (mic = new vl.LinuxMic(onEvent, {
        open: async ({ onAudio }) => { feed = onAudio; return { close() {} }; },
        wake: { transcribe: async (_pcm) => ({ text: spotText, words: wordsOf(spotText).map((w) => ({ ...w, p: sure })) }), names: () => ['Maya'] },
      })),
      transcribeImpl: async (pcm) => { listenHeard.push(pcm.length); return { text: listenText, ms: 5 }; },
    });
    l.wakeOn();
    await ticks();
    // main.js: a wake that passes starts listening at once (voiceEvent 'wake' → voiceStart → listener.start).
    const send = async (parts) => { for (const [ms, loud] of parts) { const f = floats(ms, loud); for (let i = 0; i < f.length; i += 4800) { feed(f.subarray(i, i + 4800), 48000); if (events.some((e) => e.kind === 'wake') && !l.active && !events.some((e) => e.kind === 'final')) { await ticks(); l.start(false); } } await ticks(2); } };
    return { l, events, send, listenHeard, mic: () => mic };
  };
  {
    // "Maya, open Notes" in one breath: woken, and the request is the same words, the name taken off, not said again.
    const w = await wired('Maya, open Notes.', 'Maya, open Notes.');
    await w.send([[400, false], [1000, true], [900, false], [1600, false]]);
    await ticks();
    const kinds = w.events.map((e) => e.kind);
    assert.ok(kinds.includes('wake'), 'the wake event, as Windows\' helper sends it');
    assert.strictEqual(w.mic().spotter.on, false, 'listening for the request turns the wake word off (wake-off)');
    const fin = w.events.filter((e) => e.kind === 'final');
    assert.deepStrictEqual(fin.map((e) => [e.text, e.named]), [['open Notes.', true]], 'the request handed on, said to her by name');
    assert.deepStrictEqual(w.listenHeard, [], 'and not transcribed a second time: the wake word heard it whole and was sure of it');
  }
  {
    // Not sure of each word: the stretch is heard again, from its start, as a request is.
    const w = await wired('Maya, open Notes.', 'Maya, open Notes.', 0.4);
    await w.send([[400, false], [1000, true], [900, false], [1600, false]]);
    await ticks();
    assert.deepStrictEqual(w.events.filter((e) => e.kind === 'final').map((e) => [e.text, e.named]), [['open Notes.', true]]);
    assert.ok(w.listenHeard.length === 1 && w.listenHeard[0] >= 1000 * 32, `the listener heard the stretch again from its start (${w.listenHeard[0] / 32} ms)`);
  }
  {
    // "Maya" alone, then the request: heard from where the name ended, so the name's quiet is not the end.
    const w = await wired('Maya.', 'Open Notes.');
    await w.send([[400, false], [500, true], [1300, false], [900, true], [900, false]]);
    await ticks();
    const fin = w.events.filter((e) => e.kind === 'final');
    assert.deepStrictEqual(fin.map((e) => e.text), ['Open Notes.']);
    assert.ok(w.listenHeard[0] < 1500 * 32, `the name's own sound is not in the request (${w.listenHeard[0] / 32} ms)`);
  }
  {
    // Not her name: no wake, and nothing listens for a request.
    const w = await wired('I told Maya about it.', 'x');
    await w.send([[400, false], [900, true], [900, false]]);
    assert.deepStrictEqual([w.events.some((e) => e.kind === 'wake'), w.listenHeard.length, w.mic().spotter.on], [false, 0, true]);
    // Muted (wakeOff): the microphone is let go, and the spotter stops.
    w.l.wakeOff();
    await ticks();
    assert.deepStrictEqual([w.mic().spotter.on, w.mic().want], [false, false]);
  }
  {
    // Without the wake option (as before), LinuxMic ignores wake-on: nothing transcribes.
    const m = new vl.LinuxMic(() => {}, { open: async () => ({ close() {} }) });
    m.send('wake-on');
    assert.strictEqual(m.spotter, null);
  }

  // ---- what main.js does on Linux (its source; it needs Electron to run) ----
  {
    const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
    assert.ok(main.includes("const WIN_VOICE = VOICE.ok && process.platform === 'win32';"));
    assert.ok(main.includes("const LINUX_VOICE = VOICE.ok && process.platform === 'linux';"));
    assert.ok(main.includes('helper: (onEvent) => new voiceLinux.LinuxMic(onEvent, { open: linuxMic().open, wake: linuxWake(), onSilent: WIN_VOICE ? micSilent : null }),'), 'Linux: the microphone listens for her name too');
    const lw = main.slice(main.indexOf('function linuxWake() {'), main.indexOf('/** Linux: the microphone through Chromium'));
    assert.ok(lw.includes('full: true') && lw.includes('threads: whisper.threadsNow(4)'), 'whisper with its probabilities, never more than the free cores');
    // Not in the orb's quiet after a stop either way: that quiet is for listening again by herself; her name is a new request.
    assert.ok(/allowed: \(\) => !herVoice\(\) && !voiceNow\.utterance && !notesNow\.id,/.test(lw), 'never while she speaks or while it listens for a request');
    assert.ok(!lw.includes('islandStoppedAt'), 'her name right after a Stop wakes her (a stop must not hold the next request)');
    const listen = main.slice(main.indexOf('function wakeListen() {'), main.indexOf('/** Every name that wakes it'));
    assert.ok(listen.includes('if (OWN_MIC && linuxNotReady()) { listener?.wakeOff(); wakeListening = false; whisperPrepare(); wakeShown(); return; }'), 'Linux waits for the speech model');
    assert.ok(listen.includes('if (WIN_VOICE) voiceWin.setWakeName('), "Windows' wake grammar file, Windows only");
    assert.ok(main.includes('else if (OWN_MIC && !voiceNow.utterance) wakeListen();'), 'the model here: her name is listened for at once');
    // The menu: the wake word, mute, sensitivity and Keep Listening on Linux; Fewer False Wakes is Windows' own.
    assert.ok(main.includes("...(WIN_VOICE ? [{ label: 'Fewer False Wakes'"));
    assert.ok(main.includes("...(LINUX_VOICE ? voiceLinux.wakeMenuLines(wakeWordOn() ? linuxNotReady() : '').map((label) => ({ label, enabled: false })) : [{ label: 'Its own small recognizer listens while on', enabled: false }]),"));
    assert.ok(main.includes("...(WAKE ? [{ label: 'Keep Listening'"), 'Keep Listening wherever the wake word is');
    assert.ok(!main.includes('WAKE_WHY') && !main.includes("doesn't wake her on Linux"), 'nothing says her name does not wake her on Linux');
    // Off until the person turns it on, on Linux for now: the bench still mishears "Maya." alone.
    assert.strictEqual(vl.wakeStartsOn('linux'), false, 'Linux: the wake word does not start on');
    assert.strictEqual(vl.wakeStartsOn('win32'), true, 'Windows: as before');
    assert.strictEqual(vl.WAKE_OPT_IN_NOTE, 'Works best as “Hey Maya” on Linux for now');
    assert.ok(main.includes('const wakeUnchosen = () => WAKE && settings.wakeWord === undefined;'));
    assert.ok(main.includes('const wakeStartsTicked = () => wakeUnchosen() && voiceLinux.wakeStartsOn(process.platform);'));
    assert.ok(main.includes('wakeWord: wakeWordOn() || wakeStartsTicked(),'), "the setup's row starts unticked on Linux");
    assert.ok(main.includes('if (wakeStartsTicked()) { setWake(true); shareChoice(); }'), 'Done leaves it off on Linux');
    assert.ok(!/if \(wakeUnchosen\(\)\)/.test(main), 'nothing else turns it on for a person who never chose');
    assert.ok(main.includes('const WAKE_OPT_IN = !voiceLinux.wakeStartsOn(process.platform);'));
    assert.strictEqual(main.split('setup.adopt(settings, setup.readShared(), { optIn: WAKE_OPT_IN })').length - 1, 2, "the editor's setup does not turn it on on Linux");
    assert.ok(main.includes("...(LINUX_VOICE ? [{ label: voiceLinux.WAKE_OPT_IN_NOTE, enabled: false }] : []),"), 'the menu says it works best as "Hey Maya"');
    assert.ok(main.includes("note: LINUX_VOICE ? `${voiceLinux.WAKE_OPT_IN_NOTE}. ${voiceLinux.WAKE_PRIVACY}` : EAR ?"));
    const setupPage = fs.readFileSync(path.join(__dirname, '..', 'src', 'setup.html'), 'utf8');
    assert.ok(setupPage.includes('else if (v.note)'), 'the setup shows how her name is heard on Linux');
  }
  console.log('wake word on Linux: ok');
})();
