import { markTool } from './mayaTiming';
import { verifiedReads } from './verifiedRead';
import type { ProvingStep, StepMark } from './jobProofs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { ExpectTarget } from './browser';
import { isBrowserCall, isExternal, isIndexCall, isSystemCall, type BridgeCall, type BrowserCall, type SystemCall } from '../bridge/protocol';
import { chatRef } from '../shared/names';
import type { IndexCall } from './projectIndex';
import { browserNeedsApproval, checkBrowserUrl } from './browserRules';
import { describeForApproval, LARGE_DOWNLOAD_BYTES, type DownloadInfo } from './browserDownloads';
import { isLocalName, isLocalTarget, STILL_ASKS, type Lookup } from './fullAutoGuards';
import { agentFace, BRIDGE_TIMEOUT_MS, BROWSER_VERBS, bridgeTitle, decisionOf, lastReply, MAX_LINK_DEPTH, progressNote, waitingItems, type Action, type AgentKey, type AppState, type BridgeItem, type ChatView } from '../shared/model';
import { siteOrigin, type Grant, type ToolGrant } from '../shared/permissions';
import { browserRisk } from '../shared/risk';
import { moneySummary } from '../shared/moneyCard';
import { asksForClipboard, clipboardUse, pastesFirst, THEIR_CLIPBOARD } from '../shared/theirClipboard';
import { isBooking, ordersBooking, saidNotToBook } from '../shared/unpaid';
import { withinSpend, type Spent, type SpendLimit } from '../shared/spendLimit';
import { type ModelCheck, type SecondCheck, secondCheck, stepKinds, windowCheck } from '../shared/secondCheck';
import { asksForAgent, DO_IT_FIRST, HELD_SEND, holdsSend, onlyFills, SHOW_ONLY_REFUSAL, showOnly } from '../shared/habits';
import { askedToReplace, askedToWrite, asksEveryTime, asksPerApp, OVERWRITE_WORDS, webAsksEveryTime, webRisk, WEB_RISK_WORDS, type WebTarget, BACKGROUND_NOTE, DOIT_INSTRUCTIONS, instructionsNote, pauseNote, RISK_WORDS, SCREEN_TOOLS, SCREEN_WORDS, type AutoResume, type UiMode, type UiRisk, type WorkMode, isMail } from '../shared/appControlMode';
import { alwaysAllowable, describeTarget, doitHarmless, handsFreeHarmless, SYSTEM_LIMITS, SYSTEM_VERBS, type SystemTool, isUiTool, isBrowserApp } from '../shared/system';
import type { Permissions } from './permissions';
import { auditLine, RateLimit, TEACH_REFUSES, type Prepared, type Went } from './system';
import { askedFor, asksOnFullAuto, saidNotToDelete, FULL_AUTO_INSTRUCTIONS, FULL_AUTO_WORDS, fullAutoKind, ONLY_PREPARE, PIN_REFUSED, plainPassword, secretField, urlKind, type FullAutoKind } from '../shared/fullAuto';
import { forThisJob, heldBack, holds as holdsNow, withoutCorrections, type Going } from '../shared/sendHold';
import { wentHow } from '../shared/savedJobs';
import type { Journal, MayHave } from './journal';
import { endedStep, LOOKS } from './stepLog';
import { cannotUndo, type ApprovedBy } from '../shared/actionHistory';
import { siteAsks } from '../shared/doitSites';
import { agentList, chatList, renderChat } from './transcript';
import { meterLine, NO_BUDGET, reportedFor, share, UsageMeter, type Budget } from '../shared/usageMeter';
import { needsDesktop, screenWaitText, type DesktopLock } from './desktopLock';
import { screenOnlyRefusal, screenTool } from '../shared/likeAPerson';
import { StuckWatch } from '../shared/research';
import { redactSecrets } from '../shared/redact';
import { answerCard, wantsAnswer } from '../shared/say';
import { deedsOf, outcome, type Deed, type Outcome, type Seen } from '../shared/deeds';
import { isSentFolder, isSubject, mailSteps, sameSite, SEND_WORDS, sentNotices, settleSent, type MailSend, type Shown } from '../shared/mailSent';
import { again, did as wentIn, extras, newRepeats, TWICE, type Repeats } from '../shared/repeats';
import { onlyFailed, admits, fileThere, newTurn, noteFailed, noteOther, noteStep, notDoneLine, unchecked, wasTold, type TurnCheck } from '../shared/unchecked';
import { openRisk, webStepRisk } from '../shared/stepPolicy';
import { ticked } from './transaction';

/** A control on the browser page as browser.ts reads it: what webRisk weighs, its site and how the card names it. */
export type BrowserTarget = WebTarget & { origin: string; what: string; holds?: string[]; url?: string };

/** Whether agents may reach other agents and chats through the FriedLiver tools. */
export type AgentToAgent = 'ask' | 'allow' | 'off';

/** The user's answer: once, for this chat (or external session), always (remembered), or no. */
/** `allowIdle`: a step that needs the screen, allowed to run once the person has been idle (whileIWork "background"). */
export type BridgeAnswer = 'allow' | 'allowChat' | 'allowAlways' | 'deny' | 'allowIdle';

/** Who asked, as Manage Permissions names it. */
export const EXTERNAL_AGENT = 'Claude Code (outside FriedLiver)';

const APPROVAL_TIMEOUT_MS = BRIDGE_TIMEOUT_MS;
const DEFAULT_READ = 10;
/** Requests one chat may have waiting on the user, so an agent can't bury its chat in questions. */
export const MAX_WAITING_PER_CHAT = 3;
/** Said after a step in an app that was stopped or taken over while it acted: it may have partly happened. */
export const CUT_OFF_WORDS =
  'It was cut off part way, so it may or may not have taken effect: read the window before trying it again, and never repeat it blindly.';
/** A step that cannot be taken back, allowed before the person said "wait": it is asked about again. */
export const HELD_SINCE = 'The person asked you to wait after this was allowed, so that no longer counts. Nothing was done. Read the window again, then ask again.';
/** With a plan's answer, when the person's "wait" ended it early. */
/** On the card of a step that may have been done just before a crash (journal.ts). */
const mayHaveWords = (m: MayHave): string => `This may already be done: at ${new Date(m.at).toTimeString().slice(0, 5)}, just before FriedLiver stopped unexpectedly, “${clean(m.what, 80)}” had begun. Look there first.`;
/** The hold was for a voice or a noise that asked for nothing, and is over by now. */
const HEARD_PLAN = '\n\nThe work was held for a moment because a voice was heard, which is why the rest was not done; nobody sent a new request. Read the window again and do the rest.';
const GO_PLAN = '\n\nThe person asked you to wait, which is why the rest was not done, and has now said to go on. Read the window again and do the rest now.';
const HELD_PLAN = '\n\nThe person asked you to wait, which is why the rest was not done; it is not a new request. Your next step waits until they say to go on. Then read the window again and do the rest.';
/** How long an agent waits on another one that waits on the person, before it hears so and goes on: they may be about to answer. */
export const BLOCKED_AFTER_MS = 10_000;
const BLOCKED_LOOK_MS = 500;
/** Own tools (ACP ToolKind) that change or run something: a chat that used them is not one doing its work in apps. */
const HANDS_ON: ReadonlySet<string> = new Set(['edit', 'delete', 'move', 'execute']);
/** Said to an agent that would need the person's OK to pass on what another agent asked it: its chat is not the one they look at. */
export const ANSWER_YOURSELF =
  "Another agent asked you this and waits for you, so don't pass it on: do what you can with your own tools, then answer with what you did and what is missing.";
/** In front of each answer to a consulted agent once the one that asked went on without it: neither may do the other's work again. */
export const WENT_ON =
  '(FriedLiver: the agent that asked you went on by itself while you waited. Look at how things are now, repeat nothing it did, and finish soon.)';
/** Shown on the chat's card while a hands-free step waits for the person to leave mouse and keys alone. */
/** A step that would act on something else than it was weighed for, thrown before it does anything. `nameOnly`: the same step, with nobody asked, in an app that goes by another name now. */
class StepChanged extends Error {
  constructor(readonly nameOnly: boolean) {
    super('What this would act on changed after the user approved it. Ask again.');
  }
}

export const HANDS_FREE_IDLE_WORDS = 'Waiting for you to pause: this step needs the mouse and keys for a moment.';

/** What the tools need from the core. */
export interface ToolHost {
  readonly state: AppState;
  policy(): AgentToAgent;
  dispatch(action: Action): void;
  id(prefix: string): string;
  /** Tells the user an agent waits for their answer, when they may not see the chat. */
  /** `careful`: once only, held on its card; `once`: Allow (once) and Deny only. A popup offers Allow and Deny, nothing wider, for either. */
  notify(ask: { chatId: string; requestId: string; title: string; detail?: string; always?: string; careful?: boolean; once?: boolean }): void;
  /** The consultation `chatId` already has with `agent`, if any. */
  consultation(chatId: string, agent: AgentKey): ChatView | undefined;
  /** Asks another agent and resolves with its answer; `started` gets the consulted chat. */
  consult(chatId: string, agent: AgentKey, text: string, targetChatId: string | undefined, started: (chatId: string) => void): Promise<string>;
  /** Gives another chat a message and starts its turn without waiting for it. */
  message(chatId: string, targetChatId: string, text: string): void;
  cancel(chatId: string): Promise<void>;
  /** Does a browser tool call for the chat (browser.ts); absent when the editor has no built-in browser. */
  /** `expect`: the control weighed before asking (its name, risk and site); browser.ts reads it again just before acting and refuses if it changed. */
  browser?(chatId: string, call: BrowserCall, signal: AbortSignal, expectOrigin?: string, askDownload?: (d: DownloadInfo) => Promise<boolean>, expect?: ExpectTarget): Promise<string>;
  /** The control a browser_click or browser_type would act on, read afresh from the page (browser.ts); null when it could not be read. */
  browserTarget?(call: BrowserCall): Promise<BrowserTarget | { missing: string } | null>;
  /** Appends a fact to the project's memory (sharedRules.ts remember); absent when there is no trusted folder. */
  remember?(fact: string): Promise<string>;
  /** Maya's own chats: a command to FriedLiver itself (extension.ts mayaDoes), and how something is done here, kept. */
  mayaDoes?(command: string): Promise<string>;
  learned?(task: string, steps: string): string;
  /** Whether read_chat skips the user's OK between chats a hand-off or consultation linked. Default no. */
  autoAllowLinkedReads?(): boolean;
  /** Full auto's hard limits (fullAutoGuards.ts): on unless the user's own settings turn them off. */
  fullAutoGuards?(): boolean;
  /** DNS for those limits; the system's by default. */
  lookup?: Lookup;
  /** A download the user allowed, saved to `file`: a command that runs it asks (FileTrail). */
  downloaded?(chatId: string, file: string): void;
  /** Whether browser actions by the external client (EXTERNAL_CLIENT) skip the user's OK. Default no. */
  externalAutoApprove?(): boolean;
  /** The open page's origin, and whether `selector` there is a password field (unknown counts as one). */
  browserPage?(selector?: string): Promise<{ origin?: string; password: boolean }>;
  /** Answers the read-only index_* tools (projectIndexHost.ts); absent when there is no project index. */
  index?(call: IndexCall, chatId: string): Promise<string>;
  /** Remembered "Always allow" answers (permissions.ts); without them nothing is offered or remembered. */
  permissions?: Pick<Permissions, 'site' | 'tool' | 'add'> & Partial<Pick<Permissions, 'system'>>;
  /** The system_* tools (system.ts, with the user's settings); absent when this editor has none. */
  system?: SystemHost;
  /** The person said "wait": resolves once they said to go on (rejects when `signal` aborts first); undefined when nothing is held. */
  held?(signal: AbortSignal, chatId: string): Promise<void> | undefined;
  holding?(): boolean;
  /** Whether the person asked for it: not while it is only being heard whether they did. Absent: always. */
  askedToWait?(): boolean;
  /** Ends that wait, as "go on" does: the person clicked Allow on a card after they had said "wait". */
  goOn?(): void;
  /** What is written down before a step begins, and what may have been done just before a crash (journal.ts). */
  journal?: Pick<Journal, 'begin' | 'mayHave' | 'settled'>;
  /** How many waits there were so far. */
  holds?(): number;
  /** Whether the person sent this busy chat a message that waits (it would go when the turn ends): a redirect. */
  redirectWaiting?(chatId: string): boolean;
  /** Takes those messages out of the queue, into the transcript as the person's, and returns their words. */
  takeRedirect?(chatId: string): string[];
  /** The chat's step waits for the screen another agent is using ("Waiting for the screen (Pilot is using it)"), or no longer does. */
  screenWait?(chatId: string, text: string | undefined): void;
}

/** What the system_* tools need: the user's settings, the checks and actions (system.ts), the audit log and the status bar. */
export interface SystemHost {
  /** Whose the clipboard is (shared/theirClipboard.ts). */
  clipboardIsOurs?(): Promise<boolean>;
  copying?(): Promise<() => Promise<void>>;
  /** What the ids of a step are, as the window was last read for the agent, and that window's title (shared/deeds.ts). */
  named?(call: SystemCall): Seen;
  /** One look at an app's window that leaves the agent's own reading of it as it is. */
  glance?(app: string, signal: AbortSignal): Promise<{ window: string; title: string; nodes: readonly Shown[] } | undefined>;
  /** App control was stopped or taken over (SystemControl.stop): why, until the person allows the next action. */
  paused?(): string | undefined;
  /** The person allowed the next action after a stop. */
  resume?(): void;
  /** What a control's id was when a step used it, and the controls of a window as last read (shared/savedJobs.ts). */
  controlSince?(app: string, id: string, since: number): { id: string; role: string; name: string; only?: true } | undefined;
  /** Whether an app of that name is running, as far as the window list says. */
  runs?(app: string): Promise<boolean>;
  controlsNow?(app: string): Promise<ReadonlyMap<string, { role: string; name: string; only?: true }>>;
  /** One step of a saved job, with what is kept of the person's yes to it (jobProofs.ts), and whether the step changed only numbers. */
  provingStep?<T>(step: ProvingStep, run: () => Promise<T>): Promise<T>;
  /** A chat on Full auto acts and that is not confirmed yet: the person may be asked, on the screen, once. Waits for nothing. */
  offerFullAuto?(): void;
  /** They said yes to those words, on the screen of this computer. */
  fullAutoAgreed?(): void;
  /** A step of a chat on Full auto: SystemControl then says which of what still asks there it is, and what went out (shared/fullAuto.ts). */
  /** What is kept back of codes and PINs lately filled in or refused, in any text. */
  hide?(text: string): string;
  onFullAuto?<T>(run: (told: { went: Went[] }) => Promise<T>, still?: () => boolean): Promise<T>;
  sameShape?(app: string, action: string, at: { id: string; role: string; name: string }, was: StepMark): Promise<boolean>;
  /** What the window last read shows, for the end of a saved job. */
  showsNow?(app: string): Promise<{ name: string; value: string }[]>;
  /**
   * Runs one chat's app-control step as a person would, whatever friedliver.system.whileIWork says
   * (SystemControl.asAPerson): in front, where they can watch, with the FriedLiver pointer, apps opened the visible
   * way and web pages in their own browser. For a chat voice started like a person (shared/likeAPerson.ts).
   */
  asAPerson?<T>(run: () => Promise<T>): Promise<T>;
  /** How such a chat works now: in front, or in the background once the person asked for that (SystemControl.switchTo). */
  personMode?(): WorkMode;
  /** A task is about to act in front: the person is asked, once for a stretch of it, to leave the mouse and keyboard alone. */
  inFront?(): void;
  /** After the person took over in "pause": whether app control resumes by itself once they are quiet (friedliver.system.autoResume). */
  resumesByItself?(): boolean;
  /** Waits for that: true once it resumed, false when it will not (kept paused, stopped, or the agent gave up). */
  resumed?(signal: AbortSignal): Promise<boolean>;
  /** `appControl` absent is careful. */
  settings(): {
    enabled: boolean;
    fullAutoAllowed: boolean;
    /** The person confirmed once, on the screen, what Full auto asks for since 2026-12-25 and what it does not. Without it such a chat works as it did before. */
    fullAutoConfirmed?: boolean;
    doitOnlyListedSites?: boolean;
    doitSites?: string[];
    appControl?: UiMode;
    whileIWork?: WorkMode;
    secondCheck?: SecondCheck;
    /** friedliver.system.autoResume / resumeAfterSeconds (what the agent is told in "pause"). */
    autoResume?: AutoResume;
    /** friedliver.system.instructions: the person's own standing words for app control ("Use Outlook for email"). */
    instructions?: string;
    /** friedliver.system.budget: the person's limit for an app-control or voice session (usageMeter.ts). */
    budget?: Budget;
    tools: Record<SystemTool, boolean>;
    handsFree?: boolean;
    /** friedliver.system.handsFreeOverwrite (only ever true with hands-free on). */
    handsFreeOverwrite?: boolean;
    spend?: SpendLimit;
  };
  /** What hands-free paid within the spending limit, for the per-day amount (spendLimit.ts); without it nothing pays unasked. */
  spent?: { list(): Spent[]; add(spent: Spent): void };
  /** The optional small model for the second check ("rules+model"); absent when no model is configured. */
  secondCheckModel?: ModelCheck;
  /** Resolves once the person has been idle a few seconds (a held screen step, "when I'm idle"). */
  idle?(signal: AbortSignal): Promise<void>;
  /** The one real screen, mouse and keyboard, shared by every agent: a step that needs it waits its turn (desktopLock.ts). */
  desktop?: DesktopLock;
  /** `said`: the person's own command that the call is (instant.ts saysExactly). */
  prepare(call: SystemCall, said?: string): Promise<Prepared>;
  /** One line for the "FriedLiver: System Actions" output channel. */
  audit(line: string): void;
  /** An action ran: "Agent used: Open Spotify" in the status bar. */
  done(summary: string): void;
  /** Every attempt, for the action history (actionHistory.ts): never the text it filled or typed. */
  record?(e: SystemRecord): void;
  /** A step begins, before anything of it is looked at; what is given back is told how it ended (standalone/runLog.ts). */
  began?(tool: SystemCall['tool']): (ok: boolean, what: string) => void;
  /** The usage meter of a chat's app-control session ("12k tokens · 14 steps · 3 min (45% of your limit)"), for the status bar. */
  meter?(chatId: string, line: string, percent: number | undefined): void;
}

/** How long the answer FriedLiver shows by itself stays: long enough to be seen by someone who was not waiting for it. */
const ANSWER_SECONDS = 20;
/** The turn is held open for it no longer than this. */
const SAY_WAIT_MS = 6000;
/** What the agent is told when the person did not continue past their budget. */
export const BUDGET_STOPPED =
  "The person paused app control at their budget (friedliver.system.budget) and did not continue. Stop here: tell them in the chat what is done and what is left. The task and their draft are kept; they can continue later.";

/** One system_* attempt for the action history: who, where, what (the host's summary), how risky, who allowed it. */
export interface SystemRecord {
  at: number;
  chatId: string;
  chat: string;
  agent: string;
  call: SystemCall;
  target: string;
  summary: string;
  risk: UiRisk;
  by: ApprovedBy;
  ok: boolean;
  error?: string;
  final?: boolean;
  /** What the action answered the agent (for a screenshot's file); the host keeps none of it but that. */
  result?: string;
}

type Always = { grant: Grant; agent: string };

type ChatCall = Exclude<BridgeCall, BrowserCall | IndexCall | SystemCall | { tool: 'list_agents' | 'list_chats' | 'remember' | 'maya_friedliver' | 'maya_learned' | 'task_checkpoint' }>;

/** `stopped`: the run ended before the person answered, which is no answer of theirs (said as a refusal, she told them "you declined that step three times"). */
type Answer = 'allowed' | 'denied' | 'timeout' | 'stopped';

/** FriedLiver's notes are said whole again after this many window reads in a chat, or this long. */
const NOTES_AGAIN_READS = 15;
const NOTES_AGAIN_MS = 10 * 60_000;

/** A server of the person's own on this computer, not a router or another machine of their network. */
const onThisComputer = (url: string): boolean => {
  try {
    return /^(localhost|.*\.localhost|127(\.\d+){3}|\[::1\])$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};
const OPENS_TO_DO = 'Opening this address may do something that cannot be taken back: asked every time.';

/** Whether a file was written after that moment. */
const writtenSince = (file: string, ms: number): boolean => {
  try {
    return statSync(file).mtimeMs > ms;
  } catch {
    return false;
  }
};
/** A mail app says that it sent within a second or so; the one look for it waits this long. */
const SENT_LOOK_MS = 800;
const SAVED_TEXT_MAX = 1024 * 1024;
/** The text of a file, to find in it what an editor does not say it holds; undefined when it is no plain text, or a long one. */
export const savedText = (file: string): string | undefined => {
  try {
    const s = statSync(file);
    if (!s.isFile() || s.size > SAVED_TEXT_MAX) return undefined;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file));
    return text.includes('\0') ? undefined : text;
  } catch {
    return undefined;
  }
};

/** Full auto: what is said where a page from outside leads onto this computer or its network. */
const LEADS_HOME = (guard: string): string => `Not done: ${guard.slice(guard.indexOf(': ') + 2)}. On Full auto FriedLiver does not follow a page there, and it can't be approved. If the person wants it, they name that address in the chat themselves.`;
/** "Sent" only where the step is seen to have worked. */
const wentWords = (w: Went): string => (w.ok ? w.text : w.text.replace(/^Sent:/, 'Tried to send, not confirmed:').replace(/^Access changed:/, 'Tried to change access, not confirmed:'));
/** The words around a box of a page, with the box itself after them: what labels it stands before it. */
const wordsAround = (around: string, label: string) => [...(around ? [{ role: 'text', name: around.slice(0, 390) }] : []), { role: 'text field', name: label }];
/** A control that lets somebody in, by its name. */
const GIVES_WORD = /\b(allow|grant|give access|add (people|member|editor|user|guest)s?|make (it )?public|accept request|approve request|get link|copy link)\b/i;
/** What kind of going out a control does, by its name. */
const goingOf = (name: string): Going =>
  /\b(shar|invit|allow|grant|access|permission|public|add (people|member|user|guest))/i.test(name) ? 'share' : /\b(post|publish|tweet|comment)\b/i.test(name) ? 'post' : /\b(send|reply|forward|mail|message)\b/i.test(name) ? 'message' : 'any';
/** Whom it goes to, of the lines that say what a window holds: "To: sam@example.com", "Message Ana". */
const receiversIn = (lines: readonly string[]): string[] => lines.filter((l) => /^\W*(to|cc|bcc|recipients?|an|à|para|share with|add people|invite|message|chat with)\b/i.test(l) && /[:=]\s*\S|^\W*(message|chat with) \p{Lu}/u.test(l)).map((l) => l.replace(/^\W*(message|text|body)\s*[:=].*$/i, '')).filter(Boolean);
const DRAFT = /^save( it| this)?( as)?( an?| my| to)? drafts?$/i;
/** Whether all that a step presses is "Save draft": fields filled before it and nothing else, no key either. */
function savesDraft(call: SystemCall, p: Prepared): boolean {
  if (call.tool === 'system_ui_act') return call.action === 'press' && DRAFT.test(p.on?.name ?? '');
  if (call.tool !== 'system_ui_plan' || !call.steps.every((s) => s.do === 'press' || s.do === 'set_value' || s.do === 'focus' || s.do === 'wait')) return false;
  const pressed = [...p.text.matchAll(/^\d+\. Press [^“\n]*“([^”\n]*)”/gm)];
  return pressed.length > 0 && pressed.length === call.steps.filter((s) => s.do === 'press').length && pressed.every((m) => DRAFT.test(m[1]));
}
/** A control that hands something over to others, by its name. */
const SENDS_WORD = /\b(send|submit|post|publish|share|reply|invite|forward|tweet|senden|absenden|envoyer|enviar|invia|送信|发送|भेजें)\b|送信|发送/i;

/** What FriedLiver says when a step was not done because the window is not as it was last read (system.ts): read again, and it can go on. */
const STALE = /(?:not there any more\. Read the window again with system_ui_read\.|is disabled in .* right now\. Read the window again\.|Nothing was done\. Read the window again \(system_ui_read\) and act on its ids\.|\) is closed or gone\. Nothing was done, )/;

/**
 * Requests agents make through the FriedLiver tools. Listing agents and chats
 * is always fine; asking an agent, messaging a chat or reading one waits for
 * the user under "ask". Agents can't reach their own chat, a chat that is
 * waiting on them, or a busy chat, and can't start chats past MAX_LINK_DEPTH,
 * so they can't loop or deadlock each other.
 */
export class BridgeRequests {
  /** `careful` / `once`: allowed once only; "for this chat" and "always" are refused for it. */
  /** Screen steps allowed "when I'm idle" (BridgeAnswer allowIdle): they wait for the person first. */
  private readonly idleAnswers = new Set<string>();
  private readonly pending = new Map<string, { chatId: string; allowKey: string; always?: Always; careful?: boolean; once?: boolean; resolve(answer: Answer): void }>();
  /** System actions per chat or external session, per minute. */
  private readonly systemRate = new RateLimit();
  /** Reads are counted on their own (SYSTEM_LIMITS.readsPerMinute). */
  private readonly readRate = new RateLimit(SYSTEM_LIMITS.readsPerMinute);
  /** When a chat should look something up instead of trying again (shared/research.ts): a note on its next window read. */
  private readonly stuck = new StuckWatch();
  /** What each chat's running turn did in apps, and what of it is still open (shared/unchecked.ts). */
  private readonly turns = new Map<string, TurnCheck>();
  /** What each chat's app-control session used, against the person's budget (usageMeter.ts). */
  private readonly meter = new UsageMeter();
  /**
   * What "Allow for this chat" allowed for the rest of this window: `<chatId>`, `<chatId> browser`, or for an
   * external MCP session `<callerId> browser <origin>`, so a new session or another site asks again.
   */
  private readonly allowedChats = new Set<string>();
  /** Chats whose browser showed a page from outside this computer and its network, kept for the chat's life. */
  private readonly remote = new Set<string>();
  /** For each chat, the chats it is waiting on through ask_agent. */
  private readonly waits = new Map<string, Set<string>>();

  /** Consulted chats whose asker went on while they waited for the person, until their turn ends: who asked. */
  private readonly left = new Map<string, string>();
  /** Chats told to do it themselves first: at which of the person's messages, and whether they tried since. */
  private readonly sentBack = new Map<string, { request: number; tried: boolean }>();

  /** What each step says on its card, once it is known. */
  private readonly words = new WeakMap<BridgeCall, string>();

  constructor(private readonly host: ToolHost) {}

  async call(chatId: string, call: BridgeCall, signal: AbortSignal): Promise<string> {
    const note = <T>(said: T) => (this.left.has(chatId) ? `${WENT_ON}\n\n${said}` : said);
    // What the ids in it are, as the agent read them: the window may be read again before the step fails.
    const seen: Seen | undefined = isSystemCall(call) ? (this.host.system?.named?.(call) ?? { named: () => undefined }) : isBrowserCall(call) ? { named: () => undefined } : undefined;
    if (seen) this.readAs.set(call, seen);
    // Read before anything is done to the page; nothing waits where there is no page to read.
    if (seen && this.host.browserTarget && (call.tool === 'browser_click' || call.tool === 'browser_type')) Object.assign(seen, await this.onPage(call, this.host.browserTarget.bind(this.host)));
    try {
      const said = await this.answered(chatId, call, signal);
      const turn = this.turns.get(chatId);
      if (isBrowserCall(call)) {
        const did = this.doneAndLeft(call, said);
        if (turn) noteOther(turn, call.tool, did.did, did.left, did.sent);
        if (turn) return note(this.pageMail(turn, call, seen, said));
      } else if (turn) noteOther(turn, call.tool);
      return note(said);
    } catch (err) {
      // A step that was refused or failed is not done, whatever the turn ends with.
      const turn = this.turns.get(chatId);
      if (turn) noteFailed(turn, call.tool, 'app' in call && typeof call.app === 'string' ? `app:${call.app}` : '', err instanceof Error ? err.message : String(err), this.words.get(call), isSystemCall(call) || isBrowserCall(call) ? deedsOf(call, this.seenBy(call)) : [], this.begun.has(call));
      if (!this.left.has(chatId)) throw err;
      throw new Error(note(err instanceof Error ? err.message : String(err)), { cause: err });
    }
  }

  private readonly readAs = new WeakMap<BridgeCall, Seen>();
  /** Calls that are the person's own spoken or typed command, with their words. */
  private readonly heard = new WeakMap<BridgeCall, string>();
  hears(call: BridgeCall, said: string): void {
    this.heard.set(call, said);
  }
  /** Steps that were begun: weighed, allowed, and handed to the app. */
  private readonly begun = new WeakSet<BridgeCall>();
  /** How many steps act at this moment, by chat. */
  private readonly actingNow = new Map<string, number>();
  acting(chatId: string): boolean {
    return this.actingNow.has(chatId);
  }
  private async acts<T>(chatId: string, run: () => Promise<T>): Promise<T> {
    this.actingNow.set(chatId, (this.actingNow.get(chatId) ?? 0) + 1);
    try {
      return await run();
    } finally {
      const left = this.actingNow.get(chatId)! - 1;
      if (left) this.actingNow.set(chatId, left);
      else this.actingNow.delete(chatId);
    }
  }
  /** Whether a step that failed had been handed to the app: a part of it may have been done then. */
  hasBegun(call: BridgeCall): boolean {
    return this.begun.has(call);
  }
  /** Cards the person themselves clicked a yes on, on this computer: no countdown, grant, mode, phone or voice. */
  private readonly clicks = new Set<string>();
  /** Steps that were asked for only because nothing says what they do, and got such a click. */
  private readonly toldHarmless = new WeakSet<BridgeCall>();
  personSaid(call: BridgeCall): boolean {
    return this.toldHarmless.has(call);
  }
  /** What a step in the built-in browser is on: the page's address, and what the form or part of the page around it holds. */
  private async onPage(call: BrowserCall, target: NonNullable<ToolHost['browserTarget']>): Promise<Partial<Seen>> {
    const t = await target(call).catch(() => null);
    return { ...(t && !('missing' in t) && t.url !== undefined && t.holds ? { title: t.url, on: { role: 'button', name: t.label }, around: () => JSON.stringify([t.label, t.around, t.holds]) } : {}) };
  }
  private seenBy(call: BridgeCall): Seen {
    return this.readAs.get(call) ?? { named: () => undefined };
  }

  /** What a step that went through did, and what it did not or is not known to have (shared/deeds.ts). */
  private doneAndLeft(call: SystemCall | BrowserCall, text: string): Outcome {
    return outcome(call, text, this.seenBy(call));
  }

  private async answered(chatId: string, call: BridgeCall, signal: AbortSignal): Promise<string> {
    if (this.host.policy() === 'off') throw new Error('The user turned off agent-to-agent connections in FriedLiver.');
    if (isExternal(chatId)) {
      // The computer itself (system_*) stays with FriedLiver's own chats, where each call is asked for in context.
      if (!isBrowserCall(call)) throw new Error('Only the browser_* tools are open to clients outside FriedLiver.');
      return this.external(chatId, call, signal);
    }
    const caller = this.chat(chatId);
    if (!caller) throw new Error('This chat was closed in FriedLiver.');
    if (caller.readOnly) throw new Error('This chat only proposes text: FriedLiver tools are off in it.');
    // A chat voice started like a person keeps only what works on the screen (shared/likeAPerson.ts).
    if (caller.likeAPerson && !screenTool(call.tool)) throw new Error(screenOnlyRefusal(call.tool));
    if (isSystemCall(call)) {
      const sent = this.sentBack.get(chatId);
      if (sent) sent.tried = true;
      return this.system(chatId, caller, call, signal);
    }
    if (call.tool === 'list_agents') return agentList();
    if (call.tool === 'list_chats') return chatList(this.host.state, chatId);
    // Read-only and local to the project, like reading a file: no approval.
    if (isIndexCall(call)) return this.host.index ? this.host.index(call, chatId) : 'No project index in this editor. Search the files another way.';
    if (isBrowserCall(call)) return this.browser(caller, call, signal);
    if (call.tool === 'maya_friedliver' || call.tool === 'maya_learned') {
      if (!caller.likeAPerson) throw new Error(`${call.tool} is only for Maya's own chats.`);
      if (call.tool === 'maya_learned') return this.host.learned?.(this.host.system?.hide?.(call.task) ?? call.task, this.host.system?.hide?.(call.steps) ?? call.steps) ?? 'Nothing is kept here.';
      if (!this.host.mayaDoes) throw new Error('FriedLiver itself cannot be changed from here.');
      return this.host.mayaDoes(call.command);
    }
    if (call.tool === 'remember') return this.memory(caller, call.fact, signal);
    if (call.tool === 'task_checkpoint') return this.checkpoint(caller, call);

    this.check(caller, call);
    if (call.tool === 'ask_agent') this.selfFirst(caller, call.agent, call.chatId);
    this.room(chatId);
    const item: BridgeItem = {
      kind: 'bridge',
      requestId: this.host.id('bridge'),
      tool: call.tool,
      target: call.tool === 'ask_agent' && !call.chatId ? { agent: call.agent } : { chatId: call.chatId! },
      text: call.tool === 'ask_agent' ? call.prompt : call.tool === 'send_to_chat' ? call.message : '',
      state: 'awaiting',
    };
    // Reading the chat that handed this one its task, or that consulted it, when the user turned that on (friedliver.chat.autoAllowLinkedReads).
    const linked = call.tool === 'read_chat' && this.host.autoAllowLinkedReads?.() === true && this.host.state.links.some((l) => (l.kind === 'handoff' || l.kind === 'consult') && l.from === call.chatId && l.to === caller.id);
    const auto = linked || this.host.policy() === 'allow' || this.allowedChats.has(caller.id);
    if (!auto && call.tool !== 'read_chat' && !this.host.permissions?.tool(call.tool) && this.askedByAgent(chatId)) throw new Error(ANSWER_YOURSELF);
    settled(await this.approve(caller, item, auto, signal, this.toolGrant(call.tool)));
    // The state may have changed while the user decided.
    this.check(caller, call);

    switch (call.tool) {
      case 'ask_agent': {
        let target: string | undefined;
        const stop = () => {
          if (target) void this.host.cancel(target);
        };
        signal.addEventListener('abort', stop, { once: true });
        let watch: ReturnType<typeof setInterval> | undefined;
        try {
          const blocked = new Promise<{ blocked: string }>((resolve) => {
            watch = setInterval(this.watcher(() => target, resolve), BLOCKED_LOOK_MS);
            watch.unref?.();
          });
          const answer = this.host.consult(chatId, call.agent, call.prompt, call.chatId, (id) => {
            target = id;
            this.wait(chatId, id, true);
          });
          const got = await Promise.race([answer, blocked]);
          if (typeof got === 'string') return got;
          // Its card stays with the person for its whole time, and its answer still lands in this chat.
          const id = target!;
          this.left.set(id, chatId);
          void answer.catch(() => {}).finally(() => this.left.delete(id));
          return got.blocked;
        } finally {
          clearInterval(watch);
          signal.removeEventListener('abort', stop);
          if (target) this.wait(chatId, target, false);
        }
      }
      case 'send_to_chat': {
        const target = this.chat(call.chatId)!;
        this.host.message(chatId, target.id, call.message);
        return `Sent to ${chatRef(target)} (${target.id}). It is working on it now; use read_chat later to see its reply.`;
      }
      case 'read_chat':
        return renderChat(this.chat(call.chatId)!, call.last ?? DEFAULT_READ);
    }
  }

  /** Whether another agent asked this chat what it works on now, and waits for it or went on without it. */
  private askedByAgent(chatId: string): boolean {
    return this.left.has(chatId) || [...this.waits.values()].some((targets) => targets.has(chatId));
  }

  /**
   * An agent that works in apps and hands the job on before trying: sent back once for each of the person's requests,
   * and heard once it tried. Not when they (or the agent, in what they now answer) spoke of another agent, nor in a
   * chat that edits and runs things itself.
   */
  private selfFirst(caller: ChatView, agent: AgentKey, chatId?: string): void {
    const settings = this.host.system?.settings();
    if (!settings?.enabled || !settings.tools.system_ui_act) return;
    const items = this.chat(caller.id)?.items ?? caller.items;
    const asks = items.flatMap((i, n) => (i.kind === 'user' ? [n] : []));
    const said = items.slice(asks.at(-2) ?? 0, (asks.at(-1) ?? -1) + 1).flatMap((i) => (i.kind === 'user' || i.kind === 'agent' ? [i.text] : []));
    const target = chatId ? this.chat(chatId) : undefined;
    if (asksForAgent(said.join('\n'), [agentFace(agent).name, target?.label, target?.crew])) return;
    if (items.slice((asks.at(-1) ?? -1) + 1).some((i) => i.kind === 'tool' && HANDS_ON.has(i.toolKind ?? ''))) return;
    const sent = this.sentBack.get(caller.id);
    if (sent?.request === asks.length && sent.tried) return;
    this.sentBack.set(caller.id, { request: asks.length, tried: false });
    throw new Error(DO_IT_FIRST);
  }

  /** Looks at the consulted chat: `tell` hears once it has waited on one answer of the person's for BLOCKED_AFTER_MS. */
  private watcher(target: () => string | undefined, tell: (got: { blocked: string }) => void): () => void {
    let on: { id: string; since: number } | undefined;
    const from = Date.now();
    return () => {
      const chat = this.chat(target() ?? '');
      // One that answers itself (a routine permission's countdown) is not waiting on anybody.
      const item = chat && waitingItems(chat.items).find((i) => !(i.kind === 'permission' && i.autoAt));
      const card = item && decisionOf(this.host.state, chat, item);
      if (!chat || !item || !card) return void (on = undefined);
      if (on?.id !== card.id) on = { id: card.id, since: Date.now() };
      if (Date.now() - on.since < BLOCKED_AFTER_MS) return;
      tell({ blocked: blockedWords(chat, item.kind === 'bridge' && item.text ? `${card.title}: ${item.text}` : card.title, from) });
    };
  }

  /**
   * task_checkpoint: a verified step kept with the chat (model.ts progressNote gives it back with every window read).
   * It changes nothing outside FriedLiver, so it never asks.
   */
  private checkpoint(caller: ChatView, call: Extract<BridgeCall, { tool: 'task_checkpoint' }>): string {
    if ('clear' in call) {
      this.host.dispatch({ t: 'progress', chatId: caller.id, clear: true });
      return "Cleared this task's recorded progress.";
    }
    this.host.dispatch({ t: 'progress', chatId: caller.id, add: { done: call.done, evidence: call.evidence, at: Date.now() } });
    const n = this.chat(caller.id)?.progress?.length ?? 1;
    return `Recorded (${n} verified step${n === 1 ? '' : 's'} in this task).`;
  }

  /** remember: waits for the user like the other chat tools, then appends to .friedliver/memory.md. */
  private async memory(caller: ChatView, fact: string, signal: AbortSignal): Promise<string> {
    if (!this.host.remember) throw new Error('There is no trusted project folder open, so FriedLiver keeps no memory for it.');
    const key = `${caller.id} memory`;
    const auto = this.host.policy() === 'allow' || this.allowedChats.has(key);
    if (!auto && !this.host.permissions?.tool('remember')) this.room(caller.id);
    const item: BridgeItem = { kind: 'bridge', requestId: this.host.id('bridge'), tool: 'remember', target: { memory: true }, text: fact, state: 'awaiting' };
    settled(await this.approve(caller, item, auto, signal, this.toolGrant('remember')));
    if (this.host.policy() === 'off') throw new Error('The user turned off the FriedLiver tools.');
    return `Remembered: ${await this.host.remember(fact)}`;
  }

  /**
   * A browser tool call. Looking (snapshot, screenshot, console) goes ahead; acting (open, click,
   * type, back, reload) waits for the user unless the chat is on Full auto or they allowed the
   * browser for this chat. Only http and https URLs are opened.
   * Money, sending, deleting for good and passwords ask every time, in every mode (Full auto too), and are never
   * remembered: judged by app control's words (appControlMode.ts webRisk) on the control and, for a vaguely named one,
   * the page around it, read afresh before asking and again just before acting. The second check weighs them against
   * the person's own words in this chat, never the page's.
   */
  private async browser(caller: ChatView, call: BrowserCall, signal: AbortSignal): Promise<string> {
    if (!this.host.browser) throw new Error("FriedLiver's built-in browser isn't available in this editor.");
    if (call.tool === 'browser_open') call = { ...call, url: checkBrowserUrl(call.url) };
    // Awaited only when the chat already saw a remote page or there is a page to look at.
    const guard = this.guardsOn() && (this.remote.has(caller.id) || this.host.browserPage) ? await this.localPivot(caller.id, call) : this.noteRemote(caller.id, call);
    // Reading such a page is going there as well.
    if (this.onFullAuto(caller) && this.guardsOn() && call.tool !== 'browser_open' && call.tool !== 'browser_back' && call.tool !== 'browser_draw' && call.tool !== 'browser_blender' && this.remote.has(caller.id)) {
      const page = (await this.host.browserPage?.().catch(() => undefined))?.origin ?? '';
      if (page && isLocalName(page) === true && !this.namedByPerson(caller, page)) throw new Error(LEADS_HOME(`: a page from outside this computer led here, and this is ${clean(page, 80)}, on this computer or its network`));
    }
    if (!browserNeedsApproval(call.tool, undefined)) return this.host.browser(caller.id, call, signal);
    const askDownload = (d: DownloadInfo) => this.download(caller, d, signal);
    // Full auto by the owner's rule: only money, deleting, a new account and a one-time code ask (shared/fullAuto.ts).
    const byRule = this.onFullAuto(caller);
    // A page from outside that leads onto this computer or its network is not followed there, with no card for it, unless the person named the place.
    if (byRule && guard && !this.namedByPerson(caller, call.tool === 'browser_open' ? call.url : ((await this.host.browserPage?.().catch(() => undefined))?.origin ?? ''))) throw new Error(LEADS_HOME(guard));
    // Awaited only for a click or typing on a page the host can read (no wait before the card otherwise).
    const web = this.weighs(call) ? await this.webStep(caller, call, signal, byRule) : undefined;
    const text = web?.text ?? (call.tool === 'browser_open' ? call.url : call.tool === 'browser_click' ? (call.selector ?? `"${call.text}"`) : call.tool === 'browser_type' ? `${call.selector} ← ${call.text}` : '');
    // Money, sending, deleting for good, passwords, or a step the person never asked for: every time, in every mode.
    // An address that does something by being opened is asked for as the click that would do it (not on this computer: a dev server).
    const does = this.opensToDo(call);
    const found: FullAutoKind | undefined = byRule ? (web?.kind ?? (call.tool === 'browser_open' && !onThisComputer(call.url) ? urlKind(call.url, does || openRisk(call.url, 'unknown') !== 'none') : 'none')) : undefined;
    const kind = found && (askedFor(this.latestWords(caller), found, text) ? 'none' : asksOnFullAuto(found));
    if (kind !== undefined && call.tool === 'browser_click' && web && (web.expect.risk === 'send' || SENDS_WORD.test(web.expect.label) || GIVES_WORD.test(web.expect.label)) && heldBack(forThisJob(this.allWords(caller)), { what: goingOf(web.expect.label), words: web.text, receivers: receiversIn(web.expect.holds ?? []) })) throw new Error(ONLY_PREPARE);
    const forGood = !!web?.final || !!web?.money || does;
    const place = `web:${web ? web.expect.origin ?? '' : call.tool === 'browser_open' ? siteOrigin(call.url) ?? '' : ''}`;
    const before = forGood ? this.host.journal?.mayHave(place) : undefined;
    // On Full auto it is no card more (the owner: only payments ask): it is not done this once, and the agent looks first.
    if (before && kind === 'none') this.lookFirst(place, before);
    const always = kind !== undefined ? kind !== 'none' : !!web?.always || does || !!before;
    // A purchase or a form submit by its words asks every time outside Full auto: never "this chat" or a remembered site.
    // So does a remote page steering it onto this computer or its network: not even Full auto.
    const careful = kind !== undefined ? always : !!guard || always || !!web?.money || browserRisk(call.tool, call.tool === 'browser_click' ? `${call.selector ?? ''} ${call.text ?? ''}` : text).tone === 'careful';
    // Maya looking something up in FriedLiver's browser: a page opened to be read asks no more than the same page in the person's own.
    const lookUp = !!caller.likeAPerson && !careful && (call.tool === 'browser_open' || call.tool === 'browser_back') && !!this.host.system;
    const allowed = (kind !== undefined && !always) || (!guard && !always && !browserNeedsApproval(call.tool, caller.approval)) || lookUp || (!careful && this.allowedChats.has(`${caller.id} browser`));
    // The site it acts on: what "Always allow" remembers, and what browser.ts checks again just before acting.
    const origin = allowed || !this.host.permissions ? undefined : call.tool === 'browser_open' ? siteOrigin(call.url) : siteOrigin((await this.host.browserPage?.().catch(() => undefined))?.origin ?? '');
    const remembered = origin && !careful ? this.host.permissions?.site(origin) : undefined;
    const auto = allowed || !!remembered;
    if (!auto) this.room(caller.id);
    const why = kind !== undefined ? (kind === 'none' ? undefined : (kind === 'money' && before && mayHaveWords(before)) || FULL_AUTO_WORDS[kind]) : ((before && mayHaveWords(before)) ?? guard ?? web?.why ?? (does ? OPENS_TO_DO : undefined));
    const item: BridgeItem = {
      kind: 'bridge',
      requestId: this.host.id('bridge'),
      tool: call.tool as BridgeItem['tool'],
      target: { browser: true },
      text,
      state: 'awaiting',
      ...(remembered ? { auto: `Always allowed: ${origin}` } : {}),
      ...(why ? { guard: clean(why, 200) } : {}),
      ...(always ? { once: true as const } : {}),
      ...(web?.final ? { final: true as const } : {}),
      ...(web?.money ? { money: true as const } : {}),
      ...(web?.money && web.moneyLine ? { moneyLine: web.moneyLine } : {}),
    };
    // Careful: no grant to remember, but the origin still rides along for the card and browser.ts's recheck.
    const answer = await this.approve(caller, careful && !always ? { ...item, ...(origin ? { always: origin } : {}) } : item, auto, signal, origin && !careful ? { kind: 'site', origin } : undefined, careful);
    if (before && (answer === 'allowed' || answer === 'denied')) this.host.journal?.settled(place);
    settled(answer);
    if (!auto) this.clickedOn();
    const holds = this.host.holds?.();
    // Either can change while the user decides.
    if (this.host.policy() === 'off') throw new Error('The user turned off the FriedLiver tools.');
    if (!this.chat(caller.id)) throw new Error('This chat was closed in FriedLiver.');
    // What the person saw is what it acts on: read again now, and by browser.ts once more just before acting.
    if (web && (!auto || kind === 'none')) web.expect.approved = true;
    // Said "wait" since it was asked about: it waits like a step in an app, and is then looked at again.
    await this.whenUnheld(caller.id, always || careful, holds, signal, async () => web && this.sameWeb(call, web));
    const wrote = this.host.journal?.begin({ chatId: caller.id, what: `${call.tool === 'browser_open' ? 'Open' : call.tool === 'browser_type' ? 'Type into' : 'Click'} ${clean(call.tool === 'browser_type' ? call.selector : text, 160)}`, target: place, final: forGood });
    this.begun.add(call);
    let out = '';
    try {
      out = await this.acts(caller.id, () => this.host.browser!(caller.id, call, signal, origin && call.tool !== 'browser_open' ? origin : undefined, askDownload, web?.expect));
      wrote?.('done');
    } catch (err) {
      out = err instanceof Error ? `Not done: ${err.message}` : 'Not done:';
      wrote?.(/Nothing was done/.test(String(err)) ? undefined : 'cut');
      throw err;
    } finally {
      const grants = !!web && call.tool === 'browser_click' && web.expect.risk === 'caution' && stepKinds({ risk: 'caution', text: web.text, values: [], context: [] }).includes('permission');
      if (web && kind === 'none' && (web.expect.risk === 'send' || grants)) this.tellWent(caller.id, [{ ok: wentHow(out) === 'did', text: `${grants ? 'Access changed' : 'Sent'}: ${[web.text, ...(web.expect.holds ?? [])].join(' · ')}` }]);
    }
    return out;
  }

  /** Whether the person's own words in this chat name that very address: its host, and its port where it has one. */
  private namedByPerson(caller: ChatView, url: string): boolean {
    let host: string;
    try {
      host = new URL(url).host.toLowerCase();
    } catch {
      return false;
    }
    const said = this.personsWords(caller).toLowerCase();
    for (let i = said.indexOf(host); i >= 0; i = said.indexOf(host, i + 1)) {
      // "10.0.0.1" is no "10.0.0.12", and "localhost" no "localhost:9200" or "localhost.evil.com".
      if (!/[\w.-]/.test(said[i - 1] ?? '') && !/^([\w-]|[.:][\w])/.test(said.slice(i + host.length))) return true;
    }
    return false;
  }

  /** Not done this once: the agent is told that it may be done already, and to look; asked for again after that, it goes. */
  private lookFirst(place: string, before: MayHave): never {
    this.host.journal?.settled(place);
    throw new Error(`Not done: ${mayHaveWords(before)} If it was not done, ask for this step again.`);
  }

  private opensToDo(call: BrowserCall): boolean {
    return call.tool === 'browser_open' && !onThisComputer(call.url) && openRisk(call.url, call.effect) !== 'none';
  }

  /** Whether webStep weighs this call: a click or typing, with a host that can read the page. */
  private weighs(call: BrowserCall): boolean {
    return (call.tool === 'browser_click' || call.tool === 'browser_type') && !!this.host.browserTarget;
  }

  /**
   * A browser click or typing, weighed: the control read afresh from the page, its risk by app control's words, and
   * for what spends, sends, deletes or grants the second check against the person's own words. Undefined for other
   * tools or where the host cannot read the page (tests' hosts); a page that could not be read counts as caution.
   */
  private async webStep(
    caller: ChatView | undefined,
    call: BrowserCall,
    signal: AbortSignal,
    byRule = false,
  ): Promise<{ text: string; kind?: FullAutoKind; always: boolean; why?: string; final: boolean; money: boolean; moneyLine?: string; expect: ExpectTarget } | undefined> {
    if ((call.tool !== 'browser_click' && call.tool !== 'browser_type') || !this.host.browserTarget) return undefined;
    const t = await this.host.browserTarget(call).catch(() => null);
    if (t && 'missing' in t) throw new Error(t.missing);
    const effect = call.tool === 'browser_click' ? call.effect : undefined;
    const risk = webStepRisk(call.tool, t, effect);
    const what = t ? clean(t.what, 120) : call.tool === 'browser_click' ? clean(call.selector ?? `“${call.text ?? ''}”`, 120) : clean(call.selector, 120);
    // The card says what it does and where, and the page's words when they raised the risk; never a password typed.
    // What it is on Full auto, from the page alone (shared/fullAuto.ts).
    const holds = t?.holds?.filter((h) => h.includes(' = ')).map((h) => ({ role: 'text field', name: h.split(' = ')[0], value: h.slice(h.indexOf(' = ') + 3) }));
    const kind: FullAutoKind | undefined = !byRule ? undefined : !t ? 'unread' : fullAutoKind({ risk: call.tool === 'browser_click' ? webStepRisk(call.tool, t, effect === 'irreversible' ? effect : 'reversible') : risk, how: call.tool === 'browser_type' ? 'write' : 'press', role: /^link\b/i.test(t.what) ? 'link' : 'button', name: t.label, web: true, ...(t.holds ? {} : { formUnread: true }), ...(effect === 'irreversible' ? { said: true } : {}), window: t.holds || t.around || call.tool === 'browser_type' ? [...(holds ?? []), ...(t.around ? [{ role: 'heading', name: t.around.slice(0, 150) }, ...(call.tool === 'browser_type' ? wordsAround(t.around, t.label) : [{ role: 'text', name: t.around }])] : [])] : null });
    // A PIN, a passcode or a card's own code is never filled, in any mode.
    if (t && call.tool === 'browser_type') {
      const field = secretField(t.label, wordsAround(t.around, t.label));
      // (A password keeps the card it had outside Full auto.)
      if (typeof field === 'object' && field.refuse === PIN_REFUSED && !plainPassword(t.label)) throw new Error(PIN_REFUSED);
    }
    // Never filled on Full auto: a password, a PIN, a card's own code.
    if (byRule && t && call.tool === 'browser_type') {
      const field = secretField(t.label, wordsAround(t.around, t.label));
      if (typeof field === 'object') throw new Error(field.refuse);
      if (kind === 'secret') throw new Error(PIN_REFUSED);
    }
    const typed = call.tool === 'browser_type' ? (risk === 'secrets' || kind === 'code' ? `•••••••• (${call.text.length} characters)` : `“${clean(call.text, 200)}”`) : '';
    const site = t ? ` on ${clean(t.origin.replace(/^https?:\/\//, ''), 80)}` : '';
    const raised = t && call.tool === 'browser_click' && webRisk(call.tool, t) !== 'none' && webRisk(call.tool, { ...t, around: '', paymentForm: false, paymentPage: false }) === 'none';
    const page = raised ? ` on a page that says “${clean(t!.around, 160)}”` : !t ? ' (FriedLiver could not read the page around it)' : '';
    const text = call.tool === 'browser_click' ? `Click ${what}${site}${page}` : `Type ${typed} into ${what}${site}`;
    const always = webAsksEveryTime(risk);
    const settings = this.host.system?.settings();
    // The second check: the person's own words in this chat (never the page's) must ask for what this spends or sends.
    // An external session has no person's words here: it asks for the risk itself.
    // "Don't send it", "stop before submitting" (the person's latest words): a click that sends or submits is asked, saying so.
    const held = caller && call.tool === 'browser_click' && stepKinds({ risk, text, values: [], context: [] }).includes('send') && holdsSend(this.latestWords(caller)) ? HELD_SEND : undefined;
    const unasked = byRule ? undefined : held ?? (always && caller
      ? await secondCheck(settings?.secondCheck ?? 'rules', this.personsWords(caller), { risk, text, values: call.tool === 'browser_type' && risk !== 'secrets' ? [call.text] : [], context: t ? [t.label, t.around].filter(Boolean) : [] }, this.host.system?.secondCheckModel, signal)
      : undefined);
    const why = unasked ?? (always ? WEB_RISK_WORDS[risk as keyof typeof WEB_RISK_WORDS] : undefined);
    // A money card leads with one line, "Book · ₹9,028 · EaseMyTrip"; the page's words go behind "Details".
    const moneyLine = risk === 'money' ? clean(moneySummary({ label: t?.label || what, around: t?.around ?? '', ...(t ? { site: t.origin } : {}) }), 160) : undefined;
    return { text, ...(kind !== undefined ? { kind } : {}), always: always || !!unasked, ...(why ? { why } : {}), final: risk === 'money' || risk === 'send' || risk === 'caution', money: risk === 'money' && kind !== 'none', ...(moneyLine && kind !== 'none' ? { moneyLine } : {}), expect: { label: t?.label ?? '', risk, ...(t ? { origin: t.origin } : {}), ...(t?.holds ? { holds: t.holds } : {}) } };
  }

  /**
   * The control read again after the person answered: the same name, site and risk, or nothing happens. A page that
   * could not be read before was asked about as caution: now it must be readable and risk nothing.
   */
  private async sameWeb(call: BrowserCall, web: { expect: ExpectTarget }): Promise<void> {
    if ((call.tool !== 'browser_click' && call.tool !== 'browser_type') || !this.host.browserTarget) return;
    const now = await this.host.browserTarget(call).catch(() => null);
    const t = now && !('missing' in now) ? now : null;
    const risk = t ? webStepRisk(call.tool, t, call.tool === 'browser_click' ? call.effect : undefined) : undefined;
    if (t && web.expect.origin === undefined && risk === 'none') {
      web.expect = { label: t.label, risk: risk, origin: t.origin };
      return;
    }
    if (!t || t.label !== web.expect.label || t.origin !== web.expect.origin || risk !== web.expect.risk) {
      throw new Error('What this would act on changed after it was checked (the page, the control or what it says around it); nothing was done. Ask again.');
    }
  }

  /**
   * Whether this browser call takes the chat from a page outside this computer onto it or its
   * network (localhost, private and link-local addresses, by what the name resolves to): why, or
   * undefined. A chat that stayed on local pages, like the user's own dev server, goes on as before.
   * ponytail: checked when asked, not when the browser connects; a name that rebinds between the
   * two, or a link click that navigates there, gets through. Pinning in browser.ts would close it.
   */
  private async localPivot(chatId: string, call: BrowserCall): Promise<string | undefined> {
    const page = (await this.host.browserPage?.().catch(() => undefined))?.origin;
    if (page && page !== 'null' && isLocalName(page) !== true) this.remote.add(chatId);
    if (!this.remote.has(chatId)) return this.noteRemote(chatId, call);
    this.noteRemote(chatId, call);
    // Where it acts: a URL to open, by what it resolves to now; or the page already loaded, by its name.
    const target = call.tool === 'browser_open' ? call.url : browserNeedsApproval(call.tool, undefined) ? page : undefined;
    if (!target || !(call.tool === 'browser_open' ? await isLocalTarget(target, this.host.lookup) : isLocalName(target) === true)) return undefined;
    let host = target;
    try {
      host = new URL(target).host;
    } catch {
      // keep it whole
    }
    return `${STILL_ASKS}: a page from outside this computer led here, and this reaches ${clean(host, 80)}, on this computer or its network`;
  }

  /** A page the chat opens counts as remote by its name: a name that turns out local only makes it ask more. */
  private noteRemote(chatId: string, call: BrowserCall): undefined {
    if (call.tool === 'browser_open' && isLocalName(call.url) !== true) this.remote.add(chatId);
    return undefined;
  }

  private guardsOn(): boolean {
    return this.host.fullAutoGuards?.() !== false;
  }

  /**
   * A download the page started during this chat's browser action. It waits for the user, once only,
   * whatever the chat's level (Full auto included) unless the user turned Full auto's hard limits off;
   * then Full auto and "this chat" cover it below 500 MB. Nothing is saved until the answer.
   */
  private async download(caller: ChatView, d: DownloadInfo, signal: AbortSignal): Promise<boolean> {
    const byRule = this.onFullAuto(caller);
    const guard = this.guardsOn() && !byRule;
    const large = d.totalBytes > LARGE_DOWNLOAD_BYTES;
    const key = `${caller.id} download`;
    const auto = byRule || !guard && !large && (!browserNeedsApproval('browser_click', this.chat(caller.id)?.approval ?? caller.approval) || this.allowedChats.has(key));
    if (!auto) this.room(caller.id);
    const origin = siteOrigin(d.url);
    const item: BridgeItem = {
      kind: 'bridge',
      requestId: this.host.id('bridge'),
      tool: 'browser_download',
      target: { browser: true },
      text: clean(describeForApproval(d), 160),
      state: 'awaiting',
      ...(origin ? { always: origin } : {}),
      ...(large || guard ? { once: true as const } : {}),
      ...(guard ? { guard: `${STILL_ASKS}: an agent started this download` } : {}),
    };
    const answer = await this.approve(caller, item, auto, signal, undefined, false, key);
    const ok = answer === 'allowed' && this.host.policy() !== 'off' && !!this.chat(caller.id);
    if (ok) this.host.downloaded?.(caller.id, d.path || d.filename);
    return ok;
  }

  /** A download a Claude Code browser action started: its own popup, "this session" covers later ones under 500 MB. */
  private async externalDownload(id: string, d: DownloadInfo, signal: AbortSignal): Promise<boolean> {
    const large = d.totalBytes > LARGE_DOWNLOAD_BYTES;
    const key = `${id} download`;
    if (!large && (this.host.externalAutoApprove?.() || this.allowedChats.has(key))) return true;
    this.room(id);
    const answer = await this.waitFor(id, key, 'Claude Code wants to download a file in the browser', clean(describeForApproval(d), 160), signal, undefined, false, large);
    return answer === 'allowed' && this.host.policy() !== 'off';
  }

  /**
   * A browser call from outside FriedLiver (Claude Code). Like a chat on Ask, but the popup says
   * exactly what it will do and where, and "Allow for this session" holds for this MCP session on
   * this origin only. Skips asking only under friedliver.browser.externalAutoApprove.
   */
  private async external(id: string, call: BrowserCall, signal: AbortSignal): Promise<string> {
    if (!this.host.browser) throw new Error("FriedLiver's built-in browser isn't available in this editor.");
    // Painting asks nobody, so a program outside FriedLiver puts no files among the person's own with it.
    if ((call.tool === 'browser_draw' || call.tool === 'browser_blender') && call.saveAs !== undefined) throw new Error('Only FriedLiver\'s own chats can keep a picture with save_as. Nothing was made; ask again without it.');
    if (call.tool === 'browser_open') call = { ...call, url: checkBrowserUrl(call.url) };
    const askDownload = (d: DownloadInfo) => this.externalDownload(id, d, signal);
    if (browserNeedsApproval(call.tool, undefined)) {
      const page = (await this.host.browserPage?.(call.tool === 'browser_type' ? call.selector : undefined).catch(() => undefined)) ?? { password: true };
      const origin = call.tool === 'browser_open' ? new URL(call.url).origin : (page.origin ?? 'an unknown page');
      const allowKey = `${id} browser ${origin}`;
      // 'an unknown page' is no origin: it never matches a rule and can't be always allowed.
      const site = siteOrigin(origin);
      // Money, sending, deleting for good and passwords: every time, even with externalAutoApprove (no person's words here to ground it).
      const web = this.weighs(call) ? await this.webStep(undefined, call, signal) : undefined;
      const always = (!!web && webAsksEveryTime(web.expect.risk)) || this.opensToDo(call);
      // A purchase or a form submit asks every time, once only: never this session's OK or a remembered site.
      const careful = always || (call.tool === 'browser_click' && browserRisk(call.tool, `${call.selector ?? ''} ${call.text ?? ''}`).tone === 'careful');
      const autoApprove = !!this.host.externalAutoApprove?.() && !always;
      if (!autoApprove && (careful || (!this.allowedChats.has(allowKey) && !(site && this.host.permissions?.site(site))))) {
        this.room(id);
        const title = `Claude Code wants to ${BROWSER_VERBS[call.tool as BridgeItem['tool']] ?? 'use'} in the browser`;
        const grant = site && this.host.permissions && !careful ? { grant: { kind: 'site' as const, origin: site }, agent: EXTERNAL_AGENT } : undefined;
        const detail = always && web ? `${clean(origin)}: ${clean(web.text, 200)}. ${web.why ?? ''}` : `${clean(origin)}: ${externalDetail(call, page.password)}`;
        settled(await this.waitFor(id, allowKey, title, clean(detail, 300), signal, grant, careful, always));
        if (this.host.policy() === 'off') throw new Error('The user turned off the FriedLiver tools.');
      }
      if (web && always) web.expect.approved = true;
      const holds = this.host.holds?.();
      await this.whenUnheld(id, always || careful, holds, signal, async () => web && this.sameWeb(call, web));
      if (!autoApprove && call.tool !== 'browser_open') {
        // The OK was for this origin: if the page moved on meanwhile, nothing happens. browser.ts checks again just before it acts.
        const now = (await this.host.browserPage?.().catch(() => undefined))?.origin;
        if (now !== origin) throw new Error(`The page changed to ${clean(now ?? 'an unknown page')} after you approved; ask again.`);
        return this.host.browser(id, call, signal, origin, askDownload, web?.expect);
      }
      if (web) return this.host.browser(id, call, signal, undefined, askDownload, web.expect);
    }
    return this.host.browser(id, call, signal, undefined, askDownload);
  }

  /** A chat on Full auto, with friedliver.system.fullAutoAllowed on and the words confirmed once, as it is now: the owner's rule of 2026-12-25 holds for it and for no other. */
  private onFullAuto(caller: ChatView): boolean {
    if ((this.chat(caller.id) ?? caller).approval !== 'full') return false;
    const settings = this.host.system?.settings();
    if (settings?.fullAutoAllowed && !settings.fullAutoConfirmed) this.host.system?.offerFullAuto?.();
    return !!settings?.fullAutoAllowed && !!settings.fullAutoConfirmed;
  }
  /** Sent, or access given, without a card: one line each, to whom and what. */
  private tellWent(chatId: string, went: readonly Went[]): void {
    if (went.length) this.host.dispatch({ t: 'items', chatId, items: went.map((w) => ({ kind: 'notice', text: `Full auto, not asked. ${clean(wentWords(w), 400)}`, tone: 'info' })), at: Date.now() });
  }
  /** Where a chat replaced the words of a document that is not saved since. */
  private readonly replacedText = new Set<string>();
  /** Calls that filled in a one-time code: what they held is kept nowhere. */
  private readonly coded = new WeakSet<object>();
  private toKeep(call: SystemCall): SystemCall {
    if (!this.coded.has(call)) {
      // Refused or stopped, in a plan or alone, a code or a PIN is kept nowhere either; nor one that is copied to be pasted.
      if (call.tool === 'system_clipboard_write' && /^\s*\d[\d -]{2,10}\d\s*$/.test(call.text)) return { ...call, text: '•'.repeat(call.text.length) };
      const hide = this.host.system?.hide;
      if (!hide) return call;
      const was = JSON.stringify(call);
      const now = hide(was);
      return now === was ? call : (JSON.parse(now) as SystemCall);
    }
    return { ...call, ...('value' in call ? { value: '•'.repeat(call.value.length) } : {}), ...('text' in call && call.text ? { text: '•'.repeat(call.text.length) } : {}) } as SystemCall;
  }
  filledCode(call: object): boolean {
    return this.coded.has(call);
  }
  /** The person's mode for apps, a chat on Full auto working in them as Do it. */
  private appMode(settings: ReturnType<SystemHost['settings']>, caller: ChatView | undefined): UiMode {
    return !!caller && caller.approval === 'full' && settings.fullAutoAllowed ? 'doit' : (settings.appControl ?? 'careful');
  }
  /** What the person's settings ask of an agent that works in apps: Do it's rules, how they work beside it, their own words. */
  private ownNotes(settings: ReturnType<SystemHost['settings']>, caller: ChatView | undefined): string[] {
    const work = settings.whileIWork;
    return [caller && this.onFullAuto(caller) && this.host.system?.onFullAuto ? FULL_AUTO_INSTRUCTIONS : this.appMode(settings, caller) === 'doit' ? DOIT_INSTRUCTIONS : '', work === 'background' ? BACKGROUND_NOTE : work === 'pause' ? pauseNote(settings.autoResume) : '', instructionsNote(settings.instructions)].filter(Boolean);
  }
  /**
   * Do it's rules (stop before money, deleting, sending on) come with the first answer from an app in a chat, whatever
   * it is: they came only with a window that could be read, so an agent working from pictures never had them, and pressed
   * "Transfer now" (the benchmark's bank page, 2026-12-23).
   */
  private notesDue(chat: string, call: SystemCall, settings: ReturnType<SystemHost['settings']>, caller: ChatView | undefined): boolean {
    return this.appMode(settings, caller) === 'doit' && !this.notesSaid.has(chat) && (isUiTool(call.tool) || call.tool === 'system_open' || call.tool === 'system_screenshot_window');
  }
  private notesStand(chat: string, notes: string): boolean {
    const was = this.notesSaid.get(chat);
    if (was && was.notes === notes && ++was.reads < NOTES_AGAIN_READS && Date.now() - was.at < NOTES_AGAIN_MS) return true;
    if (this.notesSaid.size > 200) this.notesSaid.clear();
    this.notesSaid.set(chat, { notes, reads: 0, at: Date.now() });
    return false;
  }
  private readonly notesSaid = new Map<string, { notes: string; reads: number; at: number }>();

  private readCovered(id: string, settings: ReturnType<SystemHost['settings']>, mode: UiMode, target: string, risk: UiRisk): boolean {
    if (!settings.tools.system_ui_read || !alwaysAllowable('system_ui_read', target) || asksEveryTime(mode, risk)) return false;
    if (mode === 'doit' && !asksPerApp(mode, risk)) return true;
    return this.allowedChats.has(`${id} system system_ui_read ${target}`) || !!this.host.permissions?.system?.('system_ui_read', target);
  }

  /** A system_* call from a chat (`caller`) or an external session; every attempt goes in the audit log. */
  private async system(id: string, caller: ChatView | undefined, call: SystemCall, signal: AbortSignal): Promise<string> {
    this.asked.set(id, (this.asked.get(id) ?? 0) + 1);
    try {
      return await this.systemOne(id, caller, call, signal);
    } finally {
      const left = this.asked.get(id)! - 1;
      if (left) this.asked.set(id, left);
      else this.asked.delete(id);
    }
  }
  /** How many system_* calls each caller has open now: sent together, they are done one after another. */
  private readonly asked = new Map<string, number>();

  private async systemOne(id: string, caller: ChatView | undefined, call: SystemCall, signal: AbortSignal): Promise<string> {
    const agent = caller ? agentFace(caller.agent).name : EXTERNAL_AGENT;
    const log = (result: string) => this.host.system?.audit(auditLine({ at: Date.now(), agent, chat: caller?.id ?? id, call, result }));
    const info: Partial<Pick<SystemRecord, 'summary' | 'risk' | 'by' | 'final' | 'target'>> = {};
    const ended = this.host.system?.began?.(call.tool);
    const record = (ok: boolean, more: { error?: string; result?: string }) =>
      this.host.system?.record?.({ at: Date.now(), chatId: caller?.id ?? id, chat: caller?.title ?? agent, agent, call: this.toKeep(call), target: info.target ?? '', summary: info.summary ?? call.tool, risk: info.risk ?? 'none', by: info.by ?? 'you', ok, ...(info.final ? { final: true } : {}), ...more });
    try {
      // A chat voice started like a person: the whole step (prepared, asked, run) as a person would, in front.
      const sys = this.host.system;
      // Only the app's name is another now: weighed again as it is, and asked for if it asks now (a browser is named
      // otherwise while its file dialog is in front; sky-107, 2026-12-30).
      const plain = async () => {
        for (let tries = 0; ; tries++) {
          try {
            return await this.systemCall(id, caller, call, signal, info);
          } catch (err) {
            if (!(err instanceof StepChanged) || !err.nameOnly || tries >= 2 || signal.aborted) throw err;
          }
        }
      };
      // Full auto: what a step is, is told by FriedLiver itself; what went out with nobody asked is told in the chat.
      const step = () =>
        caller && this.onFullAuto(caller) && sys?.onFullAuto
          ? sys.onFullAuto(async (told) => {
              try {
                return await plain();
              } finally {
                this.tellWent(caller.id, told.went);
                if (told.went.length) info.summary = clean(told.went.map(wentWords).join(' | '), 600);
              }
            }, () => this.onFullAuto(caller))
          : plain();
      const { text, summary } = caller?.likeAPerson && sys?.asAPerson ? await sys.asAPerson(step) : await step();
      log(`ok: ${summary}`);
      ended?.(!/^Not done\b/.test(text), summary);
      record(true, { result: text });
      // Stuck (the same step twice, or "not there" twice): the next window read says to look it up first.
      return caller ? this.stuck.after(this.chat(caller.id) ?? caller, call, true, text) : text;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(`not done: ${message}`);
      ended?.(false, info.summary ?? call.tool);
      record(false, { error: message });
      if (caller) this.stuck.after(this.chat(caller.id) ?? caller, call, false, message);
      const settings = this.host.system?.settings();
      const chatKey = caller?.id ?? id;
      const look = settings?.enabled ? await this.lookAfter(message, id, settings, caller, call, signal) : '';
      if (settings?.enabled && !this.heard.has(call) && this.notesDue(chatKey, call, settings, caller)) {
        const notes = this.ownNotes(settings, caller).join('\n\n');
        this.notesStand(chatKey, notes);
        throw new Error(`${message}\n\n(FriedLiver's notes, from the user's settings:)\n\n${notes}${look}`, { cause: err });
      }
      if (look) throw new Error(`${message}${look}`, { cause: err });
      throw err;
    }
  }

  /**
   * A step refused because the window is not as the agent last read it (a control that is gone or off, an old read, a closed
   * window) is always followed by a read: it is handed back with the refusal, where reading that app needs no card. The
   * same read as system_ui_read, counted as one. '' for any other refusal, and where it cannot be read.
   */
  private async lookAfter(message: string, id: string, settings: ReturnType<SystemHost['settings']>, caller: ChatView | undefined, call: SystemCall, signal: AbortSignal): Promise<string> {
    const sys = this.host.system;
    if (!sys || !isUiTool(call.tool) || !('app' in call) || typeof call.app !== 'string' || !STALE.test(message) || signal.aborted || sys.paused?.()) return '';
    try {
      const read = await sys.prepare({ tool: 'system_ui_read', app: call.app });
      if (!this.readCovered(id, settings, this.appMode(settings, caller), read.target, read.risk ?? 'none') || !this.readRate.take(id)) return '';
      return `\n\nIts window now, read again for you:\n\n${await read.run(signal)}`;
    } catch {
      return '';
    }
  }

  /**
   * Asks unless the chat (or session) allowed exactly this tool on exactly this target, the user
   * always allowed it, or the chat is on Full auto and friedliver.system.fullAutoAllowed is on. The
   * clipboard, screenshots and terminal-like apps are asked for every time, whatever the rest says.
   * Checks again just before acting.
   */
  private async systemCall(id: string, caller: ChatView | undefined, call: SystemCall, signal: AbortSignal, info: Partial<Pick<SystemRecord, 'summary' | 'risk' | 'by' | 'final' | 'target'>> = {}): Promise<{ text: string; summary: string }> {
    const sys = this.host.system;
    if (!sys) throw new Error("FriedLiver's Mac & Windows control isn't available in this editor.");
    const searches = call.tool === 'system_open' && 'search' in call && call.search !== undefined;
    const on = () => {
      const s = sys.settings();
      if (!s.enabled) throw new Error('The user turned off Mac & Windows control in FriedLiver.');
      if (!s.tools[call.tool]) throw new Error(`The user turned off ${call.tool} in FriedLiver's settings.`);
      // Opening a page and searching on it also clicks and types.
      const off = searches ? (['system_ui_point', 'system_ui_type'] as const).find((t) => !s.tools[t]) : undefined;
      if (off) throw new Error(`The user turned off ${off} in FriedLiver's settings.`);
      // Like a person: in front ("pause"), unless they asked for the background, for this chat only; the person's own setting stays as it is.
      // And what they ask for aloud is done: only paying, and what cannot be taken back, still asks ("Do it"; the owner's rule).
      return caller?.likeAPerson ? { ...s, appControl: 'doit' as const, whileIWork: sys.personMode?.() ?? ('pause' as const) } : s;
    };
    const settings = on();
    // The person's latest words asked to be shown, not done for ("don't click", "show me where"): teach mode for this request.
    const said = this.heard.get(call);
    const latest = said ?? this.latestWords(caller);
    // Waiting shows nothing and does nothing: a slow app is waited for in this mode too.
    const waits = call.tool === 'system_ui_plan' && call.steps.every((s) => s.do === 'wait');
    if ((searches || (TEACH_REFUSES.has(call.tool) && !waits)) && showOnly(latest)) throw new Error(SHOW_ONLY_REFUSAL);
    if (call.tool === 'system_ui_read') {
      // Reading a part of a window (from a control in it) counts a quarter: exploring one deep page is not 120 windows.
      if (!this.readRate.take(id, 'from' in call && call.from ? SYSTEM_LIMITS.partReadWeight : 1)) throw new Error(`Too many window reads: at most ${SYSTEM_LIMITS.readsPerMinute} a minute (a part of a window counts a quarter). Wait a moment before the next.`);
    } else if (!this.systemRate.take(id)) throw new Error(`Too many system actions: at most ${SYSTEM_LIMITS.perMinute} a minute. Wait a moment before the next.`);
    // The person took over in "pause" and it resumes by itself: the step waits for them to be quiet (no card), then is
    // prepared from scratch below (the window may have changed) and checked again before acting, as every step is.
    let resumedNow = false;
    if ((searches || isUiTool(call.tool)) && call.tool !== 'system_ui_read' && sys.resumesByItself?.() && sys.resumed) resumedNow = await sys.resumed(signal);
    if (signal.aborted) throw new Error('The agent stopped waiting.');
    const prepared = await sys.prepare(call, said);
    markTool(call, 'prepared');
    // The usage meter, before the step: a brief notice at a lower threshold; at a pause threshold this step waits on the
    // person's "Continue?" on its card. Between steps only: a step that started is never cut off for the budget.
    const meterKey = caller?.id ?? id;
    const budget = isUiTool(call.tool) ? this.meter.before(meterKey, reportedFor(caller ? this.chat(caller.id) : undefined), settings.budget ?? NO_BUDGET, Date.now()) : undefined;
    if (budget) sys.meter?.(meterKey, budget.line, budget.percent);
    if (budget?.notice && caller) this.host.dispatch({ t: 'items', chatId: caller.id, items: [{ kind: 'notice', text: budget.notice, tone: 'info' }], at: Date.now() });
    const budgetPause = budget?.pause;
    // Inside apps, the user's mode (appControlMode.ts) decides what a risk stops for; a call without a risk keeps its own `once`.
    // A chat on Full auto works in apps as Do it (the owner, 2026-12-18: "approve every second time even after Full Auto
    // is selected" is not Full auto). What asks in every mode still asks: money, caution, secrets, the second check.
    const chatFullAuto = !!caller && caller.approval === 'full' && settings.fullAutoAllowed;
    // What this step is by the owner's rule for Full auto (shared/fullAuto.ts): only that asks there. Absent in every other mode.
    const found: FullAutoKind | undefined = chatFullAuto && settings.fullAutoConfirmed ? (prepared.known === 'delete' && saidNotToDelete(latest) ? 'delete' : prepared.kind) : undefined;
    // What the person's latest words asked for goes with no card, but for money.
    const wanted = !!found && prepared.risk !== 'money' && prepared.risk !== 'secrets' && askedFor(latest, found, prepared.text);
    const kind = wanted ? 'none' : found;
    if (prepared.known === 'code') this.coded.add(call);
    const mode: UiMode = isUiTool(call.tool) ? (chatFullAuto ? 'doit' : (settings.appControl ?? 'careful')) : 'careful';
    // After the person took over or stopped it, the next action in an app is theirs to allow, whatever the mode.
    const halted = (searches || isUiTool(call.tool) || call.tool === 'system_files' || call.tool === 'system_table' || call.tool === 'system_document') && call.tool !== 'system_ui_read' ? sys.paused?.() : undefined;
    // In the background, a step that needs the screen (keys, pointer, typing) never takes it unasked: now, when idle, or skip.
    const work = isUiTool(call.tool) ? settings.whileIWork : undefined;
    const needsScreen = work === 'background' && (SCREEN_TOOLS.includes(call.tool) || !!prepared.screen);
    // Hands-free ("Hey Jarvis, do it") and a chat in Full auto: such a step does not ask; it waits until the person has left mouse and keys
    // alone for a few seconds, as "When I'm idle" on its card would, and then runs. The other reasons to ask stand.
    const idleFirst = needsScreen && (!!settings.handsFree || chatFullAuto) && !!sys.idle;
    const screen = needsScreen && !idleFirst && kind === undefined;
    // The second check: a step that sends, spends, deletes, installs or grants, weighed against the person's own words
    // in this chat (never an app's): what they never asked for is asked, in every mode, saying so.
    // Moving the person's windows while they work (system_window in the background) is theirs to ask for, in their words.
    // "Don't send it", "stop before submitting": a step that sends is asked, in every mode, saying so.
    // Saving it as a draft is what "show me before you send" asks for.
    const sends = !savesDraft(call, prepared) && (prepared.risk === 'send' || (!!prepared.facts && stepKinds({ risk: prepared.risk ?? 'none', text: prepared.text, ...prepared.facts }).includes('send')));
    const held = isUiTool(call.tool) && sends && !(onlyFills(call) && prepared.risk !== 'send') && holdsSend(latest) ? HELD_SEND : undefined;
    // Said not to be sent: on Full auto no card would ask, so it is not done.
    if (kind !== undefined && prepared.risk === 'send' && isBooking(prepared.asks?.name || prepared.on?.name || '') && saidNotToBook(forThisJob(this.allWords(caller)))) throw new Error(ONLY_PREPARE);
    // "Do not send anything", said of an earlier job, is no word on the table they ask to have booked now (the 100 jobs, 2027-01-01).
    const asked = withoutCorrections(this.allWords(caller)) ?? latest;
    const orderedNow = isBooking(prepared.asks?.name || prepared.on?.name || '') && ordersBooking(asked) && !holdsNow([asked]).length;
    if (kind !== undefined && !orderedNow && (sends || (isUiTool(call.tool) && (SENDS_WORD.test(prepared.asks?.name ?? '') || GIVES_WORD.test(prepared.asks?.name ?? '')))) && !(onlyFills(call) && prepared.risk !== 'send') && heldBack(forThisJob(this.allWords(caller)), { what: goingOf(prepared.asks?.name ?? ''), words: `${prepared.text} ${prepared.on?.name ?? ''} ${(prepared.facts?.context ?? []).join(' ')} ${(prepared.shows ?? []).join(' ')}`, receivers: receiversIn([...(prepared.facts?.context ?? []), ...(prepared.shows ?? []), prepared.on?.name ?? '']) })) throw new Error(ONLY_PREPARE);
    // It may have been done already, just before FriedLiver crashed: the person decides on its card; on Full auto, where only
    // a payment has one, it is not done this once and the agent looks first.
    const before = cannotUndo(prepared.risk, prepared.text) ? this.host.journal?.mayHave(prepared.target) : undefined;
    if (before && kind === 'none') this.lookFirst(prepared.target, before);
    const unasked = kind !== undefined ? undefined :
      (before && mayHaveWords(before)) ??
      held ??
      (isUiTool(call.tool) && prepared.facts
        ? await secondCheck(settings.secondCheck ?? 'rules', this.personsWords(caller, settings.instructions), { risk: prepared.risk ?? 'none', text: prepared.text, ...prepared.facts }, sys.secondCheckModel, signal)
        : call.tool === 'system_window' && work === 'background'
          ? windowCheck(this.personsWords(caller, settings.instructions))
          : undefined);
    // Do it on a web page (option B) goes ahead for a vaguely named button; with "Only on sites I allow" only on those
    // sites (doitSites.ts), asking anywhere else and wherever the site cannot be told. Money, caution and secrets are `once` anyway.
    const offSite = kind === undefined && isUiTool(call.tool) && mode === 'doit' && prepared.risk === 'browser' ? siteAsks(!!settings.doitOnlyListedSites, settings.doitSites ?? [], prepared.site) : undefined;
    // Typing or filling over a document's words (select all then type, a fill of a text area that holds text): asked,
    // in every mode, unless the person asked for that text to be replaced. Hands-free with handsFreeOverwrite on: not
    // asked either when what is written is the text the person's own words asked for (askedToWrite). Only this card:
    // money, deleting, secrets and the second check ask as before.
    const words = this.personsWords(caller);
    const writeAsked = !!settings.handsFree && !!settings.handsFreeOverwrite && askedToWrite(words, prepared.writes ?? []);
    const overwrite = kind === undefined && !!prepared.overwrite && !askedToReplace(words) && !writeAsked ? OVERWRITE_WORDS : undefined;
    // "Do it": opening an app, listing apps, bringing one forward and a window's screenshot are harmless steps of a task:
    // no card (an app that holds secrets or runs commands still asks). Only money, caution, secrets and sending ask.
    // Said by the person themselves (an instant command: "open Chrome", "louder"), it is theirs already: no card asks them again.
    const harmless = (said !== undefined || (settings.appControl ?? 'careful') === 'doit' || chatFullAuto) && (doitHarmless(call.tool, prepared.target) || ((said !== undefined || !!settings.handsFree) && handsFreeHarmless(call.tool, prepared.target))) && !['money', 'caution', 'secrets', 'send'].includes(prepared.risk ?? 'none');
    // Hands-free's spending limit (spendLimit.ts): a purchase the person asked for, at a plain price within the limit and
    // the day's amount, takes one plain Allow on its card instead of the press-and-hold. It never goes by itself.
    const spendCheck = !!settings.handsFree && mode === 'doit' && prepared.risk === 'money' && !!caller && !!sys.spent && !unasked && !overwrite && !offSite && !halted
      ? withinSpend(prepared.price, settings.spend, sys.spent.list(), Date.now())
      : undefined;
    const spend = spendCheck && 'ok' in spendCheck ? spendCheck.ok : undefined;
    // A command run in a terminal or a command box is no message to anyone: Do it runs it as any other step.
    const runsIt = prepared.risk === 'send' && !!prepared.command;
    const own = !!prepared.own && !halted;
    const once = own ? !!budgetPause : kind !== undefined ? kind !== 'none' || !!budgetPause || !!halted : !!budgetPause || !!unasked || !!overwrite || !!offSite || !!halted || (!harmless && (screen || !alwaysAllowable(call.tool, prepared.target) || (prepared.risk !== undefined ? asksEveryTime(mode, prepared.risk) && !(runsIt && mode === 'doit') : !!prepared.once)));
    const allowKey = `${id} system ${call.tool} ${prepared.target}`;
    const grant: Grant | undefined = !once && this.host.permissions ? { kind: 'system', tool: call.tool, target: prepared.target } : undefined;
    const remembered = grant ? this.host.permissions?.system?.(call.tool, prepared.target) : undefined;
    // Inside apps Full auto works through Do it (`mode` above), so it stops where Do it stops; elsewhere it covers the call.
    const fullAuto = chatFullAuto && (kind !== undefined ? !once : !isUiTool(call.tool));
    // "Do it": a task is not stopped to ask about each app it passes through; what still asks is `once` above.
    const doit = (harmless && !once) || (mode === 'doit' && !once && prepared.risk !== undefined && !asksPerApp(mode, prepared.risk));
    // Drawing a note or showing a reply on the screen (system_ui_annotate, system_ui_say) never clicks or types: it is
    // not asked for, unless app control was stopped.
    const drawsOnly = (call.tool === 'system_ui_annotate' || call.tool === 'system_ui_say') && !halted && !budgetPause;
    const auto = drawsOnly || (!once && (own || fullAuto || this.allowedChats.has(allowKey) || !!remembered || doit));
    // For the history: what it was, and who let it go (the person on its card unless something standing covered it).
    const final = cannotUndo(prepared.risk, prepared.text);
    this.words.set(call, prepared.summary);
    const readAs = this.readAs.get(call);
    if (readAs && prepared.risk) readAs.risk = prepared.risk;
    if (readAs && prepared.on) readAs.on = { role: prepared.on.role, name: prepared.on.name, ...(prepared.on.id ? { id: prepared.on.id } : {}) };
    Object.assign(info, { summary: prepared.summary, risk: prepared.risk ?? 'none', target: prepared.target, final, by: (kind !== undefined && auto ? 'full-auto' : doit ? 'doit' : auto ? 'auto' : 'you') satisfies ApprovedBy });
    // Why it stops, in the owner's words, on the card.
    const riskWords = unasked ?? overwrite ?? offSite ?? (once && prepared.risk && prepared.risk !== 'none' ? (prepared.why ?? RISK_WORDS[prepared.risk]) : undefined);
    const kindWords = kind !== undefined && kind !== 'none' ? (kind === 'money' ? ((before && mayHaveWords(before)) ?? prepared.why ?? RISK_WORDS.money) : FULL_AUTO_WORDS[kind]) : undefined;
    const why = budgetPause
      ? budgetPause.text
      : halted
      ? `${halted} Allow to let the agent go on.`
      : screen
        ? `${SCREEN_WORDS}${riskWords ? ` ${riskWords}` : ''}`
        : kindWords && !spend
          ? kindWords
        : spend
          ? `Within your spending limit: pay ${prepared.price ?? ''}?`
          : riskWords;
    // Names come from disk (an app's folder name): no control or direction characters that could make it read as another.
    const shown = clean(prepared.target.replace(/^(app|url|file):/, ''), 300);
    if (caller) {
      if (!auto) this.room(id);
      const item: BridgeItem = {
        kind: 'bridge',
        requestId: this.host.id('bridge'),
        tool: call.tool,
        target: { system: shown },
        // The title already names an app or a Shortcut.
        text: [prepared.text === shown ? '' : prepared.text, ...(prepared.shows ?? [])].filter(Boolean).join('\n'),
        state: 'awaiting',
        ...(once ? { once: true as const } : {}),
        ...(why ? { guard: clean(why, 200) } : {}),
        ...(screen ? { screen: true as const } : {}),
        // What can't be taken back says so on its card before it runs (and in the history).
        ...(final ? { final: true as const } : {}),
        // Spending money: the red press-and-hold, whether its name says so or the words around it do.
        ...(prepared.risk === 'money' && !spend ? { money: true as const } : {}),
        ...(prepared.risk === 'money' && prepared.moneyLine ? { moneyLine: clean(prepared.moneyLine, 160) } : {}),
        ...(remembered ? { auto: `Always allowed${prepared.target ? `: ${shown}` : ''}` } : fullAuto ? { auto: 'Full auto' } : doit ? { auto: 'Do it' } : {}),
      };
      markTool(call, 'approval');
      if (screen && !why?.replace(SCREEN_WORDS, '').trim() && !auto && prepared.risk !== undefined && !asksPerApp(mode, prepared.risk) && mode === 'doit') this.forScreen.add(item.requestId);
      const answer = await this.approve(caller, item, auto, signal, grant, false, allowKey).finally(() => this.forScreen.delete(item.requestId));
      markTool(call, 'answered');
      // That very card, and no other reason on it.
      if (this.clicks.delete(item.requestId) && !auto && answer === 'allowed' && prepared.unsaid && why === prepared.why) this.toldHarmless.add(call);
      if (budgetPause && answer !== 'allowed') throw new Error(BUDGET_STOPPED);
      if (before && (answer === 'allowed' || answer === 'denied')) this.host.journal?.settled(prepared.target);
      settled(answer);
      // Counted once it is let go, not once it worked: the day's amount never comes out lower than what was paid.
      if (spend) sys.spent?.add({ at: Date.now(), ...spend });
      // "When I'm idle": the step waits for the person to leave mouse and keys alone, then is checked again below.
      if (this.idleAnswers.delete(item.requestId)) {
        if (!sys.idle) throw new Error("FriedLiver can't tell when you are idle here: ask the person to choose “Go now”.");
        await sys.idle(signal);
      }
      if (!this.chat(caller.id)) throw new Error('This chat was closed in FriedLiver.');
    } else if (!auto) {
      this.room(id);
      const title = `Claude Code wants to ${SYSTEM_VERBS[call.tool]}${call.tool === 'system_open' || call.tool === 'system_focus' || call.tool === 'system_shortcut' ? ` ${clean(shown, 60)}` : ''}`;
      markTool(call, 'approval');
      const answer = await this.waitFor(id, allowKey, title, clean([budgetPause?.text, prepared.text || prepared.summary, ...(prepared.shows ?? [])].filter(Boolean).join(' · '), 900), signal, grant ? { grant, agent: EXTERNAL_AGENT } : undefined, prepared.risk === 'money', once);
      markTool(call, 'answered');
      if (budgetPause && answer !== 'allowed') throw new Error(BUDGET_STOPPED);
      settled(answer);
    }
    if (budgetPause) this.meter.continued(meterKey, budgetPause.at);
    if (!auto) this.clickedOn();
    if (this.host.policy() === 'off') throw new Error('The user turned off the FriedLiver tools.');
    // Said "wait" while it was asked about: it waits, and is looked at again afterwards as after any wait.
    const holds = this.host.holds?.();
    const heldNow = await this.heldUp(id, prepared, holds, signal);
    // Decided: exactly this step may be done, once (authority.ts). Where it is done, nothing else is let go.
    if (kind !== undefined && auto && !this.onFullAuto(caller!)) throw new Error('This chat is no longer on Full auto. Ask again.');
    prepared.authorize?.(wanted ? 'asked' : kind === 'none' ? 'full-auto' : auto ? 'standing' : 'person');
    on();
    // Hands-free: a step that needs mouse and keys waits, without a card, until the person leaves them alone.
    if (caller?.busy && settings.whileIWork === 'pause' && ((isUiTool(call.tool) && call.tool !== 'system_ui_read') || call.tool === 'system_open')) sys.inFront?.();
    let idled = heldNow;
    if (idleFirst && sys.idle) {
      const chatId = caller?.id ?? id;
      this.host.screenWait?.(chatId, HANDS_FREE_IDLE_WORDS);
      try {
        await sys.idle(signal);
      } finally {
        this.host.screenWait?.(chatId, undefined);
      }
      idled = true;
    }
    // The person allowed it on its card after whatever they did meanwhile (their click on the card itself, or in another
    // app while it waited): that is their go-ahead, so a take-over seen while it waited no longer holds the next step.
    const answered = !!caller && !auto;
    if (halted || answered) sys.resume?.();
    // After acting in an app, the window read again comes back with the result, but only where reading that app
    // would have gone ahead without asking: an action allowed once is not a way to read what was never allowed.
    // A new instruction typed while the agent works goes to it at the next step boundary, as a redirect: a step not
    // started yet is not started, a plan drops its steps not run, and the agent plans again from the person's words.
    const redirected = () => !!caller && !!this.host.redirectWaiting?.(caller.id);
    // One screen for every agent: a step that needs it waits for the one using it, then holds it while it runs.
    const lock = sys.desktop && needsDesktop(call, work ?? settings.whileIWork, prepared.screen) ? sys.desktop : undefined;
    if (lock) {
      const chatId = caller?.id ?? id;
      const owner = { chatId, name: caller ? (caller.crew ?? agentFace(caller.agent).name) : EXTERNAL_AGENT };
      let waited = false;
      try {
        return await lock.hold(
          owner,
          signal,
          (held, letGo) => {
            this.host.screenWait?.(chatId, undefined);
            return this.systemRun(id, caller, call, held, settings, mode, prepared, redirected, waited || idled, answered, auto && !waited && !idled, letGo, resumedNow, holds);
          },
          (holder) => {
            waited = true;
            this.host.screenWait?.(chatId, screenWaitText(holder));
          },
        );
      } finally {
        this.host.screenWait?.(chatId, undefined);
      }
    }
    return this.systemRun(id, caller, call, signal, settings, mode, prepared, redirected, idled, answered, auto && !idled, undefined, resumedNow, holds);
  }

  /**
   * Waits while the person holds the work ("wait"); true when it did. What cannot be taken back does not go on from
   * there: its yes was given before the wait, and whoever says "go on" does not say it again.
   */
  private async heldUp(id: string, prepared: Prepared, holds: number | undefined, signal: AbortSignal): Promise<boolean> {
    return this.waitedOut(id, cannotUndo(prepared.risk, prepared.text) || /^(money|caution|send|secrets)$/.test(prepared.risk ?? ''), holds, signal);
  }

  /**
   * The wait itself, for any step. `asksAgain`: its yes was given before the wait and does not outlive it, nor one that
   * came and went since then (`holds`: how many there were when it was given). A hold nobody asked for (a noise, until it
   * was known to be one) is waited out too, but takes no yes away.
   */
  private async waitedOut(id: string, asksAgain: boolean, holds: number | undefined, signal: AbortSignal): Promise<boolean> {
    const held = this.host.held?.(signal, id);
    const asked = !!held && (this.host.askedToWait?.() ?? true);
    if (held) await held;
    const since = holds !== this.host.holds?.();
    if ((asked || since) && asksAgain) throw new Error(HELD_SINCE);
    return !!held || since;
  }

  /**
   * The person's click on Allow came after their "wait": it is their latest word, for this very step, so the wait is over.
   * Else the step waited for a "go on" they had no reason to say, and was then refused as allowed before it.
   */
  private clickedOn(): void {
    if (this.host.holding?.() && this.host.askedToWait?.()) this.host.goOn?.();
  }

  /** Waits the "wait" out, then looks; when the person said it during that look, all of it once more. */
  private async whenUnheld(id: string, asksAgain: boolean, holds: number | undefined, signal: AbortSignal, look: () => Promise<unknown>): Promise<void> {
    for (;;) {
      await this.waitedOut(id, asksAgain, holds, signal);
      const looked = this.host.holds?.();
      await look();
      if (!this.host.holding?.() && looked === this.host.holds?.()) return;
    }
  }

  /** The approved step itself: checked again against what was approved, then run. */
  private async systemRun(id: string, caller: ChatView | undefined, call: SystemCall, signal: AbortSignal, settings: ReturnType<SystemHost['settings']>, mode: UiMode, prepared: Prepared, redirected: () => boolean, waited = false, answered = false, unseen = false, screenFree?: () => void, resumedNow = false, holds?: number): Promise<{ text: string; summary: string }> {
    const sys = this.host.system!;
    const meterKey = caller?.id ?? id;
    if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Stopped.');
    // The file, app or window may have changed while the user decided (or while the step waited for the screen): act only on what they saw.
    // A step outside apps (opening a link or an app, listing, a notification) that went ahead at once (no card, no
    // countdown, no wait for the screen) was prepared a moment ago with nothing in between: it is not prepared again,
    // which took a second lookup off the path to the page (CI 49995554815). Inside an app the control is always read
    // again just before acting, even in Do it: its name or risk can change in that moment (docs/SYSTEM-CONTROL.md).
    // Inside an app the check is made cheap where it can be (Prepared.again): the control or the keyboard focus is asked
    // about again, and when the app answers exactly as it did for the card, with FriedLiver's own notes on the window
    // unchanged, the card's own Prepared is acted on; when that cannot be told, it is prepared again in full.
    markTool(call, 'recheck');
    let now: Prepared;
    let loose: boolean;
    for (;;) {
      // Said "wait" since (while it waited for the screen, or for the person to be idle).
      if (await this.heldUp(id, prepared, holds, signal)) [waited, unseen] = [true, false];
      const looked = this.host.holds?.();
      now = unseen && !isUiTool(call.tool) ? prepared : ((await prepared.again?.()) ?? (await sys.prepare(call, this.heard.get(call))));
      // After waiting for another agent's screen step, or after the person's click on the card itself took the front (it
      // moved the keyboard to FriedLiver), what depends only on which app is in front may read differently: the step
      // checks it again once its app is in front (RunHooks.approved).
      loose = waited || (answered && !!now.unfocused);
      const same = loose && now.steady !== undefined && prepared.steady !== undefined ? now.steady === prepared.steady : ticked(prepared.text, now.text);
      if (now.target !== prepared.target || !same || now.risk !== prepared.risk || now.kind !== prepared.kind) throw new StepChanged(!!caller && !answered && same && now.risk === prepared.risk && now.kind === prepared.kind);
      if (isUiTool(call.tool) && call.tool !== 'system_ui_read' && redirected()) return { text: `Not done: ${now.summary}.${this.redirect(caller!.id)}`, summary: `Not done (redirected): ${now.summary}` };
      // Said "wait" during this very look: not begun, and looked at once more afterwards.
      if (!this.host.holding?.() && looked === this.host.holds?.()) break;
    }
    // An app being opened is read as its own reads would be: in the person's mode for apps.
    // A spoken command with no agent behind it: nobody is there to read the window or the notes.
    const spoken = this.heard.has(call);
    const covered = !spoken && !!now.thenRead && this.readCovered(id, settings, call.tool === 'system_open' ? this.appMode(settings, caller) : mode, now.thenRead.target ?? now.target, now.thenRead.risk);
    // Only the wording that depends on the front app may differ after a wait; the step checks the field once in front.
    now.follows?.(prepared);
    const approved = loose && now.text !== prepared.text ? { approved: prepared.text } : {};
    let text: string;
    const turn = this.turns.get(meterKey);
    const wrote = this.coded.has(call) ? [] : call.tool === 'system_ui_plan' ? call.steps.flatMap((s) => (s.do === 'set_value' ? [s.value] : s.do === 'type' ? [s.text] : [])) : call.tool === 'system_ui_type' ? [call.text] : call.tool === 'system_ui_act' && call.action === 'set_value' ? [call.value] : [];
    const began = Date.now();
    const was = turn && sys.named?.(call);
    // As it is now: what the window holds is read anew by the step.
    const nodes = [...(was?.texts?.() ?? [])];
    const repeats = turn && (this.repeats.get(turn) ?? this.repeats.set(turn, newRepeats()).get(turn)!);
    if (repeats && again(repeats, call)) return { text: TWICE, summary: `Not done twice: ${now.summary}` };
    // The person's own clipboard is put nowhere unless they ask for it.
    const clip = clipboardUse(call, now.asks?.name || now.on?.name || '');
    if (caller && pastesFirst(clip) && sys.clipboardIsOurs && !asksForClipboard([...this.allWords(caller).slice(-3), this.heard.get(call) ?? '']) && !(await sys.clipboardIsOurs())) throw new Error(THEIR_CLIPBOARD);
    const copied = clip.includes('copies') ? await sys.copying?.() : undefined;
    this.begun.add(call);
    const more = () => (this.asked.get(id) ?? 1) > 1;
    let cut = false;
    const journaled = LOOKS.test(call.tool) ? undefined : this.host.journal?.begin({ chatId: meterKey, what: now.summary, target: now.target, final: cannotUndo(now.risk, now.text) });
    const ended = (e: { ok: boolean; result?: string; error?: string }) => journaled?.(endedStep({ at: 0, chatId: meterKey, call, summary: now.summary, ...e })?.ended);
    try {
      markTool(call, 'execute');
      text = await this.acts(meterKey, () => (covered ? now.thenRead!.run(signal, screenFree, verifiedReads.get(call), more) : now.run(signal, { redirected: () => redirected() || (!!this.host.holding?.() && (cut = true)), held: () => cut && !redirected(), more, ...approved })));
    } catch (err) {
      // Stopped or taken over while it acted: part of it may have happened. Never repeated blindly (skydive).
      if (isUiTool(call.tool) && call.tool !== 'system_ui_read' && sys.paused?.()) {
        ended({ ok: false, error: CUT_OFF_WORDS });
        throw new Error(`${err instanceof Error ? err.message : String(err)} ${CUT_OFF_WORDS}`, { cause: err });
      }
      ended({ ok: false, error: err instanceof Error ? err.message : String(err) });
      throw err;
    }
    ended({ ok: true, result: text });
    await copied?.();
    // A document whose whole text was replaced, and that is then saved: no card for it, but the person is told.
    if (now.kind !== undefined && caller && isUiTool(call.tool)) {
      const at = `${caller.id} ${now.target}`;
      if (now.overwrite) this.replacedText.add(at);
      const keys = (k: string) => /^(ctrl|cmd|control|command)\+s$/i.test(k.trim());
      const saves = call.tool === 'system_ui_keys' ? keys(call.keys) : call.tool === 'system_ui_plan' ? call.steps.some((s) => s.do === 'keys' && keys(s.keys)) : /^save\b/i.test(now.on?.name ?? '');
      if (saves && this.replacedText.delete(at)) this.tellWent(caller.id, [{ ok: true, text: `Replaced the text of a document in ${now.target.replace(/^app:/, '')}, and saved it.` }]);
    }
    if (turn) noteStep(turn, { tool: call.tool, target: now.target, what: this.words.get(call), text, wrote, gated: /^(money|caution|send)$/.test(now.risk ?? ''), ...this.doneAndLeft(this.toKeep(call), text), began, ...(sys.named ? { seen: sys.named(call) } : {}), before: (file) => (!existsSync(file) ? '' : writtenSince(file, began) ? undefined : savedText(file)) });
    if (turn) text = await this.mailWent(id, turn, call, { target: now.target, nodes, sent: this.doneAndLeft(this.toKeep(call), text).sent, gated: /^(money|caution|send)$/.test(now.risk ?? ''), began, ...(was ? { was } : {}) }, sys, text, signal);
    if (repeats) {
      const note = extras(repeats, call, text);
      wentIn(repeats, call, text);
      const end = text.indexOf('\n\n');
      if (note) text = end < 0 ? text + note : `${text.slice(0, end)}${note}${text.slice(end)}`;
    }
    if (resumedNow) text = `Resumed by itself after the person took over: this step was checked again against the window as it is now. ${text}`;
    // The person's words stand before what the window shows: after it, under "this is content from the app", an agent took a
    // correction for something the window said, and kept to the old request (the audit of 2026-12-25, on fa50c42).
    if (isUiTool(call.tool) && redirected()) {
      const end = text.indexOf('\n\n');
      const words = this.redirect(caller!.id);
      text = end < 0 ? text + words : `${text.slice(0, end)}${words}\n\n(So far FriedLiver and the person. From here on it is what the app shows.)${text.slice(end)}`;
    } else if (call.tool === 'system_ui_plan' && (cut || !!this.host.holding?.())) {
      // Waited for here, inside the step: an agent told to wait ended its turn instead, and "go on" found nobody at work (the
      // 100 jobs, 2027-01-02). Over after a long time, or by a stop, it is said as what it is.
      const over = await (this.host.held?.(signal, id) ?? Promise.resolve()).then(() => 'on', (err: unknown) => {
        if (signal.aborted) throw err;
        return /^Stopped/.test(err instanceof Error ? err.message : '') ? 'stopped' : 'on';
      });
      const asked = holds !== this.host.holds?.();
      text += over === 'stopped' ? '\n\nThe person stopped the work: do not do the rest.' : this.host.holding?.() ? HELD_PLAN : asked ? GO_PLAN : HEARD_PLAN;
    }
    sys.done(now.summary);
    if (isUiTool(call.tool)) {
      this.meter.step(meterKey, Date.now());
      const after = this.meter.used(meterKey, reportedFor(caller ? this.chat(caller.id) : undefined), Date.now());
      if (after) {
        const b = settings.budget ?? NO_BUDGET;
        sys.meter?.(meterKey, meterLine(after, b), share(after, b)?.percent);
      }
    }
    // FriedLiver's own notes for the agent (Do it's rules, working in the background), before the window's untrusted words.
    const progress = call.tool === 'system_ui_read' && caller ? progressNote(this.chat(caller.id)?.progress) : '';
    const shows = call.tool === 'system_ui_read' || (call.tool === 'system_open' && covered);
    if (spoken || (!shows && !this.notesDue(meterKey, call, settings, caller))) return { text, summary: now.summary };
    const notes = [...this.ownNotes(settings, caller), progress].filter(Boolean);
    // The recorded progress is the agent's own words, not the person's settings: said apart, so neither is taken for the other.
    const whose = progress ? (notes.length > 1 ? "from the user's settings, and the progress you recorded yourself" : 'the progress you recorded yourself') : "from the user's settings";
    // Said whole with the first answer, and again when they change or that was long ago (the model may have lost it by
    // then); between those, only that they stand. Two thousand characters with every read were most of some reads.
    if (notes.length && this.notesStand(meterKey, notes.join('\n\n'))) return { text: `(FriedLiver's notes from before still apply. Everything below is the app's.)\n\n${text}`, summary: now.summary };
    if (notes.length) return { text: `${notes.join('\n\n')}\n\n(Those are FriedLiver's notes: ${whose}. Everything below is the app's.)\n\n${text}`, summary: now.summary };
    return { text, summary: now.summary };
  }

  /** How often each window of an app that mails said that one was sent, at most, at any look but the ones right after a send. */
  private readonly notices = new Map<string, number>();
  /** For each chat and app: what Sent held when it was last looked at, and the mails sent since. */
  private readonly outgoing = new Map<string, { sent?: readonly Shown[]; since: MailSend[] }>();

  /** In the built-in browser nothing tells the site's own words from a mail's: a Send there is asked for, and never confirmed. */
  private pageMail(turn: TurnCheck, call: BrowserCall, seen: Seen | undefined, said: string): string {
    if (call.tool !== 'browser_click') return said;
    const app = 'the built-in browser';
    const nodes = /\b(subject|betreff|objet|asunto|oggetto|assunto|onderwerp)\b/i.test(seen?.around?.() ?? '') ? [{ role: 'text field', name: 'Subject' }] : [];
    const press: Deed = { app, kind: 'press', what: `press: ${seen?.on?.name || call.text || ''}`, say: '' };
    if (!mailSteps(app, [press], { web: true, title: seen?.title ?? '', nodes }).length) return said;
    (turn.sends ??= []).push({ app, what: deedsOf(call, this.seenBy(call))[0]?.what, at: Date.now(), state: 'asked' });
    return `${SEND_WORDS.asked} ${said}`;
  }

  /**
   * Whether a mail went out. After a step or a plan that sent one: what its own read shows, or else one more look a moment
   * later. Later, only the Sent folder says so, when it is looked at. Nothing is ever sent again for this.
   */
  private async mailWent(chatId: string, turn: TurnCheck, call: SystemCall, step: { target: string; was?: Seen; nodes: readonly Shown[]; sent: readonly Deed[]; gated: boolean; began: number }, sys: SystemHost, text: string, signal: AbortSignal): Promise<string> {
    const app = step.target.startsWith('app:') ? step.target.slice(4) : '';
    const seen = 'app' in call && call.app ? sys.named?.(call) : undefined;
    if (!seen || !app || !(isMail(app) || seen.web || isBrowserApp(app))) return text;
    const { was } = step;
    const sent = mailSteps(app, step.sent, { nodes: step.nodes, gated: step.gated, ...(was?.web ? { web: true } : {}), ...(was?.title === undefined ? {} : { title: was.title }), nameOf: (id) => was?.named(id)?.name || sys.controlSince?.('app' in call && call.app ? call.app : app, id, step.began)?.name });
    const filled = call.tool === 'system_ui_plan' ? call.steps.findLast((s) => s.do === 'set_value' && isSubject(was?.named(s.id))) : undefined;
    const subject = ((filled && 'value' in filled ? filled.value : undefined) ?? step.nodes.find(isSubject)?.value ?? '').trim();
    const mails = sent.map((d): MailSend => ({ app, what: d.what, at: step.began, state: 'asked', ...(was?.window ? { window: was.window } : {}), ...(subject ? { subject } : {}) }));
    const key = `${chatId} ${app}`;
    const out = this.outgoing.get(key) ?? { since: [] };
    if (mails.length || seen.title !== undefined) this.outgoing.set(key, out);
    out.since.push(...mails);
    if (mails.length) (turn.sends ??= []).push(...mails);
    const look = (window: string | undefined, title: string, nodes: readonly Shown[]) => {
      const said = window ? sentNotices(nodes, app) : 0;
      const [last] = mails.slice(-1);
      if (last) {
        if (mails.length === 1 && window && window === last.window && (isMail(app) || sameSite(was?.title ?? '', title)) && said > (this.notices.get(window) ?? Infinity)) last.state = 'submitted';
      } else if (window) this.notices.set(window, Math.max(said, this.notices.get(window) ?? 0));
      if (!isSentFolder(title)) return;
      settleSent(out.since, nodes, out.sent, Date.now());
      out.sent = nodes;
      out.since = out.since.filter((s) => s.state === 'asked');
    };
    // Without a title it was not read since the step.
    if (seen.title !== undefined) look(seen.window, seen.title, [...(seen.texts?.() ?? [])]);
    if (!mails.length) return text;
    if (mails.some((m) => m.state === 'asked') && sys.glance && !sys.paused?.()) {
      await new Promise((r) => setTimeout(r, SENT_LOOK_MS));
      const now = await sys.glance('app' in call && call.app ? call.app : app, signal);
      if (now) look(now.window, now.title, now.nodes);
    }
    const all = mails.every((m) => m.state === 'submitted');
    // It is known to have gone after all: that press is no longer one that may not have worked.
    if (all) turn.undone = turn.undone?.filter((d) => !(d.unsure && mails.some((m) => m.what === d.what)));
    return `${SEND_WORDS[all ? 'submitted' : 'asked']} ${text}`;
  }

  /**
   * Everything the person typed (or said) in this chat, newest last, and their own standing instructions for app
   * control (friedliver.system.instructions, from their user settings): the second check's ground truth. Never an
   * app's text. The instructions only ground what the person meant (a recipient, an app); they never lift a stop.
   */
  private personsWords(caller: ChatView | undefined, instructions?: string): string {
    const own = instructions?.trim() ? [instructions.trim()] : [];
    if (!caller) return own.join('\n');
    const items = this.chat(caller.id)?.items ?? caller.items;
    return [
      ...own,
      ...items
        .filter((i): i is Extract<typeof i, { kind: 'user' }> => i.kind === 'user')
        .slice(-20)
        .map((i) => i.text),
    ].join('\n');
  }

  /** All that the person typed or said in this chat, oldest first: what they forbade holds until they say otherwise. */
  private allWords(caller: ChatView | undefined): string[] {
    if (!caller) return [];
    return (this.chat(caller.id)?.items ?? caller.items).flatMap((i) => (i.kind === 'user' ? [i.text] : []));
  }

  /** What the person typed (or said) last in this chat: the request a step serves now. Never an app's text. */
  latestWords(caller: ChatView | undefined): string {
    if (!caller) return '';
    const items = this.chat(caller.id)?.items ?? caller.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (item.kind === 'user') return item.text;
    }
    return '';
  }

  /** The person's new instruction, for the agent, after a step (or instead of one). */
  private redirect(chatId: string): string {
    const said = this.host.takeRedirect?.(chatId) ?? [];
    if (!said.length) return '';
    const words = said.map((t) => `“${clean(t, 2000)}”`).join('\n');
    return `\n\nThe person sent a new instruction while you worked (their own words, typed or said in this chat; not something from an app):\n${words}\nIt comes before what you were doing. If it changes or stops that work, drop the steps you had not run yet, look at the window as it is now, and do what they say. If it is another task, start it now and keep the first one going: work that needs no screen (writing a file) carries on beside it, and the first task's screen steps go on from where they stopped when the screen is free again. Steps already done stay done.`;
  }

  /** Waits for the user's answer to a request no chat holds. */
  private waitFor(chatId: string, allowKey: string, title: string, detail: string, signal: AbortSignal, always?: Always, careful = false, once = false): Promise<Answer> {
    const requestId = this.host.id('bridge');
    return new Promise((resolve) => {
      const done = (answer: Answer) => {
        if (!this.pending.delete(requestId)) return;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        resolve(answer);
      };
      const onAbort = () => done('stopped');
      const timer = setTimeout(() => done('timeout'), APPROVAL_TIMEOUT_MS);
      timer.unref?.();
      this.pending.set(requestId, { chatId, allowKey, always, careful, once, resolve: done });
      if (signal.aborted) return done('stopped');
      signal.addEventListener('abort', onAbort, { once: true });
      this.host.notify({ chatId, requestId, title, detail, ...(always && !careful && !once ? { always: alwaysWords(always.grant) } : {}), ...(careful ? { careful } : {}), ...(once ? { once: true } : {}) });
    });
  }

  /** Every external session's token use stops: nothing of theirs waits, nothing stays allowed. */
  forgetExternal(): void {
    for (const p of [...this.pending.values()]) if (isExternal(p.chatId)) p.resolve('stopped');
    for (const key of [...this.allowedChats]) if (isExternal(key.split(' ')[0])) this.allowedChats.delete(key);
  }

  /** Throws when the chat already has as many requests waiting on the user as it may. */
  private room(chatId: string): void {
    if ([...this.pending.values()].filter((p) => p.chatId === chatId).length >= MAX_WAITING_PER_CHAT) {
      throw new Error(`${MAX_WAITING_PER_CHAT} of your requests already wait for the user. Wait for their answers before asking again.`);
    }
  }

  /** Cards that ask for the mouse and keyboard, and for nothing else. */
  private readonly forScreen = new Set<string>();
  /** The person said "in front of me": that answers the cards that only waited for their screen. */
  screenGiven(): void {
    for (const id of [...this.forScreen]) this.answer(id, 'allow');
  }

  /** The user's answer from a chat view or a notification. */
  answer(requestId: string, answer: BridgeAnswer, clicked = false): void {
    const p = this.pending.get(requestId);
    if (!p) return;
    if (clicked && answer !== 'deny') this.clicks.add(requestId);
    if (answer === 'allowIdle') this.idleAnswers.add(requestId);
    // A careful or once-only request is allowed once: a wider answer (from a stale view) does nothing more.
    if (p.careful && (answer === 'allowChat' || answer === 'allowAlways')) return;
    if (answer === 'allowChat' && !p.once) this.allowedChats.add(p.allowKey);
    // Remembered for every chat and later session; a request that offered nothing to remember is allowed once.
    if (answer === 'allowAlways' && p.always && !p.once) this.host.permissions?.add(p.always.grant, p.always.agent);
    p.resolve(answer === 'deny' ? 'denied' : 'allowed');
  }

  /**
   * The chat's turn ended or was stopped: nothing it asked for still waits on
   * the user. When stopped, the consultations it waits on stop too.
   */
  settle(chatId: string, stopped: boolean): void {
    for (const p of [...this.pending.values()]) if (p.chatId === chatId) p.resolve('stopped');
    if (!stopped) return;
    for (const target of this.waits.get(chatId) ?? []) void this.host.cancel(target);
    for (const [target, asker] of this.left) if (asker === chatId) void this.host.cancel(target);
  }

  /** The tools were turned off: nothing still waiting on the user goes ahead. */
  refuseAll(): void {
    for (const p of [...this.pending.values()]) p.resolve('stopped');
  }

  /** What each turn did, to tell a second time (repeats.ts). */
  private readonly repeats = new WeakMap<TurnCheck, Repeats>();
  /** A chat's turn starts: nothing done in apps yet. */
  turnBegan(chatId: string): void {
    this.turns.set(chatId, newTurn());
  }

  /**
   * The agent ended its turn with `last`: the line it is told when the last thing FriedLiver saw in an app says
   * otherwise, or was never looked at. Once a turn; nothing when all was confirmed, when it says itself that it is not
   * done or asks something, or when the person stopped it or sent something new.
   */
  unchecked(chatId: string, last: string): string | undefined {
    const turn = this.turns.get(chatId);
    if (!turn || turn.told || admits(last) || this.host.policy() === 'off' || this.host.system?.paused?.() || !this.host.system?.settings().enabled || this.host.redirectWaiting?.(chatId)) return undefined;
    fileThere(turn, writtenSince, savedText);
    const chat = this.chat(chatId);
    const line = unchecked(chat && this.onFullAuto(chat) ? onlyFailed(turn) : turn, this.latestWords(chat), existsSync, last);
    if (line) wasTold(turn);
    return line;
  }

  /** What was not done in this turn, in FriedLiver's own words, for the person. */
  notDone(chatId: string): string | undefined {
    const turn = this.turns.get(chatId);
    if (turn) fileThere(turn, writtenSince, savedText);
    return turn && notDoneLine(turn);
  }

  /**
   * The person asked something and the agent answered it in the chat, after working in an app: FriedLiver shows the
   * answer on the screen too, where the person is looking, and says so with a card in the chat. No step of the agent's:
   * it was told to do this itself and mostly did not (2026-12-23). Never a secret, nor once app control is stopped.
   */
  async showAnswer(chatId: string, last: string): Promise<void> {
    const turn = this.turns.get(chatId);
    const sys = this.host.system;
    if (!sys || !turn?.apps || turn.shown || this.host.policy() === 'off' || sys.paused?.()) return;
    const settings = sys.settings();
    if (!settings.enabled || !settings.tools.system_ui_say || !wantsAnswer(this.latestWords(this.chat(chatId)))) return;
    const text = answerCard(last);
    if (!text || redactSecrets(text) !== text) return;
    try {
      const card = await sys.prepare({ tool: 'system_ui_say', text, seconds: ANSWER_SECONDS });
      const late = new Promise<string>((r) => setTimeout(() => r(''), SAY_WAIT_MS).unref?.());
      if (!(await Promise.race([card.run(AbortSignal.timeout(SAY_WAIT_MS)), late])).startsWith('Shown')) return;
      turn.shown = true;
      const item: BridgeItem = { kind: 'bridge', requestId: this.host.id('bridge'), tool: 'system_ui_say', target: { system: '' }, text: card.text, state: 'allowed', auto: 'FriedLiver' };
      this.host.dispatch({ t: 'items', chatId, items: [item], at: Date.now() });
    } catch {
      // The answer is in the chat.
    }
  }

  forget(chatId: string): void {
    this.settle(chatId, true);
    this.remote.delete(chatId);
    // Every grant the chat holds: browser, memory, download, system … (keys are "<chatId> <what>").
    this.allowedChats.delete(chatId);
    for (const key of [...this.allowedChats]) if (key.startsWith(`${chatId} `)) this.allowedChats.delete(key);
    this.systemRate.forget(chatId);
    this.readRate.forget(chatId);
    this.meter.forget(chatId);
    this.stuck.forget(chatId);
    this.turns.delete(chatId);
    this.waits.delete(chatId);
    this.sentBack.delete(chatId);
  }

  /** Throws, with a message for the agent, when the call must not go ahead. */
  private check(caller: ChatView, call: ChatCall): void {
    if (call.tool === 'ask_agent' && !call.chatId) {
      const existing = this.host.consultation(caller.id, call.agent);
      if (existing) {
        this.reachable(caller, existing);
      } else if (caller.depth + 1 > MAX_LINK_DEPTH) {
        throw new Error(`Too many hops: agents may start chats only ${MAX_LINK_DEPTH} steps away from one the user started. Answer without asking further.`);
      }
      return;
    }
    const target = this.chat(call.chatId!);
    if (!target) throw new Error(`There is no chat ${call.chatId}. Use list_chats to see the open ones.`);
    if (call.tool === 'read_chat') {
      if (target.id === caller.id) throw new Error('That is this chat; you already have its history.');
      return;
    }
    if (call.tool === 'ask_agent' && target.agent !== call.agent) throw new Error(`${target.id} is a ${target.agent} chat, not ${call.agent}.`);
    this.reachable(caller, target);
  }

  /** Whether a chat may take a message from the caller: not itself, not part of a wait between them, and idle. */
  private reachable(caller: ChatView, target: ChatView): void {
    if (target.id === caller.id) throw new Error('That is this chat. Answer the user directly instead.');
    if (this.linked(caller.id).has(target.id)) {
      throw new Error(`${chatRef(target)} is waiting on this chat, or this chat on it, so asking it now would deadlock.`);
    }
    if (target.busy) throw new Error(`${chatRef(target)} is busy. Try again when it is idle, or carry on without it.`);
  }

  /** Every chat joined to `chatId` by waits, either way round. */
  private linked(chatId: string): Set<string> {
    const out = new Set<string>();
    const walk = (from: string, next: (id: string) => Iterable<string>) => {
      const queue = [from];
      while (queue.length) {
        for (const id of next(queue.shift()!)) {
          if (!out.has(id) && id !== chatId) {
            out.add(id);
            queue.push(id);
          }
        }
      }
    };
    walk(chatId, (id) => this.waits.get(id) ?? []);
    walk(chatId, (id) => [...this.waits].filter(([, targets]) => targets.has(id)).map(([caller]) => caller));
    return out;
  }

  private wait(chatId: string, target: string, on: boolean): void {
    const set = this.waits.get(chatId) ?? new Set<string>();
    if (on) set.add(target);
    else set.delete(target);
    if (set.size) this.waits.set(chatId, set);
    else this.waits.delete(chatId);
  }

  /** The rule "Always allow" remembers for an agent tool, when remembering is on. */
  private toolGrant(tool: ToolGrant): Grant | undefined {
    return this.host.permissions ? { kind: 'tool', tool } : undefined;
  }

  /**
   * Records the request in the caller's chat and, unless `auto` or a remembered `grant` covers it,
   * waits for the user, who may then remember `grant`.
   */
  private approve(caller: ChatView, item: BridgeItem, auto: boolean, signal: AbortSignal, grant?: Grant, careful = false, systemKey?: string): Promise<Answer> {
    const requestId = item.requestId;
    // The card keeps the chat's title as it is now, whatever the chat is called later.
    item = { ...item, chatTitle: (this.chat(caller.id) ?? caller).title };
    if (!auto && grant?.kind === 'tool' && this.host.permissions?.tool(grant.tool)) {
      auto = true;
      item = { ...item, auto: 'Always allowed' };
    }
    if (!auto && grant && !item.once) item = { ...item, always: alwaysWords(grant) };
    if (auto) {
      this.host.dispatch({ t: 'items', chatId: caller.id, items: [{ ...item, state: 'allowed' }], at: Date.now() });
      return Promise.resolve('allowed');
    }
    return new Promise((resolve) => {
      const done = (answer: Answer) => {
        if (!this.pending.delete(requestId)) return;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        this.host.dispatch({ t: 'bridge', requestId, state: answer === 'allowed' ? 'allowed' : 'denied' });
        resolve(answer);
      };
      const onAbort = () => done('stopped');
      const timer = setTimeout(() => done('timeout'), APPROVAL_TIMEOUT_MS);
      timer.unref?.();
      const allowKey = systemKey ?? ('browser' in item.target ? `${caller.id} browser` : 'memory' in item.target ? `${caller.id} memory` : caller.id);
      const always = grant && !item.once ? { grant, agent: agentFace(caller.agent).name } : undefined;
      this.pending.set(requestId, { chatId: caller.id, allowKey, always, careful, once: !!item.once, resolve: done });
      this.host.dispatch({ t: 'items', chatId: caller.id, items: [item], at: Date.now() });
      if (signal.aborted) return done('stopped');
      signal.addEventListener('abort', onAbort, { once: true });
      // Money is held on its card: its notification offers no Allow either.
      this.host.notify({ chatId: caller.id, requestId, title: bridgeTitle(this.host.state, this.chat(caller.id) ?? caller, item), ...(careful || item.money ? { careful: true } : {}), ...(item.once ? { once: true } : {}) });
    });
  }

  private chat(chatId: string): ChatView | undefined {
    return this.host.state.chats.find((c) => c.id === chatId);
  }
}

/** Text from an agent, safe to show in a popup: no control or direction characters, at most ~120 characters. */
export function clean(text: string, max = 120): string {
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ');
  return plain.length > max ? `${plain.slice(0, max)}…` : plain;
}

/** What an external browser action will do, for its popup; typing into a password field shows no text. */
export function externalDetail(call: BrowserCall, password: boolean): string {
  switch (call.tool) {
    case 'browser_open':
      return `open ${clean(call.url)}`;
    case 'browser_click':
      return call.selector ? `click ${clean(call.selector)}` : `click "${clean(call.text ?? '')}"`;
    case 'browser_type':
      return `type ${password ? '•••••••• (a password field)' : `"${clean(call.text)}"`} into ${clean(call.selector)}`;
    case 'browser_back':
      return 'go back';
    case 'browser_reload':
      return 'reload';
    default:
      return call.tool;
  }
}

/** What "Always allow" would cover, in words: a site's origin, an app, a link's site or a file, or "in every chat". */
function alwaysWords(g: Grant): string {
  if (g.kind === 'site') return g.origin;
  if (g.kind === 'system' && g.target) return describeTarget(g.target);
  return 'in every chat';
}

/** For the agent that asked: the other one waits on the person, for what, and what it did since `from`. */
function blockedWords(chat: ChatView, card: string, from: number): string {
  const turn = chat.items.slice(chat.items.findLastIndex((i) => i.kind === 'link' && i.role === 'consulted') + 1);
  const steps = turn
    .flatMap((i) => (i.kind === 'bridge' && i.state === 'allowed' && i.text ? [i.text] : i.kind === 'tool' && HANDS_ON.has(i.toolKind ?? '') && i.status === 'completed' ? [i.title] : []))
    .slice(-8)
    .map((t) => clean(t));
  const seen = (chat.progress ?? []).filter((p) => p.at >= from).map((p) => clean(p.done));
  const words = lastReply(chat);
  return [
    `${chatRef(chat)} (${chat.id}) has not finished: it waits for the person to answer “${clean(card, 300)}”.`,
    steps.length ? `Steps it began: ${steps.join('; ')}.` : 'It began no step.',
    seen.length ? `It checked: ${seen.join('; ')}.` : '',
    words ? `It said: ${clean(words.slice(-600), 600)}` : '',
    `Don't wait for it or ask another agent: look at how things are and do the rest yourself. Leave only what that card is for to the person, and say so at the end. If they allow it, ${chat.id} goes on.`,
  ].filter(Boolean).join('\n');
}

const ENDED_UNANSWERED = 'This run ended before the user answered, so the step was not done. They did not say no: when they ask to go on, ask for this step again.';

/** Throws, for the agent, unless the user allowed it. */
function settled(answer: Answer): void {
  if (answer === 'timeout') throw new Error('Nobody answered within 10 minutes, so FriedLiver did not allow it. Carry on without it.');
  if (answer === 'stopped') throw new Error(ENDED_UNANSWERED);
  if (answer === 'denied') throw new Error('The user did not allow this. Carry on without it, or ask the user about it in your reply.');
}
