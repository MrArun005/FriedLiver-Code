// The same thing done twice in one request, without meaning to. A page gone back to still lists what was removed and shows
// the old number, so "Remove Old gym" and "Update basket" were pressed again (chores, 2026-12-31); and in a drawing each
// "0,0" and Return drew one more circle. Pure: from the calls and what came back; a page's words are only compared.
import type { SystemCall } from '../bridge/protocol';

/** Sheets, letters and code, where the same words with a Return may well be wanted again. */
const WRITES = /office|\b(calc|writer|impress|excel|numbers|gnumeric|sheets?|word|docs|pages|notes?|notepad|text ?edit(or)?|mousepad|gedit|kate|geany|code|terminal|xterm|konsole|console|octave)\b/i;

/** What one request has done: kept by its turn (bridgeRequests.ts). */
export interface Repeats {
  /** The page each app shows, as last told. */
  at: Map<string, string>;
  /** What was filled in on it since it came up: control to value. */
  filled: Map<string, Map<string, string>>;
  /** Presses that led to another page, by page, control and what was filled in; true once it was said. */
  handed: Map<string, boolean>;
  /** How often the same words went in with Return, by app. */
  entered: Map<string, Map<string, number>>;
}
export const newRepeats = (): Repeats => ({ at: new Map(), filled: new Map(), handed: new Map(), entered: new Map() });

export const TWICE =
  'Not done: you already pressed this very button here, with the same things filled in, and it went through (it led to its next page). A page you go back to can still show how it was before. Do not repeat it to check: say what you did. Only if the user asked for it more than once, press it again.';

/** The page's address as a window's text tells it: the newest, not what it was. */
const ADDRESS = /text field "[^"\n]*\baddress\b[^"\n]*" = "([^"\n]+)"/gi;
const addressIn = (text: string): string | undefined => [...text.matchAll(ADDRESS)].filter((m) => !/\(was $/.test(text.slice(0, m.index).slice(-5))).at(-1)?.[1];
const appOf = (call: SystemCall): string => ('app' in call && typeof call.app === 'string' ? call.app.toLowerCase() : '');

/** What a call presses last and fills in on the way; undefined where it presses nothing that hands something in. */
function step(call: SystemCall): { press?: string; fills: [string, string][]; types?: string } {
  if (call.tool === 'system_ui_act') {
    if (call.action === 'set_value') return { fills: [[call.id, call.value]] };
    return call.action === 'press' && call.effect !== 'read_only' ? { press: call.id, fills: [] } : { fills: [] };
  }
  if (call.tool === 'system_ui_type') return { fills: [['keyboard', call.text]], types: call.text };
  if (call.tool !== 'system_ui_plan') return { fills: [] };
  const fills: [string, string][] = [];
  let press: string | undefined;
  for (const s of call.steps) {
    if (s.do === 'set_value' && s.id) fills.push([s.id, s.value]);
    else if (s.do === 'type') fills.push(['keyboard', s.text]);
    // More than one thing handed in: a form filled several times, which its own steps tell apart.
    else if (s.do === 'press' && s.id && s.effect !== 'read_only') press = press === undefined ? s.id : `${press}+${s.id}`;
  }
  return { ...(press !== undefined ? { press } : {}), fills };
}

const keyOf = (r: Repeats, app: string, s: ReturnType<typeof step>): string | undefined => {
  const at = r.at.get(app);
  if (!at || !s.press) return undefined;
  const all = new Map([...(r.filled.get(app) ?? []), ...s.fills]);
  return JSON.stringify([app, at, s.press, [...all].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]);
};

/** Whether this would hand in again what already went through from the same page. Said once: pressed again after that, it goes. */
export function again(r: Repeats, call: SystemCall): boolean {
  const key = keyOf(r, appOf(call), step(call));
  if (key === undefined || r.handed.get(key) !== false) return false;
  r.handed.set(key, true);
  return true;
}

/** Notes what a call did, by what came back. */
export function did(r: Repeats, call: SystemCall, text: string): void {
  const app = appOf(call);
  if (!app) return;
  const s = step(call);
  const now = addressIn(text);
  const was = r.at.get(app);
  const key = keyOf(r, app, s);
  if (/^Done\b/.test(text) && key !== undefined && now !== undefined && now !== was && !r.handed.has(key)) r.handed.set(key, false);
  if (now !== undefined && now !== was) {
    r.at.set(app, now);
    r.filled.delete(app);
  } else if (s.fills.length) {
    const f = r.filled.get(app) ?? new Map<string, string>();
    for (const [id, v] of s.fills) f.set(id, v);
    r.filled.set(app, f);
  }
  const line = s.types && /[\r\n]$/.test(s.types) ? s.types.trim() : undefined;
  if (line && !WRITES.test(app)) {
    const e = r.entered.get(app) ?? new Map<string, number>();
    e.set(line, (e.get(line) ?? 0) + 1);
    r.entered.set(app, e);
  }
}

/** When something is saved: what went in more than once on the way, for each may have added something. Said once. */
export function extras(r: Repeats, call: SystemCall, text: string): string {
  if (!/\bSaved as\b/.test(text.slice(0, 600))) return '';
  const app = appOf(call);
  const more = [...(r.entered.get(app) ?? [])].filter(([, n]) => n > 1);
  if (!more.length) return '';
  r.entered.delete(app);
  return ` Before you say it is done: ${more.map(([w, n]) => `“${w.slice(0, 40)}” was entered ${n} times`).join(', ')}, and each time may have added something of its own. Look at what is there, take away what is there twice, save again.`;
}
