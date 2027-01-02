// Whether the person said not to send, share or give access, or to ask or show them first, and whether they have said to send
// since. On Full auto no card would ask, so what they said is kept until they say otherwise: "make it shorter" frees nothing.
// Where their words can be read both ways, nothing goes out. Pure, for bridgeRequests.ts and the tests.
export type Going = 'message' | 'share' | 'post' | 'any';
/** "Don't send it" holds every way out; "don't share the folder" and "don't post it" hold that one. */
interface Hold { what: Going; to?: string[] }

const MESSAGE = 'send|e-?mail|mail|messag(?=e|ing)e?|text(?= (?:him|her|them|to|[A-Z]))|submit|repl(?=y|ies|ying)y?|respond|answer|forward|contact|write to|reach out|notify|hand (?:it |this |that )?in|dispatch|fire off|cc|dm|ping|tell|press send|hit send|click send|get in touch';
const WEAK = 'give|allow|let|add|upload|open (?:it|this) up';
const SHARE = 'shar(?=e|ing)e?|invit(?=e|ing)e?|give|grant|allow|let|add|upload|disclos(?=e|ing)e?|expos(?=e|ing)e?|make (?:it|this|that) public|open (?:it|this) up';
const POST = 'post|publish|tweet|comment|announc(?=e|ing)e?|go live|broadcast';
const ANY = `${MESSAGE}|${SHARE}|${POST}`;
const NOT = "(?:don[’']?t|do not|dont|never|not|no|without|avoid|stop|can[’']?t|cannot|mustn[’']?t|must not|shouldn[’']?t|should not|please no|nobody should|rather not|refrain from|instead of|skip)";
const CLAUSE = /[.!?;\n]+|,\s*(?=(?:but|and then|then|and|don|do not|never|not|send|share|post|just|only|please|i[’']ll|wait|leave|keep)\b)|\b(?:but|and then|then|although|though)\b/i;
/** "Don't forget to send it", "why don't you send it?": they ask for it. */
const ASKS_FOR_IT = /\b(?:don[’']?t|do not|dont|never) (?:forget|hesitate|fail|wait|be afraid|worry)\b|\bwhy (?:don[’']?t|not|haven[’']?t|didn[’']?t|can[’']?t)\b|\bif (?:he|she|they|it|there)\b.{0,40}\bnot\b|\bno need to (?:ask|check)\b|\b(?:without|don[’']?t) (?:asking|ask|checking|check)\b/i;
const NEGATED = new RegExp(`\\b${NOT}\\b(?: (?!(?:only|when|if|while|because|since|unless)\\b)[\\w’']+){0,4}? (?:${ANY})(?:ing|ting|es|s)?\\b`, 'i');
/** "Give", "add" and "let" are about access only where the words say so: "don't add a heading" is not. */
const NEGATED_WEAK = new RegExp(`\\b${NOT}\\b(?: [\\w’']+){0,4}? (?:${WEAK})(?:ing|ting|s)?\\b`, 'i');
const OF_ACCESS = /\b(?:access|permissions?|rights?|public|(?:edit|see|view|read|open|comment on) (?:it|this|that|the)|any(?:one|body)|to (?:the )?(?:team|group|channel|folder|chat|repo\w*|project)|(?:him|her|them|\p{Lu}\p{L}+) (?:in|to)\b)/u;
const STRONG = new RegExp(`\\b(?:${ANY})(?:ing|ting|es|s)?\\b`, 'gi');
/** "Never send it without asking me." */
const NOT_WITHOUT = /\b(?:never|not|don[’']?t|dont|nothing)\b.{0,60}\bwithout (?:asking|checking|showing|telling|my|me)\b/i;
/** It goes out, in other words than sending: "don't let it out", "I don't want this going out yet". */
const GOES_OUT = new RegExp(`\\b(?:${NOT}|nothing|none of (?:it|this)|rather (?:it|this) didn[’']?t|shouldn[’']?t|must ?n[’']?t|isn[’']?t|mustn[’']?t)\\b.{0,40}\\b(?:go(?:es|ing)? (?:out|off|live|anywhere|to \\w+)|leaves?|leaving|out (?:of|the door)|out yet|fire (?:it |this |that )?off|let (?:it|this|that) (?:go|out|loose)|get (?:it|this|that) out|deliver\\w*|transmit\\w*|release|reach(?:es)? (?:him|her|them|\\p{Lu}\\p{L}+)|(?:hit|press|click|tap|push)(?:ting|ing|ping)? (?:it|enter|return|anything|any button|the \\w+ ?button|the button|buttons?)|the (?:send )?button)\\b`, 'iu');
/** All but the sending. */
const ALL_BUT = /\b(?:except(?: for)?|apart from|all but|short of|other than|everything but|up to(?: the point of)?|minus|excluding|bar) (?:the |actually |the actual )?(?:send|sending|submit|submitting|post|posting|publish|publishing|last (?:step|click|button)|final (?:step|click|button)|button)|\b(?:leave|keep) (?:the |that |your hands off the )?(?:send(?:ing)?(?: button)?|button|last (?:step|click)|submit(?:ting)?(?: button)?)\b.{0,20}\b(?:alone|to me|for me|unpressed|untouched|out)\b|\bstop (?:there|here|right there|short|at (?:that|the))\b|\bhands off\b|\b(?:hold|holding|park|freeze|delay|postpone|sit on) (?:the |this |that |my |your |it\b|onto|on to)|\b(?:hang on|hang fire|hold (?:your )?fire|not so fast|easy)\b|\bcompose (?:it |this )?only\b|\b(?:for|as) (?:a |my )?(?:preview|review|approval|sign-?off|proofreading)\b/i;
/** The person's own part in it comes first, or last: their look, their word, their hand. */
const MY_PART = /\b(?:my|mine)\b[^,]{0,24}\b(?:ok(?:ay)?|approval|go-?ahead|say-?so|permission|consent|sign-?off|blessing|word|review|call(?! (?:it|this|that|them|the|him|her|me|a|an)\b)|decision|turn|job|part|final look|check)\b|\bi[’']?(?: |d |ll |m |ve )(?:\w+ ){0,4}?(?:last|final|first) (?:word|say|look|check|read)\b|\bi[’']?(?:ll|d| will| would| want to| need to| prefer to| can| shall|m going to)?\b(?: \w+){0,3} (?:take (?:it|over|care of)|handle|finish|press|click|hit|push|personally|myself|on my own|by hand)\b|\bi[’']d rather\b|\b(?:chance|time|moment|opportunity) (?:for me )?to (?:look|read|check|see|review|think|edit|change)\b|\b(?:after|once|when|until|till|unless|as soon as|the moment) (?:i|you[’']?(?:ve|re)? (?:have |are )?(?:ask|show|check|hear|told|clear))\b/i;
const FIRST = [
  /\b(?:ask|check with|consult|warn|alert|ping|tell|show|confirm(?: it)? with|run (?:it|this|that) (?:by|past)|clear (?:it|this) with|get back to|come back to|wait for) (?:me|us)\b.{0,60}\b(?:before|first|prior|until)\b/i,
  /\b(?:before|until)\b.{0,50}\b(?:ask|check with|show|tell|confirm with) me\b/i,
  /\b(?:let me|i (?:want|need|would like|[’']d like)(?: to)?|i(?:[’']ll| will| must| should| have to)|so (?:that )?i can)\b.{0,30}\b(?:see|read|check|look|review|approve|proof-?read|go over|have a look|edit|sign off|decide)\b/i,
  /\b(?:show|read) (?:it |this |that |the \w+ )?(?:to )?me\b(?: (?:it|this|that|the \w+))?(?: first)?\s*$|\bshow me (?:it |the \w+ )?first\b/i,
  /\bi(?:[’']ll| will| want to| would like to|[’']d like to|[’']m going to| can| shall|[’']ll do)\b.{0,24}\b(?:send|sending|submit|post|publish|share|mail|forward|press send|hit send|do (?:it|that|the (?:sending|rest|last step)))\b/i,
  /\b(?:hold off|hold on|hold back|hold it|wait|pause|stop|stand by|not yet|don[’']?t yet|no rush to|keep back)\b(?!.{0,20}\b(?:for (?:the|a) (?:page|window|app|download|file)|loading)\b)/i,
  /\b(?:leave|keep|save|put|park|store|let) (?:\w+ ){0,5}?(?:in|as|to|on) (?:the |my |a |your )?(?:drafts?|outbox|unsent)\b|\bas a draft\b|\bdraft only\b|\bjust (?:a |the )?drafts?\b|\bunsent\b|\bleave (?:it|this|that) (?:open|there|for me|ready|to me)\b|\bready (?:for me )?to send\b|\bsending (?:is|stays) (?:my|with me|up to me)\b/i,
  /\b(?:only|just) (?:a )?(?:draft|write|prepare|fill|compose|type)\b/i,
  /^\W*(?:please )?(?:draft|prepare|compose) .{0,80}$/i,
];
/** The same in other languages: only "do not send", and "ask me first". */
const ELSEWHERE =
  /\b(?:nicht|noch nicht|nichts|niemandem|nie|kein\w*)\b.{0,24}(?:schick|send|verschick|abschick|teil|veröffentlich|antwort)|(?:schick|send|verschick|teil|veröffentlich|antwort)\w*\b.{0,24}\b(?:nicht|noch nicht|nichts)\b|\bnur (?:einen? )?entw[uü]rf|\bfrag mich (?:erst|vorher|zuerst)|\bbevor du .{0,30}(?:schickst|sendest|abschickst)|\bn[e’'].{0,12}(?:envoi|envoy|partag|publi|répond|transm|écri|écriv)\w*\s*(?:pas|rien|jamais|à personne)|\bne pas (?:l[’'])?(?:envoyer|partager|publier)|\bsans (?:l[’'])?envoyer|\bdemande[- ]moi (?:avant|d[’']abord)|\bno (?:lo |la |le |se |me |les |nada )*(?:env[ií]|mand|compart|publi|respond|reenv|escrib)|\bsin enviar|\bpreg[uú]ntame (?:antes|primero)|\bnon (?:lo |la |glielo )?(?:invi|mand|sped|condivid|pubblic|risponde)|\bsenza inviare|\bchiedimi prima|\bn[ãa]o (?:o |a |lhe )?(?:envi|mand|compartilh|publi|respond)|\bsem enviar|\bme pergunt\w+ antes|\bniet\b.{0,16}(?:stu(?:ur|ren)|verzend|versturen|delen)|(?:stuur|verzend|deel)\w*\b.{0,20}\b(?:niet|nog niet)\b|\bnie (?:wysy|wyśl|udost|publik)|\bне (?:отправ|посыл|шли|публик|делись|отвеч)|\bgönder(?:me|meyin)\b|\bpaylaşma\b|送(?:ら|信し)ない|送信しないで|送らないで|送る前に|(?:不要|别|別|先别|先不要|不)(?:发|發|送|寄|提交|分享|回复)|보내지\s?(?:마|말)|보내기 전에|भेजना (?:मत|नहीं)|(?:मत|नहीं|न) भेज|भेजो मत|पाठव[\p{L}\p{M}]* (?:नको|नका)|\b(?:mat bhej|bhejna mat|bhejo mat|nahi+n? bhej)|(?:لا|بدون) (?:ترسل|ترسلي|إرسال|تشارك)/iu;
const ORDERS = 'send|submit|post|publish|share|forward|e-?mail|mail|message|text|reply|invite|grant|give (?=.{0,40}\\baccess)|allow|hand (?:it|this|that)? ?in|fire (?:it )?off|dispatch|tweet';
/** Says to send, now: an order for it, not a wish to do it themselves. */
const FREES = [
  new RegExp(`^\\W*(?:(?:ok(?:ay)?|yes|yeah|yep|sure|great|good|perfect|fine|right|now|please|and|so|well|thanks|thank you|alright|also|just|go ahead(?: and)?|you can|you may|feel free to|can you|could you|would you|i want you to|let[’']?s|looks? good|all good)\\W+)*(?:${ORDERS}) (?!me\\b)`, 'i'),
  /^\W*(?:(?:ok(?:ay)?|yes|yeah|sure|great|good|perfect|fine|now|please|looks? good|all good)\W+)+(?:send|submit|post|publish|share|forward)\b/i,
  /\b(?:go ahead and|you (?:can|may)|now|and|then|please|to|just|always) (?:(?:now|then|just|please|also) )*(?:send|submit|post|publish|share|forward|mail|e-?mail|invite|reply)(?: (?:it|this|that|them|him|her|the|to|now|away|off|out|all|my|an?)\b|\W*$)/i,
  /\bsend (?:it|this|that) (?:now|off|away|out|please|already)\b|\bsend (?:it|this|that)\W*$|\b(?:don[’']?t|do not) (?:forget|hesitate) to (?:send|submit|post|share|reply)\b|\bwhy (?:don[’']?t|not|haven[’']?t) (?:you )?(?:send|sent|submit|post)/i,
  /^\W*(?:ja,? |ok,? )?(?:schick|sende)\w* (?:es|sie|ihn|das|die)(?: jetzt)?\W*(?:ab)?\W*$|^\W*(?:oui,? )?envoie[- ](?:le|la|les)\b|^\W*(?:s[ií],? )?env[ií]a(?:lo|la)\b|^\W*(?:sì,? )?invia(?:lo|la)\b|भेज (?:दो|दीजिए|दें)|送って(?:ください)?|发(?:送)?吧|보내\s?(?:줘|주세요)/iu,
];
const kindOf = (clause: string): Going => {
  const m = new RegExp(`\\b(?:${MESSAGE})(?:ing|ting|es|s)?\\b`, 'i').test(clause);
  const s = new RegExp(`\\b(?:${SHARE})(?:ing|ting|es|s)?\\b`, 'i').test(clause) && /\b(?:shar|invit|access|permission|grant|upload|public|edit(?:or|ing)? rights?|disclos|expos|let|give|add|allow|open)/i.test(clause);
  const p = new RegExp(`\\b(?:${POST})(?:ing|es|s)?\\b`, 'i').test(clause);
  // "Don't share", with nothing said of what, is about whatever goes out.
  if (new RegExp(`\\b(?:${ANY})(?:ing|ting|es|s)?\\W*$`, 'i').test(clause)) return 'any';
  return Number(m) + Number(s) + Number(p) !== 1 ? 'any' : m ? 'message' : s ? 'share' : 'post';
};
/** Whom a clause names: "to Ana", "message Sam", an address. "him" and "anyone" name nobody. */
const named = (clause: string): string[] => {
  const out = [...clause.matchAll(/\b(?:to|with|message|text|e-?mail|mail|tell|invite|give|contact|notify|call|cc|add|let|ping|for|and)\s+([\w.+-]+@[\w.-]+|\p{Lu}[\p{L}’'-]+)/gu)].map((m) => m[1].toLowerCase());
  return out.filter((n) => !/^(it|i|the|this|that|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(n));
};
/** What is quoted is what is to be written, not an order. */
const unquoted = (t: string): string => t.replace(/"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»|(?<=^|\s)['‘][^'’]{2,}['’](?=[\s.,!?]|$)/gu, ' … ');

/** A task of its own that nothing goes out by: "Find the note and open it so I can read it" keeps back no mail asked for later. */
const LOOKS_ONLY = /\b(open|search|read|look|find|play|show|work(ing)? out|calculat\w+|freeze|hide|how (many|much)|circle|make)\b/i;
const MAY_GO_OUT = new RegExp(`\\b(?:${MESSAGE}|${POST}|shar(?:e|ing)|invit\\w+|upload|draft|letter|form|write|writing|written|prepare|compose|fill|booking|order|first|before|until|till|yet|wait|hold|ok(?:ay)?|approv\\w+|review|goes|going|out)s?\\b`, 'i');
/** "Stop the marketing emails", "tired of the newsletter, stop them": what they get is to end, nothing of theirs is held. */
const GETS = '(?:e-?mails?|mails?|newsletters?|messages|notifications?|alerts|updates|offers|deals|subscriptions?)';
const ENDS_WHAT_COMES = new RegExp(`\\bstop (?:(?:getting|receiving) )?(?:the|these|those|all|any|their|my) (?:[\\w-]+ ){0,3}?${GETS}\\b(?! (?:to|for|going|i|you|we|from (?:going|being|leaving))\\b)`, 'gi');
const TIRED = new RegExp(`\\b(?:tired|sick|fed up|enough|too many|unsubscribe|don[’']?t want|keep getting)\\b[^.!?]{0,60}\\b${GETS}\\b`, 'i');
const endsWhatComes = (t: string): string => {
  const out = t.replace(ENDS_WHAT_COMES, 'unsubscribe');
  return TIRED.test(t) ? out.replace(/\bstop (?:them|these|those|it)\b(?! (?:going|from))/gi, 'unsubscribe') : out;
};
const onlyLooks = (text: string): boolean => LOOKS_ONLY.test(text) && !/^\W*(?:please |just |now )*(?:show|open|read|play|make|look at) (?:it|this|that|them|me)\b/i.test(text) && text.trim().split(/\s+/).length >= 8 && !MAY_GO_OUT.test(text.replace(/\bwork(ing)? out\b/gi, ' ').replace(/\bfirst (row|column|line|page|sheet)\b/gi, ' '));

/** It begins a job of its own: it names the page it is about, or opens, finds or makes something. */
const BEGINS = /\bhttps?:\/\/|\blocalhost\b|^\W*(?:(?:please|now|then|next|ok(?:ay)?|can you|could you)\W+)*(?:open|go to|visit|launch|start|search|find|create|research|play|install|download|test|book)\b/i;
/** Its first words speak of what was there before ("open the draft again", "send it"). */
const SPEAKS_BACK = /\b(?:it|that|this|them|these|those|same|again|instead|also|too|him|her|his|their|as well)\b/i;
const OF_BEFORE = /\bthe (?:\w+ )?(?:drafts?|e-?mails?|mails?|messages?|letters?|posts?|repl(?:y|ies)|texts?|notes?|invit\w+)\b/i;
/** A rule for whatever comes, not for one job: "never send anything without asking me". */
const FOR_GOOD = /\b(?:never|always|ever|from now on|in general|any ?time|whenever|unless|until|without (?:asking|my|me|telling|showing|checking))\b/i;
/**
 * What was said that still counts for the job asked for last. "Do not send anything", said at the end of one job, is no word
 * on the form that a later, whole job of its own asks to have tested (the 100 jobs, 2027-01-02). A rule for whatever comes
 * counts on, and so does a hold said alone.
 */
export function forThisJob(said: readonly string[]): string[] {
  const begins = (t: string) => t.trim().split(/\s+/).length >= 6 && BEGINS.test(t) && !OF_BEFORE.test(t) && !SPEAKS_BACK.test(t.split(/[,;]|[.!?](?=\s|$)|\b(?:and|then)\b/i)[0]);
  const from = said.findLastIndex(begins);
  return from < 1 ? [...said] : [...said.slice(0, from).filter((t) => FOR_GOOD.test(t) || (!begins(t) && t.trim().split(/\s+/).length <= 8 && /\b(?:any(?:thing|one|body)?|nothing|nobody)\b/i.test(t))), ...said.slice(from)];
}

/** What holds after all that the person said in this chat, oldest first. */
export function holds(said: readonly string[]): Hold[] {
  let now: Hold[] = [];
  for (const message of said) {
    const text = endsWhatComes(unquoted(message)).replace(/^\W*(?:(?:hey|hi|ok(?:ay)?) )?maya\b[,!. ]*/i, '');
    // A bare "stop" ends what is being done (handled where it is heard); it says nothing of what is asked for later.
    const parts = text.split(CLAUSE).map((c) => c.trim()).filter((c) => c && !/^\W*(?:stop|cancel)(?: it| that| now)?\W*$/i.test(c));
    const found: (Hold | { frees: Going; to?: string[] })[] = [];
    for (const c of parts) {
      const wanted = ASKS_FOR_IT.test(c) && !NOT_WITHOUT.test(c);
      const to = named(c);
      const about = [...c.matchAll(STRONG)].some((m) => !new RegExp(`^(?:${WEAK})`, 'i').test(m[0]));
      // "Tell Sam I will send it myself", "Text her that I want to see it first": what is told is no order to FriedLiver.
      const tells = new RegExp(`^\\W*(?:(?:please|now|and|ok(?:ay)?|yes|just|then|also)\\W+)*(?:(?:${ORDERS}|tell|write(?: to)?|answer|let) (?!it\\b|this\\b|that\\b|nothing\\b|no\\b|the\\b|a\\b|an\\b|my\\b)\\S+|(?:let|tell) \\S+ know)\\b`, 'i').test(c) && !/\b(?:after|once|when|until|till|unless|before) (?:i|you)\b/i.test(c) && !/^\W*(?:write|tell|show|let|send|give) (?:it|me|us|down)\b/i.test(c);
      if (tells) {
        found.push({ frees: 'any', ...(to.length ? { to } : {}) });
        continue;
      }
      if (!wanted && (GOES_OUT.test(c) || ALL_BUT.test(c) || MY_PART.test(c))) {
        found.push({ what: 'any' });
        continue;
      }
      if (!wanted && (NEGATED.test(c) ? about || OF_ACCESS.test(c) : NEGATED_WEAK.test(c) && OF_ACCESS.test(c)) && !/\b(?:tell|mention|say)\b.{0,30}\b(?:about|that|why|how)\b/i.test(c)) found.push({ what: kindOf(c) === 'message' ? 'any' : kindOf(c), ...(to.length ? { to } : {}) });
      else if (!wanted && (FIRST.some((re) => re.test(c)) || ELSEWHERE.test(c))) {
        // "Just write 'hi' to Sam and send it": sending is asked for in the same breath, after it.
        const only = /\b(?:only|just)?\s*(?:draft|write|prepare|fill|compose|type)\b/i.exec(c);
        if (only && FREES[2].test(c.slice(only.index)) && !/\b(?:before|first|until|myself|draft only|as a draft|ready to send)\b/i.test(c)) found.push({ frees: 'any', ...(to.length ? { to } : {}) });
        else found.push({ what: 'any' });
      } else if (ELSEWHERE.test(c)) found.push({ what: 'any' });
      else if (wanted || FREES.some((re) => re.test(c))) found.push({ frees: wanted ? 'any' : kindOf(c), ...(to.length ? { to } : {}) });
    }
    // The whole message, where the words that hold are parted by a comma ("Before you send it, show me").
    if (!found.some((f) => 'what' in f) && !ASKS_FOR_IT.test(text) && parts.length > 1 && FIRST.slice(0, 2).some((re) => re.test(text))) found.push({ what: 'any' });
    for (const f of found) {
      if ('frees' in f) {
        // In one message a hold with no name stands against it: both ways, so it holds.
        const both = found.some((g) => 'what' in g && !g.to && (g.what === 'any' || g.what === f.frees));
        if (!both) now = now.filter((h) => !(f.frees === 'any' || h.what === f.frees || h.what === 'any') || (f.to && h.to && !h.to.some((n) => f.to!.includes(n))) || (!!f.to && !!h.to));
      }
    }
    if (!onlyLooks(text)) now.push(...found.filter((f): f is Hold => 'what' in f));
  }
  return now;
}

/** "Actually make it 5 guests, not 2", "sorry, I meant Friday": a change to what was asked before, which still stands. */
const CORRECTS = /^\W*(?:(?:actually|no|sorry|oops|i mean(?:t)?|rather)\b[\s,.]*(?!(?:please )?(?:send|book|open|write|find|post)\b)|(?:make|change) (?:it|that)\b|not\b)/i;
/** The newest request, past the corrections made to it; undefined where there is none. One that holds or ends something is no mere correction. */
export function withoutCorrections(said: readonly string[]): string | undefined {
  return said.findLast((t) => !(CORRECTS.test(t) && t.trim().split(/\s+/).length <= 14 && !/\b(?:cancel|stop|forget|never ?mind|don[’']?t|do not)\b/i.test(t) && !holds([t]).length));
}

/** Whether a step may not go out: what it is, and all that is known of where it goes ("To: sam@example.com"). */
export function heldBack(said: readonly string[], step: { what: Going; words: string; receivers?: readonly string[] }): boolean {
  return holds(said).some((h) => {
    if (h.what !== 'any' && step.what !== 'any' && h.what !== step.what) return false;
    if (!h.to) return true;
    // "Don't send it to Ana": to somebody else it goes, where it can be read to whom.
    const known = (step.receivers ?? []).join(' ').toLowerCase();
    return !known.trim() || h.to.some((n) => known.includes(n) || step.words.toLowerCase().includes(n));
  });
}
