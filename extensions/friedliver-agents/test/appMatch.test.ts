// "Exactly the app and the file the person named" (owner, 2026-12-16): the loose matching of app names, the answer
// when the app isn't installed, and the Save dialog's file name checked on disk (shared/appMatch.ts, host/system.ts).
// Every program is mocked; the real desktop is exactApp.test.ts.
import { mkdir, mkdtemp, writeFile, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { instructionsFor, TOOLS } from '../src/bridge/mcp';
import { PS, PS_LOADER, SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { DOIT_INSTRUCTIONS } from '../src/shared/appControlMode';
import { appCore, appKind, appWords, askedFile, isSaveNameField, matchApp, nameScore, nearNames, notInstalledAnswer, sameKind, savedInstead, sameProgram, savedNote, severalAnswer, typeFor, typeKeeps } from '../src/shared/appMatch';

const signal = new AbortController().signal;
const apps = (...names: string[]) => names.map((name) => ({ name }));

describe('app names, matched loosely', () => {
  it('reads "++", "+", "#" and punctuation as words', () => {
    expect(appWords('Notepad++')).toBe('notepad plus plus');
    expect(appWords('notepad plus plus')).toBe('notepad plus plus');
    expect(appWords('NOTEPAD++.exe')).toBe('notepad plus plus');
    expect(appWords('Notepad++.lnk')).toBe('notepad plus plus');
    expect(appWords('Paint.NET')).toBe('paint net');
    expect(appWords('C# Dev Kit')).toBe('c sharp dev kit');
    expect(appCore('Microsoft Word 2016')).toBe('word');
    expect(appCore('Google Chrome')).toBe('chrome');
    expect(appCore('Paint 3D')).toBe('paint 3d');
  });

  it('finds Notepad++ by any name a person uses for it', () => {
    const installed = apps('Notepad', 'Notepad++', 'WordPad', 'Paint');
    for (const asked of ['Notepad++', 'notepad++', 'notepad plus plus', 'Notepad Plus Plus', 'NotepadPlusPlus', 'npp', 'NPP', 'notepad++.exe', 'notpad++']) {
      const m = matchApp(asked, installed);
      expect(m, asked).toMatchObject({ kind: 'one', app: { name: 'Notepad++' } });
    }
    // And Notepad by its own name: never Notepad++.
    for (const asked of ['Notepad', 'notepad', 'notepad.exe', 'NOTEPAD']) expect(matchApp(asked, installed), asked).toMatchObject({ kind: 'one', app: { name: 'Notepad' }, exact: true });
  });

  it('never takes a different app for the one named', () => {
    // Only Notepad++ is installed: "Notepad" is another app.
    expect(matchApp('Notepad', apps('Notepad++', 'Notepad2', 'Notepad3'))).toEqual({ kind: 'none' });
    // Only Notepad is installed: "Notepad++" is another app.
    expect(matchApp('Notepad++', apps('Notepad', 'WordPad'))).toEqual({ kind: 'none' });
    expect(matchApp('npp', apps('Notepad'))).toEqual({ kind: 'none' });
    expect(matchApp('Paint', apps('Paint 3D'))).toEqual({ kind: 'none' });
    expect(matchApp('Paint 3D', apps('Paint'))).toEqual({ kind: 'none' });
    expect(matchApp('Sublime Text', apps('Notepad', 'TextEdit', 'Visual Studio Code'))).toEqual({ kind: 'none' });
    expect(matchApp('Chrome', apps('Chromium'))).toEqual({ kind: 'none' });
    expect(matchApp('Firefox', apps('Firefox Developer Edition'))).toEqual({ kind: 'none' });
    expect(matchApp('Word', apps('WordPad'))).toEqual({ kind: 'none' });
    expect(matchApp('Edge', apps('Microsoft Edge Beta'))).toEqual({ kind: 'none' });
    for (const [a, b] of [['Notepad', 'Notepad2'], ['Excel', 'Excalidraw'], ['Teams', 'Steam'], ['Mail', 'Maps']]) expect(nameScore(a, b), `${a} / ${b}`).toBe(0);
  });

  it('knows an app by the name people say when the Start menu lists more', () => {
    // As installed on Windows (app sweep, run 52938154283).
    for (const [asked, listed] of [['Calibre', 'calibre 64bit - E-book management'], ['Google Earth', 'Google Earth Pro'], ['Sourcetree', 'Atlassian Sourcetree'], ['Cura', 'UltiMaker Cura 5.11.0'], ['PDFsam', 'PDFsam Basic'], ['FreeCommander', 'FreeCommander XE'], ['Transmission', 'Transmission Qt Client'], ['XMind', 'XMind 8 Update 9'], ['MuseScore', 'MuseScore Studio 4'], ['Fiddler', 'Fiddler Classic'], ['Visual Studio', 'Visual Studio Community 2026']]) {
      expect(matchApp(asked, apps(listed, 'Notepad', `Uninstall ${asked}`, `${asked} - Help`)), asked).toMatchObject({ kind: 'one', app: { name: listed } });
    }
    // Another channel or another part of it is not it, and two that fit are asked about.
    for (const [asked, listed] of [['Firefox', 'Firefox - Beta'], ['Firefox', 'Firefox Nightly'], ['Calibre', 'calibre - Preferences'], ['Chrome', 'Google Chrome Canary'], ['Visual Studio', 'Visual Studio Code']]) expect(matchApp(asked, apps(listed)), listed).toEqual({ kind: 'none' });
    expect(matchApp('Visual Studio', apps('Visual Studio Community 2026', 'Visual Studio Professional 2022'))).toMatchObject({ kind: 'several' });
    // The plain one is taken before its other edition.
    expect(matchApp('Pixelmator', apps('Pixelmator Pro', 'Pixelmator'))).toMatchObject({ kind: 'one', app: { name: 'Pixelmator' } });
  });

  it('knows makers, versions, short names and Windows process names', () => {
    expect(matchApp('Chrome', apps('Google Chrome', 'Safari'))).toMatchObject({ kind: 'one', app: { name: 'Google Chrome' } });
    expect(matchApp('Google Chrome', apps('chrome', 'msedge'))).toMatchObject({ kind: 'one', app: { name: 'chrome' } });
    expect(matchApp('Microsoft Edge', apps('chrome', 'msedge'))).toMatchObject({ kind: 'one', app: { name: 'msedge' } });
    expect(matchApp('Word', apps('Microsoft Word', 'Microsoft Excel'))).toMatchObject({ kind: 'one', app: { name: 'Microsoft Word' } });
    expect(matchApp('Microsoft Word', apps('WINWORD'))).toMatchObject({ kind: 'one', app: { name: 'WINWORD' } });
    expect(matchApp('vscode', apps('Visual Studio Code', 'Visual Studio 2022'))).toMatchObject({ kind: 'one', app: { name: 'Visual Studio Code' } });
    expect(matchApp('VS Code', apps('Visual Studio Code'))).toMatchObject({ kind: 'one', app: { name: 'Visual Studio Code' } });
    expect(matchApp('Visual Studio Code', apps('Code'))).toMatchObject({ kind: 'one', app: { name: 'Code' } });
    expect(matchApp('notepad plus plus', apps('notepad++', 'notepad'))).toMatchObject({ kind: 'one', app: { name: 'notepad++' } });
    expect(matchApp('Firefox', apps('Mozilla Firefox'))).toMatchObject({ kind: 'one', app: { name: 'Mozilla Firefox' } });
    // Ubuntu's menu entry (CI 51375172001: “Firefox” isn't running. Running now: Firefox Web Browser).
    expect(matchApp('Firefox', apps('Firefox Web Browser'))).toMatchObject({ kind: 'one', app: { name: 'Firefox Web Browser' } });
    expect(matchApp('Photoshop', apps('Adobe Photoshop 2024'))).toMatchObject({ kind: 'one', app: { name: 'Adobe Photoshop 2024' } });
    expect(matchApp('Calculator', apps('CalculatorApp'))).toMatchObject({ kind: 'one', app: { name: 'CalculatorApp' } });
  });

  it('prefers the exact name, and asks when several fit equally', () => {
    expect(matchApp('Code', apps('Code', 'Visual Studio Code'))).toMatchObject({ kind: 'one', app: { name: 'Code' }, exact: true });
    const m = matchApp('Word', apps('Microsoft Word', 'Word'));
    expect(m).toMatchObject({ kind: 'one', app: { name: 'Word' } });
    const two = matchApp('Chrome', apps('Google Chrome', 'chrome'));
    expect(two).toMatchObject({ kind: 'one', app: { name: 'chrome' } });
    const several = matchApp('Teams', apps('Microsoft Teams', 'Teams'.toLowerCase() + ' (work or school)'));
    expect(several.kind).toBe('one');
    const same = matchApp('sp', apps('Sound Player', 'Spotify Player'));
    expect(same).toMatchObject({ kind: 'several' });
    expect(severalAnswer('sp', ['Sound Player', 'Spotify Player'])).toMatch(/could be any of these installed apps: “Sound Player”, “Spotify Player”\. Ask the person which one/);
    // One app listed twice (a shortcut in two Start Menu folders) is one app.
    expect(matchApp('Notepad++', [{ name: 'Notepad++', path: 'a' }, { name: 'Notepad++', path: 'b' }])).toMatchObject({ kind: 'one' });
  });
});

describe('when the app named isn\'t installed', () => {
  it('knows kinds of apps', () => {
    expect(appKind('Sublime Text')).toBe('editor');
    expect(appKind('Notepad++')).toBe('editor');
    expect(appKind('npp')).toBe('editor');
    expect(appKind('Firefox')).toBe('browser');
    expect(appKind('Google Chrome')).toBe('browser');
    expect(appKind('msedge')).toBe('browser');
    expect(appKind('GIMP')).toBe('image');
    expect(appKind('Spotify')).toBe('media');
    expect(appKind('Some Unknown Tool')).toBeUndefined();
  });

  it('lists the installed apps of the same kind and tells the agent to ask the person', () => {
    const installed = ['Notepad', 'WordPad', 'Visual Studio Code', 'Microsoft Edge', 'Google Chrome', 'Paint', 'Calculator'];
    expect(sameKind('Sublime Text', installed)).toEqual({ kind: 'text and code editors', apps: ['Notepad', 'Visual Studio Code', 'WordPad'] });
    const text = notInstalledAnswer('Notepad++', installed);
    expect(text).toMatch(/^No installed app is named “Notepad\+\+”: it isn't installed on this computer, so FriedLiver opened nothing \(it never uses a different app in its place\)\./);
    expect(text).toMatch(/Installed text and code editors: “Notepad”, “Visual Studio Code”, “WordPad”\./);
    expect(text).toMatch(/Ask the person whether to install “Notepad\+\+” or to use one of those instead/);
    expect(text).toMatch(/Do not pick another app yourself/);
    expect(text).toMatch(/Installing an app is always asked for/);
    expect(notInstalledAnswer('Firefox', installed)).toMatch(/Installed web browsers: “Google Chrome”, “Microsoft Edge”\./);
    // A kind FriedLiver doesn't know: no list, still ask.
    const unknown = notInstalledAnswer('Frobnicator Pro', installed);
    expect(unknown).not.toMatch(/Installed /);
    expect(unknown).toMatch(/Ask the person whether to install “Frobnicator Pro”, and do what they say/);
    // Focus says it isn't running too.
    expect(notInstalledAnswer('Notepad++', installed, true)).toMatch(/^“Notepad\+\+” isn't running, and no installed app is named “Notepad\+\+”.*FriedLiver did nothing/);
  });

  it('names near names as different apps', () => {
    expect(nearNames('Notepad++', ['Notepad', 'Paint', 'WordPad'])).toEqual(['Notepad']);
    expect(nearNames('Not Installed', ['-e', 'Spotify'])).toEqual([]);
  });
});

describe('exactly the file name asked for', () => {
  it('takes the file name out of what goes in a Save dialog', () => {
    expect(askedFile('game.cpp')).toEqual({ name: 'game.cpp', ext: 'cpp' });
    expect(askedFile('"test.py"')).toEqual({ name: 'test.py', ext: 'py' });
    expect(askedFile('C:\\Users\\me\\game.cpp')).toEqual({ name: 'game.cpp', ext: 'cpp', dir: 'C:\\Users\\me' });
    expect(askedFile('/Users/me/notes.MD')).toEqual({ name: 'notes.MD', ext: 'md', dir: '/Users/me' });
    expect(askedFile('archive.tar.gz')).toEqual({ name: 'archive.tar.gz', ext: 'gz' });
    for (const no of ['notes', '', '.bashrc', 'a.', 'what?.txt', 'x.toolongextension1']) expect(askedFile(no), no).toBeUndefined();
    expect(isSaveNameField('text field', 'File name:')).toBe(true);
    expect(isSaveNameField('combo box', 'File name:')).toBe(true);
    expect(isSaveNameField('text field', 'Save As:')).toBe(true);
    expect(isSaveNameField('button', 'Save')).toBe(false);
    expect(isSaveNameField('text field', 'Search')).toBe(false);
  });

  it('switches "Save as type" only when it would change the extension, to "All files" first', () => {
    expect(typeKeeps('Text Documents (*.txt)', 'cpp')).toBe(false);
    expect(typeKeeps('Text Documents (*.txt)', 'txt')).toBe(true);
    expect(typeKeeps('All files (*.*)', 'py')).toBe(true);
    expect(typeKeeps('Python (*.py;*.pyw)', 'py')).toBe(true);
    expect(typeFor(['Text Documents (*.txt)', 'All files (*.*)'], 'cpp')).toBe('All files (*.*)');
    expect(typeFor(['Text Documents (*.txt)', 'C++ source (*.cpp;*.cc)'], 'cpp')).toBe('C++ source (*.cpp;*.cc)');
    expect(typeFor(['Text Documents (*.txt)', 'Unicode text (*.txt)'], 'cpp')).toBeUndefined();
  });

  it('finds what the app saved instead, and says it plainly', () => {
    const at = 1_000_000;
    expect(savedInstead('game.cpp', [{ name: 'game.cpp.txt', mtimeMs: at + 5 }], at)).toBe('game.cpp.txt');
    expect(savedInstead('game.cpp', [{ name: 'game.txt', mtimeMs: at + 5 }], at)).toBe('game.txt');
    expect(savedInstead('game.cpp', [{ name: 'game.cpp.txt', mtimeMs: at - 5 }], at)).toBeUndefined();
    expect(savedInstead('game.cpp', [{ name: 'gamer.cpp', mtimeMs: at + 5 }], at)).toBeUndefined();
    expect(savedNote('game.cpp', 'C:\\w', 'game.cpp')).toBe('Checked on disk: saved exactly as “game.cpp” in C:\\w.');
    expect(savedNote('game.cpp', 'C:\\w', 'game.cpp.txt')).toMatch(/the app saved it as “game\.cpp\.txt”, not “game\.cpp” as asked.*Tell the person the real name/);
  });
});

describe('what the agent is told', () => {
  it('to use exactly the app named and the name and extension given, never substituting', () => {
    const text = instructionsFor([{ name: 'system_open' }]);
    expect(text).toMatch(/When the person names an app \("KCalc"\), use exactly that one; when they name a kind .*, pick an installed one of that kind .*Save files with exactly the name and extension they gave; don't substitute another app or extension without asking\./);
    expect(DOIT_INSTRUCTIONS).toMatch(/When the user names an app [^;]*, use exactly that one.*never substitute another app or extension without asking/);
    const open = TOOLS.find((t) => t.name === 'system_open')!;
    expect(JSON.stringify(open.inputSchema)).toMatch(/notepad plus plus.*never a different app/);
  });
});

// ---- The host: system_open, system_focus and Save As, with every program mocked ----

async function appsDir(platform: 'mac' | 'win', names: string[]): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-apps-'));
  for (const name of names) {
    if (platform === 'mac') await mkdir(path.join(dir, `${name}.app`, 'Contents'), { recursive: true });
    else {
      await mkdir(path.join(dir, 'Sub'), { recursive: true });
      await writeFile(path.join(dir, 'Sub', `${name}.lnk`), '');
    }
  }
  return dir;
}

function decodePs(e: Exec): { script: string; data: Record<string, unknown> } {
  const i = e.args.indexOf('-EncodedCommand');
  const command = Buffer.from(e.args[i + 1], 'base64').toString('utf16le');
  if (command !== PS_LOADER) return { script: command, data: JSON.parse(Buffer.from(e.input!, 'base64').toString('utf8')) as Record<string, unknown> };
  const [script, data] = e.input!.split('\n');
  return { script: Buffer.from(script, 'base64').toString('utf8'), data: JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as Record<string, unknown> };
}

function win(appDirs: string[], running: { id: number; name: string; title: string }[], reply: (call: string, data: Record<string, unknown>) => object = () => ({}), home = 'C:\\Users\\me') {
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: 'win32',
    home,
    shotsBase: os.tmpdir(),
    appDirs,
    uiSettleMs: 0,
    env: { SystemRoot: 'C:\\Windows' },
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      const { script, data } = decodePs(e);
      if (script.includes('Get-Process') && !script.includes('[FlUi]::')) return { code: 0, stdout: JSON.stringify(running), stderr: '' };
      const call = /\[FlUi\]::(\w+)\(/.exec(script)?.[1] ?? '';
      return { code: 0, stdout: JSON.stringify({ trusted: true, ...reply(call, data) }) + '\r\n', stderr: '' };
    },
  });
  return { sys, runs, ps: () => runs.map(decodePs) };
}

describe('system_open and system_focus: exactly the app named', () => {
  it('opens Notepad++ by any of its names, and the card names the real app', async () => {
    const dir = await appsDir('win', ['Notepad', 'Notepad++', 'Paint']);
    const { sys, ps } = win([dir], []);
    for (const asked of ['Notepad++', 'notepad plus plus', 'npp']) {
      const p = await sys.prepare({ tool: 'system_open', app: asked });
      expect(p).toMatchObject({ target: 'app:Notepad++', text: 'Notepad++', summary: 'Open Notepad++' });
      const said = await p.run(signal);
      expect(said).toBe(asked === 'Notepad++' ? 'Opened Notepad++.' : `Opened Notepad++ (the app named “${asked}”).`);
      expect(ps().at(-1)!.data.path).toBe(path.join(dir, 'Sub', 'Notepad++.lnk'));
    }
    const p = await sys.prepare({ tool: 'system_open', app: 'notepad' });
    expect(p.target).toBe('app:Notepad');
  });

  it('opens nothing when the app named isn\'t installed, and says what to ask', async () => {
    const dir = await appsDir('win', ['Notepad', 'WordPad', 'Microsoft Edge']);
    const { sys, runs } = win([dir], [{ id: 7, name: 'notepad', title: 'x' }]);
    const before = runs.length;
    const err = await sys.prepare({ tool: 'system_open', app: 'Notepad++' }).then(() => '', (e: Error) => e.message);
    expect(err).toMatch(/^No installed app is named “Notepad\+\+”: it isn't installed on this computer, so FriedLiver opened nothing/);
    expect(err).toMatch(/Installed text and code editors: “Notepad”, “WordPad”\./);
    expect(err).toMatch(/Ask the person whether to install “Notepad\+\+” or to use one of those instead/);
    // Only the process list was asked for: nothing was opened.
    expect(runs.slice(before).map((e) => decodePs(e).script)).toEqual([expect.stringContaining('Get-Process')]);
    // A browser named in `in` the same way.
    await expect(sys.prepare({ tool: 'system_open', url: 'https://example.com', in: 'Firefox' })).rejects.toThrow(/No installed app is named “Firefox”.*Installed web browsers: “Microsoft Edge”/);
  });

  it('focuses the running app by the name the person used, and never another', async () => {
    const dir = await appsDir('win', ['Notepad', 'Notepad++', 'Google Chrome']);
    const running = [{ id: 11, name: 'notepad', title: 'a' }, { id: 12, name: 'notepad++', title: 'b' }, { id: 13, name: 'chrome', title: 'c' }];
    const { sys, ps } = win([dir], running);
    for (const [asked, pid] of [['notepad plus plus', 12], ['npp', 12], ['Notepad', 11], ['Google Chrome', 13]] as const) {
      const p = await sys.prepare({ tool: 'system_focus', app: asked });
      await p.run(signal);
      expect(ps().at(-1)!.data, asked).toEqual({ pid });
    }
    // Installed, not running: start it with system_open.
    const two = win([dir], [{ id: 11, name: 'notepad', title: 'a' }]);
    await expect(two.sys.prepare({ tool: 'system_focus', app: 'Notepad++' })).rejects.toThrow(/^“Notepad\+\+” isn't running\. Start it with system_open \(app “Notepad\+\+”\)\.$/);
    await expect(two.sys.prepare({ tool: 'system_focus', app: 'Sublime Text' })).rejects.toThrow(/^“Sublime Text” isn't running, and no installed app is named “Sublime Text”.*Installed text and code editors: “Notepad”, “Notepad\+\+”/);
  });

  it('on the Mac too', async () => {
    const dir = await appsDir('mac', ['TextEdit', 'Safari']);
    const runs: Exec[] = [];
    const sys = new SystemControl({
      platform: 'darwin',
      home: '/nonexistent-home',
      shotsBase: os.tmpdir(),
      appDirs: [dir],
      run: async (e) => (runs.push(e), { code: 0, stdout: JSON.stringify({ apps: [], windows: [] }), stderr: '' }),
    });
    const p = await sys.prepare({ tool: 'system_open', app: 'textedit' });
    expect(p.target).toBe('app:TextEdit');
    await expect(sys.prepare({ tool: 'system_open', app: 'BBEdit' })).rejects.toThrow(/No installed app is named “BBEdit”.*Installed text and code editors: “TextEdit”/);
  });
});

describe('Save As: exactly the file name asked for', () => {
  const RUNNING = [{ id: 601, name: 'notepad', title: 'Untitled - Notepad' }];
  const field = { role: 'text field', name: 'File name:' };

  it('on Windows, fills a Save dialog\'s name through SaveName and checks the file on disk after Save', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-save-'));
    let saveAs: Record<string, unknown> | undefined;
    const { sys, ps } = win([], RUNNING, (call, data) => {
      if (call === 'Describe') return data.id === '0.1' ? field : { role: 'button', name: 'Save' };
      if (call === 'Act' && data.action === 'savename') {
        saveAs = data;
        return { ok: true, save: true, typeBefore: 'Text Documents (*.txt)', type: 'All files (*.*)', changed: true, quoted: false, folder: dir };
      }
      if (call === 'Act') {
        void writeFile(path.join(dir, 'game.cpp'), 'int main() {}');
        return { ok: true };
      }
      return { title: 'Save As', nodes: [] };
    });
    const fill = await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1', action: 'set_value', value: 'game.cpp' });
    // The card says what the agent asked for, the name exactly.
    expect(fill.text).toBe('Fill text field “File name:” with “game.cpp”');
    const filled = await fill.run(signal);
    expect(saveAs).toMatchObject({ action: 'savename', value: 'game.cpp' });
    expect(ps().find((r) => r.data.action === 'savename')!.script).toBe(PS.uiAct);
    expect(filled).toMatch(/"Save as type" was “Text Documents \(\*\.txt\)”, which would add its own extension: FriedLiver set it to “All files \(\*\.\*\)” so the file is saved as exactly “game\.cpp”\./);
    const save = await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.2', action: 'press' })).run(signal);
    expect(save).toContain(`Checked on disk: saved exactly as “game.cpp” in ${dir}.`);
  });

  it('reports the real name when the app saved another', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-save-'));
    const { sys } = win([], RUNNING, (call, data) => {
      if (call === 'Describe') return data.id === '0.1' ? field : { role: 'button', name: 'Save' };
      if (call === 'Act' && data.action === 'savename') return { ok: true, save: true, type: 'Text Documents (*.txt)', changed: false, quoted: true, folder: dir };
      if (call === 'Keys') {
        void writeFile(path.join(dir, 'test.py.txt'), 'print(1)');
        return { ok: true };
      }
      return {};
    });
    const filled = await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1', action: 'set_value', value: 'test.py' })).run(signal);
    expect(filled).toMatch(/No "Save as type" keeps \.py, so FriedLiver put the name in quotes/);
    const save = await (await sys.prepare({ tool: 'system_ui_keys', app: 'notepad', keys: 'return' })).run(signal);
    expect(save).toMatch(/the app saved it as “test\.py\.txt”, not “test\.py” as asked/);
  });

  it('looks in the folder the agent typed, and leaves other fields and names without an extension alone', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fl-save-'));
    const old = path.join(dir, 'notes.md');
    await writeFile(old, 'old');
    await utimes(old, new Date(0), new Date(0));
    const acts: string[] = [];
    const { sys } = win([], RUNNING, (call, data) => {
      if (call === 'Describe') return data.id === '0.1' ? field : data.id === '0.3' ? { role: 'text field', name: 'Search' } : { role: 'button', name: 'Save' };
      if (call === 'Act') {
        acts.push(String(data.action));
        if (data.action === 'savename') return { ok: true, save: true, type: 'All files (*.*)', changed: false, quoted: false, folder: 'Documents' };
        if (data.action === 'press') void writeFile(old, 'new');
        return { ok: true };
      }
      return {};
    });
    await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.3', action: 'set_value', value: 'game.cpp' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1', action: 'set_value', value: 'notes' })).run(signal);
    expect(acts).toEqual(['set', 'set']);
    const filled = await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.1', action: 'set_value', value: path.join(dir, 'notes.md') })).run(signal);
    expect(filled).not.toMatch(/Save as type/);
    const save = await (await sys.prepare({ tool: 'system_ui_act', app: 'notepad', id: '0.2', action: 'press' })).run(signal);
    expect(save).toContain(`saved exactly as “notes.md” in ${dir}`);
  });
});

describe('a file in exactly the app named, and Windows asking which app', () => {
  it('takes `in` with a path (the app to open it in), never with an app', async () => {
    const { parseCall } = await import('../src/bridge/protocol');
    expect(parseCall('system_open', { path: '/tmp/a.txt', in: 'Notepad' })).toEqual({ tool: 'system_open', path: '/tmp/a.txt', in: 'Notepad' });
    expect(parseCall('system_open', { path: '/tmp/a.txt', in: '' })).toEqual({ tool: 'system_open', path: '/tmp/a.txt' });
    expect(parseCall('system_open', { app: 'Notepad', in: 'Paint' })).toBeNull();
    // One app said twice, as small models do.
    expect(parseCall('system_open', { app: 'Notepad', in: 'Notepad' })).toEqual({ tool: 'system_open', app: 'Notepad' });
    expect(parseCall('system_open', { app: 'Explorer', in: 'Windows Explorer' })).toEqual({ tool: 'system_open', app: 'Explorer' });
  });

  // A Mac path is not a whole path on a Windows host (the file must exist there): Mac and Linux hosts only.
  it.runIf(process.platform !== 'win32')('on the Mac: open -a with the app the person named, then the file', async () => {
    const dir = await appsDir('mac', ['TextEdit', 'Terminal']);
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'fl-open-')), 'notes.txt');
    await writeFile(file, 'x');
    const runs: Exec[] = [];
    const sys = new SystemControl({ platform: 'darwin', home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [dir], run: async (e) => (runs.push(e), { code: 0, stdout: JSON.stringify({ apps: [], windows: [] }), stderr: '' }) });
    const p = await sys.prepare({ tool: 'system_open', path: file, in: 'text edit' });
    expect(p.summary).toBe('Open notes.txt in TextEdit');
    expect(await p.run(signal)).toMatch(/^Opened .*notes\.txt in TextEdit\.$/);
    expect(runs.at(-1)).toEqual({ file: '/usr/bin/open', args: ['-a', path.join(dir, 'TextEdit.app'), expect.stringMatching(/notes\.txt$/)] });
    // Never in a terminal (it would run it), and never in an app that isn't installed.
    await expect(sys.prepare({ tool: 'system_open', path: file, in: 'Terminal' })).rejects.toThrow(/doesn't open files in “Terminal”/);
    await expect(sys.prepare({ tool: 'system_open', path: file, in: 'BBEdit' })).rejects.toThrow(/No installed app is named “BBEdit”.*“TextEdit”/);
  });

  it.runIf(process.platform === 'win32')('on Windows: the file to the app\'s shortcut, and "Select an app" said, not passed off as opened', async () => {
    const dir = await appsDir('win', ['Notepad', 'Notepad++']);
    const file = path.join(await mkdtemp(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-open-')), 'my notes.txt');
    await writeFile(file, 'x');
    const running: { id: number; name: string; title: string }[] = [];
    const { sys, ps } = win([dir], running);
    const p = await sys.prepare({ tool: 'system_open', path: file, in: 'notepad plus plus' });
    expect(p.summary).toBe('Open my notes.txt in Notepad++');
    await p.run(signal);
    expect(ps().at(-1)).toEqual({ script: expect.stringContaining(PS.openFileIn), data: { path: path.join(dir, 'Sub', 'Notepad++.lnk'), file: expect.stringMatching(/my notes\.txt$/) } });
    // A folder is not a file Notepad opens; Git Bash's way of writing the path is the same file.
    await expect(sys.prepare({ tool: 'system_open', path: path.dirname(file), in: 'Notepad' })).rejects.toThrow(/is a folder, and “Notepad” opens files/);
    expect((await sys.prepare({ tool: 'system_open', path: file.replace(/^([A-Za-z]):/, '/$1').replace(/\\/g, '/'), in: 'Notepad' })).summary).toBe('Open my notes.txt in Notepad');
    // By its default app: the call returns at once; when Windows asks instead, the agent's next step there is told.
    expect(await (await sys.prepare({ tool: 'system_open', path: file })).run(signal)).toMatch(/^Opened .*my notes\.txt\.$/);
    running.push({ id: 77, name: 'OpenWith', title: 'Select an app' });
    await expect(sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).rejects.toThrow(/^Windows did not open .*my notes\.txt: it is asking which app should open it .*It is plain text: open it now with system_open `path` and `in` "Notepad"/);
    running.length = 0;
    await expect(sys.prepare({ tool: 'system_ui_read', app: 'notepad' })).rejects.toThrow(/^“notepad” isn't running/);
  });

  it('the Open With dialog is one of the shell\'s windows app control reaches', async () => {
    const { SHELL_APPS } = await import('../src/shared/screenRisk');
    expect(SHELL_APPS.win.openwith).toBe('OpenWith');
  });
});

it('one program under two of its own names is the same; one that only sounds like it is not', () => {
  for (const [a, b] of [['Firefox', 'Firefox Web Browser'], ['Microsoft Edge', 'msedge'], ['Google Chrome', 'chrome'], ['Gimp-2.10', 'GIMP']]) expect(sameProgram(a, b), `${a} / ${b}`).toBe(true);
  for (const [a, b] of [['Firefox', 'Google Chrome'], ['Firefox', 'Firefox Developer Edition'], ['Notepad', 'Notepad++'], ['Mousepad', 'Mousepad Settings'], ['Kate', 'Kate'], ['Gimp-2.10', 'Gimp-3.0'], ['Gimp-2.10', 'Krita']]) expect(sameProgram(a, b), `${a} / ${b}`).toBe(false);
});

it('resolves Firefox ESR with an exact-name preference and no guess between editions', () => {
  expect(matchApp('Firefox', apps('Firefox ESR'))).toMatchObject({ kind: 'one', app: { name: 'Firefox ESR' } });
  expect(matchApp('Firefox', apps('Firefox ESR', 'Firefox'))).toMatchObject({ kind: 'one', app: { name: 'Firefox' } });
  expect(matchApp('Firefox', apps('Firefox ESR', 'Firefox Web Browser')).kind).toBe('several');
  expect(appKind('firefox-esr')).toBe('browser');
  expect(nameScore('Firefox', 'Firefox Password Manager')).toBe(0);
});

it('an installed name with words that only say what the app is, is that app; any other word more is another app', () => {
  for (const [asked, name] of [['QGIS', 'QGIS Desktop'], ['Thunar', 'Thunar File Manager'], ['Emacs', 'Emacs (GUI)'], ['Synaptic', 'Synaptic Package Manager'], ['PCManFM', 'File Manager PCManFM'], ['Octave', 'GNU Octave'], ['Brave', 'Brave Browser'], ['Telegram', 'Telegram Desktop'], ['OBS', 'OBS Studio'], ['Code Blocks', 'Code::Blocks IDE']]) expect(nameScore(asked, name), `${asked} ${name}`).toBeGreaterThan(0);
  for (const [asked, name] of [['Notepad', 'Notepad++'], ['Paint', 'Paint 3D'], ['Visual Studio', 'Visual Studio Code'], ['Windows', 'Windows Media Player'], ['File', 'File Manager'], ['Chrome', 'Chrome Remote Desktop'], ['Guake', 'Guake Preferences'], ['Google', 'Google Desktop'], ['Outlook', 'Outlook (classic)']]) expect(nameScore(asked, name), `${asked} ${name}`).toBe(0);
});

it('"Emacs" is its own window, not its terminal, when both are listed', () => {
  expect(matchApp('Emacs', [{ name: 'Emacs (Client)' }, { name: 'Emacs (GUI)' }, { name: 'Emacs (Terminal)' }])).toMatchObject({ kind: 'one', app: { name: 'Emacs (GUI)' } });
});

it('an app before a part of it listed after a line, and Windows Terminal by the name Start gives it', () => {
  expect(matchApp('IrfanView', apps('IrfanView - Thumbnails', 'IrfanView 64 4.76'))).toMatchObject({ kind: 'one', app: { name: 'IrfanView 64 4.76' } });
  expect(matchApp('IrfanView', apps('IrfanView 32 4.76', 'IrfanView 64 4.76')).kind, 'two whole apps: still asked').toBe('several');
  expect(matchApp('Windows Terminal', apps('Terminal', 'Windows PowerShell'))).toMatchObject({ kind: 'one', app: { name: 'Terminal' } });
  expect(matchApp('Windows Terminal', apps('Windows PowerShell', 'Terminal Preview'))).toEqual({ kind: 'none' });
});
