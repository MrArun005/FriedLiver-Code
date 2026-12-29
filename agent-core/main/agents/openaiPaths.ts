// Which file a small model means, checked against the disk and the person's own words: names it read in a list, the
// folder the person named, and never the folder around the thing they asked about. Nothing here decides what is allowed.
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

const isDir = (p: string): boolean => statSync(p, { throwIfNoEntry: false })?.isDirectory() === true;
const PATHS = /(?:\b[A-Za-z]:[\\/]|(?<![\w:/.~])\/(?=[\w.]))[^\s"'“”‘’<>|?*]+/g;
const same = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((p) => path.resolve(p));
  return process.platform === 'linux' ? x === y : x.toLowerCase() === y.toLowerCase();
};

/** The folders the person's words name by their whole path, the ones that are there. */
export function foldersNamed(words: string): string[] {
  const found = [...words.matchAll(PATHS)].map((m) => m[0].replace(/[.,;:!)\]]+$/, '')).filter((p) => path.isAbsolute(p));
  return [...new Set(found.map((p) => (isDir(p) ? p : path.dirname(p))).filter((p) => isDir(p) && path.dirname(p) !== p))];
}

/**
 * The file a path means: itself when it is there, else the one file of that name in a folder the person named or the
 * model just listed. As written when there is none, or more than one.
 */
export function meant(asked: string, cwd: string, folders: readonly string[]): string {
  if (!asked || /[*?]/.test(asked)) return asked;
  const full = path.resolve(cwd, asked);
  if (existsSync(full)) return path.isAbsolute(asked) ? asked : full;
  // Written from the project folder ("…/project/trips/a.txt"), or a name alone.
  const rel = path.relative(cwd, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return asked;
  const hits = [...new Set(folders.map((f) => path.join(f, rel)).filter((p) => existsSync(p)))];
  return hits.length === 1 ? hits[0] : asked;
}

/** Taking a thing away or packing it: the thing is what counts, not the folder it is in. */
const ON_THE_THING = new Set(['trash', 'move', 'rename', 'zip']);
const ASKED_AWAY = /\b(?:delet|remov|trash|bin(?:s|ned)?\b|recycl|eras|discard|throw|get rid|clean|clear|tidy|purg|wip|don['’]?t need|do not need)/i;

/**
 * Why a system_files call is held back, or undefined. The folder named as the place to look in ("the drafts folder in
 * D:\\work") is not itself binned, moved, renamed or zipped; and what nobody asked to have gone is not binned.
 */
export function notMeant(args: Record<string, unknown>, words: string, cwd: string): string | undefined {
  if (typeof args.action !== 'string' || !ON_THE_THING.has(args.action)) return undefined;
  const paths = [args.path, ...(Array.isArray(args.paths) ? args.paths : [args.paths])].filter((p): p is string => typeof p === 'string');
  for (const m of words.matchAll(PATHS)) {
    const named = m[0].replace(/[.,;:!)\]]+$/, '');
    // "in D:\\work", and not also named as the thing itself elsewhere.
    if (!/\b(?:in|inside|under|within|from)\s+(?:the\s+)?(?:folder\s+)?["'“‘]?$/i.test(words.slice(0, m.index))) continue;
    if (paths.some((p) => same(path.resolve(cwd, p), named))) return `Nothing was done: ${named} is the folder the person said to look IN, not what they asked about. List it, then use the whole path of the thing inside it that they named.`;
  }
  if (args.action === 'trash' && paths.some((p) => same(path.resolve(cwd, p), cwd))) return 'Nothing was done: that is the project folder itself. Use the whole path of the thing inside it that the person named.';
  // Only for words this can read: another language is left to the card, which always asks.
  if (args.action === 'trash' && /\b(?:the|my|a|in|it|please)\b/i.test(words) && !ASKED_AWAY.test(words)) return 'Nothing was done: the person did not ask to have anything deleted or binned. Closing a window, or moving a file, is another step: look again at what they asked.';
  return undefined;
}
