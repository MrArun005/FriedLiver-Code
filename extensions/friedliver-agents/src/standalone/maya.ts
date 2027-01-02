// Maya's brain without the editor: the same chats, app control and voice link FriedLiver's window gives her, in a plain
// Node process. She finds it as she finds a window (host/voiceLink.ts), so the Companion needs no change to talk to it.
//
// With a window of her own (`cards`: maya-app, through main.ts) what must be allowed is asked there, and the person's
// "ask only for money and what cannot be undone" counts. Without one, whatever must be allowed is refused (never
// allowed) and what asks least (hands-free, Full auto) is off. Only Claude and Codex as they are signed in here.
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { CompanionFeedFile, companionFeedPath } from '../host/companionFeed';
import { AgentCore } from '../host/core';
import { DesktopLock } from '../host/desktopLock';
import { MachineLock } from '../host/machineLock';
import { PointerOverlay, pointerSettings } from '../host/pointerOverlay';
import { SmallBrain, smallBrainPath } from '../host/smallBrain';
import { SystemControl, systemPlatform, type Runner, type systemSettings } from '../host/system';
import { VoiceLink } from '../host/voiceLink';
import { VoiceRun } from '../host/voiceRun';
import { DEFAULT_AGENTS } from '@friedliver/main/agents/registry';
import type { CustomAgentConfig } from '../host/customAgents';
import type { AgentKey } from '../shared/model';
import { DEFAULT_VOICE_TIMING, type VoiceOut } from '../shared/voice';

export interface MayaOptions {
  /** The extension's folder: its built scripts (dist) and Mac helpers (bin). */
  root: string;
  home?: string;
  /** Where her pictures and working folder go. */
  data: string;
  agent?: AgentKey;
  /** The person's own app-control settings, as they are now: which tools and sites are on is theirs. No default here. */
  settings(): ReturnType<typeof systemSettings>;
  run?: Runner;
  /** What the Companion is told, as well (tests). */
  heard?(message: VoiceOut): void;
  log?(line: string): void;
  /** Each step in an app, from its very start, and how it ended (runLog.ts). */
  step?(tool: string): (ok: boolean, what: string) => void;
  /** A window of hers shows what waits for the person's OK, and answers it (main.ts). */
  cards?: boolean;
  /** Whether the Companion may find her, as it finds a FriedLiver window. Her own window has its own mic. */
  link?: boolean;
  /** Whether the Mac's small brain is used (host/smallBrain.ts). */
  small?(): boolean;
  /** The agent `agent` names, when it is a model of the person's choice (models.ts). */
  custom?(key: AgentKey): CustomAgentConfig | undefined;
  /** What waits for the job at work changed. */
  laterChanged?(): void;
  /** The model her chats start on, or undefined for the agent's own. */
  model?(core: AgentCore, text?: string): string | undefined;
}

const NO_CARD = 'That needs your OK, and I cannot ask for it without FriedLiver yet. I left it undone.';

export async function startMaya(o: MayaOptions): Promise<{ core: AgentCore; system: SystemControl; link: VoiceLink; run: VoiceRun; stop(): Promise<void> }> {
  const home = o.home ?? os.homedir();
  const say = (m: VoiceOut) => {
    if (o.link !== false) link.reply(m);
    o.heard?.(m);
  };
  const refused = () => say({ type: 'said', agent: 'Maya', text: NO_CARD });
  const pointerHelper = path.join(o.root, 'bin', 'friedliver-pointer');
  const pointer: PointerOverlay | undefined = o.cards && process.platform === 'darwin' && existsSync(pointerHelper)
    ? new PointerOverlay({
      platform: systemPlatform(), helper: pointerHelper, log: o.log,
      settings: () => ({ ...pointerSettings(() => undefined, undefined), ...(system.asPerson() ? { mode: 'pause' as const } : {}) }),
    })
    : undefined;
  const brain = o.small && smallBrainPath(o.root);
  const small = brain ? new SmallBrain(brain, { log: o.log }) : undefined;
  const system: SystemControl = new SystemControl({
    ...(pointer ? { pointer, ownCursor: () => true, openLikeAPerson: () => true } : {}),
    ...(o.cards ? { appName: 'Maya' } : {}), home: os.homedir(), shotsBase: o.data, uiHelper: path.join(o.root, 'bin', 'friedliver-ui'),
    // FriedLiver itself, its data and hers: never opened for an agent, as in the editor.
    sensitive: ['/Applications/FriedLiver.app', path.join(os.homedir(), 'Library', 'Application Support', 'FriedLiver'), o.root, o.data, ...(/^.*?\.app(?=\/)/.exec(o.root) ?? [])],
    appControl: () => o.settings().appControl, teach: () => o.settings().showMeHow, whileIWork: () => (o.cards ? o.settings().whileIWork : 'background'), ...(o.run ? { run: o.run } : {}),
  });
  system.switchTo(o.cards ? o.settings().whileIWork : 'background');
  const core: AgentCore = new AgentCore({
    folders: () => [], noFolderCwd: o.data, clientVersion: 'maya', demoAgentScript: path.join(o.root, 'dist', 'demo-agent.js'),
    claudeConfig: path.join(os.homedir(), '.claude.json'), bridgeScript: path.join(o.root, 'dist', 'bridge.js'), openAiAgentScript: path.join(o.root, 'dist', 'openai-agent.js'),
    agyAdapterScript: path.join(o.root, 'dist', 'agy-acp.js'),
    agentCommand: (id) => ({ command: DEFAULT_AGENTS[id].command, args: DEFAULT_AGENTS[id].args }), apiKey: () => undefined, customAgent: (key) => o.custom?.(key),
    limits: () => ({ maxRunning: 2, idleStopMinutes: 10 }), log: o.log,
    system: {
      // What asks least is off here whatever they set: there is no card to fall back on.
      settings: () => (o.cards ? { ...o.settings(), fullAutoConfirmed: o.settings().handsFree } : { ...o.settings(), fullAutoAllowed: false, fullAutoConfirmed: false, handsFree: false, whileIWork: 'background' }),
      ...(o.cards ? { desktop: new DesktopLock({ machine: new MachineLock(), spokenTo: () => run.spokenTo() }) } : {}),
      prepare: (call, said) => system.prepare(call, said), onFullAuto: (run, still) => system.onFullAuto(run, still),
      named: (call) => system.named(call), paused: () => system.paused(), resume: () => system.resume(), idle: (signal) => system.idle(signal),
      asAPerson: (run) => system.asAPerson(run), personMode: () => system.personMode(), audit: (line) => o.log?.(line), ...(o.step ? { began: o.step } : {}), done: () => {},
    },
    // With cards, the window shows what waits from the chat itself (main.ts): nothing to do here but not to refuse it.
    ui: o.cards ? { showReview: () => {}, closeReview: () => {}, confirmFullAuto: async () => o.settings().handsFree } : {
      showReview: (r) => { refused(); core.decideReview(r.reviewId, false); }, closeReview: () => {},
      askCommand: (a) => { refused(); core.decideCommand(a.commandId, false); },
      askPermission: (a) => { refused(); core.answerPermission(a.requestId, null); },
      askBridge: (a) => { refused(); core.answerBridge(a.requestId, 'deny'); },
      askQuestion: (a) => core.answerQuestion(a.requestId, 'decline'),
      confirmFullAuto: async () => false,
    },
  });
  const run: VoiceRun = new VoiceRun({ core, agent: () => o.agent ?? 'claude', ...(o.cards ? { chosen: () => o.agent } : {}), likeAPerson: () => o.settings().enabled,
    // Her window gives whole requests, so none waits for more words.
    ...(o.cards ? { oneAtATime: () => true, timing: { ...DEFAULT_VOICE_TIMING, unfinishedMs: 0, continueMs: 0 }, laterChanged: () => o.laterChanged?.() } : {}),
    ...(small ? { small: (text: string) => (o.small!() ? small.ask(text) : Promise.resolve(null)) } : {}),
    ...(o.model ? { model: (_agent: AgentKey, text?: string) => o.model!(core, text) } : {}),
    started: async (chatId) => { if (o.cards && o.settings().handsFree) await core.startHandsFree(chatId); },
    show: () => {}, reply: say, error: (err) => o.log?.(String(err)) });
  const link: VoiceLink = new VoiceLink({
    home, workspace: () => '', state: () => run.state, log: o.log,
    message: (m) => {
      if (m.type === 'partial' || m.type === 'typed') { system.warm(); run.warm(); }
      if (m.type !== 'notes') void run.take(m);
    },
    linked: (open) => (open ? run.warm() : run.left()),
  });
  const feed = new CompanionFeedFile(() => core.snapshot, () => true, o.log, companionFeedPath(home));
  const off = core.onAction(() => feed.schedule());
  if (o.link !== false) await link.start(true);
  small?.warm();
  return { core, system, link, run, stop: async () => { off(); small?.dispose(); pointer?.dispose(); await link.dispose(); await feed.dispose(); await core.dispose(); await system.dispose(); } };
}
