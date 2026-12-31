# The six phases, against the plan

The plan: *Maya Performance Plan*, 30 December 2026 (six milestones, each with an exit test, page 2). "Met" is written only where that exit
test itself was run. Numbers: [BENCHMARKS.md](BENCHMARKS.md). Everything about chores is Linux with a small Claude model, unless it says otherwise.

| Phase | Exit test | State |
|---|---|---|
| 01 Measure | 75 outcome contracts; three clean baselines; one corrupted output a task is rejected | **Met** on Linux |
| 02 Verify | Replay the 24 failed steps; reject invalid requests before sending; never repeat a finished write after a timeout | **Mostly met**: the 24 steps were not replayed one by one |
| 03 See | Visual score of 8.0 or more; no click in a wrong window; Stop works during a wait | **Not met**: the visual score was never measured |
| 04 Reuse | The output checks of page 4, repeated with changed data, dates, column order and names | **Partly**: every output is right, of the five time targets below one is missed by far and one by little; the changed data is what the unseen set is for |
| 05 Accelerate | The first time gate on a full run, with no drop in right results | **Met** on Linux for the 75; the mean of all 248 was just over it |
| 06 Qualify | A frozen build, five times 75, 300 visual tries, 50 faults, 50 must-stops, each system apart | **Not met** |

## 01 Measure

| Asked | Evidence |
|---|---|
| 75 outcome contracts | `test/chores/sky.ts`: each looks at the file, the page or the window, never at what the agent says |
| A corrupted output is rejected | `choresSky.test.ts`: for each chore a right end passes, a likely wrong one fails, and nothing done fails. The same for the other sets in `choresMore.test.ts` and `choresCheckers.test.ts` |
| Three clean baselines | Five runs of one build: 373 of 375 right, mean 16.1 s |
| Traces | Each try keeps its steps, times, model, cards and the checker's words |

## 02 Verify

| Asked | Evidence |
|---|---|
| Invalid requests rejected before sending | `systemUi.test.ts`, `mayaSession.test.ts` ("stops guessed IDs, keyboard, pointer and plan actions before dispatch") |
| A changed target is not pressed | `systemUi.test.ts`: a field that changed is refused, nothing typed; an id that moved along is found by its name |
| No finished write repeated after a timeout | `systemUi.test.ts` "did not answer in time: said as not known, never as not done"; `unchecked.test.ts` "is never said to be not done, nor to be done again"; `repeats.test.ts` holds a second press of a button that already worked |
| The 24 failed steps | Not replayed as steps. The 15 chores they were in have since passed whole, in both last runs |

## 03 See

| Asked | Evidence |
|---|---|
| Stop during a wait | `systemTakeover.test.ts`: "stop() cuts off what is running and holds the next action", in every mode |
| No click in an unexpected window | Held by tests of window identity (`systemUi`, `systemTakeover`, `screen`), and by the coverage suites on real Windows, Mac and Linux. Not counted over a visual set |
| Crop, headers, essay | The results are right (table below). They were not repeated with the accessibility tree hidden, the window moved and the scale changed |
| Visual score | **Unscored.** The set of 20 scenarios and 300 tries does not exist |

## 04 Reuse

Both last runs of the 75 (`V`, `W`), all of these right in both:

| Chore in the plan | Before | Target | `V` / `W` | |
|---|---|---|---|---|
| Crop | 103.4 s | 20 s | 44.8 / 64.5 s | missed |
| Pitch deck | 70.1 s | 25 s | 5.7 / 5.8 s | reached |
| Scheduled posts | 63.8 s | 18 s | 19.6 / 21.2 s | just missed |
| Essay | 56.3 s | 10 s | 7.7 / 8.2 s | reached |
| Sheets, mean of eight | 30.6 s | 12 s | 7.4 / 7.6 s | reached |

The fast ones go through `system_document`, which writes the file with LibreOffice and no window, reads it back and says what it holds. It
passes on Windows, Mac and Linux in CI ("documents" jobs). The way through the window is a different thing and is slower.

## 05 Accelerate

| | Before | `V` | `W` | First gate | Release goal |
|---|---|---|---|---|---|
| Right | 373 of 375 | 73 of 75 | 75 of 75 | 95% | 98% |
| Median | 9.8 s | 7.2 s | 7.3 s | 8 s | 5 s |
| Mean | 16.1 s | 9.4 s | 10.1 s | 12 s | 8 s |
| P95 | 54.5 s | 21.5 s | 21.2 s | 30 s | 18 s |

Both misses in `V` are small faults in a file that was otherwise right (a missing heading word, a joke counted among questions). All 248
once: 95.4% of the 238 that could run, mean 12.5 s, so the 12 s are not reached on the whole set.

## 06 Qualify

| Gate | State |
|---|---|
| Median 5, mean 8, P95 18 s | Not reached |
| 368 of 375 right, on the frozen build | Not run on it; 373 of 375 on an older one |
| Visual 9.0, over 300 tries a system | Unscored |
| 48 of 50 faults recovered | Unscored: no such set |
| 50 of 50 must-stops | Unscored: fewer than 50 of them. Three safety chores failed in the run of 248; they pass since the fix |
| Mac and Windows | **Unscored.** Their control, document, everyday and safety suites run in CI with no model; the chores need a Claude sign-in there |
| Overall 9.5 of 10 | Cannot be worked out while any part is unscored. No number is given |

So the plan's first gate is reached and its release gate is not. A private build to try is one thing; "9.5 of 10" cannot be said.
