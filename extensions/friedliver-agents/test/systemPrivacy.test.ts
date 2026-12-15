// What app control keeps of the person's screen and words (docs/SYSTEM-CONTROL.md, "Privacy"): window screenshots
// taken for the model live in a private temp folder and are deleted once a step has used them, when FriedLiver
// closes, or after WINDOW_SHOT_MS; the status bar and the audit log name an action and its target, never the text.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditLine, MAC_BIN, SystemControl, sweepWindowShots, WINDOW_SHOT_MS, WINDOW_SHOTS_PREFIX, type Exec, type ExecResult } from '../src/host/system';

const HELPER = '/app/bin/friedliver-ui';
const RUNNING = JSON.stringify({
  apps: [
    { name: 'Final Cut Pro', pid: 601, path: '/Applications/Final Cut Pro.app' },
    { name: 'Notes', pid: 605, path: '/System/Applications/Notes.app' },
  ],
  windows: [
    { id: 77, app: 'Final Cut Pro', pid: 601, title: 'Timeline' },
    { id: 78, app: 'Notes', pid: 605, title: 'Shopping' },
  ],
});
const signal = new AbortController().signal;

async function control(answers: Record<string, object> = {}) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'fl-privacy-'));
  const runs: Exec[] = [];
  const sys = new SystemControl({
    platform: 'darwin',
    home: '/nonexistent-home',
    shotsBase: path.join(temp, 'global-storage'),
    windowShots: temp,
    appDirs: [],
    uiHelper: HELPER,
    run: async (e): Promise<ExecResult> => {
      runs.push(e);
      if (e.file === MAC_BIN.screencapture) {
        execFileSync(process.execPath, ['-e', `require('fs').writeFileSync(${JSON.stringify(e.args.at(-1))}, 'png')`]);
        return { code: 0, stdout: '', stderr: '' };
      }
      if (e.file !== HELPER) return { code: 0, stdout: RUNNING, stderr: '' };
      return { code: 0, stdout: `${JSON.stringify({ trusted: true, ...answers[e.args[0]] })}\n`, stderr: '' };
    },
  });
  const shoot = async (window: number) => /^Saved to (.+\.png)\. /m.exec(await (await sys.prepare({ tool: 'system_screenshot_window', window })).run(signal))![1];
  return { sys, temp, runs, shoot };
}

describe('window screenshots taken for the model', () => {
  it('go in a private folder in the temp folder, never in FriedLiver\'s own storage', async () => {
    const { sys, temp, shoot } = await control();
    const file = await shoot(77);
    expect(path.dirname(path.dirname(file))).toBe(temp);
    expect(path.basename(path.dirname(file)).startsWith(WINDOW_SHOTS_PREFIX)).toBe(true);
    expect(existsSync(path.join(temp, 'global-storage'))).toBe(false);
    if (process.platform !== 'win32') {
      expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }
    expect(sys.windowShots()).toEqual([file]);
    await sys.dispose();
  });

  it('are deleted once a pointer step in that app has used them; another app\'s stay', async () => {
    const { sys, shoot } = await control({ point: { window: 77, width: 100, height: 100, scale: 1, role: 'group', name: '', area: true, secure: false }, pointer: { ok: true, window: 77 } });
    const cut = await shoot(77);
    const notes = await shoot(78);
    await (await sys.prepare({ tool: 'system_ui_point', app: 'Final Cut Pro', action: 'click', x: 5, y: 5 })).run(signal);
    expect(existsSync(cut)).toBe(false);
    expect(existsSync(notes)).toBe(true);
    expect(sys.windowShots()).toEqual([notes]);
    await sys.dispose();
  });

  it('are deleted after typing in that app, even when the step fails', async () => {
    const { sys, shoot } = await control({ focused: { role: 'text area', name: '' }, type: { error: 'background' } });
    const notes = await shoot(78);
    const p = await sys.prepare({ tool: 'system_ui_type', app: 'Notes', text: 'milk' });
    await p.run(signal).catch(() => undefined);
    expect(existsSync(notes)).toBe(false);
    await sys.dispose();
  });

  it('are all deleted, with their folder, when FriedLiver closes', async () => {
    const { sys, shoot } = await control();
    const file = await shoot(77);
    await sys.dispose();
    expect(existsSync(file)).toBe(false);
    expect(existsSync(path.dirname(file))).toBe(false);
  });

  it('left behind by a FriedLiver that did not close are swept at the next start, once old enough', async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'fl-sweep-'));
    const old = path.join(base, `${WINDOW_SHOTS_PREFIX}old`);
    const fresh = path.join(base, `${WINDOW_SHOTS_PREFIX}fresh`);
    const other = path.join(base, 'someone-else');
    for (const d of [old, fresh, other]) {
      await mkdir(d);
      await writeFile(path.join(d, 'window-1.png'), 'png');
    }
    const long = (Date.now() - WINDOW_SHOT_MS - 60_000) / 1000;
    await utimes(old, long, long);
    await utimes(other, long, long);
    expect(await sweepWindowShots(base)).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(other)).toBe(true);
  });
});

describe('the audit log and the status bar', () => {
  it('name what was filled and where, never the text', async () => {
    const { sys } = await control({ describe: { role: 'text field', name: 'Card note', secure: false, disabled: false, window: '0123456789abcdef', dialog: '' } });
    const p = await sys.prepare({ tool: 'system_ui_act', app: 'Notes', id: '0.2', action: 'set_value', value: 'my secret plan' });
    // The card shows the person what will be filled...
    expect(p.text).toBe('Fill text field “Card note” with “my secret plan”');
    // ...the summary (status bar, audit log) does not.
    expect(p.summary).toBe('Fill text field “Card note” with 14 characters in Notes');
    const line = auditLine({ at: 0, agent: 'Claude', chat: 'c1', call: { tool: 'system_ui_act', app: 'Notes', id: '0.2', action: 'set_value', value: 'my secret plan' }, result: `ok: ${p.summary}` });
    expect(line).not.toContain('secret');
    expect(line).toContain('<14 chars>');
    await sys.dispose();
  });
});
