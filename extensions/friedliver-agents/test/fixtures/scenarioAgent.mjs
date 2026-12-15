#!/usr/bin/env node
// The agent of test/scenario.test.ts: an ACP agent FriedLiver runs like any other, whose thinking is a scripted planner
// in the test (CI has no model key). Each turn's words go to the planner at FL_SCENARIO_PLANNER (a local HTTP server
// of the test's); the planner makes its tool calls through FriedLiver's real tool path (AgentCore.bridgeCall, as the
// bridge server does for a real agent) and answers when the turn is done; that answer is said in the chat.
//
// It does not take messages during a turn (no _session/steering), like most agents: what the person says while it
// works waits in FriedLiver's queue and reaches it as app control's redirect, at its next step in an app.
import http from 'node:http';
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';

const planner = process.env.FL_SCENARIO_PLANNER ?? '';
let next = 1;
const cancels = new Map();

/** POSTs JSON and waits as long as the planner takes (minutes): no fetch timeouts here. */
function post(path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, planner);
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': data.length } }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.setTimeout(0);
    req.on('error', reject);
    req.end(data);
  });
}

const say = (client, sessionId, text) =>
  client.notify(acp.methods.client.session.update, { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } });

acp
  .agent({ name: 'scenario-planner' })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { loadSession: false, promptCapabilities: { image: false }, mcpCapabilities: { http: false } },
    authMethods: [],
    agentInfo: { name: 'scenario-planner', version: '0.0.0' },
  }))
  .onRequest(acp.methods.agent.session.new, () => ({ sessionId: `scenario-${next++}` }))
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const { sessionId } = params;
    const texts = params.prompt.filter((b) => b.type === 'text').map((b) => b.text);
    const cancelled = new Promise((resolve) => cancels.set(sessionId, () => resolve({ cancelled: true })));
    await client.notify(acp.methods.client.session.update, {
      sessionId,
      update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Planning the steps in your apps.' } },
    });
    const answer = await Promise.race([post('/turn', { sessionId, text: texts.at(-1) ?? '', context: texts.slice(0, -1) }), cancelled]).catch((err) => ({ say: `The planner failed: ${err.message}` }));
    cancels.delete(sessionId);
    if (answer.cancelled) {
      void post('/cancel', { sessionId }).catch(() => {});
      return { stopReason: 'cancelled' };
    }
    await say(client, sessionId, String(answer.say ?? 'Done.'));
    return { stopReason: 'end_turn' };
  })
  .onNotification(acp.methods.agent.session.cancel, ({ params }) => {
    cancels.get(params.sessionId)?.();
  })
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
