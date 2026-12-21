import { describe, expect, it } from 'vitest';
import { buildPlan, ciVerdict, hasAnyOf, hasPlatform, parsePlatforms, platformsLine, releaseCheckRunners, requiredCiJobs } from '../scripts/platforms.mjs';
import { latestTag, nextVersion, previousRelease, prsInRange, releaseNotes } from '../scripts/release.mjs';
import { summary, updateLinks } from '../scripts/update-links.mjs';

describe('release version', () => {
  const tags = ['v1.142.0-1', 'v1.142.0-10', 'v1.142.0-7', 'v1.141.0-3', 'v1.142.0', 'nightly', 'v1.142.0-x'];

  it('bumps the newest build of the pinned upstream version, numerically', () => {
    expect(nextVersion(tags, '1.142.0')).toBe('v1.142.0-11');
    expect(nextVersion(['v1.142.0'], '1.142.0')).toBe('v1.142.0-1');
  });

  it('starts a new upstream version at -1', () => {
    expect(nextVersion(tags, '1.143.0')).toBe('v1.143.0-1');
    expect(nextVersion([], '1.142.0')).toBe('v1.142.0-1');
  });

  it('refuses an upstream tag that is not X.Y.Z', () => {
    expect(() => nextVersion(tags, '1.142')).toThrow();
  });

  it('finds the newest release tag, ignoring other tags', () => {
    expect(latestTag(tags)).toBe('v1.142.0-10');
    expect(latestTag(['v1.141.0-3', 'v1.142.0-1', 'v1.99.0-9'])).toBe('v1.142.0-1');
    expect(latestTag(['nightly'])).toBeNull();
  });
});

describe('release notes', () => {
  it('keeps only pull requests merged in the release range', () => {
    const prs = [
      { number: 12, title: 'b', mergeCommit: { oid: 'bbb' } },
      { number: 9, title: 'a', mergeCommit: { oid: 'aaa' } },
      { number: 3, title: 'old', mergeCommit: { oid: 'old' } },
      { number: 5, title: 'no merge commit', mergeCommit: null },
    ];
    expect(prsInRange(prs, ['aaa', 'bbb', 'ccc']).map((p) => p.number)).toEqual([9, 12]);
  });

  it('groups titles by conventional-commit type, with scope and PR number', () => {
    const notes = releaseNotes({
      version: 'v1.142.0-8',
      previous: 'v1.142.0-7',
      repo: 'o/r',
      items: [
        { title: 'feat(index): Merkle tree', number: 4 },
        { title: 'fix: checkpoint same-second edit', number: 5 },
        { title: 'ui/next: tab logos', number: 6 },
        { title: 'chore(ci)!: release pipeline', number: 7 },
        { title: 'Merge release/v1.142.0-7 into main' },
      ],
    });
    expect(notes).toBe(
      [
        "## What's in 1.142.0-8",
        '',
        '**This release: Windows, Mac and Linux.**',
        '',
        '### Features',
        '',
        '- **index:** Merkle tree (#4)',
        '',
        '### Fixes',
        '',
        '- checkpoint same-second edit (#5)',
        '',
        '### Maintenance',
        '',
        '- **ci:** release pipeline (#7)',
        '',
        '### Other',
        '',
        '- ui/next: tab logos (#6)',
        '- Merge release/v1.142.0-7 into main',
        '',
        "The macOS app is signed with FriedLiver's self-signed certificate; check downloads against SHA256SUMS.txt.",
        '',
        '**Full Changelog**: https://github.com/o/r/compare/v1.142.0-7...v1.142.0-8',
        '',
      ].join('\n'),
    );
  });

  it('says so when there is nothing, and has no compare link for a first release', () => {
    const notes = releaseNotes({ version: 'v1.142.0-1', previous: null, repo: 'o/r', items: [] });
    expect(notes).toContain('No changes since the previous release.');
    expect(notes).not.toContain('Full Changelog');
  });

  it('says which platforms a partial release holds and which come later', () => {
    const notes = releaseNotes({ version: 'v1.142.0-27', previous: 'v1.142.0-26', repo: 'o/r', items: [], platforms: ['mac', 'linux'] });
    expect(notes.split('\n').slice(0, 4)).toEqual(["## What's in 1.142.0-27", '', '**This release: Mac and Linux.** Windows comes in a later release.', '']);
    expect(platformsLine(['windows'])).toBe('**This release: Windows.** Mac and Linux come in a later release.');
    expect(platformsLine(['windows', 'mac', 'linux'])).toBe('**This release: Windows, Mac and Linux.**');
  });
});

// Each platform is released on its own, as soon as its own CI is green (docs/RELEASING.md).
describe('release platforms', () => {
  it('reads the platforms in any order and spelling, in build order, and refuses unknown ones or none', () => {
    expect(parsePlatforms('windows,linux,mac')).toEqual(['windows', 'mac', 'linux']);
    expect(parsePlatforms(' Linux, MAC ')).toEqual(['mac', 'linux']);
    expect(parsePlatforms('mac mac')).toEqual(['mac']);
    expect(() => parsePlatforms('mac,macos')).toThrow(/unknown platform "macos"/);
    expect(() => parsePlatforms('')).toThrow(/no platform chosen/);
    expect(() => parsePlatforms(' , ')).toThrow(/no platform chosen/);
    expect(() => parsePlatforms(undefined)).toThrow(/no platform chosen/);
  });

  it('builds only the chosen platforms, with the runners, targets and artifact names as before', () => {
    expect(buildPlan(['windows', 'mac', 'linux'])).toEqual({
      platforms: 'windows,mac,linux',
      include: [
        { os: 'windows-latest', target: 'win32-x64', artifact: 'friedliver-fork-windows-x64' },
        { os: 'macos-latest', target: 'darwin-arm64', artifact: 'friedliver-fork-macos-arm64' },
        { os: 'ubuntu-24.04', target: 'linux-x64', artifact: 'friedliver-fork-linux-x64' },
      ],
      probe: ['windows-latest', 'macos-latest'],
      all: true,
      windows: true,
      mac: true,
      linux: true,
    });
    const macLinux = buildPlan(['mac', 'linux']);
    expect(macLinux.include.map((m) => m.target)).toEqual(['darwin-arm64', 'linux-x64']);
    expect(macLinux.probe).toEqual(['macos-latest']);
    expect([macLinux.all, macLinux.windows, macLinux.mac, macLinux.linux]).toEqual([false, false, true, true]);
    expect(buildPlan(['linux']).probe).toEqual([]);
  });

  it('needs the CI jobs of the chosen platforms and the shared extensions job', () => {
    expect(requiredCiJobs(['mac', 'linux'])).toEqual(['test (macos-latest)', 'test (ubuntu-latest)', 'extensions']);
    expect(requiredCiJobs(['windows'])).toEqual(['test (windows-latest)', 'extensions-windows', 'extensions']);
  });

  it('passes when one CI run has every required job green, whatever the other platforms did', () => {
    const job = (name: string, conclusion: string, status = 'completed') => ({ name, conclusion, status });
    const macFailed = {
      databaseId: 2,
      jobs: [job('test (ubuntu-latest)', 'success'), job('test (windows-latest)', 'success'), job('extensions-windows', 'success'), job('test (macos-latest)', 'failure'), job('extensions', 'success')],
    };
    expect(ciVerdict([macFailed], requiredCiJobs(['windows', 'linux']))).toMatchObject({ ok: true, run: 2 });
    expect(ciVerdict([macFailed], requiredCiJobs(['mac', 'linux']))).toEqual({
      ok: false,
      run: 2,
      detail: 'test (macos-latest): failure, test (ubuntu-latest): success, extensions: success',
    });
    // Windows still running: Mac and Linux can go now.
    const running = { databaseId: 3, jobs: [job('test (ubuntu-latest)', 'success'), job('test (macos-latest)', 'success'), job('extensions', 'success'), job('test (windows-latest)', '', 'in_progress')] };
    expect(ciVerdict([running], requiredCiJobs(['mac', 'linux']))).toMatchObject({ ok: true, run: 3 });
    expect(ciVerdict([running], requiredCiJobs(['windows'])).detail).toBe('test (windows-latest): in_progress, extensions-windows: missing, extensions: success');
    // A skipped job is not a pass (extensions skipped: the old CI, or a coverage-only run).
    const skipped = { databaseId: 4, jobs: [job('test (ubuntu-latest)', 'success'), job('extensions', 'skipped')] };
    expect(ciVerdict([skipped], requiredCiJobs(['linux'])).ok).toBe(false);
    // Any run of the commit counts (a manual run after the push run was cancelled).
    expect(ciVerdict([skipped, running], requiredCiJobs(['linux']))).toMatchObject({ ok: true, run: 3 });
    expect(ciVerdict([], requiredCiJobs(['linux']))).toEqual({ ok: false, run: null, detail: 'no CI run' });
  });

  it('knows each platform by its installer and portable app', () => {
    const all = ['FriedLiver-darwin-arm64-1.142.0.dmg', 'friedliver-fork-macos-arm64.zip', 'FriedLiverUserSetup-x64-1.142.0.exe', 'friedliver-fork-windows-x64.zip', 'friedliver_1.142.0-1797768573_amd64.deb', 'friedliver-fork-linux-x64.tar.gz', 'SHA256SUMS.txt'];
    for (const p of ['windows', 'mac', 'linux']) expect(hasPlatform(all, p), p).toBe(true);
    expect(hasPlatform(['FriedLiver-darwin-arm64-1.142.0.dmg'], 'mac')).toBe(false);
    expect(hasPlatform(['friedliver-companion_1.0.0_amd64.deb', 'friedliver-fork-linux-x64.tar.gz'], 'linux')).toBe(false);
  });

  it('checks a release only on the runners whose platform it has files for (release-check.yml)', () => {
    const runners = ['windows-latest', 'macos-latest'];
    // v1.142.0-28, the Mac's alone (run 50678565502 failed on Windows for want of an installer).
    const macOnly = ['FriedLiver-darwin-arm64-1.142.0.dmg', 'friedliver-fork-macos-arm64.zip', 'SHA256SUMS.txt'];
    expect(releaseCheckRunners(runners, macOnly)).toEqual({ run: ['macos-latest'], skipped: [{ runner: 'windows-latest', platform: 'windows', label: 'Windows' }] });
    expect(hasAnyOf(macOnly, 'windows')).toBe(false);
    // Every platform: both run.
    const all = [...macOnly, 'FriedLiverUserSetup-x64-1.142.0.exe', 'friedliver-fork-windows-x64.zip'];
    expect(releaseCheckRunners(runners, all)).toEqual({ run: runners, skipped: [] });
    // Linux only: nothing to check on either; any version of a runner label is placed by its prefix.
    expect(releaseCheckRunners(['windows-2025', 'macos-15'], ['friedliver_1.142.0-1_amd64.deb', 'SHA256SUMS.txt']).run).toEqual([]);
    // Some of a platform's files: it runs, so a missing installer fails loudly there rather than being skipped.
    expect(releaseCheckRunners(['windows-latest'], ['friedliver-fork-windows-x64.zip']).run).toEqual(['windows-latest']);
    // No tag given: each runner takes the newest release with its own installer.
    expect(releaseCheckRunners(runners, null)).toEqual({ run: runners, skipped: [] });
    expect(() => releaseCheckRunners(['ubuntu-latest'], null)).toThrow(/windows-\* and macos-\* runners, not "ubuntu-latest"/);
  });

  it("starts the notes at the last release that had every one of this release's platforms", () => {
    const files = {
      windows: ['FriedLiverUserSetup-x64-1.142.0.exe', 'friedliver-fork-windows-x64.zip'],
      mac: ['FriedLiver-darwin-arm64-1.142.0.dmg', 'friedliver-fork-macos-arm64.zip'],
      linux: ['friedliver_1.142.0-1_amd64.deb', 'friedliver-fork-linux-x64.tar.gz'],
    };
    const rel = (tag: string, platforms: (keyof typeof files)[], over = {}) => ({ tag, draft: false, prerelease: false, assets: [...platforms.flatMap((p) => files[p]), 'SHA256SUMS.txt'], ...over });
    const releases = [
      rel('v1.142.0-30', ['windows', 'mac', 'linux'], { draft: true }),
      rel('v1.142.0-29', ['windows'], { prerelease: true }),
      rel('v1.142.0-27', ['mac', 'linux']),
      rel('companion-v1.0.0', []),
      rel('v1.142.0-26', ['windows', 'mac', 'linux']),
      rel('v1.142.0-9', ['windows', 'mac', 'linux']),
    ];
    // Windows after a Mac and Linux -27: since -26, so Windows people read -27's changes too.
    expect(previousRelease(releases, ['windows'])).toBe('v1.142.0-26');
    expect(previousRelease(releases, ['mac'])).toBe('v1.142.0-27');
    expect(previousRelease(releases, ['mac', 'linux'])).toBe('v1.142.0-27');
    expect(previousRelease(releases, ['windows', 'mac', 'linux'])).toBe('v1.142.0-26');
    expect(previousRelease([rel('v1.142.0-27', ['mac'])], ['windows'])).toBeNull();
  });
});

describe('LINKS.md update', () => {
  const links = [
    '# links',
    '',
    'Updated 2026-10-01. One place.',
    '',
    '## Releases',
    '| Version | What | Link |',
    '|---|---|---|',
    '| v1.142.0-7 | index | https://x/v1.142.0-7 (live, latest, signed with own cert; 2026-10-18) |',
    '',
    '## Design',
  ].join('\n');
  const release = {
    tagName: 'v1.142.0-8',
    url: 'https://x/v1.142.0-8',
    publishedAt: '2026-10-19T10:00:00Z',
    commit: '0123456789abcdef0123456789abcdef01234567',
    previous: 'v1.142.0-7',
    body: "## What's in 1.142.0-8\n\n### Features\n\n- **index:** Merkle tree (#4)\n- **Mic** — a visualizer\n\n**Full Changelog**: x",
  };

  it('appends the release, moves "live, latest" to it and sets the date', () => {
    const out = updateLinks(links, release, '2026-10-19');
    const lines = out.split('\n');
    expect(lines[2]).toBe('Updated 2026-10-19. One place.');
    expect(lines[7]).toBe('| v1.142.0-7 | index | https://x/v1.142.0-7 (signed with own cert; 2026-10-18) |');
    expect(lines[8]).toBe(
      '| v1.142.0-8 | index: Merkle tree, Mic | https://x/v1.142.0-8 (live, latest, signed with own cert; 2026-10-19; tag v1.142.0-8 on main 0123456 ; compare https://github.com/MrArun005/FriedLiver-Code/compare/v1.142.0-7...v1.142.0-8) |',
    );
    expect(lines[9]).toBe('');
  });

  it('leaves a release that is already listed alone', () => {
    const once = updateLinks(links, release, '2026-10-19');
    expect(updateLinks(once, release, '2026-10-20')).toBe(once);
  });

  it('summarises long notes within the limit', () => {
    expect(summary('- aaaa\n- bbbb\n- cccc', 12)).toBe('aaaa, bbbb, …');
    expect(summary('no bullets')).toBe('see release notes');
  });
});
