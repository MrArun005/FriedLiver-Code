// What spoken (and typed) words from the Companion do in the editor: the first stable clause starts an agent's
// request in a chat of its own, later words go into that running request as follow-ups, and "stop" stops it.
// The words come checked from voiceLink.ts; when to act on them is decided in shared/voice.ts.
import type { AgentKey, ChatView } from '../shared/model';
import { DEFAULT_VOICE_TIMING, VoiceSession, type VoiceAction, type VoiceIn, type VoiceOut, type VoiceTiming } from '../shared/voice';
import type { Route } from '../shared/workforce';

/** The named agents, for "Hey Pilot, …" (host/workforce.ts). */
export interface VoiceCrew {
  route(text: string, to?: string): Route;
  find(name: string): { id: string; name: string } | undefined;
  add(name: string): { id: string; name: string };
  assign(id: string, text: string): Promise<{ chatId: string; into: 'new' | 'turn' | 'queue' | 'next' }>;
  stop(id: string): Promise<void>;
  status(id: string): string;
}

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
  /** Named agents: "Hey Pilot, …" goes to Pilot, "Hey Pilot, stop" stops only Pilot. Without it, one voice chat. */
  crew?: VoiceCrew;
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
    const actions = this.session.takeFor(message, this.now());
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
      const actions = this.session.tickFor(this.now());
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

  /** The named agent each utterance is talking to, once its name was said ("Hey Pilot" … "work on the API"). */
  private readonly targets = new Map<string, { id: string; name: string }>();

  /** Words for a named agent, or undefined when they are for the voice chat. */
  private async crewAct(action: VoiceAction): Promise<boolean> {
    const crew = this.deps.crew;
    if (!crew) return false;
    const held = action.utterance ? this.targets.get(action.utterance) : undefined;
    const target = (r: { id: string; name: string }) => {
      if (!action.utterance) return;
      this.targets.set(action.utterance, r);
      for (const k of [...this.targets.keys()].slice(0, -8)) this.targets.delete(k);
    };
    if (action.kind === 'stop') {
      // "Hey Pilot, stop" arrives as a stop with "Hey Pilot" before it: that agent only.
      const named = held ?? (action.before ? this.namedOnly(crew.route(action.before, action.to)) : action.to ? crew.find(action.to) : undefined);
      if (!named) return false;
      target(named);
      await this.stopOne(named);
      return true;
    }
    const r = crew.route(action.text, action.to ?? held?.name);
    if (r.kind === 'none') return false;
    if (r.kind === 'create') {
      const made = crew.add(r.name);
      target(made);
      if (!r.text) {
        this.deps.reply({ type: 'said', agent: made.name, text: `${made.name} is ready. What should ${made.name} do?` });
        return true;
      }
      await this.give(made, r.text);
      return true;
    }
    const m = crew.find(r.name);
    if (!m) return false;
    target(m);
    if (r.kind === 'stop') await this.stopOne(m);
    else if (r.kind === 'status') this.deps.reply({ type: 'said', agent: m.name, text: crew.status(m.id) });
    else if (!r.text) this.deps.reply({ type: 'said', agent: m.name, text: `${m.name} is listening.` });
    else await this.give(m, r.text);
    return true;
  }

  /** A name and nothing else ("Hey Pilot"): that agent. */
  private namedOnly(r: Route): { id: string; name: string } | undefined {
    return r.kind === 'task' && !r.text ? this.deps.crew?.find(r.name) : undefined;
  }

  private async stopOne(m: { id: string; name: string }): Promise<void> {
    await this.deps.crew!.stop(m.id);
    this.deps.reply({ type: 'stopped' });
    this.deps.reply({ type: 'said', agent: m.name, text: `${m.name} stopped. The others keep working.` });
  }

  private async give(m: { id: string; name: string }, text: string): Promise<void> {
    const { chatId, into } = await this.deps.crew!.assign(m.id, text);
    if (into === 'new') {
      this.deps.show(chatId);
      this.deps.reply({ type: 'started', agent: m.name, text });
    } else this.deps.reply({ type: 'sent', text, into });
  }

  private async act(action: VoiceAction): Promise<void> {
    const { core } = this.deps;
    if (await this.crewAct(action)) return;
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
