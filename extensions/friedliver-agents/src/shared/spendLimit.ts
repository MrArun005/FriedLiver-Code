// Hands-free's spending limit (owner, 2026-12-18: "Hey Jarvis" may pay up to a limit set once with a click, never
// raised by voice). A step that spends money goes without the press-and-hold only when all of these hold: hands-free
// is on, the person asked for it in their own words (the second check), the price is plain (on the button itself, or
// right after "Total" / "Amount due"), it is in the limit's currency, and it fits both the per-purchase and the per-day
// amounts. Anything else asks on screen as before. Pure, for the host and the tests.
import { readable } from './readText';

export interface SpendLimit {
  /** ISO code: USD, INR, EUR, GBP, AUD, CAD, JPY. */
  currency: string;
  /** The most one purchase may be. */
  perPurchase: number;
  /** The most all purchases may come to in a day (the last 24 hours). */
  perDay: number;
}

export const SPEND_CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'AUD', 'CAD', 'JPY'] as const;

/** A price in a currency. */
export interface Amount {
  amount: number;
  currency: string;
}

const SIGN = /^(?:[$€£₹¥]|rs\.?|inr|usd|eur|gbp|aud|cad|jpy)\s?/i;
const AFTER = /\s?(?:inr|usd|eur|gbp|aud|cad|jpy|rupees?|dollars?|euros?|pounds?)$/i;
/** A currency sign or code before the number, or a code or the currency's name after it; nothing else. */
const PRICE_ONLY = /^(?:(?:[$€£₹¥]|\b(?:rs\.?|inr|usd|eur|gbp|aud|cad|jpy)\s?)\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?(?:inr|usd|eur|gbp|aud|cad|jpy|rupees?|dollars?|euros?|pounds?))$/i;
const PRICE = /(?:[$€£₹¥]|\b(?:rs\.?|inr|usd|eur|gbp|aud|cad|jpy)\s?)\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:inr|usd|eur|gbp|aud|cad|jpy|rupees?|dollars?|euros?|pounds?)\b/gi;
const TOTAL = /\b(order total|grand total|total|amount (?:due|payable|to pay)|you pay|due today)\b/i;

const CODE: Record<string, string> = {
  $: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR', '¥': 'JPY', rs: 'INR', 'rs.': 'INR',
  rupee: 'INR', rupees: 'INR', dollar: 'USD', dollars: 'USD', euro: 'EUR', euros: 'EUR', pound: 'GBP', pounds: 'GBP',
};

/** "₹9,028" → 9028 INR; "$12.50" → 12.5 USD ($ is read as US dollars); "40 euros" → 40 EUR. Undefined when unclear. */
export function parseAmount(price: string): Amount | undefined {
  const p = price.trim();
  if (!PRICE_ONLY.test(p)) return undefined;
  const before = SIGN.exec(p)?.[0].trim().toLowerCase();
  const after = AFTER.exec(p)?.[0].trim().toLowerCase();
  const word = before ?? after ?? '';
  const currency = CODE[word] ?? word.toUpperCase();
  const amount = Number(p.replace(SIGN, '').replace(AFTER, '').replace(/,/g, ''));
  return Number.isFinite(amount) && amount > 0 ? { amount, currency } : undefined;
}

const flat = (s: string) => readable(s).replace(/\s+/g, ' ').trim();

/**
 * The price a pay button pays, only where it is plain: the one price on the button itself, else the one price right
 * after a total in the words around it. Two different prices in that place, or only a price somewhere on the page
 * (an item, a delivery fee, "save $5"), is unclear: undefined, and the step asks.
 */
export function paidPrice(label: string, around: string): string | undefined {
  const own = [...new Set(flat(label).match(PRICE) ?? [])];
  if (own.length) return own.length === 1 ? own[0].trim() : undefined;
  const text = flat(around);
  const total = TOTAL.exec(text);
  if (!total) return undefined;
  // The price that follows the total word, before the next sentence or field.
  const after = text.slice(total.index + total[0].length, total.index + total[0].length + 40);
  return after.match(PRICE)?.[0]?.trim();
}

/** A limit as stored in the user's settings, or undefined when it is off or not a sensible limit. */
export function spendLimitOf(value: unknown): SpendLimit | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const currency = typeof v.currency === 'string' ? v.currency.toUpperCase() : '';
  const perPurchase = Number(v.perPurchase);
  const perDay = Number(v.perDay);
  if (!(SPEND_CURRENCIES as readonly string[]).includes(currency)) return undefined;
  if (!(perPurchase > 0) || !(perDay > 0) || !Number.isFinite(perPurchase) || !Number.isFinite(perDay)) return undefined;
  return { currency, perPurchase, perDay };
}

/** What was spent this way, when: kept for a day. */
export interface Spent {
  at: number;
  amount: number;
  currency: string;
}

export const SPEND_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether `price` may be paid without the press-and-hold: in the limit's currency, at most the per-purchase amount,
 * and with what was spent in the last 24 hours (in that currency) at most the per-day amount. Returns the amount to
 * record, or a reason it asks.
 */
export function withinSpend(price: string | undefined, limit: SpendLimit | undefined, spent: Spent[], now: number): { ok: Amount } | { asks: string } {
  if (!limit) return { asks: 'No spending limit is set.' };
  const paid = price ? parseAmount(price) : undefined;
  if (!paid) return { asks: 'The price is not plain on the button or after the total.' };
  if (paid.currency !== limit.currency) return { asks: `The price is in ${paid.currency}; the spending limit is in ${limit.currency}.` };
  if (paid.amount > limit.perPurchase) return { asks: `${price} is over the ${limit.currency} ${limit.perPurchase} limit for one purchase.` };
  const today = spent.filter((s) => s.currency === limit.currency && now - s.at < SPEND_DAY_MS).reduce((sum, s) => sum + s.amount, 0);
  if (today + paid.amount > limit.perDay) return { asks: `With ${limit.currency} ${today} paid today, ${price} goes over the ${limit.currency} ${limit.perDay} limit for a day.` };
  return { ok: paid };
}
