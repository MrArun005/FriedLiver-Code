// What FriedLiver itself reads that shows a step loses nothing, where its rules alone would ask (docs: plan C, groups A
// and F). Each function answers "shown to be harmless" only when every part of the evidence is there; anything missing,
// cut short or not understood answers no, and the step is asked for as before. Nothing here looks at what the agent says.
// Pure, for system.ts and the tests.
import { controlRisk } from './appControlMode';
import { isSecretName } from './riskWords';
import type { UiNode } from './system';

/** The longest value the helpers give whole (they cut at 300 with "…"). */
const WHOLE_MAX = 299;

export interface KeptLine {
  id: string;
  role: string;
  name: string;
  /** What it holds now, whole: what "Undo last action" puts back. */
  value: string;
}
/**
 * The field that has the keyboard, when typing over all of it loses nothing: the system itself says it has one line
 * (`oneLine`, the toolkit's own state, not its name or its kind), it stands in no page, and what it holds was read whole, so
 * it can be put back. A document, a page's field, a cut value or two fields with the keyboard: undefined, and it is asked.
 */
export function keptLine(nodes: readonly (UiNode & { oneLine?: unknown })[]): KeptLine | undefined {
  const at = nodes.filter((n) => n.focused);
  // What holds the field may say it has the keyboard too; two fields apart cannot both.
  const field = at.find((n) => at.every((o) => n === o || String(n.id).startsWith(`${o.id}.`)));
  if (!field || field.oneLine !== true || !/^(text field|stepper)$/.test(field.role)) return undefined;
  const { id, role, name } = field;
  if (isSecretName(name)) return undefined;
  if (nodes.some((n) => /^(web page|web area)$/.test(n.role) && String(id).startsWith(`${n.id}.`))) return undefined;
  const value = field.value;
  // Nothing said of what it holds is not the same as empty.
  if (typeof value !== 'string' || value.length > WHOLE_MAX || value.endsWith('…') || /[\r\n\u2028\u2029]/.test(value)) return undefined;
  return { id: String(id), role, name, value };
}

/** Kinds of files that run or set something up: choosing one of these is not only how a document is kept. */
const RUNS = /(^|\.)(command|sh|bash|zsh|exe|msi|bat|cmd|ps1|vbs|js|jse|wsf|scr|pif|jar|desktop|run|bin|appimage|deb|rpm|hta|py|rb|pl|reg|lnk|url)$/i;
/** "Rich Text Format (.rtf)", "Web page (*.html; *.htm)": a kind of file with its endings, and nothing else. */
export function isFileType(name: string): boolean {
  const m = /^([\p{L}\p{N}][\p{L}\p{N} .,/&+'’–-]{0,60}) \(([^()]{2,120})\)$/u.exec(name.trim());
  if (!m) return false;
  const ends = m[2].split(/[\s,;|]+/).filter(Boolean);
  if (!ends.length || !ends.some((e) => /^\*?\./.test(e)) || !ends.every((e) => /^\*?\.?[a-z0-9]{1,10}(\.[a-z0-9]{1,10})*$/i.test(e)) || ends.some((e) => RUNS.test(e.replace(/^\*/, '')))) return false;
  // "Format" is the one word of risk a kind of file is named with; any other keeps the whole name as it was.
  return controlRisk(m[1].replace(/\bformat\b/gi, ' ')) === 'none';
}
const ANY_TYPE = /^(automatically detect(ed)?|all files|all formats)( \(\*(\.\*)?\))?$/i;
/** Whether an open list, all of what it holds, offers kinds of files only. */
export function offersTypes(nodes: readonly UiNode[], chosen: string): boolean {
  const items = nodes.filter((n) => n.role === 'menu item');
  return items.length > 1 && items.every((n) => isFileType(n.name) || ANY_TYPE.test(n.name.trim())) && items.some((n) => n.name === chosen) && !nodes.some((n) => n.role === 'menu');
}
/** Whether a dialog is one that saves a file: a box for its name, and a button that says so. */
export const savesFile = (nodes: readonly UiNode[]): boolean =>
  nodes.some((n) => n.role === 'text field') && nodes.some((n) => n.role === 'button' && /^(save( as)?|export)$/i.test(n.name.trim()));

/** LibreOffice's own program, by the file its process runs, never by what a window calls itself. */
export const isLibreOffice = (exe: string | undefined): boolean => /\/program\/soffice\.bin$/.test(exe ?? '');
const KEEPS_CSV =
  'This document may contain formatting or content that cannot be saved in the currently selected file format "Text CSV". Use the default ODF file format to be sure that the document is saved correctly.';
/** Whether this is the button that keeps a document in the CSV it was opened as, in that very question and no other. */
export const asksToKeepCsv = (button: string, question: string): boolean => /^Use Text CSV Format!?$/.test(button.trim()) && question.replace(/[“”]/g, '"').trim() === KEEPS_CSV;
/** What has the keyboard is LibreOffice's document itself, not a box or a button of a dialog. */
export const inLibreOfficeDocument = (exe: string | undefined, role: string): boolean => isLibreOffice(exe) && /^(document|paragraph|text|heading|table|cell)$/.test(role);

/** The one document LibreOffice shows, by its title ("orders.csv — LibreOffice Calc"): more than one, or another kind, none. */
export function csvInTitle(titles: readonly string[]): string | undefined {
  const docs = titles.filter((t) => / [—–-] LibreOffice( \w+)?$/.test(t));
  return docs.length === 1 ? /^([^/\\]+\.csv) [—–-] LibreOffice Calc$/i.exec(docs[0])?.[1] : undefined;
}

/** LibreOffice's Find and Replace: every control it has, by its kind and name. One more than these, and it is not known. */
const FIND_REPLACE: Record<string, RegExp> = {
  dialog: /^Find and Replace$/,
  group: /^(Search For|Replace With|)$/,
  text: /^(Find:|Replace:|Search in:|Direction:|Search key not found|End of document reached.*|Reached the (end|beginning) of the document.*|)$/,
  'text field': /^$/,
  switch: /^(Other options|)$/,
  checkbox: /^(Match case|Whole words only|Entire cells|Replace backwards|Comments|Similarity search|Diacritic-sensitive|Paragraph Styles|Cell Styles|Regular expressions|Wildcards|Current selection only)$/,
  button: /^(Find All|Find Previous|Find Next|Replace|Replace All|Similarities\.\.\.|Attributes\.\.\.|Format\.\.\.|No Format|Help|Close)$/,
};
/** Whether a window is that dialog and nothing else: then its two boxes hold what is looked for, and only its buttons change a text. */
export function isFindReplace(nodes: readonly UiNode[]): boolean {
  const count = (role: string, name: string) => nodes.filter((n) => n.role === role && n.name === name).length;
  return nodes[0]?.role === 'dialog' && nodes.every((n) => FIND_REPLACE[n.role]?.test(n.name.trim()) === true && !n.more) && count('text', 'Find:') === 1 && count('text', 'Replace:') === 1 && count('button', 'Replace All') === 1 && count('button', 'Close') === 1 && nodes.filter((n) => n.role === 'text field').length === 2;
}
/** Its own button or menu item that opens it: "Replace" there is the dialog's name. */
export const opensFindReplace = (role: string, name: string): boolean => /^(switch|button|menu item)$/.test(role) && /^Find (and|&) Replace(\.\.\.|…)?$/.test(name.trim());
