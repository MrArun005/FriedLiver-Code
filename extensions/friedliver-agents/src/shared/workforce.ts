// Named agents ("the workforce"): the person names agents and talks to each by name, several working at once —
// "Hey Pilot, work on another React project" while Forge keeps building. Each named agent is its own chat, its own
// project folder and an optional role (the tools it may use). Pure: names, roles, and what a sentence asks of whom,
// so the host, the Command Center and the tests agree. See docs/WORKFORCE.md.
import { isStopPhrase } from './voice';
import type { AgentKey, ChatView } from './model';
import { excerpt, statusOf } from './view';
import { inbox } from './inbox';

/** What a named agent may use. `code`: edit files and run commands; `browser`: FriedLiver's browser; `apps`: app control; `agents`: ask other agents. */
export type ToolGroup = 'code' | 'browser' | 'apps' | 'agents';
export const TOOL_GROUPS: readonly ToolGroup[] = ['code', 'browser', 'apps', 'agents'];

export type RoleKey = 'all' | 'build' | 'research' | 'review' | 'operate';
export const ROLES: Record<RoleKey, { title: string; hint: string; tools: readonly ToolGroup[] }> = {
  all: { title: 'Generalist', hint: 'Code, the browser, your apps and other agents', tools: TOOL_GROUPS },
  build: { title: 'Builder', hint: 'Edits files, runs commands, uses the browser', tools: ['code', 'browser', 'agents'] },
  research: { title: 'Researcher', hint: 'Reads and browses; changes nothing', tools: ['browser', 'agents'] },
  review: { title: 'Reviewer', hint: 'Reads the project only; changes nothing', tools: [] },
  operate: { title: 'Operator', hint: 'Works in your apps and the browser; no code changes', tools: ['apps', 'browser'] },
};
export const ROLE_KEYS = Object.keys(ROLES) as RoleKey[];
export const isRoleKey = (v: unknown): v is RoleKey => typeof v === 'string' && v in ROLES;

/** Whether a role lets its agent use this group of tools. No role is everything. */
export function roleAllows(role: RoleKey | undefined, group: ToolGroup): boolean {
  return !role || ROLES[role].tools.includes(group);
}

/** The group a FriedLiver tool belongs to; undefined for what every agent keeps (memory, the index, listing). */
export function toolGroup(tool: string): ToolGroup | undefined {
  if (tool.startsWith('system_')) return 'apps';
  if (tool.startsWith('browser_')) return 'browser';
  if (tool === 'ask_agent' || tool === 'send_to_chat') return 'agents';
  return undefined;
}

/** The names it starts with: original names, never a studio's characters. The person renames, adds and removes. */
export const DEFAULT_CREW: readonly { name: string; role: RoleKey }[] = [
  { name: 'Pilot', role: 'all' },
  { name: 'Forge', role: 'build' },
  { name: 'Scout', role: 'research' },
  { name: 'Warden', role: 'review' },
];

/** At most this many named agents. */
export const MAX_CREW = 12;

/** A name as kept: letters, digits, an apostrophe or hyphen, one or two words, 2–24 characters; null when it is not a name. */
export function cleanCrewName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const flat = name.normalize('NFC').replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (flat.length < 2 || flat.length > 24 || flat.split(' ').length > 2 || !/^\p{L}/u.test(flat)) return null;
  return flat.split(' ').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();

/** One word: its folded letters and where it ends in the text. */
function tokens(text: string): { word: string; start: number; end: number }[] {
  const out: { word: string; start: number; end: number }[] = [];
  const re = /[\p{L}\p{N}']+/gu;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ word: fold(m[0]).replace(/'s$/, '').replace(/^'+|'+$/g, ''), start: m.index, end: m.index + m[0].length });
  return out;
}

/** The words of a name, as a recognizer may write it ("Iron Man", "IronMan"). */
function nameForms(name: string): string[][] {
  const spaced = name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
  const forms = [name, spaced, name.replace(/[\s-]+/g, ''), name.replace(/-/g, ' ')].map((f) => tokens(f).map((t) => t.word)).filter((f) => f.length);
  return [...new Map(forms.map((f) => [f.join(' '), f])).values()];
}

/** The greetings that may come before a name ("Hey Pilot", "Okay Scout"). */
const GREETINGS = new Set(['hey', 'hi', 'hay', 'hello', 'okay', 'ok', 'yo']);

/** "How's it going", "what are you doing", "status": the person asks how the work goes. */
const STATUS = [
  /^(so )?how('?s| is| are) (it|things|that|the work|work|everything|you) (going|coming along|getting on|doing)\b/,
  /^how('?s| is) (it|that|the work) (look|looking)\b/,
  /^how are you (getting on|doing)\b/,
  /^what('?s| is| are) (you|the) (doing|working on|status|progress)\b/,
  /^what are you (up to|doing|working on)\b/,
  /^(status|progress|update|status update|any update|any progress)( please)?$/,
  /^are you (done|finished)( yet)?$/,
  /^where are you( at)?( with (it|that))?$/,
];

/** Whether these words ask how the work goes rather than give work. */
export function isStatusQuestion(text: string): boolean {
  const flat = (fold(text).match(/[\p{L}\p{N}']+/gu) ?? []).map((w) => w.replace(/’/g, "'")).join(' ');
  return !!flat && flat.split(' ').length <= 8 && STATUS.some((re) => re.test(flat));
}

/** "new agent Jarvis, …", "create an agent called Jarvis …", "make a new agent named Jarvis: …". */
const CREATE = /^(?:(?:please )?(?:create|make|add|start|spin up)(?: me)? (?:a |an )?(?:new )?agent (?:called |named )?|new agent (?:called |named )?)/;

export type Route =
  /** Work for that agent ("" when only its name was said: the next words are for it). */
  | { kind: 'task'; name: string; text: string }
  /** "Hey Pilot, stop": that agent only. */
  | { kind: 'stop'; name: string }
  /** "Hey Pilot, how's it going". */
  | { kind: 'status'; name: string }
  /** "New agent Jarvis, …": a named agent to add, and its first task ("" when none yet). */
  | { kind: 'create'; name: string; text: string }
  /** No name: the words are for whoever voice talks to now. */
  | { kind: 'none'; text: string };

/**
 * Whom a sentence is for, by name: "Hey Pilot, …", "Pilot, …", "Okay Scout …" at its start, or `to` (the name the
 * Companion's wake word heard). The longest name that matches wins, on whole words, so "Max" never takes what was said
 * to "Maxine" and "Forge" not "Forgery". A name said inside the sentence ("ask Pilot about it") routes nothing.
 */
export function routeWords(text: string, names: readonly string[], to?: string): Route {
  const spoken = text.trim();
  const tok = tokens(spoken);
  const rest = (from: number) => spoken.slice(from).replace(/^[\s,.!?;:—–-]+/u, '').trim();
  const what = (name: string, words: string): Route => {
    if (!words) return { kind: 'task', name, text: '' };
    if (isStopPhrase(words)) return { kind: 'stop', name };
    if (isStatusQuestion(words)) return { kind: 'status', name };
    return { kind: 'task', name, text: words };
  };
  // A new agent, named in so many words.
  const flat = tok.map((t) => t.word).join(' ');
  const create = CREATE.exec(flat.replace(/^(hey|hi|okay|ok) /, ''));
  if (create) {
    const skip = (create[0].trim().split(' ').length) + (/^(hey|hi|okay|ok) /.test(flat) ? 1 : 0);
    const nameTok = tok.slice(skip, skip + 2);
    // One word, or two when the second is followed by punctuation ("new agent Night Owl, …").
    const two = nameTok.length === 2 && /^[\s]*[,:.!?—–-]/u.test(spoken.slice(nameTok[1].end));
    const picked = two ? nameTok : nameTok.slice(0, 1);
    const name = picked.length ? cleanCrewName(spoken.slice(picked[0].start, picked[picked.length - 1].end)) : null;
    if (name) {
      const known = names.find((n) => fold(n) === fold(name));
      const words = rest(picked[picked.length - 1].end);
      return known ? what(known, words) : { kind: 'create', name, text: words };
    }
  }
  // Longest names first: "Max Two" before "Max".
  const ordered = [...names].sort((a, b) => b.length - a.length);
  const at = GREETINGS.has(tok[0]?.word ?? '') ? 1 : 0;
  for (const name of ordered) {
    for (const form of nameForms(name)) {
      if (form.every((w, k) => tok[at + k]?.word === w)) return what(name, rest(tok[at + form.length - 1].end));
    }
  }
  if (to) {
    const named = names.find((n) => fold(n) === fold(to.trim()));
    if (named) return what(named, spoken);
  }
  return { kind: 'none', text: spoken };
}

/** What a named agent is doing, for its card and for "how's it going". */
export type CrewState = 'idle' | 'working' | 'waiting-screen' | 'needs-you' | 'paused' | 'error';

export interface CrewView {
  id: string;
  name: string;
  role: RoleKey;
  /** The agent behind it (claude, codex, demo…). */
  agent: string;
  /** Its project folder, as shown (relative to the workspace when inside it). */
  folder: string;
  chatId?: string;
  state: CrewState;
  /** Its task: the chat's topic. */
  task?: string;
  /** What it does right now: its latest step, or "Waiting for the screen (Scout is using it)". */
  activity?: string;
  /** Requests of its waiting on the person. */
  waiting: number;
  /** When its last turn ended or its latest step came. */
  lastActivity?: number;
  /** Finished turns. */
  turns: number;
}

const STATE_WORDS: Record<CrewState, string> = {
  idle: 'is free',
  working: 'is working',
  'waiting-screen': 'is waiting for the screen',
  'needs-you': 'needs you',
  paused: 'is paused',
  error: 'ran into a problem',
};

/** One or two sentences that answer "how's it going", from the agent's own state. */
export function statusLine(c: CrewView): string {
  if (!c.chatId) return `${c.name} is free: no task yet.`;
  const task = c.task ? ` on “${c.task}”` : '';
  const head = `${c.name} ${STATE_WORDS[c.state]}${c.state === 'idle' ? `; last worked${task}` : task}.`;
  const now = c.state === 'waiting-screen' || c.state === 'working' ? (c.activity ? ` Now: ${c.activity}.` : '') : '';
  const asks = c.waiting ? ` ${c.waiting} request${c.waiting === 1 ? '' : 's'} wait${c.waiting === 1 ? 's' : ''} for your answer.` : '';
  return `${head}${now}${asks}`.replace(/\.\./g, '.');
}

/** "Good morning" by the person's clock. */
export function greeting(hour: number): string {
  return hour < 5 ? 'Working late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** A named agent as kept (the workspace's state): its chat is made on its first task. */
export interface CrewMember {
  id: string;
  name: string;
  role: RoleKey;
  /** The agent behind it; the voice agent (friedliver.voice.agent) when unset. */
  agent?: AgentKey;
  /** Its project folder: absolute, inside a workspace folder; the first workspace folder when unset. */
  folder?: string;
  chatId?: string;
  paused?: boolean;
}

/** Its card: the member, with what its chat is doing now. */
export function crewView(m: CrewMember, chat: ChatView | undefined, folder: string, agent: string): CrewView {
  const base = { id: m.id, name: m.name, role: m.role, agent, folder, turns: chat?.turns ?? 0, waiting: 0 };
  if (!chat || chat.archived) return { ...base, state: m.paused ? 'paused' : 'idle' };
  const status = statusOf(chat);
  const waiting = inbox({ chats: [chat] }).entries.length;
  const state: CrewState = m.paused ? 'paused' : waiting ? 'needs-you' : chat.screenWait ? 'waiting-screen' : chat.busy ? 'working' : status === 'error' ? 'error' : 'idle';
  const step = [...chat.items].reverse().find((i) => i.kind === 'tool' || i.kind === 'agent');
  const activity = chat.screenWait ?? (step?.kind === 'tool' ? step.title : step?.kind === 'agent' ? excerpt(step.text, 140) : undefined);
  return { ...base, chatId: chat.id, state, task: chat.title, ...(activity ? { activity: excerpt(activity, 140) } : {}), waiting, lastActivity: chat.lastActivity };
}
