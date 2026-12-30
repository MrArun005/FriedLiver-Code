// The disguised-payment card (owner, 2026-12-16): a vaguely named "Continue" judged as money by the words around it
// ("Order total ₹2,499"), in app control and in the built-in browser, is the same red press-and-hold card as an
// explicit Pay. Drawn by React on a page of its own: its look, and that a click, a
// tap of Enter or a let-go-early hold allows nothing; only the full hold does.
import { act, createElement as h } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_MS } from '../src/shared/hold';
import type { BridgeItem, ChatView } from '../src/shared/model';
import { moneyPrice, moneySummary } from '../src/shared/moneyCard';
import { fire, mount, openPage, posted } from './dom';

let Card: typeof import('../src/webview/approval').ApprovalCard;

beforeAll(async () => {
  openPage();
  ({ ApprovalCard: Card } = await import('../src/webview/approval'));
});

beforeEach(() => {
  posted.length = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const chat = { id: 'chat-1', cwd: '/w', agent: 'claude', label: 'Claude' } as ChatView;
const bridge = (over: Partial<BridgeItem>): BridgeItem => ({ kind: 'bridge', requestId: 'r1', tool: 'browser_click', target: { browser: true }, text: '', state: 'awaiting', once: true, final: true, ...over });
const CASES: Record<string, BridgeItem> = {
  'browser: "Continue" under the order total': bridge({ text: 'Click button “Continue” on shop.test on a page that says “Order total ₹2,499”', money: true, guard: 'This spends money: asked every time, in every mode.' }),
  'browser: an explicit Pay': bridge({ text: 'Click button “Pay ₹2,499 now” on shop.test', money: true }),
  'app control: "Continue" under the order total': bridge({ tool: 'system_ui_act', target: { system: 'Safari' }, text: 'Press button “Continue” on a page that says “Order total ₹2,499”', money: true }),
  'app control: an explicit Pay, while you work (the screen step)': bridge({ tool: 'system_ui_act', target: { system: 'Safari' }, text: 'Press button “Pay £49”', money: true, screen: true }),
};

async function draw(item: BridgeItem) {
  const root = await mount(h(Card, { item, chat, on: true }));
  const section = root.all('apv')[0];
  const hold = root.all('fl-btn--hold');
  return { root, section, hold };
}
const allowed = () => posted.filter((m) => (m as { type?: string; answer?: string }).type === 'bridge' && (m as { answer: string }).answer !== 'deny');

describe('the disguised-payment card', () => {
  for (const [name, item] of Object.entries(CASES))
    it(`${name}: red, careful, one hold button, nothing that allows another way`, async () => {
      const { root, section, hold } = await draw(item);
      expect(section.getAttribute('data-tone')).toBe('careful');
      expect(section.getAttribute('data-risk')).toBe('careful');
      expect(hold).toHaveLength(1);
      expect(hold[0].getAttribute('class')).toContain('fl-btn--danger');
      expect(hold[0].getAttribute('aria-label')).toBe('Press and hold to allow');
      expect(root.text()).toContain('Places an order or pays');
      expect(root.text()).toContain('once only');
      // No "Allow" button that allows on a click, no "Go now" or "When I'm idle".
      expect(root.all('fl-btn--primary')).toHaveLength(0);
      expect(root.text()).not.toMatch(/Go now|When I.m idle|for this chat|Always allow/);
      root.close();
    });

  it('a click, a tap of Enter or Space, or a hold let go early allows nothing; the full hold allows once', async () => {
    for (const item of Object.values(CASES)) {
      posted.length = 0;
      const { root, hold } = await draw(item);
      const b = hold[0];
      // A click: down and straight up.
      fire(b, 'pointerdown');
      fire(b, 'pointerup');
      fire(b, 'click');
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      // Enter and Space, tapped.
      for (const key of ['Enter', ' ']) {
        fire(b, 'keydown', { key });
        fire(b, 'keyup', { key });
        act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      }
      // Held, but let go at 90%, or the pointer left the button.
      fire(b, 'pointerdown');
      act(() => void vi.advanceTimersByTime(HOLD_MS * 0.9));
      fire(b, 'pointerup');
      fire(b, 'keydown', { key: 'Enter' });
      act(() => void vi.advanceTimersByTime(HOLD_MS * 0.9));
      fire(b, 'pointerleave');
      fire(b, 'keyup', { key: 'Enter' });
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      // A held key's auto-repeat does not restart or finish it.
      fire(b, 'keydown', { key: 'Enter' });
      act(() => void vi.advanceTimersByTime(HOLD_MS / 2));
      fire(b, 'keydown', { key: 'Enter', repeat: true });
      fire(b, 'keyup', { key: 'Enter' });
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      expect(allowed()).toEqual([]);
      // Held to the end: allowed, once.
      fire(b, 'pointerdown');
      expect(b.getAttribute('data-holding')).toBe('');
      act(() => void vi.advanceTimersByTime(HOLD_MS));
      expect(allowed()).toEqual([{ type: 'bridge', requestId: 'r1', answer: 'allow' }]);
      root.close();
    }
  });
});

// A tester's run (2026-12-17): the red card showed a dump of the page's text. It leads with one line now.
describe('the money card\'s first line: "<button words> · <price> · <site or merchant>"', () => {
  it('Kayak: "Book on EaseMyTrip" with the fare around it', () => {
    const around = 'EaseMyTrip · ₹9,028 · Economy · Free cancellation within 24 hours · Cheapest · Air India AI 865 06:00 – 08:10 BOM – DEL nonstop · Book on Cleartrip ₹9,340';
    expect(moneySummary({ label: 'Book on EaseMyTrip', around, site: 'https://www.kayak.co.in' })).toBe('Book · ₹9,028 · EaseMyTrip');
  });

  it('Apple checkout: "Place Order" under the total, the site as the merchant', () => {
    const around = 'Order Summary · Subtotal $1,199.00 · Shipping FREE · Estimated Tax $0.00 · Total $1,199.00 · Pay with Apple Card';
    expect(moneySummary({ label: 'Place Order', around, site: 'https://www.apple.com/shop/checkout?_s=Review' })).toBe('Place Order · $1,199.00 · apple.com');
  });

  it('"Continue" under "Order total ₹2,499": the total, not an item\'s price', () => {
    const around = 'Items ₹2,399 · Delivery ₹100 · Order total ₹2,499 · Pay with UPI';
    expect(moneySummary({ label: 'Continue', around, site: 'https://shop.example.in' })).toBe('Continue · ₹2,499 · shop.example.in');
    expect(moneyPrice('Continue', around)).toBe('₹2,499');
  });

  it('a price on the button is its own; parts not known are left out', () => {
    expect(moneySummary({ label: 'Pay ₹2,499 now', around: 'Total ₹9,999' })).toBe('Pay now · ₹2,499');
    expect(moneySummary({ label: 'Buy now', around: '' })).toBe('Buy now');
    expect(moneySummary({ label: '', around: 'Amount due INR 1,250', site: 'pay.example.com' })).toBe('this button · INR 1,250 · pay.example.com');
  });

  it('on the card: the line first, the reason, the page\'s words only behind "Details"', async () => {
    const page = 'Click button “Book on EaseMyTrip” on www.kayak.co.in on a page that says “EaseMyTrip ₹9,028 Economy Free cancellation …”';
    for (const item of [
      bridge({ text: page, money: true, moneyLine: 'Book · ₹9,028 · EaseMyTrip', guard: 'This spends money: asked every time, in every mode.', always: 'https://www.kayak.co.in' }),
      bridge({ tool: 'system_ui_act', target: { system: 'Google Chrome' }, text: page, money: true, moneyLine: 'Book · ₹9,028 · EaseMyTrip', guard: 'This spends money: you decide.' }),
    ]) {
      const { root } = await draw(item);
      const line = root.all('apv-money');
      expect(line).toHaveLength(1);
      expect(line[0].textContent).toBe('Book · ₹9,028 · EaseMyTrip');
      const body = root.all('apv-bd')[0].textContent;
      expect(body.indexOf('Book · ₹9,028 · EaseMyTrip')).toBeLessThan(body.indexOf('This spends money'));
      // The full text only inside the disclosure, never as the title.
      const details = root.all('apv-details');
      expect(details).toHaveLength(1);
      expect(details[0].localName).toBe('details');
      expect(details[0].textContent).toBe(`Details${page}`);
      expect(root.text().split(page)).toHaveLength(2);
      root.close();
    }
  });
});
