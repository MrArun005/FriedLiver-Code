// Blur behind Maya's orb on Linux, where the desktop can do it: KDE Plasma's window manager (KWin) under X11 blurs
// what is behind a window that carries the _KDE_NET_WM_BLUR_BEHIND_REGION property, which xprop sets (argv, no
// shell). Anywhere else (Wayland, GNOME, no xprop, Windows) nothing is done and the orb stays as it was.
// Pure but for apply() (the platform, the environment and the runner are passed in): test/run.js checks it.
// What it looks like on a real KDE desktop is not checked here.
const fs = require('fs');
const path = require('path');

const PROPERTY = '_KDE_NET_WM_BLUR_BEHIND_REGION';

/** An X11 session: said by XDG_SESSION_TYPE, or, when it says nothing, a DISPLAY and no WAYLAND_DISPLAY. */
function isX11(env = process.env) {
  const t = String(env.XDG_SESSION_TYPE || '').toLowerCase();
  if (t) return t === 'x11';
  return !!env.DISPLAY && !env.WAYLAND_DISPLAY;
}

/** KDE Plasma (whose window manager is KWin): XDG_CURRENT_DESKTOP lists KDE, or KDE_FULL_SESSION is true. */
function isKde(env = process.env) {
  const desktops = String(env.XDG_CURRENT_DESKTOP || '').split(':').map((d) => d.trim().toUpperCase());
  return desktops.includes('KDE') || String(env.KDE_FULL_SESSION || '').toLowerCase() === 'true';
}

/** xprop on the PATH, runnable. */
function findXprop(env = process.env, exists = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } }) {
  for (const dir of String(env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, 'xprop');
    if (exists(p)) return p;
  }
  return null;
}

/** Whether the blur is asked for: Linux, X11, KDE, and xprop there. */
function applies({ platform = process.platform, env = process.env, xprop = null } = {}) {
  return platform === 'linux' && isX11(env) && isKde(env) && !!xprop;
}

/**
 * The X11 window id in getNativeWindowHandle()'s buffer (an unsigned long, little-endian; X11's ids fit in 32 bits),
 * or null for anything else.
 */
function windowId(handle) {
  if (!Buffer.isBuffer(handle) || handle.length < 4) return null;
  const id = handle.readUInt32LE(0);
  return id > 0 ? id : null;
}

/** xprop's arguments: set the blur-behind region on that window (0: the whole window). */
function argv(id) {
  return ['-id', String(id), '-f', PROPERTY, '32c', '-set', PROPERTY, '0'];
}

/**
 * Sets the blur on `win` (an Electron BrowserWindow) when it applies; does nothing otherwise. run(file, args, opts, cb)
 * is child_process.execFile (no shell). Returns the argv it ran, or null.
 */
function apply(win, { platform = process.platform, env = process.env, xprop = undefined, run = require('child_process').execFile, onError = () => {} } = {}) {
  const bin = xprop === undefined ? (platform === 'linux' ? findXprop(env) : null) : xprop;
  if (!applies({ platform, env, xprop: bin })) return null;
  const id = windowId(win && typeof win.getNativeWindowHandle === 'function' ? win.getNativeWindowHandle() : null);
  if (!id) return null;
  const args = argv(id);
  run(bin, args, { timeout: 3000 }, (err) => { if (err) onError(err); });
  return args;
}

module.exports = { PROPERTY, isX11, isKde, findXprop, applies, windowId, argv, apply };
