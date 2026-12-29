#!/usr/bin/env node
// Which platforms a build or a release covers, for .github/workflows/build.yml and release.yml.
// A release may hold only some platforms; what must have passed first is release-gate.mjs's.
//
//   PLATFORMS=mac,linux node scripts/platforms.mjs plan    # build.yml: the build matrix and the per-OS jobs
//   TAG=v1.142.0-28 RUNNERS='["windows-latest","macos-latest"]' node scripts/platforms.mjs release-check
//                                                           # release-check.yml: the runners with files in that release
//
// Each writes to $GITHUB_OUTPUT (or prints). docs/RELEASING.md.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT_DIR, fail } from './lib.mjs';

/**
 * Every platform FriedLiver ships, in build order. `build`: build.yml's matrix entry.  `assets`: the release files of this platform (the updaters and release-check.yml
 * look for these names too).
 */
export const PLATFORMS = {
	windows: {
		label: 'Windows',
		build: { os: 'windows-latest', target: 'win32-x64', artifact: 'friedliver-fork-windows-x64' },
		probe: 'windows-latest',
		assets: [/^FriedLiverUserSetup-x64-.+\.exe$/, /^friedliver-fork-windows-x64\.zip$/],
	},
	mac: {
		label: 'Mac',
		build: { os: 'macos-latest', target: 'darwin-arm64', artifact: 'friedliver-fork-macos-arm64' },
		probe: 'macos-latest',
		assets: [/^FriedLiver-darwin-arm64-.+\.dmg$/, /^friedliver-fork-macos-arm64\.zip$/],
	},
	linux: {
		label: 'Linux',
		// 24.04, not ubuntu-latest: on 26.04 (dpkg 1.23) upstream's bundled dpkg-shlibdeps.pl dies in the .deb step
		// ("Can't use an undefined value as a HASH reference at Dpkg/Shlibs/SymbolFile.pm"). Lift when upstream's copy works there.
		build: { os: 'ubuntu-24.04', target: 'linux-x64', artifact: 'friedliver-fork-linux-x64' },
		probe: null,
		assets: [/^friedliver_.+_amd64\.deb$/, /^friedliver-fork-linux-x64\.tar\.gz$/],
	},
};

export const ALL = Object.keys(PLATFORMS);

/**
 * "mac,linux" (commas or spaces, any order, case ignored) -> ['mac', 'linux'] in build order. Throws on an unknown
 * name or none at all.
 */
export function parsePlatforms(text) {
	const words = String(text ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean);
	const unknown = words.filter((w) => !Object.hasOwn(PLATFORMS, w));
	if (unknown.length) {
		throw new Error(`unknown platform ${unknown.map((w) => JSON.stringify(w)).join(', ')}: choose from ${ALL.join(', ')}`);
	}
	if (!words.length) {
		throw new Error(`no platform chosen: choose one or more of ${ALL.join(', ')}`);
	}
	return ALL.filter((p) => words.includes(p));
}

/** What build.yml needs: the build matrix's include list, the downloads probe's runners, and a flag per platform. */
export function buildPlan(platforms) {
	return {
		platforms: platforms.join(','),
		include: platforms.map((p) => PLATFORMS[p].build),
		probe: platforms.map((p) => PLATFORMS[p].probe).filter(Boolean),
		all: ALL.every((p) => platforms.includes(p)),
		...Object.fromEntries(ALL.map((p) => [p, platforms.includes(p)])),
	};
}

/** "Mac and Linux", "Windows, Mac and Linux". */
function list(labels) {
	return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0];
}

/** The release notes' line about what this release holds. */
export function platformsLine(platforms) {
	const missing = ALL.filter((p) => !platforms.includes(p));
	const line = `**This release: ${list(platforms.map((p) => PLATFORMS[p].label))}.**`;
	return missing.length ? `${line} ${list(missing.map((p) => PLATFORMS[p].label))} ${missing.length > 1 ? 'come' : 'comes'} in a later release.` : line;
}

/** Whether a release's asset names include every file of `platform`. */
export function hasPlatform(assetNames, platform) {
	return PLATFORMS[platform].assets.every((re) => assetNames.some((name) => re.test(name)));
}

/** Whether a release has any file of `platform` at all (hasPlatform: all of them). */
export function hasAnyOf(assetNames, platform) {
	return PLATFORMS[platform].assets.some((re) => assetNames.some((name) => re.test(name)));
}

/** The platforms release-check.yml installs on, by runner label prefix. */
const CHECK_RUNNERS = { windows: 'windows', macos: 'mac' };

/**
 * release-check.yml: which of `runners` test the release. `assetNames`: the given tag's files, or null when no tag was
 * given (each runner then takes the newest release with its own installer). A runner whose platform has no file in
 * the tag is skipped, not failed: a release may hold only some platforms (v1.142.0-28 was the Mac's alone). A runner
 * with some of its platform's files still runs, and fails loudly if its installer is the one missing. Throws on a
 * runner that is not windows-* or macos-*.
 */
export function releaseCheckRunners(runners, assetNames) {
	const run = [];
	const skipped = [];
	for (const runner of runners) {
		const platform = CHECK_RUNNERS[String(runner).toLowerCase().split('-')[0]];
		if (!platform) {
			throw new Error(`release-check installs on windows-* and macos-* runners, not ${JSON.stringify(runner)}`);
		}
		if (assetNames === null || hasAnyOf(assetNames, platform)) {
			run.push(runner);
		} else {
			skipped.push({ runner, platform, label: PLATFORMS[platform].label });
		}
	}
	return { run, skipped };
}

function output(values) {
	const text = Object.entries(values).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}\n`).join('');
	if (process.env.GITHUB_OUTPUT) {
		fs.appendFileSync(process.env.GITHUB_OUTPUT, text);
	}
	process.stdout.write(text);
}

function gh(args) {
	const r = spawnSync('gh', args, { cwd: ROOT_DIR, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	if (r.status !== 0) {
		fail(`gh ${args.join(' ')} failed: ${r.stderr || r.error}`);
	}
	return r.stdout.trim();
}

/** PLATFORMS; without one (a pushed tag, a manual run) all are built. */
function chosen() {
	try {
		return parsePlatforms(process.env.PLATFORMS || ALL.join(','));
	} catch (err) {
		console.log(`::error::${err.message}`);
		return process.exit(1);
	}
}

/** build.yml's plan job. */
function plan() {
	const p = buildPlan(chosen());
	output({ ...p, include: JSON.stringify(p.include), probe: JSON.stringify(p.probe) });
}

/** release-check.yml's plan job: the runners (RUNNERS, a JSON list) that have something to test in TAG. */
function releaseCheck() {
	const tag = (process.env.TAG || '').trim();
	let runners;
	try {
		runners = JSON.parse(process.env.RUNNERS || '[]');
	} catch {
		fail(`RUNNERS is not a JSON list: ${process.env.RUNNERS}`);
	}
	if (!Array.isArray(runners) || !runners.length) {
		fail(`no runners: ${process.env.RUNNERS}`);
	}
	if (tag && !/^v\d/.test(tag)) {
		console.log(`::error::not an editor release: ${tag}`);
		process.exit(1);
	}
	const names = tag ? JSON.parse(gh(['release', 'view', tag, '--json', 'assets', '--jq', '[.assets[].name]'])) : null;
	let verdict;
	try {
		verdict = releaseCheckRunners(runners, names);
	} catch (err) {
		console.log(`::error::${err.message}`);
		return process.exit(1);
	}
	for (const s of verdict.skipped) {
		console.log(`::notice title=Nothing for ${s.label} in ${tag}::${tag} has no ${s.label} files, so ${s.runner} is skipped (a release may hold only some platforms).`);
	}
	if (!verdict.run.length) {
		console.log(`::notice::${tag} has nothing for ${runners.join(' or ')}: nothing to test.`);
	}
	output({ runners: JSON.stringify(verdict.run) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const command = process.argv[2];
	if (command === 'plan') {
		plan();
	} else if (command === 'release-check') {
		releaseCheck();
	} else {
		fail('usage: node scripts/platforms.mjs plan|release-check');
	}
}
