// friedliver-screen: the whole desktop, for what is outside one app's window (the Dock, the menu bar extras,
// notifications, the space between windows) and for apps that draw their own interface (OCR). Beside
// friedliver-ui; used by src/host/screen.ts (docs/ACTION-COVERAGE.md).
//
//   friedliver-screen apps                                       the regular apps and the on-screen windows
//   friedliver-screen displays                                   each display: frame in points, scale, pixels
//   friedliver-screen shot <dir> <exclude pids, comma separated | ->
//       one PNG a display (display-<n>.png in <dir>), the windows of the excluded processes (FriedLiver's own, its
//       overlay) left out; "excluded": false when macOS would not take a picture without them
//   friedliver-screen point <display> <x> <y> <exclude>          what is under that pixel of that display's PNG:
//       its owner (pid, app name), role and name as friedliver-ui names them
//   friedliver-screen pointer <action> <display> <x> <y> <to display> <a> <b> <exclude>
//       click|double_click|right_click|move, drag (to <a> <b> on <to display>: from one app to another), scroll
//       (<a> <b>: dx dy lines). Standard input: {"pid","role","name","endPid","endRole","endName"} as point named
//       them; if anything differs now, nothing happens.
//   friedliver-screen here                                       where the pointer is: its display, and x, y in
//       pixels of that display's PNG (as point takes them); nothing is moved or pressed
//   friedliver-screen hotkey spotlight|lock_screen|sleep_computer|mission_control|app_windows|space_left|space_right
//       cmd+space, ctrl+up, ctrl+down, ctrl+left, ctrl+right, to the system (nothing else)
//   friedliver-screen ocr <pid> <png of its front window>         text lines read from that screenshot, in its
//       pixels, with password fields blacked out first
//
// One line of JSON, always; exit 0 unless the arguments are wrong. Never: a point over a password field, over
// FriedLiver's own windows (the excluded pids), or over the processes that draw macOS's security and privacy
// prompts. It decides nothing: FriedLiver asks the person before it runs this.

import AVFoundation
import AppKit
import ApplicationServices
import PDFKit
import Vision

func finish(_ object: [String: Any]) -> Never {
    let data = (try? JSONSerialization.data(withJSONObject: object, options: [])) ?? Data("{}".utf8)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data("\n".utf8))
    exit(0)
}

func usage() -> Never {
    FileHandle.standardError.write(Data("usage: friedliver-screen displays|shot|point|pointer|ocr …\n".utf8))
    exit(2)
}

func attribute<T>(_ element: AXUIElement, _ name: String) -> T? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success, let found = value else { return nil }
    return found as? T
}

func children(_ element: AXUIElement) -> [AXUIElement] { attribute(element, kAXChildrenAttribute as String) ?? [] }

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
    "AXTab": "tab", "AXSwitch": "switch", "AXToggle": "switch", "AXDockItem": "dock item",
]

func roleWord(_ element: AXUIElement) -> String {
    let role: String = attribute(element, kAXRoleAttribute as String) ?? ""
    let subrole: String = attribute(element, kAXSubroleAttribute as String) ?? ""
    if subrole == "AXSearchField" { return "search field" }
    if subrole == "AXSwitch" || subrole == "AXToggle" { return "switch" }
    if subrole == "AXMenuExtra" { return "menu extra" }
    if role == "AXWindow" && (subrole == "AXDialog" || subrole == "AXSystemDialog") { return "dialog" }
    if let word = roleWords[role] { return word }
    return role.hasPrefix("AX") ? String(role.dropFirst(2)).lowercased() : (role.isEmpty ? "control" : role.lowercased())
}

func nameOf(_ element: AXUIElement, role: String) -> String {
    if let title = text(attribute(element, kAXTitleAttribute as String) as String?, max: 160) { return title }
    if let description = text(attribute(element, kAXDescriptionAttribute as String) as String?, max: 160) { return description }
    if role == "text" || role == "heading" || role == "link", let value = text(attribute(element, kAXValueAttribute as String) as String?, max: 160) { return value }
    if let help = text(attribute(element, kAXHelpAttribute as String) as String?, max: 160) { return help }
    return ""
}

let pointable: Set<String> = ["button", "link", "checkbox", "radio button", "popup", "menu button", "menu item", "menu", "tab", "row", "cell", "switch", "disclosure", "combo box", "text field", "search field", "text area", "slider", "stepper", "dock item", "menu extra"]

/// The processes that draw macOS's own security and privacy prompts (a password for an admin task, Touch ID, "allow
/// this app to control your computer"): the person answers those; a point over them is refused.
let osPrompts: Set<String> = ["com.apple.SecurityAgent", "com.apple.coreautha", "com.apple.CoreAuthUI", "com.apple.UserNotificationCenter",
                              "com.apple.accessibility.universalAccessAuthWarn", "com.apple.loginwindow", "com.apple.ScreenSaver.Engine",
                              "com.apple.LocalAuthentication.UIAgent", "com.apple.TCC", "com.apple.tccd"]
let osPromptNames: Set<String> = ["SecurityAgent", "coreautha", "CoreAuthUI", "UserNotificationCenter", "universalAccessAuthWarn", "loginwindow", "ScreenSaverEngine", "LocalAuthenticationRemoteService"]

func isPrompt(_ pid: pid_t) -> Bool {
    guard let app = NSRunningApplication(processIdentifier: pid) else { return false }
    if let id = app.bundleIdentifier, osPrompts.contains(id) { return true }
    let exe = app.executableURL?.lastPathComponent ?? ""
    return osPromptNames.contains(exe) || osPromptNames.contains(app.localizedName ?? "")
}

func appName(_ pid: pid_t) -> String {
    guard let app = NSRunningApplication(processIdentifier: pid) else { return "" }
    return app.localizedName ?? app.executableURL?.lastPathComponent ?? ""
}

func parsePids(_ arg: String) -> Set<pid_t> {
    Set(arg.split(separator: ",").compactMap { pid_t($0) })
}

// ---- Displays ----

struct Display {
    let index: Int
    let id: CGDirectDisplayID
    /// In global points, top-left origin (as CGEvent and CGWindowList use).
    let frame: CGRect
    let scale: CGFloat
    var pixelWidth: Int { Int((frame.width * scale).rounded()) }
    var pixelHeight: Int { Int((frame.height * scale).rounded()) }
}

/// The main display first, then the others left to right.
func displays() -> [Display] {
    var count: UInt32 = 0
    guard CGGetActiveDisplayList(0, nil, &count) == .success, count > 0 else { return [] }
    var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
    guard CGGetActiveDisplayList(count, &ids, &count) == .success else { return [] }
    let main = CGMainDisplayID()
    let sorted = ids.prefix(Int(count)).sorted { a, b in
        if a == main { return true }
        if b == main { return false }
        return CGDisplayBounds(a).minX < CGDisplayBounds(b).minX
    }
    return sorted.enumerated().map { index, id in
        var scale: CGFloat = 1
        if let mode = CGDisplayCopyDisplayMode(id), mode.width > 0, mode.pixelWidth > 0 { scale = CGFloat(mode.pixelWidth) / CGFloat(mode.width) }
        return Display(index: index, id: id, frame: CGDisplayBounds(id), scale: scale)
    }
}

func describe(_ d: Display) -> [String: Any] {
    ["index": d.index, "x": Double(d.frame.minX), "y": Double(d.frame.minY), "width": Double(d.frame.width), "height": Double(d.frame.height),
     "scale": Double(d.scale), "pixelWidth": d.pixelWidth, "pixelHeight": d.pixelHeight, "main": d.id == CGMainDisplayID()]
}

/// A pixel of a display's PNG as a global point, or nil outside it.
func globalPoint(_ all: [Display], _ index: Int, _ x: Int, _ y: Int) -> (Display, CGPoint)? {
    guard index >= 0, index < all.count else { return nil }
    let d = all[index]
    guard x >= 0, y >= 0, x < d.pixelWidth, y < d.pixelHeight else { return nil }
    return (d, CGPoint(x: d.frame.minX + CGFloat(x) / d.scale, y: d.frame.minY + CGFloat(y) / d.scale))
}

// ---- What is under a point, whichever app it is ----

struct Under {
    let pid: pid_t
    let role: String
    let name: String
    let area: Bool
    let secure: Bool
}

func windowOwner(at point: CGPoint) -> pid_t? {
    let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? []
    for info in list {
        if let alpha = info[kCGWindowAlpha as String] as? Double, alpha <= 0 { continue }
        guard let bounds = info[kCGWindowBounds as String] as? NSDictionary, let frame = CGRect(dictionaryRepresentation: bounds as CFDictionary),
              frame.contains(point), let owner = info[kCGWindowOwnerPID as String] as? Int else { continue }
        return pid_t(owner)
    }
    return nil
}

func under(_ point: CGPoint) -> Under {
    let system = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(system, 2)
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(system, Float(point.x), Float(point.y), &hit) == .success, var element = hit else {
        return Under(pid: windowOwner(at: point) ?? 0, role: "", name: "", area: true, secure: false)
    }
    var owner: pid_t = 0
    if AXUIElementGetPid(element, &owner) != .success { owner = windowOwner(at: point) ?? 0 }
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
    if secure { return Under(pid: owner, role: "text field", name: "", area: false, secure: true) }
    let name = nameOf(element, role: role)
    return Under(pid: owner, role: role, name: name, area: name.isEmpty && !pointable.contains(role), secure: false)
}

/// What the point names, or the refusal for it.
func look(_ point: CGPoint, _ exclude: Set<pid_t>) -> ([String: Any], Under?) {
    let found = under(point)
    if found.pid != 0 && exclude.contains(found.pid) { return (["error": "ours"], nil) }
    if let top = windowOwner(at: point), exclude.contains(top) { return (["error": "ours"], nil) }
    if found.pid != 0 && isPrompt(found.pid) { return (["error": "prompt", "by": appName(found.pid)], nil) }
    if found.secure { return (["secure": true, "pid": Int(found.pid), "app": appName(found.pid)], nil) }
    return (["pid": Int(found.pid), "app": appName(found.pid), "role": found.role, "name": found.name, "area": found.area, "secure": false], found)
}

// ---- Events ----

let source = CGEventSource(stateID: .hidSystemState)
/// The same mark as friedliver-ui's: the input watcher does not count these as the person's.
let FL_MARK: Int64 = 0x464C5549

@discardableResult
func mouse(_ type: CGEventType, _ at: CGPoint, _ button: CGMouseButton = .left, clicks: Int64 = 1) -> Bool {
    guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: at, mouseButton: button) else { return false }
    event.setIntegerValueField(.mouseEventClickState, value: clicks)
    event.setIntegerValueField(.eventSourceUserData, value: FL_MARK)
    event.post(tap: .cghidEventTap)
    return true
}

func press(_ down: CGEventType, _ up: CGEventType, _ at: CGPoint, _ button: CGMouseButton, clicks: Int64) -> Bool {
    guard mouse(down, at, button, clicks: clicks) else { return false }
    usleep(40_000)
    return mouse(up, at, button, clicks: clicks)
}

func scroll(_ at: CGPoint, dx: Int, dy: Int) -> Bool {
    for step in 0..<max(abs(dx), abs(dy)) {
        let wheelY: Int32 = step < abs(dy) ? (dy > 0 ? -1 : 1) : 0
        let wheelX: Int32 = step < abs(dx) ? (dx > 0 ? -1 : 1) : 0
        guard let event = CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 2, wheel1: wheelY, wheel2: wheelX, wheel3: 0) else { return false }
        event.location = at
        event.setIntegerValueField(.eventSourceUserData, value: FL_MARK)
        event.post(tap: .cghidEventTap)
        usleep(12_000)
    }
    return true
}

// ---- Pictures ----

func cgImage(_ file: String) -> CGImage? {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: file) as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func writePng(_ image: CGImage, _ file: String) -> Bool {
    guard let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: file) as CFURL, "public.png" as CFString, 1, nil) else { return false }
    CGImageDestinationAddImage(dest, image, nil)
    return CGImageDestinationFinalize(dest)
}

/// CGWindowListCreateImageFromArray, looked up at run time: deprecated in the SDK, still what takes a picture of
/// chosen windows only (all but FriedLiver's) without ScreenCaptureKit's asynchronous session.
typealias FromArray = @convention(c) (CGRect, CFArray, UInt32) -> Unmanaged<CGImage>?
let fromArray: FromArray? = {
    guard let handle = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", RTLD_NOW),
          let symbol = dlsym(handle, "CGWindowListCreateImageFromArray") else { return nil }
    return unsafeBitCast(symbol, to: FromArray.self)
}()

func capture(_ d: Display, without exclude: Set<pid_t>, to file: String) -> (ok: Bool, excluded: Bool) {
    if let make = fromArray {
        let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? []
        let ids: [CGWindowID] = list.compactMap { info in
            guard let owner = info[kCGWindowOwnerPID as String] as? Int, !exclude.contains(pid_t(owner)),
                  let number = info[kCGWindowNumber as String] as? Int else { return nil }
            return CGWindowID(number)
        }
        // A CFArray of the window ids themselves (as pointer-sized values), not of CFNumbers: what the call reads.
        var values: [UnsafeRawPointer?] = ids.map { UnsafeRawPointer(bitPattern: UInt($0)) }
        guard let array = CFArrayCreate(nil, &values, values.count, nil) else { return (false, false) }
        // kCGWindowImageBestResolution (8): the display's own pixels.
        if !ids.isEmpty, let image = make(d.frame, array, 8)?.takeRetainedValue(), image.width > 1, writePng(image, file) { return (true, true) }
    }
    // Without it: the display as screencapture takes it, everything on it included.
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    task.arguments = ["-x", "-D", String(d.index + 1), file]
    do { try task.run() } catch { return (false, false) }
    task.waitUntilExit()
    return (FileManager.default.fileExists(atPath: file), false)
}

// ---- OCR ----

/// Password fields in the app's front window, in that window's screenshot pixels: blacked out before OCR.
func secureRects(_ pid: pid_t, windowFrame: CGRect, scale: CGFloat) -> [CGRect] {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 2)
    var out: [CGRect] = []
    var queue: [AXUIElement] = ((attribute(app, kAXWindowsAttribute as String) as [AXUIElement]?) ?? [])
    var seen = 0
    let deadline = Date().addingTimeInterval(4)
    while !queue.isEmpty && seen < 3000 && Date() < deadline {
        let e = queue.removeFirst()
        seen += 1
        if isSecure(e) {
            var p = CGPoint.zero, s = CGSize.zero
            if let v: AXValue = attribute(e, kAXPositionAttribute as String) { AXValueGetValue(v, .cgPoint, &p) }
            if let v: AXValue = attribute(e, kAXSizeAttribute as String) { AXValueGetValue(v, .cgSize, &s) }
            out.append(CGRect(x: (p.x - windowFrame.minX) * scale - 4, y: (p.y - windowFrame.minY) * scale - 4, width: s.width * scale + 8, height: s.height * scale + 8))
            continue
        }
        queue.append(contentsOf: children(e))
    }
    return out
}

func frontWindowFrame(_ pid: pid_t) -> (CGRect, CGFloat)? {
    let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
    for info in list {
        guard (info[kCGWindowOwnerPID as String] as? Int) == Int(pid), (info[kCGWindowLayer as String] as? Int) == 0,
              let bounds = info[kCGWindowBounds as String] as? NSDictionary, let frame = CGRect(dictionaryRepresentation: bounds as CFDictionary),
              frame.width >= 2, frame.height >= 2 else { continue }
        var display: CGDirectDisplayID = 0
        var count: UInt32 = 0
        if CGGetDisplaysWithPoint(CGPoint(x: frame.midX, y: frame.midY), 1, &display, &count) != .success || count == 0 { display = CGMainDisplayID() }
        var scale: CGFloat = 1
        if let mode = CGDisplayCopyDisplayMode(display), mode.width > 0 { scale = CGFloat(mode.pixelWidth) / CGFloat(mode.width) }
        return (frame, scale)
    }
    return nil
}

// ---- Commands ----

let arguments = CommandLine.arguments
guard arguments.count >= 2 else { usage() }

switch arguments[1] {
case "apps":
    // What system.ts's JXA.running answers, without starting osascript: the regular (Dock) apps and the on-screen
    // windows (layer 0). Needs no permission (titles need Screen Recording, as there).
    let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.map { app -> [String: Any] in
        ["name": app.localizedName ?? "", "pid": Int(app.processIdentifier), "path": app.bundleURL?.path ?? ""]
    }
    let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
    let windows = list.filter { ($0[kCGWindowLayer as String] as? Int) == 0 }.map { info -> [String: Any] in
        ["id": info[kCGWindowNumber as String] as? Int ?? 0, "app": info[kCGWindowOwnerName as String] as? String ?? "",
         "pid": info[kCGWindowOwnerPID as String] as? Int ?? 0, "title": info[kCGWindowName as String] as? String ?? ""]
    }
    // Small windows an app shows above everything for a moment (a tooltip, a help tag), as JXA.running's "tips".
    let tips = list.filter { info in
        let layer = info[kCGWindowLayer as String] as? Int ?? 0
        let bounds = info[kCGWindowBounds as String] as? [String: Any] ?? [:]
        let height = (bounds["Height"] as? NSNumber)?.doubleValue ?? 1e9
        let width = (bounds["Width"] as? NSNumber)?.doubleValue ?? 0
        return layer >= 100 && layer < 1000 && height <= 120 && width >= 16
    }.map { info -> [String: Any] in ["id": info[kCGWindowNumber as String] as? Int ?? 0, "pid": info[kCGWindowOwnerPID as String] as? Int ?? 0] }
    finish(["apps": apps, "windows": windows, "tips": tips])

case "clipboard":
    // How often what is copied has changed on this Mac: told apart is who copied last, not what it holds.
    finish(["change": NSPasteboard.general.changeCount])

case "media":
    // system_files' picture, video and PDF work: what to do on standard input. Writes only a new file, `to`.
    guard let job = (try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile())) as? [String: Any],
          let what = job["do"] as? String, let from = job["from"] as? String else { usage() }
    let source = URL(fileURLWithPath: from)
    let to = (job["to"] as? String).map { URL(fileURLWithPath: $0) }
    if let to = to, FileManager.default.fileExists(atPath: to.path) { finish(["error": "a file is there already"]) }
    if what == "pdf" {
        guard let pdf = PDFDocument(url: source) else { finish(["error": "it could not be read as a PDF"]) }
        if pdf.isLocked { finish(["error": "it is locked with a password"]) }
        var words = ""
        for i in 0..<pdf.pageCount where words.utf16.count < 200_000 { words += (pdf.page(at: i)?.string ?? "") + "\n" }
        finish(["text": words, "pages": pdf.pageCount])
    } else if what == "picture", let to = to {
        guard let image = CGImageSourceCreateWithURL(source as CFURL, nil), let kind = CGImageSourceGetType(image),
              let first = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any],
              let wide = first[kCGImagePropertyPixelWidth] as? Int, let high = first[kCGImagePropertyPixelHeight] as? Int else { finish(["error": "it could not be read as a picture"]) }
        // Turned as it is shown (a phone's photo says how), at most as large as it is: never made bigger.
        let side = min(job["size"] as? Int ?? max(wide, high), max(wide, high))
        let asked: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: side]
        guard var made = CGImageSourceCreateThumbnailAtIndex(image, 0, asked as CFDictionary) else { finish(["error": "the picture could not be drawn"]) }
        if let area = job["area"] as? [String: Int], let x = area["x"], let y = area["y"], let width = area["width"], let height = area["height"] {
            guard x + width <= made.width, y + height <= made.height, let cut = made.cropping(to: CGRect(x: x, y: y, width: width, height: height)) else { finish(["error": "that area is not inside the picture, which is \(made.width) × \(made.height)"]) }
            made = cut
        }
        guard let out = CGImageDestinationCreateWithURL(to as CFURL, kind, 1, nil) else { finish(["error": "this Mac does not write that kind of picture"]) }
        CGImageDestinationAddImage(out, made, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        guard CGImageDestinationFinalize(out), let again = CGImageSourceCreateWithURL(to as CFURL, nil),
              let now = CGImageSourceCopyPropertiesAtIndex(again, 0, nil) as? [CFString: Any] else { finish(["error": "the picture was not written"]) }
        finish(["ok": true, "width": now[kCGImagePropertyPixelWidth] as? Int ?? 0, "height": now[kCGImagePropertyPixelHeight] as? Int ?? 0])
    } else if what == "trim", let to = to, let seconds = job["seconds"] as? Double {
        let video = AVURLAsset(url: source)
        let start = job["start"] as? Double ?? 0
        guard video.duration.seconds > start else { finish(["error": "the video is only \(String(format: "%.1f", video.duration.seconds)) s long"]) }
        // Written anew, so that it begins and ends where asked: as it is, it can be cut only at whole pictures, seconds apart.
        guard let export = AVAssetExportSession(asset: video, presetName: AVAssetExportPresetHighestQuality) else { finish(["error": "the video could not be read"]) }
        export.outputURL = to
        export.outputFileType = to.pathExtension.lowercased() == "mov" ? .mov : to.pathExtension.lowercased() == "m4v" ? .m4v : .mp4
        export.timeRange = CMTimeRange(start: CMTime(seconds: start, preferredTimescale: 600), duration: CMTime(seconds: min(seconds, video.duration.seconds - start), preferredTimescale: 600))
        let done = DispatchSemaphore(value: 0)
        export.exportAsynchronously { done.signal() }
        done.wait()
        guard export.status == .completed else { finish(["error": export.error?.localizedDescription ?? "the video was not written"]) }
        finish(["ok": true, "seconds": AVURLAsset(url: to).duration.seconds])
    }
    usage()

case "displays":
    finish(["displays": displays().map(describe)])

case "hotkey":
    // A fixed list: Spotlight's shortcut (cmd+space), and Mission Control's (ctrl+up, ctrl+down, ctrl+left and ctrl+right:
    // Mission Control, the app's windows, the Space on either side), the keyboard's way to what a trackpad swipe does.
    // Posted to the system, marked. Arrow keys carry the function and keypad flags a real keyboard's arrows do, or the
    // system's shortcuts do not match them.
    let hotkeys: [String: (CGKeyCode, CGEventFlags)] = [
        "spotlight": (49, .maskCommand),
        "lock_screen": (12, [.maskControl, .maskCommand]),
        "mission_control": (126, [.maskControl, .maskSecondaryFn, .maskNumericPad]),
        "app_windows": (125, [.maskControl, .maskSecondaryFn, .maskNumericPad]),
        "space_left": (123, [.maskControl, .maskSecondaryFn, .maskNumericPad]),
        "space_right": (124, [.maskControl, .maskSecondaryFn, .maskNumericPad]),
    ]
    // The keyboard's own keys for what plays and for the screen's brightness (IOKit's NX_KEYTYPE numbers).
    let special: [String: Int] = ["play_pause": 16, "next_track": 17, "previous_track": 18, "brightness_up": 2, "brightness_down": 3]
    if arguments.count == 3, let key = special[arguments[2]] {
        guard AXIsProcessTrusted() else { finish(["trusted": false]) }
        for state in [0xa, 0xb] {
            guard let e = NSEvent.otherEvent(with: .systemDefined, location: .zero, modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(state << 8)), timestamp: 0, windowNumber: 0, context: nil, subtype: 8, data1: (key << 16) | (state << 8), data2: -1)?.cgEvent else { finish(["error": "the key event could not be made"]) }
            e.setIntegerValueField(.eventSourceUserData, value: FL_MARK)
            e.post(tap: .cghidEventTap)
            usleep(30_000)
        }
        finish(["trusted": true, "ok": true])
    }
    if arguments.count == 3, arguments[2] == "sleep_computer" {
        // macOS's own way, which needs no password; a job that keeps the Mac awake does not stop it.
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/pmset")
        task.arguments = ["sleepnow"]
        task.standardOutput = FileHandle.nullDevice
        do { try task.run() } catch { finish(["error": "the Mac did not take sleep"]) }
        task.waitUntilExit()
        finish(task.terminationStatus == 0 ? ["trusted": true, "ok": true] : ["error": "the Mac did not take sleep"])
    }
    guard arguments.count == 3, let hotkey = hotkeys[arguments[2]] else { usage() }
    let (code, keyFlags) = hotkey
    guard AXIsProcessTrusted() else { finish(["trusted": false]) }
    let keySource = CGEventSource(stateID: .hidSystemState)
    guard let down = CGEvent(keyboardEventSource: keySource, virtualKey: code, keyDown: true), let up = CGEvent(keyboardEventSource: keySource, virtualKey: code, keyDown: false) else { finish(["error": "the key event could not be made"]) }
    for e in [down, up] { e.flags = keyFlags; e.setIntegerValueField(.eventSourceUserData, value: FL_MARK) }
    down.post(tap: .cghidEventTap)
    usleep(40_000)
    up.post(tap: .cghidEventTap)
    finish(["trusted": true, "ok": true])

case "shot":
    guard arguments.count == 4 else { usage() }
    let dir = arguments[2]
    let exclude = parsePids(arguments[3])
    var out: [[String: Any]] = []
    var allExcluded = true
    for d in displays() {
        let file = (dir as NSString).appendingPathComponent("display-\(d.index).png")
        let taken = capture(d, without: exclude, to: file)
        if !taken.ok { finish(["error": "noshot"]) }
        if !taken.excluded { allExcluded = false }
        out.append(describe(d).merging(["file": file]) { $1 })
    }
    if out.isEmpty { finish(["error": "nodisplay"]) }
    finish(["displays": out, "excluded": allExcluded])

case "point":
    guard arguments.count == 6, let index = Int(arguments[2]), let x = Int(arguments[3]), let y = Int(arguments[4]) else { usage() }
    guard AXIsProcessTrusted() else { finish(["trusted": false]) }
    let all = displays()
    guard let hit = globalPoint(all, index, x, y) else {
        finish(["error": "outside", "displays": all.map(describe)])
    }
    let (d, at) = hit
    let (said, _) = look(at, parsePids(arguments[5]))
    finish(said.merging(["trusted": true, "display": d.index]) { $1 })

case "here":
    // Where the person's pointer is, as the display it is on and a pixel of that display's PNG: what `point` and
    // `pointer` take. Nothing is moved or pressed; what is there is named by `point`, as for any screen point.
    guard arguments.count == 2 else { usage() }
    guard AXIsProcessTrusted() else { finish(["trusted": false]) }
    // A new event's location is the pointer's, in global points with a top-left origin, as CGDisplayBounds counts.
    guard let at = CGEvent(source: nil)?.location else { finish(["trusted": true, "error": "the pointer could not be read"]) }
    let all = displays()
    guard let d = all.first(where: { $0.frame.contains(at) }) else { finish(["trusted": true, "error": "outside"]) }
    let x = min(d.pixelWidth - 1, max(0, Int(((at.x - d.frame.minX) * d.scale).rounded(.down))))
    let y = min(d.pixelHeight - 1, max(0, Int(((at.y - d.frame.minY) * d.scale).rounded(.down))))
    finish(["trusted": true, "display": d.index, "x": x, "y": y])

case "pointer":
    guard arguments.count == 10, let index = Int(arguments[3]), let x = Int(arguments[4]), let y = Int(arguments[5]),
          let toIndex = Int(arguments[6]), let a = Int(arguments[7]), let b = Int(arguments[8]) else { usage() }
    let action = arguments[2]
    guard ["click", "double_click", "right_click", "move", "drag", "scroll"].contains(action) else { usage() }
    guard AXIsProcessTrusted() else { finish(["trusted": false]) }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard let expected = (try? JSONSerialization.jsonObject(with: input, options: [])) as? [String: Any] else { usage() }
    let exclude = parsePids(arguments[9])
    let all = displays()
    guard let startHit = globalPoint(all, index, x, y) else { finish(["trusted": true, "error": "outside"]) }
    let start = startHit.1
    var end = start
    if action == "drag" {
        guard let endHit = globalPoint(all, toIndex, a, b) else { finish(["trusted": true, "error": "outside"]) }
        end = endHit.1
    }
    let (said, found) = look(start, exclude)
    if let error = said["error"] { finish(["trusted": true, "error": error, "by": said["by"] ?? ""]) }
    guard let first = found else { finish(["trusted": true, "error": "secure"]) }
    let same = (expected["pid"] as? Int) == Int(first.pid) && (expected["role"] as? String) == first.role && (expected["name"] as? String) == first.name
    if !same { finish(["trusted": true, "error": "changed"]) }
    if action == "drag" {
        let (endSaid, last) = look(end, exclude)
        if let error = endSaid["error"] { finish(["trusted": true, "error": error, "by": endSaid["by"] ?? ""]) }
        guard let drop = last else { finish(["trusted": true, "error": "secure"]) }
        if (expected["endPid"] as? Int) != Int(drop.pid) || (expected["endRole"] as? String) != drop.role || (expected["endName"] as? String) != drop.name {
            finish(["trusted": true, "error": "changed"])
        }
    }
    var posted = mouse(.mouseMoved, start)
    usleep(80_000)
    switch action {
    case "click":
        posted = posted && press(.leftMouseDown, .leftMouseUp, start, .left, clicks: 1)
    case "double_click":
        posted = posted && press(.leftMouseDown, .leftMouseUp, start, .left, clicks: 1)
        usleep(80_000)
        posted = posted && press(.leftMouseDown, .leftMouseUp, start, .left, clicks: 2)
    case "right_click":
        posted = posted && press(.rightMouseDown, .rightMouseUp, start, .right, clicks: 1)
    case "drag":
        // Slower than a drag inside one window: a file drag starts only after the pointer has been held and moved a
        // little, and the app under the drop needs time to notice it.
        posted = posted && mouse(.leftMouseDown, start)
        usleep(250_000)
        for step in 1...6 where posted {
            posted = mouse(.leftMouseDragged, CGPoint(x: start.x + CGFloat(step) * 2, y: start.y + CGFloat(step) * 2))
            usleep(30_000)
        }
        let steps = 40
        for step in 1...steps where posted {
            let t = CGFloat(step) / CGFloat(steps)
            posted = mouse(.leftMouseDragged, CGPoint(x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t))
            usleep(20_000)
        }
        // Resting over the target, still moving a little as a hand does: a drop target that reacts to the pointer
        // (Mission Control's Spaces bar, a spring-loaded folder) needs drag events while it is over it.
        for step in 0..<8 where posted {
            posted = mouse(.leftMouseDragged, CGPoint(x: end.x + CGFloat(step % 2), y: end.y))
            usleep(90_000)
        }
        posted = mouse(.leftMouseUp, end) && posted
    case "scroll":
        posted = posted && scroll(start, dx: max(-50, min(50, a)), dy: max(-50, min(50, b)))
    default:
        break
    }
    usleep(80_000)
    if !posted { finish(["trusted": true, "error": "the mouse event could not be made"]) }
    finish(["trusted": true, "ok": true])

case "ocr":
    guard arguments.count == 4, let pid = pid_t(arguments[2]) else { usage() }
    guard let image = cgImage(arguments[3]), image.width > 1 else { finish(["error": "no picture of its window could be taken"]) }
    let width = image.width, height = image.height
    // Password fields are blacked out before the picture is read: their dots, or a revealed password, never become text.
    var masks: [CGRect] = []
    if AXIsProcessTrusted(), let found = frontWindowFrame(pid) { masks = secureRects(pid, windowFrame: found.0, scale: found.1) }
    // Flattened onto white first: a window's picture has transparent parts (a translucent title bar, the corners),
    // which Vision reads as black, so dark text there was lost (CI read almost nothing of Safari's window).
    var picture = image
    if let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) {
        ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        ctx.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
        // The context's origin is bottom-left; the rects are top-left.
        for r in masks { ctx.fill(CGRect(x: r.minX, y: CGFloat(height) - r.maxY, width: r.width, height: r.height)) }
        if let flat = ctx.makeImage() { picture = flat }
    } else if !masks.isEmpty {
        finish(["error": "the password fields could not be blacked out"])
    }
    func read(_ level: VNRequestTextRecognitionLevel) -> (lines: [VNRecognizedTextObservation], failed: String?) {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = level
        request.usesLanguageCorrection = level == .accurate
        do { try VNImageRequestHandler(cgImage: picture, options: [:]).perform([request]) } catch { return ([], error.localizedDescription) }
        return (request.results ?? [], nil)
    }
    // The careful reader has a model that macOS gets ready at its first use, which took a minute (the 100 jobs,
    // 2027-01-02): past a few seconds the quick one reads the picture, and the careful one is waited for only when that saw nothing.
    var careful: (lines: [VNRecognizedTextObservation], failed: String?)? = nil
    let done = DispatchSemaphore(value: 0)
    DispatchQueue.global(qos: .userInitiated).async { careful = read(.accurate); done.signal() }
    var found: [VNRecognizedTextObservation] = []
    var quick = false
    if done.wait(timeout: .now() + 8) == .timedOut {
        found = read(.fast).lines
        quick = !found.isEmpty
        if !quick && done.wait(timeout: .now() + 45) == .timedOut { finish(["error": "macOS did not read the picture in time"]) }
    }
    if !quick, let careful = careful {
        if let failed = careful.failed { finish(["error": "ocr failed: \(failed)"]) }
        found = careful.lines
    }
    var lines: [[String: Any]] = []
    for observation in found.prefix(400) {
        guard let candidate = observation.topCandidates(1).first else { continue }
        let box = observation.boundingBox
        let rect = CGRect(x: box.minX * CGFloat(width), y: (1 - box.maxY) * CGFloat(height), width: box.width * CGFloat(width), height: box.height * CGFloat(height))
        if masks.contains(where: { $0.intersects(rect) }) { continue }
        lines.append(["text": candidate.string, "x": Int(rect.minX.rounded()), "y": Int(rect.minY.rounded()), "width": Int(rect.width.rounded()), "height": Int(rect.height.rounded()), "confidence": Double(candidate.confidence)])
    }
    finish(["width": width, "height": height, "lines": lines, "masked": masks.count, "quick": quick])

default:
    usage()
}
