// An ACP agent whose thinking is any OpenAI-compatible chat-completions endpoint with tool calling: a hosted
// provider, or a model on the user's own computer (Ollama, LM Studio, llama.cpp's server). FriedLiver starts it like
// any other agent (dist/openai-agent.js, a custom agent whose command is `friedliver:openai`); the model gets the
// session's FriedLiver tools (system_*, browser_*, … over MCP, so every call goes through FriedLiver's own approvals,
// second check and redirects, exactly as Claude's or Codex's calls do) and the file tools of ACP (read_file and
// write_file, which FriedLiver reviews as it reviews any agent's edit). Nothing here decides what is allowed.
//
// Configured by environment variables (a custom agent's env; a key goes in its secret variables):
//   FRIEDLIVER_OPENAI_BASE_URL   default http://127.0.0.1:11434/v1 (Ollama)
//   FRIEDLIVER_OPENAI_MODEL      required, e.g. qwen2.5:7b, gpt-4.1-mini
//   FRIEDLIVER_OPENAI_API_KEY    sent as Authorization: Bearer, when set
//   FRIEDLIVER_OPENAI_TOOLS      comma-separated tool names or prefixes ending in _ (system_ui_read, system_) to offer
//                                only those: a small local model reads fewer tool descriptions; default all
//   FRIEDLIVER_OPENAI_MAX_STEPS  model requests per turn, default 40
//   FRIEDLIVER_OPENAI_MAX_TOKENS output tokens per request, default 1024
//   FRIEDLIVER_OPENAI_RPM        at most this many requests a minute (a provider's free limits), default no limit
//   FRIEDLIVER_OPENAI_CONTEXT_CHARS  the conversation sent with each request, in characters (about 4 a token), default
//                                40000: keep it under the model's context (Ollama's OLLAMA_CONTEXT_LENGTH)
//   FRIEDLIVER_OPENAI_CHECKS     when the model stops after using tools, ask it this many times whether everything asked is
//                                done (small models often say what they will do next and stop), default 1; 0 turns it off. While
//                                it is on, a step said and not done ("I will open Excel") is asked for up to 3 times in a row
//   FRIEDLIVER_OPENAI_LOG        a file each request is appended to as one JSON line (step, tool calls, tokens, ms)
//   FRIEDLIVER_OPENAI_SYSTEM     added to the system prompt
import { appendFileSync, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { readdir, realpath } from 'node:fs/promises';
import * as acp from '@agentclientprotocol/sdk';
import { belongs, foldersNamed, meant, notContent, notMeant, unmade } from './openaiPaths';

export interface OpenAiAgentOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  tools?: string[];
  maxSteps: number;
  maxTokens: number;
  rpm: number;
  contextChars: number;
  checks: number;
  log?: string;
  system?: string;
}

export function optionsFromEnv(env: NodeJS.ProcessEnv): OpenAiAgentOptions {
  const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : d);
  return {
    baseUrl: (env.FRIEDLIVER_OPENAI_BASE_URL || 'http://127.0.0.1:11434/v1').replace(/\/+$/, ''),
    model: env.FRIEDLIVER_OPENAI_MODEL ?? '',
    ...(env.FRIEDLIVER_OPENAI_API_KEY ? { apiKey: env.FRIEDLIVER_OPENAI_API_KEY } : {}),
    ...(env.FRIEDLIVER_OPENAI_TOOLS ? { tools: env.FRIEDLIVER_OPENAI_TOOLS.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
    maxSteps: num(env.FRIEDLIVER_OPENAI_MAX_STEPS, 40),
    maxTokens: num(env.FRIEDLIVER_OPENAI_MAX_TOKENS, 1024),
    rpm: num(env.FRIEDLIVER_OPENAI_RPM, 0),
    contextChars: num(env.FRIEDLIVER_OPENAI_CONTEXT_CHARS, 40_000),
    checks: env.FRIEDLIVER_OPENAI_CHECKS === '0' ? 0 : num(env.FRIEDLIVER_OPENAI_CHECKS, 1),
    ...(env.FRIEDLIVER_OPENAI_LOG ? { log: env.FRIEDLIVER_OPENAI_LOG } : {}),
    ...(env.FRIEDLIVER_OPENAI_SYSTEM ? { system: env.FRIEDLIVER_OPENAI_SYSTEM } : {}),
  };
}

/** What one tool result keeps for the model: outlines of big pages are long, and a small model's context is not. */
const RESULT_CHARS = 6000;

interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };
interface FunctionTool {
  type: 'function';
  function: { name: string; description: string; parameters: object };
}

interface Mcp {
  request(method: string, params: object, signal?: AbortSignal): Promise<unknown>;
}

/** MCP over streamable HTTP (FriedLiver's own tools server): one POST per message, the answer as JSON or as events. */
function httpMcp(server: { url: string; headers?: { name: string; value: string }[] }): Mcp {
  const headers = Object.fromEntries((server.headers ?? []).map((h) => [h.name, h.value]));
  let next = 1;
  return {
    async request(method, params, signal) {
      const id = next++;
      const res = await fetch(server.url, {
        method: 'POST',
        // An event stream, so the answer starts at once however long the person takes to answer an approval card.
        headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) throw new Error(`The FriedLiver tools answered HTTP ${res.status}.`);
      let msg: { id?: unknown; result?: unknown; error?: { message?: string } } | undefined;
      if ((res.headers.get('content-type') ?? '').startsWith('text/event-stream')) {
        for (const block of (await res.text()).split('\n\n')) {
          const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
          if (!data) continue;
          const m = JSON.parse(data) as typeof msg;
          if (m?.id === id) msg = m;
        }
      } else msg = (await res.json()) as typeof msg;
      if (!msg) throw new Error('The FriedLiver tools sent no answer.');
      if (msg.error) throw new Error(msg.error.message ?? 'The FriedLiver tools refused the request.');
      return msg.result;
    },
  };
}

/**
 * A POST that waits as long as the model takes: a large model on a CPU can think for minutes before its first byte,
 * longer than fetch waits for headers (5 minutes).
 */
function post(url: string, headers: Record<string, string>, body: string, signal: AbortSignal): Promise<{ status: number; text: string; retryAfter?: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) }, signal }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(parts).toString('utf8'), ...(typeof res.headers['retry-after'] === 'string' ? { retryAfter: res.headers['retry-after'] } : {}) }));
      res.on('error', reject);
    });
    req.setTimeout(0);
    req.on('error', reject);
    req.end(body);
  });
}

const offered = (name: string, filter?: string[]) => !filter || filter.some((f) => (f.endsWith('_') ? name.startsWith(f) : name === f));

/** A tool call a model wrote as text instead of as a call (small local models do): {"name": …, "arguments": {…}}. */
export function callInText(content: string): { name: string; arguments: object } | undefined {
  const m = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/.exec(content) ?? /```(?:json)?\s*([\s\S]*?)```/.exec(content);
  const raw = (m?.[1] ?? content).trim();
  if (!raw.startsWith('{')) return undefined;
  try {
    const v = JSON.parse(raw) as { name?: unknown; arguments?: unknown; parameters?: unknown };
    const args = v.arguments ?? v.parameters ?? {};
    return typeof v.name === 'string' && typeof args === 'object' && args !== null ? { name: v.name, arguments: args } : undefined;
  } catch {
    return undefined;
  }
}

/** The most names one listing gives, and how deep it looks. */
const LIST_MOST = 200;
const LIST_DEEP = 4;

/** The files under a folder of the project (names only, a folder ends in "/"). Never outside it, by a link either. */
export async function listFiles(cwd: string, asked: string): Promise<string> {
  const root = await realpath(cwd);
  const start = await realpath(path.resolve(cwd, asked)).catch(() => undefined);
  if (start === undefined) throw new Error(`There is no folder at ${path.resolve(cwd, asked)}.`);
  const from = path.relative(root, start);
  if (from === '..' || from.startsWith(`..${path.sep}`) || path.isAbsolute(from)) throw new Error('That folder is outside the project folder, so it was not listed.');
  const names: string[] = [];
  const look = async (dir: string, rel: string, deep: number): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules').sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (names.length >= LIST_MOST) return;
      names.push(rel + e.name + (e.isDirectory() ? '/' : ''));
      // (A link to a folder is not a directory here: it is named, not followed.)
      if (e.isDirectory() && deep > 1) await look(path.join(dir, e.name), `${rel}${e.name}/`, deep - 1).catch(() => {});
    }
  };
  await look(start, '', LIST_DEEP);
  return names.length ? `In ${start}:\n${names.join('\n')}${names.length >= LIST_MOST ? `\n… (only the first ${LIST_MOST})` : ''}` : `${start} is empty.`;
}

/** What is left of an old tool result once there is no room for it. */
const OLD_RESULT = 200;
const LEFT_OUT = '… (older result shortened; ask again if you need it)';

/**
 * The history made to fit in `budget` characters, in place. What the person last asked is never dropped: without it a
 * model only has its tools, and wanders. Old tool results are shortened first (a window read before the last step says
 * little), then the oldest steps go, then the newest result is cut. It makes room for several more steps at once: each
 * change to what was already sent makes a local model read it all again.
 */
export function fitHistory(messages: Message[], budget: number): void {
  const sizeOf = (m: Message) => JSON.stringify(m).length;
  let size = messages.slice(1).reduce((n, m) => n + sizeOf(m), 0);
  if (size <= budget) return;
  const goal = budget * 0.7;
  const own = (m: Message) => m.role === 'user' && !m.content.startsWith('[FriedLiver] ');
  const change = (m: { content: string } & Message, content: string) => {
    size -= sizeOf(m);
    m.content = content;
    size += sizeOf(m);
  };
  // The results of the last step stay whole: the next one is decided on them.
  let last = messages.length;
  while (last > 1 && messages[last - 1].role !== 'assistant') last--;
  for (let i = 1; i < last - 1 && size > goal; i++) {
    const m = messages[i];
    if (m.role === 'tool' && m.content.length > OLD_RESULT + LEFT_OUT.length) change(m, m.content.slice(0, OLD_RESULT) + LEFT_OUT);
  }
  // Whole steps, a call with its results (an API refuses one without the other); of the person's messages all but the last.
  while (size > budget) {
    let task = messages.length - 1;
    while (task > 0 && !own(messages[task])) task--;
    let from = 1;
    if (from === task) from++;
    let to = from + 1;
    while (to < messages.length && messages[to].role === 'tool') to++;
    if (from >= messages.length || to >= messages.length || messages.slice(from).every((m) => m.role !== 'assistant') || messages.findLastIndex((m) => m.role === 'assistant') <= from) break;
    for (const m of messages.splice(from, to - from)) size -= sizeOf(m);
  }
  for (let i = messages.length - 1; i > 0 && size > budget; i--) {
    const m = messages[i];
    if (m.role === 'tool' && m.content.length > 1000) change(m, `${m.content.slice(0, Math.max(1000, m.content.length - (size - budget) - 60))}\n… (the rest did not fit)`);
  }
}

/** Asked when the model stops after using tools: is everything done, or was that a plan it did not carry out? */
const CHECK = '[FriedLiver] Before you finish: is everything the user asked in this conversation done? If something is left, call the tool for the next step now. If all of it is done, or cannot be done, reply with one short summary and no tool call.';

/** Asked when the model says what it will do next and calls nothing: small models announce a step and stop there. */
const PROMISED = '[FriedLiver] You said what you will do next, but you called no tool, so nothing has happened. Call the tool for that step now. If you cannot go on, say plainly what is not done.';
/** How many times in a row that is asked, before the answer is taken as it is. */
const PROMISES = 3;
/** A reply of which nothing arrived is asked for again this often in a row. */
const LOST_AGAIN = 2;
const LOST = '[FriedLiver] Nothing of your last reply arrived: the tool call in it could not be read. Make one tool call again, its arguments as plain valid JSON, or answer in words.';
const LOST_CUT = '[FriedLiver] Your last reply was too long and was cut off, so nothing in it was done. Do a smaller part now, with one short tool call.';

/** Tools that only look: asked the same again with the same answer, nothing has been learnt. (Keys may well be pressed again.) */
const LOOKS = new Set(['system_apps', 'system_ui_read', 'read_file', 'list_files']);
/** The answer to the same look a third time in a row: small models went on asking until their steps ran out. */
const AGAIN = '[FriedLiver] You have asked this before and the answer is the same: nothing has changed. The answer is above. Do not ask it again: do the next step of the task with another tool, or say plainly what is not done.';
/** After this many in a row it is not even run, until another tool has been used; at the last the turn ends. (The tool
 * stays on the list: a changed list makes a local model read its whole prompt again, minutes on a slow computer.) */
const AGAIN_REFUSED = 4;
const AGAIN_STOP = 8;

/** Whether an answer without a tool call only announces a step ("I will open Excel…", "Reading it with system_ui_read"). */
export function promises(content: string, tools: readonly string[] = []): boolean {
  if (tools.some((t) => t.includes('_') && content.includes(t))) return true;
  return /\b(?:I(?:'|’)ll|I will|I(?:'|’)m going to|I am going to|let(?:'|’)s|let me|we need to|I need to)\b(?!\s+(?:know|not\b))/i.test(content);
}

/** A path that is not there: a small model writes the drive its own way ("/c/D/work") and goes on guessing, so the folder is said as it is. */
export const withFolder = (said: string, cwd: string): string => (/There is no file or folder at|Give an absolute path/.test(said) ? `${said} The project folder is exactly ${cwd}` : said);

/** Tools that change nothing of the person's: after only these, nothing was saved, sent or moved. */
const CHANGES_NOTHING = /^(?:system_files:list|system_table:sums|system_(?:apps|open|focus|window|ui_read|ui_annotate|ui_say|notify|volume|screen\w*|clipboard_read)|read_file|list_files|read_\w+|list_\w+)$/;
/** Tools that can save a file: writing it, or a key or a button in the app that has it. */
const CAN_SAVE = /^(?:write_file|system_files|system_table|system_ui_(?:keys|act|point|plan)|system_shortcut|(?!system_|read_|list_).*)$/;

/**
 * What an answer says was done though no tool that ran could have done it ("The file has been saved" after only reading a
 * window), or undefined. `ran`: the tools that went through in this conversation, with a set_value told apart (it fills, it does not save).
 */
export function unfounded(content: string, ran: readonly string[]): string | undefined {
  const plain = content.replace(/[^.!?\n]*\b(?:not|n't|n’t|never|cannot|unable|could|would|will|please|before|once|if)\b[^.!?\n]*/gi, ' ');
  const done = /\b(?:has|have|had) (?:now |all |successfully |already )*been (?:\w+ly )?(saved|created|copied|written|moved|added|filled|entered|sent|submitted|renamed|deleted|fixed|corrected|updated|changed|selected|sorted|organi[sz]ed|downloaded)\b/i.exec(plain) ?? /\bI(?:(?:'|’)ve| have)? (?:now |also |successfully )*(saved|created|copied|wrote|written|moved|added|filled|entered|sent|submitted|renamed|deleted|fixed|corrected|updated|changed|sorted|organi[sz]ed|downloaded)\b/i.exec(plain);
  const saved = /\b(?:has|have) (?:now |also |successfully )*been saved\b|\bI(?:(?:'|’)ve| have)? (?:now |also |successfully )*saved\b|\b(?:and|is|was) (?:now )?saved\b/i.test(plain);
  if (done && !ran.some((t) => !CHANGES_NOTHING.test(t))) return done[1].toLowerCase();
  // A box said to be unticked after only looking at it; a file said to be moved when only its new folder was made.
  const ticked = /\b(?:was|were|is|been) (?:now )?(unchecked|unticked|ticked)\b/i.exec(plain);
  if (ticked && !ran.some((t) => !CHANGES_NOTHING.test(t))) return ticked[1].toLowerCase();
  if (/\bmoved (?:it|them|the)\b|\bbeen moved\b/i.test(plain) && ran.includes('system_files:create_folder') && ran.every((t) => CHANGES_NOTHING.test(t) || t === 'system_files:create_folder')) return 'moved';
  return saved && !ran.some((t) => CAN_SAVE.test(t)) ? 'saved' : undefined;
}
const UNFOUNDED = (what: string) => `[FriedLiver] You said something was ${what}, but no tool that ran in this conversation did that, so it has not happened. Do it now with a tool, or say plainly that it is not done.`;

/** General habits for working in the user's apps with the system_* tools (nothing about any one app or site). */
const COMPUTER = [
  'Habits when working in apps:',
  '1. Look before you open: list the running apps and windows (system_apps) and use an app by the name listed there; open one (system_open) only when it is not running.',
  '2. Do not guess web addresses or file paths: search the web for what you need, or look first.',
  '3. Read a window (system_ui_read) before acting in it, and act only on what it shows.',
  '4. After each step, check that it did what you meant (read again) before the next one, and say plainly what did not work.',
  '5. Before you answer that you are done, go over every request the user made in this conversation, including ones that arrived while you worked, and do what is left.',
  '6. Files and folders (find, move, copy, rename, zip, bin): use system_files, and list the folder first; do not click in a file manager for that. Dark or light look and file extensions: system_setting. Sorting or adding up a .csv file: system_table, never sums of your own.',
  '7. Do not describe the next step: call its tool. In a form, fill every field you already know in one answer, one call for each field.',
].join(' ');

interface Session {
  cwd: string;
  mcp?: Mcp;
  tools: FunctionTool[];
  /** The tools that went through so far. */
  ran?: string[];
  /** Everything the person said, and the folder listed last: where a name without its folder is looked for. */
  words?: string;
  listed?: string;
  /** The files read or written here: only these are written over. */
  seen?: Set<string>;
  instructions: string;
  messages: Message[];
  abort?: AbortController;
  used: number;
}

export function openAiAgent(opts: OpenAiAgentOptions): acp.AgentApp {
  const sessions = new Map<string, Session>();
  let fs = { read: false, write: false };
  let nextSession = 1;
  const sent: number[] = [];
  let requests = 0;

  const log = (entry: Record<string, unknown>) => {
    if (!opts.log) return;
    try {
      appendFileSync(opts.log, `${JSON.stringify({ at: new Date().toISOString(), model: opts.model, ...entry })}\n`);
    } catch {
      // The log is for the person; the turn goes on without it.
    }
  };

  /** Waits for the request rate the provider allows (FRIEDLIVER_OPENAI_RPM). */
  async function paced(signal: AbortSignal): Promise<void> {
    if (!opts.rpm) return;
    for (;;) {
      const now = Date.now();
      while (sent.length && now - sent[0] > 60_000) sent.shift();
      if (sent.length < opts.rpm) break;
      await new Promise((r) => setTimeout(r, 60_000 - (now - sent[0]) + 50));
      if (signal.aborted) return;
    }
    sent.push(Date.now());
  }

  async function complete(s: Session, signal: AbortSignal): Promise<{ message: { content?: string | null; tool_calls?: ToolCall[] }; usage?: { prompt_tokens?: number; completion_tokens?: number } }> {
    fitHistory(s.messages, Math.max(4000, opts.contextChars - JSON.stringify(s.tools).length - s.messages[0].content.length));
    for (let attempt = 0; ; attempt++) {
      await paced(signal);
      requests++;
      const res = await post(`${opts.baseUrl}/chat/completions`, { 'content-type': 'application/json', ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}) }, JSON.stringify({ model: opts.model, messages: s.messages, ...(s.tools.length ? { tools: s.tools, tool_choice: 'auto' } : {}), max_tokens: opts.maxTokens, temperature: 0.2 }), signal);
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        const wait = Math.min(120, Number(res.retryAfter) || 10 * (attempt + 1));
        log({ kind: 'retry', status: res.status, waitSeconds: wait });
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      const ok = res.status >= 200 && res.status < 300;
      const text = res.text;
      if (!ok) throw new Error(`${opts.baseUrl} answered HTTP ${res.status}: ${text.slice(0, 500)}`);
      const body = JSON.parse(text) as { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const message = body.choices?.[0]?.message;
      if (!message) throw new Error(`${opts.baseUrl} sent no message: ${text.slice(0, 300)}`);
      return { message, ...(body.usage ? { usage: body.usage } : {}) };
    }
  }

  return acp
    .agent({ name: 'friedliver-openai' })
    .onRequest(acp.methods.agent.initialize, ({ params }) => {
      fs = { read: !!params.clientCapabilities?.fs?.readTextFile, write: !!params.clientCapabilities?.fs?.writeTextFile };
      return {
        protocolVersion: acp.PROTOCOL_VERSION,
        // FriedLiver's tools over HTTP: no tools server process per session.
        agentCapabilities: { loadSession: false, promptCapabilities: { image: false, embeddedContext: false }, mcpCapabilities: { http: true } },
        authMethods: [],
        agentInfo: { name: 'friedliver-openai', title: `${opts.model || 'OpenAI-compatible model'}`, version: '0.1.0' },
      };
    })
    .onRequest(acp.methods.agent.session.new, async ({ params }) => {
      if (!opts.model) throw new acp.RequestError(-32603, 'Internal error', { details: 'Set FRIEDLIVER_OPENAI_MODEL to the model to use (and FRIEDLIVER_OPENAI_BASE_URL to its endpoint).' });
      const sessionId = `openai-${nextSession++}`;
      const server = params.mcpServers.find((m) => m.name === 'friedliver' && 'type' in m && m.type === 'http') as { url: string; headers?: { name: string; value: string }[] } | undefined;
      const tools: FunctionTool[] = [];
      let instructions = '';
      let mcp: Mcp | undefined;
      if (server) {
        mcp = httpMcp(server);
        const init = (await mcp.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'friedliver-openai', version: '0.1.0' } })) as { instructions?: string };
        instructions = init?.instructions ?? '';
        const listed = (await mcp.request('tools/list', {})) as { tools?: { name: string; description?: string; inputSchema?: object }[] };
        for (const t of listed?.tools ?? []) {
          if (offered(t.name, opts.tools)) tools.push({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: t.inputSchema ?? { type: 'object', properties: {} } } });
        }
      }
      if (fs.read && offered('read_file', opts.tools)) tools.push({ type: 'function', function: { name: 'read_file', description: 'Read a text file in the project folder.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'Path, relative to the project folder or absolute.' } }, required: ['path'] } } });
      if (fs.read && offered('list_files', opts.tools)) tools.push({ type: 'function', function: { name: 'list_files', description: 'List the files in a folder of the project folder, and in the folders inside it. Use it to find a file.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'The folder: relative to the project folder, or absolute. Left out: the project folder.' } } } } });
      if (fs.write && offered('write_file', opts.tools)) tools.push({ type: 'function', function: { name: 'write_file', description: 'Create or replace a text file in the project folder with the whole content. The user reviews the change.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } } });
      const meta = (params._meta as { systemPrompt?: { append?: unknown } } | undefined)?.systemPrompt?.append;
      const system = [
        `You are an agent working for the user inside FriedLiver, on their ${process.platform === 'darwin' ? 'Mac' : process.platform === 'win32' ? 'Windows PC' : 'computer'}. The project folder is ${params.cwd}.`,
        'Do what the user asks by calling the tools, one step at a time, and look at what each tool answers before the next step. Prefer tools over explaining.',
        'The user may be asked to approve a call and may refuse it: then do not try the same thing another way; carry on with the rest, or stop and say so.',
        'Never pay, buy, sign in or enter personal details. When everything asked is done (or cannot be done), answer in one or two short sentences.',
        tools.some((t) => t.function.name.startsWith('system_')) ? COMPUTER : '',
        tools.some((t) => t.function.name === 'write_file') ? 'For a plain text or CSV file in the project folder, read_file and write_file are quicker and surer than an app, unless the user names the app. list_files finds a file.' : '',
        instructions,
        typeof meta === 'string' ? meta : '',
        opts.system ?? '',
      ].filter(Boolean).join('\n');
      sessions.set(sessionId, { cwd: params.cwd, ...(mcp ? { mcp } : {}), tools, instructions, messages: [{ role: 'system', content: system }], used: 0 });
      log({ kind: 'session', sessionId, tools: tools.map((t) => t.function.name), toolChars: JSON.stringify(tools).length, systemChars: system.length });
      return { sessionId };
    })
    .onNotification(acp.methods.agent.session.cancel, ({ params }) => {
      sessions.get(params.sessionId)?.abort?.abort();
    })
    .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
      const s = sessions.get(params.sessionId);
      if (!s) throw acp.RequestError.invalidParams(undefined, `Unknown session ${params.sessionId}`);
      if (s.abort) throw acp.RequestError.invalidRequest(undefined, 'A turn is already running in this session.');
      const abort = new AbortController();
      s.abort = abort;
      const notify = (update: acp.SessionUpdate) => client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update }).catch(() => {});
      const text = params.prompt
        .map((b) => (b.type === 'text' ? b.text : b.type === 'resource_link' ? `[${b.name}](${b.uri})` : ''))
        .filter(Boolean)
        .join('\n\n');
      // A turn cancelled between a call and its answer: the call is answered as stopped, as the API requires.
      const answered = new Set(s.messages.flatMap((m) => (m.role === 'tool' ? [m.tool_call_id] : [])));
      for (const m of [...s.messages]) {
        if (m.role !== 'assistant') continue;
        for (const c of m.tool_calls ?? []) if (!answered.has(c.id)) s.messages.push({ role: 'tool', tool_call_id: c.id, content: 'Stopped: the user cancelled the turn.' });
      }
      s.messages.push({ role: 'user', content: text });
      s.words = `${s.words ?? ''}\n${text}`.slice(-20_000);
      const turnStarted = Date.now();
      let tokensIn = 0;
      let tokensOut = 0;
      let used = 0;
      let checks = opts.checks;
      let promised = 0;
      // What went through in this conversation, by tool: what an answer says was done is held against it.
      const ran = (s.ran ??= []);
      // Said again when it is asked to go on: after long windows a small model no longer goes by what was asked.
      const asked = `\nThe user asked: ${text.length > 800 ? `…${text.slice(-800)}` : text}`;
      // The same look again and again: which one, what it answered, and how many times in a row.
      let look = { key: '', text: '', times: 0 };
      // The turn's tokens, as ACP's usage (FriedLiver keeps them in the chat's usage log).
      const turnUsage = () => ({ inputTokens: tokensIn, outputTokens: tokensOut, totalTokens: tokensIn + tokensOut });

      const callTool = async (name: string, args: Record<string, unknown>): Promise<{ text: string; ok: boolean }> => {
        if (!s.tools.some((t) => t.function.name === name)) return { text: `There is no tool named ${name}.`, ok: false };
        const words = s.words ?? '';
        const find = (p: unknown): unknown => (typeof p === 'string' ? meant(p, s.cwd, [...foldersNamed(words), ...(s.listed ? [s.listed] : [])]) : p);
        if (name === 'list_files') {
          const dir = String(find(args.path ?? '.'));
          const names = await listFiles(s.cwd, dir);
          s.listed = path.resolve(s.cwd, dir);
          return { text: names, ok: true };
        }
        if (name === 'read_file' || name === 'write_file') {
          const seen = (s.seen ??= new Set());
          const wanted = path.resolve(s.cwd, String(args.path ?? ''));
          const file = path.resolve(s.cwd, String(find(args.path ?? '')));
          if (name === 'read_file') {
            const { content } = await client.request(acp.methods.client.fs.readTextFile, { sessionId: params.sessionId, path: file });
            seen.add(file);
            return { text: content, ok: true };
          }
          const hollow = notContent(file, String(args.content ?? ''), words);
          if (hollow) return { text: hollow, ok: false };
          // What is in the file would be gone: it is read first, so the new text can keep it.
          if (!seen.has(file) && (statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 0) return { text: `Not written: ${file} is already there, with something in it. Read it with read_file first, then write the whole file again with what must stay in it.`, ok: false };
          const better = seen.has(file) ? undefined : belongs(file, words, s.cwd);
          if (better) return { text: `Not written: the person named the folder ${path.dirname(better)}. Write it there: ${better}`, ok: false };
          if (file !== wanted) return { text: `Not written: the file is ${file}. Use that path.`, ok: false };
          seen.add(file);
          await client.request(acp.methods.client.fs.writeTextFile, { sessionId: params.sessionId, path: file, content: String(args.content ?? '') });
          return { text: `Saved ${file}.`, ok: true };
        }
        if (name === 'system_files' || name === 'system_table' || name === 'system_open') {
          args = { ...args, ...('path' in args ? { path: find(args.path) } : {}), ...(Array.isArray(args.paths) ? { paths: args.paths.map(find) } : {}) };
          const held = name === 'system_files' ? notMeant(args, words, s.cwd) : undefined;
          if (held) return { text: held, ok: false };
        }
        const r = (await s.mcp!.request('tools/call', { name, arguments: args }, abort.signal)) as { content?: { type: string; text?: string }[]; isError?: boolean };
        if (name === 'system_files' && args.action === 'list' && !r?.isError && typeof args.path === 'string') s.listed = path.resolve(s.cwd, args.path);
        const said = (r?.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n') || '(no text)';
        return { text: r?.isError ? withFolder(said, s.cwd) : said, ok: !r?.isError };
      };

      let lost = 0;
      try {
        for (let step = 1; step <= opts.maxSteps; step++) {
          if (abort.signal.aborted) return { stopReason: 'cancelled' };
          const started = Date.now();
          const { message, usage } = await complete(s, abort.signal);
          tokensIn += usage?.prompt_tokens ?? 0;
          tokensOut += usage?.completion_tokens ?? 0;
          s.used = usage?.prompt_tokens ?? s.used;
          let calls = message.tool_calls ?? [];
          const content = (message.content ?? '').trim();
          const inText = !calls.length && content ? callInText(content) : undefined;
          if (inText) calls = [{ id: `text-${step}`, type: 'function', function: { name: inText.name, arguments: JSON.stringify(inText.arguments) } }];
          calls = calls.map((c, i) => ({ ...c, id: c.id || `call-${step}-${i}`, type: 'function' }));
          s.messages.push({ role: 'assistant', content: inText ? '' : content, ...(calls.length ? { tool_calls: calls } : {}) });
          const entry: Record<string, unknown> = { kind: 'request', sessionId: params.sessionId, step, ms: Date.now() - started, promptTokens: usage?.prompt_tokens, completionTokens: usage?.completion_tokens, requests, said: inText ? '' : content.slice(0, 500), calls: calls.map((c) => ({ name: c.function.name, args: c.function.arguments.slice(0, 400) })) };
          if (content && !inText) await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: calls.length ? `${content}\n\n` : content } });
          // It wrote something and nothing of it arrived: the server could not read the tool call in it, or cut it at the
          // limit (19 of 632 replies in one run of the use cases; three tasks ended there before their first step).
          const wrote = usage?.completion_tokens ?? 0;
          if (!calls.length && !content && wrote > 0 && lost < LOST_AGAIN) {
            lost++;
            s.messages.pop();
            const cut = wrote >= opts.maxTokens;
            s.messages.push({ role: 'user', content: (cut ? LOST_CUT : LOST) + asked });
            log({ ...entry, end: cut ? 'cut' : 'lost' });
            continue;
          }
          // Only when the person named the folder: saved by an app, it can be anywhere else.
          const nowhere = calls.length || opts.checks === 0 || !foldersNamed(s.words ?? '').length ? undefined : unmade(content, s.words ?? '', s.cwd, [...foldersNamed(s.words ?? ''), ...(s.listed ? [s.listed] : [])]);
          const claim = calls.length || opts.checks === 0 ? undefined : (unfounded(content, ran) ?? (nowhere && 'saved'));
          if (claim && promised < PROMISES) {
            promised++;
            s.messages.push({ role: 'user', content: (nowhere ? `[FriedLiver] There is no file ${nowhere} in the project folder or the folder the person named, so it was not saved. Write it now with write_file, with what you found in it, or say plainly that it is not done.` : UNFOUNDED(claim)) + asked });
            log({ ...entry, end: 'unfounded', check: claim });
            continue;
          }
          if (claim) await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\n\nFriedLiver's note: nothing was ${claim} here. No step that ran could have done it, so the task is not finished.` } });
          if (!calls.length && !claim && used > 0 && checks > 0) {
            checks--;
            s.messages.push({ role: 'user', content: CHECK + asked });
            log({ ...entry, end: 'checked', check: CHECK });
            continue;
          }
          // Only while it is asked to check at all (checks: 0 takes every answer as it is).
          if (!calls.length && !claim && used > 0 && opts.checks > 0 && promised < PROMISES && promises(content, s.tools.map((t) => t.function.name))) {
            promised++;
            s.messages.push({ role: 'user', content: PROMISED + asked });
            log({ ...entry, end: 'promised', check: PROMISED });
            continue;
          }
          if (!calls.length) {
            log({ ...entry, end: 'answered', turnSeconds: (Date.now() - turnStarted) / 1000, tokensIn, tokensOut });
            if (!content) await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: used > 0 ? 'I stopped here. I cannot say that everything you asked is done.' : 'I have no answer to that.' } });
            return { stopReason: 'end_turn', usage: turnUsage() };
          }
          used += calls.length;
          promised = 0;
          lost = 0;
          const results: Record<string, unknown>[] = [];
          for (const c of calls) {
            let args: Record<string, unknown> = {};
            let result: { text: string; ok: boolean };
            const t = Date.now();
            try {
              const parsed: unknown = JSON.parse(c.function.arguments || '{}');
              args = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
              await notify({ sessionUpdate: 'tool_call', toolCallId: c.id, title: `${c.function.name} ${c.function.arguments.slice(0, 120)}`, kind: c.function.name === 'read_file' ? 'read' : c.function.name === 'write_file' ? 'edit' : 'other', status: 'in_progress', rawInput: args });
              const key = LOOKS.has(c.function.name) ? `${c.function.name} ${JSON.stringify(args)}` : '';
              // Only while that answer is still there to look at: one shortened to make room (fitHistory) is given again.
              const there = s.messages.some((m) => m.role === 'tool' && m.content.startsWith(look.text.slice(0, 1000)));
              if (key && key === look.key && look.times >= AGAIN_REFUSED && there) {
                look.times++;
                result = { text: AGAIN, ok: false };
              } else {
                result = await callTool(c.function.name, args);
                look = key && key === look.key && result.ok && result.text === look.text ? { ...look, times: look.times + 1 } : { key, text: result.text, times: 1 };
                if (key && look.times > 2 && there) result = { text: AGAIN, ok: true };
              }
            } catch (err) {
              if (abort.signal.aborted) return { stopReason: 'cancelled' };
              result = { text: err instanceof SyntaxError ? `The arguments were not valid JSON: ${err.message}` : `Error: ${err instanceof Error ? err.message : String(err)}`, ok: false };
            }
            if (result.ok) ran.push(c.function.name === 'system_ui_act' && args.action === 'set_value' ? 'system_ui_act:set_value' : c.function.name === 'system_files' && (args.action === 'list' || args.action === 'create_folder') ? `system_files:${args.action}` : c.function.name === 'system_table' && args.action === 'sums' ? 'system_table:sums' : c.function.name);
            await notify({ sessionUpdate: 'tool_call_update', toolCallId: c.id, status: result.ok ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: result.text.slice(0, 2000) } }] });
            const kept = result.text.length > RESULT_CHARS ? `${result.text.slice(0, RESULT_CHARS)}\n… (${result.text.length - RESULT_CHARS} more characters cut)` : result.text;
            s.messages.push({ role: 'tool', tool_call_id: c.id, content: kept });
            // newInstruction: the person said something new while it worked (FriedLiver's redirect, in the tool's answer).
            results.push({ name: c.function.name, ok: result.ok, ms: Date.now() - t, said: result.text.slice(0, 300), ...(/sent a new instruction while you worked/.test(result.text) ? { newInstruction: true } : {}) });
          }
          log({ ...entry, results });
          if (look.times >= AGAIN_STOP) {
            log({ kind: 'limit', sessionId: params.sessionId, repeated: look.key.slice(0, 200), turnSeconds: (Date.now() - turnStarted) / 1000, tokensIn, tokensOut });
            await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'I stopped: I kept repeating the same step and got no further, so the task is not finished.' } });
            return { stopReason: 'end_turn', usage: turnUsage() };
          }
          await notify({ sessionUpdate: 'usage_update', used: s.used, size: 0 } as acp.SessionUpdate);
        }
        log({ kind: 'limit', sessionId: params.sessionId, maxSteps: opts.maxSteps, turnSeconds: (Date.now() - turnStarted) / 1000, tokensIn, tokensOut });
        await notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Stopped after ${opts.maxSteps} model requests (FRIEDLIVER_OPENAI_MAX_STEPS).` } });
        return { stopReason: 'max_turn_requests', usage: turnUsage() };
      } catch (err) {
        if (abort.signal.aborted) return { stopReason: 'cancelled' };
        log({ kind: 'error', sessionId: params.sessionId, error: String(err instanceof Error ? err.message : err).slice(0, 1000), tokensIn, tokensOut });
        throw new acp.RequestError(-32603, 'Internal error', { details: String(err instanceof Error ? err.message : err) });
      } finally {
        s.abort = undefined;
      }
    });
}
