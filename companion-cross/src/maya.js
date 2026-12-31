// Maya: the Companion's own voice, made on this PC. Kokoro-82M (hexgrad, Apache-2.0 weights; the ONNX export by
// onnx-community at a pinned commit, half precision) reads the phonemes from maya-g2p.js in the af_heart voice.
// Nothing goes to the cloud and no audio file is written: the sound is handed back in memory.
//
// The model ships with the app on Windows (resources/maya); on Linux it is downloaded once, on first use, into the
// app's own folder (download, below). Either way its SHA-256 is checked once per run before it is loaded. It is
// loaded when first needed and let go after a quiet spell, so an idle Companion does not hold its memory.
// No Electron here: the logic is tested by test/run.js; test/maya-win.js runs it for real.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const g2p = require('./maya-g2p.js');

/** Hugging Face's onnx-community/Kokoro-82M-v1.0-ONNX, at one commit: the bytes behind each URL cannot change. */
const COMMIT = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const BASE = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${COMMIT}/`;
const FILES = {
  model: { url: `${BASE}onnx/model_fp16.onnx`, file: 'model_fp16.onnx', bytes: 163234740, sha256: 'ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a' },
  voice: { url: `${BASE}voices/af_heart.bin`, file: 'af_heart.bin', bytes: 522240, sha256: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b' },
};
const RATE = 24000;
const STYLE = 256;
/** The pause after a greeting ("Hi … I'm Maya"), between the end of its sound and the start of the next. */
const GREETING_MS = 350;
/** Below this a sample is silence (the quiet around her words was under it, measured). */
const SILENT = 0.004;
/** The sound with at most `head` ms of silence before it and `tail` after. */
function trimmed(samples, { head = Infinity, tail = Infinity }) {
  let first = 0;
  while (first < samples.length && Math.abs(samples[first]) < SILENT) first++;
  if (first >= samples.length) return samples;
  let last = samples.length - 1;
  while (Math.abs(samples[last]) < SILENT) last--;
  const ms = RATE / 1000;
  return samples.slice(Math.max(0, first - Math.round(head * ms)), Math.min(samples.length, last + 1 + Math.round(tail * ms)));
}
/** Kokoro v1.0's tokenizer (its tokenizer.json): one id per phoneme symbol; 0 pads both ends. */
const VOCAB = { ';': 1, ':': 2, ',': 3, '.': 4, '!': 5, '?': 6, '—': 9, '…': 10, '"': 11, '(': 12, ')': 13, '“': 14, '”': 15, ' ': 16, '̃': 17, 'ʣ': 18, 'ʥ': 19, 'ʦ': 20, 'ʨ': 21, 'ᵝ': 22, 'ꭧ': 23, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, 'ᵊ': 42, a: 43, b: 44, c: 45, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, q: 59, r: 60, s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, y: 67, z: 68, 'ɑ': 69, 'ɐ': 70, 'ɒ': 71, 'æ': 72, 'β': 75, 'ɔ': 76, 'ɕ': 77, 'ç': 78, 'ɖ': 80, 'ð': 81, 'ʤ': 82, 'ə': 83, 'ɚ': 85, 'ɛ': 86, 'ɜ': 87, 'ɟ': 90, 'ɡ': 92, 'ɥ': 99, 'ɨ': 101, 'ɪ': 102, 'ʝ': 103, 'ɯ': 110, 'ɰ': 111, 'ŋ': 112, 'ɳ': 113, 'ɲ': 114, 'ɴ': 115, 'ø': 116, 'ɸ': 118, 'θ': 119, 'œ': 120, 'ɹ': 123, 'ɾ': 125, 'ɻ': 126, 'ʁ': 128, 'ɽ': 129, 'ʂ': 130, 'ʃ': 131, 'ʈ': 132, 'ʧ': 133, 'ʊ': 135, 'ʋ': 136, 'ʌ': 138, 'ɣ': 139, 'ɤ': 140, 'χ': 142, 'ʎ': 143, 'ʒ': 147, 'ʔ': 148, 'ˈ': 156, 'ˌ': 157, 'ː': 158, 'ʰ': 162, 'ʲ': 164, '↓': 169, '→': 171, '↗': 172, '↘': 173, 'ᵻ': 177 };

/** Phonemes to the model's ids, padded: [0, …, 0]. Symbols it does not know are left out, as its tokenizer does. */
function ids(phonemes) {
  const out = [0];
  for (const c of phonemes) if (c in VOCAB) out.push(VOCAB[c]);
  out.push(0);
  return out;
}
/** The voice's style for a piece this long: the voice file holds one 256-wide row per length (kokoro-js does the same). */
function styleFor(voice, count) {
  const row = Math.min(Math.max(count - 2, 0), voice.length / STYLE - 1);
  return voice.subarray(row * STYLE, row * STYLE + STYLE);
}

/** Where the model and voice are: the app's resources/maya when packaged, vendor/maya in a checkout. */
function filesIn(dir) {
  return { model: path.join(dir, FILES.model.file), voice: path.join(dir, FILES.voice.file) };
}
function present(dir) {
  const f = filesIn(dir);
  try { return fs.statSync(f.model).size === FILES.model.bytes && fs.statSync(f.voice).size === FILES.voice.bytes; } catch { return false; }
}
function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/**
 * Where her voice comes with the app: Windows ships it (resources/maya); Linux downloads it on first use, to keep the
 * AppImage and the .deb about 160 MB smaller (package.json's linux build has no vendor/maya).
 */
const downloaded = (platform = process.platform) => platform === 'linux';

const fetching = new Map(); // the folder -> the download on its way
/**
 * Downloads the model and the voice into `dir` (the app's own folder, userData/maya), as whisper.js downloads its
 * model: from the pinned URL only, over HTTPS only, each file hashed as it comes and kept (renamed from .part) only
 * when its size and SHA-256 match FILES; a mismatch deletes the partial file and throws. A file already there and
 * matching is kept. Once both are there, her voice works offline as a shipped one does. onProgress({ got, total }) is
 * over both files. One download per folder at a time. Resolves `dir`.
 */
function download(dir, { fetchImpl = globalThis.fetch, onProgress = () => {}, files = FILES } = {}) {
  const key = path.resolve(dir);
  if (fetching.has(key)) return fetching.get(key);
  const job = (async () => {
    fs.mkdirSync(dir, { recursive: true });
    const list = Object.values(files);
    const total = list.reduce((a, f) => a + f.bytes, 0);
    let before = 0;
    for (const f of list) {
      const final = path.join(dir, f.file);
      let have = false;
      try { have = fs.statSync(final).size === f.bytes && (await sha256(final)) === f.sha256; } catch { /* not there */ }
      if (!have) await fetchOne(f, final, { fetchImpl, onProgress: (got) => onProgress({ got: before + got, total }) });
      before += f.bytes;
      onProgress({ got: before, total });
    }
    return dir;
  })().finally(() => { fetching.delete(key); });
  fetching.set(key, job);
  return job;
}

async function fetchOne(f, final, { fetchImpl, onProgress }) {
  if (!/^https:\/\//.test(f.url)) throw new Error("Maya's voice is only downloaded over HTTPS");
  const res = await fetchImpl(f.url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`the download answered ${res.status}`);
  if (res.url && !/^https:\/\//.test(res.url)) throw new Error('the download left HTTPS');
  const part = `${final}.part`;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(part);
  // A full disk or a folder it may not write: the download fails and says so, instead of waiting for ever.
  const broke = new Promise((_, reject) => out.on('error', reject));
  broke.catch(() => {});
  let got = 0;
  let shown = 0;
  try {
    for await (const chunk of res.body) {
      got += chunk.length;
      if (got > f.bytes) throw new Error(`the download is bigger than ${f.file}`);
      hash.update(chunk);
      if (!out.write(chunk)) await Promise.race([broke, new Promise((r) => out.once('drain', r))]);
      if (got - shown >= 1024 * 1024) { shown = got; onProgress(got); }
    }
    await Promise.race([broke, new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())))]);
    const sum = hash.digest('hex');
    if (got !== f.bytes || sum !== f.sha256) throw new Error(`${f.file} did not match its checksum (${got} bytes, sha256 ${sum.slice(0, 12)}…)`);
    fs.renameSync(part, final);
  } catch (err) {
    out.destroy();
    try { fs.unlinkSync(part); } catch { /* not written */ }
    throw err;
  }
}

/**
 * The voice itself. say() makes the sound for a reply one sentence at a time and hands each to onPiece as soon as it
 * is made, so the first sentence can play while the rest are made. Loads on first use; idleMs after the last use it
 * lets the model go.
 */
/** Tried in turn until a sentence has sound: too little to be heard as slower or faster. */
const OTHER_SPEEDS = [1, 0.97, 1.03, 0.94];

class Maya {
  constructor({ dir, ort = null, idleMs = 5 * 60_000, threads = 0, lexicon = null } = {}) {
    this.dir = dir;
    this.ort = ort;
    this.idleMs = idleMs;
    this.threads = threads;
    this.lexicon = lexicon;
    this.session = null;
    this.voice = null;
    this.loading = null;
    this.checked = false;
    this.idle = null;
    this.queue = Promise.resolve();
    // Per voice, at most 16 four-second mono clips (under 6 MiB). Never written to disk.
    this.recent = new Map();
  }

  /** Ready to speak, or why not (in plain words). */
  async load() {
    if (this.session) return this.touch();
    if (!this.loading) this.loading = this.open().finally(() => { this.loading = null; });
    await this.loading;
    this.touch();
  }
  async open() {
    if (!present(this.dir)) throw new Error("Maya's voice is not installed with this copy of the Companion.");
    const f = filesIn(this.dir);
    // The checksums are worked out while the model loads (about 1 s of reading, measured), and checked before it speaks.
    const checks = this.checked ? null : Promise.all([sha256(f.model), sha256(f.voice)]);
    const ort = this.ort || require('onnxruntime-node');
    const raw = fs.readFileSync(f.voice);
    this.voice = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    // Measured on a 14-thread laptop (Core Ultra 5 225U): basic graph optimisation and no memory arena hold about
    // 420 MB after a reply where the defaults held about 720 MB, at much the same speed after the first sentence.
    const opts = { executionProviders: ['cpu'], graphOptimizationLevel: 'basic', enableCpuMemArena: false };
    // At most 6 threads: on that laptop all 14 (efficiency cores too) made a reply in 0.83 of its playing time, 6 in 0.68.
    // Leave room for playback and the editor, and at most half the cores: threads that wait for one another all wait for the
    // busiest core. On 4 cores with 2 busy her first words took 8 to 10 s with 4 threads (docs/VOICE.md, "How soon she speaks").
    opts.intraOpNumThreads = this.threads > 0 ? this.threads : Math.max(1, Math.min(6, Math.floor(os.availableParallelism() / 2)));
    // Avoid busy-waiting on the thread pool between short voice requests.
    opts.extra = { session: { 'intra_op.allow_spinning': '0', 'inter_op.allow_spinning': '0' } };
    // A file that does not match its checksum is the error to report, even when loading it failed too.
    const { session, failed } = await ort.InferenceSession.create(f.model, opts).then((s) => ({ session: s }), (e) => ({ failed: e }));
    if (checks) {
      const [m, v] = await checks.catch(() => ['', '']);
      if (m !== FILES.model.sha256 || v !== FILES.voice.sha256) { session?.release?.().catch(() => {}); this.voice = null; throw new Error("Maya's voice files do not match their checksums; reinstall the Companion."); }
      this.checked = true;
    }
    if (failed) throw failed;
    this.session = session;
    this.lexicon = this.lexicon || g2p.lexicon();
    // The first run after loading is the slowest (about half again as long, measured): it is spent here, on one word,
    // while the request is still being worked on, not on the answer.
    await this.sound(g2p.phonemize(this.lexicon, 'Hi.'));
  }
  touch() {
    clearTimeout(this.idle);
    if (this.idleMs > 0) { this.idle = setTimeout(() => this.unload(), this.idleMs); this.idle.unref?.(); }
  }
  unload() {
    clearTimeout(this.idle);
    this.recent.clear();
    const s = this.session;
    this.session = null;
    this.voice = null;
    s?.release?.().catch(() => {});
  }

  /** One piece of phonemes to sound: 24 kHz mono samples. */
  async sound(phonemes, speed = 1) {
    const ort = this.ort || require('onnxruntime-node');
    const tokens = ids(phonemes);
    const feeds = {
      input_ids: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
      style: new ort.Tensor('float32', Float32Array.from(styleFor(this.voice, tokens.length)), [1, STYLE]),
      speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
    };
    const out = await this.session.run(feeds);
    return out.waveform.data;
  }

  /**
   * Says text: each sentence is made and given to onPiece({ samples, rate, text, last }) in order. Resolves when all
   * are made, or when cancelled() turns true (checked between sentences). One reply at a time: a second waits.
   */
  say(text, { onPiece, cancelled = () => false, speed = 1 } = {}) {
    const run = async () => {
      if (cancelled()) return;
      this.lexicon ||= g2p.lexicon();
      const pieces = g2p.chunks(this.lexicon, text);
      for (let i = 0; i < pieces.length; i++) {
        if (cancelled()) return;
        const key = speed + ':' + pieces[i].phonemes;
        // Reuse a recording for a complete clause, even inside a longer response.
        const clip = speed === 1 && require('./quick-replies').quickReply(pieces[i].text.replace(/,$/, ''));
        const hit = clip || this.recent.get(key);
        const start = performance.now();
        if (!hit) {
          await this.load();
          if (cancelled()) return;
        }
        let made = hit;
        // The pinned FP16 model gives no numbers for about one sentence in thirty, and does at a speed a little off: she
        // stopped in the middle of her answer there.
        for (const off of made ? [] : OTHER_SPEEDS) {
          made = await this.sound(pieces[i].phonemes, speed * off);
          if (cancelled()) return;
          if (made.every(Number.isFinite)) break;
        }
        // The pieces play one right after the other: the pause between a greeting and the name is the silence left here.
        const samples = pieces[i].greeting ? trimmed(made, { tail: 100 }) : pieces[i - 1]?.greeting ? trimmed(made, { head: GREETING_MS - 100 }) : made;
        this.touch();
        if (cancelled()) return;
        if (!samples.length || !samples.every(Number.isFinite)) throw new Error('Maya returned invalid audio');
        if (!clip && made.length <= 4 * RATE) {
          this.recent.delete(key);
          if (this.recent.size >= 16) this.recent.delete(this.recent.keys().next().value);
          this.recent.set(key, made);
        }
        const next = pieces[i + 1];
        let leadMs = 0;
        if (!i && !hit && next && !this.recent.has(speed + ':' + next.phonemes)) {
          const estimate = (performance.now() - start) * next.phonemes.length / pieces[i].phonemes.length;
          leadMs = Math.max(0, Math.min(2300, estimate - samples.length * 1000 / RATE));
        }
        onPiece?.({ samples: samples.slice(), rate: RATE, text: pieces[i].text, last: !next, leadMs });
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
}

module.exports = { Maya, trimmed, GREETING_MS, ids, styleFor, present, filesIn, downloaded, download, FILES, RATE, VOCAB, COMMIT };
