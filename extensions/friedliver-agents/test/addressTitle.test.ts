import { expect, it } from 'vitest';
import { addressTitle } from '../src/host/system';

it('a title that is only the address is not the page\'s own yet', () => {
  const slow = 'http://127.0.0.1:49186/slow';
  // Safari on macOS, 2026-12-28: a left-to-right mark, then the address.
  expect(addressTitle('\u200e127.0.0.1:49186/slow', slow)).toBe(true);
  expect(addressTitle('www.example.com', 'https://example.com/a?b=1')).toBe(true);
  expect(addressTitle('https://example.com/', 'https://www.example.com')).toBe(true);
  expect(addressTitle('https://en.wikipedia.org/wiki/Taj_Mahal', 'https://en.wikipedia.org/w/index.php?search=Taj%20Mahal')).toBe(true);
  expect(addressTitle('Everyday slow', slow)).toBe(false);
  expect(addressTitle('Example.com: the best examples', 'https://example.com')).toBe(false);
  expect(addressTitle('', slow)).toBe(false);
});
