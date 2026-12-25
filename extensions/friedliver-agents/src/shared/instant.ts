// Instant voice commands: a few short things said after the wake word that need no model at all, matched before
// anything goes to an agent: "scroll down", "scroll up a little", "next tab", "previous tab", "zoom in", "press
// escape", "press control t", "type hello", "open Notepad", "open github.com", "again", "a little more", "click". Each
// becomes one system_* call, run through the same approvals as an agent's (host/voiceRun.ts → AgentCore.bridgeCall), in
// the app that was in front when the person spoke (the Companion says which). Anything else, or a command that cannot
// be done (no app in front, the app isn't installed, a key combination system_ui_keys refuses), goes to the agent as
// before. "Click", "double click" and "right click" act where the person's pointer is, in whichever app is under it
// (system_ui_point at: 'pointer', host/screen.ts); one that cannot be done is said, never handed to an agent, which
// cannot see the pointer. ("Stop" is voice.ts's own and stops the agent.)
import type { PointerHereAction, SystemCall } from '../bridge/protocol';
import { parseKeys } from './system';

/** The modifiers "press …" takes, as system_ui_keys names them (cmd is Ctrl on Windows there). */
export type PressMod = 'cmd' | 'ctrl' | 'alt' | 'shift';

export type Instant =
  | { kind: 'scroll'; dir: 'up' | 'down'; little: boolean }
  | { kind: 'tab'; dir: 'next' | 'previous' }
  | { kind: 'zoom'; dir: 'in' | 'out' | 'reset' }
  /** `key`: a name from PRESS_KEYS' values, or one letter or digit (only with a modifier other than shift). */
  | { kind: 'press'; mods: PressMod[]; key: string }
  | { kind: 'type'; text: string }
  /** `the`: said as "the calculator", so perhaps a thing and no app: only an app of exactly that name counts. */
  | { kind: 'open'; app: string; the?: true }
  /** A web address said as one ("open github.com"): always https unless http:// was said. */
  | { kind: 'site'; url: string }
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

/** The command these words are, or null for anything else. */
export function matchInstant(text: string): Instant | null {
  // On the words as said: what is typed keeps its case and punctuation, and a web address its dots.
  const typed = matchType(text);
  if (typed !== undefined) return { kind: 'type', text: typed };
  const url = matchSite(text);
  if (url) return { kind: 'site', url };
  // Two sentences are a request, never one command: "Open Notes. Type hello." opened an app named "Notes Type Hello".
  if (/[.!?…]+\s+\S/.test(text.trim())) return null;
  const said = (POLITE.exec(words(text))?.[1] ?? '').trim();
  if (!said || said.split(' ').length > 6) return null;
  let m = /^(?:scroll|page|go) (down|up)(?: (?:a (?:little|bit)|a little bit|slightly))?$/.exec(said);
  if (m) return { kind: 'scroll', dir: m[1] as 'up' | 'down', little: / (?:little|bit)$|slightly$/.test(said) };
  m = /^(?:go to |switch to )?(?:the )?(next|previous|prev|last) tab$/.exec(said);
  if (m) return { kind: 'tab', dir: m[1] === 'next' ? 'next' : 'previous' };
  m = /^zoom (in|out)(?: (?:a (?:little|bit)|a little bit|more))?$/.exec(said);
  if (m) return { kind: 'zoom', dir: m[1] as 'in' | 'out' };
  if (/^(?:reset (?:the )?zoom|zoom reset|reset zoom level)$/.test(said)) return { kind: 'zoom', dir: 'reset' };
  const press = matchPress(said);
  if (press) return press;
  if (/^(?:again|do (?:it|that) again|one more time|same again|repeat(?: that)?)$/.test(said)) return { kind: 'again' };
  // "Click", "left click", "double click", "right click", with "here" at most: "click the button" names a thing, for the agent.
  m = /^(?:(left|double|right) )?click(?: here)?$/.exec(said);
  if (m) return { kind: 'click', action: m[1] === 'double' ? 'double_click' : m[1] === 'right' ? 'right_click' : 'click' };
  m = /^(?:(a little|a bit|a little bit|a lot|much|some) )?more$/.exec(said);
  if (m) return { kind: 'more', little: !!m[1] && /little|bit/.test(m[1]) };
  m = /^(?:open|launch|start) ([\p{L}\p{N}' ]{2,30})$/u.exec(said);
  if (m) {
    // "Open the calculator", "start my browser": the word before a name, unless what follows is no app either ("the file").
    const the = /^(?:the|my) (?=\S)/.exec(m[1].trim());
    const app = m[1].trim().slice(the?.[0].length ?? 0);
    const first = app.split(' ')[0];
    if (!NOT_APPS.has(first) && !(the && (THINGS.has(app) || /^(?:same|other|last|first|next|latest|new) /.test(app))) && app.split(' ').length <= 3 && !/ (?:in|on|with|and|to|for|from) /.test(` ${app} `)) return { kind: 'open', app: (POLITE.exec(app)?.[1] ?? app).replace(/\b\p{L}/gu, (c) => c.toUpperCase()), ...(the ? { the: true as const } : {}) };
  }
  return null;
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
    // "Zoom in", "more": one more step the same way.
    return last?.kind === 'zoom' && last.dir !== 'reset' ? instantCall(last, front, undefined, mac) : undefined;
  }
  if (cmd.kind === 'open') return { call: { tool: 'system_open', app: cmd.app }, did: cmd };
  if (cmd.kind === 'site') return { call: { tool: 'system_open', url: cmd.url }, did: cmd };
  // No `front`: the pointer decides the app; the host refuses when it cannot name one there (screen.ts preparePointer).
  if (cmd.kind === 'click') return { call: { tool: 'system_ui_point', at: 'pointer', action: cmd.action }, did: cmd };
  if (!front) return undefined;
  if (cmd.kind === 'scroll') return { call: { tool: 'system_ui_keys', app: front, keys: cmd.little ? cmd.dir : cmd.dir === 'down' ? 'pagedown' : 'pageup' }, did: cmd };
  if (cmd.kind === 'tab') return { call: { tool: 'system_ui_keys', app: front, keys: cmd.dir === 'next' ? 'ctrl+tab' : 'ctrl+shift+tab' }, did: cmd };
  if (cmd.kind === 'zoom') return { call: { tool: 'system_ui_keys', app: front, keys: `${mac ? 'cmd' : 'ctrl'}+${cmd.dir === 'in' ? '=' : cmd.dir === 'out' ? '-' : '0'}` }, did: cmd };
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

/** The mode change these words are, or null for anything else ("do it in front of the file" is a request). */
export function matchModeChange(text: string): ModeChange | null {
  const said = (POLITE.exec(words(text))?.[1] ?? '').trim().replace(/^(?:i want you to|i'd like you to|you can|you should) /, '');
  if (!said || said.split(' ').length > 9) return null;
  if (/^(?:(?:use|switch to|go to|turn on|go into|put it in|change to) )?(?:the )?(?:auto|automatic|full auto|do it) mode$|^go auto$/.test(said)) return { kind: 'appControl', to: 'doit' };
  // "Allow always", "stop asking me": the owner (2026-12-18) wanted one Allow for everything said, not one per step.
  if (/^(?:(?:use|switch to|go to|turn on|go|go into|put it in|change to) )?hands[ -]?free(?: mode)?$|^(?:just )?(?:always allow|allow always|allow (?:it )?(?:all|everything)(?: always)?)$|^(?:stop|no more) asking(?: me)?(?: (?:every|each) (?:time|step))?$|^(?:don't|do not) ask (?:me )?(?:again|every time|each time|at (?:every|each) step)$/.test(said)) return { kind: 'handsFree' };
  if (/^(?:be careful|(?:(?:use|switch to|go to|turn on|go into|back to|change to) )?(?:the )?careful mode|ask (?:me )?(?:first|before (?:each|every) step|before you do anything))$/.test(said)) return { kind: 'appControl', to: 'careful' };
  if (new RegExp(`^(?:${DOING} )?in (?:the )?(?:front|foreground)(?: of me)?$|^(?:${DOING} )?in front of me$|^(?:use|take) the screen$`).test(said)) return { kind: 'whileIWork', to: 'pause' };
  if (new RegExp(`^(?:${DOING} )?in the background$|^background(?: mode)?$`).test(said)) return { kind: 'whileIWork', to: 'background' };
  if (/^(?:i (?:just )?want to see (?:it|how)(?: on (?:the|my) screen)?|(?:just )?show me(?: how| on (?:the|my) screen)?|show me how(?: to do it)?|teach me(?: how)?|(?:turn on |use )?(?:show me how|teach) mode)$/.test(said)) return { kind: 'showMeHow', on: true };
  if (/^(?:stop showing me|you do it|do it (?:yourself|for me)|stop teaching(?: me)?|(?:turn off |no more )?(?:show me how|teach) mode(?: off)?)$/.test(said)) return { kind: 'showMeHow', on: false };
  return null;
}

/** The person said no, or nobody answered: not a reason to hand the words to an agent instead. */
export const refused = (message: string): boolean => /^(?:The user did not allow|Nobody answered)/.test(message);
