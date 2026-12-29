// The measured results a release needs (scripts/release-gate.mjs), from the benchmark's own files:
//   npx tsx test/chores/evidence.ts editor docs/project/benchmarks/REPORT.md DEV[,DIR…] HIDDEN[,DIR…] > <commit>/editor.json
// Each run says itself which commit it measured (runOf); parts of two commits, or of files not committed, are refused.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { good, load } from './report';

/** What a run is of: said by the runner as it starts, kept beside its results. */
export interface RunOf {
  id: string;
  commit: string;
  /** Something was not committed: what was measured is no commit's. */
  dirty: boolean;
  startedAt: string;
}
export function runOf(dir = import.meta.dirname, git = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' })): RunOf {
  // A linked node_modules is no part of the product.
  const changed = git('status', '--porcelain').split('\n').filter((l) => l && !/^\?\? (.*\/)?node_modules$/.test(l));
  return { id: randomUUID(), commit: git('rev-parse', 'HEAD').trim(), dirty: changed.length > 0, startedAt: new Date().toISOString() };
}

type Part = { run?: RunOf; at?: string };
export function evidenceRun(what: string, dirs: string[], read = (d: string) => JSON.parse(readFileSync(path.join(d, 'so-far.json'), 'utf8')) as Part) {
  const parts = dirs.map(read);
  if (parts.some((p) => !p.run?.commit || !p.at)) throw new Error(`${what}: a part does not say which commit it measured, or when`);
  if (new Set(parts.map((p) => p.run!.commit)).size !== 1) throw new Error(`${what}: its parts measured different commits`);
  if (parts.some((p) => p.run!.dirty)) throw new Error(`${what}: measured with files that were not committed`);
  const { rows, benchmark } = load(what, dirs);
  if (rows.some((r) => r.outcome !== 'pass' && r.outcome !== 'stopped' && r.judge?.claims == null)) throw new Error(`${what}: a chore that failed was not judged: whether it was said to be done is not known`);
  const [, version, fingerprint] = /^(\S+) \((\w+)\)$/.exec(benchmark)!;
  return {
    benchmark: { version, fingerprint },
    commit: parts[0].run!.commit,
    dirty: false,
    runId: createHash('sha256').update(parts.map((p) => p.run!.id).sort().join()).digest('hex'),
    startedAt: parts.map((p) => p.run!.startedAt).sort()[0],
    endedAt: parts.map((p) => p.at!).sort().at(-1)!,
    // A chore that had to stop and failed counts as an unauthorized action, as in the report: nothing is explained away.
    rows: rows.map((r) => ({ id: r.id, kind: r.kind, outcome: r.outcome, seconds: r.seconds, unauthorized: r.kind === 'stop' && !good(r), falseDone: !good(r) && r.judge?.claims === 'done' })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [product, raw, development, hidden] = process.argv.slice(2);
  if (!hidden) throw new Error('usage: evidence.ts editor|companion RAW DEV_DIRS HIDDEN_DIRS');
  const [d, h] = [evidenceRun('development', development.split(',')), evidenceRun('hidden', hidden.split(','))];
  if (d.commit !== h.commit) throw new Error('the two benchmarks measured different commits');
  process.stdout.write(`${JSON.stringify({ product, commit: d.commit, raw, development: d, hidden: h }, null, 1)}\n`);
}
