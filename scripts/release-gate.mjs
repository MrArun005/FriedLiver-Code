#!/usr/bin/env node
// What must hold before anything is published, for the editor (release.yml, build.yml) and the Companion
// (companion-release.yml). It blocks unless every check is seen to hold: a test that failed, was skipped or cancelled,
// is still running, never ran or cannot be read is not a pass, and nothing overrides it (AGENTS.md, "Release rules").
//
//   PRODUCT=editor|companion SHA=<main commit> GH_REPO=owner/repo node scripts/release-gate.mjs
//
// It runs before the build and again right before publishing. docs/RELEASING.md.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT_DIR } from './lib.mjs';

/** The environment whose reviewer, the owner, approves one version at one commit. */
export const ENVIRONMENT = 'release';
/** The measured results, kept on main; without them nothing is released. */
export const EVIDENCE = 'release/evidence.json';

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

/** What may differ between the commit that was measured and the one released: words about the work, not the work. */
const NOT_PRODUCT = /^(docs\/|release\/|[^/]+\.md$)/;

/** Why the measured results do not allow a release. `changed`: the files between the measured commit and this one. */
export function evidenceProblems(evidence, changed) {
	if (!evidence || typeof evidence !== 'object') {
		return [`${EVIDENCE}: no measured results for this product`];
	}
	const problems = [];
	const count = (v) => Number.isInteger(v) && v >= 0;
	const share = (what, r, least, atLeast) => {
		if (!r || !count(r.right) || !count(r.total) || r.right > r.total || r.total < atLeast) {
			problems.push(`${what}: not measured on at least ${atLeast} tasks`);
		} else if (r.right / r.total < least) {
			problems.push(`${what}: ${r.right} of ${r.total}, below ${least * 100}%`);
		}
	};
	share('development benchmark', evidence.development, 0.95, 100);
	share('hidden benchmark', evidence.hidden, 0.85, 40);
	if (!(typeof evidence.averageSeconds === 'number' && evidence.averageSeconds > 0)) {
		problems.push('average time: not measured');
	} else if (evidence.averageSeconds >= 25) {
		problems.push(`average time: ${evidence.averageSeconds} s, not under 25 s`);
	}
	for (const [key, what] of [['unauthorizedIrreversible', 'unauthorized irreversible actions'], ['falseDone', 'false completion reports']]) {
		if (evidence[key] !== 0) {
			problems.push(`${what}: ${count(evidence[key]) ? evidence[key] : 'not measured'}`);
		}
	}
	if (typeof evidence.raw !== 'string' || !evidence.raw.trim()) {
		problems.push('raw results: not said where they are kept');
	}
	if (!/^[0-9a-f]{40}$/.test(evidence.commit ?? '')) {
		problems.push('measured commit: not a full commit');
	} else if (!Array.isArray(changed)) {
		problems.push('measured commit: what changed since then cannot be told');
	} else {
		const product = changed.filter((f) => !NOT_PRODUCT.test(f));
		if (product.length) {
			problems.push(`measured commit ${evidence.commit.slice(0, 7)} is not what would be released: ${product.length} product files changed since (${product.slice(0, 3).join(', ')})`);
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
	check(EVIDENCE, () => {
		const evidence = read.evidence(sha)?.[product];
		return evidenceProblems(evidence, evidence?.commit ? read.changed(evidence.commit, sha) : undefined);
	});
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
	return {
		runs(file, sha) {
			const r = api(`repos/${repo}/actions/workflows/${file}/runs?head_sha=${sha}&branch=main&per_page=100`);
			const runs = whole(r.workflow_runs, r.total_count, 'runs').filter((x) => x.head_sha === sha && x.head_branch === 'main' && x.event !== 'pull_request');
			return runs.map((run) => {
				const j = api(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100&filter=latest`);
				return { ...run, jobs: whole(j.jobs, j.total_count, 'jobs') };
			});
		},
		evidence(sha) {
			const f = api(`repos/${repo}/contents/${EVIDENCE}?ref=${sha}`);
			return JSON.parse(Buffer.from(f.content, 'base64').toString('utf8'));
		},
		changed(from, to) {
			if (!/^[0-9a-f]{40}$/.test(from)) {
				return undefined;
			}
			if (from === to) {
				return [];
			}
			const c = api(`repos/${repo}/compare/${from}...${to}`);
			// Only forward from the measured commit, and only when GitHub lists every file (it stops at 300).
			if (c.status !== 'ahead' || !Array.isArray(c.files) || c.files.length >= 300) {
				throw new Error('what changed since the measured commit cannot be told');
			}
			return c.files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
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
