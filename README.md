# Phase A: raw results

Kept as they came, for the candidate `adfe057` (branch `wip/a-next`). Nothing here is a release.

| Folder | What |
|---|---|
| `benchmark/` | Raw output of the runs of the open 100 tasks: every step, the checkers' results, the final screens, and the second judge's verdicts for the four full runs. `rep-A` = Old, run 2 (`400df75`); `rep-C` = Latest (`e11365b`); `phA-D` = Phase A (`49c4aef`); `phB-D` = Final (`adfe057`). `slow1` (`6f6720d`), `slow2` (**void**: no window manager), `slow3` (`cce5276`) = the slowest 15 or 16 tasks |
| `tests/` | The unit tests in three parts, and the real-Chrome safety suite, on `adfe057` |
| `review/` | The independent reviewer's cases and results on A.2 to A.4, rounds 1 to 9 |
| `environment/` | The scripts that start and reset the test desktop. How the machine changed between runs: `docs/project/benchmarks/ENVIRONMENT.md` on `chore/release-rules` |

`SHA256SUMS` holds each file's hash. People, addresses and shops in the results are made up. The blind benchmark's tasks and results are **not** here:
only its totals are told.
