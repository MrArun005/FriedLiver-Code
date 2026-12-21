# Companion

A separate Mac app (macOS 13 or later), not part of the editor. The Companion is **Maya**: the button at the top of
the screen and the voice you talk to. Say **“Hey Maya, …”**, or just **“Maya, …”** as the first thing you say (“Maya,
Maya, …” wakes her once too); “I told Maya” in the middle of a sentence does not. She is the only name it answers to.

Beside her there is the **helper**: a small character that lives at the bottom of your screen and carries the tools
(capture, copy, the shelf, reading aloud). It is hidden until you tick **Show the Helper (capture, copy, read)** in
the menu bar or in Set Up Maya; its look is only a look, never a name you say. Shown:

- **Untouched**, it peeks up from the bottom edge of the screen, in front of the Dock if the Dock is there.
- **Click or drag it** and it comes out whole and stays where you drop it, anywhere on any display.
- **Rest the pointer on it** and a small toolbar shows beside it, one button for each thing it does. A button
  opens one flat list:
  - **Talk to FriedLiver** (the blue mic): see *Talk to FriedLiver* below.
  - **Shortcuts**: your Apple Shortcuts, by the system's `shortcuts` tool. Click one to run it.
  - **Clipboard history**: the last 10 pictures and the last 50 pieces of text you copied. Click one to
    copy it again.
  - **Recent apps**: the apps you switched to lately.
  - **Shelf**: what you have dropped on it (see below).
  - **Capture**: *Capture a Region* copies the part of the screen you drag over as a picture; *Copy Text from
    the Screen* reads the text in it and copies that. Both land in the clipboard history.
  - **Timer**: 1, 5, 15, 25, 45 or 60 minutes. When it is up the character comes out and says so.
  - **Now playing**: the song in Spotify or Music, with play/pause, next and previous.
  - **Look**: how the helper looks: the eight that come with it, then your own, a set to each folder. The look never
    changes what you say: always “Hey Maya”.
  - **Do its move**: shown when the character has a move (see below).
  - **Use its power**: see below.
  - **Agents**: FriedLiver's chats: which work, which wait for you, which are done.
  - **Tuck away**: back to peeking.
  - **More** (the three dots): everything, as the menu bar and a right-click have it: Claude Notifications,
    the rest of the lists, updates and Quit (for when the menu bar's icon is out of sight).

The menu bar has the same things as a menu (right-clicking the character opens it too), for when the character
is tucked away or behind something. It is in the order of a busy day: **Claude Notifications**, **Prompt an App**
and **Agents** first; then what it keeps for you (Clipboard, Shelf, Capture, Shortcuts, Recent Apps); then Timer
and Now Playing; then **Character**, which holds its move, its power, tucking away, the *Reactions* and *Wander
About* ticks and the characters to choose from.

## It strolls

Standing on the floor where it came out and left alone, it strolls along the bottom of the screen every so
often. Put anywhere else, it stays exactly where you put it. When you have been away three minutes it dims
and sleeps; while music plays it sways. **Wander About**, under Character in the menu, keeps it still.

## Its power

Every character has a power, by its name: lightning for a Thor or a Thunder, a web for a Spider-Man, a smash
for a Hulk, a beam for an Iron Man or a robot, a shield for a Captain, and a burst of sparks for one with no
power of its own. So your own Avengers get theirs with nothing to set up — name the picture after the hero.
It uses it when a timer ends, when it takes something you drop on it, and when you ask (**Use Its Power**).
With Reduce Motion on, powers are not played.

## Agents

When FriedLiver (the editor) is open, the Companion knows which of its chats are working, which wait for you
and which are done. It says so when one starts waiting — "Claude needs you: Run npm test" — or finishes, and
the **Agents** list shows them all. Clicking the bubble, or a chat in the list, brings the editor forward.

The answer is always given in the editor. The Companion is only told: the editor writes a small file to
`~/.friedliver/companion` (readable by you alone) with each chat's title and what it waits on, and nothing
the Companion does goes back. That is on purpose — a file any program of yours can write must never be able
to approve an agent's command. `friedliver.companion.share` in the editor's settings turns the file off.

## Claude notifications

**Claude Notifications**, at the top of the menu. Turn it on once. From then on, whenever a Claude Code chat finishes — in a
terminal, in VS Code, in Antigravity — its answer comes to you by itself: the character comes out and holds
up a notification over its head, built like macOS's own: the project, "Claude Code · finished", and the start of what it said.

- **Read it.** Click the text for more of the answer.
- **Reply on it.** Type in the card's reply field and press Return: the reply goes into that project's
  chat, wherever its window is. Nothing to find, nothing to pick; the next answer comes back the same way.
- **Close it** with the button at its corner (it shows while the pointer is on the card), or leave it.
  Several stack, the newest nearest the character, with **Clear All**. They go with the character when
  you drag it.
- **When a chat needs your permission**, the card says so and offers **Show**, which brings its window
  forward. Permission is given in Claude Code itself, never from the card.

Turning it on adds two hooks (`Stop`, `Notification`) to Claude Code's own `settings.json`, beside any you
have; turning it off takes exactly those out again. Each runs a small script that drops what Claude Code
reports into `~/.friedliver/companion/events`, readable by you alone; the Companion reads it, shows the card
and deletes it. Nothing leaves the Mac. Chats already open when you turn it on need a restart to start
telling. Replying and Show use the Accessibility permission (see *Prompt any app*) and find the window by
the project folder's name in its title. It hears from Claude Code only: an app with no such hooks —
Antigravity's own agent, Claude on the web — cannot tell it anything.

## Take notes of a call

Click the red tile on the bar (or *Take Notes of a Call* in the menu, **⌃⌥N**, or say "take notes"). The Companion
hears both sides: your microphone ("You") and what the Mac plays ("Others", through ScreenCaptureKit; macOS asks
for *Screen & System Audio Recording*, and only the sound is used). Each side is recognized on this Mac only.
While it listens, the character wears a red dot and a badge says "Taking notes · 12:34"; one click on it stops.
FriedLiver's agent then writes the notes: a summary, decisions, action items with owners and dates, and open
questions. They are saved as `Meeting notes – <date time>.md` in `~/Documents/FriedLiver Notes` (or a folder you
choose), with the transcript folded under them, and a card opens the file. The first time, a sheet reminds you
that the others in the call can't see it listening and that you should tell them. The audio is never kept.
Details: [docs/VOICE.md](../docs/VOICE.md#meeting-notes).

## Talk to FriedLiver

Hold **⌥Space** anywhere, say what you want ("open TextEdit and type hello… and then save it"), and let go; or
click the mic on the toolbar and just talk. The character wears a blue ring while it listens and a panel over its
head shows your words as they are heard. They go, as you speak, to the FriedLiver window you used last: the
agent starts on the first clause while you are still talking, and what you say next goes to the same request.
Say **"stop"** to stop it. The panel also has a field to type into the same request; **Esc** or × drops what was
not sent. The shortcut is under *Character › Voice Shortcut* (⌥Space, ⌃⌥Space, ⇧⌥Space or off).

**Heard on the Mac only, never kept.** Speech is recognized by macOS on this Mac (on-device recognition is
required; it never falls back to Apple's servers), straight from the microphone and in memory: no recording is
written anywhere. Only the words go to FriedLiver, over a local socket only you can open. With no on-device model
for your language, it says so; turning on Dictation once (System Settings › Keyboard) downloads one. Details:
[docs/VOICE.md](../docs/VOICE.md).

**Maya's own voice.** *Voice › Maya* speaks with the voice Windows and Linux use (Kokoro-82M), made on this Mac
(macOS 14 or later, Apple silicon) by Microsoft's ONNX Runtime (`OnnxMaya.swift`). Picking her the first time
downloads 209 MB once (the runtime, the model, her voice, two dictionaries), each checked by SHA-256 (`MayaInstaller.swift`); the menu shows how far. Once she
has loaded she is the voice, unless you picked another. Until then, or if the download fails, the Mac's voice speaks.
The model is let go after 5 minutes without a reply. Details in [docs/VOICE.md](../docs/VOICE.md).

## Prompt any app

Connect an app to the character and you can type prompts into it from the character, without hunting for
its window: **Prompt an app → Connect an Open App**, and pick it (Antigravity, a chat app, a terminal — any
ordinary app). From then on the list shows that app's open windows. Pick one, type the prompt in the box
over the character, press Return: the window comes forward, the prompt is pasted into it and sent. With
several windows open, **Prompt All N Windows** gives every one of them the same prompt, one after the other.

Each connection has two settings, in its own list:

- **After Pasting, Press** — Return, ⌘Return, or nothing (the prompt is left in the box for you to send).
- **Shortcut to Its Prompt Box** — for an app whose prompt box is not ready when its window comes forward:
  the shortcut that puts the cursor there (`cmd+l`, `cmd+shift+i`), pressed before the paste.

It needs the **Accessibility** permission (System Settings → Privacy & Security → Accessibility); macOS asks
when you first connect an app. It only ever acts on your word — the prompt you typed, into the window you
picked — and it puts back what was on your clipboard. It lists windows, not the tabs inside a window: an app
that keeps three chats as tabs of one window shows as one window.

## The shelf

Drag files — or a piece of text — onto the character and it holds them. Drop a few now and a few later, from
different folders and apps; they show in a list beside it. Drag one back out, or **Drag all N files** to
carry the lot into a folder, an email or an upload box in one go. Click a piece of text to copy it. The
toolbar's shelf button shows the list and puts it away. Files are remembered across restarts by their paths
(nothing is copied or moved); text is kept in memory only.

## It reacts

It says hello when it first comes out, nods when you copy something, names the song that starts, tells you
when a timer is up and when the battery falls to 20% and 10%. What it says shows in a bubble over its head;
click the bubble to dismiss it. **Reactions**, under Character in the menu, turns the chatter off (timers and the
battery still speak).

## What macOS will ask

- **Microphone** and **Speech Recognition**, the first time you talk to FriedLiver: to hear you, and to turn
  what you say into text on this Mac. No audio is kept or sent anywhere.
- **Screen Recording**, the first time you capture: the system's own `screencapture` takes the picture, and
  the text in it is read on your Mac by the system's recognizer (Vision). Nothing leaves the computer.
- **Control Spotify / Music**, the first time you open Now playing: that is how the song is read and the
  buttons work. It only asks a player that is already open, and never before you open Now playing.

## Your own characters

Pictures (`.svg`, `.png`, `.jpg`, `.gif`, `.webp`) and short clips (`.mp4`, `.m4v`, `.mov`, `.webm`), up to
20 MB each, show in the Character list from:

1. a folder you pick with **Choose Characters Folder…**;
2. the folder FriedLiver's own Companion uses (`friedliver.companion.folder` in FriedLiver's settings), read
   from its settings file, so characters set up there show here with nothing more to do;
3. `~/Library/Application Support/Companion/Characters`.

The folders right inside each of these are read too, so a set of characters can sit in its own folder.
`thor-run.svg` beside `thor.svg` is Thor's run-in picture: it is used in his move and not listed on its own.

A picture or clip is only ever shown: nothing in it is run.

## Moves

A character can have a move: how it arrives, and how it leaves (lightning, a web to swing in on). A move is
for once, not for every time: the character arrives by it when you choose it, or the first time it comes
out after that, and otherwise comes and goes quietly. **Do its move** plays it, leaving and arriving,
whenever you ask. With Reduce Motion on in System Settings, no moves are played.

Moves are the files named `moves.js` and `moves-*.js` (1 MB at most each) in the same folders as your
characters. `moves.js` is read first and brings the engine; each file adds entries to `window.MOVES` under a
character's file name without its ending (`thor.svg` → `MOVES.thor`), each with `enter`, `exit` and
optionally `arrive`, played by `window.playMove`. The eight built-in characters go by their own names
(`thunder`, `bolt`, …).

Unlike a picture, a moves file is run. It runs in a page of its own, laid over the screen the character is
on, see-through and letting every click pass. That page is handed the character's pictures and can draw;
it has no network, no files and no way to call the app.

## Updates

The app asks this repository's GitHub releases for a newer `companion-v…` release 20 seconds after it
starts and every six hours. When there is one, the toolbar gains an update button and the menu bar an
**Update and Restart** item. The download comes from GitHub only, must match the SHA-256 GitHub recorded for
it, and the app inside must be signed with the same certificate as the copy that is running; then the two
are swapped and the new one opens. If any of that fails, the running app is left as it is and says why.

A copy that was not built by the release workflow (ad-hoc signed) has nothing to check a download against:
it opens the release page instead.

To release: **Actions → Companion release → Run workflow** on `main` with the version.

The certificate is FriedLiver's own, not an Apple Developer ID, so macOS still asks once before the first
open (System Settings → Privacy & Security → Open Anyway). Only Apple's notarization removes that.

## What it keeps

Clipboard history is in memory only and is gone when you quit. Text over 100 KB and pictures over 20 MB are
not kept, and neither is anything the copying app marks as concealed or transient (password managers,
one-time codes). A file copied in Finder is not kept as a picture. Where the
character sits, which one you chose and the folder you picked are saved in the app's preferences. Its only
network requests are the update check and, when you ask for it, the update's download, both to GitHub; and, when
you turn them on, Accurate Speech's model and Maya's voice files, from their pinned URLs on Hugging Face and GitHub.

## Build

On a Mac with Xcode's command-line tools:

```sh
swift test            # the logic that needs no window
scripts/bundle.sh     # dist/Companion.app and dist/Companion-macos.zip
```

CI (`.github/workflows/companion-app.yml`) does the same on a macOS runner and keeps the zip as the
`companion-macos` artifact. The app is signed ad hoc, not with a Developer ID: the first time, open it with
right-click → Open.

## Layout

- `Sources/CompanionCore`: clipboard history, where the character sits, list parsing, your characters, the
  update check. No AppKit; tested.
- `Sources/Companion`: the app. `CharacterWindow.swift` is the floating character, `Toolbar.swift` its toolbar,
  `VoiceController.swift`, `VoiceListener.swift`, `VoiceLinkClient.swift` and `VoicePanel.swift` talking to FriedLiver,
  `AppDelegate.swift` the lists, `Watchers.swift` the clipboard, recent apps and Shortcuts,
  `CharacterStore.swift` your characters and their moves, `CharacterPicker.swift` their pictures in the list, `Stage.swift` the layer a move is played on,
  `Updater.swift` updates.
- `Resources/characters`: the art, from the editor's Companion work.
