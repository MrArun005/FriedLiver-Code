# Companion (cross-platform)

The Companion for **Windows and Linux**: an Electron tray app that loads the very same `moves.js` as the
Mac-native `companion-app/`, so the characters arrive and leave the same way. The Mac keeps its own native
app (`companion-app/`, Swift/AppKit) — this is how the characters reach the other two platforms. It also runs
on a Mac for development (`npm start`).

The Companion is **Maya**: the orb at the top of the screen, and the voice you talk to (“Hey Maya”). Beside her
there is the **helper**, a small character whose job is the tools: capture, copy, the shelf, reading aloud. It is off
until you turn it on (*Helper › Show the Helper (capture, copy, read)*); its look is only a look, never a name you
say. Shown, it peeks from the bottom of your screen. Click it and it comes out whole; click again and it tucks
back. Drag it anywhere. Right-click it (or use the tray icon) for the menu.

## The menu

Rest the pointer on the helper and a bar of buttons shows over its head — the blue mic (Talk to FriedLiver), Clipboard, Shelf, Capture,
Timer, Now Playing, Character, its move, its power, Prompt an App, Agents, tuck away — each opening its list.
The three dots at the end, or a right-click, open the whole menu, drawn beside the character. (While it
holds a notification up there is no bar: the notification has the place to itself.) The menu: each thing has its coloured mark, a switch
is a switch, and a list opens in place with a way back. Arrow keys, Enter and Esc work; a click anywhere else
puts it away. The tray icon has the same things, in the same order, as the system's menu.

- **Talk to FriedLiver** — see below (Windows; Linux, its wake word included, not yet tried on a real desktop).
- **Claude Notifications** — the switch below it (see below).
- **Prompt an App** — see below.
- **Agents** — FriedLiver's chats: which work, which wait for you, which are done.
- **Clipboard** — the last 10 pictures and 50 pieces of text you copied. Click one to copy it again.
- **Shelf** — what you have dropped on it (see below).
- **Capture** — *Capture a Region* copies the part of the screen you drag over as a picture; *Copy Text from
  the Screen* reads the text in it and copies that. Both land in the clipboard history.
- **Passwords** — see below.
- **Timer** — 1, 5, 15, 25, 45 or 60 minutes. The time left shows over its head; when it is up it comes out and says so.
- **Now Playing** — the song, with play/pause, next and previous. Linux only for now (the desktop's MPRIS interface).
- **Helper** — *Show the Helper (capture, copy, read)* (off at first; an install that showed the character keeps
  it), *Do Its Move*, *Use Its Power*, the *Reactions* and *Wander About* switches, then its **look**: the eight
  that come with it, then your own, a set to each folder. A look never changes what you say: always “Hey Maya”.
- **Settings** — *Open at Login* (on Linux an XDG autostart entry in `~/.config/autostart`, `src/autostart-linux.js`),
  *Choose Characters Folder…*, the *Hold to Talk* shortcut and the *Switch Voice ⇄ Typing* shortcut (Ctrl+Alt+T on
  Windows, Ctrl+Alt+Y on Linux, where Ctrl+Alt+T opens a terminal: `src/switch-shortcut.js`).
- **Quit Companion**.

One global shortcut summons it from anywhere — **⌘⇧Space** on a Mac, **Ctrl⇧Space** on Windows and Linux:
the character comes out and does its move.

## It walks, and can be thrown

Out of its corner and left alone, it strolls along the bottom of the screen every so often. Pick it up and
let go and it falls; fling it and it flies, tumbles, bounces off the floor and the sides, and lands. When you
have been away three minutes it sleeps; while music plays it dances. **Wander About** in the menu keeps it
where you put it.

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

## Talk to FriedLiver

On Windows, hold **Ctrl+Alt+Space** anywhere, say what you want, and let go; or click the mic on the bar and
just talk. The character wears a blue ring while it listens and a panel over its head shows your words as they
are heard. They go, as you speak, to the FriedLiver window you used last: the agent starts on the first clause
while you are still talking, and what you say next goes to the same request. Say **"stop"** to stop it. The panel
has a field to type into the same request too; **Esc** or × drops what was not sent. *Settings › Hold to Talk*
changes the shortcut (Ctrl+Alt+Space, Ctrl+Shift+Space, Alt+Shift+Space) or turns it off.

**Heard on the PC only, never kept.** Speech is recognized by Windows' own desktop speech recognizer
(System.Speech) on this PC, from a fixed PowerShell helper, straight from the microphone and in memory: no
recording is written anywhere. Windows.Media.SpeechRecognition is not used, because its dictation goes through
Microsoft's online service. Only the words go to FriedLiver, over a local pipe only you can open. A PC without a
speech language installed says so (Settings › Time & language › Speech). On **Linux** click Maya at the top or
press Ctrl+Alt+Space and talk, or turn on *Settings › Wake Word* (off until you do on Linux, for now: it works best
as "Hey Maya" there) and say "Hey Maya" (on Linux her name alone, "Maya.", is often misheard for now); it is sent
when you stop. There whisper.cpp hears it, from Chromium's own microphone input (`src/voice-linux.js`). Linux has
no speech recognizer of its own to listen for her name, so with the wake word on, **what is said near the computer
is turned into text on this PC, a stretch of speech at a time, to hear her name; nothing of it is kept or sent**
(`src/wake-linux.js`; off and muted, the microphone is closed). Not yet tried on a real Linux desktop.
Details: [docs/VOICE.md](../docs/VOICE.md#voice-on-linux).

**Take notes of a call** (Windows, Linux): click the red tile on the bar (or *Take Notes of a Call* in the menu,
**Ctrl+Alt+N**, or say "take notes"). The Companion hears both sides on this PC: the microphone ("You") and what
the PC plays ("Others", through WASAPI loopback of the default output). It turns them into text with Windows'
own recognizer and never writes the audio. While it listens, the character wears a red dot and a badge says
"Taking notes · 12:34"; one click stops. FriedLiver's agent writes the notes, which are saved as
`Meeting notes – <date time>.md` in `Documents\FriedLiver Notes` (or a folder you choose) with the transcript
folded under them. A one-time sheet first reminds you to tell the others in the call. On Linux the other side is
the sound server's monitor of the default output, read by `parec` (pulseaudio-utils; without it only your side),
and both sides are heard by whisper, so the speech model must be downloaded first (`src/notes-linux.js`; not yet
tried on a real Linux desktop). Details: [docs/VOICE.md](../docs/VOICE.md#meeting-notes).

## Maya, its voice

Answers are said aloud (*Speak Replies*, on unless turned off) in **Maya's** voice: a natural voice made on this PC by
[Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0 weights), in its own process, with nothing sent
anywhere and no audio file written. She is the only name it answers to: say **“Hey Maya, open Notepad and type
hello”**. Her name alone, as the first thing you say, wakes it too: **“Maya, …”**, and **“Maya, Maya, …”** once. *Voice* switches between Maya and the
system's own voice; the system's voice also takes over by itself if hers cannot start.

- **Quick to answer.** The model is loaded while your request is still being worked on, and the answer is said
  sentence by sentence (a long sentence clause by clause), so the first words play while the rest are made. On a
  Core Ultra 5 225U laptop a warm reply started in about 1 s and was made in about 0.7 of its playing time (measured).
- **Light when idle.** Her process held about 420 MB while she talked (measured) and is ended after 5 minutes of quiet.
- **No GPL code.** Words are pronounced from misaki's US dictionaries (Apache-2.0, `src/maya`), their stems and
  parts, then spelling rules written for this app (`src/maya-rules.js`); eSpeak NG is not used.
- **What ships.** On Windows the installer carries the model (163 MB, half precision) and the voice, pinned to one
  Hugging Face commit and checked by SHA-256 (`scripts/fetch-maya.js`). On Linux the AppImage and the .deb do not:
  the first reply in her voice downloads them once from the same pinned URLs, checked by the same SHA-256, into the
  app's own folder (`src/maya.js` `download`), saying "Downloading Maya's voice…" while the system's voice speaks;
  from then on she speaks offline. The ONNX Runtime for this platform only ships with the app, and on Windows
  Microsoft's C++ runtime beside the program (`scripts/copy-vc-runtime.js`). Maya is on Windows and Linux; the Mac
  Companion uses the Mac's own voices.

## Prompt any app

Connect an app to the character and you can type prompts into it without hunting for its window:
**Prompt an App → Connect an Open App…**, and pick it from the apps that have a window open (Antigravity, a
chat app, a terminal). After that the app is in the **Prompt an App** list. Choose it, pick one of its open
windows from the row of names — or **All N** — type the prompt and press Enter: each window comes forward in turn, the
prompt is pasted into it and sent. **Show** brings the chosen window forward without sending anything.

Each connected app has its settings behind the gear in that bar:

- **After pasting, press** — Enter, Ctrl Enter, or nothing (the prompt is left in the box for you to send).
- **Shortcut to its prompt box** — for an app whose prompt box is not ready when its window comes forward:
  the shortcut that puts the cursor there (`ctrl+l`), pressed before the paste.
- **Paste with** — for an app that does not paste with Ctrl+V. A terminal running an agent is the usual
  one: `ctrl+shift+v` in most Linux terminals, `shift+insert` in xterm.

It only ever acts on your word — the prompt you typed, into windows you picked, of an app you connected —
and it puts back the text that was on your clipboard. It lists windows, not the tabs inside one. On Windows
it uses PowerShell (part of Windows); on Linux it needs `wmctrl` and `xdotool` and an X11 session, since
Wayland does not let one app type into another. Windows will not let it type into an app running as
administrator unless the Companion is too.

## Claude notifications

**Claude Notifications**, at the top of the menu. Turn it on once. From then on, whenever a Claude Code chat finishes — in a
terminal, in VS Code, in Antigravity — its answer comes to you by itself: the character comes out and holds
up a notification over its head, built like macOS's own: the project, "Claude Code · finished", and the start of what it said.

- **Read it.** Click the text for more of the answer.
- **Reply on it.** Type in the card's reply field and press Enter: the reply goes into that project's chat,
  wherever its window is. There is nothing to find and nothing to pick; the next answer comes back the same way.
- **Close it** with the × at its corner, or leave it. Several stack, the newest nearest the character, with *Clear all*. They go
  with the character when you drag it.
- **When a chat needs your permission**, the card says so and offers **Show**, which brings its window
  forward. Permission is given in Claude Code itself, never from the card.

The character hops when one arrives. One card to a chat: a chat that speaks again replaces what it said.

How it works: turning it on adds two hooks (`Stop`, `Notification`) to Claude Code's own `settings.json`,
beside any you have; turning it off takes exactly those out again. Each runs a small script that drops what
Claude Code reports into `~/.friedliver/companion/events`, readable by you alone; the Companion reads it,
shows the card and deletes it. Nothing leaves the computer. Chats already open when you turn it on need a
restart to start telling. A reply is pasted into the window whose title carries the project folder's name
and sent with that app's key (see *Prompt any app*); if no window carries the name, the card says so.

It hears from Claude Code only. An app with no such hooks — Antigravity's own agent, Claude on the web —
cannot tell it anything.

## The shelf

Drag files — or a piece of text — onto the character and it holds them. Drop a few now and a few later, from
different folders and apps; they pile up beside it. Drag one back out, or **Drag all N files** to carry the
lot into a folder, an email or an upload box in one go. Click a piece of text to copy it. The files on the
shelf are remembered across restarts (as paths; nothing is copied or moved); text is kept in memory only.

## It reacts

It says hello when it first comes out, nods when you copy something, names the song that starts, tells you
when a timer is up and when the battery falls to 20% and 10%. What it says shows in a bubble over its head;
click the bubble to dismiss it. **Reactions** in the menu turns the chatter off (timers still speak).

## Reading text on the screen

*Copy Text from the Screen* runs on your computer with tesseract.js and the English data that ships in the
app; the picture never leaves it. Other languages are not read yet. On macOS the first capture asks for the
Screen Recording permission; on Linux under Wayland the desktop's own screen-share prompt appears.

## Passwords

A password vault the character carries — the kind you fill in yourself. You add a site, a username and a
password in **Passwords → Add / Manage**, and each password is encrypted by your computer's own secure store
(Keychain on macOS, DPAPI on Windows, libsecret or KWallet on Linux) through Electron's `safeStorage`. The
character can then suggest and copy the matching one.

Nothing is ever read out of a browser or a password manager. The app only holds what you type into it.

## The helper's looks and moves

The helper's looks and their moves come from the folder you pick (**Choose Characters Folder…**), the folders right
inside it (a set to each), and the eight bundled with the app. A picture is a character; `thor-run.svg`
beside `thor.svg` is Thor's run-in picture. A moves file (`moves.js`, `moves-*.js`) is run — in the character
window only, which shows your pictures and draws, with no network and no access to the app or the file system.

## What it keeps

Clipboard history is in memory only and gone when you quit. The shelf's file paths are in `shelf.json`. Where the character sits, which one you chose,
the folder you picked and your shortcut are in the app's settings. Passwords are in the OS secure store. Its
only file on disk besides settings is the encrypted vault; it makes no network requests.

## Build

```sh
npm install
node scripts/fetch-maya.js  # Maya's voice into vendor/maya (163 MB, pinned, SHA-256 checked)
npm start                 # run it
npm run dist:mac          # dmg + zip   (also dist:win, dist:linux)
```

CI (`.github/workflows/companion-cross.yml`) builds Windows and Linux on each push that touches this folder
and keeps each as an artifact. Builds there are unsigned, so the first open needs the OS's "open anyway".

## Layout

- `src/main.js` — the app: tray, the character window, clipboard, the global shortcut, IPC.
- `src/maya.js`, `src/maya-g2p.js`, `src/maya-rules.js` — Maya's voice: the model, the pronouncer, the spelling rules (no Electron; tested). `src/maya-worker.js` runs her in her own process; `src/maya-host.js` starts and ends it.
- `src/character.html` — the see-through, click-through character window that plays the moves.
- `src/blur-linux.js` — blur behind Maya's orb on KDE Plasma under X11 (`xprop` sets `_KDE_NET_WM_BLUR_BEHIND_REGION`); nothing elsewhere (no Electron; tested; not yet tried on a real KDE desktop).
- `src/passwords.html` — the vault's window.
- `src/characters.js` — finding characters and moves on disk (no Electron; tested).
- `src/alive.js` — the shelf, timers, what it says, reading what is playing (no Electron; tested).
- `src/capture.html`, `src/preload-capture.js` — the dimmed screen you drag a region on.
- `src/ocr.js` — reading the text in a picture.
- `src/reach.js`, `src/reach-os.js` — prompting other apps: the logic (tested), and the part that talks to Windows or X11.
- `src/prompt.html`, `src/preload-prompt.js` — the bar you type the prompt in.
- `src/claude-hooks.js` — hearing from Claude Code: its settings, what a hook says, which window it is (tested).
- `src/cards.html`, `src/preload-cards.js` — the notification cards.
- `src/voice.js` (tested), `src/voice-win.js`, `src/voice-link.js`, `src/voice.html`, `src/preload-voice.js` — talking to FriedLiver: the protocol, the Windows speech helper, the connection to the editor, and the panel. `src/voice-linux.js` (tested), `src/mic.html`, `src/preload-mic.js` — the microphone on Linux, through Chromium, for whisper. `src/wake-linux.js` (tested) — the wake word on Linux: whisper on each stretch of speech.
- `src/notes.js` (tested), `src/notes-win.js`, `src/notes-linux.js` (tested), `src/notes.html`, `src/consent.html`, `src/preload-notes.js`, `src/preload-consent.js` — taking notes of a call: the transcript, file and consent logic, the loopback + microphone helper, the badge, and the one-time sheet.
- `src/powers.js` — the powers' drawing code; the Mac app ships the same file.
- `src/vault.js` — the encrypted password store (no Electron; tested).
- `src/preload-character.js`, `src/preload-passwords.js` — the only bridges between a window and the app; the character window's has no password access.
- `test/run.js` — the logic checks. `test/reach-win.js` — prompting two real windows, on Windows only (CI runs it). `test/voice-win.js` — voice on a real Windows desktop (CI runs it). `test/notes-win.js` — taking notes on a real Windows desktop (CI runs it).

### Maya with ChatGPT sign-in

Install the current OpenAI Codex CLI and run `codex login`. Choose ChatGPT and
your authorized workspace. Check with `codex login status`. The native macOS
bundle also needs Node.js 20+ and Codex on PATH (including /opt/homebrew/bin
and /usr/local/bin). Rebuild the app after updating the source.

Enable **ChatGPT Answers (Codex)** in the Companion voice menu. This sends
typed messages and final recognized questions to Codex. It skips editor startup
and uses the signed-in account's default model with low reasoning effort.
Set FRIEDLIVER_MAYA_MODEL in the app environment to select another supported
low-effort model. No API key is required. Codex plan limits, workspace controls
and any enabled usage credits still apply. Maya will report sign-in failures
instead of routing those questions to another provider.

The panel displays incoming text and Speak Replies reads the completed answer.
One turn runs at a time. Stop cancels the active request. Turning the option off
clears the session and restores editor task routing with its own provider settings
and approvals. The ephemeral thread expires after ten idle minutes. There is no
background polling. The CLI runs in a temporary directory with a read-only
sandbox, shell and web search disabled. Use a trusted CLI installation and
configuration. This mode is for questions. It does not pass the open project
or selected files to the model.
