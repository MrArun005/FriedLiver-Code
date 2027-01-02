// The small local brain: a small open model run on this computer by llama.cpp's own server, where the Mac has Apple's. It
// says a quick, harmless request again as one of the commands the engine does at once (what it says counts only when the
// person's own words bear it out: extensions/friedliver-agents/src/shared/smallBrain.ts), and it is the wit of a demo's
// guest. The server listens on this computer alone, with a key made for each run. The model is fetched once, from a pinned
// address, with its SHA-256. Nothing said to it leaves the computer.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { download } = require('./shared/maya.js');
const { binaryOk, sha256File } = require('./shared/whisper.js');

/** Qwen3 0.6B (Alibaba, Apache-2.0), four bits to a weight, as made by Unsloth, at one commit. */
const MODEL = {
  url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf',
  file: 'Qwen3-0.6B-Q4_K_M.gguf', bytes: 396705472, sha256: 'ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a',
};
/** A request waits for it no longer than the engine does (host/smallBrain.ts); slower than this, it is left out of requests. */
const SLOW_MS = 1000;
const GUEST_MS = 3000;
const START_MS = 60_000;
/** Ended after this long with nothing to do: its memory goes back. */
const IDLE_MS = 10 * 60_000;

const COMMANDS = `You turn what a person says to their computer into ONE command from this list, or the word none. Answer with the command only.
turn the volume up | turn the volume down | set the volume to NUMBER | mute | unmute
turn the brightness up | turn the brightness down
pause | play | next song | previous song
turn on dark mode | turn off dark mode | turn on wifi | turn off wifi
open APP | open PAGE settings | open my downloads folder | open my documents folder
minimize this window | maximize this window | move this window to the left | move this window to the right
scroll down | scroll up | next tab | previous tab | new tab | zoom in | zoom out | go back | refresh
APP and PAGE are words the person said. If the request needs more than one step, asks a question, names a file, a person or a website's content, or is not in the list, answer none.`;
const SHOWN = [
  ["it's way too loud in here", 'turn the volume down'], ['I can barely hear this', 'turn the volume up'], ['my eyes hurt, this screen is so bright', 'turn the brightness down'],
  ['get me into spotify', 'open spotify'], ['I want to see my bluetooth stuff', 'open bluetooth settings'], ['tell Sam I am late', 'none'], ['skip this track', 'next song'],
  ['kill the wifi for now', 'turn off wifi'], ['the meeting was too long today', 'none'], ['I want dark mode on', 'turn on dark mode'], ['make this window as big as it goes', 'maximize this window'],
  ['make the text on this page larger', 'zoom in'], ['no sound please', 'mute'], ['make the letter shorter', 'none'], ['stop this song for now', 'pause'], ['a bit further down', 'scroll down'],
  ['the tab before this one', 'previous tab'], ['turn on the kitchen light', 'none'], ['bring up chrome and find flights to Delhi', 'none'],
];
/** Nothing but a command of the list can come out. */
const GRAMMAR = `root ::= "none" | "turn the volume " updown | "set the volume to " [0-9] [0-9]? [0-9]? | "mute" | "unmute" | "turn the brightness " updown | "pause" | "play" | "next song" | "previous song" | "turn " onoff " dark mode" | "turn " onoff " wifi" | "open " name | "minimize this window" | "maximize this window" | "move this window to the " ("left" | "right") | "scroll " updown | "next tab" | "previous tab" | "new tab" | "zoom in" | "zoom out" | "go back" | "refresh"
updown ::= "up" | "down"
onoff ::= "on" | "off"
name ::= [a-zA-Z0-9] [a-zA-Z0-9 .+-]{0,40}`;

const FRIEND = `You are a friendly man who is trying out Maya, a voice helper on his computer, for the first time. You are told what he asked and what Maya said.
For REACTION say one warm, natural spoken reaction to it, at most 10 words, no question, no request.
For QUESTION say one short curious question to Maya about what she said, at most 12 words, starting with what, why, how, when or which. Never ask her to do anything.
Answer with the spoken words only.`;
const TALKED = [
  ['REACTION\nAsked: Play some jazz\nMaya said: Done. A jazz playlist is playing.', 'Oh, that sounds lovely already.'],
  ['QUESTION\nAsked: What can you do?\nMaya said: I work in the apps on your computer for you.', 'How do you find your way around an app?'],
  ['REACTION\nAsked: Put lunch with Dana in my calendar\nMaya said: Done. Lunch with Dana is in your calendar at one.', 'Wow, I did not touch a thing.'],
  ['QUESTION\nAsked: How do you work?\nMaya said: I read what is on the screen and press the right buttons.', 'What happens when a button is missing?'],
  ['REACTION\nAsked: What is nine times twelve?\nMaya said: Nine times twelve is 108.', 'Faster than I could do it, nice.'],
];

/** Everything before the person's words, and after them: the same each time, so the server keeps it ready. */
const turn = (who, text) => `<|im_start|>${who}\n${text}<|im_end|>\n`;
const before = (system, shown) => turn('system', system) + shown.map(([a, b]) => turn('user', a) + turn('assistant', b)).join('') + '<|im_start|>user\n';
const AFTER = '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n';
const ASK = { before: before(COMMANDS, SHOWN), after: AFTER, body: { id_slot: 0, cache_prompt: true, n_predict: 20, temperature: 0, grammar: GRAMMAR, stop: ['<|im_end|>', '\n'] } };
const GUEST = { before: before(FRIEND, TALKED), after: AFTER, body: { id_slot: 1, cache_prompt: true, n_predict: 40, temperature: 0.7, top_p: 0.9, stop: ['<|im_end|>', '\n'] } };
const clean = (text) => String(text).replace(/<\|/g, '').slice(0, 800);

function program(resourcesDir) {
  const exe = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  return [process.env.MAYA_BRAIN_BIN, resourcesDir && path.join(resourcesDir, 'brain', exe), path.join(__dirname, '..', 'vendor', 'brain', exe)].find((f) => f && fs.existsSync(f) && binaryOk(f));
}
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().on('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

function localBrain({ dataDir, resourcesDir = process.resourcesPath, fetchImpl = globalThis.fetch, log = () => {}, idleMs = IDLE_MS, threads } = {}) {
  const dir = path.join(dataDir, 'brain');
  /** Where the engine finds it (MAYA_BRAIN): the port, the key and how to ask; there only while it runs and is quick enough. */
  const address = path.join(dir, 'address.json');
  const model = path.join(dir, MODEL.file);
  let server = null; // { child, port, key }
  let starting = null;
  let idle = null;
  let checked = false;
  let gone = false;
  const forget = () => { try { fs.unlinkSync(address); } catch { /* not there */ } };
  forget();

  /** The one that runs, told so that it is found after she was ended by force: it would stay, with its memory. */
  const running = path.join(dir, 'running.json');
  const orphan = async () => {
    let o;
    try { o = JSON.parse(fs.readFileSync(running, 'utf8')); } catch { return; }
    fs.rmSync(running, { force: true });
    // Only the one that knows that run's key is hers: a number may be another program's by now.
    const hers = await fetchImpl(`http://127.0.0.1:${o.port}/props`, { headers: { authorization: `Bearer ${o.key}` }, signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
    const others = hers && await fetchImpl(`http://127.0.0.1:${o.port}/props`, { headers: { authorization: 'Bearer none' }, signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => true);
    if (hers && !others && Number.isInteger(o.pid)) try { process.kill(o.pid); log('small brain: one left from before was ended'); } catch { /* gone */ }
  };

  const stop = () => {
    clearTimeout(idle);
    const s = server;
    server = null;
    forget();
    if (s) fs.rmSync(running, { force: true });
    try { s?.child.kill(); } catch { /* gone */ }
  };
  const touch = () => { clearTimeout(idle); if (idleMs) { idle = setTimeout(stop, idleMs); idle.unref?.(); } };

  async function call(s, how, text, ms) {
    const res = await fetchImpl(`http://127.0.0.1:${s.port}/completion`, { method: 'POST', headers: { authorization: `Bearer ${s.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ ...how.body, prompt: how.before + clean(text) + how.after }), signal: AbortSignal.timeout(ms) });
    if (!res.ok) throw new Error(`the small brain answered ${res.status}`);
    return String((await res.json()).content ?? '').trim();
  }

  async function start() {
    const bin = program(resourcesDir);
    if (gone || !bin) return false;
    try { if (fs.statSync(model).size !== MODEL.bytes) return false; } catch { return false; }
    // Looked at once in each run, before it is ever loaded.
    if (!checked && (await sha256File(model).catch(() => '')) !== MODEL.sha256) { fs.rmSync(model, { force: true }); return false; }
    checked = true;
    await orphan();
    const from = Date.now();
    const s = { port: await freePort(), key: crypto.randomBytes(24).toString('hex') };
    // Half the cores at most: the voice and the ears need theirs.
    const n = threads ?? Math.max(1, Math.min(4, os.availableParallelism() >> 1));
    s.child = spawn(bin, ['-m', model, '--host', '127.0.0.1', '--port', String(s.port), '-t', String(n), '-tb', String(n), '-c', '3072', '-b', '256', '-ub', '256', '--cache-ram', '0', '-np', '2', '-ngl', '0', '--load-mode', 'none', '--offline', '--no-webui'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, shell: false, cwd: os.tmpdir(), env: { ...quiet(process.env), LLAMA_API_KEY: s.key } });
    fs.writeFileSync(running, JSON.stringify({ pid: s.child.pid, port: s.port, key: s.key }), { mode: 0o600 });
    let err = '';
    s.child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-2000); });
    let over = false;
    s.child.on('error', () => { over = true; });
    s.child.on('exit', () => { over = true; if (server === s) { server = null; forget(); } });
    while (!over && !gone && Date.now() - from < START_MS) {
      if (await fetchImpl(`http://127.0.0.1:${s.port}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 60));
    }
    if (over || gone) { log(`small brain: did not start ${err.split('\n').slice(-3).join(' ')}`); try { s.child.kill(); } catch { /* gone */ } return false; }
    try {
      // What comes before every request is read once, now; then it is asked as it will be, to know how quick it is here.
      await call(s, GUEST, 'REACTION\nAsked: hello\nMaya said: Hello.', START_MS);
      await call(s, ASK, 'hello', START_MS);
      const times = [];
      for (const t of ['turn it up a little', 'it is quite dark in here', 'get me into the calculator']) { const at = Date.now(); await call(s, ASK, t, START_MS); times.push(Date.now() - at); }
      const ms = times.sort((a, b) => a - b)[1];
      server = s;
      fs.mkdirSync(dir, { recursive: true });
      if (ms <= SLOW_MS) fs.writeFileSync(address, JSON.stringify({ port: s.port, key: s.key, ...ASK }), { mode: 0o600 });
      log(`small brain: up in ${Date.now() - from} ms, a request in ${ms} ms${ms <= SLOW_MS ? '' : ', too slow for requests here'}`);
      touch();
      return true;
    } catch (e) {
      log(`small brain: ${e.message}`);
      try { s.child.kill(); } catch { /* gone */ }
      return false;
    }
  }

  /** Running, where its files are here. */
  const ready = () => {
    if (server) { touch(); return Promise.resolve(true); }
    return (starting ??= start().finally(() => { starting = null; }));
  };
  let fetching = null;
  let percent = null;
  /** Its model fetched (once), and running: null, or why not. onProgress({ got, total }). */
  const prepare = (onProgress) => (fetching ??= (async () => {
    if (!program(resourcesDir)) return 'the small brain is not in this copy';
    try {
      await download(dir, { files: { model: MODEL }, fetchImpl, onProgress: (p) => { percent = Math.floor((p.got * 100) / p.total); onProgress?.(p); } });
      percent = null;
      return (await ready()) ? null : 'the small brain did not start';
    } catch (e) { return e.message; }
  })().finally(() => { fetching = null; percent = null; }));
  /** What it says to that now, or null where it is not running or takes too long: nobody waits for it to start. */
  const now = async (how, text, ms) => {
    if (!server) { void ready(); return null; }
    touch();
    return call(server, how, text, ms).catch((e) => { log(`small brain: ${e.message}`); return null; });
  };

  return {
    address, ready, prepare,
    warm: () => void ready(),
    /** For the settings: how far it is, or nothing. */
    says: () => (percent === null ? '' : `Downloading, ${percent} %`),
    ask: (text) => now(ASK, text, SLOW_MS + 200),
    guest: (text) => now(GUEST, text, GUEST_MS),
    dispose() { gone = true; stop(); },
  };
}

/** What is Electron's or ours alone is no business of another program. */
function quiet(env) {
  const { ELECTRON_RUN_AS_NODE: _e, NODE_OPTIONS: _n, ...rest } = env;
  return rest;
}

module.exports = { localBrain, MODEL, ASK, GUEST };
