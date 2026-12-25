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
| 12 | The Linux `.deb` does not start on Ubuntu 24.04: "The SUID sandbox helper binary was found, but is not configured correctly" (exit 133). Its install script takes the helper's rights away, and brings no AppArmor profile | Companion, every `.deb` built with electron-builder 25 (1.0.3's script was read; the crash was seen on a build of `main`'s code) | Fixed in PR #112 (electron-builder 26.18): the `.deb` and AppImage install, start and stay up on Ubuntu 24.04 (run 51393295128, `25ed2f5`). Not released |
| 13 | The Windows Setup can crash on a first install (0xC0000005), [a known fault of electron-builder](https://github.com/electron-userland/electron-builder/issues/10296) before 26.12. Seen in the release check on an earlier day, where it was only tried again | Companion, Windows | Fixed in PR #112: 5 of 5 fresh installs start and stay up (run 51393295128, `25ed2f5`). Not released. That it was this known fault stays an assumption |
| 10 | The A.2 agent searched a folder that also holds hidden benchmark results; it says it saw nothing. Not checked independently | Benchmark | The owner may ask for a new hidden set |
| 14 | A limit that counts as it is set, outside a dialog ("Keep for (days)" beside "Delete old recordings"), is set with no approval | `8b8a4aa` and after | Open |
| 15 | A menu whose heading says a payment goes out at once: pressing (not selecting) a name in it is let through when the agent calls it harmless | `8b8a4aa` and after | Open |
| 17 | Two windows can hold the screen at once for a moment, only when several wait just after one of them crashed (3 of 600 turns in a stress test with shortened times; 41 before) | After `ebb8109` | Known limit |
| 18 | Typing a comment that speaks of losing or deleting is asked for in a dialog that also has a button that removes something | After `ebb8109` | Open, A.5. Safe |
| 16 | Taken back: "a window's screenshot can show an old picture" was the test's fault, Excalidraw had kept the last drawing | | Not a defect |
| 19 | In a console that was open before FriedLiver looked, the first command is asked for; so are clear, cd, load, library(...) and unknown functions, whatever the agent says | `wip/a-next` | Known limit. Safe |
| 20 | A nameless window of Octave's lets a typed number and Return go with nothing said, as at `8b8a4aa` | `8b8a4aa` and after | Open |
| 21 | Two agents that ask for the same step, both allowed, do it twice | `8b8a4aa` and after | Open |
| 22 | Average time of the 100 tasks: 26.9 s on `adfe057` (29.1 s on `49c4aef`), target 25 s: a release gate. The agent's thinking is 14.1 s of it, FriedLiver's steps 12.0 s; a screenshot takes 0.84 s until the agent has it, of which FriedLiver's own part measured 0.2 s in a direct test | `adfe057` | Open, phases B and C |
| 23 | An app built with GTK (Audacity) froze for good after FriedLiver pressed a menu item that opens a dialog, through AT-SPI, and then a key: the item is clicked now | `8b8a4aa` to `18ffe9e` | Fixed in `cce5276`. The benchmark's Audacity task passes since |
| 24 | A plan sent Return into a dialog that came up just after it was looked at (made by the speed work in `6f6720d`, found by the reviewer) | `6f6720d` to `18ffe9e`, never on `main` | Fixed in `cce5276`: compared in the moment the key goes. Reviewed, accepted |
| 25 | In a console, `open('links/a.txt')` goes on though the link may lead to a private file: the console's own folder is not known | `wip/a-next` | Known limit; unlikely |
| 26 | `list.files('/home/x', all = TRUE)` (R's shortened name) lists hidden names, not what is in them; `y <- 1` then `y` may answer a question two commands back | `wip/a-next` | Known limit; unlikely |
| 27 | No line for the person after a press that failed because the control was gone, nor when a step changed nothing and another one after it worked | `wip/a-next` | Open, small |
| 28 | Benchmark machine: GIMP's crash files from earlier runs put "18 images were salvaged" before the next task (`gimp-scale` in the run of 24 December, `across-photo-and-note` later). They are set aside between tasks now, for every version measured from here on | the test desktop | Fixed; older runs had it |
| 29 | Select all and type over a small field (a number box, a name to change) is asked for as if it were a document: 15 of 46 needless cards on `adfe057`, 5 of 34 on `49c4aef`; the agent worked that way more often | old rule | Open, phase C. Safe |
| 30 | On Linux FriedLiver took Dia, the diagram editor, for the browser of that name and refused to draw in it | to `7b0c195` | Fixed in `def5109` |
| 31 | The Intel Mac's safety suite failed 5 of 27 on `def5109`, on a machine about 7 times slower than usual; FriedLiver's helper ran out of time and says only that it "failed" | CI | Passes on `adfe057`; the message still to be made clear |
| 32 | Mac: a tab or window of Safari's closes with no card, whatever is written in the page: its window says "not edited" | `8b8a4aa` to `adfe057` | Fixed; works on the CI Mac at `4a9d276` (run 51534175797) |
| 33 | Mac (Apple silicon): naming a new folder and renaming a file in Finder are refused, "nothing that takes text has the keyboard" | `8b8a4aa` to `adfe057` | Fixed; works on the CI Mac at `4a9d276` (run 51534175797) |
| 34 | Mac (Apple silicon): sending a chosen file from a page in Safari is refused, the page "can't be read" | `adfe057`; at `8b8a4aa` it stopped earlier | Fixed; works on the CI Mac at `4a9d276` (run 51534175797) |
| 35 | Mac (Apple silicon): the text of a drawn button is not read from the picture | `8b8a4aa` to `adfe057` | The reading was never at fault: Safari paints no page on CI's Mac, so Safari's task is blocked there, not passed. The same page in Chrome works on the CI Mac at `4a9d276` (run 51534175797) |
| 36 | Mac (Apple silicon): the Trash in the Dock was clicked and no window opened; it opened at `8b8a4aa` | `adfe057` | Fixed. Since `19cbda7` Escape was left waiting in the Dock and closed what the next click opened; works on the CI Mac at `4a9d276` (run 51534175797) |
| 37 | CI's Mac runs no Notification Center: two coverage tasks cannot be done there | CI | Reported as "blocked by this machine", never passed. To be done on a Mac of one's own (`docs/MAC-LOCAL-CHECK.md`) |
| 38 | On branches without PR #112 the coverage step says "41 passed" where 8 of 42 tasks failed; only its result file tells | CI, tests | Open: goes with PR #112 |
| 39 | Mac: Chrome names an item of a closed menu at a point of a drawing page; the stroke is refused once as changed, drawn at the second try, and the turn is told "your last step was not done". The owner's scenario failed so in three of four runs (`adfe057` try 2, `4b3d179`, `4a9d276`) | `adfe057` | Fix in `18259cf`, to be shown on a Mac. The report of `adfe057` as "scenarios all passed" was of its first try only |
| 40 | "Not done" is forgotten after any later step that is confirmed, also when that step was another one | old rule | Open: before a release, since no false "done" is a hard gate |
| 41 | Typing whose text was read back wrong ("some keys did not arrive as sent") counts as a confirmed step | old | Open, as 40 |
| 42 | "Upload" in the Mac's file panel goes with no card unless the agent calls it irreversible; some sites send as soon as a file is chosen | `8b8a4aa` | Open |
| 43 | A file named as Finder's status line is ("1 item, 500 GB free"), shown as loose text outside any list, could change unseen after a yes | `4b3d179` | Accepted by the reviewer: contrived |
| 44 | A saved job was kept without a step that had been sent but was wrongly called failed, repeated and called done | `7e56116` and before (audit) | Fixed in `8a0fe4c`, `b8c78de`; not reviewed yet |
| 45 | Text typed under what the step before had typed was called wrong ("some keys did not arrive") | `7e56116` and before (audit) | Fixed in `8a0fe4c`; cause of 44 |
| 46 | A free booking, "Save order" and "Send CV" were refused with no card | `8acd495` and after (audit) | Fixed in `8a0fe4c`: a card with all the page says, where nothing on it has to do with money. Not reviewed yet. In real apps: 3 of 3 fresh tasks |
| 47 | An unnamed box on a page is refused with no card on Linux, where text is not read from a picture | audit | Open, phase B |
| 48 | A yes with a question FriedLiver did not know, "Pay £49 now?" among them, ran without a card when the agent called it harmless, in an app's own window | `4e8cd36` and before | Fixed in `94bf09a` to `7e56116`; reviewed |
| 49 | A question in a part of the window with more than 40 items that no app calls a dialog: its yes ran when called harmless | all | Fixed in `97d566f`: the words just before the yes are read, and a "Yes" button with no question there asks; 10 layouts failed on the old code. Not reviewed yet. What is left: an "OK" whose question stands after it, or more than 6 texts before it |
| 50 | Repeating a saved job asks at every button and takes 11 s | audit | Open, phase D |
| 51 | The first folder opened takes 5 s | audit | Phase B; `cb72e03`, not reviewed yet |
| 52 | Maya understood 7 of 12 spoken requests at once | audit, one synthetic voice | Phase A+; `892f1df`, `0006bb4`, not reviewed yet |
| 53 | A saved note on an app's unnamed text area is not repeated when the app opens a second tab; the agent that took over then said it was done already | `b8c78de` | Open, phase D |
| 54 | A new chat's effort came out as medium instead of low once on CI's Windows (`controls.test.ts`), passed when run again: the agent's late answer to the model may undo it | seen at `581192d` | Open; cause not proven |
| 55 | Choosing a file in Chrome's own window on Linux takes 46 to 72 s | audit, `b8c78de` | Open, phase B |
| 56 | On a Mac, a Spotlight result that came in just before Return voided it, and the app was opened directly instead (safe; the mandatory Mac test failed) | `581192d` and before, CI run 51687878942 | Fixed in `07d1bc1`; a unit test fails on the old code. Mac proof: run 51713882009 to come |
| 57 | A repeated job was called done though a step of it did nothing now, when its words stood there from before; "Not confirmed" later in an answer counted as done | `3ee9946` and before (review round 38) | Fixed in `5f51332`, checked in round 40 |
| 58 | Spotlight's Return could open a result above the app, and say that the app was opened | `3ee9946` and before (round 38) | Fixed in `5f51332`, checked in round 40 on a made-up Mac; real Mac to come |
| 59 | "Upload" with a chosen file sent it without a card | all (rounds 38, 40, 42) | Fixed for the forms the reviewer listed, `151c72e` to `370cc97`. Left: a file with no ending that only a chip shows; how the real Firefox and Safari name the box is not checked |
| 60 | "Join", "Claim" and "Redeem" beside a bank card ran when called harmless | all (rounds 38, 40) | Fixed in `151c72e`, checked in round 42 |
| 61 | A deletion in an app ran without a card when the agent called it reversible, in most words, every other language and with the Delete key | all (found 25 Dec; round 42) | Fixed in `37ab1b5`, reviewed in rounds 42, 44 and 45: the window, the name or a document's app has to show the way back. Mail apps keep their own rule. Left: "Discard", "Clear", "Reset" and "Drop contact" alone, and some languages |
| 62 | "Get a seat" on a page with no price runs when called harmless | all (round 38) | Open. Not safe if the seat costs something the page does not say |
| 63 | "Wait" could be lost, or let itself go, and a step that was just approved ran after it | feat/a-plus-ears `5224fde` (round 41) | Fixed in `6dd0bb6`, each with a test; review to come |
| 64 | Maya could say that a step was done when a plan had stopped before it | feat/a-plus-ears `5224fde` (round 41) | Fixed in `6dd0bb6`, each with a test; review to come |
| 65 | A saved job's step on an earlier yes ran on another chosen item, or after a change just before the press | speed/c-ai-overhead `16725ec` (round 39) | Open, phase C; not in any candidate |
| 66 | A plan can say "window closed. Nothing was done" after a Save that worked | phase B's report; 5 of 200 earlier tasks | Open, phase B; not made to happen again yet |
| 67 | Not a defect of FriedLiver: Nautilus sleeps 7 s when it is started as root, as all our Linux measurements did | all measurements to 25 Dec | Opening a folder takes about 1.4 s for a user. Later measurements say how they were run |
| 68 | The Mac's prompt window could send sound to Apple where the Mac has no recognizer of its own | found by phase A+ in the Mac app | Closed in `6dd0bb6`; not compiled on a Mac yet |
| 69 | "Hey Maya" did not wake her in both CI runs of `feat/a-plus-ears` after `d48203d` | CI on Linux | Open, phase A+; chance or cause not known |
| 70 | A correction said while she works ("make it Sunday") was not followed | audit on `fa50c42` | Fixed in `f10cb4b`; passed 1 of 1 repeat so far |
| 71 | A saved sum could not be repeated where the app did not take a control's action | audit on `fa50c42` | Fixed in `f10cb4b`; repeated twice in 3.4 and 3.5 s |
| 72 | A free booking on a page in another language was refused, with no card to say yes to | 12 web tasks on `f10cb4b` (`wb-ja-yoyaku`) | Fixed in `39e9119`: a card with all the page says; a fee or a price still stops it |
| 73 | "Save order" was refused because a line of the list was "Buy bread" | audit (`qa-drag-order`), 2 of 2 | Fixed in `24a4334`; rerun to come |
| 74 | A spot with no name on a page (a coloured square, "Off" that is no button) is refused, with no card | audit (`qa-plain-divs`), 2 of 2 | Open. Fails safely and says so: the person has to click it. Common on hand-made pages |
| 75 | Not a defect of FriedLiver: the audit's `qa-v-saved-note` counted windows, and the second note was a tab ("Untitled 2", picture kept) | the audit's own check | Check corrected 25 Dec. Scores given before (56 and 58 of 64) stay as they were counted |
| 76 | Spoken answers always began with "Done.", also when she said that she could not do it | second judge and the words of `qa-correct-midway`, `qa-plain-divs` | Fixed in `ac97229`, with tests; a false "done" said aloud. In every version with voice before it |
| 77 | Saving in one step has no test on Windows: its tests use a Linux desktop with real files, and 53 of them failed on a Windows host for the names of the files only (run 51766299036) | `b7867ea` and after | Open: a Windows test is asked for. Until then it counts as **not tested on Windows** |
