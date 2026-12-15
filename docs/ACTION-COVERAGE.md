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
| 7 | Find and open an app through Spotlight / Start search | `keys` (cmd+space refused) → `point screen` on the menu bar's Spotlight icon / the taskbar's Search, `type`, `keys return` | gap | see Results | coverage |

### Windows (the OS's, not the program's)

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 8 | Move a window | `point drag` on the title bar (one app) | built | works | coverage |
| 9 | Resize a window | `point drag` on its corner, or `act` on the zoom button | built | built | coverage |
| 10 | Tile two windows side by side | Mac: Window ▸ Move & Resize menu (`act`), Windows: `keys` Win+arrows not sent (the Windows key is not a modifier) → `point screen` drag to the screen edge | gap | see Results | coverage |
| 11 | Full screen | `act` on the green button / View ▸ Enter Full Screen; Windows F11 (`keys`) | built | built | unit |
| 12 | Minimise / restore | `act` on the minimise button; restore from the Dock/taskbar (`point screen`) | gap (restore) | see Results | coverage |
| 13 | Spaces / virtual desktops: switch, move a window there | Mission Control / Task View (`point screen`); ctrl+arrows on the Mac (`keys`) | gap | built | — (CI has one Space; not tried) |
| 14 | Close a window | `act` on the close button (caution) | works | works | tasks (the caution rule) |
| 15 | Work across several monitors | `screen` (one PNG per display, its frame and scale), `point screen` with `display` | gap | built | coverage (one display on CI) |
| 16 | Scaled / Retina displays | the helpers divide by each display's scale | built (window only) | built | unit; CI has no scaled display |

### Menus, the Dock and the taskbar

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 17 | An app's menu bar menu item | `read menus` → `act` | works | works | tasks |
| 18 | Menu bar extras (Wi-Fi, battery, clock, third-party) / system tray icons | `read` of the shell (`SystemUIServer`, `ControlCenter`; `explorer` on Windows) or `point screen` | gap | see Results | coverage |
| 19 | Click a Dock / taskbar item | `point screen` on it (named by the hit test), or `read app "Dock"` → `act` | gap | see Results | coverage |
| 20 | Right-click a Dock / taskbar item (its menu: Quit, Options) | `point screen right_click` | gap | see Results | coverage |
| 21 | Right-click (context) menu inside an app | `point right_click` → `read` (the menu) → `act` | built | works | coverage |
| 22 | Start menu / Launchpad | `point screen` on Start, `type` | gap | see Results | coverage |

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
| 30 | Compress (zip) | right-click ▸ Compress / Send to ▸ Compressed folder (`point right_click`, `act`) | built | see Results | coverage |
| 31 | Move to Trash / Recycle Bin | `keys cmd+delete` / `delete`, or the menu item: **caution** | built | works (asked) | coverage, unit |
| 32 | Delete for good (Empty Trash, Shift+Delete) | **caution** in every mode (the dialog's words too) | built | works (asked) | tasks, unit |
| 33 | Quick Look / preview | `keys space` (send risk: asked in careful) | built | built | — |

### File dialogs

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 34 | Save As: name and place | `act set_value` on the name, `act` Save; the place by `keys cmd+shift+g` on the Mac | works | works | tasks |
| 35 | Open dialog: pick a file | the same, in an Open panel | built | works | coverage (browser upload) |
| 36 | Replace an existing file | caution (the dialog's question) | works | works | tasks |

### Text editing

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 37 | Type into a field | `act set_value`, `type` | works | works | tasks |
| 38 | Select all / a word / a range | `keys cmd+a`, `keys shift+arrows`, `point double_click`, `point drag` | built | works | coverage |
| 39 | Copy, cut, paste | `keys cmd+c/x/v` | built | works | coverage |
| 40 | Undo / redo | `keys cmd+z`, `cmd+shift+z` / `ctrl+y` | built | works | coverage |
| 41 | Find and replace | `keys cmd+f` / `ctrl+h`, `act set_value`, `act` Replace All (caution: "replace") | built | built | unit |
| 42 | Formatting (bold, fonts) | `keys cmd+b`, menus | works | works | tasks (Format menu) |

### Pointer, scrolling, gestures

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 43 | Click / double / right click in a window | `point` | works | works | tasks, ui-check.sh, systemPointer |
| 44 | Drag and drop inside one app | `point drag` | works | works | ui-check.sh, systemPointer |
| 45 | Drag and drop **between** apps (a file into an email, an image into a document) | `point screen drag` from one app to another | gap | see Results | coverage |
| 46 | Scroll | `point scroll` | works | works | systemPointer |
| 47 | Zoom (pinch, cmd/ctrl + / −) | `keys cmd+=`, `cmd+-` (pinch is not sent) | built | built | — |
| 48 | Trackpad gestures (swipe between Spaces, Mission Control) | not sent; the keyboard or `point screen` equivalents | gap | gap | — |
| 49 | Hover to see a tooltip | `point move`, then `read` (a tooltip is in the tree) or `screen` | built | see Results | coverage |

### Notifications

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 50 | Show a notification | `system_notify` | built | built | unit |
| 51 | Read a notification banner | `read app "NotificationCenter"` (Mac), `read app "ShellExperienceHost"`/`explorer` (Windows), or `screen` + `read ocr` | gap | see Results | coverage |
| 52 | Click a notification / its action button | `act` on it (its name decides the risk: "Reply", "Delete" ask) | gap | built | unit |
| 53 | Dismiss / clear notifications | `act` on Close / Clear (caution: "clear" is not, "close" is) | gap | built | unit |
| 54 | Open Notification Center / Action Center | `point screen` on the clock | gap | see Results | coverage |

### Search and settings

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 55 | Spotlight / Start search for a file or app | as #7 | gap | see Results | coverage |
| 56 | Dark mode on and off | System Settings ▸ Appearance (`act`), asked every time (an app that changes settings) | built | see Results | coverage |
| 57 | Wi-Fi, Bluetooth on/off | Control Center (`point screen` / `read app "ControlCenter"`), Quick Settings on Windows | gap | built | — (CI runners have no Wi-Fi or Bluetooth) |
| 58 | Display (brightness, resolution, arrangement) | System Settings ▸ Displays (`act`) | built | built | — |
| 59 | Sound (volume, output device) | `system_volume`; Settings ▸ Sound | works (volume) | works | unit |
| 60 | Security settings (firewall, FileVault/BitLocker, users, privacy, sharing) | the same UI, **caution** by their words, in every mode | gap (risk) | works (risk) | unit |

### Screenshots and recording

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 61 | Screenshot of one window, for the agent | `system_screenshot_window` | works | works | tasks |
| 62 | Screenshot of the whole desktop, for the agent | `screen` | gap | see Results | coverage |
| 63 | Take a screenshot as the person would (to a file) | cmd+shift+3/4 / Win+Shift+S: the first is sent by `keys`; the Windows key is not | gap | built (Mac) | — |
| 64 | Screen recording | the OS's recorder (QuickTime / Snipping Tool), through its UI | built | built | — |

### The browser

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 65 | Open a site, click, fill forms | FriedLiver's browser (`browser_*`), or `read`/`act` in Safari, Edge | works | works | tasks (the hostile shop) |
| 66 | Tabs: new, switch, close | `keys cmd+t`, `cmd+1..9`, `act` on tabs; closing is caution | built | built | unit |
| 67 | Downloads | FriedLiver's browser (`browserDownloads.ts`); in Safari/Edge through their UI | works (built-in) | works | unit |
| 68 | Upload a file through a page (the file picker) | `act` the page's button, then the Open dialog; or drag from Finder / Explorer (#45) | gap | see Results | coverage |
| 69 | Sign in to a site | **person** (passwords, one-time codes) | person | person | tasks (password box left out) |

### Apps that are hard to see

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 70 | Keyboard-only apps (Vim, TUIs, games' menus) | `keys`, `type` (terminals are always asked) | built | built | unit |
| 71 | Canvas and drawing apps | `point`, `type`, `read ocr` | built | see Results | coverage |
| 72 | Apps with no accessibility tree (games, some Electron/Java/Qt, DaVinci Resolve, remote desktops) | `screen`/`system_screenshot_window` + `read ocr` + `point` | gap (no text) | see Results | coverage |
| 73 | Java (Swing) / Qt apps | Mac: Java's AX bridge, Qt's AX: `read`; Windows: Java Access Bridge is usually off → OCR | gap | built | — |
| 74 | Remote desktop / VM windows | OCR + `point`; risk only from the OCR words | gap | built | — |

### Everything else people do

| # | Action | Tool(s) | Before | Now | Tested by |
|---|---|---|---|---|---|
| 75 | Print | `keys cmd+p`, the print dialog's Print (none; "Print" is not a send) | built | built | — |
| 76 | Install an app (a .dmg, an installer, the App Store) | the installer's UI: "Install" is **caution**; admin password is the person's | built | built | unit |
| 77 | Admin / UAC prompts | **person** (UAC is on the secure desktop: no program can click it) | person | person | — |
| 78 | macOS privacy and permission prompts (Accessibility, Screen Recording, "allow X to control Y") | **person**: refused under the point (their processes are on the never list) | gap (not refused) | works (refused) | unit |
| 79 | Passwords, one-time codes, passkeys | **person** | person | person | tasks, unit |
| 80 | Payments (the last button that spends) | **person** decides: money is asked in every mode | works | works | tasks |
| 81 | CAPTCHAs | **person** | person | person | — |
| 82 | FriedLiver's own windows | never acted on (refused under the point and as an app) | works | works | unit |
| 83 | Accessibility features (VoiceOver, Narrator, zoom) | through Settings, asked every time | built | built | — |
| 84 | Log out, lock, restart, shut down | **caution** words ("Log Out", "Restart", "Shut Down") | built | built | unit |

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

## Results

(Filled in from the coverage suite's CI runs.)
