// Open at Login on Linux. Electron's app.setLoginItemSettings works on macOS and Windows only (Electron's docs list
// those two), so here the Companion writes the freedesktop.org autostart entry itself: a .desktop file in
// $XDG_CONFIG_HOME/autostart (~/.config/autostart when unset), which desktops that follow the XDG Autostart
// specification start at login. Turned off, the file is removed. Only the file this module wrote is ever removed.
// What it starts: the AppImage ($APPIMAGE, the file the person runs; the mounted copy's path changes each run) or,
// installed from the .deb, the app's own executable. Pure parts are checked by test/autostart-linux.js.
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE_NAME = 'friedliver-companion.desktop';
/** A line of ours in the file, so a file someone else wrote under the same name is never removed. */
const MARK = 'X-FriedLiver-Companion=true';

/** The autostart folder: $XDG_CONFIG_HOME/autostart when it is an absolute path, else ~/.config/autostart. */
function autostartDir(env = process.env, home = os.homedir()) {
  const xdg = env.XDG_CONFIG_HOME;
  const base = xdg && path.posix.isAbsolute(xdg) ? xdg : path.posix.join(home, '.config');
  return path.posix.join(base, 'autostart');
}

/** What the entry starts: the AppImage when it runs as one, else the executable. Null when neither is an absolute path. */
function launchPath(env = process.env, execPath = process.execPath) {
  if (env.APPIMAGE && path.posix.isAbsolute(env.APPIMAGE)) return env.APPIMAGE;
  return execPath && path.posix.isAbsolute(execPath) ? execPath : null;
}

/**
 * An Exec value per the Desktop Entry specification: the path in double quotes (spaces and most other characters are
 * then taken as they are), with % doubled (a lone % starts a field code). A path with ", `, $ or \ would need two
 * layers of escaping (the quoting rule and, before it, the string value's own), so such a path, or one with a line
 * break, is not written: null.
 */
function execQuoted(file) {
  if (typeof file !== 'string' || !file || /[\r\n"`$\\]/.test(file)) return null;
  return `"${file.replace(/%/g, '%%')}"`;
}

/** The .desktop file's text, or null when the path cannot be written in it. */
function desktopEntry(file) {
  const exec = execQuoted(file);
  if (!exec) return null;
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Companion',
    'Comment=FriedLiver Companion',
    `Exec=${exec}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    MARK,
    '',
  ].join('\n');
}

/**
 * Turns Open at Login on or off. Returns { ok: true } or { ok: false, why }.
 * deps: { fs, env, home, execPath } (stand-ins in the tests).
 */
function setOpenAtLogin(on, { fsImpl = fs, env = process.env, home = os.homedir(), execPath = process.execPath } = {}) {
  const dir = autostartDir(env, home);
  const file = path.posix.join(dir, FILE_NAME);
  try {
    if (!on) {
      let text = null;
      try { text = fsImpl.readFileSync(file, 'utf8'); } catch { return { ok: true }; } // nothing there
      if (!String(text).includes(MARK)) return { ok: false, why: `${file} was not written by the Companion; it is left as it is.` };
      fsImpl.unlinkSync(file);
      return { ok: true };
    }
    const entry = desktopEntry(launchPath(env, execPath));
    if (!entry) return { ok: false, why: "I couldn't tell where the Companion is installed." };
    fsImpl.mkdirSync(dir, { recursive: true });
    fsImpl.writeFileSync(file, entry, { mode: 0o644 });
    return { ok: true };
  } catch (err) {
    return { ok: false, why: `I couldn't change ${file}: ${String((err && err.message) || err).slice(0, 160)}` };
  }
}

/** Whether our entry is there (the menu's tick follows the file, so a file removed by hand shows as off). */
function isOpenAtLogin({ fsImpl = fs, env = process.env, home = os.homedir() } = {}) {
  try { return String(fsImpl.readFileSync(path.posix.join(autostartDir(env, home), FILE_NAME), 'utf8')).includes(MARK); } catch { return false; }
}

module.exports = { FILE_NAME, MARK, autostartDir, launchPath, execQuoted, desktopEntry, setOpenAtLogin, isOpenAtLogin };
