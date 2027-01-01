// system_document: a spreadsheet, a text document or a presentation read or changed by LibreOffice itself with no window
// (host/officeHelper.ts), in one call, for work in the background. In front of the person, the app's window is used. Pure.
export const DOCUMENT_KINDS = { sheet: ['ods', 'xlsx', 'xls', 'csv'], text: ['odt', 'docx', 'doc', 'rtf'], slides: ['odp', 'pptx', 'ppt'] } as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;
export const DOCUMENT_STEPS_MAX = 60;
const CELLS_MAX = 20_000;
const WORDS_MAX = 100_000;

export type Cell = string | number | boolean | null;
export type DocumentStep = { do: string } & Record<string, unknown>;
export type DocumentCall = {
  tool: 'system_document';
  path: string;
  steps?: DocumentStep[];
  save_as?: string;
};

export const extensionOf = (file: string): string => /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';
export const documentKind = (file: string): DocumentKind | undefined => (Object.keys(DOCUMENT_KINDS) as DocumentKind[]).find((k) => (DOCUMENT_KINDS[k] as readonly string[]).includes(extensionOf(file)));
/** What a document may be saved as: its own kinds, a PDF, and plain text of a text document. */
export const savesAs = (kind: DocumentKind, file: string): boolean => (DOCUMENT_KINDS[kind] as readonly string[]).includes(extensionOf(file)) || extensionOf(file) === 'pdf' || (kind === 'text' && extensionOf(file) === 'txt');

type Is = (v: unknown) => boolean;
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
const text = (max: number): Is => (v) => typeof v === 'string' && v.length > 0 && v.length <= max && !HIDDEN.test(v);
const words: Is = (v) => typeof v === 'string' && v.length <= WORDS_MAX && !HIDDEN.test(v.replace(/\r/g, ''));
const name = text(200);
const flag: Is = (v) => typeof v === 'boolean';
const from = (least: number, most: number): Is => (v) => typeof v === 'number' && v >= least && v <= most;
const count: Is = (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1000;
const one = (...of: string[]): Is => (v) => of.includes(v as string);
const list = (is: Is, max: number): Is => (v) => Array.isArray(v) && v.length > 0 && v.length <= max && v.every(is);
const either = (...is: Is[]): Is => (v) => is.some((f) => f(v));
const cell: Is = (v) => v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 8000 && !HIDDEN.test(v));
const grid: Is = (v) => Array.isArray(v) && v.length > 0 && v.every((r) => Array.isArray(r) && r.every(cell)) && v.reduce((n: number, r) => n + (r as unknown[]).length, 0) <= CELLS_MAX;
const lines: Is = (v) => Array.isArray(v) && v.length <= 40 && v.every((l) => typeof l === 'string' && l.length <= 2000 && !HIDDEN.test(l));
/** A picture file by its whole path (host/files.ts checks the place itself). */
const PICTURE_FILE: Is = (v) => text(1000)(v) && /\.(?:png|jpe?g|gif|bmp|tiff?|svg|webp)$/i.test(v as string);
const slide: Is = (v) => typeof v === 'object' && v !== null && Object.keys(v).every((k) => ['title', 'lines', 'notes', 'picture'].includes(k)) && ((v as { picture?: unknown }).picture === undefined || PICTURE_FILE((v as { picture: unknown }).picture)) && text(500)((v as { title: unknown }).title) && ['lines', 'notes'].every((k) => (v as Record<string, unknown>)[k] === undefined || (k === 'lines' ? lines : words)((v as Record<string, unknown>)[k]));

const LOOKS: Record<string, Is> = { bold: flag, italic: flag, font: name, size: from(4, 200), color: name, align: one('left', 'center', 'right', 'justify') };
/** Each step: what it must have, and what it may have. */
const SHEET: Record<string, [Record<string, Is>, Record<string, Is>]> = {
  cells: [{ at: name }, { rows: grid, fill: cell, sheet: name }],
  sort: [{ by: either(name, list(name, 5)) }, { descending: flag, range: name, sheet: name }],
  format: [{ range: name }, { ...LOOKS, background: name, number: name, fit: flag, sheet: name }],
  freeze: [{}, { rows: count, columns: count, sheet: name }],
  highlight: [{ range: name, when: text(500) }, { background: name, color: name, bold: flag, sheet: name }],
  pivot: [{}, { rows: list(name, 5), columns: list(name, 5), sum: name, count: name, average: name, range: name, to: name, sheet: name }],
  chart: [{}, { type: one('bar', 'bar_sideways', 'line', 'pie', 'area'), title: name, range: name, sheet: name }],
  sheet: [{ name }, { sheet: name }],
  insert: [{ range: name }, { sheet: name }],
  remove: [{ range: name }, { sheet: name }],
  replace: [{ find: text(2000), with: words }, {}],
};
const TEXT: typeof SHEET = {
  write: [{ text: words }, { where: one('end', 'start', 'instead') }],
  format: [{}, { find: either(text(2000), list(text(2000), 200)), as: name, ...LOOKS, spacing: from(0.5, 5) }],
  replace: SHEET.replace,
  contents: [{}, { title: name }],
  picture: [{ file: PICTURE_FILE }, { title: name }],
};
const SLIDES: typeof SHEET = { slides: [{ slides: list(slide, 100) }, {}], replace: SHEET.replace };
const STEPS: Record<DocumentKind, typeof SHEET> = { sheet: SHEET, text: TEXT, slides: SLIDES };

function stepProblem(step: unknown, kind: DocumentKind): string | undefined {
  if (typeof step !== 'object' || step === null || Array.isArray(step)) return 'is no step';
  const { do: what, ...rest } = step as DocumentStep;
  const known = Object.hasOwn(STEPS[kind], String(what)) ? STEPS[kind][String(what)] : undefined;
  if (!known) return `“${String(what).slice(0, 40)}” is not one for this file, which takes ${Object.keys(STEPS[kind]).join(', ')}`;
  const [must, may] = known;
  const all = { ...must, ...may };
  for (const k of Object.keys(must)) if (rest[k] === undefined) return `(${what}) needs \`${k}\``;
  for (const [k, v] of Object.entries(rest)) {
    if (!Object.hasOwn(all, k)) return `(${what}) takes no \`${k}\`: it takes ${Object.keys(all).join(', ')}`;
    if (!all[k](v)) return `(${what}) has a \`${k}\` it does not take`;
  }
  if (what === 'cells' && (rest.rows === undefined) === (rest.fill === undefined)) return '(cells) needs `rows` or `fill`, one of them';
  if (what === 'pivot' && [rest.sum, rest.count, rest.average].filter((x) => x !== undefined).length !== 1) return '(pivot) needs one of `sum`, `count`, `average`';
  if (what === 'pivot' && !rest.rows && !rest.columns) return '(pivot) needs `rows` or `columns`';
  return undefined;
}

/** Without nulls, which some models send for what they leave out. Cells keep theirs: an empty one. */
const cleaned = (step: unknown): unknown => (typeof step === 'object' && step !== null && !Array.isArray(step) ? Object.fromEntries(Object.entries(step).filter(([, v]) => v !== null)) : step);

export function documentProblem(a: Record<string, unknown>): string | undefined {
  const kind = typeof a.path === 'string' ? documentKind(a.path) : undefined;
  if (!kind) return `system_document works on ${Object.values(DOCUMENT_KINDS).flat().map((e) => `.${e}`).join(', ')} files, by their absolute path`;
  if (a.save_as != null && (typeof a.save_as !== 'string' || !savesAs(kind, a.save_as))) return `save_as: this file can be saved as ${[...DOCUMENT_KINDS[kind], 'pdf', ...(kind === 'text' ? ['txt'] : [])].map((e) => `.${e}`).join(', ')}`;
  if (a.steps == null) return undefined;
  if (!Array.isArray(a.steps) || a.steps.length > DOCUMENT_STEPS_MAX) return `steps is a list of at most ${DOCUMENT_STEPS_MAX}`;
  for (const [i, s] of a.steps.entries()) {
    const why = stepProblem(cleaned(s), kind);
    if (why) return `step ${i + 1} ${why}`;
  }
  return undefined;
}

export function parseDocument(a: Record<string, unknown>, isName: (v: unknown) => v is string): DocumentCall | null {
  if (!isName(a.path) || Object.keys(a).some((k) => !['path', 'steps', 'save_as'].includes(k)) || (a.save_as != null && !isName(a.save_as)) || documentProblem(a)) return null;
  const steps = (a.steps as unknown[] | null | undefined)?.map((s) => cleaned(s) as DocumentStep);
  return { tool: 'system_document', path: a.path, ...(steps?.length ? { steps } : {}), ...(a.save_as != null ? { save_as: a.save_as as string } : {}) };
}

/** One step in the words of the card. Whole, so what is allowed is what is read there. */
export const stepWords = (s: DocumentStep): string => {
  const { do: what, ...rest } = s;
  return `${what}: ${Object.entries(rest).map(([k, v]) => `${k} ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ')}`;
};


/** Every field of a step by its name: with no names given, small models wrote a whole step into `do`. */
const S = { type: 'string' };
const names = (of: Record<string, unknown>) => ({ type: 'object', properties: of });
export const DOCUMENT_STEP_SCHEMA = {
  type: 'object',
  description: 'One change: `do` is its name alone, and what it needs are fields beside it, like {"do":"cells","at":"A1","rows":[["a",1]]}.',
  properties: {
    do: { type: 'string', enum: [...new Set(Object.values(STEPS).flatMap((k) => Object.keys(k)))] },
    at: S, range: S, sheet: S, title: S, when: S, to: S, sum: S, count: S, average: S, number: S, name: S,
    font: S, color: S, background: S, as: S, text: S, where: S, type: S, align: S, with: S, file: S,
    rows: {}, columns: {}, by: {}, fill: {}, find: {},
    size: { type: 'number' }, spacing: { type: 'number' },
    bold: { type: 'boolean' }, italic: { type: 'boolean' }, fit: { type: 'boolean' }, descending: { type: 'boolean' },
    slides: { type: 'array', items: names({ title: S, lines: { type: 'array', items: S }, notes: S, picture: S }) },
  },
  required: ['do'],
};

export const DOCUMENT_DESCRIPTION =
  'Reads or changes a spreadsheet, text document or presentation in LibreOffice without a window, all in one call of a second or two: use it instead of opening the app for any such work on a file, and put every change into one `steps`. Without steps it tells what the file holds; after steps it opens the saved file again and tells what it holds now, so do not check again. A `path` that is not there yet is made. The file as it was goes to the Trash. Steps, each {"do": its name, and the fields named here}:\n' +
  'Spreadsheets (.ods .xlsx .xls .csv). Ranges are like B2:D9, D2:D (to the last row), C, 1, or a column by the name in its first row. ' +
  '{do:"cells", at:A1, rows:[[..]]} (numbers as numbers, dates as 2027-01-31, formulas as "=SUM(B2:B9)", null empties) or {do:"cells", at:D2:D, fill:"=B2-C2"} filled down; {do:"sort", by, descending} (the names stay on top, a Total row at the bottom); {do:"format", range, bold, italic, font, size, color, background, align, number:"MM/DD/YYYY", fit}; {do:"freeze", rows, columns}; {do:"highlight", range, when:">30" or a formula, background, color} (conditional formatting); {do:"pivot", rows:[..], columns:["Date by month"], sum|count|average, to}; {do:"chart", range, type:bar|bar_sideways|line|pie|area, title}; {do:"sheet", name} (new; with `sheet` renamed); {do:"insert"|remove, range:"5:6"}; {do:"replace", find, with}. Any takes `sheet`.\n' +
  'Text (.odt .docx .doc .rtf). {do:"write", text, where:end|start|instead}: each line a paragraph, "# " to "###### " headings, "- " and "1. " lists, **bold**, *italic*; {do:"format", find (words, or a list; without it the whole text), as:"Heading 1" (paragraphs that are just those words), font, size, bold, italic, color, spacing:2, align}; {do:"replace", find, with}; {do:"contents", title} (a table of contents at the top; after the headings); {do:"picture", file (its absolute path), title} at the end, so write, picture, write in the order they come.\n' +
  'Presentations (.odp .pptx .ppt). {do:"slides", slides:[{title, lines:[..], notes, picture: a file}]}; {do:"replace", find, with}.\n' +
  '`save_as`: another file or kind (.pdf too), which must not be there yet; the first file stays as it is.';
