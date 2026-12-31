// What the separate Companion app (companion-app/, companion-cross/) is told about your chats: which are
// working, which wait for you and on what, which are done. It only ever reads this; nothing comes back.
import { bridgeTitle, chatStatus, decisionOf, lastReply, taskState, waitingItems, type AppState, type ChatStatus, type ChatView, type TaskContext, type TaskState } from './model';
import { lookupChip } from './likeAPerson';
import { leftUndone } from './voice';

export interface CompanionChat {
  id: string;
  title: string;
  /** The agent's name as the chat's tab shows it. */
  agent: string;
  status: Exclude<ChatStatus, 'idle'>;
  /** Finer than status (queued, paused, stopped too): a Companion that does not know it reads status. */
  state: TaskState;
  /**
   * What it waits on you for, when it does: one short line, what is asked first and then which chat ("Wants to type in
   * an app · Open Notes. Type hello."), so a Companion that shows only its start still says what the card is.
   */
  ask?: string;
  /** Done, and its answer says that something was not done, or asks (voice.ts leftUndone): the Companion says "answered", not "finished". */
  undone?: true;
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

/** A chat's short name in a line about it: its title's first words. */
const SHORT = 32;
function shortTitle(title: string): string {
  const flat = line(title);
  return flat.length > SHORT ? `${flat.slice(0, SHORT - 1).replace(/\s+\S*$/, '')}…` : flat;
}

/**
 * What the first card waiting in a chat asks of the person, said as that chat's own ("Wants to type in an app", "Run npm
 * test", "Answer: Which Dana?"); undefined when none waits. The voice side says it too (VoiceRun waitingAsk).
 */
export function cardAsk(state: Pick<AppState, 'chats'>, chat: ChatView): string | undefined {
  for (const i of waitingItems(chat.items)) {
    if (i.kind === 'bridge') {
      const title = bridgeTitle(state, chat, i, true);
      // "Wants to type in" names its app in the card's own line; here it says it: "Wants to type in Kate".
      const app = 'system' in i.target ? i.target.system : '';
      return line(app && /\b(?:in|over|of|use)$/.test(title) ? `${title} ${shortTitle(app)}` : title);
    }
    const d = decisionOf(state, chat, i);
    if (d) return line(d.title);
  }
  return undefined;
}

/** The feed for a state: chats that have been used, newest last, without their contents. */
export function companionFeed(state: Pick<AppState, 'chats'>, now: number, pid: number, ctx: TaskContext = {}): CompanionFeed {
  const chats: CompanionChat[] = [];
  for (const chat of state.chats) {
    const status = chatStatus(chat);
    if (chat.readOnly || status === 'idle') continue;
    const asked = status === 'needs-you' ? cardAsk(state, chat) : undefined;
    const name = shortTitle(chat.title);
    const ask = asked && name ? line(`${asked} · ${name}`) : asked;
    const task = taskState(chat, ctx) ?? 'done';
    const doing = (chat.likeAPerson || chat.research === 'onScreen') && task === 'working' ? lookupChip(chat.progress) : undefined;
    chats.push({ id: chat.id, title: line(chat.title) || chat.label, agent: chat.label, status, state: task, ...(ask ? { ask } : {}), ...(doing ? { doing: line(doing) } : {}), ...(status === 'done' && leftUndone(lastReply(chat)) ? { undone: true as const } : {}) });
  }
  return { version: 1, pid, updatedAt: now, chats: chats.slice(-COMPANION_FEED_MAX_CHATS) };
}

/** Whether two feeds say the same thing, whenever they were written. */
export function sameFeed(a: CompanionFeed | undefined, b: CompanionFeed): boolean {
  return !!a && JSON.stringify(a.chats) === JSON.stringify(b.chats);
}
