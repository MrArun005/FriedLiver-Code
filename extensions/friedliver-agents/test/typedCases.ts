// What a field holds after text was typed into it, and what is to be said of it: the same cases for the two places that
// judge it, src/shared/typedCheck.ts (Windows and the Mac) and typed_as in native/linux/friedliver-linux.py.

export interface TypedCase {
  /** What the field held, and where the cursor was, or from where to where it was selected. */
  before: string;
  at: [number, number];
  typed: string;
  after: string;
  /** "in": all of it is there. "rewritten": so it is, written the app's own way. "wrong": a typed character is not. */
  is: 'in' | 'rewritten' | 'wrong';
}
const end = (before: string, typed: string, after: string, is: TypedCase['is']): TypedCase => ({ before, at: [before.length, before.length], typed, after, is });

export const TYPED_CASES: TypedCase[] = [
  // Lost in the middle (the final review, round 25), also where the same text stood before.
  end('', '1200.50', '120.50', 'wrong'),
  end('', 'pay 1000 to Sam', 'pay 100 to Sam', 'wrong'),
  end('', 'Dear Sam,', 'Der Sam,', 'wrong'),
  end('Dear Sam, ', 'Dear Sam,', 'Dear Sam, Der Sam,', 'wrong'),
  end('aaaa', 'aaaa', 'aaaaaaa', 'wrong'),
  end('x', '1000', 'x100', 'wrong'),
  end('', 'hello world', 'helloworld', 'wrong'),
  end('', 'café', 'caf', 'wrong'),
  end('', 'Dear Sam,', '', 'wrong'),
  // One taken for another.
  end('', 'early', 'aarly', 'wrong'),
  { before: 'the old 1000', at: [8, 12], typed: '2500', after: 'the old 250', is: 'wrong' },
  { before: 'one two', at: [4, 4], typed: '1000 ', after: 'one 100 two', is: 'wrong' },
  // All there.
  end('', 'Dear Sam,', 'Dear Sam,', 'in'),
  end('', 'dear Sam,', 'Dear Sam,', 'in'),
  { before: 'one two', at: [4, 4], typed: '1000 ', after: 'one 1000 two', is: 'in' },
  { before: 'pay 1000', at: [0, 8], typed: 'pay 1000', after: 'pay 1000', is: 'in' },
  // The app's own way.
  end('', '1234567', '1,234,567', 'rewritten'),
  end('', '1200.50', '£1,200.50', 'rewritten'),
  end('1,234', '56', '123,456', 'in'),
  end('', '3/4/2026', '03/04/2026', 'rewritten'),
  end('', 'teh cat', 'the cat', 'rewritten'),
  end('', 'dont go', 'don’t go', 'rewritten'),
  end('', 'so :) then', 'so 🙂 then', 'rewritten'),
  { before: '1,000', at: [0, 5], typed: '1234', after: '1,234', is: 'rewritten' },
];
