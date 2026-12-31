// The Companion's own ear: Telegram's TinyASR (Apache-2.0) as maya-ear, a small program that ships with the app together
// with its English pack (scripts/build-ear.sh, resources/ear). It loads once and answers in some 50 ms, so voice works from
// the first minute with nothing to download and with no help of Windows' (whose recognizer sits behind PowerShell, which a
// company's computer may not let run: a tester's Maya heard nothing at all). whisper (whisper.js) is still more exact on
// long sentences and is used for those once its model is here: hear() below picks.
// The sound goes to the program's standard input, never to a file, and nothing leaves the computer.
// No Electron here: tested by test/ear.js.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { binaryOk } = require('./whisper');

/** { bin, model, vad }: beside the app (resources/ear), or where scripts/build-ear.sh put it; null when it is not there. */
function find(env = process.env, resources = process.resourcesPath) {
  const exe = process.platform === 'win32' ? 'maya-ear.exe' : 'maya-ear';
  for (const dir of [env.COMPANION_EAR, resources && path.join(resources, 'ear'), path.join(__dirname, '..', 'vendor', 'ear')]) {
    if (!dir) continue;
    const files = { bin: path.join(dir, exe), model: path.join(dir, 'en.tzf'), vad: path.join(dir, 'silero_vad.onnx') };
    if (Object.values(files).every((f) => fs.existsSync(f)) && binaryOk(files.bin)) return files;
  }
  return null;
}

/** How long one request may take before the program is taken for stuck and started anew. */
const TIMEOUT_MS = 15_000;

class Ear {
  constructor(files, { spawnImpl = spawn, threads = Math.max(1, Math.min(4, os.cpus().length >> 1)), timeoutMs = TIMEOUT_MS } = {}) {
    Object.assign(this, { files, spawnImpl, threads, timeoutMs });
    this.child = null;
    this.waiting = []; // { done, fail, timer }, in the order asked: the answers come in the same
  }

  /** Loaded ahead of the first request. */
  start() {
    if (this.child) return;
    const child = (this.child = this.spawnImpl(this.files.bin, [this.files.model, this.files.vad, 'en', String(this.threads)], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false, cwd: os.tmpdir() }));
    let rest = '';
    let errors = '';
    let ready = false;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) {
        if (!ready) { ready = true; continue; }
        const w = this.child === child ? this.waiting.shift() : null;
        if (w) { clearTimeout(w.timer); w.done(line.trim()); }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { errors = (errors + d).slice(-1000); });
    child.stdin.on('error', () => {});
    child.on('error', (err) => this.lost(child, err));
    child.on('exit', (code) => this.lost(child, new Error(`the ear exited with ${code}${errors ? `: ${errors.trim().slice(-200)}` : ''}`)));
  }

  lost(child, err) {
    if (this.child !== child) return;
    this.child = null;
    for (const w of this.waiting.splice(0)) { clearTimeout(w.timer); w.fail(err); }
    try { child.kill(); } catch { /* gone */ }
  }

  /** 16 kHz mono 16-bit sound to { text, ms }; hints are names it should know (apps, sites). */
  hear(pcm, hints = []) {
    this.start();
    const { child } = this;
    const from = Date.now();
    return new Promise((done, fail) => {
      const timer = setTimeout(() => this.lost(child, new Error('the ear timed out')), this.timeoutMs);
      this.waiting.push({ done: (text) => done({ text, ms: Date.now() - from }), fail, timer });
      const words = Buffer.from(hints.map((h) => String(h).replace(/[|\r\n]/g, ' ')).join('|').slice(0, 8000), 'utf8');
      const head = Buffer.alloc(8);
      head.writeUInt32LE(words.length, 0);
      head.writeUInt32LE(pcm.length, 4);
      child.stdin.write(Buffer.concat([head, words, pcm]));
    });
  }

  dispose() { const c = this.child; if (c) this.lost(c, new Error('closed')); }
}

/** Sites people ask for by name; the editor opens them (its shared/sites.ts). */
const SITES = ['YouTube', 'Google', 'Gmail', 'WhatsApp', 'Facebook', 'Instagram', 'LinkedIn', 'Netflix', 'Amazon', 'Flipkart', 'ChatGPT', 'GitHub', 'Google Maps', 'Google Drive', 'Outlook', 'Spotify'];
/** Apps nearly every computer has, for a list that is not here yet. */
const APPS = ['Chrome', 'Google Chrome', 'Edge', 'Firefox', 'Notepad', 'Calculator', 'Settings', 'File Explorer', 'Word', 'Excel', 'PowerPoint', 'Teams', 'Paint', 'Task Manager'];
const flat = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * Her name as the ear spells it ("Heymeyer opened YouTube.", "Hey Meier, …", "Meyer, what time is it?"), put right at the
 * very start only, and the "open" that runs into the word after it ("opened YouTube"). Of 60 spoken wakes 44 were heard
 * without this and 60 were to be; none of 180 other sentences woke her either way (test voices, 2026-12-31).
 */
const AS_MAYA = '(?:m[ae]y[ae]r|me[iy]e?r|may(?:or|aire)|maia|mya|maya)';
function mend(text, names) {
  if (!names.some((n) => flat(n) === 'maya')) return text;
  return String(text)
    .replace(new RegExp(`^\\s*(hey|hi|okay|ok)[\\s,.!]*${AS_MAYA}(?!\\p{L})`, 'iu'), '$1 Maya')
    .replace(new RegExp(`^\\s*${AS_MAYA}(?=[,.!])`, 'iu'), 'Maya')
    .replace(/^((?:(?:hey|hi|okay|ok) )?Maya[\s,.!]+)opened\b/iu, '$1open');
}
/**
 * What the ear heard is the whole request, known for certain: "open", "close" or "go to" and exactly a name it knows, with
 * her own name before it or not. Anything else is for whisper.
 */
function plain(text, known) {
  const m = /^(?:(?:hey|hi|ok|okay)?[\s,.]*\p{L}+[\s,.]+)?(open|launch|start|close|go to|switch to)\s+(.+?)[\s.!?]*$/iu.exec(String(text).trim());
  return !!m && known.some((k) => flat(k) === flat(m[2]));
}
/**
 * One request: the ear first; a plain command is answered at once, the rest by whisper (null: its model is not here), and
 * by the ear's own words when whisper fails, so what was said is never lost.
 */
async function request(e, pcm, { apps = [], names = [], whisper = null, onFailure = () => {} } = {}) {
  const known = [...new Set([...SITES, ...APPS, ...apps])];
  let heard = null;
  try {
    heard = await e.hear(pcm, [...names.map((n) => `Hey ${n}`), ...known].slice(0, 200));
    heard.text = mend(heard.text, names);
  } catch (err) { if (!whisper) throw err; }
  if (heard && (!whisper || plain(heard.text, known))) return heard;
  try {
    return await whisper(pcm);
  } catch (err) {
    onFailure(err);
    if (heard && heard.text) return heard;
    throw err;
  }
}
/**
 * A stretch of sound that may hold her name, for wake-linux.js: { text, words }. The ear gives no sureness, so each word gets
 * this; the names are its hints, and without them (a second look) it writes what it hears.
 */
const SURE = 0.9;
async function name(e, pcm, names) {
  const text = mend((await e.hear(pcm, names.flatMap((n) => [`Hey ${n}`, n]))).text, names);
  return { text, words: (text.match(/[\p{L}\p{N}']+/gu) || []).map((word) => ({ word, p: SURE })) };
}

module.exports = { find, Ear, TIMEOUT_MS, mend, SITES, APPS, plain, request, name, SURE };
