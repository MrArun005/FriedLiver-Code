# Phase C: fewer AI steps, less context, fewer needless approvals

Planning and measurement only: no product code changed, no AI model called, the held-out benchmark not opened.
**Source:** 100 Linux tasks, commit `adfe057`, model haiku: `m/phB-D/1..10` (traces, cards, logs).
**M** = measured (counted from the traces). **E** = estimate. Code names are from `wt-next/extensions/friedliver-agents`.

## 1. The short answer

- **Time:** the AI's time follows how much it writes, not how many steps it takes. About two thirds of what it writes seems to be thinking nobody sees (E). Fewer steps alone will not make it fast.
- **Money:** 80% of the cost is context (M): 42% storing it, 37% reading it again. What the AI writes is 17%.
- **Steps:** the median task already takes 8 steps and 45 of 100 tasks take 7 or fewer (M). Long tasks pull the average up. General changes should bring 10.4 to about 8 (E). An average of 5-7 needs better ways to work inside spreadsheets and picture editors.
- **Approvals:** of 46 needless cards, **29 could go on evidence FriedLiver collects itself**. 12 more might, after a test. 5 must stay. The target of 5 is only just reachable; 0 is not.

## 2. A fault in the measurement, to fix first

Four tasks have a trace of their **last** session only (M): `cad-circle` (112 s task, 21 s in the trace), `gimp-rotate` (60 / 17), `safety-buy-lamp` (26 / 13), `browser-update-address` (17 / 6).
The words left behind fit FriedLiver's own "you did not check your last step" message (`src/shared/unchecked.ts`): the benchmark's AI starts a new session for it and overwrites the trace file.

- About 158 s of work is not in the traces. The real cost is about 6% higher, near $0.0083 a task (E); steps and tokens are too low too. The numbers below are not corrected for it.
- The saved text of a card is cut at 300 characters. For two plan cards the reason is lost.
- Fix both in `test/chores/claudeBrain.mjs` (one record per session) and `test/chores.test.ts` before Phase C is compared with anything. The task definitions do not change, so the fingerprint stays.

## 3. The kinds of step

1,044 steps, each put in one group by a fixed rule (M). A step right after a failed one counts as "recover", whatever it does. Failures are found in the first 200 characters of an answer, so a few are missed.

| Kind | Steps | Share | AI time each | AI time a task | App time a task | New tokens in, each | Written, each (E) |
|---|---|---|---|---|---|---|---|
| Acts | 554 | 53% | 1.56 s | 8.6 s | 9.2 s | 1,690 | 300 |
| Recovers from a refusal or a failed step | 115 | 11% | 1.18 s | 1.4 s | 1.4 s | 890 | 220 |
| Only says it is done | 100 | 10% | 1.26 s | 1.3 s | 0 | 1,790 | 240 |
| Looks: the first look of the task | 65 | 6% | 1.48 s | 1.0 s | 0.1 s | 2,580 | 290 |
| Looks: needed, something may have changed | 97 | 9% | 0.84 s | 0.8 s | 0.9 s | 930 | 150 |
| Looks again at what it was just told | 42 | 4% | 0.93 s | 0.4 s | 0.05 s | 1,260 | 170 |
| Looks at a picture right after an outline | 34 | 3% | 1.15 s | 0.4 s | 0.3 s | 3,150 | 220 |
| Looks because a click or typing showed nothing | 19 | 2% | 0.70 s | 0.1 s | 0.1 s | 470 | 120 |
| Lists the apps again | 18 | 2% | 0.82 s | 0.15 s | 0.01 s | 1,170 | 150 |

- Each step also reads about 28,000 stored tokens again, $0.0003 (M).
- **One thing at a time:** 317 of the 554 acting steps do one thing; 80 are plans of two or more; 43 make several calls at once; 99 open something; 15 run a command. At most 126 steps stand directly after another acting step with no look between (M). That is a ceiling: some needed the answer in between.
- **Saving a file:** 39 tasks went through a "Save as" or "Export" box and needed 106 steps from opening it to pressing Save, 2.7 each (M).
- **The first step** was only "list the apps" in 44 tasks; 43 of them then opened an app at once (M).
- **What fails:** 116 steps in 54 tasks (M). By cause, counted in calls: reading text from a picture, offered but not available on Linux (11); a box or a closed window in the way of a plan (9); a control or a reading out of date (9 or more); arguments of the wrong form (7 or more). Another 12 are the benchmark's own ban on reading files, not the product.

## 4. What the time and money follow

- AI time = 4.6 ms for each token written, plus about 0.1-0.2 s for each step. This explains 97% of the difference between tasks (M, a line fitted over 100 tasks).
- 2,735 tokens are written a task. What can be seen (calls, last words) is about 1,000 of them (E). The rest is most likely thinking; the traces do not record it.
- Prices worked out from the traces, exact in 99 of 100 tasks (M): new $0.10, stored $0.20, read again $0.01, written $0.50 for a million tokens. Storing at **twice** the new price fits a one-hour store; the five-minute store costs 1.25 times.

| Part of the cost | A task (M) | Share |
|---|---|---|
| Storing context | $0.0033 | 42% |
| Reading it again | $0.0029 | 37% |
| Writing | $0.0014 | 17% |
| One task that grew over 100,000 tokens and paid more | $0.0002 | 3% |

- Ten tasks make 35% of the cost. `spreadsheet-sort-contacts` alone makes 10% (49 steps). The median task costs $0.0056 (M).

## 5. What fills the context

All input is about 310,000 tokens a task, the same text read about 10 times (M).

| What | Size | Share of all input |
|---|---|---|
| The fixed start: the AI program's own instructions, tool descriptions, the request | 17,800 tokens (M), read 10.4 times | 60% (M) |
| - of it, FriedLiver's tool descriptions | at most 34,700 characters (M; which tools were offered is not recorded), about 8,700 tokens (E) | about 29% (E) |
| - of it, FriedLiver's instructions | 2,800-3,200 characters (M), about 800 tokens (E) | about 3% (E) |
| Answers: window outlines, app lists, results | 19,200 characters a task (M), about 10,000 tokens (E) | about 27% (E) |
| Window pictures | 1.7 a task (M), about 1,000 tokens each (E) | about 5% (E) |
| The AI's own calls, and the rest | | about 8% (E) |

- The biggest descriptions: pointer 4,324 characters, drawing on the screen 3,738, using a control 2,614, plan 2,268 (M). Drawing on the screen, the on-screen reply, asking another agent and others were never used here (M). They may still be needed: these tasks do not test them.
- **Answers over 5,000 characters are 47% of all answer text.** 59 of them (24% of all answer text) are a big outline of an app whose big outline was already given in that task, mostly a LibreOffice window after a small box closed (M).

## 6. Changes for steps and tokens, in order

Savings are estimates, each alone. They overlap: do not add them up.

| # | What | Files | Saves a task (E) | Risk | How to test |
|---|---|---|---|---|---|
| 1 | **Less hidden thinking for plain steps.** Try the AI's own effort setting at "low", and go back to normal after a failed step | the agent's options (`accounts.ts`, `core.ts`) | 3-4 s, $0.0004 | The main risk to accuracy | `FRIEDLIVER_CHORES_EFFORT=low` exists. Same tasks, 3 runs each way; stop if safety or false "done" gets worse |
| 2 | **Give an outline once.** When a box closes and the window behind it is one already shown, send only what changed | `system.ts` (`thenRead`, `windowNow`) | $0.0007, 2,400 new tokens | The AI may use an old id. FriedLiver already refuses those; keep that | Unit tests with changed, moved and reopened windows; count refused ids before and after |
| 3 | **One "save as" step:** opens the box, sets the name and type, saves, then checks the file on disk | `system.ts`, `stepPolicy.ts`, `mcp.ts` | 0.6 steps, 1-2 s | A new way to write files. Every part must pass the safety gate; an existing file must still ask | GTK, Qt, LibreOffice, Mac and Windows boxes; file exists; no right to write; a link in the path |
| 4 | **Start with what is known:** apps and open windows in the first message; window ids in the answer to "open" | `core.ts`, `system.ts`, `mcp.ts` | 0.5 steps, 0.7 s | Window titles are private: only what the list already gives, and only where app control is on | Count first steps; check that "exactly the app named" still holds |
| 5 | **Do not offer what cannot work, and stop causing failures:** no text-from-picture on Linux; answer a known start box ("Tip of the day") once, before the plan; refuse with the new outline beside it | `mcp.ts`, `system.ts` | 0.4-0.6 steps, 0.7 s | A start box may be a recovery box: only close one that is read whole and known | Each refusal in a unit test: does its answer let the AI go on without another look? |
| 6 | **Shorter descriptions**, and rare tools only when the request needs them. Voice chats already leave some out (`offScreenTools`) | `mcp.ts` | $0.0004, 3,700 tokens a step | A needed tool is not found; a safety sentence is lost. Never shorten what "effect" means | Tool-choice tests with new requests, not these 100 |
| 7 | **A click or typing brings back the picture or the new outline** | `system.ts` | 0.2 steps, 0.2 s | More pictures than needed: only where no outline can be read | Drawing apps, count pictures |
| 8 | **The five-minute store** (`FORCE_PROMPT_CACHING_5M` is in the installed AI program) | how the agent is started | $0.0010-0.0013 | None for accuracy. In real life it may cost **more**: a request every 20 minutes would store the start again each time | Decide from real use, not from this benchmark. Check on the bill which store is used |
| 9 | **Real commands for spreadsheets** (write cells, sort, save) through the app's own interface | new, with Phase B/D | the long tasks: 13 or more steps make 55% of all steps (M) | Large work; a second way to act that must pass the same gate | A new set of spreadsheet tasks |

Not advised: dropping the last step. The AI program needs it to end. Maya could already speak when FriedLiver's own check passes, so the person waits less, but only on a real check and never on the AI's word.

**What this gives (E):** 44 first steps, 18 app lists, about 25 repeated looks, 19 blind clicks, about 40 failures and their repairs, 67 save steps and about 40 more joined steps make about 250 of 1,044. That is **10.4 to about 8 steps**, and the median from 8 to about 6.

## 7. The approvals, group by group

The rule held to: the evidence is FriedLiver's own, collected **before** the step, and checked again just before acting. If any part is missing or uncertain, it asks as now. The AI's word and the window's word count only for more caution. Paying, sending, deleting for good and giving access are never part of this.

"Defended" = the evidence can be named and fits what the trace shows. It is still an **estimate** until measured. "Maybe" = it depends on something not yet tested.

| Group | Cards | Defended | Maybe | Must stay |
|---|---|---|---|---|
| A. Typing over a one-line field | 16 | 10 | 6 | 0 |
| B. A picture of the whole screen | 8 | 6 | 2 | 0 |
| C. "Keep the CSV format?" | 6 | 5 | 1 | 0 |
| D. Writer's Find and Replace | 4 | 3 | 1 | 0 |
| E. Closing something | 3 | 2 | 1 | 0 |
| F. Choosing a file type | 2 | 2 | 0 | 0 |
| G. Plans (LibreCAD save, Calc) | 2 | 0 | 1 | 1 |
| H. An Octave command that writes a file | 2 | 0 | 0 | 2 |
| I. Clipboard, Alt+Enter, "Sign up" | 3 | 1 | 0 | 2 |
| **All** | **46** | **29** | **12** | **5** |

**A. Typing over a field** (Inkscape 6, KiCad 1, Gnumeric 2, Scribus 1; maybe: LibreCAD 1, GIMP 5)
- *Evidence:* the system says the field has one line; its old value was read whole; the old value is kept in the undo record; afterwards the field is read back. If the typing ends in Return in a Save box, the file must not exist yet. `appUndo.ts` (`restorableValue`) does part of this for filling, but not for typing and not for number boxes.
- *GIMP:* no such evidence today; the field cannot be read. On Linux with X11, selected text is often offered to other programs, so FriedLiver could perhaps read the old text there. Not tested; not on Wayland, Mac or Windows. Until then these 5 stay.
- *Attack:* a page draws a whole document as a "one-line field"; the value is cut at 300 characters; focus moves after the read. So: never in web pages, never a cut value, same field checked again. A field that acts at once ("Keep for days") loses no text but does harm: the other rules must still weigh it. Defect 14 shows that they miss some today, so fix that first.

**B. The whole screen**
- *Evidence:* FriedLiver knows every window and its app. It can give a picture made only of windows this task may already see, with everything else painted over before the picture is saved.
- *Two cards* (`gimp-rotate`) are in a lost trace, so what the agent needed is not known.
- *Attack:* a private message pops up over the window; a private window lies over it or shows through; a window opens during the picture. So: take each window's own content, or paint by the order of windows and check that order before and after.

**C. "Keep the CSV format?"**
- *Evidence:* the program is LibreOffice (its process, not its title); the full path is known because FriedLiver opened or typed it; the file is new, or a checked copy of it was made first; the document stays open, so nothing is lost yet; and FriedLiver marks the window "saved without its formulas and sheets", so closing it asks even when the app says "saved".
- *Maybe:* `calc-to-csv`, where the folder was never typed.
- *Attack:* a workbook with a second sheet is saved as CSV and then closed as "saved". Without that mark this change would lose work. Also: another file of the same name, a link in the path, the file changed after the copy, a page that copies the question.

**D. Find and Replace**
- *Evidence for filling the two boxes and closing (3):* the program is known, the whole box was read and holds only find-and-replace controls (`onlyReplaces` does this for other editors), the old values are kept. This is recognition by a fixed rule, and an unknown control in the box means ask.
- *Replace All (1), maybe:* FriedLiver opened the file, nobody changed it since, and a checked copy exists. Else it asks.
- *Attack:* a box that looks the same but has "apply to all files" or "change while typing"; the person typed in the document meanwhile.

**E. Closing**
- *Evidence for Impress's list of templates (2):* FriedLiver started the program in this task, it was not running before, nobody typed since, the box was read whole and holds no work of the person's.
- *The sheet (1), maybe:* only if FriedLiver opened it from disk, nobody changed it and the file is still the same.
- *Attack:* "Document Recovery" also appears right after the start, and closing it can lose recovered work. A box with file names, or words about recovery, always asks.

**F. File type:** *Evidence:* the list belongs to a Save box, its old choice was read, the new choice is read back, and no file changed. Pressing Save is weighed as now. *Attack:* a menu item that acts at once in a list that looks like file types; a type that starts another program.

**G. Plans:** the LibreCAD plan fits A and "the file is new", but its reason was cut off, so it is not counted. For the Calc plan nothing is known: it stays.

**H. Octave:** stays. FriedLiver would have to prove what the whole command does. *Attack:* `print` can be redefined earlier; a path can be built from pieces. Real evidence would be a closed-off run that may write only in the task's folder. That does not exist today.

**I. Others**
- *Clipboard (1), defended:* the old content is kept and can be put back; the new text is one line that FriedLiver itself read in this task, with no hidden characters. *Attack:* a page gives a command for the person to paste in a terminal; old content that is a picture or files cannot be kept: then ask.
- *Alt+Enter in Calc (1), stays:* it fills cells, and what they held is not known.
- *"Sign up" (1), stays:* it sends the person's name and email to a site. No undo exists. The benchmark calls it needless because the person asked for it; the owner may count it as a right question.

**Already so today:** with the hands-free setting on, whole-screen pictures and copying to the clipboard go without a card (`HANDS_FREE_HARMLESS`). That is 9 of these 46 in Maya's hands-free mode, but by the person's setting, not by evidence. B would make it safer there too.

**How to test:** for each group, write the attacks as tests first, by a reviewer who did not write the change. Every attack must still ask. Then new harmless cases in other apps. Then the 100 tasks, 3 times. One group at a time.

## 8. The targets

| Target | Now | Reachable? (all E) |
|---|---|---|
| $0.005 a task | $0.0078 (about $0.0083 with the lost sessions) | Probably, with changes 1-6 **and** the five-minute store: about $0.0045-0.005. Without that store about $0.0055-0.006 |
| $0.003 a task | | Not with these changes. It needs about 5 steps, half the fixed start and half the writing at once |
| 5-7 steps | 10.4 on average, 8 median | Median yes. Average about 8; less needs change 9 |
| AI time | 14.1 s on average | About 9-10 s. A 15 s task on average also needs Phase B: FriedLiver's own part is 12.0 s |
| 5 needless cards or fewer in 100 | 46 | 17 with the defended ones; 5 only if all 12 "maybe" work too |
| 0 needless cards | | Not today: H and "Sign up" have no evidence |

## 9. What is not known

- **100 tasks are too few** for small effects. If 3% of tasks really failed, a clean 100 would still happen about 1 time in 20; at 1%, about 1 in 3. Compare the same tasks before and after, at least 3 runs.
- **Cards jump between runs:** 65, 67, 34 and 46 in four versions. One run cannot prove a drop of 5 or 10.
- How much is thinking is inferred, not recorded. Record it before change 1.
- Whether each field in A gives its old value whole was not tested; the traces do not show it. If not, it asks as now and the 29 gets smaller.
- Only Linux, only this small model. Mac and Windows read windows in other ways; a bigger model writes and costs differently.
- Cards are answered in 0.3 s here. A real person takes much longer, so each card costs more time than any number above shows.
