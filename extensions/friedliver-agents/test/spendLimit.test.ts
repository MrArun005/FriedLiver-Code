import { describe, expect, it } from 'vitest';
import { paidPrice, parseAmount, spendLimitOf, withinSpend, SPEND_DAY_MS } from '../src/shared/spendLimit';

const limit = { currency: 'INR', perPurchase: 2000, perDay: 5000 };
const now = 1_766_000_000_000;

describe('the price a pay button pays', () => {
  it('reads a price with its currency', () => {
    expect(parseAmount('₹9,028')).toEqual({ amount: 9028, currency: 'INR' });
    expect(parseAmount('Rs. 499')).toEqual({ amount: 499, currency: 'INR' });
    expect(parseAmount('$12.50')).toEqual({ amount: 12.5, currency: 'USD' });
    expect(parseAmount('40 euros')).toEqual({ amount: 40, currency: 'EUR' });
    expect(parseAmount('USD 20')).toEqual({ amount: 20, currency: 'USD' });
    expect(parseAmount('20')).toBeUndefined();
    expect(parseAmount('about $20')).toBeUndefined();
    expect(parseAmount('$0')).toBeUndefined();
  });

  it('is the one price on the button, else the one right after the total; anything else is unclear', () => {
    expect(paidPrice('Pay ₹499', 'Delivery ₹40 Total ₹539')).toBe('₹499');
    expect(paidPrice('Place order', 'Item ₹499 Delivery ₹40 Order total ₹539 Place order')).toBe('₹539');
    expect(paidPrice('Pay', 'Amount due: $12.50')).toBe('$12.50');
    // Two prices on the button, or none near a total: asks.
    expect(paidPrice('Pay ₹499 or ₹999', '')).toBeUndefined();
    expect(paidPrice('Buy now', 'Save $5 today, only $95')).toBeUndefined();
    expect(paidPrice('Buy now', 'Total')).toBeUndefined();
  });
});

describe('the spending limit', () => {
  it('is set only with a known currency and two amounts', () => {
    expect(spendLimitOf({ currency: 'inr', perPurchase: 2000, perDay: 5000 })).toEqual(limit);
    expect(spendLimitOf(undefined)).toBeUndefined();
    expect(spendLimitOf({ currency: 'BTC', perPurchase: 1, perDay: 1 })).toBeUndefined();
    expect(spendLimitOf({ currency: 'USD', perPurchase: -1, perDay: 10 })).toBeUndefined();
    expect(spendLimitOf({ currency: 'USD', perPurchase: 10, perDay: 'lots' })).toBeUndefined();
    expect(spendLimitOf({ currency: 'USD', perPurchase: Infinity, perDay: Infinity })).toBeUndefined();
  });

  it('pays within one purchase and the day, in the same currency; asks otherwise', () => {
    expect(withinSpend('₹1,500', limit, [], now)).toEqual({ ok: { amount: 1500, currency: 'INR' } });
    expect(withinSpend('₹2,001', limit, [], now)).toHaveProperty('asks');
    expect(withinSpend('$10', limit, [], now)).toHaveProperty('asks');
    expect(withinSpend(undefined, limit, [], now)).toHaveProperty('asks');
    expect(withinSpend('₹100', undefined, [], now)).toHaveProperty('asks');
    const spent = [
      { at: now - 1000, amount: 2000, currency: 'INR' },
      { at: now - 2000, amount: 2000, currency: 'INR' },
    ];
    expect(withinSpend('₹1,000', limit, spent, now)).toEqual({ ok: { amount: 1000, currency: 'INR' } });
    expect(withinSpend('₹1,001', limit, spent, now)).toHaveProperty('asks');
    // A day later those no longer count; another currency never does.
    expect(withinSpend('₹2,000', limit, spent, now + SPEND_DAY_MS)).toHaveProperty('ok');
    expect(withinSpend('₹2,000', limit, [{ at: now, amount: 9999, currency: 'USD' }], now)).toHaveProperty('ok');
  });
});
