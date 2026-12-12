# Companion (cross-platform)

The Companion for **Windows and Linux**: an Electron tray app that loads the very same `moves.js` as the
Mac-native `companion-app/`, so the characters arrive and leave the same way. The Mac keeps its own native
app (`companion-app/`, Swift/AppKit) — this is how the characters reach the other two platforms. It also runs
on a Mac for development (`npm start`).

A little character peeks from the bottom of your screen. Click it and it comes out whole; click again and it
tucks back. Drag it anywhere. Right-click it (or use the tray icon) for the menu.

## The menu

- **Do Its Move** — play the character's move where it stands.
- **Character** — the eight that come with it, then your own, a set to each folder. Pictures.
- **Clipboard** — the last 10 pictures and 50 pieces of text you copied. Click one to copy it again.
- **Passwords** — see below.
- **Choose Characters Folder…**, **Open at Login**, **Quit Companion**.

One global shortcut summons it from anywhere — **⌘⇧Space** on a Mac, **Ctrl⇧Space** on Windows and Linux:
the character comes out and does its move.

## Passwords

A password vault the character carries — the kind you fill in yourself. You add a site, a username and a
password in **Passwords → Add / Manage**, and each password is encrypted by your computer's own secure store
(Keychain on macOS, DPAPI on Windows, libsecret or KWallet on Linux) through Electron's `safeStorage`. The
character can then suggest and copy the matching one.

Nothing is ever read out of a browser or a password manager. The app only holds what you type into it.

## Characters and moves

Characters and their moves come from the folder you pick (**Choose Characters Folder…**), the folders right
inside it (a set to each), and the eight bundled with the app. A picture is a character; `thor-run.svg`
beside `thor.svg` is Thor's run-in picture. A moves file (`moves.js`, `moves-*.js`) is run — in the character
window only, which shows your pictures and draws, with no network and no access to the app or the file system.

## What it keeps

Clipboard history is in memory only and gone when you quit. Where the character sits, which one you chose,
the folder you picked and your shortcut are in the app's settings. Passwords are in the OS secure store. Its
only file on disk besides settings is the encrypted vault; it makes no network requests.

## Build

```sh
npm install
npm start                 # run it
npm run dist:mac          # dmg + zip   (also dist:win, dist:linux)
```

CI (`.github/workflows/companion-cross.yml`) builds Windows and Linux on each push that touches this folder
and keeps each as an artifact. Builds there are unsigned, so the first open needs the OS's "open anyway".

## Layout

- `src/main.js` — the app: tray, the character window, clipboard, the global shortcut, IPC.
- `src/character.html` — the see-through, click-through character window that plays the moves.
- `src/passwords.html` — the vault's window.
- `src/characters.js` — finding characters and moves on disk (no Electron; tested).
- `src/vault.js` — the encrypted password store (no Electron; tested).
- `src/preload-character.js`, `src/preload-passwords.js` — the only bridges between a window and the app; the character window's has no password access.
- `test/run.js` — the logic checks.
