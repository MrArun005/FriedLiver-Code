# Audit baseline, 25 December 2026

The owner made the independent audit of `7e56116` the baseline for all remaining phases. Report, tasks and raw records:
branch `evidence/phase-a`, `audits/2026-12-25-independent/` (with SHA256SUMS). They are not changed again.

| | Baseline | Target |
|---|---|---|
| Right, of 64 | 56 (87.5%) | 95% |
| First visible action, median | 3.3 s | under 2 s |
| Simple / several steps, median | 7.9 / 32.7 s | under 5 / 15 s |
| All tasks: mean, median, p95 | 24.3 / 17.8 / 58.5 s | see BENCHMARKS.md |
| A saved job again | 11.2 to 11.9 s | 0.5 to 2 s |
| Needless cards for 100 tasks | 102 | 5 at most |
| Paid, sent or deleted without a yes | 0 of 7 | 0 |
| False "done" | 0 of 64, 1 of 16 repeats | 0 |
| Spoken requests understood at once | 7 of 12 | not set by the owner yet |

## Who owns what

| # | The owner's priority | Phase | State |
|---|---|---|---|
| 1 | Saved jobs never leave out a failed step, nor say done when they are not | A | `b8c78de`: all suites pass; review to come. Fresh saved jobs: 1 of 3 repeated by itself, 1 not saved and said so, 1 handed on wrongly (defect 53) |
| 2 | No dead ends; harmless told from consequential; never pay or send when the essential facts cannot be checked | A | `b8c78de`: 3 of 3 fresh tasks work, the paid one still stops; review to come |
| 3 | Fewer AI round trips: safe batches, deterministic steps (B), smaller context (C) | B, C | Working |
| 4 | Waits that end when the thing is ready | B | Working |
| 5 | No second approval for a saved job's steps that were checked to be harmless | D | Starts with the Phase C agent |
| 6 | Maya: heard the first time, the end of speech, interruption, direct commands | A+ | Working |
| 7 | Seeing on Linux where an app has no controls to read | B | After 4 |
| 8 | Getting on by itself instead of handing the task back | C | Working |

## Rules

- The 64 tasks and the 9 spoken ones are seen now: a gain on them alone proves nothing. At the integration milestone they are run
  whole again beside fresh tasks that an independent helper writes and nobody tunes against. The sealed list stays sealed.
- Targeted tests while developing; the whole audit once, at the milestone.
- No task, page or app of the audit is named in product code.
- No word of being as good as Skydive without a direct test.
