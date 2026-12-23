// What doing something to a control really does. The words on it and around it (appControlMode.ts) only raise a suspicion:
// "Order notes" has a money word and spends nothing. A suspected step is looked at for what it is: the action, the kind
// of control, its name read as a sentence, and the form it stands in. Only a step that plainly prepares, chooses, moves
// about or backs out is let off; whatever is not plainly that keeps its suspicion. It never raises a risk and never
// lets off what may commit by itself: a switch, a slider, a page that says it acts at once, a form that could not be
// read. Pure, for system.ts and the tests.
import { controlRisk } from './appControlMode';
import { readable } from './readText';

export interface Suspect {
  how: 'press' | 'set_value' | 'select';
  role: string;
  name: string;
  /** The form or the part of the page it stands in, itself left out; null when that could not be read whole. */
  form: readonly { role: string; name: string; value?: string }[] | null;
}

/** Said of what happens by itself, with no further press. */
const BY_ITSELF = /\b(as soon as|automatic(ally)?|at once|immediately|instantly|right away|straight away|without (any )?(further|more|another)|once (it|the code|you).{0,20}\b(enter(ed)?|select(ed)?|chosen|choose|typed?)|(goes|go) through|one[- ](click|tap)|1-click)\b/i;
/** A code whose last digit often sends it. */
const CODE = /\b(otp|one[- ]time|passcode|verification code|security code|(\d|four|six)[- ]digit|code to (pay|confirm|approve|authori[sz]e))\b/i;
const WRITES = /^(text field|text area|search field|document|entry|editor|stepper|combo box)$/;
/** Chosen among others, or ticked: what is chosen is taken when the form is handed in. */
const CHOOSES = /^(radio button|checkbox)$/;
const GOES = /^(link|tab)$/;

/** Backs out, tidies the screen, or keeps something for later. */
const BACKS_OUT = /^(cancel|no|no,? thanks?( you)?|not now|maybe later|dismiss|(go )?back( to .{1,40})?|keep (shopping|editing|it)|save (as )?(a )?draft|save for later|(remove|clear|reset) (all )?(the )?(filters?|search|sorting|selection)|review (your |my |the )?(order|booking|basket|cart|details)|preview( .{1,40})?|(sort|filter|group)(ed)? (by )?.{1,40})$/i;
/** What a "Cancel" does cancel, where something is asked: then it is no way out. */
const CANCELS = /\bcancel(ling|led)?\s+(your |the |this |my )?(order|subscription|booking|reservation|membership|plan|account|payment|appointment|trip|ticket)\b/i;
/** A question, a heading or a thing to read. */
const READS = /^(how|what|why|when|where|who|which|should|can|could|is|are|do|does|did|about|guide|help|learn|read|more about|frequently)\b|\b(terms|policy|policies|guide|help|faqs?|protection|information|rights|rules|explained)$/i;
/** "Book a table", "Report a problem": one of many, chosen on the page this opens. "Book table" is this one. */
const OPENS_A_PAGE = /^(book|reserve|report|order|request|make|find|write|start|open|schedule) (an?|your next) .{2,40}$/i;
/** Begins with what it does, or says it does it now. */
const COMMANDS = /^(pay|buy|purchase|order|place|book|reserve|confirm|complete|finish|check ?out|proceed|subscribe|upgrade|renew|donate|transfer|send|bid|tip|top up|add funds|withdraw|deposit|delete|remove|erase|cancel|close|unsubscribe|accept|agree|allow|approve|authori[sz]e|grant|revoke|install|uninstall|start|get|yes|ok|continue|submit|post|publish|share|sign out|log ?out|make|change|empty|reset|restore|replace)\b|\bnow\b/i;

/** A button that hands the form in: what was written and chosen counts from then on, not before. */
const handsIn = (n: { role: string; name: string }): boolean => {
  const name = readable(n.name).trim();
  return /^(button|push button)$/.test(n.role) && !BACKS_OUT.test(name) && (controlRisk(name) !== 'none' || /^(continue|next|submit|save|apply|create|review|proceed|finish|done|register|sign up)\b/i.test(name));
};

/** Whether a step that looked like paying, sending, deleting or granting only prepares it, or has nothing to do with it. */
export function onlyPrepares(s: Suspect): boolean {
  const name = readable(s.name).trim();
  if (!name || !s.form) return false;
  const said = s.form.map((n) => readable([n.name, n.value].filter(Boolean).join(' '))).join(' · ');
  if (BY_ITSELF.test(name) || BY_ITSELF.test(said)) return false;
  const own = controlRisk(name);
  if (WRITES.test(s.role) && s.how === 'set_value') return !CODE.test(name);
  if (CHOOSES.test(s.role)) return s.form.some(handsIn);
  // A list's choice, where its list and what hands the form in are both there. Never one that itself deletes or grants.
  if (s.role === 'menu item') return s.how === 'select' && own !== 'caution' && own !== 'send' && s.form.some((n) => /^(combo box|popup)$/.test(n.role)) && s.form.some(handsIn);
  if (s.role === 'tab') return true;
  if (BACKS_OUT.test(name)) return !(/^(cancel|no)$/i.test(name) && CANCELS.test(said));
  if (GOES.test(s.role)) return READS.test(name) || OPENS_A_PAGE.test(name) || !COMMANDS.test(name);
  return false;
}
