// The wake word on Linux with whisper for real (voice-bench.yml's Linux job): spoken clips (Piper, from
// test/fixtures/wake-linux.said.txt: id, what should happen, the words) go through the same path as the app's
// microphone: LinuxMic with the wake word on (wake-linux.js WakeSpotter, whisper-cli with its probabilities), fed in
// 50 ms pieces at the pace they were said, into WhisperListener; a wake that passes the Normal sensitivity starts
// listening as main.js does, and the request is what WhisperListener sends. Checked: "wake" lines wake her and hand on
// a request, "name" lines wake her, "no" lines do not; 8 s of silence runs whisper not at all. Reported: what whisper
// heard, its confidence, the request, and each whisper run's time (its threads x its time is an upper bound on the
// CPU it took, not a measurement of it). On a miss: each whisper run's prompt, what it made of the sound, and the start of
// whisper-cli's stdout and stderr.
//   node test/wake-linux-bench.js <wake clips dir> <said.txt> <models dir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const whisper = require('../src/whisper.js');
const vad = require('../src/vad.js');
const vl = require('../src/voice-linux.js');
const voiceWin = require('../src/voice-win.js');
const wake = require('../src/wake.js');
const wakeControls = require('../src/wake-controls.js');
const wakeLinux = require('../src/wake-linux.js');

const [dir, saidFile, modelsDir] = process.argv.slice(2);
const NAME = 'Maya';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };

/** One clip (16 kHz mono 16-bit) heard as the app hears it, with 2.5 s of quiet after it. */
async function hear(pcm, { bin, model, prompt = wakeLinux.wakePrompt }) {
  const events = [];
  const runs = [];
  const seen = []; // each whisper run: { promptText, bytes, text, error, stdout, stderr }, for a miss to say why
  let feed = null;
  let l = null;
  const transcribe = async (p, promptText) => {
    const run = { promptText, bytes: p.length, text: null, error: null, stdout: '', stderr: '' };
    seen.push(run);
    const onRaw = ({ stdout, stderr }) => { run.stdout = stdout; run.stderr = stderr; };
    try {
      const r = await whisper.transcribe(p, { bin, model, promptText, full: true, threads: wakeLinux.threads(), timeoutMs: 30_000, onRaw });
      runs.push(r.ms);
      run.text = r.text;
      return r;
    } catch (err) {
      run.error = err.message;
      throw err;
    }
  };
  l = new voiceWin.WhisperListener((e) => {
    events.push(e);
    // main.js voiceEvent 'wake': past the chosen sensitivity (Normal), the request is heard at once.
    if (e.kind === 'wake' && !l.active) {
      const m = wake.matchWakeAny(e.heard, [NAME], true);
      e.passes = !!m && ((e.called && wakeControls.calledPasses('normal', e.confidence)) || (m.bare ? wakeControls.barePasses('normal', e.confidence, 'whisper') : wakeControls.wakePasses('normal', e.confidence, 'whisper')));
      if (e.passes) l.start(false);
    }
  }, {
    bin, model, names: () => [NAME],
    helper: (onEvent) => new vl.LinuxMic(onEvent, { open: async ({ onAudio }) => { feed = onAudio; return { close() {} }; }, wake: { transcribe, names: () => [NAME], prompt } }),
  });
  l.wakeOn();
  for (let i = 0; i < 50 && !feed; i++) await sleep(10);
  const all = Buffer.concat([pcm, Buffer.alloc(2500 * 32)]);
  for (let at = 0; at < all.length; at += 1600) {
    const piece = all.subarray(at, Math.min(all.length, at + 1600));
    const f = new Float32Array(piece.length / 2);
    for (let i = 0; i < f.length; i++) f[i] = piece.readInt16LE(i * 2) / 32768;
    feed(f, 16000);
    await sleep(50);
  }
  // A request being heard ends itself (its quiet); whisper may still be at work.
  for (let i = 0; i < 300 && (l.active || l.passing != null); i++) await sleep(50);
  if (l.active) l.cancel();
  l.wakeOff();
  l.dispose();
  const woke = events.find((e) => e.kind === 'wake');
  const fin = events.find((e) => e.kind === 'final');
  return { woke, final: fin ? fin.text : null, runs, seen };
}

/**
 * On a miss, each whisper run as it was: the prompt, how much sound, what fullResult made of it, and the first 300
 * characters of whisper-cli's stdout (from its "transcription", where the JSON's words are: what comes before it is the
 * system and model info) and of its stderr.
 */
function why(seen) {
  if (!seen.length) return ['    whisper was not run'];
  const out = [];
  seen.forEach((s, i) => {
    const at = s.stdout.indexOf('"transcription"');
    const stdout = (at > 0 ? s.stdout.slice(at) : s.stdout).slice(0, 300);
    out.push(`    run ${i + 1}: prompt ${JSON.stringify(s.promptText)}, ${Math.round(s.bytes / 32)} ms of sound; heard ${s.error ? `nothing (${s.error})` : JSON.stringify(s.text)}`);
    out.push(`      stdout: ${JSON.stringify(stdout)}`);
    out.push(`      stderr: ${JSON.stringify(s.stderr.slice(0, 300))}`);
  });
  return out;
}

(async () => {
  const lines = fs.readFileSync(saidFile, 'utf8').split(/\r?\n/).map((l) => l.split('\t')).filter((p) => p.length === 3 && p[0]);
  const bin = whisper.findBinary();
  if (!bin) throw new Error('whisper-cli is not built (scripts/build-whisper.sh)');
  const id = whisper.DEFAULT_MODEL;
  if (!(await whisper.modelReady(modelsDir, id))) await whisper.download(modelsDir, { id });
  if (!(await whisper.modelReady(modelsDir, id))) throw new Error(`${id} did not match its checksum`);
  const model = whisper.modelPath(modelsDir, id);
  // Once to warm the disk cache, as in the app after its first use.
  await whisper.transcribe(Buffer.alloc(32000), { bin, model, full: true, threads: wakeLinux.threads() }).catch(() => {});

  const rows = [];
  const allRuns = [];
  let wrong = 0;
  for (const [clip, want, said] of lines) {
    const file = path.join(dir, `${clip}.wav`);
    if (!fs.existsSync(file)) { console.log(`${clip}: no clip`); wrong++; continue; }
    const pcm = vad.readWav(fs.readFileSync(file));
    const r = await hear(pcm, { bin, model });
    allRuns.push(...r.runs);
    // The same clip with the variant prompt (wake-linux.js wakePromptBare): reported, never counted as right or wrong.
    const v = await hear(pcm, { bin, model, prompt: wakeLinux.wakePromptBare });
    const vPassed = !!(v.woke && v.woke.passes);
    const vConf = v.woke && typeof v.woke.confidence === 'number' ? v.woke.confidence.toFixed(2) : '—';
    const passed = !!(r.woke && r.woke.passes);
    const ok = want === 'no' ? !passed : want === 'name' ? passed : passed && !!String(r.final || '').trim();
    if (!ok) wrong++;
    const conf = r.woke && typeof r.woke.confidence === 'number' ? r.woke.confidence.toFixed(2) : '—';
    rows.push(`| ${clip} | ${said} | ${want} | ${r.woke ? `“${r.woke.heard}”` : (r.seen[0] && r.seen[0].text != null ? `(“${r.seen[0].text}”)` : '—')} | ${conf} | ${passed ? 'yes' : 'no'} | ${r.final != null ? `“${r.final}”` : '—'} | ${r.runs.join(', ') || '—'} | ${ok ? 'ok' : '**wrong**'} | ${v.woke ? `“${v.woke.heard}”` : (v.seen[0] && v.seen[0].text != null ? `(“${v.seen[0].text}”)` : '—')} | ${vConf} | ${vPassed ? 'yes' : 'no'} |`);
    console.log(`${clip} (${want}): "${said}" -> wake ${passed ? `"${r.woke.heard}" at ${conf}` : r.woke ? `below Normal ("${r.woke.heard}" at ${conf})` : 'no'}; request ${JSON.stringify(r.final)}; whisper ${r.runs.join('/') || '-'} ms; ${ok ? 'ok' : 'WRONG'}`);
    console.log(`  with prompt ${JSON.stringify(wakeLinux.wakePromptBare([NAME]))}: heard ${JSON.stringify(v.seen.map((s) => s.text))}, wake ${vPassed ? 'yes' : 'no'} at ${vConf}`);
    if (!ok) console.log(why(r.seen).join('\n'));
  }
  // Silence (with the faint hiss of a quiet room): whisper is never run.
  const hiss = Buffer.alloc(8000 * 32);
  for (let i = 0; i < hiss.length / 2; i++) hiss.writeInt16LE((i % 7) - 3, i * 2);
  const quiet = await hear(hiss, { bin, model });
  if (quiet.runs.length || quiet.woke) wrong++;
  rows.push(`| silence | 8 s of a quiet room | no | — | — | ${quiet.woke ? 'yes' : 'no'} | — | ${quiet.runs.length ? quiet.runs.join(', ') : 'not run'} | ${quiet.runs.length || quiet.woke ? '**wrong**' : 'ok'} | — | — | — |`);

  const t = wakeLinux.threads();
  const table = [`Wake word on Linux (whisper.cpp ${id}, ${t} threads) on ${process.platform} ${os.arch()}, ${os.cpus().length} CPUs (${os.cpus()[0]?.model || '?'})`, '',
    `Thresholds (Normal, whisper's own: wake-controls.js): "Hey Maya" ${wakeControls.WHISPER_THRESHOLDS.normal}, the name alone ${wakeControls.WHISPER_BARE_THRESHOLDS.normal}. Prompt ${JSON.stringify(wakeLinux.wakePrompt([NAME]))}; the last three columns are the same clip with the prompt ${JSON.stringify(wakeLinux.wakePromptBare([NAME]))} (reported only; in brackets what whisper heard when it did not match).`, '',
    '| Clip | Said | Should | whisper heard | Confidence | Woke (Normal) | Request sent | whisper runs (ms) | | Variant heard | Variant confidence | Variant woke |', '|---|---|---|---|---|---|---|---|---|---|---|---|', ...rows, '',
    `whisper runs for the wake word: ${allRuns.length}, median ${median(allRuns)} ms each (at most ${t} threads x that long of CPU each: an upper bound, not measured). Wrong: ${wrong}.`].join('\n');
  console.log(`\n${table}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  if (wrong) process.exitCode = 1;
})().catch((err) => { console.error(err); process.exitCode = 1; });
