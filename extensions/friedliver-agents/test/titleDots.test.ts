// Chat titles keep file names whole (a tester's -22 run: "Refactor cart.js into two functions" became "Js into two
// functions", "budget.csv on my Desktop" became "Csv on my Desktop").
import { describe, expect, it } from 'vitest';
import { topicTitle } from '../src/shared/model';

describe('a title does not split at a file name\'s dot', () => {
  it('file names and extensions stay in the title', () => {
    expect(topicTitle('Refactor cart.js into two functions')).toBe('Refactor cart.js into two functions');
    expect(topicTitle('Sort budget.csv on my Desktop and add a total')).toMatch(/^Sort budget\.csv on my Desktop/);
    expect(topicTitle('open v1.2.3 release notes')).toMatch(/^Open v1\.2\.3 release notes/);
  });

  it('a sentence still ends at its full stop', () => {
    expect(topicTitle('ok. Fix the login redirect bug please')).toMatch(/^Fix login redirect bug/);
    expect(topicTitle('Thanks! Now write the README for the CLI')).toMatch(/^Write README for CLI/);
  });
});
