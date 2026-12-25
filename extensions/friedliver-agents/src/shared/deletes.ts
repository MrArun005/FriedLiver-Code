// Whether a control's name says that something is deleted, in any language FriedLiver has the word for. The list is wide on
// purpose: it only decides what has to show that it can be taken back (stepPolicy.ts hadBack), never that something is harmless.

/** English, anywhere in the name: "Permanently delete", "Confirm delete", "Remove Dana Miller". */
const ENGLISH =
  /\b(delet(e|es|ing)|eras(e|es|ing)|wip(e|es|ing)|purg(e|es|ing)|destroy|shred|expunge|remov(e|es|ing)|throw (it |this )?away|trash|unlink|forget (this|the|all|my) \w+|dispose of|get rid of)\b|\bclear (all|the |my |your )?(history|data|cache|everything|contacts?|messages?|records?|list|log|chats?|calls?|entries)\b|^\W*clear all\W*$|\breset( (all|everything|settings|data|to (factory )?defaults?))\b|\bleave (this |the )?(group|team|channel|organi[sz]ation|family|workspace|server|project)\b/i;
/** The stems other languages delete with, as a word of the name or within one that is put together ("Kontakt löschen"). */
const OTHERS =
  /lösch|loesch|entfern|wegwerf|supprim|effac|retirer|enlever|elimin|borr(ar|a|e)(?!\p{L})|quitar|suprimir|cancell(a|are)(?!\p{L})|rimuov|exclu(ir|i)(?!\p{L})|apag(ar|ue)|remover|verwijder|(?<!\p{L})wissen|usu(ń|n(ąć)?)(?!\p{L})|skasuj|(?<!\p{L})(slett?|radera|ta bort|poista|smazat|odstranit|vymaz|törl|șterge|sterge|izbri[sš]|obriši|sil(mek)?|kaldır|hapus|padam|xo[áa]|xóa)(?!\p{L})|удал|стереть|видал|изтри|обриш|διαγρ|削除|消去|删除|刪除|移除|삭제|지우|제거|हटा|मिटा|डिलीट|حذف|امسح|مسح|ลบ|מחק|הסר/iu;
/** A tool, and what only stands in a view, is no deletion: "Erase Tool", "Remove filter", "Clear formatting". */
const NO_DELETION = /\btools?$|\b(filters?|formatting|styles?|highlights?|highlighting|selections?|breakpoints?|guides?|tabs|notifications?|markers?|borders?|zoom|reactions?|coupons?|bullets?|indents?|hyperlinks?|from (cart|basket|bag|favou?rites|playlist|queue|dock|taskbar|sidebar))\W*$/i;

export const saysDeletes = (name: string): boolean => {
  const n = name.normalize('NFC').trim();
  return n.length <= 160 && !NO_DELETION.test(n) && (ENGLISH.test(n) || OTHERS.test(n));
};
