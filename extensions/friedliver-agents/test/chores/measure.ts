// What a run of the chores benchmark is and took (docs/CHORES.md): its version, how each chore was done (through
// FriedLiver, in a terminal, or both), and the processor time and memory of FriedLiver's own processes.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Another list of chores than the catalog's (FRIEDLIVER_CHORES_LIST: a folder with chores.ts and version.json), such as the held-out ones. */
export const LIST = process.env.FRIEDLIVER_CHORES_LIST || undefined;

/** The benchmark's definition: what is asked, how it is set up and judged. A change here makes another benchmark. */
export const DEFINITION = ['catalog.ts', 'kit.ts', 'linuxApps.ts', 'long.ts', 'more.ts', 'sky.ts'];

/** The definition's own fingerprint: the same files give the same one on every system (line endings aside). */
export function fingerprint(dir = LIST ?? import.meta.dirname, files = LIST && dir === LIST ? ['chores.ts'] : DEFINITION): string {
  const h = createHash('sha256');
  for (const f of files) h.update(`${f}\n${readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n')}\n`);
  return h.digest('hex').slice(0, 16);
}

export interface Version {
  version: string;
  fingerprint: string;
  /** What changed in the definition, by version: a score may only be compared with one of the same version. */
  history: { version: string; what: string }[];
}
export const versionOf = (dir = LIST ?? import.meta.dirname): Version => JSON.parse(readFileSync(path.join(dir, 'version.json'), 'utf8')) as Version;

export type How = 'native' | 'terminal' | 'hybrid' | 'none';
/** What the measured brain wrote about one chore (claudeBrain.mjs). */
export interface Trace {
  models: string[];
  ms: number;
  /** Until the session was up: neither the model's time nor FriedLiver's. */
  startMs?: number;
  modelMs: number;
  toolMs: number;
  cycles: number;
  calls: number;
  shell: number;
  how: How;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  usd: number | null;
  ended: string;
  steps: unknown[];
  tools: { name: string; ms: number; chars: number; error: boolean; input: string; said?: string; from?: number }[];
  /** How many sessions it is of; missing in runs before 2026-12-24, whose record held the last session only. */
  sessions?: number;
}

/** How long FriedLiver was waited for: calls made at the same time count once (toolMs adds them all up). */
export function waited(t: Pick<Trace, 'tools' | 'toolMs'>): number {
  if (t.tools.some((x) => x.from === undefined)) return t.toolMs;
  let end = -Infinity;
  let ms = 0;
  for (const x of [...t.tools].sort((a, b) => a.from! - b.from!)) {
    ms += Math.max(0, x.from! + x.ms - Math.max(end, x.from!));
    end = Math.max(end, x.from! + x.ms);
  }
  return ms;
}

/** Seconds of a chore that its record does not hold: an earlier session that the last one's record replaced. */
export function unrecorded(r: { seconds: number; trace?: Trace }): number {
  const s = r.trace && r.trace.sessions === undefined ? r.seconds - r.trace.ms / 1000 : 0;
  return s > 3 ? s : 0;
}

interface Measured {
  how?: How;
  good: boolean;
  seconds: number;
  trace?: Trace;
}
const mean = (list: number[]): number | null => (list.length ? Math.round((10 * list.reduce((a, b) => a + b, 0)) / list.length) / 10 : null);
/** The value `share` of the list is at or under. */
export function percentile(list: number[], share: number): number | null {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil(share * s.length) - 1))] : null;
}

/** The score and the cost of the chores done one way (or all of them): averages are per chore. */
export function score(rows: Measured[]) {
  const t = rows.flatMap((r) => (r.trace ? [r.trace] : []));
  return {
    chores: rows.length,
    right: rows.filter((r) => r.good).length,
    rate: rows.length ? Math.round((1000 * rows.filter((r) => r.good).length) / rows.length) / 10 : null,
    seconds: { mean: mean(rows.map((r) => r.seconds)), p50: percentile(rows.map((r) => r.seconds), 0.5), p95: percentile(rows.map((r) => r.seconds), 0.95) },
    calls: mean(t.map((x) => x.calls + x.shell)),
    cycles: mean(t.map((x) => x.cycles)),
    modelSeconds: mean(t.map((x) => x.modelMs / 1000)),
    toolSeconds: mean(t.map((x) => x.toolMs / 1000)),
    tokens: { input: mean(t.map((x) => x.input + x.cacheWrite)), cacheRead: mean(t.map((x) => x.cacheRead)), output: mean(t.map((x) => x.output)) },
    usd: t.length ? Math.round(10_000 * t.reduce((n, x) => n + (x.usd ?? 0), 0)) / 10_000 : null,
  };
}

/** The score split by how each chore was really done: a chore done in the terminal says nothing about app control. */
export const scoresByHow = (rows: Measured[]) => ({
  all: score(rows),
  ...Object.fromEntries((['native', 'terminal', 'hybrid', 'none'] as const).flatMap((how) => {
    const of = rows.filter((r) => r.how === how);
    return of.length ? [[how, score(of)]] : [];
  })),
});

const TICK_MS = 10;
/**
 * The processor time and memory of FriedLiver's own processes (Linux): this one, which is the editor's side, and those
 * whose command line has one of `marks` (its helper, its tool server). Never the apps or the model's client. The time
 * of one that ended is kept as last seen, so a little of its end is missing.
 */
export class Meter {
  private readonly seen = new Map<string, number>();
  private peak = 0;
  private timer: NodeJS.Timeout | undefined;
  private own = process.cpuUsage();
  constructor(private readonly marks: string[]) {}

  private look(): void {
    let kb = process.memoryUsage().rss / 1024;
    for (const pid of readdirSync('/proc').filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid)) {
      try {
        const line = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
        if (!this.marks.some((m) => line.includes(m))) continue;
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
        const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        this.seen.set(`${pid}-${f[19]}`, (Number(f[11]) + Number(f[12])) * TICK_MS);
        kb += Number(/^VmRSS:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0);
      } catch {
        // It ended meanwhile.
      }
    }
    this.peak = Math.max(this.peak, kb);
  }

  start(): void {
    if (process.platform !== 'linux') return;
    this.seen.clear();
    this.peak = 0;
    this.look();
    this.before = new Map(this.seen);
    this.own = process.cpuUsage();
    this.timer = setInterval(() => this.look(), 500);
  }
  private before = new Map<string, number>();

  /** Milliseconds of processor time since `start`, the helpers' and this process's apart, and the most memory at once. */
  stop(): { helperCpuMs: number; editorCpuMs: number; peakMb: number } | undefined {
    if (!this.timer) return undefined;
    this.look();
    clearInterval(this.timer);
    this.timer = undefined;
    const own = process.cpuUsage(this.own);
    return { helperCpuMs: [...this.seen].reduce((n, [k, v]) => n + v - (this.before.get(k) ?? 0), 0), editorCpuMs: Math.round((own.user + own.system) / 1000), peakMb: Math.round(this.peak / 1024) };
  }
}
