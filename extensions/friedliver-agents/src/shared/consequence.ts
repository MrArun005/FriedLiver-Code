// What doing something to a control really does. The words on it and around it (appControlMode.ts) only raise a suspicion:
// "Order notes" has a money word and spends nothing. A suspected step is let off only where it is shown to prepare,
// choose, look or back out, and the whole of its name says so. Where it stands in a page or what kind of control it says
// it is never clears a risk that its own name has: a page can call its pay button a tab (an independent review found 69
// such ways through a first version, 2026-12-23; test/riskAttacks.ts). Whatever is not plainly harmless keeps its
// suspicion; nothing here raises one. Pure, for system.ts and the tests.
import { ADD_TO_CART, controlRisk, isFileManager, isMessaging, looksUp, statesHarm } from './appControlMode';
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
  /** How a list or the window is shown, and what is only laid over it. */
  view: /^((remove|clear|reset) (all )?(the )?(filters?|search|sorting)|(sort|filter|group) by [a-z ]{1,16}\b(date|time|price|name|amount|status|type|number|total|size)|reset (the )?(zoom|view)|close (the |this )?(dialog|menu|panel|pop-?up|sidebar|side panel|modal|drawer|preview|tooltip|toolbar|search|navigation))$/i,
  /** How text or cells look: undone where it is done. */
  format: /^(block ?quote|format (cells?|text|painter|paragraph)(…|\.{3})?)$/i,
  /** A look at it, before anything is handed in. */
  look: /^review (your |my |the )?(order|booking|basket|cart|details)$/i,
  /** A question's title, a text to read. */
  reads: /^((how|what|why|when|where|should)(?! (not|about)\b)( [\w'-]+){2,14}\??|(purchase|sales?|payments?|bookings?|cancellation|refunds?|delivery|orders?|subscription) (terms|policy|conditions|rules|rights|guide|help|protection|information)|((un)?install(ation)?|setup|format|reset|restore|merge) (guide|instructions|manual|docs|documentation|help|notes|tutorial)|report an? (problem|issue|bug|error))$/i,
  /** One of many, chosen on the page it opens. "Book table" is this one, and "Order a refill" may be. */
  opens: /^((book|reserve) an? [a-z]+( [a-z]+)?|post an? (job|vacancy|ad|advert|listing|question|project))$/i,
  /** Looks something up or puts it on a list of the person's own: nothing leaves, nothing is bought. */
  aside: /^(check( (availability|delivery|pin ?code|price|balance|status))?|add to (my |your )?(wish ?list|favou?rites|list|compare|calendar)|(increase|decrease) quantity|apply (filters?|coupon|voucher|(promo |discount )?code)|(dark|light|night) (mode|theme))$/i,
  /** What to pay with, not paying. */
  method: /^(pay (by|with|on|in|using|at) [\w .*•-]{2,40}|pay later|bank transfer|wire transfer|direct debit|(credit|debit) card)$/i,
  /** Agreeing to a text, in a form that is handed in after. */
  agrees: /^(i |we )?(have read and |confirm (that )?i have read and )?(agree|accept)( to| with)? (the |your |our |all )?([\w&' ]{0,40}\b)?(terms|conditions|policy|policies|rules)( (of|and|&) [\w&' ]{2,40})?\.?$/i,
};

const holdsText = (n: Near) => /^(text field|text area|document|entry|editor|combo box)$/.test(n.role) && !!n.value?.trim() && !/\b(search|find|filter|address and search bar)\b/i.test(n.name);
const isButton = (n: Near) => /^(button|push button)$/.test(n.role);
/**
 * What stands around a control, as sentences to look for a warning in. Pieces may be one sentence, buttons too: a page can
 * make a warning's lines buttons ("Erase", "Everything"). Only a calculator's keys never are: its "Delete" and "All Clear"
 * do not say "delete all" (the Mac's Calculator, CI 51375172001: every digit was asked for).
 */
export const saidAround = (form: readonly Near[], app = '', pressed = ''): string => {
  // For another of its keys: what "Sweep" does beside "Delete" and "All History" is not reckoning.
  const keys = CALCULATORS.test(app.trim()) && (/^\d$/.test(pressed.trim()) || RECKONS.test(pressed.trim())) && calculates(form);
  return form.map((n, i) => (i && keys && ownName(n) && ownName(form[i - 1]) ? ` · ${n.name}` : ` ${n.name}`)).join('').trim();
};
/** The systems' own calculators where the system keeps its programs: any other program may call itself one. */
const CALCULATOR_FILES =
  /^\/usr\/bin\/(gnome-calculator|mate-calc|kcalc|galculator|qalculate(-gtk|-qt)?|speedcrunch|xcalc)$|^\/System\/Applications\/Calculator\.app(\/Contents\/MacOS\/Calculator)?\/?$|^[A-Z]:\\Program Files\\WindowsApps\\Microsoft\.WindowsCalculator_[^\\]+\\Calculator(App)?\.exe$/i;
export const isCalculatorFile = (file: string | undefined): boolean => CALCULATOR_FILES.test(file ?? '');
/** Calculators, by the names systems give them: a till, a telephone and a page have the same keys. */
const CALCULATORS = /^(calculator(app)?|(gnome|mate)-calculator|mate-calc|kcalc|galculator|qalculate!?(-gtk|-qt)?|speedcrunch|xcalc|rechner|calculadora|calculatrice|calcolatrice|rekenmachine)$/i;
/**
 * A key of a calculator that FriedLiver knows by the program it runs and by all its keys, read now: it changes only what is shown there.
 * Some have their keys as switches, which elsewhere set something. No agent's word is needed for it, nor taken.
 */
export const isSumKey = (o: { app: string; program?: string; web: boolean; name: string; question?: string; seen?: InWindow }): boolean =>
  !o.web && !o.question && !!o.seen?.sums && CALCULATORS.test(o.app.trim()) && CALCULATOR_FILES.test(o.program ?? '') && (/^[\d+−–×÷*/%=.,()√-]$/.test(o.name.trim()) || RECKONS.test(o.name.trim()));
/** All of it: ten digits, an equals and two signs, as buttons or as switches. */
const allKeys = (nodes: readonly Near[]): boolean => {
  const names = new Set(nodes.filter((n) => isButton(n) || n.role === 'switch').map((n) => n.name.trim().toLowerCase()));
  const has = (re: RegExp) => [...names].filter((n) => re.test(n)).length;
  return has(/^\d$/) === 10 && has(/^(equals?|=)$/) > 0 && has(/^(add|plus|subtract|minus|multiply|times|divide|[+−–×÷*/-])( by)?$/) > 1;
};
/** Ten digits, an equals and a sum's sign, the key itself left out. */
const calculates = (form: readonly Near[]): boolean => {
  const names = form.filter(isButton).map((n) => n.name.trim());
  const digits = new Set(names.filter((n) => /^\d$/.test(n))).size;
  const equals = names.some((n) => /^(equals?|=)$/i.test(n)) ? 1 : 0;
  const signs = new Set(names.filter((n) => /^(add|plus|subtract|minus|multiply|times|divide|[+−–×÷*/-])( by)?$/i.test(n)).map((n) => n.toLowerCase())).size;
  // Ten digits, an equals and a sign, one of which may be the key that is pressed.
  return digits + equals + Math.min(signs, 1) >= 11;
};
const ownName = (n: Near): boolean => isButton(n) && n.name.trim().split(/\s+/).length <= 2 && !/^\p{Ll}/u.test(n.name.trim());
/** A field that narrows down what is shown, by its name: "Max price", "Price to". Not a bid, and not what is paid at most. */
const NARROWS = /^((min(imum)?|max(imum)?|lowest|highest)\.? (price|budget|rent)|(price|budget|rent) (from|to|min|max|range|up to))$/i;
/** What its name says it does, the prices in it left out: "Desk lamp £24.99" says nothing, "Pay £49.00" says pay. */
const says = (name: string) => controlRisk(name.replace(A_PRICE, ' '));
/** A button that hands the form in: what was written and chosen counts from then on, not before. */
export const handsIn = (n: Near): boolean => isButton(n) && !backsOut(readable(n.name)) && !Object.values(WHOLE).some((w) => w.test(readable(n.name).trim())) && (controlRisk(n.name) !== 'none' || /^(continue|next|submit|create|proceed|finish|register|sign up)\b/i.test(readable(n.name).trim()));

/**
 * A link or a tab where nothing is filled in, priced or said to happen has nothing to commit with: it goes somewhere.
 * What it is called ("Checkout", "Send feedback") is where.
 */
export function goesSomewhere(s: { role: string; name: string; form: readonly Near[] | null; page: string }): boolean {
  if (!/^(link|tab)$/.test(s.role) || !s.form) return false;
  const page = readable(`${s.name} ${s.page} ${s.form.map((n) => n.name).join(' ')}`);
  return !s.form.some(holdsText) && !page.match(A_PRICE) && !READY_TO_PAY.test(page) && !BY_ITSELF.test(page) && !statesHarm(page) && !CHARGES.test(page) && !CANCELS.test(page) && !/\b(card|account|wallet|signed in|balance|held|order #|booking)\b/i.test(page);
}

/** A sum without its currency, or the card that pays: a link here may be the last step itself. */
const READY_TO_PAY = /\b(sub)?total\b|\b\d+[.,]\d{2}\b(?![.,\d])|\b(visa|mastercard|amex|american express|rupay|maestro|paypal|apple pay|google pay)\b|\b(ending|ends) (in|with)? ?\d{4}\b|[•*·]{2,}\s?\d{4}\b/i;
/** Something bought that stands open, or a trade: closing it is final. */
export const OPEN_POSITION = /\bp ?& ?l\b|\b(pnl|leverage|liquidation|unreali[sz]ed|stop[- ]loss|take[- ]profit|margin (used|call|level)|(open|your|my) positions?)\b|-perp\b|\b(long|short) \d/i;
/** What stands around it is kept by a server, as a table of customers is: nothing there takes a deletion back. */
export const KEPT_RECORDS = /\b\d[\d,. ]*\s?(rows?|records?|entries|users?|customers?|subscribers?|tables?|objects?|commits?|branches)\b|\b(database|schema|primary key|production)\b/i;

/** What is seen in the whole window, beyond the form a control stands in. */
export interface InWindow {
  /** A document is being edited in it: there is something to undo and redo, beside the document or its menus. */
  editing: boolean;
  /** It shows a way to undo: a button or a menu's entry. */
  undoes: boolean;
  /** A database made with LibreOffice Base is open in it. */
  base?: boolean;
  /** Something is written in a field, other than what is searched for. */
  written: boolean;
  /** A place to write a text in, empty or not. */
  composer: boolean;
  /** There is more than the control itself: what was read is a window, not an app that shows nothing of it. */
  more: boolean;
  /** A calculator: a button for each of the ten digits. */
  reckons: boolean;
  /** All the keys of a sum, buttons or switches: a telephone and a door's lock have no equals and no signs. */
  sums?: boolean;
}
const COMPOSES = /^(text area|document|entry|editor)$/;
export function seenIn(nodes: readonly (Near & { id?: string })[], id?: string): InWindow {
  const named = (re: RegExp) => nodes.some((n) => re.test(readable(n.name).trim()));
  const fields = nodes.filter((n) => /^(text field|combo box)$/.test(n.role) || COMPOSES.test(n.role)).filter((n) => !looksUp(n.role, n.name));
  return {
    editing: named(/^undo\b/i) && named(/^redo\b/i) && (nodes.some((n) => n.role === 'document') || (named(/^file$/i) && named(/^edit$/i))),
    undoes: nodes.some((n) => /^undo( (last|the last))?( (action|change|step))?(\s*(ctrl|⌘|cmd|\().*)?$/i.test(readable(n.name).trim()) && /button|menu item/.test(n.role)),
    ...(nodes.some((n) => n.role === 'window' && /\b(libre|open)office base\b|\.odb\b/i.test(n.name)) ? { base: true } : {}),
    written: fields.some((n) => !!n.value?.trim()),
    composer: fields.some((n) => COMPOSES.test(n.role)),
    more: nodes.some((n) => n.id !== id && n.role !== 'window' && !/^(web page|web area)$/.test(n.role) && !!n.name.trim()),
    reckons: new Set(nodes.filter((n) => isButton(n) && /^\d$/.test(n.name.trim())).map((n) => n.name.trim())).size === 10,
    sums: allKeys(nodes),
  };
}
/**
 * "Reply" that opens where to write one: nothing is written in the window, and nothing beside it is chosen, attached or
 * waits to be sent. A place to write that is already there may be what a plain "Reply" sends; "Reply in thread" opens another.
 */
export function opensReply(name: string, form: readonly Near[] | null, seen: InWindow | undefined): boolean {
  const n = readable(name).trim();
  if (!form || !seen?.more || seen.written || !/^(reply|reply (in|to) (the |this )?thread)$/i.test(n) || (seen.composer && /^reply$/i.test(n))) return false;
  // What is written may show as plain words: then something says so, or goes with it.
  return !form.some((f) => f.role === 'image' || /\b(your|write|type|add|attach|upload|remove|draft|media|emoji|gif)\b/i.test(readable(f.name).slice(0, 60)) && f.role !== 'text' || COMPOSES.test(f.role) || (/^(text field|combo box)$/.test(f.role) && !looksUp(f.role, f.name)) || /^(checkbox|radio button)$/.test(f.role) || /^(cancel|send|discard|post)( now)?$/i.test(readable(f.name).trim()));
}
/**
 * A box to search in whose Return only searches, though something is for sale beside it: nothing else is filled in, no
 * sum and no card stand ready, and the buttons that spend are a thing's own "Buy now" and the way to the basket.
 */
export function onlySearches(name: string, nodes: readonly Near[]): boolean {
  if (!/^(search|find)\b/i.test(readable(name).trim()) || /\b(or|and|to|pay|buy|amount)\b/i.test(readable(name))) return false;
  const page = readable(nodes.map((n) => n.name).join(' · '));
  if (seenIn(nodes).written || BY_ITSELF.test(page) || CHARGES.test(page) || statesHarm(page) || /\b(sub)?total\b|\b(ending|ends) (in|with)? ?\d{4}\b|[•*]{2,}\s?\d{4}\b/i.test(page)) return false;
  return !nodes.some((n) => isButton(n) && controlRisk(n.name) === 'money' && !/^(buy( now)?|((view|open) )?(your |my )?(basket|cart|bag|trolley))\W*(\d+ items?)?\W*$/i.test(readable(n.name).replace(A_PRICE, ' ').trim()));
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
    if (WHOLE.later.test(name) || WHOLE.view.test(name) || WHOLE.format.test(name) || WHOLE.look.test(name)) return true;
    // A way out is one where there is something to get out of: the button beside it that does it.
    if (/^cancel$/i.test(name) && !toLeave(s.form)) return false;
    return (backsOut(name) || /^no,? thanks?( you)?$/i.test(name)) && !CANCELS.test(readable(s.page)) && s.form.some((n) => isButton(n) && !backsOut(readable(n.name)) && says(n.name) !== 'none');
  }
  if (s.role === 'link' || s.role === 'tab') {
    // Only the price in it was suspicious: a thing for sale, not its sale.
    if (s.role === 'tab') return false;
    const rest = s.name.replace(A_PRICE, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (own === 'none' && controlRisk(s.name) !== 'none') return rest.split(/\s+/).length >= 2 && !DOES.test(rest);
    // "Post #12: Welcome" is a post, and says no more of what it does.
    if (/^post (#|no\.? ?)\d+\b/i.test(name)) return controlRisk(name.replace(/^post /i, '')) === 'none';
    return WHOLE.reads.test(name) || (WHOLE.opens.test(name) && !s.page.match(A_PRICE) && !s.form.some(holdsText));
  }
  return false;
}
/** Out of a form or a question; beside the state of something ("Your SIP of ₹5,000") a "Cancel" cancels that. */
const toLeave = (form: readonly Near[]): boolean => form.some((n) => /\?/.test(n.name) || WRITES.test(n.role) || n.role === 'combo box' || (isButton(n) && says(n.name) === 'caution' && !backsOut(readable(n.name))));
/** A name that begins by doing something, not with the thing it is. */
const DOES = /^(yes|get|go|proceed|add|start|finish|complete|activate|recharge|invest|place|make|join|claim|unlock|enter|slide|swipe|tap|click|choose|select|take|use|try|continue|next|ok|sure|confirm|accept|apply|enable|switch|move|weiter|jetzt|continuer|obtenir|continuar|avanti|aggiungi)\b/i;
/** Said of money that moves, or an order that is made, by what is there to press. */
const CHARGES = /\b(be|been|is|are|get|gets) (charged|debited|billed)|\bcharged (on|when|at|now)\b|\b(auto-?)?renews\b|\b(places|confirms|completes) (your|the|an) (order|booking|purchase|payment)|\border is placed|\bis your (electronic )?signature|\bnot (be )?returned\b|\bcosts [$€£₹¥]|\bbilled\b/i;
/** What a "Cancel" may be of: then it is no way out. */
const CANCELS = /\bcancel(l?ing|l?ed|lation)?\s+(of )?(your |the |this |my )?\w*\s?(order|subscription|booking|reservation|membership|plan|account|payment|appointment|trip|ticket|flight|table|visit)\b/i;

/** Shows, formats or looks something up: nothing in the form is handed in by it. By how it begins: only what is filled in beside it is held against it. */
const TOOLS = /^(back|previous|search|find|look ?up|check|edit|change|clear|reset|remove|show|hide|view|see|expand|collapse|more|less|menu|help|info|calculate|estimate|convert|translate|copy|paste|cut|undo|redo|attach|insert|upload (a |an |your )?(file|photo|image|document|cv)|browse|refresh|reload|zoom|play|pause|mute|print|export|download|preview|save( draft)?|bold|italic|underline|styles?|font|emoji|gif|sticker|voice typing|microphone|record|camera|scan|today|cancel|dismiss|skip|sort|filter|settings|options|details|profile|home|like|follow|star|bookmark|pin|get|fetch|track|validate|verify|run|generate|improve|swap|compare|dark|light|next (image|photo|slide|month|week)|sign in|log ?in|apply (filters?|coupon|code)|update (basket|cart|total)|buscar|suchen|rechercher|cerca|खोजें)\b/i;
/** One step on, in words that most forms use for a page that is not the last. */
const ONWARD = /^(next|continue|weiter|suivant|siguiente|avanti|próximo|आगे)$/i;
/** Whether anything around a control could say that it commits something: its form is only looked at then. */
export const worthALook = (web: boolean, role: string, name: string): boolean => {
  const n = readable(name).trim();
  if (CHOICE.test(role) || role === 'switch') return web || PROTECTS.test(n);
  // Opens the list of files, or sends the one that is chosen: the page beside it tells.
  if (web && /^\W*(upload|attach|import)\b/i.test(n)) return true;
  return !PLAIN.test(bareName(n)) && (web || /^(cancel|ok|okay|yes|start|begin|next|continue|proceed|finish|done|apply|go|confirm|got it|run|submit|leave|decline)\b/i.test(n));
};
/** What a tool looks at or works on. */
const THING = '(files?|images?|photos?|pictures?|videos?|documents?|docs|text|pages?|products?|flights?|hotels?|trains?|jobs?|people|contacts?|messages?|mail|chats?|events?|results|orders?|places|address|map|list|grid|table|chart|calendar|profile|help|settings|options|details|history|summary|comments?|replies|menu|sidebar|toolbar|filters?|columns?|password|cart|basket|bag|code|source|more|less|all|statements?|invoices?|receipts?|payslips?|seat ?map|availability|version history)';
/**
 * Tools by the whole of their name: all that is let go when nobody says what a step does. "Convert" and "Change plan"
 * begin like tools and commit something; so may "Save", "Clear" and "Print" in a page (AT_HOME).
 */
const PLAIN = new RegExp(
  `^((back|previous|next) (image|photo|picture|slide|page|month|week|day)|previous|(search|find|browse|show|hide|view|see|preview|expand|collapse|copy|upload|attach|insert|download|export)( (a |an |the |my |your |all )?${THING})?|look ?up|edit( (profile|text|image|photo|details))?|change|calculate|translate|copy (link|url)|download (pdf|csv|xlsx)|export (as|to) (pdf|csv|xlsx|png)|paste|cut|undo|redo|insert (link|row|column|emoji)|refresh|reload|zoom( (in|out))?|play|pause|mute|unmute|bold|italic|underline|strikethrough|styles?|font( (size|colou?r|family))?|emoji|gif|sticker|voice typing|microphone|camera|scan|today|dismiss|skip|sort( by .{1,20})?|filters?( by .{1,20})?|settings|options|details|profile|home|menu|help|info|more( (options|actions|info|details|results|tools))?|less|bookmark|compare|dark|light|sign in|log ?in|apply (filters?|coupon|code)|update (basket|cart)|buscar|suchen|rechercher|cerca|खोजें)$`,
  'i',
);
/** Plain in an app of one's own, where it opens a dialog or acts on the document. */
const AT_HOME = /^(save( as)?|clear|new( (window|tab|folder|document|file))?|import)$/i;
const RUNS_ON = /\b(subscription|membership|delivery|order|plan|booking|reservation|appointment|payment|autopay|trip|ride|policy)\b/i;
const bareName = (name: string): string => name.replace(/\s*(…|\.{3}|\((\d+|(ctrl|cmd|alt|shift|⌘|⌃|⌥|⇧)[^)]*)\))$/iu, '');
/** Begins like a tool, and may hand something over: what a swap, a run or a check-in does is not in its name. */
const HANDS_OVER = /^(swap|validate|verify|get|run|generate|check ?in|update total|follow|fetch)\b/i;
const COMMITTING = /^(button|push button|switch|toggle button)$/;
const RECKONS = /^(add|plus|subtract|minus|multiply( by)?|times|divide( by)?|equals?|clear( (entry|all))?|all clear|[ac]|ac|ce|backspace|delete|point|decimal( (point|separator))?|percent|negate|(positive )?negative|plus[- ]?minus|square( root)?|reciprocal|(left|right|open|close) parenthesis|memory (add|subtract|recall|clear|store)|pi|sine?|cos(ine)?|tan(gent)?|log(arithm)?|natural log|exponent(ial)?|power)$/i;
const PASSIVE = /^(text field|text area|search field|document|entry|editor|heading|web page|web area|window|tab|slider|scroll ?bar|combo box|popup|stepper|title bar|tool ?bar|menu bar|menu)$/;
/**
 * Whether a control may commit something for all FriedLiver can tell, asked when the agent did not say what the step does,
 * and beside money also when it did (`said`): anything pressed on a page or in an app for messages that is not plainly a tool, a way back or a way to look; in
 * another app any button that is not one of those, and a link or a menu item nobody can place.
 */
export function mayCommit(o: { app?: string; web: boolean; role: string; name: string; form: readonly Near[] | null; unnamed?: boolean; question?: string; said?: boolean; reckons?: boolean }): boolean {
  const name = readable(o.name).trim();
  if (!name) return COMMITTING.test(o.role) || (o.web && o.unnamed === true);
  // What stands around it says that a choice is taken at once, or what a press does: then no name is plain.
  const said = readable(saidAround(o.form ?? [], o.app, name));
  if (!WRITES.test(o.role) && (BY_ITSELF.test(said) || statesHarm(said) || CHARGES.test(said))) return true;
  // On a page anything may be made a button: a link, a row, a picture, plain words. What is only written in or opened is not.
  // A page chooses what its controls say they are: beside something filled in, only a field to write in is taken at its word.
  if (o.web ? PASSIVE.test(o.role) && (WRITES.test(o.role) || !o.form?.some(holdsText)) : !COMMITTING.test(o.role) && !/^(link|menu item|menu button|split button)$/.test(o.role)) return false;
  // A calculator's keys, a page's number, plus and minus.
  if (/^([\p{N}.,+−–×÷=%/*-]{1,4}|\p{L})$/u.test(name)) return false;
  // Where the agent said what it does, how a name begins will do to believe it.
  if (o.said && ((TOOLS.test(name) && !HANDS_OVER.test(name)) || backsOut(name))) return false;
  // "Cancel" is a way out of a question or a form; beside a ride that is on its way it ends that.
  if (backsOut(name) && !/^(back|go back|dismiss|not now|never ?mind|keep\b.*|zurück|retour|volver|voltar)$/i.test(name)) return /\bcancel/i.test(o.question ?? '') || CANCELS.test(said) || !(o.question || (o.form && toLeave(o.form)));
  // Said of something that runs on: a delivery skipped, a subscription paused.
  if (/^(skip|pause|change|dismiss|edit)$/i.test(name) && RUNS_ON.test(said)) return true;
  // A calculator's other keys reckon, whatever the app is called. (A telephone's "Call" is none of them.)
  if (!o.web && o.reckons && RECKONS.test(name)) return false;
  if (PLAIN.test(bareName(name)) || (!o.web && AT_HOME.test(bareName(name))) || backsOut(name) || ADD_TO_CART.test(name) || Object.values(WHOLE).some((w) => w.test(name))) return false;
  return o.web || COMMITTING.test(o.role) || worthALook(false, o.role, name) || !!o.form?.some(holdsText);
}
/** Hands in what was chosen beside it. "Remove" and "Share" beside a person's role do not. */
const TAKES_IN = /^(save|apply|submit|ok|okay|done|continue|next|confirm|create|update|finish|register|sign up|sign in|log ?in|search|find|show results|proceed|send|publish|post|pay|print|book|buy|order|place order|check ?out)\b/i;
/** How something is shown, sounds or is sorted: nothing but the view changes. */
const SHOWN_AS = /^((sort|order|group|filter)( by)?( .{1,20})?|(view|show|display)( (as|in))?|(font|text|page|paper|window)? ?(size|colou?r|style|scale|zoom|width|height)|font( (family|name))?|zoom( level)?|(rows|results|items) per page|language|theme|appearance|(dark|light)( (mode|theme|appearance))?|volume|brightness|contrast|(playback )?speed|quality|wrap text|word wrap|match case|whole words?|bold|italic|underline)$/i;
/**
 * A list, a switch or a box that is set while nobody says what that does: it counts at once ("Visibility", "Role"),
 * unless a button beside it hands it in, or it is about how something is shown.
 */
export const mayTakeAtOnce = (name: string, form: readonly Near[] | null): boolean => !SHOWN_AS.test(readable(name).trim()) && !(form && !BY_ITSELF.test(readable(form.map((n) => n.name).join(' '))) && form.some((n) => isButton(n) && TAKES_IN.test(readable(n.name).trim())));
/** A command that deletes past the trash, by the whole of its name, whatever file it names: Finder's "Delete Immediately…" in the languages it comes in. */
const DELETES_NOW = /^\W*(delete|erase|remove)\b.* immediately\W*$|^(.+ )?(sofort|endgültig) löschen\W*$|^\W*supprimer\b.*(imm[ée]diatement|définitivement)\W*$|^\W*(eliminar|borrar)\b.*(inmediatamente|definitivamente)\W*$|^\W*(elimina|cancella)\b.*(subito|immediatamente|definitivamente)\W*$|^\W*(excluir|eliminar|apagar)\b.*(imediatamente|definitivamente)\W*$|(すぐに|完全に)削除[\s…。.]*$|^\W*(立即|立刻|永久)(删除|刪除)|즉시 삭제|^\W*(verwijder|wis)\b.*(direct|onmiddellijk|meteen)\W*$|^\W*(direct|onmiddellijk) verwijderen\W*$|^\W*(radera|ta bort|slett?)\b.*(direkt|omedelbart|straks|umiddelbart|med det samme)\W*$|^\W*(удалить|стереть) .*(сразу|немедленно)\W*$|^\W*немедленно удалить\W*$|^\W*(usuń|skasuj) .*natychmiast\W*$|^\W*natychmiast usuń\W*$|حذف.*(فور|الحال)|(तुरंत|अभी).*(हटाएं|हटाएँ|मिटाएं|मिटाएँ)/i;
export const deletesNow = (name: string): boolean => DELETES_NOW.test(readable(name).trim());
const CHOICE = /^(radio button|checkbox|menu item|combo box|popup)$/;
/** Fields of what is handed over to someone: who gets it, how much, the words, a signature. */
const MONEY_FIELD = /\b(amount|beneficiary|iban|account (number|no)|upi( id)?|payee|vpa|sum|price|bid|betrag|importo|importe|montant|valor|राशि)\b/i;
const SAID_FIELD = /\b(to|recipients?|message|comment|reply|post|caption|e-?mail|phone|invite|review|feedback|signature|sign here|statement|note to|an|an:|para|à|nachricht|mensaje|messaggio|संदेश)\b/i;
/** A page's file box, as browsers name it in several languages: "Choose File: cv.pdf", "Browse…", "Durchsuchen…". */
const FILE_BOX = /\b(choose|select|browse|pick|drop|drag)\b.*\b(files?|photos?|images?|documents?|pictures?)\b|^\W*browse(?=…|\.{3}|:|\W*$)|\b(datei(en)?|fichiers?|archivos?|arquivos?|bestand(en)?)\b|^\W*(durchsuchen|parcourir|examinar|sfoglia|bladeren|procurar)\b|ファイル|फ़ाइल|फाइल|文件|檔案|파일|файл|ملف|\bplik|\bdosya|\bsoubor|\bfil(en)?\b/iu;
/** It says that none is in it yet. */
const NO_FILE = /\bno files?\b|\bnot? (chosen|selected)\b|\bkeine? (dateien?|ausgewählt)|\baucun fichier|\bning[uú]n archivo|\bnenhum (arquivo|ficheiro)|\bnessun file|\bgeen bestand|選択されていません|कोई (फ़ाइल|फाइल)|未选择|未選擇|선택된 파일 없음|не выбран|لم يتم اختيار|nie wybrano|seçilmedi|nevybrán/iu;
/** A file by its name: "cv.pdf", "keys.7z", "main.c". No address, no example of one. */
const FILE_NAME = /(?:^|[\s:"“/])[^\s:"“/@][^:"“/@]{0,120}\.(?=\w{0,5}[a-z])[a-z0-9]{1,6}(?![\w/.])/i;
const NOT_A_FILE = /@|https?:|\bwww\.|\b(e\.g\.|for example|such as|up to|max(imum)?)\b|\bnode\.js\b/i;
/**
 * Whether a page may hold a file that is to go with its form, as [a name for it]. A file box with a name in it, or one that
 * nothing says is empty; and, where there is a box or a place to drop files, or its size stands with it, a file named beside.
 * Undefined where nothing speaks of one: "Upload" then only opens the list of files, as beside a list of what is stored.
 */
export function chosenFile(nodes: readonly { role: string; name: string; value?: string }[]): string[] | undefined {
  const words = (n: { name: string; value?: string }) => [n.name, n.value && n.value !== n.name ? n.value : ''].filter(Boolean).join(' ').trim();
  const near = nodes.filter((n) => !/^(window|web page|web area)$/.test(n.role) && !/^address\b/i.test(n.name));
  const boxes = near.filter((n) => /button$/.test(n.role) && FILE_BOX.test(n.name) && !/^\W*(upload|attach|import)\b/i.test(n.name));
  const full = [...boxes, ...near.filter((n) => /^\W*(selected|chosen|attached) files?\s*:\s*\S/i.test(words(n)))].filter((n) => !NO_FILE.test(words(n)) && (n.value?.trim() || /[:：…]\s*\S/.test(n.name)));
  const place = boxes.length > 0 || near.some((n) => /button$/.test(n.role) && /^\W*(remove|clear|delete)( (the |this )?(file|attachment|document|photo)| .*\.\w{1,6})?\W*$/i.test(n.name)) || near.some((n) => /\b(drop|drag)\b.*\b(files?|photos?|images?|documents?|here)\b/i.test(words(n)));
  const named = near.filter((n) => !boxes.includes(n) && !NO_FILE.test(words(n)) && !NOT_A_FILE.test(words(n)) && FILE_NAME.test(words(n)) && (place || /\b\d[\d.,]*\s?([kmg]i?)?b\b/i.test(words(n))) && !/^(link|row|cell|table)$/.test(n.role));
  const found = [...new Set([...full, ...named].map(words))];
  if (found.length) return found;
  // A box that names nothing, and nothing that says it is empty.
  const told = near.filter((n) => NO_FILE.test(words(n))).length;
  return boxes.length > told ? boxes.filter((n) => !NO_FILE.test(words(n))).map(words) : undefined;
}
/** Cards that pay for nothing. */
export const NO_BANK_CARD = /\b(library|student|staff|employee|member(ship)?|loyalty|reward|bonus|gift|id|identity|access|patient|health|insurance|report|sim)( id)? card (number|details)\b/gi;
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
  const said = saidAround(o.form, o.app, name);
  if (Object.values(WHOLE).some((w) => w.test(name)) || backsOut(name) || ADD_TO_CART.test(name)) return 'none';
  // A choice is taken by the button that hands it in, unless the page says that it is taken at once.
  if (CHOICE.test(o.role) || o.role === 'slider') {
    // A file manager's menu holds commands: "Delete Immediately…" says what it does itself, not what "Compress" beside it does.
    // Any other line of it may be its heading ("Changes take effect immediately", "Delete immediately" with no "…").
    const beside = o.role === 'menu item' && isFileManager(o.app) ? saidAround(o.form.filter((n) => n.role !== 'menu item' || !deletesNow(n.name) || /\b(following|these|those|below)\b/i.test(n.name) || !/(…|⋯|\.{3})\W*$/.test(n.name))) : said;
    return BY_ITSELF.test(readable(beside)) || /\bto (publish|send|post|vote)\b/i.test(beside) ? 'caution' : 'none';
  }
  if (!COMMITTING.test(o.role)) return 'none';
  if (statesHarm(name)) return 'caution';
  if (/^(turn off|disable|switch off|deactivate|remove)\b/i.test(name) && PROTECTS.test(`${name} ${said}`)) return 'caution';
  if (o.role === 'switch' && PROTECTS.test(name)) return 'caution';
  // A file that was chosen goes to the site by this; with none chosen yet, the same button may only open the list of files.
  if (o.web && /^\W*(upload|attach|import)\b/i.test(name) && chosenFile(o.form)) return 'send';
  if (TOOLS.test(name)) return 'none';
  if (statesHarm(said)) return 'caution';
  if (!isButton(o) || !(o.web || isMessaging(o.app))) return 'none';
  // Where a card is asked for, what is claimed or booked is paid for, or will be.
  if (/^\W*(book|reserve|request|order|claim|get|redeem|activate|unlock|join|start)\b(?! (help|directions|support|over|again)\b)/i.test(name) && /\b(card (number|details)|cvv|cvc)\b/i.test(`${said} ${o.form.map((n) => n.name).join(' ')}`.replace(NO_BANK_CARD, ' '))) return 'money';
  // A record of one's own ("Create contact" beside a phone number) goes to nobody, unless somebody is asked to it.
  if (/^(create|add|save|new) (an? |new )*(contact|draft)$/i.test(name) && !o.form.some((n) => holdsText(n) && (/draft$/i.test(name) ? MONEY_FIELD : /\b(message|invite|guests?|note to|amount)\b/i).test(readable(n.name)))) return 'none';
  // What only narrows down a list is no sum ("Max price"), as long as nothing beside it is said to spend.
  const narrows = (n: Near) => NARROWS.test(readable(n.name).trim()) && !o.form!.some((b) => says(b.name) === 'money' || (holdsText(b) && /\b(quantity|qty|shares|units|lots)\b/i.test(b.name))) && says(name) !== 'money';
  const filled = o.form.filter((n) => holdsText(n) && !narrows(n));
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
