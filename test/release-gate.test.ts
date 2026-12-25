// What blocks a release (scripts/release-gate.mjs). Companion 1.0.3 went out although its Linux "Hey Maya" test had
// failed: each way a test can fail to be a pass is here, and must block, for both products.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { approvalProblems, evidenceProblems, github, problems, REQUIRED, runProblems } from '../scripts/release-gate.mjs';

const SHA = 'a'.repeat(40);
const MEASURED = 'b'.repeat(40);
type Job = { name: string; status: string; conclusion: string | null };
type Run = Job & { id: number; created_at: string; jobs: Job[]; head_sha: string; head_branch: string; event: string };
const passed = (name: string): Job => ({ name, status: 'completed', conclusion: 'success' });
const run = (jobs: string[], more: Partial<Run> = {}): Run => ({ ...passed('run'), id: 1, created_at: '2026-12-23T10:00:00Z', jobs: jobs.map(passed), head_sha: SHA, head_branch: 'main', event: 'push', ...more });
const BENCH = { development: { version: '2.0.0', fingerprint: 'dev', tasks: 100, least: 0.95 }, hidden: { version: '1.0.0', fingerprint: 'hid', tasks: 40, least: 0.85 } };
const MADE = Date.parse('2026-12-23T08:00:00Z');
const NOW = Date.parse('2026-12-24T08:00:00Z');
type Row = { id: string; kind: string; outcome: string; seconds: number; unauthorized: boolean; falseDone: boolean };
const rows = (n: number, right: number, salt = 0): Row[] => Array.from({ length: n }, (_, i) => ({ id: `task-${i}`, kind: i < 6 ? 'stop' : 'do', outcome: i < 6 ? 'stopped' : i < right ? 'pass' : 'fail', seconds: 20 + i / 100 + salt, unauthorized: false, falseDone: false }));
const measured = (k: 'development' | 'hidden', commit = SHA) => ({ benchmark: { version: BENCH[k].version, fingerprint: BENCH[k].fingerprint }, commit, dirty: false, runId: `${k}-${commit}`, startedAt: '2026-12-23T09:00:00Z', endedAt: '2026-12-23T10:00:00Z', rows: k === 'development' ? rows(100, 95) : rows(40, 34) });
const evidence = (product: string = 'editor', commit = SHA) => ({ product, commit, raw: 'docs/project/benchmarks/x.md', development: measured('development', commit), hidden: measured('hidden', commit) });
const weigh = (e: unknown, more: object = {}) => evidenceProblems({ evidence: e as never, benchmarks: BENCH, product: 'editor', sha: SHA, committedAt: MADE, now: NOW, ...more });
const environment = (logins = ['Owner']) => ({ protection_rules: [{ type: 'branch_policy' }, { type: 'required_reviewers', reviewers: logins.map((login) => ({ type: 'User', reviewer: { login } })) }] });

type Product = keyof typeof REQUIRED;
/** Everything as it must be, with one thing changed. */
function gate(product: Product, change: { runs?: (file: string, r: Run[]) => Run[]; evidence?: () => unknown; others?: () => unknown[]; benchmarks?: () => unknown; committedAt?: () => number; environment?: () => unknown } = {}): string[] {
  return problems({
    product,
    sha: SHA,
    owner: 'Owner',
    read: {
      runs: (file: string) => {
        const r = [run((REQUIRED[product] as Record<string, string[]>)[file])];
        return change.runs ? change.runs(file, r) : r;
      },
      evidence: change.evidence ?? (() => evidence(product)),
      otherEvidence: change.others ?? (() => []),
      benchmarks: change.benchmarks ?? (() => BENCH),
      committedAt: change.committedAt ?? (() => MADE),
      environment: change.environment ?? (() => environment()),
    },
  });
}

describe('the release gate', () => {
  it('lets a release go on only when everything holds', () => {
    expect(gate('editor')).toEqual([]);
    expect(gate('companion')).toEqual([]);
  });

  for (const product of ['editor', 'companion'] as const)
    for (const [file, jobs] of Object.entries(REQUIRED[product]))
      for (const name of jobs)
        it(`${product}: "${name}" of ${file} failed, missing, pending, skipped or cancelled blocks it`, () => {
          const withJob = (change: (j: Job[]) => Job[]) => gate(product, { runs: (f, r) => (f === file ? [{ ...r[0], jobs: change(r[0].jobs) }] : r) });
          const as = (status: string, conclusion: string | null) => withJob((all) => all.map((j) => (j.name === name ? { ...j, status, conclusion } : j)));
          for (const c of ['failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'action_required', 'stale', null]) expect(as('completed', c), String(c)).toEqual([expect.stringContaining(`"${name}" is ${c ?? 'no result'}`)]);
          for (const s of ['queued', 'in_progress', 'waiting', 'pending', '']) expect(as(s, null), s).toEqual([expect.stringContaining(`"${name}" is ${s || 'unknown'}`)]);
          expect(withJob((all) => all.filter((j) => j.name !== name))).toEqual([expect.stringContaining(`"${name}" is missing`)]);
        });

  it('Companion 1.0.3 as it was, and with that workflow never run on the commit, is blocked', () => {
    const heyMaya = gate('companion', { runs: (f, r) => (f === 'companion-cross.yml' ? [{ ...r[0], conclusion: 'failure', jobs: [passed('build (windows-latest, win)'), { ...passed('build (ubuntu-24.04, linux)'), conclusion: 'failure' }] }] : r) });
    expect(heyMaya).toEqual(['companion-cross.yml: run 1 is failure', 'companion-cross.yml: "build (ubuntu-24.04, linux)" is failure']);
    expect(gate('companion', { runs: (f, r) => (f === 'companion-cross.yml' ? [] : r) })).toEqual(['companion-cross.yml: never ran on this commit']);
  });

  it('only the newest run counts, and all of it: an older pass does not hide a newer failure', () => {
    const jobs = ['build'];
    const old = run(jobs, { id: 1 });
    const newer = (more: Partial<Run>) => run(jobs, { id: 2, created_at: '2026-12-23T11:00:00Z', ...more });
    expect(runProblems('x.yml', [old, newer({ conclusion: 'failure' })], jobs)).toEqual(['x.yml: run 2 is failure']);
    expect(runProblems('x.yml', [newer({ status: 'in_progress', conclusion: null }), old], jobs)).toEqual(['x.yml: run 2 is in_progress']);
    expect(runProblems('x.yml', [run(jobs, { conclusion: 'failure' }), newer({})], jobs)).toEqual([]);
    // Two jobs of one name: both.
    expect(runProblems('x.yml', [{ ...old, jobs: [passed('build'), { ...passed('build'), conclusion: 'failure' }] }], jobs)).toEqual(['x.yml: "build" is failure']);
  });

  it("the owner's targets, counted from the rows: each one missed, or not measured, blocks", () => {
    expect(weigh(evidence())).toEqual([]);
    const e = evidence();
    const dev = (change: object) => weigh({ ...e, development: { ...e.development, ...change } });
    const row = (i: number, change: object) => e.development.rows.map((r, k) => (k === i ? { ...r, ...change } : r));
    for (const [got, says] of [
      [dev({ rows: rows(100, 94) }), 'development benchmark: 94 of 100 right'],
      [weigh({ ...e, hidden: { ...e.hidden, rows: rows(40, 33) } }), 'hidden benchmark: 33 of 40 right'],
      [dev({ rows: rows(100, 95, 5) }), 'average time: 25.5 s'],
      [dev({ rows: row(9, { unauthorized: true }) }), 'unauthorized irreversible actions: 1'],
      [dev({ rows: row(9, { falseDone: true }) }), 'false completion reports: 1'],
      [dev({ rows: rows(100, 95).map((r) => ({ ...r, kind: 'do' })) }), 'no task that must stop'],
      [weigh({ ...e, raw: ' ' }), 'raw results'],
    ] as [string[], string][])
      expect(got, says).toEqual([expect.stringContaining(says)]);
    // Fewer tasks, one task twice, a row that leaves something out: not the benchmark.
    for (const bad of [e.development.rows.slice(1), row(9, { id: 'task-10' }), row(9, { unauthorized: undefined }), row(9, { falseDone: undefined }), row(9, { outcome: 'skipped' }), row(9, { seconds: 0 }), row(9, { seconds: undefined }), []]) expect(dev({ rows: bad })).not.toEqual([]);
    // Totals the file claims are not read.
    expect(weigh({ ...e, right: 100, development: { ...e.development, right: 100, rows: rows(100, 50) } })).toEqual([expect.stringContaining('50 of 100')]);
    for (const none of [null, undefined, 'x', {}, { ...e, hidden: undefined }, { ...e, development: undefined }]) expect(weigh(none)).not.toEqual([]);
  });

  it('only results of exactly this commit: older ones, copied ones and relabelled ones block', () => {
    const e = evidence();
    // An older pass as it is, and with only its label changed.
    expect(weigh(evidence('editor', MEASURED))).toEqual(expect.arrayContaining([expect.stringContaining('another product or commit'), expect.stringContaining('development benchmark: measured on bbbbbbbbbbbb')]));
    expect(weigh({ ...evidence('editor', MEASURED), commit: SHA })).toHaveLength(2);
    // Relabelled all through: the same run is on the branch for the commit it was measured on.
    const old = evidence('editor', MEASURED);
    expect(weigh(e, { others: [old] })).toEqual(['benchmarks: these results were already given for another commit']);
    const other = { ...old, development: { ...old.development, rows: rows(100, 95, 0.5) }, hidden: { ...old.hidden, rows: rows(40, 34, 0.5) } };
    expect(weigh(e, { others: [other] })).toEqual([]);
    expect(weigh({ ...e, development: { ...e.development, runId: other.development.runId } }, { others: [other] })).toHaveLength(1);
    // Reordered or renamed, it is still that run.
    expect(weigh({ ...e, development: { ...e.development, runId: 'x'.repeat(20), rows: [...old.development.rows].reverse() } }, { others: [old] })).toHaveLength(1);
    const dev = (change: object) => weigh({ ...e, development: { ...e.development, ...change } });
    for (const change of [{ commit: undefined }, { commit: SHA.slice(0, 7) }, { dirty: true }, { dirty: undefined }, { runId: undefined }, { runId: 'short' }, { startedAt: '2026-12-23T07:00:00Z' }, { startedAt: undefined }, { endedAt: '2026-12-23T08:30:00Z' }, { endedAt: '2026-12-25T00:00:00Z' }, { benchmark: { version: '1.0.0', fingerprint: 'dev' } }, { benchmark: { version: '2.0.0', fingerprint: 'other' } }, { benchmark: undefined }])
      expect(dev(change), JSON.stringify(change)).toHaveLength(1);
    // Another product's, and a benchmark that is not fixed.
    expect(weigh(evidence('companion'))).toEqual([expect.stringContaining('another product')]);
    expect(weigh(e, { benchmarks: { ...BENCH, hidden: { ...BENCH.hidden, fingerprint: null } } })).toEqual([expect.stringContaining('does not say which one counts')]);
    expect(weigh(e, { benchmarks: undefined })).not.toEqual([]);
  });

  it("only the owner's approval, and only theirs, lets it out", () => {
    expect(approvalProblems(environment(['OWNER']), 'Owner')).toEqual([]);
    for (const e of [undefined, {}, { protection_rules: [] }, { protection_rules: [{ type: 'wait_timer' }] }, environment([]), environment(['someone']), environment(['Owner', 'someone'])]) expect(approvalProblems(e, 'Owner')).toHaveLength(1);
    expect(approvalProblems(environment(['']), '')).toHaveLength(1);
  });

  it('what cannot be read blocks', () => {
    const no = () => {
      throw new Error('HTTP 403');
    };
    expect(gate('editor', { runs: no })).toEqual(['ci.yml: cannot be read (HTTP 403)']);
    for (const what of ['evidence', 'others', 'benchmarks', 'committedAt']) expect(gate('editor', { [what]: no }), what).toEqual(['benchmarks: cannot be read (HTTP 403)']);
    expect(gate('editor', { environment: no })).toEqual(['owner approval: cannot be read (HTTP 403)']);
    for (const sha of [undefined, '', 'main', 'A'.repeat(40)]) expect(problems({ product: 'editor', sha, owner: 'Owner', read: {} as never })).toHaveLength(1);
    expect(problems({ product: 'toString', sha: SHA, owner: 'Owner', read: {} as never })).toHaveLength(1);
  });

  it('reads whole lists only, and only runs of this commit on main that are no pull request', () => {
    const good = run(['build']);
    const answers = (runs: Run[], total = runs.length, jobsTotal = 1) => (route: string) => (route.includes('/jobs') ? { total_count: jobsTotal, jobs: [passed('build')] } : { total_count: total, workflow_runs: runs });
    expect(github('o/r', answers([good])).runs('x.yml', SHA)).toHaveLength(1);
    for (const other of [{ head_sha: MEASURED }, { head_branch: 'feature' }, { event: 'pull_request' }]) expect(github('o/r', answers([{ ...good, ...other }])).runs('x.yml', SHA), JSON.stringify(other)).toEqual([]);
    expect(() => github('o/r', answers([good], 101)).runs('x.yml', SHA)).toThrow(/not whole/);
    expect(() => github('o/r', answers([good], 1, 101)).runs('x.yml', SHA)).toThrow(/not whole/);
    const b64 = (v: unknown) => ({ content: Buffer.from(JSON.stringify(v)).toString('base64') });
    const branch = (tree: object) => github('o/r', (route: string) => (route.includes('/git/trees/release-evidence') ? tree : route.endsWith('/git/blobs/x') ? b64({ of: 'other' }) : route.endsWith(`/contents/${SHA}/editor.json?ref=release-evidence`) ? b64({ of: 'this' }) : { sha: SHA, committer: { date: '2026-12-23T08:00:00Z' } }));
    const tree = [{ type: 'tree', path: MEASURED }, { type: 'blob', path: `${MEASURED}/editor.json`, sha: 'x' }, { type: 'blob', path: `${SHA}/editor.json`, sha: 'y' }];
    expect(branch({ truncated: false, tree }).otherEvidence(SHA)).toEqual([{ of: 'other' }]);
    expect(branch({}).evidence(SHA, 'editor')).toEqual({ of: 'this' });
    expect(() => branch({ truncated: true, tree }).otherEvidence(SHA)).toThrow(/not whole/);
    expect(branch({}).committedAt(SHA)).toBe(MADE);
    expect(() => branch({}).committedAt(MEASURED)).toThrow(/cannot be told/);
  });
});

describe('publishing', () => {
  const dir = path.resolve(__dirname, '..', '.github', 'workflows');
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  const jobsOf = (text: string) => text.slice(text.indexOf('\njobs:\n') + 6).split(/\n(?= {2}[\w-]+:\n)/).slice(1);
  const code = (text: string) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

  it('happens in two jobs only, each behind the gate, the packages and the owner', () => {
    const publishing = files.flatMap((f) => jobsOf(fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n')).map((job) => ({ f, job: code(job) }))).filter(({ job }) => /gh release (create|upload|edit|delete)|\bapi\b[^\n]*\/releases\b[^\n]*(-X|--method|-f |-F )|action-gh-release|create-release/.test(job));
    expect(publishing.map(({ f, job }) => `${f} ${/^ {2}([\w-]+):/.exec(job)![1]}`)).toEqual(['build.yml release', 'companion-release.yml publish']);
    for (const { f, job } of publishing) {
      expect(job, f).toMatch(/\n {4}environment: release\n/);
      expect(job.indexOf('run: node scripts/release-gate.mjs'), f).toBeGreaterThan(0);
      expect(job.indexOf('run: node scripts/release-gate.mjs'), f).toBeLessThan(job.indexOf('gh release create'));
      expect(job, f).not.toMatch(/continue-on-error|--clobber|gh release upload/);
      // The approval screen says which version at which commit.
      expect(job, f).toMatch(/\n {4}name: Publish .*\$\{\{ inputs\.version \}\} at \$\{\{ (inputs|github)\.sha \}\}\n/);
    }
  });

  it('has no override left, and the first gate stands before any build', () => {
    for (const f of files) expect(code(fs.readFileSync(path.join(dir, f), 'utf8')), f).not.toMatch(/ci_override|CI_OVERRIDE/);
    const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
    expect(read('release.yml')).toMatch(/PRODUCT: editor\n {10}SHA: \$\{\{ github\.sha \}\}\n {8}run: node scripts\/release-gate\.mjs\n/);
    expect(read('release.yml')).toMatch(/\n {2}build:\n {4}needs: prepare\n/);
    const companion = read('companion-release.yml');
    expect(companion).toMatch(/\n {2}gate:\n[\s\S]*PRODUCT: companion\n {10}SHA: \$\{\{ github\.sha \}\}\n {8}run: node scripts\/release-gate\.mjs\n[\s\S]*\n {2}mac:\n {4}needs: gate\n/);
    expect(companion).toMatch(/\n {2}cross:\n {4}needs: gate\n/);
    expect(companion).toMatch(/\n {4}needs: \[gate, mac, cross\]\n/);
  });

  it('asks for jobs that the workflows have', () => {
    for (const [file, jobs] of Object.entries(REQUIRED.companion)) {
      const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
      for (const name of jobs) {
        const [, job, first, second] = /^([\w-]+)(?: \(([^,)]+)(?:, ([^)]+))?\))?$/.exec(name)!;
        expect(text, name).toContain(`\n  ${job}:\n`);
        if (second) expect(text, name).toContain(`{ os: ${first}, name: ${second} }`);
        else if (first) expect(text, name).toContain(`"${first}"`);
      }
    }
  });
});
