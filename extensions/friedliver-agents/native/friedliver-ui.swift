// friedliver-ui: reads and uses the controls in another app's front window through the macOS
// Accessibility API, for the system_ui_* tools (src/host/system.ts; docs/APP-CONTROL-PLAN.md).
//
//   friedliver-ui read <pid> <from id | -> <menus 0|1> <depth> <max nodes>
//   friedliver-ui describe <pid> <id>
//   friedliver-ui act <pid> <id> press|select|focus
//   friedliver-ui act <pid> <id> set          (the new text on standard input)
//   friedliver-ui keys <pid> <mods, comma separated | -> <key>
//
// One line of JSON on standard output, always; exit 0 unless the arguments are wrong. A control's id is
// its path from the root, child by child: "0" is the front window, "1" the menu bar, "0.3.1" the second
// child of the fourth child of the window. Password fields are never described, read or filled.
// It decides nothing: FriedLiver asks the user before it runs this, and names what it will press.

import AppKit
import ApplicationServices

func finish(_ object: [String: Any]) -> Never {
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

func isSecure(_ element: AXUIElement) -> Bool {
    let role: String = attribute(element, kAXRoleAttribute as String) ?? ""
    let subrole: String = attribute(element, kAXSubroleAttribute as String) ?? ""
    return role == "AXSecureTextField" || subrole == "AXSecureTextField"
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
]

func roleWord(_ element: AXUIElement) -> String {
    let role: String = attribute(element, kAXRoleAttribute as String) ?? ""
    let subrole: String = attribute(element, kAXSubroleAttribute as String) ?? ""
    if subrole == "AXSearchField" { return "search field" }
    if subrole == "AXSwitch" || subrole == "AXToggle" { return "switch" }
    if let word = roleWords[role] { return word }
    return role.hasPrefix("AX") ? String(role.dropFirst(2)).lowercased() : (role.isEmpty ? "control" : role.lowercased())
}

/// What a person would call it: its title, else its description, else the label that names it.
func nameOf(_ element: AXUIElement, role: String) -> String {
    if let title = text(attribute(element, kAXTitleAttribute as String) as String?, max: 160) { return title }
    if let description = text(attribute(element, kAXDescriptionAttribute as String) as String?, max: 160) { return description }
    if let label: AXUIElement = attribute(element, kAXTitleUIElementAttribute as String),
       let value = text(attribute(label, kAXValueAttribute as String) as String?, max: 160) { return value }
    if role == "text" || role == "heading" || role == "link", let value = text(attribute(element, kAXValueAttribute as String) as String?, max: 160) { return value }
    if let placeholder = text(attribute(element, kAXPlaceholderValueAttribute as String) as String?, max: 160) { return placeholder }
    // A window's own buttons have no title: their kind says what they are.
    let subrole: String = attribute(element, kAXSubroleAttribute as String) ?? ""
    switch subrole {
    case "AXCloseButton": return "Close window"
    case "AXMinimizeButton": return "Minimize window"
    case "AXZoomButton", "AXFullScreenButton": return "Zoom window"
    default: return ""
    }
}

func valueOf(_ element: AXUIElement, role: String) -> String? {
    switch role {
    case "text", "heading", "link", "button", "menu item", "menu", "image", "group", "window": return nil
    case "checkbox", "switch", "radio button":
        if let number: NSNumber = attribute(element, kAXValueAttribute as String) { return number.intValue != 0 ? "on" : "off" }
        return nil
    default:
        if let string = text(attribute(element, kAXValueAttribute as String) as String?, max: 300) { return string }
        if let number: NSNumber = attribute(element, kAXValueAttribute as String) { return number.stringValue }
        return nil
    }
}

/// Roles worth a line of their own even without a name; a group or a scroll area is only shown when named.
let shownUnnamed: Set<String> = ["button", "text field", "text area", "search field", "checkbox", "switch", "radio button", "popup", "menu button", "slider", "combo box", "tab", "tabs", "stepper", "web page", "row", "table", "list", "outline", "toolbar", "sheet", "window", "menu bar"]

func roots(_ app: AXUIElement) -> [AXUIElement?] {
    var window: AXUIElement? = attribute(app, kAXFocusedWindowAttribute as String)
    if window == nil { window = attribute(app, kAXMainWindowAttribute as String) }
    if window == nil { window = (attribute(app, kAXWindowsAttribute as String) as [AXUIElement]?)?.first }
    let menuBar: AXUIElement? = attribute(app, kAXMenuBarAttribute as String)
    return [window, menuBar]
}

/// The control an id names, or nil when the window has changed under it.
func resolve(_ app: AXUIElement, _ id: String) -> AXUIElement? {
    let parts = id.split(separator: ".").compactMap { Int($0) }
    guard let first = parts.first, first < 2, parts.count == id.split(separator: ".").count, var element = roots(app)[first] else { return nil }
    for index in parts.dropFirst() {
        let kids = children(element)
        guard index >= 0, index < kids.count else { return nil }
        element = kids[index]
    }
    return element
}

let arguments = CommandLine.arguments
guard arguments.count >= 3, let pid = pid_t(arguments[2]), pid > 0 else { usage() }
let command = arguments[1]

// Asked for once by macOS itself (System Settings → Privacy & Security → Accessibility); until then, nothing.
let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: command == "read"] as CFDictionary
guard AXIsProcessTrustedWithOptions(prompt) else { finish(["trusted": false]) }

let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 4)
// Electron and Chromium apps build their tree only when an assistive tool asks.
AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)

switch command {
case "read":
    guard arguments.count == 7, let depthLimit = Int(arguments[5]), let nodeLimit = Int(arguments[6]) else { usage() }
    let from = arguments[3]
    let menus = arguments[4] == "1"
    var nodes: [[String: Any]] = []
    var truncated = false
    let perParent = 80 // a long list or table: its first rows, then "more inside"

    func walk(_ element: AXUIElement, _ id: String, _ depth: Int) {
        if nodes.count >= nodeLimit { truncated = true; return }
        if isSecure(element) { return }
        let role = roleWord(element)
        let name = nameOf(element, role: role)
        let kids = children(element)
        let cut = depth >= depthLimit && !kids.isEmpty
        if !name.isEmpty || shownUnnamed.contains(role) {
            var node: [String: Any] = ["id": id, "role": role, "name": name]
            if let value = valueOf(element, role: role), value != name { node["value"] = value }
            if let enabled: Bool = attribute(element, kAXEnabledAttribute as String), !enabled { node["disabled"] = true }
            if let focused: Bool = attribute(element, kAXFocusedAttribute as String), focused { node["focused"] = true }
            if cut || kids.count > perParent { node["more"] = true }
            nodes.append(node)
        }
        if cut { return }
        // A closed menu's items are read only when asked for by id: a menu bar lists its menus, not every item.
        if role == "menu" && depth > 0 && from == "-" { return }
        for (index, kid) in kids.prefix(perParent).enumerated() { walk(kid, "\(id).\(index)", depth + 1) }
    }

    let all = roots(app)
    var title = ""
    if let window = all[0] { title = text(attribute(window, kAXTitleAttribute as String) as String?, max: 200) ?? "" }
    if from != "-" {
        guard let start = resolve(app, from) else { finish(["trusted": true, "error": "gone"]) }
        walk(start, from, 0)
    } else {
        if let window = all[0] { walk(window, "0", 0) }
        if menus, let bar = all[1] { walk(bar, "1", 0) }
    }
    finish(["trusted": true, "title": title, "nodes": nodes, "truncated": truncated])

case "describe":
    guard arguments.count == 4 else { usage() }
    guard let element = resolve(app, arguments[3]) else { finish(["trusted": true, "error": "gone"]) }
    if isSecure(element) { finish(["trusted": true, "secure": true]) }
    let role = roleWord(element)
    let enabled: Bool = attribute(element, kAXEnabledAttribute as String) ?? true
    finish(["trusted": true, "role": role, "name": nameOf(element, role: role), "secure": false, "disabled": !enabled])

case "act":
    guard arguments.count == 5 else { usage() }
    guard let element = resolve(app, arguments[3]) else { finish(["trusted": true, "error": "gone"]) }
    if isSecure(element) { finish(["trusted": true, "error": "secure"]) }
    NSRunningApplication(processIdentifier: pid)?.activate(options: [])
    usleep(120_000)
    var result = AXError.failure
    switch arguments[4] {
    case "press":
        result = AXUIElementPerformAction(element, kAXPressAction as CFString)
        if result != .success { result = AXUIElementPerformAction(element, kAXPickAction as CFString) }
        if result != .success { result = AXUIElementPerformAction(element, kAXConfirmAction as CFString) }
    case "select":
        result = AXUIElementSetAttributeValue(element, kAXSelectedAttribute as CFString, kCFBooleanTrue)
        if result != .success { result = AXUIElementPerformAction(element, kAXPressAction as CFString) }
    case "focus":
        result = AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    case "set":
        let value = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) ?? ""
        AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        result = AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, value as CFString)
    default:
        usage()
    }
    if result == .success { finish(["trusted": true, "ok": true]) }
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
    guard let running = NSRunningApplication(processIdentifier: pid) else { finish(["trusted": true, "error": "gone"]) }
    running.activate(options: [])
    usleep(200_000)
    let source = CGEventSource(stateID: .combinedSessionState)
    guard let down = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: false) else { finish(["trusted": true, "error": "the key could not be made"]) }
    down.flags = flags
    up.flags = flags
    // To that app only, never to whatever happens to be in front.
    down.postToPid(pid)
    usleep(20_000)
    up.postToPid(pid)
    finish(["trusted": true, "ok": true])

default:
    usage()
}
