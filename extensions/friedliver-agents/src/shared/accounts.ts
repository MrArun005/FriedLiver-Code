// Settings (Agents & Accounts): its sections, what each agent's page shows and what the page may ask
// for (docs/ACCOUNTS.md). Pure, so the host, the page and the tests agree.
// Secrets never come here: a card says only whether a key is set.
import type { LinkMode } from './links';
import { parseDraft, type AgentDraft } from './agentForm';
import { agentFace, allAgentKeys, CUSTOM_AGENT_ID, customAgents, isAgentKey, isBuiltinAgent, type AgentKey, type BuiltinAgentKey, type CustomAgent, type CustomAgentKey } from './model';
import { isUiMode, isWorkMode, type UiMode, type WorkMode } from './appControlMode';
import { isSecondCheck, type SecondCheck } from './secondCheck';
import { isSystemTool, type SystemSettingsView, type SystemTool } from './system';
import { defaultChoices, isApprovalLevel, offers, optionKey, type AgentDefaults, type ApprovalLevel, type SessionOption } from './session';
import type { MayaState } from './maya';
import { parseResearchChange, type ResearchChange, type ResearchView } from './research';

export type SignInState = 'signed-in' | 'needs-sign-in' | 'not-installed' | 'error';
/** A built-in agent from an AI company; custom agents and Demo aren't. */
export type VendorKey = Exclude<BuiltinAgentKey, 'demo'>;

export const SIGN_IN_TEXT: Record<SignInState, string> = {
  'signed-in': 'Signed in',
  'needs-sign-in': 'Needs sign-in',
  'not-installed': 'Not installed',
  error: 'Problem',
};

/** An agent with lines for a terminal: a vendor's install and CLI login, or a custom agent's install. */
export type LineKey = Exclude<AgentKey, 'demo'>;

export const isVendor = (agent: AgentKey): agent is VendorKey => isBuiltinAgent(agent) && agent !== 'demo';

/** An ACP sign-in method as FriedLiver offers it (agent-core signInMethods). */
export interface MethodView {
  id: string;
  name: string;
  description?: string;
  kind: 'browser' | 'terminal' | 'key';
}

/** Which identity the agent says it runs as (its `_auth/status_update`), as agent-core checked it. */
export interface Identity {
  /** none, account, api_key, external or gateway. */
  kind: string;
  label: string;
  detail?: string;
  email?: string;
  plan?: string;
  organization?: string;
}

/**
 * What FriedLiver last learned about an agent's sign-in, kept in the user's
 * globalState so showing it never starts the agent. Only Check, Refresh, a
 * sign-in or sign-out, or a chat's session with that agent change it.
 */
export interface AccountRecord {
  status: SignInState;
  /** When it was learned, ms since the epoch. */
  at: number;
  /** The adapter's version, and what to do when it is too old. */
  version?: string;
  update?: string;
  message?: string;
  /** The sign-in methods the agent offered (ACP authMethods). */
  methods?: MethodView[];
  identity?: Identity;
  /** The method last used to sign in from FriedLiver, by name. */
  via?: string;
  /** The agent signs out itself (ACP `logout`). */
  logout?: boolean;
}

const MAX_METHODS = 12;

/**
 * Folds what was just learned into the record. An identity the agent reports
 * decides the status (it comes after a sign-in or sign-out); one from before a
 * new status is dropped when the agent is gone or signed out.
 */
export function noteAccount(prev: AccountRecord | undefined, patch: Partial<AccountRecord>, at = Date.now()): AccountRecord {
  const next: AccountRecord = { ...prev, status: prev?.status ?? 'needs-sign-in', ...patch, at };
  if (patch.methods) next.methods = patch.methods.slice(0, MAX_METHODS);
  if (patch.identity) {
    next.status = patch.identity.kind === 'none' ? 'needs-sign-in' : 'signed-in';
    delete next.message;
  } else if (patch.status) {
    // A check's answer wins over an identity that says otherwise.
    const stale = patch.status === 'signed-in' ? prev?.identity?.kind === 'none' : prev?.identity?.kind !== 'none';
    if (stale) delete next.identity;
    if (!('message' in patch)) delete next.message;
  }
  if (patch.version !== undefined && !('update' in patch)) delete next.update;
  if (next.status === 'not-installed') {
    delete next.methods;
    delete next.version;
    delete next.update;
  }
  return next;
}

// ---- API keys and other credentials FriedLiver keeps for an agent ----

export interface KeyField {
  /** The environment variable the agent gets it as. */
  env: string;
  label: string;
  /** Kept in SecretStorage and never shown again; other fields show their value. */
  secret: boolean;
  placeholder?: string;
}

export interface KeySetup {
  id: 'apiKey' | 'vertex';
  name: string;
  description: string;
  fields: KeyField[];
  /** Any one group, all filled in, is enough. Default: every field. */
  requires?: string[][];
  /** Variables that come with it, not typed in. */
  fixed?: Record<string, string>;
  /** The agent's own ACP method for this, called after the key is saved so the agent records the choice. */
  acpMethods: string[];
}

export const KEY_SETUPS: Record<VendorKey, KeySetup[]> = {
  claude: [
    {
      id: 'apiKey',
      name: 'Anthropic API key',
      description: 'A key from the Anthropic Console, billed per use. Claude prefers it over a subscription login.',
      fields: [{ env: 'ANTHROPIC_API_KEY', label: 'API key', secret: true }],
      acpMethods: [],
    },
  ],
  codex: [
    {
      id: 'apiKey',
      name: 'OpenAI API key',
      description: 'A key from the OpenAI platform, billed per use.',
      fields: [{ env: 'OPENAI_API_KEY', label: 'API key', secret: true }],
      acpMethods: ['api-key', 'openai-api-key'],
    },
  ],
  gemini: [
    {
      id: 'apiKey',
      name: 'Gemini API key',
      description: 'A key from Google AI Studio, for the Gemini Developer API.',
      fields: [{ env: 'GEMINI_API_KEY', label: 'API key', secret: true }],
      acpMethods: ['gemini-api-key'],
    },
    {
      id: 'vertex',
      name: 'Vertex AI',
      description:
        'Your Google Cloud project and location, with gcloud application-default credentials on this machine, or a Vertex AI API key (express mode).',
      fields: [
        { env: 'GOOGLE_CLOUD_PROJECT', label: 'Project ID', secret: false, placeholder: 'my-project' },
        { env: 'GOOGLE_CLOUD_LOCATION', label: 'Location', secret: false, placeholder: 'us-central1' },
        { env: 'GOOGLE_API_KEY', label: 'Vertex AI API key (express mode)', secret: true },
      ],
      requires: [['GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION'], ['GOOGLE_API_KEY']],
      fixed: { GOOGLE_GENAI_USE_VERTEXAI: 'true' },
      acpMethods: ['vertex-ai'],
    },
  ],
  // agy signs in with Google itself; its API-key mode lives in its own settings.json, which FriedLiver never edits.
  antigravity: [],
  // Copilot CLI reads GH_TOKEN (then GITHUB_TOKEN): https://github.com/github/copilot-cli#authenticate-with-a-personal-access-token-pat
  copilot: [
    {
      id: 'apiKey',
      name: 'GitHub token',
      description: 'A fine-grained personal access token with the Copilot Requests permission, from github.com/settings/personal-access-tokens.',
      fields: [{ env: 'GH_TOKEN', label: 'Token', secret: true }],
      acpMethods: [],
    },
  ],
  // OpenCode Zen's key (https://opencode.ai/docs/zen/); the free Zen models need none.
  opencode: [
    {
      id: 'apiKey',
      name: 'OpenCode Zen API key',
      description: 'A key from opencode.ai/auth, for OpenCode Zen’s paid models. Its free models work without one.',
      fields: [{ env: 'OPENCODE_API_KEY', label: 'API key', secret: true }],
      acpMethods: [],
    },
  ],
};

export function keySetup(agent: AgentKey, id: unknown): KeySetup | undefined {
  return isVendor(agent) ? KEY_SETUPS[agent].find((s) => s.id === id) : undefined;
}

const PLAIN_VALUE = /^[\w.:@/-]{1,200}$/;
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** A typed-in value FriedLiver will keep: one line, no control characters; non-secret ones plain words only. */
export function validKeyValue(field: KeyField, value: string): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  if (v.length > 4096 || CONTROL.test(v)) return 'One line, without control characters.';
  if (!field.secret && !PLAIN_VALUE.test(v)) return 'Letters, digits and . - _ : / @ only.';
  return undefined;
}

/** Whether the values are enough for the setup, e.g. Vertex AI's project and location, or its key. */
export function setupComplete(setup: KeySetup, values: Record<string, string | undefined>): boolean {
  const groups = setup.requires ?? [setup.fields.map((f) => f.env)];
  return groups.some((g) => g.every((env) => !!values[env]?.trim()));
}

/** The environment the agent gets for a saved setup: its fields and its fixed variables. */
export function setupEnv(setup: KeySetup, values: Record<string, string | undefined>): Record<string, string> {
  if (!setupComplete(setup, values)) return {};
  const env: Record<string, string> = {};
  for (const f of setup.fields) {
    const v = values[f.env]?.trim();
    if (v) env[f.env] = v;
  }
  return { ...env, ...setup.fixed };
}

/** The agent's offered ACP method that goes with a setup, if it offers one. */
export function acpMethodFor(setup: KeySetup, offered: MethodView[] | undefined): string | undefined {
  return offered?.find((m) => setup.acpMethods.includes(m.id))?.id;
}

/**
 * The sign-in methods a card offers: the agent's browser and terminal methods.
 * Its key methods are covered by FriedLiver's key setups; one FriedLiver has
 * no setup for (a custom gateway) isn't offered.
 */
export function signInMethodsFor(offered: MethodView[] | undefined): MethodView[] {
  return (offered ?? []).filter((m) => m.kind !== 'key');
}

/** A method id the page may ask for: one the agent offered, by id. */
export function offeredMethod(offered: MethodView[] | undefined, methodId: string): MethodView | undefined {
  return offered?.find((m) => m.id === methodId);
}

// ---- The agents' own CLIs ----

export interface CliLine {
  /** Typed into a terminal; FriedLiver's own constant, plain characters only. */
  command: string;
  /** What to do once it runs, for a CLI that signs in or out from inside. */
  then?: string;
  /** The same by itself, in versions whose --help lists `has`: it opens the browser and ends once signed in. */
  direct?: { command: string; has: RegExp };
}

export interface CliAccount {
  /** Absent when FriedLiver doesn't offer the CLI's own sign-in (Gemini: Google login lives in Antigravity). */
  signIn?: CliLine;
  signOut: CliLine;
  note: string;
}

/** Each vendor's own CLI login, for a terminal; FriedLiver never deletes a CLI's files itself. */
export const CLI_ACCOUNTS: Record<VendorKey, CliAccount> = {
  claude: {
    signIn: { command: 'claude auth login' },
    signOut: { command: 'claude auth logout' },
    note: 'Claude Code’s CLI. FriedLiver’s Claude adapter uses the same login.',
  },
  codex: {
    signIn: { command: 'codex login' },
    signOut: { command: 'codex logout' },
    note: 'The Codex CLI (npm install -g @openai/codex). codex-acp uses the same login, in ~/.codex.',
  },
  gemini: {
    signOut: { command: 'gemini', then: 'Type /signout, which clears its cached credentials.' },
    note: 'The Gemini CLI itself: the same program FriedLiver runs in ACP mode.',
  },
  antigravity: {
    signIn: { command: 'agy', then: 'Choose Google and finish in the browser, then type /quit.', direct: { command: 'agy login', has: /^\s*login\b/m } },
    signOut: { command: 'agy', then: 'Type /logout, which signs out and clears its saved tokens.' },
    note: 'Google’s Antigravity CLI. It has no ACP mode, so FriedLiver runs it through its own adapter with the same login. It can’t stop to ask, so Manual, Plan and /discuss are talk only (FriedLiver reads the project for it, in a deny-by-default sandbox); Edit automatically and Full auto run it in the project. macOS only for now.',
  },
  copilot: {
    signIn: { command: 'copilot login', then: 'Finish on github.com.' },
    signOut: { command: 'copilot', then: 'Type /logout.' },
    note: 'GitHub Copilot CLI: the same program FriedLiver runs in ACP mode (copilot --acp). Copilot Free includes it with a monthly allowance.',
  },
  opencode: {
    signIn: { command: 'opencode auth login', then: 'Pick a provider and paste its key, or sign in.' },
    signOut: { command: 'opencode auth logout' },
    note: 'OpenCode itself (opencode acp). OpenCode Zen’s free models work without signing in; other providers need their key here or in your environment.',
  },
};

// ---- Default model and effort for new chats ----

/** The model and effort the agent's last session offered (cached per agent), and the user's choices. */
export function modelChoices(d: AgentDefaults | undefined): { model?: SessionOption; effort?: SessionOption; chosen: Record<string, string | boolean> } {
  const options = d?.options ?? [];
  return {
    model: options.find((o) => o.category === 'model' && o.type === 'select'),
    effort: options.find((o) => o.category === 'thought_level' && o.type === 'select'),
    chosen: defaultChoices(d),
  };
}

/**
 * The agent's defaults with what a session just offered: the fresh options
 * replace those of the same category, others are kept (a model list that
 * comes as Gemini's `models` stays when only config options change). Modes
 * aren't kept; the user's choices stay as they are.
 */
export function mergeOffered(prev: AgentDefaults | undefined, fresh: SessionOption[]): AgentDefaults {
  const options = fresh.filter((o) => o.category !== 'mode');
  const kept = (prev?.options ?? []).filter((o) => !options.some((n) => (n.category ?? `id:${n.id}`) === (o.category ?? `id:${o.id}`)));
  return { ...prev, options: [...kept, ...options], chosen: prev?.chosen ?? {} };
}

export type DefaultKey = 'model' | 'thought_level';

/** A default choice the page may set: a value the agent's cached option offers. */
export function validDefault(d: AgentDefaults | undefined, key: DefaultKey, value: string): boolean {
  const option = d?.options.find((o) => optionKey(o) === key);
  return !!option && offers(option, value);
}

// ---- Which agents the pickers show, and their sign-in marks ----

/**
 * Why `agent` can't run on this platform, or undefined when it can. Antigravity runs only inside macOS's sandbox
 * (agyAcp.ts PLATFORM_REFUSAL), so elsewhere it is hidden from pickers and refused by name until a sandbox exists.
 */
export function unavailableOn(agent: AgentKey, platform: string): string | undefined {
  if (agent !== 'antigravity' || platform === 'darwin') return undefined;
  return `Antigravity isn’t available on ${platform === 'win32' ? 'Windows' : 'Linux'} yet: FriedLiver runs it only inside macOS’s sandbox for now.`;
}

/** The agents pickers and menus offer: not the ones this platform can't run; the fake Demo agent only in tests (FRIEDLIVER_TEST_AGENTS=1). */
export function shownAgents(showDemo: boolean, platform: string = process.platform): AgentKey[] {
  return allAgentKeys().filter((a) => (showDemo || a !== 'demo') && !unavailableOn(a, platform));
}

export interface AgentRoster {
  agents: AgentKey[];
  /** The user's custom agents (names and hints, never their commands), so webviews can name them. */
  custom?: CustomAgent[];
  /** The last known sign-in, per agent; absent when never checked. */
  signIn: Partial<Record<AgentKey, SignInState>>;
}

export function rosterOf(showDemo: boolean, records: Partial<Record<AgentKey, AccountRecord>>, platform: string = process.platform): AgentRoster {
  const agents = shownAgents(showDemo, platform);
  const signIn: AgentRoster['signIn'] = {};
  for (const a of agents) if (records[a]) signIn[a] = records[a]!.status;
  const custom = customAgents().map(({ key, id, name, install, signIn: hint, glyph }) => ({ key, id, name, ...(install ? { install } : {}), ...(hint ? { signIn: hint } : {}), ...(glyph ? { glyph } : {}) }));
  return { agents, signIn, ...(custom.length ? { custom } : {}) };
}

/** An agent the Accounts page last found missing: never preselected for a new task. Unchecked agents may be. */
export function installedOrUnknown(roster: AgentRoster, agent: AgentKey): boolean {
  return roster.signIn[agent] !== 'not-installed';
}

/**
 * The agents a new task (or Run on Several Agents) starts with: the last choice, without the ones the
 * Accounts page found not installed; else the first shown agent that is signed in, then the first not
 * known to be missing, then Demo. Picking an agent by hand still works whatever its status.
 */
export function preselectAgents(roster: AgentRoster, saved: readonly AgentKey[]): AgentKey[] {
  const kept = saved.filter((a) => roster.agents.includes(a) && installedOrUnknown(roster, a));
  if (kept.length) return kept;
  const priorityOrder: AgentKey[] = ['antigravity', ...roster.agents.filter((a) => a !== 'antigravity')];
  const first =
    priorityOrder.find((a) => roster.agents.includes(a) && a !== 'demo' && roster.signIn[a] === 'signed-in') ??
    priorityOrder.find((a) => roster.agents.includes(a) && a !== 'demo' && installedOrUnknown(roster, a)) ??
    (roster.agents.includes('demo') ? 'demo' : roster.agents[0]);
  return first ? [first] : [];
}

// ---- The page ----

export interface KeyView {
  id: KeySetup['id'];
  name: string;
  description: string;
  /** Per field: whether it is set, and the value of a non-secret one. */
  fields: { env: string; label: string; secret: boolean; set: boolean; value?: string }[];
  /** Saved and complete, so the agent gets it. */
  active: boolean;
}

export interface AccountCard {
  agent: AgentKey;
  name: string;
  record?: AccountRecord;
  checking?: boolean;
  /** What is going on now (signing in, signing out), shown on the card. */
  busy?: string;
  installCommand?: string;
  signIn: MethodView[];
  keys: KeyView[];
  /** A key variable the editor's own environment already gives the agent, by name only. */
  envKey?: string;
  cli?: CliAccount;
  /** A custom agent's sign-in hint, from the user's own settings. */
  hint?: string;
  /** A custom agent's settings as the form edits them (secret values left out). */
  custom?: AgentDraft;
  /** One sentence: which way of signing in is in use. */
  active?: string;
  model?: SessionOption;
  effort?: SessionOption;
  chosen: Record<string, string | boolean>;
  /** Set when this platform can't run the agent ("macOS only for now"): the card shows only that. */
  unavailable?: string;
}

/** The settings page's sections, in the order of its list. */
export const SETTINGS_SECTIONS = ['agents', 'computer', 'maya', 'rules', 'history', 'general'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
export const isSettingsSection = (v: unknown): v is SettingsSection => (SETTINGS_SECTIONS as readonly unknown[]).includes(v);

/** Where the page is: a section, or in Agents one agent's own page or the form for a new one. */
export interface SettingsPlace {
  section: SettingsSection;
  agent?: AgentKey;
  form?: boolean;
}

/** The plain settings the page changes itself (friedliver.<key>, the user's own), and what each may be. */
export interface PlainSettings {
  'approvals.default': ApprovalLevel;
  'voice.agent': 'auto' | 'claude' | 'codex' | 'gemini' | 'antigravity';
  'voice.companion': boolean;
  'maya.statusBar': boolean;
  'notify.finished': boolean;
  'notify.decisions': boolean;
  'chat.fontSize': number;
}
export type PlainSetting = keyof PlainSettings;
const isBool = (v: unknown) => typeof v === 'boolean';
export const PLAIN_SETTINGS: Record<PlainSetting, (v: unknown) => boolean> = {
  'approvals.default': isApprovalLevel,
  'voice.agent': (v) => ['auto', 'claude', 'codex', 'gemini', 'antigravity'].includes(v as string),
  'voice.companion': isBool,
  'maya.statusBar': isBool,
  'notify.finished': isBool,
  'notify.decisions': isBool,
  'chat.fontSize': (v) => typeof v === 'number' && v >= 10 && v <= 20,
};

/** What the page's buttons run: names only, the commands are the host's (accountsPage.ts). */
export const PAGE_ACTIONS = ['tasks', 'theme', 'phone', 'updates', 'feedback', 'openMaya', 'spendLimit'] as const;
export type PageAction = (typeof PAGE_ACTIONS)[number];

/** The rules files the page may open, by name: the shared ones, an import, or an agent's own at the folder's root. */
export const RULE_FILES = ['personal', 'project', 'memory', 'import', 'CLAUDE.md', 'AGENTS.md', 'GEMINI.md'] as const;
export type RuleFile = (typeof RULE_FILES)[number];
/** The most of the personal rules the page writes (RULES_CAP is what an agent gets). */
export const PERSONAL_RULES_MAX = 100_000;

/** The Rules section's files: your own rules' text, and the open folder's files that agents read. */
export interface RulesView {
  personal: string;
  folder?: string;
  /** Agents' own files that are at the folder's root. */
  files: RuleFile[];
}

export interface AccountsView {
  cards: AccountCard[];
  /** Where the page was last asked to open; `n` is new each time. */
  place?: SettingsPlace & { n: number };
  /** Where links you click open. */
  links: LinkMode;
  /** "Mac & Windows control": the system_* tools' settings. */
  system?: SystemSettingsView;
  /** "Research": how chats look things up (friedliver.research, shared/research.ts). */
  research?: ResearchView;
  /** The custom agents (names and marks only), so the page draws their marks. */
  custom?: CustomAgent[];
  plain?: PlainSettings;
  /** Maya: whether she runs, the hold-to-talk keys, and what hands-free may pay, in words. */
  maya?: { state: MayaState; shortcut: string; spend?: string };
  /** The editor's colour theme and FriedLiver's version, for General. */
  theme?: string;
  version?: string;
}

/** Which way of signing in is in use, as well as FriedLiver can tell without asking the agent. */
export function activeMethod(card: Pick<AccountCard, 'record' | 'keys' | 'envKey' | 'agent'>): string | undefined {
  const id = card.record?.identity;
  if (id && id.kind !== 'none') return [id.label, id.email, id.organization, id.detail].filter(Boolean).join(' · ');
  const key = card.keys.find((k) => k.active);
  if (key) return `${key.name}, saved in FriedLiver`;
  if (card.envKey) return `${card.envKey} from the editor’s environment`;
  if (card.record?.status !== 'signed-in') return undefined;
  if (card.record.via) return `Signed in with ${card.record.via}`;
  return card.agent === 'demo' ? 'No account needed' : `${agentFace(card.agent).name}’s own login (its CLI’s saved credentials)`;
}

// ---- Messages from the page, checked before the host acts on them ----

export type CliWhat = 'install' | 'signIn' | 'signOut';

export type AccountsMessage =
  | { type: 'ready' }
  /** Where links you click open (friedliver.links.openIn). */
  | { type: 'setLinks'; mode: LinkMode }
  /** Starts the agent and a short session: sign-in, version and models. */
  | { type: 'check'; agent: AgentKey }
  /** One of the agent's own browser or terminal methods, by id. */
  | { type: 'signIn'; agent: AgentKey; methodId: string }
  /** The host asks for the values itself; the page never sees a key. */
  | { type: 'setKey'; agent: VendorKey; setup: KeySetup['id'] }
  | { type: 'clearKey'; agent: VendorKey }
  /** The agent's own sign-out (ACP logout). */
  | { type: 'signOut'; agent: AgentKey }
  /** A custom agent has only its install line (from the user's settings). */
  | { type: 'terminal'; agent: LineKey; what: CliWhat }
  | { type: 'copy'; agent: LineKey; what: CliWhat }
  | { type: 'setDefault'; agent: AgentKey; key: DefaultKey; value: string }
  /** friedliver.system.enabled, .fullAutoAllowed, .handsFree, or one tool in .tools (the host confirms Full auto and hands-free). */
  | { type: 'setSystem'; key: 'enabled' | 'fullAutoAllowed' | 'handsFree' | SystemTool; value: boolean }
  /** friedliver.system.appControl (the host confirms turning "Do it" on). */
  | { type: 'setAppControl'; mode: UiMode }
  /** friedliver.system.whileIWork. */
  | { type: 'setWhileIWork'; mode: WorkMode }
  /** friedliver.system.doitOnlyListedSites (turning it off asks first), and friedliver.system.doitSites (the host asks for a site). */
  | { type: 'setDoitOnlyListed'; value: boolean }
  | { type: 'addDoitSite' }
  | { type: 'removeDoitSite'; site: string }
  /** friedliver.system.secondCheck (the host confirms going back to the rules alone). */
  | { type: 'setSecondCheck'; mode: SecondCheck }
  /** friedliver.research.mode, .typedChats, .preferOfficialDocs or .maxPages (shared/research.ts). */
  | { type: 'setResearch'; change: ResearchChange }
  /** friedliver.research.searchUrl: the host asks for the address and checks it. */
  | { type: 'editSearchUrl' }
  /** Shows the "FriedLiver: System Actions" log. */
  | { type: 'systemLog' }
  /** Opens the first-run setup. */
  | { type: 'systemSetup' }
  /** The section on screen: Rules and History are read only while they show. */
  | { type: 'section'; section: SettingsSection }
  /** One plain setting (the host asks before new chats may start on Full auto). */
  | { [K in PlainSetting]: { type: 'setPlain'; key: K; value: PlainSettings[K] } }[PlainSetting]
  | { type: 'run'; what: PageAction }
  /** Opens a rules file in the editor, or takes the agents' own files into the project's rules. */
  | { type: 'openRules'; file: RuleFile }
  | { type: 'savePersonalRules'; text: string }
  /** An "Always allow" taken back; all of them asks first. */
  | { type: 'revokePermission'; id: string }
  | { type: 'revokeAllPermissions' }
  /** History: both ask first. */
  | { type: 'undoAction' }
  | { type: 'clearHistory' }
  /** Writes friedliver.agents.custom (user settings) from the form; `editing` is the id it had. */
  | { type: 'saveAgent'; draft: AgentDraft; editing?: string }
  /** Asks first; the agent's chats stay. */
  | { type: 'removeAgent'; agent: CustomAgentKey }
  /** Starts the program once: ACP initialize and a session, nothing else. */
  | { type: 'testAgent'; draft: AgentDraft; editing?: string };

const METHOD_ID = /^[\w.:-]{1,128}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isWhat = (v: unknown): v is CliWhat => v === 'install' || v === 'signIn' || v === 'signOut';

/**
 * The message if it is well formed and names an agent the page shows (Demo only
 * when shown). The host still checks a method id against what the agent offers
 * and a default against what it last offered.
 */
export function parseAccountsMessage(raw: unknown, shown: readonly AgentKey[]): AccountsMessage | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  const m = raw;
  if (m.type === 'ready' || m.type === 'systemLog' || m.type === 'systemSetup' || m.type === 'revokeAllPermissions' || m.type === 'undoAction' || m.type === 'clearHistory') return { type: m.type };
  if (m.type === 'section') return isSettingsSection(m.section) ? { type: 'section', section: m.section } : null;
  if (m.type === 'setPlain') return typeof m.key === 'string' && Object.hasOwn(PLAIN_SETTINGS, m.key) && PLAIN_SETTINGS[m.key as PlainSetting](m.value) ? ({ type: 'setPlain', key: m.key, value: m.value } as AccountsMessage) : null;
  if (m.type === 'run') return (PAGE_ACTIONS as readonly unknown[]).includes(m.what) ? { type: 'run', what: m.what as PageAction } : null;
  if (m.type === 'openRules') return (RULE_FILES as readonly unknown[]).includes(m.file) ? { type: 'openRules', file: m.file as RuleFile } : null;
  if (m.type === 'savePersonalRules') return typeof m.text === 'string' && m.text.length <= PERSONAL_RULES_MAX ? { type: 'savePersonalRules', text: m.text } : null;
  if (m.type === 'revokePermission') return typeof m.id === 'string' && m.id && m.id.length <= 5000 ? { type: 'revokePermission', id: m.id } : null;
  if (m.type === 'setLinks') return m.mode === 'builtin' || m.mode === 'external' ? { type: 'setLinks', mode: m.mode } : null;
  if (m.type === 'setAppControl') return isUiMode(m.mode) ? { type: 'setAppControl', mode: m.mode } : null;
  if (m.type === 'setDoitOnlyListed') return typeof m.value === 'boolean' ? { type: 'setDoitOnlyListed', value: m.value } : null;
  if (m.type === 'addDoitSite') return { type: 'addDoitSite' };
  if (m.type === 'removeDoitSite') return typeof m.site === 'string' && m.site.length <= 300 ? { type: 'removeDoitSite', site: m.site } : null;
  if (m.type === 'setWhileIWork') return isWorkMode(m.mode) ? { type: 'setWhileIWork', mode: m.mode } : null;
  if (m.type === 'setSecondCheck') return isSecondCheck(m.mode) ? { type: 'setSecondCheck', mode: m.mode } : null;
  if (m.type === 'setResearch') {
    const change = parseResearchChange(m.change);
    return change ? { type: 'setResearch', change } : null;
  }
  if (m.type === 'editSearchUrl') return { type: 'editSearchUrl' };
  if (m.type === 'setSystem') {
    const key = m.key;
    return (key === 'enabled' || key === 'fullAutoAllowed' || key === 'handsFree' || isSystemTool(key)) && typeof m.value === 'boolean' ? { type: 'setSystem', key, value: m.value } : null;
  }
  if (m.type === 'saveAgent' || m.type === 'testAgent') {
    const draft = parseDraft(m.draft);
    const editing = m.editing === undefined ? undefined : typeof m.editing === 'string' && CUSTOM_AGENT_ID.test(m.editing) ? m.editing : null;
    return draft && editing !== null ? { type: m.type, draft, ...(editing ? { editing } : {}) } : null;
  }
  if (m.type === 'removeAgent') return isAgentKey(m.agent) && !isBuiltinAgent(m.agent) ? { type: 'removeAgent', agent: m.agent } : null;
  if (!isAgentKey(m.agent) || !shown.includes(m.agent)) return null;
  const agent = m.agent;
  switch (m.type) {
    case 'check':
    case 'signOut':
      return { type: m.type, agent };
    case 'signIn':
      return typeof m.methodId === 'string' && METHOD_ID.test(m.methodId) ? { type: 'signIn', agent, methodId: m.methodId } : null;
    case 'setKey': {
      const setup = keySetup(agent, m.setup);
      return setup && isVendor(agent) ? { type: 'setKey', agent, setup: setup.id } : null;
    }
    case 'clearKey':
      return isVendor(agent) ? { type: 'clearKey', agent } : null;
    case 'terminal':
    case 'copy':
      return agent !== 'demo' && isWhat(m.what) && (isVendor(agent) || m.what === 'install') ? ({ type: m.type, agent, what: m.what } as AccountsMessage) : null;
    case 'setDefault':
      return (m.key === 'model' || m.key === 'thought_level') && typeof m.value === 'string' && m.value.length > 0 && m.value.length <= 256
        ? { type: 'setDefault', agent, key: m.key, value: m.value }
        : null;
    default:
      return null;
  }
}
