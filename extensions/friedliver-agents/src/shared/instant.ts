// Instant voice commands: a few short things said after the wake word that need no model at all, matched before
// anything goes to an agent: "scroll down", "scroll up a little", "next tab", "previous tab", "zoom in", "press
// escape", "press control t", "type hello", "open Notepad", "open github.com", "volume 30", "mute", "minimize this
// window", "new tab", "go back", "refresh", "again", "a little more", "click". Each
// becomes one system_* call, run through the same approvals as an agent's (host/voiceRun.ts → AgentCore.bridgeCall), in
// the app that was in front when the person spoke (the Companion says which). Anything else, or a command that cannot
// be done (no app in front, the app isn't installed, a key combination system_ui_keys refuses), goes to the agent as
// before. "Click", "double click" and "right click" act where the person's pointer is, in whichever app is under it
// (system_ui_point at: 'pointer', host/screen.ts); one that cannot be done is said, never handed to an agent, which
// cannot see the pointer. ("Stop" is voice.ts's own and stops the agent.)
import type { PointerHereAction, SystemCall } from '../bridge/protocol';
import { macFolder, macKeys, macPane } from './mac';
import type { MediaKey } from './screenRisk';
import { matchOpenSite } from './sites';
import { isBrowserApp, isDangerousApp, parseKeys, type WindowAction } from './system';

/** The modifiers "press …" takes, as system_ui_keys names them (cmd is Ctrl on Windows there). */
export type PressMod = 'cmd' | 'ctrl' | 'alt' | 'shift';

export type Instant =
  | { kind: 'scroll'; dir: 'up' | 'down'; little: boolean }
  | { kind: 'browser'; action: 'back' | 'forward' | 'address' }
  | { kind: 'tab'; dir: 'next' | 'previous' }
  | { kind: 'zoom'; dir: 'in' | 'out' | 'reset' }
  /** `key`: a name from PRESS_KEYS' values, or one letter or digit (only with a modifier other than shift). */
  | { kind: 'press'; mods: PressMod[]; key: string }
  | { kind: 'type'; text: string }
  /** `the`: said as "the calculator", so perhaps a thing and no app: only an app of exactly that name counts. */
  | { kind: 'open'; app: string; the?: true; site?: string }
  /** A web address said as one ("open github.com"): always https unless http:// was said. */
  /** `in`: the browser they named. */
  | { kind: 'site'; url: string; in?: string }
  /** The computer's own volume, whatever is in front. */
  | { kind: 'volume'; to: number | 'up' | 'down' | 'mute' | 'unmute' }
  /** The front window of the app in front. */
  | { kind: 'window'; action: WindowAction; app?: string }
  /** A Mac keyboard's own keys: what plays, and the screen's brightness. */
  | { kind: 'media'; key: MediaKey }
  /** The Mac's own look and Wi-Fi. */
  | { kind: 'setting'; name: 'dark_mode' | 'wifi'; on: boolean }
  /** A new folder in one of the person's own folders, or in a folder there. */
  | { kind: 'folder'; path: string }
  /** One file, named whole, given a new name or put in a folder; `to` is the new name or that folder. */
  | { kind: 'file'; do: 'rename' | 'move'; path: string; to: string }
  /** A picture of the whole screen, kept in a folder. */
  | { kind: 'shot'; to: string }
  /** In a browser only: the same keys do other things elsewhere (F5 writes the time in Notepad and starts a debugger). */
  | { kind: 'browse'; go: 'back' | 'forward' | 'refresh' | 'new_tab' | 'reopen_tab'; app?: string }
  /** A few keys that mean the same in nearly every app; never in a terminal, where Ctrl+C stops what runs. */
  | { kind: 'edit'; do: 'undo' | 'redo' | 'copy' | 'paste' | 'select_all' | 'find' }
  /** The top or the end of what is in front. */
  | { kind: 'ends'; to: 'top' | 'bottom' }
  /** An app that runs already, brought to the front. */
  | { kind: 'focus'; app: string }
  /** On a Mac: a page of System Settings, a folder, or keys every Mac app knows (shared/mac.ts). Elsewhere the agent's. */
  | { kind: 'mac'; pane?: string; folder?: string; keys?: string }
  | { kind: 'again' }
  | { kind: 'more'; little: boolean }
  /** Where the person's pointer is: the app under it decides, not the app in front. */
  | { kind: 'click'; action: PointerHereAction };

const words = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Said around a command without changing it. */
const POLITE = /^(?:(?:ok(?:ay)?|now|please|and|then|just|can you|could you)\s+)*(.*?)(?:\s+(?:please|now|thanks|thank you))*$/;
/** "open the settings", "open it", "open a new file": requests for the agent, not an app's name. */
const NOT_APPS = new Set(['the', 'a', 'an', 'my', 'it', 'this', 'that', 'these', 'those', 'new', 'file', 'files', 'folder', 'tab', 'window', 'settings', 'up', 'some', 'all', 'and']);

/** "The report", "my email": a thing to find, not an app, when it is the whole name. */
const THINGS = new Set(['document', 'documents', 'report', 'page', 'link', 'image', 'picture', 'photo', 'spreadsheet', 'sheet', 'same', 'other', 'last', 'first', 'next', 'latest', 'one', 'email', 'message', 'website', 'site', 'app', 'program', 'door']);

/** POLITE's lead, on the words as said (case and punctuation kept): "Okay, type …", "Please open github.com". */
const LEAD = /^(?:(?:ok(?:ay)?|now|please|and|then|just|can you|could you)\b[\s,]*)+/i;
/** POLITE's tail, on the words as said, with the full stop speech recognition ends a sentence with. */
const TAIL = /(?:[\s,]+(?:please|now|thanks|thank you))*[\s.!?,]*$/i;

/** The most characters "type …" types without a model: anything longer is the agent's. */
export const TYPE_MAX = 80;
/**
 * Unquoted text that starts with one of these reads as a task ("type a summary of this page", "type my address", "type
 * check the project").
 */
const TYPE_TASK_START = new Set(['check', 'checking', 'a', 'an', 'the', 'some', 'any', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'these', 'those', 'it', 'them', 'me', 'something', 'anything', 'everything', 'what', 'whatever', 'how', 'why', 'out', 'up', 'down', 'in', 'into', 'back', 'all']);
/**
 * …or says where, about what or for whom ("hello in the search box", "notes about the meeting", "a reply for me"), or
 * goes on to another step ("hello and press enter", "hi, then send it").
 */
const TYPE_TASK_INSIDE = /\b(?:(?:in|into|on|onto|inside|of|about|from) (?:the|this|that|these|those|my|your|our|their|his|her|its|it|a|an)\b|for me\b|and then\b|(?:and|then) (?:press|hit|send|submit|click|save|close|open|type|go)\b)/i;
// Control characters and direction overrides: never typed (protocol.ts parsePointer refuses them for system_ui_type).
// eslint-disable-next-line no-control-regex
const UNTYPABLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

/**
 * "type <text>": the text, or undefined when it is the agent's. Quoted text ("type 'a summary'") is always typed as
 * said; unquoted text is typed unless it reads like a task: it starts with a word in TYPE_TASK_START, or has a phrase
 * TYPE_TASK_INSIDE finds. Either way at most TYPE_MAX characters, one line. One full stop at the end of unquoted text
 * is dropped (speech recognition adds it); other punctuation is kept.
 */
function matchType(raw: string): string | undefined {
  const m = /^type\s+(.+)$/is.exec(raw.trim().replace(LEAD, ''));
  if (!m) return undefined;
  const body = m[1].trim();
  // Only quotes and stops ('type ""'): nothing to type.
  if (/^[\s"“”'‘’.!?]*$/.test(body)) return undefined;
  const quoted = /^["“'‘](.+)["”'’][.!?]?$/s.exec(body);
  let text: string;
  if (quoted) text = quoted[1].trim();
  else {
    text = body.replace(/(?<!\.)\.$/, '').trim();
    const first = text.toLowerCase().replace(/[^\p{L}\p{N}' ].*$/u, '').split(' ')[0];
    if (TYPE_TASK_START.has(first) || TYPE_TASK_INSIDE.test(text)) return undefined;
  }
  return text && text.length <= TYPE_MAX && !UNTYPABLE.test(text) ? text : undefined;
}

/**
 * Top-level domains "open <site>" takes, a fixed list of common ones. Some that are also common file name endings are
 * left out (.md, .py, .sh, .rs, .pl, .ps, .zip, .mov), so "open readme.md" is not taken for a website.
 */
const SITE_TLDS = new Set(['com', 'org', 'net', 'edu', 'gov', 'mil', 'int', 'io', 'dev', 'app', 'ai', 'co', 'me', 'info', 'biz', 'xyz', 'tech', 'site', 'online', 'store', 'shop', 'blog', 'news', 'page', 'cloud', 'design', 'gg', 'tv', 'fm', 'ly',
  'us', 'uk', 'ca', 'au', 'nz', 'ie', 'de', 'fr', 'es', 'it', 'nl', 'be', 'ch', 'at', 'se', 'no', 'fi', 'dk', 'pt', 'cz', 'gr', 'ru', 'ua', 'tr', 'il', 'in', 'jp', 'cn', 'kr', 'tw', 'hk', 'sg', 'my', 'id', 'th', 'vn', 'ph', 'br', 'mx', 'ar', 'cl', 'za', 'eu', 'ae', 'sa', 'pk', 'ng', 'ke', 'eg']);
/** A host and an optional path, said as one word: "github.com", "www.example.co.uk/path", "https://example.com". */
const SITE = /^(?:(https?):\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24}))(\/[\w\-.~/%?=&#+]*)?$/i;

/** "open github.com", "go to example.com/path", "visit amazon dot com": the https URL, or undefined. */
function matchSite(raw: string): string | undefined {
  const m = /^(?:open|go to|visit)\s+(.+)$/is.exec(raw.trim().replace(LEAD, ''));
  if (!m) return undefined;
  const where = m[1].replace(TAIL, '').replace(/\s+dot\s+/gi, '.');
  const s = SITE.exec(where);
  if (!s || !SITE_TLDS.has(s[3].toLowerCase())) return undefined;
  try {
    const url = new URL(`${(s[1] ?? 'https').toLowerCase()}://${s[2].toLowerCase()}${s[4] ?? ''}`);
    return url.username || url.password ? undefined : url.href;
  } catch {
    return undefined;
  }
}

/** The keys "press …" names, said → system_ui_keys' name ('backspace' and 'delete' are resolved per platform). */
const PRESS_KEYS: Readonly<Record<string, string>> = {
  enter: 'return', return: 'return', escape: 'escape', esc: 'escape', tab: 'tab', space: 'space', spacebar: 'space', 'space bar': 'space',
  backspace: 'backspace', 'back space': 'backspace', delete: 'delete', del: 'delete',
  up: 'up', down: 'down', left: 'left', right: 'right', 'up arrow': 'up', 'down arrow': 'down', 'left arrow': 'left', 'right arrow': 'right',
  'arrow up': 'up', 'arrow down': 'down', 'arrow left': 'left', 'arrow right': 'right',
  'page up': 'pageup', pageup: 'pageup', 'page down': 'pagedown', pagedown: 'pagedown', home: 'home', end: 'end',
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, `f${i + 1}`])),
};
const PRESS_MODS: Readonly<Record<string, PressMod>> = { control: 'ctrl', ctrl: 'ctrl', command: 'cmd', cmd: 'cmd', shift: 'shift', alt: 'alt', option: 'alt' };

/** "press escape", "hit enter", "press control shift t": the keys, or null for anything else ("press the button"). */
function matchPress(said: string): Instant | null {
  const m = /^(?:press|hit) (?:the )?(.+?)(?: key)?$/.exec(said);
  if (!m) return null;
  const parts = m[1].split(' ');
  const mods: PressMod[] = [];
  while (parts.length > 1 && Object.hasOwn(PRESS_MODS, parts[0])) {
    const mod = PRESS_MODS[parts.shift()!];
    if (!mods.includes(mod)) mods.push(mod);
  }
  const named = parts.join(' ');
  if (Object.hasOwn(PRESS_KEYS, named)) return { kind: 'press', mods, key: PRESS_KEYS[named] };
  // One letter or digit only in a combination ("control t"): bare, it is text, and typing is "type …".
  if (/^[a-z0-9]$/.test(named) && mods.some((x) => x !== 'shift')) return { kind: 'press', mods, key: named };
  return null;
}

/** Volumes said as a word: speech recognition writes most as digits. */
const LEVELS: Readonly<Record<string, number>> = { zero: 0, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, half: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, 'a hundred': 100, 'one hundred': 100, full: 100, max: 100, maximum: 100 };

/** "volume 30", "turn it up", "mute". "Mute me" (a call's microphone) and "mute the video" (its own sound) are the agent's. */
function matchVolume(said: string): Instant | null {
  let m = /^(mute|unmute)(?: (?:the |my )?(?:sound|volume|audio|computer|pc|laptop|mac))?$/.exec(said);
  if (m) return { kind: 'volume', to: m[1] as 'mute' | 'unmute' };
  m = /^(?:(?:set|turn|change|put|make) )?(?:the )?(?:volume|sound)(?: (?:up|down))?(?: (?:to|at))? (\d{1,3}|[a-z ]+?)(?: percent)?$/.exec(said);
  if (m) {
    const level = /^\d+$/.test(m[1]) ? Number(m[1]) : Object.hasOwn(LEVELS, m[1]) ? LEVELS[m[1]] : NaN;
    if (level >= 0 && level <= 100) return { kind: 'volume', to: level };
  }
  const little = '(?: a (?:little|bit|little bit))?';
  for (const [to, turn, more, word] of [['up', 'up', 'increase|raise', 'louder'], ['down', 'down', 'decrease|lower|reduce', 'quieter|softer']] as const)
    if (new RegExp(`^(?:(?:turn )?(?:(?:the )?(?:volume|sound)|it) ${turn}|turn ${turn} (?:the )?(?:volume|sound)|(?:${more}) (?:the )?(?:volume|sound)|(?:make it )?(?:${word}))${little}$`).test(said) && said !== `it ${turn}`) return { kind: 'volume', to };
  return null;
}

/** "minimize this window", "maximize it", "move this window to the left". Full screen only of "the window": of a film, it is the player's own. */
function matchWindow(said: string): Instant | null {
  const it = '(?:(?:this|the|my) window|this|it|window)';
  let m = new RegExp(`^(minimi[sz]e|maximi[sz]e)(?: ${it})?$`).exec(said);
  if (m) return { kind: 'window', action: m[1].startsWith('min') ? 'minimize' : 'maximize' };
  const quit = /^quit (?:the )?([\p{L}\p{N}' ]{2,30}?)(?: app)?$/u.exec(said);
  const gone = quit && !/^(?:this|that|it|me|now|talking|listening|working|without|maya|friedliver|fried liver|companion)\b/.test(quit[1]) && anApp(quit[1]);
  if (gone) return { kind: 'window', action: 'quit', app: gone };
  // "Minimise Chrome": that app's window, whichever is in front.
  const one = /^(minimi[sz]e|maximi[sz]e|hide) (?:the )?([\p{L}\p{N}' ]{2,30}?) (?:window|app)$/u.exec(said) ?? /^(minimi[sz]e|maximi[sz]e|hide) (?!the )([\p{L}\p{N}' ]{2,30})$/u.exec(said);
  const app = one && anApp(one[2]);
  if (app) return { kind: 'window', action: one[1].startsWith('max') ? 'maximize' : 'minimize', app };
  if (/^restore (?:(?:this|the|my) )?window$/.test(said)) return { kind: 'window', action: 'restore' };
  if (/^(?:make|put) (?:this|the|my) window (?:in )?full ?screen$|^full ?screen (?:this|the|my) window$/.test(said)) return { kind: 'window', action: 'full_screen' };
  m = new RegExp(`^(?:(?:snap|tile) (?:${it} )?|(?:move|put) (?:this|the|my) window )(?:to |on )?(?:the )?(left|right)(?: (?:side|half))?$`).exec(said);
  return m ? { kind: 'window', action: m[1] === 'left' ? 'tile_left' : 'tile_right' } : null;
}

/** "go back", "refresh the page", "new tab", "reopen the closed tab". */
function matchBrowse(said: string): Instant | null {
  const m = /^(?:go |page )(back|forward)(?: (?:a|one) page)?$/.exec(said);
  if (m) return { kind: 'browse', go: m[1] as 'back' | 'forward' };
  if (/^(?:refresh|reload)(?: (?:(?:the|this) )?(?:page|tab|site|website))?$/.test(said)) return { kind: 'browse', go: 'refresh' };
  const tab = /^(?:open |make )?(?:a )?new (?:browser |empty |blank )?tab(?: in (?:the |my )?([\p{L}\p{N} ]{2,30}))?$/u.exec(said);
  if (tab) return { kind: 'browse', go: 'new_tab', ...(tab[1] && tab[1] !== 'browser' ? { app: named(tab[1]) } : {}) };
  return /^(?:reopen|open) (?:the )?(?:last )?closed tab$|^reopen (?:the |that )?(?:last )?tab$/.test(said) ? { kind: 'browse', go: 'reopen_tab' } : null;
}

/** "Undo", "copy that", "select all", "open the find bar": only said alone. "Undo that" may mean a whole task: the agent's. */
const EDITS: readonly [RegExp, Extract<Instant, { kind: 'edit' }>['do']][] = [
  [/^undo$/, 'undo'],
  [/^redo$/, 'redo'],
  [/^copy(?: (?:that|this|it))?$/, 'copy'],
  [/^paste(?: (?:that|this|it))?(?: here)?$/, 'paste'],
  [/^select (?:all|everything)$/, 'select_all'],
  [/^(?:open |show )?(?:the )?find bar$|^(?:find|search) (?:on|in) (?:this|the) page$/, 'find'],
];
function matchEdit(said: string): Instant | null {
  for (const [re, does] of EDITS) if (re.test(said)) return { kind: 'edit', do: does };
  const m = /^(?:scroll|go|jump) (?:all the way )?(?:to the |back to the )?(top|bottom|very top|very bottom)(?: of (?:the|this) page)?$/.exec(said);
  return m ? { kind: 'ends', to: m[1].endsWith('top') ? 'top' : 'bottom' } : null;
}

/** "My desktop", "the Bench folder on my desktop", "Trips in the Work folder in Documents": that folder, or undefined where it is not said whole. */
const HOMES = '(?:the |my )?(desktop|documents|downloads|pictures|movies|music)(?: folder)?';
function placeSaid(raw: string): string | undefined {
  const m = new RegExp(`^(.*?)${HOMES}$`, 'i').exec(raw.trim().replace(/[.!]$/, ''));
  if (!m) return undefined;
  const inside: string[] = [];
  for (let rest = m[1].trim(); rest; ) {
    const f = /^(?:the |my )?["“'‘]?([^"”'’“‘/\\:*?<>|]{1,60}?)["”'’]? folder (?:on|in|inside|inside of|of|from)(?: (.+))?$/i.exec(rest);
    if (!f || / folder\b/i.test(f[1]) || /^(?:a|an|new|same|other|last|this|that|it)\b/i.test(f[1])) return undefined;
    inside.unshift(f[1]);
    rest = (f[2] ?? '').trim();
  }
  return ['~', m[2][0].toUpperCase() + m[2].slice(1).toLowerCase(), ...inside].join('/');
}
/** A file's whole name, with its ending: "budget.csv", "my notes.txt". */
const FILE = '["“\'‘]?([^"”\'’“‘/\\\\:*?<>|]{1,80}\\.[a-z0-9]{1,8})["”\'’]?';

/**
 * "Rename a.txt to b.txt in the Bench folder on my desktop", "move a.txt into the Target folder in the Bench folder on my
 * desktop" (from that Bench folder, unless another is said), "take a screenshot and save it in …", on the words as said.
 * Where the place, the file or its ending is left out, or more is asked, it is the agent's.
 */
function matchFile(raw: string): Instant | null {
  const text = raw.trim().replace(LEAD, '').replace(TAIL, '');
  const shot = /^(?:take|grab|make) (?:a )?screen ?shot(?: of (?:the |my )?(?:whole |full |entire )?screen)?,? (?:and )?(?:(?:save|put|store|keep) it )?(?:in|on|to|into) (.+?)(?: (?:as|called|named) ["“]?([^"”/\\:*?<>|]{1,60}?)(?:\.png)?["”]?)?$/i.exec(text);
  const kept = shot && placeSaid(shot[1]);
  // Another ending ("as shot.jpg") is another kind of picture: the agent's.
  if (kept && !/\.[a-z0-9]{2,5}$/i.test(shot[2] ?? '')) return { kind: 'shot', to: shot[2] ? `${kept}/${shot[2]}.png` : kept };
  const name = new RegExp(`^rename (?:the )?(?:file )?${FILE} (?:to|as) ${FILE} (?:on|in|inside) (.+)$`, 'i').exec(text);
  if (name) {
    const at = placeSaid(name[3]);
    return at ? { kind: 'file', do: 'rename', path: `${at}/${name[1]}`, to: name[2] } : null;
  }
  const first = new RegExp(`^rename (?:the )?(?:file )?${FILE} (?:on|in|inside) (.+?) (?:to|as) ${FILE}$`, 'i').exec(text);
  if (first) {
    const at = placeSaid(first[2]);
    return at ? { kind: 'file', do: 'rename', path: `${at}/${first[1]}`, to: first[3] } : null;
  }
  const moved = new RegExp(`^(?:move|drag|put) (?:the )?(?:file )?${FILE}(?: from (.+?))? (?:to|into|in|inside) (.+)$`, 'i').exec(text);
  if (!moved) return null;
  const to = placeSaid(moved[3]);
  const from = moved[2] ? placeSaid(moved[2]) : to?.split('/').slice(0, -1).join('/');
  return to && from && from !== '~' ? { kind: 'file', do: 'move', path: `${from}/${moved[1]}`, to } : null;
}

const named = (app: string): string => app.trim().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
/** A few words that can be an app's name, as one; undefined for a thing ("the report", "all windows", "every tab"). */
function anApp(text: string): string | undefined {
  const app = text.trim();
  const first = app.split(' ')[0];
  return !app || app.split(' ').length > 3 || NOT_APPS.has(first) || THINGS.has(app) || /\b(?:every|everything|all|both|windows?|tabs?|apps?|screen|page|file|folder|in|on|with|and|to|for|from|of)\b/.test(app) ? undefined : named(app);
}

/** "Pause the video", "next song", "turn the brightness down": a Mac keyboard's own keys. */
const MEDIA: readonly [RegExp, MediaKey][] = [
  [/^lock (?:(?:the|my|this) )?(?:screen|mac|computer|laptop)$/, 'lock_screen'],
  [/^(?:put (?:the|my|this) (?:mac|computer|laptop) to sleep|sleep (?:the|my|this) (?:mac|computer|laptop))$/, 'sleep_computer'],
  [/^(?:pause|resume|unpause)(?: (?:the |this |my )?(?:video|song|music|track|movie|film|playback|podcast|it))?(?: (?:(?:that is|that's|which is) )?playing)?(?: (?:in|on) [\p{L} ]{2,20})?$|^play pause$/u, 'play_pause'],
  [/^(?:play |skip to )?(?:the )?next (?:song|track)$|^skip (?:this |the )?(?:song|track)$/, 'next_track'],
  [/^(?:play |go back to )?(?:the )?(?:previous|last) (?:song|track)$/, 'previous_track'],
  [/^(?:turn|put) (?:the |my )?(?:screen )?brightness up(?: a (?:little|bit))?$|^turn up (?:the |my )?(?:screen )?brightness(?: a (?:little|bit))?$|^(?:increase|raise) (?:the |my )?(?:screen )?brightness$|^(?:make (?:the |my )?screen )?brighter$/, 'brightness_up'],
  [/^(?:turn|put) (?:the |my )?(?:screen )?brightness down(?: a (?:little|bit))?$|^turn down (?:the |my )?(?:screen )?brightness(?: a (?:little|bit))?$|^(?:decrease|lower|reduce|dim) (?:the |my )?(?:screen )?(?:brightness|screen)$|^(?:make (?:the |my )?screen )?(?:dimmer|darker)$/, 'brightness_down'],
];

/** "Create a folder called Trips on my desktop", on the words as said: the name keeps its case. Only where the place is said. */
function matchFolder(raw: string): Instant | null {
  const m = /^(?:create|make|add) (?:a |an )?(?:new |empty )*folder (?:called |named )?(?:["“'‘]([^"”/\\:*?<>|]{1,60})["”'’]|([^"”/\\:*?<>|]{1,60}?)) (?:on|in|inside) (.+)$/i.exec(raw.trim().replace(LEAD, '').replace(TAIL, ''));
  // "Fresh in the Bench folder on my Desktop" is Fresh, in Bench. A name with an "in" of its own, not in quotes, is the agent's.
  const at = m && placeSaid(m[3]);
  const name = m?.[1] ?? m?.[2] ?? '';
  return at && !/^(?:for|with|and|in|on)\b/i.test(name) && !/[. ]$/.test(name) ? { kind: 'folder', path: `${at}/${name}` } : null;
}

/** "Switch to Chrome": an app's name, never a mode, a tab, a theme or an account. */
function matchFocus(said: string): Instant | null {
  const app = /^switch (?:back )?to ([\p{L}\p{N}' ]{2,30})$/u.exec(said)?.[1].trim();
  if (!app || app.split(' ').length > 3 || NOT_APPS.has(app.split(' ')[0]) || /\b(?:mode|tab|window|theme|account|user|profile|screen|desktop|view|page|chat|agent|model|dark|light|in|on|with|and|for|from)\b/.test(app)) return null;
  return { kind: 'focus', app: app.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) };
}

/** "Wi-Fi settings", "open my downloads", "take a screenshot": what a Mac does the same everywhere. */
function matchMac(said: string): Instant | null {
  const pane = macPane(said.replace(/^(?:open|show(?: me)?|go to|take me to|bring up) (?:up )?(?:(?:the|my) )?/, ''));
  if (pane) return { kind: 'mac', pane: `${pane.name} settings` };
  const folder = macFolder(said);
  if (folder) return { kind: 'mac', folder };
  const wifi = /^(?:turn|switch) (on|off) (?:the |my )?wi ?fi$|^(?:turn|switch) (?:the |my )?wi ?fi (on|off)$|^wi ?fi (on|off)$/.exec(said);
  if (wifi) return { kind: 'setting', name: 'wifi', on: (wifi[1] ?? wifi[2] ?? wifi[3]) === 'on' };
  // Only with the Mac named: "dark mode" alone is FriedLiver's own look (shared/ownSettings.ts).
  const look = /^(?:(?:turn|switch) (on|off) |(?:put|switch|set|change) (?:the|my|this) (?:mac|computer|laptop) (?:to|in|into) |use )?(dark|light) mode(?: (?:on|for) (?:the|my|this) (mac|computer|laptop))?$/.exec(said);
  if (look && (look[3] || /^(?:put|switch|set|change) (?:the|my|this) /.test(said))) return { kind: 'setting', name: 'dark_mode', on: (look[2] === 'dark') !== (look[1] === 'off') };
  const keys = macKeys(said);
  return keys ? { kind: 'mac', keys } : null;
}

/** Said to her, or to anyone, before the command itself: "Hey Maya, …", "bro …", "um, …". */
const CALLED = /^(?:(?:(?:hey|hi|hello|ok|okay)[\s,.!]+)?(?:maya|bro|buddy|dude|man|yaar|bhai)\b[\s,.!]*|(?:hey|um+|uh+|so|well|hi|hello)\b[\s,.!]+)+(?=\S)/i;

/** The command these words are, or null for anything else. */
export function matchInstant(spoken: string): Instant | null {
  const text = spoken.trim().replace(CALLED, '');
  // On the words as said: what is typed keeps its case and punctuation, and a web address its dots.
  const typed = matchType(text);
  if (typed !== undefined) return { kind: 'type', text: typed };
  const made = matchFolder(text) ?? matchFile(text);
  if (made) return made;
  const url = matchSite(text);
  if (url) return { kind: 'site', url };
  // Two sentences are a request, never one command: "Open Notes. Type hello." opened an app named "Notes Type Hello".
  if (/[.!?…]+\s+\S/.test(text.trim())) return null;
  const said = (POLITE.exec(words(text))?.[1] ?? '').trim();
  if (!said || said.split(' ').length > 10) return null;
  const mac = matchMac(said);
  if (mac) return mac;
  const media = MEDIA.find(([re]) => re.test(said));
  if (media) return { kind: 'media', key: media[1] };
  const own = matchVolume(said) ?? matchWindow(said) ?? matchBrowse(said) ?? matchEdit(said) ?? matchFocus(said);
  if (own) return own;
  if (said.split(' ').length > 6 && !matchOpenSite(said)) return null;
  let m = /^(?:scroll|page|go) (down|up)(?: (?:a (?:little|bit)|a little bit|slightly))?$/.exec(said);
  if (m) return { kind: 'scroll', dir: m[1] as 'up' | 'down', little: / (?:little|bit)$|slightly$/.test(said) };
  m = /^(?:go to |switch to )?(?:the )?(next|previous|prev|last) tab$/.exec(said);
  if (m) return { kind: 'tab', dir: m[1] === 'next' ? 'next' : 'previous' };
  m = /^zoom (in|out)(?: (?:a (?:little|bit)|a little bit|more))?$/.exec(said);
  if (m) return { kind: 'zoom', dir: m[1] as 'in' | 'out' };
  if (/^(?:reset (?:the )?zoom|zoom reset|reset zoom level)$/.test(said)) return { kind: 'zoom', dir: 'reset' };
  if (/^(?:focus|select) (?:the )?address bar$/.test(said)) return { kind: 'browser', action: 'address' };
  m = /^go (back|forward) (?:in (?:the )?browser|one page)$/.exec(said);
  if (m) return { kind: 'browser', action: m[1] === 'back' ? 'back' : 'forward' };
  const press = matchPress(said);
  if (press) return press;
  if (/^(?:again|do (?:it|that) again|one more time|same again|repeat(?: that)?)$/.test(said)) return { kind: 'again' };
  // "Click", "left click", "double click", "right click", with "here" at most: "click the button" names a thing, for the agent.
  m = /^(?:(left|double|right) )?click(?: here)?$/.exec(said);
  if (m) return { kind: 'click', action: m[1] === 'double' ? 'double_click' : m[1] === 'right' ? 'right_click' : 'click' };
  m = /^(?:(a little|a bit|a little bit|a lot|much|some) )?more$/.exec(said);
  if (m) return { kind: 'more', little: !!m[1] && /little|bit/.test(m[1]) };
  const site = matchOpenSite(said);
  if (site?.app) return { kind: 'open', app: site.app, site: site.url };
  if (site) return { kind: 'site', url: site.url, ...(site.in ? { in: site.in } : {}) };
  if (/^(?:open|launch|start|go to) (?:up )?(?:my )?(?:windows |system |computer |pc )?settings$/.test(said)) return { kind: 'open', app: 'Settings' };
  // Its name starts with a word that otherwise means a request ("open file …").
  if (/^(?:open|launch|start) (?:the )?(?:file|windows) explorer$/.test(said)) return { kind: 'open', app: 'File Explorer' };
  // ("Opened Chrome": the "open" runs into the name when it is said fast. "… for me" is no part of a name.)
  m = /^(?:open(?:ed)?(?: up)?|launch|start(?: up)?|fire up|bring up) ([\p{L}\p{N}' ]{2,30}?)(?: for me)?$/u.exec(said);
  if (m) {
    // "Open the calculator", "start my browser": the word before a name, unless what follows is no app either ("the file").
    const the = /^(?:the|my) (?=\S)/.exec(m[1].trim());
    const app = m[1].trim().slice(the?.[0].length ?? 0);
    const first = app.split(' ')[0];
    if (!NOT_APPS.has(first) && !(the && (THINGS.has(app) || /^(?:same|other|last|first|next|latest|new) /.test(app))) && app.split(' ').length <= 3 && !/ (?:in|on|with|and|to|for|from) /.test(` ${app} `)) return { kind: 'open', app: (POLITE.exec(app)?.[1] ?? app).replace(/\b\p{L}/gu, (c) => c.toUpperCase()), ...(the ? { the: true as const } : {}) };
  }
  return null;
}

/** The browser the person uses, where they named none. */
export const THEIR_BROWSER = 'browser';

/** Folders, as the person said them, that must be there already: one heard wrong is never made, the agent looks instead. */
export function instantNeeds(did: Instant): string[] {
  const up = (p: string) => p.split('/').slice(0, -1).join('/');
  const all = did.kind === 'folder' ? [up(did.path)] : did.kind === 'file' ? [up(did.path), ...(did.do === 'move' ? [did.to] : [])] : did.kind === 'shot' ? [/\.png$/.test(did.to) ? up(did.to) : did.to] : [];
  return all.filter((p) => p.split('/').length > 2);
}

/** What a browser takes for each: [Windows and Linux, Mac]. */
const BROWSE_KEYS = { back: ['alt+left', 'cmd+['], forward: ['alt+right', 'cmd+]'], refresh: ['f5', 'cmd+r'], new_tab: ['ctrl+t', 'cmd+t'], reopen_tab: ['ctrl+shift+t', 'cmd+shift+t'] } as const;

/** The same, in any app but a terminal. */
const EDIT_KEYS = { undo: ['ctrl+z', 'cmd+z'], redo: ['ctrl+y', 'cmd+shift+z'], copy: ['ctrl+c', 'cmd+c'], paste: ['ctrl+v', 'cmd+v'], select_all: ['ctrl+a', 'cmd+a'], find: ['ctrl+f', 'cmd+f'] } as const;
/** Terminals by name, besides system.ts isDangerousApp's. */
const TERMINALS = /term(?:inal)?(?:\d|-|$)|konsole|kitty|alacritty|ghostty|wezterm|tilix|tabby|warp|\bfoot\b|\brio\b|guake|yakuake|putty|hyper/i;
const runsCommands = (app: string): boolean => isDangerousApp(app) || TERMINALS.test(app);
/** Editors with a terminal in them, by app or process name. */
const HAS_TERMINAL = /^(?:code(?: - insiders)?|visual studio code|vscodium|codium|cursor|windsurf|antigravity|friedliver|zed|idea(?:64)?|pycharm(?:64)?|webstorm(?:64)?)(?:\.exe)?$/i;
const ENDS_KEYS = { top: ['ctrl+home', 'cmd+up'], bottom: ['ctrl+end', 'cmd+down'] } as const;

const hostOf = (url: string): string => url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/.*$/, '');

/** What the helper says of a window once it is where it was asked to be (system.ts windowWords), and how that is said aloud. */
const PLACED: Readonly<Partial<Record<WindowAction, [RegExp, string]>>> = {
  minimize: [/window is minimized\./, 'Minimized.'],
  maximize: [/, the whole screen;/, 'Maximized.'],
  full_screen: [/, full screen;/, 'Full screen.'],
  tile_left: [/, the left half;/, 'On the left.'],
  tile_right: [/, the right half;/, 'On the right.'],
  quit: [/ has quit\.$/, 'It has quit.'],
};

/** A tool's answer as it may be said aloud: its first line, without what is meant for an agent (tools, ids, a window's title). */
export function aloud(result: string): string {
  const line = result.replace(/\((?=[^()]*\p{L})(?:[^()]|\([^()]*\))*\)/gu, '').split('\n').find((l) => l.trim()) ?? '';
  const kept = line.split(/(?<=[.!?])\s+/).filter((s) => !/\b(?:system|browser)_\w+|\bnext step\b|^(?:read|take|look|wait|check)\b/i.test(s)).join(' ');
  return kept.replace(/\s+([.,:;])/g, '$1').replace(/\s{2,}/g, ' ').trim().slice(0, 200) || 'Done.';
}

/** The app's own way to write its name ("TextEdit", heard as "Textedit"), as the result has it. */
const asNamed = (app: string, result: string): string => {
  const own = result.slice('Opened '.length, 'Opened '.length + app.length);
  return own.toLowerCase() === app.toLowerCase() ? own : app;
};

/**
 * What Maya says after an instant command: short, and only what the result shows. Undefined for those whose result is
 * only that the keys were sent.
 */
export function instantSaid(did: Instant, result: string): string | undefined {
  if (did.kind === 'volume') {
    const m = /Volume (\d+) of 100(, muted)?\./.exec(result);
    return m ? (m[2] ? 'Muted.' : `Volume ${m[1]}.`) : undefined;
  }
  if (did.kind === 'type') return /^Typed \d+ characters\b[^.]*, and read back: the field holds (?:them|it)\.?\s*$/.test(result) ? 'Typed.' : undefined;
  if (did.kind === 'mac') return did.keys === 'cmd+shift+3' ? 'I pressed the screenshot keys: it goes to your Desktop.' : did.pane ? `Here are the ${did.pane}.` : did.folder ? `Here is ${did.folder.slice(2)}.` : 'Done.';
  if (did.kind === 'setting') return /^Done: /.test(result) ? (did.name === 'wifi' ? `Wi-Fi is ${did.on ? 'on' : 'off'}.` : `Your Mac is in ${did.on ? 'dark' : 'light'} mode.`) : undefined;
  if (did.kind === 'media') return /^Pressed /.test(result) ? (did.key === 'lock_screen' ? 'I pressed lock.' : did.key === 'sleep_computer' ? 'I asked your Mac to sleep.' : did.key === 'play_pause' ? 'I pressed play/pause.' : did.key.startsWith('brightness') ? 'I pressed the brightness key.' : 'I skipped it.') : undefined;
  if (did.kind === 'open' && /^Opened /.test(result)) return /: its window is up/.test(result) ? `${asNamed(did.app, result)} is open.` : `I opened ${asNamed(did.app, result)}.`;
  if (did.kind === 'open' && / is still starting: /.test(result)) return `${did.app} is still starting.`;
  if (did.kind === 'site' && /^Opened /.test(result)) return /still (?:starting|loading)/.test(result) ? `I opened ${hostOf(did.url)}. It is still loading.` : `Opened ${hostOf(did.url)}.`;
  if (did.kind === 'file' && (did.do === 'rename' ? /^Renamed to / : /^Moved to /).test(result)) return did.do === 'rename' ? `Renamed it to ${did.to}.` : `Moved ${did.path.split('/').pop()} to ${did.to.split('/').pop()}.`;
  if (did.kind === 'shot' && /^Saved the screenshot as /.test(result)) return `Saved the screenshot in ${did.to.split('/').at(/\.png$/.test(did.to) ? -2 : -1)}.`;
  if (did.kind === 'folder') return /^Created /.test(result) ? `Made the folder ${did.path.split('/').pop()}.` : undefined;
  if (did.kind !== 'window') return undefined;
  const placed = PLACED[did.action];
  if (placed) return placed[0].test(result) ? placed[1] : "I tried, but the window isn't quite where you asked.";
  return /^Done: /.test(result) ? 'Done.' : undefined;
}

/**
 * The system_* call for a command in the app in front (`front`: its process name on Windows, its name on the Mac), or for
 * a click, where the pointer is. `last` is the previous instant command, for "again" and "a little more". `mac`: the
 * editor runs on a Mac, where zooming is Cmd and the Delete key is the one that deletes backwards. Undefined when it
 * cannot be done here.
 */
export function instantCall(cmd: Instant, front: string | undefined, last?: Instant, mac = false): { call: SystemCall; did: Instant } | undefined {
  if (cmd.kind === 'again') return last && last.kind !== 'again' && last.kind !== 'more' ? instantCall(last, front, undefined, mac) : undefined;
  if (cmd.kind === 'more') {
    if (last?.kind === 'scroll') return instantCall({ ...last, little: cmd.little }, front, undefined, mac);
    if (last?.kind === 'volume' && (last.to === 'up' || last.to === 'down')) return instantCall(last, front, undefined, mac);
    // "Zoom in", "more": one more step the same way.
    return last?.kind === 'zoom' && last.dir !== 'reset' ? instantCall(last, front, undefined, mac) : undefined;
  }
  if (cmd.kind === 'open') return { call: { tool: 'system_open', app: mac && cmd.app === 'Settings' ? 'System Settings' : cmd.app }, did: cmd };
  if (cmd.kind === 'site') return { call: { tool: 'system_open', url: cmd.url, ...(cmd.in ? { in: cmd.in } : {}) }, did: cmd };
  if (cmd.kind === 'volume') return { call: typeof cmd.to === 'number' ? { tool: 'system_volume', action: 'set', level: cmd.to } : { tool: 'system_volume', action: cmd.to }, did: cmd };
  if (cmd.kind === 'mac') {
    if (!mac) return undefined;
    if (cmd.pane) return { call: { tool: 'system_open', app: cmd.pane }, did: cmd };
    if (cmd.folder) return { call: { tool: 'system_open', path: cmd.folder }, did: cmd };
    return front && parseKeys(cmd.keys!) && !runsCommands(front) ? { call: { tool: 'system_ui_keys', app: front, keys: cmd.keys! }, did: cmd } : undefined;
  }
  // To the system, whatever is in front; an app is only named because the call has one.
  if (cmd.kind === 'media') return mac ? { call: { tool: 'system_ui_keys', app: 'Finder', keys: cmd.key }, did: cmd } : undefined;
  if (cmd.kind === 'folder') return { call: { tool: 'system_files', action: 'create_folder', paths: [cmd.path] }, did: cmd };
  if (cmd.kind === 'file') return { call: { tool: 'system_files', action: cmd.do, paths: [cmd.path], to: cmd.to }, did: cmd };
  if (cmd.kind === 'shot') return { call: { tool: 'system_screen', to: cmd.to }, did: cmd };
  if (cmd.kind === 'setting') return mac ? { call: { tool: 'system_setting', name: cmd.name, on: cmd.on }, did: cmd } : undefined;
  if (cmd.kind === 'window' && cmd.action === 'quit' && !mac) return undefined;
  if (cmd.kind === 'window' && cmd.app) return { call: { tool: 'system_window', app: cmd.app, action: cmd.action }, did: cmd };
  if (cmd.kind === 'browse' && cmd.app) return isBrowserApp(cmd.app) ? { call: { tool: 'system_ui_keys', app: cmd.app, keys: BROWSE_KEYS[cmd.go][mac ? 1 : 0] }, did: cmd } : undefined;
  if (cmd.kind === 'focus') return { call: { tool: 'system_focus', app: cmd.app }, did: cmd };
  // "Open a new tab" with something else in front: in the browser they use, where one is open (system.ts findUiApp).
  if (cmd.kind === 'browse' && cmd.go === 'new_tab' && !(front && isBrowserApp(front))) return { call: { tool: 'system_ui_keys', app: THEIR_BROWSER, keys: BROWSE_KEYS.new_tab[mac ? 1 : 0] }, did: cmd };
  // No `front`: the pointer decides the app; the host refuses when it cannot name one there (screen.ts preparePointer).
  if (cmd.kind === 'click') return { call: { tool: 'system_ui_point', at: 'pointer', action: cmd.action }, did: cmd };
  if (!front) return undefined;
  if (cmd.kind === 'scroll') return { call: { tool: 'system_ui_keys', app: front, keys: cmd.little ? cmd.dir : cmd.dir === 'down' ? 'pagedown' : 'pageup' }, did: cmd };
  if (cmd.kind === 'browser') {
    if (!isBrowserApp(front)) return undefined;
    const back = cmd.action === 'back';
    const keys = cmd.action === 'address' ? (mac ? 'cmd+l' : 'ctrl+l')
      : mac ? (back ? 'cmd+[' : 'cmd+]') : (back ? 'alt+left' : 'alt+right');
    return parseKeys(keys) ? { call: { tool: 'system_ui_keys', app: front, keys }, did: cmd } : undefined;
  }
  if (cmd.kind === 'tab') return { call: { tool: 'system_ui_keys', app: front, keys: cmd.dir === 'next' ? 'ctrl+tab' : 'ctrl+shift+tab' }, did: cmd };
  if (cmd.kind === 'zoom') return { call: { tool: 'system_ui_keys', app: front, keys: `${mac ? 'cmd' : 'ctrl'}+${cmd.dir === 'in' ? '=' : cmd.dir === 'out' ? '-' : '0'}` }, did: cmd };
  if (cmd.kind === 'window') return { call: { tool: 'system_window', app: front, action: cmd.action }, did: cmd };
  if (cmd.kind === 'browse') return isBrowserApp(front) ? { call: { tool: 'system_ui_keys', app: front, keys: BROWSE_KEYS[cmd.go][mac ? 1 : 0] }, did: cmd } : undefined;
  // An editor's own terminal has the keyboard as often as its text: there Ctrl+C would stop what runs in it (Cmd+C does not).
  if (cmd.kind === 'edit') return runsCommands(front) || (cmd.do === 'copy' && !mac && HAS_TERMINAL.test(front)) ? undefined : { call: { tool: 'system_ui_keys', app: front, keys: EDIT_KEYS[cmd.do][mac ? 1 : 0] }, did: cmd };
  // In Finder Cmd+Up goes to the folder above, and Cmd+Down opens what is selected.
  if (cmd.kind === 'ends') return runsCommands(front) || /^finder$/i.test(front) ? undefined : { call: { tool: 'system_ui_keys', app: front, keys: ENDS_KEYS[cmd.to][mac ? 1 : 0] }, did: cmd };
  if (cmd.kind === 'type') return { call: { tool: 'system_ui_type', app: front, text: cmd.text }, did: cmd };
  // system_ui_keys' "delete" is Backspace (the Mac's Delete key), "forwarddelete" is Windows' Delete.
  const key = cmd.key === 'backspace' ? 'delete' : cmd.key === 'delete' ? (mac ? 'delete' : 'forwarddelete') : cmd.key;
  const keys = [...cmd.mods, key].join('+');
  // One system_ui_keys refuses (quit, close, switch away, a bare letter): the agent's, which is told why.
  return parseKeys(keys) ? { call: { tool: 'system_ui_keys', app: front, keys }, did: cmd } : undefined;
}

/**
 * A change of how agents work, said in a few words ("use auto mode", "do it in front", "in the background", "I just
 * want to see it on the screen"), applied by the editor with no model (extension.ts applyVoiceMode):
 * - appControl: Do it ("auto mode") or Careful. Asking less is never done on words alone: it waits for a click.
 * - whileIWork: in front (pause) or in the background.
 * - showMeHow: Show me how on (it shows each step, the person does it) or off ("you do it", "stop showing me").
 * "Do it" alone is not one: it is how a request ends ("Hey Jarvis, do it"), and "just" is dropped as polite.
 */
export type ModeChange =
  | { kind: 'appControl'; to: 'doit' | 'careful' }
  | { kind: 'whileIWork'; to: 'pause' | 'background' }
  | { kind: 'showMeHow'; on: boolean }
  /** Hands-free (friedliver.system.handsFree): one Allow, then what is said is done without a card at each step. */
  | { kind: 'handsFree' };

/** Whether a change lets agents do more without asking: that one waits for the person's click, never their voice. */
export const asksLess = (change: ModeChange): boolean => (change.kind === 'appControl' && change.to === 'doit') || change.kind === 'handsFree';

const DOING = '(?:(?:do|run|work on|carry on with) (?:it|this|that|them)|work|carry on|keep going)';

const MOVE = '(?:(?:switch|go|move|come|change|take it|bring it|continue|get)(?: back)?(?: over)?)';
const IN_FRONT = new RegExp(`^(?:${DOING} |${MOVE} )?(?:back )?(?:in|to|into) (?:the )?(?:front|foreground)(?: of me)?(?: mode)?$|^(?:${DOING} )?in front of me$|^(?:use|take) (?:the|my) screen$|^let me (?:see|watch)(?: you)?(?: (?:work|do (?:it|this|that)))?$|^(?:${DOING} )?where i can (?:see|watch)(?: (?:it|you))?$`);
const IN_BACKGROUND = new RegExp(`^(?:${DOING} |${MOVE} )?(?:back )?(?:(?:in|to|into) )?(?:the )?(?:background|bg)(?: mode)?$|^(?:give me (?:back )?|i need )my (?:screen|mouse|computer|keyboard)(?: back)?$`);

/**
 * How a request asks to be done, besides what it asks for ("open my budget in front of me", "sort the mail in the
 * background while I write"): the request still goes to the agent. Only words that can mean nothing else ("put the logo
 * in the background" does not).
 */
export function modeWithin(text: string): Extract<ModeChange, { kind: 'whileIWork' }> | null {
  const said = words(text);
  if (/\b(?:in front of me|where i can (?:see|watch)(?: (?:it|you))?)$/.test(said)) return { kind: 'whileIWork', to: 'pause' };
  if (/\bin the (?:background|bg) (?:while|so) i\b/.test(said) || /^in the (?:background|bg) \S+ \S+/.test(said)) return { kind: 'whileIWork', to: 'background' };
  // "Rename these files in the background", "do my report in bg": not what is put, drawn or played there.
  const made = /\b(?:put|place|add|set|insert|draw|paint|show|play|playing|remove|erase|blur|change|make|colou?r|image|picture|photo|music|song|video|wallpaper|people|person|noise)\b/;
  return / in (?:the )?(?:background|bg)$/.test(said) && !made.test(said) ? { kind: 'whileIWork', to: 'background' } : null;
}

/** The mode change these words are, or null for anything else ("do it in front of the file" is a request). */
export function matchModeChange(text: string): ModeChange | null {
  const said = (POLITE.exec(words(text))?.[1] ?? '').trim().replace(/^(?:i want you to|i'd like you to|you can|you should) /, '');
  if (!said || said.split(' ').length > 9) return null;
  if (/^(?:(?:use|switch to|go to|turn on|go into|put it in|change to) )?(?:the )?(?:auto|automatic|full auto|do it) mode$|^go auto$/.test(said)) return { kind: 'appControl', to: 'doit' };
  // "Allow always", "stop asking me": the owner (2026-12-18) wanted one Allow for everything said, not one per step.
  if (/^(?:(?:use|switch to|go to|turn on|go|go into|put it in|change to) )?hands[ -]?free(?: mode)?$|^(?:just )?(?:always allow|allow always|allow (?:it )?(?:all|everything)(?: always)?)$|^(?:stop|no more) asking(?: me)?(?: (?:every|each) (?:time|step))?$|^(?:don't|do not) ask (?:me )?(?:again|every time|each time|at (?:every|each) step)$/.test(said)) return { kind: 'handsFree' };
  if (/^(?:be careful|(?:(?:use|switch to|go to|turn on|go into|back to|change to) )?(?:the )?careful mode|ask (?:me )?(?:first|before (?:each|every) step|before you do anything))$/.test(said)) return { kind: 'appControl', to: 'careful' };
  if (IN_FRONT.test(said)) return { kind: 'whileIWork', to: 'pause' };
  if (IN_BACKGROUND.test(said)) return { kind: 'whileIWork', to: 'background' };
  if (/^(?:i (?:just )?want to see (?:it|how)(?: on (?:the|my) screen)?|(?:just )?show me(?: how| on (?:the|my) screen)?|show me how(?: to do it)?|teach me(?: how)?|(?:turn on |use )?(?:show me how|teach) mode)$/.test(said)) return { kind: 'showMeHow', on: true };
  if (/^(?:stop showing me|you do it|do it (?:yourself|for me)|stop teaching(?: me)?|(?:turn off |no more )?(?:show me how|teach) mode(?: off)?)$/.test(said)) return { kind: 'showMeHow', on: false };
  return null;
}

/** The person said no, or nobody answered: not a reason to hand the words to an agent instead. */
export const refused = (message: string): boolean => /^(?:The user did not allow|Nobody answered|This run ended before)/.test(message);

/** Whether this very call is what the person's words are the command for ("refresh the page"): theirs, and no agent's reading of them. */
export function saysExactly(said: string, call: SystemCall, mac: boolean): boolean {
  const cmd = matchInstant(said);
  const plan = cmd && instantCall(cmd, 'app' in call ? call.app : undefined, undefined, mac);
  return !!plan && JSON.stringify(Object.entries(plan.call).sort()) === JSON.stringify(Object.entries(call).sort());
}
