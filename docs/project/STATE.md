# Project state

Updated 2026-12-23, 22:00 IST. Facts are measured unless marked *estimate*. Rules: [AGENTS.md](../../AGENTS.md).

## Now

- **Phase A, step A.1 (risk decisions): open.** The work is on `feat/hears-and-finds`; the reviewed commit is `8b8a4aa`.
  The independent reviewer cleared the safety gate on it. It closes only when every platform passes on one commit; then
  the owner is asked before anything is merged to `main`.
- **`8b8a4aa` does not pass everywhere** (CI run 51375172001): on Windows "System control
  tests" and "The tester's real run" failed, "Exactly the app and the file" too; on Apple silicon
  "System control tests", "Action coverage suite" and "Exactly the app and the file" failed. Being investigated apart, on
  `wip/a1-platforms`. Passed:
  Linux, the safety tests on Windows, Intel and Apple silicon Macs, the extension's tests on Linux and Windows.
- **Release gate:** PR #112 (`chore/release-rules`), not merged without the owner's word. Benchmark runs that say their own
  commit, and the evidence made from them: `wip/bench-commit`, to go in with the benchmark's code.
- **Nothing is released** until every gate in AGENTS.md section 3 holds and the owner approves that version and commit.

## Roadmap

| Phase | What | State |
|---|---|---|
| A.1 | What a step risks, and an approval for exactly that step | Open: fails on Windows and Apple silicon desktops |
| A.2 | Harmless console commands (Octave) are not refused | Built on `wip/a2`, not merged |
| A.3 | No needless hand-offs to another agent, no 60 s waits | Built on `wip/a3`, not merged; not run with a live model |
| A.4 | No false "done"; answers shown on screen | Built on `wip/a4`, not merged |
| A.5 | Fewer needless approval cards | Not started |
| A, end | The 100 tasks, then the hidden benchmark once with an independent review | Not started |
| A+ | Maya's hands-free approval overlay | After A |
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
