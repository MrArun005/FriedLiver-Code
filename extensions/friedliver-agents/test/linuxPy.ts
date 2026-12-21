// The Linux helper (native/linux/friedliver-linux.py) loaded as a module by python3, for the tests of its pure parts:
// no X display, no AT-SPI, what it would ask the desktop stood in for. Skipped where there is no python3.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect } from 'vitest';

const HELPER = path.resolve(import.meta.dirname, '../native/linux/friedliver-linux.py');
export const python = spawnSync('python3', ['--version'], { encoding: 'utf8', windowsHide: true }).status === 0;

/** Runs `body` (Python, with the helper loaded as `h`) and returns what it printed as JSON. */
export function py(body: string): unknown {
  const script = [
    'import importlib.util, json, sys, time',
    'spec = importlib.util.spec_from_file_location("helper", sys.argv[1])',
    'h = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(h)',
    body,
  ].join('\n');
  // FL_LINUX_REEXEC: never look for another Python that has AT-SPI; it is not needed here.
  // -B: no __pycache__ left beside the helper.
  const r = spawnSync('python3', ['-I', '-B', '-c', script, HELPER], { encoding: 'utf8', windowsHide: true, env: { ...process.env, FL_LINUX_REEXEC: '1' }, timeout: 20_000 });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  return JSON.parse(r.stdout);
}
