// What hands-free paid within the spending limit in the last day (shared/spendLimit.ts), in one small file every
// FriedLiver window reads, so two windows cannot each spend the day's amount. Read on each purchase, never cached.
// A file that cannot be read counts as more than any limit: nothing pays without the hold until it can be read again.
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SPEND_DAY_MS, type Spent } from '../shared/spendLimit';

export const SPENT_FILE = 'hands-free-spent.json';

const valid = (s: unknown): s is Spent =>
  !!s && typeof s === 'object' && Number.isFinite((s as Spent).at) && Number.isFinite((s as Spent).amount) && (s as Spent).amount > 0 && typeof (s as Spent).currency === 'string';

/** The last day's purchases. A file that is there but unreadable gives one entry of Infinity in every currency. */
export function readSpent(file: string, now = Date.now()): Spent[] {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    return blocked(now);
  }
  try {
    const all: unknown = JSON.parse(text);
    if (!Array.isArray(all)) return blocked(now);
    return all.filter(valid).filter((s) => now - s.at < SPEND_DAY_MS && s.at <= now + 60_000);
  } catch {
    return blocked(now);
  }
}

const blocked = (now: number): Spent[] => ['USD', 'INR', 'EUR', 'GBP', 'AUD', 'CAD', 'JPY'].map((currency) => ({ at: now, amount: Infinity, currency }));

/** Adds a purchase (and drops those older than a day): written whole, readable by the user only. */
export function addSpent(file: string, spent: Spent, now = Date.now()): void {
  const kept = readSpent(file, now).filter((s) => Number.isFinite(s.amount));
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, JSON.stringify([...kept, spent]), { mode: 0o600 });
  renameSync(part, file);
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows: the file is in the user's own folder.
  }
}
