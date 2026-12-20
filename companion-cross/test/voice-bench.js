// Word error rate and latency of the request after "Hey Maya": Windows' recognizer (System.Speech, as the app used it
// before whisper) against whisper.cpp models, on speech recorded by a neural voice (Piper; voice-bench.yml makes it
// from test/fixtures/voice-bench.said.txt, the demo's lines first). Each clip is heard as the app hears it: the wake
// word's own recognizer finds where "Hey Maya" ends (Windows), and what follows is transcribed. For whisper the clip is
// fed through the app's endpointing (vad.js) in 50 ms pieces; latency is from the end of the speech to the words (the
// 300 ms pause waited, plus whisper's time). Windows' recognizer only finished a request after 2.5 s of quiet.
//   node test/voice-bench.js <voices dir> <said.txt> <models dir> [models, comma-separated] [--mac <json dir>]
// Writes a Markdown table to stdout and to $GITHUB_STEP_SUMMARY, and voice-bench.json beside the voices.
const fs = require('fs');
const os = require('os');
const path = require('path');
const whisper = require('../src/whisper.js');
const vad = require('../src/vad.js');
const voiceWin = require('../src/voice-win.js');

const [voices, saidFile, modelsDir, modelList = Object.keys(whisper.MODELS).join(',')] = process.argv.slice(2);
const macAt = process.argv.indexOf('--mac');
const macDir = macAt > 0 ? process.argv[macAt + 1] : null;
const NAME = 'Maya';
const request = (s) => s.replace(/^\s*hey\s+maya[.,!]?\s*/i, '');
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const p90 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)] : NaN; };
const pct = (x) => `${(x * 100).toFixed(1)}%`;

(async () => {
  const lines = fs.readFileSync(saidFile, 'utf8').split(/\r?\n/).map((l) => l.split('\t')).filter((p) => p.length === 2 && p[0]);
  const clips = lines.flatMap(([id, said]) => [`${id}`, `${id}-again`].map((f) => ({ id: f, said: request(said), file: path.join(voices, `${f}.wav`) }))).filter((c) => fs.existsSync(c.file));
  if (!clips.length) throw new Error(`no clips in ${voices}`);
  const results = {};
  const rows = [];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-bench-'));

  // Where "Hey Maya" ends, by the app's wake word recognizer (Windows); elsewhere the whole clip is used.
  const cuts = {};
  const win = process.platform === 'win32';
  if (win) voiceWin.prepare(path.join(work, 'helper'));
  for (const c of clips) {
    cuts[c.id] = 0;
    if (!win) continue;
    const w = await voiceWin.wakeFile(c.file, NAME);
    cuts[c.id] = w.wake ? w.endMs : 0;
    console.log(`wake ${c.id}: ${w.wake ? `heard at ${w.endMs} ms` : `not heard (${w.error || 'no wake'})`}`);
  }

  // Windows' recognizer, as the app used it (with its command grammar and app-name correction).
  if (win) {
    const out = [];
    for (const c of clips) {
      const rest = cuts[c.id] ? voiceWin.trimWave(c.file, path.join(work, `${c.id}-rest.wav`), cuts[c.id]) : c.file;
      const t0 = Date.now();
      const r = await voiceWin.transcribeFile(rest);
      const heard = voiceWin.stripWake(r.text || '', [NAME]);
      out.push({ id: c.id, said: c.said, heard, wer: whisper.wordErrorRate(c.said, heard), processMs: Date.now() - t0 });
      console.log(`System.Speech ${c.id}: "${c.said}" -> "${heard}"`);
    }
    results['System.Speech'] = out;
    const wer = out.reduce((n, r) => n + r.wer, 0) / out.length;
    rows.push(`| Windows System.Speech (before) | ${pct(wer)} | ${out.filter((r) => r.wer === 0).length}/${out.length} | — | ≥ 2500 (2.5 s of quiet) | — | — |`);
  }

  // The Mac's on-device recognizer, when voice-bench.yml's Mac job heard the same clips (its JSON results).
  if (macDir && fs.existsSync(macDir)) {
    const out = [];
    for (const c of clips) {
      const f = path.join(macDir, `${c.id}.json`);
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (j.status !== 'ok') { console.log(`Mac ${c.id}: ${j.status} (${j.reason || ''})`); continue; }
      const heard = voiceWin.stripWake(j.transcript || '', [NAME]);
      out.push({ id: c.id, said: c.said, heard, wer: whisper.wordErrorRate(c.said, heard) });
      console.log(`Mac SFSpeechRecognizer ${c.id}: "${c.said}" -> "${heard}"`);
    }
    if (out.length) {
      results.SFSpeechRecognizer = out;
      rows.push(`| Mac SFSpeechRecognizer, on-device | ${pct(out.reduce((n, r) => n + r.wer, 0) / out.length)} | ${out.filter((r) => r.wer === 0).length}/${out.length} | — | — | — | — |`);
    }
  }

  // whisper.cpp, each model downloaded (pinned, SHA-256 checked) and run as the app runs it.
  const bin = whisper.findBinary();
  if (!bin) throw new Error('whisper-cli is not built (scripts/build-whisper.sh)');
  for (const id of modelList.split(',').filter((m) => whisper.MODELS[m])) {
    if (!(await whisper.modelReady(modelsDir, id))) await whisper.download(modelsDir, { id });
    if (!(await whisper.modelReady(modelsDir, id))) throw new Error(`${id} did not match its checksum`);
    const model = whisper.modelPath(modelsDir, id);
    const out = [];
    // Once to warm the disk cache, as in the app after its first use.
    await voiceWin.replay(vad.readWav(fs.readFileSync(clips[0].file)), { bin, model, names: [NAME] });
    for (const c of clips) {
      const pcm = vad.readWav(fs.readFileSync(c.file)).subarray(Math.floor((cuts[c.id] * 32) / 2) * 2);
      const r = await voiceWin.replay(pcm, { bin, model, names: [NAME] });
      out.push({ id: c.id, said: c.said, heard: r.text, wer: whisper.wordErrorRate(c.said, r.text), latencyMs: r.latencyMs, whisperMs: r.whisperMs, early: r.early, dropped: r.dropped });
      console.log(`${id} ${c.id}: "${c.said}" -> "${r.text}" (${r.latencyMs} ms after the speech; whisper ${r.whisperMs} ms${r.early ? ', early final' : ''})`);
    }
    results[id] = out;
    const wer = out.reduce((n, r) => n + r.wer, 0) / out.length;
    rows.push(`| whisper.cpp ${id} (${Math.round(whisper.MODELS[id].bytes / 1e6)} MB) | ${pct(wer)} | ${out.filter((r) => r.wer === 0).length}/${out.length} | ${median(out.map((r) => r.latencyMs))} / ${p90(out.map((r) => r.latencyMs))} | ${2500 + median(out.map((r) => r.whisperMs))} | ${median(out.map((r) => r.whisperMs))} | ${out.filter((r) => r.early).length}/${out.length} |`);
  }

  const table = [`Voice bench on ${process.platform} ${os.arch()}, ${os.cpus().length} CPUs (${os.cpus()[0]?.model || '?'}), ${clips.length} clips`, '',
    '| Recognizer | WER | Exact | End of speech → words, early final, median / p90 (ms) | Waiting out 2.5 s of quiet instead (ms) | whisper alone, median (ms) | Early finals |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
  console.log(`\n${table}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  fs.writeFileSync(path.join(voices, `voice-bench-${process.platform}.json`), JSON.stringify(results, null, 1));
})().catch((err) => { console.error(err); process.exitCode = 1; });
