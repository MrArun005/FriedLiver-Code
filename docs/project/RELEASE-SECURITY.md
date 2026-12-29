# Who can publish, and what stops it

Audited 2026-12-23. Facts were checked where it says so; the rest is how GitHub documents it.

## What this repository allows today

| Fact | Checked how |
|---|---|
| Agents act on GitHub as the owner's own account, with **admin** rights | `GET /repos/…`: `permissions.admin: true` |
| `main` is not protected; there are no rulesets for branches or tags | `GET …/branches/main/protection` (404), `GET …/rulesets` (empty) |
| There is no `release` environment | The gate read it in CI: 404 |
| This session may not create, edit or delete a release: refused | Tried on 2026-12-23, to add a warning: refused |
| This session may push branches, open pull requests and start workflows on any branch | Done on 2026-12-23 |
| This session cannot read or change environments, secrets, collaborators or Actions settings: refused | Read attempts: 403 |

The refusals are of the service this session runs in, not of the repository. An agent somewhere else that has the
owner's token is not held by them.

## Ways to publish, and what each one meets

| Way | What stops it | Shown by |
|---|---|---|
| Release workflow | The gate, twice, with no override; then the owner's approval | CI run 51390672179: blocked, nothing built |
| Companion release workflow | The same | CI run 51390676847: blocked, nothing built |
| `build.yml` by hand | It has no version, so its `release` job is skipped | CI run 51390667880 |
| `build.yml` by a pushed `v*` tag | The same condition: a tag gives no version | Tests only. No tag was pushed: this session may not |
| A failed, skipped, pending, missing or unreadable test | The gate | `test/release-gate.test.ts`; also run on Companion 1.0.3's own commit |
| Results of an older commit, relabelled, reordered or copied | The gate: exact commit, times after it, no run given twice | `test/release-gate.test.ts` |
| No evidence, not the fixed benchmark, too few tasks, claimed totals | The gate counts the rows itself | `test/release-gate.test.ts` |
| No owner approval, another reviewer, or one more | The gate: the owner alone | `test/release-gate.test.ts`; in CI the missing environment blocked |
| Changing a release that is out | Both publishing jobs refuse a version that exists | Workflow tests |

Each of 31 single changes that weaken the gate made a test fail.

## What is still open

1. **A changed workflow.** Whoever may push a branch can write a workflow there that publishes, and start it. No check in
   this repository can stop that, because it is the check that would be changed.
2. **By hand.** Whoever has the owner's token can create a release or a tag through GitHub, or change these settings.
3. **Made-up results.** Evidence is held to a commit and cannot be used twice, but it is written by whoever ran the
   benchmark. Only a run by GitHub itself, or the owner reading the raw results, shows that it is true.
4. **The hidden benchmark's fingerprint** is not in `release/benchmarks.json`. It must come from the independent auditor.
   Until then the gate blocks.
5. Three other shops than apple.com are informational in the real-stores test, and a price that Google does not show
   leaves the flight money stop untried in one scenario; the money stop itself is tested on every run elsewhere.

## What the owner needs to change, most important first

| # | Change | Where | Closes |
|---|---|---|---|
| 1 | Environment `release`: required reviewer yourself alone; deployment branch `main` only; "Prevent self-review" off; "Allow administrators to bypass" off | Settings → Environments | Publishing with no approval |
| 2 | Protect `main`: pull request needed, the checks must pass, no force push, no bypass | Settings → Rules → Rulesets → New branch ruleset | Changing the gate on `main` unseen |
| 3 | Protect the tags `v*` and `companion-v*`: restrict creations, updates and deletions; the only one who may bypass is a GitHub App made for releases | Settings → Rules → Rulesets → New tag ruleset | 1 and 2 above: a release needs its tag |
| 4 | That App: only "Contents: write" on this repository; its private key as a secret **of the `release` environment**, so that a job has it only after your approval | Settings → Developer settings → GitHub Apps | 1 above |
| 5 | Give agents an account or App of their own with "Write", not your admin account | The connection that Claude uses | 2 above: an admin can undo 1 to 4 |

After 3 and 4 the two publishing jobs must use the App's token instead of the workflow's: a small change, made and tested
once the App exists. Until 3 to 5 are done, open ways 1 and 2 are closed by the rules in AGENTS.md only.
