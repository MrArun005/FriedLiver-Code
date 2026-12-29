// Lines typed by FriedLiver into VS Code's terminal on a real Windows desktop, and what the shell then ran. A recorded demo
// failed because one letter was lost and Return pressed all the same ("--template eact", CI 52599901405). What counts is what
// the shell wrote to a file, not what the field or FriedLiver says.
//
// Gated by FRIEDLIVER_TERMINAL (demo.yml "terminal"): it opens VS Code with a profile of its own and closes that.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl } from '../src/host/system';

const ON = !!process.env.FRIEDLIVER_TERMINAL && process.platform === 'win32';
/** 'time': how long each step in VS Code takes, and where (docs/SPEED.md), in place of the lines. */
const TIME = process.env.FRIEDLIVER_TERMINAL === 'time';
const LINES = 40;
const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.runIf(ON)('typing into a real terminal', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-terminal-'));
  const work = path.join(dir, 'work');
  const out = path.join(work, 'out.txt');
  let sys: SystemControl;
  let code: ChildProcess | undefined;
  /** The person at this throwaway desktop says yes to what the test itself does: opening the terminal, and its own lines. */
  const act = async (call: SystemCall) => {
    const p = await sys.prepare(call);
    if (p.demand) p.authorize?.('person');
    return p.run(signal);
  };
  const ran = () => (existsSync(out) ? readFileSync(out, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean) : []);
  async function until(ok: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
    for (const end = Date.now() + ms; ; await sleep(100)) {
      if (await ok()) return true;
      if (Date.now() >= end) return false;
    }
  }

  beforeAll(async () => {
    const user = path.join(dir, 'profile', 'User');
    mkdirSync(user, { recursive: true });
    mkdirSync(work);
    writeFileSync(path.join(user, 'settings.json'), JSON.stringify({ 'security.workspace.trust.enabled': false, 'workbench.startupEditor': 'none', 'workbench.secondarySideBar.defaultVisibility': 'hidden', 'update.mode': 'none', 'telemetry.telemetryLevel': 'off' }));
    const exe = [path.join(process.env.ProgramFiles ?? '', 'Microsoft VS Code', 'Code.exe'), path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe')].find((f) => existsSync(f));
    if (!exe) throw new Error('VS Code is not installed here');
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir });
    sys.warm();
    code = spawn(exe, ['--user-data-dir', path.join(dir, 'profile'), '--extensions-dir', path.join(dir, 'extensions'), '--skip-welcome', '--skip-release-notes', work], { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } });
    if (!(await until(async () => (await sys.running(signal)).windows.some((w) => /^code$/i.test(w.app) && /work/.test(w.title)), 90_000))) throw new Error('VS Code showed no window');
    await sleep(4000);
    await act({ tool: 'system_focus', app: 'Code' });
    // Half the screen: the terminal is narrow, as in the demo, and a command goes on in its next rows.
    await act({ tool: 'system_window', app: 'Code', action: 'tile_left' });
    await act({ tool: 'system_ui_keys', app: 'Code', keys: 'ctrl+`' });
    await sleep(8000);
  }, 180_000);

  afterAll(async () => {
    code?.kill();
    await sys?.dispose();
  });

  it.runIf(TIME)('how long the steps of the React demo take', async () => {
    // Each question to the helper, by its own time: the rest of a step is FriedLiver's.
    const parts: string[] = [];
    const own = sys as unknown as { ui(what: unknown, s: AbortSignal): Promise<unknown>; uiOps: Map<unknown, { op: string; data: { settle?: number } }> };
    const ui = own.ui.bind(sys);
    own.ui = async (what, s) => {
      const t = performance.now();
      const op = Array.isArray(what) ? `${what[0]}${what[6] ? '~' : ''}` : ((o) => (o ? `${o.op}${o.data.settle ? '~' : ''}` : '?'))(own.uiOps.get(what));
      try {
        return await ui(what, s);
      } finally {
        parts.push(`${op} ${Math.round(performance.now() - t)}`);
      }
    };
    const keys = (k: string): SystemCall => ({ tool: 'system_ui_keys', app: 'Code', keys: k });
    const type = (text: string): SystemCall => ({ tool: 'system_ui_type', app: 'Code', text });
    const steps: [string, SystemCall][] = [
      ['terminal: short line', type('cd .\n')],
      ['terminal: long line', type(`echo ${'letters arrive '.repeat(5)}\n`)],
      ['open file box', keys('ctrl+o')],
      ['select all', keys('ctrl+a')],
      ['type a path', type(path.join(work, 'none.txt'))],
      ['escape', keys('escape')],
      ['to the terminal', keys('ctrl+`')],
      ['terminal hidden', keys('ctrl+`')],
      ['terminal shown', keys('ctrl+`')],
    ];
    const took = new Map<string, { ms: number; parts: string }[]>();
    for (let round = 0; round < 6; round++) {
      for (const [name, call] of steps) {
        parts.length = 0;
        const t = performance.now();
        const said = await act(call).then(() => '', (err: unknown) => ` FAILED ${String(err).slice(0, 160)}`);
        const ms = Math.round(performance.now() - t);
        took.set(name, [...(took.get(name) ?? []), { ms, parts: parts.join(', ') + said }]);
        await sleep(700);
      }
    }
    for (const [name, all] of took) {
      const mid = [...all].sort((a, b) => a.ms - b.ms)[all.length >> 1];
      console.log(`TIME ${name}: ${mid.ms} ms (${all.map((x) => x.ms).join(' ')}): ${mid.parts}`);
    }
  }, 600_000);

  it.skipIf(TIME)(`${LINES} lines: the shell runs each as it was typed`, async () => {
    const words = ['template', 'react', 'counter', 'install', 'letters', 'arrive', 'better', 'command', 'interactive', 'latest'];
    const wrong: string[] = [];
    const held: string[] = [];
    let ms = 0;
    // Every fourth goes on in the terminal's next rows.
    for (let n = 0; n < LINES; n++) {
      const line = `${n} ${Array.from({ length: n % 4 ? 6 : 36 }, (_, i) => words[(n * 7 + i * 3) % words.length]).join(' ')}`;
      const before = ran().length;
      const t = performance.now();
      const said = await act({ tool: 'system_ui_type', app: 'Code', text: `'${line}' >> out.txt\n` }).catch((err: unknown) => String(err));
      ms += performance.now() - t;
      await until(() => ran().length > before, 5000);
      const got = ran().slice(before);
      if (got.length === 1 && got[0] === line) continue;
      (got.length || !/Return was not pressed/.test(said) ? wrong : held).push(`${line} -> ${JSON.stringify(got)}: ${said.split('\n')[0].slice(0, 300)}`);
      await act({ tool: 'system_ui_keys', app: 'Code', keys: 'escape' }).catch(() => undefined);
      await sleep(500);
    }
    console.log(`${LINES} lines, ${Math.round(ms / LINES)} ms each: ${LINES - wrong.length - held.length} right, ${held.length} held back before Return, ${wrong.length} wrong\n${[...held, ...wrong].join('\n')}`);
    expect(wrong).toEqual([]);
    expect(held).toEqual([]);
  }, 600_000);
});
