// Accurate speech to text on the PC itself: whisper.cpp (MIT), a small English model, CPU only. The Windows
// recognizer (voice-win.js, System.Speech) still listens for the wake word, which it does cheaply and well; what is
// said after it is transcribed here. Nothing goes to the cloud: the audio stays in memory, is handed to whisper-cli
// on its standard input (never a file) and is dropped once the words come back.
//
// The model is not shipped with the app: it is downloaded once, on first use, from Hugging Face at a pinned commit,
// into the app's own folder (userData/whisper), and its SHA-256 must match the one written here before it is ever
// loaded (checked while downloading, and again the first time it is used in each run). Until it is there, or when
// whisper-cli is missing, voice uses the Windows recognizer as before.
// No Electron here: the logic is tested by test/run.js; test/whisper-win.js runs it on a real Windows desktop.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Hugging Face's whisper.cpp models, at one commit: the bytes behind each URL cannot change under us. */
const MODEL_COMMIT = '5359861c739e955e79d9a303bcbc70fb988958b1';
const MODEL_BASE = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${MODEL_COMMIT}/`;
const MODELS = {
  'tiny.en-q5_1': { file: 'ggml-tiny.en-q5_1.bin', bytes: 32166155, sha256: 'c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b' },
  'base.en-q5_1': { file: 'ggml-base.en-q5_1.bin', bytes: 59721011, sha256: '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f' },
  'base.en-q8_0': { file: 'ggml-base.en-q8_0.bin', bytes: 81781811, sha256: 'a4d4a0768075e13cfd7e19df3ae2dbc4a68d37d36a7dad45e8410c9a34f8c87e' },
  'small.en-q5_1': { file: 'ggml-small.en-q5_1.bin', bytes: 190098681, sha256: 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30' },
};
/** The one the app uses: chosen by word error rate and latency on CI's Windows runner (docs/VOICE.md). */
const DEFAULT_MODEL = 'base.en-q8_0';
const RATE = 16000;

/**
 * Settings › Hearing: how hard whisper tries. Fast is what the app always did (base.en q8_0, one greedy guess). Better
 * keeps that model and searches 5 guesses at once (whisper-cli v1.9.6 cli.cpp: beam search when -bs is over 1; -bo, best
 * of, only counts when sampling above temperature 0, which -nf never does, and is kept equal to -bs). Best is the larger
 * small.en q5_1 (190 MB, downloaded on first use like the other) with the same search. Which hears a real person best
 * is not measured: CI's table is one synthetic voice (docs/VOICE.md; test/voice-check.js measures it on a real voice).
 * timeoutMs: a margin for the slower ones, not a measured figure. menu: the tray's words for it.
 */
const HEARINGS = {
  fast: { title: 'Fast', menu: 'base.en (82 MB), one guess', model: 'base.en-q8_0', beam: 1, timeoutMs: 30_000 },
  better: { title: 'Better', menu: 'base.en, five guesses (slower)', model: 'base.en-q8_0', beam: 5, timeoutMs: 60_000 },
  best: { title: 'Best', menu: 'small.en (190 MB, once), five guesses (slowest)', model: 'small.en-q5_1', beam: 5, timeoutMs: 60_000 },
};
/** Fast unless chosen: settings from before Hearing existed have none, and they keep hearing as they did. */
const DEFAULT_HEARING = 'fast';
/** The setting as saved, made safe: an unknown or missing value is Fast. */
const hearing = (value) => (typeof value === 'string' && Object.prototype.hasOwnProperty.call(HEARINGS, value) ? value : DEFAULT_HEARING);

const modelUrl = (id) => MODEL_BASE + MODELS[id].file;
const modelPath = (dir, id = DEFAULT_MODEL) => path.join(dir, MODELS[id].file);

/** Where a model is: shipped with the app (resources/whisper, scripts/fetch-whisper-model.js), else the folder it is downloaded to. */
function homeOf(dir, id = DEFAULT_MODEL, resources = process.resourcesPath) {
  const shipped = resources && path.join(resources, 'whisper');
  return shipped && fs.existsSync(modelPath(shipped, id)) ? shipped : dir;
}

/** whisper-cli: beside the app (resources/whisper), or where CI built it (vendor/whisper), or COMPANION_WHISPER_BIN. */
function findBinary(env = process.env, resources = process.resourcesPath) {
  const exe = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
  const places = [env.COMPANION_WHISPER_BIN, resources && path.join(resources, 'whisper', exe), path.join(__dirname, '..', 'vendor', 'whisper', exe)];
  return places.find((p) => p && fs.existsSync(p) && binaryOk(p)) || null;
}

const checkedBinaries = new Map();
/**
 * The program matches the checksum shipped beside it (<program>.sha256, written by scripts/build-whisper.sh): a
 * damaged or swapped whisper-cli is not run. One without a checksum file (a developer's own build) is taken as it is.
 */
function binaryOk(bin) {
  const sumFile = `${bin}.sha256`;
  if (!fs.existsSync(sumFile)) return true;
  try {
    const st = fs.statSync(bin);
    const key = `${bin}|${st.size}|${st.mtimeMs}`;
    if (!checkedBinaries.has(key)) {
      const want = fs.readFileSync(sumFile, 'utf8').trim().slice(0, 64).toLowerCase();
      const got = crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex');
      checkedBinaries.set(key, /^[0-9a-f]{64}$/.test(want) && got === want);
    }
    return checkedBinaries.get(key);
  } catch {
    return false;
  }
}

/** A file's SHA-256, streamed. */
function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

const verified = new Map();
/** Whether the model is there and is exactly the pinned one (hashed once per run; a changed file is hashed again). */
async function modelReady(dir, id = DEFAULT_MODEL) {
  const m = MODELS[id];
  const file = modelPath(dir, id);
  let st;
  try { st = fs.statSync(file); } catch { return false; }
  if (st.size !== m.bytes) return false;
  const key = `${file}:${st.size}:${st.mtimeMs}`;
  if (!verified.has(key)) verified.set(key, (await sha256File(file).catch(() => '')) === m.sha256);
  return verified.get(key);
}

const downloading = new Map(); // `${dir}|${id}` -> the download on its way
/**
 * Downloads the model into `dir` (once at a time for each model), reporting { got, total } to `onProgress`. The bytes
 * are hashed as they come; a wrong size or hash deletes the partial file and throws. Only HTTPS, from the pinned URL
 * (Hugging Face redirects to its CDN, which `fetchImpl` follows). Resolves the model's path.
 */
function download(dir, { id = DEFAULT_MODEL, fetchImpl = globalThis.fetch, onProgress = () => {}, url = modelUrl(id) } = {}) {
  const key = `${path.resolve(dir)}|${id}`;
  if (downloading.has(key)) return downloading.get(key);
  const m = MODELS[id];
  const job = (async () => {
    if (!/^https:\/\//.test(url)) throw new Error('the model is only downloaded over HTTPS');
    fs.mkdirSync(dir, { recursive: true });
    const final = modelPath(dir, id);
    const part = `${final}.part`;
    const res = await fetchImpl(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`);
    if (res.url && !/^https:\/\//.test(res.url)) throw new Error('the download left HTTPS');
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(part);
    // A full disk or a folder it may not write: the download fails and says so, instead of waiting for ever.
    const broke = new Promise((_, reject) => out.on('error', reject));
    broke.catch(() => {});
    // Windows neither moves nor removes a file that is still open.
    const closed = new Promise((r) => out.once('close', r));
    let got = 0;
    let shown = 0;
    try {
      for await (const chunk of res.body) {
        got += chunk.length;
        if (got > m.bytes) throw new Error('the download is bigger than the model');
        hash.update(chunk);
        if (!out.write(chunk)) await Promise.race([broke, new Promise((r) => out.once('drain', r))]);
        if (got - shown >= 512 * 1024 || got === m.bytes) { shown = got; onProgress({ got, total: m.bytes }); }
      }
      await Promise.race([broke, new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())))]);
      await closed;
      const sum = hash.digest('hex');
      if (got !== m.bytes || sum !== m.sha256) throw new Error(`the download did not match its checksum (${got} bytes, sha256 ${sum.slice(0, 12)}…)`);
      fs.renameSync(part, final);
      return final;
    } catch (err) {
      out.destroy();
      await closed;
      try { fs.unlinkSync(part); } catch { /* not written */ }
      throw err;
    }
  })().finally(() => { downloading.delete(key); });
  downloading.set(key, job);
  return job;
}

/** 16-bit mono PCM at 16 kHz as a WAV, in memory. */
function wav(pcm, rate = RATE) {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1');
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

/**
 * The encoder looks at only as much audio as there is (much faster than its full 30 s), with a wide margin: cut close,
 * whisper starts repeating itself ("…counter app. Make me a react counter app. Make me…").
 */
function audioContext(bytes) {
  const frames = Math.ceil((bytes / 2 / RATE) * 50);
  return Math.min(1500, Math.max(512, Math.ceil((frames * 1.25 + 128) / 64) * 64));
}

// ---- The prompt: words whisper is told came just before ----
// whisper-cli's --prompt is taken as text said before the audio. whisper.cpp (v1.9.6, src/whisper.cpp,
// whisper_full_with_state) keeps at most min(n_max_text_ctx, n_text_ctx / 2) tokens of it, one of them its own
// "previous text" mark: n_text_ctx is 448 in the header of both base.en q8_0 and small.en q5_1, so 223 tokens of the
// prompt are kept, the LAST ones; a longer prompt loses its start, silently. Its tokenizer takes at least one byte a
// token, so the last 223 bytes of a prompt are always kept: the words that matter most go there (the conversation and
// the name), the general hints before them.
const PROMPT_KEPT_BYTES = 223;
/** The whole prompt, in bytes: kept short. Its token count is not computed here; it is never more than its bytes. */
const PROMPT_MAX_BYTES = 480;
/** At most this much of the conversation, in bytes. */
const CONVERSATION_BYTES = 160;
/** The words of the conversation are hints only while it is going on. */
const CONVERSATION_MS = 3 * 60_000;
/** The commands the Companion does itself (so "pause the music" is not "pass the music", heard so from Windows' Zira voice) and a few names (so "React" is not "Rehact"). */
const HINTS = ['Open VS Code, Chrome, Notepad.', 'Scroll down. Next tab.', 'Pause the music. Next song. Set a timer for 5 minutes.', 'React, Vite, npm.'];

const byteLength = (s) => Buffer.byteLength(s, 'utf8');
/** One line of plain text: no control characters, single spaces. */
const plain = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim(); // eslint-disable-line no-control-regex
/** The end of `text`, at most `max` bytes, cut between words. */
function endOf(text, max) {
  if (byteLength(text) <= max) return text;
  const kept = [];
  let n = 0;
  for (const w of text.split(' ').reverse()) {
    const add = byteLength(w) + (kept.length ? 1 : 0);
    if (n + add > max) break;
    kept.unshift(w);
    n += add;
  }
  return kept.join(' ');
}
/** A sentence ends with its mark, so the next words start a new one. */
const closed = (s) => (!s || /[.?!]["')\]]?$/.test(s) ? s : `${s}.`);

/** `said` ([{ text, at }], oldest first) with `text` added at `now`: once if said twice in a row, the last `max` kept. */
function remember(said = [], text, now = Date.now(), max = 4) {
  const t = plain(text);
  if (!t) return said;
  const kept = said.length && said[said.length - 1].text === t ? said.slice(0, -1) : said;
  return [...kept, { text: t, at: now }].slice(-max);
}

/**
 * What was said lately, for the prompt: `said` is [{ text, at }] (the person's requests as the editor took them and
 * Maya's answers, oldest first). Only the last few minutes, the last `max` of them.
 */
function conversation(said = [], now = Date.now(), { keepMs = CONVERSATION_MS, max = 2 } = {}) {
  return said.filter((s) => s && typeof s.text === 'string' && now - s.at >= 0 && now - s.at <= keepMs).map((s) => plain(s.text)).filter(Boolean).slice(-max);
}

/**
 * The words whisper is told came just before the speech, oldest first:
 *   the hints (the commands above, then the app names: the installed apps people name often first, vocab.hintApps),
 *   then the conversation so far (`recent`: what was said lately, oldest first, at most CONVERSATION_BYTES of its end),
 *   then the wake word ("Hey Maya."), as said just before the request.
 * The conversation and the names are the last PROMPT_KEPT_BYTES bytes, which whisper always keeps; the whole is at most
 * PROMPT_MAX_BYTES. Names and apps are plain words only (they go on whisper-cli's command line, as arguments, no shell).
 */
function prompt(names = [], apps = [], recent = []) {
  const wake = endOf(names.map(plain).filter((n) => /^[\p{L}\p{N} .'-]{1,24}$/u.test(n)).slice(0, 3).map((n) => `Hey ${n}.`).join(' '), PROMPT_KEPT_BYTES);
  // The conversation, newest last, in what is left of the kept bytes.
  let room = Math.min(CONVERSATION_BYTES, PROMPT_KEPT_BYTES - byteLength(wake) - (wake ? 1 : 0));
  const talk = [];
  for (const line of [...recent].map(plain).filter(Boolean).reverse()) {
    if (room <= 1) break;
    const part = closed(endOf(line, room - 1)); // room for the mark closed() may add
    if (!part) break;
    talk.unshift(part);
    room -= byteLength(part) + 1;
  }
  const tail = [...talk, wake].filter(Boolean).join(' ');
  // The hints, then app names while they fit.
  let head = HINTS.join(' ');
  const fits = (s) => byteLength(s) + (tail ? byteLength(tail) + 1 : 0) <= PROMPT_MAX_BYTES;
  const extra = [];
  for (const a of apps.map(plain).filter((x) => /^[\p{L}\p{N} .+-]{2,24}$/u.test(x))) {
    if (extra.length >= 12 || !fits(`${head} ${[...extra, a].join(', ')}.`)) break;
    extra.push(a);
  }
  if (extra.length) head += ` ${extra.join(', ')}.`;
  return [head, tail].filter(Boolean).join(' ');
}

/**
 * How many threads whisper runs with now, at most `most`. Its threads wait for each other in a busy loop, so one more
 * than there are free cores makes it many times slower, not a little: on 4 cores with 2 of them busy, a short saying
 * took 1.2 s with 2 threads and 12.9 s with 4 (measured, docs/VOICE.md). While FriedLiver works, cores are busy. So: all
 * cores but one only on a computer that did nothing else in the last second or so, else half of them.
 */
const BUSY = 0.12;
let cpuSeen = null;
function cpuNow(cpus = os.cpus()) {
  let idle = 0, all = 0;
  for (const { times: t } of cpus) { idle += t.idle; all += t.user + t.nice + t.sys + t.irq + t.idle; }
  return { idle, all, n: cpus.length, at: Date.now() };
}
function threadsFor(before, now, most) {
  const half = Math.max(1, Math.min(most, Math.floor(now.n / 2)));
  // Not looked at lately, or nothing counted since: not known to be free.
  if (!before || now.at - before.at > 10_000 || now.all - before.all <= 0) return half;
  const busy = 1 - (now.idle - before.idle) / (now.all - before.all);
  return busy <= BUSY ? Math.max(1, Math.min(most, now.n - 1)) : half;
}
function threadsNow(most = 8) {
  const now = cpuNow();
  const n = threadsFor(cpuSeen, now, most);
  if (!cpuSeen || now.at - cpuSeen.at > 1000) cpuSeen = now;
  return n;
}
/** Looks at how busy the computer is every so often, while something may be heard soon (main.js); returns how to stop. */
function watchCpu(everyMs = 1500) {
  cpuSeen = cpuNow();
  const timer = setInterval(() => { cpuSeen = cpuNow(); }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

/**
 * The arguments for one transcription. Audio comes on stdin, text goes to stdout; nothing is written to disk.
 * beam: 1 is one greedy guess (Fast); more is beam search with that many (Settings › Hearing, HEARINGS).
 * full: JSON with each token's probability instead of plain text (-ojf; Linux's wake word, wake-linux.js). whisper-cli
 * v1.9.6 (examples/cli/cli.cpp) writes it to stdout for "-of -" as it does the text, and then prints nothing else there
 * (the segment printer is off when the output is stdout).
 */
function args({ model, bytes, threads = threadsNow(), promptText = '', beam = 1, full = false }) {
  const n = String(Math.max(1, Math.min(8, Math.floor(Number(beam)) || 1)));
  return ['-m', model, '-f', '-', full ? '-ojf' : '-otxt', '-of', '-', '-np', '-nt', '-l', 'en', '-t', String(threads), '-bs', n, '-bo', n, '-nf', '-sns', '-ac', String(audioContext(bytes)), ...(promptText ? ['--prompt', promptText] : [])];
}

/** How one Hearing choice runs whisper: the choice, its model (an id in MODELS), and the beam and timeout for transcribe(). */
function hearingOptions(value) {
  const h = HEARINGS[hearing(value)];
  return { hearing: hearing(value), modelId: h.model, beam: h.beam, timeoutMs: h.timeoutMs };
}

/** whisper's text without its non-speech marks ("[BLANK_AUDIO]", "(music)") on one line. */
function cleanText(raw) {
  const flat = String(raw || '').replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
  // A sentence said once and "heard" again right after it is whisper looping, not the person.
  const kept = [];
  for (const s of flat.match(/[^.?!]+[.?!]*/g) || []) {
    const t = s.trim();
    if (t && !(kept.length && kept[kept.length - 1].toLowerCase() === t.toLowerCase())) kept.push(t);
  }
  return kept.join(' ');
}

/** The marks cleanText takes out ("[BLANK_AUDIO]", "(music)", "*laughs*"). */
const NON_SPEECH = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g;
/** A token that is one of whisper's own marks, not words: "<|endoftext|>" (from the model's vocabulary), "[_TT_42]". */
const SPECIAL_TOKEN = /^(?:\[_[^\]]*\]|<\|[^|]*\|>)$/;
/**
 * whisper-cli's -ojf output (args full): { text (as cleanText makes it), words: [{ word, p }] } with each word's least
 * sure token's probability (0-1), in the order said; null when it is not that JSON. Its tokens hold whisper's own marks
 * too: v1.9.6's cli.cpp output_json writes every token of a segment, special or not (its printer skips ids from
 * whisper_token_eot on; the JSON writer does not), as the model's vocabulary spells it. Those read from the model file
 * keep their own spelling: base.en's end of text (id 50256) is "<|endoftext|>", the last token of the segment in each
 * run on the voice bench's clips (it was taken for a word, "endoftext", and left in the text); the ones whisper.cpp
 * adds itself are "[_BEG_]", "[_TT_42]" (src/whisper.cpp whisper_model_load). Both kinds are left out, and so are the
 * words of non-speech marks, as cleanText leaves them out of the text. Words are runs of letters, digits and
 * apostrophes, as wake.js matches them.
 */
function fullResult(raw) {
  let j;
  try { j = JSON.parse(String(raw || '')); } catch { return null; }
  if (!j || !Array.isArray(j.transcription)) return null;
  let said = '';
  const probs = []; // each character's token's probability
  for (const seg of j.transcription) {
    const tokens = seg && Array.isArray(seg.tokens) ? seg.tokens : null;
    if (!tokens) { const t = seg && typeof seg.text === 'string' ? seg.text : ''; said += t; for (let i = 0; i < t.length; i++) probs.push(NaN); continue; }
    for (const tk of tokens) {
      const t = tk && typeof tk.text === 'string' ? tk.text : '';
      if (!t || SPECIAL_TOKEN.test(t)) continue;
      const p = tk && typeof tk.p === 'number' && Number.isFinite(tk.p) ? Math.max(0, Math.min(1, tk.p)) : NaN;
      said += t;
      for (let i = 0; i < t.length; i++) probs.push(p);
    }
  }
  const hidden = [];
  for (const m of said.matchAll(NON_SPEECH)) hidden.push([m.index, m.index + m[0].length]);
  const words = [];
  for (const m of said.matchAll(/[\p{L}\p{N}']+/gu)) {
    if (hidden.some(([a, b]) => m.index >= a && m.index < b)) continue;
    let p = Infinity;
    for (let i = m.index; i < m.index + m[0].length; i++) p = Math.min(p, probs[i]);
    words.push({ word: m[0], p: Number.isFinite(p) ? p : NaN });
  }
  return { text: cleanText(said), words };
}

/** Words for comparing: lower case, letters and digits only. */
const wordsOf = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/'/g, '').split(/\s+/).filter(Boolean);
/** Word error rate: (substitutions + deletions + insertions) / words said. */
function wordErrorRate(said, heard) {
  const r = wordsOf(said);
  const h = wordsOf(heard);
  if (!r.length) return h.length ? 1 : 0;
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const row = [i];
    for (let j = 1; j <= h.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[h.length] / r.length;
}

/**
 * Transcribes 16 kHz mono 16-bit PCM (a Buffer). Resolves { text, ms } or rejects. `spawnImpl` is for tests.
 * beam and timeoutMs: from the Hearing choice (hearingOptions); one greedy guess and 30 s unless given.
 * full: { text, ms, words } with each word's probability (fullResult); output that is not that JSON rejects.
 * onRaw({ code, stdout, stderr }): what whisper-cli wrote, once it exits (as kept here: stderr's last 2000 characters),
 * for a bench to show why it heard what it did. Nothing else uses it.
 */
function transcribe(pcm, { bin, model, promptText = '', timeoutMs = 30_000, spawnImpl = spawn, threads, beam = 1, full = false, onRaw = null } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawnImpl(bin, args({ model, bytes: pcm.length, promptText, threads, beam, full }), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false, cwd: os.tmpdir() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('whisper timed out')); }, timeoutMs);
    child.stdout.setEncoding('utf8');
    // The JSON is kept whole (its start matters); a short request's is a few kB, so 256 kB is a bound, not a size.
    child.stdout.on('data', (d) => { out = full ? (out.length > 256_000 ? out : out + d) : (out + d).slice(-16_000); });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (onRaw) { try { onRaw({ code, stdout: out, stderr: err }); } catch { /* the caller's own */ } }
      if (code === 0 && full) {
        const r = fullResult(out);
        if (r) resolve({ ...r, ms: Date.now() - started });
        else reject(new Error('whisper did not answer in JSON'));
      } else if (code === 0) resolve({ text: cleanText(out), ms: Date.now() - started });
      else reject(new Error(`whisper exited with ${code}: ${err.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300)}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(wav(pcm));
  });
}

module.exports = { threadsNow, threadsFor, watchCpu, MODELS, MODEL_COMMIT, DEFAULT_MODEL, RATE, HEARINGS, DEFAULT_HEARING, hearing, hearingOptions, modelUrl, modelPath, homeOf, findBinary, binaryOk, sha256File, modelReady, download, wav, audioContext, PROMPT_KEPT_BYTES, PROMPT_MAX_BYTES, CONVERSATION_BYTES, CONVERSATION_MS, remember, conversation, prompt, args, cleanText, fullResult, wordErrorRate, transcribe };
