// What Maya does in FriedLiver itself, with no model and no step in an app: "use Claude", "agent settings", "code view".
// Matched before the instant commands (instant.ts) and before anything goes to an agent, by voice and in Maya's own
// box alike (host/voiceRun.ts, host/mayaSession.ts); the editor does it (extension.ts runOwn). It only shows, moves and
// chooses: nothing here approves, accepts, rejects or pays, and what clears or removes something asks on screen first.
//
// Most of these words mean something in other apps too ("settings", "full screen", "zoom in"), so they are FriedLiver's
// only when FriedLiver is in front or named ("open settings in FriedLiver"). ALWAYS holds the few that can be nobody else's.
import type { SettingsSection } from './accounts';
import { matchOwnAccount, matchOwnSetting, type OwnSetting } from './ownSettings';

/** The agents Maya can work with (friedliver.voice.agent). */
export type OwnAgent = 'claude' | 'codex' | 'gemini' | 'antigravity';

export type OwnShow = 'home' | 'tasks' | 'images' | 'search' | 'waiting' | 'agentView' | 'codeView' | 'sidebar' | 'fullScreen' | 'terminal' | 'browser' | 'updates' | 'zoomIn' | 'zoomOut' | 'zoomReset';

export type Own =
  /** `rest`: the request it was said with ("use Claude to open YouTube"), which goes on to that agent. */
  | { do: 'agent'; agent: OwnAgent; rest?: string }
  | { do: 'settings'; section: SettingsSection }
  | { do: 'theme'; to: 'dark' | 'light' }
  | { do: 'show'; what: OwnShow }
  | { do: 'stopAgents' }
  | { do: 'archive' }
  /** What Maya keeps of how things are done (shared/learned.ts). */
  | { do: 'learned'; what: 'show' | 'forget' }
  | OwnSetting;

/** What is said once it is done, and what is left of it for Maya to do on screen (a sign-in page in the browser). */
export interface OwnDone {
  said: string;
  then?: string;
}

const AGENTS: Record<string, OwnAgent> = { claude: 'claude', 'claude code': 'claude', codex: 'codex', chatgpt: 'codex', 'chat gpt': 'codex', gemini: 'gemini', antigravity: 'antigravity' };
export const OWN_AGENT_NAMES: Record<OwnAgent, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity' };
const NAME = '(claude code|claude|codex|chat ?gpt|gemini|antigravity)';
const POLITE_START = '(?:(?:hey|hi|ok(?:ay)?|no|now|please|just|maya|can you|could you|i want you to|you should|i said|i told you to)[, ]+)*';
const FOR_GOOD = '(?: (?:instead(?: of [a-z ]{2,20})?|not [a-z ]{2,20}|from now on|always|for (?:this|that|everything|all(?: of (?:it|this))?)|only|please|now|as (?:the|your) (?:agent|model|brain)))*';
const USE = `(?:always )?(?:use|switch(?: back)?(?: over)? to|change(?: back)?(?: over)? to|go (?:with|back to)|work with|stick (?:with|to)|move to)`;
const AGENT_ONLY = new RegExp(`^${POLITE_START}${USE} ${NAME}${FOR_GOOD}[.!?]*$`, 'i');
const AGENT_THEN = new RegExp(`^${POLITE_START}use ${NAME}(?: (?:to|and)|,(?: and)?) (.{3,})$`, 'is');
const THEN_AGENT = new RegExp(`^(.{3,}?),? (?:using|and use) ${NAME}[.!?]*$`, 'is');
const agentOf = (name: string): OwnAgent => AGENTS[name.toLowerCase()];

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const POLITE = /^(?:(?:hey|ok(?:ay)?|now|please|just|maya|can you|could you) )*(.*?)(?: (?:please|now|for me|thanks|thank you))*$/;
const SHOW = "(?:(?:open|show(?: me)?|go(?: back)? to|take me(?: back)? to|bring up|switch(?: back)? to|back to) )?(?:the |my |your )?";
const all = (re: string) => new RegExp(`^${re}$`);

const ALWAYS: [RegExp, Own][] = [
  [all(`${SHOW}(?:agents?|accounts?) settings`), { do: 'settings', section: 'agents' }],
  [all(`${SHOW}maya(?:'s)? settings`), { do: 'settings', section: 'maya' }],
  [all(`${SHOW}app control settings`), { do: 'settings', section: 'computer' }],
  [all(`${SHOW}agent view`), { do: 'show', what: 'agentView' }],
  [all(`${SHOW}code view`), { do: 'show', what: 'codeView' }],
  [all('stop all (?:the |my )?agents'), { do: 'stopAgents' }],
  [all("(?:show(?: me)?|open|tell me) what (?:you|maya)(?:'ve| have| has)? learne?[dt]|what (?:have you|did you) learne?[dt]?"), { do: 'learned', what: 'show' }],
  [all("(?:forget|clear|delete) (?:everything |all )?(?:what )?(?:you|maya)(?:'ve| have| has)? learne?[dt]"), { do: 'learned', what: 'forget' }],
];

const HERE: [RegExp, Own][] = [
  [all(`${SHOW}settings(?: page)?`), { do: 'settings', section: 'general' }],
  [all(`${SHOW}general settings`), { do: 'settings', section: 'general' }],
  [all(`${SHOW}(?:project )?rules`), { do: 'settings', section: 'rules' }],
  [all(`${SHOW}history`), { do: 'settings', section: 'history' }],
  [all('(?:(?:use|switch to|turn on|go to|change to|make it) )?(?:the )?dark(?: (?:mode|theme))?'), { do: 'theme', to: 'dark' }],
  [all('(?:(?:use|switch to|turn on|go to|change to|make it) )?(?:the )?light(?: (?:mode|theme))?'), { do: 'theme', to: 'light' }],
  [all(`${SHOW}(?:start(?:ing)?|home|welcome|first|main)(?: (?:screen|page))?`), { do: 'show', what: 'home' }],
  [all('(?:(?:start|open|make|create|begin) )?(?:a |the )?new task'), { do: 'show', what: 'home' }],
  [all(`${SHOW}(?:all )?(?:tasks|chats)`), { do: 'show', what: 'tasks' }],
  [all(`${SHOW}(?:images|pictures)`), { do: 'show', what: 'images' }],
  [all(`${SHOW}search`), { do: 'show', what: 'search' }],
  [all(`${SHOW}(?:what(?:'s| is) waiting(?: for me)?|what needs me)`), { do: 'show', what: 'waiting' }],
  [all(`${SHOW}(?:code|files|editor)`), { do: 'show', what: 'codeView' }],
  [all('(?:open|show|hide|close|toggle) (?:the )?side ?bar'), { do: 'show', what: 'sidebar' }],
  [all('(?:(?:go|enter|make it|toggle|exit|leave|close) )?(?:the )?full ?screen(?: mode)?'), { do: 'show', what: 'fullScreen' }],
  [all(`${SHOW}(?:new )?terminal`), { do: 'show', what: 'terminal' }],
  [all(`${SHOW}browser`), { do: 'show', what: 'browser' }],
  [all('(?:check for|look for|any) updates'), { do: 'show', what: 'updates' }],
  [all('zoom in|(?:make (?:it|everything|the text) )?bigger'), { do: 'show', what: 'zoomIn' }],
  [all('zoom out|(?:make (?:it|everything|the text) )?smaller'), { do: 'show', what: 'zoomOut' }],
  [all('reset (?:the )?zoom'), { do: 'show', what: 'zoomReset' }],
  [all('archive (?:this|the)(?: (?:chat|task))?'), { do: 'archive' }],
];

/** FriedLiver by its name, as macOS or Windows says it, or as speech recognition writes it. */
const NAMED = /\b(?:(?:in|on|of|for) )?(?:the )?fried ?liver(?:'s)?\b/;
export const isFriedLiver = (app: string | undefined): boolean => !!app && /^fried ?liver\b/i.test(app.trim());

/** What these words ask of FriedLiver itself, or null. `front`: the app in front when they were said. */
export function matchOwn(text: string, front?: string): Own | null {
  const said = text.trim();
  if (!said || said.length > 600) return null;
  const only = AGENT_ONLY.exec(said);
  if (only) return { do: 'agent', agent: agentOf(only[1]) };
  const then = AGENT_THEN.exec(said);
  if (then) return { do: 'agent', agent: agentOf(then[1]), rest: then[2].trim() };
  const after = THEN_AGENT.exec(said);
  // "Make an app using Gemini" says what the app is made with, not who makes it.
  if (after && !/\b(?:make|build|write|create|code|develop|design)\b/i.test(after[1])) return { do: 'agent', agent: agentOf(after[2]), rest: after[1].trim() };
  if (said.length > 80) return null;
  const plain = words(said);
  const named = NAMED.test(plain);
  const ask = (POLITE.exec(plain.replace(NAMED, ' ').replace(/\s+/g, ' ').trim())?.[1] ?? '').trim();
  if (!ask) return null;
  const here = named || isFriedLiver(front);
  const account = matchOwnAccount(ask, here ? undefined : front);
  if (account) return account;
  const found = ALWAYS.find(([re]) => re.test(ask)) ?? (here ? HERE.find(([re]) => re.test(ask)) : undefined);
  return found?.[1] ?? (here ? matchOwnSetting(ask) : null);
}
