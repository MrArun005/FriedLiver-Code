// Every switch, choice and button of FriedLiver's Settings by its words ("turn off notifications", "text size 15",
// "set Claude's model to Opus", "sign in to Antigravity"). The answer is the very message the Settings page's own control sends
// (accounts.ts AccountsMessage), so it is done by the same code with the same questions: what lets agents ask less
// (Full auto, hands-free, Do it), and what clears or removes something, still waits for the person's click there.
import type { AccountsMessage, DefaultKey, PlainSetting, PlainSettings, VendorKey } from './accounts';
import { SYSTEM_TOOLS, SYSTEM_WORDS, type SystemTool } from './system';

export type OwnSetting =
  /** What the page would send, one after another, and what is said once it is done. */
  | { do: 'set'; send: AccountsMessage[]; said: string }
  /** The host picks the choice the agent offers (extension.ts). */
  | { do: 'default'; /** None said: Maya's own. */ agent?: VendorKey; key: DefaultKey; value: string }
  | { do: 'account'; what: 'signIn' | 'signOut' | 'install' | 'check'; agent: VendorKey };

/** Told to the model (bridge/mcp.ts maya_friedliver): every one is understood by matchOwn as it stands. */
export const OWN_COMMANDS: readonly string[] = [
  'sign in to Antigravity', 'sign out of Codex', 'check Claude account', 'install Gemini', 'set key for Claude',
  "set Claude's model to <name>", "change your model to <name>", "set Codex's effort to <level>",
  'dark mode', 'light mode', 'text size 14', 'zoom in', 'zoom out', 'reset zoom', 'full screen',
  'turn off notifications', 'turn off tell me when a task is done', 'turn off tell me when an agent needs me',
  'open links in my browser', 'open links in FriedLiver',
  'new chats ask first', 'new chats edit files', 'new chats on full auto',
  'turn off app control', 'turn off hands-free', 'turn off clipboard', 'turn off look at the screen', 'turn off move files', 'turn off full auto on my computer',
  'turn on only sites i allow', 'add a site', 'use rules for second check',
  'look things up on screen', 'look things up with its own tools', 'stop looking things up', 'turn on official docs first', '3 pages per question', 'change the search page',
  'turn off maya in status bar', 'turn off listen to maya', 'spending limit', 'connect my phone', 'check permissions', 'check for updates', 'send feedback', 'show log',
  'open settings', 'agent settings', 'maya settings', 'app control settings', 'rules', 'history', 'edit my rules', 'edit project rules', 'undo last action', 'clear history', 'revoke all permissions',
  'home', 'all tasks', 'images', 'search', 'what is waiting', 'agent view', 'code view', 'sidebar: open sidebar', 'terminal', 'browser', 'archive this chat',
  'show what you learned', 'forget what you learned',
].map((c) => c.replace(/^sidebar: /, ''));

const AGENTS: [RegExp, VendorKey][] = [
  [/^claude(?: code)?$/, 'claude'],
  [/^(?:codex|chat ?gpt|openai)$/, 'codex'],
  [/^(?:google )?gemini$/, 'gemini'],
  [/^(?:google(?:'s)? )?anti ?gravity$|^agy$/, 'antigravity'],
  [/^(?:github )?copilot$/, 'copilot'],
  [/^open ?code$/, 'opencode'],
];
const agentOf = (name: string): VendorKey | undefined => AGENTS.find(([re]) => re.test(name.trim()))?.[1];
const AGENT = "((?:google(?:'s)? )?(?:claude(?: code)?|codex|chat ?gpt|openai|gemini|anti ?gravity|agy|(?:github )?copilot|open ?code))";

const plain = <K extends PlainSetting>(key: K, value: PlainSettings[K]) => ({ type: 'setPlain', key, value }) as AccountsMessage;
const tools = (list: SystemTool[]) => (value: boolean): AccountsMessage[] => list.map((key) => ({ type: 'setSystem', key, value }));

/** The page's switches: how each is said, and what it sends. */
const SWITCHES: [name: string, said: RegExp, send: (on: boolean) => AccountsMessage[]][] = [
  ['Notifications', /^notifications?$/, (v) => [plain('notify.finished', v), plain('notify.decisions', v)]],
  ['Telling you when a task is done', /^(?:(?:notifications? (?:for|about) )?(?:finished|done|completed) tasks?(?: notifications?)?|tell me when (?:a |the )?(?:task|chat|work) is (?:done|finished))$/, (v) => [plain('notify.finished', v)]],
  ['Telling you when an agent needs you', /^(?:tell me when (?:an |the )?agents? needs? me|(?:decision|approval)s? notifications?)$/, (v) => [plain('notify.decisions', v)]],
  ['Listening to Maya', /^(?:listen(?:ing)? to maya|voice (?:companion|control))$/, (v) => [plain('voice.companion', v)]],
  ['Maya in the status bar', /^(?:show )?maya in (?:the )?status bar$/, (v) => [plain('maya.statusBar', v)]],
  ['Using your apps', /^(?:app control|(?:use|using|control) my (?:apps|computer|mac|laptop))$/, (v) => [{ type: 'setSystem', key: 'enabled', value: v }]],
  ['Hands-free', /^(?:hands ?free(?: mode)?|say it,? it'?s? (?:is )?done)$/, (v) => [{ type: 'setSystem', key: 'handsFree', value: v }]],
  ['Using your computer without asking', /^(?:full auto(?: mode)? (?:on|for|with) (?:my |the )?(?:computer|apps|mac|laptop)|chats in full auto may use (?:my|your) computer without asking)$/, (v) => [{ type: 'setSystem', key: 'fullAutoAllowed', value: v }]],
  ['Only on sites you allow', /^only (?:on |the )?sites i allow$/, (v) => [{ type: 'setDoitOnlyListed', value: v }]],
  ['Official docs first', /^(?:prefer )?official docs(?: first)?$/, (v) => [{ type: 'setResearch', change: { key: 'preferOfficialDocs', value: v } }]],
  ['Looking things up on screen in typed chats', /^(?:research|look(?:ing)? things up)(?: on screen)? in typed chats$/, (v) => [{ type: 'setResearch', change: { key: 'typedChats', value: v } }]],
  ['Opening apps, files and links', /^open(?:ing)? (?:apps|apps,? files(?: and)? links)$/, tools(['system_open'])],
  ['Reading and changing the clipboard', /^(?:the |my )?clipboard(?: access)?$/, tools(['system_clipboard_read', 'system_clipboard_write'])],
  ['Looking at the screen', /^(?:look(?:ing)? at (?:the|my) screen|screen access)$/, tools(['system_ui_read', 'system_screenshot_window', 'system_screen'])],
  ['Moving, copying and renaming files', /^(?:mov(?:e|ing),? cop(?:y|ying)(?: and)? renam(?:e|ing) files|(?:organi[sz](?:e|ing)|mov(?:e|ing)) files|file access)$/, tools(['system_files'])],
];

/** Actions with a button or a choice of its own. */
const DO: [RegExp, AccountsMessage[], string][] = [
  [/^open links in (?:my |the )?(?:own |default )?(?:browser|chrome|safari|edge)$/, [{ type: 'setLinks', mode: 'external' }], 'Links open in your browser now.'],
  [/^open links(?: in friedliver| here| inside)?$/, [{ type: 'setLinks', mode: 'builtin' }], 'Links open in FriedLiver now.'],
  [/^(?:(?:let|make) )?new chats (?:work |run |start )?(?:on |in )?full auto$/, [plain('approvals.default', 'full')], 'New chats on Full auto.'],
  [/^(?:(?:let|make) )?new chats ask(?: me)?(?: first| before everything)?$/, [plain('approvals.default', 'ask')], 'New chats ask first now.'],
  [/^(?:(?:let|make) )?new chats edit(?: files)?(?: without asking| on their own)?$/, [plain('approvals.default', 'edits')], 'New chats edit files on their own now, and ask for the rest.'],
  [/^(?:use )?(?:the )?rules(?: only)? for (?:the )?second check$/, [{ type: 'setSecondCheck', mode: 'rules' }], 'The second check uses the rules.'],
  [/^(?:use )?(?:the )?rules(?:,| and)? then a model for (?:the )?second check$/, [{ type: 'setSecondCheck', mode: 'rules+model' }], 'The second check uses the rules, then a model.'],
  [/^(?:look things up|research) on (?:the |my )?screen$/, [{ type: 'setResearch', change: { key: 'mode', value: 'onScreen' } }], 'I look things up on screen now.'],
  [/^(?:look things up|research) with (?:its|your|the agent's) own tools$/, [{ type: 'setResearch', change: { key: 'mode', value: 'agent' } }], 'Agents look things up with their own tools now.'],
  [/^(?:never look things up|(?:turn |switch )?(?:off research|research off)|stop looking things up)$/, [{ type: 'setResearch', change: { key: 'mode', value: 'off' } }], 'No more looking things up.'],
  [/^(?:open |show )?(?:the )?phone (?:setup|access)$|^(?:use|connect|set up|open)(?: this| it| friedliver)?(?: on| from| with)? my phone$/, [{ type: 'run', what: 'phone' }], 'Scan the code with your phone.'],
  [/^(?:send|give) feedback$/, [{ type: 'run', what: 'feedback' }], 'Tell me what is wrong.'],
  [/^(?:(?:change|set|open|show) )?(?:the |my |a )?spend(?:ing)? limit$/, [{ type: 'run', what: 'spendLimit' }], 'Set your spending limit there.'],
  [/^(?:change|choose|pick) (?:the |my )?theme$/, [{ type: 'run', what: 'theme' }], 'Choose a look.'],
  [/^(?:check|open|show|fix) (?:the |my |your )?(?:mac |computer |system )?permissions$/, [{ type: 'systemSetup' }], 'Here are the permissions.'],
  [/^(?:open|show) (?:the )?(?:system )?(?:actions? )?log$/, [{ type: 'systemLog' }], 'Here is the log.'],
  [/^(?:add|allow) a (?:web)?site$/, [{ type: 'addDoitSite' }], 'Which site? Type it there.'],
  [/^change (?:the |my )?search (?:page|engine)$/, [{ type: 'editSearchUrl' }], 'Type the search page there.'],
  [/^undo (?:the |your )?last (?:action|step)$/, [{ type: 'undoAction' }], 'Look at the History page.'],
  [/^clear (?:the |my )?(?:action )?history$/, [{ type: 'clearHistory' }], 'Look at the History page.'],
  [/^(?:revoke|take back|remove) (?:all|every) (?:the |my )?(?:remembered |always allow(?:ed)? )?permissions?$/, [{ type: 'revokeAllPermissions' }], 'Look at your permissions.'],
  [/^(?:open|edit|show) my (?:own |personal )?rules$/, [{ type: 'openRules', file: 'personal' }], 'Here are your rules.'],
  [/^(?:open|edit|show) (?:the |this )?project(?:'s)? rules$/, [{ type: 'openRules', file: 'project' }], 'Here are the project’s rules.'],
];

/** A setting that lets agents do more and that the page changes with no question of its own. */
export const allowsMore = (m: AccountsMessage): boolean =>
  (m.type === 'setSystem' && m.value && m.key !== 'handsFree' && m.key !== 'fullAutoAllowed') || (m.type === 'setPlain' && m.key === 'approvals.default' && m.value === 'edits');

/** The choice said ("opus", "gpt five codex high"): by its whole name, else the first whose name has every word. */
export function pickChoice<T extends { value: string; name: string }>(choices: readonly T[], said: string): T | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
  const asked = norm(said);
  const words = asked.split(' ').filter((w) => w !== 'the' && w !== 'model');
  if (!words.length) return undefined;
  return choices.find((c) => norm(c.name) === asked || norm(c.value) === asked) ?? choices.find((c) => words.every((w) => norm(`${c.name} ${c.value}`).split(' ').includes(w)));
}

/** What is left of a sign-in once its browser page opens: Maya's, on screen. The person asked for all of it. */
export const signInRest = (name: string): string =>
  `Sign in to ${name}: FriedLiver has started it and its sign-in page opens in my browser by itself within a few seconds. Go through every page of it until it says it is done: choose my account if one is signed in there, accept with Continue or Allow, and at a password or code ask me to type it. Do not open another sign-in page of your own.`;

/** What may be said to another app as well ("app", ".com"): then it is the program or site the person means. */
const ELSEWHERE = /\b(?:app|application|website|site|page|browser|chrome|safari|dot com|com)\b/;
const flat = (s: string) => s.replace(/,/g, '').replace(/ (?:back )?(on|off)(?: again)?$/, ' $1').replace(/^(turn|switch) back (on|off)/, '$1 $2').replace(/ again$/, '').replace(/\s+/g, ' ').trim();

/** An agent's own account, wherever it is said; nothing else of another app is meant by it. `ask` is in small letters. */
export function matchOwnAccount(ask: string, front?: string): OwnSetting | null {
  if (ELSEWHERE.test(ask)) return null;
  const at = (re: string): VendorKey | undefined => {
    const name = new RegExp(`^${re}$`).exec(ask)?.[1];
    const agent = name && agentOf(name);
    // The agent's own program is in front: its own sign-in is meant.
    return agent && !(front && agentOf(front.toLowerCase())) ? agent : undefined;
  };
  const into = '(?:me )?(?:in ?to|into|in|to|in with|with)';
  let agent = at(`(?:sign|log|login|signin)(?: me)? ?(?:${into} )?(?:my )?${AGENT}(?: account)?`) ?? at(`(?:sign|log) (?:my )?${AGENT}(?: account)? in`) ?? at(`(?:connect|set up) (?:my )?${AGENT}(?: account)?`);
  if (agent) return { do: 'account', what: 'signIn', agent };
  agent = at(`(?:sign|log)(?: me)? out (?:of|from) (?:my )?${AGENT}(?: account)?`) ?? at(`(?:sign|log) (?:my )?${AGENT}(?: account)? out`);
  if (agent) return { do: 'account', what: 'signOut', agent };
  agent = at(`(?:am i|are we) (?:signed|logged) in(?:to| to| with)? ${AGENT}`) ?? at(`check (?:my )?${AGENT}(?:'s)?(?: account| sign ?in| login)`) ?? at(`is ${AGENT} (?:signed|logged) in`);
  if (agent) return { do: 'account', what: 'check', agent };
  return null;
}

/** A setting of FriedLiver's, said with FriedLiver in front or named. `ask` is in small letters, without politeness. */
export function matchOwnSetting(ask: string): OwnSetting | null {
  const said = flat(ask);
  const install = new RegExp(`^(?:install|get|update) ${AGENT}$`).exec(said);
  if (install) return { do: 'account', what: 'install', agent: agentOf(install[1])! };
  const model = new RegExp(`^(?:(?:set|change|switch|make) )?(?:the )?${AGENT}(?:'s| s)? (?:default )?(model|effort|thinking|reasoning) (?:to |on )?(.{2,60})$`).exec(said);
  if (model) return { do: 'default', agent: agentOf(model[1])!, key: model[2] === 'model' ? 'model' : 'thought_level', value: model[3] };
  const using = new RegExp(`^(?:use|set) (.{2,40}) (?:for|on|in|with) ${AGENT}$`).exec(said);
  if (using) return { do: 'default', agent: agentOf(using[2])!, key: 'model', value: using[1] };
  // "Change your model to Sonnet", "use Sonnet": hers.
  const hers = /^(?:set|change|switch|make) (?:(?:your|the|my|maya's) )?(model|effort)(?: to| on)? (.{2,60})$/.exec(said) ?? /^(?:use|switch to|change to|go with|work with) (?:the )?()((?:claude )?(?:sonnet|opus|haiku|fable)(?: [\d.]+)?)(?: model)?(?: instead| now| always| please| from now on)*$/.exec(said);
  if (hers) return { do: 'default', key: hers[1] === 'effort' ? 'thought_level' : 'model', value: hers[2].replace(/(?: instead| now| always| please| from now on)+$/, '') };
  const key = new RegExp(`^(?:set|add|change|enter) (?:a |an |my |the )?(?:${AGENT} )?(?:api )?key(?: for ${AGENT})?$`).exec(said);
  const keyAgent = key && agentOf(key[1] ?? key[2] ?? '');
  if (keyAgent === 'claude' || keyAgent === 'codex') return { do: 'set', send: [{ type: 'setKey', agent: keyAgent, setup: 'apiKey' as never }], said: 'Paste the key in the box FriedLiver shows.' };
  const size = /^(?:(?:set|change|make) )?(?:the )?(?:chat )?(?:text|font)(?: size)? (?:to |size )?(\d{2})$/.exec(said);
  if (size && +size[1] >= 10 && +size[1] <= 20) return { do: 'set', send: [plain('chat.fontSize', +size[1])], said: `Text size ${size[1]}.` };
  const pages = /^(?:read |look at )?(?:at most |up to )?([1-5]) pages? (?:per|for each|a) question$/.exec(said);
  if (pages) return { do: 'set', send: [{ type: 'setResearch', change: { key: 'maxPages', value: +pages[1] } }], said: `${pages[1]} at most.` };
  const done = DO.find(([re]) => re.test(said));
  if (done) return { do: 'set', send: done[1], said: done[2] };
  const turn = /^(?:turn|switch) (on|off) (?:the |my )?(.+)$/.exec(said) ?? /^(?:turn|switch) (?:the |my )?(.+) (on|off)$/.exec(said);
  const [word, name] = turn ? (/^(?:on|off)$/.test(turn[1]) ? [turn[1], turn[2]] : [turn[2], turn[1]]) : [];
  const verb = turn ? undefined : /^(enable|allow|start|disable|stop|don't|do not|block|hide|show) (?:the |my )?(.+)$/.exec(said);
  const on = turn ? word === 'on' : !!verb && /^(?:enable|allow|start|show)$/.test(verb[1]);
  // "Tell me when a task is done", as it is written on the page.
  const what = turn ? name! : (verb?.[2] ?? (/^tell me when /.test(said) ? said : undefined));
  if (!what) return null;
  const value = turn || verb ? on : true;
  const found = SWITCHES.find(([, re]) => re.test(what));
  if (found) return { do: 'set', send: found[2](value), said: `${found[0]}: ${value ? 'on' : 'off'}.` };
  // Under "Each action", by the words the page has for it.
  const tool = SYSTEM_TOOLS.find((t) => flat(SYSTEM_WORDS[t].toLowerCase().replace(/\s*\(.*\)/, '')) === what);
  return tool ? { do: 'set', send: [{ type: 'setSystem', key: tool, value }], said: `${SYSTEM_WORDS[tool]}: ${value ? 'on' : 'off'}.` } : null;
}
