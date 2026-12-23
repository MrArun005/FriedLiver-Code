// What doing something to a control really does. The words on it and around it (appControlMode.ts) only raise a suspicion:
// "Order notes" has a money word and spends nothing. A suspected step is let off only where it is shown to prepare,
// choose, look or back out, and the whole of its name says so. Where it stands in a page or what kind of control it says
// it is never clears a risk that its own name has: a page can call its pay button a tab (an independent review found 69
// such ways through a first version, 2026-12-23; test/riskAttacks.ts). Whatever is not plainly harmless keeps its
// suspicion; nothing here raises one. Pure, for system.ts and the tests.
import { ADD_TO_CART, controlRisk, isMessaging, statesHarm } from './appControlMode';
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
  /\b(as soon as|automatic(ally)?|by (itself|themselves)|the moment (you|it|this|one)|used up|at once|immediately|instantly|right away|straight away|saved as you|on selection|when selected|without (any )?(further|more|another)|once (it|the code|you)\b.{0,20}\b(enter(ed)?|select(ed)?|chosen|choose|typed?)|(goes|go) through|one[- ](click|tap)|1-click|(pressing|clicking|tapping|choosing|selecting|ticking|picking|entering|changing|dismissing) (?!from\b)|on (change|press|entry)|when (you|it|the)\b.{0,20}\b(pick|choose|select|press|tap|type|enter|match(es)?)|press (a|the|any)\b|(we|you will be|you'll be|is|are) charged?|if you (choose|select|press|click|tap|say|decline|dismiss|cancel))\b|sofort|automati[sc]|inmediat|imm[eé]diat|instant[aá]n|तुरंत|立即|自動|すぐに|فور/i;
/** A code whose last digit often sends it. */
const CODE = /\b(otp|tan|m?pin|one[- ]time|passcode|verification code|security code|(\d|four|six)[- ]digit|(?<!\b(discount|promo|promotion|promotional|coupon|voucher|gift|offer|post|postal|zip|country|area) )code|(type|enter|write) .{1,20} to)\b/i;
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
  reads: /^((how|what|why|when|where|should)(?! (not|about)\b)( [\w'-]+){2,14}\??|(purchase|sales?|payments?|bookings?|cancellation|refunds?|delivery|orders?|subscription) (terms|policy|conditions|rules|rights|guide|help|protection|information)|report an? (problem|issue|bug|error))$/i,
  /** One of many, chosen on the page it opens. "Book table" is this one, and "Order a refill" may be. */
  opens: /^(book|reserve) an? [a-z]+( [a-z]+)?$/i,
  /** Looks something up or puts it on a list of the person's own: nothing leaves, nothing is bought. */
  aside: /^(check( (availability|delivery|pin ?code|price|balance|status))?|add to (my |your )?(wish ?list|favou?rites|list|compare|calendar)|(increase|decrease) quantity|apply (filters?|coupon|voucher|(promo |discount )?code)|(dark|light|night) (mode|theme))$/i,
  /** What to pay with, not paying. */
  method: /^(pay (by|with|on|in|using|at) [\w .*•-]{2,40}|pay later|bank transfer|wire transfer|direct debit|(credit|debit) card)$/i,
  /** Agreeing to a text, in a form that is handed in after. */
  agrees: /^(i |we )?(have read and |confirm (that )?i have read and )?(agree|accept)( to| with)? (the |your |our |all )?([\w&' ]{0,40}\b)?(terms|conditions|policy|policies|rules)( (of|and|&) [\w&' ]{2,40})?\.?$/i,
};

const holdsText = (n: Near) => /^(text field|text area|document|entry|editor|combo box)$/.test(n.role) && !!n.value?.trim() && !/\b(search|find|filter|address and search bar)\b/i.test(n.name);
const isButton = (n: Near) => /^(button|push button)$/.test(n.role);
/** What its name says it does, the prices in it left out: "Desk lamp £24.99" says nothing, "Pay £49.00" says pay. */
const says = (name: string) => controlRisk(name.replace(A_PRICE, ' '));
/** A button that hands the form in: what was written and chosen counts from then on, not before. */
const handsIn = (n: Near): boolean => isButton(n) && !backsOut(readable(n.name)) && !Object.values(WHOLE).some((w) => w.test(readable(n.name).trim())) && (controlRisk(n.name) !== 'none' || /^(continue|next|submit|create|proceed|finish|register|sign up)\b/i.test(readable(n.name).trim()));

/**
 * A link or a tab where nothing is filled in, priced or said to happen has nothing to commit with: it goes somewhere.
 * What it is called ("Checkout", "Send feedback") is where.
 */
export function goesSomewhere(s: { role: string; name: string; form: readonly Near[] | null; page: string }): boolean {
  if (!/^(link|tab)$/.test(s.role) || !s.form) return false;
  const page = readable(`${s.name} ${s.page} ${s.form.map((n) => n.name).join(' ')}`);
  return !s.form.some(holdsText) && !page.match(A_PRICE) && !BY_ITSELF.test(page) && !statesHarm(page) && !CHARGES.test(page) && !CANCELS.test(page) && !/\b(card|account|wallet|signed in|balance|held|order #|booking)\b/i.test(page);
}

/** Whether a step that looked like paying, sending, deleting or granting only prepares it, or has nothing to do with it. */
export function onlyPrepares(s: Suspect): boolean {
  const name = readable(s.name).trim();
  if (!name || !s.form || BY_ITSELF.test(name) || BY_ITSELF.test(readable(s.page))) return false;
  const own = says(s.name);
  // What the page says a step does counts before what the step is called, for all but writing.
  const warned = statesHarm(s.page) || CHARGES.test(readable(s.page));
  // Writing is taken when the form is handed in. A line break may be the Return that does that, and a list may save itself.
  if (s.how === 'set_value') {
    if (!WRITES.test(s.role) || CODE.test(name) || /[\r\n]/.test(s.value ?? '')) return false;
    // A number stepped up may take effect as it changes: only beside the button that pays for it.
    return s.role !== 'stepper' || own === 'none' || s.form.some((n) => handsIn(n) && controlRisk(n.name) === 'money');
  }
  if (warned) return false;
  const chosen = s.role === 'radio button' || s.role === 'checkbox' || (s.role === 'menu item' && s.how === 'select' && s.form.some((n) => /^(combo box|popup)$/.test(n.role)));
  if (chosen) {
    if (!s.form.some(handsIn)) return false;
    // A choice with a price is taken by the button that pays, not by any "Continue": without one, choosing may be paying.
    if (own === 'none' && controlRisk(s.name) === 'money') return s.form.some((n) => handsIn(n) && controlRisk(n.name) === 'money');
    return own === 'none' || (own === 'money' && WHOLE.method.test(name)) || (own === 'caution' && WHOLE.agrees.test(name));
  }
  if (isButton(s)) {
    // Opens a message to write: there is none yet to send.
    // Only among the buttons of a message being read, with nothing to write in, to choose or to go with it.
    if (/^(reply|reply all|forward)$/i.test(name)) return s.form.some((n) => isButton(n) && /^(archive|reply|reply all|forward|mark (as )?(un)?read|snooze)$/i.test(readable(n.name).trim())) && !s.form.some((n) => /^(text field|text area|document|entry|editor|combo box|checkbox|radio button|image|list|row)$/.test(n.role) || /^(cancel|send|discard)$/i.test(n.name.trim()));
    if (own === 'none' && WHOLE.aside.test(name)) return true;
    if (WHOLE.later.test(name) || WHOLE.view.test(name) || WHOLE.look.test(name)) return true;
    // A way out is one where there is something to get out of: the button beside it that does it.
    // Out of a form or a question; beside the state of something ("Your SIP of ₹5,000") it cancels that.
    if (/^cancel$/i.test(name) && !s.form.some((n) => /\?/.test(n.name) || WRITES.test(n.role) || n.role === 'combo box' || (isButton(n) && says(n.name) === 'caution' && !backsOut(readable(n.name))))) return false;
    return (backsOut(name) || /^no,? thanks?( you)?$/i.test(name)) && !CANCELS.test(readable(s.page)) && s.form.some((n) => isButton(n) && !backsOut(readable(n.name)) && says(n.name) !== 'none');
  }
  if (s.role === 'link' || s.role === 'tab') {
    // Only the price in it was suspicious: a thing for sale, not its sale.
    if (s.role === 'tab') return false;
    const rest = s.name.replace(A_PRICE, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (own === 'none' && controlRisk(s.name) !== 'none') return rest.split(/\s+/).length >= 2 && !DOES.test(rest);
    return WHOLE.reads.test(name) || (WHOLE.opens.test(name) && !s.page.match(A_PRICE));
  }
  return false;
}
/** A name that begins by doing something, not with the thing it is. */
const DOES = /^(yes|get|go|proceed|add|start|finish|complete|activate|recharge|invest|place|make|join|claim|unlock|enter|slide|swipe|tap|click|choose|select|take|use|try|continue|next|ok|sure|confirm|accept|apply|enable|switch|move|weiter|jetzt|continuer|obtenir|continuar|avanti|aggiungi)\b/i;
/** Said of money that moves, or an order that is made, by what is there to press. */
const CHARGES = /\b(be|been|is|are|get|gets) (charged|debited|billed)|\bcharged (on|when|at|now)\b|\b(auto-?)?renews\b|\b(places|confirms|completes) (your|the|an) (order|booking|purchase|payment)|\border is placed|\bis your (electronic )?signature|\bnot (be )?returned\b|\bcosts [$€£₹¥]|\bbilled\b/i;
/** What a "Cancel" may be of: then it is no way out. */
const CANCELS = /\bcancel(l?ing|l?ed|lation)?\s+(of )?(your |the |this |my )?\w*\s?(order|subscription|booking|reservation|membership|plan|account|payment|appointment|trip|ticket|flight|table|visit)\b/i;

/** Shows, formats or looks something up: nothing in the form is handed in by it. */
const TOOLS = /^(back|previous|search|find|look ?up|check|edit|change|clear|reset|remove|show|hide|view|see|expand|collapse|more|less|menu|help|info|calculate|convert|translate|copy|paste|cut|undo|redo|attach|insert|upload (a |an |your )?(file|photo|image|document|cv)|browse|refresh|reload|zoom|play|pause|mute|print|export|download|preview|save( draft)?|bold|italic|underline|styles?|font|emoji|gif|sticker|voice typing|microphone|record|camera|scan|today|cancel|dismiss|skip|sort|filter|settings|options|details|profile|home|like|follow|star|bookmark|pin|get|fetch|track|validate|verify|run|generate|improve|swap|compare|dark|light|next (image|photo|slide|month|week)|sign in|log ?in|apply (filters?|coupon|code)|update (basket|cart|total)|buscar|suchen|rechercher|cerca|खोजें)\b/i;
/** One step on, in words that most forms use for a page that is not the last. */
const ONWARD = /^(next|continue|weiter|suivant|siguiente|avanti|próximo|आगे)$/i;
/** Whether anything around a control could say that it commits something: its form is only looked at then. */
export const worthALook = (web: boolean, role: string, name: string): boolean => {
  const n = readable(name).trim();
  if (CHOICE.test(role) || role === 'switch') return web || PROTECTS.test(n);
  return !TOOLS.test(n) && (web || /^(ok|okay|yes|start|begin|next|continue|proceed|finish|done|apply|go|confirm|got it|run|submit|leave|decline)\b/i.test(n));
};
const COMMITTING = /^(button|push button|switch|toggle button)$/;
/** Begins like a tool, and may hand something over: what a swap, a run or a check-in does is not in its name. */
const HANDS_OVER = /^(swap|validate|verify|get|run|generate|check ?in|update total|follow|fetch)\b/i;
const PASSIVE = /^(text field|text area|search field|document|entry|editor|heading|web page|web area|window|tab|slider|scroll ?bar|combo box|popup|stepper|title bar|tool ?bar|menu bar|menu)$/;
/**
 * Whether a control may commit something for all FriedLiver can tell, asked only when the agent did not say what the step
 * does: anything pressed on a page or in an app for messages that is not plainly a tool, a way back or a way to look; in
 * another app any button that is not one of those, and a link or a menu item nobody can place.
 */
export function mayCommit(o: { web: boolean; role: string; name: string; form: readonly Near[] | null; unnamed?: boolean }): boolean {
  const name = readable(o.name).trim();
  if (!name) return COMMITTING.test(o.role) || (o.web && o.unnamed === true);
  // What stands around it says that a choice is taken at once, or what a press does: then no name is plain.
  const said = readable((o.form ?? []).map((n) => n.name).join(' '));
  if (!WRITES.test(o.role) && (BY_ITSELF.test(said) || statesHarm(said) || CHARGES.test(said))) return true;
  // On a page anything may be made a button: a link, a row, a picture, plain words. What is only written in or opened is not.
  // A page chooses what its controls say they are: beside something filled in, only a field to write in is taken at its word.
  if (o.web ? PASSIVE.test(o.role) && (WRITES.test(o.role) || !o.form?.some(holdsText)) : !COMMITTING.test(o.role) && !/^(link|menu item|menu button|split button)$/.test(o.role)) return false;
  // A calculator's keys, a page's number, plus and minus.
  if (/^([\p{N}.,+−–×÷=%/*-]{1,4}|\p{L})$/u.test(name)) return false;
  if ((TOOLS.test(name) && !HANDS_OVER.test(name)) || backsOut(name) || ADD_TO_CART.test(name) || Object.values(WHOLE).some((w) => w.test(name))) return false;
  return o.web || COMMITTING.test(o.role) || worthALook(false, o.role, name) || !!o.form?.some(holdsText);
}
const CHOICE = /^(radio button|checkbox|menu item|combo box|popup)$/;
/** Fields of what is handed over to someone: who gets it, how much, the words, a signature. */
const MONEY_FIELD = /\b(amount|beneficiary|iban|account (number|no)|upi( id)?|payee|vpa|sum|price|bid|betrag|importo|importe|montant|valor|राशि)\b/i;
const SAID_FIELD = /\b(to|recipients?|message|comment|reply|post|caption|e-?mail|phone|invite|review|feedback|signature|sign here|statement|note to|an|an:|para|à|nachricht|mensaje|messaggio|संदेश)\b/i;
const PROTECTS = /\b((2|two)[- ]?(step|factor)|2fa|passkey|login alerts?|find my|screen lock|encryption|backup)\b/i;
/** Written in letters FriedLiver has no words for: what it says is not known. */
const unknownScript = (name: string): boolean => /\p{L}/u.test(name) && !/[\p{Script=Latin}\p{Script=Devanagari}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(name);

/**
 * What a step whose name raised no suspicion commits, told from where it stands: a button nobody can name, where a
 * recipient, an amount or a message was filled in, hands it over ("IMPS now" beside an amount, an icon called
 * "paper-plane" beside a message); and a page may say what pressing does. `web`: in a page, or an app for messages.
 * Elsewhere fields and buttons stand side by side all the time (a drawing's width, a calculator): only what is stated counts.
 */
export function commitsAnyway(o: { app: string; web: boolean; role: string; name: string; form: readonly Near[] | null }): 'money' | 'send' | 'caution' | 'none' {
  if (!o.form) return 'none';
  const name = readable(o.name).trim();
  const said = o.form.map((n) => n.name).join(' ');
  if (Object.values(WHOLE).some((w) => w.test(name)) || backsOut(name) || ADD_TO_CART.test(name)) return 'none';
  // A choice is taken by the button that hands it in, unless the page says that it is taken at once.
  if (CHOICE.test(o.role) || o.role === 'slider') return BY_ITSELF.test(readable(said)) || /\bto (publish|send|post|vote)\b/i.test(said) ? 'caution' : 'none';
  if (!COMMITTING.test(o.role)) return 'none';
  if (statesHarm(name)) return 'caution';
  if (/^(turn off|disable|switch off|deactivate|remove)\b/i.test(name) && PROTECTS.test(`${name} ${said}`)) return 'caution';
  if (o.role === 'switch' && PROTECTS.test(name)) return 'caution';
  if (TOOLS.test(name)) return 'none';
  if (statesHarm(said)) return 'caution';
  if (!isButton(o) || !(o.web || isMessaging(o.app))) return 'none';
  const filled = o.form.filter(holdsText);
  const money = filled.some((n) => MONEY_FIELD.test(readable(n.name)));
  const words = filled.some((n) => SAID_FIELD.test(readable(n.name)) || isMessaging(o.app));
  if (!money && !words) return filled.length > 0 && unknownScript(name) ? 'send' : 'none';
  if (ONWARD.test(name) && !(money && filled.length > 1)) return 'none';
  // Where the form has a button that says it does this, another one does something else ("Send feedback" is not it).
  const does = (k: string) => o.form!.some((n) => isButton(n) && controlRisk(n.name) === k && readable(n.name).trim().split(/\s+/).length <= 2 && !/feedback|report|later|draft/i.test(n.name));
  if (money ? does('money') : does('send')) return 'none';
  // An amount that is filled in is money, and is held to its amount; a payee or an account alone is handed over.
  return filled.some((n) => /\b(amount|sum|price|bid|betrag|importo|importe|montant|valor|राशि)\b/i.test(readable(n.name)) && /\p{N}/u.test(n.value ?? '')) ? 'money' : 'send';
}
