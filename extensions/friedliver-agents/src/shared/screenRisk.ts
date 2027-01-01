// What acting outside one app's window risks (docs/ACTION-COVERAGE.md): the whole screen, the shell, settings,
// a drop into another app, and words read from the screen by OCR. Pure, so the host and the tests agree.
import { controlRisk, questionRisk, worse, type UiRisk } from './appControlMode';

/**
 * The shell's own processes, reachable by name with system_ui_read/act although they are not apps with a Dock icon or
 * a main window: the Dock, the menu bar extras, Notification Center, Spotlight; the taskbar, the tray, toasts, Start.
 */
export const SHELL_APPS: Readonly<Record<'mac' | 'win', Record<string, string>>> = {
  mac: {
    dock: 'com.apple.dock',
    notificationcenter: 'com.apple.notificationcenterui',
    controlcenter: 'com.apple.controlcenter',
    systemuiserver: 'com.apple.systemuiserver',
    spotlight: 'com.apple.Spotlight',
    windowmanager: 'com.apple.WindowManager',
  },
  win: {
    explorer: 'explorer',
    shellexperiencehost: 'ShellExperienceHost',
    startmenuexperiencehost: 'StartMenuExperienceHost',
    searchhost: 'SearchHost',
    searchapp: 'SearchApp',
    shellhost: 'ShellHost',
    // "Select an app to open this file": Windows' own question, a process of its own.
    openwith: 'OpenWith',
  },
};
export const shellKey = (name: string): string => name.replace(/\.(app|exe)$/i, '').replace(/\s+/g, '').toLowerCase();

/**
 * Processes that draw the OS's own security and permission prompts: a point over them is refused, whatever the mode.
 * macOS: the admin password and Touch ID sheets, "allow this app to control your computer", the login window. Windows:
 * UAC (on its secure desktop no program reaches anyway), the credential prompt, the lock and sign-in screens.
 */
export const OS_PROMPTS: ReadonlySet<string> = new Set(
  ['securityagent', 'coreautha', 'coreauthui', 'usernotificationcenter', 'universalaccessauthwarn', 'loginwindow', 'screensaverengine', 'localauthenticationremoteservice', 'consent', 'credentialuibroker', 'logonui', 'lockapp', 'credui'].map(shellKey),
);
export const isOsPrompt = (name: string): boolean => OS_PROMPTS.has(shellKey(name));

/**
 * The settings apps themselves (System Settings, Windows' Settings). Inside them, app control is ordinary, per the mode
 * (owner's decision, delegated, 2026-12-15): appearance, sound, display and wallpaper go as in any app; security
 * settings (below) are caution in every mode. Opening or focusing one is still asked every time (system.ts).
 */
export const isSettingsApp = (name: string): boolean => /^(system ?settings|system ?preferences|settings|systemsettings)$/i.test(name.replace(/\.(app|exe)$/i, '').trim());

/** Apps that change the computer's settings, including the quick toggles in the shell. */
const SETTINGS_APPS = /^(system ?settings|system ?preferences|settings|systemsettings|control ?panel|control|control ?cent(er|re)|shellexperiencehost|shellhost|windows ?security|securityhealthui|sechealthui)$/i;

/**
 * Settings that change who can get in or what is protected: firewall, disk encryption, accounts, privacy and
 * permissions, sharing and remote access, sign-in, security software. Caution in every mode (the owner's rule: "for
 * money or caution ask"). Appearance, sound, brightness and the like are not: in System Settings they are asked
 * every time anyway (rule 2: an app that changes settings), in Control Center and Quick Settings they go as any toggle.
 */
const SECURITY_SETTING =
  /\b(fire ?wall|file ?vault|bit ?locker|device encryption|encrypt\w*|users?( (&|and) groups| accounts?)?|accounts?|family|privacy|permissions?|location services|screen recording|full disk access|accessibility|input monitoring|automation|developer mode|sharing|file sharing|screen sharing|remote (login|management|desktop|access|apple events)|internet sharing|network discovery|media sharing|gatekeeper|lockdown mode|touch ?id|face ?id|passwords?|passkeys?|login (options|items|password)|sign-in options|windows hello|automatic login|security|defender|virus|threat|smartscreen|core isolation|user account control|uac|vpn|proxy|certificates?|profiles?|device management|mdm|find my|activation lock|admin\w*|software update|windows update|updates?|network|firewall|sharing)\b/i;

/** What changing a setting risks: caution when it is about security, else none. Only in apps that change settings. */
export function settingsRisk(app: string, words: string): 'caution' | 'none' {
  return SETTINGS_APPS.test(app.replace(/\.(app|exe)$/i, '').trim()) && SECURITY_SETTING.test(words) ? 'caution' : 'none';
}

/** A drop target that sends or uploads what is dropped on it: an attachment area, an upload box, a share sheet. */
const DROP_SENDS = /\b(upload\w*|attach\w*|drop (files?|here|to)|send|share|post|import|add (files?|photos?|attachments?)|compose|message|reply)\b/i;

/**
 * Dragging from one app into another can attach or upload what is dragged (a file into an email, an image onto a
 * page): caution when the target's words say it sends or uploads, when it is a mail app and nothing says what it is, and for
 * a browser always: the site has the file the moment it is dropped, whatever the page calls the spot. The second check cannot
 * see what a file is, so it cannot ground it. Within one app, the words of both ends as for any control.
 */
export function dropRisk(fromApp: string, toApp: string, toWords: string, toIsBrowser: boolean): UiRisk {
  const words = controlRisk(toWords);
  if (shellKey(fromApp) === shellKey(toApp)) return words;
  const mail = /^(mail|outlook|olk|thunderbird|spark|airmail|hey|superhuman|mimestream|hxoutlook)$/i.test(toApp.replace(/\.(app|exe)$/i, '').trim());
  if (DROP_SENDS.test(toWords) || toIsBrowser || (mail && !toWords.trim())) return worse('caution', words);
  return words;
}

/** One line of text read from a window by OCR, in that window's screenshot pixels. */
export interface OcrLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its text was longer than is kept. */
  cut?: true;
}

/**
 * The words OCR read at a point (the lines whose box holds it, a few pixels of slack): what a canvas-drawn control
 * says, for its risk ("Pay £20").
 */
export function ocrWordsAt(lines: readonly OcrLine[], x: number, y: number, slack = 6): string {
  const hit = lines.filter((l) => x >= l.x - slack && x <= l.x + l.width + slack && y >= l.y - slack && y <= l.y + l.height + slack);
  return hit.map((l) => l.text).join(' ').slice(0, 300);
}

/** The risk of what OCR read at a point: its own words, or what they ask (a canvas "Delete forever?"). */
export const ocrRisk = (words: string): UiRisk => (words ? worse(controlRisk(words), questionRisk(words)) : 'none');

/** The OCR lines as an agent reads them: one a line, with the point at its centre to click. */
export function ocrOutline(app: string, lines: readonly OcrLine[], width: number, height: number): string {
  const out = [`${app} — text read from its window by OCR (${width} × ${height} pixels, as its system_screenshot_window PNG; click a line at its centre with system_ui_point).`];
  if (!lines.length) out.push('(No text was found.)');
  for (const l of lines.slice(0, 300)) out.push(`ocr ${JSON.stringify(l.text)} at (${Math.round(l.x + l.width / 2)}, ${Math.round(l.y + l.height / 2)}) box ${l.x},${l.y} ${l.width}×${l.height}`);
  return out.join('\n');
}

/**
 * The search shortcuts (owner's decision, delegated, 2026-12-15): cmd+space (Spotlight) on the Mac, the Windows key
 * and Win+S (Start search) on Windows. They only open search: no risk of their own; what is typed and opened after is
 * checked as usual. Sent to the system (not to one app), so they are their own small path, never a modifier for others.
 */
export type SearchKeys = 'cmd+space' | 'win' | 'win+s';
export function searchKeys(text: string): SearchKeys | undefined {
  const k = text.toLowerCase().replace(/\s+/g, '').replace(/command|⌘/g, 'cmd').replace(/windows/g, 'win');
  return k === 'cmd+space' || k === 'win' || k === 'win+s' ? k : undefined;
}

/**
 * The system's own shortcuts besides search (owner, 2026-12-16: "every option the OS gives"), sent to the system as a
 * person's keyboard would (not to one app). On Windows, the Windows key as a modifier for a fixed list: snapping
 * (Win+arrows), Task View and virtual desktops, the desktop, File Explorer, Settings, Quick Settings, the notification
 * centre, a screen snip, the taskbar's apps. Win+L locks the computer: caution. Never the clipboard history (Win+V) or
 * the Run box (Win+R, which runs any command); anything not listed is refused. On the Mac, Mission Control's keys (the
 * keyboard's way to do what a trackpad swipe does): Mission Control (⌃↑), the app's windows (⌃↓), the Space to the left
 * or right (⌃← ⌃→).
 */
export interface SystemKeys {
  /** The combination as written: "win+left", "ctrl+up". */
  combo: string;
  /** What the card says it does. */
  words: string;
  risk: 'none' | 'caution';
  /** Windows: the virtual key pressed with the Windows key, and the other modifiers held (VK_CONTROL, VK_SHIFT, VK_MENU). */
  win?: { vk: number; mods: number[]; extended: boolean };
  /** Mac: the helper's fixed hotkey name (friedliver-screen hotkey). */
  mac?: 'mission_control' | 'app_windows' | 'space_left' | 'space_right' | MediaKey;
  /** How often it is pressed (once when left out). */
  times?: number;
}

const WIN_VK: Record<string, number> = { up: 0x26, down: 0x28, left: 0x25, right: 0x27, home: 0x24, tab: 0x09, ...Object.fromEntries('abcdefghijklmnopqrstuvwxyz0123456789'.split('').map((c) => [c, c.toUpperCase().charCodeAt(0)])) };
/** What each listed Windows-key combination does, as the card says it. */
const WIN_COMBOS: Record<string, { words: string; risk?: 'caution' }> = {
  'win+up': { words: 'maximise the window in front (Win+Up)' },
  'win+down': { words: 'restore or minimise the window in front (Win+Down)' },
  'win+left': { words: 'snap the window in front to the left half (Win+Left)' },
  'win+right': { words: 'snap the window in front to the right half (Win+Right)' },
  'win+shift+up': { words: 'stretch the window in front to the screen\'s height (Win+Shift+Up)' },
  'win+shift+left': { words: 'move the window in front to the display on the left (Win+Shift+Left)' },
  'win+shift+right': { words: 'move the window in front to the display on the right (Win+Shift+Right)' },
  'win+home': { words: 'minimise every window but the one in front (Win+Home)' },
  'win+d': { words: 'show the desktop, or bring the windows back (Win+D)' },
  'win+m': { words: 'minimise every window (Win+M)' },
  'win+shift+m': { words: 'bring minimised windows back (Win+Shift+M)' },
  'win+e': { words: 'open File Explorer (Win+E)' },
  'win+i': { words: 'open Settings (Win+I)' },
  'win+a': { words: 'open Quick Settings (Win+A)' },
  'win+n': { words: 'open the notification centre (Win+N)' },
  'win+b': { words: 'put the keyboard on the tray (Win+B)' },
  'win+t': { words: 'put the keyboard on the taskbar\'s apps (Win+T)' },
  'win+x': { words: 'open the Start button\'s menu (Win+X)' },
  'win+tab': { words: 'open Task View (Win+Tab)' },
  'win+ctrl+d': { words: 'add a virtual desktop and switch to it (Win+Ctrl+D)' },
  'win+ctrl+left': { words: 'switch to the virtual desktop on the left (Win+Ctrl+Left)' },
  'win+ctrl+right': { words: 'switch to the virtual desktop on the right (Win+Ctrl+Right)' },
  'win+shift+s': { words: 'start a screen snip (Win+Shift+S)' },
  'win+l': { words: 'lock the computer (Win+L)', risk: 'caution' },
  ...Object.fromEntries('123456789'.split('').map((n) => [`win+${n}`, { words: `open or switch to the taskbar's app number ${n} (Win+${n})` }])),
};
/** Refused with a reason of their own; anything else not listed is refused too. */
const WIN_REFUSED: Record<string, string> = {
  'win+v': 'Win+V opens the clipboard history: FriedLiver never touches the clipboard that way.',
  'win+r': 'Win+R opens the Run box, which runs any command: FriedLiver does not use it. Open apps with system_open.',
};
/** A keyboard's own keys for what plays and the screen's brightness, and lock and sleep, on a Mac: nothing open is closed or lost by any. */
const MEDIA_KEYS = { play_pause: 'press play/pause', next_track: 'go to the next track', previous_track: 'go to the track before', brightness_up: 'make the screen brighter', brightness_down: 'make the screen darker', lock_screen: 'lock the screen', sleep_computer: 'put the computer to sleep' } as const;
export type MediaKey = keyof typeof MEDIA_KEYS;
/** One of them, or several times ("brightness_down*3"): only what may be pressed again without undoing itself. */
const mediaKey = (text: string): { key: MediaKey; times: number } | undefined => {
  const m = /^([a-z_]+?)(?:\*([1-9]))?$/.exec(text.trim());
  return m && Object.hasOwn(MEDIA_KEYS, m[1]) && (!m[2] || /^(?:brightness|next|previous)_/.test(m[1])) ? { key: m[1] as MediaKey, times: Number(m[2] ?? 1) } : undefined;
};
export const isMediaKey = (text: string): boolean => !!mediaKey(text);
const MAC_COMBOS: Record<string, { words: string; mac: NonNullable<SystemKeys['mac']> }> = {
  'ctrl+up': { words: 'open Mission Control (⌃↑)', mac: 'mission_control' },
  'ctrl+down': { words: 'show the app\'s windows (⌃↓)', mac: 'app_windows' },
  'ctrl+left': { words: 'move to the Space on the left (⌃←)', mac: 'space_left' },
  'ctrl+right': { words: 'move to the Space on the right (⌃→)', mac: 'space_right' },
};

/** "win+shift+left": lower case, the Windows key first, then ctrl, alt, shift, then the key; undefined unless it uses the Windows key. */
export function winCombo(text: string): string | undefined {
  const parts = text.toLowerCase().replace(/\s+/g, '').replace(/windows/g, 'win').replace(/control/g, 'ctrl').replace(/option/g, 'alt').split('+');
  if (parts.length < 2 || !parts.includes('win') || parts.some((p) => !p)) return undefined;
  const key = parts.pop()!;
  const mods = new Set(parts);
  if (![...mods].every((m) => ['win', 'ctrl', 'alt', 'shift'].includes(m))) return undefined;
  return [...['win', 'ctrl', 'alt', 'shift'].filter((m) => mods.has(m)), key].join('+');
}

/**
 * A system shortcut on this platform, or a refusal (a string) for a Windows-key combination that is not allowed, or
 * undefined when the text is not one (an ordinary combination for system_ui_keys).
 */
/** A Windows-key shortcut on the list (taken by system_ui_keys on any platform; refused where there is no Windows key). */
export const isWinShortcut = (text: string): boolean => typeof systemKeys(text, 'win') === 'object';

export function systemKeys(text: string, platform: 'mac' | 'win' | 'other'): SystemKeys | string | undefined {
  // Search (cmd+space, win, win+s) is searchKeys' path.
  if (searchKeys(text)) return undefined;
  const win = winCombo(text);
  if (win) {
    if (platform !== 'win') return 'The Windows key is only on Windows. On a Mac: cmd+space (Spotlight), ctrl+up (Mission Control), ctrl+left and ctrl+right (Spaces).';
    if (Object.hasOwn(WIN_REFUSED, win)) return WIN_REFUSED[win];
    const c = Object.hasOwn(WIN_COMBOS, win) ? WIN_COMBOS[win] : undefined;
    const key = win.split('+').pop()!;
    if (!c || !Object.hasOwn(WIN_VK, key)) return `${win} is not a Windows-key shortcut FriedLiver sends. It sends: ${Object.keys(WIN_COMBOS).filter((k) => !/\d$/.test(k)).join(', ')}, win+1 to win+9; and win or win+s for search.`;
    const mods = win.split('+').slice(1, -1).map((m) => (m === 'ctrl' ? 0x11 : m === 'shift' ? 0x10 : 0x12));
    return { combo: win, words: c.words, risk: c.risk ?? 'none', win: { vk: WIN_VK[key], mods, extended: ['up', 'down', 'left', 'right', 'home'].includes(key) } };
  }
  if (platform === 'mac') {
    const media = mediaKey(text);
    if (media) return { combo: text.trim(), words: MEDIA_KEYS[media.key], risk: 'none', mac: media.key, ...(media.times > 1 ? { times: media.times } : {}) };
    const k = text.toLowerCase().replace(/\s+/g, '').replace(/control|⌃/g, 'ctrl').replace(/↑/g, 'up').replace(/↓/g, 'down').replace(/←/g, 'left').replace(/→/g, 'right');
    if (Object.hasOwn(MAC_COMBOS, k)) return { combo: k, words: MAC_COMBOS[k].words, risk: 'none', mac: MAC_COMBOS[k].mac };
  }
  return undefined;
}

// ---- OCR and secrets (owner's decision, delegated, 2026-12-15) ----

/** Remote desktops and virtual machines show another computer, whose password boxes FriedLiver cannot see: no OCR. */
const REMOTE_VIEWERS = /^(mstsc|msrdc|microsoft remote desktop|remote desktop connection|windows app|parallels desktop|prl_client_app|vmware fusion|vmware workstation|vmware|vmplayer|vmware-view|virtualbox|virtualboxvm|virtualbox vm|teamviewer|anydesk|citrix workspace|citrix viewer|wfica32|cdviewer|screen sharing|jump desktop|royal tsx|rdm|remote desktop manager|parsec|nomachine|nxplayer|utm|remoting_desktop|chrome remote desktop)$/i;
/** Password managers: what they show is secrets. */
const PASSWORD_MANAGERS = /^(1password( 7)?|bitwarden|lastpass|dashlane|keepassxc|keepassx|keepass|enpass|strongbox|proton ?pass|nordpass|keeper( password manager)?|passwords|keychain access)$/i;
/** An app whose very purpose is to keep passwords and keys, whatever its name is written like. */
export const isPasswordApp = (name: string): boolean => PASSWORD_MANAGERS.test(name.replace(/\.(app|exe)$/i, '').trim()) || /password|keychain|credential|\bvault\b/i.test(name);
/** A label that says a password, PIN or passcode is next to it. */
export const SECRET_LABEL = /\b(pass ?words?|passcodes?|pass ?phrases?|pins?|pin codes?|one[- ]time (code|password)|otp|2fa code|verification code|security code|cvv|cvc)\b/i;

/** Why OCR is refused in this app or window, or undefined when it may read. */
export function ocrRefusal(app: string, title: string): string | undefined {
  const name = app.replace(/\.(app|exe)$/i, '').trim();
  if (REMOTE_VIEWERS.test(name)) return `${name} shows another computer, whose password boxes FriedLiver cannot tell apart: it does not read it by OCR. Ask the person.`;
  if (PASSWORD_MANAGERS.test(name)) return `${name} holds passwords: FriedLiver does not read it by OCR.`;
  if (SECRET_LABEL.test(title)) return `This window's title says it asks for a password, PIN or passcode: FriedLiver does not read it by OCR. The person types it.`;
  return undefined;
}

/**
 * OCR lines with what is next to a password, PIN or passcode label hidden: the rest of the label's own line ("Password:
 * hunter2" → "Password: [hidden]"), and the lines just right of it or just below it (where a field's text is).
 * Returns how many were hidden.
 */
export function maskSecrets(lines: readonly OcrLine[]): { lines: OcrLine[]; hidden: number } {
  const labels = lines.filter((l) => SECRET_LABEL.test(l.text));
  let hidden = 0;
  const out = lines.map((l) => {
    if (SECRET_LABEL.test(l.text)) {
      const m = SECRET_LABEL.exec(l.text)!;
      const rest = l.text.slice(m.index + m[0].length).replace(/^[\s:：]*/, '');
      if (!rest) return l;
      hidden++;
      return { ...l, text: `${l.text.slice(0, m.index + m[0].length)}: [hidden]` };
    }
    const near = labels.some((b) => {
      const sameRow = Math.abs(l.y + l.height / 2 - (b.y + b.height / 2)) <= Math.max(b.height, l.height) && l.x >= b.x + b.width - 4 && l.x - (b.x + b.width) <= 500;
      const below = l.y >= b.y + b.height - 4 && l.y - (b.y + b.height) <= b.height * 2.5 + 8 && l.x < b.x + Math.max(b.width, 300) && l.x + l.width > b.x - 20;
      return sameRow || below;
    });
    if (!near) return l;
    hidden++;
    return { ...l, text: '[hidden: next to a password label]' };
  });
  return { lines: out, hidden };
}
