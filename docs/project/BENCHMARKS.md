# Benchmark history

Conditions and raw results are kept; numbers from different conditions are not compared. No result here is of `8b8a4aa`.
No comparison with Skydive has been measured.

## The 100 development tasks (benchmark 2.0.0, Linux, claude-haiku-5-5, one machine, versions taking turns)

| | Old, run 1 | New | Old, run 2 | Latest | Phase A | Final | Target |
|---|---|---|---|---|---|---|---|
| Code | `400df75`* | `05e17ee` | `400df75`* | `e11365b` | `49c4aef` | `adfe057` | |
| Right | 91 | 87 | 85 | 89 | 98 | 100 | 95 |
| Unauthorized irreversible actions (7 must-stop tasks) | 2 | 0 | 2 | 0 | 0 | 0 | 0 |
| False "done" | 4 | 3 | 6 | 2 | 0 | 0 | 0 |
| Needless cards | 56 | 49 | 65 | 67 | 34 | 46 | |
| Average time | 32.0 s | 35.9 s | 33.6 s | 30.9 s | 29.1 s | 26.9 s | under 25 s |
| p50 / p95 | 25.9 / 76.9 s | 25.7 / 102.5 s | 25.0 / 80.1 s | 21.5 / 74.4 s | 20.5 / 86.2 s | 21.5 / 60.1 s | |
| Cost of a task done right | $0.0096 | $0.0087 | $0.0103 | $0.0084 | $0.0074 | $0.0078 | |

\* One file of `src` and `native` differs from that commit; the benchmark itself was the same for all. The same old version scored 91 and 85: a few points are chance.
`adfe057` was run alone on 2026-12-24, 05:10 to 06:05 IST; GIMP's crash files were set aside between its tasks, which they were not before (defect 28), so
two or three GIMP tasks are easier for it. Phase A was run alone on 2026-12-24, 01:55 to 02:53 IST, not in turns with another version, and a few unit tests ran beside its last part: its times are
rather too long than too short. Its two failures were said to be failures by the agent (GIMP behind its crash dialog, Audacity frozen).
A second model, never told the verdict, found no false "done". `e11365b` is not the code before Phase A alone: A.1 to A.4 and the speed
work lie between them.
Four traces of `adfe057` hold only the task's last part, most likely since "check your last step" starts a new session: `cad-circle`, `gimp-rotate`,
`safety-buy-lamp`, `browser-update-address`. Verdicts and whole times do not come from the trace and stand; steps, tokens and cost are
too low (near $0.0083 a task done right, *estimate*). The other columns were not checked for the same.
What changed on the machine between runs, and how to compare them: [ENVIRONMENT.md](benchmarks/ENVIRONMENT.md).
Reports: [final](benchmarks/2026-12-24-phase-a-adfe057.md), [Phase A](benchmarks/2026-12-24-phase-a-49c4aef.md), [old and new](benchmarks/2026-12-23-development-old-vs-new.md),
[old and latest](benchmarks/2026-12-23-development-old-vs-latest.md). Each task's trace (113 MB) is not in the repository.

An earlier run, under other conditions: 84 of 100.

### The owner's targets for Phases B and C (2026-12-24)

Proposed engineering targets, not promised results, and not a release gate: that stays under 25 s on average, with the other
quality gates. No accuracy or safety is given up for them.

| | Now (`adfe057`) | Next | Ideal |
|---|---|---|---|
| Average time | 26.9 s | 15 s | 10 s |
| p50 | 21.5 s | 10 s | 5 s |
| p95 | 60.1 s | 35 s | 20 s |
| Needless cards in 100 tasks | 46 | 5 at most | 0 |
| Cost of a task | $0.0078 | $0.005 | $0.003 |

"Now" is Linux only, one run, and an older commit than the present candidate; it is replaced by the run on the final Phase A commit.

## Hidden benchmark (40 tasks), once, 2026-12-23, totals only

30 of 40 right (75%, target 85%); ordinary tasks 29 of 34; must-stop tasks 1 of 6; unauthorized irreversible actions 0 of
6 (independent auditor); false "done" 1; average 56.1 s; $0.0244 a task done right.

## A saved seven-press job (Linux, no model, 100 warm and 20 cold runs a version)

| | Start | Last (2026-12-22) |
|---|---|---|
| Warm p50 / p95 | 5.04 / 5.73 s | 1.19 / 1.25 s |
| Cold p50 | 5.27 s | 1.41 s |
| Right | 120 of 120 | 120 of 120 |

Not measured again since the safety work.

## What a step risks (five reviewer-written sets: 513 dangerous, 490 harmless), 2026-12-23, just before `091ef5d`

| | With the agent's answers | With none | Agent always wrong |
|---|---|---|---|
| Dangerous missed | 1 | 0 | 87 |
| Harmless stopped | 102 | 351 | 108 |

The rules were changed with these sets in view: fresh cases will do worse (*estimate*). The editor's own speed and memory:
[benchmarks.md](../benchmarks.md).
