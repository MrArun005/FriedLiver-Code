// Opening an app, or a file or page in one, hands back its window as a read would where reading it is allowed anyway
// (Prepared.thenRead): the look at the windows and the read that always followed are not needed.
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Exec, type ExecResult } from '../src/host/system';

const signal = new AbortController().signal;
function desktop(o: { reads?: boolean; usual?: (e: Exec) => string } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-open-'));
  for (const [n, name] of [['kate', 'Kate'], ['google-chrome', 'Google Chrome']]) writeFileSync(path.join(dir, `${n}.desktop`), `[Desktop Entry]\nType=Application\nName=${name}\nExec=${n} %U\n`);
  const file = path.join(dir, 'todo.txt');
  writeFileSync(file, 'milk\n');
  let open: { name: string; title: string } | undefined;
  const asked: string[] = [];
  const run = async (e: Exec): Promise<ExecResult> => {
    if (e.file.endsWith('xdg-mime')) return { code: 0, stdout: `${o.usual?.(e) ?? ''}\n`, stderr: '' };
    asked.push(e.args[0]);
    if (e.args[0] === 'launch') open = e.args.some((a) => a.includes('chrome') || a.startsWith('http')) ? { name: 'Google Chrome', title: 'Shop' } : { name: 'Kate', title: 'todo.txt' };
    const say =
      e.args[0] === 'apps' ? { apps: open ? [{ name: open.name, pid: 701, path: '/usr/bin/x' }] : [], windows: open ? [{ id: 10, pid: 701, app: open.name, title: open.title }] : [] }
      : e.args[0] === 'read' ? (o.reads === false ? { error: 'noaccessibility' } : { title: open?.title, window: '10', windows: ['10'], nodes: [{ id: '0', role: 'window', name: open?.title }, { id: '0.1', role: 'button', name: 'Save' }] })
      : { ok: true, ready: true };
    return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...say })}\n`, stderr: '' };
  };
  const sys = new SystemControl({ platform: 'linux', env: { DISPLAY: ':9', PATH: '/usr/bin' }, home: '/nonexistent-home', shotsBase: os.tmpdir(), appDirs: [dir], uiHelper: '/app/bin/friedliver-ui', screenHelper: '/app/bin/friedliver-screen', uiSettleMs: 0, openWaitMs: 3000, run } as ConstructorParameters<typeof SystemControl>[0]);
  return { sys, file, asked };
}

describe('opening hands back the window', () => {
  const cases = (file: string): [SystemCall, string, RegExp][] => [
    [{ tool: 'system_open', app: 'Kate' }, 'app:Kate', /^Opened Kate: its window is up/],
    [{ tool: 'system_open', path: file, in: 'Kate' }, 'app:Kate', /^Opened .*todo\.txt in Kate\. /],
    [{ tool: 'system_open', url: 'http://127.0.0.1:1/', in: 'Google Chrome' }, 'app:Google Chrome', /^Opened http/],
  ];

  // A Linux desktop is made up here, with this computer's own paths: not on Windows, whose paths Linux does not take.
  it.skipIf(process.platform === 'win32')('for an app, a file and a page, each read as its app', async () => {
    for (const i of [0, 1, 2]) {
      const d = desktop();
      const [call, target, said] = cases(d.file)[i];
      const p = await d.sys.prepare(call);
      expect(p.thenRead).toMatchObject({ target });
      const text = await p.thenRead!.run(signal);
      expect(text).toMatch(said);
      expect(text).toMatch(/Its window now \(up to date[\s\S]*#0\.1 button "Save"/);
      expect(d.asked.filter((a) => a === 'launch')).toHaveLength(1);
    }
  });

  it('is only opened where a read is not covered, and still opened when it cannot be read', async () => {
    const plain = desktop();
    const said = await (await plain.sys.prepare({ tool: 'system_open', app: 'Kate' })).run(signal);
    expect(said).toMatch(/^Opened Kate/);
    expect(said).not.toMatch(/Save/);
    const blind = desktop({ reads: false });
    expect(await (await blind.sys.prepare({ tool: 'system_open', app: 'Kate' })).thenRead!.run(signal)).toMatch(/^Opened Kate: its window is up \(“todo\.txt”\)\.$/);
  });

  // xdg-mime says which app that is; everything else is as when it is named.
  it.skipIf(process.platform === 'win32')('for a file and a page with no app named, in the app that opens them', async () => {
    const usual = (e: Exec) => (e.args[1] === 'filetype' ? 'text/plain; charset=utf-8' : e.args[2] === 'text/plain' ? 'kate.desktop' : 'google-chrome.desktop');
    const file = desktop({ usual });
    const p = await file.sys.prepare({ tool: 'system_open', path: file.file });
    expect(p).toMatchObject({ target: `file:${file.file}`, text: file.file, thenRead: { target: 'app:Kate' } });
    expect(await p.thenRead!.run(signal)).toMatch(/^Opened .*todo\.txt\. [\s\S]*Its window now \(up to date[\s\S]*#0\.1 button "Save"/);
    expect(file.asked.filter((a) => a === 'launch')).toHaveLength(1);
    const page = desktop({ usual });
    const q = await page.sys.prepare({ tool: 'system_open', url: 'http://127.0.0.1:1/' });
    expect(q).toMatchObject({ target: 'url:http://127.0.0.1:1', text: 'http://127.0.0.1:1/', thenRead: { target: 'app:Google Chrome', risk: 'browser' } });
    // An address that does something by being opened asks as before, its read too.
    expect(await page.sys.prepare({ tool: 'system_open', url: 'http://127.0.0.1:1/cancel?confirm=yes' })).toMatchObject({ risk: 'caution', once: true, thenRead: { risk: 'caution' } });
  });

  it.skipIf(process.platform === 'win32')('is only opened where the system does not say which app, or it is none that opens files', async () => {
    for (const usual of [() => '', () => 'gone.desktop', () => '../kate.desktop', (e: Exec) => (e.args[1] === 'filetype' ? 'no kind' : 'kate.desktop'), (e: Exec) => (e.args[1] === 'filetype' ? 'inode/directory' : 'kate.desktop')]) {
      const d = desktop({ usual });
      const p = await d.sys.prepare({ tool: 'system_open', path: d.file });
      expect(p.thenRead).toBeUndefined();
      expect(await p.run(signal)).toBe(`Opened ${d.file}.`);
    }
  });
});
