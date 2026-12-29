// "Go to Wikipedia and search Taj Mahal": a search on a site named in the words, done with no model (host/quickTask.ts).
// On Windows it is typed into the page's own search box with the person's cursor; elsewhere, or when the page shows no
// such box, the site's results address is opened. Pure: the words and the addresses.

export interface SearchSite {
  name: string;
  /** As speech recognition writes it. */
  said: string;
  /** The page whose search box is used. */
  home: string;
  results(query: string): string;
}

export interface SiteSearch {
  query: string;
  on: SearchSite;
}

/** SystemControl's words when a page's search box cannot be used: the results address is opened instead. */
export const NO_SEARCH_BOX = 'No search box to type in';

const SITES: readonly SearchSite[] = [
  { name: 'Wikipedia', said: 'wiki ?(?:pedia)?', home: 'https://en.wikipedia.org/wiki/Main_Page', results: (q) => `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}` },
  { name: 'YouTube', said: 'you ?tube', home: 'https://www.youtube.com/', results: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` },
  { name: 'Google', said: 'google', home: 'https://www.google.com/', results: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}` },
];

const LEAD = '(?:(?:hey maya|maya|ok|okay|now|please|just|can you|could you)[, ]+)*';
const FIND = '(?:search(?: up)?|look up|look for)(?: for)?';
/** Not something to type: the agent has to work out what is meant, or there is a later step. */
const VAGUE = /^(?:it|this|that|these|those|something|anything|some|my|the (?:same|first|last|next))\b|\b(?:and|then) (?:then )?(?:open|play|click|press|tell|read|send|copy|save|summari[sz]e|write|give|download|buy|find|search|compare|make|email)\b/i;

/** The search these words ask for on a site they name, or null: the agent's. The query keeps the person's own spelling. */
export function matchSearch(text: string): SiteSearch | null {
  const said = text.normalize('NFKC').replace(/\s+/g, ' ').trim().replace(/[.?!]+$/, '').replace(/(?:,? (?:and show me|please|now|for me))+$/i, '');
  for (const on of SITES) {
    const site = `(?:the )?${on.said}(?:\\.(?:com|org))?`;
    const m =
      new RegExp(`^${LEAD}(?:open|go to|visit) ${site}(?: (?:website|page|site))?(?:,| and| then)* ${FIND} (.+)$`, 'i').exec(said) ??
      new RegExp(`^${LEAD}(?:search|look up|look for)(?: for)? (.+?) (?:on|in) ${site}$`, 'i').exec(said) ??
      new RegExp(`^${LEAD}(?:search|look on) ${site} for (.+)$`, 'i').exec(said);
    const query = m?.[1].replace(/^["“”']+|["“”']+$/g, '').trim();
    if (query && query.length <= 120 && !VAGUE.test(query)) return { query, on };
  }
  return null;
}
