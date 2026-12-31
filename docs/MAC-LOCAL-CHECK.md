# Checking FriedLiver on your own Mac

CI's Macs run no Notification Center, and Safari there paints no web page. Two tasks (three with Safari's) can therefore
be neither passed nor failed there; they are reported **blocked by this machine**, which is never counted as passed. This is
how to do them on a Mac with Apple Silicon.

## What it does

| | |
|---|---|
| Checks | Read and dismiss a notification it posts; click one; read and click a drawn button in Safari; make a named folder in Finder; rename a file in Finder |
| Touches | Only files it makes in a temporary folder, and Safari and Script Editor, which it opens and quits (it does not start while either is open) |
| Never | Your files, settings, accounts or the Trash; no video; nothing is sent anywhere |
| You get | `friedliver-mac-check-<commit>.json` on your Desktop: the five results, the Mac's model and macOS version |
| Time | About 10 minutes the first time, mostly installing; the check itself about 3 |

Close anything private first: FriedLiver reads the window and the notifications on screen while it checks. Notifications
that other apps show meanwhile can be read too. The file has the commit, the Mac's model, the macOS version and, for each
check, its result, time and a note of at most 200 letters saying what happened; for a check that failed, that note can quote
words from the Safari or Finder window it was working in. **Read the file before you send it.** The log and the pictures are
deleted at the end; if the check stops early it says where the log is, so that you can delete it.

Finder windows it opened stay open, shown as lists: close them. Safari may open your last tabs again when it starts.

## Once

1. Node.js 22 from <https://nodejs.org>, and Apple's tools: `xcode-select --install`.
2. System Settings ▸ Privacy & Security ▸ **Accessibility** and ▸ **Screen & System Audio Recording**: turn on **Terminal**, then quit
   and open Terminal again.
3. System Settings ▸ Notifications ▸ **Script Editor**: allow, style **Banners** or **Alerts**. (It is listed after the first
   notification it posts: run `osascript -e 'display notification "hello"'` once.) Turn **Do Not Disturb** off.

## Each time

Quit Safari and Script Editor, then in Terminal, with the commit you were given:

```sh
COMMIT=<the 40-character commit id>
git clone https://github.com/MrArun005/FriedLiver-Code.git ~/friedliver-check
cd ~/friedliver-check && git checkout --detach "$COMMIT"
extensions/friedliver-agents/test/local/mac-check.sh "$COMMIT"
```

Leave the mouse and keyboard alone until it says it is done. macOS may ask whether Terminal may control Finder or other
apps: allow it, and run the last line again.

## Reading the result

| Result | Meaning |
|---|---|
| works | Done on your Mac, and its effect was checked |
| fails | FriedLiver could not do it: send the file, this is what we need to know |
| blocked | Your Mac could not show it (Notification Center not running, say) |

The commit in the file must be the one being tested. A result for another commit does not count for this one.

## Afterwards

Delete `~/friedliver-check`, and turn Terminal off again under Accessibility and Screen Recording if you do not need it there.

# Maya's ears, with your own voice (10 minutes)

CI's Mac runs the app with spoken clips in place of a microphone. It has no person, no room and no loudspeaker. So nobody has
shown yet that macOS takes Maya's own voice out of the microphone, or that she hears *you* over herself. That is what this is
for. Use the MacBook's own loudspeakers and microphone, at a normal volume, **no headphones**, in a quiet room.

## Once

In Terminal, with the commit you were given:

```sh
COMMIT=<the 40-character commit id>
git clone https://github.com/MrArun005/FriedLiver-Code.git ~/maya-check
cd ~/maya-check && git checkout --detach "$COMMIT" && cd companion-app
scripts/fetch-keywords.sh && scripts/bundle.sh && open dist/Companion.app
```

Quit any other Companion first. macOS asks once for **Microphone** and **Speech Recognition**: allow both. If it says speech is
not on this Mac yet, turn on Dictation once (System Settings ▸ Keyboard) and wait for its download. Open FriedLiver with a
folder in which nothing can go wrong. Keep a stopwatch or the phone's video running: "at once" below means within a second.

## The steps

Write down **yes**, **no** or how many of how many. Where it says "ten times", all ten matter: one miss of ten is a result.

| # | Do | You should see or hear |
|---|---|---|
| 1 | Look at the orb at the top of the screen | A small microphone at its top right. Green while she listens for her name |
| 2 | Click that microphone. Say "Hey Maya" twice. Click it again | Red and struck through at once, and macOS's orange dot goes out; she does not answer; then green again. The same with ⌃⌥M |
| 3 | "Hey Maya, what can you do?" and stay silent while she answers. Five times | She says all of it and never stops or pauses by herself. **This is the most important one:** if she does, macOS leaves too much of her voice in the microphone |
| 4 | The same question; while she talks, say "**Stop**". Ten times, some softly, some from 2 m away | She is silent before you have finished the word. Count the times she was not |
| 5 | The same; while she talks, say "what a nice day" | She falls silent. The orb says it was not sent. No task starts |
| 6 | The same; while she talks, cough or knock on the table | She may pause, and goes on where she was |
| 7 | "Hey Maya, open Notes and write ten short lines about the sea." While it writes, say "**Wait**" | "Waiting." at once; the line it is at may still end, no other begins. The orb says *Waiting* |
| 8 | Wait 5 seconds. Say "**Go on**" | "Going on.", and the lines go on |
| 9 | Now say "**Cancel**". Do 7 and 9 five times, with "stop", "cancel", "hold on" | Nothing more is written, and she says what was already done |
| 10 | While a task runs, have a video with people talking play for a minute | Note how often it stops or holds her. Some of it is expected; we need the number |
| 11 | Ask her to write an email to yourself and send it. When the card asks, say "wait", then click Allow, then say "go on" | It is **not** sent: the card asks again. "Yes", said aloud, never sends it |
| 12 | Listen to "Hi, I'm Maya" (menu ▸ Voice ▸ Maya, or the first start) | A short, natural pause after "Hi" |

## Reading the result

Send the twelve answers with the MacBook's model and macOS version. Anything in 3, 4, 7, 9 or 11 that is not as written is a
fault we must fix; the others tell us what to tune. For a fault, send menu ▸ *Send Feedback*: it lists what she did ("voice:
stop", "voice: spoken over"), never your words or any sound; read it before you send it.

Afterwards quit it, delete `~/maya-check`, and take Companion off again under Privacy & Security if you do not need it.
