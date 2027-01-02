// What spoken (and typed) words from the Companion do in the editor: a request said (at its final, joined across a
// pause the Companion cut: VoiceSession) starts an agent's work in a chat of its own, later words go into that running
// request as follow-ups, and "stop" stops it.
// The words come checked from voiceLink.ts; when to act on them is decided in shared/voice.ts.
import { existsSync } from 'node:fs';
import os from 'node:os';
import type { SystemCall } from '../bridge/protocol';
import { matchQuick, quickRun, type QuickTask } from './quickTask';
import { withDone } from './watchRun';
import { JOBS_MAX, jobKey, matchJob, takeOver, type JobCommand, type JobStep, type SavedJob } from '../shared/savedJobs';
import { aloud, instantCall, instantNeeds, instantSaid, matchInstant, matchModeChange, modeWithin, refused, type Instant, type ModeChange } from '../shared/instant';
import { brokeOff, type AgentKey, type ChatView } from '../shared/model';
import { matchOwn, type Own, type OwnDone } from '../shared/own';
import { DEFAULT_VOICE_TIMING, continuesThought, doneLine, askLine, leftUndone, isSpokenYes, waitingLine, VoiceSession, type VoiceAction, type VoiceIn, type VoiceOut, type VoiceTiming } from '../shared/voice';
import { stoppedLine, type EndedStep } from '../shared/stopped';
import type { Route } from '../shared/workforce';
import { goesOnFrom, moreAsked, newTaskAfter, pickTask, splitTasks, taskName, tasksLine, TASK_GOES_ON_MS, TASK_MAX, TASK_REPLY_CHARS, type TaskCard } from '../shared/dispatch';
import { droppedLine, laterLine, statusLine, turnOf, type Later } from '../shared/assistant';
import { isStatusQuestion } from '../shared/workforce';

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
  /**
   * After a stop, the person asked for something new (`chatId`: the chat it goes to): the stop ended what was running,
   * and what it halted must not hold the new request too. Called once, before the first request after each stop.
   */
  voiceGo?(chatId: string | undefined): void | Promise<void>;
}

/** The part of AgentCore voice uses. */
export interface VoiceCore {
  /** `noFolder`: with no folder open, the chat works in FriedLiver's own empty folder (a request is mostly about apps). */
  createChat(agent: AgentKey, options?: { readOnly?: boolean; title?: string; messageFollows?: boolean; choices?: Record<string, string | boolean>; noFolder?: boolean; likeAPerson?: boolean }): Promise<Pick<ChatView, 'id' | 'label'>>;
  chat(chatId: string): (Pick<ChatView, 'busy' | 'archived' | 'label'> & { agent?: AgentKey; items?: ChatView['items'] }) | undefined;
  send(chatId: string, text: string): Promise<void>;
  followUp(chatId: string, text: string): Promise<{ into: 'turn' | 'queue' | 'next'; done: Promise<void> }>;
  cancel(chatId: string): Promise<void>;
  clearQueue(chatId: string): void;
  /** Starts the chat's agent and session ahead of the next words (AgentCore.prepare). */
  prepare?(chatId: string, stopped?: boolean): void;
  /** Its session started, on the model `pick` names once the agent has told its models (AgentCore.ready). */
  ready?(chatId: string, pick: () => string | undefined): Promise<void>;
  removeChat?(chatId: string): Promise<void>;
  /** Resolves once the chat's turn has ended (a cancelled turn takes a moment). */
  whenIdle?(chatId: string): Promise<void>;
  /** The agent's words since the person last wrote (shared/model.ts lastReply): what "Done" says. */
  lastReplyOf?(chatId: string): string;
  /** The error that ended the chat's last turn, if one did. */
  wrongOf?(chatId: string): string | undefined;
  /**
   * One system_* call for an instant command ("scroll down", "next tab", "open Notepad": shared/instant.ts), through
   * the same approvals as an agent's in that chat. Without it, every request goes to the agent.
   */
  bridgeCall?(chatId: string, call: SystemCall, signal: AbortSignal, said?: string): Promise<string>;
  /** Hands-free: the installed app a spoken "open …" sounds like (AgentCore.appBySound). */
  appBySound?(chatId: string, heard: string): Promise<string | undefined>;
  /** The app steps of the chat's last request, to save, and doing a saved job again (AgentCore; shared/savedJobs.ts). */
  jobOf?(chatId: string): { asked: string; steps: JobStep[] };
  repeatJob?(chatId: string, job: SavedJob, signal: AbortSignal): Promise<void>;
  /** "Wait" and "go on": while held, no step begins (AgentCore.hold). */
  hold?(on: boolean, stopped?: boolean, quiet?: boolean): void;
  /** Whether a step of the chat's acts right now, not only waits (AgentCore.acting). */
  acting?(chatId: string): boolean;
  /** Whether a step in an app runs for the chat now, and whether its request also did other things (AgentCore). */
  stepping?(chatId: string): boolean;
  alsoDid?(chatId: string): boolean;
  /** Of the words the job writes, those its app shows now, to know after a repeat that it came to the same. */
  jobShows?(chatId: string, steps: readonly JobStep[]): Promise<SavedJob['shows']>;
  /** Hands-free: reads the window in front and gives it to the agent with the chat's next words (AgentCore.lookFirst). */
  lookFirst?(chatId: string, front?: string): Promise<void>;
}

export interface VoiceRunDeps {
  core: VoiceCore;
  /** The agent a new voice chat uses. */
  agent(): AgentKey;
  /** The agent the person chose for voice (friedliver.voice.agent), or undefined when they left it to FriedLiver. */
  chosen?(): AgentKey | undefined;
  /**
   * "Use auto mode", "do it in front", "in the background", "I just want to see it on the screen" (shared/instant.ts
   * matchModeChange): the editor changes the setting, or asks for a click where it would ask less; the answer is said.
   * Without it, those words go to the agent.
   */
  mode?(change: ModeChange): Promise<string>;
  /** What is asked of FriedLiver itself (shared/own.ts), done at once: returns the line said back. */
  own?(own: Own): Promise<OwnDone>;
  /** The model a new voice chat starts on (friedliver.voice.model, shared/voiceModel.ts), or undefined for the agent's own.
   * Given the request's words, a request that needs thinking may keep the agent's own model (needsBrain). */
  model?(agent: AgentKey, text?: string): string | undefined;
  /** A chat voice just made, before its first words go: hands-free starts it on Full auto (extension.ts). */
  started?(chatId: string): Promise<void>;
  /**
   * friedliver.voice.mode is "likeAPerson" (the default) and app control works here: the chats voice starts work only
   * on the screen, in front, and look things up in the official docs there (shared/likeAPerson.ts). Read for each new
   * chat; a chat keeps what it started with, so its follow-ups do too. Named agents (crew) keep their roles: their
   * chats are made by the workforce, not here. Without it, as "agent": as typed chats work.
   */
  likeAPerson?(): boolean;
  /** Shows a chat voice started, so the person sees the work begin. */
  show(chatId: string): void;
  /** What happened, for the Companion's bubble. */
  reply(message: VoiceOut): void;
  /**
   * The words heard and not sent yet, for the editor's "Listening…" line ('' when none): the words still being spoken,
   * after a request held for the rest of it (VoiceSession), so a request that waits is seen waiting.
   */
  listening?(text: string): void;
  error?(err: unknown): void;
  now?(): number;
  /** Where the editor runs (process.platform when left out): instant commands' keys differ on the Mac (zooming is Cmd). */
  platform?: NodeJS.Platform;
  /** The Mac's small brain (host/smallBrain.ts): a short request that is an instant command in other words, or null. */
  small?(text: string): Promise<Instant | null>;
  timing?: VoiceTiming;
  /** Where saved jobs are kept ("save that as morning setup"). Without it, those words go to the agent. */
  jobs?: { all(): readonly SavedJob[]; set(jobs: SavedJob[]): PromiseLike<void> };
  /** Named agents: "Hey Pilot, …" goes to Pilot, "Hey Pilot, stop" stops only Pilot. Without it, one voice chat. */
  crew?: VoiceCrew;
  /**
   * friedliver.voice.separateTasks: each new request is a task in a chat of its own, and one about an earlier task goes
   * back to its chat (shared/dispatch.ts). Without it (or false), every request goes to the one voice chat.
   */
  separateTasks?(): boolean;
  /**
   * Like a good assistant (shared/assistant.ts): one job at work, and while it is, a job of its own waits for it, a quick
   * question is answered beside it, and everything else goes to it. Without it, all goes to the one at work.
   */
  oneAtATime?(): boolean;
  /** What waits, or what is at work, changed (oneAtATime). */
  laterChanged?(): void;
  /** Where the voice chat is kept, so it goes on after FriedLiver was closed and opened again. */
  kept?: { get(): { chatId: string; at: number } | undefined; set(chat: { chatId: string; at: number } | undefined): void };
  /** What a card in this chat waits on the person for (its first, one short line), or undefined when none waits. */
  waitingAsk?(chatId: string): string | undefined;
  /** The steps in apps these chats ended since then (host/stepLog.ts): with it, a stop says what was already done. */
  stepsSince?(chatIds: ReadonlySet<string>, since: number): EndedStep[];
  /** Brings the chat to the front in the editor with its waiting card in view. */
  showWaiting?(chatId: string): void;
  /** Work is held by a "wait" and the Companion that could say "go on" is gone: asks on the screen; true to go on. */
  askHeld?(): Promise<boolean>;
}

/**
 * "Open" run together with the name after it ("Openly Bracead" for "open LibreCAD"): tried as an app by its sound, and
 * the agent's when no installed app sounds like it.
 */
function openRunOn(text: string): Instant | undefined {
  const m = /^open(?!s\b|ed\b|er\b|ing\b)([a-z]+(?: [a-z]+){0,2})[.!]?$/i.exec(text.trim());
  return m ? { kind: 'open', app: m[1] } : undefined;
}

/**
 * An idle voice chat this recent takes the next request as its next turn; an older one gets a new chat. A
 * working day: the first answer of a new chat took 6.3 s where a chat already going took 1.9 s (Claude, 27 tasks,
 * 2026-12-29). "New chat" starts one sooner.
 */
export const VOICE_CONTINUE_MS = 12 * 60 * 60_000;
/** "New chat", "start a new chat", "start fresh": the next request begins a chat of its own. */
export function wantsNewChat(text: string): boolean {
  return /^(?:(?:please|can you|maya) )*(?:(?:start|open|begin|make) )?(?:(?:a |the )?(?:new|fresh) (?:chat|conversation)|(?:start )?(?:fresh|over again))(?: please)?$/.test(text.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/ +/g, ' ').trim());
}
/** A task that asked the person a question waits this long for the answer: what they say next goes to it. */
export const ANSWER_WAIT_MS = 10 * 60_000;

/** What was done is told once the step under way has ended, or this long after the stop, saying that one had not. */
export const TELL_MS = 1500;
/** The first request after a stop waits at most this long for the stopped turn to end. */
export const STOP_ENDS_MS = 5000;

// Keep a test request and its verification instructions together in separate-task mode.
function testRequest(text: string): boolean {
  return text.includes('[Maya test task]');
}

/** While held, how often it is looked whether anything is left to hold. */
const HOLD_LOOK_MS = 500;

export class VoiceRun {
  private readonly updates = new Map<string, ReturnType<typeof setTimeout>>();

  private track(chatId: string, text: string, began: number, done: Promise<void>, failed: (e: unknown) => void): void {
    let update: ReturnType<typeof setTimeout> | undefined;
    if (testRequest(text)) {
      clearTimeout(this.updates.get(chatId));
      update = setTimeout(() => {
        this.updates.delete(chatId);
        const chat = this.deps.core.chat(chatId);
        if (this.disposed || this.stops !== began || !chat?.busy || chat.archived) return;
        const waiting = this.deps.waitingAsk?.(chatId);
        this.deps.reply({ type: 'said', agent: chat.label, text: waiting
          ? 'Your test request is waiting for you to review a permission in FriedLiver.'
          : 'I’m still working on your test request.' });
      }, 15000);
      this.updates.set(chatId, update);
    }
    const clear = () => {
      if (update && this.updates.get(chatId) === update) {
        clearTimeout(update);
        this.updates.delete(chatId);
      }
    };
    done.then(() => { clear(); this.finished(chatId, began); }, error => {
      clear();
      this.wentWrong(error, failed);
    });
  }

  /** A turn that failed: said, and the next of her list still begins, once in a row. */
  private wentWrong(error: unknown, failed = (e: unknown) => this.failed(e)): void {
    failed(error);
    if (this.failedOnce || !this.later.length) return;
    this.failedOnce = true;
    this.goOn();
  }

  private clearUpdates(): void {
    for (const update of this.updates.values()) clearTimeout(update);
    this.updates.clear();
  }

  private readonly session: VoiceSession;
  private chatId: string | undefined;
  private lastAt = 0;
  private keptRead = false;
  /**
   * How many times "stop" was said: a turn that began before the latest ends stopped, not done. A count, not a time: a
   * request said in the same breath as the stop ("Stop. Open Notes instead") began in the same millisecond, and was
   * taken for stopped too, so it never said "Done" and the Companion never heard the work end.
   */
  private stops = 0;
  /** A stop halted things (app control) that the next request must not find halted (VoiceStopListener.voiceGo). */
  private haltedByStop = false;
  /** The request the last task (separate tasks) was given, and when: "Type hello." after "Open Notes." goes on there. */
  private lastTask: { chatId: string; text: string; at: number } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The app in front when the person last spoke, as the Companion says it. */
  private front: string | undefined;
  private work: Promise<void> = Promise.resolve();
  private readonly stopListeners = new Set<VoiceStopListener>();
  private disposed = false;
  /** The tasks voice started (separate tasks), newest last. */
  private readonly cards: TaskCard[] = [];
  /** The task each utterance went to: its later clauses go there too. */
  private readonly taskOf = new Map<string, string>();
  /** The task whose agent asked the person a question (its last reply ends with one), and when: the answer goes there. */
  private asking: { chatId: string; at: number; question: string } | undefined;

  /** When each chat's request that runs now (or ran last) began: a stop tells what was done since. */
  private readonly askedAt = new Map<string, number>();
  /** Requests whose first step in an app was already told (`acted`). */
  private readonly acting = new Set<string>();
  /** The named agents' chats voice gave work to: a plain "stop" stops them too. */
  private readonly given = new Set<string>();
  /**
   * The person said "wait": no step begins, and what was said before it and not handed over yet stays where it is, until
   * they say to go on, stop, or ask for something. `let`: called once, when it ends in any way.
   */
  private holding: { gone: Promise<void>; let: () => void; asked: boolean } | undefined;
  /** How many times "wait" was said: only words begun after the latest one let go of it. */
  private holds = 0;
  /** For each utterance, how many waits there were when its first words came. */
  private readonly heardAfter = new Map<string, number>();
  /** Goes up when a named agent is stopped during a wait: what waited unsaid is dropped, as after a plain stop. */
  private drops = 0;
  /** Requests said and not handed to an agent yet (a chat being made, a window being read): a "wait" is for them too. */
  private pending = 0;
  /** A request ended while something else still ran: `done` is told once nothing does. */
  private owesDone = false;
  /** The last answer said that something was not done, or asked: the `done` after it says so too. */
  private undone = false;
  /** Counts what voice started or added, so a stop's telling is dropped when the person already asked for more. */
  private asked = 0;

  constructor(private readonly deps: VoiceRunDeps) {
    // An utterance's first sentence goes before its final only into the one voice chat that is already there: else
    // "Open Notes. Type hello." is one request, not "Open Notes." starting a chat with "Type hello." after it.
    this.session = new VoiceSession(deps.timing ?? DEFAULT_VOICE_TIMING, () => !this.deps.separateTasks?.() && !!this.current());
  }

  /** The chat voice is working in, if any. */
  get voiceChat(): string | undefined {
    return this.chatId;
  }

  /**
   * The voice chat's agent and session are started now, before the words are all said: an agent stopped while idle, or
   * a FriedLiver just opened, would else start them after the request.
   */
  warm(): void {
    if (this.deps.separateTasks?.()) return;
    const id = this.current();
    if (id && !this.deps.core.chat(id)?.busy) this.deps.core.prepare?.(id, true);
  }

  /** What waits for the job at work, in order (oneAtATime). */
  private later: Later[] = [];
  private laterCount = 0;
  /** The request at work, or the last one. */
  private atWork = '';
  /** The last job failed: what waits goes on after one that did, not after two. */
  private failedOnce = false;

  get waiting(): readonly Later[] {
    return this.later;
  }
  get request(): string {
    return this.atWork;
  }
  /** Taken off the list by hand. */
  drop(ids: readonly string[]): void {
    this.later = this.later.filter((l) => !ids.includes(l.id));
    this.deps.laterChanged?.();
  }

  /** Words said while a job is at work, when they are not for that job. True when they were taken care of here. */
  private beside(text: string): boolean {
    const id = this.current();
    const busy = !!id && !!this.deps.core.chat(id)?.busy;
    if (!this.deps.oneAtATime?.() || (!busy && !this.later.length) || this.cardWaiting()) return false;
    const turn = turnOf(text, busy ? this.atWork : '', this.later);
    const say = (line: string) => this.deps.reply({ type: 'said', agent: 'Maya', text: line, aside: true });
    if (turn.kind === 'status') say(statusLine(busy ? this.atWork : undefined, this.later));
    else if (turn.kind === 'drop') {
      say(droppedLine(this.later.filter((l) => turn.ids.includes(l.id)).map((l) => l.text)));
      this.drop(turn.ids);
    } else if (!busy || this.answering()) return false;
    else if (turn.kind === 'later') {
      say(laterLine(turn.text, turn.first ? 0 : this.later.length));
      const job = { id: `later-${++this.laterCount}`, text: turn.text };
      this.later = turn.first ? [job, ...this.later] : [...this.later, job];
      this.deps.laterChanged?.();
    } else if (turn.kind === 'aside') void this.answerBeside(text, say);
    else return false;
    return true;
  }

  /** A quick question, in a chat of its own that can only read: the job at work goes on, and its agent hears nothing of it. */
  private async answerBeside(text: string, say: (line: string) => void): Promise<void> {
    const { core } = this.deps;
    const began = this.stops;
    let id = '';
    try {
      const agent = this.deps.agent();
      id = (await core.createChat(agent, { title: text, messageFollows: true, noFolder: true, readOnly: true, ...this.modelFor(agent, text) })).id;
      this.given.add(id);
      await core.send(id, `Answer in one or two short sentences, with no steps in any app: ${text}`);
      const line = core.lastReplyOf?.(id)?.trim();
      if (!this.disposed && this.stops === began) say(line || 'I could not answer that.');
    } catch (err) {
      this.deps.error?.(err);
      if (!this.disposed && this.stops === began) say('I could not answer that now.');
    } finally {
      this.given.delete(id);
      if (id) void core.removeChat?.(id);
    }
  }

  /** The next job that waits, once nothing is at work and nothing is asked of the person. */
  private goOn(): void {
    if (this.disposed || !this.later.length || this.holding || this.working() || this.answering() || this.cardWaiting()) return;
    const [job, ...rest] = this.later;
    this.later = rest;
    this.deps.laterChanged?.();
    void this.take({ type: 'final', utterance: job.id, seq: 0, text: job.text, ago: 60_000 });
  }

  /** A chat made before anything was asked, for the next request that needs a new one. */
  private spare?: { agent: AgentKey; chat: Promise<{ id: string; label: string }> };

  /**
   * All that can be done before the first request is done now: the chat, its agent, its session and its quick model.
   * `anew`: what a chat starts with has changed, so the one made before is thrown away.
   */
  async ahead(anew = false): Promise<void> {
    const { core } = this.deps;
    if (this.disposed || !core.ready || this.deps.separateTasks?.()) return;
    const agent = this.deps.agent();
    if (this.spare && (anew || this.spare.agent !== agent)) {
      const old = this.spare;
      this.spare = undefined;
      void old.chat.then((c) => core.removeChat?.(c.id)).catch((err: unknown) => this.deps.error?.(err));
    }
    if (this.current()) return this.warm();
    if (this.spare) return void this.spare.chat.then((c) => core.prepare?.(c.id, true), () => undefined);
    const chat = (async () => {
      const made = await core.createChat(agent, { noFolder: true, ...this.newChat(agent) });
      await this.deps.started?.(made.id);
      return made;
    })();
    const spare = (this.spare = { agent, chat });
    try {
      await core.ready((await chat).id, () => this.deps.model?.(agent));
    } catch (err) {
      // Not signed in, or not there: the first request says so, from a start of its own.
      this.deps.error?.(err);
      if (this.spare !== spare) return;
      this.spare = undefined;
      void chat.then((c) => core.removeChat?.(c.id)).catch(() => undefined);
    }
  }

  /** The chat made ahead, if it is this agent's; with the request's words, on the model those want. */
  private async takeSpare(agent: AgentKey, text?: string): Promise<{ id: string; label: string } | undefined> {
    const spare = this.spare;
    if (!spare || spare.agent !== agent) return undefined;
    this.spare = undefined;
    const chat = await spare.chat.catch(() => undefined);
    if (!chat || !this.deps.core.chat(chat.id)) return undefined;
    // One that cannot start says so itself, when the request is sent in it.
    if (text !== undefined) await this.deps.core.ready!(chat.id, () => this.deps.model?.(agent, text)).catch((err: unknown) => this.deps.error?.(err));
    return chat;
  }

  /** The chat the person last spoke a request to, and when: its screen steps go first (desktopLock.ts). */
  spokenTo(): { chatId: string; at: number } | undefined {
    return this.chatId ? { chatId: this.chatId, at: this.lastAt } : undefined;
  }

  /** Registers something else "stop" stops (app control); returns how to unregister it. */
  onStop(listener: VoiceStopListener): () => void {
    this.stopListeners.add(listener);
    return () => this.stopListeners.delete(listener);
  }

  /** A checked message from the Companion. Resolves when what it started has been handed to the agent. */
  take(message: VoiceIn): Promise<void> {
    if (this.disposed) return this.work;
    if ('utterance' in message && !this.heardAfter.has(message.utterance)) {
      this.heardAfter.set(message.utterance, this.holds);
      for (const k of [...this.heardAfter.keys()].slice(0, -32)) this.heardAfter.delete(k);
    }
    if (message.type === 'hold' || message.type === 'go') {
      this.hold(message.type === 'hold', !!message.quiet);
      return this.work;
    }
    if (message.type === 'partial' || message.type === 'final') this.front = message.front;
    // "Yes" to the card an instant command waits on: told where to click now, not after the card is settled (then the
    // "yes" would find no card and go to the agent as a request).
    if (this.instantStop && message.type === 'final' && isSpokenYes(message.text) && this.cardWaiting()) {
      this.session.takeFor({ type: 'cancel', utterance: message.utterance }, this.now());
      this.deps.listening?.('');
      return this.work;
    }
    if (this.instantly(message)) return this.work;
    message = this.withAgent(message);
    const actions = this.session.takeFor(message, this.now());
    // Its own words did something (sent, held, joined or stopped), not only a held request that went before it.
    if (this.session.tookWords && 'utterance' in message) {
      this.acted.add(message.utterance);
      for (const k of [...this.acted].slice(0, -16)) this.acted.delete(k);
    }
    this.deps.listening?.(this.session.listening);
    this.schedule();
    return this.run(actions);
  }

  /** "Use Claude to open YouTube": the agent is chosen first, then what is left goes on as any other request. */
  private withAgent(message: VoiceIn): VoiceIn {
    if (message.type !== 'final' || message.to || !this.deps.own) return message;
    const own = matchOwn(message.text);
    if (own?.do !== 'agent' || !own.rest) return message;
    this.work = this.work
      .then(async () => this.deps.reply({ type: 'said', agent: 'FriedLiver', text: (await this.deps.own!(own)).said }))
      .catch((err: unknown) => this.deps.error?.(err));
    return { ...message, text: own.rest };
  }

  /** Utterances the session already acted on: never an instant command as well. */
  private readonly acted = new Set<string>();
  private lastInstant: Instant | undefined;
  /** The instant command running now, so a stop can end it. */
  private instantStop: AbortController | undefined;

  /**
   * An instant command (shared/instant.ts), matched before anything reaches the agent: a partial that is one waits
   * for its final; a final that is one runs at once, with no model, through the usual approvals. True when taken.
   */
  private instantly(message: VoiceIn): boolean {
    if ((message.type !== 'partial' && message.type !== 'final') || message.to || this.acted.has(message.utterance)) return false;
    // A request waiting for the rest of it (VoiceSession): words that go on with it are its, never a command of their
    // own ("Hi, please" … "open YouTube"); anything else goes after it.
    const held = this.session.holding;
    if (held && held.utterance !== message.utterance && (held.unfinished || held.next === message.utterance || continuesThought(message.text))) return false;
    const first = () => {
      if (!held) return;
      void this.run(this.session.release());
    };
    // FriedLiver itself: the editor does it at once, never the agent.
    const own = this.deps.own ? matchOwn(message.text, message.front) : null;
    if (own && !(own.do === 'agent' && own.rest)) {
      if (message.type === 'partial') return true;
      first();
      this.session.takeFor({ type: 'cancel', utterance: message.utterance }, this.now());
      this.deps.listening?.('');
      this.queue(async () => {
        const done = await this.deps.own!(own);
        this.deps.reply({ type: 'said', agent: 'FriedLiver', text: done.said });
        // What is left of it is on screen (a sign-in page): Maya's, as if the person had said it.
        if (done.then) void this.take({ type: 'final', utterance: `${message.utterance}+`, seq: 0, text: done.then });
      }, 'aside');
      return true;
    }
    // A change of mode: the editor's own, never the agent's.
    const change = this.deps.mode ? matchModeChange(message.text) : null;
    if (change) {
      if (message.type === 'partial') return true;
      first();
      this.session.takeFor({ type: 'cancel', utterance: message.utterance }, this.now());
      this.deps.listening?.('');
      // Not a step of the work: a wait neither holds it up nor ends with it.
      this.queue(async () => this.deps.reply({ type: 'said', agent: 'FriedLiver', text: await this.deps.mode!(change) }), 'aside');
      return true;
    }
    // "Open my budget in front of me": the way of working changes first, and the request goes on as any other.
    const how = this.deps.mode && message.type === 'final' ? modeWithin(message.text) : null;
    if (how) {
      this.work = this.work
        .then(async () => this.deps.reply({ type: 'said', agent: 'FriedLiver', text: await this.deps.mode!(how) }))
        .catch((err: unknown) => this.deps.error?.(err));
    }
    if (!this.deps.core.bridgeCall) return false;
    const jobs = this.deps.jobs;
    const job = jobs && this.deps.core.repeatJob ? matchJob(message.text, jobs.all().map((j) => j.name)) : null;
    if (jobs && job) {
      if (message.type === 'partial') return true;
      first();
      this.session.takeFor({ type: 'cancel', utterance: message.utterance }, this.now());
      this.deps.listening?.('');
      if (job.kind === 'run') this.saidAfter(message.utterance);
      this.queue(() => this.job(jobs, job, message.utterance), job.kind === 'run' ? 'work' : 'aside');
      return true;
    }
    const quick = matchQuick(message.text);
    const cmd = quick ? null : (matchInstant(message.text) ?? (this.deps.core.appBySound ? openRunOn(message.text) : undefined));
    if (!cmd && !quick) return false;
    if (message.type === 'partial') return true;
    const plan = quick ?? instantCall(cmd!, message.front, this.lastInstant, (this.deps.platform ?? process.platform) === 'darwin');
    if (!plan) return false;
    // Another app would come in front of the job at work: that waits for it (beside).
    const now = 'call' in plan && plan.call.tool === 'system_open' && this.deps.oneAtATime?.() ? this.current() : undefined;
    if (now && this.deps.core.chat(now)?.busy) return false;
    first();
    this.session.takeFor({ type: 'cancel', utterance: message.utterance }, this.now());
    this.deps.listening?.('');
    this.saidAfter(message.utterance);
    this.queue(() => this.instant(plan, message.text, message.utterance), 'work');
    return true;
  }

  /**
   * A turn voice started ended: when the whole request is done (nothing more queued, not stopped since), the
   * Companion is told in a line it can say aloud ("Done. The PDF is open."). `began`: the stop count when it began.
   */
  private finished(chatId: string, began: number): void {
    const chat = this.deps.core.chat(chatId);
    if (this.disposed || this.stops !== began) return;
    // Closed meanwhile: nothing more comes of it, and the Companion still hears that it is over.
    if (!chat || chat.archived) return this.over(began);
    // Its words went into a turn that still runs (a correction), or the turn is just being ended: told once it is over.
    // Given up here, the end was never told (a job done in 40 s was waited for 3 minutes, 2027-01-01).
    if (chat.busy) return this.watch(chatId, began);
    this.unwatch(chatId);
    // The agent broke off with no word of its own (a key that was not accepted): its send ends well all the same, and
    // "Done." was said of a job that never began.
    const broke = chat.items && brokeOff(chat.items);
    if (broke) return this.wentWrong(new Error(broke));
    this.failedOnce = false;
    const reply = this.deps.core.lastReplyOf?.(chatId) ?? '';
    // What the agent answered is part of what the task is known by ("the button" it made).
    const card = this.cards.find((c) => c.chatId === chatId);
    if (card) card.answered = reply.slice(0, TASK_REPLY_CHARS);
    // A question for the person (the request was unclear): said as it is, and their next words answer it.
    const question = askLine(reply);
    if (question) this.asking = { chatId, at: this.now(), question };
    else if (this.asking?.chatId === chatId) this.asking = undefined;
    // No word of an answer, and an error in its place (the agent isn't installed, or is signed out): that is said, never
    // "Done." (heard on a Mac without Claude, 2027-01-02).
    const wrong = reply.trim() ? undefined : this.deps.core.wrongOf?.(chatId);
    const left = !!wrong || leftUndone(reply);
    this.deps.reply({ type: 'said', agent: chat.label, text: question ?? (wrong ? `I couldn't do that. ${wrong.split('\n')[0].replace(/\s*\([^()]*`[^()]*\)/g, '')}` : doneLine(reply)), ...(left ? { undone: true } : {}) });
    this.undone = left;
    // Then, once nothing voice started still runs (a queued follow-up may start at once), the Companion is told: its
    // session shortcut starts anew instead of stopping (Companion voice.runningAfter, VoiceSession.running).
    this.over(began);
  }

  private over(began: number): void {
    setTimeout(() => {
      if (this.disposed || this.stops !== began) return;
      this.owesDone = true;
      this.settle();
    }, 0);
  }

  /** Chats whose end is still to be told, each looked at until it is idle. */
  private readonly watched = new Map<string, ReturnType<typeof setInterval>>();
  private watch(chatId: string, began: number): void {
    this.unwatch(chatId);
    const look = setInterval(() => {
      if (this.disposed || this.stops !== began) return this.unwatch(chatId);
      if (this.deps.core.chat(chatId)?.busy) return;
      this.unwatch(chatId);
      this.finished(chatId, began);
    }, HOLD_LOOK_MS);
    look.unref?.();
    this.watched.set(chatId, look);
  }
  private unwatch(chatId: string): void {
    clearInterval(this.watched.get(chatId));
    this.watched.delete(chatId);
  }

  /** The voice model (deps.model), as the new chat's session choice; nothing when the agent keeps its own. */
  private modelFor(agent: AgentKey, text?: string): { choices?: Record<string, string> } {
    const model = this.deps.model?.(agent, text);
    return model ? { choices: { model } } : {};
  }

  /** What a chat voice starts is made with: its model, and whether it works like a person (deps.likeAPerson). */
  private newChat(agent: AgentKey, text?: string): { choices?: Record<string, string>; likeAPerson?: boolean } {
    return { ...this.modelFor(agent, text), ...(this.deps.likeAPerson?.() ? { likeAPerson: true } : {}) };
  }

  /** The voice chat, or a new one titled `title`, for something done without an agent. */
  private async chatFor(title: string): Promise<string> {
    let id = this.current();
    if (!id) {
      const agent = this.deps.agent();
      const spare = await this.takeSpare(agent);
      const chat = spare ?? await this.deps.core.createChat(agent, { title, noFolder: true, ...this.newChat(agent) });
      if (!spare) await this.deps.started?.(chat.id);
      id = chat.id;
      this.chatId = id;
      this.deps.show(id);
    }
    this.used(id);
    await this.go(id);
    return id;
  }

  /** A saved job: kept, done again without an agent, forgotten, or all of them named. */
  private async job(jobs: NonNullable<VoiceRunDeps['jobs']>, cmd: JobCommand, utterance: string): Promise<void> {
    const { core } = this.deps;
    const say = (text: string) => this.deps.reply({ type: 'said', agent: 'FriedLiver', text });
    const all = jobs.all();
    if (cmd.kind === 'list') return say(all.length ? `Your saved jobs: ${all.map((j) => j.name).join(', ')}.`.slice(0, 300) : 'No saved jobs yet. After I do something, say “save that as” and a name.');
    const others = all.filter((j) => jobKey(j.name) !== jobKey(cmd.name));
    if (cmd.kind === 'forget') {
      await jobs.set(others);
      return say(`Forgot “${cmd.name}”.`);
    }
    if (cmd.kind === 'save') {
      const id = this.current();
      if (!id) throw new Error('There is nothing to save yet: ask me to do something first.');
      if (others.length >= JOBS_MAX) throw new Error(`You have ${JOBS_MAX} saved jobs already. Say “forget” and a name first.`);
      const { asked, steps } = core.jobOf!(id);
      const shows = await core.jobShows?.(id, steps);
      await jobs.set([...others, { name: cmd.name, asked, steps, ...(shows?.texts.length ? { shows } : {}), savedAt: this.now() }]);
      return say(`Saved “${cmd.name}”, ${steps.length} steps. Say its name and I do the same steps again.`);
    }
    const job = all.find((j) => j.name === cmd.name)!;
    const stop = (this.instantStop = new AbortController());
    const began = this.now();
    try {
      const id = await this.chatFor(job.name);
      if (stop.signal.aborted) return;
      this.began(id, Date.now());
      await core.repeatJob!(id, job, stop.signal);
      const ms = this.now() - began;
      await jobs.set(jobs.all().map((j) => (j.name === job.name ? { ...j, runs: (j.runs ?? 0) + 1, lastMs: ms } : j)));
      say(`Done: ${job.name}.`);
    } catch (err) {
      if (stop.signal.aborted) return;
      const message = err instanceof Error ? err.message : String(err);
      if (refused(message)) return this.deps.reply({ type: 'error', message });
      this.deps.error?.(err);
      await this.act({ kind: 'send', text: takeOver(job, err instanceof Error && 'done' in err ? Number(err.done) : 0, message), first: true, utterance });
    } finally {
      if (this.instantStop === stop) this.instantStop = undefined;
    }
  }

  private async instant(plan: { call: SystemCall; did: Instant } | QuickTask, text: string, utterance: string): Promise<void> {
    const { core } = this.deps;
    const stop = (this.instantStop = new AbortController());
    const began = this.stops;
    let id = '';
    try {
      id = await this.chatFor(text);
      if (stop.signal.aborted) return;
      this.began(id, Date.now());
      if (!('call' in plan)) {
        this.deps.reply({ type: 'started', agent: 'FriedLiver', text });
        const chatId = id;
        const end = await quickRun(plan, (call) => core.bridgeCall!(chatId, call, stop.signal), stop.signal, (t) => this.deps.reply({ type: 'said', agent: 'FriedLiver', text: t }));
        if ('agent' in end) {
          await this.act({ kind: 'send', text: withDone(text, end.agent), first: true, utterance });
          return;
        }
        this.deps.reply({ type: 'said', agent: 'FriedLiver', text: end.say });
        this.deps.reply({ type: 'done' });
        return;
      }
      const missing = instantNeeds(plan.did).find((p) => !existsSync(p.replace(/^~/, os.homedir())));
      if (missing) throw new Error(`There is no folder at ${missing}.`);
      const done = await core.bridgeCall!(id, plan.call, stop.signal, text);
      this.lastInstant = plan.did;
      this.deps.reply({ type: 'said', agent: 'FriedLiver', text: instantSaid(plan.did, done) ?? aloud(done) });
      this.over(began);
    } catch (err) {
      // Stopped: not the agent's to do instead.
      if (stop.signal.aborted) return;
      const message = err instanceof Error ? err.message : String(err);
      // A click at the pointer that could not be done (nothing FriedLiver may click is under it, FriedLiver's own
      // window, a password field) is said as it is: an agent cannot see the pointer, so it would only guess.
      if (refused(message) || !('call' in plan) || plan.did.kind === 'click') {
        this.deps.reply({ type: 'error', message });
        return;
      }
      // "Open WhatsApp" with no such app here is the site; "… in Chrome" with no Chrome, the browser there is.
      const page = plan.did.kind === 'open' ? plan.did.site : plan.did.kind === 'site' && plan.did.in ? plan.did.url : undefined;
      if (page) {
        try {
          const done = await core.bridgeCall!(id, { tool: 'system_open', url: page }, stop.signal, text);
          this.lastInstant = { kind: 'site', url: page };
          this.deps.reply({ type: 'said', agent: 'FriedLiver', text: instantSaid(this.lastInstant, done) ?? aloud(done) });
          this.over(began);
          return;
        } catch {
          if (stop.signal.aborted) return;
        }
      }
      // The app's name was heard as other words: the one installed app it sounds like is opened.
      // (Not after "the": "open the reports" is no app that sounds like it.)
      const meant = plan.call.tool === 'system_open' && 'app' in plan.call && !(plan.did.kind === 'open' && plan.did.the) ? await core.appBySound?.(id, text) : undefined;
      if (meant && !stop.signal.aborted) {
        try {
          const done = await core.bridgeCall!(id, { tool: 'system_open', app: meant }, stop.signal, text);
          this.lastInstant = { kind: 'open', app: meant };
          this.deps.reply({ type: 'said', agent: 'FriedLiver', text: instantSaid(this.lastInstant, done) ?? aloud(done) });
          this.over(began);
          return;
        } catch {
          if (stop.signal.aborted) return;
        }
      }
      // It could not be done that way (the app isn't installed or running): the agent takes the words instead.
      this.deps.error?.(err);
      await this.act({ kind: 'send', text, first: true, ...(utterance ? { utterance } : {}) }, false);
    } finally {
      if (this.instantStop === stop) this.instantStop = undefined;
    }
  }

  /** Waits for everything taken so far to be handed over (tests). */
  idle(): Promise<void> {
    return this.work;
  }

  dispose(): void {
    this.disposed = true;
    this.clearUpdates();
    for (const id of [...this.watched.keys()]) this.unwatch(id);
    clearTimeout(this.timer);
    this.left();
  }

  /**
   * Nobody can say "go on" any more: voice was switched off, or the Companion is gone. What waits is not done behind
   * the person's back, and does not wait for ever without a word: they are asked on the screen, and until they answer it
   * stays held. An editor that cannot ask refuses it.
   */
  left(): void {
    const h = this.holding;
    if (!h) return;
    // Whatever it was for: from here on only the person ends it.
    h.asked = true;
    this.deps.core.hold?.(true);
    const still = () => this.holding === h;
    const ask = this.deps.askHeld;
    if (!ask) {
      this.deps.core.hold?.(false, true);
      return this.ended();
    }
    void ask().then(
      (go) => {
        if (!still()) return;
        if (go) this.letGo();
        else this.halt();
      },
      (err: unknown) => this.deps.error?.(err),
    );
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
      // A plain stop acts now, whatever is still being handed over: what was said before it is dropped.
      if (action.kind === 'stop' && !this.forCrew(action)) {
        this.halt();
        continue;
      }
      // An instant command waiting on its card holds up everything said after it: a stop ends that wait.
      if (action.kind === 'stop') {
        this.instantStop?.abort(new Error('Stopped.'));
        // During a wait what waits its turn never comes to it before "go on": the stop goes past it, and drops it.
        if (this.holding) this.drops++;
        this.queue(() => this.act(action), 'aside');
        continue;
      }
      if (this.holding) {
        // "Yes" to a card: told where to click, and the wait stays.
        if (isSpokenYes(action.text) && this.cardWaiting()) continue;
        // A question about the work, or one named agent told to stop: neither waits, and the wait stays.
        const named = this.deps.crew?.route(action.text, action.to ?? (action.utterance ? this.targets.get(action.utterance)?.name : undefined)).kind;
        if (named === 'stop' || named === 'status' || (this.deps.separateTasks?.() && this.cards.length && isStatusQuestion(action.text))) {
          this.queue(() => this.act(action), 'aside');
          continue;
        }
        this.saidAfter(action.utterance);
      }
      this.queue(() => this.act(action), 'work');
    }
    return this.work;
  }

  /**
   * One after another, in the order they were said, and not at all once the person said stop. 'work' begins nothing while
   * the person said "wait"; 'aside' is no work (a question about it, a mode, a named agent's stop) and does not wait.
   */
  private queue(then: () => Promise<void>, kind: 'work' | 'aside'): void {
    const failed = (err: unknown) => this.failed(err);
    const go = this.unlessStopped(then);
    if (kind === 'aside') {
      if (this.holding) void go().catch(failed);
      else this.work = this.work.then(go).catch(failed);
      return;
    }
    this.pending++;
    this.work = this.work
      .then(() => this.unheld())
      .then(go)
      .then(
        () => void this.pending--,
        (err: unknown) => {
          this.pending--;
          failed(err);
        },
      )
      .then(() => this.settle());
  }

  /** What went wrong, said; `working`: other work goes on, so "stop" and "wait" are still for something. */
  private failed(err: unknown): void {
    this.deps.error?.(err);
    this.report({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }

  private report(m: Extract<VoiceOut, { type: 'error' | 'stopped' }>): void {
    this.deps.reply(this.working() ? { ...m, working: true } : m);
  }

  /** For a Companion that connects: whether anything voice started runs, and whether a "wait" holds it. */
  get state(): { working?: boolean; held?: boolean } {
    return { ...(this.working() ? { working: true } : {}), ...(this.holding ? { held: true } : {}) };
  }

  /** Resolves when no "wait" holds the work: whoever goes on from here looks again whether it was stopped meanwhile. */
  private async unheld(): Promise<void> {
    while (this.holding) await this.holding.gone;
  }

  /** Words begun after the latest "wait" let go of it; those said before it wait with the work. */
  private saidAfter(utterance: string | undefined): void {
    if (this.holding && (utterance === undefined || (this.heardAfter.get(utterance) ?? this.holds) === this.holds)) this.letGo();
  }

  private began(chatId: string, at: number): void {
    this.askedAt.set(chatId, at);
    this.acting.delete(chatId);
  }

  /** A step in an app ended (host/stepLog.ts): the first one done of a request voice gave is told, for the times. */
  stepped(s: EndedStep): void {
    const since = this.askedAt.get(s.chatId);
    if (s.ended !== 'done' || since === undefined || s.at < since || this.acting.has(s.chatId)) return;
    this.acting.add(s.chatId);
    this.deps.reply({ type: 'acted' });
  }

  /** `then`, unless the person said stop between now and its turn. */
  private unlessStopped(then: () => Promise<void>): () => Promise<void> {
    const [stops, drops] = [this.stops, this.drops];
    return () => (this.stops === stops && this.drops === drops ? then() : Promise.resolve());
  }

  /** "Hey Pilot, stop": perhaps only that agent (crewAct says; else it is a plain stop, act). */
  private forCrew(action: VoiceAction): boolean {
    return !!this.deps.crew && !!((action.kind === 'stop' && action.before) || action.to || (action.utterance && this.targets.has(action.utterance)));
  }

  /**
   * "Stop": at once, app control first, so no new step begins while the agents are still being told. What waits (held
   * words, queued messages, cards) is dropped; the step under way is cut off at its next safe point (system.ts stop).
   * Then, when it has ended, what was already done is said.
   */
  private halt(): void {
    const { core } = this.deps;
    const id = this.current();
    // Every task voice started that is working stops: the voice chat, the tasks, the named agents it gave work to.
    const ids = new Set([...(id ? [id] : []), ...[...this.cards.map((c) => c.chatId), ...this.given].filter((c) => core.chat(c)?.busy)]);
    const mine = ++this.stops;
    const asked = this.asked;
    if (this.later.length) this.drop(this.later.map((l) => l.id));
    this.clearUpdates(); // no “still working” after it
    const working = [...ids].filter((c) => core.chat(c)?.busy || core.stepping?.(c));
    const instant = !!this.instantStop;
    this.asking = undefined;
    this.owesDone = false;
    this.haltedByStop = true;
    this.instantStop?.abort(new Error('Stopped.'));
    for (const l of this.stopListeners) {
      try {
        void Promise.resolve(l.voiceStop(id)).catch((err: unknown) => this.deps.error?.(err));
      } catch (err) {
        this.deps.error?.(err);
      }
    }
    const ending = Promise.all(
      [...ids].map(async (one) => {
        core.clearQueue(one);
        if (core.chat(one)?.busy) await core.cancel(one);
      }),
    ).catch((err: unknown) => this.deps.error?.(err));
    // What waited on a "wait" is refused, not let go.
    if (this.holding) core.hold?.(false, true);
    this.ended();
    const tells = !!this.deps.stepsSince && (working.length > 0 || instant);
    this.deps.reply(tells ? { type: 'stopped', telling: true } : { type: 'stopped' });
    this.work = this.work.then(async () => void (await ending));
    if (tells) void this.tell(new Set(ids), ending, () => !this.disposed && this.stops === mine && this.asked === asked);
  }

  /** What was already done when the person said stop, from FriedLiver's own record; not once they asked for more. */
  private async tell(ids: ReadonlySet<string>, ending: Promise<unknown>, still: () => boolean): Promise<void> {
    const stepping = () => [...ids].some((c) => this.deps.core.stepping?.(c));
    const until = Date.now() + TELL_MS;
    let ended = false;
    void ending.then(() => (ended = true));
    do await new Promise((r) => setTimeout(r, 20));
    while ((!ended || stepping()) && Date.now() < until && still());
    if (!still()) return;
    const steps = [...ids].flatMap((c) => this.deps.stepsSince!(new Set([c]), this.askedAt.get(c) ?? Date.now())).sort((a, b) => a.at - b.at);
    this.deps.reply({ type: 'said', agent: 'FriedLiver', text: stoppedLine({ steps, running: stepping(), also: [...ids].some((c) => this.deps.core.alsoDid?.(c)) }) });
  }

  /** The chats voice started or gave work to. */
  private mine(): string[] {
    return [...new Set([...(this.chatId ? [this.chatId] : []), ...this.cards.map((c) => c.chatId), ...this.given])];
  }

  /** Whether anything voice started runs, or was said and has not begun yet. */
  private working(): boolean {
    return !!this.instantStop || this.pending > 0 || !!this.session.holding || this.mine().some((c) => this.deps.core.chat(c)?.busy);
  }

  /**
   * "Wait" and "go on": only holds what voice started or was told, or lets go of what "wait" held. A wait is always
   * answered: held, saying when a step had begun and still ends, or that there is nothing to hold. `quiet`: the
   * Companion heard a voice and not yet what it said; such a hold ends by a quiet "go", which ends no wait that the
   * person asked for.
   */
  private hold(on: boolean, quiet = false): void {
    if (!on) {
      if (quiet && this.holding?.asked) return this.deps.reply({ type: 'held', on: true });
      return this.letGo();
    }
    const how = quiet ? { quiet: true } : {};
    if (!this.deps.core.hold || !this.working()) {
      this.deps.reply({ type: 'held', on: false, nothing: true, ...how });
      return;
    }
    // Said again: what was said since the first one waits too.
    this.holds++;
    if (!this.holding) {
      let done: () => void = () => {};
      const gone = new Promise<void>((r) => (done = r));
      const look = setInterval(() => this.settle(), HOLD_LOOK_MS);
      look.unref?.();
      this.holding = { gone, let: () => (clearInterval(look), done()), asked: !quiet };
    } else if (!quiet) this.holding.asked = true;
    this.deps.core.hold(true, false, quiet);
    const { core } = this.deps;
    const running = this.mine().some((c) => (core.acting ? core.acting(c) : core.stepping?.(c)));
    this.deps.reply({ type: 'held', on: true, ...(running ? { running: true } : {}), ...how });
  }

  private letGo(): void {
    if (!this.holding) return;
    const quiet = !this.holding.asked;
    this.deps.core.hold?.(false);
    this.ended();
    this.deps.reply({ type: 'held', on: false, ...(quiet ? { quiet: true } : {}) });
  }

  private ended(): void {
    const h = this.holding;
    this.holding = undefined;
    h?.let();
  }

  /**
   * When nothing voice started runs or waits any more: a wait ends with it (its agent gave up, or ended without another
   * step), so that it holds neither the next request nor other chats; and `done` is told.
   */
  private settle(): void {
    if (this.disposed || (!this.holding && !this.owesDone) || this.working()) return;
    if (this.holding) {
      const quiet = !this.holding.asked;
      this.deps.core.hold?.(false);
      this.ended();
      this.deps.reply({ type: 'held', on: false, over: true, ...(quiet ? { quiet: true } : {}) });
    }
    const ended = this.owesDone;
    if (this.owesDone) this.deps.reply({ type: 'done', ...(this.undone ? { undone: true } : {}) });
    this.owesDone = false;
    if (ended) this.goOn();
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
    this.report({ type: 'stopped' });
    this.deps.reply({ type: 'said', agent: m.name, text: `${m.name} stopped. The others keep working.` });
  }

  private async give(m: { id: string; name: string }, text: string): Promise<void> {
    await this.go(undefined);
    this.asked++;
    const { chatId, into } = await this.deps.crew!.assign(m.id, text);
    if (into === 'new' || into === 'next' || !this.askedAt.has(chatId)) this.began(chatId, Date.now());
    this.given.add(chatId);
    if (into === 'new') {
      this.deps.show(chatId);
      this.deps.reply({ type: 'started', agent: m.name, text });
    } else this.deps.reply({ type: 'sent', text, into });
  }

  private async act(action: VoiceAction, small = true): Promise<void> {
    const { core } = this.deps;
    if (await this.crewAct(action)) return;
    if (action.kind === 'stop') {
      this.halt();
      return;
    }
    const failed = (err: unknown) => this.failed(err);
    // "Yes", "allow it" while a card waits for the person's click: spoken words never approve anything, so the card is
    // brought to the front and they are told where to click; the words go nowhere.
    if (isSpokenYes(action.text) && this.cardWaiting()) return;
    // A new job of its own ("open mail" after "Which Dana?") is not the answer: the question no longer holds the words.
    if (this.asking && newTaskAfter(this.asking.question, action.text)) this.asking = undefined;
    if (this.beside(action.text)) return;
    this.asked++;
    const began = this.stops;
    const drops = this.drops;
    const stopped = () => this.stops !== began || this.drops !== drops;
    // A small thing said in their own way ("it's too loud"): done at once, where nothing runs that it could be about.
    const now = this.current();
    if (small && this.deps.small && core.bridgeCall && !this.asking && !this.deps.separateTasks?.() && !(now && core.chat(now)?.busy)) {
      const did = await this.deps.small(action.text);
      if (stopped()) return;
      const plan = did && instantCall(did, this.front, this.lastInstant, (this.deps.platform ?? process.platform) === 'darwin');
      if (plan) {
        await this.unheld();
        return stopped() ? undefined : this.instant(plan, action.text, action.utterance ?? '');
      }
    }
    if (this.deps.separateTasks?.()) return this.task(action, failed);
    if (wantsNewChat(action.text)) {
      this.current(); // Reads the kept one, so it is let go too.
      this.chatId = undefined;
      this.asking = undefined;
      this.deps.kept?.set(undefined);
      this.deps.reply({ type: 'said', agent: 'FriedLiver', text: 'New chat. What should I do?' });
      return;
    }
    // One chat: everything said goes to the voice chat while it goes on (current), never to an older chat by its words.
    let id = this.current();
    await this.go(id);
    // Another agent was chosen while this chat works: it goes on (a "stop" still stops it), and this goes to the new one.
    const before = id ? core.chat(id) : undefined;
    if (id && before && this.otherAgent(before)) {
      this.given.add(id);
      id = undefined;
    }
    if (!id) {
      const agent = this.deps.agent();
      const spare = await this.takeSpare(agent, action.text);
      const chat = spare ?? await core.createChat(agent, { title: action.text, messageFollows: true, noFolder: true, ...this.newChat(agent, action.text) });
      if (stopped()) return;
      if (!spare) await this.deps.started?.(chat.id);
      id = chat.id;
      this.chatId = id;
      this.used(id);
      this.deps.show(id);
      // Not awaited: the turn runs while the person keeps talking; its follow-ups find it busy.
      if (!stopped()) await core.lookFirst?.(chat.id, this.front);
      // Said "wait" meanwhile: the request goes once they say to go on. Said "stop": it never goes.
      await this.unheld();
      if (stopped()) return;
      this.began(id, Date.now());
      this.atWork = action.text;
      this.track(chat.id, action.text, began, core.send(chat.id, action.text), failed);
      this.deps.reply({ type: 'started', agent: chat.label, text: action.text });
      return;
    }
    this.used(id);
    if (!core.chat(id)?.busy) await core.lookFirst?.(id, this.front);
    await this.unheld();
    if (stopped()) return;
    this.atWork = core.chat(id)?.busy ? moreAsked(this.atWork, action.text) : action.text;
    if (!core.chat(id)?.busy) this.began(id, Date.now());
    const { into, done } = await core.followUp(id, action.text);
    const chatId = id;
    this.track(chatId, action.text, began, done, failed);
    this.deps.reply({ type: 'sent', text: action.text, into });
  }

  /**
   * Separate tasks (shared/dispatch.ts): a later clause of the same utterance goes where its start went; a new
   * request goes to the task it is about, or starts a task of its own in a new chat. Tasks run at once; only the
   * desktop lock makes their screen steps take turns.
   */
  private async task(action: Extract<VoiceAction, { kind: 'send' }>, failed: (err: unknown) => void): Promise<void> {
    const { core } = this.deps;
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const chat = core.chat(this.cards[i].chatId);
      if (!chat || chat.archived || (this.otherAgent(chat) && !chat.busy)) this.cards.splice(i, 1);
    }
    // "How's it going?" with no agent named: answered from the tasks, never sent to an agent as work.
    if (this.cards.length && isStatusQuestion(action.text)) {
      this.deps.reply({ type: 'said', agent: 'FriedLiver', text: tasksLine(this.cards.map((c) => ({ asked: c.asked, busy: !!core.chat(c.chatId)?.busy }))) });
      return;
    }
    const began = this.stops;
    // "Open Notes and find me a flight to Delhi": two tasks said in one breath, each its own (shared/dispatch.ts).
    const parts = testRequest(action.text) ? [action.text] : splitTasks(action.text);
    for (const [i, part] of parts.entries()) {
      await this.unheld();
      const heldId = action.utterance ? this.taskOf.get(action.utterance) : undefined;
      const held = heldId ? this.cards.find((c) => c.chatId === heldId) : undefined;
      // The rest of a sentence goes where its start went, unless it is a new job of its own ("… and then book a cab").
      const follows = held && (i > 0 ? false : !newTaskAfter(held.asked, part)) ? held.chatId : undefined;
      if (this.stops !== began) return;
      await this.oneTask(part, action.utterance, follows, failed);
    }
  }

  private async oneTask(text: string, utterance: string | undefined, follows: string | undefined, failed: (err: unknown) => void): Promise<void> {
    const { core } = this.deps;
    const now = this.now();
    const [began, drops] = [this.stops, this.drops];
    // The answer to a task's question goes to that task, whatever its words share with another's.
    const answering = !follows ? this.answering() : undefined;
    // What to do in the place the last task just opened ("Open Notes." … "Type hello."): that task, not a new one.
    const last = this.lastTask;
    // The task it is about by its words goes before that.
    const picked = pickTask(text, this.cards.map((c) => ({ ...c, busy: !!core.chat(c.chatId)?.busy })), now);
    const goesOn = !follows && !answering && picked?.why !== 'topic' && last && now - last.at < TASK_GOES_ON_MS && this.cards.some((c) => c.chatId === last.chatId) && goesOnFrom(last.text, text) ? last.chatId : undefined;
    const to = follows ?? answering ?? goesOn ?? picked?.chatId;
    if (answering) this.asking = undefined;
    await this.go(to);
    const remember = (chatId: string) => {
      if (utterance) this.taskOf.set(utterance, chatId);
      for (const k of [...this.taskOf.keys()].slice(0, -16)) this.taskOf.delete(k);
      this.chatId = chatId;
      this.lastAt = now;
      this.lastTask = { chatId, text, at: now };
    };
    if (to) {
      const card = this.cards.find((c) => c.chatId === to)!;
      // Back to a task other than the one just spoken to: said, so the person knows where the words went.
      const back = !follows && to !== this.chatId ? taskName(card.asked) : undefined;
      card.asked = moreAsked(card.asked, text);
      card.at = now;
      remember(to);
      await this.unheld();
      if (this.stops !== began || this.drops !== drops) return;
      if (!core.chat(to)?.busy) this.began(to, Date.now());
      const { into, done } = await core.followUp(to, text);
      this.track(to, text, began, done, failed);
      this.deps.reply({ type: 'sent', text, into });
      if (back) this.deps.reply({ type: 'said', agent: core.chat(to)?.label ?? 'FriedLiver', text: `Back to “${back}”.` });
      return;
    }
    const agent = this.deps.agent();
    const chat = await core.createChat(agent, { title: text, messageFollows: true, noFolder: true, ...this.newChat(agent, text) });
    await this.deps.started?.(chat.id);
    await this.unheld();
    if (this.stops !== began || this.drops !== drops) return;
    this.began(chat.id, Date.now());
    this.cards.push({ chatId: chat.id, asked: text, at: now });
    if (this.cards.length > TASK_MAX) this.cards.splice(0, this.cards.length - TASK_MAX);
    remember(chat.id);
    this.deps.show(chat.id);
    // Not awaited: this task runs while the person asks for the next one.
    this.track(chat.id, text, began, core.send(chat.id, text), failed);
    this.deps.reply({ type: 'started', agent: chat.label, text });
  }

  /** The first request after a stop: what the stop halted is let go (VoiceStopListener.voiceGo), once. */
  private async go(chatId: string | undefined): Promise<void> {
    if (!this.haltedByStop) return;
    this.haltedByStop = false;
    // The stopped turn may still be ending: words queued behind it would wait for a click, as after any stop.
    if (chatId && this.deps.core.chat(chatId)?.busy && this.deps.core.whenIdle) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([this.deps.core.whenIdle(chatId), new Promise<void>((r) => (timer = setTimeout(r, STOP_ENDS_MS)))]);
      clearTimeout(timer);
    }
    for (const l of this.stopListeners) await Promise.resolve(l.voiceGo?.(chatId)).catch((err: unknown) => this.deps.error?.(err));
  }

  /**
   * A card voice's chats wait on (the voice chat first, then the tasks, newest first): brought to the front, and the
   * person told it waits for their click. False when none waits (or the editor cannot say).
   */
  private cardWaiting(): boolean {
    const ask = this.deps.waitingAsk;
    if (!ask) return false;
    // The task that asked a question gets the answer, whatever another task's card waits for.
    const asked = this.answering();
    if (asked && !ask(asked)) return false;
    const ids = [...new Set([...(this.current() ? [this.chatId!] : []), ...this.cards.map((c) => c.chatId).reverse()])];
    for (const id of ids) {
      const what = ask(id);
      if (!what) continue;
      this.deps.showWaiting?.(id);
      this.deps.reply({ type: 'said', agent: this.deps.core.chat(id)?.label ?? 'FriedLiver', text: waitingLine(what) });
      return true;
    }
    return false;
  }

  /** Whether a chat is with another agent than the one the person chose (deps.chosen; nothing chosen fits any). */
  private otherAgent(chat: { agent?: AgentKey }): boolean {
    const chosen = this.deps.chosen?.();
    return !!chosen && !!chat.agent && chat.agent !== chosen;
  }

  private used(chatId: string): void {
    this.lastAt = this.now();
    this.deps.kept?.set({ chatId, at: this.lastAt });
  }

  /** The voice chat, while it is still the one to talk to: running, used today (VOICE_CONTINUE_MS), or waiting for an answer. */
  private current(): string | undefined {
    if (!this.keptRead) {
      this.keptRead = true;
      const kept = this.chatId ? undefined : this.deps.kept?.get();
      if (kept) [this.chatId, this.lastAt] = [kept.chatId, kept.at];
    }
    const id = this.chatId;
    const chat = id ? this.deps.core.chat(id) : undefined;
    if (!id || !chat || chat.archived) return (this.chatId = undefined);
    // The person chose another agent since: what they say next is that one's, not the old chat's.
    if (this.otherAgent(chat) && !chat.busy) return (this.chatId = undefined);
    if (chat.busy || this.now() - this.lastAt < VOICE_CONTINUE_MS || this.answering() === id) return id;
    return (this.chatId = undefined);
  }

  /** The task waiting for the person's answer to its question, while it still may (ANSWER_WAIT_MS, not closed). */
  private answering(): string | undefined {
    const a = this.asking;
    const chat = a ? this.deps.core.chat(a.chatId) : undefined;
    if (!a || !chat || chat.archived || this.now() - a.at >= ANSWER_WAIT_MS) return (this.asking = undefined);
    return a.chatId;
  }
}
