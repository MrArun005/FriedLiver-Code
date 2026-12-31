// "Maya uses the computer like you" (friedliver.voice.mode "likeAPerson", the default). The owner, 2026-12-20: "I want
// Maya to use the computer like me. The AI model should just be a person who clicks, not someone who researches. If I
// ask you to find out something, you should open the official docs, find it there, and continue the task from where
// you felt stuck." So a chat voice starts works only through the screen, with FriedLiver's system_* tools, where the
// person can watch: it never uses its own web search, web fetch, shell, file tools or sub-agents for the request, and
// when it is stuck it opens the official documentation in the person's browser, reads it there, records what it
// learned (task_checkpoint) and goes back to the app. Pure: what is allowed, what is said; the host enforces it
// (core.ts, bridgeRequests.ts, system.ts). See docs/VOICE.md, "Maya uses the computer like you".
import type { Checkpoint } from './model';

/**
 * friedliver.voice.mode: `likeAPerson` (the default), only on screen as above; `agent`, a voice chat works as a typed
 * one does (its own tools: files, commands, the web), as before. FriedLiver does not act on its own windows, and the
 * editor is one of them, so changing code in a project by voice needs `agent`.
 */
export type VoiceMode = 'likeAPerson' | 'agent';

/** The setting's value as a mode: anything but "agent" is like a person (the default). */
export function voiceModeOf(v: unknown): VoiceMode {
  return v === 'agent' ? 'agent' : 'likeAPerson';
}

/** What works with nothing to see on the screen: for the background only. */
const UNSEEN: ReadonlySet<string> = new Set(['system_files', 'system_table', 'system_document', 'system_setting', 'system_shortcut', 'system_notify']);

/** The FriedLiver tools a like-a-person chat keeps: the ones that work on the screen, and its progress notes. */
export function screenTool(tool: string): boolean {
  return tool.startsWith('system_') || tool === 'task_checkpoint' || MAYA_ONLY.includes(tool) || LOOK_UP.includes(tool);
}

/** Tools of hers alone: FriedLiver itself, and what she learned. No other chat is offered them, and none may use them. */
export const MAYA_ONLY: readonly string[] = ['maya_friedliver', 'maya_learned'];
/** Looking something up in FriedLiver's own browser: opening and reading, never pressing or typing there. */
export const LOOK_UP: readonly string[] = ['browser_open', 'browser_snapshot', 'browser_back'];

/**
 * Whether a tool works with nothing to see: files, tables, documents and settings changed directly. The owner,
 * 2026-12-31: "it should use the laptop like I use it", not "behind, like black magic", and "don't remove a thing, if I
 * ask it to work in the background how will it do it?". So a like-a-person chat has them all, and uses these only while
 * it works in the background (SystemControl.personMode).
 */
export const behindTheScenes = (tool: string): boolean => UNSEEN.has(tool);

/** Said to the agent for one of those while it works in front. */
export const inFrontRefusal = (tool: string): string =>
  `FriedLiver did not run ${tool}: you are working in front of the person, who wants to see it done. Do it in the app itself (Finder or File Explorer, the spreadsheet or document app, System Settings) with system_open and system_ui_plan. ${tool} works once they ask for the background.`;

/** Said to the agent for a FriedLiver tool that does not work on the screen (the index, the built-in browser, other chats, memory). */
export function screenOnlyRefusal(tool: string): string {
  return `FriedLiver refused ${tool}: in this spoken request Maya works only on the screen, as the person would. Use the system_* tools on what is on screen; to look something up, open the official docs with system_open (url) and read them with system_ui_read.`;
}

/** Said to the agent when its own tool would act off screen (a file read or write, a command, a web fetch or search). */
export const OFF_SCREEN_REFUSAL =
  'FriedLiver refused this: in this spoken request Maya works only on the screen, as the person would, so your own file, command, web and search tools are off. Use the system_* tools on what is on screen. To look something up, open the official documentation with system_open (url) in the person\'s browser, read it with system_ui_read, record what you learned with task_checkpoint and go back to the app. If the request needs files edited or commands run, say so in one sentence: setting Voice: Mode to "agent" lets you do it.';

/** The chat's line for such a request, refused without a card. */
export const OFF_SCREEN_AUTO = 'Refused: by voice, Maya works only on the screen';

/**
 * The tool kinds (ACP ToolKind) that act off the screen: an agent's permission request of one of these, in a
 * like-a-person chat, is refused before any rule, level or card (core.ts askPermission). `think`, `switch_mode` and
 * `other` go on as before: FriedLiver's own tools come as those, and they are checked by FriedLiver anyway.
 */
export const OFF_SCREEN_KINDS: ReadonlySet<string> = new Set(['read', 'edit', 'delete', 'move', 'search', 'execute', 'fetch']);

/**
 * Whether a permission request is for one of FriedLiver's screen tools, by its tool name however the agent prefixes it
 * (mcp__friedliver__system_open, friedliver.system_open) or, where the name is not known, by a title that names the
 * tool and FriedLiver ("system_ui_read (friedliver MCP Server)"). Such a request is let through to FriedLiver, which
 * checks the call itself (bridgeRequests.ts).
 */
export function friedLiverScreenToolName(name: string | undefined, title?: string): boolean {
  return [name, title].some((text) => !!text && /friedliver/i.test(text) && (text.match(/system_[a-z_]+|task_checkpoint|maya_[a-z_]+|browser_[a-z_]+/g) ?? []).some(screenTool));
}

/** The same for a page she reads in FriedLiver's browser (FriedLiver itself asks where that page needs it, bridgeRequests.ts), and for the note of how far she is. */
export const ownLookUp = (name: string | undefined): boolean => [...LOOK_UP, 'task_checkpoint'].some((t) => name === `mcp__friedliver__${t}`);

/** Whether a tool is one of the app-control tools of the server FriedLiver gives the chat, by its exact name; not one of another server called much the same. */
export const ownAppTool = (name: string | undefined): boolean => !!name && /^mcp__friedliver__(?:system_|maya_)[a-z_]+$/.test(name);

/**
 * Whether a tool is FriedLiver's own: by its name; without one, by a title that names FriedLiver and a tool
 * ("browser_open (friedliver MCP Server)"), not one that only has the word in an address or a search.
 */
export function friedLiverToolName(name: string | undefined, title?: string): boolean {
  if (name) return /friedliver/i.test(name);
  return !!title && /friedliver/i.test(title) && !/https?:/i.test(title) && /[a-z]_[a-z]/.test(title);
}

/** How the agent names a look-up and the way back in task_checkpoint's `done` (LIKE_A_PERSON_BRIEF): the Companion's chip says them. */
export const LOOKING_UP = 'Looking it up:';
export const BACK_TO = 'Back to:';
/** How the agent names a web search it opened on screen (shared/research.ts researchSteps): the chip says it too. */
export const SEARCHING = 'Searching:';

const CHIP = 80;
function chipLine(text: string): string {
  // eslint-disable-next-line no-control-regex
  const flat = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > CHIP ? `${flat.slice(0, CHIP - 1)}…` : flat;
}

/**
 * What the Companion's chip says a like-a-person task is doing, from its latest look-up note: "Looking it up in
 * docs.python.org…" while it reads the docs, "Searching: freeze top row excel…" while it reads a search page it
 * opened (friedliver.research), "Back to Set the column width" once it went back. Undefined when its latest note is
 * none of those, or names nothing.
 */
export function lookupChip(progress: readonly Checkpoint[] | undefined): string | undefined {
  for (let i = (progress?.length ?? 0) - 1; i >= 0; i--) {
    const done = progress![i].done.trim();
    const starts = (prefix: string) => done.toLowerCase().startsWith(prefix.toLowerCase());
    if (starts(LOOKING_UP)) {
      const site = chipLine(done.slice(LOOKING_UP.length));
      return site ? `Looking it up in ${site}…` : undefined;
    }
    if (starts(SEARCHING)) {
      const words = chipLine(done.slice(SEARCHING.length));
      return words ? `${SEARCHING} ${words}…` : undefined;
    }
    if (starts(BACK_TO)) {
      const step = chipLine(done.slice(BACK_TO.length));
      return step ? `Back to ${step}` : undefined;
    }
  }
  return undefined;
}
