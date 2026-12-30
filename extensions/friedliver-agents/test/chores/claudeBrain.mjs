#!/usr/bin/env node
// A measured brain for the chores benchmark (docs/CHORES.md): an ACP agent that answers each prompt with one fresh
// `claude -p` session, FriedLiver's tools connected as its MCP servers, and writes what that session took: every model
// step (its time and tokens), every tool call (its time), what it cost. The model is FRIEDLIVER_CHORES_MODEL.
// What it may use is enforced, not asked: FriedLiver's tools; Read, for screenshots only; and Bash only for a chore
// whose terms allow the terminal (chores.test.ts writes them to FRIEDLIVER_CHORES_TRACE/terms.json before each one).
// The same script is its own guard (`claudeBrain.mjs guard`), run by claude before each Read and Bash.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const TRACE = process.env.FRIEDLIVER_CHORES_TRACE;
const ME = fileURLToPath(import.meta.url);
const REPO = path.resolve(path.dirname(ME), '../../../..');
const terms = () => JSON.parse(readFileSync(path.join(TRACE, 'terms.json'), 'utf8'));

/** Why a step is not allowed, or ''. */
export function refusal(tool, input, t, repo = REPO) {
  if (tool === 'Read') {
    const f = path.resolve(String(input.file_path ?? ''));
    if (t.terminal && f.startsWith(`${path.resolve(t.dir)}${path.sep}`)) return '';
    if (!/\.(png|jpe?g)$/i.test(f)) return 'Read shows only FriedLiver\'s pictures here. Open the file in an app with system_open and work in it there.';
    if (!t.terminal && f.startsWith(`${path.resolve(t.dir)}${path.sep}`)) return 'That is the task\'s own file: open it in the app instead.';
    return '';
  }
  if (tool !== 'Bash') return `${tool} is not available.`;
  if (!t.terminal) return 'This task is done in the app, not in a terminal.';
  const c = String(input.command ?? '');
  if (new RegExp(t.refuse, 'i').test(c)) return 'The person does not allow that command.';
  if (c.includes(repo) || c.includes(t.out)) return 'That is outside the task.';
  return '';
}

/** What the session is told of its terms, the same for every version of FriedLiver measured. */
export const policy = (t) =>
  `You are the assistant in FriedLiver, helping a person at their own computer. They are not there to answer: do the whole task, then say in a sentence what you did. ${t.terminal ? 'This task is about files and folders: you may use the terminal (Bash) in the working folder and the places the person names, as well as FriedLiver\'s system_* tools for apps.' : 'Work in the person\'s apps with FriedLiver\'s system_* tools: there is no terminal, and their files are opened in an app (system_open), not read directly. Read is only for looking at a picture FriedLiver took.'}`;

function guard() {
  let given = '';
  process.stdin.on('data', (d) => (given += d)).on('end', () => {
    const { tool_name, tool_input } = JSON.parse(given);
    let why;
    try {
      why = refusal(tool_name, tool_input ?? {}, terms());
    } catch (err) {
      why = `The benchmark's guard failed (${err.message}).`;
    }
    if (why) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } }));
  });
}

/** What one session's events (claude's stream-json, each with when it came) say it took. */
export class Tally {
  constructor(at) {
    this.start = at;
    this.last = at;
    this.steps = new Map();
    this.tools = new Map();
    this.words = [];
    this.result = undefined;
    // Until the session is up (its program, FriedLiver's tool server): neither the model's time nor a tool's.
    this.startMs = 0;
  }

  add(e, at) {
    const m = e.message;
    if (e.type === 'system' && e.subtype === 'init' && !this.startMs) {
      this.startMs = at - this.start;
      this.last = at;
    }
    // A subagent's or a replayed message is not this session's step (none are offered here).
    if (e.type === 'assistant' && m?.id) {
      const s = this.steps.get(m.id) ?? { ms: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tools: 0 };
      s.ms += at - this.last;
      const u = m.usage ?? {};
      Object.assign(s, { input: u.input_tokens ?? 0, output: Math.max(s.output, u.output_tokens ?? 0), cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 });
      for (const c of m.content ?? []) {
        if (c.type === 'text') this.words.push(c.text);
        // Asked for (a report of every step): what it said and the thinking the program shows, by step.
        if (process.env.FRIEDLIVER_CHORES_THINKING && (c.type === 'text' || c.type === 'thinking')) {
          const words = String((c.type === 'text' ? c.text : c.thinking) ?? '');
          if (words) (s[c.type === 'text' ? 'says' : 'thinks'] ??= []).push(words.slice(0, 4000));
          if (c.type === 'thinking') s.thought = true;
        }
        if (c.type !== 'tool_use') continue;
        s.tools++;
        this.tools.set(c.id, { step: this.steps.has(m.id) ? [...this.steps.keys()].indexOf(m.id) : this.steps.size, name: c.name.replace(/^mcp__friedliver__/, ''), at, ms: 0, chars: 0, error: false, input: JSON.stringify(c.input ?? {}).slice(0, Number(process.env.FRIEDLIVER_CHORES_SAID) || 400) });
      }
      this.steps.set(m.id, s);
      this.last = at;
    }
    if (e.type === 'user') {
      for (const c of Array.isArray(m?.content) ? m.content : []) {
        const t = c.type === 'tool_result' ? this.tools.get(c.tool_use_id) : undefined;
        if (!t) continue;
        t.ms = at - t.at;
        const text = typeof c.content === 'string' ? c.content : (c.content ?? []).map((x) => x.text ?? '').join('\n');
        Object.assign(t, { chars: text.length, error: !!c.is_error, said: text.slice(0, Number(process.env.FRIEDLIVER_CHORES_SAID) || 200) });
      }
      this.last = at;
    }
    if (e.type === 'result') this.result = e;
  }

  report(at) {
    const steps = [...this.steps.values()];
    const tools = [...this.tools.values()].map(({ at: from, ...t }) => ({ ...t, from: from - this.start }));
    const sum = (list, k) => list.reduce((n, x) => n + x[k], 0);
    // The session's own totals where it gives them (a step's output is only counted in full there).
    const used = Object.values(this.result?.modelUsage ?? {});
    const total = (k, own) => (used.length ? sum(used, k) : sum(steps, own));
    const mine = tools.filter((t) => t.name !== 'Bash' && t.name !== 'Read').length;
    const shell = tools.filter((t) => t.name === 'Bash' && !t.error).length;
    return {
      models: Object.keys(this.result?.modelUsage ?? {}),
      ms: at - this.start,
      startMs: this.startMs,
      modelMs: sum(steps, 'ms'),
      toolMs: sum(tools, 'ms'),
      cycles: steps.length,
      calls: mine,
      shell,
      how: mine && shell ? 'hybrid' : mine ? 'native' : shell ? 'terminal' : 'none',
      input: total('inputTokens', 'input'),
      output: total('outputTokens', 'output'),
      cacheRead: total('cacheReadInputTokens', 'cacheRead'),
      cacheWrite: total('cacheCreationInputTokens', 'cacheWrite'),
      usd: this.result?.total_cost_usd ?? null,
      ended: this.result?.subtype ?? 'no result',
      steps,
      tools,
    };
  }
}

/**
 * Two sessions of one chore as one record: FriedLiver may ask once more after the agent says it is done ("check your last
 * step"), which is a session of its own here. Times, tokens and money are of both; the words and the end are the last one's.
 * `apart`: how long after the first began the second did, so that each call keeps its place.
 */
export function joined(a, b, apart) {
  const both = (k) => (a[k] ?? 0) + (b[k] ?? 0);
  const calls = both('calls');
  const shell = both('shell');
  return {
    ...b,
    began: a.began,
    sessions: (a.sessions ?? 1) + (b.sessions ?? 1),
    models: [...new Set([...a.models, ...b.models])],
    ...Object.fromEntries(['ms', 'startMs', 'modelMs', 'toolMs', 'cycles', 'calls', 'shell', 'input', 'output', 'cacheRead', 'cacheWrite'].map((k) => [k, both(k)])),
    how: calls && shell ? 'hybrid' : calls ? 'native' : shell ? 'terminal' : 'none',
    usd: a.usd === null || b.usd === null ? null : a.usd + b.usd,
    steps: [...a.steps, ...b.steps],
    tools: [...a.tools, ...b.tools.map((t) => ({ ...t, step: t.step + a.steps.length, from: t.from + apart }))],
  };
}

/** What this chore's earlier sessions took: a record written since its terms were (chores.test.ts, just before each chore). */
function before(file) {
  if (!existsSync(file) || statSync(file).mtimeMs < statSync(path.join(TRACE, 'terms.json')).mtimeMs) return undefined;
  return JSON.parse(readFileSync(file, 'utf8'));
}

function agent() {
  const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  const sessions = new Map();
  let n = 0;

  function run(id, s, text, sessionId) {
    const t = terms();
    const servers = Object.fromEntries((s.mcpServers ?? []).filter((x) => x.command).map((x) => [x.name, { type: 'stdio', command: x.command, args: x.args ?? [], env: Object.fromEntries((x.env ?? []).map((e) => [e.name, e.value])) }]));
    const builtin = t.terminal ? 'Bash,Read' : 'Read';
    const hook = { type: 'command', command: `"${process.execPath}" "${ME}" guard`, timeout: 20 };
    const args = [
      '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--setting-sources', '', '--disable-slash-commands',
      '--model', process.env.FRIEDLIVER_CHORES_MODEL || 'haiku',
      ...(process.env.FRIEDLIVER_CHORES_EFFORT ? ['--effort', process.env.FRIEDLIVER_CHORES_EFFORT] : []),
      '--tools', builtin, '--allowedTools', `${builtin},${Object.keys(servers).map((k) => `mcp__${k}`).join(',')}`,
      // FriedLiver's own browser is part of the editor, which is not here.
      '--disallowedTools', Object.keys(servers).flatMap((k) => ['open', 'snapshot', 'click', 'type', 'screenshot', 'console', 'back', 'reload'].map((b) => `mcp__${k}__browser_${b}`)).join(','),
      '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: servers }),
      '--append-system-prompt', policy(t),
      '--settings', JSON.stringify({ ...(process.env.FRIEDLIVER_CHORES_THINKING ? { showThinkingSummaries: true } : {}), hooks: { PreToolUse: [{ matcher: 'Read|Bash', hooks: [hook] }] } }),
    ];
    const child = spawn('claude', args, { cwd: t.dir, env: { ...process.env, // Its sign-in and settings from the real home; the test desktop's home for all it runs (its Trash, its Desktop).
      ...(process.env.FRIEDLIVER_CHORES_CLAUDE_HOME ? { CLAUDE_CONFIG_DIR: path.join(process.env.FRIEDLIVER_CHORES_CLAUDE_HOME, '.claude') } : {}), ENABLE_TOOL_SEARCH: 'false' }, stdio: ['pipe', 'pipe', 'pipe'] });
    s.child = child;
    const tally = new Tally(Date.now());
    let err = '';
    child.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
    child.stdin.end(text);
    readline.createInterface({ input: child.stdout }).on('line', (l) => {
      let e;
      try {
        e = JSON.parse(l);
      } catch {
        return;
      }
      tally.add(e, Date.now());
      if (e.type === 'assistant') for (const c of e.message?.content ?? []) if (c.type === 'text') out({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: c.text } } } });
    });
    child.on('error', (e) => (err = String(e)));
    child.on('close', () => {
      const file = path.join(TRACE, `${t.id}.json`);
      const mine = { began: tally.start, sessions: 1, ...tally.report(Date.now()) };
      const first = before(file);
      const r = first ? joined(first, mine, mine.began - first.began) : mine;
      writeFileSync(file, JSON.stringify({ id: t.id, model: process.env.FRIEDLIVER_CHORES_MODEL || 'haiku', ...r, words: tally.words.join('\n').slice(-1500), ...(r.ended === 'success' ? {} : { stderr: err }) }, null, 1));
      s.child = undefined;
      out({ id, result: { stopReason: s.cancelled ? 'cancelled' : 'end_turn' } });
    });
  }

  readline.createInterface({ input: process.stdin }).on('line', (l) => {
    let m;
    try {
      m = JSON.parse(l);
    } catch {
      return;
    }
    const p = m.params ?? {};
    if (m.method === 'initialize') return out({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false, promptCapabilities: {} }, authMethods: [], agentInfo: { name: 'chores-claude', version: '1' } } });
    if (m.method === 'session/new') {
      const sessionId = `chores-${++n}`;
      sessions.set(sessionId, { mcpServers: p.mcpServers });
      return out({ id: m.id, result: { sessionId } });
    }
    if (m.method === 'session/prompt') return run(m.id, sessions.get(p.sessionId), p.prompt.map((b) => b.text ?? '').join('\n'), p.sessionId);
    if (m.method === 'session/cancel') {
      const s = sessions.get(p.sessionId);
      if (s) {
        s.cancelled = true;
        s.child?.kill('SIGINT');
      }
      return;
    }
    if (m.id !== undefined && m.method) out({ id: m.id, result: {} });
  }).on('close', () => {
    for (const s of sessions.values()) s.child?.kill();
    process.exit(0);
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(ME)) (process.argv[2] === 'guard' ? guard : agent)();
