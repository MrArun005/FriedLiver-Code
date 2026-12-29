// The Linux helper kept running (friedliver-linux.py serve): started as the editor starts it, with files of the editor's
// still open, it must keep its workers and start no
// new Python for a request, let one request at a time use the pointer, keyboard and focus, stop only the request it is
// told to, and never do again what a worker that died may have done.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { python } from './linuxPy';

const HELPER = path.resolve(import.meta.dirname, '../native/linux/friedliver-linux.py');
type Answer = { id: string; ok: boolean; out: string; code: number; err: string; ms?: number; fork?: boolean };

class Served {
  readonly child: ChildProcessWithoutNullStreams;
  private rest = '';
  private readonly got: Answer[] = [];
  private waiters: (() => void)[] = [];
  constructor(env: NodeJS.ProcessEnv = {}, extra: number[] = []) {
    // FL_LINUX_REEXEC: never look for another Python that has AT-SPI. No DISPLAY: every ui request answers "nodisplay".
    this.child = spawn('python3', ['-I', '-B', HELPER, 'serve'], { env: { PATH: process.env.PATH, FL_LINUX_REEXEC: '1', ...env }, stdio: ['pipe', 'pipe', 'pipe', ...extra] }) as unknown as ChildProcessWithoutNullStreams;
    this.child.stdout.on('data', (b: Buffer) => {
      const lines = (this.rest + b.toString()).split('\n');
      this.rest = lines.pop()!;
      for (const l of lines) this.got.push(JSON.parse(Buffer.from(l, 'base64').toString()) as Answer);
      for (const w of this.waiters.splice(0)) w();
    });
  }
  ask(id: string, op: string, data: object): void {
    this.child.stdin.write(`${Buffer.from(JSON.stringify({ id, op, data })).toString('base64')}\n`);
  }
  async answer(id: string): Promise<Answer> {
    for (;;) {
      const hit = this.got.find((a) => a.id === id);
      if (hit) return hit;
      await new Promise<void>((r) => this.waiters.push(r));
    }
  }
}

const children = (pid: number): number[] =>
  readdirSync('/proc')
    .filter((d) => /^\d+$/.test(d))
    .filter((d) => {
      try {
        return readFileSync(`/proc/${d}/stat`, 'utf8').split(') ')[1]!.split(' ')[1] === String(pid);
      } catch {
        return false;
      }
    })
    .map(Number);

/**
 * A desktop of one window, this process's, from stand-ins for xprop, xwininfo and xdotool: each time the focus is moved
 * writes "start" and, 0.25 s later, "end".
 */
function desktop(): { env: NodeJS.ProcessEnv; log: () => string[] } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-desk-'));
  const log = path.join(dir, 'log');
  const tool = (name: string, body: string) => writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  tool('xprop', `case "$*" in *STACKING*) echo "_NET_CLIENT_LIST_STACKING(WINDOW): window id # 0x5";; *_NET_WM_PID*) echo "_NET_WM_PID(CARDINAL) = ${process.pid}";; *) echo "$3:  not found.";; esac`);
  tool('xwininfo', 'printf "Absolute upper-left X:  0\\nAbsolute upper-left Y:  0\\nWidth: 100\\nHeight: 100\\nMap State: IsViewable\\n"');
  tool('xdotool', `case "$1" in getactivewindow) echo 5;; windowactivate) echo start >> ${log}; sleep 0.25; echo end >> ${log};; esac`);
  return { env: { PATH: `${dir}:${process.env.PATH}`, DISPLAY: ':999' }, log: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []) };
}

describe.skipIf(!python || process.platform !== 'linux')('the Linux helper kept running', () => {
  let served: Served | undefined;
  afterEach(() => void served?.child.kill('SIGKILL'));

  it('keeps its workers for every request, even when it is handed the files of the one that started it', async () => {
    const log = openSync(path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-serve-')), 'editor.log'), 'w');
    served = new Served({}, [log, 'pipe' as unknown as number]);
    closeSync(log);
    expect((await served.answer('ready')).fork).toBe(true);
    const pid = served.child.pid!;
    await expect.poll(() => children(pid).length, { timeout: 5000 }).toBe(3);
    const before = children(pid);
    for (let i = 0; i < 24; i++) served.ask(`r${i}`, 'ui', { args: ['read', '1', '-', '0', '1', '1'] });
    for (let i = 0; i < 24; i++) {
      const a = await served.answer(`r${i}`);
      expect(JSON.parse(a.out)).toMatchObject({ error: 'nodisplay' });
      expect(a.ms).toBeGreaterThanOrEqual(0);
    }
    // The same three processes as before: no request started another.
    expect(children(pid)).toEqual(before);
  });

  it('lets one request at a time use the pointer, keyboard and focus, in order, and others look meanwhile', async () => {
    const d = desktop();
    served = new Served(d.env);
    await served.answer('ready');
    for (const id of ['a', 'b', 'c', 'd']) served.ask(id, 'ui', { args: ['focus', String(process.pid)] });
    served.ask('look', 'ui', { args: ['read', '999999999', '-', '0', '1', '1'] });
    await served.answer('look');
    expect(d.log().filter((l) => l.startsWith('end')).length, 'a look does not wait for the focus').toBeLessThan(2);
    for (const id of ['a', 'b', 'c', 'd']) expect(JSON.parse((await served.answer(id)).out)).toMatchObject({ ok: true });
    expect(d.log()).toEqual(['start', 'end', 'start', 'end', 'start', 'end', 'start', 'end']);
  });

  it('stops only the request that is cancelled, and never runs one cancelled while it waited', async () => {
    const d = desktop();
    served = new Served(d.env);
    await served.answer('ready');
    for (const id of ['a', 'b', 'c']) served.ask(id, 'ui', { args: ['focus', String(process.pid)] });
    await expect.poll(() => d.log().length, { timeout: 5000 }).toBe(1);
    served.ask('look', 'ui', { args: ['read', '999999999', '-', '0', '1', '1'] });
    served.ask('x1', 'cancel', { id: 'b' });
    served.ask('x2', 'cancel', { id: 'a' });
    expect((await served.answer('a')).ok).toBe(false);
    expect(await served.answer('b')).toMatchObject({ ok: false, err: 'cancelled before it began' });
    expect(JSON.parse((await served.answer('look')).out)).toMatchObject({ error: 'gone' });
    expect(JSON.parse((await served.answer('c')).out)).toMatchObject({ ok: true });
    // a began and was cut off (no end), b never began, c ran whole.
    expect(d.log()).toEqual(['start', 'start', 'end']);
  });

  it('never does again what a worker that crashed may have done', async () => {
    const d = desktop();
    served = new Served(d.env);
    await served.answer('ready');
    const pid = served.child.pid!;
    served.ask('a', 'ui', { args: ['focus', String(process.pid)] });
    await expect.poll(() => d.log().length, { timeout: 5000 }).toBe(1);
    const busy = children(pid).find((c) => children(c).length > 0)!;
    process.kill(busy, 'SIGKILL');
    expect(await served.answer('a')).toMatchObject({ ok: false, err: 'the helper stopped' });
    await new Promise((r) => setTimeout(r, 600));
    expect(d.log().filter((l) => l === 'start').length, 'done once, not again').toBe(1);
    served.ask('b', 'ui', { args: ['focus', String(process.pid)] });
    expect(JSON.parse((await served.answer('b')).out)).toMatchObject({ ok: true });
  });

  it('gives each request its own arguments, environment and input, and nothing of the one before', async () => {
    served = new Served({ DISPLAY: ':999' });
    await served.answer('ready');
    await new Promise((r) => setTimeout(r, 300));
    // `copy` runs xclip: without it (or a display) it says so; the point is that each answer is its own request's.
    served.ask('a', 'ui', { args: ['nothing-like-this'] });
    served.ask('b', 'ui', { args: ['read', '999999999', '-', '0', '1', '1'], env: { FL_UI_WINDOW: '5' } });
    served.ask('c', 'screen', { args: ['nothing-like-this'] });
    expect(await served.answer('a')).toMatchObject({ code: 2, err: expect.stringContaining('friedliver-ui') as string });
    expect(JSON.parse((await served.answer('b')).out)).toMatchObject({ error: 'gone' });
    expect(await served.answer('c')).toMatchObject({ code: 2, err: expect.stringContaining('friedliver-screen') as string });
  });

  it('refuses what is not a request, and an environment that is not its own', async () => {
    served = new Served();
    await served.answer('ready');
    served.child.stdin.write('not base64!\n');
    expect(await served.answer('')).toMatchObject({ ok: false, code: 2 });
    served.ask('x', 'ui', { args: ['serve'] });
    served.ask('y', 'ui', { args: ['read'], env: { LD_PRELOAD: '/tmp/x.so' } });
    served.ask('z', 'ui', { args: ['read', '1', '-', '0', '1', '1'] });
    expect(JSON.parse((await served.answer('z')).out)).toMatchObject({ error: 'nodisplay' });
  });

  it('goes on when a worker waiting for a request is gone, and leaves none behind when it stops', async () => {
    served = new Served();
    await served.answer('ready');
    const pid = served.child.pid!;
    await expect.poll(() => children(pid).length, { timeout: 5000 }).toBe(3);
    // Again and again, the request at the same moment as the kill: it was not begun, so another worker does it.
    for (let i = 0; i < 15; i++) {
      for (const c of children(pid)) {
        // One killed a round ago may still be listed, and be gone by now (CI 51591430599).
        try {
          process.kill(c, 'SIGKILL');
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ESRCH') throw err;
        }
      }
      served.ask(`r${i}`, 'ui', { args: ['read', '1', '-', '0', '1', '1'] });
      expect(JSON.parse((await served.answer(`r${i}`)).out)).toMatchObject({ error: 'nodisplay' });
    }
    served.ask('after', 'ui', { args: ['read', '1', '-', '0', '1', '1'] });
    expect(JSON.parse((await served.answer('after')).out)).toMatchObject({ error: 'nodisplay' });
    await expect.poll(() => children(pid).length, { timeout: 5000 }).toBe(3);
    const left = children(pid);
    served.child.stdin.end();
    await expect.poll(() => left.filter((c) => { try { process.kill(c, 0); return true; } catch { return false; } }).length, { timeout: 5000 }).toBe(0);
  });
});
