# Linux voice demos: why a run is slow, and the test log

Written 2026-12-21 by Claude, who ran FriedLiver and the Companion in a cloud Linux sandbox from 2026-12-18 to 2026-12-21.
This file is a report only. No code in this branch changes. Times are measured on the sandbox (4 CPU cores, no GPU,
an X server with no screen, 3840x2160), so a real desktop can be faster.

## 1. Why a run is slow, step by step

### The run that was measured

The uncut "support inbox" run (the video was shared with the owner and is not added here):
a spoken request, "Answer the oldest urgent support ticket, and mark it solved", then 10 agent steps in a web page in
Falkon, then Maya's spoken answer. From the end of the spoken request to the end of Maya's answer: **41.5 s**.

| Part | Time | What it is |
|---|---|---|
| Voice in | 2.5 s | 1.5 s of silence to know the person stopped, then about 1 s of whisper |
| Read the inbox | 0.8 s | window read |
| Show Urgent tickets (click) | 2.7 s | click with checks around it |
| Read the Urgent tickets | 0.9 s | window read |
| Open the oldest ticket (click) | 3.0 s | click with checks around it |
| Read the ticket | 0.9 s | window read |
| Click into the reply | 2.3 s | focus with checks around it |
| Write the reply (typing) | 5.3 s | 2.7 s of real typing (about 160 characters), the rest checks |
| Mark it Solved (click) | 2.8 s | click with checks around it |
| Send the reply (click) | 6.6 s | 3.7 s waiting at the approval card, then the click |
| Check it was sent | 1.0 s | window read |
| Agent finished to Maya speaking | 5.4 s | Maya makes the whole sentence before she plays it |
| Maya speaking | 4.8 s | the answer itself |

### The biggest cost: the checks around every click (about 13 s for 5 clicks)

The click itself takes about 0.8 s. FriedLiver adds about 2 s around it. One click, measured:

| Step | Time | Where | Fixed wait or real work |
|---|---|---|---|
| Check the control (prepare the card) | about 0.25 s | `host/system.ts`, `prepareCall` → `case 'system_ui_act'`, helper `describe` | real work |
| Check the control again just before acting | about 0.25 s | `host/bridgeRequests.ts` calls `sys.prepare(call)` again after the OK (the second call, about line 779) | real work, repeated |
| The click | about 0.8 s | Linux helper `click_centre` | mostly real; 2 × 0.15 s fixed pauses (`SETTLE_S`), plus a 0.26 s pointer glide that exists only in the sandbox |
| Read the window again and wait until it is still | 0.9 to 1.3 s | `host/system.ts`, `effect()` → helper `read … SETTLE_MS` (`SETTLE_MS = 1500`) | part wait: the helper polls until the window stops changing, up to 1.5 s |
| Gaps between those calls | about 0.3 s | FriedLiver's own work between helper calls (cards, risk checks) | real work |
| Starting the helper | about 0.1 s per call, 4 calls per click | each helper call starts a new Python process | real work; in the sandbox 0.2 s, because its default `python3` lacks `gi` and the helper starts itself again with another Python |

### Typing (5.3 s, was 9 s)

- With **While I work = background** (the default), every step that needs the screen (`system_ui_type`, `system_ui_keys`,
  `system_ui_point`) is held until the person has not touched mouse or keys for 5 s: `IDLE_MS = 5000` in
  `shared/appControlMode.ts`, used by `idle()` in `host/system.ts`. That was a **fixed 5 s wait** on every typing step.
  With **Pause when I use it**, the wait is gone.
- Before typing, FriedLiver asks the helper twice which control has the keyboard (`focused`, about 0.4 s each), then
  reads the window again after (about 1 s).
- The typing itself (xdotool, about 12 ms per character) is about 2.7 s for 160 characters.

### The Send card (3.7 s)

A step that sends asks every time, also in **Do it** and hands-free (the second check before sends). That is by design.
In the videos a small script stood in for the person and pressed **Allow once** about 1 s after the card showed.

### Maya's answer (5.4 s before she speaks)

`companion-cross/src/maya.js`, `say()`, makes the sound one sentence at a time, and the whole first sentence is made
on the CPU before any of it plays. Only the first sentence of the agent's last message is spoken, so a long first
sentence waits longer. This is real work, not a wait.

### Voice in (2.5 s)

`companion-cross/src/vad.js` ends listening after 1.5 s of quiet (`endMs = 1500`), a fixed wait. A finished sentence at
a 300 ms pause can end it sooner (the "early final"). Then whisper takes about 1 s on this CPU.

### Waits that were in the demo, not in FriedLiver

- The scripted demo agent paused 0.7 s after every step. Set to 0 for the uncut run.
- The approval script waited 4.5 s before pressing a card in the first videos. Set to 0.8 s for the uncut run.

### Ideas, not done here

1. Keep the helper running between calls instead of starting Python 4 times per click.
2. Skip the second control check when the window has not changed since the first one.
3. Shorten the wait-until-still read after a click when the page did not change, or start the next step's read from it.
4. Let Maya start playing before the whole first sentence is made.

## 2. Test log

### What is real, and what is not

- **The agent is scripted.** A small ACP agent ("Fox") runs a fixed list of steps through FriedLiver's real tools and
  the real Linux helper. It reads the screen and picks things from what it reads (the lowest margin, the oldest
  ticket), but it does not plan. The voice runs used a local stand-in for Claude that starts this agent. No paid model
  and no sign-in were used.
- **The spoken request is not a person.** It is Maya's own voice, saved to a file and pitched down, played into a
  virtual microphone.
- **The apps are stand-ins.** Falkon instead of Chrome, Mousepad instead of VS Code, and local pages instead of
  YouTube, an online whiteboard, a sales dashboard and a support desk. All data is made up and marked "Demo data".
- **The short videos are edited.** The 20 s and 25 s cuts keep every action at real speed but cut the waits and the
  approval card. The uncut support run (46 s) only trims the silence before and after.

### Setup

| What | Notes |
|---|---|
| Sandbox | Ubuntu 24.04 cloud container, Xvfb at 3840x2160, openbox, D-Bus and AT-SPI, apps scaled 2x. The container restarted often, so a start script brings everything back. |
| Sound | PulseAudio with a virtual microphone (a null sink and its monitor) and a separate output for Maya, so she cannot hear herself. |
| FriedLiver | Release builds v1.142.0-23, -24 and -26 (tar.gz, SHA-256 checked against SHA256SUMS). |
| Companion | 0.3.0 at first, then 1.0.0 (AppImage). |
| Whisper | The bundled `whisper-cli` needs GLIBC 2.43 and does not run on Ubuntu 24.04. whisper.cpp 1.9.1 was built from source and pointed to with `COMPANION_WHISPER_BIN`. The models came from the owner's draft release, hashes checked. |
| Settings | App control **Do it**, hands-free on, and later **While I work = Pause when I use it**. A custom agent entry for the scripted agent. |
| Approvals | A small script pressed **Allow once** on FriedLiver's cards in the sandbox only, under the owner's approval for the demo. |
| Recording | 4K screen capture. Compressing 4K live took so much CPU that the Companion dropped the spoken request ("Didn't catch that"), so the screen was recorded uncompressed (about 125 MB/s) and compressed afterwards. |

### Runs

About **45 end-to-end runs** over four days. Counts for the first days come from notes, so they are approximate.

| Day (UTC) | Runs | What |
|---|---|---|
| 2026-12-18 | about 6 | first tour, incident report demo (2), first voice run, Do it tests (2) |
| 2026-12-19 | about 9 | checks for the three fixes, the long Maya demo on Linux (3 full tries, then its React part in 3 pieces) |
| 2026-12-20 | about 15 | Companion 1.0.0 checks, 5 voice video takes, 3 dry runs and 4 takes of the multi-app 4K demo |
| 2026-12-21 | about 15 | dashboard demo (probe, dry runs, 3 takes), support demo (dry runs, 1 take, 2 timing runs, 1 uncut take) |

### Time

Wall-clock estimates, from message times, so approximate:

| Day | Time | Mostly |
|---|---|---|
| 2026-12-18 | about 1.5 h | install, first demos, Linux helper |
| 2026-12-19 | about 4 h | the three fixes, merge with the Maya branch, the long Maya demo |
| 2026-12-20 | about 3.5 h | Companion 1.0.0, whisper build, voice videos, multi-app 4K demo |
| 2026-12-21 | about 3 h | two short demos, the uncut run, the timings, this report |

**Setup took far more time than runs.** A demo run takes 25 to 60 s of agent work. Getting one clean take took
20 to 60 minutes: building the page, writing the script, a dry run, fixing what broke, then recording. The long Maya
demo on Linux took 37 minutes for one run, most of it at approval cards.

### Experience

- **Good:** once set up, a spoken request really drives clicks, typing and reading in a web page and an editor, and the
  Linux helper reads web pages well through AT-SPI. Do it plus hands-free cut most cards. The voice path on Linux works
  with a working whisper binary.
- **Hard:** almost every step costs 2 to 3 s of checks; the terminal and any send step ask every time; a scaled 4K
  desktop exposed real coordinate bugs; and the Companion fails silently in several places.

### Issues

Open means not fixed in `main` (as of `6823bdfa`). "Sandbox only" means a fix was made and tested in the sandbox, but
it is not pushed anywhere.

| Issue | Status |
|---|---|
| Every click: 2 control checks + a wait-until-still read + 4 helper process starts (about 2 s over the click) | open, see part 1 |
| Background mode holds every typing, key and pointer step for a fixed 5 s of idle | open (Pause mode avoids it) |
| Bundled `whisper-cli` needs GLIBC 2.43, so voice fails on Ubuntu 24.04 | open |
| Whisper model downloads on first use; when the download is blocked, the raw error shows | open |
| Linux orb click passes through (forward-only `setIgnoreMouseEvents` is Windows/Mac only) | open |
| Companion failures are silent on the orb and in voice | open |
| A request worded "In the South region, last quarter, …" always gave "Didn't catch that" although whisper had the right words; rewording it worked | open, cause unknown |
| The Companion sometimes queues the same request twice ("1 queued") | open, seen several times |
| Maya speaks only the first sentence of the agent's last message, and only after the whole sentence is made | open, by design? |
| Maya's voice could reach the microphone and be heard as a new request | sandbox only (separate output); needs a real fix or echo cancel |
| Live 4K screen recording starves the Companion's microphone, so the request is lost | open (recorded uncompressed instead) |
| Setup text says "Notepad" on Linux; the AppImage ships a 271 MB CUDA provider that is not used | open |
| On a 2x-scaled Qt app (Falkon at 4K), clicks on web page controls landed in the wrong place; the page's origin is in points and the rest in pixels | sandbox only |
| Falkon keeps a stale "focused" mark on a page field after Ctrl+L, so typing into the address bar failed ("nothing takes text") | sandbox only |
| `xdotool mousemove --sync` to the point the pointer is already on hangs until the time-out | sandbox only (with the glide) |
| A URL typed with a trailing new line was cut short ("/fil"); typing first and pressing Return as its own step works | open (work-around in the script) |
| A card that pops up shows the chat's earlier answer when a chat is reused by title | open |
| The toast drops the app name ("wants to see what is on screen in") | open |
| Terminal and editor steps ask every time, also in hands-free | by design |
| The sandbox's default `python3` (3.13) has no `gi`, so every helper call starts Python twice | sandbox setting, adds about 0.1 s per call |
