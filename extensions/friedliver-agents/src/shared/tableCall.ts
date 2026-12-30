// system_table: a spreadsheet file (.csv, .tsv) sorted, totalled or added up by the computer, not by the model. Pure.
export const TABLE_ACTIONS = ['sort', 'total', 'add_column', 'add_row', 'sums'] as const;
export const TABLE_OPS = ['times', 'plus', 'minus'] as const;
export type TableAction = (typeof TABLE_ACTIONS)[number];
export type TableOp = (typeof TABLE_OPS)[number];

export type TableCall = {
  tool: 'system_table';
  action: TableAction;
  path: string;
  /** sort: by which. total, sums: which is added up. add_column: the new one's name. */
  column?: string;
  order?: 'up' | 'down';
  /** sums: one sum for each different value of this column. */
  by?: string;
  left?: string;
  op?: TableOp;
  right?: string;
  /** add_row: its cells, in the order of the columns. */
  values?: string[];
};

const KEYS: Record<TableAction, readonly string[]> = { sort: ['column', 'order'], total: ['column'], add_column: ['column', 'left', 'op', 'right'], add_row: ['values'], sums: ['column', 'by'] };

// eslint-disable-next-line no-control-regex
const isCells = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.length <= 200 && v.every((c) => typeof c === 'string' && c.length <= 2000 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(c));

export function parseTable(a: Record<string, unknown>, isName: (v: unknown) => v is string): TableCall | null {
  const action = TABLE_ACTIONS.find((x) => x === a.action);
  if (!action || !isName(a.path)) return null;
  const given = Object.keys(a).filter((k) => a[k] !== undefined && a[k] !== null && k !== 'action' && k !== 'path');
  if (given.some((k) => !KEYS[action].includes(k) || (k === 'values' ? !isCells(a[k]) : !isName(a[k])))) return null;
  if (action === 'add_row' && !given.includes('values')) return null;
  if (action !== 'total' && action !== 'add_row' && !given.includes('column')) return null;
  if (action === 'add_column' && !(given.includes('left') && given.includes('right') && (TABLE_OPS as readonly unknown[]).includes(a.op))) return null;
  if (a.order !== undefined && a.order !== null && a.order !== 'up' && a.order !== 'down') return null;
  return { tool: 'system_table', action, path: a.path, ...Object.fromEntries(given.map((k) => [k, a[k]])) } as TableCall;
}

/** Why parseTable refused a call whose arguments are each fine: what that action takes instead. */
export function tableProblem(a: Record<string, unknown>): string | undefined {
  if (a.action === 'total' && a.by != null) return 'total adds one Total row to the file and takes no `by`; for one sum for each value of a column use action "sums" with `column` and `by` (it only tells them, the file stays as it is)';
  const action = TABLE_ACTIONS.find((x) => x === a.action);
  if (!action) return undefined;
  const extra = Object.keys(a).filter((k) => a[k] != null && k !== 'action' && k !== 'path' && !KEYS[action].includes(k));
  const needs = action === 'add_column' || action === 'add_row' ? KEYS[action] : action === 'total' ? [] : ['column'];
  const missing = needs.filter((k) => a[k] == null);
  if (!extra.length && !missing.length) return undefined;
  return `${action} takes ${KEYS[action].join(', ')}${extra.length ? `, not ${extra.join(', ')}` : ''}${missing.length ? `; ${missing.join(', ')} missing` : ''}`;
}

interface Row {
  /** The row as it is written in the file: kept letter for letter when rows only change places. */
  raw: string;
  cells: string[];
}
interface Table {
  bom: string;
  delimiter: string;
  eol: string;
  end: boolean;
  head: Row;
  rows: Row[];
  /** A Total row already at the bottom: it stays there. */
  total?: Row;
}

export function readTable(text: string): Table {
  const bom = text.startsWith('\ufeff') ? '\ufeff' : '';
  const body = text.slice(bom.length);
  const first = body.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const delimiter = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((x, y) => y[1] - x[1])[0][0];
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let from = 0;
  const close = (to: number) => {
    cells.push(cell);
    const raw = body.slice(from, to);
    if (raw.trim()) rows.push({ raw, cells });
    cells = [];
    cell = '';
  };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === delimiter) {
      cells.push(cell);
      cell = '';
    } else if (c === '\n' || (c === '\r' && body[i + 1] === '\n')) {
      close(i);
      if (c === '\r') i++;
      from = i + 1;
    } else cell += c;
  }
  if (quoted) throw new Error('That file has a quotation mark that is never closed: FriedLiver left it as it is.');
  if (from < body.length) close(body.length);
  const [head, ...rest] = rows;
  if (!head || !rest.length) throw new Error('That file has no rows under its first one.');
  const uneven = rest.findIndex((r) => r.cells.length !== head.cells.length);
  if (uneven >= 0) throw new Error(`Row ${uneven + 2} has ${rest[uneven].cells.length} cells and the first row has ${head.cells.length}: FriedLiver left the file as it is.`);
  const last = rest.at(-1)!;
  const total = rest.length > 1 && last.cells.some((c) => /^(?:grand )?total:?$/i.test(c.trim())) ? rest.pop() : undefined;
  return { bom, delimiter, eol: body.includes('\r\n') ? '\r\n' : '\n', end: /\n$/.test(body), head, rows: rest, ...(total ? { total } : {}) };
}

const written = (t: Table): string => t.bom + [t.head, ...t.rows, ...(t.total ? [t.total] : [])].map((r) => r.raw).join(t.eol) + (t.end ? t.eol : '');
const names = (t: Table): string => t.head.cells.map((c) => `“${c.trim()}”`).join(', ');

function find(t: Table, name: string): number {
  const same = (x: string) => x.trim().toLowerCase().replace(/[\s_]+/g, ' ');
  const at = t.head.cells.findIndex((c) => same(c) === same(name));
  if (at < 0) throw new Error(`There is no column “${name}”. The columns are ${names(t)}.`);
  return at;
}

/** An exact number: `units` in the last of `decimals` places. Never a floating-point sum of money. */
interface Exact {
  units: bigint;
  decimals: number;
}
interface Numbers {
  values: Exact[];
  comma: boolean;
  /** The sign before every amount ("$", "₹"), when they all have the same one. */
  sign: string;
}

function numbers(cells: readonly string[]): Numbers | undefined {
  const parts = cells.map((c) => /^\s*(-?)\s*([$€£₹¥]?)\s*(-?)\s*(\d[\d.,\u00a0 ']*)\s*$/.exec(c));
  if (!parts.length || parts.some((p) => !p)) return undefined;
  const bodies = parts.map((p) => p![4].replace(/[\u00a0 ']/g, ''));
  // "12,50" in every place a comma is: the comma is the decimal point there.
  const comma = bodies.some((b) => /,\d{1,2}$/.test(b)) && !bodies.some((b) => /\.\d{1,2}$/.test(b));
  const values: Exact[] = [];
  for (const [i, b] of bodies.entries()) {
    const plain = comma ? b.replace(/\./g, '').replace(',', '.') : b;
    if (!(comma ? /^\d+(?:\.\d{3})*(?:,\d+)?$/ : /^(?:\d+|\d{1,3}(?:,\d{2,3})+)(?:\.\d+)?$/).test(b)) return undefined;
    const [whole, part = ''] = plain.replace(/,/g, '').split('.');
    values.push({ units: BigInt(whole + part) * (parts[i]![1] || parts[i]![3] ? -1n : 1n), decimals: part.length });
  }
  const signs = new Set(parts.map((p) => p![2]));
  return { values, comma, sign: signs.size === 1 ? [...signs][0] : '' };
}
const at = (n: Exact, decimals: number): bigint => n.units * 10n ** BigInt(decimals - n.decimals);
const plus = (x: Exact, y: Exact): Exact => {
  const decimals = Math.max(x.decimals, y.decimals);
  return { units: at(x, decimals) + at(y, decimals), decimals };
};
const decimalsOf = (list: readonly Exact[]): number => list.reduce((m, v) => Math.max(m, v.decimals), 0);
const sum = (list: readonly Exact[]): Exact => list.reduce(plus, { units: 0n, decimals: 0 });
/** 2 × 3.50 is 7.00 and 1.5 × 2.50 is 3.75: no more places than the numbers had, unless they are needed. */
function times(x: Exact, y: Exact): Exact {
  const least = Math.max(x.decimals, y.decimals);
  let [units, decimals] = [x.units * y.units, x.decimals + y.decimals];
  while (decimals > least && units % 10n === 0n) [units, decimals] = [units / 10n, decimals - 1];
  return { units, decimals };
}
function show(n: Exact, like: Pick<Numbers, 'comma' | 'sign'>): string {
  const digits = (n.units < 0n ? -n.units : n.units).toString().padStart(n.decimals + 1, '0');
  const cut = digits.length - n.decimals;
  return `${n.units < 0n ? '-' : ''}${like.sign}${digits.slice(0, cut)}${n.decimals ? `${like.comma ? ',' : '.'}${digits.slice(cut)}` : ''}`;
}

/** Dates as numbers that sort, or undefined when they are not all dates. */
function dates(cells: readonly string[]): number[] | undefined {
  const iso = cells.map((c) => /^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(c));
  if (iso.every(Boolean)) return iso.map((m) => Date.UTC(+m![1], +m![2] - 1, +m![3], +(m![4] ?? 0), +(m![5] ?? 0), +(m![6] ?? 0)));
  const short = cells.map((c) => /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\s*$/.exec(c));
  if (short.every(Boolean)) {
    const [dayFirst, monthFirst] = [short.some((m) => +m![1] > 12), short.some((m) => +m![2] > 12)];
    if (dayFirst === monthFirst) throw new Error(`Those dates can be read two ways (${cells[0].trim()}: day first or month first?), so nothing was sorted. Ask the person which it is.`);
    return short.map((m) => (dayFirst ? Date.UTC(+m![3], +m![2] - 1, +m![1]) : Date.UTC(+m![3], +m![1] - 1, +m![2])));
  }
  const words = cells.map((c) => (/^\s*(?:\d{1,2} [A-Za-z]{3,9},? \d{4}|[A-Za-z]{3,9} \d{1,2},? \d{4})\s*$/.test(c) ? Date.parse(`${c} UTC`) : NaN));
  return words.every((n) => !Number.isNaN(n)) ? words : undefined;
}

/** What the call makes of the file: its new text (none when it only looks), and what to say. */
export function tableDone(call: TableCall, text: string): { text?: string; said: string } {
  const t = readTable(text);
  const column = (i: number) => t.rows.map((r) => r.cells[i]);
  const amounts = (name: string): Numbers & { name: string } => {
    const i = find(t, name);
    const n = numbers(column(i));
    if (!n) throw new Error(`Not every row of “${t.head.cells[i].trim()}” holds a plain number, so nothing was added up.`);
    return { ...n, name: t.head.cells[i].trim() };
  };
  const cell = (s: string) => (/["\r\n]/.test(s) || s.includes(t.delimiter) ? `"${s.replace(/"/g, '""')}"` : s);

  if (call.action === 'sort') {
    const i = find(t, call.column!);
    // Rows with nothing in that column go last, whichever way it is sorted.
    const full = t.rows.filter((r) => r.cells[i].trim());
    if (!full.length) throw new Error(`The column “${t.head.cells[i].trim()}” is empty.`);
    const cells = full.map((r) => r.cells[i]);
    const n = numbers(cells);
    const d = n ? undefined : dates(cells);
    const most = n ? decimalsOf(n.values) : 0;
    const keys: (bigint | number)[] | undefined = n ? n.values.map((v) => at(v, most)) : d;
    const way = call.order === 'down' ? -1 : 1;
    const words = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    const order = full.map((_, r) => r).sort((x, y) => way * (keys ? (keys[x] < keys[y] ? -1 : keys[x] > keys[y] ? 1 : 0) : words.compare(cells[x].trim(), cells[y].trim())) || x - y);
    const rows = [...order.map((r) => full[r]), ...t.rows.filter((r) => !r.cells[i].trim())];
    const kind = n ? (way > 0 ? 'smallest first' : 'biggest first') : d ? (way > 0 ? 'oldest first' : 'newest first') : way > 0 ? 'A to Z' : 'Z to A';
    return { text: written({ ...t, rows }), said: `Sorted ${rows.length} rows by “${t.head.cells[i].trim()}”, ${kind}. First: ${rows[0].raw}. Last: ${rows.at(-1)!.raw}.` };
  }
  if (call.action === 'add_column') {
    const name = call.column!.trim();
    if (/^[=+@-]/.test(name)) throw new Error('A column name cannot start with a sign a spreadsheet reads as a formula.');
    if (t.head.cells.some((c) => c.trim().toLowerCase() === name.toLowerCase())) throw new Error(`There is already a column “${name}”.`);
    const [x, y] = [amounts(call.left!), amounts(call.right!)];
    const like = { comma: x.comma || y.comma, sign: x.sign || y.sign };
    const made = x.values.map((v, r): Exact => (call.op === 'times' ? times(v, y.values[r]) : plus(v, call.op === 'minus' ? { ...y.values[r], units: -y.values[r].units } : y.values[r])));
    const cells = made.map((v) => show(v, like));
    const rows = t.rows.map((r, i) => ({ raw: r.raw + t.delimiter + cell(cells[i]), cells: [...r.cells, cells[i]] }));
    const total = t.total && { raw: t.total.raw + t.delimiter, cells: [...t.total.cells, ''] };
    return { text: written({ ...t, head: { raw: t.head.raw + t.delimiter + cell(name), cells: [...t.head.cells, name] }, rows, ...(total ? { total } : {}) }), said: `Added the column “${name}” (${x.name} ${call.op} ${y.name}) to ${rows.length} rows. First: ${rows[0].raw}.` };
  }
  if (call.action === 'add_row') {
    const values = call.values!;
    if (values.length !== t.head.cells.length) throw new Error(`A row there has ${t.head.cells.length} cells (${names(t)}) and this one has ${values.length}: nothing was added. Give one for each column, "" for an empty one.`);
    const formula = values.find((v) => /^\s*(?:[=@]|[+-](?![\d\s.,()-]*$))/.test(v));
    if (formula !== undefined) throw new Error(`“${formula}” would be read as a formula by a spreadsheet: nothing was added.`);
    if (values.every((v) => !v.trim())) throw new Error('That row is empty: nothing was added.');
    const row = { raw: values.map(cell).join(t.delimiter), cells: values };
    return { text: written({ ...t, rows: [...t.rows, row], end: true }), said: `Added the row ${row.raw} under ${t.rows.length} rows${t.total ? ', above the Total row, which was not worked out again' : ''}. The row above it: ${t.rows.at(-1)!.raw}.` };
  }
  let name = call.column;
  if (name === undefined) {
    const able = t.head.cells.filter((_, i) => numbers(column(i)));
    if (able.length !== 1) throw new Error(able.length ? `Several columns hold numbers (${able.map((c) => `“${c.trim()}”`).join(', ')}): say which in \`column\`.` : 'No column holds only numbers.');
    name = able[0];
  }
  const n = amounts(name);
  const all = show(sum(n.values), n);
  if (call.action === 'total') {
    if (t.total) throw new Error(`There is already a Total row: ${t.total.raw}.`);
    const i = find(t, name);
    const label = i === 0 ? 1 : 0;
    if (t.head.cells.length < 2) throw new Error('That file has one column only: there is no place for the word Total.');
    const cells = t.head.cells.map((_, c) => (c === i ? all : c === label ? 'Total' : ''));
    const row = { raw: cells.map(cell).join(t.delimiter), cells };
    return { text: written({ ...t, total: row, end: true }), said: `Added the row ${row.raw} under ${t.rows.length} rows.` };
  }
  if (call.by === undefined) return { said: `The sum of “${n.name}” over ${t.rows.length} rows is ${all}.` };
  const by = find(t, call.by);
  const groups = new Map<string, Exact[]>();
  for (const [r, key] of column(by).entries()) {
    const group = groups.get(key.trim());
    if (group) group.push(n.values[r]);
    else groups.set(key.trim(), [n.values[r]]);
  }
  const sums = [...groups].map(([key, list]) => [key, sum(list)] as const);
  const most = decimalsOf(sums.map(([, v]) => v));
  const best = sums.reduce((x, y) => (at(y[1], most) > at(x[1], most) ? y : x));
  return { said: `“${n.name}” for each “${t.head.cells[by].trim()}”:\n${sums.map(([k, v]) => `${k}: ${show(v, n)}`).join('\n')}\nTotal: ${all}\nHighest: ${best[0]} (${show(best[1], n)})` };
}
