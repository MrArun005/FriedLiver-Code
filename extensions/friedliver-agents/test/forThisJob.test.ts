// Whose job a "do not send" was for (shared/sendHold.ts forThisJob), and what may go on beside one.
import { describe, expect, it } from 'vitest';
import { onlyFills } from '../src/shared/habits';
import { forThisJob, heldBack } from '../src/shared/sendHold';
import { parseKeys } from '../src/shared/system';

const held = (...said: string[]) => heldBack(forThisJob(said), { what: 'any', words: 'Press button “Register”' });
const PAGE = 'Try out the sign-up form at http://localhost:9000/join and tell me what is wrong with it';

describe('a "do not send" is for the job it was said of', () => {
  it('not for a later job of its own', () => {
    expect(held('Write the addresses from the list into a file. Do not send anything', PAGE)).toBe(false);
    expect(held('Draft a mail to Ana, no recipient, and do not send it', 'Open example.com/table and book a table for two on Friday, name Arun')).toBe(false);
  });
  it('still for what goes on with it, and for what is said in the new job', () => {
    const draft = 'Draft a mail to Ana about the report and do not send it';
    for (const next of ['make it shorter', 'Add a line about the budget at the end', 'Open the draft again and make the first line friendlier', 'Search for hotel prices in Pune and add them to the mail', 'Actually make it 5 guests, not 2', 'Open it in Outlook instead and fix the subject line there']) expect(held(draft, next), next).toBe(true);
    expect(held('Play some music please', `${PAGE}, but do not submit it`)).toBe(true);
  });
  it('a rule for whatever comes stays, and so does a hold said alone', () => {
    for (const rule of ['Never send anything without asking me', 'Do not send anything until I say so', 'Do not send anything']) expect(held(rule, PAGE), rule).toBe(true);
  });
});

it('fields filled and Escape or Tab send nothing; Return may', () => {
  const plan = (keys: string) => onlyFills({ tool: 'system_ui_plan', steps: [{ do: 'set_value' }, { do: 'keys', keys }] });
  expect([plan('escape'), plan('tab'), plan('return'), plan('cmd+return')]).toEqual([true, true, false, false]);
});

it('a key by its name is that key', () => {
  expect(parseKeys('cmd+comma')).toEqual(parseKeys('cmd+,'));
});
