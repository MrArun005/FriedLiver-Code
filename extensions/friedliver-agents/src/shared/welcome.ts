// The Welcome page's one sentence of state and its three lists (COMPONENTS.md v2 §2.38), from the chats:
// one source, so the page never disagrees with the board.
import type { SignInState } from './accounts';
import type { ChatView } from './model';
import { needsYou, statusOf } from './view';

export interface WelcomeSummary {
  needs: ChatView[];
  working: ChatView[];
  /** Finished since local midnight, newest first. */
  done: ChatView[];
  /** "Two agents are working and three things need you. 5 tasks done today, $4.20 spent." */
  sentence: string;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const count = (n: number, one: string, many: string) => `${n < WORDS.length ? WORDS[n] : n} ${n === 1 ? one : many}`;

export function welcomeSummary(chats: ChatView[], now: number): WelcomeSummary {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const since = midnight.getTime();
  const needs = chats.filter(needsYou);
  const working = chats.filter((c) => c.busy && !needsYou(c));
  const done = chats.filter((c) => statusOf(c) === 'done' && c.lastActivity >= since).sort((a, b) => b.lastActivity - a.lastActivity);
  const costs = chats.flatMap((c) => (c.usageLog ?? []).filter((u) => u.at >= since && u.cost).map((u) => u.cost!));
  const currency = costs[0]?.currency;
  const spent = currency ? costs.filter((c) => c.currency === currency).reduce((n, c) => n + c.amount, 0) : 0;
  const parts: string[] = [];
  if (working.length || needs.length) {
    const w = working.length ? `${count(working.length, 'agent is', 'agents are')} working` : '';
    const n = needs.length ? `${count(needs.length, 'thing needs', 'things need')} you` : '';
    const s = [w, n].filter(Boolean).join(' and ');
    parts.push(`${s.charAt(0).toUpperCase()}${s.slice(1)}.`);
  } else parts.push(chats.length ? 'Your agents are idle.' : 'Describe a task and an agent starts on it.');
  const tail = [done.length ? `${done.length} task${done.length === 1 ? '' : 's'} done today` : '', currency && spent > 0 ? `${new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(spent)} spent` : ''].filter(Boolean);
  if (tail.length) parts.push(`${tail.join(', ')}.`);
  return { needs, working, done, sentence: parts.join(' ') };
}

/** An agent's tile on the first-run Welcome page: its sign-in in plain words, and whether it still needs connecting. */
export function connectStatus(state: SignInState | undefined): { words: string; connected: boolean } {
  switch (state) {
    case 'signed-in':
      return { words: 'Connected', connected: true };
    case 'needs-sign-in':
      return { words: 'Installed, needs sign-in', connected: false };
    case 'not-installed':
      return { words: 'Not installed', connected: false };
    case 'error':
      return { words: 'Problem signing in', connected: false };
    default:
      return { words: 'Not checked yet', connected: false };
  }
}

/** The `{ draft }` the built-in Agents window's redirect passes (patch 0230): its text, capped, or nothing. */
export function draftFrom(opts: unknown): string | undefined {
  const d = typeof opts === 'object' && opts !== null ? (opts as { draft?: unknown }).draft : undefined;
  return typeof d === 'string' && d.trim() ? d.slice(0, 20_000) : undefined;
}

/**
 * Whether Start can hand the request to this agent now. Not when Agents & Accounts last found it not installed, not
 * signed in, or failing: the words stay in the box and the page says what to do. Not checked yet: it starts, and the
 * chat says what is missing if anything is (with Install and Try again).
 */
export function canStart(agent: string, state: SignInState | undefined): { ok: true } | { ok: false; title: string; detail: string } {
  if (agent === 'demo' || state === undefined || state === 'signed-in') return { ok: true };
  const name = agent === 'claude' ? 'Claude' : agent === 'codex' ? 'Codex' : agent === 'gemini' ? 'Gemini' : agent === 'antigravity' ? 'Antigravity' : 'The agent';
  const why = state === 'not-installed' ? `${name} isn’t installed yet.` : state === 'needs-sign-in' ? `${name} is installed but not signed in.` : `${name} had a problem signing in.`;
  return { ok: false, title: 'No agent connected yet', detail: `${why} Your request stays here: set it up, then press Start again.` };
}

/** What an agent is doing, on the Welcome page: never "idle" for one that is not installed (it can't be). */
export function agentWords(signIn: SignInState | string | undefined, working: number, waiting: number): string {
  if (signIn === 'not-installed') return 'Not installed';
  return [working && `${working} working`, waiting && `${waiting} need${waiting === 1 ? 's' : ''} you`].filter(Boolean).join(', ') || 'idle';
}

/** The task typed with no folder open, waiting for the folder: when it is one and less than ten minutes old. */
export function pendingTask(v: unknown, now: number, isAgent: (a: unknown) => boolean): { agent: string; prompt: string } | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const t = v as { agent?: unknown; prompt?: unknown; at?: unknown };
  if (!isAgent(t.agent) || typeof t.prompt !== 'string' || !t.prompt.trim() || typeof t.at !== 'number' || now - t.at > 10 * 60_000 || now < t.at) return undefined;
  return { agent: t.agent as string, prompt: t.prompt };
}

/** A folder under the home folder as "~\…", so the Welcome page's Recent list shows no user name. Windows paths
 *  compare without case: a folder's fsPath starts "c:" where the home folder starts "C:". */
export function homePath(p: string, home: string, win: boolean): string {
  if (!home) return p;
  const sep = win ? '\\' : '/';
  const h = home.endsWith(sep) ? home.slice(0, -1) : home;
  const [a, b] = win ? [p.toLowerCase(), h.toLowerCase()] : [p, h];
  if (a === b) return '~';
  return a.startsWith(b + sep) ? `~${p.slice(h.length)}` : p;
}
