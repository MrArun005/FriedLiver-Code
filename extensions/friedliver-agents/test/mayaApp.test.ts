// Maya's engine as her own app runs it: the built script in a plain Node, a pretend agent in Claude's place, and only the lines between them.
import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, type BuildOptions } from 'esbuild';
import { afterEach, beforeAll, expect, it } from 'vitest';
import type { ChatView } from '../src/shared/model';
import { cardsOf, parseToMaya, settingsFrom } from '../src/standalone/wire';

const here = path.join(__dirname, '..');
let dir = '';
let child: ChildProcess | undefined;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'fl-maya-app-'));
  const core = path.resolve(here, '../../agent-core');
  const shared = { bundle: true, platform: 'node' as const, format: 'cjs' as const, logLevel: 'silent' as const, absWorkingDir: here, nodePaths: [path.join(here, 'node_modules')], alias: { '@friedliver/main': path.join(core, 'main') } } satisfies BuildOptions;
  await Promise.all([
    build({ ...shared, entryPoints: ['src/standalone/main.ts'], outfile: path.join(dir, 'dist', 'maya.js') }),
    build({ ...shared, entryPoints: ['src/bridge/server.ts'], outfile: path.join(dir, 'dist', 'bridge.js') }),
    build({ ...shared, entryPoints: [path.join(core, 'demo/fakeAgent.mjs')], outfile: path.join(dir, 'agent.js') }),
  ]);
  const agent = path.join(dir, 'claude-agent-acp');
  writeFileSync(agent, `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'agent.js')}"\n`);
  chmodSync(agent, 0o755);
}, 60_000);
afterEach(() => void child?.kill());

type Line = { type: string; busy?: boolean; cards?: { id: string; kind: string; title: string; detail: string; hold: boolean; fields?: { key: string; options?: { value: string }[] }[] }[]; answer?: string; message?: { type: string; text?: string }; settings?: object };

function start() {
  const data = mkdtempSync(path.join(os.tmpdir(), 'fl-maya-data-'));
  const c = (child = spawn(process.execPath, [path.join(dir, 'dist', 'maya.js'), '--root', dir, '--data', data], {
    env: { ...process.env, HOME: data, SHELL: '/bin/sh', PATH: `${dir}:${process.env.PATH}` }, stdio: ['pipe', 'pipe', 'pipe'],
  }));
  const lines: Line[] = [];
  let err = '';
  c.stderr!.on('data', (d: Buffer) => (err += d.toString()));
  let rest = '';
  c.stdout!.on('data', (d: Buffer) => {
    const parts = (rest + d.toString()).split('\n');
    rest = parts.pop()!;
    for (const p of parts) lines.push(JSON.parse(p) as Line);
  });
  const until = async (is: (l: Line) => unknown, from = 0): Promise<Line> => {
    for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((r) => setTimeout(r, 30))) {
      const found = lines.slice(from).find(is);
      if (found) return found;
    }
    throw new Error(`Not said in time. Said: ${lines.slice(-6).map((l) => JSON.stringify(l).slice(0, 500)).join('\n')}\n${err.slice(-1500)}`);
  };
  return { c, data, lines, until, tell: (o: object) => void c.stdin!.write(`${JSON.stringify(o)}\n`) };
}

it.skipIf(process.platform === 'win32')('asks, shows the card, goes on with the click, remembers what was chosen, stops, and ends with its app', async () => {
  const m = start();
  expect((await m.until((l) => l.type === 'ready')).settings).toMatchObject({ agent: 'claude', asks: 'steps' });
  m.tell({ type: 'ask', text: 'hello there' });
  await m.until((l) => l.type === 'view' && !l.busy && l.answer?.includes('You said'));
  m.tell({ type: 'ask', text: 'ask-user' });
  const card = (await m.until((l) => l.cards?.length)).cards![0];
  expect(card).toMatchObject({ kind: 'question', hold: false });
  expect(card.fields?.[0].options?.length).toBeGreaterThan(1);
  const from = m.lines.length;
  // What is not a card's own id, or not a plain true, allows nothing.
  m.tell({ type: 'answer', id: 'other', allow: true });
  const field = card.fields![0];
  m.tell({ type: 'answer', id: card.id, allow: true, values: { [field.key]: field.options![1].value } });
  await m.until((l) => l.type === 'view' && !l.cards?.length && !l.busy && l.answer?.includes(field.options![1].value), from);
  m.tell({ type: 'settings', set: { asks: 'money', works: 'background', agent: 'nobody' } });
  const now = { agent: 'claude', asks: 'money', works: 'background', small: true };
  expect((await m.until((l) => l.type === 'settings')).settings).toEqual(now);
  expect(JSON.parse(readFileSync(path.join(m.data, 'settings.json'), 'utf8'))).toEqual(now);
  m.tell({ type: 'ask', text: 'wait' });
  await m.until((l) => l.type === 'view' && l.busy, m.lines.length);
  m.tell({ type: 'stop' });
  await m.until((l) => l.message?.type === 'stopped', from);
  const ended = new Promise((r) => m.c.once('exit', r));
  m.c.stdin!.end();
  expect(await ended).toBe(0);
}, 60_000);

it('a payment is a card to hold, and only a true that is a true allows', () => {
  const chat = { id: 'c', title: 't', items: [{ kind: 'bridge', requestId: 'r', tool: 'system_ui_act', target: { system: 'Chrome' }, text: 'Press Pay', state: 'awaiting', money: true, moneyLine: 'Pay · ₹499 · Shop' }] } as unknown as ChatView;
  expect(cardsOf({ chats: [chat] }, chat)).toEqual([{ id: 'r', kind: 'bridge', title: 'Pay · ₹499 · Shop', detail: 'Press Pay', hold: true, money: true }]);
  expect(parseToMaya('{"type":"answer","id":"r","allow":"true"}')).toMatchObject({ allow: false });
  for (const bad of ['', '[]', '{"type":"ask","text":" "}', '{"type":"answer"}', 'null']) expect(parseToMaya(bad), bad).toBeNull();
  expect(settingsFrom({ asks: 'never', small: 'no' })).toMatchObject({ asks: 'steps', small: true });
});
