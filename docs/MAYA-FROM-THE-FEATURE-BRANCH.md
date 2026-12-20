# Try Maya from the feature branch (`feat/skydive`)

How to install the Companion with Maya's voice and the FriedLiver editor built from `feat/skydive`, then use her
hands-free on Windows. Both come from GitHub Actions runs on that branch, not from a release.

## 1. Install Maya (the Companion)

1. Open the latest successful run of **Companion (cross-platform)** on `feat/skydive`
   ([Actions › companion-cross.yml](../../../actions/workflows/companion-cross.yml?query=branch%3Afeat%2Fskydive)) and
   download the **`companion-win`** artifact (about 870 MB; Maya's voice is inside). With the GitHub CLI:
   `gh run download <run id> -n companion-win -D companion`.
2. Unzip it and run the **FriedLiver Companion** setup `.exe`. If Windows SmartScreen warns, choose
   **More info › Run anyway** (whether these branch builds are signed is not checked here).
3. It starts with a small character on the desktop and an **orange orb at the top centre** of the screen. Its menu is
   the tray icon.
4. In the tray menu, check that these are on:
   - **Wake Word › Answer to "Maya"** (this turns the wake word on too)
   - **Voice › Maya**, with **Speak Replies** on
   - **Maya at the Top of the Screen** (the orb)

## 2. Install the editor built from the branch

1. Run **Build FriedLiver** on `feat/skydive` ([Actions › build.yml](../../../actions/workflows/build.yml), *Run
   workflow*, branch `feat/skydive`, inputs left empty). It takes about an hour.
2. Download the **`friedliver-fork-windows-x64-installer`** artifact and install it over your FriedLiver.

An older FriedLiver also takes Maya's requests, but without the branch's work: task states on the orb, a spoken
question when a request is unclear, verified-progress checkpoints, and opening apps the visible way.

## 3. Turn on hands-free in FriedLiver

1. Command Palette (**Ctrl+Shift+P**) › **Turn On Hands-Free (Maya, Do It)**: the one click that allows it.
2. Keep **`friedliver.voice.companion`** on (it is by default): it lets the Companion's words reach this window.
3. Until CI passes it on Windows, set **`friedliver.system.openLikeAPerson`** to **false**. Opening apps through Start
   did not yet pass on CI's Windows runners, and one run left the Start menu open.

## 4. Talk to her

- **"Maya, open Notepad and type hello."** Her name alone wakes her. You can also click the orb, or hold
  **Ctrl+Alt+Space**, speak, and let go.
- After she answers she keeps listening for a while, so no name is needed. **"That's all"** ends the conversation.
- **"Stop"**, or the orb's square button, stops everything she is doing.
- The orb's **×** (End session) stops everything, and she stops listening for her name until you click her.
- When a request is unclear (two people named Dana, an amount she cannot read), she asks **one short question** aloud.
  Answer it by voice.
- The orb shows what is going on:
  - listening
  - "2 tasks working · 1 queued"
  - "Paused · you took over"
  - a task that needs you (click that line to go to the editor)

More: [VOICE.md](VOICE.md) (voice, questions, wake word) and [SYSTEM-CONTROL.md](SYSTEM-CONTROL.md) (what she may do in
your apps, and what still asks).
