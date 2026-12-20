// How well Maya hears YOU, on your own PC, with your own voice, microphone and room: a check you run by hand, never
// on CI. CI's numbers (docs/VOICE.md) come from one synthetic voice; this measures the Hearing choices on yours.
// Windows only: the microphone is read through the app's own speech helper (voice-win.js), as the app reads it.
//   node test/voice-check.js [--n 8] [--name Maya] [--options fast,better,best] [--sentences <file>]
//                            [--models <folder>] [--bin <whisper-cli.exe>]
// 1. It says what it will do and asks before the microphone is opened (and before any model is downloaded).
// 2. It shows the sentences one at a time. For each, press Enter and say it; recording stops after 1.5 s of quiet, or
//    when you press Enter, or after 20 s. The sound is kept in memory only: never written to disk, never sent anywhere.
// 3. It runs each Hearing choice (whisper.HEARINGS: Fast, Better, Best) on the same recordings, as the app runs them
//    (voice-win.js replay: the app's endpointing, prompt and whisper-cli arguments), and prints the word error rate
//    and the time from the end of your speech to the words, for each choice. Results are printed only.
// 4. At the end, or on Ctrl+C or an error, it zeroes the recordings and deletes its temporary folder (the helper's
//    script and word lists, and any model it downloaded there).
// The only network use: a model that is not in the models folder is downloaded from Hugging Face at the pinned commit
// and checked by SHA-256 (whisper.download), as the app does on first use. Nothing is uploaded.
// --models: a folder to take the models from and keep them in (e.g. the app's own, %APPDATA%\FriedLiver Companion\whisper,
//   where the app keeps the one it uses); without it they go in the temporary folder and are deleted at the end.
// --bin: whisper-cli; without it, COMPANION_WHISPER_BIN or vendor/whisper (scripts/build-whisper.sh), as the app looks.
// --sentences: your own, one a line (at most 50); without it, the requests below.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const whisper = require('../src/whisper.js');
const vad = require('../src/vad.js');
const voiceWin = require('../src/voice-win.js');

/**
 * Requests like the ones Maya is given: CI's bench lines (test/fixtures/voice-bench.said.txt) first, then a few more.
 * No numbers or contractions: whisper may write "5" for "five", and the word error rate would count it as wrong.
 */
const SENTENCES = [
  'Make me a React counter app.',
  'Now test it in Chrome.',
  'Make the button blue.',
  'Open Notepad and type hello.',
  'Scroll down.',
  'Next tab.',
  'Run npm install in the terminal.',
  'Open the settings in VS Code.',
  'Pause the music.',
  'Play the next song.',
  'Reply to the last email and say thank you.',
  'Find the file called index and open it.',
];
const MAX_RECORD_MS = 20_000;

/** The command line, checked. */
function parseArgs(argv) {
  const o = { n: 8, name: 'Maya', options: Object.keys(whisper.HEARINGS), sentences: null, models: null, bin: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i + 1];
    switch (argv[i]) {
      case '--n': o.n = Math.max(1, Math.min(50, parseInt(v, 10) || o.n)); i++; break;
      case '--name': o.name = String(v || o.name).trim() || o.name; i++; break;
      case '--options': o.options = String(v || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => whisper.HEARINGS[s]); i++; break;
      case '--sentences': o.sentences = v; i++; break;
      case '--models': o.models = v; i++; break;
      case '--bin': o.bin = v; i++; break;
      default: throw new Error(`unknown option ${argv[i]}`);
    }
  }
  if (!o.options.length) throw new Error(`--options: some of ${Object.keys(whisper.HEARINGS).join(', ')}`);
  return o;
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const p90 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)] : NaN; };

/**
 * One choice's rows ({ wer, latencyMs, whisperMs }) in figures: wer is the mean of each sentence's word error rate (as
 * test/voice-bench.js counts it), exact the sentences heard with no error.
 */
function summarize(rows) {
  return {
    wer: rows.length ? rows.reduce((n, r) => n + r.wer, 0) / rows.length : NaN,
    exact: rows.filter((r) => r.wer === 0).length,
    of: rows.length,
    latencyMedian: median(rows.map((r) => r.latencyMs)),
    latencyP90: p90(rows.map((r) => r.latencyMs)),
    whisperMedian: median(rows.map((r) => r.whisperMs)),
  };
}

/** The table printed at the end. */
function table(results) {
  const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
  const ms = (x) => (Number.isFinite(x) ? `${Math.round(x)} ms` : '—');
  const lines = ['| Hearing | Model, guesses | WER | Exact | End of speech → words, median / p90 | whisper alone, median |', '|---|---|---|---|---|---|'];
  for (const r of results) {
    const s = summarize(r.rows);
    const h = whisper.HEARINGS[r.option];
    lines.push(`| ${h.title} | ${h.model}, ${h.beam} | ${pct(s.wer)} | ${s.exact}/${s.of} | ${ms(s.latencyMedian)} / ${ms(s.latencyP90)} | ${ms(s.whisperMedian)} |`);
  }
  return lines.join('\n');
}

/** The microphone through the app's helper: `sink` gets its samples (16 kHz mono 16-bit) while it is open. */
class Mic {
  constructor() {
    this.sink = null;
    this.onError = null;
    this.listener = new voiceWin.WinListener((e) => {
      if (e.kind === 'pcm') { if (this.sink) this.sink(e.pcm); else e.pcm.fill(0); }
      else if (e.kind === 'error' && this.onError) this.onError(e);
    });
  }
  open() { this.listener.send('capture-on'); }
  close() { this.listener.send('capture-off'); }
  dispose() { this.listener.dispose(); }
}

/** Records one sentence: until 1.5 s of quiet after speech, Enter, or MAX_RECORD_MS. Resolves { pcm, speech, why }. */
function recordOne(mic, rl) {
  return new Promise((resolve) => {
    const chunks = [];
    const ep = new vad.Endpointer({ pauseMs: 300, endMs: 1500 });
    let done = false;
    const finish = (why, error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      rl.removeListener('line', onLine);
      mic.sink = null;
      mic.onError = null;
      mic.close();
      const speech = ep.heardSpeech;
      for (const f of ep.kept) f.fill(0);
      for (const f of ep.pre) f.fill(0);
      ep.clear();
      const pcm = Buffer.concat(chunks);
      for (const c of chunks) c.fill(0);
      resolve({ pcm, speech, why, error });
    };
    const onLine = () => finish('enter');
    const timer = setTimeout(() => finish('time'), MAX_RECORD_MS);
    rl.on('line', onLine);
    mic.onError = (e) => finish('error', e.message);
    mic.sink = (pcm) => {
      chunks.push(pcm);
      for (const ev of ep.push(pcm)) if (ev.type === 'end') finish('quiet');
    };
    mic.open();
  });
}

async function main() {
  if (process.platform !== 'win32') { console.log("voice-check: Windows only (the microphone is read through the app's Windows speech helper)."); return; }
  const o = parseArgs(process.argv.slice(2));
  // A whisper-cli with a checksum file beside it must match it, as in the app (whisper.binaryOk).
  const bin = o.bin ? (fs.existsSync(o.bin) && whisper.binaryOk(path.resolve(o.bin)) ? path.resolve(o.bin) : null) : whisper.findBinary();
  if (!bin) throw new Error('whisper-cli not found: give --bin <path to whisper-cli.exe> (the app has one in its resources\\whisper folder), or build it (scripts/build-whisper.sh)');
  const sentences = (o.sentences ? fs.readFileSync(o.sentences, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 50) : SENTENCES).slice(0, o.n);
  if (!sentences.length) throw new Error('no sentences');
  if (!process.stdin.isTTY) throw new Error('voice-check asks before it records: run it in a terminal');

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-check-'));
  const modelsDir = o.models ? path.resolve(o.models) : path.join(work, 'models');
  const clips = [];
  let mic = null;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const c of clips) c.pcm.fill(0);
    clips.length = 0;
    try { mic?.dispose(); } catch { /* gone */ }
    fs.rmSync(work, { recursive: true, force: true });
    console.log(`\nDeleted: the recordings (zeroed in memory) and ${work}${o.models ? '' : ' (with any model downloaded there)'}.`);
  };
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((resolve) => rl.question(q, resolve));
  const onInt = () => { cleanup(); process.exit(130); };
  process.on('SIGINT', onInt);
  rl.on('SIGINT', onInt);
  try {
    const models = [...new Set(o.options.map((x) => whisper.HEARINGS[x].model))];
    const missing = [];
    for (const id of models) if (!(await whisper.modelReady(modelsDir, id))) missing.push(id);
    console.log([
      'How well Maya hears you: voice check',
      '',
      `- You will be shown ${sentences.length} sentences. For each, press Enter and say it in your normal voice.`,
      '- The microphone is recorded only while you say a sentence. The sound stays in this program\'s memory: it is',
      '  never written to disk and never sent anywhere. It is zeroed and dropped at the end.',
      `- Then each choice (${o.options.map((x) => whisper.HEARINGS[x].title).join(', ')}) hears the same recordings on this PC, with ${bin}.`,
      missing.length ? `- First, these models are downloaded from Hugging Face (pinned, SHA-256 checked) into ${modelsDir}: ${missing.map((id) => `${id} (${Math.round(whisper.MODELS[id].bytes / 1e6)} MB)`).join(', ')}.` : `- The models are already in ${modelsDir}.`,
      `- Its temporary folder ${work} is deleted at the end${o.models ? '' : ', with any model downloaded there'}.`,
      '',
    ].join('\n'));
    if (!/^y(es)?$/i.test(String(await ask('Record now? (y/N) ')).trim())) { console.log('Nothing recorded.'); return; }

    for (const id of missing) {
      let shown = -1;
      await whisper.download(modelsDir, { id, onProgress: ({ got, total }) => { const p = Math.floor((got / total) * 10) * 10; if (p !== shown) { shown = p; process.stdout.write(`\r${id}: ${p}%   `); } } });
      if (!(await whisper.modelReady(modelsDir, id))) throw new Error(`${id} did not match its checksum`);
      console.log(`\r${id}: downloaded and checked`);
    }

    // The helper's script and word lists (the Start menu's app names, as the app gives whisper) in the temporary folder.
    voiceWin.prepare(path.join(work, 'helper'));
    voiceWin.setWakeName([o.name]);
    const apps = voiceWin.hintApps();
    mic = new Mic();
    for (let i = 0; i < sentences.length; i++) {
      const said = sentences[i];
      for (let tries = 0; ; tries++) {
        await ask(`\n${i + 1}/${sentences.length}  Say: "${said}"\n  Press Enter, then say it (it stops after 1.5 s of quiet, or press Enter). `);
        process.stdout.write('  Listening…\n');
        const r = await recordOne(mic, rl);
        if (r.error) { r.pcm.fill(0); throw new Error(`the microphone: ${r.error}`); }
        if (r.speech) { clips.push({ said, pcm: r.pcm }); console.log(`  Got ${(r.pcm.length / 32000).toFixed(1)} s.`); break; }
        r.pcm.fill(0);
        if (tries >= 2) { console.log('  No speech heard three times: skipped.'); break; }
        console.log('  No speech heard (is the microphone on, and the right one?). Again.');
      }
    }
    mic.dispose();
    mic = null;
    if (!clips.length) { console.log('No speech recorded: nothing to compare.'); return; }

    const results = [];
    for (const option of o.options) {
      const h = whisper.hearingOptions(option);
      const model = whisper.modelPath(modelsDir, h.modelId);
      const run = (pcm) => voiceWin.replay(pcm, { bin, model, names: [o.name], apps, beam: h.beam, timeoutMs: h.timeoutMs });
      console.log(`\n${whisper.HEARINGS[option].title} (${h.modelId}, ${h.beam} guess${h.beam > 1 ? 'es' : ''}):`);
      // Once to load the model from disk, as in the app after its first use.
      await run(clips[0].pcm);
      const rows = [];
      for (const c of clips) {
        const r = await run(c.pcm);
        const wer = whisper.wordErrorRate(c.said, r.text);
        rows.push({ wer, latencyMs: r.latencyMs, whisperMs: r.whisperMs });
        console.log(`  ${wer === 0 ? 'ok ' : `${Math.round(wer * 100)}%`.padEnd(3)} "${c.said}" -> "${r.text}" (${r.latencyMs} ms)`);
      }
      results.push({ option, rows });
    }
    console.log(`\nOn this PC: ${os.cpus().length} CPUs (${os.cpus()[0]?.model || '?'}), ${clips.length} sentences\n`);
    console.log(table(results));
    console.log('\nWER: of the words you said, the share heard wrong, missed or added (lower is better). Nothing was saved.');
  } finally {
    process.removeListener('SIGINT', onInt);
    rl.close();
    cleanup();
  }
}

if (require.main === module) main().catch((err) => { console.error(`voice-check: ${err.message}`); process.exitCode = 1; });

module.exports = { SENTENCES, parseArgs, summarize, table };
