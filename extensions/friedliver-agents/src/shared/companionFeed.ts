// What the separate Companion app (companion-app/, companion-cross/) is told about your chats: which are
// working, which wait for you and on what, which are done. It only ever reads this; nothing comes back.
import { chatStatus, decisions, taskState, type AppState, type ChatStatus, type TaskContext, type TaskState } from './model';
import { lookupChip } from './likeAPerson';

export interface CompanionChat {
  id: string;
  title: string;
  /** The agent's name as the chat's tab shows it. */
  agent: string;
  status: Exclude<ChatStatus, 'idle'>;
  /** Finer than status (queued, paused, stopped too): a Companion that does not know it reads status. */
  state: TaskState;
  /** What it waits on you for, when it does: one short line. */
  ask?: string;
  /**
   * A working task voice started like a person (shared/likeAPerson.ts): what it is doing on screen, from its latest
   * look-up note, "Looking it up in docs.python.org…", "Searching: freeze top row excel…" or "Back to Set the column
   * width"; also a typed task that looks things up on screen (friedliver.research, shared/research.ts). For the orb's chip.
   */
  doing?: string;
}

export interface CompanionFeed {
  version: 1;
  /** The editor window's process: a feed whose process is gone is stale. */
  pid: number;
  updatedAt: number;
  chats: CompanionChat[];
}

export const COMPANION_FEED_MAX_CHATS = 30;
const LINE = 120;

/** One line, no control characters, cut to a length a speech bubble can hold. */
function line(text: string): string {
  // eslint-disable-next-line no-control-regex
  const flat = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > LINE ? `${flat.slice(0, LINE - 1)}…` : flat;
}

/** The feed for a state: chats that have been used, newest last, without their contents. */
export function companionFeed(state: Pick<AppState, 'chats'>, now: number, pid: number, ctx: TaskContext = {}): CompanionFeed {
  const asks = new Map<string, string>();
  for (const d of decisions(state)) if (!asks.has(d.chatId)) asks.set(d.chatId, line(d.title));
  const chats: CompanionChat[] = [];
  for (const chat of state.chats) {
    const status = chatStatus(chat);
    if (chat.readOnly || status === 'idle') continue;
    const ask = status === 'needs-you' ? asks.get(chat.id) : undefined;
    const task = taskState(chat, ctx) ?? 'done';
    const doing = (chat.likeAPerson || chat.research === 'onScreen') && task === 'working' ? lookupChip(chat.progress) : undefined;
    chats.push({ id: chat.id, title: line(chat.title) || chat.label, agent: chat.label, status, state: task, ...(ask ? { ask } : {}), ...(doing ? { doing: line(doing) } : {}) });
  }
  return { version: 1, pid, updatedAt: now, chats: chats.slice(-COMPANION_FEED_MAX_CHATS) };
}

/** Whether two feeds say the same thing, whenever they were written. */
export function sameFeed(a: CompanionFeed | undefined, b: CompanionFeed): boolean {
  return !!a && JSON.stringify(a.chats) === JSON.stringify(b.chats);
}
