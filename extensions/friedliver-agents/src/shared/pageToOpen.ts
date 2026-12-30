// The page a message is about, opened while it is handed to the agent: "at https://… , cancel Friday's lunch". The agent's
// first answer was only "open that page" in 38 of 75 chores (2026-12-30), 2.3 s of thinking each. Pure, for core.ts.

const LINK = /\bhttps?:\/\/[^\s<>"“”'’`]+/gi;
/** Said of a link that is not to be opened, or that the person asks about. */
const NOT_OPEN = /\b(don't|do not|dont|never|without|avoid|stop) (open|visit|click|go|load|follow|us)|\b(scam|phish\w*|suspicious|malware|virus|spam|legit|safe)\b/i;
/** What needs no page on the screen: a download, code, a check of the address itself. */
const NO_PAGE = /\b(curl|wget|git|clone|npm|pip|api|endpoint|webhook|fetch|download)\b|\.(git|zip|tar|gz|tgz|dmg|exe|msi|deb|rpm|appimage|json|xml|csv|pdf|png|jpe?g|gif|webp|mp[34])$/i;

/** The first web page the message sends the agent to, where nothing it says speaks against opening it at once. `earlier`: what the person said before in the chat. */
export function pageToOpen(text: string, earlier: readonly string[] = []): string | undefined {
  const url = text.match(LINK)?.[0].replace(/[.,;:!?)\]}]+$/, '');
  if (!url || earlier.some((t) => t.includes(url))) return undefined;
  const words = text.replace(LINK, ' ');
  if (NOT_OPEN.test(words) || NO_PAGE.test(words) || NO_PAGE.test(url.replace(/[?#].*$/, ''))) return undefined;
  try {
    const u = new URL(url);
    return u.username || u.password ? undefined : url;
  } catch {
    return undefined;
  }
}
