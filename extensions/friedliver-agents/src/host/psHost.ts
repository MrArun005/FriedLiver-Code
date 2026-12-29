// One PowerShell kept running for app control on Windows (system.ts PS_UI_HOST): started on the first request, FlUi
// compiled once, then a request a line. Restarted after a crash, a timeout or a cancelled request (which kills it, so
// typing stops at once); stopped after ten minutes with nothing to do and when FriedLiver closes. It only ever sends the
// fixed ops PS_UI_HOST knows, with their data: no script text goes over the line.

import { perfMark, perfOn } from '@friedliver/main/perf';

/** What a request returns: the same shape as running the one-off script. */
export interface PsResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** The running process, as PsHost needs it (node's ChildProcess satisfies it). */
export interface PsChild {
  stdin: { write(line: string): unknown; end(): unknown; on(event: 'error', f: () => void): unknown } | null;
  stdout: { on(event: 'data', f: (b: Buffer) => void): unknown } | null;
  on(event: 'exit', f: () => void): unknown;
  on(event: 'error', f: (err: Error) => void): unknown;
  kill(): unknown;
}

/** How long the first answer ("ready", after FlUi compiles) may take. */
export const PS_HOST_START_MS = 60_000;
/**
 * A host with nothing to do for this long is stopped. It was a minute: then the next thing said waited 4 to 5 s for a new
 * one to start. At rest it only waits on its stdin.
 */
export const PS_HOST_IDLE_MS = 10 * 60_000;

/** After a request is cancelled, how long its host may take to say it ended before the whole host is stopped. */
export const PS_HOST_CANCEL_MS = 3000;

/** Errors of requests cut off part way (a timeout, a cancel, the host gone): what they held down may still be down. */
const cutOff = new WeakSet<Error>();
export const wasCutOff = (err: unknown): boolean => err instanceof Error && cutOff.has(err);

interface Waiting {
  resolve(r: PsResult): void;
  reject(err: Error): void;
  timer: ReturnType<typeof setTimeout>;
  /** Written to the host, and when. */
  sent?: boolean;
  at?: number;
  /** What was asked, for the speed bench (never its input). */
  what?: string;
}

export class PsHost {
  private child?: PsChild;
  private ready?: Promise<void>;
  private rest = '';
  private n = 0;
  private readonly waiting = new Map<string, Waiting>();
  /** Requests cancelled and not yet ended in the host: the host is stopped if one does not end in time. */
  private readonly ending = new Map<string, ReturnType<typeof setTimeout>>();
  private idle?: ReturnType<typeof setTimeout>;
  /** Times a host was started, for tests and the log. */
  starts = 0;

  /** `start` spawns PowerShell with the loader and writes PS_UI_HOST as its first stdin line. */
  constructor(
    private readonly start: () => PsChild,
    private readonly idleMs = PS_HOST_IDLE_MS,
    private readonly startMs = PS_HOST_START_MS,
    /** What the host is, in its "did not start" message (the Linux helper's serve uses this class too). */
    private readonly what = 'PowerShell',
    /** Whether the host can stop one request and go on with the others ({ op: 'cancel' }; the Linux helper's serve). */
    private readonly cancels = false,
  ) {}

  /** One request: `op` is one of PS_UI_HOST's fixed calls, `data` its `$d`. */
  async call(op: string, data: unknown, timeoutMs: number, signal?: AbortSignal): Promise<PsResult> {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Stopped.');
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
    const ready = this.ensure();
    const id = String(++this.n);
    const answer = new Promise<PsResult>((resolve, reject) => {
      const timer = setTimeout(() => this.cut(id, new Error('The app did not answer in time.')), timeoutMs);
      this.waiting.set(id, { resolve, reject, timer });
    });
    // Refused before it was awaited (the host died while starting): handled where it is awaited, or not at all.
    answer.catch(() => {});
    const onAbort = () => this.cut(id, signal!.reason instanceof Error ? signal!.reason : new Error('Stopped.'));
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await Promise.race([ready, answer]);
      const w = this.waiting.get(id);
      if (w) {
        w.sent = true;
        if (perfOn) {
          w.at = performance.now();
          const args = (data as { args?: unknown } | null)?.args;
          w.what = Array.isArray(args) ? [op, args[0], args.length].join(' ') : op;
        }
        this.write({ id, op, data });
      }
      return await answer;
    } catch (err) {
      if (err instanceof Error) cutOff.add(err);
      throw err;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      const w = this.waiting.get(id);
      if (w) clearTimeout(w.timer);
      this.waiting.delete(id);
      this.rest_();
    }
  }

  private write(request: { id: string; op: string; data: unknown }): void {
    this.child?.stdin?.write(`${Buffer.from(JSON.stringify(request), 'utf8').toString('base64')}\n`);
  }

  /**
   * One request ends now (its time is up, or it was cancelled). A host that can stop one request goes on with the
   * others: each chat's step is its own. Another host is stopped whole, and so is one that does not end the request.
   */
  private cut(id: string, err: Error): void {
    const w = this.waiting.get(id);
    if (!this.cancels || !w) return this.restart(err);
    clearTimeout(w.timer);
    this.waiting.delete(id);
    if (w.sent) {
      const timer = setTimeout(() => this.restart(new Error("FriedLiver's helper for app controls stopped.")), PS_HOST_CANCEL_MS);
      (timer as { unref?: () => void }).unref?.();
      this.ending.set(id, timer);
      this.write({ id: `c${id}`, op: 'cancel', data: { id } });
    }
    w.reject(err);
  }

  /** Stops the host (FriedLiver is closing): whatever waits is refused. */
  dispose(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
    this.restart(new Error('FriedLiver is closing.'));
  }

  /** Whether a host is running now. */
  running(): boolean {
    return !!this.child;
  }

  private ensure(): Promise<void> {
    if (this.child && this.ready) return this.ready;
    const child = this.start();
    this.starts++;
    this.child = child;
    this.rest = '';
    let started: () => void = () => {};
    let failed: (err: Error) => void = () => {};
    this.ready = new Promise<void>((resolve, reject) => {
      started = resolve;
      failed = reject;
    });
    // Not every caller awaits ready before the host dies: never an unhandled rejection.
    this.ready.catch(() => {});
    const startTimer = setTimeout(() => this.restart(new Error(`${this.what} did not start in time.`)), this.startMs);
    child.stdin?.on('error', () => {});
    child.on('error', (err) => {
      clearTimeout(startTimer);
      failed(err);
      this.gone(child, err);
    });
    child.on('exit', () => {
      clearTimeout(startTimer);
      const err = new Error("FriedLiver's helper for app controls stopped.");
      failed(err);
      this.gone(child, err);
    });
    child.stdout?.on('data', (b: Buffer) => {
      const lines = (this.rest + b.toString('utf8')).split(/\r?\n/);
      this.rest = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        let msg: { id?: string; ok?: boolean; out?: string; code?: number; err?: string; ms?: number };
        try {
          msg = JSON.parse(Buffer.from(line.trim(), 'base64').toString('utf8')) as typeof msg;
        } catch {
          continue;
        }
        if (msg.id === 'ready') {
          clearTimeout(startTimer);
          started();
          continue;
        }
        const ending = this.ending.get(String(msg.id));
        if (ending) clearTimeout(ending);
        this.ending.delete(String(msg.id));
        const w = this.waiting.get(String(msg.id));
        if (!w) continue;
        this.waiting.delete(String(msg.id));
        clearTimeout(w.timer);
        // `ms`: the time in the helper itself; the rest of the round trip is the pipes and this process.
        if (w.at !== undefined) perfMark('helper', { what: w.what, ms: Math.round((performance.now() - w.at) * 10) / 10, inside: msg.ms });
        // The Linux helper's serve says the exit code, stdout and stderr as the one-off helper had them.
        if (typeof msg.code === 'number') w.resolve({ code: msg.code, stdout: String(msg.out ?? ''), stderr: String(msg.err ?? '') });
        else w.resolve(msg.ok ? { code: 0, stdout: String(msg.out ?? ''), stderr: '' } : { code: 1, stdout: '', stderr: String(msg.out ?? '') });
      }
    });
    return this.ready;
  }

  /** The process went away: whatever waits on it is refused; the next request starts another. */
  private gone(child: PsChild, err: Error): void {
    if (this.child !== child) return;
    this.child = undefined;
    this.ready = undefined;
    for (const timer of this.ending.values()) clearTimeout(timer);
    this.ending.clear();
    for (const [id, w] of this.waiting) {
      clearTimeout(w.timer);
      this.waiting.delete(id);
      w.reject(err);
    }
  }

  /** Kills the host (a timeout, a cancelled request): what waits is refused with `err`. */
  private restart(err: Error): void {
    const child = this.child;
    if (!child) return;
    this.gone(child, err);
    try {
      child.stdin?.end();
      child.kill();
    } catch {
      // Already gone.
    }
  }

  /** Nothing waiting: stop the host after idleMs. */
  private rest_(): void {
    if (this.waiting.size || !this.child) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.idle = undefined;
      if (!this.waiting.size) this.restart(new Error('Idle.'));
    }, this.idleMs);
    (this.idle as { unref?: () => void }).unref?.();
  }
}
