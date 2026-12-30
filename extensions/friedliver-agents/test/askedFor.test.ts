// What the person asked for goes with no card on Full auto, but for money (the owner, 2026-12-30); and their own spoken command goes in every mode.
import { describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { askedFor } from '../src/shared/fullAuto';
import { saysExactly } from '../src/shared/instant';
import { chatIn, control, type Desk, type Mode } from './helpers/autoDesk';

const FULL: Mode = { approval: 'full', fullAutoAllowed: true, fullAutoConfirmed: true, appControl: 'careful' };
const CAREFUL: Mode = { approval: 'ask', fullAutoAllowed: false, appControl: 'careful' };
const window = (button: string, near = 'Old draft'): Desk => ({
  app: 'Notes', title: 'Notes', nodes: [{ id: '0', role: 'window', name: 'Notes' }, { id: '0.1', role: 'group', name: '' }, { id: '0.1.0', role: 'text', name: near }, { id: '0.1.1', role: 'button', name: button }],
});
const press: SystemCall = { tool: 'system_ui_act', app: 'Notes', id: '0.1.1', action: 'press' };
const go = async (mode: Mode, said: string, button: string, near?: string) => {
  const did: string[] = [];
  const sys = control(window(button, near), did);
  await (await sys.prepare({ tool: 'system_ui_read', app: 'Notes' })).run(new AbortController().signal);
  const out = await chatIn(mode, sys, { answer: 'deny', said }).call(press);
  return { cards: out.cards.length, did };
};

describe('what the person asked for', () => {
  it('goes on Full auto with no card, and so does what they did not ask for: only paying asks', async () => {
    expect(await go(FULL, 'Delete the old draft', 'Delete')).toEqual({ cards: 0, did: ['press Delete'] });
    expect(await go(FULL, 'Tidy my notes', 'Delete')).toEqual({ cards: 0, did: ['press Delete'] });
    expect(await go(FULL, 'Don’t delete the old draft', 'Delete')).toEqual({ cards: 1, did: [] });
  });
  it('still asks before it pays, whatever was said', async () => {
    expect(await go(FULL, 'Pay it and delete the old draft', 'Pay £49.00', 'Total £49.00')).toEqual({ cards: 1, did: [] });
  });
  it('asks as before in the other modes', async () => {
    expect(await go(CAREFUL, 'Delete the old draft', 'Delete')).toEqual({ cards: 1, did: [] });
  });
  it('is told by their latest words', () => {
    expect(askedFor('remove the build folder', 'delete', 'rm -rf build')).toBe(true);
    expect(askedFor('sign me up for the newsletter', 'account', 'press "Create account"')).toBe(true);
    expect(askedFor('close it without saving', 'delete', 'press "Don’t save"')).toBe(true);
    for (const said of ['how do I delete a branch?', 'never delete anything', 'ask me before you delete it', `${'pasted text '.repeat(60)} delete`]) expect(askedFor(said, 'delete', 'press "Delete"'), said).toBe(false);
    // All of it only where they said so.
    expect(askedFor('delete the old draft', 'delete', 'press "Delete account"')).toBe(false);
    expect(askedFor('delete my account', 'delete', 'press "Delete account"')).toBe(true);
    expect(askedFor('delete the old draft', 'delete', 'rm -rf ~')).toBe(false);
    for (const kind of ['money', 'code', 'secret', 'unread'] as const) expect(askedFor('delete it, sign me up and pay', kind, 'x')).toBe(false);
  });
});

describe('the person’s own command', () => {
  const refresh: SystemCall = { tool: 'system_ui_keys', app: 'Google Chrome', keys: 'f5' };
  it('is that very call and no other', () => {
    expect(saysExactly('refresh the page', refresh, false)).toBe(true);
    expect(saysExactly('refresh the page', { ...refresh, keys: 'return' }, false)).toBe(false);
    expect(saysExactly('refresh the page and pay', refresh, false)).toBe(false);
  });
  it('goes in Careful with no card, also where the page cannot be read; an agent’s same call does not', async () => {
    for (const said of ['refresh the page', undefined]) {
      const did: string[] = [];
      const sys = control({ app: 'Google Chrome', title: 'Page', nodes: [{ id: '0', role: 'window', name: 'Page' }] }, did);
      const chat = chatIn(CAREFUL, sys, { answer: 'deny' });
      if (said) chat.requests.hears(refresh, said);
      const out = await chat.call(refresh);
      expect([out.cards.length, did.length], out.end).toEqual([0, said ? 1 : 0]);
      if (!said) expect(out.end).toMatch(/can't read what the page shows/);
    }
  });
});
