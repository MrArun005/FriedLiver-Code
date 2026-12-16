// Which running app a name means. People (and agents) name apps as they see them ("Calculator", "Chrome"), while
// Windows lists processes ("win32calc", "CalculatorApp" inside ApplicationFrameHost's frame, "chrome") and the Mac
// lists app names ("Google Chrome"). Pure: SystemControl.uiApp and system_open's wait use it, and the tests.

/** A name as compared: lower case, no ".exe", letters and digits only. */
export const appKey = (name: string): string =>
  name
    .trim()
    .replace(/\.exe$/i, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Display names and the processes (or Mac app names) they run as, where those share no word: by key, as appKey gives.
 * Only processes of these apps: never a guess at another app.
 */
const KNOWN: Record<string, string[]> = {
  calculator: ['calculatorapp', 'win32calc', 'calc', 'calculator'],
  calc: ['calculatorapp', 'win32calc', 'calc', 'calculator'],
  chrome: ['chrome', 'googlechrome'],
  googlechrome: ['chrome', 'googlechrome'],
  edge: ['msedge', 'microsoftedge'],
  microsoftedge: ['msedge', 'microsoftedge'],
  word: ['winword', 'microsoftword'],
  microsoftword: ['winword', 'microsoftword'],
  excel: ['excel', 'microsoftexcel'],
  microsoftexcel: ['excel', 'microsoftexcel'],
  powerpoint: ['powerpnt', 'microsoftpowerpoint'],
  microsoftpowerpoint: ['powerpnt', 'microsoftpowerpoint'],
  outlook: ['outlook', 'olk', 'microsoftoutlook'],
  fileexplorer: ['explorer'],
  explorer: ['explorer'],
  paint: ['mspaint'],
  vscode: ['code', 'visualstudiocode'],
  visualstudiocode: ['code', 'visualstudiocode'],
  terminal: ['windowsterminal', 'terminal'],
  windowsterminal: ['windowsterminal'],
  settings: ['systemsettings'],
  firefox: ['firefox'],
  mozillafirefox: ['firefox'],
  teams: ['msteams', 'teams', 'microsoftteams'],
  microsoftteams: ['msteams', 'teams', 'microsoftteams'],
};

/** The process names a display name may run as (for a Store app's frame lookup): itself, and the known ones. */
export const processNamesFor = (name: string): string[] => {
  const k = appKey(name);
  return [...new Set([k, ...(KNOWN[k] ?? [])])].filter(Boolean);
};

export interface NamedApp {
  name: string;
  pid: number;
}
export interface NamedWindow {
  pid: number;
  title: string;
}

/**
 * The running app a name means, or undefined when none does or it could be more than one app. In order: the exact
 * name (any case, with or without ".exe"); the known processes of a display name ("Calculator" → win32calc); a name
 * that holds the other whole ("Google Chrome" ↔ "chrome", four letters at least); a window titled with the name
 * ("Calculator", "Untitled - Notepad"). Several processes of one app (Chrome's) are one app: the first is given.
 */
export function matchRunningApp<A extends NamedApp>(name: string, apps: A[], windows: NamedWindow[] = []): A | undefined {
  const want = appKey(name);
  if (!want) return undefined;
  const one = (list: A[]): A | undefined => {
    const names = new Set(list.map((a) => appKey(a.name)));
    return names.size === 1 ? list[0] : undefined;
  };
  const exact = apps.filter((a) => appKey(a.name) === want);
  if (exact.length) return exact[0];
  const known = KNOWN[want];
  if (known) {
    // In the order listed: the Store Calculator's process before the classic one.
    for (const k of known) {
      const hit = apps.find((a) => appKey(a.name) === k);
      if (hit) return hit;
    }
  }
  const holds = apps.filter((a) => {
    const k = appKey(a.name);
    return k.length >= 4 && want.length >= 4 && (want.includes(k) || k.includes(want));
  });
  if (holds.length) return one(holds);
  const lower = name.trim().toLowerCase();
  const titled = windows.filter((w) => {
    const t = w.title.trim().toLowerCase();
    return t === lower || t.endsWith(` - ${lower}`) || t.endsWith(` – ${lower}`) || t.endsWith(` — ${lower}`);
  });
  const byTitle = titled.map((w) => apps.find((a) => a.pid === w.pid)).filter((a): a is A => !!a);
  return byTitle.length ? one(byTitle) : undefined;
}
