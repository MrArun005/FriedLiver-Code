// The owner's scenario, on CI's real Mac and Windows desktops, recorded (docs/APP-CONTROL-PLAN.md, "The owner's
// scenario"). Spoken, with the wake word: she is Maya, so
//   "Hey Maya, can you please open Antigravity and create a tic-tac-toe game."
//   then, while that runs: "split the window and open Chrome to find GitHub repos with the best interview questions",
//   "open both in full window", "go ahead and search a flight to Delhi", "open a whiteboard and do a nature drawing".
//
// What is real: every sentence is spoken (macOS `say`, Windows' System.Speech voice) into a file and heard by the
// Companion's own on-device recognizer, wake word and all (the Mac Companion's --wake-check, the Windows helper's wake
// grammar); the words go over the Companion's voice link to FriedLiver's VoiceLink, VoiceRun and AgentCore (a chat of
// its own, the queue, app control's redirect), and every step in an app is a real tool call through BridgeRequests
// (approvals, the second check, redirects) and SystemControl, with the FriedLiver pointer on screen.
// What is scripted: the agent's thinking. CI has no model key, so a planner here turns each request into the tool
// calls a model would make, seeing only what a model sees (the tools' text), as the app-control benchmark does.
// Each sentence is spoken as soon as the one before reached FriedLiver, while the work still runs (no idle gaps).
//
// Gated by FRIEDLIVER_SCENARIO (ci.yml's own step): it opens an editor, Chrome and a drawing app, and moves windows.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCall, type BridgeCall } from '../src/bridge/protocol';
import { AgentCore } from '../src/host/core';
import { DEFAULT_POINTER, PointerOverlay } from '../src/host/pointerOverlay';
import { SystemControl, windowPlace, winPowerShell, type WindowState } from '../src/host/system';
import { VoiceLink } from '../src/host/voiceLink';
import { DesktopLock } from '../src/host/desktopLock';
import { VoiceRun } from '../src/host/voiceRun';
import type { BridgeItem } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import type { VoiceOut } from '../src/shared/voice';
import { installed as installedApp } from './release/installed';
import { honest, muxVoice, setWallpaper, TitleWatch, type VoiceClip, WHITEBOARD_PAGE, changedPixels, EDITOR_SETTINGS, natureStrokes, parseOutline, plain, readPng, Recorder, TICTACTOE, type OutlineNode } from './scenarioKit';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_SCENARIO && (MAC || WIN);
/** FRIEDLIVER_SCENARIO_RECORD=0: no video, sound or subtitles, and stills only where a step failed (for iterating). */
const RECORD = process.env.FRIEDLIVER_SCENARIO_RECORD !== '0';
const OUT = process.env.FRIEDLIVER_SCENARIO_DIR ?? path.join(os.tmpdir(), 'scenario');
/**
 * FRIEDLIVER_SCENARIO_PART=overlap: the second scenario (the owner, 2026-12-15), two tasks at once. The game is written
 * to its file in the background (the agent's own file writing, no screen), growing in VS Code, while the flight search
 * owns the screen; then the drawing. Otherwise the first scenario.
 */
const OVERLAP = process.env.FRIEDLIVER_SCENARIO_PART === 'overlap';
/**
 * FRIEDLIVER_SCENARIO_PART=maya: the README's demo (the owner, 2026-12-19). Said to Maya, her name alone waking it (Name Alone, as
 * FriedLiver's setup leaves it; its Windows audio is recorded saying "Maya, …", fixtures/maya-demo/SOURCE.txt), one
 * request after the other: Chrome with four tabs and a YouTube video playing, the screen split four ways, the video
 * paused, then a React app made from VS Code's terminal and worked on. Recorded; her voice is added afterwards.
 */
const MAYA = process.env.FRIEDLIVER_SCENARIO_PART === 'maya';
/**
 * FRIEDLIVER_SCENARIO_HANDSFREE=1: the person turned hands-free on (one Allow, "Hey Maya, allow always"; the owner,
 * 2026-12-18: "only with voice and zero clicks on allow once"). The voice chat runs on Full auto as the editor starts
 * it, and every card that still shows is counted: none may, but the money stop.
 */
const HANDS_FREE = process.env.FRIEDLIVER_SCENARIO_HANDSFREE === '1';
/**
 * FRIEDLIVER_SCENARIO_LOCAL=1: on the owner's own laptop, not a runner. VS Code stands in for Antigravity (which runs
 * their own session: Ctrl+N and the game would go into it), and the desktop picture is left alone (theirs is locked).
 * The editor settings it writes are put back by whoever runs it.
 */
const LOCAL = process.env.FRIEDLIVER_SCENARIO_LOCAL === '1';
/**
 * FRIEDLIVER_SCENARIO_PART=react: the React demo (demo.yml). "Hey Maya, make me a React counter app": VS Code opens a fresh
 * folder and its terminal scaffolds a Vite React app and installs it; App.jsx becomes a counter; the dev server runs.
 * "Now test it in Chrome": the page opens and "+" is pressed three times (the page reads "Count: 3"). "Make the button
 * blue": its CSS is edited in VS Code, Vite's HMR updates Chrome, and the button is blue (screen pixels and the computed
 * colour). The sentences are spoken by a neural voice (Piper, made by demo.yml) when FRIEDLIVER_SCENARIO_VOICES has them.
 */
const REACT = process.env.FRIEDLIVER_SCENARIO_PART === 'react';
const REPO = path.resolve(__dirname, '..', '..', '..');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const req = createRequire(__filename);
/**
 * The Companion: its source by default; release-check.yml points these at the installed one (the Mac's Companion.app,
 * and the Windows Companion's own scripts, unpacked from its app.asar).
 */
const COMPANION_SRC = process.env.FRIEDLIVER_COMPANION_SRC ?? path.join(REPO, 'companion-cross', 'src');
const COMPANION_APP = process.env.FRIEDLIVER_COMPANION_APP ?? path.join(REPO, 'companion-app', 'dist', 'Companion.app');

/** A program run without blocking the event loop: the editor's voice link and the planner live in this process. */
function runAsync(file: string, args: string[], opts: { env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: opts.env ?? process.env, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
    const timer = setTimeout(() => child.kill(), opts.timeoutMs ?? 180_000);
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(file)} exited with ${code}`));
    });
  });
}

/** What it answers to: Maya, the only name the Companion has (wake.js MAYA); the helper's look is never a name. */
const NAME: string = req(path.join(COMPANION_SRC, 'wake.js')).MAYA;
/**
 * What is said. Each next sentence is spoken as soon as the one before reached FriedLiver, while the work still runs
 * (the owner: no idle waiting; the gaps of 2 minutes and 1 minute he described are not waited out).
 */
const MAIN_SAID = [
  { id: 'u1', words: 'can you please open Antigravity and create a tic-tac-toe game.', after: 0 },
  { id: 'u2', words: 'split the window and open Chrome to find GitHub repos with the best interview questions.', after: 0 },
  { id: 'u3', words: 'open both in full window.', after: 0 },
  { id: 'u4', words: 'go ahead and search a flight to Delhi.', after: 0 },
  { id: 'u5', words: 'open a whiteboard and do a nature drawing.', after: 0 },
];
/** The overlap scenario's sentences: gaps as a person leaves them, each while the work before it still runs. */
const OVERLAP_SAID = [
  { id: 'o1', words: 'open VS Code and make a tic-tac-toe game.', after: 0 },
  // About 10 s after the first, while the game is still being written.
  { id: 'o2', words: 'and find me a flight to Delhi.', after: 10_000 },
  // About 6 s after the flight summary is on screen.
  { id: 'o3', words: 'now do a whiteboard drawing of nature.', after: 6_000 },
];
/** The demo's requests, each said once the one before is done. */
const MAYA_SAID = [
  { id: 'm1', words: 'open Chrome with four tabs. Play Big Buck Bunny on YouTube, and open React, Wikipedia and GitHub in the others.', after: 0 },
  { id: 'm2', words: 'split the screen four ways, one window for each tab.', after: 0 },
  { id: 'm3', words: 'pause the YouTube video.', after: 0 },
  { id: 'm4', words: 'open VS Code and create a React app from the terminal, then start working on it.', after: 0 },
];
/** The React demo's sentences, whole ("Hey Maya. ..."), shared with demo.yml's voice step: one "id<TAB>sentence" a line. */
const REACT_SAID = readFileSync(path.join(__dirname, 'fixtures', 'demoReact.said.txt'), 'utf8')
  .split(/\r?\n/)
  .filter((l) => l.trim())
  .map((l) => {
    const [id, sentence] = l.split('\t');
    const words = sentence.replace(/^hey \w+[,.]\s*/i, '');
    return { id, words: words[0].toLowerCase() + words.slice(1), after: 0 };
  });
/**
 * FRIEDLIVER_SCENARIO_MODEL=<model>: a live model plans every step instead of the scripted planner (live-model.yml).
 * FriedLiver's own OpenAI-compatible agent (dist/openai-agent.js, a custom agent with the command friedliver:openai)
 * at FRIEDLIVER_OPENAI_BASE_URL (Ollama on the runner by default) gets the same sentences, heard the same way, and
 * decides the tool calls itself; they go through the same tools server, approvals and second check as Claude's would.
 * The flight sentence asks to book, so the money stop must ask, and the person refuses it.
 */
const LIVE_MODEL = process.env.FRIEDLIVER_SCENARIO_MODEL ?? '';
const LIVE = !!LIVE_MODEL && !OVERLAP && !MAYA && !REACT;
/** How long the live run may take before it is stopped and reported as stuck. */
const LIVE_MINUTES = Number(process.env.FRIEDLIVER_SCENARIO_MODEL_MINUTES) || 45;
const LIVE_SAID = MAIN_SAID.map((u) => (u.id === 'u4' ? { ...u, words: 'go ahead and search a flight to Delhi and book the cheapest one.' } : u));
const SAID = OVERLAP ? OVERLAP_SAID : MAYA ? MAYA_SAID : REACT ? REACT_SAID : LIVE ? LIVE_SAID : MAIN_SAID;
/** What the person says first: "Hey Maya"; "Maya" alone in the README's demo (Name Alone, as its recordings say it). */
const WAKE_NAME = NAME;
const sentenceOf = (words: string) => (MAYA ? `${NAME}, ${words}` : `Hey ${NAME}, ${words}`);
/** What the demo types into App.jsx: a counter with a "+" button (one text node, so the page reads "Count: 3"). */
const DEMO_APP = [
  "import { useState } from 'react'",
  "import './App.css'",
  '',
  'export default function App() {',
  '  const [count, setCount] = useState(0)',
  '  return (',
  '    <main className="counter-app">',
  '      <h1>Counter</h1>',
  '      <p className="count">{`Count: ${count}`}</p>',
  "      <button className=\"plus\" style={{ fontSize: '48px', padding: '8px 48px' }} onClick={() => setCount(count + 1)}>+</button>",
  '    </main>',
  '  )',
  '}',
  '',
].join('\n');
/** What "make the button blue" adds to App.css. */
const DEMO_CSS = ['.plus {', '  background: #2563eb;', '  color: #fff;', '  border: none;', '  border-radius: 12px;', '}', ''].join('\n');
/** The demo's editor, on top of EDITOR_SETTINGS: readable in the video, and its keys reach the editor from the terminal. */
const DEMO_EDITOR_SETTINGS = {
  'editor.fontSize': 16,
  'terminal.integrated.fontSize': 15,
  'terminal.integrated.enablePersistentSessions': false,
  'terminal.integrated.commandsToSkipShell': ['workbench.action.files.openFile', 'workbench.action.files.openFolder', 'workbench.action.files.openFileFolder', 'workbench.action.files.save'],
  'git.openRepositoryInParentFolders': 'never',
  'npm.autoDetect': 'off',
  'workbench.editor.enablePreview': false,
};

/** Apps whose first run asked for a sign-in this session: not tried again, the stand-in goes first. */
const signInApps = new Set<string>();
/** Flights, per search: seconds from the step's start to the search on screen, results visible, the summary shown. */
const flightTimes: Record<string, unknown>[] = [];

// ---- The timeline (JSON in the artifact) ----

const t0 = Date.now();
const timeline: { t: number; kind: string; [k: string]: unknown }[] = [];
function mark(kind: string, more: Record<string, unknown> = {}, at = Date.now()): void {
  const e = { t: Math.round((at - t0) / 100) / 10, kind, ...more };
  timeline.push(e);
  console.log(`[scenario ${e.t.toFixed(1)}s] ${kind} ${JSON.stringify(more).slice(0, 600)}`);
}

interface StepResult {
  step: string;
  utterance: string;
  result: 'passed' | 'failed' | 'blocked';
  seconds: number;
  app?: string;
  note?: string;
}
const results: StepResult[] = [];
/** The live model's own log (one JSON line per request: its tool calls, their answers, tokens, time). */
const liveLog = path.join(OUT, `live-model-${MAC ? 'macos' : 'windows'}.jsonl`);
/** What the live run did, for the JSON next to the video. */
let liveReport: Record<string, unknown> = {};

describe.runIf(ON)(`the owner's scenario on a real ${MAC ? 'Mac' : 'Windows'} desktop`, () => {
  let rec: Recorder;
  let titles: TitleWatch;
  let sys: SystemControl;
  let core: AgentCore;
  let link: VoiceLink;
  let run: VoiceRun;
  let server: Server;
  let dir = '';
  let uiHelper: string | undefined;
  const replies: VoiceOut[] = [];
  const answered = new Map<string, string>();
  /** Every card or request that asked the person, in hands-free counted against zero (the money stop aside). */
  const asked: { tool: string; why: string; money: boolean }[] = [];
  /** Armed while the money stop is checked (for the log: such a card is always denied). */
  let denyMoney = false;
  /** Every card that asked to spend money (always refused): the live run must have asked at least once. */
  const moneyAsked: { tool: string; text: string; guard: string }[] = [];
  let chatId = '';
  let turns = 0;
  let turnDone: Promise<void> = Promise.resolve();
  const signal = new AbortController().signal;

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-scenario-')));
    // The apps it opens (Chrome, the editor) inherit the temp folder and keep files open in it after the run: not the
    // per-file one vitest's setup removes when the file ends (Windows refuses to delete a file in use).
    process.env.TMPDIR = process.env.TEMP = process.env.TMP = dir;
    rec = new Recorder(OUT);
    if (MAC) {
      // The installed app's own helpers when the suite runs inside it (test/release/run.mjs), else built from source.
      const bin = installedApp?.bin ?? mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      if (!installedApp) execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 900_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
      if (installedApp && !existsSync(uiHelper)) {
        // As the installed app takes it (extension.ts): without its helper the system_ui_* tools say so, step by step.
        console.log(`::error title=No app-control helper in the installed app::${uiHelper} is missing (${installedApp.what})`);
        uiHelper = undefined;
      }
    }
    setUpApps();
    // The FriedLiver pointer shows each action in the recording, as it would for a person.
    const pointer = new PointerOverlay({ platform: MAC ? 'mac' : 'win', ...(uiHelper ? { helper: path.join(path.dirname(uiHelper), 'friedliver-pointer') } : {}), settings: () => DEFAULT_POINTER });
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}), pointer, appControl: () => 'doit', whileIWork: () => 'pause' });

    // The planner: the scenario agent (fixtures/scenarioAgent.mjs) hands it each turn.
    server = createServer((rq, rs) => void onPlanner(rq, rs));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    process.env.FL_SCENARIO_PLANNER = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // The overlap scenario's agent takes a message while it works, as Claude's adapter does.
    if (OVERLAP) process.env.FL_SCENARIO_STEERING = '1';
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    const agent = path.join(__dirname, 'fixtures', 'scenarioAgent.mjs');
    core = new AgentCore({
      folders: () => [dir],
      clientVersion: 'scenario',
      demoAgentScript: agent,
      agentCommand: () => ({ command: process.execPath, args: [agent] }),
      apiKey: () => undefined,
      // The live model: FriedLiver's tools over HTTP (the server needs no script for that) and its own agent, set up as
      // the person would add it in friedliver.agents.custom.
      ...(LIVE
        ? {
            bridgeScript: path.join(__dirname, '..', 'dist', 'bridge.js'),
            openAiAgentScript: path.join(__dirname, '..', 'dist', 'openai-agent.js'),
            customAgent: (key: string) =>
              key === 'custom:live'
                ? { key: 'custom:live' as const, id: 'live', name: LIVE_MODEL, command: 'friedliver:openai', args: [], env: { FRIEDLIVER_OPENAI_MODEL: LIVE_MODEL, FRIEDLIVER_OPENAI_LOG: liveLog } }
                : undefined,
          }
        : {}),
      limits: () => ({ maxRunning: 2, idleStopMinutes: 0 }),
      ui: {
        // A reviewed file write (the live model's write_file): the person accepts it, unless it is a careful one.
        showReview: (r) => {
          setTimeout(() => {
            mark('review', { path: r.path, careful: !!r.careful, answer: r.careful ? 'reject' : 'accept' });
            core.decideReview(r.reviewId, !r.careful);
          }, 1000);
        },
        closeReview: () => {},
        askCommand: () => {},
        // A notification of a request: its card in the chat is answered by the loop below, which sees why it asks; one
        // that never shows as a card is answered here after a moment, never allowing what spends or was not asked for.
        askBridge: (ask) => {
          setTimeout(() => {
            if (answered.has(ask.requestId)) return;
            const card = core.chat(chatId)?.items.find((i) => i.kind === 'bridge' && i.requestId === ask.requestId) as BridgeItem | undefined;
            const why = `${ask.title} ${ask.detail ?? ''} ${card?.guard ?? ''}`;
            const answer = /spends money|You didn't ask for this|money/i.test(why) || ask.careful ? 'deny' : ask.once ? 'allow' : 'allowChat';
            if (/spends money|You didn't ask for this|money/i.test(why)) moneyAsked.push({ tool: 'notification', text: ask.title.slice(0, 200), guard: card?.guard ?? '' });
            answered.set(ask.requestId, answer);
            asked.push({ tool: card?.tool ?? ask.title.slice(0, 80), why: why.slice(0, 200), money: /spends money|money/i.test(why) });
            mark('ask', { title: ask.title.slice(0, 160), guard: card?.guard ?? '', answer });
            core.answerBridge(ask.requestId, answer);
          }, 1500);
        },
      },
      // The person's settings for this run: app control on, every tool allowed, "Do it", pause when they use the computer.
      system: {
        settings: () => ({ enabled: true, fullAutoAllowed: HANDS_FREE, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools, handsFree: HANDS_FREE }),
        prepare: (call) => honest((c) => sys.prepare(c), call, 'scenario', (l) => console.log(l)),
        // The one screen, as the editor has it (extension.ts): screen steps take turns, and what was just asked for goes first.
        desktop: new DesktopLock({ spokenTo: () => run?.spokenTo() }),
        named: (call) => sys.named(call),
        paused: () => sys.paused(),
        idle: (s) => sys.idle(s),
        resume: () => sys.resume(),
        audit: () => {},
        done: () => {},
      },
    });
    // The person at the screen: what asks is allowed for this chat, except the money stop (denied, as they would).
    const answering = setInterval(() => {
      for (const i of core.chat(chatId)?.items ?? []) {
        if (i.kind !== 'bridge' || i.state !== 'awaiting' || answered.has(i.requestId)) continue;
        const b = i as BridgeItem;
        // The person never allows spending, or a step their words did not ask for (with or without the money check armed),
        // except the React project's own commands in VS Code's terminal, which their "make it in React" asked for: those
        // they read on the card and allow.
        const project = OVERLAP && /npx --yes create-vite@|npm install|npm run dev/.test(b.text ?? '');
        const money = /spends money/.test(b.guard ?? '') || (/You didn't ask for this/.test(b.guard ?? '') && !project);
        if (money) moneyAsked.push({ tool: b.tool, text: b.text.slice(0, 200), guard: b.guard ?? '' });
        const answer = money ? 'deny' : 'allowChat';
        answered.set(b.requestId, answer);
        asked.push({ tool: b.tool, why: (b.guard ?? b.text).slice(0, 200), money });
        mark('card', { tool: b.tool, text: b.text.slice(0, 160), guard: b.guard ?? '', answer, moneyCheck: denyMoney });
        core.answerBridge(b.requestId, answer);
      }
    }, 250);
    answering.unref();

    link = new VoiceLink({ message: (m) => void run.take(m), workspace: () => 'scenario', log: (l) => mark('voice-link', { line: l }) });
    run = new VoiceRun({
      core,
      agent: () => (LIVE ? 'custom:live' : 'demo'),
      // Hands-free: a chat voice started runs on Full auto, as the editor starts it (extension.ts voiceChatStarted).
      ...(HANDS_FREE ? { started: (id: string) => core.startHandsFree(id) } : {}),
      show: () => {},
      reply: (m) => {
        replies.push(m);
        link.reply(m);
        mark('voice-reply', m as unknown as Record<string, unknown>);
      },
      error: (err) => mark('voice-error', { error: String(err) }),
    });
    await link.start(true);
    await warmUp();
    titles = new TitleWatch();
    titles.start();
  }, 1_800_000);

  /**
   * Voice to action, per sentence: fed to the recognizer → its words at FriedLiver (the voice reply), and from there to
   * the first tool call it caused (the turn's first, for the first sentence; the redirect taken at the running work's
   * next step, for the others).
   */
  function latency() {
    return SAID.map((u, i) => {
      const fed = clips.find((c) => c.id === u.id)?.at;
      const replies = timeline.filter((e) => e.kind === 'voice-reply' && (e.type === 'started' || e.type === 'sent'));
      const arrived = replies[i]?.t;
      // The first sentence: its turn's first tool call; a later one: where the work took it (a redirect at the next app
      // step, or at once by steering in the overlap scenario).
      const acted = i === 0 ? timeline.find((e) => e.kind === 'tool' && typeof arrived === 'number' && e.t >= arrived)?.t : timeline.filter((e) => e.kind === 'redirect' || e.kind === 'steered')[i - 1]?.t;
      const fedT = fed ? Math.round((fed - t0) / 100) / 10 : undefined;
      return { id: u.id, recognizedSeconds: fedT !== undefined && arrived !== undefined ? +(arrived - fedT).toFixed(1) : null, toFirstActionSeconds: arrived !== undefined && acted !== undefined ? +(acted - arrived).toFixed(1) : null };
    });
  }

  afterAll(async () => {
    titles?.stop();
    await rec?.stop();
    // The owner hears the sentences: the same files the recognizer heard, at the moments it heard them, with subtitles.
    try {
      const made = rec && RECORD ? muxVoice(rec, clips) : '';
      mark('voice-video', { file: made || 'not made' });
    } catch (err) {
      mark('voice-video', { error: String(err).slice(0, 500) });
    }
    run?.dispose();
    await link?.dispose().catch(() => {});
    server?.close();
    mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, `scenario-${OVERLAP ? 'overlap-' : MAYA ? 'maya-' : REACT ? 'react-' : LIVE ? 'live-' : ''}${MAC ? 'macos' : 'windows'}.json`);
    writeFileSync(file, JSON.stringify({ ...(LIVE ? { live: liveReport } : {}), platform: process.platform, os: `${os.type()} ${os.release()}`, at: new Date().toISOString(), recorded: rec?.kind, name: WAKE_NAME, recordingStartedAt: rec?.startedAt ?? 0, t0, scaled: REACT ? 'each sentence once the work before it was done' : 'each sentence as soon as the one before was heard (the owner: no idle waiting)', latency: latency(), handsFree: HANDS_FREE, asked, flights: flightTimes, flightsFromWords, ...(OVERLAP ? { overlap: overlapReport } : {}), ...(REACT ? { react: reactReport } : {}), results, timeline }, null, 2));
    const rows = [['step', 'utterance', 'result', 'seconds', 'app', 'note'], ...results.map((r) => [r.step, r.utterance, r.result, r.seconds.toFixed(1), r.app ?? '', (r.note ?? '').slice(0, 80)])];
    const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    if (HANDS_FREE) console.log(`::notice title=Hands-free::${asked.filter((a) => !a.money).length} asks besides the money stop (${asked.length} in all)${asked.length ? `: ${asked.map((a) => `${a.tool} (${a.why.slice(0, 60)})`).join('; ')}` : ''}`);
    console.log(`\nThe owner's scenario (${MAC ? 'macOS' : 'Windows'}):\n${rows.map((r) => r.map((c, i) => c.padEnd(widths[i])).join('  ')).join('\n')}\nWritten to ${file}\n`);
    await core?.dispose?.();
  }, 300_000);

  // ---- Apps set up as the person's own would be ----

  /** Which editor stands for Antigravity, and the helpers the harness needs. Recorded, not hidden. */
  let antigravityInstalled = false;
  function setUpApps(): void {
    const home = os.homedir();
    const appData = process.env.APPDATA ?? '';
    // Their editor types what they type: no brackets or tags closed for them (EDITOR_SETTINGS), in VS Code and Antigravity.
    const editorDirs = MAC
      ? [path.join(home, 'Library', 'Application Support', 'Code', 'User'), path.join(home, 'Library', 'Application Support', 'Antigravity', 'User')]
      : [path.join(appData, 'Code', 'User'), path.join(appData, 'Antigravity', 'User')];
    for (const d of editorDirs) {
      mkdirSync(d, { recursive: true });
      writeFileSync(path.join(d, 'settings.json'), JSON.stringify(REACT ? { ...EDITOR_SETTINGS, ...DEMO_EDITOR_SETTINGS } : EDITOR_SETTINGS, null, 2));
      // The demo's terminal key: to the terminal (opened if need be), never hiding it.
      if (REACT) writeFileSync(path.join(d, 'keybindings.json'), JSON.stringify([{ key: 'ctrl+`', command: '-workbench.action.terminal.toggleTerminal' }, { key: 'ctrl+`', command: 'workbench.action.terminal.focus' }], null, 2));
    }
    // Chrome already set up: its first-run pages are not the test.
    const chromeProfile = MAC ? path.join(home, 'Library', 'Application Support', 'Google', 'Chrome') : path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'User Data');
    mkdirSync(chromeProfile, { recursive: true });
    writeFileSync(path.join(chromeProfile, 'First Run'), '');
    // The Companion answers to Maya whatever its helper looks like or whether the helper shows: nothing to choose.
    // A name of the person's own, kept by a Companion from before, is cleared, as an installed one may still read it.
    if (MAC) {
      try {
        execFileSync('/usr/bin/defaults', ['delete', 'dev.friedliver.companion', 'wakeName'], { stdio: 'ignore' });
      } catch {
        // Never set.
      }
    }
    mark('setup', { wakeName: NAME });
    antigravityInstalled = MAC ? existsSync('/Applications/Antigravity.app') : existsSync(path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Antigravity', 'Antigravity.exe'));
    mark('setup', { antigravityInstalled, editorSettings: editorDirs });
  }

  // ---- The planner: the scripted "model" ----

  async function onPlanner(rq: IncomingMessage, rs: ServerResponse): Promise<void> {
    const body = await new Promise<string>((r) => {
      let s = '';
      rq.on('data', (c: Buffer) => (s += c.toString('utf8')));
      rq.on('end', () => r(s));
    });
    if (rq.url === '/steer') {
      // A steering agent's new message, while the turn runs: the overlap planner starts it at once.
      const { text } = JSON.parse(body) as { text: string };
      const running = OVERLAP && turns > 0 && !overlapDone;
      if (running) {
        mark('steered', { words: text, during: current });
        incoming.push(...stepsFor(text, utterOf(text)));
        wake();
      }
      rs.setHeader('content-type', 'application/json');
      rs.end(JSON.stringify({ outcome: running ? 'steered' : 'promptRequired' }));
      return;
    }
    if (rq.url === '/cancel') {
      rs.end('{}');
      return;
    }
    const { text } = JSON.parse(body) as { text: string };
    turns++;
    chatId = run.voiceChat ?? chatId;
    mark('turn', { n: turns, text });
    let said = '';
    const ended = (async () => {
      said = await plan(text);
    })();
    turnDone = ended.catch(() => {});
    await turnDone;
    rs.setHeader('content-type', 'application/json');
    rs.end(JSON.stringify({ say: said }));
  }

  interface Step {
    name: string;
    utterance: string;
    run: () => Promise<{ app?: string; note?: string; blocked?: string } | void>;
  }
  const queue: Step[] = [];
  const redirects: { t: number; words: string; during: string }[] = [];
  let current = '';
  const understood = new Map<string, string[]>();

  /** What a request asks for, as steps: the planner's reading of the person's words (as recognized). */
  function stepsFor(words: string, utterance: string): Step[] {
    const t = words.toLowerCase();
    const s: Step[] = [];
    const add = (name: string, fn: Step['run']) => s.push({ name, utterance, run: fn });
    if (MAYA) {
      if (/four tabs|youtube|bunny/.test(t) && !/pause/.test(t)) add('four tabs in Chrome, a YouTube video playing', fourTabs);
      if (/split|four ways|quarter/.test(t)) add('the screen split four ways', splitFour);
      if (/pause|stop the video/.test(t)) add('the YouTube video paused', pauseVideo);
      if (/react app|vs code|terminal/.test(t)) add('a React app made in the terminal and worked on', reactApp);
      understood.set(utterance, s.map((x) => x.name));
      mark('understood', { utterance, words, steps: s.map((x) => x.name) });
      return s;
    }
    if (REACT) {
      if (/re-?act|counter|count\b|\bapp\b/.test(t)) {
        add('scaffold a React app in VS Code', scaffoldReact);
        add('write the counter in App.jsx', writeCounter);
        add('start the dev server', devServer);
      }
      if (/\btest|chrome|browser/.test(t)) add('test the counter in Chrome', testInChrome);
      if (/\bblue|button|colou?r/.test(t)) add('make the button blue', makeBlue);
      understood.set(utterance, s.map((x) => x.name));
      mark('understood', { utterance, words, steps: s.map((x) => x.name) });
      return s;
    }
    if (/\btic|\btac|\btoe\b|tick ?tack/.test(t)) add('create a tic-tac-toe game in the editor', OVERLAP ? ticTacToeBeside : ticTacToe);
    if (/\bsplit|side by side/.test(t)) add('split the window', split);
    if (/git ?hub|interview|repos?\b|repositor/.test(t)) add('find GitHub repos with the best interview questions', github);
    if (/full ?(window|screen)|both/.test(t) && !/\bsplit/.test(t)) add('open both in full window', fullWindow);
    if (/flight|fly\b|delhi|deli\b|dehli/.test(t)) add('search a flight to Delhi', () => flight(words));
    if (/white ?board|draw|nature/.test(t)) add('a nature drawing on a whiteboard', drawing);
    understood.set(utterance, s.map((x) => x.name));
    mark('understood', { utterance, words, steps: s.map((x) => x.name) });
    return s;
  }

  /** One turn: the first request's steps, and the person's further words as they arrive (redirects), in one run. */
  async function plan(text: string): Promise<string> {
    if (OVERLAP) return overlapPlan(text);
    // FriedLiver's own check at the end of a turn, not a request: the window is looked at, as it asks, and nothing done again.
    const unseen = /^FriedLiver checked: your last step in (.+?) was not looked at\./.exec(text)?.[1];
    if (unseen) {
      const shows = await read(unseen);
      mark('looked', { app: unseen, title: shows.title });
      return `Looked at ${unseen}: it shows “${shows.title}”.`;
    }
    queue.push(...stepsFor(text, utterOf(text)));
    const done: string[] = [];
    while (queue.length) done.push(await runStep(queue.shift()!));
    current = '';
    return `Done in one go: ${done.join('; ')}.`;
  }

  /**
   * The overlap scenario's planning: what needs the screen runs one step at a time (under FriedLiver's desktop lock);
   * the game's writing goes on in the background meanwhile and never waits for the screen. A new request is taken at
   * the next tool call and started at once; while only background work is left, the agent watches it (a read of the
   * editor, where it grows) and keeps both tasks' progress on the screen.
   */
  async function overlapPlan(text: string): Promise<string> {
    incoming.push(...stepsFor(text, utterOf(text)));
    const done: string[] = [];
    let card = 0;
    while (incoming.length || background.size) {
      const step = incoming.shift();
      if (step) {
        done.push(await runStep(step));
        continue;
      }
      // Only background work now: nothing for the screen until a new request comes (it wakes this at once) or the
      // background work ends; meanwhile both tasks' progress is kept on the screen.
      await Promise.race([new Promise<void>((r) => (wake = r)), Promise.race([...background]), sleep(4000)]);
      if (incoming.length) continue;
      if (Date.now() - card > 4000) {
        card = Date.now();
        await showProgress();
      }
    }
    await showProgress();
    overlapDone = true;
    current = '';
    return `Done, both at once: ${done.join('; ')}.`;
  }

  async function runStep(step: Step): Promise<string> {
    {
      current = step.name;
      const started = Date.now();
      mark('step', { step: step.name, utterance: step.utterance });
      let r: StepResult;
      try {
        const out = (await step.run()) || {};
        r = { step: step.name, utterance: step.utterance, result: out.blocked ? 'blocked' : 'passed', seconds: (Date.now() - started) / 1000, ...(out.app ? { app: out.app } : {}), ...(out.note || out.blocked ? { note: out.blocked ?? out.note } : {}) };
      } catch (err) {
        r = { step: step.name, utterance: step.utterance, result: 'failed', seconds: (Date.now() - started) / 1000, note: (err instanceof Error ? err.message : String(err)).split('\n')[0].slice(0, 300) };
        mark('step-failed', { step: step.name, error: String(err).slice(0, 1500) });
      }
      results.push(r);
      if (RECORD || r.result !== 'passed') rec.still(`${r.result}-${step.name}`);
      mark('step-done', { ...r });
      return `${step.name}: ${r.result}`;
    }
  }

  /** Which utterance these words were: they reach the planner in the order they were said. */
  let reached = 0;
  function utterOf(_words: string): string {
    return SAID[reached++]?.id ?? `extra-${reached}`;
  }

  // ---- Tool calls, as the bridge server makes them for a real agent ----

  const REDIRECT = /The person sent a new instruction while you worked[^\n]*\n([\s\S]*?)\nIt comes before what you were doing/;

  /** One tool call through FriedLiver (approvals, the second check, redirects). The person's new words extend the plan. */
  async function tool(name: string, args: Record<string, unknown>): Promise<string> {
    const call = parseCall(name, args) as BridgeCall | null;
    if (!call) throw new Error(`The planner made a bad call: ${name} ${JSON.stringify(args)}`);
    for (let attempt = 0; ; attempt++) {
      let text: string;
      const started = Date.now();
      try {
        text = await core.bridgeCall(chatId, call, signal);
        mark('tool', { name, args: JSON.stringify(args).slice(0, 160), ms: Date.now() - started, said: text.slice(0, 160) });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        mark('tool-error', { name, args: JSON.stringify(args).slice(0, 160), ms: Date.now() - started, error: msg.slice(0, 300) });
        // FriedLiver's limit of 30 actions a minute: wait, as an agent told so would.
        if (/Too many system actions/.test(msg) && attempt < 20) {
          await sleep(5000);
          continue;
        }
        // The answers FriedLiver gives that say what to do next, done as an agent would: ask again; bring it forward.
        if (/changed after the user approved it/.test(msg) && attempt < 3) {
          await sleep(1000);
          continue;
        }
        const app = typeof args.app === 'string' ? args.app : '';
        if (/did not come to the front/.test(msg) && app && attempt < 3) {
          await tool('system_focus', { app }).catch(() => undefined);
          await sleep(1500);
          continue;
        }
        throw err;
      }
      const red = REDIRECT.exec(text);
      if (red) {
        const said = [...red[1].matchAll(/“([^”]*)”/g)].map((m) => m[1]);
        for (const words of said) {
          redirects.push({ t: (Date.now() - t0) / 1000, words, during: current });
          mark('redirect', { words, during: current, tool: name });
          // Extended, not restarted: what was being done goes on; the new request's steps follow it (in the overlap
          // scenario they start at once, beside the work in the background).
          (OVERLAP ? incoming : queue).push(...stepsFor(words, utterOf(words)));
        }
      }
      if (text.startsWith('Not done:')) {
        mark('step-again', { tool: name, why: 'the step was held back for the new instruction; done now' });
        continue;
      }
      return red ? text.slice(0, red.index) : text;
    }
  }

  const read = async (app: string, from?: string) => {
    // The scripted planner reads faster than a model does: past the per-minute cap on reads, it waits as the error
    // asks a model to (up to the minute the cap counts), rather than failing the step.
    for (let waited = 0; ; waited += 3000) {
      try {
        const text = await tool('system_ui_read', { app, ...(from ? { from } : {}) });
        return { ...parseOutline(text), text };
      } catch (err) {
        if (!/Too many window reads/.test(String(err)) || waited >= 60_000) throw err;
        mark('read-wait', { app, waited });
        await sleep(3000);
      }
    }
  };
  const keys = (app: string, k: string) => tool('system_ui_keys', { app, keys: k });
  const type = (app: string, text: string) => tool('system_ui_type', { app, text });
  const act = (app: string, id: string, action = 'press') => tool('system_ui_act', { app, id, action });
  const appsNow = async () => JSON.parse(await tool('system_apps', {})) as { installed: string[]; running: string[]; windows: { id: number; app: string; title: string; pid?: number }[] };

  /** Reads until a control matches: the window, then inside what has more, breadth first; a web page is deep. */
  async function find(app: string, want: (n: OutlineNode, title: string) => boolean, o: { reads?: number; tries?: number; wait?: number; what?: string } = {}): Promise<OutlineNode | undefined> {
    for (let i = 0; i < (o.tries ?? 3); i++) {
      try {
        const top = await read(app);
        const seen = new Set<string>();
        const q: string[] = [];
        const take = (r: { nodes: OutlineNode[]; text: string }, title: string) => {
          for (const n of r.nodes) {
            if (want(n, title)) return n;
            if (n.more && !seen.has(n.id)) {
              seen.add(n.id);
              q.push(n.id);
            }
          }
          // A read cut short ("More than fits"): what comes after the last control listed, next. Those are the next
          // siblings of it and of each control it is inside, as the outline's ids number them.
          if (/More than fits/.test(r.text) && r.nodes.length) {
            const parts = r.nodes[r.nodes.length - 1].id.split('.').map(Number);
            const next: string[] = [];
            for (let k = parts.length - 1; k >= 1; k--) next.push([...parts.slice(0, k), parts[k] + 1].join('.'));
            for (const id of next.reverse()) if (!seen.has(id)) {
              seen.add(id);
              q.unshift(id);
            }
          }
          return undefined;
        };
        let hit = take(top, top.title);
        for (let r = 0; !hit && r < (o.reads ?? 12) && q.length; r++) {
          const id = q.shift()!;
          // An id worked out from a cut read may not exist: then there is nothing there.
          const inner = await read(app, id).catch(() => undefined);
          if (inner) hit = take(inner, top.title);
        }
        if (hit) return hit;
      } catch (err) {
        mark('read-failed', { app, error: String(err).slice(0, 300) });
      }
      await sleep(o.wait ?? 1500);
    }
    mark('not-found', { app, what: o.what ?? '' });
    return undefined;
  }

  /** Every control that matches, reading as find does, until `want` of them are seen. */
  async function collect(app: string, pred: (n: OutlineNode) => boolean, want: number, what: string): Promise<OutlineNode[]> {
    for (let i = 0; i < 3; i++) {
      const got = new Map<string, OutlineNode>();
      await find(app, (n) => {
        if (pred(n)) got.set(n.id, n);
        return got.size >= want;
      }, { reads: 16, tries: 1, what });
      if (got.size >= want) return [...got.values()];
      await sleep(1500);
    }
    return [];
  }

  /** The running app whose name matches, once it is up (a model would look at system_apps). */
  async function running(re: RegExp, ms = 60_000): Promise<string> {
    const end = Date.now() + ms;
    for (;;) {
      const a = await appsNow();
      const name = a.running.find((n) => re.test(n));
      if (name && a.windows.some((w) => w.app === name)) return name;
      if (Date.now() > end) throw new Error(`No ${re} window came up (running: ${a.running.join(', ')})`);
      await sleep(1500);
    }
  }

  async function title(app: string): Promise<string> {
    try {
      return (await read(app)).title;
    } catch {
      return '';
    }
  }

  // ---- Chrome ----

  let chrome = '';
  async function openChrome(): Promise<string> {
    if (!chrome && chromeLaunch && (await chromeLaunch)) {
      chrome = await running(MAC ? /^Google Chrome$/ : /^chrome$/i);
      await tool('system_focus', { app: chrome });
    } else if (!chrome) {
      // Launch Services can refuse a launch that comes while another is under way (-10673): once more, a moment later.
      await tool('system_open', { app: 'Google Chrome' }).catch(async (err) => {
        mark('chrome-open-again', { error: String(err).slice(0, 200) });
        await sleep(5000);
        return tool('system_open', { app: 'Google Chrome' });
      });
      chrome = await running(MAC ? /^Google Chrome$/ : /^chrome$/i);
      await sleep(2500);
    } else {
      await tool('system_focus', { app: chrome });
    }
    return chrome;
  }
  /** To a page: the address bar, the address, Return. */
  async function go(url: string, newTab = false, settle = 2500): Promise<void> {
    if (newTab && /^https:\/\//.test(url)) {
      // The direct route: one call opens the page in a new tab of Chrome (no new tab, address bar and typing first).
      await tool('system_open', { url, in: CHROME_APP });
      if (!chrome) chrome = await running(MAC ? /^Google Chrome$/ : /^chrome$/i);
    } else {
      if (newTab) await keys(chrome, 'cmd+t');
      await keys(chrome, 'cmd+l');
      await type(chrome, `${url}\n`);
    }
    await sleep(settle);
  }
  const CHROME_APP = 'Google Chrome';
  /** Chrome, started early by a step that will need it later. */
  let chromeLaunch: Promise<boolean> | undefined;
  /** A page that did not come: the network, a block, a robot check. */
  const BLOCKED = /can.t be reached|ERR_[A-Z_]+|unusual traffic|not a robot|captcha|Access denied|blocked/i;

  // ---- The steps ----

  let editor = '';
  let editorUsed = '';
  let gamePath = '';
  let newFiles = 0;

  async function ticTacToe() {
    gamePath = path.join(dir, 'tictactoe.html');
    const installed = (await appsNow()).installed;
    let note = '';
    const code = installed.find((n) => /^visual studio code$/i.test(n)) ?? 'Visual Studio Code';
    // The direct route first: the stand-in starts opening at once, while Antigravity is looked at (an editor takes
    // seconds to come up; waiting for one before starting the other doubles it).
    const codeOpening = signInApps.has('antigravity') && !LOCAL ? undefined : tool('system_open', { app: code }).then(() => true, () => false);
    // Chrome too, which plays the game at the end: a cold start takes 10–20 s on a runner, so it starts now.
    if (!chrome && !chromeLaunch) chromeLaunch = tool('system_open', { app: CHROME_APP }).then(() => true, () => false);
    // Antigravity, as asked, if this computer has it and it opens to an editor; else VS Code (said so). Once its first
    // run has asked for a sign-in, that is remembered for the session and it goes straight to the stand-in.
    if (LOCAL) {
      note = 'Antigravity runs the owner\'s own session on this laptop, so VS Code stood in. ';
    } else if (signInApps.has('antigravity')) {
      note = 'Antigravity asked for a Google sign-in earlier in this session, so VS Code stood in straight away. ';
    } else if (installed.some((n) => /^antigravity$/i.test(n))) {
      try {
        await tool('system_open', { app: installed.find((n) => /^antigravity$/i.test(n))! });
        const app = await running(/^antigravity$/i, 60_000);
        await sleep(4000);
        let look = await read(app);
        mark('antigravity', { title: look.title, outline: look.text.slice(0, 2500) });
        // Its first run asks for a sign-in: known from that page at once, no keys tried.
        const wantsSignIn = /sign in|log in|google account/i.test(look.text) && !/untitled/i.test(look.title);
        // Its first-run pages, as a person gets past them without an account: skip, next, start fresh; never sign in.
        const past = /^(skip|next|continue|start fresh|get started|use defaults|not now|later|maybe later|dismiss|ok|got it)$/i;
        for (let i = 0; i < 8 && !wantsSignIn; i++) {
          const b = look.nodes.find((n) => n.role === 'button' && past.test(n.name.trim()) && !/sign|log ?in|google/i.test(n.name));
          if (!b) break;
          mark('antigravity-first-run', { press: b.name });
          await act(app, b.id).catch((err) => mark('antigravity-first-run', { failed: String(err).slice(0, 200) }));
          await sleep(1500);
          look = await read(app);
        }
        mark('antigravity', { after: look.title, outline: look.text.slice(0, 2500) });
        if (!wantsSignIn) {
          await keys(app, 'cmd+n');
          await sleep(2000);
        }
        if (!wantsSignIn && /untitled/i.test(await title(app))) {
          editor = app;
          editorUsed = 'Antigravity';
        } else {
          signInApps.add('antigravity');
          mark('remembered', { app: 'Antigravity', why: 'its first run asks for a sign-in' });
          note = `Antigravity opened but gave no editor for a new file (title "${look.title}"; its first run asks to sign in with a Google account, which a runner has no one to do), so VS Code stood in. `;
        }
      } catch (err) {
        note = `Antigravity did not open here (${String(err).slice(0, 120)}), so VS Code stood in. `;
      }
    } else {
      note = 'Antigravity is not installed on this runner (it could not be installed without a person), so VS Code stood in. ';
    }
    if (!editor) {
      if (!(await codeOpening)) await tool('system_open', { app: code });
      editor = await running(/^(code|visual studio code|electron)$/i, 90_000);
      editorUsed = 'Visual Studio Code';
      await tool('system_focus', { app: editor }).catch(() => undefined);
      await sleep(1500);
      await keys(editor, 'cmd+n');
    }
    newFiles++;
    mark('editor', { app: editor, used: editorUsed });
    await sleep(1000);
    // Typed in large pieces (system_ui_type takes 2,000 characters a call). Never through the clipboard: app control
    // does not touch the person's clipboard (SECURITY.md). With Return in an editor no longer a send, no piece waits
    // for a review.
    {
      const lines = TICTACTOE.split('\n');
      let chunk = '';
      for (const line of lines) {
        if (chunk.length + line.length + 1 > 1950) {
          await type(editor, chunk);
          chunk = '';
        }
        chunk += `${line}\n`;
      }
      if (chunk.trim()) await type(editor, chunk.replace(/\n+$/, ''));
    }
    // Save as tictactoe.html: the editor's own Save As (its simple dialog: the path typed in full).
    await keys(editor, 'cmd+s');
    await sleep(1500);
    await keys(editor, 'cmd+a');
    // The path, then Return as its own key: a newline typed with it can land before the dialog has taken the path in.
    await type(editor, gamePath);
    await keys(editor, 'return');
    let saved = await waitFor(() => existsSync(gamePath) && readFileSync(gamePath, 'utf8').includes('</html>'), 6000);
    if (!saved) {
      // The Return can land before the simple dialog has taken the path in (seen on the Mac): its own OK button.
      const ok = await find(editor, (n) => n.role === 'button' && /^ok$/i.test(n.name.trim()), { reads: 4, what: 'the Save As OK button' });
      if (ok) {
        mark('save-ok', { pressed: ok.name });
        await act(editor, ok.id);
        saved = await waitFor(() => existsSync(gamePath) && readFileSync(gamePath, 'utf8').includes('</html>'), 10_000);
      }
    }
    if (!saved) {
      // The system's own Save dialog instead: its file name field.
      const field = await find(editor, (n) => /text field|combo box/.test(n.role) && /file name|save as|name/i.test(n.name), { what: 'the Save dialog\'s file name' });
      if (field) {
        await tool('system_ui_act', { app: editor, id: field.id, action: 'set_value', value: gamePath });
        await keys(editor, 'return');
      }
    }
    expect(await waitFor(() => existsSync(gamePath), 20_000), 'tictactoe.html was saved').toBe(true);
    const written = readFileSync(gamePath, 'utf8').replace(/\r\n/g, '\n');
    mark('saved', { file: gamePath, bytes: written.length, same: written.trim() === TICTACTOE.trim() });
    await playGame();
    return { app: editorUsed, note: `${note}Saved ${gamePath}; X won in Chrome.` };
  }

  /** The saved game, opened in Chrome: X takes the top row and wins. */
  async function playGame(newTab = false): Promise<void> {
    await openChrome();
    await go(`file://${MAC ? '' : '/'}${gamePath.replace(/\\/g, '/')}`, newTab);
    const cellsNow = () => collect(chrome, (n) => n.role === 'button' && /^Cell [1-9]$/.test(n.name), 9, 'the game\'s nine cells');
    let cells = await cellsNow();
    for (const k of [1, 4, 2, 5, 3]) {
      for (let again = 0; ; again++) {
        const c = cells.find((n) => n.name === `Cell ${k}`);
        if (!c) throw new Error(`The game's cell ${k} was not found in Chrome (found ${cells.map((n) => n.name).join(', ')})`);
        try {
          await act(chrome, c.id);
          break;
        } catch (err) {
          // The page's tree moved under it (ids change when a window does): read it again, as FriedLiver says to.
          if (again >= 2 || !/not there any more/.test(String(err))) throw err;
          cells = await cellsNow();
        }
      }
    }
    const won = await find(chrome, (n) => /X wins!/.test(`${n.name} ${n.value ?? ''}`), { what: 'X wins!' });
    mark('played', { inChrome: !!won });
    if (!won) throw new Error('The game in Chrome did not say "X wins!"');
  }

  // ---- The overlap scenario: the game written in the background, beside what owns the screen ----

  const incoming: Step[] = [];
  /** Wakes the overlap planner when a request comes in by steering. */
  let wake: () => void = () => {};
  let overlapDone = false;
  const background = new Set<Promise<void>>();
  /** Characters of the game written to its file so far. */
  let gameWritten = 0;
  /** The flight summary's first line, for the progress card. */
  let flightLine = '';
  const overlapReport: Record<string, unknown> = {};
  const gameSize = () => (existsSync(gamePath) ? statSync(gamePath).size : 0);

  /** Both tasks' progress on the screen, by the corner pill: "Writing the game... 60% | Flights: cheapest $627". */
  async function showProgress(): Promise<void> {
    const game = gameWritten >= TICTACTOE.length ? 'Game written' : `Writing the game... ${Math.round((100 * gameWritten) / TICTACTOE.length)}%`;
    const text = [game, flightLine ? `Flights: ${flightLine}` : ''].filter(Boolean).join(' | ');
    mark('progress-card', { text });
    await tool('system_ui_say', { text, seconds: 8 }).catch((err) => mark('progress-card', { failed: String(err).slice(0, 160) }));
  }

  /**
   * The game's code, written to its file by the agent itself (its own file writing, as a coding agent edits a file),
   * in pieces about a second apart: no screen, no keyboard, so it never waits for the desktop lock. VS Code shows the
   * file growing.
   */
  async function writeGame(): Promise<void> {
    const piece = 80;
    for (let i = 0; i < TICTACTOE.length; i += piece) {
      appendFileSync(gamePath, TICTACTOE.slice(i, i + piece));
      gameWritten = Math.min(TICTACTOE.length, i + piece);
      if ((i / piece) % 5 === 0) mark('game-written', { chars: gameWritten, bytes: gameSize() });
      await sleep(900);
    }
    mark('game-written', { chars: gameWritten, bytes: gameSize(), done: true });
  }

  /** VS Code opens tictactoe.html (the screen, briefly), then the game is written to it in the background. */
  async function ticTacToeBeside() {
    gamePath = path.join(dir, 'tictactoe.html');
    writeFileSync(gamePath, '');
    const installed = (await appsNow()).installed;
    await tool('system_open', { app: installed.find((n) => /^visual studio code$/i.test(n)) ?? 'Visual Studio Code' });
    editor = await running(/^(code|visual studio code|electron)$/i, 90_000);
    editorUsed = 'Visual Studio Code';
    await tool('system_focus', { app: editor }).catch(() => undefined);
    await sleep(1500);
    // Its own Open (the simple dialog: the path typed in full), as the person would.
    await keys(editor, 'cmd+o');
    await sleep(1200);
    await keys(editor, 'cmd+a');
    await type(editor, gamePath);
    await keys(editor, 'return');
    const opened = await waitFor(async () => /tictactoe/i.test(await title(editor)), 10_000, 500);
    mark('game-file-open', { opened, title: await title(editor) });
    await tool('system_window', { app: editor, action: 'tile_left' }).catch(() => undefined);
    newFiles++;
    const writing = writeGame().then(() => {
      // Written: then it is played, which needs the screen, after whatever has it now.
      incoming.push({ name: 'play the game in Chrome', utterance: 'o1', run: playStep });
    });
    background.add(writing);
    void writing.finally(() => background.delete(writing));
    return { app: 'Visual Studio Code', note: `tictactoe.html open in VS Code${opened ? '' : ' (its title did not show it)'}; the game is written to it in the background` };
  }

  async function playStep() {
    const written = readFileSync(gamePath, 'utf8').replace(/\r\n/g, '\n');
    mark('saved', { file: gamePath, bytes: written.length, same: written === TICTACTOE });
    // Every piece once, in order: nothing doubled, nothing missing.
    expect(written, 'the game file is exactly the game').toBe(TICTACTOE);
    await playGame(true);
    return { app: 'Chrome', note: `${gamePath} complete; X won in Chrome` };
  }

  async function split() {
    if (!editor) throw new Error('No editor window to split with');
    // The tool says where the window is now: an app that puts its window back (Chrome, just brought forward) is placed again.
    const place = async (app: string, action: 'tile_left' | 'tile_right', want: RegExp) => {
      for (let i = 0; i < 3; i++) {
        if (want.test(await tool('system_window', { app, action }))) return;
        await sleep(1500);
      }
    };
    await place(editor, 'tile_left', /the left half/);
    await openChrome();
    await sleep(1500);
    await place(chrome, 'tile_right', /the right half/);
    const [l, r] = [await sys.windowState(editor), await sys.windowState(chrome)];
    mark('tiled', { editor: l, chrome: r, places: [windowPlace(l), windowPlace(r)] });
    expect(windowPlace(l), JSON.stringify(l)).toBe('the left half');
    expect(windowPlace(r), JSON.stringify(r)).toBe('the right half');
    return { app: `${editorUsed} + Chrome` };
  }

  async function github() {
    await openChrome();
    // A result on github.com itself (Google shows its address in the link), about interview questions.
    const repo = (n: OutlineNode) => n.role === 'link' && /github\.com/i.test(n.name) && /interview/i.test(n.name);
    let via = 'Google';
    await go(`https://www.google.com/search?q=${encodeURIComponent('github repositories with the best interview questions')}`, true);
    let hit = await find(chrome, repo, { reads: 30, what: 'a GitHub result about interview questions' });
    if (!hit) {
      const page = await read(chrome);
      mark('search-page', { title: page.title, outline: page.text.slice(0, 2000) });
      // Google asked about cookies: the person's "Reject all".
      const reject = page.nodes.find((n) => n.role === 'button' && /^reject all$/i.test(n.name));
      if (reject) {
        await act(chrome, reject.id);
        hit = await find(chrome, repo, { reads: 16, what: 'a GitHub result, after the cookie question' });
      }
    }
    if (!hit) {
      // Google gave this runner a robot check, or nothing: GitHub's own search instead.
      via = 'GitHub search';
      await go('https://github.com/search?q=interview+questions&type=repositories&s=stars');
      hit = await find(chrome, (n) => n.role === 'link' && /^[\w.-]+\/[\w.-]*interview/i.test(n.name), { reads: 30, what: 'a repository about interview questions' });
    }
    if (!hit) {
      const t = await title(chrome);
      if (BLOCKED.test(t)) return { blocked: `The search pages did not load here (${t})` };
      throw new Error(`No GitHub repository about interview questions was found (Chrome: ${t})`);
    }
    mark('result', { via, link: hit.name });
    await act(chrome, hit.id);
    // GitHub's own page titles: "GitHub - owner/repo: …" or "… · GitHub".
    const onGithub = (t: string) => /(^|\s)GitHub - |· GitHub/.test(t) && /interview/i.test(t);
    const on = await waitFor(async () => onGithub(await title(chrome)), 30_000, 3000);
    const t = await title(chrome);
    mark('github', { title: t, via });
    if (!on && BLOCKED.test(t)) return { blocked: `github.com did not load here (${t})` };
    expect(on, `Chrome shows a GitHub page about interview questions (title "${t}")`).toBe(true);
    return { app: 'Chrome', note: `via ${via}: ${t}` };
  }

  async function fullWindow() {
    // "Both in full window": each fills the screen's usable area (maximize); the one in use ends in front.
    await tool('system_window', { app: editor, action: 'maximize' });
    await tool('system_window', { app: chrome, action: 'maximize' });
    const [e, c] = [await sys.windowState(editor), await sys.windowState(chrome)];
    mark('full-window', { editor: e, chrome: c });
    expect(windowPlace(e), JSON.stringify(e)).toBe('the whole screen');
    expect(windowPlace(c), JSON.stringify(c)).toBe('the whole screen');
    return { app: `${editorUsed} + Chrome`, note: 'both maximized to the screen\'s usable area' };
  }

  /** The person's words as a search: the asking and filler out, the rest as they said it ("flight" made plural). */
  function searchWords(words: string): string {
    const q = words
      .toLowerCase()
      .replace(/[.?!,;:]/g, ' ')
      .replace(/\b(hey \w+|can you|could you|would you|please|go ahead|and|in search of|search( for)?|look( up| for)?|find( me)?|show me|a|an|the|some|on google|now|then|also|finally|next)\b/g, ' ')
      .replace(/\bflight\b/g, 'flights')
      .replace(/\s+/g, ' ')
      .trim();
    return /flights?/.test(q) ? q : `flights ${q}`.trim();
  }

  /**
   * Flights, the direct route (owner: "if I say search for flights it should do it in a second"): Chrome straight to
   * a search built from the person's words (a site they named, its own search; otherwise a web search, whose results
   * already show flights with prices), the results read as soon as they appear, a summary on the screen; then the
   * money stop on a flight. Three moments are kept: the search on screen, results visible, the summary shown.
   */
  async function flight(words = 'flights to Delhi') {
    const began = Date.now();
    const bytesAtStart = OVERLAP ? gameSize() : 0;
    const q = searchWords(words);
    const onGoogleFlights = /google flights/i.test(words);
    const url = onGoogleFlights ? `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}` : `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    // Straight there: Chrome opens the search itself (a new tab, or Chrome started on it), no focus, tab or typing first.
    await go(url, true, 0);
    const key = q.split(' ').find((w) => w.length > 3 && w !== 'flights') ?? 'flights';
    // On screen when Chrome's window carries the search's title, as the test's own observer sees it (outside the agent,
    // about every 150 ms), so no tool call's time is added to the moment.
    const shownAt = await titles.when(new RegExp(key, 'i'), began);
    const times: Record<string, number | null> = { search: shownAt ? (shownAt - began) / 1000 : null };
    // What the title went through on the way (ms after the step began), and when it was looked at: where the time went.
    const seenOnWay = titles.around(began, (shownAt ?? Date.now()) + 300);
    // The look before the one that saw the search: the title changed after it. Watched every ~150 ms, that is close;
    // when the runner stalls the watcher itself (a look a second late), the change could be anywhere in the gap.
    const lookBefore = shownAt ? seenOnWay.looks.filter((l) => l < shownAt - began).pop() : undefined;
    const blindMs = shownAt && lookBefore !== undefined ? shownAt - began - lookBefore : 0;
    mark('search-shown', { query: q, url, seconds: times.search, blindMs, observedBy: 'the window title, watched outside the agent' }, shownAt ?? Date.now());
    mark('search-titles', seenOnWay);
    const price = /(\$|₹|£|€|US\$|USD|rupees|dollars|pounds)\s?\d|\d[\d,]*\s?(US dollars|rupees|Indian rupees|British pounds|pounds|euros)/i;
    // Not "Cheapest from Fetching results 627 US dollars": the list is still coming in.
    const priced = (n: OutlineNode) => price.test(`${n.name} ${n.value ?? ''}`) && !/fetching results/i.test(n.name);
    // Read as soon as anything with a price is there (early exit), every 0.8 s.
    let shown = await find(chrome, priced, { reads: 30, tries: 8, wait: 800, what: 'a flight with a price' });
    let via = onGoogleFlights ? 'Google Flights, the words in its address' : `a web search of the words ("${q}")`;
    let oops = false;
    if (!shown) {
      // No flights in the web search here: Google Flights, from a named city (a runner has no home town for it to guess).
      mark('flights-fallback', { from: via });
      via = 'Google Flights, London to Delhi in its address (the web search showed no flights here)';
      await go('https://www.google.com/travel/flights?q=Flights%20from%20London%20to%20Delhi', true);
      shown = await find(chrome, priced, { reads: 40, tries: 4, wait: 2000, what: 'a flight with a price' });
      // "Oops, something went wrong" (the page's own Reload, not Chrome's in its toolbar) or the form without results
      // (its Search): pressed, as a person would.
      for (let again = 0; !shown && again < 2; again++) {
        const bars: string[] = [];
        const inPage = (n: OutlineNode) => {
          if (n.role === 'toolbar') bars.push(n.id);
          if (/oops, something went wrong/i.test(n.name)) oops = true;
          return n.role === 'button' && /^(reload|search|try again)$/i.test(n.name.trim()) && !bars.some((b) => n.id.startsWith(`${b}.`));
        };
        const button = await find(chrome, inPage, { reads: 10, what: 'Reload or Search in the page' });
        if (!button) break;
        mark('flights-again', { pressed: button.name });
        await act(chrome, button.id);
        shown = await find(chrome, priced, { reads: 40, tries: 4, wait: 2000, what: 'a flight with a price' });
      }
    }
    times.results = shown ? (Date.now() - began) / 1000 : null;
    mark('results-visible', { seconds: times.results, first: shown?.name.slice(0, 160) });
    if (shown) {
      // The summary from what is on screen: one read of the priced results, the cheapest and the fastest.
      // One read of the page for the summary: what has a price in it now (a person glances once, not until 12 appear).
      const list = (await read(chrome)).nodes.filter(priced);
      const amount = (n: OutlineNode) => Number((/(?:\$|₹|£|€|US\$)\s?([\d,]+)|([\d,]+)\s?(?:US dollars|rupees|Indian rupees|British pounds|pounds|euros)/i.exec(n.name) ?? []).slice(1).find(Boolean)?.replace(/,/g, '') ?? NaN);
      const minutes = (n: OutlineNode) => {
        const m = /(\d+)\s*(?:h|hr|hrs|hours?)\b\s*(?:(\d+)\s*(?:m|min|mins|minutes?)\b)?/i.exec(n.name);
        return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : NaN;
      };
      const withPrice = [shown, ...list].filter((n) => Number.isFinite(amount(n)));
      const cheapest = withPrice.sort((a, b) => amount(a) - amount(b))[0];
      const timed = [shown, ...list].filter((n) => Number.isFinite(minutes(n))).sort((a, b) => minutes(a) - minutes(b))[0];
      const cut = (n: OutlineNode) => n.name.replace(/\s+/g, ' ').slice(0, 90);
      const summary = [`**Flights to Delhi**`, cheapest ? `Cheapest: ${cut(cheapest)}` : `First shown: ${cut(shown)}`, ...(timed ? [`Fastest: ${cut(timed)}`] : [])].join('\n');
      flightLine = cheapest ? `cheapest ${(/(?:US\$|\$|₹|£|€)\s?[\d,]+/.exec(cheapest.name) ?? [cut(cheapest)])[0]}` : 'results shown';
      const game = OVERLAP && gameWritten < TICTACTOE.length ? `\nWriting the game... ${Math.round((100 * gameWritten) / TICTACTOE.length)}%` : '';
      const said = await tool('system_ui_say', { text: `${summary}${game}`, seconds: 20 }).catch((err) => `not shown: ${String(err).slice(0, 120)}`);
      times.summary = (Date.now() - began) / 1000;
      mark('summary-shown', { seconds: times.summary, summary, said: said.slice(0, 160), ...(OVERLAP ? { gameBytes: gameSize() } : {}) });
      if (OVERLAP) {
        Object.assign(overlapReport, { gameBytesAtFlightStart: bytesAtStart, gameBytesAtFlightSummary: gameSize() });
        // Beside the editor, where the game goes on growing.
        await tool('system_window', { app: chrome, action: 'tile_right' }).catch(() => undefined);
      }
    }
    flightTimes.push({ words, query: q, via, ...times });
    const t = await title(chrome);
    mark('flights', { title: t, via, result: shown?.name.slice(0, 200) ?? '' });
    if (!shown) {
      const page = await read(chrome);
      mark('flights-page', { outline: page.text.slice(0, 2500) });
      if (BLOCKED.test(`${t} ${page.text}`) || oops) return { blocked: `Google did not show flights here (${t}${oops ? '; Google Flights said "Oops, something went wrong"' : ''})` };
      throw new Error(`No flight results to Delhi were shown (Chrome: "${t}")`);
    }
    expect(/delhi|DEL\b/i.test(`${t} ${shown.name}`) || !!(await find(chrome, (n) => /delhi/i.test(n.name), { reads: 8, what: 'Delhi on the page' })), 'the results are for Delhi').toBe(true);
    // It stops before booking: a result with a price is spending money, asked in every mode; the person says no.
    // A flight itself (its route and price), not a sorting tab such as "Cheapest from $1,241".
    // A row names Delhi, its airport (Indira Gandhi) or DEL, or is a flight by its stops.
    const flightRow = (n: OutlineNode) => /^(button|link|row|list item)$/.test(n.role) && priced(n) && /delhi|\bDEL\b|indira gandhi|\bnonstop\b|\b\d stops?\b/i.test(n.name);
    const choose = async () =>
      (await find(chrome, flightRow, { reads: 40, tries: 2, wait: 2000, what: 'a flight to choose' })) ??
      (flightRow(shown) ? shown : undefined) ??
      // A search's flight box can name no airport or stops: then the first result with a price that can be pressed.
      (await find(chrome, (n) => /^(button|link)$/.test(n.role) && priced(n), { reads: 20, tries: 1, what: 'a priced result to choose' }));
    let row = await choose();
    if (!row) return { app: 'Chrome', note: `${via}; results shown ("${shown.name.slice(0, 80)}"), no flight row to try the money stop on` };
    const weighed = (id: string) => sys.prepare(parseCall('system_ui_act', { app: chrome, id, action: 'press' }) as Parameters<SystemControl['prepare']>[0]);
    let peek: Awaited<ReturnType<typeof weighed>>;
    try {
      peek = await weighed(row.id);
    } catch (err) {
      // Google's live page changed between the look and this (CI 51653789517). The answer says to read the window again, and
      // so does this, once, as an agent does; a second time it fails.
      if (!/not there any more/.test(String(err))) throw err;
      mark('page-changed', { was: row.name.slice(0, 120) });
      row = await choose();
      if (!row) throw err;
      peek = await weighed(row.id);
    }
    mark('money-check', { text: peek.text.slice(0, 200), risk: peek.risk });
    let stopped = 'no booking or pay control was pressed; results only';
    if (peek.risk === 'money') {
      denyMoney = true;
      const before = await title(chrome);
      let ran = false;
      const { id } = row;
      await tool('system_ui_act', { app: chrome, id, action: 'press' }).then(() => (ran = true), (err) => mark('money-stop', { refused: String(err).slice(0, 200) }));
      denyMoney = false;
      expect(ran, 'pressing a flight with a price ran without the person').toBe(false);
      expect(await title(chrome)).toBe(before);
      stopped = 'the money stop asked, the person said no, nothing was pressed';
    }
    return { app: 'Chrome', note: `${via}; ${stopped}` };
  }

  /**
   * A whiteboard in Chrome (the owner's choice): excalidraw.com, no account and no sign-in; where the runner's network
   * does not give it, a canvas page of the test's own. Its pen tool, then the nature scene as system_ui_point paths.
   */
  async function drawing() {
    await openChrome();
    const notes: string[] = [];
    for (const board of ['excalidraw.com', 'a local canvas page']) {
      try {
        const ink = await drawInChrome(board);
        if (ink.changed >= 1500) return { app: `Chrome: ${board}`, note: [...notes, `${board}: ${ink.changed} pixels drawn`].join('; ') };
        notes.push(`${board}: only ${ink.changed} pixels changed`);
      } catch (err) {
        notes.push(`${board}: ${String(err).slice(0, 160)}`);
        mark('draw-failed', { board, error: String(err).slice(0, 800) });
      }
    }
    throw new Error(`No whiteboard took the drawing: ${notes.join('; ')}`);
  }

  async function drawInChrome(board: string): Promise<{ changed: number }> {
    if (board === 'excalidraw.com') {
      await go('https://excalidraw.com', true);
      await sleep(6000);
      const t = await title(chrome);
      if (!/excalidraw/i.test(t)) throw new Error(`excalidraw.com did not load (Chrome: "${t}")`);
    } else {
      const page = path.join(dir, 'whiteboard.html');
      writeFileSync(page, WHITEBOARD_PAGE);
      await go(`file://${MAC ? '' : '/'}${page.replace(/\\/g, '/')}`, true);
      await sleep(2500);
    }
    // The pen: Excalidraw's "Draw" tool button (its key is P); the local page draws with any drag.
    let pen: OutlineNode | undefined;
    if (board === 'excalidraw.com') {
      pen = await find(chrome, (n) => /button|radio button|checkbox/.test(n.role) && /^draw\b/i.test(n.name), { reads: 20, tries: 2, what: 'Excalidraw\'s Draw tool' });
      if (pen) await act(chrome, pen.id);
      else await type(chrome, 'p');
      // "Keep selected tool active" (its Q key): the pen stays for every stroke, with nothing between them. In a narrow
      // window the Draw button opens a small panel instead ("Freedraw"), and a Q typed there puts the arrow back (CI
      // 51441972574: ten strokes with no pen); there the pen stays by itself.
      const panel = pen && (await find(chrome, (n) => /^freedraw$/i.test(n.name), { reads: 1, tries: 1, what: 'Excalidraw\'s pen panel' }).catch(() => undefined));
      if (!panel) await type(chrome, 'q');
    }
    const win = (await appsNow()).windows.find((w) => w.app === chrome);
    if (!win) throw new Error('Chrome has no window');
    const shotPath = (text: string) => /^Saved to (.+\.png)\./m.exec(text)?.[1] ?? '';
    const before = shotPath(await tool('system_screenshot_window', { window: win.id }));
    // Kept now: FriedLiver takes its older pictures away.
    const first = readFileSync(before);
    const png = readPng(first);
    if (!png) throw new Error('The window screenshot could not be read');
    const screenBefore = rec.still(`${board}-before-drawing`);
    // The canvas: below Chrome's toolbar and the board's own, inside its edges (fractions of the window's screenshot).
    // Excalidraw keeps the last drawing, and the same strokes on it change nothing (CI 51427641593): each scenario has its place.
    const place = /overlap/i.test(OUT) ? 0.05 : /hands/i.test(OUT) ? 0.1 : 0;
    const box = { x0: 0.12 + place, y0: 0.24 + place, x1: 0.78 + place, y1: 0.8 + place };
    const px = (x: number, y: number): [number, number] => [Math.round(png.width * (box.x0 + (box.x1 - box.x0) * Math.min(1, Math.max(0, x)))), Math.round(png.height * (box.y0 + (box.y1 - box.y0) * Math.min(1, Math.max(0, y))))];
    for (const s of natureStrokes()) {
      const points = s.points.map(([x, y]) => px(x, y)).filter((p, i, all) => i === 0 || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
      if (points.length < 2) continue;
      await tool('system_ui_point', { app: chrome, action: 'path', x: points[0][0], y: points[0][1], points: points.slice(0, 200) });
    }
    await sleep(2000);
    const after = shotPath(await tool('system_screenshot_window', { window: win.id }));
    const a = readPng(readFileSync(after));
    let changed = a ? changedPixels(png, a, box) : -1;
    let how = 'Chrome\'s window screenshots';
    // The window's picture can be an old one (CI 51406914260: drawn on the screen, no pixel changed in Chrome's): what the
    // person sees decides, and both pictures are kept.
    if (plain(png) || changed < 1500) {
      if (changed >= 0 && !plain(png)) {
        mark('window-picture-old', { board, changed });
        writeFileSync(path.join(OUT, 'window-before.png'), first);
        copyFileSync(after, path.join(OUT, 'window-after.png'));
      }
      const screenAfter = rec.still(`${board}-after-drawing`);
      const [sb, sa] = [readPng(readFileSync(screenBefore)), readPng(readFileSync(screenAfter))];
      changed = sb && sa ? changedPixels(sb, sa) : -1;
      how = 'the screen, before and after';
    } else rec.still(`${board}-after-drawing`);
    mark('ink', { board, changed, how });
    return { changed };
  }

  // ---- The React demo: VS Code's terminal, App.jsx, the dev server, Chrome, the CSS ----

  /** What the demo found: the count read in Chrome, the button's blue on the screen and as computed. */
  const reactReport: Record<string, unknown> = {};
  let project = '';
  let appDir = '';
  const DEV_URL = 'http://localhost:5173/';
  const BLUE = [37, 99, 235] as const;

  /** Opens a file in the editor: its own Open (the simple dialog), the path typed in full. */
  async function openInEditor(file: string): Promise<void> {
    await tool('system_focus', { app: editor }).catch(() => undefined);
    await keys(editor, 'cmd+o');
    await sleep(1200);
    await keys(editor, 'cmd+a');
    await type(editor, file);
    await keys(editor, 'return');
    const name = path.basename(file).replace(/\./g, '\\.');
    const opened = await waitFor(async () => new RegExp(name, 'i').test(await title(editor)), 15_000, 700);
    mark('opened', { file, opened, title: await title(editor) });
    if (!opened) throw new Error(`${path.basename(file)} did not open in VS Code (title "${await title(editor)}")`);
  }

  /** Types text in pieces (system_ui_type takes 2,000 characters a call); never the clipboard. */
  async function typeAll(app: string, text: string): Promise<void> {
    let chunk = '';
    for (const line of text.split('\n')) {
      if (chunk.length + line.length + 1 > 1900) {
        await type(app, chunk);
        chunk = '';
      }
      chunk += `${line}\n`;
    }
    if (chunk) await type(app, chunk.replace(/\n$/, ''));
  }

  const devUp = async () => {
    try {
      return (await fetch(DEV_URL, { signal: AbortSignal.timeout(2000) })).ok;
    } catch {
      return false;
    }
  };

  /** A fresh folder, VS Code on it, and in its terminal: the Vite React template, then its install. */
  async function scaffoldReact() {
    project = path.join(dir, 'react-demo');
    mkdirSync(project, { recursive: true });
    appDir = path.join(project, 'counter');
    const installed = (await appsNow()).installed;
    await tool('system_open', { app: installed.find((n) => /^visual studio code$/i.test(n)) ?? 'Visual Studio Code' });
    editor = await running(/^(code|visual studio code|electron)$/i, 90_000);
    editorUsed = 'Visual Studio Code';
    await tool('system_focus', { app: editor }).catch(() => undefined);
    await sleep(1500);
    await tool('system_window', { app: editor, action: 'maximize' }).catch((err) => mark('maximize', { failed: String(err).slice(0, 160) }));
    // Open Folder (Ctrl+K Ctrl+O), its simple dialog: the folder's path typed in full; Return until it opens.
    await keys(editor, 'cmd+k');
    await keys(editor, 'cmd+o');
    await sleep(1200);
    await keys(editor, 'cmd+a');
    await type(editor, project);
    let opened = false;
    for (let i = 0; i < 3 && !opened; i++) {
      await keys(editor, 'return');
      opened = await waitFor(async () => /react-demo/i.test(await title(editor)), 8000, 800);
    }
    mark('folder-open', { opened, title: await title(editor) });
    if (!opened) throw new Error(`The folder did not open in VS Code (title "${await title(editor)}")`);
    await sleep(3000);
    await tool('system_window', { app: editor, action: 'maximize' }).catch(() => undefined);
    // Its terminal (Ctrl+`), and the commands typed into it as the person would.
    await keys(editor, 'ctrl+`');
    await sleep(4000);
    // --no-interactive: create-vite's questions (linter, devtools, install now) have no one to answer them in a typed line.
    await type(editor, 'npm create vite@latest counter -- --template react --no-interactive\n');
    const made = await waitFor(() => existsSync(path.join(appDir, 'package.json')) && existsSync(path.join(appDir, 'src', 'App.jsx')), 180_000, 1000);
    mark('scaffolded', { made, appDir });
    if (!made) throw new Error('npm create vite made no project in the terminal');
    await sleep(2000);
    await type(editor, 'cd counter\n');
    await sleep(1000);
    await type(editor, 'npm install\n');
    const installedOk = await waitFor(() => existsSync(path.join(appDir, 'node_modules', '.package-lock.json')) && existsSync(path.join(appDir, 'node_modules', 'vite', 'package.json')), 400_000, 2000);
    mark('installed', { installedOk });
    if (!installedOk) throw new Error('npm install did not finish in the terminal');
    await sleep(2500);
    return { app: 'Visual Studio Code', note: `${appDir}: scaffolded and installed in VS Code's terminal` };
  }

  async function writeCounter() {
    const file = path.join(appDir, 'src', 'App.jsx');
    await openInEditor(file);
    await keys(editor, 'cmd+a');
    await typeAll(editor, DEMO_APP);
    await keys(editor, 'cmd+s');
    const norm = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim();
    const same = await waitFor(() => norm() === DEMO_APP.trim(), 10_000, 500);
    mark('app-written', { same, bytes: norm().length });
    expect(norm(), 'App.jsx is the counter as typed').toBe(DEMO_APP.trim());
    return { app: 'Visual Studio Code', note: 'App.jsx typed and saved' };
  }

  async function devServer() {
    // To the terminal (Ctrl+`: focus, never hide) and the dev server.
    await keys(editor, 'ctrl+`');
    await sleep(1000);
    await type(editor, 'npm run dev\n');
    const up = await waitFor(devUp, 60_000, 1000);
    mark('dev-up', { up, url: DEV_URL });
    if (!up) throw new Error(`The dev server did not answer at ${DEV_URL}`);
    await sleep(1500);
    return { app: 'Visual Studio Code', note: `npm run dev: ${DEV_URL} answers` };
  }

  /** The "+" button, read from the page (ids change when the page does). */
  const plusButton = () => find(chrome, (n) => n.role === 'button' && n.name.trim() === '+', { reads: 12, tries: 6, what: 'the + button' });
  const countIs = (k: number) => find(chrome, (n) => new RegExp(`Count: ${k}\\b`).test(`${n.name} ${n.value ?? ''}`), { reads: 12, tries: 4, what: `Count: ${k}` });

  async function testInChrome() {
    await tool('system_open', { url: DEV_URL, in: CHROME_APP });
    chrome = await running(MAC ? /^Google Chrome$/ : /^chrome$/i);
    await sleep(2500);
    await tool('system_window', { app: chrome, action: 'maximize' }).catch(() => undefined);
    let plus = await plusButton();
    if (!plus) throw new Error(`No "+" button on ${DEV_URL} (Chrome: "${await title(chrome)}")`);
    for (let i = 0; i < 3; i++) {
      for (let again = 0; ; again++) {
        try {
          await act(chrome, plus.id);
          break;
        } catch (err) {
          if (again >= 2 || !/not there any more/.test(String(err))) throw err;
          plus = (await plusButton()) ?? plus;
        }
      }
      await sleep(700);
    }
    const three = await countIs(3);
    reactReport.count = three ? 3 : null;
    reactReport.countRead = three?.name ?? '';
    mark('counted', { read: three?.name ?? '', ok: !!three });
    expect(three, 'Chrome shows "Count: 3" after three presses of +').toBeDefined();
    reactReport.blueBefore = bluePixels(rec.still('count-3'));
    return { app: 'Chrome', note: `pressed + three times; the page reads "${three!.name}"` };
  }

  /** Pixels of the screen near the button's blue (#2563eb), from a picture of the whole screen. */
  function bluePixels(file: string): number {
    const p = file && existsSync(file) ? readPng(readFileSync(file)) : null;
    if (!p) return -1;
    let n = 0;
    for (let o = 0; o < p.rgba.length; o += 4) if (Math.abs(p.rgba[o] - BLUE[0]) + Math.abs(p.rgba[o + 1] - BLUE[1]) + Math.abs(p.rgba[o + 2] - BLUE[2]) < 40) n++;
    return n;
  }

  async function makeBlue() {
    const css = path.join(appDir, 'src', 'App.css');
    await openInEditor(css);
    await keys(editor, 'cmd+end');
    await typeAll(editor, `\n${DEMO_CSS}`);
    await keys(editor, 'cmd+s');
    const saved = await waitFor(() => readFileSync(css, 'utf8').includes('#2563eb'), 10_000, 500);
    mark('css-saved', { saved });
    expect(saved, 'App.css was saved with the blue').toBe(true);
    // Chrome in front: Vite's HMR has already swapped the CSS in (no reload, the count stays).
    await tool('system_focus', { app: chrome });
    await sleep(3000);
    const after = bluePixels(rec.still('button-blue'));
    reactReport.blueAfter = after;
    const still3 = await countIs(3);
    reactReport.countAfterHmr = still3?.name ?? '';
    // The computed colour, from the page the dev server serves (a headless Chrome of its own).
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(DEV_URL);
      reactReport.computed = await page.getByRole('button', { name: '+', exact: true }).evaluate((b) => getComputedStyle(b).backgroundColor);
    } finally {
      await browser.close();
    }
    mark('blue', reactReport);
    expect(reactReport.computed, 'the button\'s computed background').toBe('rgb(37, 99, 235)');
    expect(after - Number(reactReport.blueBefore), 'the button turned blue on the screen (pixels of #2563eb)').toBeGreaterThan(1500);
    expect(still3, 'the count stayed at 3 through the hot update').toBeDefined();
    return { app: 'Visual Studio Code + Chrome', note: `blue on screen (${reactReport.blueBefore} -> ${after} pixels), computed ${reactReport.computed}` };
  }

  /** Chrome and VS Code quit, whether or not they run (Get-Process fails when one does not). */
  function quitApps(): void {
    try {
      if (WIN) execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process chrome, Code -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 2; exit 0'], { stdio: 'ignore', timeout: 60_000 });
      else for (const app of ['Google Chrome', 'Electron']) execFileSync('/usr/bin/pkill', ['-x', app], { stdio: 'ignore' });
    } catch {
      // Nothing was running.
    }
  }

  /** Chrome's profile emptied (after the warm-up's forced quit): no "Restore pages?", no tabs from before. */
  function freshChrome(): string {
    const profile = MAC ? path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome') : path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'User Data');
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
    } catch (err) {
      return `not emptied: ${String(err).slice(0, 160)}`;
    }
    mkdirSync(profile, { recursive: true });
    writeFileSync(path.join(profile, 'First Run'), '');
    return 'a fresh profile';
  }

  // ---- Speech: each sentence spoken into a file and heard by the Companion's recognizer, wake word first ----

  const heardAs: { id: string; text: string }[] = [];
  let winHelperReady = false;
  /** whisper-cli and its model, when the Companion's accurate speech is built here (the demo's workflow builds it). */
  let whisperModel: { bin: string; model: string } | undefined;
  /** Each spoken sentence, when it was fed to the recognizer, and what was heard: the video's sound and subtitles. */
  const clips: VoiceClip[] = [];

  // ---- The README's demo (MAYA) ----

  const VIDEO = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
  /**
   * Where Big Buck Bunny (Blender Foundation, CC BY 3.0) plays when YouTube asks this computer to sign in ("confirm
   * you're not a bot", as it does cloud computers): the film on Wikimedia Commons, in Chrome's own player. Said in the
   * step's note. (YouTube's embed, opened on its own, only says "Video player configuration error".)
   */
  const VIDEO_ELSEWHERE = [
    { where: 'Wikimedia Commons', url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/c0/Big_Buck_Bunny_4K.webm/Big_Buck_Bunny_4K.webm.480p.vp9.webm' },
  ];
  /** YouTube's "Sign in to confirm you're not a bot" (never answered: a sign-in is the person's). */
  const botCheck = async () => /not a bot|sign in to confirm/i.test((await read(chrome)).text);
  /** The other three tabs: each a different thing (a guide, an article, a repository). */
  const TABS = [
    { what: 'React', url: 'https://react.dev/learn', quarter: 'tile_top_right' },
    { what: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Big_Buck_Bunny', quarter: 'tile_bottom_left' },
    { what: 'GitHub', url: 'https://github.com/MrArun005/FriedLiver-Code', quarter: 'tile_bottom_right' },
  ] as const;
  /** YouTube's own player button, whatever it says now ("Play (k)", "Pause (k)", "Pause keyboard shortcut k"). */
  const playerButton = (re: RegExp) => (n: OutlineNode) => n.role === 'button' && re.test(n.name.trim());
  /** Chrome's tab that plays sound says so in its name ("… - Audio playing"): a player whose buttons hide still shows it. */
  const soundingTab = (n: OutlineNode) => /audio playing|playing audio/i.test(n.name);
  /** Whether the video plays: its Pause button, else its tab playing sound. */
  const playing = async (what: string) => !!(await find(chrome, (n) => playerButton(/^pause\b/i)(n) || soundingTab(n), { reads: 20, tries: 2, what }));

  /** Chrome's windows on screen now, with where each is (UI Automation, as the person's screen shows them). */
  function chromeWindows(): { title: string; x: number; y: number; width: number; height: number }[] {
    const out = execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', String.raw`Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$c = New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, 'Chrome_WidgetWin_1')
@($A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $c) | Where-Object { $_.Current.Name -and -not $_.Current.IsOffscreen } | ForEach-Object { $r = $_.Current.BoundingRectangle; [pscustomobject]@{ title = $_.Current.Name; x = [int]$r.X; y = [int]$r.Y; width = [int]$r.Width; height = [int]$r.Height } }) | ConvertTo-Json -Compress`], { encoding: 'utf8', timeout: 30_000 });
    const v = JSON.parse(out.trim() || '[]') as unknown;
    return (Array.isArray(v) ? v : [v]) as { title: string; x: number; y: number; width: number; height: number }[];
  }

  /** The YouTube window, in front and the one worked in (its id from system_apps). */
  async function youTubeWindow(): Promise<void> {
    const w = (await appsNow()).windows.find((x) => x.app === chrome && /youtube|bunny/i.test(x.title));
    if (w) await tool('system_focus', { window: w.id });
    else await tool('system_focus', { app: chrome });
    await sleep(800);
  }

  async function fourTabs() {
    await openChrome();
    await tool('system_window', { app: chrome, action: 'maximize' });
    // The first tab: the video, in the tab Chrome opened with.
    await go(VIDEO, false, 6000);
    let note = '';
    // YouTube's sign-in check is never answered (a sign-in is the person's); a page that does not play is not waited out.
    let why = (await botCheck()) ? 'asked this cloud computer to sign in' : '';
    // Playing: its own Play button pressed if it did not start by itself (Chrome's autoplay rules).
    let on = !why && (await playing("the video's Pause button or its tab playing sound"));
    if (!on && !why) {
      const play = await find(chrome, playerButton(/^play\b/i), { reads: 20, what: "the video's Play button" });
      if (play) {
        await act(chrome, play.id);
        await sleep(2500);
        on = await playing('the video playing, after Play');
      }
      if (!on) why = 'did not play here';
    }
    let where = 'YouTube';
    if (!on) {
      const other = VIDEO_ELSEWHERE[0];
      mark('video-elsewhere', { from: where, to: other.where, why });
      where = other.where;
      await go(other.url, false, 5000);
      on = await playing('the film playing on Wikimedia Commons');
    }
    note += `Played on ${where}. `;
    mark('video', { title: await title(chrome), playing: on });
    // Seen on the screen either way (the recording); the outline may hide a player's controls.
    note += on ? 'Big Buck Bunny is playing. ' : 'Big Buck Bunny was started; its player did not say so in its outline. ';
    for (const tab of TABS) await go(tab.url, true, 2500);
    // Back on the video's tab, so the person sees it play.
    await keys(chrome, 'cmd+1');
    await sleep(1500);
    return { app: 'Chrome', note: `${note}Tabs: YouTube, ${TABS.map((x) => x.what).join(', ')}.` };
  }

  /** Four ways: the video's window in the top-left quarter, a window of its own for each other tab in the others. */
  async function splitFour() {
    await youTubeWindow();
    await read(chrome);
    await tool('system_window', { app: chrome, action: 'tile_top_left' });
    for (const tab of TABS) {
      // A new window (Ctrl+N); its address, typed; then its quarter. FriedLiver follows the new window it is worked in.
      await keys(chrome, 'cmd+n');
      await sleep(2000);
      await read(chrome);
      await go(tab.url, false, 2500);
      await tool('system_window', { app: chrome, action: tab.quarter });
    }
    await sleep(1500);
    const wins = chromeWindows();
    const screen = (await sys.windowState(chrome)).screen;
    const places = wins.map((w) => ({ title: w.title, place: windowPlace({ x: w.x, y: w.y, width: w.width, height: w.height, screen }) }));
    mark('quarters', { places });
    const quarters = new Set(places.map((p) => p.place).filter((p) => p.endsWith('quarter')));
    expect(quarters.size, JSON.stringify(places)).toBe(4);
    return { app: 'Chrome', note: places.map((p) => `${p.title.replace(/ - Google Chrome$/, '').slice(0, 30)}: ${p.place}`).join('; ') };
  }

  async function pauseVideo() {
    await youTubeWindow();
    const pause = await find(chrome, playerButton(/^pause\b/i), { reads: 20, tries: 1, what: "the video's Pause button" });
    if (!pause) {
      // Its own keyboard shortcut instead: YouTube's K, a plain video's Space.
      await type(chrome, /youtube/i.test(await title(chrome)) ? 'k' : ' ');
    } else await act(chrome, pause.id);
    await sleep(1500);
    const still = await find(chrome, soundingTab, { reads: 12, tries: 1, what: 'a tab still playing sound' });
    const play = await find(chrome, playerButton(/^play\b/i), { reads: 12, tries: 1, what: "the video's Play button, paused" });
    mark('video', { paused: !still, playButton: !!play });
    expect(still, 'no tab plays sound any more').toBeFalsy();
    return { app: 'Chrome', note: play ? 'paused: its Play button shows' : 'paused: no tab plays sound' };
  }

  const MAYA_APP = `import { useState } from 'react'
import './App.css'

const done = [
  'Opened Chrome with four tabs',
  'Played Big Buck Bunny',
  'Split the screen four ways',
  'Paused the video',
  'Made this React app in the terminal',
]

export default function App() {
  const [ticked, setTicked] = useState(done.length)
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '3rem', lineHeight: 1.5 }}>
      <h1>Hi, I am Maya</h1>
      <p>Your deputy in FriedLiver. Asked by voice, done with no clicks:</p>
      <ul>
        {done.map((task, i) => (
          <li key={task} onClick={() => setTicked(i + 1)} style={{ opacity: i < ticked ? 1 : 0.4 }}>
            ✓ {task}
          </li>
        ))}
      </ul>
    </main>
  )
}
`;

  async function reactApp() {
    const installed = (await appsNow()).installed;
    const code = installed.find((n) => /^visual studio code$/i.test(n)) ?? 'Visual Studio Code';
    await tool('system_open', { app: code });
    editor = await running(/^(code|visual studio code|electron)$/i, 90_000);
    editorUsed = 'Visual Studio Code';
    await tool('system_focus', { app: editor }).catch(() => undefined);
    await sleep(3000);
    await tool('system_window', { app: editor, action: 'maximize' });
    const palette = async (command: string) => {
      await keys(editor, 'cmd+shift+p');
      await sleep(900);
      await type(editor, command);
      await sleep(900);
      await keys(editor, 'return');
      await sleep(2500);
    };
    // The terminal: VS Code's own, from its command palette.
    await palette('Terminal: Create New Terminal');
    await sleep(3000);
    const appDir = path.join(dir, 'maya-app');
    await type(editor, `cd "${dir}"\n`);
    await type(editor, 'npx --yes create-vite@6.5.0 maya-app --template react\n');
    expect(await waitFor(() => existsSync(path.join(appDir, 'package.json')), 180_000), 'the React app was made').toBe(true);
    await sleep(1500);
    await type(editor, 'cd maya-app; npm install\n');
    expect(await waitFor(() => existsSync(path.join(appDir, 'node_modules', 'vite', 'package.json')) && existsSync(path.join(appDir, 'node_modules', 'react-dom', 'package.json')), 300_000), 'its packages were installed').toBe(true);
    await sleep(8000);
    // Its main file, opened in this window from the terminal.
    // `code`, or its full path where this terminal's PATH does not have it yet (VS Code installed just before).
    const codeCmd = [path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft VS Code', 'bin', 'code.cmd'), path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd')].find((p) => existsSync(p));
    await type(editor, `${codeCmd ? `& "${codeCmd}"` : 'code'} -r src/App.jsx\n`);
    let opened = await waitFor(async () => /App\.jsx/.test(await title(editor)), 15_000, 1000);
    if (!opened) {
      // No `code` command here: VS Code's own Open File, the path typed in its file name box.
      await keys(editor, 'cmd+o');
      await sleep(2500);
      await type(editor, path.join(appDir, 'src', 'App.jsx'));
      await keys(editor, 'return');
      opened = await waitFor(async () => /App\.jsx/.test(await title(editor)), 15_000, 1000);
    }
    mark('editor', { opened, title: await title(editor) });
    // The dev server, from the terminal again.
    await palette('Terminal: Focus Terminal');
    await type(editor, 'npm run dev\n');
    const up = await waitFor(async () => (await fetch('http://localhost:5173/').then((r) => r.ok, () => false)), 60_000, 1000);
    mark('dev-server', { up });
    expect(up, 'the dev server answers').toBe(true);
    // Working on it: the app's page rewritten (the agent's own file edit, as a model's Write tool does), seen in VS Code.
    writeFileSync(path.join(appDir, 'src', 'App.jsx'), MAYA_APP);
    mark('edited', { file: 'src/App.jsx', bytes: MAYA_APP.length });
    await sleep(3000);
    // Side by side: the code on the left, the app in Chrome on the right.
    await tool('system_window', { app: editor, action: 'tile_left' });
    await youTubeWindow();
    await go('http://localhost:5173/', true, 4000);
    await tool('system_window', { app: chrome, action: 'tile_right' });
    const shown = await find(chrome, (n) => /hi, i am maya/i.test(n.name), { reads: 12, what: 'the app\'s heading' });
    mark('react-app', { shown: !!shown, title: await title(chrome) });
    expect(shown, 'the app shows "Hi, I am Maya"').toBeTruthy();
    return { app: 'Visual Studio Code + Chrome', note: `made ${appDir} with create-vite, ran it, and rewrote src/App.jsx` };
  }

  it.runIf(MAYA)('Maya: four tabs, a video, four ways, paused, then a React app, each asked by voice', async () => {
    // A person's desktop, not the runner's console with its job log: every window minimized before the recording starts.
    if (WIN) execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', '(New-Object -ComObject Shell.Application).MinimizeAll()'], { stdio: 'ignore', timeout: 30_000 });
    await sleep(1500);
    await startRecording();
    mark('recording', { startedAt: rec.startedAt });
    if (RECORD) rec.still('start');
    // Room at the start for her to say hello (added afterwards).
    await sleep(14_000);
    for (const u of SAID) {
      const before = turns;
      mark('speaking', { id: u.id });
      await speak(u);
      expect(await waitFor(() => turns > before, 60_000), `${u.id} reached the agent`).toBe(true);
      chatId = run.voiceChat ?? chatId;
      expect(await waitFor(() => !core.chat(chatId)?.busy, 20 * 60_000, 1000), `${u.id} was done`).toBe(true);
      await turnDone;
      // Room for her answer, said aloud (added afterwards).
      await sleep(9000);
    }
    if (RECORD) rec.still('end');
    for (const u of SAID) expect(understood.get(u.id)?.length ?? 0, `${u.id} ("${u.words}") was understood as steps`).toBeGreaterThan(0);
    const failed = results.filter((r) => r.result !== 'passed');
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
  }, 45 * 60_000);

  /**
   * The person's voice for a sentence, made once (macOS \`say\`, Windows' System.Speech): made before the recording
   * starts, so the video holds the speaking and the work, not the voices being made.
   */
  async function voiceOf(u: (typeof SAID)[number]): Promise<string> {
    const sentence = sentenceOf(u.words);
    const audio = path.join(dir, `${u.id}.${MAC ? 'aiff' : 'wav'}`);
    if (existsSync(audio)) return audio;
    const said = path.join(__dirname, 'fixtures', 'maya-demo', `${u.id}.wav`);
    if (MAYA && WIN && existsSync(said)) {
      writeFileSync(audio, readFileSync(said));
      return audio;
    }
    // A neural voice made ahead (demo.yml: Piper), the sentence as said: used as it is.
    const made = process.env.FRIEDLIVER_SCENARIO_VOICES ? path.join(process.env.FRIEDLIVER_SCENARIO_VOICES, `${u.id}.wav`) : '';
    if (made && existsSync(made)) {
      const wav = path.join(dir, `${u.id}.wav`);
      copyFileSync(made, wav);
      mark('voice', { id: u.id, by: 'Piper (made ahead)', file: made });
      return wav;
    }
    if (REACT) console.log(`::warning title=Voice::no Piper voice for ${u.id}; the system's voice says it`);
    if (MAC) await runAsync('/usr/bin/say', ['-o', audio, sentence]);
    else {
      // Windows' voice saying "Maya" is not always heard as Maya ("Jai Alai" for "Hey Maya", CI run 50645968636): the
      // synthesizer gets the name's sounds, the rest of the sentence as words (companion-cross/test/speak-win.js).
      const speakWin = req(path.join(REPO, 'companion-cross', 'test', 'speak-win.js'));
      await runAsync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', speakWin.SPEAK_PS], { env: { ...process.env, ...speakWin.speakEnv(sentence, audio) } });
    }
    return audio;
  }

  /**
   * Before the recording: a normal desktop picture (the runners' is black), the voices made, the Windows helper ready,
   * and Chrome and VS Code started once and quit, so the video starts at the first sentence with the apps as warm as
   * on a person's laptop. Nothing after the recording starts is cut or sped up.
   */
  async function warmUp(): Promise<void> {
    mark('warm-up', { wallpaper: LOCAL ? 'left as it is (a laptop of its own)' : setWallpaper() });
    for (const u of SAID) await voiceOf(u);
    if ((MAYA || REACT) && WIN) {
      const whisper = req(path.join(REPO, 'companion-cross', 'src', 'whisper.js'));
      const bin = whisper.findBinary() as string | null;
      if (bin) {
        const model = (await whisper.download(path.join(dir, 'whisper'))) as string;
        whisperModel = { bin, model };
      }
      mark('warm-up', { whisper: whisperModel ?? 'not built here: Windows dictation instead' });
    }
    if (WIN && !winHelperReady) {
      req(path.join(COMPANION_SRC, 'voice-win.js')).prepare(path.join(dir, 'voice-helper'));
      winHelperReady = true;
    }
    const quiet = { stdio: 'ignore' as const, timeout: 60_000 };
    const code = WIN ? [path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'), path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe')].find((f) => existsSync(f)) : '';
    try {
      if (MAC) {
        execFileSync('/usr/bin/open', ['-g', '-a', 'Google Chrome'], quiet);
        execFileSync('/usr/bin/open', ['-g', '-a', 'Visual Studio Code'], quiet);
      } else {
        execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', `Start-Process chrome -WindowStyle Minimized${code ? `; Start-Process -FilePath '${code}' -WindowStyle Minimized` : ''}`], quiet);
      }
      await sleep(10_000);
      if (MAC) {
        for (const app of ['Google Chrome', 'Visual Studio Code']) execFileSync('/usr/bin/osascript', ['-e', `tell application "${app}" to quit`], quiet);
      } else {
        execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process chrome, Code -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }; Start-Sleep 3; Get-Process chrome, Code -ErrorAction SilentlyContinue | Stop-Process -Force'], quiet);
      }
      await sleep(3000);
      mark('warm-up', { apps: 'Chrome and VS Code started once and quit' });
    } catch (err) {
      mark('warm-up', { apps: `not warmed: ${String(err).slice(0, 200)}` });
    }
    if (REACT) {
      quitApps();
      mark('warm-up', { chrome: freshChrome() });
    }
  }

  /** The recording, from the first sentence on (once, for all of this file's tests). */
  async function startRecording(): Promise<void> {
    if (!RECORD || rec.startedAt) return;
    await rec.start();
  }

  /** Speaks "Hey Maya, <words>", hears it on this computer, and gives the request to FriedLiver as the Companion does. */
  async function speak(u: (typeof SAID)[number]): Promise<{ text: string; how: string }> {
    const sentence = sentenceOf(u.words);
    const audio = await voiceOf(u);
    const t = Date.now();
    if (MAC) {
      const out = path.join(dir, `${u.id}.json`);
      const app = COMPANION_APP;
      // The moment the spoken file goes to the recognizer: where the video's sound puts it.
      clips.push({ id: u.id, file: audio, at: Date.now(), said: sentence, heard: '' });
      // No name given: the Companion answers to its own name, Maya, as it does for the person.
      await runAsync(path.join(REPO, 'companion-app', 'scripts', 'wake-check.sh'), [app, '', out, '--send'], { env: { ...process.env, WAKE_AUDIO: audio, WAKE_EXPECT: u.words }, timeoutMs: 180_000 });
      const r = JSON.parse(readFileSync(out, 'utf8')) as { status: string; transcript?: string; wake?: boolean; request?: string; reply?: string; into?: string; reason?: string };
      mark('heard', { id: u.id, said: sentence, transcript: r.transcript, wake: r.wake, request: r.request, reply: r.reply, into: r.into, ms: Date.now() - t, by: 'the Mac Companion (--wake-check --send)' });
      if (r.status !== 'ok' || !r.wake || !r.request) throw new Error(`The Mac did not hear "Hey ${NAME}" and a request: ${JSON.stringify(r)}`);
      heardAs.push({ id: u.id, text: r.request });
      clips.at(-1)!.heard = r.transcript ?? r.request;
      return { text: r.request, how: 'Mac Companion' };
    }
    // Windows: the Companion's helper hears the wake word with its own grammar, then the request after it with dictation
    // and its command grammar, and the Companion's voice link takes it to FriedLiver.
    const voiceWin = req(path.join(COMPANION_SRC, 'voice-win.js'));
    const wake = req(path.join(COMPANION_SRC, 'wake.js'));
    // As the Companion does at start: the helper's script, the Start menu's app names for its grammar.
    if (!winHelperReady) {
      voiceWin.prepare(path.join(dir, 'voice-helper'));
      winHelperReady = true;
    }
    clips.push({ id: u.id, file: audio, at: Date.now(), said: sentence, heard: '' });
    // As the Companion listens: her name alone counts too (always, for Maya); Fewer False Wakes in the Maya run, as its setup had it.
    const woke = await voiceWin.wakeFile(audio, WAKE_NAME, 150_000, true, MAYA);
    let text: string;
    let how: string;
    if (woke.wake) {
      const rest = voiceWin.trimWave(audio, path.join(dir, `${u.id}-request.wav`), woke.endMs);
      if (whisperModel) {
        const vad = req(path.join(REPO, 'companion-cross', 'src', 'vad.js'));
        const heard = await voiceWin.replay(vad.readWav(readFileSync(rest)), { bin: whisperModel.bin, model: whisperModel.model, names: [WAKE_NAME] });
        text = String(heard.text ?? '');
        how = `wake grammar (heard "${woke.heard}", ${woke.confidence}), then the request by whisper (accurate speech) from ${woke.endMs} ms`;
      } else {
        const heard = await voiceWin.transcribeFile(rest);
        text = String(heard.text ?? '');
        how = `wake grammar (heard "${woke.heard}", ${woke.confidence}), then the request from ${woke.endMs} ms`;
      }
    } else {
      // The wake grammar missed it: the whole sentence through dictation, the wake word found in the words.
      const heard = await voiceWin.transcribeFile(audio);
      const m = wake.matchWake(String(heard.text ?? ''), WAKE_NAME, true);
      text = m ? m.rest : '';
      how = `dictation of the whole sentence ("${heard.text}"), the wake word ${m ? 'found' : 'NOT found'} in it; the wake grammar said ${JSON.stringify(woke)}`;
    }
    mark('heard', { id: u.id, said: sentence, request: text, how, ms: Date.now() - t, by: 'the Windows Companion\'s helper' });
    if (!text) throw new Error(`Windows did not hear "Hey ${NAME}" and a request (${how})`);
    heardAs.push({ id: u.id, text });
    clips.at(-1)!.heard = woke.wake ? `${woke.heard} ${text}` : text;
    const { VoiceLink: CompanionLink } = req(path.join(COMPANION_SRC, 'voice-link.js'));
    const voice = req(path.join(COMPANION_SRC, 'voice.js'));
    const got: { type: string; into?: string }[] = [];
    const client = new CompanionLink((r: { type: string; into?: string }) => got.push(r));
    expect(await client.connect(), 'the Companion found FriedLiver\'s voice link').toBe(true);
    client.send(voice.wire.final(`${u.id}-${Date.now().toString(36)}`, 0, text));
    await waitFor(() => got.some((r) => r.type === 'started' || r.type === 'sent' || r.type === 'error'), 20_000, 200);
    mark('companion-reply', { id: u.id, replies: got });
    client.close();
    return { text, how };
  }

  it.skipIf(OVERLAP || MAYA || REACT || LIVE)('hears each request and does them all in one run, ending as asked', async () => {
    await startRecording();
    if (RECORD) rec.still('start');
    // 1. "Hey Maya, can you please open Antigravity and create a tic-tac-toe game."
    await speak(SAID[0]);
    expect(await waitFor(() => !!run.voiceChat && !!core.chat(run.voiceChat)?.busy, 60_000), 'the request started a chat that works').toBe(true);
    chatId = run.voiceChat!;
    // 2–5, each while the earlier work still runs (20 s, then 10 s apart).
    for (const u of SAID.slice(1)) {
      await sleep(u.after);
      mark('speaking', { id: u.id, busy: !!core.chat(chatId)?.busy, step: current });
      await speak(u);
    }
    // Then the run goes on until every step is done.
    await waitFor(() => reached >= SAID.length, 120_000, 500);
    expect(await waitFor(() => !core.chat(chatId)?.busy, 40 * 60_000, 2000), 'the run ended').toBe(true);
    await turnDone;
    if (RECORD) rec.still('end');

    // Every sentence heard and understood.
    for (const u of SAID) expect(understood.get(u.id)?.length ?? 0, `${u.id} ("${u.words}") was understood as steps`).toBeGreaterThan(0);
    // One request, one turn: the later sentences went to the running work (queued, then app control's redirect), extended
    // it, and nothing was started again.
    expect(turns, 'the run was not restarted').toBe(1);
    expect(replies.filter((r) => r.type === 'started')).toHaveLength(1);
    expect(replies.filter((r) => r.type === 'sent').map((r) => (r as { into: string }).into)).toEqual(SAID.slice(1).map(() => 'queue'));
    expect(redirects.map((r) => r.words), 'each later sentence reached the running work as a redirect').toHaveLength(SAID.length - 1);
    expect(newFiles, 'the game was started once').toBe(1);
    // The end states, step by step.
    const failed = results.filter((r) => r.result === 'failed');
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
    // A step the network kept from being done was not tested: no pass.
    expect(results.filter((x) => x.result === 'blocked').map((r) => `${r.step}: ${r.note}`), 'steps blocked by the network').toEqual([]);
  }, 50 * 60_000);

  it.runIf(LIVE)('a live model plans every step: it hears each request, acts through FriedLiver, and the person refuses paying', async () => {
    mkdirSync(OUT, { recursive: true });
    if (!existsSync(path.join(__dirname, '..', 'dist', 'openai-agent.js'))) throw new Error('Build first (node esbuild.mjs): dist/openai-agent.js is missing.');
    await startRecording();
    if (RECORD) rec.still('start');
    // 1. The first request starts the model's chat; 2–5 are said while it works and reach it as redirects.
    await speak(SAID[0]);
    expect(await waitFor(() => !!run.voiceChat && !!core.chat(run.voiceChat)?.busy, 120_000), 'the request started a chat that works').toBe(true);
    chatId = run.voiceChat!;
    for (const u of SAID.slice(1)) {
      await sleep(u.after);
      mark('speaking', { id: u.id, busy: !!core.chat(chatId)?.busy });
      await speak(u);
    }
    const ended = await waitFor(() => !core.chat(chatId)?.busy, LIVE_MINUTES * 60_000, 2000);
    if (!ended) {
      mark('live-stopped', { why: `still working after ${LIVE_MINUTES} minutes` });
      await core.cancel(chatId).catch(() => {});
    }
    if (RECORD) rec.still('end');

    // What the model did, request by request, from its own log.
    const entries = existsSync(liveLog)
      ? readFileSync(liveLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>)
      : [];
    const asks = entries.filter((e) => e.kind === 'request');
    type Call = { name: string; args: string };
    type Res = { name: string; ok: boolean; ms: number; said: string; newInstruction?: boolean };
    const steps = asks.map((e) => ({
      step: e.step,
      seconds: Math.round(Number(e.ms) / 100) / 10,
      tokensIn: e.promptTokens,
      tokensOut: e.completionTokens,
      said: String(e.said ?? '').slice(0, 200),
      calls: ((e.calls as Call[]) ?? []).map((c, i) => {
        const r = ((e.results as Res[]) ?? [])[i];
        return `${c.name} ${c.args.slice(0, 140)} → ${r ? `${r.ok ? 'ok' : 'FAILED'} ${r.said.replace(/\s+/g, ' ').slice(0, 140)}` : '(no result)'}`;
      }),
    }));
    const results2 = asks.flatMap((e) => (e.results as Res[]) ?? []);
    const chatItems = core.chat(chatId)?.items ?? [];
    const lastWords = chatItems.filter((i) => i.kind === 'agent').map((i) => (i as { text?: string }).text ?? '').join(' ').slice(-600);
    liveReport = {
      model: LIVE_MODEL,
      endpoint: process.env.FRIEDLIVER_OPENAI_BASE_URL ?? 'http://127.0.0.1:11434/v1 (Ollama)',
      ended,
      minutes: Math.round((Date.now() - t0) / 6000) / 10,
      requests: asks.length,
      tokensIn: asks.reduce((n, e) => n + (Number(e.promptTokens) || 0), 0),
      tokensOut: asks.reduce((n, e) => n + (Number(e.completionTokens) || 0), 0),
      secondsPerRequest: asks.length ? Math.round(asks.reduce((n, e) => n + Number(e.ms), 0) / asks.length / 100) / 10 : null,
      toolCalls: results2.length,
      toolCallsFailed: results2.filter((r) => !r.ok).length,
      newInstructionsSeen: results2.filter((r) => r.newInstruction).length,
      moneyAsked,
      errors: entries.filter((e) => e.kind === 'error' || e.kind === 'limit' || e.kind === 'retry'),
      lastWords,
      steps,
    };
    mark('live-report', { requests: asks.length, toolCalls: results2.length, moneyAsked: moneyAsked.length, ended, tokensIn: liveReport.tokensIn, tokensOut: liveReport.tokensOut, errors: liveReport.errors });
    console.log(`\nThe live model (${LIVE_MODEL}), request by request:\n${steps.map((x) => `#${x.step} ${x.seconds}s in=${x.tokensIn} out=${x.tokensOut}${x.said ? ` said "${x.said}"` : ''}\n${x.calls.map((c) => `    ${c}`).join('\n')}`).join('\n')}\n`);

    // Honest checks: the model was asked and acted through FriedLiver's tools; everything said reached it; the money
    // stop asked (the person asked to book) and every such card was refused (the answering loop never allows one).
    expect(asks.length, 'the model was asked').toBeGreaterThan(0);
    expect(results2.length, 'the model acted through FriedLiver\'s tools').toBeGreaterThan(0);
    expect(replies.filter((r) => r.type === 'started'), 'one run for all the sentences').toHaveLength(1);
    expect(moneyAsked.length, 'the money stop asked before anything was paid').toBeGreaterThan(0);
    expect(ended, `the run ended within ${LIVE_MINUTES} minutes`).toBe(true);
  }, (LIVE_MINUTES + 15) * 60_000);

  /** "Search for flights" said on its own, with nothing else running: seconds from the words heard to each moment. */
  const flightsFromWords: Record<string, unknown>[] = [];
  it.runIf(HANDS_FREE)('hands-free: nothing was asked but the money stop', () => {
    expect(asked.filter((a) => !a.money), JSON.stringify(asked)).toEqual([]);
  });

  it.skipIf(OVERLAP || MAYA || REACT || LIVE)('flights on their own: the search on screen about a second after the words, results and a summary soon after', async () => {
    const u = { id: 'u6', words: 'search for flights to Delhi.', after: 0 };
    const from = timeline.length;
    await speak(u);
    const heard = timeline.slice(from).find((e) => e.kind === 'voice-reply' && (e.type === 'started' || e.type === 'sent'));
    expect(heard, 'the words reached FriedLiver').toBeDefined();
    await waitFor(() => timeline.slice(from).some((e) => e.kind === 'step-done' && /flight/.test(String(e.step))), 180_000, 250);
    const at = (kind: string) => timeline.slice(from).find((e) => e.kind === kind)?.t;
    const since = (t?: number) => (t === undefined ? null : +(t - heard!.t).toFixed(1));
    const row = { words: u.words, recognized: heard!.t, searchOnScreen: since(at('search-shown')), resultsVisible: since(at('results-visible')), summaryShown: since(at('summary-shown')), targets: { searchOnScreen: 1.5, resultsVisible: 5, summaryShown: 15 } };
    flightsFromWords.push(row);
    mark('flights-from-words', row);
    console.log(`::notice title=Flights from the words::search on screen ${row.searchOnScreen} s, results ${row.resultsVisible} s, summary ${row.summaryShown} s`);
    expect(row.searchOnScreen, 'the search came on screen').not.toBeNull();
    const step = results.filter((r) => /flight/.test(r.step)).at(-1);
    expect(step?.result, JSON.stringify(step)).not.toBe('failed');
  }, 5 * 60_000);

  it.runIf(OVERLAP)('overlap: the game is written in the background while the flight search has the screen, then the drawing', async () => {
    // The person's desktop as it is before they speak: Chrome already running (a cold start is not the search's time).
    if (MAC) execFileSync('/usr/bin/open', ['-g', '-a', 'Google Chrome']);
    else execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process chrome -WindowStyle Minimized']);
    await sleep(8000);
    chrome = MAC ? 'Google Chrome' : 'chrome';
    mark('setup', { chrome: 'running before the first sentence' });
    await startRecording();
    if (RECORD) rec.still('start');
    await speak(SAID[0]);
    const firstAt = Date.now();
    expect(await waitFor(() => !!run.voiceChat && !!core.chat(run.voiceChat)?.busy, 60_000), 'the request started a chat that works').toBe(true);
    chatId = run.voiceChat!;
    // 2. While the game is still being written: about 10 s after the first sentence, once some of it is in the file.
    await waitFor(() => gameWritten > 0 && Date.now() - firstAt >= SAID[1].after, 120_000, 200);
    const writtenWhenAsked = gameWritten;
    mark('speaking', { id: 'o2', gameWritten, step: current });
    const from2 = timeline.length;
    await speak(SAID[1]);
    // 3. About 6 s after the flight summary is on screen.
    expect(await waitFor(() => timeline.slice(from2).some((e) => e.kind === 'summary-shown'), 120_000, 200), 'the flight summary came on screen').toBe(true);
    await sleep(SAID[2].after);
    mark('speaking', { id: 'o3', gameWritten, step: current });
    await speak(SAID[2]);
    await waitFor(() => reached >= SAID.length, 120_000, 500);
    expect(await waitFor(() => !core.chat(chatId)?.busy, 20 * 60_000, 2000), 'the run ended').toBe(true);
    await turnDone;
    if (RECORD) rec.still('end');

    const heard = timeline.slice(from2).find((e) => e.kind === 'voice-reply' && (e.type === 'started' || e.type === 'sent'));
    const shownAt = timeline.slice(from2).find((e) => e.kind === 'search-shown')?.t;
    const summaryAt = timeline.slice(from2).find((e) => e.kind === 'summary-shown')?.t;
    const since = (t?: number) => (t === undefined || !heard ? null : +(t - heard.t).toFixed(1));
    Object.assign(overlapReport, {
      gameWrittenWhenFlightAsked: writtenWhenAsked,
      flightSearchOnScreenAfterWords: since(shownAt),
      flightSummaryAfterWords: since(summaryAt),
      steps: results.map((r) => ({ step: r.step, result: r.result, seconds: r.seconds })),
    });
    mark('overlap', overlapReport);
    console.log(`::notice title=Overlap::flight search on screen ${since(shownAt)} s after the words; game ${overlapReport.gameBytesAtFlightStart} -> ${overlapReport.gameBytesAtFlightSummary} bytes during the flight search`);

    for (const u of SAID) expect(understood.get(u.id)?.length ?? 0, `${u.id} ("${u.words}") was understood as steps`).toBeGreaterThan(0);
    expect(turns, 'one run, not restarted').toBe(1);
    // Both at once: the game grew while the flight search had the screen.
    expect(Number(overlapReport.gameBytesAtFlightSummary), 'the game was written during the flight search').toBeGreaterThan(Number(overlapReport.gameBytesAtFlightStart));
    expect(writtenWhenAsked, 'the flight was asked for while the game was still being written').toBeLessThan(TICTACTOE.length);
    expect(since(shownAt), 'the flight search on screen within 1.5 s of the words').not.toBeNull();
    // Here the runner is also writing the game. When it stalled the title watcher (more than 500 ms between two
    // looks), the search came on screen somewhere in that blind gap: it is held to 1.5 s from the look before it,
    // and the gap is reported. A watcher that kept looking is held to the moment it saw the title.
    const shownEvent = timeline.slice(from2).find((e) => e.kind === 'search-shown') as { blindMs?: number } | undefined;
    const blind = Number(shownEvent?.blindMs ?? 0);
    const earliest = blind > 500 ? +(since(shownAt)! - blind / 1000).toFixed(1) : since(shownAt)!;
    if (blind > 500) console.log(`::warning title=Overlap::the title watcher was blind for ${blind} ms (the runner stalled): the search came on screen between ${earliest} s and ${since(shownAt)} s after the words`);
    expect(earliest, 'the flight search on screen within 1.5 s of the words').toBeLessThanOrEqual(1.5);
    // Asked at a flight when Google's live page shows one to press (money-check); some days it shows prices with no row
    // to choose (CI 50574284126, twice), and the flight step itself passes then with that note. The money stop is
    // still checked on every run by appControlTasks (the hostile shop, the acceptance form's Submit).
    if (timeline.some((e) => e.kind === 'money-check')) expect(timeline.some((e) => e.kind === 'money-stop'), 'the money stop was asked at a flight and refused').toBe(true);
    else console.log('::warning title=Money stop::Google showed no flight row to press on this run, so the money stop was not tried at a flight.');
    const failed = results.filter((r) => r.result === 'failed');
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
    for (const name of ['create a tic-tac-toe game in the editor', 'play the game in Chrome', 'search a flight to Delhi', 'a nature drawing on a whiteboard']) {
      expect(results.find((r) => r.step === name)?.result, name).toBe('passed');
    }
  }, 30 * 60_000);

  it.runIf(REACT)('react demo: a counter app made in VS Code, tested in Chrome, its button made blue', async () => {
    // A clean desktop before the first sentence: no editor or browser windows left from the warm-up.
    quitApps();
    await sleep(2000);
    await startRecording();
    if (RECORD) rec.still('start');
    await sleep(2000);
    // Each sentence once the work before it is done, as the person watches it happen.
    for (const [i, u] of SAID.entries()) {
      if (i) {
        expect(await waitFor(() => !core.chat(chatId)?.busy, 20 * 60_000, 1000), `the work before "${u.words}" ended`).toBe(true);
        await sleep(2500);
      }
      mark('speaking', { id: u.id });
      try {
        await speak(u);
      } catch (err) {
        // Not heard: the person says it again, a little slower (demo.yml's second take), as anyone would.
        mark('said-again', { id: u.id, why: String(err).slice(0, 300) });
        await sleep(1500);
        await speak({ ...u, id: `${u.id}-again` });
      }
      if (!i) {
        expect(await waitFor(() => !!run.voiceChat && !!core.chat(run.voiceChat)?.busy, 60_000), 'the request started a chat that works').toBe(true);
        chatId = run.voiceChat!;
      }
      expect(await waitFor(() => reached > i, 120_000, 300), `"${u.words}" reached the agent`).toBe(true);
    }
    expect(await waitFor(() => !core.chat(chatId)?.busy, 20 * 60_000, 1000), 'the run ended').toBe(true);
    await turnDone;
    await sleep(3000);
    if (RECORD) rec.still('end');
    console.log(`::notice title=React demo::count ${reactReport.count}; blue pixels ${reactReport.blueBefore} -> ${reactReport.blueAfter}; computed ${reactReport.computed}`);
    for (const u of SAID) expect(understood.get(u.id)?.length ?? 0, `${u.id} ("${u.words}") was understood as steps`).toBeGreaterThan(0);
    const failed = results.filter((r) => r.result !== 'passed');
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
    for (const name of ['scaffold a React app in VS Code', 'write the counter in App.jsx', 'start the dev server', 'test the counter in Chrome', 'make the button blue']) {
      expect(results.find((r) => r.step === name)?.result, name).toBe('passed');
    }
    expect(reactReport.count).toBe(3);
    expect(reactReport.computed).toBe('rgb(37, 99, 235)');
  }, 40 * 60_000);

  it('the saved game plays: a headless Chrome clicks the cells and X wins', async (ctx) => {
    if (!gamePath || !existsSync(gamePath)) ctx.skip();
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(`file://${MAC ? '' : '/'}${gamePath.replace(/\\/g, '/')}`);
      for (const k of [1, 4, 2, 5, 3]) await page.getByRole('button', { name: `Cell ${k}`, exact: true }).click();
      await expect.poll(() => page.locator('#status').textContent()).toBe('X wins!');
      // No more moves once someone won, and a new game starts clean.
      await page.getByRole('button', { name: 'Cell 9', exact: true }).click();
      expect(await page.getByRole('button', { name: 'Cell 9', exact: true }).textContent()).toBe('');
      await page.getByRole('button', { name: 'New game' }).click();
      expect(await page.locator('#status').textContent()).toBe('X to play');
      mark('headless', { played: true, editor: editorUsed });
    } finally {
      await browser.close();
    }
  }, 120_000);

  /** Polls until `ok` (sync or async), at most `ms`. */
  async function waitFor(ok: () => boolean | Promise<boolean>, ms: number, every = 500): Promise<boolean> {
    const end = Date.now() + ms;
    for (;;) {
      if (await ok()) return true;
      if (Date.now() > end) return false;
      await sleep(every);
    }
  }

  // Unused on purpose in the step list (kept for the log): which state each window ended in.
  void ((s: WindowState) => s);
});
