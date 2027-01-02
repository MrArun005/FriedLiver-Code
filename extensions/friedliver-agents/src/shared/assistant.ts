// While one job is at work, what the person says next is one of five things, told apart here with no model: a change to
// that job, a job for after it, a quick question, "how's it going?", or a job taken off the list. In doubt it goes to the
// job at work, whose agent reads it in full: a change done late would be worse than a job begun early.
import { newTaskAfter, referredWords, taskName, topicWords } from './dispatch';
import { isStatusQuestion } from './workforce';

/** A job for after the one at work. */
export interface Later {
  id: string;
  text: string;
}
/** More than this waiting, and the rest goes to the job at work, which says so if it cannot. */
export const LATER_MAX = 20;

export type Turn =
  | { kind: 'now' }
  | { kind: 'status' }
  | { kind: 'later'; text: string; first: boolean }
  | { kind: 'drop'; ids: string[] }
  | { kind: 'aside' };

const POLITE = /^(?:(?:ok(?:ay)?|and|also|oh|hey|please|maya)[,\s]+)+/i;
const AFTER = /^(?:(?:and\s+)?(?:after (?:that|this|it)|when(?:ever)? (?:you(?:'re|’re| are)|that(?:'s|’s| is)|it(?:'s|’s| is)|this is) (?:done|finished|over|through)|once (?:you(?:'re|’re| are)|that(?:'s|’s| is)|it(?:'s|’s| is)|this is) (?:done|finished)|later|afterwards|next|then)[,:\s]+)+/i;
const FIRST = /^(?:(?:right )?(?:before (?:the rest|the others|anything else)|first of the rest)[,:\s]+|(?:the )?next thing[,:\s]+)/i;
const OFF = /^(?:cancel|drop|forget|skip|remove|never ?mind|don(?:'|’)?t do)\b/i;
const ALL = /\b(?:all|everything|the rest|the (?:list|queue)|others)\b/i;
const QUESTION = /^(?:what(?:'s|’s)?|who(?:'s|’s)?|when|where|why|how|which|is|are|does|do|did|can|convert|translate|calculate)\b/i;
/** What only the person's own apps, files or screen can answer, or a thing to do put as a question. */
const ON_SCREEN = /\b(?:my|mine|our|me|i|this|that|it|here|there|you|screen|window|tab|page|e-?mails?|inbox|calendar|meetings?|files?|folders?|downloads?|desktop|messages?|battery|volume|wi-?fi|bluetooth)\b/i;

/** What `text` is, said while `asked` is at work and `later` waits. */
export function turnOf(text: string, asked: string, later: readonly Later[]): Turn {
  if (isStatusQuestion(text) || /^what(?:'s|’s| is| are)?\s+(?:next|left|on (?:the|your) list)\b/i.test(text.trim())) return { kind: 'status' };
  const said = text.trim().replace(POLITE, '');
  if (OFF.test(said) && later.length) {
    const rest = said.replace(OFF, '');
    const all = ALL.test(rest);
    const words = [...topicWords(rest.replace(/\b(?:else|rest|list|queue|others|waiting)\b/gi, ' '))];
    if (!words.length) return all ? { kind: 'drop', ids: later.map((l) => l.id) } : { kind: 'now' };
    // The job at work is stopped by "stop", and changed by its own agent: only what waits is taken off here.
    const now = topicWords(asked);
    const ids = later.filter((l) => words.every((w) => topicWords(l.text).has(w))).map((l) => l.id);
    return ids.length && !words.every((w) => now.has(w)) ? { kind: 'drop', ids } : { kind: 'now' };
  }
  const first = FIRST.test(said);
  const bare = said.replace(FIRST, '').replace(AFTER, '').trim();
  const full = later.length >= LATER_MAX;
  if (bare !== said && bare.split(/\s+/).length > 1) return full ? { kind: 'now' } : { kind: 'later', text: bare, first };
  const mine = topicWords(said);
  const now = topicWords(asked);
  const about = [...mine].some((w) => now.has(w)) || [...referredWords(said)].some((w) => now.has(w));
  if (!about && QUESTION.test(said) && !ON_SCREEN.test(said) && said.split(/\s+/).length > 2) return { kind: 'aside' };
  if (!full && newTaskAfter(asked, said)) return { kind: 'later', text: said, first: false };
  return { kind: 'now' };
}

const quoted = (texts: readonly string[]): string => {
  const names = texts.slice(0, 3).map((t) => `“${taskName(t)}”`);
  const more = texts.length > 3 ? ` and ${texts.length - 3} more` : '';
  return names.length > 1 && !more ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(', ') + more;
};

/** "How's it going?", from what is at work and what waits. */
export function statusLine(asked: string | undefined, later: readonly Later[]): string {
  const now = asked ? `I’m on ${quoted([asked])}.` : 'Nothing at work now.';
  return later.length ? `${now} Then ${quoted(later.map((l) => l.text))}.` : asked ? `${now} Nothing after it.` : now;
}
export const laterLine = (text: string, before: number): string => (before ? `Noted: ${quoted([text])}, after ${before} other${before > 1 ? 's' : ''}.` : `Noted: ${quoted([text])} is next.`);
export const droppedLine = (texts: readonly string[]): string => `Taken off: ${quoted(texts)}.`;
