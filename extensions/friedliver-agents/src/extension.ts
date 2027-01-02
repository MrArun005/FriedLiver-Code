import { JobProofs } from './host/jobProofs';
import { existsSync, mkdirSync, watch, type FSWatcher } from 'node:fs';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import type { VendorAgentId } from '@friedliver/main/agents/registry';
import { Accounts } from './host/accounts';
import { ACCOUNTS_PANEL, AccountsPage } from './host/accountsPage';
import { execFile } from 'node:child_process';
import { activateRestricted } from './restricted';
import { BrowserPanel } from './host/browser';
import { ActionBatcher } from './host/batch';
import { runRewind } from './host/rewindFlow';
import { encodeCwd, listClaudeImages, listClaudeSessions, outsideRoots, shownFile } from './host/claudeSessions';
import { SubagentWatch } from './host/subagentDetail';
import { claudeEntry, registerClaude, removeTokenFile, unregisterClaude, writeTokenFile } from './host/externalBrowser';
import { isExternal } from './bridge/protocol';
import { ProjectIndexHost } from './host/projectIndexHost';
import type { AgentToAgent, BridgeAnswer } from './host/bridgeRequests';
import { chatChanges, registerBeforeProvider, viewChanges } from './host/changes';
import { AgentCore, frontApp, VENDOR_AGENTS, messageOf } from './host/core';
import { CustomSecrets, parseCustomAgents, publicCustomAgents, type CustomAgentConfig } from './host/customAgents';
import { OTHER_AGENTS } from './host/otherAgents';
import { Dictation, dictationSettings, helperArgs, helperPath, micSettings } from './host/dictation';
import { EditorAgent } from './host/editor';
import { InlineEditor } from './host/inlineEditor';
import { KeepChanges } from './host/keepChanges';
import { imagePreview, imageThumb, workerScaler } from './host/imageAccess';
import { ImageStore, sweepOld, type Copy, type GalleryRef, type Limits } from './host/imageStore';
import { commandNotice, plainText } from './host/notify';
import { insideRoots } from './host/paths';
import { ensureFile, IMPORT_SOURCES, importRules, loadRules, PROJECT_MEMORY, PROJECT_RULES, readPersonalRules, remember, writePersonalRules } from './host/sharedRules';
import { StateFile } from './host/persist';
import { CompanionFeedFile } from './host/companionFeed';
import { cardAsk } from './shared/companionFeed';
import type { SavedJob } from './shared/savedJobs';
import { toastButtons } from './shared/toastButtons';
import { SetupPage, type SetupHost } from './host/setupPage';
import { runTryIt } from './host/setupTry';
import { readSharedSetup, writeSharedSetup } from './host/setupShare';
import { AGENT_TITLES, MAYA, parseChoices, SETUP_AGENTS } from './shared/firstRun';
import { draftFrom, homePath, pendingTask } from './shared/welcome';
import { ActionHistory } from './host/actionHistory';
import { HistoryPage } from './host/historyPage';
import { HANDS_FREE_CONFIRM, handsFreeDetail, isUiTool } from './shared/system';
import { matchModeChange, type ModeChange } from './shared/instant';
import { NotesRun } from './host/notesRun';
import { MayaSession, assistantControl } from './host/mayaSession';
import { timingLine } from './host/mayaTiming';
import { ProjectRun, chatGPTLogin } from './host/projectRun';
import { matchOwn, OWN_AGENT_NAMES, type Own, type OwnDone, type OwnShow } from './shared/own';
import { VoiceLink } from './host/voiceLink';
import { realMayaSystem } from './host/maya';
import { MayaButton } from './host/mayaButton';
import { searchEverything } from './host/searchEverything';
import { SmallBrain, smallBrainPath } from './host/smallBrain';
import { VoiceRun, type VoiceStopListener } from './host/voiceRun';
import { DesktopLock } from './host/desktopLock';
import { MachineLock } from './host/machineLock';
import { Workforce } from './host/workforce';
import type { CrewMember } from './shared/workforce';
import { SystemControl, sweepWindowShots, systemPlatform, systemSettings } from './host/system';
import { PointerOverlay, pointerSettings } from './host/pointerOverlay';
import { cleanCardStyle } from './shared/cardStyle';
import { HANDS_OFF, cleanInstructions, INSTRUCTIONS_MAX } from './shared/appControlMode';
import { feedbackUrl, fromHistory } from './shared/feedback';
import { ReviewUi, type ReviewPlacement } from './host/review';
import { RemoteControl } from './remote/host';
import { testAgentsOn, userSetting } from './host/settings';
import { LeftBehind, takeStartHidden } from './host/startHidden';
import { StepLog } from './host/stepLog';
import { crashedLine, Journal, type Left } from './host/journal';
import { besideLine } from './shared/voice';
import { computerTask, voiceModel } from './shared/voiceModel';
import { voiceModeOf } from './shared/likeAPerson';
import { researchSettingsOf } from './shared/research';
import { controlPlatform } from './host/controlPlatform';
import { LiveView } from './host/liveView';
import { liveWritingOf, showsLive } from './shared/liveWrite';
import { addSpent, readSpent, SPENT_FILE } from './host/spentLog';
import { SPEND_CURRENCIES, spendLimitOf } from './shared/spendLimit';
import { installCommandFor } from './host/signin';
import { actionsFor, composerOnScreen, hideFinishedToast, showsChat, slimActions, slimFor, stateFor } from './host/surfaceState';
import { CardBeside } from './host/cardBeside';
import { ChatTabs, restoredChats, tabTitle } from './host/chatTabs';
import { startUpdateChecks } from './host/updates';
import { attachSurface, post, type Script, type Surface } from './host/webviews';
import { installedOrUnknown, isVendor, modelChoices, preselectAgents, rosterOf, shownAgents, SIGN_IN_TEXT, unavailableOn, type RuleFile, type RulesView, type VendorKey } from './shared/accounts';
import { allowsMore, pickChoice, signInRest } from './shared/ownSettings';
import { learn, learnedBrief, learnedOf, learnedPage } from './shared/learned';
import { discussLayoutOf, type DiscussLayout } from './shared/discussView';
import { LIMITS, type Attachment, type ClaudeSession, type HostMessage, type TaskChoices, type WebviewMessage } from './shared/messages';
import { agentFace, customAgent, decisions, isAgentKey, isBuiltinAgent, setCustomAgents, type Action, type AgentKey, type AppState, type ChatView, type CodeRef, type Item, type NoticeAction } from './shared/model';
import { describeRule } from './shared/rules';
import { appBundle, Permissions, userDataDir } from './host/permissions';
import { APPROVAL_HINTS, FULL_AUTO_AGREED_KEY, FULL_AUTO_CONFIRM, FULL_AUTO_NEW, FULL_AUTO_START, FULL_AUTO_WORDING, isApprovalLevel, fullAutoAgreed, fullAutoMeans, dailyWarning, defaultChoices, usageTotals, type AgentDefaults, type ApprovalLevel } from './shared/session';
import { shownCommand } from './shared/steps';
import { isImagePath } from './shared/stepImages';
import { chatOfSession, clip, linkResumeChats, needsYou, panelTitle, statusOf } from './shared/view';
import { agentName, chatPick, statusTexts, turnEndedText, chatRef } from './shared/names';
import { linkDestination, linkTarget } from './shared/links';
import { codexModelVisibility } from './host/codexModels';
import { perfMark, perfOn } from '@friedliver/main/perf';

/** friedliver.links.openIn: where web links you click open. */
const linkMode = () => vscode.workspace.getConfiguration('friedliver.links').get('openIn');
/** The system browser, skipping FriedLiver's own link opener. */
const openInSystemBrowser = (url: string) => vscode.env.openExternal(vscode.Uri.parse(url, true), { allowContributedOpeners: false });
import { collectGallery, doneScope, type GalleryImage, type ImageStoreInfo, type OutsideImages } from './shared/gallery';

/** The command behind each thing Maya shows in FriedLiver (shared/own.ts), and what she says. */
const OWN_SHOWS: Record<OwnShow, [command: string, said: string]> = {
  home: ['friedliver.welcome', 'What should we do?'],
  tasks: ['friedliver.openTasks', 'Here are your tasks.'],
  images: ['friedliver.showImages', 'Here are the images.'],
  search: ['friedliver.search', 'What are you looking for?'],
  waiting: ['friedliver.nextDecision', 'This is what waits for you.'],
  agentView: ['friedliver.moveToCenter', 'Agent view.'],
  codeView: ['friedliver.moveToSide', 'Code view.'],
  sidebar: ['workbench.action.toggleSidebarVisibility', 'Done.'],
  fullScreen: ['workbench.action.toggleFullScreen', 'Done.'],
  terminal: ['workbench.action.terminal.focus', 'Here is the terminal.'],
  browser: ['friedliver.openBrowser', 'Here is the browser.'],
  updates: ['friedliver.checkForUpdates', 'Checking for updates.'],
  zoomIn: ['workbench.action.zoomIn', 'Bigger.'],
  zoomOut: ['workbench.action.zoomOut', 'Smaller.'],
  zoomReset: ['workbench.action.zoomReset', 'Back to normal size.'],
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** How long a message for a chat view (a composer's code reference, an item to reveal) waits for one to load. */
const REPLAY_MS = 10_000;
/** How long a chat stays on screen before its agent starts ahead of a message (prepareSoon). */
const PREPARE_DELAY_MS = 1_500;
const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
/** Each agent's last known options and the user's choices: the user's own storage, never a workspace's. */
const DEFAULTS_KEY = 'friedliver.agentDefaults';

let controller: Controller | undefined;

/** Claude Code's user-scope config, where its MCP servers for every project live. */
const CLAUDE_CONFIG = () => path.join(os.homedir(), '.claude.json');

/** The editor's own frame away, or back; which it is now, without `on` (patches/0260-agent-view.patch). Plain VS Code, as in the tests, has no such command. */
async function agentView(on?: boolean): Promise<boolean | undefined> {
  try {
    return await vscode.commands.executeCommand<boolean>('_friedliver.agentView', on);
  } catch {
    return undefined; // not in this editor
  }
}

export async function activate(context: vscode.ExtensionContext) {
  // Restricted Mode: only the views that say why nothing starts and offer to trust the folder (src/restricted.ts).
  if (!vscode.workspace.isTrusted) return activateRestricted(context);
  perfMark('activate:start');
  controller = new Controller(context);
  perfMark('activate:constructed');
  await controller.start();
  perfMark('activate:end');
  context.subscriptions.push(startUpdateChecks(context));
  void revealOnFirstStart(context);
  // Integration tests drive the same controller the views use.
  return context.extensionMode === vscode.ExtensionMode.Test ? controller : undefined;
}

/**
 * In the FriedLiver fork, a folder opened for the first time restores the right side bar to
 * upstream's chat container, which is empty there, so the bar shows blank. Open the Agents
 * panel instead, once per folder; the editor remembers it after that. Other editors keep the
 * panel in the activity bar: show it once after install so people find it.
 */
async function revealOnFirstStart(context: vscode.ExtensionContext): Promise<void> {
  if (context.extensionMode === vscode.ExtensionMode.Test) return;
  const fork = vscode.env.appName.startsWith('FriedLiver');
  const store = fork && vscode.workspace.workspaceFolders ? context.workspaceState : context.globalState;
  if (store.get<boolean>('friedliver.revealed')) return;
  await store.update('friedliver.revealed', true);
  // With no folder the page to start from fills the window: beside it, the side bar with the chats, not a second box to type in.
  await vscode.commands.executeCommand(fork && !vscode.workspace.workspaceFolders ? 'workbench.view.extension.friedliver-chats' : 'workbench.view.extension.friedliver');
  // Opening the container takes focus; give it back to the file being edited.
  if (vscode.window.activeTextEditor) await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
}

export async function deactivate(): Promise<void> {
  await controller?.dispose();
  controller = undefined;
}

/** Connects the agent core to VS Code: views, panels, diff review, notifications, settings. */
export class Controller {
  readonly core: AgentCore;
  readonly reviews: ReviewUi;
  readonly accounts: Accounts;
  /** Settings (host/accountsPage.ts). */
  readonly accountsPage: AccountsPage;
  /** Chats an inline edit owns: their reviews and prompts are refused, never shown. */
  private readonly inlineChats = new Set<string>();
  /** The editor commands: Edit with Agent, Ask About Selection, Review My Changes. */
  editor?: EditorAgent;
  readonly log = vscode.window.createOutputChannel('FriedLiver Agents', { log: true });
  /** Every system_* attempt (host/system.ts auditLine): who, which chat, what, and how it ended; clipboard text only as its length. */
  private readonly systemLog = vscode.window.createOutputChannel('FriedLiver: System Actions');
  /** Mac & Windows control, for the Stop command (and the overlay's Stop pill). */
  private systemControl?: SystemControl;
  /** Set Up App Control (host/setupPage.ts), the action history and what its section in Settings does (host/historyPage.ts). */
  private readonly setupPage: SetupPage;
  private readonly actionHistory: ActionHistory;
  private readonly historyPage: HistoryPage;
  /** The built-in browser on the right (host/browser.ts). */
  private readonly browser: BrowserPanel;
  /** The last code editor shown in the left group, for the code/chat toggle. */
  private lastLeftEditor?: vscode.TextDocument;
  private readonly surfaces = new Set<Surface>();
  private readonly statusItem = vscode.window.createStatusBarItem('friedliver.decisions', vscode.StatusBarAlignment.Right, 100);
  /** "2 agents working", and a warning while any chat runs in Full auto. */
  private readonly workingItem = vscode.window.createStatusBarItem('friedliver.working', vscode.StatusBarAlignment.Right, 99);
  private projectIndex?: ProjectIndexHost;
  private readonly autoItem = vscode.window.createStatusBarItem('friedliver.fullAuto', vscode.StatusBarAlignment.Right, 101);
  private shownStatus?: string;
  /** Open Decision Inbox ran while All tasks was loading. */
  private taskPageWanted?: 'showList' | 'showInbox' | 'showImages';
  private taskPageAt: 'tasks' | 'images' = 'tasks';
  private agentsView?: vscode.WebviewView;
  /** Chats in the editor area: each its own editor tab. */
  private readonly chatTabs = new ChatTabs<vscode.WebviewPanel>((chatId, column, preserveFocus) => {
    perfMark('chat:panel', { chat: chatId });
    // Kept alive while another tab is in front: switching back is instant instead of rebuilding the page, reloading
    // the script and redrawing the transcript. Costs memory per open chat tab only.
    const panel = vscode.window.createWebviewPanel('friedliver.chatPanel', 'Agents', { viewColumn: column ?? vscode.ViewColumn.Active, preserveFocus }, { retainContextWhenHidden: true });
    this.adoptPanel(panel, 'chat', chatId);
  });
  private tasksPanel?: vscode.WebviewPanel;
  /** The Agents page: the named agents at a glance (docs/WORKFORCE.md). */
  private commandPanel?: vscode.WebviewPanel;
  /** The one real screen, mouse and keyboard: every agent's screen steps take turns, in every FriedLiver window (desktopLock.ts, machineLock.ts). */
  private readonly desktop = new DesktopLock({ machine: new MachineLock(), spokenTo: () => this.voiceRun?.spokenTo() });
  private workforce!: Workforce;
  /** The Welcome page (COMPONENTS.md v2 §2.38) and the recent folders it was last sent, by index. */
  private welcomePanel?: vscode.WebviewPanel;
  private recent: vscode.Uri[] = [];
  /** Where the Diagnose Claude Code Sessions command writes. */
  private claudeReport?: vscode.OutputChannel;
  /** Claude Code sessions from outside FriedLiver, as the Manager last got them. */
  private claudeSessions: ClaudeSession[] = [];
  private claudeWatchers = new Map<string, FSWatcher>();
  /** The outside subagent whose detail sheet is open, and the Manager showing it. */
  private subagent?: { watch: SubagentWatch; surface: Surface };
  /** The images in those sessions, as the Images view and the Manager last got them. */
  private claudeImages: OutsideImages[] = [];
  /** Thumbnails are made one at a time, the scaling in a worker thread. */
  private thumbQueue: Promise<unknown> = Promise.resolve();
  private readonly scaler: ReturnType<typeof workerScaler>;
  /** FriedLiver's copies of the images agents read, take and make (host/imageStore.ts). */
  private readonly imageStore: ImageStore;
  /** Paths already copied this session, so the live copy looks at each once. */
  private readonly copied = new Set<string>();
  private imageTimers: { sync?: ReturnType<typeof setTimeout>; post?: ReturnType<typeof setTimeout>; commit?: ReturnType<typeof setTimeout> } = {};
  private claudeTimer?: ReturnType<typeof setTimeout>;
  /** Connecting Claude Code to the browser, one write of ~/.claude.json at a time. */
  private claudeLink: Promise<void> = Promise.resolve();
  private prepareTimer?: ReturnType<typeof setTimeout>;
  /** The chat last shown anywhere, so moving between side and center keeps it. */
  private lastSelected?: string;
  private agentConfig = this.readAgentConfig();
  private customConfig = this.readCustomAgents();
  /** Custom agents' variables that look like keys (SecretStorage). */
  private readonly customSecrets: CustomSecrets;
  /** Remembered "Always allow" answers: the user's own storage (global for websites and agent tools, this workspace's for folders and commands). */
  readonly permissions: Permissions;
  private readonly asked = new Set<string>();
  /** Decisions with a notification of their own still open; later ones are counted in one summary. */
  private readonly toasts = new Set<string>();
  private summaryOpen = false;
  /** Commands whose open notification offers Run; its Run button approves nothing else. */
  private readonly runnable = new Set<string>();
  /** Actions on their way to the webviews, sent in batches while agents stream. */
  private readonly batcher = new ActionBatcher((actions) => this.sendActions(actions));
  /** This folder's saved chats; unset when restoring is off or no folder is open. */
  private stateFile?: StateFile;
  private companionFeed?: CompanionFeedFile;
  /** Voice from the Companion (host/voiceLink.ts, host/voiceRun.ts), while `friedliver.voice.companion` is on. */
  private voiceLink?: VoiceLink;
  private voiceRun?: VoiceRun;
  private smallBrain?: SmallBrain;
  private projectRun?: ProjectRun;
  private mayaSession?: MayaSession;
  /** The steps agents just did in apps: what a spoken "stop" says was already done. */
  /** What voice's work does, written down as it goes; and what a FriedLiver that crashed left, until Maya has said it. */
  private readonly journal = new Journal(path.join(os.homedir(), '.friedliver', 'journal'), { error: (err) => this.log.warn(`Journal: ${messageOf(err)}`) });
  private crashed: Left | undefined;
  private readonly stepLog = new StepLog((s) => this.voiceRun?.stepped(s));
  /** Fires when a Companion links to this window's voice link or goes: Maya's status-bar item follows. */
  private readonly mayaLinked = new vscode.EventEmitter<void>();
  /** Maya in the status bar, and FriedLiver: Open Maya (host/mayaButton.ts). */
  private mayaButton?: MayaButton;
  /** Started hidden by the Companion (host/startHidden.ts), until the person brings the window forward. */
  private startedHidden = false;
  /** A card that needs the person while FriedLiver works behind Maya, in a small window under her (patches/0250). */
  private readonly beside = new CardBeside({
    behind: () => this.startedHidden && !!this.leftBehind,
    open: async (chatId, id) => {
      const there = this.chatTabs.get(chatId);
      // A tab of its own, also where the chats' list would show it: the list is in the window nobody sees.
      if (!there) this.chatTabs.open(chatId);
      await this.showChat(chatId, id);
      if (!there) await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
    },
    close: (chatId) => this.chatTabs.get(chatId)?.dispose(),
    say: (title, chatId) => {
      const chat = this.core.chat(chatId);
      this.voiceLink?.reply({ type: 'said', agent: 'FriedLiver', text: besideLine((chat && cardAsk(this.core.snapshot, chat)) ?? title) });
    },
    error: (err) => this.log.warn(`Card under Maya: ${messageOf(err)}`),
  });
  /** Started with no window at all: ends by itself once she is gone (host/startHidden.ts). */
  private leftBehind: LeftBehind | undefined;
  /** The Live panel: pages and drawings agents write, played back line by line (liveWrite.ts). */
  private liveView?: LiveView;
  private readonly voiceItem = vscode.window.createStatusBarItem('friedliver.voice', vscode.StatusBarAlignment.Right, 102);
  /** The usage meter of the app-control (or voice) session running now (usageMeter.ts). */
  private readonly meterItem = vscode.window.createStatusBarItem('friedliver.appControlMeter', vscode.StatusBarAlignment.Right, 98);
  private meterHide?: ReturnType<typeof setTimeout>;
  /** What else a spoken "stop" stops (app control registers here; see docs/VOICE.md). */
  private readonly voiceStops = new Set<VoiceStopListener>();
  private warnedAgentToAgent = false;
  private warnedApprovals = false;
  /** The day (its local midnight) the daily token warning last showed. */
  private usageWarned?: number;
  /**
   * Messages sent again to a chat view that (re)loads soon after: a composer's code references and the
   * item Open scrolls to. A hidden view loses its content and a new one isn't ready yet, so what was
   * posted to it then never arrived. The view drops duplicate references; a repeated scroll is harmless.
   */
  private replay: { message: HostMessage; until: number }[] = [];
  /** What the status item and the badge show now, so a batch that changes nothing there costs no update. */
  private shownDecisions?: { key: string; view?: vscode.WebviewView };
  /** FriedLiver Remote: phones paired over the LAN or Tailscale (remote/host.ts). */
  private remote?: RemoteControl;
  /** The composer's mic on macOS (host/dictation.ts). */
  private readonly dictation = new Dictation<Surface>({
    helper: () => helperPath(this.context.extensionUri.fsPath),
    args: () => {
      const voice = vscode.workspace.getConfiguration('friedliver.voice');
      return helperArgs(voice.get('language'), voice.get('silenceSeconds'));
    },
    post: (surface, chatId, update) => post(surface, { type: 'dictation', chatId, ...update }),
    // Both are said under the message box, with a link to the settings and "type instead" (shared/dictation.ts micProblem).
    denied: (code) => this.log.warn(`Dictation: ${code === 'mic-denied' ? 'microphone' : 'speech recognition'} permission is off.`),
    failed: (message) => this.log.warn(`Dictation stopped: ${message}`),
  });

  constructor(private readonly context: vscode.ExtensionContext) {
    perfMark('ctor:start');
    this.scaler = workerScaler(path.join(context.extensionUri.fsPath, 'dist', 'thumbWorker.js'));
    this.imageStore = new ImageStore(path.join(context.globalStorageUri.fsPath, 'images'), {
      tempRoots: () => this.tempRoots(),
      scale: this.scaler,
      onChange: () => this.postImageStore(),
    });
    // The image list loads now; sweeping old screenshots (a stat per file) waits out the window's startup.
    void this.imageStore
      .load()
      .then(() => {
        perfMark('images:loaded');
        // Sweeping old copies (a stat per file) waits out the window's startup.
        return new Promise<void>((r) => setTimeout(r, 60_000).unref());
      })
      .then(() => this.tidyImages())
      .catch((err: unknown) => this.log.warn(`Image copies: ${messageOf(err)}`));
    perfMark('ctor:imageStore');
    this.browser = new BrowserPanel(context, (line) => this.log.info(line));
    perfMark('ctor:browser');
    context.subscriptions.push(
      this.browser,
      vscode.window.onDidChangeActiveTextEditor((e) => {
        if (e && e.viewColumn === vscode.ViewColumn.One && e.document.uri.scheme !== 'output') this.lastLeftEditor = e.document;
      }),
    );
    this.accounts = new Accounts(
      context.secrets,
      context.globalState,
      () => this.core,
      () => this.folders()[0],
      (agent) => void this.core.reconfigure([agent]),
      () => testAgentsOn(),
    );
    this.permissions = new Permissions({
      user: context.globalState,
      workspace: context.workspaceState,
      home: os.homedir(),
      // The app itself and its data (settings, extensions' storage, these rules): an agent never gets to change FriedLiver without asking.
      sensitive: [appBundle(vscode.env.appRoot), userDataDir(context.globalStorageUri.fsPath)],
      onChange: () => void this.accountsPage?.refreshShown(),
    });
    perfMark('ctor:accounts+permissions');
    const noFolderCwd = path.join(context.globalStorageUri.fsPath, 'no-folder');
    try {
      mkdirSync(noFolderCwd, { recursive: true });
    } catch {
      // Without it agents start in home, as before.
    }
    // The FriedLiver pointer: where and what app control acts on, on screen (host/pointerOverlay.ts). The Mac's helper is
    // built with friedliver-ui (native/build.sh); Windows draws it from a fixed PowerShell script.
    const pointerHelper = path.join(context.extensionPath, 'bin', 'friedliver-pointer');
    const pointer = new PointerOverlay({
      platform: systemPlatform(),
      ...(process.platform === 'darwin' && existsSync(pointerHelper) ? { helper: pointerHelper } : {}),
      settings: () => {
        const config = vscode.workspace.getConfiguration('friedliver.system');
        const s = pointerSettings((key) => config.inspect<unknown>(key), config.inspect<unknown>('cardStyle'));
        // A step run as a person would (a chat voice started like a person): drawn in front, as in "pause".
        return this.systemControl?.asPerson() ? { ...s, mode: 'pause' } : s;
      },
      log: (line) => this.systemLog.appendLine(`${new Date().toISOString()} ${line}`),
    });
    context.subscriptions.push({ dispose: () => pointer.dispose() });
    const system = new SystemControl({
      pointer,
      // The person's own value only: a repository never changes how app control is shown.
      ownCursor: () => vscode.workspace.getConfiguration('friedliver.system').inspect('cursor')?.globalValue !== 'friedliver',
      home: os.homedir(),
      shotsBase: context.globalStorageUri.fsPath,
      // Never opened for agents, like the places "Always allow" never covers.
      sensitive: [appBundle(vscode.env.appRoot), userDataDir(context.globalStorageUri.fsPath)],
      links: () => (vscode.workspace.getConfiguration('friedliver.links').get('openIn') === 'external' ? 'external' : 'builtin'),
      openInBrowser: (url, signal) => this.browser.call({ tool: 'browser_open', url }, signal),
      // The Mac's helper, built on macOS only (native/build.sh); a Mac build without it says so. Windows uses PowerShell instead.
      // Linux (X11): the same commands from native/linux/friedliver-linux.py, put in bin/ by native/linux/install.sh.
      ...((process.platform === 'darwin' || process.platform === 'linux') && existsSync(path.join(context.extensionPath, 'bin', 'friedliver-ui')) ? { uiHelper: path.join(context.extensionPath, 'bin', 'friedliver-ui') } : {}),
      appControl: () => systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).appControl,
      whileIWork: () => systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).whileIWork,
      teach: () => systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).showMeHow,
      // Apps opened as a person opens them (the Dock or taskbar, else Spotlight or Start), where they can see it.
      // "Work in the background" holds until "in front of me", also after FriedLiver is closed and opened again.
      staysBack: { get: () => context.globalState.get<boolean>('friedliver.staysBack', false), set: (on) => void context.globalState.update('friedliver.staysBack', on) },
      openLikeAPerson: () => vscode.workspace.getConfiguration('friedliver.system').get<boolean>('openLikeAPerson', true) !== false,
      // After the person takes over in "pause": resume by itself once they are quiet, or wait for them (Skydive parity).
      autoResume: () => systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).autoResume,
      onHalt: (message) => {
        pointer.halt();
        this.companionFeed?.schedule();
        this.systemLog.appendLine(`${new Date().toISOString()} app control halted: ${message}`);
        void vscode.window.setStatusBarMessage(`$(debug-stop) ${message}`, 8000);
      },
      onResume: (message) => {
        this.companionFeed?.schedule();
        this.systemLog.appendLine(`${new Date().toISOString()} app control: ${message}`);
        void vscode.window.setStatusBarMessage(`$(debug-continue) ${message}`, 6000);
      },
      // The answer cards' and notes' look, as the person asked an agent for it (remembered in their user settings).
      cardStyle: () => cleanCardStyle(vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>('cardStyle')?.globalValue),
      saveCardStyle: async (style) => {
        await vscode.workspace.getConfiguration('friedliver.system').update('cardStyle', Object.keys(style).length ? style : undefined, vscode.ConfigurationTarget.Global);
      },
    });
    this.systemControl = system;
    perfMark('ctor:pointer+system');
    this.setupPage = new SetupPage(context.extensionUri, context.globalState, this.setupHost(system));
    this.actionHistory = new ActionHistory(context.globalState, (file) => system.windowShots().includes(file), () => system.undoable(), () => void this.accountsPage?.refreshShown());
    this.historyPage = new HistoryPage(this.actionHistory, system, (line) => this.systemLog.appendLine(line));
    context.subscriptions.push(this.setupPage);
    // A spoken "stop" (voiceRun.ts) also ends an agent's acting in other apps, like the Stop command. The next request
    // the person makes is theirs to run: a halt that spoken stop left (and nothing else did since) ends with it, so its
    // first step in an app does not wait on a card no one is in front of to answer.
    const saidStop = 'Stopped by the person (said "stop").';
    context.subscriptions.push(
      this.onVoiceStop({
        voiceStop: () => {
          // Already stopped by a click, Esc or Keep paused: that pause is theirs and stays after the next request.
          if (!system.paused() || system.resumesByItself()) system.stop(saidStop);
        },
        voiceGo: () => {
          if (system.paused() !== saidStop) return;
          system.resume();
          this.companionFeed?.schedule();
        },
      }),
    );
    // Window screenshots taken for the model live in a temp folder and go when FriedLiver closes; any a FriedLiver
    // that did not close cleanly left there go now.
    context.subscriptions.push({ dispose: () => void system.dispose() });
    // Not during the window's startup: it lists the whole temp folder.
    setTimeout(() => void sweepWindowShots().catch(() => {}), 60_000).unref();
    // The Stop pill on the pointer stops app control, as the Stop command does.
    context.subscriptions.push({ dispose: system.onStop(() => system.stop('Stopped by the person (the Stop button on screen).')) });
    perfMark('ctor:pages');
    this.customSecrets = new CustomSecrets(context.secrets);
    void this.customSecrets.load(this.customConfig.map((c) => c.id)).catch((err: unknown) => this.log.warn(`Custom agents' variables: ${messageOf(err)}`));
    this.accountsPage = new AccountsPage(context.extensionUri, this.accounts, () => this.core, () => testAgentsOn(), (line) => this.log.warn(line), {
      configs: () => this.customConfig,
      secrets: this.customSecrets,
      clientVersion: String(context.extension.packageJSON.version ?? '0.0.0'),
    }, {
      maya: () => this.mayaButton?.state() ?? 'missing',
      permissions: this.permissions,
      history: this.historyPage,
      rules: () => this.rulesView(),
      openRules: (file) => (file === 'import' ? this.importRules() : this.openRuleFile(file === 'personal' ? undefined : file === 'project' ? PROJECT_RULES : file === 'memory' ? PROJECT_MEMORY : file)),
      savePersonalRules: (text) => writePersonalRules(this.context.globalStorageUri.fsPath, text),
    });
    this.core = new AgentCore({
      mayaGuard: id => this.mayaSession?.guard(id),
      folders: () => this.folders(),
      noFolderCwd,
      permissions: this.permissions,
      jobProofs: new JobProofs({ get: () => context.secrets.get(JOB_PROOFS), store: (text) => context.secrets.store(JOB_PROOFS, text) }),
      clientVersion: String(context.extension.packageJSON.version ?? '0.0.0'),
      demoAgentScript: context.asAbsolutePath(path.join('dist', 'demo-agent.js')),
      agyAdapterScript: context.asAbsolutePath(path.join('dist', 'agy-acp.js')),
      openAiAgentScript: context.asAbsolutePath(path.join('dist', 'openai-agent.js')),
      bridgeScript: context.asAbsolutePath(path.join('dist', 'bridge.js')),
      claudeConfig: CLAUDE_CONFIG(),
      agentToAgent: () => this.agentToAgent(),
      liveWriting: () => liveWritingOf(vscode.workspace.getConfiguration('friedliver.chat').get<unknown>('liveWriting')) !== 'off',
      browser: (chatId, call, signal, expectOrigin, askDownload, expect) => this.browser.call(call, signal, expectOrigin, chatId, askDownload, expect),
      externalAutoApprove: () => this.browserSetting('externalAutoApprove', false),
      autoAllowLinkedReads: () => userSetting(vscode.workspace.getConfiguration('friedliver.chat').inspect<unknown>('autoAllowLinkedReads')).value === true,
      browserPage: (selector) => this.browser.inspect(selector),
      browserTarget: (call) => this.browser.target(call),
      discussSettings: () => {
        const c = vscode.workspace.getConfiguration('friedliver.discuss');
        return { maxRounds: c.get<number>('maxRounds'), tokenBudget: c.get<number>('tokenBudget') };
      },
      index: async (call, chatId) => (this.projectIndex ? this.projectIndex.answer(call, chatId) : 'The project index is still starting. Try again shortly.'),
      indexEnabled: () => vscode.workspace.getConfiguration('friedliver.index').get<boolean>('enabled', true),
      indexSeen: (chatId, file) => this.projectIndex?.observe(chatId, file),
      indexTurnEnded: (chatId) => this.projectIndex?.turnEnded(chatId),
      primer: async (_chatId, text, maxTokens) => this.projectIndex?.primer(text, maxTokens),
      journal: this.journal,
      goOn: () => void this.voiceRun?.take({ type: 'go' }),
      system: {
        settings: () => ({ ...systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)), fullAutoConfirmed: fullAutoAgreed(this.context.globalState.get(FULL_AUTO_AGREED_KEY)) }),
        offerFullAuto: () => void this.offerFullAuto(),
        fullAutoAgreed: () => this.agreeFullAuto(),
        // Hands-free's purchases within the spending limit, in one file for every window (spentLog.ts).
        spent: {
          list: () => readSpent(path.join(os.homedir(), '.friedliver', SPENT_FILE)),
          add: (s) => addSpent(path.join(os.homedir(), '.friedliver', SPENT_FILE), s),
        },
        prepare: (call, said) => {
          // The first use of app control on this machine opens the setup screen once, if the system must still allow it.
          if (isUiTool(call.tool) && system.platform) void this.setupPage.showIfNeeded();
          return system.prepare(call, said);
        },
        record: (e) => {
          this.stepLog.add(e);
          void this.actionHistory.add(e);
        },
        controlSince: (app, id, since) => system.controlSince(app, id, since),
        controlsNow: (app) => system.controlsNow(app),
        showsNow: (app) => system.showsNow(app),
        provingStep: (step, run) => system.provingStep(step, run),
        sameShape: (app, action, at, was) => system.sameShape(app, action, at, was),
        runs: (app) => system.runs(app),
        named: (call) => system.named(call),
        paused: () => system.paused(),
        clipboardIsOurs: () => system.clipboardIsOurs(),
        copying: () => system.copying(),
        // A chat voice started like a person: its steps in front, whatever friedliver.system.whileIWork says.
        asAPerson: (run) => system.asAPerson(run),
        personMode: () => system.personMode(),
        inFront: () => {
          if (!system.handsOff()) return;
          this.voiceLink?.reply({ type: 'said', agent: 'Maya', text: HANDS_OFF });
          void vscode.window.setStatusBarMessage(`$(device-desktop) ${HANDS_OFF}`, 10_000);
        },
        onFullAuto: (run, still) => system.onFullAuto(run, still),
        hide: (text) => system.hide(text),
        idle: (signal) => system.idle(signal),
        resume: () => {
          system.resume();
          this.companionFeed?.schedule();
        },
        resumesByItself: () => system.resumesByItself(),
        resumed: (signal) => system.resumed(signal),
        meter: (chatId, line, percent) => this.showMeter(chatId, line, percent),
        desktop: this.desktop,
        audit: (line) => this.systemLog.appendLine(line),
        // Codicon syntax in an agent's words stays text.
        done: (summary) => void vscode.window.setStatusBarMessage(`$(device-desktop) Agent used: ${plainText(summary).replace(/\$\(/g, '$ (')}`, 5000),
      },
      approvalDefault: () => this.startLevel(),
      // The user's own settings only: a repository must not choose how agents look things up.
      research: () => ({ settings: researchSettingsOf((key) => userSetting(vscode.workspace.getConfiguration('friedliver.research').inspect<unknown>(key)).value), appControl: this.appControlOn() }),
      whileWorking: () => (vscode.workspace.getConfiguration('friedliver.agents').get<string>('whileWorking') === 'queue' ? 'queue' : 'steer'),
      // User settings only: a repository must not lift Full auto's hard limits.
      fullAutoGuards: () => userSetting(vscode.workspace.getConfiguration('friedliver.approvals').inspect<unknown>('fullAutoGuards')).value !== false,
      // Codex keeps which models the account may use; the other agents list only those already.
      modelVisibility: (agent) => (agent === 'codex' ? codexModelVisibility() : Promise.resolve(undefined)),
      // User settings only: a repository must not make requests allow themselves.
      autoRoutineSeconds: () => Number(userSetting(vscode.workspace.getConfiguration('friedliver.approvals').inspect<unknown>('autoRoutineSeconds')).value) || 0,
      sharedRules: (agent) => loadRules({ personalDir: this.context.globalStorageUri.fsPath, folder: this.folders()[0], trusted: vscode.workspace.isTrusted, agent }),
      remember: (fact) => {
        const folder = this.folders()[0];
        if (!folder || !vscode.workspace.isTrusted) return Promise.reject(new Error('This workspace is not trusted (or no folder is open), so FriedLiver keeps no project memory here.'));
        return remember(folder, fact);
      },
      mayaDoes: (command) => this.mayaDoes(command),
      learned: (task, steps) => {
        void this.context.globalState.update(LEARNED, learn(learnedOf(this.context.globalState.get(LEARNED)), task, steps, Date.now()));
        return 'Kept. You have it from the next chat on.';
      },
      learnedBrief: () => learnedBrief(learnedOf(this.context.globalState.get(LEARNED))),
      defaults: {
        get: (agent) => this.context.globalState.get<Partial<Record<AgentKey, AgentDefaults>>>(DEFAULTS_KEY)?.[agent],
        set: (agent, value) => {
          const all = { ...this.context.globalState.get<Partial<Record<AgentKey, AgentDefaults>>>(DEFAULTS_KEY), [agent]: value };
          void this.context.globalState.update(DEFAULTS_KEY, all);
          this.postDefaults();
          this.accountsPage.refresh();
        },
      },
      agentCommand: (id) => this.agentConfig[id],
      // Its settings, plus the variables kept in SecretStorage (customSecrets): those never go in settings.
      customAgent: (key) => {
        const c = this.customConfig.find((x) => x.key === key);
        return c && { ...c, env: { ...c.env, ...this.customSecrets.env(c.id) } };
      },
      apiKey: (id) => this.accounts.apiKey(id),
      credentialEnv: (id) => this.accounts.credentialEnv(id),
      accountSeen: (agent, patch) => this.accounts.note(agent, patch),
      limits: () => {
        const c = vscode.workspace.getConfiguration('friedliver');
        return { maxRunning: clamp(c.get<number>('maxRunningAgents', 3), 1, 6), idleStopMinutes: clamp(c.get<number>('idleStopMinutes', 10), 0, 240) };
      },
      log: (line) => this.log.info(line),
      checkpointDir: path.join(context.globalStorageUri.fsPath, 'checkpoints'),
      outputDir: path.join(context.globalStorageUri.fsPath, 'output'),
      ui: {
        showReview: (review) => !this.inlineChats.has(review.chatId ?? '') && void this.reviews.show(review, this.editor?.reviewPlacement(review) ?? this.besideManager()),
        closeReview: (id) => void this.reviews.close(id),
        askCommand: (ask) => !this.inlineChats.has(ask.chatId ?? '') && void this.askCommand(ask),
        askPermission: (ask) => !this.inlineChats.has(ask.chatId) && void this.askPermission(ask),
        askBridge: (ask) => void this.askBridge(ask),
        askQuestion: (ask) =>
          this.notifyDecision(ask.requestId, ask.chatId, `${plainText(ask.agentLabel)} asks: ${plainText(ask.message.split('\n')[0].slice(0, 200))}`, [
            { title: 'Show', run: () => void this.showChat(ask.chatId, ask.requestId) },
          ]),
        showProposal: (p) => void this.reviews.showProposal(p),
        turnEnded: (t) => this.turnEnded(t),
        confirmFullAuto: (ask) => this.confirmFullAuto(ask),
        confirmRule: async (rule) =>
          (await vscode.window.showWarningMessage(
            `Always allow ${describeRule(rule)}?`,
            {
              modal: true,
              detail: `${rule.kind === 'exact' ? 'This exact command' : `Any command that starts with "${rule.command}"`} will run without asking, in every chat in this workspace, for every agent. Lines that chain commands, redirect or set variables still ask. Revoke it in "FriedLiver: Manage Permissions".`,
            },
            'Always allow',
          )) === 'Always allow',
        confirmRemote: (ask) => this.remote?.confirm(ask) ?? Promise.resolve(false),
        signInUrl: (agent, url) => void this.offerSignInUrl(agent, url),
        // A page or drawing an agent wrote, typed in line by line beside what it looks like (liveWrite.ts). Not while
        // FriedLiver was started hidden for voice: the window stays where the person left it.
        liveWrite: (file, content, info) => {
          const setting = liveWritingOf(vscode.workspace.getConfiguration('friedliver.chat').get<unknown>('liveWriting'));
          if (this.startedHidden || !showsLive(file, info.isNew, setting)) return;
          this.liveView ??= new LiveView(context.extensionUri);
          this.liveView.show(file, content, info.agent);
        },
        unsavedText: (file) => vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && d.uri.fsPath === file && d.isDirty)?.getText(),
      },
    });
    perfMark('ctor:core');
    this.reviews = new ReviewUi(() => this.core);
    this.statusItem.name = 'FriedLiver decisions';
    this.statusItem.command = 'friedliver.openInbox';
    this.statusItem.color = new vscode.ThemeColor('friedliver.decision');
    this.workingItem.name = 'FriedLiver agents working';
    this.workingItem.command = 'friedliver.commandCenter';
    this.autoItem.name = 'FriedLiver Full auto';
    this.autoItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
  }

  async start(): Promise<void> {
    const { context } = this;
    await this.accounts.loadKeys();
    perfMark('start:keys');
    // Before any view asks for a snapshot, so restored chats are in the first one.
    await this.openStateFile(true);
    perfMark('start:stateFile', { chats: this.core.snapshot.chats.length });
    const command = (id: string, fn: (...args: never[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

    context.subscriptions.push(
      this.log,
      this.systemLog,
      this.statusItem,
      this.workingItem,
      this.autoItem,
      (this.projectIndex = new ProjectIndexHost(path.join(context.globalStorageUri.fsPath, 'index'), (m) => this.log.warn(m), context.extensionPath)),
      this.reviews,
      this.accounts,
      this.accountsPage,
      vscode.window.registerTreeDataProvider('friedliver.accounts', this.accounts),
      vscode.window.registerWebviewPanelSerializer(ACCOUNTS_PANEL, { deserializeWebviewPanel: async (panel) => this.accountsPage.adopt(panel) }),
      // Pickers show each agent's last known sign-in.
      this.accounts.onDidUpdate(() => this.postRoster()),
      vscode.window.registerWebviewViewProvider(
        'friedliver.agents',
        { resolveWebviewView: (view) => this.resolveView(view, 'chat', 'Agents') },
        { webviewOptions: { retainContextWhenHidden: false } },
      ),
      vscode.window.registerWebviewViewProvider('friedliver.chats', { resolveWebviewView: (view) => this.resolveView(view, 'chat', 'Chats', true) }),
      { dispose: () => this.scaler.dispose() },
      vscode.window.registerWebviewPanelSerializer('friedliver.tasks', { deserializeWebviewPanel: async (panel) => this.adoptPanel(panel, 'tasks') }),
      vscode.window.registerWebviewPanelSerializer('friedliver.welcome', { deserializeWebviewPanel: async (panel) => this.adoptPanel(panel, 'welcome') }),
      vscode.window.registerWebviewPanelSerializer('friedliver.command', { deserializeWebviewPanel: async (panel) => this.adoptPanel(panel, 'command') }),
      vscode.window.registerWebviewPanelSerializer('friedliver.chatPanel', { deserializeWebviewPanel: async (panel, state) => this.restoreChatTab(panel, state) }),
      vscode.workspace.onDidChangeConfiguration((e) => this.onConfig(e)),
      registerBeforeProvider(() => this.core),
    );
    perfMark('start:views+index');
    this.remote = new RemoteControl(context, {
      core: this.core,
      folders: () => this.folders(),
      agents: () => shownAgents(testAgentsOn()),
      reviews: { accept: (id) => this.reviews.accept(id), reject: (id) => this.reviews.reject(id) },
      hidden: (chatId) => this.inlineChats.has(chatId),
      log: (line) => this.log.info(line),
    });
    context.subscriptions.push(this.remote);
    perfMark('start:remote');
    // What FriedLiver's compact answers saved, per chat, for the usage tooltip and All tasks.
    const saved = (chatId: string, naive: number, sent: number) => this.core.noteTokens(chatId, { naive, sent });
    this.projectIndex!.onSaved = saved;
    this.browser.onSaved = saved;
    // The named agents: each its own chat and folder, several at once (docs/WORKFORCE.md).
    this.workforce = new Workforce({
      core: this.core,
      load: () => context.workspaceState.get<CrewMember[]>('friedliver.workforce'),
      save: (members) => context.workspaceState.update('friedliver.workforce', members),
      folders: () => this.folders(),
      defaultAgent: () => this.voiceAgent(),
      started: (chatId) => this.voiceChatStarted(chatId),
      changed: () => {
        this.postCrew();
        void this.voiceLink?.renamed();
      },
      error: (err) => this.error(err),
    });
    context.subscriptions.push({ dispose: this.desktop.onChange(() => this.postCrew()) });
    const unsubscribe = this.core.onAction((action, state) => {
      this.remote?.onAction(action);
      this.batcher.push(action);
      this.stateFile?.schedule();
      this.companionFeed?.schedule();
      if (action.t === 'turnUsage') this.checkUsage(state);
    });
    context.subscriptions.push({ dispose: unsubscribe });
    // The separate Companion app reads which chats work, wait for you or are done. It is told; it decides nothing.
    this.companionFeed = new CompanionFeedFile(
      () => this.core.snapshot,
      () => vscode.workspace.getConfiguration('friedliver.companion').get<boolean>('share', true),
      (line) => this.log.warn(line),
      undefined,
      undefined,
      () => ({ halted: this.systemControl?.paused(), screenChat: this.desktop.lastHolder() }),
    );
    this.companionFeed.schedule();
    perfMark('start:workforce+companion');
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('friedliver.companion.share') && this.companionFeed?.schedule()));
    // Spoken requests from the Companion: words in, a chat's work out. Nothing on that channel approves anything.
    void this.setVoice();
    context.subscriptions.push(
      this.voiceItem,
      this.meterItem,
      vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('friedliver.voice.companion') && void this.setVoice()),
      vscode.window.onDidChangeWindowState((w) => w.focused && void this.voiceLink?.focused()),
      // Back in the window with a message box on screen: a "finished" toast in the corner would cover it.
      vscode.window.onDidChangeWindowState((w) => w.focused && this.hideFinished({ windowFocused: true, composerVisible: composerOnScreen(this.surfaces) })),
    );

    // Maya (the Companion) in the status bar: running (linked here), installed or not; a click opens her menu.
    this.mayaButton = new MayaButton(realMayaSystem(), () => (this.voiceLink?.companions ?? 0) > 0, this.mayaLinked.event);
    context.subscriptions.push(this.mayaButton, this.mayaLinked, this.mayaLinked.event(() => this.syncAround()), vscode.window.tabGroups.onDidChangeTabs(() => this.syncAround()), vscode.window.tabGroups.onDidChangeTabGroups(() => this.syncAround()));
    perfMark('start:voice');
    command('friedliver.newChat', (agent?: unknown) => this.newChat(isAgentKey(agent) ? agent : undefined));
    // The editor title's chat button (every tab, beside Split Editor): the same "New chat with…" picker.
    command('friedliver.newChatFromTitle', () => this.newChat());
    command('friedliver.moveToCenter', () => this.moveToCenter());
    command('friedliver.moveToSide', () => this.moveToSide());
    command('friedliver.openBrowser', () => this.browser.show());
    command('friedliver.links.useBuiltin', () => vscode.workspace.getConfiguration('friedliver.links').update('openIn', 'builtin', vscode.ConfigurationTarget.Global));
    command('friedliver.links.useExternal', () => vscode.workspace.getConfiguration('friedliver.links').update('openIn', 'external', vscode.ConfigurationTarget.Global));
    this.browser.registerLinkOpener(linkMode);
    command('friedliver.system.showLog', () => this.systemLog.show(true));
    command('friedliver.system.stop', () => this.systemControl?.stop('Stopped by the person (the Stop command).'));
    command('friedliver.system.setup', () => this.setupPage.show());
    command('friedliver.system.history', () => this.accountsPage.show('history'));
    command('friedliver.system.editInstructions', () => this.editAppControlInstructions());
    command('friedliver.sendFeedback', () => this.sendFeedback());
    command('friedliver.system.undo', () => this.historyPage.undo());
    // The Companion's "Set Up App Control…" and "App Control History…" open these through friedliver://friedliver.friedliver-agents/<page>.
    context.subscriptions.push(
      vscode.window.registerUriHandler({
        handleUri: (uri) => {
          // The Companion's "needs you" line clicked: that chat, with its waiting card in view. It only shows; it decides nothing.
          if (uri.path === '/chat') {
            // Chat ids are numbered in each window: the link says whose it is (its process), so no other window's chat shows.
            const q = new URLSearchParams(uri.query);
            const of = q.get('window');
            if (of && of !== String(process.pid)) void vscode.window.showInformationMessage('That chat is in another FriedLiver window.');
            else this.showWaiting(q.get('id') ?? '');
          }
          // '/front' (runOwn) only brings the window forward, which opening the link has done.
          else if (uri.path === '/setup') this.setupPage.show();
          else if (uri.path === '/history') this.accountsPage.show('history');
          else if (uri.path === '/feedback') void this.sendFeedback();
        },
      }),
    );
    // "Show me how" (teach mode): agents show each step and the person does it. The user's own setting, flipped.
    command('friedliver.system.showMeHow', async () => {
      const config = vscode.workspace.getConfiguration('friedliver.system');
      const on = config.inspect<unknown>('showMeHow')?.globalValue !== true;
      await config.update('showMeHow', on, vscode.ConfigurationTarget.Global);
      void vscode.window.setStatusBarMessage(on ? '$(mortar-board) Show me how is on: agents show each step, you do it.' : 'Show me how is off: agents can act in your apps again (as your settings allow).', 6000);
    });
    // Hands-free ("Hey Jarvis, do it"): on only after a click on this modal, never by voice; off at once.
    command('friedliver.system.handsFreeOn', async () => {
      const allowed = systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).fullAutoAllowed;
      const yes = await vscode.window.showWarningMessage(HANDS_FREE_CONFIRM.title, { modal: true, detail: handsFreeDetail(allowed) }, HANDS_FREE_CONFIRM.button);
      if (yes !== HANDS_FREE_CONFIRM.button) return;
      if (allowed) this.agreeFullAuto();
      await vscode.workspace.getConfiguration('friedliver.system').update('handsFree', true, vscode.ConfigurationTarget.Global);
      void vscode.window.setStatusBarMessage('$(rocket) Hands-free is on: say what to do; money, deleting and secrets still ask on screen.', 8000);
    });
    // What Full auto asks for since 2026-12-25: confirmed once, by a click, also from the setting's page.
    command('friedliver.system.confirmFullAuto', () => this.confirmFullAutoWords());
    command('friedliver.system.handsFreeOff', async () => {
      await vscode.workspace.getConfiguration('friedliver.system').update('handsFree', false, vscode.ConfigurationTarget.Global);
      void vscode.window.setStatusBarMessage('Hands-free is off: app control asks as your settings say.', 6000);
    });
    // Hands-free's spending limit (shared/spendLimit.ts): set here with a click, never by voice or a workspace.
    command('friedliver.system.handsFreeSpendLimit', () => this.setSpendLimit());
    command('friedliver.connectClaudeBrowser', () => this.connectClaudeCommand());
    // Integration tests must not write the developer's ~/.claude.json.
    // Opt-in (friedliver.browser.externalClients, off by default): on, this launch's token is written and the
    // entry kept; off, an entry an earlier FriedLiver added is removed and ~/.claude.json is otherwise not touched.
    if (context.extensionMode !== vscode.ExtensionMode.Test) void this.connectClaude(false);
    command('friedliver.toggleCodeAndChat', () => this.toggleCodeAndChat());
    command('friedliver.openTasks', () => this.openTasks());
    command('friedliver.commandCenter', () => this.openCommandCenter());
    command('friedliver.showImages', () => this.openTaskPage('showImages'));
    // `{ draft }`: what was typed in the built-in Agents window, which patch 0230 sends here instead of opening it.
    command('friedliver.search', () =>
      searchEverything({
        chats: () => this.core.snapshot.chats,
        openChat: (id) => this.showChat(id),
        start: async (text) => {
          const chatId = await this.newChat(this.core.snapshot.chats.reduce<ChatView | undefined>((a, c) => (c.agent !== 'demo' && (!a || c.lastActivity > a.lastActivity) ? c : a), undefined)?.agent ?? 'claude', undefined, text);
          if (chatId) void this.core.send(chatId, text, []).catch((err: unknown) => this.error(err));
        },
      }),
    );
    command('friedliver.welcome', (opts?: unknown) => this.openWelcome(draftFrom(opts)));
    // The title bar's Needs-you pill (§2.33) opens All tasks, where Needs you is the first column.
    command('friedliver.needsYou.open', () => this.openTasks());
    // The first start on a Mac or PC: until the setup is finished, it opens once by itself in an empty window; with a
    // file open it never takes the editor away, and a status bar entry offers it instead.
    // Started hidden by the Companion ("Hey Jarvis" with no window open, host/startHidden.ts): no page opens by itself,
    // and voice chats stay in the background until the person brings the window forward.
    const hidden = context.extensionMode === vscode.ExtensionMode.Test ? Promise.resolve(false) : takeStartHidden(path.join(os.homedir(), '.friedliver', 'companion'));
    void hidden.then((h) => {
      this.startedHidden = !!h;
      if (h === 'behind') {
        const left = new LeftBehind({
          working: () => !!this.core?.snapshot.chats.some((c) => c.busy),
          seen: () => !this.startedHidden,
          end: () => void vscode.commands.executeCommand('workbench.action.quit'),
        });
        this.leftBehind = left;
        context.subscriptions.push(left);
        left.linked(false); // until she connects
      }
      if (h) this.log.info('Started hidden by the Companion: no pages open until the window is brought forward.');
    });
    context.subscriptions.push(vscode.window.onDidChangeWindowState((s) => s.focused && !this.beside.isOpen && (this.startedHidden = false)));
    if (context.extensionMode !== vscode.ExtensionMode.Test && systemPlatform() && !this.setupPage.finished) {
      setTimeout(() => void hidden.then((h) => h || (vscode.window.visibleTextEditors.length ? this.offerSetup(context) : this.setupPage.showOnce())), 1500);
    }
    // An empty window opens on the Welcome page (§6.15: the stock walkthrough can't show live agents).
    if (context.extensionMode !== vscode.ExtensionMode.Test && !vscode.workspace.workspaceFolders?.length && !vscode.window.visibleTextEditors.length && vscode.workspace.getConfiguration('friedliver.welcome').get<boolean>('onEmptyWindow', true))
      void hidden.then((h) => h || this.openWelcome());
    // The Agent view opens on a page: the chat you were in, or New task.
    else if (context.extensionMode !== vscode.ExtensionMode.Test)
      void hidden.then(async (h) => {
        if (!h && (await agentView()) && !vscode.window.tabGroups.all.some((g) => g.tabs.length)) await this.moveToCenter();
      });
    command('friedliver.nextDecision', () => this.nextDecision());
    command('friedliver.openInbox', () => this.openInbox());
    command('friedliver.review.accept', (reviewId?: unknown) => {
      if (!this.reviews.accept(typeof reviewId === 'string' ? reviewId : undefined)) void vscode.window.showInformationMessage('No agent edit is waiting here.');
    });
    command('friedliver.review.reject', (reviewId?: unknown) => {
      if (!this.reviews.reject(typeof reviewId === 'string' ? reviewId : undefined)) void vscode.window.showInformationMessage('No agent edit is waiting here.');
    });
    command('friedliver.accounts', (agent?: unknown) => this.accountsPage.show(isAgentKey(agent) ? { agent } : 'agents'));
    command('friedliver.addAgent', () => this.accountsPage.show({ form: true }));
    command('friedliver.accounts.check', (node?: { agent?: unknown }) => {
      if (isAgentKey(node?.agent)) void this.accounts.check(node.agent);
      else this.accountsPage.show('agents');
    });
    command('friedliver.signIn', (agent: unknown, methodId: unknown) => {
      if (isAgentKey(agent) && typeof methodId === 'string') void this.accounts.signIn(agent, methodId);
    });
    command('friedliver.setApiKey', (node?: { agent?: unknown }) => this.accounts.setKey(VENDOR_AGENTS.find((a) => a === node?.agent)));
    command('friedliver.stopAgents', () => this.core.stopAll());
    command('friedliver.otherAgents', () => this.otherAgents());
    command('friedliver.managePermissions', () => this.accountsPage.show('rules'));
    command('friedliver.rules.open', () => this.accountsPage.show('rules'));
    command('friedliver.rules.openMemory', () => this.openRuleFile(PROJECT_MEMORY));
    command('friedliver.rules.import', () => this.importRules());
    command('friedliver.review.acceptAll', (chatId?: unknown) => this.decideAll(typeof chatId === 'string' ? chatId : undefined, 'accept'));
    command('friedliver.review.rejectAll', (chatId?: unknown) => this.decideAll(typeof chatId === 'string' ? chatId : undefined, 'reject'));
    // Targets of the links in decision notifications.
    command('friedliver.command.approve', (id: unknown) => typeof id === 'string' && this.runnable.has(id) && this.core.decideCommand(id, true));
    command('friedliver.command.deny', (id: unknown) => typeof id === 'string' && this.core.decideCommand(id, false));
    command('friedliver.command.show', (chatId: unknown, itemId: unknown) => {
      if (typeof chatId === 'string' && typeof itemId === 'string') void this.showChat(chatId, itemId);
    });
    command('friedliver.bridge.answer', (requestId: unknown, answer: unknown) => {
      if (typeof requestId === 'string' && (answer === 'allow' || answer === 'allowChat' || answer === 'deny')) this.core.answerBridge(requestId, answer);
    });
    command('friedliver.handoff', (chatId?: unknown) => this.handoffCommand(typeof chatId === 'string' ? chatId : undefined));
    command('friedliver.consult', (chatId?: unknown) => this.consultCommand(typeof chatId === 'string' ? chatId : undefined));
    command('friedliver.fanout', () => this.fanoutCommand());
    command('friedliver.rewind', (chatId?: unknown) => this.rewindCommand(typeof chatId === 'string' ? chatId : undefined));
    command('friedliver.pipe', (chatId?: unknown) => this.pipeCommand(typeof chatId === 'string' ? chatId : undefined));
    command('friedliver.diagnoseClaudeSessions', () => this.diagnoseClaudeSessions());
    perfMark('start:commands');
    void this.startPendingTask();
    this.editor = new EditorAgent(context, {
      core: this.core,
      showChat: (chatId, revealItem) => this.showChat(chatId, revealItem),
      currentChat: () => this.lastSelected,
      addToComposer: (chatId, ref) => this.addToComposer(chatId, ref),
      shownAgents: () => shownAgents(testAgentsOn()),
      error: (err) => this.error(err),
    });
    context.subscriptions.push(this.editor, new InlineEditor(this.core, this.inlineChats), new KeepChanges(this.core));
    this.updateDecisions();
  }

  /** Opens a shared rules file (sharedRules.ts), creating it empty first. `rel` is in the folder; none means the personal one. */
  private async openRuleFile(rel?: string): Promise<void> {
    const folder = this.folders()[0];
    if (rel && !folder) return void vscode.window.showInformationMessage('Open a folder to keep project rules and memory.');
    const storage = this.context.globalStorageUri.fsPath;
    if (!rel) await mkdir(storage, { recursive: true });
    const file = await ensureFile(rel ? folder! : storage, rel ?? 'rules.md').catch((err: unknown) => void this.error(err));
    if (!file) return;
    await vscode.window.showTextDocument(vscode.Uri.file(file));
  }

  /** Settings, Rules: the person's own rules, and the folder's files agents read (their own only where they are). */
  private async rulesView(): Promise<RulesView> {
    const folder = this.folders()[0];
    const own = folder ? IMPORT_SOURCES.filter((f) => existsSync(path.join(folder, f))) : [];
    return { personal: await readPersonalRules(this.context.globalStorageUri.fsPath), ...(folder ? { folder: path.basename(folder) } : {}), files: own as RuleFile[] };
  }

  private async importRules(): Promise<void> {
    const folder = this.folders()[0];
    if (!folder) return void vscode.window.showInformationMessage('Open a folder to import its rules.');
    if (!vscode.workspace.isTrusted) return void vscode.window.showWarningMessage('Trust this workspace first: its rules files are only used in trusted workspaces.');
    const { added, sources } = await importRules(folder);
    if (!sources.length) return void vscode.window.showInformationMessage('No CLAUDE.md, AGENTS.md or GEMINI.md at the folder root.');
    void vscode.window.showInformationMessage(
      added ? `Imported ${added} new paragraph${added === 1 ? '' : 's'} from ${sources.join(', ')} into ${PROJECT_RULES}. The originals are unchanged.` : `${PROJECT_RULES} already has everything in ${sources.join(', ')}.`,
    );
    if (added) await this.openRuleFile(PROJECT_RULES);
  }

  async dispose(): Promise<void> {
    // Save before the core shuts down: stopping cancels running turns, and a
    // restored chat should read "stopped when the window closed", not "cancelled".
    await this.stateFile?.flush();
    this.stateFile?.stop();
    this.dictation.dispose();
    this.batcher.dispose();
    clearTimeout(this.claudeTimer);
    this.watchClaudeSessions(false);
    // Closing the window ends Done looking's undo time.
    for (const t of Object.values(this.imageTimers)) clearTimeout(t);
    await this.imageStore.commit(this.galleryImages()).catch(() => {});
    await this.imageStore.flush().catch(() => {});
    // The entry stays (it holds no secret or port); without the token file it answers "FriedLiver isn't running".
    await removeTokenFile(this.context.globalStorageUri.fsPath).catch(() => {});
    await this.companionFeed?.dispose();
    await this.stopVoice();
    await this.core.dispose();
  }

  /** Brings back this folder's chats (once, at startup) and saves them from then on. */
  private async openStateFile(restore: boolean): Promise<void> {
    const dir = this.context.storageUri?.fsPath;
    if (!dir) return;
    const file = new StateFile(path.join(dir, 'chats.json'), () => this.core.exportState(), (line) => this.log.warn(line));
    if (!vscode.workspace.getConfiguration('friedliver').get<boolean>('restoreChats', true)) {
      // Turned off while the window was closed: nothing stays on disk.
      await file.clear();
      return;
    }
    if (restore) {
      const saved = await file.load();
      if (saved?.state.chats.length) {
        try {
          this.core.restore(saved);
        } catch (err) {
          this.log.warn(`Couldn't restore chats: ${messageOf(err)}`);
        }
      }
    }
    this.stateFile = file;
  }

  private sendActions(actions: Action[]): void {
    // Each kind of surface gets the actions it shows; a chat, for one, only the images you attached.
    const byKind = new Map<Script, Action[]>();
    for (const s of this.surfaces) {
      let mine = byKind.get(s.kind);
      if (!mine) byKind.set(s.kind, (mine = actionsFor(s.kind, actions)));
      const own = s.single && s.selected ? slimActions(mine, s.selected) : mine;
      if (own.length) post(s, own.length === 1 ? { type: 'action', action: own[0] } : { type: 'actions', actions: own });
    }
    this.updateDecisions();
    this.closeAnswered();
    this.retitle();
    this.scheduleImageCopies();
  }

  // ---- Image copies (host/imageStore.ts) ----

  private imageLimits(): Limits {
    const c = vscode.workspace.getConfiguration('friedliver.images');
    return { capBytes: Math.max(50, c.get<number>('storageLimitMB', 1024)) * 1024 * 1024, maxAgeMs: Math.max(1, c.get<number>('keepDays', 7)) * 86_400_000 };
  }

  /** Every image in the Images view (FriedLiver's chats and the outside sessions it has listed). */
  private galleryImages(): GalleryImage[] {
    return collectGallery(this.core.snapshot, this.claudeImages).images;
  }

  /**
   * Folders whose images Done looking may delete: FriedLiver's screenshot folders, and Claude Code's and
   * Gemini CLI's temp folders. Never the workspace. Candidates only: removeTemp drops any that fails
   * trustedRoot on every deletion (a symlink, someone else's, writable by others), so a /tmp/claude-<uid>
   * another user made first is never used. The per-user temp folder comes first.
   */
  private async tempRoots(): Promise<string[]> {
    const base = this.context.globalStorageUri.fsPath;
    const shots = (await readdir(base).catch(() => [] as string[])).filter((n) => /^shots-[A-Za-z0-9]{6}$/.test(n)).map((n) => path.join(base, n));
    const uid = process.getuid?.();
    const claude = uid === undefined ? [] : [...new Set([os.tmpdir(), '/tmp'])].map((d) => path.join(d, `claude-${uid}`));
    return [...shots, ...claude, path.join(os.homedir(), '.gemini', 'tmp')];
  }

  /** The safety net: copies past the age or over the cap go, and FriedLiver's own old screenshots. */
  private async tidyImages(): Promise<void> {
    const limits = this.imageLimits();
    await this.imageStore.enforce(limits);
    await sweepOld(this.context.globalStorageUri.fsPath, limits.maxAgeMs, this.imageStore.pinnedFiles());
  }

  /** Copies the images FriedLiver's chats read or made, soon after they appear, while their temp files still exist. */
  private scheduleImageCopies(): void {
    if (this.imageTimers.sync) return;
    this.imageTimers.sync = setTimeout(() => {
      this.imageTimers.sync = undefined;
      const hidden = new Set(this.imageStore.hidden());
      const fresh = collectGallery(this.core.snapshot).images.filter((i) => i.path && !hidden.has(i.key) && !this.copied.has(i.path));
      if (!fresh.length) return;
      void (async () => {
        for (const i of fresh) {
          this.copied.add(i.path!);
          await this.imageStore.ingest(i.path!, this.imageRoots()).catch(() => null);
        }
        await this.tidyImages();
      })().catch((err: unknown) => this.log.warn(`Image copies: ${messageOf(err)}`));
    }, 400);
  }

  private imageInfo(): ImageStoreInfo {
    return { used: this.imageStore.used(), cap: this.imageLimits().capBytes, pinned: this.imageStore.pinned(), hidden: this.imageStore.hidden() };
  }

  private postImageStore(): void {
    if (this.imageTimers.post) return;
    this.imageTimers.post = setTimeout(() => {
      this.imageTimers.post = undefined;
      const store = this.imageInfo();
      for (const s of this.surfaces) if (s.kind !== 'chat' && s.ready) post(s, { type: 'imageStore', store });
    }, 100);
  }

  /** The thumbnail or full image (`full`) from FriedLiver's copy, else from the file itself. */
  private async imageFor(file: string, full: boolean): Promise<string | null> {
    const roots = this.imageRoots();
    // An outside session's image may also be under ~/code or that session's folder (see listClaudeImages).
    const session = this.claudeImages.find((s) => s.images.some((i) => i.path === file));
    const extra = session ? outsideRoots(os.homedir(), this.folders(), [session.cwd]) : [];
    if (extra.length && (await shownFile(file, extra, os.homedir()))) roots.push(...extra);
    const copy: Copy | null = await this.imageStore.ingest(file, roots).catch(() => null);
    const thumb = (f: string, roots: string[]) => {
      const job = this.thumbQueue.then(() => imageThumb(f, roots, path.join(this.context.globalStorageUri.fsPath, 'thumbs'), this.scaler));
      this.thumbQueue = job.catch(() => {});
      return job.catch(() => null);
    };
    if (copy) {
      const src = full ? await imagePreview(copy.file, [this.imageStore.dir]) : await thumb(copy.preview ?? copy.file, [this.imageStore.dir]);
      if (src) return src;
    }
    return full ? imagePreview(file, roots) : thumb(file, roots);
  }

  /** Each chat panel's and the Agents view's title follows the chat it has open: switched, renamed or titled by the agent. */
  private retitle(): void {
    for (const s of this.surfaces) s.retitle?.(this.core.chat(s.selected ?? this.lastSelected ?? ''));
  }

  folders(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
  }

  // ---- Surfaces ----

  private resolveView(view: vscode.WebviewView, kind: Script, title: string, list = false): void {
    const surface: Surface = {
      kind,
      ...(list ? { list } : {}),
      webview: view.webview,
      selected: kind === 'chat' ? this.lastSelected : undefined,
      ready: false,
      visible: () => view.visible,
    };
    if (kind === 'chat' && !list) {
      this.agentsView = view;
      // Its head is the open task's own name.
      surface.retitle = (chat) => {
        const name = (chat && panelTitle(chat).title) || title;
        if (view.title !== name) view.title = name;
      };
    }
    this.addSurface(surface, title, view);
    if (list) {
      this.accountsPage.navigator = { visible: () => view.visible && surface.ready, show: (at) => surface.ready && post(surface, { type: 'settingsNav', at }) };
      view.onDidChangeVisibility(() => {
        this.accountsPage.syncNav();
        // Its icon in the code view: the tasks, and the page beside them.
        if (view.visible) void agentView().then((on) => (on === false ? this.moveToCenter() : undefined));
      });
      view.onDidDispose(() => (this.accountsPage.navigator = undefined));
    }
    this.retitle();
    this.updateDecisions();
  }

  /** A chat tab back after a reload: its chat again (a tab from before, with its own strip, becomes a tab per chat it had). */
  private restoreChatTab(panel: vscode.WebviewPanel, state: unknown): void {
    const [chatId, ...more] = restoredChats(state);
    if (!chatId) {
      panel.dispose();
      return;
    }
    this.adoptPanel(panel, 'chat', chatId);
    for (const id of more) this.chatTabs.open(id, panel.viewColumn, true);
  }

  private adoptPanel(panel: vscode.WebviewPanel, kind: Script, chatId?: string): void {
    const surface: Surface = {
      kind,
      webview: panel.webview,
      selected: kind === 'chat' ? chatId : undefined,
      ...(kind === 'chat' ? { single: true } : {}),
      ready: false,
      visible: () => panel.visible,
    };
    if (kind === 'chat') {
      if (!chatId || !this.chatTabs.adopt(chatId, panel)) return;
      // The chat in the tab you're on is the current one (the editor's Ask, @-mentions).
      panel.onDidChangeViewState((e) => {
        if (e.webviewPanel.active) {
          this.lastSelected = chatId;
          this.prepareSoon(chatId);
        }
      });
    } else if (kind === 'welcome') this.welcomePanel = panel;
    else if (kind === 'command') this.commandPanel = panel;
    else this.tasksPanel = panel;
    const icon = (name: string) => vscode.Uri.joinPath(this.context.extensionUri, 'media', `${name}.svg`);
    panel.iconPath = kind === 'welcome' ? { dark: icon('agent-demo'), light: icon('agent-demo-light') } : icon('agents');
    // A chat tab is titled like Claude Code's: the topic of the chat it has open, with that agent's face.
    let shown = '';
    if (kind === 'chat')
      surface.retitle = (chat) => {
        const { agent } = panelTitle(chat);
        // The chat's status dot leads its tab's title (the editor's tab row has no other place for it).
        const title = tabTitle(panelTitle(chat).title, chat && statusOf(chat));
        if (shown === `${title}\0${agent}`) return;
        shown = `${title}\0${agent}`;
        panel.title = title;
        // The agent's mark in its v2 hue: the dark theme's hue, and a deeper one on light themes (scripts/agent-icons.mjs).
        // A custom agent's tab shows the neutral glyph (media/agent-custom.svg).
        const file = agent && markFile(agent);
        panel.iconPath = file ? { dark: icon(`agent-${file}`), light: icon(`agent-${file}-light`) } : icon('agents');
      };
    this.addSurface(surface, panel.title, panel);
    this.retitle();
    panel.onDidDispose(() => {
      if (chatId) {
        this.chatTabs.closed(chatId, panel);
        this.beside.closed(chatId);
      }
      if (this.tasksPanel === panel) this.tasksPanel = undefined;
      if (this.welcomePanel === panel) this.welcomePanel = undefined;
      if (this.commandPanel === panel) this.commandPanel = undefined;
    });
  }

  /** Where the images steps show may come from: the workspace and task worktrees, the browser's screenshots, the temp folders agents write to. */
  private imageRoots(): string[] {
    return [...new Set([...this.core.roots(), this.context.globalStorageUri.fsPath, os.tmpdir(), ...(process.platform === 'win32' ? [] : ['/tmp'])])];
  }

  private addSurface(surface: Surface, title: string, owner: { onDidDispose: vscode.Event<void> }): void {
    this.surfaces.add(surface);
    const sub = attachSurface(surface, this.context.extensionUri, title, (s, m) => void this.handle(s, m), (line) => this.log.warn(line));
    owner.onDidDispose(() => {
      sub.dispose();
      this.dictation.closed(surface);
      this.surfaces.delete(surface);
      if (surface.webview === this.agentsView?.webview) this.agentsView = undefined;
      if (surface.kind !== 'chat') this.refreshClaudeSessions();
    });
  }

  private chatSurfaces(): Surface[] {
    return [...this.surfaces].filter((s) => s.kind === 'chat');
  }

  /** A chat brought to the front with its first waiting card in view (the Companion's link, a spoken "yes"); nothing for an unknown id. */
  private showWaiting(chatId: string): void {
    if (!/^[\w.:-]{1,100}$/.test(chatId) || !this.core.chat(chatId)) return;
    const card = decisions(this.core.snapshot).find((d) => d.chatId === chatId);
    void this.showChat(chatId, card?.id);
  }

  /**
   * Open on a notification, a card or All tasks: the chat in the chat tab, opening one when
   * there is none (or in the side Agents view when that is on screen instead). Selected before any
   * view opens, so a view that loads gets it in its snapshot, and the item to reveal is sent again
   * once it's ready. Never throws: its callers are notification buttons that can't show an error.
   */
  private async showChat(chatId: string, revealItem?: string): Promise<void> {
    if (!this.core.chat(chatId)) {
      void vscode.window.showInformationMessage('That chat is closed.');
      return;
    }
    this.lastSelected = chatId;
    const reveal: HostMessage | undefined = revealItem ? { type: 'reveal', chatId, id: revealItem } : undefined;
    if (reveal) this.remember(reveal);
    for (const s of this.chatSurfaces()) {
      // A chat's own tab keeps its chat.
      if (s.single && s.selected !== chatId) continue;
      if (!s.single) {
        s.selected = chatId;
        post(s, { type: 'select', chatId });
      }
      if (reveal) post(s, reveal);
    }
    try {
      if (this.chatTabs.size || !this.agentsView?.visible) this.chatTabs.open(chatId);
    } catch (err) {
      this.error(err);
    }
  }

  /**
   * A chat that stays on screen a moment gets its agent and session started (core.prepare), so the first message
   * doesn't wait for the agent to start. Not in integration tests, which count what agents start.
   */
  private prepareSoon(chatId: string | undefined): void {
    if (!chatId || this.context.extensionMode === vscode.ExtensionMode.Test) return;
    clearTimeout(this.prepareTimer);
    this.prepareTimer = setTimeout(() => {
      if (this.chatSurfaces().some((s) => !s.list && s.visible() && (s.selected ?? this.lastSelected) === chatId)) this.core.prepare(chatId);
    }, PREPARE_DELAY_MS);
  }

  /** Keeps a message for chat views that (re)load in the next seconds (see `replay`). */
  private remember(message: HostMessage): void {
    this.replay = [...this.replay.filter((r) => r.until > Date.now()), { message, until: Date.now() + REPLAY_MS }];
  }

  // ---- Messages from webviews (already validated) ----

  async handle(surface: Surface, m: WebviewMessage): Promise<void> {
    try {
      switch (m.type) {
        case 'composerActive':
          this.hideFinished({ composerActive: true });
          return;
        case 'ready': {
          // Queued actions are already in the snapshot: send them first, while this surface isn't ready, so it never gets them twice.
          this.batcher.flush();
          surface.ready = true;
          if (surface.list) this.syncAround();
          // A chat's own tab gets the other chats trimmed (slimFor): it draws one chat, not every transcript.
          const state = surface.single && surface.selected ? slimFor(stateFor(surface.kind, this.core.snapshot), surface.selected) : stateFor(surface.kind, this.core.snapshot);
          perfMark('webview:ready', { kind: surface.kind, ...(perfOn ? { bytes: JSON.stringify(state).length } : {}) });
          post(surface, {
            type: 'snapshot',
            state,
            selected: surface.selected ?? this.lastSelected,
            now: Date.now(),
            defaults: this.core.agentDefaults(),
            start: this.startLevel(),
            roster: this.roster(),
            discussLayout: this.discussLayout(),
          });
          if (surface.kind === 'tasks' && this.taskPageWanted) {
            post(surface, { type: this.taskPageWanted });
            this.taskPageWanted = undefined;
          }
          if (surface.kind === 'tasks') {
            if (this.claudeImages.length) post(surface, { type: 'claudeImages', sessions: this.claudeImages });
            post(surface, { type: 'imageStore', store: this.imageInfo() });
            this.refreshClaudeSessions();
          }
          if (surface.kind === 'welcome') {
            void this.sendRecent(surface);
            if (this.welcomeDraft) post(surface, { type: 'draft', text: this.welcomeDraft });
            this.welcomeDraft = undefined;
          }
          if (surface.kind === 'command') this.postCrew();
          if (surface.kind === 'chat') {
            this.replay = this.replay.filter((r) => r.until > Date.now());
            for (const r of this.replay) post(surface, r.message);
            if (!surface.list) this.prepareSoon(surface.selected ?? this.lastSelected);
          }
          return;
        }
        case 'newChat': {
          const chatId = await this.newChat(m.agent, surface.list ? undefined : surface, m.text);
          if (chatId && m.text) void this.core.send(chatId, m.text, []).catch((err: unknown) => this.error(err));
          return;
        }
        case 'crewCommand':
          return this.crewCommand(m.text, m.to);
        case 'crewAct': {
          const member = this.workforce.get(m.id);
          if (!member) return;
          if (m.act === 'stop') await this.workforce.stop(m.id);
          else if (m.act === 'pause') await this.workforce.pause(m.id);
          else if (m.act === 'resume') await this.workforce.resume(m.id);
          else if (m.act === 'remove') this.workforce.remove(m.id);
          else if (member.chatId && this.core.chat(member.chatId)) await this.showChat(member.chatId);
          else this.postCrew(`${member.name} has no task yet.`);
          return;
        }
        case 'crewAdd':
          this.postCrew(`${this.workforce.add(m.name, { role: m.role, ...(m.agent ? { agent: m.agent } : {}) }).name} is ready.`);
          return;
        case 'select':
          if (surface.single) return;
          surface.selected = m.chatId;
          this.lastSelected = m.chatId;
          this.retitle();
          this.prepareSoon(m.chatId);
          return;
        case 'send': {
          const extra = m.refs && (await this.editor?.referencesFor(m.chatId, m.refs));
          if (!extra && !m.text.trim() && !m.images.length) return;
          // Typed in one of Maya's chats: what is asked of FriedLiver itself is done at once, as when it is said.
          const own = !extra && !m.images.length && this.core.chat(m.chatId)?.likeAPerson ? matchOwn(m.text, 'FriedLiver') : null;
          if (own) {
            await this.typedOwn(m.chatId, own).catch((err: unknown) => this.error(err));
            return;
          }
          // "In the background", "in front of me", typed while it works: done at once, never queued for the agent.
          const how = !extra && !m.images.length && this.appControlOn() ? matchModeChange(m.text) : null;
          if (how?.kind === 'whileIWork') {
            await this.applyVoiceMode(how).then((said) => this.core.say(m.chatId, said), (err: unknown) => this.error(err));
            return;
          }
          void this.core.send(m.chatId, m.text, m.images, extra || undefined).catch((err: unknown) => this.error(err));
          return;
        }
        case 'stop':
          await this.core.cancel(m.chatId);
          return;
        case 'permission':
          this.core.answerPermission(m.requestId, m.optionId);
          return;
        case 'review':
          if (m.action === 'open') await this.reviews.open(m.reviewId);
          else if (m.action === 'accept') this.reviews.accept(m.reviewId);
          else this.reviews.reject(m.reviewId);
          return;
        case 'command':
          this.core.decideCommand(m.commandId, m.approve);
          return;
        case 'rewind':
          await this.rewindCommand(m.chatId, m.turnId);
          return;
        case 'undo':
          // The turn's card says "Turn undone"; a file left alone gets a notice in the chat.
          await this.core.undo(m.chatId, m.turnId);
          return;
        case 'notice':
          await this.noticeAction(m.chatId, m.action);
          return;
        case 'imageSrc':
        case 'imageThumb': {
          const src = await this.imageFor(m.path, m.type === 'imageSrc');
          post(surface, { type: m.type, path: m.path, ...(src ? { src } : {}) });
          return;
        }
        case 'imagesDone': {
          // The view names a scope only: which images and files that is, the host decides from its own state.
          const all = this.galleryImages();
          const hidden = new Set(this.imageStore.hidden());
          const scope = doneScope(all.filter((i) => !hidden.has(i.key)), new Set(this.imageStore.pinned()), m.chatId);
          const ref = (i: GalleryImage): GalleryRef => ({ key: i.key, ...(i.path ? { path: i.path } : {}) });
          await this.imageStore.done(scope.map(ref), all.map(ref));
          // If the view goes away before its undo time ends, this commits instead.
          clearTimeout(this.imageTimers.commit);
          this.imageTimers.commit = setTimeout(() => void this.imageStore.commit(this.galleryImages()).catch(() => {}), 60_000);
          return;
        }
        case 'imagesUndo':
          clearTimeout(this.imageTimers.commit);
          this.imageStore.undo();
          return;
        case 'imagesCommit': {
          clearTimeout(this.imageTimers.commit);
          const r = await this.imageStore.commit(this.galleryImages());
          if (r.copies || r.originals) this.log.info(`Done looking: removed ${r.copies} image copies and ${r.originals} temp files.`);
          return;
        }
        case 'imagePin': {
          const img = this.galleryImages().find((i) => i.key === m.key);
          if (m.pinned && !img) return;
          await this.imageStore.pin({ key: m.key, ...(img?.path ? { path: img.path } : {}) }, m.pinned);
          // A pinned image keeps a copy, also after its temp file is gone.
          if (m.pinned && img?.path) await this.imageStore.ingest(img.path, this.imageRoots()).catch(() => null);
          return;
        }
        case 'openImage':
          // The editor's image preview shows it (no scripts, SVG included); outside the roots too, since the user asked.
          if (isImagePath(m.path) && path.isAbsolute(m.path)) await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(m.path), vscode.ViewColumn.Beside);
          return;
        case 'revealImage':
          // Only shows where the file is; nothing is opened or run.
          if (isImagePath(m.path) && path.isAbsolute(m.path)) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(m.path));
          return;
        case 'dictationSettings': {
          const settings = dictationSettings();
          if (settings) await vscode.env.openExternal(vscode.Uri.parse(settings, true));
          return;
        }
        case 'micSettings': {
          const pane = micSettings();
          if (pane) await vscode.env.openExternal(vscode.Uri.parse(pane, true));
          return;
        }
        case 'dictate':
          if (m.on) this.dictation.start(surface, m.chatId);
          else this.dictation.stop(m.chatId);
          return;
        case 'attach':
          post(surface, { type: 'attached', images: m.window ? await this.pickWindow() : await this.pickImages(), ...(m.chatId ? { chatId: m.chatId } : {}) });
          return;
        case 'openFile': {
          const file = insideRoots(m.path, this.core.roots());
          if (!file) return;
          // A path a reply names may be a folder, or not exist (yet).
          const kind = await stat(file).then((st) => (st.isDirectory() ? 'folder' : 'file'), () => 'missing');
          if (kind === 'folder') {
            await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(file));
            return;
          }
          if (kind === 'missing') {
            void vscode.window.showInformationMessage(`${path.basename(file)} isn't there: ${file}`);
            return;
          }
          await (this.editor ? this.editor.open(file, m.line, m.endLine) : vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true }));
          return;
        }
        case 'createTask': {
          // No folder open: the words stay on the page with an Open folder button, and the task starts once it is open.
          if (!this.core.roots().length) {
            post(surface, { type: 'needFolder' });
            return;
          }
          const approval = await this.taskApproval(m.approval, [m.agent]);
          if (approval === null) return;
          const chat = await this.core.createChat(m.agent, { worktree: m.worktree, title: m.prompt, choices: m.choices?.[m.agent] ?? this.quickChoice(m.agent, m.prompt), approval, byPerson: true, messageFollows: true });
          if (!approval) this.offerFullStart(chat.id);
          void this.core.send(chat.id, m.prompt, m.images).catch((err: unknown) => this.error(err));
          // From the Welcome page: the new chat opens, so you watch it start.
          if (surface.kind === 'welcome') await this.showChat(chat.id);
          return;
        }
        case 'openChat':
          // From the side bar's list: into the chat tab, opening one when there is none.
          if (surface.list && !this.chatTabs.size) await this.moveToCenter(undefined, m.chatId);
          await this.showChat(m.chatId, m.item);
          return;
        case 'watchSubagent':
          this.subagent?.watch.stop();
          this.subagent = m.sessionId && m.id ? { watch: new SubagentWatch(m.sessionId, m.id), surface } : undefined;
          await this.pushSubagent();
          return;
        case 'openClaudeSession': {
          // Only a session this window listed, so a webview can't name some other folder's.
          const found = this.claudeSessions.find((s) => s.id === m.sessionId);
          if (!found) return;
          // A chat already continues it (one that only resumed it shows in its card): that chat, not another.
          const existing = found.chatId ?? chatOfSession(this.core.exportState(), found.id);
          if (existing) {
            await this.showChat(existing);
            return;
          }
          const chat = await this.core.createChat('claude', { title: found.title, resume: { sessionId: found.id, cwd: found.cwd }, byPerson: true });
          this.offerFullStart(chat.id);
          this.refreshClaudeSessions();
          await this.showChat(chat.id);
          return;
        }
        case 'merge':
          await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Merging the task into the main checkout…' }, () =>
            this.core.merge(m.chatId),
          );
          void vscode.window.showInformationMessage('Merged into the main checkout.');
          return;
        case 'removeWorktree': {
          const ok = await vscode.window.showWarningMessage(
            'Delete this task’s worktree and branch? Unmerged work in it is lost.',
            { modal: true },
            'Delete worktree',
          );
          if (ok) await this.core.removeWorktree(m.chatId);
          return;
        }
        case 'closeSettings':
          this.accountsPage.close();
          if (!vscode.window.tabGroups.all.some((g) => g.tabs.length)) await this.moveToCenter();
          return;
        case 'moveToSide':
          await this.moveToSide();
          return;
        case 'moveToCenter':
          await this.moveToCenter();
          return;
        case 'openInbox':
          this.openInbox();
          return;
        case 'openImages':
          this.openTaskPage('showImages');
          return;
        case 'openAgents':
          this.openCommandCenter();
          return;
        case 'maya':
          await vscode.commands.executeCommand('friedliver.maya.menu');
          return;
        case 'talk':
          await vscode.commands.executeCommand('friedliver.maya.open');
          return;
        case 'home':
          return this.openWelcome();
        case 'search':
          await vscode.commands.executeCommand('friedliver.search');
          return;
        case 'openTasks':
          this.openTaskPage('showList');
          return;
        case 'openFolder':
          // The task typed before: kept for the window the folder opens in, and started there (startPendingTask).
          if (m.task) await this.context.globalState.update(PENDING_TASK, { ...m.task, at: Date.now() });
          await vscode.commands.executeCommand('workbench.action.files.openFolder');
          return;
        case 'cloneRepo':
          await vscode.commands.executeCommand('git.clone');
          return;
        case 'openRecent': {
          // An index into the list this host sent: the webview never names a path.
          const uri = this.recent[m.index];
          if (uri) await vscode.commands.executeCommand('vscode.openFolder', uri);
          return;
        }
        case 'handoff': {
          const chat = await this.core.handoff(m.chatId, m.agent, m.fresh);
          this.selectOn(surface, chat.id);
          return;
        }
        case 'consult':
          void this.core.consult(m.chatId, m.agent, m.text, 'user', [], m.fresh).catch((err: unknown) => this.error(err));
          return;
        case 'discuss':
          void this.core.discuss(m.chatId, m.participants, m.text).catch((err: unknown) => this.error(err));
          return;
        case 'discussion':
          if (m.act === 'point') return this.core.discussions.addPoint(m.id, m.text!);
          void (m.act === 'stop' ? this.core.discussions.stop(m.id) : m.act === 'continue' ? this.core.discussions.continue(m.id) : this.core.discussions.carryOut(m.id, m.agent!)).catch((err: unknown) =>
            this.error(err),
          );
          return;
        case 'pipe':
          this.core.pipe(m.from, m.to);
          return;
        case 'unlink':
          this.core.unlink(m.linkId);
          return;
        case 'forward':
          void this.core.forward(m.fromChatId, m.toChatId).catch((err: unknown) => this.error(err));
          return;
        case 'fanout': {
          const approval = await this.taskApproval(m.approval, m.agents);
          if (approval !== null) await this.fanout(m.agents, m.prompt, m.worktree, m.choices, approval);
          return;
        }
        case 'bridge':
          this.core.answerBridge(m.requestId, m.answer, true);
          return;
        case 'archive':
          this.core.archive(m.chatId, m.archived);
          return;
        case 'showApp':
          await this.core.showApp(m.chatId);
          return;
        case 'star':
          this.core.star(m.chatId, m.starred);
          return;
        case 'openRules':
          this.accountsPage.show('rules');
          return;
        case 'showLog':
          this.log.show(true);
          return;
        case 'renameChat': {
          const chat = this.core.chat(m.chatId);
          if (!chat) return;
          const title = await vscode.window.showInputBox({ title: 'Rename chat', value: chat.title, prompt: 'A name you give stays; the chat stops renaming itself.' });
          if (title !== undefined) this.core.renameChat(m.chatId, title);
          return;
        }
        case 'removeChat': {
          const chat = this.core.chat(m.chatId);
          if (!chat) return;
          const ok = await vscode.window.showWarningMessage(`Remove ${chatRef(chat)} (${agentName(chat.agent)})?`, { modal: true, detail: 'Its history goes. A worktree it had stays on disk.' }, 'Remove');
          if (ok) {
            await this.core.removeChat(m.chatId);
            this.chatTabs.get(m.chatId)?.dispose();
          }
          return;
        }
        case 'viewChanges':
          if (m.here) {
            const files = await chatChanges(this.core, m.chatId);
            if (files.length) {
              post(surface, { type: 'changes', chatId: m.chatId, files });
              return;
            }
          }
          await viewChanges(this.core, m.chatId);
          return;
        case 'setOption':
          await this.core.setOption(m.chatId, m.optionId, m.value);
          return;
        case 'approval':
          await this.core.setApproval(m.chatId, m.level);
          return;
        case 'plan':
          await this.core.setPlan(m.chatId, m.on);
          return;
        case 'permissionDiff':
          if (!this.core.showProposal(m.requestId, m.path)) void vscode.window.showInformationMessage("FriedLiver couldn't build the whole file for this change. The card shows the agent's own diff.");
          return;
        case 'stopAuto':
          this.core.stopAuto(m.id);
          return;
        case 'allowAlways':
          await this.core.allowAlways(m.requestId !== undefined ? { requestId: m.requestId } : { commandId: m.commandId! }, m.grant);
          return;
        case 'managePermissions':
          this.accountsPage.show('rules');
          return;
        case 'reviewAll':
          this.decideAll(m.chatId, m.action);
          return;
        case 'unqueue':
          this.core.unqueue(m.chatId, m.id);
          return;
        case 'steer':
          await this.core.sendNow(m.chatId, m.id);
          return;
        case 'stopAndSend':
          await this.core.stopAndSend(m.chatId, m.id);
          return;
        case 'copy':
          await vscode.env.clipboard.writeText(m.text);
          return;
        case 'openLink':
          await this.openLink(m.url, m.modifier);
          return;
        case 'openText': {
          // An untitled document in FriedLiver's output language, so it wraps; the user's own files keep their setting.
          const doc = await vscode.workspace.openTextDocument({ content: m.text, language: 'friedliver-output' });
          await vscode.window.showTextDocument(doc, { preview: true });
          return;
        }
        case 'otherAgents':
          await this.otherAgents();
          return;
        case 'addAgent':
          this.accountsPage.show({ form: true });
          return;
        case 'openAccounts':
          this.accountsPage.show(m.section ?? (m.agent ? { agent: m.agent } : 'agents'));
          return;
        case 'answerQuestion':
          this.core.answerQuestion(m.requestId, m.action, m.values);
          return;
        case 'insert': {
          const editor = vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors.find((e) => e.document.uri.scheme === 'file');
          if (!editor) {
            void vscode.window.showInformationMessage('Open a file to insert the code into.');
            return;
          }
          await editor.edit((b) => b.replace(editor.selection, m.text));
          await vscode.window.showTextDocument(editor.document, editor.viewColumn);
          return;
        }
        case 'runInTerminal':
          this.runInTerminal(m.chatId, m.command, m.cwd);
          return;
        case 'findFiles': {
          const files = await this.workspaceFiles();
          post(surface, { type: 'foundFiles', chatId: m.chatId, query: m.query, files: this.core.fileMatches(m.chatId, files, m.query) });
          return;
        }
      }
    } catch (err) {
      this.error(err);
    }
  }

  /**
   * Puts a code reference into a chat's composer. A view that is still loading
   * gets it once it is ready, and so does one that reloads in the next seconds
   * (a hidden view loses its content); the view ignores one it already has.
   */
  private addToComposer(chatId: string, ref: CodeRef): void {
    const message: HostMessage = { type: 'addRef', chatId, ref };
    for (const s of this.chatSurfaces()) if (s.visible()) post(s, message);
    this.remember(message);
  }

  /**
   * Types a command into a new terminal named after the chat and presses Enter: the user clicked Run
   * under it. Only a command the chat showed in full runs (a step's command, a shell block in a
   * reply), in the step's folder when that is in the workspace, otherwise the chat's.
   */
  private runInTerminal(chatId: string, command: string, cwd?: string): void {
    const chat = this.core.snapshot.chats.find((c) => c.id === chatId);
    if (!chat || !shownCommand(chat.items, command)) {
      this.log.warn(`Run in terminal: ${chat ? 'that command is not in the chat' : 'no such chat'}`);
      return;
    }
    const roots = this.core.roots();
    const folder = (cwd ? insideRoots(cwd, roots) : null) ?? insideRoots(chat.cwd, roots) ?? this.folders()[0];
    // An agent's terminal is its own tab, "<Agent> · <command>", with the agent's mark (COMPONENTS.md v2 §6.7).
    const mark = (kind: string) => vscode.Uri.joinPath(this.context.extensionUri, 'media', `agent-${markFile(chat.agent)}${kind}.svg`);
    const terminal = vscode.window.createTerminal({ name: `${agentName(chat.agent)} · ${clip(command, 40)}`, cwd: folder, iconPath: { light: mark('-light'), dark: mark('') } });
    terminal.show();
    terminal.sendText(command, true);
  }

  /** Shows a chat on the surface that asked for it. */
  private selectOn(surface: Surface, chatId: string): void {
    // A chat's own tab: the other chat opens in its own tab.
    if (surface.single) return void this.showChat(chatId);
    surface.selected = chatId;
    this.lastSelected = chatId;
    post(surface, { type: 'select', chatId });
  }

  private async noticeAction(chatId: string, action: NoticeAction): Promise<void> {
    const retry = () => void this.core.retry(chatId).catch((err: unknown) => this.error(err));
    switch (action.do) {
      case 'retry':
        retry();
        return;
      case 'compact':
        await this.core.compact(chatId).catch((err: unknown) => this.error(err));
        return;
      case 'setOption':
        // Only a value the agent offers; then the message that failed goes again.
        await this.core.setOption(chatId, action.optionId, action.value).catch((err: unknown) => this.error(err));
        retry();
        return;
      case 'signIn':
        await this.accounts.signIn(action.agent, action.methodId, retry);
        return;
      case 'apiKey':
        if (isVendor(action.agent)) await this.accounts.setKey(action.agent);
        return;
      case 'accounts':
        this.accountsPage.show({ agent: action.agent });
        return;
      case 'install': {
        // FriedLiver's own install line for that agent, typed but not run: the user reads it and
        // presses Enter. It has no line break, so typing it can't run anything by itself.
        const line = installCommandFor(action.agent);
        if (!line) return;
        const terminal = vscode.window.createTerminal({ name: 'Install agent', cwd: this.folders()[0] });
        terminal.show();
        terminal.sendText(line, false);
        return;
      }
    }
  }

  // ---- Commands ----

  /** The model a spoken request starts on. One chosen for new chats ("change your model to Sonnet") goes before the quick one. */
  private spokenModel(agent: AgentKey, text?: string): string | undefined {
    const setting = vscode.workspace.getConfiguration('friedliver.voice').get<unknown>('model', 'fast');
    if ((setting === 'fast' || typeof setting !== 'string') && defaultChoices(this.core.agentDefaults()[agent]).model !== undefined) return undefined;
    return voiceModel(setting, agent, this.core.modelsOf(agent), text);
  }

  /** The quick model for a typed chat that begins with a task on this computer, as for a spoken one; a model chosen for new chats stays. */
  private quickChoice(agent: AgentKey, text?: string): Record<string, string> | undefined {
    if (!text || !this.appControlOn() || !computerTask(text) || defaultChoices(this.core.agentDefaults()[agent]).model !== undefined) return undefined;
    const model = voiceModel(vscode.workspace.getConfiguration('friedliver.voice').get<unknown>('model', 'fast'), agent, this.core.modelsOf(agent), text);
    return model ? { model } : undefined;
  }

  async newChat(agent?: AgentKey, surface?: Surface, text?: string): Promise<string | undefined> {
    const shown = shownAgents(testAgentsOn());
    const ordered: AgentKey[] = shown.includes('antigravity') ? ['antigravity', ...shown.filter((a) => a !== 'antigravity')] : shown;
    const picked = agent
      ? { agent }
      : await vscode.window.showQuickPick<vscode.QuickPickItem & { agent?: AgentKey }>(
          [
            ...ordered.map((a) => ({ label: agentFace(a).name, description: this.pickHint(a), agent: a })),
            { label: '', kind: vscode.QuickPickItemKind.Separator },
            ADD_AGENT_PICK,
          ],
          { title: 'New chat with…' },
        );
    if (picked && !picked.agent) {
      this.accountsPage.show({ form: true });
      return undefined;
    }
    const chosen = picked?.agent;
    if (!chosen) return undefined;
    try {
      perfMark('chat:create', { agent: chosen });
      const chat = await this.core.createChat(chosen, { choices: this.quickChoice(chosen, text), byPerson: true });
      this.offerFullStart(chat.id);
      if (surface) this.selectOn(surface, chat.id);
      else await this.showChat(chat.id);
      return chat.id;
    } catch (err) {
      this.error(err);
      return undefined;
    }
  }

  /**
   * The agent view: the chats in the side bar, and the chat (the current one, else the latest open one) over the full
   * width; the page to start from while there is none. With a `column`, only the chat moves there.
   */
  async moveToCenter(column?: vscode.ViewColumn, chatId = this.lastSelected): Promise<void> {
    if (!column) await vscode.commands.executeCommand('workbench.view.extension.friedliver-chats');
    const id = (chatId && this.core.chat(chatId) ? chatId : undefined) ?? this.core.snapshot.chats.find((c) => !c.archived)?.id;
    if (id) this.chatTabs.open(id, column);
    else await vscode.commands.executeCommand('friedliver.welcome');
    await vscode.commands.executeCommand('workbench.action.closeAuxiliaryBar');
    if (!column) await agentView(true);
  }

  /**
   * The left of the window swaps between the code and the agent chat (the browser keeps the right):
   * the chat moves into the first editor group, or the last code editor there comes back.
   */
  async toggleCodeAndChat(): Promise<void> {
    const chatShown = this.chatTabs.all().some((p) => p.visible && p.viewColumn === vscode.ViewColumn.One);
    if (!chatShown) return this.moveToCenter(vscode.ViewColumn.One);
    if (this.lastLeftEditor && !this.lastLeftEditor.isClosed) {
      await vscode.window.showTextDocument(this.lastLeftEditor, vscode.ViewColumn.One);
    } else {
      await vscode.commands.executeCommand('workbench.action.openPreviousRecentlyUsedEditorInGroup');
    }
  }

  /** The code view: the files, the code, and the agent in its panel beside them. */
  async moveToSide(): Promise<void> {
    await agentView(false);
    for (const p of this.chatTabs.all()) p.dispose();
    const start = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('friedliver.welcome'));
    if (start.length) await vscode.window.tabGroups.close(start);
    if (vscode.workspace.workspaceFolders) await vscode.commands.executeCommand('workbench.view.explorer');
    await vscode.commands.executeCommand('friedliver.agents.focus');
  }

  /** Open Decision Inbox: All tasks on its Inbox; a Manager still loading turns to it once ready. */
  openInbox(): void {
    this.openTaskPage('showInbox');
  }

  /** The side bar's list marks the page on screen and says whether Maya listens. */
  private syncAround(): void {
    const surface = [...this.surfaces].find((s) => s.list && s.ready);
    if (!surface) return;
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    const type = input instanceof vscode.TabInputWebview ? input.viewType : '';
    const page = type.endsWith('friedliver.welcome') ? 'home' : type.endsWith('friedliver.tasks') ? this.taskPageAt : undefined;
    post(surface, { type: 'around', listening: (this.voiceLink?.companions ?? 0) > 0, ...(page ? { page } : {}) });
  }

  private openTaskPage(type: 'showList' | 'showInbox' | 'showImages'): void {
    this.taskPageAt = type === 'showImages' ? 'images' : 'tasks';
    const live = [...this.surfaces].find((s) => s.kind === 'tasks' && s.ready && s.visible());
    this.openTasks();
    if (live) post(live, { type });
    else this.taskPageWanted = type;
    this.syncAround();
  }

  /** While you look at All tasks, a diff an agent opens goes beside it, unfocused, instead of covering it. */
  private besideManager(): ReviewPlacement | undefined {
    return this.tasksPanel?.active ? { viewColumn: vscode.ViewColumn.Beside, focus: false } : undefined;
  }

  /** The Welcome page (COMPONENTS.md v2 §2.38): live agents, recent folders, an Ask box. */
  /** A request typed elsewhere waiting for the Welcome page's box (sent when the page says it is ready). */
  private welcomeDraft?: string;

  openWelcome(draft?: string): void {
    if (draft) this.welcomeDraft = draft;
    if (this.welcomePanel) {
      this.welcomePanel.reveal();
      const surface = [...this.surfaces].find((s) => s.kind === 'welcome');
      if (surface && this.welcomeDraft) {
        post(surface, { type: 'draft', text: this.welcomeDraft });
        this.welcomeDraft = undefined;
      }
      return;
    }
    const panel = vscode.window.createWebviewPanel('friedliver.welcome', 'New task', vscode.ViewColumn.Active, { retainContextWhenHidden: false });
    this.adoptPanel(panel, 'welcome');
  }

  /**
   * A task typed on the Welcome page with no folder open, kept when "Open folder" was pressed: started in the window
   * the folder opened in (within ten minutes), and its chat shown. Once only.
   */
  private async startPendingTask(): Promise<void> {
    const task = pendingTask(this.context.globalState.get(PENDING_TASK), Date.now(), isAgentKey) as { agent: AgentKey; prompt: string } | undefined;
    if (!task || !this.core.roots().length) return;
    await this.context.globalState.update(PENDING_TASK, undefined);
    try {
      const chat = await this.core.createChat(task.agent, { worktree: false, title: task.prompt, byPerson: true, messageFollows: true });
      this.offerFullStart(chat.id);
      void this.core.send(chat.id, task.prompt).catch((err: unknown) => this.error(err));
      await this.showChat(chat.id);
    } catch (err) {
      this.error(err);
    }
  }

  /** Recent folders for the Welcome page, newest first: the window's own first. */
  private async sendRecent(surface: Surface): Promise<void> {
    type Recent = { workspaces?: ({ folderUri?: vscode.Uri; label?: string } | undefined)[] };
    const got = await Promise.resolve(vscode.commands.executeCommand<Recent>('_workbench.getRecentlyOpened')).catch(() => undefined);
    const current = vscode.workspace.workspaceFolders?.[0]?.uri.toString();
    this.recent = (got?.workspaces ?? []).flatMap((w) => (w?.folderUri ? [w.folderUri] : [])).slice(0, 8);
    const home = os.homedir();
    post(surface, {
      type: 'recent',
      items: this.recent.map((u) => ({
        name: path.basename(u.fsPath) || u.fsPath,
        path: u.scheme === 'file' ? homePath(u.fsPath, home, process.platform === 'win32') : u.toString(),
        ...(u.toString() === current ? { current: true } : {}),
      })),
    });
  }

  /** The Agents page: the named agents, what each does, and what waits for you (docs/WORKFORCE.md). */
  openCommandCenter(): void {
    if (this.commandPanel) {
      this.commandPanel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel('friedliver.command', 'Agents', vscode.ViewColumn.Active, { retainContextWhenHidden: false });
    this.adoptPanel(panel, 'command');
  }

  /** The named agents, to every Agents page; `said` answers the command just given. */
  private postCrew(said?: string): void {
    const surfaces = [...this.surfaces].filter((s) => s.kind === 'command');
    if (!surfaces.length || !this.workforce) return;
    const members = this.workforce.list();
    const views = this.workforce.views();
    const lock = this.desktop.state();
    const message: HostMessage = {
      type: 'crew',
      members,
      folders: Object.fromEntries(views.map((v) => [v.id, v.folder])),
      agents: Object.fromEntries(views.map((v) => [v.id, v.agent])),
      screen: { ...(lock.holder ? { holder: lock.holder.name } : lock.elsewhere ? { holder: lock.elsewhere } : {}), waiting: lock.waiting.map((w) => w.name) },
      ...(said ? { said } : {}),
    };
    for (const s of surfaces) post(s, message);
  }

  /** A command typed on the Agents page: to the agent it names, else to the one picked beside the box. */
  private async crewCommand(text: string, to?: string): Promise<void> {
    const wf = this.workforce;
    const picked = to ? wf.get(to) : undefined;
    const r = wf.route(text, picked?.name);
    if (r.kind === 'none') return this.postCrew('Start with a name (“Pilot, …”), or pick an agent beside the box.');
    if (r.kind === 'create') {
      const made = wf.add(r.name);
      if (r.text) await wf.assign(made.id, r.text);
      return this.postCrew(r.text ? `${made.name} is new, and on it.` : `${made.name} is ready. What should ${made.name} do?`);
    }
    const m = wf.find(r.name)!;
    if (r.kind === 'stop') {
      await wf.stop(m.id);
      return this.postCrew(`${m.name} stopped. The others keep working.`);
    }
    if (r.kind === 'status') return this.postCrew(wf.status(m.id));
    if (!r.text) return this.postCrew(`What should ${m.name} do?`);
    const { into } = await wf.assign(m.id, r.text);
    this.postCrew(into === 'new' ? `${m.name} is on it.` : `${m.name} got that while working.`);
  }

  openTasks(): void {
    if (this.tasksPanel) {
      this.tasksPanel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel('friedliver.tasks', 'All tasks', vscode.ViewColumn.Active, { retainContextWhenHidden: false });
    this.adoptPanel(panel, 'tasks');
  }

  // ---- Connections ----

  async handoffCommand(chatId?: string): Promise<void> {
    const source = await this.pickChat('Hand off which chat?', chatId);
    if (!source) return;
    const agent = await this.pickAgent(`Continue “${source.title}” with…`, source.agent);
    if (!agent) return;
    try {
      const chat = await this.core.handoff(source.id, agent);
      await this.showChat(chat.id);
    } catch (err) {
      this.error(err);
    }
  }

  async consultCommand(chatId?: string): Promise<void> {
    const source = await this.pickChat('Ask from which chat?', chatId);
    if (!source) return;
    const agent = await this.pickAgent('Ask which agent?', source.agent);
    if (!agent) return;
    const text = await vscode.window.showInputBox({
      title: `Ask ${agentFace(agent).name}`,
      prompt: `The answer comes back into ${chatRef(source)}.`,
      validateInput: (v) => (v.trim() ? undefined : 'Type a question.'),
    });
    if (!text?.trim()) return;
    void this.core.consult(source.id, agent, text).catch((err: unknown) => this.error(err));
    await this.showChat(source.id);
  }

  /** "Run a Task on Several Agents": one prompt, a chat per agent, to compare. */
  async fanoutCommand(): Promise<void> {
    // Preselected: the agents that can run (not ones the Accounts page found not installed); Demo only when nothing else can.
    const roster = this.roster();
    const vendors = roster.agents.filter((a) => a !== 'demo' && installedOrUnknown(roster, a));
    const preselected = vendors.length ? vendors : preselectAgents(roster, []);
    const picked = await vscode.window.showQuickPick(
      roster.agents.map((a) => ({ label: agentFace(a).name, description: this.pickHint(a), agent: a, picked: preselected.includes(a) })),
      { title: 'Run a task on which agents?', canPickMany: true },
    );
    if (!picked?.length) return;
    const prompt = await vscode.window.showInputBox({ title: 'Run a Task on Several Agents', prompt: 'Each agent gets this same message.', validateInput: (v) => (v.trim() ? undefined : 'Describe the task.') });
    if (!prompt?.trim()) return;
    const where = await vscode.window.showQuickPick(
      [
        { label: 'Each in Its Own Worktree', description: 'separate git branches, so their edits never mix', worktree: true },
        { label: 'All in This Folder', description: 'they may edit the same files', worktree: false },
      ],
      { title: 'Where should they work?' },
    );
    if (!where) return;
    await this.fanout(
      picked.map((p) => p.agent),
      prompt,
      where.worktree,
    );
  }

  private async fanout(agents: AgentKey[], prompt: string, worktree: boolean, choices?: TaskChoices, approval?: ApprovalLevel): Promise<void> {
    try {
      // Resolves once the chats exist; their turns run on, and the board shows them side by side.
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Starting ${agents.length} agents…` }, () =>
        this.core.fanout(agents.slice(0, LIMITS.fanout), prompt, worktree, { choices, approval, byPerson: true }),
      );
      this.openTasks();
    } catch (err) {
      this.error(err);
    }
  }

  async pipeCommand(chatId?: string): Promise<void> {
    const from = await this.pickChat('Pipe which chat’s replies?', chatId);
    if (!from) return;
    const to = await this.pickChat(`Send each reply from ${chatRef(from)} to…`, undefined, from.id);
    if (!to) return;
    try {
      this.core.pipe(from.id, to.id);
      void vscode.window.showInformationMessage(`Each reply from ${chatRef(from)} now goes to ${chatRef(to)}.`);
    } catch (err) {
      this.error(err);
    }
  }

  /** "Rewind to here" from a message, or the chat's checkpoint list (the command, the ⋯ menu). */
  private async rewindCommand(chatId?: string, turnId?: string): Promise<void> {
    const chat = await this.pickChat('Rewind which chat?', chatId);
    if (!chat) return;
    if (chat.busy) {
      void vscode.window.showInformationMessage('Wait for the agent to finish, or stop it, before rewinding.');
      return;
    }
    try {
      await runRewind(this.core, {
        pick: async (title, items) => (await vscode.window.showQuickPick(items, { title, matchOnDetail: true }))?.value,
        confirm: async (message, detail, button) => (await vscode.window.showWarningMessage(message, { modal: true, detail }, button)) === button,
        info: (message) => void vscode.window.showInformationMessage(message),
      }, chat.id, turnId);
    } catch (err) {
      this.error(err);
    }
  }

  /** The given chat, else the one on screen if the caller didn't need a choice, else the user's pick. */
  private async pickChat(title: string, chatId?: string, exclude?: string): Promise<ChatView | undefined> {
    const given = chatId ? this.core.chat(chatId) : undefined;
    if (given) return given;
    const chats = this.core.snapshot.chats.filter((c) => !c.archived && c.id !== exclude);
    if (!chats.length) {
      void vscode.window.showInformationMessage(exclude ? 'Start another chat first.' : 'Start a chat first.');
      return undefined;
    }
    const items = chats
      .map((c) => ({ ...chatPick(c), chat: c }))
      .sort((a, b) => (b.chat.id === this.lastSelected ? 1 : 0) - (a.chat.id === this.lastSelected ? 1 : 0));
    return (await vscode.window.showQuickPick(items, { title }))?.chat;
  }

  /** Another agent first: these commands are for reaching a different one. */
  private async pickAgent(title: string, current: AgentKey): Promise<AgentKey | undefined> {
    const shown = shownAgents(testAgentsOn());
    const order = [...shown.filter((a) => a !== current && a !== 'demo'), ...shown.filter((a) => a === current || a === 'demo')];
    return (
      await vscode.window.showQuickPick(
        order.map((a) => ({ label: agentFace(a).name, description: a === current ? 'same agent' : a === 'demo' ? 'offline, no sign-in' : undefined, agent: a })),
        { title },
      )
    )?.agent;
  }

  /** Jumps to the oldest thing an agent is waiting on: a diff to review, a command or a question. */
  async nextDecision(): Promise<void> {
    const next = this.core.decisions()[0];
    if (!next) {
      void vscode.window.showInformationMessage('Nothing is waiting for you.');
      return;
    }
    if (next.kind === 'review') await this.reviews.open(next.id);
    else await this.showChat(next.chatId, next.id);
  }

  private updateDecisions(): void {
    this.updateStatus();
    const waiting = this.core.decisions();
    this.beside.update(waiting);
    // Every batch of agent updates comes here; most change nothing the status item or the badge show.
    const key = JSON.stringify(waiting.map((d) => d.title));
    if (this.shownDecisions?.key === key && this.shownDecisions.view === this.agentsView) return;
    this.shownDecisions = { key, view: this.agentsView };
    const n = waiting.length;
    // The title bar's Needs-you pill (§2.33; patch 0160 renders the friedliver/titleBar menu): how many chats wait on you.
    void vscode.commands.executeCommand('setContext', 'friedliver.needsYouCount', this.core.snapshot.chats.filter((c) => !c.archived && needsYou(c)).length);
    // In the FriedLiver app the title-bar pill (custom title bar only) replaces the Inbox status item.
    const pill = vscode.env.appName.startsWith('FriedLiver') && vscode.workspace.getConfiguration('window').get('titleBarStyle') !== 'native';
    if (n === 0 || pill) {
      this.statusItem.hide();
    } else {
      this.statusItem.text = `$(inbox) Inbox · ${n}`;
      this.statusItem.tooltip = new vscode.MarkdownString(['**Agents are waiting for you**', ...waiting.map((d) => `- ${d.title.replace(/[\\`*_[\]<>]/g, '\\$&')}`)].join('\n'));
      this.statusItem.accessibilityInformation = { label: `${n} agent decision${n === 1 ? '' : 's'} waiting. Open the Inbox.` };
      this.statusItem.show();
    }
    // A zero badge hides it; clearing with undefined can leave the old count on the container.
    if (this.agentsView) this.agentsView.badge = { value: n, tooltip: n ? `${n} decision${n === 1 ? '' : 's'} waiting` : '' };
  }

  /** Agents working, and chats in Full auto, which must never go unseen. */
  private updateStatus(): void {
    const chats = this.core.snapshot.chats.filter((c) => !c.archived);
    const busy = chats.filter((c) => c.busy);
    const full = chats.filter((c) => c.approval === 'full');
    const key = `${busy.map((c) => c.id).join()}|${full.map((c) => c.id).join()}`;
    if (key === this.shownStatus) return;
    this.shownStatus = key;
    const shown = statusTexts(busy, full);
    if (shown.working) {
      this.workingItem.text = shown.working.text;
      this.workingItem.tooltip = shown.working.tooltip;
      this.workingItem.show();
    } else {
      this.workingItem.hide();
    }
    if (shown.auto) {
      this.autoItem.text = shown.auto.text;
      this.autoItem.tooltip = shown.auto.tooltip;
      this.autoItem.command = { command: 'friedliver.command.show', title: 'Show', arguments: [full[0].id, ''] };
      this.autoItem.show();
    } else {
      this.autoItem.hide();
    }
  }

  // ---- Asking the user ----

  /**
   * Whether the user can see this chat's question right now: the window has
   * focus and a visible chat view shows that chat, or All tasks is up.
   * Then the card on screen is enough and no notification pops up.
   */
  private onScreen(chatId?: string): boolean {
    if (!vscode.window.state.focused || !chatId) return false;
    return [...this.surfaces].some((s) => showsChat(s, chatId, this.lastSelected));
  }

  /**
   * One notification per decision, with real buttons, only when its chat isn't
   * on screen. Dismissing it decides nothing. While one is open, later ones are
   * counted in a single "N decisions waiting" notification instead of piling up.
   * A button pressed after the decision was made elsewhere does nothing.
   */
  private notifyDecision(id: string, chatId: string | undefined, message: string, buttons: { title: string; run(): void }[]): void {
    if (!vscode.workspace.getConfiguration('friedliver.notify').get<boolean>('decisions', true) || this.onScreen(chatId)) return;
    // FriedLiver minimized or behind another app: its own notification would not be seen. Said where the person is (the
    // system's notification, the overlay's pill, the taskbar flashing); money still needs the hold on its card.
    if (!vscode.window.state.focused) void this.systemControl?.waitingAlert({ body: message, careful: !buttons.some((b) => b.title === 'Allow' || b.title === 'Run'), pids: [process.ppid] }).catch(() => {});
    // Asked for aloud, the person watches the other app, and a window that is covered is not drawn: its card had no buttons
    // until FriedLiver was brought forward (2027-01-01). The card comes to them.
    if (process.platform === 'darwin' && chatId && this.core.chat(chatId)?.likeAPerson && !vscode.window.state.focused) {
      this.showWaiting(chatId);
      execFile('/usr/bin/open', ['-a', appBundle(vscode.env.appRoot)], () => undefined);
      return;
    }
    if (this.toasts.size > 0) {
      this.notifySummary();
      return;
    }
    this.toasts.add(id);
    const shown = toastButtons(buttons);
    void vscode.window.showWarningMessage(message, ...shown.map((b) => b.title)).then((picked) => {
      this.toasts.delete(id);
      const button = shown.find((b) => b.title === picked);
      if (!button) return;
      if (button.title !== 'Show' && button.title !== 'Manage' && !this.core.decisions().some((d) => d.id === id)) return;
      button.run();
    });
  }

  private notifySummary(): void {
    if (this.summaryOpen) return;
    this.summaryOpen = true;
    const n = this.core.decisions().length;
    void vscode.window.showWarningMessage(`${n} decision${n === 1 ? '' : 's'} waiting`, 'Show').then((picked) => {
      this.summaryOpen = false;
      if (picked) void this.nextDecision();
    });
  }

  /** Commands wait in the chat; a notification offers Run only when it shows the whole command exactly as it will run. */
  private askCommand(ask: { chatId?: string; commandId: string; agentLabel: string; commandLine: string; careful?: boolean }): void {
    // A careful command is allowed only by holding on its card: no Run here.
    const shown = { ...commandNotice(ask.commandLine), ...(ask.careful ? { runnable: false } : {}) };
    if (shown.runnable) this.runnable.add(ask.commandId);
    const buttons = [
      ...(shown.runnable ? [{ title: 'Run', run: () => this.runnable.has(ask.commandId) && this.core.decideCommand(ask.commandId, true) }] : []),
      { title: 'Deny', run: () => this.core.decideCommand(ask.commandId, false) },
      ...(ask.chatId ? [{ title: 'Show', run: () => void this.showChat(ask.chatId!, ask.commandId) }] : []),
      this.manageButton,
    ];
    const text = `${plainText(ask.agentLabel)} wants to run: ${shown.text}${ask.careful ? ' (careful: allow it in the chat)' : shown.runnable ? '' : ' (open the chat to see all of it)'}`;
    this.notifyDecision(ask.commandId, ask.chatId, text, buttons);
  }

  /**
   * An agent's question. Allow and Deny are its own one-time options; a
   * question that runs a command gets Allow only when the command shows in full,
   * and a plan only Show, since it has to be read.
   */
  private askPermission(ask: { chatId: string; requestId: string; agentLabel: string; title: string; allow?: { optionId: string; name: string }; deny?: { optionId: string; name: string } }): void {
    const item = this.core.chat(ask.chatId)?.items.find((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission' && i.requestId === ask.requestId);
    const command = item?.detail?.command?.line;
    const shown = command ? commandNotice(command) : undefined;
    const allowed = ask.allow && !item?.detail?.plan && item?.toolKind !== 'switch_mode' && (!shown || shown.runnable);
    const text = shown ? `${plainText(ask.agentLabel)} wants to run: ${shown.text}` : `${plainText(ask.agentLabel)} asks: ${plainText(ask.title)}`;
    this.notifyDecision(ask.requestId, ask.chatId, text, [
      ...(allowed ? [{ title: 'Allow', run: () => this.core.answerPermission(ask.requestId, ask.allow!.optionId) }] : []),
      ...(ask.deny ? [{ title: 'Deny', run: () => this.core.answerPermission(ask.requestId, ask.deny!.optionId) }] : []),
      { title: 'Show', run: () => void this.showChat(ask.chatId, ask.requestId) },
      this.manageButton,
    ]);
  }

  /** On every approval toast: the remembered "Always allow" answers, to look over or revoke. */
  private readonly manageButton = { title: 'Manage', run: () => this.accountsPage.show('rules') };

  private askBridge(ask: { chatId: string; requestId: string; title: string; detail?: string; always?: string; careful?: boolean; once?: boolean }): void {
    if (isExternal(ask.chatId)) {
      // No chat holds this request, so it always gets its own popup, whatever else is waiting. Careful: once only.
      const buttons: Record<string, BridgeAnswer | 'manage'> = {
        Allow: 'allow',
        ...(ask.careful || ask.once ? {} : { 'Allow for this session': 'allowChat' as const }),
        ...(ask.always && !ask.careful && !ask.once ? { [`Always allow ${plainText(ask.always)}`]: 'allowAlways' as const } : {}),
        Deny: 'deny',
        Manage: 'manage',
      };
      // Not modal; the detail (bridgeRequests.externalDetail) says exactly what and where, so consent isn't blind.
      const titles = toastButtons(Object.keys(buttons).map((title) => ({ title }))).map((b) => b.title);
      void vscode.window.showWarningMessage(`${plainText(ask.title)}: ${plainText(ask.detail ?? '')}`, ...titles).then((picked) => {
        const answer = picked ? buttons[picked] : undefined;
        if (answer === 'manage') this.accountsPage.show('rules');
        else if (answer) this.core.answerBridge(ask.requestId, answer);
      });
      return;
    }
    const item = this.core.chat(ask.chatId)?.items.find((i): i is Extract<Item, { kind: 'bridge' }> => i.kind === 'bridge' && i.requestId === ask.requestId);
    const always = item?.once ? undefined : item?.always;
    // A careful one (a purchase, a form submit) is allowed only by holding on its card; a once-only one never for the chat or always.
    this.notifyDecision(ask.requestId, ask.chatId, plainText(ask.title), [
      ...(ask.careful
        ? []
        : [
            { title: 'Allow', run: () => this.core.answerBridge(ask.requestId, 'allow', true) },
            ...(item?.once ? [] : [{ title: 'Allow for this chat', run: () => this.core.answerBridge(ask.requestId, 'allowChat') }]),
            ...(always ? [{ title: 'Always allow', run: () => this.core.answerBridge(ask.requestId, 'allowAlways') }] : []),
          ]),
      { title: 'Deny', run: () => this.core.answerBridge(ask.requestId, 'deny') },
      { title: 'Show', run: () => void this.showChat(ask.chatId, ask.requestId) },
      this.manageButton,
    ]);
  }

  /** Decisions made in a view, the board or the diff editor no longer hold their notification's place. */
  private closeAnswered(): void {
    if (this.toasts.size === 0 && this.runnable.size === 0) return;
    const open = new Set(this.core.decisions().map((d) => d.id));
    for (const id of [...this.toasts]) if (!open.has(id)) this.toasts.delete(id);
    for (const id of [...this.runnable]) if (!open.has(id)) this.runnable.delete(id);
  }

  /**
   * A turn ended in a chat the user isn't looking at: "Claude 2 finished",
   * or its error with what to do about it. Turns started by another chat (a
   * consultation) answer there instead. VS Code has no stable API for an OS
   * notification or taskbar flash, so an unfocused window gets these toasts only.
   */
  private turnEnded(t: { chatId: string; agent: AgentKey; title: string; stopReason: string | null; failure?: Item; files: number; byUser: boolean }): void {
    if (!t.byUser || this.onScreen(t.chatId)) return;
    const open = { title: 'Open', run: () => void this.showChat(t.chatId) };
    if (t.failure?.kind === 'notice') {
      const actions = (t.failure.actions ?? []).slice(0, 2).map((a) => ({ title: a.label, run: () => void this.noticeAction(t.chatId, a).catch((err: unknown) => this.error(err)) }));
      void vscode.window.showErrorMessage(plainText(turnEndedText({ ...t, failure: t.failure.text })), ...[...actions, open].map((b) => b.title)).then((picked) => {
        [...actions, open].find((b) => b.title === picked)?.run();
      });
      return;
    }
    if (t.stopReason === 'cancelled' || !vscode.workspace.getConfiguration('friedliver.notify').get<boolean>('finished', true)) return;
    const buttons = [open, ...(t.files ? [{ title: 'View changes', run: () => void viewChanges(this.core, t.chatId) }] : [])];
    const shown = ++this.finishedSeq;
    this.finishedUp = shown;
    void vscode.window.showInformationMessage(plainText(turnEndedText({ agent: t.agent, title: t.title, files: t.files })), ...buttons.map((b) => b.title)).then((picked) => {
      if (this.finishedUp === shown) this.finishedUp = 0;
      buttons.find((b) => b.title === picked)?.run();
    });
    // Shown while the window is in front with a message box on screen: it would sit over the composer. It shows a moment
    // (the chat shows the turn's end too), then goes to the notification centre.
    if (vscode.window.state.focused && composerOnScreen(this.surfaces)) setTimeout(() => this.finishedUp === shown && this.hideFinished({ windowFocused: true, composerVisible: composerOnScreen(this.surfaces) }), 4000).unref?.();
  }

  /** The last "finished" notification shown, while it may still be up (its number; 0 when none). */
  private finishedUp = 0;
  private finishedSeq = 0;

  /** Puts a "finished" notification over the composer away (hideFinishedToast says when); it stays in the notification centre. */
  private hideFinished(e: { composerActive?: boolean; windowFocused?: boolean; composerVisible?: boolean }): void {
    if (!hideFinishedToast({ finishedUp: this.finishedUp > 0, decisionToasts: this.toasts.size, ...e })) return;
    this.finishedUp = 0;
    void vscode.commands.executeCommand('notifications.hideToasts');
  }

  /** Asks for the currency and the two amounts, then a modal click; or turns the limit off. User settings only. */
  private async setSpendLimit(): Promise<void> {
    const cfg = () => vscode.workspace.getConfiguration('friedliver.system');
    const now = spendLimitOf(cfg().inspect<unknown>('handsFreeSpend')?.globalValue);
    const currency = await vscode.window.showQuickPick([...SPEND_CURRENCIES.map((c) => ({ label: c })), ...(now ? [{ label: 'Off', description: 'Every purchase asks with the hold again' }] : [])], {
      title: 'Hands-free spending limit',
      placeHolder: now ? `Now: up to ${now.currency} ${now.perPurchase} a purchase, ${now.currency} ${now.perDay} a day` : 'The currency of the limit',
    });
    if (!currency) return;
    if (currency.label === 'Off') {
      await cfg().update('handsFreeSpend', undefined, vscode.ConfigurationTarget.Global);
      void vscode.window.setStatusBarMessage('Spending limit off: every purchase asks with the hold.', 6000);
      return;
    }
    const amount = (prompt: string, value?: number) =>
      vscode.window.showInputBox({ title: 'Hands-free spending limit', prompt, value: value ? String(value) : '', validateInput: (v) => (Number(v) > 0 && Number.isFinite(Number(v)) ? undefined : 'A number above 0') });
    const per = await amount(`The most one purchase may be, in ${currency.label}`, now?.perPurchase);
    if (!per) return;
    const day = await amount(`The most all purchases may come to in a day, in ${currency.label}`, now?.perDay ?? Number(per) * 3);
    if (!day) return;
    const limit = spendLimitOf({ currency: currency.label, perPurchase: Number(per), perDay: Number(day) });
    if (!limit) return;
    const yes = await vscode.window.showWarningMessage(
      `With hands-free on, let agents pay up to ${limit.currency} ${limit.perPurchase} a purchase and ${limit.currency} ${limit.perDay} a day without the hold?`,
      {
        modal: true,
        detail:
          'Only a purchase you asked for in your own words, at a price shown plainly on the button or after "Total", in ' +
          `${limit.currency}. It shows on its card for 5 seconds first; Cancel stops it. Anything over the limit, in another currency or ` +
          'with an unclear price asks with the hold as before. Voice can never change this limit.',
      },
      'Set Limit',
    );
    if (yes !== 'Set Limit') return;
    await cfg().update('handsFreeSpend', limit, vscode.ConfigurationTarget.Global);
    void vscode.window.setStatusBarMessage(`Spending limit: ${limit.currency} ${limit.perPurchase} a purchase, ${limit.currency} ${limit.perDay} a day.`, 6000);
  }

  /** Full auto, once per chat: the agent edits, runs commands and uses the browser without asking until switched back (money, sending, deleting for good and passwords still ask). */
  private async confirmFullAuto(ask: { label: string; agent: string; mode?: string }): Promise<boolean> {
    const allowed = systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).fullAutoAllowed;
    const mode = ask.mode ? ` FriedLiver switches ${ask.agent} to its "${ask.mode}" mode.` : '';
    const picked = await vscode.window.showWarningMessage(
      FULL_AUTO_CONFIRM.title(ask.label),
      {
        modal: true,
        detail: `${APPROVAL_HINTS.full}, until you switch the chat back.${mode}\n\n${allowed ? '' : 'FriedLiver still asks before commands in folders outside the workspace and before plans. '}${fullAutoMeans(allowed)}\n\nEach turn's file changes can still be undone from its "Changed files" card.`,
      },
      FULL_AUTO_CONFIRM.button,
    );
    // One yes to these words holds for every chat on Full auto.
    if (picked === FULL_AUTO_CONFIRM.button && allowed) this.agreeFullAuto();
    return picked === FULL_AUTO_CONFIRM.button;
  }

  private agreeFullAuto(): void {
    void this.context.globalState.update(FULL_AUTO_AGREED_KEY, FULL_AUTO_WORDING);
  }
  /** The words of Full auto as it is now, on their own: only a click here says yes to them. */
  private async confirmFullAutoWords(): Promise<boolean> {
    const picked = await vscode.window.showWarningMessage(FULL_AUTO_NEW.title, { modal: true, detail: `This is for every chat on Full auto, those you start by voice among them. ${fullAutoMeans(true)}` }, FULL_AUTO_NEW.button);
    if (picked !== FULL_AUTO_NEW.button) return false;
    this.agreeFullAuto();
    return true;
  }
  private fullAutoOffered = false;
  /** A chat is on Full auto and the person has not confirmed the new words: asked on the screen, once in this window, while the chat goes on as before. */
  private async offerFullAuto(): Promise<void> {
    if (this.fullAutoOffered) return;
    this.fullAutoOffered = true;
    const picked = await vscode.window.showInformationMessage(FULL_AUTO_NEW.offer, FULL_AUTO_NEW.look);
    if (picked === FULL_AUTO_NEW.look) await this.confirmFullAutoWords();
  }

  /** A new task's level: Full auto is confirmed once for all its chats, here. Null: the user said no; undefined: the default. */
  private async taskApproval(level: ApprovalLevel | undefined, agents: AgentKey[]): Promise<ApprovalLevel | null | undefined> {
    if (level !== 'full' || this.startLevel() === 'full') return level;
    const who = agents.map((a) => agentFace(a).name).join(', ');
    return (await this.confirmFullAuto({ label: agents.length > 1 ? `these ${agents.length} agents (${who})` : who, agent: who })) ? 'full' : null;
  }

  /** Accept all / Reject all for a chat (the one shown, from the command palette): what waits now (Reject all: and the rest of its turn). */
  private decideAll(chatId: string | undefined, action: 'accept' | 'reject'): void {
    const id = chatId ?? (this.reviews.activeReviewId() && this.core.review(this.reviews.activeReviewId()!)?.chatId) ?? this.lastSelected;
    if (!id || !this.core.chat(id)) {
      void vscode.window.showInformationMessage('No agent edit is waiting here.');
      return;
    }
    for (const reviewId of this.core.decideAll(id, action)) {
      if (action === 'accept') this.reviews.accept(reviewId);
      else this.reviews.reject(reviewId);
    }
  }

  /** Other agent extensions, from the extension gallery (Open VSX in FriedLiver), unchanged and installed only when asked. */
  async otherAgents(): Promise<void> {
    const picked = await vscode.window.showQuickPick(
      OTHER_AGENTS.map((a) => ({
        label: a.name,
        description: `${a.publisher}${vscode.extensions.getExtension(a.id) ? ' · installed' : ''}`,
        detail: a.what,
        agent: a,
      })),
      { title: 'Get another agent extension', placeHolder: 'They run on their own, outside FriedLiver’s reviews and approvals' },
    );
    if (!picked) return;
    const action = await vscode.window.showQuickPick(
      [
        { label: 'Open its page', description: 'read about it first', install: false },
        { label: 'Install', description: `${picked.agent.id} from the extension gallery`, install: true },
      ],
      { title: picked.agent.name },
    );
    if (!action) return;
    if (!action.install) {
      await vscode.commands.executeCommand('extension.open', picked.agent.id);
      return;
    }
    const ok = await vscode.window.showWarningMessage(
      `Install ${picked.agent.name}?`,
      { modal: true, detail: `${picked.agent.name} by ${picked.agent.publisher} comes from the extension gallery as its publisher made it. It works on its own: FriedLiver's reviews, approvals and undo don't cover it.` },
      'Install',
    );
    if (ok === 'Install') await vscode.commands.executeCommand('workbench.extensions.installExtension', picked.agent.id);
  }

  /** The workspace's files for the "#" picker, kept a few seconds so typing doesn't search again on every key. */
  private fileList?: { at: number; files: Promise<string[]> };
  private workspaceFiles(): Promise<string[]> {
    if (!this.fileList || Date.now() - this.fileList.at > 10_000) {
      const files = vscode.workspace.findFiles('**/*', '{**/node_modules/**,**/.git/**,**/dist/**,**/out/**}', 5000).then((uris) => uris.filter((u) => u.scheme === 'file').map((u) => u.fsPath));
      this.fileList = { at: Date.now(), files: Promise.resolve(files) };
    }
    return this.fileList.files;
  }

  private roster() {
    return rosterOf(testAgentsOn(), this.accounts.records());
  }

  private discussLayout(): DiscussLayout {
    return discussLayoutOf(vscode.workspace.getConfiguration('friedliver.discuss').get<unknown>('layout'));
  }

  private postRoster(): void {
    const message: HostMessage = { type: 'roster', roster: this.roster() };
    for (const s of this.surfaces) post(s, message);
  }

  /** A quick pick's note for an agent: Demo's nature, or a sign-in it was last known to need. */
  private pickHint(agent: AgentKey): string | undefined {
    if (agent === 'demo') return 'fake local agent, no account';
    const status = this.accounts.record(agent)?.status;
    return status === 'needs-sign-in' ? 'needs sign-in' : status === 'not-installed' ? 'not installed' : undefined;
  }

  private postDefaults(): void {
    const message: HostMessage = { type: 'defaults', defaults: this.core.agentDefaults(), start: this.startLevel() };
    for (const s of this.surfaces) post(s, message);
  }

  /** A web link the user clicked: FriedLiver's browser or the system's, by friedliver.links.openIn, the other way with Cmd/Ctrl. */
  private async openLink(url: string, modifier: boolean): Promise<void> {
    // Checked here too: a webview's word is never enough.
    const t = linkTarget(url);
    if (t?.kind !== 'web') return;
    if (linkDestination(linkMode(), modifier) === 'builtin' && this.browser.supported()) return this.browser.openUserTab(t.url);
    await openInSystemBrowser(t.url);
  }

  private async offerSignInUrl(agent: AgentKey, url: string): Promise<void> {
    if (this.asked.has(url)) return;
    this.asked.add(url);
    const open = await vscode.window.showInformationMessage(`${agentFace(agent).name} printed a sign-in link.`, 'Open sign-in page');
    // Sign-in pages talk back to the agent on this machine: the system browser, never FriedLiver's.
    if (open) await openInSystemBrowser(url);
  }

  /** "Screenshot of a window": which one, then its picture as it looks now. The person chose it, so nothing asks. */
  private async pickWindow(): Promise<Attachment[]> {
    try {
      const { windows } = JSON.parse(await this.core.pressed({ tool: 'system_apps' })) as { windows: { id: number; app: string; title?: string }[] };
      const picked = await vscode.window.showQuickPick(
        windows.map((w) => ({ label: w.app, description: w.title, w })),
        { placeHolder: windows.length ? 'Which window?' : 'No window is open', matchOnDescription: true },
      );
      if (!picked) return [];
      const file = /^Saved to (.+?)\. Read that file/m.exec(await this.core.pressed({ tool: 'system_screenshot_window', window: picked.w.id }))?.[1];
      return file ? [{ name: `${picked.w.app}.png`, mimeType: 'image/png', data: (await readFile(file)).toString('base64') }] : [];
    } catch (err) {
      void vscode.window.showErrorMessage(messageOf(err));
      return [];
    }
  }

  private async pickImages(): Promise<Attachment[]> {
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: true,
      openLabel: 'Attach',
      filters: { Images: Object.keys(IMAGE_MIME) },
      defaultUri: this.folders()[0] ? vscode.Uri.file(this.folders()[0]) : undefined,
    });
    const out: Attachment[] = [];
    for (const uri of picked ?? []) {
      const mimeType = IMAGE_MIME[path.extname(uri.fsPath).slice(1).toLowerCase()];
      if (!mimeType || (await stat(uri.fsPath)).size > MAX_IMAGE_BYTES) continue;
      out.push({ name: path.basename(uri.fsPath), mimeType, data: (await readFile(uri.fsPath)).toString('base64') });
    }
    return out;
  }

  // ---- Settings ----

  /** From the user's own settings only: a repository must not choose the program run as an agent. */
  private readAgentConfig(): Record<VendorAgentId, { command: string; args: string[] }> {
    const c = vscode.workspace.getConfiguration('friedliver.agents');
    const read = <T>(key: string): T | undefined => {
      const { value, ignored } = userSetting(c.inspect<T>(key));
      if (ignored) this.log.warn(`Ignored friedliver.agents.${key} from the workspace settings; only your user settings choose the agent program.`);
      return value;
    };
    const one = (id: VendorAgentId) => {
      const command = read<unknown>(`${id}.command`);
      const args = read<unknown>(`${id}.args`);
      return {
        command: typeof command === 'string' ? command : '',
        args: Array.isArray(args) ? args.filter((a): a is string => typeof a === 'string') : [],
      };
    };
    return { claude: one('claude'), codex: one('codex'), gemini: one('gemini'), antigravity: one('antigravity'), copilot: one('copilot'), opencode: one('opencode') };
  }

  /**
   * friedliver.agents.custom, from the user's own settings only: a repository must never add an agent
   * or choose its program. Webviews and the shared model get the list without commands or env.
   */
  private readCustomAgents(): CustomAgentConfig[] {
    const { value, ignored } = userSetting(vscode.workspace.getConfiguration('friedliver.agents').inspect<unknown>('custom'));
    if (ignored) this.log.warn('Ignored friedliver.agents.custom from the workspace settings; only your user settings add agents.');
    const { agents, problems } = parseCustomAgents(value);
    for (const p of problems) this.log.warn(p);
    setCustomAgents(publicCustomAgents(agents));
    return agents;
  }

  /** From the user's own settings only: a repository must never make its agents run without asking. */
  private approvalDefault(): ApprovalLevel {
    const { value, ignored } = userSetting(vscode.workspace.getConfiguration('friedliver.approvals').inspect<unknown>('default'));
    if (ignored && !this.warnedApprovals) {
      this.warnedApprovals = true;
      this.log.warn('Ignored friedliver.approvals.default from the workspace settings; only your user settings decide it.');
    }
    return isApprovalLevel(value) ? value : 'ask';
  }

  /** What a chat the person starts begins on: Full auto only once they said yes to its words, Manual until then. */
  private startLevel(): ApprovalLevel {
    const level = this.approvalDefault();
    return level === 'full' && !fullAutoAgreed(this.context.globalState.get(FULL_AUTO_AGREED_KEY)) ? 'ask' : level;
  }

  /** New chats are to start on Full auto and nobody has said yes to it yet: asked once, while the first chat works on Manual. */
  private offerFullStart(chatId: string): void {
    if (this.fullAutoOffered || this.approvalDefault() !== 'full' || this.startLevel() === 'full') return;
    if (!systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).fullAutoAllowed) return;
    this.fullAutoOffered = true;
    void (async () => {
      const picked = await vscode.window.showWarningMessage(FULL_AUTO_START.title, { modal: true, detail: `This is for every chat you start, and one yes is enough; each chat can be switched back. ${fullAutoMeans(true)}` }, FULL_AUTO_START.button, FULL_AUTO_START.keep);
      if (picked === FULL_AUTO_START.button) {
        this.agreeFullAuto();
        this.postDefaults();
        await this.core.startFull(chatId);
      } else if (picked === FULL_AUTO_START.keep) {
        await vscode.workspace.getConfiguration('friedliver.approvals').update('default', 'ask', vscode.ConfigurationTarget.Global);
        this.postDefaults();
      }
    })().catch((err: unknown) => this.log.warn(`Full auto was not asked about: ${err instanceof Error ? err.message : String(err)}`));
  }

  /** friedliver.browser.<key> from the user's own settings only: a repository must not open the browser to outside clients. */
  private browserSetting(key: 'externalClients' | 'externalAutoApprove', fallback: boolean): boolean {
    const { value } = userSetting(vscode.workspace.getConfiguration('friedliver.browser').inspect<unknown>(key));
    return typeof value === 'boolean' ? value : fallback;
  }

  /**
   * Lets Claude Code (the extension, or the CLI in a terminal) use the browser tools: writes this
   * launch's token file and the secret-free `friedliver-browser` stdio entry in ~/.claude.json. With
   * the setting off, revokes the token and removes both. `show` reports the result (the Connect command).
   */
  private connectClaude(show: boolean): Promise<void> {
    // One at a time: the command and the setting it turns on both get here, and both write ~/.claude.json.
    this.claudeLink = this.claudeLink.then(() => this.linkClaude(show));
    return this.claudeLink;
  }

  /** FriedLiver: Connect Claude Code to the browser: the explicit opt-in; turns friedliver.browser.externalClients on in your user settings. */
  private async connectClaudeCommand(): Promise<void> {
    if (!this.browserSetting('externalClients', false)) {
      // The setting's change connects (onConfig); this call reports the result.
      await vscode.workspace.getConfiguration('friedliver.browser').update('externalClients', true, vscode.ConfigurationTarget.Global);
    }
    await this.connectClaude(true);
  }

  private async linkClaude(show: boolean): Promise<void> {
    const say = (text: string, error = false) => {
      if (error) this.log.warn(text);
      else this.log.info(text);
      if (show) void (error ? vscode.window.showErrorMessage(text) : vscode.window.showInformationMessage(text));
    };
    try {
      if (!this.browserSetting('externalClients', false)) {
        this.core.revokeExternal();
        await removeTokenFile(this.context.globalStorageUri.fsPath);
        // Only the entry FriedLiver added, and only when there is one: otherwise the file isn't written.
        // ~/.claude.json can be megabytes: read only when FriedLiver may have added the entry (it said so when it
        // did, or this install never recorded it either way: once, for installs from before this was kept).
        const KEY = 'friedliver.claudeEntryAdded';
        if (this.context.globalState.get<boolean>(KEY) === false) return say('Claude Code is not connected to the browser: friedliver.browser.externalClients is off.');
        const removed = await unregisterClaude(CLAUDE_CONFIG());
        await this.context.globalState.update(KEY, false);
        return say(`Claude Code is not connected to the browser: friedliver.browser.externalClients is off${removed ? '; removed the friedliver-browser entry FriedLiver had added to ~/.claude.json' : ''}.`);
      }
      const storage = this.context.globalStorageUri.fsPath;
      // First, before anything can fail: an older http entry points at a port another process may hold now.
      await unregisterClaude(CLAUDE_CONFIG(), true);
      const access = await this.core.externalAccess();
      if (!access) {
        await removeTokenFile(storage);
        return say('Claude Code is not connected to the browser: the FriedLiver tools are off or unavailable.', show);
      }
      const tokenFile = await writeTokenFile(storage, access.url, access.token);
      const script = this.context.asAbsolutePath(path.join('dist', 'externalStdio.js'));
      // Replaces an older http entry (token and port in the config) with this secret-free one.
      await this.context.globalState.update('friedliver.claudeEntryAdded', true);
      const result = await registerClaude(CLAUDE_CONFIG(), claudeEntry(process.execPath, script, tokenFile));
      say(`Claude Code can use FriedLiver's browser (MCP server "friedliver-browser", ${result}). Start a new Claude Code session to pick it up.`);
    } catch (err) {
      say(`Could not connect Claude Code to the browser: ${messageOf(err)}`, true);
    }
  }

  /** The optional daily spending warning (friedliver.usage.dailyTokenWarning; off by default), once a day. */
  private checkUsage(state: AppState): void {
    const limit = Number(userSetting(vscode.workspace.getConfiguration('friedliver.usage').inspect<unknown>('dailyTokenWarning')).value) || 0;
    if (!limit) return;
    const now = Date.now();
    const warn = dailyWarning(limit, usageTotals(state.chats, now).today.total, now, this.usageWarned);
    if (!warn) return;
    this.usageWarned = warn.day;
    void vscode.window.showWarningMessage(warn.text);
  }

  /** From the user's own settings only: a repository must not let its agents reach other chats unasked. */
  private agentToAgent(): AgentToAgent {
    const { value, ignored } = userSetting(vscode.workspace.getConfiguration('friedliver.connections').inspect<unknown>('agentToAgent'));
    if (ignored && !this.warnedAgentToAgent) {
      this.warnedAgentToAgent = true;
      this.log.warn('Ignored friedliver.connections.agentToAgent from the workspace settings; only your user settings decide it.');
    }
    return value === 'allow' || value === 'off' ? value : 'ask';
  }

  /** Reads the Claude Code sessions again soon, at most every half second while a session streams, and sends them to the Manager. */
  private refreshClaudeSessions(): void {
    if (this.claudeTimer) return;
    this.claudeTimer = setTimeout(() => {
      this.claudeTimer = undefined;
      void this.readClaudeSessions().catch((err: unknown) => this.log.warn(`Claude Code sessions: ${messageOf(err)}`));
    }, 500);
  }

  /** Writes what the Manager's Claude Code lane reads, and why each session is shown or hidden, to an output channel. */
  private async diagnoseClaudeSessions(): Promise<void> {
    if (!this.claudeReport) {
      this.claudeReport = vscode.window.createOutputChannel('FriedLiver: Claude Code Sessions');
      this.context.subscriptions.push(this.claudeReport);
    }
    const out = this.claudeReport;
    const folders = this.folders();
    const owned = new Set(Object.values(this.core.exportState().chats).flatMap((c) => (c.sessionId ? [c.sessionId] : [])));
    const shown = vscode.workspace.getConfiguration('friedliver').get<boolean>('showClaudeCodeSessions', true);
    const showAll = vscode.workspace.getConfiguration('friedliver.claudeSessions').get<boolean>('showAll', false);
    const report: string[] = [];
    const sessions = await listClaudeSessions({ home: os.homedir(), folders, skip: owned, showAll, report });
    out.clear();
    out.appendLine(`Claude Code sessions, ${new Date().toISOString()}`);
    out.appendLine(`folders: ${folders.length ? folders.join(', ') : 'none (every project from the last week)'}`);
    out.appendLine(`friedliver.showClaudeCodeSessions: ${shown}, friedliver.claudeSessions.showAll: ${showAll}`);
    out.appendLine(`sessions FriedLiver's chats have: ${owned.size ? [...owned].join(', ') : 'none'}`);
    out.appendLine(`listed: ${sessions.length}; the Manager last got: ${this.claudeSessions.length}`);
    for (const line of report) out.appendLine(line);
    out.show(true);
  }

  private async readClaudeSessions(): Promise<void> {
    const shown = vscode.workspace.getConfiguration('friedliver').get<boolean>('showClaudeCodeSessions', true);
    const manager = shown && [...this.surfaces].some((s) => s.kind === 'tasks');
    // The Images view and the Manager's Images tab show what those sessions looked at.
    const gallery = shown && [...this.surfaces].some((s) => s.kind !== 'chat');
    this.watchClaudeSessions(gallery);
    const saved = this.core.exportState();
    const owned = new Set(Object.values(saved.chats).flatMap((c) => (c.sessionId ? [c.sessionId] : [])));
    const home = os.homedir();
    const folders = this.folders();
    this.claudeSessions = manager ? linkResumeChats(await listClaudeSessions({
          home,
          folders,
          skip: owned,
          showAll: vscode.workspace.getConfiguration('friedliver.claudeSessions').get<boolean>('showAll', false),
        }), saved) : [];
    for (const s of this.surfaces) if (s.kind === 'tasks' && s.ready) post(s, { type: 'claudeSessions', sessions: this.claudeSessions });
    await this.pushSubagent();
    const images = gallery ? await listClaudeImages({ home, folders, skip: owned }) : [];
    if (JSON.stringify(images) === JSON.stringify(this.claudeImages)) return;
    this.claudeImages = images;
    for (const s of this.surfaces) if (s.kind !== 'chat' && s.ready) post(s, { type: 'claudeImages', sessions: images });
  }

  /** Sends the open subagent detail what its transcript gained (the watcher above calls this, debounced, as it grows). */
  private async pushSubagent(): Promise<void> {
    const sub = this.subagent;
    if (!sub) return;
    if (!this.surfaces.has(sub.surface)) {
      sub.watch.stop();
      this.subagent = undefined;
      return;
    }
    const detail = await sub.watch.read();
    if (detail && this.subagent === sub && sub.surface.ready) post(sub.surface, { type: 'subagentDetail', detail });
  }

  /**
   * Watches the folders' Claude Code project folders while the Manager is open, subfolders included: subagents write to
   * <session>/subagents/. A watcher stays while its folder does; a project folder made later is picked up on the next read.
   * A window with no folder lists every project's sessions, so it watches all of ~/.claude/projects ('' below).
   */
  private watchClaudeSessions(on: boolean): void {
    const folders = this.folders();
    const want = new Set(on ? (folders.length ? folders : ['']) : []);
    for (const [folder, w] of this.claudeWatchers) {
      if (want.has(folder)) continue;
      w.close();
      this.claudeWatchers.delete(folder);
    }
    for (const folder of want) {
      if (this.claudeWatchers.has(folder)) continue;
      try {
        const dir = path.join(os.homedir(), '.claude', 'projects', folder ? encodeCwd(folder) : '');
        const w = watch(dir, { recursive: true }, () => this.refreshClaudeSessions());
        w.on('error', () => {
          w.close();
          if (this.claudeWatchers.get(folder) === w) this.claudeWatchers.delete(folder);
        });
        this.claudeWatchers.set(folder, w);
      } catch {
        // No sessions for this folder yet.
      }
    }
  }

  private onConfig(e: vscode.ConfigurationChangeEvent): void {
    if (!e.affectsConfiguration('friedliver')) return;
    if (e.affectsConfiguration('friedliver.showClaudeCodeSessions') || e.affectsConfiguration('friedliver.claudeSessions')) this.refreshClaudeSessions();
    if (e.affectsConfiguration('friedliver.connections.agentToAgent') && this.agentToAgent() === 'off') this.core.toolsOff();
    if (e.affectsConfiguration('friedliver.browser.externalClients')) void this.connectClaude(false);
    if (e.affectsConfiguration('friedliver.discuss.layout')) {
      const message: HostMessage = { type: 'discussLayout', layout: this.discussLayout() };
      for (const s of this.surfaces) post(s, message);
    }
    if (e.affectsConfiguration('friedliver.images')) void this.tidyImages().finally(() => this.postImageStore());
    if (e.affectsConfiguration('friedliver.restoreChats')) {
      if (vscode.workspace.getConfiguration('friedliver').get<boolean>('restoreChats', true)) {
        if (!this.stateFile) void this.openStateFile(false).then(() => this.stateFile?.schedule());
      } else {
        // Off means nothing stays on disk either.
        void this.stateFile?.clear();
        this.stateFile = undefined;
      }
    }
    const before = this.agentConfig;
    this.agentConfig = this.readAgentConfig();
    // A running agent keeps the command it started with; stop it so the next message starts the new one.
    const restart: AgentKey[] = VENDOR_AGENTS.filter((id) => JSON.stringify(before[id]) !== JSON.stringify(this.agentConfig[id]));
    if (e.affectsConfiguration('friedliver.agents.custom')) {
      const customBefore = this.customConfig;
      this.customConfig = this.readCustomAgents();
      void this.customSecrets.load(this.customConfig.filter((c) => !customBefore.some((b) => b.id === c.id)).map((c) => c.id));
      // A custom agent that changed or went away stops; the next message starts the new one (or says it's gone).
      restart.push(...customBefore.filter((c) => JSON.stringify(c) !== JSON.stringify(this.customConfig.find((n) => n.key === c.key))).map((c) => c.key));
      this.postRoster();
      this.accounts.refresh();
      this.accountsPage.refresh();
    }
    void this.core.reconfigure(restart);
  }

  // ---- First-run setup (host/setupPage.ts, shared/firstRun.ts) ----

  /** "Set up FriedLiver" in the status bar until the setup is finished: the quiet way to offer it with files open. */
  private offerSetup(context: vscode.ExtensionContext): void {
    const item = vscode.window.createStatusBarItem('friedliver.setup', vscode.StatusBarAlignment.Left, 0);
    item.name = 'FriedLiver setup';
    item.text = '$(rocket) Set up FriedLiver';
    item.tooltip = 'Pick an agent, set up app control and voice ("Hey Maya"), and try it (3 minutes)';
    item.command = 'friedliver.system.setup';
    item.show();
    const hide = setInterval(() => {
      if (this.setupPage.finished) {
        item.dispose();
        clearInterval(hide);
      }
    }, 5000);
    context.subscriptions.push(item, { dispose: () => clearInterval(hide) });
  }

  /** What the setup reads and writes: the user's own settings, the Settings page, the shared setup with the Companion, the try-it. */
  private setupHost(system: SystemControl): SetupHost {
    const sys = () => vscode.workspace.getConfiguration('friedliver.system');
    const own = (key: 'appControl' | 'whileIWork') => sys().inspect<unknown>(key)?.globalValue;
    // The user's own values only.
    const load = async () => {
      const agent = vscode.workspace.getConfiguration('friedliver.voice').inspect<unknown>('agent')?.globalValue;
      const shared = await readSharedSetup();
      return { choices: parseChoices({ agent, character: shared?.character, mode: own('appControl'), work: own('whileIWork') }) };
    };
    return {
      agents: () =>
        SETUP_AGENTS.map((key) => {
          const r = this.accounts.record(key);
          return { key, name: AGENT_TITLES[key], state: r?.status ?? 'unknown', available: key !== 'antigravity' || process.platform === 'darwin' };
        }),
      onAgentsChanged: this.accounts.onDidUpdate,
      checkAgent: async (agent) => void (await this.accounts.check(agent)),
      // The person signs in themselves, on the agent's card in Settings: never from here.
      signIn: (agent) => this.accountsPage.show({ agent }),
      load,
      apply: async (c) => {
        if (c.agent) await vscode.workspace.getConfiguration('friedliver.voice').update('agent', c.agent, vscode.ConfigurationTarget.Global);
        if (c.character) {
          // The Companion takes the helper's look from here, turns its wake word on, and says what it listens for:
          // "Hey Maya". Her name goes too, for a Companion from before she was the only one (it takes it as its wake word).
          await writeSharedSetup({ character: c.character, wake: true, at: Date.now(), by: 'editor', name: MAYA }).catch((err) => this.log.warn(`Setup: couldn't share the wake word with the Companion: ${messageOf(err)}`));
        }
        const saved = await load();
        return { ...(c.character ? { character: c.character } : {}), ...saved.choices };
      },
      // Finish starts app control on Do it, in the background (the owner's choice; the last step says so): only what the
      // person never chose themselves. What always asks (paying, deleting for good, passwords) is the same in Do it.
      startDefaults: async () => {
        if (own('appControl') === undefined) await sys().update('appControl', 'doit', vscode.ConfigurationTarget.Global);
        if (own('whileIWork') === undefined) await sys().update('whileIWork', 'background', vscode.ConfigurationTarget.Global);
        this.log.info(`Setup finished: app control ${String(own('appControl'))}, ${String(own('whileIWork'))}.`);
      },
      tryIt: async (progress) => {
        const platform = system.platform;
        if (!platform) return { status: 'failed', steps: [], error: 'App control is not supported on this system yet.' };
        if (platform === 'linux') return { status: 'failed', steps: [], error: "The guided try isn't on Linux yet. App control works: ask an agent to use an app." };
        const result = await runTryIt({ control: system, platform, progress });
        this.systemLog.appendLine(`${new Date().toISOString()} setup try-it: ${result.status}${result.error ? ` (${result.error})` : ''}`);
        return result;
      },
      maya: () => this.mayaButton?.state() ?? 'missing',
      handsFree: () => sys().inspect<unknown>('handsFree')?.globalValue === true,
      // Finder with FriedLiver selected, to drag into Accessibility or Screen Recording when it isn't listed.
      reveal: () => {
        if (process.platform === 'darwin') execFile('/usr/bin/open', ['-R', appBundle(vscode.env.appRoot)], () => undefined);
      },
    };
  }

  // ---- Voice from the Companion ----

  /** Something else voice "stop" should stop (the app-control work registers its actions here). */
  onVoiceStop(listener: VoiceStopListener): vscode.Disposable {
    this.voiceStops.add(listener);
    const off = this.voiceRun?.onStop(listener);
    return new vscode.Disposable(() => {
      this.voiceStops.delete(listener);
      off?.();
    });
  }

  /** Listens for the Companion's voice when the setting is on, and stops listening when it is off. */
  private async setVoice(): Promise<void> {
    const on = vscode.workspace.getConfiguration('friedliver.voice').get<boolean>('companion', true);
    if (!on) return this.stopVoice();
    if (this.voiceLink) return;
    const brain = smallBrainPath(this.context.extensionPath);
    const small = brain ? new SmallBrain(brain, { log: (line) => this.log.info(line) }) : undefined;
    this.smallBrain = small;
    const understand = small && ((text: string) => (vscode.workspace.getConfiguration('friedliver.voice').get<boolean>('smallBrain', true) ? small.ask(text) : Promise.resolve(null)));
    const run = new VoiceRun({
      ...(understand ? { small: understand } : {}),
      core: this.core,
      agent: () => this.voiceAgent(),
      chosen: () => this.chosenVoiceAgent(),
      own: (own) => this.runOwn(own),
      // The quick model for what you say ("hands"); chats it hands work to keep their own ("brain").
      model: (agent, text) => this.spokenModel(agent, text),
      started: (chatId) => this.voiceChatStarted(chatId),
      likeAPerson: () => this.voiceLikeAPerson(),
      mode: (change) => this.applyVoiceMode(change),
      crew: this.workforce,
      // Saved jobs ("save that as morning setup"): on this computer only, in the editor's own state.
      jobs: {
        all: () => this.context.globalState.get<SavedJob[]>(SAVED_JOBS, []),
        set: async (jobs) => this.context.globalState.update(SAVED_JOBS, jobs),
      },
      // The brain: each request a task of its own, a later one about it back to its chat (shared/dispatch.ts).
      separateTasks: () => vscode.workspace.getConfiguration('friedliver.voice').get<boolean>('separateTasks', false) === true,
      kept: {
        get: () => this.context.workspaceState.get<{ chatId: string; at: number }>(VOICE_CHAT),
        set: (chat) => void this.context.workspaceState.update(VOICE_CHAT, chat),
      },
      // A card a voice chat waits on: a spoken "yes" is told where to click (it never approves), and the card comes forward.
      waitingAsk: (chatId) => {
        const chat = this.core.chat(chatId);
        return chat ? cardAsk(this.core.snapshot, chat) : undefined;
      },
      showWaiting: (chatId) => this.showWaiting(chatId),
      askHeld: async () => (await vscode.window.showWarningMessage('You said “wait”, and Maya is no longer connected to hear “go on”. The work is held.', 'Go On', 'Stop')) === 'Go On',
      stepsSince: (ids, since) => this.stepLog.since(ids, since),
      // Started hidden: the chat waits in the background until the person brings FriedLiver forward.
      show: (chatId) => this.startedHidden || void this.showChat(chatId),
      reply: (m) => {
        if (m.type === 'started' || m.type === 'sent') this.journal.asked(m.text, run.voiceChat ?? '');
        else if (m.type === 'done' || (m.type === 'stopped' && !m.working) || (m.type === 'error' && !m.working)) this.journal.over();
        this.voiceLink?.reply(m);
      },
      listening: (text) => this.showListening(text),
      error: (err) => this.log.warn(`Voice: ${messageOf(err)}`),
    });
    for (const l of this.voiceStops) run.onStop(l);
    // A call's transcript from the Companion's "Take notes": an agent makes the notes, the Companion saves them.
    const notes = new NotesRun({
      core: this.core,
      agent: () => this.voiceAgent(),
      reply: (m) => this.voiceLink?.reply(m),
      error: (err) => this.log.warn(`Meeting notes: ${messageOf(err)}`),
    });
    const signedIn = () => this.mayaSignedIn();
    const timed = timingLine((line) => this.log.info(line));
    const assistant = new MayaSession({
      ...(understand ? { small: understand } : {}),
      timing: (event) => {
        timed(event);
        if (perfOn) perfMark('maya:stage', event);
      },
      quick: {
        create: async () => (await this.core.createChat(this.mayaAgent(), {
          title: 'Maya shortcuts', approval: 'ask', likeAPerson: true, noFolder: true, deferSession: true,
        })).id,
        invoke: (id, call, signal, said) => this.core.bridgeCall(id, call, signal, said),
        front: async (id, signal) => frontApp(await this.core.bridgeCall(id, { tool: 'system_apps' }, signal)),
      },
      signedIn,
      agent: () => this.mayaAgent(),
      own: (own) => this.runOwn(own),
      mode: (change) => this.applyVoiceMode(change),
      modelReady: id => this.core.mayaModelReady(id),
      enabled: () => this.appControlOn(),
      create: async () => {
        const chat = await this.core.createChat(this.mayaAgent(), { noFolder: true, title: 'Maya Assistant', approval: 'ask', likeAPerson: true, messageFollows: true, deferSession: true });
        return chat.id;
      },
      available: id => {
        const chat = this.core.chat(id);
        return !!chat && !chat.archived && !!chat.likeAPerson;
      },
      send: (id, text) => this.core.send(id, text),
      // A correction is taken into the turn at once: the request is over when the turn is, not when it was taken.
      follow: async (id, text) => {
        const f = await this.core.followUp(id, text);
        return { ...f, done: f.done.then(() => this.core.whenIdle(id)) };
      },
      cancel: async id => { this.core.clearQueue(id); await this.core.cancel(id); },
      last: id => this.core.lastReplyOf(id),
      failure: id => {
        const items = this.core.chat(id)?.items ?? [];
        for (let i = items.length - 1; i >= 0; i--) {
          const item = items[i];
          if (item.kind === 'user') break;
          if (item.kind === 'notice' && item.tone === 'error') return item.text + ' ' + (item.detail ?? '');
        }
        return undefined;
      },
      waiting: id => {
        const chat = this.core.chat(id);
        return !!chat && !!cardAsk(this.core.snapshot, chat);
      },
      reply: message => this.voiceLink?.reply(message),
    });
    this.mayaSession = assistant;
    run.onStop({ voiceStop: () => assistant.stop(false) });
    const project = new ProjectRun({
      root: () => vscode.workspace.isTrusted && vscode.workspace.workspaceFolders?.length === 1 ? this.folders()[0] : undefined,
      signedIn,
      create: async root => {
        const chat = await this.core.createChat(this.mayaAgent(), { cwd: root, title: 'Maya project task', approval: 'ask', messageFollows: true });
        if (chat.cwd !== root) throw new Error('Project changed');
        void this.showChat(chat.id);
        return chat.id;
      },
      send: (id, prompt) => this.core.send(id, prompt),
      last: id => this.core.lastReplyOf(id),
      cancel: async id => { this.core.clearQueue(id); await this.core.cancel(id); },
      waiting: id => {
        const chat = this.core.chat(id);
        return !!chat && !!cardAsk(this.core.snapshot, chat);
      },
      save: checkpoint => this.context.workspaceState.update('maya.projectRun.v1', checkpoint),
      read: () => this.context.workspaceState.get('maya.projectRun.v1'),
      reply: message => this.voiceLink?.reply(message),
    });
    this.projectRun = project;
    run.onStop({ voiceStop: () => project.stop() });
    const link = new VoiceLink({
      message: (m) => {
        if ((m.type === 'partial' || m.type === 'final' || m.type === 'typed') && this.appControlOn()) this.systemControl?.warm();
        if (m.type === 'partial') run.warm();
        if (m.type === 'typed' && m.assistant) {
          const control = assistantControl(m.text);
          if (project.busy && control) void project.take(control, '');
          else if (project.busy) this.voiceLink?.reply({ type: 'said', agent: 'Maya', text: 'A project task is running. Say status or stop first.' });
          else void assistant.take(m.text, m.assistant.front);
          return;
        }
        if (m.type === 'typed' && m.project) {
          if (assistant.busy && !project.busy) {
            if (m.project.action === 'stop') void assistant.stop();
            else this.voiceLink?.reply({ type: 'said', agent: 'Maya', text: 'Wait for the current request or say stop before starting a project.' });
            return;
          }
          void project.take(m.project.action, m.project.target).catch(() => this.voiceLink?.reply({ type: 'error', message: 'Could not update the project checkpoint.' }));
          return;
        }
        // A spoken request while the setup is open: its try-it step says voice reached FriedLiver.
        if (m.type === 'final' && m.text.trim()) this.setupPage.voiceHeard(m.text);
        void (m.type === 'notes' ? notes.take(m) : run.take(m));
      },
      workspace: () => vscode.workspace.name ?? '',
      agents: () => this.workforce.names(),
      log: (line) => this.log.warn(line),
      state: () => ({ ...run.state, ...(this.crashed ? { recovered: true } : {}) }),
      linked: (open) => {
        if (open > 0) small?.warm();
        // Told by Maya once, after her hello: what the FriedLiver before this one had done when it ended.
        const crashed = open > 0 ? this.crashed : undefined;
        if (crashed) {
          this.crashed = undefined;
          setTimeout(() => this.voiceLink?.reply({ type: 'said', agent: 'FriedLiver', text: crashedLine(crashed) }), 300);
        }
        this.mayaLinked.fire();
        if (open) run.warm();
        this.leftBehind?.linked(open > 0);
        if (!open) run.left();
      },
    });
    this.voiceRun = run;
    this.voiceLink = link;
    this.crashed ??= this.journal.recover().at(-1);
    try {
      await link.start(vscode.window.state.focused);
    } catch (err) {
      this.log.warn(`Voice from the Companion is off: ${messageOf(err)}`);
      await this.stopVoice();
    }
  }

  /** The usage meter in the status bar while a chat's app control runs ("12k tokens · 14 steps · 3 min (45% of your limit)"). */
  private showMeter(chatId: string, line: string, percent: number | undefined): void {
    const chat = this.core?.chat(chatId);
    this.meterItem.text = `$(pulse) ${line}`;
    this.meterItem.tooltip = `App control${chat ? ` in “${chat.title}”` : ''}: what this session used so far. Set a limit in friedliver.system.budget; at it the next step waits on “Continue?”.`;
    this.meterItem.command = { title: 'Budget', command: 'workbench.action.openSettings', arguments: ['friedliver.system.budget'] };
    this.meterItem.backgroundColor = percent !== undefined && percent >= 90 ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    this.meterItem.show();
    // Gone a while after the last step (the meter's session ends after 10 minutes without one).
    clearTimeout(this.meterHide);
    this.meterHide = setTimeout(() => this.meterItem.hide(), 5 * 60_000);
    this.meterHide.unref?.();
  }

  /** FriedLiver: Edit App Control Instructions — the person's own standing words for agents using their apps. */
  private async editAppControlInstructions(): Promise<void> {
    const config = vscode.workspace.getConfiguration('friedliver.system');
    const now = cleanInstructions(config.inspect<unknown>('instructions')?.globalValue);
    const typed = await vscode.window.showInputBox({
      title: 'Instructions for agents using your apps',
      prompt: 'Your preferences, given to the agent with each window it reads (e.g. “Use Outlook for email. Prefer Chrome.”). They never skip the questions about money, deleting, secrets or passwords. Empty clears them.',
      value: now.replace(/\n/g, ' '),
      placeHolder: 'Use Outlook for email. Prefer Chrome.',
      ignoreFocusOut: true,
      validateInput: (v) => (v.length > INSTRUCTIONS_MAX ? `At most ${INSTRUCTIONS_MAX} characters.` : undefined),
    });
    if (typed === undefined) return;
    const next = cleanInstructions(typed);
    await config.update('instructions', next || undefined, vscode.ConfigurationTarget.Global);
    void vscode.window.setStatusBarMessage(next ? '$(check) App control instructions saved.' : 'App control instructions cleared.', 5000);
  }

  /**
   * FriedLiver: Send Feedback — a GitHub issue for this repository with the version, the system and the last
   * app-control actions by name and target (never typed text, screenshots or audio). The person reads it first; GitHub's
   * own form then opens with it, and nothing is sent unless they submit it there.
   */
  private async sendFeedback(): Promise<void> {
    const info = {
      product: 'FriedLiver',
      version: String(this.context.extension.packageJSON.version ?? '0.0.0'),
      editor: vscode.version,
      os: `${os.type()} ${os.release()}`,
      arch: process.arch,
      actions: (this.actionHistory?.all() ?? []).map(fromHistory),
    };
    const { url, body } = feedbackUrl(info);
    const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: body });
    await vscode.window.showTextDocument(doc, { preview: true });
    const open = 'Open GitHub Issue';
    const pick = await vscode.window.showInformationMessage(
      'Send feedback: this is all that goes into the issue (shown in the editor). Nothing is sent until you submit it on GitHub.',
      { modal: true, detail: 'Your version, your system, and your last app-control actions by name and target only: no typed text, screenshots or audio.' },
      open,
    );
    if (pick !== open) return;
    await vscode.env.openExternal(vscode.Uri.parse(url, true));
  }

  private async stopVoice(): Promise<void> {
    const link = this.voiceLink;
    this.voiceLink = undefined;
    this.smallBrain?.dispose();
    this.smallBrain = undefined;
    this.mayaSession?.dispose();
    this.mayaSession = undefined;
    await this.projectRun?.stop().catch(() => undefined);
    this.projectRun = undefined;
    this.voiceRun?.dispose();
    this.voiceRun = undefined;
    this.voiceItem.hide();
    await link?.dispose().catch(() => undefined);
    this.mayaLinked.fire();
  }

  /**
   * "Use auto mode", "be careful", "do it in front", "in the background", "I just want to see it on the screen"
   * (shared/instant.ts matchModeChange): the user's own settings change at once where agents then ask as much or more;
   * where they would ask less (auto mode) a click on a modal decides, never the words. Returns what is said back.
   */
  private async applyVoiceMode(change: ModeChange): Promise<string> {
    const config = vscode.workspace.getConfiguration('friedliver.system');
    const now = systemSettings((key) => config.inspect<unknown>(key));
    const set = (key: string, value: unknown) => config.update(key, value, vscode.ConfigurationTarget.Global);
    if (change.kind === 'appControl' && change.to === 'careful') {
      if (now.handsFree) await set('handsFree', false);
      await set('appControl', 'careful');
      return now.handsFree ? 'Careful mode: hands-free is off, and I ask before each new app and anything risky.' : 'Careful mode: I ask before each new app and anything risky.';
    }
    if (change.kind === 'handsFree') {
      if (now.handsFree) return 'Hands-free is already on: say it and I do it.';
      // Asking less is the person's click, on screen (the one Allow). The window may be hidden: the system tells them it waits.
      void this.systemControl?.waitingAlert({ body: 'Turn on hands-free? Click in FriedLiver to decide.', careful: true, pids: [process.ppid] }).catch(() => {});
      const yes = await vscode.window.showWarningMessage(HANDS_FREE_CONFIRM.title, { modal: true, detail: `${handsFreeDetail(now.fullAutoAllowed)}\n\nThis was asked by voice: only your click decides.` }, HANDS_FREE_CONFIRM.button);
      if (yes !== HANDS_FREE_CONFIRM.button) return 'Hands-free stays off: it was not confirmed.';
      if (now.fullAutoAllowed) this.agreeFullAuto();
      await set('handsFree', true);
      return 'Hands-free is on: say it and I do it, no Allow at each step. Paying, deleting and secrets still ask.';
    }
    if (change.kind === 'appControl') {
      if (now.appControl === 'doit') return now.handsFree ? 'Already in auto mode: hands-free is on.' : 'Already in auto mode (Do it).';
      // Asking less is the person's click, on screen. The window may be hidden: the system tells them it waits.
      void this.systemControl?.waitingAlert({ body: 'Switch app control to Do it? Click in FriedLiver to decide.', careful: true, pids: [process.ppid] }).catch(() => {});
      const yes = await vscode.window.showWarningMessage('Switch app control to Do it (auto mode)?', { modal: true, detail: 'Agents finish tasks in your apps without asking at each step. Money, deleting, apps that hold secrets and passwords still ask, every time. This was asked by voice: only your click decides.' }, 'Use Do It');
      if (yes !== 'Use Do It') return 'Staying careful: auto mode was not confirmed.';
      await set('appControl', 'doit');
      return 'Auto mode: I finish tasks without asking at each step. Money, deleting and secrets still ask.';
    }
    if (change.kind === 'whileIWork') {
      await set('whileIWork', change.to);
      // What is under way goes over too, at its next step (SystemControl.switchTo).
      this.systemControl?.switchTo(change.to);
      if (change.to === 'pause') this.core.screenGiven();
      return change.to === 'pause' ? HANDS_OFF : 'Back to the background: your screen is yours. When I need the mouse or keyboard, I wait until you pause.';
    }
    await set('showMeHow', change.on);
    return change.on ? 'Show me how is on: I point at each step on the screen, and you do it.' : 'Show me how is off: I do the steps myself again.';
  }

  /** A chat voice (or a named agent) just started: with hands-free on, it runs on Full auto (core.startHandsFree). */
  private async voiceChatStarted(chatId: string): Promise<void> {
    if (!systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).handsFree) return;
    await this.core.startHandsFree(chatId).catch((err: unknown) => this.log.warn(`Hands-free: ${messageOf(err)}`));
  }

  /**
   * Whether a chat voice starts now works like a person (shared/likeAPerson.ts): friedliver.voice.mode is
   * "likeAPerson" (the default), and app control works here and is on, since then it is all the chat may use.
   */
  private voiceLikeAPerson(): boolean {
    if (voiceModeOf(vscode.workspace.getConfiguration('friedliver.voice').get<unknown>('mode')) !== 'likeAPerson') return false;
    return this.appControlOn();
  }

  /** Whether app control works here and is on: what a chat that works or looks things up on screen needs. */
  private appControlOn(): boolean {
    return controlPlatform() !== null && systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).enabled;
  }

  /** The agent the person chose for voice (`friedliver.voice.agent`), or undefined on auto. */
  private chosenVoiceAgent(): AgentKey | undefined {
    const set = vscode.workspace.getConfiguration('friedliver.voice').get<string>('agent', 'auto');
    return isAgentKey(set) ? set : undefined;
  }

  /** On auto, once Codex was found not signed in: Maya works with Claude, rather than refuse. */
  private codexOut = false;

  /** Maya's own chat: the agent the person chose; on auto Codex (what it began with), or Claude where Codex is not signed in. */
  private mayaAgent(): AgentKey {
    return this.chosenVoiceAgent() ?? (this.codexOut ? 'claude' : 'codex');
  }

  /** Whether that agent can start: ChatGPT's sign-in is asked of Codex itself; the others say so in their chat. */
  private async mayaSignedIn(): Promise<boolean> {
    const chosen = this.chosenVoiceAgent();
    if (chosen && chosen !== 'codex') return true;
    const config = this.agentConfig.codex;
    const codex = !this.accounts.savedSetup('codex') && (!config.command || config.command === 'codex-acp') && !config.args.length && (await chatGPTLogin());
    this.codexOut = !codex;
    return codex || !chosen;
  }

  /** What was asked of FriedLiver itself, by voice or in Maya's box (shared/own.ts): done now, and what is said back. */
  private async runOwn(own: Own): Promise<OwnDone> {
    if (own.do === 'account') return this.ownAccount(own.what, own.agent);
    // What an agent offers is known once it has run here: her own chat starts it, and she does it there.
    if (own.do === 'default' && !this.core.modelsOf(own.agent ?? this.mayaAgent()).length)
      return { said: 'One moment.', then: `Use maya_friedliver: ${own.agent ? `set ${agentFace(own.agent).name}'s` : 'change your'} ${own.key === 'model' ? 'model' : 'effort'} to ${own.value}. Say what it answered, nothing more.` };
    return { said: await this.ownLine(own) };
  }

  /**
   * The same, worked out by Maya's model from what the person said (maya_friedliver). What a click guards on the page is
   * asked with a click here too, and so is any other setting that lets agents do more: this time a model chose it.
   */
  private async mayaDoes(command: string): Promise<string> {
    const own = matchOwn(command, 'FriedLiver');
    if (!own || own.do === 'agent' || own.do === 'stopAgents') throw new Error('FriedLiver has no such command. Use one worded as in the list of maya_friedliver, or tell the person where it is.');
    if (own.do === 'set' && own.send.some(allowsMore)) {
      this.comeForward();
      const yes = await vscode.window.showWarningMessage(`Maya wants to change a setting: ${own.said}`, { modal: true, detail: 'It lets agents do more on this computer.' }, 'Allow');
      if (yes !== 'Allow') throw new Error('The user did not allow it.');
    }
    const { said, then } = await this.runOwn(own);
    return then ? `${said} ${then}` : said;
  }

  /** "Sign in to Antigravity": started here at once (its terminal, its browser page); Maya goes on in the browser. */
  private async ownAccount(what: Extract<Own, { do: 'account' }>['what'], agent: VendorKey): Promise<OwnDone> {
    const name = agentFace(agent).name;
    this.comeForward();
    this.accountsPage.show({ agent });
    if (unavailableOn(agent, process.platform)) return { said: `${name} runs on a Mac only for now.` };
    if (what === 'install') {
      this.accounts.runInTerminal(agent, 'install');
      return { said: `Installing ${name} in the terminal.` };
    }
    if (what === 'check') {
      const now = await this.accounts.check(agent);
      return { said: now ? `${name}: ${SIGN_IN_TEXT[now.status].toLowerCase()}.` : `I could not check ${name}.` };
    }
    if (what === 'signOut') {
      if ((this.accounts.record(agent) ?? (await this.accounts.check(agent)))?.logout) void this.accounts.signOut(agent);
      else this.accounts.runInTerminal(agent, 'signOut');
      return { said: `Signing out of ${name}: say yes on the screen.` };
    }
    let how = await this.accounts.startSignIn(agent);
    if (how === 'missing') {
      // The whole way, as one piece of work: installed where the person sees it, then signed in.
      this.voiceLink?.reply({ type: 'said', agent: 'FriedLiver', text: `${name} isn't installed yet. I'm installing it now, then I sign you in.` });
      await this.accounts.installNow(agent);
      how = await this.accounts.startSignIn(agent);
    }
    if (how === 'already') return { said: `You're signed in to ${name} already.` };
    if (how === 'missing') return { said: `${name} did not install. The terminal says why.` };
    if (how === 'none') return { said: `${name} signs in with a key. Press Add key there.` };
    if (how === 'choose') return { said: `Choose Google in the terminal, then finish in your browser.` };
    // Maya cannot think with the agent that is being signed in, nor with one that is not signed in itself.
    const mind = this.mayaAgent();
    const ready = mind !== agent && (this.accounts.record(mind)?.status === 'signed-in' || (await this.accounts.check(mind))?.status === 'signed-in');
    if (!ready) return { said: `Finish signing in to ${name} in your browser.` };
    return { said: `Signing in to ${name}.`, then: signInRest(name) };
  }

  /** FriedLiver in front, when what was asked for is there and it was asked from another app. */
  private comeForward(): void {
    if (!vscode.window.state.focused) void vscode.env.openExternal(vscode.Uri.from({ scheme: vscode.env.uriScheme, authority: this.context.extension.id, path: '/front' })).then(undefined, () => {});
  }

  /** A setting as the Settings page sets it. One that asks on the screen first is not waited for. */
  private async ownSet(own: Extract<Own, { do: 'set' }>): Promise<string> {
    let ok = true;
    const work = (async () => {
      for (const m of own.send) ok = (await this.accountsPage.apply(m)) && ok;
      return true;
    })();
    work.catch((err: unknown) => this.error(err));
    const asks = !own.send.every((m) => m.type.startsWith('set') && m.type !== 'setKey');
    if (asks) this.comeForward();
    const settled = await Promise.race([work, new Promise<false>((r) => setTimeout(() => r(false), 1500))]);
    if (asks) return own.said;
    if (settled) return ok ? own.said : 'I left that as it was.';
    this.comeForward();
    return 'FriedLiver asks you about that on the screen.';
  }

  /** "Set Claude's model to Opus": the choice the agent offers by that name. */
  private ownDefault(own: Extract<Own, { do: 'default' }>): string {
    const agent = own.agent ?? this.mayaAgent();
    const name = agentFace(agent).name;
    const what = own.key === 'model' ? 'model' : 'effort';
    const { model, effort } = modelChoices(this.core.agentDefaults()[agent]);
    const choices = (own.key === 'model' ? model : effort)?.choices ?? [];
    if (!choices.length) return `I don't know what ${name} offers yet. Start one chat with it first.`;
    const picked = pickChoice(choices, own.value);
    if (!picked) return `${name} has no ${what} called ${own.value}. It has ${choices.slice(0, 6).map((c) => c.name).join(', ')}.`;
    if (!this.core.setDefaultChoice(agent, own.key, picked.value)) return 'I left that as it was.';
    void this.core.changeMayas(agent, own.key, picked.value).catch((err: unknown) => this.error(err));
    return `${name} works with ${picked.name} now.`;
  }

  private async ownLine(own: Exclude<Own, { do: 'account' }>): Promise<string> {
    if (own.do === 'set') return this.ownSet(own);
    if (own.do === 'default') return this.ownDefault(own);
    if (own.do === 'learned') {
      const notes = learnedOf(this.context.globalState.get(LEARNED));
      this.comeForward();
      if (own.what === 'show') {
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'markdown', content: learnedPage(notes) }));
        return notes.length ? `I know how to do ${notes.length} thing${notes.length === 1 ? '' : 's'} by myself.` : 'Nothing yet.';
      }
      void vscode.window.showWarningMessage(`Forget the ${notes.length} things Maya learned?`, { modal: true }, 'Forget').then((yes) => (yes === 'Forget' ? this.context.globalState.update(LEARNED, []) : undefined));
      return 'Say yes on the screen.';
    }
    if (own.do === 'agent') {
      const name = OWN_AGENT_NAMES[own.agent];
      if (this.chosenVoiceAgent() === own.agent) return own.rest ? `With ${name}.` : `I'm on ${name} already.`;
      await vscode.workspace.getConfiguration('friedliver.voice').update('agent', own.agent, vscode.ConfigurationTarget.Global);
      return own.rest ? `With ${name}.` : `${name} it is, from now on.`;
    }
    if (own.do === 'stopAgents') {
      await this.core.stopAll();
      return 'All agents are stopped.';
    }
    // Asked from another app: FriedLiver comes to the front, since what was asked for is there.
    this.comeForward();
    if (own.do === 'settings') {
      this.accountsPage.show(own.section);
      return 'Here are the settings.';
    }
    if (own.do === 'theme') {
      await vscode.workspace.getConfiguration('workbench').update('colorTheme', own.to === 'dark' ? 'FriedLiver Dark' : 'FriedLiver Light', vscode.ConfigurationTarget.Global);
      return own.to === 'dark' ? 'Dark it is.' : 'Light it is.';
    }
    if (own.do === 'archive') {
      const chat = this.lastSelected ? this.core.chat(this.lastSelected) : undefined;
      if (!chat || chat.archived) return 'No chat is open.';
      this.core.archive(chat.id, true);
      this.openWelcome();
      return 'Archived. You find it under All tasks.';
    }
    const [command, said] = OWN_SHOWS[own.what];
    await vscode.commands.executeCommand(command);
    return said;
  }

  /** The same, typed in one of Maya's chats: another agent answers in a chat of its own, which opens. */
  private async typedOwn(chatId: string, own: Own): Promise<void> {
    const { said, then } = await this.runOwn(own);
    if (then) {
      this.core.say(chatId, said);
      return void this.core.send(chatId, then).catch((err: unknown) => this.error(err));
    }
    if (own.do !== 'agent' || (this.core.chat(chatId)?.agent === own.agent && !own.rest)) return this.core.say(chatId, said);
    if (this.core.chat(chatId)?.agent === own.agent) return void this.core.send(chatId, own.rest!).catch((err: unknown) => this.error(err));
    const model = this.spokenModel(own.agent, own.rest);
    const chat = await this.core.createChat(own.agent, { ...(own.rest ? { title: own.rest, messageFollows: true } : {}), noFolder: true, likeAPerson: true, ...(model ? { choices: { model } } : {}) });
    await this.voiceChatStarted(chat.id);
    await this.showChat(chat.id);
    if (own.rest) void this.core.send(chat.id, own.rest).catch((err: unknown) => this.error(err));
  }

  /** `friedliver.voice.agent`, or else the agent of the chat used last, or else Claude. */
  private voiceAgent(): AgentKey {
    const set = vscode.workspace.getConfiguration('friedliver.voice').get<string>('agent', 'auto');
    if (isAgentKey(set)) return set;
    const last = this.lastSelected ? this.core.chat(this.lastSelected) : undefined;
    return last?.agent ?? 'claude';
  }

  /** The status bar's mic while the Companion streams words, with the words not yet sent. */
  private showListening(text: string): void {
    if (!text) return this.voiceItem.hide();
    const flat = text.length > 48 ? `…${text.slice(-47)}` : text;
    this.voiceItem.text = `$(mic-filled) ${flat}`;
    this.voiceItem.tooltip = 'Listening through the Companion. Words are turned into text on this computer; no audio is kept.';
    this.voiceItem.show();
  }

  error(err: unknown): void {
    const message = messageOf(err);
    this.log.error(message);
    // Errors carry agent and git output; in a notification that text must not become a link.
    void vscode.window.showErrorMessage(plainText(message), 'Show log').then((picked) => {
      if (picked) this.log.show(true);
    });
  }
}

/** The person's saved jobs (globalState; shared/savedJobs.ts). */
/** Which steps of saved jobs the person said yes to: in the editor's secret storage, on this computer and out of every file (jobProofs.ts). */
const JOB_PROOFS = 'friedliver.jobProofs';
const SAVED_JOBS = 'friedliver.savedJobs';
/** What Maya learned to do (globalState; shared/learned.ts). */
const LEARNED = 'friedliver.learned';
/** The chat voice goes on in (workspaceState): kept over a restart. */
const VOICE_CHAT = 'friedliver.voice.chat';
/** Where a task typed with no folder open waits for the folder (globalState). */
const PENDING_TASK = 'friedliver.pendingTask';

/** The last item of the host's agent pickers: Settings on its "Add an agent" form. */
export const ADD_AGENT_PICK: vscode.QuickPickItem = { label: '$(add) Add an agent…', description: 'any ACP agent' };

/** media/agent-<this>.svg: a built-in agent's own, or a custom agent's glyph (scripts/agent-icons.mjs). */
function markFile(agent: AgentKey): string {
  if (isBuiltinAgent(agent)) return agent;
  const glyph = customAgent(agent)?.glyph;
  return glyph && glyph !== 'agent' ? `custom-${glyph}` : 'custom';
}

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(Math.round(value), min), max) : min;
}

