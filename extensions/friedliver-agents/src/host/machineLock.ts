// The desktop lock across FriedLiver windows (docs/WORKFORCE.md): each editor window is its own extension host, but
// they share one screen. A window's step that needs the screen also holds a lock file in the person's temp folder:
// created exclusively, naming the process, the agent and a heartbeat the holder renews every two seconds. A lock whose
// process is gone, or whose heartbeat stopped, is stale and is taken over; a crashed window never blocks the others.
import { randomBytes } from 'node:crypto';
import { link, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface MachineLockFile {
  pid: number;
  token: string;
  /** Who holds it, in the person's words ("Pilot"). */
  name: string;
  since: number;
  /** Renewed while held. */
  beat: number;
}

export interface MachineLockOptions {
  file?: string;
  /** A heartbeat older than this is a holder that is gone (frozen, killed). */
  staleMs?: number;
  beatMs?: number;
  pollMs?: number;
  pid?: number;
  now?(): number;
  /** Whether a process runs (tests). */
  alive?(pid: number): boolean;
}

/** One file per user: the temp folder is the user's own on macOS and Windows; on Linux the uid keeps it so. */
export function machineLockPath(): string {
  let uid = -1;
  try {
    uid = os.userInfo().uid;
  } catch {
    // No user database entry: the temp folder alone.
  }
  return path.join(os.tmpdir(), `friedliver-desktop${uid >= 0 ? `-${uid}` : ''}.lock`);
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export class MachineLock {
  readonly file: string;
  private readonly staleMs: number;
  private readonly beatMs: number;
  private readonly pollMs: number;
  private readonly pid: number;

  constructor(private readonly opts: MachineLockOptions = {}) {
    this.file = opts.file ?? machineLockPath();
    this.staleMs = opts.staleMs ?? 10_000;
    this.beatMs = opts.beatMs ?? 2_000;
    this.pollMs = opts.pollMs ?? 100;
    this.pid = opts.pid ?? process.pid;
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  /** What the file says now, or undefined when there is none (or it is unreadable: being written). */
  async read(): Promise<MachineLockFile | undefined> {
    try {
      const o = JSON.parse(await readFile(this.file, 'utf8')) as MachineLockFile;
      return o && typeof o.token === 'string' && Number.isSafeInteger(o.pid) ? o : undefined;
    } catch {
      return undefined;
    }
  }

  private stale(o: MachineLockFile): boolean {
    return !(this.opts.alive ?? running)(o.pid) || this.now() - o.beat > this.staleMs;
  }

  /**
   * Waits until this window holds the machine's screen; resolves with how to let go. `onWait` hears who holds it in
   * another window, once per holder. Rejects when `signal` aborts first.
   */
  async acquire(name: string, signal: AbortSignal, onWait?: (holder: string) => void): Promise<() => Promise<void>> {
    const token = randomBytes(12).toString('hex');
    let told = '';
    let refusedAt: number | undefined;
    for (;;) {
      if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Stopped while waiting for the screen.');
      const mine: MachineLockFile = { pid: this.pid, token, name, since: this.now(), beat: this.now() };
      try {
        const h = await open(this.file, 'wx', 0o600);
        try {
          await h.writeFile(JSON.stringify(mine));
        } finally {
          await h.close();
        }
        return this.held(mine);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        // Windows refuses the name for a moment while the file another window just let go of is still being deleted (CI
        // 52521780656). For longer than that, it is a folder this window may not write to.
        const going = (code === 'EPERM' || code === 'EACCES') && Date.now() - (refusedAt ??= Date.now()) < 2000;
        if (code !== 'EEXIST' && !going) throw err;
        if (code === 'EEXIST') refusedAt = undefined;
      }
      const other = await this.read();
      if (other && this.stale(other)) await this.takeStale(other);
      else if (other && other.token !== told) {
        told = other.token;
        try {
          onWait?.(other.name);
        } catch {
          // A view that cannot show it changes nothing here.
        }
      }
      await new Promise<void>((r) => {
        const t = setTimeout(r, this.pollMs);
        signal.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
      });
    }
  }

  /** Moves a stale lock aside; if another window took it over in between, puts that one back. */
  private async takeStale(seen: MachineLockFile): Promise<void> {
    const aside = `${this.file}.${this.pid}.${randomBytes(4).toString('hex')}.stale`;
    try {
      await rename(this.file, aside);
    } catch {
      return; // gone already
    }
    let moved: MachineLockFile | undefined;
    try {
      moved = JSON.parse(await readFile(aside, 'utf8')) as MachineLockFile;
    } catch {
      moved = undefined;
    }
    // Not the stale one we saw: someone took it over and holds it now. Back it goes, unless a third took the name.
    if (moved && moved.token !== seen.token) await link(aside, this.file).catch(() => {});
    await unlink(aside).catch(() => {});
  }

  private held(mine: MachineLockFile): () => Promise<void> {
    const beat = setInterval(() => {
      void this.read().then((o) => {
        if (o?.token !== mine.token) return;
        const next = JSON.stringify({ ...mine, beat: this.now() });
        const tmp = `${this.file}.${this.pid}.beat`;
        return writeFile(tmp, next, { mode: 0o600 }).then(() => rename(tmp, this.file)).catch(() => {});
      });
    }, this.beatMs);
    beat.unref?.();
    let done = false;
    return async () => {
      if (done) return;
      done = true;
      clearInterval(beat);
      const o = await this.read();
      if (o?.token === mine.token) await unlink(this.file).catch(() => {});
    };
  }
}
