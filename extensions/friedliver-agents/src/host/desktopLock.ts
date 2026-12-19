// One screen, one mouse, one keyboard: the desktop lock. Several agents work at once (docs/WORKFORCE.md), but a step
// that needs the real screen — the pointer, keys, typing, a step that takes the focus or brings an app forward,
// arranging windows — must not run while another agent's does, or one's typing lands in the other's window. Such a
// step holds this lock while it runs, one step at a time, first come first served. Steps that act in the background
// (press, set a value through Accessibility / UI Automation), reads, files and terminals never take it.
import type { SystemCall } from '../bridge/protocol';
import { SCREEN_TOOLS, type WorkMode } from '../shared/appControlMode';
import type { MachineLock } from './machineLock';

/** A step may hold the screen this long; then it is cut off and the next agent goes. */
export const MAX_HOLD_MS = 90_000;
/** The task the person spoke to last goes first in line for the screen this long after they spoke. */
export const SPOKEN_FIRST_MS = 20_000;

export interface DesktopOwner {
  chatId: string;
  /** Who, in the person's words: a named agent ("Pilot") or the chat's agent. */
  name: string;
}

export interface Lease {
  /** Aborted when the step held the screen past the longest hold. */
  readonly signal: AbortSignal;
  /** Lets go; resolves once the screen is free for others (the lock file gone too). Twice is once. */
  release(): Promise<void>;
}

interface Waiter extends DesktopOwner {
  signal: AbortSignal;
  grant(lease: Lease): void;
  fail(err: Error): void;
  told?: string;
  onWait?(holder: string): void;
}

export interface DesktopLockState {
  holder?: DesktopOwner & { since: number };
  waiting: DesktopOwner[];
  /** Who uses the screen from another FriedLiver window, while the first in line here waits for it. */
  elsewhere?: string;
}

/**
 * The host-wide lock for the real screen. FIFO, except the task the person just spoke to goes first; held for one step; released when the step ends however it ends
 * (finished, failed, stopped, its chat cancelled), and taken back after `maxHoldMs` whatever the step does.
 */
export class DesktopLock {
  private holder?: DesktopOwner & { since: number; lease: Lease; timer: ReturnType<typeof setTimeout> };
  /** First in line here, waiting for another window to let go of the machine's lock (machineLock.ts). */
  private taking?: Waiter;
  private elsewhere?: string;
  private readonly queue: Waiter[] = [];
  private readonly listeners = new Set<(s: DesktopLockState) => void>();
  private lastChat?: string;

  /** The chat that held the screen last, or holds it now: the one a take-over or a stop pauses (model.ts taskState). */
  lastHolder(): string | undefined {
    return this.lastChat;
  }

  /**
   * `machine`: the lock file every FriedLiver window on this computer shares; without it, this window only.
   * `spokenTo`: the chat the person last spoke a request to and when (voiceRun.ts): its steps go to the front of the
   * line for SPOKEN_FIRST_MS, so what was just asked for comes on screen first while older work waits a step.
   */
  constructor(private readonly opts: { maxHoldMs?: number; now?: () => number; machine?: MachineLock; spokenTo?: () => { chatId: string; at: number } | undefined } = {}) {}

  state(): DesktopLockState {
    const h = this.holder;
    const waiting = [...(this.taking ? [this.taking] : []), ...this.queue].map(({ chatId, name }) => ({ chatId, name }));
    return { ...(h ? { holder: { chatId: h.chatId, name: h.name, since: h.since } } : {}), waiting, ...(this.taking && this.elsewhere ? { elsewhere: this.elsewhere } : {}) };
  }

  onChange(listener: (s: DesktopLockState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Waits for the screen, then holds it until the lease is released. `onWait` is told who holds it while this waits
   * (again when that changes). Rejects when `signal` aborts first: the waiter leaves the line, nothing is held.
   */
  acquire(owner: DesktopOwner, signal: AbortSignal, onWait?: (holder: string) => void): Promise<Lease> {
    if (signal.aborted) return Promise.reject(reasonOf(signal));
    return new Promise<Lease>((resolve, reject) => {
      const onAbort = () => {
        const i = this.queue.indexOf(waiter);
        if (i < 0) return;
        this.queue.splice(i, 1);
        reject(reasonOf(signal));
        this.changed();
      };
      const waiter: Waiter = {
        ...owner,
        signal,
        onWait,
        grant: (lease) => {
          signal.removeEventListener('abort', onAbort);
          resolve(lease);
        },
        fail: (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      };
      signal.addEventListener('abort', onAbort, { once: true });
      // What the person just asked for goes first; among such steps, in the order they came. Never ahead of the holder.
      if (this.spokenFirst(waiter.chatId)) {
        const at = this.queue.findIndex((w) => !this.spokenFirst(w.chatId));
        this.queue.splice(at < 0 ? this.queue.length : at, 0, waiter);
      } else this.queue.push(waiter);
      this.next();
    });
  }

  /**
   * Runs `step` holding the screen; its signal is aborted when the person cancels or the hold runs too long. `letGo`
   * gives the screen back before the step ends (its acting is done; what is left reads), once.
   */
  async hold<T>(owner: DesktopOwner, signal: AbortSignal, step: (signal: AbortSignal, letGo: () => void) => Promise<T>, onWait?: (holder: string) => void): Promise<T> {
    const lease = await this.acquire(owner, signal, onWait);
    try {
      const held = AbortSignal.any([signal, lease.signal]);
      // Stopped in the moment the screen came free: the step never starts.
      if (held.aborted) throw reasonOf(held);
      return await step(held, () => void lease.release());
    } finally {
      await lease.release();
    }
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  private spokenFirst(chatId: string): boolean {
    const s = this.opts.spokenTo?.();
    return !!s && s.chatId === chatId && this.now() - s.at < SPOKEN_FIRST_MS;
  }

  private next(): void {
    if (this.holder || this.taking) {
      this.tellWaiting();
      return;
    }
    const w = this.queue.shift();
    if (!w) return this.changed();
    const machine = this.opts.machine;
    if (!machine) return this.grant(w);
    // This window's turn: now the machine's, across windows.
    this.taking = w;
    this.changed();
    machine
      .acquire(w.name, w.signal, (who) => {
        this.elsewhere = `${who} (another window)`;
        this.tellWaiting();
      })
      .then(
        (letGo) => {
          this.taking = undefined;
          this.elsewhere = undefined;
          this.grant(w, letGo);
        },
        (err: unknown) => {
          this.taking = undefined;
          this.elsewhere = undefined;
          w.fail(err instanceof Error ? err : new Error(String(err)));
          this.next();
        },
      );
  }

  private grant(w: Waiter, letGo?: () => Promise<void>): void {
    const cut = new AbortController();
    let released = false;
    const lease: Lease = {
      signal: cut.signal,
      release: async () => {
        if (released) return;
        released = true;
        if (this.holder?.lease === lease) {
          clearTimeout(this.holder.timer);
          this.holder = undefined;
        }
        // The machine's lock goes first, so another window can take it while this one's line moves on.
        try {
          if (letGo) await letGo();
        } finally {
          this.next();
        }
      },
    };
    const max = this.opts.maxHoldMs ?? MAX_HOLD_MS;
    const timer = setTimeout(() => {
      cut.abort(new Error(`${w.name} held the screen for more than ${Math.round(max / 1000)} seconds, so its step was cut off and the next agent went.`));
      void lease.release();
    }, max);
    timer.unref?.();
    this.holder = { chatId: w.chatId, name: w.name, since: this.now(), lease, timer };
    this.lastChat = w.chatId;
    w.grant(lease);
    this.tellWaiting();
  }

  /** Every waiter hears who holds the screen, once per holder. */
  private tellWaiting(): void {
    const name = this.holder?.name ?? this.elsewhere;
    if (name) {
      for (const w of [...(this.taking ? [this.taking] : []), ...this.queue]) {
        if (w.told === name) continue;
        w.told = name;
        try {
          w.onWait?.(name);
        } catch {
          // A view that cannot show it changes nothing here.
        }
      }
    }
    this.changed();
  }

  private changed(): void {
    const s = this.state();
    for (const l of this.listeners) l(s);
  }
}

function reasonOf(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('Stopped while waiting for the screen.');
}

/**
 * Whether this call needs the real screen, mouse or keyboard while it runs. `screen`: what prepare said of a plan.
 * In the background (friedliver.system.whileIWork) a press or a value set through Accessibility / UI Automation does
 * not bring the app forward; in "pause" mode every act in an app does.
 */
export function needsDesktop(call: SystemCall, work: WorkMode | undefined, screen?: boolean): boolean {
  if (SCREEN_TOOLS.includes(call.tool)) return true;
  switch (call.tool) {
    case 'system_window':
    case 'system_focus':
    case 'system_open':
      return true;
    case 'system_ui_act':
      return call.action === 'focus' || work !== 'background';
    case 'system_ui_plan':
      return !!screen || work !== 'background' || call.steps.some((s) => s.do === 'focus');
    default:
      return false;
  }
}

/** What a waiting chat shows. */
export const screenWaitText = (holder: string): string => `Waiting for the screen (${holder} is using it)`;
