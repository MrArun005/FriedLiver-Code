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

const modelUrl = (id) => MODEL_BASE + MODELS[id].file;
const modelPath = (dir, id = DEFAULT_MODEL) => path.join(dir, MODELS[id].file);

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

let downloading = null;
/**
 * Downloads the model into `dir` (once at a time), reporting { got, total } to `onProgress`. The bytes are hashed as
 * they come; a wrong size or hash deletes the partial file and throws. Only HTTPS, from the pinned URL (Hugging Face
 * redirects to its CDN, which `fetchImpl` follows). Resolves the model's path.
 */
function download(dir, { id = DEFAULT_MODEL, fetchImpl = globalThis.fetch, onProgress = () => {}, url = modelUrl(id) } = {}) {
  if (downloading) return downloading;
  const m = MODELS[id];
  downloading = (async () => {
    if (!/^https:\/\//.test(url)) throw new Error('the model is only downloaded over HTTPS');
    fs.mkdirSync(dir, { recursive: true });
    const final = modelPath(dir, id);
    const part = `${final}.part`;
    const res = await fetchImpl(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`);
    if (res.url && !/^https:\/\//.test(res.url)) throw new Error('the download left HTTPS');
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(part);
    let got = 0;
    let shown = 0;
    try {
      for await (const chunk of res.body) {
        got += chunk.length;
        if (got > m.bytes) throw new Error('the download is bigger than the model');
        hash.update(chunk);
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
        if (got - shown >= 512 * 1024 || got === m.bytes) { shown = got; onProgress({ got, total: m.bytes }); }
      }
      await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
      const sum = hash.digest('hex');
      if (got !== m.bytes || sum !== m.sha256) throw new Error(`the download did not match its checksum (${got} bytes, sha256 ${sum.slice(0, 12)}…)`);
      fs.renameSync(part, final);
      return final;
    } catch (err) {
      out.destroy();
      try { fs.unlinkSync(part); } catch { /* not written */ }
      throw err;
    }
  })().finally(() => { downloading = null; });
  return downloading;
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

/**
 * Words whisper is told to expect: the wake word's name, a few app names (so "React" is not "Rehact") and the commands
 * the Companion does itself (so "pause the music" is not "pass the music", heard so from Windows' Zira voice).
 */
function prompt(names = [], apps = []) {
  const said = [...names.slice(0, 3).map((n) => `Hey ${n}.`), 'Open VS Code, Chrome, Notepad.', 'Scroll down. Next tab.', 'Pause the music. Next song. Set a timer for 5 minutes.', 'React, Vite, npm.'];
  const extra = apps.filter((a) => /^[\p{L}\p{N} .+-]{2,24}$/u.test(a)).slice(0, 12);
  return (said.join(' ') + (extra.length ? ` ${extra.join(', ')}.` : '')).slice(0, 400);
}

/** The arguments for one transcription. Audio comes on stdin, text goes to stdout; nothing is written to disk. */
function args({ model, bytes, threads = Math.max(1, Math.min(8, os.cpus().length)), promptText = '' }) {
  return ['-m', model, '-f', '-', '-otxt', '-of', '-', '-np', '-nt', '-l', 'en', '-t', String(threads), '-bs', '1', '-bo', '1', '-nf', '-sns', '-ac', String(audioContext(bytes)), ...(promptText ? ['--prompt', promptText] : [])];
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
 */
function transcribe(pcm, { bin, model, promptText = '', timeoutMs = 30_000, spawnImpl = spawn, threads } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawnImpl(bin, args({ model, bytes: pcm.length, promptText, threads }), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false, cwd: os.tmpdir() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('whisper timed out')); }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { out = (out + d).slice(-16_000); });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ text: cleanText(out), ms: Date.now() - started });
      else reject(new Error(`whisper exited with ${code}: ${err.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300)}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(wav(pcm));
  });
}

module.exports = { MODELS, MODEL_COMMIT, DEFAULT_MODEL, RATE, modelUrl, modelPath, findBinary, binaryOk, sha256File, modelReady, download, wav, audioContext, prompt, args, cleanText, wordErrorRate, transcribe };
