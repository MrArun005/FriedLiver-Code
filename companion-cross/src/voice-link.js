// The connection to the FriedLiver window voice goes to: the pipe (a socket on Linux) named in its link file in
// ~/.friedliver/companion, opened with that window's token. Lines go out in order; answers come back checked.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const voice = require('./voice');

const DIR = path.join(os.homedir(), '.friedliver', 'companion');
function runs(pid) { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } }

/** The editor window to talk to now, or null when none listens. */
function current(dir = DIR) {
  let texts = [];
  try {
    texts = fs.readdirSync(dir).filter((f) => /^voice-\d+\.json$/.test(f)).slice(0, 20).map((f) => {
      try { const p = path.join(dir, f); return fs.statSync(p).size <= 16_000 ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; }
    });
  } catch { /* no editor has written one */ }
  return voice.pickLink(texts, runs);
}

class VoiceLink {
  constructor(onReply, dir = DIR) {
    this.onReply = onReply;
    this.dir = dir;
    this.socket = null;
    this.link = null;
  }

  /** Connected to the window most recently in front (reconnecting when that changed). Resolves false when none listens. */
  connect() {
    const link = current(this.dir);
    if (!link) { this.close(); return Promise.resolve(false); }
    if (this.socket && !this.socket.destroyed && this.link && this.link.pid === link.pid && this.link.address === link.address) return Promise.resolve(true);
    this.close();
    return new Promise((resolve) => {
      const socket = net.connect(link.address);
      let buffer = '';
      const fail = () => { if (this.socket === socket) this.close(); resolve(false); };
      socket.once('error', fail);
      socket.once('connect', () => {
        socket.off('error', fail);
        socket.on('error', () => { if (this.socket === socket) this.close(); });
        this.socket = socket;
        this.link = link;
        socket.write(voice.wire.hello(link.token));
        resolve(true);
      });
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => {
        buffer += chunk;
        if (buffer.length > 2 * 1024 * 1024) { socket.destroy(); return; } // a call's notes fit in one line
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const l of lines) { const r = voice.parseReply(l.trim()); if (r) this.onReply(r); }
      });
      socket.on('close', () => { if (this.socket === socket) { this.socket = null; this.link = null; } });
    });
  }

  get workspace() { return this.socket && this.link ? this.link.workspace : null; }

  send(text) { if (this.socket && !this.socket.destroyed && text) this.socket.write(text); }

  close() { if (this.socket) { this.socket.destroy(); this.socket = null; this.link = null; } }
}

module.exports = { VoiceLink, current };
