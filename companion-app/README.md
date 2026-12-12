# Companion

A separate Mac app (macOS 13 or later), not part of the editor: a character that lives at the bottom of
your screen and carries a menu.

- **Untouched**, it peeks up from the bottom edge of the screen, in front of the Dock if the Dock is there.
- **Click or drag it** and it comes out whole and stays where you drop it, anywhere on any display.
- **Rest the pointer on it** and a small toolbar shows beside it, one button for each thing it does. A button
  opens one flat list:
  - **Shortcuts**: your Apple Shortcuts, by the system's `shortcuts` tool. Click one to run it.
  - **Clipboard history**: the last 10 pictures and the last 50 pieces of text you copied. Click one to
    copy it again.
  - **Recent apps**: the apps you switched to lately.
  - **Shelf**: what you have dropped on it (see below).
  - **Capture**: *Capture a Region* copies the part of the screen you drag over as a picture; *Copy Text from
    the Screen* reads the text in it and copies that. Both land in the clipboard history.
  - **Timer**: 1, 5, 15, 25, 45 or 60 minutes. When it is up the character comes out and says so.
  - **Now playing**: the song in Spotify or Music, with play/pause, next and previous.
  - **Character**: pictures to choose from: the eight that come with it, then your own, a set to each folder.
  - **Do its move**: shown when the character has a move (see below).
  - **Tuck away**: back to peeking.
  - **Updates and Quit**: here too, for when the menu bar's icon is out of sight.

The menu bar has the same things as a menu, for when the character is tucked away or behind something.

## The shelf

Drag files — or a piece of text — onto the character and it holds them. Drop a few now and a few later, from
different folders and apps; they show in a list beside it. Drag one back out, or **Drag all N files** to
carry the lot into a folder, an email or an upload box in one go. Click a piece of text to copy it. The
toolbar's shelf button shows the list and puts it away. Files are remembered across restarts by their paths
(nothing is copied or moved); text is kept in memory only.

## It reacts

It says hello when it first comes out, nods when you copy something, names the song that starts, tells you
when a timer is up and when the battery falls to 20% and 10%. What it says shows in a bubble over its head;
click the bubble to dismiss it. **Reactions**, under Updates and Quit, turns the chatter off (timers and the
battery still speak).

## What macOS will ask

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
network requests are the update check and, when you ask for it, the update's download, both to GitHub.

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
  `AppDelegate.swift` the lists, `Watchers.swift` the clipboard, recent apps and Shortcuts,
  `CharacterStore.swift` your characters and their moves, `CharacterPicker.swift` their pictures in the list, `Stage.swift` the layer a move is played on,
  `Updater.swift` updates.
- `Resources/characters`: the art, from the editor's Companion work.
