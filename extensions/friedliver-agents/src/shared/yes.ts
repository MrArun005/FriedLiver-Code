// A yes says nothing itself: what it does is in the question it answers. Where the app says that a dialog is around it, the
// question comes with it; where it does not, the question is looked for in the words around it (found by the review of 558dd62).
import { controlRisk, questionRisk, statesHarm, worse, type UiRisk } from './appControlMode';

interface Node { id: string; role: string; name: string; value?: string }

/** The mark of an access key is no part of a name ("&Yes", "_Yes"). */
const named = (label: string): string => label.replace(/(^|\s)[&_](?=\p{L})/gu, '$1').trim().replace(/[.!…]+$/, '');
const YES = /^(yes|yes[, ]+(to all|please|i(['’]?m| am) sure)|yep|ok(ay)?|sure|confirm|continue|proceed|go ahead|do it|accept|agree|apply|ja|oui|s[íì]|sim|tak|да|はい|是|确定|確定)$/i;
/** The word yes itself: it answers a question, where "Continue" and "OK" may only go on. */
export const saysYes = (label: string): boolean => /^(yes|yep|ja|oui|s[íì]|sim|tak|да|はい|是)\b/iu.test(named(label));
/** Whether a button only says yes to something. */
export const isYes = (label: string): boolean => YES.test(named(label));

/** Asked, or told as what is about to be done. Not "We will send you a code": that is no doing of the yes. */
const ASKS = /[?？؟]|\bare you sure\b|\bpermanently\b|\bcan(no|[’']?)t be undone\b|\babout to\b|^\W*please confirm\b|^\W*(this|it)( action| step)? (will|is going to|\p{L}+s)\b|\b(choosing|pressing|clicking|to) ["“']?(yes|ok|continue|confirm|proceed)\b/iu;
/** Asks to be told or about something, not whether to do it. */
const WONDERS = /^\W*(when|where|what|how|why|who|which|did you know|was (this|that|it)|is (this|that|it|everything) (correct|right|ok(ay)?)|need help|having trouble|forgot|not your|didn[’']?t (get|receive)|don[’']?t have|(already )?have (a|an)\b|new (here|to)\b|are you (still|over)\b)\b.*[?？؟]\W*$/i;
/** Asks and says nothing of what: that stands in the sentences before it. Not "Try again?", after what did not work. */
const BARE = /^\W*(are you sure|is (this|that|it|everything) (correct|right|ok(ay)?)|(try|do (this|it)) again|retry|((ok|okay|ready) to |(do|would) you (want|like|wish) to |are you sure you want to |shall (we|i) )?(continue|proceed|go ahead|go on|leave|leave (this |the )?(page|site)|exit|quit|close|confirm|start|begin|do (this|it|that))( anyway| now)?|ok(ay)?|yes|confirm)\W*[?？؟]\W*$/i;
/** What is gone or ended by a yes, in words questionRisk leaves to the names of buttons. */
const ENDS =
  /\b(uninstall|reset|erase[sd]?|wipe[sd]?|purge[sd]?|format (the |this |your )?(disk|drive|card|volume|device)|log(s|ged)? (you )?out|sign(s|ed)? (you )?out|revoke[sd]?|deactivate[sd]?|shut ?down|without saving|not (be|been) saved|deletes|already exists|(will|to) be replaced|permanent|cancel (the |your |my |this )?(subscription|booking|order|reservation|membership|plan))\b|\bremov(e|es|ed|ing)\b(?!.*\b(filters?|formatting|highlights?|coupon|tag|styles?|item from (the |your )?(cart|basket))\b)|\b(share|access to) your\b/i;
const PRICE = /[$€£₹¥₩]\s?\d|\d\s?[€£₹¥₩](?!\w)|\b(rs\.?|inr|usd|eur|gbp)\s?\d/i;
const NOT = /\b(will not|won[’']?t|not be|never be|no) (be )?(charged?|billed|sent)\b/i;
/** Payment, whatever is said of it. */
const PAYMENT = /\b(payments?|pay|transfers?|billed)\b/i;
/**
 * Questions a yes to which does no harm. Whatever else is asked is not known to be harmless, and is the person's to answer: the
 * ways to ask for something with a price or a loss have no end (three rounds of review each found more of them). In the 330
 * presses of Yes and OK that were kept from the benchmarks, one answered a question, and it was to throw work away.
 */
const HARMLESS =
  /^\W*((do|would|did) you (want|like|wish|mean) to |shall (we|i) |should (we|i) )?((open|view|show|see|read|preview|play|find|search|zoom)\b(?!.*\b(and|then|with)\b)|(try|look) again|retry|(save|keep) (the |your |my |these |this |all |it|them|a copy)|save\b(?!.*\b(over|replace|payment|card)\b)|stay (signed|logged) in|remove (this |the |all )?(filters?|formatting|highlights?)|take (a |the )?tour|remind (me|you) later)/i;
/** What a yes to these words does: pays, sends, loses something, or nothing that is known of. With `known` false, a question that is not known to be harmless counts as caution. */
export function yesRisk(words: string, known = true): UiRisk {
  const all = words.split(/(?<=[?？؟!。])\s*|(?<=\.)\s+/).map((t) => t.trim()).filter(Boolean);
  const bare = all.map((t) => BARE.test(t));
  let risk: UiRisk = 'none';
  all.forEach((t, i) => {
    // Up to two sentences before a bare question are what it is about.
    const about = bare[i + 1] || bare[i + 2];
    if (WONDERS.test(t)) return;
    const lost = questionRisk(t) !== 'none' || statesHarm(t);
    if (!about && !ASKS.test(t) && !(statesHarm(t) && !NOT.test(t))) return;
    // A mail without a subject or an attachment is asked about when it is sent.
    const unsent = about && /\b(no|without an?|empty|missing) (subject|attachments?|recipients?)\b/i.test(t);
    const kind = NOT.test(t) ? 'none' : unsent ? 'send' : worse(controlRisk(t), /^\W*(this|it|(choosing|pressing|clicking) \S+)( action| step)? (will )?(sends?|submits?|publish(es)?|posts?|shares?)\b/i.test(t) ? 'send' : 'none');
    if (kind === 'money' || (!NOT.test(t) && ((about && PRICE.test(t)) || PAYMENT.test(t)))) risk = 'money';
    else if (kind === 'send' && risk !== 'money') risk = 'send';
    else if ((lost || ENDS.test(t)) && risk === 'none') risk = 'caution';
  });
  if (risk !== 'none' || known) return risk;
  return all.some((t, i) => /[?？؟]\W*$/.test(t) && (bare[i] ? i > 0 && !/again|retry/i.test(t) : !WONDERS.test(t) && !HARMLESS.test(t))) ? 'caution' : 'none';
}

const SAYS = /^(window|dialog|sheet|alert|group|text|static text|heading|label|paragraph|section|text area)$/;
/** More than a dialog holds: what stands around is then the app's window, or a page. */
const DIALOG_HOLDS = 40;
/** How many of the words just before a yes are read there: for a risk that is known, and for a question that is not. */
const BEFORE = { known: 6, asked: 3 };
/**
 * The words around a yes that say what it answers: of the nearest part of the window that asks for something with a risk. Where
 * that part is an app's whole window or a page, the words just before the yes. `unread`: a button that says Yes there, with no
 * question before it: what it answers is not known.
 */
export function askedAround(nodes: readonly Node[], id: string): { asks?: string; boxed?: boolean; unread?: boolean } {
  const parts = id.split('.');
  const own = nodes.find((x) => x.id === id);
  const plainYes = saysYes(own?.name ?? '');
  let unread = false;
  // What is known to do harm is looked for in all of it first, then any question.
  for (const known of [true, false])
    for (let n = parts.length - 1; n > 0; n--) {
      const top = parts.slice(0, n).join('.');
      const inside = nodes.filter((x) => x.id === top || x.id.startsWith(`${top}.`));
      const boxed = /^(dialog|sheet|alert)$/.test(inside.find((x) => x.id === top)?.role ?? '');
      if (inside.length > DIALOG_HOLDS && !boxed) {
        const at = inside.findIndex((x) => x.id === id);
        const before = inside.slice(0, Math.max(0, at)).filter((x) => SAYS.test(x.role) && x.role !== 'window' && x.name.trim()).map((x) => x.name);
        const near = before.slice(known || plainYes ? -BEFORE.known : -BEFORE.asked).join(' ').slice(-4000);
        if (yesRisk(near, known) !== 'none') return { asks: near };
        unread = plainYes && /^(push )?button$/.test(own?.role ?? '') && !/[?？؟]/.test(near);
        break;
      }
      const words = inside.filter((x) => SAYS.test(x.role)).map((x) => [x.name, x.role === 'text area' ? x.value : ''].filter(Boolean).join(' ') + (x.role === 'window' && x.name ? '.' : '')).filter(Boolean).join(' ').slice(0, 4000);
      if (yesRisk(words, known) !== 'none') return { asks: words, ...(boxed ? { boxed } : {}) };
      if (boxed) break;
    }
  return unread ? { unread } : {};
}
