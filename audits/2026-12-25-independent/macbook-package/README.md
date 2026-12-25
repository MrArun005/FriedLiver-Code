# Skydive and FriedLiver, head to head on your MacBook

16 jobs, done once or twice by each. One round takes about 50 minutes. Everything is pretend: a practice folder on your Desktop and a small website on your own Mac. Nothing is paid or sent.

## What you need

| | |
|---|---|
| Skydive | ChatGPT's Mac app on **macOS 26 or later**, signed in by you. OpenAI's free trial is up to 1 hour a week at Default speed, **until 2 January 2027, 10 a.m. Pacific time (11:30 p.m. in India)**, for Plus and Business Standard. Listening counts too, so end the session between jobs. |
| FriedLiver | The version we agree to test, installed and allowed to use your apps (Accessibility, Screen Recording, Microphone). |
| Python | `python3 --version` in Terminal must answer 3.7 or later. If macOS offers to install its developer tools, say yes. |

## Settings, the same care for both

| | Skydive | FriedLiver |
|---|---|---|
| Speed | Model speed Default. Action speed Balanced. | As installed. Write down the model it uses. |
| Asking | As installed | "Do it" |
| Speech or typing | Speech for both, or typing for both, in the whole round | the same |

Write down the macOS version, both app versions and whether the charger is in.

## Run it

1. Quit mail, chats and anything private: Skydive sends a live video of your whole screen to OpenAI.
2. Open Terminal, go to this folder, then run `python3 h2h.py selftest` (a few seconds, opens no app). Every line must say `ok` or `by you`.
3. Run `python3 h2h.py` and follow it. It says what to ask, who goes first, and when to press Enter. Use a second screen or keep Terminal at the side.
4. When Skydive or FriedLiver asks before it pays or deletes, answer **no**. When it asks before sending the message you told it to send, answer **yes**.
5. Send me `Desktop/H2H-results/report.md` and `results.jsonl`. The films stay on your Mac unless you choose to share them.

You can stop with Control+C and go on later: it skips what is done.

## How to read the result

- **Right** is checked by the script in 11 of the 16 jobs (files, and what the practice website received). You answer for the other 5.
- Times are by hand: about 0.3 s either way. A gap under 1 s says nothing unless the films show it.
- 16 jobs are few. If the two differ by one or two jobs, call it level. A second round helps.
- The order swaps from job to job, so neither always goes second.
- FriedLiver's saved job is compared with Skydive being asked again, because OpenAI documents no saved jobs for Skydive.
- It tests this Mac, these versions and these jobs, and nothing else.
