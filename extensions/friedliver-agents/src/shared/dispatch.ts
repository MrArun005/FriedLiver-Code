// The brain in front of the agents (the owner, 2026-12-18): each spoken request that names no agent is its own task
// in a chat of its own, and a later request about one of them goes back to that chat. "Make a tic-tac-toe game in VS
// Code" → task A; "find me a flight to Delhi" → task B; "open a whiteboard and draw a tree" → task C; "change the
// button colour of the game" → back to A. Decided here, with no model: by the words a request shares with each task
// (what was asked of it and what its agent answered), and "it"/"that" for the task last spoken to.

/** One task voice started: its chat, and the words it is known by. */
export interface TaskCard {
  chatId: string;
  /** What the person asked of it. */
  asked: string;
  /** What its agent last answered (the first TASK_REPLY_CHARS). */
  answered?: string;
  /** When it was last spoken to (ms). */
  at: number;
  busy?: boolean;
}

/** Where a request goes: a task's chat, and why; undefined is a new task. */
export type TaskPick = { chatId: string; why: 'topic' | 'it'; shared: string[] } | undefined;

/** A word the request shares with what was asked of a task counts twice one shared only with what its agent answered. */
const ASKED_WEIGHT = 2;

/** A task not spoken to for this long, and not working, is not looked for any more. */
export const TASK_FORGET_MS = 30 * 60_000;
/** "Make it bigger" goes to the task last spoken to only this soon after. */
export const TASK_IT_MS = 10 * 60_000;
/** At most this many tasks are remembered (the newest). */
export const TASK_MAX = 12;
/** How much of an agent's answer a card keeps. */
export const TASK_REPLY_CHARS = 2000;

// Words that tell nothing about which task: function words, the asking, and the apps and places work happens in (two
// tasks in Chrome are not one task).
const NOT_TOPIC = new Set(
  (
    'a an the and or but then also too so to of in on at by for from with into onto over under about as is are was were be been ' +
    'am do does did done doing have has had i me my mine you your we us our they them their he she his her its it this that these those ' +
    'there here what which who whom how when where why all any some each every no not now just again more less very really ' +
    'please hey ok okay can could would will shall should may might must let lets want need like go get got give make made ' +
    'create open opened find search show look see start run use put set change add remove take try keep turn bring tell ask ' +
    'new another other one two thing things bit little lot way also yes yeah sure thanks thank ' +
    'app apps application window windows screen tab tabs page browser chrome safari edge firefox editor code vs vscode visual studio ' +
    'file files folder computer mac pc desktop'
  ).split(' '),
);
// A request that points back at something already there: "make it bigger", "change its colour", "do that again".
const POINTS_BACK = /\b(it|its|it's|that|this|them|those|these|there)\b/i;

/** A word as it is compared: lowercased, a plural or -ing reduced ("buttons" → "button", "colours" → "colour"). */
export function stem(word: string): string {
  const w = word.toLowerCase();
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** The words of a request that say what it is about. */
export function topicWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().replace(/colou?r/g, 'colour').split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || NOT_TOPIC.has(raw) || /^\d+$/.test(raw)) continue;
    const w = stem(raw);
    if (!NOT_TOPIC.has(w)) out.add(w);
  }
  return out;
}

/**
 * Which task a request is about. The one sharing the most topic words with it (the most recent on a tie); else, for a
 * request that points back ("make it bigger") and says little else, the task last spoken to; else a new task.
 */
export function pickTask(text: string, tasks: readonly TaskCard[], now: number): TaskPick {
  const live = tasks.filter((t) => t.busy || now - t.at < TASK_FORGET_MS);
  if (!live.length) return undefined;
  const mine = topicWords(text);
  let best: { card: TaskCard; shared: string[]; score: number } | undefined;
  for (const card of live) {
    const asked = topicWords(card.asked);
    const answered = topicWords(card.answered ?? '');
    const shared = [...mine].filter((w) => asked.has(w) || answered.has(w));
    if (!shared.length) continue;
    const score = shared.reduce((n, w) => n + (asked.has(w) ? ASKED_WEIGHT : 1), 0);
    if (!best || score > best.score || (score === best.score && card.at > best.card.at)) best = { card, shared, score };
  }
  if (best) return { chatId: best.card.chatId, why: 'topic', shared: best.shared };
  const last = [...live].sort((a, b) => b.at - a.at)[0];
  if (POINTS_BACK.test(text) && mine.size <= 2 && now - last.at < TASK_IT_MS) return { chatId: last.chatId, why: 'it', shared: [] };
  return undefined;
}

/** What was asked of a task with one more request, the newest kept when it grows long. */
export function moreAsked(before: string, more: string): string {
  const all = `${before} ${more}`.trim();
  return all.length > TASK_REPLY_CHARS ? all.slice(-TASK_REPLY_CHARS) : all;
}
