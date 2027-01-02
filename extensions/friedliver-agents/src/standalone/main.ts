// Maya's engine as her own app starts it (maya-app): `node maya.js --root <scripts and helpers> --data <her folder>`.
// It ends when the app closes its input.
import { execFile } from 'node:child_process';
import { accessSync, constants, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { DEFAULT_AGENTS } from '@friedliver/main/agents/registry';
import { VENDOR_AGENTS } from '../host/core';
import { systemSettings } from '../host/system';
import type { CustomAgentConfig } from '../host/customAgents';
import { setCustomAgents, type AgentKey } from '../shared/model';
import { voiceModel } from '../shared/voiceModel';
import { modelAgent, modelsAt, modelsHere } from './models';
import { startMaya } from './maya';
import { RunLog } from './runLog';
import { answerOf, cardsOf, hers, parseToMaya, settingsFrom, stepsOf, type Card, type MayaSettings } from './wire';

const arg = (name: string): string => {
  const v = process.argv[process.argv.indexOf(name) + 1];
  if (!process.argv.includes(name) || !v) throw new Error(`${name} is needed`);
  return path.resolve(v);
};
const out = (o: object) => void process.stdout.write(`${JSON.stringify(o)}\n`);

/** An app opened from the Dock has a bare PATH: the person's own shell knows where Claude is. */
async function personsPath(): Promise<string> {
  const shell = process.env.SHELL && path.isAbsolute(process.env.SHELL) ? process.env.SHELL : '/bin/zsh';
  const said = await new Promise<string>((resolve) => {
    const child = execFile(shell, ['-ilc', 'printf "\\n@@%s@@" "$PATH"'], { timeout: 5000, encoding: 'utf8' }, (_err, text) => resolve(/@@(.*)@@/.exec(text ?? '')?.[1] ?? ''));
    child.stdin?.end();
  });
  const home = os.homedir();
  const all = [...said.split(':'), ...(process.env.PATH ?? '').split(':'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local', 'bin'), path.join(home, '.npm-global', 'bin')];
  return [...new Set(all.filter((d) => path.isAbsolute(d)))].join(':');
}

const found = (command: string): boolean =>
  (process.env.PATH ?? '').split(path.delimiter).some((dir) => {
    try {
      accessSync(path.join(dir, command), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

async function main(): Promise<void> {
  const root = arg('--root');
  const data = arg('--data');
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const file = path.join(data, 'settings.json');
  let settings: MayaSettings = settingsFrom(undefined);
  try {
    settings = settingsFrom(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    // The first start, or a file nobody can read: what asks most.
  }
  const own = (key: string): unknown => ({ handsFree: settings.asks === 'money', whileIWork: settings.works === 'front' ? 'pause' : 'background' })[key];
  process.env.PATH = await personsPath();
  /** Each address's key, as the app gave it: in memory only. */
  const keys = new Map<string, string>();
  const agents: CustomAgentConfig[] = [];
  /** Who thinks now, as the core knows them: another model, or another key, is another agent, and its chat a new one. */
  const thinker = (): AgentKey => {
    if (settings.agent !== 'own' || !settings.own) return settings.agent === 'own' ? 'claude' : settings.agent;
    const next = modelAgent(settings.own, keys.get(settings.own.url), agents.length + 1);
    const same = agents.find((a) => JSON.stringify(a.env) === JSON.stringify(next.env));
    if (same) return same.key;
    agents.push(next);
    setCustomAgents(agents);
    return next.key;
  };

  const log = new RunLog(path.join(data, 'logs'));
  let soon: NodeJS.Timeout | undefined;
  const running: { now?: Awaited<ReturnType<typeof startMaya>> } = {};
  /** What was asked last. */
  let request = '';
  const maya = await startMaya({
    root, data, cards: true, link: false,
    settings: () => systemSettings((key) => ({ globalValue: own(key) })),
    small: () => settings.small,
    model: (core, text) => voiceModel('fast', thinker(), core.modelsOf(thinker()), text),
    get agent() { return thinker(); },
    custom: (key) => agents.find((a) => a.key === key),
    heard: (m) => {
      look();
      log.heard(m);
      process.stdout.write(`${hers(JSON.stringify({ type: 'said', message: m }), request)}\n`);
    },
    laterChanged: () => (soon ??= setTimeout(show, 50)),
    step: (tool) => log.step(tool),
    log: (line) => {
      log.event('log', { line: line.slice(0, 1000) });
      process.stderr.write(`${line}\n`);
    },
  });
  function look(): void {
    // She may speak while she is being started.
    const started = running.now;
    if (!started) return;
    const state = started.core.snapshot;
    const chat = started.run.voiceChat ? started.core.chat(started.run.voiceChat) : undefined;
    log.look(chat, chat ? stepsOf(state, chat, true) : [], state.chats.flatMap((c) => cardsOf(state, c)), chat ? answerOf(chat) : '');
  }
  running.now = maya;
  let shown = '';
  /** What the window shows is made from the chat as it is, so nothing it shows can be out of date. */
  const show = () => {
    soon = undefined;
    const state = maya.core.snapshot;
    const chat = maya.run.voiceChat ? maya.core.chat(maya.run.voiceChat) : undefined;
    const cards: Card[] = state.chats.flatMap((c) => cardsOf(state, c));
    const view = hers(JSON.stringify({ type: 'view', busy: !!chat?.busy || cards.length > 0, cards, asked: maya.run.request, next: maya.run.waiting, steps: chat ? stepsOf(state, chat) : [], answer: chat ? answerOf(chat) : '' }), request);
    if (view === shown) return;
    shown = view;
    process.stdout.write(`${view}\n`);
  };
  const off = maya.core.onAction(() => {
    look();
    soon ??= setTimeout(show, 50);
  });
  const answer = (id: string, allow: boolean, values: Parameters<typeof maya.core.answerQuestion>[2]) => {
    const state = maya.core.snapshot;
    const card = state.chats.flatMap((c) => cardsOf(state, c)).find((c) => c.id === id);
    if (!card) return;
    log.answered(id, allow);
    if (card.kind === 'bridge') return maya.core.answerBridge(id, allow ? 'allow' : 'deny', true);
    if (card.kind === 'command') return maya.core.decideCommand(id, allow);
    if (card.kind === 'review') return maya.core.decideReview(id, allow);
    if (card.kind === 'question') return maya.core.answerQuestion(id, allow ? 'accept' : 'decline', values ?? {});
    const item = state.chats.flatMap((c) => c.items).find((i) => i.kind === 'permission' && i.requestId === id);
    const pick = item?.kind === 'permission' ? item.options.find((x) => x.kind === (allow ? 'allow_once' : 'reject_once')) : undefined;
    return maya.core.answerPermission(id, pick?.optionId ?? null);
  };
  let said = 0;
  let thinking = thinker();
  const lines = readline.createInterface({ input: process.stdin });
  lines.on('line', (line) => {
    const m = parseToMaya(line);
    if (!m) return;
    if (m.type === 'ask') {
      request = m.text;
      log.ask(m.text, m.how);
      maya.system.warm();
      void maya.run.take({ type: 'final', utterance: `own-${++said}`, seq: 0, text: m.text, ago: 60_000, ...(m.front ? { front: m.front } : {}) });
    } else if (m.type === 'near') {
      maya.system.warm();
      void maya.run.ahead();
    } else if (m.type === 'drop') maya.run.drop([m.id]);
    else if (m.type === 'mark') log.event(m.what);
    else if (m.type === 'stop') void maya.run.take({ type: 'stop' });
    else if (m.type === 'new') void maya.run.take({ type: 'final', utterance: `own-${++said}`, seq: 0, text: 'new chat', ago: 60_000 });
    else if (m.type === 'answer') answer(m.id, m.allow, m.values);
    else if (m.type === 'key') {
      if (m.key) keys.set(m.url, m.key);
      else keys.delete(m.url);
    } else if (m.type === 'models') {
      const url = m.url;
      void (url ? modelsAt(url, keys.get(url)).then((models) => [{ name: '', url, models }]) : modelsHere()).then(
        (places) => out({ type: 'models', ...(url ? { url } : {}), places }),
        (err: unknown) => out({ type: 'models', url, places: [], trouble: err instanceof Error && /^(The key|It )/.test(err.message) ? err.message : 'Nothing answers at that address.' }),
      );
    } else {
      const was = settings;
      settings = settingsFrom(m.set, settings);
      const chat = maya.run.voiceChat;
      // What she may do without asking counts from now on, for the chat that is open too.
      if (chat && was.asks !== settings.asks) void (settings.asks === 'money' ? maya.core.startHandsFree(chat) : maya.core.setApproval(chat, 'ask')).catch((err: unknown) => process.stderr.write(`${String(err)}\n`));
      if (was.asks !== settings.asks || thinker() !== thinking) void maya.run.ahead(true);
      thinking = thinker();
      maya.system.switchTo(settings.works === 'front' ? 'pause' : 'background');
      writeFileSync(`${file}.new`, JSON.stringify(settings, null, 2), { mode: 0o600 });
      renameSync(`${file}.new`, file);
      out({ type: 'settings', settings });
    }
  });
  const stop = async () => {
    off();
    log.end('quit');
    clearTimeout(soon);
    await maya.stop().catch(() => undefined);
    process.exit(0);
  };
  lines.on('close', () => void stop());
  process.on('SIGTERM', () => void stop());
  void maya.run.ahead();
  out({ type: 'ready', settings, found: VENDOR_AGENTS.filter((id) => found(DEFAULT_AGENTS[id].command)) });
}

main().catch((err: unknown) => {
  out({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
