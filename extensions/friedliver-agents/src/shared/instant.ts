// Instant voice commands: a few short things said after the wake word that need no model at all, matched before
// anything goes to an agent: "scroll down", "scroll up a little", "next tab", "previous tab", "open Notepad", "again",
// "a little more". Each becomes one system_* call, run through the same approvals as an agent's (host/voiceRun.ts →
// AgentCore.bridgeCall), in the app that was in front when the person spoke (the Companion says which). Anything else,
// or a command that cannot be done (no app in front, the app isn't installed), goes to the agent as before.
// ("Stop" is voice.ts's own and stops the agent.)
import type { SystemCall } from '../bridge/protocol';

export type Instant =
  | { kind: 'scroll'; dir: 'up' | 'down'; little: boolean }
  | { kind: 'tab'; dir: 'next' | 'previous' }
  | { kind: 'open'; app: string }
  | { kind: 'again' }
  | { kind: 'more'; little: boolean };

const words = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Said around a command without changing it. */
const POLITE = /^(?:(?:ok(?:ay)?|now|please|and|then|just|can you|could you)\s+)*(.*?)(?:\s+(?:please|now|thanks|thank you))*$/;
/** "open the settings", "open it", "open a new file": requests for the agent, not an app's name. */
const NOT_APPS = new Set(['the', 'a', 'an', 'my', 'it', 'this', 'that', 'these', 'those', 'new', 'file', 'files', 'folder', 'tab', 'window', 'settings', 'up', 'some', 'all', 'and']);

/** The command these words are, or null for anything else. */
export function matchInstant(text: string): Instant | null {
  const said = (POLITE.exec(words(text))?.[1] ?? '').trim();
  if (!said || said.split(' ').length > 6) return null;
  let m = /^(?:scroll|page|go) (down|up)(?: (?:a (?:little|bit)|a little bit|slightly))?$/.exec(said);
  if (m) return { kind: 'scroll', dir: m[1] as 'up' | 'down', little: / (?:little|bit)$|slightly$/.test(said) };
  m = /^(?:go to |switch to )?(?:the )?(next|previous|prev|last) tab$/.exec(said);
  if (m) return { kind: 'tab', dir: m[1] === 'next' ? 'next' : 'previous' };
  if (/^(?:again|do (?:it|that) again|one more time|same again|repeat(?: that)?)$/.test(said)) return { kind: 'again' };
  m = /^(?:(a little|a bit|a little bit|a lot|much|some) )?more$/.exec(said);
  if (m) return { kind: 'more', little: !!m[1] && /little|bit/.test(m[1]) };
  m = /^(?:open|launch|start) ([\p{L}\p{N}' ]{2,30})$/u.exec(said);
  if (m) {
    const app = m[1].trim();
    const first = app.split(' ')[0];
    if (!NOT_APPS.has(first) && app.split(' ').length <= 3 && !/ (?:in|on|with|and|to|for|from) /.test(` ${app} `)) return { kind: 'open', app: (POLITE.exec(app)?.[1] ?? app).replace(/\b\p{L}/gu, (c) => c.toUpperCase()) };
  }
  return null;
}

/**
 * The system_* call for a command in the app in front (`front`: its process name on Windows, its name on the Mac).
 * `last` is the previous instant command, for "again" and "a little more". Undefined when it cannot be done here.
 */
export function instantCall(cmd: Instant, front: string | undefined, last?: Instant): { call: SystemCall; did: Instant } | undefined {
  if (cmd.kind === 'again') return last && last.kind !== 'again' && last.kind !== 'more' ? instantCall(last, front) : undefined;
  if (cmd.kind === 'more') return last?.kind === 'scroll' ? instantCall({ ...last, little: cmd.little }, front) : undefined;
  if (cmd.kind === 'open') return { call: { tool: 'system_open', app: cmd.app }, did: cmd };
  if (!front) return undefined;
  if (cmd.kind === 'scroll') return { call: { tool: 'system_ui_keys', app: front, keys: cmd.little ? cmd.dir : cmd.dir === 'down' ? 'pagedown' : 'pageup' }, did: cmd };
  return { call: { tool: 'system_ui_keys', app: front, keys: cmd.dir === 'next' ? 'ctrl+tab' : 'ctrl+shift+tab' }, did: cmd };
}

/** The person said no, or nobody answered: not a reason to hand the words to an agent instead. */
export const refused = (message: string): boolean => /^(?:The user did not allow|Nobody answered)/.test(message);
