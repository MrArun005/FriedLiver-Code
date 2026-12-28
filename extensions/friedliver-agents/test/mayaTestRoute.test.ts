// Real Companion client, editor socket and VoiceRun. Only the coding agent is replaced:
// it runs one fixed local test, never a command derived from the request.
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { VoiceLink } from '../src/host/voiceLink';
import { VoiceRun, type VoiceCore } from '../src/host/voiceRun';

const req = createRequire(import.meta.url);
const { testTask } = req('../../../companion-cross/src/test-tasks.js') as { testTask(text: string): string | null };
const { wire } = req('../../../companion-cross/src/voice.js') as { wire: { typed(text: string, id: string): string } };
type Client = { connect(): Promise<boolean>; newId(): string; deliverHow(line: string, id: string): Promise<string>; close(): void };
const cross = req('../../../companion-cross/src/voice-link.js') as { VoiceLink: new (reply: (r: { type: string; text?: string }) => void, dir: string) => Client };

it('routes a test request once and returns an actual local test result', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'mt-'));
  let sends = 0;
  let started = 0;
  let result = '';
  const chat = { id: 'test', label: 'Fixture', busy: false, archived: false };
  const core: VoiceCore = {
    createChat: async () => chat, chat: () => chat, clearQueue: () => {}, cancel: async () => {},
    followUp: async () => { throw new Error('unexpected follow-up'); },
    lastReplyOf: () => result,
    send: async (_, text) => {
      started = performance.now();
      sends++;
      expect(text).toContain('Do not edit project files');
      chat.busy = true;
      const { stdout } = await promisify(execFile)(process.execPath, [req.resolve('../../../companion-cross/test/codex-chat.js')]);
      expect(stdout).toContain('Codex chat: ok');
      result = 'Codex chat tests passed.';
      chat.busy = false;
    },
  };
  const host = new VoiceLink({ home, workspace: () => 'fixture', message: m => { void run.take(m); } });
  const run = new VoiceRun({ core, agent: () => 'demo', show: () => {}, reply: m => host.reply(m) });
  let finish!: (text: string) => void;
  const response = new Promise<string>(resolve => { finish = resolve; });
  const client = new cross.VoiceLink(r => {
    if (r.type === 'said' || r.type === 'error') finish(r.text ?? 'error');
  }, path.dirname(host.file));
  try {
    await host.start(true);
    const begin = performance.now();
    const task = testTask('Maya, run the tests.');
    expect(task).toBeTruthy();
    expect(await client.connect()).toBe(true);
    const id = client.newId();
    expect(await client.deliverHow(wire.typed(task!, id), id)).toBe('sent');
    expect(await response).toContain('Codex chat tests passed.');
    console.log('Maya fixture dispatch and completion (ms)', Math.round(started - begin), Math.round(performance.now() - begin));
    expect(sends).toBe(1);
  } finally {
    client.close();
    run.dispose();
    await host.dispose();
  }
});
