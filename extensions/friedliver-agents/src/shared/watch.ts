// "Play Dangal on JioHotstar": a film or show by its name on a streaming site, done with no model. The site's own search
// address goes straight to the results, and the result is pressed only when its name is exactly the title that was said;
// anything less certain is the agent's (host/watchRun.ts). Pure: the words, the addresses, and reading an outline.

export interface Watch {
  title: string;
  site: WatchSite;
}

export interface WatchSite {
  name: string;
  /** As speech recognition writes it, on words() output. */
  said: string;
  search(title: string): string;
}

/** Only sites whose search address was opened and seen to list results (JioHotstar: 2026-12-28). */
const SITES: readonly WatchSite[] = [
  { name: 'JioHotstar', said: '(?:(?:jio|geo) ?|disney (?:plus )?)?hot ?star', search: (t) => `https://www.hotstar.com/in/explore?search_query=${encodeURIComponent(t)}` },
];

const words = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const LEAD = '(?:(?:hey maya|maya|ok|okay|now|please|just|can you|could you) )*';
const VERB = '(?:play|watch|put on|start)';
const KIND = '(?:(?:the|a) )?(?:(?:film|movie|show|series) )?';
/** Not a title: the agent has to choose, or go on to a later step. */
const VAGUE = /^(?:film|movie|movies|show|series|music|songs?|it|this|that|one|something|anything|some|any|a|an|my|the (?:first|last|next|latest|new|newest|best|most|top|same|other)|latest|new|next|last|episode|season)\b|\b(?:episode|season|trailer|from the|and then|then|and (?:pause|skip|mute|turn|set|make|open|play|search|tell|send))\b/;

/** The film or show these words ask to play on a site named in them, or null: the agent's. */
export function matchWatch(text: string): Watch | null {
  const said = words(text);
  for (const site of SITES) {
    const m =
      new RegExp(`^${LEAD}${VERB} ${KIND}(.+?) (?:on|in|from) (?:the )?${site.said}(?: (?:please|now|for me))*$`).exec(said) ??
      new RegExp(`^${LEAD}(?:open|go to) (?:the )?${site.said} (?:and )?(?:then )?${VERB} ${KIND}(.+?)(?: (?:please|now|for me))*$`).exec(said);
    const title = m?.[1].replace(/ (?:film|movie)$/, '');
    if (title && title.split(' ').length <= 10 && !VAGUE.test(title)) return { title, site };
  }
  return null;
}

interface Control {
  id: string;
  role: string;
  name: string;
  disabled: boolean;
}

/** The controls of an outline as uiOutline prints it: `#0.3 link "Dangal 2016"`. */
function controls(outline: string): Control[] {
  return outline.split('\n').flatMap((line) => {
    const m = /^\s*#([\d.]+) ([a-z ]+?) "(.*?)"(?: = ".*")?((?: \([^)]*\))*)\s*$/.exec(line);
    return m ? [{ id: m[1], role: m[2], name: m[3], disabled: m[4].includes('(disabled)') }] : [];
  });
}

const PRESSABLE = new Set(['link', 'button']);

/**
 * The search result that is the title itself: its name is the title (a card may say it twice), then nothing or what a
 * card adds (a year, a length, "Movie"). "Dangal - Trailer" and "Tangled Before Ever After" are other things. Two films
 * of that name from different years: 'several', for the person to choose. Undefined while there is none.
 */
export function pickResult(outline: string, title: string): { id: string } | 'several' | undefined {
  const want = words(title);
  const hits: { id: string; year: string }[] = [];
  for (const c of controls(outline)) {
    if (c.disabled || !PRESSABLE.has(c.role)) continue;
    let name = words(c.name);
    if (name !== want && !name.startsWith(`${want} `)) continue;
    while (name === want || name.startsWith(`${want} `)) name = name.slice(want.length).trim();
    if (name && !/^(?:(?:19|20)\d\d|\d+ ?(?:h|m|hr|min|seasons?)|movie|film|show|series|watch now)\b/.test(name)) continue;
    if (/\btrailer\b/.test(name)) continue;
    hits.push({ id: c.id, year: /^(?:19|20)\d\d\b/.exec(name)?.[0] ?? '' });
  }
  if (!hits.length) return undefined;
  return new Set(hits.map((h) => h.year).filter(Boolean)).size > 1 ? 'several' : { id: hits[0].id };
}

/** What the title's own page offers: it plays, a button that plays it, or only a subscription. */
export function playState(outline: string): { is: 'playing' | 'subscribe' } | { is: 'button'; id: string } | undefined {
  const all = controls(outline).filter((c) => PRESSABLE.has(c.role) && !c.disabled);
  if (all.some((c) => /^pause\b/i.test(c.name))) return { is: 'playing' };
  if (all.some((c) => /^subscribe to watch\b/i.test(c.name))) return { is: 'subscribe' };
  const play = all.find((c) => /^(?:watch now|play|play now|resume|continue watching|start watching|watch from beginning)$/i.test(c.name.trim()));
  return play ? { is: 'button', id: play.id } : undefined;
}
