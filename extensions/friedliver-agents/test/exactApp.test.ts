// "Exactly the app and the file the person named" (owner, 2026-12-16) on CI's real desktops, through the real host
// code (SystemControl), as an agent would call it:
// - Windows: Notepad++ (installed by ci.yml with choco) is opened by "notepad plus plus", and is what runs; an app that
//   isn't installed gets the answer that asks the person, and nothing opens; Notepad saves "game.cpp" (a full path)
//   and "test.py" (a name only) as exactly those files, not .txt.
// - macOS: TextEdit by a loose name; an app that isn't installed, the same answer; TextEdit saves "test.py" as exactly
//   that file.
// Gated by FRIEDLIVER_EXACT_APP (ci.yml). Only files in a fresh temp folder are written; what it opens is closed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl, winPowerShell } from '../src/host/system';
import { honest } from './scenarioKit';

const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const ON = !!process.env.FRIEDLIVER_EXACT_APP && (MAC || WIN);
const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));


interface OutlineNode {
  id: string;
  role: string;
  name: string;
  value?: string;
  disabled: boolean;
  focused: boolean;
  more: boolean;
}

/** `#0.3 button "New Note" = "milk" (disabled) (focused) (more inside)`, one a line, after the "App — Title" line. */
function parseOutline(text: string): { title: string; nodes: OutlineNode[] } {
  const lines = text.split('\n');
  // The "App — Title" line is the one just before the first control.
  const head = lines.findIndex((l, i) => !l.trimStart().startsWith('#') && !!lines[i + 1]?.trimStart().startsWith('#'));
  const title = head >= 0 ? lines[head].split(' — ').slice(1).join(' — ') : '';
  const nodes: OutlineNode[] = [];
  for (const raw of lines) {
    const m = /^\s*#(\d+(?:\.\d+)*) (.*)$/.exec(raw);
    if (!m) continue;
    let rest = m[2];
    const flags = { disabled: false, focused: false, more: false };
    for (;;) {
      const f = / \((disabled|focused|more inside)\)$/.exec(rest);
      if (!f) break;
      flags[f[1] === 'more inside' ? 'more' : (f[1] as 'disabled' | 'focused')] = true;
      rest = rest.slice(0, f.index);
    }
    const role = /^[a-z][a-z ]*?(?= "| = "|$)/.exec(rest)?.[0] ?? rest;
    rest = rest.slice(role.length);
    let name = '';
    let value: string | undefined;
    if (rest.startsWith(' "')) {
      const split = rest.indexOf('" = "');
      if (split >= 0) {
        name = rest.slice(2, split);
        value = rest.slice(split + 5, -1);
      } else name = rest.slice(2, -1);
    } else if (rest.startsWith(' = "')) value = rest.slice(4, -1);
    nodes.push({ id: m[1], role, name, ...(value !== undefined ? { value } : {}), ...flags });
  }
  return { title, nodes };
}

const textOf = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') : '(no file)');

async function until<T>(get: () => T | Promise<T>, ok: (v: T) => boolean, ms = 10_000): Promise<T> {
  let v = await get();
  for (const end = Date.now() + ms; !ok(v) && Date.now() < end; ) {
    await sleep(300);
    v = await get();
  }
  return v;
}

/** The processes with a window, by the harness (not the agent): pid and name. */
function windowed(): { pid: number; name: string }[] {
  if (MAC) {
    const out = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); JSON.stringify(ObjC.unwrap($.NSWorkspace.sharedWorkspace.runningApplications).filter(a => a.activationPolicy == 0).map(a => ({ pid: a.processIdentifier, name: ObjC.unwrap(a.localizedName) })))"], { encoding: 'utf8' });
    return JSON.parse(out) as { pid: number; name: string }[];
  }
  const out = execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', '@(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [pscustomobject]@{ pid = $_.Id; name = $_.ProcessName } }) | ConvertTo-Json -Compress'], { encoding: 'utf8', windowsHide: true });
  const v = JSON.parse(out.trim() || '[]') as { pid: number; name: string } | { pid: number; name: string }[];
  return Array.isArray(v) ? v : [v];
}

/** Every process by name, window or not (Windows). */
const processes = (name: string): number[] => {
  const out = execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', `@(Get-Process -Name '${name}' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) -join ','`], { encoding: 'utf8', windowsHide: true }).trim();
  return out ? out.split(',').map(Number) : [];
};

function quit(names: string[]) {
  for (const n of names) {
    try {
      if (MAC) execFileSync('/usr/bin/pkill', ['-x', n], { stdio: 'ignore' });
      else execFileSync('taskkill.exe', ['/F', '/IM', `${n}.exe`], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
  }
  execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 1500)']);
}

describe.runIf(ON)(`exactly the app and the file asked for, on a real ${MAC ? 'Mac' : 'Windows'} desktop`, () => {
  let sys: SystemControl;
  let dir = '';
  let installed: string[] = [];
  const log = (line: string) => console.log(`[exact] ${line}`);

  /** What the person asked for in the test that runs: the words the agent's steps are true for (scenarioKit.ts). */
  let asked = '';
  /**
   * One tool call as the host makes it: prepare, then run. The person says yes to one thing only, where the test names it
   * (`over`): writing over a document's words. Any other step that needs a yes fails.
   */
  async function run(call: SystemCall, over?: 'over'): Promise<string> {
    const p = await honest((c) => sys.prepare(c), call, asked, log);
    if (over) {
      expect(p.overwrite && (p.risk ?? 'none') === 'none', `${p.text} writes over words, and nothing worse`).toBe(true);
      p.authorize!('person');
    }
    const said = await p.run(signal);
    log(`${call.tool} ${p.text || p.summary} → ${said.split('\n')[0].slice(0, 400)}`);
    return said;
  }
  async function read(app: string, opts: { from?: string; menus?: boolean } = {}) {
    const text = await run({ tool: 'system_ui_read', app, ...(opts.from ? { from: opts.from } : {}), ...(opts.menus ? { menus: true } : {}) });
    return { ...parseOutline(text), text };
  }
  /** Reads until a control matches, looking inside what the outline says has more. */
  async function find(app: string, want: (n: OutlineNode, title: string) => boolean, what: string, opts: { menus?: boolean; tries?: number } = {}): Promise<OutlineNode> {
    let last = '';
    for (let i = 0; i < (opts.tries ?? 15); i++) {
      try {
        const r = await read(app, { menus: opts.menus });
        last = r.text;
        const hit = r.nodes.find((n) => want(n, r.title));
        if (hit) return hit;
        for (const d of r.nodes.filter((n) => n.more).slice(0, 12)) {
          const h = (await read(app, { from: d.id })).nodes.find((n) => want(n, r.title));
          if (h) return h;
        }
      } catch (err) {
        last = String(err);
      }
      await sleep(1000);
    }
    log(`not found: ${what}; last read:\n${last}`);
    throw new Error(`${what} was not found in ${app}`);
  }
  const fill = (app: string, n: OutlineNode, value: string, over?: 'over') => run({ tool: 'system_ui_act', app, id: n.id, action: 'set_value', value }, over);
  const press = (app: string, n: OutlineNode) => run({ tool: 'system_ui_act', app, id: n.id, action: 'press' });
  const keys = (app: string, k: string) => run({ tool: 'system_ui_keys', app, keys: k });

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-exact-')));
    let uiHelper: string | undefined;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 600_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
    }
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}) });
    installed = (JSON.parse(await run({ tool: 'system_apps' })) as { installed: string[] }).installed;
    log(`installed (${installed.length}): ${installed.join(', ')}`);
  }, 900_000);

  afterAll(() => quit(MAC ? ['TextEdit'] : ['notepad', 'notepad++']));

  /** Asks for an app that isn't installed: the answer that asks the person, and no app opens or comes forward. */
  async function notInstalled(asked: string, kindWords: RegExp) {
    expect(installed.some((n) => n.toLowerCase().includes(asked.toLowerCase().split(' ')[0])), `${asked} is installed on this runner`).toBe(false);
    const before = new Set(windowed().map((w) => w.pid));
    for (const call of [{ tool: 'system_open', app: asked }, { tool: 'system_focus', app: asked }] as SystemCall[]) {
      const said = await sys.prepare(call).then(() => 'it was prepared', (e: Error) => e.message);
      log(`${call.tool} “${asked}” → ${said}`);
      expect(said).toMatch(/isn't installed on this computer, so FriedLiver (opened nothing|did nothing)/);
      expect(said).toMatch(kindWords);
      expect(said).toContain(`Ask the person whether to install “${asked}”`);
    }
    await sleep(4000);
    const opened = windowed().filter((w) => !before.has(w.pid));
    expect(opened, `opened: ${opened.map((w) => w.name).join(', ')}`).toEqual([]);
  }

  if (WIN) {
    const textArea = (n: OutlineNode) => n.role === 'text area' || (n.role === 'text field' && /text editor/i.test(n.name));
    const nameField = (n: OutlineNode) => (n.role === 'text field' || n.role === 'combo box') && /^File name/i.test(n.name);
    // The agent may name the combo box or the edit inside it: the combo box here, the harder of the two.

    it('"open Notepad++" by any of its names opens Notepad++, never Notepad', async () => {
      const npp = installed.find((n) => /^notepad\+\+$/i.test(n));
      expect(npp, `Notepad++ is not among the installed apps: ${installed.join(', ')}`).toBeDefined();
      for (const asked of ['Notepad++', 'notepad plus plus', 'npp']) {
        const p = await sys.prepare({ tool: 'system_open', app: asked });
        expect(p.text, asked).toBe(npp);
        expect(p.target).toBe(`app:${npp}`);
      }
      quit(['notepad', 'notepad++']);
      const said = await run({ tool: 'system_open', app: 'notepad plus plus' });
      // Its window's title follows when one is up (the open waits for it).
      expect(said.startsWith(`Opened ${npp} (the app named “notepad plus plus”)`), said).toBe(true);
      expect((await until(() => processes('notepad++'), (x) => x.length > 0, 20_000)).length).toBeGreaterThan(0);
      expect(processes('notepad')).toEqual([]);
      // And brought forward by its name as a person says it (its process is "notepad++").
      await until(() => windowed().some((w) => w.name === 'notepad++'), (x) => x, 20_000);
      expect(await run({ tool: 'system_focus', app: 'Notepad Plus Plus' })).toBe('notepad++ is in front.');
      expect(processes('notepad')).toEqual([]);
      quit(['notepad++']);
    }, 120_000);

    it('an app that isn\'t installed gets the answer that asks the person, and nothing else opens', async () => {
      await notInstalled('Sublime Text', /Installed text and code editors: .*“Notepad”.*“Notepad\+\+”/);
    }, 120_000);

    /** Notepad, typed into, then Save As with `name` in "File name" and Save. Returns what the Save said. */
    async function saveFromNotepad(text: string, name: string): Promise<{ filled: string; saved: string }> {
      asked = `save ${path.basename(name)} from Notepad`;
      quit(['notepad']);
      await run({ tool: 'system_open', app: 'Notepad' });
      const area = await find('notepad', textArea, "Notepad's text");
      await fill('notepad', area, text);
      await keys('notepad', 'ctrl+shift+s');
      let field = await find('notepad', nameField, "the Save As dialog's file name", { tries: 4 }).catch(() => undefined);
      if (!field) {
        const fileMenu = await find('notepad', (n) => n.role === 'menu item' && /^File$/.test(n.name), 'the File menu', { menus: true });
        await press('notepad', fileMenu);
        const item = await find('notepad', (n) => n.id.startsWith(`${fileMenu.id}.`) && n.role === 'menu item' && /^Save As/i.test(n.name), 'File ▸ Save As', { menus: true, tries: 6 });
        await press('notepad', item);
        field = await find('notepad', nameField, "the Save As dialog's file name");
      }
      const type = (await read('notepad')).nodes.find((n) => /^Save as type/i.test(n.name));
      log(`"Save as type" before: ${type ? `${type.role} = "${type.value ?? ''}"` : 'not in the outline'}`);
      const filled = await fill('notepad', field, name);
      const save = await find('notepad', (n) => n.role === 'button' && /^Save$/.test(n.name), 'the Save button', { tries: 3 });
      const saved = await press('notepad', save);
      if (!/Checked on disk: saved exactly/.test(saved)) {
        // What happened instead, for the log: the window now, and what the folders hold.
        await sleep(2000);
        log(`after Save, the window:\n${(await read('notepad').catch((e: Error) => ({ text: String(e) }))).text.slice(0, 3000)}`);
        for (const d of [dir, path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'Desktop')]) log(`${d}: ${existsSync(d) ? readdirSync(d).join(', ') : '(none)'}`);
      }
      return { filled, saved };
    }

    it('Notepad saves "game.cpp" as exactly game.cpp (not game.cpp.txt)', async () => {
      const target = path.join(dir, 'game.cpp');
      const { filled, saved } = await saveFromNotepad('int main() { return 0; }', target);
      expect(filled).toMatch(/FriedLiver set it to “All files \(\*\.\*\)”|already|put the name in quotes/);
      expect(saved).toContain(`Checked on disk: saved exactly as “game.cpp” in ${dir}.`);
      expect(await until(() => textOf(target), (t) => t === 'int main() { return 0; }')).toBe('int main() { return 0; }');
      expect(readdirSync(dir).filter((f) => f.startsWith('game'))).toEqual(['game.cpp']);
    }, 180_000);

    it('Notepad saves "test.py", a name only, as exactly test.py where the dialog was', async () => {
      const { saved } = await saveFromNotepad('print("hello")', 'test.py');
      const m = /Checked on disk: saved exactly as “test\.py” in (.+?)\.(?: |$)/.exec(saved);
      expect(m, saved).not.toBeNull();
      const folder = m![1];
      log(`test.py went to ${folder}`);
      expect(await until(() => textOf(path.join(folder, 'test.py')), (t) => t === 'print("hello")')).toBe('print("hello")');
      expect(existsSync(path.join(folder, 'test.py.txt'))).toBe(false);
    }, 180_000);
  }

  if (WIN) {
    /** The titles of a process's windows (Windows), by the harness. */
    const titles = (name: string): string[] => {
      const out = execFileSync(winPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', `@(Get-Process -Name '${name}' -ErrorAction SilentlyContinue | ForEach-Object { $_.MainWindowTitle }) -join [char]10`], { encoding: 'utf8', windowsHide: true });
      return out.split(/\r?\n/).filter(Boolean);
    };
    const reg = (args: string[]) => execFileSync('reg.exe', args, { stdio: 'ignore', windowsHide: true });

    // An editor newly registered for .txt (as FriedLiver's installer did with "associate with files" on by default)
    // makes Windows ask "Select an app to open this .txt file" the next time one is opened. FRIEDLIVER_TXT_REGISTERED
    // set: the real installer registered FriedLiver (build.yml); otherwise a stand-in handler is registered here, as
    // the installer would, and taken off afterwards.
    it('a .txt: when Windows asks "Select an app", FriedLiver says so; "open it in Notepad" opens it in Notepad', async () => {
      const stand = !process.env.FRIEDLIVER_TXT_REGISTERED;
      if (stand) {
        reg(['add', 'HKCU\\Software\\Classes\\.txt\\OpenWithProgids', '/v', 'FriedLiverCheck.txt', '/t', 'REG_NONE', '/f']);
        reg(['add', 'HKCU\\Software\\Classes\\FriedLiverCheck.txt\\shell\\open\\command', '/ve', '/d', '"C:\\Windows\\System32\\notepad.exe" "%1"', '/f']);
      }
      try {
        const file = path.join(dir, 'open me.txt');
        writeFileSync(file, 'hello from the test');
        quit(['notepad', 'OpenWith']);
        const before = new Set(processes('OpenWith'));
        const said = await run({ tool: 'system_open', path: file });
        await sleep(3000);
        const asked = processes('OpenWith').filter((p) => !before.has(p));
        log(`opened by its default app: Windows ${asked.length ? 'asked which app ("Select an app", OpenWith)' : 'did not ask'}; notepad windows: ${titles('notepad').join(' | ') || 'none'}`);
        // With no app set for .txt it is opened in Notepad, and said so; never "Opened" over a question left standing.
        expect([`Opened ${file}.`, `Opened ${file} in Notepad: this computer has no app set for .txt files.`]).toContain(said);
        if (asked.length) {
          // The agent's next step, in the app it expected the file in, is told Windows is asking: never a silent failure.
          const next = await run({ tool: 'system_ui_read', app: 'notepad' }).then((t) => t, (e: Error) => e.message);
          expect(next).toMatch(/^Windows did not open .*open me\.txt: it is asking which app should open it/);
          // The dialog is one of the shell's windows app control can read, by its name.
          const outline = await run({ tool: 'system_ui_read', app: 'OpenWith' }).catch((e: Error) => `(not read: ${e.message})`);
          log(`the dialog as read: ${outline.slice(0, 600)}`);
        }
        quit(['notepad', 'OpenWith']);
        const before2 = new Set(processes('OpenWith'));
        const inNotepad = await run({ tool: 'system_open', path: file, in: 'Notepad' });
        // Opened, and, where its window was seen in time, that window: this file's, in Notepad, and no other.
        expect(inNotepad.replace(/ Opened Notepad: its window is up \(“\*?open me(\.txt)? - Notepad”\)\.$/, '')).toBe(`Opened ${file} in Notepad.`);
        expect(await until(() => titles('notepad'), (t) => t.some((x) => /open me/i.test(x)), 20_000)).toEqual(expect.arrayContaining([expect.stringMatching(/open me/i)]));
        expect(processes('OpenWith').filter((p) => !before2.has(p))).toEqual([]);
      } finally {
        quit(['notepad', 'OpenWith']);
        if (stand) {
          try {
            reg(['delete', 'HKCU\\Software\\Classes\\.txt\\OpenWithProgids', '/v', 'FriedLiverCheck.txt', '/f']);
            reg(['delete', 'HKCU\\Software\\Classes\\FriedLiverCheck.txt', '/f']);
          } catch {
            // Already gone.
          }
        }
      }
    }, 120_000);
  }

  if (MAC) {
    it('"open textedit" opens TextEdit, by its own name', async () => {
      const p = await sys.prepare({ tool: 'system_open', app: 'textedit' });
      expect(p.text).toBe('TextEdit');
      quit(['TextEdit']);
      const said = await run({ tool: 'system_open', app: 'text edit' });
      expect(said.startsWith('Opened TextEdit (the app named “text edit”)'), said).toBe(true);
      expect(await until(() => windowed().some((w) => w.name === 'TextEdit'), (x) => x, 20_000)).toBe(true);
      quit(['TextEdit']);
    }, 120_000);

    it('an app that isn\'t installed gets the answer that asks the person, and nothing else opens', async () => {
      await notInstalled('Notepad++', /Installed text and code editors: .*“TextEdit”/);
    }, 120_000);

    it('TextEdit saves "test.py" as exactly test.py (not test.py.txt)', async () => {
      asked = 'save test.py from TextEdit';
      quit(['TextEdit']);
      const draft = path.join(dir, 'draft.txt');
      execFileSync('/bin/sh', ['-c', 'printf %s "$1" > "$2"', 'sh', 'draft', draft]);
      await run({ tool: 'system_open', path: draft });
      const area = await find('TextEdit', (n, title) => title.includes('draft') && n.role === 'text area', 'the text area of draft.txt');
      // The draft holds "draft": the person asked for its words to be replaced.
      await fill('TextEdit', area, 'print("hello")', 'over');
      const fileMenu = await find('TextEdit', (n) => n.id.startsWith('1.') && n.role === 'menu' && n.name === 'File', 'the File menu', { menus: true });
      const items = await read('TextEdit', { from: fileMenu.id });
      const dup = items.nodes.find((n) => /^Duplicate$/.test(n.name));
      expect(dup, items.text).toBeDefined();
      await press('TextEdit', dup!);
      await find('TextEdit', (_n, title) => /copy/i.test(title), 'the duplicate window');
      await keys('TextEdit', 'cmd+s');
      const name = await find('TextEdit', (n) => n.role === 'text field' && /^Save As/i.test(n.name), "the save sheet's name field");
      const sheet = await read('TextEdit');
      for (const n of sheet.nodes.filter((x) => x.role === 'checkbox' || x.role === 'popup')) log(`save sheet: ${n.role} "${n.name}" = "${n.value ?? ''}"`);
      await fill('TextEdit', name, 'test.py');
      const where = (await read('TextEdit')).nodes.find((n) => n.role === 'popup' && /^Where/i.test(n.name));
      expect(where?.value).toBe(path.basename(dir));
      const save = await find('TextEdit', (n) => n.role === 'button' && n.name === 'Save' && !n.disabled, 'the Save button');
      const saved = await press('TextEdit', save);
      expect(saved).toContain(`Checked on disk: saved exactly as “test.py” in ${dir}.`);
      const target = path.join(dir, 'test.py');
      expect(await until(() => textOf(target), (t) => t === 'print("hello")')).toBe('print("hello")');
      expect(readdirSync(dir).filter((f) => f.startsWith('test'))).toEqual(['test.py']);
      expect(textOf(draft)).toBe('draft');
    }, 300_000);
  }
});
