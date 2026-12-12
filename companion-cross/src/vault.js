// The password vault: entries you add yourself, each password encrypted by the OS (Keychain on macOS,
// DPAPI on Windows, libsecret/kwallet on Linux) through Electron's safeStorage. Nothing is ever read out
// of a browser; the app only holds what you put in it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Vault {
  constructor(file, safeStorage) {
    this.file = file;
    this.safe = safeStorage;
    this.entries = this._load();
  }

  _load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.entries, null, 2), { mode: 0o600 });
  }

  available() {
    return this.safe.isEncryptionAvailable();
  }

  // What the UI sees: never the password, only where it belongs and who it is for.
  list() {
    return this.entries.map(({ id, site, username }) => ({ id, site, username }));
  }

  // The entries whose site matches a page's host, best first (an exact host before a parent domain).
  matches(host) {
    host = (host || '').toLowerCase().replace(/^www\./, '');
    if (!host) return [];
    return this.list()
      .map((e) => ({ e, h: siteHost(e.site) }))
      .filter(({ h }) => h && (host === h || host.endsWith('.' + h) || h.endsWith('.' + host)))
      .sort((a, b) => (a.h === host ? -1 : 1) - (b.h === host ? -1 : 1) || b.h.length - a.h.length)
      .map(({ e }) => e);
  }

  add({ site, username, password }) {
    if (!this.available()) throw new Error('This computer has no secure store available for passwords.');
    if (!site || !username || !password) throw new Error('A site, a username and a password are all needed.');
    const enc = this.safe.encryptString(password).toString('base64');
    const existing = this.entries.find((e) => siteHost(e.site) === siteHost(site) && e.username === username);
    if (existing) {
      existing.site = site;
      existing.enc = enc;
    } else {
      this.entries.push({ id: crypto.randomUUID(), site, username, enc });
    }
    this._save();
  }

  // The decrypted password for one entry — only ever to put it on the clipboard, never shown or logged.
  password(id) {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return null;
    return this.safe.decryptString(Buffer.from(entry.enc, 'base64'));
  }

  remove(id) {
    this.entries = this.entries.filter((e) => e.id !== id);
    this._save();
  }
}

// The host a stored site belongs to: "https://mail.google.com/x" or "google.com" -> "mail.google.com".
function siteHost(site) {
  if (!site) return '';
  try {
    return new URL(site.includes('://') ? site : 'https://' + site).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return site.toLowerCase().replace(/^www\./, '').split('/')[0];
  }
}

module.exports = { Vault, siteHost };
