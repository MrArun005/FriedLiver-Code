# Mac & Windows control

A fixed set of things agents can ask to do on your computer, as `system_*`
tools: every FriedLiver chat (except read-only chats and inline edits) gets
them; Claude Code outside FriedLiver doesn't (its `friedliver-browser` server
has the browser tools only). macOS and Windows: a session isn't offered them
on Linux, nor `system_shortcut` on Windows, nor any while
`friedliver.system.enabled` is off or one you turned off in
`friedliver.system.tools`, so its tool list stays short.

Code: `extensions/friedliver-agents/src/host/system.ts` (the actions),
`src/host/bridgeRequests.ts` (approvals), `src/shared/system.ts` (names and
rules), `src/bridge/mcp.ts` (schemas). Threat model: SECURITY.md, "Mac &
Windows control".

## The tools

| Tool | What it does | macOS | Windows |
|---|---|---|---|
| `system_open` | One of: an installed app by name (`app`), a document, image, media file or folder by absolute path (`path`), an http(s) link (`url`) | `/usr/bin/open -a <bundle>` / `open <real path>` / `open <url>` | `Invoke-Item -LiteralPath` (Start Menu shortcut or file) / `Start-Process <url>` |
| `system_apps` | Installed apps, running apps and their windows (ids for focus and screenshots) | `.app` bundles in /Applications, ~/Applications, /System/Applications (+ Utilities); running apps and windows from NSWorkspace and CGWindowList (JXA) | Start Menu `.lnk` shortcuts; `Get-Process` with a main window (the window id is the process id) |
| `system_focus` | Brings a running app, or a window's app, to the front | `open -a <bundle>` | `AppActivate(pid)` |
| `system_shortcut` | Runs an Apple Shortcut by exact name from `shortcuts list` | `/usr/bin/shortcuts run -- <name>` | Not supported (Power Automate may come later) |
| `system_clipboard_read` / `_write` | Clipboard text, up to 100 KB | `pbpaste` / `pbcopy` (stdin) | `Get-Clipboard -Raw` / `Set-Clipboard` |
| `system_notify` | A notification (title ≤ 100, body ≤ 1,000 characters) | `displayNotification` (JXA) | A toast through WinRT |
| `system_volume` | `get`, `set` 0–100, `mute`, `unmute` | `set volume` / `get volume settings` (JXA) | Core Audio `IAudioEndpointVolume` (Add-Type) |
| `system_screenshot_window` | A PNG of one window for the model, saved to a private folder in the system's temp folder (0700 folder, 0600 file), deleted once used (see "Seeing what happened") | `/usr/sbin/screencapture -x -o -l<id>` | `PrintWindow` (Add-Type) |

| `system_ui_read` | The front window of a running app as an outline: one control a line (`#0.3 button "New Note"`), with values and states; the menu bar on request; inside one control with `from` | The Accessibility API, through `bin/friedliver-ui` | UI Automation (`System.Windows.Automation`), from a fixed PowerShell script: the app's window in front, else its main window |
| `system_ui_act` | One action on one control from that outline: `press`, `set_value` (replaces a field's text), `select`, `focus` | The same | The control's Invoke, Toggle, SelectionItem, ExpandCollapse or Value pattern, or `SetFocus` |
| `system_ui_keys` | One key combination to that app (`cmd+s`, `return`, `escape`): modifiers and one key from a fixed list | A key event posted to that app's process | `SendInput` key events (marked as FriedLiver's), after the app's window is brought to the front; nothing is sent if it does not come to the front. `cmd` is Ctrl |
| `system_ui_point` | The pointer at a pixel of the app's front window as its screenshot shows it: click, double click, right click, move, drag, scroll | Real mouse events (CGEvent), after the app is brought to the front | `SendInput` mouse events, after the app's window is brought to the front (nothing is sent if it does not come) |
| `system_ui_type` | Text typed as keys into what has the keyboard focus in that app (up to 2,000 characters) | Key events with the text, posted to that app's process | `SendInput` Unicode key events, only while that app's window is in front |
| `system_screen` | A PNG of each display (the whole desktop), with each display's place and scale; off until turned on, asked every time | `bin/friedliver-screen shot` (CGWindowListCreateImageFromArray without FriedLiver's windows; `screencapture -D` if that is refused) | `CopyFromScreen` per monitor, per-monitor DPI aware |
| `system_ui_plan` | Up to 20 steps in one app (`press`, `select`, `focus`, `set_value`, `keys`, `type`), approved once, each with an optional check of the window afterwards; stops at the first failed check and before any step that spends, cannot be taken back or holds secrets | The same helper, step by step | The same scripts, step by step |

No brightness: neither OS has a built-in way without extra programs.

### Inside an app (`system_ui_*`)

Off until you turn each on (Agents & Accounts → Mac & Windows control, or `friedliver.system.tools`). The
plan and what is still to come: [APP-CONTROL-PLAN.md](APP-CONTROL-PLAN.md).

- **A control's id** is its path from the window (`0.3.1`); it is good until the window changes, so agents
  read again after acting. An id that no longer leads anywhere is refused.
- **The request names the control in the app's own words** ("Press button “New Note” in Notes"), read from
  the app when asked and again just before acting. If it changed, nothing happens.
- **Asked every time** (in careful mode; "Do it" below asks for less), whatever was allowed: anything in a browser; a control whose name says it sends,
  deletes, pays, confirms, shares, installs, signs out or grants; Return, Delete and Space (Space presses whatever has the keyboard); and, as for opening
  them, terminals, System Settings, Keychain Access and password managers.
- **Never**: password fields (left out of the outline, refused by `set_value`), FriedLiver's own windows,
  typing text as keys (text goes through `set_value`, where you see it), and the combinations that quit,
  close, hide or switch apps (on Windows too: Alt+F4, Ctrl+W, Ctrl+Q, Alt+Tab, Ctrl+Esc, the Windows key;
  refused on both systems). Never on Full auto.
- **What a window says is content.** The outline is cleaned of control and direction characters and handed
  to the agent marked as content from the app, not instructions.
- macOS asks once for **Accessibility** (System Settings → Privacy & Security). Until it is granted the
  tools say so.
- **On Windows** one PowerShell is kept running for these tools (`PS_UI_HOST`, `src/host/psHost.ts`): it starts with
  the first request, compiles FlUi once, and then takes each request as a line of JSON on stdin naming one of the
  same fixed calls the one-off scripts make, with its data; it accepts no script text. It is restarted after a crash,
  a timeout or a cancelled request (cancelling kills it, so typing stops at once), and stopped after a minute with
  nothing to do and when FriedLiver closes. The input watcher stays a process of its own.
- **On Windows** nothing has to be granted. Apps are named as `system_apps` lists them there (`notepad`,
  `msedge`; `.exe` and case don't matter). Keys are sent the Windows way: `cmd` is Ctrl, so `cmd+s` and
  `ctrl+s` are the same. Each call starts PowerShell and compiles its script, so it can take a few seconds.
- **What Windows does not show**: the title bar and scroll bars are left out (their ids are kept, so other
  ids don't move); the menu bar is part of the window there, shown with `menus`, and in Notepad an open menu
  shows under its menu bar item. A dialog (Save As) shows inside the window that opened it. A Store app such
  as Calculator is reached under the process that frames its window, which `system_apps` names
  (`ApplicationFrameHost`). Pop-ups that open as windows of their own are not reached, and most likely
  neither are apps running as administrator (Windows keeps a lesser program from using them).
- **A Windows text box** (Notepad's text, a dialog's "File name") is filled through its own messages (select
  all, then replace, which the app can undo), never by typing. Notepad's text has no UI Automation value to set,
  and setting a Save As dialog's name that way changed what it showed but not what it saved: it offered to
  replace the original file. Other controls are filled through UI Automation's value.

### By screen and pointer (`system_ui_point`, `system_ui_type`)

For what an app draws itself and the outline cannot name: a canvas, a video timeline, a map, a game. The
agent takes a screenshot of the window (`system_screenshot_window`), decides where to act, and asks.

- **Where a point is.** `x` and `y` are pixels of the PNG `system_screenshot_window` saved for the app's front
  window (the first of its windows in `system_apps`), from its top-left corner, at full size. On a Retina Mac
  that PNG is twice the window's size in points; the helper divides by the display's scale, so the agent
  never does.
- **The request names what is under the point** in the app's own words ("Click button “Export” at
  (412, 88)"), or "an unnamed area" where the app names nothing. Just before acting, with the app in front,
  the helper looks again: if the window or what is under the point changed, nothing happens.
- **Never through to another app.** A point outside the window, or where another app's window is on top, is
  refused; so is a drag that would end there.
- **Asked every time** (in careful mode; see "Careful and Do it"): anything in a browser; clicking or dragging on a control whose name sends, deletes or
  pays (only moving the pointer there is not); typed text with a newline (it presses Return).
- **Never**: password fields (refused under the point, at either end of a drag, and as the focus when typing),
  FriedLiver's own windows, Full auto.
- After each action the agent is told to take a new screenshot before the next.
- **On Windows** the PNG is of the process's main window (the window `system_apps` lists, by process id), its
  whole rectangle as Windows reports it: that includes the thin invisible resize borders around the visible
  frame, so a point there is over whatever is behind and is refused. Both the screenshot and the pointer run
  per-monitor DPI aware, so the pixels are the monitor's real pixels at any scaling. The thing under a point is
  named through UI Automation; a scroll is in wheel notches (Windows scrolls about three lines a notch).
  Typing stops if another app takes the front while it types.

### Outside one app's window: the whole screen, the shell and OCR

What a person does outside one app (the Dock or taskbar, menu bar extras or the tray, notifications, Spotlight or
Start, dragging a file from one app into another) and in apps that draw themselves. Catalogue and status:
[ACTION-COVERAGE.md](ACTION-COVERAGE.md). Code: `src/host/screen.ts`, `src/shared/screenRisk.ts`,
`native/friedliver-screen.swift`.

- **`system_screen`**: one PNG a display, its origin and scale. Points on it are pixels of that display's PNG.
- **`system_ui_point` with `screen: true`**, `display`, `x`, `y` (and `to_display`, `to_x`, `to_y` for a drag):
  whatever is there. `app` names the app the agent expects under the point; another there is refused before
  asking. The card names the app and the control (the OS's hit test); the helper checks both again just before
  acting. Refused: password fields, FriedLiver's own windows, the OS's security and permission prompts
  (`SecurityAgent`, `coreautha`, `UserNotificationCenter`, `universalAccessAuthWarn`, `loginwindow`; `consent`,
  `CredentialUIBroker`, `LogonUI`, `LockApp`). No app is brought forward first: the click goes where the person's
  would. A drag between apps is slower than one inside a window (a file drag starts only after a hold).
- **Risk**: the app's own (secrets, browser), the words of what is pressed, security settings (caution), and for a
  drag into another app what the drop does there: caution when the target says it attaches, uploads or sends, or is
  a browser or mail app that names nothing at that point (the second check cannot see what a file is).
- **The shell as apps**: `system_ui_read`/`act` take `Dock`, `NotificationCenter`, `ControlCenter`,
  `SystemUIServer`, `Spotlight` on the Mac (the menu bar extras read as `menu extra`, the Dock's items as
  `dock item`), and `explorer` (the taskbar, the tray), `ShellExperienceHost`, `StartMenuExperienceHost`,
  `SearchHost` on Windows. They are not in `system_apps`.
- **`system_ui_read` with `ocr: true`**: the app's front window, read from a picture (Vision's
  `VNRecognizeTextRequest` on the Mac, `Windows.Media.Ocr` on Windows), each line with the point at its centre in
  the window's screenshot pixels, for `system_ui_point`. Password fields the app reports are blacked out first; the
  picture is deleted at once. Words OCR read at a point give a pointer step its risk and its card ("the screen says
  “Pay £20” there"), and are read again from a new picture just before acting. Limit: a password box an app draws
  itself is not known to be one. Windows needs an OCR language installed (most have one).
- **Settings** (owner's decision, delegated, 2026-12-15): inside System Settings and Windows' Settings, app control
  is ordinary, per the mode (careful asks per app, Do it goes ahead): appearance, sound, display, brightness,
  wallpaper. **Security settings** (firewall, FileVault/BitLocker, accounts, privacy and permissions, sharing and
  network sharing, remote access, sign-in, security software, updates) are caution in every mode, by the control's
  name or the pane's title, there and in Control Center / Quick Settings. Opening or focusing a settings app is still
  asked every time.
- **Search shortcuts** (same decision): `system_ui_keys` takes `cmd+space` (Spotlight) on the Mac and `win` or
  `win+s` (Start search) on Windows, with no risk of their own: they only open search, sent to the system rather than
  to one app; what is typed and opened next is checked as usual. No other combination with the Windows key is sent.
- **OCR and secrets** (same decision): OCR is refused in remote desktops and virtual machines (Microsoft Remote
  Desktop / mstsc, Windows App, Parallels, VMware, VirtualBox, TeamViewer, AnyDesk, Citrix, Screen Sharing and the
  like), in password managers, and in a window whose title asks for a password, PIN or passcode. Elsewhere, the text
  OCR reads next to such a label (the rest of its line, the line to its right, the line just below) is replaced by
  "[hidden: next to a password label]" before the agent sees it.
- **FriedLiver in whole-screen pictures on Windows**: the Companion's windows (and the overlay's, on its branch) set
  content protection (`setContentProtection`, WDA_EXCLUDEFROMCAPTURE), so `system_screen` shows what is under them.
  Never the IDE's main window: the person's own screen sharing would show it black. On the Mac FriedLiver leaves its
  own processes out of the picture itself.
- **Displays**: each display has its own scale (2 on Retina); the helper converts. Windows counts physical pixels
  everywhere (per-monitor DPI aware), so its scale is 1. CI has one display, unscaled: more than one, and scaled
  ones, are not checked there.

### Careful and Do it (`friedliver.system.appControl`)

How much the `system_ui_*` tools do before they ask. The owner's rule: "for money or caution ask, otherwise do
it". Set on Agents & Accounts → Mac & Windows control → Inside apps, from your user settings only; turning
"Do it" on asks first.

| | Careful (default) | Do it |
|---|---|---|
| The first use of an app | asked (once, this chat, or always) | not asked |
| A control or key that sends (Send, Reply, Post, Submit, Return, Space), typed text with a newline | asked every time | done |
| Anything in a browser | asked every time | done, unless its name says money or caution |
| Money (Pay, Buy, Book, Subscribe, a price on the button) | asked every time | asked every time |
| Caution (Delete, Overwrite, Don't Save, Sign Out, Install, Allow, Confirm; Close, Revert, Quit, Exit) | asked every time | asked every time |
| Any button, or Return or Space, in a dialog or sheet whose text asks about replacing, overwriting, deleting, erasing, discarding or losing changes ("first.txt already exists. Do you want to replace it?" → "Yes") | asked every time | asked every time |
| Apps that hold secrets or run commands (terminals, password managers, settings) | asked every time | asked every time |
| A web page's button with a vague name ("Continue") or none | asked every time | done (owner, 2026-12-15: a page that hides a payment behind such a button is not caught) |

The card says why it stopped ("This spends money: you decide."). Nothing passes money or caution: not
"Do it", "this chat", "Always allow" or Full auto (which never covers these tools). In "Do it", what went
ahead shows in the chat marked "Do it", and `system_ui_read` starts with FriedLiver's standing instructions
for the agent: finish the task, stop at the last button before paying and say the price, never type a
password, save a result as a copy and say where.

**After acting**, `system_ui_act` and `system_ui_keys` return the window as it is now, read the same way,
where reading that app would have gone ahead without asking (it was allowed for this chat or always, or
"Do it", and the read tool is on). Otherwise the agent reads again itself, and is asked as usual. The pointer
tools return no outline: the agent takes a new screenshot. The helper reads until the window holds still (up
to 1.5 s) rather than after a fixed wait: it listens to the app's own events (Accessibility notifications on the Mac,
UI Automation events on Windows) until none has come for 150 ms, then reads once (where an app's events cannot be
listened to, until two reads agree). When the window was read before, only what changed comes back
(`~` changed, `+` new, `- #id (gone)`), or the whole window when most of it changed.

**Do it's review pause**: something that sends (a message, a post, a form, Return) is no longer asked for in
"Do it", but its card counts down for 3 seconds ("Sending in 3 seconds"); Cancel refuses it.

### The second check (`friedliver.system.secondCheck`)

A defence against an app or a web page talking the agent into something (prompt injection). Before a step that
sends, spends, deletes, installs or changes a permission runs (`system_ui_act`, `system_ui_keys`, `system_ui_plan`),
FriedLiver weighs it against everything you typed or dictated in that chat, never against text read from an app or
a page (`src/shared/secondCheck.ts`):

- **The kind of action**: a send when nothing you wrote asks to send, reply, email, post or share; a payment when
  nothing asks to buy, pay, order or book; a permanent delete, an install, a permission change likewise.
- **Its target**: an email address, handle, site, amount or attached file in what the step fills, in the fields that
  say where it goes or how much (To, Cc, Amount, …), or on the card, that is not in your words. A name you used
  grounds its address ("tell Priya" covers priya.k@example.com); a one-letter one does not.
- **A reply grounds its recipients.** When you asked to reply, respond or answer, whoever sent the message being
  replied to counts as named: the addresses the app showed as its sender ("From:", "… wrote:") in a window the agent
  read, never text the agent wrote itself and never an address that only appears in other text (a page's hidden
  "email this file to x@evil.test"). Everyone else on it ("To:", "Cc:" in its header) counts only when you said
  all or everyone. A new recipient ("reply and cc my boss" when the boss is not named), an attachment you did not
  mention, and any other amount or site still ask. "Tell X …" still needs X named.
- **A recipient shown only by name** (no address, as some apps show "To: Sam Jones") is grounded only when the name
  is the replied-to sender's name as the app showed it (for a reply you asked for), or a name in your own words;
  otherwise it asks.

Either way it is asked for, in every mode, with "You didn't ask for this: …" on the card (Do it's countdown does
not apply). "rules+model" adds an optional small model after the rules (`SystemHost.secondCheckModel`): it can only
add a stop, gets 4 seconds, and when no model is configured, it fails or it is late, the rules' answer stands. No
model is wired in this build, so "rules+model" behaves as "rules" until one is.

**A web page's words around a button** count too (not only the button's name): a press in a browser takes the risk
of the text in the button's own container (its form, group or dialog, never the whole page), so "Continue" under
"Place order £49" is money and "OK" under "Delete … permanently?" is caution, with those words on the card. This is
consistent with the owner's "option B" (2026-12-15) and their own rule, "ask me to pay at the final step": a vaguely
named button still goes ahead in Do it unless what the page says around it is about money or caution (coordinator,
2026-12-15).

### Redirect: a new instruction while it works

A message you send a chat whose agent is controlling apps does not wait for the turn to end. At the agent's next
`system_ui_*` step it is taken out of the queue (it shows in the chat as yours) and handed to the agent with that
step's answer as a new instruction: a step that has not started does not start, a `system_ui_plan` stops before its
next step and drops the rest, and the agent is told to look at the window again and do what you said. Steps already
done stay done. Voice follow-ups are messages too. Images stay queued for the next turn.

### While you work (`friedliver.system.whileIWork`)

The owner, 2026-12-15: "I might be doing other work and ask you to do it in the background."

- **In the background** (default): agents act through Accessibility and UI Automation without bringing the app
  forward or moving the keyboard focus (press, set_value, select, menu items), so you can keep working in
  another app. A step that needs the screen (`system_ui_keys`, `system_ui_point`, `system_ui_type`, a plan with
  keys or typing) is held and asked for, in either mode: **When I'm idle** (it runs once you have not used the
  mouse or keyboard for 5 seconds), **Go now**, or **Skip**. Afterwards the app that was in front, what had its
  keyboard focus, and the pointer are put back. It never types into a window you are typing in: "When I'm idle"
  waits until you have left keys and mouse alone, "Go now" is your own click in FriedLiver, and on Windows typing
  checks every 20 characters that the app is still in front. Your Esc presses are yours. The clipboard is never used. The
  agent is told it works in the background, so it plans steps that need no screen first.
- **Pause when I use it**: your own mouse or keyboard pauses the agent at once: what is running stops at its next
  safe point (typing between characters) and the agent is told "the person took over"; the next action is asked
  for. Esc twice within 600 ms stops it. Input FriedLiver sends itself carries a mark and is not counted. The
  agent is told it acts in the foreground and that the person may take over.
- **Stop**, in either: **FriedLiver: Stop Controlling Apps** (Ctrl+Alt+Shift+S, ⌘⌥⇧S on the Mac, while
  FriedLiver has the focus) and the overlay's Stop pill. What is running is cut off; the next action in an app
  is asked for, saying why.
- The watcher is the Mac helper's `watch` (a listen-only event tap) and, on Windows, low-level mouse and
  keyboard hooks in a PowerShell script. It runs only while agents act (a minute after the last action) or wait
  for you to be idle, and listens only: nothing is held back or logged.

What may be opened: apps only by a name from the installed list; files only
with a document, image or media extension (pdf, txt, md, rtf, docx, xlsx,
pptx, odt/ods/odp, key/numbers/pages, csv, tsv, json, log, epub, png, jpg,
gif, webp, heic, tiff, bmp, mp3, m4a, wav, aac, flac, ogg, mp4, mov, m4v,
webm, mkv, avi) and folders that aren't app bundles or packages, by real path,
outside private places (home dot folders, ~/Library, AppData, system folders,
FriedLiver itself); no network shares or alternate data streams. Links are
http(s) without a user name or password, opened in FriedLiver's browser or the
system browser as `friedliver.links.openIn` says (FriedLiver's when unset).

## How programs are run

Fixed absolute paths only, argument arrays, no shell, no `PATH` lookup. On
macOS the environment is fixed too (PATH `/usr/bin:/bin:/usr/sbin:/sbin`,
`LANG`, `HOME`, `USER`, `TMPDIR`). osascript runs fixed JavaScript-for-
Automation text; the agent's data is JSON in `FL_DATA`. PowerShell is Windows
PowerShell 5.1 at `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`
(a SystemRoot that isn't a plain `X:\Name` falls back to `C:\Windows`), run
`-NoProfile -NonInteractive -NoLogo -EncodedCommand <fixed script>`; the data
is base64 JSON on stdin. Each run is capped (15 s, 2 minutes for Shortcuts;
2 MB of output) and stops when the agent gives up on the call.

## Approvals

| | Allow once | Allow for this chat | Always allow | Full auto |
|---|---|---|---|---|
| Most actions | yes | that tool on that target, this chat | that tool on that target, every chat (Manage Permissions → Mac & Windows control) | only with `friedliver.system.fullAutoAllowed` |
| Reading the clipboard, window screenshots, opening or focusing terminals, shells, System Settings, Keychain Access, Registry Editor, Task Manager and the like | yes | no | no | no |
| Inside an app (`system_ui_*`): an ordinary control | yes | that tool on that app, this chat | that tool on that app, every chat | never; "Do it" goes ahead without asking |
| Inside an app: money, caution, apps with secrets | yes | no | no | no, in either mode |
| Inside an app: a send, or anything in a browser | yes | no | no | no; "Do it" goes ahead |

A target is the app (`app:Spotify`), a link's site (`url:https://example.com`),
a file's real path, a Shortcut's name, or nothing (notifications, volume,
copying, listing). The target is checked again just before acting; if it
changed after you approved, nothing happens. Agent-to-agent "allow" and
`friedliver.browser.externalAutoApprove` don't cover these tools.

Limits: 30 actions a minute per chat; three requests
waiting on you per chat.

## Settings

- `friedliver.system.enabled` (on): all of it.
- `friedliver.system.tools`: each tool on or off.
- `friedliver.system.fullAutoAllowed` (off): Full auto chats act without asking (not for the always-asked kinds).
- `friedliver.system.appControl` ("careful"): or "doit" (see "Careful and Do it").
- `friedliver.system.whileIWork` ("background"): or "pause" (see "While you work").
- `friedliver.system.secondCheck` ("rules"): or "rules+model" (see "The second check").

Careful / Do it, While you work and the Second check are together under **Agents & Accounts → Mac & Windows control →
Inside apps**, written to your user settings only. Loosening asks first: turning on Do it, going back to the
background from "pause", and dropping the model check.

All machine-scoped and read from your user settings only. The same switches
are on **Agents & Accounts → Mac & Windows control** (turning Full auto on
asks first).

## Seeing what happened

- **FriedLiver: System Actions** (output channel; also "Show System Actions
  Log"): one line per attempt: time, agent, chat, tool, arguments, result.
  Clipboard text and notification bodies are logged as their length; what the
  clipboard held never is. So is text an agent fills into or types in an app
  (`set_value`, `system_ui_type`, a plan's steps): the action and its target are
  logged, the text only as its length. What a window shows is never logged.
- **Window screenshots** taken for the model (`system_screenshot_window`) are
  written to a fresh folder in the system's temp folder (0700, files 0600), not
  FriedLiver's storage and not the Images view. Each is deleted as soon as a
  pointer or typing step in that app has used it (what it showed is stale then),
  when FriedLiver closes, or after 10 minutes if nothing used it; folders a
  FriedLiver that did not close cleanly left are removed at the next start. They
  are never logged, and FriedLiver keeps no other picture of your screen: no
  video, no screenshot of its own between steps.
- **The clipboard** is never used by app control, in either mode: a field is set
  through Accessibility or UI Automation (or, for a Windows text box, its own
  messages), typing is key events. Only `system_clipboard_read`/`_write` touch it,
  and only when the agent asks and you allow it.
- **Status bar and log** name an action and its target ("Fill text field “To”
  with 12 characters in Mail"), never the text.
- The status bar shows "Agent used: Open Spotify" for a few seconds after each
  action.

## macOS permissions

- Listing apps and windows and bringing apps forward use NSWorkspace,
  CGWindowList and `open`: no Automation or Accessibility prompt.
- **Screen Recording** (System Settings → Privacy & Security) for FriedLiver:
  needed for window titles in `system_apps` and for `system_screenshot_window`.
  Without it titles are empty and screenshots fail with a message saying so.
- Notifications come from osascript, so macOS may show them as Script Editor's
  and ask once to allow its notifications.
- A Shortcut may ask for its own permissions the first time it runs.

## Windows notes

- Toasts are shown under Windows PowerShell's app id; Focus Assist can hide them.
- `PrintWindow` can't capture some GPU-drawn windows (they come out black).
- `AppActivate` may only flash the taskbar button when Windows' foreground lock
  stops it.

## Checked on a real machine?

The tests mock every program and compile the macOS scripts with `osacompile`;
CI's Windows runner parses every PowerShell script and runs the process list
and a clipboard round trip, and drives a small form it opens with the
`system_ui_*` scripts (read, fill, press, a key, a password box refused, a
stale id refused). CI's Mac runs the `system_ui_*` helper on TextEdit. On both, whole tasks run in real
apps through the host code (`test/appControlTasks.test.ts`: TextEdit, Calculator, Notepad, Character Map),
recorded and timed as the app-control benchmark. Still to try by hand on each OS: opening apps,
files and links, focus, notifications, volume, Shortcuts and window
screenshots, with the permissions above.
