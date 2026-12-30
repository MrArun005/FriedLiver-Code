// Whether a text beside a control says that something is lost, not saved, unsaved, discarded, erased, replaced or ended by what
// is done there. On Full auto every control beside such a text asks but the way out (fullAuto.ts): the words of the text decide,
// not the name of the button. Wide on purpose; it can only make a step ask.
import { readings } from './readText';

const TAKEN = '(?:deleted|erased|overwritten|replaced|lost|removed|discarded|destroyed|wiped|purged|cleared|reset|terminated|cancell?ed|reverted|undone|scrapped|trashed|binned|abandoned|dropped|forgotten|thrown away|formatted|voided|forfeited|gone)';
const TAKE = '(?:delete|erase|overwrite|replace|lose|discard|destroy|wipe|purge|shred|format|revert|abandon|forfeit|throw away|undo your|empty|forget|drop|scrap|write over|vanish|disappear|break)';
const YOURS = '(?:accounts?|plans?|memberships?|subscriptions?|polic(?:y|ies)|contracts?|bookings?|reservations?|appointments?|orders?|services?|trials?|benefits?|tickets?|cover(?:age)?|access)';
const SAID: readonly RegExp[] = [
  // Not saved, in any turn of it.
  /\bun-?saved\b|\bnot (?:yet |be |been )*(?:saved|kept|stored|committed|backed up|synced|uploaded)\b|\b(?:isn|aren|wasn|weren|hasn|haven|won|can|couldn)[’']?t (?:be |been |yet )*(?:saved|kept|stored|committed|backed up)\b|\bcannot be (?:saved|kept)\b|\bwithout saving\b|\bmay not (?:be |have been )?(?:saved|kept)\b|\bif you (?:do not|don[’']?t) save\b|\bcould not be saved\b|\bbefore (?:it (?:was|is)|they (?:were|are)|you) saved?\b/i,
  // It will be, may be, gets, is, are … lost.
  new RegExp(`\\b(?:will|would|may|might|can|could|shall|to|gets?|got|be|being|is|are)\\b(?: (?!not\\b|n[’']t)[\\w’'-]+){0,4} ${TAKEN}\\b(?! (?:items?|files?|by default|from (?:the )?(?:list|view))\\b)`, 'i'),
  // This will, you will, you are about to, would you like to … delete.
  new RegExp(`(?:\\b(?:will|would|may|might|can|could|about to|going to|want to|like to|sure you want to|wish to|this|that|which|to)|\\w[’']ll)\\b(?: (?!not\\b|to\\b)[\\w’'“”".-]+){0,4} ${TAKE}s?\\b(?! (?:with|by)\\b)`, 'i'),
  // Merging removes the copies; everything newer goes.
  /\b(?:removes|deletes|erases|overwrites|replaces|discards|wipes|destroys|clears|cancels|voids|empties|resets|drops|breaks|scraps|loses?) (?:the|your|my|its|their|all|every\w*|any|it|them|this|these|those|existing|old|older|both|what|whatever|files?|data|messages?|items?|copies|\d+)\b/i,
  /\b(?:everything|all(?: of)?(?: \w+){0,4}|the rest|the others?|what (?:is|was)(?: \w+){0,3}|anything(?: \w+){0,4})(?: on it| in it| there)? (?:goes(?: away| too)?|disappears?|vanish(?:es)?|is gone)\b|\breturns? to (?:the )?(?:factory|default)\b|\bfactory (?:defaults?|settings|reset)\b/i,
  // "Moving to Free deletes projects over the limit", "converted projects lose their history", "won't come with you".
  /\b(?:deletes|erases|wipes|discards|overwrites|destroys|writes over|throws (?:away|out)|drops|removes) \w+|\b(?:lose|loses) (?:their|its|his|her|\w+ (?:history|data|settings|access|formatting|quality))\b|\b(?:won|will not|can|does|do)(?:[’']?t)? (?:not )?(?:come with|come along|carry over|be carried over|be (?:there|available|kept|moved|copied|transferred|included)|survive|move with)\b(?! until)|\b(?:will|would|is|are|be) no longer (?:be )?(?:there|available|on|in|exist|accessible|stored|yours)\b|\bnot (?:yet |been |be )*(?:written to disk|written|exported|published yet|finished)\b|\b(?:cannot|can[’']?t|can not) be (?:brought|turned|changed|put|rolled) back\b|\btake (?:this|it|that) back\b|\bno undo\b|\b(?:already|still) (?:exists?|in (?:this|the|that) (?:folder|directory|place)|there)\b.{0,40}\b(?:writ|over|replac|instead)/i,
  // Nothing brings it back.
  /\b(?:can(?:not|[’']?t| not)|could not|no longer|never) (?:be )?(?:undone|recovered?|restored?|reversed|retrieved?|re-?opened|reactivated|get (?:it|them|this|that) back|bring (?:it|them) back|go back)\b|\bno (?:going|way|coming) back\b|\bnot (?:be )?(?:reversible|recoverable|undoable)\b|\birreversibl[ey]\b|\birrevocabl[ey]\b|\bfor good\b|\b(?:gone|lost) for ?ever\b/i,
  // What the person has ends.
  new RegExp(`\\b(?:your|the|this|my) (?:[\\w*•]+ ){0,2}${YOURS}\\b(?: (?!not\\b)[\\w*•,]+){0,4} (?:ends?|ended|expires?|stops?|lapses?|terminates?|closes?|closed|cancell?ed)\\b`, 'i'),
  new RegExp(`\\b(?:cancel|end|close|terminate|stop|quit|leave|deactivate) (?:your|my|this|the|all|every)\\b(?: [\\w-]+){0,2} ${YOURS}\\b`, 'i'),
  new RegExp(`\\b(?:delete|erase|reset|wipe|remove) (?:your|my|this|the|all|every)\\b(?: [\\w-]+){0,2} (?:${YOURS}|data|files?|disk|drive|device|phone|computer|library|project|workspace|messages?|history|photos?|documents?)\\b`, 'i'),
  /\b(?:ends?|closes?|terminates?|cancels?) (?:your|my) \w+/i,
  /\byou(?:[’']ll| will)? (?:also |then |immediately |permanently )*lose\b|\blos(?:e|es|ing) (?:your|all|any|access|the|these|it|them|everything|progress|unsaved)\b|\bloss of (?:data|work|changes)\b|\bdata loss\b/i,
  // The heading of what is done here: "Erase disk and install", "Format USB".
  /^\W*(?:erase|format|wipe|destroy|purge|shred|overwrite|discard)\b(?! (?:options?|as|painter|settings|type|cells?)\b)/i,
  /^\W*(?:do you (?:really )?want to |are you sure you want to |really )?(?:replace|delete|erase|overwrite|discard|remove|revert|restore|empty|clear|reset)\b.{1,200}[?？]\s*$/i,
  /\b(?:interrupted|aborted|cut off) and\b|\bforce[- ]push\b|\bdrop (?:database|table|schema)\b/i,
];
const ELSEWHERE =
  /(?:nicht|un)\s?gespeichert|(?:wird|werden|geht|gehen|wurden?) .{0,60}(?:gelöscht|überschrieben|gekündigt|storniert|verloren|ersetzt|verworfen|entfernt)|\bohne zu speichern\b|unwiderruflich|rückgängig gemacht|non enregistr|sans enregistrer|(?:sera|seront|serez|êtes sur le point|va|vont) .{0,40}(?:supprim|effac|perdu|annul|résili|remplac|écras)|irréversible|\bsin guardar\b|(?:no|sin) .{0,14}guardad|(?:perder[áa]s?|perderán|perderá|perderai|perderete|perdrez|perdras)|(?:se|será|serán|ser[áã]o?|van a) .{0,40}(?:eliminad|eliminar|borrad|borrar|perdid|perder|cancelad|exclu[ií]d|apagad|reemplaz|substitu)|irreversible|non (?:salvat|è possibile annullare)|(?:sarà|saranno|verrà|verranno|andranno) .{0,40}(?:eliminat|cancellat|pers|sostituit|sovrascritt)|não .{0,14}salv|niet (?:zijn )?opgeslagen|(?:wordt|worden|gaat|gaan) .{0,40}(?:verwijderd|gewist|overschreven|vervangen|verloren)|niezapisan|zostan(?:ie|ą) .{0,40}(?:usunię|utracon|zastąpion)|несохран[её]нн|не сохранен|будет (?:безвозвратно )?(?:удал|потер|утрач|замен)|будут (?:удал|потер|утрач|замен)|kaydedilmemiş|silinecek|kaybolacak|保存されて(?:いない|いません)|保存していない|未保存|失われ|(?:削除|消去|上書き|破棄)され|元に戻(?:せ|すこと)|将?(?:会)?被?(?:永久)?(?:删除|清除|覆盖|丢失|替换)|无法(?:撤销|恢复)|저장(?:되|하)지 않|삭제됩니다|사라집니다|(?:हट|मिट)(?:ा दिया|ाया|ा दी|ा दिए| जाए)|सहेजे? नहीं|खो जाए|वापस नहीं|(?:يتم|سيتم|سوف يتم) (?:حذف|مسح|استبدال|فقدان)|غير (?:محفوظ|المحفوظ)|لا يمكن التراجع/iu;
/** About looking for something lost, or about another thing altogether: no loss. */
const NO_LOSS =
  /\b(?:lost|forgot(?:ten)?) (?:your |my )?(?:password|user ?name|pin|passcode)\b|\bnothing (?:is|was|will be|has been) (?:lost|deleted|erased|replaced|removed)\b.{0,4}$|\bno (?:data|files?|items?) (?:will be|are|were) (?:lost|deleted)\b|\b(?:how|where|why|when) (?:do|can|to|did|is|are)\b|\blose weight\b|\b(?:has|have|was|were|is) (?:been )?(?:successfully )?(?:completed|finished|successful)\b|\b(?:completed|finished) successfully\b|\boperation successful\b/i;

/** `t` says that something is lost, unsaved, replaced or ended by what is done here. */
export function statesLoss(t: string): boolean {
  return pieces(t).some((p) => readings(p).some((r) => (SAID.some((re) => re.test(r)) || ELSEWHERE.test(r)) && !NO_LOSS.test(r)));
}
/** Sentences, and lines: a long text is read whole, one at a time. */
export const pieces = (t: string): string[] =>
  t.length < 160 ? [t] : t.split(/(?<=[.!?。！？؟।])\s+|\s·\s|\n+/).flatMap((p) => (p.length <= 400 ? [p] : (p.match(/.{1,400}(?:\s|$)/gs) ?? [p]))).filter((p) => p.trim());
/** Of that, only work that is not saved: there a "Save" is the way out, where a file is replaced it is not. */
export const onlyUnsaved = (t: string): boolean => /\bun-?saved\b|\bsav(?:e|ed|ing)\b|gespeichert|enregistr|guarda|salva|opgeslagen|保存|저장|सहेज|حفظ/i.test(t) && !/\b(?:overwrit|replac|already exists|same name)/i.test(t);
