// One PowerShell kept running for app control on Windows (system.ts PS_UI_HOST): started on the first request, FlUi
// compiled once, then a request a line. Restarted after a crash, a timeout or a cancelled request (which kills it, so
// typing stops at once); stopped after a minute with nothing to do and when FriedLiver closes. It only ever sends the
// fixed ops PS_UI_HOST knows, with their data: no script text goes over the line.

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
/** A host with nothing to do for this long is stopped. */
export const PS_HOST_IDLE_MS = 60_000;

interface Waiting {
  resolve(r: PsResult): void;
  reject(err: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export class PsHost {
  private child?: PsChild;
  private ready?: Promise<void>;
  private rest = '';
  private n = 0;
  private readonly waiting = new Map<string, Waiting>();
  private idle?: ReturnType<typeof setTimeout>;
  /** Times a host was started, for tests and the log. */
  starts = 0;
  /** Requests the running host has answered (it is started afresh after maxCalls, when given). */
  private answeredCalls = 0;

  /** `start` spawns PowerShell with the loader and writes PS_UI_HOST as its first stdin line. */
  constructor(
    private readonly start: () => PsChild,
    private readonly idleMs = PS_HOST_IDLE_MS,
    private readonly startMs = PS_HOST_START_MS,
    private readonly maxCalls = 0,
  ) {}

  /** Whether a request is in flight (a caller that must not wait behind it can run its own). */
  busy(): boolean {
    return this.waiting.size > 0;
  }

  /** One request: `op` is one of PS_UI_HOST's fixed calls, `data` its `$d`. */
  async call(op: string, data: unknown, timeoutMs: number, signal?: AbortSignal): Promise<PsResult> {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Stopped.');
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
    const ready = this.ensure();
    const id = String(++this.n);
    const answer = new Promise<PsResult>((resolve, reject) => {
      const timer = setTimeout(() => this.restart(new Error('The app did not answer in time.')), timeoutMs);
      this.waiting.set(id, { resolve, reject, timer });
    });
    // Refused before it was awaited (the host died while starting): handled where it is awaited, or not at all.
    answer.catch(() => {});
    const onAbort = () => this.restart(signal!.reason instanceof Error ? signal!.reason : new Error('Stopped.'));
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await ready;
      this.child?.stdin?.write(`${Buffer.from(JSON.stringify({ id, op, data }), 'utf8').toString('base64')}\n`);
      return await answer;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      const w = this.waiting.get(id);
      if (w) clearTimeout(w.timer);
      this.waiting.delete(id);
      this.rest_();
    }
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
    this.answeredCalls = 0;
    let started: () => void = () => {};
    let failed: (err: Error) => void = () => {};
    this.ready = new Promise<void>((resolve, reject) => {
      started = resolve;
      failed = reject;
    });
    // Not every caller awaits ready before the host dies: never an unhandled rejection.
    this.ready.catch(() => {});
    const startTimer = setTimeout(() => this.restart(new Error('PowerShell did not start in time.')), this.startMs);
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
        let msg: { id?: string; ok?: boolean; out?: string };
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
        const w = this.waiting.get(String(msg.id));
        if (!w) continue;
        this.waiting.delete(String(msg.id));
        clearTimeout(w.timer);
        this.answeredCalls++;
        w.resolve(msg.ok ? { code: 0, stdout: String(msg.out ?? ''), stderr: '' } : { code: 1, stdout: '', stderr: String(msg.out ?? '') });
      }
    });
    return this.ready;
  }

  /** The process went away: whatever waits on it is refused; the next request starts another. */
  private gone(child: PsChild, err: Error): void {
    if (this.child !== child) return;
    this.child = undefined;
    this.ready = undefined;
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
    // A host that has answered its share is started afresh with the next request (what it holds is let go).
    if (this.maxCalls && this.answeredCalls >= this.maxCalls) return this.restart(new Error('Renewed.'));
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.idle = undefined;
      if (!this.waiting.size) this.restart(new Error('Idle.'));
    }, this.idleMs);
    (this.idle as { unref?: () => void }).unref?.();
  }
}
