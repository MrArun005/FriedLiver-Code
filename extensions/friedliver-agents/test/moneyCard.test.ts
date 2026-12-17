// The disguised-payment card (owner, 2026-12-16): a vaguely named "Continue" judged as money by the words around it
// ("Order total ₹2,499"), in app control and in the built-in browser, is the same red press-and-hold card as an
// explicit Pay. Drawn on a tiny stand-in DOM (just what Preact touches, with events): its look, and that a click, a
// tap of Enter or a let-go-early hold allows nothing; only the full hold does.
import { createElement as h } from 'preact';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_MS } from '../src/shared/hold';
import type { BridgeItem, ChatView } from '../src/shared/model';
import { moneyPrice, moneySummary } from '../src/shared/moneyCard';

type Listener = (this: Node_, e: unknown) => unknown;
class Node_ {
  childNodes: Node_[] = [];
  parentNode: Node_ | null = null;
  listeners = new Map<string, Listener>();
  constructor(
    public nodeType: number,
    public localName: string,
    public data = '',
  ) {}
  get nodeName() {
    return this.localName.toUpperCase();
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): Node_ | null {
    const s = this.parentNode?.childNodes;
    return s ? (s[s.indexOf(this) + 1] ?? null) : null;
  }
  ownerDocument = undefined as unknown;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  attributes = new Map<string, string>();
  style = { cssText: '', setProperty() {} };
  insertBefore(n: Node_, ref: Node_ | null) {
    n.remove();
    n.parentNode = this;
    const at = ref ? this.childNodes.indexOf(ref) : -1;
    if (at < 0) this.childNodes.push(n);
    else this.childNodes.splice(at, 0, n);
    return n;
  }
  appendChild(n: Node_) {
    return this.insertBefore(n, null);
  }
  remove() {
    const p = this.parentNode;
    if (p) p.childNodes.splice(p.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }
  setAttribute(k: string, v: string) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k: string) {
    return this.attributes.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attributes.delete(k);
  }
  addEventListener(name: string, fn: Listener) {
    this.listeners.set(name, fn);
  }
  removeEventListener(name: string) {
    this.listeners.delete(name);
  }
  /** Fires an event at this node and up through its parents, as a browser would bubble it. */
  fire(type: string, more: Record<string, unknown> = {}) {
    const e = { type, button: 0, repeat: false, defaultPrevented: false, preventDefault() {}, stopPropagation() {}, target: this, ...more };
    this.listeners.get(type)?.call(this, e);
    for (let n = this.parentNode; n; n = n.parentNode) n.listeners.get(type)?.call(n, e);
  }
  get textContent(): string {
    return this.nodeType === 3 ? this.data : this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.childNodes = [];
    if (v) this.appendChild(new Node_(3, '#text', v));
  }
  all(cls: string): Node_[] {
    const out: Node_[] = [];
    const walk = (n: Node_) => {
      if ((n.attributes.get('class') ?? '').split(' ').includes(cls)) out.push(n);
      n.childNodes.forEach(walk);
    };
    this.childNodes.forEach(walk);
    return out;
  }
}

const posted: unknown[] = [];
let render: typeof import('preact').render;
let act: typeof import('preact/test-utils').act;
let Card: typeof import('../src/webview/approval').ApprovalCard;

beforeAll(async () => {
  const doc = {
    createElementNS: (_ns: string, tag: string) => new Node_(1, tag),
    createElement: (tag: string) => new Node_(1, tag),
    createTextNode: (text: string) => new Node_(3, '#text', text),
    addEventListener() {},
    removeEventListener() {},
    getElementById: () => null,
  };
  Object.assign(globalThis, {
    document: doc,
    window: Object.assign(globalThis, { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) }),
    acquireVsCodeApi: () => ({ postMessage: (m: unknown) => posted.push(m), getState: () => undefined, setState() {} }),
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0),
    cancelAnimationFrame: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
  });
  ({ render } = await import('preact'));
  ({ act } = await import('preact/test-utils'));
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

function draw(item: BridgeItem) {
  const root = new Node_(1, 'div');
  act(() => render(h(Card, { item, chat, on: true }), root as unknown as Element));
  const section = root.all('apv')[0];
  const hold = root.all('fl-btn--hold');
  return { root, section, hold };
}
const allowed = () => posted.filter((m) => (m as { type?: string; answer?: string }).type === 'bridge' && (m as { answer: string }).answer !== 'deny');

describe('the disguised-payment card', () => {
  for (const [name, item] of Object.entries(CASES))
    it(`${name}: red, careful, one hold button, nothing that allows another way`, () => {
      const { root, section, hold } = draw(item);
      expect(section.getAttribute('data-tone')).toBe('careful');
      expect(section.getAttribute('data-risk')).toBe('careful');
      expect(hold).toHaveLength(1);
      expect(hold[0].getAttribute('class')).toContain('fl-btn--danger');
      expect(hold[0].getAttribute('aria-label')).toBe('Press and hold to allow');
      expect(root.textContent).toContain('Places an order or pays');
      expect(root.textContent).toContain('once only');
      // No "Allow" button that allows on a click, no "Go now" or "When I'm idle".
      expect(root.all('fl-btn--primary')).toHaveLength(0);
      expect(root.textContent).not.toMatch(/Go now|When I.m idle|for this chat|Always allow/);
      render(null, root as unknown as Element);
    });

  it('a click, a tap of Enter or Space, or a hold let go early allows nothing; the full hold allows once', () => {
    for (const item of Object.values(CASES)) {
      posted.length = 0;
      const { root, hold } = draw(item);
      const b = hold[0];
      // A click: down and straight up.
      act(() => b.fire('pointerdown'));
      act(() => b.fire('pointerup'));
      act(() => b.fire('click'));
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      // Enter and Space, tapped.
      for (const key of ['Enter', ' ']) {
        act(() => b.fire('keydown', { key }));
        act(() => b.fire('keyup', { key }));
        act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      }
      // Held, but let go at 90%, or the pointer left the button.
      act(() => b.fire('pointerdown'));
      act(() => void vi.advanceTimersByTime(HOLD_MS * 0.9));
      act(() => b.fire('pointerup'));
      act(() => b.fire('keydown', { key: 'Enter' }));
      act(() => void vi.advanceTimersByTime(HOLD_MS * 0.9));
      act(() => b.fire('pointerleave'));
      act(() => b.fire('keyup', { key: 'Enter' }));
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      // A held key's auto-repeat does not restart or finish it.
      act(() => b.fire('keydown', { key: 'Enter' }));
      act(() => void vi.advanceTimersByTime(HOLD_MS / 2));
      act(() => b.fire('keydown', { key: 'Enter', repeat: true }));
      act(() => b.fire('keyup', { key: 'Enter' }));
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      expect(allowed()).toEqual([]);
      // Held to the end: allowed, once.
      act(() => b.fire('pointerdown'));
      expect(b.getAttribute('data-holding')).toBe('');
      act(() => void vi.advanceTimersByTime(HOLD_MS));
      expect(allowed()).toEqual([{ type: 'bridge', requestId: 'r1', answer: 'allow' }]);
      render(null, root as unknown as Element);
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

  it('on the card: the line first, the reason, the page\'s words only behind "Details"', () => {
    const page = 'Click button “Book on EaseMyTrip” on www.kayak.co.in on a page that says “EaseMyTrip ₹9,028 Economy Free cancellation …”';
    for (const item of [
      bridge({ text: page, money: true, moneyLine: 'Book · ₹9,028 · EaseMyTrip', guard: 'This spends money: asked every time, in every mode.', always: 'https://www.kayak.co.in' }),
      bridge({ tool: 'system_ui_act', target: { system: 'Google Chrome' }, text: page, money: true, moneyLine: 'Book · ₹9,028 · EaseMyTrip', guard: 'This spends money: you decide.' }),
    ]) {
      const { root } = draw(item);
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
      expect(root.textContent.split(page)).toHaveLength(2);
      render(null, root as unknown as Element);
    }
  });
});
