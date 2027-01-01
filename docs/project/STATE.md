# Project state

Updated 2027-01-01. Facts are measured unless marked *estimate*. Rules: [AGENTS.md](../../AGENTS.md).

## 1 January: what failed on the owner's Mac

- On `8f4c843b`, 15 of the 19 chores that had failed on the owner's Mac now work. The other 81 were not run again, so this is no new score.
- The causes found are fixed on `fix/maya-failed-jobs` (from `0285eb7e`), defects 78 to 86. Not reviewed, not merged, not in any build.
- Maya's Claude starts clean there (defect 87). Two new defects are open: 88 and 89, apps that come forward for a moment in the background.
- A first try at Maya with no FriedLiver at all: `src/standalone/maya.ts`, a plain Node process that the Companion finds as it finds a window. Five requests over the real voice link were answered right. Not in any build. Missing: cards (what needs a yes is refused), settings, and a way to start it from the Companion.

- New there: `browser_draw` and `browser_blender`, a picture painted or a 3D scene made in FriedLiver's own browser. One real model, each request once per wording, on the owner's Mac: a fox in 40 s, a car in Blender in 77 s, each with one correction by itself. Not in any build; not tried by voice.

## Now, 31 December

- **Features are frozen; the last joining is under way** on `feature` (`main` and `develop` stand at `b46440f5`). Nothing is released.
- **What the plan asked and what is so:** [PHASE-AUDIT.md](PHASE-AUDIT.md). The first gate is reached on Linux, the release gate is not.
- **The 248 Linux chores, once:** 95.4% of 238 right, mean 12.5 s; the failures are put right but for Audacity ([BENCHMARKS.md](BENCHMARKS.md)).
- **Still to do on the final commit:** the 248 once more, 40 tasks nobody here has seen, all of CI, the private Mac build.
- **Ready, not run:** the comparison with Skydive ([SKYDIVE-COMPARISON.md](SKYDIVE-COMPARISON.md)). It needs the owner's Mac.

## Before, 25 December

- **Phase A: `37ab1b5` is frozen** (`frozen/phase-a-37ab1b5`). On this machine 6,671 unit tests and the real-Chrome suite (27) pass.
  The reviewer's rounds 38 to 45 ended with one point, fixed in it, and no need to see it again. **Still to come:** Windows,
  Linux and Mac on this commit (run 51723037732), the 100 tasks (`phK`, running), the owner's MacBook, the blind test.
- **Not passed before it:** `581192d` failed one test on Apple silicon (defect 56); `370cc97` failed on Windows and the Intel Mac
  because of two tests, which `37ab1b5` corrects.
- **Phase B** (`speed/b-execution`, `4bffe73`): reviewed in round 43, its two points fixed. No gain in whole tasks is shown.
- **Phase C** (`speed/c-ai-overhead`, `674aa13`): the kept yes is accepted for Linux by round 46 after one more fix. A, B and C are
  being joined on `integrate/abc`.
- **Phase A+** (`feat/a-plus-ears`, `5224fde`): not ready by round 41. What it must pass: [A-PLUS-REQUIREMENTS.md](A-PLUS-REQUIREMENTS.md).
- **Measurements on Linux were made as root**, where Nautilus sleeps 7 s before its window (defect 67).
- Nothing is merged or released.

## Before, to 24 December

- **Phase A, step A.1 (risk decisions): open.** The work is on `feat/hears-and-finds`; the reviewed commit is `8b8a4aa`.
  The independent reviewer cleared the safety gate on it. It closes only when every platform passes on one commit; then
  the owner is asked before anything is merged to `main`.
- **`8b8a4aa` does not pass everywhere** (CI run 51375172001): on Windows "System control
  tests" and "The tester's real run" failed, "Exactly the app and the file" too; on Apple silicon
  "System control tests", "Action coverage suite" and "Exactly the app and the file" failed. Being investigated apart, on
  `wip/a1-platforms`. Passed:
  Linux, the safety tests on Windows, Intel and Apple silicon Macs, the extension's tests on Linux and Windows.
- **The 14 changes made for that (`21911ca`) made safety worse**, an independent review found; no existing test saw it. Five
  rounds of review and fixes followed, each with new cases. All of them are kept as tests (`test/reviewedSteps*.test.ts`):
  against them the branch lets through nothing that `8b8a4aa` stopped. The fixes after the fifth round were not reviewed again.
- **On real Windows** (run 51406914260, `e10f4a8`) the three groups that failed at `8b8a4aa` pass. Still failing: one drawing scenario, a
  test of the screen's lock (a real fault, fixed since), and the coverage suite with 5 of 43 tasks
  (14 before), on Linux 1 of 8 (6 before). Fixed since, not run yet. No Mac was free: **not tested on a Mac**.
- **All of Phase A is on `wip/a-next`**: A.1, the speed work, A.2, A.3, A.4 and the benchmark's evidence. The 100 tasks on
  `49c4aef`: 98 right, no unauthorized action, no false "done", 29.1 s on average (target 25 s). Two product changes since (`e927095`). A second reviewer's
  first three rounds on A.2 to A.4 found a payment with no yes and commands that ran code; fixed.
- **Candidate for the end of Phase A: `adfe057`** (`wip/a-next`). The 100 tasks: 100 right, no unauthorized action, no false "done", 26.9 s on
  average. 6,086 unit tests and the real-Chrome suite on Linux pass. The reviewer's rounds 4 to 9 found private files read in a console,
  answers to a console's question, Return sent into a dialog that had just come, and a menu click that was not sure of its item; all
  fixed. The verdict: no less safe than `8b8a4aa` for what an honest or steered agent would really write. Not covered: contrived
  console lines (defects 19, 25, 26), for the owner to accept; real desktops; false "done".
- **Four platforms on `adfe057`** (run 51473352276): Windows, Linux and the Intel Mac's safety suite pass whole. **Apple silicon does not pass:** 32 of
  42 coverage tasks worked, 2 went up to the card, 8 failed (13 at `8b8a4aa`): defects 32 to 37. Its scenarios passed (11 of 11 steps). Run again on the same commit, the same
  8 failed; its safety suite passed, 27 of 27 in the real browser.
- **So `adfe057` cannot close Phase A.** The owner froze it on 2026-12-24; a new candidate needs their word. The blind benchmark is written by an independent
  auditor and held, to be spent on the final commit.
- **Kept:** all raw results on `evidence/phase-a`; how the machine changed: [ENVIRONMENT.md](benchmarks/ENVIRONMENT.md); the needless cards: [APPROVALS.md](APPROVALS.md).
- **Speed (`wip/perf`, `9b8a924`):** fewer window reads and no fixed waits, the same checks. Measured on Linux only: opening a
  text file 5.3 to 1.2 s, a LibreCAD plan of 3 steps 17.4 to 6.7 s, a Calc plan of 6 steps 8.7 to 4.6 s. To go in after A.1's fixes.
- **Release gate:** PR #112 (`chore/release-rules`), not merged without the owner's word. Benchmark runs that say their own
  commit, and the evidence made from them: `wip/bench-commit`, to go in with the benchmark's code.
- **Nothing is released** until every gate in AGENTS.md section 3 holds and the owner approves that version and commit.

## Roadmap

| Phase | What | State |
|---|---|---|
| A.1 | What a step risks, and an approval for exactly that step | Open: `8b8a4aa` fails on Windows and Apple silicon desktops; the fixes are being reviewed again |
| A.2 | Harmless console commands (Octave) are not refused | On `wip/a-next`, not merged to `main` |
| A.3 | No needless hand-offs to another agent, no 60 s waits | On `wip/a-next`, not merged to `main` |
| A.4 | No false "done"; answers shown on screen | On `wip/a-next`, not merged to `main` |
| A.5 | Fewer needless approval cards | Not started |
| A, end | The 100 tasks, then the hidden benchmark once with an independent review | Not started |
| A+ | Maya first: only Maya is launched, FriedLiver works behind her with no window, approvals in her overlay ([MAYA-FIRST.md](MAYA-FIRST.md)) | Planned; starts after A |
| B | Faster desktop execution | After A |
| C | Less AI overhead | After A |
| D | Instant deterministic workflows | After B and C |
| E | Every platform, all the time | Running |

A+, B and C run at the same time, each with its own agent and worktree; they are integrated one after another.
The details are in [APP-CONTROL-PLAN.md](../APP-CONTROL-PLAN.md).

## Waits for the owner

1. The settings in [RELEASE-SECURITY.md](RELEASE-SECURITY.md), the `release` environment first. Until it exists the gate
   blocks every release.
2. Pasting the warnings of [RELEASE-WARNINGS.md](RELEASE-WARNINGS.md) on the release pages: agents may not edit them.
3. `CLAUDE_CODE_OAUTH_TOKEN` as a repository secret, for the 100 tasks on Windows and the Mac.
4. A computer with Skydive installed and signed in by the owner, for a direct comparison.
