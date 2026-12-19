// Runs one real-desktop suite inside the installed FriedLiver (run.mjs starts the app with this as its
// --extensionTestsPath). The app's own extension is loaded from the installed app's folder, as a development
// extension so that activate() hands back its controller (extension.ts does that in test mode only); from it come the
// classes the suites use (SystemControl, AgentCore, BridgeRequests, PointerOverlay, VoiceLink, VoiceRun), so every
// tool call, card, approval and check in the suite is the installed app's code. The suite itself (run.mjs bundles it
// with test/release/vitest.ts) then runs here, in the app's extension host.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { format } from 'node:util';
import * as vscode from 'vscode';
import type { runAll } from './vitest';

const ID = 'friedliver.friedliver-agents';

/** Everything the suite logs also goes to FRIEDLIVER_RELEASE_LOG, which run.mjs shows as it grows. */
function tee(file: string | undefined): void {
  if (!file) return;
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    const was = console[level].bind(console);
    // The extension host's console methods are accessors (it forwards them to the app): replaced, not assigned.
    Object.defineProperty(console, level, {
      configurable: true,
      writable: true,
      value: (...args: unknown[]) => {
        try {
          appendFileSync(file, `${format(...args)}\n`);
        } catch {
          // The log is for watching; the results are written on their own.
        }
        was(...args);
      },
    });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function run(): Promise<void> {
  tee(process.env.FRIEDLIVER_RELEASE_LOG);
  const suite = process.env.FRIEDLIVER_RELEASE_SUITE;
  const results = process.env.FRIEDLIVER_RELEASE_RESULTS;
  if (!suite || !results) throw new Error('FRIEDLIVER_RELEASE_SUITE and FRIEDLIVER_RELEASE_RESULTS must be set (run.mjs sets them).');
  const ext = vscode.extensions.getExtension(ID);
  if (!ext) throw new Error(`${ID} is not in this app`);
  const c = (await ext.activate()) as Record<string, unknown> | undefined;
  if (!c) throw new Error(`${ID} gave no controller: it was not loaded as a development extension in test mode`);
  const sys = c.systemControl as { constructor: unknown; deps: { pointer: { constructor: unknown } } };
  const core = c.core as { constructor: unknown; requests: { constructor: unknown } };
  // The Companion's voice link starts with the extension; its classes come from it, then it is stopped so the suite's
  // own link (the scenario's) is the one the Companion reaches, as on the source tree where no app is running.
  for (let i = 0; i < 100 && !c.voiceLink; i++) await sleep(100);
  const link = c.voiceLink as { constructor: unknown } | undefined;
  const voiceRun = c.voiceRun as { constructor: unknown } | undefined;
  if (link) await (c.stopVoice as () => Promise<void>).call(c);
  const classes: Record<string, unknown> = {
    SystemControl: sys.constructor,
    AgentCore: core.constructor,
    BridgeRequests: core.requests.constructor,
    PointerOverlay: sys.deps.pointer.constructor,
    VoiceLink: link?.constructor,
    VoiceRun: voiceRun?.constructor,
  };
  const bundle = path.join(ext.extensionPath, 'dist', 'extension.js');
  const hash = createHash('sha256').update(readFileSync(bundle)).digest('hex');
  const what = `${vscode.env.appName} ${vscode.version} (extension ${String(ext.packageJSON.version)}) at ${vscode.env.appRoot}; ${bundle} sha256 ${hash}`;
  console.log(`Installed app: ${what}`);
  console.log(`Classes from the installed extension: ${Object.entries(classes).map(([k, v]) => `${k}=${typeof v === 'function' ? 'yes' : 'MISSING'}`).join(', ')}`);
  const g = globalThis as Record<string, unknown>;
  g.__FRIEDLIVER_INSTALLED__ = { bin: path.join(ext.extensionPath, 'bin'), what, classes };
  // The suite's own programs (the scripted agent, a sleep) run with Node, not this app's runtime.
  g.__FRIEDLIVER_NODE__ = process.env.FRIEDLIVER_NODE;

  createRequire(__filename)(suite);
  const runner = (g.__FRIEDLIVER_VITEST__ as { runAll: typeof runAll } | undefined)?.runAll;
  if (!runner) throw new Error(`${suite} registered no tests`);
  const out = await runner();
  writeFileSync(results, JSON.stringify({ installed: what, at: new Date().toISOString(), ...out }, null, 2));
  const failed = out.tests.filter((t) => t.state === 'failed').length + out.errors.length;
  if (failed) throw new Error(`${failed} failed in ${path.basename(suite)}`);
}
