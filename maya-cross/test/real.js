// Hands for the live checks: her app started and looked into through its own inspector, and a real mouse and keyboard
// (xdotool under X11, Windows' own input through user32), so what is checked is what a person does.
const { execFileSync, spawn } = require('node:child_process');
const net = require('node:net');
const { setTimeout: wait } = require('node:timers/promises');

const LINUX = process.platform === 'linux';
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

let user;
function win32() {
  if (user) return user;
  const lib = require('koffi').load('user32.dll');
  user = {
    at: lib.func('bool __stdcall SetCursorPos(int x, int y)'),
    mouse: lib.func('void __stdcall mouse_event(uint32_t flags, uint32_t x, uint32_t y, uint32_t data, uintptr_t extra)'),
    key: lib.func('void __stdcall keybd_event(uint8_t key, uint8_t scan, uint32_t flags, uintptr_t extra)'),
    code: lib.func('int16_t __stdcall VkKeyScanW(uint16_t c)'),
  };
  return user;
}
const xdo = (...args) => execFileSync('xdotool', args.map(String));
const VK = { ctrl: 0x11, alt: 0x12, shift: 0x10, space: 0x20, Return: 0x0d, Escape: 0x1b };

const hands = {
  async move(x, y) {
    if (LINUX) xdo('mousemove', x, y);
    else {
      // As a hand does: on the way there too, for what follows the pointer.
      win32().at(x - 2, y - 1);
      win32().mouse(1, 1, 0, 0, 0);
      await wait(30);
      win32().at(x, y);
      win32().mouse(1, 0, 0, 0, 0);
    }
    await wait(120);
  },
  async down(right) { LINUX ? xdo('mousedown', right ? 3 : 1) : win32().mouse(right ? 8 : 2, 0, 0, 0, 0); await wait(40); },
  async up(right) { LINUX ? xdo('mouseup', right ? 3 : 1) : win32().mouse(right ? 16 : 4, 0, 0, 0, 0); await wait(150); },
  async click(x, y, right) { await hands.move(x, y); await hands.down(right); await hands.up(right); },
  /** 'ctrl+alt+space', 'Return' */
  async press(keys) {
    if (LINUX) xdo('key', '--clearmodifiers', keys);
    else {
      const all = keys.split('+').map((k) => VK[k]);
      for (const k of all) { win32().key(k, 0, 0, 0); await wait(20); }
      for (const k of all.reverse()) { win32().key(k, 0, 2, 0); await wait(20); }
    }
    await wait(200);
  },
  async type(text) {
    if (LINUX) xdo('type', '--delay', 15, text);
    else for (const c of text) {
      const code = win32().code(c.charCodeAt(0)), key = code & 255, shift = code & 256;
      if (shift) win32().key(VK.shift, 0, 0, 0);
      win32().key(key, 0, 0, 0);
      win32().key(key, 0, 2, 0);
      if (shift) win32().key(VK.shift, 0, 2, 0);
      await wait(15);
    }
    await wait(150);
  },
};

/** Her app, running: `main(fn, …args)` runs fn(electron, …args) inside it, `page(name, fn, …args)` in the page of that file. */
async function launch(command, args, env) {
  const port = await freePort();
  const child = spawn(command, [...args, `--inspect=127.0.0.1:${port}`], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { said += d; });
  const app = { child, get said() { return said; } };
  let socket;
  for (const end = Date.now() + 30_000; !socket; await wait(200)) {
    if (child.exitCode !== null || Date.now() > end) throw new Error(`her app did not start (${child.exitCode})\n${said}`);
    const url = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l[0]?.webSocketDebuggerUrl).catch(() => undefined);
    if (url) socket = new WebSocket(url);
  }
  if (socket.readyState !== 1) await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('no inspector')); });
  const waiting = new Map();
  let n = 0;
  socket.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  socket.onclose = () => { for (const done of waiting.values()) done({ error: { message: 'her app is gone' } }); waiting.clear(); };
  const call = (method, params) => new Promise((r) => {
    if (socket.readyState !== 1) return r({ error: { message: 'her app is gone' } });
    waiting.set(++n, r);
    socket.send(JSON.stringify({ id: n, method, params }));
  });
  app.main = async (fn, ...more) => {
    const r = await call('Runtime.evaluate', { expression: `(${fn})(process.getBuiltinModule('module').createRequire(process.execPath)('electron'), ...${JSON.stringify(more)})`, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true });
    const bad = r.error?.message ?? r.result?.exceptionDetails?.exception?.description;
    if (bad) throw new Error(`${bad}\n  in ${fn}`);
    return r.result.result.value;
  };
  // Her type box on Linux is the button's page in a small window of its own: 'type:orb.html'.
  // Electron makes itself ready first: until then there is nothing to ask.
  for (const end = Date.now() + 20_000; ; await wait(200)) {
    try { if (await app.main((e) => e.app.isReady())) break; } catch (err) { if (Date.now() > end) throw err; }
  }
  const IN = (electron, name, alone) => electron.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith(name) && (w.getBounds().width < 260) === alone);
  const which = (name) => [name.replace('type:', ''), name.startsWith('type:')];
  app.page = (name, fn, ...more) => app.main(`async (electron, name, alone, code) => (${IN})(electron, name, alone)?.webContents.executeJavaScript(code, true)`, ...which(name), `(${fn})(...${JSON.stringify(more)})`);
  app.window = (name) => app.main(`(electron, name, alone) => { const w = (${IN})(electron, name, alone); return w && { ...w.getBounds(), shown: w.isVisible(), focused: w.isFocused() }; }`, ...which(name));
  /** The middle of what `find` names in that page, on the screen. */
  app.spot = async (name, find) => {
    const at = await app.page(name, (q) => {
      const named = (e) => (e.innerText || e.getAttribute('aria-label') || '').trim().startsWith(q.text) || e.title === q.text || (e.getAttribute('aria-label') ?? '').startsWith(q.text);
      const r = [...document.querySelectorAll(q.css ?? 'button')].filter((e) => !e.closest('[hidden]') && (!q.text || named(e)))[0]?.getBoundingClientRect();
      return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, typeof find === 'string' ? { text: find } : find);
    if (!at) throw new Error(`nothing like ${JSON.stringify(find)} in ${name}: ${await app.text(name)}`);
    const w = await app.window(name);
    const scale = LINUX ? 1 : await app.main((e) => e.screen.getPrimaryDisplay().scaleFactor);
    return [Math.round((w.x + at.x) * scale), Math.round((w.y + at.y) * scale)];
  };
  app.click = async (name, find, right) => hands.click(...await app.spot(name, find), right);
  app.text = (name) => app.page(name, () => document.body.innerText).then((t) => t ?? '');
  app.until = async (what, is, ms = 15_000) => {
    let last;
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if ((last = await is())) return last;
    throw new Error(`not in time: ${what}\nher button: ${await app.text('orb.html').catch(String)}\nher window: ${await app.text('window.html').catch(String)}\n${said.slice(-1500)}`);
  };
  /** Node does not end while somebody looks into it. */
  app.letGo = () => socket.close();
  app.ended = () => (child.exitCode !== null || child.signalCode ? Promise.resolve() : new Promise((r) => child.once('exit', r)));
  return app;
}

module.exports = { launch, hands, wait, LINUX };
