// TinyASR (Telegram's, https://github.com/dkaraush/tinyasr, Apache-2.0) against whisper.cpp, on the same clips and the
// same processor: is it worth having for Maya, in English and in Hindi? Three sets:
//   commands  the voice bench's requests (voice-bench.said.txt), spoken by Piper without "Hey Maya", which the app's own
//             wake word takes out before a request is heard
//   English   real people reading, from Google's FLEURS test set (CC BY 4.0), a clip each of many sentences
//   Hindi     the same in Hindi
// Word errors are of all the words of a set (WER), letter errors of all its letters (CER). Both hear the whole clip; whisper
// is started for each clip, as the app starts it (but over its whole window for the real people, where the app's shorter one
// made it repeat itself), TinyASR is loaded once (its loading time is told). whisper base writes much Hindi in Latin
// letters: all of that counts as wrong.
//   node test/tinyasr-bench.js <clips dir> <models dir> <tinyasr-hear> [clips a set, 60]
//   node test/tinyasr-bench.js --pick <test.tsv> [clips, 60]   the names of the clips it would take from a FLEURS set
// <clips dir> holds commands/*.wav and, for FLEURS, en_us/ and hi_in/, each with test.tsv and test/*.wav.
// <models dir> holds en.tzf, hi.tzf, silero_vad.onnx, ggml-base-q8_0.bin and ggml-small-q5_1.bin (whisper in many languages).
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vad = require('../src/vad.js');
const whisper = require('../src/whisper.js');

const [clipsDir, modelsDir, hear, most = '60'] = process.argv.slice(2);
const models = path.resolve(modelsDir); // whisper-cli is started in a folder of its own
const THREADS = Math.max(1, Math.min(4, os.cpus().length));
const APPS = ['Chrome', 'Notepad', 'Terminal', 'VS Code'];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)];
const pct = (x) => `${(x * 100).toFixed(1)}%`;
/** Words alone: no case, no marks; a letter's own signs (Hindi vowels) stay, and its two ways of writing are one. */
const words = (s) => s.normalize('NFKC').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
function edits(a, b) {
  let prev = b.map((_, j) => j).concat(b.length);
  a.forEach((x, i) => {
    const row = [i + 1];
    b.forEach((y, j) => row.push(Math.min(prev[j + 1] + 1, row[j] + 1, prev[j] + (x === y ? 0 : 1))));
    prev = row;
  });
  return prev[b.length];
}

/** A clip as 16 kHz mono 16-bit samples; FLEURS keeps its own as 32-bit fractions, at that rate and in one channel. */
function read(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt16LE(20) !== 3) return vad.readWav(b);
  const at = b.indexOf('data', 12, 'latin1') + 8;
  if (b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== whisper.RATE || b.readUInt16LE(34) !== 32) return null;
  const n = Math.floor(Math.min(b.readUInt32LE(at - 4), b.length - at) / 4);
  const out = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(b.readFloatLE(at + i * 4) * 32768))), i * 2);
  return out;
}

function commands() {
  const said = new Map(fs.readFileSync(path.join(__dirname, 'fixtures', 'voice-bench.said.txt'), 'utf8').split(/\r?\n/).map((l) => l.split('\t')).filter((p) => p.length === 2));
  const dir = path.join(clipsDir, 'commands');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.wav')).sort().map((f) => ({ file: path.join(dir, f), said: said.get(f.replace(/(-again)?\.wav$/, '')).replace(/^Hey Maya\.\s*/, ''), hints: true }));
}

/** One clip of each sentence, spread over the whole set in its own order: which ones never depends on how they are heard. */
function pick(tsv, n) {
  const one = new Map();
  for (const l of fs.readFileSync(tsv, 'utf8').split(/\r?\n/)) {
    const [id, file, , said] = l.split('\t');
    if (said && !one.has(id)) one.set(id, { file, said });
  }
  const all = [...one.values()];
  const count = Math.min(Number(n), all.length);
  return Array.from({ length: count }, (_, i) => all[Math.floor((i * all.length) / count)]);
}
const fleurs = (lang) => pick(path.join(clipsDir, lang, 'test.tsv'), most).map((c) => ({ ...c, file: path.join(clipsDir, lang, 'test', c.file) }));

(async () => {
  if (clipsDir === '--pick') return console.log(pick(modelsDir, hear ?? 60).map((c) => `test/${c.file}`).join('\n'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tinyasr-bench-'));
  const sets = [{ name: 'Commands, English (Piper)', lang: 'en', clips: commands() }, { name: 'Real people, English (FLEURS)', lang: 'en', clips: fleurs('en_us') }, { name: 'Real people, Hindi (FLEURS)', lang: 'hi', clips: fleurs('hi_in') }];
  const bin = whisper.findBinary();
  if (!bin) throw new Error('whisper-cli is not built (scripts/build-whisper.sh)');
  const englishOnly = path.join(models, 'app');
  if (!(await whisper.modelReady(englishOnly, 'base.en-q8_0'))) await whisper.download(englishOnly, { id: 'base.en-q8_0' });
  const table = [];
  const kept = [];
  for (const set of sets) {
    set.clips.forEach((c, i) => {
      c.pcm = read(c.file);
      if (!c.pcm) throw new Error(`${c.file} is no clip this reads`);
      // A moment of quiet before and after what Piper says, as in voice-bench.yml: a microphone hears one too.
      if (c.hints) c.pcm = Buffer.concat([Buffer.alloc(25_600), c.pcm, Buffer.alloc(19_200)]);
      c.wav = path.join(work, `${set.lang}-${i}.wav`);
      c.seconds = c.pcm.length / 32000;
      fs.writeFileSync(c.wav, whisper.wav(c.pcm));
    });
    const seconds = set.clips.reduce((n, c) => n + c.seconds, 0);
    const score = (recognizer, heard, more = {}) => {
      let [we, wn, ce, cn, exact] = [0, 0, 0, 0, 0];
      set.clips.forEach((c, i) => {
        const [a, b] = [words(c.said), words(heard[i].text)];
        const e = edits(a, b);
        [we, wn, ce, cn, exact] = [we + e, wn + a.length, ce + edits([...a.join('')], [...b.join('')]), cn + [...a.join('')].length, exact + (e === 0)];
        kept.push({ set: set.name, recognizer, clip: path.basename(c.file), said: c.said, errors: e, ...heard[i] });
      });
      table.push(`| ${set.name} | ${recognizer} | ${pct(we / wn)} | ${pct(ce / cn)} | ${exact}/${set.clips.length} | ${median(heard.map((h) => h.ms))} | ${more.first ?? '—'} | ${more.last ?? '—'} |`);
      console.log(table.at(-1));
    };

    const hints = set.clips[0].hints ? [[], APPS] : [[]];
    for (const [id, file] of [...(set.lang === 'en' ? [['whisper base.en (the app\'s, 82 MB)', whisper.modelPath(englishOnly, 'base.en-q8_0')]] : []), ['whisper base (82 MB)', path.join(models, 'ggml-base-q8_0.bin')], ['whisper small (190 MB)', path.join(models, 'ggml-small-q5_1.bin')]])
      for (const h of hints) {
        const heard = [];
        const spawnImpl = (b, a, o) => spawn(b, a.map((x, i) => (a[i - 1] === '-l' ? set.lang : a[i - 1] === '-ac' && !set.clips[0].hints ? '1500' : x)), o);
        for (const c of set.clips) heard.push(await whisper.transcribe(c.pcm, { bin, model: file, threads: THREADS, spawnImpl, timeoutMs: 120_000, promptText: h.length ? `${h.join(', ')}.` : '' }));
        score(`${id}${h.length ? ', hints' : ''}`, heard);
      }

    for (const h of hints) {
      const r = spawnSync(path.resolve(hear), [path.join(models, `${set.lang}.tzf`), path.join(models, 'silero_vad.onnx'), set.lang, String(THREADS), h.join('|')], { input: set.clips.map((c) => c.wav).join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 26 });
      if (r.status !== 0) throw new Error(`tinyasr-hear ended with ${r.status}: ${r.stderr}`);
      const lines = r.stdout.trim().split('\n').map((l) => l.split('\t'));
      const whole = lines.filter((l) => l[0] === 'file').map(([, ms, text]) => ({ ms: Number(ms), text: text ?? '' }));
      const live = lines.filter((l) => l[0] === 'live').map(([, first, last, busy, text]) => ({ first: Number(first), last: Number(last), ms: Number(busy), text: text ?? '' }));
      if (whole.length !== set.clips.length || live.length !== set.clips.length) throw new Error('a clip has no answer');
      const name = `TinyASR (32 MB)${h.length ? ', hints' : ''}`;
      score(name, whole);
      score(`${name}, live`, live, { first: median(live.map((l) => l.first)), last: median(live.map((l) => l.last)) });
      console.log(`${name}: loaded in ${lines[0][1]} ms; ${(live.reduce((n, l) => n + l.ms, 0) / 10 / (seconds + 2 * live.length)).toFixed(1)}% of the time busy while listening`);
    }
  }
  const out = [`TinyASR and whisper.cpp on ${process.platform} ${os.arch()}, ${THREADS} threads (${os.cpus()[0]?.model || '?'})`, '',
    '| Clips | Recognizer | Words wrong | Letters wrong | Clips all right | Work a clip, median (ms) | First word shown after speech starts (ms) | Final after speech ends (ms) |', '|---|---|---|---|---|---|---|---|', ...table].join('\n');
  console.log(`\n${out}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${out}\n`);
  fs.writeFileSync(path.join(clipsDir, `tinyasr-bench-${process.platform}.json`), JSON.stringify(kept, null, 1));
  fs.rmSync(work, { recursive: true, force: true });
})().catch((err) => { console.error(err); process.exitCode = 1; });
