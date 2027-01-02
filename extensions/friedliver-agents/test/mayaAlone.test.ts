// Maya with no editor (src/standalone/maya.ts) keeps to the person's settings: a setting she is not handed is silently off.
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { systemSettings, TEACH_REFUSAL } from '../src/host/system';
import { startMaya } from '../src/standalone/maya';

// On a Mac: the other systems say first that app control is not here, without their helper.
it.skipIf(process.platform !== 'darwin')('with "Show me how" on she shows and does not do; off, she does', async () => {
  // Short: a Unix socket's path may hold only about a hundred characters.
  const home = mkdtempSync(path.join('/tmp', 'fl-m-'));
  let showMeHow = true;
  const ran: string[] = [];
  const maya = await startMaya({
    root: path.join(__dirname, '..'), home, data: mkdtempSync(path.join(os.tmpdir(), 'fl-maya-')),
    settings: () => ({ ...systemSettings(() => undefined), showMeHow }),
    run: async (e) => (ran.push(e.file), { code: 1, stdout: '', stderr: 'no desktop here' }),
  });
  try {
    const press = () => maya.system.prepare({ tool: 'system_ui_keys', app: 'TextEdit', keys: 'cmd+n' }).then(() => '', (e: Error) => e.message);
    expect(await press()).toBe(TEACH_REFUSAL);
    expect(ran).toEqual([]);
    showMeHow = false;
    expect(await press()).not.toBe(TEACH_REFUSAL);
    // Her window has its cards on: once the person leaves the mouse alone she goes on, with no card.
    const hers = await startMaya({ root: path.join(__dirname, '..'), home, data: mkdtempSync(path.join(os.tmpdir(), 'fl-maya-')), settings: () => systemSettings(() => undefined), cards: true });
    expect((hers.system as unknown as { autoResume(): { mode: string } }).autoResume().mode).toBe('auto');
    await hers.stop();
  } finally {
    await maya.stop();
  }
});
