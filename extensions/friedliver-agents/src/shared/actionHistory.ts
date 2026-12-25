// App control's history (docs/SYSTEM-CONTROL.md, "Action history"): what each system_* action did, in which app,
// when, how risky it was and who let it go ahead. Pure: the host records, the page shows, the tests check the rules.
//
// Privacy, as for the audit log: an entry names the action and its target, never what was typed or filled (the
// host's summaries carry its length only), and never anything from a password field. A window screenshot is shown
// only from the temp store while it still exists (at most WINDOW_SHOT_MS); then the entry says "picture deleted".
import type { UiRisk } from './appControlMode';

/** Who let it go ahead: the person on its card, Do it, or a standing allow (this chat, always, Full auto). */
/** 'full-auto': the chat's Full auto let it go, and nobody was asked. */
export type ApprovedBy = 'you' | 'doit' | 'auto' | 'full-auto';
export const BY_WORDS: Record<ApprovedBy, string> = { you: 'You allowed it', doit: 'Do it', auto: 'Allowed before', 'full-auto': 'Full auto, not asked' };

export interface HistoryEntry {
  id: string;
  at: number;
  chatId: string;
  /** The chat's title when it ran; the agent's name for one outside FriedLiver. */
  chat: string;
  agent: string;
  tool: string;
  /** The app or site it acted on ('' for none). */
  app: string;
  /** The host's own words: "Fill text field “To” with 12 characters in Mail". Never the text itself. */
  summary: string;
  risk: UiRisk;
  by: ApprovedBy;
  ok: boolean;
  /** Why it was not done. */
  error?: string;
  /** Labelled before it ran: sends, pays, deletes for good, submits. */
  final?: boolean;
  /** "Undo last action" can take it back (undo kinds: a field's old value, or the app's own Edit ▸ Undo). */
  undo?: 'value' | 'menu' | 'window';
  undone?: boolean;
}

/** An entry as the page gets it: the picture as a data: URL while the still exists, else whether there was one. */
export interface HistoryRow extends HistoryEntry {
  picture?: { url: string } | 'deleted';
}

export interface HistoryView {
  rows: HistoryRow[];
  /** The newest entry "Undo last action" would take back, if any. */
  undoable?: string;
}

/** Entries kept (newest last); older ones drop off. */
export const HISTORY_MAX = 300;

/**
 * Whether an action cannot be taken back once it runs, so its card and its entry say so first: money always; a send
 * (a message, a post, a submitted form); and a caution whose words say it is for good or submits.
 */
const FOR_GOOD = /\b(permanently|for good|forever|empty trash|erase|wipe|submit|send|pay|purchase|place order)\b/i;
export function cannotUndo(risk: UiRisk | undefined, text: string): boolean {
  if (risk === 'money' || risk === 'send') return true;
  return risk === 'caution' && FOR_GOOD.test(text);
}
export const CANNOT_UNDO_WORDS = "Can't be undone.";

/**
 * What an agent filled or typed, out of an error before it is kept: an app's or FriedLiver's message may quote it.
 * `secrets` are the call's own strings (its value, text or steps' values).
 */
export function scrubbed(message: string, secrets: string[]): string {
  let out = message;
  for (const s of secrets) if (s && s.length >= 1) out = out.split(s).join(`(${s.length} characters)`);
  return out.length > 300 ? `${out.slice(0, 299)}…` : out;
}

/** The strings a system_* call carries that the history must never show. */
export function callSecrets(call: { tool: string } & Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of ['value', 'text']) if (typeof call[k] === 'string') out.push(call[k] as string);
  if (Array.isArray(call.steps)) for (const s of call.steps) if (s && typeof s === 'object') for (const k of ['value', 'text']) if (typeof (s as Record<string, unknown>)[k] === 'string') out.push((s as Record<string, string>)[k]);
  return out.filter((s) => s.length > 0).sort((a, b) => b.length - a.length);
}

/** The window screenshot file a system_screenshot_window result names ("Saved to <file>. Read that file…"). */
export function stillFrom(result: string): string | undefined {
  const m = /\nSaved to (.+?)\. Read that file/.exec(result);
  return m?.[1];
}

/** Filters the page offers: by chat and by app ('' = all). */
export function filterRows<T extends Pick<HistoryEntry, 'chatId' | 'app'>>(rows: T[], chatId: string, app: string): T[] {
  return rows.filter((r) => (!chatId || r.chatId === chatId) && (!app || r.app === app));
}

export type HistoryMessage = { type: 'ready' } | { type: 'undo' } | { type: 'clear' } | { type: 'log' };
export function parseHistoryMessage(raw: unknown): HistoryMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const t = (raw as { type?: unknown }).type;
  return t === 'ready' || t === 'undo' || t === 'clear' || t === 'log' ? { type: t } : null;
}
