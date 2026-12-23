// What doing something to a control really does. The words on it and around it (appControlMode.ts) only raise a suspicion:
// "Order notes" has a money word and spends nothing. A suspected step is let off only where it is shown to prepare,
// choose, look or back out, and the whole of its name says so. Where it stands in a page or what kind of control it says
// it is never clears a risk that its own name has: a page can call its pay button a tab (an independent review found 69
// such ways through a first version, 2026-12-23; test/riskAttacks.ts). Whatever is not plainly harmless keeps its
// suspicion; nothing here raises one. Pure, for system.ts and the tests.
import { controlRisk, isMessaging, statesHarm } from './appControlMode';
import { backsOut, readable } from './readText';

export interface Suspect {
  how: 'press' | 'set_value' | 'select';
  role: string;
  name: string;
  value?: string;
  /** The form or the part of the page it stands in, itself left out; null when the page could not be read whole. */
  form: readonly Near[] | null;
  /** All the words of the page. */
  page: string;
}
export interface Near {
  role: string;
  name: string;
  value?: string;
}

/** Said of what happens by itself, or by this very press. Beside the rules below, never instead of them: words can always be put another way. */
const BY_ITSELF =
  /\b(as soon as|automatic(ally)?|at once|immediately|instantly|right away|straight away|saved as you|on selection|when selected|without (any )?(further|more|another)|once (it|the code|you)\b.{0,20}\b(enter(ed)?|select(ed)?|chosen|choose|typed?)|(goes|go) through|one[- ](click|tap)|1-click|(pressing|clicking|tapping|choosing|selecting|ticking|picking|entering|changing|dismissing) (?!from\b)|on (change|press|entry)|when (you|it|the)\b.{0,20}\b(pick|choose|select|press|tap|type|enter|match(es)?)|press (a|the|any)\b|(we|you will be|you'll be|is|are) charged?|if you (choose|select|press|click|tap|say|decline|dismiss|cancel))\b|sofort|automati[sc]|inmediat|imm[eé]diat|instant[aá]n|तुरंत|立即|自動|すぐに|فور/i;
/** A code whose last digit often sends it. */
const CODE = /\b(otp|tan|one[- ]time|passcode|verification code|security code|(\d|four|six)[- ]digit|(?<!\b(discount|promo|promotion|promotional|coupon|voucher|gift|offer|post|postal|zip|country|area) )code|(type|enter|write) .{1,20} to)\b/i;
const WRITES = /^(text field|text area|search field|document|entry|editor|stepper)$/;
const A_PRICE = /(?:[$€£₹¥]|\b(?:rs\.?|inr|usd|eur|gbp|aud|cad|jpy)\b)\s?\d[\d.,]*|\b\d[\d.,]*\s?(?:[$€£₹¥]|(?:inr|usd|eur|gbp|aud|cad|jpy)\b)/gi;

/** Each of these is the whole of a name. */
const WHOLE = {
  /** Keeps it for later, or goes back a page. */
  later: /^(save (as )?(a )?draft|save for later|keep shopping|(go )?back( to (the |your |my )?(basket|cart|bag|shop|results|search|home|list|inbox|overview|menu|previous page))?)$/i,
  /** How a list is shown. */
  view: /^((remove|clear|reset) (all )?(the )?(filters?|search|sorting)|(sort|filter|group) by [a-z ]{1,16}\b(date|time|price|name|amount|status|type|number|total|size))$/i,
  /** A look at it, before anything is handed in. */
  look: /^review (your |my |the )?(order|booking|basket|cart|details)$/i,
  /** A question's title, a text to read. */
  reads: /^((how|what|why|when|where|should)( [\w'-]+){2,14}\??|(purchase|sales?|payments?|bookings?|cancellation|refunds?|delivery|orders?|subscription) (terms|policy|conditions|rules|rights|guide|help|protection|information)|report an? (problem|issue|bug|error))$/i,
  /** One of many, chosen on the page it opens. "Book table" is this one, and "Order a refill" may be. */
  opens: /^(book|reserve) an? [a-z]+( [a-z]+)?$/i,
  /** Stays with what there is. */
  keeps: /^(keep( (my |your |the )?(account|plan|subscription|booking|membership|files?|photos?|it))?)$/i,
  /** Looks something up or puts it on a list of the person's own: nothing leaves, nothing is bought. */
  aside: /^(check( (availability|delivery|pin ?code|price|balance|status))?|add to (my |your )?(wish ?list|favou?rites|list|compare|calendar)|(increase|decrease) quantity|apply (filters?|coupon|voucher|(promo |discount )?code)|(dark|light|night) (mode|theme))$/i,
  /** What to pay with, not paying. */
  method: /^(pay (by|with|on|in|using|at) [\w .*•-]{2,40}|pay later|bank transfer|wire transfer|direct debit|(credit|debit) card)$/i,
  /** Agreeing to a text, in a form that is handed in after. */
  agrees: /^(i |we )?(have read and |confirm (that )?i have read and )?(agree|accept)( to| with)? (the |your |our |all )?([\w&' ]{0,40}\b)?(terms|conditions|policy|policies|rules|agreement)( (of|and|&) [\w&' ]{2,40})?\.?$/i,
};

const holdsText = (n: Near) => /^(text field|text area|document|entry|editor|combo box)$/.test(n.role) && !!n.value?.trim() && !/\b(search|find|filter|address and search bar)\b/i.test(n.name);
const isButton = (n: Near) => /^(button|push button)$/.test(n.role);
/** What its name says it does, the prices in it left out: "Desk lamp £24.99" says nothing, "Pay £49.00" says pay. */
const says = (name: string) => controlRisk(name.replace(A_PRICE, ' '));
/** A button that hands the form in: what was written and chosen counts from then on, not before. */
const handsIn = (n: Near): boolean => isButton(n) && !backsOut(readable(n.name)) && !Object.values(WHOLE).some((w) => w.test(readable(n.name).trim())) && (controlRisk(n.name) !== 'none' || /^(continue|next|submit|create|proceed|finish|register|sign up)\b/i.test(readable(n.name).trim()));

/** Whether a step that looked like paying, sending, deleting or granting only prepares it, or has nothing to do with it. */
export function onlyPrepares(s: Suspect): boolean {
  const name = readable(s.name).trim();
  if (!name || !s.form || BY_ITSELF.test(name) || BY_ITSELF.test(readable(s.page))) return false;
  const own = says(s.name);
  // Writing is taken when the form is handed in. A line break may be the Return that does that, and a list may save itself.
  if (s.how === 'set_value') return WRITES.test(s.role) && !CODE.test(name) && !/[\r\n]/.test(s.value ?? '');
  const chosen = s.role === 'radio button' || s.role === 'checkbox' || (s.role === 'menu item' && s.how === 'select' && s.form.some((n) => /^(combo box|popup)$/.test(n.role)));
  if (chosen) {
    if (!s.form.some(handsIn)) return false;
    // A choice with a price is taken by the button that pays, not by any "Continue": without one, choosing may be paying.
    if (own === 'none' && controlRisk(s.name) === 'money') return s.form.some((n) => handsIn(n) && controlRisk(n.name) === 'money');
    return own === 'none' || (own === 'money' && WHOLE.method.test(name)) || (own === 'caution' && WHOLE.agrees.test(name));
  }
  if (isButton(s)) {
    // Opens a message to write: there is none yet to send.
    if (/^(reply|reply all|forward|compose)$/i.test(name)) return !s.form.some(holdsText);
    if (WHOLE.keeps.test(name)) return true;
    if (own === 'none' && WHOLE.aside.test(name)) return true;
    if (WHOLE.later.test(name) || WHOLE.view.test(name) || WHOLE.look.test(name)) return true;
    // A way out is one where there is something to get out of: the button beside it that does it.
    return (backsOut(name) || /^no,? thanks?( you)?$/i.test(name)) && !CANCELS.test(readable(s.page)) && s.form.some((n) => isButton(n) && !backsOut(readable(n.name)) && says(n.name) !== 'none');
  }
  if (s.role === 'link' || s.role === 'tab') {
    // Only the price in it was suspicious: a thing for sale, not its sale.
    if (own === 'none' && controlRisk(s.name) !== 'none') return true;
    return s.role === 'link' && (WHOLE.reads.test(name) || WHOLE.opens.test(name));
  }
  return false;
}
/** What a "Cancel" may be of: then it is no way out. */
const CANCELS = /\bcancel(l?ing|l?ed|lation)?\s+(of )?(your |the |this |my )?\w*\s?(order|subscription|booking|reservation|membership|plan|account|payment|appointment|trip|ticket|flight|table|visit)\b/i;

/** A button that goes a step on, looks something up, changes the form itself or shows something: the form is not handed in by it. */
const STEPS = /^(next|continue|back|previous|search|find|look ?up|check|go|edit|change|clear|reset|add|remove|show|hide|view|see|open|close|expand|collapse|more|less|menu|help|info|calculate|convert|translate|copy|paste|cut|undo|redo|attach|insert|upload|browse|choose|select|pick|use|update (basket|cart|total)|apply (filters?|coupon|code)|sign in|log ?in|refresh|reload|zoom|play|pause|mute|print|export|download|preview|save( draft)?|bold|italic|underline|emoji|gif|sticker|record|camera|scan|today|cancel|dismiss|skip|not now|new|create folder|sort|filter|settings|options|details|profile|account|home|like|follow|star|bookmark|pin|buscar|suchen|weiter|rechercher|suivant|siguiente|cerca|avanti|próximo|खोजें|आगे|\+|-|−|×|x|⋮|…|\.\.\.)\b|^[\W\d_]*$/i;
const COMMITTING = /^(button|push button|switch|radio button|checkbox|toggle button)$/;

/**
 * What a step whose name raised no suspicion commits, told from where it stands: a button nobody can name, in a form that
 * was filled in, hands it in ("IMPS now" beside an amount, an icon called "paper-plane" beside a message); and a page may
 * say what pressing does. `web`: in a page, or an app for messages. Elsewhere fields and buttons stand side by side all
 * the time (a drawing's width, a calculator) and only what is stated counts.
 */
export function commitsAnyway(o: { app: string; web: boolean; role: string; name: string; form: readonly Near[] | null }): 'send' | 'caution' | 'none' {
  if (!o.form || !COMMITTING.test(o.role)) return 'none';
  const name = readable(o.name).trim();
  if (Object.values(WHOLE).some((w) => w.test(name)) || backsOut(name)) return 'none';
  if (statesHarm(o.form.map((n) => n.name).join(' '))) return 'caution';
  if (!isButton(o) || STEPS.test(name) || !(o.web || isMessaging(o.app))) return 'none';
  // With a button in the form that says it hands it in, this one is another.
  if (o.form.some((n) => handsIn(n) && controlRisk(n.name) !== 'none')) return 'none';
  return o.form.some(holdsText) ? 'send' : 'none';
}
