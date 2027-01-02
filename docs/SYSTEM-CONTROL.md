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
| `system_open` | One of: an installed app by name (`app`), a document, image, media file or folder by absolute path (`path`), an http(s) link (`url`; with `in`, an installed browser by name, the link opens straight there: the quickest way to a page or a search, same link checks) | `/usr/bin/open -a <bundle>` / `open <real path>` / `open <url>` / `open -a <browser> <url>` | `Invoke-Item -LiteralPath` (Start Menu shortcut or file) / `Start-Process <url>` / `Start-Process <browser> -ArgumentList <url>` |
| `system_apps` | Installed apps, running apps and their windows (ids for focus and screenshots) | `.app` bundles in /Applications, ~/Applications, /System/Applications (+ Utilities); running apps and windows from NSWorkspace and CGWindowList (JXA) | Start Menu `.lnk` shortcuts; `Get-Process` with a main window (the window id is the process id) |
| `system_focus` | Brings a running app, or a window's app, to the front | `open -a <bundle>` | `AppActivate(pid)` |
| `system_shortcut` | Runs an Apple Shortcut by exact name from `shortcuts list` | `/usr/bin/shortcuts run -- <name>` | Not supported (Power Automate may come later) |
| `system_clipboard_read` / `_write` | Clipboard text, up to 100 KB | `pbpaste` / `pbcopy` (stdin) | `Get-Clipboard -Raw` / `Set-Clipboard` |
| `system_notify` | A notification (title ≤ 100, body ≤ 1,000 characters) | `displayNotification` (JXA) | A toast through WinRT |
| `system_volume` | `get`, `set` 0–100, `up` and `down` (by 10), `mute`, `unmute` | `set volume` / `get volume settings` (JXA) | Core Audio `IAudioEndpointVolume` (Add-Type) |
| `system_screenshot_window` | A PNG of one window for the model, saved to a private folder in the system's temp folder (0700 folder, 0600 file), deleted once used (see "Seeing what happened") | `/usr/sbin/screencapture -x -o -l<id>` | `PrintWindow` (Add-Type) |

| `system_ui_read` | The front window of a running app as an outline: one control a line (`#0.3 button "New Note"`), with values and states; the menu bar on request; inside one control with `from` | The Accessibility API, through `bin/friedliver-ui` | UI Automation (`System.Windows.Automation`), from a fixed PowerShell script: the app's window in front, else its main window |
| `system_ui_act` | One action on one control from that outline: `press`, `set_value` (replaces a field's text), `select`, `focus` | The same | The control's Invoke, Toggle, SelectionItem, ExpandCollapse or Value pattern, or `SetFocus` |
| `system_ui_keys` | One key combination to that app (`cmd+s`, `return`, `escape`): modifiers and one key from a fixed list | A key event posted to that app's process | `SendInput` key events (marked as FriedLiver's), after the app's window is brought to the front; nothing is sent if it does not come to the front. `cmd` is Ctrl |
| `system_ui_point` | The pointer at a pixel of the app's front window as its screenshot shows it: click, double click, right click, move, drag, scroll, and `path`, a drawn stroke (up to 200 points, smoothed: mouse down, through each, up) | Real mouse events (CGEvent), after the app is brought to the front | `SendInput` mouse events, after the app's window is brought to the front (nothing is sent if it does not come) |
| `system_ui_type` | Text typed as keys into what has the keyboard focus in that app (up to 2,000 characters) | Key events with the text, posted to that app's process | Only while that app's window is in front: into a Win32 text box (Notepad's text, a dialog's box) through the box's own messages, a word or so at a time (`EM_REPLACESEL`); anywhere else `SendInput` Unicode key events. The field is read before and after, and the text checked (see "Typing on Windows") |
| `system_ui_annotate` | Draws on screen over an app's window to explain: a circle, an arrow, a highlight or a short note; never clicks or types. With `step` and `wait`, a lesson step that waits for the person to do it (see "Show me how") | `bin/friedliver-pointer` | The pointer's PowerShell overlay |
| `system_window` | An app's front window on its screen: `tile_left`, `tile_right` (half the usable area), `maximize`, `full_screen`, `restore`, `minimize` | `AXPosition`, `AXSize`, `AXFullScreen`, `AXMinimized` on the window, through `bin/friedliver-ui`, on the screen's visible frame (no menu bar or Dock); never keys | `SetWindowPos` / `ShowWindow` on the process's main window, on the monitor's work area (no taskbar), the visible frame measured by DWM; `full_screen` covers the whole monitor (Windows has no full-screen mode for any window) |
| `system_ui_say` | A short reply on screen (280 characters, bold, code, line breaks) in a card by the corner pill; never clicks or types | `bin/friedliver-pointer` | The pointer's PowerShell overlay |
| `system_screen` | A PNG of each display (the whole desktop), with each display's place and scale; on by default, asked every time | `bin/friedliver-screen shot` (CGWindowListCreateImageFromArray without FriedLiver's windows; `screencapture -D` if that is refused) | `CopyFromScreen` per monitor, per-monitor DPI aware |
| `system_ui_plan` | Up to 20 steps in one app (`press`, `select`, `focus`, `set_value`, `keys`, `type`), approved once, each with an optional check of the window afterwards; stops at the first failed check and before any step that spends, cannot be taken back or holds secrets | The same helper, step by step | The same scripts, step by step |
| `system_files` | Files and folders directly: `list`, `create_folder`, `create_file` (a new plain text file with all of its text; nothing that runs), `move`, `copy`, `rename`, `zip`, `unzip`, `trash` (up to 100 at once). Never replaces a file, never deletes for good, follows no links, stays out of system folders, settings, keys and dot folders. Asked first; in Do it only the bin asks; not in a like-a-person voice request | Node; Trash through `NSFileManager` | Node; Recycle Bin through `SHFileOperation` |
| `system_setting` | One setting on or off, read back afterwards: `dark_mode`, `file_extensions` (Windows) | System Events' appearance (asks for Automation once) | The user's own registry values, and the running apps told |
| `system_table` | A `.csv` or `.tsv` file directly: `add_row` at the bottom (every other cell stays as written), `sort` by a column (numbers, dates or words; the first row stays on top), `total` row, `add_column` from two others, `sums` per group (only tells). Exact decimal sums; other cells stay letter for letter; up to 20 MB. The file as it was goes to the bin first. Asked first, not in Do it; not in a like-a-person voice request | Node; Trash through `NSFileManager` | Node; Recycle Bin through `SHFileOperation` |
| `system_document` | Office documents without a window, by LibreOffice itself: `.ods .xlsx .xls .csv`, `.odt .docx .doc .rtf`, `.odp .pptx .ppt`. Every change in one call of about a second (cells and formulas, sort, looks, freeze, conditional formatting, pivot tables, charts; text with headings, lists and a table of contents; slides), or `save_as` another kind, PDF too. Only while a chat works in the **background**: in front of you it uses the app's window, where you see it (reading a file is allowed in both). It works on a copy with macros and links off and a LibreOffice profile of its own, refuses formulas that reach outside the file, writes the file only once the copy opened again (a `.csv` keeps its separator, line ends and numbers as written), and puts the file as it was in the bin. Refused while an app has the file open. Asked first, not in Do it or Full auto | LibreOffice's own Python (`LibreOffice.app/Contents/Resources/python`); its tests pass on a Mac in CI | LibreOffice's own Python (`program\python.exe`); its tests pass on Windows in CI. Linux: `soffice` and `python3-uno`, tested |

**Linux, an app that names no controls (GIMP):** each step's answer brings the window's picture, steps sent together bring one, a plan takes `click`,
`double_click` and `drag` at pixels of it, and `system_ui_save` types the whole path into the app's dialog and says "saved" only once the file is there.

No brightness: neither OS has a built-in way without extra programs.

### Inside an app (`system_ui_*`)

On by default on the Mac and Windows, in Careful (each app asked first), so an agent can use apps from a fresh install;
turn any of them off in Agents & Accounts → Mac & Windows control, or `friedliver.system.tools`. The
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
  close, hide or switch apps (on Windows too: Alt+F4, Ctrl+W, Ctrl+Q, Alt+Tab, Ctrl+Esc; refused on both
  systems). The Windows key only with a key from its own list (below): never Win+V (the clipboard history) or Win+R
  (the Run box). Never on Full auto.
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
  as Settings or Calculator is reached by its own process name (`SystemSettings`), through the
  `ApplicationFrameHost` frame that holds its window (or under `ApplicationFrameHost` itself, as `system_apps` names
  it). **Pop-ups** that open as windows of their own (a context menu, a submenu, a drop-down list, a tooltip, a XAML
  flyout, a browser's menus) are read after the app's window as roots `#2`, `#3`, … (front first; `1` is the menu
  bar on the Mac), and acted on like any control; acting on one does not bring the window forward (that would close
  it). A menu item with a submenu ("Compress to", "Send to") is opened, not invoked. The shell's own windows (Start,
  search, Task View, the notification centre) are found by `EnumWindows` as well, since UI Automation's root does not
  list them. Apps running as administrator are most likely not reached (Windows keeps a lesser program from using them).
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

- **Typing on Windows** (`PtType` in `src/host/system.ts`, the check in `src/shared/typedCheck.ts`). Key events are
  not a reliable way to put text into every app: each character goes as a `VK_PACKET` key event, which the app's
  thread turns back into a character when it gets to it, and nothing confirmed that it did. A live test on Windows 11
  ended with "Hello from ya" in Notepad for a request to type "Hello from Maya"; earlier demos showed characters
  taken as the one after them ("rrrst aay tt work"). So:
  - When the keyboard is in a **Win32 text box** (class `Edit`, a rich edit such as Windows 11 Notepad's
    `RichEditD2DPT`, WordPad's, or a WinForms text box), the text goes in through the box's own message
    (`EM_REPLACESEL`, which the app can undo), at the caret and over any selection, as typing would: a word or so at a
    time (at most 12 characters), paced like typing (6 ms a character), so the person sees it written and Stop or a take-over cuts it off
    between pieces. It stops if the app loses the front or the box loses the keyboard. A line break is the box's own
    (Return in a multi-line box); a one-line box with a line break in the text is typed as keys, so Return still
    answers its dialog. Read-only and password boxes are never written this way.
  - **Anywhere else** (a browser, a XAML app, a terminal) it is typed as key events as before, each one waited for by
    the window's thread and by the thread of the window that has the keyboard.
  - Either way the focused field is **read before and after** (its UI Automation value, else its text, up to 20,000
    characters), held still for up to 1.5 s, and FriedLiver checks the field now holds the text where it was typed
    (`checkTyped`: the text before, with the typed text at one place, over any selection; case, curly quotes and long
    dashes aside, and with whatever the app adds right after it, such as an address bar's completion or a closing
    bracket). When it does, the answer says so. When keys went missing in a field whose value can be set, and where
    they belong is clear, FriedLiver sets the field to what it should hold (only while it still holds what was read)
    and reads it again. Otherwise the answer is not "Typed": it says what the field shows and which characters did
    not arrive, and the agent reads the window and fixes only that. A field that cannot be read is not checked this
    way (the window is still read afterwards, as for every step).

- **A drawn stroke (`path`).** `points` is a list of `[x, y]` pixels of the same screenshot (2 to 200); FriedLiver
  smooths it (a Catmull-Rom curve with a point every few pixels) and the helper presses the button at the first,
  moves through each, and lets go at the last, so a drawing app sees a pen. Every point must be inside the window,
  with the app on top there (Windows checks each point, the Mac every fifth and both ends); the end must not be a
  password field. It is asked like a drag: a stroke that ends on a Pay or Send button asks every time.

### Arranging windows (`system_window`)

For "split the window", "full screen", "both in full window": an app's front window, moved and sized by the window
system's own attributes, never by keys or the pointer, so nothing inside the app is pressed and its risk is none. Off
until you turn it on, like the other tools that act inside apps; FriedLiver's own windows are refused. **While you
work** (`whileIWork` "background"), moving your windows is yours to ask for: unless your own words in the chat ask to
split, tile, maximize, minimize, restore, resize, arrange or full-screen windows, it asks, saying "You didn't ask for
this" (the second check). The answer says where the window is now and the screen's usable area, so the agent can
check its work.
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
  drag into another app what the drop does there: caution when the target says it attaches, uploads or sends, is
  a mail app that names nothing at that point, or is a browser, with the files on the card (the second check cannot see what a file is).
- **A browser's Open dialog** (`src/host/filePanel.ts`): accepting it, by its button, a click, a double click, Return or a
  typed path, hands the file to the website. It is asked for each time, with the file on the card and held to it, whatever
  the agent says of the step. Linux' helper says of a window whether it is a file chooser and which app's window it stands
  over (`panel`), since the desktop's portal draws it for the browser. A Save dialog and an editor's own go on as they were.
- **A click where the person's pointer is** (`system_ui_point` with `at: 'pointer'` and `click`, `double_click` or
  `right_click`, nothing else): a spoken "click", "double click" or "right click" ([VOICE.md](VOICE.md), instant
  commands). It is FriedLiver's own call, never an agent's: `parseCall` refuses `at` in any form, the MCP tool does
  not offer it, and the host checks the call's shape again (`pointerHere` in `src/bridge/protocol.ts`), because an
  agent cannot see where the person's pointer is and would be clicking a spot nobody chose. The host reads the
  pointer once, the first time the call is prepared (`friedliver-screen here` on the Mac: a new `CGEvent`'s location;
  on Windows `GetCursorPos` in PowerShell, with the same DPI awareness as every screen point, `FlScreen.Aware`), as a
  display and a pixel of its `system_screen` PNG, and keeps that spot for the check again just before acting, so a
  hand moved to the approval card does not move the click. From there it is a `screen: true` point
  (`ScreenControl.preparePointer` in `src/host/screen.ts`): what is there is named the same way, with the same
  refusals (and the Mac Companion, whose bundle is named `Companion`), and the same risk, so the card names the app
  under the pointer, an app that holds secrets is asked for every time in every mode, and the helper checks the same
  app and control before it clicks. Nothing is clicked when no app can be named there. On Linux the helper reads the pointer (`here`,
  `xdotool getmouselocation`; under Wayland refused, saying so). Really clicked on CI: on Windows by `test/systemPointer.test.ts` (a form's Count button, counted
  exactly once a click); on the Mac and Windows by the coverage suite (`test/appControlCoverage.test.ts`, "a spoken
  "click" clicks what is under the pointer, once": a test page's button in Safari / Edge, whose server must count
  exactly 1, then 2). Until 2026-12-21 the coverage task showed the card only, so on the Mac the click itself had not
  been made on CI; the new task is unverified until its next run.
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
  to one app; what is typed and opened next is checked as usual. The tool says which shell process is in front
  afterwards (Start and search are drawn by different processes from one Windows to the next).
- **The system's own shortcuts** (owner, 2026-12-16: "every option the OS gives"), also sent to the system as a
  keyboard would, each card saying what the shortcut does. On Windows the Windows key is a modifier for a fixed list:
  Win+arrows (snap, maximise, restore), Win+Shift+arrows, Win+Home, Win+D, Win+M, Win+Shift+M, Win+E, Win+I, Win+A,
  Win+N, Win+B, Win+T, Win+X, Win+Tab, Win+Ctrl+D, Win+Ctrl+Left/Right (virtual desktops), Win+Shift+S (a screen
  snip) and Win+1 to Win+9; **Win+L (lock) is caution**; Win+V (clipboard history) and Win+R (the Run box, which runs
  any command) are refused, as is anything not listed. On the Mac, Mission Control's keys, the keyboard's way to what a
  trackpad swipe does: ⌃↑ (Mission Control), ⌃↓ (the app's windows), ⌃← and ⌃→ (the Space on either side).
- **Keys into another process's panel** (Mac): while the app has the keyboard focus, keys and typing go through the
  system as a keyboard's would, so they reach an Open or Save panel a sandboxed app has another process draw
  (Safari's "Choose Files to Upload"); otherwise they go to the app's process only, as before. Text goes into such a
  panel without the system where the panel takes it so: as key events to the process that draws it, else put in at the
  cursor through Accessibility (told by the first character, read back). Neither can reach another program. Only a panel
  that takes neither, and single keys (Return, ⌘⇧G), still go through the system.
- **Typing never goes on into a prompt**: what has the keyboard is looked at before every character that goes through
  the system (Windows and Linux: all typed as keys; the Mac: into sheets and Open or Save panels; elsewhere there the
  text is posted to the app's own process, which no other app gets, and is checked every 10 events). A password field
  that takes the keyboard stops it too, the app's own included, however slow the app is to say so (where asking would
  take over 30 s for the text, none of it is typed), and so does not being told. The step then fails and says how many
  characters were typed, so that the whole text is not typed again.
  - **Linux**: the look and the key are one step to the X server, which takes nothing from any other program between them:
    a window that takes every key, one that was open all along too, gets none of a text the keyboard's layout has. An
    app's own open menu or list takes every key as well; X is asked whether a key reaches the app before anything goes
    into it. A helper that freezes in that step is ended within about a second.
  - **What can still go astray**: the characters on their way in the moment something takes the keyboard. On Linux that is
    one, into a password field of the app's own window, or anywhere while the person holds a modifier key (xdotool
    types then). On Windows, and on the Mac for what goes through the
    system, the look and the key are two steps, so one character can go to what came up between
    them, and more if the system or the app is late to say that the keyboard moved. LibreOffice's sheets are asked only
    whether the window still has the keyboard (asking about its controls while a cell is typed in crashes it).
  - **An app that answers nothing** (Linux: a GTK dialog opened from inside AT-SPI's press) is asked once more; then only
    the X server says where the keys go, and the answer says the text was not read back. GTK buttons are pressed by a real
    click where that is possible, so that such a dialog does not come about.
  - **Read back** (all systems, one rule: `src/shared/typedCheck.ts`, and the Linux helper's own copy): the field must hold the text where it was typed, not merely a copy that was there before; a
    character that is not in it fails the step, by name. What the app writes its own way (commas in a number, a spelling
    put right, a smiley) is no failure, and the answer shows it. A character on no key of the layout is given a spare
    key while the app takes it.
  - **The Mac's secure keyboard entry** (a password prompt; also Terminal's setting, some password managers) on before the
    typing: nothing is typed into a sheet or an Open or Save panel until it is off, and the step says why.
- **Typing stops loudly** (Mac): typing stops with an error rather than sending text on to whatever took the
  keyboard. Where the field says what it
  holds (never a password field), it is read back after typing: text that plainly stopped short is typed once more
  from where it stopped, and if it still is short the step fails, never a silent success (CI: TextEdit kept "Replaced"
  and dropped " typed by pointer").
- **Tooltips** (Mac): a tooltip is a window of its own with nothing in the accessibility tree; `system_ui_read`
  reads the app's tooltip on screen from its picture (OCR, with OCR's refusals) and adds it after the outline. On
  Windows a tooltip is one of the app's pop-ups.
- **OCR and secrets** (same decision): OCR is refused in remote desktops and virtual machines (Microsoft Remote
  Desktop / mstsc, Windows App, Parallels, VMware, VirtualBox, TeamViewer, AnyDesk, Citrix, Screen Sharing and the
  like), in password managers, and in a window whose title asks for a password, PIN or passcode. Elsewhere, the text
  OCR reads next to such a label (the rest of its line, the line to its right, the line just below) is replaced by
  "[hidden: next to a password label]" before the agent sees it.
- **FriedLiver in whole-screen pictures on Windows**: the Companion's windows and the FriedLiver pointer's overlay
  windows set content protection (`setContentProtection`; the overlay's `SetWindowDisplayAffinity` with
  WDA_EXCLUDEFROMCAPTURE, else WDA_MONITOR), so `system_screen` shows what is under them. The overlay's process is
  also one of FriedLiver's own, refused as a target. CI's overlay checks and recordings start the host with
  `FRIEDLIVER_POINTER_CAPTURABLE=1` so their screenshots see the pointer; one check runs without it and finds the
  pointer left out.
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
| A control or key that sends (Send, Reply, Post, Submit, Return, Space), typed text with a newline. Return (or a typed newline) is a send in a message composer (a messaging app, or a box named for a message, reply, comment or chat), an editor's terminal, and a one-line field; in an editor or word processor (VS Code, Antigravity, Notepad, TextEdit, Word…) it is a new line, and in a browser's address bar it goes to the address (the browser's own risk), so neither is a send. What the text says never makes it one. | asked every time | done |
| Anything in a browser | asked every time | done, unless its name says money or caution |
| Money (Pay, Buy, Book, Subscribe, a price on the button) | asked every time | asked every time |
| Caution (Delete, Overwrite, Don't Save, Sign Out, Install, Allow, Confirm; Revert, Quit, Exit, Close All) | asked every time | asked every time |
| Closing a window or tab (its close button, Close, Close Window, Close Tab, ×) while it shows unsaved changes, or when FriedLiver can't tell | asked every time | asked every time |
| Closing a window or tab with nothing unsaved | asked for the app, as any control | done |
| Any button, or Return or Space, in a dialog or sheet whose text asks about replacing, overwriting, deleting, erasing, discarding or losing changes ("first.txt already exists. Do you want to replace it?" → "Yes") | asked every time | asked every time |
| Apps that hold secrets or run commands (terminals, password managers, settings) | asked every time | asked every time |
| A web page's button with a vague name ("Continue") or none | asked every time | done (owner, 2026-12-15: a page that hides a payment behind such a button is not caught) |

The card says why it stopped ("This spends money: you decide."). Nothing passes money or caution: not
"Do it", "this chat" or "Always allow". Full auto has a rule of its own (the next section). In "Do it", what went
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

**Time around each step** (a measured Linux run of 2026-12-21 saw about 2 s around a 0.8 s click):
- *The card, then the check again.* A click, a key or typing is worked out once for its card (the app looked up, the
  control or the keyboard focus asked about). Just before acting it is checked again: the helper is asked the same
  question, and when the app answers exactly as it did, its process still runs, the read the call names still holds
  and FriedLiver's own notes on the window are unchanged, the card is what is acted on (`Prepared.again`). Anything
  else, a failure included, works the step out again in full, as before; so does a card that read more than the
  control (the page around a vague browser button, a window's unsaved work, what a document holds).
- *After acting*, the window is read until it holds still, as above: 150 ms of quiet on the Mac and Windows, two
  reads 120 ms apart that agree on Linux, at most 1.5 s (`SETTLE_MS`). Unchanged. The pointer tools do not read
  after acting (the agent takes a new screenshot).
- *"When I'm idle"* waits until 5 s after the person's last mouse or key input the watcher heard; when it has heard
  none since it started listening, 2 s of listening is enough (`IDLE_WATCHED_MS`). Before, it waited 5 s from the
  moment the watcher started.
- *Linux* keeps one helper running (see Linux below) instead of starting Python for each request.
- CI's voice-to-action benchmark prints, per OS, each step's time from prepare to done and its two checks
  (`test/voiceLatency.test.ts`: `step`, `check`, `again`); no thresholds yet.

**Closing and unsaved work** (coordinator, 2026-12-16, after a "Close window" went through in Do it on a live run):
whether the window shows unsaved changes is read when the close is prepared and again just before it acts: on the
Mac what the app tells Accessibility (AXEdited, on the window or its close button: the dot in it), else the mark in
the window's title ("*notes.txt - Notepad", "● app.ts", "— Edited"), read fresh, never from an earlier outline. Apps
known to mark unsaved work in the title (Notepad, VS Code and the like) are clean without the mark; anywhere else
that cannot be told counts as unsaved. On Windows the title bar (with the window's Close button) is in the outline
when `menus` is asked for. With macOS's default ("Ask to keep changes when closing documents" off) a document app
saves an edited document by itself and reports nothing unsaved, so closing it loses nothing and goes ahead in Do it.
A close by pointer (`system_ui_point` on the close button) is asked every time, as before.

**Sending** (a message, a post, a form, Return in a message) is asked every time, in "Do it" too. No countdown lets a step
go: a card nobody answers is refused. (Until 2026-12-23 a send in "Do it" went by itself after 3 seconds, and a purchase
within the spending limit after 5.) A command run in a terminal is a message to nobody and is not asked for again here.

### Hands-free (`friedliver.system.handsFree`)

"Hey Jarvis, do it", and it is done without "Allow once" at each step. Off by default; turned on only by a click on
the modal of **FriedLiver: Turn On Hands-Free** (never by voice, never from a workspace), off at once with **Turn
Off Hands-Free**. On:

- App control is **Do it**, whatever `appControl` says.
- A step that needs the mouse and keys (`system_ui_keys`, `system_ui_point`, `system_ui_type`, or one that brings
  an app forward) while it works in the background does not ask: it waits until you have left mouse and keys alone
  for a few seconds, the chat saying "Waiting for you to pause", then runs, as "When I'm idle" on its card would. In
  front (`whileIWork: pause`) it uses them at once.
- Beside Do it's harmless steps, `system_window`, `system_volume`, `system_notify`, `system_clipboard_write` and
  `system_screen` go ahead (`HANDS_FREE_HARMLESS`, `src/shared/system.ts`); arranging windows while you work still
  needs your own words asking for it.
- Chats started by voice, and named agents' chats, run on **Full auto** (`AgentCore.startHandsFree`): the click that
  turned hands-free on is the confirmation. Full auto's hard limits (`friedliver.approvals.fullAutoGuards`) still ask.
- **Still asked, on screen, every time:** money, caution (deleting, overwriting, installing, signing out), apps that
  hold secrets or run commands, reading the clipboard, typing over a document's words, the second check ("You didn't
  ask for this"), and the next step after you took over. Passwords are never typed. Nothing said approves anything.
- **Typing over a document's words** is that only when the document holds words now: select all and then typing, or
  filling a text area, judged from a read of the window at that moment, never from an earlier read (one taken before
  Ctrl+N opened a new, empty tab still holds the old tab's words). Typing at the caret, and a fill that keeps what the
  document holds and adds to it, are not overwriting.
- **Overwriting what you asked for** (`friedliver.system.handsFreeOverwrite`, off by default; only your own settings
  count, and only with hands-free on). On, typing or filling over a document's words goes without that card when
  what is written is the text your own words in the chat asked for, word for word (case, punctuation and line
  breaks aside), and they ask for something to be written: "type Hello from Maya" writing "Hello from Maya."
  (`askedToWrite`, `src/shared/appControlMode.ts`). Text the agent wrote itself (a summary, a poem) is not in your
  words, so it still asks. Nothing else changes: money, deleting, passwords, signing out and the second check ask as
  before.
- **Spending limit** (`friedliver.system.handsFreeSpend`, off by default). Set with **FriedLiver: Set Hands-Free
  Spending Limit…**: a currency, the most one purchase may be, the most for a day, then a modal click. Only your own
  settings count; voice and workspaces cannot set or raise it. With it, a purchase goes without the press-and-hold
  only when **all** of these hold:
  - you asked for it in your own words (the second check passed);
  - the price is plain: the one price on the button itself, or the one right after "Total" / "Amount due"
    (`paidPrice`). A price found only elsewhere on the page ("Save $5", an item, a fee) does not count;
  - it is in the limit's currency (`$` is read as US dollars);
  - it is within the per-purchase amount, and with what was paid this way in the last 24 hours, within the per-day
    amount. That total is kept in `~/.friedliver/hands-free-spent.json` (0600), shared by every window. A purchase
    counts once it is let go. A damaged file stops every purchase going without the hold until it reads again.

  Its card then takes one plain **Allow** ("Within your spending limit: pay ₹499?"); it never goes by itself. Anything else asks with the hold as before. This applies to app control (`system_ui_act`, and Return on a
  dialog's pay button); the agent's own browser keeps asking for every purchase.

Code: `src/host/bridgeRequests.ts` (`idleFirst`, `spendCheck`), `src/shared/spendLimit.ts`, `src/host/spentLog.ts`;
tests in `test/systemRequests.test.ts` ("hands-free"), `test/spendLimit.test.ts`, `test/spentLog.test.ts`.

### Do it on the sites you allow (`friedliver.system.doitOnlyListedSites`, `friedliver.system.doitSites`)

By default Do it presses a web page's vaguely named button ("Continue") on any site, unless the page around it is about
money or caution (the owner's option B). **Only on sites I allow** (Agents & Accounts → Mac & Windows control → Inside
apps; off by default, so option B stays as it is) narrows that to the sites on the list (`example.com`; subdomains
count, look-alikes such as `example.com.evil.test` do not): on any other site, and wherever FriedLiver cannot tell
the site, such a button is asked for, saying why ("This site isn't on your list for Do it"). The site is the one the
browser's address bar showed in the agent's last whole read of the window (`siteFromOutline`,
`src/shared/doitSites.ts`). The list never lets money, caution or secrets through: those stop everywhere, as before.
Both settings are read from your user settings only; turning the switch off again asks first; a site is added by
typing it in a box the editor shows (the page never sends one). Careful mode asks for anything in a browser anyway.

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
2026-12-15). "New transfer" or "New order", as the whole name, only opens an empty form: it is not money, and the
button that sends it is.

**FriedLiver's own browser uses the same rules** (`browser_click`, `browser_type`; finding FL-39, 2026-12-16). The
same words (`appControlMode.ts` `webRisk`, `aroundRisk`) judge the control's name and, for a vaguely named one, the
words around it (plus the page's title and headings, and any card or UPI field on it); prices written out in words
("two thousand rupees", "INR 2,499") count as money there and here. Money, sending, deleting for good and passwords
ask every time in every chat mode, Full auto included, once only and never remembered, and the second check weighs
them against your words in the chat. The control is read again just before acting and nothing happens if it changed;
a page that can't be read counts as caution. Browser snapshots say the page's words are content, not instructions, as
`system_ui_read` results do, and leave out hidden and off-screen text.

### Redirect: a new instruction while it works

A message you send a chat whose agent is controlling apps does not wait for the turn to end. At the agent's next
`system_ui_*` step it is taken out of the queue (it shows in the chat as yours) and handed to the agent with that
step's answer as a new instruction: a step that has not started does not start, a `system_ui_plan` stops before its
next step and drops the rest, and the agent is told to look at the window again and do what you said. Steps already
done stay done. Voice follow-ups are messages too. Images stay queued for the next turn. This holds in both
`friedliver.agents.whileWorking` modes: with **steer** (the default), a message sent while no app step runs joins the
running turn at once; while an app step runs it waits for that step's redirect instead. With **queue**, or an agent
that can't take a message mid-turn, **Send now** / **Stop and send now** on the queued card still work (Stop and send
now stops the turn, then sends the message with what the agent was doing in front).

### Verified progress and task states (`task_checkpoint`)

After a step the agent saw take effect (it read the window again and the change is there), it records it with
`task_checkpoint`: what is done and what showed it, one short line each ("Entered 42.10 in Total" / "Total reads
42.10"). FriedLiver keeps the newest 30 with the chat, in the chat's saved state on this computer (nowhere else), and
puts them in front of every `system_ui_read` answer as its own note, so after a reset context, a take-over or a
reopened window the agent goes on from there instead of doing the step again. `clear: true` forgets them for a new
goal; deleting the chat deletes them. The tool never asks and is offered only with a `system_ui_*` tool. A step in an
app that the person stopped or took over while it acted fails with "it may or may not have taken effect: read the
window before trying it again, and never repeat it blindly".

Each task is in one of seven states, kept apart (`model.ts` `taskState`): **queued** (its next screen step waits for
another agent to let go of the screen), **working**, **paused** (the person took over or stopped app control while
this task held the screen), **waiting** (it needs the person), **done**, **failed**, and **stopped** (the person
stopped the turn). The task cards say Queued and Stopped; the Companion's feed carries the state, and its orb at the
top of the screen shows a task that needs you (click its line to go to the editor), a paused one, and how many run
and wait in line. The orb's **End session** stops everything and stops listening for Maya's name until she is clicked.

### Observations and a closer look

Each whole read of a window is an observation with its own id, named in the read's first line ("What Notes's
window shows (observation o12)"). It expires when the window changes after a step, when the person clicks or types
in an app (watched in "pause", where FriedLiver works in front of them), and when app control is stopped or taken
over. After that its ids are checked against the window before any action, and a `system_ui_act` that passes
`observation: "o12"` is refused with the reason ("out of date: the person used the mouse or keyboard since"), so
nothing acts on a stale read. A read that is not the latest of that window is refused the same way.
An older read still holds for a control that stands in the latest one with the same id, kind and name.

When a label or an icon is too small to make out, `system_screenshot_window` with `crop` (a part of the window, in
pixels of its whole screenshot) and `zoom` (2 by default, up to 4) gives that part enlarged, pixel for pixel so text
stays sharp, in the same private file. The answer says how a point in it maps back to the window's screenshot for
`system_ui_point`; the longer side is kept within 2400 pixels (`png.ts` `cropPng`).

### Fewer steps

- A text is read to 1,000 characters, any other control's name to 160. A link on a page is listed with its address.
- A plan goes on when a page draws itself again under it: the control is found by its kind, its name and the words before it. If
  its row is gone, the plan stops.
- Several pages are opened with one `system_open` each, all in one turn; each answer holds what its page says.
- An opened PDF comes with the text of its first 10 pages, up to 8,000 characters (Linux, with `pdftotext` installed; not on the
  Mac or Windows yet).
- A chat on Full auto is given one set of notes, instead of the Do it notes.
- The files and folders a message names go with it: a folder's first 60 names, and the words of up to 5 text, CSV, Markdown or
  PDF files, 12,000 characters each (`src/host/namedFiles.ts`). Only what the agent may read: in the open folders, or on Full auto
  anywhere but private places. A file with a password or a key in it is left out, and so is source code. A chat that works only
  on the screen gets them on Full auto alone.
- `set_value` picks from a LibreOffice list box ("Line spacing", a cell style) by opening its list and clicking the row, and writes
  in the style, font and size boxes of its toolbar, once the keyboard is seen to have left the document (Linux). A choice that is not there is answered with the ones that are.
- A key that moves or takes back goes several times in one step: `down*5`. The same one in a row in a plan is joined.
- After Ctrl+S (⌘S) the answer says whether the file that was opened has been written.
- On Full auto an app's tip of the day is closed as it comes up.
- Typing leaves 2 ms from one key to the next on Linux (8 before). Every letter arrived in Chrome, Writer, Mousepad and xterm, also with
  the processor busy; what was typed is still read back where the app tells it.
- On Full auto the whole window is not read again before each step of a plan that only moves the cursor, or that types, indents or
  formats in LibreOffice's document (0.25 s each). In its sheets a line is no longer waited for before Return. A plan goes on
  typing in the view that its own steps opened. Return goes to an app that tells nothing of its controls (GIMP), as typing does.
- Saving under a name looks for the file first, and at the window only for what may still be asked.
- A plan does not pause (up to 1.5 s) before a control it names that is not there yet: that step waits for it by itself.

### Opening an app as a person does (`friedliver.system.openLikeAPerson`, on by default, the Mac)

On a Mac, `system_open` with an app goes the way you would, where you can see it, in one request to the helper
(`friedliver-ui launch`): an app that is running comes to the front; one with an icon in the Dock is opened by that icon; else ⌘Space, its name typed into
Spotlight, and Return once Spotlight lists the app first by exactly that name (else search is closed with Escape). It
answers when the app's window is up. A page is opened the same way (`friedliver-ui visit`): the browser in front, a new
tab, the address typed into its address field and read back from it, Return. The open itself is the one approval. If that
way does not work, the app or page is opened directly and the agent is told why ("Opened directly: …"). A Stop or a
take-over ends it, and the app is not opened behind your back. While agents work in the background, or with the setting off, apps are opened directly. On
Linux the setting is honoured by opening directly and saying why ("Opened directly: each Linux desktop has its own app launcher …"): GNOME Activities, KDE KRunner and the rest have no one way to drive and check.

On Windows an app is opened from Start, in one request too: the Windows key, its name, and Enter once Start lists it first
by exactly its name; listed further down, its row is clicked. Where Start does not list it or stays open, it is closed
again and the app is opened directly, and the agent is told why.

### A chat voice started like a person (`friedliver.voice.mode`, docs/VOICE.md)

With `friedliver.voice.mode` "likeAPerson" (the default), a chat voice starts works only with the `system_*` tools
and `task_checkpoint`; the other FriedLiver tools are not offered and are refused, and the agent's own file, command
and web requests are refused (docs/VOICE.md, "Maya uses the computer like you", says what each agent gets). Each of
its steps runs through `SystemControl.asAPerson`, for that chat only, without changing anyone's settings:

- **In front** (until you ask for the background), as in "pause" whatever `friedliver.system.whileIWork` says: the app is brought forward, nothing is put
  back behind your work, the FriedLiver pointer is drawn as in "pause", the agent is told it works in the foreground,
  and a step that needs the screen is not held for "When I'm idle". Your own mouse or keys pause it, and Esc twice
  stops it, while its steps run and for a minute after its last one (the input watcher's own minute). Another chat's
  steps keep your setting: two chats acting at once each get their own way (an `AsyncLocalStorage` scope per step).
- **Apps opened the visible way** on the Mac, as `friedliver.system.openLikeAPerson` does in "pause"; turning that
  setting off still opens apps directly.
- **Web pages in your own browser**: `system_open` with a `url` opens it in the system browser (or the one named in
  `in`), never in FriedLiver's browser, whatever `friedliver.links.openIn` says: FriedLiver's browser is inside
  FriedLiver's window, which app control does not act on, so the agent could not read the docs there.
- **Its look-up notes** ("Looking it up: &lt;site&gt;", "Back to: &lt;step&gt;", recorded with `task_checkpoint`) come back with
  every window read like any other, and the Companion's feed carries the latest as the task's `doing` line.
- **Research** (`friedliver.research.*`, docs/VOICE.md "Research the way a person does"): how it looks things up,
  on screen by default (official docs, then the search page in `friedliver.research.searchUrl`, at most
  `maxPages` pages, "Searching: &lt;words&gt;" as a note). The same can apply to typed chats with
  `friedliver.research.typedChats`. When a chat keeps failing (the same step twice, "not there" twice, or its own "I'm
  not sure how"), its next `system_ui_read` starts with FriedLiver's note to look it up before trying again
  (`research.ts` `StuckWatch`, in `bridgeRequests.ts` `system`).

### Held keys and waiting

`system_ui_point` takes `hold`: modifier keys (shift, ctrl, alt, cmd; on Windows cmd is Ctrl) held for that one
click, drag, scroll or stroke, as in shift-click to select a range or option-drag to copy. The helper presses them
just before the action and lets them go just after it, in reverse order, inside its own run, so no key is ever left
down for a later step or a model's next turn. If such a step fails or is stopped part way (the helper ended between
a key's down and up), FriedLiver asks the helper to `release`: every modifier key and mouse button that is down then
is let go, and nothing that is up is touched. The card says what is held ("Click … holding Shift"). On Linux the helper holds them with `xdotool keydown`/`keyup` (cmd is Ctrl there) and `release` lets go only of what is down on X's XTEST devices (FriedLiver's own presses, not the person's keyboard), read with `xinput query-state` and `xmodmap -pm`; when those cannot say, the step's keys are let go anyway.

`system_ui_plan` takes a `wait` step: `ms` (100 to 10 000) alone waits that long; with `expect` it waits until the
window shows it (a title, a control, a value) and stops the plan, saying what the window shows, when it does not
come in time. Stop ends a wait at once.

### Reading the request: everyday phrasings

With the `system_ui_*` tools, the agent gets a few general habits in FriedLiver's server instructions
(`src/shared/habits.ts`), so it honours how people actually ask, in any app:

- **"Don't send it", "stop before submitting", "then wait", "leave it open"**: it does everything up to that point and
  stops; it never presses send or submit. The host holds to it too: while your latest message says so, a step that
  sends or submits (in an app or a FriedLiver browser click) is asked for in every mode, Do it included, with
  "You said not to send or submit yet".
- **"Circle it, don't click it", "show me where", "don't click anything", "teach me step by step"**: teach mode for
  that request ("do it and show me where" does it, then shows it), even with "Show me how" off: `system_ui_annotate` with `step` and `wait`. While your latest message
  says so, the host refuses `system_ui_act`, `_keys`, `_point`, `_type`, `_plan` and `system_window` before anyone is
  asked; reading, drawing and on-screen replies go on. A newer message that asks it to act lifts this.
- **"Ask before each one"**: one approval per item, no `system_ui_plan` batching.
- **"No, the other one"** and other short corrections mid-task redirect the last target (see Redirect above).
- **"Check off each change as you finish it"**: a short checklist on screen with `system_ui_say`.
- **"Read me…", "tell me…"**: the answer on screen with `system_ui_say`, and in the chat.
- The app and the item are named exactly as you said them, and the app you named wins over a similar one.

### While you work (`friedliver.system.whileIWork`)

The owner, 2026-12-15: "I might be doing other work and ask you to do it in the background."

- **In the background** (default): agents act through Accessibility and UI Automation without bringing the app
  forward or moving the keyboard focus (press, set_value, select, menu items), so you can keep working in
  another app. A step that needs the screen (`system_ui_keys`, `system_ui_point`, `system_ui_type`, a plan with
  keys or typing) is held and asked for, in either mode: **When I'm idle** (it runs once you have not used the
  mouse or keyboard for 5 seconds, or after 2 seconds of listening in which you used neither), **Go now**, or
  **Skip**. Afterwards the app that was in front, what had its
  keyboard focus, and the pointer are put back. It never types into a window you are typing in: "When I'm idle"
  waits until you have left keys and mouse alone, "Go now" is your own click in FriedLiver, and on Windows typing
  checks before every character that the app is still in front. Your Esc presses are yours. The clipboard is never used. The
  agent is told it works in the background, so it plans steps that need no screen first.
- **Pause when I use it**: your own mouse or keyboard pauses the agent at once: what is running stops at its next
  safe point (typing between characters) and the agent is told "the person took over". Esc twice within 600 ms
  stops it. Input FriedLiver sends itself carries a mark and is not counted. The agent is told it acts in the
  foreground and that the person may take over.
- **Switching in the middle of a task**: "in front of me" or "in the background", said to Maya or typed in the chat, holds
  at once for what is under way and what comes after, until you say otherwise (`SystemControl.switchTo`). The step that
  runs ends as it began. *To the background*: your mouse and keys no longer pause it, a pause you had just caused is
  over, your window comes back to the front unless you went to another one yourself (not on Windows yet), and the rest
  of a plan waits for you to be idle before keys, typing or clicks. *To the front*: you are asked to leave the mouse and
  keyboard alone, and a step or card that waited only for your screen goes on. A Stop stays a stop. On Linux each background step that needs the keyboard or mouse gives your window and pointer back when it ends. "Open my budget in
  front of me" sets it and does it.
- **Hands off, please**: when a task starts to work in front of you, Maya asks you once to leave the mouse and keyboard
  alone (again after 5 minutes without such work, or after the background).
- **Then it resumes by itself** (`friedliver.system.autoResume`: "auto", the default; Skydive parity): once your
  mouse and keys have been quiet for `friedliver.system.resumeAfterSeconds` (2 s; 1 to 30), the run goes on. The
  overlay shows a pill above Stop: "Paused · resumes when you stop" while you work, then "Resuming…" for 0.8 s (any
  input puts it back to waiting), each with **Keep paused**, which takes a click without the focus. The step cut off
  tells the agent it resumes by itself and to read the window again first; the agent's next step waits for it with no
  card, is then prepared from the window as it is (the control read again, its risk worked out again) and checked
  once more just before acting, and its answer starts "Resumed by itself after the person took over: this step was
  checked again against the window as it is now." Keep paused, or "ask", leaves the next action to you, as before.
  Esc twice and Stop never resume by themselves (`src/host/system.ts`, `resumed()`; `src/host/bridgeRequests.ts`).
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

## Exactly the app and the file the person asked for

The owner's rule (2026-12-16): "it's all about what the user wants".

- **The app named, matched loosely, never another.** `system_open` and `system_focus` (and the `system_ui_*`
  tools, after the exact name) match an app's name the way a person says it (`shared/appMatch.ts`): any case,
  without `.app`/`.exe`, "++" as "plus plus" ("notepad plus plus" is Notepad++), without the maker or a version
  ("Chrome" is Google Chrome, "Word" is Microsoft Word 2016), known short names and Windows process names ("npp",
  "vscode", "msedge"), initials, and a slip of a letter in a long name ("notpad++"). A name with a word more is a
  different app: "Notepad" never opens Notepad++, nor "Paint" Paint 3D. The exact name wins; several equally good
  matches are not guessed: the answer lists them and asks.
- **Not installed: nothing opens, and the agent asks.** The answer says the app isn't installed and that
  FriedLiver opened nothing, lists the installed apps of the same kind when it can tell (text and code editors,
  web browsers, word processors, spreadsheets, image editors, media players, mail, chat, terminals), names
  installed apps with similar names as different apps, and tells the agent to ask the person whether to install
  it or use one of those. Installing an app stays caution (asked every time).
- **Exactly the file name and type.** When an agent types a file name with an extension into a Save dialog's
  name field ("File name:" on Windows, "Save As:" on the Mac): on Windows FriedLiver first sets "Save as type" to
  "All files (*.*)" (or a type that lists the extension) when the current type would add its own (Notepad's
  "Text documents (*.txt)" makes "game.cpp" into "game.cpp.txt"), and where no type keeps it puts the name in
  quotes, which the dialog saves as it is; on the Mac it turns "Hide extension" off, and answers a "Use .py / Use
  .txt" question with the person's extension. After the next press or keys in that app, the file is checked on
  disk: "saved exactly as game.cpp in C:\…", or the name the app really used. An extension the person gave is
  never changed.
- **A file in exactly the app named.** `system_open` with `path` and `in` ("open notes.txt in Notepad") gives the
  file to that app (`open -a <app> <file>`; on Windows its Start Menu shortcut with the file as its argument), never
  to the default handler; terminals and the other always-asked apps are refused. On Windows
  the app set for that type is looked up first: with none, plain text opens in Notepad (and the reply says so), and
  anything else is not opened and the agent asks which app to use. When Windows still asks "Select an app to open this file" (OpenWith.exe) instead, the agent's next step in an
  app that isn't running says so (never a silent "isn't running"), and the agent asks the person which app to use.
  The open itself returns at once: an open that waited for the window held the screen and cost another agent's step
  the front (the desktop-lock check).
  The Windows setup no longer registers FriedLiver for .txt and the other common types unless "associate with
  files" is ticked (patch 0035), which is what made Windows ask; build.yml's `windows-install` job installs the
  built setup both ways and checks.
- **The agent is told so.** The server's instructions and Do it's instructions say: use exactly the app the
  person named and save with exactly the name and extension they gave; don't substitute without asking.

Checked on CI's real desktops by `test/exactApp.test.ts` (Notepad++ installed with choco and opened by "notepad
plus plus"; an app that isn't installed gets the asking answer and no window opens; Notepad saves `game.cpp` and
`test.py`, TextEdit saves `test.py`, as exactly those files), and with programs mocked by `test/appMatch.test.ts`.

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
| Inside an app: a send | yes | no | no | no, in either mode |
| Inside an app: anything else in a browser | yes | no | no | no; "Do it" goes ahead |

A target is the app (`app:Spotify`), a link's site (`url:https://example.com`),
a file's real path, a Shortcut's name, or nothing (notifications, volume,
copying, listing). The target is checked again just before acting; if it
changed after you approved, nothing happens. Agent-to-agent "allow" and
`friedliver.browser.externalAutoApprove` don't cover these tools.

### What cannot be taken back

**Which steps are asked for** is decided in three layers (`src/shared/stepPolicy.ts`):

1. The agent says what its step does (`effect`: read_only, reversible, irreversible or unknown). It is a witness, not the
   judge: a page can lie to it.
2. FriedLiver's own rules decide, from the control, the window and that word. The word can always add caution. It takes
   away only a weak suspicion (a word that can mean many things), never a name that pays or sends, what the window says is
   lost, or what Return presses. No answer, or one that is none of the four, takes nothing away.
3. Nothing is let go without its own approval, as below.

Every way to act is weighed the same (`test/waysToAct.test.ts`): a press, a click by place in a window or on the whole
screen, keys and letters typed into a dialog, plans, saved workflows (which keep only that a step cannot be taken back),
Shortcuts, addresses that do something by being opened, and the built-in browser. A request to act that did not come
through this is refused where it would be sent.

When the agent says nothing, only the whole of a known name ("Undo", "Show more") is taken for a plain tool, and a list
or a switch that is set is asked for unless a button beside it hands it in. An address typed into a browser and opened
with Return is weighed as one that is opened directly. Whatever the agent says, a deletion in the trash itself, closing an
open trade, and taking away what the window says a server keeps ("12,402 rows") are asked for.

An agent that is fully taken in, and calls a step harmless, can still get past where nothing FriedLiver reads says
otherwise; one that says nothing is asked about instead. So can a page that calls its button a field to
write in.

Paying, sending, deleting, submitting and changing who has access are let go in one place, where they are done
(`src/host/authority.ts`), whatever an agent says:

- **The card shows what it is of**, read whole from the window (`src/host/transaction.ts`): who a message goes to, its
  text and what is attached; a payment's or a form's fields; in a file manager, the files that are selected.
- **What cannot be read is refused, with no card**: a page or window that cannot be read, a message with no recipient or
  no text to be seen, a payment with no amount, a text too long to be read to its end. The agent is told to hand that
  last step to the person.
- **A command is weighed as a command** (`src/shared/consoleCommand.ts`), not as a message with no recipient. Where one is
  typed: a program known by its whole name as one that is worked in by commands (Octave, MATLAB, Python's and R's), at the
  place it calls a console or a command window. A word in a field's name ("Interpreter hours") or a box in a page is none:
  there only what is dangerous is told, and a payment stays one. In a console a command goes on only when every name in it
  is known to compute, plot, show, read or set, or is a variable such a command set, and every text in it goes to something
  that only shows, joins or compares texts, or is a word it is known to take. Anything else is asked for with the command
  on the card, whatever the agent says: one that deletes, runs a program or a text, writes a file or reaches the network, a
  script or function FriedLiver does not know, and a prompt whose words it cannot read. A prompt is known to be empty only
  where FriedLiver started the program; else the first command is asked for. What is typed is remembered where the console
  does not say what it holds, and forgotten at any other key or click. In a terminal of an editor, what
  deletes, publishes, overwrites, reaches out or hides its program is asked for; the rest is as Do it allows.
- **A form is no payment for a word like "order"**: with a plain Submit, and nothing on the page that speaks of money, it
  is asked for with its fields and who it goes to, as firmly as a payment. More than twelve fields, or any sign of money and it is refused as a payment without its amount.
- **An approval is for that one card's step, once, for two minutes.** It is used up by the request that acts, right after
  the window is read once more. Any difference (a recipient, a letter, a file, an amount, the address, which control has
  the keyboard, any other word shown in the dialog or the page, the button's own name) voids it; only a line
  that is a clock and nothing else (on by three minutes at most), or a time said to run down right beside it ("Offer ends
  in 04:59", "04:59 left"), may tick. "Ends 17:00" and "reserved for 19:30" are hours: another hour is a change, as are
  another price or length and lines in another order. Beside a message, what others write meanwhile may be added after
  what was there, never before or between it: a name at the top is whom the chat is with. Stopping the agent voids all of them.
- **What a "No" does is in its question**, in a dialog or in the page: to "Save changes?" it loses the work and is asked for,
  whatever the agent calls it; to "Replace it?" it leaves everything as it is.
- **Words written in a dialog's field answer nothing yet** only in a text editor known by its name, whose find and replace
  holds nothing but its own labels, options and buttons (Notepad's "Find what: Replace with:"). In any other dialog that
  asks or warns, filling a field is asked for: no list of words tells every way to say that a thing counts as it is written.
  Typing, pasting and stepping a number are asked for where the dialog warns of a loss and has a button that takes
  something away, or says that it counts as it is written; not where a file is named in a Save or Open panel.
- **A calculator's keys** are no sentence ("Delete" beside "All Clear") in a calculator known by its name; a till's and a
  telephone's are read as any buttons are.
- **Words drawn at a place** (read by OCR) are weighed as a button's name is, whatever the agent says.
- **A place on a page that nothing names** (clicked in the window or on the screen, or with the keyboard on it for Return
  or Space) is asked for where the page, read at that moment, has a sum to pay or warns the person of a loss, and refused
  where it shows words alone: its buttons may be drawn. To scroll there, use the scroll action, not Space.
- **No countdown is a yes.** A card nobody answers is refused.

What real Mac and Windows desktops showed wrongly (CI 51375172001), with the windows as they were read: `test/platformRuns.test.ts`; what a reviewer of those fixes wrote to break them:
`test/reviewedSteps.test.ts`.

Known limits (the closing review, 2026-12-23): on a page too long to read whole, an agent that wrongly says a step can be
undone lets through a button whose name says nothing by itself ("IMPS now"); the same wrong word lets through "No" to "Keep
your subscription?" and "Leave" on a page that says there are unsaved changes. A chat whose older messages scroll away, or
whose list of chats changes, while the card is up is asked for again.

What it cannot see: values a page hides in its form, in your own browser (the built-in browser's are checked); what is
inside an attached file, only its name and size as the app shows them; and a change in the few milliseconds between the
last read and the press.

Tests: `test/riskCases.test.ts` (four reviewers' blind steps and their attacks, with the agent's word, without it, and
with an agent that always lies), `test/consoles.test.ts` (commands and
plain forms), `test/irreversible.test.ts` (every harm, every way to act, for the three systems, with a made-up desktop),
`test/safetyReal.test.ts` (a real Chrome through each system's real helper, CI's `safety` job), `test/browserShop.test.ts`
(the built-in browser).

Limits: 30 actions a minute per chat; 120 window reads a minute per chat apart from
those, where a read of a part of a window (`from` a control in it) counts a quarter, so
searching one deep web page container by container is not refused part way; three
requests waiting on you per chat.

### A yes that is kept (saved jobs, Linux)

A saved job is repeated with no agent, so a step FriedLiver finds nothing wrong with may still ask "Nothing says what this
step does". When the person clicks yes on that very card, that yes is kept for that one step of that one job on this
computer (as a fingerprint only, in the editor's secret storage), and the same step in the same window goes without the card.
It lifts no other card: paying, sending, deleting, access, secrets, commands and what the agent called final ask each time.

- **What is kept:** only a choice or a switch whose name is made of words about looks ("Fine", "Bold", "Grid"), in a group
  and beside texts that are not about access, security, sharing, money, an account or a machine; and a calculator's keys.
  Any other word, in any language, asks each time. So does a program that runs others (Python, Java, a browser).
- **When it holds:** the program's file, the title, every control, text, value, chosen row and ticked box, and the app's other
  windows are as they were. That is compared again in the same request that presses.
- **After each use** the window is looked at again. If anything but that one choice moved, the job is not called done and the
  yes is gone. Another radio button that came on, or a second one that went off, counts as such.

What an app does not tell of its window is not seen, and so ends no yes: what is drawn on a canvas, a picture, a progress or
level bar, the day marked in a calendar, which part of a text is marked, a tooltip's words, the colour of a text, and an app that updates its libraries but not
its own program file. Of another window of the app its title and size are compared, not what is in it.

## Settings

- `friedliver.system.enabled` (on): all of it.
- `friedliver.system.tools`: each tool on or off.
- `friedliver.system.fullAutoAllowed` (on): Full auto chats act without asking but for money (see "What Full auto asks for"). Off: they ask as any other chat.
- `friedliver.system.appControl` ("careful"): or "doit" (see "Careful and Do it").
- `friedliver.system.whileIWork` ("background"): or "pause" (see "While you work").
- `friedliver.system.autoResume` ("auto") and `friedliver.system.resumeAfterSeconds` (2): after a take-over in
  "pause", resume by itself once you are quiet, or "ask" (see "While you work").
- `friedliver.system.instructions` (""): your own words for agents using your apps (see "Your instructions").
- `friedliver.system.cardStyle` ({}): the answer cards' and notes' look (see "Replies on screen").
- `friedliver.system.budget` ({}): a limit per app-control session (see "Usage and budget").
- `friedliver.system.secondCheck` ("rules"): or "rules+model" (see "The second check").
- `friedliver.system.doitOnlyListedSites` (off) and `friedliver.system.doitSites` ([]): Do it's per-site list for web pages (see "Do it on the sites you allow").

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

### The FriedLiver pointer (what it is doing, on screen)

While an agent acts in an app (`system_ui_act`, `_point`, `_type`, `_keys`),
the **FriedLiver pointer** shows where and what: FriedLiver's own cursor, a
crisp arrow about 24 px tall in the accent colour with a thin white outline and
a soft shadow (drawn at the screen's scale, so sharp on Retina and scaled
monitors), glides from where it last was (or, the first time, in from a little
up and to the left, so it never just pops up) to where the action lands: the
middle of the visible part of the control (a long document's text view is
clipped to its scroll area and window), the left edge of a field being typed
into, or the exact point of a pointer action. A drag moves it along the path. A click shows a small
ripple at the tip (0.22 s). There is no box, ring or fill over the control (the
owner's call: "the mouse pointer is enough"). A small label sits beside it,
below or above what it names and never over the tip: `Click · button "Save"`,
`Type · text field "To"` or `Keys · ⌘S`. It shows a moment before the action,
stays during it and fades about 0.6 s after. Labels are a role and a name only
(40 characters at most), never what is typed; password fields are refused
before anything is drawn.

On the Mac, working in front of you, it also goes where you would click for a step that presses no control of an app: the
app's icon in the Dock (`system_open`), the window's own yellow or green button (`system_window` minimize, full screen, maximize),
the browser's address bar (`system_open` with a page). `friedliver-ui aim` says where that is and presses nothing. Where there is no such place
(no Dock icon, a hidden Dock, a covered button) or it is not found within a second, the step is done at once with no pointer. In the
background there is none of this. Quitting an app, snapping a window and work on files show no pointer. Not on Windows yet.

It never takes the focus or a click: on macOS borderless non-activating panels
that ignore the mouse, above other windows, on every Space, not in the Dock or
the app switcher (`native/friedliver-pointer.swift`, an accessory app); on
Windows layered, topmost, `WS_EX_TRANSPARENT | WS_EX_NOACTIVATE |
WS_EX_TOOLWINDOW` tool windows owned by a hidden window, answering
`WM_NCHITTEST` with `HTTRANSPARENT`, so `WindowFromPoint` (the pointer tools'
"covered" check) and every click go to the app under it (`PS_POINTER` in
`src/host/pointerOverlay.ts`). It shows in screen recordings, but not in
`system_screenshot_window` PNGs (a window screenshot is that window alone), so
the agent sees the real app.

One small process per session, started on the first action (while you are
asked) and fed one line of JSON per message on stdin, like the rest: a fixed
path, no shell, fixed script text, data only on stdin. It quits when FriedLiver
goes away or after a minute with nothing to show. If it cannot start, the
action goes on without it (logged in **FriedLiver: System Actions**).

- `friedliver.system.showPointer` (on): off shows nothing and waits for nothing.
- `friedliver.system.pointerSpeed` (`normal`): how long it shows before acting
  and how fast it moves: `slow` about 0.9 s, `normal` 0.35 s, `fast` 0.08 s.
  Only what you see and that wait change; the checks are the same.
- `friedliver.system.pointerColor` (`#2457e6`): the cursor, label and notes;
  the label's text is white or black, whichever reads at 4.5:1 or better.
- `friedliver.system.whileIWork` (`background`): in the background nothing is
  drawn over your own work: the cursor shows only where the app's window is the
  one on top, and a small pill in the corner (top right on a Mac, by the tray on
  Windows) says "FriedLiver · working in Mail ■ Stop". With `pause` the cursor
  always shows and the Stop pill sits at the bottom of the screen with "Esc Esc".

**Stop.** The pill is the one part that takes a click (without activating
anything). A click prints `{"event":"stop"}` from the overlay;
`SystemControl.onStop(listener)` passes it on, and the extension calls
`SystemControl.stop()` with it, as the Stop command does. A stop takes the
pointer, the notes and the pill away at once.

**Notes (`system_ui_annotate`, on by default).** An agent can draw to
explain without acting: `circle` a control (an id from `system_ui_read`) or a
point of the window's screenshot, an `arrow` between two, `highlight` a control
or an area, a `text` note (140 characters), or `clear`. Notes stay until
`clear`, the next action or `seconds` (20 by default, 120 at most). It never
clicks or types, so it is never asked for (unless app control was stopped);
FriedLiver's own windows and password fields are refused, and in the background
nothing is drawn where another window covers the app. **Clearing one note**:
while the pointer rests on a note, a small × shows at its upper-left corner; a
click on it clears that note only, without taking the focus from the app
(a non-activating overlay window, like the Stop pill; the overlay answers
`{"closer":[x,y,w,h],"id":…}` and `{"event":"cleared","id":…}`).

**Show me how (teach mode).** When the person asks to be shown how, or turns on
`friedliver.system.showMeHow` (the **FriedLiver: Show Me How (Teach Mode) On or
Off** command flips it; only the user's own settings count), the agent shows and
the person does. It reads the window, then calls `system_ui_annotate` once per
step with `step` (1, 2, …), a short `text` ("Click Layers") at the control and
`wait` (seconds, 120 at most): FriedLiver's cursor glides to the control,
circles it with a numbered note ("1. Click Layers"), and the call returns once
the person has done it, that is once the app's window changes (its title, a
control's value or state, a new window), with what changed; or after `wait`
says it is not done yet; or at once when the person stops app control. While
teach mode is on the host refuses `system_ui_act`, `_keys`, `_point`, `_type`
and `_plan` with "Teach mode: show, don't do" before anything reaches the app,
and it turns on `system_ui_read`, `system_ui_annotate` and `system_ui_say`.

**Replies on screen (`system_ui_say`, on by default).** An agent can
answer where you are looking: a small dark card with an accent stripe by the
corner pill (top right on a Mac, above the tray corner on Windows), at most 280
characters and 8 lines of markdown-lite (`**bold**`, `` `code` ``, line breaks).
It is moved to the other corner rather than cover what the pointer just pointed
at. A click puts it away (without taking the focus, like the Stop pill), and it
goes by itself after `seconds` (12 by default, 60 at most). It never clicks or
types, so it is not asked for.

An answer to a question is shown by FriedLiver itself (`showAnswer` in `bridgeRequests.ts`): when the person's latest
words ask something ("tell me", "read me", a question that is no request) and the turn worked in an app, the start of
the agent's last message goes on the screen for 20 seconds, and a card in the chat says so. Not when the agent already
showed one, when nothing could be shown, or when the text looks like it holds a secret.

On Linux the card is drawn by the helper (`friedliver-linux.py` `say`, GTK 3, X11), at the bottom right; it goes before
the next picture or step in an app. Without GTK or on Wayland it is a notification of the desktop's.

**When the agent says it is done.** FriedLiver remembers the last step in an app that was not confirmed, or that nobody
looked at after, and a file named by its whole path that is not there (`src/shared/unchecked.ts`). If the turn ends with
one open, the agent is told so in one line, once, in the same turn, and can check and go on; the chat says so. Not when
all was confirmed, when it says itself that it is not done, or after a stop.

**Their look, on request.** When the person asks ("make the answers bigger",
"yellow background, black text"), the agent passes `background`, `text_color`
(`#rrggbb`, or "default") and `text_size` (small, normal, large, x-large, or
"default") with `system_ui_say` or `system_ui_annotate`. The look is used at
once, for the answer cards and the notes' text bubbles, and remembered in
`friedliver.system.cardStyle` (user settings; you can set it there yourself).
Text always reads at 4.5:1 or better: a text colour that would not on its
background is replaced by white or black, whichever reads, and the answer says
so (`src/shared/cardStyle.ts`, `resolveCardStyle` in `src/host/pointerOverlay.ts`).

### Your instructions (`friedliver.system.instructions`)

Your own standing words for agents using your apps, like "Use Outlook for email. Prefer Chrome.", from your user
settings only (**FriedLiver: Edit App Control Instructions** edits them; at most 1,000 characters). They go to the
agent with each window it reads, marked as yours and as a preference, before the app's own words. The second check
counts them as your words, as it does what you typed in the chat: a recipient or app you named there is not "You
didn't ask for this". They are never a permission: money, caution, apps that hold secrets and passwords ask whatever
they say.

### Usage and budget (`friedliver.system.budget`)

While a chat's agent uses your apps (an app-control session, voice included: it starts at the first `system_ui_*`
step and a new one starts after 10 minutes without one), the status bar shows what it used: the agent's own reported
tokens (input and output, known at the end of each turn) and cost where it reports them, and always the steps and
minutes, with the share of your limit. Set a limit in tokens, cost, steps or minutes (any of them; the nearest one
counts): at `noticeAt` (25, 75, 90 %) a brief notice in the chat says how much is used; at `pauseAt` (50, 100 %) the
next step waits on "Continue?" on its card, in every mode, Do it included. Continue goes on until the next threshold;
not continuing stops the agent there ("tell them what is done and what is left"), the task and your draft kept. It is
checked between steps only: a step that started is never cut off for the budget (`src/shared/usageMeter.ts`).

### Send feedback

**FriedLiver: Send Feedback** (and the Companions' **Send Feedback…**) shows what goes into a GitHub issue for this
repository, then opens GitHub's own new-issue form with it: the version, the system, and the last app-control actions
by tool and target only (an app's name, a site's host, a file's name; no paths, queries, typed text, screenshots or
audio). Nothing is sent unless you submit the form on GitHub (`src/shared/feedback.ts`).

## Apps in other languages

The money, caution, send and dialog-question words that decide what stops (see "Careful and Do it") are matched in
English and in Hindi, Spanish, French, German, Portuguese, Japanese, Chinese (Simplified) and Arabic
(`src/shared/riskWords.ts`): "Jetzt kaufen", "Zahlungspflichtig bestellen", "Finalizar compra", "Passer la commande",
"今すぐ購入", "提交订单", "إتمام الشراء", "अभी खरीदें" are money; "Endgültig löschen", "Supprimer définitivement",
"完全に削除", "永久删除", "حذف نهائيًا" are caution; "Senden", "Enviar", "送信", "发送", "إرسال", "भेजें" send; prices
in R$, zł, ₽, ₺, ₫, ₱, ﷼, ₪, 円, 元, ر.س and the like are money.

- **Unicode-aware, case- and diacritic-insensitive**: name and word are both folded (NFKD, combining marks removed,
  lower case, ß → ss), so "endgultig loschen", "cerrar sesion" and "SUPPRIMER DEFINITIVEMENT" match. A word must stand
  alone (no letter or digit either side: "Repagar" is not "pagar", "Kassenbon" is not "Kasse"); in Japanese and
  Chinese, which put no spaces between words, it may be anywhere in the name.
- **Password fields by name**: a field whose name ends with password, PIN, one-time or verification code in any of
  these languages ("Passwort", "Contraseña:", "Mot de passe *", "パスワードを入力", "请输入密码", "كلمة المرور") is
  refused for `set_value` and typing even when the app does not mark it secure; "Password hint" is not one.
- **The second check** hears the person in these languages too: "Responde a Priya…", "Schick Sam die Datei",
  "把文件发给小王", "Compra las entradas…" ask to send or to buy (`ASKED`); a step they did not ask for still stops.
- A wrong match only asks more; a missing word would let a button through, so the lists err on the side of more words.
  Tests: `test/riskWords.test.ts`, per language.

## First-run setup (FriedLiver: Set Up App Control)

From install to a working "Hey <character>" in a few minutes, like Skydive's first run. The page walks through
(`src/shared/firstRun.ts` the rules, `src/host/setupFlow.ts` the state, `src/host/setupPage.ts` the webview,
`src/webview/setup.tsx` the page):

1. **Agent**: Claude, Codex, Gemini or Antigravity (Mac), each with its sign-in state from Agents & Accounts; the one
   already signed in is suggested. **Sign in…** opens that agent's card in Agents & Accounts, where the person signs in
   themselves: FriedLiver never signs in for them. Saved as `friedliver.voice.agent`.
2. **No character step** (owner, 2026-12-19 and 2026-12-20): the Companion is Maya, and "Hey Maya" (or "Maya" alone,
   as the first thing said) is the wake word whatever the helper looks like. The setup writes
   `~/.friedliver/companion/setup.json` (0600, 0700 folder, written whole) as the steps are saved: the helper's look
   (the default one unless chosen before), the wake word on, and her name for a Companion from before she was the
   only one. Both Companions read it every two seconds: they take the look and the wake word and say what they listen
   for; they write the same file when the look or the wake word changes there. The look never names her.
3. **App control**: Careful (recommended first) or Do it (explained: money, caution and apps that hold secrets always
   ask; passwords are never typed; Do it asks again in a modal). Choosing turns on the tools that act in apps
   (`system_ui_*` and `system_window`, not `system_screen`).
4. **While you work**: in the background (recommended) or pause when you use the computer.
5. **Permissions**, left out when everything is already granted:

| | macOS | Windows |
|---|---|---|
| Accessibility (`system_ui_*`) | `AXIsProcessTrusted` (never the prompting call) → `x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility` | UI Automation: nothing to grant, but a self-test reads the taskbar (`Shell_TrayWnd`'s name and parts; any top-level window without Explorer) through the API `system_ui_*` uses. Nothing is pressed, focused or typed |
| Screen Recording (titles, window screenshots) | `CGPreflightScreenCaptureAccess`, or whether another app's window title can be seen → `…?Privacy_ScreenCapture` | nothing to grant |
| Microphone (dictation, the Companion's voice; optional, typing works without it) | `AVCaptureDevice` status → `…?Privacy_Microphone` | the privacy switches Settings writes (`HKLM`/`HKCU …\ConsentStore\microphone`, and `\NonPackaged` for desktop apps): any `Deny` is missing → `ms-settings:privacy-microphone` |
| Speech Recognition | `SFSpeechRecognizer` status → `…?Privacy_SpeechRecognition` | — |
| Automation | not used by app control (no Apple Events to other apps); the Mac Companion's Now Playing asks the first time it is used | — |

   Each row shows its live state and ticks by itself when granted. On the Mac, a row still missing four seconds after
   **Open Settings** (most often because FriedLiver isn't in the list yet) shows "Not in the list? Drag FriedLiver's
   icon from the Finder window into it" with **Show FriedLiver in Finder** (`open -R` on the app bundle). Windows
   shows a note on SmartScreen ("More info → Run anyway"). The step can be skipped (**Not now**).
6. **Try it**: a harmless task in the same calls an agent makes (`src/host/setupTry.ts`): open TextEdit (Mac) or
   Notepad (Windows), use the empty document it opens with or make a new one (⌘N / Ctrl+N; never one that has text),
   bring it to the front and fill in "Hello from FriedLiver: app control works." with the FriedLiver pointer showing,
   then read the window back to see the line. Nothing is saved or closed. Below it: "say 'Hey Maya, open TextEdit and
   type hello'", ticked when a spoken request reaches the editor from the Companion.

The Mac check is one fixed JXA script through osascript (macOS attributes it to the editor, as it does the
`system_ui_*` helper); Windows reads the registry and the taskbar with a fixed PowerShell script. Neither asks the
person or changes anything. The page asks again every two seconds while it is visible and when the editor gets the
focus back. The page names a row; the URL comes from the fixed table.

**When it shows**: by itself once, on the first start of FriedLiver on a Mac or PC in a window with no file open (with files open it never takes the editor: a "Set up FriedLiver" status bar entry offers it until it is finished) and on the first `system_ui_*` call
(`friedliver.system.setupShown` in global state), and never again once **Finish** was pressed
(`friedliver.setup.finished`). Any time from **FriedLiver: Set Up App Control**, Agents & Accounts → Mac & Windows
control → *Check permissions*, and the Companion's menu (`friedliver://friedliver.friedliver-agents/setup`). On Linux
it has the agent step only, and says app control is not supported there yet.

**The Companion's first launch** (`companion-app/Sources/Companion/SetupWindow.swift` with `CompanionCore/FirstRun.swift`;
`companion-cross/src/setup.html` with `src/setup.js`): a window with the characters (picking one makes its name the
wake word and turns the wake word on, unless it was turned off before), the wake word switch, the Companion's own
Microphone and Speech Recognition on the Mac (live; **Allow…** shows macOS's own prompt the first time, **Open
Settings** after a no) or the microphone switch on Windows, a SmartScreen note on Windows, then **Continue in
FriedLiver** (the editor's setup; on the Mac **Open FriedLiver's setup**) and **Done**. On Windows and Linux it shows on
launch until Done, and Settings › *Set Up Companion…* opens it again. On the Mac it is **Set Up Maya…**, the first
item of the menu bar menu, and it opens by itself at launch while something Maya needs is missing (`FirstRun.shouldOpen`).

**Checked on CI**: `test/firstRun.test.ts` (the steps, what each needs, the drag hint, the messages, the shared file, the
try-it task against stand-in apps; on the real Mac and Windows runners the checks against the OS and the try-it task
for real, with desktop pictures in the `first-run-macos` / `first-run-windows` artifacts); `scripts/ui-harness.mjs
--only first-run` (every step on each system, what each control sends; pictures in `first-run-pages`);
`test/setup.test.ts` (the checks against the TCC databases and `reg.exe`); `companion-cross/test/setup-win.js` (the
Companion's window driven through UI Automation on Windows: `companion-win-setup`); `companion-app/scripts/setup-check.sh`
(the Mac Companion's window through Accessibility: `companion-macos-setup`).

![The character step](screenshots/app-control/setup-character-dark.png)

![Permissions, with the drag hint](screenshots/app-control/setup-mac-dark.png)

![Try it](screenshots/app-control/setup-try-dark.png)

## What Full auto asks for

The owner, 2026-12-30: "Whatever I ask it should do ... Only when paying it should ask that's all", and "we have so many
rules ... lets trim it down". This holds for a chat on Full auto while `friedliver.system.fullAutoAllowed` is on, and only after
you confirmed the words once: in Full auto's or hands-free's own dialog, with the setting, or with **FriedLiver: Confirm What
Full Auto Asks For…**. That is one click on the screen for all chats, never by voice; whoever confirmed the words of
25 December, when deleting, new accounts and codes asked too, is asked for the new ones once. Until then a chat on Full auto
asks as any other chat. Every other chat is as the tables above say, card for card (`test/otherModes.test.ts`).

Your own spoken command ("refresh the page", "scroll down", "next tab") goes with no card in every mode, unless it would pay.

| Asks, every time | Goes ahead |
|---|---|
| Money: paying, buying, ordering, subscribing, bidding, transferring. A payment whose amount cannot be read is refused | Sending, posting, replying, sharing, inviting |
| What cannot be read at all: it may be a payment | Deleting, replacing, closing without saving, cancelling a booking, in apps and on pages. Nothing brings these back: say "don't delete …" and a deletion asks |
| On a page or in an app for messages: closing your account for good, one message to all your contacts, a message with a bank or card number in it (`grave`, 2026-12-31) | Deleting anything else there; a message to the people you named |
| An app that keeps passwords | Creating an account; filling in a one-time code (never shown, logged or kept). A PIN, a passcode, a password and a card's own code are still never filled |
| In a command the agent runs in its own terminal: deleting what your message did not ask for | Giving access, permissions, settings, installs, downloads, commands |
| | Running what was just downloaded, a download piped into a shell included (`runsDownload`). A script FriedLiver can read that deletes still asks |
| | New files, forms, the clipboard, pictures of the screen, an unknown button, and what the agent itself calls irreversible |

What is a payment is told by the button and what hands it in, not by a price somewhere on the page: "Flag", "More" or "Save
draft" beside "$29 a month" is none, and nor is "OK" in a spreadsheet that lists payments.

Three buttons are taken for a payment by their words and go ahead where the whole page shows that they are none
(`src/shared/unpaid.ts`, 2026-12-31): writing down an expense ("Add expense"), a look at the details before the button that
pays ("Review"), and booking a table, a visit, a slot, a desk or an appointment where nothing speaks of money. A price, a card field, a payee's
account beside an expense, a picture with no name, "sends at once", a flight, a room or a ticket, or a page that was not read
whole: then it asks as before. "Don't book it yet" holds it. In an app only; FriedLiver's own browser still asks.
"Send" or "Confirm" beside an "Amount" and a box called "To" is a payment whatever the agent says of it.

The same button is not pressed twice by mistake (`src/shared/repeats.ts`): once "Remove" or "Update basket" led to its next page, going
back and pressing it with the same things filled in is held once and the agent told so; pressed again after that, it goes. When a
drawing is saved, words that were entered several times on the way are named, so that what they added twice can be taken away.

A turn on Full auto goes back to the agent only when its last step failed, or for a file that is not there
(`onlyFailed`, `src/shared/unchecked.ts`); what FriedLiver could not confirm is told to you, not looked at once more.

`fullAutoKind` (`src/shared/fullAuto.ts`) says which it is, for every way to act; `commandKind` (`src/host/commandKind.ts`)
does it for commands. The agent's word is no part of it, and a page's words can only make a step one of them. What goes
ahead is let go by an approval of its own kind (`authority.ts`, `full-auto`), once, for what was prepared, and looked at again
just before it is done (a command typed into a terminal: not if that was within the last second). Each message sent and each access given is told in the chat ("Full auto, not asked. Sent: …") and in the
action history. "Don't send it", "ask me first" or "I'll send it myself" in your words is kept until you say to send: the step is refused, with
no card (`src/shared/sendHold.ts`). Words that can be read both ways hold as well. "Sent" is said only where the step was seen to
work, else "Tried to send, not confirmed".
A page from outside that leads onto this computer or its network is neither opened nor read, unless you named that address in the chat.
A message can reach the wrong person, a page can trick the agent into sending one, and it cannot be called back.
`test/fixtures/fullAutoCases.txt` lists every labelled case with what it is.

## Action history (FriedLiver: Show App Control History)

Every `system_*` attempt, newest first: what it did (the host's summary: "Fill text field “To” with 12 characters
in Mail"), in which app or site, when, in which chat, its risk (Ordinary, Sends, Browser, Secrets, Caution, Money),
who let it go ahead (**You allowed it** on its card, **Do it**, **Allowed before**: this chat, Always, or **Full auto, not asked**),
whether it was done (and why not), and *Can't be undone*. Filter by chat and app. Kept in the editor's global state,
the newest 300 (`src/host/actionHistory.ts`); **Clear** empties it (the action log is separate).

- **Never typed or filled text**: summaries carry its length only, and any error that quotes what the call filled or
  typed has it replaced by "(N characters)" before it is kept. Nothing from a password field (those are refused).
- **Pictures**: a `system_screenshot_window` entry, and a pointer or typing step that used that app's screenshot, show
  the window shot only from the temp store while it still exists (it goes once used, after 10 minutes at most, and
  when FriedLiver closes); after that the entry says **picture deleted**. The file name is kept in memory only, never
  saved, and the picture is never copied.

![App control history](screenshots/app-control/history-dark.png)

## Undo last action

On the history page and as **FriedLiver: Undo Last App Action**: it says what it would do and asks, then:

- **A field the agent filled** (`set_value`): its value is read just before the agent fills it; Undo puts it back
  through the same path (Accessibility / UI Automation value, or a Windows text box's own messages), only for a
  one-line field read whole (text field, search field, combo box, value under 300 characters), and only while the
  field still holds exactly what the agent put there. A text area is not restored this way (its line breaks are not
  read).
- **Typing** (`system_ui_type`), and a **rename, move or duplicate the agent did from Finder's or Explorer's menus**:
  the app's own Edit ▸ Undo menu item, pressed only when its title names that action ("Undo Typing", "Undo Rename",
  "Undo Move of …"). macOS only: Windows' Undo items do not say what they undo, so FriedLiver does not press them.
- **Windows arranged with `system_window`**: full screen and minimize (and maximize on Windows) are taken back by the
  window's own restore, when the window was in none of those states before (as FriedLiver last left it) and is still as the agent left it. Tiling
  to a half and the Mac's maximize move it to a new frame; putting the old frame back would need a new helper call, so
  they are not offered.
- Only the last action, once, within 10 minutes. The undo goes in the action log.

**Can't be undone**: a payment, a send (message, post, submitted form) and a caution whose words say it is for good
(Delete Permanently, Empty Trash, Erase, Submit) carry *Can't be undone.* on their approval card before they run
(also when Do it lets them go) and in the history (`cannotUndo`, `src/shared/actionHistory.ts`).

## Linux

App control works on Linux with the Linux helper (`native/linux/friedliver-linux.py`, put in `bin/` as
`friedliver-ui` and `friedliver-screen` by `native/linux/install.sh`) and a desktop session (`linuxControl` in
`src/host/system.ts`). Without them the tools are left out of the session's tool list (`omittedTools`), a call that
arrives anyway answers `NOT_ON_LINUX` without running anything, and Agents & Accounts greys the switches out and says
what to install.

**X11 sessions (any desktop: GNOME or KDE "on Xorg", Xfce, MATE, Cinnamon, openbox):** the same commands and answers
as the Mac helper: reading and pressing controls through AT-SPI (`python3-gi`, `gir1.2-atspi-2.0`), clicks, drags,
strokes and scrolls in a window or anywhere on the screen, a click where the pointer is (`here`), keys held with the
pointer (`hold`) and `release`, keys, typing, arranging windows (`wmctrl`), pictures (`import`), the person's input
watched (`xinput test-xi2`, XTEST events left out). Needs `xdotool`, `xprop`, `xwininfo`, `wmctrl`, `xrandr`,
`xmodmap`, `xinput`, ImageMagick and `xclip`. Not in the editor on Linux: the FriedLiver pointer overlay (Maya's own app has it there, `native/linux/friedliver-pointer.py`, GTK 3) (and so Show me how; replies on screen are the helper's own card),
OCR, an app's Undo, Apple Shortcuts, the guided try; opening apps "like a person" opens them directly
and says so.

**Wayland sessions (`XDG_SESSION_TYPE=wayland`, GNOME, KDE Plasma, Sway and the rest):** Wayland gives no app the
places of other windows or a way to check where a pointer or key event lands, so the helper does not use xdotool there
(it would reach only XWayland windows, silently). It lists apps from AT-SPI (`apps`, one window an app, the id being
the app's process id), reads them, and presses, focuses and sets their controls through AT-SPI (`read`, `describe`,
`focused`, `act`); every click, key, typing, picture and arrangement answers `wayland`, said to the agent as "log in
with an on-Xorg session for all of app control". Not used: `ydotool` (it needs `/dev/uinput`, so root or a udev rule,
and cannot say which window its events reach) and the RemoteDesktop/ScreenCast portals (the person is asked on screen
to share, and the portal still gives no window places to check a click against). The person's own mouse and keys cannot
be watched there either, so using them (or Esc twice) does not pause an agent: the Stop command does. Unverified on a real Wayland desktop:
CI runs X11 (Xvfb) only.

**The Linux helper** (`native/linux/friedliver-linux.py`, installed as `bin/friedliver-ui` and `bin/friedliver-screen`)
runs as one process for the session: FriedLiver starts `friedliver-ui serve` on the first request (through `psHost.ts`,
as the Windows PowerShell host) and stops it after a minute with nothing to do. Each request is a line of base64 JSON
(`op` "ui" or "screen", the arguments, `FL_UI_*` environment and stdin the one-off helper took), and runs in a child
forked from the server before it talks to AT-SPI or X: its own accessibility connection, its own pipes and process
group. A request that is stopped or out of time is killed alone (`op` "cancel"), and the other chats' requests go on;
the server is stopped only if that request does not end within 3 seconds. If the server holds a thread, a socket or an event fd after its
imports, each request runs as a new helper instead. `watch` still runs on its own. Waits that were fixed pauses after
bringing a window forward (0.15 s) and before checking typed text arrived (0.3 s) now end as soon as the check holds,
with the same limits. Unverified on a real Linux desktop: which of fork or the fallback a given machine gets, and the
saving per click.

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
recorded and timed as the app-control benchmark (with the FriedLiver pointer showing each action). The pointer itself
(`test/systemOverlay.test.ts`) is shown over a real window on both: the overlay reports the cursor's tip on the
control's middle (or a field's left edge) and its label off the cursor; full-screen screenshots must show the cursor's
accent pixels at the tip and none around the control's edges (no box), and the window screenshot none where the cursor
is; the app in front stays in front; a click goes through it (the pointer tool's "covered" check passes with it up, and
on Windows `WindowFromPoint` on the cursor returns the app, never the overlay); a note in another colour; a real click
on its Stop pill; a reply card that keeps clear of the control just pointed at, goes on a click and leaves the front app
in front; and, in teach mode, a refused click, then a lesson step (cursor at the control, circle and numbered note) that
goes on when the test, as the person, types into TextEdit (Mac) or clicks Character Map's Select (Windows). The screenshots are kept as the `app-control-pointer-*`
artifacts. A click at the person's pointer (`test/pointerHere.test.ts`) is checked with the helper and PowerShell
mocked only: `friedliver-screen here` and the Windows `here` script have not run on a real desktop yet. Still to try
by hand on each OS: opening apps,
files and links, focus, notifications, volume, Shortcuts and window
screenshots, with the permissions above.
