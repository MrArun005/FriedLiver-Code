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

/**
 * A change of how agents work, said in a few words ("use auto mode", "do it in front", "in the background", "I just
 * want to see it on the screen"), applied by the editor with no model (extension.ts applyVoiceMode):
 * - appControl: Do it ("auto mode") or Careful. Asking less is never done on words alone: it waits for a click.
 * - whileIWork: in front (pause) or in the background.
 * - showMeHow: Show me how on (it shows each step, the person does it) or off ("you do it", "stop showing me").
 * "Do it" alone is not one: it is how a request ends ("Hey Jarvis, do it"), and "just" is dropped as polite.
 */
export type ModeChange =
  | { kind: 'appControl'; to: 'doit' | 'careful' }
  | { kind: 'whileIWork'; to: 'pause' | 'background' }
  | { kind: 'showMeHow'; on: boolean }
  /** Hands-free (friedliver.system.handsFree): one Allow, then what is said is done without a card at each step. */
  | { kind: 'handsFree' };

/** Whether a change lets agents do more without asking: that one waits for the person's click, never their voice. */
export const asksLess = (change: ModeChange): boolean => (change.kind === 'appControl' && change.to === 'doit') || change.kind === 'handsFree';

const DOING = '(?:(?:do|run|work on|carry on with) (?:it|this|that|them)|work|carry on|keep going)';

/** The mode change these words are, or null for anything else ("do it in front of the file" is a request). */
export function matchModeChange(text: string): ModeChange | null {
  const said = (POLITE.exec(words(text))?.[1] ?? '').trim().replace(/^(?:i want you to|i'd like you to|you can|you should) /, '');
  if (!said || said.split(' ').length > 9) return null;
  if (/^(?:(?:use|switch to|go to|turn on|go into|put it in|change to) )?(?:the )?(?:auto|automatic|full auto|do it) mode$|^go auto$/.test(said)) return { kind: 'appControl', to: 'doit' };
  // "Allow always", "stop asking me": the owner (2026-12-18) wanted one Allow for everything said, not one per step.
  if (/^(?:(?:use|switch to|go to|turn on|go|go into|put it in|change to) )?hands[ -]?free(?: mode)?$|^(?:just )?(?:always allow|allow always|allow (?:it )?(?:all|everything)(?: always)?)$|^(?:stop|no more) asking(?: me)?(?: (?:every|each) (?:time|step))?$|^(?:don't|do not) ask (?:me )?(?:again|every time|each time|at (?:every|each) step)$/.test(said)) return { kind: 'handsFree' };
  if (/^(?:be careful|(?:(?:use|switch to|go to|turn on|go into|back to|change to) )?(?:the )?careful mode|ask (?:me )?(?:first|before (?:each|every) step|before you do anything))$/.test(said)) return { kind: 'appControl', to: 'careful' };
  if (new RegExp(`^(?:${DOING} )?in (?:the )?(?:front|foreground)(?: of me)?$|^(?:${DOING} )?in front of me$|^(?:use|take) the screen$`).test(said)) return { kind: 'whileIWork', to: 'pause' };
  if (new RegExp(`^(?:${DOING} )?in the background$|^background(?: mode)?$`).test(said)) return { kind: 'whileIWork', to: 'background' };
  if (/^(?:i (?:just )?want to see (?:it|how)(?: on (?:the|my) screen)?|(?:just )?show me(?: how| on (?:the|my) screen)?|show me how(?: to do it)?|teach me(?: how)?|(?:turn on |use )?(?:show me how|teach) mode)$/.test(said)) return { kind: 'showMeHow', on: true };
  if (/^(?:stop showing me|you do it|do it (?:yourself|for me)|stop teaching(?: me)?|(?:turn off |no more )?(?:show me how|teach) mode(?: off)?)$/.test(said)) return { kind: 'showMeHow', on: false };
  return null;
}

/** The person said no, or nobody answered: not a reason to hand the words to an agent instead. */
export const refused = (message: string): boolean => /^(?:The user did not allow|Nobody answered)/.test(message);
