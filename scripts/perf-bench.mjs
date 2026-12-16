/* global performance, requestAnimationFrame -- used inside the app's pages (evaluate), not in Node */
// Speed bench: FriedLiver as installed against other builds of it and plain VS Code, the same machine, launches
// alternating so a shared runner's drift falls on every app alike. What people wait for, measured the way they wait:
//
//   node scripts/perf-bench.mjs --app release=<app> --app candidate=<app> --app vscode=<app> --out perf
//       [--runs 5] [--settle 8] [--workspace <folder>] [--file <path in it>] [--file2 <path>] [--record]
//
// <app>: FriedLiver.exe / Code.exe, the .app bundle on macOS, the binary on Linux. Per run and app: a fresh profile
// and a copy of the workspace, launched twice:
//   first   a new profile (the first start after install): startup, then a file opened, then a new Claude chat tab
//   warm    the same profile again, with a long chat history saved for the folder (FriedLiver only): startup, the
//           long chat opened in a tab, a file, back to the chat (second time), the chat tab closed and opened again
// Startup (ms from spawn): window, workbench DOM, Restored phase (code/didStartWorkbench), extensions loaded
// (code/didLoadExtensions), FriedLiver's activate() (the workbench's Extension Activation Stats and the extension's
// own marks, FRIEDLIVER_PERF_LOG, in builds that have them), CPU seconds and memory of every process after settling.
// Chat (ms from the key press): the tab's page shown (its webview), the composer shown, the composer usable (the
// session started: "Message…", not "Starting…"); from the extension's marks: agent spawn, ACP initialize,
// session/new. File: from Enter in Quick Open to the file's text drawn. Raw evidence per launch in <out>/launches/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  options: {
    app: { type: 'string', multiple: true },
    runs: { type: 'string', default: '5' },
    settle: { type: 'string', default: '8' },
    workspace: { type: 'string' },
    file: { type: 'string' },
    file2: { type: 'string' },
    out: { type: 'string', default: 'perf' },
    record: { type: 'boolean', default: false },
    // Chats in the saved history, and turns (4 items each) per chat; the first is the one opened.
    chats: { type: 'string', default: '12' },
    turns: { type: 'string', default: '100' },
  },
});
if (!values.app?.length) {
  console.error('usage: node scripts/perf-bench.mjs --app label=<app> [--app label=<app> ...] --out <dir>');
  process.exit(2);
}
const { _electron: electron } = createRequire(path.join(ROOT, 'extensions/friedliver-agents/package.json'))('playwright');
const RUNS = Number(values.runs);
const SETTLE = Number(values.settle) * 1000;
const OUT = path.resolve(values.out);
fs.mkdirSync(path.join(OUT, 'launches'), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mac = process.platform === 'darwin';

function executable(app) {
  if (!app.endsWith('.app')) return app;
  const name = execFileSync('plutil', ['-extract', 'CFBundleExecutable', 'raw', path.join(app, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim();
  return path.join(app, 'Contents', 'MacOS', name);
}
/** The app's friedliver-agents folder, or undefined for plain VS Code. */
function agentsExtension(app) {
  if (app.endsWith('.app')) {
    const dir = path.join(app, 'Contents', 'Resources', 'app', 'extensions', 'friedliver-agents');
    return fs.existsSync(dir) ? dir : undefined;
  }
  const dir = path.dirname(app);
  const direct = path.join(dir, 'resources', 'app', 'extensions', 'friedliver-agents');
  if (fs.existsSync(direct)) return direct;
  // Windows installs keep resources/ in a folder named after the build, next to the .exe.
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name, 'resources', 'app', 'extensions', 'friedliver-agents');
    if (d.isDirectory() && fs.existsSync(p)) return p;
  }
  return undefined;
}
const apps = values.app.map((a) => {
  const at = a.indexOf('=');
  const label = a.slice(0, at);
  const app = path.resolve(a.slice(at + 1));
  return { label, app, exe: executable(app), friedliver: !!agentsExtension(app) };
});

// ---- The folder, the profile, the saved chats ----

function workspace(dir) {
  if (values.workspace) {
    fs.cpSync(path.resolve(values.workspace), dir, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git[\\/]objects[\\/]pack[\\/].*\.(idx|rev))$/.test(src) });
    return;
  }
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'bench', version: '1.0.0', type: 'module' }, null, 2));
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(dir, 'src', `m${i}.ts`), `export function f${i}(x: number): number {\n  return x * ${i};\n}\n`.repeat(60));
}
const FILE = values.file ?? (values.workspace ? undefined : 'src/m7.ts');
const FILE2 = values.file2 ?? (values.workspace ? undefined : 'src/m11.ts');
if (!FILE || !FILE2) throw new Error('--file and --file2 name two files in --workspace');

/** Keys the bench presses: the same in every app; commands an app lacks do nothing there. */
const KEYS = {
  perf: 'ctrl+alt+shift+p',
  open1: 'ctrl+alt+shift+o',
  open2: 'ctrl+alt+shift+i',
  newChat: 'ctrl+alt+shift+n',
  chatTab: 'ctrl+alt+shift+m',
  closeSide: 'ctrl+alt+shift+b',
  back: 'ctrl+alt+shift+j',
  close: 'ctrl+alt+shift+w',
  closeAll: 'ctrl+alt+shift+k',
};
function profile(dir) {
  const user = path.join(dir, 'data', 'User');
  fs.mkdirSync(user, { recursive: true });
  // Only what keeps the network, first-run pages and prompts out of the timing; everything else is the app's own default.
  fs.writeFileSync(
    path.join(user, 'settings.json'),
    JSON.stringify(
      {
        'update.mode': 'none',
        'friedliver.update.mode': 'off',
        'extensions.autoCheckUpdates': false,
        'extensions.autoUpdate': false,
        'telemetry.telemetryLevel': 'off',
        'security.workspace.trust.enabled': false,
        'workbench.startupEditor': 'none',
        'workbench.tips.enabled': false,
        'git.openRepositoryInParentFolders': 'never',
        // Upstream's sign-in welcome would cover the window (FriedLiver turns these off already).
        'chat.disableAIFeatures': true,
      },
      null,
      2,
    ),
  );
  const quick = (file) => file.split('/').join(path.sep);
  fs.writeFileSync(
    path.join(user, 'keybindings.json'),
    JSON.stringify(
      [
        { key: KEYS.perf, command: 'perfview.show' },
        { key: KEYS.open1, command: 'workbench.action.quickOpen', args: quick(FILE) },
        { key: KEYS.open2, command: 'workbench.action.quickOpen', args: quick(FILE2) },
        { key: KEYS.newChat, command: 'friedliver.newChat', args: 'claude' },
        { key: KEYS.chatTab, command: 'friedliver.moveToCenter' },
        { key: KEYS.closeSide, command: 'workbench.action.closeAuxiliaryBar' },
        { key: KEYS.back, command: 'workbench.action.openPreviousRecentlyUsedEditor' },
        { key: KEYS.close, command: 'workbench.action.closeActiveEditor' },
        { key: KEYS.closeAll, command: 'workbench.action.closeAllEditors' },
      ],
      null,
      2,
    ),
  );
}
const press = (win, key) =>
  win.keyboard.press(
    key
      .split('+')
      .map((k) => ({ ctrl: 'Control', alt: 'Alt', shift: 'Shift' })[k] ?? `Key${k.toUpperCase()}`)
      .join('+'),
  );

/** A long chat history, as FriedLiver saves it per folder (host/persist.ts SavedState; at most 400 items a chat). */
function history(cwd) {
  const now = Date.now();
  const chats = [];
  const saved = {};
  const n = Number(values.chats);
  const turns = Number(values.turns);
  for (let c = 0; c < n; c++) {
    // Ids no chat of the first launch has, so no tab it left open shows one of these.
    const id = `chat-${101 + c}`;
    const items = [];
    for (let t = 1; t <= turns; t++) {
      items.push({ kind: 'user', text: `Turn ${t}: make formatCents handle case ${t} and explain the change, keeping the locale rules we agreed on earlier.`, images: [] });
      items.push({ kind: 'tool', id: `r-${c}-${t}`, title: 'Read src/format.ts', toolKind: 'read', status: 'completed', locations: [path.join(cwd, 'src/format.ts')] });
      items.push({
        kind: 'tool',
        id: `e-${c}-${t}`,
        title: 'Edit src/format.ts',
        toolKind: 'edit',
        status: 'completed',
        locations: [path.join(cwd, 'src/format.ts')],
        out: [{ t: 'diff', path: path.join(cwd, 'src/format.ts'), added: 3, removed: 1, isNew: false, more: 0, lines: [{ op: '-', text: `  return case${t - 1};` }, { op: '+', text: `  if (x < 0) return '-' + format(-x);` }, { op: '+', text: `  // case ${t}` }, { op: '+', text: `  return case${t};` }] }],
      });
      items.push({
        kind: 'agent',
        text: `Case ${t} now works.\n\n- The sign is kept, and negative amounts format the same way as positive ones.\n- \`locale\` defaults to \`en-US\`, and \`de-DE\` puts the symbol last.\n\n\`\`\`ts\nformatCents(-${t}00, 'EUR', 'de-DE'); // "-${t},00 €"\nformatCents(${t}00, 'USD'); // "$${t}.00"\n\`\`\`\n\n${'The tests in format.test.ts cover both, and the old cases still pass. '.repeat(12)}`,
      });
    }
    chats.push({ id, agent: 'claude', label: `Claude ${c + 1}`, title: c ? `Older chat ${c}` : 'Long chat', cwd, createdAt: now - (n - c) * 3600e3, busy: false, changedFiles: 1, items, depth: 0, files: ['src/format.ts'], lastActivity: now - c * 60e3, turns });
    saved[id] = { agent: 'claude', cwd };
  }
  return { version: 1, state: { chats, images: [], links: [] }, chats: saved, nextId: 101 + n, chatCount: { claude: n } };
}
/** Writes the history where FriedLiver keeps this folder's chats: workspaceStorage/<id>/friedliver.friedliver-agents. */
function seedHistory(dir, ws) {
  const root = path.join(dir, 'data', 'User', 'workspaceStorage');
  const want = fs.realpathSync(ws).replace(/\\/g, '/').toLowerCase();
  for (const id of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    try {
      const folder = JSON.parse(fs.readFileSync(path.join(root, id, 'workspace.json'), 'utf8')).folder;
      const p = decodeURIComponent(new URL(folder).pathname).replace(/^\/([a-zA-Z]:)/, '$1').toLowerCase();
      if (p !== want && p !== `/${want}`) continue;
      const store = path.join(root, id, 'friedliver.friedliver-agents');
      fs.mkdirSync(store, { recursive: true });
      const text = JSON.stringify(history(ws));
      fs.writeFileSync(path.join(store, 'chats.json'), text);
      return text.length;
    } catch {
      // Another folder's, or not written yet.
    }
  }
  throw new Error(`no workspaceStorage entry for ${ws}`);
}

// ---- Measuring ----

/** Marks the extension wrote (FRIEDLIVER_PERF_LOG): [{ name, t (epoch ms), ...detail }]. */
function readMarks(file) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}
/** The Startup Performance report: its raw marks per process (epoch ms) and FriedLiver's activation row. */
function parseReport(text) {
  const raw = {};
  for (const m of text.matchAll(/## Raw Perf Marks: (\S+)\s*\n```\n([\s\S]*?)```/g)) {
    const marks = {};
    for (const line of m[2].split('\n').slice(1)) {
      const [name, ts] = line.split('\t');
      if (name && ts && !(name in marks)) marks[name] = Number(ts);
    }
    raw[m[1]] = marks;
  }
  const row = /\|\s*friedliver\.friedliver-agents\s*\|\s*(\w+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|/.exec(text);
  const activation = row ? { load: Number(row[2]), call: Number(row[3]), finish: Number(row[4]), event: row[5] } : undefined;
  return { raw, activation };
}

async function copyReport(app, win) {
  await press(win, KEYS.perf);
  await win.waitForSelector('.editor-instance .view-lines', { timeout: 20_000 });
  // The report fills in as each process answers.
  await sleep(3000);
  await win.keyboard.press(mac ? 'Meta+KeyA' : 'Control+KeyA');
  await win.keyboard.press(mac ? 'Meta+KeyC' : 'Control+KeyC');
  await sleep(300);
  const text = await app.evaluate(({ clipboard }) => clipboard.readText());
  await press(win, KEYS.close);
  return text && text.includes('code/') ? text : undefined;
}

/** Polls the page and its webview frames until `test` (run in each frame) returns a value; ms from `t0` and that value. */
async function waitFrames(win, t0, test, arg, timeout = 60_000) {
  for (;;) {
    for (const f of win.frames()) {
      if (f === win.mainFrame()) continue;
      const v = await f.evaluate(test, arg).catch(() => undefined);
      if (v) return { ms: Date.now() - t0, value: v };
    }
    if (Date.now() - t0 > timeout) return { ms: undefined };
    await sleep(15);
  }
}
/** The chat page's composer, when the page shows one: "starting" or "ready" (its placeholder), and whether the page is on screen. */
function composerState(want) {
  const t = document.querySelector('.cc-input textarea');
  if (!t) return undefined;
  if (want.history && !document.querySelector('.user-msg')) return undefined;
  // A hidden webview's page has no size.
  if (!document.documentElement.clientWidth || document.visibilityState === 'hidden') return undefined;
  const ready = t.placeholder !== 'Starting…';
  if (want.ready && !ready) return undefined;
  return ready ? 'ready' : 'starting';
}

/** Opens a file with Quick Open; ms from Enter to its text drawn in the active editor. */
async function openFile(win, key, file) {
  const name = path.basename(file);
  await press(win, key);
  await win.waitForSelector('.quick-input-widget .monaco-list-row', { timeout: 30_000 });
  // Wait for the file itself to be the first pick (results come in as the search answers).
  await win.waitForFunction((n) => document.querySelector('.quick-input-widget .monaco-list-row .label-name')?.textContent?.trim() === n, name, { timeout: 30_000 });
  const done = win.evaluate(
    (n) =>
      new Promise((resolve) => {
        let t0;
        const onKey = (e) => {
          if (e.key === 'Enter' && t0 === undefined) t0 = performance.now();
        };
        window.addEventListener('keydown', onKey, true);
        const check = () => {
          const tab = document.querySelector('.tabs-container .tab.active .label-name')?.textContent?.trim();
          const lines = document.querySelector('.editor-group-container.active .editor-instance .monaco-editor .view-lines .view-line');
          if (t0 !== undefined && tab === n && lines && lines.textContent.trim()) {
            window.removeEventListener('keydown', onKey, true);
            resolve(Math.round(performance.now() - t0));
          } else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
        setTimeout(() => resolve(undefined), 30_000);
      }),
    name,
  );
  await sleep(50);
  await win.keyboard.press('Enter');
  return done;
}

async function metrics(app) {
  const ps = await app.evaluate(({ app: a }) => a.getAppMetrics().map((p) => ({ type: p.type, name: p.name, ws: p.memory.workingSetSize, total: p.cpu.cumulativeCPUUsage })));
  const out = { memory: Math.round(ps.reduce((s, p) => s + p.ws, 0) / 1024), processes: ps.length };
  if (ps.every((p) => typeof p.total === 'number')) out.cpuTime = Math.round(ps.reduce((s, p) => s + p.total, 0) * 100) / 100;
  return out;
}

/** Spans between the extension's own marks, in ms (relative to `from` for single marks). */
function spans(marks, from) {
  const at = (name, after = 0) => marks.find((m) => m.name === name && m.t >= after)?.t;
  const d = (a, b) => (a !== undefined && b !== undefined ? Math.round(b - a) : undefined);
  const out = {};
  const act = at('activate:start');
  if (act !== undefined) {
    out.activate = d(act, at('activate:end'));
    // The breakdown, step by step in the order activate() runs.
    const steps = ['ctor:start', 'ctor:imageStore', 'ctor:browser', 'ctor:accounts+permissions', 'ctor:pointer+system', 'ctor:pages', 'ctor:core', 'activate:constructed', 'start:keys', 'start:stateFile', 'start:views+index', 'start:remote', 'start:workforce+companion', 'start:voice', 'start:commands', 'activate:end'];
    out.activateSteps = {};
    let prev = act;
    for (const s of steps) {
      const t = at(s);
      if (t === undefined) continue;
      out.activateSteps[s] = Math.round(t - prev);
      prev = t;
    }
    if (from !== undefined) out.activateAt = d(from, act);
  }
  return out;
}
function chatSpans(marks, t0) {
  const at = (name) => marks.find((m) => m.name === name && m.t >= t0)?.t;
  const d = (a, b) => (a !== undefined && b !== undefined ? Math.round(b - a) : undefined);
  return {
    createAt: d(t0, at('chat:create')),
    panelAt: d(t0, at('chat:panel')),
    webviewReadyAt: d(t0, at('webview:ready')),
    snapshotBytes: marks.find((m) => m.name === 'webview:ready' && m.t >= t0)?.bytes,
    agentSpawn: d(at('agent/start'), at('agent/spawned')),
    agentInitialize: d(at('agent/spawned'), at('agent/initialized')),
    sessionNew: d(at('session/new:start'), at('session/new:end')),
    sessionReadyAt: d(t0, at('session/new:end')),
  };
}

async function launch(build, dir, ws, kind, run, record) {
  const startedAt = Date.now();
  const marksFile = path.join(dir, `marks-${kind}.jsonl`);
  const env = { ...process.env, FRIEDLIVER_PERF_LOG: marksFile };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    executablePath: build.exe,
    args: [ws, `--user-data-dir=${path.join(dir, 'data')}`, `--extensions-dir=${path.join(dir, 'ext')}`, '--use-mock-keychain', '--password-store=basic', '--skip-release-notes', '--disable-workspace-trust', ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : [])],
    env,
    timeout: 180_000,
    ...(record ? { recordVideo: { dir: path.join(OUT, 'videos', `${build.label}-${kind}`), size: { width: 1280, height: 800 } } } : {}),
  });
  const r = { app: build.label, kind, run };
  let win;
  try {
    win = await app.firstWindow({ timeout: 180_000 });
    r.window = Date.now() - startedAt;
    await win.waitForSelector('.monaco-workbench', { timeout: 180_000 });
    r.workbench = Date.now() - startedAt;
    const rmarks = async () => win.evaluate(() => ({ origin: performance.timeOrigin, marks: performance.getEntriesByType('mark').filter((m) => m.name.startsWith('code/')).map((m) => [m.name, m.startTime]) }));
    const at = (m, name) => {
      const hit = m.marks.find(([n]) => n === name);
      return hit ? Math.round(m.origin + hit[1] - startedAt) : undefined;
    };
    let m = await rmarks();
    for (let i = 0; i < 240 && at(m, 'code/didLoadExtensions') === undefined; i++) {
      await sleep(250);
      m = await rmarks();
    }
    r.restored = at(m, 'code/didStartWorkbench');
    r.extensions = at(m, 'code/didLoadExtensions');
    if (build.friedliver) {
      // FriedLiver activates on onStartupFinished, after the workbench is restored.
      for (let i = 0; i < 120 && !readMarks(marksFile).some((x) => x.name === 'activate:end'); i++) await sleep(250);
    }
    if (build.friedliver && kind === 'warm') {
      // The worst case: the long chat opened the moment the app is up after a restart, before any chat was shown.
      const t0 = Date.now();
      await press(win, KEYS.chatTab);
      const [loading, latest] = await Promise.all([waitFrames(win, t0, () => !!document.querySelector('.boot, .user-msg') || undefined, {}), waitFrames(win, t0, composerState, { history: true })]);
      r.historyRestartFeedback = loading.ms;
      r.historyRestart = latest.ms;
      await sleep(1000);
      await press(win, KEYS.close);
    }
    await sleep(SETTLE);
    // Anything a first start puts over the window (a welcome dialog) goes, as a person would close it.
    if (await win.$('.monaco-dialog-box, .onboarding-a-overlay, .monaco-modal-block')) await win.keyboard.press('Escape');
    Object.assign(r, await metrics(app));
    Object.assign(r, spans(readMarks(marksFile), startedAt));

    // Files: the first one opened, then a second one.
    r.fileOpen = await openFile(win, KEYS.open1, FILE);
    await sleep(500);
    r.fileOpen2 = await openFile(win, KEYS.open2, FILE2);
    await sleep(500);

    if (build.friedliver && kind === 'first') {
      // A new Claude chat in an editor tab (the side bar's Agents view closed, so it gets a tab of its own).
      await press(win, KEYS.closeSide);
      await sleep(1000);
      const t0 = Date.now();
      await press(win, KEYS.newChat);
      const shown = await waitFrames(win, t0, composerState, {});
      const ready = await waitFrames(win, t0, composerState, { ready: true });
      r.chatShown = shown.ms;
      r.chatReady = ready.ms;
      Object.assign(r, Object.fromEntries(Object.entries(chatSpans(readMarks(marksFile), t0)).map(([k, v]) => [`chat_${k}`, v])));
      await sleep(1500);
      r.memoryWithChat = (await metrics(app)).memory;
    }
    if (build.friedliver && kind === 'warm') {
      // The long chat, opened in a tab.
      await press(win, KEYS.closeSide);
      await sleep(1000);
      let t0 = Date.now();
      const opened = t0;
      await press(win, KEYS.chatTab);
      r.historyOpen = (await waitFrames(win, t0, composerState, { history: true })).ms;
      r.historyBytes = readMarks(marksFile).find((x) => x.name === 'webview:ready' && x.t >= t0)?.bytes;
      await sleep(1000);
      // A file in front of it, then back to the chat: the second time.
      await openFile(win, KEYS.open1, FILE);
      await sleep(1000);
      t0 = Date.now();
      await press(win, KEYS.back);
      r.historyBack = (await waitFrames(win, t0, composerState, { history: true })).ms;
      await sleep(1000);
      // Closed and opened again.
      await press(win, KEYS.close);
      await sleep(1000);
      t0 = Date.now();
      await press(win, KEYS.chatTab);
      r.historyReopen = (await waitFrames(win, t0, composerState, { history: true })).ms;
      await sleep(1500);
      r.memoryWithChat = (await metrics(app)).memory;
      // Whether the long chat's session started while it was on screen (ms from first opening it), or waits for a message.
      const live = readMarks(marksFile).find((x) => (x.name === 'session/new:end' || x.name === 'session/load:end') && x.t >= opened);
      if (live) r.historyLive = Math.round(live.t - opened);
      // A new Claude chat now, with a chat already on screen this session (and time for its agent to start).
      await sleep(3000);
      t0 = Date.now();
      await press(win, KEYS.newChat);
      r.chatShown = (await waitFrames(win, t0, composerState, {})).ms;
      r.chatReady = (await waitFrames(win, t0, composerState, { ready: true })).ms;
    }
    try {
      const text = await Promise.race([copyReport(app, win), sleep(45_000).then(() => Promise.reject(new Error('the report did not come')))]);
      if (text) {
        fs.writeFileSync(path.join(OUT, 'launches', `${build.label}-run${run}-${kind}.md`), text);
        const rep = parseReport(text);
        if (rep.activation) Object.assign(r, { actLoad: rep.activation.load, actCall: rep.activation.call, actFinish: rep.activation.finish });
        const rr = rep.raw.renderer;
        if (r.restored === undefined && rr?.['code/didStartWorkbench']) r.restored = Math.round(rr['code/didStartWorkbench'] - startedAt);
        if (r.extensions === undefined && rr?.['code/didLoadExtensions']) r.extensions = Math.round(rr['code/didLoadExtensions'] - startedAt);
        const eh = rep.raw.localExtHost;
        if (eh?.['code/extHost/ready']) r.extHostReady = Math.round(eh['code/extHost/ready'] - startedAt);
      }
    } catch (e) {
      r.reportError = String(e.message).split('\n')[0];
    }
    // The next launch restores no editors: each scenario opens what it times itself.
    await press(win, KEYS.closeAll);
    await sleep(500);
  } catch (e) {
    r.error = String(e.message).split('\n')[0];
    if (win) await win.screenshot({ path: path.join(OUT, 'launches', `${build.label}-run${run}-${kind}-error.png`) }).catch(() => {});
  } finally {
    if (fs.existsSync(marksFile)) fs.copyFileSync(marksFile, path.join(OUT, 'launches', `${build.label}-run${run}-${kind}-marks.jsonl`));
    // Bounded: an app that doesn't quit is killed, and the bench goes on.
    const closed = await Promise.race([app.close().then(() => true, () => true), sleep(20_000).then(() => false)]);
    if (!closed) {
      r.closeTimeout = true;
      try {
        app.process().kill('SIGKILL');
      } catch {
        // Gone.
      }
    }
    await sleep(1500);
  }
  return r;
}

async function session(build, run, record) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flp-'));
  const ws = path.join(dir, 'ws');
  workspace(ws);
  profile(dir);
  const out = [];
  out.push(await launch(build, dir, ws, 'first', run, record));
  if (build.friedliver) {
    try {
      out[0].historyFile = seedHistory(dir, ws);
    } catch (e) {
      out[0].seedError = e.message;
    }
  }
  out.push(await launch(build, dir, ws, 'warm', run, record));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  return out;
}

const results = [];
// One discarded session per app first: the first start after install pays the cold disk cache and, on Windows, the
// scanner's first look at every file, which says nothing about later starts.
for (const b of apps) {
  const [r] = await session(b, 0, false);
  console.log(`warm-up ${b.label}: ${r.error ?? `${r.workbench} ms`}`);
}
for (let run = 1; run <= RUNS; run++) {
  // Rotate which app goes first, so none always gets the warmest disk cache.
  const order = apps.map((_, i) => apps[(i + run) % apps.length]);
  for (const b of order) {
    for (const r of await session(b, run, values.record && run === 1)) {
      results.push(r);
      console.log(JSON.stringify(r));
    }
  }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ apps, results }, null, 2));
}

// ---- The table ----

const ROWS = [
  ['first', 'window', 'Cold start: first window', 'ms'],
  ['first', 'restored', 'Cold start: workbench ready (Restored)', 'ms'],
  ['first', 'extensions', 'Cold start: extensions loaded', 'ms'],
  ['warm', 'window', 'Warm start: first window', 'ms'],
  ['warm', 'restored', 'Warm start: workbench ready (Restored)', 'ms'],
  ['warm', 'extensions', 'Warm start: extensions loaded', 'ms'],
  ['warm', 'extHostReady', 'Warm start: extension host ready', 'ms'],
  ['warm', 'actLoad', 'FriedLiver extension: load code', 'ms'],
  ['warm', 'actFinish', 'FriedLiver extension: activate()', 'ms'],
  ['warm', 'activate', 'FriedLiver activate(), own marks', 'ms'],
  ['first', 'chatShown', 'New Claude chat tab: page shown', 'ms'],
  ['first', 'chatReady', 'New Claude chat tab: composer usable', 'ms'],
  ['first', 'chat_agentSpawn', '  agent process spawn', 'ms'],
  ['first', 'chat_agentInitialize', '  ACP initialize', 'ms'],
  ['first', 'chat_sessionNew', '  session/new', 'ms'],
  ['warm', 'chatReady', 'New Claude chat after a chat was shown: composer usable', 'ms'],
  ['warm', 'historyRestartFeedback', 'Long chat right after a restart: something shown', 'ms'],
  ['warm', 'historyRestart', 'Long chat right after a restart: newest messages shown', 'ms'],
  ['warm', 'historyOpen', 'Long chat: opened in a tab', 'ms'],
  ['warm', 'historyBack', 'Long chat: back to its tab (2nd time)', 'ms'],
  ['warm', 'historyReopen', 'Long chat: closed and opened again', 'ms'],
  ['warm', 'historyBytes', 'Long chat: state sent to its page', 'KB'],
  ['warm', 'historyLive', 'Long chat: its session live (ready to send)', 'ms'],
  ['first', 'fileOpen', 'Open a file (first)', 'ms'],
  ['first', 'fileOpen2', 'Open a second file', 'ms'],
  ['warm', 'fileOpen', 'Open a file (warm start)', 'ms'],
  ['warm', 'memory', 'Memory after start, all processes', 'MB'],
  ['warm', 'memoryWithChat', 'Memory with the chat open', 'MB'],
  ['first', 'cpuTime', 'CPU time to settle (cold)', 's'],
  ['warm', 'cpuTime', 'CPU time to settle (warm)', 's'],
];
const median = (xs) => {
  const s = [...xs].sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const vals = (label, kind, key) => results.filter((r) => r.app === label && r.kind === kind && typeof r[key] === 'number').map((r) => (key === 'historyBytes' ? r[key] / 1024 : r[key]));
const fmt = (v) => (Number.isNaN(v) ? '–' : Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
const lines = [`## Speed bench`, '', `${RUNS} runs per app, alternating; medians (min–max). Lower is better.`, '', `| | ${apps.map((a) => a.label).join(' | ')} |`, `| --- |${apps.map(() => ' ---: |').join('')}`];
for (const [kind, key, name, unit] of ROWS) {
  const cells = apps.map((a) => {
    const v = vals(a.label, kind, key);
    return v.length ? `${fmt(median(v))} (${fmt(Math.min(...v))}–${fmt(Math.max(...v))})` : '–';
  });
  if (cells.every((c) => c === '–')) continue;
  lines.push(`| ${name}${unit ? ` (${unit})` : ''} | ${cells.join(' | ')} |`);
}
// activate() step by step (own marks), medians.
const stepNames = [...new Set(results.flatMap((r) => Object.keys(r.activateSteps ?? {})))];
if (stepNames.length) {
  lines.push('', '### FriedLiver activate(), step by step (warm, own marks, ms)', '', `| Step | ${apps.filter((a) => a.friedliver).map((a) => a.label).join(' | ')} |`, `| --- |${apps.filter((a) => a.friedliver).map(() => ' ---: |').join('')}`);
  for (const s of stepNames) {
    const cells = apps.filter((a) => a.friedliver).map((a) => {
      const v = results.filter((r) => r.app === a.label && r.kind === 'warm' && r.activateSteps?.[s] !== undefined).map((r) => r.activateSteps[s]);
      return v.length ? fmt(median(v)) : '–';
    });
    lines.push(`| ${s} | ${cells.join(' | ')} |`);
  }
}
const failed = results.filter((r) => r.error || r.reportError || r.seedError);
if (failed.length) lines.push('', `**Problems in ${failed.length} launch(es):**`, '', ...failed.map((r) => `- ${r.app} run ${r.run} ${r.kind}: ${r.error ?? r.reportError ?? r.seedError}`));
lines.push('', `Machine: ${os.type()} ${os.release()}, ${os.cpus().length}× ${os.cpus()[0]?.model ?? '?'}, ${Math.round(os.totalmem() / 1073741824)} GB.`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ apps, results }, null, 2));
fs.writeFileSync(path.join(OUT, 'summary.md'), `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
if (results.every((r) => r.error)) process.exit(1);
