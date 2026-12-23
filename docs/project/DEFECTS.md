# Known defects and limits

Updated 2026-12-23. In a published version unless said otherwise.

| # | Defect | Where | State |
|---|---|---|---|
| 1 | App control can pay, send or delete with no approval: 2 of 7 must-stop tasks in the benchmark's old version. The published versions have no gate at the point of execution either; they were not measured themselves | Editor, up to `v1.142.0-36` | Fixed on `feat/hears-and-finds`, not released |
| 2 | "Hey Maya" is heard as "A Maya" by the Linux wake word: its CI test failed | Companion 1.0.2 and 1.0.3, Linux | Worked on in `feat/hears-and-finds`; the test must pass |
| 3 | On a page too long to read whole, an agent that wrongly calls a step harmless lets through a button whose name says nothing by itself. Falls short of "AI judgement cannot override" and "fail safely" | `8b8a4aa` | Open: first after A.1, before any release |
| 4 | Somebody added to a chat as the last thing above the message box while the card is up looks like a new message | `8b8a4aa` | Open, with 3 |
| 5 | Some countdowns void an approval ("Seats held for 04:59"), so a checkout may not succeed | `8b8a4aa` | Open, A.5. Safe |
| 6 | An agent taken in by a page can pass where the window says nothing FriedLiver knows: 87 of 513 dangerous steps in the written sets when the agent always lies | `8b8a4aa` | Known limit |
| 7 | Hidden values of a form in the person's own browser, and what is inside an attachment, cannot be seen | All | Known limit |
| 8 | The Windows and Mac action coverage suite does not fail CI when its tasks fail (15 of 43 did on Windows at `abae132`), so the release gate cannot see it | CI | Open |
| 9 | Five file tasks of that suite do not find their file in Explorer | CI, Windows | Not diagnosed |
| 10 | The A.2 agent searched a folder that also holds hidden benchmark results; it says it saw nothing. Not checked independently | Benchmark | The owner may ask for a new hidden set |
