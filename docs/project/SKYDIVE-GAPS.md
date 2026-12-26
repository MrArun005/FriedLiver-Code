# What FriedLiver needs to be the open source Skydive

Asked for by the owner, 2026-12-24. A list of gaps, not a new roadmap: phases and gates stay as in
[STATE.md](STATE.md) and [AGENTS.md](../../AGENTS.md). Nothing here starts before Phase A closes, except where it says so.

Facts about FriedLiver come from this folder's records and `docs/APP-CONTROL-PLAN.md` on `wip/a-next`; nothing was run
again for this list. Facts about Skydive come from [OpenAI's help page](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)
and [DataCamp's article](https://www.datacamp.com/blog/openai-skydive), read 2026-12-24. Skydive itself was not tried.
Lines marked *proposed* wait for the owner.

## Already there

Do not build these again: control of any app by its own controls, pointer and OCR; the visible pointer, notes and "show me
how"; voice and typing in one session; starting on the first clause while the person still speaks; steering, Stop, Esc
twice and resuming; custom instructions; a usage budget; background work; a choice of agents.

## Must have, in this order

| # | Gap | Today | Done when | Phase |
|---|---|---|---|---|
| 1 | A safe version that people can download | Published versions up to `v1.142.0-36` have no gate where a step is carried out (defect 1). The fix is not released | A version with the gate is out, through every release gate | A |
| 2 | Every platform passes on one commit | `adfe057` failed 8 of 42 coverage tasks on Apple silicon. Fixes exist on later commits | One frozen commit passes on Windows, Linux, Intel and Apple silicon | A |
| 3 | Tasks it has not seen | Hidden benchmark: 30 of 40 (75%), measured 2026-12-23 before the later Phase A work | At least 85%, on the final commit | A |
| 4 | No editor on the screen | On Windows and Linux the editor's window opens. The agents belong to that window | [MAYA-FIRST.md](MAYA-FIRST.md), tests 1, 8 and 9 | A+ |
| 5 | Approval where the person looks | A card waits for a click in the editor. A spoken yes approves nothing | [MAYA-FIRST.md](MAYA-FIRST.md), tests 5 and 6 | A+ |
| 6 | Speed | 26.5 s for an average task on Linux (`4b3d179`), 32 needless cards in 100 tasks | Under 25 s to release. Then the owner's targets: 15 s and 5 cards | B, C |
| 7 | Seeing the screen change | One screenshot at a time (0.84 s until the agent has it). Skydive gets live video | See "The hard one" | B |
| 8 | A direct comparison | None was ever measured | The same tasks, the same computer, both products; success, time and wrong actions published with the raw results | After A |

## The hard one: live video

Skydive's model takes a live video of the desktop. FriedLiver drives other companies' agents, and these take text and
single pictures. FriedLiver cannot copy that part, and should not promise it.

What it can do (*proposed*): keep watching the window on the computer itself, send the agent only what changed, and send a
picture only when the app's own controls do not tell enough. Measure it on apps that draw themselves (a canvas, a video
editor) before and after. Keep it only if it is faster with no loss of right results or safety.

## Open source, not only open code (*proposed*)

| Gap | Today | Done when |
|---|---|---|
| A free brain | The person needs an account with an agent's company. A local model runs in the nightly chores only as a baseline | One local model is documented with its measured score, also when the score is poor |
| Trust at install | Not notarized on the Mac; SmartScreen warns on Windows. Releases have checksums | The download page says why for both systems. Paid certificates are the owner's choice |
| One install | Two downloads: the editor and the Companion | Maya's installer brings the engine |
| A way in for others | No list of first tasks | `CONTRIBUTING.md` and a few small issues marked for newcomers |

## Claims to correct

- The README names Windows support as an advantage over Skydive. OpenAI's help page now covers Windows too.
- The README says that FriedLiver always asks before it pays, sends or deletes. Defect 1 says that the published versions can
  miss this. Correct the text, or release the fix first. This does not have to wait for Phase A.
- "Match or exceed Skydive" is the aim, not a result, until gap 8 is closed.

## Not needed

Skydive's own model, a cloud service for screen video, new characters, and more editor features. None of them closes a gap
above.
