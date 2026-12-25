# A+ is complete when all of these pass

Set by the owner on 25 December 2026. Until each has its proof, A+ is not complete.

| # | Requirement | How it is proven | State on 25 Dec, `5224fde` |
|---|---|---|---|
| 1 | While Maya speaks, a new command needs her name | Spoken runs, on each system | Built; Linux only |
| 2 | In a conversation, a natural follow-up needs no name when its intent is clear | Spoken runs, with room talk among them | Partly: room talk that sounds like a request starts work |
| 3 | "Stop", "wait" and "cancel" need no wake word, while she speaks and while work runs | Every try of a set of at least 40, on each system | Fails: "stop" over her voice taken in 20 of 24. "Cancel" was not counted |
| 4 | The microphone stays on while she speaks and works, shown at all times, and is muted at once by one control | Test of the control and of what is shown | The orb shows it; muting is in the menu; not timed |
| 5 | Listening is done on this computer wherever possible | List of what leaves the computer, and when | To be listed |
| 6 | Maya's own voice never sets off a command | At least 40 answers with the words in them, also with echo cancelling off | 0 of 20 false stops with it; 9 of 12 with it failing (sound model) |
| 7 | Cancelling reliably comes before avoiding a needless pause | The choices made in the code | Not so yet: babble and missed stops are weighed alike |
| 8 | Cancelled within 1 s of the word, with no AI in the way | Median and worst, on each system | Fails: 1.3 to 1.7 s median, 4.5 s worst |
| 9 | Late speech: the cause is found and removed | Time to her first sound, on an idle and a busy computer | Open: 6 of 16 long answers had not begun after 15 s |
| 10 | Interruption works on the Mac, Windows and Linux | Runs on a real Mac and a real Windows, and on the owner's MacBook | Linux only; none on the Mac |
| 11 | Launching only Maya is enough: FriedLiver runs silently in the background | A clean start on each system with no editor window, a task done by voice, a crash survived | Not built |

A pause by mistake is accepted. A "stop" that is missed is not.
