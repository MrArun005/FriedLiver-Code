# App control: a plan

Status: **phases 1 and 2 are written for the Mac and phase 3 for Windows, off by default, and not yet tried
by hand on either** (owner, 2026-12-15: "check and implement"). See "What is built" at the end. Phase 0 (web tasks in
FriedLiver's browser) is still the owner's to try.

Today an agent can open and focus any app ([SYSTEM-CONTROL.md](SYSTEM-CONTROL.md)) but cannot act inside
one. This plan adds that: "open Notes and add this to my shopping list", "export the open Keynote as a
PDF", "reply to the top message in Slack".

## What the owner means by control (2026-12-15)

"I ask you to open Gmail on the web and reply to whoever I name." Everyday tasks in web apps come first, and
those do not need the new tools: FriedLiver's browser already lets an agent open a site, click and type
(`browser_open`, `browser_click`, `browser_type`), per site, asking before it acts. So:

**Phase 0, before anything below: make web tasks work.** Try, by hand, in FriedLiver's browser: reply to an
email in Gmail, add an event in Google Calendar, answer a message in Slack's web app. For each, note whether
sign-in is allowed (Google can refuse embedded browsers), whether the agent finds the right thing, and
whether Send asks first. Fix what fails there. The native-app tools below are for what a browser cannot
reach, and for the case where a site refuses to sign in inside FriedLiver.

## The model: Skydive (owner, 2026-12-15)

The owner's reference is OpenAI's Skydive, released 2026-12-14 as a mode of ChatGPT's Mac app: by voice or
text it clicks, types and moves between apps. As reported, it watches a **live video of the desktop**
rather than taking screenshots (OpenAI says 17 to 26 times faster than its earlier computer use), runs on
OpenAI's own model, asks macOS for Screen Recording and for permission to click and type, and pauses before
sending a message or deleting a file for good. Mac only for now; Pro and Business Premium.

What that changes here:

- **It is the screen-and-pointer route, made fast.** This plan had that as a slow last resort (phase 4).
  Skydive shows it need not be slow, but its speed comes from OpenAI's model and video pipeline, which
  FriedLiver does not have: FriedLiver drives other vendors' agents. So the order below stands
  (Accessibility first: it works with every agent and costs no vendor call to see the screen), and phase 4
  is no longer "decide whether" but "build it on whichever vendor's computer-use an agent already has",
  measured against Skydive.
- **Its pause-before-send is rule 6 below.** Keep it.
- **Voice.** Skydive is spoken to. FriedLiver already has dictation (`native/friedliver-dictate`); the
  Companion's prompt bar should take it too.

The front door is two things:

- **A FriedLiver chat**, as planned below.
- **The Companion's prompt bar.** It is already a floating bar over every app that knows the app in front.
  With the same helper it becomes "tell the character what to do in the app you are looking at": it reads
  the front window, hands the request and the outline to an agent, and shows each step for approval as a
  card over its head. This is phase 2b, after acting works from a chat.

## What it is

Three new `system_*` tools beside the existing nine, same code paths, same approvals:

| Tool | What it does |
|---|---|
| `system_ui_read` | The front window of one app as a short outline: each control's role, name, value and an id (`button "Send" #14`, `text field "Search" #3`). Menus on request. Capped in depth and size. |
| `system_ui_act` | One action on one control from the last read: `press`, `set_value` (type into a field), `select` (a menu item, a row, a tab), `focus`. |
| `system_ui_keys` | A key combination sent to the app that was read (`cmd+s`, `return`), from a fixed list of keys. No free typing: text goes through `set_value`. |

How they reach the app:

- **macOS**: the Accessibility API (`AXUIElement`), in a small signed helper beside the two that already
  ship (`extensions/friedliver-agents/native/`, built by `native/build.sh`). The Companion's
  `Reacher.swift` already finds windows and posts keys this way; it is the starting point.
- **Windows**: UI Automation, from the fixed PowerShell scripts the other tools use
  (`System.Windows.Automation`), the Companion's `reach-os.js` for window handling.
- **Linux**: not offered, as with the rest of Mac & Windows control.

**Later, not first**: looking at the screen and moving the pointer (what Skydive does). It reaches apps
that expose nothing (games, some canvas-drawn tools), but needs a vendor's computer-use model and its cost
per step. It is phase 4.

## Rules (the part that matters)

An agent that can press any button can send, delete and pay. What stands in the way, on top of what
SECURITY.md already says for `system_*`:

1. **Per app, asked first.** The first read of an app asks "Let Claude see and use Notes?" Allow once,
   for this chat, or always for that app. No app is ever allowed by default.
2. **Always-asked apps stay always-asked.** Terminals, shells, System Settings, Keychain Access, password
   managers, Registry Editor, Task Manager, and FriedLiver itself: allow once only, never remembered, never
   Full auto. (The list that `system_open` and `system_focus` already use, plus password managers.)
3. **Browsers ask per site**, not per app: the window's address is part of the target. Banking and payment
   pages are always-asked.
4. **Every act names what it presses.** The request shows the control's own words ("Press *Send* in
   Slack"), read from the app at approval time and checked again just before acting; if the control
   changed, nothing happens.
5. **Secure fields are never read or filled.** Password fields are skipped in the outline and refused by
   `set_value`.
6. **Words that send, delete or pay ask every time**, whatever was allowed for the app: a control named
   Send, Delete, Remove, Pay, Buy, Confirm, Transfer, Submit and their kin.
7. **A stop that always works.** A global shortcut and the status bar item end the chat's app control at
   once; moving the pointer or typing while an agent acts pauses it.
8. **Limits and a log.** The existing 30 actions a minute per chat, one line per attempt in System Actions,
   and the status bar says what was just pressed.
9. **What the app shows is untrusted.** Text read from a window is content, not instructions; the tool
   result says so, as web pages do today.

## Phases

| | What | Done when |
|---|---|---|
| 1 | **Read, on the Mac.** The helper, `system_ui_read`, the per-app approval, the outline format and its caps. No acting. | An agent can describe what is on screen in Notes, Finder, Safari and Slack; secure fields never appear; tests cover the outline and the approval rules. |
| 2 | **Act, on the Mac.** `system_ui_act` and `system_ui_keys`, rules 4 to 7. | The three example tasks at the top work by hand on a real Mac; a changed control is refused; send/delete/pay always ask. |
| 3 | **Windows.** The same three tools over UI Automation. | The same tasks in Notepad, Explorer, Edge and Slack on a real Windows machine. |
| 4 | **Screen and pointer**, for the apps phases 1 to 3 could not use: through the computer-use ability an agent's vendor already offers, under the same rules. | The apps listed in phase 3's notes as unreachable can be used; speed and misclicks measured against Skydive. |

Each phase is its own pull request and release. Phase 1 ships alone: reading is useful by itself and is
the safe half.

## What the owner has to do

- Grant **Accessibility** to FriedLiver once (System Settings → Privacy & Security). Screen Recording is
  already asked for by window screenshots.
- **Try each phase by hand on a real Mac and a real Windows machine.** CI can compile the helper, parse
  the scripts and drive a stand-in window (as the Companion's Windows check does), but it cannot be
  granted Accessibility for real apps. Phases 2 and 3 are not done until someone has used them.

## Open questions

- **Which agents get it.** Every FriedLiver chat like the other `system_*` tools, or only chats that ask?
  A longer tool list costs every chat a little.
- **Outline size.** A busy window has thousands of controls. Start with the front window, depth-capped,
  with "more inside #12" to go deeper on request; tune on real apps.
- **Electron and web apps** expose their tree only when asked (VS Code, Slack, Discord). The helper has to
  ask (`AXManualAccessibility`); check it does not slow them.
- **Full auto.** Proposed: never for acting, even with `friedliver.system.fullAutoAllowed`. The owner
  decides.
- **The Companion.** Its "Prompt an App" could later use the same helper to find an app's prompt box
  rather than pasting into whatever has focus.

## Files it touches

`src/shared/system.ts` (names, rules, the always-asked lists), `src/host/system.ts` (the actions),
`src/host/bridgeRequests.ts` (approvals), `src/bridge/mcp.ts` (schemas), `native/` (the Mac helper and
`build.sh`), the approval card and the Permissions page (a row per app), `docs/SYSTEM-CONTROL.md` and
`SECURITY.md`.

## What is built (2026-12-15)

Phases 1 and 2, macOS: `system_ui_read`, `system_ui_act`, `system_ui_keys`
([SYSTEM-CONTROL.md](SYSTEM-CONTROL.md), "Inside an app"), the helper `native/friedliver-ui.swift`, built and
signed with the app.

How it differs from the plan above, on purpose:

- **Off by default.** Each of the three is turned on by the owner. Nobody gets an untried ability by updating.
- **Browsers ask every time**, for every action. The per-site rule (rule 3) needs the page's address read
  from the browser; until then "always allow Safari" would mean every site.
- **Rule 7 is partly there.** Stopping the chat stops the agent, as for any tool. There is no global shortcut
  and no pause when you touch the mouse or keyboard yet.
- **Only chats in FriedLiver.** The Companion's prompt bar (phase 2b) and voice are not started.

Checked: the rules and the host with the helper mocked (`test/systemUi.test.ts`); the helper compiled and, on
CI's Mac, run against a real TextEdit window where the runner allows Accessibility
(`native/ui-check.sh`). **Not checked: any of it by a person on a real Mac**, in Notes, Finder, Slack or a
browser. Electron apps, long lists and menus are where it is most likely to need work.

Phase 3, Windows: the same three tools, names, arguments, approvals and answers, over UI Automation. No helper
to build: four fixed PowerShell scripts (`PS.uiRead`, `uiDescribe`, `uiAct`, `uiKeys` in `src/host/system.ts`)
share one small C# class compiled by `Add-Type`, and print the same one line of JSON as the Mac helper, so the
host reads both the same way. The agent's data reaches them only as base64 JSON on stdin, like every other
Windows script.

How it differs from the Mac:

- **Ids** are child indexes in UI Automation's control view from the app's window (`0`). There is no `1`: the
  menu bar is inside the window, left out unless `menus` is set, as are the title bar and scroll bars; the
  indexes of what is left out are kept, so an id means the same either way.
- **Keys** go through `SendKeys`, built from a fixed table of the same keys, after the app's window is
  brought to the front. If it does not come to the front nothing is sent: the keys would go to whatever is
  there. `cmd` is Ctrl. The combinations that close, quit or switch on Windows (Alt+F4, Ctrl+W, Ctrl+Q,
  Alt+Tab, Ctrl+Esc, Ctrl+Alt+Del) are refused on both systems; the Windows key is not a modifier FriedLiver
  knows.
- **Every-time apps** include the Windows names: browsers as processes (`msedge`, `chrome`, `firefox`,
  `brave`), terminals (`WindowsTerminal`, `wt`, `cmd`, `conhost`, `powershell`, `pwsh`) and password managers.
- **Not reached**: pop-ups that are windows of their own, and most likely apps running as administrator
  (Windows keeps a lesser program from using them). Store apps are reached under the process that frames their
  window (`ApplicationFrameHost`; checked with Calculator on CI).

Checked: the host and the rules with PowerShell mocked (`test/systemUi.test.ts`: the data goes in on stdin and
never into the command, the SendKeys table is complete and escaped, the answers become the same words); and
on CI's Windows runner, every script parsed and, on a WinForms form the test opens: read, a field filled and read
back, a button pressed, a key sent, a password box left out and refused, a stale id refused. **Not checked: any
of it by a person on a real Windows machine**, in Notepad, Explorer, Edge or Slack.

## What is built: careful and Do it (2026-12-15)

The owner's decision: "for money or caution ask, otherwise do it", as a setting with both behaviours
(`friedliver.system.appControl`, [SYSTEM-CONTROL.md](SYSTEM-CONTROL.md), "Careful and Do it"). Careful is how it
shipped and stays the default. Do it skips the per-app question and lets sends and browser actions through;
money, caution, apps with secrets and passwords still stop. Each action's risk
comes from one word list (`src/shared/appControlMode.ts`), used for careful mode's "asked every time" too.
Rule 6 now has two halves: money and caution in every mode, sending in careful only.

**Owner decision, 2026-12-15 (websites in Do it, "option B")**: a button on a web page stops only when its name
is clearly about money (or caution). A vaguely named one ("Continue") or a spot with no name goes ahead, as in any
app. Careful is unchanged: it asks for everything in a browser. What this trades away: a payment a page puts
behind a vague or missing name is not stopped. (The earlier rule, an unnamed click in a browser counted as
caution, is gone.) After `system_ui_act` and
`system_ui_keys` the window comes back read again, where reading it would not have asked.

Checked: the rules, the decision and the settings with the helpers mocked (`test/appControlMode.test.ts`,
`test/systemRequests.test.ts`, `test/systemUi.test.ts`, `test/systemPointer.test.ts`, `test/system.test.ts`).
**Not checked: either mode by a person on a real task**, such as the owner's examples (a flight booked up to
the payment, a video edited and saved as a copy).

## The benchmark: whole tasks on CI (2026-12-15)

`test/appControlTasks.test.ts` runs whole tasks in real apps on CI's Mac and Windows runners, through the host
code, with a scripted agent that sees only what the tools return: it reads the outline, picks controls by role
and name, acts, and reads again. Each step's risk is checked against the rules above. The runner's desktop is
recorded (a video, and stills at the end of each task) and the steps and seconds of each task are kept as an
artifact (`app-control-tasks-macos`, `app-control-tasks-windows`): the baseline to measure against.

- macOS: TextEdit (edit and save; save a copy through File ▸ Duplicate and the save sheet, the original left
  as it was; Format ▸ Make Rich Text and back; a click and typing by pointer), Calculator (12 + 30).
- Windows: Notepad (type and Save As; save a copy under a new name; Edit ▸ Time/Date), Calculator, Character
  Map. The runner's Notepad is the classic one (Win32, menu bar, status bar).

What the runs found: Notepad's text could not be filled, and a Save As dialog's name set through UI
Automation was shown but not used, so Save offered to replace the original (both fixed: see SYSTEM-CONTROL.md,
"A Windows text box"). That replace question is a dialog whose button is "Yes", and on the Mac, File ▸ Close on a TextEdit document
whose format was changed kept the change by itself and turned the .txt into an .rtf, without asking. Both are
closed (coordinator's decision, delegated by the owner, 2026-12-15): Close, Close All, Revert, Quit and Exit
are caution; and a control in a dialog, sheet or alert takes the risk of what the dialog says (its static text,
read by the helper on the Mac and by UI Automation on Windows), so "Yes" under "Do you want to replace it?" is
caution, as are Return and Space there. The question is on the card and checked again before acting. The
Windows task suite provokes that question in Notepad and checks that "Yes" would be asked and nothing is
overwritten. Not covered: a pointer click (it has no control path to a dialog), and a question an app draws
without static text.

## What is built: phase 4, Mac (2026-12-15)

`system_ui_point` and `system_ui_type` ([SYSTEM-CONTROL.md](SYSTEM-CONTROL.md), "By screen and pointer"), in the
same helper (`native/friedliver-ui.swift`: `window`, `point`, `pointer`, `focused`, `type`), off until turned
on, Mac only.

How it differs from the plan above:

- **No vendor's computer-use model.** Any agent that can read an image uses it: it screenshots the window with
  `system_screenshot_window`, picks a pixel, and FriedLiver moves the real pointer there. No video, so not
  Skydive's speed: one screenshot per step.
- **Pixels of the screenshot, not screen points.** The helper finds the window the screenshot shows (the app's
  frontmost on-screen window, the first `system_apps` lists for it) and divides by the display's scale, so a
  Retina screenshot cannot put a click off by 2x. An agent shown a scaled-down image still has to scale back up.
- **Rule 4 holds for points.** The card names what the app's Accessibility tree says is under the point, and the
  helper checks it again with the app in front; a change, another app's window on top, or a point outside the
  window does nothing.
- **Typing as keys** exists now, for places with no field to fill. It shows the text on the card, refuses
  password fields, and asks every time when the text has a newline.
- **Rule 7 is still partly there**: no pause when you touch the mouse while an agent acts.

Checked: the arguments, the card's words, the ask-every-time rules and the helper's refusals with the helper
mocked (`test/systemPointer.test.ts`); on CI's Mac, against a real TextEdit window (`native/ui-check.sh`): the
window's frame against a real screenshot of it, what is under its centre, a click (typed text then adds to the
text instead of replacing the selection), typed text read back, scroll, double click, drag, right click, a changed
target and points outside the window. **Not checked**: any of it by a person on a
real Mac; a Retina display (CI's is not); apps that draw their own interface (a video editor, a canvas, a game),
which is what it is for; scroll direction with natural scrolling; typing into Electron and Java apps.

Fixed in the Mac helper at the same time (phases 1 and 2):

- A read stops after about 12 seconds with what it has, marked as cut, instead of running past the host's
  20-second limit on a slow app. Not checked on CI: it needs an app that answers slowly.
- An unnamed container cut at the depth limit, or with more than 80 children, is shown with "more inside"
  instead of being left out without a word. Checked on TextEdit with a depth of 1.
- Only the menu bar's closed menus are skipped; an open menu inside the window is read. Checked: the menu bar
  still lists only its menus, and reading from one shows its items. An open menu in a window is not on CI.
- The helper refuses malformed ids itself ("0..1") and anything at or below a password field. The ids are
  checked on CI; the password path is not (TextEdit has no password field).
- `describe` names the window an id was read in, and `act` refuses the id when another window is in front
  ("gone"). Checked on CI with a wrong and a right window.

## What is built: phase 4, Windows (2026-12-15)

`system_ui_point` and `system_ui_type` on Windows, with the same arguments, words, risks and refusals as on the Mac.
No helper to build: five more fixed PowerShell templates (`PS.uiWindow`, `uiPoint`, `uiPointer`, `uiFocused`,
`uiType`) run methods added to the same `FlUi` class, behind the stdin loader, with the agent's data only in `$d`.

How it differs from the Mac:

- **The window is the screenshot's**: the process's main window, as `PS.screenshot` takes it, its whole
  `GetWindowRect` (invisible borders included). Both run per-monitor DPI aware (`SetThreadDpiAwarenessContext`,
  else `SetProcessDPIAware`), so the screenshot, the frame, the hit test, the cursor and `SendInput` count the same
  physical pixels. Scale is always 1.
- **What is under a point** is UI Automation's `FromPoint`, walked up to a control a person points at; when
  another window covers it, the app's own tree is searched instead, as the Mac asks the app.
- **Never through to another app**: the top-level window at the point (`WindowFromPoint`, its root) must be the
  app's, and so must the foreground window just before the mouse moves; typing checks the foreground every 20
  characters and stops if it is lost.
- **Scrolling is in wheel notches**, not lines.
- **The focus** is the app's only while it is in front (Windows has one focus): before that the card says
  "where the keyboard focus is", and the password check happens once it is in front.

Checked: the templates, the data and the words with PowerShell mocked (`test/systemPointer.test.ts`); on CI's
Windows runner, on a WinForms form the test opens: the frame against a real screenshot's size, a point naming the
text box, the button, an unnamed pad and the password box, a click that counts, a stale expectation refused, a click
into the text box then typed text read back, a double click, a drag the form measures, wheel scrolls that move a
list both ways, a right click, typing refused once the password box has the focus, and points outside refused.
**Not checked**: a monitor scaled above 100% (CI's is not), more than one monitor, apps that draw their own
interface, elevated apps (Windows keeps a lesser program from sending them input), and any of it by a person.

## Skydive parity (2026-12-15)

The owner wants every Skydive feature. Where each stands; "checked" means on CI's real Mac or Windows desktop
(`test/appControlTasks.test.ts`, recorded), never by a person.

| Feature | Skydive | FriedLiver | Status |
|---|---|---|---|
| Any app | Any app, by watching the screen | Any app with an Accessibility / UI Automation tree (outline, ids); the pointer and typing for the rest | Built; checked in TextEdit, Calculator, Notepad, Character Map |
| Mac | Yes (only) | Yes | Built, checked |
| Windows | No | Yes (UI Automation from PowerShell) | Built, checked |
| Speed | Live video, 17–26× its earlier computer use | Actions by name, no screenshot round trip; a window that settles is read at once (not after a fixed wait); only what changed comes back; `system_ui_plan` runs many steps on one approval | Built; benchmark in the CI artifacts |
| Voice | Spoken to | Another engineer is building it | Not here |
| Start while speaking | Yes | Waits for voice | Not here |
| Overlay pointer | Shows where it acts | The FriedLiver pointer (`src/host/pointerOverlay.ts`; `native/friedliver-pointer.swift` on the Mac, a fixed PowerShell/WinForms script on Windows): its own cursor (an accent-blue arrow with a white outline and soft shadow, sharp at any scale) glides to the control's middle, a field's left edge for typing, or the exact point, travels a drag's path and ripples briefly on a click; no box or fill over the control (owner, 2026-12-15: "the mouse pointer is enough"); a label beside it, never over the target (`Click · button "Save"`, role and name only, never typed text or password fields); shown a moment before each action (plan steps too) and faded after. Click-through, never focused, not in the Dock or Alt-Tab, never in `system_screenshot_window` PNGs; a failure never stops the action | Built; checked on both runners (`test/systemOverlay.test.ts`): cursor pixels at the tip on a full-screen screenshot and none around the control's edges, none in the window screenshot, the front app unchanged, a click through it reaches the app, Windows `WindowFromPoint` on the cursor is the app; screenshots in `app-control-pointer-macos` / `-windows` |
| Annotations | Marks what it looks at | `system_ui_annotate` (off until turned on): circle a control or point, arrow, highlight, a note of 140 characters, clear; stays until clear, the next action or 20 s; never clicks or types, so never asked; refuses FriedLiver's own windows and password fields | Built; checked: a note in a chosen colour on both runners, none over another app's window in the background |
| Teach mode ("show me, don't do it") | Shows where to click | "Show me how" (`friedliver.system.showMeHow`, a command flips it), or the person asks: the agent reads, then `system_ui_annotate` with `step` and `wait`; the cursor glides to the control, a circle and a numbered note ("1. Click Layers"), and it goes on once the person changes the window. The host refuses act, keys, point, type and plan in teach mode ("Teach mode: show, don't do") | Built; checked on both runners: the refusal, the cursor and circle at the control, and the step noticed when the person types into TextEdit / clicks Character Map's Select; screenshots `teach-step*.png` |
| Answers on screen | Speaks and shows answers | `system_ui_say`: a reply card by the corner pill (280 characters, bold, code, line breaks), moved rather than cover the control just pointed at, gone on a click or after 12 s, never takes the focus | Built; checked on both runners: card pixels, off the control, a click puts it away and the front app stays; screenshots `say-*.png` |
| Cursor speed, colours | Settings for its pointer | `friedliver.system.showPointer` (on), `pointerSpeed` slow / normal / fast (about 0.9 / 0.35 / 0.08 s before acting), `pointerColor` (label text white or black, whichever reads at 4.5:1) | Built (mocked tests) |
| Working while you work | No: it uses the screen, your mouse takes over | **Yes, by default**: acts in the background without the screen; steps that need the screen wait for you to be idle and put your app, focus and pointer back | Built; checked: Calculator in the background behind Notepad, TextEdit saved behind Calculator, front app, pointer and clipboard unchanged |
| Take over by mouse | Your mouse takes over | In "pause when I use it": your mouse or keys pause the run at once | Built; checked: a key or mouse move from another program stops typing part way on both runners |
| Esc-Esc / stop button / shortcut | Yes | Esc twice (pause mode), the Stop command and shortcut, the overlay's "■ Stop" pill (its only clickable part, never activating; in the background a corner pill "FriedLiver · working in Mail ■ Stop", "Esc Esc" only in pause mode), which calls `SystemControl.stop` | Built; checked: a real click on the pill says stop without taking the focus, on both runners |
| Review pause before send / delete | Pauses before sending or deleting | Careful asks before both; Do it asks before deleting, and counts down 3 s on the card before a send (Cancel refuses) | Built (mocked tests) |
| Safety checks | Pauses at risky steps | Money, caution (deletes, overwrites, closes, replace questions in dialogs), secrets, password fields: asked every time in every mode; per-app approval in careful | Built, checked |
| Privacy | Screen video to OpenAI | No screen video; window screenshots only when the agent asks, deleted after 10 minutes; typed and filled text logged as its length | Built |

Speed, before and after (wall clock per task on CI, from the benchmark artifact): see the table in this
section's commit and the report of the run that added it; the fixed 400 ms wait after each action is gone, and
`system_ui_plan` is new (the tasks still take one step a call, so the comparison is like for like).
