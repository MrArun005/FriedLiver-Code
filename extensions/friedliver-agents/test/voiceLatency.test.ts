// Voice to action, timed, on CI's real Mac and Windows desktops (docs/VOICE.md, "Voice to action, timed on CI").
// From the moment a request's final reaches the editor (VoiceLink's message callback) to the first system_* call
// handed to app control, its action started, and its action finished, for:
// - the instant commands (shared/instant.ts: no model), each said RUNS times in a voice chat of its own;
// - a short task for the agent ("Open Notepad and type hello."), through the scripted agent the scenario uses
//   (fixtures/scenarioAgent.mjs and a planner here: no model key on CI, no thinking time), in a new voice chat and as
//   the next turn in the same one.
// What is real: the Companion's side of the voice link (companion-cross/src/voice-link.js) writes each final to
// FriedLiver's VoiceLink over the local socket or pipe; VoiceRun, AgentCore, BridgeRequests (approvals, the check
// again, the desktop lock) and SystemControl (the Mac helper or Windows' UI Automation, the FriedLiver pointer) act in
// TextEdit or Notepad. The moments are taken around the host's own calls (AgentCore.bridgeCall, each Prepared.run),
// in this test: nothing in the host is changed for it.
// The JSON goes to FRIEDLIVER_VOICE_LATENCY_DIR, the table to the log and the job summary (ci.yml uploads the JSON).
//
// Gated like the other real-machine checks (FRIEDLIVER_SYSTEM_SMOKE): it opens and quits TextEdit or Notepad and
// types into a file in a fresh temp folder.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BridgeCall, SystemCall } from '../src/bridge/protocol';
import { AgentCore } from '../src/host/core';
import { DesktopLock } from '../src/host/desktopLock';
import { DEFAULT_POINTER, PointerOverlay } from '../src/host/pointerOverlay';
import { SystemControl } from '../src/host/system';
import { VoiceLink } from '../src/host/voiceLink';
import { VoiceRun } from '../src/host/voiceRun';
import type { BridgeItem } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { agentSaid, benchApp, instantSaid, latencyMarkdown, latencyTable, METHOD, summarize, type LatencyResult, type LatencyRow, type LatencySample, type Said } from './latencyKit';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_SYSTEM_SMOKE && (MAC || WIN);
const OS = MAC ? 'macOS' : 'Windows';
const OUT = process.env.FRIEDLIVER_VOICE_LATENCY_DIR ?? path.join(os.tmpdir(), 'voice-latency');
/** Timed runs of each instant command (a warm-up before them is not counted). */
const RUNS = Math.max(1, Math.floor(Number(process.env.FRIEDLIVER_VOICE_LATENCY_RUNS)) || 10);
/** Runs of the agent's task, each in a new voice chat and then as the next turn there. */
const AGENT_RUNS = Math.max(1, Math.floor(Number(process.env.FRIEDLIVER_VOICE_LATENCY_AGENT_RUNS)) || 3);
const REPO = path.resolve(__dirname, '..', '..', '..');
const COMPANION_SRC = process.env.FRIEDLIVER_COMPANION_SRC ?? path.join(REPO, 'companion-cross', 'src');
const req = createRequire(__filename);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
const never = new AbortController().signal;

/** One request on its way: the moments seen so far (performance.now()). */
interface Pending {
  utterance: string;
  sentAt: number;
  finalAt?: number;
  handedAt?: number;
  startAt?: number;
  doneAt?: number;
  saidAt?: number;
  /** The first system_* call is between handed and settled: its Prepared.run is the one timed. */
  firstOpen: boolean;
  firstSettled: boolean;
  ok?: boolean;
  tool?: string;
  error?: string;
  card: boolean;
  replies: string[];
  /** The first call's card worked out, and its check again before acting (ms; the first of each). */
  checkMs?: number;
  againMs?: number;
}

describe.runIf(ON)(`voice to action, timed, on a real ${OS} desktop`, () => {
  const app = benchApp(MAC);
  let dir = '';
  let blocked = '';
  let doc = '';
  let sys: SystemControl;
  let pointer: PointerOverlay | undefined;
  let core: AgentCore;
  let link: VoiceLink;
  let run: VoiceRun;
  let server: Server;
  let client: { connect(): Promise<boolean>; send(line: string): void; close(): void };
  let wire: { final(utterance: string, seq: number, text: string, to?: string, front?: string): string };
  /** The chat each call came from: their cards are answered, and a sample ends when none of them works. */
  const chats = new Set<string>();
  const answered = new Set<string>();
  let cur: Pending | undefined;
  let answering: ReturnType<typeof setInterval> | undefined;
  const samples: Record<string, LatencySample[]> = {};
  const rows: LatencyRow[] = [];

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-voice-latency-')));
    let uiHelper: string | undefined;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 600_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
      if (execFileSync(uiHelper, ['read', String(process.pid), '-', '0', '1', '1'], { encoding: 'utf8' }).includes('"trusted":false')) {
        blocked = 'macOS has not granted Accessibility to this process: voice to action was NOT timed.';
        console.warn(`::warning::${blocked}`);
        if (process.env.FRIEDLIVER_REQUIRE_AX) throw new Error(blocked);
      }
    }
    // As the editor has it: the FriedLiver pointer shows each action, "Do it", in front ("pause").
    pointer = new PointerOverlay({ platform: MAC ? 'mac' : 'win', ...(uiHelper ? { helper: path.join(path.dirname(uiHelper), 'friedliver-pointer') } : {}), settings: () => DEFAULT_POINTER });
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}), pointer, appControl: () => 'doit', whileIWork: () => 'pause' });

    // The scripted agent's planner: the agent (fixtures/scenarioAgent.mjs) hands it each turn's words.
    server = createServer((rq, rs) => void onPlanner(rq, rs));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    process.env.FL_SCENARIO_PLANNER = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const agent = path.join(__dirname, 'fixtures', 'scenarioAgent.mjs');
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    core = new AgentCore({
      folders: () => [dir],
      clientVersion: 'voice-latency',
      demoAgentScript: agent,
      agentCommand: () => ({ command: process.execPath, args: [agent] }),
      apiKey: () => undefined,
      limits: () => ({ maxRunning: 2, idleStopMinutes: 0 }),
      ui: {
        showReview: () => {},
        closeReview: () => {},
        // A card that asks: the person allows it at once (the sample says a card was shown; its wait is in the times).
        askBridge: (ask) => answer(ask.requestId, ask.once ? 'allow' : 'allowChat'),
      },
      system: {
        settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
        // Each prepared call's action is timed: the first call's run is "dispatched" when it starts, "acted" when it ends.
        prepare: async (call) => {
          const w0 = cur && cur.firstOpen && cur.startAt === undefined ? cur : undefined;
          const t0 = now();
          const p = await sys.prepare(call);
          // The first prepare is the card; a second one, before the run starts, is the check again in full.
          if (w0) {
            if (w0.checkMs === undefined) w0.checkMs = now() - t0;
            else w0.againMs ??= now() - t0;
          }
          // The cheap check again (Prepared.again), timed the same way.
          const again = p.again?.bind(p);
          if (again)
            p.again = async () => {
              const w = cur && cur.firstOpen && cur.startAt === undefined ? cur : undefined;
              const t = now();
              const r = await again();
              if (w && r) w.againMs ??= now() - t;
              return r;
            };
          const timed = <A extends unknown[]>(go: (...a: A) => Promise<string>) => async (...a: A): Promise<string> => {
            const w = cur && cur.firstOpen && cur.startAt === undefined ? cur : undefined;
            if (w) w.startAt = now();
            try {
              return await go(...a);
            } finally {
              if (w) w.doneAt = now();
            }
          };
          p.run = timed(p.run.bind(p));
          if (p.thenRead) p.thenRead = { ...p.thenRead, run: timed(p.thenRead.run.bind(p.thenRead)) };
          return p;
        },
        desktop: new DesktopLock({ spokenTo: () => run?.spokenTo() }),
        paused: () => sys.paused(),
        idle: (s) => sys.idle(s),
        resume: () => sys.resume(),
        audit: () => {},
        done: () => {},
      },
    });
    // The first system_* call after a final is "handed" when AgentCore.bridgeCall is entered (VoiceRun's instant
    // command and the planner both call it, as the bridge server does for a real agent).
    const handOver = core.bridgeCall.bind(core);
    core.bridgeCall = async (chatId: string, call: BridgeCall, signal: AbortSignal): Promise<string> => {
      chats.add(chatId);
      const w = cur && cur.finalAt !== undefined && cur.handedAt === undefined ? cur : undefined;
      if (w) {
        w.handedAt = now();
        w.tool = call.tool;
        w.firstOpen = true;
      }
      try {
        const text = await handOver(chatId, call, signal);
        if (w) w.ok = true;
        return text;
      } catch (err) {
        if (w) {
          w.ok = false;
          w.error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        }
        throw err;
      } finally {
        if (w) {
          w.firstOpen = false;
          w.firstSettled = true;
        }
      }
    };
    // Cards in the chat itself (no notification): allowed as soon as they show.
    answering = setInterval(() => {
      for (const id of chats)
        for (const i of core.chat(id)?.items ?? []) if (i.kind === 'bridge' && i.state === 'awaiting') answer(i.requestId, (i as BridgeItem).once ? 'allow' : 'allowChat');
    }, 20);
    answering.unref();

    link = new VoiceLink({
      message: (m) => {
        // The moment the request is final in the editor: what every time below is measured from.
        if (m.type === 'final' && cur && m.utterance === cur.utterance && cur.finalAt === undefined) cur.finalAt = now();
        void run?.take(m);
      },
      workspace: () => 'voice-latency',
    });
    run = newRun();
    await link.start(true);
    // The Companion's side of the link: the Windows and Linux Companion's client (on the Mac too: a Unix socket).
    const { VoiceLink: CompanionLink } = req(path.join(COMPANION_SRC, 'voice-link.js'));
    wire = req(path.join(COMPANION_SRC, 'voice.js')).wire;
    client = new CompanionLink(() => {});
    expect(await client.connect(), "the Companion's side found FriedLiver's voice link").toBe(true);

    // The document the instant commands act in: long enough to scroll.
    doc = path.join(dir, 'voice-latency.txt');
    writeFileSync(doc, Array.from({ length: 300 }, (_, i) => `Line ${i + 1}: the quick brown fox jumps over the lazy dog.`).join('\n'));
    console.log(`Voice to action on ${OS}: ${RUNS} runs of each instant command (and a warm-up), ${AGENT_RUNS} of the agent's task in a new chat and as the next turn. Pointer: ${pointer ? 'on' : 'off'}.`);
  }, 900_000);

  afterAll(async () => {
    clearInterval(answering);
    run?.dispose();
    try {
      client?.close();
    } catch {
      // Already closed.
    }
    await link?.dispose().catch(() => {});
    server?.close();
    await core?.dispose().catch(() => {});
    quitApp();
    await sys?.dispose().catch(() => {});
    pointer?.dispose();
    if (!rows.length) return;
    const table = latencyTable(rows);
    console.log(`\nVoice to action (${OS}), ms from the final reaching the editor:\n${table}\n`);
    mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, `voice-latency-${MAC ? 'macos' : 'windows'}.json`);
    const result: LatencyResult = { version: 1, platform: process.platform, os: `${os.type()} ${os.release()}`, at: new Date().toISOString(), method: METHOD, rows, samples };
    writeFileSync(file, JSON.stringify(result, null, 2));
    console.log(`Written to ${file}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Voice to action (${OS})\n\n${latencyMarkdown(rows)}\n\n`);
  }, 120_000);

  /** A VoiceRun of its own (a new voice chat at its first request); the link's messages go to it from now on. */
  function newRun(): VoiceRun {
    run?.dispose();
    return new VoiceRun({
      core,
      agent: () => 'demo',
      show: () => {},
      reply: (m) => {
        link.reply(m);
        const w = cur;
        if (!w) return;
        w.replies.push(m.type);
        if (m.type === 'said' && w.finalAt !== undefined && w.saidAt === undefined) w.saidAt = now();
      },
      error: (err) => {
        if (cur) cur.error ??= String(err).slice(0, 300);
      },
    });
  }

  function answer(requestId: string, how: 'allow' | 'allowChat'): void {
    if (answered.has(requestId)) return;
    answered.add(requestId);
    if (cur) cur.card = true;
    core.answerBridge(requestId, how);
  }

  // ---- The planner: the agent's "thinking", scripted ----

  async function onPlanner(rq: IncomingMessage, rs: ServerResponse): Promise<void> {
    const body = await new Promise<string>((r) => {
      let s = '';
      rq.on('data', (c: Buffer) => (s += c.toString('utf8')));
      rq.on('end', () => r(s));
    });
    let say = 'Done.';
    if (rq.url === '/turn') {
      try {
        say = await plan(String((JSON.parse(body) as { text?: string }).text ?? ''));
      } catch (err) {
        say = `It did not work: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300);
      }
    }
    rs.setHeader('content-type', 'application/json');
    rs.end(rq.url === '/steer' ? JSON.stringify({ outcome: 'promptRequired' }) : JSON.stringify({ say }));
  }

  /** "Open Notepad and type hello": the app opened, then the word typed, as a model's two tool calls would be. */
  async function plan(text: string): Promise<string> {
    const chatId = run.voiceChat;
    if (!chatId || !/\bopen\b/i.test(text) || !/\btype hello\b/i.test(text)) return 'That is not part of the benchmark: nothing was done.';
    await core.bridgeCall(chatId, { tool: 'system_open', app: app.name } satisfies SystemCall, never);
    try {
      await core.bridgeCall(chatId, { tool: 'system_ui_type', app: app.front, text: 'hello' } satisfies SystemCall, never);
    } catch (err) {
      // After the timed call: said in the sample, not a failed run.
      if (cur) cur.error ??= `typing after the open: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`;
      return `Opened ${app.name}; typing did not work.`;
    }
    return `Opened ${app.name} and typed hello.`;
  }

  // ---- The apps (the harness's, not timed) ----

  function appRunning(): boolean {
    try {
      if (MAC) {
        execFileSync('/usr/bin/pgrep', ['-x', app.name], { stdio: 'ignore' });
        return true;
      }
      return /notepad\.exe/i.test(execFileSync('tasklist.exe', ['/FI', 'IMAGENAME eq notepad.exe', '/NH'], { encoding: 'utf8', windowsHide: true }));
    } catch {
      return false;
    }
  }

  function quitApp(): void {
    try {
      if (MAC) execFileSync('/usr/bin/pkill', ['-x', app.name], { stdio: 'ignore' });
      else execFileSync('taskkill.exe', ['/F', '/IM', 'notepad.exe'], { stdio: 'ignore', windowsHide: true });
    } catch {
      // Not running.
    }
  }

  /** Quits the app and waits until it is gone, so "open" is a cold start. */
  async function coldApp(): Promise<void> {
    quitApp();
    await waitFor(() => !appRunning(), 10_000, 100);
    await sleep(500);
  }

  /** The document open in the app (the harness opens it, as the person had it open before speaking). */
  async function docOpen(): Promise<void> {
    if (appRunning()) return;
    if (MAC) execFileSync('/usr/bin/open', ['-a', app.name, doc], { stdio: 'ignore', timeout: 60_000 });
    else spawn('notepad.exe', [doc], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    await waitFor(() => appRunning(), 20_000, 200);
    await sleep(2000);
  }

  // ---- Saying something, timed ----

  let seq = 0;

  /** Sends `words` as the Companion sends a final, waits until what it started is over, and returns its times. */
  async function say(s: Said, kind: 'instant' | 'agent'): Promise<LatencySample> {
    const p: Pending = { utterance: `v${++seq}-${Date.now().toString(36)}`, sentAt: now(), firstOpen: false, firstSettled: false, card: false, replies: [] };
    cur = p;
    client.send(wire.final(p.utterance, 0, s.words, undefined, app.front));
    // Over when the first call settled and no chat still works, and the editor answered (or said it could not); an
    // answer that does not come ends it 1.5 s after the chats went idle (only the next request waits for that).
    let idleSince: number | undefined;
    const over = () => {
      if (!p.firstSettled || [...chats, ...(run.voiceChat ? [run.voiceChat] : [])].some((id) => core.chat(id)?.busy)) {
        idleSince = undefined;
        return false;
      }
      if (p.saidAt !== undefined || p.replies.includes('error') || p.ok === false) return true;
      idleSince ??= Date.now();
      return Date.now() - idleSince >= 1500;
    };
    const ended = await waitFor(over, kind === 'agent' ? 90_000 : 30_000, 20);
    await run.idle();
    cur = undefined;
    const at = (t?: number) => (t === undefined || p.finalAt === undefined ? null : Math.round((t - p.finalAt) * 10) / 10);
    const ok = ended && !!p.ok && p.tool === s.tool && p.doneAt !== undefined;
    const note = !ended
      ? `not over within ${kind === 'agent' ? 90 : 30} s`
      : p.finalAt === undefined
        ? 'the final never reached the editor'
        : p.tool !== undefined && p.tool !== s.tool
          ? `the first call was ${p.tool}, not ${s.tool}`
          : p.error;
    return {
      ok,
      linkMs: p.finalAt === undefined ? null : Math.round((p.finalAt - p.sentAt) * 10) / 10,
      handedMs: at(p.handedAt),
      checkMs: p.checkMs ?? null,
      againMs: p.againMs ?? null,
      dispatchedMs: at(p.startAt),
      actedMs: at(p.doneAt),
      saidMs: at(p.saidAt),
      ...(p.tool ? { tool: p.tool } : {}),
      card: p.card,
      ...(note ? { note } : {}),
    };
  }

  function logSample(name: string, i: number, x: LatencySample): void {
    const f = (v: number | null) => (v === null ? '-' : `${Math.round(v)}`);
    console.log(`[voice-latency] ${name} #${i}${x.warmUp ? ' (warm-up)' : ''}: ${x.ok ? 'ok' : 'FAILED'} handed ${f(x.handedMs)} dispatched ${f(x.dispatchedMs)} acted ${f(x.actedMs)} said ${f(x.saidMs)} ms (link ${f(x.linkMs)} ms)${x.card ? ', a card asked' : ''}${x.note ? `; ${x.note}` : ''}`);
  }

  function row(kind: 'instant' | 'agent', name: string, s: Said, list: LatencySample[]): LatencyRow {
    samples[name] = list;
    const r = summarize(OS, kind, name, s.words, s.tool, list);
    rows.push(r);
    for (const x of list.filter((y) => !y.warmUp && !y.ok)) console.log(`::warning title=Voice to action::${name} failed once on ${OS}: ${x.note ?? 'no reason given'}`);
    return r;
  }

  for (const s of instantSaid(MAC)) {
    it(`instant: "${s.words}" (${RUNS} runs)`, async (ctx) => {
      if (blocked) ctx.skip();
      // A voice chat of its own: its first request makes the chat (the warm-up), and every command stays well under
      // app control's 30 actions a minute in a chat.
      run = newRun();
      const list: LatencySample[] = [];
      for (let i = 0; i <= RUNS; i++) {
        if (s.cold) await coldApp();
        else await docOpen();
        const x = await say(s, 'instant');
        if (i === 0) x.warmUp = true;
        list.push(x);
        logSample(s.name, i, x);
        await sleep(200);
      }
      const r = row('instant', s.name, s, list);
      expect(r.ok, `"${s.words}" worked at least once`).toBeGreaterThan(0);
    }, 300_000);
  }

  it(`agent: "${agentSaid(MAC).words}" in a new voice chat and as the next turn (${AGENT_RUNS} runs each)`, async (ctx) => {
    if (blocked) ctx.skip();
    const s = agentSaid(MAC);
    const fresh: LatencySample[] = [];
    const next: LatencySample[] = [];
    for (let i = 1; i <= AGENT_RUNS; i++) {
      run = newRun();
      await coldApp();
      const a = await say(s, 'agent');
      fresh.push(a);
      logSample(`${s.name} (new chat)`, i, a);
      await coldApp();
      const b = await say(s, 'agent');
      next.push(b);
      logSample(`${s.name} (next turn)`, i, b);
    }
    const r1 = row('agent', `${s.name} (new chat)`, s, fresh);
    const r2 = row('agent', `${s.name} (next turn)`, s, next);
    expect(r1.ok + r2.ok, 'the agent\'s task worked at least once').toBeGreaterThan(0);
  }, 600_000);

  /** Polls until `ok`, at most `ms`. */
  async function waitFor(ok: () => boolean, ms: number, every: number): Promise<boolean> {
    const end = Date.now() + ms;
    for (;;) {
      if (ok()) return true;
      if (Date.now() > end) return false;
      await sleep(every);
    }
  }
});
