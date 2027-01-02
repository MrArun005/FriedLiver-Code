// Her voice and the guest's: fetched once from the pinned addresses with their SHA-256 (the same files as on the Mac,
// maya.js FILES), then made here on the computer, each piece handed to the loudspeaker as soon as it is whole.
const { EventEmitter } = require('events');
const path = require('path');
const { FILES, COMMIT, present, download } = require('../shared/maya.js');
const { MayaHost } = require('../shared/maya-host.js');

const GUEST = { url: `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${COMMIT}/voices/am_michael.bin`, file: 'am_michael.bin', bytes: 522240, sha256: '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1' };

/** One process, two speakers: each MayaHost sees only what is its own. */
class Child extends EventEmitter {
  constructor(process, who, end) { super(); Object.assign(this, { process, who, end }); }
  postMessage(m) { this.process.postMessage({ who: this.who, ...m }); }
  kill() { this.end(); }
}

class Voices {
  /**
   * dirs: where the files may be already, shipped or another app's (only looked at); dir: her own folder, fetched into.
   * fork(script, args): the process of the voice. fetchImpl: for the download.
   */
  constructor({ dir, dirs = [], fork, fetchImpl }) {
    Object.assign(this, { dir, dirs, fork, fetchImpl });
    this.process = null;
    this.sides = {};
    this.preparing = null;
    this.ready = false;
    this.hosts = Object.fromEntries(['maya', 'guest'].map((who) => [who, new MayaHost({ idleMs: 0, fork: () => this.side(who) })]));
  }

  where() { return [...this.dirs, this.dir].find((d) => d && present(d)); }

  side(who) {
    if (!this.process) {
      const p = (this.process = this.fork(path.join(__dirname, 'voice-worker.js'), [`--dir=${this.where() || this.dir}`, `--guest=${path.join(this.dir, GUEST.file)}`]));
      p.on('message', (m) => {
        if (m?.kind === 'ready') this.warmed?.[m.who]?.(null);
        if (m?.kind === 'error' && m.id == null) this.warmed?.[m.who]?.(m.message);
        this.sides[m?.who]?.emit('message', m);
      });
      p.on('exit', () => {
        if (this.process !== p) return;
        const sides = Object.values(this.sides);
        this.process = null;
        this.sides = {};
        this.ready = false;
        for (const [who, told] of Object.entries(this.warmed ?? {})) told(`${who === 'guest' ? 'the second' : 'my'} voice could not start`);
        for (const s of sides) s.emit('exit');
      });
    }
    return (this.sides[who] = new Child(this.process, who, () => {}));
  }

  /** Fetched (once), loaded and heard to make sound: null, or why not in words. onProgress(percent). */
  prepare(onProgress = () => {}) {
    if (this.ready) return Promise.resolve(null);
    this.preparing ??= (async () => {
      try {
        if (!this.where()) await download(this.dir, { files: FILES, fetchImpl: this.fetchImpl, onProgress: ({ got, total }) => onProgress(Math.floor((got * 100) / total)) });
        const why = await this.warm('maya');
        this.ready = !why;
        return why;
      } catch (err) {
        return plainly(err);
      }
    })().finally(() => { this.preparing = null; });
    return this.preparing;
  }

  /** The guest's too, after hers. */
  async seat() {
    const why = await this.prepare();
    if (why) return why;
    try {
      await download(this.dir, { files: { guest: GUEST }, fetchImpl: this.fetchImpl });
      return await this.warm('guest');
    } catch (err) {
      return plainly(err);
    }
  }

  warm(who) {
    return new Promise((resolve) => {
      this.warmed = { ...this.warmed, [who]: (why) => { delete this.warmed[who]; resolve(why); } };
      this.hosts[who].broken = null;
      this.hosts[who].warm();
    });
  }

  /** The sound of a text, piece by piece; see MayaHost.say. */
  say(who, text, on) { return this.hosts[who].say(text, on); }
  cancel(who) { this.hosts[who].cancel(); }

  /** Its memory given back: loaded again with the next word. */
  rest() {
    const p = this.process;
    for (const h of Object.values(this.hosts)) { h.cancel(); h.child = null; }
    this.process = null;
    this.sides = {};
    this.ready = false;
    try { p?.kill(); } catch { /* gone */ }
  }
}

/** Why a download did not work, for the person. */
function plainly(err) {
  const code = err?.cause?.code || err?.code || '';
  if (/ENOTFOUND|EAI_AGAIN|ECONN|ENETUNREACH|ETIMEDOUT|UND_ERR/.test(code)) return 'there is no internet connection';
  if (code === 'ENOSPC') return 'the disk is full';
  if (code === 'EACCES' || code === 'EPERM') return `I may not write to ${path.dirname(err.path || '') || 'my folder'}`;
  return String(err?.message || err);
}

module.exports = { Voices, GUEST, plainly };
