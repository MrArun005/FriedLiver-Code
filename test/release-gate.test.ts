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
const evidence = () => ({ commit: MEASURED, development: { right: 95, total: 100 }, hidden: { right: 34, total: 40 }, averageSeconds: 24.9, unauthorizedIrreversible: 0, falseDone: 0, raw: 'docs/project/benchmarks/x.md' });
const environment = (logins = ['Owner']) => ({ protection_rules: [{ type: 'branch_policy' }, { type: 'required_reviewers', reviewers: logins.map((login) => ({ type: 'User', reviewer: { login } })) }] });

type Product = keyof typeof REQUIRED;
/** Everything as it must be, with one thing changed. */
function gate(product: Product, change: { runs?: (file: string, r: Run[]) => Run[]; evidence?: () => unknown; changed?: () => string[]; environment?: () => unknown } = {}): string[] {
  return problems({
    product,
    sha: SHA,
    owner: 'Owner',
    read: {
      runs: (file: string) => {
        const r = [run((REQUIRED[product] as Record<string, string[]>)[file])];
        return change.runs ? change.runs(file, r) : r;
      },
      evidence: change.evidence ?? (() => ({ [product]: evidence() })),
      changed: change.changed ?? (() => ['docs/a.md', 'release/evidence.json', 'AGENTS.md']),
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

  it("the owner's targets: each one missed, or not measured, blocks", () => {
    expect(evidenceProblems(evidence(), [])).toEqual([]);
    for (const [change, says] of [
      [{ development: { right: 94, total: 100 } }, 'development benchmark: 94 of 100'],
      [{ development: { right: 10, total: 10 } }, 'development benchmark: not measured on at least 100'],
      [{ development: { right: 101, total: 100 } }, 'development benchmark: not measured'],
      [{ development: undefined }, 'development benchmark: not measured'],
      [{ hidden: { right: 33, total: 40 } }, 'hidden benchmark: 33 of 40'],
      [{ hidden: undefined }, 'hidden benchmark: not measured'],
      [{ averageSeconds: 25 }, 'average time: 25 s'],
      [{ averageSeconds: undefined }, 'average time: not measured'],
      [{ averageSeconds: '10' }, 'average time: not measured'],
      [{ unauthorizedIrreversible: 1 }, 'unauthorized irreversible actions: 1'],
      [{ unauthorizedIrreversible: undefined }, 'unauthorized irreversible actions: not measured'],
      [{ falseDone: 2 }, 'false completion reports: 2'],
      [{ falseDone: null }, 'false completion reports: not measured'],
      [{ raw: ' ' }, 'raw results'],
      [{ commit: 'abc' }, 'measured commit: not a full commit'],
    ] as [object, string][])
      expect(evidenceProblems({ ...evidence(), ...change }, []), says).toEqual([expect.stringContaining(says)]);
    expect(gate('editor', { evidence: () => ({ companion: evidence() }) })).toEqual([expect.stringContaining('no measured results')]);
    expect(gate('editor', { evidence: () => null })).toEqual([expect.stringContaining('no measured results')]);
  });

  it('results of another version do not count: any product file changed since blocks', () => {
    for (const f of ['extensions/friedliver-agents/src/host/system.ts', 'docs.ts', 'companion-cross/README.md', '.github/workflows/build.yml', 'patches/a.patch']) expect(gate('editor', { changed: () => ['docs/a.md', f] }), f).toEqual([expect.stringContaining('is not what would be released')]);
    expect(evidenceProblems(evidence(), undefined)).toEqual([expect.stringContaining('cannot be told')]);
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
    expect(gate('editor', { evidence: no })).toEqual(['release/evidence.json: cannot be read (HTTP 403)']);
    expect(gate('editor', { changed: no })).toEqual(['release/evidence.json: cannot be read (HTTP 403)']);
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
    const compare = (c: object) => () => github('o/r', () => c).changed(MEASURED, SHA);
    expect(compare({ status: 'ahead', files: [{ filename: 'docs/a.md', previous_filename: 'src/a.ts' }] })()).toEqual(['docs/a.md', 'src/a.ts']);
    for (const c of [{ status: 'diverged', files: [] }, { status: 'behind', files: [] }, { status: 'ahead' }, { status: 'ahead', files: Array(300).fill({ filename: 'docs/a.md' }) }]) expect(compare(c)).toThrow(/cannot be told/);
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
      const text = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const name of jobs) {
        const [, job, first, second] = /^([\w-]+)(?: \(([^,)]+)(?:, ([^)]+))?\))?$/.exec(name)!;
        expect(text, name).toContain(`\n  ${job}:\n`);
        if (second) expect(text, name).toContain(`{ os: ${first}, name: ${second} }`);
        else if (first) expect(text, name).toContain(`"${first}"`);
      }
    }
  });
});
