// friedliver-ui: reads and uses the controls in another app's front window through the macOS
// Accessibility API, for the system_ui_* tools (src/host/system.ts; docs/APP-CONTROL-PLAN.md).
//
//   friedliver-ui read <pid> <from id | -> <menus 0|1> <depth> <max nodes>
//   friedliver-ui describe <pid> <id>            (with its "frame" on screen, for the FriedLiver pointer)
//   friedliver-ui act <pid> <id> press|select|focus [window]
//   friedliver-ui act <pid> <id> set [window]  (the new text on standard input)
//       window: the token describe returned; if window "0" is another window now, the answer is "gone"
//   FL_UI_WINDOW (environment): the number of the window to work in (read reports it as "window"); without it, the
//       app's front window. A window that is gone answers "window-gone" and nothing is done in another one.
//   friedliver-ui keys <pid> <mods, comma separated | -> <key>
//
// Screen and pointer (system_ui_point, system_ui_type), for what an app draws itself. A point is in pixels of
// a screenshot of the app's front window (screencapture -o -l<id>, the first of its on-screen windows),
// from its top-left corner; the helper divides by the display's scale (2 on Retina) to get screen points.
//
//   friedliver-ui window <pid>                       the front window: id, x, y, width, height (points), scale
//   friedliver-ui point <pid> <x> <y>                what is under that pixel, named as describe names it
//   friedliver-ui pointer <pid> <action> <x> <y> <a> <b>
//       click|double_click|right_click|move (a b unused), drag (a b: where to), scroll (a b: dx dy lines,
//       positive right and down). Standard input: {"window", "role", "name"} as point reported them; if
//       the window or what is under the point differs after the app comes to the front, nothing happens.
//       path (a b unused): a drawn stroke, mouse down at the first point of standard input's "path"
//       ([[x, y], …], pixels like x and y), dragged through each, up at the last; every point must be inside the
//       window with this app on top there.
//   friedliver-ui arrange <pid> tile_left|tile_right|tile_top_left|tile_top_right|tile_bottom_left|tile_bottom_right|full_screen|maximize|restore|minimize|frame
//       system_window: the app's main window on its screen's visible frame (no menu bar or Dock), through
//       AXPosition, AXSize, AXFullScreen and AXMinimized only; "frame" moves nothing. Answers the window's frame
//       and the visible frame in screen points (top-left origin), with fullScreen and minimized.
//   friedliver-ui launch <1> <app's name> <path of its .app>
//       Opens an app where the person can see it, in one go: one that runs comes to the front; another is found with
//       Spotlight (⌘Space, its name, Return once it is listed first by exactly that name). Where that does not work it is
//       opened directly, and "why" says what did not. Answers when its window is up ("how", "pid", "title", "ms" a stage).
//       One that does not run and has an icon in the Dock is opened by pressing that icon ("how" "dock").
//   friedliver-ui aim <pid> minimize|full_screen|address <path of its .app, or ->
//   friedliver-ui aim <1> dock <path of its .app>
//       Presses nothing: where a person's cursor would go for it, for the FriedLiver pointer ("frame", and "what" it is:
//       "button", "address" or "dock"). No frame where it does not show: covered, hidden, or not there.
//   friedliver-ui visit <browser's pid>              opens the address on standard input in a new tab, typed into the
//       address field, and answers once the page shows ("title"); "error" "address" when the field did not take it
//   friedliver-ui focused <pid>                      what has the keyboard focus in that app
//   friedliver-ui type <pid>                         types the text on standard input there ("\n" is Return)
//   friedliver-ui watch <pid> [<own pid>…]           until standard input closes: one line for each moment the
//       person uses the mouse or keyboard ("input"; "move" for the pointer moving; "esc" for the Escape key; "own" or
//       "ownesc" for input into the windows of the own pids, FriedLiver's); the events this helper posts carry a mark
//       (FL_MARK in their user data) and are not counted. <pid> is FriedLiver's own (unused).
//
// One line of JSON on standard output, always; exit 0 unless the arguments are wrong. A control's id is
// its path from the root, child by child: "0" is the front window, "1" the menu bar, "0.3.1" the second
// child of the fourth child of the window. Password fields are never described, read or filled.
// It decides nothing: FriedLiver asks the user before it runs this, and names what it will press.

import AppKit
import ApplicationServices
import Carbon.HIToolbox

/// Set when FriedLiver works in the background (FL_UI_RESTORE): puts the person's app, focus and pointer back
/// before the answer, however the command ends.
var putBack: (() -> Void)? = nil

func finish(_ object: [String: Any]) -> Never {
    if let put = putBack {
        putBack = nil
        put()
    }
    let data = (try? JSONSerialization.data(withJSONObject: object, options: [])) ?? Data("{}".utf8)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data("\n".utf8))
    exit(0)
}

func usage() -> Never {
    FileHandle.standardError.write(Data("usage: friedliver-ui read|describe|act|keys <pid> …\n".utf8))
    exit(2)
}

func attribute<T>(_ element: AXUIElement, _ name: String) -> T? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success, let found = value else { return nil }
    return found as? T
}

func children(_ element: AXUIElement) -> [AXUIElement] {
    attribute(element, kAXChildrenAttribute as String) ?? []
}

func text(_ value: Any?, max: Int) -> String? {
    guard let string = value as? String else { return nil }
    let one = string.split(whereSeparator: { $0.isNewline }).joined(separator: " ").trimmingCharacters(in: .whitespaces)
    if one.isEmpty { return nil }
    return one.count > max ? String(one.prefix(max - 1)) + "…" : one
}

/// A control's whole text, its line breaks kept (one control read on its own, FL_UI_VALUE_MAX): cut at `max`.
func lines(_ value: Any?, max: Int) -> String? {
    guard let string = value as? String else { return nil }
    let kept = string.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    if kept.isEmpty { return nil }
    return kept.count > max ? String(kept.prefix(max - 1)) + "…" : kept
}

func isSecure(_ element: AXUIElement) -> Bool {
    let role: String = attribute(element, kAXRoleAttribute as String) ?? ""
    let subrole: String = attribute(element, kAXSubroleAttribute as String) ?? ""
    return role == "AXSecureTextField" || subrole == "AXSecureTextField"
}

/// What a read asks of each element. Asked in one message to the app (AXUIElementCopyMultipleAttributeValues), not
/// one message an attribute: a web page has thousands of elements, and each message is a round trip to the app.
let factNames: [String] = [kAXRoleAttribute as String, kAXSubroleAttribute as String, kAXTitleAttribute as String, kAXDescriptionAttribute as String,
                           kAXTitleUIElementAttribute as String, kAXValueAttribute as String, kAXPlaceholderValueAttribute as String,
                           kAXEnabledAttribute as String, kAXFocusedAttribute as String, kAXChildrenAttribute as String]
let factList = factNames as CFArray

/// One element's attributes, as `attribute` would give each (nil where the app has none).
struct Facts {
    var role = ""
    var subrole = ""
    var title: Any? = nil
    var description: Any? = nil
    var label: AXUIElement? = nil
    var value: Any? = nil
    var placeholder: Any? = nil
    var enabled: Bool? = nil
    var focused: Bool? = nil
    var kids: [AXUIElement] = []
    /// A password field: never described, read or filled.
    var secure: Bool { role == "AXSecureTextField" || subrole == "AXSecureTextField" }
}

func facts(_ element: AXUIElement) -> Facts {
    var answer: CFArray?
    let result = AXUIElementCopyMultipleAttributeValues(element, factList, AXCopyMultipleAttributeOptions(rawValue: 0), &answer)
    // The app did not answer in time, or the element is gone: as asking each attribute would have found, nothing.
    if result == .cannotComplete || result == .invalidUIElement { return Facts() }
    guard result == .success, let list = answer as? [AnyObject], list.count == factNames.count else {
        // An app that does not take the question in one message: asked one attribute at a time, as before.
        var f = Facts()
        f.role = attribute(element, kAXRoleAttribute as String) ?? ""
        f.subrole = attribute(element, kAXSubroleAttribute as String) ?? ""
        f.title = attribute(element, kAXTitleAttribute as String) as String?
        f.description = attribute(element, kAXDescriptionAttribute as String) as String?
        f.label = attribute(element, kAXTitleUIElementAttribute as String)
        f.value = attribute(element, kAXValueAttribute as String) as AnyObject?
        f.placeholder = attribute(element, kAXPlaceholderValueAttribute as String) as String?
        f.enabled = attribute(element, kAXEnabledAttribute as String)
        f.focused = attribute(element, kAXFocusedAttribute as String)
        f.kids = children(element)
        return f
    }
    // Where the app has no such attribute the answer holds an error value (or null) in its place.
    func at(_ index: Int) -> AnyObject? {
        let found = list[index]
        if found is NSNull { return nil }
        if CFGetTypeID(found) == AXValueGetTypeID() && AXValueGetType(unsafeBitCast(found, to: AXValue.self)) == .axError { return nil }
        return found
    }
    var f = Facts()
    f.role = at(0) as? String ?? ""
    f.subrole = at(1) as? String ?? ""
    f.title = at(2)
    f.description = at(3)
    if let label = at(4), CFGetTypeID(label) == AXUIElementGetTypeID() { f.label = unsafeBitCast(label, to: AXUIElement.self) }
    f.value = at(5)
    f.placeholder = at(6)
    f.enabled = at(7) as? Bool
    f.focused = at(8) as? Bool
    f.kids = at(9) as? [AXUIElement] ?? []
    return f
}

let roleWords: [String: String] = [
    "AXButton": "button", "AXTextField": "text field", "AXTextArea": "text area", "AXStaticText": "text",
    "AXCheckBox": "checkbox", "AXRadioButton": "radio button", "AXPopUpButton": "popup", "AXMenuButton": "menu button",
    "AXMenuItem": "menu item", "AXMenuBarItem": "menu", "AXMenu": "menu", "AXMenuBar": "menu bar", "AXLink": "link",
    "AXSlider": "slider", "AXTabGroup": "tabs", "AXRow": "row", "AXCell": "cell", "AXComboBox": "combo box",
    "AXImage": "image", "AXHeading": "heading", "AXGroup": "group", "AXToolbar": "toolbar", "AXList": "list",
    "AXOutline": "outline", "AXTable": "table", "AXScrollArea": "scroll area", "AXWebArea": "web page",
    "AXWindow": "window", "AXSheet": "sheet", "AXDisclosureTriangle": "disclosure", "AXIncrementor": "stepper",
    "AXColorWell": "colour well", "AXSplitGroup": "split view", "AXTab": "tab", "AXSwitch": "switch", "AXToggle": "switch",
    // The Dock's own items (apps, folders, the Trash), read from the Dock process (docs/ACTION-COVERAGE.md).
    "AXDockItem": "dock item",
]

func roleWord(_ element: AXUIElement) -> String {
    roleWord(element, role: attribute(element, kAXRoleAttribute as String) ?? "", subrole: attribute(element, kAXSubroleAttribute as String) ?? "")
}

/// Safari's date and time boxes, and Chrome's.
let dateRoles: Set<String> = ["AXDateTimeArea", "AXDateField", "AXTimeField"]
/// A page's date or time box is filled whole (fillDate); an app's own is not known to take that, and keeps its name.
func roleWord(_ element: AXUIElement, role: String, subrole: String) -> String {
    dateRoles.contains(role) && inWebPage(element) ? "date editor" : roleWord(role: role, subrole: subrole)
}

func roleWord(role: String, subrole: String) -> String {
    if subrole == "AXSearchField" { return "search field" }
    if subrole == "AXSwitch" || subrole == "AXToggle" { return "switch" }
    // A menu bar extra (Wi-Fi, the clock, a third-party icon): ControlCenter's and SystemUIServer's.
    if subrole == "AXMenuExtra" { return "menu extra" }
    // An alert or a dialog window: what it asks decides what pressing its buttons risks (dialogQuestion).
    if role == "AXWindow" && (subrole == "AXDialog" || subrole == "AXSystemDialog") { return "dialog" }
    // A web page's dialog or modal (role="dialog" / "alertdialog").
    if subrole == "AXApplicationDialog" || subrole == "AXApplicationAlertDialog" { return "dialog" }
    if let word = roleWords[role] { return word }
    return role.hasPrefix("AX") ? String(role.dropFirst(2)).lowercased() : (role.isEmpty ? "control" : role.lowercased())
}

/// What a person would call it: its title, else its description, else the label that names it.
func nameOf(_ element: AXUIElement, role: String) -> String {
    nameOf(facts(element), role: role)
}

func nameOf(_ f: Facts, role: String) -> String {
    // Read whole for an approval (FL_UI_VALUE_MAX): a change past the cut would not be seen.
    // What a text says is its name: a mail cut at 160 was looked at again, and then photographed.
    let most = valueMax > valueShort ? 2000 : role == "text" ? 1000 : 160
    if let title = text(f.title, max: most) { return title }
    if let description = text(f.description, max: most) { return description }
    if let label = f.label, let value = text(attribute(label, kAXValueAttribute as String) as String?, max: most) { return value }
    if role == "text" || role == "heading" || role == "link", let value = text(f.value, max: most) { return value }
    if let placeholder = text(f.placeholder, max: most) { return placeholder }
    // A window's own buttons have no title: their kind says what they are.
    switch f.subrole {
    case "AXCloseButton": return "Close window"
    case "AXMinimizeButton": return "Minimize window"
    case "AXZoomButton", "AXFullScreenButton": return "Zoom window"
    default: return ""
    }
}

func valueOf(_ f: Facts, role: String) -> String? {
    switch role {
    case "text", "heading", "link", "button", "menu item", "menu", "image", "group", "window": return nil
    case "checkbox", "switch", "radio button":
        if let number = f.value as? NSNumber { return number.intValue != 0 ? "on" : "off" }
        return nil
    default:
        if valueMax > valueShort, let string = lines(f.value, max: valueMax) { return string }
        if let string = text(f.value, max: valueShort) { return string }
        if let number = f.value as? NSNumber { return number.stringValue }
        return nil
    }
}

/// Roles worth a line of their own even without a name; a group or a scroll area is only shown when named.
let shownUnnamed: Set<String> = ["button", "text field", "text area", "search field", "checkbox", "switch", "radio button", "popup", "menu button", "slider", "combo box", "tab", "tabs", "stepper", "web page", "row", "table", "list", "outline", "toolbar", "sheet", "dialog", "window", "menu bar", "dock item", "menu extra"]

/// What the sheet, alert or dialog holding this control says ("“a.txt” already exists. Do you want to replace
/// it?"), from its static text; "" when the control is in an ordinary window. The host weighs it with the button.
func dialogQuestion(_ element: AXUIElement) -> String {
    var up: AXUIElement? = element
    var holder: AXUIElement?
    for _ in 0..<40 {
        guard let current = up else { break }
        let role: String = attribute(current, kAXRoleAttribute as String) ?? ""
        let word = roleWord(current)
        if word == "sheet" || word == "dialog" { holder = current; break }
        if role == "AXWindow" || role == "AXApplication" { break }
        up = attribute(current, kAXParentAttribute as String)
    }
    guard let dialog = holder else { return "" }
    var said: [String] = []
    var queue = [dialog]
    var seen = 0
    while !queue.isEmpty && seen < 200 && said.count < 20 {
        let next = facts(queue.removeFirst())
        seen += 1
        if next.role == "AXStaticText", let words = text(next.value, max: 300) { said.append(words) }
        if !next.secure { queue.append(contentsOf: next.kids) }
    }
    let all = said.joined(separator: " ")
    return all.count > 400 ? String(all.prefix(399)) + "…" : all
}

/// What Return presses in the sheet or dialog holding this control: the focused button, else its default button
/// (a Save panel's "Save"); "" outside a dialog or when it cannot be told.
func dialogDefault(_ element: AXUIElement) -> String {
    if (attribute(element, kAXRoleAttribute as String) as String?) == (kAXButtonRole as String) { return nameOf(element, role: "button") }
    var up: AXUIElement? = element
    for _ in 0..<40 {
        guard let current = up else { break }
        let role: String = attribute(current, kAXRoleAttribute as String) ?? ""
        let word = roleWord(current)
        if word == "sheet" || word == "dialog" {
            guard let button: AXUIElement = attribute(current, kAXDefaultButtonAttribute as String) else { return "" }
            return nameOf(button, role: "button")
        }
        if role == "AXWindow" || role == "AXApplication" { break }
        up = attribute(current, kAXParentAttribute as String)
    }
    return ""
}

/// A window's number in the window server (CGWindowID): what system_ui_read reports and FL_UI_WINDOW names.
@_silgen_name("_AXUIElementGetWindow") @discardableResult
func axWindowNumber(_ element: AXUIElement, _ id: inout CGWindowID) -> AXError

func windowNumber(_ element: AXUIElement) -> Int? {
    var number: CGWindowID = 0
    return axWindowNumber(element, &number) == .success && number != 0 ? Int(number) : nil
}

/// The window FriedLiver works in (FL_UI_WINDOW: the one system_open opened or system_ui_read read), or nil for the
/// app's front window. When it is set and that window is gone, nothing is done in another window instead.
let pinnedNumber: Int? = ProcessInfo.processInfo.environment["FL_UI_WINDOW"].flatMap { Int($0) }.flatMap { $0 > 0 ? $0 : nil }
var pinnedWindow: AXUIElement? = nil
/// The app's windows FriedLiver has seen (FL_UI_KNOWN, their numbers): one not among them is new (Duplicate, New),
/// and when it is the app's focused window it is followed instead of the pinned one. Nil: none followed.
let knownWindows: Set<Int>? = ProcessInfo.processInfo.environment["FL_UI_KNOWN"].map { Set($0.split(separator: ",").compactMap { Int($0) }) }
/// A value is cut at valueShort and put on one line, unless FriedLiver asks for one control's whole text
/// (FL_UI_VALUE_MAX, set when it reads inside a control): then up to that much, its line breaks kept.
let valueShort = 300
let valueLongest = 20_000
let valueMax: Int = ProcessInfo.processInfo.environment["FL_UI_VALUE_MAX"].flatMap { Int($0) }.map { min(valueLongest, max(valueShort, $0)) } ?? valueShort
var followedNumber: Int? = nil
/// The window worked in now: the pinned one, or a new one taken in its place when the pinned one went away.
var pinnedNow: Int? = pinnedNumber
/// What this request did to the app before it typed: raising a window or bringing the app forward can end what the
/// person or the agent had open in it (a name being edited in Finder, an apps panel). Said with a refusal to type.
var movedFirst = ""

let dialogSubroles: Set<String> = ["AXDialog", "AXSystemDialog"]

/// A web page's open dialogs (role dialog or alertdialog) in a window, with their ids, up to three: a search through
/// the tree that asks only each element's subrole and children, bounded in elements and time.
func webDialogs(_ window: AXUIElement) -> [(AXUIElement, String)] {
    var found: [(AXUIElement, String)] = []
    var visited = 0
    let until = Date().addingTimeInterval(2.5)
    var stack: [(AXUIElement, String)] = [(window, "0")]
    while found.count < 3, visited < 4000, Date() < until, let top = stack.popLast() {
        let (element, id) = top
        visited += 1
        let sub: String = attribute(element, kAXSubroleAttribute as String) ?? ""
        if id != "0" && (sub == "AXApplicationDialog" || sub == "AXApplicationAlertDialog") {
            found.append((element, id))
            continue
        }
        if id.split(separator: ".").count >= 24 { continue }
        let kids = children(element)
        for (index, kid) in kids.enumerated().reversed() where index < 1000 { stack.append((kid, "\(id).\(index)")) }
    }
    return found
}

func roots(_ app: AXUIElement) -> [AXUIElement?] {
    if let pinned = pinnedWindow {
        // Its dialog in front (a window of the app's own that asks something): that dialog; else the pinned window.
        var window = pinned
        followedNumber = nil
        if let focused: AXUIElement = attribute(app, kAXFocusedWindowAttribute as String), !CFEqual(focused, pinned) {
            let sub: String = attribute(focused, kAXSubroleAttribute as String) ?? ""
            if dialogSubroles.contains(sub) {
                window = focused
            } else if let known = knownWindows, let number = windowNumber(focused), !known.contains(number) {
                window = focused
                followedNumber = number
            }
        }
        let menuBar: AXUIElement? = attribute(app, kAXMenuBarAttribute as String)
        return [window, menuBar]
    }
    var window: AXUIElement? = attribute(app, kAXFocusedWindowAttribute as String)
    if window == nil { window = attribute(app, kAXMainWindowAttribute as String) }
    if window == nil { window = (attribute(app, kAXWindowsAttribute as String) as [AXUIElement]?)?.first }
    // The shell's processes have no window: the menu bar extras (ControlCenter, SystemUIServer) or their first child
    // (the Dock's list of items) stand in for it.
    if window == nil { window = attribute(app, "AXExtrasMenuBar") }
    if window == nil {
        let barRole = "AXMenuBar"
        window = children(app).first { (attribute($0, kAXRoleAttribute as String) as String?) != barRole }
    }
    let menuBar: AXUIElement? = attribute(app, kAXMenuBarAttribute as String)
    return [window, menuBar]
}

/// An id's parts, or nil unless it is 1 to 24 dot-separated numbers of 1 to 3 digits ("0..1", "0.", "+1" are not ids).
func idParts(_ id: String) -> [Int]? {
    let pieces = id.split(separator: ".", omittingEmptySubsequences: false)
    guard !pieces.isEmpty, pieces.count <= 24 else { return nil }
    var parts: [Int] = []
    for piece in pieces {
        guard !piece.isEmpty, piece.count <= 3, piece.allSatisfy({ $0 >= "0" && $0 <= "9" }), let number = Int(piece) else { return nil }
        parts.append(number)
    }
    return parts
}

/// The control an id names, or nil when the window has changed under it (or the id is not one). `secure`:
/// it is a password field or inside one, which is never described, read or filled.
func resolve(_ app: AXUIElement, _ id: String) -> (element: AXUIElement, secure: Bool)? {
    guard let parts = idParts(id), let first = parts.first, first < 2, var element = roots(app)[first] else { return nil }
    var secure = isSecure(element)
    for index in parts.dropFirst() {
        let kids = children(element)
        guard index < kids.count else { return nil }
        element = kids[index]
        if isSecure(element) { secure = true }
    }
    return (element, secure)
}

/// Whether the window that holds `element` (a menu item's: the app's front window) shows unsaved changes, as the app
/// tells Accessibility: AXEdited on the window or on its close button (the dot in it). nil when the app does not say;
/// then the window's title, and the attributes it has (names only), go to the host, which treats it as unknown.
func editedState(_ app: AXUIElement, _ element: AXUIElement) -> [String: Any] {
    var up: AXUIElement? = element
    var window: AXUIElement?
    for _ in 0..<60 {
        guard let current = up else { break }
        let role: String = attribute(current, kAXRoleAttribute as String) ?? ""
        if role == "AXWindow" { window = current; break }
        if role == "AXApplication" { break }
        up = attribute(current, kAXParentAttribute as String)
    }
    guard let win = window ?? roots(app)[0] else { return [:] }
    var out: [String: Any] = ["windowTitle": text(attribute(win, kAXTitleAttribute as String) as String?, max: 200) ?? ""]
    if let edited: NSNumber = attribute(win, "AXEdited") {
        out["edited"] = edited.boolValue
        out["editedFrom"] = "window"
    } else if let close: AXUIElement = attribute(win, kAXCloseButtonAttribute as String), let edited: NSNumber = attribute(close, "AXEdited") {
        out["edited"] = edited.boolValue
        out["editedFrom"] = "close button"
    } else {
        var names: CFArray?
        if AXUIElementCopyAttributeNames(win, &names) == .success, let list = names as? [String] { out["windowAttributes"] = Array(list.prefix(60)) }
    }
    return out
}

/// Which window "0" is, as a short token: describe hands it out and act checks it, so an id read in one window
/// is never used in another (a dialog that took the focus in between). Its title and size, hashed (FNV-1a).
func windowIdentity(_ app: AXUIElement) -> String {
    guard let window = roots(app)[0] else { return "none" }
    let subrole: String = attribute(window, kAXSubroleAttribute as String) ?? ""
    let title: String = attribute(window, kAXTitleAttribute as String) ?? ""
    var size = CGSize.zero
    if let value: AXValue = attribute(window, kAXSizeAttribute as String) { AXValueGetValue(value, .cgSize, &size) }
    var hash: UInt64 = 0xcbf29ce484222325
    for byte in "\(subrole)|\(Int(size.width))x\(Int(size.height))|\(title)".utf8 {
        hash ^= UInt64(byte)
        hash = hash &* 0x100000001b3
    }
    return String(format: "%016llx", hash)
}

/// An element's frame on screen (points from the top-left of the main display), or nil when the app does not say.
func rectOf(_ element: AXUIElement) -> CGRect? {
    guard let position: AXValue = attribute(element, kAXPositionAttribute as String), let extent: AXValue = attribute(element, kAXSizeAttribute as String) else { return nil }
    var origin = CGPoint.zero
    var size = CGSize.zero
    guard AXValueGetValue(position, .cgPoint, &origin), AXValueGetValue(extent, .cgSize, &size), size.width > 0, size.height > 0 else { return nil }
    return CGRect(origin: origin, size: size)
}

/// Where a control is on screen, for the FriedLiver pointer (friedliver-pointer points its cursor there): ["frame": [x,
/// y, width, height]] in points from the top-left of the main display, or nothing when the app does not say. Only the
/// part that shows: a text view's frame is its whole document, so it is clipped to each scroll area and the window
/// around it, and a control scrolled out of sight has no frame.
func framed(_ element: AXUIElement) -> [String: Any] {
    guard var rect = rectOf(element) else { return [:] }
    var up: AXUIElement? = attribute(element, kAXParentAttribute as String)
    for _ in 0..<40 {
        guard let parent = up else { break }
        let role: String = attribute(parent, kAXRoleAttribute as String) ?? ""
        if role == kAXScrollAreaRole as String || role == kAXWindowRole as String || role == "AXSheet", let clip = rectOf(parent) {
            rect = rect.intersection(clip)
            if rect.isNull || rect.width < 1 || rect.height < 1 { return [:] }
        }
        if role == kAXWindowRole as String { break }
        up = attribute(parent, kAXParentAttribute as String)
    }
    return ["frame": [Double(rect.minX), Double(rect.minY), Double(rect.width), Double(rect.height)]]
}

// ---- Screen and pointer ----

/// The window a screenshot shows: its CGWindowID, its frame in screen points (top-left origin, as CGEvent
/// uses) and how many screenshot pixels make one point.
struct FrontWindow {
    let id: Int
    let frame: CGRect
    let scale: CGFloat
    var pixelWidth: Int { Int((frame.width * scale).rounded()) }
    var pixelHeight: Int { Int((frame.height * scale).rounded()) }
}

func onScreenWindows() -> [[String: Any]] {
    (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
}

func boundsOf(_ info: [String: Any]) -> CGRect? {
    guard let bounds = info[kCGWindowBounds as String] as? NSDictionary else { return nil }
    return CGRect(dictionaryRepresentation: bounds as CFDictionary)
}

func visible(_ info: [String: Any]) -> Bool {
    if let alpha = info[kCGWindowAlpha as String] as? Double, alpha <= 0 { return false }
    return true
}

/// Screenshot pixels per point where that point is: 2 on a Retina display (also in its scaled modes), else 1.
func scaleAt(_ point: CGPoint) -> CGFloat {
    var display: CGDirectDisplayID = 0
    var count: UInt32 = 0
    if CGGetDisplaysWithPoint(point, 1, &display, &count) != .success || count == 0 { display = CGMainDisplayID() }
    guard let mode = CGDisplayCopyDisplayMode(display), mode.width > 0, mode.pixelWidth > 0 else { return 1 }
    return CGFloat(mode.pixelWidth) / CGFloat(mode.width)
}

/// The app's frontmost window on screen (the list is front to back): the one system_apps lists first for it.
func frontWindow(_ pid: pid_t) -> FrontWindow? {
    for info in onScreenWindows() {
        guard (info[kCGWindowOwnerPID as String] as? Int) == Int(pid), (info[kCGWindowLayer as String] as? Int) == 0, visible(info),
              let id = info[kCGWindowNumber as String] as? Int, let frame = boundsOf(info), frame.width >= 2, frame.height >= 2 else { continue }
        // The pinned window only: never another window of the app.
        if let pin = pinnedNow, id != pin { continue }
        return FrontWindow(id: id, frame: frame, scale: scaleAt(CGPoint(x: frame.midX, y: frame.midY)))
    }
    return nil
}

/// A screenshot pixel as a point on the screen, or nil when it is outside the window.
func screenPoint(_ window: FrontWindow, _ x: Int, _ y: Int) -> CGPoint? {
    guard x >= 0, y >= 0, x < window.pixelWidth, y < window.pixelHeight else { return nil }
    return CGPoint(x: window.frame.minX + CGFloat(x) / window.scale, y: window.frame.minY + CGFloat(y) / window.scale)
}

/// Controls a person points at; the words or picture inside one are that control.
let pointable: Set<String> = ["button", "link", "checkbox", "radio button", "popup", "menu button", "menu item", "menu", "tab", "row", "cell", "switch", "disclosure", "combo box", "text field", "search field", "text area", "slider", "stepper", "colour well", "incrementor"]

struct Under {
    let role: String
    let name: String
    /// Nothing a person would name: a canvas, a timeline, the window's own background.
    let area: Bool
    let secure: Bool
}

/// An item of the app's own menu bar, named at a point where no menu is open. Chrome does that at times (CI 51473352276 and
/// 51512752913: "Create QR Code for this Page" in the middle of a drawing page). Only of the app's own bar, whose open
/// menus are windows of their own: a page's or a window's own menu, or one whose place is not told, keeps its name.
func isClosedMenus(_ app: AXUIElement, _ element: AXUIElement, _ point: CGPoint) -> Bool {
    guard (attribute(element, kAXRoleAttribute as String) as String?) == (kAXMenuItemRole as String),
          let bar: AXUIElement = attribute(app, kAXMenuBarAttribute as String) else { return false }
    var up: AXUIElement? = attribute(element, kAXParentAttribute as String)
    var ofBar = false
    for _ in 0..<12 {
        guard let current = up else { break }
        if (attribute(current, kAXRoleAttribute as String) as String?) == "AXWebArea" { return false }
        if CFEqual(current, bar) { ofBar = true; break }
        up = attribute(current, kAXParentAttribute as String)
    }
    var owner: pid_t = 0
    if !ofBar || AXUIElementGetPid(app, &owner) != .success { return false }
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    // Not known what is on screen: the name stands.
    if list.isEmpty { return false }
    // The app's own windows only: FriedLiver's pointer is on a layer over all menus, as large as the screen (CI 51534175797).
    let menus = Int(CGWindowLevelForKey(.popUpMenuWindow))
    for window in list {
        guard let process = window[kCGWindowOwnerPID as String] as? Int, process == Int(owner) else { continue }
        guard let layer = window[kCGWindowLayer as String] as? Int, layer >= menus, visible(window) else { continue }
        if let place = boundsOf(window), place.contains(point) { return false }
    }
    return true
}

/// What is under a point in that app, as describe names it. Asked of the app itself, so it answers even
/// while another window covers it; the act checks what is really on top.
func under(_ app: AXUIElement, _ point: CGPoint) -> Under {
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(app, Float(point.x), Float(point.y), &hit) == .success, var element = hit else {
        return Under(role: "", name: "", area: true, secure: false)
    }
    // Asked again, since what is really there may then be named; still a closed menu's: nothing is.
    for _ in 0..<3 where isClosedMenus(app, element, point) {
        usleep(80_000)
        hit = nil
        guard AXUIElementCopyElementAtPosition(app, Float(point.x), Float(point.y), &hit) == .success, let next = hit else {
            return Under(role: "", name: "", area: true, secure: false)
        }
        element = next
    }
    if isClosedMenus(app, element, point) { return Under(role: "", name: "", area: true, secure: false) }
    var secure = isSecure(element)
    var role = roleWord(element)
    var up = element
    var steps = 0
    while !pointable.contains(role) && steps < 3 {
        guard let parent: AXUIElement = attribute(up, kAXParentAttribute as String) else { break }
        up = parent
        steps += 1
        if isSecure(parent) { secure = true }
        let parentRole = roleWord(parent)
        if pointable.contains(parentRole) { element = parent; role = parentRole }
    }
    if secure { return Under(role: "text field", name: "", area: false, secure: true) }
    let name = nameOf(element, role: role)
    return Under(role: role, name: name, area: name.isEmpty && !pointable.contains(role), secure: false)
}

func focusedPid() -> pid_t? {
    let system = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(system, 2)
    guard let focused: AXUIElement = attribute(system, kAXFocusedApplicationAttribute as String) else { return nil }
    var owner: pid_t = 0
    return AXUIElementGetPid(focused, &owner) == .success ? owner : nil
}

/// The ordinary windows on screen, front to back, by the window server: always as it is now, whatever an app answers.
func windowsInOrder() -> [(owner: pid_t, number: Int, frame: CGRect)] {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    return list.compactMap { one in
        guard (one[kCGWindowLayer as String] as? Int) == 0, ((one[kCGWindowAlpha as String] as? Double) ?? 1) > 0,
              let owner = one[kCGWindowOwnerPID as String] as? Int, let number = one[kCGWindowNumber as String] as? Int else { return nil }
        return (pid_t(owner), number, boundsOf(one) ?? .null)
    }
}

/// Whether the pinned window is on top of all others, but for the box a name is being written in: Finder draws that as a
/// window of its own, just around the field that has the keyboard (CI 51502631796: 90 by 23, over the file's name).
/// Any other window on top, the app's own or another's, says no.
func pinnedOnTop(_ app: AXUIElement, _ pid: pid_t) -> Bool {
    let field: AXUIElement? = attribute(app, kAXFocusedUIElementAttribute as String)
    let box = field.flatMap { takesText($0) ? rectOf($0) : nil }
    for window in windowsInOrder() {
        if window.owner != pid { return false }
        if window.number == pinnedNow { return true }
        guard let around = box, window.frame.insetBy(dx: -4, dy: -4).contains(around), window.frame.width <= around.width + 24, window.frame.height <= around.height + 24 else { return false }
    }
    return false
}

/// The app is in front. Accessibility says which app has the keyboard; while Finder edits a name it can say none, and then
/// the workspace and the window server must both say it is this one. Another app named by Accessibility is always believed.
func isFront(_ pid: pid_t) -> Bool {
    if let focused = focusedPid() { return focused == pid }
    return NSWorkspace.shared.frontmostApplication?.processIdentifier == pid && windowsInOrder().first?.owner == pid
}

/// The app still has the keyboard. Events sent through the system go to whatever has it, so there Accessibility must name
/// this app itself (a password prompt or Spotlight is on another layer, and may leave it saying none); those posted to the
/// app alone cannot reach another.
func hasKeyboard(_ pid: pid_t, system: Bool) -> Bool { system ? focusedPid() == pid : isFront(pid) }

/// A password prompt may take the next key. macOS turns secure entry on, for the whole session, while a password field has
/// the keyboard, in any app. On since before the typing (`before`), it may be another program's that never turns it off, or
/// a terminal's: keys posted to the app alone still go on then, unless its own password field has the keyboard.
func passwordPrompt(_ pid: pid_t, system: Bool, before: Bool) -> Bool {
    if !IsSecureEventInputEnabled() { return false }
    if system || !before { return true }
    let own: AXUIElement? = attribute(AXUIElementCreateApplication(pid), kAXFocusedUIElementAttribute as String)
    guard let element = own else { return false }
    return isSecure(element)
}

/// Brings the app to the front and waits (at most about 1.5 s) until macOS says it is.
func bringToFront(_ app: AXUIElement, _ pid: pid_t) -> Bool {
    if isFront(pid) { return true }
    movedFirst += " after the app was brought forward"
    NSRunningApplication(processIdentifier: pid)?.activate(options: [])
    AXUIElementSetAttributeValue(app, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
    for _ in 0..<15 {
        usleep(100_000)
        if isFront(pid) { usleep(100_000); return true }
    }
    return false
}

/// Why no app came to the front: the lock screen has it ("locked"), which no retry gets past, else "background".
func notInFront() -> String {
    let session = CGSessionCopyCurrentDictionary() as? [String: Any]
    return session?["CGSSessionScreenIsLocked"] as? Bool == true ? "locked" : "background"
}

/// The menu open from an item of the Dock (the Trash's, an app's), or nil.
func dockMenu(_ dock: AXUIElement) -> AXUIElement? {
    let menu = kAXMenuRole as String
    for list in children(dock) {
        for item in children(list) {
            if let open = children(item).first(where: { (attribute($0, kAXRoleAttribute as String) as String?) == menu }) { return open }
        }
    }
    return nil
}

/// Whose window is really on top at a point: the system-wide hit test, else the window list front to back.
func ownerAt(_ point: CGPoint) -> pid_t? {
    let system = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(system, 2)
    var hit: AXUIElement?
    if AXUIElementCopyElementAtPosition(system, Float(point.x), Float(point.y), &hit) == .success, let element = hit {
        var owner: pid_t = 0
        if AXUIElementGetPid(element, &owner) == .success { return owner }
    }
    for info in onScreenWindows() where visible(info) {
        guard let frame = boundsOf(info), frame.contains(point), let owner = info[kCGWindowOwnerPID as String] as? Int else { continue }
        return pid_t(owner)
    }
    return nil
}

let mouseSource = CGEventSource(stateID: .hidSystemState)
/// On every event this helper posts, so `watch` can tell them from the person's.
let FL_MARK: Int64 = 0x464C5549

/// Whether keys for this app go through the system rather than to its process: only while it has the keyboard focus
/// and its window shows a sheet or a dialog. An Open or Save panel in a sandboxed app (Safari's "Choose Files to
/// Upload", TextEdit's Open) is drawn by another process (the open-and-save panel service), which events posted to the
/// app's own process never reach, so ⌘⇧G and typing a path went nowhere. Everywhere else keys go to the app's process
/// only, never to whatever is in front, as before.
/// A control that takes typed text: a text field or area, a combo or search box, a web page's editable element, or
/// anything whose value can be set or that has a text selection (editors, terminals).
func takesText(_ e: AXUIElement) -> Bool {
    let role: String = attribute(e, kAXRoleAttribute as String) ?? ""
    if ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(role) { return true }
    if (attribute(e, "AXEditableAncestor") as AXUIElement?) != nil { return true }
    if (attribute(e, kAXSelectedTextRangeAttribute as String) as AXValue?) != nil { return true }
    var settable: DarwinBoolean = false
    return AXUIElementIsAttributeSettable(e, kAXValueAttribute as CFString, &settable) == .success && settable.boolValue && role != "AXCheckBox" && role != "AXSlider" && role != "AXRadioButton"
}

/// Inside a web page: its fields say what they hold late (CI: excalidraw read one character short), so nothing is typed
/// again there, and what it holds is waited for longer.
func inWebPage(_ e: AXUIElement) -> Bool {
    var up: AXUIElement? = e
    for _ in 0..<40 {
        guard let current = up else { return false }
        if (attribute(current, kAXRoleAttribute as String) as String?) == "AXWebArea" { return true }
        up = attribute(current, kAXParentAttribute as String)
    }
    return false
}

/// Picks a page's drop-down choice (<select>): its value can not be set, so its menu is opened and the choice pressed.
/// Nil when it holds `value`, else what went wrong, with the menu closed again.
func choose(_ app: AXUIElement, _ popup: AXUIElement, _ value: String) -> String? {
    func holds() -> String? { attribute(popup, kAXValueAttribute as String) ?? attribute(popup, kAXTitleAttribute as String) }
    if holds() == value { return nil }
    guard AXUIElementPerformAction(popup, kAXPressAction as CFString) == .success else { return "that drop-down did not open" }
    var items: [AXUIElement] = []
    // Not the app's own menu bar: a choice named "Copy" or "Close" is not that command.
    func look(_ e: AXUIElement, _ depth: Int) {
        let role: String = attribute(e, kAXRoleAttribute as String) ?? ""
        if role == kAXMenuBarRole as String || depth > 60 || (depth > 0 && CFEqual(e, popup)) { return }
        if role == kAXMenuItemRole as String { items.append(e) }
        for child in children(e) { look(child, depth + 1) }
    }
    // Chrome's own items say their words as a value, and its closed drop-down has one already: the choice held now.
    func words(_ e: AXUIElement) -> String {
        for key in [kAXTitleAttribute, kAXValueAttribute] { if let said: String = attribute(e, key as String), !said.isEmpty { return said.trimmingCharacters(in: .whitespaces) } }
        return ""
    }
    var named: [AXUIElement] = []
    var choices: [String] = []
    _ = await_(1.5) {
        for place in [popup, app] {
            items = []
            look(place, 0)
            for said in items.map(words) where !said.isEmpty && choices.count < 20 && !choices.contains(said) { choices.append(said) }
            named = items.filter { words($0) == value.trimmingCharacters(in: .whitespaces) }
            if !named.isEmpty { return true }
        }
        return false
    }
    if named.count == 1, AXUIElementPerformAction(named[0], kAXPressAction as CFString) == .success {
        return await_(1.5) { holds() == value } ? nil : "the choice was pressed, but the drop-down holds “\(holds() ?? "nothing")”"
    }
    if let menu = items.first.flatMap({ attribute($0, kAXParentAttribute as String) as AXUIElement? }) { AXUIElementPerformAction(menu, kAXCancelAction as CFString) }
    if choices.isEmpty {
        // Its menu may be open all the same, only not told: left so, the next keys would choose in it.
        var pid: pid_t = 0
        if AXUIElementGetPid(app, &pid) == .success { tapKey(53, to: pid) }
        return "that drop-down showed no choices"
    }
    return (named.isEmpty ? "it has no choice “\(value)”" : "more than one choice is called “\(value)”") + "; its choices: " + choices.joined(separator: ", ")
}

/// The steppers a page's date or time box is made of, each with its name: "month", "minutes", and "" for am/pm. Chrome adds
/// the box's own name: "Month Departure", "AM/PM Departure".
func dateParts(_ area: AXUIElement) -> [(name: String, element: AXUIElement)] {
    var parts: [(name: String, element: AXUIElement)] = []
    func look(_ e: AXUIElement, _ depth: Int) {
        if (attribute(e, kAXRoleAttribute as String) as String?) == kAXIncrementorRole as String {
            let name = (attribute(e, kAXDescriptionAttribute as String) as String? ?? "").lowercased().components(separatedBy: " ")[0]
            parts.append((["hours": "hour", "am/pm": ""][name] ?? name, e))
        }
        if depth < 8 { for child in children(e) { look(child, depth + 1) } }
    }
    look(area, 0)
    return parts
}
func partHolds(_ e: AXUIElement) -> Int? {
    if let number: NSNumber = attribute(e, kAXValueAttribute as String) { return number.intValue }
    return (attribute(e, kAXValueAttribute as String) as String?).flatMap { Int($0) }
}

/// What such a box holds, written as fillDate takes it; nil while a part of its date is empty (its own value is then 1970 or today).
func heldDate(_ area: AXUIElement) -> String? {
    let parts = dateParts(area)
    var held: [String: Int] = [:]
    for part in parts { held[part.name] = partHolds(part.element) }
    var said: [String] = []
    if let year = held["year"], let month = held["month"], let day = held["day"] {
        if year < 1 || month < 1 || day < 1 { return nil }
        said.append(String(format: "%04d-%02d-%02d", year, month, day))
    }
    if var hour = held["hour"], let minutes = held["minutes"] {
        // Safari: -1 empty, 0 am, 1 pm. Chrome: 0 empty, 1 am, 2 pm.
        if let half = held[""].map({ (attribute(area, kAXRoleAttribute as String) as String?) == "AXDateTimeArea" ? $0 : $0 - 1 }) {
            if half < 0 || hour < 1 { return nil }
            hour = hour % 12 + (half == 1 ? 12 : 0)
        }
        said.append(String(format: "%02d:%02d", hour, minutes))
    }
    return said.isEmpty ? nil : said.joined(separator: " ")
}

/// Fills a page's date or time box part by part: Safari takes only steps there, and Chrome only keys.
/// Nil when each part holds what was asked.
// ponytail: knows the parts by their English names; in another system language it says so and changes nothing.
func fillDate(_ area: AXUIElement, _ value: String, _ pid: pid_t) -> String? {
    let form = try! NSRegularExpression(pattern: "^(?:(\\d{4})-(\\d{2})-(\\d{2}))?[T ]?(?:(\\d{2}):(\\d{2}))?$")
    let given = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !given.isEmpty, let match = form.firstMatch(in: given, range: NSRange(given.startIndex..., in: given)) else { return "a date is filled as 2027-01-31, a time as 14:30" }
    let digits = (1...5).map { Range(match.range(at: $0), in: given).flatMap { Int(given[$0]) } }
    if let year = digits[0], let month = digits[1], let day = digits[2], !DateComponents(calendar: Calendar(identifier: .gregorian), year: year, month: month, day: day).isValidDate { return "there is no such date" }
    let parts = dateParts(area)
    let half = parts.contains { $0.name.isEmpty }
    var want: [String: Int] = [:]
    for (name, number) in zip(["year", "month", "day", "hour", "minutes"], digits) { if let number = number { want[name] = number } }
    if let hour = want["hour"], half {
        want[""] = hour < 12 ? 0 : 1
        want["hour"] = hour % 12 == 0 ? 12 : hour % 12
    }
    guard !parts.isEmpty, Set(parts.map { $0.name }) == Set(want.keys) else {
        return "that box takes " + (parts.isEmpty ? "no steps" : parts.map { $0.name.isEmpty ? "am/pm" : $0.name }.joined(separator: ", ")) + ": give exactly those, a date as 2027-01-31, a time as 14:30"
    }
    let now = partHolds
    if (attribute(area, kAXRoleAttribute as String) as String?) != "AXDateTimeArea" {
        for part in parts {
            guard let number = want[part.name] else { continue }
            let keys = part.name.isEmpty ? (number == 0 ? "a" : "p") : String(format: part.name == "year" ? "%04d" : "%02d", number)
            // Keys only while that very part has the keyboard.
            func ready() -> Bool { attribute(part.element, kAXFocusedAttribute as String) ?? false }
            AXUIElementSetAttributeValue(part.element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
            // One at a time: two in one event are not taken. After its last digit the keyboard goes on to the next part.
            guard await_(0.5, ready), keys.allSatisfy({ key in
                let written = writeQuick(String(key), to: pid, ready)
                usleep(30_000)
                return written
            }) else { return "its \(part.name.isEmpty ? "am/pm" : part.name) did not take the keyboard" }
            usleep(60_000)
        }
        // "" is an empty answer too: a box that is not full holds nothing.
        let asked = given.replacingOccurrences(of: "T", with: " ")
        return await_(1) { heldDate(area) == asked } ? nil : "it holds \(heldDate(area) ?? "no whole date"), not \(asked)"
    }
    func step(_ e: AXUIElement, up: Bool) {
        let before = now(e)
        AXUIElementPerformAction(e, (up ? kAXIncrementAction : kAXDecrementAction) as CFString)
        _ = await_(0.3) { now(e) != before }
    }
    func fill(_ part: (name: String, element: AXUIElement)) -> Bool {
        // The first step always: an empty part reads 0, which may be the very number asked for.
        step(part.element, up: true)
        for _ in 0..<200 {
            guard let held = now(part.element), let target = want[part.name] else { return false }
            if held == target { return true }
            step(part.element, up: held < target)
        }
        return false
    }
    // Once more for the last one: Safari calls a box complete only at a change after its last part is filled.
    for part in parts + parts.suffix(1) where !fill(part) { return "its \(part.name.isEmpty ? "am/pm" : part.name) did not take \(want[part.name] ?? 0)" }
    for part in parts where now(part.element) != want[part.name] { return "its \(part.name.isEmpty ? "am/pm" : part.name) holds \(now(part.element) ?? 0), not \(want[part.name] ?? 0)" }
    return nil
}

/// What the focused field should hold once `value` is typed: its text with the selection replaced, as the text before
/// it, the typed text and the text after it. Nil when the field does not say (no string value or selection), the text
/// ends with a newline or has one for a field of one line (Return can send or move on), or the field is long.
struct TypedField { let before: String; let typed: String; let after: String; let selected: String }
func typedField(_ element: AXUIElement?, _ value: String) -> TypedField? {
    guard let e = element, !value.hasSuffix("\n"), !value.hasSuffix("\r"), let text: String = attribute(e, kAXValueAttribute as String), (text as NSString).length < 200_000,
          let raw: AXValue = attribute(e, kAXSelectedTextRangeAttribute as String) else { return nil }
    var range = CFRange()
    guard AXValueGetValue(raw, .cfRange, &range), range.location >= 0, range.length >= 0, range.location + range.length <= (text as NSString).length else { return nil }
    let ns = text as NSString
    return TypedField(before: ns.substring(to: range.location), typed: value, after: ns.substring(from: range.location + range.length), selected: ns.substring(with: NSRange(location: range.location, length: range.length)))
}

/// What the field held before the typing and holds now, and where it was typed, for FriedLiver to judge (typedCheck.ts):
/// whether all of it is there, and what the field shows if not. Waits a moment for a field that is late to say (a web
/// page's). Of a long text, what is the same well before and after that place is left out.
func readBack(_ element: AXUIElement, _ want: TypedField, late: Bool) -> [String: Any] {
    let soFar = (want.before + want.typed).lowercased()
    let whole = soFar + want.after.lowercased()
    var now: String = attribute(element, kAXValueAttribute as String) ?? ""
    var same = 0
    for _ in 0..<(late ? 30 : 10) {
        let lower = now.lowercased()
        if lower == whole { break }
        // More after it is an address bar's completion, or a bracket closed: it has arrived.
        if lower.hasPrefix(soFar) && lower.count >= whole.count { break }
        // Held still for a while (a page can be late by a second), it has said its last.
        if same >= (late ? 15 : 3) { break }
        usleep(100_000)
        let next: String = attribute(element, kAXValueAttribute as String) ?? ""
        same = next == now ? same + 1 : 0
        now = next
    }
    let head = want.before as NSString
    let tail = want.after as NSString
    let after = now as NSString
    var cut = max(0, head.length - 1000)
    if cut > 0 && !now.hasPrefix(head.substring(to: cut)) { cut = 0 }
    var rest = max(0, tail.length - 1000)
    if rest > 0 && (after.length < cut + rest || !now.hasSuffix(tail.substring(from: tail.length - rest))) { rest = 0 }
    let start = head.length - cut
    let kept = head.substring(from: cut) + want.selected + tail.substring(to: tail.length - rest)
    let shown = after.substring(with: NSRange(location: cut, length: max(0, after.length - cut - rest)))
    if (kept as NSString).length > 20_000 || (shown as NSString).length > 20_000 { return [:] }
    return ["before": kept, "after": shown, "at": [start, start + (want.selected as NSString).length]]
}

/// What of the typed text is not in the field yet ("" when all of it is), or nil when the field holds something else
/// (an app's completion or formatting): only text that plainly stopped short is typed again.
/// Letters' case is not compared: an app may capitalise as it goes (TextEdit, a sentence's first word).
func missingPart(_ element: AXUIElement, _ want: TypedField) -> String? {
    guard let now: String = attribute(element, kAXValueAttribute as String) else { return nil }
    let lower = now.lowercased(), before = want.before.lowercased(), after = want.after.lowercased()
    guard lower.hasPrefix(before), lower.hasSuffix(after), lower.count >= before.count + after.count else { return nil }
    let middle = String(lower.dropFirst(before.count).dropLast(after.count))
    let typed = want.typed.lowercased()
    guard typed.hasPrefix(middle) else { return nil }
    return String(want.typed.dropFirst(middle.count))
}

/// Why typing stopped part way (the app lost the keyboard, a password prompt came up), and how many characters were sent.
var typingLost: String? = nil
var typedCount = 0
/// Set when FriedLiver stops this helper while it types (SIGTERM).
var stopAsked: sig_atomic_t = 0
/// Why nothing is typed into a panel another process draws while secure entry is on, from before: a password prompt cannot be
/// told from a setting that leaves it on.
let SECURE_ENTRY = "secure keyboard entry is on (a password prompt, or a setting of Terminal or of a password manager), and until it is off nothing is typed into a panel or a sheet"

func throughSystem(_ app: AXUIElement, _ pid: pid_t) -> Bool {
    guard focusedPid() == pid, let window: AXUIElement = attribute(app, kAXFocusedWindowAttribute as String) else { return false }
    let role: String = attribute(window, kAXRoleAttribute as String) ?? ""
    let subrole: String = attribute(window, kAXSubroleAttribute as String) ?? ""
    if role == "AXSheet" || subrole == "AXDialog" || subrole == "AXSystemDialog" { return true }
    if children(window).contains(where: { (attribute($0, kAXRoleAttribute as String) as String?) == "AXSheet" }) { return true }
    // An Open or Save panel as a window of its own (TextEdit's Open is an ordinary window to Accessibility): its title
    // says so. Only a title is read here: this runs before every key, which must stay quick.
    let title: String = attribute(window, kAXTitleAttribute as String) ?? ""
    return ["Open", "Save", "Save As", "Export", "Import", "Choose", "Insert", "Select"].contains(title) || title.hasPrefix("Choose ")
}

func deliver(_ event: CGEvent, to pid: pid_t, system: Bool) {
    if system { event.post(tap: .cghidEventTap) } else { event.postToPid(pid) }
}

func marked(_ event: CGEvent) -> CGEvent {
    event.setIntegerValueField(.eventSourceUserData, value: FL_MARK)
    return event
}

/// Modifier keys FriedLiver holds down for one pointer action (shift+click, option+drag): its mouse events carry them.
var heldFlags: CGEventFlags = []
/// The modifier keys' own key codes, in the order they go down (and up in reverse).
let modifierCodes: [(String, CGEventFlags, CGKeyCode)] = [("cmd", .maskCommand, 55), ("shift", .maskShift, 56), ("alt", .maskAlternate, 58), ("ctrl", .maskControl, 59)]

/// Presses the modifier keys down (in order) or lets them go (in reverse), marked as FriedLiver's.
func holdKeys(_ keys: [(String, CGEventFlags, CGKeyCode)], down: Bool) {
    let order: [(String, CGEventFlags, CGKeyCode)] = down ? keys : Array(keys.reversed())
    for (_, flag, code) in order {
        if down { heldFlags.insert(flag) } else { heldFlags.remove(flag) }
        if let e = CGEvent(keyboardEventSource: mouseSource, virtualKey: code, keyDown: down) {
            e.flags = heldFlags
            marked(e).post(tap: .cghidEventTap)
        }
        usleep(10_000)
    }
}

@discardableResult
func mouse(_ type: CGEventType, _ at: CGPoint, _ button: CGMouseButton = .left, clicks: Int64 = 1) -> Bool {
    guard let event = CGEvent(mouseEventSource: mouseSource, mouseType: type, mouseCursorPosition: at, mouseButton: button) else { return false }
    event.setIntegerValueField(.mouseEventClickState, value: clicks)
    if !heldFlags.isEmpty { event.flags = heldFlags }
    marked(event).post(tap: .cghidEventTap)
    return true
}

func press(_ down: CGEventType, _ up: CGEventType, _ at: CGPoint, _ button: CGMouseButton, clicks: Int64) -> Bool {
    guard mouse(down, at, button, clicks: clicks) else { return false }
    usleep(40_000)
    return mouse(up, at, button, clicks: clicks)
}

/// One wheel event per line, so apps that cap a single event still move the whole way.
func scroll(_ at: CGPoint, dx: Int, dy: Int) -> Bool {
    for step in 0..<max(abs(dx), abs(dy)) {
        // A wheel's positive value shows what is above (or left): the tools' positive is down (and right).
        let wheelY: Int32 = step < abs(dy) ? (dy > 0 ? -1 : 1) : 0
        let wheelX: Int32 = step < abs(dx) ? (dx > 0 ? -1 : 1) : 0
        guard let event = CGEvent(scrollWheelEvent2Source: mouseSource, units: .line, wheelCount: 2, wheel1: wheelY, wheel2: wheelX, wheel3: 0) else { return false }
        event.location = at
        if !heldFlags.isEmpty { event.flags = heldFlags }
        marked(event).post(tap: .cghidEventTap)
        usleep(12_000)
    }
    return true
}

/// How text gets into a panel another process draws, found out with its first character: key events to the process that
/// draws it, or put in at the cursor through Accessibility. Neither can reach another program, whatever comes up. Only a
/// panel that takes neither gets events through the system, which go to whatever has the keyboard at that moment.
enum PanelWay {
    case toOwner(pid_t)
    case insert(AXUIElement)
    case system
}
var panelWay: PanelWay? = nil

/// For the answer of a text that was stopped: which way it went into the panel.
func panelWayName() -> String {
    guard let way = panelWay else { return "" }
    switch way {
    case .toOwner: return " (into the panel by its own process)"
    case .insert: return " (into the panel at the cursor)"
    case .system: return " (into the panel through the system)"
    }
}

/// Whether what was just typed is in the field, with the cursor after it: waited for, 0.7 s at most.
func arrived(_ element: AXUIElement, _ want: TypedField) -> Bool {
    let soFar = want.before + want.typed
    let end = (soFar as NSString).length
    for _ in 0..<14 {
        usleep(50_000)
        let now: String = attribute(element, kAXValueAttribute as String) ?? ""
        let raw: AXValue? = attribute(element, kAXSelectedTextRangeAttribute as String)
        guard let spot = raw else { continue }
        var range = CFRange()
        if AXValueGetValue(spot, .cfRange, &range) && range.location == end && now.lowercased().hasPrefix(soFar.lowercased()) { return true }
    }
    return false
}

/// Text as key events to that app only: up to 20 UTF-16 units an event (the most one event carries), a
/// newline as the Return key. `front`: into a panel (PanelWay), a character at a time.
func typeText(_ value: String, to pid: pid_t, system front: Bool) -> Bool {
    let source = CGEventSource(stateID: .combinedSessionState)
    var chunk: [UniChar] = []
    var chunkCount = 0
    var sent = 0
    let secureBefore = IsSecureEventInputEnabled()
    /// Whether the next event may go.
    func looked() -> Bool {
        // Never into another app: an event through the system goes to whatever has the keyboard at that moment, so it is
        // looked at before each one. One posted to the app cannot reach another: there every 10 events is enough. A
        // password prompt, which can be the app's own too, is looked for before every event either way.
        let look = front || sent % 10 == 0
        sent += 1
        if look && !hasKeyboard(pid, system: front) { typingLost = "it lost the keyboard"; return false }
        if front && secureBefore && IsSecureEventInputEnabled() { typingLost = SECURE_ENTRY; return false }
        if passwordPrompt(pid, system: front, before: secureBefore) { typingLost = "a password prompt came up"; return false }
        // FriedLiver stopped this helper: between two characters, so that no key is left down.
        if stopAsked != 0 { exit(143) }
        return true
    }
    func strike(_ code: CGKeyCode, _ units: [UniChar], to: pid_t, system: Bool) -> Bool {
        guard let down = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: false) else { return false }
        down.flags = []
        up.flags = []
        if !units.isEmpty {
            down.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            up.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        }
        deliver(marked(down), to: to, system: system)
        usleep(6_000)
        deliver(marked(up), to: to, system: system)
        usleep(10_000)
        return true
    }
    /// The first character into a panel: true when it went in without the system, and the rest goes the same way.
    func firstIntoPanel(_ units: [UniChar], _ text: String) -> Bool {
        panelWay = .system
        let focused: AXUIElement? = attribute(AXUIElementCreateApplication(pid), kAXFocusedUIElementAttribute as String)
        guard let field = focused, let want = typedField(field, text) else { return false }
        if isSecure(field) { typingLost = "a password field has the keyboard"; return false }
        var owner: pid_t = 0
        if AXUIElementGetPid(field, &owner) == .success && owner > 0 {
            if strike(0, units, to: owner, system: false) && arrived(field, want) {
                panelWay = .toOwner(owner)
                return true
            }
        }
        if AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute as CFString, text as CFString) == .success && arrived(field, want) {
            panelWay = .insert(field)
            return true
        }
        return false
    }
    func intoPanel(_ code: CGKeyCode, _ units: [UniChar]) -> Bool {
        let isReturn = units.isEmpty
        let text = String(decoding: units, as: UTF16.self)
        if panelWay == nil && !isReturn {
            if firstIntoPanel(units, text) { return true }
            // That took a moment: what has the keyboard is looked at again before anything goes through the system.
            if typingLost != nil || !looked() { return false }
        }
        if let way = panelWay {
            if case .toOwner(let owner) = way {
                if isReturn { panelWay = nil }
                return strike(code, units, to: owner, system: false)
            }
            if case .insert(let field) = way, !isReturn {
                let went = AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute as CFString, text as CFString) == .success
                usleep(5_000)
                return went
            }
        }
        // A Return can move the keyboard on: the way is found out again for what has it then.
        if isReturn { panelWay = nil }
        let went = strike(code, units, to: pid, system: true)
        usleep(30_000)
        return went
    }
    func send(_ code: CGKeyCode, _ units: [UniChar], _ count: Int) -> Bool {
        if !looked() { return false }
        let went = front ? intoPanel(code, units) : strike(code, units, to: pid, system: false)
        if went { typedCount += count }
        return went
    }
    func flush() -> Bool {
        if chunk.isEmpty { return true }
        defer { chunk.removeAll(); chunkCount = 0 }
        return send(0, chunk, chunkCount)
    }
    for character in value {
        if character == "\n" {
            guard flush(), send(36, [], 1) else { return false }
            continue
        }
        let units = Array(String(character).utf16)
        // Through the system, one character an event: what a keyboard sends, whatever layout is on.
        if !chunk.isEmpty && (front || chunk.count + units.count > 20) { guard flush() else { return false } }
        chunk.append(contentsOf: units)
        chunkCount += 1
    }
    return flush()
}

/// What `watch` saw: the person's mouse and keys, one line at a time: "input" (a click, the wheel or a key in another
/// app), "move" (the pointer moved over another app), "esc" for Escape, which FriedLiver counts, and "own" / "ownesc"
/// for input into FriedLiver's own windows (`own`: their process ids), which is the person answering FriedLiver (an
/// approval card, the chat, the Stop pill), never taking over from it.
final class Watcher {
    var lastInput = Date.distantPast
    var lastMove = Date.distantPast
    var lastOwn = Date.distantPast
    var own: Set<pid_t> = []

    /// The process whose window is under the pointer for this event: the window server's own answer, else the
    /// frontmost ordinary window (layer 0) there.
    func ownerAt(_ event: CGEvent) -> pid_t? {
        var number = event.getIntegerValueField(.mouseEventWindowUnderMousePointer)
        if number <= 0 { number = event.getIntegerValueField(.mouseEventWindowUnderMousePointerThatCanHandleThisEvent) }
        if number > 0, let list = CGWindowListCopyWindowInfo([.optionIncludingWindow], CGWindowID(number)) as? [[String: Any]], let pid = list.first?[kCGWindowOwnerPID as String] as? Int {
            return pid_t(pid)
        }
        let at = event.location
        guard let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
        for w in all {
            guard (w[kCGWindowLayer as String] as? Int) == 0, let b = w[kCGWindowBounds as String] as? [String: Any], let rect = CGRect(dictionaryRepresentation: b as CFDictionary), rect.contains(at) else { continue }
            return (w[kCGWindowOwnerPID as String] as? Int).map { pid_t($0) }
        }
        return nil
    }

    func saw(_ type: CGEventType, _ event: CGEvent) {
        let now = Date()
        let key = type == .keyDown
        let move = type == .mouseMoved
        // Moves are many: where the pointer is is looked up only when a line would be said.
        if move && now.timeIntervalSince(lastMove) < 0.2 && now.timeIntervalSince(lastOwn) < 0.2 { return }
        var mine = false
        if !own.isEmpty {
            if key { mine = NSWorkspace.shared.frontmostApplication.map { own.contains($0.processIdentifier) } ?? false }
            else if let pid = ownerAt(event) { mine = own.contains(pid) }
        }
        if key && event.getIntegerValueField(.keyboardEventKeycode) == 53 { say(mine ? "ownesc" : "esc"); return }
        if mine {
            if now.timeIntervalSince(lastOwn) < 0.2 { return }
            lastOwn = now
            say("own")
        } else if move {
            if now.timeIntervalSince(lastMove) < 0.2 { return }
            lastMove = now
            say("move")
        } else {
            if now.timeIntervalSince(lastInput) < 0.2 { return }
            lastInput = now
            say("input")
        }
    }
    func say(_ line: String) { FileHandle.standardOutput.write(Data("\(line)\n".utf8)) }
}

/// The app's accessibility notifications after an action, for reading its window once it has settled: what was
/// created, destroyed, changed its value, title, focus or layout, and sheets, menus and windows that opened.
final class Settle {
    /// When the app last said something changed (at first, when listening began).
    var last = Date()
    /// Quiet this long means settled.
    let quietFor: TimeInterval = 0.15
    private let observer: AXObserver
    private let app: AXUIElement
    private var names: [String] = []

    init?(_ app: AXUIElement, _ pid: pid_t) {
        var made: AXObserver?
        let callback: AXObserverCallback = { _, _, _, info in
            guard let info = info else { return }
            Unmanaged<Settle>.fromOpaque(info).takeUnretainedValue().last = Date()
        }
        guard AXObserverCreate(pid, callback, &made) == .success, let observer = made else { return nil }
        self.observer = observer
        self.app = app
        let me = Unmanaged.passUnretained(self).toOpaque()
        for name in ["AXValueChanged", "AXUIElementDestroyed", "AXCreated", "AXFocusedUIElementChanged", "AXFocusedWindowChanged",
                     "AXMainWindowChanged", "AXWindowCreated", "AXTitleChanged", "AXSelectedChildrenChanged", "AXSelectedRowsChanged",
                     "AXRowCountChanged", "AXLayoutChanged", "AXMenuOpened", "AXMenuClosed", "AXSheetCreated", "AXDrawerCreated"]
            where AXObserverAddNotification(observer, app, name as CFString, me) == .success {
            names.append(name)
        }
        if names.isEmpty { return nil }
        CFRunLoopAddSource(CFRunLoopGetCurrent(), AXObserverGetRunLoopSource(observer), .defaultMode)
        last = Date()
    }

    /// Delivers what the app has said so far.
    func pump() {
        while CFRunLoopRunInMode(.defaultMode, 0, true) == .handledSource {}
    }

    /// Until the app has said nothing for `quietFor`, or `until`.
    func quiet(until: Date) {
        while Date() < until {
            if Date().timeIntervalSince(last) >= quietFor { return }
            _ = CFRunLoopRunInMode(.defaultMode, 0.02, false)
        }
    }

    func close() {
        for name in names { AXObserverRemoveNotification(observer, app, name as CFString) }
        CFRunLoopRemoveSource(CFRunLoopGetCurrent(), AXObserverGetRunLoopSource(observer), .defaultMode)
    }
}

let arguments = CommandLine.arguments
guard arguments.count >= 3, let pid = pid_t(arguments[2]), pid > 0 else { usage() }
let command = arguments[1]

// Asked for once by macOS itself (System Settings → Privacy & Security → Accessibility); until then, nothing.
let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: command == "read"] as CFDictionary
guard AXIsProcessTrustedWithOptions(prompt) else { finish(["trusted": false]) }

let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 4)
// In the background (FriedLiver's friedliver.system.whileIWork): act without bringing the app forward, and after a
// step that needed the screen, put back the app that was in front, what had its keyboard focus, and the pointer.
let inBackground = ProcessInfo.processInfo.environment["FL_UI_BACKGROUND"] == "1"
if ProcessInfo.processInfo.environment["FL_UI_RESTORE"] == "1" && ["act", "keys", "pointer", "type"].contains(command) {
    // Who is in front, asked of Accessibility: NSWorkspace's frontmostApplication is only updated by notifications
    // on a run loop, which this helper never runs, so after the step it still named the person's app (CI saw the
    // app the step brought forward left in front).
    let frontPid = focusedPid() ?? NSWorkspace.shared.frontmostApplication?.processIdentifier
    let system = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(system, 2)
    let focus: AXUIElement? = attribute(system, kAXFocusedUIElementAttribute as String)
    let mouseAt = CGEvent(source: nil)?.location
    putBack = {
        if let frontPid = frontPid, focusedPid() != frontPid {
            let person = AXUIElementCreateApplication(frontPid)
            AXUIElementSetMessagingTimeout(person, 2)
            // Asked both ways, again every half second, for up to 2 s: a helper that is not itself in front may be
            // refused one of them.
            for attempt in 0..<20 {
                if attempt % 5 == 0 {
                    NSRunningApplication(processIdentifier: frontPid)?.activate(options: [])
                    AXUIElementSetAttributeValue(person, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
                }
                usleep(100_000)
                if focusedPid() == frontPid { break }
            }
            usleep(100_000)
        }
        if let focus = focus { AXUIElementSetAttributeValue(focus, kAXFocusedAttribute as CFString, kCFBooleanTrue) }
        if let at = mouseAt, let now = CGEvent(source: nil)?.location, abs(now.x - at.x) > 0.5 || abs(now.y - at.y) > 0.5 { CGWarpMouseCursorPosition(at) }
    }
}
// Electron and Chromium apps build their tree only when an assistive tool asks; Chrome, Edge and Brave answer only the
// older ask (as VoiceOver makes it) with their web pages' tree. Each switch is turned on once per run of the app and
// only when it is not on already: setting it again on every read (an agent reads often) makes Chromium rebuild its
// tree each time, and CI saw Chrome lose its page from the outline and stop coming to the front under rapid reads.
func switchOnOnce(_ name: String) {
    var now: CFTypeRef?
    if AXUIElementCopyAttributeValue(app, name as CFString, &now) == .success, let on = now as? Bool, on { return }
    let started = NSRunningApplication(processIdentifier: pid)?.launchDate?.timeIntervalSince1970 ?? 0
    let mark = (NSTemporaryDirectory() as NSString).appendingPathComponent("friedliver-ax-\(pid)-\(Int(started))-\(name)")
    if FileManager.default.fileExists(atPath: mark) { return }
    if AXUIElementSetAttributeValue(app, name as CFString, kCFBooleanTrue) == .success {
        FileManager.default.createFile(atPath: mark, contents: nil)
    }
}
switchOnOnce("AXManualAccessibility")
if let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier,
   ["com.google.Chrome", "com.microsoft.edgemac", "com.brave.Browser", "org.chromium.Chromium"].contains(bundle) {
    switchOnOnce("AXEnhancedUserInterface")
}

// The window FriedLiver works in, found among the app's windows; gone (closed), the request is refused.
if let pin = pinnedNumber, ["read", "describe", "act", "keys", "window", "point", "pointer", "focused", "type"].contains(command) {
    let all: [AXUIElement] = attribute(app, kAXWindowsAttribute as String) ?? []
    // The app's focused window counts too: with a save sheet up, TextEdit's window can be missing from its own list
    // (CI: wanted 71, front 71, listed 64 and 60).
    let focusedNow: AXUIElement? = attribute(app, kAXFocusedWindowAttribute as String)
    if let found = all.first(where: { windowNumber($0) == pin }) ?? focusedNow.flatMap({ windowNumber($0) == pin ? $0 : nil }) {
        pinnedWindow = found
    } else if let known = knownWindows, let focused: AXUIElement = attribute(app, kAXFocusedWindowAttribute as String),
              let number = windowNumber(focused), !known.contains(number) {
        // The pinned window went away and the app put a window up that was not there before (a saved copy, a new
        // document): that one. One of the windows that were already open (the person's own) is never taken.
        pinnedWindow = focused
        pinnedNow = number
    } else {
        // Said with what was looked for and what is there, for the log.
        let focused: AXUIElement? = attribute(app, kAXFocusedWindowAttribute as String)
        let there = all.compactMap { windowNumber($0) }.map { String($0) }.joined(separator: ",")
        finish(["trusted": true, "error": "window-gone", "wanted": String(pin), "focused": focused.flatMap { windowNumber($0) }.map { String($0) } ?? "none", "windows": there, "known": (knownWindows ?? []).map { String($0) }.sorted().joined(separator: ",")])
    }
}

/// Before keys, typing or the pointer: the pinned window raised to be the app's front one (unless its dialog is).
func raisePinned() {
    guard let pinned = pinnedWindow, let front = roots(app)[0], CFEqual(front, pinned) else { return }
    let focused: AXUIElement? = attribute(app, kAXFocusedWindowAttribute as String)
    if let window = focused, CFEqual(window, pinned) { return }
    // Raising a window ends the name being edited in it (CI 51473352276: Finder's new folder and rename). Not raised when
    // something in that very window is being written in, or when the app does not say which window it is in and the window
    // server has this one on top of all.
    if let field: AXUIElement = attribute(app, kAXFocusedUIElementAttribute as String), takesText(field),
       let holder: AXUIElement = attribute(field, kAXWindowAttribute as String), CFEqual(holder, pinned) { return }
    if focused == nil && pinnedOnTop(app, pid) { return }
    movedFirst += " after its window was raised"
    AXUIElementSetAttributeValue(pinned, kAXMainAttribute as CFString, kCFBooleanTrue)
    AXUIElementPerformAction(pinned, kAXRaiseAction as CFString)
    usleep(150_000)
}

// ---- Opening an app or a page in one go (system_open, in front of the person) ----

/// Looks every 15 ms until `ready`, or the time is up; stops with FriedLiver's own stop.
func await_(_ seconds: Double, _ ready: () -> Bool) -> Bool {
    let end = Date().addingTimeInterval(seconds)
    while true {
        if ready() { return true }
        if stopAsked != 0 { exit(143) }
        if Date() >= end { return false }
        usleep(15_000)
    }
}
/// How long each stage took, in ms, for the trace.
var stages: [String: Int] = [:]
var stageFrom = Date()
func stage(_ name: String) {
    stages[name] = Int(Date().timeIntervalSince(stageFrom) * 1000)
    stageFrom = Date()
}
func tapKey(_ code: CGKeyCode, _ flags: CGEventFlags = [], to: pid_t? = nil) {
    let source = CGEventSource(stateID: .hidSystemState)
    for down in [true, false] {
        guard let e = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down) else { continue }
        e.flags = flags
        if let to = to { marked(e).postToPid(to) } else { marked(e).post(tap: .cghidEventTap) }
        usleep(down ? 20_000 : 5_000)
    }
}
func windowTitle(_ pid: pid_t) -> String {
    let element = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(element, 1)
    let window: AXUIElement? = attribute(element, kAXFocusedWindowAttribute as String) ?? attribute(element, kAXMainWindowAttribute as String)
    return window.flatMap { text(attribute($0, kAXTitleAttribute as String) as String?, max: 200) } ?? ""
}
func hasWindow(_ pid: pid_t) -> Bool { windowsInOrder().contains { $0.owner == pid && $0.frame.width > 60 && $0.frame.height > 60 } }

/// A name or an address written into a field that is read back afterwards: up to 20 characters a key event.
func writeQuick(_ words: String, to: pid_t?, _ still: () -> Bool) -> Bool {
    let source = CGEventSource(stateID: .combinedSessionState)
    let units = Array(words.utf16)
    for from in stride(from: 0, to: units.count, by: 20) {
        guard still() else { return false }
        let part = Array(units[from..<min(from + 20, units.count)])
        for down in [true, false] {
            guard let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down) else { continue }
            e.flags = []
            e.keyboardSetUnicodeString(stringLength: part.count, unicodeString: part)
            if let to = to { marked(e).postToPid(to) } else { marked(e).post(tap: .cghidEventTap) }
            usleep(8_000)
        }
    }
    return true
}

/// What Spotlight lists first: what Return opens (system.ts firstHit says the same of a read window).
func firstListed(_ spotlight: AXUIElement) -> String? {
    var boxSeen = false
    var found: String? = nil
    var seen = 0
    let skip: Set<String> = ["window", "dialog", "image", "button", "group", "scroll area", "list", "table", "outline", "heading", "menu button"]
    let heading = try? NSRegularExpression(pattern: "^((top hits?|best match|apps|applications|suggest(ed|ions))|(indexing|searching|loading)( .{0,40})?(…|\\.{3}))$", options: [.caseInsensitive])
    func walk(_ element: AXUIElement, _ depth: Int) {
        if found != nil || depth > 14 || seen > 250 { return }
        seen += 1
        let f = facts(element)
        let role = roleWord(element, role: f.role, subrole: f.subrole)
        let name = nameOf(f, role: role)
        let says = name.isEmpty ? (f.value as? String ?? "") : name
        if ["search field", "text field", "combo box"].contains(role) { boxSeen = true; return }
        let trimmed = says.trimmingCharacters(in: .whitespacesAndNewlines)
        if boxSeen && !trimmed.isEmpty && !skip.contains(role),
           heading?.firstMatch(in: trimmed, range: NSRange(trimmed.startIndex..., in: trimmed)) == nil { found = trimmed; return }
        for kid in f.kids { walk(kid, depth + 1) }
    }
    if let window = roots(spotlight)[0] { walk(window, 0) }
    return found
}
/// Exactly that app: "TextEdit", "TextEdit.app", "TextEdit, App"; never "TextEdit Help".
func isHit(_ said: String, _ name: String) -> Bool {
    let t = said.lowercased(), want = name.lowercased()
    return t == want || t == "\(want).app" || t.hasPrefix("\(want), app") || t.hasPrefix("\(want) app,")
}

/// An app's icon in the Dock, by the app's own path.
func dockIcon(_ bundle: URL) -> (dock: pid_t, icon: AXUIElement)? {
    guard let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock").first?.processIdentifier else { return nil }
    let element = AXUIElementCreateApplication(dock)
    AXUIElementSetMessagingTimeout(element, 1)
    let wanted = bundle.resolvingSymlinksInPath().standardizedFileURL.path
    for list in children(element) {
        for item in children(list) {
            guard let url: NSURL = attribute(item, kAXURLAttribute as String), let path = (url as URL).path as String?, !path.isEmpty else { continue }
            if URL(fileURLWithPath: path).resolvingSymlinksInPath().standardizedFileURL.path == wanted { return (dock, item) }
        }
    }
    return nil
}
/// Its frame when its middle is on a screen and it is really what is there: a Dock that hides itself is off the edge.
func seen(_ element: AXUIElement, of owner: pid_t) -> [Double]? {
    guard let rect = rectOf(element), rect.width > 1, rect.height > 1 else { return nil }
    let middle = CGPoint(x: rect.midX, y: rect.midY)
    let top = NSScreen.screens.first?.frame.maxY ?? 0
    guard NSScreen.screens.contains(where: { CGRect(x: $0.frame.minX, y: top - $0.frame.maxY, width: $0.frame.width, height: $0.frame.height).contains(middle) }), ownerAt(middle) == owner else { return nil }
    return [Double(rect.minX), Double(rect.minY), Double(rect.width), Double(rect.height)]
}
/// A browser's address field: the widest line of text in the window that is no part of its page.
func addressField(_ window: AXUIElement) -> AXUIElement? {
    var best: (element: AXUIElement, width: CGFloat)? = nil
    var looked = 0
    func walk(_ e: AXUIElement, _ depth: Int) {
        looked += 1
        if depth > 12 || looked > 300 { return }
        let role: String = attribute(e, kAXRoleAttribute as String) ?? ""
        if role == "AXWebArea" || role == "AXTabGroup" && depth > 0 && children(e).isEmpty { return }
        if role == "AXTextField" || role == "AXComboBox", let width = rectOf(e)?.width, width > (best?.width ?? 100) { best = (e, width) }
        for kid in children(e) { walk(kid, depth + 1) }
    }
    walk(window, 0)
    return best?.element
}

/// Through Spotlight, as a person would: nil when Return was pressed on the app; else why it was not.
func bySpotlight(_ name: String) -> String? {
    if IsSecureEventInputEnabled() { return "a password field has the keyboard" }
    guard let spot = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.Spotlight").first?.processIdentifier else { return "Spotlight isn't running" }
    let search = AXUIElementCreateApplication(spot)
    AXUIElementSetMessagingTimeout(search, 1)
    let shown = { focusedPid() == spot }
    if !shown() { tapKey(49, .maskCommand) }
    guard await_(1.5, shown) else { return "Spotlight did not come up" }
    stage("spotlight")
    func box() -> String { (attribute(search, kAXFocusedUIElementAttribute as String) as AXUIElement?).flatMap { attribute($0, kAXValueAttribute as String) as String? } ?? "" }
    // Letters sent before its box is there are lost, and were written again half a second later.
    _ = await_(0.6) {
        guard let on: AXUIElement = attribute(search, kAXFocusedUIElementAttribute as String) else { return false }
        let role: String = attribute(on, kAXRoleAttribute as String) ?? ""
        return role == "AXTextField" || role == "AXComboBox" || role == "AXTextArea"
    }
    stage("box")
    func write() {
        // What was searched for last is still there, selected: it is written over.
        if !box().isEmpty { tapKey(0, .maskCommand) }
        _ = writeQuick(name, to: nil) { shown() && !IsSecureEventInputEnabled() }
    }
    func close(_ why: String) -> String {
        if shown() { tapKey(53); usleep(60_000); if shown() { tapKey(53) } }
        return why
    }
    write()
    if !await_(0.5, { box().lowercased().hasPrefix(name.lowercased()) }) {
        write()
        guard await_(0.5, { box().lowercased().hasPrefix(name.lowercased()) }) else { return close("Spotlight did not take its name") }
    }
    stage("typed")
    var first = ""
    guard await_(2, { first = firstListed(search) ?? ""; return isHit(first, name) }) else {
        return close("Spotlight did not list “\(name)” first\(first.isEmpty ? "" : ", but “\(String(first.prefix(60)))”")")
    }
    stage("listed")
    guard shown(), !IsSecureEventInputEnabled() else { return close("something else took the keyboard") }
    tapKey(36)
    return nil
}

switch command {
case "launch":
    guard arguments.count == 5, arguments[4].hasSuffix(".app") else { usage() }
    let appName = arguments[3]
    let bundle = URL(fileURLWithPath: arguments[4])
    signal(SIGTERM) { _ in stopAsked = 1 }
    // Asked anew each time: NSWorkspace's own list only changes with a run loop, which this helper never runs.
    let id = Bundle(url: bundle)?.bundleIdentifier
    func itsPid() -> pid_t? { id.flatMap { NSRunningApplication.runningApplications(withBundleIdentifier: $0).first { !$0.isTerminated }?.processIdentifier } }
    /// As `open -a` and a click in the Dock do it: to the front, with a window again where it has none.
    func directly() -> String? {
        let setup = NSWorkspace.OpenConfiguration()
        setup.activates = true
        setup.addsToRecentItems = false
        let done = DispatchSemaphore(value: 0)
        var failed: String? = nil
        NSWorkspace.shared.openApplication(at: bundle, configuration: setup) { _, error in
            failed = error?.localizedDescription
            done.signal()
        }
        // A heavy app answers late (DaVinci Resolve, 15 s): once it runs, its window is what is waited for.
        for tries in 0..<60 {
            if done.wait(timeout: .now() + 0.25) == .success { return failed }
            if tries >= 12 && itsPid() != nil { return nil }
        }
        return "macOS did not say that it opened"
    }
    let ran = itsPid()
    var how = "front"
    var why: String? = nil
    if let running = ran {
        // Its own window, put away in the Dock: brought back as it is. Opened anew, a browser puts up one more.
        if !hasWindow(running) {
            let its = AXUIElementCreateApplication(running)
            AXUIElementSetMessagingTimeout(its, 1)
            let away = ((attribute(its, kAXWindowsAttribute as String) as [AXUIElement]?) ?? []).first { (attribute($0, kAXMinimizedAttribute as String) as Bool?) == true }
            if let away = away, AXUIElementSetAttributeValue(away, kAXMinimizedAttribute as CFString, kCFBooleanFalse) == .success { _ = await_(1.5) { hasWindow(running) } }
        }
        if !(isFront(running) && hasWindow(running)), let failed = directly() { finish(["trusted": true, "error": failed]) }
        stage("front")
    } else if let icon = dockIcon(bundle)?.icon, AXUIElementPerformAction(icon, kAXPressAction as CFString) == .success, await_(3, { itsPid() != nil }) {
        how = "dock"
        stage("dock")
    } else {
        how = "spotlight"
        why = bySpotlight(appName)
        if why == nil && !await_(4, { itsPid() != nil }) { why = "Return in Spotlight did not start it" }
        stage("started")
        if why != nil {
            how = "direct"
            if let failed = directly() { finish(["trusted": true, "error": failed]) }
            stage("direct")
        }
    }
    // Its window, in front: one that runs with none may have none to show; one that starts takes its time.
    var its = itsPid()
    let up = await_(ran != nil ? 1.5 : 10) { its = its ?? itsPid(); return its.map { hasWindow($0) && isFront($0) } ?? false }
    stage("window")
    // Spotlight may stay open over it (macOS 27).
    if how == "spotlight", let spot = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.Spotlight").first?.processIdentifier, focusedPid() == spot { tapKey(53) }
    var said: [String: Any] = ["trusted": true, "ok": true, "how": how, "window": up || (its.map { hasWindow($0) } ?? false), "ms": stages]
    if let its = its {
        said["pid"] = Int(its)
        said["app"] = NSRunningApplication(processIdentifier: its)?.localizedName ?? appName
        said["title"] = windowTitle(its)
    }
    if let why = why { said["why"] = why }
    finish(said)

case "aim":
    guard arguments.count == 5 else { usage() }
    let bundle = arguments[4].hasSuffix(".app") ? URL(fileURLWithPath: arguments[4]) : nil
    func icon() -> [String: Any] {
        guard let bundle = bundle, let found = dockIcon(bundle), let frame = seen(found.icon, of: found.dock) else { return [:] }
        return ["what": "dock", "pid": Int(found.dock), "frame": frame]
    }
    var place: [String: Any] = [:]
    if arguments[3] == "dock" {
        let id = bundle.flatMap { Bundle(url: $0)?.bundleIdentifier }
        let runs = id.flatMap { NSRunningApplication.runningApplications(withBundleIdentifier: $0).first { !$0.isTerminated }?.processIdentifier }
        // In front already: nothing is clicked for it.
        if !(runs.map { isFront($0) && hasWindow($0) } ?? false) { place = icon() }
    } else {
        AXUIElementSetMessagingTimeout(app, 1)
        let window: AXUIElement? = attribute(app, kAXMainWindowAttribute as String) ?? attribute(app, kAXFocusedWindowAttribute as String)
        var at: AXUIElement? = nil
        switch arguments[3] {
        case "minimize": at = window.flatMap { attribute($0, kAXMinimizeButtonAttribute as String) }
        case "full_screen": at = window.flatMap { attribute($0, kAXFullScreenButtonAttribute as String) ?? attribute($0, kAXZoomButtonAttribute as String) }
        case "address": at = window.flatMap { addressField($0) }
        default: usage()
        }
        if let frame = at.flatMap({ seen($0, of: pid) }) { place = ["what": arguments[3] == "address" ? "address" : "button", "pid": Int(pid), "frame": frame] }
        // The browser is behind: a person brings it up from the Dock first.
        else if arguments[3] == "address" { place = icon() }
    }
    finish(place.merging(["trusted": true, "ok": true]) { $1 })

case "visit":
    guard arguments.count == 3, let address = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8), !address.isEmpty, !address.contains("\n") else { usage() }
    signal(SIGTERM) { _ in stopAsked = 1 }
    guard bringToFront(app, pid) else { finish(["trusted": true, "error": notInFront()]) }
    stage("front")
    let was = windowTitle(pid)
    /// The field that has the keyboard, when it is one line to write in.
    func field() -> AXUIElement? {
        guard let on: AXUIElement = attribute(app, kAXFocusedUIElementAttribute as String) else { return nil }
        let role: String = attribute(on, kAXRoleAttribute as String) ?? ""
        return role == "AXTextField" || role == "AXComboBox" ? on : nil
    }
    func written() -> String { field().flatMap { attribute($0, kAXValueAttribute as String) as String? } ?? "" }
    let before = field()
    // A tab with nothing in it yet is used as it is.
    let empty = ["new tab", "start page", "untitled", "about:blank"].contains { was.lowercased().hasPrefix($0) }
    tapKey(empty ? 37 : 17, .maskCommand, to: pid)
    // The new tab's address field has the keyboard, and is empty.
    if !await_(1.5, { field() != nil && written().isEmpty }) {
        // Not said by every browser: the address field is asked for by its own shortcut.
        tapKey(37, .maskCommand, to: pid)
        guard await_(0.8, { field() != nil && (before == nil || written() != "") }) else { finish(["trusted": true, "error": "address", "ms": stages]) }
    }
    stage("tab")
    guard writeQuick(address, to: pid, { isFront(pid) && !IsSecureEventInputEnabled() }) else { finish(["trusted": true, "error": "address", "ms": stages]) }
    /// As the field shows it: a browser may leave its scheme out.
    let bare = address.replacingOccurrences(of: "^https?://", with: "", options: .regularExpression).lowercased()
    func holds() -> Bool { written().replacingOccurrences(of: "^https?://", with: "", options: .regularExpression).lowercased().hasPrefix(bare) }
    guard await_(1, holds) else { finish(["trusted": true, "error": "address", "ms": stages]) }
    // What the browser added of itself (a page visited before), selected after what was typed, is taken off.
    if written().count > address.count { tapKey(117, to: pid); usleep(30_000) }
    stage("typed")
    tapKey(36, to: pid)
    /// Its title is the page's own: not a new tab's, not the address while it loads.
    let host = (URL(string: address)?.host ?? "").lowercased()
    func own(_ t: String) -> Bool {
        let l = t.lowercased()
        return !t.isEmpty && !["untitled", "new tab", "start page", "about:blank"].contains { l.hasPrefix($0) } && !(l.hasPrefix(host) && !host.isEmpty && !l.contains(" "))
    }
    var title = ""
    var since = Date()
    let there = await_(8) {
        let now = windowTitle(pid)
        if now != title { title = now; since = Date() }
        // Another page of a site may have the same title: then the address field lost the keyboard to the page, a while ago.
        return own(title) && (title != was || Date().timeIntervalSince(stageFrom) > 0.7) && Date().timeIntervalSince(since) > 0.1
    }
    stage("page")
    finish(["trusted": true, "ok": true, "title": title, "shown": there, "ms": stages])

case "handler":
    // The app that macOS opens a file in.
    guard arguments.count == 4 else { usage() }
    finish(["trusted": true, "ok": true, "path": NSWorkspace.shared.urlForApplication(toOpen: URL(fileURLWithPath: arguments[3]))?.path ?? ""])

case "goto":
    // To a folder by ⌘⇧G, as a person: in the Finder window that is open ("window"), or in the app's save box ("box").
    guard arguments.count == 4, ["window", "box"].contains(arguments[3]), let folder = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8), folder.hasPrefix("/"), !folder.contains("\n") else { usage() }
    signal(SIGTERM) { _ in stopAsked = 1 }
    guard bringToFront(app, pid) else { finish(["trusted": true, "error": notInFront()]) }
    if arguments[3] == "window" {
        let on: AXUIElement? = attribute(app, kAXFocusedWindowAttribute as String)
        guard let window = on, (attribute(window, kAXSubroleAttribute as String) as String?) == kAXStandardWindowSubrole as String else { finish(["trusted": true, "error": "nowindow"]) }
    }
    func keyed() -> AXUIElement? { attribute(app, kAXFocusedUIElementAttribute as String) }
    func line(_ e: AXUIElement) -> Bool { ["AXTextField", "AXComboBox"].contains((attribute(e, kAXRoleAttribute as String) as String?) ?? "") }
    let had = keyed()
    tapKey(5, [.maskCommand, .maskShift])
    var found: AXUIElement? = nil
    guard await_(2, {
        guard let on = keyed(), line(on), !(had.map { CFEqual($0, on) } ?? false) else { return false }
        found = on
        return true
    }), let box = found else { finish(["trusted": true, "error": "the box for the folder did not come"]) }
    func inBox() -> String { (attribute(box, kAXValueAttribute as String) as String?) ?? "" }
    func mayType() -> Bool { (isFront(pid) || focusedPid() == pid) && !IsSecureEventInputEnabled() && (keyed().map { CFEqual($0, box) } ?? false) }
    // The folder it went to last is still there: written over.
    if !inBox().isEmpty && mayType() { tapKey(0, .maskCommand) }
    guard writeQuick(folder, to: nil, mayType), await_(1.5, { inBox().lowercased().hasPrefix(folder.lowercased()) }) else {
        if mayType() { tapKey(53) }
        finish(["trusted": true, "error": "the folder could not be typed"])
    }
    if inBox().count > folder.count { tapKey(117); usleep(40_000) }
    // Its list looks for the folder as it is typed: Return before that goes nowhere.
    usleep(250_000)
    guard mayType() else { finish(["trusted": true, "error": "something else took the keyboard"]) }
    tapKey(36)
    guard await_(2.5, { !(keyed().map { CFEqual($0, box) } ?? false) }) else {
        if mayType() { tapKey(53) }
        finish(["trusted": true, "error": "it did not go to that folder"])
    }
    if arguments[3] == "window" {
        let name = FileManager.default.displayName(atPath: folder)
        _ = await_(1.5) { windowTitle(pid) == name }
        finish(["trusted": true, "ok": true, "title": windowTitle(pid), "there": windowTitle(pid) == name])
    }
    finish(["trusted": true, "ok": true])

case "words":
    // What the page in front says, as text: a long page's tree is cut before its article. Waits until it has loaded.
    guard arguments.count == 5, let waitMs = Int(arguments[3]), let most = Int(arguments[4]) else { usage() }
    signal(SIGTERM) { _ in stopAsked = 1 }
    AXUIElementSetMessagingTimeout(app, 2)
    func page() -> AXUIElement? {
        var queue: [AXUIElement] = roots(app)[0].map { [$0] } ?? []
        var looked = 0
        while !queue.isEmpty && looked < 600 {
            let e = queue.removeFirst()
            looked += 1
            if (attribute(e, kAXRoleAttribute as String) as String?) == "AXWebArea" { return e }
            queue.append(contentsOf: children(e))
        }
        return nil
    }
    let until = Date().addingTimeInterval(Double(max(0, min(15_000, waitMs))) / 1000)
    var area = page()
    /// A page's address without what does not tell one page from another.
    func place(_ u: URL?) -> String? {
        guard let u, let host = u.host?.lowercased() else { return nil }
        let path = u.path.hasSuffix("/") ? String(u.path.dropLast()) : u.path
        return (host.hasPrefix("www.") ? String(host.dropFirst(4)) : host) + (u.port.map { ":\($0)" } ?? "") + path
    }
    func address(_ e: AXUIElement) -> URL? { (attribute(e, kAXURLAttribute as String) as NSURL?) as URL? }
    /// The page that was just asked for: the one there before it has loaded too, and was read in its place. One that leads
    /// elsewhere is taken as it is after a moment.
    let wanted = place(ProcessInfo.processInfo.environment["FL_UI_HREF"].flatMap { URL(string: $0) })
    let settle = Date().addingTimeInterval(1.5)
    func there(_ e: AXUIElement) -> Bool {
        guard let wanted else { return true }
        return place(address(e)) == wanted || Date() > settle
    }
    func ready() -> Bool { area.map { ((attribute($0, "AXLoaded") as Bool?) ?? true) && !children($0).isEmpty && there($0) } ?? false }
    while !ready() && Date() < until {
        if stopAsked != 0 { exit(143) }
        usleep(100_000)
        area = page()
    }
    guard let web = area else { finish(["trusted": true, "ok": true, "text": "", "loaded": false]) }
    let end = Date().addingTimeInterval(4)
    /// The part that is the article, where the page says which; else the page without its menus.
    var main: AXUIElement? = nil
    var nodesSeen = 0
    func findMain(_ e: AXUIElement, _ depth: Int) {
        nodesSeen += 1
        if main != nil || depth > 12 || nodesSeen > 400 { return }
        if (attribute(e, kAXSubroleAttribute as String) as String?) == "AXLandmarkMain" { main = e; return }
        for kid in children(e) { findMain(kid, depth + 1) }
    }
    findMain(web, 0)
    let beside: Set<String> = ["AXLandmarkNavigation", "AXLandmarkBanner", "AXLandmarkContentInfo", "AXLandmarkSearch"]
    let blocks: Set<String> = ["AXGroup", "AXList", "AXRow", "AXHeading", "AXTable", "AXCell"]
    var said = ""
    var more = false
    func gather(_ e: AXUIElement, _ depth: Int) {
        if said.count >= most || Date() > end || depth > 60 { more = true; return }
        let role = (attribute(e, kAXRoleAttribute as String) as String?) ?? ""
        if role == "AXStaticText" {
            let t = ((attribute(e, kAXValueAttribute as String) as String?) ?? "").split(whereSeparator: { $0.isNewline }).joined(separator: " ")
            if !t.isEmpty { said += t }
            return
        }
        if ["AXTextField", "AXTextArea", "AXComboBox", "AXPopUpButton", "AXButton", "AXMenu"].contains(role) || isSecure(e) { return }
        if beside.contains((attribute(e, kAXSubroleAttribute as String) as String?) ?? "") { return }
        let block = blocks.contains(role)
        if block && !said.isEmpty && !said.hasSuffix("\n") { said += "\n" }
        if role == "AXHeading" { said += "# " }
        for kid in children(e) { gather(kid, depth + 1) }
        if block && !said.hasSuffix("\n") { said += "\n" }
    }
    gather(main ?? web, 0)
    let at = address(web)
    let elsewhere = wanted != nil && place(at) != nil && place(at) != wanted ? at.map { String($0.absoluteString.prefix { $0 != "?" && $0 != "#" }.prefix(200)) } ?? "" : ""
    finish(["trusted": true, "ok": true, "text": String(said.prefix(most)), "more": more || said.count > most, "loaded": ready(), "elsewhere": elsewhere])

case "read":
    // An optional eighth argument: settle for up to that many ms, reading again until two reads agree (after an action).
    guard arguments.count == 7 || arguments.count == 8, let depthLimit = Int(arguments[5]), let nodeLimit = Int(arguments[6]) else { usage() }
    let settleMs = arguments.count == 8 ? max(0, min(5000, Int(arguments[7]) ?? 0)) : 0
    let from = arguments[3]
    let menus = arguments[4] == "1"
    var nodes: [[String: Any]] = []
    var secrets = 0
    var truncated = false
    let perParent = 80 // a long list or table: its first rows, then "more inside"
    // A slow app answers each question within 4 s: the whole read stops in time for the host (20 s), with
    // what it has and `truncated` set.
    let deadline = Date().addingTimeInterval(12)

    // Ids already read (a web dialog read first): the walk of the rest of the window leaves them out.
    var skip = Set<String>()
    // `held`: it stands in a list; `chosen`: that list says that it is selected in it.
    func walk(_ element: AXUIElement, _ id: String, _ depth: Int, _ held: Bool = false, _ chosen: Bool = false) {
        if skip.contains(id) { return }
        if nodes.count >= nodeLimit || Date() > deadline { truncated = true; return }
        let f = facts(element)
        // Never read; only that one is there, which a card may have to say.
        if f.secure { secrets += 1; return }
        let role = roleWord(element, role: f.role, subrole: f.subrole)
        let name = nameOf(f, role: role)
        let kids = f.kids
        let cut = depth >= depthLimit && !kids.isEmpty
        // Which files, rows or messages are selected: read only when a step is weighed (its whole text asked for). A file in an
        // Open panel's columns is a text field or a group of its list, not a row, and has no name of its own (CI 51565536124).
        var selected = chosen
        if valueMax > valueShort, !selected, held || ["row", "cell", "image", "group"].contains(role), let picked: Bool = attribute(element, kAXSelectedAttribute as String) { selected = picked }
        // Anything left out is said: an unnamed group that was cut is shown, with "more inside", so it can be read.
        if !name.isEmpty || shownUnnamed.contains(role) || cut || selected || kids.count > perParent {
            var node: [String: Any] = ["id": id, "role": role, "name": name]
            if let value = role == "date editor" ? heldDate(element) : valueOf(f, role: role), value != name { node["value"] = value }
            if let enabled = f.enabled, !enabled { node["disabled"] = true }
            if let focused = f.focused, focused { node["focused"] = true }
            if cut || kids.count > perParent { node["more"] = true }
            // A web page's file box, which Safari names by the file that is in it.
            if f.subrole == "AXFileUploadButton" { node["file"] = true }
            if selected { node["selected"] = true }
            nodes.append(node)
        }
        if cut { return }
        // A menu bar lists its menus, not every item: a closed menu's items are read only when asked for by id.
        // An open menu in the window (a context menu, a popup's list) is read like the rest.
        if f.role == "AXMenuBarItem" && from == "-" { return }
        // Past the first of a long list, what is selected in it is read too: a file far down a full folder.
        var picked: [AXUIElement] = []
        if valueMax > valueShort, role == "list" { picked = attribute(element, kAXSelectedChildrenAttribute as String) ?? [] }
        if valueMax > valueShort, role == "outline" || role == "table" { picked = attribute(element, kAXSelectedRowsAttribute as String) ?? [] }
        for (index, kid) in kids.enumerated() {
            if index >= perParent && picked.isEmpty { break }
            let chosenHere = picked.contains { CFEqual($0, kid) }
            if index < perParent || chosenHere { walk(kid, "\(id).\(index)", depth + 1, role == "list", chosenHere) }
        }
    }

    var title = ""
    func readOnce() {
        nodes = []
        secrets = 0
        truncated = false
        let all = roots(app)
        title = ""
        if let window = all[0] { title = text(attribute(window, kAXTitleAttribute as String) as String?, max: 200) ?? "" }
        if from != "-" {
            guard let start = resolve(app, from) else { finish(["trusted": true, "error": "gone"]) }
            if start.secure { finish(["trusted": true, "error": "secure"]) }
            walk(start.element, from, 0)
        } else {
            skip = []
            // A web page's open dialog or modal first, whole (within the caps): a long page behind it would use the
            // reading up before the walk reached it (a booking dialog at the end of a long results page).
            if let window = all[0] {
                for (dialog, id) in webDialogs(window) where !skip.contains(id) {
                    walk(dialog, id, 0)
                    skip.insert(id)
                }
            }
            if let window = all[0] { walk(window, "0", 0) }
            if menus, let bar = all[1] { walk(bar, "1", 0) }
        }
    }
    func fingerprint() -> Data { (try? JSONSerialization.data(withJSONObject: ["t": title, "n": nodes], options: [.sortedKeys])) ?? Data() }
    let settleUntil = Date().addingTimeInterval(Double(settleMs) / 1000)
    // Settling after an action, by the app's own events: its accessibility notifications are listened to until none
    // has come for a moment (or the time is up), then the window is read once; again if one came during that read.
    var heard: Settle? = nil
    if settleMs > 0, let settle = Settle(app, pid) {
        heard = settle
        settle.quiet(until: settleUntil)
        repeat {
            let started = Date()
            readOnce()
            settle.pump()
            if settle.last < started || Date() >= settleUntil || Date() >= deadline { break }
            settle.quiet(until: settleUntil)
        } while true
        settle.close()
    } else {
        readOnce()
    }
    // Without the app's events (it sends none, or they cannot be listened to): read again every 120 ms until it
    // reads the same twice, or the time is up.
    if settleMs > 0 && heard == nil {
        var last = fingerprint()
        while Date() < settleUntil && Date() < deadline {
            usleep(120_000)
            readOnce()
            let now = fingerprint()
            if now == last { break }
            last = now
        }
    }
    // Which window this was (its number), for FriedLiver to name it in the next requests.
    let front = roots(app)[0]
    let which: Int? = followedNumber ?? pinnedNow ?? front.flatMap { windowNumber($0) }
    let seen: [String] = ((attribute(app, kAXWindowsAttribute as String) as [AXUIElement]?) ?? []).compactMap { windowNumber($0) }.map { String($0) }
    finish(["trusted": true, "title": title, "nodes": nodes, "secrets": secrets, "truncated": truncated, "window": which.map { String($0) } ?? "", "windows": seen])

case "describe":
    // The id "-" is what has the keyboard focus (for keys: what Return or Space would press).
    guard arguments.count == 4 else { usage() }
    let focusedElement: AXUIElement? = arguments[3] == "-" ? attribute(app, kAXFocusedUIElementAttribute as String) : nil
    if arguments[3] == "-" && focusedElement == nil { finish(["trusted": true, "role": "", "name": "", "secure": false, "disabled": false, "dialog": ""]) }
    guard let found = focusedElement.map({ (element: $0, secure: isSecure($0)) }) ?? resolve(app, arguments[3]) else { finish(["trusted": true, "error": "gone"]) }
    if found.secure { finish(["trusted": true, "secure": true]) }
    let element = found.element
    let role = roleWord(element)
    let enabled: Bool = attribute(element, kAXEnabledAttribute as String) ?? true
    finish(["trusted": true, "role": role, "name": nameOf(element, role: role), "secure": false, "disabled": !enabled, "window": windowIdentity(app), "dialog": dialogQuestion(element), "default": dialogDefault(element)].merging(framed(element)) { $1 }.merging(editedState(app, element)) { a, _ in a })

case "document":
    // The files the app's windows show (AXDocument), for the check after a Save that the file on disk has exactly
    // the name asked for. Paths only; nothing is read from the files.
    guard arguments.count == 3 else { usage() }
    var documents: [String] = []
    for window in (attribute(app, kAXWindowsAttribute as String) as [AXUIElement]?) ?? [] {
        if let raw: String = attribute(window, "AXDocument"), let url = URL(string: raw), url.isFileURL { documents.append(url.path) }
        if documents.count >= 20 { break }
    }
    finish(["trusted": true, "documents": documents])

case "act":
    // An optional sixth argument: the window describe named. Another window in front now means the id is stale.
    guard arguments.count == 5 || arguments.count == 6 else { usage() }
    if arguments.count == 6 && arguments[5] != windowIdentity(app) { finish(["trusted": true, "error": "gone"]) }
    guard let found = resolve(app, arguments[3]) else { finish(["trusted": true, "error": "gone"]) }
    if found.secure { finish(["trusted": true, "error": "secure"]) }
    let element = found.element
    // Brought forward, and a moment for that to take; an app already in front has nothing to wait for.
    if !inBackground && focusedPid() != pid {
        NSRunningApplication(processIdentifier: pid)?.activate(options: [])
        usleep(120_000)
    }
    var result = AXError.failure
    switch arguments[4] {
    case "press":
        // Another way only where the control has not this one: after anything else it may have been pressed, and is not again.
        for action in [kAXPressAction, kAXPickAction, kAXConfirmAction] {
            result = AXUIElementPerformAction(element, action as CFString)
            if result != .actionUnsupported && result != .attributeUnsupported { break }
        }
    case "select":
        // A menu's item that is "selected" is only lit up, and the menu stays open: it is chosen by pressing it.
        let item = (attribute(element, kAXRoleAttribute as String) ?? "") == (kAXMenuItemRole as String)
        result = item ? .failure : AXUIElementSetAttributeValue(element, kAXSelectedAttribute as CFString, kCFBooleanTrue)
        if result != .success { result = AXUIElementPerformAction(element, kAXPressAction as CFString) }
    case "focus":
        result = AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    case "set":
        let value = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) ?? ""
        let role: String = attribute(element, kAXRoleAttribute as String) ?? ""
        if dateRoles.contains(role) && inWebPage(element) {
            if let why = fillDate(element, value, pid) { finish(["trusted": true, "error": why]) }
            finish(["trusted": true, "ok": true])
        }
        if role == "AXPopUpButton" && inWebPage(element) {
            if let why = choose(app, element, value) { finish(["trusted": true, "error": why]) }
            finish(["trusted": true, "ok": true])
        }
        if !inBackground { AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue) }
        result = AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, value as CFString)
    default:
        usage()
    }
    if result == .success { finish(["trusted": true, "ok": true]) }
    // It was there just before: pressed, a button may take its window with it (Send), and then answers nothing or is gone.
    if ["press", "select"].contains(arguments[4]) && (result == .cannotComplete || result == .invalidUIElement) { finish(["trusted": true, "error": "noreply"]) }
    let why: String
    switch result {
    case .actionUnsupported, .attributeUnsupported: why = "that control does not take this action"
    case .cannotComplete: why = "the app did not answer"
    case .invalidUIElement: finish(["trusted": true, "error": "gone"])
    default: why = "the app refused (\(result.rawValue))"
    }
    finish(["trusted": true, "error": why])

case "keys":
    guard arguments.count == 5 else { usage() }
    let codes: [String: CGKeyCode] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15,
        "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29,
        "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "return": 36, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42,
        ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "tab": 48, "space": 49, "`": 50, "delete": 51, "escape": 53,
        "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111,
        "home": 115, "pageup": 116, "forwarddelete": 117, "end": 119, "pagedown": 121, "left": 123, "right": 124, "down": 125, "up": 126,
    ]
    guard let code = codes[arguments[4]] else { finish(["trusted": true, "error": "not a key FriedLiver sends"]) }
    var flags: CGEventFlags = []
    for modifier in arguments[3].split(separator: ",") {
        switch modifier {
        case "cmd": flags.insert(.maskCommand)
        case "ctrl": flags.insert(.maskControl)
        case "alt": flags.insert(.maskAlternate)
        case "shift": flags.insert(.maskShift)
        case "-": break
        default: finish(["trusted": true, "error": "not a modifier FriedLiver sends"])
        }
    }
    guard let running = NSRunningApplication(processIdentifier: pid), !running.isTerminated else { finish(["trusted": true, "error": "gone"]) }
    raisePinned()
    // Brought forward, and a moment for that to take; an app already in front has nothing to wait for. One that does not
    // come to the front gets no keys, and the step says so (a tester saw "Pressed ⌘L in Chrome" with Chrome not running).
    // Escape to the Dock, which never is the app in front, while its menu or Mission Control is open: it goes to the Dock
    // alone, and does nothing but close them (CI 51375172001: refused as "did not come to the front", so both stayed open).
    let closesDock = running.bundleIdentifier == "com.apple.dock" && arguments[4] == "escape" && flags.isEmpty
    // Its menu does not take a key sent to the Dock: the key waited there, and closed what the next click opened (CI
    // 51473352276: the Trash's window). The menu is asked to close, and is seen to be closed, before this says so.
    if closesDock, let menu = dockMenu(app) {
        AXUIElementPerformAction(menu, kAXCancelAction as CFString)
        for _ in 0..<20 {
            if dockMenu(app) == nil { finish(["trusted": true, "ok": true]) }
            usleep(50_000)
        }
        finish(["trusted": true, "error": "the Dock's menu did not close"])
    }
    if !isFront(pid) && !closesDock {
        running.activate(options: [])
        usleep(200_000)
        guard bringToFront(app, pid) else { finish(["trusted": true, "error": notInFront()]) }
    }
    let source = CGEventSource(stateID: .combinedSessionState)
    guard let down = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: false) else { finish(["trusted": true, "error": "the key could not be made"]) }
    down.flags = flags
    up.flags = flags
    _ = marked(down)
    _ = marked(up)
    // To that app only, never to whatever happens to be in front (a panel it shows through the system, above). Through
    // the system the modifier keys are pressed and let go as a keyboard's are, so none stays down for what comes next.
    let system = throughSystem(app, pid)
    let modifierKeys: [(CGEventFlags, CGKeyCode)] = [(.maskCommand, 55), (.maskShift, 56), (.maskAlternate, 58), (.maskControl, 59)]
    var held: CGEventFlags = []
    let writes = (arguments[4].count == 1 || arguments[4] == "space") && !flags.contains(.maskCommand) && !flags.contains(.maskControl)
    /// Looked at just before the key: another app has the keyboard, or a password prompt. In a password field of the app's
    /// own a key that writes nothing (Escape, ⌘W) is still sent.
    func keyLost() -> Bool {
        if system && focusedPid() != pid { return true }
        if !IsSecureEventInputEnabled() { return false }
        let own: AXUIElement? = attribute(app, kAXFocusedUIElementAttribute as String)
        if let element = own, isSecure(element) { return writes }
        return system
    }
    // Stopped by FriedLiver from here on, it still lets the keys go: a few hundredths of a second.
    signal(SIGTERM, SIG_IGN)
    var lost = keyLost()
    if system && !lost {
        for (flag, key) in modifierKeys where flags.contains(flag) {
            held.insert(flag)
            if let e = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: true) { e.flags = held; marked(e).post(tap: .cghidEventTap) }
        }
        lost = keyLost()
    }
    if !lost {
        deliver(down, to: pid, system: system)
        usleep(20_000)
        deliver(up, to: pid, system: system)
    }
    if system {
        for (flag, key) in modifierKeys.reversed() where held.contains(flag) {
            held.remove(flag)
            if let e = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false) { e.flags = held; marked(e).post(tap: .cghidEventTap) }
        }
    }
    signal(SIGTERM, SIG_DFL)
    if lost {
        let secure = system && focusedPid() == pid && IsSecureEventInputEnabled()
        finish(["trusted": true, "error": secure ? "\(SECURE_ENTRY). The key was not sent" : "another app or a password prompt has the keyboard, so the key was not sent"])
    }
    finish(["trusted": true, "ok": true])

case "window":
    guard arguments.count == 3 else { usage() }
    guard let window = frontWindow(pid) else { finish(["trusted": true, "error": "nowindow"]) }
    finish(["trusted": true, "id": window.id, "x": Double(window.frame.minX), "y": Double(window.frame.minY), "width": Double(window.frame.width), "height": Double(window.frame.height), "scale": Double(window.scale)])

case "point":
    guard arguments.count == 5, let x = Int(arguments[3]), let y = Int(arguments[4]) else { usage() }
    guard let window = frontWindow(pid) else { finish(["trusted": true, "error": "nowindow"]) }
    let size: [String: Any] = ["window": window.id, "width": window.pixelWidth, "height": window.pixelHeight, "scale": Double(window.scale)]
    guard let at = screenPoint(window, x, y) else { finish(size.merging(["trusted": true, "error": "outside"]) { $1 }) }
    let found = under(app, at)
    if found.secure { finish(size.merging(["trusted": true, "secure": true]) { $1 }) }
    finish(size.merging(["trusted": true, "role": found.role, "name": found.name, "area": found.area, "secure": false]) { $1 })

case "pointer":
    guard arguments.count == 8, let x = Int(arguments[4]), let y = Int(arguments[5]), let a = Int(arguments[6]), let b = Int(arguments[7]) else { usage() }
    let action = arguments[3]
    guard ["click", "double_click", "right_click", "move", "drag", "scroll", "path"].contains(action) else { usage() }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    var expected: [String: Any]? = nil
    if !input.isEmpty {
        guard let parsed = (try? JSONSerialization.jsonObject(with: input, options: [])) as? [String: Any] else { usage() }
        expected = parsed
    }
    guard frontWindow(pid) != nil else { finish(["trusted": true, "error": "nowindow"]) }
    raisePinned()
    guard bringToFront(app, pid) else { finish(["trusted": true, "error": notInFront()]) }
    // In front now: the window and the point are worked out again, as they are on screen.
    guard let window = frontWindow(pid) else { finish(["trusted": true, "error": "nowindow"]) }
    let size: [String: Any] = ["window": window.id, "width": window.pixelWidth, "height": window.pixelHeight, "scale": Double(window.scale)]
    guard let start = screenPoint(window, x, y) else { finish(size.merging(["trusted": true, "error": "outside"]) { $1 }) }
    var end = start
    if action == "drag" {
        guard let to = screenPoint(window, a, b) else { finish(size.merging(["trusted": true, "error": "outside"]) { $1 }) }
        end = to
    }
    // A drawn stroke: every point inside the window, as screen points.
    var stroke: [CGPoint] = []
    if action == "path" {
        guard let raw = expected?["path"] as? [[Any]], raw.count >= 2, raw.count <= 2000 else { finish(["trusted": true, "error": "not a stroke FriedLiver draws"]) }
        for pair in raw {
            guard pair.count == 2, let px = (pair[0] as? NSNumber)?.intValue, let py = (pair[1] as? NSNumber)?.intValue else { finish(["trusted": true, "error": "not a stroke FriedLiver draws"]) }
            guard let at = screenPoint(window, px, py) else { finish(size.merging(["trusted": true, "error": "outside"]) { $1 }) }
            stroke.append(at)
        }
        end = stroke[stroke.count - 1]
    }
    let found = under(app, start)
    if found.secure { finish(["trusted": true, "error": "secure"]) }
    if (action == "drag" || action == "path") && under(app, end).secure { finish(["trusted": true, "error": "secure"]) }
    if let expected = expected {
        let same = (expected["window"] as? Int) == window.id && (expected["role"] as? String) == found.role && (expected["name"] as? String) == found.name
        if !same { finish(["trusted": true, "error": "changed"]) }
    }
    // Never through to another app: what is on top at the point (and where a drag ends) must be this app's.
    // A stroke is checked at every 5th point and its ends (the system-wide hit test is slow; windows are rectangles).
    let spots: [CGPoint] = action == "drag" ? [start, end] : action == "path" ? stroke.enumerated().filter { $0.offset % 5 == 0 || $0.offset == stroke.count - 1 }.map { $0.element } : [start]
    for spot in spots {
        if let owner = ownerAt(spot), owner != pid {
            finish(["trusted": true, "error": "covered", "by": NSRunningApplication(processIdentifier: owner)?.localizedName ?? ""])
        }
    }
    // Modifier keys held for this action only (shift+click, option+drag): checked before anything is pressed, down
    // just before it, and let go just after it in reverse order, before this helper answers.
    var hold: [(String, CGEventFlags, CGKeyCode)] = []
    if let names = expected?["hold"] as? [String] {
        for name in names {
            guard let key = modifierCodes.first(where: { $0.0 == name }), !hold.contains(where: { $0.0 == name }) else { finish(["trusted": true, "error": "not a modifier FriedLiver sends"]) }
            hold.append(key)
        }
    }
    holdKeys(hold, down: true)
    var posted = mouse(.mouseMoved, start)
    usleep(60_000)
    switch action {
    case "click":
        posted = posted && press(.leftMouseDown, .leftMouseUp, start, .left, clicks: 1)
    case "double_click":
        // The second press says it is the second (click state 2): that is what makes it a double click.
        posted = posted && press(.leftMouseDown, .leftMouseUp, start, .left, clicks: 1)
        usleep(80_000)
        posted = posted && press(.leftMouseDown, .leftMouseUp, start, .left, clicks: 2)
    case "right_click":
        posted = posted && press(.rightMouseDown, .rightMouseUp, start, .right, clicks: 1)
    case "drag":
        posted = posted && mouse(.leftMouseDown, start)
        usleep(100_000)
        let steps = 16
        for step in 1...steps where posted {
            let t = CGFloat(step) / CGFloat(steps)
            posted = mouse(.leftMouseDragged, CGPoint(x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t))
            usleep(16_000)
        }
        usleep(80_000)
        // Let go even when a step failed: a button left down would stay down.
        posted = mouse(.leftMouseUp, end) && posted
    case "scroll":
        posted = posted && scroll(start, dx: max(-50, min(50, a)), dy: max(-50, min(50, b)))
    case "path":
        posted = posted && mouse(.leftMouseDown, start)
        usleep(60_000)
        for point in stroke.dropFirst() where posted {
            posted = mouse(.leftMouseDragged, point)
            usleep(4_000)
        }
        usleep(60_000)
        // Let go even when a step failed: a button left down would stay down.
        posted = mouse(.leftMouseUp, end) && posted
    default:
        break
    }
    usleep(60_000)
    holdKeys(hold, down: false)
    if !posted { finish(["trusted": true, "error": "the mouse event could not be made"]) }
    finish(size.merging(["trusted": true, "ok": true]) { $1 })

case "release":
    // After a pointer step that was cut off part way (this helper was stopped between a key's down and its up): the
    // keys that step held ("shift,alt"), and the left button after a drag or a stroke ("1"), are let go if they are
    // down now. Nothing else: a key or a drag of the person's own is left as it is.
    let state = CGEventSourceStateID.combinedSessionState
    let names = arguments.count > 3 ? arguments[3].split(separator: ",").map(String.init) : []
    let down = modifierCodes.filter { names.contains($0.0) && CGEventSource.flagsState(state).contains($0.1) }
    heldFlags = down.reduce(CGEventFlags()) { flags, key in flags.union(key.1) }
    holdKeys(down, down: false)
    if arguments.count > 4 && arguments[4] == "1" && CGEventSource.buttonState(state, button: .left) {
        mouse(.leftMouseUp, CGEvent(source: nil)?.location ?? .zero)
    }
    finish(["trusted": true, "ok": true])

case "arrange":
    guard arguments.count == 4 else { usage() }
    let op = arguments[3]
    guard ["tile_left", "tile_right", "tile_top_left", "tile_top_right", "tile_bottom_left", "tile_bottom_right", "full_screen", "maximize", "restore", "minimize", "frame"].contains(op) else { usage() }
    AXUIElementSetMessagingTimeout(app, 3)
    /// The main window, else the focused one, else the first standard window (a minimized one has no main), else one in
    /// the Dock whatever kind it says it is.
    func target() -> AXUIElement? {
        if let main: AXUIElement = attribute(app, kAXMainWindowAttribute as String) { return main }
        if let focused: AXUIElement = attribute(app, kAXFocusedWindowAttribute as String) { return focused }
        let all: [AXUIElement] = attribute(app, kAXWindowsAttribute as String) ?? []
        let standard = all.first { el -> Bool in
            let sub: String? = attribute(el, kAXSubroleAttribute as String)
            return sub == (kAXStandardWindowSubrole as String)
        }
        return standard ?? all.first { el -> Bool in
            let docked: Bool? = attribute(el, kAXMinimizedAttribute as String)
            return docked ?? false
        }
    }
    // An app just hidden or minimized may list no window for a moment.
    var found = target()
    for _ in 0..<10 where found == nil { usleep(100_000); found = target() }
    guard let win = found else {
        let all: [AXUIElement] = attribute(app, kAXWindowsAttribute as String) ?? []
        let kinds = all.map { el -> String in (attribute(el, kAXSubroleAttribute as String) as String?) ?? "?" }
        finish(["trusted": true, "error": "nowindow", "windows": "\(all.count) \(kinds.joined(separator: ","))"])
    }
    func flag(_ name: String) -> Bool {
        let on: Bool? = attribute(win, name)
        return on ?? false
    }
    func set(_ name: String, _ on: Bool) { AXUIElementSetAttributeValue(win, name as CFString, on ? kCFBooleanTrue : kCFBooleanFalse) }
    /// Waits (at most `seconds`) for a flag to read `on`: full screen animates.
    func waitFor(_ name: String, _ on: Bool, _ seconds: Double) { for _ in 0..<Int(seconds * 10) where flag(name) != on { usleep(100_000) } }
    func frame() -> CGRect {
        var origin = CGPoint.zero
        var extent = CGSize.zero
        if let v: AXValue = attribute(win, kAXPositionAttribute as String) { AXValueGetValue(v, .cgPoint, &origin) }
        if let v: AXValue = attribute(win, kAXSizeAttribute as String) { AXValueGetValue(v, .cgSize, &extent) }
        return CGRect(origin: origin, size: extent)
    }
    /// Screens in Accessibility's coordinates: top-left origin at the top of the first screen.
    let top = NSScreen.screens.first?.frame.maxY ?? 0
    func flipped(_ r: CGRect) -> CGRect { CGRect(x: r.minX, y: top - r.maxY, width: r.width, height: r.height) }
    func screen() -> NSScreen? {
        let f = frame()
        let mid = CGPoint(x: f.midX, y: f.midY)
        return NSScreen.screens.first { flipped($0.frame).contains(mid) } ?? NSScreen.main ?? NSScreen.screens.first
    }
    func place(_ r: CGRect) {
        var origin = r.origin
        var extent = r.size
        guard let p = AXValueCreate(.cgPoint, &origin), let z = AXValueCreate(.cgSize, &extent) else { return }
        // Some apps (Chrome) settle their own bounds a moment later: placed again until it holds, a few times at most.
        for _ in 0..<4 {
            AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, p)
            AXUIElementSetAttributeValue(win, kAXSizeAttribute as CFString, z)
            // Again: a window that could not grow where it was is moved and then grows.
            AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, p)
            AXUIElementSetAttributeValue(win, kAXSizeAttribute as CFString, z)
            usleep(400_000)
            let now = frame()
            if abs(now.minX - r.minX) <= 8 && abs(now.minY - r.minY) <= 8 && abs(now.width - r.width) <= 24 { return }
        }
    }
    func state() -> [String: Any] {
        let f = frame()
        let v = screen().map { flipped($0.visibleFrame) } ?? .zero
        return ["trusted": true, "ok": true, "x": Double(f.minX), "y": Double(f.minY), "width": Double(f.width), "height": Double(f.height),
                "screen": ["x": Double(v.minX), "y": Double(v.minY), "width": Double(v.width), "height": Double(v.height)],
                "fullScreen": flag("AXFullScreen"), "minimized": flag(kAXMinimizedAttribute as String)]
    }
    if op == "frame" { finish(state()) }
    // Out of the Dock, and out of full screen, before it is placed (a full-screen window has its own Space).
    if op != "minimize" && flag(kAXMinimizedAttribute as String) { set(kAXMinimizedAttribute as String, false); waitFor(kAXMinimizedAttribute as String, false, 2) }
    if op != "full_screen" && flag("AXFullScreen") { set("AXFullScreen", false); waitFor("AXFullScreen", false, 3); usleep(700_000) }
    let visible = screen().map { flipped($0.visibleFrame) } ?? .zero
    switch op {
    case "tile_left": place(CGRect(x: visible.minX, y: visible.minY, width: (visible.width / 2).rounded(.down), height: visible.height))
    case "tile_right":
        let half = (visible.width / 2).rounded(.down)
        place(CGRect(x: visible.maxX - half, y: visible.minY, width: half, height: visible.height))
    case "tile_top_left", "tile_top_right", "tile_bottom_left", "tile_bottom_right":
        // A quarter of the visible frame (flipped: y grows downwards, minY is the top).
        let w = (visible.width / 2).rounded(.down), h = (visible.height / 2).rounded(.down)
        let x = op.hasSuffix("left") ? visible.minX : visible.maxX - w
        let y = op.hasPrefix("tile_top") ? visible.minY : visible.maxY - h
        place(CGRect(x: x, y: y, width: w, height: h))
    case "maximize": place(visible)
    case "full_screen": set("AXFullScreen", true); waitFor("AXFullScreen", true, 4); usleep(700_000)
    case "minimize":
        // It is down when the window server shows it no more, whatever the app says of it.
        let number = windowNumber(win)
        // With Stage Manager on it stays on the screen, as a small picture at the side: put away all the same.
        let full = frame()
        func down() -> Bool {
            guard let n = number else { return flag(kAXMinimizedAttribute as String) }
            guard let shown = windowsInOrder().first(where: { $0.number == n })?.frame else { return true }
            return full.width > 0 && shown.width < full.width * 0.4 && shown.height < full.height * 0.4
        }
        set(kAXMinimizedAttribute as String, true)
        if !await_(1.2, down), let button: AXUIElement = attribute(win, kAXMinimizeButtonAttribute as String) {
            // Some windows take it only from their own minimize button, or from the app's shortcut.
            AXUIElementPerformAction(button, kAXPressAction as CFString)
            _ = await_(1.2, down)
        }
        if !down() && isFront(pid) { tapKey(46, .maskCommand, to: pid) }
        let isDown = await_(1.2, down)
        var last = state()
        last["minimized"] = isDown
        finish(last)
    default: break // restore: out of the Dock and full screen, above
    }
    usleep(250_000)
    finish(state())

case "focused":
    guard arguments.count == 3 else { usage() }
    guard let element: AXUIElement = attribute(app, kAXFocusedUIElementAttribute as String) else { finish(["trusted": true, "none": true]) }
    if isSecure(element) { finish(["trusted": true, "secure": true]) }
    let role = roleWord(element)
    finish(["trusted": true, "role": role, "name": nameOf(element, role: role), "secure": false].merging(framed(element)) { $1 })

case "watch":
    // Listen only: nothing is changed or held back. Lines are flushed at once; a burst of movement is one line.
    guard arguments.count >= 3 else { usage() }
    let watcher = Watcher()
    // FriedLiver's own processes, after its pid: input into their windows is not the person taking over.
    watcher.own = Set(arguments.dropFirst(3).compactMap { Int32($0) }.filter { $0 > 0 })
    let kinds: [CGEventType] = [.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .scrollWheel, .keyDown]
    let mask = kinds.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << CGEventMask($1.rawValue)) }
    let callback: CGEventTapCallBack = { _, type, event, info in
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput { return Unmanaged.passUnretained(event) }
        if event.getIntegerValueField(.eventSourceUserData) == FL_MARK { return Unmanaged.passUnretained(event) }
        if let info = info { Unmanaged<Watcher>.fromOpaque(info).takeUnretainedValue().saw(type, event) }
        return Unmanaged.passUnretained(event)
    }
    guard let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: callback, userInfo: Unmanaged.passRetained(watcher).toOpaque()) else {
        finish(["trusted": true, "error": "the input could not be watched"])
    }
    CFRunLoopAddSource(CFRunLoopGetCurrent(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)
    // Until FriedLiver closes standard input (or goes away).
    Thread.detachNewThread {
        _ = FileHandle.standardInput.readDataToEndOfFile()
        exit(0)
    }
    watcher.say("ready")
    CFRunLoopRun()
    exit(0)

case "type":
    guard arguments.count == 3 else { usage() }
    let value = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) ?? ""
    if value.isEmpty { finish(["trusted": true, "error": "nothing to type"]) }
    raisePinned()
    guard bringToFront(app, pid) else { finish(["trusted": true, "error": notInFront()]) }
    // Checked again in front: focus may have moved to a password field.
    let target: AXUIElement? = attribute(app, kAXFocusedUIElementAttribute as String)
    if let element = target, isSecure(element) { finish(["trusted": true, "error": "secure"]) }
    // Only into something that takes text: with nothing focused, or a button or a window focused, the keys would go
    // nowhere and "Typed 65 characters" would not be true (a tester saw it with an iCloud sheet up).
    guard let focused = target, takesText(focused) else {
        // Which kind of control has the keyboard instead, so that a refusal that is wrong can be told from one that is right.
        finish(["trusted": true, "error": "notext", "on": (target.map { roleWord($0) } ?? "nothing") + movedFirst])
    }
    // Where the field says what it holds (never a password field, refused above): what it should hold after, to check.
    let kind: String = attribute(focused, kAXRoleAttribute as String) ?? ""
    let expected: TypedField? = kind != "AXTextArea" && value.contains("\n") ? nil : typedField(focused, value)
    let late = inWebPage(focused)
    let system = throughSystem(app, pid)
    signal(SIGTERM) { _ in stopAsked = 1 }
    if !typeText(value, to: pid, system: system) {
        guard let why = typingLost else { finish(["trusted": true, "error": "the key events could not be made", "typed": typedCount, "of": value.count]) }
        finish(["trusted": true, "error": "\(why), so typing stopped after \(typedCount) of \(value.count) characters: the text is not all typed\(panelWayName())", "typed": typedCount, "of": value.count])
    }
    // Checked after too: an app that lost the keyboard while the text was sent may not have it all. Not when the text
    // ends with Return: what Return did (a page opened from the address bar, a form sent, a window opened) can take the
    // front by itself once the text is all in (CI: Chrome's address bar with "file:///…/tictactoe.html" and Return).
    guard hasKeyboard(pid, system: system) || value.hasSuffix("\n") || value.hasSuffix("\r") else { finish(["trusted": true, "error": "its window left the front while typing: the text may not all have arrived", "typed": value.count, "of": value.count]) }
    if let want = expected, let element = target {
        // Read back: what did not arrive is typed once more (CI: TextEdit kept "Replaced" and lost " typed by pointer"),
        // then it must match, or the step fails. Never a silent success with text missing.
        usleep(late ? 100_000 : 300_000)
        var missing: String? = late || value.contains("\n") ? nil : missingPart(element, want)
        if let rest = missing, !rest.isEmpty {
            if !typeText(rest, to: pid, system: system) || !hasKeyboard(pid, system: system) { finish(["trusted": true, "error": "the text did not all arrive, and typing the rest failed", "typed": max(0, value.count - rest.count), "of": value.count]) }
            usleep(300_000)
            missing = missingPart(element, want)
        }
        // nil: something else is there (a character lost in the middle, a completion, formatting): FriedLiver judges that.
        if let rest = missing, !rest.isEmpty { finish(["trusted": true, "error": "the text did not all arrive: \(rest.count) characters are missing at the end", "typed": max(0, value.count - rest.count), "of": value.count]) }
        // Gone once typed (a field that closed, a search that moved on): nothing left to read.
        let there: String? = attribute(element, kAXValueAttribute as String)
        // `editable`: it is written in, though its kind does not say so (a page's own editor), or it only has the keyboard.
        let writable = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(kind) || (attribute(focused, "AXEditableAncestor") as AXUIElement?) != nil
        if there != nil { finish(["trusted": true, "ok": true, "editable": writable].merging(readBack(element, want, late: late)) { $1 }) }
    }
    finish(["trusted": true, "ok": true])

default:
    usage()
}
