// No red money card for what spends nothing (a tester's -22 run: "Sort order", "Order history", "Book a demo" and
// downloads came up as payments), and the real ones stay red.
import { describe, expect, it } from 'vitest';
import { aroundRisk, controlRisk, isVagueControl, webRisk } from '../src/shared/appControlMode';
import { browserRisk } from '../src/shared/risk';

const click = (label: string, around: string) => webRisk('browser_click', { label, around });
const SHOP = 'Your basket · 2 items · Subtotal ₹2,399 · Delivery ₹100 · Order total ₹2,499 · Place order';

describe('not money', () => {
  it('sorting and order history, on a shop page with prices all around', () => {
    for (const label of ['Sort order', 'Sort by price', 'Order history', 'Your order history', 'Track order', 'Order details']) {
      expect(controlRisk(label), label).toBe('none');
      expect(isVagueControl(label), label).toBe(false);
      expect(click(label, SHOP), label).toBe('none');
    }
  });

  it('booking a demo, a call or a meeting, with no price or checkout around', () => {
    const page = 'See FriedLiver in action · Talk to our team · Book a demo · Pick a time that suits you';
    for (const label of ['Book a demo', 'Book a call', 'Book a meeting', 'Book your free consultation']) {
      expect(controlRisk(label), label).toBe('none');
      expect(click(label, page), label).toBe('none');
      expect(aroundRisk(page, label), label).toBe('none');
    }
  });

  it('"New transfer" opens an empty form, on a bank\'s page too; what sends the money still asks', () => {
    const bank = 'Practice bank · Balance £1,204.50 · Add a payee · New transfer';
    for (const label of ['New transfer', 'New payment', 'New order', 'Create a new transfer', 'New money transfer']) {
      expect(controlRisk(label), label).toBe('none');
      expect(click(label, bank), label).toBe('none');
      expect(browserRisk('browser_click', ` "${label}"`).tone, label).toBe('review');
    }
    for (const label of ['Transfer', 'Transfer now', 'Confirm new transfer', 'Send new payment', 'New transfer £45.50', 'Pay new order', 'Place new order']) expect(controlRisk(label), label).not.toBe('none');
    expect(controlRisk('Transfer now')).toBe('money');
    expect(controlRisk('New transfer £45.50')).toBe('money');
    expect(browserRisk('browser_click', '"Transfer now"').tone).toBe('careful');
    expect(browserRisk('browser_click', '"Make new transfer now"').tone).toBe('careful');
    expect(webRisk('browser_click', { label: 'New payment', around: 'Card number', paymentForm: true })).toBe('money');
  });

  it('"Review" shows the details before anything is sent; "Review and pay" and the button after it still ask', () => {
    const form = 'New transfer · To · Amount · Reference';
    for (const label of ['Review', 'Review order', 'Review your transfer', 'Review details']) {
      expect(controlRisk(label), label).toBe('none');
      expect(click(label, form), label).toBe('none');
    }
    for (const label of ['Review and pay', 'Review & place order', 'Review order ₹2,499', 'Pay']) expect(controlRisk(label), label).toBe('money');
    for (const said of ['Pressing this places your order and charges £49.00', 'Last step. Your order is placed and shown to you. Total ₹4,999']) for (const label of ['Review', 'Review order']) expect(click(label, said), `${label}: ${said}`).toBe('money');
    for (const label of ['Continue', 'Confirm', 'Next']) expect(click(label, form), label).toBe('money');
    expect(webRisk('browser_click', { label: 'Review', around: 'Card number', paymentForm: true })).toBe('money');
  });

  it('a page that speaks of paying or sending makes a form\'s button ask, in any words, however long its name', () => {
    for (const [label, page] of [
      ['Review order', 'This will place your order. Total £49'], ['Review order', 'Click to place your order'], ['Review order', 'If you press this, you pay £49'],
      ['Review order', 'When you click Review order we will charge your card £49'], ['Review order', 'Tapping here completes your purchase'],
      ['Review order', 'You pay £49 now. No further confirmation.'], ['Review order', 'Mit dem Klick bestellen Sie zahlungspflichtig'], ['Review', 'Pay now £49'],
      ['New order', 'One-click ordering is on: this button places the order'], ['New transfer', 'One tap sends the money'], ['New purchase', 'Buy instantly with your saved card'],
      ['New subscription', 'By subscribing you agree to pay £9.99 per month'], ['New deposit', '£500 will be moved from your account at once'],
      ['Create a new bank transfer', 'Your transfer will be sent immediately. £500 to Ann'],
    ] as const) expect(click(label, page), `${label}: ${page}`).toBe('money');
  });

  it('a download is never a payment, invoices and receipts included', () => {
    for (const label of ['Download', 'Download invoice', 'Download receipt', 'Export to CSV', 'Print receipt'])
      expect(click(label, 'Invoice #4411 · Amount paid ₹2,499 · Payment method UPI'), label).toBe('none');
  });
});

describe('a product title that only mentions a money word', () => {
  it('is a link to a page, not a payment (CI, a real Amazon search)', () => {
    for (const label of [
      'Silkland USB C Monitor Display Cable 3.3FT, 8K@30Hz, 4K@144Hz 5K 60Hz Video | 20Gbps USB C Data Transfer Cable, 240W PD Charging, USB 3.2 Gen 2x2 for iPhone 18',
      'Amazon Basics 12 Gauge Speaker Wire Copper Cable for Home Theater 100 Feet',
      'Weller Soldering Station Replacement Tip Set for WE1010 Iron, 5 Pieces',
    ])
      expect(controlRisk(label), label).toBe('none');
  });

  it('still spends when it starts with the money word, says a checkout anywhere, or shows a price', () => {
    expect(controlRisk('Buy now with 1-Click and get it delivered tomorrow to your home')).toBe('money');
    expect(controlRisk('I have read the terms and want to place my order now please')).toBe('money');
    expect(controlRisk('Go ahead and proceed to checkout with the two items in your cart')).toBe('money');
    expect(controlRisk('USB C Data Transfer Cable 2 metres braided nylon for phones ₹499')).toBe('money');
    expect(controlRisk('Transfer money')).toBe('money');
  });
});

describe('still money: the red hold', () => {
  it('Book on EaseMyTrip with the fare, Place order, Pay, Continue under the total', () => {
    expect(click('Book on EaseMyTrip', 'EaseMyTrip · ₹9,028 · Economy')).toBe('money');
    expect(controlRisk('Place order')).toBe('money');
    expect(controlRisk('Pay')).toBe('money');
    expect(controlRisk('Pay ₹2,499')).toBe('money');
    expect(click('Continue', SHOP)).toBe('money');
    expect(controlRisk('Buy now')).toBe('money');
  });

  it('booking a demo where a price or a checkout is around it', () => {
    expect(click('Book a demo', 'Pro plan · $49 per seat · Book a demo · Checkout')).toBe('money');
    expect(controlRisk('Book a demo for ₹999')).toBe('money');
  });
});
