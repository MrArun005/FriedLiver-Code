// What FriedLiver itself knows, when an agent ends its turn, of whether its last step in an app worked. A step that was
// not confirmed, or that nobody looked at after, stays open until a look at the window; a turn that ends with one open
// is told so once, in a line, and can check and go on (host/core.ts). Pure: the host keeps one for each turn.

export interface TurnCheck {
  /** The turn worked in an app or on a page of the person's own. */
  apps?: true;
  /** A reply was already shown on the screen (system_ui_say). */
  shown?: true;
  /** The last step not known to have worked. `seen`: FriedLiver looked, and it did not show; else nobody looked. */
  open?: { target: string; seen: boolean; failed?: true };
  /** The agent was told what is open. */
  told?: true;
  /** The file last named by its whole path in a step (a Save box): there at the end, or the save did not happen. */
  file?: string;
}
export const newTurn = (): TurnCheck => ({});

/** One system_* step that went through, as the host saw it. */
export interface DoneStep {
  tool: string;
  /** "app:Gnumeric". */
  target: string;
  /** What it answered the agent. */
  text: string;
  /** What it filled or typed. */
  wrote: readonly string[];
}

const LOOKS = new Set(['system_ui_read', 'system_screenshot_window', 'system_screen']);
const ACTS = new Set(['system_ui_act', 'system_ui_keys', 'system_ui_type', 'system_ui_point', 'system_ui_plan']);
/** FriedLiver's own words, before the window's (system.ts notConfirmed, preparePlan, prepareType, savedNote). */
const NOT_SEEN = /^Not (?:confirmed|done)\b|^Stopped at step \d|\bThe window reads the same as before them\b|\bFriedLiver could not find “/;
const NOT_LOOKED = /\bNobody had read the window before them\b|\bcould not (?:be )?read\b|\bTake a new (?:screenshot|system_screen)\b|\bRead the window again before the next step\b/;
/** A file by its whole path, on one line, with an extension: what a Save box is given. */
const FILE = /^(?:\/|[A-Za-z]:\\)[^\r\n]{1,400}\.[A-Za-z0-9]{1,8}$/;

export function noteStep(turn: TurnCheck, s: DoneStep): void {
  if (s.tool === 'system_ui_say') {
    if (s.text.startsWith('Shown')) turn.shown = true;
    return;
  }
  // What was shown before another step was not the answer it ends with.
  delete turn.shown;
  if (s.tool.startsWith('system_ui_') || s.tool === 'system_screenshot_window' || s.tool === 'system_open') turn.apps = true;
  const open = turn.open;
  // Only what FriedLiver says, never the window's words after it: a page cannot open or close anything here.
  const said = s.text.split('\n\n', 1)[0];
  if (ACTS.has(s.tool)) {
    turn.file = s.wrote.map((w) => w.trim()).findLast((w) => FILE.test(w)) ?? turn.file;
    const seen = NOT_SEEN.test(said);
    if (seen || NOT_LOOKED.test(said)) {
      if (seen || !open?.seen) turn.open = { target: s.target, seen };
      return;
    }
  } else if (!LOOKS.has(s.tool)) {
    // The list of windows, or a file opened, shows that something came of a step nobody looked at.
    if ((s.tool === 'system_apps' || s.tool === 'system_open') && !open?.seen) delete turn.open;
    return;
  }
  // Looked at, or a later step confirmed. What was seen not to work wants a look at that same app.
  if (!open?.seen || open.target === s.target || s.tool === 'system_screen') delete turn.open;
}

/** A step that was refused, or ended in an error: it is not done until a later one of that app is. */
export function noteFailed(turn: TurnCheck, tool: string, target: string): void {
  if (!ACTS.has(tool)) return;
  turn.apps = true;
  delete turn.shown;
  turn.open = { target, seen: true, failed: true };
}

/** The agent already says it is not done, or asks the person something: nothing to add. */
const ADMITS = /\b(?:(?:could|can|was|were|is|has|have)(?: not|n['’]t)|cannot|unable to|did(?: not|n['’]t) (?:work|finish|save|take)|not (?:yet )?(?:done|finished|saved|confirmed)|failed|stopped)\b/i;
/** `last`: its last message. Its first paragraph is where a failure is said; "I did not reopen the file" at the end is not one. */
export const admits = (last: string): boolean => {
  const said = last.trim();
  if (!said) return true;
  const first = said.split(/\n\s*\n/, 1)[0];
  // "Saved. It wasn't hard.", "It is saved. Anything else?": said to be done, whatever else is said beside it.
  const claims = first.split(/(?<=[.!?])\s+|\n+/).some((t) => {
    const claim = t.trim().endsWith('?') ? null : CLAIMS.exec(t);
    return !!claim && !DENIES.test(t.slice(0, claim.index));
  });
  return !claims && (said.endsWith('?') || ADMITS.test(first));
};
/** Says that something is done. */
const CLAIMS = /\b(done|saved|sent|created|added|moved|deleted|removed|renamed|opened|closed|finished|completed?|updated|changed|set|filled|written|booked|paid|submitted|posted|uploaded|downloaded|installed|all set|ready)\b/i;
/** Before the first of those: "not saved", "couldn't be sent", "I stopped before it was paid". */
const DENIES = /\b(not|never|cannot|unable|without|nothing|failed to|before|until|if|once|almost|partly|only)\b|n['’]t\b/i;

/**
 * The one line for an agent that ends its turn with something open, or undefined when all was confirmed. It carries the
 * person's words (`asked`): an agent that starts afresh at each prompt, or was compacted, still knows what it is about.
 * Nothing an app or a page named is in it: it goes to the agent as a prompt.
 */
export function unchecked(turn: TurnCheck, asked: string, exists: (file: string) => boolean): string | undefined {
  const { file, open } = turn;
  const why = file && exists(file.replace(/[\\/][^\\/]*$/, '')) && !exists(file) ? `there is no file ${file}` : open && `your last step in ${open.target.replace(/^app:/, '') || 'the app'} ${open.failed ? 'was not done' : open.seen ? 'had no effect it could see' : 'was not looked at'}`;
  return why && `FriedLiver checked: ${why}. Look now, and put it right if it did not work; then say what is true. Do not do again what did work. The request was: “${asked.replace(/\s+/g, ' ').trim().slice(0, 1000)}”`;
}
