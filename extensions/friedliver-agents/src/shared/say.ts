// system_ui_say (docs/SYSTEM-CONTROL.md, "Replies on screen"): an agent answers the person on the screen, in a small
// card by the FriedLiver pointer's corner pill, instead of only in the chat. At most SAY_LIMITS.text characters of
// markdown-lite (**bold**, `code`, line breaks), gone after a click or SAY_LIMITS.defaultSeconds. It never clicks or
// types. Pure, so the bridge (parseCall), the host and the tests agree.

export const SAY_LIMITS = {
  /** Characters of a reply, markers included. */
  text: 280,
  /** Lines of a reply. */
  lines: 8,
  /** How long it stays unless clicked away, in seconds. */
  defaultSeconds: 12,
  seconds: 60,
};

export type SayCall = { tool: 'system_ui_say'; text: string; seconds?: number; style?: StyleChange };

/** One piece of a reply as the overlay draws it: text (bold, or code), or a line break. */
export type SayRun = { text: string; bold?: true; code?: true } | { br: true };

import { parseStyleArgs, type StyleChange } from './cardStyle';

type Obj = Record<string, unknown>;
const given = (a: Obj, k: string) => a[k] !== undefined;

/** Text with line breaks only: no other control, line-separator or direction characters. */
// eslint-disable-next-line no-control-regex
const SAY_TEXT = /^[^\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+$/;

/** The tool's arguments (`text`, `seconds`, and a new look: `background`, `text_color`, `text_size`), or null. */
export function parseSay(a: Obj): SayCall | null {
  if (Object.keys(a).some((k) => given(a, k) && !['text', 'seconds', 'background', 'text_color', 'text_size'].includes(k))) return null;
  const style = parseStyleArgs(a);
  if (style === null) return null;
  if (typeof a.text !== 'string') return null;
  const text = a.text.replace(/\r\n?/g, '\n').trim();
  if (!text || text.length > SAY_LIMITS.text || !SAY_TEXT.test(text) || text.split('\n').length > SAY_LIMITS.lines) return null;
  if (given(a, 'seconds') && !(Number.isInteger(a.seconds) && (a.seconds as number) >= 1 && (a.seconds as number) <= SAY_LIMITS.seconds)) return null;
  return { tool: 'system_ui_say', text, ...(given(a, 'seconds') ? { seconds: a.seconds as number } : {}), ...(style ? { style } : {}) };
}

/** A request the agent does rather than answers ("can you rename these?"), however it is put. */
const PLEASE = /^(?:please\b|(?:can|could|will|would) (?:you|we)\b)/i;
/**
 * Whether the person's latest words want an answer, not only something done: "tell me", "read me", "let me know", or a
 * question that is no request. FriedLiver then shows the answer on the screen itself (bridgeRequests.ts showAnswer).
 */
export const wantsAnswer = (latest: string): boolean =>
  /\b(?:tell|read|remind) me\b|\blet me know\b|\bread (?:it|them|that) (?:out|back|to me|aloud)\b/i.test(latest) ||
  latest.replace(/https?:\/\/\S+/g, (u) => (u.endsWith('?') ? '?' : '')).split(/(?<=[.!?])\s+|\n+/).some((s) => s.trim().endsWith('?') && !PLEASE.test(s.trim()));

/** An agent's last message as a card: its first paragraphs that fit whole, else the start of the first; '' when there is nothing to show. */
export function answerCard(reply: string): string {
  const paragraphs = reply
    .replace(/\r\n?/g, '\n')
    .replace(/^ {0,3}(?:```|~~~)[^\n]*$/gm, '')
    .replace(/^ {0,3}#{1,6} +(.*)$/gm, '**$1**')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/\t/g, ' ')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  let card = '';
  for (const p of paragraphs) {
    const more = card ? `${card}\n${p}` : p;
    if (!parseSay({ text: more })) break;
    card = more;
  }
  if (card || !paragraphs.length) return card;
  const start = paragraphs[0].split('\n').slice(0, SAY_LIMITS.lines).join('\n').slice(0, SAY_LIMITS.text - 1);
  const cut = `${start.replace(/\s+\S*$/, '')}…`;
  return parseSay({ text: cut }) ? cut : '';
}

/**
 * Markdown-lite to runs: `**bold**`, `` `code` `` (nothing is formatted inside code) and line breaks; a marker without
 * its pair is plain text. Spaces are kept; empty runs are dropped.
 */
export function sayRuns(text: string): SayRun[] {
  const out: SayRun[] = [];
  const push = (t: string, style: { bold?: true; code?: true } = {}) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && 'text' in last && !!last.bold === !!style.bold && !!last.code === !!style.code) last.text += t;
    else out.push({ text: t, ...style });
  };
  text.split('\n').forEach((line, i) => {
    if (i) out.push({ br: true });
    let rest = line;
    while (rest) {
      const m = /\*\*(.+?)\*\*|`([^`]+)`/.exec(rest);
      if (!m) {
        push(rest);
        break;
      }
      push(rest.slice(0, m.index));
      if (m[1] !== undefined) push(m[1], { bold: true });
      else push(m[2], { code: true });
      rest = rest.slice(m.index + m[0].length);
    }
  });
  return out;
}
