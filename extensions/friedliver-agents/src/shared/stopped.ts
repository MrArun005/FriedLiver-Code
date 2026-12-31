// What Maya says after a stop: what was already done, and first of all what may have been done and cannot be taken back.
// From FriedLiver's own record of its steps (host/stepLog.ts), never from what the agent says. Pure.

/** A step in an app as it ended. `cut`: stopped while it was being done, so it may or may not have taken effect. */
export interface EndedStep {
  at: number;
  chatId: string;
  /** The host's own words for it ("Click button “Send” in Mail"): never what was typed. */
  what: string;
  ended: 'done' | 'cut' | 'unsure';
  /** It cannot be taken back once done (actionHistory.ts cannotUndo). */
  final: boolean;
}

export interface AtStop {
  steps: readonly EndedStep[];
  /** A step had not ended by the time this is said. */
  running?: boolean;
  /** The agent also ran commands, changed files or worked in FriedLiver's own browser: not in `steps`. */
  also?: boolean;
}

/** The Companion takes at most 300 characters of an answer (companion-cross voice.js parseReply). */
const MAX = 300;
const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : s);

export function stoppedLine({ steps, running, also }: AtStop): string {
  const done = steps.filter((s) => s.ended === 'done');
  const cut = steps.filter((s) => s.ended !== 'done');
  // What cannot be taken back comes first, and is not done again by itself: its approval is gone with the stop.
  const worst = cut.filter((s) => s.final).at(-1);
  const other = worst ? undefined : cut.at(-1);
  const out = ['Stopped.'];
  if (worst) out.push(`This may have gone through: ${short(worst.what, 90)}. Please check; I won't do it again.`);
  else if (other) out.push(`This step may be half done: ${short(other.what, 90)}.`);
  if (running) out.push("One step was still ending, so I can't say yet whether it was done.");
  // A plan that stopped part way names its own steps (stepLog.ts).
  if (done.length === 1 && /^the first \d* ?steps? of /.test(done[0].what)) out.push(`Done: ${short(done[0].what, 90)}.`);
  else if (done.length) out.push(`${done.length === 1 ? 'One step was done' : `${done.length} steps were done`}${done.length === 1 ? ':' : ', the last:'} ${short(done.at(-1)!.what, 90)}.`);
  else if (!cut.length && !running && !also) out.push('Nothing was done in an app yet.');
  if (also) out.push('It also ran commands, changed files or used the browser; the chat shows what.');
  return short(out.join(' '), MAX);
}
