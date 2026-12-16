// The character chosen in the setup, shared with the Companion (shared/firstRun.ts SharedSetup):
// ~/.friedliver/companion/setup.json, 0600 in the 0700 folder the voice link and the Companion's feed use. Written
// whole (a .part file renamed), so a Companion never reads half of it.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseSharedSetup, sharedSetupText, type SharedSetup } from '../shared/firstRun';

export function sharedSetupPath(home = os.homedir()): string {
  return path.join(home, '.friedliver', 'companion', 'setup.json');
}

export async function readSharedSetup(file = sharedSetupPath()): Promise<SharedSetup | null> {
  try {
    return parseSharedSetup(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function writeSharedSetup(s: Omit<SharedSetup, 'v'>, file = sharedSetupPath()): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  await writeFile(part, sharedSetupText(s), { mode: 0o600 });
  await rename(part, file);
}
