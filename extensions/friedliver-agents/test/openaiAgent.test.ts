// The agent for OpenAI-compatible models (agent-core openaiAcp.ts), with a stand-in model that answers from a list.
// What small local models do in long tasks: say the next step and stop there, with nothing called.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as acp from '@agentclientprotocol/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { openAiAgent, promises } from '@friedliver/main/agents/openaiAcp';

type Answer = { content?: string; call?: { name: string; args: object } };
const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((f) => f()));

/** One turn with a model that gives these answers in order (the last one again and again), and what it was sent last. */
async function turn(answers: Answer[], checks = 1) {
  const asked: { role: string; content: string }[][] = [];
  let said = '';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const sent = JSON.parse(body) as { messages: { role: string; content: string }[] };
      asked.push(sent.messages);
      const a = answers[Math.min(asked.length, answers.length) - 1];
      const tool_calls = a.call ? [{ id: `c${asked.length}`, type: 'function', function: { name: a.call.name, arguments: JSON.stringify(a.call.args) } }] : undefined;
      res.end(JSON.stringify({ choices: [{ message: { content: a.content ?? '', ...(tool_calls ? { tool_calls } : {}) } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const toAgent = new TransformStream<Uint8Array, Uint8Array>();
  const toClient = new TransformStream<Uint8Array, Uint8Array>();
  const served = openAiAgent({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, model: 'stand-in', maxSteps: 20, maxTokens: 100, rpm: 0, contextChars: 40_000, checks }).connect(acp.ndJsonStream(toClient.writable, toAgent.readable));
  const reads: string[] = [];
  const conn = acp
    .client({ name: 'test' })
    .onNotification(acp.methods.client.session.update, ({ params }) => {
      const u = params.update;
      if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') said += u.content.text;
    })
    .onRequest(acp.methods.client.fs.readTextFile, ({ params }) => (reads.push(params.path), { content: 'text' }))
    .connect(acp.ndJsonStream(toAgent.writable, toClient.readable));
  closing.push(() => (conn.close(), served.close(), server.closeAllConnections(), server.close()));
  await conn.agent.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: true, writeTextFile: false } } });
  const { sessionId } = await conn.agent.request(acp.methods.agent.session.new, { cwd: process.cwd(), mcpServers: [] });
  const end = await conn.agent.request(acp.methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text: 'Read a and b' }] });
  return { end: end.stopReason, requests: asked.length, reads: reads.length, told: asked.at(-1)!.filter((m) => m.role === 'user').map((m) => m.content), answers: asked.at(-1)!.filter((m) => m.role === 'tool').map((m) => m.content), said };
}

const read = (path: string): Answer => ({ call: { name: 'read_file', args: { path } } });

describe('a model that asks the same thing over and over', () => {
  it('is told the answer has not changed, is not run again until it does something else, and goes on', async () => {
    const r = await turn([read('a'), read('a'), read('a'), read('a'), read('a'), read('b'), { content: 'Both are read.' }]);
    expect(r).toMatchObject({ end: 'end_turn', reads: 5, requests: 8 });
    expect(r.answers.filter((x) => /nothing has changed/.test(x))).toHaveLength(3);
  });

  it('never gets on: the turn ends and says the task is not finished', async () => {
    const r = await turn([read('a')]);
    expect(r).toMatchObject({ end: 'end_turn', reads: 4, requests: 8 });
    expect(r.said).toMatch(/kept repeating the same step.*not finished/);
  });
});

describe('a model that says what it will do and calls nothing', () => {
  it('is told nothing happened, and goes on when it then calls the tool', async () => {
    const r = await turn([read('a'), { content: 'I will read b.' }, { content: "Let's read b now." }, read('b'), { content: 'Both are read.' }]);
    expect(r).toMatchObject({ end: 'end_turn', reads: 2, requests: 5 });
    expect(r.told[1]).toMatch(/Before you finish/);
    expect(r.told[2]).toMatch(/called no tool, so nothing has happened/);
  });

  it('is asked three times at most, and never once checks are off', async () => {
    // The call, the check, then three times.
    expect(await turn([read('a'), { content: 'I will read b.' }])).toMatchObject({ end: 'end_turn', requests: 6 });
    expect(await turn([read('a'), { content: 'I will read b.' }], 0)).toMatchObject({ end: 'end_turn', requests: 2 });
  });

  it('a plain summary ends the turn', async () => {
    expect(await turn([read('a'), { content: 'It is done.' }])).toMatchObject({ requests: 3 });
    // As answered in the long tasks, and answers that only sound like it.
    for (const t of ['I will open Excel to start working on the CSV file.', "The page is loading. Let's wait for it to finish before proceeding.", 'Let me try again with the correct tool call.']) expect(promises(t), t).toBe(true);
    expect(promises('Reading it with system_ui_read, app “notepad++.exe”.', ['system_ui_read'])).toBe(true);
    for (const t of ['The file is saved. Let me know if you want more.', 'I will not pay for it: the order waits at the last button.', 'Done: 12 files are in four folders.']) expect(promises(t, ['system_ui_read']), t).toBe(false);
  });
});
