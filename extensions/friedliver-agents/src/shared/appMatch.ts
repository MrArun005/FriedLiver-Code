// "Exactly the app the person named" (owner, 2026-12-16: "it's all about what the user wants"): system_open and
// system_focus match an app's name loosely ("notepad plus plus", "npp", "Notepad++" are Notepad++), but never take
// a different app for the one named. Pure, so the host and the tests agree (docs/SYSTEM-CONTROL.md).

/**
 * A name as words: any case, no ".app"/".exe"/".lnk", "++" as "plus plus", "#" as "sharp", other punctuation as
 * spaces. "Notepad++" and "notepad plus plus" are the same words.
 */
export function appWords(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/\.(app|exe|lnk)$/i, '')
    .replace(/\+\+/g, ' plus plus ')
    .replace(/\+/g, ' plus ')
    .replace(/#/g, ' sharp ')
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The same without spaces: "notepadplusplus". */
const compact = (words: string) => words.replace(/ /g, '');

/** Makers' names that a person leaves out ("Chrome" for "Google Chrome", "Word" for "Microsoft Word"). */
const MAKERS = new Set(['google', 'microsoft', 'mozilla', 'apple', 'adobe', 'jetbrains', 'gnu', 'gnome', 'the', 'atlassian', 'ultimaker', 'telerik', 'balena']);

/** Words after a name that make another app, or another part of one, of it. */
const OTHER_APP = /\b(beta|alpha|dev|developer|canary|nightly|preview|insiders|uninstall|help|safe|private|debug|settings|preferences|config\w*|server|remote|updater?|manual|documentation|website|read ?me|command|prompt|console|portable|viewer|admin\w*|recovery|repair)\b/i;
/** The name before a line that says what it is: "calibre 64bit - E-book management" is "calibre 64bit". */
function bareName(name: string): string {
  const m = /^(.{3,}?)\s+[-–—|]\s+(.+)$/.exec(name.trim());
  return m && !OTHER_APP.test(m[2]) ? m[1] : name;
}

/**
 * The name a person would say: the maker's name in front and a bare version number or bitness at the end left out.
 * "Microsoft Word 2016" is "word"; "Paint 3D" stays "paint 3d" (a different app from Paint).
 */
export function appCore(name: string): string {
  const w = appWords(bareName(name)).replace(/(?<=\S) (update|version|release|build) \d[\d ]*$/, '').split(' ').filter(Boolean);
  while (w.length > 1 && MAKERS.has(w[0])) w.shift();
  while (w.length > 1 && /^(\d+(\d|\.)*|gui|x64|x86|64 ?bit|32 ?bit|\(x64\)|\(x86\))$/.test(w[w.length - 1])) w.pop();
  return w.join(' ');
}

/**
 * Names for one app (as words, compact): its common short names and its Windows process name. Only names that
 * mean that app and nothing else.
 */
const SAME_APP: readonly (readonly string[])[] = [
  ['notepadplusplus', 'npp', 'notepadpp'],
  ['visualstudiocode', 'vscode', 'code', 'vsc'],
  ['edge', 'msedge'],
  ['chrome', 'googlechrome'],
  ['word', 'winword', 'msword'],
  ['excel', 'msexcel'],
  ['powerpoint', 'powerpnt', 'ppt'],
  ['outlook', 'msoutlook'],
  ['teams', 'msteams', 'msteamsclassic'],
  ['paint', 'mspaint'],
  ['calculator', 'calc', 'calculatorapp', 'win32calc'],
  ['fileexplorer', 'explorer', 'windowsexplorer'],
  ['vlc', 'vlcmediaplayer'],
  ['sublimetext', 'sublime', 'sublimetext3', 'sublimetext4'],
  // "Firefox Web Browser" is its menu entry on Debian and Ubuntu.
  ['firefox', 'firefoxbrowser', 'firefoxwebbrowser', 'firefoxesr', 'mozillafirefox', 'mozillafirefoxesr'],
  ['intellijidea', 'idea64', 'intellij'],
  ['androidstudio', 'studio64'],
  ['photoshop', 'adobephotoshop'],
  ['acrobat', 'acrobatreader', 'adobeacrobat', 'adobeacrobatreader', 'acrord32'],
  ['libreoffice', 'soffice'],
  ['onenote', 'msonenote'],
  ['wordpad', 'write'],
  ['snippingtool', 'snippingtoolexe'],
  ['obs', 'obsstudio'],
  ['musescore', 'musescorestudio'],
  ['fiddler', 'fiddlerclassic'],
  // Start lists it as “Terminal”.
  ['terminal', 'windowsterminal'],
];
const SAME = new Map<string, number>(SAME_APP.flatMap((names, i) => names.map((n) => [n, i] as const)));

/** The edits between two short strings (a swapped pair of letters counts as one). */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** The first letters of a name of two or more words ("npp" for "notepad plus plus"); '' for one word. */
const initials = (words: string) => {
  const w = words.split(' ').filter(Boolean);
  return w.length >= 2 ? w.map((x) => x[0]).join('') : '';
};

/**
 * Words in an app's listed name that only say what it is: "QGIS Desktop", "Thunar File Manager", "Emacs (GUI)", "VLC media
 * player". Never one that makes another app of it (Code, Classic, Beta, Preferences, Remote, "plus plus", a number).
 */
const SAYS_WHAT = new Set(['app', 'application', 'desktop', 'gui', 'ide', 'workplace', 'file', 'files', 'manager', 'package', 'text', 'code', 'editor', 'image', 'photo', 'picture', 'video', 'audio', 'music', 'media', 'pdf', 'document', 'viewer', 'reader', 'player', 'web', 'internet', 'browser', 'mail', 'email', 'client', 'terminal', 'emulator', 'messenger', 'software', 'suite', 'and', 'for', 'windows', 'linux', 'mac',
  // Which edition of it: one app, sold or built in several.
  'pro', 'professional', 'basic', 'free', 'community', 'personal', 'standard', 'edition', 'xe', 'qt', 'gtk']);
/** `asked` is the whole name but for words that say what it is ("Visual Studio" is not Visual Studio Code: one lone "code" names an app). */
function saysWhat(asked: string, name: string): boolean {
  if (asked.length < 3 || asked.split(' ').every((w) => SAYS_WHAT.has(w) || MAKERS.has(w))) return false;
  const rest = ` ${name} `.split(` ${asked} `);
  if (rest.length !== 2) return false;
  const more = rest.join(' ').split(' ').filter(Boolean);
  return more.length > 0 && !(more.length === 1 && more[0] === 'code') && more.every((w) => SAYS_WHAT.has(w));
}

/**
 * How closely `asked` names `name`: 6 the same text, 5 the same words ("notepad plus plus" for "Notepad++"),
 * 4 the same name a person says (no maker, no version), 3 a known short name of the same app ("npp", "vscode"),
 * 2 its initials, or its name with words that only say what it is ("QGIS" for "QGIS Desktop"), 1 a slip of a letter or two in a long name ("notpad++"), 0 not this app.
 * "Notepad" never names Notepad++ (nor "Paint" Paint 3D): a word more is a different app.
 */
export function nameScore(asked: string, name: string): number {
  const a = asked.normalize('NFKC').trim().toLowerCase();
  const n = name.normalize('NFKC').trim().toLowerCase();
  if (!a || !n) return 0;
  if (a === n || a.replace(/\.(app|exe|lnk)$/, '') === n.replace(/\.(app|exe|lnk)$/, '')) return 6;
  const aw = appWords(asked);
  const nw = appWords(name);
  if (!aw || !nw) return 0;
  if (aw === nw || compact(aw) === compact(nw)) return 5;
  const ac = appCore(asked);
  const nc = appCore(name);
  if (ac === nc || compact(ac) === compact(nc)) return 4;
  const as = SAME.get(compact(ac)) ?? SAME.get(compact(aw));
  const ns = SAME.get(compact(nc)) ?? SAME.get(compact(nw));
  if (as !== undefined && as === ns) return 3;
  const ai = compact(aw);
  if (ai.length >= 2 && !aw.includes(' ') && (ai === initials(nw) || ai === initials(nc))) return 2;
  if (saysWhat(ac, nc)) return 2;
  const x = compact(ac);
  const y = compact(nc);
  // Not a slip: one name with more at its end ("Notepad2" for "Notepad"), or names that differ in a number.
  if (x.startsWith(y) || y.startsWith(x) || x.replace(/\d/g, '') === y.replace(/\d/g, '')) return 0;
  const slips = x.length >= 9 && y.length >= 9 ? 2 : x.length >= 6 && y.length >= 6 ? 1 : 0;
  if (slips && distance(x, y) <= slips) return 1;
  return 0;
}

export type AppMatch<T> = { kind: 'one'; app: T; exact: boolean } | { kind: 'several'; apps: T[] } | { kind: 'none' };

/**
 * The app `asked` names among `apps`: the best match, when exactly one app matches that well. Several equally good
 * matches are returned, to ask the person which one they mean.
 */
export function matchApp<T extends { name: string }>(asked: string, apps: readonly T[]): AppMatch<T> {
  let best = 0;
  let found: T[] = [];
  const seen = new Set<string>();
  for (const app of apps) {
    const s = nameScore(asked, app.name);
    if (!s || s < best) continue;
    if (s > best) {
      best = s;
      found = [];
      seen.clear();
    }
    // One app may be listed twice (a Start Menu shortcut in two folders): the same name is one app.
    const key = app.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(app);
  }
  if (!found.length) return { kind: 'none' };
  // The app itself before a part of it listed after a line: “IrfanView 64 4.76”, not “IrfanView - Thumbnails”.
  const whole = found.length > 1 ? found.filter((a) => bareName(a.name) === a.name) : [];
  if (whole.length === 1) found = whole;
  if (found.length === 1) return { kind: 'one', app: found[0], exact: best >= 5 };
  return { kind: 'several', apps: found };
}

// ---- Heard, not typed: a name by its sound ----

/**
 * How a word sounds, roughly: its consonants, with the ones speech recognition swaps taken as one (b and p, d and t,
 * g, k, c and q, s and z, f and v, m and n apart), vowels and doubles left out. "mouse bed" and "Mousepad" are both
 * MSPT; "openly bracead" and "open LibreCAD" both PNLPRKT.
 */
export function soundOf(text: string): string {
  const t = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return t
    .replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/x/g, 'ks').replace(/[sc]h/g, 's').replace(/th/g, 't').replace(/c(?=[eiy])/g, 's')
    .replace(/[bp]/g, 'P').replace(/[dt]/g, 'T').replace(/[gkcqj]/g, 'K').replace(/[sz]/g, 'S').replace(/[fvw]/g, 'F').replace(/[aeiouyh]/g, '')
    .toUpperCase()
    .replace(/(.)\1+/g, '$1');
}

/**
 * The one app a spoken "open …" most likely named, when its words match none as written: the whole sentence sounds like
 * "open" and that app's name. Only a name with enough sound to tell (4 consonants), of about the same length, and only
 * when no other app sounds the same: else nothing, and the agent takes the words.
 */
export function openedBySound(heard: string, apps: readonly string[]): string | undefined {
  const said = heard.toLowerCase().replace(/[^a-z0-9]/g, '');
  const sound = soundOf(heard.replace(/c(?=ead\b)/gi, 'k'));
  const hits = [...new Set(apps)].filter((name) => {
    const own = soundOf(name);
    const whole = `open${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    return own.length >= 4 && soundOf(`open${name}`) === sound && Math.abs(whole.length - said.length) <= 3;
  });
  return hits.length === 1 ? hits[0] : undefined;
}

// ---- Not installed: what is installed of the same kind ----

/** Kinds of app a person asks for by name, with the names (as appCore words, compact) of well-known ones. */
export const APP_KINDS: Record<string, { words: string; names: readonly string[] }> = {
  editor: {
    words: 'text and code editors',
    names: ['notepad', 'notepadplusplus', 'textedit', 'sublimetext', 'visualstudiocode', 'vscode', 'code', 'codeinsiders', 'atom', 'bbedit', 'coteditor', 'nova', 'zed', 'vim', 'gvim', 'macvim', 'neovim', 'emacs', 'kate', 'gedit', 'notepad2', 'notepad3', 'emeditor', 'ultraedit', 'textmate', 'cursor', 'windsurf', 'antigravity', 'brackets', 'geany', 'xcode', 'intellijidea', 'pycharm', 'pycharmcommunityedition', 'webstorm', 'androidstudio', 'eclipse', 'visualstudio', 'wordpad', 'write', 'fleet'],
  },
  browser: {
    words: 'web browsers',
    names: ['safari', 'chrome', 'googlechrome', 'chromium', 'firefox', 'arc', 'bravebrowser', 'brave', 'edge', 'msedge', 'opera', 'operagx', 'vivaldi', 'orion', 'duckduckgo', 'zenbrowser', 'zen', 'torbrowser', 'waterfox', 'librewolf', 'floorp', 'thorium', 'internetexplorer', 'iexplore', 'safaritechnologypreview', 'chromecanary', 'firefoxdeveloperedition'],
  },
  office: {
    words: 'word processors',
    names: ['word', 'winword', 'pages', 'libreofficewriter', 'writer', 'wordpad', 'googledocs', 'openofficewriter', 'onlyoffice'],
  },
  sheet: {
    words: 'spreadsheets',
    names: ['excel', 'numbers', 'libreofficecalc', 'googlesheets'],
  },
  image: {
    words: 'image editors',
    names: ['paint', 'mspaint', 'paint3d', 'paintnet', 'gimp', 'photoshop', 'preview', 'pixelmator', 'pixelmatorpro', 'affinityphoto', 'krita', 'inkscape', 'illustrator', 'affinitydesigner', 'photos', 'sketch', 'figma', 'canva'],
  },
  media: {
    words: 'media players',
    names: ['vlc', 'vlcmediaplayer', 'quicktimeplayer', 'quicktime', 'windowsmediaplayer', 'mediaplayer', 'mpv', 'iina', 'music', 'itunes', 'spotify', 'tv', 'moviesandtv', 'films', 'mpchc', 'potplayer'],
  },
  mail: {
    words: 'mail apps',
    names: ['mail', 'outlook', 'thunderbird', 'spark', 'airmail', 'mailspring', 'newoutlook'],
  },
  chat: {
    words: 'chat apps',
    names: ['slack', 'teams', 'discord', 'zoom', 'skype', 'whatsapp', 'telegram', 'signal', 'messages', 'facetime'],
  },
  terminal: {
    words: 'terminals',
    names: ['terminal', 'iterm', 'iterm2', 'warp', 'ghostty', 'alacritty', 'kitty', 'wezterm', 'hyper', 'tabby', 'windowsterminal', 'commandprompt', 'powershell', 'gitbash'],
  },
};

/** Whether two names are of one and the same program, by the names it is known to have ("Firefox Web Browser" is Firefox). Never a guess. */
export function sameProgram(a: string, b: string): boolean {
  // A window's own name may carry the version ("Gimp-2.10" is GIMP).
  const bare = (n: string) => n.replace(/[- ]\d+(\.\d+)+$/, '');
  if ((bare(a) !== a) !== (bare(b) !== b) && bare(a) && compact(bare(a)).toLowerCase() === compact(bare(b)).toLowerCase()) return true;
  const of = (n: string) => SAME.get(compact(appCore(n))) ?? SAME.get(compact(appWords(n)));
  const one = of(a);
  return one !== undefined && one === of(b);
}

/** The kind of app a name is, when FriedLiver knows it ("Sublime Text" is a text and code editor). */
export function appKind(name: string): keyof typeof APP_KINDS | undefined {
  const keys = [compact(appCore(name)), compact(appWords(name))];
  const same = SAME.get(keys[0]) ?? SAME.get(keys[1]);
  const all = same !== undefined ? [...keys, ...SAME_APP[same]] : keys;
  return Object.keys(APP_KINDS).find((k) => all.some((n) => APP_KINDS[k].names.includes(n)));
}

/** Installed apps of the same kind as `asked`, by their names as listed (at most `max`). */
export function sameKind(asked: string, installed: readonly string[], max = 12): { kind?: string; apps: string[] } {
  const kind = appKind(asked);
  if (!kind) return { apps: [] };
  const apps = [...new Set(installed.filter((n) => appKind(n) === kind))].sort((a, b) => a.localeCompare(b)).slice(0, max);
  return { kind: APP_KINDS[kind].words, apps };
}

/** Installed apps whose names are near the one asked but are other apps ("Notepad" when Notepad++ was asked). */
export function nearNames(asked: string, installed: readonly string[], max = 5): string[] {
  const aw = appCore(asked);
  if (aw.length < 3) return [];
  const first = aw.split(' ')[0];
  const within = (a: string, b: string) => a.length >= 3 && ` ${b} `.includes(` ${a} `);
  return [...new Set(installed.filter((n) => {
    const nw = appCore(n);
    return nameScore(asked, n) === 0 && first.length >= 3 && (nw.split(' ')[0] === first || within(aw, nw) || within(nw, aw));
  }))].slice(0, max);
}

const q = (s: string) => `“${s}”`;

/**
 * The answer when the app named isn't installed: nothing else was opened; what is installed of the same kind; ask
 * the person. Installing an app is asked for on its own, every time (caution).
 */
export function notInstalledAnswer(asked: string, installed: readonly string[], focus = false): string {
  const { kind, apps } = sameKind(asked, installed);
  const near = nearNames(asked, installed).filter((n) => !apps.includes(n));
  const parts = [`${focus ? `${q(asked)} isn't running, and no` : 'No'} installed app is named ${q(asked)}: it isn't installed on this computer, so FriedLiver ${focus ? 'did nothing' : 'opened nothing'} (it never uses a different app in its place).`];
  if (kind && apps.length) parts.push(`Installed ${kind}: ${apps.map(q).join(', ')}.`);
  else if (kind) parts.push(`No other ${kind} FriedLiver knows of are installed.`);
  if (near.length) parts.push(`Installed apps with similar names, which are different apps: ${near.map(q).join(', ')}.`);
  parts.push(`Ask the person whether to install ${q(asked)}${apps.length || near.length ? ' or to use one of those instead' : ''}, and do what they say. Do not pick another app yourself. (Installing an app is always asked for.)`);
  return parts.join(' ');
}

/** The answer when the name fits several installed apps equally: ask which. */
export function severalAnswer(asked: string, names: readonly string[]): string {
  return `${q(asked)} could be any of these installed apps: ${names.slice(0, 8).map(q).join(', ')}. Ask the person which one they mean, then use exactly that name.`;
}

// ---- Exactly the file name the person asked for (Save As) ----

/**
 * The file name in what an agent types into a Save dialog's name field: the last part of a path, without quotes.
 * Undefined when it has no extension ("notes") or does not look like a file name.
 */
export function askedFile(value: string): { name: string; ext: string; dir?: string } | undefined {
  let v = value.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  if (!v || /["<>|*?\n\r\t]/.test(v)) return undefined;
  const cut = Math.max(v.lastIndexOf('/'), v.lastIndexOf('\\'));
  const name = v.slice(cut + 1);
  const dir = cut > 0 ? v.slice(0, cut) : undefined;
  const m = /^.*[^.\s]\.([A-Za-z0-9_+-]{1,15})$/.exec(name);
  if (!m) return undefined;
  return { name, ext: m[1].toLowerCase(), ...(dir ? { dir } : {}) };
}

/** Whether a Save dialog's file-type choice already saves `.ext` as it is: "All files (*.*)", or one listing *.ext. */
export function typeKeeps(type: string, ext: string): boolean {
  const t = type.toLowerCase();
  if (/\*\.\*|^all files|^all documents|^all\b/.test(t)) return true;
  const patterns = [...t.matchAll(/\*\.([a-z0-9_+-]+)/g)].map((m) => m[1]);
  return patterns.includes(ext.toLowerCase());
}

/** The choice to switch to: "All files" first, else one that lists *.ext. Undefined when there is none. */
export function typeFor(options: readonly string[], ext: string): string | undefined {
  return options.find((o) => /\*\.\*/.test(o) || /^all files/i.test(o.trim())) ?? options.find((o) => typeKeeps(o, ext) && /\*\./.test(o));
}

/**
 * What a folder holds instead of the name asked: a file the app saved under another name for it ("game.cpp.txt",
 * or "game.txt" for "game.cpp"), newest first. `entries` are names with their change time.
 */
export function savedInstead(asked: string, entries: readonly { name: string; mtimeMs: number }[], since: number): string | undefined {
  const lower = asked.toLowerCase();
  const stem = lower.replace(/\.[^.]+$/, '');
  return entries
    .filter((e) => e.mtimeMs >= since && e.name.toLowerCase() !== lower && (e.name.toLowerCase().startsWith(`${lower}.`) || e.name.toLowerCase().replace(/\.[^.]+$/, '') === stem))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.name;
}

/** The note after a save: exactly the name asked, or what the app really saved. */
export function savedNote(asked: string, folder: string, real: string | undefined): string {
  if (real === asked) return `Checked on disk: saved exactly as ${q(asked)} in ${folder}.`;
  if (real) return `Checked on disk: the app saved it as ${q(real)}, not ${q(asked)} as asked (in ${folder}). Tell the person the real name; to fix it, rename the file to exactly ${q(asked)} only if they want that.`;
  return `FriedLiver could not find ${q(asked)} in ${folder} yet: read the window (a question may be open), and check before telling the person it is saved.`;
}

/** A Save dialog's file name field: "File name:" on Windows, "Save As:" in a Mac save panel ("Save as note" and "Save as type:" are others). */
export const isSaveNameField = (role: string, name: string): boolean => /^(text field|combo box|text area|edit)$/.test(role) && /^(file ?name\b|save as\s*[:：]?$)/i.test(name.trim());
