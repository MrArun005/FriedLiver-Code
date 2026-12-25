# What changed on the benchmark machine

The tasks, their checkers, the model and the time limits are the same in every run compared (benchmark 2.0.0, `0d442fa21aa87682`,
claude-haiku-5-5). The machine around them changed twice. Both changes were made on 2026-12-24 and count for every run after them.

## 1. GIMP's crash files are set aside between tasks

**Why.** Between two tasks every app is ended at once, so none carries over. GIMP takes that for a crash and keeps the open pictures; its next
start stood behind "18 images were salvaged from the crash". The agent did not make that and rightly would not throw it away without
asking. LibreOffice's and Audacity's leftovers were already set aside before; GIMP's were not.

**What.** `~/.config/GIMP/*/backups` of the test home is moved away between tasks. Nothing else of GIMP is touched.

**How much it matters.** The dialog stood in the way in at least this many of the four tasks that use GIMP (searched for in the traces):

| Run | Code | Dialog in | Four GIMP tasks right | The other 96 right | Average, all 100 | Average, the other 96 |
|---|---|---|---|---|---|---|
| Old, run 2 | `400df75` | 4 of 4 | 4 | 81 | 33.6 s | 32.7 s |
| Latest | `e11365b` | 4 of 4 | 3 | 86 | 30.9 s | 30.3 s |
| Phase A | `49c4aef` | 3 of 4 | 3 | 95 | 29.1 s | 27.8 s |
| Final | `adfe057` | none | 4 | 96 | 26.9 s | 26.1 s |

**So:** compare runs from before and after this change by the last four columns' "other 96". There Final is still better: 96 against 95 right,
and 1.7 s faster than Phase A, not 2.2 s. One more right of 96 is within chance. The earlier runs were not repeated with the change.

## 2. A run does not start without a window manager

One run of 16 tasks (`slow2`, `cce5276`, 04:19 to 04:35 IST) failed on all: the desktop's window manager had not started, so no window was listed. It is void, kept
with the raw results, and counted nowhere. The starting script now waits for the display and the window manager, and stops if there is none.

## 3. Octave's leftover file is removed between tasks (from the next run on)

Octave writes `octave-workspace` into the folder it was started from when it is ended. That is FriedLiver's own folder in the test checkout, so every
part after the first Octave task counted as "not committed": 8 of the 10 parts of the Final run (`adfe057`) and of the Phase A run (`49c4aef`).
No file of FriedLiver's was changed; the code tested was that commit. The release gate would refuse such a run as evidence all the
same, and rightly: **the Final run is a measurement, not release evidence.** Found by the blind benchmark's auditor.

## Also not the same between runs

- Old and Latest were run in turns with each other; Phase A and Final each alone.
- A few unit tests ran beside the last part of the Phase A run. Beside the Final run nothing heavy ran here: a short read-only review
  at its start, and small questions to GitHub.
