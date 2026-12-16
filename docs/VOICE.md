# Voice: talk to FriedLiver through the Companion

You say what you want, and the agent starts on it while you are still talking. The model is OpenAI's
Skydive (see [APP-CONTROL-PLAN.md](https://github.com/MrArun005/FriedLiver-Code/blob/feat/app-control/docs/APP-CONTROL-PLAN.md),
"The model: Skydive"): "open TextEdit and type hello… and then save it as notes" starts on TextEdit after the
first clause and gets "and then save it as notes" as more for the same request.

## Using it

- **Hold the shortcut and talk; let go to send.** **⌥Space** on a Mac, **Ctrl+Alt+Space** on Windows. Both can
  be changed or turned off (Mac: *Character › Voice Shortcut*; Windows: *Settings › Hold to Talk*). A quick
  tap instead of a hold keeps it listening hands-free.
- **Or click the mic**, the first button on the bar over the character (it shows when the pointer rests on
  it). Click it, or the character, again when you are done; it also stops by itself 2.5 seconds after you stop
  talking.
- While it listens the character wears a blue ring that moves with your voice, and a panel over its head shows
  the words as they are heard, then what the editor did with them ("Claude is on it: …", "Added to the running
  request", "Stopped").
- **Say "stop"** (or "cancel", "stop that", "never mind") on its own to stop the request. "Stop the dev server"
  is a request, not a stop.
- **Type as well.** The panel has a field: what you type there goes to the same request as what you say. The
  chat itself is an ordinary FriedLiver chat, so you can type into it in the editor too.
- **Esc or ×** drops what was not sent yet and closes the panel.
- **One session, by voice or typing.** **⌃⌥T** (Ctrl+Alt+T on Windows; also *Switch Voice ⇄ Typing* in the menu)
  switches the Companion between listening and its typing field in the same session: from listening, what was heard
  and not yet sent goes into the field to edit (never words the editor already took), and the keyboard goes to it;
  from typing, it listens again with the typed draft as the start of what you say.
- **The same shortcut starts and stops.** **⌃⌥F** (Ctrl+Alt+F; also *Start a Session* in the menu) opens the panel
  and listens; pressed again while it listens, it sends; pressed again while the request runs, it stops it, as
  saying "stop" does (Skydive's same-shortcut stop).
- **Linux**: the mic shows greyed out: "Voice isn't available on Linux yet".
- **Or say its name: "Hey FriedLiver"** — or any name you give it ("Hey Thor", "Hey IronMan"). Off until you turn
  it on: *Character › Wake Word* on a Mac, *Settings › Wake Word* on Windows, where *Name…* sets the name (one to
  three words). While it is on the Companion says "Listening for “Hey Thor”", the menu-bar icon (Mac) or the tray's
  tooltip (Windows) says so, and the system shows its own microphone-in-use indicator. Say the name, then what you
  want, as if you had clicked the mic; once that request is sent it listens for its name again. More words while the
  agent works go into that request, as for hold-to-talk. It pauses while you take notes of a call.

The request goes to the FriedLiver window that was in front most recently, to the agent in
`friedliver.voice.agent` (`auto`: the agent of the chat you used last, else Claude). It starts a chat of its
own, shown in the editor. More speech goes to that chat while it works (into the running turn where the agent takes
that, else queued; during an app-control step, at that step's redirect), and for five minutes after; after that,
a new request starts a new chat. The chat starts with your usual approval level for that agent (Ask unless you changed it); voice never
raises it, and nothing on this channel can approve an edit or a command.

## Privacy

- **The audio never leaves your computer and is never stored.** It goes from the microphone straight to the
  recognizer, in memory; nothing writes it to disk, and no file of it is kept anywhere.
- **Recognition is on the device only.** No API keys, no cloud service.
  - **macOS**: Apple's Speech framework with `requiresOnDeviceRecognition = true`. There is no fallback to
    Apple's servers: when the Mac has no on-device model for your language, the Companion says so (turning on
    Dictation once in System Settings › Keyboard downloads it). macOS asks once for **Microphone** and **Speech
    Recognition** for the Companion.
  - **Windows**: Windows' desktop speech recognizer (System.Speech, part of Windows), which runs on the PC.
    `Windows.Media.SpeechRecognition` was not used: its free-form dictation goes through Microsoft's online
    speech service. The Web Speech API was not used either: in Electron it needs Google's servers and a key.
    Accuracy is that of the desktop recognizer; Windows' Speech settings (*Train your PC*) improve it.
- **App names are heard as written, still on the device.** The recognizer is told which names to expect: the
  installed apps (the Mac's Applications folders; the Start menu's shortcuts on Windows, as `system_apps` lists
  them) and common ones (TextEdit, Notepad, Outlook, Teams, Excel…), with the command words people say
  (open, type, reply, send, save, stop, cancel, click, search, email…).
  - **macOS**: they are the request's `contextualStrings` (at most 100).
  - **Windows** (`companion-cross/src/vocab.js`): beside dictation the helper loads a weighted grammar, *a
    command word, maybe an app name, then anything* and *anything, then "in" an app name*, from a file in the
    Companion's own folder (`vocab.txt`, names only). When the recognizer is unsure (confidence under 0.8) a
    run of 1–3 words right after "open", "switch to", "in"… that sounds like an app and is spelled close to it
    is replaced with the name ("open text added" → "open TextEdit"); a name said in pieces ("note pad") always
    gets its spelling back. The Start menu is read when the Companion starts.
- **Only the text goes to the editor**, over a local socket (a named pipe on Windows) that only you can open,
  and only after the Companion shows the editor's token. The words become the chat's messages, like anything
  you type.
- `friedliver.voice.companion: false` in the editor turns the socket off.
- **Meeting notes** follow the same rules: the call's audio is turned into text on the computer, is never stored
  and never leaves it. Only the transcript text goes to the editor's agent. See [Meeting notes](#meeting-notes),
  including the sheet that reminds you to tell the others in the call.

### The wake word, on the device

- **Windows** (`companion-cross/src/voice-win.js`, `wake.js`): a second System.Speech recognizer whose only grammar
  is "hey" (or hi, okay) and your name's spellings ("Fried Liver", "FriedLiver"), from a file in the Companion's own
  folder. A grammar that small is cheap to run, far cheaper than dictation; when it hears the phrase (confidence at
  least 0.5) it stops, the request is heard by the dictation recognizer as for hold-to-talk, and it starts again after.
- **macOS** (`companion-app/Sources/Companion/WakeListener.swift`, `CompanionCore/Wake.swift`): macOS has no public
  keyword-spotting API ("Hey Siri" is not open to apps), so it is the on-device `SFSpeechRecognizer`
  (`requiresOnDeviceRecognition`) in rolling short requests, with the name as a contextual string. To keep the
  battery cost down it recognizes only while someone is speaking: the microphone's loudness is summed per buffer
  (cheap), a request starts with a second of audio from before the voice and ends after 2.5 s of quiet or 12 s, then
  a fresh one. In a quiet room nothing is recognized; while people talk near it, the Neural Engine runs the dictation
  model, roughly what dictation costs (a few percent of one core). That is why it is off unless you turn it on.
- Matching is on words, any case or accent, the last time the phrase was said: "Hey Thor, open Notes" gives
  "open Notes"; "they thought" and "hey thorough" do not wake it.

### The wake word's controls: indicator, mute, sensitivity

- **Always-visible indicator.** The Mac's menu-bar icon says whether the wake word listens (`CompanionCore/WakeControls.swift`
  `WakeIndicator`): a filled wave while it listens, a crossed-out mic while muted, an empty wave while the microphone is
  busy (a request, notes), the Companion figure when the wake word is off; its tooltip and VoiceOver label say the same
  in words. It follows the listener itself (`WakeListener.onState`), not only the setting. On Windows the tray's tooltip
  says it (`companion-cross/src/wake-controls.js`).
- **One-click mute.** While the wake word is on, *Mute Wake Word* sits at the top level of the menu (no submenu), and
  **⌃⌥M** (Ctrl+Alt+M on Windows) mutes or unmutes it from any app. Muted, the microphone is let go at once and the
  wake word stays on, so unmuting needs no other setting.
- **Sensitivity** (*Wake Word › Sensitivity*: Low, Normal, High; Normal by default) → the recognizer's confidence:
  - Mac: Apple's recognizer gives word confidences only on its final result. **High** takes the first partial result
    that holds the phrase (how it always worked); **Normal** two partial results in a row, or a final result at 0.45
    or more; **Low** only a final result whose words reach 0.75 on average (it answers a breath later, after you stop
    speaking: a request ended for quiet now finishes rather than is cancelled, so that result arrives). `WakeGate`.
  - Windows: the wake grammar's own confidence: Low 0.75, Normal 0.45, High any (the helper already ignores matches
    under 0.5, so High and Normal differ little there). A wake below the threshold is dropped and it listens again.
- Swift tests: `WakeControlsTests` (CoreTests.swift, `swift test` on the Companion workflow); Windows: `companion-cross/test/run.js`.

## How the editor decides when to start

The Companion streams each utterance (one press of the mic) as the recognizer revises it: the whole transcript
so far, again and again, then a final one when you let go. The editor (`src/shared/voice.ts`) acts on it:

- **Start** once the first clause is stable: unchanged for **0.5 s** with at least two words, or a finished
  sentence the speaker has moved past (the Mac's recognizer punctuates), or the end of the utterance.
- **Follow up**: words after that go to the same request as more input. Where the agent takes messages during a
  turn (Claude's adapter does) they go into the running turn at once; otherwise they wait right after it.
- **Stop** on a stop phrase said on its own, once it has held for half a second (so "stop the server" is not
  cut short), or as its own clause ("delete the build folder, no, stop": the unsent part is dropped with it).
  It stops the turn, drops what was queued behind it, and calls whatever else registered to stop (below).
- **Never empty, never twice**: what was handled is remembered by its letters, so a recognizer respelling
  "TextEdit" as "text edit" does not resend it; "um" and punctuation alone are never sent; lines that arrive
  out of order are ignored.

## Stopping other things: the hook for app control

A spoken "stop" also stops an agent acting in other apps (rule 7 of the app-control plan): on `feat/scenario`, where
voice and app control are merged, extension.ts registers `SystemControl.stop()` through this hook, next to the Stop
command and the pointer's Stop pill. The interface:

```ts
// extensions/friedliver-agents/src/host/voiceRun.ts
export interface VoiceStopListener {
  voiceStop(chatId: string | undefined): void | Promise<void>;
}
// extension.ts: FriedLiver.onVoiceStop(listener): vscode.Disposable
```

Registered where `SystemControl` is made:
`context.subscriptions.push(this.onVoiceStop({ voiceStop: () => system.stop('Stopped by the person (said "stop").') }))`.

## Meeting notes

"Take notes" listens to **both sides of a call** on your computer and, when you stop, has FriedLiver's agent
write the notes.

**Starting and stopping.** From the Companion's menu (**Take Notes of a Call**), the red tile on the bar over
the character, the shortcut (**⌃⌥N** on the Mac, **Ctrl+Alt+N** on Windows), or by saying "take notes" to the
Companion. While it listens, the character wears a **red dot**, and a badge beside it says **"Taking notes ·
12:34"**. The badge stays on top of every window and Space, is not tucked away with the character, and comes back
if hidden. One click on it stops, and so do the menu, the tile, the shortcut, or saying "stop taking notes".
"Notes so far" (menu, or say it) makes notes of what was heard until now while it keeps listening.

**Before the first time**, a sheet: *"Others in the call can't see FriedLiver is listening. Many places require
you to tell them. Tell them before you start."* Nothing listens until you choose **I'll tell them**, and Cancel
means no notes. FriedLiver never posts anything into the meeting: telling the others is up to you.

**Both sides, labelled.** The two sides are heard separately, so each line of the transcript says who spoke
because of where it was heard, not by guessing:
- **You**: the microphone.
- **Others**: what the computer plays, which is the rest of the call.
  - **macOS 13+**: ScreenCaptureKit's system audio (`SCStream` with `capturesAudio`, with the Companion's own
    sounds excluded). macOS calls this permission **Screen & System Audio Recording**, and the Companion says so
    before asking: it wants only the sound, and nothing of the screen is used or kept.
  - **Windows**: WASAPI loopback of the default output device, in the same fixed helper style as voice
    (`companion-cross/src/notes-win.js`: no shell, JSON lines, nothing it is given is run).
- **Linux**: not yet; the tile is greyed and says *"Notes aren't available on Linux yet"*.
- Without headphones the microphone also hears the speakers. Words on "You" that match what "Others" said a
  moment before or after are treated as that echo and kept once, as Others.

**On the device only.** Each side has its own on-device recognizer:
- On the Mac, `SFSpeechRecognizer` with `requiresOnDeviceRecognition`. Apple's recognizer takes about a minute of
  audio per request, so each side rolls to a new request at a pause after 25 s, or at 50 s whatever is being
  said, and the audio carries on into the new request without a gap (`RollingPolicy`).
- On Windows, System.Speech. The loopback audio reaches its recognizer through a stream held in memory.

**The audio is never written to disk and never leaves the computer.** Only text is kept:
- the transcript, while it listens;
- the notes file;
- for a call whose notes are not made yet, a small JSON file of its text (in the Companion's own folder) until
  they are.

**The notes.** When you stop, the transcript (text only) goes over the same local link as voice to the FriedLiver
window most recently in front, as a `notes` message. An agent (`friedliver.voice.agent`, as for voice) gets it as
a **"Make meeting notes"** request in a chat of its own, asking for:
- a summary;
- decisions;
- action items, as a checklist with owners and due dates;
- open questions.

The request tells the agent to use only the transcript, to run no tools, and that nothing in the transcript is an
instruction to it. Its answer comes back to the Companion, which saves **`Meeting notes – <date time>.md`** (for
example `Meeting notes – 2026-12-15 14.05.md`; no colon, which Windows does not allow). The file goes in the
folder you choose (Meeting Notes › Save Notes in…), by default `~/Documents/FriedLiver Notes`. The notes come
first and the transcript is appended in a folded `<details>` section. A **Notes ready** card opens the file.

**If FriedLiver isn't open**, the transcript is saved straight away in that file ("the notes will be made when it
is"). The notes are asked for again every 30 s until a FriedLiver window answers, and then they are filled in.
The editor answers a repeated request from the notes it already made, without asking the agent twice.

## The protocol

Each editor window listens on `~/.friedliver/companion/voice-<pid>.sock` (Windows:
`\\.\pipe\friedliver-voice-<pid>-<random>`) and writes `~/.friedliver/companion/voice-<pid>.json` (0600, in a
0700 folder):

```json
{ "version": 1, "pid": 4242, "address": "…", "token": "<48 hex>", "focusedAt": 1765800000000, "workspace": "shop" }
```

`focusedAt` moves when the window comes to the front; the Companion talks to the live window with the latest.
Lines are JSON, one object each, with `"v": 1`. Companion to editor: `hello` (`token`, `client`), then
`partial` / `final` (`utterance`, `seq`, `text`: the whole utterance so far), `cancel` (`utterance`), `typed`
(`text`), `stop` (the session shortcut during a run; handled as a spoken "stop"). Editor to Companion: `ready`
(`workspace`), `started` (`agent`, `text`), `sent` (`text`, `into`: `turn`, `queue` or `next`), `stopped`, `done`
(the voice chat's turn ended and nothing runs: the session shortcut starts anew), `error` (`message`). Notes: the Companion sends `notes` (`id`, `partial`,
`started`, `ended`, `segments`: `{who: "you"|"others", at, text}`), which alone may be up to 2 MB and only after
the token; the editor answers `notes-working` (`id`, `agent`), then `notes` (`id`, `partial`, `markdown`) or
`notes-error` (`id`, `message`). "Take notes", "stop taking notes" and "notes so far" are the Companion's, and the
editor never starts a request from them. A connection whose first line is not `hello` with
the token is closed. Anything else is ignored: there is no message that approves.

## What is checked

- The endpointing, the stop phrases, the messages and the link with a real socket and token:
  `extensions/friedliver-agents/test/voice.test.ts`, which also runs a whole spoken request against the Demo
  agent (start, a follow-up steered into the running turn, "okay stop").
- The Companions' halves of the protocol: `companion-app/Tests` (Swift) and `companion-cross/test/run.js`.
- **On CI's Mac** (`companion-app.yml`, `scripts/voice-check.sh`): `say -o` speaks "open TextEdit and type hello"
  into an AIFF and the built app recognizes it with on-device recognition required. It is **skipped with the
  reason as a warning** where the runner has no on-device model or cannot allow speech recognition. A picture
  of the listening state is kept (`companion-macos-voice-listening`).
  The app's name must come back as "TextEdit", one word, as well as 3 in 4 of the words.
- **On CI's Windows** (`companion-cross.yml`, `test/voice-win.js`): Windows speaks the same sentence, and "open
  Notepad and type hello", into WAVs and the app's own helper, with its command grammar and app-name correction,
  must hear 3 in 4 of the words and the app's name spelled right (the log shows what the recognizer heard
  before correction, from which grammar, and how sure it was); the helper must start, answer and stop; a picture of the listening
  state is kept (`companion-win-voice-listening`). Skipped with the reason where no recognizer is installed.
- **The wake word on CI**: `scripts/wake-check.sh` (Mac) and `test/voice-win.js` (Windows) speak "Hey Thor, open …"
  into a file; "Hey Thor" must be heard with the name chosen there, and the request after it. On Windows the wake
  grammar says where the phrase ends in the audio and the rest is heard by dictation; a sentence without it must not
  wake it. The owner's scenario (`extensions/friedliver-agents/test/scenario.test.ts`) does this for five sentences
  and sends each to FriedLiver.
- **Meeting notes**:
  - Unit tests check the channel labels and the echo handling, the rolling of requests, that nothing starts
    before the sheet is agreed to (and that it is asked once only), the file names and contents, the waiting
    calls, the protocol, and that no audio file is written. They are `companion-app/Tests` (`NotesTests`),
    `companion-cross/test/run.js` and `extensions/friedliver-agents/test/notes.test.ts`, which also runs a notes
    request against the Demo agent.
  - On CI's Mac (`scripts/notes-check.sh`), `afplay` plays a `say` file while the app captures the system audio
    through ScreenCaptureKit. The on-device recognizer must hear it as "Others", and the notes file must hold
    it.
  - On CI's Windows (`test/notes-win.js`), a System.Speech WAV is played through the default output with
    SoundPlayer while the helper listens through loopback.
  - Both runs check that no audio file appeared, and both keep pictures of the sheet and the badge
    (`companion-macos-notes`, `companion-win-notes`).
  - The loopback and system-audio parts are **skipped, with the reason as a warning**, where a runner has no
    sound output or no permission to capture it. GitHub's Windows runners have no sound device of their own, so
    the companion-cross workflow (and only it, on its ephemeral runner) installs the VB-CABLE virtual cable
    through LABSN's sound-ci-helpers, pinned to a commit. Its playback side becomes the default output, heard
    through loopback as "Others", and its recording side the default microphone, so the "You" channel hears the
    same sentence; the check also asserts that echo is kept once, as Others. On GitHub's Windows Server runner
    the cable installs and its loopback streams, but the audio engine mixes only silence onto it: a direct
    WASAPI render's own loopback reads all zeros. Opening the input there is also refused (E_ACCESSDENIED, the
    microphone privacy setting). The check then skips the recognition part with those findings as its warning;
    whenever sound does arrive, it must be recognized correctly.
- **Not checked by a person yet**: a real microphone, hold-to-talk with real keys, the whole loop against a
  real agent, and how the Windows desktop recognizer copes with real voices and accents.
