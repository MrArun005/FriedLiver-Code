// LibreOffice's "Use Text CSV Format": no card where FriedLiver opened that CSV itself, its Save came just before and the file
// was copied first (shared/kept.ts, host/system.ts keepsCsv). Any of it missing, and it asks.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';
import { asksToKeepCsv, csvInTitle, isLibreOffice } from '../src/shared/kept';

const QUESTION = 'This document may contain formatting or content that cannot be saved in the currently selected file format “Text CSV”. Use the default ODF file format to be sure that the document is saved correctly.';
const signal = new AbortController().signal;
const made: string[] = [];
afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

async function desk(o: { exe?: string; question?: string; button?: string; titles?: string[]; lock?: boolean; link?: boolean; file?: string } = {}) {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'keep-csv-')));
  made.push(home);
  const file = path.join(home, o.file ?? 'orders.csv');
  if (o.link) {
    writeFileSync(path.join(home, 'real.csv'), 'a,b\n1,2\n');
    symlinkSync(path.join(home, 'real.csv'), file);
  } else writeFileSync(file, 'a,b\n1,2\n');
  if (o.lock !== false) writeFileSync(path.join(home, `.~lock.${path.basename(file)}#`), 'me');
  const apps = path.join(home, 'apps');
  mkdirSync(apps);
  writeFileSync(path.join(apps, 'calc.desktop'), '[Desktop Entry]\nType=Application\nName=LibreOffice Calc\nExec=calc\n');
  const state = { titles: o.titles ?? ['orders.csv — LibreOffice Calc'], pressed: [] as string[], before: '' };
  const nodes = [{ id: '0.0', role: 'button', name: o.button ?? 'Use Text CSV Format!' }, { id: '0.1', role: 'button', name: 'Close Window' }];
  const sys = new SystemControl({
    platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home, shotsBase: path.join(home, 'store'), appDirs: [apps], uiSettleMs: 0, uiHelper: '/ui', appControl: () => 'doit', processStart: () => '1',
    run: async (e: Exec): Promise<ExecResult> => {
      const [cmd, , id] = e.args;
      const answer = (): object => {
        if (cmd === 'apps') return { apps: [{ name: 'LibreOffice Calc', pid: 7, path: o.exe ?? '/usr/lib/libreoffice/program/soffice.bin' }], windows: state.titles.map((title, i) => ({ id: 50 + i, app: 'LibreOffice Calc', pid: 7, title })) };
        if (cmd === 'read') return { trusted: true, title: state.titles[0], window: '50', windows: ['50'], nodes };
        if (cmd === 'describe') {
          const n = nodes.find((x) => x.id === id) ?? { id: '', role: '', name: '' };
          return { trusted: true, role: n.role, name: n.name, secure: false, disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: n.id === '0.0' ? (o.question ?? QUESTION) : '', default: '', windowTitle: state.titles[0], edited: false };
        }
        if (cmd === 'act') {
          state.pressed.push(id);
          state.before = readdirSync(path.join(home, 'store', 'csv-copies')).map((n) => readFileSync(path.join(home, 'store', 'csv-copies', n), 'utf8')).join('|');
          writeFileSync(file, 'saved');
        }
        return { trusted: true, ok: true };
      };
      return { code: 0, stdout: `${JSON.stringify(answer())}\n`, stderr: '' };
    },
  });
  const app = 'LibreOffice Calc';
  const open = async () => (await sys.prepare({ tool: 'system_open', path: file, in: app })).run(signal);
  const key = async (keys: string) => (await sys.prepare({ tool: 'system_ui_keys', app, keys, effect: 'reversible' })).run(signal);
  const press = (id = '0.0', effect: 'reversible' | 'irreversible' = 'reversible') => sys.prepare({ tool: 'system_ui_act', app, id, action: 'press', effect });
  return { state, open, key, press, file };
}

// A made-up Linux desktop over real files: its paths are Linux's, which a Windows file system has not. The feature is Linux's alone.
const onLinux = it.skipIf(process.platform === 'win32');

onLinux('asks nothing for the CSV it opened and saved, copies it first, and says where', async () => {
  const d = await desk();
  await d.open();
  await d.key('ctrl+s');
  const p = await d.press();
  expect(p.risk).toBe('none');
  const said = await p.run(signal);
  expect(d.state.before).toBe('a,b\n1,2\n');
  expect(said).toMatch(/keeps values only, no formulas or formatting[\s\S]*as it was before is in .*csv-copies/);
  // What the file does not hold is in the window alone: closing it asks, though the title says nothing is unsaved.
  expect((await d.press('0.1')).risk).toBe('caution');
});

onLinux.each([
  ['the agent says it is final', {}, 'irreversible'],
  ['the program is not LibreOffice', { exe: '/home/me/program/soffice' }],
  ['the question says something else too', { question: `${QUESTION} The original will be deleted.` }],
  ['the button says something else', { button: 'Use Text CSV Format and delete' }],
  ['two documents are open', { titles: ['orders.csv — LibreOffice Calc', 'Budget.ods — LibreOffice Calc'] }],
  ['the window is another file’s', { titles: ['other.csv — LibreOffice Calc'] }],
  ['the document is a workbook', { titles: ['orders.ods — LibreOffice Calc'] }],
  ['LibreOffice does not have this very file open', { lock: false }],
] as [string, Parameters<typeof desk>[0], ('irreversible' | undefined)?][])('asks where %s', async (_why, o, effect) => {
  const d = await desk(o);
  await d.open();
  await d.key('ctrl+s');
  expect((await d.press('0.0', effect ?? 'reversible')).risk).toBe('caution');
});

onLinux('asks where FriedLiver did not open it, or something came between Save and the question', async () => {
  const other = await desk();
  await other.key('ctrl+s');
  expect((await other.press()).risk).toBe('caution');
  const as = await desk();
  await as.open();
  await as.key('ctrl+shift+s');
  expect((await as.press()).risk).toBe('caution');
  const later = await desk();
  await later.open();
  await later.key('ctrl+s');
  await later.key('tab');
  expect((await later.press()).risk).toBe('caution');
});

it('knows the program by its file, the question whole, and one document by its title', () => {
  expect(isLibreOffice('/usr/lib/libreoffice/program/soffice.bin')).toBe(true);
  for (const p of ['', undefined, '/tmp/soffice.bin', '/opt/google/chrome/chrome']) expect(isLibreOffice(p)).toBe(false);
  expect(asksToKeepCsv('Use Text CSV Format!', QUESTION)).toBe(true);
  expect(asksToKeepCsv('Use ODF Format!', QUESTION)).toBe(false);
  expect(csvInTitle(['orders.csv — LibreOffice Calc', 'Keep Current Format?'])).toBe('orders.csv');
  expect(csvInTitle(['orders.csv — LibreOffice Writer'])).toBeUndefined();
});
