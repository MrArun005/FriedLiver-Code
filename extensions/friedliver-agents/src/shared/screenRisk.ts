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

/** Apps that change the computer's settings, including the quick toggles in the shell. */
const SETTINGS_APPS = /^(system ?settings|system ?preferences|settings|systemsettings|control ?panel|control|control ?cent(er|re)|shellexperiencehost|shellhost|windows ?security|securityhealthui|sechealthui)$/i;

/**
 * Settings that change who can get in or what is protected: firewall, disk encryption, accounts, privacy and
 * permissions, sharing and remote access, sign-in, security software. Caution in every mode (the owner's rule: "for
 * money or caution ask"). Appearance, sound, brightness and the like are not: in System Settings they are asked
 * every time anyway (rule 2: an app that changes settings), in Control Center and Quick Settings they go as any toggle.
 */
const SECURITY_SETTING =
  /\b(fire ?wall|file ?vault|bit ?locker|device encryption|encrypt\w*|users?( (&|and) groups| accounts?)?|accounts?|family|privacy|permissions?|location services|screen recording|full disk access|accessibility|input monitoring|automation|developer mode|sharing|file sharing|screen sharing|remote (login|management|desktop|access|apple events)|internet sharing|network discovery|media sharing|gatekeeper|lockdown mode|touch ?id|face ?id|passwords?|passkeys?|login (options|items|password)|sign-in options|windows hello|automatic login|security|defender|virus|threat|smartscreen|core isolation|user account control|uac|vpn|proxy|certificates?|profiles?|device management|mdm|find my|activation lock|admin\w*)\b/i;

/** What changing a setting risks: caution when it is about security, else none. Only in apps that change settings. */
export function settingsRisk(app: string, words: string): 'caution' | 'none' {
  return SETTINGS_APPS.test(app.replace(/\.(app|exe)$/i, '').trim()) && SECURITY_SETTING.test(words) ? 'caution' : 'none';
}

/** A drop target that sends or uploads what is dropped on it: an attachment area, an upload box, a share sheet. */
const DROP_SENDS = /\b(upload\w*|attach\w*|drop (files?|here|to)|send|share|post|import|add (files?|photos?|attachments?)|compose|message|reply)\b/i;

/**
 * Dragging from one app into another can attach or upload what is dragged (a file into an email, an image onto a
 * page): caution when the target's words say it sends or uploads, or the target app is a browser or a mail app and
 * nothing says what it is; the second check cannot see what a file is, so it cannot ground it. Within one app, the
 * words of both ends as for any control.
 */
export function dropRisk(fromApp: string, toApp: string, toWords: string, toIsBrowser: boolean): UiRisk {
  const words = controlRisk(toWords);
  if (shellKey(fromApp) === shellKey(toApp)) return words;
  const mail = /^(mail|outlook|olk|thunderbird|spark|airmail|hey|superhuman|mimestream|hxoutlook)$/i.test(toApp.replace(/\.(app|exe)$/i, '').trim());
  if (DROP_SENDS.test(toWords) || ((toIsBrowser || mail) && !toWords.trim())) return worse('caution', words);
  return worse(toIsBrowser ? 'browser' : 'none', words);
}

/** One line of text read from a window by OCR, in that window's screenshot pixels. */
export interface OcrLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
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
