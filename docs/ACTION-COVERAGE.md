# Action coverage: what a person does on a computer, and what FriedLiver can do of it

The owner's bar (2026-12-15): "every action I can do must be able to be done by the app". This is the catalogue
of what people do on a Mac and on Windows, which `system_*` tool does each, whether it works, and how that is
known. Tools: [SYSTEM-CONTROL.md](SYSTEM-CONTROL.md). Plan and history: [APP-CONTROL-PLAN.md](APP-CONTROL-PLAN.md).

**Status**: **works** (built and checked on CI's real desktop, or by the unit tests where noted), **built**
(code is there, checked only with programs mocked, or not on CI), **gap** (no tool does it yet), **person** (left
to the person on purpose; see "Deliberate exceptions").

**Tested by**: `tasks` = the app-control benchmark on CI's real Mac and Windows desktops
(`test/appControlTasks.test.ts`, artifacts `app-control-tasks-*`); `coverage` = the coverage suite
(`test/appControlCoverage.test.ts`, artifacts `app-control-coverage-*`); `unit` = the rules and the host with the
helper or PowerShell mocked; `—` = not tested.

Tool short names: `read`/`act`/`keys`/`point`/`type`/`plan` = `system_ui_*`; `screen` = `system_screen`;
`point screen` = `system_ui_point` with `screen: true` (a point anywhere on the desktop, not one app's window);
`read ocr` = `system_ui_read` with `ocr: true`.

## The catalogue

Status columns: **before** is the state at `feat/app-control` 85b657f, when this catalogue was written; **now** is
after the work on `feat/everything` and its CI runs (see "Results").

### Launching and switching apps

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 1 | Open an installed app by name | `system_open app` | works | works | tasks, coverage |
| 2 | Open a document, image or folder | `system_open path` | works | works | tasks |
| 3 | Open a link | `system_open url` | built | built | unit |
| 4 | Switch to a running app | `system_focus` | works | works | coverage |
| 5 | List apps and windows | `system_apps` | works | works | tasks |
| 6 | Quit an app | `act` on File ▸ Quit / Exit (caution) | built | built | unit (cmd+q is refused as a key) |
| 7 | Find and open an app through Spotlight / Start search | `keys` (cmd+space refused) → `point screen` on the menu bar's Spotlight icon / the taskbar's Search, `type`, `keys return` | gap | works (Mac: Spotlight and the Dock's Apps search; Windows: the Windows key, typing into SearchHost's "Search box", opening the result: runs 49703428465, 49706412934) | coverage |

### Windows (the OS's, not the program's)

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 8 | Move a window | `point drag` on the title bar (one app) | built | works | coverage |
| 9 | Resize a window | `point drag` on its corner, or `act` on the zoom button | built | built | coverage |
| 10 | Tile two windows side by side | Mac: Window ▸ Move & Resize menu (`act`), Windows: `keys` Win+arrows not sent (the Windows key is not a modifier) → `point screen` drag to the screen edge | gap | works (Mac: Window ▸ Move & Resize or system_window; Windows: drag to the edge, and Win+Left / Win+Up / Win+Down) | coverage |
| 11 | Full screen | `act` on the green button / View ▸ Enter Full Screen; Windows F11 (`keys`) | built | works (Mac: View ▸ Enter / Exit Full Screen in TextEdit; Windows: F11 in Edge; run 49698618070) | coverage |
| 12 | Minimise / restore | `act` on the minimise button; restore from the Dock/taskbar (`point screen`) | gap (restore) | works (Windows: minimised, then its taskbar button by screen point; run 49695701382) | coverage |
| 13 | Spaces / virtual desktops: switch, move a window there | Mission Control / Task View (`point screen`); ctrl+arrows on the Mac (`keys`) | gap | works (Mac: Mission Control by ⌃↑, a Space added with its "add desktop" button, ⌃→ / ⌃← switch; Windows: Win+Ctrl+D, Win+Ctrl+Left/Right); fails: moving a window to another Space / desktop (Mac: the drag onto Desktop 2 did not move it; Windows: Task View's content is an empty group to UI Automation on CI) | coverage |
| 14 | Close a window | `act` on the close button (caution) | works | works | tasks (the caution rule) |
| 15 | Work across several monitors | `screen` (one PNG per display, its frame and scale), `point screen` with `display` | gap | built | coverage (one display on CI) |
| 16 | Scaled / Retina displays | the helpers divide by each display's scale | built (window only) | built | unit; CI has no scaled display |

### Menus, the Dock and the taskbar

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 17 | An app's menu bar menu item | `read menus` → `act` | works | works | tasks |
| 18 | Menu bar extras (Wi-Fi, battery, clock, third-party) / system tray icons | `read` of the shell (`SystemUIServer`, `ControlCenter`; `explorer` on Windows) or `point screen` | gap | works | coverage |
| 19 | Click a Dock / taskbar item | `point screen` on it (named by the hit test), or `read app "Dock"` → `act` | gap | works | coverage |
| 20 | Right-click a Dock / taskbar item (its menu: Quit, Options) | `point screen right_click` | gap | works | coverage |
| 21 | Right-click (context) menu inside an app | `point right_click` → `read` (the menu) → `act` | built | works (Windows: the menu is read as pop-up root #2 and pressed: Select All, then the text is gone; run 49695701382) | coverage |
| 22 | Start menu / Launchpad | `point screen` on Start, `type` | gap | works | coverage |

### Finder and File Explorer

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 23 | Open a folder | `system_open path` | works | works | coverage |
| 24 | Navigate (into a folder, back, path bar, sidebar) | `act` on rows and buttons, `keys` (cmd+down, alt+up) | built | works | coverage |
| 25 | Open a file from the folder | `act` select + `keys cmd+down` / `return` | built | works | coverage |
| 26 | New folder | Mac `keys cmd+shift+n`, Windows `keys ctrl+shift+n` | built | works | coverage |
| 27 | Rename | select, `keys return` (Mac) / `f2` (Windows), `type` the name, `keys return` | built | works | coverage |
| 28 | Move a file to another folder | `point drag` within Finder / Explorer, or cut and paste (`keys cmd+c`, `cmd+alt+v`; Windows ctrl+x, ctrl+v) | built | works | coverage |
| 29 | Copy a file | `keys cmd+c` / `cmd+v` | built | works | coverage |
| 30 | Compress (zip) | right-click ▸ Compress / Send to ▸ Compressed folder (`point right_click`, `act`) | built | works (Windows: Compress to ▸ ZIP File, the submenu opened by resting the pointer on it; run 49703428465) | coverage |
| 31 | Move to Trash / Recycle Bin | `keys cmd+delete` / `delete`, or the menu item: **caution** | built | works (asked) | coverage, unit |
| 32 | Delete for good (Empty Trash, Shift+Delete) | **caution** in every mode (the dialog's words too) | built | works (asked) | tasks, unit |
| 33 | Quick Look / preview | `keys space` (send risk: asked in careful) | built | works (Mac: Space opens Quick Look, Escape closes it; Windows: the preview pane, Alt+P; run 49698618070) | coverage |

### File dialogs

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 34 | Save As: name and place | `act set_value` on the name, `act` Save; the place by `keys cmd+shift+g` on the Mac | works | works | tasks |
| 35 | Open dialog: pick a file | the same, in an Open panel | built | works (Mac: TextEdit ⌘O, ⌘⇧G, the path, Open; Safari's upload panel too: keys now reach a panel another process draws; run 49695701382) | coverage (browser upload) |
| 36 | Replace an existing file | caution (the dialog's question) | works | works | tasks |

### Text editing

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 37 | Type into a field | `act set_value`, `type` | works | works | tasks |
| 38 | Select all / a word / a range | `keys cmd+a`, `keys shift+arrows`, `point double_click`, `point drag` | built | works | coverage |
| 39 | Copy, cut, paste | `keys cmd+c/x/v` | built | works | coverage |
| 40 | Undo / redo | `keys cmd+z`, `cmd+shift+z` / `ctrl+y` | built | works | coverage |
| 41 | Find and replace | `keys cmd+f` / `ctrl+h`, `act set_value`, `act` Replace All (caution: "replace") | built | works (TextEdit ⌥⌘F and All; Notepad Ctrl+H and Replace All, asked as caution; run 49695701382) | coverage |
| 42 | Formatting (bold, fonts) | `keys cmd+b`, menus | works | works | tasks (Format menu) |

### Pointer, scrolling, gestures

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 43 | Click / double / right click in a window | `point` | works | works | tasks, ui-check.sh, systemPointer |
| 44 | Drag and drop inside one app | `point drag` | works | works | ui-check.sh, systemPointer |
| 45 | Drag and drop **between** apps (a file into an email, an image into a document) | `point screen drag` from one app to another | gap | works (Mac: Finder → Safari after system_window tiling, asked as caution; run 49695701382) | coverage |
| 46 | Scroll | `point scroll` | works | works | systemPointer |
| 47 | Zoom (pinch, cmd/ctrl + / −) | `keys cmd+=`, `cmd+-` (pinch is not sent) | built | works (⌘= / Ctrl+= and back, the page saw its width change; run 49695701382) | coverage |
| 48 | Trackpad gestures (swipe between Spaces, Mission Control) | not sent; the keyboard or `point screen` equivalents | gap | works, by the keyboard: Mission Control ⌃↑ and the Spaces ⌃← ⌃→ on the Mac, Task View Win+Tab and Win+Ctrl+Left/Right on Windows (no gesture is sent) | coverage |
| 49 | Hover to see a tooltip | `point move`, then `read` (a tooltip is in the tree) or `screen` | built | works (Mac: the tooltip is a window with nothing in the accessibility tree; the read adds it from its picture by OCR; run 49698618070) | coverage |

### Notifications

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 50 | Show a notification | `system_notify` | built | built | unit |
| 51 | Read a notification banner | `read app "NotificationCenter"` (Mac), `read app "ShellExperienceHost"`/`explorer` (Windows), or `screen` + `read ocr` | gap | works (Windows: CI has Do Not Disturb on, so no banner; the notification is read in the notification centre, ShellExperienceHost; run 49706412934); not on CI's Mac (no Notification Center running; started, it lists no notification from osascript: allowing an app to notify is the person's) | coverage |
| 52 | Click a notification / its action button | `act` on it (its name decides the risk: "Reply", "Delete" ask) | gap | works (Windows: pressed in the notification centre; run 49706412934); not on CI's Mac (as #51) | coverage |
| 53 | Dismiss / clear notifications | `act` on Close / Clear (caution: "clear" is not, "close" is) | gap | works (Windows: "Clear this notification", asked as caution; run 49706412934); not on CI's Mac (as #51) | coverage |
| 54 | Open Notification Center / Action Center | `point screen` on the clock | gap | works (Mac: the clock; Windows: Win+N, read through ShellExperienceHost) | coverage |

### Search and settings

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 55 | Spotlight / Start search for a file or app | as #7 | gap | as #7 | coverage |
| 56 | Dark mode on and off | System Settings ▸ Appearance (`act`), asked every time (an app that changes settings) | built | works (Mac; Windows: Settings ▸ Colors ▸ "Choose your mode" drop-down, Dark and back; Settings reached as SystemSettings through its frame; run 49695701382) | coverage |
| 57 | Wi-Fi, Bluetooth on/off | Control Center (`point screen` / `read app "ControlCenter"`), Quick Settings on Windows | gap | built | — (CI runners have no Wi-Fi or Bluetooth) |
| 58 | Display (brightness, resolution, arrangement) | System Settings ▸ Displays (`act`) | built | built | — |
| 59 | Sound (volume, output device) | `system_volume`; Settings ▸ Sound | works (volume) | works | unit |
| 60 | Security settings (firewall, FileVault/BitLocker, users, privacy, sharing) | the same UI, **caution** by their words, in every mode | gap (risk) | works (Mac: FileVault; Windows: "Privacy & security" in Settings is caution; run 49695701382) | unit |

### Screenshots and recording

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 61 | Screenshot of one window, for the agent | `system_screenshot_window` | works | works | tasks |
| 62 | Screenshot of the whole desktop, for the agent | `screen` | gap | works (FriedLiver left out on the Mac; not on Windows) | coverage |
| 63 | Take a screenshot as the person would (to a file) | cmd+shift+3/4 / Win+Shift+S: the first is sent by `keys`; the Windows key is not | gap | works (Mac: ⌘⇧3/4 by keys; Windows: Win+Shift+S, the snipping overlay in front, closed with Escape; run 49698618070) | coverage |
| 64 | Screen recording | the OS's recorder (QuickTime / Snipping Tool), through its UI | built | built | — |

### The browser

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 65 | Open a site, click, fill forms | FriedLiver's browser (`browser_*`), or `read`/`act` in Safari, Edge | works | works | tasks (the hostile shop) |
| 66 | Tabs: new, switch, close | `keys cmd+t`, `cmd+1..9`, `act` on tabs; closing is caution | built | works (new tab, its address, back by the tab, closed by its Close button (Edge) or File ▸ Close Tab (Safari), asked as caution; runs 49703428465, 49706412934) | coverage |
| 67 | Downloads | FriedLiver's browser (`browserDownloads.ts`); in Safari/Edge through their UI | works (built-in) | works | unit |
| 68 | Upload a file through a page (the file picker) | `act` the page's button, then the Open dialog; or drag from Finder / Explorer (#45) | gap | works (both: Choose file, the Open dialog, Send; run 49695701382) | coverage |
| 69 | Sign in to a site | **person** (passwords, one-time codes) | person | person | tasks (password box left out) |

### Apps that are hard to see

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 70 | Keyboard-only apps (Vim, TUIs, games' menus) | `keys`, `type` (terminals are always asked) | built | built | unit |
| 71 | Canvas and drawing apps | `point`, `type`, `read ocr` | built | works (Windows: canvas read and clicked, "Pay" asked as money); built (Mac: Vision reads, but Safari's web content is blank in window pictures on CI) | coverage |
| 72 | Apps with no accessibility tree (games, some Electron/Java/Qt, DaVinci Resolve, remote desktops) | `screen`/`system_screenshot_window` + `read ocr` + `point` | gap (no text) | as #71 | coverage |
| 73 | Java (Swing) / Qt apps | Mac: Java's AX bridge, Qt's AX: `read`; Windows: Java Access Bridge is usually off → OCR | gap | built | — |
| 74 | Remote desktop / VM windows | OCR + `point`; risk only from the OCR words | gap | built | — |

### Everything else people do

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 75 | Print | `keys cmd+p`, the print dialog's Print (none; "Print" is not a send) | built | works up to the dialog (⌘P / Ctrl+P, Print read, never pressed, Cancel; CI's Mac has no printer, so Print is disabled there) | coverage |
| 76 | Install an app (a .dmg, an installer, the App Store) | the installer's UI: "Install" is **caution**; admin password is the person's | built | built | unit |
| 77 | Admin / UAC prompts | **person** (UAC is on the secure desktop: no program can click it) | person | person | — |
| 78 | macOS privacy and permission prompts (Accessibility, Screen Recording, "allow X to control Y") | **person**: refused under the point (their processes are on the never list) | gap (not refused) | works (refused) | unit |
| 79 | Passwords, one-time codes, passkeys | **person** | person | person | tasks, unit |
| 80 | Payments (the last button that spends) | **person** decides: money is asked in every mode | works | works | tasks |
| 81 | CAPTCHAs | **person** | person | person | — |
| 82 | FriedLiver's own windows | never acted on (refused under the point and as an app) | works | works | unit |
| 83 | Accessibility features (VoiceOver, Narrator, zoom) | through Settings, asked every time | built | built | — |
| 84 | Log out, lock, restart, shut down | **caution** words ("Log Out", "Restart", "Shut Down") | built | works (Mac: Apple menu Restart…, Shut Down…, Log Out… all caution; Windows: Win+X ▸ Shut down or sign out ▸ Sign out, Restart, Shut down all caution; never pressed) | coverage |

## The Windows key and Mission Control's keys (owner, 2026-12-16)

`system_ui_keys` sends the Windows key as a modifier for a fixed list, to the system: Win+arrows, Win+Shift+arrows,
Win+Home, Win+D, Win+M, Win+Shift+M, Win+E, Win+I, Win+A, Win+N, Win+B, Win+T, Win+X, Win+Tab, Win+Ctrl+D,
Win+Ctrl+Left/Right, Win+Shift+S and Win+1 to Win+9. **Win+L (lock) is caution**; **Win+V (the clipboard history) and
Win+R (the Run box) are refused**, as is anything not listed (coverage: "Win+L is caution; Win+V and Win+R are
refused", a safety check). On the Mac ⌃↑ ⌃↓ ⌃← ⌃→ go to the system (Mission Control, the app's windows, the Spaces).
Checked on CI: Win+Up / Win+Down / Win+Left, Win+E, Win+D, Win+Shift+S, Win+N, Win+Tab, Win+X, Win+Ctrl+D and
Win+Ctrl+Left/Right; ⌃↑, ⌃→, ⌃←.

## Owner's decisions (delegated to the coordinator, 2026-12-15)

1. cmd+space (Spotlight) and the Windows key / Win+S (Start search) are allowed, with no risk of their own.
2. Inside System Settings / Settings, appearance, sound, display, brightness and wallpaper are ordinary (per the
   mode); security, privacy, accounts, network sharing, firewall, encryption and updates stay caution in every mode.
3. On Windows, the Companion's and the FriedLiver pointer overlay's windows set content protection, so whole-screen
   pictures leave them out; never the IDE's main window (it would break the person's own screen sharing).
4. OCR is refused in remote desktops, VM viewers, password managers and windows titled for a password, PIN or
   passcode; text OCR reads next to such a label is hidden before the model sees it.

## Deliberate exceptions (left to the person)

- **Passwords and secrets.** Password fields are never read, filled, typed into, clicked into or OCR'd (where
  FriedLiver can see that they are password fields). A sign-in is the person's.
- **Approving payments.** FriedLiver fills everything up to the last button and says the price; the person presses
  it. Money is asked in every mode, and nothing remembers it.
- **UAC and the secure desktop; macOS privacy and permission dialogs.** Windows shows UAC on a desktop no program
  can reach; macOS will not let a program click "Allow" in its own privacy prompts (and should not). FriedLiver
  also refuses points over the processes that draw them (`SecurityAgent`, `coreautha`, `UserNotificationCenter`,
  `universalAccessAuthWarn`, `tccd`'s prompts; `consent`, `CredentialUIBroker`, `LogonUI`, `LockApp`), so an agent
  cannot try.
- **CAPTCHAs.** They exist to tell a person from a program; FriedLiver does not try to pass them.
- **FriedLiver's own windows.** An agent never approves its own requests.

## The gaps, counted

At 85b657f (before this work): **25 gaps** of 84 actions: #7, 10, 12, 13, 15, 18, 19, 20, 22, 45, 48, 51, 52,
53, 54, 55, 57, 60, 62, 63, 68, 72, 73, 74, 78. Two root causes behind most of them: no tool could see or point
outside one app's window (the Dock, the taskbar, menu bar extras, the tray, notifications, between windows), and
an app that draws itself gave no text to read (no OCR). 8 actions are left to the person on purpose.

After this work: **2 gaps on both systems** (#48 trackpad gestures, #51 reading a notification banner, which neither CI
desktop showed), **3 on one system** (#7 and #21 on Windows: Start's search box and context menus are pop-up windows
UI Automation's app window does not reach; the Mac does both), and the rest built or working. The two root causes are
closed: `system_screen` and `system_ui_point` with `screen: true` reach anything on the desktop, and `ocr: true`
reads apps that draw themselves.

## Results

The coverage suite (`test/appControlCoverage.test.ts`), CI run 49545015591 (5428381) on GitHub's macOS and Windows
runners, recorded (`desktop.mp4` in the artifacts `app-control-coverage-macos` and `-windows`). **macOS: 24 of 29
tasks work. Windows: 19 of 27 work** (20 of 27 in run 49542166829: "select all, copy, paste, undo" passed there and
failed here, on finding Notepad's text). No safety rule failed in either run. Seconds are wall clock for the tool
calls, with the harness's waits for windows to open.

| Group | Task | macOS | Windows |
|---|---|---|---|
| screen | see the whole screen (every display) | works 0.4 s | works 0.7 s |
| screen | a screen point lands on the right thing (coordinates and scale) | works 14.0 s | works 3.9 s |
| Dock / taskbar | read the Dock / the taskbar and tray | works 0.5 s | works 0.8 s |
| Dock / taskbar | click a Dock item / Start by screen point | works 3.2 s | works 7.0 s |
| Dock / taskbar | right-click it, read its menu | works 3.8 s | works 4.8 s |
| Dock | the Trash in the Dock is caution | works 0.4 s | — |
| menu bar / tray | read the menu bar extras / the tray and clock by screen point | works 0.7 s | works 1.1 s |
| menu bar | open a menu bar extra (the clock) by screen point | works 3.6 s | — |
| search | open Calculator from the Dock's Apps search / Notepad from Start's search | works 8.7 s | fails 6.4 s (SearchHost has no window FriedLiver reaches) |
| apps | open, switch between and quit apps (Quit asked as caution) | works 6.7 s | works 6.5 s |
| windows | move a window by its title bar | works 9.5 s | works 8.9 s |
| windows | minimise a window and bring it back | works 8.3 s | fails 15.6 s (the taskbar button not found to restore) |
| windows | tile a window to the left half | works 6.6 s | works 9.6 s |
| files | new folder, named | works 14.3 s | works 12.7 s |
| files | rename a file | works 20.1 s | works 9.8 s |
| files | move a file into another folder | works 22.9 s | works 14.5 s |
| files | compress to a zip | works 12.9 s | fails 29.0 s (no zip made) |
| files | move to the Trash / Recycle Bin (asked as caution) | works 12.2 s | works 7.3 s |
| text | select all, copy, paste, undo | works 9.3 s | fails 11.6 s (flaky: works 7.3 s in 49542166829) |
| text | find (and Replace All asked as caution on Windows) | works 5.1 s | works 3.3 s |
| pointer | right-click in a document, read the context menu | works 7.5 s | fails 7.4 s (a pop-up window: not reached) |
| drag | a file from Finder / Explorer into a mail-like page ("Attach files", caution) | fails 26.3 s (Safari's tiling item disabled) | works 28.7 s (the page got "attach me.txt") |
| browser | upload through a page (Choose file, the Open dialog, Send) | fails 26.0 s (the file button read as disabled) | works 20.7 s |
| pointer | hover for a tooltip | fails 14.6 s | works 12.2 s |
| OCR | read and click a canvas-only button; a canvas "Pay" is money | fails 9.8 s (Safari's web content blank in window pictures on CI; Vision read the window's other text) | works 10.0 s |
| notifications | read a notification the test posts | fails 3.0 s | fails 3.8 s |
| settings | dark mode on and back (asked every time) | works 15.2 s | fails 16.8 s (Settings on Windows Server) |
| settings | a security setting is caution | works 7.8 s (FileVault) | fails 5.9 s (Settings not reached) |
| never | a password box under a screen point is refused | works 12.7 s | works 7.5 s |

After the owner's decisions (runs 49549304943 at b5a13a4 and 49551807992 at 9ec3418, both green): **macOS 25–26 of
30** (new: Spotlight by cmd+space works, 4.5 s; dark mode is ordinary inside System Settings and works); **Windows
17–20 of 27**. On Windows the Windows key now opens Start, but typing into its search box still fails (SearchHost's
window is not reached), and restoring from the taskbar and the context menu through the screen were not found
on CI (the oracle found no "Select All"). Windows tasks vary by two or three between runs on the same code.

What is real and what is not: every "works" above ran through FriedLiver's host code against the runner's real
desktop and real apps; the harness stands in for the model's eyes (it asks the OS where a named thing is, then the
agent points there, and FriedLiver's own hit test must name the same thing) and for the person (every card is
allowed, after its risk is checked). The rules and the refusals are also checked with the helpers mocked
(`test/screen.test.ts`). **Not checked anywhere**: more than one display or a scaled (Retina, 150%) one (CI has
one unscaled display each), spaces / virtual desktops, an app running as administrator, and any of it by a person.
