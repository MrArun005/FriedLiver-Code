// The Voice ⇄ Typing shortcut, per platform, and the choices the menu offers (Settings › Switch Voice ⇄ Typing).
// Windows keeps Ctrl+Alt+T (voice.SWITCH_SHORTCUT), as before. Linux cannot: Ctrl+Alt+T opens a terminal on Ubuntu's
// desktop (and, by our memory, on Xfce, Cinnamon and Kubuntu too: unverified), so there the default is Ctrl+Alt+Y. Ctrl+Alt+Y is not in
// the default bindings we know of for GNOME (Ctrl+Alt+T terminal, Ctrl+Alt+Delete log out, Ctrl+Alt+L lock on Ubuntu,
// Ctrl+Alt+Tab, Ctrl+Alt+arrows), KDE Plasma (Ctrl+Alt+L lock, Ctrl+Alt+Esc kill a window, Ctrl+Alt+A, Ctrl+Alt+K, the
// clipboard's Ctrl+Alt+V and Ctrl+Alt+R) or Xfce (Ctrl+Alt+D, Ctrl+Alt+L, Ctrl+Alt+Esc, Ctrl+Alt+Delete); that list is
// from memory of those desktops' shortcut settings, not checked on each one (unverified). Whatever the default, a
// shortcut another app holds fails to register and the Companion says so (main.js registerSwitchShortcut).
const voice = require('./voice');

const LINUX_DEFAULT = 'Control+Alt+Y';
/** The default on each platform: Windows' Ctrl+Alt+T, Linux's Ctrl+Alt+Y. */
function defaultFor(platform = process.platform) {
  return platform === 'linux' ? LINUX_DEFAULT : voice.SWITCH_SHORTCUT;
}
/** The menu's choices: the default first, then two others with no default desktop binding we know of. */
function choices(platform = process.platform) {
  return platform === 'linux' ? [LINUX_DEFAULT, 'Control+Alt+U', 'Control+Shift+Y'] : [voice.SWITCH_SHORTCUT, LINUX_DEFAULT, 'Control+Alt+U'];
}
/** The saved choice: '' when off, one of the offered ones, else the platform's default (also for Ctrl+Alt+T saved on Linux). */
function switchShortcut(saved, platform = process.platform) {
  if (saved === '' || saved === 'off') return '';
  return choices(platform).includes(saved) ? saved : defaultFor(platform);
}

module.exports = { LINUX_DEFAULT, defaultFor, choices, switchShortcut };
