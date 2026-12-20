# Named agents and the desktop lock

Talk to several named agents that work at once: "Hey Pilot, work on another React project" while Forge keeps
building its PDF report. Branch `feat/workforce`.

## Named agents

- **Who**: a workspace starts with four original names, **Pilot** (Generalist), **Forge** (Builder), **Scout**
  (Researcher) and **Warden** (Reviewer). Rename, add (up to 12) and remove them; any name of one or two words.
  Kept in the workspace's state (`friedliver.workforce`).
- **Each one is** its own chat (kept across its tasks, so it remembers), its own project folder (inside the
  workspace; the first workspace folder by default; made when missing), and a role:

  | Role | May use |
  |---|---|
  | Generalist | everything |
  | Builder | edits, commands, the browser, other agents; no app control |
  | Researcher | the browser and other agents; no edits or commands |
  | Reviewer | reads only |
  | Operator | app control and the browser; no edits or commands |

  A role is enforced by the host, not asked of the model: a refused edit, command or tool says why in the chat
  ("Warden is a Reviewer: it may not edit files or run commands").
- **Its first turn** is told its name, its folder and that others work beside it (as hidden context; the chat shows
  only the person's words).
- **Code**: `src/shared/workforce.ts` (names, roles, routing, status words), `src/host/workforce.ts`.

## Talking to them

- **"Hey Pilot, …"**, **"Pilot, …"** or **"Okay Scout …"** at the start of what is said or typed goes to that agent:
  into its running turn when it is working, else as its next turn. The longest name wins on whole words, so "Max" never
  takes "Maxine"'s words and "Forgery…" goes to no one. A name inside the sentence ("ask Pilot about it") routes nothing.
- **"Hey Pilot"** alone, then the request after a pause: the request is Pilot's.
- **"Hey Pilot, stop"** stops only Pilot (its turn and what waited behind it); the others keep working. A plain
  "stop" keeps its old meaning (the voice chat, and app control).
- **"Hey Scout, how's it going?"** is answered from Scout's own state: what it works on, its latest step, whether it
  waits for the screen, and how many of its requests wait for you.
- **A new agent** only when said so: "New agent Jarvis, start a new project and make a PDF with pdfkit" (or "create an
  agent called …"). "Hey Jarvis, …" for an unknown name is not taken as one.
- Words that name no one go to the voice chat as before (`docs/VOICE.md`).
- **The Companion's wake word**: the editor's link file lists the named agents (`agents`), and the Companion (Mac and
  Windows) wakes on each of them as well as on its own name, Maya; the request then carries `to: "<name>"`. "Hey Maya"
  still wakes it for the usual chat; the helper's look is never a name. A named agent's name of 4 letters or more
  wakes it alone too, as the first thing said, as hers does. The answer to "how's it going" is a reply of its own,
  `said` (`agent`, `text`), shown by the Companion.

## The desktop lock

One screen, one mouse, one keyboard. A step that needs them holds a host-wide lock while it runs
(`src/host/desktopLock.ts`, used by `BridgeRequests` just before the approved step runs):

- **Takes it**: `system_ui_type`, `system_ui_keys`, `system_ui_point`, `system_ui_act` with `focus`, `system_window`,
  `system_focus`, `system_open`, a plan that types or focuses; in "pause" mode (foreground) every act in an app.
- **Never**: background press / set value / select, reads, screenshots, notifications, the clipboard, files, terminals,
  FriedLiver's browser.
- First come, first served, except that the task the person just spoke a request to goes first in line for 20 s
  (never ahead of the step holding the screen: what was just asked for comes on screen next); held for one step. A waiting chat shows **"Waiting for the screen (Forge is using it)"**
  (on its Command Center card, and to "how's it going").
- Released when the step ends however it ends: finished, failed, stopped (the chat cancelled, Stop, "Hey Pilot, stop"),
  or after **90 s**, when the step is cut off and the next agent goes. A step stopped while it waits never runs.
- **Machine-wide**: every FriedLiver window is its own extension host, so a window's turn also takes a lock file in the
  person's temp folder (`friedliver-desktop-<uid>.lock`, `src/host/machineLock.ts`): created exclusively, naming the
  process, the agent and a heartbeat renewed every 2 s. A window waiting for another shows "Waiting for the screen
  (Scout (another window) is using it)". A lock whose process is gone, or whose heartbeat is 10 s old, is stale and is
  taken over (moved aside, then checked, so two windows never both take it); a crashed window never blocks the others.
- **After a wait**, a step is checked again as always, except for the wording that depends on which app is in front
  (Windows names the focused field only while its app is in front). Typing then brings its app forward and refuses,
  typing nothing, unless the focused field there is the one on the card (a card that named no field approved typing
  wherever the focus is).

## The Command Center

**FriedLiver: Command Center** (`src/webview/command.tsx`): the greeting and one sentence of state, who uses the
screen and who waits, a plain command box (not the chat composer) with a "To" picker, a card per named agent (state,
task, latest step or screen wait, folder, Open, Pause/Resume, Stop), **Pending approval (n)** with the same approval
cards as the chat and the Inbox, the latest steps, and a form to add an agent. Pause stops the turn and holds the
agent; Resume tells it to go on where it stopped; new work for a paused agent resumes it.

Screenshots (UI harness, `node scripts/ui-harness.mjs --only command --out <dir>`):
[dark 1280](screenshots/workforce/command-1280-dark.png), [light 1280](screenshots/workforce/command-1280-light.png),
[dark 640](screenshots/workforce/command-640-dark.png), [light 640](screenshots/workforce/command-640-light.png).

## What is checked

- `test/workforce.test.ts`: the lock (FIFO, never two at once, who waits for whom, a cancelled waiter leaves, a step
  that throws, is stopped or runs past the longest hold lets go); which steps take it; two chats' screen steps through
  `BridgeRequests` take turns and show the wait, background value sets run side by side; routing by name, similar names
  included; "Hey Pilot, stop" stops only Pilot; "how's it going"; a new agent; pause and resume; on the **Demo agent**,
  two named agents run at once in their own folders and chats, words reach only the one named, both build a project and
  finish; a Reviewer's write is refused; across windows (a lock file): two locks on one file never overlap, another
  process holding it is waited for and named, a killed holder and a frozen one (stale heartbeat) are taken over, a step
  stopped while another window holds it leaves the line.
- `test/systemPointer.test.ts`: after a wait, typing is refused (nothing typed) when the field in front is not the one
  on the card, and goes when it is.
- `test/desktopLockReal.test.ts`, its own CI step on the **Mac and Windows** runners: two agents focus and type into two
  apps' windows at the same time (TextEdit and Script Editor; Notepad and Character Map) through the host code; each
  window ends with exactly its own sentence, the screen changed hands, and a wait was shown.
- `companion-cross/test/run.js` and `companion-app/Tests` (`testNamedAgentsWakeItAndSayWhoTheRequestIsFor`): several
  wake names, the link file's agents, `to`, `said`. On CI's Mac (`companion-app.yml`, `scripts/wake-check.sh` with
  `WAKE_AGENTS=Pilot,Forge WAKE_SAY=Forge`), "Hey Forge, …" spoken by `say` is heard on the Mac itself as Forge's while
  the Companion is called Thor.

## Open decisions

- **Pause** stops the running turn (the agent is told to go on when resumed) rather than freezing it mid-step.
- **Roles** for an agent's own built-in tools are enforced where FriedLiver sees them (permission requests, writes,
  terminals, FriedLiver's tools); an agent on Full access that runs a command without asking is outside that.
