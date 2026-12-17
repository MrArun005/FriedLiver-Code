// "Accept all" answers what waits now, never what the agent asks later in the turn (a tester on the Linux build of
// -22: Accept all auto-approved the rest of the turn). Reject all still covers the rest of the turn.
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Item } from '../src/shared/model';
import { disposeCores, gitRepo, makeCore, waitFor } from './helpers';

afterEach(disposeCores);

const perms = (core: ReturnType<typeof makeCore>, chatId: string) => core.chat(chatId)!.items.filter((i): i is Extract<Item, { kind: 'permission' }> => i.kind === 'permission');

describe('Accept all answers only what waits now', () => {
  it('the edit waiting is accepted; the next write in the same turn still waits for its own review', async () => {
    const dir = await gitRepo();
    const shown: { reviewId: string; path: string }[] = [];
    const core = makeCore(dir, { ui: { showReview: (r) => void shown.push(r), closeReview: () => {} } });
    const chat = await core.createChat('demo');
    // The demo agent writes the files of a small project one after another, in one turn.
    const turn = core.send(chat.id, 'project');
    await waitFor(() => shown.length === 1);
    const now = core.decideAll(chat.id, 'accept');
    expect(now).toEqual([shown[0].reviewId]);
    core.decideReview(now[0], true);
    // Asked after Accept all: shown for review, not accepted by it.
    await waitFor(() => shown.length === 2);
    expect(core.chat(chat.id)!.items.some((i) => i.kind === 'review' && i.auto === 'Accept all')).toBe(false);
    core.decideReview(shown[1].reviewId, false);
    await turn;
  });

  it('Reject all still rejects the rest of the turn', async () => {
    const dir = await gitRepo();
    const shown: unknown[] = [];
    const core = makeCore(dir, { ui: { showReview: (r) => void shown.push(r), closeReview: () => {} } });
    const chat = await core.createChat('demo');
    const turn = core.send(chat.id, `edit ${path.join(dir, 'notes.txt')}`);
    await waitFor(() => perms(core, chat.id).some((p) => !p.answer));
    core.decideAll(chat.id, 'reject');
    await turn;
    expect(shown).toEqual([]);
  });
});
