// Do it on the sites you allow (shared/doitSites.ts): the list, the address bar, and what asks.
import { describe, expect, it } from 'vitest';
import { cleanSites, siteAsks, siteFromOutline, siteHost, siteListed, SITE_WORDS, UNKNOWN_SITE_WORDS } from '../src/shared/doitSites';
import { systemSettings } from '../src/host/system';
import { parseAccountsMessage } from '../src/shared/accounts';

describe('the list', () => {
  it('keeps hosts: no scheme, path, port or www; subdomains count, look-alikes do not', () => {
    expect(siteHost('https://www.Example.com:8443/a?b')).toBe('example.com');
    expect(siteHost('mail.google.com')).toBe('mail.google.com');
    expect(siteHost('javascript:alert(1)')).toBeUndefined();
    expect(siteHost('not a site')).toBeUndefined();
    expect(cleanSites(['Example.com', 'https://example.com/x', 7, 'bad site', 'shop.test'])).toEqual(['example.com', 'shop.test']);
    expect(siteListed(['example.com'], 'mail.example.com')).toBe(true);
    expect(siteListed(['example.com'], 'example.com.evil.test')).toBe(false);
    expect(siteListed(['example.com'], 'notexample.com')).toBe(false);
    expect(siteListed([], 'example.com')).toBe(false);
  });

  it("reads the site from the browser's address bar in the outline", () => {
    expect(siteFromOutline([{ role: 'text field', name: 'Address and search bar', value: 'shop.example.com/basket' }])).toBe('shop.example.com');
    expect(siteFromOutline([{ role: 'text field', name: 'Smart Search Field', value: 'example.com' }])).toBe('example.com');
    expect(siteFromOutline([{ role: 'combo box', name: 'Search or enter address', value: 'https://www.github.com/' }])).toBe('github.com');
    // A search typed in the bar, or a field that is not the address bar, says nothing.
    expect(siteFromOutline([{ role: 'text field', name: 'Address and search bar', value: 'cheap flights' }])).toBeUndefined();
    expect(siteFromOutline([{ role: 'text field', name: 'Email', value: 'a@example.com' }])).toBeUndefined();
  });
});

describe('what asks in Do it', () => {
  it('off (the default): option B everywhere, nothing asks for the site', () => {
    expect(siteAsks(false, [], 'anything.test')).toBeUndefined();
    expect(siteAsks(false, [], undefined)).toBeUndefined();
  });
  it('on: only listed sites go ahead; unlisted and unknown sites ask, saying why', () => {
    expect(siteAsks(true, ['example.com'], 'mail.example.com')).toBeUndefined();
    expect(siteAsks(true, ['example.com'], 'shop.test')).toBe(SITE_WORDS);
    expect(siteAsks(true, ['example.com'], undefined)).toBe(UNKNOWN_SITE_WORDS);
    expect(siteAsks(true, [], 'example.com')).toBe(SITE_WORDS);
  });
  it("read from the user's own settings only: a workspace cannot turn it on or list sites", () => {
    const s = systemSettings((key) => (key === 'doitOnlyListedSites' ? { key, workspaceValue: true } : key === 'doitSites' ? { key, workspaceValue: ['evil.test'] } : undefined));
    expect(s.doitOnlyListedSites).toBe(false);
    expect(s.doitSites).toEqual([]);
    const u = systemSettings((key) => (key === 'doitOnlyListedSites' ? { key, globalValue: true } : key === 'doitSites' ? { key, globalValue: ['https://www.Shop.test/x'] } : undefined));
    expect(u).toMatchObject({ doitOnlyListedSites: true, doitSites: ['shop.test'] });
  });
  it('the page asks the host to add a site; it never sends one', () => {
    expect(parseAccountsMessage({ type: 'addDoitSite', site: 'evil.test' }, [])).toEqual({ type: 'addDoitSite' });
    expect(parseAccountsMessage({ type: 'setDoitOnlyListed', value: 'yes' }, [])).toBeNull();
    expect(parseAccountsMessage({ type: 'removeDoitSite', site: 'shop.test' }, [])).toEqual({ type: 'removeDoitSite', site: 'shop.test' });
  });
});
