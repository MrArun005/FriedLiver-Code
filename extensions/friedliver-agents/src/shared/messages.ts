// Messages between the webviews and the extension host. Webview content is
// treated as untrusted: every message is checked here before it is acted on.
import type { FileChanges } from './diff';
import { isSettingsSection, type AgentRoster, type SettingsSection } from './accounts';
import { isAgentKey, type Action, type AgentKey, type AppState, type CodeRef, type NoticeAction } from './model';
import type { DictationUpdate } from './dictation';
import type { DiscussLayout } from './discussView';
import type { ImageStoreInfo, OutsideImages } from './gallery';
import { linkTarget } from './links';
import { cleanGrant, isGrant, type Grant } from './permissions';
import { isApprovalLevel, type AgentDefaults, type ApprovalLevel } from './session';
import { typeable } from './steps';
import type { SubagentDetail } from './subagentDetail';
import { isRoleKey, type CrewMember, type RoleKey } from './workforce';

/** Choices for a new task's agents, per agent: optionKey → value (see session.ts). */
export type TaskChoices = Partial<Record<AgentKey, Record<string, string | boolean>>>;

export interface Attachment {
  name: string;
  mimeType: string;
  /** Base64 without the data: prefix, as ACP image blocks want it. */
  data: string;
}

export type WebviewMessage =
  | { type: 'ready' }
  /** The person is in a chat's message box (focused it or typed): a "finished" notification over it goes. */
  | { type: 'composerActive' }
  /** The Command Center (named agents, docs/WORKFORCE.md): a command for an agent, by its id or by a name in the words. */
  | { type: 'crewCommand'; text: string; to?: string }
  | { type: 'crewAct'; id: string; act: 'stop' | 'pause' | 'resume' | 'open' | 'remove' }
  | { type: 'crewAdd'; name: string; role: RoleKey; agent?: AgentKey }
  /** `text`: what it is asked first (the start screen's box). */
  | { type: 'newChat'; agent: AgentKey; text?: string }
  | { type: 'select'; chatId: string }
  /** `refs`: code from the editor the message is about (Add Selection to Chat); optional. */
  | { type: 'send'; chatId: string; text: string; images: Attachment[]; refs?: CodeRef[] }
  | { type: 'stop'; chatId: string }
  | { type: 'permission'; requestId: string; optionId: string | null }
  | { type: 'review'; reviewId: string; action: 'open' | 'accept' | 'reject' }
  | { type: 'command'; commandId: string; approve: boolean }
  | { type: 'undo'; chatId: string; turnId: string }
  /** Rewind the chat to before a message (its checkpoint); without `turnId`, pick one from the chat's checkpoints. */
  | { type: 'rewind'; chatId: string; turnId?: string }
  | { type: 'notice'; chatId: string; action: NoticeAction }
  /** `chatId` (optional): the composer the images go to. */
  | { type: 'attach'; chatId?: string; /** A picture of a window the person picks, not a file. */ window?: true }
  /** Opens System Settings › Keyboard › Dictation (the mic's hint links there). */
  | { type: 'dictationSettings' }
  /** The composer's "Microphone settings", after the mic found no microphone or was refused. */
  | { type: 'micSettings' }
  /** The composer's mic: start (`on`) or stop dictating into that chat's message box. */
  | { type: 'dictate'; chatId: string; on: boolean }
  /** A step's image: the host answers with imageSrc when the webview may show it. */
  | { type: 'imageSrc'; path: string }
  /** Opens an image in the editor's image preview, beside the chat. */
  | { type: 'openImage'; path: string }
  /** A gallery thumbnail (at most 320px): the host answers with imageThumb, after the same checks as imageSrc. */
  | { type: 'imageThumb'; path: string }
  /** Shows an image file in Finder (the system's file manager). */
  | { type: 'revealImage'; path: string }
  /** Done looking at one chat's images (`chatId`) or every image: they hide now, their copies and temp originals go on imagesCommit. */
  | { type: 'imagesDone'; chatId?: string }
  /** Brings back what the last imagesDone hid, before it is committed. */
  | { type: 'imagesUndo' }
  /** The undo time is over: delete what the last imagesDone hid. */
  | { type: 'imagesCommit' }
  /** Pin a gallery image (by its key) so Done looking and the storage limits keep it. */
  | { type: 'imagePin'; key: string; pinned: boolean }
  /** `line`/`endLine` (1-based, optional) select those lines, for a code reference. */
  | { type: 'openFile'; path: string; line?: number; endLine?: number }
  /** A web link you clicked: where it opens is the friedliver.links.openIn setting, the other way with Cmd/Ctrl. */
  | { type: 'openLink'; url: string; modifier: boolean }
  /** A step's input or output, or an agent's text, in an editor tab of its own (word-wrapped, see package.json). */
  | { type: 'openText'; text: string }
  /** `choices` and `approval` (optional): the agent's model, effort and approval level for the task. */
  | { type: 'createTask'; agent: AgentKey; prompt: string; worktree: boolean; choices?: TaskChoices; approval?: ApprovalLevel; images?: Attachment[] }
  /** `item` (optional): a transcript item to scroll to, e.g. a subagent's tool call. */
  | { type: 'openChat'; chatId: string; item?: string }
  | { type: 'merge'; chatId: string }
  | { type: 'removeWorktree'; chatId: string }
  | { type: 'moveToCenter' }
  | { type: 'openTasks' }
  /** The Welcome page (COMPONENTS.md v2 §2.38): open a folder, clone one, or open the host's recent entry by its index. */
  /** `task`: a task typed with no folder open, started once the folder is (the Welcome page's "Open folder"). */
  | { type: 'openFolder'; task?: { agent: AgentKey; prompt: string } }
  | { type: 'cloneRepo' }
  | { type: 'openRecent'; index: number }
  /** The Agent Manager on its Inbox: everything any agent waits on. */
  | { type: 'openInbox' }
  /** The images from every chat, in the task window. */
  | { type: 'openImages' }
  /** The Agents page: every agent running now, side by side, and the named ones. */
  | { type: 'openAgents' }
  /** Maya's menu: open or get her, hands-free, her spending limit. */
  | { type: 'maya' }
  /** The mic beside a new task: Maya, opened when she is not running. */
  | { type: 'talk' }
  /** Search over tasks, files and things to do. */
  | { type: 'search' }
  /** The start page: “New task” in the side bar. */
  | { type: 'home' }
  // Connections between chats and agents.
  /** Continue this chat with another agent: in the chat it handed off to before, or with `fresh` a new one. */
  | { type: 'handoff'; chatId: string; agent: AgentKey; fresh?: boolean }
  /** Ask another agent from this chat; its reply comes back here. A message starting "@gemini" does the same. `fresh` asks in a new chat. */
  | { type: 'consult'; chatId: string; agent: AgentKey; text: string; fresh?: boolean }
  /** /discuss: this chat's agent and `participants` (agents, each on `model` when named) talk `text` through, then sum it up (host/discuss.ts). */
  | { type: 'discuss'; chatId: string; participants: { agent: AgentKey; model?: string }[]; text: string }
  /** A discussion card's buttons: Stop, Continue discussing, Carry out with `agent` (a participant's key, "claude/opus"); `point`: the user's point, heard from the next round. */
  | { type: 'discussion'; id: string; act: 'stop' | 'continue' | 'carry' | 'point'; agent?: string; text?: string }
  /** Forward each finished turn of `from` to the chat `to`. */
  | { type: 'pipe'; from: string; to: string }
  | { type: 'unlink'; linkId: string }
  /** Send `fromChatId`'s last reply to `toChatId` as a message, e.g. a consultant's answer back to the main chat. */
  | { type: 'forward'; fromChatId: string; toChatId: string }
  /** The same task on several agents at once, each in its own worktree when asked, to compare. */
  | { type: 'fanout'; agents: AgentKey[]; prompt: string; worktree: boolean; choices?: TaskChoices; approval?: ApprovalLevel }
  /** Answer an agent's request to reach another chat or agent. */
  | { type: 'bridge'; requestId: string; answer: 'allow' | 'allowChat' | 'allowAlways' | 'deny' | 'allowIdle' }
  | { type: 'archive'; chatId: string; archived: boolean }
  | { type: 'star'; chatId: string; starred: boolean }
  | { type: 'showApp'; chatId: string }
  /** Open the shared rules files (sharedRules.ts). */
  | { type: 'openRules' }
  /** Show the FriedLiver Agents log, where every error notice is also written. */
  | { type: 'showLog' }
  /** Ask for a new name; a name you give stays put. */
  | { type: 'renameChat'; chatId: string }
  /** Stop and forget a chat. */
  | { type: 'removeChat'; chatId: string }
  /** Show what a task changed: its worktree branch against the main checkout, or the files it touched. */
  /** `here`: to read beside the chat (it answers with `changes`); else in the editor. */
  | { type: 'viewChanges'; chatId: string; here?: true }
  // Session settings and approvals.
  /** Set one of the chat's session settings (model, effort, mode, Fast…) to a value its agent offers. */
  | { type: 'setOption'; chatId: string; optionId: string; value: string | boolean }
  /** FriedLiver's approval level for the chat. Full auto asks once to confirm. */
  | { type: 'approval'; chatId: string; level: ApprovalLevel }
  | { type: 'plan'; chatId: string; on: boolean }
  /** A read-only diff of what a permission request would write to `path`. */
  | { type: 'permissionDiff'; requestId: string; path: string }
  /** Always allow a command from now on (after a confirmation), and allow this one. */
  | { type: 'allowAlways'; requestId?: string; commandId?: string; grant: Grant }
  /** Stop a routine request's auto-allow countdown. */
  | { type: 'stopAuto'; id: string }
  /** Opens Settings, Rules: every remembered "Always allow". */
  | { type: 'managePermissions' }
  | { type: 'reviewAll'; chatId: string; action: 'accept' | 'reject' }
  /** A queued message: drop it, send it now into the running turn, or (an agent that can't take that) stop the turn and send it. */
  | { type: 'unqueue'; chatId: string; id: string }
  | { type: 'steer'; chatId: string; id: string }
  | { type: 'stopAndSend'; chatId: string; id: string }
  | { type: 'copy'; text: string }
  /** Puts code from a reply into the active editor at the cursor. */
  | { type: 'insert'; text: string }
  /**
   * Types a command the chat showed in full (a step's command, a shell block in a reply) into a new
   * terminal and runs it, because the user clicked Run. The host runs only what the chat showed.
   * `cwd` (optional): the folder the step ran in; the host uses it only inside the workspace.
   */
  | { type: 'runInTerminal'; chatId: string; command: string; cwd?: string }
  /** An answer to an agent's form, or declining it; the host checks it against what was asked. */
  | { type: 'answerQuestion'; requestId: string; action: 'accept' | 'decline'; values?: Record<string, string | number | boolean | string[]> }
  /** Files matching what follows "#" in the composer, for the picker. */
  | { type: 'findFiles'; chatId: string; query: string }
  /** Claude Code, Cline, Roo Code, Kilo Code or Continue, from the extension gallery. */
  | { type: 'otherAgents' }
  /** Agents & Accounts on its "Add an agent" form (the last item of every agent picker). */
  | { type: 'addAgent' }
  /** Agents & Accounts, on the agent's card when given. */
  | { type: 'openAccounts'; agent?: AgentKey; section?: SettingsSection }
  /** Settings put away, from its list in the side bar: back to the tasks. */
  | { type: 'closeSettings' }
  /** The files and the code, the agent beside them. */
  | { type: 'moveToSide' }
  /** Continue a Claude Code session started outside FriedLiver in a new chat. */
  | { type: 'openClaudeSession'; sessionId: string }
  /** Follow that session's subagent for the Manager's detail sheet (subagentDetail updates); without ids, stop. */
  | { type: 'watchSubagent'; sessionId?: string; id?: string };

/** A page of FriedLiver's own, as the side bar's list marks it. */
export type PageAt = 'home' | 'tasks' | 'images';

export type HostMessage =
  /** `defaults` (optional): each agent's last known options and the user's last choices. */
  | { type: 'snapshot'; state: AppState; selected?: string; now: number; defaults?: Partial<Record<AgentKey, AgentDefaults>>; /** The level a new task starts on. */ start?: ApprovalLevel; roster?: AgentRoster; discussLayout?: DiscussLayout }
  | { type: 'defaults'; defaults: Partial<Record<AgentKey, AgentDefaults>>; start?: ApprovalLevel }
  | { type: 'action'; action: Action }
  /** Several actions in order; the host batches them when agents stream fast. */
  | { type: 'actions'; actions: Action[] }
  | { type: 'select'; chatId: string }
  /** The side bar's list: whether Maya listens, and the page on screen. */
  | { type: 'around'; listening: boolean; page?: PageAt }
  /** Settings is on screen, on this section: the side bar shows its sections in place of the chats; none, the chats. */
  | { type: 'settingsNav'; at?: SettingsSection }
  | { type: 'attached'; images: Attachment[]; chatId?: string }
  /** `src` (a data: URI the host vetted) only when the image may be shown; else the webview shows its name. */
  | { type: 'imageSrc'; path: string; src?: string }
  /** What a chat changed, asked for with viewChanges `here`. */
  | { type: 'changes'; chatId: string; files: FileChanges[] }
  /** The same for a gallery thumbnail. */
  | { type: 'imageThumb'; path: string; src?: string }
  /** Workspace files for the "#" picker, relative to the chat's folder. */
  | { type: 'foundFiles'; chatId: string; query: string; files: string[] }
  | { type: 'reveal'; chatId: string; id: string }
  /** Put a code reference into that chat's composer, to go with the next message. */
  | { type: 'addRef'; chatId: string; ref: CodeRef }
  /** The workspace's Claude Code sessions FriedLiver didn't start, for the Manager. */
  | { type: 'claudeSessions'; sessions: ClaudeSession[] }
  /** The images those sessions read or took, for the Images view. */
  | { type: 'claudeImages'; sessions: OutsideImages[] }
  /** The followed subagent's brief, steps, token use and report: what changed since the last one. */
  | { type: 'subagentDetail'; detail: SubagentDetail }
  /** FriedLiver's image copies: the space they use, and which gallery images are pinned or hidden. */
  | { type: 'imageStore'; store: ImageStoreInfo }
  /** The mic's state for that chat's composer, or the words heard so far (see shared/dictation.ts). */
  | ({ type: 'dictation'; chatId: string } & DictationUpdate)
  /** Which agents pickers offer (Demo only when shown) and each one's last known sign-in. */
  | { type: 'roster'; roster: AgentRoster }
  /** friedliver.discuss.layout changed: open discussion cards redraw in it. */
  | { type: 'discussLayout'; layout: DiscussLayout }
  /** The Agent Manager turns to its Inbox (FriedLiver: Open Decision Inbox). */
  | { type: 'showInbox' }
  | { type: 'showImages' }
  | { type: 'showList' }
  /** The Welcome page's recent folders, newest first (the webview answers with an index, never a path). */
  | { type: 'recent'; items: RecentFolder[] }
  /** A task was started with no folder open: the Welcome page keeps the words and offers Open folder. */
  | { type: 'needFolder' }
  /** The named agents, with each one's folder as shown and agent's name; `screen`: who uses the screen and who waits. */
  | { type: 'crew'; members: CrewMember[]; folders: Record<string, string>; agents: Record<string, string>; screen?: { holder?: string; waiting: string[] }; said?: string }
  /** Words typed elsewhere (the built-in Agents window FriedLiver replaces) for the Welcome page's Describe-a-task box. */
  | { type: 'draft'; text: string };

export interface RecentFolder {
  name: string;
  /** For display: the home folder shortened to ~. */
  path: string;
  /** The folder open in this window. */
  current?: boolean;
}

/** A Claude Code session started outside FriedLiver (the CLI or the Claude Code extension), read-only. */
export interface ClaudeSession {
  id: string;
  /** The workspace folder it ran in. */
  cwd: string;
  /** Its folder's name, in a window with no folder: there the Manager lists every project's recent sessions, grouped by this. */
  project?: string;
  title: string;
  /** When its transcript last changed, ms since the epoch. */
  lastActivity: number;
  messages: number;
  /** Its Task/Agent calls and the agents in its subagents/ folder, one entry per agent however often it was resumed. */
  subagents: ClaudeSubagent[];
  /** Idle for over a week: counted under Archived, not on the board. */
  archived?: boolean;
  /** The FriedLiver chat that resumed it but never ran a turn: shown in this card only, and Open reuses it. */
  chatId?: string;
}

/** What the transcripts say about one subagent; the view turns it into a state with the current time (see claudeSubagents). */
export interface ClaudeSubagent {
  /** The Agent/Task call's id. */
  id: string;
  /** What it was asked to do: the call's description. */
  title: string;
  /** Settled: it handed back, a completion notice came after its last step, or its result came back. Absent while it may still run. */
  end?: 'done' | 'failed';
  agentType?: string;
  model?: string;
  /** From its own transcript (subagents/agent-<id>.jsonl), ms since the epoch. */
  startedAt?: number;
  lastActivity?: number;
  /** Its latest record is a reply with no tool call in flight. */
  idle?: boolean;
  /** Its latest tool call, e.g. "Bash · npm test". */
  last?: string;
  tools?: number;
}

export const LIMITS = {
  text: 100_000,
  images: 10,
  /** Base64 characters for one image: about 8 MB of bytes. */
  imageData: 11_200_000,
  path: 4096,
  command: 4096,
  /** Agents one fan-out may start: each vendor once, plus the demo. */
  fanout: 4,
  /** Code references one message may carry. */
  refs: 10,
  /** Highest line number a reference may name. */
  line: 10_000_000,
  /** Text one Copy button may put on the clipboard. */
  copy: 1_000_000,
  /** Session settings one new task may set per agent. */
  choices: 16,
};

export const IMAGE_MIME = /^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/;
const ID = /^[\w.:-]{1,128}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
/** A model's id as agents report them ("opus", "gpt-5.6-terra", "opus[1m]", "models/gemini-3.1-pro"); the host checks it is offered. */
const modelId = (v: unknown): v is string => typeof v === 'string' && /^[\w.:/@+[\]-]{1,128}$/.test(v);

function attachment(v: unknown): Attachment | null {
  if (!isObj(v)) return null;
  const { name, mimeType, data } = v;
  if (!str(name, 256) || typeof mimeType !== 'string' || !IMAGE_MIME.test(mimeType)) return null;
  if (!str(data, LIMITS.imageData) || !data || !BASE64.test(data)) return null;
  return { name, mimeType, data };
}

const line = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= LIMITS.line;

function codeRef(v: unknown): CodeRef | null {
  if (!isObj(v) || !str(v.path, LIMITS.path) || !v.path || !line(v.startLine) || !line(v.endLine) || v.endLine < v.startLine) return null;
  return { path: v.path, startLine: v.startLine, endLine: v.endLine };
}

function noticeAction(v: unknown): NoticeAction | null {
  if (!isObj(v) || !str(v.label, 200)) return null;
  const label = v.label;
  switch (v.do) {
    case 'retry':
      return { label, do: 'retry' };
    case 'compact':
      return { label, do: 'compact' };
    case 'signIn':
      return isAgentKey(v.agent) && id(v.methodId) ? { label, do: 'signIn', agent: v.agent, methodId: v.methodId } : null;
    case 'apiKey':
      return isAgentKey(v.agent) ? { label, do: 'apiKey', agent: v.agent } : null;
    case 'accounts':
      return isAgentKey(v.agent) ? { label, do: 'accounts', agent: v.agent } : null;
    case 'install':
      // Only which agent to install; the host chooses the command itself.
      return isAgentKey(v.agent) && v.agent !== 'demo' ? { label, do: 'install', agent: v.agent } : null;
    case 'setOption':
      // The host sets it only to a value the chat's agent offers.
      return id(v.optionId) && typeof v.value === 'string' && optionValue(v.value) ? { label, do: 'setOption', optionId: v.optionId, value: v.value } : null;
    default:
      return null;
  }
}

const optionValue = (v: unknown): v is string | boolean => typeof v === 'boolean' || (typeof v === 'string' && v.length > 0 && v.length <= 256);

/** Per-agent choices for a new task; the host checks each value against what the agent offers. */
function taskChoices(v: unknown): TaskChoices | null | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) return null;
  const out: TaskChoices = {};
  for (const [agent, values] of Object.entries(v)) {
    if (!isAgentKey(agent) || !isObj(values)) return null;
    const entries = Object.entries(values);
    if (entries.length > LIMITS.choices || !entries.every(([k, val]) => str(k, 128) && k && optionValue(val))) return null;
    out[agent] = Object.fromEntries(entries) as Record<string, string | boolean>;
  }
  return out;
}

function taskExtras(m: Obj): { choices?: TaskChoices; approval?: ApprovalLevel } | null {
  const choices = taskChoices(m.choices);
  if (choices === null || (m.approval !== undefined && !isApprovalLevel(m.approval))) return null;
  return { ...(choices ? { choices } : {}), ...(m.approval !== undefined ? { approval: m.approval as ApprovalLevel } : {}) };
}

/** Returns the message if it is well formed, otherwise null. */
export function parseWebviewMessage(raw: unknown): WebviewMessage | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  const m = raw;
  switch (m.type) {
    case 'crewCommand':
      return str(m.text, LIMITS.text) && m.text.trim() ? { type: 'crewCommand', text: m.text, ...(id(m.to) ? { to: m.to } : {}) } : null;
    case 'crewAct':
      return id(m.id) && typeof m.act === 'string' && ['stop', 'pause', 'resume', 'open', 'remove'].includes(m.act) ? { type: 'crewAct', id: m.id, act: m.act as 'stop' } : null;
    case 'crewAdd':
      return str(m.name, 40) && isRoleKey(m.role) && (m.agent === undefined || isAgentKey(m.agent)) ? { type: 'crewAdd', name: m.name, role: m.role, ...(m.agent ? { agent: m.agent as AgentKey } : {}) } : null;
    case 'ready':
    case 'composerActive':
    case 'moveToCenter':
    case 'openTasks':
    case 'home':
    case 'cloneRepo':
    case 'openInbox':
    case 'openImages':
    case 'openAgents':
    case 'maya':
    case 'talk':
    case 'search':
    case 'otherAgents':
    case 'addAgent':
    case 'micSettings':
    case 'dictationSettings':
      return { type: m.type };
    case 'openRecent':
      return Number.isInteger(m.index) && (m.index as number) >= 0 && (m.index as number) < 50 ? { type: 'openRecent', index: m.index as number } : null;
    case 'dictate':
      return id(m.chatId) && typeof m.on === 'boolean' ? { type: 'dictate', chatId: m.chatId, on: m.on } : null;
    case 'attach':
      if (m.chatId === undefined) return { type: 'attach' };
      return id(m.chatId) ? { type: 'attach', chatId: m.chatId, ...(m.window === true ? { window: true as const } : {}) } : null;
    case 'imagesDone':
      if (m.chatId === undefined) return { type: 'imagesDone' };
      return id(m.chatId) ? { type: 'imagesDone', chatId: m.chatId } : null;
    case 'imagesUndo':
    case 'imagesCommit':
      return { type: m.type };
    case 'imagePin':
      return str(m.key, LIMITS.path + 256) && m.key && typeof m.pinned === 'boolean' ? { type: 'imagePin', key: m.key, pinned: m.pinned } : null;
    case 'imageSrc':
    case 'openImage':
    case 'imageThumb':
    case 'revealImage':
      return str(m.path, LIMITS.path) && m.path ? { type: m.type, path: m.path } : null;
    case 'setOption':
      return id(m.chatId) && str(m.optionId, 128) && m.optionId && optionValue(m.value) ? { type: 'setOption', chatId: m.chatId, optionId: m.optionId, value: m.value } : null;
    case 'approval':
      return id(m.chatId) && isApprovalLevel(m.level) ? { type: 'approval', chatId: m.chatId, level: m.level } : null;
    case 'plan':
      return id(m.chatId) && typeof m.on === 'boolean' ? { type: 'plan', chatId: m.chatId, on: m.on } : null;
    case 'permissionDiff':
      return id(m.requestId) && str(m.path, LIMITS.path) && m.path ? { type: 'permissionDiff', requestId: m.requestId, path: m.path } : null;
    case 'allowAlways': {
      if (!isGrant(m.grant) || (m.requestId !== undefined && !id(m.requestId)) || (m.commandId !== undefined && !id(m.commandId))) return null;
      if ((m.requestId === undefined) === (m.commandId === undefined)) return null;
      const grant = cleanGrant(m.grant);
      return m.requestId !== undefined ? { type: 'allowAlways', requestId: m.requestId as string, grant } : { type: 'allowAlways', commandId: m.commandId as string, grant };
    }
    case 'managePermissions':
      return { type: m.type };
    case 'stopAuto':
      return id(m.id) ? { type: 'stopAuto', id: m.id } : null;
    case 'reviewAll':
      return id(m.chatId) && (m.action === 'accept' || m.action === 'reject') ? { type: 'reviewAll', chatId: m.chatId, action: m.action } : null;
    case 'unqueue':
    case 'steer':
    case 'stopAndSend':
      return id(m.chatId) && id(m.id) ? { type: m.type, chatId: m.chatId, id: m.id } : null;
    case 'openLink': {
      const t = typeof m.url === 'string' ? linkTarget(m.url) : null;
      return t?.kind === 'web' ? { type: 'openLink', url: t.url, modifier: m.modifier === true } : null;
    }
    case 'openText':
      return str(m.text, LIMITS.copy) && m.text ? { type: 'openText', text: m.text } : null;
    case 'copy':
    case 'insert':
      return str(m.text, LIMITS.copy) && m.text ? { type: m.type, text: m.text } : null;
    case 'runInTerminal':
      if (!id(m.chatId) || typeof m.command !== 'string' || !typeable(m.command)) return null;
      if (m.cwd !== undefined && (!str(m.cwd, LIMITS.path) || !m.cwd || m.cwd.includes('\0'))) return null;
      return { type: 'runInTerminal', chatId: m.chatId, command: m.command, ...(m.cwd !== undefined ? { cwd: m.cwd } : {}) };
    case 'findFiles':
      return id(m.chatId) && str(m.query, 200) ? { type: 'findFiles', chatId: m.chatId, query: m.query } : null;
    case 'answerQuestion': {
      if (!id(m.requestId) || (m.action !== 'accept' && m.action !== 'decline')) return null;
      if (m.values === undefined) return { type: 'answerQuestion', requestId: m.requestId, action: m.action };
      if (!isObj(m.values) || Object.keys(m.values).length > 12) return null;
      const ok = Object.entries(m.values).every(
        ([k, v]) =>
          str(k, 128) &&
          (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || str(v, 10_000) || (Array.isArray(v) && v.length <= 50 && v.every((x) => str(x, 500)))),
      );
      return ok ? { type: 'answerQuestion', requestId: m.requestId, action: m.action, values: m.values as Record<string, string | number | boolean | string[]> } : null;
    }
    case 'newChat':
      if (!isAgentKey(m.agent) || (m.text !== undefined && (!str(m.text, LIMITS.text) || !m.text.trim()))) return null;
      return { type: 'newChat', agent: m.agent, ...(m.text === undefined ? {} : { text: m.text as string }) };
    case 'openClaudeSession':
      return id(m.sessionId) ? { type: 'openClaudeSession', sessionId: m.sessionId } : null;
    case 'watchSubagent':
      if (m.sessionId === undefined && m.id === undefined) return { type: 'watchSubagent' };
      return id(m.sessionId) && id(m.id) ? { type: 'watchSubagent', sessionId: m.sessionId, id: m.id } : null;
    case 'openChat':
      return id(m.chatId) ? { type: 'openChat', chatId: m.chatId, ...(id(m.item) ? { item: m.item } : {}) } : null;
    case 'select':
    case 'stop':
    case 'merge':
    case 'removeWorktree':
    case 'removeChat':
      return id(m.chatId) ? { type: m.type, chatId: m.chatId } : null;
    case 'viewChanges':
      return id(m.chatId) ? { type: 'viewChanges', chatId: m.chatId, ...(m.here === true ? { here: true as const } : {}) } : null;
    case 'handoff':
      return id(m.chatId) && isAgentKey(m.agent) ? { type: 'handoff', chatId: m.chatId, agent: m.agent, ...(m.fresh === true ? { fresh: true } : {}) } : null;
    case 'consult':
      return id(m.chatId) && isAgentKey(m.agent) && str(m.text, LIMITS.text) && m.text.trim()
        ? { type: 'consult', chatId: m.chatId, agent: m.agent, text: m.text, ...(m.fresh === true ? { fresh: true } : {}) }
        : null;
    case 'discuss': {
      if (!id(m.chatId) || !Array.isArray(m.participants) || m.participants.length < 1 || m.participants.length > LIMITS.fanout || !str(m.text, LIMITS.text) || !m.text.trim()) return null;
      const participants: { agent: AgentKey; model?: string }[] = [];
      for (const p of m.participants as unknown[]) {
        const r = (p ?? {}) as Record<string, unknown>;
        if (!isAgentKey(r.agent) || (r.model !== undefined && !modelId(r.model))) return null;
        const one = { agent: r.agent, ...(typeof r.model === 'string' ? { model: r.model } : {}) };
        if (!participants.some((x) => x.agent === one.agent && x.model === one.model)) participants.push(one);
      }
      return { type: 'discuss', chatId: m.chatId, participants, text: m.text };
    }
    case 'discussion':
      if (!id(m.id) || (m.act !== 'stop' && m.act !== 'continue' && m.act !== 'carry' && m.act !== 'point')) return null;
      if (m.act === 'point') return str(m.text, LIMITS.text) && m.text.trim() ? { type: 'discussion', id: m.id, act: 'point', text: m.text.trim() } : null;
      if (m.act === 'carry') {
        // A participant's key: an agent, or agent/model.
        const slash = typeof m.agent === 'string' ? m.agent.indexOf('/') : -1;
        const ok = typeof m.agent === 'string' && (slash < 0 ? isAgentKey(m.agent) : isAgentKey(m.agent.slice(0, slash)) && modelId(m.agent.slice(slash + 1)));
        return ok ? { type: 'discussion', id: m.id, act: 'carry', agent: m.agent as string } : null;
      }
      return { type: 'discussion', id: m.id, act: m.act };
    case 'pipe':
      return id(m.from) && id(m.to) && m.from !== m.to ? { type: 'pipe', from: m.from, to: m.to } : null;
    case 'unlink':
      return id(m.linkId) ? { type: 'unlink', linkId: m.linkId } : null;
    case 'forward':
      return id(m.fromChatId) && id(m.toChatId) && m.fromChatId !== m.toChatId ? { type: 'forward', fromChatId: m.fromChatId, toChatId: m.toChatId } : null;
    case 'fanout': {
      if (!Array.isArray(m.agents) || m.agents.length < 1 || m.agents.length > LIMITS.fanout || !m.agents.every(isAgentKey)) return null;
      const agents = [...new Set(m.agents as AgentKey[])];
      const extras = taskExtras(m);
      return extras && str(m.prompt, LIMITS.text) && m.prompt.trim() && typeof m.worktree === 'boolean'
        ? { type: 'fanout', agents, prompt: m.prompt, worktree: m.worktree, ...extras }
        : null;
    }
    case 'bridge':
      return id(m.requestId) && (m.answer === 'allow' || m.answer === 'allowChat' || m.answer === 'allowAlways' || m.answer === 'deny' || m.answer === 'allowIdle')
        ? { type: 'bridge', requestId: m.requestId, answer: m.answer }
        : null;
    case 'openRules':
      return { type: 'openRules' };
    case 'showLog':
      return { type: 'showLog' };
    case 'closeSettings':
      return { type: 'closeSettings' };
    case 'moveToSide':
      return { type: 'moveToSide' };
    case 'openAccounts':
      if (m.section !== undefined) return isSettingsSection(m.section) ? { type: 'openAccounts', section: m.section } : null;
      if (m.agent === undefined) return { type: 'openAccounts' };
      return isAgentKey(m.agent) ? { type: 'openAccounts', agent: m.agent } : null;
    case 'star':
      return id(m.chatId) && typeof m.starred === 'boolean' ? { type: 'star', chatId: m.chatId, starred: m.starred } : null;
    case 'showApp':
      return id(m.chatId) ? { type: 'showApp', chatId: m.chatId } : null;
    case 'renameChat':
      return id(m.chatId) ? { type: 'renameChat', chatId: m.chatId } : null;
    case 'archive':
      return id(m.chatId) && typeof m.archived === 'boolean' ? { type: 'archive', chatId: m.chatId, archived: m.archived } : null;
    case 'send': {
      if (!id(m.chatId) || !str(m.text, LIMITS.text) || !Array.isArray(m.images) || m.images.length > LIMITS.images) return null;
      const images = m.images.map(attachment);
      if (images.some((i) => i === null)) return null;
      if (m.refs !== undefined && (!Array.isArray(m.refs) || m.refs.length > LIMITS.refs)) return null;
      const refs = m.refs === undefined ? [] : m.refs.map(codeRef);
      if (refs.some((r) => r === null)) return null;
      if (!m.text.trim() && images.length === 0 && refs.length === 0) return null;
      return { type: 'send', chatId: m.chatId, text: m.text, images: images as Attachment[], ...(refs.length ? { refs: refs as CodeRef[] } : {}) };
    }
    case 'permission':
      return id(m.requestId) && (m.optionId === null || id(m.optionId)) ? { type: 'permission', requestId: m.requestId, optionId: m.optionId } : null;
    case 'review':
      return id(m.reviewId) && (m.action === 'open' || m.action === 'accept' || m.action === 'reject')
        ? { type: 'review', reviewId: m.reviewId, action: m.action }
        : null;
    case 'command':
      return id(m.commandId) && typeof m.approve === 'boolean' ? { type: 'command', commandId: m.commandId, approve: m.approve } : null;
    case 'undo':
      return id(m.chatId) && id(m.turnId) ? { type: 'undo', chatId: m.chatId, turnId: m.turnId } : null;
    case 'rewind':
      if (!id(m.chatId)) return null;
      if (m.turnId === undefined) return { type: 'rewind', chatId: m.chatId };
      return id(m.turnId) ? { type: 'rewind', chatId: m.chatId, turnId: m.turnId } : null;
    case 'notice': {
      const action = noticeAction(m.action);
      return id(m.chatId) && action ? { type: 'notice', chatId: m.chatId, action } : null;
    }
    case 'openFile':
      if (!str(m.path, LIMITS.path) || !m.path) return null;
      if (m.line === undefined) return { type: 'openFile', path: m.path };
      if (!line(m.line) || (m.endLine !== undefined && (!line(m.endLine) || m.endLine < m.line))) return null;
      return { type: 'openFile', path: m.path, line: m.line, ...(m.endLine !== undefined ? { endLine: m.endLine } : {}) };
    case 'openFolder': {
      const t = m.task as { agent?: unknown; prompt?: unknown } | undefined;
      if (t === undefined) return { type: 'openFolder' };
      return t && typeof t === 'object' && isAgentKey(t.agent) && str(t.prompt, LIMITS.text) && t.prompt.trim() ? { type: 'openFolder', task: { agent: t.agent, prompt: t.prompt } } : null;
    }
    case 'createTask': {
      const extras = taskExtras(m);
      if (m.images !== undefined && (!Array.isArray(m.images) || m.images.length > LIMITS.images)) return null;
      const images = m.images?.map(attachment) as Attachment[] | undefined;
      if (images?.some((i) => i === null)) return null;
      return extras && isAgentKey(m.agent) && str(m.prompt, LIMITS.text) && m.prompt.trim() && typeof m.worktree === 'boolean'
        ? { type: 'createTask', agent: m.agent, prompt: m.prompt, worktree: m.worktree, ...extras, ...(images?.length ? { images } : {}) }
        : null;
    }
    default:
      return null;
  }
}
