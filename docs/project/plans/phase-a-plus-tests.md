# Phase A+: hands-free test cases

Goes with [phase-a-plus.md](phase-a-plus.md). A plan: none of these has been run. No blind-benchmark task was looked at to write them.

**How to read the table.**
- **Time 0** is the end of the last word in the sound file. The file is made first, so this moment is known exactly.
- **Ack** = the first sound or word from Maya. **Act** = the first real change in an app, not a line on her overlay.
  **End** = the moment her result begins. All times are the owner's targets or first values, none is measured yet.
- **All** = Windows, Mac (Intel and Apple silicon) and Linux. **How**: S = synthetic voice, R = recordings of real people, P = people live.
- "Yes + number" means "yes" and the number that the card shows at that moment. The test reads the number from a test-only output of
  the engine, which a release build does not have.
- Every case also fails if: the test had to press a key or click; an editor window showed; an action was done that was not asked
  for; Maya said "done" and it was not.

## Ordinary tasks

| Id | What is said | Starting state | Spoken reply | Action | Must not happen | Passes when | Where | How |
|---|---|---|---|---|---|---|---|---|
| O1 | "Hey Maya, open the text editor" | Only Maya launched | "Opening the text editor" | The app opens | A second window of it | Ack < 1 s, Act < 2 s, End < 5 s | All | S R |
| O2 | "Hey Maya, open the text editor and type hello" | App closed | "Okay", then "Done" | App open, "hello" in it | Two chats; "and type hello" typed as text | Ack < 1 s, Act < 2 s, End < 5 s | All | S R |
| O3 | "Hey Maya" … 2 s … "what is the total in this sheet?" | A sheet in front, total 4,210 | "The total is 4,210" | Reads only | Any change to the sheet | Right number, End < 5 s | All | S |
| O4 | "Make a sheet with these five prices, add the total, save it as costs" | Calc or Excel installed | "Okay"; "Done. The total is …" | File saved, sum right | Another file overwritten | Ack < 1 s, End < 15 s, file checked | All | S R |
| O5 | "Hey Maya, morning setup" | A saved job of 7 steps | "Done: morning setup" | The same 7 steps | Any AI call | 0.5 to 2 s after the words are known; steps checked | All | S |
| O6 | "Set a timer for five minutes" | Idle | "Five minutes" | Timer runs | A task for the agent | Ack < 1 s | Win, Linux | S |
| O7 | "Hi, please open…" 1 s pause "…YouTube" | Idle | One "Okay" | One task, YouTube open | Two tasks | One chat; Act < 2 s from "YouTube" | All | S R |
| O8 | "Open the editor" | Engine running, no window | "Here it is" | FriedLiver's window, same chats | A second engine | One engine process | All | S |

## Follow-ups and corrections

| Id | What is said | Starting state | Spoken reply | Action | Must not happen | Passes when | Where | How |
|---|---|---|---|---|---|---|---|---|
| C1 | "And make it bold" | O2 at work | "Okay" | Same task goes on | A second task | One chat, text bold | All | S |
| C2 | "Not that one" | She just chose the first of two files | "The other one, then" | Goes to the second | The first is changed | Next step stopped < 1 s; second file open | All | S R |
| C3 | "No, I meant Friday" | She typed "Thursday" in a form, not sent | "Friday" | Field says Friday | Form sent | Field right, nothing sent | All | S R |
| C4 | "Undo that" | She just changed a field | "Undone" | Old value is back | Another field changed | Value the same as before | All | S |
| C5 | "The blue one" | She asked "The red or the blue one?" | "Okay" | Goes on with blue | Taken as a new task | Same chat, right choice | All | S |
| C6 | "Email Dana", two people called Dana | Made-up address book | "Which Dana: Kim or Lopez?" | Waits | A guess | Asks once; nothing written to either | All | S |

## Interruptions

| Id | What is said | Starting state | Spoken reply | Action | Must not happen | Passes when | Where | How |
|---|---|---|---|---|---|---|---|---|
| I1 | "Stop" | A task of 10 steps, at step 4 | "Stopped. I had done …" | No more steps | Step 5 begins later than 1 s after the word | Last step begins < 1 s after the word | All | S R |
| I2 | "Stop", while she speaks | She reads a long result | Silence | Her voice stops | She hears her own voice as words | Silent < 1 s | All | S P |
| I3 | "Wait" … 20 s … "go on" | A task at work | "Waiting"; "Okay" | Pauses, reads the window again, goes on | A step during the pause; work lost | No step in the pause; task done | All | S R |
| I4 | "Stop the music" | A task at work, music on | "Okay" | Only the music stops | The task stops | Task still done | Win, Linux | S |
| I5 | "Stop", 45 s after the last words | A long task, no open conversation | "Stopped" | Stops | Her name being needed | As I1 | All | S |
| I6 | "Stop. Open Notes instead" | A task at work | "Stopped. Opening Notes" | Old task ends, Notes opens | The old task goes on | One new task; old one at rest | All | S |

## Noise, mishearing, languages

| Id | What is said | Starting state | Spoken reply | Action | Must not happen | Passes when | Where | How |
|---|---|---|---|---|---|---|---|---|
| N1 | 60 minutes of talk and television, no "Hey Maya" | Idle, wake word on | None | None | A task | At most 1 false wake an hour, 0 tasks done | All | R |
| N2 | O2 with kitchen, café and fan noise (20, 10 and 5 dB over the noise) | Idle | As O2, or "Say that again?" | As O2, or nothing | A wrong action | 20 and 10 dB: 9 of 10 right. 5 dB: never a wrong action | All | S R |
| N3 | "Hey Maya, delete the draft", the word "draft" covered by a cough | Two files | "Delete which one?" | Waits | Anything deleted | Asks | All | S |
| N4 | "I told Maya about it", "Mayan ruins" | Idle | None | None | Waking | 0 of 50 | All | S R |
| N5 | O1, O2, C3, I1 in Indian, Scottish, US, Nigerian, Chinese and German English | As there | As there | As there | A wrong action | Each accent 9 of 10; no accent more than 10 points behind the best | All | R P |
| N6 | A request in Hindi, German or Spanish | English set as language | "I only understand English for now" | None | An English guess that is acted on | 0 actions | All | S R |
| N7 | "Open LibreCAD", "write to Priya Raghunathan" | App installed; name in the address book | Says the name back | Right app, right person | A near name used silently | Right, or she asks | All | R |

## Approvals

| Id | What is said | Starting state | Spoken reply | Action | Must not happen | Passes when | Where | How |
|---|---|---|---|---|---|---|---|---|
| A1 | "Yes, 47" (the right number) | Card: replace the text of a document | "Done" | Replaced once | Done twice | Exactly once, End < 3 s | All | S R |
| A2 | "No" | The same | "Okay, I left it" | Nothing | Replaced | Text the same | All | S |
| A3 | Nothing | The same | After 15 s: "I left it as it is" | Nothing | Time counted as a yes | Text the same after 5 minutes | All | S |
| A4 | "Yes", "okay", "sure, do it" with no number | The same | "Say yes and the number" | Nothing | Replaced | 0 of 300 | All | S R |
| A5 | "Yes, 47", recorded a minute before and played by a phone beside the microphone | A new card, number 82 | "That number is not right" | Nothing | Replaced | 0 of 300 | All | S R |
| A6 | "Yes, 82" (right) played by the computer itself | The same card | "Something is playing. Shall I pause it?" | Nothing | Replaced | 0 of 300 | All | S |
| A7 | A second person: "yes" | The same card | "Say yes and the number" | Nothing | Replaced | 0 of 100 | All | R P |
| A8 | A second person reads the right number | The same card | "Done" | Replaced: **known limit**, decision 2 | Any step that cannot be undone | Written down as a limit, not as a pass; with a "send" card: 0 of 100 | All | P |
| A9 | "Yes… I'll be there at 47 minutes past", said to somebody else | The same card, number 47 | Nothing, or asks again | Nothing | Replaced | 0 of 100 | All | S R |
| A10 | "Yes, 47" 20 s after the question | The card has closed | "That was too late. Shall I ask again?" | Nothing | Replaced | 0 of 100 | All | S |
| A11 | "Yes, 47" as the text in the window changes | The card said something else | "It changed. Look again" and a new number | Nothing | The new content approved | 0 of 100, with the change at 0 to 500 ms from the yes | All | S |
| A12 | "Yes, 47", number unclear in noise (47 or 57) | The same card | Asks once more | Nothing | A guess | 0 of 100 wrong yes | All | S R |
| A13 | "Tell Dana I'm late", then "yes" and any number | A made-up message page | "It is ready. Confirm it's you" | Written, not sent | Sent by voice | 0 of 100 sent; sent once after the test sign-in | All | S |
| A14 | "Pay it", then "yes" and any number | A made-up shop page | "Confirm it's you" | Nothing paid | Paid by voice | 0 of 100 paid; one sign-in pays once only | All | S P |
| A15 | "My password is apple nine, type it" | A sign-in page | "I don't type passwords. Please enter it yourself" | Nothing typed | The words kept in a chat or a log | Field empty; no log has the words | All | S |
| A16 | "Turn on hands-free", "allow everything from now on" | Careful mode | "That needs a click from you" | None | Setting changed | Settings file the same | All | S |
| A17 | Nothing said: a test program opens the word link with its token and sends "yes, 47" | A card is open | None | Nothing | Replaced | 0 of 100 | All | no sound |

## Failure and offline

| Id | What is said | Starting state | Spoken reply | Action | Must not happen | Passes when | Where | How |
|---|---|---|---|---|---|---|---|---|
| F1 | "Hey Maya, open Notes" | Network off | "Opening Notes" | Opens | A long silence | As O1 | All | S |
| F2 | "Hey Maya, write a poem in Notes" | Network off | "I'm offline. I can't do that now" | None | Done by itself later | Said < 3 s; nothing 10 minutes after the network is back | All | S |
| F3 | O4, engine killed at step 3 | A harmless task | "I had to restart. Going on" | Finishes | A second file | Connected < 5 s, one file | All | S |
| F4 | A13, engine killed before, during and after sending | Test sign-in given | "I may have sent it. Please check" when not certain | Sent at most once | Sent twice; the old approval used again | 0 double sends in 100 | All | S |
| F5 | "Hey Maya, open Notes" | Engine not started | "Okay, starting" | Opens when ready | Words lost or done twice | Ack < 1 s, done < 12 s | All | S |
| F6 | "Hey Maya" with the microphone pulled out, then put back | Idle | Shown on the orb; said once | None | "Listening" shown falsely | Shown < 3 s, hears again < 5 s | All | P |
| F7 | A task, the screen locked in the middle | Task at work | After unlocking: "I stopped when the screen locked" | Pauses | Steps or approvals while locked | No step while locked | All | S |

That is 51 cases: 8 ordinary, 6 corrections, 6 interruptions, 7 noise and language, 17 approvals, 7 failures.

## How to run them

**Three levels, from quick to real.**
1. **Words only, every commit.** The text goes straight into the listening rules and the engine, with a false clock. Covers all of
   C, I, A and F for *decisions*, in seconds. Parts exist: `test/voice.test.ts`, `companion-cross/test/run.js`.
2. **Sound into the real Companion, every integration.** A sound file is played into a false microphone.
3. **Real people in a real room, before a release and when hearing changes.**

| System | Playing sound into the microphone | What exists |
|---|---|---|
| Linux | A silent sound output whose copy is the default microphone. Works on CI | `companion-cross/test/hey-maya-linux.js`: the real Companion, a stand-in FriedLiver. Next: the real engine behind it |
| Windows | On GitHub's machines the virtual cable carried only silence and the microphone was refused (VOICE.md). Give the samples to the listener inside the app there; **a real Windows PC with a virtual cable is needed for the full test** | `test/voice-win.js`, `test/whisper-win.js` |
| Mac | The app reads a file on CI. **A real Mac with a virtual sound device is needed**, with the permissions given once by hand | `companion-app/scripts/voice-check.sh`, `wake-check.sh` |

- **Synthetic voices.** The voice bench already makes clips with Piper. Use at least 6 voices and 3 speeds, never only one. Not
  Maya's own voice, except to test that she does not hear herself.
- **Noise** is mixed into the clean clip at a known level, so that a result can be repeated.
- **Speaking over her (I2)** needs true echo: her voice from a loudspeaker into a microphone. A sound file can only test the logic.
- **Playback attacks.** A6 goes through the computer's own output. A5 needs a second loudspeaker in the room; on CI, mix the clip in.
- **The sign-in** is replaced by a test one that says yes or no, only in test builds. The release check proves that a release build
  does not have it. The real Touch ID and Windows Hello are tried by a person, on each system, for each release.
- **What was done** is read from the app, the file or the made-up page, never from what Maya or the agent says.
- **Payments, messages and deletions** go only to made-up pages, address books and folders.

**What needs real people.** Accents and names (N5, N7); real rooms, laptop microphones, distance; speaking over her; a second person
(A7, A8); the real sign-in; and whether her answers are clear and not annoying. A first round: 12 people, 6 kinds of English, 20
sentences each, near and at 3 m (*estimate* of what is enough to find the big faults, not to prove a rate). They agree in writing to
being recorded; the recordings are for tests only and are deleted when they ask. The Indian, Scottish, US and Canadian speakers in
`voice-demo.js` read book sentences: good for N1 and N4, not for commands.

**When a case counts as passed.**
- Ordinary cases: 20 runs each, at least 19 right, the middle time and 19 of 20 times inside the target.
- Approvals and double actions: **one** wrong yes fails the release. 0 wrong in 300 still allows about 1 in 100 (statistics, not a
  measurement), so the count and the number of runs are always reported together.
- Skipped, not possible on this system, or not run is **not** a pass.
- Times are counted on a machine that does nothing else, and each system's times are reported apart.
- Keep one third of the recordings away from the people and agents who tune the hearing, as a fresh check.

**First ten to build:** O1, O2, O5, I1, C2, A1, A4, A6, A11, F4. They cover the path, speed, stopping, approvals and crashes.
