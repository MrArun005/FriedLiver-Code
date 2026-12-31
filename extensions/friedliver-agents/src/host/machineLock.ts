// The desktop lock across FriedLiver windows (docs/WORKFORCE.md): each editor window is its own extension host, but
// they share one screen. A window's step that needs the screen also holds a lock file in the person's temp folder:
// created exclusively, naming the process, the agent and a heartbeat the holder renews every two seconds. A lock whose
// process is gone, or whose heartbeat stopped, is stale and is taken over; a crashed window never blocks the others.
import { randomBytes } from 'node:crypto';
import { link, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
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
  platform?: NodeJS.Platform;
  /** Makes the lock file, failing when there is one, and takes it away (tests). */
  create?(file: string, words: string): Promise<void>;
  remove?(file: string): Promise<void>;
}

async function createNew(file: string, words: string): Promise<void> {
  const h = await open(file, 'wx', 0o600);
  try {
    await h.writeFile(words);
  } catch (err) {
    // Made, but it does not say whose it is: it would hold everybody up.
    await h.close();
    await unlink(file).catch(() => {});
    throw err;
  }
  await h.close();
}

/** What Windows says of a file that is being taken away, or read by another program, at that moment. */
const PASSING = new Set(['EPERM', 'EACCES', 'EBUSY']);
const passing = (err: unknown, platform: NodeJS.Platform): boolean => platform === 'win32' && PASSING.has((err as NodeJS.ErrnoException).code ?? '');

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

  private alive(o: MachineLockFile): boolean {
    return (this.opts.alive ?? running)(o.pid);
  }

  /**
   * Waits until this window holds the machine's screen; resolves with how to let go. `onWait` hears who holds it in
   * another window, once per holder. Rejects when `signal` aborts first.
   */
  async acquire(name: string, signal: AbortSignal, onWait?: (holder: string) => void): Promise<() => Promise<void>> {
    const token = randomBytes(12).toString('hex');
    let told = '';
    let refusedSince: number | undefined;
    let cleared = false;
    /** A heartbeat too old, of a process that still runs, and since when it was seen so. */
    let still: { beat: number; token: string; at: number } | undefined;
    const platform = this.opts.platform ?? process.platform;
    for (;;) {
      if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Stopped while waiting for the screen.');
      const mine: MachineLockFile = { pid: this.pid, token, name, since: this.now(), beat: this.now() };
      try {
        await (this.opts.create ?? createNew)(this.file, JSON.stringify(mine));
        // Several windows may have cleared the same dead lock, one of them this new one: it is this window's if it still
        // is a moment later.
        if (cleared) {
          await new Promise((r) => setTimeout(r, Math.max(50, this.pollMs)));
          cleared = false;
          if ((await this.read())?.token !== token) continue;
        }
        return this.held(mine);
      } catch (err) {
        // On Windows a lock let go of a moment ago is still there, and refuses to be made anew (CI 51406914260): waited for
        // like a held one, but a folder that may not be written in says the same for good.
        if (passing(err, platform)) {
          refusedSince ??= Date.now();
          if (Date.now() - refusedSince > this.staleMs) throw err;
        } else if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        else refusedSince = undefined;
      }
      const other = await this.read();
      if (!other) cleared = (await this.clearBlank()) || cleared;
      const old = !!other && this.now() - other.beat > this.staleMs;
      if (!old) still = undefined;
      else if (still?.token !== other.token || still.beat !== other.beat) still = { token: other.token, beat: other.beat, at: Date.now() };
      // After the computer slept every heartbeat is old: a holder that runs gets the time of one more to show it goes on.
      if (other && (!this.alive(other) || (still && Date.now() - still.at >= Math.max(50, this.beatMs)))) {
        await this.takeStale(other);
        cleared = true;
      }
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

  /** A lock that says nothing: being written, or left so by a window that ended just then. Old enough, it is taken away. */
  private async clearBlank(): Promise<boolean> {
    const s = await stat(this.file).catch(() => undefined);
    if (!s || Date.now() - s.mtimeMs <= this.staleMs || (await this.read())) return false;
    await unlink(this.file).catch(() => {});
    return true;
  }

  /** Moves a stale lock aside; if another window took it over in between, puts that one back. */
  private async takeStale(seen: MachineLockFile): Promise<void> {
    // Asked last: what was read may have been let go of meanwhile, and the next one's lock is not to be moved.
    const now = await this.read();
    if (now?.token !== seen.token || now.beat !== seen.beat) return;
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
    let beating: Promise<void> | undefined;
    const renew = async () => {
      const tmp = `${this.file}.${this.pid}.beat`;
      await writeFile(tmp, JSON.stringify({ ...mine, beat: this.now() }), { mode: 0o600 });
      // Asked last: it may have been taken over meanwhile, and must not be written over then.
      if ((await this.read())?.token === mine.token) await rename(tmp, this.file);
      else await unlink(tmp);
    };
    const beat = setInterval(() => {
      beating ??= renew()
        .catch(() => {})
        .finally(() => (beating = undefined));
    }, this.beatMs);
    beat.unref?.();
    let done = false;
    return async () => {
      if (done) return;
      done = true;
      clearInterval(beat);
      // One on its way would write over the next window's lock.
      await beating;
      // Read by another window at that moment, Windows does not let it go: tried again, or everybody waits until it is stale.
      for (let again = 0; again < 10; again++) {
        const o = await this.read();
        if (o?.token !== mine.token) return;
        try {
          return await (this.opts.remove ?? unlink)(this.file);
        } catch (err) {
          if (!passing(err, this.opts.platform ?? process.platform)) return;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
    };
  }
}
