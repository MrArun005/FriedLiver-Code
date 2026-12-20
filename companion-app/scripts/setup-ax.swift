// The Companion's setup window, as a screen reader or a person's clicks see it (Accessibility): used by
// scripts/setup-check.sh only.
//   swift scripts/setup-ax.swift <pid> windows          the app's on-screen windows (CGWindowList: title, size)
//   swift scripts/setup-ax.swift <pid> list             "trusted" or not, then every titled control in "Set Up Maya"
//   swift scripts/setup-ax.swift <pid> press <title>    presses the button or checkbox with that title there (AXPress)
import ApplicationServices
import CoreGraphics
import Foundation

let args = CommandLine.arguments
guard args.count >= 3, let pid = pid_t(args[1]) else { exit(2) }

if args[2] == "windows" {
    let all = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? []
    for w in all where (w[kCGWindowOwnerPID as String] as? Int32) == pid {
        let b = w[kCGWindowBounds as String] as? [String: Double] ?? [:]
        print("window \"\(w[kCGWindowName as String] as? String ?? "")\" \(Int(b["Width"] ?? 0))x\(Int(b["Height"] ?? 0)) layer \(w[kCGWindowLayer as String] as? Int ?? -1)")
    }
    exit(0)
}

print(AXIsProcessTrusted() ? "trusted" : "not trusted")
let app = AXUIElementCreateApplication(pid)
func value(_ e: AXUIElement, _ attr: String) -> AnyObject? {
    var v: AnyObject?
    return AXUIElementCopyAttributeValue(e, attr as CFString, &v) == .success ? v : nil
}
func children(_ e: AXUIElement) -> [AXUIElement] { (value(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] }
func title(_ e: AXUIElement) -> String { (value(e, kAXTitleAttribute) as? String) ?? (value(e, kAXValueAttribute) as? String) ?? (value(e, kAXDescriptionAttribute) as? String) ?? "" }

var window: AXUIElement?
for _ in 0..<20 {
    window = ((value(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []).first { title($0) == "Set Up Maya" }
    if window != nil { break }
    usleep(500_000)
}
guard let window else { print("no window"); exit(0) }

var found: [(String, String, AXUIElement)] = []
func walk(_ e: AXUIElement, _ depth: Int) {
    guard depth < 12 else { return }
    let role = (value(e, kAXRoleAttribute) as? String) ?? ""
    let t = title(e)
    if !t.isEmpty { found.append((role, t, e)) }
    children(e).forEach { walk($0, depth + 1) }
}
walk(window, 0)
if args[2] == "list" {
    for (role, t, _) in found { print("\(role) \(t)") }
} else if args[2] == "press", args.count >= 4 {
    let want = args[3]
    // A character tile is titled with its name (and ", chosen" in its label once picked); Only Maya is a checkbox.
    guard let hit = found.first(where: { ($0.0 == kAXButtonRole as String || $0.0 == kAXCheckBoxRole as String) && $0.1 == want }) else { print("no button \(want)"); exit(0) }
    print(AXUIElementPerformAction(hit.2, kAXPressAction as CFString) == .success ? "pressed \(want)" : "could not press \(want)")
}
