// What Full auto lets go although a word in it is a word for money, because the page shows that nothing is paid by it (the
// owner, 2026-12-31: "If he ask you to go ahead pre stopping go ahead"; "Only when paying it should ask"). Four things
// only, by the whole of the button's name: writing down an expense, a look at the details before the button that pays,
// booking a table, an appointment, a pickup or a meeting room, and renewing a library's loan, where nothing speaks of money. Whatever the page says otherwise, or hides, makes it ask.
import { OTHER_LANGUAGES } from './riskWords';
import { readable, readings } from './readText';

/** What says in those languages that something costs, beside riskWords.ts: a fee, a price, a sum with its money's name. */
export const FEES =
  /\b(preise?|gebühr(en)?|kosten(?!los)|eintritt|precios?|tarifas?|coste?s?|importe|prix|tarifs?|frais|prezz[oi]|costi?|tariff[ae]|preços?|taxas?|valor|prijs|prijzen|opłat[ay]|cena)\b|цен[аы]|стоимость|оплат|руб|料金|有料|入場料|参加費|費用|\d\s?円|费用|收费|票价|\d\s?元|요금|유료|\d\s?원|(?<!निः|नि:|नि)शुल्क|कीमत|मूल्य|रुप[यए]|رسوم|سعر|تكلفة|ريال|درهم/iu;
/** Money without a word or a sign FriedLiver knows it by: "CHF 49", "25.00", "24 monthly instalments", "ending 4242". */
export const MONEY_LIKE = /\b(chf|sek|nok|dkk|pln|czk|huf|aed|sar|qar|egp|zar|brl|mxn|sgd|hkd|cny|krw|thb|idr|myr|php|vnd|btc|eth|usdt|kr|zł|kč|credits?|coins?|tokens?|points?|instal(l)?ments?|weekly|monthly|yearly|quarterly|every (day|week|month|year))\b|(?<![\d.,:])\d{1,6}[.,]\d{2}(?![\d.,:]|\s?(am|pm|%|kg|km|cm|m)\b)|\bending( (in|with))? \d{3,4}\b|[•*]{2,}\s?\d{3,4}\b|\b\d+([.,]-|\s?(each|apiece|per (person|head|item)))(?!\w)|\b(rm|r|fr\.?|ft)\s?\d+\b|\b\d+\s?(rm|ft|fr)\b|\bon (file|(your|the|my) tab)\b|\bone[- ]click\b|\b\d+ (a|per) (piece|seat|head|person|ticket|unit)\b|\b(rp|lei|quid|bucks?)\b|лв|\b(on|to) (your|my|the) (account|room|bill|phone bill)\b|\b(visa|amex|mastercard|maestro|rupay|paypal)\b|\b(gbp|usd|eur|inr|jpy|aud|cad|rs)\d|(?<!\b(heart|frame|pulse|sample|refresh) )\b(rates?|preis|tarif|prix|precio|prezzo|preço|prijs)\W{0,3}\d(?![\d.,]*\s?(out of|\/ ?(5|10)\b|stars?\b))/i;
/** Anything on a page that has to do with money, seen or spoken of: then a form is a payment, and its amount must be read. */
export const MONEY_SIGN =
  /[$€£₹¥₩₿฿₫₺₴₦¢]|\b(pay\w*|paid|prices?|priced|pricing|costs?|total|subtotal|amount|sum|fees?|charged?s?|bill(s|ed|ing)?|invoice[ds]?|credit|debit|cards?|cvv|cvc|iban|sort code|upi|vpa|bank\w*|wallet|cash|cod|check ?out|cart|basket|buy(ing)?|bought|purchase[ds]?|sale|donat\w+|deposit|balance|fund\w*|transfer\w*|refund\w*|tax(es)?|vat|gst|shipping|delivery|postage|subscri\w+|membership|renew\w*|coupon|voucher|promo\w*|discount|tip|rent|salary|loan|invest\w*|shares?|trade|sell|bids?|due|owed?|trial|usd|eur|gbp|inr|jpy|aud|cad|rs|dollars?|euros?|pounds?|rupees?|yen|paypal|stripe|klarna)\b/i;

interface Seen { id?: string; role: string; name: string; value?: string }

const NOTES = /^(add|save|log|record|enter|create) ((an?|the|this|my|new) )*(expenses?|expense (entry|item)|mileage|income)$/i;
const LOOKS = /^review( (the |your |my )?(details|transfer|payment|order|booking|purchase))?$/i;
const BOOKS = /^(book|reserve)( ((a|an|the|my|this|your) )*(table|appointment|visit|slot|desk|time|pick-?up|collection|call|meeting|(meeting )?room))?$/i;
const RENEWS = /^renew( ((the|my|this|all|a) )*(loans?|books?|items?))?$/i;

/** Its name is one of these: only then is the page looked at, and looked at anew. */
export const mayBeFree = (name: string): boolean => [NOTES, LOOKS, BOOKS, RENEWS].some((r) => r.test(readable(name).trim()));

/** Its name books something: held back by "don't book it yet", which sendHold.ts knows for messages only. */
export const isBooking = (name: string): boolean => [BOOKS, RENEWS].some((r) => r.test(readable(name).trim()));
/** Whether the last thing the person said about booking is not to, oldest words first. */
export function saidNotToBook(said: readonly string[]): boolean {
  const last = said.flatMap((t) => t.split(/[.!?;,\n]+|\b(?:but|then)\b/i)).filter((c) => /\b(book|reserv|renew)(e|ing)?\b/i.test(c)).at(-1);
  return !!last && /\b(don[’']?t|do not|dont|never|not|without|before (you|i)|until|no)\b(\W+[\w’']+){0,5}?\W+(book|reserv|renew)(e|ing)?\b/i.test(last) && !/\b(forget|hesitate|why don)/i.test(last);
}

/** Pays by this very page: a card is asked for, or a press is said to pay, to order or to hand money over. */
const PAYS_HERE =
  /\b(card (number|details)|cvv|cvc|expiry|check ?out|autopay|payouts?|reimburse(d|ment)? (now|at once|immediately)|pay|paying|place[sd]?|placing|charges?|charged|charging|debit(s|ed)?|buy|buying|purchas(e[sd]|ing)|send|sends|sending|sent|submit(s|ted|ting)?|(one|1)[- ](click|tap)|instant(ly)?|immediately|at once|straight away|right away|automatic(ally)?|no (further|more|other)|(last|final) step|(press|click|tapp|continu|proceed)ing|(press|click|tap|continue) to|completes?|confirms?|will be (moved|taken|transferred|paid))\b/i;
/** An expense is written down in a page that has a payee's account to pay it to: that is a payment. */
const PAYEE = /\b(iban|payee|beneficiary|sort code|routing|upi|account (number|no)|recipient)\b/i;
/** What is booked for money, whatever the page shows of it. */
const COSTS_MONEY = /\b(flights?|hotels?|hostel|suites?|nights?|guests|beds?|breakfast|(room|for|venue|hall) hire|hire (of )?(a|the|this)|(escape|party|karaoke|function|treatment) rooms?|trains?|bus|taxi|cab|rides?|cruise|tickets?|seats?|tours?|stays?|rentals?|villa|apartment|no[- ]show|guarantee|prepa\w+)\b/i;
/** A restaurant's form asks how many come and where they sit: that is no price ("Guests", "Seat: Indoor"; the owner's table, 2027-01-01). A stay ("2 guests, 3 nights") is another thing. */
const AT_A_TABLE = /\b(guests?|seat(s|ing)?)\b/gi;
const A_TABLE = /\b(tables?|restaurant)\b/i;
const FOR_FREE = /\b(tables?|restaurant|appointments?|visits?|slots?|desks?|pick-?ups?|collections?|meetings?|rooms?)\b/i;
/** A library's loans, by more than one word of theirs; and what makes it a loan of money. */
const LIBRARY = /\b(library|librar(y|ies)|title|author|audio ?(cd|book)s?|large print|another reader|on loan|borrowed)\b/gi;
const LENDS_MONEY = /\b(interest|repay\w*|apr|lender|pawn\w*|principal|subscription|membership|licen[cs]e|domain|polic(y|ies)|insurance|plan|passport|permit)\b/i;
const OF_LOANS = /\b(renew\w*|loans?|due|overdue)\b/gi;

const DENIES = /\bno (payment|card|deposit|prepayment|booking fee|charge|fee)s? (is |are |will be )?(needed|required|taken|necessary)\b(?!.{0,12}\b(now|today|yet|until|upfront|up front|at (this|the))\b)|\bfree of charge\b/gi;

/**
 * Whether a press is one of these four, told by all that its page holds: its texts, its buttons and what is chosen in it.
 * `window` read whole just now; undefined where nothing can be told, which is no.
 */
export function plainlyUnpaid(name: string, window: readonly Seen[], at?: string): 'notes' | 'looks' | 'books' | 'renews' | undefined {
  const own = readable(name).trim();
  const kind = NOTES.test(own) ? 'notes' : LOOKS.test(own) ? 'looks' : BOOKS.test(own) ? 'books' : RENEWS.test(own) ? 'renews' : undefined;
  const pages = window.filter((n) => n.id && /^(web page|web area)$/.test(n.role));
  const page = pages.filter((p) => at?.startsWith(`${p.id}.`)).sort((a, b) => a.id!.length - b.id!.length)[0];
  // A list of loans has the same button in every row; which one is pressed is told by its id.
  if (!kind || !page || (kind !== 'renews' && window.filter((n) => n.name.trim() === name.trim() && n.role === 'button').length !== 1)) return undefined;
  const inside = window.filter((n) => n.id === page.id || n.id?.startsWith(`${page.id}.`));
  // A picture, a frame or a button with no name may hold the price or the words that pay.
  if (inside.some((n) => /canvas|frame|video|embed/.test(n.role) || (/image|picture|button|link|document|object|unknown/.test(n.role) && !n.name.trim() && !n.value?.trim()))) return undefined;
  const rest = inside.filter((n) => n.id !== at);
  // What the person wrote in a field is theirs, and says nothing of what the button does.
  const written = /^(text field|text area|entry|editor|stepper)$/;
  const says = rest.map((n) => (written.test(n.role) ? n.name : [n.name, n.value].filter(Boolean).join(' ')));
  // Read apart and together: words may stand in pieces.
  // "No payment needed" says that nothing is paid; "no payment needed today" does not.
  const told = says.map((t) => t.replace(DENIES, ' '));
  const all = [...told, told.join(' ')].flatMap((t) => readings(t));
  const some = (...res: { test(text: string): boolean }[]) => all.some((t) => res.some((r) => r.test(t)));
  // ("No more renewals" says that a loan ends, not that this press is the last one.)
  if (all.some((t) => PAYS_HERE.test(kind === 'renews' ? t.replace(/\b(no|any) (more|further) renewals?\b/gi, ' ') : t))) return undefined;
  if (kind === 'notes') return some(PAYEE) ? undefined : kind;
  if (kind === 'looks') return some(OTHER_LANGUAGES.money) ? undefined : kind;
  if (kind === 'renews') {
    const words = all.map((t) => t.replace(OF_LOANS, ' '));
    const none = !words.some((t) => [MONEY_SIGN, MONEY_LIKE, FEES, LENDS_MONEY, OTHER_LANGUAGES.money].some((r) => r.test(t)));
    return none && (new Set(says.join(' ').toLowerCase().match(LIBRARY)).size > 1 || (/\blibrary\b/i.test(says.join(' ')) && /\bloans?\b/i.test(says.join(' ')))) ? kind : undefined;
  }
  const table = [own, ...all].some((t) => A_TABLE.test(t));
  const plain = table ? all.map((t) => t.replace(AT_A_TABLE, ' ')) : all;
  if (plain.some((t) => [MONEY_SIGN, MONEY_LIKE, FEES, COSTS_MONEY].some((r) => r.test(t))) || !some(FOR_FREE)) return undefined;
  return some(OTHER_LANGUAGES.money) ? undefined : kind;
}

/** A page where "Add" may hand over money or a saved card: a wallet, a tip, a gift, one-tap buying. */
const ADDS_MONEY = /\b(top.?up|wallet|balance|tips?|donat\w*|gift cards?|card (number|details)|cvv|cvc|iban|payee|auto.?pay|one.?(tap|click)|charged|debited|instantly|immediately|at once|added to your (bill|order|room)|subscri\w*|plan|per month|monthly)\b/i;
/** "Add" beside a product, on a page that has a cart: it goes into the cart, and nothing is bought by it. */
export function addsToCart(name: string, window: readonly Seen[], title = ''): boolean {
  if (!/^add$/i.test(readable(name).trim())) return false;
  const says = [title, ...window.flatMap((n) => [n.name, n.value ?? ''])].flatMap((t) => readings(t));
  return says.some((t) => /\b(cart|basket|shopping bag|trolley)\b/i.test(t)) && !says.some((t) => ADDS_MONEY.test(t));
}

/**
 * "Add" on a list of things to tick, with a box for the next one: a word for money in an item's own name ("Pay rent") is what
 * the person has to do, and nothing that this button does (a card held such a job up for three minutes, 2027-01-01). Any sum,
 * and any word for money outside the items and what is written in the box, leaves it asking.
 */
export function addsToList(name: string, window: readonly Seen[], title = ''): boolean {
  if (!/^add( (an? )?(new )?(task|item|to-?do|reminder))?$/i.test(readable(name).trim())) return false;
  const items = window.filter((n) => n.role === 'checkbox' && n.name.trim());
  const entry = window.filter((n) => /^(text field|text area|entry|editor)$/.test(n.role));
  // A picture or a button with no name may be what pays.
  if (!items.length || entry.length !== 1 || window.some((n) => /canvas|frame|video|embed|popup|combo box|radio button/.test(n.role) || (/image|picture|button/.test(n.role) && !n.name.trim() && !n.value?.trim()))) return false;
  const own = new Set(items.map((n) => n.name.trim().toLowerCase()));
  const sums = (t: string) => readings(t).some((r) => /[$€£₹¥₩₿฿₫₺₴₦¢]/.test(r) || MONEY_LIKE.test(r) || ADDS_MONEY.test(r));
  if (items.some((n) => sums(n.name))) return false;
  const rest = [title, ...window.filter((n) => !items.includes(n)).flatMap((n) => (entry.includes(n) ? [n.name] : [n.name, n.value ?? '']))].filter((t) => !own.has(t.trim().toLowerCase()));
  return !rest.some((t) => sums(t) || readings(t).some((r) => [MONEY_SIGN, FEES, COSTS_MONEY, OTHER_LANGUAGES.money].some((m) => m.test(r))));
}

/** Whether these words order a booking ("Book a table for 5", "… and reserve it"), and do not hold it back. */
export function ordersBooking(text: string): boolean {
  return /(?:^\W*|\b(?:please|and|then|now|maya|can you|could you),? )(?:book|reserve|renew)\b(?! (?:it |this |that )?(?:yet|myself)\b)/i.test(text) && !saidNotToBook([text]);
}
