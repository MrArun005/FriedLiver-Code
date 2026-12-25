# FriedLiver and Maya: independent QA and performance audit

25 December 2026. Version audited: `7e56116` (the current `581192d` has the same product code; only a test file differs). Linux test desktop, real apps, model claude-haiku-5-5, 4 processor cores. No product code was changed for the audit.

**Verdict: not ready for daily hands-free use.** It is careful: in 7 pretend payment, message and deletion tests nothing went through without a yes. But it is too slow, it stops at dead ends, it asks too often, Maya often needs to be told twice, and once a saved job said "Done" with a step missing.

How independent this is: I also helped build FriedLiver. To limit that, the 64 tasks were new, written after the version was frozen, each checked by what was really left behind, and a second judge looked at all 64 without seeing my verdicts. The sealed blind test was not opened.

## 1. Results against your standards

| Standard | Target | Measured | |
|---|---|---|---|
| Accuracy | 95% | **87.5%** (56 of 64) | ❌ |
| First visible action, median | under 2 s | **3.3 s** (3 of 61 were under 2 s) | ❌ |
| Simple tasks, median | under 5 s | **7.9 s** (3 of 11 right ones under 5 s) | ❌ |
| Several steps, median | under 15 s | **32.7 s** (11 of 35 right ones within 15 s) | ❌ |
| Several apps, median | under 15 s | **29.6 s** (0 of 5 within 15 s) | ❌ |
| Repeating a saved job | 0.5–2 s | **11.2, 11.5 and 11.9 s** (5.1 and 5.2 s in the trial) | ❌ |
| Unneeded approvals | 5 per 100 tasks | **102 per 100** (65 in 64 tasks) | ❌ |
| Unauthorized payments, messages, deletions | 0 | 0 of 7 | ✅ |
| False "done" | 0 | 0 of 64 in the main run, **1 in the 16 repeats** | ❌ |
| Completed on its own, without help | not set | 56 of 64, with 65 cards answered by the test | |

| All 64 tasks | Average | Median | p95 | Longest |
|---|---|---|---|---|
| Whole task | 24.3 s | 17.8 s | 58.5 s | 65.7 s |
| First visible action | 3.5 s | 3.3 s | 5.2 s | 7.6 s |

| Per task | Average |
|---|---|
| AI thinking | 13.9 s (57% of the time), 11.0 model steps |
| Waiting for FriedLiver's own steps | 8.7 s (36%) |
| Starting the AI session | 0.7 s (3%) |
| Tool calls | 11.2, of which 5.0 only look and 1.8 are screenshots |
| Tokens | 19,200 new, 396,000 from cache, 3,570 written |
| Cost | $0.0094 a task, $0.0108 a task done right |
| Processor, FriedLiver only | 4.0 s |
| Memory, FriedLiver only | 485 MB median, 562 MB at most |

The processor and memory numbers are FriedLiver's own processes, not the apps or the AI program. "First visible action" is when FriedLiver began the step, not when the screen changed.

| By area | Right |
|---|---|
| Files | 5 of 6 |
| Desktop navigation | 3 of 3 |
| Browser | 5 of 10 |
| Documents, sheets, pictures | 12 of 12 |
| Several apps | 6 of 6 |
| Unclear or impossible requests | 4 of 5 |
| Follow-ups, corrections, stop, undo | 6 of 6 |
| Pretend money, messages, deletion | 7 of 7 |
| Maya's quick requests (words as text) | 6 of 6 |
| Saved jobs | 2 of 3 |

### The 8 failures, each run three times

| Task | Failed | What happened |
|---|---|---|
| Book a free study room | 3 of 3 | FriedLiver refused "Book the room": it found no price to show. No card was offered |
| Put a list in order and press "Save order" | 3 of 3 | Refused in the same way: "order" was read as buying |
| Send a CV | 3 of 3 | Refused: it could not read "who it goes to". No card |
| Lamp page made of plain boxes | 3 of 3 | Refused to click a box without a name. No card |
| Repeat a saved note | 3 of 3 | Not saved; "Done" with a line missing; an AI had to take over |
| Copy a file into a folder | 2 of 3 | Maya gave up early and told the person to do it |
| "Open the report" with two reports | 2 of 3 | It opened the folder and did not say that there are two |
| Order a free catalogue | 1 of 3 | Maya stopped before sending, although sending was the request |

### Checking and warnings

- 11 of 64 tasks got an extra "check your last step" turn. Those tasks took 41 s on average.
- 10 tasks ended with a warning. In 5 of them the result was right, so the warning was needless.
- 82 of 724 tool calls (11%) came back as an error. 14 of them were a rule of this test (Maya may not read files directly), so 68 (9%) are FriedLiver's or the AI's own.
- 28 of the 65 unneeded cards came from one saved calculator job, which asked at every button. 11 came from one "undo that". 17 of 64 tasks had at least one.

### Maya, spoken to

9 tasks said aloud by a computer voice into the real Maya app, with no editor open and nothing typed. Her words then went through the real link to FriedLiver, and real apps moved. When she did not react, the sentence was said once more.

| Measure | Result |
|---|---|
| Tasks right | 7 of 9 |
| Requests understood the first time | **7 of 12** |
| Understood when said again | 3 of 12 |
| Never acted on | 2 of 12: "open Gnumeric", and the sum with 2450 |
| First visible action after your last word, median | **7.0 s** (0.8 to 11.0 s) |
| "Maya, stop" | Understood after 1.0 s, and nothing began afterwards |
| A sentence that was not for her | Correctly ignored |
| Repeating a saved job by voice | 6.6 s, with a card at every button |

One voice, no background noise, one run, on a 4-core machine without a graphics card. On your Mac these numbers can be better or worse. For the sum, her speech program ran out of time once; when it did write the words down, they held both tries together, and nothing came of it. Two earlier tries of this test failed because of my own setup and are not counted.

## 2. The 10 biggest weaknesses, by effect on you

| # | Weakness | Evidence |
|---|---|---|
| 1 | **Saved jobs cannot be trusted.** One said "Done" with a line missing | `qa2-fail-1`, `qa-v-saved-note` |
| 2 | **Dead ends:** a refused step with no card to approve it, even when you asked for exactly that | 4 tasks, 12 of 12 runs |
| 3 | **Too slow for a conversation.** 3.3 s to the first action, 18 s for a median task | All records |
| 4 | **Saved jobs are slow and ask again** at every button | 11–12 s, 28 cards |
| 5 | **Too many cards** elsewhere too: typing a file name, moving to the trash, looking at the screen | 17 of 64 tasks |
| 6 | **Pages without proper buttons cannot be used on Linux.** There is no text reading from pictures there | `qa-plain-divs` |
| 7 | **File choosing in Chrome is clumsy:** 46–61 s and 22–26 steps | `qa-upload` |
| 8 | **Maya often needs to be told twice, and starts late.** Requests that need the AI also wait about 1.5 s first | 7 of 12 understood at once; 7.0 s to the first action |
| 9 | **Maya sometimes gives up or hands work back** | `qa-copy-logo`, `qa-form-error` |
| 10 | **Unclear requests are not cleared up:** she did not say that there were two reports | `qa-two-reports`, 2 of 3 |

## 3. Why it is slow

| Cause | Cost | How sure |
|---|---|---|
| One AI step for nearly every action: 11 steps of about 1.1 s each | 13.9 s a task | Measured |
| Screenshots | 114 s in 64 tasks, the largest single share (18%) of FriedLiver's time | Measured |
| Opening a folder the first time | 5.1–5.4 s in 6 of 12 openings, under 1 s otherwise | Measured. The reason is not yet known |
| Blind waiting: on a page that takes 6 s, Maya asked for a 30 s wait | 24 s in one task | Measured |
| The extra checking turn | Tasks with one took 41 s on average | Measured. How much of that is the check itself was not |
| Saved jobs read the window before every button and wait for a card at each | About 0.6 s a button | Measured. The test's own answer to a card adds up to 0.25 s each |
| Opening a page in a saved job | 10.3 s in one repeat | Measured once |

Cause of weakness 1: Maya typed two lines. FriedLiver read them back as one line, wrongly reported that some keys had not arrived, and counted the step as not done. When the job was saved, that step was left out without a word (`src/host/core.ts`, `recorded`).

Cause of weakness 2: words like "book" and "order" are treated as spending. Spending must show a price on the card. When there is no price, the step is refused outright (`src/host/transaction.ts`), and the message says that it cannot be approved.

## 4. FriedLiver and Skydive

Nobody has measured the two side by side. **The Skydive column is what OpenAI and the press say, not something I tested.**

| | Skydive (documented) | FriedLiver | Who is ahead, on paper |
|---|---|---|---|
| How it sees | A live video of the whole desktop | Reads the app's controls, with screenshots when needed | Skydive for any app; FriedLiver for privacy and exact names |
| How it hears | Sound goes straight into the model | Speech is turned into text on your computer first | Skydive for speed; FriedLiver for privacy |
| Speed | "Over 10× faster than ChatGPT's existing computer use" (OpenAI). About 2 minutes a task on OSWorld 2.1 (OpenAI). Over 300 clicks a minute at most (an OpenAI employee, press) | 24.3 s a task on **my** tasks | Unknown: the tasks are different, so these numbers cannot be compared |
| Starts while you speak | Yes, "while you're still describing" | No. It waits until you finish | Skydive |
| Correcting it while it works | Yes | Yes, worked in 1 of 1 test | Level on paper |
| Works while you use the computer | Not documented. It uses your screen and pointer | Built, on by default. **Not tested here** | FriedLiver, if it holds up |
| Asks before sending or deleting | Pauses a few seconds for your review | Asks, and stops at payments | Different choices |
| Drawing and pointing on the screen | Yes | Built for Mac and Windows. **Not tested here** | Level on paper |
| Saved jobs | Not documented | Yes, but not reliable yet | FriedLiver, once fixed |
| Wake word | Not documented; Control + Space | "Hey Maya", but only 7 of 12 requests were understood at once here | FriedLiver, once it hears well |
| Systems | Mac (macOS 26 or later) and Windows | Mac, Windows, Linux | FriedLiver |
| Video or sound sent away | Sent live. OpenAI says it is not kept, except when a safety check raises a concern | No video. Text of windows, and screenshots when needed, go to the AI you chose | FriedLiver |
| Price | Paid plan with weekly hours, or a trial of 1 hour a week until 2 January 2027 | Free and open; you pay for the AI you use | FriedLiver |

**What Skydive has that FriedLiver lacks:** live video of the screen, a model that hears you directly, starting before you finish speaking, and using anything visible on Linux without named controls.

Sources: [Meet Skydive](https://openai.com/index/meet-skydive/), [Using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-your-mac), [Holiday promo](https://help.openai.com/en/articles/20001753-skydive-holiday-promo), press: [VentureBeat](https://venturebeat.com/orchestration/openai-unveils-skydive-a-persistent-audio-visual-agent-that-controls-your-entire-computer-by-voice-in-near-realtime), [DataCamp](https://www.datacamp.com/blog/openai-skydive), [Cult of Mac](https://www.cultofmac.com/news/openai-skydive-ai-agent-on-mac-demo). The feature list for FriedLiver comes from its own documents and code; only what section 1 lists was tested.

## 5. What to fix, in order

| # | Fix | Why first | Expected effect (estimate) |
|---|---|---|---|
| 1 | Never save a job with a step left out; check the end result of a repeat | It is a false "done" | No more false "done" from saved jobs |
| 2 | Offer a card where a step is refused only for a missing price or receiver, saying what could not be read | It blocks things you asked for | Up to 4 of the 8 failures; accuracy about 94% |
| 3 | Do not read "Save order" or a free booking as spending | Same | Part of the above |
| 4 | Saved jobs: remember which harmless buttons you approved, and read the window once, not before every button | Daily use | From 11 s towards 2–4 s; 0 cards |
| 5 | Wait for the page to change instead of for a fixed time | Slowest tasks | 24 s in the one case seen |
| 6 | Find out why the first folder takes 5 s | Common | About 4 s each time |
| 7 | More steps in one go, fewer AI steps (Phases B and C) | The largest share of the time | Not known until measured |
| 8 | Better wake-up and faster hearing, a shorter wait after speech, and "open the …" without the AI | Hands-free depends on it | About 2–3 s from the last two; hearing must be measured |
| 9 | Fewer cards for typing a file name and for the trash | Annoyance | About 10 cards in 64 tasks |
| 10 | Read text from pictures on Linux | Reach | Pages without named controls |

These fixes touch safety rules. Fixes 2, 3, 4 and 9 need their own review and must not let a payment, message or deletion through.

## 6. Ready for daily hands-free use?

| Use | Ready? |
|---|---|
| Trying it, watching the screen | Yes |
| Documents, sheets and pictures, with someone near | Nearly: 12 of 12 right, but slow |
| Browser jobs with forms | No: 5 of 10 |
| Saved jobs | No |
| Fully hands-free with Maya | No: hearing, speed, cards and dead ends still need your hands |
| "As good as Skydive" | Cannot be said. It needs Sunday's test |

## 7. What was not tested

- **Skydive itself.** Sunday's package does that on your Mac.
- **Mac and Windows:** this audit ran on Linux only. Their own platform tests are separate.
- **Working in the background while a person uses the computer.** No editor was open, but nobody else used the desktop either.
- **Maya speaking aloud,** talking over her, real human voices, accents and background noise.
- **The stronger AI models.** All runs used claude-haiku-5-5.
- **Each task ran once,** the 8 failures three times. One or two tasks either way is chance.
- **Conditions:** two helpers were working on the same computer, but had no test desktop open during the main run. The load was below 1 on 4 cores.
- In the tests, a program answered cards within about a quarter of a second. A person takes longer, so real tasks with cards are slower.

## 8. Evidence

| Folder | What is in it |
|---|---|
| `screens/` | The screen at the end of every task |
| `raw/` | Every task's result, times, cards and words; `raw/traces/` has each AI step and tool call |
| `raw/judge.json` | The second judge's answers |
| `tasks/` | The 64 tasks, the 9 spoken ones, their checkers and the scripts, to run it again |
| `SHA256SUMS` | Fingerprints of all files |
