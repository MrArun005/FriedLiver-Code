// Typing read back (system_ui_type on Windows): the helper reads the focused field before and after it types, and
// this works out whether the field now holds the text, and if not, what landed and what went missing. Pure: no I/O.

/** Line breaks counted one way: an Edit box holds "\r\n", a rich edit (Notepad's text on Windows 11) "\r". */
export const flatLines = (s: string): string => s.replace(/\r\n?/g, '\n');

/**
 * What an app may change on its own as text is typed, set aside: case (a capital at a sentence's start) and
 * compatibility forms (NFKC), as FriedLiver's other read-back checks do, and curly quotes and long dashes for straight ones.
 */
const loosely = (s: string): string =>
  flatLines(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, '-');

/** How many characters two strings share at the start. */
function samePrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

/** How many characters two strings share at the end. */
function sameSuffix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)) i++;
  return i;
}

/**
 * Whether `after` is `before` with `typed` put in at one place, over whatever was selected there (often nothing):
 * typing at the caret, or over a selection, leaves exactly that.
 */
export function holdsTyped(before: string, after: string, typed: string): boolean {
  // How many characters of `before` the typing replaced (a selection it typed over).
  const replaced = before.length + typed.length - after.length;
  if (replaced < 0 || replaced > before.length) return false;
  const p = samePrefix(before, after);
  const q = sameSuffix(before, after);
  // At `i`: after = before[0, i) + typed + before[i + replaced, end). The start must be shared (i <= p), the end too.
  const lo = Math.max(0, before.length - replaced - q);
  const hi = Math.min(p, before.length - replaced);
  for (let i = lo; i <= hi; i++) if (after.startsWith(typed, i)) return true;
  return false;
}

/**
 * The characters of `typed` that are not in `landed`, when `landed` is `typed` with some left out (in order, a letter's
 * case aside: an app may capitalise one); else undefined.
 */
export function missingFrom(typed: string, landed: string): string | undefined {
  let j = 0;
  let missing = '';
  for (let i = 0; i < typed.length; i++) {
    if (j < landed.length && landed[j].toLowerCase() === typed[i].toLowerCase()) j++;
    else missing += typed[i];
  }
  return j === landed.length && missing ? missing : undefined;
}

/** At most this many places the typing could have landed are weighed before a fix is called unclear. */
const MOST_PLACES = 64;

/**
 * The field as it should be, when typing at the caret (nothing selected) left `after` from `before` and the place it
 * landed is clear: every place it could have landed gives the same text. Undefined when that cannot be told.
 */
function onlyFix(before: string, after: string, typed: string): string | undefined {
  const added = after.length - before.length;
  if (added < 0) return undefined;
  const p = samePrefix(before, after);
  const q = sameSuffix(before, after);
  const lo = Math.max(0, before.length - q);
  const hi = Math.min(p, before.length);
  if (hi < lo || hi - lo > MOST_PLACES) return undefined;
  const fixes = new Set<string>();
  for (let i = lo; i <= hi; i++) fixes.add(before.slice(0, i) + typed + before.slice(i));
  return fixes.size === 1 ? [...fixes][0] : undefined;
}

export type TypedCheck =
  /** The field holds the text, where it was typed. */
  | { kind: 'ok' }
  /** It could not be read before and after (no value or text to read, or too long): not compared. */
  | { kind: 'unknown' }
  /**
   * Something else landed: `landed` is what the typing left in the field (line breaks as "\n"), `missing` the typed
   * characters that did not arrive when only some went missing, and `fixed` the whole field as it should be when that
   * is clear (typing at the caret, one place it could have gone).
   */
  | { kind: 'wrong'; landed: string; missing?: string; fixed?: string };

/** What a field read before (`before`) and after (`after`) typing `typed` says about the typing. */
export function checkTyped(before: unknown, after: unknown, typed: string): TypedCheck {
  if (typeof before !== 'string' || typeof after !== 'string') return { kind: 'unknown' };
  const [b, a, t] = [flatLines(before), flatLines(after), flatLines(typed)];
  if (holdsTyped(b, a, t) || holdsTyped(loosely(before), loosely(after), loosely(typed))) return { kind: 'ok' };
  // The smallest change that explains the two reads: what came in (`landed`) in place of what went (`removed`).
  const p = samePrefix(b, a);
  const q = Math.min(sameSuffix(b, a), Math.min(a.length, b.length) - p);
  const landed = a.slice(p, a.length - q);
  const removed = b.slice(p, b.length - q);
  // All of it arrived, and the app put more right after it: an address bar's completion ("goo" showing "google.com"),
  // an editor's closing bracket. That is the app's, not a key gone wrong.
  if (t && loosely(landed).startsWith(loosely(t))) return { kind: 'ok' };
  const missing = missingFrom(t, landed);
  const fixed = removed === '' ? onlyFix(b, a, t) : undefined;
  return { kind: 'wrong', landed, ...(missing ? { missing } : {}), ...(fixed !== undefined ? { fixed } : {}) };
}
