// "Save this file as …" in one step of a plan: which of the app's own controls each part of it is. It is only a way to say
// it: system.ts puts each part in the plan as a step of its own, weighed and checked as any other. Pure, for system.ts and the tests.
import { isSaveNameField } from './appMatch';
import { isFileType } from './kept';
import type { UiNode } from './system';

const SAVES = /^(save|save as|export|speichern|sichern|enregistrer|guardar|salva|salvar|gravar|opslaan|spara|gem|lagre|zapisz|сохранить|kaydet|저장|حفظ|保存|存储|सहेजें)$/i;
const plainName = (n: string): string => n.normalize('NFKC').trim().replace(/\s*(…|\.{3})$/, '');
const isDialog = (nodes: readonly UiNode[]): boolean => nodes.some((n) => /^(dialog|sheet|alert)$/.test(n.role));

/** Any dialog in front: what it asks is not known here. */
export const asksSomething = isDialog;
/** The buttons that save, in a dialog that has a box for a name. */
export const saveButtons = (nodes: readonly UiNode[]): UiNode[] => nodes.filter((n) => n.role === 'button' && SAVES.test(plainName(n.name)));
/** Whether the window is the app's dialog to save a file: a dialog, a box for the name and one button that saves. */
export const isSaveDialog = (nodes: readonly UiNode[]): boolean => isDialog(nodes) && !!nameBox(nodes) && saveButtons(nodes).length === 1;

/** The box the file's name goes in: the only one called so, or the only one there is. */
export function nameBox(nodes: readonly UiNode[]): UiNode | undefined {
  const boxes = nodes.filter((n) => n.role === 'text field' && !n.disabled);
  const named = nodes.filter((n) => !n.disabled && (isSaveNameField(n.role, n.name) || (n.role === 'text field' && /^(file ?)?name:?$/i.test(n.name.trim()))));
  return named.length === 1 ? named[0] : !named.length && boxes.length === 1 ? boxes[0] : undefined;
}

const endings = (type: string): string[] => [...(/\(([^()]*)\)\s*$/.exec(type)?.[1] ?? '').matchAll(/\.([a-z0-9]+)/gi)].map((m) => m[1].toLowerCase());
/** Whether a kind of file ("Text CSV (.csv)") ends in `ext`. */
export const typeEnds = (type: string, ext: string): boolean => isFileType(type) && endings(type).includes(ext.toLowerCase());
/** The dialog's list of kinds of files, where it shows one that ends otherwise than `ext`: the file would be of that kind. */
export function otherType(nodes: readonly UiNode[], ext: string): UiNode | undefined {
  if (!ext) return undefined;
  const lists = nodes.filter((n) => n.role === 'combo box' && (isFileType(n.name) || isFileType(n.value ?? '')));
  return lists.length === 1 && !typeEnds(lists[0].name, ext) && !typeEnds(lists[0].value ?? '', ext) ? lists[0] : undefined;
}
/** The kinds in the open list that end in `ext`. */
export const typesFor = (nodes: readonly UiNode[], ext: string): UiNode[] => nodes.filter((n) => /^(menu item|row|cell)$/.test(n.role) && typeEnds(n.name, ext));

/** A window's title that says its document was never saved: then Save asks for a name as well. */
export const neverSaved = (title: string): boolean => /^\W*(untitled|unnamed|unsaved|noname|new (document|file)|(document|book|presentation|spreadsheet|drawing|diagram|sketch) ?1)\b/i.test(title);
/** Folders and files the system keeps out of sight (settings, keys, what starts by itself): not saved to in one step. */
export const outOfSight = (file: string): boolean => /(^|[/\\])\.[^/\\]/.test(file);
