// For tests of what a step does once it was allowed: the person's approval of exactly it (src/host/authority.ts), as
// bridgeRequests.ts gives it. Without it a step that cannot be taken back is refused where it is done.
import type { Prepared } from '../src/host/system';

export const letGo = (p: Prepared): Prepared => {
  p.authorize?.('person');
  return p;
};

/**
 * For tests with a made-up helper whose subject is something else: a window that can be read whole, holding the control
 * of the step (`c`) in a message with someone to go to, a text and a price. Without it such a step is refused, since what
 * it would act on cannot be read (transaction.ts); irreversible.test.ts is about that.
 */
/** `words`: what the page says; as it is, a total to pay, beside which a place that nothing names is asked for. */
export const plainWindow = (c: { role?: unknown; name?: unknown; words?: string } = {}): object => ({
  title: 'Page',
  nodes: [
    { id: '0', role: 'window', name: 'Page' },
    { id: '0.1', role: 'web page', name: 'Page' },
    { id: '0.1.0', role: 'group', name: '' },
    { id: '0.1.0.0', role: 'text field', name: 'To', value: 'sam@example.com' },
    { id: '0.1.0.1', role: 'text area', name: 'Message', value: 'Hello' },
    { id: '0.1.0.2', role: 'text', name: c.words ?? 'Total £12.00' },
    { id: '0.1.0.3', role: String(c.role || 'button'), name: String(c.name ?? 'Go'), focused: true },
  ],
});
/** The reads made to weigh a step (their depth is their own), not the ones an agent asks for. */
export const weighs = (depth: unknown): boolean => Number(depth) === 60 || Number(depth) === 40;
