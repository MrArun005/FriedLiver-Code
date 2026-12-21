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
    'file files folder computer mac pc desktop ' +
    // Words almost any request may say, and the everyday apps (a Linux run: a new request went into an old chat over one
    // such word).
    'hello hi world text type typed write written word words line lines name list today tomorrow yesterday time ' +
    'something everything anything nothing first last next back up down out off done good great nice right left top bottom ' +
    'notes note notepad textedit terminal calculator calc kate gedit libreoffice soffice writer falkon finder explorer settings'
  ).split(' '),
);
/** Words before a thing that say it is one already there: "the game", "that flight", "my notes". */
const REFERS = /^(?:the|that|this|those|these|my|our|your)$/;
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
 * The words of a request said as a thing already there: right after "the", "that", "my"… or with one word between
 * ("the game", "that cheap flight", "the reset button"; not "Delhi" in "the weather in Delhi").
 */
export function referredWords(text: string): Set<string> {
  const out = new Set<string>();
  const all = text.toLowerCase().replace(/colou?r/g, 'colour').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  all.forEach((w, i) => {
    if (all.slice(Math.max(0, i - 2), i).some((b) => REFERS.test(b))) out.add(stem(w));
  });
  return out;
}

/**
 * Which task a request is about. Only on purpose: it shares two topic words or more with what was asked of the task
 * or what its agent answered, or one it says as a thing already there ("change the button colour of the game"); the
 * one scoring most wins (the most recent on a tie). One word in passing is not enough (a Linux run: a new request
 * went into an old chat because the words looked alike). Else, for a request that points back ("make it bigger") and
 * says little else, the task last spoken to; else a new task.
 */
export function pickTask(text: string, tasks: readonly TaskCard[], now: number): TaskPick {
  const live = tasks.filter((t) => t.busy || now - t.at < TASK_FORGET_MS);
  if (!live.length) return undefined;
  const mine = topicWords(text);
  const referred = referredWords(text);
  let best: { card: TaskCard; shared: string[]; score: number } | undefined;
  for (const card of live) {
    const asked = topicWords(card.asked);
    const answered = topicWords(card.answered ?? '');
    const shared = [...mine].filter((w) => asked.has(w) || answered.has(w));
    if (shared.length < 2 && !shared.some((w) => referred.has(w))) continue;
    const score = shared.reduce((n, w) => n + (asked.has(w) ? ASKED_WEIGHT : 1), 0);
    if (!best || score > best.score || (score === best.score && card.at > best.card.at)) best = { card, shared, score };
  }
  if (best) return { chatId: best.card.chatId, why: 'topic', shared: best.shared };
  const last = [...live].sort((a, b) => b.at - a.at)[0];
  if (POINTS_BACK.test(text) && mine.size <= 2 && now - last.at < TASK_IT_MS) return { chatId: last.chatId, why: 'it', shared: [] };
  return undefined;
}

/** How a task is named when a request goes back to it: its first request's first words. */
export function taskName(asked: string): string {
  const words = asked.trim().replace(/^(?:and|then|also|now)\s+/i, '').split(/\s+/);
  const name = words.slice(0, 6).join(' ').replace(/[.,;:!?]+$/, '');
  return words.length > 6 ? `${name}…` : name;
}

/** What was asked of a task with one more request, the newest kept when it grows long. */
export function moreAsked(before: string, more: string): string {
  const all = `${before} ${more}`.trim();
  return all.length > TASK_REPLY_CHARS ? all.slice(-TASK_REPLY_CHARS) : all;
}

// ---- "Do this and do that": one sentence, two tasks ----

// What starts a job of its own: "find me a flight", "search for…", "book…", "play…", "open Spotify"… Not "make",
// "type", "write" or "draw": those are what is done in the place just opened ("open Notes and type a list").
const STARTS_TASK = /^(?:please\s+|can you\s+|could you\s+|also\s+|now\s+|next\s+)*(?:find|search|look\s+up|book|play|order|buy|email|message|text|call|remind|schedule|check|open|launch|start|go\s+to|switch\s+to|bring\s+up)\b/i;
// A part that only sets up a place ("open VS Code", "go to Gmail"): what follows is done there.
const OPENS = /^(?:please\s+|can you\s+|could you\s+|hey\s+\w+,?\s+)*(?:open|launch|start|go\s+to|switch\s+to|bring\s+up)\b/i;
// Where a sentence may part: a sentence's end, "and then", "and", "then" (with or without a comma before).
const JOINS = /(\s*[.;!?]+\s+|\s*,?\s+(?:and\s+then|and|then)\s+)/i;

/**
 * Whether `part`, said after `before` in the same breath, is a task of its own: it starts a job, points back at
 * nothing, shares no topic with what came before, and what came before was more than opening a place.
 */
export function newTaskAfter(before: string, part: string): boolean {
  const p = part.trim();
  // A word alone is no task: whisper heard "save it on the desktop as todo.txt" as "… as todo. text.", and "text" alone
  // was started as a second task.
  if (p.replace(/[.;!?,]+$/, '').split(/\s+/).length < 2) return false;
  if (!STARTS_TASK.test(p) || POINTS_BACK.test(p)) return false;
  // "Open Chrome and search for flights", "open a whiteboard and draw": what follows an opening is done there.
  if (OPENS.test(before.trim()) && !JOINS.test(before)) return false;
  const mine = topicWords(p);
  if (!mine.size) return false;
  const theirs = topicWords(before);
  return ![...mine].some((w) => theirs.has(w));
}

/** A request this soon after one that only opened a place may be what to do there (goesOnFrom). */
export const TASK_GOES_ON_MS = 30_000;

/**
 * Whether `part`, said as a request of its own right after `before`, is what to do in the place `before` only opened:
 * "Open Notes." then "Type hello." (the Companion cut one request at the pause and it became two tasks, both acting on
 * the same window). Not when `part` starts a job of its own ("Open Notes." then "Find me a flight").
 */
export function goesOnFrom(before: string, part: string): boolean {
  const b = before.trim().replace(/[.!?…]+$/, '');
  if (!OPENS.test(b) || JOINS.test(b) || /[.;!?]/.test(b)) return false;
  return !STARTS_TASK.test(part.trim()) && !QUESTION.test(part.trim());
}
/** A question ("What's the weather in Delhi?") is a request of its own, not something to do in what was opened. */
const QUESTION = /^(?:what|who|whose|when|where|why|how|which)\b/i;

/**
 * One request said as several ("open VS Code and make a game, and find me a flight to Delhi"): the tasks in it, in
 * order, each as said. A sentence that is one task comes back whole.
 */
export function splitTasks(text: string): string[] {
  const bits = text.split(JOINS);
  const groups: string[] = [bits[0] ?? ''];
  for (let i = 1; i + 1 < bits.length; i += 2) {
    const piece = bits[i + 1];
    if (piece.trim() && newTaskAfter(groups[groups.length - 1], piece)) groups.push(piece.trim());
    else groups[groups.length - 1] += bits[i] + piece;
  }
  return groups.map((g) => g.trim()).filter(Boolean);
}

/**
 * "Hey Captain, how's it going?" with no agent named, while voice has tasks: answered from them, with no model.
 * The working ones first, then the finished ones, each by its first words; at most four named.
 */
export function tasksLine(tasks: readonly { asked: string; busy: boolean }[]): string {
  if (!tasks.length) return 'Nothing on the go.';
  const list = (ts: readonly { asked: string }[]) => {
    const names = ts.slice(0, 4).map((t) => `“${taskName(t.asked)}”`);
    const more = ts.length > 4 ? `, and ${ts.length - 4} more` : '';
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}${more}` : `${names[0]}${more}`;
  };
  const working = tasks.filter((t) => t.busy);
  const done = tasks.filter((t) => !t.busy);
  const parts: string[] = [];
  if (working.length) parts.push(`${working.length === 1 ? 'One task' : `${working.length} tasks`} working: ${list(working)}.`);
  if (done.length) parts.push(`${working.length ? '' : 'All done. '}${done.length === 1 ? 'Finished' : `${done.length} finished`}: ${list(done)}.`);
  return parts.join(' ');
}
