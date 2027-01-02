# Voice: talk to FriedLiver through the Companion

You say what you want, and the agent starts on it while you are still talking. The model is OpenAI's
Skydive (see [APP-CONTROL-PLAN.md](https://github.com/MrArun005/FriedLiver-Code/blob/feat/app-control/docs/APP-CONTROL-PLAN.md),
"The model: Skydive"): "open TextEdit and type hello… and then save it as notes" starts on TextEdit after the
first clause and gets "and then save it as notes" as more for the same request.

## Setting up Maya from FriedLiver

- **The Maya item** on the left of the status bar says how she is: **Maya** with a filled mic when a Companion is
  running and linked to this window, **Maya** with an outlined mic when she is installed, **Get Maya** when she is not
  found, and **· hands-free** after it when hands-free is on. *Linked* means the Companion is connected to this
  window: it connects when it first passes words on, to the window most recently in front, so one that was started
  but not talked to yet (or talks to another window) shows as installed. Turn the item off with
  `friedliver.maya.statusBar`.
- **Click it** for Maya's menu: **Open Maya** (or **Get Maya**), **Turn On Hands-Free** or **Turn Off Hands-Free**,
  **Set Hands-Free Spending Limit…** and **Set Up App Control**. The hands-free entries run the same commands as the
  Command Palette, so turning it on still asks on its confirmation first.
- **Command Palette:** **FriedLiver: Open Maya** and **FriedLiver: Maya and Hands-Free…** do the same. Agents &
  Accounts has a **Maya and hands-free…** link beside *Check permissions*.
- **Open Maya:** when she is linked to this window it only says where she is (her orb at the top of the screen on
  Windows and Linux, her icon in the menu bar on the Mac); when she is installed it starts her; when she is not
  found it says what she is and offers **Get Maya**, the Companion's releases page.
- **The setup's try-it step** shows **Open Maya**, **Get Maya** or **Maya is running ✓**, and **Turn on hands-free**
  (or **Hands-free is on ✓**). That button asks the editor to run Turn On Hands-Free, whose confirmation still asks.

Where FriedLiver looks for her (only these places, from what each installer does; it starts only these):

| System | Where | From |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%\Programs\friedliver-companion\FriedLiver Companion.exe` | The Setup .exe: a per-user install named after the package, the program after the product (`companion-cross/package.json`). A folder picked with the setup's `/D` switch is not found. |
| Mac | `/Applications/Companion.app` or `~/Applications/Companion.app`, whose Info.plist carries `dev.friedliver.companion` | `Companion-macos.zip` holds `Companion.app` (`companion-app/scripts/bundle.sh`). Anywhere else, Open Maya asks macOS for that id (`open -b`). |
| Linux | `/opt/FriedLiver Companion/friedliver-companion`, or `/usr/bin/friedliver-companion` | The .deb. An .AppImage can be anywhere and is not found: start it yourself. |

## Maya at the top on Windows and Linux

`companion-cross/src/island.html` (its decisions in the page's `island-logic` block, checked by
`companion-cross/test/island-renderer.js`), states in `src/island.js`, the window in `src/main.js`.

- **Idle** it is only the five bars: no "ready" line; their tooltip says how to start her. The **×** shows on hover,
  keyboard focus, while you type and while she is busy. Under the pointer (or with **Tab** on the bars, while she is
  not busy; a click that focuses them does not) the **type box** fades in under the bars (180 ms, none with reduced
  motion) and stays open while the pointer crosses the gap. The line under it shows only when there
  is something to say: muted, voice off, a note, what she hears or does, and **Done** for 2.5 s once a request that
  ran is answered or finished (`island.ackAfter`, `island.ackNow`).
- **Click** the bars to talk; **drag** them to move her (kept on the screen, with room under her for the box and the
  line); **type** and press **Return**. A send is sent once: the box waits for FriedLiver to take it, keeps the draft
  if it could not, and once it did clears it and collapses. **Escape** collapses the box even with the pointer on it
  and **discards the draft**; **Escape twice** (within 0.6 s) stops her, as **×** does. **×** stops her and discards
  the draft too. After any of these a fresh move of the pointer on the bars (or coming back onto them) opens the box
  again, empty. An input method's own Return and Escape (while it composes) are left to it. Clicking another app, or
  something new beginning while you type (she starts hearing you, work starts from idle, or a request needs you),
  closes the box and keeps the draft for when it opens again; what Stop itself leads to (a task still working, her
  "Stopped.") does not. With the helper hidden, **Ctrl+Alt+T** (Windows) while she listens moves what she heard into
  the box.
- **While she works**, the box takes corrections and follow-ups (*Add to it or correct it…*): the editor adds them to
  the running request or queues them after the step, as typed words always went. Stop on the bars opens the box for a
  follow-up, and the stopped task's late progress leaves it open. A new request that needs you (or another question
  while one waits) takes priority: the box collapses and the request shows on the line, with **Answer**; your draft
  waits in the box; a paused task with **Resume**; a click (or Enter on the line)
  brings FriedLiver forward, where it is answered or resumed. The Companion approves nothing.
- **While FriedLiver starts** (none was open), a typed request waits for it: the box says *Sending…* and keeps the
  draft until FriedLiver has it (written to it once it listens), and keeps it with "Not sent: FriedLiver did not
  start…" if it does not. **Stop**, **×**, **Escape twice** and the session shortcut drop whatever waits, said or
  typed, so none of it runs once FriedLiver comes up (`voice-link.js` `dropHeld`, `deliver`).
- **FriedLiver has it** means FriedLiver said so: a typed request carries an `id`, and FriedLiver answers `got` with it
  as soon as its voice handling took the words (`host/voiceLink.ts`). Only then does the draft go. Written but not
  answered within 8 s, the draft stays with "Not sent: FriedLiver didn't answer…". An older FriedLiver, whose `ready`
  has no `acks`, never answers `got`: there a typed request counts as sent once it is written, as before
  (`voice-link.js` `writeAcked`).
- On **Linux** the window cannot hear the pointer while it lets clicks through, so it is cut to the orb, the box and
  the line instead (`setShape`). Not yet tried on a real Linux desktop.

## Maya on the Mac

- **Maya is the voice button at the top** of the screen (`companion-app/Sources/Companion/OrbPanel.swift`, its states
  in `CompanionCore/Orb.swift`), the same design as on Windows: a small dark rounded button with five voice bars (mint
  and moving while she listens or talks). Under the pointer the bars give way to what a click does: play (talk, no name
  needed) or, while she listens, the stop square. While she works it is the stop square with a short line travelling
  along its bottom; amber when a task needs you; an outlined square while paused; a faded play while muted or with
  voice off. The stop square stops her and every request voice started, and opens the type box. A **×** at its top left
  stops her at once and throws the draft away; it shows under the pointer, while you type and while she is busy.
  **Idle** with nothing to say it is only the bars: no "ready" line. The line under it, with a coloured dot, shows only
  when there is something to say: "muted", voice off, a note (one longer than a line wraps to two), listening and the
  words as she hears them, what she is doing, a task that needs you with **Answer**, a paused one with **Resume**, and
  **Done** in mint for 2.5 s once she is idle after a request voice started was answered or finished (a task in the
  editor that finished says so the same way: "Claude finished: …") (`Orb.ackAfter`, `Orb.ackNow`; a new request, a
  stop or an error drop it). Her working ends once the answer is said, as on Windows (`Orb.workingAfter`, the
  editor says a finished request's line before its `done`), so **Done** shows as soon as she has said it; the session
  shortcut still counts the request as running until `done` (`VoiceSession.running`). While a task is working,
  queued, paused or needs you, a click on the line brings the editor forward, where it is answered or resumed; the
  Companion approves nothing. A task working on screen says what it does there instead of "Working on it" ("Looking it
  up in docs.python.org…", "Back to …": the feed's `doing`), while it is the only one working. The bars follow the
  microphone, each by its own weight, while she hears you (`Orb.barScales`).
- **The type box** fades in under the button with the pointer on it (0.18 s, at once with Reduce Motion), also while
  she works, waits, is paused or talks (not while she hears you), and stays while the pointer crosses the gap (0.18 s);
  the line moves under it. Idle it says **Ask Maya…**; mid-task **Add to it or correct it…** (the editor adds the words
  to the running request or queues them after the step), paused **Say how to go on…**. Click into it and type; Return
  sends it once, and the words stay in the box until FriedLiver has the line: meanwhile they cannot be changed, send is
  grey and the line says *Sending…* (not while she hears you, or a task needs you or is paused) (`Orb.chip`
  `sending`); not sent, they stay for another try and the line says "Not sent…". **Escape** closes the box even with
  the pointer on it and throws the draft away; **Escape twice** (within 0.6 s, `Orb.secondEscape`) stops her, as the
  **×** does. For those 0.6 s after the first Escape the panel keeps the keyboard it already had while you typed, with
  nothing in it taking keys, then hands it back to the app you were in; any other key, or a click in another app, hands
  it back at once. Only keys sent to the panel are looked at (a local event monitor, never one over other apps), and a
  held-down Escape's repeats do not count as a second. The box stays
  shut while the pointer rests there, and a fresh move over the button (or leaving and coming back) opens it again.
  While you type the button never looks idle: amber while a task needs you, the working line while she works (a click
  on it still talks instead). A task that newly needs you (or a different request), her starting to hear you, or a
  request starting while she was idle closes the box, keeps it shut under the pointer and shows on the line; the draft
  stays in the box for when it opens again. Late progress of the work, an answer said aloud and what a stop leaves
  behind do not close the box the stop opened (`Orb.closesTypeBox`). For 30 seconds after a stop she does not start
  listening again by herself.
- **VoiceOver** hears what she is doing as it changes, not each word as it is heard (`Orb.spoken`); the line is a button
  when it leads somewhere ("… Answer in FriedLiver"). The panel takes the keyboard only while you type in its box (and
  0.6 s after an Escape there), so there is no keyboard focus on the button (Windows has it).
- **Drag** the button anywhere: it is kept on the screen under it with room below for the box and the line, only its
  see-through sides past the edges (`Orb.dragged`, `Orb.clampTo`); it stays there until menu bar › **Put Maya Back at
  the Top**. Clicks outside its shapes go to the app below.
- **Show the Helper (capture, copy, read)**, in the menu bar (Windows and Linux: the tray's *Helper* menu), is off
  unless you tick it: the helper is a small character for the tools (capture, copy, the shelf, reading aloud); hidden,
  what it would have said shows on the line under the orb. Its look is only a look: the wake word is always **Maya**,
  whatever the look and whether it shows. With it hidden the menu bar's submenu is called *Maya* (*Maya › Voice
  Shortcut*, *Maya › Wake Word*); shown, *Helper*. It replaces *Only Maya (Hide the Character)*, kept in the same
  setting, so a Companion that had Only Maya turned off still shows the helper.
- **Set Up Maya…** is the menu bar's first item: the microphone and speech recognition with their live state, the wake
  word with her name, Accurate Speech (with its download), Show the Helper, and **Open FriedLiver's setup**. It opens by
  itself on the first launch and on any launch while the microphone or speech recognition is not allowed, or the wake
  word is off with no talk shortcut; at most once a launch, and never while you are talking to her. It opens centred
  on the screen, lower when that would put it under Maya's button.
- **Maya's own voice on the Mac.** *Voice › Maya* speaks with the voice Windows and Linux use (Kokoro-82M, af_heart),
  made on the Mac, for the editor's answers and Apple Intelligence's replies alike. ONNX Runtime's library is built for
  macOS 14, so on macOS 13 she is not offered. The parts:
  - **The pronouncer**, ported to Swift rule for rule (`CompanionCore/Maya.swift`, `MayaLexicon.swift`,
    `MayaRules.swift`, from `companion-cross/src/maya-g2p.js`, `maya-rules.js`, `maya.js`), pinned to the
    JavaScript's output by `Tests/CompanionCoreTests/MayaTests.swift`.
  - **The model runner** (`Companion/OnnxMaya.swift`): Microsoft's ONNX Runtime 1.32.0 for macOS arm64, the library
    from the official release archive, opened with `dlopen` and called through its C API (`OrtGetApiBase` →
    `GetApi(32)`; the places of the functions used are in `CompanionCore/MayaRuntime.swift` `OrtTable`, counted in that
    release's `include/onnxruntime_c_api.h`). The session is made as `maya.js` makes it: the CPU, basic graph
    optimisation, no memory arena, at most 6 threads; inputs `input_ids` int64 [1, n], `style` float32 [1, 256],
    `speed` float32 [1]; output `waveform`, float32 at 24 kHz. It is opened at the first reply and let go after 5
    minutes without one (`MayaIdle`), as on Windows and Linux.
  - **The download, on first use** (`Companion/MayaInstaller.swift`): picking *Voice › Maya* fetches ONNX Runtime's
    archive, the model, the voice and misaki's two dictionaries, 209 MB in all, over HTTPS from pinned URLs (`MayaFiles`,
    `MayaRuntime`) into `~/Library/Application Support/FriedLiver Companion/maya`. Each is kept only when its size and
    SHA-256 match. The menu item reads *Downloading Maya's voice… 34%* while it runs (the helper says it too). From the
    archive only `libonnxruntime.1.32.0.dylib` and `LICENSE` are taken, by `/usr/bin/tar` with an argument list (no
    shell) into a new folder inside hers; that folder must hold only regular files and folders, nothing outside it, and
    the library must match its own pinned SHA-256 before it is moved into place. The archive is not kept. At every
    launch after, the files are checked by SHA-256 and loaded without downloading anything.
  - **Playback** (`Companion/MayaSpeaker.swift`): a reply is made one sentence or clause at a time and each piece plays
    on an AVAudioEngine node as soon as it is made. Stop, ×, Escape twice and barge-in stop her at once
    (`VoiceSpeaker.stop`). The end of a reply (what continuous voice chat listens again after) comes once every piece has been made and played,
    also when the last piece failed (`MayaPlayback`). When none of it was heard, the system voice says it. When the sound
    output changes while she talks (headphones in or out), the reply ends there. The engine is paused between replies.
  - **Which voice speaks** (`VoiceDefault`): the one picked in *Voice*; with none picked, Maya once her voice has
    loaded and made a first word, otherwise Jarvis as before. A pick is kept: someone who chose the System Voice keeps
    it. When the download, the check or the load fails, the system voice speaks and the helper says why in plain words.
  - **Signing.** ONNX Runtime's library is signed only by its linker (ad hoc, no Team ID), read from its Mach-O
    code-signature blob. The Companion is signed without the hardened runtime (`scripts/bundle.sh` passes no
    `--options runtime` and no entitlements), so macOS does not apply library validation to it and `dlopen` of that
    library is allowed. If the app is ever signed with the hardened runtime, this needs
    `com.apple.security.cs.disable-library-validation` or ONNX Runtime signed with the app's own identity.

## Using it

- **Hold the shortcut and talk; let go to send.** **⌥Space** on a Mac, **Ctrl+Alt+Space** on Windows. Both can
  be changed or turned off (Mac: *Character › Voice Shortcut*; Windows: *Settings › Hold to Talk*). A quick
  tap instead of a hold keeps it listening hands-free.
- **Or click the mic**, the first button on the bar over the character (it shows when the pointer rests on
  it). Click it, or the character, again when you are done; it also stops by itself when you stop talking: on a
  Mac 1.5 seconds after your voice stops, or 3 seconds while what you said is left hanging ("Hi, please open…"),
  and sooner with Accurate Speech once it hears a finished sentence ([When the Mac stops listening](#when-the-mac-stops-listening));
  on Windows 2.5 seconds after the last words heard, sooner with whisper (see Accurate speech below).
- While it listens the character wears a blue ring that moves with your voice, and a panel over its head shows
  the words as they are heard, then what the editor did with them ("Claude is on it: …", "Added to the running
  request", "Stopped").
- **Say "stop"** (or "cancel", "stop that", "never mind") on its own to stop the request. "Stop the dev server"
  is a request, not a stop.
- **Type as well.** The panel has a field: what you type there goes to the same request as what you say. The
  chat itself is an ordinary FriedLiver chat, so you can type into it in the editor too.
- **Esc or ×** drops what was not sent yet and closes the panel.
- **It answers aloud.** With *Speak Replies* (on unless you turn it off: *Character › Wake Word* on a Mac,
  *Settings › Wake Word* on Windows), the Companion says a short answer aloud (on a Mac in the voice
  picked under *Voice*): "Claude is on it.", "Stopped.", "Done." with the first sentence of the agent's answer when the request is finished, what a named
  agent tells you, and errors. It never reads your request back, never talks while the mic listens, and stops as soon
  as you talk.
- **It keeps listening: a conversation.** With the wake word on, once you have said the name you can keep talking
  with no name and no click. As soon as a request is sent it listens for the next one, while the agent works; when
  an answer is said it pauses the mic for it, then listens again. It ends after the quiet you choose under *Keep
  Listening* (next to Speak Replies: 10 s, 30 s, 1 or 2 minutes of quiet; *Off* asks for the name each time). Unless
  you change it, that is 30 seconds, on Windows and on a Mac (it was 2 minutes). It also
  ends when you say **"that's all"**, "thanks, bye", "stop listening", "I'm done" or just "thanks": those words are
  never sent to an agent. Then the wake word listens for the name again. While you are talking it never speaks over
  you: the answer only shows. Each listening still ends after two minutes at most.
- **Only what is said to it goes.** Without the name, the mic also hears the room, so the words it
  hears in a conversation must sound like a request before anything is sent: something to do ("make it blue", "and
  now open Chrome", "scroll down", "undo"), a stop ("stop", "cancel that", "never mind"), a question ("what time is
  it?", "can you make it bigger"), or a word on what was just done ("that didn't work", "it's still red"). Bits of
  other people's talk ("that no one", "atlanta and"), or a lone "yeah" or "okay", are dropped and never reach an
  agent; the panel says so ("Not sent: … didn't sound like a request. Still listening…") and it keeps listening for
  the rest of the time it had, without starting that time again, so a talking room cannot keep the mic open (when
  that time is already up, the conversation ends as it does after quiet). When
  the answer it just said was a question, whatever you say next is taken as your answer. Say the name ("Hey Maya,
  the blue one") and it always goes, whatever it sounds like. With Windows' own recognizer, words it was very unsure
  of (below 30%) are dropped too; the more accurate speech (whisper) gives no such number, and neither does the Mac's
  listener as it is used (it reads only the words). The rules are in `companion-cross/src/followUp.js` on Windows and,
  the same rules with the same words, in `companion-app/Sources/CompanionCore/FollowUp.swift` on a Mac.
- **One session, by voice or typing.** **⌃⌥T** (Ctrl+Alt+T on Windows, **Ctrl+Alt+Y** on Linux, changeable under *Settings › Switch Voice ⇄ Typing*; also *Switch Voice ⇄ Typing* in the menu)
  switches the Companion between listening and its typing field in the same session: from listening, what was heard
  and not yet sent goes into the field to edit (never words the editor already took), and the keyboard goes to it;
  from typing, it listens again with the typed draft as the start of what you say.
- **One draft** (Windows, Linux). The panel's typing field and Maya's type box at the top hold the same draft, kept by the Companion
  (`main.js` `setDraft`): typed in one, it is in the other; switched to typing, what you typed comes first and what
  was heard and not sent after it (`voice.switchDraft`), also when her name woke her meanwhile. Going to voice (the
  switch, *Talk instead* on the box, ⌃⌥F) starts what you say with it and does not empty it: a start that does not
  happen (FriedLiver not installed, Linux's speech model not here yet), Stop, or a click elsewhere leaves it where it
  was. It is emptied only when FriedLiver took a typed send, when a spoken request that began with it was sent
  (`voice.sentWithDraft`; changed while she listened, it stays), or by **Escape** or **×** on the box or the panel. A
  send from the panel keeps its words in the field until FriedLiver has them, as the box does, and gives them back
  with "Not sent: …" if not. Checked by `test/run.js` and `test/island-renderer.js`; not yet seen on a real desktop.
- **The same shortcut starts and stops.** **⌃⌥F** (Ctrl+Alt+F; also *Start a Session* in the menu) opens the panel
  and listens; pressed again while it listens, it sends; pressed again while the request runs, it stops it, as
  saying "stop" does (Skydive's same-shortcut stop).
- **Linux**: click Maya at the top (or *Talk to FriedLiver* in the tray menu), or press **Ctrl+Alt+Space**, and say
  what to do; it is sent when you stop talking (the same 300 ms pause and 1.5 s quiet as on Windows), or press the
  shortcut again. Or turn on *Settings › Wake Word* and say "Hey Maya": there whisper hears her name too, which
  means what is said near the computer is turned into text on it while the wake word listens
  ([The wake word on Linux](#the-wake-word-on-linux)). On Linux it is **off until you turn it on**, for now: the
  setup's row starts unticked, and the menu says *Works best as “Hey Maya” on Linux for now*. Heard by whisper.cpp only, so the speech model must be
  downloaded first (the first click, or turning the wake word on, starts that). See [Voice on Linux](#voice-on-linux):
  **not yet tried on a real Linux desktop or microphone.**
- **Or say her name: "Hey Maya"**. Maya is the only name the Companion answers to: no other name, and never the
  helper's look (the *Name…* and *Answer to “Maya”* items are gone; a name set by an older version is not read). Off
  until you turn it on: *Maya › Wake Word* (or *Helper › Wake Word*) on a Mac, *Settings › Wake Word* on Windows and
  Linux. While it is on the Companion says "Listening for “Hey Maya”", the menu-bar icon (Mac) or the tray's
  tooltip (Windows, Linux) says so, and the system shows its own microphone-in-use indicator (where the desktop has one). Say the name, then what you
  want, as if you had clicked the mic; once that request is sent it listens for its name again. More words while the
  agent works go into that request, as for hold-to-talk. It pauses while you take notes of a call.
- **Things it does itself (Windows, Linux).** "Set a timer for 5 minutes", "cancel the timer", "pause the music",
  "play music", "next song", "go back a song", "clear the shelf": done by the Companion at once and said back, never sent
  to an agent, and the conversation goes on (`companion-cross/src/own-commands.js`). Only when the whole thing said is
  the command: "add a timer to the React app" or "skip the tests" still go to the agent. The music is Windows' own
  media session (what the volume flyout shows: Play, Pause, Next, Previous, so "pause" never starts music; "Nothing
  is playing" when no player has one), MPRIS on Linux. Timers by voice run 1 minute to 3 hours.
- **Or just her name: "Maya, open Notepad"**, and "Maya, Maya, open Notepad" too: always on (the *Name Alone* switch
  is gone; it was off by default). Her name wakes her without "Hey" only as the first thing you say: "I told Maya about
  it" does not wake her. Said twice or more at the start ("Maya, Maya", "Maya, hey Maya"), it wakes her once and the
  request is what follows the last "Maya"; "Maya" alone wakes her and she listens for the request. A named agent's
  name (4 letters or more) wakes it alone in the same way. On Windows the name alone must be heard more surely than
  "Hey Maya" (Low 0.8, Normal 0.6, High 0.5, against 0.75 / 0.45 / any: `wake-controls.js` BARE_THRESHOLDS); the Mac
  has one gate for both (`WakeGate`: the words' mean confidence on a final result, or partials in a row by
  sensitivity), so it does not ask more of the name alone. *Fewer False Wakes* is off unless you choose it, as it was
  before whenever the name alone was on (on CI's runner a name alone did not wake it with both). "Hey Maya" keeps
  working.

The request goes to the FriedLiver window that was in front most recently, to the agent in
`friedliver.voice.agent` (`auto`: the agent of the chat you used last, else Claude), on the model in
`friedliver.voice.model` (a new typed chat that begins with a plain computer task uses it too, unless you chose a model for new chats): `fast` by default, the agent's quick model (Claude: Haiku, else Sonnet; Gemini and Antigravity: Flash;
Codex keeps its default), so clicks and keys come quickly; `default` keeps the agent's own model, or name one
(`opus`). With `fast`, a request that is thinking work (making or fixing software: "make a tic-tac-toe game",
"fix the login bug", "refactor the API") starts on the agent's own model instead: quick hands for opening, clicking,
searching and drawing, the bigger brain for building. Chats a voice chat hands work to, such as named agents, keep their own models. It starts a chat of its
own, shown in the editor. More speech goes to that chat while it works (into the running turn where the agent takes
that, else queued; during an app-control step, at that step's redirect), and for twelve hours after, also when FriedLiver was closed in between; after that, or once you say
"new chat", a request starts a new chat. The chat starts with your usual approval level for that agent (Ask unless you changed it); voice never
raises it, and nothing on this channel can approve an edit or a command. The one exception is **hands-free**
(`friedliver.system.handsFree`, [SYSTEM-CONTROL.md](SYSTEM-CONTROL.md#hands-free-friedliversystemhandsfree)): turned on
with a click, never by voice, it starts voice chats on Full auto; what always asks still asks, on screen.

**No FriedLiver window open (Mac).** The Companion starts FriedLiver in the background: hidden, not brought forward,
not added to recent items. The panel says "Starting FriedLiver…"; what you say or type meanwhile is held, in order,
and sent once the editor listens (up to 30 seconds; after that it is dropped and the Companion says so). A stop from
the orb (its stop square or ×) drops what is held, so none of it starts a request once the editor listens; a typed line
counts as sent only once it is written to the editor (`VoiceLinkClient.send`'s `done`). Just before
it starts FriedLiver, the Companion writes `~/.friedliver/companion/start-hidden` (`{"at": <ms>}`, mode 0600). The
window that starts next takes that note once and deletes it: it opens no Setup or Welcome page, and voice chats are
not brought forward, until you bring the window forward yourself. A note older than 60 seconds, from the future, larger
than 1 KB or a link is ignored and deleted. The note only keeps pages from opening; it cannot approve, start or change
anything. **On Windows and Linux** a FriedLiver that can be started with no window is started so ([Only Maya](#only-maya));
an older one through its `friedliver://open` link with the same note, and its window shows.

## Only Maya

Starting Maya is enough: FriedLiver works behind her, with no window, until you ask to see it.

**No window.** Three seconds after she starts, Maya starts FriedLiver with `--behind-maya` (`companion-cross/src/behind.js`; the
Mac: `VoiceLinkClient.swift`). Its window works and is on no screen, in no taskbar and, on the Mac, has no icon in the Dock
(`patches/0250-start-behind-maya.patch`). It shows when somebody asks for it: *Open FriedLiver* in her menu, a chat on her
island, a `friedliver://` link, or starting FriedLiver as usual (that shows this window, not a second one). Only a FriedLiver
that says it can is started so (`behindMaya` in its extension's `package.json`); an older one as before. *Keep FriedLiver
Running Behind Me* in her menu turns it off. A FriedLiver nobody ever saw ends by itself when she has been gone for a
minute and nothing runs (`host/startHidden.ts` LeftBehind). Closing the window of one that was shown ends FriedLiver, as
always; she starts it again at your next word.

**A card.** When something needs your yes, the chat it is in opens in a small window under her, above the others, without
taking the keyboard, and she says what it is about (`host/cardBeside.ts`). It is the card as FriedLiver always draws it, with
everything on it, and it closes a moment after your answer.

*How another program is kept from answering it.* Maya does not draw the card and her link cannot answer one: there is no
message for it (`test/cardBeside.test.ts`). The window is FriedLiver's own, and the click goes from its page to FriedLiver
inside its own process, to the same check as ever (`host/authority.ts`: this one step, once, as it was shown, refused if
anything changed). So a program that reads the link's token from the disk, as any program of yours can, gains nothing by
it: a spoken or sent "yes" only says where to click. What stays as it was: a program that may move your mouse can click
there, as it can on any window. Windows and X11 let every program of yours do that, the Mac only those you allowed.

**A crash.** What voice's work does is written down as it goes, in `~/.friedliver/journal`, for your user only: what you asked and
FriedLiver's own words for each step, never what was typed (`host/journal.ts`). A step that cannot be taken back is on the
disk before it is begun, or it is not begun. The file is emptied when the request is over. FriedLiver closed by you takes
its link file away; ended in any other way it leaves it. Then Maya starts it again, at most 3 times in 10 minutes, and it
says what was done, and first of all what may have gone through. **Nothing is done again by itself.** Where such a step was
under way, the next one in the same app or on the same site that cannot be taken back asks on a card until you answered one: "This may already be done: at 14:03, …. Look there first."
On Full auto there is no card more: that step is refused once with the same words, so the agent looks before it does it
again. A payment asks as always, and its card says so too.

A window of its own is neither opened again nor remembered in a run Maya started, so a card's does not come back empty.

**Measured** (2026-12-25, `companion-cross/test/only-maya/linux.sh`: a real build on CI's Linux, spoken clips through a
virtual sound device, a scripted agent in the AI's place; two runs, all right in both, the times of the second). FriedLiver
listened 8.0 s after Maya's start, with no window. A note was written in Mousepad 4.1 s after the words. A send waited on the card; a
spoken "yes" sent nothing; the click sent it once, after 0.2 s. Killed right after the next click, it was back in 4.4 s, said
what may have gone through, sent nothing again, and the same send asked for again waited on a card that says so. Killed once more, a
minute into that card, it came back with no window. Idle, the two together took 7 % of a core and 1054 MB (what their
processes share counted once). Windows and the Mac (`behind-live.js`, no voice): listening after 4.7 s and 5.5 s, no window, no
Dock icon, back after a kill in 3.9 s and 4.6 s.

**Not there yet:**
- A step an agent does by its own commands or its own tools (not FriedLiver's) is not written down.
- The journal does not know whether the step worked, only that it was begun: Maya asks you to look.
- The agent is not told by itself what was under way: it hears it when its step is refused or asked about.
- One engine for each person, which editor windows join, and FriedLiver staying when its window is closed.
- What it uses when idle is not brought down yet: 7 % of a core and 1 GB, on Linux.

## Privacy

- **The audio never leaves your computer and is never stored.** It goes from the microphone straight to the
  recognizer, in memory; nothing writes it to disk, and no file of it is kept anywhere.
- **Recognition is on the device only.** No API keys, no cloud service.
  - **macOS**: Apple's Speech framework with `requiresOnDeviceRecognition = true`. There is no fallback to
    Apple's servers: when the Mac has no on-device model for your language, the Companion says so (turning on
    Dictation once in System Settings › Keyboard downloads it). macOS asks once for **Microphone** and **Speech
    Recognition** for the Companion.
  - **Windows**: the wake word is heard by Windows' desktop speech recognizer (System.Speech, part of Windows);
    what you say after it, or while holding the shortcut, by **whisper.cpp** (MIT) with a small English model, on
    the CPU ([Accurate speech](#accurate-speech-on-windows-whispercpp)). Until the model is downloaded, or with
    Settings › Accurate Speech off, System.Speech hears the request too. `Windows.Media.SpeechRecognition` was not
    used: its free-form dictation goes through Microsoft's online speech service. The Web Speech API was not used
    either: in Electron it needs Google's servers and a key.
  - **Linux**: whisper.cpp only, the same model and program, from Chromium's own microphone input in memory
    ([Voice on Linux](#voice-on-linux)), her name too: with the wake word on (and not muted), what is said near the
    computer is turned into text on it, a stretch of speech at a time, to hear her name; nothing of it is kept or
    sent, and a stretch that is not her name is dropped at once ([The wake word on Linux](#the-wake-word-on-linux)).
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
- **Fewer False Wakes** (*Wake Word* menu, Windows, on by default). A grammar that small forces what it hears
  into the only phrase it knows: on one PC "Open the browser and search for the weather" came back as "okay Jarvis" at
  0.85, "Can you send me the report by tomorrow" as "hi Jarvis" at 0.68, and a minute of a spoken work update woke it
  too. With this on, dictation runs beside the wake grammar so ordinary speech is heard as itself (none of those woke
  it, nor a name mid-sentence), and a wake said in one breath counts from the wake grammar's early guess once it holds
  the name (SpeechHypothesized), or the phrase in dictation's words; where the name ends comes from hearing that
  utterance again with the wake grammar alone, the same 838 / 1057 / 1017 ms as without it. Why it is on by default:
  real people reading aloud (CMU ARCTIC, `companion-cross/test/voice-demo.js`) woke the wake grammar alone for 4 of 7
  speakers in 20 s each ("okay/hi/hey Jarvis" at 0.61-0.72), and none with this on; every one of 30 "Hey …" clips
  (a neural voice and Windows' two) woke it either way. An early guess counts from 0.2: real wakes were guessed at
  0.57-0.78 here and 0.30-0.50 on CI's runner, and ordinary speech never had a guess holding the name. It costs about 4 s to process a minute of speech
  against under 1 s (about 6% of one core while people talk near it, measured from recordings), the same in silence.
- **Linux** (`companion-cross/src/wake-linux.js`): Linux has no recognizer of its own to listen for a name, so it is
  whisper.cpp on each stretch of speech. [The wake word on Linux](#the-wake-word-on-linux) has the details and what is
  not known yet.
- **macOS** (`companion-app/Sources/Companion/WakeListener.swift`, `CompanionCore/Wake.swift`): macOS has no public
  keyword-spotting API ("Hey Siri" is not open to apps), so it is the on-device `SFSpeechRecognizer`
  (`requiresOnDeviceRecognition`) in rolling short requests, with the name as a contextual string. To keep the
  battery cost down it recognizes only while someone is speaking: the microphone's loudness is summed per buffer
  (cheap), a request starts with a second of audio from before the voice and ends after 2.5 s of quiet or 12 s, then
  a fresh one; once it has heard the name with words after it, it ends as a request does
  ([When the Mac stops listening](#when-the-mac-stops-listening)). In a quiet room nothing is recognized; while people talk near it, the Neural Engine runs the dictation
  model, roughly what dictation costs (a few percent of one core). That is why it is off unless you turn it on.
- Matching is on words, any case or accent, the last time the phrase was said: "Hey Maya, open Notes" gives
  "open Notes"; "Mayan ruins" and "hey mayan" do not wake it. On Linux, whisper writing "Pay Maya." for "Hey Maya."
  wakes it too, only as the first words and with the name ending there ("Pay Maya back tomorrow" does not). Her name as the first words heard counts too
  (`matchWake(text, name, bare)`, `Wake.match(_:name:bare:)`, always with bare for her), never a name mid-sentence;
  the name said again at once ("Maya, Maya", "Maya, hey Maya") is taken with the first, and whisper's words after the
  wake lose every repeat at the start too (`stripWake`, `WhisperModel.afterWake`). Windows' wake grammar takes the
  name once ("hey" optional when the name alone counts): allowed twice, it took a request's first words for the
  second name ("Hey Maya, open Notepad…" heard as "hey Maya Maya", cut after "Notepad"), so a repeat is taken off
  the words after the wake instead.

### The wake word's controls: indicator, mute, sensitivity

- **Always-visible indicator.** The Mac's menu-bar icon says whether the wake word listens (`CompanionCore/WakeControls.swift`
  `WakeIndicator`): a filled wave while it listens, a crossed-out mic while muted, an empty wave while the microphone is
  busy (a request, notes), the Companion figure when the wake word is off; its tooltip and VoiceOver label say the same
  in words. It follows the listener itself (`WakeListener.onState`), not only the setting. On Windows the tray's tooltip
  says it (`companion-cross/src/wake-controls.js`); on Linux too, with how her name is heard there and why it waits
  when the speech model is not here yet (`voice-linux.js` `trayWords`).
- **One-click mute.** On Windows and Linux the microphone on the orb, *Mute the Microphone* in the menu and Ctrl+Alt+M from any
  app close every microphone of hers ([Stop without her name](#stop-without-her-name)). On the Mac, while the wake word is on, *Mute Wake Word*
  sits at the top level of the menu (no submenu), and **⌃⌥M** mutes or unmutes it from any app. Muted, the microphone is let go at once and the
  wake word stays on, so unmuting needs no other setting.
- **Sensitivity** (*Wake Word › Sensitivity*: Low, Normal, High; Normal by default) → the recognizer's confidence:
  - Mac: Apple's recognizer gives word confidences only on its final result. **High** takes the first partial result
    that holds the phrase (how it always worked); **Normal** two partial results in a row, or a final result at 0.45
    or more; **Low** only a final result whose words reach 0.75 on average (it answers a breath later, after you stop
    speaking: a request ended for quiet now finishes rather than is cancelled, so that result arrives). `WakeGate`.
  - Windows: the wake grammar's own confidence: Low 0.75, Normal 0.45, High any (the helper already ignores matches
    under 0.5, so High and Normal differ little there). A wake below the threshold is dropped and it listens again.
  - Linux: thresholds of its own, on whisper's own probabilities: the mean of the wake phrase's words ("hey" and
    the name), each word as sure as its least sure token (`whisper-cli -ojf`'s per-token `p`). "Hey Maya": Low 0.6,
    Normal 0.45, High any; her name alone: Low 0.75, Normal 0.5, High 0.35 (`wake-controls.js`
    WHISPER_THRESHOLDS, WHISPER_BARE_THRESHOLDS). Set from the voice bench's Linux job (runs 50662978821,
    50707896109, 50709149890, 50775728823): "Hey Maya. Open Notes." 0.65–0.73, "Maya, open the terminal."
    0.91–0.96, "Maya, Maya, scroll down." 0.57–0.77 (Windows' bare Normal, 0.6, turned the 0.57 away). Normal
    passes each of those; the clips that should not wake her never matched her name, so no false wake has a
    measured confidence. One synthetic voice: **not measured on real voices**.
- Swift tests: `WakeControlsTests` (CoreTests.swift, `swift test` on the Companion workflow); Windows: `companion-cross/test/run.js`.

## Accurate speech on Windows: whisper.cpp

System.Speech's dictation misheard plain requests badly: CI's demo said "Hey Fox, make me a React counter app" and it
heard "But we are a tax counter at" (run 49832728382). On Windows the request is now transcribed by
[whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT), on the PC, CPU only (`companion-cross/src/whisper.js`,
`vad.js`, `voice-win.js`'s `WhisperListener`). The wake word stays with System.Speech: a grammar of only "hey <name>"
is cheap to keep listening and it hears it reliably (16 of 16 in the bench below).

- **The model** (`ggml-base.en-q8_0.bin`, 82 MB, English) is not in the installer. On first use it is downloaded once
  from Hugging Face (`huggingface.co/ggerganov/whisper.cpp`, pinned to commit `5359861c…`, so the bytes behind the
  URL cannot change) into the Companion's own folder (`%APPDATA%\FriedLiver Companion\whisper`). Its SHA-256 is
  pinned in `whisper.js`: the bytes are hashed as they arrive and a file of the wrong size or hash is deleted, never
  renamed into place; the model is hashed again before its first use in each run. Only HTTPS. The character's bubble
  shows the progress ("Getting the speech model: 40% of 82 MB"), and System.Speech hears requests until it is ready.
- **whisper-cli** is built from whisper.cpp's source at a pinned commit (v1.9.6, `96ec4d98…`) by
  `companion-cross/scripts/build-whisper.sh` in the same workflows that build the app (static, CPU only, AVX2; no
  other DLLs) and shipped as `resources\whisper\whisper-cli.exe`, with whisper.cpp's licence beside it.
- **No audio is stored.** The helper takes the microphone's samples with `waveIn` (16 kHz mono) and hands them to the
  app in memory; while the wake word listens the app keeps the last 8 s in memory only, so a request said in the
  same breath as "Hey Fox" is heard from its first word. The request's samples go to whisper-cli on its standard
  input (`-f -`), the text comes back on its standard output (`-of -`), and the samples are zeroed and dropped. No
  file is written; CI checks that no sound file appears anywhere in the temp folder or the user data.
- **Streaming feel: the words at the first pause.** The samples are watched as they come (energy, with a noise floor
  that follows the room). At the first **300 ms** of quiet after speech the words so far are transcribed at once.
  If you go on talking, that transcript is dropped and the whole is done again at the next pause; if you don't and
  whisper says the sentence is finished (it ends it with its mark), that is the final right away (*early final*),
  instead of after the 2.5 s of quiet that ended a hands-free request before. A finished thought without the mark
  waits for 1.5 s of quiet. A thought left hanging ("make me a", "Hi, please open.": it ends on a word more must
  follow, see [A pause in the middle of a request](#a-pause-in-the-middle-of-a-request)) is never an early final,
  even with the mark, and waits for **3 s** of quiet. Holding the shortcut, it is transcribed when you let go.
- **Hint words.** whisper is told what was "said just before" (`--prompt`, `whisper.prompt`), in this order: the
  Companion's own commands and a few names ("Open VS Code, Chrome, Notepad. Scroll down. Next tab. Pause the music.
  Next song. Set a timer for 5 minutes. React, Vite, npm."), then up to 12 installed apps (the Start menu's, the
  same list the editor opens apps from; the ones people name often first, `vocab.hintApps`), then the last two
  things said in the conversation (the request as the editor took it, Maya's answer; only from the last
  3 minutes, at most 160 bytes, kept in memory only), then the wake word ("Hey Maya."). whisper.cpp keeps only the
  **last 223 tokens** of a prompt (v1.9.6 `whisper_full_with_state`: `min(n_max_text_ctx, n_text_ctx / 2)`, less one
  for its own mark; `n_text_ctx` is 448 in both models' headers) and drops the start silently. Its tokenizer takes
  at least one byte a token, so the conversation and the name are kept within the prompt's last 223 bytes, which
  are always kept; the whole prompt is at most 480 bytes. The same app-name correction as before is applied after,
  so "React" is not "Rehact". Whether the conversation words help or hurt is not measured (whisper may repeat a
  prompt's words when the audio is unclear; unverified here).
- **Hearing: Fast, Better, Best** (Settings › Hearing, below Accurate Speech; saved as `hearing`; `whisper.HEARINGS`):

  | Choice | Model | whisper-cli | Notes |
  |---|---|---|---|
  | **Fast** (default) | base.en q8_0, 82 MB | `-bs 1 -bo 1`: one greedy guess | The model and arguments used before Hearing existed |
  | **Better** | base.en q8_0 | `-bs 5 -bo 5`: beam search, 5 guesses | More work per request, so slower; how much is not measured |
  | **Best** | small.en q5_1, 190 MB | `-bs 5 -bo 5` | Downloaded on first use; on CI's synthetic voice small.en (greedy) took about 4× as long as base.en q8_0 (2343 vs 549 ms) and was less accurate (4.2% vs 0.0%) |

  The other arguments are the same for all three (`-l en -nf -sns -ac …`, `--prompt`). In whisper-cli (v1.9.6
  `cli.cpp`) `-bs` over 1 picks beam search; `-bo` only counts when sampling above temperature 0, which `-nf`
  never does. A settings file without `hearing`, or with a value that is not one of the three, is Fast. Picking a
  choice whose model is not here downloads it exactly as on first use (pinned URL, HTTPS, SHA-256 checked as it comes
  and before use, progress in the bubble); meanwhile the model already here hears, with the choice's beam search, or
  System.Speech when there is none. A failed download is tried again after 10 minutes, or at once when a choice is
  picked again. The beam search takes effect from the next request; Better and Best allow 60 s per transcription
  instead of 30 s (a margin, not a measured figure). **Which one hears a real person best is not known yet**: that
  is what the voice check below measures.
- whisper-cli failing twice in a run puts the request back on System.Speech (picking a Hearing choice gives it
  another chance); Settings › Accurate Speech turns it off.

### Measured (CI's Windows runner, CPU only)

> **One synthetic voice only.** Every clip in this table is Piper's en_US-ljspeech-high: one neural US-English voice,
> generated audio at two fixed speeds with digital silence around it. No real person, no accent, no laptop microphone and no room noise is in it, so it
> chose the model for that voice; it says little about how well your voice is heard. The voice test demo
> (`test/voice-demo.js`) also has seven real speakers (CMU ARCTIC: US, Scottish, Canadian and Indian English), but
> theirs are sentences read for a speech corpus, not requests to an assistant, and their numbers are not in this
> document. The numbers were also taken with the prompt as it was then (the name first, no app list from the Start
> menu, no conversation). To measure your own voice, run the voice check (below).

`.github/workflows/voice-bench.yml` speaks the demo's three lines and five commands with Piper (en_US-ljspeech-high,
public domain), at two speeds, and hears each as the app does: System.Speech's wake grammar finds where "Hey Fox"
ends, then the rest is fed in 50 ms pieces through the endpointing to each recognizer
(`companion-cross/test/voice-bench.js`). Word error rate is on the request only; latency is from the end of the
speech to the words (the 300 ms pause plus whisper's time). Run 49881087575, 4 vCPUs (Xeon Platinum 8573C):

| Recognizer | WER | Exact (of 16) | End of speech → words, median / p90 | whisper alone, median |
|---|---|---|---|---|
| System.Speech dictation (before) | 79.4% | 0 | ≥ 2.5 s (waited out 2.5 s of quiet) | — |
| whisper.cpp tiny.en q5_1 (32 MB) | 32.7% | 7 | 685 / 1295 ms | 385 ms |
| whisper.cpp base.en q5_1 (60 MB) | 2.1% | 15 | 994 / 1017 ms | 694 ms |
| **whisper.cpp base.en q8_0 (82 MB), the one used** | **0.0%** | **16** | **849 / 870 ms** | **549 ms** |
| whisper.cpp small.en q5_1 (190 MB) | 4.2% | 14 | 2643 / 2722 ms | 2343 ms |

Piper's voice varies a little from run to run; the run before (49877590705) gave System.Speech 83.5%, base.en q5_1 and
q8_0 2.3% each (955 ms median for q8_0), small.en 4.4%. System.Speech heard "Make me a React counter app" as "But we
are a tax shelter at" and "Scroll down" as "Droll don't". base.en q8_0 is as accurate as q5_1 or better and faster on
this CPU; small.en is no more accurate here and three times slower; tiny.en is fast but misses a word in three to five.
**The early final** gives the agent the words a median 849 ms after you stop, against 2.5 s + 549 ms ≈ 3.0 s when
waiting out the quiet: about **2.2 s sooner**, with no transcript dropped on these clips (every final came at the
first pause after the request). On the real-desktop check (`test/whisper-win.js`, AMD EPYC, 4 vCPUs) the median was
935 ms.

### How to check how well Maya hears you

The table above is one synthetic voice. To compare Fast, Better and Best on **your** voice, microphone and room, run
the voice check on your own Windows PC (it is never run on CI):

```
cd companion-cross
node test/voice-check.js --bin "<the app's folder>\resources\whisper\whisper-cli.exe" --models "%APPDATA%\FriedLiver Companion\whisper"
```

1. It says what it will do and **asks before it records** (and before downloading any model). Answer `y` to go on.
2. It shows 8 short requests, one at a time ("Make me a React counter app.", "Scroll down.", …). Press Enter and say
   each in your normal voice; it stops after 1.5 s of quiet, or when you press Enter. Say nothing else meanwhile.
3. Each choice hears the same recordings exactly as the app would (`voice-win.js` `replay`: the endpointing, the
   prompt with your installed apps, the same whisper-cli arguments), and it prints what each heard and a table: word
   error rate (lower is better), sentences heard exactly, and the time from the end of your speech to the words.
4. At the end, on Ctrl+C or on an error it zeroes the recordings and deletes its temporary folder.

The sound is kept in the script's memory only: never written to disk, never uploaded. The only network use is
downloading a model that is not in the models folder (pinned, SHA-256 checked, as the app does). Options: `--n 12`
(sentences, up to 50), `--options fast,better` (fewer choices), `--name Maya` (the name in the prompt),
`--sentences <file>` (your own, one a line). Without `--models` the models go in the temporary folder and are
deleted at the end (82 MB + 190 MB downloaded each run); without `--bin` it looks where the app does
(`COMPANION_WHISPER_BIN`, or `vendor/whisper` after `scripts/build-whisper.sh`). Run it once in the quiet and
once with the usual noise around you, and pick the choice with the lowest error rate at a speed you can live with.

### The Companion's own ear (Windows, TinyASR)

Since 2026-12-31 the Windows Companion hears with its own microphone (Chromium's, as on Linux) and Telegram's TinyASR, both in the
installer (`companion-cross/src/ear.js`, `scripts/build-ear.sh`). Nothing of it needs PowerShell, Windows' recognizer or a
download: before, all three were needed, and on a computer that blocks PowerShell she heard nothing at all. The ear hears her name, shows
the words while they are still being said, and answers a plain "open YouTube" in about 50 ms; longer requests go to whisper, whose
base.en model is in the installer too. When whisper cannot run, the ear's own words are the request.

Measured on synthetic voices (Piper), 2026-12-31, on Linux: 59 of 60 spoken "Hey Maya …" / "Maya, …" woke her, and none of 180 other
sentences did. The spelling rules (`mend`) were written from the 16 the first run missed, on the same clips, so 59 is not a
blind number. Short commands in Indian and other accents, exactly as said, with hint words: "Hey Maya" 8 of 8, "Open WhatsApp" 8,
"Open YouTube" 7, "Open Gmail" 7, "Open Chrome" 6. `test/hears-file.js` says four things to the real app from a file, with PowerShell
off the path. Not tried yet: a real person at a real Windows microphone. Voice settings › Windows' Own Recognizer goes back to the old way.

### TinyASR, measured beside whisper

Telegram's [TinyASR](https://github.com/dkaraush/tinyasr) (Apache-2.0, about 32 MB a language pack, 75 languages) heard the same
clips as whisper.cpp in `.github/workflows/tinyasr-bench.yml` (`companion-cross/test/tinyasr-bench.js`), CPU only: the voice
bench's requests without "Hey Maya", spoken by Piper, and 60 clips each of real people reading English and Hindi (Google's
FLEURS test set). Share of all words wrong; Linux and Mac in run 52740005182, Windows in run 52744516926:

| Clips | whisper base.en (the app's) | whisper base | whisper small (190 MB) | TinyASR |
|---|---|---|---|---|
| 16 requests, hint words: Linux / Mac / Windows | **1.4 / 1.4 / 4.2%** | 9.7 / 9.7 / 11.1% | 5.6 / 5.6 / 5.6% | 13.9 / 13.9 / 6.9% |
| Real people, English | 10.8 / 10.8 / 11.1% | 20.1 / 19.8 / 19.6% | **9.9 / 9.9 / 9.9%** | 12.4 / 12.0 / 12.3% |
| Real people, Hindi | English only | over 100% | 68.5 / 75.4 / 68.7% | **13.6 / 13.7 / 12.7%** |
| Work for a request, median | 404 / 276 / 455 ms | 415 / 308 / 457 ms | 1969 / 1587 / 2137 ms | **39 / 35 / 45 ms** |

Heard live, TinyASR showed its first word about 0.6 s after speech began and gave its final about 0.55 s after a request ended
(about 2 s after a Hindi sentence). whisper base writes much Hindi in Latin letters, and all of that counts as wrong.
whisper's time includes starting it for each clip, as the app does; TinyASR was loaded once (about 0.2 s).

Read with care: the requests are eight sentences in one synthetic voice, said twice, and spoken anew for each run, so Windows'
differ a little from the others'; FLEURS is read sentences. No Hindi requests, no Hindi mixed with English, no laptop
microphone and no room noise were measured.

### On the Mac: an option

The same bench on CI's Mac (Apple M1, virtual, 3 CPUs; whole clips, "Hey Fox" taken off the text) measured the Mac
Companion's on-device `SFSpeechRecognizer` at **16.5% WER** (8 of 16 exact: "make me a red hack counter app", "run in
PM install", "now tested in Chrome") against **5.2%** for whisper.cpp base.en q8_0 (13 of 16; 576 ms median from the end
of the speech) and 3.1% for small.en q5_1 (2.5 s). That is clearly better, so the Mac offers it as an option,
**Wake Word › Accurate Speech (whisper.cpp)**, off by default: Apple's recognizer still streams the words while you
talk and hears the wake word, and when the request ends whisper.cpp gives the final words from the same audio
(`WhisperRunner.swift`, `CompanionCore/Whisper.swift`: the same pinned model, SHA-256 and arguments as Windows' Fast; the
model downloads once into `~/Library/Application Support/FriedLiver Companion/whisper` when you turn it on). The audio
for it is held in memory (16 kHz mono, at most two minutes), handed to whisper-cli on stdin and zeroed after; if
whisper fails, Apple's words are sent. whisper-cli is built from the pinned source by the same script and signed into
the app (`scripts/bundle.sh`).

### When the Mac stops listening

Hands-free (a click on the mic or on the character, the wake word, a follow-up), the Mac ends a request by the
**sound**, not by the recognizer's words: Apple's words arrive later than the voice, so "2.5 s since the last new
words" (how it ended before) waited longer than you did, and with Accurate Speech whisper's time came on top. Now
(`CompanionCore/Endpointer.swift`, fed from `VoiceListener.swift`'s microphone tap, decided in
`VoiceController.swift`'s `watchSilence`):

- The microphone's sound is converted to 16 kHz mono 16-bit, as it already was for whisper, and watched in 20 ms frames
  with the same rule and numbers as on Windows (`vad.js`): speech after 3 loud frames over an RMS of 300 or 3× a noise
  floor that follows the room; the speech is kept from 300 ms before it began. Nothing is stored: the endpointer only
  counts.
- Once words were heard, the request goes after **1.5 s of quiet** after your voice. While what you said so far is an
  unfinished thought ("Hi, please open…", "…the channel's most": one word, or a last word such as *the*, *to*,
  *and*, *please*, *open*, *most*, even after a full stop; `CompanionCore/Incomplete.swift`, a list meant to match the
  editor's and Windows'), it waits **3 s** of quiet instead, so a pause to think does not send half a request and start
  another.
- With Accurate Speech, at each **300 ms** pause the words so far go to whisper at once; if whisper ends them as a
  finished sentence (. ? or !, not an unfinished thought) and you have not gone on, that is the request then (the early
  final). If you go on, those words are dropped and the next pause has the whole. When the request ends, whisper's
  words from the last pause are used without transcribing again if nothing was said after them; otherwise only the
  speech (with a little before and after) is transcribed, not the quiet. Apple's final is no longer waited for first.
- Without Accurate Speech, when it ends Speech is told the audio is over (`endAudio`, `finish`) and its final words are
  sent (at most 2.5 s later; then the last words it gave).
- If the sound never reads as speech (a very quiet voice, a room louder than the threshold), it ends as before: 2.5 s
  after the last new words (3 s for an unfinished thought). Before any words: 8 s, or a follow-up's window. Never past
  two minutes. Holding the shortcut, letting go sends, as before.
- **By the wake word** ("Hey Maya, open Notes"; `WakeListener.swift`). How the name is found is unchanged: High takes
  the first result that holds it, Normal two in a row, Low only the final result with 0.75 confidence, and the name
  alone (*Name Alone*) as before. What changed is when that recognition ends once a result holds the name **with words
  after it**: the same endpointer runs on its sound, and it ends after 1.5 s of quiet (3 s for an unfinished thought)
  instead of 2.5 s; with no words after the name yet, it is still 2.5 s, or 12 s at most. That matters most for Low,
  which wakes only on that final result. The words heard with the name go first in the request, and the quiet after
  them counts from the wake word's last loud sound: said in one breath and then quiet, the request goes once that quiet
  reaches 1.5 s (3 s if unfinished). Before, the listener that takes over waited 8 s for words of its own before sending
  them. Talk on and it listens as above. With Accurate Speech, whisper hears only what that listener hears: the wake
  word's own audio is not kept, so the words said with the name are Apple's. If neither the sound nor Apple heard any
  speech after the name, whisper is not run on the quiet.

Not yet measured on a Mac with a real microphone: the numbers are Windows' (CI's bench, above), and the Mac's
microphone levels against the RMS 300 threshold are unverified.

## Voice on Linux

Linux has no System.Speech, so on Linux the request is heard by whisper.cpp alone, through the very same listener as
on Windows (`voice-win.js`'s `WhisperListener`: the endpointing in `vad.js`, the early final, the partial and final
events the panel, the orb, `followUp.js` and the editor link take). Only the microphone and the start differ
(`companion-cross/src/voice-linux.js`, `mic.html`, `preload-mic.js`):

- **The microphone is Chromium's own** (`getUserMedia` in a hidden window of the app's own), so nothing else has to be
  installed: no `arecord`, `parec` or `pw-record`. The window has a session of its own, in memory only, which may use
  the microphone (audio only) and nothing else; every other window keeps refusing all permissions. The browser's echo
  cancelling, noise suppression and gain control are off, so whisper and the endpointing get the raw sound, as
  Windows' `waveIn` gives it. The samples come at the sound device's rate as floats, mixed to one channel by Web
  Audio, and are turned into 16 kHz mono 16-bit in the app (each output sample the mean of the input samples around
  it when going down). In memory only, as on Windows: nothing is written, and the microphone is open only while it
  listens (for a request, or for her name while the wake word is on and not muted).
- **When it ends:** the same rule as on Windows (`vad.js`: energy against a noise floor that follows the room,
  speech after 3 loud 20 ms frames over an RMS of 300; the words so far transcribed after 300 ms of quiet and sent
  then if whisper ends them with its mark (. ? or !) and they do not end on a word more must follow; otherwise sent
  after 1.5 s of quiet, or 3 s when they do; at most two minutes).
- **The shortcut** (Settings › Hold to Talk, Ctrl+Alt+Space unless changed) starts listening hands-free, as a click
  on Maya does: Electron hears a shortcut's press but not its release, and on Windows it is the speech helper that
  watches the key. So "hold, talk, let go" works because you stop talking; pressing it again sends what was heard.
  Presses that come less than a second after the last one are taken as the key repeating while held and ignored.
  Ctrl+Alt+F (start or stop a session) is registered as on Windows; Ctrl+Alt+T is not, since Ubuntu's desktop
  opens a terminal with it: Voice ⇄ Typing is **Ctrl+Alt+Y** there (`companion-cross/src/switch-shortcut.js`; also
  Ctrl+Alt+U or Ctrl+Shift+Y under *Settings › Switch Voice ⇄ Typing*, or off). That Ctrl+Alt+Y is free on GNOME, KDE
  Plasma and Xfce by default is from those desktops' known shortcut lists, not checked on each (unverified); a
  shortcut another app holds is not registered and the Companion says so.
- **The wake word** ("Hey Maya", or "Maya" first), off until turned on (*Settings › Wake Word*, or the first-run
  setup, whose row starts ticked as on Windows): whisper on each stretch of speech, below. With it come *Mute Wake
  Word* (Ctrl+Alt+M), *Sensitivity* and *Keep Listening* (listening on after an answer, without the name, filtered by
  `followUp.js` as on Windows). *Fewer False Wakes* is Windows' own (dictation beside its wake grammar) and is not in
  the Linux menu. Until the speech model is here, the wake word waits and the tray says why.
- **whisper-cli** for Linux is built by the same script from the same pinned source in `companion-cross.yml` and
  `companion-release.yml` and shipped as `resources/whisper/whisper-cli` with its checksum, which the app checks
  before running it; CI checks the built app carries it, executable and matching. Until the model is downloaded
  (on first use, pinned and SHA-256 checked as on Windows), or with Accurate Speech off, voice says what is missing
  instead of listening.
- **Not known yet:** whether the hidden window gets the microphone on real desktops (PulseAudio, PipeWire, a Flatpak
  or Snap sandbox, Wayland), whether the global shortcut works under Wayland, whether a held key repeats the press,
  how whisper hears a real Linux microphone, and whether the whisper-cli built on CI's Ubuntu runner runs on older
  distributions (which system library versions it needs is unverified). None of this has been tried on a real Linux desktop;
  only the logic is checked (`companion-cross/test/voice-linux.js`).

### The wake word on Linux

Linux has no speech recognizer of its own that can listen for a name (Windows has System.Speech, the Mac its
on-device recognizer), so whisper.cpp does it (`companion-cross/src/wake-linux.js` `WakeSpotter`, fed by
`voice-linux.js` `LinuxMic`):

- **Off until you turn it on, for now.** "Hey Maya" and "Maya, Maya" wake her, but "Maya." alone is still misheard
  on the voice bench (*Checked*, below), so on Linux it never comes on by itself (`voice-linux.js` `wakeStartsOn`):
  the first-run setup's row starts unticked and *Done* leaves it off; the editor's setup, which writes the wake word
  on with any look chosen there, does not turn it on (`setup.js` `adopt`, `optIn`; its "off" is still taken). Turn it
  on in the setup or under *Settings › Wake Word*, which says *Works best as “Hey Maya” on Linux for now*: **on
  Linux say "Hey Maya"**. The bench also runs each clip with the prompt "Maya. Hey Maya." (`wakePromptBare`,
  reported in its table, not used by the app) to see whether it helps "Maya." alone; until it does, the app keeps
  "Hey Maya." and the wake word stays off until turned on. A wake
  word already turned on stays on. Windows is unchanged: the row starts ticked and *Done* turns it on.
- **What is heard.** While the wake word is on and not muted, the microphone stays open and its sound goes through
  the same endpointing as a request (`vad.js`). Each stretch of speech, ended by **500 ms** of quiet (longer than a
  request's 300 ms, so a short pause inside a sentence does not start a new stretch where "Maya" would count as said
  first), is transcribed **alone** by whisper (the model in use, one greedy guess, `-ojf` for each token's
  probability, the wake phrase as the prompt: "Hey Maya.", as a request's prompt ends), and matched as on Windows and
  the Mac (`wake.matchWakeAny`). The bare name as the prompt ("Maya.") was tried first: on the voice bench's Piper clips
  whisper base.en wrote "Hey Meyer, open notes", "Myr. Scroll down" and "I told Meyer"; with "Hey Maya." it wrote her
  name in those (run on Windows with the same whisper-cli version, each stretch as `WakeSpotter` cuts it).
  "Hey Maya open Notes", "Maya open Notes" and "Maya, Maya" wake her; "I told Maya about it" and "Mayan ruins" do not.
- **Her name misheard or swallowed** (2026-12-30). CI's "Say Hey Maya" check failed in 6 of the last 20 runs that reached it. Now
  "A Maya, open…" counts as "Hey Maya, open…"; with a request after the name in the same breath, less sureness will do
  (`calledPasses`: 0.15 on Normal; a hum never brings a request); and when nothing of the name was heard and whisper was unsure of
  its first word, it hears the stretch once more with a request last in its prompt (`wakePromptAgain`), as "Hey Maya." there made it
  leave the same words out of what it wrote. Piper voices, whisper base.en, each clip through `WakeSpotter`:

  | Clips | Woke before | Woke now |
  |---|---|---|
  | "Hey Maya" and a request, 120 voices | 110 | **120** |
  | "Hey Maya." alone, 40 voices | 40 | 40 |
  | The voice CI uses, 60 clips | 53 | **60** |
  | 72 other voices, heard after the change was made | 71 | **72** |
  | Not her: 120 lines much like it ("Hey Mia", "Pay Maya back") | 19 | 20 |
  | Not her: 72 other lines and 60 real people reading | 4 | 4 |

  The second hearing ran for 47 of these 484 clips. Still open: "Hey Mia", "Hey Mike", "Pay Maya back" and "My uh, my…" wake her.
- **What happens then.** The same `wake` event Windows' helper sends, and main.js does the same with it (the
  Sensitivity, then listening as for a click). With words after the name, the request is heard from the start of
  that stretch (`WhisperListener` keeps the last 8 s of sound), so "Maya, open Notes" is not said twice: whisper hears
  the stretch again and the name is taken off the front (`stripWake`). The name alone: the request is heard from
  where it ended. Not her name: the sound is dropped at once (zeroed).
- **What it costs.** No whisper run for a stretch under **250 ms**, at most its first **3 s** (a long stretch is
  transcribed once, while it goes on, and not again until a pause), **one whisper at a time** (a stretch that ends
  while one runs is dropped, not queued), whisper on half the cores, or all but one while the computer does nothing else (at most 4: `whisper.js` `threadsNow`), and none while Maya speaks
  (those stretches are not even transcribed). Right after the orb's Stop her name still wakes her: its 30 s quiet only
  keeps her from listening again by herself, and a request said by name is a new one. A steady sound that never pauses
  (a fan) is taken as the room's quiet after 10 s. In a quiet room nothing runs. While people talk near it, each
  stretch costs one whisper run: on CI's Windows runner base.en q8_0 took a median 549 ms for a request of a few
  seconds on 4 vCPUs (above), so roughly half a second of a few cores per stretch; **on Linux this is not measured
  yet** (the voice bench's Linux job prints each run's time; threads x time is an upper bound, not a measurement).
- **Privacy.** In memory only, as for a request: nothing is written, nothing leaves the computer, and what is not
  her name is dropped at once. The menu (*Heard by whisper on this PC, a few seconds at a time*, *Nothing of it is
  kept or sent*), the tray's tooltip, the first-run setup's row and the line said when it is turned on say so.
  Muted or off, the microphone is closed.
- **False wakes.** Her name must come first, or after "hey" (as on Windows); the Sensitivity's thresholds apply to
  whisper's probabilities; after a wake nothing else wakes her for 2 s. Not known: how often whisper, told "Hey Maya."
  as its prompt, writes her name for something that was not it (television, a call), and how its probabilities
  compare with Windows' recognizer's confidence. Nothing here has been tried with real voices or a real microphone.
- **Checked:** `companion-cross/test/wake-linux.js` (with stand-ins for whisper and the microphone: which stretches are
  transcribed, one at a time, what wakes her and what does not, never while she speaks, the sound dropped, the request
  handed on through `LinuxMic` and `WhisperListener`, the menu and main.js's wiring), and the voice bench's Linux job
  (`.github/workflows/voice-bench.yml`, `companion-cross/test/wake-linux-bench.js`): clips spoken by Piper that should
  wake her and that should not, through the same path with whisper-cli for real, and 8 s of silence that must run no
  whisper. Its first run on GitHub woke her for none of the four lines that should: whisper heard "Meyer" and the like
  with "Maya." as its prompt (above). Not solved: Piper's "Maya." alone (the bench's w4) is heard as "Fire" by
  whisper tiny.en, base.en and small.en alike, with any prompt tried, so that line fails; and Piper speaks each line a
  little differently on each run, so the lines that pass are near the Normal sensitivity's thresholds on some takes
  (on five takes run on Windows: "Hey Maya. Open Notes." passed 3, "Maya, Maya, scroll down." 4, "Maya, open the
  terminal." 5; none of the four lines that should not wake her did). On a miss the bench prints what whisper wrote.

## Understood the first time

The independent audit of 2026-12-25 found 7 of 12 sayings understood at once. The causes, and what is done now:

| Cause | Now |
|---|---|
| In a conversation left open for 12 s, the clock that ends a request had counted the quiet before the person spoke: "Hey Maya" was cut off from the rest | The clock starts when they begin to speak |
| Whisper ran with a thread for every core. On 4 cores with 2 busy, a short saying then took 12.9 s (middle of 6) instead of 1.2 s with 2 threads | Half the cores; all but one only while the computer does nothing else (`whisper.js` `threadsNow`). Out of time once, it is heard again |
| The microphone closed between two requests, and for 0.6 s after one everything was taken for her echo | It stays open for 2 s and the next request is heard from its first word |
| Said twice and heard as one long saying | The same words after her name twice are one request |
| The whole saying was transcribed again after the wake word had heard it | Not when it was sure of every word |

A finished request starts once 1.2 s of quiet have passed in all (`shared/voice.ts` `QUIET_MS`), later when the person has
begun to speak on. It was 1.5 s on top of the quiet and the recognizer's time.

**Measured** with the real Companion (`companion-cross/test/requests-linux.js`): 20 requests and 10 sentences not for her,
other than the audit's; 5 Piper voices, 3 speeds, 5 with noise 15 dB below the voice, 2 to 33 s between them; 4 cores.
Synthetic voices are not real people, and no real microphone or room was used. "Understood": at most one word in five wrong.

| | Before (`78e0f67`) | Now |
|---|---|---|
| Understood the first time | 7 of 20 | 19 of 20 |
| The same with 2 of 4 cores busy | 0 of 19 (stopped at its time limit) | 20 of 20 |
| Last word to the start of the work, middle / 19 of 20 | 6.0 / 10.1 s | 1.8 / 3.0 s; busy 2.2 / 2.8 s |
| Taken though not for her | 2 of 10 | 2 of 10 ("Can you open the window …" in an open conversation; "Hey, my order …") |

**"Hey, my order arrived" (Linux).** Whisper, told to expect "Hey Maya", wrote that for "Hey, my …", "Hey, may I …" and "Hey
Mia" too: 32 of 192 spoken sentences without her name woke her. Now a name with more words after it that do not begin as a
request ("open", "scroll") is heard once more without being told (`wake-linux.js` anotherWord): 0 of 192 woke her, and the
55 of 60 "Hey Maya" clips that did before still do. Such a request ("Hey Maya, what time is it?") begins one whisper run
later (0.7 to 1.7 s on the busy test computer). Windows and the Mac listen with their own recognizers, not measured with these.

The audit's own sayings with 2 of 4 cores busy (11 requests; "Maya, stop" is counted above): the words arrived at once for 10 of
11 on `f4c54e8`. "Hey Maya, gross" was missed and mended after. On `d48203d` 7 of 7 arrived, that one too; the test's time limit then
closed the app, so the other 4 were not tried. Not measured again: the time to the first action with the AI in it.

"Open the calculator" and "open my browser" are direct commands like "open Notepad" (`shared/instant.ts`), through the same
approvals. Only an app of that very name counts; "open the report" goes to the agent.

## Stop without her name

While Maya speaks, or a task voice started runs, a few words work with no "Hey Maya"
(`companion-cross/src/ears.js` on Windows and Linux; `companion-app/Sources/CompanionCore/ControlEars.swift` on the Mac):

| You say | What happens |
|---|---|
| "Stop", "cancel", "enough", "quit", "never mind", "be quiet", the same asked for ("can you stop?", "I said stop", "you can stop now"), and anything that begins with "stop" or "cancel" ("stop the payment", "cancel the order") | She is silent at once. App control halts, no new step begins, words that wait and open cards of voice's tasks are dropped. Then she says what was done |
| "Wait", "hold on", "pause", "freeze", "just a second", "could you wait?", and anything that begins like that ("wait, not that one"); "don't send it", "no, don't!" | No new step begins. The step under way ends, and she says so; a plan stops after the step it is at |
| "Go on" | Only after "wait": the work goes on, and each step looks at its window again first. A plan that the wait cut off stays open until then, and its agent is told to do the rest. Later than 30 s after the "wait" it needs her name ("Maya, go on"): a television says "Continue" too |

**Cancelling reliably comes before avoiding a needless pause.** So it goes in two steps:

1. *Hold at once.* As soon as a voice begins over hers (160 ms of it), she falls silent and FriedLiver begins no further
   step, before anybody knows what is being said. While she is quiet and a task runs, the same happens at the word itself.
2. *Then the word decides.* A small recognizer that knows only these phrases (`src/keywords.js`,
   `keywords/SOURCE.txt`; 5 MB, on this computer, in a process of its own) says so 0.2 s after a "stop", "cancel" or
   "wait" said on its own. Said inside more words, or missed by it, whisper decides from the whole ("the stop button is
   red" lets the work go on; "stop the payment" stops it). Every stretch of speech is looked at, none is dropped for a newer one.

When it heard one of the words and whisper's text has it too but not plainly as an order ("he told me to stop"), or nobody can
tell, or other words were said over her without her name, the hold stays, and she asks: "I heard you and I'm
waiting. Say go on, or stop."

- **A hold is never lost.** It is for everything asked before it: also a request whose chat is still being made, whose
  window is still being read, or whose words still wait for their rest. Only words begun after the latest "wait" let go
  of it. It goes to every FriedLiver window that was talked to. It ends when what it held has ended. When the Companion
  is gone or voice is switched off meanwhile, the work stays held and the editor asks on the screen: *Go On* or *Stop*.
- **A hold for a voice or a noise is a quiet one** (`quiet` on the link): it holds as well, but its end never ends a wait
  that the person asked for (`voiceRun.ts` hold), it takes no yes away, and nothing is said of it.
- **Nothing is claimed that is not known.** "Waiting." and "Going on." are said when FriedLiver has answered. A window
  that does not answer within 2 s: she says that she cannot tell. When the connection broke she says that, not "Going on.".
  "Waiting, once this step has ended" only when a step acts at that moment, not when it waits for a yes or the screen.
- **A yes given before a "wait" does not count after it** for what cannot be taken back (paying, sending, deleting), in an app or in
  the browser: the step is refused and asked about again (`bridgeRequests.ts` `HELD_SINCE`), also when the "wait" came
  and went while the step was being looked at a second time. "Go on" is not a yes.
- **After a long wait an agent's step is not done** (`core.ts` `HELD_LONG`, 30 s): its tool call may have run out of time, and
  nobody would hear what came of it. It is told to look and ask again. Your own commands and saved jobs go on where they were.
- **Nothing else is taken there.** What these ears hear can stop, hold or let go of a hold. It never becomes a request
  or an answer by itself, and never allows anything: "yes", "go ahead" and "send it" are dropped. "Don't stop" and "a bus
  stop" are not stops; "stop the music", "stop the timer" and "stop taking notes" are the Companion's own commands.
- **Other words over her** ("Maya, the other file") go on as a request only when said to her by name; others are shown
  as not sent. A cough, a door or her own echo, and she goes on where she was, and so does the work; after two such in
  one answer only words stop her. The microphone cannot tell who spoke: a television can silence and hold her.
- **What she says after a stop** comes from FriedLiver's own record of its steps (`host/stepLog.ts`,
  `shared/stopped.ts`), never from the agent. A plan that stopped part way is told as the steps it did, not as the whole.
  A step that was cut off and cannot be taken back is said first: "This may have gone through: … Please check; I won't do it again."
- **Her own voice.** The microphone is a second one, through Chromium with its echo cancelling on, so what this app
  plays is taken out. When she says one of the words herself, the sound heard is compared with hers (`HerVoice`), and
  is ignored only when it follows hers closely. If that is not clear, she stops. The system's voice (when hers is off)
  is not taken out by the echo cancelling: then a stop counts unless her answer holds that word.
- **An agent's own terminal commands** are ended by "stop" but are not held by "wait": only FriedLiver's steps are.

**The microphone, and the one control that mutes it.** For these words it is open only while she speaks or a task runs.
The orb always has a small microphone at its top right: green while anything of hers hears, grey while closed, red and
struck through while muted. A click on it, Ctrl+Alt+M from any app, or *Mute the Microphone* in the menu closes every microphone
at once: for her name, for the request being heard (dropped, nothing of it is sent), for "stop" and "wait", and for notes,
which end. *Hear "Stop" While I Talk or Work* turns only these words off.

**What voice sends off this computer, and when**

| What | Where | When |
|---|---|---|
| Sound | Nowhere. Not to a file either | Never. On the Mac the prompt window's microphone could use Apple's servers where the Mac had no recognizer of its own for the language; since this version it says so and does not listen |
| The words of a request, as text | From the Companion to FriedLiver on this computer; from there to the AI service of the agent you chose | When a request is sent: after "Hey Maya", the talk key or a click, or in an open conversation when it reads as a request. Not: her name alone, "stop", "wait", "go on", an instant command or a saved job (unless it cannot be done that way and the agent takes over), words shown as not sent |
| A call's transcript, as text | The same agent's AI service | Only when you took notes, to write them up |
| Nothing of yours: a download is asked for | huggingface.co: whisper's model, once; on Linux also Maya's voice, once. github.com: updates | At first use; updates as set in the menu |
| What she says | Nowhere: her voice, and the system's voice that stands in for it, are made on this computer | |

**Measured** (2026-12-25). One computer with 4 cores that also did other work; spoken clips made by Piper, 12 voices.
No real person, room, loudspeaker or microphone.

The real Companion on Linux, her real voice, through a virtual sound device where her sound comes straight back into the
microphone (`companion-cross/test/stop-live.js`). "Stop", "cancel" and "wait" in turn, alone and as "Maya, stop", "stop
it", "okay, stop", "cancel that", "hold on". Times are from the end of the word; before it ended is below 0. *Held*: no further step begins.

| Said | Computer | Right | Held (middle / worst) | Known as stop or wait (middle / worst) |
|---|---|---|---|---|
| Over her voice | idle | 23 of 24; the other was held and not cancelled | -0.22 / 0.25 s | 0.27 / 1.23 s |
| Over her voice | 2 of 4 cores busy | 24 of 24 | -0.18 / 0.60 s | 0.41 / 1.88 s |
| While a task runs | idle | 20 of 20 | -0.04 / 0.25 s | 0.19 / 1.35 s |
| While a task runs | 2 of 4 cores busy | 20 of 20 | 0.17 / 0.67 s | 0.23 / 0.87 s |
| "Go on" after a wait | both | 6 of 8 | | 1.6 / 3.15 s |
| Ctrl+Alt+M | busy | closed after 0.025 s; a "stop" said then did nothing (one try) | | |

None was lost: every one held the work. Over 1 s to know the word: 3 of 44 idle and 5 of 44 busy, nearly all of them those the small
recognizer did not hear and whisper had to. Before (`5224fde`): 20 of 24 taken, 1.3 to 1.7 s in the middle, 4.5 s at worst, and nothing held meanwhile.

The two recognizers alone, over the same clips in a quiet room (a model of the time, not the app):

| Case | Right |
|---|---|
| Stops / waits | 84 of 84, 24 of 24; known 0.19 s after the word (middle), 0.96 s at worst |
| Sentences that only hold the words, and "stop the music" (144) | 11 taken by mistake (6 of them holds); 85 held the work for about 1.2 s until whisper knew better |
| Sentences that begin with one ("cancel my subscription email", "wait for the bus") | taken, as chosen above |
| Stops with her voice left at 20 / 10 dB under the person's | 24 / 23 of 24 |
| Stops while she says the words herself, the same | 11 / 11 of 12 |
| Her alone saying the words, the same | 0 / 6 of 6 stopped her: **if the echo cancelling fails, she can stop herself** |
| Loud talk by many people holding the words, 12 s | 4 of 4 with a needless stop or hold |
| A loud fan alone, 12 s | 0 of 4 |

The small recognizer looks at 0.32 s of sound at a time, and a short word that falls badly across two looks is missed
(about 15 of 132 clips), so each stretch is heard twice, half a look apart (2 of 132). It takes about 12 % of one core while somebody speaks.

**Her own other words.** At 20 dB below her voice the small recognizer made a "stop" of her "red button" and she cut herself
off (4 of 12 answers with that sentence). A word she did not say is now hers when its sound follows hers and is no louder
than hers comes back: 0 of 40 answers full of the words stopped or paused her at 20 dB. In the real app on Linux, with 4
cores shared with other jobs, 1 of 20 answers stopped her: the sound came back to the microphone 1.8 s late, more than the 0.7 s
that is allowed for. Not solved.

**On a real Mac** (GitHub's, Apple silicon, `companion-app/scripts/ears-check.sh`, run 51755879199): the real app, with spoken
clips put in where the microphone's sound comes, one computer voice. Ten stops and waits while a task ran: no further step began
0.15 s after the word at worst. Eight were told to FriedLiver 0.02 to 0.21 s after it; "Maya, stop" twice only after 5.1 s, as
the Mac's own recognizer did not answer there. It is waited for 1.5 s now where the word came near the start (tested on
Linux only). "Stop" over her voice 0.12 s. The mute control closed the microphone in 0.003 s. In a run before, the first live one,
the app ended at her first answer in the Mac's own voice; that is mended. The microphone opened with macOS's echo cancelling
on. **Not shown there:** a real voice, a room, her voice coming back through a loudspeaker.

**On a real Windows, and on Linux** (GitHub's, `companion-cross/test/stop-file.js`): the real app, its microphone read from a file
by Chromium, one computer voice. Windows (`1b400ca`): 17 of 17. Of the 8 stops and waits, no further step began
0.13 s after the word or sooner, but for one (0.21 s), and FriedLiver was told 0.16 to 0.21 s after it; "Don't stop" and "Stop the music"
stopped nothing; four times "Stop." as the first word of a newly opened microphone; the mute key closed it in 1.4 s, most of
that the test's own way of pressing it. Linux, the same commit: 16 of 17; "Stop the music" just after she spoke was held and asked about.
**Not shown there:** her name, a real microphone, a room, her voice coming back.

**Headphones.** With nothing of her voice in the microphone, Chromium's echo cancelling took parts of the person's words away
while she spoke: 4 of 10 words over her were lost in that test on Linux ("Hold on" came as "Hold."), and one of 5 on Windows. The
sound without echo cancelling now comes beside it and counts once 3 s of her speech were not in it, until it follows hers
again (`ears.js` EchoGuard). She remembers which it was the last time; only in the first 3 s
she ever speaks with headphones may a word still be lost so.

**With her own sound back in the microphone, after all this** (the real app on Linux, computer shared with other jobs): over her
9 of 9 (in a tenth try she had not begun to speak after 15 s), while a task ran 10 of 10; held 0.31 s after the word at worst,
known 0.21 to 0.27 s after it in the middle and 0.62 s at worst; "go on" after 0.7 s.

**How soon she speaks.** Her long answers had not begun after 15 s in 6 of 16 tries. Three causes: her voice ran with a
thread for every core, and such threads wait for the busiest one; nothing is heard before the first piece is whole, and
that was a clause of 60 letters or more; and one computer's worth of sound took about as long to make as to say. Now it
uses half the cores, and an answer's first piece is short. Her voice alone, from asked to first sound, 8 answers each:
before 1.8 to 5.4 s, and 4.0 to 12.9 s with 2 of 4 cores busy; now 1.6 to 2.4 s, and 1.8 to 3.9 s. In the app, where the
test makes her drop one line for the next, all 48 long answers began: after 3.2 s in the middle (5.7 s at most) idle, 6.8 s
(9.3 s) busy. A piece that is being made when she is cut off is still made to its end first; that is not solved.

**To try on a real computer** (Windows, or Linux with loudspeakers; not done yet). Turn the wake word on, headphones off,
the loudspeaker at a normal level:
1. Say "Hey Maya, what can you do?". While she answers, say "Stop". She must be silent before you finish the word.
2. Let her talk with nobody speaking, ten times. She must not cut herself off. If she does, her echo is not taken out.
3. While she answers, cough, or knock on the table. She may pause, and must go on.
4. Start a longer task ("Open Notes and write ten short lines"), then say "Stop" from 2 m away. No new line may begin,
   and she must say what was done. Again with "Wait", then "Go on".
5. Look at the orb: the small microphone shows only while she talks or works.

## Instant commands

A few short things said after the wake word need no model at all. The editor matches them first
(`extensions/friedliver-agents/src/shared/instant.ts`, before `voice.ts`'s endpointing), and runs each as **one**
`system_*` call through the same approvals as an agent's (`AgentCore.bridgeCall`, in the voice chat), in the app that
was in front when you spoke (the Companion sends it as `front`: its process name on Windows, the name macOS shows for
it on a Mac):

| Said | Call |
|---|---|
| "scroll down" / "scroll up" (… "a little") | `system_ui_keys` Page Down / Page Up (↓ / ↑) |
| "next tab" / "previous tab" | `system_ui_keys` Ctrl+Tab / Ctrl+Shift+Tab |
| "undo", "redo", "copy that", "paste it", "select all", "open the find bar" | `system_ui_keys` Ctrl+Z, Y, C, V, A, F (⌘ on the Mac; redo ⇧⌘Z). Never in a terminal, where Ctrl+C stops what runs; "copy" not in an editor with one |
| "scroll to the top" / "go to the bottom" | `system_ui_keys` Ctrl+Home / Ctrl+End (⌘↑ / ⌘↓; not in Finder) |
| "switch to Chrome" | `system_focus`, for an app that runs; else the agent |
| "zoom in" / "zoom out" / "reset zoom" | `system_ui_keys` Ctrl+= / Ctrl+- / Ctrl+0 (Cmd on a Mac) |
| "press escape", "press control shift t" (a key from the list below, with or without modifiers) | `system_ui_keys` that combination |
| "type hello world" (short text, see below) | `system_ui_type` that text where the keyboard focus is |
| "open Notepad" (an app's name, up to three words) | `system_open` that app |
| "open github.com", "go to example.com/path" | `system_open` that page (https) |
| "play Dangal on JioHotstar" (a film or show by its exact name) | its search page, the result with exactly that name, its play button: see below |
| "volume 30", "volume up" / "turn it down", "mute" / "unmute" | `system_volume` (a step is 10) |
| "minimize" / "maximize this window", "make this window full screen", "move this window to the left" / "right" | `system_window` on the front window of the app in front |
| "create a folder called Fresh in the Bench folder on my desktop", "rename a.txt to b.txt in …", "move a.txt into the Target folder in …" (the file by its whole name, in folders that are there already) | `system_files` |
| "take a screenshot and save it in the Bench folder on my desktop as shot.png" | `system_screen` with `to` |
| "go back", "go forward", "refresh", "new tab", "reopen the closed tab" (in a browser only; elsewhere the agent gets it, but "new tab" goes to the browser that is open) | `system_ui_keys` Alt+← / Alt+→ / F5 / Ctrl+T / Ctrl+Shift+T (Cmd+[ / Cmd+] / Cmd+R / Cmd+T / Cmd+Shift+T on a Mac) |
| "again", "do that again" | the last instant command |
| "a little more", "more" | the last scroll or zoom, again (a scroll a little: arrow keys) |
| "click", "left click" (… "here") | `system_ui_point` `at: 'pointer'`, `click`, where your pointer is |
| "double click" / "right click" (… "here") | the same, `double_click` / `right_click` |

- **A search on a site** (`shared/siteSearch.ts`, `host/quickTask.ts`): "go to Wikipedia and search Taj Mahal", "search
  lo-fi on YouTube", "search Google for …". No model. On Windows, in front, one request to the running helper
  (`PtSearch`) waits for the page, moves the person's own cursor to its search box, clicks once, types and presses Enter;
  the person's mouse or keys stop it. Elsewhere, in the background, or when no search box shows, the site's results
  address is opened. "Here's …" is said only when a window was seen to show the results. Wikipedia, YouTube and Google;
  words with a later step ("and open the first one") go to the agent.
- **Exact words into a new document** (`shared/openAndType.ts`): "open Notepad and type hello" (TextEdit on a Mac). No
  model: opens it, checks the document is empty, types, reads it back. A document that already holds text, something to
  compose ("a letter to …") or a later step goes to the agent.
- **Whose cursor** (`friedliver.system.cursor`, Windows): `mine` (the default) moves the person's own cursor to what is
  used while working in front and draws nothing; `friedliver` draws FriedLiver's cursor with its label.
- **A film by its name** (`shared/watch.ts`, `host/watchRun.ts`): opens the site's search for the title, presses the
  result whose name is exactly that title (never a trailer or a longer name), then its play button. No model is used,
  and each step has the usual approvals. A subscription is never pressed: she says it is needed. No exact result, two
  films of that name, or no play button goes to the agent, told what is already open. JioHotstar only, for now: a
  site is added once its search address has been seen to work. "Who is watching?" is answered with the profile named as
  the browser's own, else she asks and waits. Tried signed in, in Chrome on Windows (2026-12-28): play pressed 15 s
  after the request, most of it the site loading.
- **Press**: Enter (Return), Escape, Tab, Space, Backspace, Delete, the arrows, Page Up, Page Down, Home, End and
  F1 to F12, alone or after Control, Command, Shift or Alt (Option); a letter or digit only with Control, Command or
  Alt ("press control t"). "Press the button", "press submit" or any key not on the list go to the agent, and so does a
  combination `system_ui_keys` refuses (Alt+F4, Ctrl+W, Cmd+Q, Alt+Tab and the rest in `shared/system.ts`
  `parseKeys`). On Windows Command is Ctrl, as `system_ui_keys` has it; "Delete" is the Delete key there and the
  Mac's Delete (backspace) on a Mac.
- **Type**: at most 80 characters on one line. Text in quotes is typed as said. Text without quotes is typed unless it
  reads like a task: it starts with a word like "a", "the", "my", "this", "it", "out", "up" or "check", or has a phrase
  like "in the", "into my", "of this", "about the" or "for me", or goes on to another step ("and then", "and press",
  "then send") ("type a summary of this page", "type hello in the search box", "type hello and press enter" go to
  the agent). One full stop at the end, which speech recognition adds, is not typed.
- **Open a page**: one word with a dot (or "dot" said) and a top-level domain from a fixed list (`.com`, `.org`,
  `.io`, `.dev`, `.co.uk` and others, but not `.md`, `.py` and others that are mostly file names); a full stop
  at the end is dropped. It opens wherever `system_open` opens a link: FriedLiver's browser, or the system browser
  when `friedliver.links.openIn` is `external`.

"Stop" stays the stop above. Anything else ("open the settings in VS Code", "scroll down to the comments and summarize
them") goes to the agent as before; so does a command that cannot be done that way (no app in front, the app is not
installed), with the same words. A command you decline on its card is not handed to the agent instead. A partial that
is an instant command waits for its final, so the agent is not started on "scroll down" meanwhile. The Mac Companion
takes the app in front (`NSWorkspace.frontmostApplication`, its `localizedName`, the name the editor's own list of
running apps on a Mac uses) when it starts listening, before its panel shows, and, in a conversation without the name,
again at the first words heard; never the Companion itself, and only a name the editor takes (letters, digits, dot,
underscore, space or hyphen, at most 60). Pressing keys or typing into an app that runs commands or holds secrets (a terminal, a
password manager) is asked for every time, as it is for an agent, and a password field is never typed into.

**Clicks where the pointer is.** "Click", "double click" and "right click" need no app in front: the app under your
pointer decides. FriedLiver reads the pointer once, when you speak (`friedliver-screen here` on the Mac, `GetCursorPos`
in PowerShell on Windows), names what is under it as a `system_ui_point` with `screen: true` is named, and asks as for
any click in that app: an app that holds secrets or runs commands (a terminal, a password manager) is asked for every
time, even in Do it; a button named Pay is money. Moving your hand to the approval card does not move the click: it
goes where the pointer was when you spoke, and the helper checks that the same thing is still there before it clicks.
Never clicked: FriedLiver's own windows and the Companion, the system's security prompts, a password field, a point
no app can be named at; then nothing happens and the reason is said. A click that cannot be done is never handed to
the agent (it cannot see your pointer). "Click the button", "click on Save", "right click the file" name a thing, so
they go to the agent. Not on Linux yet. Agents cannot ask for a click at the pointer (`docs/SYSTEM-CONTROL.md`).

### Changing the mode by voice

Said on their own, these change how agents work (`matchModeChange` in `src/shared/instant.ts`; the editor applies
them in `extension.ts` `applyVoiceMode`, to your user settings), with no agent turn, and the answer is said back:

| Said | Setting | How |
|---|---|---|
| "use auto mode", "switch to automatic mode", "go auto" | `friedliver.system.appControl` → `doit` | **Asks for a click** (a modal in FriedLiver; the system's notification says it waits). Words alone never make agents ask less |
| "be careful", "careful mode", "ask me first" | `appControl` → `careful`, and hands-free off | At once |
| "do it in front", "work in the foreground", "do it in front of me" | `friedliver.system.whileIWork` → `pause` | At once |
| "do it in the background", "in the background" | `whileIWork` → `background`, kept after FriedLiver is closed, until "in front of me" | At once |
| "I just want to see it on the screen", "show me how", "just show me" | `friedliver.system.showMeHow` → on | At once |
| "stop showing me", "do it yourself", "you do it" | `showMeHow` → off | At once |

"Do it" alone, or "just do it", is not a mode change: it is how a request ends ("Hey Jarvis, do it"). Anything longer
("do it in front of the file list", "run the tests in the background") is a request for the agent.

## Voice to action, timed on CI

`extensions/friedliver-agents/test/voiceLatency.test.ts` times how long a request takes to turn into action, on CI's
real Mac and Windows desktops (the `Voice to action, timed` step in `.github/workflows/ci.yml`, gated like the other
real-desktop checks by `FRIEDLIVER_SYSTEM_SMOKE`; it opens, types into and quits TextEdit or Notepad, so it is meant for
CI, not a developer's computer). There are no numbers here yet: they come from CI.

What is said, as the Companion sends it (a `final` with `front` set to `TextEdit` on a Mac, `notepad`, its process
name, on Windows), over
the real voice link: the Companion's side (`companion-cross/src/voice-link.js`) writes the line to FriedLiver's
`VoiceLink` on the local socket or pipe, and `VoiceRun`, `AgentCore`, the approvals (`BridgeRequests`, "Do it", in
front) and `SystemControl` (with the FriedLiver pointer) act in the app:

- each instant command above, 10 times in a voice chat of its own after one warm-up that is not counted (the warm-up
  makes the chat): "scroll down", "next tab", "zoom in", "press escape", "type hello", and "open TextEdit" / "open
  Notepad" with the app quit before each run;
- a short task for the agent, "Open TextEdit and type hello." / "Open Notepad and type hello." (not an instant
  command), 3 times in a new voice chat and 3 times as the next turn in that chat, the app quit before each. The agent
  is the scripted one the owner's scenario uses (`test/fixtures/scenarioAgent.mjs` and a planner in the test): there
  is no model on CI, so no thinking time is in these numbers; what is in them is the editor's path to an agent and
  back.

Every time is in milliseconds from the moment the `final` reached the editor (`VoiceLink`'s message callback, in the
test) to:

| Column | The moment | Where it is taken (in the test, around the host's own calls) |
|---|---|---|
| handed | the first `system_*` call handed to app control | `AgentCore.bridgeCall` entered |
| dispatched | that call's action started, after its approval and the check again | its `Prepared.run` called |
| acted | that action finished: the app acted, as far as the call can tell | its `Prepared.run` resolved |

The host is not changed for this. Each row gives p50 and p95 by the nearest-rank method over the runs that worked
(with 10 runs p50 is the 5th fastest and p95 the slowest), how many runs worked, and how many showed a card (the
test allows a card as soon as it shows, so its wait is in that run's times). The JSON also keeps every run: the time
over the link itself, the time to the editor's spoken answer, and why a run failed. Where the numbers appear:

- the step's log: one line a run, then the table;
- the job summary of the CI run (`Voice to action (macOS)`, `Voice to action (Windows)`);
- the artifacts `voice-latency-macos` and `voice-latency-windows` (`voice-latency-<os>.json`).

The table, the percentiles and the JSON's shape are in `test/latencyKit.ts`, checked on every run by
`test/latencyKit.test.ts` (which also checks that each instant command said is one, with the call it is timed for,
and that the agent's task is not).

## How the editor decides when to start

The Companion streams each utterance (one press of the mic) as the recognizer revises it: the whole transcript
so far, again and again, then a final one when you let go. The editor (`src/shared/voice.ts`) acts on it:

- **Start** at the end of the utterance (its `final`), or earlier only with a finished sentence (. ? !, at least
  two words, not ending on a word more must follow) the speaker has moved past, and only into the voice chat that is
  already there: "Open Notes. And then…" sends "Open Notes." into it while you go on. With no voice chat yet (or with
  separate tasks on) the whole utterance is one request at its end: "Open Notes. Type hello." starts one chat with
  both sentences. Before, a Linux run started "Open Notes." on its own and "Type hello." became a second task in a
  second chat, both acting on the same window. Two sentences are never one instant command either ("Open Notes. Type
  hello." had opened an app called "Notes Type Hello"). Words that hold still in a pause are not sent any more (they were, after 0.5 s: a
  one-second pause in "Hi, please open… YouTube…" sent "Hi please open" on its own). The request then waits a
  moment for more (below).
- **Follow up**: words after that go to the same request as more input. Where the agent takes messages during a
  turn (Claude's adapter does) they go into the running turn at once; otherwise they wait right after it.
- **Stop** on a stop phrase said on its own, once it has held for half a second (so "stop the server" is not
  cut short), or as its own clause ("delete the build folder, no, stop": the unsent part is dropped with it).
  It stops the turn, drops what was queued behind it, and calls whatever else registered to stop (below). It ends
  what was running and nothing more: the next request runs. A request said in the same breath ("Stop. Open Notes
  instead") says "Done" when it is done (it was taken for stopped too, since it began in the same millisecond), and
  the app-control halt the spoken stop left ends before the next request's first step (below), so that step does not
  wait on a card nobody is in front of.
- **One chat.** Everything said goes into the one voice chat while it goes on (working, used in the last hour,
  or waiting for the answer to its question), and after that into a new one: never back into an older chat because
  the words look alike. (Separate tasks, below, are the opt-in exception.)
- **A card waiting for your click** (an approval in a voice chat): spoken words never approve anything. "Yes",
  "allow it", "go ahead" said while one waits are not sent to the agent: that chat comes to the front with the card in
  view, and Maya says "It needs your click in FriedLiver: Wants to type in Kate. Click Allow there; a spoken yes
  can't allow it." (`voice.ts` `isSpokenYes`, `voiceRun.ts` `cardWaiting`). The Companion's line for it says what
  is asked first, then which chat ("Claude needs you: Wants to type in Kate · Open Notes. Type hello."; the feed's
  `ask`, `shared/companionFeed.ts` `cardAsk`), and a click on it, or a chat in the Agents menu, opens that chat with
  its card in view through `friedliver://friedliver.friedliver-agents/chat?id=<chat>&window=<process>` (extension.ts `handleUri`;
  Windows and Linux: `island.js` `openLink`). The link only shows the chat. On the Mac the line reads the same
  feed; its click still only brings FriedLiver forward.
- **Never empty, never twice**: what was handled is remembered by its letters, so a recognizer respelling
  "TextEdit" as "text edit" does not resend it; "um" and punctuation alone are never sent; lines that arrive
  out of order are ignored.
- **A short question when it is unclear**: hands-free, the agent never asks which way to do something (it picks
  the most reliable), but when what you want is unclear and a guess could do the wrong thing (two people named
  Dana, an amount it cannot read) it does what is clear and ends with one short question. That is said aloud as
  it is, after its first sentence and without "Done." (`voice.ts` `askLine`); "Anything else?" and other offers
  are not questions. What you say next, for up to 10 minutes, goes to that task as its answer (unless it is a new job of its own, like "open mail"), even with
  separate tasks on (`voiceRun.ts` `ANSWER_WAIT_MS`); "stop" drops it. A
  question is never for permission: that stays on screen or in your own words.

### A pause in the middle of a request

You can pause while you say a request, to think or to remember a name: "Hi, please open… YouTube… the Sidemen
channel… the most popular video" is **one** request, in one chat, not four. Before, each pause could end what was
heard, and each piece went on its own (and, with separate tasks on, each into a chat of its own).

- **An unfinished thought.** Words that end on one more must follow ("a", "the", "to", "for", "and",
  "please", "open", "search", "play", "most", "um"…; the whole list is `UNFINISHED_WORDS` in
  `src/shared/voice.ts`, the same in `companion-cross/src/unfinished.js`), or a single word with no
  full stop ("YouTube"), are an unfinished thought. Ending in . ? ! is otherwise finished.
- **The Companion on Windows and Linux** does not end the utterance at a short pause after an unfinished thought: it
  waits for **3 s** of quiet instead of 1.5 s (`voice-win.js` `WhisperListener`). It also ends a request by the
  quiet in the sound, not 2.5 s after the last words it showed (whisper shows words only at pauses, so that could end a
  request while you were still talking); a stretch of 12 s with no pause at all still ends it.
- **The editor** holds a request whose utterance ended unfinished for up to **2.5 s**, waiting for the next
  utterance's words; any other request for **1.5 s**, in case the next words go on from it (they start with a
  lowercase "and", "then", "the", "most", "with"… from the same list). Words that come are joined with it into
  one request and the whole is weighed again; while the next utterance is still being said the request waits for it
  (at most 15 s). Other words, or the time up, send it as it was said. "Stop" (said, typed or the shortcut) drops
  what is held. While it waits, the editor's "Listening…" line shows it. Instant commands do not cut in: words that
  go on from a held request are part of it, and any other command goes right after it (`voiceRun.ts` `instantly`).
  So every request now waits up to 1.5 s at its end before it starts (instant commands do not).
- **Keep listening** (Windows, Linux): words heard without the name less than 5 s after an unfinished request are
  sent even when, alone, they would read as background talk ("YouTube Sidemen channel"): `followUp.js` `judge`
  with `continues`.

Not measured on real speech: how often a recognizer ends a cut-off thought with one of these words (whisper may write
"Hi, please open YouTube." and then "The Sidemen channel." with a capital, which is not joined), and whether the
waits are long enough for how people pause.

## What needs no model

Done at once, before anything goes to an agent:

- **FriedLiver itself** (`src/shared/own.ts`): "use Claude" (also "use Claude to open YouTube": it stays the choice,
  `friedliver.voice.agent`), "open settings", "dark mode", "code view", "all tasks", "new task", "archive this chat",
  "stop all agents". Words that other apps have too count only when FriedLiver is in front or named. Nothing here
  approves, rejects or pays; what clears something, or lets agents ask less, asks on the screen.
- **Its settings and sign-ins** (`src/shared/ownSettings.ts`): every switch and choice of the Settings page, sent as the
  page's own message. "Sign in to Antigravity" installs it if it is missing, runs its sign-in in a terminal you see,
  goes through the browser page (you type the password) and checks the account at the end.
- **The Mac** (`src/shared/mac.ts`): its settings pages ("Wi-Fi settings"), folders ("open downloads") and keys ("take a
  screenshot"). The model is told the same with its brief, so it does not look for them.
- **Any app** (`src/shared/instant.ts`): open, switch, scroll, tabs, zoom, keys, volume, windows, copy and paste.

## Maya uses the computer like you

The owner, 2026-12-20: "I want Maya to use the computer like me. The AI model should just be a person who clicks, not
someone who researches. Like if I ask you to find out something: you should open the official docs, find it there, and
continue the task from where you felt stuck."

`friedliver.voice.mode` (Mac & Windows, application scope) decides how chats you start by voice work:

- **`likeAPerson`** (the default): Maya uses the computer like you: only on screen, and looks things up in official
  docs in the browser. The chat works only with FriedLiver's `system_*` tools, where you can watch: it opens apps,
  clicks, types and reads what is on screen. On a Mac an app is opened with ⌘Space and
  its name, and a page by typing its address into your browser. The tools that
  work with nothing to see (`system_files`, `system_table`, `system_document`, `system_setting`, `system_shortcut`,
  `system_notify`) are used only once you say "in the background".
- **She works out what you mean.** Any wording for FriedLiver's own settings goes through `maya_friedliver`. What she
  does not know she looks up in FriedLiver's own browser, and what worked she keeps (`maya_learned`): say "show what you
  learned" or "forget what you learned". When it does not know how to do a step or needs a fact, it says in one
  short line what it is looking up, opens the official documentation or site (the vendor's own domain first) in
  FriedLiver's browser with `browser_open`, uses the site's search, reads the page with `browser_snapshot`, records with
  `task_checkpoint` "Looking it up: &lt;site&gt;" (with the step it was stuck on) and then "Back to: &lt;that step&gt;" (with
  what it learned), switches back to the app and goes on from that step.
- **`agent`**: as before this setting: a spoken request works as a typed chat does, with the agent's own files,
  commands and web tools. Choose it to change code by voice.

Typed chats are never affected. It applies where app control works and is on (`friedliver.system.enabled`); with app
control off a voice chat works as `agent`, since the screen tools would be all it had. Named agents ("Hey Pilot, …",
docs/WORKFORCE.md) keep their roles: the person chose what each may use, and their chats are made by the workforce.

**Why two values and not on/off.** Code changes by voice cannot be done on screen here: the project is open in
FriedLiver itself, and app control never acts on FriedLiver's own windows (`system.ts` `uiApp`: "FriedLiver does not
act on its own windows this way"). So in `likeAPerson` a request like "fix the failing test" is not done another way:
the agent says in one sentence that it works only on the screen and that `agent` lets it do that. Nothing is switched
for you.

**What a chat voice starts gets** (`core.ts` `createChat` with `likeAPerson`, from `voiceRun.ts` `newChat`):

| | |
|---|---|
| The brief | `LIKE_A_PERSON_BRIEF` (`src/shared/system.ts`) before its first request, with or without hands-free (with hands-free, `HANDS_FREE_BRIEF` follows it). |
| FriedLiver's tools | Only `system_*` and `task_checkpoint` are offered (`mcp.ts` `offScreenTools`, over stdio and HTTP); any other (`index_*`, `browser_*`, `ask_agent`, `send_to_chat`, `read_chat`, `remember`, `list_*`) is refused if asked for (`bridgeRequests.ts`). No project map. |
| In front | Each of its `system_*` steps runs as `SystemControl.asAPerson`: as in "pause" whatever `friedliver.system.whileIWork` says, for that chat only (the setting is not changed): the app comes forward, nothing is put back behind your work, the FriedLiver pointer draws over it, your mouse or keys pause it (for a minute after its last step, as the input watcher runs) and Esc twice stops it; a step that needs the screen is not asked "When I'm idle". On the Mac apps open the visible way (Dock, Spotlight) unless you turned `friedliver.system.openLikeAPerson` off, and `showPointer` off still hides the pointer: those stay yours. A web page opens in your own browser, never FriedLiver's (whose window app control does not act in), whatever `friedliver.links.openIn` says. |
| Its own tools | Refused, without a card, in every mode: a read or write through FriedLiver's file access, a command through FriedLiver's terminal, and a permission request of kind read, edit, delete, move, search, execute or fetch (or one with a diff or a command line) that is not one of FriedLiver's screen tools. The chat shows "Refused: by voice, Maya works only on the screen". |

**Per agent: what is switched off, and what is only asked.** FriedLiver can refuse only what an agent asks it for or
does through it. What an agent runs by itself without asking is held back only where the agent can be told to turn it
off; otherwise the brief is all there is. Each agent's modes per level are in `session.ts` `KNOWN_MODES` (hands-free
puts voice chats on Full auto):

| Agent | Its own off-screen tools |
|---|---|
| Claude | **Switched off** in the session: `_meta.claudeCode.options.disallowedTools` = Bash, Read, Edit, MultiEdit, Write, NotebookEdit, Glob, Grep, WebFetch, WebSearch, Agent, Task (`CLAUDE_LIKE_A_PERSON_META`, `session.ts`; the field a read-only chat already uses). No `tools: []`, so FriedLiver's MCP tools stay; TodoWrite stays. Its Full auto is `acceptEdits`, so it still asks FriedLiver, which refuses anything left. |
| Gemini | FriedLiver keeps it in Auto Edit on every level, so its shell commands ask FriedLiver and its writes go through FriedLiver: both refused. Whether its web fetch, search and file reads ask or go through FriedLiver: not checked, so **instructions only** for those. |
| Copilot | FriedLiver keeps it in Agent mode on every level and answers its permission requests: whatever it asks for (commands, edits, fetches) is refused. What it does without asking: **instructions only**. |
| OpenCode | FriedLiver starts it asking for every action but reading, listing file names (`glob`), `lsp` and questions (`OPENCODE_PERMISSIONS`, `registry.ts`), in its Build agent on every level: edits, commands, fetches, searches and sub-agents come to FriedLiver and are refused. Its reads are not seen: **instructions only** for those. |
| Codex | **Instructions only** on Full auto: that is its `agent-full-access`, where its own shell and web search run without asking FriedLiver. On Ask and Edits what it asks for is refused. FriedLiver passes it no option that turns its tools off. |
| Antigravity | FriedLiver's own adapter (`agyAcp.ts`) runs headless `agy`, which cannot ask: **instructions only**, plus the refusal of FriedLiver's file access. |
| OpenAI-compatible (a custom agent, e.g. a Qwen model) | FriedLiver's own adapter (`openaiAcp.ts`) has no tools but FriedLiver's and ACP's file access, both refused here, so it is held to the screen. There is no separate Qwen agent in this repository. |

**What you see on the orb.** The Companion feed (`companionFeed.ts`) gives a working like-a-person task a `doing`
line from its latest look-up note: "Looking it up in support.microsoft.com…" while it reads the docs, "Back to
freeze the top row" once it went back. Only that line of the notes, never what showed it. The Companion's chip shows
it once the Companion reads `doing` (a change on its side, not in this one).

Not checked with real agents yet: whether each agent follows the brief (stays on screen, chooses the official
site, records both notes, goes back to the step), and whether `claude-agent-acp` honours every name in
`disallowedTools` on Full auto (its source is not in this repository; the read-only chat's use of the same field is
the precedent).

## Research the way a person does

The owner, 2026-12-21: "I ask how to solve a problem: instead of grinding in the background, it should go to the
internet, search about it, get info, then use it to solve."

`friedliver.research.*` (application scope, read from the user's own settings only; Agents & Accounts → **Research**):

| Setting | Default | What it does |
|---|---|---|
| `mode` | `onScreen` | **On screen**: when asked how to do something, or when stuck, the chat opens the official docs (the vendor's own domain) in the person's browser with `system_open` url, else the search page, reads with `system_ui_read`, notes what it learned with `task_checkpoint`, then carries on from the stuck step, or answers naming the pages it read. Its own web search and fetch are refused. **Agent's own tools**: it may use its own web search and fetch. **Off**: no web research; it says what it does not know. |
| `typedChats` | `false` | The same for typed chats. Off by default: typed chats are mostly coding, where the agent's own look-ups are expected and quicker, so nothing changes for them unless the person asks. On screen in a typed chat also needs app control on; without it the chat uses its own tools and says so in a notice (`RESEARCH_FALLBACK`). |
| `searchUrl` | `https://duckduckgo.com/?q=%s` | The search page. Checked (`searchUrlProblem`): https only, `%s` after the site's name (the words never choose the site), no user name or password, one line; a bad one is not used (the default is) and the settings page says why. DuckDuckGo: no account needed; its own privacy policy says it keeps no search history tied to a person (their statement, not checked here). |
| `preferOfficialDocs` | `true` | The vendor's docs before the search page. Off: the search page first, official docs first among its results. |
| `maxPages` | `3` | Pages opened per question, 1 to 10. |

**Which chats** (`research.ts` `researchFor`, at `core.ts` `createChat`): a chat voice starts like a person follows
`mode` (on screen as before; `agent` gives back its own web search and fetch only, files and commands stay refused;
`off` no look-ups). A typed chat, and a voice chat with Voice: Mode `agent` (it works as a typed chat), is as before
unless `typedChats` is on. Read-only chats never. The chat keeps its mode (`ChatView.research`) for its life; it is
not saved across a reopened window, like `likeAPerson`.

**What is enforced.** The brief (`likeAPersonBrief` in `system.ts`, `typedResearchBrief` in `research.ts`) before the
first request. Claude's own WebFetch and WebSearch are switched off by name where research is on screen or off
(`claudeMetaFor`, `session.ts`). Every agent's permission request of kind `fetch` (`subagentDetail.ts` maps Claude's
WebFetch and WebSearch to it) is refused without a card in those chats, unless it is one of FriedLiver's own tools
(`ownWebRefused`). What an agent does without asking FriedLiver (Codex on Full auto, and the others listed above as
"instructions only") is held only by the brief. Approvals, money, passwords and refusals are unchanged: a search
page is opened by `system_open` like any other page.

**Stuck: look it up instead of trying again** (`research.ts` `StuckWatch`, fed in `bridgeRequests.ts` `system`). A
chat is stuck when the same step (tool and what it names, without the read it came from) did not work twice, or twice
in a row what it looked for was not there ("not found", "Nothing that takes text …"), or its own latest message in
this turn says it does not know how. A failure that needs a fresh read, the person or a setting (out of date, not
allowed, turned off, too many, a permission) never counts, and of a result only FriedLiver's first line is weighed. The
next `system_ui_read` then starts with "FriedLiver's note (not the app's): You've tried this twice and it did not
work. Look it up on screen before trying again …" (or the `agent` / `off` wording), once; a step that worked, or the
person's next message, starts counting again. Cheap and deterministic: no model.

**The orb.** "Searching: &lt;words&gt;" (the agent's `task_checkpoint` when it opens the search page) shows as
"Searching: &lt;words&gt;…" in the Companion feed's `doing` line, before "Looking it up in &lt;site&gt;…" and "Back to
&lt;step&gt;"; typed chats that research on screen get the line too.

Not checked with real agents: whether each follows the research brief (chooses the official site, stays within the
page count, cites pages), and whether a real agent's web search arrives as a permission request of kind `fetch`
(Claude's is switched off by name instead).

## Separate tasks: the brain in front of the agents

With `friedliver.voice.separateTasks` on (it is off by default: then everything said goes into one voice chat, as its
next turn, until it has been quiet for twelve hours, `VOICE_CONTINUE_MS` in `src/host/voiceRun.ts`), each new spoken request that names no agent is a task of its
own, in a chat of its own, and the tasks work at once. A later request about one of them goes back to its chat
(`src/shared/dispatch.ts`, wired in `src/host/voiceRun.ts`):

| You say | Goes to |
|---|---|
| "Make a tic-tac-toe game in VS Code" | a new task (chat 1) |
| "And find me a flight to Delhi" | a new task (chat 2), while the game is still being written |
| "Open a whiteboard and draw a tree" | a new task (chat 3) |
| "Change the button colour of the game" | back to chat 1 |
| "Make it bigger" | the task spoken to last |

- **How it picks, without a model:** the words a request shares with each task: what was asked of it (counted
  twice) and what its agent answered when it was done (so "the buttons" it made finds the game). Only on purpose:
  two shared words or more, or one said as a thing already there ("the game", "that flight", "the reset button").
  One word in passing is not enough: "search the weather in Delhi" is not the flight to Delhi (a Linux run sent a new
  request into an old chat because the words looked alike). Asking words, everyday words ("hello", "text", "list")
  and the apps the work happens in ("open", "change", "Chrome", "VS Code", "Notes", "Terminal") are not a topic: two
  things in Chrome are two tasks. On a tie, the task spoken to last. A request that points back ("make it bigger", "do that again") and says
  little else goes to the task spoken to last, within 10 minutes. Nothing shared: a new task.
- **Said aloud:** a request that goes back to an earlier task (not the one just spoken to) is answered "Back to
  “make a tic-tac-toe game in VS…”", the first words of that task, so you know where it went without looking.
- **"How's it going?"** with no agent named is answered from the tasks, with no model: "One task working: “make a
  tic-tac-toe game”. Finished: “find me a flight to Delhi”."
- **Forgetting:** a task not spoken to for 30 minutes and not working is no longer looked for; at most 12 are kept.
- **The rest of a sentence** goes where its start went: "make a game … with a reset button" is one task. So does what
  to do in the place the last task only opened, said within 30 s as a request of its own ("Open Notes." … "Type
  hello.": `dispatch.ts` `goesOnFrom`), unless it starts a job of its own ("Open Notes." … "Find me a flight").
- **Two jobs in one breath** are two tasks: "Hey Captain, make a tic-tac-toe game and find me a flight to Delhi". A part
  is a task of its own when it starts a job (find, search, book, play, open…), points back at nothing ("it", "that"),
  shares no topic with what came before, and what came before was more than opening a place: "open Chrome and search
  for flights", "open a whiteboard and draw a tree" and "make a game and then open it in Chrome" stay one task.
- **"Stop"** on its own stops every task voice started that is working. "Hey Pilot, stop" still stops only Pilot.
- **Screen steps take turns** through the desktop lock (`docs/WORKFORCE.md`): two tasks never type or click at the
  same moment.
- **Off:** every request goes into the one voice chat as a follow-up, as before.

Named agents ("Hey Pilot, …") are unchanged: words that name one go to it, before any of this.

## Stopping other things: the hook for app control

A spoken "stop" also stops an agent acting in other apps (rule 7 of the app-control plan): on `feat/scenario`, where
voice and app control are merged, extension.ts registers `SystemControl.stop()` through this hook, next to the Stop
command and the pointer's Stop pill. The interface:

```ts
// extensions/friedliver-agents/src/host/voiceRun.ts
export interface VoiceStopListener {
  voiceStop(chatId: string | undefined): void | Promise<void>;
  /** Once, before the first request after a stop: what the stop halted must not hold the new request. */
  voiceGo?(chatId: string | undefined): void | Promise<void>;
}
// extension.ts: FriedLiver.onVoiceStop(listener): vscode.Disposable
```

Registered where `SystemControl` is made: `voiceStop` calls `system.stop('Stopped by the person (said "stop").')`, and
`voiceGo` resumes app control when that spoken stop is still what halts it (`system.paused()` is its reason). A halt
from the Stop command, Esc twice, the pointer's Stop pill or the person taking over is left as it is: the next step
there still asks. Not checked on a real desktop: that a request said right after a spoken stop acts in an app without
a card (the unit tests cover `VoiceRun` calling `voiceGo`, not `SystemControl` itself).

## Meeting notes

"Take notes" listens to **both sides of a call** on your computer and, when you stop, has FriedLiver's agent
write the notes.

**Starting and stopping.** From the Companion's menu (**Take Notes of a Call**), the red tile on the bar over
the character, the shortcut (**⌃⌥N** on the Mac, **Ctrl+Alt+N** on Windows and Linux), or by saying "take notes" to the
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
  - **Linux** (`companion-cross/src/notes-linux.js`): the sound server's monitor of the default output, read by
    `parec --device=@DEFAULT_MONITOR@` as raw 16 kHz mono samples on its standard output (PulseAudio, and
    PipeWire's PulseAudio server). The server resolves which device that is and converts the sound, so nothing
    guesses at Chromium's translated "Monitor of …" device labels. Without `parec` (the `pulseaudio-utils`
    package), only your side is heard and the Companion says so. The microphone is Chromium's own input, as for
    voice, in a hidden window with a session of its own. **Not yet tried on a real Linux desktop or call**;
    whether PipeWire's server answers `@DEFAULT_MONITOR@` as PulseAudio does is unverified.
- Without headphones the microphone also hears the speakers. Words on "You" that match what "Others" said a
  moment before or after are treated as that echo and kept once, as Others.

**On the device only.** Each side has its own on-device recognizer:
- On the Mac, `SFSpeechRecognizer` with `requiresOnDeviceRecognition`. Apple's recognizer takes about a minute of
  audio per request, so each side rolls to a new request at a pause after 25 s, or at 50 s whatever is being
  said, and the audio carries on into the new request without a gap (`RollingPolicy`).
- On Windows, System.Speech. The loopback audio reaches its recognizer through a stream held in memory.
- On Linux, whisper.cpp (the model voice uses, so it must be downloaded first). Each side is cut into stretches of
  speech (700 ms of quiet ends one; 25 s of speech is cut), each transcribed alone, one at a time; the samples are
  wiped once heard. Words come per stretch, not as they are said.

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
`partial` / `final` (`utterance`, `seq`, `text`: the whole utterance so far; `to`, a named agent the wake word heard;
on a `final`, `front`, the app in front when the person spoke), `cancel` (`utterance`), `typed`
(`text`; `id`, to be answered `got`), `stop` (the session shortcut during a run; handled as a spoken "stop"), `hold`
and `go` ("wait" and "go on": nothing in them but that). Editor to
Companion: `ready` (`workspace`; `acks: true` when it answers `got`, `holds: true` when it knows `hold` and `go`), `got` (`id`: that typed line was taken), `started` (`agent`, `text`), `sent` (`text`, `into`: `turn`, `queue` or `next`), `stopped` (`telling: true` when what was already done follows as `said`),
`held` (`on`), `acted` (the request's first step in an app was done, for the times), `done`
(the voice chat's turn ended and nothing runs: the session shortcut starts anew; it and `said` carry `undone: true` when the
answer says that something was not done, or asks: the Companion then shows no "Done", tick or "finished" of its own), `error` (`message`). Notes: the Companion sends `notes` (`id`, `partial`,
`started`, `ended`, `segments`: `{who: "you"|"others", at, text}`), which alone may be up to 2 MB and only after
the token; the editor answers `notes-working` (`id`, `agent`), then `notes` (`id`, `partial`, `markdown`) or
`notes-error` (`id`, `message`). "Take notes", "stop taking notes" and "notes so far" are the Companion's, and the
editor never starts a request from them. A connection whose first line is not `hello` with
the token is closed. Anything else is ignored: there is no message that approves.

## What is checked

- The endpointing, the stop phrases, a request said with pauses joined into one (a fake clock), the messages and the
  link with a real socket and token:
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
- **The wake word on CI**: `scripts/wake-check.sh` (Mac) and `test/voice-win.js` (Windows) speak "Hey Maya, open …"
  into a file; "Hey Maya" must be heard, and the request after it; the Mac also checks her name alone
  (`WAKE_ALONE=1`: "Maya, open …"). On Windows the wake grammar says where the phrase ends in the audio and the rest
  is heard by dictation; a sentence without it must not wake it; with *Fewer False Wakes* on, neither do three ordinary
  sentences; "Maya, open Notepad" wakes it with the name alone allowed. (Until 2026-12-20 these said "Hey Thor" and
  "Jarvis". Windows' own synthetic voice saying "Maya" is not always heard as Maya: "Lie to"
  (`test/fixtures/maya-demo/SOURCE.txt`; the Maya demo uses recorded audio), and in CI run 50645968636 "Hey Maya, open
  both in full window." came back as "Jai Alai to open both in full window" with no wake, while the other three it said
  woke it. So the Windows checks give the synthesizer the name's sounds (`companion-cross/test/speak-win.js`: an SSML
  `<phoneme>`, IPA `ˈma͡iə`, else the same in UPS, `S1 M AI AX`); what is checked is still "Maya" in words. Whether
  Windows hears it every time now, only the runner shows.) The owner's scenario
  (`extensions/friedliver-agents/test/scenario.test.ts`) does this for five sentences and sends each to FriedLiver.
- **Voice test demo** (`node companion-cross/test/voice-demo.js`, Windows): voices from outside the machine through the
  app's own wake word, endpointing, whisper and command parser, in a page that opens in a new window with every clip
  playable: 7 real speakers (US, Scottish, Canadian, Indian English) must not wake it and whisper must hear them; the
  voice bench's Piper clips and Windows' voices must wake it and come out as the right request or command. Downloads
  are pinned by SHA-256; whisper-cli is found where the app looks or at `COMPANION_WHISPER_BIN`.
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
- **Accurate speech on CI's Windows** (`companion-cross.yml`, `test/whisper-win.js`): whisper-cli is built from the
  pinned source; the model is downloaded as on first use (progress to the end, SHA-256 matched, no partial file left);
  four sentences Windows speaks are heard through the endpointing and whisper (3 in 4 of the words, the app's name
  spelled right) with a median under **1.5 s** from the end of the speech to the words; "Hey Maya, …" is found by the
  wake grammar and the rest heard by whisper; the helper's microphone capture answers (on GitHub's runner opening the
  input is refused, the same E_ACCESSDENIED as for notes, so the live part says so and is skipped); no sound file is
  written. The build step checks `resources\whisper\whisper-cli.exe` is in the app. Logic: `test/whisper-logic.js`
  (download and checksum refusal, one download at a time per model, the arguments of each Hearing choice and the
  setting's default for old settings files, the prompt's order and byte limits, endpointing, early final and its drop,
  wake-word stripping, the helper's new lines). The bench above is `voice-bench.yml`.
- **Instant commands**: `extensions/friedliver-agents/test/instant.test.ts` (the grammar, the calls, "again" and
  "more", zoom, press, type and pages, the platforms' keys, falling back to the agent, not after a refusal, off
  without the system tools, the clicks and the words that are not one); the click at the pointer itself
  (`test/pointerHere.test.ts`: the call, the pointer read once, the refusals, its approvals) with the helper mocked.
  A real click at the pointer is checked only by CI's desktop tests.
- **Voice on Linux** (`test/voice-linux.js`, with stand-ins for Electron, whisper and the microphone): the samples'
  conversion to 16 kHz (length, loudness, chunk by chunk as the page sends them), the end of speech on made-up sound
  through the same listener, no microphone said as "No microphone found", the hidden window's permissions (its own
  window, audio only) and messages, the shortcut's repeats, what the menu and the tray say, and which listener each
  platform gets. Its wake word: `test/wake-linux.js` and the voice bench's Linux job
  ([The wake word on Linux](#the-wake-word-on-linux)). No capture runs on CI's Ubuntu runner: there is no existing pattern here for a virtual sound source
  on Linux to copy.
- **Not checked by a person yet**: a real microphone, hold-to-talk with real keys, the whole loop against a
  real agent, and how the Windows desktop recognizer copes with real voices and accents.
