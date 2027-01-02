// What Maya's own window (maya-app, Swift) and her engine (main.ts) say to each other: JSON lines on the engine's own
// input and output, which only the app that started it can reach. Unlike the voice link, an answer here is the person's
// click on a card in her window, so it does approve.
import { bridgeTitle, waitingItems, type AppState, type ChatView } from '../shared/model';
import { stepSummary } from '../shared/steps';
import { modelUrl, ownModel, type OwnModel } from './models';
import type { QuestionField, QuestionValue } from '../shared/questions';

/** Who she thinks with: an agent the person is signed in to on this computer, or a model of their choice. */
export const THINKERS = ['claude', 'codex', 'gemini', 'antigravity', 'copilot', 'opencode', 'own'] as const;

export interface MayaSettings {
  agent: (typeof THINKERS)[number];
  /** The model of their choice, for `own`. Its key is never here: the app keeps it in the keychain. */
  own?: OwnModel;
  /** `money`: only for paying, deleting and what cannot be undone. `steps`: before each step that changes something. */
  asks: 'money' | 'steps';
  /** Where she works: on the screen, where the person watches, or behind it. */
  works: 'front' | 'background';
  /** Small requests are understood on the Mac itself. */
  small: boolean;
}
export const DEFAULT_SETTINGS: MayaSettings = { agent: 'claude', asks: 'steps', works: 'front', small: true };

/** The settings in `o` that are what they should be, over `was`. */
export function settingsFrom(o: unknown, was: MayaSettings = DEFAULT_SETTINGS): MayaSettings {
  const v = (typeof o === 'object' && o ? o : {}) as Record<string, unknown>;
  const own = ownModel(v.own) ?? was.own;
  const named = THINKERS.find((t) => t === v.agent) ?? was.agent;
  // A model of their choice that was never chosen cannot think.
  const agent = named === 'own' && !own ? was.agent === 'own' ? 'claude' : was.agent : named;
  return {
    agent,
    ...(own ? { own } : {}),
    asks: v.asks === 'money' || v.asks === 'steps' ? v.asks : was.asks,
    works: v.works === 'front' || v.works === 'background' ? v.works : was.works,
    small: typeof v.small === 'boolean' ? v.small : was.small,
  };
}

export type ToMaya =
  | { type: 'ask'; text: string; front?: string; how?: string }
  /** For the log: the first word was heard, she began to speak. */
  | { type: 'mark'; what: string }
  | { type: 'stop' }
  /** Her window opened: a request is on its way. */
  | { type: 'near' }
  | { type: 'new' }
  /** A job taken off the list of what waits. */
  | { type: 'drop'; id: string }
  | { type: 'answer'; id: string; allow: boolean; values?: Record<string, QuestionValue> }
  | { type: 'settings'; set: Partial<MayaSettings> }
  /** The key for an address, from the app's keychain: kept in memory only, and sent to no other address. */
  | { type: 'key'; url: string; key: string }
  /** Which models are there: at `url`, or on this computer. */
  | { type: 'models'; url?: string };

const MAX_TEXT = 20_000;

export function parseToMaya(line: string): ToMaya | null {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof o !== 'object' || !o) return null;
  if (o.type === 'stop' || o.type === 'new' || o.type === 'near') return { type: o.type };
  if (o.type === 'settings') return { type: 'settings', set: (o.set ?? {}) as Partial<MayaSettings> };
  if (o.type === 'drop') return typeof o.id === 'string' && o.id.length <= 40 ? { type: 'drop', id: o.id } : null;
  const url = modelUrl(o.url);
  if (o.type === 'models') return o.url === undefined ? { type: 'models' } : url ? { type: 'models', url } : null;
  // eslint-disable-next-line no-control-regex
  if (o.type === 'key' && url && typeof o.key === 'string' && o.key.length <= 1000 && !/[\u0000-\u0020\u007f-\uffff]/.test(o.key)) return { type: 'key', url, key: o.key };
  if (o.type === 'ask' && typeof o.text === 'string' && o.text.trim()) return { type: 'ask', text: o.text.slice(0, MAX_TEXT), ...(typeof o.front === 'string' ? { front: o.front.slice(0, 200) } : {}), ...(typeof o.how === 'string' ? { how: o.how.slice(0, 20) } : {}) };
  if (o.type === 'mark' && typeof o.what === 'string') return { type: 'mark', what: o.what.slice(0, 40) };
  // Only a true that is a true allows.
  if (o.type === 'answer' && typeof o.id === 'string') return { type: 'answer', id: o.id, allow: o.allow === true, ...(typeof o.values === 'object' && o.values ? { values: o.values as Record<string, QuestionValue> } : {}) };
  return null;
}

export interface Card {
  id: string;
  kind: 'permission' | 'review' | 'command' | 'bridge' | 'question';
  title: string;
  detail: string;
  /** Allowed only by holding the button: it pays, or cannot be taken back. */
  hold: boolean;
  money: boolean;
  fields?: QuestionField[];
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** "Open Chrome", "Use TextEdit": a step in words. */
const asked = (state: Pick<AppState, 'chats'>, chat: ChatView, i: Parameters<typeof bridgeTitle>[2]): string => bridgeTitle(state, chat, i, true).replace(/^Wants to (\w)/, (_, c: string) => c.toUpperCase());

/** A tool's code name is no step to read: "Opened Chrome", "Typed in Notes". */
const inWords = (i: Parameters<typeof stepSummary>[0]): string => {
  const title = i.title.replace(/\s+/g, ' ');
  if (!/^(Tool )?mcp__|^friedliver: /.test(title)) return title;
  const { verb, text } = stepSummary(i, 160);
  const said = verb === 'FriedLiver' ? text : `${verb} ${text}`.trim();
  return said.charAt(0).toUpperCase() + said.slice(1);
};

/** Her engine came from an editor, and its sentences say so: her own window speaks of her. Not where the person spoke of it. */
export const hers = (text: string, request = ''): string => (/friedliver/i.test(request) ? text : text.replace(/FriedLiver Assistant|FriedLiver/g, 'Maya'));

/** What waits for the person in this chat, as her window shows it, oldest first. */
export function cardsOf(state: Pick<AppState, 'chats'>, chat: ChatView): Card[] {
  return waitingItems(chat.items).flatMap((i): Card[] => {
    const plain = { hold: false, money: false };
    if (i.kind === 'bridge') {
      const title = i.moneyLine ?? asked(state, chat, i);
      return [{ id: i.requestId, kind: 'bridge', title: cut(title, 200), detail: cut([i.guard, i.text].filter(Boolean).join('\n'), 2000), hold: !!(i.money || i.final), money: !!i.money }];
    }
    if (i.kind === 'command') return [{ id: i.commandId, kind: 'command', title: 'Run a command', detail: cut([i.guard, i.commandLine].filter(Boolean).join('\n'), 2000), hold: !!i.guard, money: false }];
    if (i.kind === 'review') return [{ id: i.reviewId, kind: 'review', title: `${i.isNew ? 'Create' : 'Change'} a file`, detail: cut(i.path, 500), ...plain }];
    if (i.kind === 'permission') {
      const d = i.detail as { command?: { line?: string } } | undefined;
      return [{ id: i.requestId, kind: 'permission', title: cut(i.title, 200), detail: cut(d?.command?.line ?? '', 2000), ...plain }];
    }
    if (i.kind === 'question') return [{ id: i.requestId, kind: 'question', title: cut(i.message, 500), detail: '', ...plain, fields: i.fields }];
    return [];
  });
}

export interface Step {
  id: string;
  title: string;
  state: 'running' | 'done' | 'failed';
}

/** Her own steps in apps, as an agent names them: runLog.ts times those where they are done. */
const OWN = /^(Tool )?mcp__friedliver|^friedliver: |^system_/;

/** The steps of the request that runs now (or ran last). `others`: only the agent's own (a search, a command). */
export function stepsOf(state: Pick<AppState, 'chats'>, chat: ChatView, others = false): Step[] {
  const from = chat.items.findLastIndex((i) => i.kind === 'user') + 1;
  return chat.items.slice(from).flatMap((i): Step[] =>
    i.kind === 'tool' && !i.parent && !(others && OWN.test(i.title))
      ? [{ id: i.id, title: cut(inWords(i), 160), state: i.status === 'failed' ? 'failed' : i.status === 'completed' || !chat.busy ? 'done' : 'running' }]
      : i.kind === 'bridge' && i.state !== 'awaiting' && !others
        ? [{ id: i.requestId, title: cut(i.text.replace(/\s+/g, ' ').trim() || asked(state, chat, i), 160), state: i.state === 'denied' ? 'failed' : 'done' }]
        : []).slice(-60);
}

/** What she wrote since the last request. */
export function answerOf(chat: ChatView): string {
  const from = chat.items.findLastIndex((i) => i.kind === 'user') + 1;
  return cut(chat.items.slice(from).flatMap((i) => (i.kind === 'agent' ? [i.text] : [])).join('\n\n').trim(), 20_000);
}
