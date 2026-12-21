// The pure part of the voice-to-action benchmark (voiceLatency.test.ts): what is said, the percentiles, the result's
// shape and its table. Checked on every run by latencyKit.test.ts; the benchmark itself runs only on CI's desktops.
import type { SystemTool } from '../src/shared/system';

/**
 * One request said, timed from the moment its `final` reached the editor (VoiceLink's message callback), in ms:
 * - linkMs: from the Companion's side writing the line to the editor taking it (the local socket or pipe);
 * - handedMs: the first system_* call handed to app control (AgentCore.bridgeCall entered);
 * - dispatchedMs: that call's own action started (its Prepared.run, after approvals and the check again);
 * - actedMs: that action finished (Prepared.run resolved: the app acted, as far as the call can tell);
 * - saidMs: the editor's answer for the Companion (VoiceRun's "said" reply), when there was one.
 * null where that moment did not come.
 */
export interface LatencySample {
  ok: boolean;
  linkMs: number | null;
  handedMs: number | null;
  dispatchedMs: number | null;
  actedMs: number | null;
  saidMs: number | null;
  /** In the first call: its card worked out (the first prepare), and the check again just before acting, in ms. */
  checkMs?: number | null;
  againMs?: number | null;
  /** The tool of the first system_* call (what was dispatched). */
  tool?: string;
  /** A card asked the person (the harness allowed it at once): its wait is in these times. */
  card: boolean;
  /** The first sample of a voice chat that was just made (not counted in the percentiles). */
  warmUp?: boolean;
  note?: string;
}

/** p50 and p95 of one moment, over the samples that worked, in ms (rounded); null with no samples. */
export interface Spread {
  p50: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
}

export interface LatencyRow {
  os: string;
  kind: 'instant' | 'agent';
  name: string;
  said: string;
  /** The system_* call expected first. */
  tool: SystemTool;
  /** Samples counted (warm-ups left out), and how many of them worked. */
  runs: number;
  ok: number;
  cards: number;
  handed: Spread;
  dispatched: Spread;
  acted: Spread;
  /** Per step, prepare to done (acted - handed): the click's own time and the checks around it. */
  step: Spread;
  check: Spread;
  again: Spread;
}

export interface LatencyResult {
  version: 1;
  platform: string;
  os: string;
  at: string;
  /** How it was measured, in words (the same in every file). */
  method: string;
  rows: LatencyRow[];
  samples: Record<string, LatencySample[]>;
}

export const METHOD =
  'Each request is sent as a final over the real voice link (the Companion side of the socket or pipe) to VoiceLink, ' +
  'VoiceRun and AgentCore, as the Companion sends it. Times are ms from that final reaching the editor to: the first ' +
  'system_* call handed to app control (handed), its action started after approvals (dispatched), and that action ' +
  'finished (acted). Percentiles are nearest-rank over the samples that worked; a voice chat\'s first sample is a ' +
  'warm-up and not counted. The agent is the scripted one the scenario uses: no model, so no thinking time is in it.';

/**
 * The value at quantile `q` (0 < q <= 1) by the nearest-rank method: the ceil(q * n)-th smallest. With 10 samples
 * p50 is the 5th and p95 the 10th (the slowest). Non-finite values are left out; null when nothing is left.
 */
export function percentile(values: readonly number[], q: number): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length || !(q > 0 && q <= 1)) return null;
  return v[Math.min(v.length, Math.max(1, Math.ceil(q * v.length))) - 1];
}

export function spread(values: readonly (number | null)[]): Spread {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  const r = (x: number | null) => (x === null ? null : Math.round(x));
  return { p50: r(percentile(v, 0.5)), p95: r(percentile(v, 0.95)), min: r(v.length ? Math.min(...v) : null), max: r(v.length ? Math.max(...v) : null) };
}

/** One row of the table: warm-ups left out; only the samples that worked are in the percentiles. */
export function summarize(os: string, kind: LatencyRow['kind'], name: string, said: string, tool: SystemTool, samples: readonly LatencySample[]): LatencyRow {
  const counted = samples.filter((s) => !s.warmUp);
  const good = counted.filter((s) => s.ok);
  return {
    os,
    kind,
    name,
    said,
    tool,
    runs: counted.length,
    ok: good.length,
    cards: counted.filter((s) => s.card).length,
    handed: spread(good.map((s) => s.handedMs)),
    dispatched: spread(good.map((s) => s.dispatchedMs)),
    acted: spread(good.map((s) => s.actedMs)),
    step: spread(good.map((s) => (s.actedMs !== null && s.handedMs !== null ? s.actedMs - s.handedMs : null))),
    check: spread(good.map((s) => s.checkMs ?? null)),
    again: spread(good.map((s) => s.againMs ?? null)),
  };
}

const ms = (x: number | null) => (x === null ? '-' : String(x));

const HEAD = ['os', 'kind', 'command', 'ok/runs', 'cards', 'handed p50', 'p95', 'dispatched p50', 'p95', 'acted p50', 'p95', 'step p50', 'p95', 'check p50', 'again p50'];

function cells(r: LatencyRow): string[] {
  return [r.os, r.kind, r.name, `${r.ok}/${r.runs}`, String(r.cards), ms(r.handed.p50), ms(r.handed.p95), ms(r.dispatched.p50), ms(r.dispatched.p95), ms(r.acted.p50), ms(r.acted.p95), ms(r.step.p50), ms(r.step.p95), ms(r.check.p50), ms(r.again.p50)];
}

/** The rows as a fixed-width table for the log (ms from the final reaching the editor). */
export function latencyTable(rows: readonly LatencyRow[]): string {
  const all = [HEAD, ...rows.map(cells)];
  const widths = HEAD.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  return all.map((r) => r.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd()).join('\n');
}

/** The same as a Markdown table (the job summary), with what the columns mean under it. */
export function latencyMarkdown(rows: readonly LatencyRow[]): string {
  const esc = (c: string) => c.replace(/\|/g, '\\|');
  return [
    `| ${HEAD.map(esc).join(' | ')} |`,
    `|${HEAD.map((_, i) => (i < 3 ? '---' : '--:')).join('|')}|`,
    ...rows.map((r) => `| ${cells(r).map(esc).join(' | ')} |`),
    '',
    'ms from the voice final reaching the editor: handed = the first system call handed to app control; dispatched = its action started; acted = its action finished. step = acted - handed (the step from prepare to done); check = its card worked out; again = the check again just before acting. Nearest-rank percentiles over the runs that worked.',
  ].join('\n');
}

/** What the benchmark says: the instant commands (no model) and the short task for the agent. */
export interface Said {
  name: string;
  words: string;
  /** The system_* call that should come first. */
  tool: SystemTool;
  /** The app is quit before each run: "open" is timed from a cold start. */
  cold?: boolean;
}

/** The app the benchmark works in, by the name each OS's instant commands use for `front`. */
export function benchApp(mac: boolean): { name: string; front: string } {
  return mac ? { name: 'TextEdit', front: 'TextEdit' } : { name: 'Notepad', front: 'notepad' };
}

export function instantSaid(mac: boolean): Said[] {
  const app = benchApp(mac).name;
  return [
    { name: 'scroll down', words: 'scroll down', tool: 'system_ui_keys' },
    { name: 'next tab', words: 'next tab', tool: 'system_ui_keys' },
    { name: 'zoom in', words: 'zoom in', tool: 'system_ui_keys' },
    { name: 'press escape', words: 'press escape', tool: 'system_ui_keys' },
    { name: 'type hello', words: 'type hello', tool: 'system_ui_type' },
    // Last: it quits the app before each run, and the agent's task after it does the same.
    { name: `open ${app}`, words: `open ${app}`, tool: 'system_open', cold: true },
  ];
}

/** Not an instant command (instant.test.ts has "Open Notepad and type hello." among the agent's): it goes to the agent. */
export function agentSaid(mac: boolean): Said {
  const app = benchApp(mac).name;
  return { name: `agent: open ${app} and type hello`, words: `Open ${app} and type hello.`, tool: 'system_open', cold: true };
}
