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
- **Linux**: the mic shows greyed out: "Voice isn't available on Linux yet".
- **Or say its name: "Hey FriedLiver"** — or any name you give it ("Hey Thor", "Hey IronMan"). Off until you turn
  it on: *Character › Wake Word* on a Mac, *Settings › Wake Word* on Windows, where *Name…* sets the name (one to
  three words). While it is on the Companion says "Listening for “Hey Thor”", the menu-bar icon (Mac) or the tray's
  tooltip (Windows) says so, and the system shows its own microphone-in-use indicator. Say the name, then what you
  want, as if you had clicked the mic; once that request is sent it listens for its name again. More words while the
  agent works go into that request, as for hold-to-talk. It pauses while you take notes of a call.

The request goes to the FriedLiver window that was in front most recently, to the agent in
`friedliver.voice.agent` (`auto`: the agent of the chat you used last, else Claude). It starts a chat of its
own, shown in the editor. More speech goes to that chat while it works, and for five minutes after; after that,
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

## How the editor decides when to start

The Companion streams each utterance (one press of the mic) as the recognizer revises it: the whole transcript
so far, again and again, then a final one when you let go. The editor (`src/shared/voice.ts`) acts on it:

- **Start** once the first clause is stable: unchanged for **1.2 s** with at least two words, or a finished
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
(`text`). Editor to Companion: `ready` (`workspace`), `started` (`agent`, `text`), `sent` (`text`, `into`:
`turn`, `queue` or `next`), `stopped`, `error` (`message`). A connection whose first line is not `hello` with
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
- **Not checked by a person yet**: a real microphone, hold-to-talk with real keys, the whole loop against a
  real agent, and how the Windows desktop recognizer copes with real voices and accents.
