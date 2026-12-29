# Maya first

The owner's requirement of 2026-12-24, word for word in [AGENTS.md](../../AGENTS.md), section 10: only Maya is launched, and
everything else is done by voice. Part of Phase A+. Nothing of it is built before Phase A closes, and nothing of Phase A
changes for it. Below, "today" was read in the code and [VOICE.md](../VOICE.md), not tried on a desktop.

## What there is today, and what is missing

| Requirement | Today | Missing |
|---|---|---|
| FriedLiver starts by itself, with no editor window | Maya starts it when she is spoken to and no window listens. On a Mac it starts hidden; on Windows and Linux its window shows | Starting with Maya, not at the first request; no window on Windows and Linux; on a Mac no window at all, not a hidden one |
| Maya connects to it | A local socket with a token that only the person can read; the window last in front is taken | A link to one engine instead of to a window |
| "Hey Maya", natural instructions | There, on the device | The Linux wake word must pass steadily (defect 2) |
| Works in the background | App control has a background mode | Agents and chats belong to an editor window: 18 of the extension's files use the editor's own interface |
| Spoken progress and results | There | The same with no window; a result nobody heard is told at the next "Hey Maya" |
| Approval in the overlay | Not there. A spoken yes approves nothing today: a card waits for a click in the editor | The A+ overlay: the action shown and read out, a fixed list of phrases, the system's own sign-in for sensitive actions |
| Follow-ups, interrupting, cancelling | There: follow-ups steer the running task, speaking over her stops her voice, "stop" ends the task | Tested as one conversation, on every system |
| The editor when asked for | "Open FriedLiver" in Maya's menu | By voice: "open the editor"; the same chats are in it |
| Comes back after a crash, repeats nothing | Not there | A watcher in Maya, and the journal below |
| No duplicate processes | One Maya at a time; several editor windows may each listen | One engine for each person, which editor windows join |
| Little used when idle | Not measured | The limits below |

## How

1. **One engine.** What runs the agents runs with no window, once for each signed-in person, held by a lock that a dead
   process does not keep. Maya starts it, watches it and connects to it; an editor window opened later joins it.
2. **First way to try:** the editor itself, started with no window (a change in the fork). It keeps every agent and
   integration as it is. If it uses too much when idle, the extension's host alone, without the editor. Decided by
   measuring both, not before.
3. **A journal of steps that cannot be taken back.** Such a step is written down before it is done and again once its
   result is seen. After a crash, one with no result is never done again: Maya says what was under way and that it may
   have happened, and the person decides. An approval does not outlive the engine that asked for it.
4. **Started again** with a growing pause, and after three crashes in a row Maya says so and stops trying.
5. **Approval** uses the same gate as everywhere (`src/host/authority.ts`): the overlay is only another place to answer.

One limit follows from the rules: a voice is not an identity (AGENTS.md, section 4). A sensitive action, a payment for
one, is confirmed with the system's own sign-in (Touch ID, Windows Hello, a password), which takes a touch or a look.
Ordinary tasks need neither.

## How it is tested

On real Windows, Linux and Mac desktops, with the packaged programs. Only Maya is launched. Speech is played into the
microphone's input; the test makes no key press or click of its own, and fails if an editor window shows.

| # | Test | Passes when |
|---|---|---|
| 1 | Launch Maya only | The engine is up and connected, no editor window, one engine process |
| 2 | "Hey Maya", then a task in an app | Done and seen in the app; progress and the result were spoken |
| 3 | A follow-up while it works | The same task changes, no second one starts |
| 4 | Speaking over her, then "stop" | Her voice stops, the task stops, nothing more is done |
| 5 | A task that needs approval, said yes to, no to, and not answered | Done once; not done; not done |
| 6 | A sensitive action | Not done by voice alone |
| 7 | The engine killed while idle, during a harmless task, and just before, during and just after a step that cannot be taken back | Connected again; that step was done at most once, and Maya says what is not certain |
| 8 | Maya launched twice, the engine started twice, an editor window opened | One of each; the window shows the same chats |
| 9 | "Open the editor" | It opens; closing it leaves the engine running |
| 10 | Ten minutes idle, wake word on | Within the limits below |

Payments and deletions go to made-up pages and folders only.

**Limits, proposed and not yet measured or agreed:** connected within 10 s of launching Maya and within 5 s of a crash;
idle, Maya and the engine together under 2% of one processor core and 500 MB. The first measurement of today's versions
comes first; the owner then sets the numbers.

## Order

1. Measure today's idle use and start times on the three systems.
2. The engine with no window, one for each person, and Maya's watcher.
3. The journal, with tests 7 and 8, before anything else is built on it.
4. The approval overlay, in the same phase as planned.
5. The ten tests in CI. From then on they are mandatory for a release of the editor and of the Companion.
