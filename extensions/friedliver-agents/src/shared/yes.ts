// A yes says nothing itself: what it does is in the question it answers. Where the app says that a dialog is around it, the
// question comes with it; where it does not, the question is looked for in the words around it (found by the review of 558dd62).
import { controlRisk, questionRisk, statesHarm, type UiRisk } from './appControlMode';

interface Node { id: string; role: string; name: string; value?: string }

/** The mark of an access key is no part of a name ("&Yes", "_Yes"). */
const named = (label: string): string => label.replace(/(^|\s)[&_](?=\p{L})/gu, '$1').trim().replace(/[.!…]+$/, '');
const YES = /^(yes|yes[, ]+(to all|please|i(['’]?m| am) sure)|yep|ok(ay)?|sure|confirm|continue|proceed|go ahead|do it|accept|agree|ja|oui|s[íì]|sim|tak|да|はい|是|确定|確定)$/i;
/** Whether a button only says yes to something. */
export const isYes = (label: string): boolean => YES.test(named(label));

/** What says that something is asked, or is about to be done. */
const ASKS = /[?？؟]|\bare you sure\b|\bpermanently\b|\bcan(no|[’']?)t be undone\b|\bwill (be )?\p{L}+|\b(choosing|pressing|clicking|to) ["“']?(yes|ok|continue|confirm|proceed)\b/iu;
/** Money or a message by the sentence that asks; what is lost by any that warns of it. */
export function yesRisk(words: string): UiRisk {
  const said = words.split(/(?<=[?？؟!。])\s*|(?<=\.)\s+/).filter((t) => ASKS.test(t));
  const kinds = said.map((t) => controlRisk(t));
  if (kinds.includes('money')) return 'money';
  if (kinds.includes('send')) return 'send';
  return said.some((t) => questionRisk(t) !== 'none' || statesHarm(t)) ? 'caution' : 'none';
}

const SAYS = /^(window|dialog|sheet|alert|group|text|static text|heading|label|paragraph|section|text area)$/;
/** More than a dialog holds: what stands around is then the app's window, or a page. */
const DIALOG_HOLDS = 40;
/** The words around a yes that say what it answers: of the nearest part of the window that asks for something with a risk. */
export function askedAround(nodes: readonly Node[], id: string): string {
  const parts = id.split('.');
  for (let n = parts.length - 1; n > 0; n--) {
    const top = parts.slice(0, n).join('.');
    const inside = nodes.filter((x) => x.id === top || x.id.startsWith(`${top}.`));
    if (inside.length > DIALOG_HOLDS) return '';
    const words = inside.filter((x) => SAYS.test(x.role)).map((x) => [x.name, x.role === 'text area' ? x.value : ''].filter(Boolean).join(' ')).filter(Boolean).join(' ').slice(0, 4000);
    if (yesRisk(words) !== 'none') return words;
    if (/^(dialog|sheet|alert)$/.test(inside.find((x) => x.id === top)?.role ?? '')) return '';
  }
  return '';
}
