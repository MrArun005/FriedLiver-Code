// What FriedLiver itself knows, when an agent ends its turn, of whether its last step in an app worked. A step that was
// not confirmed, or that nobody looked at after, stays open until a look at the window; a turn that ends with one open
// is told so once, in a line, and can check and go on (host/core.ts). Pure: the host keeps one for each turn.

import { afterError, bare, cameOutWrong, letterKey, mayBeDone, isTitleOf, isCopy, isKept, isLookedAt, isShown, isSoft, isWritten, makesGood, sameSave, passedBy, plainName, sayDeed, seenToChange, timesIn, withFailed, without, type Deed, type Seen } from './deeds';

import { SEND_WORDS, type MailSend } from './mailSent';

export interface TurnCheck {
  /** The mails asked to be sent, and what shows that each was submitted (mailSent.ts). */
  sends?: MailSend[];
  /** The turn worked in an app or on a page of the person's own. */
  apps?: true;
  /** A reply was already shown on the screen (system_ui_say). */
  shown?: true;
  /** The last step not known to have worked. `seen`: FriedLiver looked, and it did not show; else nobody looked. */
  open?: { target: string; seen: boolean; /** It sends, pays, deletes or shares. */ grave?: true; failed?: true; tool?: string; deeds?: readonly Deed[] };
  /** A step the person said no to, or that was refused because what it sends, pays or deletes cannot be told, and none like it was done since. */
  refused?: { target: string; byPerson: boolean; since?: true; deeds?: readonly Deed[]; later?: true };
  /** The app where the last step had no effect that could be seen, until one there has. */
  still?: string;
  /** Steps that were not done, for the person's own line at the end, whatever the agent says of them: by their words on the card, else by app. */
  notDone?: { who: 'person' | 'nobody' | 'refused'; what: string; target: string; deeds: readonly Deed[]; later?: true }[];
  /** What steps that failed were to do, and no later step did (deeds.ts): never closed by a step that did something else. */
  undone?: Deed[];
  /** The last save that worked, with nothing done since: another one changes nothing, and that is no failure. */
  saved?: Deed;
  /** Files opened since a step failed. */
  opened?: string[];
  /** The texts that were written since one failed, in order. */
  texts?: Deed[];
  /** The agent was told what is open. */
  told?: true;
  /** The control pressed just before, as `where` says it: a list, when what comes next is a choice from it. */
  list?: string;
  /** The files named by their whole path in this turn, typed or opened. */
  files?: string[];
  /** What was typed with nothing else done between, and then Ctrl+S: what is typed next is the name its Save dialog asked for. */
  typing?: { app: string; texts: string[]; saving?: true };
  /** The file last named by its whole path in a step (a Save box): there at the end, or the save did not happen. */
  file?: string;
}
export const newTurn = (): TurnCheck => ({});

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
  /** What it filled or typed. */
  wrote: readonly string[];
  /** What it did (deeds.ts), and what it was to do and did not: a plan that stopped, a text that came out wrong. */
  did?: readonly Deed[];
  left?: readonly Deed[];
  /** What went to the app, whatever is known of it. */
  sent?: readonly Deed[];
  /** When it began. */
  began?: number;
  /** What the window of that app shows since. */
  seen?: Seen;
  /** A file's text as it was before this step: '' when there is none, undefined when that is not known. */
  before?(file: string): string | undefined;
}
/** So many are told apart; any more are kept as one that nothing makes good. */
const UNDONE_MAX = 40;
const MORE: Deed = { app: '', kind: 'other', what: '\u0000more', say: 'more steps' };
const undo = (turn: TurnCheck, left: readonly Deed[] | undefined, began?: number): void => {
  left = left?.filter(isKept).map((d) => (d.kind === 'write' || d.kind === 'save' ? { ...d, at: began ?? Date.now(), ...(d.kind === 'write' ? { from: turn.texts?.length ?? 0 } : {}) } : d));
  if (!left?.length) return;
  const all = withFailed(turn.undone ?? [], left);
  turn.undone = all.length > UNDONE_MAX ? [...all.filter((d) => d !== MORE).slice(0, UNDONE_MAX), MORE] : all;
};

const LOOKS = new Set(['system_ui_read', 'system_screenshot_window', 'system_screen']);
const ACTS = new Set(['system_ui_act', 'system_ui_keys', 'system_ui_type', 'system_ui_point', 'system_ui_plan']);
/** FriedLiver's own words, before the window's (system.ts notConfirmed, preparePlan, prepareType, savedNote). */
const NOT_SEEN = /^Not (?:confirmed|done)\b|^Stopped at step \d|\bThe window reads the same as before them\b|\bFriedLiver could not find “/;
/** A plan that stopped because what came was not what the agent expected: something did change, unless it says otherwise. */
const CAME_OTHERWISE = /^Stopped at step \d+ of \d+ \((?:(?!changed nothing)[^():])*\): after “/;
const NOT_LOOKED = /\bnot read back: it ends with Return\b|\bNobody had read the window before them\b|\bcould not (?:be )?read\b|\bTake a new (?:screenshot|system_screen)\b|\bRead the window again before the next step\b/;
/** A file by its whole path, on one line, with an extension: what a Save box is given. */
const FILE = /^(?:\/|[A-Za-z]:\\)[^\r\n]{1,400}\.[A-Za-z0-9]{1,8}$/;

/** One app by two names: "Chrome" as the agent says it, "Google Chrome" as it is called. In doubt it is one. */
const oneApp = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((t) => plainName(t.replace(/^app:/, '')).toLowerCase());
  return x === y || !x || !y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
};
const pays = (deeds: readonly Deed[] | undefined): boolean => !!deeds?.length && deeds.every((d) => d.kind === 'press' && d.pays);
/**
 * A step that asks was allowed in an app where one had been refused. The very same one: it is done after all. Any other, by
 * whatever means (a click on the same button, Return), may have done it too: it is no longer said that it was not done. A
 * payment believed not made is made twice. Only a letter that went to a page as a key (excalidraw's Q) paid nothing.
 */
function allowed(turn: TurnCheck, target: string, did: readonly Deed[] | undefined, what?: string, letter = false): void {
  const same = (deeds: readonly Deed[] | undefined, words: string | undefined) => (deeds?.length ? deeds.every((r) => did?.some((d) => makesGood(d, r))) : !!words && words === what);
  if (turn.refused && oneApp(turn.refused.target, target)) {
    if (!turn.refused.deeds?.length || same(turn.refused.deeds, undefined)) delete turn.refused;
    else if (!(letter && pays(turn.refused.deeds))) turn.refused.later = true;
  }
  turn.notDone = turn.notDone?.filter((r) => !oneApp(r.target, target) || !same(r.deeds, r.what));
  for (const r of turn.notDone ?? []) if (oneApp(r.target, target) && !(letter && pays(r.deeds))) r.later = true;
}

/**
 * A file that was written since the save of it failed was saved, whatever step did it; and its name, typed for that, needs no
 * more. That a file is there says nothing: it may have been there before. A save is of that file when it was asked for in a
 * dialog where the name was given, or in the window called so.
 */
export function fileThere(turn: TurnCheck, writtenSince: (file: string, ms: number) => boolean, textOf?: (file: string) => string | undefined): void {
  if (!turn.undone?.length) return;
  // A text in an editor that never says what it holds: the file which that document is, written since the typing, has it as
  // often as it was typed, beyond what was there. Typed twice may be two copies or a second try: fewer are said, never passed over.
  const times = (d: Deed) => turn.undone!.filter((o) => o.hidden && o.what === d.what && o.doc?.file === d.doc!.file).reduce((n, o) => n + (o.times ?? 1), 0);
  turn.undone = turn.undone.flatMap((d): Deed[] => {
    const text = textOf && d.hidden && !d.grave && d.doc && bare(d.what).length >= 12 && writtenSince(d.doc.file, d.at ?? Infinity) ? textOf(d.doc.file) : undefined;
    if (text === undefined) return [d];
    const copies = { has: Math.max(0, timesIn(text, d.what) - d.doc!.had), typed: times(d) };
    return copies.has >= copies.typed ? [] : [{ ...d, copies }];
  });
  const base = (f: string) => f.split(/[\\/]/).at(-1)!;
  const typed = turn.undone.filter((d) => d.kind === 'write' && !d.grave && FILE.test(d.what)).map((d) => d.what);
  const files = [...new Set([turn.file, ...typed, ...(turn.opened ?? [])].filter((f): f is string => !!f))];
  const saved = (d: Deed) => files.some((f) => (d.kind === 'save' ? (d.dialog && (f === turn.file || typed.includes(f))) || !!d.title?.includes(base(f)) : d.what === f || d.what === base(f)) && writtenSince(f, d.at ?? Infinity));
  turn.undone = turn.undone.filter((d) => !((d.kind === 'save' || (d.kind === 'write' && !d.grave)) && saved(d)));
}
/** Follows a new document from its typing to the name it is saved under. Anything else done between, and it may be another one. */
function follow(turn: TurnCheck, s: DoneStep): void {
  if (LOOKS.has(s.tool) || s.tool === 'system_apps') return;
  const { typing } = turn;
  delete turn.typing;
  const sent = s.sent ?? [];
  const [first] = sent;
  if (!first || !sent.every((d) => d.app === first.app) || (typing && typing.app !== first.app) || s.tool === 'system_ui_plan') return;
  if (first.kind === 'write' && (s.tool === 'system_ui_type' || typing?.saving)) {
    if (!typing?.saving) turn.typing = { app: first.app, texts: [...(typing?.texts ?? []), first.what] };
    // It had no file until now, so nothing was in it.
    else if (FILE.test(first.what)) turn.undone = turn.undone?.map((d) => (d.hidden && !d.doc && d.app === first.app && typing.texts.includes(d.what) ? { ...d, doc: { file: first.what, had: 0 } } : d));
  } else if (typing && !typing.saving && first.kind === 'save' && !first.button && s.did?.length) turn.typing = { ...typing, saving: true };
  else if (typing?.saving && first.kind === 'keys' && /^(ctrl|cmd)\+a$/.test(first.what)) turn.typing = typing;
}
/** What a list did not take as text is done once it is chosen from that very list: pressed, and then the item of that name. */
function chosen(turn: TurnCheck, did: readonly Deed[]): void {
  for (const d of did) {
    const { list } = turn;
    turn.list = d.kind === 'press' ? d.where : undefined;
    if (list && d.kind === 'press' && !d.grave) turn.undone = turn.undone?.filter((f) => !(f.kind === 'write' && !f.grave && f.pick === list && `press: ${f.what}` === d.what));
  }
}
/** A text that failed is there once it was written in other pieces, or the window shows it. */
function seenWritten(turn: TurnCheck, did: readonly Deed[] | undefined, app: string, seen: Seen | undefined): void {
  if (!turn.undone?.some((f) => f.kind === 'write' && !f.grave)) {
    delete turn.texts;
    return;
  }
  const now = did?.filter((d) => d.kind === 'write') ?? [];
  // Past so many, none more is looked at: what failed then stays open.
  if (now.length && (turn.texts?.length ?? 0) < 400) turn.texts = [...(turn.texts ?? []), ...now];
  turn.undone = turn.undone.filter((f) => f.kind !== 'write' || !!f.grave || !(isWritten(f, (turn.texts ?? []).slice(f.from ?? 0)) || (!!seen && isShown(f, app, seen))));
}

export function noteStep(turn: TurnCheck, s: DoneStep): void {
  if (s.tool === 'system_ui_say') {
    if (s.text.startsWith('Shown')) turn.shown = true;
    return;
  }
  // What was shown before another step was not the answer it ends with.
  delete turn.shown;
  const wrong = cameOutWrong(s.text);
  // One that is not known to have worked makes nothing good, and is itself still to be done (deeds.ts outcome).
  if (turn.undone && s.did?.length) turn.undone = without(turn.undone, s.did);
  if (s.left?.length || (ACTS.has(s.tool) && !s.did?.length) || s.tool === 'system_open') delete turn.list;
  chosen(turn, s.did ?? []);
  for (const f of [...s.wrote, ...(s.did ?? []).filter((d) => d.kind === 'open').map((d) => d.what)]) if (FILE.test(f.trim())) turn.files = [...new Set([...(turn.files ?? []), f.trim()])].slice(-20);
  if (turn.undone && s.sent?.length && !s.did?.length) turn.undone = passedBy(turn.undone, s.sent);
  const { saved } = turn;
  if (s.did?.length || s.sent?.length) turn.saved = s.did?.at(-1)?.kind === 'save' ? s.did.at(-1) : s.left?.some((d) => d.kind === 'save') && s.sent?.length === 1 ? saved : undefined;
  // Typed again, and the app does not say what it holds: as at a first try, a look tells (NOT_LOOKED), not a warning.
  for (const d of s.left ?? []) if (d.kind === 'write' && d.unsure && !d.grave) turn.undone = turn.undone?.filter((f) => f.kind !== 'write' || !!f.grave || !isWritten(f, [d]));
  follow(turn, s);
  // Read now, before it is saved, and only for a text that could not be read back.
  const doc = (d: Deed): Pick<Deed, 'doc'> => {
    const of = d.hidden && !d.grave && d.title ? (turn.files ?? []).filter((f) => isTitleOf(d.title!, f)) : [];
    const was = of.length === 1 ? s.before?.(of[0]) : undefined;
    return was === undefined ? {} : { doc: { file: of[0], had: timesIn(was, d.what) } };
  };
  undo(turn, s.left?.filter((d) => !(d.unsure && saved && sameSave(d, saved))).map((d) => ({ ...d, ...doc(d) })), s.began);
  // A document that was given its name just now is called something else from here on.
  if (s.did?.some((d) => d.kind === 'save' && d.dialog)) turn.undone = turn.undone?.map((d) => (d.kind === 'write' && !d.grave ? { ...d, title: undefined, where: undefined, around: undefined } : d));
  for (const d of s.did ?? []) if (d.kind === 'open' && turn.undone?.length) (turn.opened ??= []).push(d.what);
  seenWritten(turn, s.did, s.target.replace(/^app:/, ''), s.seen);
  // The same step, allowed after all; not another one that was.
  if (s.gated) allowed(turn, s.target, s.did, s.what, letterKey(s.text));
  if (s.tool.startsWith('system_ui_') || s.tool === 'system_screenshot_window' || s.tool === 'system_open') turn.apps = true;
  const open = turn.open;
  // Only what FriedLiver says, never the window's words after it: a page cannot open or close anything here.
  const said = s.text.split('\n\n', 1)[0];
  if (ACTS.has(s.tool)) {
    turn.file = s.wrote.map((w) => w.trim()).findLast((w) => FILE.test(w)) ?? turn.file;
    const seen = NOT_SEEN.test(said) || wrong;
    if (seen || (NOT_LOOKED.test(said) && !seenToChange(said))) {
      // One that failed there and was done again since (a stroke, a click at a point) waits for a look, like any such step.
      if (seen || !open?.seen || (open.failed && open.target === s.target && !!open.deeds?.length && open.deeds.every((d) => s.sent?.some((o) => o.kind === d.kind && o.what === d.what)))) turn.open = { target: s.target, seen, ...(s.sent?.some((d) => d.grave && d.kind !== 'write') ? { grave: true as const } : {}) };
      // Not for a step that shows nothing when it works. A later step that nobody looked at does not settle it: an export may be what failed.
      if (seen && !CAME_OTHERWISE.test(said) && !(s.sent?.length && s.sent.every(isCopy))) turn.still = s.target;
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
  // A stroke that failed: its answer said so, and now its app was looked at. Asking at the end says nothing new.
  if (LOOKS.has(s.tool)) turn.undone = turn.undone?.filter((d) => !(isLookedAt(d) && (s.tool === 'system_screen' || oneApp(d.app, s.target))));
  // A look does not do what failed; a later step that worked may have.
  if (open?.failed && LOOKS.has(s.tool)) return;
  // Looked at, or a later step confirmed. What was seen not to work wants a look at that same app.
  // (What failed in one app may be done in another; what was refused is kept in `refused`.)
  if (!open?.seen || open.failed || open.target === s.target || s.tool === 'system_screen') delete turn.open;
}

/** A step that was refused, or ended in an error: it is not done until a later one of that app is. */
export function noteFailed(turn: TurnCheck, tool: string, target: string, why = '', what = '', left: readonly Deed[] = [], ran = true): void {
  if (tool.startsWith('browser_')) target = IN_BROWSER;
  const byPerson = /\b(user|person) (said no|declined|denied|did not allow|didn['’]t allow)\b|\bdenied by the (user|person)\b/i.test(why);
  if (byPerson || /can['’]t (tell|be approved)|was not approved|Nobody answered/.test(why)) {
    turn.refused = { target, byPerson, ...(left.length ? { deeds: left } : {}) };
    const now = { who: byPerson ? ('person' as const) : /Nobody answered/.test(why) ? ('nobody' as const) : ('refused' as const), what: what || target, target, deeds: left };
    const again = turn.notDone?.findIndex((r) => r.what === now.what && r.deeds.length === left.length && r.deeds.every((o, i) => JSON.stringify(o) === JSON.stringify(left[i]))) ?? -1;
    if (again >= 0) turn.notDone![again] = now;
    else (turn.notDone ??= []).push(now);
  }
  if (ACTS.has(tool)) delete turn.list;
  delete turn.typing;
  if (byPerson) return;
  // A plan that broke off may have sent some of its steps.
  if (tool === 'system_ui_plan' && turn.undone && left.length > 1) turn.undone = passedBy(turn.undone, left);
  // A letter or two tried on a control that holds no text: there was nowhere to write it.
  // Any more is wanted somewhere else, in a field that is not known yet.
  if (/that control does not take this action/.test(why)) left = left.filter((d) => d.kind !== 'write' || d.what.length > 5).map((d) => (d.kind === 'write' && !d.grave ? { ...d, field: undefined, where: undefined, around: undefined, ...(d.where === undefined ? {} : { pick: d.where }) } : d));
  // What failed before it was begun (a control that is greyed out, no window) certainly was not done.
  if (ran) left = afterError(left, why);
  if (!ACTS.has(tool) && !OTHERS.test(tool)) return undo(turn, left);
  delete turn.shown;
  // What FriedLiver itself held back is told of as refused, and is not pushed again.
  if (!turn.refused || !/can['’]t (tell|be approved)|was not approved|Nobody answered/.test(why)) undo(turn, left);
  if (ACTS.has(tool)) turn.apps = true;
  turn.open = { target, seen: true, failed: true, tool, ...(left.length ? { deeds: left } : {}) };
}
const IN_BROWSER = 'app:the built-in browser';
/** Other steps that can fail: in the built-in browser, a shortcut, an app to open. */
const OTHERS = /^(browser_(click|type|press|select|navigate|open)|system_(open|shortcut\w*|focus))$/;
/** The agent was told what is open. What it does again now may be for something else by then: that is said (deeds.ts again). */
export function wasTold(turn: TurnCheck): void {
  turn.told = true;
}
/** One of those was done after all, and what it did. */
export function noteOther(turn: TurnCheck, tool: string, did: readonly Deed[] = [], left: readonly Deed[] = [], sent: readonly Deed[] = []): void {
  if (turn.undone && did.length) turn.undone = without(turn.undone, did);
  // The built-in browser's steps: whether it was asked for is not told here, so any that was sent counts as allowed.
  if (sent.length) allowed(turn, IN_BROWSER, did);
  undo(turn, left);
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
/** Says itself that it is not known. */
const UNCONFIRMED = /\b(not|n['’]t|un|no|without)[ -]?(been |be |yet |able to )*confirm/i;
const WENT = /\b(sent|delivered|submitted|e?mailed|on (its|the) way|went (out|through)|all done|done)\b/i;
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
 * On Full auto a turn goes back to the agent only for what failed, is missing or was refused: not to look once more at a
 * step that worked, was done again later, or showed no effect. Those are still told to the person (notDoneLine).
 */
export function onlyFailed(turn: TurnCheck): TurnCheck {
  const undone = turn.undone?.filter((d) => !d.unsure && !d.again);
  return { ...turn, open: turn.open?.failed ? turn.open : undefined, still: undefined, undone: undone?.length ? undone : undefined };
}

/**
 * The one line for an agent that ends its turn with something open, or undefined when all was confirmed. It carries the
 * person's words (`asked`): an agent that starts afresh at each prompt, or was compacted, still knows what it is about.
 * Nothing an app or a page named is in it: it goes to the agent as a prompt.
 */
export function unchecked(turn: TurnCheck, asked: string, exists: (file: string) => boolean, last = ''): string | undefined {
  const { file, open } = turn;
  const named = (target: string) => plainName(target.replace(/^app:/, '')) || 'the app';
  const request = `The request was: “${asked.replace(/\s+/g, ' ').trim().slice(0, 1000)}”`;
  // Whatever it answers, in any language: the host has seen whether it admits it.
  const listed = (deeds: readonly Deed[]): string => {
    const says = [...new Set(deeds.map((d) => sayDeed(mayBeDone(d) ? { ...d, unsure: undefined } : d)))];
    return says.length > 5 ? `${says.slice(0, 5).join('; ')}; and ${says.length - 5} more` : says.join('; ');
  };
  // What sends, pays, deletes or shares and may have been done is not missing: done again, it would be done twice.
  const maybe = (turn.undone ?? []).filter(mayBeDone);
  const it = maybe.length === 1 ? 'it' : 'them';
  const may = maybe.length ? `${maybe.length === 1 ? 'a step' : 'some steps'} may have been done, and nothing FriedLiver saw shows whether: ${listed(maybe)}. Do not do ${it} again. Look once whether ${it === 'it' ? 'it was' : 'they were'} done, and if that cannot be seen, tell the person so.` : '';
  const rest = (turn.undone ?? []).filter((d) => !mayBeDone(d));
  const undone = rest.length ? rest : undefined;
  const missing = undone && `${undone.length === 1 ? 'a step' : 'some steps'} ${undone.every((d) => d.unsure) ? 'showed no effect' : 'failed'}, and nothing later is known to have done the same: ${listed(undone)}`;
  const no = turn.refused?.byPerson ? ` The person said no to a step in ${named(turn.refused.target)}: do not try that one again.` : '';
  /** With another line: what failed is never left out of it. */
  const mailed = turn.sends?.some((s) => s.state === 'asked') ? ' The mail may have gone: do not send it again.' : '';
  const besides = missing ? ` Also, ${missing}. Look whether that is there, and say what is true of it.` : '';
  const also = `${may && ` Also, ${may}`}${besides}`;
  if (turn.refused?.later && last && claimed(last, CLAIMS)) return `FriedLiver checked: ${turn.refused.byPerson ? 'the person said no to' : 'FriedLiver refused'} a step in ${named(turn.refused.target)} once, and other steps there were allowed later. It cannot tell whether one of them did the same. Look, do not do it again, and say of each only what is so.${also}`;
  // What the person refused is never pushed: only an answer that says it was done is put right.
  if (turn.refused && !turn.refused.later && (claimed(last, FINAL) || (!turn.refused.since && claimed(last, /\b(all )?done\b/i)))) return `FriedLiver checked: ${turn.refused.byPerson ? 'the person said no to' : 'FriedLiver refused'} a step in ${named(turn.refused.target)}, so it was not done. Do not try it again. If your answer says that it was done, say what is true.${also}`;
  // A mail that nothing shows to have gone is not said to be sent.
  const send = turn.sends?.findLast((s) => s.state !== 'submitted');
  if (send && last && !UNCONFIRMED.test(last) && (claimed(last, WENT) || /\b(?:gesendet|verschickt|envoyé|enviad[oa]|inviat[oa]|verzonden)\b|भेज दि|送信しました|已发送/i.test(last))) return `FriedLiver checked: ${SEND_WORDS[send.state]}${maybe.some((d) => d.what !== send.what) ? also : besides}`;
  const gone = file && exists(file.replace(/[\\/][^\\/]*$/, '')) && !exists(file) ? `there is no file ${file.replace(/[“”"]|\p{C}/gu, '')}` : undefined;
  if (may) return `FriedLiver checked: ${may}${gone ? ` Also, ${gone}.` : ''}${besides}${no} ${request}`;
  if (open?.grave && !open.failed && !gone) return `FriedLiver checked: your last step in ${named(open.target)} may have been done, and was not looked at. Do not do it again. Look once whether it was done, and if that cannot be seen, tell the person so.${besides}${no} ${request}`;
  // It failed, and the answer speaks of something else.
  if (open?.failed && last && !missing && !claimed(last, CLAIMS)) return undefined;
  // Looked at since, and nothing had changed when it was done: a save is said to have worked by more than that.
  if (!open && turn.still && !file && claimed(last, /\bsaved\b/i)) return `FriedLiver checked: nothing it could see changed in ${named(turn.still)} when it was saved. Look for the file itself, or for what the window says of it, and say only what is so.${also}`;
  const why = gone ?? (open && `your last step in ${named(open.target)} ${open.failed ? 'was not done' : open.seen ? 'had no effect it could see' : 'was not looked at'}`);
  if (missing && (!why || (!gone && !open?.failed))) return `FriedLiver checked: ${missing}. Look now whether what was asked for is there without ${undone.length === 1 ? 'it' : 'them'}, and do what is missing; then say what is true. Do not do again what did work.${mailed}${no} ${request}`;
  return why ? `FriedLiver checked: ${why}. Look now, and put it right if it did not work; then say what is true. Do not do again what did work.${mailed}${also}${no} ${request}` : undefined;
}

/**
 * What FriedLiver tells the person itself when a turn ends, whatever the agent said and in whatever words: which steps they
 * said no to and that were not done after all, which were stopped, and where the last step changed nothing that could be
 * seen. Only what is so whatever came after it: a step that was stopped may have been done later in another way.
 */
export function notDoneLine(turn: TurnCheck): string | undefined {
  const app = (target: string) => plainName(target.replace(/^app:/, '')) || 'an app';
  const name = (key: string) => (!key || key.startsWith('app:') ? `a step in ${app(key)}` : `“${key.length > 120 ? `${key.slice(0, 120)}…` : key}”`);
  const by = (who: 'person' | 'nobody' | 'refused') => {
    const all = [...new Set((turn.notDone ?? []).filter((r) => r.who === who && !r.later).map((r) => name(r.what)))];
    return all.length > 3 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.join(', ');
  };
  const [person, nobody, refused] = [by('person'), by('nobody'), by('refused')];
  const later = [...new Set((turn.notDone ?? []).filter((r) => r.later).map((r) => name(r.what)))].slice(0, 3).join(', ');
  // Whatever the agent was told, did or said since, in any words or language: only the same step done closes it.
  const undone = [...new Set((turn.undone ?? []).filter((d) => !isSoft(d) && !mayBeDone(d)).map(sayDeed))];
  // One line for a mail that nothing shows to have gone, not two; one that failed before it is another matter.
  const maybe = [...new Set((turn.undone ?? []).filter((d) => mayBeDone(d) && (d.again || !turn.sends?.some((s) => s.what === d.what && oneApp(s.app, d.app)))).map((d) => sayDeed({ ...d, unsure: undefined })))];
  const mails = (state: MailSend['state']) => [...new Set((turn.sends ?? []).filter((s) => s.state === state).map((s) => app(s.app)))].join(', ');
  const lines = [
    person && `You said no to ${person}. FriedLiver did not do it.`,
    nobody && `Nobody answered the card for ${nobody}. FriedLiver did not do it.`,
    refused && `FriedLiver stopped ${refused}, because it could not tell what it would do.`,
    later && `${later} was not allowed once, and other steps there were allowed later. Look whether one of them did it.`,
    mails('asked') && `FriedLiver asked ${mails('asked')} to send a mail, and could not confirm that it was submitted. Look for it in Sent.`,
    maybe.length > 0 && `This may have been done, and FriedLiver could not see whether: ${maybe.slice(0, 3).join('; ')}${maybe.length > 3 ? `; and ${maybe.length - 3} more` : ''}. Look before it is done again.`,
    undone.length > 0 && `FriedLiver could not confirm these steps: ${undone.slice(0, 3).join('; ')}${undone.length > 3 ? `; and ${undone.length - 3} more` : ''}.`,
    turn.still && !turn.undone?.some((d) => d.unsure && plainName(d.app) === plainName(turn.still!.replace(/^app:/, ''))) && `FriedLiver saw no change after the last step in ${app(turn.still)}. It may not have worked.`,
  ].filter(Boolean);
  return lines.length ? lines.join(' ') : undefined;
}
