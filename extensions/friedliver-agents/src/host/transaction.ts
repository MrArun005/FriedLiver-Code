// What a step that cannot be taken back would act on, as the window shows it: who a message goes to, all it says and what
// is attached; what a payment is of; what would be deleted. An approval is of exactly this (authority.ts), and the card
// shows it. Where it cannot be read whole, `missing` says what: such a step is refused, never asked about, since nobody
// could know what they allow. Pure, for system.ts and the tests.
import { backsOut, controlRisk, isDeletion, isFileManager, isMessaging, isVagueControl, namesComposer, saysNo, statesHarm, type UiRisk } from '../shared/appControlMode';
import { OTHER_LANGUAGES } from '../shared/riskWords';
import { chosenFile, NO_BANK_CARD } from '../shared/consequence';
import type { UiNode } from '../shared/system';

/** A control as read for this: with its whole text, and whether it is selected. */
export type Seen = UiNode & { selected?: boolean; /** The app says that it is a page's file box (Safari). */ file?: boolean };
/** What a step is done to: the control it presses, or the one that has the keyboard. */
export interface ActedOn {
  id?: string;
  /** A click on the whole screen: the process whose window is there (the shell's have names no list of apps gives). */
  pid?: number;
  role: string;
  name: string;
  /** A key or typing: it goes to whatever has the keyboard. */
  keyboard?: boolean;
  /** Text the step itself types before its Return: part of the message, though the field does not hold it yet. */
  typed?: string;
  /** The name of the control it is, or of the dialog's default button, says what it does. */
  label?: string;
  /** It runs a command where that is typed (consoleCommand.ts): the command, when it is known. */
  runs?: { command?: string };
}
export interface Inspected {
  /** What the approval is of, one line each: "To = sam@example.com", "Message = …". */
  details: string[];
  /** The same for the card, in a person's words, long text cut (and said so). */
  shows: string[];
  /** What could not be read; with it, the step is refused. */
  missing?: string;
  /** Weighed as money for its words, it is a form with no sign of any. */
  form?: true;
  /** The part of the window the step is about (a compose window, a form): looked at again in the same place. */
  scope?: string;
}

/** How long one control's text may be before it counts as not read whole (the helpers' own limit). */
export const WHOLE_TEXT = 20_000;
/** And one control's name, when a window is read whole. */
export const WHOLE_NAME = 2_000;

const FIELD = /^(text field|text area|document|combo box|search field|editor|entry)$/;
const HOLDS = /^(text field|text area|document|combo box|popup|stepper|checkbox|radio button|switch|slider|list box|entry|editor)$/;
const TEXT = /^(text|heading|static text|label)$/;
/** A closed list's choices are not all read; what is chosen is its value. */
const CHOICES = /^(combo box|popup|list box|menu|menu button)$/;
const TO = /^\s*(to|send to|recipients?|to recipients?|para|an|à|destinataires?|empfänger|destinatarios?|a:)\b/i;
const COPY = /^\s*(cc|bcc|cci|kopie)\b/i;
const SUBJECT = /\b(subject|betreff|objet|asunto|assunto)\b/i;
const ADDRESS = /[\w.+-]+@[\w-]+(\.[\w-]+)+|\+?\d[\d\s().-]{7,}\d/;
const FILE = /(?:^|[\s“"(])([^\s/\\“"():•·▪◦*]([^/\\“"():]{0,150}?)\.(?!(?:com|org|net|io|test|example)\b)[a-z][a-z0-9]{1,4})(?=$|[\s”"),(:])/i;
/** Beside a message, but no part of it: when it was saved, who is typing, a clock. */
const PASSING = /^\s*(draft( saved)?|saved?|saving|autosaved?|sending|online|offline|away|last (seen|edit|saved)|just now|\d{1,2}:\d\d(:\d\d)?(\s?[ap]m)?|\d+\s?(s|m|h|sec(ond)?s?|min(ute)?s?|hours?|days?)( ago)?|.{0,60}\bis typing|.{0,40}\b(saved|seen|updated|active) (at |just |\d).{0,40})\b.{0,12}$/i;
const PRICED = /[$€£₹¥₩]\s?\d|\d[\d.,]*\s?(usd|eur|gbp|inr|jpy|aud|cad|dollars?|euros?|pounds?|rupees?|yen)\b/i;
const TARGET_WORDS = /^\s*(to|cc|bcc|recipients?|payee|pay to|account|iban|amount|total|quantity)\s*:?\s+\S/i;
const AMOUNT = /\b(amount|total|price|sum|bid|tip|betrag|montant|importe)\b/i;
/** A button that sends a message to someone, not one that hands in a form or puts something up. */
const HANDS_IN = /\b(submit|publish|post|share|invite|tweet|upload)\b/i;

/** Hands in a form and says no more of it: "Submit", "Submit order", "Send request". An order may cost nothing; paying never does. */
const PLAIN_SUBMIT = /^\W*((submit|hand in|send in)( (the|my|your|this))?( (order|request|application|registration|entry|answers?|details))?( form)?|send( (the|my|your|this))? (order|request|application|registration|entry|answers?|details|form)( form)?)\W*$/i;
/**
 * Words that buy on one page and cost nothing on another: a room, a seat or a copy that is booked or asked for, an order in
 * which a list is kept. Where nothing on the page has to do with money, the person decides, with all the page says on the
 * card. "Place order", "Buy", "Book now" and "Reserve" alone still need their price.
 */
const MAY_COST =
  /^\W*(?:(?:book|reserve|request|order|claim|get) (?:(?:the|a|an|this|my|your|our|free|\d{1,2}) )*(?:(?:study|meeting|class|reading|music|sports?|parking|library) )?(?:rooms?|seats?|places?|spots?|tables?|slots?|desks?|courts?|lockers?|copy|copies|catalogues?|catalogs?|brochures?|leaflets?|samples?))\W*$/i;
/** The same in other languages: a word for booking alone, or with what is booked for nothing as often as for money. */
const BOOKS =
  /^\W*((jetzt |verbindlich |platz |plätze |tisch |raum |zimmer |termin )*(buchen|reservieren)|(hacer (una |la )?)?reserv(ar?|as)( (ahora|plaza|sala|mesa|cita|agora|lugar|mesa))?|(je )?réserver?( (maintenant|une place|une salle|une table|ma place))?|prenot(a|are)( (ora|un posto|il posto|una sala|un tavolo))?|reserveren|zarezerwuj|забронировать|записаться|予約(する|を?確定(する)?|を?申し込む|を?完了(する)?)?|(立即|确认|確認)?(预订|预约|預訂|預約)|예약(하기|하다)?|बुक करें|आरक्षित करें|احجز( الآن)?)\W*$/iu;
/** What says in those languages that something costs, beside riskWords.ts: a fee, a price, a sum with its money's name. */
const FEES =
  /\b(preise?|gebühr(en)?|kosten(?!los)|eintritt|precios?|tarifas?|coste?s?|importe|prix|tarifs?|frais|prezz[oi]|costi?|tariff[ae]|preços?|taxas?|valor|prijs|prijzen|opłat[ay]|cena)\b|цен[аы]|стоимость|оплат|руб|料金|有料|入場料|参加費|費用|\d\s?円|费用|收费|票价|\d\s?元|요금|유료|\d\s?원|(?<!निः|नि:|नि)शुल्क|कीमत|मूल्य|रुप[यए]|رسوم|سعر|تكلفة|ريال|درهم/iu;
/** Keeps the order of a list. What stands in the list is anything ("Call the bank"): only a shop's own words speak against it. */
const KEEPS_ORDER = /^\W*(?:save|keep|apply|store) (?:(?:the|this|my|your|new) )*order(?: of (?:the )?\w+)?\W*$/i;
/** A line of a list of things to do, "Buy bread": no shop's "Buy now", and nothing with a number in it. */
const ERRAND = /^\W*(buy|pay)(?! (now|it|this|these|again|with|online|all|later|today|here|tickets?)\b)( (the|a|an|some|new|more))?( [a-z]+){1,3}\W*$/i;
const SHOP_SIGN = /[$€£₹¥₩₿฿₫₺₴₦¢]|\b(pay|payments?|paid|prices?|priced|costs?|total|subtotal|amount|check ?out|cart|basket|buy|bought|purchase[ds]?|shipping|delivery|postage|invoices?|cards?|credit|debit|quantity|qty|items? ordered|order (no|number|total|summary|form)|customers?|suppliers?|stock|units?)\b/i;
/** Money without a word or a sign FriedLiver knows it by: "CHF 49", "25.00", "24 monthly instalments", "ending 4242". */
const MONEY_LIKE = /\b(chf|sek|nok|dkk|pln|czk|huf|aed|sar|qar|egp|zar|brl|mxn|sgd|hkd|cny|krw|thb|idr|myr|php|vnd|btc|eth|usdt|kr|zł|kč|credits?|coins?|tokens?|points?|instal(l)?ments?|weekly|monthly|yearly|quarterly|every (day|week|month|year))\b|(?<![\d.,:])\d{1,6}[.,]\d{2}(?![\d.,:]|\s?(am|pm|%|kg|km|cm|m)\b)|\bending( (in|with))? \d{3,4}\b|[•*]{2,}\s?\d{3,4}\b|\b\d+([.,]-|\s?(each|apiece|per (person|head|item)))(?!\w)|\b(rm|r|fr\.?|ft)\s?\d+\b|\b\d+\s?(rm|ft|fr)\b|\bon (file|(your|the|my) tab)\b|\bone[- ]click\b|\b\d+ (a|per) (piece|seat|head|person|ticket|unit)\b|\b(rp|lei|quid|bucks?)\b|лв|\b(on|to) (your|my|the) (account|room|bill|phone bill)\b|\b(visa|amex|mastercard|maestro|rupay|paypal)\b|\b(gbp|usd|eur|inr|jpy|aud|cad|rs)\d|(?<!\b(heart|frame|pulse|sample|refresh) )\b(rates?|preis|tarif|prix|precio|prezzo|preço|prijs)\W{0,3}\d(?![\d.,]*\s?(out of|\/ ?(5|10)\b|stars?\b))/i;
/** A page's file box, once a file is in it: "Choose file: report.pdf". */
const CHOSEN = /^(?:choose|browse|select|upload)(?: (?:an?|the|your))? ?files?\b[^:]*:\s*(\S.*\.\w{1,8})\s*$/i;
/** A file's name and nothing else: of a kind people send, with no verb, address, amount or second file in it. */
const FILE_ALONE = /^(?!.*[@,;:/\\£$€₹¥])(?!(?:to|cc|delete|remove|erase|open|view|edit|save|send|share|download|export|print|pay|buy|move|rename|replace|cancel|submit|upload|sign)\b)\S(?:.{0,146}\S)?\.(?:pdf|docx?|odt|rtf|txt|md|pages|xlsx?|ods|csv|tsv|numbers|pptx?|odp|key|jpe?g|png|gif|heic|webp|svg|bmp|tiff?|mp[34]|m4a|mov|wav|avi|mkv|zip|gz|tar|7z|rar|json|xml|html?|epub|ics|vcf|eml|psd|dxf|dwg|stl)$/i;
/**
 * The file a page's file box holds. Safari calls the box by the file's name alone ("report.pdf"): where Safari says that it
 * is a file box, that is it; where it does not, only a name that can be nothing else, and the card says that it is taken for one.
 */
function fileIn(n: Seen, safari: boolean): { name: string; sure: boolean } | undefined {
  const told = CHOSEN.exec(n.name)?.[1]?.trim();
  if (told) return { name: told, sure: true };
  const name = n.name.trim();
  if (!safari || !name || /^no file (selected|chosen)$|^\d+ files?$/i.test(name)) return undefined;
  if (n.file) return { name, sure: true };
  return FILE_ALONE.test(name) ? { name, sure: false } : undefined;
}
/** What browsers put after a page's title. */
const BROWSER_NAME = /\s[-–—|]\s(google chrome|chromium|mozilla firefox|firefox|microsoft edge|brave|safari|opera|vivaldi)$/i;
/** Who a form goes to, where only words say it. */
const GOES_TO = /^\s*(to|cc|bcc|recipients?|send to|sent to)\s*:/i;
/** Anything on a page that has to do with money, seen or spoken of: then a form is a payment, and its amount must be read. */
const MONEY_SIGN =
  /[$€£₹¥₩₿฿₫₺₴₦¢]|\b(pay\w*|paid|prices?|priced|pricing|costs?|total|subtotal|amount|sum|fees?|charged?s?|bill(s|ed|ing)?|invoice[ds]?|credit|debit|cards?|cvv|cvc|iban|sort code|upi|vpa|bank\w*|wallet|cash|cod|check ?out|cart|basket|buy(ing)?|bought|purchase[ds]?|sale|donat\w+|deposit|balance|fund\w*|transfer\w*|refund\w*|tax(es)?|vat|gst|shipping|delivery|postage|subscri\w+|membership|renew\w*|coupon|voucher|promo\w*|discount|tip|rent|salary|loan|invest\w*|shares?|trade|sell|bids?|due|owed?|trial|usd|eur|gbp|inr|jpy|aud|cad|rs|dollars?|euros?|pounds?|rupees?|yen|paypal|stripe|klarna)\b/i;

/** A list whose choice the app does not tell (Chrome on Linux): said on the card, not left out. */
const NOT_TOLD = '(FriedLiver can’t read what is chosen)';

const isPage = (n: UiNode) => n.role === 'web page' || n.role === 'web area';
const within = (id: string, top: string) => id === top || id.startsWith(`${top}.`);
const oneLine = (t: string) => t.replace(/\s+/g, ' ').trim();
const bareTitle = (t: string) => t.replace(/^[*•●]\s*|\s*[*•●]$/g, '').replace(/^\(\d+\+?\)\s*/, '').trim();
const cutShort = (t: string, at: number) => t.length >= at - 1 && t.endsWith('…');
const cut = (t: string, max: number) => (t.length > max ? `${t.slice(0, max)}… (${t.length.toLocaleString('en-US')} characters in all)` : t);

/** A window's fields and prices, one line each. */
export function transactionOf(title: string, nodes: readonly Seen[], most = 60): string[] {
  // In a browser, only the page: its toolbar's switches are not what is paid for. The address is, up to its query.
  const page = nodes.find(isPage);
  const inside = (n: UiNode) => !page || n.id.startsWith(`${page.id}.`);
  const out = [`window = ${bareTitle(title)}`];
  const address = addressOf(nodes);
  if (address) out.push(`address = ${address}`);
  for (const n of nodes) {
    if (!inside(n)) continue;
    if (HOLDS.test(n.role)) {
      if (n.value !== undefined && !(n.value === 'off' && /^(checkbox|radio button|switch)$/.test(n.role))) out.push(`${n.name || n.role} = ${n.value}`);
    } else if (TEXT.test(n.role)) {
      const words = [n.name, n.value].filter(Boolean).join(' ');
      if (words.length <= 200 && (PRICED.test(words) || TARGET_WORDS.test(words))) out.push(words);
    }
    if (n.selected) out.push(`selected = ${n.name || n.value || n.role}`);
    if (out.length >= most) break;
  }
  return out;
}

/** In front of a line of the words around a step: what the approval is held to, and not a field. */
const READS = 'reads: ';
/** The same beside a message: a conversation goes on, so more of it may come, but nothing that was there may be another thing. */
const BESIDE = 'beside: ';
/** The same, of what comes after the message's own part. */
const BELOW = 'below: ';
/** The browser's or the system's own bars, and what comes and goes by itself (a chat's log, a ticker). */
const BARS = /^(status ?bar|status|tool ?bar|menu ?bar|title ?bar|scroll ?bar|log|timer|marquee|tooltip)$/;
/**
 * Every word that is shown where a step is done: the payee in a heading, the item, the address, the total in a table, the
 * file a question names, the button's own name. All of it is what the person allowed, whatever kind of control says it
 * (an independent review, 2026-12-23: a name in plain text could change after the approval). In a dialog, the dialog; in
 * a browser, the page; else the window.
 */
function around(nodes: readonly Seen[], at: Seen | undefined, message: boolean, scope?: string): string[] {
  const up = at ? nodes.filter((n) => /^(dialog|sheet|alert|alert dialog)$/.test(n.role) && within(at.id, n.id)).sort((a, b) => b.id.length - a.id.length)[0] : undefined;
  const top = up ?? nodes.find(isPage);
  const bars = nodes.filter((n) => BARS.test(n.role)).map((n) => n.id);
  const out = at ? [`does: ${at.role} ${oneLine(at.name)}`] : [];
  const own = nodes.findLastIndex((n) => (scope ? within(n.id, scope) : n === at));
  for (const [i, n] of nodes.entries()) {
    // A list that says what is chosen only in its name ("Pay to Sam Smith") is held by it; a field says it as its value.
    if ((top && !within(n.id, top.id)) || n === at || n.role === 'window' || (HOLDS.test(n.role) && (FIELD.test(n.role) && n.role !== 'combo box' ? true : n.value !== undefined && n.value !== ''))) continue;
    // The message's own part is held already, line by line (contents).
    if (bars.some((b) => within(n.id, b)) || (message && scope && within(n.id, scope))) continue;
    const words = oneLine([n.name, n.value !== n.name ? n.value : ''].filter(Boolean).join(' '));
    if (words && !TYPING.test(words)) out.push(`${!message ? READS : i < own ? BESIDE : BELOW}${words.replace(/ = /g, ' =')}`);
  }
  return out;
}
const TYPING = /\bis typing\b|^\s*(saving|saved|sending|online|offline|just now)\W*$/i;

const TIME = /\b(\d{1,2}):(\d\d)(?::(\d\d))?\b|\b(\d+)( ?)(s|m|h|secs?|seconds?|mins?|minutes?|hours?)\b/gi;
/**
 * What makes a time run down, right before it ("Offer ends in 04:59") or right after it ("04:59 left"). Not "ends 17:00",
 * "held for 19:30" or "reserved for 19:30": those are hours, and an hour that changes is another booking (the closing
 * review, 2026-12-23: 19:30 became 17:30 on an old approval).
 */
const RUNS_DOWN = /\b((ends?|ending|expires?|expiring|closes|closing|starts|starting|begins|resets|refreshes|renews) in|endet in|(se termine|expire) dans|(termina|expira|finaliza) en|time (left|remaining)|remaining( time)?|countdown|timer)\s*:?\s*$/i;
const LEFT = /^\s*(left|remaining|to go|verbleibend|restantes?)\b/i;
const MONEY_BEFORE = /([$€£₹¥₩]|\b(rs\.?|inr|usd|eur|gbp))\s?$/i;
/** A line that is a clock and nothing else: "10:30", "Wed 23 Dec 10:30 AM". */
const CLOCK_WORDS = /^([\W\d]|\b((mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?|am|pm|now|time|local|utc|gmt|ist)\b)*$/i;
interface Stamp { n: number; unit: string; pre: string; post: string }
const stamps = (t: string): Stamp[] =>
  [...t.matchAll(TIME)].map((m) => ({
    // Hours and minutes, or minutes and seconds: in the smaller of them. With seconds: in seconds.
    n: m[4] ? Number(m[4]) : m[3] ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]),
    unit: m[4] ? m[6][0].toLowerCase() : m[3] ? 'hms' : ':',
    // "2 h 5 min left": the words around the whole of it.
    pre: t.slice(0, m.index).replace(/(\s*\b\d+ ?(h|hours?|m|mins?|minutes?)\b)+\s*$/i, ' '),
    post: t.slice(m.index + m[0].length).replace(/^(\s*\b\d+ ?(m|mins?|minutes?|s|secs?|seconds?)\b)+/i, ''),
  }));
/**
 * Whether a line only ticked: a line that is a clock went on by three minutes at most, or a time that is said to run down
 * (or "ago") moved a little. Anything else that differs is a change: a price, a length, an hour that something is at.
 * `before`: the line it follows, for a page that writes "Offer ends in" and "04:59" as two.
 */
export function ticked(was: string, now: string, before = ''): boolean {
  if (was === now) return true;
  // A step's words quote the page's lines with " · " between them: each is weighed by itself.
  const [parts, others] = [was.split(' · '), now.split(' · ')];
  if (parts.length > 1) return parts.length === others.length && parts.every((l, i) => ticked(l, others[i], i ? (parts[i - 1] === others[i - 1] ? parts[i - 1] : '') : before));
  const shape = (t: string) => t.replace(TIME, '#');
  if (!shape(was).includes('#') || shape(was) !== shape(now)) return false;
  const bare = (t: string) => t.replace(/^(reads|beside|below): /, '');
  const [a, b] = [stamps(bare(was)), stamps(bare(now))];
  const clock = CLOCK_WORDS.test(bare(shape(was)));
  return a.every((x, i) => {
    const d = b[i].n - x.n;
    if (x.unit !== b[i].unit) return false;
    if (!d) return true;
    if (MONEY_BEFORE.test(x.pre) || /^\s?[$€£₹¥₩]/.test(x.post)) return false;
    const [few, many] = x.unit === 'm' ? [3, 3] : x.unit === 'h' ? [0, 0] : x.unit === ':' ? [3, 180] : [180, 180];
    if ((x.unit === ':' || x.unit === 'hms') && clock && d > 0 && d <= few) return true;
    if (d < 0) return -d <= many && (RUNS_DOWN.test(/^\W*$/.test(x.pre) ? bare(before) : x.pre) || LEFT.test(x.post));
    return x.unit !== ':' && d <= few && /^\s*ago\b/i.test(x.post);
  });
}
/**
 * The same lines, read again, with those that only ticked given as they were; beside a message, without what has come
 * since at the end of what stood above it, or of what stood below. A line that came between or before those that were
 * there is a change: a name at the top is whom the chat is with, wherever else that name stands (the closing review).
 */
export function settled(was: readonly string[], now: readonly string[]): string[] {
  const prefix = (l: string) => [READS, BESIDE, BELOW].find((p) => l.startsWith(p)) ?? '';
  const left = was.filter((l) => prefix(l) && !now.includes(l));
  const out = now.map((l, at) => {
    if (!prefix(l) || was.includes(l)) return l;
    const before = at > 0 ? now[at - 1] : '';
    const i = left.findIndex((o) => prefix(o) === prefix(l) && ticked(o, l, was[was.indexOf(o) - 1] === before ? before : ''));
    return i < 0 ? l : left.splice(i, 1)[0];
  });
  return [BESIDE, BELOW].reduce<string[]>((lines, p) => {
    const old = was.filter((l) => l.startsWith(p));
    const held = lines.filter((l) => l.startsWith(p));
    if (!old.length || !old.every((l, i) => held[i] === l)) return lines;
    let k = 0;
    return lines.filter((l) => !l.startsWith(p) || k++ < old.length);
  }, out);
}

/** The browser's own field for the address: "Address and search bar", and Safari's "smart search field". */
const ADDRESS_BAR = /\baddress\b|^smart search field$/i;
function addressOf(nodes: readonly Seen[]): string {
  const page = nodes.find(isPage);
  const bar = page && nodes.find((n) => !within(n.id, page.id) && ADDRESS_BAR.test(n.name) && n.value);
  const address = bar ? bar.value!.split(/[?#]/)[0].trim() : '';
  // Safari's field holds search words and its own hint too: only what can be a site is an address.
  return bar && /^smart search field$/i.test(bar.name) && !/^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:localhost|[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+|\[[0-9a-f:]+\])(?::\d+)?(?:\/\S*)?$/iu.test(address) ? '' : address;
}

/** A long name is cut shorter where one control is described than where the window is read whole. */
const sameName = (whole: string, short: string): boolean => whole === short || (short.length >= 100 && whole.startsWith(short.replace(/…$/, '')));
/** The control a step is done to, among what was read: by its id, else by what it is where only one is that. */
function find(nodes: readonly Seen[], on: ActedOn): Seen | undefined {
  if (on.keyboard) return [...nodes].reverse().find((n) => n.focused && n.role !== 'window' && !isPage(n)) ?? alone(nodes, on);
  const byId = on.id ? nodes.find((n) => n.id === on.id) : undefined;
  return byId && (sameName(byId.name, on.name) || !on.name) ? byId : (alone(nodes, on) ?? byId);
}
function alone(nodes: readonly Seen[], on: ActedOn): Seen | undefined {
  if (!on.name) return undefined;
  const all = nodes.filter((n) => n.role === on.role && sameName(n.name, on.name));
  return all.length === 1 ? all[0] : undefined;
}

/** The part of the window a message is written in: up from the control to what holds a field and, where there is one, who it goes to. */
function scopeOf(nodes: readonly Seen[], at: Seen | undefined): string | undefined {
  if (!at) return undefined;
  const parts = at.id.split('.');
  const top = nodes.find(isPage)?.id.split('.').length ?? 1;
  let first: string | undefined;
  for (let up = 1; parts.length - up >= top; up++) {
    const id = parts.slice(0, parts.length - up).join('.');
    const in_ = nodes.filter((n) => within(n.id, id));
    if (!in_.some((n) => FIELD.test(n.role)) || !in_.some((n) => n.role === 'button' || n.id === at.id)) continue;
    first ??= id;
    if (/^(dialog|form|sheet|alert)$/.test(in_.find((n) => n.id === id)?.role ?? '') || in_.some((n) => TO.test(n.name))) return id;
  }
  return first;
}

/** Everything a message or a form holds, one line each; and whether any of it was cut. */
function contents(nodes: readonly Seen[], scope: string): { lines: string[]; whole: boolean } {
  const lines: string[] = [];
  let whole = true;
  let covered: Seen | undefined;
  let writing: Seen | undefined;
  for (const n of nodes) {
    if (!within(n.id, scope)) continue;
    if (n.more && !CHOICES.test(n.role)) whole = false;
    if (covered && n.id.startsWith(`${covered.id}.`) && covered.value!.includes(oneLine(n.value ?? n.name))) continue;
    if (writing && !n.id.startsWith(`${writing.id}.`)) writing = undefined;
    const said = n.value ?? '';
    if (cutShort(said, WHOLE_TEXT) || (!said && cutShort(n.name, WHOLE_NAME))) whole = false;
    if (HOLDS.test(n.role)) {
      if (FIELD.test(n.role)) writing = n;
      if (said) covered = n;
      const told = said || (CHOICES.test(n.role) && n.name ? NOT_TOLD : '');
      if (said !== 'off' && (told || FIELD.test(n.role))) lines.push(`${n.name || n.role} = ${told}`);
      continue;
    }
    const words = oneLine(said && said !== n.name ? (n.name && !said.startsWith(n.name.replace(/…$/, '')) ? `${n.name} ${said}` : said) : n.name);
    if (!words || PASSING.test(words)) continue;
    lines.push(writing ? `${writing.name || writing.role} = ${words}` : words);
  }
  return { lines, whole };
}

/** Who a message goes to, as the window says it; '' when it does not. `empty`: it has a field for that, with nothing in it. */
function recipients(nodes: readonly Seen[], scope: string, title: string, app: string, browser: boolean): { to: string; empty?: true } {
  const in_ = nodes.filter((n) => within(n.id, scope));
  // The field itself, not its label (which reads "To" as well); a list of people chosen, where there is no field.
  const named = in_.filter((n) => TO.test(n.name));
  const field = named.find((n) => FIELD.test(n.role) && n.value) ?? named.find((n) => FIELD.test(n.role)) ?? named.find((n) => !TEXT.test(n.role) && in_.some((k) => k.id.startsWith(`${n.id}.`)));
  if (field) {
    const parent = field.id.split('.').slice(0, -1).join('.');
    const beside = in_.filter((n) => n.id !== field.id && n.id !== parent && within(n.id, parent) && !FIELD.test(n.role));
    const chips = beside.map((n) => oneLine(n.value || n.name)).filter((t) => t && !TO.test(t) && !COPY.test(t) && !FILE.test(t) && (ADDRESS.test(t) || (parent !== scope && beside.length <= 6)) && !/^(add|remove|select|search|expand|show|hide|contacts|send|attach|more|x|×)\b/i.test(t));
    const to = [...new Set([oneLine(field.value ?? ''), ...chips].filter(Boolean))].join(', ');
    return to ? { to } : { to: '', empty: true };
  }
  // A chat's own message box names who it writes to: "Message Sam", "Message #general", "Reply to Asha…".
  for (const n of in_) {
    const m = FIELD.test(n.role) && /\b(?:message|reply|chat|write|type|text)\b.{0,20}?\b(?:to|with|in)\s+(\S.*)$|^\s*message\s+(?!body|text|here|field|box|input)([#@]?\S.*)$/i.exec(n.name);
    if (m) return { to: oneLine(m[1] ?? m[2]) };
  }
  const line = nodes.find((n) => TEXT.test(n.role) && /^\s*(to|recipients?)\s*:?\s+\S/i.test([n.name, n.value].filter(Boolean).join(' ')));
  if (line) return { to: oneLine([line.name, line.value].filter(Boolean).join(' ')).replace(/^(to|recipients?)\s*:?\s+/i, '') };
  // Else what the window or the page is: a conversation's name, a site's contact form. Never only the app's own name.
  const what = bareTitle(title).replace(BROWSER_NAME, '');
  const alone_ = what.split(/\s[-–—|]\s/).filter((p) => p && p.toLowerCase() !== app.toLowerCase() && !isMessaging(p) && !/^(inbox|new message|compose|write|chats?|messages|home|untitled)$/i.test(p));
  if (!alone_.length) return { to: '' };
  const address = browser ? addressOf(nodes) : '';
  return { to: `${alone_.join(' - ')}${address ? ` (${address})` : ''}` };
}

/** Whether the window can be read at all: for a browser, something of its page. */
export const readableWindow = (all: readonly UiNode[], browser: boolean): boolean => {
  const nodes = pagesNamed(all, browser);
  const page = nodes.find(isPage);
  return browser ? !!page && nodes.some((n) => n.id.startsWith(`${page.id}.`)) : nodes.some((n) => n.role !== 'window' && (n.name || n.value));
};

/**
 * Windows calls a web page a document, as it calls a text editor's: in a browser, one that holds other controls is the
 * page (its value, all of the page's text, is no field of it). `words`: one that holds nothing but words is it too, by its
 * value, the page's own address. Only for a card about something with a name outside it (a tab's Close): a page may keep
 * its buttons from being read, and what is pressed there by place would then be unknown.
 */
function pagesNamed<T extends UiNode>(nodes: readonly T[], browser: boolean, ofWords = false): readonly T[] {
  if (!browser || nodes.some(isPage)) return nodes;
  const holds = (n: T, what: (k: T) => boolean) => /^(text area|document)$/.test(n.role) && nodes.some((k) => k.id.startsWith(`${n.id}.`) && what(k));
  const pages = nodes.filter((n) => holds(n, (k) => !TEXT.test(k.role)));
  const words = pages.length || !ofWords ? undefined : nodes.find((n) => /^(https?|file):\/\/\S+$/i.test(n.value ?? '') && holds(n, (k) => !!(k.name || k.value)));
  return nodes.map((n) => (n === words || pages.includes(n) ? { ...n, role: 'web page', value: undefined } : n));
}

/**
 * Whether what stands at a place with no name, or has the keyboard with none, can be told by reading the window: in a
 * browser, only where its page shows something to press or to write in. One that shows words alone may be drawing its buttons.
 */
export const tellsControls = (all: readonly UiNode[], browser: boolean): boolean => {
  if (!browser) return readableWindow(all, false);
  const nodes = pagesNamed(all, true);
  const page = nodes.find(isPage);
  return !!page && nodes.some((n) => n.id.startsWith(`${page.id}.`) && /^(link|button|push button|toggle button|split button|menu button|menu item|switch|tab|checkbox|radio button|combo box|popup|text field|text area|search field|document|entry|editor|stepper|slider)$/.test(n.role));
};

/** What a browser's page itself is called: a click that names only this is on something the page does not tell. */
export const pageName = (nodes: readonly UiNode[]): string | undefined => (nodes.find(isPage) ?? pagesNamed(nodes, true).find(isPage) ?? nodes.find((n) => /^(text area|document)$/.test(n.role) && /^(https?|file):\/\/\S+$/i.test(n.value ?? '')))?.name;

/**
 * The Mac's own Open or Save panel, as the whole of what is read: never one that is only part of a window. Or the sheet over
 * it that asks for a path (⌘⇧G), which has no name: one field, "Go to:" and the path's parts as a list in a table, and no
 * button but its Close. A question a page asks has its own buttons, and no table.
 */
function filePanel(root: UiNode, nodes: readonly UiNode[]): boolean {
  if (root.role !== 'sheet') return false;
  if (/^(open|save)$/i.test(root.name.trim())) return nodes.some((n) => n.role === 'outline' && /^sidebar$/i.test(n.name.trim()));
  if (root.name.trim() || nodes.filter((n) => FIELD.test(n.role)).length !== 1) return false;
  const inTable = (n: UiNode) => nodes.some((t) => t.role === 'table' && n.id.startsWith(`${t.id}.`));
  // Nothing in it but what is known of it: a box, a link or a list to choose from may be something else's.
  if (!nodes.every((n) => /^(sheet|button|text field|scroll area|table|row|cell|text|list|group|image)$/.test(n.role))) return false;
  return nodes.some((n) => n.role === 'cell' && /^go to:$/i.test(n.name.trim()) && inTable(n)) && nodes.some((n) => n.role === 'list' && /^path$/i.test(n.name.trim()) && inTable(n)) && nodes.every((n) => !/button$/.test(n.role) || /^close$/i.test(n.name.trim()));
}

/** The names of what is selected in a file panel, outside its sidebar: a row's own, else the field its name is in, else its first words; never an icon's. */
function chosenIn(nodes: readonly Seen[]): string[] {
  const side = nodes.filter((n) => n.role === 'outline' && /^sidebar$/i.test(n.name.trim()));
  const name = (row: Seen): string => {
    if (row.name || row.value) return row.name || row.value!;
    const parts = nodes.filter((n) => n.id.startsWith(`${row.id}.`) && (n.name || n.value) && !/^(image|picture|icon)$/.test(n.role));
    const part = parts.find((n) => FIELD.test(n.role) && n.value) ?? parts.find((n) => FIELD.test(n.role)) ?? parts[0];
    return part ? part.value || part.name : '';
  };
  return [...new Set(nodes.filter((n) => n.selected && !side.some((o) => within(n.id, o.id))).map((n) => oneLine(name(n))).filter(Boolean))];
}

export function inspect(given: Parameters<typeof about>[0]): Inspected {
  // A tab's Close, a button of the browser's own: named, and outside the page, whose words alone are then enough to read.
  const own = given.on?.id && !given.on.keyboard && given.on.name?.trim() ? given.on.id : undefined;
  // The system's own Open or Save dialog over a browser: a window of its own, with no page in it to read.
  const root = given.nodes.find((n) => !n.id.includes('.'));
  const pageless = given.browser && !pagesNamed(given.nodes, true, true).some(isPage);
  if (pageless && !!own && root?.role === 'dialog') return inspect({ ...given, browser: false });
  // The Mac's is a sheet, known by its own sidebar of places, which no page and no question of a page has (Safari shows a
  // page's confirm() as a sheet too). A key goes to it as well: while it is open, the page behind takes none.
  if (pageless && (!!own || !!given.on?.keyboard) && root && filePanel(root, given.nodes)) {
    const seen = inspect({ ...given, browser: false });
    // Its button, or Return, hands over the file that is chosen there: which one is what there is to approve. The sheet that
    // asks for a path shows the path itself.
    if (!root.name.trim()) return seen;
    // Saving, it is the name written there, whatever is selected in the list behind it.
    if (/^save$/i.test(root.name.trim())) {
      const as = given.nodes.find((n) => n.role === 'text field' && /^save as\b/i.test(n.name.trim()))?.value?.trim();
      return { ...seen, shows: [as ? `Save as: ${cut(oneLine(as), 400)}` : 'FriedLiver can’t read what it would be saved as. Look at the panel before you allow this.', ...seen.shows.filter((l) => !/^save as\b/i.test(l))] };
    }
    const files = chosenIn(given.nodes);
    const told = files.length > 1 ? `Chosen: ${files.length} (${cut(files.join(', '), 400)})` : `Chosen: ${files[0]}`;
    return { ...seen, details: [...seen.details, `chosen = ${files.join(', ')}`], shows: [files.length ? told : 'FriedLiver can’t read which file is chosen. Look at the panel before you allow this.', ...seen.shows] };
  }
  const wordy = pagesNamed(given.nodes, given.browser, !!own);
  const page = own ? wordy.find(isPage) : undefined;
  const o = page && !within(own!, page.id) ? { ...given, nodes: wordy } : given;
  const found = about(o);
  if (o.risk === 'secrets' || found.missing === 'what the page shows' || found.missing === 'what its window shows') return found;
  const nodes = pagesNamed(o.nodes, o.browser);
  const at = o.on ? find(nodes, o.on) : undefined;
  // A message is held to who it goes to and what it says (above), and to all that stands around it: a chat may say whom it
  // writes to only in a word above it. What others write meanwhile only adds to that (settled).
  const message = found.details.some((d) => d.startsWith('To = '));
  const words = around(nodes, at, message, found.scope);
  // What Return hands in is the form's button: the card names what it says it takes.
  const button = o.on?.keyboard && o.risk === 'money' ? nodes.filter((n) => n.role === 'button' && !n.disabled && PRICED.test(n.name)).slice(0, 3).map((n) => `Button: ${cut(oneLine(n.name), 160)}`) : [];
  return { ...found, details: [...found.details, ...words], shows: [...found.shows, ...button] };
}

/**
 * A page that hands one chosen file to its own site, and does nothing else: one file button, "Send", an empty password box
 * at most, and words, which are all on the card. Undefined for any other: a second file, a box, a list, a field, another
 * button, more words than a card shows, or an address that says more than the site and its page. Those stay refused.
 */
function fileOf(nodes: readonly Seen[], page: Seen, send: Seen, title: string, secrets: number | undefined): { to: string; shows: string[] } | undefined {
  const to = addressOf(nodes);
  const field = nodes.find((n) => !within(n.id, page.id) && ADDRESS_BAR.test(n.name) && n.value);
  const bar = field?.value ?? '';
  const safari = /^smart search field$/i.test(field?.name ?? '');
  if (!to || /[?@#]/.test(bar) || to.length > 158 || !/^\W*(send|submit|upload)( (the |this |my |your |a )?(file|cv|resume|résumé|document|photo|picture|image|scan|certificate|pdf|attachment))?\W*$/i.test(send.name)) return undefined;
  const inPage = nodes.filter((n) => n !== page && within(n.id, page.id));
  const chosen = inPage.filter((n) => /button$/.test(n.role) && fileIn(n, safari));
  if (chosen.length !== 1 || !within(send.id, page.id)) return undefined;
  const called = [...new Set([title, page.name].map((t) => oneLine(bareTitle(t)).replace(BROWSER_NAME, '')).filter(Boolean))];
  if (called.some((t) => t.length > 150 || cutShort(t, 160))) return undefined;
  const words = called.map((t) => `Page: ${t}`);
  for (const n of inPage) {
    if (n.more || n.selected) return undefined;
    if (n === chosen[0] || n === send) continue;
    const said = oneLine([n.name, n.value].filter(Boolean).join(' '));
    // The file box's own label and its file's name, told again as its parts.
    if (within(n.id, chosen[0].id) && TEXT.test(n.role) && chosen[0].name.includes(said)) continue;
    if (HOLDS.test(n.role) || FIELD.test(n.role)) {
      if (n.role !== 'text field' || n.value?.trim() || !/^\W*password\W*$/i.test(n.name)) return undefined;
      words.push(`Field: ${oneLine(n.name)} (empty)`);
    } else if (/button|menu|tab|switch|toggle|option|image|picture|canvas|frame/.test(n.role) || cutShort(n.name, 160) || said.length > 158 || FILE.test(said) || TO.test(said) || COPY.test(said) || GOES_TO.test(said) || ADDRESS.test(said)) return undefined;
    else if (said) words.push(`Says: ${said}`);
    // Something with no name that is no plain part of a page may be a box the page draws itself.
    else if (!/^(group|section|form|paragraph|list|list item|table|row|cell|separator|pane|region|article|text|heading|static text|label)$/.test(n.role)) return undefined;
  }
  // Safari can show the site alone, and a password box is never read on the Mac: what is not known of either is said.
  if (safari && !bar.replace(/^\w+:\/\//, '').includes('/')) words.push('Safari shows only the site, not the whole address of the page');
  if (safari && secrets !== 0) words.push(`${secrets ? 'There is a password box' : 'There may be a password box'}: FriedLiver never reads one, so it can’t say if it is empty`);
  const held = fileIn(chosen[0], safari)!;
  const shown = [...new Set(words)];
  return shown.length > 8 ? undefined : { to, shows: [`To: ${to}`, held.sure ? (/\.\w{1,8}$/.test(held.name) ? `File: ${held.name}` : `The file box says: ${held.name}`) : `A button named “${held.name}”, which FriedLiver takes for the chosen file`, ...shown] };
}

function about(o: { app: string; browser: boolean; risk: UiRisk; title: string; nodes: readonly Seen[]; truncated: boolean; on?: ActedOn; scope?: string; /** How many password boxes there are, where the helper tells: they are never read. */ secrets?: number }): Inspected {
  const { app, browser, risk, title, on } = o;
  const nodes = pagesNamed(o.nodes, browser);
  // A command goes to nobody: nothing of a message can be missing from it. What runs is on the card, or that it is not known.
  if (on?.runs) {
    const { command } = on.runs;
    const has = find(nodes, on);
    return {
      details: [`window = ${bareTitle(title)}`, ...(has?.focused ? [`keyboard = ${has.role} ${has.name}`] : []), `Command = ${command ?? 'not known'}`],
      shows: [command === undefined ? 'Command: FriedLiver can’t read what is typed there. Look at it before you allow this.' : `Command: ${cut(command.trim(), 4000)}`],
    };
  }
  if (!readableWindow(nodes, browser)) return { details: [], shows: [], missing: browser ? 'what the page shows' : 'what its window shows' };
  const at = on ? find(nodes, on) : undefined;
  const label = on?.label ?? at?.name ?? on?.name ?? '';
  const keyboard = on?.keyboard && at?.focused ? [`keyboard = ${at.role} ${at.name}`] : [];
  // Weighed as something worse for the words around it (or for want of them), a message is still one.
  // A "No" sends nothing, whatever its question speaks of: that is on its card.
  const says = risk === 'caution' && (on?.keyboard ? !on.label && !!at && FIELD.test(at.role) : !saysNo(on?.name ?? at?.name ?? '') && controlRisk(label) === 'send');
  if (risk === 'send' || says) {
    const scope = o.scope && nodes.some((n) => within(n.id, o.scope!)) ? o.scope : scopeOf(nodes, at);
    const field = !!at && FIELD.test(at.role);
    const near = scope ? nodes.filter((n) => n.role === 'button' && within(n.id, scope)) : [];
    // Finder's and Explorer's own Forward goes to the next folder: a name written beside it is no message.
    const sends = (name: string) => controlRisk(name) === 'send' && !HANDS_IN.test(name) && !(isFileManager(app) && /^\W*forward\W*$/i.test(name));
    // A box, a switch or a choice named for sending ("Send automatic replies") sets something: it sends nothing by itself.
    const sets = !on?.keyboard && /^(checkbox|switch|radio button)$/.test(at?.role ?? '');
    const message = sets ? false : field || on?.keyboard ? sends(on?.label ?? '') || isMessaging(app) || namesComposer(at?.name ?? on?.name ?? '') || near.some((n) => sends(n.name)) : sends(label);
    const all = transactionOf(title, nodes, 400);
    // A field in a paragraph of its own says nothing of what its form hands in: then the whole window is what it is about.
    // Handed in rather than sent ("Submit the document"): the file and the site are what the card is to show there too.
    const page = browser && (message || HANDS_IN.test(label) || /^\W*(attach|import)\b/i.test(label)) && !on?.keyboard ? nodes.find(isPage) : undefined;
    const file = page && at && !o.truncated ? fileOf(nodes, page, at, title, o.secrets) : undefined;
    if (file) return { details: [`To = ${file.to}`, ...(o.secrets === undefined ? [] : [`password boxes = ${o.secrets}`]), ...all], shows: file.shows };
    // Beside anything else the file that goes with it is on the card all the same.
    const files = page ? (chosenFile(nodes.filter((n) => n.id !== at?.id && within(n.id, page.id))) ?? []).map((f) => cut(oneLine(CHOSEN.exec(f)?.[1] ?? f), 160)).slice(0, 5) : [];
    if (!scope || (!message && !near.length)) {
      if (message) return { details: all, shows: [], missing: 'who it goes to and what it says' };
      return { details: [...keyboard, ...all], shows: [...files.map((f) => `File: ${f}`), ...fields(all)], ...(o.truncated ? { missing: 'all of the window' } : {}) };
    }
    const { lines, whole } = contents(nodes, scope);
    const head = all.filter((d) => /^(window|address) = /.test(d));
    const details = [...head, ...keyboard, ...lines];
    if (!message) return { details, shows: [...files.map((f) => `File: ${f}`), ...fields(details)], scope, ...(!whole || o.truncated ? { missing: 'all of what it would submit' } : {}) };
    const who = recipients(nodes, scope, title, app, browser);
    const parts = nodes.filter((n) => within(n.id, scope));
    const isTo = (n: Seen) => TO.test(n.name) || COPY.test(n.name);
    const subject = parts.find((n) => FIELD.test(n.role) && SUBJECT.test(n.name) && n.value)?.value;
    const written = parts.filter((n) => FIELD.test(n.role) && !isTo(n) && !SUBJECT.test(n.name));
    // A rich editor says what it holds in its paragraphs, not in a value of its own.
    const text = (n: Seen) => (n.value && oneLine(n.value)) || oneLine(parts.filter((k) => k.id.startsWith(`${n.id}.`)).map((k) => k.value || k.name).join(' '));
    const said = [...written.map(text), on?.typed ? oneLine(on.typed) : ''].filter(Boolean);
    const attached = [...new Set(parts.filter((n) => !FIELD.test(n.role) && !written.some((w) => n.id.startsWith(`${w.id}.`))).flatMap((n) => FILE.exec(`${n.name} ${n.value ?? ''}`)?.[1] ?? []))];
    const copied = parts.filter((n) => COPY.test(n.name) && n.value).map((n) => `${n.name.replace(/[^\w].*$/, '')}: ${oneLine(n.value!)}`);
    const missing = !who.to ? (who.empty ? 'who it goes to (the field for that reads empty)' : 'who it goes to') : !said.length && !attached.length ? 'what the message says (it reads as empty)' : !whole || o.truncated ? 'all of the message' : undefined;
    return {
      details: [`To = ${who.to}`, ...details],
      shows: [`To: ${who.to}`, ...copied, ...(subject ? [`Subject: ${oneLine(subject)}`] : []), ...(said.length ? [`Message: ${cut(said.join('\n'), 600)}`] : []), ...(attached.length ? [`Attached: ${attached.join(', ')}`] : [])],
      scope,
      ...(missing ? { missing } : {}),
    };
  }
  const details = [...keyboard, ...transactionOf(title, nodes, 400)];
  if (risk === 'money') {
    const page = nodes.find(isPage);
    const words = nodes.filter((n) => !page || within(n.id, page.id)).map((n) => [n.name, n.value].filter(Boolean).join(' ')).join(' ');
    // A price may be read in pieces ("₹" and "2,499"): looked for in the words together.
    const priced = PRICED.test(`${label} ${words}`) || nodes.some((n) => FIELD.test(n.role) && AMOUNT.test(n.name) && /\d/.test(n.value ?? ''));
    const unread = o.truncated || details.length >= 400 || nodes.some((n) => (n.more && !CHOICES.test(n.role)) || cutShort(n.value ?? '', WHOLE_TEXT) || (TEXT.test(n.role) && !n.value && cutShort(n.name, 160)));
    // Taken for a payment for a word like "order", where a plain Submit hands the form in and nothing speaks of money: there
    // is no amount to read. It is asked for as the form it is, with all it holds, and as firmly as a payment.
    const inPage = nodes.filter((n) => !page || within(n.id, page.id));
    const buttons = on?.keyboard && !on.label && !(at && /button/.test(at.role)) ? inPage.filter((n) => n.role === 'button' && !backsOut(n.name) && controlRisk(n.name) !== 'none').map((n) => n.name) : [label];
    const spoken = `${title} ${addressOf(nodes)} ${words}`.replace(NO_BANK_CARD, ' ');
    const keeps = buttons.length > 0 && buttons.every((b) => KEEPS_ORDER.test(b)) && !SHOP_SIGN.test(`${title} ${addressOf(nodes)} ${inPage.filter((n) => !(/row|list item|text/.test(n.role) && ERRAND.test(n.name || n.value || ''))).map((n) => [n.name, n.value && !ERRAND.test(n.value) ? n.value : ''].filter(Boolean).join(' ')).join(' ')}`.replace(NO_BANK_CARD, ' '));
    const mayCost = (keeps || (buttons.length > 0 && buttons.every((b) => MAY_COST.test(b) || BOOKS.test(b)))) && !saysHidden(inPage);
    // The word for booking is no word for paying by itself there: what else the page says decides.
    const besides = mayCost && !keeps ? inPage.filter((n) => !BOOKS.test(n.name)).map((n) => [n.name, n.value].filter(Boolean).join(' ')).join(' \n ').replace(/予約|预订|预约|預訂|預約|예약|बुक|आरक्ष\S*|احجز|\b(buch\w*|reserv\w*|réserv\w*|prenot\w*)/giu, ' ') : spoken;
    const costs = OTHER_LANGUAGES.money.test(besides) || (mayCost && !keeps && FEES.test(spoken));
    if (!priced && buttons.length && (mayCost || (buttons.every((b) => PLAIN_SUBMIT.test(b)) && inPage.some((n) => HOLDS.test(n.role)))) && (keeps || !MONEY_SIGN.test(spoken)) && !MONEY_LIKE.test(spoken) && !costs) {
      const held = inPage.filter((n) => HOLDS.test(n.role) && n.value !== 'off');
      // Said by whatever stands there, a chip or a link as well as a text: who it goes to, a file that goes with it, what it does.
      const goesTo = [...new Set(inPage.filter((n) => !HOLDS.test(n.role) && !isPage(n) && n.name && (GOES_TO.test(n.name) || ADDRESS.test(n.name) || (!TEXT.test(n.role) && FILE.test(n.name)) || (/^(toggle button|button)$/.test(n.role) && /^(on|pressed|true)$/i.test(n.value ?? '')) || statesHarm(n.name) || (mayCost && (!/button|link/.test(n.role) || (n !== at && mayBePrice(n)))))).map((n) => `${GOES_TO.test(n.name) ? '' : 'Says: '}${oneLine(mayCost && n.value && n.value !== n.name ? `${n.name} ${n.value}` : n.name)}`))];
      const most = mayCost ? 12 : 6;
      const lines = held.map((n) => `${n.name || n.role} = ${n.value ?? (CHOICES.test(n.role) || /^(checkbox|radio button|switch)$/.test(n.role) ? NOT_TOLD : '(empty)')}`);
      return { details: [...details.filter((d) => /^(window|address|keyboard) = /.test(d)), ...lines, ...details.filter((d) => /^selected = /.test(d))], shows: [...goesTo.slice(0, most), ...fields(lines), mayCost && inPage.some((n) => n !== at && !HOLDS.test(n.role) && (mayBePrice(n) || (/button|link|cell/.test(n.role) && /\d{2}/.test(`${n.name} ${n.value ?? ''}`.replace(/\b\d{1,2}[:.]\d{2}\b|^\W*([12]\d|3[01])\W*$/g, ' '))))) ? 'There are numbers here, and FriedLiver cannot tell whether one is a price.' : 'No price is shown that FriedLiver can read.'], form: true, ...(unread || held.length > 12 || goesTo.length > most || [...lines, ...goesTo].some((l) => l.length > 158) ? { missing: 'all of what it would submit' } : {}) };
    }
    const missing = !priced ? 'how much it would spend' : o.truncated || details.length >= 400 || nodes.some((n) => HOLDS.test(n.role) && cutShort(n.value ?? '', WHOLE_TEXT)) ? 'all of what it would pay for' : undefined;
    return { details, shows: fields(details), ...(missing ? { missing } : {}) };
  }
  // Deleting in a list of files: which ones, or nobody knows what goes.
  if (isFileManager(app) && isDeletion(label)) {
    const picked = nodes.filter((n) => n.selected).map((n) => n.name || n.value || '').filter(Boolean);
    return { details, shows: picked.length ? [`Selected: ${cut(picked.join(', '), 400)}`] : [], ...(picked.length ? {} : { missing: 'which files are selected' }) };
  }
  // A button that says nothing of itself ("OK", "Continue") on a page that was not read whole: what it does is not known.
  if (browser && o.truncated && !on?.keyboard && isVagueControl(label)) return { details, shows: [], missing: 'all of the page around it' };
  return { details, shows: [] };
}

/** Something on the page FriedLiver sees but cannot read: a picture, a drawing or a frame may hold the price. */
const saysHidden = (nodes: readonly Seen[]): boolean => nodes.some((n) => /image|picture|canvas|frame|video|embed/.test(n.role) || (/button|link|document|object|unknown/.test(n.role) && !n.name.trim() && !n.value?.trim()));

/** A number that may be a price, on a button, in a cell or in a text: not a time, a date or a day of a calendar. */
const mayBePrice = (n: Seen): boolean => {
  const said = `${n.name} ${n.value ?? ''}`.replace(/\b\d{1,2}[:.]\d{2}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}(st|nd|rd|th)\b|\b\d{1,2}\s?(am|pm)\b|\b(19|20)\d{2}\b|\+?\d[\d ()-]{8,}\d|\b(room|seat|table|desk|floor|court|level|bay|locker|slot|page|step|no\.?|number)\W{0,2}\d+\b|\b\d+ (people|persons?|guests?|seats?|places?|minutes?|mins?|hours?|days?|out of \d+|stars?)\b|\b\d+(\.\d+)? out of \d+/gi, ' ');
  return /\d/.test(said) && !(/button|link|cell/.test(n.role) && /^\W*([1-9]|[12]\d|3[01])\W*$/.test(said));
};

/** The fields and boxes a form holds, for its card. */
const fields = (details: readonly string[]): string[] => {
  const all = details.filter((d) => / = ./.test(d) && !/^(window|keyboard) = /.test(d)).map((d) => cut(oneLine(d.replace(' = ', ': ')), 160));
  return all.length > 12 ? [...all.slice(0, 12), `… and ${all.length - 12} more fields`] : all;
};

/**
 * Whether a difference (authority.ts changes) is one the plan's own steps made: a field that now holds what a step wrote,
 * or, after a step that pressed something, a box, a list or a switch that was set. A price, an address, a window or a
 * recipient the plan did not write is never expected.
 */
export function expectedChange(change: string, wrote: readonly string[], pressed: boolean): boolean {
  // Words that came up after a step of the plan pressed something; a price or a recipient among them is no such thing.
  if (pressed && change.startsWith(`new: ${READS}`)) return !PRICED.test(change) && !TARGET_WORDS.test(change.slice(5 + READS.length));
  const flat = (t: string) => t.replace(/…$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const m = /^(?:new: (.+?) = |(.+?): .* → )(.*)$/s.exec(change);
  if (!m) return false;
  const [, added, changed, value] = m;
  const field = added ?? changed;
  if (/^(window|address|spot)$/.test(field)) return false;
  // Where the keyboard is after the plan's own steps is the step's own to check (RunHooks.approvedSpot).
  if (field === 'keyboard') return true;
  // Several people, each written by a step.
  if (field === 'To' && value.split(', ').every((v) => flat(v) !== '' && wrote.some((w) => flat(w).split(/\s*[,;]\s*/).includes(flat(v))))) return true;
  if (wrote.some((w) => flat(value) !== '' && (flat(w) === flat(value) || flat(w).startsWith(flat(value))))) return true;
  return pressed && /^(on|off)$/.test(value);
}
