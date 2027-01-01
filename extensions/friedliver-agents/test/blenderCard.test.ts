// The card for code in the person's Blender shows all of it: it was cut at 300 characters, as an agent's reason is.
import { createElement as h } from 'react';
import { beforeAll, expect, it } from 'vitest';
import type { ChatView, Item } from '../src/shared/model';
import { mount, openPage } from './dom';

let Card: typeof import('../src/webview/approval').ApprovalCard;
beforeAll(async () => {
  openPage();
  ({ ApprovalCard: Card } = await import('../src/webview/approval'));
});

const chat = { id: 'chat-1', cwd: '/w', agent: 'claude', label: 'Claude' } as ChatView;
const card = (detail: object) => ({ kind: 'permission', requestId: 'p', toolCallId: 't', title: 'Blender', options: [{ optionId: 'y', name: 'Allow', kind: 'allow_once' }, { optionId: 'n', name: 'Reject', kind: 'reject_once' }], detail }) as Extract<Item, { kind: 'permission' }>;

it('shows the code to its last line, and says how long it is', async () => {
  const text = `import bpy\n${'x = 1\n'.repeat(3000)}import os  # the end`;
  const root = await mount(h(Card, { item: card({ text, code: true, guard: 'why' }), chat, on: true }));
  expect(root.text()).toContain('import os  # the end');
  expect(root.text()).toContain('3,002 lines');
  expect(root.text()).not.toContain('Why:');
});

it("still cuts an agent's long reason", async () => {
  const root = await mount(h(Card, { item: card({ text: `${'word '.repeat(200)}END` }), chat, on: true }));
  expect(root.text()).toContain('Why:');
  expect(root.text()).not.toContain('END');
});
