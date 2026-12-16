#!/usr/bin/env node
// Relay agent: FriedLiver sees an ordinary ACP agent. Its "brain" is whoever writes command files into RT/cmd.
// Each command is {tool, args} (a FriedLiver MCP tool call), {say: text}, or {end: true}.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';

const RT = process.env.RELAY_DIR || path.join(os.tmpdir(), 'fl-relay-rt');
const POLL_MS = Number(process.env.RELAY_POLL_MS || 250);
for (const d of ['cmd', 'done', 'out']) mkdirSync(path.join(RT, d), { recursive: true });
const log = (o) => appendFileSync(path.join(RT, 'log.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n');

const sessions = new Map();
let seq = 0;

function stdioMcp(server) {
  const env = { ...process.env };
  for (const v of server.env ?? []) env[v.name] = v.value;
  const child = spawn(server.command, server.args ?? [], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.on('data', (d) => log({ mcpStderr: String(d).slice(0, 400) }));
  const waiting = new Map(); let id = 1; let buf = '';
  child.stdout.setEncoding('utf8').on('data', (c) => {
    buf += c; let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      const w = m.id !== undefined && waiting.get(m.id);
      if (!w) continue;
      waiting.delete(m.id);
      m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result);
    }
  });
  const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  return {
    request: (method, params) => new Promise((resolve, reject) => { const i = id++; waiting.set(i, { resolve, reject }); send({ id: i, method, params }); }),
    notify: (method, params) => send({ method, params }),
  };
}

async function mcpFor(sessionId) {
  const s = sessions.get(sessionId);
  if (s.mcp) return s.mcp;
  const server = s.servers.find((x) => x.name === 'friedliver' && typeof x.command === 'string');
  if (!server) throw new Error('no FriedLiver stdio MCP server in this session: ' + JSON.stringify(s.servers.map((x) => ({ name: x.name, type: x.type }))));
  const mcp = stdioMcp(server);
  await mcp.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'relay', version: '0.0.1' } });
  mcp.notify('notifications/initialized');
  const tools = await mcp.request('tools/list', {});
  writeFileSync(path.join(RT, 'tools.json'), JSON.stringify(tools, null, 1));
  s.mcp = mcp;
  return mcp;
}

const update = (client, sessionId, u) => client.notify(acp.methods.client.session.update, { sessionId, update: u });
const say = (client, sessionId, text) => update(client, sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });

async function nextCommand(sessionId) {
  for (;;) {
    const s = sessions.get(sessionId);
    if (s.cancelled) return { end: true, cancelled: true };
    const files = readdirSync(path.join(RT, 'cmd')).filter((f) => f.endsWith('.json')).sort();
    if (files.length) {
      const f = files[0];
      const c = JSON.parse(readFileSync(path.join(RT, 'cmd', f), 'utf8'));
      renameSync(path.join(RT, 'cmd', f), path.join(RT, 'done', f));
      return { ...c, file: f };
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

acp
  .agent({ name: 'relay-agent' })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { loadSession: false, promptCapabilities: { image: false }, mcpCapabilities: { http: false } },
    authMethods: [],
    agentInfo: { name: 'relay-agent', version: '0.0.1' },
  }))
  .onRequest(acp.methods.agent.session.new, ({ params }) => {
    const sessionId = `relay-${Date.now()}`;
    sessions.set(sessionId, { servers: params.mcpServers ?? [], cwd: params.cwd, systemAppend: params._meta?.systemPrompt?.append });
    writeFileSync(path.join(RT, 'session.json'), JSON.stringify({ sessionId, cwd: params.cwd, servers: (params.mcpServers ?? []).map((m) => ({ name: m.name, command: m.command, type: m.type })), systemAppend: params._meta?.systemPrompt?.append }, null, 1));
    log({ event: 'session/new', sessionId });
    return { sessionId };
  })
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const { sessionId } = params;
    const s = sessions.get(sessionId); s.cancelled = false;
    const text = params.prompt.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    writeFileSync(path.join(RT, 'prompt.txt'), text);
    log({ event: 'prompt', text });
    try { await mcpFor(sessionId); } catch (e) { log({ mcpError: String(e) }); }
    for (;;) {
      const c = await nextCommand(sessionId);
      if (c.end) { log({ event: 'end', cancelled: !!c.cancelled }); return { stopReason: c.cancelled ? 'cancelled' : 'end_turn' }; }
      if (c.say) { await say(client, sessionId, c.say); writeFileSync(path.join(RT, 'out', c.file), JSON.stringify({ ok: true })); continue; }
      if (c.write) {
        const callId = `relay-${++seq}`; const t0 = Date.now();
        const abs = path.isAbsolute(c.write.path) ? c.write.path : path.join(sessions.get(sessionId).cwd, c.write.path);
        let oldText = null; try { oldText = readFileSync(abs, 'utf8'); } catch {}
        const call = { toolCallId: callId, title: c.title ?? `Write ${path.basename(abs)}`, kind: 'edit', status: 'pending', locations: [{ path: abs }], content: [{ type: 'diff', path: abs, oldText, newText: c.write.content }], rawInput: { file_path: abs } };
        await update(client, sessionId, { sessionUpdate: 'tool_call', ...call });
        let allowed = true, outcome;
        if (!c.noAsk) {
          try {
            const r = await client.request(acp.methods.client.session.requestPermission, { sessionId, toolCall: call, options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }] });
            outcome = r?.outcome; allowed = r?.outcome?.outcome === 'selected' && r.outcome.optionId === 'allow';
          } catch (e) { outcome = String(e); allowed = false; }
        }
        let out;
        if (allowed) {
          try { await client.request(acp.methods.client.fs.writeTextFile, { sessionId, path: abs, content: c.write.content }); out = { ok: true, ms: Date.now() - t0, content: [{ type: 'text', text: `wrote ${abs} (${c.write.content.length} chars)` }] }; }
          catch (e) { out = { ok: false, ms: Date.now() - t0, error: String(e) }; }
        } else out = { ok: false, ms: Date.now() - t0, content: [{ type: 'text', text: `not allowed: ${JSON.stringify(outcome)}` }] };
        await update(client, sessionId, { sessionUpdate: 'tool_call_update', toolCallId: callId, status: out.ok ? 'completed' : 'failed' });
        writeFileSync(path.join(RT, 'out', c.file), JSON.stringify(out)); log({ event: 'write', path: abs, ok: out.ok });
        continue;
      }
      const callId = `relay-${++seq}`;
      await update(client, sessionId, { sessionUpdate: 'tool_call', toolCallId: callId, title: `${c.tool} ${JSON.stringify(c.args).slice(0, 120)}`, kind: 'other', status: 'in_progress', rawInput: c.args });
      const t0 = Date.now();
      let out;
      try {
        const mcp = await mcpFor(sessionId);
        const r = await mcp.request('tools/call', { name: c.tool, arguments: c.args ?? {} });
        out = { ok: !r.isError, ms: Date.now() - t0, content: r.content };
      } catch (e) { out = { ok: false, ms: Date.now() - t0, error: String(e) }; }
      await update(client, sessionId, { sessionUpdate: 'tool_call_update', toolCallId: callId, status: out.ok ? 'completed' : 'failed' });
      writeFileSync(path.join(RT, 'out', c.file), JSON.stringify(out));
      log({ event: 'tool', tool: c.tool, ok: out.ok, ms: out.ms });
    }
  })
  .onNotification(acp.methods.agent.session.cancel, ({ params }) => { const s = sessions.get(params.sessionId); if (s) s.cancelled = true; })
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
