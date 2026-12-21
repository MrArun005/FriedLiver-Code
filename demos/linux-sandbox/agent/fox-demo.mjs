#!/usr/bin/env node
// A scripted ACP agent for a FriedLiver app-control demo: no model, no sign-in. It follows a JSON script of steps
// (FOX_DEMO_SCRIPT, or script.json beside this file), calls each FriedLiver tool through the session's own "friedliver"
// MCP server (dist/bridge.js), and tells the chat what it is doing and what came back. Values found in one tool's
// answer (a control's id) feed later steps through {name} placeholders, so nothing about the window is fixed here.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transforms } from './transforms.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Read on every prompt, so an edited script needs no restart. */
const loadScript = () => JSON.parse(readFileSync(process.env.FOX_DEMO_SCRIPT ?? path.join(here, 'script.json'), 'utf8'));
const LIMITS = { echo: Number(process.env.FOX_DEMO_ECHO_CHARS ?? 600), pauseMs: Number(process.env.FOX_DEMO_PAUSE_MS ?? 700) };
const sessions = new Map();
let nextSession = 1;
let nextRequest = 1;
const pending = new Map();

// ---- ACP over stdio: one JSON-RPC message per line ----
const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
const notify = (method, params) => send({ method, params });
const request = (method, params) =>
  new Promise((resolve, reject) => {
    const id = `fox-${nextRequest++}`;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
const update = (sessionId, u) => notify('session/update', { sessionId, update: u });
const say = (sessionId, text) => update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `${text}\n\n` } });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

let buffer = '';
process.stdin.setEncoding('utf8').on('data', (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (line) onMessage(JSON.parse(line)).catch((err) => process.stderr.write(`${err.stack}\n`));
  }
});

async function onMessage(m) {
  if (m.id !== undefined && !m.method) {
    const w = pending.get(m.id);
    pending.delete(m.id);
    if (w) (m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result));
    return;
  }
  const reply = (result) => m.id !== undefined && send({ id: m.id, result });
  const fail = (message) => m.id !== undefined && send({ id: m.id, error: { code: -32603, message } });
  switch (m.method) {
    case 'initialize':
      return reply({ protocolVersion: 1, agentCapabilities: { promptCapabilities: {}, mcpCapabilities: { http: false } }, authMethods: [], agentInfo: { name: 'fox-demo', version: '0.1.0' } });
    case 'session/new': {
      const sessionId = `fox-${nextSession++}`;
      sessions.set(sessionId, { mcp: m.params.mcpServers ?? [], cwd: m.params.cwd ?? process.cwd(), cancelled: false });
      return reply({ sessionId });
    }
    case 'session/cancel': {
      const s = sessions.get(m.params?.sessionId);
      if (s) s.cancelled = true;
      return;
    }
    case 'session/prompt':
      try {
        return reply({ stopReason: await run(m.params.sessionId) });
      } catch (err) {
        return fail(err.message);
      }
    default:
      if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: `${m.method} is not supported` } });
  }
}

// ---- The friedliver MCP server, started the way the session describes it ----
function mcpClient(server) {
  const env = { ...process.env };
  for (const v of server.env ?? []) env[v.name] = v.value;
  const child = spawn(server.command, server.args ?? [], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let id = 1;
  let buf = '';
  child.once('exit', () => {
    for (const w of waiting.values()) w.reject(new Error('The FriedLiver tools stopped.'));
    waiting.clear();
  });
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const w = waiting.get(msg.id);
      if (!w) continue;
      waiting.delete(msg.id);
      msg.error ? w.reject(new Error(msg.error.message)) : w.resolve(msg.result);
    }
  });
  const write = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  return {
    request: (method, params) => new Promise((resolve, reject) => { const n = id++; waiting.set(n, { resolve, reject }); write({ id: n, method, params }); }),
    notify: (method, params) => write({ method, params }),
    close: () => { child.stdin.end(); child.kill(); },
  };
}

/** {name} in any string of a step, from what earlier steps found. */
function fill(value, vars) {
  if (typeof value === 'string') {
    const out = value.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
    // "#num:123": a number once filled in (a window id the tool schema takes as an integer).
    const num = /^#num:(-?\d+)$/.exec(out);
    return num ? Number(num[1]) : out;
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, vars)]));
  return value;
}

async function run(sessionId) {
  const s = sessions.get(sessionId);
  s.cancelled = false;
  const server = s.mcp.find((x) => x.name === 'friedliver' && typeof x.command === 'string');
  if (!server) {
    await say(sessionId, 'This session has no FriedLiver tools, so I can’t drive any app.');
    return 'end_turn';
  }
  const SCRIPT = loadScript();
  const mcp = mcpClient(server);
  const vars = { workspace: s.cwd, ...(SCRIPT.vars ?? {}) };
  try {
    await mcp.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fox-demo', version: '0.1.0' } });
    mcp.notify('notifications/initialized');
    for (const [i, raw] of SCRIPT.steps.entries()) {
      if (s.cancelled) return 'cancelled';
      const step = fill(raw, vars);
      if (step.say) await say(sessionId, step.say);
      if (step.transform) {
        const fn = transforms[step.transform];
        if (!fn) throw new Error(`No transform named ${step.transform}.`);
        const out = fn(String(vars[step.from] ?? ''), vars);
        vars[step.into] = out.value;
        if (out.vars) Object.assign(vars, out.vars);
        if (out.say) vars[`${step.into}Say`] = out.say;
        if (out.say) await say(sessionId, out.say);
        continue;
      }
      if (step.wait) {
        // A pause the script asks for (a page loading, a server starting), in ms.
        await pause(Number(step.wait));
        continue;
      }
      if (step.writeFile) {
        // Write a file through FriedLiver's own ACP file access, as a model's Write tool does.
        const toolCallId = `fox-write-${i}`;
        await update(sessionId, { sessionUpdate: 'tool_call', toolCallId, title: step.title ?? `Write ${step.writeFile}`, kind: 'edit', status: 'in_progress', locations: [{ path: step.writeFile }] });
        try {
          await request('fs/write_text_file', { sessionId, path: step.writeFile, content: String(step.content ?? vars[step.from] ?? '') });
          await update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
        } catch (err) {
          await update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed' });
          await say(sessionId, `I couldn’t write ${step.writeFile}, so I stopped here: ${err.message}`);
          return 'end_turn';
        }
        continue;
      }
      if (step.waitFile) {
        // Until a file exists (a command in a terminal finished making it), read through ACP; up to timeoutMs.
        const until = Date.now() + Number(step.timeoutMs ?? 120000);
        let there = false;
        while (!there && Date.now() < until && !s.cancelled) {
          try { await request('fs/read_text_file', { sessionId, path: step.waitFile, limit: 1 }); there = true; } catch { await pause(Number(step.everyMs ?? 2000)); }
        }
        if (!there) { await say(sessionId, `${step.waitFile} never appeared, so I stopped here.`); return 'end_turn'; }
        continue;
      }
      if (step.readFile) {
        // Read a workspace file through FriedLiver's own ACP file access (the editor checks the path), not through an app.
        const toolCallId = `fox-read-${i}`;
        await update(sessionId, { sessionUpdate: 'tool_call', toolCallId, title: step.title ?? `Read ${step.readFile}`, kind: 'read', status: 'in_progress', locations: [{ path: step.readFile }] });
        try {
          const { content } = await request('fs/read_text_file', { sessionId, path: step.readFile });
          vars[step.save] = content;
          await update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
        } catch (err) {
          await update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed' });
          await say(sessionId, `I couldn’t read ${step.readFile}, so I stopped here: ${err.message}`);
          return 'end_turn';
        }
        continue;
      }
      if (!step.tool) continue;
      const toolCallId = `fox-call-${i}`;
      await update(sessionId, { sessionUpdate: 'tool_call', toolCallId, title: step.title ?? step.tool, kind: 'other', status: 'in_progress', rawInput: step.args });
      let text;
      let ok;
      try {
        const t0 = Date.now();
        const result = await mcp.request('tools/call', { name: step.tool, arguments: step.args ?? {} });
        if (process.env.FOX_DEMO_TIMING) (await import('node:fs')).appendFileSync(process.env.FOX_DEMO_TIMING, `${new Date(t0).toISOString()} ${Date.now() - t0}ms ${step.tool} ${step.title ?? ''}\n`);
        text = (result.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
        ok = !result.isError;
      } catch (err) {
        text = err.message;
        ok = false;
      }
      await update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: ok ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: text.slice(0, LIMITS.echo) } }] });
      if (step.save) vars[step.save] = text;
      for (const [name, pattern] of Object.entries(step.find ?? {})) {
        const m = new RegExp(pattern, 'm').exec(text);
        if (m) vars[name] = m[1];
        else if (step.check && !step.optional) {
          await say(sessionId, `${step.title ?? step.tool}: I didn’t find what I was checking for, so I stopped here.\n\`\`\`\n${text.slice(0, LIMITS.echo)}\n\`\`\``);
          return 'end_turn';
        }
      }
      if (!ok && !step.optional) {
        await say(sessionId, `${step.tool} didn’t work, so I stopped here: ${text.slice(0, LIMITS.echo)}`);
        return 'end_turn';
      }
      if (step.echo) await say(sessionId, `${step.echo}\n\`\`\`\n${text.slice(0, LIMITS.echo)}\n\`\`\``);
      await pause(LIMITS.pauseMs);
    }
    if (SCRIPT.done) await say(sessionId, fill(SCRIPT.done, vars));
    return 'end_turn';
  } finally {
    mcp.close();
  }
}
