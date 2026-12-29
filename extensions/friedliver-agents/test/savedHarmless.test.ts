// A saved job is repeated with no agent to say what a step does. What FriedLiver itself reads may show that it is harmless: a
// calculator's keys, some of which are switches. Never what the agent said when it was taught.
import { describe, expect, it } from 'vitest';
import { seenIn } from '../src/shared/consequence';
import { decide, type Step } from '../src/shared/stepPolicy';

type N = { role: string; name: string; value?: string };
const keys = (...more: N[]): N[] => [...'0123456789+-*/=%'].map((name) => ({ role: 'switch', name })).concat([{ role: 'button', name: 'AC' }], more);
const press = (name: string, nodes: N[], o: Partial<Step> = {}) =>
  decide({ effect: 'unknown', app: 'Galculator', program: '/usr/bin/galculator', web: false, how: 'press', role: 'switch', name, base: 'none', suspected: 'none', form: nodes.filter((n) => n.name !== name), page: nodes.map((n) => n.name).join(' '), seen: seenIn(nodes), ...o });

describe('a calculator’s keys, with nobody to say what they do', () => {
  it('are pressed', () => {
    for (const k of ['1', '0', '*', '=', '%', '+']) expect(press(k, keys()), k).toEqual({ risk: 'none' });
    expect(press('AC', keys(), { role: 'button' }).risk).toBe('none');
  });
  it.each([
    ['another program with the same keys', keys(), { app: 'Till', program: '/usr/bin/till' }],
    ['one that calls itself a calculator', keys(), { program: '/home/me/galculator' }],
    ['one whose program is not known', keys(), { program: undefined }],
    ['one put where the system keeps none of its own', keys(), { program: '/usr/local/bin/galculator' }],
    ['a page', keys(), { web: true, base: 'browser' as const }],
    ['a dialog’s question', keys(), { question: 'Enter the code to go on' }],
    ['a keypad with no equals', keys().filter((n) => n.name !== '='), {}],
    ['a keypad with no sign', keys().filter((n) => !/^[+*/-]$/.test(n.name)), {}],
    ['nine digits', keys().filter((n) => n.name !== '7'), {}],
    ['a window that could not be read', [], { form: null, seen: undefined }],
  ] as [string, N[], Partial<Step>][])('ask as before: %s', (_why, nodes, o) => {
    expect(press('1', nodes, o)).toMatchObject({ risk: 'caution' });
  });
  it('and a switch that is no key of it asks, there too', () => {
    for (const k of ['Share results', 'Auto-pay', 'Sync', 'Send']) expect(press(k, keys({ role: 'switch', name: k })).risk, k).not.toBe('none');
  });
  it('what is suspected of a key stays, and so does an agent’s word that it is final', () => {
    expect(press('=', keys(), { suspected: 'money' }).risk).toBe('money');
    expect(press('=', keys(), { effect: 'irreversible' }).risk).toBe('caution');
  });
});
