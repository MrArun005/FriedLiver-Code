# Companion

A separate Mac app (macOS 13 or later), not part of the editor: a character that lives at the bottom of
your screen and carries a menu.

- **Untouched**, it peeks up from the bottom edge.
- **Click or drag it** and it comes out whole and stays where you drop it, anywhere on any display.
- **Rest the pointer on it** and a small toolbar shows beside it, one button for each thing it does. A button
  opens one flat list:
  - **Shortcuts**: your Apple Shortcuts, by the system's `shortcuts` tool. Click one to run it.
  - **Clipboard history**: the last 50 pieces of text you copied. Click one to copy it again.
  - **Recent apps**: the apps you switched to lately.
  - **Character**: the eight that come with it, then your own.
  - **Tuck away**: back to peeking.

The menu bar has the same things as a menu, for when the character is tucked away or behind something.

## Your own characters

Pictures (`.svg`, `.png`, `.jpg`, `.gif`, `.webp`) and short clips (`.mp4`, `.m4v`, `.mov`, `.webm`), up to
20 MB each, show in the Character list from:

1. a folder you pick with **Choose Characters Folder…**;
2. the folder FriedLiver's own Companion uses (`friedliver.companion.folder` in FriedLiver's settings), read
   from its settings file, so characters set up there show here with nothing more to do;
3. `~/Library/Application Support/Companion/Characters`.

They are shown as pictures only: nothing in a file is run.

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

Clipboard history is in memory only and is gone when you quit. Text over 100 KB is not kept, and neither is
anything the copying app marks as concealed or transient (password managers, one-time codes). Where the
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
  `CharacterStore.swift` your characters, `Updater.swift` updates.
- `Resources/characters`: the art, from the editor's Companion work.
