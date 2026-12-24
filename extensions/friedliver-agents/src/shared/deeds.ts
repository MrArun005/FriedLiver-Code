// What a step in an app is meant to get done, so that one that failed can be told from the ones that worked: which text is
// written, which control is pressed, what is saved, opened or drawn. A failed step is made good only by a later one that
// does the same (made by any means: a button by its id or by a click, a text typed or set). That some other step worked
// says nothing of it (the owner, 2026-12-24: zero false "done"). What only moves, looks or goes somewhere gets nothing
// done and is not kept. Pure, for bridgeRequests.ts (which asks system.ts what an id was) and the tests.
import type { SystemCall } from '../bridge/protocol';
import { isVagueControl } from './appControlMode';
import { backsOut } from './readText';
import { parseKeys, type PlanStep } from './system';

export interface Deed {
  /** The app, as the call names it. */
  app: string;
  kind: 'write' | 'press' | 'save' | 'keys' | 'open' | 'draw' | 'shortcut';
  /** What makes it this one: the text, the control's name, the keys, the file. */
  what: string;
  /** The field or control it is in, where that is known and says something. */
  in?: string;
  /** The window it was in, for what means another thing in another one ("OK", Return). */
  window?: string;
  /** For the agent, in words that are its own or FriedLiver's: never what an app or a page calls something. */
  say: string;
}

/** What the window calls a control, by its id, as the agent last read it. */
export type Named = (id: string) => { role: string; name: string } | undefined;
export interface Seen {
  named: Named;
  title?: string;
  /** What the step was found to be on, once it was prepared: for a click at a point, and for what has the keyboard. */
  on?: { role: string; name: string };
}

const flat = (t: string): string => t.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const title = (t: string | undefined): string => flat((t ?? '').replace(/^[*•●]\s*|\s*[*•●]$/g, ''));
const short = (t: string): string => (t.length > 60 ? `${t.slice(0, 60)}…` : t).replace(/\s+/g, ' ');

/** Shows, or goes somewhere, when it is pressed: what is done there is a step of its own. */
const SHOWS = /^(menu|menu bar|menu button|tab|tabs|popup|window|cell|row|list|list box|outline|tree item|disclosure|heading|text|text field|text area|search field|document|entry|editor|combo box|scroll ?bar|toolbar|group|web page|web area|dialog|sheet)$/;
/** Keys that move, look or let go. Return, Delete and everything else that an app may act on is kept. */
const MOVES = /^(up|down|left|right|home|end|pageup|pagedown|tab|escape)$/;
/** With Ctrl or ⌘: select all, find, zoom, the address bar, a menu's own search. */
const LOOKS = /^[afgl0=+-]$/;

function ofKeys(app: string, text: string, seen: Seen): Deed[] {
  const k = parseKeys(text);
  const mods = k?.mods.map((m) => (m === 'cmd' ? 'ctrl' : m)) ?? [];
  if (k && (MOVES.test(k.key) || (LOOKS.test(k.key) && mods.join() === 'ctrl'))) return [];
  if (k?.key === 's' && mods.join() === 'ctrl') return [{ app, kind: 'save', what: 'save', say: 'saving' }];
  const what = k ? [...new Set(mods), k.key].sort().join('+') : flat(text);
  return [{ app, kind: 'keys', what, window: title(seen.title), ...(seen.on?.name ? { in: flat(seen.on.name) } : {}), say: `pressing ${short(text)}` }];
}

function ofPress(app: string, key: string, on: { role: string; name: string } | undefined, seen: Seen, say: string): Deed[] {
  if (on && (SHOWS.test(on.role) || backsOut(on.name))) return [];
  const name = flat(on?.name ?? '');
  if (/^save$/.test(name)) return [{ app, kind: 'save', what: 'save', say: 'saving' }];
  // With no name, only the very same id or place in the same window is the same.
  return [{ app, kind: 'press', what: name || key, ...(!name || isVagueControl(name) ? { window: title(seen.title) } : {}), say }];
}

const ofWrite = (app: string, text: string, field: string | undefined, seen: Seen): Deed[] => {
  const what = flat(text);
  return what ? [{ app, kind: 'write', what, ...(field && flat(field) ? { in: flat(field) } : { window: title(seen.title) }), say: `writing “${short(text.trim())}”` }] : [];
};

function ofStep(app: string, s: PlanStep, seen: Seen): Deed[] {
  if (s.do === 'keys') return ofKeys(app, s.keys, seen);
  if (s.do === 'type') return ofWrite(app, s.text, seen.on?.name, seen);
  if (s.do === 'set_value') return ofWrite(app, s.value, seen.named(s.id)?.name, seen);
  if (s.do === 'press' || (s.do === 'select' && /item$|button$/.test(seen.named(s.id)?.role ?? ''))) return ofPress(app, `#${s.id}`, seen.named(s.id), seen, `a press (#${s.id})`);
  return [];
}

/** What a call is meant to get done; of a plan, its steps from the `from`-th on, up to `to`. */
export function deedsOf(call: SystemCall, seen: Seen, from = 0, to = Infinity): Deed[] {
  switch (call.tool) {
    case 'system_ui_plan':
      // What has the keyboard, and which window it is, is not known for the steps to come.
      return call.steps.slice(from, to).flatMap((s) => ofStep(call.app, s, { named: seen.named, ...(call.steps.length === 1 ? { title: seen.title } : {}) }));
    case 'system_ui_act':
      if (call.action === 'focus') return [];
      if (call.action === 'set_value') return ofWrite(call.app, call.value, (seen.on ?? seen.named(call.id))?.name, seen);
      return ofStep(call.app, { do: call.action, id: call.id }, seen.on ? { ...seen, named: () => seen.on } : seen);
    case 'system_ui_keys':
      return ofKeys(call.app, call.keys, seen);
    case 'system_ui_type':
      return ofWrite(call.app, call.text, seen.on?.name, seen);
    case 'system_ui_point': {
      if (!('app' in call) || call.action === 'move' || call.action === 'scroll') return [];
      const place = JSON.stringify(Object.entries(call).filter(([k]) => k !== 'effect').sort(([a], [b]) => (a < b ? -1 : 1)));
      if (call.action === 'path' || call.action === 'drag') return [{ app: call.app, kind: 'draw', what: place, ...(call.action === 'drag' ? { window: title(seen.title), ...(seen.on?.name ? { in: flat(seen.on.name) } : {}) } : {}), say: call.action === 'path' ? 'a stroke' : 'a drag' }];
      // A right click opens a menu; what is chosen there is a step of its own.
      return call.action === 'right_click' ? [] : ofPress(call.app, place, seen.on, seen, `a click at (${call.x}, ${call.y})`);
    }
    case 'system_open': {
      const what = 'path' in call ? call.path : 'url' in call ? call.url : call.app;
      return [{ app: '', kind: 'open', what: flat(what), say: `opening ${short(what)}` }];
    }
    case 'system_shortcut':
      return [{ app: '', kind: 'shortcut', what: flat(call.name), say: `the shortcut “${short(call.name)}”` }];
    default:
      return [];
  }
}

/** "LibreOffice" and "LibreOffice Calc" name one app; "Files" and "Mail" do not. */
const sameApp = (a: string, b: string): boolean => {
  const [x, y] = [flat(a), flat(b)];
  return x === y || (!!x && !!y && (x.startsWith(`${y} `) || y.startsWith(`${x} `)));
};

/** Whether `done` does what `failed` was to do. Where that is not known, it does not. */
export function makesGood(done: Deed, failed: Deed): boolean {
  if (done.kind !== failed.kind || !sameApp(done.app, failed.app)) return false;
  if (failed.kind === 'write') {
    // The same words, or more with them in it; in the same field. Where one of the two does not say which, only words that
    // are not likely to be written twice ("10" may be another cell's).
    if (done.in && failed.in ? done.in !== failed.in : failed.what.length < 6 && !(done.in === failed.in && done.window === failed.window)) return false;
    return done.what === failed.what || (failed.what.length >= 6 && ` ${done.what} `.includes(` ${failed.what} `));
  }
  if (failed.window !== undefined && failed.window !== done.window) return false;
  if (failed.in !== done.in) return false;
  return done.what === failed.what;
}

/** `failed` without what `done` made good; each deed that is done makes good one of a kind. */
export function without(failed: readonly Deed[], done: readonly Deed[]): Deed[] {
  let left = [...failed];
  for (const d of done) left = left.filter((f) => !makesGood(d, f));
  return left;
}
