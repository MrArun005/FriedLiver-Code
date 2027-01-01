// LibreOffice with no window, for system_document (files.ts planDocument): each job in a private folder and with a
// LibreOffice profile of its own, by the helper in officeHelper.ts, which LibreOffice's own Python runs.
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { documentKind } from '../shared/documentCall';
import type { FilesDeps } from './files';
import { OFFICE_PY } from './officeHelper';
import type { Exec, ExecResult } from './system';

/** LibreOffice's program and a Python that can talk to it, where their installers put them. */
export function officePrograms(platform: 'mac' | 'win' | 'linux', env: NodeJS.ProcessEnv = process.env): { soffice: string; python: string } {
  if (platform === 'mac') return { soffice: '/Applications/LibreOffice.app/Contents/MacOS/soffice', python: '/Applications/LibreOffice.app/Contents/Resources/python' };
  if (platform === 'linux') return { soffice: '/usr/bin/soffice', python: '/usr/bin/python3' };
  const at = `${env.ProgramFiles ?? 'C:\\Program Files'}\\LibreOffice\\program\\`;
  return { soffice: `${at}soffice.exe`, python: `${at}python.exe` };
}

/**
 * How a document job is done here; undefined where LibreOffice is not installed. `macPython`: bin/friedliver-office, which
 * runs LibreOffice's Python from its library: macOS ends its program at once when anything but LibreOffice starts it
 * (26.8: "Launch Constraint Violation").
 */
export async function officeWorker(platform: 'mac' | 'win' | 'linux', env: NodeJS.ProcessEnv, run: (e: Exec, signal: AbortSignal) => Promise<ExecResult>, macPython?: string): Promise<FilesDeps['office']> {
  const at = officePrograms(platform, env);
  const here = await Promise.all([at.soffice, at.python].map((f) => stat(f).then((s) => s.isFile(), () => false)));
  if (here.includes(false)) return undefined;
  const python = platform === 'mac' && macPython && (await stat(macPython).then((s) => s.isFile(), () => false)) ? macPython : at.python;
  return async (job, signal) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'friedliver-office-'));
    let ended = false;
    try {
      const from = path.join(dir, `in.${job.from}`);
      const out = job.as && path.join(dir, `out.${job.as}`);
      if (job.bytes) await writeFile(from, job.bytes, { mode: 0o600 });
      const ask = path.join(dir, 'ask.json');
      await writeFile(ask, JSON.stringify({ soffice: at.soffice, profile: path.join(dir, 'profile'), pid: path.join(dir, 'pid'), ...(job.bytes ? { in: from } : { new: documentKind(from) }), ...(out ? { out } : {}), steps: job.steps }), { mode: 0o600 });
      // -I where the computer's own Python is used: it loads nothing from the folder it runs in.
      const r = await run({ file: python, args: [...(platform === 'linux' ? ['-I'] : []), '-', ask], input: OFFICE_PY, timeoutMs: 90_000 }, signal);
      if (r.stderr.includes("No module named 'uno'")) throw new Error('LibreOffice is here without its Python part (the python3-uno package), so change this document in its own window: open it with system_open.');
      const start = r.stdout.indexOf('{');
      if (r.code !== 0 || start < 0) throw new Error(`Nothing was changed: LibreOffice's helper ended early${r.stderr.trim() ? ` (${r.stderr.trim().slice(-300)})` : ''}.`);
      ended = true;
      const answer = JSON.parse(r.stdout.slice(start)) as { error?: string; holds?: string; notes?: string[] };
      if (answer.error) throw new Error(`Nothing was changed. ${answer.error}`);
      return { holds: answer.holds ?? '', notes: answer.notes ?? [], ...(out ? { bytes: await readFile(out) } : {}) };
    } finally {
      // Stopped in the middle: Windows ends the helper at once, and its LibreOffice would stay.
      if (!ended) await readFile(path.join(dir, 'pid'), 'utf8').then((pid) => process.kill(Number(pid), 'SIGKILL')).catch(() => undefined);
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    }
  };
}
