// LibreOffice on Linux, 30 Dec 2026: with one sheet open, OK in another file's import dialog was clicked in the open sheet,
// and a press on A1 landed in the column's head. Both were said to be done.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { type Exec, SystemControl } from '../src/host/system';
import { py, python } from './linuxPy';

const home = mkdtempSync(path.join(os.tmpdir(), 'fl-office-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const apps = path.join(home, 'apps');
mkdirSync(apps);
writeFileSync(path.join(apps, 'calc.desktop'), '[Desktop Entry]\nType=Application\nName=LibreOffice Calc\nExec=calc\n');
const signal = new AbortController().signal;

function desk(windows: { id: number; app: string; title: string }[], front = 0) {
  const asked: Exec[] = [];
  const sys = new SystemControl({
    platform: 'linux', env: { DISPLAY: ':99', PATH: '/usr/bin' }, home, shotsBase: path.join(home, 'store'), appDirs: [apps], uiSettleMs: 0, openWaitMs: 1700, uiHelper: '/ui', appControl: () => 'doit', processStart: () => '1',
    run: async (e) => {
      asked.push(e);
      const w = windows.find((x) => String(x.id) === e.env?.FL_UI_WINDOW) ?? windows[front];
      const answer =
        e.args[0] === 'apps' ? { apps: [...new Set(windows.map((x) => x.app))].map((name) => ({ name, pid: 7, path: '/usr/lib/libreoffice/program/soffice.bin' })), windows: windows.map((x) => ({ ...x, pid: 7 })) }
        : e.args[0] === 'read' ? { trusted: true, title: w.title, window: String(w.id), windows: windows.map((x) => String(x.id)), nodes: [{ id: '0.0', role: 'button', name: 'OK' }] }
        : e.args[0] === 'describe' ? { trusted: true, role: 'button', name: 'OK', secure: false, disabled: false, window: 'aaaaaaaaaaaaaaaa', dialog: '', default: '', windowTitle: w.title, edited: false }
        : { trusted: true, ok: true };
      return { code: 0, stdout: `${JSON.stringify(answer)}\n`, stderr: '' };
    },
  });
  return { sys, asked };
}

const SHEET = { id: 50, app: 'LibreOffice Calc', title: 'stock.ods — LibreOffice Calc' };

describe.skipIf(process.platform === 'win32')('the window LibreOffice is worked in', () => {
  it('stays the import dialog, which is named for no app of its own, while another sheet is open', async () => {
    const { sys, asked } = desk([{ id: 51, app: 'LibreOffice', title: 'Text Import - [budget.csv]' }, SHEET]);
    await (await sys.prepare({ tool: 'system_ui_read', app: 'LibreOffice' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_act', app: 'LibreOffice Calc', id: '0.0', action: 'press', effect: 'reversible' })).run(signal);
    expect(asked.filter((e) => e.args[0] === 'act').map((e) => e.env?.FL_UI_WINDOW)).toEqual(['51']);
  });
  it('is still the named app\'s own where another app\'s was worked in', async () => {
    const { sys, asked } = desk([{ id: 52, app: 'LibreOffice Writer', title: 'letter.odt — LibreOffice Writer' }, SHEET]);
    await (await sys.prepare({ tool: 'system_ui_read', app: 'LibreOffice Writer' })).run(signal);
    await (await sys.prepare({ tool: 'system_ui_act', app: 'LibreOffice Calc', id: '0.0', action: 'press', effect: 'reversible' })).run(signal);
    expect(asked.filter((e) => e.args[0] === 'act').map((e) => e.env?.FL_UI_WINDOW)).toEqual(['50']);
  });
  it('is the file\'s own when a file that is open already is opened again', async () => {
    const file = path.join(home, 'first.ods');
    writeFileSync(file, 'x');
    const { sys, asked } = desk([SHEET, { id: 53, app: 'LibreOffice Calc', title: 'first.ods — LibreOffice Calc' }]);
    const said = await (await sys.prepare({ tool: 'system_open', path: file, in: 'LibreOffice Calc' })).run(signal);
    expect(said).toContain('its window is up (“first.ods — LibreOffice Calc”)');
    expect(asked.some((e) => e.args[0] === 'focus' && e.args[2] === '53')).toBe(true);
  });
});

describe.skipIf(!python)('where a control of LibreOffice is', () => {
  it('counts the title bar for what tells its place in the window, and not for a menu or a dialog', () => {
    const out = py(`
import types
class CT: WINDOW, SCREEN = 1, 0
class At: CoordType = CT
h.Atspi = At
class Part:
    def __init__(self, screen, window): self.at = (screen, window)
    def get_component_iface(self): return self
    def get_extents(self, kind): return types.SimpleNamespace(x=self.at[kind][0], y=self.at[kind][1], width=80, height=16)
cell, ok = Part((37, 158), (37, 158)), Part((892, 747), (599, 621))
plain = h.extents(cell)
h.OFFICE_AT = (0, 19)
print(json.dumps([plain, h.extents(cell), h.extents(ok)]))
`);
    expect(out).toEqual([[37, 158, 80, 16], [37, 177, 80, 16], [892, 747, 80, 16]]);
  });
});
