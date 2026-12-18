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

/** Whether this window was started hidden: a fresh note, taken (deleted) so that only one window takes it. */
export async function takeStartHidden(dir: string, now = Date.now()): Promise<boolean> {
  const file = path.join(dir, START_HIDDEN_FILE);
  try {
    const st = await lstat(file);
    // A plain small file only: not a link to somewhere else.
    if (!st.isFile() || st.size > 1024) return false;
    const at = Number((JSON.parse(await readFile(file, 'utf8')) as { at?: unknown }).at);
    return Number.isFinite(at) && at <= now + 5_000 && now - at < START_HIDDEN_MS;
  } catch {
    return false;
  } finally {
    await rm(file, { force: true }).catch(() => {});
  }
}
