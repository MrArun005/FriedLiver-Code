# Try Maya

How to install the Companion with Maya's voice and the FriedLiver editor from the
[releases page](../../../releases), then use her hands-free on Windows.

## 1. Install Maya (the Companion)

1. On the releases page, open the newest **Companion** release and download **`FriedLiver.Companion.Setup.<version>.exe`**
   (about 400 MB; Maya's voice is inside).
2. Run it. If Windows SmartScreen warns, choose **More info › Run anyway**.
3. A small dark orb appears at the top centre of the screen. That is all of Maya you see: the helper (a small
   character with the capture, copy and read tools) stays hidden until you tick tray menu › **Helper › Show the Helper
   (capture, copy, read)**. Its look never changes her name. The rest of her menu is the tray icon.
4. In the tray menu, check that these are on:
   - **Settings › Wake Word › Listen for “Hey Maya”** (the setup's Done turns it on unless you unticked it)
   - **Voice › Maya**, with **Speak Replies** on
   - **Maya at the Top of the Screen** (the orb)

## 2. Install FriedLiver

Download the newest **FriedLiver** release's Windows installer and install it (over an older FriedLiver is fine).

## 3. Turn on hands-free in FriedLiver

1. Click **Maya** on the left of the status bar and choose **Turn On Hands-Free**, or Command Palette
   (**Ctrl+Shift+P**) › **Turn On Hands-Free (Maya, Do It)**. Either way a confirmation asks: that click is what allows it.
2. Keep **`friedliver.voice.companion`** on (it is by default): it lets the Companion's words reach this window.

## From FriedLiver

- **The Maya button** on the left of the status bar shows whether she is running (linked to this window), installed
  or not installed, and whether hands-free is on. Click it for her menu: **Open Maya** (or **Get Maya**), hands-free
  on or off, **Set Hands-Free Spending Limit…** and **Set Up App Control**.
- **Command Palette › Open Maya** starts her when she is installed (Windows: in `%LOCALAPPDATA%\Programs\friedliver-companion`,
  where her Setup puts her), says where she is when she is already linked, and offers **Get Maya** (this releases page)
  when she is not found.
- **Set Up App Control**'s last step has the same **Open Maya** / **Get Maya** button and **Turn on hands-free**.

More in [VOICE.md](VOICE.md#setting-up-maya-from-friedliver).

## 4. Talk to her

- **"Hey Maya, open Notepad and type hello."** Her name alone wakes her too ("Maya, open Notepad…", "Maya, Maya, …"),
  as the first thing you say. You can also click the orb's play button, or hold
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

## On a Mac

The Mac Companion is `Companion-macos.zip` on the same Companion release: unzip it and open `Companion.app` (the first
time, allow it in System Settings › Privacy & Security › Open Anyway).

- **Maya is the orb at the top** centre of the screen: play to talk, the square to stop her (and type instead), the
  **×** to stop her at once; the line under it says what she is doing. Drag it anywhere; menu bar › **Put Maya Back
  at the Top** returns it. The helper stays hidden: menu bar › **Show the Helper (capture, copy, read)** shows it.
- **Menu bar › Set Up Maya…**, the first item, opens her setup: the microphone, speech recognition, the wake word with
  her name, Accurate Speech, Show the Helper, and **Open FriedLiver's setup**. It also opens by itself on the first launch,
  and on any launch while something she needs is missing (it says what).

More: [VOICE.md](VOICE.md) (voice, questions, wake word) and [SYSTEM-CONTROL.md](SYSTEM-CONTROL.md) (what she may do in
your apps, and what still asks).
