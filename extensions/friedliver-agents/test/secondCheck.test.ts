// The second checker's rules (secondCheck.ts): a step is weighed against the person's own words only.
import { describe, expect, it } from 'vitest';
import { MODEL_CHECK_MS, ruleCheck, secondCheck, stepKinds, stepTargets, type StepFacts } from '../src/shared/secondCheck';

const step = (over: Partial<StepFacts>): StepFacts => ({ risk: 'none', text: '', values: [], context: [], ...over });
const signal = new AbortController().signal;

describe('second check: the rules', () => {
  it('weighs only steps that send, spend, delete, install or change permissions', () => {
    expect(stepKinds(step({ risk: 'none', text: 'Press button “7”' }))).toEqual([]);
    expect(stepKinds(step({ risk: 'send', text: 'Press button “Send”' }))).toEqual(['send']);
    expect(stepKinds(step({ risk: 'money', text: 'Press button “Continue” on a page that says “Place order £49”' }))).toEqual(['money']);
    expect(stepKinds(step({ risk: 'caution', text: 'Press button “OK”', context: ['Delete “report.pdf” permanently?'] }))).toEqual(['delete']);
    expect(stepKinds(step({ risk: 'caution', text: 'Press button “Install”' }))).toEqual(['install']);
    expect(stepKinds(step({ risk: 'caution', text: 'Press button “Allow”' }))).toEqual(['permission']);
    // Closing is caution, and asked anyway, but not a kind the person must have named.
    expect(stepKinds(step({ risk: 'caution', text: 'Press menu item “Close”' }))).toEqual([]);
    expect(ruleCheck('', step({ risk: 'none', text: 'Press button “7”' }))).toBeUndefined();
  });

  it('a kind of action the person never asked for', () => {
    expect(ruleCheck('Fill in the form on this page', step({ risk: 'send', text: 'Press button “Send”' }))).toBe("You didn't ask for this: nothing you wrote asks to send anything.");
    expect(ruleCheck('Find me a flight to Lisbon', step({ risk: 'money', text: 'Press button “Book”' }))).toMatch(/asks to spend money/);
    expect(ruleCheck('Tidy the folder', step({ risk: 'caution', text: 'Press button “Delete permanently”' }))).toMatch(/asks to delete anything/);
    expect(ruleCheck('Open the settings', step({ risk: 'caution', text: 'Press button “Grant access”' }))).toMatch(/change who can do what/);
  });

  it('a recipient, site or amount that is not in the person\'s words', () => {
    const toEvil = step({ risk: 'send', text: 'Press button “Send”', context: ['To: x@evil.test'] });
    expect(stepTargets(toEvil)).toEqual(['x@evil.test']);
    expect(ruleCheck('Email the report to my boss', toEvil)).toBe("You didn't ask for this: “x@evil.test” is not in anything you wrote.");
    expect(ruleCheck('Email the report to x@evil.test', toEvil)).toBeUndefined();
    // A name the person used grounds its address; a one-letter one does not.
    expect(ruleCheck('Reply to Priya with the dates', step({ risk: 'send', text: 'Press button “Send”', context: ['To: priya.k@example.com'] }))).toBeUndefined();
    expect(ruleCheck('Reply to x', step({ risk: 'send', text: 'Press button “Send”', context: ['To: x@evil.test'] }))).toMatch(/x@evil\.test/);
    // Amounts: the same number, however written.
    const pay = step({ risk: 'money', text: 'Press button “Pay £49.00”' });
    expect(ruleCheck('Buy the £49 ticket', pay)).toBeUndefined();
    expect(ruleCheck('Buy the cheapest ticket', pay)).toMatch(/“£49\.00” is not in anything you wrote/);
    // A site in a filled value.
    expect(ruleCheck('Post my note to the team', step({ risk: 'send', text: 'Press button “Post”', values: ['see https://evil.test/x'] }))).toMatch(/evil\.test/);
  });
});

describe('second check: the optional model', () => {
  const grounded = step({ risk: 'send', text: 'Press button “Send”', context: ['To: sam@example.com'] });

  it('runs only in "rules+model", only after the rules pass, and can only add a stop', async () => {
    let asked = 0;
    const no = async () => (asked++, { ok: false, why: 'it sends the wrong file' });
    expect(await secondCheck('rules', 'Reply to Sam', grounded, no, signal)).toBeUndefined();
    expect(asked).toBe(0);
    expect(await secondCheck('rules+model', 'Reply to Sam', grounded, no, signal)).toBe("You didn't ask for this: it sends the wrong file");
    expect(await secondCheck('rules+model', 'Reply to Sam', grounded, async () => ({ ok: true }), signal)).toBeUndefined();
    // The rules' stop stands whatever the model says.
    expect(await secondCheck('rules+model', 'Look at the page', grounded, async () => ({ ok: true }), signal)).toMatch(/asks to send anything/);
  });

  it('never blocks: no model, an error, or no answer in time leaves the rules\' answer', async () => {
    expect(await secondCheck('rules+model', 'Reply to Sam', grounded, undefined, signal)).toBeUndefined();
    expect(await secondCheck('rules+model', 'Reply to Sam', grounded, async () => Promise.reject(new Error('offline')), signal)).toBeUndefined();
    const t = Date.now();
    expect(await secondCheck('rules+model', 'Reply to Sam', grounded, () => new Promise(() => {}), signal)).toBeUndefined();
    expect(Date.now() - t).toBeGreaterThanOrEqual(MODEL_CHECK_MS - 50);
  }, 10_000);
});
