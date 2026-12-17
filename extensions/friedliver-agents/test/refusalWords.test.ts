// A refusal reaches the agent and the chat in words (a tester on the Linux build of -22: refusals were reported as
// "Internal error"): "the person denied this command", or why a chat cannot run it; never "Internal error".
import { afterEach, describe, expect, it } from 'vitest';
import { lastReply } from '../src/shared/model';
import { disposeCores, gitRepo, makeCore } from './helpers';

afterEach(disposeCores);

describe('refusals in words, never "Internal error"', () => {
  it('a command the person denies: the agent is told the person denied it', async () => {
    const dir = await gitRepo();
    const deny: { core?: ReturnType<typeof makeCore> } = {};
    const core = makeCore(dir, { ui: { showReview: () => {}, closeReview: () => {}, askCommand: (a) => setTimeout(() => deny.core!.decideCommand(a.commandId, false), 5) } });
    deny.core = core;
    const chat = await core.createChat('demo');
    await core.send(chat.id, 'run');
    const said = lastReply(core.chat(chat.id)!) ?? '';
    expect(said).toMatch(/Refused: the person denied this command, so it did not run: /);
    expect(said).not.toMatch(/Internal error/);
    expect(core.chat(chat.id)!.items.find((i) => i.kind === 'command')).toMatchObject({ state: 'denied' });
  });
});
