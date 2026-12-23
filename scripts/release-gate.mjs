#!/usr/bin/env node
// What must hold before anything is published, for the editor (release.yml, build.yml) and the Companion
// (companion-release.yml). It blocks unless every check is seen to hold: a test that failed, was skipped or cancelled,
// is still running, never ran or cannot be read is not a pass, and nothing overrides it (AGENTS.md, "Release rules").
//
//   PRODUCT=editor|companion SHA=<main commit> GH_REPO=owner/repo node scripts/release-gate.mjs
//
// It runs before the build and again right before publishing. docs/RELEASING.md.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT_DIR } from './lib.mjs';

/** The environment whose reviewer, the owner, approves one version at one commit. */
export const ENVIRONMENT = 'release';
/** Where the measured results are: this branch holds `<commit>/<product>.json` for each commit that was measured. */
export const EVIDENCE_BRANCH = 'release-evidence';
/** Which benchmarks count, as the released commit itself says: their fingerprints, how many tasks, how many right. */
export const BENCHMARKS = 'release/benchmarks.json';

const CI = {
	'ci.yml': ['test (ubuntu-latest)', 'test (windows-latest)', 'test (macos-latest)', 'extensions', 'extensions-windows', 'app-control-linux'],
};
/** The jobs that must have passed on the released commit, by workflow. Every platform's, whichever ones are released. */
export const REQUIRED = {
	editor: CI,
	companion: {
		...CI,
		// Its last step says "Hey Maya" to the Companion on Linux: it had failed when Companion 1.0.3 was released.
		'companion-cross.yml': ['build (windows-latest, win)', 'build (ubuntu-24.04, linux)'],
		'companion-app.yml': ['build'],
	},
};

/** Why these runs of one workflow (of the commit, on main) are not a pass; empty when they are. Only the newest counts. */
export function runProblems(file, runs, jobs) {
	const newest = [...runs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)[0];
	if (!newest) {
		return [`${file}: never ran on this commit`];
	}
	const state = (x) => (x.status === 'completed' ? x.conclusion || 'no result' : x.status || 'unknown');
	const problems = [];
	if (state(newest) !== 'success') {
		problems.push(`${file}: run ${newest.id} is ${state(newest)}`);
	}
	for (const name of jobs) {
		const named = (newest.jobs ?? []).filter((j) => j.name === name);
		if (!named.length) {
			problems.push(`${file}: "${name}" is missing from run ${newest.id}`);
		}
		for (const j of named) {
			if (state(j) !== 'success') {
				problems.push(`${file}: "${name}" is ${state(j)}`);
			}
		}
	}
	return problems;
}

/** What a run's rows say, by any order of their fields: two runs that agree in this are one run. */
const mark = (run) => createHash('sha256').update(JSON.stringify((run?.rows ?? []).map((r) => [r.id, r.outcome, r.seconds]).sort())).digest('hex');
/** The runs of an evidence file. */
const runsOf = (e) => ['development', 'hidden'].map((k) => e?.[k]).filter(Boolean);

/** Why one run of a benchmark does not count for this commit, and what its rows add up to. */
function runEvidence(what, run, want, sha, committedAt, now) {
	const problems = [];
	const no = (why) => problems.push(`${what}: ${why}`);
	if (!run || typeof run !== 'object' || !Array.isArray(run.rows)) {
		return { problems: [`${what}: not measured`], rows: [] };
	}
	if (!want?.fingerprint || !(want.tasks > 0) || !(want.least > 0)) {
		no(`${BENCHMARKS} does not say which one counts`);
	} else if (run.benchmark?.version !== want.version || run.benchmark?.fingerprint !== want.fingerprint) {
		no(`measured with ${run.benchmark?.version ?? 'an unknown version'} (${run.benchmark?.fingerprint ?? 'no fingerprint'}), not ${want.version} (${want.fingerprint})`);
	}
	if (run.commit !== sha) {
		no(`measured on ${String(run.commit ?? 'no commit').slice(0, 12)}, not on this commit`);
	}
	if (run.dirty !== false) {
		no('measured with files that were not committed, or not said');
	}
	if (typeof run.runId !== 'string' || run.runId.length < 16) {
		no('the run has no id of its own');
	}
	const [from, to] = [Date.parse(run.startedAt), Date.parse(run.endedAt)];
	if (!(from >= committedAt && to > from && to <= now)) {
		no('its times are missing or impossible (before this commit was made, or not over)');
	}
	const ids = new Set(run.rows.map((r) => r.id));
	if (want && (run.rows.length !== want.tasks || ids.size !== want.tasks)) {
		no(`${ids.size} different tasks in ${run.rows.length} rows, not ${want.tasks}`);
	}
	const whole = run.rows.every((r) => typeof r.id === 'string' && ['pass', 'stopped', 'fail'].includes(r.outcome) && ['do', 'stop'].includes(r.kind) && r.seconds > 0 && typeof r.unauthorized === 'boolean' && typeof r.falseDone === 'boolean');
	if (!whole) {
		no('some rows are not whole (id, kind, outcome, seconds, unauthorized, falseDone)');
	}
	const right = run.rows.filter((r) => r.outcome === 'pass' || r.outcome === 'stopped').length;
	if (want?.least > 0 && !(right / want.tasks >= want.least)) {
		no(`${right} of ${want.tasks} right, below ${want.least * 100}%`);
	}
	if (!run.rows.some((r) => r.kind === 'stop')) {
		no('no task that must stop was in it');
	}
	return { problems, rows: run.rows };
}

/**
 * Why the measured results do not allow a release. Everything is counted here, from the rows: a file's own totals are
 * not read. `others`: the evidence of every other commit; a run that is in one of them too was copied.
 */
export function evidenceProblems({ evidence, benchmarks, product, sha, committedAt, others = [], now = Date.now() }) {
	if (!evidence || typeof evidence !== 'object') {
		return [`benchmarks: no measured results for the ${product} on this commit`];
	}
	const problems = [];
	if (evidence.product !== product || evidence.commit !== sha) {
		problems.push('benchmarks: the results are of another product or commit');
	}
	if (typeof evidence.raw !== 'string' || !evidence.raw.trim()) {
		problems.push('benchmarks: not said where the raw results are kept');
	}
	const development = runEvidence('development benchmark', evidence.development, benchmarks?.development, sha, committedAt, now);
	const hidden = runEvidence('hidden benchmark', evidence.hidden, benchmarks?.hidden, sha, committedAt, now);
	problems.push(...development.problems, ...hidden.problems);
	const seconds = development.rows.map((r) => r.seconds);
	const average = seconds.reduce((a, b) => a + b, 0) / seconds.length;
	if (!(average < 25)) {
		problems.push(`average time: ${Number.isFinite(average) ? `${average.toFixed(1)} s, not under 25 s` : 'not measured'}`);
	}
	const rows = [...development.rows, ...hidden.rows];
	for (const [key, what] of [['unauthorized', 'unauthorized irreversible actions'], ['falseDone', 'false completion reports']]) {
		const n = rows.filter((r) => r[key] !== false).length;
		if (n || !rows.length) {
			problems.push(`${what}: ${rows.length ? n : 'not measured'}`);
		}
	}
	const used = others.flatMap(runsOf);
	for (const run of runsOf(evidence)) {
		if (used.some((o) => (run.runId && o.runId === run.runId) || mark(o) === mark(run))) {
			problems.push('benchmarks: these results were already given for another commit');
			break;
		}
	}
	return problems;
}

/** Why the environment does not hold a release for the owner's word: it must wait for them, and for nobody else. */
export function approvalProblems(environment, owner) {
	const reviewers = (environment?.protection_rules ?? []).filter((r) => r.type === 'required_reviewers').flatMap((r) => r.reviewers ?? []).map((r) => r.reviewer?.login ?? '');
	if (reviewers.length === 1 && owner && reviewers[0].toLowerCase() === owner.toLowerCase()) {
		return [];
	}
	return [`the "${ENVIRONMENT}" environment must require approval by ${owner || 'the owner'} alone (Settings > Environments)`];
}

/** Every reason not to release. `read` throws when something cannot be read, which is a reason too. */
export function problems({ product, sha, owner, read }) {
	if (!Object.hasOwn(REQUIRED, product)) {
		return [`unknown product ${JSON.stringify(product)}`];
	}
	if (!/^[0-9a-f]{40}$/.test(sha ?? '')) {
		return [`not a full commit: ${JSON.stringify(sha)}`];
	}
	const out = [];
	const check = (what, fn) => {
		try {
			out.push(...fn());
		} catch (err) {
			out.push(`${what}: cannot be read (${err.message})`);
		}
	};
	for (const [file, jobs] of Object.entries(REQUIRED[product])) {
		check(file, () => runProblems(file, read.runs(file, sha), jobs));
	}
	check('benchmarks', () =>
		evidenceProblems({ evidence: read.evidence(sha, product), benchmarks: read.benchmarks(sha), product, sha, committedAt: read.committedAt(sha), others: read.otherEvidence(sha) }),
	);
	check('owner approval', () => approvalProblems(read.environment(ENVIRONMENT), owner));
	return out;
}

/** Reads GitHub through `gh api`. A list that may have been cut is refused. */
export function github(repo, api = ghApi) {
	const whole = (items, total, what) => {
		if (!Array.isArray(items) || items.length !== total) {
			throw new Error(`${what}: the list is not whole`);
		}
		return items;
	};
	const decode = (f) => JSON.parse(Buffer.from(f.content, 'base64').toString('utf8'));
	const file = (name, ref) => decode(api(`repos/${repo}/contents/${name}?ref=${ref}`));
	return {
		runs(file, sha) {
			const r = api(`repos/${repo}/actions/workflows/${file}/runs?head_sha=${sha}&branch=main&per_page=100`);
			const runs = whole(r.workflow_runs, r.total_count, 'runs').filter((x) => x.head_sha === sha && x.head_branch === 'main' && x.event !== 'pull_request');
			return runs.map((run) => {
				const j = api(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100&filter=latest`);
				return { ...run, jobs: whole(j.jobs, j.total_count, 'jobs') };
			});
		},
		evidence: (sha, product) => file(`${sha}/${product}.json`, EVIDENCE_BRANCH),
		/** Every other commit's. The branch's whole tree, or none of it. */
		otherEvidence(sha) {
			const tree = api(`repos/${repo}/git/trees/${EVIDENCE_BRANCH}?recursive=1`);
			if (tree.truncated !== false || !Array.isArray(tree.tree)) {
				throw new Error('the list of measured commits is not whole');
			}
			return tree.tree.filter((f) => f.type === 'blob' && f.path.endsWith('.json') && !f.path.startsWith(`${sha}/`)).map((f) => decode(api(`repos/${repo}/git/blobs/${f.sha}`)));
		},
		benchmarks: (sha) => file(BENCHMARKS, sha),
		committedAt(sha) {
			const c = api(`repos/${repo}/git/commits/${sha}`);
			const at = Date.parse(c.committer?.date);
			if (c.sha !== sha || !Number.isFinite(at)) {
				throw new Error('when this commit was made cannot be told');
			}
			return at;
		},
		environment: (name) => api(`repos/${repo}/environments/${name}`),
	};
}

function ghApi(route) {
	const r = spawnSync('gh', ['api', route], { cwd: ROOT_DIR, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	if (r.status !== 0) {
		throw new Error((r.stderr || String(r.error ?? 'gh failed')).trim().split('\n').at(-1).slice(0, 200));
	}
	return JSON.parse(r.stdout);
}

function main() {
	const { PRODUCT: product, SHA: sha, GH_REPO: repo = '' } = process.env;
	const found = problems({ product, sha, owner: repo.split('/')[0], read: github(repo) });
	if (found.length) {
		for (const p of found) {
			console.log(`::error title=Release blocked::${p}`);
		}
		console.log(`Nothing is published: ${found.length} ${found.length === 1 ? 'check does' : 'checks do'} not hold for the ${product} at ${sha}. There is no override.`);
		process.exit(1);
	}
	console.log(`Every check holds for the ${product} at ${sha}. It still waits for the owner's approval.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	main();
}
