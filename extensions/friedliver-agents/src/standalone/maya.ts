// Maya's brain without the editor: the same chats, app control and voice link FriedLiver's window gives her, in a plain
// Node process. She finds it as she finds a window (host/voiceLink.ts), so the Companion needs no change to talk to it.
//
// A first try, not shipped: there is no card on screen here yet, so whatever must be allowed by the person is refused
// (never allowed), and the setting that asks least (hands-free, Full auto) is not read. Only Claude and Codex as they
// are signed in on this computer.
import os from 'node:os';
import path from 'node:path';
import { CompanionFeedFile, companionFeedPath } from '../host/companionFeed';
import { AgentCore } from '../host/core';
import { SystemControl, type Runner } from '../host/system';
import { VoiceLink } from '../host/voiceLink';
import { VoiceRun } from '../host/voiceRun';
import type { AgentKey } from '../shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../shared/system';
import type { VoiceOut } from '../shared/voice';

export interface MayaOptions {
  /** The extension's folder: its built scripts (dist) and Mac helpers (bin). */
  root: string;
  home?: string;
  /** Where her pictures and working folder go. */
  data: string;
  agent?: AgentKey;
  run?: Runner;
  /** What the Companion is told, as well (tests). */
  heard?(message: VoiceOut): void;
  log?(line: string): void;
}

const NO_CARD = 'That needs your OK, and I cannot ask for it without FriedLiver yet. I left it undone.';

export async function startMaya(o: MayaOptions): Promise<{ core: AgentCore; link: VoiceLink; stop(): Promise<void> }> {
  const home = o.home ?? os.homedir();
  const say = (m: VoiceOut) => {
    link.reply(m);
    o.heard?.(m);
  };
  const refused = () => say({ type: 'said', agent: 'Maya', text: NO_CARD });
  const system = new SystemControl({
    home: os.homedir(), shotsBase: o.data, uiHelper: path.join(o.root, 'bin', 'friedliver-ui'),
    appControl: () => 'doit', whileIWork: () => 'background', ...(o.run ? { run: o.run } : {}),
  });
  system.switchTo('background');
  const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
  const core: AgentCore = new AgentCore({
    folders: () => [], noFolderCwd: o.data, clientVersion: 'maya', demoAgentScript: path.join(o.root, 'dist', 'demo-agent.js'),
    bridgeScript: path.join(o.root, 'dist', 'bridge.js'), openAiAgentScript: path.join(o.root, 'dist', 'openai-agent.js'),
    agentCommand: (id) => ({ command: id === 'codex' ? 'codex-acp' : 'claude-agent-acp', args: [] }), apiKey: () => undefined, customAgent: () => undefined,
    limits: () => ({ maxRunning: 2, idleStopMinutes: 10 }), log: o.log,
    system: {
      settings: () => ({ enabled: true, fullAutoAllowed: false, fullAutoConfirmed: false, appControl: 'doit', whileIWork: 'background', secondCheck: 'rules', tools }),
      prepare: (call, said) => system.prepare(call, said), onFullAuto: (run, still) => system.onFullAuto(run, still),
      named: (call) => system.named(call), paused: () => system.paused(), resume: () => system.resume(), idle: (signal) => system.idle(signal),
      asAPerson: (run) => system.asAPerson(run), personMode: () => system.personMode(), audit: (line) => o.log?.(line), done: () => {},
    },
    ui: {
      showReview: (r) => { refused(); core.decideReview(r.reviewId, false); }, closeReview: () => {},
      askCommand: (a) => { refused(); core.decideCommand(a.commandId, false); },
      askPermission: (a) => { refused(); core.answerPermission(a.requestId, null); },
      askBridge: (a) => { refused(); core.answerBridge(a.requestId, 'deny'); },
      askQuestion: (a) => core.answerQuestion(a.requestId, 'decline'),
      confirmFullAuto: async () => false,
    },
  });
  const run = new VoiceRun({ core, agent: () => o.agent ?? 'claude', likeAPerson: () => true, show: () => {}, reply: say, error: (err) => o.log?.(String(err)) });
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
  await link.start(true);
  return { core, link, stop: async () => { off(); await link.dispose(); await feed.dispose(); await core.dispose(); await system.dispose(); } };
}
