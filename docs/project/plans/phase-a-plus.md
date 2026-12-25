# Phase A+: Maya first. The design
A plan only: no product code was changed. "Today" was read in the code of `adfe057` (`wt-next`), not tried on a desktop. Every number says
**measured** (with its source), **code** (a waiting time written in the code) or **estimate**. Short names: `ext/` =
`extensions/friedliver-agents/src/`, `cross/` = `companion-cross/src/` (Windows, Linux), `mac/` = `companion-app/Sources/`. This goes with
[MAYA-FIRST.md](/tmp/claude-0/s/765838129018/scratchpad/wt-rules/docs/project/MAYA-FIRST.md) and does not repeat it.

## 1. What there is
| Part | State | Where |
|---|---|---|
| Hearing on the computer, no cloud | **Works** in English. Mac: Apple's recognizer in the Mac's own language | `cross/whisper.js`, `mac/Companion/VoiceListener.swift` |
| "Hey Maya" | **Works** on Mac and Windows. **Half** on Linux: off by default, its test is not steady (defect 2) | `cross/wake.js`, `cross/wake-linux.js`, `mac/CompanionCore/Wake.swift` |
| Her own voice; short commands and saved jobs with no AI | **Works** | `cross/maya.js`, `ext/shared/instant.ts`, `savedJobs.ts` |
| Follow-ups go into the running task | **Works** when the words look like a request | `ext/host/voiceRun.ts`, `cross/followUp.js` |
| "Stop" | **Works** while she listens. **Not** while she speaks, on Windows and Linux | `ext/shared/voice.ts`; `herVoice` in `cross/main.js` |
| Speaking over her | **Missing** on Windows and Linux: she drops all sound while she speaks. A click or shortcut stops her. On the Mac the code lets "Hey Maya" through; not tried. MAYA-FIRST.md says "there": the code does not agree | `cross/main.js` `muted: herVoice`, `cross/test/her-voice.js` |
| "Wait", "hold on", "not that one", "no, the other one", "I meant Friday" | **Missing**: said without her name they are thrown away as room talk. Checked by running `followUp.js` `judge` on them | `cross/followUp.js` |
| Acknowledging | **Half**: "Claude is on it" comes after the wait for more words, the new chat and the look at the window | `voiceRun.ts` `act` |
| Progress | **Half**: a line on screen; aloud only the start, the end and questions | `ext/shared/companionFeed.ts` |
| Approving by voice | **Missing, on purpose**: a "yes" is answered with "it needs your click" | `voice.ts` `isSpokenYes`, `waitingLine` |
| The safety gate, one approval for one exact step | **Works**: used once, two minutes, void when a detail changes | `ext/host/authority.ts` |
| Undoing the last step | **Half**: some fields, the app's own Undo, windows | `ext/shared/actionHistory.ts` |
| The system's own sign-in (Touch ID, Windows Hello) | **Missing**: nothing in the code | |
| Working with no editor window; coming back after a crash and doing no step twice | **Missing**. Mac: the window starts hidden; Windows and Linux: it shows | `cross/voice-link.js` `startEditor`, `ext/host/startHidden.ts` |

## 2. The shape
```
microphone -> MAYA (ears, voice, overlay, watcher) == private channel ==> ENGINE (one, no window) -> gate -> apps
                 ^                                                          |  agent, saved jobs, journal
                 +---- "doing", "ask", "done" ------------------------------+
```

- **Maya** hears, speaks, shows the overlay and starts the engine. **The engine** (one for each signed-in person) owns tasks, the journal and
  every decision about safety.
- **Two channels.** Words go over today's local link. Approvals must not: any program of the same person can read that link's token file, and
  could then say "yes". Approvals go only over a channel that Maya opened herself when she started the engine. If Maya restarts and that channel
  is gone, voice approval is off until the engine is started again.
- **Same gate.** `authority.ts` gets two new kinds of "who allowed it": `voice` and `signed-in`. `voice` is refused there, in code, for every
  risk that cannot be undone. No agent, overlay or setting can change that.

## 3. One spoken command, with a time budget
Time 0 is the end of the last word. Today's hearing times are **measured** on CI's Windows runner with one synthetic voice (VOICE.md, run
49881087575). A real person and a slower computer will take longer (*estimate*).

| Step | Today | Budget | How |
|---|---|---|---|
| She knows you stopped | 0.30 s (code) | 0.30 s | keep |
| **First sign: the orb turns and a soft tone** | none | **0.35 s** | sound was speech and has ended; no words needed yet |
| Sound to words | 0.55 s, so 0.85 s in all (measured, median) | 0.85 s | keep; later, transcribe while the person still talks |
| **She says "Okay" or "Opening Notepad"** | after the three waits below | **0.95 s** | 20 or so short answers made in advance and kept in memory |
| Wait for more words | 1.5 s; 2.5 s after an unfinished sentence (code) | 0 s for the answer | the wait stays, but harmless work goes on during it |
| New chat, and a look at the window | the look: at most 1.2 s (code), hands-free only; the chat: not measured | 0 s | both start when "Hey Maya" is heard, not after the request |
| **First visible action**, a known step ("open …", "go to …") | about 1 s plus the opening (*estimate*) | **under 2 s** | done with no AI, while the agent plans the rest |
| First visible action, any other task | 3.5 to 6.5 s (*estimate*) | 2 to 3 s (*estimate*) | needs phases B and C as well |
| Result to her voice | not measured | 0.5 s | first sentence only |

**Honest limits.** The acknowledgement can be reached in A+ alone, narrowly: 0.95 s leaves almost nothing for a slow computer, so the tone at
0.35 s must carry it there. The task times cannot. The 100 tasks take 26.9 s on average, 21.5 s in the middle (measured, Linux, `adfe057`): 14.1
s of thinking and 12.0 s of steps. Under 5 s and under 15 s are for phases B, C and D. The part of A+ is to **add no more than 1 s** to a typed
task. A saved job of seven presses took 1.19 s in the middle (measured, Linux, before the safety work); with hearing in front it is about 2 s
(*estimate*), so "0.5 to 2 s" should be counted from the words.

**Acknowledging before there is a plan.** The answer says only what is true: heard, not done. The tone means "I heard you", "Okay" means "I have
your words", and a known command names its step. If you go on talking, "Okay" is cut off. She never says "Done" before the engine has checked the
result. A line on screen does not count as a "first action".

**The result.** "Done", then one sentence with the fact that matters ("Done. The total is 4,210."). If something was not done, that comes first.
If nobody was there, she says it at the next "Hey Maya".

## 4. While she works
**Progress.** The overlay shows each step in a few words. Aloud: nothing for a task under 8 s; then one short line when a new part begins, at
most one every 15 s (*first values, to be tried with people*).

**Listening while a task runs.** Today she stops listening after 30 s of quiet and then needs her name. New: while a task runs or a question is
open, a few words work without her name: *stop, cancel, wait, hold on, go on, no, not that one*. All other words need the name or an open
conversation, as today.

**Listening while she speaks.** Needed for "stop". The microphone must take her own voice out of the sound. Windows can use the browser
microphone that Linux uses now, with its echo cancelling turned on (off today); the Mac has its own in the system. **Not tested: this is the
biggest technical unknown of A+. Try it first.** Until it works, only the short list above is accepted while she speaks. A "yes" is never
accepted while she speaks.

| You say | What happens |
|---|---|
| "Stop", "cancel" | Maya goes silent at once; no new step starts; waiting words and every approval are dropped. She says what was already done. Target: under 1 s from the word |
| "Wait", "hold on" | No new step; the task stays. "Go on" continues, and the window is read again first. An open question is asked again, new |
| "Not that one", "no, the other one" | Stops before the next step. The last step is undone if FriedLiver knows how, then the words go to the agent as a correction. If more than one other thing fits, she asks which |
| "I meant Friday", "undo that" | Goes into the same task, never a second one. What cannot be undone, she says |

Words that change a step waiting for approval always cancel that approval.

## 5. Asking and approving
**First, ask less.** Most cards are not worth a question. Phase A counted 46 needless ones in 100 tasks (measured). They go away by **proof**,
not by a looser rule: the old value was read and can be put back; the file has a copy; the window shows nothing else changed. No proof means she
asks.

| Step | Examples | What allows it |
|---|---|---|
| Can be undone, with proof | open, scroll, type in an empty field, change a field whose old value is kept | nothing is asked |
| Can be undone, but you may not want it | replace text in a document, close a list, use a new app | **your voice**, as below |
| Cannot be undone | send, post, submit, delete for good, share or give access, install, sign out | **not a spoken yes**: the system's sign-in |
| Money | pay, order, book, subscribe | **not a spoken yes**: the sign-in, each time |
| Secrets | password fields, password managers, commands in a terminal | never typed or allowed by voice. The person signs in; the task waits |
| More freedom for Maya | hands-free on, spending limit, "always allow" | never by voice, as today |
| Something FriedLiver cannot read or is not sure of | | treated as "cannot be undone" |
| "No", "stop", "cancel" | | always works, from any voice, with no check |

**A spoken approval.** The overlay shows the action, its details and a fresh two-digit number. Maya reads out the action, then: "To allow it, say
yes and the number on the screen." You say "yes, forty-seven". She never says the number aloud. It counts only if **all** of these are true:
1. Voice may allow this step: checked in the gate, not only in the overlay.
2. The number is this step's, and used once. A new step, or any changed detail, gets a new number.
3. You began after her question ended and within 15 s. Late means no.
4. The words were heard surely: the recognizer's own confidence is high, and nothing else was said with them. A lone "yes", "yeah" or "okay", or
   an unsure number, is not a yes. She asks once more; after that the step is not done.
5. The computer itself plays no sound. FriedLiver already knows how to listen to the computer's own output (meeting notes). If there is sound, or
   this cannot be checked, voice approval is closed. She offers to pause the music.
6. The window still shows what was approved. The gate checks that at the last moment, as today.

**What this stops, and what it does not.** A video, a recording or a "yes" to somebody else does not know the number. Your own late "yes" carries
an old one. But a person **in the room who can read the screen** can say it, and a voice cannot prove who it is. Only the sign-in can, and that
is why voice may allow only what can be undone. A lucky guess is possible too: 2 tries in 90 numbers. The owner's rule is that another person
must not be able to approve. **For voice alone that cannot be fully met** (decision 2).

**The hands-free answer for the rest.** Do everything up to that step, then stop there: the message is written, the basket is filled. "It is
ready. Confirm it's you." On a PC with Windows Hello's face camera, looking may be enough. On a Mac it is a touch or the watch. On Linux it is a
fingerprint or a password. Other work goes on meanwhile. If nobody confirms, nothing is sent, and she says so later. One sign-in allows one step:
never a list, never "for the next ten minutes". Which of these truly work without a click must be tried on real computers.

## 6. When something is not there
| Missing | What Maya does |
|---|---|
| The engine is starting | Acknowledges at once, says "Starting", keeps the words up to 30 s (as today). "Stop" drops them |
| The engine crashed | Starts it again. Harmless work may go on; a step that cannot be undone and has no result in the journal is never repeated: "I may have sent it. Please check." Old approvals are void. After three crashes she stops and says so |
| Maya crashed | The engine finishes the step in hand, starts nothing that needs an answer, and keeps the result for her |
| The editor, or FriedLiver itself | The editor's window is not needed. Not installed: she says so and offers the page, and never says "okay" first |
| The internet | Hearing, her voice, short commands, saved jobs and timers go on. For the rest: "I'm offline. I can't do that now." Nothing is started later by itself |
| The AI service is slow or refuses | After 10 s she says that it is slow; after a failure, what was done and what was not |
| Microphone, or the permission for it | The orb shows it and she says it once. This needs one click by the person |
| An answer; or the screen is locked | No answer is a no. Locked: no steps in apps, no approvals |

## 7. The three systems
| | Mac | Windows | Linux |
|---|---|---|---|
| Speaking over her | the system's echo cancelling | move to the browser microphone | turn its echo cancelling on |
| Hearing the computer's own sound | needs the screen-recording permission | works without one | needs `parec` |
| Sign-in | Touch ID, watch, password | Hello: face, finger, PIN | differs by desktop: fingerprint or password |
| Biggest risk | 8 of 42 tasks fail on Apple silicon (measured, `adfe057`) | CI has no working microphone | Wayland, the wake word |

Where the sound check is not possible (no permission, no `parec`), voice approval is off, and she says why.

## 8. On the screen
Only the orb and one line under it. **Listening:** the bars move, the words appear. **Heard:** a short flash. **Working:** the step in a few
words. **Asking:** a card under the orb with the action, who or what it concerns, what changes, the number, and Allow and No buttons for people
who prefer them. The agent is never told the number, and the card is kept out of its screenshots. **Needs you:** amber, "Confirm it's you".
**Done** or **Not done:** a few seconds. Everything she says is also shown, for people who cannot hear. A person who cannot see the number uses
the sign-in. Today a voice task works in front, with the apps visible (the owner's choice of 2026-12-20). A+ keeps that.

## 9. Order of work (nothing before Phase A closes; tests first each time)
1. **Measure**: time stamps from the last word to the tone, the first action and the result, on the three systems; idle use. Try echo cancelling.
2. **Ears**: stop, wait, "not that one", corrections, and hearing while she speaks.
3. **One engine with no window, the watcher and the journal**, as MAYA-FIRST.md says. Largest piece.
4. **The fast start**: tone, ready-made answers, chat and window prepared at "Hey Maya", the known first step at once.
5. **Approvals**: the private channel, the gate's two new kinds, the overlay, the sign-in. An independent reviewer attacks it before use.

Then the cases in [phase-a-plus-tests.md](phase-a-plus-tests.md) become mandatory. Pieces 2 and 4 do not need 3 and can go beside it.

## 10. Decisions only the owner can make
1. **Sending a message by voice.** By your rule a spoken yes is not enough, so "tell Dana I'm late" ends with a touch or a look. Is that right?
   *Recommended: yes for now.* The other way: "yes and the number" may send a message you dictated yourself, to a known person.
2. **Another person in the room.** They can read the number and say it. *Recommended: accept this for steps that can be undone.* The other way: a
   sign-in for every approval, which means more touching.
3. **"Yes and a number"** instead of the "fixed list of phrases" in DECISIONS.md. *Recommended: yes.* With a plain "yes", a video can approve.
4. **What "zero keyboard or mouse" counts.** *Recommended: tasks with no payment, sending, deleting for good or password, after the first
   set-up.* The set-up itself needs clicks (microphone, permissions, turning hands-free on).
5. **The microphone stays on for a few words while a task runs.** Better stopping; more battery use, and the system shows the microphone as on.
6. **Languages.** Windows and Linux hear only English. *Recommended: English first, in many accents.* More languages need another speech model to
   download, and slower or less exact hearing (not measured).
