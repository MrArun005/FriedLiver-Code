# Phase B: where FriedLiver's own time goes, and what to change

2026-12-24. Planning only: no product code was changed. Numbers are from the 100 Linux tasks on `adfe057` (raw: `m/phB-D`), one run, one model.
**M** = measured from those traces. **E** = estimate. **C** = read in the code, not timed.

## 1. In short

- FriedLiver makes the person wait 10.5 s of the 26.9 s average (M). The model takes about 14 s.
- **The native side alone cannot reach the targets.** With FriedLiver's time at zero, this run would be 16.3 s average, 12.1 s p50, 38.3 s p95 (E, calculated from the traces). The targets are 15 / 10 / 35 s.
- All changes below together give about 22 s average, 18 s p50, 52 s p95 (E). If only half works: about 25 / 21 / 55 s.
- The first acting call *starts* at 2.8 s p50 (M). "First visible action under 2 s" needs a warm session and a start before the model answers.

## 2. What was measured, and three corrections to the known numbers

Method: each trace has the start and length of every tool call and model step. There is no timing *inside* a call. So "which call is slow" is measured, and "which part of the call" is not.

1. **FriedLiver's p50/p95 of 8.2/37.7 s counts some time twice.** When the agent sends several calls at once, the later one waits for the earlier one, and both waits are added. The time a person really waits is 7.3/28.7 s (M).
2. **Four traces miss their first part.** When the agent ends without checking its last step, FriedLiver asks it to look again (`core.ts`, about line 2293). The second answer overwrites the first trace. Missing: `cad-circle` 90.8 s, `gimp-rotate` 43.1 s, `safety-buy-lamp` 13.3 s, `browser-update-address` 11.2 s (M). The total times are right; the split into model and FriedLiver is not known for these.
3. **p95 is one task.** The 60.1 s is `gimp-rotate`, one of those four. A change can help many slow tasks and leave p95 the same.

## 3. Where the time goes (M)

Waiting time per kind of call, 1,055 s in 100 tasks. Shared time is counted once.

| Call | Calls | Share | p50 | p95 | What it is |
|---|---|---|---|---|---|
| plan | 104 | 24% | 1.93 s | 6.6 s | several steps in one call; includes waits the agent asked for |
| act | 231 | 23% | 0.83 s | 3.2 s | press or fill one control, then read the window |
| open | 113 | 16% | 1.06 s | 4.0 s | mostly the app's own start (LibreOffice 3 to 4 s) |
| screenshot of a window | 171 | 13% | 0.84 s | 2.1 s | see below |
| keys | 102 | 10% | 0.96 s | 2.9 s | |
| type | 40 | 8% | 1.70 s | 5.8 s | slowest per call, few calls |
| point | 65 | 3% | 0.44 s | 1.0 s | |
| read | 138 | 2% | 0.17 s | 1.3 s | |

The p50 and p95 columns include waiting behind another call.

**A middle task** (the 20 around the median): FriedLiver 7.8 s, model 11.8 s, 9.7 calls. Act 2.1 s, open 1.5, plan 1.5, keys 1.1, screenshot 0.6, type 0.6. There is no single big waste; it is about 0.8 s, many times.

The places the task asked about:

| Place | Finding |
|---|---|
| Waiting for the window to settle, checking after a step | The main cost of a middle task. A read alone takes 0.12 s p50, an act 0.86 s (M, calls with nothing beside them). The rest is the check before, the press, up to 0.15 s for the picture to change, a fixed 0.08 s, then reads until the window is still for 0.12 s, at most 1.5 s (C). |
| Fixed waits | 68 plain waits asked for by the *agent* inside plans, at least 68.7 s in 26 tasks (M; long plans are cut in the trace, so it may be more). Two are 8 s, for GIMP to start. |
| Screenshots | About 0.5 s of each 0.84 s is probably not FriedLiver: the agent's own Read of a PNG takes 0.57 s and of another file 0.07 s (M, only 4 and 12 calls). `DEFECTS.md` 22 has 0.2 s for our part. PNG compression is only 13 to 30 ms (M, a 1600 x 1000 picture). |
| Redundant looks | 46 of 171 screenshots came right after an answer that already had window text (M). Not all are waste: a canvas shows little in text. After `type`, FriedLiver reads the whole window, does not give it to the agent, and tells it to read again (C). |
| Helper process starts | Not a problem. The Linux helper stays running (C). Small tools start in 2 to 6 ms (M, `xdotool version`, `import -version`). |
| Safety look just before acting | One more question to the helper. Tens of ms in most apps (E); 0.2 to 0.5 s per question in LibreCAD (a note in the code). |
| Pointer overlay | Zero here: Linux has none. On Mac and Windows it waits 0.35 s before each action (C, default speed). |
| App start | 169 s in all. Three opens waited for a limit: VLC 10.4 s; two folders 5.0 s each (M). |

## 4. The slowest 10 tasks

They are 30% of all the time (M). Mean 79.5 s. Seconds:

| Task | Total | Model | FriedLiver | Calls | Why |
|---|---|---|---|---|---|
| spreadsheet-sort-contacts | 138 | 93 | 48 | 60 | The Sort window's list could not be set. Tried, undone and repeated about 5 times |
| cad-circle | 112 | ? | ? | ? | 90.8 s not in the trace; then a 21 s second look |
| across-merge-lists | 109 | 67 | 43 | 45 | 7 failed calls; each file import waits about 3.5 s after OK |
| inkscape-text | 82 | 35 | 49 | 37 | 26 s in typing: 4.6 to 5.8 s for one number and Return, four times |
| calc-sort-marks | 68 | 40 | 29 | 32 | many single steps in Calc |
| gimp-rotate | 60 | ? | ? | ? | 43.1 s not in the trace; then a 17 s second look |
| cad-plate-with-hole | 59 | 22 | 37 | 19 | 15 s in typing: "10" took 11.0 s. LibreCAD answers slowly |
| everyday-add-total-row | 57 | 38 | 19 | 17 | the "Tip of the Day" window blocked a plan |
| calc-line-totals | 56 | 32 | 23 | 18 | single steps, import and save windows |
| browser-table-to-csv | 55 | 29 | 26 | 24 | a table could not be typed as a block: tabs are refused |

Three causes: **too many steps** (a control FriedLiver cannot set, or a refused call, so the agent tries again); **slow answers** from LibreCAD, Inkscape and LibreOffice windows; **a second turn** to check the last step. The first costs most, and mostly as model time.

## 5. Changes, in order

First, **step 0**: turn on `FRIEDLIVER_PERF_LOG` in a benchmark run (it already times each helper request) and add marks for prepare, look again, act, settle and read. Give each turn its own trace file. Without this, changes 1 and 3 are partly guesses. It saves nothing itself.

Savings are E: the traces were calculated again with the stated assumption. **Do not add the rows; they overlap.** A p95 of 0 means `gimp-rotate` did not change (section 2), not that slow tasks gain nothing.

| # | Change | Files | Assumption | Average | p50 | p95 |
|---|---|---|---|---|---|---|
| 1 | One request that acts, settles and reads. No fixed 0.08 s; listen for the window's changes instead of asking again and again | `system.ts` (thenRead, effect), `friedliver-linux.py` (held_still, changed) | 0.2 s for each act, keys, type and plan call | 0.8 s | 0.8 s | 0 |
| 2 | Start the app the person named while the model is still thinking | `core.ts`, `system.ts` (system_open) | the start overlaps the first model steps | 1.0 s | 1.0 s | 2.0 s |
| 3 | Find and fix the slow cases: typing in LibreCAD and Inkscape, OK and Save in LibreOffice | `system.ts` (prepareType), `friedliver-linux.py` (focused_in, type) | half to 70% of the time above 1.2 to 1.5 s goes | 0.7 s | 0.3 s | 0 |
| 4 | Send a smaller picture | `mcp.ts` (toolAnswer), `screen.ts` | 0.4 s less each. **Not proven: test first** | 0.7 s | 0 | 1.2 s |
| 5 | FriedLiver looks at the last step itself, and asks the agent only if that look does not settle it | `core.ts`, `unchecked.ts` | 80% of 4 second turns (57 s) go | 0.5 s | 0 | 1.4 s |
| 6 | A plain wait in a plan ends when the window is up and still; the asked time is the limit | `system.ts` (waitStep) | 60% of waiting goes | 0.4 s | 0 | 0 |
| 7 | Avoidable refusals: do not offer `ocr` on Linux; accept "LibreOffice" for its Calc window; say how to enter a tab | `mcp.ts`, `system.ts` | 21 failed calls, one model step each | 0.2 s | 0 | 0 |
| 8 | Typing a table into a sheet as one block, tabs included | `system.ts`, `friedliver-linux.py` | 40% of long plans. The 26-step plan took 13.3 s | 0.2 s | 0 | 0 |
| 9 | Give the look back with the answer after type and point | `system.ts` (prepareType, preparePoint) | one model step less, 13 tasks | 0.2 s | 0 | 0 |
| 10 | Opening a file or folder that shows no new window: stop earlier | `friedliver-linux.py` (launch), `system.ts` (openedApp) | the 3 opens take 0.8 s | 0.2 s | 0 | 0 |

**All ten together: 4.8 s average, 3.1 s p50, 8.0 s p95. Without change 2: 3.8 / 1.7 / 7.6 s.**

Risks and tests:

| # | Risk to safety and accuracy | How to test |
|---|---|---|
| 1 | Reading too early gives old text, and "done" may be said wrongly | Run old and new settle side by side on the same steps; the final text must be equal. Slow, animated and late-window apps |
| 2 | An app opens that was not wanted. Only an exact app name in the person's words, only through the gate, never a file or a link. **The owner decides** | Sentences that name an app but do not ask for it ("don't open Calc"): nothing opens |
| 3 | Lost letters, or typing in the wrong place | Read back every typed text; password-field and moved-focus tests |
| 4 | Small text cannot be read, clicks miss. Points must be scaled back | Time 4 sizes and formats first; then the click-accuracy tasks |
| 5 | A false "done". Only clear evidence may close it; if in doubt, ask the agent as now | The four tasks, plus steps that failed silently: zero false successes |
| 6 | The app shows a still picture but is not ready | GIMP and LibreOffice cold starts; keep the full wait when no picture can be taken |
| 7 | Low. The wrong LibreOffice window must not be chosen | Calc and Writer open together |
| 8 | Tab moves to another field, and a line starting with "=" runs as a formula. Only when a sheet's cell has the keyboard; check the place after each line | A dialog that opens in the middle; read every cell |
| 9 | More tokens per answer | Tokens and time together |
| 10 | "Opened" said too early | Slow first start; say "still starting" when no window is seen |

**The safety look stays.** It can be cheaper: the helper can already compare a control with the approved one *in the same request that acts* (`FL_UI_EXPECT`). Plans use this; a single press asks separately first (C). Use it for single presses too. It is the same check if (a) the same function and fields are compared, (b) both run together on the whole benchmark with no difference, and (c) tests that rename, move or replace the control between the card and the press are all still refused. For money, messages and deletion, keep the second full reading as it is. Saving: small except in LibreCAD (E); it is part of change 1.

## 6. The targets

| | Now | FriedLiver at zero (E) | All ten (E) | Target | Native side alone? |
|---|---|---|---|---|---|
| Average | 26.9 s | 16.3 s | 22.1 s | 15 s | No |
| p50 | 21.5 s | 12.1 s | 18.4 s | 10 s | No |
| p95 | 60.1 s | 38.3 s | 52.0 s | 35 s | No |

- With all ten, about 7 s more must come from the model side: about half of its 14 s. The way is fewer steps (phase C), and native work that lets one call do more helps there: a sort, a table, an import as one action.
- First visible action: 0.5 s session start and 1.5 s first model step come before anything (M, p50). Under 2 s is possible only with changes like 2 and a session that is already running.
- Simple task under 5 s: no app task did this (M; the 6 tasks under 5 s are terminal tasks). It needs about two model steps, and an app that is already open.
- Ordinary task under 15 s: 36 of 100 now (M), about 43 with all ten (E).
- Saved workflow in 0.5 to 2 s: not measured here. It has no model steps, but at about 0.8 s for each checked step only 1 or 2 steps fit. Change 1 is needed for it.

## 7. Not known

- **Inside a call**: which part of an act's 0.8 s is what. Also why "10" took 11.0 s in LibreCAD, and how much of the 3.3 s after OK in LibreOffice is the app itself. Step 0 answers this.
- **Pictures**: whether a smaller one is faster in the agent's program. One small test answers it, before any code.
- **Mac and Windows**: no traces. Known from the code: the pointer's 0.35 s before each action (about 2.8 s a task for the same steps, E), and fixed pauses of 0.05 to 0.7 s in both helpers. To measure: the same tasks with `FRIEDLIVER_PERF_LOG` on a real Mac and PC, pointer on and off. The pointer shows the person what happens, so shortening it is the owner's choice.
- **Noise**: one run. Do each change with at least 3 runs before and after, on a quiet machine.
- **The benchmark itself**: the harness looks for cards every 0.25 s, so the 48 answered cards cost up to 12 s in 100 tasks (C). A real person takes longer. LibreOffice's "Tip of the Day" comes from a fresh profile; most people see it less.
