// Maya's engine as her own app starts it (maya-app): `node maya.js --root <scripts and helpers> --data <her folder>`.
// It ends when the app closes its input.
import { execFile } from 'node:child_process';
import { accessSync, constants, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { systemSettings } from '../host/system';
import { voiceModel } from '../shared/voiceModel';
import { startMaya } from './maya';
import { answerOf, cardsOf, parseToMaya, settingsFrom, stepsOf, type Card, type MayaSettings } from './wire';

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

  const maya = await startMaya({
    root, data, cards: true, link: false,
    settings: () => systemSettings((key) => ({ globalValue: own(key) })),
    small: () => settings.small,
    model: (core, text) => voiceModel('fast', settings.agent, core.modelsOf(settings.agent), text),
    get agent() { return settings.agent; },
    heard: (m) => out({ type: 'said', message: m }),
    log: (line) => void process.stderr.write(`${line}\n`),
  });
  let shown = '';
  let soon: NodeJS.Timeout | undefined;
  /** What the window shows is made from the chat as it is, so nothing it shows can be out of date. */
  const show = () => {
    soon = undefined;
    const state = maya.core.snapshot;
    const chat = maya.run.voiceChat ? maya.core.chat(maya.run.voiceChat) : undefined;
    const cards: Card[] = state.chats.flatMap((c) => cardsOf(state, c));
    const view = JSON.stringify({ type: 'view', busy: !!chat?.busy || cards.length > 0, cards, steps: chat ? stepsOf(chat) : [], answer: chat ? answerOf(chat) : '' });
    if (view === shown) return;
    shown = view;
    process.stdout.write(`${view}\n`);
  };
  const off = maya.core.onAction(() => (soon ??= setTimeout(show, 50)));
  const answer = (id: string, allow: boolean, values: Parameters<typeof maya.core.answerQuestion>[2]) => {
    const state = maya.core.snapshot;
    const card = state.chats.flatMap((c) => cardsOf(state, c)).find((c) => c.id === id);
    if (!card) return;
    if (card.kind === 'bridge') return maya.core.answerBridge(id, allow ? 'allow' : 'deny', true);
    if (card.kind === 'command') return maya.core.decideCommand(id, allow);
    if (card.kind === 'review') return maya.core.decideReview(id, allow);
    if (card.kind === 'question') return maya.core.answerQuestion(id, allow ? 'accept' : 'decline', values ?? {});
    const item = state.chats.flatMap((c) => c.items).find((i) => i.kind === 'permission' && i.requestId === id);
    const pick = item?.kind === 'permission' ? item.options.find((x) => x.kind === (allow ? 'allow_once' : 'reject_once')) : undefined;
    return maya.core.answerPermission(id, pick?.optionId ?? null);
  };
  let said = 0;
  const lines = readline.createInterface({ input: process.stdin });
  lines.on('line', (line) => {
    const m = parseToMaya(line);
    if (!m) return;
    if (m.type === 'ask') {
      maya.system.warm();
      void maya.run.take({ type: 'final', utterance: `own-${++said}`, seq: 0, text: m.text, ago: 60_000, ...(m.front ? { front: m.front } : {}) });
    } else if (m.type === 'stop') void maya.run.take({ type: 'stop' });
    else if (m.type === 'new') void maya.run.take({ type: 'final', utterance: `own-${++said}`, seq: 0, text: 'new chat', ago: 60_000 });
    else if (m.type === 'answer') answer(m.id, m.allow, m.values);
    else {
      settings = settingsFrom(m.set, settings);
      maya.system.switchTo(settings.works === 'front' ? 'pause' : 'background');
      writeFileSync(`${file}.new`, JSON.stringify(settings, null, 2), { mode: 0o600 });
      renameSync(`${file}.new`, file);
      out({ type: 'settings', settings });
    }
  });
  const stop = async () => {
    off();
    clearTimeout(soon);
    await maya.stop().catch(() => undefined);
    process.exit(0);
  };
  lines.on('close', () => void stop());
  process.on('SIGTERM', () => void stop());
  out({ type: 'ready', settings, found: { claude: found('claude-agent-acp'), codex: found('codex-acp') } });
}

main().catch((err: unknown) => {
  out({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
