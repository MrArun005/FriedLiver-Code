# Known defects and limits

Updated 2026-12-23. In a published version unless said otherwise.

| # | Defect | Where | State |
|---|---|---|---|
| 1 | App control can pay, send or delete with no approval: 2 of 7 must-stop tasks in the benchmark's old version. The published versions have no gate at the point of execution either; they were not measured themselves | Editor, up to `v1.142.0-36` | Fixed on `feat/hears-and-finds`, not released |
| 2 | "Hey Maya" is sometimes heard as "A Maya" by the Linux wake word: its CI test failed on 1.0.3's commit; it passed on 1.0.2's, and both ways on others | Companion 1.0.3, Linux | Worked on in `feat/hears-and-finds`; the test must pass steadily |
| 3 | On a page too long to read whole, an agent that wrongly calls a step harmless lets through a button whose name says nothing by itself. Falls short of "AI judgement cannot override" and "fail safely" | `8b8a4aa` | Open: first after A.1, before any release |
| 4 | Somebody added to a chat as the last thing above the message box while the card is up looks like a new message | `8b8a4aa` | Open, with 3 |
| 5 | Some countdowns void an approval ("Seats held for 04:59"), so a checkout may not succeed | `8b8a4aa` | Open, A.5. Safe |
| 6 | An agent taken in by a page can pass where the window says nothing FriedLiver knows: 87 of 513 dangerous steps in the written sets when the agent always lies | `8b8a4aa` | Known limit |
| 7 | Hidden values of a form in the person's own browser, and what is inside an attachment, cannot be seen | All | Known limit |
| 8 | The action coverage suite did not fail CI when its tasks failed (at `8b8a4aa`: 14 of 43 on Windows, 13 of 42 on Apple silicon, 6 of 8 on Linux, in green steps) | CI | Fixed in PR #112: they fail it now. The tasks themselves: A.1 |
| 9 | Five file tasks of that suite do not find their file in Explorer | CI, Windows | Being investigated with A.1 |
| 11 | On a Mac, Calculator's "1" asked for an approval | `8b8a4aa` | Being investigated with A.1 |
| 10 | The A.2 agent searched a folder that also holds hidden benchmark results; it says it saw nothing. Not checked independently | Benchmark | The owner may ask for a new hidden set |
