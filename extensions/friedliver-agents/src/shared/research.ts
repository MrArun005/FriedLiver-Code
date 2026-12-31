// Research the way a person does (friedliver.research.*). The owner, 2026-12-21: "I ask how to solve a problem: instead
// of grinding in the background, it should go to the internet, search about it, get info, then use it to solve." So a
// chat that is asked a question it cannot answer for certain, or that is stuck on a step, looks it up where the person
// can watch: the official docs first, else a web search page, read on screen, at most a few pages, what it learned
// recorded with task_checkpoint, then back to the step (or the answer, naming the pages it read). Pure: the settings,
// which chats they apply to, what the agent is told, and when FriedLiver tells it to look something up instead of
// trying again. The host enforces it (core.ts: the brief, Claude's options, refusing the agent's own web tools;
// bridgeRequests.ts: the stuck note). See docs/VOICE.md, "Research the way a person does".
import { BACK_TO, LOOKING_UP, SEARCHING } from './likeAPerson';

/**
 * friedliver.research.mode. `onScreen` (the default): look things up in the person's browser, where they can watch,
 * never by the agent's own web search or fetch. `agent`: the agent may use its own web search and fetch tools. `off`:
 * no web research at all; the agent says what it does not know.
 */
export type ResearchMode = 'onScreen' | 'agent' | 'off';
export const RESEARCH_MODES: readonly ResearchMode[] = ['onScreen', 'agent', 'off'];

/** The setting's value as a mode: anything but "agent" or "off" is on screen (the default). */
export function researchModeOf(v: unknown): ResearchMode {
  return v === 'agent' || v === 'off' ? v : 'onScreen';
}

/**
 * The search page's address, `%s` for the words. DuckDuckGo: no account or sign-in, the same page in every browser,
 * and its own privacy policy says it does not keep a search history tied to a person (its statement, not something
 * FriedLiver can check). Any https search page that takes the words in its address works instead.
 */
export const DEFAULT_SEARCH_URL = 'https://duckduckgo.com/?q=%s';
export const DEFAULT_MAX_PAGES = 3;
/** The most pages friedliver.research.maxPages allows: reading more is grinding again, on screen. */
export const MAX_PAGES_LIMIT = 10;
/** The words of a search, at most: one plain question, not a pasted page. */
export const MAX_QUERY = 200;

export interface ResearchSettings {
  mode: ResearchMode;
  /** friedliver.research.typedChats: the same for typed chats (where app control works and is on). Off by default. */
  typedChats: boolean;
  /** friedliver.research.searchUrl, checked (searchUrlProblem); the default when it is not a usable address. */
  searchUrl: string;
  /** friedliver.research.preferOfficialDocs: the vendor's own docs before a web search. On by default. */
  preferOfficialDocs: boolean;
  /** friedliver.research.maxPages: pages opened per look-up, 1 to MAX_PAGES_LIMIT. */
  maxPages: number;
}

export const DEFAULT_RESEARCH: ResearchSettings = { mode: 'onScreen', typedChats: false, searchUrl: DEFAULT_SEARCH_URL, preferOfficialDocs: true, maxPages: DEFAULT_MAX_PAGES };

/**
 * Why a search address cannot be used, in plain words, or undefined when it can: https only, `%s` where the words go
 * and only after the site's name (the words never choose the site), no user name or password, one line.
 */
export function searchUrlProblem(template: unknown): string | undefined {
  if (typeof template !== 'string' || !template.trim()) return 'It is empty.';
  const t = template.trim();
  if (t.length > 500) return 'It is longer than 500 characters.';
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(t)) return 'It has spaces or line breaks in it.';
  if (!t.includes('%s')) return 'It needs %s where the search words go, like https://duckduckgo.com/?q=%s.';
  let a: URL;
  let b: URL;
  try {
    a = new URL(t.split('%s').join('a'));
    b = new URL(t.split('%s').join('b'));
  } catch {
    return 'It is not a web address.';
  }
  if (a.protocol !== 'https:') return 'It must start with https://.';
  if (a.username || a.password) return 'It must not hold a user name or password.';
  if (!a.hostname || a.host !== b.host) return 'The %s must come after the site\'s name, in the path or the query.';
  return undefined;
}

/** The words as searched: one line, no control characters, at most MAX_QUERY characters. */
export function searchWords(query: string): string {
  // eslint-disable-next-line no-control-regex
  const flat = query.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > MAX_QUERY ? flat.slice(0, MAX_QUERY).trim() : flat;
}

/** The search page for these words: each %s is the words, encoded; a template that cannot be used is the default. */
export function searchUrlFor(template: string, query: string): string {
  const use = searchUrlProblem(template) ? DEFAULT_SEARCH_URL : template.trim();
  return use.split('%s').join(encodeURIComponent(searchWords(query)));
}

/** The research settings from the person's own settings (`get` reads a friedliver.research key), checked. */
export function researchSettingsOf(get: (key: string) => unknown): ResearchSettings & { searchUrlProblem?: string } {
  const url = get('searchUrl');
  const problem = url === undefined ? undefined : searchUrlProblem(url);
  const pages = get('maxPages');
  return {
    mode: researchModeOf(get('mode')),
    typedChats: get('typedChats') === true,
    searchUrl: url === undefined || problem ? DEFAULT_SEARCH_URL : (url as string).trim(),
    preferOfficialDocs: get('preferOfficialDocs') !== false,
    maxPages: typeof pages === 'number' && Number.isInteger(pages) && pages >= 1 ? Math.min(pages, MAX_PAGES_LIMIT) : DEFAULT_MAX_PAGES,
    ...(problem ? { searchUrlProblem: problem } : {}),
  };
}

/** The settings page's view (Agents & Accounts, "Research"): the settings, why the address was not used, app control. */
export type ResearchView = ResearchSettings & { searchUrlProblem?: string; appControl: boolean };

/** One change from the settings page; the search address is asked for by the host itself (editSearchUrl). */
export type ResearchChange = { key: 'mode'; value: ResearchMode } | { key: 'typedChats' | 'preferOfficialDocs'; value: boolean } | { key: 'maxPages'; value: number };

/** The page's change if it is well formed, else null. */
export function parseResearchChange(raw: unknown): ResearchChange | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { key, value } = raw as { key?: unknown; value?: unknown };
  if (key === 'mode') return RESEARCH_MODES.includes(value as ResearchMode) ? { key, value: value as ResearchMode } : null;
  if (key === 'typedChats' || key === 'preferOfficialDocs') return typeof value === 'boolean' ? { key, value } : null;
  if (key === 'maxPages') return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_PAGES_LIMIT ? { key, value } : null;
  return null;
}

/** The three modes in plain words, for the settings page and package.json. */
export const RESEARCH_WORDS: Record<ResearchMode, { label: string; hint: string }> = {
  onScreen: {
    label: 'On screen',
    hint: "When you ask how to do something, or it gets stuck, it opens the official docs (or a search page) in your browser, reads them where you can watch, then carries on. Its own hidden web search and fetch are off.",
  },
  agent: { label: "Agent's own tools", hint: 'It may search and read the web with its own tools, in the background, as agents do in typed chats today.' },
  off: { label: 'Off', hint: 'No web research at all: when it does not know how, it says so instead of guessing.' },
};

/** Said in a typed chat when research on screen is chosen for typed chats but app control is off or not here. */
export const RESEARCH_FALLBACK =
  'Research on screen needs app control, which is off or not available here, so this chat looks things up with its own tools, as before. Turn on Mac & Windows control to look things up on screen.';

/**
 * How a new chat researches, from the settings: `likeAPerson` is a chat voice started like a person (shared/likeAPerson.ts,
 * which needs app control on), `appControl` whether app control works here and is on. `mode` undefined: as before this
 * setting (a like-a-person chat looks up on screen, any other uses its own tools); `notice`: said in the chat.
 */
export function researchFor(chat: { likeAPerson?: boolean; readOnly?: boolean }, s: ResearchSettings, appControl: boolean): { mode?: ResearchMode; notice?: string } {
  if (chat.readOnly) return {};
  if (chat.likeAPerson) return s.mode === 'onScreen' ? {} : { mode: s.mode };
  if (!s.typedChats || s.mode === 'agent') return {};
  if (s.mode === 'off') return { mode: 'off' };
  return appControl ? { mode: 'onScreen' } : { notice: RESEARCH_FALLBACK };
}

/** A chat's research, stored or as before the setting: on screen for a like-a-person chat, the agent's own otherwise. */
export function researchOf(chat: { likeAPerson?: true; research?: ResearchMode } | undefined): ResearchMode {
  return chat?.research ?? (chat?.likeAPerson ? 'onScreen' : 'agent');
}

/**
 * Whether a permission request is refused for research's sake: one of kind `fetch` (the agent's own web fetch or
 * search; host/subagentDetail.ts names Claude's WebFetch and WebSearch so) in a chat that researches on screen or not
 * at all. FriedLiver's own tools go on: FriedLiver checks them itself.
 */
export function ownWebRefused(research: ResearchMode, kind: string | undefined, friedLiverTool: boolean): boolean {
  return research !== 'agent' && kind === 'fetch' && !friedLiverTool;
}

/** The chat's line for such a request, refused without a card. */
export function ownWebAuto(research: ResearchMode): string {
  return research === 'off' ? 'Refused: web research is off' : 'Refused: in this chat, look-ups happen on screen';
}

/**
 * How to look something up on screen, for the brief (likeAPersonBrief in shared/system.ts, typedResearchBrief):
 * when, where first, the search page, how many pages, the notes the orb shows, citing, and going back to the step.
 * `typed`: a typed chat, which may also read a page FriedLiver's own browser shows.
 */
export function researchSteps(s: ResearchSettings, typed = false): string {
  const example = searchUrlFor(s.searchUrl, 'freeze top row excel');
  const read = typed
    ? "read the page with system_ui_read (or with browser_snapshot if it opened in FriedLiver's own browser)"
    : 'read the page with browser_snapshot';
  // Maya's own chats look it up in FriedLiver's browser (the owner, 2026-12-31: "in the browser we have"), so the app she is stuck in stays as it is.
  const open = typed ? 'system_open' : 'browser_open';
  const pages = `${s.maxPages} page${s.maxPages === 1 ? '' : 's'}`;
  const search = `open the search page with ${open} and its url: ${s.searchUrl.split('%s').join('<your words>')} with your words in plain language, URL-encoded (for example ${example}), and record task_checkpoint done "${SEARCHING} <your words>". Read the results on the page, then open the best ones`;
  return [
    'When the person asks how to do something or why something happens and you are not certain, or when you are stuck on a step (it did not work twice, or you do not know how), look it up on screen instead of guessing or trying things again.',
    s.preferOfficialDocs
      ? `First say in one short line what you are looking up and where. Open the official documentation or the official site, the vendor's own domain first, with ${open} and its url: ${typed ? "it opens in the person's browser (add `in` with a browser's name from system_apps to pick one)" : "it opens in FriedLiver's own browser, beside your work (where that is not there, system_open and system_ui_read)"}. Use the site's own search there${typed ? '' : ' by its address'}, and ${read}. If the official site does not have it, ${search}.`
      : `First say in one short line what you are looking up. ${search[0].toUpperCase()}${search.slice(1)}, official documentation first among them; ${read}.`,
    `Read at most ${pages} for one question, each on screen: never fetch a page in the background.`,
    `Record it with task_checkpoint: once the page is open, done "${LOOKING_UP} <site>" with the step you were stuck on as the evidence; once you have the answer, done "${BACK_TO} <that step>" with what you learned and the page it is on as the evidence.`,
    'For a question, answer after reading, and name the pages you read (their titles and addresses). For a task, use what you learned from the step you were stuck on, and name the pages in your last message.',
  ].join(' ');
}

/** What a like-a-person chat is told about its own tools, by the research it does. */
export function likeAPersonOwnTools(mode: ResearchMode): string {
  return mode === 'agent'
    ? 'Never use your own shell or terminal, file reading or writing, or sub-agents for it, even where you have them: FriedLiver refuses them in this chat. To look something up you may use your own web search and web fetch (the person chose that in Research: Mode).'
    : 'Never use your own web search, web fetch, shell or terminal, file reading or writing, or sub-agents for it, even where you have them: FriedLiver refuses them in this chat.';
}

/** Said instead of the look-up steps when research is off. */
export const NO_RESEARCH =
  'Do not look things up on the web in this chat, on screen or with your own tools: the person turned research off (Research: Mode "off"). When you do not know how to do a step, say so in one sentence instead of trying things.';

/**
 * Sent before a typed chat's first request when friedliver.research applies to typed chats (researchFor); undefined
 * for a chat that uses its own tools, as before. Its other tools work as always.
 */
export function typedResearchBrief(s: ResearchSettings, mode: ResearchMode): string | undefined {
  if (mode === 'agent') return undefined;
  if (mode === 'off') return `FriedLiver: ${NO_RESEARCH} Your other tools work as usual.`;
  return [
    'FriedLiver: in this chat, look things up the way the person does, on screen where they can watch (Research: Mode "on screen").',
    'Never use your own web search or web fetch: FriedLiver refuses them here. Your other tools work as usual.',
    researchSteps(s, true),
    'Then carry on from that step: do not start over.',
  ].join(' ');
}

// ---- When to look it up instead of trying again ----

/** A result that says nothing happened, though the call itself went through ("…, so nothing was typed"). */
const NOTHING_DONE = /\bnothing was (?:done|typed|pressed|changed)\b|\bnot done\b|\bdid not take it\b|\bnothing in its window changed\b/i;
/** Failures that need a fresh read, the person, or a setting, not a look-up: never counted. */
const NOT_KNOWLEDGE =
  /out of date|changed after|read the window again|ask again|took over|turned off|refused|denied|declined|not allowed|did not allow|password|too many|stopped|not the latest read|cut off part way|new instruction|budget|wait(?:s|ing)? (?:for|on) the (?:user|person)|was closed|(?:not|isn't) available|not supported|permission/i;
/** What was looked for is not there. */
const NOT_THERE = /\bnot found\b|\bno such\b|\bcan(?:no|')t find\b|\bcould(?:n't| not) find\b|\bnothing that takes text\b|\bnot there any more\b|\bisn't there\b|\bdoes(?:n't| not) exist\b/i;
/** The agent's own words that it does not know how. */
const DONT_KNOW = /\bi\s+(?:don't|do not|can't|cannot)\s+(?:know|tell|figure out|work out)\b|\bi(?:'m| am)\s+not\s+sure\s+(?:how|where|which|what|why)\b|\bi\s+(?:can't|cannot|couldn't|could not)\s+find\s+(?:out\s+)?(?:how|where|which)\b/i;

/** Whether a step's outcome counts as not working, for the stuck rule. */
export function didNotWork(ok: boolean, text: string): boolean {
  if (NOT_KNOWLEDGE.test(text)) return false;
  return !ok || NOTHING_DONE.test(text) || NOT_THERE.test(text);
}

/** Whether the agent's own message says it does not know how. */
export function saysItDoesNotKnow(text: string | undefined): boolean {
  return !!text && DONT_KNOW.test(text);
}

/** A system_* call as the stuck rule sees it: its tool and what it names. */
export type StepCall = { tool: string; [key: string]: unknown };

/** The same step: its tool and what it names, without the read it came from (that changes every read). */
export function stepKey(call: StepCall): string {
  const rest = Object.entries(call)
    .filter(([k]) => k !== 'observation')
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(rest);
}

export type StuckWhy = 'same' | 'notThere' | 'dontKnow';

/** The note for the next window read once a chat is stuck, by why and by how it researches. */
export function stuckNote(why: StuckWhy, mode: ResearchMode): string {
  const what =
    why === 'same'
      ? "You've tried this twice and it did not work."
      : why === 'notThere'
        ? 'Twice now what you looked for was not there.'
        : 'You said you do not know how.';
  const then =
    mode === 'onScreen'
      ? 'Look it up on screen before trying again: the official docs, or the search page, with system_open and its url; read it with system_ui_read, then go back to the step.'
      : mode === 'agent'
        ? 'Look it up before trying again (your own web search is allowed in this chat), then go back to the step.'
        : 'Do not try it a third time: research is off in this chat, so say in one sentence what you could not do and why.';
  return `FriedLiver's note (not the app's): ${what} ${then}`;
}

interface Watch {
  turn: number;
  failures: Map<string, number>;
  notThere: number;
  /** The agent's words that already gave a note, so the same message does not give it again. */
  saidNoted?: string;
}

/**
 * When a chat should look something up instead of trying again, from what FriedLiver sees of its system_* steps (in
 * bridgeRequests.ts) and its own words. Stuck: the same step did not work twice (stepKey, didNotWork), or twice in a
 * row what it looked for was not there (any target), or its latest message in this turn says it does not know how. A
 * step that worked (other than a read) clears it; the person's next message (a new `turn`) clears it; the note is
 * given once, then counting starts again. Cheap and deterministic: no model.
 */
export class StuckWatch {
  private readonly chats = new Map<string, Watch>();

  private watch(chatId: string, turn: number): Watch {
    let w = this.chats.get(chatId);
    if (!w || w.turn !== turn) {
      w = { turn, failures: new Map(), notThere: 0, saidNoted: w?.saidNoted };
      this.chats.set(chatId, w);
    }
    return w;
  }

  /**
   * A system_* step's outcome: `ok` false when it threw (`text` its message), true with its result otherwise. Of a
   * result only FriedLiver's first line is weighed: what follows may be the app's own words ("Page not found"), and a
   * window read that went through never counts.
   */
  saw(chatId: string, turn: number, call: StepCall, ok: boolean, text: string): void {
    const w = this.watch(chatId, turn);
    if (ok && call.tool === 'system_ui_read') return;
    if (ok) text = (text.split('\n', 1)[0] ?? '').slice(0, 300);
    if (!didNotWork(ok, text)) {
      // Only a step that worked clears it; one refused for another reason ("read the window again") says nothing.
      if (ok) {
        w.failures.clear();
        w.notThere = 0;
      }
      return;
    }
    const key = stepKey(call);
    w.failures.set(key, (w.failures.get(key) ?? 0) + 1);
    w.notThere = NOT_THERE.test(text) ? w.notThere + 1 : 0;
  }

  /** Why the chat is stuck now, if it is; `said` is the agent's latest message in this turn. */
  why(chatId: string, turn: number, said?: string): StuckWhy | undefined {
    const w = this.watch(chatId, turn);
    if ([...w.failures.values()].some((n) => n >= 2)) return 'same';
    if (w.notThere >= 2) return 'notThere';
    if (saysItDoesNotKnow(said) && said !== w.saidNoted) return 'dontKnow';
    return undefined;
  }

  /** The note for the next window read, once per stuck spell; undefined when not stuck. */
  note(chatId: string, turn: number, mode: ResearchMode, said?: string): string | undefined {
    const why = this.why(chatId, turn, said);
    if (!why) return undefined;
    const w = this.watch(chatId, turn);
    w.failures.clear();
    w.notThere = 0;
    if (said && saysItDoesNotKnow(said)) w.saidNoted = said;
    return stuckNote(why, mode);
  }

  /**
   * After a system_* step of `chat` (bridgeRequests.ts system): counts it, and gives a window read's text back with
   * the note in front when the chat is stuck. Other results and every failure go back as they were.
   */
  after(chat: StuckChat, call: StepCall, ok: boolean, text: string): string {
    const { turn, said } = turnOf(chat.items);
    this.saw(chat.id, turn, call, ok, text);
    if (!ok || call.tool !== 'system_ui_read') return text;
    const note = this.note(chat.id, turn, researchOf(chat), said);
    return note ? `${note}\n\n${text}` : text;
  }

  forget(chatId: string): void {
    this.chats.delete(chatId);
  }
}

/** What StuckWatch reads of a chat. */
export interface StuckChat {
  id: string;
  likeAPerson?: true;
  research?: ResearchMode;
  items: readonly { kind: string; text?: string }[];
}

/** The person's messages so far (the turn) and the agent's latest message after the last of them, if any. */
export function turnOf(items: StuckChat['items']): { turn: number; said?: string } {
  let turn = 0;
  let said: string | undefined;
  for (const i of items) {
    if (i.kind === 'user') {
      turn++;
      said = undefined;
    } else if (i.kind === 'agent' && typeof i.text === 'string') said = i.text;
  }
  return { turn, ...(said ? { said } : {}) };
}
