/* global AbortController, performance */
// Local host timing only. No real keyboard, UI helper, screen capture or model.
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'maya-bench-'));
try {
  const outfile = join(dir, 'host.cjs');
  await build({ entryPoints: ['src/host/system.ts'], platform: 'node', bundle: true, outfile });
  const { SystemControl } = (await import(pathToFileURL(outfile).href)).default;
  const samples = [];
  for (let i = 0; i < 8; i++) {
    const sys = new SystemControl({
      platform: 'darwin', home: dir, shotsBase: dir, appDirs: [], uiHelper: 'fixture',
      whileIWork: () => 'background', watchInput: () => () => {},
      run: async () => { throw new Error('Unexpected helper invocation'); },
    });
    const controller = new AbortController();
    const pending = sys.idle(controller.signal, 5000);
    await delay(10);
    const start = performance.now();
    controller.abort();
    await assert.rejects(pending, /stopped waiting/);
    samples.push(performance.now() - start);
    await sys.dispose();
  }
  samples.sort((a, b) => a - b);
  console.log({ medianMs: (samples[3] + samples[4]) / 2, maxMs: samples[7], samples });
} finally {
  await rm(dir, { recursive: true, force: true });
}
