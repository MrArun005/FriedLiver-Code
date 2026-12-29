// Do it's per-site allow list for browsers (docs/SYSTEM-CONTROL.md, "Do it on the sites you allow"). By default Do
// it presses a web page's vaguely named button ("Continue") on any site (the owner's option B). With "Only on sites I
// allow" (friedliver.system.doitOnlyListedSites, user settings only) it does so only on the sites in
// friedliver.system.doitSites, and asks on every other site, and wherever the site cannot be told. Money, caution and
// secrets stop everywhere either way; this list never lets any of those through.

/** A listed entry or a seen address as a host name: lower case, no scheme, path, port or "www.". */
export function siteHost(entry: string): string | undefined {
  let s = String(entry ?? '').trim().toLowerCase();
  if (!s || /\s/.test(s)) return undefined;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    const host = u.hostname.replace(/^www\./, '').replace(/\.$/, '');
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || host === 'localhost' ? host : undefined;
  } catch {
    return undefined;
  }
}

/** Whether `host` is a listed site or a subdomain of one (mail.example.com is under example.com; example.com.evil.test is not). */
export function siteListed(sites: readonly string[], host: string | undefined): boolean {
  const h = host && siteHost(host);
  if (!h) return false;
  return sites.some((s) => {
    const l = siteHost(s);
    return !!l && (h === l || h.endsWith(`.${l}`));
  });
}

/** The list as kept: hosts only, each once, at most 200. */
export function cleanSites(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map((x) => (typeof x === 'string' ? siteHost(x) : undefined)).filter((x): x is string => !!x))].slice(0, 200);
}

/** Address bars as browsers name them (Safari, Chrome, Edge, Firefox, Arc, Brave), in the outline an agent reads. */
const ADDRESS = /\b(address( and search)?( bar)?|search or (enter|type) (an? )?(address|url)|smart search field|url|location|адрес)\b/i;

/** The site a browser window shows, from its address bar in the outline; undefined when it cannot be told. */
export function siteFromOutline(nodes: readonly { role: string; name: string; value?: string }[]): string | undefined {
  for (const n of nodes) {
    if (!/text field|combo ?box|search field|textfield|combobox/i.test(n.role) || !ADDRESS.test(n.name) || !n.value) continue;
    const v = n.value.trim().replace(/^https?:\/\//i, '');
    // A search typed in the bar ("cheap flights") is not a site: the first word must look like a host.
    const host = /^[^\s/?#]+\.[^\s/?#]+/.test(v) && !/\s/.test(v.split(/[/?#]/)[0]) ? siteHost(v) : undefined;
    if (host) return host;
  }
  return undefined;
}

/** An address as an address bar shows it: without its scheme, and without a slash at its end. */
export const plainAddress = (url: string): string => url.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');

/** The whole address in a browser window's address bar (plainAddress), or undefined. */
export function addressOf(nodes: readonly { role: string; name: string; value?: string }[]): string | undefined {
  const bar = nodes.find((n) => /text field|combo ?box|search field|textfield|combobox/i.test(n.role) && ADDRESS.test(n.name) && !!n.value);
  return bar && plainAddress(bar.value!);
}

export const SITE_WORDS = "This site isn't on your list for Do it (Only on sites I allow): asked.";
export const UNKNOWN_SITE_WORDS = "FriedLiver can't tell which site this is, and Do it is on for your sites only: asked.";

/** Whether Do it's option B (a vaguely named web button goes ahead) asks here instead; the words for its card. */
export function siteAsks(onlyListed: boolean, sites: readonly string[], host: string | undefined): string | undefined {
  if (!onlyListed) return undefined;
  if (!host) return UNKNOWN_SITE_WORDS;
  return siteListed(sites, host) ? undefined : SITE_WORDS;
}
