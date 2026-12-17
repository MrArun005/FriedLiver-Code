// A command is asked once (a tester on the Linux build of -22: each command was asked twice, on the agent's own
// permission card and again when its terminal opened). Allowed on its card, the terminal for that very command runs.
import { afterEach, describe, expect, it } from 'vitest';
import type { Item } from '../src/shared/model';
import { disposeCores, gitRepo, makeCore, waitFor } from './helpers';

afterEach(disposeCores);

describe('a command is asked once', () => {
  it('allowed on the permission card: its terminal runs without a second card', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const chat = await core.createChat('demo');
    const turn = core.send(chat.id, 'perm-run echo asked-once');
    await waitFor(() => core.decisions().length === 1);
    const p = core.chat(chat.id)!.items.find((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission')!;
    core.answerPermission(p.requestId, p.options.find((o) => o.kind === 'allow_once')!.optionId);
    await turn;
    const commands = core.chat(chat.id)!.items.filter((i): i is Extract<Item, { kind: 'command' }> => i.kind === 'command');
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ commandLine: 'echo asked-once', auto: 'Approved above' });
    expect(core.chat(chat.id)!.items.filter((i) => i.kind === 'agent').at(-1)).toMatchObject({ text: expect.stringMatching(/^exit 0: asked-once/) });
  });

  it('only that command, and only once: another line the agent opens still asks', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const chat = await core.createChat('demo');
    const turn = core.send(chat.id, 'perm-run echo first');
    await waitFor(() => core.decisions().length === 1);
    const p = core.chat(chat.id)!.items.find((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission')!;
    core.answerPermission(p.requestId, p.options.find((o) => o.kind === 'allow_once')!.optionId);
    await turn;
    // Used up by its own terminal; another line was never allowed.
    const take = (line: string) => (core as unknown as { takeApprovedCommand(c: string, l: string): boolean }).takeApprovedCommand(chat.id, line);
    expect(take('echo first')).toBe(false);
    expect(take('rm -rf build')).toBe(false);
  });
});
