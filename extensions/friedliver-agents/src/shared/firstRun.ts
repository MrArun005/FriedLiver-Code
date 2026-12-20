// First-run setup (docs/SYSTEM-CONTROL.md, "First-run setup"): from install to a working "Hey <character>" in a few
// minutes. The steps, what each needs before Continue, the characters (whose name is the wake word), the choices
// the page sends, and the file the editor and the Companion share the character through. Pure: the host, the page,
// the Companions' tests and this extension's tests agree on it.
import { isUiMode, isWorkMode, type UiMode, type WorkMode } from './appControlMode';
import type { MayaState } from './maya';
import { readyToAct, type PermissionRow, type SetupPlatform } from './setup';

/** The steps, in order. "permissions" is left out when the OS has already granted all of them. */
// No character step (owner, 2026-12-19): Maya is there from the start, under DEFAULT_CHARACTER's look.
export const FLOW_STEPS = ['agent', 'mode', 'work', 'permissions', 'try'] as const;
export type FlowStep = (typeof FLOW_STEPS)[number];
export const isFlowStep = (v: unknown): v is FlowStep => (FLOW_STEPS as readonly unknown[]).includes(v);

/** The agents a voice request can go to (friedliver.voice.agent), in the order the page lists them. */
export const SETUP_AGENTS = ['claude', 'codex', 'gemini', 'antigravity'] as const;
export type SetupAgent = (typeof SETUP_AGENTS)[number];
export const isSetupAgent = (v: unknown): v is SetupAgent => (SETUP_AGENTS as readonly unknown[]).includes(v);
export const AGENT_TITLES: Record<SetupAgent, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity' };

/**
 * The characters that come with the Companion (companion-app/Resources/characters, companion-cross/src/characters,
 * and Cast.names in CompanionCore): the id is the file name, the name is what you say after "Hey".
 */
export const CHARACTERS = [
  { id: 'bolt', name: 'Bolt' },
  { id: 'fox', name: 'Fox' },
  { id: 'jas', name: 'Jas' },
  { id: 'owl', name: 'Owl' },
  { id: 'panda', name: 'Panda' },
  { id: 'skip', name: 'Skip' },
  { id: 'smash', name: 'Smash' },
  { id: 'thunder', name: 'Thunder' },
] as const;
export type CharacterId = (typeof CHARACTERS)[number]['id'];
export const isCharacterId = (v: unknown): v is CharacterId => CHARACTERS.some((c) => c.id === v);
export const characterName = (id: CharacterId): string => CHARACTERS.find((c) => c.id === id)?.name ?? 'FriedLiver';
/**
 * Maya: the name to say instead of the character's ("Maya, open Notepad"), alone or after "Hey". The Companion on
 * Windows and Linux also answers in Maya's voice (companion-cross/src/maya.js). The only name the setup offers, so the
 * shared file never carries free text.
 */
export const MAYA = 'Maya';
/** The look Maya starts with when nobody chose one (the Companion's menu changes it). */
export const DEFAULT_CHARACTER: CharacterId = 'jas';
/** What the person says: "Hey Fox", or "Maya" when the setup chose her name (the Companions' wake.js / Wake.swift say the same). */
export const wakePhrase = (id: CharacterId | undefined, maya = false): string => (maya ? MAYA : `Hey ${id ? characterName(id) : 'FriedLiver'}`);

export interface SetupChoices {
  agent?: SetupAgent;
  character?: CharacterId;
  /** Say "Maya" instead of the character's name (MAYA). */
  maya?: boolean;
  /** friedliver.system.appControl: Careful is recommended first. */
  mode?: UiMode;
  /** friedliver.system.whileIWork. */
  work?: WorkMode;
}

/** An agent's tile: whether it is installed and signed in, as Agents & Accounts last found it. */
export interface AgentTile {
  key: SetupAgent;
  name: string;
  state: 'signed-in' | 'needs-sign-in' | 'not-installed' | 'error' | 'unknown';
  /** Antigravity runs on the Mac only. */
  available: boolean;
}

/** How the try-it task went: each step as it happened, and whether the line was seen in the app. */
export interface TryState {
  status: 'idle' | 'running' | 'passed' | 'failed';
  app?: string;
  steps: { what: string; ok: boolean }[];
  error?: string;
  /** A voice request reached this editor from the Companion while the page was open. */
  voiceHeard?: string;
}

export interface FlowView {
  platform: SetupPlatform;
  /** Linux with its X11 helper (SetupView.linuxControl). */
  linuxControl?: boolean;
  /** The steps for this machine, fixed when the page opened (so granting the last permission does not move them). */
  steps: FlowStep[];
  step: FlowStep;
  choices: SetupChoices;
  agents: AgentTile[];
  rows: PermissionRow[];
  /** When the rows were last asked of the OS (ms). */
  at: number;
  try: TryState;
  /** A permission row whose pane was opened a while ago and is still missing: show the "drag the icon in" hint. */
  dragHint: string[];
  /** Whether the setup was finished before (opened again from the command or the Companion). */
  finished: boolean;
  /** Maya, the Companion: running (linked to this window), installed, or not found (host/maya.ts). */
  maya?: MayaState;
  /** Hands-free (friedliver.system.handsFree, the user's own value) is on. */
  handsFree?: boolean;
}

/** Whether a row still needs the person: missing, or the OS could not say. */
export const needsAction = (r: PermissionRow): boolean => r.state === 'missing' || r.state === 'unknown';

/**
 * The steps for this machine. Linux: only the agent (no app control or voice there yet). Elsewhere every step, except
 * the permissions when each row is already granted ("skip what's already granted").
 */
export function stepsFor(platform: SetupPlatform, rows: PermissionRow[]): FlowStep[] {
  if (platform === 'other') return ['agent'];
  return FLOW_STEPS.filter((s) => s !== 'permissions' || rows.some(needsAction));
}

/** Whether Continue is offered on a step, and why not. Permissions can always be skipped ("Not now"). */
export function canContinue(step: FlowStep, choices: SetupChoices, rows: PermissionRow[]): { ok: boolean; why?: string } {
  switch (step) {
    case 'agent':
      return choices.agent ? { ok: true } : { ok: false, why: 'Pick the agent your voice requests go to.' };
    case 'mode':
      return choices.mode ? { ok: true } : { ok: false, why: 'Pick how much agents do before they ask.' };
    case 'work':
      return choices.work ? { ok: true } : { ok: false, why: 'Pick what agents do while you use the computer.' };
    case 'permissions':
      return readyToAct(rows) ? { ok: true } : { ok: false, why: 'Apps can’t be used until the missing permission is on. You can skip this and come back.' };
    case 'try':
      return { ok: true };
  }
}

/** The step after this one; the last step's next is null (Finish). */
export function nextStep(steps: FlowStep[], step: FlowStep): FlowStep | null {
  const i = steps.indexOf(step);
  return i >= 0 && i < steps.length - 1 ? steps[i + 1] : null;
}

export function prevStep(steps: FlowStep[], step: FlowStep): FlowStep | null {
  const i = steps.indexOf(step);
  return i > 0 ? steps[i - 1] : null;
}

/** The step the page opens on: the first one whose choice is not made yet, else the first. */
export function firstStep(steps: FlowStep[], choices: SetupChoices, finished: boolean): FlowStep {
  if (finished) return steps[0];
  return steps.find((s) => s === 'agent' && !choices.agent) ?? steps[0];
}

/** The agent to suggest: the one already signed in (Claude first), else Claude. */
export function suggestAgent(tiles: AgentTile[]): SetupAgent {
  return tiles.find((t) => t.available && t.state === 'signed-in')?.key ?? 'claude';
}

/** How long after "Open Settings" a row that is still missing gets the "drag the app into the list" hint. */
export const DRAG_HINT_MS = 4000;
/** The Mac lists where an app can be added by hand (+ or a drag): Accessibility and Screen Recording. */
export const DRAGGABLE: readonly string[] = ['accessibility', 'screen'];

/**
 * Which rows show the drag hint: on the Mac, a row the person opened the pane for, that macOS still says is missing
 * after DRAG_HINT_MS (most often because FriedLiver is not in its list yet), and only for lists that take a drag.
 */
export function dragHints(platform: SetupPlatform, rows: PermissionRow[], opened: Record<string, number>, now: number): string[] {
  if (platform !== 'mac') return [];
  return rows.filter((r) => DRAGGABLE.includes(r.key) && r.state === 'missing' && opened[r.key] !== undefined && now - opened[r.key] >= DRAG_HINT_MS).map((r) => r.key);
}

/**
 * The tools that act inside apps (off until the user turns them on) which choosing a mode turns on: reading and using
 * controls, keys, the pointer and typing, plans, notes on screen and replies there, arranging windows. Not
 * system_screen (pictures of the whole screen), which stays the person's own choice in Agents & Accounts.
 */
export const SETUP_TOOLS = ['system_ui_read', 'system_ui_act', 'system_ui_keys', 'system_ui_point', 'system_ui_type', 'system_ui_plan', 'system_ui_annotate', 'system_ui_say', 'system_window'] as const;

/** The try-it task's line: typed into a new, unsaved document. */
export const TRY_LINE = 'Hello from FriedLiver: app control works.';
export const TRY_APP: Record<'mac' | 'win', string> = { mac: 'TextEdit', win: 'Notepad' };

export type FlowMessage =
  | { type: 'ready' }
  | { type: 'recheck' }
  | { type: 'go'; step: FlowStep }
  | { type: 'choose'; choices: SetupChoices }
  | { type: 'open'; key: string }
  | { type: 'reveal' }
  /** Open Maya, or where to get her (the host starts only her fixed install, or opens its own fixed page). */
  | { type: 'companion' }
  /** Turn on hands-free: the host runs its command, whose modal still asks. */
  | { type: 'handsFree' }
  | { type: 'checkAgent'; agent: SetupAgent }
  | { type: 'signIn'; agent: SetupAgent }
  | { type: 'try' }
  | { type: 'finish' }
  | { type: 'close' };

const PERMISSION_KEYS = new Set(['accessibility', 'screen', 'microphone', 'speech', 'uia']);

/** The choices from the page, each checked; anything else is dropped. */
export function parseChoices(raw: unknown): SetupChoices {
  if (typeof raw !== 'object' || raw === null) return {};
  const c = raw as Record<string, unknown>;
  return {
    ...(isSetupAgent(c.agent) ? { agent: c.agent } : {}),
    ...(isCharacterId(c.character) ? { character: c.character } : {}),
    ...(typeof c.maya === 'boolean' ? { maya: c.maya } : {}),
    ...(isUiMode(c.mode) ? { mode: c.mode } : {}),
    ...(isWorkMode(c.work) ? { work: c.work } : {}),
  };
}

/** A message from the page, checked: names and keys from fixed lists, never a URL, a path or a command. */
export function parseFlowMessage(raw: unknown): FlowMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case 'ready':
    case 'recheck':
    case 'reveal':
    case 'companion':
    case 'handsFree':
    case 'try':
    case 'finish':
    case 'close':
      return { type: m.type };
    case 'go':
      return isFlowStep(m.step) ? { type: 'go', step: m.step } : null;
    case 'choose': {
      const choices = parseChoices(m.choices);
      return Object.keys(choices).length ? { type: 'choose', choices } : null;
    }
    case 'open':
      return typeof m.key === 'string' && PERMISSION_KEYS.has(m.key) ? { type: 'open', key: m.key } : null;
    case 'checkAgent':
    case 'signIn':
      return isSetupAgent(m.agent) ? { type: m.type, agent: m.agent } : null;
    default:
      return null;
  }
}

// ---- The file the editor and the Companion share the character through ----

/**
 * ~/.friedliver/companion/setup.json (0600, in the 0700 folder the voice link uses): the character chosen in either
 * setup and whether the wake word should listen. The newer `at` wins. It names a built-in character only and turns
 * the wake word on or off; it can't approve anything, and the Companion says out loud what it now listens for.
 */
export interface SharedSetup {
  v: 1;
  character: CharacterId;
  wake: boolean;
  at: number;
  by: 'editor' | 'companion';
  /** The name said instead of the character's: only MAYA, else left out. */
  name?: typeof MAYA;
}

export function parseSharedSetup(text: string): SharedSetup | null {
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (v?.v !== 1 || !isCharacterId(v.character) || typeof v.wake !== 'boolean' || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
    return { v: 1, character: v.character, wake: v.wake, at: v.at, by: v.by === 'companion' ? 'companion' : 'editor', ...(v.name === MAYA ? { name: MAYA } : {}) };
  } catch {
    return null;
  }
}

export const sharedSetupText = (s: Omit<SharedSetup, 'v'>): string =>
  JSON.stringify({ v: 1, character: s.character, wake: s.wake, at: s.at, by: s.by, ...(s.name === MAYA ? { name: MAYA } : {}) });
