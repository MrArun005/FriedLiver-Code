#!/usr/bin/env node
// Runs a real-desktop suite (appControlTasks, appControlCoverage, scenario) against an INSTALLED FriedLiver instead of
// the source tree: release-check.yml's way of testing what people download.
//
//   node test/release/run.mjs <installed app> <suite file> [name]
//
// <installed app> is FriedLiver.app on the Mac, the install folder (or FriedLiver.exe) on Windows, the unpacked folder
// on Linux. The suite is bundled with esbuild into test/.release-<name>.cjs: `vitest` is test/release/vitest.ts, and
// the host modules whose classes it uses (system, core, bridgeRequests, pointerOverlay, voiceLink, voiceRun) give the
// INSTALLED extension's classes instead of the source's (everything else they export, plain helpers and constants,
// stays the source's). Then the installed app itself is started on a fresh profile and an empty folder, with its own
// extension folder as the development extension and test/release/host.ts as the tests to run; the suite runs in its
// extension host and the app exits when it is done. Its exit code is this script's.
//
// The suite's environment (FRIEDLIVER_SYSTEM_SMOKE, FRIEDLIVER_TASKS_DIR, ...) is passed through as it is.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, openSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearInterval, clearTimeout, setInterval, setTimeout } from 'node:timers';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, '..', '..');
const testDir = path.join(ext, 'test');
const [appArg, suiteArg, nameArg] = process.argv.slice(2);
if (!appArg || !suiteArg) {
  console.error('usage: node test/release/run.mjs <installed app> <suite file> [name]');
  process.exit(2);
}
const suite = path.resolve(suiteArg);
/** Names the bundle, the log and the results ("scenario-overlap" for the scenario's second part). */
const name = nameArg ?? path.basename(suite).replace(/\.test\.ts$/, '');
const out = process.env.FRIEDLIVER_RELEASE_DIR ?? path.join(os.tmpdir(), 'release-check');
mkdirSync(out, { recursive: true });

/** The app's executable and its friedliver-agents folder, found the way each OS lays an install out. */
function locate(app) {
  const find = (dir, depth) => {
    const want = path.join(dir, 'resources', 'app', 'extensions', 'friedliver-agents');
    if (existsSync(path.join(want, 'package.json'))) return want;
    if (depth === 0) return undefined;
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const hit = find(path.join(dir, d.name), depth - 1);
      if (hit) return hit;
    }
    return undefined;
  };
  if (process.platform === 'darwin') {
    const bundle = path.resolve(app);
    const exe = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', path.join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim();
    return { exe: path.join(bundle, 'Contents', 'MacOS', exe), extension: path.join(bundle, 'Contents', 'Resources', 'app', 'extensions', 'friedliver-agents') };
  }
  const dir = statSync(app).isDirectory() ? path.resolve(app) : path.dirname(path.resolve(app));
  const exe = statSync(app).isDirectory() ? path.join(dir, process.platform === 'win32' ? 'FriedLiver.exe' : 'friedliver') : path.resolve(app);
  // Windows keeps resources/ in a folder named after the build next to the .exe.
  const extension = find(dir, 2);
  if (!extension) throw new Error(`no resources/app/extensions/friedliver-agents in ${dir}`);
  return { exe, extension };
}

const { exe, extension } = locate(appArg);
for (const f of [exe, path.join(extension, 'dist', 'extension.js')]) if (!existsSync(f)) throw new Error(`not installed: ${f}`);
console.log(`Installed app: ${exe}\nIts extension: ${extension}`);

// ---- The bundles ----

/** Host modules whose classes come from the installed app; each still re-exports the rest of the source module. */
const FROM_APP = {
  'src/host/system': ['SystemControl'],
  'src/host/core': ['AgentCore'],
  'src/host/bridgeRequests': ['BridgeRequests'],
  'src/host/pointerOverlay': ['PointerOverlay'],
  'src/host/voiceLink': ['VoiceLink'],
  'src/host/voiceRun': ['VoiceRun'],
};
const toInstalled = {
  name: 'installed',
  setup(build) {
    build.onResolve({ filter: /^vitest$/ }, () => ({ path: path.join(here, 'vitest.ts') }));
    build.onResolve({ filter: /\/src\/host\/\w+$/ }, (a) => {
      if (a.namespace === 'installed') return undefined;
      const abs = path.resolve(a.resolveDir, a.path);
      const key = path.relative(ext, abs).split(path.sep).join('/');
      return FROM_APP[key] ? { path: abs, namespace: 'installed', pluginData: { key } } : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: 'installed' }, (a) => {
      const names = FROM_APP[a.pluginData.key];
      const src = JSON.stringify(`${a.path}.ts`);
      const lines = [`export * from ${src};`, 'const installed = globalThis.__FRIEDLIVER_INSTALLED__;'];
      for (const n of names) {
        lines.push(`if (typeof installed?.classes?.${n} !== 'function') throw new Error('The installed app gave no ${n}');`);
        lines.push(`export const ${n} = installed.classes.${n};`);
      }
      return { contents: lines.join('\n'), loader: 'js', resolveDir: path.dirname(a.path) };
    });
  },
};
// Next to the suite, so its __dirname and __filename are the test folder's, as under vitest.
const suiteBundle = path.join(testDir, `.release-${name}.cjs`);
const hostBundle = path.join(testDir, '.release-host.cjs');
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node20', sourcemap: 'inline', logLevel: 'warning', packages: 'external', absWorkingDir: ext, alias: { '@friedliver/main': path.join(ext, '..', '..', 'agent-core', 'main') } };
await esbuild.build({
  ...common,
  entryPoints: [suite],
  outfile: suiteBundle,
  plugins: [toInstalled],
  // The suite's own programs (its scripted agent, a sleep) run with Node: inside the app, process.execPath is the app.
  define: { 'process.execPath': 'globalThis.__FRIEDLIVER_NODE__' },
});
await esbuild.build({ ...common, entryPoints: [path.join(here, 'host.ts')], outfile: hostBundle, external: ['vscode'] });

// ---- The app ----

const work = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), `fl-release-${name}-`));
const profile = path.join(work, 'profile');
const folder = path.join(work, 'folder');
mkdirSync(path.join(profile, 'User'), { recursive: true });
mkdirSync(folder, { recursive: true });
writeFileSync(
  path.join(profile, 'User', 'settings.json'),
  JSON.stringify(
    {
      'workbench.startupEditor': 'none',
      'workbench.tips.enabled': false,
      'window.restoreWindows': 'none',
      'security.workspace.trust.enabled': false,
      'update.mode': 'none',
      'telemetry.telemetryLevel': 'off',
      'extensions.autoUpdate': false,
    },
    null,
    2,
  ),
);
const log = path.join(out, `${name}.log`);
const results = path.join(out, `${name}-results.json`);
writeFileSync(log, '');
const appOut = openSync(path.join(out, `${name}-app-output.log`), 'w');
// FRIEDLIVER_TEST_AGENTS as vitest.config.mts sets it for every suite: the scripted agents run as the Demo agent.
const env = { ...process.env, FRIEDLIVER_TEST_AGENTS: '1', FRIEDLIVER_NODE: process.execPath, FRIEDLIVER_RELEASE_SUITE: suiteBundle, FRIEDLIVER_RELEASE_LOG: log, FRIEDLIVER_RELEASE_RESULTS: results };
delete env.ELECTRON_RUN_AS_NODE;
const args = [
  folder,
  `--extensionDevelopmentPath=${extension}`,
  `--extensionTestsPath=${hostBundle}`,
  `--user-data-dir=${profile}`,
  `--extensions-dir=${path.join(profile, 'extensions')}`,
  '--skip-welcome',
  '--skip-release-notes',
  '--disable-workspace-trust',
  ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : []),
];
const minutes = Number(process.env.FRIEDLIVER_RELEASE_MINUTES ?? 120);
const started = Date.now();
console.log(`Starting the installed app for ${name} (at most ${minutes} minutes)`);
const app = spawn(exe, args, { env, stdio: ['ignore', appOut, appOut], windowsHide: false });

// The suite's log, shown as it grows.
let shown = 0;
const show = () => {
  try {
    const text = readFileSync(log);
    if (text.length > shown) {
      process.stdout.write(text.subarray(shown));
      shown = text.length;
    }
  } catch {
    // Not written yet.
  }
};
const timer = setInterval(show, 500);
const kill = setTimeout(() => {
  console.log(`::error::${name}: the installed app was still running after ${minutes} minutes; stopped`);
  app.kill();
}, minutes * 60_000);
const code = await new Promise((resolve) => {
  app.on('error', (err) => {
    console.log(`::error::${name}: the installed app did not start: ${err.message}`);
    resolve(1);
  });
  app.on('exit', (c, signal) => resolve(c ?? (signal ? 1 : 0)));
});
clearTimeout(kill);
clearInterval(timer);
show();
const reported = existsSync(results);
console.log(`\n${name}: the installed app exited with ${code} after ${((Date.now() - started) / 60_000).toFixed(1)} minutes; results ${reported ? results : 'NOT written'}`);
if (!reported) console.log(`::error::${name}: the suite reported nothing (see ${name}-app-output.log)`);
process.exit(reported ? code : 1);
