// A file outside the project is never refused silently (a tester's Windows run, 2026-12-17): the chat says what was
// refused and how to allow it, and the agent is told the same in words.
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { outsideWords } from '../src/host/core';
import { disposeCores, gitRepo, makeCore } from './helpers';

afterEach(disposeCores);

describe('a file outside the project', () => {
  it('a write there: refused, and the chat says so with the path and how to allow it', async () => {
    const dir = await gitRepo();
    const core = makeCore(dir, { approvalDefault: () => 'edits', ui: { showReview: () => {}, closeReview: () => {} } });
    const chat = await core.createChat('demo');
    const outside = path.join(os.tmpdir(), `fl-outside-${process.pid}.txt`);
    await core.send(chat.id, `edit ${outside}`).catch(() => {});
    const notice = core.chat(chat.id)!.items.find((i) => i.kind === 'notice' && /^Refused: the agent tried to write a file outside this project's folders/.test(i.text));
    expect(notice).toMatchObject({ detail: outside, tone: 'error' });
  });

  it('the words', () => {
    const w = outsideWords('C:\\Users\\me\\Downloads\\a.pdf', 'read');
    expect(w.chat).toMatch(/add its folder to the workspace \(File ▸ Add Folder to Workspace\)/);
    expect(w.agent).toMatch(/^Refused: C:\\Users\\me\\Downloads\\a\.pdf is outside the workspace folders, so FriedLiver did not let you read it\./);
  });
});
