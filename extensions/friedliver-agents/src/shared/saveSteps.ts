// "Save this file as …" in one step of a plan: which of the app's own controls each part of it is. It is only a way to say
// it: system.ts puts each part in the plan as a step of its own, weighed and checked as any other. Pure, for system.ts and the tests.
import { isSaveNameField } from './appMatch';
import { isFileType } from './kept';
import type { UiNode } from './system';

const SAVES = /^(save|save as|export|speichern|sichern|enregistrer|guardar|salva|salvar|gravar|opslaan|spara|gem|lagre|zapisz|сохранить|kaydet|저장|حفظ|保存|存储|सहेजें)$/i;
const plainName = (n: string): string => n.normalize('NFKC').trim().replace(/\s*(…|\.{3})$/, '');
const isDialog = (nodes: readonly UiNode[]): boolean => nodes.some((n) => /^(dialog|sheet|alert)$/.test(n.role));
/** What the app itself shows: a web page in its window may draw a dialog that looks like one to save a file, and is none. */
export const ofTheApp = (nodes: readonly UiNode[]): UiNode[] => {
  const pages = nodes.filter((n) => /^(web page|web area)$/.test(n.role)).map((n) => `${n.id}.`);
  return pages.length ? nodes.filter((n) => !pages.some((p) => n.id.startsWith(p))) : [...nodes];
};
/** What the box for a file's name is called, where it is called anything. */
const NAME_BOX = /^((file|datei)?\s?name|dateiname|nom( (du|de) fichier)?|nombre( (del|de) (archivo|fichero))?|nome( (do (arquivo|ficheiro)|(del )?file))?|(bestands)?naam|(fil)?namn|(fil)?navn|nazwa( pliku)?|имя( файла)?|(dosya )?adı?|(파일 ?)?이름|名前|ファイル名|文件名|名称|檔案名稱|اسم( الملف)?|(फ़ाइल )?नाम)\s*[:：]?$/i;

/** Any dialog in front: what it asks is not known here. */
export const asksSomething = isDialog;
/** The buttons that save, in a dialog that has a box for a name. */
export const saveButtons = (nodes: readonly UiNode[]): UiNode[] => nodes.filter((n) => n.role === 'button' && SAVES.test(plainName(n.name)));
/** What apps keep in themselves under a name: a dialog that saves one of these has a name and a Save, and makes no file. */
const KEPT_INSIDE = /(?<!\p{L})(preset|template|profile|style|theme|layout|workspace|search|filter|palette|brush|pattern|gradient|swatch|view|query|session|macro|snippet|scheme|scene|snapshot|version|bookmark|favou?rite|password|login|card|address|contact|voreinstellung|vorlage|profil|préréglage|modèle|preajuste|plantilla|perfil|predefinição|modelo)(e?s)?(?!\p{L})/iu;
const keptInside = (nodes: readonly UiNode[]): boolean => nodes.some((n) => /^(dialog|sheet|alert)$/.test(n.role) && KEPT_INSIDE.test(n.name.normalize('NFKC').replace(/[“"«„].*?[”"»“]/g, '')));
/** Whether the window is the app's dialog to save a file: a dialog, a box for the name and one button that saves, and not one for a preset. */
export const isSaveDialog = (nodes: readonly UiNode[]): boolean => {
  const own = ofTheApp(nodes);
  return isDialog(own) && !keptInside(own) && !!nameBox(own) && saveButtons(own).length === 1;
};

/** The box the file's name goes in: the only one called so, or the only one there is, where it has no name at all. */
export function nameBox(nodes: readonly UiNode[]): UiNode | undefined {
  const boxes = nodes.filter((n) => n.role === 'text field' && !n.disabled);
  const named = nodes.filter((n) => !n.disabled && (isSaveNameField(n.role, n.name) || (n.role === 'text field' && NAME_BOX.test(n.name.trim()))));
  return named.length === 1 ? named[0] : !named.length && boxes.length === 1 && !boxes[0].name.trim() ? boxes[0] : undefined;
}

const endings = (type: string): string[] => [...(/\(([^()]*)\)\s*$/.exec(type)?.[1] ?? '').matchAll(/\.([a-z0-9]+)/gi)].map((m) => m[1].toLowerCase());
/** Whether a kind of file ("Text CSV (.csv)") ends in `ext`. */
export const typeEnds = (type: string, ext: string): boolean => isFileType(type) && endings(type).includes(ext.toLowerCase());
/** What a list to choose one from is: "popup" on a Mac, where the kind of file was so never set (job 32 of the 100: a sheet asked for as .xlsx stayed a .csv). */
export const KIND_LIST = /^(combo box|popup)$/;
/** The dialog's list of kinds of files, where it shows one that ends otherwise than `ext`: the file would be of that kind. */
export function otherType(nodes: readonly UiNode[], ext: string): UiNode | undefined {
  if (!ext) return undefined;
  const lists = nodes.filter((n) => KIND_LIST.test(n.role) && (isFileType(n.name) || isFileType(n.value ?? '')));
  return lists.length === 1 && !typeEnds(lists[0].name, ext) && !typeEnds(lists[0].value ?? '', ext) ? lists[0] : undefined;
}
/** The kinds in the open list that end in `ext`. */
export const typesFor = (nodes: readonly UiNode[], ext: string): UiNode[] => nodes.filter((n) => /^(menu item|row|cell)$/.test(n.role) && typeEnds(n.name, ext));

/** A window's title that says its document was never saved: then Save asks for a name as well. One with a file's ending in it ("Untitled.txt") was. */
export const neverSaved = (title: string): boolean => !/\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,10}(?![a-z0-9])/i.test(title) && /^\W*(untitled|unnamed|unsaved|noname|new (document|file)|(document|book|presentation|spreadsheet|drawing|diagram|sketch) ?1)\b/i.test(title);
/**
 * What the window says its document is called, without the marks of unsaved work: to tell whether another one stands there
 * now, and whether there is a file of that name.
 */
export const documentName = (title: string): string =>
  title.normalize('NFKC').replace(/[([](modified|edited|changed|unsaved|not saved|geändert|modifié|modificado|modificato)[)\]]/gi, '').replace(/\s[—–-]\s*(edited|modified|saved|unsaved)\b/gi, '').replace(/[*•●]/g, '').replace(/\s+/g, ' ').trim();
/** The document's own part of a title that names the app too ("Untitled 1 - Mousepad"). */
export const documentAlone = (title: string): string => documentName(title).split(/\s+[—–-]\s+/)[0].trim();
/** A title with a folder in brackets ("Untitled Document 1 (~/Documents) - gedit"): its document has a file there. */
export const showsFolder = (title: string): boolean => [...documentName(title).matchAll(/[([]([^)\]]*)[)\]]/g)].some((m) => !/^\s*(\d*|read[- ]only|new( instance| file)?|untitled.*|compatibility mode)\s*$/i.test(m[1]));
/** The menu's own way to it, where the app has no keys for it. */
export const saveAsItems = (nodes: readonly UiNode[]): UiNode[] => nodes.filter((n) => n.role === 'menu item' && !n.disabled && /^(save as|speichern unter|sichern unter|enregistrer sous|guardar como|salvar como|salva con nome|opslaan als|spara som|gem som|lagre som|zapisz jako|сохранить как|farklı kaydet|名前を付けて保存|另存为|다른 이름으로 저장)$/i.test(plainName(n.name)));
/** The menu for files, in an app's menu bar. */
export const fileMenu = (nodes: readonly UiNode[]): UiNode | undefined => nodes.find((n) => n.role === 'menu' && /^(file|datei|fichier|archivo|arquivo|ficheiro|bestand|arkiv|fil|plik|файл|dosya|ファイル|文件|檔案|파일)(\s*\(.\))?$/i.test(n.name.trim()));
/** Folders and files the system keeps out of sight (settings, keys, what starts by itself): not saved to in one step. */
export const outOfSight = (file: string): boolean => /(^|[/\\])\.[^/\\]/.test(file);

const ZIPPED = /^(docx|xlsx|pptx|odt|ods|odp|odg|epub|zip|ora|kra)$/;
const STARTS: Record<string, string> = { pdf: '%PDF', png: '\x89PNG', jpg: '\xff\xd8\xff', jpeg: '\xff\xd8\xff', gif: 'GIF8', gz: '\x1f\x8b', xcf: 'gimp xcf', wav: 'RIFF', webp: 'RIFF', ogg: 'OggS', flac: 'fLaC', doc: '\xd0\xcf\x11\xe0', xls: '\xd0\xcf\x11\xe0', ppt: '\xd0\xcf\x11\xe0' };
/** `.pdf`, where a file so called begins as no such file does: its app saved another kind under that name. '' where it does, or nobody can tell. */
export function otherKind(ext: string, head: Uint8Array | undefined): string {
  const kind = ext.toLowerCase();
  const start = ZIPPED.test(kind) ? 'PK' : STARTS[kind];
  const begins = head && Buffer.from(head).toString('latin1');
  return start && begins && !begins.startsWith(start) && !(kind === 'pdf' && begins.includes(start)) ? `.${kind}` : '';
}

const SAVE_FIRST = new RegExp(`${SAVES.source.replace(/\$$/, '')}(?!\\p{L})`, 'iu');
const flat = (t: string | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();
/** Text shorter than this comes and goes by itself (a count, "Saved."). */
const TEXT_MIN = 40;

/**
 * A longer text that stood in the window before it was saved and stands nowhere in it now, though it is the same page with
 * the same button to save: a draft saved again with only its subject, which emptied it (sky-017, 2026-12-30: "the text is in
 * the draft" was said of it). `pressed`: the controls the steps pressed. Undefined where the window was not read to its end.
 */
export function lostInSaving(pressed: readonly string[], before: { title: string; nodes: readonly UiNode[] }, after: { title: string; nodes: readonly UiNode[] }): string | undefined {
  const button = before.nodes.find((n) => pressed.includes(n.id) && SAVE_FIRST.test(plainName(n.name)));
  if (!button || before.title !== after.title || after.nodes.some((n) => n.more) || !after.nodes.some((n) => n.role === button.role && n.name === button.name)) return undefined;
  const now = after.nodes.flatMap((n) => [flat(n.name), flat(n.value)]).join('\n');
  return before.nodes.flatMap((n) => [flat(n.value), flat(n.name)]).find((t) => t.length >= TEXT_MIN && !now.includes(t.slice(0, TEXT_MIN)));
}
