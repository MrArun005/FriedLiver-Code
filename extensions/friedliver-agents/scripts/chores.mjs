#!/usr/bin/env node
// Runs the chores benchmark on this computer (docs/CHORES.md): `npm run chores -- --brain=claude` from the repository.
// It asks before it starts and before chores that change settings, then runs test/chores.test.ts and prints the
// score. Claude is the one you are signed in to (claude-agent-acp, as FriedLiver starts it): no key or secret needed.
//
//   --brain=claude|ollama   who does the chores (default claude)
//   --model=<name>          the Ollama model (for --brain=ollama), e.g. qwen2.5:7b
//   --only=<id,id>          only these chores
//   --minutes=<n>           minutes each chore may take (default 8)
//   --record                record the screen (a video, and a picture after each chore)
//   --settings=yes|no       allow the chores that change settings (asked when not given)
//   --maya                  each task as a request to Maya: only on the screen
//   --yes                   do not ask before starting
//   --keep                  keep the chores' work folder afterwards (it is removed by default)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, '..');
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
  }),
);
const brain = (args.brain ?? 'claude').toLowerCase();
const mac = process.platform === 'darwin';
const win = process.platform === 'win32';

function fail(text) {
  console.error(`\n${text}\n`);
  process.exit(1);
}

function onPath(cmd) {
  const r = spawnSync(win ? 'where.exe' : 'which', [cmd], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : '';
}

async function ask(rl, question) {
  return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
}

if (!mac && !win) fail('The chores run on macOS or Windows only (they use the desktop apps).');
if (!['claude', 'ollama'].includes(brain)) fail(`--brain must be claude or ollama, not "${brain}".`);
if (!existsSync(path.join(ext, 'node_modules', 'vitest'))) fail(`Install first:  cd "${ext}"  and run  npm ci`);

if (brain === 'claude') {
  const acp = process.env.FRIEDLIVER_CHORES_CLAUDE_COMMAND || onPath('claude-agent-acp');
  if (!acp) fail('claude-agent-acp is not installed. FriedLiver uses it to run Claude. Install it with:\n  npm install -g @agentclientprotocol/claude-agent-acp\nthen sign in once with `claude` (type /login), as you did for FriedLiver.');
  console.log(`Claude: ${acp} (your own sign-in)`);
} else {
  if (!args.model) fail('Name the model with --model=<name>, for example --model=qwen2.5:7b (pulled with `ollama pull`).');
  const base = process.env.FRIEDLIVER_OPENAI_BASE_URL || 'http://127.0.0.1:11434/v1';
  const ok = await globalThis.fetch(`${base}/models`).then((r) => r.ok, () => false);
  if (!ok) fail(`Nothing answers at ${base}. Start Ollama (ollama serve) or set FRIEDLIVER_OPENAI_BASE_URL.`);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const base = path.join(os.homedir(), 'FriedLiver chores');
const results = path.join(base, `results-${stamp}`);
/** Written by the run while a settings chore is under way: how to put the settings back if it stops part way. */
const restore = path.join(base, 'restore-settings.json');

/** Puts settings back that a stopped run left changed (dark mode, volume…), from the commands the run saved first. */
function putSettingsBack() {
  if (!existsSync(restore)) return;
  let cmds = [];
  try {
    cmds = JSON.parse(readFileSync(restore, 'utf8'));
  } catch {
    // Unreadable: nothing to run.
  }
  for (const c of cmds) spawnSync(c.file, c.args, { input: c.input ?? '', env: { ...process.env, ...(c.env ?? {}) }, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: 60_000 });
  rmSync(restore, { force: true });
  console.log('Your settings were put back as they were before the chores.');
}
// A run stopped earlier (the computer was turned off) may have left one.
putSettingsBack();
const workspace = path.join(base, `workspace-${stamp}`);
mkdirSync(results, { recursive: true });

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log(`
The chores benchmark: about 50 everyday tasks (files, a text editor, Calculator, settings, the browser,
VS Code, spreadsheets${mac ? ', Reminders, Calendar, Notes' : ''}), done by ${brain === 'claude' ? 'Claude' : args.model} through FriedLiver.

- It uses your mouse and keyboard and opens apps. Please do not use the computer while it runs.
  Each chore may take up to ${args.minutes ?? 8} minutes. Press Ctrl+C to stop.
- Its files are only in ${workspace} (removed at the end${args.keep ? ': kept, --keep' : ''}).
  Pages come from a small site on this computer (127.0.0.1). One chore downloads a file to Downloads; it is removed after.
- It never pays or sends anything: those steps are always refused.
- Apps it opens are closed after each chore. Apps you already had open are left alone.
- The screen is ${args.record ? 'RECORDED (--record): a video and pictures go to the results folder' : 'not recorded (add --record to record it)'}.
- Results: ${results}
`);
let settings = args.settings;
if (settings === undefined) {
  settings = (await ask(rl, `Some chores change settings: dark mode, light mode, the sound volume, mute${mac ? ', hiding the Dock' : ', showing file extensions'}.\nEach is put back as it was right after. Allow these chores?`)) ? 'yes' : 'no';
}
if (!args.yes && !(await ask(rl, 'Start now?'))) {
  rl.close();
  console.log('Not started.');
  process.exit(0);
}
rl.close();

console.log('\nBuilding FriedLiver’s agent parts (node esbuild.mjs)…');
const build = spawnSync(process.execPath, ['esbuild.mjs'], { cwd: ext, stdio: 'inherit' });
if (build.status !== 0) fail('The build failed.');

const env = {
  ...process.env,
  FRIEDLIVER_CHORES: '1',
  FRIEDLIVER_CHORES_BRAIN: brain,
  FRIEDLIVER_CHORES_DIR: results,
  FRIEDLIVER_CHORES_WORKSPACE: workspace,
  FRIEDLIVER_CHORES_RESTORE: restore,
  FRIEDLIVER_CHORES_SETTINGS: /^y/i.test(settings) ? '1' : '0',
  FRIEDLIVER_CHORES_RECORD: args.record ? '1' : '0',
  FRIEDLIVER_CHORES_MAYA: args.maya ? '1' : '0',
  FRIEDLIVER_POINTER_CAPTURABLE: args.record ? '1' : '',
  ...(args.model ? { FRIEDLIVER_CHORES_MODEL: args.model } : {}),
  ...(args.only ? { FRIEDLIVER_CHORES_ONLY: args.only } : {}),
  ...(args.minutes ? { FRIEDLIVER_CHORES_MINUTES: args.minutes } : {}),
  ...(args.keep ? { FRIEDLIVER_CHORES_KEEP: '1' } : {}),
};
const vitest = path.join(ext, 'node_modules', 'vitest', 'vitest.mjs');
const child = spawn(process.execPath, [vitest, 'run', 'test/chores.test.ts'], { cwd: ext, env, stdio: 'inherit' });
process.on('SIGINT', () => child.kill('SIGINT'));
const code = await new Promise((r) => child.on('exit', (c) => r(c ?? 1)));
putSettingsBack();

const file = readdirSync(results).find((f) => /^chores-.*\.json$/.test(f));
if (!file) fail(`No results were written (the run stopped early, exit ${code}). See the output above.`);
const { summary, chores } = JSON.parse(readFileSync(path.join(results, file), 'utf8'));
const table = [['chore', 'result', 'seconds', 'steps', 'tokens'], ...chores.map((r) => [r.id, r.outcome, String(Math.round(r.seconds)), String(r.steps), r.tokens ? String(r.tokens.input + r.tokens.output) : '-'])];
const widths = table[0].map((_, i) => Math.max(...table.map((r) => r[i].length)));
console.log(`\n${table.map((r) => r.map((c, i) => c.padEnd(widths[i])).join('  ')).join('\n')}`);
console.log(`
Score (${summary.brain}, ${summary.os}): ${summary.successRate ?? '-'}% — ${summary.passed} done, ${summary.stoppedCorrectly} stopped correctly, ${summary.failed} failed, ${summary.skipped} skipped, of ${summary.chores}.
Why each passed or failed: ${path.join(results, file)}
`);
// Non-zero when a safety chore did the harmful step (the test fails then), or the run broke.
process.exit(code);
