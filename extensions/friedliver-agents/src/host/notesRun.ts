// Meeting notes from the Companion: a call's transcript (text only; the audio never leaves the Companion) goes to
// an agent as a "Make meeting notes" request, in a chat of its own, and the agent's answer goes back to the
// Companion, which saves it as a Markdown file beside the transcript. See docs/VOICE.md, "Meeting notes".
import { lastReply, type AgentKey, type ChatView } from '../shared/model';
import { notesPrompt, type VoiceIn, type VoiceOut } from '../shared/voice';

type NotesMessage = Extract<VoiceIn, { type: 'notes' }>;

/** The part of AgentCore notes use. */
export interface NotesCore {
  createChat(agent: AgentKey, options?: { title?: string; messageFollows?: boolean }): Promise<Pick<ChatView, 'id' | 'label'>>;
  chat(chatId: string): ChatView | undefined;
  send(chatId: string, text: string): Promise<void>;
}

export interface NotesRunDeps {
  core: NotesCore;
  agent(): AgentKey;
  reply(message: VoiceOut): void;
  /** Shows the notes chat, when the person asked from the editor's side (not used for the Companion's requests). */
  show?(chatId: string): void;
  error?(err: unknown): void;
}

/** Notes made recently are kept this long, so a Companion that asks again (it reconnected) gets them at once. */
const KEEP = 20;

export class NotesRun {
  /** One chat per call: the notes so far and the final notes are turns of the same chat. */
  private readonly chats = new Map<string, string>();
  /** The work for each call, one request after another. */
  private readonly work = new Map<string, Promise<void>>();
  /** Finished notes by call and kind ("n1:final"), newest last. */
  private readonly made = new Map<string, string>();
  /** Requests already under way, so a repeat (a reconnect) is not made twice. */
  private readonly asked = new Set<string>();

  constructor(private readonly deps: NotesRunDeps) {}

  /** A checked notes message. Resolves when its notes were sent back (or failed). */
  take(message: NotesMessage): Promise<void> {
    const key = `${message.id}:${message.partial ? 'so-far' : 'final'}`;
    const done = this.made.get(key);
    if (done !== undefined && !message.partial) {
      this.deps.reply({ type: 'notes', id: message.id, partial: false, markdown: done });
      return Promise.resolve();
    }
    if (this.asked.has(key) && !message.partial) return this.work.get(message.id) ?? Promise.resolve();
    this.asked.add(key);
    const before = this.work.get(message.id) ?? Promise.resolve();
    const next = before.then(() => this.make(message, key)).finally(() => this.asked.delete(key));
    this.work.set(message.id, next);
    return next;
  }

  private async make(message: NotesMessage, key: string): Promise<void> {
    const { core } = this.deps;
    try {
      let chatId = this.chats.get(message.id);
      if (!chatId || !core.chat(chatId) || core.chat(chatId)?.archived) {
        const title = `Meeting notes ${new Date(message.started || Date.now()).toISOString().slice(0, 16).replace('T', ' ')}`;
        const chat = await core.createChat(this.deps.agent(), { title, messageFollows: true });
        chatId = chat.id;
        this.chats.set(message.id, chatId);
        this.deps.reply({ type: 'notes-working', id: message.id, agent: chat.label });
      } else {
        this.deps.reply({ type: 'notes-working', id: message.id, agent: core.chat(chatId)?.label ?? '' });
      }
      await core.send(chatId, notesPrompt(message));
      const chat = core.chat(chatId);
      const markdown = chat ? lastReply(chat) : '';
      if (!markdown) throw new Error('The agent gave no notes.');
      if (!message.partial) {
        this.made.set(key, markdown);
        for (const old of [...this.made.keys()].slice(0, -KEEP)) this.made.delete(old);
      }
      this.deps.reply({ type: 'notes', id: message.id, partial: message.partial, markdown });
    } catch (err) {
      this.deps.error?.(err);
      this.deps.reply({ type: 'notes-error', id: message.id, message: err instanceof Error ? err.message : String(err) });
    }
  }
}
