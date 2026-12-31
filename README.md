# FriedLiver Code

**An open-source (MIT) alternative to OpenAI's Skydive, for Windows and Mac.** Talk to it or type. It reads
the app on your screen, works out the steps and does them, using the AI agent you already have (Claude,
Codex, Gemini, Copilot, OpenCode). It works in the background while you keep working and is built to ask
before paying or deleting for good. The default mode, **Careful**, also asks before sending;
**Do it** does not. [What the current downloads can miss](#known-limits).

> "Hey Maya, open VS Code and make a tic-tac-toe game" … "find me a flight to Delhi" … "draw a nature
> scene on a whiteboard"

## See it work

[![Maya doing four requests said by voice on a clean Windows PC: Chrome with four tabs and a film playing, the screen split four ways, the film paused, and a React app made in VS Code's terminal](docs/media/maya-demo.gif)](docs/media/maya-demo.mp4)

**▶ [Watch the whole demo with sound (4 min)](docs/media/maya-demo.mp4).** Said to Maya, one request after another,
with no clicks and nothing to allow:

1. *"Maya, open Chrome with four tabs. Play Big Buck Bunny on YouTube, and open React, Wikipedia and GitHub in the
   others."*
2. *"Maya, split the screen four ways, one window for each tab."*
3. *"Maya, pause the YouTube video."*
4. *"Maya, open VS Code and create a React app from the terminal, then start working on it."*

<details>
<summary>How this video was made</summary>

- Recorded start to finish on a clean GitHub-hosted Windows runner by
  [`maya-demo.yml`](https://github.com/MrArun005/FriedLiver-Code/blob/feat/name-wake/.github/workflows/maya-demo.yml), so no one's own browser, editor or files are on screen.
  Waits of more than 14 seconds are shortened, and the video says so where it does.
- Every click, key and window move is FriedLiver's own app control (UI Automation), through the same checks as on
  your PC. It ran hands-free: nothing was asked.
- "Maya" is heard by Windows' speech recognizer and each request by whisper.cpp, both on the machine. The runner has
  no AI model key, so there the agent's choices are scripted from what the tools show it; on your PC they come from
  Claude, Codex or Gemini.
- Maya's voice is made on the PC by Kokoro-82M (Apache-2.0), the voice the Windows Companion is getting, and was
  added to the recording afterwards. Your requests show as captions.
- YouTube asks cloud computers to sign in, and FriedLiver never signs in for you, so on the runner the film played
  from Wikimedia Commons instead. *Big Buck Bunny* © Blender Foundation,
  [CC BY 3.0](https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm).
- Maya (her name as the wake word, and her own voice on Windows) is new and comes with the next release; the current
  release answers to "Hey &lt;character&gt;".

</details>

### Three sentences, one working app

[![FriedLiver making a React counter app in VS Code, pressing its button three times in Chrome and turning the button blue, sped up nine times](docs/media/react-demo.gif)](docs/media/react-demo.mp4)

**▶ [Watch it at real speed, with sound (2½ min)](docs/media/react-demo.mp4).** *"Hey Maya, make me a React counter app."*
*"Now test it in Chrome."* *"Make the button blue."* It types the commands and the code into VS Code, presses **+** three
times in Chrome, reads "Count: 3", changes the style and sees the button turn blue.

<details>
<summary>How this video was made</summary>

- Recorded uncut on a clean GitHub-hosted Windows PC by [`demo.yml`](.github/workflows/demo.yml), which fails if any step
  does not end as asked. The picture above is the same recording, sped up nine times.
- The requests are spoken by a synthetic voice (Piper) and heard by the Companion on that PC: "Hey Maya" by Windows, the
  rest by whisper.cpp ("Accurate Speech"). Windows' own dictation often got these sentences wrong.
- There is no AI model key there, so the agent's choices and the approvals come from the test. Every key, click and look
  at the screen is FriedLiver's own.

</details>

![FriedLiver: say its name, it does the work](docs/brand/social-preview.png)

## Try it in 2 minutes

Download from **[Releases](https://github.com/MrArun005/FriedLiver-Code/releases)** (the newest release that has
your system's file: a release may hold only some systems, and its notes say which):

| | FriedLiver (editor + app control) | Companion (voice + character) |
|---|---|---|
| **Windows** | `FriedLiverUserSetup-x64-….exe` | `FriedLiver.Companion.Setup.….exe` (newest `companion-v…` release) |
| **Mac** (Apple silicon) | `FriedLiver-darwin-arm64-….dmg` (1.142.0-21 or newer) | `Companion-macos.zip` |
| **Linux** | `.deb` / `.tar.gz` (editor and agents only; no app control) | `.AppImage` / `.deb` |

1. Install both. On Windows, SmartScreen may say "Windows protected your PC": click **More info → Run anyway**
   (the app isn't signed with a paid certificate yet).
2. Open FriedLiver. The setup asks you to pick an agent (you sign in yourself), a character (its name is your
   wake word) and a mode: **Careful** (asks before each new app; recommended) or **Do it**.
3. Say **"Hey &lt;character&gt;, open Notepad and write hello"** and watch the blue pointer.
4. Stop any time: say "stop", press the Stop pill, or Ctrl+Alt+Shift+S (⌘⌥⇧S on the Mac).

Updates install from inside the app after that.

## What it does

- **Any app, no training per app.** It reads each app's own controls (Accessibility on the Mac, UI Automation
  on Windows) and acts on them by name; for apps that draw themselves it reads the screen (OCR) and points.
  [Every action, tested](docs/ACTION-COVERAGE.md).
- **Voice.** On-device speech recognition, a wake word that follows your character, follow-ups mid-task
  ("…and also find a flight"), "stop". Meeting notes from a call, without keeping audio. [Voice](docs/VOICE.md).
- **Works in the background** while you use the computer; only steps that need the screen wait for you.
- **Named agents.** "Hey Pilot, build a React app" while "Hey Forge, make a PDF": several agents work at once
  and take turns on the screen. [Workforce](docs/WORKFORCE.md).
- **Safety you can check.** Money, deleting for good, closing unsaved work and security settings always ask, in
  every mode. A second check stops steps you never asked for (a page that says "email this file to…").
  Passwords, CAPTCHAs, admin prompts and the final pay button stay yours. [Security](SECURITY.md),
  [how app control works](docs/SYSTEM-CONTROL.md).
- **Compared with Skydive:** background work, any agent, and no screen video sent anywhere.
  [The comparison](docs/APP-CONTROL-PLAN.md#skydive-parity-2026-12-15).

## How fast it is

App control on Linux, one test window, no AI model, middle time ([how it was measured, and what got slower](docs/SPEED.md)):

| Step | Before | Now |
|---|---|---|
| A plan of four steps with a paragraph | 1.27 s | **0.40 s** |
| Type a long text | 1.32 s | **0.16 s** |
| Fill a field | 0.44 s | **0.17 s** |
| An app that answers after 0.25 s or more | its change was missed | **seen every time** |

A press that shows nothing takes longer than before (0.89 s, was 0.38 s): FriedLiver looks again before it says so.
In VS Code on Windows a terminal command takes 1.4 s (was 1.7 s); a keyboard shortcut got slower (0.8 s, was 0.5 s). The Mac and whole tasks with a model were not measured. [183 everyday chores](docs/CHORES.md) are the
benchmark for whole tasks.

## FriedLiver, NOCA and Skydive

[NOCA](https://github.com/NVIDIA/NOCA) is NVIDIA's open-source research toolkit for computer-use agents (Apache 2.0).
All three let an AI use a computer, for different people:

| | FriedLiver | NVIDIA NOCA | OpenAI Skydive |
|---|---|---|---|
| Made for | Your own daily computer | Researchers running experiments | ChatGPT users |
| Where it acts | The apps already open on your Windows PC or Mac | A separate target, usually a VM | Your own desktop |
| How you use it | Voice or typing | Command line, with Docker | Voice or typing, in the ChatGPT app |
| AI | The agent you already have | Any model behind an OpenAI-compatible endpoint | OpenAI's |
| Source | Open (MIT) | Open (Apache 2.0) | Closed |
| Agent runs in a sandbox | No: it runs as you ([why](SECURITY.md)) | Yes | Not compared |
| Published benchmark scores | None against the other two yet | [Yes](https://github.com/NVIDIA/NOCA#benchmark-results) | Not compared |

**Pick NOCA** to study agents in isolation, with a sandbox and recorded evidence. **Pick FriedLiver** to get things done in
your own apps by voice. Nobody has run all three on the same tasks yet, so this says how they differ, not which is best.
Read from both projects' code and docs on 2026-12-29 (NOCA v0.0.2); neither was run for this table. (Single steps of FriedLiver and NOCA side by side: `bench/speed`.)

### Known limits

- Published versions up to `v1.142.0-36` can miss a stop before paying, sending or deleting. The fix is not released yet:
  stay near the computer, and do not use them where a payment is one click away.
- FriedLiver knows a pay or delete button by its name. A button the app does not name may not be recognized.
- An optional hands-free spending limit (off by default) lets a small purchase you asked for go ahead after 5 seconds.

## The editor

FriedLiver built on VS Code 1.142 (Code - OSS). You get VS Code's editor and
extensions from Open VSX, plus Claude, Codex and Gemini coding agents in a
panel on the right. Under each message box you pick the agent's model, its
effort, and how much it may do on its own: **Ask** (edits and commands wait for
you), **Auto-accept edits**, or **Full auto**. What an agent asks to do shows
with its diff, its command or its plan, and every turn can be undone.

![A chat in the Mono design: your message at the right, the reply, the steps, a decision waiting on you, the details rail and the prompt, each with its own look](docs/screenshots/mono/01-chat-dark.png)

![FriedLiver with the Mono design: the editor, and a chat with the Demo agent in the side bar](docs/screenshots/mono/12-app-chat.png)

What changes from stock VS Code:

- **Agents on the right.** The FriedLiver Agents panel holds chats, reviewed
  edits and approved commands. Each agent signs in through its own official CLI.
- **An Agent Manager for many agents.** A board (Needs you / Working / Done)
  where decisions are answered on the card, a sortable list, and a live map of
  how every chat is connected: who handed off to whom, who asked whom, which
  chats pipe into others, and which files two chats both changed. Run one task
  on several agents and compare them side by side
  ([screenshots](docs/screenshots/agents/)).
- **Any chat can reach any agent.** Hand a chat off to another agent, ask
  another agent from a chat (`@gemini …`, `@codex …`, `@claude …`), pipe one
  chat's replies into another, or forward a reply. Agents can ask each other
  too, through FriedLiver's own tools, each time you allow it
  ([how it works](docs/CONNECTIONS.md)). Chats survive a reload.
- **No built-in Copilot, AI features off by default.** Copilot Chat and the
  agent host don't ship, so the fork settles about 165 MB below VS Code
  ([benchmarks](docs/benchmarks.md)). The JSON language server waits for a
  JSON file, and agents reach FriedLiver's tools without a process per chat:
  about 50 MB less at rest and 270 MB less with 15 agents at work
  ([measured](docs/benchmarks.md#cutting-memory-at-the-app-level)).
- **Open VSX gallery.** Prettier, ESLint, GitLens, Python, Go, rust-analyzer and
  most others install as usual. Microsoft-only extensions (Pylance, C/C++, C#,
  Remote - SSH, Copilot) aren't there. Open replacements are listed in the
  benchmarks.
- **Mono design (v3).** The whole app is restyled, VS Code's own parts included:
  a title bar with one search box ("Go to file, run a command, ask an agent")
  and a "N need you" pill, stroke icons, Geist fonts, and **FriedLiver Dark /
  Light** as the default themes in neutral black and grey (Black Blue, Light
  Blue, Midnight Blue and Graphite stay available). Every place in a chat has
  its own look, so the prompt, your messages, the agent's reply, what it did
  and the details never blur together
  ([zones](docs/design/COMPONENTS.md#02-v3-mono-zones-2026-11-03); see every
  surface in a browser with `npm run web`, which builds the static site in
  `extensions/friedliver-agents/web-dist`, the folder `vercel.json` deploys). One white
  (light: black) accent marks the next key action; status
  has a shape (◉ needs you, ◠ working, ✓ done, ⊗ failed). Every chat is its own
  tab in the top row, each agent shows its real logo, and errors pop up as
  toasts that close by themselves ([design system](docs/design/COMPONENTS.md)).
- **`/discuss`.** `/discuss @claude @codex @agy Postgres or MySQL?` (agents,
  or a model by name, in any order) lets agents take turns read-only, answer each other,
  and end with a conclusion card: what they agree on, where they still
  disagree, and a next step to carry out with one click.
- **A project index agents query instead of reading whole files** (outline,
  search, read a symbol, what changed), kept current with a Merkle tree; on
  macOS it reopens from the change journal in under a second
  ([how](docs/PROJECT-INDEX.md)). In the token benchmark agents used about
  89% fewer tokens ([numbers](docs/benchmarks.md)).
- **Built-in browser** next to the code, which agents can drive (each action
  asks unless the chat is in Full auto), with downloads: a progress ring, a
  downloads list, and approval for anything an agent or a page script starts.
- **Images.** Every image an agent reads or takes shows in the Images gallery;
  "Done looking" clears them (with undo), starred ones stay, and a 1 GB /
  7-day limit keeps the disk clean.
- **No telemetry, no experiments, no update service.** Every 4 hours the Agents
  extension asks GitHub whether a newer FriedLiver release is out and offers to
  install it (checksum-verified; `friedliver.update.mode: off` turns that off). It has its own
  `.friedliver` settings folder, so it doesn't touch an installed VS Code.
- **Agents ask first.** In Ask, each edit and command waits for you, shown as a
  diff or a command line; Full auto is a per-chat choice you confirm. Files
  outside the workspace (symlinks included) are off limits to FriedLiver's
  file access, and a repository's settings can't change which program runs as
  an agent or let it run without asking. What that does and doesn't protect,
  per agent: [SECURITY.md](SECURITY.md). Even in Full auto, FriedLiver still asks
  before an agent goes from a web page to localhost or your local network,
  starts a download, runs a file it just downloaded, or installs packages.
  Extensions from Open VSX are checked against Open VSX's signing key; an
  unsigned one asks before installing.

This VS Code fork is the only FriedLiver editor. The earlier stand-alone
Electron app ([FriedLiver](https://github.com/MrArun005/FriedLiver), 0.x) is
retired: it gets no updates, and if it's installed, uninstall it so it isn't
opened by mistake.

## Install

Releases (tags like `v1.142.0` or `v1.142.0-2`) are on the
[Releases](https://github.com/MrArun005/FriedLiver-Code/releases) page with
the same files and a `SHA256SUMS.txt` to check them against. The **Build
FriedLiver** workflow also builds every push to `main`: open its latest run
under **Actions** and download from **Artifacts**:

| System | Installer | Portable |
|---|---|---|
| Windows x64 | `friedliver-fork-windows-x64-installer`: `FriedLiverUserSetup-x64-<version>.exe`, installs for your user, no admin rights | `friedliver-fork-windows-x64`: unzip, run `FriedLiver.exe` |
| macOS (Apple silicon) | `friedliver-fork-macos-arm64-installer`: `.dmg`, drag to Applications | `friedliver-fork-macos-arm64`: zipped `.app` |
| Linux x64 | `friedliver-fork-linux-x64-installer`: `.deb` | `friedliver-fork-linux-x64`: `.tar.gz` |

Builds aren't code-signed yet. On Windows choose **More info → Run anyway**. On
macOS, the first time, go to **System Settings → Privacy & Security → Open
Anyway**.

## Use the agents

First time with real accounts? [docs/TRY-IT.md](docs/TRY-IT.md) is a 10-minute
check from install to two agents talking to each other.

1. Open a folder. The Agents panel opens on the right.
2. Edits wait for you as diffs: Accept is Ctrl/Cmd+Alt+Y and Reject is
   Ctrl/Cmd+Alt+N. The "decisions waiting" item in the status bar jumps to
   whatever waits on you.
3. For the real agents, install a CLI once, then sign in from **FriedLiver:
   Agents & Accounts** (also in the New chat menu and the Accounts view). It has
   a card per agent: its status and version, its own sign-in methods, an API key
   kept in the editor's secret storage (Gemini also takes Vertex AI), which
   account is in use, sign-out, and the model and effort new chats start with
   ([details](docs/ACCOUNTS.md)):

| Agent | Install | Sign-in |
|---|---|---|
| Claude | `npm install -g @agentclientprotocol/claude-agent-acp` | Claude Code's own login in a terminal (subscription or Anthropic Console): approve on claude.ai; or an Anthropic API key |
| Codex | `npm install -g @agentclientprotocol/codex-acp` | Your browser opens OpenAI's sign-in page (ChatGPT), or an OpenAI API key |
| Gemini | `npm install -g @google/gemini-cli` | A Gemini API key (Google AI Studio) or Vertex AI. For Google-account sign-in, use Antigravity |
| Antigravity | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` (Google's installer, to `~/.local/bin/agy`; Windows: `irm https://antigravity.google/cli/install.ps1 \| iex`) | Run `agy` once in a terminal: it opens Google's sign-in page (Google AI Free, Pro or Ultra plan) |

   The older `@zed-industries/*` packages are deprecated and lack the effort
   and plan options; Agents & Accounts says when an installed adapter is too old.

4. Choose how the agent works, under the message box: the **approval** chip
   (Ask, Auto-accept edits, Full auto, Plan first, and the agent's own modes;
   Shift+Tab switches), the **model** (with switches such as Fast mode) and
   the **effort**, all as the agent offers them. Your last choices for each
   agent apply to its next chats. `/` lists the agent's commands, `#` names a
   file for it, and the bar shows how full its context is. You can give a
   new instruction while it works (see [Instructions while the agent
   works](#instructions-while-the-agent-works)).
   On a Mac, the **mic** in the message box dictates: click it and talk, and
   the words appear at the caret as you speak, while the mic turns into a
   blue pill whose bars move with your voice. It stops after 2.5 s without
   new words, on a second click or on Esc. macOS asks once for microphone and
   speech-recognition permission for FriedLiver. Recognition runs on the Mac
   whenever macOS has the language on device (otherwise Apple's server does
   it). `friedliver.voice.language` (`auto` = the system language, or e.g.
   `en-IN`, `hi-IN`) and `friedliver.voice.silenceSeconds` tune it.
   You can also talk to FriedLiver from anywhere through the Companion: hold ⌥Space (Windows: Ctrl+Alt+Space),
   say what to do, and the agent starts on your first words while you keep talking; "stop" stops it. That
   speech is recognized on the computer only and never kept ([docs/VOICE.md](docs/VOICE.md)).
5. Connect them. In a chat, start a message with `@gemini` (or `@codex`,
   `@claude`, `@antigravity`) to ask that agent; the answer comes back as a card you
   can send on. **Hand off**, **Ask** and **Pipe to** in the chat's header and
   on Agent Manager cards do the rest. When an agent asks another agent, you
   get Allow, Allow for this chat, or Deny.

The command palette has the rest under "FriedLiver": Agent Manager, Run a Task
on Several Agents, Hand Off to Another Agent, Ask Another Agent, Pipe a Chat's
Replies to Another Chat, Go to Next Decision (Ctrl+Alt+D), Accept All Agent
Edits, Manage Permissions, Get Another Agent Extension…, Move Agents to
the Center (Cmd+Shift+A; Ctrl+Shift+A outside the editor on Linux and Windows,
where it stays Toggle Block Comment), Agents & Accounts, Set API Key…, Stop All Agents, and the editor
commands below. `friedliver.connections.agentToAgent` (ask, allow or off) and
`friedliver.approvals.default` (ask, edits or full) are read from your user
settings only. `friedliver.notify.decisions` and `.finished` choose the notifications.

### Instructions while the agent works

Type (or dictate) a message while an agent is busy and it takes it into
account without starting over:

- **Agents that take a message mid-turn (Claude):** it goes into the running
  turn at once, no click needed. It shows in the chat as yours with a small
  *sent while working* mark. A message with images still waits for the end
  of the turn, and so does one the agent turns down (for example while its
  turn is still starting), keeping its place in the queue. While an
  app-control step runs, your words wait for that step's redirect, which
  stops the steps the agent had not run yet.
- **Other agents (Codex, Gemini, …):** the message waits on a card above the
  message box and goes when the turn ends. **Stop and send now** on the card
  stops the turn the way Stop does, then sends your message with a short
  note in front: what the agent was working on, that its progress so far
  stands, and your new instruction, so it carries on instead of starting
  over. Nothing is stopped unless you click it.
- `friedliver.agents.whileWorking`: `steer` (the default) as above, or
  `queue` to hold every such message for the end of the turn, as before.
  **Send now** on a waiting card still sends it into the running turn.

Anything that ends up in a chat's queue gets this behaviour, however it got
there: typed, dictated, or sent from a paired phone.

### What FriedLiver controls for each agent

Claude and Codex edit files and run commands themselves; Gemini writes through
FriedLiver. So the review looks different per agent, and
FriedLiver sets each agent's own mode to match the chat's level instead of
taking the agent's default:

| | Claude | Codex | Gemini |
|---|---|---|---|
| Edits | Claude writes the file. In Ask, its request shows the diff first (**Open diff** shows the whole file) | Codex writes the file. In Ask (Read-only), its request shows the diff first | Through FriedLiver: in Ask each write opens as a diff you accept or change |
| Commands | Claude runs them. In Ask and Auto-accept edits its request shows the command and folder | Codex runs them in its sandbox; Read-only asks before anything that writes, Workspace access runs workspace commands without asking | Gemini runs them after its own request, shown with the command |
| Manual / Edit automatically / Full auto | Manual / Accept edits / Bypass permissions (Auto when Bypass isn't offered) | Read-only / Workspace access / Full access | Auto Edit (FriedLiver reviews each write) / Auto Edit / YOLO |
| Undo and "Changed N files" | A git snapshot at the start of each turn, for every agent; outside git, from the content FriedLiver saw before each edit | same | same, plus FriedLiver's own record of its writes |

A chat you start works on **Full auto**: it goes ahead and asks only before a
payment. The first one asks you once whether that is all right, and works on
Manual until you say yes; Keep Manual there, or `friedliver.approvals.default`
(`ask` or `edits`), starts them on that instead. Chats that agents start
themselves begin on Manual. Any chat's level is changed by the chip under its
message box.

**Antigravity** (Google's `agy` CLI, with the Gemini, Claude and GPT-OSS models
your Antigravity plan offers) has no ACP mode, so FriedLiver runs it through
its own adapter over agy's documented headless mode (`--output-format
stream-json`). Headless agy can't stop to ask for approval, and its tools never
pass through FriedLiver. **Edit automatically** lets agy edit files itself
(`--mode accept-edits --sandbox`; commands are refused unless your agy settings
allow them) and **Full auto** is `--dangerously-skip-permissions`. **Manual**,
**Plan**, /discuss, Inline Edit and consultations are **talk only**: agy runs
in an empty folder of its own under a deny-by-default macOS sandbox (it can
start nothing but itself, read no project file, and write only that folder
and its own state under `~/.gemini`). FriedLiver gives it project excerpts
from its own index, and agy asks for more in a `need` block in its reply
(`{"need":[{"read":"src/a.ts","lines":"1-120"},{"search":"jsonb"}]}`), which
FriedLiver answers through the same read-only index tools, inside the project,
never secrets or ignored files, at most 5 requests a round, 3 rounds and about
24,000 characters a turn. A prompt FriedLiver marks read only (a discussion,
a read-only chat) always runs talk only, and such a chat's level can't be
changed until that ends. agy also
has no flag to ignore a repository's own agy config (`.agents/hooks.json`,
MCP servers, settings), so every agy process runs in a macOS sandbox
(`sandbox-exec`): it can't read or write any `.agents`, `.agent`, `_agents`,
`_agent` or `.gemini` folder anywhere (any case), and can write your own
`~/.gemini` only where agy keeps its state, so no turn can leave config for the
next. On top of that FriedLiver checks the project (up to the repository root
git reports) before and after each turn and refuses anything but markdown rules
and workflows there. It won't run in your home folder. **Antigravity is
macOS-only in FriedLiver for now**: Linux and Windows have no equal sandbox
wired up yet, so it refuses to start there. Its
edits don't pass through FriedLiver's diff review, but the per-turn git
snapshot still undoes them. It can be asked, consulted and handed off to like
any agent; it can't call FriedLiver's own tools, since agy reads MCP servers
only from its own config.

"Always allow" on a command adds a rule (that exact command, or a program and
its subcommand) for this workspace, kept in your profile, never in the
repository. Lines that chain, redirect, substitute or set variables never
match a rule.

Prefer another agent extension? **FriedLiver: Get Another Agent Extension…**
offers Claude Code, Cline, Roo Code, Kilo Code and Continue from Open VSX as
their publishers ship them. They work on their own, outside FriedLiver's
reviews.

The program each agent runs (`friedliver.agents.<agent>.command` and `.args`)
is read from your user settings only, never from a workspace's
`.vscode/settings.json`. API keys stay in the editor's secret storage and go
only to their own vendor's agent.

### Agents in the editor

Agents also work right where the code is, with the same reviewed diffs and
approved commands ([details](docs/EDITOR.md)):

- **Edit with Agent** (Ctrl/Cmd+I, or right-click): select code, describe the
  change, and the edit opens there as a diff to accept or reject. Start with
  `@claude`, `@codex`, `@gemini` or `@antigravity` to pick the agent; otherwise it's
  the one you last used for edits. Errors and warnings get **Fix with Agent**
  in their quick fixes.
- **Ask About Selection** sends your question with the code to a chat, and
  **Add Selection to Chat** puts the code in its message box. The code shows
  as a chip (`format.ts:12–18`) that opens those lines.
- **Review My Changes** (Source Control title bar) gives an agent your
  uncommitted diff in a new "Review: \<branch\>" chat. Say "fix it" there to
  get the fixes as reviewed edits.

### In VS Code or Antigravity instead

The two built-in extensions also install into VS Code 1.104 or newer and into
editors built on it. Download **friedliver-vscode-extensions** from the latest
**CI** run, then in the Extensions view choose **⋯ → Install from VSIX…** for
`friedliver-agents.vsix` and `friedliver-theme.vsix`. There the Agents icon sits
in the activity bar; drag it to the right-hand side bar if you want it there.

## Build it

```bash
node scripts/fetch.mjs                          # clone upstream at the pinned tag into vscode/
node scripts/prepare.mjs                        # patches, product.json, branding, built-in extensions
node scripts/build.mjs                          # npm ci + compile (dev build)
node scripts/dev.mjs [folder]                   # run from source
node scripts/build.mjs --package --installer    # minified app in VSCode-<os>-<arch>/, installer in installers/
```

`VSCODE_DIR` puts the upstream checkout somewhere else. The full guide covers
prerequisites per OS, time, disk and memory: [docs/BUILD.md](docs/BUILD.md).

| Path | What it is |
| --- | --- |
| `upstream.json` | Pinned upstream tag and commit |
| `product.json` | Names, IDs, Open VSX gallery and service overrides, deep-merged into upstream's. `null` deletes a key |
| `patches/` | Source patches, applied in file-name order |
| `branding/` | The FriedLiver mark (`mark.svg`, the outline logo) and `make-branding.mjs`, which generates `icon.png` and `overlay/` from it (Windows and macOS icons, installer pictures, watermark) |
| `extensions/friedliver-agents/` | The Agents panel, Agent Manager and reviews |
| `extensions/friedliver-theme/` | Color themes generated from `palette.json`, and the workbench defaults |
| `agent-core/` | The ACP client the agents extension bundles, and the fake agent the tests drive ([README](agent-core/README.md)) |
| `scripts/` | `fetch`, `prepare`, `build`, `dev`, `screenshot`, `check-upstream` (plain Node, any OS); `checksums.json` pins downloads that publish no checksums |
| `docs/` | [BUILD.md](docs/BUILD.md), [DEFAULTS.md](docs/DEFAULTS.md), [EDITOR.md](docs/EDITOR.md), [memory-plan.md](docs/memory-plan.md), [benchmarks.md](docs/benchmarks.md) |
| `SECURITY.md` | Threat model, how to report a vulnerability, audit findings |

Patches:

| Patch | What it does |
| --- | --- |
| `0010-drop-builtin-copilot` | No built-in Copilot extension; runs without `defaultChatAgent` |
| `0020-disable-builtin-ai-by-default` | `chat.disableAIFeatures` defaults to true, and the Chat view hides with it; without `defaultChatAgent` the setting still sets `chatSetupHidden`, so Copilot's Welcome entries, Agents-window banner and terminal hint stay hidden |
| `0030-installers-without-microsoft-only-parts` | Installers build without the Windows appx package and the tunnel CLI |
| `0035-file-associations-opt-in` | The Windows setup's "Register FriedLiver as an editor for supported file types" is unticked by default: registering for .txt, .log, .csv and the rest made Windows ask "Select an app to open this file" the next time one was opened |
| `0040-open-vsx-signatures` | Extensions from Open VSX are checked against Open VSX's Ed25519 signature with a pinned key instead of Microsoft's verifier: a mismatch is refused, an unsigned one asks first and `extensions.allowUnsigned` remembers the answer ([docs/EXTENSION-SIGNATURES.md](docs/EXTENSION-SIGNATURES.md), SECURITY.md FL-37) |
| `0100-bundle-geist-fonts` | Geist and Geist Mono ship with the app and are the default fonts |
| `0110-modern-workbench` | The workbench built from the design system: imports the generated tokens and `workbench/friedliver.css` (buttons, fields, menus, the palette, toasts, dialogs from COMPONENTS.md); menu rows and toast sizes read the tokens; custom menus and dialogs on macOS. High contrast untouched |
| `0130-chat-list-below-explorer` | The FriedLiver chat list (`friedliver-chats`) gets activity-bar order 0.5: right below Explorer on new and existing profiles, then wherever the user drags it |
| `0190-extension-icon-fallback` | An extension icon whose URL and fallback URL both fail (offline) shows the default extensions icon instead of a blank slot |
| `0200-fast-shell-env` | The extension host starts with the last launch's shell environment instead of waiting for the login shell, then gets the fresh one in the background; only non-secret variables are cached (`friedliver.fastShellEnv`, [DEFAULTS.md](docs/DEFAULTS.md)) |
| `0210-node-compile-cache-posix` | macOS/Linux: the extension host, shared process and pty host keep a writable Node.js compile cache in `CachedData/<commit>/node` (upstream: Windows only, packaged); argv.json `"node-compile-cache": false` turns it off |
| `0220-mac-windows-only-settings` | A setting tagged `friedliver:mac-windows-only` (Mac & Windows control) shows greyed out in the Settings editor on Linux, and a switch shows off there: never "on" beside "not available on Linux" |
| `0230-agents-window-opens-friedliver` | With built-in AI off (`chat.disableAIFeatures`, the default) every way into the upstream Agents window (Open in Agents, `--agents`, links) opens FriedLiver's Welcome page instead, on that folder, with what was typed kept in its Describe-a-task box (that window had no agent to send to: a request vanished into its folder picker) |
| `0240-no-wsl-profiles-by-default` | `terminal.integrated.useWslProfiles` defaults to off: looking for WSL distros runs `wsl.exe` at every start, and on a PC whose WSL needs an update that opens a console asking to install it, over the first-run setup. An extension default (`configurationDefaults`) comes too late, after that first look |
| `0250-start-behind-maya` | `--behind-maya` starts the app with its windows on no screen and in no taskbar, for Maya, the Companion, to work with (docs/VOICE.md, "Only Maya"). They show at the next ordinary start, link or focus. A card that needs the person opens in a small window under her; windows of their own are not opened again in such a run. The Mac shows no Dock icon either. |
| `0260-agent-view` | The Agent view, the look the app opens in: the list of tasks and one page beside it, with no activity bar, tabs, panel or status bar; a file opened there gets tabs. The Code view (files, code, the agent beside them) is one click away and a window opens as it was left. In both, the page is one card, 8px inside the window. In both, a button in the window’s top left corner shows and hides the side bar. `_friedliver.agentView` switches, for the extension. The Code view as its board draws it: the file list's, the terminal's and the chat's widths, Terminal first in the panel, folders marked M as their files are, the chat panel headed by its task, and the agent's lines green from edge to edge with Keep and Undo as buttons under them |
| `0140-welcome-says-friedliver` | Startup and Help → Get Started open the FriedLiver Welcome page (the Agents extension's webview; the stock page only if that extension is disabled); upstream's built-in walkthroughs (Setup's Copilot step) don't register, extensions' walkthroughs still do; never upstream's Copilot onboarding; a walkthrough step whose `onContext:` already holds (a folder is open) starts done |

### Writing a patch

```bash
node scripts/prepare.mjs                         # start from a prepared tree
# edit files in vscode/
git -C vscode diff -- src > patches/0200-my-change.patch
node scripts/prepare.mjs                         # check it applies on a clean tree
```

Leave `product.json`, `resources/linux/code.png`, the branding overlay and the
removed `extensions/copilot` out of patch diffs; `prepare.mjs` handles those.

### Checks

```bash
npm ci && npm run lint && npm test               # lint, theme tests
cd extensions/friedliver-agents && npm ci && npm run typecheck && npm test
node scripts/ui-harness.mjs                      # the webviews from a fixture, with screenshots
```

After a packaged build, `xvfb-run -a node scripts/e2e-demo.mjs
VSCode-linux-x64/friedliver /tmp/fle` drives the real app with the fake test agent (it sets
`FRIEDLIVER_TEST_AGENTS=1`, which a user's FriedLiver never has)
(an @mention, an agent asking another agent, the Agent Manager) and saves the
screenshots in `docs/screenshots/app/`.

`xvfb-run -a -s "-screen 0 1920x1080x24" node scripts/stress-demo.mjs
VSCode-linux-x64/friedliver /tmp/fls` runs 15 fake-agent chats at once (`--agents 1`
for a baseline) with the Agent Manager open beside an editor, and prints memory
by process, CPU, long tasks, typing latency and how far the views lag behind.
`--scenario idle` measures memory at rest instead. The numbers are in
[docs/benchmarks.md](docs/benchmarks.md#15-agents-at-once).

## License

Upstream Code - OSS is MIT licensed. Its `LICENSE.txt` and
`ThirdPartyNotices.txt` ship inside every build.
