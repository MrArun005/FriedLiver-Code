// The red money card's first line (a tester's run, 2026-12-17: the card showed a dump of the page's text). Built from
// the control and its nearest context: "<button words> · <price> · <site or merchant>", e.g. "Book · ₹9,028 ·
// EaseMyTrip". The page's words stay on the card, behind "Details". Pure, for the host and the tests.
import { readable } from './readText';

/** A price as written: a currency sign or code before the number, or a code or the currency in words after it. */
const PRICE = /(?:[$€£₹¥₩]|\b(?:rs\.?|inr|usd|eur|gbp|aud|cad|jpy)\s?)\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:inr|usd|eur|gbp|aud|cad|jpy|rupees?|dollars?|euros?|pounds?)\b/gi;
/** Words that say which price is the one paid: a total, the amount due. */
const TOTAL = /\b(order total|grand total|total|amount (?:due|payable|to pay)|you pay|pay(?:able)?|due today|price)\b/i;
/** "Book on EaseMyTrip", "Pay with PayPal", "Continue to Stripe": the merchant the button names. */
const MERCHANT = /\s+(?:on|at|with|via|through|to)\s+([A-Z0-9][\w.&'’-]*(?:\s+[A-Z0-9][\w.&'’-]*){0,2})\s*$/;

const flat = (s: string) => readable(s).replace(/\s+/g, ' ').trim();
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** The price meant: one on the button itself, else the one after a total in the words around it, else the first there. */
export function moneyPrice(label: string, around: string): string | undefined {
  const own = flat(label).match(PRICE)?.[0];
  if (own) return own.trim();
  const text = flat(around);
  const total = TOTAL.exec(text);
  if (total) {
    const after = text.slice(total.index).match(PRICE)?.[0];
    if (after) return after.trim();
  }
  return text.match(PRICE)?.[0]?.trim();
}

/** A site for people: "https://www.apple.com/shop/checkout" → "apple.com"; '' when there is none. */
function siteName(site: string | undefined): string {
  if (!site) return '';
  const host = site.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#:]/)[0].toLowerCase();
  return host.replace(/^www\./, '');
}

/**
 * "<button words> · <price> · <site or merchant>": the button's own words (without a price or the merchant it names),
 * the price it pays, and who is paid (the merchant the button names, else the site). Parts that are not known are
 * left out; the button's words are always there ("this button" when it has none).
 */
export function moneySummary(input: { label: string; around?: string; site?: string }): string {
  let words = flat(input.label);
  const price = moneyPrice(words, input.around ?? '');
  words = words.replace(PRICE, ' ').replace(/\s*[·|,–—-]\s*$/, '').replace(/\s+/g, ' ').trim();
  let merchant = '';
  const m = MERCHANT.exec(words);
  if (m && m.index > 0) {
    merchant = m[1];
    words = words.slice(0, m.index).trim();
  }
  const who = merchant || siteName(input.site);
  return [clip(words || 'this button', 60), price, clip(who, 40)].filter(Boolean).join(' · ');
}
