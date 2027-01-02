// The keys for online models, each under the address it is for: encrypted with what the system keeps for this person
// (Windows' data protection, the desktop's keyring on Linux), never in a page, a log or the settings. Where Linux has no
// keyring, a key is kept in memory only, until she quits.
const fs = require('fs');
const path = require('path');

class Keys {
  /** safe: Electron's safeStorage. */
  constructor(file, safe) {
    Object.assign(this, { file, safe, memory: new Map() });
    try { this.saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.saved = {}; }
    if (typeof this.saved !== 'object' || !this.saved) this.saved = {};
  }

  /** Whether keys outlive her here. Electron's "basic_text" is a password everybody knows. */
  get lasting() {
    return this.safe.isEncryptionAvailable() && (process.platform !== 'linux' || this.safe.getSelectedStorageBackend() !== 'basic_text');
  }

  has(url) { return this.memory.has(url) || Object.hasOwn(this.saved, url); }

  get(url) {
    if (this.memory.has(url)) return this.memory.get(url);
    if (!Object.hasOwn(this.saved, url)) return undefined;
    try { return this.safe.decryptString(Buffer.from(this.saved[url], 'base64')); } catch { return undefined; }
  }

  set(url, key) {
    this.memory.delete(url);
    delete this.saved[url];
    if (key && this.lasting) this.saved[url] = this.safe.encryptString(key).toString('base64');
    else if (key) this.memory.set(url, key);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.new`, JSON.stringify(this.saved), { mode: 0o600 });
    fs.renameSync(`${this.file}.new`, this.file);
  }
}

module.exports = { Keys };
