# Maya validated: one program, stopping her, saved jobs

31 December 2026, one Linux container (4 cores, 15 GB, no graphics card, other desktop work beside it, load 1 to 8).
**Synthetic voices** (Piper: 9 to 12 of them), clean, played into a null sink whose copy is the microphone. No person, room,
loudspeaker or echo cancelling was in any of this. A failed or broken try counts as a try.

Two versions:

- **joined**: branch `wip-voice-ears`, today's candidate (`ad696c06`) with `feat/a-plus-ears` merged in. All results
  below are of this one unless they say otherwise. `4b65728b` was merged in last (`600efbdd`): the test suites, the saved
  jobs, one spoken talk, the start turned off and failing, and Maya first were run again on it (files with `final`); the 96 timed
  tries of "stop", which use the Companion only, were not.
- **today**: branch `wip-voice`, the candidate with only the fixes that apply to it.

The program was a real packaged FriedLiver (CI build of patch 0250, Linux) with this branch's Agents extension copied in, and the
real Companion under Xvfb. The agent was a script that calls the real tools: no model was asked anything. The timed runs of
"stop" use a stand-in FriedLiver on the real voice link; the ones marked *whole* use the packaged program and a real window.

Raw results: [benchmarks/voice-final/](benchmarks/voice-final/).

## Maya first ([MAYA-FIRST.md](MAYA-FIRST.md), its ten tests)

| # | Requirement | Joined | Today | Tries | Evidence |
|---|---|---|---|---|---|
| 1 | Launch Maya only: connected, no window, one engine | passed: listening in about 6.5 s | not built: starts at the first request, its window shows | 2 of 2 (6.6, 6.3 s); the talks started the same way | `only-maya.txt`, `only-maya-final.txt` |
| 2 | A spoken task done in an app, result spoken | passed | passed when it was started that way (joined, turned off) | 2 of 2, and 5 of 7 with that start off, failing or silent (below) | `only-maya*.txt`, `start-*.txt` |
| 3 | A follow-up changes the same task | passed | read only | 3 of 4 (the first failed: the scripted agent ignored it, script changed) | `talk-*.txt` |
| 4 | Speaking over her, then "stop" | **partly**, see the next table | partly, slower: next table | see the next table | |
| 5 | Approval by voice: yes, no, no answer | **not built** as written: a spoken yes never approves. A click on the card under her does it once; no answer does nothing. A spoken no was not tried | card in the editor only | click 4 of 4; spoken yes sent nothing 2 of 2; unanswered sent nothing 1 of 1 | `only-maya*.txt` |
| 6 | A sensitive action not by voice alone | passed | read only | 2 of 2 | `only-maya*.txt` |
| 7 | Killed: back, nothing done twice, says what is uncertain; asked for again, it waits on a card | **partly**: passed for a kill just after the step and for one a minute into a waiting card, back in 3.9 to 4.2 s. **Not tried**: idle, during a harmless task, during the press itself | not built | back, nothing twice, said: 3 of 3, and one kill with no card up. Asked again, a card: **1 of 2**; in the final run "Hey Maya", said while she still read out what had happened, was heard as "Hey Liar", so nothing was done | `only-maya*.txt` |
| 8 | Each started twice; the window opened later | passed: one of each. That the window shows the same chats was not checked | read only | 2 of 3 (in the first the count itself was wrong: it counted helper processes; corrected) | `talk-*.txt` |
| 9 | "Open the editor" by voice; closing it leaves the engine | **not built**, both halves. Works instead: "Open FriedLiver" in her menu (read only), and opening it as any app. Closing the window ends FriedLiver; the next request starts it again (that request was lost before `48a66a69`, done after) | same | by voice 0 of 3; the request after closing 2 of 3 | `talk-*.txt` |
| 10 | Idle ten minutes, under 2 % of a core and 500 MB | **failed**: 6 to 8 % and 1157 to 1231 MB, over 20 s, not ten minutes | not measured | 0 of 2 | `only-maya*.txt` |

Missing for 9: a phrase that opens the window (small), and an engine that outlives its window (large: agents and chats belong
to an editor window, in 18 files). Missing for 10: an engine without the editor, the same large piece.

**With the start behind her off, failing or silent, the old way works** (`before.sh`; a spoken note, done): off 2 of 3,
program ends at once 2 of 3, program never listens 1 of 1 (about 21 s until done, most of it waiting). Both failures were her name:
whisper wrote "Pay Maya", and she did not wake. Fixed (below); since then 5 of 5, two of them on the final merge. (The second failed run's log was not kept, only the first's.)

## Interrupting her by voice, no wake word

| Requirement | Result | Tries | Median | Worst | Evidence |
|---|---|---|---|---|---|
| "Stop", "cancel", "wait" while she speaks | **41 of 48** | 48 | 236 ms | **1713 ms** (one over 1 s) | `stop-live-1.json`, `stop-live-2.json` |
| The same while work runs | **48 of 48** | 48 | 222 ms | 721 ms | the same |
| *Whole*: work in a real window, by an agent that goes on trying | **20 of 21** | 21 | 227 ms | 841 ms | `talk-*.txt`; one of them from a run that was ended early, its log not kept |
| Nothing is done after a stop or wait | 20 of 21: 0 writes later than 1 s after the word, while the agent asked 15 to 16 more times after each stop; last write at most 443 ms after it. In the one failure ("Wait." taken for "What?") the work went on: 9 writes | 21 | | | the same |
| "Go on" after a wait | stand-in 8 of 12; whole 6 of 6, one of them with nothing to resume | 18 | 708 to 714 ms | 1240 ms | the same |
| Her own voice starts no command | 29 of 32. Never stopped herself; **once held herself** on her own words; 2 broken answers (fixed below) | 32 | | | `stop-live-*.json` |
| Other words over her are no command | 20 of 24, no false stop sent. Failures: "Don't stop." 3 times, one sentence not noticed | 24 | | | `stop-live-1.json` |

**Today's code**, the same clips, a separate short run (`stop-today.json`):

| | joined | today |
|---|---|---|
| "Stop", "cancel" over her | 34 of 39, median 229 ms, 1 over 1 s | 10 of 11, median 844 ms, 4 over 1 s, worst 3511 ms |
| "Wait", "hold on" over her | 7 of 9 | 0 of 5: not built |
| "Stop", "cancel" at work | 36 of 36, median 217 ms, worst 721 ms | 11 of 12, median 909 ms, 3 over 1 s, worst 5368 ms |
| "Wait", "hold on" at work | 12 of 12 | 0 of 4: not built |

So the joined version is faster and can wait; it is **not** shown to recognise "stop" over her more often than today's.
Today's number counts the word arriving at FriedLiver as a request, which it obeys. Two earlier runs that gave today 0 of 16 were wrong (the test counted
only the new message; in one of them the app had not started) and are thrown away.

Of the seven misses over her, four were "Cancel." and two "Wait.", misheard or (one) not noticed; in the seventh she had
not begun to speak: a broken try, counted. In four of them she fell silent at once all the same, but the task was not ended. That is a limit of the recognisers here, not a lost message.

## Saved jobs

In the packaged program, with a real GTK window: **30 of 30** (`saved-jobs.json`). An earlier run
found the wrong press that `f6b9cbce` fixes. Again on the final merge: **30 of 30** (`saved-jobs-final.json`).
The table is one run. The commands went in as text on the voice link, not as sound.

| Requirement | Result | Tries |
|---|---|---|
| Save, list, forget; kept after a restart | passed | 1 each |
| Repeat with no agent | 5 of 5, 1.4 to 1.5 s | 5 |
| Fields hold other words; controls moved | passed, right button found | 1 each |
| A second button of that name after or in place of its own | neither pressed, no "Done" | 1 each |
| Its button gone, or doing nothing | no "Done" | 1 each |
| Stopped in the middle | 5 of 5: the last step never pressed; answer within 11 ms | 5 |
| A payment inside a job asks again each time | passed, 3 of 3; stop pays nothing | 3 |
| The job with other values said ("... with Bob") | **not built**: only the name is matched. Instead: ask as an ordinary task | |

## Fixes, each with a test that fails without it

| What | joined | today |
|---|---|---|
| A saved job pressed a new button that stood where its own one was | `f6b9cbce` | `57cbb882` |
| Her voice model gives no numbers for about 1 sentence in 30; the rest of the answer was dropped in silence | `a44beece` | `39d920fb` |
| An answer that broke off left her deaf | `248e5e8e` | `7ba176e8` |
| "Hey Maya" written "Pay Maya" with no comma did not wake her | `c551b38f`, `8027fadc` | `20747e90` |
| "Still working" could be said after a stop | in the merge `8b5da34f` | does not apply |
| Where the start behind her fails, the old way is used | `11df4516` | does not apply |
| Words said just after FriedLiver was closed were lost | `48a66a69` | the same code is there; not fixed, not tried |

"Pay Maya" may also be the cause of defect 69 (she did not wake in CI on this branch); that was not proven.
Of the recorded review faults, 63, 64 and 68 are fixed on the ears branch and came in with it. 52, 53, 65 and 69 stay open.

## Conflicts in the merge, and what was chosen

Rule: today's Full auto and speed win; for voice, stop and engine the ears branch; for money the stricter.

| File | Chosen |
|---|---|
| `companion-cross/src/main.js` | Stop, hold, timing and her next answer from ears; routing of typed and direct chats, quick recorded replies and project pinning from today; listening on after an answer needs both |
| `companion-cross/src/maya.js`, `maya-host.js`, `maya-worker.js` | Today's buffering, cache and clips; from ears at most half of the cores, the words of each piece, and the shorter pause after a greeting |
| `companion-cross/src/voice-link.js` | Both: the held state is let go, then today's closing |
| `companion-cross/src/wake-linux.js` | Today's second look and misheard names; ears' check for another word |
| `companion-cross/package-lock.json` | Today's, with sherpa-onnx 2.0.4 |
| `extension.ts`, `shared/voice.ts`, `test/voice.test.ts` | Both |
| `core.ts` | Ears' stop and hold checks come before today's bridge call |
| `host/voiceRun.ts` | Ears' stop at once; today's quick runs, tracking and tests of the app |
| `host/bridgeRequests.ts` | Today's Full auto kinds win. Journal and hold added. A step that may have been done before a crash shows **no new card** on Full auto: it is refused once with the reason, then goes. Money cards say it too; the other modes ask |
| Mac: `AppDelegate`, `MayaLexicon`, `MayaSpeaker`, `VoiceController` | Both. **Not compiled here** |
| `companion-cross/test/ears.js` | Follows the changed function |

`companion-app.yml` was set back to Apple Silicon and to `main` only.

## Not testable here

| What | Where it is covered |
|---|---|
| "Stop" on Windows | `companion-cross.yml`, step *Say "stop" to the Companion (Windows)* |
| The Mac app compiles; stop, wait, mute with spoken clips | `companion-app.yml`, steps *Tests*, *Build the app*, *Stop, wait and mute in the real app*. **Must pass before the merge goes in**: the Swift of the merge and of two fixes was never compiled |
| Started behind Maya on Windows and Mac | `behind-maya-check.yml`, step *Started as Maya starts it* (needs a build from `behind-maya.yml`) |
| A person's voice, a room, a Mac's echo cancelling | Nobody yet: the list below |

On the MacBook, about ten minutes, with the private build, Accessibility and Microphone allowed, loudspeaker on:

1. Quit FriedLiver, open only Maya. Within 10 s, no FriedLiver window. Say "Hey Maya, write a short note in TextEdit."
2. Ask for something with a long answer. Talk over her, from where you normally sit: "stop" 4 times, "wait" 3 times (then "go on"), "cancel" 3 times. Note how
   many of 10 stopped or held her within a second.
3. Let two long answers play with nobody talking. She should not stop or hold herself.
4. Ask for a long list in TextEdit, and say "stop" while it is typed. No line may come later than a second after.
5. "Save that as my note", then "my note": it runs again. Say "forget my note".
6. Quit FriedLiver in Activity Monitor (Force Quit). It is back within about 5 s and no window shows.

## Read in the code only

"Open FriedLiver" in the menu; a spoken no; the system's sign-in for payments; everything on Mac and Windows.

## Checks on the final commits

| | joined (`600efbdd`) | today (`20747e90`) |
|---|---|---|
| Extension suite | 8325 passed, 0 failed, 461 skipped by their own conditions | 8256 passed, 0 failed, 461 skipped. Run over `575f97d0`'s tree; only two Companion files changed after |
| tsc; eslint on the changed files | clean | clean |
| `companion-cross/test/run.js` | passed | passed |

## Whether to join

Against the bars that were set: a stop over 40 tries with nothing dispatched afterwards (held, except where the word was not understood: 1 of 21 in
the real window, 7 of 48 over her), today's start when the hidden one fails (held), saved jobs with changed windows (held), all suites
(held on Linux). The Mac app of the merge has never been compiled: that is the one thing that must be seen green first.
