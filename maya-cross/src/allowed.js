// What she needs from the system before she can use other apps. macOS has two switches for it; Windows has none and
// lets her; on Linux it is a few small programs of the distribution (native/linux/friedliver-linux.py says which) and, for
// pictures and clicks, a session that is not Wayland.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

/** Each program, and the Debian package it comes in. */
const PROGRAMS = { xdotool: 'xdotool', xprop: 'x11-utils', xwininfo: 'x11-utils', xrandr: 'x11-xserver-utils', wmctrl: 'wmctrl', import: 'imagemagick', xinput: 'xinput', xclip: 'xclip', 'xdg-open': 'xdg-utils', 'notify-send': 'libnotify-bin' };
const CONTROLS = ['python3-gi', 'python3-gi-cairo', 'gir1.2-atspi-2.0', 'gir1.2-gtk-3.0', 'at-spi2-core'];
const OTHERS = { dnf: 'xdotool xprop xwininfo xrandr wmctrl ImageMagick xinput xclip xdg-utils libnotify python3-gobject gtk3 at-spi2-core', pacman: 'xdotool xorg-xprop xorg-xwininfo xorg-xrandr wmctrl imagemagick xorg-xinput xclip xdg-utils libnotify python-gobject python-cairo gtk3 at-spi2-core', zypper: 'xdotool xprop xwininfo xrandr wmctrl ImageMagick xinput xclip xdg-utils libnotify-tools python3-gobject python3-gobject-cairo typelib-1_0-Gtk-3_0 at-spi2-core' };

const on = (name) => ['/usr/bin', '/bin', '/usr/local/bin'].some((d) => { try { fs.accessSync(path.join(d, name), fs.constants.X_OK); return true; } catch { return false; } });
const run = (file, args, ms) => new Promise((resolve) => execFile(file, args, { timeout: ms }, (err) => resolve(!err)));

/** Her helper takes whichever Python of the system can read other apps' controls and draw her pointer; so does this. */
async function anyPython() {
  const all = ['python3', ...fs.readdirSync('/usr/bin').filter((f) => /^python3\.\d+$/.test(f)).reverse()];
  for (const p of all) if (await run(`/usr/bin/${p}`, ['-I', '-c', 'import gi; gi.require_version("Atspi", "2.0"); gi.require_version("Gtk", "3.0"); gi.require_foreign("cairo"); from gi.repository import Atspi'], 10_000)) return true;
  return false;
}

/** { uses, sees, how? }: how, the line for a terminal where she cannot install by herself. */
async function look({ platform = process.platform, env = process.env, has = on, controls = anyPython } = {}) {
  if (platform !== 'linux') return { uses: true, sees: true, missing: [] };
  const wayland = env.XDG_SESSION_TYPE === 'wayland' || (!!env.WAYLAND_DISPLAY && env.XDG_SESSION_TYPE !== 'x11');
  const missing = [...new Set(Object.entries(PROGRAMS).filter(([p]) => !has(p)).map(([, pkg]) => pkg))];
  if (!(await controls())) missing.push(...CONTROLS);
  const manager = ['apt-get', 'dnf', 'pacman', 'zypper'].find(has);
  const how = !missing.length ? '' : manager === 'apt-get' ? `sudo apt-get install ${missing.join(' ')}` : manager ? `sudo ${manager} ${manager === 'pacman' ? '-S' : 'install'} ${OTHERS[manager]}` : `Install: ${missing.join(', ')}`;
  return { uses: !missing.length, sees: !missing.length && !wayland, missing, ...(how ? { how } : {}), ...(wayland ? { wayland } : {}), ...(manager === 'apt-get' && has('pkexec') ? { can: true } : {}) };
}

/** The distribution's own installer, behind its own password window. */
const install = (missing) => run('/usr/bin/pkexec', ['/usr/bin/apt-get', 'install', '-y', ...missing.filter((p) => /^[a-z0-9][a-z0-9.+-]+$/.test(p))], 10 * 60_000);

module.exports = { look, install };
