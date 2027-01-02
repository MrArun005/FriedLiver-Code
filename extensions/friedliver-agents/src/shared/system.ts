// "Mac & Windows control": the fixed set of OS actions agents may ask for (docs/SYSTEM-CONTROL.md).
// Pure, so the host, the webviews and the tests agree on names, words and what may be always allowed.
import type { SecondCheck } from './secondCheck';
import { controlRisk, keysRisk, type UiMode, type WorkMode } from './appControlMode';
import { isSettingsApp } from './screenRisk';
import { fullAutoMeans } from './session';
import type { Effect } from './stepPolicy';
import { BACK_TO, LOOKING_UP } from './likeAPerson';
import { MAC_KNOWS } from './mac';
import { DEFAULT_RESEARCH, likeAPersonOwnTools, NO_RESEARCH, researchSteps, type ResearchMode, type ResearchSettings } from './research';

export const SYSTEM_TOOLS = [
  'system_open',
  'system_apps',
  'system_focus',
  'system_shortcut',
  'system_clipboard_read',
  'system_clipboard_write',
  'system_notify',
  'system_volume',
  'system_screenshot_window',
  'system_screen',
  'system_ui_read',
  'system_ui_act',
  'system_ui_keys',
  'system_ui_point',
  'system_ui_type',
  'system_ui_plan',
  'system_ui_save',
  'system_ui_annotate',
  'system_window',
  'system_ui_say',
  'system_files',
  'system_setting',
  'system_table',
  'system_document',
] as const;
/** The computer's settings changed in one step, not by finding them in the Settings app. */
export const SETTING_NAMES = ['dark_mode', 'file_extensions', 'wifi'] as const;
export type SettingName = (typeof SETTING_NAMES)[number];
export type SystemTool = (typeof SYSTEM_TOOLS)[number];

export const isSystemTool = (v: unknown): v is SystemTool => (SYSTEM_TOOLS as readonly unknown[]).includes(v);

/** In words, for cards, Manage Permissions and the settings page. */
export const SYSTEM_WORDS: Record<SystemTool, string> = {
  system_open: 'Open apps, files and links',
  system_apps: 'List apps and windows',
  system_focus: 'Bring an app to the front',
  system_shortcut: 'Run an Apple Shortcut',
  system_clipboard_read: 'Read the clipboard',
  system_clipboard_write: 'Copy text to the clipboard',
  system_notify: 'Show a notification',
  system_volume: 'Read or change the volume',
  system_screenshot_window: 'Screenshot a window',
  system_ui_read: "See what is in an app's window",
  system_ui_act: 'Press, fill and choose things in an app',
  system_ui_keys: 'Press keys in an app',
  system_ui_point: 'Click, drag and scroll in an app',
  system_ui_type: 'Type text in an app',
  system_ui_plan: 'Run several steps in an app at once',
  system_ui_save: 'Save a document under a new name',
  system_ui_annotate: 'Draw on the screen to explain (circles, arrows, notes)',
  system_window: "Arrange an app's window (tile, full screen, maximize)",
  system_ui_say: 'Show short replies on the screen',
  system_screen: 'Screenshot the whole screen',
  system_files: 'Organise files and folders (move, copy, rename, zip, bin)',
  system_setting: 'Switch dark mode, file extensions and Wi-Fi on or off',
  system_table: 'Sort and add up spreadsheet files (.csv)',
  system_document: 'Read and change office documents without a window',
};

/** "Wants to …" on an approval card. */
export const SYSTEM_VERBS: Record<SystemTool, string> = {
  system_open: 'open',
  system_apps: 'list your apps and windows',
  system_focus: 'bring to the front',
  system_shortcut: 'run the Shortcut',
  system_clipboard_read: 'read your clipboard',
  system_clipboard_write: 'copy text to your clipboard',
  system_notify: 'show a notification',
  system_volume: 'use the volume',
  system_screenshot_window: 'screenshot a window',
  system_ui_read: 'see what is on screen in',
  system_ui_act: 'use',
  system_ui_keys: 'press keys in',
  system_ui_point: 'use the pointer in',
  system_ui_type: 'type in',
  system_ui_plan: 'run these steps in',
  system_ui_save: 'save a document in',
  system_ui_annotate: 'draw on the screen over',
  system_window: 'arrange the window of',
  system_ui_say: 'show a reply on the screen',
  system_screen: 'screenshot your whole screen',
  system_files: 'change files in',
  system_setting: 'change a setting of your computer',
  system_table: 'change a spreadsheet in',
  system_document: 'change a document in',
};

export const SYSTEM_LIMITS = {
  /** Bytes of text written to or read from the clipboard. */
  clipboard: 100 * 1024,
  title: 100,
  body: 1000,
  /** App, Shortcut or path names. */
  name: 1024,
  /**
   * Actions one chat (or external session) may take per minute: a stop for a run gone wild, not a pace. It was 30, one
   * action every two seconds, which held up a calculation, a form or a game; what is risky asks by its own rules.
   */
  perMinute: 240,
  /**
   * Reads of a window (system_ui_read) one chat may make per minute, counted apart from the actions: reading changes
   * nothing, and a long web page takes many reads, which the action limit made wait (CI's Google Flights step).
   */
  readsPerMinute: 120,
  /**
   * A read of a part of a window (`from` a control in it: "more inside #12") counts as this much of a whole-window read.
   * Finding a control on a deep web page goes into one container after another, each its own small read: with fast
   * reads a careful search made 120 of those in a minute and was refused part way, though it read one window.
   */
  partReadWeight: 0.25,
  /** system_ui_read: how deep and how much of a window is described. */
  uiDepth: 14,
  uiNodes: 400,
  uiBytes: 24 * 1024,
  /** Text set into a field by system_ui_act. */
  uiValue: 10_000,
  /** A control's value in a whole-window read: one line, this long. */
  uiValueShort: 300,
  /**
   * A control's value when system_ui_read reads inside it (`from`): its whole text, line breaks kept, up to this. Set
   * text (uiValue) can then be read back whole, within the outline's size cap (uiBytes).
   */
  uiReadValue: 8_000,
};

/** Tools never remembered, and never allowed for a whole chat: each use is asked for (Allow once). */
export const NEVER_ALWAYS: ReadonlySet<SystemTool> = new Set(['system_clipboard_read', 'system_screenshot_window', 'system_screen']);

/**
 * Apps that run commands, change system settings or hold secrets: opening or focusing one is
 * asked for each time. Matched on the name without ".app"/".lnk", any case.
 */
const DANGEROUS_APPS = new Set([
  'terminal',
  'iterm',
  'iterm2',
  'warp',
  'ghostty',
  'alacritty',
  'kitty',
  'wezterm',
  'hyper',
  'tabby',
  'cmd',
  'command prompt',
  'windows terminal',
  'git bash',
  'system settings',
  'system preferences',
  'system information',
  'keychain access',
  'passwords',
  'registry editor',
  'regedit',
  'task manager',
  'script editor',
  'automator',
  'shortcuts',
  'activity monitor',
  'console',
  'disk utility',
  'directory utility',
  'migration assistant',
  'boot camp assistant',
  'control panel',
  'services',
  'computer management',
  'event viewer',
  'local security policy',
  'group policy editor',
  'windows tools',
  'administrative tools',
  'run',
  'mmc',
  'settings',
  // Password managers: what they show is secrets (docs/APP-CONTROL-PLAN.md, rule 2).
  '1password',
  '1password 7',
  'bitwarden',
  'lastpass',
  'dashlane',
  'keepassxc',
  'keepassx',
  'enpass',
  'strongbox',
  'proton pass',
  'nordpass',
  'keeper password manager',
  // The same on Windows, by the process names system_apps lists there.
  'windowsterminal',
  'wt',
  'conhost',
  'openconsole',
  'mintty',
  'powershell_ise',
  'taskmgr',
  'systemsettings',
  'control',
  'msconfig',
  'keepass',
  'protonpass',
  'keeper',
]);
const DANGEROUS_WORDS = /terminal|powershell|pwsh|command prompt|\bcmd\b|registry|regedit|keychain|\bshell\b|\bbash\b|\bzsh\b|\bwsl\b|ubuntu|task manager|system (settings|preferences)|policy/i;

export function isDangerousApp(name: string): boolean {
  const n = name
    .normalize('NFKC')
    .replace(/\.(app|lnk|exe)$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return DANGEROUS_APPS.has(n) || DANGEROUS_WORDS.test(n);
}

/**
 * What a system grant's target names: `app:<name>`, `url:<origin>`, `file:<real path>`, a Shortcut's
 * name, or '' for tools that act on nothing in particular.
 */
export function alwaysAllowable(tool: SystemTool, target: string): boolean {
  if (NEVER_ALWAYS.has(tool)) return false;
  // Inside a settings app, app control is ordinary (its security settings are caution, asked every time anyway);
  // opening or focusing one is still asked every time.
  if (target.startsWith('app:') && isDangerousApp(target.slice(4)) && !(isUiTool(tool) && isSettingsApp(target.slice(4)))) return false;
  return true;
}

/** The steps "Do it" takes without a card: they open, list, bring forward or look; nothing in an app is pressed. */
export const DOIT_HARMLESS: ReadonlySet<SystemTool> = new Set(['system_open', 'system_apps', 'system_focus', 'system_screenshot_window', 'system_ui_read', 'system_setting', 'system_table', 'system_document']);
/** Whether "Do it" takes this step without a card: a harmless tool, not on an app that holds secrets or runs commands. */
export function doitHarmless(tool: SystemTool, target: string): boolean {
  // Files moved, copied, renamed or zipped replace nothing and can be put back; the bin is always asked.
  if (tool === 'system_files') return !/^(?:Recycle Bin|Trash): /.test(target);
  if (!DOIT_HARMLESS.has(tool)) return false;
  if (target.startsWith('app:') && isDangerousApp(target.slice(4))) return false;
  return true;
}

/**
 * Hands-free (friedliver.system.handsFree, "Hey Jarvis, do it"): besides Do it's harmless steps, arranging windows,
 * the volume, a notification, putting text on the clipboard and a picture of the screen go ahead without a card.
 * Reading the clipboard still asks (it often holds a password or a token), and so does anything with a risk.
 */
export const HANDS_FREE_HARMLESS: ReadonlySet<SystemTool> = new Set(['system_window', 'system_volume', 'system_notify', 'system_clipboard_write', 'system_screen']);

/** The one click that turns hands-free on (extension.ts): what it lets through, and what still asks. */
/**
 * Sent to the agent before a hands-free chat's first request (core.startHandsFree). The owner's run, 2026-12-19: asked by
 * voice to draw in Excalidraw, the agent listed three ways and asked which; nobody was there to answer. So the agent
 * never asks how: it chooses. It may ask one short question about what (the skydive spec: "ask a short question when
 * intent is ambiguous"): a message that ends with a question is said aloud as it is (voice.ts questionIn) and the
 * person's next words go to this chat (voiceRun.ts). Never a question for consent: that is on screen or in their words.
 */
export const HANDS_FREE_BRIEF = [
  'FriedLiver: this request was spoken and the person is hands-free. They will not click or type until you finish.',
  'Do not offer options or ask which way: choose the most reliable way you have and carry the task through to the end.',
  'For apps on this computer, Chrome included, use FriedLiver\'s system_* tools (system_open, system_ui_read, system_ui_act, system_ui_point, system_ui_keys, system_ui_type, system_window), and system_ui_plan for several steps in one call: far faster than one call each.',
  'Only when what they want is unclear and a guess could do the wrong thing (two people with that name, an amount you cannot read, a field that could be either), stop before acting on it and end with one short question, under 20 words, that they can answer in a few words: it is read aloud and their spoken answer comes back here. Do everything that is clear first. Never ask for permission: that is never yours to ask by voice.',
  'Ask nothing else; if the task cannot be done at all, say why. Your last message is read aloud: keep it to a sentence or two.',
].join(' ');

/**
 * Sent before the first request of a chat voice starts while friedliver.voice.mode is "likeAPerson" (the default),
 * whether or not hands-free is on (core.createChat; shared/likeAPerson.ts). The owner, 2026-12-20: "I want Maya to use
 * the computer like me. The AI model should just be a person who clicks, not someone who researches ... open the
 * official docs, find it there, and continue the task from where you felt stuck." FriedLiver also takes the agent's
 * off-screen tools away where it can (core.ts): this says what to do instead. The two look-up notes are what the
 * Companion's chip shows (likeAPerson.ts lookupChip). How it looks things up follows friedliver.research
 * (shared/research.ts): on screen by default; its own web tools with "agent"; not at all with "off".
 */
export function likeAPersonBrief(research: ResearchSettings = DEFAULT_RESEARCH, mode: ResearchMode = 'onScreen', mac = false): string {
  return [
    'FriedLiver: this request was spoken to Maya, who uses this computer the way the person does, where they can watch.',
    "Do it only through what is on the screen, with FriedLiver's system_* tools (system_open, system_apps, system_window, system_ui_read, system_ui_act, system_ui_point, system_ui_keys, system_ui_type). Whenever you know the next steps in an app, send them together with system_ui_plan: one call for many steps is far faster than one call each.",
    likeAPersonOwnTools(mode),
    'Go by what the person means, not only by their words: speech is short, and heard wrongly at times. Work out the goal, make a plan, and do all of it. Never answer that you cannot before you have tried, looked in the menus and looked it up; when you did have to find out how, keep it with maya_learned once it worked.',
    'FriedLiver itself (its settings, look, pages, agents and their sign-ins) is done with maya_friedliver, however it was asked.',
    'Work as the person would: open an app with system_open (it searches for it as they do), go to a page by its address, use the menus, buttons and fields in the window, and change a setting in the settings app. Files, sheets, documents, slides, pictures and videos are worked on directly, in as few calls as it takes, never by clicking through an app: system_files (list, read several at once, create, move, copy, rename, zip, resize, crop, trim), system_table and system_document (a whole sheet with its chart, a report or a deck in one call). FriedLiver shows each result in Finder; open what you finished with system_open at the end, so the person sees it. Several calendar events are one .ics file (system_files create_file), opened. Use the app itself when the person names it or asks to be shown how.',
    ...(mac ? [MAC_KNOWS] : []),
    'One window an app: work in the one that is open, with a new tab for another page, and no new window (cmd+n) unless the task needs a new document. At the end close the tabs and windows you opened yourself, except what shows the result; never one that was there before, nor one with unsaved work.',
    'To sign in or log in somewhere: open the app or site, press its sign-in button and go through every step. Where it offers an account that is already signed in on this computer ("Continue with Google", a saved account), use that; when there are several accounts and the person named none, ask which. Never type a password: at a password, passkey or code, put the cursor in the field, ask the person in one sentence to fill it in, and when they say they have, go on to the end and check that the account is shown as signed in.',
    mode === 'onScreen'
      ? researchSteps(research)
      : mode === 'off'
        ? NO_RESEARCH
        : `When you do not know how to do a step or need a fact, look it up with your own web search, at most ${research.maxPages} page${research.maxPages === 1 ? '' : 's'}, and record task_checkpoint done "${LOOKING_UP} <site>", then "${BACK_TO} <that step>" with what you learned.`,
    'Then go back to the app (system_window, or system_open with the app) and continue from that step: do not start over, and do not redo the steps your checkpoints list. Keep the person\'s apps in front where they can see them.',
    'A command, a test run or a small change in a project is done on the screen too: open the terminal app (system_open), type the command there with its folder first (cd), press Return and read what it answered; open a file in its editor and change it there. Say that setting Voice: Mode to "agent" does it better only for work on a whole project, or when the terminal is refused.',
    'To tell whether something was kept (a saved value, a setting, a form), look at it again from the start: reload the page or open the file anew. Not kept: do it once more and look again before you say it does not work. Looking for what is wrong with a form or page, send it empty, too short, too long and of the wrong kind, field by field, and read what it answers each time, a server\'s error too.',
    'A window that opens in the way is part of the work, not a reason to stop: close a tip, an update offer or "What\'s new", and at "recover documents" after a crash choose to recover, which loses nothing, then go on. Discard, delete or overwrite only when the person asked for that.',
  ].join(' ');
}

/** The brief with the default research settings: on screen, official docs first, at most three pages. */
export const LIKE_A_PERSON_BRIEF = likeAPersonBrief();

export const HANDS_FREE_CONFIRM = {
  title: 'Turn on hands-free?',
  detail: [
    'Say what to do ("Maya, …") and it is done without asking at each step:',
    '• App control works as Do it: apps, web pages, windows, the volume, notifications, copying text and pictures of the screen.',
    '• A step that needs the mouse and keys while you work waits until you pause, then runs.',
    '• Chats you start by voice run on Full auto. By default (Voice: Mode "Like a person") they work only on the screen, where you can watch; with Voice: Mode "Agent" they edit files and run commands without asking. Full auto\'s limits still ask before downloads, installs and reaching your local network.',
    '',
    'Still asked every time, on screen: paying or buying, deleting or overwriting, apps that hold secrets, steps you never asked for, and the step after you take over the mouse. Passwords are never typed. A spoken "yes" never approves anything.',
  ].join('\n'),
  button: 'Turn On Hands-Free',
} as const;

/** The words of that dialog; with chats on Full auto allowed to use the computer, what those ask for goes before the rest. */
export const handsFreeDetail = (fullAuto: boolean): string => (fullAuto ? `${HANDS_FREE_CONFIRM.detail}\n\nFor chats on Full auto, those you start by voice among them, this goes before what is said above. ${fullAutoMeans(true)}` : HANDS_FREE_CONFIRM.detail);

export function handsFreeHarmless(tool: SystemTool, target: string): boolean {
  if (!HANDS_FREE_HARMLESS.has(tool)) return false;
  if (target.startsWith('app:') && isDangerousApp(target.slice(4))) return false;
  return true;
}

/** A target for people: "Spotify", "https://example.com", "/Users/me/report.pdf", or "any chat" for none. */
export function describeTarget(target: string): string {
  const m = /^(app|url|file):(.*)$/s.exec(target);
  return m ? m[2] : target || 'any chat';
}

/** The settings page's view of friedliver.system.* (host reads the user's own settings only). */
export interface SystemSettingsView {
  /** macOS or Windows; false on Linux, where every tool says it isn't supported. */
  supported: boolean;
  platform: 'mac' | 'win' | 'linux' | 'other';
  enabled: boolean;
  fullAutoAllowed: boolean;
  /** friedliver.system.handsFree: one Allow, then what is said is done without a card at each step (HANDS_FREE_CONFIRM). */
  handsFree?: boolean;
  /** friedliver.system.appControl: how much the system_ui_* tools do before they ask (appControlMode.ts). */
  appControl: UiMode;
  /** friedliver.system.whileIWork: in the background (default), or pause when the person uses the computer. */
  whileIWork: WorkMode;
  /** friedliver.system.secondCheck: the rules alone (default), or the rules then a small model when one is configured. */
  secondCheck: SecondCheck;
  tools: Record<SystemTool, boolean>;
  /** Do it presses vaguely named web buttons only on these sites (friedliver.system.doitOnlyListedSites, doitSites). */
  doitOnlyListedSites?: boolean;
  doitSites?: string[];
}

/** Tools that don't exist on a platform: the page shows them off, and they answer "not supported". */
export function unsupportedOn(platform: SystemSettingsView['platform']): SystemTool[] {
  // Apple Shortcuts are the Mac's own.
  return platform === 'mac' ? [] : platform === 'win' || platform === 'linux' ? ['system_shortcut'] : [...SYSTEM_TOOLS];
}

// ---- Acting inside an app (docs/APP-CONTROL-PLAN.md): system_ui_read, system_ui_act, system_ui_keys ----

export const UI_TOOLS = ['system_ui_read', 'system_ui_act', 'system_ui_keys', 'system_ui_point', 'system_ui_type', 'system_ui_plan', 'system_ui_save', 'system_ui_annotate', 'system_ui_say', 'system_window', 'system_screen'] as const satisfies readonly SystemTool[];

/**
 * system_window: an app's front window on its screen's usable area (the Mac's visible frame, Windows' work area),
 * by the window system's own attributes, never by keys. Moves and sizes only: nothing in the app is pressed.
 */
// The quarters split one screen four ways (owner, 2026-12-19: "one screen but 4 split screen").
export const WINDOW_ACTIONS = ['tile_left', 'tile_right', 'tile_top_left', 'tile_top_right', 'tile_bottom_left', 'tile_bottom_right', 'full_screen', 'maximize', 'restore', 'minimize', 'quit'] as const;
export type WindowAction = (typeof WINDOW_ACTIONS)[number];
export const WINDOW_WORDS: Record<WindowAction, string> = {
  tile_left: 'Tile {app}\'s window to the left half of the screen',
  tile_right: 'Tile {app}\'s window to the right half of the screen',
  tile_top_left: 'Tile {app}\'s window to the top-left quarter of the screen',
  tile_top_right: 'Tile {app}\'s window to the top-right quarter of the screen',
  tile_bottom_left: 'Tile {app}\'s window to the bottom-left quarter of the screen',
  tile_bottom_right: 'Tile {app}\'s window to the bottom-right quarter of the screen',
  full_screen: 'Make {app}\'s window full screen',
  maximize: 'Maximize {app}\'s window to fill the screen',
  restore: 'Restore {app}\'s window (out of full screen or the Dock/taskbar)',
  minimize: 'Minimize {app}\'s window',
  quit: 'Quit {app} (it asks first about anything not saved)',
};

/**
 * system_ui_plan (speed: one approval for a run of ordinary steps): up to PLAN_MAX steps in one app, each an act,
 * keys or typing, each with an optional check of the window afterwards. It stops at the first check that fails,
 * and before any step that spends, cannot be taken back or is in an app with secrets: those are asked on their own.
 */
export const PLAN_MAX = 40;
export interface PlanCheck {
  /** A control the window must show: by its id, role and/or name (exact). */
  id?: string;
  role?: string;
  name?: string;
  /** The value that control must have now. */
  value?: string;
  /** Words the window's title must contain. */
  title?: string;
}
/** A control named by what it is, as it is not there yet when the plan is made (namedSteps.ts). */
export interface ControlName {
  name: string;
  role?: string;
  /** Only one that stands in a dialog. */
  dialog?: true;
}
export type PlanStep = { effect?: Effect } & (
  /** `id` is empty for a step on a named control until the plan gets there, and then that control's (system.ts). */
  | { do: 'press' | 'select' | 'focus'; id: string; on?: ControlName; expect?: PlanCheck }
  | { do: 'set_value'; id: string; on?: ControlName; value: string; expect?: PlanCheck }
  | { do: 'keys'; keys: string; expect?: PlanCheck }
  /** The document saved under this name, in the app's own dialog (saveSteps.ts): becomes its keys, name and button as they are done. */
  | { do: 'save_as'; path: string; keys?: string; expect?: undefined }
  | { do: 'type'; text: string; expect?: PlanCheck }
  /** The pointer at a pixel of the window's screenshot, as system_ui_point: for an app that names no controls. */
  | { do: 'click'; x: number; y: number; expect?: PlanCheck }
  | { do: 'double_click'; x: number; y: number; expect?: PlanCheck }
  | { do: 'drag'; x: number; y: number; toX: number; toY: number; expect?: PlanCheck }
  /** A bounded wait: until `expect` holds (a window, a field, a value), or `ms` with nothing to wait for. */
  | { do: 'wait'; ms: number; expect?: PlanCheck }
);
/** A plan's wait step lasts at most this long. */
export const PLAN_WAIT_MAX_MS = 10_000;
export const isUiTool = (tool: SystemTool): boolean => (UI_TOOLS as readonly SystemTool[]).includes(tool);

/**
 * Tools off until the user turns them on. None since the owner's decision (2026-12-16): app control works out of the
 * box on the Mac and Windows, in Careful (each app asked first; system_screen asked every time); the user can still
 * turn any of them off in friedliver.system.tools.
 */
export const DEFAULT_OFF: ReadonlySet<SystemTool> = new Set<SystemTool>();

/** A control's id in an outline: its path from the window, child by child ("0.3.1"). */
export const UI_ID = /^\d{1,3}(\.\d{1,3}){0,23}$/;
export const UI_ACTIONS = ['press', 'set_value', 'select', 'focus'] as const;

/**
 * Browsers show any site, so "always allow Safari" would be "always allow every site": each use in
 * one is asked for (the plan's per-site rule comes with reading the page's address, later).
 */
const BROWSERS = new Set(['safari', 'google chrome', 'chrome', 'chromium', 'firefox', 'firefox esr', 'firefox-esr', 'firefoxesr', 'firefox browser', 'firefox web browser', 'mozilla firefox', 'mozilla firefox esr', 'arc', 'brave browser', 'microsoft edge', 'opera', 'vivaldi', 'orion', 'duckduckgo', 'zen browser', 'zen', 'tor browser', 'safari technology preview',
  // Windows process names (system_apps there).
  'msedge', 'brave', 'iexplore', 'opera_gx', 'waterfox', 'librewolf', 'floorp', 'thorium',
  // Linux: packages and window classes, and others.
  'edge', 'opera gx', 'duckduckgo privacy', 'mozilla firefox', 'internet explorer', 'ungoogled chromium', 'epiphany', 'gnome web', 'falkon', 'konqueror', 'mullvad', 'comet', 'chatgpt atlas', 'dia', 'seamonkey', 'palemoon', 'pale moon', 'midori', 'yandex', 'whale', 'naver whale', 'samsung internet', 'sidekick', 'helium', 'ladybird', 'min', 'qutebrowser']);
/**
 * By any name it goes by: "Chromium-browser", "brave-browser-beta", "Google Chrome Canary", "firefox_firefox", "firefox-esr",
 * "org.mozilla.firefox". One that is missed has its pages treated as an ordinary app's, and a click there that pays is
 * then not asked for (found by the real-Chrome suite, 2026-12-23).
 */
export function isBrowserApp(name: string, on?: NodeJS.Platform): boolean {
  const raw = name.replace(/\.(app|exe|desktop)$/i, '').trim().toLowerCase();
  // On Linux, Dia is the diagram editor (GNOME's); the browser of that name is for the Mac and Windows only.
  if (on === 'linux' && raw === 'dia') return false;
  if (BROWSERS.has(raw)) return true;
  const last = /^(org|com|net|io|app|dev)\.[\w.-]+$/.test(raw) ? raw.split('.').at(-1)! : raw;
  const core = last.replace(/[-_]+/g, ' ').replace(/\s*\([^)]*\)$/, '');
  // The channel and the kind come last, in any order; a snap's name comes twice.
  const bare = core.replace(/( (web|browser|stable|beta|dev|developer|edition|canary|nightly|unstable|snapshot|esr|bin|preview|technology))+$/, '');
  return [core, bare, bare.replace(/^(\w+) \1$/, '$1')].some((n) => BROWSERS.has(n) || BROWSERS.has(`${n} browser`));
}

/**
 * A control whose name says it sends, deletes or pays: pressing it is asked for every time in careful
 * mode, whatever was allowed for its app. The words are appControlMode.ts's, so there is one list.
 */
export const isRiskyControl = (name: string): boolean => controlRisk(name) !== 'none';

/** The keys system_ui_keys sends, besides modifiers. */
export const KEY_NAMES: ReadonlySet<string> = new Set(['return', 'enter', 'tab', 'space', 'escape', 'delete', 'forwarddelete', 'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown', ...'abcdefghijklmnopqrstuvwxyz0123456789'.split(''), ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`), ',', '.', '/', ';', "'", '[', ']', '-', '=', '`', '\\']);
/** What other keyboards and tools call them. "delete" is the key that rubs out to the left, as on a Mac. */
const KEY_ALIASES: Readonly<Record<string, string>> = { backspace: 'delete', del: 'forwarddelete', esc: 'escape', prior: 'pageup', pgup: 'pageup', page_up: 'pageup', next: 'pagedown', pgdn: 'pagedown', page_down: 'pagedown', spacebar: 'space', comma: ',', period: '.', dot: '.', slash: '/', semicolon: ';', minus: '-', hyphen: '-', equals: '=', backslash: '\\' };
const keyNamed = (key: string): string => (Object.hasOwn(KEY_ALIASES, key) ? KEY_ALIASES[key] : key);
const MODIFIERS = ['cmd', 'ctrl', 'alt', 'shift'] as const;
export interface KeyCombo {
  mods: (typeof MODIFIERS)[number][];
  key: string;
  /** Pressed this many times; absent: once. */
  times?: number;
}

/** How often one step presses a key that repeats. */
export const KEY_TIMES = 50;
const repeats = (k: KeyCombo): boolean => /^(up|down|left|right|pageup|pagedown|tab)$/.test(k.key) || (/^[zy]$/.test(k.key) && k.mods.some((m) => m === 'cmd' || m === 'ctrl'));

/** An arrow, page key, Home or End, alone or with Shift or Ctrl (⌘): it moves the cursor or selects, and nothing else. */
export const movesOnly = (keys: string): boolean => {
  const k = parseKeys(keys);
  return !!k && /^(up|down|left|right|pageup|pagedown|home|end)$/.test(k.key) && !k.mods.includes('alt');
};

/** The same moving key in several steps of a plan as one step ("down", "down" → "down*2"): each was looked at and sent on its own, 0.4 s apiece. */
export function joinKeys(steps: readonly PlanStep[]): PlanStep[] {
  const out: PlanStep[] = [];
  for (const s of steps) {
    const last = out.at(-1);
    const [a, b] = [last, s].map((x) => (x?.do === 'keys' && !x.expect ? parseKeys(x.keys) : undefined));
    const times = a && b && repeats(a) && a.key === b.key && a.mods.join() === b.mods.join() && last!.effect === s.effect ? (a.times ?? 1) + (b.times ?? 1) : 0;
    if (times && times <= KEY_TIMES) out[out.length - 1] = { ...(last as Extract<PlanStep, { do: 'keys' }>), keys: `${[...a!.mods, a!.key].join('+')}*${times}` };
    else out.push(s);
  }
  return out;
}

/**
 * "cmd+s", "shift+tab", "return": modifiers then exactly one key from a fixed list. A bare letter or
 * digit is refused (text goes through set_value, where the user sees it), as are combinations that
 * quit, close, lock or switch away.
 */
export function parseKeys(text: string): KeyCombo | undefined {
  // "down*5": a key that only moves, or takes back (undo, redo), several times.
  const many = /^(.+?)\s*[*×]\s*(\d{1,2})$/.exec(text);
  if (many) {
    const one = parseKeys(many[1]);
    const times = Number(many[2]);
    return one && repeats(one) && times >= 1 && times <= KEY_TIMES ? { ...one, ...(times > 1 ? { times } : {}) } : undefined;
  }
  const parts = text.toLowerCase().replace(/\s+/g, '').replace(/command|⌘/g, 'cmd').replace(/control|⌃/g, 'ctrl').replace(/option|opt|⌥/g, 'alt').replace(/⇧/g, 'shift').replace(/\+\+$/, '+plus').split('+');
  const key = keyNamed(parts.pop() ?? '');
  const mods = [...new Set(parts)];
  if (!KEY_NAMES.has(key) || !mods.every((m): m is KeyCombo['mods'][number] => (MODIFIERS as readonly string[]).includes(m))) return undefined;
  const ordered = MODIFIERS.filter((m) => mods.includes(m));
  if (key.length === 1 && !ordered.some((m) => m !== 'shift')) return undefined;
  const combo = [...ordered, key].join('+');
  if (['cmd+q', 'cmd+w', 'cmd+tab', 'cmd+space', 'cmd+ctrl+q', 'cmd+alt+escape', 'cmd+shift+q', 'cmd+h', 'cmd+m', 'cmd+alt+w', 'cmd+shift+w'].includes(combo)) return undefined;
  // Windows' own, where cmd is Ctrl: close (Alt+F4, Ctrl+F4, Ctrl+W), quit (Ctrl+Q), switch (Alt+Tab, Alt+Esc),
  // the Start menu and Task Manager (Ctrl+Esc, Ctrl+Shift+Esc), the window menu (Alt+Space) and Ctrl+Alt+Del.
  // Refused on every platform, so a combination means the same wherever it is asked for.
  const ctrl = ordered.includes('cmd') || ordered.includes('ctrl');
  const alt = ordered.includes('alt');
  if ((key === 'f4' && (ctrl || alt)) || ((key === 'w' || key === 'q') && ctrl) || (key === 'tab' && alt) || (key === 'escape' && (ctrl || alt)) || (key === 'space' && alt) || (ctrl && alt && (key === 'delete' || key === 'forwarddelete'))) return undefined;
  return { mods: ordered, key: key === 'enter' ? 'return' : key };
}

/** Cmd+W or Ctrl+W: it closes a tab in a browser, and in any other app its window or document. */
export const closesTab = (text: string): boolean => /^\s*(cmd|command|⌘|ctrl|control|⌃)\s*\+\s*w\s*$/i.test(text);
/** The keys as this app gets them: in a browser also the ones that close its tab, as a person does (Cmd+Shift+T brings it back). */
export const keysFor = (text: string, app: string): KeyCombo | undefined => parseKeys(text) ?? (closesTab(text) && isBrowserApp(app) ? { mods: [/^\s*c(md|om)|⌘/i.test(text) ? 'cmd' : 'ctrl'], key: 'w' } : undefined);

/** Why system_ui_keys does not send this, in words an agent can act on; '' when it does. */
export function keysRefusal(text: string, app = ''): string {
  if (keysFor(text, app)) return '';
  const many = /^(.+?)\s*[*×]\s*\d+$/.exec(text);
  const one = many && parseKeys(many[1]);
  if (one) return repeats(one) ? `one step presses a key ${KEY_TIMES} times at most; to go to the end of the rows use ctrl+down, and ctrl+shift+down to select to there` : 'only keys that move, and undo or redo, are pressed several times by "*": give any other once for each time';
  const parts = text.toLowerCase().replace(/\s+/g, '').split('+');
  const key = keyNamed(parts.at(-1) ?? '');
  const held = parts.slice(0, -1).some((m) => m !== 'shift');
  if (key.length === 1 && !held) return 'a letter or digit on its own is typed with system_ui_type, not pressed';
  if (!KEY_NAMES.has(key)) return `"${key.slice(0, 20)}" is not a key it knows (return, tab, escape, delete, up, down, home, end, pageup, pagedown, f1 to f12, a letter with ctrl, alt or cmd; on a Mac also play_pause, next_track, previous_track, brightness_up and brightness_down)`;
  return 'it closes, quits or switches windows, which this tool never does: to close a document or a dialog, press its button or its menu item with system_ui_act (cmd+w is sent to a browser only, where it closes the tab in front)';
}

const GLYPH: Record<string, string> = { cmd: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧', return: 'Return', tab: 'Tab', space: 'Space', escape: 'Esc', delete: 'Delete', forwarddelete: 'Forward Delete', up: '↑', down: '↓', left: '←', right: '→', home: 'Home', end: 'End', pageup: 'Page Up', pagedown: 'Page Down' };
/** "⌘S", "⇧Tab", "Return": how a card names a combination. */
const timesWords = (k: KeyCombo): string => (k.times ? ` ${k.times} times` : '');
export const keysWords = (k: KeyCombo): string => k.mods.map((m) => GLYPH[m]).join('') + (GLYPH[k.key] ?? k.key.toUpperCase()) + timesWords(k);
const WIN_WORD: Record<string, string> = { cmd: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', return: 'Enter', tab: 'Tab', space: 'Space', escape: 'Esc', delete: 'Backspace', forwarddelete: 'Delete', up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End', pageup: 'Page Up', pagedown: 'Page Down' };
/** "Ctrl+Shift+S", "Enter": the same combination as Windows names it (cmd is Ctrl there). */
export const winKeysWords = (k: KeyCombo): string => [...new Set(k.mods.map((m) => WIN_WORD[m]))].concat(WIN_WORD[k.key] ?? k.key.toUpperCase()).join('+') + timesWords(k);
/**
 * Return sends in a chat or a form, Delete deletes, and Space presses whatever has the keyboard: a
 * focused "Send" would go out with it. Each is asked for every time.
 */
export const isRiskyKeys = (k: KeyCombo): boolean => keysRisk(k.key) !== 'none';

/** One control, as the helper reports it. */
export interface UiNode {
  id: string;
  role: string;
  name: string;
  value?: string;
  /** The value is shown on one line but has this many: retyping it as shown would join them. */
  lines?: number;
  /** Such a value with its line breaks written as \n, for the outline: read as spaces, an agent read it again to see them. */
  shown?: string;
  /** A link in a page: where it goes. */
  url?: string;
  disabled?: boolean;
  focused?: boolean;
  /** Children were left out (depth or size): read again with `from` set to this id. */
  more?: boolean;
  /** A sheet: what its cells on the screen hold, a line a row. */
  cells?: string[];
  /** A drop-down in a page: what there is to choose, also while it is closed, and what is chosen now. */
  choices?: { id: string; name: string }[];
  chosen?: string;
}

/** How deep a read inside a container goes: to the deepest id there is (24 parts), at least as deep as a whole read. */
export const insideDepth = (from: string): number => Math.max(SYSTEM_LIMITS.uiDepth, 24 - from.split('.').length);

/** A line that says nothing its parent's does not: a text with the same words, a bullet, a part of a date that is filled in whole. */
function saidAlready(n: UiNode, by: ReadonlyMap<string, UiNode>): boolean {
  if (n.focused || n.more) return false;
  if (n.role === 'text' && !n.value && /^[•◦▪·‣]$/.test(n.name)) return true;
  for (let id = n.id.replace(/\.?\d+$/, ''), near = true; id; id = id.replace(/\.?\d+$/, '')) {
    const up = by.get(id);
    if (!up) continue;
    if (up.role === 'date editor') return true;
    if (near && n.role === 'text' && !n.value && up.name === n.name && !/^(web (page|area)|window|dialog)$/.test(up.role)) return true;
    near = false;
  }
  return false;
}

/** The outline an agent reads: one control a line, indented by depth, capped in bytes. */
export function uiOutline(app: string, title: string, nodes: UiNode[], truncated: boolean): string {
  const lines = [`${app}${title ? ` — ${title}` : ''}`];
  let bytes = lines[0].length;
  let cut = truncated;
  const by = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    if (saidAlready(n, by)) continue;
    const depth = n.id.split('.').length - 1;
    const whole = n.role === 'date editor' && !n.value ? ' (fill it whole: set_value "2027-01-31", or "14:30" for a time)' : '';
    const line = `${'  '.repeat(Math.min(depth, 12))}#${n.id} ${n.role}${n.name ? ` "${n.name}"` : ''}${n.value !== undefined && n.value !== '' ? ` = "${n.shown ?? n.value}"` : ''}${n.choices ? ` (${n.chosen ? `now "${n.chosen}"; ` : ''}choices: ${n.choices.map((c) => `"${c.name}"`).join(', ')})` : ''}${n.lines ? ` (${n.lines}${n.value?.endsWith('…') ? '+' : ''} lines)` : ''}${n.url ? ` → ${n.url}` : ''}${n.disabled ? ' (disabled)' : ''}${n.focused ? ' (focused)' : ''}${n.more ? ' (more inside)' : ''}${whole}${(n.cells ?? []).map((r) => `\n${'  '.repeat(Math.min(depth + 1, 12))}${r}`).join('')}`;
    bytes += Buffer.byteLength(line, 'utf8') + 1;
    if (bytes > SYSTEM_LIMITS.uiBytes) {
      cut = true;
      break;
    }
    lines.push(line);
  }
  if (cut) lines.push('(More than fits: read again with `from` set to a control marked "more inside", or one whose children you need: everything inside it comes in that one read. An open dialog is listed first.)');
  return lines.join('\n');
}

// ---- Screen and pointer (docs/APP-CONTROL-PLAN.md, phase 4): system_ui_point, system_ui_type ----

export const POINTER_ACTIONS = ['click', 'double_click', 'right_click', 'move', 'drag', 'scroll', 'path'] as const;
export type PointerAction = (typeof POINTER_ACTIONS)[number];

export const POINTER_LIMITS = {
  /** A point's x or y: pixels in a screenshot of the window. */
  coord: 32_767,
  /** Lines scrolled by one call, each way. */
  scroll: 50,
  /** Characters typed as keys by system_ui_type (fields take longer text through system_ui_act). */
  text: 2_000,
  /** Points in a `path` (a drawn stroke: mouse down at the first, through each, up at the last). */
  pathPoints: 200,
  /** Points the helper moves through once a path is smoothed. */
  pathSmoothed: 2_000,
};

/**
 * A drawn stroke made smooth: a Catmull-Rom curve through the points, with a point every few pixels, so a drawing
 * app sees a pen moving along a curve rather than jumping corner to corner. The first and last points stay; every
 * point stays inside the box the given points span. Whole pixels; consecutive duplicates dropped.
 */
export function smoothPath(points: readonly (readonly [number, number])[], spacing = 4): [number, number][] {
  const pts = points.map(([x, y]) => [x, y] as [number, number]);
  if (pts.length < 2) return pts.map(([x, y]) => [Math.round(x), Math.round(y)]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const out: [number, number][] = [];
  const push = (x: number, y: number) => {
    const p: [number, number] = [Math.round(Math.min(maxX, Math.max(minX, x))), Math.round(Math.min(maxY, Math.max(minY, y)))];
    const last = out.at(-1);
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const steps = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / spacing));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const at = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      push(at(p0[0], p1[0], p2[0], p3[0]), at(p0[1], p1[1], p2[1], p3[1]));
    }
  }
  const end = pts.at(-1)!;
  push(end[0], end[1]);
  // Never more than the helper takes: thinned evenly, the ends kept.
  if (out.length <= POINTER_LIMITS.pathSmoothed) return out;
  const keep = POINTER_LIMITS.pathSmoothed;
  return Array.from({ length: keep }, (_, i) => out[Math.round((i * (out.length - 1)) / (keep - 1))]);
}
