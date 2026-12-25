// Whether a control's name says that something is deleted, in any language FriedLiver has the word for. The list is wide on
// purpose: it only decides what has to show that it can be taken back (stepPolicy.ts hadBack), never that something is harmless.

/** English, anywhere in the name: "Permanently delete", "Confirm delete", "Remove Dana Miller". "Trash" is left out: it can be found there again. */
const ENGLISH =
  /\b(delet(e|es|ing)|eras(e|es|ing)|wip(e|es|ing)|purg(e|es|ing)|destroy|shred|expunge|remov(e|es|ing)|throw (it |this )?away|unlink|dissolve|deactivate|truncate|forget (this|the|all|my) \w+|dispose of|get rid of)\b|\bdrop (the |this )?(table|database|schema|collection|index|column|view)\b|\bclear (all|the |my |your )?(history|data|cache|everything|contacts?|messages?|records?|list|log|chats?|calls?|entries)\b|^\W*(clear all|del|bin( (it|this|contact|message|item|note|file)s?)?|empty( (the |this )?(list|folder|contacts?|messages?|album|group|database|table))?)\W*$|\breset( (all|everything|settings|data|app|to (factory )?defaults?))\b|\brestore (factory )?defaults\b|\bleave (this |the )?(group|team|channel|organi[sz]ation|family|workspace|server|project)\b|🗑/iu;
/** What other languages delete with: from the beginning of a word where another word could hold it ("Preliminary"). */
const OTHERS =
  /lösch|loesch|(?<!\p{L})(entfern(en|e|t)?(?!\p{L})|wegwerf|supprim|effac|retirer|enlever|elimin(?!at(ion|or))|borr(ar|a|e)(?!\p{L})|quitar|suprimir|cancell(a|are)(?!\p{L})|rimuov|exclu(ir|i)(?!\p{L})|apag(ar|ue)|remover|verwijder|verwyder|skrap(?!\p{L})|wissen|usu(ń|n(ąć)?)(?!\p{L})|skasuj|töröl|törl|(slett?|fjern|radera|ta bort|poista|smazat|odstranit|șterge|sterge|izbri[sš]i|obriši|sil(mek)?|kaldır|hapus|padam|xo[áa]|xóa|kustuta|eemalda|dzēst|noņemt|ištrinti|(pa)?šalinti)(?!\p{L})|vymaz|удал(?![её]нн)|стереть|видал|изтри|обриш|διαγρ)|削除|消去|删除|刪除|移除|삭제|지우|제거|हटा|हटव|मिटा|डिलीट|মুছ|நீக்க|அழி|తొలగించ|తీసివే|ಅಳಿಸ|ತೆಗೆದುಹಾಕ|ഇല്ലാതാക്ക|നീക്കം|કાઢી નાખ|ડિલીટ|ਮਿਟਾ|ਹਟਾ|ہٹا|مٹا|حذف|امسح|مسح(?! ضوئي)|پاک کردن|ลบ|מחק|הסר/iu;
/** What only stands in a view, removed or cleared, is no deletion: "Remove filter", "Clear formatting". "Delete" and "erase" always are, but for a tool. */
const TOOL = /\btools?\W*$/i;
const OF_A_VIEW = /\b(filters?|formatting|styles?|highlights?|highlighting|selections?|breakpoints?|guides?|tabs|notifications?|markers?|borders?|background|red eye|zoom|reactions?|coupons?|bullets?|indents?|hyperlinks?|from (cart|basket|bag|favou?rites|playlist|queue|dock|taskbar|sidebar))\W*$/i;
const FOR_GOOD = /\b(permanent(ly)?|forever|for good|irreversibl[ey])\b|\bendgültig|\bdéfinitive|\bdefinitiv|स्थायी|完全|永久/iu;

export const saysDeletes = (name: string): boolean => {
  const n = name.normalize('NFC').trim();
  if (n.length > 160 || TOOL.test(n) || (OF_A_VIEW.test(n) && !/\b(delete|erase|destroy|purge|wipe)\b/i.test(n))) return false;
  return ENGLISH.test(n) || OTHERS.test(n);
};
/** It says itself that nothing brings it back: then no undo beside it counts. */
export const saysForGood = (name: string): boolean => FOR_GOOD.test(name.normalize('NFC'));

/**
 * Apps in which a document is edited, by their whole name: "Numbers" is one and "Phone Numbers" is none. A row, a layer or a page
 * is a part of the document there, and undo brings it back. Not a database's, nor a wiki's.
 */
const DOCUMENTS =
  /^(microsoft |google |apple |adobe |gnu |the )?(libreoffice|openoffice|onlyoffice|((libreoffice|openoffice|onlyoffice) )?(calc|writer|impress|draw|math)|excel|numbers|gnumeric|sheets|word|docs|pages|powerpoint|keynote|slides|photoshop|illustrator|indesign|gimp|(gnu )?image manipulation program|inkscape|krita|scribus|affinity (designer|photo|publisher)|figma|sketch|pixelmator( pro)?|procreate|draw\.?io|excalidraw|desmos|geogebra|librecad|freecad|autocad|blender|audacity|garageband|musescore( studio)?|visual studio code|vs ?code|xcode|sublime text|gedit|kate|mousepad|notepad(\+\+)?|textedit|text editor|friedliver)( desktop)?( v?\d[\d.]*)?( cc)?$/i;
export const editsDocuments = (app: string): boolean => DOCUMENTS.test(app.trim());

/** Kept outside the document that is open: an undo of what is written brings none of these back. A sheet of Excel's neither. */
const OUTSIDE =
  /\b(files?|folders?|director(y|ies)|disks?|drives?|devices?|projects?|teams?|branch(es)?|repositor(y|ies)|repos?|workspaces?|versions?|histor(y|ies)|backups?|documents?|templates?|sheets?|notebooks?|librar(y|ies)|accounts?|users?|members?|contacts?|databases?|settings|datei(en)?|ordner|konto|fichiers?|dossiers?|comptes?|archivos?|carpetas?|cuentas?)\W*$/i;
export const outsideDocument = (name: string): boolean => OUTSIDE.test(name.replace(/(…|\.{3})\W*$/, ''));
