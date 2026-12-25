// "Hey Jarvis" with no FriedLiver window open: the Companion starts FriedLiver hidden (macOS: NSWorkspace with
// `hides`, not activated) and, just before, writes `~/.friedliver/companion/start-hidden` with the time. The window
// that starts next takes the note: it opens no Setup or Welcome page and does not bring voice chats forward until the
// person brings it forward themselves. A note any program could write only keeps pages from opening: it can never
// approve, start or change anything.
import { lstat, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

export const START_HIDDEN_FILE = 'start-hidden';
/** A note older than this is from a start that did not happen (the app was already open, or failed). */
export const START_HIDDEN_MS = 60_000;

/** With no Companion for this long, a FriedLiver that nobody ever saw ends by itself (LeftBehind). */
export const LEFT_BEHIND_MS = 60_000;

/**
 * Whether this window was started hidden: a fresh note, taken (deleted) so that only one window takes it. 'behind': with
 * no window on any screen (patches/0250-start-behind-maya.patch), so that only Maya knows it is there.
 */
export async function takeStartHidden(dir: string, now = Date.now()): Promise<boolean | 'behind'> {
  const file = path.join(dir, START_HIDDEN_FILE);
  try {
    const st = await lstat(file);
    // A plain small file only: not a link to somewhere else.
    if (!st.isFile() || st.size > 1024) return false;
    const note = JSON.parse(await readFile(file, 'utf8')) as { at?: unknown; behind?: unknown };
    const at = Number(note.at);
    if (!Number.isFinite(at) || at > now + 5_000 || now - at >= START_HIDDEN_MS) return false;
    return note.behind === true ? 'behind' : true;
  } catch {
    return false;
  } finally {
    await rm(file, { force: true }).catch(() => {});
  }
}

/**
 * A FriedLiver that works behind Maya with no window: when she is gone and does not come back, nobody can see it, stop it or
 * close it. It then ends by itself, once nothing runs; the person having seen it (`seen`), it is theirs and stays.
 */
export class LeftBehind {
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly deps: { working(): boolean; seen(): boolean; end(): void }, private readonly afterMs = LEFT_BEHIND_MS) {}

  linked(open: boolean): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (open || this.deps.seen()) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.deps.seen()) return;
      if (this.deps.working()) this.linked(false);
      else this.deps.end();
    }, this.afterMs);
  }

  dispose(): void {
    clearTimeout(this.timer);
  }
}
