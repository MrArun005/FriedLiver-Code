// The other two ways a file goes to a website without a file dialog of a browser FriedLiver knows by name (a review of 24 Dec
// 2026): files on the clipboard, pasted into a page, which sites take as they take a dropped one; and the dialogs of what is a
// website under a name of its own. Pure but for `isWebApp`, which looks at a bundle on the disk; for system.ts and the tests.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isBrowserApp, type KeyCombo } from '../shared/system';
import type { ActedOn, Inspected } from './transaction';

// ---- Websites under a name of their own ----

/** What a page installed as an app has in its bundle: Chrome's and its relatives' own keys and names, and Safari's. */
const WEB_BUNDLE = /CrAppMode(Shortcut|UserData|LoaderBuild)|com\.apple\.Safari\.WebApp|(com|org|company)\.[\w.-]+\.app\.[a-p]{32}/i;
const bundles = new Map<string, boolean>();
/** Whether what runs from `where` (a Mac's bundle, else the program's file) is a browser's: a page it installed as an app, or its own process. */
export function isWebApp(where: string | undefined, on: NodeJS.Platform, read: (file: string) => string = (f) => readFileSync(f, 'latin1')): boolean {
  if (!where) return false;
  // Linux and Windows run it as the browser itself, whatever the window is called.
  if (!/\.app\/?$/i.test(where)) return isBrowserApp(path.posix.basename(where.replace(/\\/g, '/')), on);
  const had = bundles.get(where);
  if (had !== undefined) return had;
  let web: boolean;
  try {
    // A binary property list keeps such words as they are.
    web = WEB_BUNDLE.test(read(path.posix.join(where, 'Contents', 'Info.plist')));
  } catch {
    return /\/(Chrome|Chromium|Edge|Brave|Vivaldi|Opera|Arc) Apps(\.localized)?\//i.test(where);
  }
  bundles.set(where, web);
  return web;
}
/** Assistants' own apps: a file given to one is at its company's, as in its page. */
export const isAssistant = (app: string): boolean =>
  /^(open ?ai )?(chat ?gpt|claude|(google )?gemini|((microsoft|m365|microsoft 365) ?)?copilot|perplexity|grok|poe|deep ?seek|le chat|mistral( ai)?|meta ai|kimi|doubao|qwen( chat)?|character ?ai)( (desktop|app|classic|bin))*$/i.test(app.replace(/\.(app|exe|desktop)$/i, '').replace(/[-_.]+/g, ' ').trim());

// ---- Files on the clipboard ----

/** "Paste" in a menu or on a button, as Chromium, Apple and Windows say it; one too many only costs a look at the clipboard. */
const PASTE = /paste|einfügen|einsetzen|coller|pegar|colar|incolla|plak|вставить|вставити|вставка|поставяне|постави|налепи|wklej|vložit|vložiť|prilep|zalijep|klistra in|indsæt|sæt ind|lim inn|liitä|sijoita|kleebi|enganxa|beilleszt|inserea|inserați|lipește|įklijuoti|ielīmēt|yapıştır|dán|tempel|sisipkan|tampal|bandika|ilagay|επικόλληση|הדבק|לצק|لصق|جای‌گذاری|جاگذاری|پیسٹ|चिपका|पेस्ट|পেস্ট|প্রতিলেপন|પેસ્ટ|ஒட்டு|ஒட்டி|పేస్ట్|అతికించ|ಅಂಟಿಸ|ഒട്ടിക്ക|ഒട്ടിച്ച|วาง|ለጥፍ|粘贴|貼上|貼り付け|ペースト|붙여/i;

/** Whether a step pastes: the keys for it, its menu item or button however pressed. 'maybe': a key where what it presses is not told. */
export function mayPaste(step: { how: string; key?: string; mods?: readonly string[] }, on: ActedOn | undefined): 'paste' | 'maybe' | undefined {
  const ctrl = !!step.mods?.some((m: KeyCombo['mods'][number] | string) => m === 'cmd' || m === 'ctrl');
  if (step.how === 'keys' && ctrl && step.key === 'v') return 'paste';
  if (step.how === 'set_value' || step.how === 'drop') return undefined;
  if (step.how === 'keys' && !/^(return|space)$/.test(step.key ?? '')) return undefined;
  const role = on?.role ?? '';
  if (step.how === 'type') return /^menu( item)?$/.test(role) ? 'maybe' : undefined;
  const pressed = /^(menu|menu item|button|push button|menu button|text)$/.test(role);
  if (pressed && PASTE.test(on?.name ?? '')) return 'paste';
  // Return in a menu that is open, where what is marked in it is not said.
  return step.how === 'keys' && (role === 'menu' || (role === 'menu item' && !on?.name) || (!role && !on?.name)) ? 'maybe' : undefined;
}

/** What the clipboard holds of files: their paths; `more`: files that have no path (a mail's attachment). Undefined: it cannot be told. */
export interface Copied {
  files: string[];
  more: boolean;
}
/** Linux: what xclip says that the clipboard can be read as. */
export const LINUX_FILES = /^(text\/uri-list|x-special\/(gnome|mate|nautilus)-?[\w-]*|application\/x-kde[\w-]*|application\/vnd\.portal\.(files|filetransfer))$/m;
export const urisOf = (text: string): string[] =>
  text.split(/[\r\n]+/).filter((l) => /^file:/i.test(l.trim())).map((l) => {
    try {
      return decodeURIComponent(l.trim().replace(/^file:\/\/[^/]*/i, ''));
    } catch {
      return l.trim();
    }
  });
/** A helper's JSON answer, checked: anything else is not known. */
export function copiedOf(out: string): Copied | undefined {
  try {
    const v = JSON.parse(out.trim().split('\n').pop() ?? '') as { files?: unknown; more?: unknown };
    return Array.isArray(v.files) && typeof v.more === 'boolean' ? { files: v.files.map(String).filter(Boolean), more: v.more } : undefined;
  } catch {
    return undefined;
  }
}
const nameOf = (file: string): string => file.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || file;
/** The card and the approval of files pasted into a website: held to where each file is, not only to its name. */
export function pasting(copied: Copied | undefined, o: { app: string; site?: string }): Inspected {
  const names = copied?.files.map((f) => nameOf(f).replace(/\s+/g, ' ')) ?? [];
  const list = names.join(', ');
  return {
    details: [`pasted = ${copied ? [...copied.files, ...(copied.more ? ['files with no path'] : [])].join(', ') || 'no file' : 'not known'}`, `onto = ${o.app}`],
    shows: [
      !copied ? 'FriedLiver can’t tell whether the clipboard holds a file. Paste only if you know what was copied.' : !names.length ? 'The clipboard holds a file, and FriedLiver can’t read its name. Check what was copied before you allow this.' : `Pasted: ${names.length > 1 || copied.more ? `${names.length}${copied.more ? ' and more' : ''} (${list.length > 400 ? `${list.slice(0, 400)}…` : list})` : list}`,
      `Goes to: a website in ${o.app}`,
      ...(o.site ? [`Last site FriedLiver saw there: ${o.site}`] : []),
    ],
  };
}
