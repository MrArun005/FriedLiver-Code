// The one sound window: a page of the app's own that is never shown, with the microphone and the loudspeaker (sound.html).
// Both are in it, so that Chromium's echo cancelling knows what she says. Events: 'heard' (who, clean, raw) 16 kHz mono
// 16-bit, 'lost', and what play() and system() come to.
const { EventEmitter } = require('events');
const path = require('path');

const PARTITION = 'maya-sound';
const OPEN_MS = 15_000;

class Sound extends EventEmitter {
  constructor(electron = require('electron')) {
    super();
    this.electron = electron;
    this.win = null;
    this.loading = null;
    this.opening = null; // { id, resolve, timer }
    this.ids = 0;
    this.mine = (e) => !!this.win && !this.win.isDestroyed() && e.sender === this.win.webContents;
    this.onTell = (e, m) => { if (this.mine(e) && m && typeof m === 'object') this.told(m); };
    this.onHeard = (e, who, clean, raw) => {
      if (this.mine(e) && clean instanceof Int16Array) this.emit('heard', who === 'guest' ? 'guest' : 'mic', bytes(clean), raw instanceof Int16Array ? bytes(raw) : null);
    };
    electron.ipcMain.on('maya-sound', this.onTell);
    electron.ipcMain.on('maya-heard', this.onHeard);
    const ses = electron.session.fromPartition(PARTITION);
    ses.setPermissionRequestHandler((wc, permission, done, details) => {
      const types = details?.mediaTypes ?? [];
      done(!!this.win && wc === this.win.webContents && permission === 'media' && types.length > 0 && types.every((t) => t === 'audio'));
    });
    ses.setPermissionCheckHandler((wc, permission) => !!this.win && !this.win.isDestroyed() && wc === this.win.webContents && permission === 'media');
  }

  load() {
    if (this.loading) return this.loading;
    const win = (this.win = new this.electron.BrowserWindow({
      show: false, width: 1, height: 1, frame: false, skipTaskbar: true, focusable: false, title: "Maya's sound",
      webPreferences: { preload: path.join(__dirname, 'preload-sound.js'), partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // A crashed page is as good as closed: it is made anew with the next use.
    win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
    win.on('closed', () => {
      if (this.win !== win) return;
      this.win = null;
      this.loading = null;
      this.settle({ name: 'Error', message: 'the sound window closed' });
      this.emit('lost');
    });
    this.loading = Promise.all([win.loadFile(path.join(__dirname, 'sound.html')), new Promise((r) => this.once('loaded', r))]);
    return this.loading;
  }

  send(m) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('maya-sound', m); }

  settle(answer) {
    const o = this.opening;
    this.opening = null;
    if (!o) return;
    clearTimeout(o.timer);
    o.resolve(answer);
  }

  told(m) {
    if (m.kind === 'loaded') this.emit('loaded');
    else if (m.kind === 'open' || m.kind === 'error') { if (this.opening?.id === m.id) this.settle(m.kind === 'open' ? null : { name: m.name, message: m.message }); }
    else if (m.kind === 'lost') this.emit('lost');
    else if (['played', 'playing', 'dumb'].includes(m.kind)) this.emit(m.kind, m);
  }

  /** The microphone on: null when it is, else { name, message } as the browser says it. */
  async open() {
    await this.load();
    this.settle({ name: 'AbortError', message: 'opened again' });
    const id = ++this.ids;
    return new Promise((resolve) => {
      this.opening = { id, resolve, timer: setTimeout(() => this.settle({ name: 'TimeoutError', message: 'no answer from the microphone' }), OPEN_MS) };
      this.send({ kind: 'open', id });
    });
  }
  close() { this.settle({ name: 'AbortError', message: 'closed' }); this.send({ kind: 'close' }); }
  /** Whose sound she hears from now on: 'mic', 'guest' or 'nobody'. */
  from(from) { this.send({ kind: 'from', from }); }
  async play(piece) { await this.load(); this.send({ kind: 'play', ...piece }); }
  async system(id, text) { await this.load(); this.send({ kind: 'system', id, text }); }
  /** Her sound stops where it is, and goes on from there. */
  hold(on) { this.send({ kind: 'hold', on }); }
  silence(who) { this.send({ kind: 'silence', who }); }

  dispose() {
    this.electron.ipcMain.removeListener('maya-sound', this.onTell);
    this.electron.ipcMain.removeListener('maya-heard', this.onHeard);
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
    this.settle({ name: 'AbortError', message: 'closed' });
  }
}

const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

module.exports = { PARTITION, Sound };
