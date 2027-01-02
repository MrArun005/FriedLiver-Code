// Maya's engine on each system: where the person's programs are, what is hers and never touched, and what an app she opens
// starts with (src/standalone, host/system.ts). No process is started here but one that says its environment.
import { mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { isSensitive } from '../src/host/permissions';
import { pointerCommand } from '../src/host/pointerOverlay';
import { LocalBrain } from '../src/host/smallBrain';
import { baseEnv, spawnRunner } from '../src/host/system';
import { ownPlaces } from '../src/standalone/maya';
import { personsPath } from '../src/standalone/personsPath';

it('on Windows the person’s PATH is whole, with the folders npm and Claude install into, and no shell is asked', async () => {
  const ask = () => Promise.reject(new Error('asked a shell'));
  const env = { Path: 'C:\\Windows\\System32;D:\\Tools;.;relative', APPDATA: 'C:\\Users\\Jo\\AppData\\Roaming', SHELL: '/bin/zsh' };
  const dirs = (await personsPath('win32', env, 'C:\\Users\\Jo', ask)).split(';');
  expect(dirs.slice(0, 4)).toEqual(['C:\\Windows\\System32', 'D:\\Tools', 'C:\\Users\\Jo\\AppData\\Roaming\\npm', 'C:\\Users\\Jo\\.local\\bin']);
  expect(dirs).not.toContain('relative');
});

it('on Linux and the Mac the person’s own shell says it; without one, bash there and zsh here', async () => {
  const shells: string[] = [];
  const ask = (shell: string) => (shells.push(shell), Promise.resolve('/home/jo/.nvm/bin:/usr/bin'));
  expect((await personsPath('linux', { PATH: '/usr/bin:/bin' }, '/home/jo', ask)).split(':')).toEqual(['/home/jo/.nvm/bin', '/usr/bin', '/bin', '/usr/local/bin', '/home/jo/.local/bin', '/home/jo/.npm-global/bin', '/snap/bin']);
  await personsPath('darwin', {}, '/Users/jo', ask);
  await personsPath('linux', { SHELL: '/usr/bin/fish' }, '/home/jo', ask);
  expect(shells).toEqual(['/bin/bash', '/bin/zsh', '/usr/bin/fish']);
});

it('her own app, FriedLiver and what they keep are places she never acts on', () => {
  const win = ownPlaces('win32', { APPDATA: 'C:\\Users\\Jo\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\Jo\\AppData\\Local' }, 'C:\\Users\\Jo', 'D:\\Apps\\Maya\\resources\\engine');
  expect(win).toEqual(expect.arrayContaining(['D:\\Apps\\Maya', 'C:\\Users\\Jo\\AppData\\Roaming\\FriedLiver', 'C:\\Users\\Jo\\AppData\\Local\\Programs\\Maya']));
  const linux = ownPlaces('linux', {}, '/home/jo', '/srv/Maya/resources/engine');
  expect(linux).toEqual(expect.arrayContaining(['/srv/Maya', '/home/jo/.config/FriedLiver', '/home/jo/.config/Maya', '/opt/FriedLiver']));
  if (process.platform !== 'win32') {
    expect(isSensitive('/srv/Maya/maya', '/home/jo', linux)).toBe(true);
    expect(isSensitive('/home/jo/Documents/a.txt', '/home/jo', linux)).toBe(false);
  }
  expect(ownPlaces('darwin', {}, '/Users/jo', '/Applications/Maya.app/Contents/Resources/engine')).toEqual(['/Applications/FriedLiver.app', '/Users/jo/Library/Application Support/FriedLiver', '/Applications/Maya.app']);
});

it('an app she opens does not start as a bare Node, and the rest of its environment is the person’s', async () => {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ATTACH_CONSOLE: '1', MAYA_BRAIN: '/x', OneDrive: 'C:\\One', HOME: '/home/jo' };
  expect(baseEnv('win', env)).toMatchObject({ OneDrive: 'C:\\One' });
  for (const p of ['win', 'linux', 'mac'] as const) for (const k of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_NO_ATTACH_CONSOLE', 'MAYA_BRAIN']) expect(baseEnv(p, env), p).not.toHaveProperty(k);
  const said = await spawnRunner(process.platform === 'win32' ? 'win' : 'linux', env)({ file: process.execPath, args: ['-e', 'console.log(JSON.stringify(process.env))'] }, new AbortController().signal);
  expect(JSON.parse(said.stdout)).not.toHaveProperty('ELECTRON_RUN_AS_NODE');
});

it('on Linux the pointer is the helper, where there is an X display to draw it on', () => {
  const at = '/app/bin/friedliver-pointer';
  expect(pointerCommand('linux', at, { DISPLAY: ':0' }, 5000, 'Maya')).toEqual({ file: at, args: ['5000', 'Maya'] });
  expect(pointerCommand('linux', at, {})).toBeUndefined();
  expect(pointerCommand('linux', at, { DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' })).toBeUndefined();
  expect(pointerCommand('linux', undefined, { DISPLAY: ':0' })).toBeUndefined();
  const first = Buffer.from(pointerCommand('win', undefined, { SystemRoot: 'C:\\Windows' }, 5000, 'Maya')!.first!, 'base64').toString('utf8');
  expect(first).toContain("name = 'Maya'");
  expect(Buffer.from(pointerCommand('win', undefined, { SystemRoot: 'C:\\Windows' }, 5000, "x'; calc")!.first!, 'base64').toString('utf8')).not.toContain('calc');
});

it('the local small brain: its answer counts when the words bear it out; gone, slow or wrong, the agent has it', async () => {
  let wait = 0;
  let content = 'turn the volume down';
  const server = http.createServer((req, res) => void req.resume().on('end', () => setTimeout(() => res.end(JSON.stringify({ content })), wait)));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-brain-')), 'address.json');
  const loud = "it's way too loud in here";
  const b = new LocalBrain(file, { answerMs: 150 });
  try {
    expect(await b.ask(loud)).toBeNull();
    const good = { port: (server.address() as AddressInfo).port, key: 'a0'.repeat(24), before: '', after: '', body: {} };
    writeFileSync(file, JSON.stringify({ ...good, key: 'short' }));
    expect(await b.ask(loud)).toBeNull();
    writeFileSync(file, JSON.stringify(good));
    expect(await b.ask(loud)).toEqual({ kind: 'volume', to: 'down' });
    expect(await b.ask('open chrome and find a flight to Delhi')).toBeNull();
    content = 'turn the volume up';
    expect(await b.ask(loud)).toBeNull();
    content = 'turn the volume down';
    wait = 400;
    for (let i = 0; i < 3; i++) expect(await b.ask(loud)).toBeNull();
    wait = 0;
    // Three times too late: not asked again in this run.
    expect(await b.ask(loud)).toBeNull();
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
