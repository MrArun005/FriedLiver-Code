# Releasing

"Merge" means two clicks, no re-integration:

1. **Merge the green pull requests** into `main` (merge commit). To bring them
   up to date first, run **Actions → Update pull requests** by hand
   ([`update-prs.yml`](../.github/workflows/update-prs.yml), manual only): it merges
   `main` into each open pull request that is behind (a merge, never a rebase),
   runs CI on it, and comments on any that conflict, with the commands to fix it.
   CI on a pull request is Linux only (lint, typecheck, tests, extensions); the
   macOS and Windows tests run on the push to `main`, and step 2 needs that run
   green. A conflicting branch
   is fixed on the branch, before merging, not during a release.
2. **Actions → Release → Run workflow** on `main`
   ([`release.yml`](../.github/workflows/release.yml)), with **platforms** (default
   `windows,linux,mac`; see below). It refuses unless the release gate (below) holds,
   picks the next version (`v1.142.0-14` → `v1.142.0-15`; a new upstream version
   starts at `-1`), writes the notes (which platforms the release holds, then the
   titles of the pull requests merged since the last release that had them, grouped
   by `feat`/`fix`/`perf`/… prefix), builds those platforms with
   [`build.yml`](../.github/workflows/build.yml), installs and runs the packages,
   **waits for the owner to approve that version at that commit**, checks the gate
   once more, publishes the release (which
   creates the tag on that commit; a failed build leaves no tag) and then, when the
   Mac is in it, on a Mac downloads the DMG and zip and checks them against
   `SHA256SUMS.txt`, `codesign --verify --deep --strict` and the signing
   certificate's root hash. Any mismatch fails the run. This check (`verify`)
   runs whatever else in `build.yml` failed or timed out after publishing: the
   workbench screenshots (`shots`) are nice to have, the published files'
   checksums and signature are not. In `v1.142.0-28` (run 50672224108) `shots`
   hung until its 45-minute limit, `build` ended "cancelled" and `verify` was
   skipped; now a stuck screenshot step ends its theme after 150 s, the script
   after 15 minutes, the step after 20. With no release published (the build
   failed or was cancelled first) `verify` says so; it fails if `build` passed
   without a release.
3. **LINKS.md** (outside the repo, `~/code/FriedLiver-Code-design/LINKS.md`):
   `node scripts/update-links.mjs` reads GitHub's latest release with `gh` and adds
   its row to the Releases table (moving "live, latest" to it). `--file <path>` for
   another copy; a tag argument for a given release (give it for a release of only
   some platforms, which is never GitHub's latest).

The Companion: **Actions → Companion release** ([`companion-release.yml`](../.github/workflows/companion-release.yml)),
the same way: gate, build for all three systems, the owner's approval, the gate again, and all files published at once.

## The release gate

[`scripts/release-gate.mjs`](../scripts/release-gate.mjs), for the editor and the Companion, before the build and again
right before publishing. The rules are the owner's ([AGENTS.md](../AGENTS.md)). It has no override. All of this must hold
on the exact commit that is released:

| Check | Holds when |
|---|---|
| CI (`ci.yml`), every platform's jobs, whichever are released | The newest run on `main` of that commit, and each of `test` on Linux, Windows and the Mac, `extensions`, `extensions-windows` and `app-control-linux`, ended in "success" |
| The Companion also: `companion-cross.yml` (Windows; Linux with "Hey Maya") and `companion-app.yml` | The same. They run only when their files change: start them by hand on `main` first |
| Measured results: `<commit>/<product>.json` on the branch `release-evidence` | Measured on exactly this commit, with nothing uncommitted, after it was made, by the benchmarks that [`release/benchmarks.json`](../release/benchmarks.json) fixes. Counted by the gate from the rows: at least 95% of 100 development tasks, 85% of 40 hidden ones, under 25 s on average, no unauthorized irreversible action, no false "done". A run given for another commit too was copied, and blocks |
| The owner's approval | The environment `release` requires the repository's owner, and nobody else, as reviewer |

A test that failed, was skipped or cancelled, is still running, never ran or cannot be read blocks. So does an older pass
with a newer failure. Any change after the measurement, also of a document, is another commit and needs its own.

A run in the evidence says `benchmark` (version, fingerprint), `commit`, `dirty`, `runId`, `startedAt`, `endedAt` and
`rows`, one a task: `id`, `kind` (do, stop), `outcome` (pass, stopped, fail), `seconds`, `unauthorized`, `falseDone`. The
hidden run's ids are numbers, never the tasks' names. Its fingerprint is not in `release/benchmarks.json` yet: the
independent auditor gives it, and until then the gate blocks.

**Set up once, by the owner** (no agent can or may): Settings → Environments → New environment `release` → Required
reviewers: yourself, alone → leave "Prevent self-review" off (you start the release and approve it) → Deployment
branches: `main` only. Until then the gate blocks every release.

What this cannot stop: somebody who may write to the repository can still create a release by hand or through GitHub's
API, or change a workflow. The rules forbid it to every agent; protecting `main` (below) makes a changed workflow go
through a pull request. Whoever may write to
`release-evidence` can make results up: they are held to a commit and cannot be reused, but only a benchmark run by GitHub
itself, or the owner reading the raw results, shows that they are true.

Preview the version and notes locally: `node scripts/release.mjs` (prints them;
needs `gh`; `PLATFORMS=mac,linux` for a partial release).

## One platform at a time

A release may hold only some platforms, the others following in a later one. Run
**Release** with **platforms** set to them, e.g. `mac,linux` now and `windows` later. Each run gets the
next normal version (Mac and Linux as `-27`, Windows later as `-28`).

- **The gate** above asks for every platform's tests, also when only some platforms are released.
- **Build** ([`build.yml`](../.github/workflows/build.yml)): its `plan` job turns
  `platforms` into the build matrix; only those platforms are built, and only their
  per-OS checks run (the downloads probe on the Mac and Windows, the workbench
  shots on the Mac, the Windows install check on Windows, release.yml's Mac
  verify). Every chosen platform must build, or nothing is published.
- **Release**: only the chosen platforms' installers and portable apps, and a
  `SHA256SUMS.txt` over just those. The notes start with **This release: Mac and
  Linux.** Windows comes in a later release. They list everything since the last
  release that had all of the chosen platforms, so Windows at `-28` after a Mac and
  Linux `-27` also lists `-27`'s changes.
- **"Latest"**: a release is marked GitHub's *latest* only when it has every
  platform. Apps from before this change (`-26` and earlier) ask GitHub for the latest
  release only; a release without their platform's installer would offer them an
  update they can't install, so a partial release is never their latest and they
  stay on what they have until a release with every platform. Apps from this
  change on read the newest 30 releases and take the newest one with their own
  platform's files ([`updateCheck.ts`](../extensions/friedliver-agents/src/host/updateCheck.ts)
  `pickRelease`); with none they stay put and say they're up to date. So after a
  partial release:
  - people on the released platforms get the update (apps from this change on;
    older apps only once a release has every platform, or by downloading it);
  - people on the other platforms see nothing new and keep their version;
  - the Releases page shows the partial release on top; its notes say which
    platforms it has, and each platform's newest files are in the newest release
    that lists them. `release-check.yml` without a tag tests the newest release
    with its runner's installer; with a tag, a runner whose platform has no
    files in that release is skipped with a notice (its `plan` job,
    `scripts/platforms.mjs release-check`), so the Mac-only `-28` runs on the
    Mac alone instead of failing on Windows.

  To bring every app onto the new update check, the first release after this
  change is best a full one (`windows,linux,mac`).
- A pushed tag (`git push origin v1.142.0-N`) and a manual **Build FriedLiver** run
  build every platform unless their **platforms** input says otherwise. They publish nothing.

Limits: pull requests from forks are not updated. The workflow token may not
write `.github/workflows/`, so when `main` changes a workflow, branches get the
comment instead and are merged by hand (`git merge origin/main && git push`).

## Release check (after a release, by hand)

**Actions → Release check** ([`release-check.yml`](../.github/workflows/release-check.yml))
installs a published release as people do and runs the real-desktop suites inside
the installed app. What run 50678565502 (`v1.142.0-28`) taught it:

- **A release of some platforms**: a runner whose platform has no files in the
  given tag is skipped with a notice (above), not failed at the download.
- **The suites' `vitest`**: inside the installed app they run on a small stand-in
  ([`test/release/vitest.ts`](../extensions/friedliver-agents/test/release/vitest.ts)).
  It had no `.rejects` or `toThrow`, so the take-over tests'
  `await expect(typing).rejects.toThrow(/took over/)` failed with "Cannot read
  properties of undefined (reading 'toThrow')" and left the "Paused: the person
  took over" rejection unhandled. It now has `.rejects`, `.resolves` and
  `toThrow` as vitest has them, and
  [`test/releaseVitest.test.ts`](../extensions/friedliver-agents/test/releaseVitest.test.ts)
  fails when a suite calls a matcher the stand-in lacks.
- **The runner's own Local Network question (macOS)**: "Allow “hosted-compute-…”
  to find devices on local networks?" came up as the second suite started and
  stayed on top to the end, so FriedLiver refused every click under it (a system
  prompt is the person's): the screen-point, password, window and drawing checks
  failed on it, and the tables said the password stop was not held. The job now
  answers that one alert, Allow, by an accessibility press, for the whole job
  ([`test/release/runnerPrompt.sh`](../extensions/friedliver-agents/test/release/runnerPrompt.sh);
  what it answered: `logs/runner-prompt.log` in the artifact). What on the runner
  asks for local network access is not known.

## Branch protection (proposed, not applied)

Keeps `main` green: pull requests only (no direct pushes, also for admins), the
CI checks must pass on a branch that is up to date with `main`, no force pushes
or deletion. The owner decides; to apply:

```sh
gh api -X PUT repos/MrArun005/FriedLiver-Code/branches/main/protection --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["test (ubuntu-latest)", "test (macos-latest)", "test (windows-latest)", "extensions"]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
```

Undo: `gh api -X DELETE repos/MrArun005/FriedLiver-Code/branches/main/protection`.
With it on, a hand merge (`git merge … && git push origin main`) is refused; merge
through the pull request instead.
