# Companion

A separate Mac app (macOS 13 or later), not part of the editor: a character that lives at the bottom of
your screen and carries a menu.

- **Untouched**, it peeks up from the bottom edge.
- **Click or drag it** and it comes out whole and stays where you drop it, anywhere on any display.
- **Rest the pointer on it** and its menu opens:
  - **Shortcuts**: your Apple Shortcuts, by the system's `shortcuts` tool. Click one to run it.
  - **Clipboard**: the last 50 pieces of text you copied. Click one to copy it again.
  - **Recent Apps**: the apps you switched to lately.
  - **Character**: eight to choose from.
  - **Tuck Away at the Bottom**: back to peeking.

The same menu is in the menu bar, for when the character is tucked away or behind something.

## What it keeps

Clipboard history is in memory only and is gone when you quit. Text over 100 KB is not kept, and neither is
anything the copying app marks as concealed or transient (password managers, one-time codes). Where the
character sits and which one you chose are saved in the app's preferences; nothing else is written to disk,
and it makes no network requests.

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

- `Sources/CompanionCore`: clipboard history, where the character sits, list parsing. No AppKit; tested.
- `Sources/Companion`: the app. `CharacterWindow.swift` is the floating character, `AppDelegate.swift` the
  menu, `Watchers.swift` the clipboard, recent apps and Shortcuts.
- `Resources/characters`: the art, from the editor's Companion work.
