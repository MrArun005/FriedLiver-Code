// "Open YouTube", "go to Gmail in Chrome", "open Chrome and go to YouTube": the sites people ask for by name, opened with
// no model and no wait. Pure: the words and the addresses. A name that an installed app may have too (WhatsApp, Spotify)
// is that app where it is installed, and the site where it is not.

interface Site {
  /** As speech recognition writes it, lower case, letters and spaces. */
  said: string;
  url: string;
  /** There may be an app of that name, which comes first. */
  app?: string;
}
const SITES: readonly Site[] = [
  // "The tube", "you too", "you two", "U2": what recognizers made of it after "open" (test voices, 2026-12-31).
  { said: 'you ?tub?e?|you ?tu|the tube|you too|you two|u ?2|u ?tube', url: 'https://www.youtube.com/' },
  { said: 'you ?tube music', url: 'https://music.youtube.com/' },
  { said: 'google(?: search)?', url: 'https://www.google.com/' },
  { said: 'g ?mail|google mail', url: 'https://mail.google.com/' },
  { said: 'google maps?|maps', url: 'https://www.google.com/maps' },
  { said: 'google drive', url: 'https://drive.google.com/' },
  { said: 'google docs?', url: 'https://docs.google.com/document/' },
  { said: 'google sheets?', url: 'https://docs.google.com/spreadsheets/' },
  { said: 'google slides?', url: 'https://docs.google.com/presentation/' },
  { said: 'google calendar', url: 'https://calendar.google.com/' },
  { said: 'google meet', url: 'https://meet.google.com/' },
  { said: 'google photos', url: 'https://photos.google.com/' },
  { said: 'google translate', url: 'https://translate.google.com/' },
  { said: 'google news', url: 'https://news.google.com/' },
  { said: 'face ?book', url: 'https://www.facebook.com/' },
  { said: 'insta(?:gram)?', url: 'https://www.instagram.com/', app: 'Instagram' },
  { said: 'linked ?in', url: 'https://www.linkedin.com/', app: 'LinkedIn' },
  { said: 'twitter', url: 'https://x.com/' },
  { said: 'reddit', url: 'https://www.reddit.com/' },
  { said: 'wiki ?pedia', url: 'https://www.wikipedia.org/' },
  { said: 'what?s ?app(?: web)?', url: 'https://web.whatsapp.com/', app: 'WhatsApp' },
  { said: 'telegram', url: 'https://web.telegram.org/', app: 'Telegram' },
  { said: 'spotify', url: 'https://open.spotify.com/', app: 'Spotify' },
  { said: 'netflix', url: 'https://www.netflix.com/', app: 'Netflix' },
  { said: '(?:amazon )?prime video', url: 'https://www.primevideo.com/', app: 'Prime Video' },
  { said: 'hot ?star|jio ?hot ?star', url: 'https://www.hotstar.com/' },
  { said: 'twitch', url: 'https://www.twitch.tv/' },
  { said: 'amazon', url: 'https://www.amazon.com/' },
  { said: 'flip ?kart', url: 'https://www.flipkart.com/' },
  { said: 'e ?bay', url: 'https://www.ebay.com/' },
  { said: 'chat ?gpt', url: 'https://chatgpt.com/', app: 'ChatGPT' },
  { said: 'gemini', url: 'https://gemini.google.com/' },
  { said: 'perplexity', url: 'https://www.perplexity.ai/', app: 'Perplexity' },
  { said: 'git ?hub', url: 'https://github.com/' },
  { said: 'stack ?overflow', url: 'https://stackoverflow.com/' },
  { said: 'figma', url: 'https://www.figma.com/', app: 'Figma' },
  { said: 'canva', url: 'https://www.canva.com/', app: 'Canva' },
  { said: 'notion', url: 'https://www.notion.so/', app: 'Notion' },
  { said: 'outlook web|outlook online', url: 'https://outlook.office.com/' },
];
const BROWSERS: readonly [RegExp, string][] = [
  [/^(?:google )?(?:chrome|crome|krome)$/, 'Google Chrome'],
  [/^(?:microsoft )?edge$/, 'Microsoft Edge'],
  [/^(?:mozilla )?(?:firefox|fire fox)$/, 'Firefox'],
  [/^safari$/, 'Safari'],
  [/^brave(?: browser)?$/, 'Brave'],
  [/^(?:the|my|a|your) (?:web )?browser$|^(?:web )?browser$/, ''],
];
const browserSaid = (words: string): string | undefined => BROWSERS.find(([re]) => re.test(words))?.[1];
const siteSaid = (words: string): Site | undefined => {
  const w = words.replace(/^the (?!tube$)/, '').replace(/ (?:website|web site|site|web ?page|page|dot com|com)$/, '');
  return SITES.find((s) => new RegExp(`^(?:${s.said})$`).test(w));
};

export interface OpenSite {
  url: string;
  /** The browser they named. */
  in?: string;
  /** An app of that name comes first. */
  app?: string;
}

const GO = '(?:open(?:ed)?(?: up)?|launch|start(?: up)?|go to|goto|take me to|bring up|pull up|show me|visit|load|i want to (?:open|go to|see))';
/** `said`: the words alone, lower case, with nothing polite around them (instant.ts). */
export function matchOpenSite(said: string): OpenSite | undefined {
  let m = new RegExp(`^${GO} (.+?) (?:in|on|with|using) (.+)$`).exec(said);
  const inside = m ? browserSaid(m[2]) : undefined;
  if (m && inside !== undefined) {
    const site = siteSaid(m[1]);
    return site ? { url: site.url, ...(inside ? { in: inside } : {}) } : undefined;
  }
  m = new RegExp(`^${GO} (.+?) (?:and )?(?:then )?(?:go to|goto|open(?: up)?|visit|load) (.+)$`).exec(said);
  const first = m ? browserSaid(m[1]) : undefined;
  if (m && first !== undefined) {
    const site = siteSaid(m[2]);
    return site ? { url: site.url, ...(first ? { in: first } : {}) } : undefined;
  }
  m = new RegExp(`^${GO} (.+?)(?: for me| in a new tab)?$`).exec(said);
  const site = m ? siteSaid(m[1]) : undefined;
  return site ? { url: site.url, ...(site.app ? { app: site.app } : {}) } : undefined;
}
