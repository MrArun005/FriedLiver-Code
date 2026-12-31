// The agent's changes in an open file: which lines are new, and where Keep and Undo go. No VS Code API here.
import { diffLines } from './diff';

export interface OpenChanges {
  /** Changed or added lines of the file as it is now, 0-based, both ends included. */
  added: [number, number][];
  /** Keep and Undo show above this line (0-based). */
  at: number;
}

/** A file whose end is this near its last change has Keep and Undo under it; a longer one has them at the next empty line. */
const NEAR = 20;

/** What the agent changed since `before`; undefined when nothing did. */
export function openChanges(before: string | null, now: string): OpenChanges | undefined {
  const lines = diffLines(before, now);
  const added: [number, number][] = [];
  let at = 0;
  let last = -1;
  for (const l of lines) {
    if (l.op === '-') {
      last = Math.max(0, at - 1);
      continue;
    }
    if (l.op === '+') {
      const run = added.at(-1);
      if (run && run[1] === at - 1) run[1] = at;
      else added.push([at, at]);
      last = at;
    }
    at++;
  }
  if (last < 0) return undefined;
  const text = now.split(/\r?\n/);
  const end = text.length - 1;
  if (end - last <= NEAR) return { added, at: end };
  let next = last + 1;
  while (next < end && next < last + NEAR && text[next].trim()) next++;
  return { added, at: next };
}
