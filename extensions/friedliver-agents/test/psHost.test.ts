// The long-lived PowerShell for app control on Windows (psHost.ts, system.ts PS_UI_HOST), with a fake process: one
// start for many requests, answers matched by id, restarted after a crash, a timeout or a cancel, stopped when idle.
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { PS_HOST_CANCEL_MS, PsHost, wasCutOff, type PsChild } from '../src/host/psHost';
import { PS, PS_UI_HOST, SystemControl } from '../src/host/system';

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v), 'utf8').toString('base64');
const un64 = (line: string) => JSON.parse(Buffer.from(line, 'base64').toString('utf8')) as { id: string; op: string; data: Record<string, unknown> };

/** A stand-in for powershell.exe running PS_UI_HOST: says ready, then answers each line with `reply`. */
function fake(reply: (req: { id: string; op: string; data: Record<string, unknown> }) => { ok: boolean; out: string } | 'hang' | 'crash' = (r) => ({ ok: true, out: `{"op":"${r.op}"}\n` })) {
  const made: (PsChild & EventEmitter & { killed: boolean; lines: string[] })[] = [];
  const start = (): PsChild => {
    const out = new EventEmitter();
    const child = Object.assign(new EventEmitter(), {
      killed: false,
      lines: [] as string[],
      stdout: { on: (e: 'data', f: (b: Buffer) => void) => out.on(e, f) },
      stdin: {
        write: (line: string) => {
          child.lines.push(line.trim());
          const req = un64(line.trim());
          const r = reply(req);
          if (r === 'hang') return true;
          if (r === 'crash') {
            setImmediate(() => child.emit('exit'));
            return true;
          }
          setImmediate(() => out.emit('data', Buffer.from(`${b64({ id: req.id, ...r })}\r\n`)));
          return true;
        },
        end: () => {},
        on: () => {},
      },
      kill: () => {
        child.killed = true;
        setImmediate(() => child.emit('exit'));
      },
    });
    made.push(child);
    setImmediate(() => out.emit('data', Buffer.from(`${b64({ id: 'ready', ok: true, out: '' })}\n`)));
    return child;
  };
  return { start, made };
}

describe('the long-lived PowerShell host', () => {
  it('starts once for many requests, sends only an op and its data, and matches answers by id', async () => {
    const f = fake();
    const host = new PsHost(f.start);
    const [a, b] = await Promise.all([host.call('uiRead', { pid: 7 }, 5000), host.call('uiDescribe', { pid: 7, id: '0.1' }, 5000)]);
    expect(a).toEqual({ code: 0, stdout: '{"op":"uiRead"}\n', stderr: '' });
    expect(b.stdout).toBe('{"op":"uiDescribe"}\n');
    expect(await host.call('uiAct', { pid: 7, id: '0.1', action: 'press' }, 5000)).toMatchObject({ code: 0 });
    expect(host.starts).toBe(1);
    expect(f.made[0].lines.map(un64)).toEqual([
      { id: '1', op: 'uiRead', data: { pid: 7 } },
      { id: '2', op: 'uiDescribe', data: { pid: 7, id: '0.1' } },
      { id: '3', op: 'uiAct', data: { pid: 7, id: '0.1', action: 'press' } },
    ]);
    host.dispose();
  });

  it('an error in the request comes back as a failed run, the host stays', async () => {
    const host = new PsHost(fake(() => ({ ok: false, out: 'not an app-control request' })).start);
    expect(await host.call('nope', {}, 5000)).toEqual({ code: 1, stdout: '', stderr: 'not an app-control request' });
    expect(host.running()).toBe(true);
    host.dispose();
  });

  it('is restarted after a crash, a timeout, or a cancelled request (which kills it, so typing stops)', async () => {
    let mode: 'crash' | 'hang' | 'ok' = 'crash';
    const f = fake((r) => (mode === 'ok' ? { ok: true, out: r.op } : mode));
    const host = new PsHost(f.start);
    await expect(host.call('uiRead', {}, 5000)).rejects.toThrow(/stopped/);
    mode = 'hang';
    await expect(host.call('uiRead', {}, 50)).rejects.toThrow(/did not answer in time/);
    expect(f.made[1].killed).toBe(true);
    const stop = new AbortController();
    const typing = host.call('uiType', { text: 'x'.repeat(2000) }, 5000, stop.signal);
    setTimeout(() => stop.abort(new Error('Paused: the person took over.')), 20);
    await expect(typing).rejects.toThrow(/took over/);
    expect(f.made[2].killed).toBe(true);
    mode = 'ok';
    expect((await host.call('uiRead', {}, 5000)).stdout).toBe('uiRead');
    expect(host.starts).toBe(4);
    host.dispose();
  });

  it('stops after a while with nothing to do, and starts again on the next request', async () => {
    const f = fake();
    const host = new PsHost(f.start, 30);
    await host.call('uiRead', {}, 5000);
    await new Promise((r) => setTimeout(r, 80));
    expect(f.made[0].killed).toBe(true);
    expect(host.running()).toBe(false);
    await host.call('uiRead', {}, 5000);
    expect(host.starts).toBe(2);
    host.dispose();
    expect(f.made[1].killed).toBe(true);
  });

  it('the host script knows only the fixed app-control calls, each the same call as its one-off script', () => {
    for (const op of ['uiRead', 'uiDescribe', 'uiAct', 'uiKeys', 'uiWindow', 'uiPoint', 'uiPointer', 'uiFocused', 'uiType', 'uiRetype'] as const) {
      expect(PS_UI_HOST).toContain(`'${op}' = {`);
      const call = PS[op].slice(PS[op].lastIndexOf("'@") + 2).trim();
      expect(PS_UI_HOST).toContain(call);
    }
    expect(PS_UI_HOST).not.toMatch(/uiWatch|Invoke-Expression|\[scriptblock\]::Create/);
    expect(PS_UI_HOST).toMatch(/throw 'not an app-control request'/);
  });

  it('the volume and windows go through it too: compiled on first use, answered on the pipeline and never on its own line', () => {
    for (const op of ['volume', 'uiArrange'] as const) {
      expect(PS_UI_HOST).toContain(PS[op]);
      expect(PS[op]).toMatch(/^if \(-not \('Fl(?:Audio|Win)' -as \[type\]\)\) \{\n/);
      // A line written to the console would be read as the host's answer.
      expect(PS[op]).not.toContain('[Console]::Out');
    }
  });

  it('is used on Windows only when FriedLiver runs the programs itself', () => {
    expect(new SystemControl({ platform: 'win32', home: 'C:\\Users\\a', shotsBase: 'C:\\tmp', run: async () => ({ code: 0, stdout: '', stderr: '' }) }).uiHostState()).toBeUndefined();
    expect(new SystemControl({ platform: 'win32', home: 'C:\\Users\\a', shotsBase: 'C:\\tmp', uiHost: false }).uiHostState()).toBeUndefined();
    expect(new SystemControl({ platform: 'win32', home: 'C:\\Users\\a', shotsBase: 'C:\\tmp' }).uiHostState()).toEqual({ running: false, starts: 0 });
    expect(new SystemControl({ platform: 'darwin', home: '/Users/a', shotsBase: '/tmp' }).uiHostState()).toBeUndefined();
  });

  it('Linux (friedliver-ui serve): one kept for the helper, not without it, nor when FriedLiver does not run programs itself', () => {
    const linux = { platform: 'linux' as const, home: '/home/a', shotsBase: '/tmp', env: { DISPLAY: ':0' } };
    expect(new SystemControl({ ...linux, uiHelper: '/app/bin/friedliver-ui' }).uiHostState()).toEqual({ running: false, starts: 0 });
    expect(new SystemControl({ ...linux, uiHelper: '/app/bin/friedliver-ui', uiHost: false }).uiHostState()).toBeUndefined();
    expect(new SystemControl({ ...linux, uiHelper: '/app/bin/friedliver-ui', run: async () => ({ code: 0, stdout: '', stderr: '' }) }).uiHostState()).toBeUndefined();
  });

  it("takes the Linux helper's exit code, stdout and stderr as the one-off helper had them", async () => {
    const f = fake((r) => (r.op === 'ui' ? ({ ok: false, out: '', code: 2, err: 'usage: friedliver-ui <command> …\n' } as unknown as { ok: boolean; out: string }) : { ok: true, out: '{}\n' }));
    const host = new PsHost(f.start, 60_000, 5000, "FriedLiver's Linux helper");
    expect(await host.call('ui', { args: ['focus', 'x'], env: {}, input: '' }, 5000)).toEqual({ code: 2, stdout: '', stderr: 'usage: friedliver-ui <command> …\n' });
    expect(f.made[0].lines.map(un64)).toEqual([{ id: '1', op: 'ui', data: { args: ['focus', 'x'], env: {}, input: '' } }]);
    host.dispose();
  });

  it('Linux: a request cancelled or out of time ends alone, the others go on; a host that does not end it is stopped', async () => {
    // Like serve: "slow" answers only once it is cancelled (killed), "deaf" never.
    const f = fake((r) => (r.op === 'cancel' ? 'hang' : r.op === 'ok' ? { ok: true, out: 'fine' } : 'hang'));
    const host = new PsHost(f.start, 60_000, 5000, "FriedLiver's Linux helper", true);
    const stop = new AbortController();
    const mine = host.call('slow', {}, 5000, stop.signal);
    const other = host.call('slow', {}, 5000);
    let otherEnded = false;
    void other.catch(() => {}).finally(() => (otherEnded = true));
    await host.call('ok', {}, 5000);
    stop.abort(new Error('Stopped by the person.'));
    const err: unknown = await mine.catch((e: unknown) => e);
    expect(String(err)).toMatch(/Stopped by the person/);
    expect(wasCutOff(err)).toBe(true);
    expect(f.made[0].lines.map(un64).at(-1)).toEqual({ id: 'c1', op: 'cancel', data: { id: '1' } });
    expect([f.made[0].killed, otherEnded, host.starts]).toEqual([false, false, 1]);
    expect((await host.call('ok', {}, 5000)).code).toBe(0);
    // It never said that request ended: the whole host goes.
    await new Promise((r) => setTimeout(r, PS_HOST_CANCEL_MS + 200));
    expect([f.made[0].killed, otherEnded]).toEqual([true, true]);
    host.dispose();
  });
});
