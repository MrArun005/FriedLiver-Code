# A+ is complete when all of these pass

Set by the owner on 25 December 2026. Until each has its proof, A+ is not complete.

| # | Requirement | How it is proven | State on 25 Dec, 11:15 IST, `6dd0bb6` |
|---|---|---|---|
| 1 | While Maya speaks, a new command needs her name | Spoken runs, on each system | Built; Linux only |
| 2 | In a conversation, a natural follow-up needs no name when its intent is clear | Spoken runs, with room talk among them | Partly: room talk that sounds like a request starts work |
| 3 | "Stop", "wait" and "cancel" need no wake word, while she speaks and while work runs | Every try of a set of at least 40, on each system | Held in 88 of 88 tries, taken as the right word in 87 (computer voices, Linux, real app with a stand-in for FriedLiver). Not reviewed yet; not on a Mac or Windows |
| 4 | The microphone stays on while she speaks and works, shown at all times, and is muted at once by one control | Test of the control and of what is shown | Built: a button on the orb, a key and the menu; the key closed every microphone in 25 ms (once). The click is not tested |
| 5 | Listening is done on this computer wherever possible | List of what leaves the computer, and when | Listed in docs/VOICE.md: no sound leaves; the text of a request goes to the chosen AI. A way for the Mac's prompt window to send sound to Apple is closed in the code, not compiled yet |
| 6 | Maya's own voice never sets off a command | At least 40 answers with the words in them, also with echo cancelling off | Not proven: 0 of 4 answers in a small run. With echo cancelling failing at 10 dB she stops herself in 6 of 6 |
| 7 | Cancelling reliably comes before avoiding a needless pause | The choices made in the code | Built: a voice over her holds the work at once, the word then decides |
| 8 | Cancelled within 1 s of the word, with no AI in the way | Median and worst, on each system | Held at the end of the word or before (median), 0.67 s at worst. The word itself is known after 0.2 to 0.4 s (median), over 1 s in 8 of 88 |
| 9 | Late speech: the cause is found and removed | Time to her first sound, on an idle and a busy computer | Cause found (her voice used every core). First sound in the app 3.2 s idle, 6.8 s busy (median), 9.3 s at worst; all 48 answers began |
| 10 | Interruption works on the Mac, Windows and Linux | Runs on a real Mac and a real Windows, and on the owner's MacBook | Linux only; none on the Mac |
| 11 | Launching only Maya is enough: FriedLiver runs silently in the background | A clean start on each system with no editor window, a task done by voice, a crash survived | Not built |

A pause by mistake is accepted. A "stop" that is missed is not.
