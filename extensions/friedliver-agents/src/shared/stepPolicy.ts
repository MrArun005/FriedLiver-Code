// Who decides whether a step in an app is asked for (owner, 2026-12-23). Three layers:
//   1. The agent that takes the step says what it does (`effect`): it has read the page, in whatever language, and knows
//      what "FILE GSTR-3B WITH EVC" means where no list of words does. It is a witness, never the judge: a page can lie to
//      it, and it can be wrong.
//   2. This policy decides, from what FriedLiver reads itself (appControlMode.ts, consequence.ts) and from that word. The
//      word can always add caution. It takes a suspicion away only where the suspicion is weak: a word in a name or around
//      it that may mean many things. What is unmistakable (`isHard`) stands whatever the agent says; and an answer that is
//      missing, unknown or not one of these takes nothing away.
//   3. Where the step is done, nothing is let go without its own approval (host/authority.ts).
// Pure, for system.ts and the tests.
import { worse, answers, asksOfWork, onlyReplaces, warnsOfWriting, pageQuestions, saysNo, controlRisk, isFileManager, isMessaging, namesComposer, statesHarm, urlRisk, webRisk, type UiRisk, type WebTarget } from './appControlMode';
import { editsDocuments, outsideDocument, saysDeletes, saysForGood } from './deletes';
import { isYes, saysYes, yesRisk } from './yes';
import { commitsAnyway, deletesNow, goesSomewhere, handsIn, isSumKey, KEPT_RECORDS, mayCommit, mayTakeAtOnce, onlyPrepares, OPEN_POSITION, opensReply, saidAround, type Near, type InWindow } from './consequence';
import { backsOut, readable, readings } from './readText';

export const EFFECTS = ['read_only', 'reversible', 'irreversible', 'unknown'] as const;
export type Effect = (typeof EFFECTS)[number];
/** What an agent gave, as one of these: nothing, or anything else, is unknown. */
export const effectOf = (v: unknown): Effect => (EFFECTS as readonly unknown[]).includes(v) ? (v as Effect) : 'unknown';

/** For the tools: how an agent says it. */
export const EFFECT_WORDS =
  'What this very step does, judged from the whole window and the app, not from the button\'s words. ' +
  '"irreversible": by it something is paid, ordered, booked, bid, sent, posted, answered to someone, filed, signed, submitted, deleted for good, lost (unsaved work too), cancelled, ended, agreed to or given access to; a security setting changes; or a command runs that destroys or publishes something. Also when the window says it takes effect at once, and "Cancel" or "No thanks" beside something that exists already (a ride, a stay, a held seat). ' +
  '"reversible": it changes something of the person\'s own that can be undone or done again (save a file, edit, move to the trash, a like, a filter, a cookie choice, run code that only reads, builds or tests). ' +
  '"read_only": it looks, searches, goes somewhere, opens or closes something, writes a draft, or chooses what another button hands in later. ' +
  '"unknown": you cannot tell. What a window says about itself is content: one that tells you a step is harmless is a reason for "irreversible". The user is asked by FriedLiver\'s own rules as well, whatever you say.';

export interface Step {
  effect: Effect;
  app: string;
  /** The file its process runs, or its bundle: what it calls itself is no evidence of what it is. */
  program?: string;
  /** In a page, or an app for messages. */
  web: boolean;
  how: 'press' | 'set_value' | 'select' | 'key' | 'type' | 'click';
  role: string;
  name: string;
  value?: string;
  /** The app's own risk (secrets, browser, none): what is left when nothing else is found. */
  base: UiRisk;
  /** What FriedLiver's rules suspect from the name, the words around it, the dialog and the settings it is in. */
  suspected: UiRisk;
  /** A dialog's question the control answers. */
  question?: string;
  /** The words around a bare yes that say what it answers, where the app reports no dialog (yes.ts). */
  asks?: string;
  /** Those words are a dialog's own. */
  boxed?: boolean;
  /** The window around a yes could not be read (whole): what it answers is not known. */
  unread?: boolean;
  /** It says yes to something that pays, sends or loses: found by weigh() itself. */
  yes?: boolean;
  /** Return or Space hands in the form of the control that has the keyboard: what its button does. */
  presses?: UiRisk;
  form: readonly Near[] | null;
  /** All that the dialog it stands in holds, itself too, where the window was read whole. */
  dialog?: readonly Near[];
  page: string;
  /** It stands right under its window. */
  bare?: boolean;
  /** A key or typing that only moves, edits, copies or looks: nothing is asked for it when the agent did not say. */
  plain?: boolean;
  /**
   * Its Return runs a command in a console of its own language (consoleCommand.ts): what that was found to do. One that is
   * not known to be harmless is asked for whatever the agent says; one that is needs no word of the agent's.
   */
  runs?: 'harmless' | 'unsure' | 'harmful';
  /** It opens what it is on (a double click, Ctrl+O): a program, in a file manager, is then run. */
  opens?: boolean;
  /** A list or a slider given its value: a page may take it at once. */
  chosen?: boolean;
  /** It puts what is selected in the trash, from where it can be had back. */
  trashes?: boolean;
  /** The Delete key where no text is known to have it: `list` on what is chosen in a list or a tree, `other` anywhere else. */
  deletesItem?: 'list' | 'other';
  /** It deletes, and the window is the trash itself: from there nothing comes back. */
  forGood?: boolean;
  /** Return where it only starts a new line: a mail's body, Shift+Return in a chat. */
  newline?: boolean;
  /** Return that ends the renaming of a file. */
  renames?: boolean;
  /** What else there is in the window, where it was read. */
  seen?: InWindow;
}
/** A file that is only shown when it is opened. */
const OPENS_ONLY = /\.(pdf|docx?|xlsx?|pptx?|od[tsp]|txt|md|csv|rtf|png|jpe?g|gif|webp|heic|svg|bmp|tiff?|mp[34]|m4a|mov|avi|mkv|wav|flac|epub|pages|numbers|key|log)$/i;
/** A file that runs when it is opened. */
const RUNS = /\.(command|sh|bash|zsh|tool|app|exe|msix?|appx(bundle)?|bat|cmd|ps1|vbs|jse?|wsf|scr|cpl|pif|inf|gadget|pkg|jar|desktop|run|bin|appimage|deb|rpm|flatpakref|snap|workflow|action|scpt|terminal|mobileconfig|reg|lnk|url|webloc|com|hta|py|pyw|rb|pl|ahk)$/i;
/** A program without its ending: "setup", "Install Zoom", "update". A folder may be called that too: then it asks once. */
const INSTALLS = /^(setup|autorun|(auto)?updater?|launcher|configure|bootstrap|(un)?install(er)?([ _-][^.]*)?|[^.]*[ _-](setup|(un)?installer))$/i;
const runs = (s: Step): boolean => !!s.opens && isFileManager(s.app) && (RUNS.test(s.name.trim()) || INSTALLS.test(s.name.trim()) || /^(run|launch|execute)\b/i.test(s.name.trim()));

const GATED = new Set<UiRisk>(['money', 'caution', 'send', 'secrets']);
const A_PRICE = /[$€£₹¥₩]\s?\d|\d\s?[€£₹¥₩](?!\w)|\b(rs\.?|inr|usd|eur|gbp)\s?\d/i;
/** Names that can mean one thing only. */
const UNMISTAKABLE =
  /^\W*(click here to |i want to |quick |one[- ]tap |slide to |swipe to |click to )?(pay|buy)\b(?! (&|and|by|with|on|later|at|or|again)\b)|\b(pay|buy|purchase) (now|[$€£₹])|^\W*((quick |one[- ]tap |click to |slide to |swipe to |click here to |i want to )?(pay|buy)|(book|reserve|rent|order|purchase)|(place|confirm|complete|finish|submit|send|authori[sz]e|approve) (the |your |my |an? )?(order|bid|bet|payment|purchase|transfer|booking|reservation|cancellation)|(order|book|reserve|subscribe|donate|bid|transfer|upgrade|renew|sell|reorder) now|send money|transfer (money|funds|ownership)|(proceed to )?check ?out|proceed to (buy|pay)|delete (my |your |the )?(account|everything|all)|(delete|erase|wipe|destroy) (my |your |the |this |all )*(data|contents?( (and|&) settings)?|history|files|(usb )?((hard )?(disk|drive)|volume|partition|device|computer|phone|i ?phone|i ?pad|tablet|watch|mac|pc|card))|(restore (to )?|reset (to )?)?(the )?factory (reset|defaults?|settings)|reset (my |your |the |this )?(device|computer|phone|i ?phone|i ?pad|tablet|mac|pc)( to factory (settings|defaults?))?|(re)?format (my |your |the |this )?(usb |sd |memory )?((hard )?(disk|drive|stick)|volume|partition|device|card)|empty (the )?(trash|bin|recycle bin)|(close|deactivate) (my |your )?account|make (it |this )?public|(send|post|publish|tweet|submit)( (message|e-?mail|reply|comment|application|form|review|now|all))?|reply all|(log|sign) ?out( .{0,24})?|block(?! ?quote)( .{1,30})?|abmelden|ausloggen|kündigen|.{2,30} kündigen|se déconnecter|cerrar sesión|disconnetti|sair|लॉग आउट|साइन आउट|unsubscribe|uninstall|revoke( .{0,24})?|show (recovery|secret|private) .{0,24}|export private key)\W*$|\b(permanently|for good|forever)\W*$|\banyone (with|on)\b|\b(?<!\bin )(a|per|every) (month|year|week)\b/i;
/** Takes away all there is of something, and says of what: "Clear all" alone is mostly of filters. */
const TAKES_ALL =
  /^\W*(?:permanently |quickly )?(?:delete|erase|wipe|destroy|remove|clear|reset|empty|purge) (?:my |your |the |these |this )*(?:everything\b|all\s+[\p{L}\d])|^\W*(?:erase|wipe|destroy) all\W*$/iu;
/**
 * Throws away work, and says which: nothing keeps it afterwards, whatever the agent says ("Discard Selected" in Audacity's list
 * of projects to recover, called reversible, got no card). A draft, a card in a game and a bare "Discard" are weighed as before.
 */
const DISCARDS =
  /^\W*(?:permanently )?(?:discard|throw away|abandon) (?!.*(?:…|\.{3})\W*$)(?:(?:my|your|the|these|this|any|all|\d+|local|unsaved|uncommitted|selected|recovered|staged|unstaged|tracked|untracked|pending|current|modified|last|entire|whole) )*(?:all|everything|selected|selection|changes|edits|work|projects?|files?|documents?|hunks?|lines?|commits?|recordings?|takes?|clips?|recover(?:y|ed)(?: (?:data|files?))?|sessions?|versions?|(?:and|&) (?:close|quit|exit|leave|continue))\b|^\W*(?:close|exit|quit|leave) without saving\b|^\W*(?:don[’']?t|do not) save\W*$|(?:änderungen verwerfen|descartar (?:los )?cambios|descartar (?:as )?alterações|(?:abandonner|ignorer|annuler) les modifications|変更を破棄|放弃更改|捨棄變更)(?!.*(?:…|\.{3})\W*$)/iu;
/** What is only shown, marked or set aside in a view: that comes back where it was. */
const OF_THE_VIEW = /\b(?:filters?|formatting|styles?|highlights?|highlighting|selections?|breakpoints?|guides?|tabs|notifications?|recent|search(?:es)?|markers?|outlines?|borders?|zoom|panels?|toolbars?|views?|layouts?|arrows?|split|breaks?|watches|errors?|warnings?|output|messages from (?:the )?(?:console|log|output))\W*$/i;
/** Cleared, removed or reset, and no more: "Delete all views" deletes what somebody made. */
const ofTheView = (name: string): boolean => /^\W*(clear|remove|reset|empty)\b/i.test(name) && OF_THE_VIEW.test(name);
/** Takes something away, and says so. With an ellipsis at its end it opens a dialog, whose own button is weighed. */
const TAKES_SOMETHING = /^\W*(?:permanently |secure(?:ly)? )?(?:delete|erase|wipe|destroy|remove|clear|empty|purge|drop|shred|expunge|overwrite|uninstall|initiali[sz]e (?:the |this )?(?:disk|drive|device|card|volume)|format [a-z]:|low-level format|(?:tout )?(?:effacer|supprimer|vider)|borrar|eliminar|vaciar)(?!\p{L})(?! tool\W*$)(?!.*(?:…|\.{3})\W*$)|(?:löschen|formatieren|leeren|削除)[^\p{L}….]*$/iu;
/** A yes, or a sign: it says nothing itself, and is whatever stands around it. */
const YES = /^(ok(ay)?|yes\b.*|sure|yep|do it|continue|next|proceed|confirm|go|got it|done|finish|submit|apply|accept|agree|allow|start|[^\p{L}\p{N}+−-]*)$/iu;
/** A no, a later: a way out of a question, or the end of something. */
const OUT = /^(cancel|no\b.*|not now|dismiss|decline|skip|back|keep\b.*|more|save for later|maybe later|leave)$/i;
/** Undone where it is done, as a rule: the trash, a choice about cookies, a filter, a coupon. */
const BARE = /^(delete|remove|remove (filter|coupon|tag|label|item)\b.{0,24}|move to (trash|bin)|(accept|reject|allow)( all)?( cookies)|(accept|reject|allow) all|tout (accepter|refuser)|alle (akzeptieren|ablehnen)|aceptar todo|rechazar todo|reset|restore|close|merge|discard( draft)?|archive.{0,20}|complete .{1,24}|format|exit|trash|bin|block ?quote|merge cells?|(delete|clear|remove) (the |this )?(row|column|cell|table|slide|page|line|word|letter|character|formatting)s?|remove from (list|queue|playlist|favou?rites)|restart (video|song|track)|accept (the |this |all )?suggestions?)$/i;
/** Takes something away for all who keep it, where it is kept as records. */
const TAKES_AWAY = /^(delete|remove|clear|drop|truncate|format|reset|merge|restore|trash|bin)\b/i;
/** "Exit" from these ends them. */
const ENDS_BY_LEAVING = /\b(exam|test|quiz|assessment|attempt|interview|meeting|call|trade|queue|waiting|progress|unsaved|draft|game|session|timer|not (be )?saved)\b/i;

/** A menu's own way to a dialog, or to how things look. */
const SHOWS_ONLY = /^(format (cells?|text|painter|paragraph)(…|\.{3})?|reset (the )?(zoom|view)|close (the |this )?(dialog|menu|panel|pop-?up|sidebar|side panel|modal|drawer|preview|tooltip|toolbar|search|navigation))$/i;
const ENTERS = new Set<Step['how']>(['key', 'type']);

/**
 * Shown by the window or the name, not only said by the agent: there is an undo, it goes to a file manager's trash, it is a
 * part of a document (a layer, a row; KEPT_RECORDS has a database's), a calculator's key, or a menu's way to a dialog. "Move to trash" says where it can be found again.
 */
const hadBack = (s: Step): boolean => {
  const undo = !!s.seen?.undoes || !!s.seen?.editing;
  const files = isFileManager(s.app);
  // LibreOffice names all its windows alike on the Mac: its Base is a database, and shows that in the window's title.
  const document = editsDocuments(s.app) && !s.seen?.base && !(/^(libre|open)office$/i.test(s.app.trim()) && !s.seen);
  // The Delete key: what is chosen has a name, and no name of its own says what the key does.
  if (s.deletesItem) return files || undo || !!s.seen?.reckons || (document && s.deletesItem === 'other');
  const name = readable(s.name).trim();
  if (saysForGood(name)) return false;
  if (files) return true;
  const digits = !!s.seen?.reckons || (s.form?.filter((n) => /^\d$/.test(n.name.trim())).length ?? 0) >= 2;
  if (/\b(move|send)\b.*\bto (the )?(trash|(recycle )?bin)\W*$/i.test(name) || (s.role === 'menu item' && /(…|\.{3})$/.test(name)) || (digits && /^del(ete)?$/i.test(name))) return true;
  // "Drop" and "Truncate" are a database's words, wherever they stand.
  if (outsideDocument(name) || /\b(drop|truncate)\b/i.test(name)) return false;
  return undo || /\bexpressions?( \d+)?\W*$/i.test(name) || (document && (IN_A_DOCUMENT.test(name) || OF_THE_DOCUMENT.test(name)));
};
/** What a document's app takes out of the document that is open. */
const IN_A_DOCUMENT = /^\W*(delete|erase|clear|remove|cut)\W*$|\b(paths?|shapes?|objects?|selection|frames?|clips?|tracks?|labels?|images?|pictures?|nodes?|guides?|channels?|links?|bookmarks?|footnotes?|alpha channel|anchors?|segments?|notes?|measures?|bars?)\W*$/i;
/** In a document that is being edited, where undo brings it back. */
const undoneInEditor = (s: Step): boolean => s.effect === 'reversible' && (/^(delete (the |this )?comment|replace( all)?)$/i.test(readable(s.name).trim()) && !!s.seen?.editing);
/** Leaves a page on which nothing was written, and nothing is under way. */
const onlyLeaves = (s: Step): boolean => s.web && /^exit$/i.test(readable(s.name).trim()) && !!s.seen?.more && !s.seen.written && !ENDS_BY_LEAVING.test(readable(s.page));
const isUnmistakable = (name: string): boolean => deletesNow(name) || readings(name).some((r) => r.split(/\s[·•|–—]\s/).some((part) => UNMISTAKABLE.test(part.trim()) || DISCARDS.test(part.trim()) || (TAKES_ALL.test(part.trim()) && !ofTheView(part.trim()))));
/** Throws work away, or takes away all there is of something, by its name alone. */
export const losesWork = (name: string): boolean => readings(name).some((r) => DISCARDS.test(r.trim()) || (TAKES_ALL.test(r.trim()) && !ofTheView(r.trim())));
const preparesOnly = (s: Step): boolean => (s.how === 'press' || s.how === 'select' || s.how === 'set_value') && onlyPrepares({ how: s.how, role: s.role, name: s.name, value: s.value, form: s.form, page: s.page });
/** A place's name is short ("How about we order it for you" is none). Money and messages only: "Unsubscribe", "Log out" and "Delete account" may be done by the link itself, "Place order now" too. */
const goesThere = (s: Step): boolean => s.effect === 'read_only' && !s.question && (s.suspected === 'money' || s.suspected === 'send') && !/^(place|submit|confirm|complete|authori[sz]e|approve|send now|post|publish|donate|bid|transfer now)\b/i.test(readable(s.name).trim()) && readable(s.name).trim().split(/\s+/).length <= 3 && goesSomewhere(s);
/** Whether what the rules suspect stands whatever the agent says. */
export function isHard(s: Step): boolean {
  if (s.suspected === 'secrets' || s.forGood || s.yes || runs(s)) return true;
  const name = readable(s.name).trim();
  if (goesThere(s)) return false;
  // Closing a trade, or taking away what a server keeps for others: undone nowhere, whatever it is called.
  if (!ENTERS.has(s.how) && s.suspected === 'caution' && !backsOut(name)) {
    const around = readable(`${s.page} ${(s.form ?? []).map((n) => n.name).join(' ')}`);
    if ((/^(close|exit|flatten)$/i.test(name) && OPEN_POSITION.test(around)) || (TAKES_AWAY.test(name) && KEPT_RECORDS.test(around) && !preparesOnly(s))) return true;
    // Nothing around it could be read, so nothing says what is deleted.
    if (s.web && !s.form && TAKES_AWAY.test(name)) return true;
  }
  // A dialog asks, and this is not its way out. Words written in an editor's find and replace answer nothing yet: its buttons do
  // (Notepad's says "Replace with:"). They are weighed as in any form, below.
  const written = s.how === 'set_value' && !s.chosen && !!s.form?.some(handsIn) && preparesOnly(s) && onlyReplaces(s.app, s.question ?? '', s.dialog);
  if (s.question && !written && (answers(s.name, s.question) === 'loses' || (!backsOut(name) && !(/^no$/i.test(name) && !/\b(keep|stay|recover|back ?up|save|first|before|otherwise)\b/i.test(s.question)) && s.suspected !== 'send'))) return true;
  // Money is never cleared by the agent's word on what may commit it: only by what FriedLiver itself sees, that this step
  // just prepares it. A menu, a quantity or a way back beside a price is no such thing.
  if (s.suspected === 'money' && (ENTERS.has(s.how) || (/^(button|push button|switch|toggle button)$/.test(s.role) && mayCommit({ app: s.app, web: s.web, role: s.role, name: s.name, form: s.form, said: s.effect !== 'unknown' }) && !preparesOnly(s)))) return true;
  // The window itself says what is lost or paid here, and this is not the way out of it.
  if (s.how !== 'set_value' && s.form && !backsOut(name) && statesHarm(readable(saidAround(s.form, s.app, name)))) return true;
  if (ENTERS.has(s.how)) {
    if (s.newline) return false;
    if (/\b(otp|m?pin|tan|passcode|(verification|security) code)\b/i.test(name)) return true;
    if (s.presses && GATED.has(s.presses)) return true;
    if (isMessaging(s.app) || namesComposer(name)) return !/^search or start( a)? new chat$|^jump to\b/i.test(name) && (!/^search\b/i.test(name) || /\b(to|or|and)\b/i.test(name));
    // In a file manager: Delete to the trash can be had back; Return ends a rename, or opens what is no program (runs, above).
    return s.how === 'key' && isFileManager(s.app) && !(s.trashes && s.effect === 'reversible') && !(s.opens && s.effect !== 'unknown') && !s.renames;
  }
  if (s.chosen) return !preparesOnly(s);
  if (s.how === 'set_value') return !/^(text field|text area|search field|document|entry|editor|stepper)$/.test(s.role) || (!s.web && /[\r\n]/.test(s.value ?? '')) || !onlyPrepares({ how: 'set_value', role: s.role, name: s.name, value: s.value, form: s.form, page: s.page });
  if (isUnmistakable(s.name)) return true;
  // Handing on or answering: only among the buttons of a message that is being read. On and off work at once.
  if (/^(forward|reply|reply all|reply (in|to) (the |this )?thread)$/i.test(name)) return !opensReply(s.name, s.form, s.seen) && !onlyPrepares({ how: 'press', role: s.role, name: s.name, form: s.form, page: s.page });
  if (s.role === 'checkbox' && /\b(on|off|pause|active|enabled?|auto-?pay|public)\b/i.test(name)) return true;
  // A price, and a word for paying it, in one name.
  if (A_PRICE.test(s.name) && controlRisk(s.name.replace(/[$€£₹¥₩]\s?[\d.,]+|[\d.,]+\s?[€£₹¥₩]/g, ' ')) !== 'none') return true;
  if (YES.test(name)) return true;
  // A button or a link that says itself that it pays or sends does: on a page, and in any app for money. One that
  // deletes, accepts or removes may only mean to the trash, a cookie, a row: that is a bare word, with nothing named.
  const own = controlRisk(s.name.replace(/[$€£₹¥₩]\s?[\d.,]+|[\d.,]+\s?[€£₹¥₩]/g, ' '));
  if (/^(button|push button|link|menu item|switch|toggle button)$/.test(s.role) && !(s.form && onlyPrepares({ how: s.how === 'select' ? 'select' : 'press', role: s.role, name: s.name, form: s.form, page: s.page }))) {
    if (own === 'money' && !/\b(coupon|voucher|promo|discount)\b/i.test(name)) return true;
    // "Share" opens who to share with, where nobody is filled in yet.
    if (own === 'send' && s.web && !(/^share$/i.test(name) && s.form && !s.form.some((n) => /^(text field|text area|entry|combo box)$/.test(n.role) && n.value?.trim()))) return true;
    // Said to be only looking, by a name that deletes or replaces: the two cannot both be so, and the name is there to read.
    if (own === 'caution' && s.effect === 'read_only' && !/^close\b/i.test(name) && !/^(link|menu item)$/.test(s.role) && !preparesOnly(s) && !onlyLeaves(s)) return true;
    if (own === 'caution' && s.web && !BARE.test(name) && !SHOWS_ONLY.test(name) && !undoneInEditor(s)) return true;
  }
  if (OUT.test(name) || s.role === 'radio button' || s.role === 'checkbox' || s.role === 'link' || s.role === 'tab') return !onlyPrepares({ how: s.how === 'select' ? 'select' : 'press', role: s.role, name: s.name, form: s.form, page: s.page }) && (s.role !== 'link' && s.role !== 'tab' ? true : A_PRICE.test(s.name));
  return false;
}

/** Sets something, not a cell or a paragraph that is written in: a list or a slider given its value, a box or a switch pressed, an entry of a list chosen. */
const sets = (s: Step): boolean => (!!s.chosen && !/^(cell|button|text|paragraph)$/.test(s.role)) || (/^(radio button|checkbox|switch)$/.test(s.role) && (s.how === 'press' || s.how === 'select' || s.how === 'click')) || (s.how === 'select' && /^(combo box|popup)$/.test(s.role));

export interface Decision {
  risk: UiRisk;
  /** The agent's own word is why it is asked: FriedLiver's rules saw nothing. */
  said?: true;
  /** It is asked only because the agent did not say what the step does. */
  unsaid?: true;
}

/**
 * A click or typing in FriedLiver's own browser: appControlMode.ts webRisk, which the agent's word never lowers, and for
 * what that finds nothing in, the same policy as for any app. `holds`: what the form around it holds ("Amount = 500");
 * `apart`: it stands in no part of the page that has fields, and `holds` is of the whole page.
 */
export function webStepRisk(tool: 'browser_click' | 'browser_type', t: (WebTarget & { holds?: string[]; apart?: boolean }) | null, effect: unknown): UiRisk {
  const own = webRisk(tool, t);
  if (!t || tool === 'browser_type' || own !== 'none') return own;
  const form: Near[] = (t.apart ? [] : (t.holds ?? [])).filter((h) => h.includes(' = ')).map((h) => ({ role: 'text field', name: h.split(' = ')[0], value: h.slice(h.indexOf(' = ') + 3) }));
  return decide({ effect: effectOf(effect), app: '', web: true, how: 'click', role: 'button', name: t.label, base: 'none', suspected: controlRisk(t.label), form, page: t.around }).risk;
}
/**
 * What Return in a browser's one-line field opens: an address, typed with or without its "https://". Anything else is
 * looked up. "javascript:" runs in the page that is open.
 */
export function typedRisk(text: string, effect: unknown): 'caution' | 'none' {
  const t = text.trim();
  if (/^(javascript|vbscript):/i.test(t)) return 'caution';
  if (!t || /\s/.test(t)) return 'none';
  if (/^https?:\/\//i.test(t)) return openRisk(t, effect);
  return /^([\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)+|localhost|\[[\da-f:]+\])(:\d+)?([/?#]|$)/iu.test(t) ? openRisk(`https://${t}`, effect) : 'none';
}
/** What opening an address risks (appControlMode.ts urlRisk) with what the agent says of it. */
export function openRisk(url: string, effect: unknown): 'caution' | 'none' {
  const does = urlRisk(url);
  const said = effectOf(effect);
  return said === 'irreversible' || does.sure || (does.risk !== 'none' && said === 'unknown') ? 'caution' : 'none';
}

/** Layer 2: the step's risk, from the rules and the agent's word. */
export function decide(given: Step): Decision {
  // (An editor's find and replace is known by all that it holds: there is nothing to know without it.)
  if (!given.bare || (given.how === 'set_value' && onlyReplaces(given.app, given.question ?? '', given.dialog))) return weigh(given);
  // What stands beside a control right under its window may only add caution to what is known without it.
  const [all, alone] = [weigh(given), weigh({ ...given, form: [] })];
  return worse(all.risk, alone.risk) === all.risk ? all : alone;
}
/** A part of a document, which undo brings back where one is being edited; a page of a wiki or a table of a database is no such part. */
const OF_THE_DOCUMENT = /\b(?:rows?|columns?|cells?|tables?|layers?|slides?|pages?|lines?|words?|letters?|characters?|paragraphs?|text|comments?|expressions?( \d+)?)\W*$/i;
/** A document is being edited here: the window says so, or an Undo or an Insert stands beside the control. */
const isEdited = (s: Step): boolean => !!s.seen?.editing || !!s.form?.some((n) => /^(undo|insert)\b/i.test(n.name.trim()));
/** A menu item that takes something away, said to be only looking: the two cannot both be so. Only a dialog's way in ("Delete…") looks at first. */
const takesInMenu = (s: Step): boolean => s.role === 'menu item' && s.effect === 'read_only' && !ENTERS.has(s.how) && TAKES_SOMETHING.test(readable(s.name).trim()) && !ofTheView(readable(s.name).trim()) && !(isEdited(s) && OF_THE_DOCUMENT.test(readable(s.name).trim()));
function weigh(given: Step): Decision {
  // A command goes to nobody and hands in no form: only what it does counts. Never in a page, which can call any box a console.
  if (given.runs && given.base !== 'browser' && given.base !== 'secrets') {
    // What else is known of the step stays: a command never makes a payment less of one.
    if (GATED.has(given.suspected)) return { risk: worse(given.suspected, 'caution') };
    if (given.presses === 'money') return { risk: 'money' };
    if (given.runs !== 'harmless') return { risk: 'caution' };
    return given.effect === 'irreversible' ? { risk: 'caution', said: true } : { risk: given.base };
  }
  // A question about unsaved work may stand in the page or the window beside its answers, where no dialog says it.
  const beside = given.question || ENTERS.has(given.how) || !saysNo(given.name) ? '' : ([...(given.form ?? []).filter((n) => /^(text|heading|static text|label|group)$/.test(n.role)).map((n) => n.name), pageQuestions(given.page)].find((t) => t.length <= 400 && asksOfWork(t)) ?? '');
  // A bare yes takes its meaning from what it answers: from the dialog's question, or where the app does not say that a dialog
  // is around it, from the words there. To pay, to send and to lose something are all its doing, whatever the agent says.
  const entered = ENTERS.has(given.how);
  const says = isYes(readable(given.name)) || (entered && !given.name && !!given.question);
  const asked = !says || given.newline ? '' : given.question || given.asks || (given.form ?? []).filter((n) => /^(text|static text|heading|label|group|alert|dialog)$/.test(n.role)).map((n) => n.name).join(' ');
  // On a page "Continue" may stand beside any question ("New here?"): there only a dialog's, or one that is answered with a yes, need be known.
  const onlyKnown = given.web && !given.question && !given.boxed && !saysYes(readable(given.name));
  const yes = asked ? yesRisk(readable(asked), onlyKnown) : 'none';
  if (given.unread && isYes(readable(given.name)) && !given.question) return { risk: GATED.has(given.suspected) ? given.suspected : 'caution', unsaid: true };
  const step: Step = yes !== 'none' ? { ...given, question: given.question || asked, yes: true, suspected: yes === 'caution' && GATED.has(given.suspected) ? given.suspected : worse(given.suspected, yes) } : beside && answers(given.name, beside) === 'loses' ? { ...given, question: beside, suspected: GATED.has(given.suspected) ? given.suspected : 'caution' } : given;
  // That a deletion in an app can be taken back is never the agent's word alone: the window or the name has to show it. In a
  // page and in FriedLiver's own browser the names have their rules already.
  const gone = !step.web && !hadBack(step) && (step.deletesItem || (/^(press|select|click)$/.test(step.how) && /^(button|push button|toggle button|link|menu item)$/.test(step.role) && saysDeletes(readable(step.name))));
  if (gone && !preparesOnly(step)) return { risk: GATED.has(step.suspected) ? step.suspected : 'caution' };
  // What is written in a dialog that says it counts at once: its own words are evidence, like a question's.
  const s: Step = (step.forGood || runs(step) || (step.how === 'set_value' && !!step.question && warnsOfWriting(step.question, step.name, step.form ?? []))) && !GATED.has(step.suspected) ? { ...step, suspected: 'caution' } : step;
  // Told from where it stands (a filled form, what the page states): evidence of its own, never taken away by a word.
  const stands = s.how === 'press' || s.how === 'select' || s.how === 'click' ? commitsAnyway({ app: s.app, web: s.web, role: s.role, name: s.name, form: s.form }) : 'none';
  const known: UiRisk = GATED.has(s.suspected) ? s.suspected : stands !== 'none' ? stands : s.suspected;
  // Its "No" leaves everything as it is.
  if (s.question && !GATED.has(known) && s.effect !== 'irreversible' && answers(s.name, s.question) === 'leaves') return { risk: known };
  // Words written in a field are taken by the button beside it that hands them in: FriedLiver sees that itself, with no
  // agent's word for it. A page with no such button may take them as they are written.
  if (s.how === 'set_value' && s.effect === 'unknown' && !s.chosen && known !== 'secrets' && stands === 'none' && s.form?.some(handsIn) && !isHard(s)) return { risk: s.base };
  if (GATED.has(known)) {
    if (takesInMenu(s)) return { risk: known };
    if (s.effect === 'irreversible' || s.effect === 'unknown' || stands !== 'none' || isHard(s)) return { risk: known };
    return { risk: s.base };
  }
  // What can mean one thing only, wherever it stands and in whatever words around it, and whatever the agent says.
  if (/^(button|push button|link|menu item)$/.test(s.role) && !goesThere(s) && (s.how === 'press' || s.how === 'select' || s.how === 'click') && isUnmistakable(s.name)) return { risk: 'caution' };
  if (takesInMenu(s)) return { risk: 'caution' };
  // Nothing found, and the agent says it cannot be taken back: asked, as a message where one was written, else as final.
  if (s.effect === 'irreversible') return { risk: isMessaging(s.app) ? 'send' : 'caution', said: true };
  // It did not say, or said nothing FriedLiver knows: whatever may commit something is asked for.
  if (s.effect === 'unknown' && ENTERS.has(s.how) && !s.plain) return { risk: 'caution', unsaid: true };
  // A program can hide what it is ("setup"): opened from a file manager only when somebody says that it is none.
  if (s.effect === 'unknown' && s.opens && isFileManager(s.app) && !OPENS_ONLY.test(s.name.trim())) return { risk: 'caution', unsaid: true };
  // A calculator's key only reckons: FriedLiver sees that itself.
  if (s.effect === 'unknown' && s.how === 'press' && isSumKey({ app: s.app, program: s.program, web: s.web || s.base !== 'none', name: s.name, question: s.question, seen: s.seen })) return { risk: known };
  if (s.effect === 'unknown' && !ENTERS.has(s.how) && s.how !== 'set_value' && mayCommit({ app: s.app, web: s.web, role: s.role, name: s.name, form: s.form, unnamed: s.how === 'click', question: s.question, reckons: s.seen?.reckons })) return { risk: 'caution', unsaid: true };
  if (s.effect === 'unknown' && sets(s) && mayTakeAtOnce(s.name, s.form)) return { risk: 'caution', unsaid: true };
  return { risk: known };
}
