// FriedLiver behind Maya: only she is started, and FriedLiver works behind her with no window (docs/VOICE.md, "Only
// Maya"). This finds the installed FriedLiver, starts it with `--behind-maya` (patches/0250-start-behind-maya.patch keeps
// its window from being shown until somebody asks for it), and, when it ends without having been closed, starts it again
// and says what was under way. It never sends a request again by itself: what was done of it is not known here.
// Only a FriedLiver that says it can do this (its extension's package.json, `behindMaya`) is started so: an older one
// would open a window at each start. On the Mac the app does its own (VoiceLinkClient, hidden by macOS).
// No Electron here: test/behind.js.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Where each installer puts it (product.json's applicationName and win32DirName); nothing guessed. */
function places(platform = process.platform, env = process.env) {
  if (env.COMPANION_FRIEDLIVER_BIN) return [env.COMPANION_FRIEDLIVER_BIN]; // a build being tried
  if (platform === 'linux') return ['/usr/share/friedliver/friedliver'];
  if (platform !== 'win32') return [];
  const w = path.win32;
  return [env.LOCALAPPDATA && w.join(env.LOCALAPPDATA, 'Programs', 'FriedLiver', 'FriedLiver.exe'), env.ProgramFiles && w.join(env.ProgramFiles, 'FriedLiver', 'FriedLiver.exe')].filter(Boolean);
}

/** The FriedLiver to start behind her, or null when there is none that can. */
function find({ list = places(), read = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  for (const program of list) {
    try { if (JSON.parse(read(path.join(path.dirname(program), 'resources', 'app', 'extensions', 'friedliver-agents', 'package.json'))).behindMaya === true) return program; } catch { /* not there, or older */ }
  }
  return null;
}

/** An end with an error this soon after its start is a start that failed. */
const FAILS_MS = 3000;
/** Starts it with no window; rejects when it could not be started, or ended with an error at once. What makes an Electron program run as plain Node is left out. */
function start(program, { run = spawn, env = process.env, failsMs = FAILS_MS } = {}) {
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE' && !k.startsWith('VSCODE_')));
  return new Promise((resolve, reject) => {
    const child = run(program, ['--behind-maya'], { detached: true, stdio: 'ignore', env: clean, windowsHide: true, cwd: os.homedir() });
    child.once('error', reject);
    child.once('exit', (code) => { if (code) reject(new Error(`FriedLiver ended with ${code}`)); });
    child.once('spawn', () => { child.unref(); setTimeout(resolve, failsMs); });
  });
}

/** Started again by itself at most this often in AGAIN_MS; then the person is told and it stays closed. */
const TIMES = 3;
const AGAIN_MS = 10 * 60_000;
/** After its connection went: this long until it is known whether it ended, was closed, or only loads its window anew. */
const LOOK_MS = 2000;
/** Listening again, it says hello within this long, and whether it knows what was done before. */
const READY_MS = 1500;

class Behind {
  /** `restart()`: starts it, resolves whether it listens; `ended(link)`: 'crashed', 'closed' or null (it still runs). */
  constructor({ restart, ended = whyEnded, say, now = Date.now, lookMs = LOOK_MS, readyMs = READY_MS }) {
    Object.assign(this, { restart, ended, say, now, lookMs, readyMs });
    this.work = []; // what was asked and has not ended, as FriedLiver took it
    this.again = [];
    this.looking = null;
  }

  /** What FriedLiver answers: what is under way. */
  heard(r) {
    if (r.type === 'ready') { this.recovered = !!r.recovered; this.back = true; this.isReady?.(); }
    if (r.type === 'started' && r.text) this.work.push(r.text);
    else if (r.type === 'sent' && r.text && this.work.length) this.work.push(r.text);
    else if (['done', 'stopped', 'error'].includes(r.type) && !r.working) this.work = [];
    this.work = this.work.slice(-5);
  }

  /** The connection to it went, not by her own doing. */
  gone(link) {
    if (this.looking || !link) return;
    this.recovered = this.back = false;
    this.looking = setTimeout(() => { this.looking = null; this.look(link); }, this.lookMs);
    this.looking.unref?.();
  }

  async look(link) {
    const how = this.ended(link);
    if (!how) return; // it still runs: its window was loaded anew, and is found again at the next word
    const work = this.work;
    this.work = [];
    if (how === 'closed') return;
    const at = this.now();
    this.again = this.again.filter((t) => at - t < AGAIN_MS);
    const was = work.length ? ` You had asked: “${short(work[0])}”${work.length > 1 ? ` and ${work.length - 1} more` : ''}. I don’t know how much of it was done, and I did not start it again.` : '';
    if (this.again.length >= TIMES) { this.say(`FriedLiver stopped again. It keeps stopping, so I leave it closed until you ask for something.${was}`, true); return; }
    this.again.push(at);
    const ready = new Promise((done) => { this.isReady = () => done(true); setTimeout(done, this.readyMs).unref?.(); });
    // Words of the person's may have started it already, before this look.
    const ok = await this.restart();
    if (ok && !this.back) await ready;
    this.isReady = null;
    // It wrote down what it did, and says that itself next, with what may have gone through (the editor's journal.ts).
    if (ok && this.recovered) { this.say('FriedLiver stopped unexpectedly. It runs again.', false); return; }
    this.say(ok ? `FriedLiver stopped unexpectedly. It runs again.${was}` : `FriedLiver stopped unexpectedly and did not start again: open it yourself.${was}`, !!was || !ok);
  }

  stop() { clearTimeout(this.looking); this.looking = null; }
}

const short = (s) => (s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s);

function runs(pid) { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } }
/** Closed, it takes its link file away; ended in any other way, that stays behind with nobody there. */
function whyEnded(link, { alive = runs, there = fs.existsSync } = {}) {
  if (alive(link.pid)) return null;
  return link.file && there(link.file) ? 'crashed' : 'closed';
}

module.exports = { places, find, start, whyEnded, Behind, TIMES, AGAIN_MS };
