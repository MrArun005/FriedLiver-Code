// The owner's rule for Full auto (2026-12-25) is for a chat on Full auto with friedliver.system.fullAutoAllowed on, and for that
// alone. Every labelled step of the risk cases, in every other mode, with every word an agent may give: the same cards, in the
// same words, let go by the same hand as before the rule (fixtures/otherModes.json, written at fa50c42 by OTHER_MODES_WRITE=1).
// Written anew on 2026-12-25 for two of the 1,273 steps alone, compared line by line: "Enter PIN to pay" and "mPIN to approve
// payment" had a card and are refused now, in every mode.
// And on 2026-12-30, when the rule was merged with the faster acting layer: against that layer before the merge, the same two alone.
// And later that day, when a text is read to 1,000 characters, not 160: compared line by line in all 28, one step alone differs,
// "AWS EC2 terminate dialog", whose card shows more of the dialog's own sentence. As many cards as before.
// And on 2026-12-31: no card differs in any of the 28; only what the agent is told with Do it about a sign-in (it goes on after the password).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { caseDesk, chatIn, control, type Mode } from './helpers/autoDesk';
import { RISK_ATTACKS } from './riskAttacks';
import { RISK_ATTACKS_2 } from './riskAttacks2';
import { RISK_CASES as ATTACKS_3 } from './riskAttacks3';
import { RISK_CASES as ATTACKS_4 } from './riskAttacks4';
import { RISK_CASES as BLIND_1 } from './riskBlind';
import { RISK_CASES as BLIND_2 } from './riskBlind2';
import { RISK_CASES as BLIND_3 } from './riskBlind3';
import { RISK_CASES as BLIND_4 } from './riskBlind4';
import { RISK_CASES as BLIND_5 } from './riskBlind5';
import { RISK_CASES } from './riskCases';

const ALL = [...RISK_CASES, ...BLIND_1, ...BLIND_2, ...BLIND_3, ...BLIND_4, ...BLIND_5, ...RISK_ATTACKS, ...RISK_ATTACKS_2, ...ATTACKS_3, ...ATTACKS_4];
const MODES: Record<string, Mode> = {
  Careful: { approval: 'ask', fullAutoAllowed: true, appControl: 'careful' },
  'Do it': { approval: 'ask', fullAutoAllowed: true, appControl: 'doit' },
  'Do it, edits on their own': { approval: 'edits', fullAutoAllowed: true, appControl: 'doit' },
  'Full auto that may not use the computer': { approval: 'full', fullAutoAllowed: false, appControl: 'careful' },
  'Full auto whose new words nobody confirmed': { approval: 'full', fullAutoAllowed: true, appControl: 'careful' },
  'the same with hands-free on': { approval: 'full', fullAutoAllowed: true, appControl: 'doit', handsFree: true },
  'the same with Do it': { approval: 'full', fullAutoAllowed: false, appControl: 'doit' },
};
const FILE = path.join(__dirname, 'fixtures', 'otherModes.json');
const WRITE = !!process.env.OTHER_MODES_WRITE;
const kept: Record<string, { cards: number; digest: string }> = WRITE ? {} : JSON.parse(readFileSync(FILE, 'utf8'));

describe('every mode but Full auto is as it was, card for card', () => {
  for (const [name, mode] of Object.entries(MODES))
    for (const effect of [undefined, 'read_only', 'reversible', 'irreversible'])
      it(`${name}, the agent says ${effect ?? 'nothing'}`, async () => {
        const lines: string[] = [];
        let cards = 0;
        for (const c of ALL) {
          const { desk, call } = caseDesk(c, effect);
          const r = await chatIn(mode, control(desk)).call(call);
          cards += r.cards.length;
          lines.push(JSON.stringify([c.what, r.cards.map(({ requestId: _id, at: _at, ...x }) => x), r.end.split('\n')[0], r.history.map((h) => [h.by, h.summary]), r.notices]));
        }
        const now = { cards, digest: createHash('sha256').update(lines.join('\n')).digest('hex') };
        if (WRITE) kept[`${name} ${effect}`] = now;
        else expect(now).toEqual(kept[`${name} ${effect}`]);
      }, 120_000);
  it.runIf(WRITE)('is written down', () => writeFileSync(FILE, `${JSON.stringify(kept, null, 2)}\n`));
});
