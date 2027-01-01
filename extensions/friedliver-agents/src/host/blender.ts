// Blender with no window, for browser_blender: a scene (shared/scene.ts) in, a picture and a .blend out. The script is
// FriedLiver's own and fixed; the scene goes to it as data in a file. Started clean (--factory-startup): none of the
// person's add-ons, settings or start file, and Blender's own network access stays off.
import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EASEL } from '../shared/easel';
import type { Scene } from '../shared/scene';
import { BLENDER_PY } from './blenderHelper';

const TIMEOUT_MS = 180_000;

const isFile = (f: string) => stat(f).then((s) => s.isFile(), () => false);

/** Blender's program, where its installers put it; undefined where it is not installed. */
export async function findBlender(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): Promise<string | undefined> {
  const at: string[] = [];
  if (platform === 'darwin') at.push('/Applications/Blender.app/Contents/MacOS/Blender', path.join(os.homedir(), 'Applications/Blender.app/Contents/MacOS/Blender'));
  else if (platform === 'win32') {
    const base = `${env.ProgramFiles ?? 'C:\\Program Files'}\\Blender Foundation`;
    const versions = await readdir(base).catch(() => []);
    at.push(...versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((v) => `${base}\\${v}\\blender.exe`));
  } else at.push('/usr/bin/blender', '/snap/bin/blender', '/usr/local/bin/blender');
  for (const f of at) if (await isFile(f)) return f;
  return undefined;
}

/** One Blender at a time: two would take the whole computer from the person. */
let turn: Promise<unknown> = Promise.resolve();

/** Makes the scene's picture (PNG, the easel's size) and its .blend, for `keep` to copy before the folder goes. */
export function renderScene<T>(scene: Scene, signal: AbortSignal, keep: (made: { png: Buffer; blend: string }) => Promise<T>): Promise<T> {
  const mine = turn.then(async () => {
    if (signal.aborted) throw new Error('Cancelled.');
    const program = await findBlender();
    if (!program) throw new Error('Blender is not installed on this computer, so nothing was made. It is free, from blender.org.');
    const dir = await mkdtemp(path.join(os.tmpdir(), 'friedliver-blender-'));
    try {
      const at = (f: string) => path.join(dir, f);
      await writeFile(at('scene.json'), JSON.stringify({ ...scene, width: EASEL.width, height: EASEL.height }), { mode: 0o600 });
      await writeFile(at('make.py'), BLENDER_PY, { mode: 0o600 });
      let said = '';
      // The quick renderer draws with the graphics card; where that fails (a server, a virtual machine), the slow one needs none.
      for (const engine of ['EEVEE', 'CYCLES']) {
        const ended = await start(program, ['--background', '--factory-startup', '--python-exit-code', '3', '--python', at('make.py'), '--', dir, engine], signal);
        const png = await readFile(at('picture.png')).catch(() => undefined);
        said = ended.said;
        if (png?.length && (await isFile(at('scene.blend')))) return await keep({ png, blend: at('scene.blend') });
        // Too slow with the quick one is slower still with the other, and others wait for their turn.
        if (ended.late) break;
      }
      throw new Error(`Blender could not make that, so there is no picture${said ? `: ${said}` : ''}.`);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    }
  });
  turn = mine.catch(() => {});
  // Stopped while it waits for its turn: told so now, not when the one before it is done.
  const stopped = new Promise<never>((_, reject) => {
    const stop = () => reject(new Error('Cancelled.'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  return Promise.race([mine, stopped]);
}

/** Runs it to its end, behind the person's own programs; its last error line ('' when it ended well), and whether it ran out of time. */
function start(program: string, args: string[], signal: AbortSignal): Promise<{ said: string; late: boolean }> {
  return new Promise((resolve, reject) => {
    const child = execFile(program, args, { signal, timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (signal.aborted) return reject(new Error('Cancelled.'));
      if (!err) return resolve({ said: '', late: false });
      resolve({ late: !!err.killed, said: err.killed ? `it took longer than ${TIMEOUT_MS / 60_000} minutes` : (`${stdout}\n${stderr}`.match(/^\w*(?:Error|Exception)\b.*$/gm)?.at(-1) ?? 'it ended early').slice(0, 300) });
    });
    try {
      if (child.pid) os.setPriority(child.pid, 10);
    } catch {
      // Already gone, or not allowed here: it runs as it is.
    }
  });
}

/** Keeps files under a name the person gave, in Pictures/FriedLiver, never over another: "fox", then "fox 2". */
export async function keepPicture(home: string, name: string, files: { from: string | Buffer; ext: string }[]): Promise<string[]> {
  const dir = path.join(home, 'Pictures', 'FriedLiver');
  await mkdir(dir, { recursive: true });
  for (let n = 1; ; n++) {
    const made: string[] = [];
    try {
      for (const f of files) {
        const to = path.join(dir, `${name}${n > 1 ? ` ${n}` : ''}.${f.ext}`);
        if (typeof f.from === 'string') await copyFile(f.from, to, constants.COPYFILE_EXCL);
        else await writeFile(to, f.from, { flag: 'wx' });
        made.push(to);
      }
      return made;
    } catch (err) {
      // Only what this call made just now goes again.
      for (const f of made) await rm(f, { force: true });
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || n > 999) throw err;
    }
  }
}
