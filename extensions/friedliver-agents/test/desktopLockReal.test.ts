// The desktop lock on a real desktop (docs/WORKFORCE.md): two named agents type into two apps' windows at the same
// time, through the real host code (BridgeRequests with the DesktopLock, SystemControl, the Mac helper or Windows'
// UI Automation). Each types its sentence into its own text box in three steps (focus and type, one step each), both at once; the lock makes
// their screen steps take turns, so each window ends with exactly its own sentence, nothing of the other's in it.
// Gated like the other real-machine checks (FRIEDLIVER_SYSTEM_SMOKE): TextEdit and Script Editor (a new, empty document)
// on a Mac, Notepad and Character Map on Windows. Only files in a fresh temp folder are touched; the apps are closed after.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { DesktopLock } from '../src/host/desktopLock';
import { SystemControl } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type ChatView } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_SYSTEM_SMOKE && (MAC || WIN);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const never = new AbortController().signal;

interface Node {
  id: string;
  role: string;
  name: string;
  value?: string;
}
/** `#0.3 text area "Body" = "milk"`, one a line: what an agent reads. */
function outline(text: string): Node[] {
  const out: Node[] = [];
  for (const raw of text.split('\n')) {
    const m = /^\s*#(\d+(?:\.\d+)*) ([a-z][a-z ]*?)(?: "((?:[^"\\]|\\.)*)")?(?: = "((?:[^"\\]|\\.)*)")?(?: \((?:disabled|focused|more inside)\))*$/.exec(raw);
    if (m) out.push({ id: m[1], role: m[2], name: m[3] ?? '', ...(m[4] !== undefined ? { value: m[4] } : {}) });
  }
  return out;
}

describe.runIf(ON)(`two agents typing at once on a real ${MAC ? 'Mac' : 'Windows'} desktop`, () => {
  let dir = '';
  let sys: SystemControl;
  let blocked = '';
  const lock = new DesktopLock();
  const close = MAC ? ['TextEdit', 'Script Editor'] : ['notepad', 'charmap'];

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-lock-')));
    let uiHelper: string | undefined;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 600_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
      if (execFileSync(uiHelper, ['read', String(process.pid), '-', '0', '1', '1'], { encoding: 'utf8' }).includes('"trusted":false')) {
        blocked = 'macOS has not granted Accessibility to this process: the two-window check was NOT run.';
        console.warn(`::warning::${blocked}`);
        if (process.env.FRIEDLIVER_REQUIRE_AX) throw new Error(blocked);
      }
    }
    // Foreground ("pause" mode): every act in an app brings it forward, so focusing and typing all need the screen.
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}), whileIWork: () => 'pause' });
  }, 900_000);

  afterAll(async () => {
    for (const n of close) {
      try {
        if (MAC) execFileSync('/usr/bin/pkill', ['-x', n], { stdio: 'ignore' });
        else execFileSync('taskkill.exe', ['/F', '/IM', `${n}.exe`], { stdio: 'ignore' });
      } catch {
        // Not running.
      }
    }
    await sys?.dispose();
  });

  it('both texts arrive whole, each in its own window', async (ctx) => {
    if (blocked) ctx.skip();
    const chat = (id: string, crew: string): ChatView => ({ id, agent: 'claude', label: 'Claude', title: crew, cwd: dir, createdAt: 0, busy: true, changedFiles: 0, items: [{ kind: 'user', text: 'type the sentence', images: [] }], depth: 0, files: [], lastActivity: 0, turns: 0, crew });
    let state: AppState = [chat('pilot', 'Pilot'), chat('forge', 'Forge')].reduce((s, c) => reduce(s, { t: 'created', chat: c }), EMPTY_STATE);
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    const waits: string[] = [];
    const held: string[] = [];
    let n = 0;
    lock.onChange((s) => s.holder && held.at(-1) !== s.holder.name && held.push(s.holder.name));
    const host: ToolHost = {
      get state() {
        return state;
      },
      policy: () => 'ask',
      dispatch: (a) => void (state = reduce(state, a)),
      id: (p) => `${p}-${++n}`,
      notify: () => {},
      consultation: () => undefined,
      consult: async () => '',
      message: () => {},
      cancel: async () => {},
      screenWait: (chatId, text) => text && waits.push(`${chatId}: ${text}`),
      system: {
        settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }),
        desktop: lock,
        paused: () => sys.paused(),
        resume: () => sys.resume(),
        prepare: (call) => sys.prepare(call),
        audit: () => {},
        done: () => {},
      },
    };
    const requests = new BridgeRequests(host);
    // The person allows each card as it comes.
    const allow = setInterval(() => {
      for (const c of state.chats) for (const i of c.items) if (i.kind === 'bridge' && i.state === 'awaiting') requests.answer(i.requestId, 'allow');
    }, 20);
    const call = (chatId: string, c: SystemCall) => requests.call(chatId, c, never);

    const apps = JSON.parse(await (await sys.prepare({ tool: 'system_apps' })).run(never)) as { installed: string[] };
    console.log(`Installed, as listed: ${apps.installed.filter((x) => /notepad|character map/i.test(x)).join(', ')}`);
    /** One agent: opens its app, finds its text box, focuses it, then types its sentence in three steps. */
    const agent = async (chatId: string, open: SystemCall, app: string, isBox: (n: Node) => boolean, parts: string[], newDoc?: string) => {
      await call(chatId, open);
      let box: Node | undefined;
      let last = '';
      for (let i = 0; i < 30 && !box; i++) {
        last = await call(chatId, { tool: 'system_ui_read', app }).catch((e: unknown) => String(e));
        box = outline(last).find(isBox);
        // An app that starts on its Open panel: a new document, as a person would make one.
        if (!box && newDoc && i === 3) await call(chatId, { tool: 'system_ui_keys', app, keys: newDoc });
        if (!box) await sleep(1000);
      }
      if (!box) throw new Error(`${chatId}: no text box in ${app}. Last read:\n${last.slice(0, 3000)}`);
      // Each part as one step that puts the cursor in its own box and types, as an agent sharing the screen does: between
      // its steps the other agent's app is in front, and an app given the front back may put its focus elsewhere (Character
      // Map on its grid). A lone typing step whose field moved is refused, nothing typed (systemPointer.test.ts).
      // (On the Mac each app keeps its own focus, and Script Editor's script is asked for step by step: a plan may not hold it.)
      try {
        if (MAC) {
          await call(chatId, { tool: 'system_ui_act', app, id: box.id, action: 'focus' });
          for (const p of parts) await call(chatId, { tool: 'system_ui_type', app, text: p });
        } else
          for (const p of parts) {
            const done = await call(chatId, { tool: 'system_ui_plan', app, steps: [{ do: 'focus', id: box.id }, { do: 'type', text: p }] });
            // As a model does: the next step takes its id from the window the last one showed (Character Map's tooltip can
            // come and go between steps, moving every id after it).
            box = outline(done).find(isBox) ?? box;
          }
      } catch (e) {
        // Which agent's step failed, on which control, and what the app looked like: the error alone does not say.
        const now = await call(chatId, { tool: 'system_ui_read', app }).catch((x: unknown) => String(x));
        console.log(`${chatId}: a step on ${JSON.stringify(box)} in ${app} failed: ${String(e)}\nWho held the screen: ${held.join(' → ')}\nThe app now:\n${now.slice(0, 3000)}`);
        throw e;
      }
      return { app, isBox };
    };
    const valueOf = async (chatId: string, app: string, isBox: (n: Node) => boolean) => outline(await call(chatId, { tool: 'system_ui_read', app })).find(isBox)?.value ?? '';

    const pilotParts = ['Pilot types ', 'this line ', 'in three steps.'];
    const forgeParts = ['Forge writes ', 'another line ', 'at the same time.'];
    let pilot: Promise<{ app: string; isBox: (n: Node) => boolean }>;
    let forge: Promise<{ app: string; isBox: (n: Node) => boolean }>;
    if (MAC) {
      const a = path.join(dir, 'pilot.txt');
      writeFileSync(a, '');
      const area = (n: Node) => n.role === 'text area';
      pilot = agent('pilot', { tool: 'system_open', path: a }, 'TextEdit', area, pilotParts);
      // FriedLiver opens no script files (they could run code): Script Editor is opened as an app, with a new document.
      forge = agent('forge', { tool: 'system_open', app: 'Script Editor' }, 'Script Editor', area, forgeParts, 'cmd+n');
    } else {
      const a = path.join(dir, 'pilot.txt');
      writeFileSync(a, '');
      const charmap = apps.installed.find((x) => /^character map$/i.test(x));
      expect(charmap, apps.installed.join(', ')).toBeDefined();
      pilot = agent('pilot', { tool: 'system_open', path: a }, 'notepad', (n) => n.role === 'text area' || (n.role === 'text field' && /text editor/i.test(n.name)), pilotParts);
      forge = agent('forge', { tool: 'system_open', app: charmap! }, 'charmap', (n) => n.role === 'text field' && /^Characters to copy/i.test(n.name), forgeParts);
    }
    try {
      const [p, f] = await Promise.all([pilot, forge]);
      const pv = await valueOf('pilot', p.app, p.isBox);
      const fv = await valueOf('forge', f.app, f.isBox);
      console.log(`Pilot's window: ${JSON.stringify(pv)}\nForge's window: ${JSON.stringify(fv)}\nWho held the screen, in turn: ${held.join(' → ')}\nWaits shown: ${waits.length}`);
      expect(pv).toBe(pilotParts.join(''));
      expect(fv).toBe(forgeParts.join(''));
      // They did run at once: the screen changed hands, and one waited for the other at least once.
      expect(new Set(held).size).toBe(2);
      expect(held.length).toBeGreaterThan(2);
      expect(waits.length).toBeGreaterThan(0);
      expect(waits.every((w) => /^(pilot: Waiting for the screen \(Forge is using it\)|forge: Waiting for the screen \(Pilot is using it\))$/.test(w))).toBe(true);
    } finally {
      clearInterval(allow);
    }
  }, 300_000);
});
