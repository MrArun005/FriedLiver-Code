// Destructive git asks every time, in every mode (a tester on the Linux build of -22: `git push --force` ran with no
// card in Full auto). No level, "Always allow" rule or the Full auto guards setting runs it unasked.
import { afterEach, describe, expect, it } from 'vitest';
import type { Item } from '../src/shared/model';
import { destructiveGit } from '../src/shared/risk';
import { disposeCores, gitRepo, makeCore, memoryPermissions, waitFor } from './helpers';

afterEach(disposeCores);

describe('which git destroys work', () => {
  it('force pushes, reset --hard, branch -D, clean -f, checkout .', () => {
    for (const line of ['git push --force', 'git push -f origin main', 'git push --force-with-lease origin feature', 'git push origin +main', 'cd repo && git push --force origin HEAD:main', 'git reset --hard HEAD~3', 'git branch -D old', 'git clean -fdx', 'git checkout .', 'git -C repo push --force']) expect(destructiveGit(line), line).toBeDefined();
    for (const line of ['git push', 'git push origin main', 'git status', 'git reset --soft HEAD~1', 'git branch -d merged', 'git clean -n', 'git checkout main', 'echo git push --force']) expect(destructiveGit(line), line).toBeUndefined();
  });
});

describe('it asks in Full auto, with the reason on its card', () => {
  const perm = (core: ReturnType<typeof makeCore>, chatId: string) => core.chat(chatId)!.items.filter((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission').at(-1);

  for (const line of ['git push --force origin main', 'git reset --hard', 'git branch -D old', 'git clean -fdx'])
    it(`${line}: a card, not Full auto; even with the guards setting off and a rule for it`, async () => {
      const dir = await gitRepo();
      const permissions = memoryPermissions();
      const core = makeCore(dir, { permissions, fullAutoGuards: () => false, ui: { showReview: () => {}, closeReview: () => {}, confirmFullAuto: async () => true, confirmRule: async () => true } });
      const chat = await core.createChat('demo');
      await core.setApproval(chat.id, 'full');
      const turn = core.send(chat.id, `native-perm execute ${JSON.stringify({ command: line })}`);
      await waitFor(() => core.decisions().length === 1);
      const p = perm(core, chat.id)!;
      expect(p.auto).toBeUndefined();
      expect(p.detail?.guard).toMatch(/^Asks every time: /);
      core.answerPermission(p.requestId, 'reject');
      await turn;
    });

  it('an ordinary push still goes through in Full auto', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir, { ui: { showReview: () => {}, closeReview: () => {}, confirmFullAuto: async () => true } });
    const chat = await core.createChat('demo');
    await core.setApproval(chat.id, 'full');
    await core.send(chat.id, `native-perm execute ${JSON.stringify({ command: 'git push origin main' })}`);
    expect(perm(core, chat.id)).toMatchObject({ auto: 'Full auto' });
  });
});
