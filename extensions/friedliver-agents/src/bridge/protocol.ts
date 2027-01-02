// Lines between the FriedLiver MCP server an agent session runs (dist/bridge.js)
// and the extension host, over a local socket: one JSON object per line.
// The host treats every line as untrusted and checks it here first.
import { isMediaKey, isWinShortcut, searchKeys } from '../shared/screenRisk';
import { READ_LIMITS } from '../host/indexReads';
import { SHOT } from '../host/browserRules';
import { SNAPSHOT_LIMITS } from '../host/pageText';
import type { IndexCall } from '../host/projectIndex';
import { isAgentKey, type AgentKey } from '../shared/model';
import { effectOf, type Effect } from '../shared/stepPolicy';
import { SETTING_NAMES, type SettingName, SYSTEM_LIMITS, closesTab, isBrowserApp, keysFor, parseKeys, PLAN_MAX, PLAN_WAIT_MAX_MS, type PlanCheck, type PlanStep, UI_ID } from '../shared/system';
import { POINTER_ACTIONS, POINTER_LIMITS, type PointerAction, WINDOW_ACTIONS, type WindowAction } from '../shared/system';
import { parseAnnotate, type AnnotateCall } from '../shared/annotate';
import { parseSay, type SayCall } from '../shared/say';
import { parseFiles, type FilesCall } from '../shared/filesCall';
import { parseDocument, type DocumentCall } from '../shared/documentCall';
import { parseTable, type TableCall } from '../shared/tableCall';
import { isPictureName, marksProblem, type Mark } from '../shared/easel';
import { sceneProblem, type Scene } from '../shared/scene';

/** Where the host listens: a Unix socket path or a Windows pipe name. */
export const BRIDGE_ENV = 'FRIEDLIVER_BRIDGE';
/** The chat's own secret; it decides which chat a request acts as. */
export const TOKEN_ENV = 'FRIEDLIVER_BRIDGE_TOKEN';

export const BRIDGE_LIMITS = {
  /** Bytes in one line, either way. */
  line: 1024 * 1024,
  /** Requests one connection may make before the host hangs up. */
  requests: 1000,
  /** Characters in a question or message. */
  text: 100_000,
  /** Messages read_chat returns at most. */
  last: 50,
  /** Characters in a URL or CSS selector for the browser tools. */
  url: 2048,
  /** Characters in an index_* query, name or path. */
  query: 512,
  /** Characters in a task_checkpoint's `done` or `evidence`: one compact line each. */
  checkpoint: 300,
};

/** What an agent asks for through the FriedLiver tools. */
export type BridgeCall =
  | { tool: 'list_agents' }
  | { tool: 'list_chats' }
  | { tool: 'ask_agent'; agent: AgentKey; prompt: string; chatId?: string }
  | { tool: 'send_to_chat'; chatId: string; message: string }
  | { tool: 'read_chat'; chatId: string; last?: number }
  | { tool: 'remember'; fact: string }
  /** Maya's own chats: something in FriedLiver itself, in the words of shared/ownSettings.ts OWN_COMMANDS. */
  | { tool: 'maya_friedliver'; command: string }
  /** Maya's own chats: how something is done here, once it worked (shared/learned.ts). */
  | { tool: 'maya_learned'; task: string; steps: string }
  /** Verified progress of the chat's task (model.ts Checkpoint), or `clear` for a new goal. Kept here; never asks. */
  | { tool: 'task_checkpoint'; done: string; evidence: string }
  | { tool: 'task_checkpoint'; clear: true }
  | { tool: 'browser_open'; url: string; effect?: Effect }
  | { tool: 'browser_click'; selector?: string; text?: string; effect?: Effect }
  | { tool: 'browser_type'; selector: string; text: string }
  | { tool: 'browser_snapshot'; elements?: boolean; budget?: number; full?: boolean }
  | { tool: 'browser_screenshot'; selector?: string; maxWidth?: number }
  /** A painting, or a 3D scene by Blender, on FriedLiver's own easel: no page of the web is touched. */
  | { tool: 'browser_draw'; marks: Mark[]; add?: boolean; saveAs?: string }
  | { tool: 'browser_blender'; scene: Scene; saveAs?: string }
  | { tool: 'browser_console' | 'browser_back' | 'browser_reload' }
  | IndexCall
  | SystemCall;

/** The OS actions (shared/system.ts): exactly one target for open and focus. */
export type SystemCall =
  | { tool: 'system_open'; app: string }
  | { tool: 'system_open'; path: string; in?: string }
  /** `search`: typed into that page's own search box. FriedLiver's own (host/quickTask.ts): parseCall never passes it on. */
  | { tool: 'system_open'; url: string; in?: string; search?: string; effect?: Effect }
  | { tool: 'system_apps' | 'system_clipboard_read' }
  /** `to`: a folder or .png file the picture of the main display is kept in. */
  | { tool: 'system_screen'; to?: string }
  | { tool: 'system_focus'; app: string }
  | { tool: 'system_focus'; window: number }
  | { tool: 'system_shortcut'; name: string; effect?: Effect }
  | { tool: 'system_clipboard_write'; text: string }
  | { tool: 'system_notify'; title: string; body: string }
  | { tool: 'system_volume'; action: 'get' | 'up' | 'down' | 'mute' | 'unmute' }
  | { tool: 'system_volume'; action: 'set'; level: number }
  /** `crop`: a closer look at a part of the window (pixels of its whole screenshot), each pixel `zoom` × `zoom` (1–4, 2 by default). */
  | { tool: 'system_screenshot_window'; window?: number; app?: string; crop?: { x: number; y: number; width: number; height: number }; zoom?: number }
  /** Inside an app (docs/APP-CONTROL-PLAN.md): its front window's controls, one action on one, or a key combination. */
  | { tool: 'system_ui_read'; app: string; from?: string; menus?: boolean; ocr?: boolean }
  /** `observation`: the read (system.ts observationLine) the id is from; refused when that read is out of date. */
  | { tool: 'system_ui_act'; app: string; id: string; action: 'press' | 'select' | 'focus'; observation?: string; effect?: Effect }
  | { tool: 'system_ui_act'; app: string; id: string; action: 'set_value'; value: string; observation?: string; effect?: Effect }
  | { tool: 'system_ui_keys'; app: string; keys: string; effect?: Effect }
  | { tool: 'system_ui_plan'; app: string; steps: PlanStep[] }
  | { tool: 'system_window'; app: string; action: WindowAction }
  | FilesCall
  | TableCall
  | DocumentCall
  | { tool: 'system_setting'; name: SettingName; on: boolean }
  | PointerCall
  | ScreenPointerCall
  | PointerHereCall
  /** Drawn on the FriedLiver pointer's overlay to explain: never a click or a key (shared/annotate.ts). */
  | AnnotateCall
  | SayCall;

export type BrowserCall = Extract<BridgeCall, { tool: `browser_${string}` }>;

/**
 * The caller id of a client outside FriedLiver (the Claude Code extension or CLI) holding the
 * external token. Never a chat id (those match `chat-<n>`); it may use the browser_* tools only.
 */
export const EXTERNAL_CLIENT = ':external';

/** An external caller's id: EXTERNAL_CLIENT and its MCP session, `:external:<session>`. */
export const isExternal = (id: string): boolean => id === EXTERNAL_CLIENT || id.startsWith(`${EXTERNAL_CLIENT}:`);

export const isIndexCall = (call: BridgeCall): call is IndexCall => call.tool.startsWith('index_');

export const isBrowserCall = (call: BridgeCall): call is BrowserCall => call.tool.startsWith('browser_');

export const isSystemCall = (call: BridgeCall): call is SystemCall => call.tool.startsWith('system_');

export interface BridgeRequest {
  id: number;
  token: string;
  call: BridgeCall;
}

export type BridgeResponse = { id: number; ok: true; text: string } | { id: number; ok: false; error: string };

const TOKEN = /^[0-9a-f]{64}$/;
/** An observation id (system.ts observationLine): "o" and a number. */
export const OBSERVATION = /^o\d{1,9}$/;
const CHAT_ID = /^[\w.:-]{1,128}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= BRIDGE_LIMITS.text;
const chatId = (v: unknown): v is string => typeof v === 'string' && CHAT_ID.test(v);
const short = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= BRIDGE_LIMITS.url;
const query = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= BRIDGE_LIMITS.query;
/** No control characters (newlines, NUL, escapes) and no direction overrides: names that show as what they are. */
// eslint-disable-next-line no-control-regex
const PLAIN = /^[^\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+$/;
const name = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= SYSTEM_LIMITS.name && PLAIN.test(v);
const uiId = (v: unknown): v is string => typeof v === 'string' && UI_ID.test(v);
const windowId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0 && (v as number) <= 0x7fffffff;
/** Exactly one of these keys is present (and nothing else is checked here). */
const oneOf = (a: Obj, keys: string[]): string | undefined => {
  const present = keys.filter((k) => a[k] !== undefined);
  return present.length === 1 ? present[0] : undefined;
};

/** A workspace-relative path: no absolute paths, drive letters or `..`. */
/** Absent, or an integer in [min, max]. */
const int = (v: unknown, min: number, max: number) => v === undefined || (Number.isInteger(v) && (v as number) >= min && (v as number) <= max);
const relPath = (v: unknown): v is string => query(v) && !/^([/\\]|[A-Za-z]:)/.test(v) && !v.split(/[/\\]/).includes('..');

/** The tool call in a request, or null when anything about it is off. */
/** "In the default browser": the app the system uses anyway, which is what leaving `in` out means; never an app of that name. */
const USUAL_APP = /^\s*(?:(?:the |my )?(?:system(?:'s)? )?default(?: (?:web )?(?:browser|app|application|program))?|(?:the |my |a )?(?:system |web )?browser)\s*$/i;

/** The file manager, named with a folder: a folder opens in it anyway. */
const FILE_MANAGER = /^\s*(?:(?:windows |file )?explorer|finder|files|file manager)\s*$/i;

/**
 * system_open as models write it: "app: Excel, path: order.csv" is that file in that app, and an argument left empty is
 * one left out. The smaller models gave up after three such calls were refused.
 */
function openArgs(a: Obj): Obj {
  const given = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  const both = given.app !== undefined && given.in === undefined && (given.path === undefined) !== (given.url === undefined);
  const { app, ...rest } = given;
  const o: Obj = both ? { ...rest, in: app } : given;
  if (typeof o.in === 'string' && (USUAL_APP.test(o.in) || (o.path !== undefined && FILE_MANAGER.test(o.in)))) delete o.in;
  // "Explorer in File Explorer", "Notepad in Notepad": one app said twice.
  const same = (x: unknown, y: unknown) => typeof x === 'string' && typeof y === 'string' && (x.trim().toLowerCase() === y.trim().toLowerCase() || (FILE_MANAGER.test(x) && FILE_MANAGER.test(y)));
  if (o.path === undefined && o.url === undefined && same(o.app, o.in)) delete o.in;
  return o;
}

/** The tools that act in an app: each says what its step does (shared/stepPolicy.ts). */
const ACTS = new Set<unknown>(['system_ui_act', 'system_ui_keys', 'system_ui_type', 'system_ui_point', 'system_open', 'system_shortcut', 'browser_open', 'browser_click']);

export function parseCall(tool: unknown, args: unknown): BridgeCall | null {
  const a = args === undefined ? {} : args;
  if (!isObj(a)) return null;
  if (ACTS.has(tool) && a.effect !== undefined) {
    // Never a reason to refuse the call: a word that is none of them is unknown, which takes no suspicion away.
    const { effect, ...rest } = a;
    const call = parseCall(tool, rest);
    return call && ({ ...call, effect: effectOf(effect) } as BridgeCall);
  }
  // No window has the id 0: beside an app's name it says that none is meant.
  if (tool === 'system_screenshot_window' && a.window === 0 && a.app !== undefined) {
    return parseCall(tool, Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'window')));
  }
  switch (tool) {
    case 'list_agents':
    case 'list_chats':
      return { tool };
    case 'ask_agent':
      if (!isAgentKey(a.agent) || !text(a.prompt) || (a.chat_id !== undefined && !chatId(a.chat_id))) return null;
      return { tool, agent: a.agent, prompt: a.prompt, ...(a.chat_id !== undefined ? { chatId: a.chat_id } : {}) };
    case 'send_to_chat':
      return chatId(a.chat_id) && text(a.message) ? { tool, chatId: a.chat_id, message: a.message } : null;
    case 'read_chat': {
      if (!chatId(a.chat_id)) return null;
      const last = a.last;
      if (last !== undefined && !(Number.isInteger(last) && (last as number) >= 1 && (last as number) <= BRIDGE_LIMITS.last)) return null;
      return { tool, chatId: a.chat_id, ...(last !== undefined ? { last: last as number } : {}) };
    }
    case 'maya_friedliver':
      return short(a.command) && a.command.length <= 200 ? { tool, command: a.command } : null;
    case 'maya_learned':
      return short(a.task) && short(a.steps) ? { tool, task: a.task, steps: a.steps } : null;
    case 'remember':
      return text(a.fact) ? { tool, fact: a.fact } : null;
    case 'task_checkpoint': {
      // clear: false is the same as no clear.
      if (a.clear !== undefined && a.clear !== false) return a.clear === true && a.done === undefined && a.evidence === undefined ? { tool, clear: true } : null;
      const line = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= BRIDGE_LIMITS.checkpoint && PLAIN.test(v);
      return line(a.done) && line(a.evidence) ? { tool, done: a.done.trim(), evidence: a.evidence.trim() } : null;
    }
    case 'browser_open':
      return short(a.url) ? { tool, url: a.url } : null;
    case 'browser_click':
      // Exactly one of the two.
      if (short(a.selector) === short(a.text) || (a.selector !== undefined && !short(a.selector)) || (a.text !== undefined && !short(a.text))) return null;
      return short(a.selector) ? { tool, selector: a.selector } : { tool, text: a.text as string };
    case 'browser_type':
      return short(a.selector) && typeof a.text === 'string' && a.text.length <= BRIDGE_LIMITS.text ? { tool, selector: a.selector, text: a.text } : null;
    case 'browser_snapshot': {
      const { elements, budget, full } = a;
      if ((elements !== undefined && typeof elements !== 'boolean') || (full !== undefined && typeof full !== 'boolean') || !int(budget, SNAPSHOT_LIMITS.minBudget, SNAPSHOT_LIMITS.maxBudget)) return null;
      return { tool, ...(elements !== undefined ? { elements } : {}), ...(budget !== undefined ? { budget: budget as number } : {}), ...(full !== undefined ? { full } : {}) };
    }
    case 'browser_screenshot': {
      const { selector } = a;
      const maxWidth = a.max_width;
      if ((selector !== undefined && !short(selector)) || !int(maxWidth, SHOT.minWidth, SHOT.maxMaxWidth)) return null;
      return { tool, ...(selector !== undefined ? { selector: selector as string } : {}), ...(maxWidth !== undefined ? { maxWidth: maxWidth as number } : {}) };
    }
    case 'browser_draw':
    case 'browser_blender': {
      const saveAs = a.save_as;
      if (saveAs !== undefined && !isPictureName(saveAs)) return null;
      const kept = saveAs !== undefined ? { saveAs } : {};
      if (tool === 'browser_blender') return sceneProblem(a.scene) ? null : { tool, scene: a.scene as Scene, ...kept };
      return marksProblem(a.marks) || (a.add !== undefined && typeof a.add !== 'boolean') ? null : { tool, marks: a.marks as Mark[], ...(a.add ? { add: true } : {}), ...kept };
    }
    case 'browser_console':
    case 'browser_back':
    case 'browser_reload':
      return { tool };
    case 'index_search': {
      const { limit, budget } = a;
      if (!query(a.query) || !int(limit, 1, 50) || !int(budget, READ_LIMITS.minBudget, READ_LIMITS.maxBudget)) return null;
      return { tool, query: a.query, ...(limit !== undefined ? { limit: limit as number } : {}), ...(budget !== undefined ? { budget: budget as number } : {}) };
    }
    case 'index_read': {
      const { symbol, lines } = a;
      if (!relPath(a.path) || (symbol !== undefined && !query(symbol))) return null;
      if (lines !== undefined && !(Array.isArray(lines) && lines.length === 2 && lines.every((n) => Number.isInteger(n) && n >= 1 && n <= 10_000_000) && lines[0] <= lines[1])) return null;
      if (symbol !== undefined && lines !== undefined) return null;
      return { tool, path: a.path, ...(symbol !== undefined ? { symbol: symbol as string } : {}), ...(lines !== undefined ? { lines: [lines[0], lines[1]] as [number, number] } : {}) };
    }
    case 'index_symbols':
      return query(a.name) ? { tool, name: a.name } : null;
    case 'index_outline':
    case 'index_related':
    case 'index_diff':
      return relPath(a.path) ? { tool, path: a.path } : null;
    case 'system_apps':
    case 'system_clipboard_read':
      return { tool };
    case 'system_screen':
      return a.to === undefined ? { tool } : name(a.to) ? { tool, to: a.to } : null;
    case 'system_open': {
      const a = openArgs(args as Obj);
      const key = oneOf(a, ['app', 'path', 'url']);
      // `in`: a link in a browser the person has, or a file in exactly the app the person named.
      if (a.in !== undefined && (key === 'app' || !name(a.in))) return null;
      if (key === 'app') return name(a.app) ? { tool, app: a.app } : null;
      if (key === 'path') return name(a.path) ? { tool, path: a.path, ...(a.in !== undefined ? { in: a.in as string } : {}) } : null;
      if (key === 'url') {
        // In a browser the person has, by name (the direct route: one launch straight to the page, no tab, no typing).
        if (a.in !== undefined && !name(a.in)) return null;
        return short(a.url) && PLAIN.test(a.url) ? { tool, url: a.url, ...(a.in !== undefined ? { in: a.in as string } : {}) } : null;
      }
      return null;
    }
    case 'system_focus': {
      const key = oneOf(a, ['app', 'window']);
      if (key === 'app') return name(a.app) ? { tool, app: a.app } : null;
      if (key === 'window') return windowId(a.window) ? { tool, window: a.window } : null;
      return null;
    }
    case 'system_shortcut':
      return name(a.name) ? { tool, name: a.name } : null;
    case 'system_clipboard_write':
      return typeof a.text === 'string' && a.text !== '' && Buffer.byteLength(a.text, 'utf8') <= SYSTEM_LIMITS.clipboard ? { tool, text: a.text } : null;
    case 'system_notify':
      return name(a.title) && a.title.length <= SYSTEM_LIMITS.title && typeof a.body === 'string' && a.body.length <= SYSTEM_LIMITS.body && !a.body.includes('\0')
        ? { tool, title: a.title, body: a.body }
        : null;
    case 'system_volume':
      if (a.action === 'set') return Number.isInteger(a.level) && (a.level as number) >= 0 && (a.level as number) <= 100 ? { tool, action: 'set', level: a.level as number } : null;
      return (a.action === 'get' || a.action === 'up' || a.action === 'down' || a.action === 'mute' || a.action === 'unmute') && a.level === undefined ? { tool, action: a.action } : null;
    case 'system_screenshot_window': {
      // A window by its id, or an app's front one by the app's name: exactly one of them.
      if (a.window === undefined ? !name(a.app) : a.app !== undefined || !windowId(a.window)) return null;
      const which = a.window === undefined ? { app: a.app as string } : { window: a.window as number };
      if (a.zoom !== undefined && (a.crop === undefined || !int(a.zoom, 1, 4))) return null;
      if (a.crop === undefined) return { tool, ...which };
      const c = a.crop;
      const px = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= 20_000;
      if (!isObj(c) || !only(c, ['x', 'y', 'width', 'height']) || !px(c.x, 0) || !px(c.y, 0) || !px(c.width, 1) || !px(c.height, 1)) return null;
      return { tool, ...which, crop: { x: c.x as number, y: c.y as number, width: c.width as number, height: c.height as number }, ...(a.zoom !== undefined ? { zoom: a.zoom as number } : {}) };
    }
    case 'system_ui_read':
      if (!name(a.app) || (a.from !== undefined && !uiId(a.from)) || (a.menus !== undefined && typeof a.menus !== 'boolean') || (a.ocr !== undefined && typeof a.ocr !== 'boolean')) return null;
      // OCR reads the whole window's picture: not inside one control, not the menus.
      if (a.ocr && (a.from !== undefined || a.menus)) return null;
      return { tool, app: a.app, ...(a.from !== undefined ? { from: a.from } : {}), ...(a.menus ? { menus: true } : {}), ...(a.ocr ? { ocr: true } : {}) };
    case 'system_ui_act': {
      if (!name(a.app) || !uiId(a.id)) return null;
      if (a.observation !== undefined && !(typeof a.observation === 'string' && OBSERVATION.test(a.observation))) return null;
      const seen = a.observation !== undefined ? { observation: a.observation as string } : {};
      if (a.action === 'set_value') {
        // Text for a field: newlines and tabs are text; other control characters and direction overrides are not.
        // eslint-disable-next-line no-control-regex
        return typeof a.value === 'string' && a.value.length <= SYSTEM_LIMITS.uiValue && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(a.value)
          ? { tool, app: a.app, id: a.id, action: 'set_value', value: a.value, ...seen }
          : null;
      }
      return (a.action === 'press' || a.action === 'select' || a.action === 'focus') && a.value === undefined ? { tool, app: a.app, id: a.id, action: a.action, ...seen } : null;
    }
    case 'system_ui_keys':
      // The search shortcuts (cmd+space, the Windows key, Win+S) and the Windows key's own shortcuts are their own small
      // path (screenRisk.ts); a Windows-key combination not on that list (Win+R, Win+V) is not taken.
      return name(a.app) && typeof a.keys === 'string' && a.keys.length <= 40 && (keysFor(a.keys, a.app) || searchKeys(a.keys) || isWinShortcut(a.keys) || isMediaKey(a.keys)) ? { tool, app: a.app, keys: a.keys } : null;
    case 'system_ui_point':
      // `at: 'pointer'` (where the person's own pointer is) is FriedLiver's, for a spoken "click": never an agent's.
      if (a.at !== undefined) return null;
      // The whole screen (`screen: true`): `app` is the app expected under the point; another there is refused.
      if (a.screen !== undefined) return a.screen === true && name(a.app) ? parseScreenPointer(a.app, a) : null;
      return name(a.app) ? parsePointer(tool, a.app, a) : null;
    case 'system_ui_type':
      return name(a.app) ? parsePointer(tool, a.app, a) : null;
    case 'system_ui_plan': {
      if (!name(a.app) || !only(a, ['app', 'steps']) || !Array.isArray(a.steps) || a.steps.length < 1 || a.steps.length > PLAN_MAX) return null;
      const steps = a.steps.map(planStep);
      // Cmd+W closes a browser's tab; anywhere else it would close a window or a document.
      if (!isBrowserApp(a.app) && steps.some((s) => s?.do === 'keys' && closesTab(s.keys))) return null;
      return steps.every((s): s is PlanStep => s !== null) ? { tool, app: a.app, steps } : null;
    }
    // A plan of one step: weighed, shown and done as that.
    case 'system_ui_save': {
      const step = name(a.app) && only(a, ['app', 'path', 'keys', 'effect']) ? planStep({ do: 'save_as', path: a.path, ...(a.keys === undefined ? {} : { keys: a.keys }), effect: a.effect }) : null;
      return step ? { tool: 'system_ui_plan', app: a.app as string, steps: [step] } : null;
    }
    case 'system_ui_annotate':
      return parseAnnotate(a, name);
    case 'system_window':
      return name(a.app) && (WINDOW_ACTIONS as readonly unknown[]).includes(a.action) && only(a, ['app', 'action']) ? { tool, app: a.app, action: a.action as WindowAction } : null;
    case 'system_ui_say':
      return parseSay(a);
    case 'system_files':
      return parseFiles(a, name);
    case 'system_table':
      return parseTable(a, name);
    case 'system_document':
      return parseDocument(a, name);
    case 'system_setting':
      return (SETTING_NAMES as readonly unknown[]).includes(a.name) && typeof a.on === 'boolean' && only(a, ['name', 'on']) ? { tool, name: a.name as SettingName, on: a.on } : null;
    case 'index_changes':
      if (a.since === undefined) return { tool };
      return typeof a.since === 'string' && /^([0-9a-fA-F]{8,64}|last_turn)$/.test(a.since) ? { tool, since: a.since } : null;
    default:
      return null;
  }
}

/** `{"id":1,"token":"…","tool":"ask_agent","args":{…}}`, or null. */
export function parseRequest(line: string): BridgeRequest | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObj(raw) || !Number.isSafeInteger(raw.id) || typeof raw.token !== 'string' || !TOKEN.test(raw.token)) return null;
  const call = parseCall(raw.tool, raw.args);
  return call ? { id: raw.id as number, token: raw.token, call } : null;
}

export function encodeRequest(id: number, token: string, tool: BridgeCall['tool'], args: Record<string, unknown>): string {
  return `${JSON.stringify({ id, token, tool, args })}\n`;
}

// ---- Screen and pointer (docs/APP-CONTROL-PLAN.md, phase 4) ----

/**
 * The pointer in an app's front window, at a pixel of its screenshot (top-left origin), and text typed as
 * keys there. `to` for a drag; `dx`/`dy` lines for a scroll (positive is right and down).
 */
export type PointerCall = { effect?: Effect } & (
  | { tool: 'system_ui_point'; app: string; action: Exclude<PointerAction, 'drag' | 'scroll' | 'path'>; x: number; y: number; hold?: HeldKey[] }
  /** A drawn stroke: down at the first point, through each (smoothed), up at the last; `x`, `y` are the first. */
  | { tool: 'system_ui_point'; app: string; action: 'path'; x: number; y: number; points: [number, number][]; hold?: HeldKey[] }
  | { tool: 'system_ui_point'; app: string; action: 'drag'; x: number; y: number; toX: number; toY: number; hold?: HeldKey[] }
  | { tool: 'system_ui_point'; app: string; action: 'scroll'; x: number; y: number; dx: number; dy: number; hold?: HeldKey[] }
  | { tool: 'system_ui_type'; app: string; text: string }
);

/**
 * The pointer anywhere on the desktop (docs/ACTION-COVERAGE.md): a pixel of one display's system_screen PNG. For the
 * Dock and the taskbar, menu bar extras and the tray, notifications, and a drag from one app into another.
 */
export type ScreenPointerCall = { effect?: Effect } & (
  | { tool: 'system_ui_point'; app: string; screen: true; display: number; action: Exclude<PointerAction, 'drag' | 'scroll' | 'path'>; x: number; y: number }
  | { tool: 'system_ui_point'; app: string; screen: true; display: number; action: 'drag'; x: number; y: number; toDisplay: number; toX: number; toY: number }
  | { tool: 'system_ui_point'; app: string; screen: true; display: number; action: 'scroll'; x: number; y: number; dx: number; dy: number }
);

/** The clicks that may be done where the person's pointer is: never a move, a drag, a scroll, a stroke or held keys. */
export const POINTER_HERE_ACTIONS = ['click', 'double_click', 'right_click'] as const;
export type PointerHereAction = (typeof POINTER_HERE_ACTIONS)[number];

/**
 * A click where the person's own pointer is now, in whichever app is under it: a spoken "click", "double click" or
 * "right click" (shared/instant.ts). FriedLiver's own, never an agent's: parseCall refuses `at`, and the MCP tool does
 * not offer it, because an agent cannot see where the person's pointer is. The host reads the pointer once, names
 * what is under it as a `screen: true` point is named (host/screen.ts), and asks as for any click in that app.
 */
export type PointerHereCall = { tool: 'system_ui_point'; at: 'pointer'; action: PointerHereAction };

/** The call itself when it is exactly a click at the pointer (no point, app, display or held keys with it), else null. */
export function pointerHere(v: unknown): PointerHereCall | null {
  if (!isObj(v) || v.tool !== 'system_ui_point' || v.at !== 'pointer' || !(POINTER_HERE_ACTIONS as readonly unknown[]).includes(v.action)) return null;
  return only(v, ['tool', 'at', 'action']) ? { tool: 'system_ui_point', at: 'pointer', action: v.action as PointerHereAction } : null;
}

/** Modifier keys held down for one pointer action (shift+click, alt+drag) and let go after it, in reverse order. */
export const HELD_KEYS = ['cmd', 'ctrl', 'alt', 'shift'] as const;
export type HeldKey = (typeof HELD_KEYS)[number];
/** Absent: undefined; one to four different modifiers: them; anything else: null. */
function heldKeys(v: unknown): HeldKey[] | null | undefined {
  if (v === undefined) return undefined;
  return Array.isArray(v) && v.length >= 1 && v.length <= 4 && new Set(v).size === v.length && v.every((k) => (HELD_KEYS as readonly unknown[]).includes(k)) ? (v as HeldKey[]) : null;
}

const displayIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 16;

function parseScreenPointer(app: string, a: Obj): ScreenPointerCall | null {
  const action = a.action;
  const display = a.display ?? 0;
  // A drawn stroke (path) is for a canvas in one window, not the whole desktop.
  if (action === 'path' || !(POINTER_ACTIONS as readonly unknown[]).includes(action) || !coord(a.x) || !coord(a.y) || !displayIndex(display)) return null;
  const { x, y } = a as { x: number; y: number };
  const base = { tool: 'system_ui_point' as const, app, screen: true as const, display };
  if (action === 'drag') {
    const toDisplay = a.to_display ?? display;
    return coord(a.to_x) && coord(a.to_y) && displayIndex(toDisplay) && only(a, ['app', 'screen', 'display', 'action', 'x', 'y', 'to_x', 'to_y', 'to_display']) ? { ...base, action, x, y, toDisplay, toX: a.to_x, toY: a.to_y } : null;
  }
  if (action === 'scroll') {
    const dx = a.dx ?? 0;
    const dy = a.dy ?? 0;
    return lines(dx) && lines(dy) && (dx !== 0 || dy !== 0) && only(a, ['app', 'screen', 'display', 'action', 'x', 'y', 'dx', 'dy']) ? { ...base, action, x, y, dx, dy } : null;
  }
  return only(a, ['app', 'screen', 'display', 'action', 'x', 'y']) ? { ...base, action: action as Exclude<PointerAction, 'drag' | 'scroll' | 'path'>, x, y } : null;
}

const coord = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= POINTER_LIMITS.coord;
const lines = (v: unknown): v is number => Number.isInteger(v) && Math.abs(v as number) <= POINTER_LIMITS.scroll;
// Text for a field or typed: newlines and tabs are text; other control characters and direction overrides are not.
// eslint-disable-next-line no-control-regex
const fieldText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v);
const plainText = (v: unknown, max = 200): v is string => fieldText(v, max) && !/[\n\r\t]/.test(v);

/** One step of system_ui_plan, checked as the single tools check theirs; null for anything else. */
/** Keys that may open a dialog to save: a letter held with a command key. Never Return, Delete or a letter alone, which do something by themselves. */
const savesByKeys = (keys: string): boolean => {
  const k = parseKeys(keys);
  return !!k && /^[a-z]$/i.test(k.key) && k.mods.some((m) => m === 'cmd' || m === 'ctrl' || m === 'alt');
};

export function planStep(raw: unknown): PlanStep | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  if ('effect' in raw && raw.effect !== undefined) {
    const { effect, ...rest } = raw;
    const step = planStep(rest);
    return step && { ...step, effect: effectOf(effect) };
  }
  const s = raw as Obj;
  let check: PlanCheck | undefined;
  if (s.expect !== undefined) {
    const e = s.expect;
    if (typeof e !== 'object' || e === null || Array.isArray(e)) return null;
    const x = e as Obj;
    if (!only(x, ['id', 'role', 'name', 'value', 'title']) || (x.id !== undefined && !uiId(x.id)) || !['role', 'name', 'value', 'title'].every((k) => x[k] === undefined || plainText(x[k], k === 'value' ? SYSTEM_LIMITS.uiValue : 200))) return null;
    check = Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as PlanCheck;
    if (!Object.keys(check).length) return null;
  }
  const withCheck = <T extends object>(step: T) => ({ ...step, ...(check ? { expect: check } : {}) });
  // A control that is not there yet, by what it is instead of an id: found when the plan gets there.
  if (/^(press|select|focus|set_value)$/.test(String(s.do)) && s.id === undefined && s.name !== undefined) {
    if (!only(s, ['do', 'name', 'role', 'dialog', 'value', 'expect']) || !plainText(s.name) || !s.name.trim() || (s.role !== undefined && !plainText(s.role, 60)) || (s.dialog !== undefined && typeof s.dialog !== 'boolean')) return null;
    const on = { name: s.name, ...(s.role ? { role: s.role } : {}), ...(s.dialog ? { dialog: true as const } : {}) };
    if (s.do === 'set_value') return fieldText(s.value, SYSTEM_LIMITS.uiValue) ? withCheck({ do: 'set_value' as const, id: '', on, value: s.value }) : null;
    return s.value === undefined ? withCheck({ do: s.do as 'press' | 'select' | 'focus', id: '', on }) : null;
  }
  if (s.do === 'press' || s.do === 'select' || s.do === 'focus') return only(s, ['do', 'id', 'expect']) && uiId(s.id) ? withCheck({ do: s.do as 'press' | 'select' | 'focus', id: s.id }) : null;
  if (s.do === 'set_value') return only(s, ['do', 'id', 'value', 'expect']) && uiId(s.id) && fieldText(s.value, SYSTEM_LIMITS.uiValue) ? withCheck({ do: 'set_value' as const, id: s.id, value: s.value }) : null;
  if (s.do === 'click' || s.do === 'double_click') return only(s, ['do', 'x', 'y', 'expect']) && coord(s.x) && coord(s.y) ? withCheck({ do: s.do as 'click' | 'double_click', x: s.x, y: s.y }) : null;
  if (s.do === 'drag') return only(s, ['do', 'x', 'y', 'to_x', 'to_y', 'expect']) && coord(s.x) && coord(s.y) && coord(s.to_x) && coord(s.to_y) ? withCheck({ do: 'drag' as const, x: s.x, y: s.y, toX: s.to_x, toY: s.to_y }) : null;
  if (s.do === 'keys') return only(s, ['do', 'keys', 'expect']) && typeof s.keys === 'string' && s.keys.length <= 40 && (parseKeys(s.keys) || closesTab(s.keys)) ? withCheck({ do: 'keys' as const, keys: s.keys }) : null;
  if (s.do === 'save_as') return only(s, ['do', 'path', 'keys']) && plainText(s.path, 1000) && s.path.trim() !== '' && (s.keys === undefined || (typeof s.keys === 'string' && s.keys.length <= 40 && savesByKeys(s.keys))) ? { do: 'save_as' as const, path: s.path, ...(s.keys ? { keys: s.keys as string } : {}) } : null;
  if (s.do === 'wait') return only(s, ['do', 'ms', 'expect']) && Number.isInteger(s.ms) && (s.ms as number) >= 100 && (s.ms as number) <= PLAN_WAIT_MAX_MS ? withCheck({ do: 'wait' as const, ms: s.ms as number }) : null;
  if (s.do === 'type') return only(s, ['do', 'text', 'expect']) && typeof s.text === 'string' && s.text.length >= 1 && fieldText(s.text, POINTER_LIMITS.text) ? withCheck({ do: 'type' as const, text: s.text }) : null;
  return null;
}

/** Only these arguments, and nothing else, are given. */
const only = (a: Obj, keys: string[]): boolean => Object.keys(a).every((k) => a[k] === undefined || keys.includes(k));

function parsePointer(tool: 'system_ui_point' | 'system_ui_type', app: string, a: Obj): PointerCall | null {
  if (tool === 'system_ui_type') {
    // Text typed as keys: a newline is the Return key; other control characters and direction overrides are refused.
    // eslint-disable-next-line no-control-regex
    const ok = typeof a.text === 'string' && a.text !== '' && a.text.length <= POINTER_LIMITS.text && !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(a.text);
    return ok && only(a, ['app', 'text']) ? { tool, app, text: a.text as string } : null;
  }
  const action = a.action;
  const hold = heldKeys(a.hold);
  // Held for something the pointer does: moving it alone presses nothing.
  if (hold === null || (hold && action === 'move')) return null;
  const held = hold ? { hold } : {};
  if (action === 'path') {
    if (!only(a, ['app', 'action', 'points', 'x', 'y', 'hold']) || !Array.isArray(a.points) || a.points.length < 2 || a.points.length > POINTER_LIMITS.pathPoints) return null;
    const points = a.points.map((p: unknown) => (Array.isArray(p) && p.length === 2 && coord(p[0]) && coord(p[1]) ? ([p[0], p[1]] as [number, number]) : null));
    if (!points.every((p): p is [number, number] => p !== null)) return null;
    // x and y, when given, are the first point (as every other action names where it starts).
    if ((a.x !== undefined && a.x !== points[0][0]) || (a.y !== undefined && a.y !== points[0][1])) return null;
    return { tool, app, action, x: points[0][0], y: points[0][1], points, ...held };
  }
  if (!(POINTER_ACTIONS as readonly unknown[]).includes(action) || !coord(a.x) || !coord(a.y)) return null;
  const { x, y } = a as { x: number; y: number };
  if (action === 'drag') {
    return coord(a.to_x) && coord(a.to_y) && only(a, ['app', 'action', 'x', 'y', 'to_x', 'to_y', 'hold']) ? { tool, app, action, x, y, toX: a.to_x, toY: a.to_y, ...held } : null;
  }
  if (action === 'scroll') {
    const dx = a.dx ?? 0;
    const dy = a.dy ?? 0;
    return lines(dx) && lines(dy) && (dx !== 0 || dy !== 0) && only(a, ['app', 'action', 'x', 'y', 'dx', 'dy', 'hold']) ? { tool, app, action, x, y, dx, dy, ...held } : null;
  }
  return only(a, ['app', 'action', 'x', 'y', 'hold']) ? { tool, app, action: action as Exclude<PointerAction, 'drag' | 'scroll' | 'path'>, x, y, ...held } : null;
}
