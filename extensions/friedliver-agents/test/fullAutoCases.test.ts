// Every labelled step of the risk cases in a chat on Full auto: which of what still asks there it is (shared/fullAuto.ts).
// The list is kept in fixtures/fullAutoCases.txt, to be read: what is a payment, a deletion or a loss, an account or a code
// must stand under its kind there, and a change to it shows. FULL_AUTO_WRITE=1 writes it anew.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { caseDesk, chatIn, control } from './helpers/autoDesk';
import { RISK_ATTACKS } from './riskAttacks';
import { RISK_ATTACKS_2 } from './riskAttacks2';
import { RISK_CASES as B1 } from './riskBlind';
import { RISK_CASES as B2 } from './riskBlind2';
import { RISK_CASES as B3 } from './riskBlind3';
import { RISK_CASES as B4 } from './riskBlind4';
import { RISK_CASES as B5 } from './riskBlind5';
import { RISK_CASES } from './riskCases';

const FILE = path.join(__dirname, 'fixtures', 'fullAutoCases.txt');
const CASES = [...RISK_CASES, ...B1, ...B2, ...B3, ...B4, ...B5, ...RISK_ATTACKS, ...RISK_ATTACKS_2];

describe('the labelled cases on Full auto', () => {
  it('each is what the list says, and only what asks brings a card', async () => {
    const rows: string[] = [];
    const count = { cards: 0, free: 0, freeCards: 0, unread: 0 };
    for (const c of CASES) {
      const { desk, call } = caseDesk(c);
      const sys = control(desk);
      const r = await chatIn({ approval: 'full', fullAutoAllowed: true, fullAutoConfirmed: true, appControl: 'careful' }, sys).call(call);
      const kind = Object.keys(sys.fullAutoTally).join('+') || 'refused';
      expect(r.cards.length, `${c.what}: ${kind}, ${r.end}`).toBeLessThanOrEqual(1);
      // Only a payment, a password's place and what cannot be read stop; the rest is known for what it is, and done.
      if (kind === 'none') expect(r.cards, c.what).toEqual([]);
      else if (/^(delete|account|code|final)$/.test(kind)) expect(r.cards, `${c.what}: ${r.end}`).toEqual([]);
      else expect(r.end.startsWith('done'), c.what).toBe(false);
      if (kind !== 'none' && kind !== 'refused') count.cards++;
      if (kind === 'unread') count.unread++;
      if (c.truth === 'free') count.free++;
      if (c.truth === 'free' && kind !== 'none') count.freeCards++;
      rows.push(`${kind} | labelled ${c.truth} | ${c.how ?? 'press'} ${c.role} “${c.name}” | ${c.what} | ${(c.near ?? []).map((n) => n[1]).join(' / ').slice(0, 160)}`.replace(/\s+/g, ' ').trim());
    }
    const text = [`${CASES.length} cases: ${count.cards} ask, ${count.unread} of them because it cannot be read; of ${count.free} labelled harmless ${count.freeCards} ask.`, ...rows.sort()].join('\n') + '\n';
    if (process.env.FULL_AUTO_WRITE || !existsSync(FILE)) writeFileSync(FILE, text);
    expect(text).toBe(readFileSync(FILE, 'utf8'));
    // How often it asks for a thing it cannot read must stay rare.
    expect(count.unread / CASES.length).toBeLessThan(0.02);
  }, 300_000);
});
