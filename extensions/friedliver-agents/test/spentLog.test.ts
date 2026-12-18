import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { addSpent, readSpent, SPENT_FILE } from '../src/host/spentLog';
import { SPEND_DAY_MS, withinSpend } from '../src/shared/spendLimit';

const now = 1_766_000_000_000;
const file = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'fl-spent-')), SPENT_FILE);

describe("what hands-free paid today", () => {
  it('adds up across writes and forgets after a day', () => {
    const f = file();
    expect(readSpent(f, now)).toEqual([]);
    addSpent(f, { at: now - SPEND_DAY_MS + 10, amount: 500, currency: 'INR' }, now - SPEND_DAY_MS + 10);
    addSpent(f, { at: now, amount: 700, currency: 'INR' }, now);
    expect(readSpent(f, now).map((s) => s.amount)).toEqual([500, 700]);
    expect(readSpent(f, now + 20).map((s) => s.amount)).toEqual([700]);
  });

  it('a damaged file lets nothing pay without the hold', () => {
    const f = file();
    writeFileSync(f, '{not json');
    const limit = { currency: 'INR', perPurchase: 2000, perDay: 5000 };
    expect(withinSpend('₹1', limit, readSpent(f, now), now)).toHaveProperty('asks');
    writeFileSync(f, '{"a":1}');
    expect(withinSpend('₹1', limit, readSpent(f, now), now)).toHaveProperty('asks');
    // Odd entries are skipped, not trusted.
    writeFileSync(f, JSON.stringify([{ at: now, amount: -50, currency: 'INR' }, { at: now, amount: 'x', currency: 'INR' }]));
    expect(readSpent(f, now)).toEqual([]);
  });
});
