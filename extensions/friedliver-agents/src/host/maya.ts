// Finding and starting Maya, the separate Companion app (shared/maya.ts says what is shown). Only fixed paths, each
// from what its installer does, are looked in and started: as a program with an argument list (no shell), or on the
// Mac with /usr/bin/open. No vscode here: test/maya.test.ts drives it with a fake system.
import { execFile, spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { COMPANION_BUNDLE_ID, mayaSupported, talkShortcut, whereShe, type MayaState } from '../shared/maya';

/** Where Maya may be: a program to start, or (Mac) an app bundle to open. */
export interface MayaPlace {
  kind: 'exe' | 'app';
  path: string;
}

/**
 * The places each installer puts the Companion, nothing guessed:
 * - Windows: the Setup .exe (companion-cross/package.json build.win, its installer options left at their defaults:
 *   one click, for this user) installs into %LOCALAPPDATA%\Programs\<package name> = …\Programs\friedliver-companion, the program named
 *   after productName, "FriedLiver Companion.exe" (as the Companion's own updater expects, companion-cross/src/updates.js).
 *   A folder picked with the setup's /D switch is not found.
 * - Mac: the release is Companion-macos.zip holding Companion.app (companion-app/scripts/bundle.sh and the release
 *   notes); it goes wherever the person puts it, so /Applications and ~/Applications are looked in, and the bundle must
 *   carry COMPANION_BUNDLE_ID. Anywhere else, openMaya asks macOS for it by that id (`open -b`).
 * - Linux: the .deb puts it in /opt/<productName>/<package name>, linked from /usr/bin (the after-install
 *   script of the build tool companion-cross uses). An .AppImage can be anywhere and is not found.
 */
export function mayaPlaces(platform: NodeJS.Platform, home: string, localAppData?: string): MayaPlace[] {
  if (platform === 'win32') {
    const local = localAppData || path.win32.join(home, 'AppData', 'Local');
    return [{ kind: 'exe', path: path.win32.join(local, 'Programs', 'friedliver-companion', 'FriedLiver Companion.exe') }];
  }
  if (platform === 'darwin') return [{ kind: 'app', path: '/Applications/Companion.app' }, { kind: 'app', path: path.posix.join(home, 'Applications', 'Companion.app') }];
  if (platform === 'linux') return [{ kind: 'exe', path: '/opt/FriedLiver Companion/friedliver-companion' }, { kind: 'exe', path: '/usr/bin/friedliver-companion' }];
  return [];
}

/** Whether an app bundle's Info.plist names the Companion (the id is plain text in an XML and in a binary plist). */
export const isCompanionPlist = (bytes: Uint8Array): boolean => Buffer.from(bytes).includes(COMPANION_BUNDLE_ID);

/**
 * The environment the Companion starts with: the editor's, without what would make an Electron program run as plain
 * Node (the extension host's ELECTRON_RUN_AS_NODE) or tie it to this editor (VSCODE_*).
 */
export function companionEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {
    if (k === 'ELECTRON_RUN_AS_NODE' || k === 'ELECTRON_NO_ATTACH_CONSOLE' || k.startsWith('VSCODE_')) continue;
    out[k] = v;
  }
  return out;
}

/** What finding and starting her needs from the system (realMayaSystem; a fake in the tests). */
export interface MayaSystem {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  exists(file: string): boolean;
  /** The start of a file (enough for an Info.plist), or undefined. */
  read(file: string): Uint8Array | undefined;
  /** Starts a program on its own (detached, no shell); resolves whether it started. */
  start(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<boolean>;
  /** Runs a program (no shell) and waits; resolves whether it exited with 0. */
  run(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<boolean>;
}

/** The first place Maya is installed, or undefined. */
export function findMaya(sys: MayaSystem): MayaPlace | undefined {
  for (const place of mayaPlaces(sys.platform, sys.home, sys.env.LOCALAPPDATA)) {
    if (place.kind === 'exe' && sys.exists(place.path)) return place;
    if (place.kind === 'app') {
      const plist = sys.read(path.posix.join(place.path, 'Contents', 'Info.plist'));
      if (plist && isCompanionPlist(plist)) return place;
    }
  }
  return undefined;
}

/** Linked to this window wins; else whether she is installed. */
export function mayaState(sys: MayaSystem, linked: boolean): MayaState {
  if (linked) return 'running';
  return findMaya(sys) ? 'installed' : 'missing';
}

/** How the command talks to the person (vscode's messages in the editor). */
export interface MayaUi {
  info(message: string, ...actions: string[]): PromiseLike<string | undefined>;
  /** The Companion's releases page (it ships in its own releases). */
  openDownloads(): void;
}

export type MayaOpened = 'running' | 'started' | 'download' | 'offered' | 'unsupported';

export const GET_MAYA = 'Get Maya';

/**
 * "Open Maya": linked to this window, she is running: where to find her is said (the Companion has no way to be
 * called forward). Installed: she is started. Not found (or she would not start): what she is, and Get Maya.
 */
export async function openMaya(sys: MayaSystem, linked: boolean, ui: MayaUi): Promise<MayaOpened> {
  if (!mayaSupported(sys.platform)) {
    void ui.info('Maya, the Companion app, is made for Windows, the Mac and Linux.');
    return 'unsupported';
  }
  if (linked) {
    void ui.info(`Maya is already running: click ${whereShe(sys.platform)}.`);
    return 'running';
  }
  const env = companionEnv(sys.env);
  const place = findMaya(sys);
  let started = false;
  if (place) started = place.kind === 'app' ? await sys.run('/usr/bin/open', [place.path], env) : await sys.start(place.path, [], env);
  // Not in Applications: macOS may still know her by her id (opened once from Downloads, say).
  else if (sys.platform === 'darwin') started = await sys.run('/usr/bin/open', ['-b', COMPANION_BUNDLE_ID], env);
  if (started) {
    void ui.info(`Starting Maya… Look for ${whereShe(sys.platform)}. Hold ${talkShortcut(sys.platform)} to talk, or, with her wake word on, say “Maya, …”.`);
    return 'started';
  }
  const why = place ? `Maya didn't start from ${place.path}.` : "Maya isn't installed.";
  const pick = await ui.info(`${why} She is the Companion app: you talk to her (hold ${talkShortcut(sys.platform)}, or say “Maya, …”) and she passes it to your agents here.`, GET_MAYA);
  if (pick !== GET_MAYA) return 'offered';
  ui.openDownloads();
  return 'download';
}

/** At most this much of an Info.plist is read. */
const PLIST_BYTES = 64 * 1024;

/** The real system: the files on this computer, programs started detached with an argument list. */
export function realMayaSystem(): MayaSystem {
  return {
    platform: process.platform,
    home: os.homedir(),
    env: process.env,
    exists: (file) => existsSync(file),
    read: (file) => {
      let fd: number | undefined;
      try {
        fd = openSync(file, 'r');
        const buf = Buffer.alloc(PLIST_BYTES);
        return buf.subarray(0, readSync(fd, buf, 0, PLIST_BYTES, 0));
      } catch {
        return undefined;
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    },
    start: (file, args, env) =>
      new Promise((resolve) => {
        try {
          const child = spawn(file, args, { detached: true, stdio: 'ignore', env, cwd: path.dirname(file) });
          child.once('spawn', () => {
            child.unref();
            resolve(true);
          });
          child.once('error', () => resolve(false));
        } catch {
          resolve(false);
        }
      }),
    run: (file, args, env) => new Promise((resolve) => execFile(file, args, { env, timeout: 15_000 }, (err) => resolve(!err))),
  };
}
