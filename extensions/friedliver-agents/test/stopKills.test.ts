// Stop ends the running command (a tester on the Linux build of -22: Stop left the command running): its whole
// process tree, the agent's turn, and the chat says so.
import { afterEach, describe, expect, it } from 'vitest';
import type { Item } from '../src/shared/model';
import { disposeCores, gitRepo, makeCore, waitFor } from './helpers';

afterEach(disposeCores);

describe.skipIf(process.platform === 'win32')('Stop ends the running command', () => {
  it('a long command is ended at once, with what it started, and the chat says so', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir);
    const chat = await core.createChat('demo');
    // A shell that starts a child: both must end.
    const turn = core.send(chat.id, 'perm-run sh -c "sleep 30 & sleep 30"');
    await waitFor(() => core.decisions().length === 1);
    const p = core.chat(chat.id)!.items.find((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission')!;
    core.answerPermission(p.requestId, p.options.find((o) => o.kind === 'allow_once')!.optionId);
    await waitFor(() => core.chat(chat.id)!.items.some((i) => i.kind === 'command' && i.state === 'running'));
    const t = Date.now();
    await core.cancel(chat.id);
    await turn;
    expect(Date.now() - t).toBeLessThan(10_000);
    await waitFor(() => core.chat(chat.id)!.items.some((i) => i.kind === 'command' && i.state !== 'running'));
    expect(core.chat(chat.id)!.items.some((i) => i.kind === 'notice' && /^Stopped: the running command was ended/.test(i.text))).toBe(true);
    expect(core.chat(chat.id)!.busy).toBe(false);
  }, 30_000);
});
