// Maya's engine as her own app runs it: the built script in a plain Node, a pretend agent in Claude's place, and only the lines between them.
import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { build, type BuildOptions } from 'esbuild';
import { afterEach, beforeAll, expect, it } from 'vitest';
import type { ChatView } from '../src/shared/model';
import { modelUrl } from '../src/standalone/models';
import { cardsOf, parseToMaya, settingsFrom, stepsOf } from '../src/standalone/wire';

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
    build({ ...shared, entryPoints: [path.join(core, 'main/agents/openaiAcpMain.ts')], outfile: path.join(dir, 'dist', 'openai-agent.js') }),
    build({ ...shared, entryPoints: [path.join(core, 'demo/fakeAgent.mjs')], outfile: path.join(dir, 'agent.js') }),
  ]);
  const win = process.platform === 'win32';
  const agent = path.join(dir, win ? 'claude-agent-acp.cmd' : 'claude-agent-acp');
  writeFileSync(agent, win ? `@"${process.execPath}" "${path.join(dir, 'agent.js')}"\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'agent.js')}"\n`);
  chmodSync(agent, 0o755);
}, 60_000);
// Ended as her app ends her, which ends her own helpers too: one killed here leaves Windows' PowerShell compiling in the
// temporary folder that goes next.
afterEach(async () => {
  const c = child;
  child = undefined;
  if (!c || c.exitCode !== null || c.signalCode) return;
  const ended = new Promise<boolean>((r) => c.once('exit', () => r(true)));
  c.stdin!.end();
  if (await Promise.race([ended, new Promise<boolean>((r) => setTimeout(() => r(false), 10_000))])) return;
  c.kill();
  throw new Error('She did not end with her app.');
}, 20_000);

type Line = { type: string; busy?: boolean; cards?: { id: string; kind: string; title: string; detail: string; hold: boolean; fields?: { key: string; options?: { value: string }[] }[] }[]; answer?: string; message?: { type: string; text?: string }; settings?: object; found?: string[]; places?: { models: string[] }[]; trouble?: string; next?: { id: string; text: string }[]; asked?: string };

function start(more: NodeJS.ProcessEnv = {}) {
  const data = mkdtempSync(path.join(os.tmpdir(), 'fl-maya-data-'));
  const c = (child = spawn(process.execPath, [path.join(dir, 'dist', 'maya.js'), '--root', dir, '--data', data], {
    env: { ...process.env, HOME: data, USERPROFILE: data, SHELL: '/bin/sh', PATH: `${dir}${path.delimiter}${process.env.PATH}`, ...more }, stdio: ['pipe', 'pipe', 'pipe'],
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

it('asks, shows the card, goes on with the click, remembers what was chosen, stops, and ends with its app', async () => {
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

it('a step is said in words, never by its tool’s code name', () => {
  const tool = (id: string, title: string, input?: object) => ({ kind: 'tool', id, title, status: 'completed', locations: [], ...(input ? { input: JSON.stringify(input) } : {}) });
  const chat = { id: 'c', title: 't', items: [
    { kind: 'user', id: 'u', text: 'play it' }, tool('1', 'mcp__friedliver__system_open', { app: 'Chrome' }), tool('2', 'friedliver: task_checkpoint'), tool('3', 'Open Calendar'),
  ] } as unknown as ChatView;
  expect(stepsOf({ chats: [chat] }, chat).map((s) => s.title)).toEqual(['Opened Chrome', 'Task checkpoint', 'Open Calendar']);
});

it('thinks with a model at any address, its key sent only there and kept in no file', async () => {
  const keys: (string | undefined)[] = [];
  const server = http.createServer((req, res) => {
    keys.push(req.headers.authorization);
    if (req.headers.authorization !== 'Bearer k-1') return void res.writeHead(401).end();
    if (req.url === '/v1/models') return void res.end(JSON.stringify({ data: [{ id: 'small-one' }, { id: 'text-embed' }] }));
    req.resume().on('end', () => res.end(JSON.stringify({ choices: [{ message: { content: 'Said by the small one in FriedLiver.' } }] })));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  try {
    const m = start();
    expect((await m.until((l) => l.type === 'ready')).found).toContain('claude');
    m.tell({ type: 'models', url });
    expect((await m.until((l) => l.type === 'models')).trouble).toBe('The key was not accepted.');
    m.tell({ type: 'key', url, key: 'k-1' });
    m.tell({ type: 'models', url });
    expect((await m.until((l) => l.type === 'models' && l.places?.length)).places![0].models).toEqual(['small-one']);
    m.tell({ type: 'settings', set: { agent: 'own', own: { url, model: 'small-one' } } });
    await m.until((l) => l.type === 'settings');
    m.tell({ type: 'ask', text: 'hello' });
    await m.until((l) => l.type === 'view' && l.answer === 'Said by the small one in Maya.');
    expect(readFileSync(path.join(m.data, 'settings.json'), 'utf8')).not.toContain('k-1');
  } finally {
    server.closeAllConnections();
    server.close();
  }
}, 60_000);

it('an address is https, or on this computer or the home network', () => {
  for (const ok of ['https://openrouter.ai/api/v1/', 'http://localhost:1234/v1', 'http://192.168.1.9:11434/v1/models']) expect(modelUrl(ok), ok).toMatch(/\/v1$/);
  for (const bad of ['http://example.com/v1', 'file:///etc/passwd', 'https://a:b@c.com/v1', 'http://127.0.0.1.evil.com/v1', 'nothing', 5]) expect(modelUrl(bad), String(bad)).toBeUndefined();
  expect(settingsFrom({ agent: 'own' }).agent).toBe('claude');
  expect(parseToMaya('{"type":"models","url":"http://example.com"}')).toBeNull();
});

it('shows what she said by herself, not what the last chat answered', async () => {
  const m = start();
  await m.until((l) => l.type === 'ready');
  m.tell({ type: 'ask', text: 'tell me a story' });
  await m.until((l) => l.type === 'view' && !l.busy && !!l.answer?.includes('tell me a story'));
  const from = m.lines.length;
  m.tell({ type: 'ask', text: 'new chat' });
  const now = await m.until((l) => l.type === 'view' && !!l.answer && !l.answer.includes('tell me a story'), from);
  expect([now.asked, now.answer]).toEqual(['new chat', 'New chat. What should I do?']);
}, 60_000);

it('works on one thing, and keeps a list of the rest', async () => {
  const m = start();
  await m.until((l) => l.type === 'ready');
  m.tell({ type: 'ask', text: 'ask-user' });
  const card = (await m.until((l) => l.cards?.length)).cards![0];
  m.tell({ type: 'answer', id: card.id, allow: false });
  await m.until((l) => l.type === 'said' && l.message?.type === 'done');
  const then = m.lines.length;
  m.tell({ type: 'ask', text: 'wait' });
  await m.until((l) => l.type === 'view' && !!l.busy && l.asked === 'wait', then);
  m.tell({ type: 'ask', text: 'after that find the newest PDF' });
  m.tell({ type: 'ask', text: 'then play some calm jazz' });
  m.tell({ type: 'ask', text: 'how is it going?' });
  const two = await m.until((l) => l.type === 'view' && l.next?.length === 2);
  expect(two.next!.map((n) => n.text)).toEqual(['find the newest PDF', 'play some calm jazz']);
  expect(two.asked).toBe('wait');
  m.tell({ type: 'drop', id: two.next![1].id });
  const from = m.lines.length;
  m.tell({ type: 'ask', text: 'use the blue one' });
  await m.until((l) => l.type === 'view' && l.asked === 'find the newest PDF' && l.next?.length === 0 && !l.busy && !!l.answer?.includes('newest PDF'), from);
}, 60_000);

it.skipIf(process.platform === 'win32')('never says Done where its agent could not even start', async () => {
  const m = start({ PATH: `/nowhere:${process.env.PATH}` });
  await m.until((l) => l.type === 'ready');
  m.tell({ type: 'settings', set: { asks: 'money' } });
  m.tell({ type: 'ask', text: 'set my chair to dark blue' });
  await m.until((l) => l.type === 'said' && l.message?.type === 'error');
  expect(m.lines.filter((l) => l.type === 'said' && /done/i.test(JSON.stringify(l)))).toEqual([]);
  expect(readFileSync(path.join(m.data, 'logs', 'requests.csv'), 'utf8')).toContain('set my chair to dark blue,,error,');
}, 30_000);

it('the small brain of Windows and Linux does a quick request at once, and what it makes up does nothing', async () => {
  const asked: { prompt: string; grammar?: string }[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d: Buffer) => (body += d.toString())).on('end', () => {
      if (req.headers.authorization !== `Bearer ${'ab'.repeat(24)}`) return void res.writeHead(401).end();
      const o = JSON.parse(body) as { prompt: string; grammar?: string };
      asked.push(o);
      res.end(JSON.stringify({ content: o.prompt.includes('nicer') ? 'quit chrome' : 'scroll down' }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-maya-brain-')), 'address.json');
  writeFileSync(file, JSON.stringify({ port: (server.address() as AddressInfo).port, key: 'ab'.repeat(24), before: 'B<', after: '>A', body: { grammar: 'g' } }));
  try {
    const m = start({ MAYA_BRAIN: file });
    await m.until((l) => l.type === 'ready');
    m.tell({ type: 'ask', text: 'this page could be nicer' });
    await m.until((l) => l.type === 'view' && !l.busy && l.answer?.includes('You said'));
    expect(asked).toEqual([{ grammar: 'g', prompt: 'B<this page could be nicer>A' }]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}, 60_000);
