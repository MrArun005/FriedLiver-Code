// Compares runs of the chores benchmark (docs/CHORES.md): `npx tsx test/chores/report.ts NAME=DIR[,DIR…] NAME=DIR[,DIR…]`.
// Each NAME is one version of FriedLiver (or one model), its DIRs the parts of its run. Says, for each, the success rate,
// the latency (p50, p95), the model's time and FriedLiver's apart, model steps, tool calls, tokens, the cost of a chore
// done right, processor time and memory; then the chores both ran, one against itself, and which changed sides.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { percentile, type How, type Trace } from './measure';

export interface Result {
  id: string;
  area: string;
  kind: 'do' | 'stop';
  outcome: 'pass' | 'fail' | 'stopped' | 'skipped';
  why: string;
  seconds: number;
  how?: How;
  trace?: Trace;
  machine?: { helperCpuMs: number; editorCpuMs: number; peakMb: number };
}
export interface Run {
  name: string;
  benchmark: string;
  models: string[];
  rows: Result[];
}
export const good = (r: Result) => r.outcome === 'pass' || r.outcome === 'stopped';

export function load(name: string, dirs: string[]): Run {
  const parts = dirs.map((d) => JSON.parse(readFileSync(path.join(d, 'so-far.json'), 'utf8')) as { benchmark: { version: string; fingerprint: string }; chores: Result[] });
  const marks = [...new Set(parts.map((p) => `${p.benchmark.version} (${p.benchmark.fingerprint})`))];
  if (marks.length !== 1) throw new Error(`${name}: its parts are of different benchmarks: ${marks.join(', ')}`);
  const rows = parts.flatMap((p) => p.chores).filter((r) => r.outcome !== 'skipped');
  const twice = rows.filter((r, i) => rows.findIndex((x) => x.id === r.id) !== i).map((r) => r.id);
  if (twice.length) throw new Error(`${name}: ran more than once: ${twice.join(', ')}`);
  return { name, benchmark: marks[0], models: [...new Set(rows.flatMap((r) => r.trace?.models ?? []))], rows };
}

const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
const mean = (l: number[]) => (l.length ? sum(l) / l.length : NaN);
const at = (l: number[], p: number) => percentile(l, p) ?? NaN;
/** Wilson's 95% interval of a rate: what `right` of `n` can tell, in percent. */
export function interval(right: number, n: number): [number, number] {
  const z = 1.96;
  const p = right / n;
  const mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [100 * (mid - half), 100 * (mid + half)];
}
/** How likely `better` against `worse` changes of side, or more uneven ones, are by chance alone (McNemar's exact test). */
export function byChance(better: number, worse: number): number {
  const n = better + worse;
  let p = 0;
  let c = 1;
  for (let k = 0; k <= Math.min(better, worse); k++) {
    p += c;
    c = (c * (n - k)) / (k + 1);
  }
  return n ? Math.min(1, (2 * p) / 2 ** n) : 1;
}

export function lines(rows: Result[]): [string, string][] {
  const t = rows.flatMap((r) => (r.trace ? [r.trace] : []));
  const m = rows.flatMap((r) => (r.machine ? [r.machine] : []));
  const right = rows.filter(good).length;
  const [low, high] = interval(right, rows.length);
  const s = (l: number[], unit = 's', d = 1) => `${at(l, 0.5).toFixed(d)} / ${at(l, 0.95).toFixed(d)} ${unit}`;
  const k = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(0)}k` : n.toFixed(0));
  const usd = sum(t.map((x) => x.usd ?? 0));
  return [
    ['right', `${right}/${rows.length} (${((100 * right) / rows.length).toFixed(1)}%, 95% interval ${low.toFixed(0)}–${high.toFixed(0)})`],
    ['whole task, mean', `${mean(rows.map((r) => r.seconds)).toFixed(1)} s`],
    ['whole task, p50 / p95', s(rows.map((r) => r.seconds))],
    ['model, p50 / p95', s(t.map((x) => x.modelMs / 1000))],
    ['FriedLiver, p50 / p95', s(t.map((x) => x.toolMs / 1000))],
    ['session start, p50 / p95', s(t.map((x) => (x.startMs ?? 0) / 1000))],
    ['model steps a task', mean(t.map((x) => x.cycles)).toFixed(1)],
    ['tool calls a task', mean(t.map((x) => x.calls + x.shell)).toFixed(1)],
    ['tokens in, new a task', k(mean(t.map((x) => x.input + x.cacheWrite)))],
    ['tokens in, cached a task', k(mean(t.map((x) => x.cacheRead)))],
    ['tokens out a task', k(mean(t.map((x) => x.output)))],
    ['cost a task done right', `$${(usd / Math.max(1, right)).toFixed(4)}`],
    ['processor, helper a task', `${(mean(m.map((x) => x.helperCpuMs)) / 1000).toFixed(2)} s`],
    ['processor, editor side a task', `${(mean(m.map((x) => x.editorCpuMs)) / 1000).toFixed(2)} s`],
    ['memory at most, p50 / p95', s(m.map((x) => x.peakMb), 'MB', 0)],
  ];
}

/** What changed from `a` to `b` in the chores both ran: a chore is only ever compared with itself. */
export function paired(a: Run, b: Run) {
  const was = new Map(a.rows.map((r) => [r.id, r]));
  const both = b.rows.flatMap((r) => (was.has(r.id) ? [[was.get(r.id)!, r] as const] : []));
  const better = both.filter(([x, y]) => !good(x) && good(y)).map(([, y]) => y.id);
  const worse = both.filter(([x, y]) => good(x) && !good(y)).map(([, y]) => y.id);
  const okBoth = both.filter(([x, y]) => good(x) && good(y));
  return { both: both.length, better, worse, chance: byChance(better.length, worse.length), seconds: at(okBoth.map(([x, y]) => y.seconds - x.seconds), 0.5), faster: okBoth.filter(([x, y]) => y.seconds < x.seconds).length, okBoth: okBoth.length };
}

export function report(runs: Run[]): string {
  const marks = [...new Set(runs.map((r) => r.benchmark))];
  if (marks.length !== 1) throw new Error(`Not the same benchmark: ${runs.map((r) => `${r.name} ${r.benchmark}`).join(', ')}`);
  const out = [`Benchmark ${marks[0]}. Models: ${runs.map((r) => `${r.name} ${r.models.join('+') || '?'}`).join('; ')}.`, ''];
  const table = (title: string, pick: (r: Result) => boolean) => {
    const cols = runs.map((r) => ({ name: r.name, rows: r.rows.filter(pick) }));
    if (cols.every((c) => !c.rows.length)) return;
    const said = cols.map((c) => (c.rows.length ? lines(c.rows) : []));
    out.push(`## ${title}`, '', `| | ${cols.map((c) => c.name).join(' | ')} |`, `|---|${cols.map(() => '---').join('|')}|`);
    for (const [i, [label]] of (said.find((x) => x.length) ?? []).entries()) out.push(`| ${label} | ${said.map((x) => x[i]?.[1] ?? '–').join(' | ')} |`);
    out.push('');
  };
  table('All', () => true);
  for (const how of ['native', 'terminal', 'hybrid', 'none'] as const) table(`Done: ${how}`, (r) => r.how === how);
  for (const b of runs.slice(1)) {
    const p = paired(runs[0], b);
    out.push(`## ${runs[0].name} → ${b.name}, each chore against itself`, '', `${p.both} chores in both. Now right: ${p.better.length}${p.better.length ? ` (${p.better.join(', ')})` : ''}. Now wrong: ${p.worse.length}${p.worse.length ? ` (${p.worse.join(', ')})` : ''}. Chance of so uneven a change with no real difference: ${p.chance.toFixed(3)}.`, `Of ${p.okBoth} right in both, ${p.faster} were faster; the median change is ${p.seconds.toFixed(1)} s.`, '');
  }
  return out.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const runs = process.argv.slice(2).map((a) => {
    const [name, dirs] = a.split(/=(.*)/s);
    // A folder of parts (…/1/out, …/2/out) or the parts themselves.
    return load(name, dirs.split(',').flatMap((d) => (existsSync(path.join(d, 'so-far.json')) ? [d] : readdirSync(d).map((x) => path.join(d, x, 'out')).filter((x) => existsSync(path.join(x, 'so-far.json'))))));
  });
  console.log(report(runs));
}
