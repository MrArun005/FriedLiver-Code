// What a step is meant to get done, so that one that failed can be told from the ones that worked, and what makes it good.
// How sure that must be goes by what is at stake (the owner, 2026-12-24: targeted, not blanket; of 100 tasks done right 42
// ended with a warning when every step was held to the strictest rule):
//  - what sends, pays, deletes or shares, and what is written in a mail or a message (`grave`): only the very same step,
//    straight after, in a window that reads as it did. Where any of that is not known, it is not the same.
//  - a text: once it is there, written again in whatever pieces, or read in the window (unchecked.ts).
//  - a save: a later save that worked, of the same document as far as that is known.
//  - a button or menu item that says what it does ("Export", "Add contact"), and a stroke: the agent is asked once at the
//    end; the person is not told. Pressed again by any means, it is done.
//  - anything else (a menu, a cell chosen, Escape): the agent is told at once that it failed, and has the window to look at.
// Pure, for bridgeRequests.ts (which asks system.ts what an id was) and the tests.
import type { BrowserCall, SystemCall } from '../bridge/protocol';
import { controlRisk, isDeletion, isFileManager, isMail, isMessaging, namesComposer, sendsByKey, type UiRisk } from './appControlMode';
import { backsOut } from './readText';
import { isBrowserApp, isDangerousApp, parseKeys, type PlanStep } from './system';

export interface Deed {
  /** The app, as the call names it. */
  app: string;
  kind: 'write' | 'press' | 'save' | 'keys' | 'open' | 'draw' | 'shortcut' | 'other';
  /** What makes it this one: the text, the control's name, the keys, the file. */
  what: string;
  /** The window and the control or field it is in; undefined where that is not known, and then nothing is the same. */
  where?: string;
  /** All the window (or the page's form) said and held then, as one mark: who it goes to, which file a dialog asks about. */
  around?: string;
  /** Its words for the agent and the person: never what an app, a page or the text itself says. */
  say: string;
  /** It sends, pays, deletes or shares, or is written in a message. */
  grave?: true;
  /** It was weighed as one that spends. */
  pays?: true;
  /** A button or an item that says what it does, or a stroke: asked of the agent alone. */
  soft?: true;
  /** A save by its button; in a dialog, which may give the document its name. */
  button?: true;
  dialog?: true;
  /** The window's title then, for a text and a save. */
  title?: string;
  /** How many texts had been written when this one failed, and when that was (unchecked.ts). */
  from?: number;
  at?: number;
  /** The field's own name, for a text. */
  field?: string;
  /** The control that takes no text (a list to choose from), as `where` says it: choosing what is called so from that one does the same (unchecked.ts). */
  pick?: string;
  /** The field never says what it holds: it is not known that this text is there, nor that it is not. */
  hidden?: true;
  /** With `hidden`: the file that document is, and how often that had the text when it was first typed. */
  doc?: { file: string; had: number };
  /** Of so many copies typed, the file it was saved to has so many. */
  copies?: { has: number; typed: number };
  /** The same step as the deed before it. */
  joined?: true;
  /** It was sent, and is not known to have worked. */
  unsure?: true;
  /** How often it failed, where doing it once may not be all that was wanted ("Add row"), and that it was done since. */
  times?: number;
  once?: true;
  /** The same was done later, and it is not known whether for the same thing. */
  again?: true;
  /** Something else was sent since: what reads the same by now may be another thing, and nothing makes it good. */
  passed?: true;
}

export interface Control {
  role: string;
  name: string;
  id?: string;
}
/** What the window calls a control, by its id, as the agent last read it. */
export type Named = (id: string) => Control | undefined;
export interface Seen {
  named: Named;
  /** The window's title, and its number where the system gives one; for the built-in browser, the page's address. */
  title?: string;
  window?: string;
  /** What tells this control from others of its name in that window ('' when it is the only one); undefined when that is not known. */
  place?(on: Control): string | undefined;
  /** A mark of all the window says and holds, but for what is in the field written to; undefined when that is not known whole. */
  around?(on?: Control, writes?: boolean): string | undefined;
  /** The app is a page that a browser runs under a name of its own. */
  web?: boolean;
  /** A dialog is what is in front. */
  dialog?: boolean;
  /** What FriedLiver took the step to risk, once it was weighed: more than its name says ("OK" under "Send the mail?"). */
  risk?: UiRisk;
  /** What the window's fields, cells and lines hold, as last read; cut ones are left out. */
  texts?(): readonly { id?: string; role: string; name: string; value?: string; lines?: number }[];
  /** What the step was found to be on, once it was prepared: for a click at a point, and for what has the keyboard. */
  on?: Control;
}

const same = (t: string): string => t.normalize('NFC').replace(/\r\n?/g, '\n').trim();
const appOf = (t: string): string => same(t).toLowerCase();
/** Without the mark of an unsaved change. */
const titled = (t: string): string => same(t.replace(/^\s*[*•●]\s*|\s*[*•●]\s*$/g, ''));

/** A name that came from outside, for a line of FriedLiver's own: letters, digits and little else, and short. */
export const plainName = (t: string): string => t.replace(/[^\p{L}\p{M}\p{N} _+-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

type Where = Pick<Deed, 'where' | 'around'>;
/** The window and what is in it; not known when either is not. */
const at = (seen: Seen, on: Control | undefined, writes = false): Where => {
  const place = on && seen.place?.(on);
  const around = seen.around?.(on, writes);
  return seen.title === undefined || !on || place === undefined || around === undefined ? {} : { where: JSON.stringify([titled(seen.title), seen.window ?? '', on.role, same(on.name), place]), around };
};
const inWindow = (seen: Seen, on?: Control, place = ''): Where => {
  const around = seen.around?.(on);
  return seen.title === undefined || around === undefined ? {} : { where: JSON.stringify([titled(seen.title), seen.window ?? '', place]), around };
};
const deed = (d: Omit<Deed, 'where' | 'around'>, where: Where): Deed => ({ ...d, ...where });

const BROWSER = 'the built-in browser';
const talks = (app: string, on?: Control): boolean => isMessaging(app) || isMail(app) || (!!on && namesComposer(on.name));
/** Where a control that is not known may send, pay or delete; in a sheet or a drawing its number was out of date, and nothing was there. */
const risky = (app: string, web = false): boolean => web || talks(app) || isFileManager(app) || isDangerousApp(app) || isBrowserApp(app) || app === BROWSER;
/** What it is not known to be may be anything. */
const FINAL_NAME = /\b(upload|archive|sign|publish|invite|share|everyone|anyone|submit|post)\b/i;
/** "Replace all" and "Overwrite" can be undone in an editor; where mails, files or pages are, what warns is not looked at closer. */
const final = (name: string, app: string, web = false): boolean => /^(money|send)$/.test(controlRisk(name)) || isDeletion(name) || FINAL_NAME.test(name) || (risky(app, web) && controlRisk(name) !== 'none');
const finalClick = (name: string): boolean => !name || final(name, BROWSER);
/** It was weighed as one that sends, pays or cannot be undone, whatever its name. */
const weighed = (seen: Seen, app: string): boolean => seen.risk === 'money' || seen.risk === 'send' || (seen.risk === 'caution' && risky(app, seen.web));
/** What an editor warns of and can undo; any other button weighed as one that cannot be taken back is held to that. */
const EDITS = /\b(replace|overwrite|clear|cut|sort|reset|revert|discard)\b/i;
/** "OK" and "Yes" where a page, a mail or a list of files asks. */
const AGREES = /^(ok|okay|yes|continue|confirm|allow|accept|agree|proceed|next|done|finish|apply|open|choose|select)$/i;
const titleOf = (seen: Seen): { title?: string } => (seen.title === undefined ? {} : { title: titled(seen.title) });
const grave = (is: boolean): { grave?: true } => (is ? { grave: true } : {});

function ofKeys(app: string, text: string, seen: Seen): Deed[] {
  const k = parseKeys(text);
  const mods = [...new Set(k?.mods ?? [])].sort();
  if (k?.key === 's' && (mods.join() === 'ctrl' || mods.join() === 'cmd')) return [deed({ app, kind: 'save', what: 'save', ...titleOf(seen), say: 'saving' }, inWindow(seen))];
  const what = k ? [...mods, k.key].join('+') : same(text);
  // Return sends a message; Delete, in a list of files or mails, deletes.
  const presses = !!k && (k.key === 'return' || k.key === 'space') && !!seen.on && /button|item|link/.test(seen.on.role) && final(seen.on.name, app, seen.web);
  const is = !k || presses || (weighed(seen, app) && (k.key === 'return' || k.key === 'space' || !!k.mods.length)) || sendsByKey(k, app) || (isMail(app) && sendsByKey(k, 'WhatsApp')) || (k.key === 'return' && talks(app, seen.on)) || (/^(delete|forwarddelete|backspace)$/.test(k.key) && (isFileManager(app) || isMail(app)));
  // A copy that failed leaves the old text to be pasted.
  const copies = !!k && /^[cxv]$/.test(k.key) && /^(ctrl|cmd)$/.test(mods.join());
  return [deed({ app, kind: 'keys', what, ...grave(is), ...(copies && !is ? { soft: true as const } : {}), say: k ? `pressing ${plainName([...mods, k.key].join('+')) || 'a key'}` : 'pressing keys' }, at(seen, seen.on))];
}

function ofPress(app: string, how: string, on: Control | undefined, seen: Seen, say: string): Deed[] {
  const name = same(on?.name ?? '');
  if (how === 'press' && /^save$/i.test(name)) {
    // The only Save there does what Ctrl+S does; one of two saves its own part.
    const place = on && seen.place?.(on);
    return [deed({ app, kind: 'save', what: 'save', button: true, ...(seen.dialog ? { dialog: true } : {}), ...titleOf(seen), say: 'saving' }, place === undefined ? {} : inWindow(seen, undefined, place))];
  }
  const is = weighed(seen, app) || (seen.risk === 'caution' && !EDITS.test(name)) || final(name, app, seen.web) || (risky(app, seen.web) && (!name || AGREES.test(name)));
  const says = /^(button|menu item)$/.test(on?.role ?? '') && !!name && !AGREES.test(name) && !backsOut(name) && !/^(close|back|forward|minimi[sz]e|maximi[sz]e|restore)$/i.test(name);
  return [deed({ app, kind: 'press', what: `${how}: ${name}`, ...grave(is), ...(seen.risk === 'money' ? { pays: true as const } : {}), ...(!is && how === 'press' && says ? { soft: true as const } : {}), say }, at(seen, on))];
}

/** A text, and the Return at its end, which may send it: a deed of its own. */
function ofWrite(app: string, text: string, on: Control | undefined, seen: Seen, typed: boolean): Deed[] {
  const words = same(text);
  const where = at(seen, on, true);
  const field = `${words.length} character${words.length === 1 ? '' : 's'}`;
  return [
    ...(words || !typed ? [deed({ app, kind: 'write' as const, what: words, ...grave(talks(app, on) || ((seen.web || isBrowserApp(app)) && !on?.name)), ...(on?.name ? { field: same(on.name) } : {}), ...titleOf(seen), say: words ? `writing ${field}` : 'clearing a field' }, where)] : []),
    ...(typed && /[\r\n]\s*$/.test(text) ? [deed({ app, kind: 'keys' as const, what: 'return', ...grave(talks(app, on)), say: 'pressing return', ...(words ? { joined: true as const } : {}) }, where)] : []),
  ];
}

function ofStep(app: string, s: PlanStep, seen: Seen): Deed[] {
  if (s.do === 'keys') return ofKeys(app, s.keys, seen);
  if (s.do === 'type') return ofWrite(app, s.text, seen.on, seen, true);
  // Not reached, or not finished: one that was done has become its parts (system.ts).
  if (s.do === 'save_as') return [deed({ app, kind: 'save', what: 'save', button: true, say: 'saving' }, inWindow(seen))];
  if (s.do === 'set_value') return ofWrite(app, s.value, seen.on ?? withId(seen, s.id), seen, false);
  if (s.do === 'click' || s.do === 'double_click' || s.do === 'drag') return deedsOf({ tool: 'system_ui_point', app, action: s.do, x: s.x, y: s.y, ...(s.do === 'drag' ? { toX: s.toX, toY: s.toY } : {}) } as SystemCall, seen).flat();
  if (s.do === 'press' || s.do === 'select') {
    const on = seen.on ?? withId(seen, s.id);
    return ofPress(app, s.do === 'select' && !/item$|button$/.test(on?.role ?? '') ? 'select' : 'press', on, seen, `${s.do === 'press' ? 'a press' : 'choosing'} (#${s.id})`);
  }
  return [];
}
const withId = (seen: Seen, id: string): Control | undefined => {
  const on = seen.named(id);
  return on && { ...on, id };
};

/** The steps of a plan, one after another. Its window and what has the keyboard are known only until something is pressed. */
function ofPlan(app: string, steps: readonly PlanStep[], seen: Seen): Deed[][] {
  if (steps.length === 1) return [ofStep(app, steps[0], seen)];
  const inPlan: Seen = { ...seen, on: undefined, title: undefined, risk: undefined };
  let title = seen.title;
  let focus: Control | undefined;
  /** Something was written: what the window held when it was read is not what it holds now. */
  let written = false;
  return steps.map((s) => {
    const byId = 'id' in s;
    const deeds = ofStep(app, s, { ...inPlan, ...(written ? { around: undefined } : {}), ...(title === undefined ? {} : { title }), ...(!byId && focus ? { on: focus } : {}) });
    if (s.do === 'set_value' || s.do === 'type') written = true;
    // The keyboard goes where it is put, and nowhere for certain by a value set or a press.
    if (s.do === 'focus') focus = withId(seen, s.id);
    else if (s.do === 'set_value') focus = undefined;
    else if (byId || s.do === 'keys' || (s.do === 'type' && /[\r\n]/.test(s.text)) || s.do === 'wait') [title, focus] = [undefined, undefined];
    return deeds;
  });
}

/** A stroke goes on the picture in that window, whatever else is drawn or said there by now. */
const drawn = (seen: Seen): Where => (seen.title === undefined || seen.window === undefined ? inWindow(seen) : { where: JSON.stringify([titled(seen.title), seen.window]) });

/** What a call is meant to get done. */
export function deedsOf(call: SystemCall | BrowserCall, seen: Seen): Deed[] {
  switch (call.tool) {
    case 'system_ui_plan':
      return ofPlan(call.app, call.steps, seen).flat();
    case 'system_ui_act':
      return ofStep(call.app, call.action === 'set_value' ? { do: 'set_value', id: call.id, value: call.value } : { do: call.action, id: call.id }, seen);
    case 'system_ui_keys':
      return ofKeys(call.app, call.keys, seen);
    case 'system_ui_type':
      return ofWrite(call.app, call.text, seen.on, seen, true);
    case 'system_ui_point': {
      if (call.action === 'move') return [];
      const app = 'app' in call ? call.app : '';
      const place = JSON.stringify(Object.entries(call).filter(([k]) => k !== 'effect' && k !== 'app').sort(([a], [b]) => (a < b ? -1 : 1)));
      if (call.action === 'path' || call.action === 'drag') return [deed({ app, kind: 'draw', what: place, soft: true, say: call.action === 'path' ? 'a stroke' : 'a drag' }, call.action === 'path' ? drawn(seen) : inWindow(seen))];
      const say = 'x' in call && 'y' in call ? `a click at (${call.x}, ${call.y})` : 'a click';
      if (call.action === 'scroll') return [deed({ app, kind: 'other', what: place, say: 'a scroll' }, inWindow(seen))];
      const how = call.action === 'click' ? 'press' : call.action;
      // With no name there, only the very same place of the same window is the same.
      return seen.on?.name ? ofPress(app, how, seen.on, seen, say) : [deed({ app, kind: 'press', what: place, ...grave(risky(app, seen.web)), say }, inWindow(seen))];
    }
    case 'system_open':
      // A file's name may be another's but for its case.
      if ('path' in call) return [{ app: '', kind: 'open', what: call.path, where: '', say: 'opening a file' }];
      return [{ app: '', kind: 'open', what: 'url' in call ? call.url : appOf(call.app), where: '', say: 'url' in call ? 'opening a link' : `opening ${plainName(call.app) || 'an app'}` }];
    case 'system_shortcut':
      return [{ app: '', kind: 'shortcut', what: call.name, where: '', say: 'running a shortcut' }];
    case 'system_focus':
      return [{ app: '', kind: 'other', what: JSON.stringify('app' in call ? ['front', appOf(call.app)] : ['front', call.window]), where: '', say: 'bringing a window to the front' }];
    case 'system_window':
      return [deed({ app: call.app, kind: 'other', what: JSON.stringify(call.action), say: 'changing a window' }, inWindow(seen))];
    case 'system_clipboard_write':
      return [{ app: '', kind: 'other', what: `copy: ${call.text}`, where: '', soft: true, say: 'copying to the clipboard' }];
    case 'system_notify':
      return [{ app: '', kind: 'other', what: `notify: ${call.title}\n${call.body}`, where: '', say: 'showing a notification' }];
    case 'system_volume':
      return call.action === 'get' ? [] : [{ app: '', kind: 'other', what: `volume: ${call.action === 'set' ? call.level : call.action}`, where: '', say: 'changing the volume' }];
    case 'browser_open':
      return [{ app: BROWSER, kind: 'open', what: call.url, where: '', say: 'opening a page' }];
    case 'browser_click':
      return [deed({ app: BROWSER, kind: 'press', what: JSON.stringify([call.selector, call.text]), ...grave(weighed(seen, BROWSER) || finalClick(seen.on?.name || call.text || '')), say: 'a click on the page' }, inWindow(seen))];
    case 'browser_type':
      return [deed({ app: BROWSER, kind: 'write', what: same(call.text), field: call.selector, ...grave(!seen.on?.name || namesComposer(seen.on.name)), ...titleOf(seen), say: call.text.trim() ? `writing ${same(call.text).length} characters` : 'clearing a field' }, inWindow(seen, undefined, call.selector))];
    case 'browser_back':
    case 'browser_reload':
      return [deed({ app: BROWSER, kind: 'other', what: call.tool, say: call.tool === 'browser_back' ? 'going back a page' : 'loading the page again' }, inWindow(seen))];
    default:
      return [];
  }
}

/** FriedLiver's own words, before the window's, for a step that was sent and showed nothing (system.ts notConfirmed, savedNote). */
const NOT_SEEN = /^Not confirmed\b|\bFriedLiver could not find “|\bsent \d+ requests?, and nothing on it changed\b|\bbut the page changes by itself\b/;
const SAME_WINDOW = /\bThe window reads the same as before them\b/;
/** What came of it could not be read: not known to have worked, whoever looks after. */
/** A field that says it is empty, whatever is typed in it (system.ts typedBack). */
const HIDDEN = /\bnot read back: the field shows nothing, before the typing or after\b/;
const NOT_READ = /\bnot read back\b(?!: it ends with Return)|\bcould not (?:be )?read\b/;
/** Nobody looked yet: it makes nothing good, and a look tells the agent. */
const NOT_KNOWN = /\bnot read back: it ends with Return\b|\bNobody had read the window before them\b|\bTake a new (?:screenshot|system_screen)\b|\bRead the window again before the next step\b/;
/** A stroke that was seen on the picture (system.ts preparePoint). Of a click or a text it proves less: a clock may have ticked. */
const DREW = /^Drawn, and seen on the picture: /;
export const seenToChange = (own: string): boolean => DREW.test(own);
/**
 * The steps of a plan that showed nothing (system.ts preparePlan): at the very end of what FriedLiver says, or before the
 * first colon. An app can be called anything, and its name stands between.
 */
const STILL = [/^Stopped at step \d+ of \d+ \([^():;]*; steps? (\d+(?:, \d+)*) changed nothing FriedLiver could see\): /, /\. Steps? (\d+(?:, \d+)*) changed nothing FriedLiver could see\.$/];
/** What was typed is not what the field holds (system.ts typedBack, typedWrong): it is not written, whatever else was done. */
const CAME_OUT_WRONG = /\bsome keys did not arrive as sent\b/;
export const cameOutWrong = (text: string): boolean => CAME_OUT_WRONG.test(text.split('\n\n', 1)[0]);

/**
 * Sent, and nothing said against it (a text that came out wrong is told at once): that is a second try that worked, where
 * nothing is sent, paid or deleted. "Read the window again" is what every such answer ends with where no window comes with it.
 */
const sentIsEnough = (d: Deed, own: string): boolean => !d.grave && !(d.kind === 'write' && /\bnot read back\b/.test(own));

/** One letter that went to a window where no field had the keyboard (system.ts typedBack): nothing was to be written. */
const AS_KEY = /^(?:Not confirmed: )?Pressed “(.{1,2})” in [^“”]*: no text field had the keyboard\b/u;
/** Such a key, a letter or a digit: it may switch a tool on a page, but nothing is paid by it. */
export const letterKey = (text: string): boolean => /^[\p{L}\p{N}]$/u.test(AS_KEY.exec(text)?.[1] ?? '');
/** Why a step certainly was not done: it was refused, or stopped before it was sent. After anything else (no answer in time) it may have been. */
const NEVER_RAN = /\bnothing (?:was|is|has been) \w+|\bno keys were sent\b|\bnot there any more\b|\bchanged after\b|\bnot the latest read\b|\bdoes not take this action\b|(?:\bnot|n['’]t) running\b|\bwas not (?:done|approved)\b|\bneeds its own approval\b|\bwere not run\b|\bdid not reach it\b|\bis disabled\b|\bhas no window\b|\bcharacters were typed\b|\bnot all typed\b|\b(?:said no|declined|denied|did not allow|didn['’]t allow)\b|\bNobody answered\b|\bcan['’]t (?:tell|be approved)\b|\bturned off\b|^Step \d+\b/i;
/** It sends, pays, deletes or shares, and it is not known whether it did: never said to be missing, and never to be done again. */
export const mayBeDone = (d: Deed): boolean => !!d.grave && !!d.unsure && d.kind !== 'write';
/** Steps that ended in an error, or that a plan stopped at for one. */
export const afterError = (deeds: readonly Deed[], why: string): Deed[] => (NEVER_RAN.test(why) ? [...deeds] : deeds.map((d) => (d.grave && d.kind !== 'write' ? { ...d, unsure: true as const } : d)));
/** What a step that answered `text` did, and what it did not, or is not known to have. */
export function outcome(call: SystemCall | BrowserCall, text: string, seen: Seen): Outcome {
  const { did, left } = sorted(call, text, seen);
  const own = text.split('\n\n', 1)[0];
  // A plan that stopped at its first step sent nothing; which of the others were is not looked at closer.
  const none = /^Not done\b/.test(own) || (/^Stopped at step 1 of \d+: (?!after “)/.test(own) && !CAME_OUT_WRONG.test(own));
  return { did, left, sent: none && !left.some(mayBeDone) ? [] : [...did, ...left.filter((d) => d.unsure || d.hidden), ...(did.length || left.length ? [] : deedsOf(call, seen))] };
}
export interface Outcome {
  did: Deed[];
  left: Deed[];
  /** What went to the app, also where nothing is known of what came of it. */
  sent: Deed[];
}
function sorted(call: SystemCall | BrowserCall, text: string, seen: Seen): { did: Deed[]; left: Deed[] } {
  // Only what FriedLiver says, never the window's words after it.
  const own = text.split('\n\n', 1)[0];
  const unsure = (d: Deed[]): Deed[] => d.map((o) => ({ ...o, unsure: true }));
  if (call.tool === 'system_ui_type' && AS_KEY.test(own)) return { did: [], left: [] };
  if (call.tool !== 'system_ui_plan') {
    const deeds = deedsOf(call, seen);
    if (/^Not done\b/.test(own)) return { did: [], left: deeds };
    // The Return after a text that came out wrong was pressed all the same.
    if (CAME_OUT_WRONG.test(own)) return { did: [], left: deeds.map((d) => (d.kind === 'write' ? d : { ...d, unsure: true })) };
    if (NOT_SEEN.test(own)) return { did: [], left: unsure(deeds) };
    if (DREW.test(own) && deeds.every((d) => d.kind === 'draw')) return { did: deeds, left: [] };
    // Kept until the text is seen, in the window or in the file it was saved to.
    if (HIDDEN.test(own)) return { did: [], left: deeds.map((d) => (d.kind === 'write' ? { ...d, hidden: true } : { ...d, unsure: true })) };
    if (NOT_READ.test(own)) return { did: [], left: unsure(deeds) };
    return { did: NOT_KNOWN.test(own) ? deeds.filter((d) => sentIsEnough(d, own)) : deeds, left: [] };
  }
  const all = ofPlan(call.app, call.steps, seen);
  if (/^Not done\b/.test(own)) return { did: [], left: all.flat() };
  const stopped = /^Stopped at step (\d+) of \d+[^:]*: (after “|waited )?/.exec(own);
  /** The first step that was not sent. */
  const end = stopped ? Number(stopped[1]) - (stopped[2] === 'after “' ? 0 : 1) : all.length;
  const acted = call.steps.map((s, i) => (i < end && s.do !== 'wait' && s.do !== 'focus' ? i : -1)).filter((i) => i >= 0);
  const still = new Set((STILL[stopped ? 0 : 1].exec(own)?.[1].split(', ') ?? []).map((n) => Number(n) - 1));
  // What was expected of it did not come: it may not have worked.
  if (stopped?.[2] && acted.length) still.add(acted.at(-1)!);
  if (SAME_WINDOW.test(own) && !still.has(acted.at(-1) ?? -1)) acted.forEach((i) => still.add(i));
  const wrong = !stopped && CAME_OUT_WRONG.test(own);
  const did: Deed[] = [];
  const left: Deed[] = [];
  all.forEach((deeds, i) => {
    // The one it stopped at may have been sent all the same.
    if (i >= end) left.push(...(i === end && stopped && !stopped[2] ? afterError(deeds, own.slice(stopped[0].length)) : deeds));
    else if (still.has(i) || (/\bcould not find “/.test(own) && deeds.some((d) => d.kind === 'save'))) left.push(...unsure(deeds));
    else for (const d of deeds) (wrong && d.kind === 'write' ? left : did).push(d);
  });
  if (NOT_READ.test(own) && !stopped) return { did: [], left: [...left, ...unsure(did)] };
  return { did: NOT_KNOWN.test(own) ? did.filter((d) => sentIsEnough(d, own)) : did, left };
}

const ofWindow = (d: Deed): string => (d.where === undefined ? '' : ((JSON.parse(d.where) as string[])[1] ?? ''));
/** Whether `done` does what `failed` was to do. For what is `grave`, where that is not known, it does not. */
export function makesGood(done: Deed, failed: Deed): boolean {
  if (done.kind !== failed.kind) return false;
  if (failed.grave || done.grave) {
    if (appOf(done.app) !== appOf(failed.app)) return false;
    // All that stood there then stands there still, and nothing else ("To = Sam", "Delete “a.pdf”?", what is selected).
    if (failed.where === undefined || failed.where !== done.where || failed.around !== done.around) return false;
    return done.what === failed.what || (failed.kind === 'write' && !!failed.what && `\n${done.what}\n`.includes(`\n${failed.what}\n`));
  }
  if (!oneName(done.app, failed.app)) return false;
  if (failed.kind === 'save') {
    // In a dialog, the document is given its name now. Else it is the same document, and of two parts of a window that each
    // have a Save the same one.
    if (done.dialog) return true;
    if (failed.title !== undefined && done.title !== undefined && failed.title !== done.title) return false;
    if (ofWindow(failed) && ofWindow(done) && ofWindow(failed) !== ofWindow(done)) return false;
    const place = (d: Deed) => (d.button && d.where !== undefined ? ((JSON.parse(d.where) as string[])[2] ?? '') : '');
    return failed.button && done.button ? failed.where === undefined || done.where === undefined || place(failed) === place(done) : !place(failed);
  }
  if (failed.kind === 'press') return done.what.replace(/^\w+: /, '') === failed.what.replace(/^\w+: /, '');
  return failed.kind === 'write' ? isWritten(failed, [done]) : done.what === failed.what;
}

/** "LibreOffice" and "LibreOffice Calc" are one app by two names; Calc and Writer are not. */
const oneName = (a: string, b: string): boolean => {
  const [x, y] = [appOf(a), appOf(b)];
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
};
export const bare = (t: string): string => t.normalize('NFC').replace(/\s+/g, '');
/**
 * Whether these texts, written one after another, are that one: all of it in one or more whole pieces, whatever was pressed
 * between them (Return, Tab), or as whole lines of a longer one. "do not send it" has "send it" in it, and is not it. What
 * was written in a field of another name does not count.
 */
export function isWritten(failed: Deed, done: readonly Deed[]): boolean {
  const all = bare(failed.what);
  if (!all) return done.some((d) => !d.what);
  // In another window, or in another field or cell as far as that is told ("Country" of the other address), it is another text.
  const placed = (d: Deed) => (d.where === undefined ? undefined : (JSON.parse(d.where) as string[])[4]);
  const apart = (d: Deed) => placed(d) !== undefined && placed(failed) !== undefined && placed(d) !== placed(failed);
  const elsewhere = (d: Deed) => (!!d.title && !!failed.title && d.title !== failed.title) || (d.field ?? '') !== (failed.field ?? '') ? !(d.field === undefined || failed.field === undefined) || (!!d.title && !!failed.title && d.title !== failed.title) : !failed.field && d.where !== undefined && failed.where !== undefined && d.where !== failed.where;
  // A few letters or digits, and not known where: another cell may hold the same.
  const short = all.length < 6;
  const texts = done.filter((d) => oneName(d.app, failed.app) && !elsewhere(d) && !apart(d) && !(short && (d.field === undefined || failed.field === undefined) && (d.where === undefined || d.where !== failed.where))).map((d) => d.what);
  if (texts.some((t) => `\n${t}\n`.includes(`\n${failed.what}\n`))) return true;
  const pieces = texts.map(bare);
  return pieces.some((_, i) => {
    let sofar = '';
    for (let j = i; j < pieces.length && sofar.length < all.length; j++) {
      sofar += pieces[j];
      if (!all.startsWith(sofar)) return false;
    }
    return sofar === all;
  });
}
const LABELS = /^(text|static text|label)$/;
const spaced = (t: string): string => t.normalize('NFC').replace(/\s+/g, ' ').trim();
/**
 * Whether the window it was for shows that text: whole, as what that very field holds; or, in a document, each of its lines
 * whole as a line of its own. A part of it, or the same in another window, field or cell, is not it.
 */
export function isShown(failed: Deed, app: string, seen: Seen): boolean {
  if (!oneName(app, failed.app) || seen.title === undefined || failed.title === undefined || titled(seen.title) !== failed.title) return false;
  const all = seen.texts?.() ?? [];
  // A page's label says the field's name beside it, and holds nothing itself.
  const fields = all.filter((n) => same(n.name) === failed.field && !(n.value === undefined && LABELS.test(n.role)));
  const lines = failed.what.split(/\n+/).map(spaced).filter(Boolean);
  if (!lines.length) return false;
  if (failed.field && fields.length === 1 && spaced(fields[0].value ?? '') === spaced(failed.what) && (fields[0].lines ?? 1) === failed.what.split('\n').length) return true;
  const inLines = all.filter((n) => /^(text|paragraph|heading|static text|document text|label)$/.test(n.role)).map((n) => spaced(n.name || n.value || ''));
  return bare(failed.what).length >= 12 && lines.every((l) => inLines.includes(l));
}
/** Whether a save is of the same document as far as that is known. */
export const sameSave = (a: Deed, b: Deed): boolean => a.kind === 'save' && b.kind === 'save' && !a.dialog && oneName(a.app, b.app) && a.title !== undefined && a.title === b.title;
/** Kept till the end, for the agent alone or for the person too. A few letters, not known where, were mostly typed again. */
export const isSoft = (d: Deed): boolean => !d.grave && (!!d.soft || (d.kind === 'write' && (!d.what || (!d.field && bare(d.what).length < 6))));
/** A copy: no window shows it, whether it worked or not. */
export const isCopy = (d: Deed): boolean => d.kind === 'keys' && /^(ctrl|cmd)\+c$/.test(d.what);
/**
 * What a look at its window settles: a stroke, which is on the picture or is not. A button that says what it does may do it
 * outside the window ("Export"), a drag may move a file, and a few letters or a cleared field may still be wrong there.
 */
export const isLookedAt = (d: Deed): boolean => d.kind === 'draw' && d.say === 'a stroke' && !d.grave;
/** Whether a window of that title is of that file: "a.html - Editor", "/w/a.html (changed)"; not "a.html.bak", nor one that only speaks of it. */
export const isTitleOf = (title: string, file: string): boolean =>
  [file, file.split(/[\\/]/).at(-1)!].some((n) => titled(title).startsWith(n) && /^\s*(?:$|[*•●|([]|[-–—]\s)/.test(titled(title).slice(n.length)));
/** How often a file's text has that one, whole: from the start of a line to the end of one. */
export function timesIn(file: string, text: string): number {
  const [all, one] = [file, text].map((t) => t.normalize('NFC').replace(/\r\n?/g, '\n'));
  let n = 0;
  for (let i = all.indexOf(one); one && i >= 0; i = all.indexOf(one, i + one.length)) {
    const [before, after] = [all.slice(all.lastIndexOf('\n', i - 1) + 1, i), all.slice(i + one.length).split('\n', 1)[0]];
    if ((i === 0 || !before.trim()) && !after.trim()) n++;
  }
  return n;
}
/** What is kept until it is made good. What only may have worked is kept where it is grave; else a look tells (unchecked.ts). */
export const isKept = (d: Deed): boolean => !!d.grave || d.kind === 'save' || (!d.unsure && (d.kind === 'write' || !!d.soft));

/** Done once more, it may be there twice: how often it was wanted is not known. */
const ADDS = (d: Deed): boolean => d.kind === 'press' || d.kind === 'keys' || d.kind === 'draw' || d.kind === 'shortcut';

/** Bringing an app to the front changes nothing in it. */
const onlyFront = (d: Deed): boolean => d.kind === 'other' && d.what.startsWith('["front","');
const alike = (d: Deed, f: Deed): boolean => d.kind === f.kind && d.what === f.what && appOf(d.app) === appOf(f.app);

/**
 * `failed` once these were sent, whatever came of them: a second try comes straight after the first. After anything else,
 * in whatever app, "Delete this item?" may be asked of the next one.
 */
export const passedBy = (failed: readonly Deed[], sent: readonly Deed[]): Deed[] =>
  sent.every(onlyFront) ? [...failed] : failed.map((f) => (f.passed || !f.grave || sent.some((d) => alike(d, f)) ? f : { ...f, passed: true as const }));

/** `failed` without what `done` made good; the others are passed by it. */
export function without(failed: readonly Deed[], done: readonly Deed[]): Deed[] {
  let left = [...failed];
  done.forEach((d, i) => {
    if (d.joined && i > 0) return;
    // A text and the Return at its end are one step.
    const step = done[i + 1]?.joined ? [d, done[i + 1]] : [d];
    if (onlyFront(d) && !left.some((f) => makesGood(d, f))) return;
    left = left.flatMap((f): Deed[] => {
      if (!f.grave) return step.some((o) => makesGood(o, f)) ? [] : [f];
      if (f.passed || !step.some((o) => makesGood(o, f))) return [{ ...f, passed: true, ...(step.some((o) => alike(o, f)) ? { again: true } : {}) }];
      return ADDS(f) && (f.times ?? 1) > 1 ? [{ ...f, times: f.times! - 1, once: true }] : [];
    });
  });
  return left;
}

/** `failed` with what failed now: the very same one again is one, and how often is kept. */
export function withFailed(failed: readonly Deed[], now: readonly Deed[]): Deed[] {
  let all = [...failed];
  for (const d of now) {
    // It was sent, whatever came of it: the ones before it have been passed.
    if (d.unsure) all = all.map((f) => (alike(d, f) || !f.grave ? f : { ...f, passed: true as const }));
    const i = all.findIndex((f) => f.kind === d.kind && f.app === d.app && f.what === d.what && f.where === d.where && f.pick === d.pick && (!d.hidden || (f.title === d.title && f.doc?.file === d.doc?.file)) && f.say === d.say && (f.where === undefined || makesGood(d, f)));
    if (i < 0) all.push(d);
    else {
      const was = all[i];
      if (d.doc && was.doc) d.doc.had = Math.min(d.doc.had, was.doc.had);
      all[i] = { ...(was.unsure && d.unsure ? was : { ...d, ...(was.once ? { once: true as const } : {}), ...(was.passed ? { passed: true as const } : {}) }), times: (was.times ?? 1) + 1 };
      if (!(was.unsure && d.unsure)) delete all[i].unsure;
    }
  }
  return all;
}

/** One of them in FriedLiver's words, for the agent and the person. */
export const sayDeed = (d: Deed): string => {
  const app = plainName(d.app);
  const more = [d.unsure && 'may not have worked', d.again && 'the same was done later, maybe for something else', d.copies && (d.copies.typed > 1 ? `the file has ${d.copies.has} of the ${d.copies.typed} copies typed` : 'the file it was saved to does not have it'), d.grave && ((d.times ?? 1) > 1 || d.once) ? `${d.times ?? 1} ${d.once ? 'more failed, and it was done since' : 'times'}` : ''].filter(Boolean).join('; ');
  return `${d.say}${app ? ` in ${app}` : ''}${more ? ` (${more})` : ''}`;
};
