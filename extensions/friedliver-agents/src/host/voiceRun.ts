// What spoken (and typed) words from the Companion do in the editor: the first stable clause starts an agent's
// request in a chat of its own, later words go into that running request as follow-ups, and "stop" stops it.
// The words come checked from voiceLink.ts; when to act on them is decided in shared/voice.ts.
import type { AgentKey, ChatView } from '../shared/model';
import { DEFAULT_VOICE_TIMING, VoiceSession, type VoiceAction, type VoiceIn, type VoiceOut, type VoiceTiming } from '../shared/voice';

/**
 * Something else voice "stop" should stop as well. App control (host/system.ts) registers its `system_ui_*`
 * actions here (extension.ts wires it to `SystemControl.stop()`), so a spoken "stop" also ends an agent's
 * acting in other apps, not only the chat's turn. See docs/VOICE.md.
 */
export interface VoiceStopListener {
  /** The person said stop. `chatId` is the voice chat, when there is one. */
  voiceStop(chatId: string | undefined): void | Promise<void>;
}

/** The part of AgentCore voice uses. */
export interface VoiceCore {
  createChat(agent: AgentKey, options?: { title?: string; messageFollows?: boolean }): Promise<Pick<ChatView, 'id' | 'label'>>;
  chat(chatId: string): Pick<ChatView, 'busy' | 'archived' | 'label'> | undefined;
  send(chatId: string, text: string): Promise<void>;
  followUp(chatId: string, text: string): Promise<{ into: 'turn' | 'queue' | 'next'; done: Promise<void> }>;
  cancel(chatId: string): Promise<void>;
  clearQueue(chatId: string): void;
}

export interface VoiceRunDeps {
  core: VoiceCore;
  /** The agent a new voice chat uses. */
  agent(): AgentKey;
  /** Shows a chat voice started, so the person sees the work begin. */
  show(chatId: string): void;
  /** What happened, for the Companion's bubble. */
  reply(message: VoiceOut): void;
  /** The words still being spoken, for the editor's "Listening…" line ('' when none). */
  listening?(text: string): void;
  error?(err: unknown): void;
  now?(): number;
  timing?: VoiceTiming;
}

/** An idle voice chat this recent takes the next request as its next turn; an older one gets a new chat. */
export const VOICE_CONTINUE_MS = 5 * 60_000;

export class VoiceRun {
  private readonly session: VoiceSession;
  private chatId: string | undefined;
  private lastAt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private work: Promise<void> = Promise.resolve();
  private readonly stops = new Set<VoiceStopListener>();
  private disposed = false;
  /** Moves on at each stop: a turn that ends after a stop says nothing more ("stopped" said it). */
  private epoch = 0;

  constructor(private readonly deps: VoiceRunDeps) {
    this.session = new VoiceSession(deps.timing ?? DEFAULT_VOICE_TIMING);
  }

  /** The chat voice is working in, if any. */
  get voiceChat(): string | undefined {
    return this.chatId;
  }

  /** Registers something else "stop" stops (app control); returns how to unregister it. */
  onStop(listener: VoiceStopListener): () => void {
    this.stops.add(listener);
    return () => this.stops.delete(listener);
  }

  /** A checked message from the Companion. Resolves when what it started has been handed to the agent. */
  take(message: VoiceIn): Promise<void> {
    if (this.disposed) return this.work;
    const actions = this.session.take(message, this.now());
    this.deps.listening?.(this.session.listening);
    this.schedule();
    return this.run(actions);
  }

  /** Waits for everything taken so far to be handed over (tests). */
  idle(): Promise<void> {
    return this.work;
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** A timer for when a partial becomes stable, if one may. */
  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const at = this.session.nextDeadline();
    if (at === undefined || this.disposed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const actions = this.session.tick(this.now());
      this.deps.listening?.(this.session.listening);
      this.schedule();
      void this.run(actions);
    }, Math.max(0, at - this.now()) + 5);
    this.timer.unref?.();
  }

  /** One after another, in the order they were said. */
  private run(actions: VoiceAction[]): Promise<void> {
    for (const action of actions) {
      this.work = this.work.then(() => this.act(action)).catch((err: unknown) => {
        this.deps.error?.(err);
        this.deps.reply({ type: 'error', message: err instanceof Error ? err.message : String(err) });
      });
    }
    return this.work;
  }

  private async act(action: VoiceAction): Promise<void> {
    const { core } = this.deps;
    if (action.kind === 'stop') {
      this.epoch++;
      const id = this.current();
      if (id) {
        core.clearQueue(id);
        if (core.chat(id)?.busy) await core.cancel(id);
      }
      for (const l of this.stops) await Promise.resolve(l.voiceStop(id)).catch((err: unknown) => this.deps.error?.(err));
      this.deps.reply({ type: 'stopped' });
      return;
    }
    const failed = (err: unknown) => {
      this.deps.error?.(err);
      this.deps.reply({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    };
    let id = this.current();
    if (!id) {
      const chat = await core.createChat(this.deps.agent(), { title: action.text, messageFollows: true });
      const started = chat.id;
      id = started;
      this.chatId = id;
      this.lastAt = this.now();
      this.deps.show(id);
      // Not awaited: the turn runs while the person keeps talking; its follow-ups find it busy.
      const epoch = this.epoch;
      core.send(started, action.text).then(() => this.ended(started, epoch), failed);
      this.deps.reply({ type: 'started', agent: chat.label, text: action.text });
      return;
    }
    this.lastAt = this.now();
    const running = id;
    const epoch = this.epoch;
    const { into, done } = await core.followUp(running, action.text);
    done.then(() => this.ended(running, epoch), failed);
    this.deps.reply({ type: 'sent', text: action.text, into });
  }

  /** A turn of the voice chat ended: when nothing more of it runs or waits, the Companion is told ("done"). */
  private ended(id: string, epoch: number): void {
    if (this.disposed || this.chatId !== id || epoch !== this.epoch) return;
    // The next turn may start at once (a queued follow-up): only once the chat is idle.
    setTimeout(() => {
      if (this.disposed || this.chatId !== id || epoch !== this.epoch || this.deps.core.chat(id)?.busy) return;
      this.deps.reply({ type: 'done' });
    }, 0);
  }

  /** The voice chat, while it is still the one to talk to: running, or used in the last few minutes. */
  private current(): string | undefined {
    const id = this.chatId;
    const chat = id ? this.deps.core.chat(id) : undefined;
    if (!id || !chat || chat.archived) return (this.chatId = undefined);
    if (chat.busy || this.now() - this.lastAt < VOICE_CONTINUE_MS) return id;
    return (this.chatId = undefined);
  }
}
