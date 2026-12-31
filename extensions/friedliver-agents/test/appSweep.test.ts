// How many apps app control works in, one after another, with no model: each is opened by the name a person says, its window
// is read, a menu is opened, something is typed where it takes text, and it is closed again. What fails for many apps at once
// is a gap in the tools, not in an app. The list is a file of `name|package` lines (FRIEDLIVER_SWEEP), dealt over
// FRIEDLIVER_SWEEP_LANE=k/n desktops; results go to FRIEDLIVER_SWEEP_OUT, one JSON line an app. Reported, not failed.
//
// Gated: it opens and closes every app of the list.
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl } from '../src/host/system';

const LIST = process.env.FRIEDLIVER_SWEEP ?? '';
const OUT = process.env.FRIEDLIVER_SWEEP_OUT ?? os.tmpdir();
const [LANE, LANES] = (process.env.FRIEDLIVER_SWEEP_LANE ?? '1/1').split('/').map(Number);
const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const SAID = 'Zebra 42';

interface Row {
  name: string;
  opened?: string;
  openMs?: number;
  /** Controls in the outline, and how many of those that can be pressed have a name. */
  nodes?: number;
  usable?: number;
  named?: number;
  readMs?: number;
  /** Fewer than 4 to press: what the window did show, and how many there were 8 s later (a splash or sign-in, or a gap). */
  saw?: string;
  later?: number;
  menu?: string;
  typed?: string;
  closed?: string;
  failed: string[];
}

const PRESSED = /^\s*#([\w.]+) (button|push button|toggle button|menu item|menu|checkbox|check box|radio button|tab|page tab|link|combo box|popup|list item|tree item|menu bar item) "([^"]*)"/;
const WRITTEN = /^\s*#([\w.]+) (text field|text area|editor|document|entry|text) "([^"]*)"/;

it.runIf(!!LIST)('every app of the list is opened, read, used and closed', async () => {
  mkdirSync(OUT, { recursive: true });
  let uiHelper: string | undefined;
  const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-sweep-bin-'));
  if (LINUX) {
    for (const n of ['friedliver-ui', 'friedliver-screen']) {
      copyFileSync(path.join(__dirname, '..', 'native', 'linux', 'friedliver-linux.py'), path.join(bin, n));
      chmodSync(path.join(bin, n), 0o755);
    }
    uiHelper = path.join(bin, 'friedliver-ui');
  } else if (MAC) {
    execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 900_000 });
    uiHelper = path.join(bin, 'friedliver-ui');
  }
  const sys = new SystemControl({ home: os.homedir(), shotsBase: path.join(OUT, 'shots'), ...(uiHelper ? { uiHelper } : {}), appControl: () => 'doit' });
  const act = async (call: SystemCall, ms = 60_000) => {
    const signal = AbortSignal.timeout(ms);
    const p = await sys.prepare(call);
    p.authorize?.('plan'); // as a person's yes: these are throw-away machines
    return p.run(signal);
  };
  const windows = async () => (await sys.running(AbortSignal.timeout(20_000))).windows;
  const first = (e: unknown) => String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 200);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const list = readFileSync(LIST, 'utf8').split('\n').map((l) => l.split('|')[0].trim()).filter(Boolean).filter((_, i) => i % LANES === LANE - 1);
  const rows: Row[] = [];
  for (const name of list) {
    const row: Row = { name, failed: [] };
    const step = async <T>(what: string, run: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await run();
      } catch (e) {
        row.failed.push(`${what}: ${first(e)}`);
        return undefined;
      }
    };
    const before = new Set((await windows().catch(() => [])).map((w) => w.id));
    const t = performance.now();
    row.opened = (await step('open', () => act({ tool: 'system_open', app: name })))?.split('\n')[0].slice(0, 160);
    let mine: Awaited<ReturnType<typeof windows>> = [];
    if (row.opened !== undefined) {
      for (const end = Date.now() + 30_000; Date.now() < end && !mine.length; await sleep(250)) mine = (await windows().catch(() => [])).filter((w) => !before.has(w.id));
      row.openMs = Math.round(performance.now() - t);
      // It came up in a window that was there before (one opened when it was installed, a folder already open).
      const said = /its window is up \(“(.+?)”\)/.exec(row.opened)?.[1];
      if (!mine.length && said) mine = (await windows().catch(() => [])).filter((w) => w.title === said);
      if (!mine.length) row.failed.push('open: no window within 30 s');
    }
    if (mine.length) {
      const pid = mine[0].pid;
      const app = mine[0].app;
      const r0 = performance.now();
      const outline = (await step('read', () => act({ tool: 'system_ui_read', app, menus: true }))) ?? '';
      row.readMs = Math.round(performance.now() - r0);
      const ls = outline.split('\n');
      row.nodes = ls.filter((l) => /^\s*#/.test(l)).length;
      const pressable = ls.map((l) => PRESSED.exec(l)).filter((m) => !!m);
      row.usable = pressable.length;
      row.named = pressable.filter((m) => m[3].trim()).length;
      if (pressable.length < 4) {
        row.saw = ls.filter((l) => /^\s*#/.test(l)).map((l) => l.trim()).join(' | ').slice(0, 1200);
        await sleep(8000);
        row.later = ((await step('read later', () => act({ tool: 'system_ui_read', app, menus: true }))) ?? '').split('\n').filter((l) => PRESSED.test(l)).length;
      }
      if (!row.usable) row.failed.push(`read: ${row.nodes} controls, none to press`);
      // A menu: opened, and something new is there.
      const menu = pressable.find((m) => /menu/.test(m[2]) && /^(help|view|edit|file|tools)$/i.test(m[3])) ?? pressable.find((m) => /button/.test(m[2]) && /\b(menu|options|more|settings|preferences)\b/i.test(m[3]));
      if (menu) {
        row.menu = `${menu[3]}: ${(await step('menu', () => act({ tool: 'system_ui_act', app, id: menu[1], action: 'press', effect: 'read_only' })))?.split('\n')[0].slice(0, 120) ?? 'failed'}`;
        await step('escape', () => act({ tool: 'system_ui_keys', app, keys: 'escape', effect: 'read_only' }));
      }
      const box = ls.map((l) => WRITTEN.exec(l)).find((m) => !!m && m[2] !== 'text');
      if (box) {
        // A box that takes no value is typed into, as its refusal tells the agent to.
        await step('type', async () => {
          try {
            return await act({ tool: 'system_ui_act', app, id: box[1], action: 'set_value', value: SAID, effect: 'reversible' });
          } catch {
            await act({ tool: 'system_ui_act', app, id: box[1], action: 'focus', effect: 'read_only' });
            return act({ tool: 'system_ui_type', app, text: SAID, effect: 'reversible' });
          }
        });
        const again = await step('read again', () => act({ tool: 'system_ui_read', app }));
        row.typed = again?.includes(SAID) ? 'read back' : 'not read back';
      }
      try {
        row.closed = (await act({ tool: 'system_ui_keys', app, keys: process.platform === 'darwin' ? 'cmd+q' : 'alt+f4', effect: 'reversible' }, 15_000)).split('\n')[0].slice(0, 80);
      } catch (e) {
        row.closed = `refused: ${first(e)}`;
      }
      try {
        process.kill(pid);
        await sleep(300);
        process.kill(pid, 'SIGKILL');
      } catch {
        // Gone already.
      }
    }
    // Anything else it opened (a tip of the day, a helper) goes with it.
    for (const w of (await windows().catch(() => [])).filter((x) => !before.has(x.id))) {
      try {
        process.kill(w.pid, 'SIGKILL');
      } catch {
        // Gone already.
      }
    }
    rows.push(row);
    appendFileSync(path.join(OUT, `sweep-${LANE}.jsonl`), JSON.stringify(row) + '\n');
  }
  expect(rows.length).toBe(list.length);
}, 7_200_000);
