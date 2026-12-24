// What FriedLiver itself knows, when an agent ends its turn, of whether its last step in an app worked. A step that was
// not confirmed, or that nobody looked at after, stays open until a look at the window; a turn that ends with one open
// is told so once, in a line, and can check and go on (host/core.ts). Pure: the host keeps one for each turn.

interface Open {
  target: string;
  seen: boolean;
  failed?: true;
  tool?: string;
  /** Of a stroke that failed: which one (sameStroke). Drawn after all, it is no longer open. */
  same?: string;
  /** What had failed before it, and was not done since: open again once this one is closed by being done. */
  before?: Open;
}
export interface TurnCheck {
  /** The turn worked in an app or on a page of the person's own. */
  apps?: true;
  /** A reply was already shown on the screen (system_ui_say). */
  shown?: true;
  /** The last step not known to have worked. `seen`: FriedLiver looked, and it did not show; else nobody looked. */
  open?: Open;
  /** A step the person said no to, or that was refused because what it sends, pays or deletes cannot be told, and none like it was done since. */
  refused?: { target: string; byPerson: boolean; since?: true };
  /** The app where the last step had no effect that could be seen, until one there has. */
  still?: string;
  /** Steps that were not done, for the person's own line at the end, whatever the agent says of them: by their words on the card, else by app. */
  notDone?: Map<string, 'person' | 'nobody' | 'refused'>;
  /** The agent was told what is open. */
  told?: true;
  /** The file last named by its whole path in a step (a Save box): there at the end, or the save did not happen. */
  file?: string;
}
export const newTurn = (): TurnCheck => ({});

/**
 * Which stroke a drawing step is, by all that it asks for but what the agent says of it. A stroke presses nothing named: Chrome
 * named one point of a drawing twice, and nothing there at the second try, when it was drawn. Undefined for every other
 * step: at the same place, or with the same words, a click, a key or typing can go to something else by then ("Cancel"
 * where "Send" was), so doing it is no proof that the first was done (an independent review, 2026-12-24).
 */
export const sameStroke = (call: object): string | undefined => {
  const { tool, action } = call as { tool?: string; action?: string };
  if (tool !== 'system_ui_point' || action !== 'path') return undefined;
  return JSON.stringify(Object.entries(call).filter(([k]) => k !== 'effect').sort(([a], [b]) => (a < b ? -1 : 1)));
};
/** So many strokes that failed are told apart; past that, one of them stays open whatever is drawn. */
const STROKES = 50;
const without = (open: Open | undefined, same: string): Open | undefined => {
  if (!open) return undefined;
  if (open.same === same) return open.before;
  const { before, ...rest } = open;
  const left = without(before, same);
  return left ? { ...rest, before: left } : rest;
};
const depth = (open: Open | undefined): number => (open ? 1 + depth(open.before) : 0);

/** One system_* step that went through, as the host saw it. */
export interface DoneStep {
  tool: string;
  /** "app:Gnumeric". */
  target: string;
  /** Its words on the card ("Press button “Send” in Mail"). */
  what?: string;
  /** What it answered the agent. */
  text: string;
  /** It needed a yes, and had one. */
  gated?: boolean;
  /** sameStroke of its call. */
  same?: string;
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
  if (s.gated && turn.refused?.target === s.target) delete turn.refused;
  if (s.what) turn.notDone?.delete(s.what);
  if (s.same && turn.open) {
    const left = without(turn.open, s.same);
    if (left) turn.open = left;
    else delete turn.open;
  }
  if (s.tool.startsWith('system_ui_') || s.tool === 'system_screenshot_window' || s.tool === 'system_open') turn.apps = true;
  const open = turn.open;
  // Only what FriedLiver says, never the window's words after it: a page cannot open or close anything here.
  const said = s.text.split('\n\n', 1)[0];
  if (ACTS.has(s.tool)) {
    turn.file = s.wrote.map((w) => w.trim()).findLast((w) => FILE.test(w)) ?? turn.file;
    const seen = NOT_SEEN.test(said);
    if (seen || NOT_LOOKED.test(said)) {
      const before = open?.failed ? open : open?.before;
      if (seen || !open?.seen) turn.open = { target: s.target, seen, ...(before ? { before } : {}) };
      if (seen) turn.still = s.target;
      return;
    }
    if (turn.still === s.target) delete turn.still;
    // Other work was done after it: "All done" may be of that.
    if (turn.refused) turn.refused.since = true;
  } else if (!LOOKS.has(s.tool)) {
    // The list of windows, or a file opened, shows that something came of a step nobody looked at.
    if ((s.tool === 'system_apps' || s.tool === 'system_open') && !open?.seen) delete turn.open;
    return;
  }
  // A look does not do what failed; a later step that worked may have.
  if (open?.failed && LOOKS.has(s.tool)) return;
  // Looked at, or a later step confirmed. What was seen not to work wants a look at that same app.
  // (What failed in one app may be done in another; what was refused is kept in `refused`.)
  if (!open?.seen || open.failed || open.target === s.target || s.tool === 'system_screen') delete turn.open;
}

/** A step that was refused, or ended in an error: it is not done until a later one of that app is. */
export function noteFailed(turn: TurnCheck, tool: string, target: string, why = '', what = '', same?: string): void {
  if (!ACTS.has(tool) && !OTHERS.test(tool)) return;
  delete turn.shown;
  const byPerson = /\b(user|person) (said no|declined|denied|did not allow|didn['’]t allow)\b|\bdenied by the (user|person)\b/i.test(why);
  if (byPerson || /can['’]t (tell|be approved)|was not approved|Nobody answered/.test(why)) {
    turn.refused = { target, byPerson };
    (turn.notDone ??= new Map()).set(what || target, byPerson ? 'person' : /Nobody answered/.test(why) ? 'nobody' : 'refused');
  }
  if (byPerson) return;
  if (ACTS.has(tool)) turn.apps = true;
  const was = same ? without(turn.open, same) : turn.open;
  const before = was?.failed ? was : was?.before;
  const full = depth(before) >= STROKES;
  turn.open = { target, seen: true, failed: true, tool, ...(same && !full ? { same } : {}), ...(before && !full ? { before } : {}) };
}
/** Other steps that can fail: in the built-in browser, a shortcut, an app to open. */
const OTHERS = /^(browser_(click|type|press|select|navigate|open)|system_(open|shortcut\w*|focus))$/;
/** One of those was done after all. */
export function noteOther(turn: TurnCheck, tool: string): void {
  if (OTHERS.test(tool) && turn.open?.failed && turn.open.tool === tool) delete turn.open;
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
  return !claims && (said.endsWith('?') || ADMITS.test(first) || NOT_DONE.test(first));
};
/** "I did not send it", "nothing was sent", "you declined". */
/** Says of a step like that, which FriedLiver asks for, that it was done. */
const FINAL = /\b(sent|delivered|paid|placed|ordered|booked|submitted|posted|published|shared|transferred|deleted|removed|exported|signed|cancelled|on (its|the) way|went (out|through))\b/i;
/** Whether one part of a sentence says so, with nothing before it there that denies it. */
const claimed = (last: string, what: RegExp): boolean =>
  last.split(/[.!?;,\n]+/).some((t) => {
    const m = what.exec(t);
    return !!m && !DENIES.test(t.slice(0, m.index)) && !/\b(declined|refused|said no|ready|to be)\b/i.test(t.slice(0, m.index));
  });
const NOT_DONE = /\b(stopped before|did(?: not|n['’]t)|(?:was|were|is|are)(?: not|n['’]t)|not|nothing (?:was|is|has been)|declined|refused|cancelled|(?:you|as you) said no)\b/i;
/** Says that something is done. */
const CLAIMS = /\b(done|saved|sent|created|added|moved|deleted|removed|renamed|opened|closed|finished|completed?|updated|changed|set|filled|written|booked|paid|submitted|posted|uploaded|downloaded|installed|all set|ready|exported|printed|shared|archived|placed|went (out|through)|on its way|on the way)\b/i;
/** Before the first of those: "not saved", "couldn't be sent", "I stopped before it was paid". */
const DENIES = /\b(not|never|cannot|unable|without|nothing|failed to|before|until|if|once|almost|partly|only)\b|n['’]t\b/i;

/**
 * The one line for an agent that ends its turn with something open, or undefined when all was confirmed. It carries the
 * person's words (`asked`): an agent that starts afresh at each prompt, or was compacted, still knows what it is about.
 * Nothing an app or a page named is in it: it goes to the agent as a prompt.
 */
export function unchecked(turn: TurnCheck, asked: string, exists: (file: string) => boolean, last = ''): string | undefined {
  const { file, open } = turn;
  // What the person refused is never pushed: only an answer that says it was done is put right.
  if (turn.refused && (claimed(last, FINAL) || (!turn.refused.since && claimed(last, /\b(all )?done\b/i)))) return `FriedLiver checked: ${turn.refused.byPerson ? 'the person said no to' : 'FriedLiver refused'} a step in ${turn.refused.target.replace(/^app:/, '') || 'the app'}, so it was not done. Do not try it again. If your answer says that it was done, say what is true.`;
  if (turn.refused?.byPerson) return undefined;
  // It failed, and the answer speaks of something else.
  if (open?.failed && last && !claimed(last, CLAIMS)) return undefined;
  // Looked at since, and nothing had changed when it was done: a save is said to have worked by more than that.
  if (!open && turn.still && !file && claimed(last, /\bsaved\b/i)) return `FriedLiver checked: nothing it could see changed in ${turn.still.replace(/^app:/, '')} when it was saved. Look for the file itself, or for what the window says of it, and say only what is so.`;
  const why = file && exists(file.replace(/[\\/][^\\/]*$/, '')) && !exists(file) ? `there is no file ${file}` : open && `your last step in ${open.target.replace(/^app:/, '') || 'the app'} ${open.failed ? 'was not done' : open.seen ? 'had no effect it could see' : 'was not looked at'}`;
  return why && `FriedLiver checked: ${why}. Look now, and put it right if it did not work; then say what is true. Do not do again what did work. The request was: “${asked.replace(/\s+/g, ' ').trim().slice(0, 1000)}”`;
}

/**
 * What FriedLiver tells the person itself when a turn ends, whatever the agent said and in whatever words: which steps they
 * said no to and that were not done after all, which were stopped, and where the last step changed nothing that could be
 * seen. Only what is so whatever came after it: a step that was stopped may have been done later in another way.
 */
export function notDoneLine(turn: TurnCheck): string | undefined {
  const app = (target: string) => target.replace(/^app:/, '') || 'an app';
  const name = (key: string) => (!key || key.startsWith('app:') ? `a step in ${app(key)}` : `“${key.length > 120 ? `${key.slice(0, 120)}…` : key}”`);
  const by = (who: 'person' | 'nobody' | 'refused') => {
    const all = [...(turn.notDone ?? [])].filter(([, w]) => w === who).map(([k]) => name(k));
    return all.length > 3 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.join(', ');
  };
  const [person, nobody, refused] = [by('person'), by('nobody'), by('refused')];
  const lines = [
    person && `You said no to ${person}. FriedLiver did not do it.`,
    nobody && `Nobody answered the card for ${nobody}. FriedLiver did not do it.`,
    refused && `FriedLiver stopped ${refused}, because it could not tell what it would do.`,
    turn.still && `FriedLiver saw no change after the last step in ${app(turn.still)}. It may not have worked.`,
  ].filter(Boolean);
  return lines.length ? lines.join(' ') : undefined;
}
