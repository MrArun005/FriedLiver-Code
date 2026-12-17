// "Watch it write" (owner, 2026-12-18: "it creates its own HTML, doesn't create line by line, then shows the file"):
// an agent hands FriedLiver a whole file in one write (ACP fs/write_text_file), so no instruction makes the model
// stream it. FriedLiver plays the file back instead: the Live panel types it in line by line while the page or the
// drawing builds up beside it, then shows the real file. Pure: the host, the panel and the tests share it.

/** friedliver.chat.liveWriting: new pages and drawings (default), every page and drawing written, or never. */
export type LiveWriting = 'new' | 'always' | 'off';

export const LIVE_EXTENSIONS = ['.html', '.htm', '.svg'] as const;

export function liveWritingOf(value: unknown): LiveWriting {
  return value === 'always' || value === 'off' ? value : 'new';
}

/** Whether a file an agent wrote is shown being written. */
export function showsLive(file: string, isNew: boolean, setting: LiveWriting): boolean {
  if (setting === 'off' || (setting === 'new' && !isNew)) return false;
  const lower = file.toLowerCase();
  return LIVE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** The longest a playback takes, so a big file still shows quickly; and the most it plays (the rest appears at once). */
export const LIVE_MAX_MS = 6000;
export const LIVE_MAX_BYTES = 512 * 1024;

/**
 * How to play `lines` lines back: how many to add each step and how long a step is. About 40 lines a second, faster
 * for a long file so the whole of it takes at most LIVE_MAX_MS; at least one line a step.
 */
export function livePace(lines: number): { perStep: number; stepMs: number } {
  const stepMs = 25;
  const steps = Math.max(1, Math.floor(LIVE_MAX_MS / stepMs));
  return { perStep: Math.max(1, Math.ceil(lines / steps)), stepMs };
}
