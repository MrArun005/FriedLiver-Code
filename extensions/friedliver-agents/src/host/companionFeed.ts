// Writes the Companion app's feed (see shared/companionFeed.ts) to a file in your home folder that only you
// can read. One way: the Companion reads it to say "Claude needs you" and to bring the editor forward; every
// approval is still given here, in the editor. A file any program of yours could write must never approve anything.
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AppState, TaskContext } from '../shared/model';
import { companionFeed, sameFeed, type CompanionFeed } from '../shared/companionFeed';

/** One file to each editor window, so two windows do not write over each other. */
export function companionFeedPath(home = os.homedir(), pid = process.pid): string {
  return path.join(home, '.friedliver', 'companion', `feed-${pid}.json`);
}

export class CompanionFeedFile {
  private timer?: ReturnType<typeof setTimeout>;
  private written?: CompanionFeed;
  private writing: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly read: () => AppState,
    private readonly enabled: () => boolean,
    private readonly log?: (line: string) => void,
    readonly file = companionFeedPath(),
    private readonly delayMs = 300,
    /** Whether app control is halted and which chat it holds: for paused tasks. */
    private readonly context: () => TaskContext = () => ({}),
  ) {}

  /** Something changed: write the feed soon, if it says something new. */
  schedule(): void {
    if (this.stopped) return;
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.delayMs);
  }

  flush(): Promise<void> {
    this.writing = this.writing.then(async () => {
      if (this.stopped) return;
      if (!this.enabled()) return this.remove();
      const feed = companionFeed(this.read(), Date.now(), process.pid, this.context());
      if (sameFeed(this.written, feed)) return;
      try {
        await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
        const part = `${this.file}.part`;
        await writeFile(part, JSON.stringify(feed), { mode: 0o600 });
        await rename(part, this.file); // whole or not at all: the reader never sees half a file
        this.written = feed;
      } catch (err) {
        this.log?.(`Couldn't write the Companion's feed: ${String(err)}`);
      }
    });
    return this.writing;
  }

  private async remove(): Promise<void> {
    if (!this.written) return;
    this.written = undefined;
    await rm(this.file, { force: true }).catch(() => undefined);
  }

  /** The editor is closing: its chats are no longer live, so the feed goes. */
  async dispose(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    await this.writing;
    this.stopped = true;
    await rm(this.file, { force: true }).catch(() => undefined);
  }
}
