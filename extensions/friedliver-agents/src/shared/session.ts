// What a chat's agent session offers and reports (ACP config options, modes,
// models, slash commands, usage), and how FriedLiver's approval levels map onto
// each agent's own modes. Pure, so the host and the webviews agree.
import type * as acp from '@agentclientprotocol/sdk';
import type { AgentKey, ChatView, TokenTally, TurnUsage } from './model';
import type { ResearchMode } from './research';

/** FriedLiver's own say over what an agent may do without asking, per chat. */
export type ApprovalLevel = 'ask' | 'edits' | 'full';
export const APPROVAL_LEVELS: ApprovalLevel[] = ['ask', 'edits', 'full'];
/** The names everywhere (composer, Manager, map, status bar). */
export const APPROVAL_NAMES: Record<ApprovalLevel, string> = { ask: 'Asks first', edits: 'Edits files', full: 'Full auto' };
export const APPROVAL_HINTS: Record<ApprovalLevel, string> = {
  ask: 'Edits and commands wait for you',
  edits: 'Edits go through on their own; commands wait for you',
  full: 'Edits and commands go through without asking',
};

/** Said wherever Full auto is confirmed: what it lets the browser do, and what still asks there every time. */
/**
 * With friedliver.system.fullAutoAllowed on (the owner, 2026-12-25): what Full auto asks for, and what goes out without a
 * question, with what that can cost. Said by the confirmation, the setting and a phone's request alike.
 * It holds only once the person confirmed it (fullAutoAgreed).
 */
export const FULL_AUTO_ASKS = 'What you ask for, it does. It asks only before it spends money, before it opens what keeps your passwords, before a command of its own deletes what you did not ask for, and where FriedLiver can’t read what a step would do.';
export const FULL_AUTO_GOES =
  'Everything else goes ahead without asking: deleting and replacing things in apps, closing without saving, creating accounts, filling in one-time codes, sending messages and mail, posting, sharing, giving access, changing settings, installing, and running programs, those just fetched from the internet too. A message can reach the wrong person, and a page it reads can trick the agent. What was sent or deleted cannot be brought back.';
/** The confirmation that turns Full auto on, wherever it is asked (the editor's dialog, a phone's request on the Mac). */
export const FULL_AUTO_CONFIRM = { title: (chat: string) => `Run ${chat} in Full auto?`, button: 'Use Full auto' } as const;
/** With that setting off. */
export const FULL_AUTO_BROWSER = "Browser clicks and typing go through too, except money (paying, buying, placing an order), sending, deleting for good and passwords, which always ask, in every mode.";

/** What Full auto means, as the setting now has it. */
export const fullAutoMeans = (allowed: boolean): string => (allowed ? `${FULL_AUTO_ASKS} Passwords are never filled in.\n\n${FULL_AUTO_GOES}` : FULL_AUTO_BROWSER);

/** globalState: which wording of those words the person confirmed, once for all chats. 1 promised that deleting, new accounts and codes ask; before that, sends did too. */
export const FULL_AUTO_AGREED_KEY = 'friedliver.fullAuto.agreed';
export const FULL_AUTO_WORDING = 2;
export const fullAutoAgreed = (kept: unknown): boolean => kept === FULL_AUTO_WORDING;
/** The one question for the chats that were on Full auto before. */
export const FULL_AUTO_NEW = {
  offer: 'Full auto can now ask you only before it pays. Until you confirm it, it also asks before it deletes, sends or gives access.',
  look: 'Read and Decide',
  title: 'Let Full auto ask for less?',
  button: 'Use the New Full Auto',
} as const;

/** Asked once, as the first chat starts: new chats start on Full auto (friedliver.approvals.default), and only this yes lets them. */
export const FULL_AUTO_START = { title: 'Let new chats work on Full auto?', button: 'Use Full Auto', keep: 'Keep asking first' } as const;

export function isApprovalLevel(v: unknown): v is ApprovalLevel {
  return v === 'ask' || v === 'edits' || v === 'full';
}

export interface OptionChoice {
  value: string;
  name: string;
  description?: string;
  /** The agent's group name, e.g. a model family. */
  group?: string;
}

/**
 * One of the session's settings: an ACP config option, or one FriedLiver made
 * from the older `modes` or Gemini's `models`. `via` says how it is set.
 */
export interface SessionOption {
  id: string;
  name: string;
  description?: string;
  /** mode, model, model_config, thought_level, or the agent's own. */
  category?: string;
  type: 'select' | 'boolean';
  current: string | boolean;
  choices: OptionChoice[];
  via: 'option' | 'mode' | 'model';
}

export interface SlashCommand {
  name: string;
  description: string;
  /** What to type after the command, e.g. "file to review". */
  hint?: string;
}

export interface Usage {
  /** Tokens in the context now, and how many fit. */
  used: number;
  size: number;
  cost?: { amount: number; currency: string };
}

export interface ChatSession {
  /** In the agent's order, which is its priority order. */
  options: SessionOption[];
  commands: SlashCommand[];
  usage?: Usage;
  /** A message can join the running turn instead of waiting for it to end. */
  steering?: boolean;
  /** False for a session from an earlier window: its agent starts again with the next message. */
  live: boolean;
  /** The agent is starting this session now, before the chat's first message. */
  starting?: boolean;
  /** The adapter's name and version, from `initialize`. */
  agent?: { name: string; version: string };
  /** The shared rules files this session got when it started (sharedRules.ts). */
  rules?: string[];
  /** Models the agent lists but won't run here, left out of every model picker (hiddenModels). */
  hiddenModels?: string[];
}

const MAX_OPTIONS = 32;
const MAX_CHOICES = 200;
const MAX_COMMANDS = 200;
const MAX_TEXT = 300;

const text = (v: unknown, max = MAX_TEXT): string | undefined => (typeof v === 'string' && v ? (v.length > max ? `${v.slice(0, max - 1)}…` : v) : undefined);

function choicesOf(raw: unknown): OptionChoice[] {
  if (!Array.isArray(raw)) return [];
  const out: OptionChoice[] = [];
  for (const entry of raw) {
    if (out.length >= MAX_CHOICES || !entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (Array.isArray(e.options)) {
      const group = text(e.name) ?? text(e.group);
      for (const o of choicesOf(e.options)) if (out.length < MAX_CHOICES) out.push({ ...o, group });
    } else if (typeof e.value === 'string' && e.value) {
      out.push({ value: e.value, name: text(e.name) ?? e.value, description: text(e.description) });
    }
  }
  return out;
}

function fromConfigOption(o: acp.SessionConfigOption): SessionOption | null {
  if (!o || typeof o.id !== 'string' || !o.id) return null;
  const base = { id: o.id, name: text(o.name) ?? o.id, description: text(o.description), category: text(o.category ?? undefined, 64), via: 'option' as const };
  if (o.type === 'boolean') return typeof o.currentValue === 'boolean' ? { ...base, type: 'boolean', current: o.currentValue, choices: [] } : null;
  if (o.type !== 'select' || typeof o.currentValue !== 'string') return null;
  return { ...base, type: 'select', current: o.currentValue, choices: choicesOf(o.options) };
}

export interface SessionSetupLike {
  configOptions?: acp.SessionConfigOption[] | null;
  modes?: acp.SessionModeState | null;
  models?: { currentModelId: string; availableModels: { modelId: string; name: string; description?: string | null }[] } | null;
}

/** Older-API settings as options: modes when no config option is a mode, Gemini's models when none is a model. */
function legacyOptions(setup: SessionSetupLike, options: SessionOption[]): SessionOption[] {
  const out: SessionOption[] = [];
  if (setup.modes && !options.some((o) => o.category === 'mode') && Array.isArray(setup.modes.availableModes)) {
    out.push({
      id: 'mode',
      name: 'Mode',
      category: 'mode',
      type: 'select',
      current: String(setup.modes.currentModeId),
      choices: setup.modes.availableModes.slice(0, MAX_CHOICES).map((m) => ({ value: String(m.id), name: text(m.name) ?? String(m.id), description: text(m.description) })),
      via: 'mode',
    });
  }
  if (setup.models && !options.some((o) => o.category === 'model') && Array.isArray(setup.models.availableModels)) {
    out.push({
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      current: String(setup.models.currentModelId),
      choices: setup.models.availableModels.slice(0, MAX_CHOICES).map((m) => ({ value: String(m.modelId), name: text(m.name) ?? String(m.modelId), description: text(m.description) })),
      via: 'model',
    });
  }
  return out;
}

/**
 * The settings a session offers, as one list. Config options supersede modes
 * (ACP), so `modes` and `models` only fill in what the options don't cover.
 */
export function sessionOptions(setup: SessionSetupLike): SessionOption[] {
  const options = (Array.isArray(setup.configOptions) ? setup.configOptions : []).map(fromConfigOption).filter((o): o is SessionOption => o !== null);
  return [...legacyOptions(setup, options), ...options].slice(0, MAX_OPTIONS);
}

function commandsOf(list: acp.AvailableCommand[]): SlashCommand[] {
  return (Array.isArray(list) ? list : [])
    .filter((c) => c && typeof c.name === 'string' && /^[\w:.\-/]{1,80}$/.test(c.name))
    .slice(0, MAX_COMMANDS)
    .map((c) => ({ name: c.name.replace(/^\//, ''), description: text(c.description) ?? '', hint: text(c.input?.hint) }));
}

/** A model id without the "[effort]" suffix Codex adds: "some-model[high]" is "some-model". */
export const baseModel = (id: string): string => id.replace(/\[[^\]]*\]$/, '');

/** Which models the account may use, from the agent's own records (Codex's ~/.codex/models_cache.json). */
export interface ModelVisibility {
  listed: string[];
  hidden: string[];
}

/**
 * The model choices to leave out: ones the agent's own list of available
 * models (`models`, besides a `model` config option) doesn't have, and ones
 * its records mark hidden or don't list. Never all of them: an agent whose
 * list no record knows (an old adapter) keeps its list.
 */
export function hiddenModels(setup: SessionSetupLike, options: SessionOption[], records?: ModelVisibility): string[] {
  const model = options.find((o) => o.category === 'model' && o.type === 'select' && o.via === 'option');
  if (!model) return [];
  const ids = [...new Set(model.choices.map((c) => baseModel(c.value)))];
  const drop = new Set<string>();
  const available = setup.models?.availableModels?.map((m) => baseModel(String(m.modelId)));
  if (available?.length) for (const id of ids) if (!available.includes(id)) drop.add(id);
  if (records) {
    for (const id of ids) if (records.hidden.includes(id)) drop.add(id);
    if (ids.some((id) => records.listed.includes(id))) for (const id of ids) if (!records.listed.includes(id)) drop.add(id);
  }
  return ids.every((id) => drop.has(id)) ? [] : [...drop];
}

/** The options without the hidden model choices. */
export function withoutModels(options: SessionOption[], hidden: readonly string[] | undefined): SessionOption[] {
  if (!hidden?.length) return options;
  return options.map((o) => (o.category === 'model' && o.type === 'select' ? { ...o, choices: o.choices.filter((c) => !hidden.includes(baseModel(c.value))) } : o));
}

const SESSION_UPDATES = new Set(['config_option_update', 'current_mode_update', 'available_commands_update', 'usage_update']);

/** Updates that change the session, not the transcript. */
export function isSessionUpdate(update: acp.SessionUpdate): boolean {
  return SESSION_UPDATES.has(update.sessionUpdate);
}

export const EMPTY_SESSION: ChatSession = { options: [], commands: [], live: true };

/** Folds a session update (see isSessionUpdate) into the chat's session. */
export function applySessionUpdate(session: ChatSession | undefined, update: acp.SessionUpdate): ChatSession {
  const s = session ?? EMPTY_SESSION;
  switch (update.sessionUpdate) {
    case 'config_option_update': {
      const options = withoutModels(sessionOptions({ configOptions: update.configOptions }), s.hiddenModels);
      // Settings FriedLiver made from modes or models stay unless the options now cover them.
      const kept = s.options.filter((o) => o.via !== 'option' && !options.some((n) => n.category === o.category));
      return { ...s, options: [...kept, ...options].slice(0, MAX_OPTIONS) };
    }
    case 'current_mode_update':
      return { ...s, options: s.options.map((o) => (o.category === 'mode' && o.type === 'select' ? { ...o, current: String(update.currentModeId) } : o)) };
    case 'available_commands_update':
      return { ...s, commands: commandsOf(update.availableCommands) };
    case 'usage_update': {
      const used = Number(update.used);
      const size = Number(update.size);
      if (!Number.isFinite(used) || !Number.isFinite(size) || size <= 0) return s;
      const cost = update.cost && Number.isFinite(update.cost.amount) && typeof update.cost.currency === 'string' ? { amount: update.cost.amount, currency: update.cost.currency.slice(0, 8) } : undefined;
      return { ...s, usage: { used: Math.max(0, used), size, ...(cost ? { cost } : {}) } };
    }
    default:
      return s;
  }
}

// ---- Options by what they are ----

export const byCategory = (session: ChatSession | undefined, category: string) => session?.options.find((o) => o.category === category);

/** The session's mode setting: the agent's permission mode. */
export const modeOption = (session: ChatSession | undefined) => byCategory(session, 'mode');

/** Model, then effort ("thought_level"), then the model's switches such as Fast mode, then anything else. */
export function optionGroups(session: ChatSession | undefined): { model?: SessionOption; effort?: SessionOption; modelConfig: SessionOption[]; other: SessionOption[] } {
  const options = session?.options ?? [];
  const known = new Set(['mode', 'model', 'thought_level', 'model_config']);
  const plan = planToggle(session);
  return {
    model: options.find((o) => o.category === 'model'),
    effort: options.find((o) => o.category === 'thought_level'),
    modelConfig: options.filter((o) => o.category === 'model_config'),
    // A permissions option (Copilot's allow_all) would turn approvals off behind FriedLiver's back: never offered.
    other: options.filter((o) => !known.has(o.category ?? '') && o.category !== 'permissions' && o !== plan?.option),
  };
}

/**
 * What remembers a choice for the agent's next sessions: the category for the
 * settings every agent shares (model, effort), the option's id for the rest.
 */
export function optionKey(o: Pick<SessionOption, 'id' | 'category'>): string {
  return o.category === 'model' || o.category === 'thought_level' ? o.category : `id:${o.id}`;
}

/** A value the option offers. */
export function offers(o: SessionOption, value: string | boolean): boolean {
  if (o.type === 'boolean') return typeof value === 'boolean';
  return typeof value === 'string' && o.choices.some((c) => c.value === value);
}

export function choiceName(o: SessionOption | undefined, value = o?.current): string | undefined {
  if (!o) return undefined;
  if (o.type === 'boolean') return value ? 'On' : 'Off';
  return o.choices.find((c) => c.value === value)?.name ?? (typeof value === 'string' ? value : undefined);
}

// ---- Modes ----

/**
 * What a mode lets the agent do, read from its id, name and description:
 * ask (asks first), edits (edits without asking), plan, auto (the agent
 * decides when to ask), full (never asks).
 */
export type ModeClass = 'ask' | 'edits' | 'plan' | 'auto' | 'full';

export function modeClass(c: Pick<OptionChoice, 'value' | 'name' | 'description'>): ModeClass | undefined {
  const all = `${c.value} ${c.name} ${c.description ?? ''}`;
  if (/bypass|full[ -]?access|\byolo\b|danger|never asks|accepts all|auto-approves all|allow[ -]?all|unrestricted/i.test(all)) return 'full';
  if (/\bplan\b/i.test(`${c.value} ${c.name}`)) return 'plan';
  if (/auto[ -]?review|handles permission|potentially unsafe|^auto$/i.test(c.value) || /auto[ -]?review|handles permission|potentially unsafe/i.test(all) || /^auto$/i.test(c.name)) return 'auto';
  if (/accept[ -]?edits|auto[ -]?edit|workspace[ -]?(write|access)|edit (workspace )?files without|auto-approves edit/i.test(all)) return 'edits';
  if (/^(default|manual|ask|read-?only)$/i.test(c.value) || /^(default|manual|ask|read-?only)$/i.test(c.name) || /always ask|prompts for approval|requires approval|asks before/i.test(all)) return 'ask';
  return undefined;
}

/** How loud a reported mode is: escalated modes get color, so they can't go unseen. */
export const MODE_TONE: Record<ModeClass, 'quiet' | 'edits' | 'plan' | 'auto' | 'full'> = { ask: 'quiet', edits: 'edits', plan: 'plan', auto: 'auto', full: 'full' };

/**
 * The mode ids the current adapters advertise for FriedLiver's levels
 * (claude-agent-acp 0.93, codex-acp 2.2, gemini-cli 0.64). Only a tie-breaker:
 * modes are matched by what they say they do (modeClass) when an id is missing.
 */
const COPILOT_MODE = (m: string) => `https://agentclientprotocol.com/protocol/session-modes#${m}`;
const KNOWN_MODES: Partial<Record<AgentKey, Partial<Record<ApprovalLevel | 'plan', string[]>>>> = {
  // Full auto keeps Claude asking FriedLiver, which answers for it: in its own bypass mode its commands never reached
  // FriedLiver, and a tester saw `git push --force` run with no card. What always asks (destructive git, a download
  // run, outside the workspace) is held; the rest goes through without a card, as before.
  claude: { ask: ['default'], edits: ['acceptEdits'], full: ['acceptEdits'], plan: ['plan'] },
  codex: { ask: ['read-only'], edits: ['workspace-write'], full: ['agent-full-access'] },
  // Gemini writes through FriedLiver, which shows each write as a diff to accept, so Ask
  // uses Auto Edit: one decision per edit, not Gemini's question and then the diff. Shell commands still ask.
  // Full auto likewise: Gemini's yolo would run shell commands without FriedLiver seeing them.
  gemini: { ask: ['autoEdit'], edits: ['autoEdit'], full: ['autoEdit'], plan: ['plan'] },
  // FriedLiver's agy adapter (agyAcp.ts): headless agy can't ask, so Manual and Plan are its talk-only modes.
  antigravity: { ask: ['read-only'], edits: ['accept-edits'], full: ['full'], plan: ['plan'] },
  // Copilot's Autopilot turns its own allow-all on, which FriedLiver's approvals and Full auto guards can't see:
  // every level stays in Agent mode and FriedLiver answers its permission requests.
  copilot: { ask: [COPILOT_MODE('agent')], edits: [COPILOT_MODE('agent')], full: [COPILOT_MODE('agent')], plan: [COPILOT_MODE('plan')] },
  // OpenCode asks FriedLiver for everything but reads (OPENCODE_PERMISSIONS), so every level is its Build agent.
  opencode: { ask: ['build'], edits: ['build'], full: ['build'], plan: ['plan'] },
};


/** Fallback order when no mode matches a level exactly. */
// Full auto prefers a mode in which the agent still asks FriedLiver (which answers for it), so what always asks can.
const LEVEL_CLASSES: Record<ApprovalLevel | 'plan', ModeClass[]> = { ask: ['ask'], edits: ['edits'], full: ['edits', 'full', 'auto'], plan: ['plan'] };

/** The agent's mode for a FriedLiver level, or undefined when it has none that fits. */
export function modeFor(agent: AgentKey, option: SessionOption | undefined, level: ApprovalLevel | 'plan'): string | undefined {
  if (!option || option.type !== 'select') return undefined;
  for (const id of KNOWN_MODES[agent]?.[level] ?? []) if (option.choices.some((c) => c.value === id)) return id;
  for (const cls of LEVEL_CLASSES[level]) {
    const hit = option.choices.find((c) => modeClass(c) === cls);
    if (hit) return hit.value;
  }
  return undefined;
}

/** The FriedLiver level an agent mode amounts to: plan and unknown modes have none. */
export function levelOfMode(agent: AgentKey, option: SessionOption | undefined, value: string): ApprovalLevel | undefined {
  const choice = option?.choices.find((c) => c.value === value);
  if (!choice) return undefined;
  for (const level of APPROVAL_LEVELS) if (KNOWN_MODES[agent]?.[level]?.[0] === value) return level;
  const cls = modeClass(choice);
  return cls === 'ask' || cls === 'edits' || cls === 'full' ? cls : cls === 'auto' ? 'full' : undefined;
}

/**
 * How the agent plans: a Plan entry in its modes (Claude, Gemini, the Demo), or
 * a separate option with a plan value (Codex's collaboration mode).
 */
export function planToggle(session: ChatSession | undefined): { option: SessionOption; on: string; off?: string } | undefined {
  const mode = modeOption(session);
  const inModes = mode?.type === 'select' ? mode.choices.find((c) => modeClass(c) === 'plan') : undefined;
  if (mode && inModes) return { option: mode, on: inModes.value };
  for (const o of session?.options ?? []) {
    if (o.type !== 'select' || o.category === 'mode' || !/collaboration|plan/i.test(`${o.id} ${o.category ?? ''}`)) continue;
    const on = o.choices.find((c) => /\bplan\b/i.test(`${c.value} ${c.name}`));
    const off = o.choices.find((c) => c !== on);
    if (on) return { option: o, on: on.value, off: off?.value };
  }
  return undefined;
}

export function planning(session: ChatSession | undefined): boolean {
  const plan = planToggle(session);
  return !!plan && plan.option.current === plan.on;
}

/** The mode the agent reports, and how loud it reads. */
export function reportedMode(session: ChatSession | undefined): { name: string; tone: (typeof MODE_TONE)[ModeClass]; cls?: ModeClass } | undefined {
  const mode = modeOption(session);
  if (!mode || mode.type !== 'select') return undefined;
  const choice = mode.choices.find((c) => c.value === mode.current);
  const cls = choice ? modeClass(choice) : undefined;
  return { name: choice?.name ?? String(mode.current), tone: cls ? MODE_TONE[cls] : 'quiet', cls };
}

const PERMISSIVE: Record<ModeClass, number> = { ask: 0, plan: 0, edits: 1, auto: 2, full: 3 };

/**
 * The agent's own mode when it is more permissive than FriedLiver's level (it
 * won't ask where the level says it would), so the mode button can't read
 * "Manual" while the agent bypasses permissions.
 */
export function agentOverride(level: ApprovalLevel, session: ChatSession | undefined): { name: string; tone: 'auto' | 'full'; cls: ModeClass } | undefined {
  const r = reportedMode(session);
  if (!r?.cls || (r.tone !== 'auto' && r.tone !== 'full')) return undefined;
  return PERMISSIVE[r.cls] > PERMISSIVE[level === 'ask' ? 'ask' : level === 'edits' ? 'edits' : 'full'] ? { name: r.name, tone: r.tone, cls: r.cls } : undefined;
}

/** What a new chat with an agent starts from: its last known options, and the user's last choices. */
export interface AgentDefaults {
  /** The options the agent's last session offered, so pickers show before a session starts. */
  options: SessionOption[];
  /** The commands the agent's last session offered, so "/" works before a session starts. */
  commands?: SlashCommand[];
  /** The model and effort (per optionKey) new chats start with, as set on the Accounts page; see defaultChoices. */
  chosen: Record<string, string | boolean>;
  /**
   * `chosen` was set on the Accounts page. Older versions saved there whatever was picked last in any chat,
   * so a max effort tried once became every new chat's (and every inline edit's and consult's); without
   * this mark those choices are ignored and new chats start at the agent's own default.
   */
  explicit?: true;
  /** Last level chosen for this agent; never Full auto. */
  approval?: Exclude<ApprovalLevel, 'full'>;
}

/** The choices new chats of an agent start with: only those you set on the Accounts page. */
export function defaultChoices(d: Pick<AgentDefaults, 'chosen' | 'explicit'> | undefined): Record<string, string | boolean> {
  return d?.explicit ? d.chosen : {};
}

/** Shift+Tab, as in Claude Code: Ask → Auto-accept edits → Plan → Ask. Full auto is never one key away. */
export function nextInCycle(level: ApprovalLevel, session: ChatSession | undefined): { approval: ApprovalLevel } | { plan: true } {
  if (planning(session)) return { approval: 'ask' };
  if (level === 'ask') return { approval: 'edits' };
  if (level === 'edits' && planToggle(session)) return { plan: true };
  return { approval: 'ask' };
}

// ---- Usage ----

export function usagePercent(u: Usage): number {
  return Math.max(0, Math.min(100, Math.round((u.used / u.size) * 100)));
}

/**
 * Turns left before the context fills, from how much it grew per turn over the
 * last (up to) 5 turns: `samples` are the tokens used after each finished turn,
 * oldest first. Growth, not the total, so the fixed system prompt and tools
 * don't count. undefined below 2 samples; '>50' past 50. An estimate.
 */
export function turnsLeft(samples: number[], size: number): number | '>50' | undefined {
  if (samples.length < 2) return undefined;
  const recent = samples.slice(-6);
  const now = recent[recent.length - 1];
  const growth = (now - recent[0]) / (recent.length - 1);
  if (growth <= 0) return '>50';
  const left = Math.max(0, Math.round((size - now) / growth));
  return left > 50 ? '>50' : left;
}

export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${Number((n / 1000).toFixed(1))}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

export function formatCost(c: NonNullable<Usage['cost']>): string {
  const amount = c.amount < 0.01 ? c.amount.toFixed(3) : c.amount.toFixed(2);
  return c.currency === 'USD' ? `$${amount}` : `${amount} ${c.currency}`;
}

// ---- Slash commands ----

/** The command being typed: "/" at the very start, before any space. */
export function slashQuery(textValue: string, caret: number): string | null {
  const m = /^\/([\w:.\-/]*)$/.exec(textValue.slice(0, caret));
  return m && !textValue.slice(caret).match(/^\S/) ? m[1] : null;
}

export function slashOptions(commands: SlashCommand[], query: string): SlashCommand[] {
  const q = query.toLowerCase();
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q));
  const contains = commands.filter((c) => !starts.includes(c) && c.name.toLowerCase().includes(q));
  return [...starts, ...contains];
}

// ---- "#" file references ----

/** The file being named: "#" after a space or at the start, up to the caret. */
export function hashQuery(textValue: string, caret: number): { query: string; start: number } | null {
  const before = textValue.slice(0, caret);
  const m = /(^|\s)#([\w./@+-]*)$/.exec(before);
  if (!m || textValue.slice(caret).match(/^[\w./@+-]/)) return null;
  return { query: m[2], start: before.length - m[2].length - 1 };
}

/** The text with "#query" replaced by "#path ". */
export function applyFile(textValue: string, at: { query: string; start: number }, file: string): { text: string; caret: number } {
  const insert = `#${file} `;
  const text = textValue.slice(0, at.start) + insert + textValue.slice(at.start + 1 + at.query.length);
  return { text, caret: at.start + insert.length };
}

/**
 * The most restrictive setting an agent advertises, for a read-only chat: a
 * "read-only" choice (Codex's preset) before a "plan" one (Claude, Gemini),
 * found by id or name in its mode-like options. Undefined when it offers none.
 */
export function readOnlyChoice(options: SessionOption[]): { option: SessionOption; value: string } | undefined {
  const modeLike = options.filter((o) => o.type === 'select' && (o.category === 'mode' || /\bmode\b|_mode\b|approval|sandbox|preset|permission/i.test(`${o.id} ${o.name}`)));
  for (const re of [/read[-_ ]?only/i, /\bplan\b/i]) {
    for (const o of modeLike) {
      const c = o.choices.find((ch) => re.test(ch.value) || re.test(ch.name));
      if (c) return { option: o, value: c.value };
    }
  }
  return undefined;
}

/** Claude's adapter (claude-agent-acp): no built-in tools at all, and the risky ones named as disallowed too. */
export const CLAUDE_READ_ONLY_META = {
  claudeCode: { options: { tools: [], disallowedTools: ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'WebFetch'] } },
};

/**
 * Claude in a chat voice started like a person (shared/likeAPerson.ts): its own tools that act off the screen are
 * disallowed by name: commands, reading, searching and writing files, the web, and sub-agents (which have tools of
 * their own). The names are those this repo sees Claude use (host/subagentDetail.ts). Unlike a read-only chat there is
 * no `tools: []`: that asks for no built-in tools at all, and the session keeps FriedLiver's MCP tools (system_*,
 * task_checkpoint), which a deny list by name cannot take away. TodoWrite (its own plan) stays.
 */
export const CLAUDE_LIKE_A_PERSON_META = {
  claudeCode: { options: { disallowedTools: ['Bash', 'Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Agent', 'Task'] } },
};

/** The web tools of Claude's own (WebFetch, WebSearch): off where research is on screen or off (shared/research.ts). */
const CLAUDE_WEB_TOOLS = ['WebFetch', 'WebSearch'];

/** Like a person, with friedliver.research.mode "agent": its own web search and fetch stay, nothing else off screen. */
export const CLAUDE_LIKE_A_PERSON_WEB_META = {
  claudeCode: { options: { disallowedTools: CLAUDE_LIKE_A_PERSON_META.claudeCode.options.disallowedTools.filter((t) => !CLAUDE_WEB_TOOLS.includes(t)) } },
};

/** A typed chat that researches on screen or not at all: only its own web search and fetch are off. */
export const CLAUDE_NO_WEB_META = {
  claudeCode: { options: { disallowedTools: [...CLAUDE_WEB_TOOLS] } },
};

/**
 * The server FriedLiver writes into Claude's own settings for Claude Code outside FriedLiver (host/externalBrowser.ts).
 * In a FriedLiver chat it is a second way to the same browser, answered by whichever window started last: a page asked
 * for there was waited on for four minutes (a live run, 2026-12-29). A chat here has the browser as its own tools.
 */
const OUTSIDE_BROWSER = 'mcp__friedliver-browser';

/**
 * A chat that works for the person on their screen starts without what they set up for writing code: no plugins' skills,
 * servers or hooks, and no connectors. She cannot use them there (shared/likeAPerson.ts), and they were some 20,000
 * tokens of each request; only their Blender link comes along (core.ts serversFor). Their own settings are still read (the model, how they sign in). Low effort unless the person
 * chose one: most steps are one plain call.
 */
const LEAN = { skills: [] as string[], strictMcpConfig: true, settings: { disableAllHooks: true }, effort: 'low' };

/**
 * Claude's session options for a chat (not read-only), by whether voice started it like a person and how it
 * researches (shared/research.ts researchOf). Never the browser server meant for Claude Code outside FriedLiver.
 */
export function claudeOptionsFor(likeAPerson: boolean, research: ResearchMode): { claudeCode: { options: { disallowedTools: string[] } & Partial<typeof LEAN> } } {
  return { claudeCode: { options: { ...(likeAPerson ? LEAN : {}), disallowedTools: [...(claudeMetaFor(likeAPerson, research)?.claudeCode.options.disallowedTools ?? []), OUTSIDE_BROWSER] } } };
}

/** What claudeOptionsFor adds the outside browser server to: undefined for a typed chat that uses its own tools. */
export function claudeMetaFor(likeAPerson: boolean, research: ResearchMode): { claudeCode: { options: { disallowedTools: string[] } } } | undefined {
  if (likeAPerson) return research === 'agent' ? CLAUDE_LIKE_A_PERSON_WEB_META : CLAUDE_LIKE_A_PERSON_META;
  return research === 'agent' ? undefined : CLAUDE_NO_WEB_META;
}

/** The usage tooltip's lines about tokens: what FriedLiver saved here (an estimate against the naive way) and the prompt cache's share. */
export function savedLines(t: TokenTally | undefined): string[] {
  if (!t) return [];
  const out: string[] = [];
  if (t.naive > t.sent) out.push(`FriedLiver saved ~${formatTokens(t.naive - t.sent)} tokens in this chat (${formatTokens(t.sent)} sent where the naive way takes ~${formatTokens(t.naive)})`);
  if (t.input + t.cacheRead > 0) out.push(`Prompt cache: ${Math.round((100 * t.cacheRead) / (t.input + t.cacheRead))}% of input tokens read from cache`);
  return out;
}

/** The usage tooltip's lines from the agent's own per-turn counts: this chat's totals and the last turn. */
export function usageLines(log: TurnUsage[] | undefined): string[] {
  if (!log?.length) return [];
  const sum = log.reduce((a, t) => ({ input: a.input + t.input, output: a.output + t.output, cacheRead: a.cacheRead + t.cacheRead, cacheWrite: a.cacheWrite + t.cacheWrite }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  const kinds = (t: typeof sum) => `${formatTokens(t.input)} input · ${formatTokens(t.output)} output · ${formatTokens(t.cacheRead)} cache read · ${formatTokens(t.cacheWrite)} cache write`;
  return [`Tokens in this chat: ${log.length} turn${log.length === 1 ? '' : 's'} · ${kinds(sum)}`, `Last turn: ${kinds(log.at(-1)!)}`];
}

export interface UsageTotal {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** All four together. */
  total: number;
  turns: number;
}

/** The agents' own token counts across these chats: every logged turn (the window), and the turns since local midnight (today). */
export function usageTotals(chats: Pick<ChatView, 'usageLog'>[], now: number): { window: UsageTotal; today: UsageTotal } {
  const zero = (): UsageTotal => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 });
  const add = (a: UsageTotal, t: TurnUsage) => {
    a.input += t.input;
    a.output += t.output;
    a.cacheRead += t.cacheRead;
    a.cacheWrite += t.cacheWrite;
    a.total += t.input + t.output + t.cacheRead + t.cacheWrite;
    a.turns++;
  };
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const out = { window: zero(), today: zero() };
  for (const c of chats)
    for (const t of c.usageLog ?? []) {
      add(out.window, t);
      if (t.at >= midnight) add(out.today, t);
    }
  return out;
}

/** The Agent Manager's tooltip for those totals. */
export function usageTotalLines(t: { window: UsageTotal; today: UsageTotal }): string {
  const kinds = (u: UsageTotal) => `${formatTokens(u.total)} (${formatTokens(u.input)} input · ${formatTokens(u.output)} output · ${formatTokens(u.cacheRead)} cache read · ${formatTokens(u.cacheWrite)} cache write)`;
  return [`Tokens the agents reported, counted on this computer only.`, `Today: ${kinds(t.today)}`, `All chats in this window: ${kinds(t.window)}`].join('\n');
}

/**
 * The optional spending warning (friedliver.usage.dailyTokenWarning, 0 = off): once per local day, when
 * today's tokens pass the limit. `warned` is the day it last warned (its midnight); returns that day and the words.
 */
export function dailyWarning(limit: number, today: number, now: number, warned: number | undefined): { day: number; text: string } | undefined {
  const day = new Date(now).setHours(0, 0, 0, 0);
  if (!(limit > 0) || today < limit || warned === day) return undefined;
  return { day, text: `Today's chats in this window used ${formatTokens(today)} tokens, over your ${formatTokens(limit)} daily warning (friedliver.usage.dailyTokenWarning).` };
}

/** Tokens FriedLiver saved across these chats (estimate). */
export const totalSaved = (chats: Pick<ChatView, 'tokens'>[]): number => chats.reduce((n, c) => n + Math.max(0, (c.tokens?.naive ?? 0) - (c.tokens?.sent ?? 0)), 0);
