# Try Maya

How to install the Companion with Maya's voice and the FriedLiver editor from the
[releases page](../../../releases), then use her hands-free on Windows.

## 1. Install Maya (the Companion)

1. On the releases page, open the newest **Companion** release and download **`FriedLiver.Companion.Setup.<version>.exe`**
   (about 400 MB; Maya's voice and speech recognition are inside, so nothing more downloads later).
2. Run it. If Windows SmartScreen warns, choose **More info › Run anyway**.
3. A small dark orb appears at the top centre of the screen. That is all of Maya you see: the character stays hidden
   (turn off tray menu › **Only Maya (Hide the Character)** to show it). The rest of her menu is the tray icon.
4. In the tray menu, check that these are on:
   - **Wake Word › Answer to "Maya"** (this turns the wake word on too)
   - **Voice › Maya**, with **Speak Replies** on
   - **Maya at the Top of the Screen** (the orb)

## 2. Install FriedLiver

Download the newest **FriedLiver** release's Windows installer and install it (over an older FriedLiver is fine).

## 3. Turn on hands-free in FriedLiver

1. Command Palette (**Ctrl+Shift+P**) › **Turn On Hands-Free (Maya, Do It)**: the one click that allows it.
2. Keep **`friedliver.voice.companion`** on (it is by default): it lets the Companion's words reach this window.

## 4. Talk to her

- **"Maya, open Notepad and type hello."** Her name alone wakes her. You can also click the orb's play button, or hold
  **Ctrl+Alt+Space**, speak, and let go.
- After she answers she keeps listening for a while, so no name is needed. **"That's all"** ends the conversation.
- **"Stop"**, or the orb's square button, stops everything she is doing and opens a small box to type into instead.
- The orb's **×** stops everything and closes that box. For 30 seconds after a stop she does not start listening again
  by herself.
- **Drag the orb** to put it anywhere; it stays there. Tray menu › **Put Maya Back at the Top** returns it.
- When a request is unclear (two people named Dana, an amount she cannot read), she asks **one short question** aloud.
  Answer it by voice.
- The line under the orb shows what is going on: listening, working, paused because you took over, or a task that
  needs you (click that line to go to the editor).

More: [VOICE.md](VOICE.md) (voice, questions, wake word) and [SYSTEM-CONTROL.md](SYSTEM-CONTROL.md) (what she may do in
your apps, and what still asks).
