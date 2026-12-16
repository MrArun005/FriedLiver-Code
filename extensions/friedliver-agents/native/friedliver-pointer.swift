// friedliver-pointer: the FriedLiver pointer on macOS (src/host/pointerOverlay.ts; docs/SYSTEM-CONTROL.md, "Seeing
// what it does"). While app control acts, FriedLiver's own cursor glides to where it acts (a control's middle, a text
// field's left edge, the exact point) with a small label naming the action beside it, and a brief ripple at the tip on a
// click; the notes an agent draws to explain (system_ui_annotate); and a small Stop pill.
//
//   friedliver-pointer <idle ms>
//
// Reads one JSON message a line on standard input (the host's data, nothing else) and answers one JSON line each on
// standard output: {"ready":true}, {"shown":id[,"tip":[x,y]][,"label":[x,y,w,h]][,"hidden"|"error"]}, {"said":id,"card":[x,y,w,h]}
// for a reply card and {"event":"dismissed","id":id} when it is clicked away, {"noted":id[,"hidden"|"error"]}, {"stop":[x,y,w,h]}
// when the Stop pill shows, {"event":"stop"} when it is clicked, {"resume":[x,y,w,h],"state":…} when the resume pill
// shows (after a take-over that resumes by itself) and {"event":"keep"} when its Keep paused is clicked,
// {"closer":[x,y,w,h],"id":id} when the pointer rests on a note and its × shows, {"event":"cleared","id":id} when that
// × is clicked. Coordinates: `rect` in screen points from the top-left
// of the main display (as CGEvent and the Accessibility API use them); `at`, `to` and sizes in pixels of a screenshot
// of the app's front window (`pid`), placed on screen here as friedliver-ui places them. Quits when standard input
// closes, or after <idle ms> with nothing to show.
//
// What it draws never takes the focus or a click: borderless non-activating panels that ignore the mouse, above other
// windows, on every Space, not in the Dock, the app switcher or Mission Control (an accessory app). Only the Stop pill,
// the resume pill, a reply card and a note's × take a click, without activating anything. They show in screen recordings, but a window screenshot (screencapture
// -l, system_screenshot_window) is of that window alone, so the agent sees the real app. While the person works
// ("background"), the cursor shows only where the app's window is the one on top; the corner pill says the rest.

import AppKit

let accent = NSColor(srgbRed: 0x24 / 255.0, green: 0x57 / 255.0, blue: 0xe6 / 255.0, alpha: 1)
let idleSeconds: TimeInterval = max(1, (Double(CommandLine.arguments.dropFirst().first ?? "") ?? 60_000) / 1000)
let ownPid = Int(ProcessInfo.processInfo.processIdentifier)

func reply(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: []) else { return }
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data("\n".utf8))
}

func hexColor(_ value: Any?, _ fallback: NSColor) -> NSColor {
    guard let s = value as? String, s.count == 7, s.hasPrefix("#"), let n = UInt32(s.dropFirst(), radix: 16) else { return fallback }
    return NSColor(srgbRed: CGFloat((n >> 16) & 0xff) / 255, green: CGFloat((n >> 8) & 0xff) / 255, blue: CGFloat(n & 0xff) / 255, alpha: 1)
}

func numbers(_ value: Any?, _ count: Int) -> [CGFloat]? {
    guard let list = value as? [Any], list.count == count else { return nil }
    var out: [CGFloat] = []
    for item in list {
        guard let d = (item as? NSNumber)?.doubleValue, d.isFinite, abs(d) < 1e6 else { return nil }
        out.append(CGFloat(d))
    }
    return out
}

func int(_ value: Any?) -> Int { (value as? NSNumber)?.intValue ?? 0 }

/// Whether a colour is light (its relative luminance over 0.5): what goes on it is dark.
func isLight(_ c: NSColor) -> Bool {
    guard let s = c.usingColorSpace(.sRGB) else { return false }
    return 0.2126 * s.redComponent + 0.7152 * s.greenComponent + 0.0722 * s.blueComponent > 0.5
}

/// A text size the host sent (friedliver.system.cardStyle), kept between 11 and 24 points.
func textPoints(_ value: Any?, _ fallback: CGFloat) -> CGFloat {
    guard let d = (value as? NSNumber)?.doubleValue, d.isFinite else { return fallback }
    return CGFloat(max(11, min(24, d)))
}

// ---- Screen coordinates: messages use the top-left of the main display; AppKit the bottom-left ----

var primaryHeight: CGFloat { NSScreen.screens.first?.frame.height ?? 0 }

func cocoa(_ p: CGPoint) -> CGPoint { CGPoint(x: p.x, y: primaryHeight - p.y) }

func screenFor(_ p: CGPoint) -> NSScreen? {
    let c = cocoa(p)
    return NSScreen.screens.first(where: { $0.frame.contains(c) }) ?? NSScreen.screens.first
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

/// Screenshot pixels per point where that point is: 2 on a Retina display, else 1 (as friedliver-ui counts them).
func scaleAt(_ point: CGPoint) -> CGFloat {
    var display: CGDirectDisplayID = 0
    var count: UInt32 = 0
    if CGGetDisplaysWithPoint(point, 1, &display, &count) != .success || count == 0 { display = CGMainDisplayID() }
    guard let mode = CGDisplayCopyDisplayMode(display), mode.width > 0, mode.pixelWidth > 0 else { return 1 }
    return CGFloat(mode.pixelWidth) / CGFloat(mode.width)
}

/// The app's front window on screen and its scale: the one a system_screenshot_window of it shows.
func windowOf(_ pid: Int) -> (frame: CGRect, scale: CGFloat)? {
    for info in onScreenWindows() {
        guard (info[kCGWindowOwnerPID as String] as? Int) == pid, (info[kCGWindowLayer as String] as? Int) == 0, visible(info),
              let frame = boundsOf(info), frame.width >= 2, frame.height >= 2 else { continue }
        return (frame, scaleAt(CGPoint(x: frame.midX, y: frame.midY)))
    }
    return nil
}

/// Whether that app's window is the one on top at a point: the first window there, front to back, among ordinary
/// windows and that app's own (its menus, its sheets). The overlay's own are not counted.
func onTop(_ pid: Int, _ p: CGPoint) -> Bool {
    for info in onScreenWindows() where visible(info) {
        guard let owner = info[kCGWindowOwnerPID as String] as? Int, owner != ownPid, let frame = boundsOf(info), frame.contains(p) else { continue }
        let layer = info[kCGWindowLayer as String] as? Int ?? 0
        if layer != 0 && owner != pid { continue }
        return owner == pid
    }
    return false
}

final class Panel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

func makePanel(clickable: Bool) -> Panel {
    let panel = Panel(contentRect: NSRect(x: 0, y: 0, width: 10, height: 10), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = false
    panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.assistiveTechHighWindow)))
    panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
    panel.ignoresMouseEvents = !clickable
    panel.hidesOnDeactivate = false
    panel.isReleasedWhenClosed = false
    panel.isFloatingPanel = true
    panel.becomesKeyOnlyIfNeeded = true
    panel.animationBehavior = .none
    return panel
}

final class Canvas: NSView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

/// A reply card (system_ui_say): a click (on mouse up, without activating anything) puts it away.
final class CardView: NSView {
    var onClick: (() -> Void)?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { frame.contains(point) ? self : nil }
    override func mouseUp(with event: NSEvent) {
        if bounds.contains(convert(event.locationInWindow, from: nil)) { onClick?() }
    }
}

/// The Stop pill: the one thing here that takes a click (on mouse up, without activating anything).
final class StopView: NSView {
    var onStop: (() -> Void)?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { layer?.opacity = 0.75 }
    override func mouseUp(with event: NSEvent) {
        layer?.opacity = 1
        if bounds.contains(convert(event.locationInWindow, from: nil)) { onStop?() }
    }
}

func roundedPath(_ r: CGRect, _ radius: CGFloat) -> CGPath {
    let corner = max(0, min(radius, r.width / 2 - 0.01, r.height / 2 - 0.01))
    return CGPath(roundedRect: r, cornerWidth: corner, cornerHeight: corner, transform: nil)
}

func textLayer(_ string: String, _ font: NSFont, _ color: NSColor, scale: CGFloat, wrap: Bool) -> CATextLayer {
    let t = CATextLayer()
    t.string = string
    t.font = font
    t.fontSize = font.pointSize
    t.foregroundColor = color.cgColor
    t.contentsScale = scale
    t.isWrapped = wrap
    t.truncationMode = wrap ? .none : .end
    t.alignmentMode = .left
    return t
}

func textSize(_ string: String, _ font: NSFont, width: CGFloat) -> CGSize {
    let r = NSAttributedString(string: string, attributes: [.font: font]).boundingRect(with: CGSize(width: width, height: 2000), options: [.usesLineFragmentOrigin, .usesFontLeading])
    return CGSize(width: ceil(r.width), height: ceil(r.height))
}

// ---- The overlay ----

/// The cursor's outline, tip first, in points with y going down: an arrow about 24 points tall.
let cursorShape: [(CGFloat, CGFloat)] = [(0, 0), (0, 21), (5.4, 16), (9.2, 24), (12.4, 22.6), (8.8, 14.8), (15.4, 14.8)]

/// Where the cursor is drawn when its tip is at `tip` (top-left screen points), with room for its outline and shadow.
func cursorBox(_ tip: CGPoint) -> CGRect { CGRect(x: tip.x - 2, y: tip.y - 2, width: 20, height: 29) }

final class Overlay {
    let panel = makePanel(clickable: false)
    let canvas = Canvas(frame: NSRect(x: 0, y: 0, width: 10, height: 10))
    let pointerRoot = CALayer()
    let notesRoot = CALayer()
    let ripple = CAShapeLayer()
    let cursor = CAShapeLayer()
    let pill = CALayer()
    var pillText = CATextLayer()
    let labelFont = NSFont.systemFont(ofSize: 12, weight: .semibold)
    let noteFont = NSFont.systemFont(ofSize: 13, weight: .medium)

    var screenFrame = CGRect.zero // the panel's screen, AppKit coordinates
    var current: CGRect? // where the pointer last was, top-left coordinates
    var target: CGRect? // what the pointer last pointed at (the control and the cursor), top-left coordinates
    var lastShown = Date.distantPast
    var shownId = 0
    var pointerVisible = false
    var notes: [Int: (layer: CALayer, until: Date, box: CGRect)] = [:]
    /// The × on the note the pointer rests on (top-left screen coordinates of that note's box): a click clears it.
    let closePanel = makePanel(clickable: true)
    let closeView = StopView(frame: NSRect(x: 0, y: 0, width: 22, height: 22))
    var closeFor: Int? = nil

    let stopPanel = makePanel(clickable: true)
    let stopView = StopView(frame: NSRect(x: 0, y: 0, width: 160, height: 30))
    var stopUntil = Date.distantPast
    var stopForced = false
    var stopDrawn = ""
    var mode = "background"
    var app = ""
    var lastMessage = Date()

    /// After a take-over that resumes by itself: "Paused · resumes when you stop" / "Resuming…", with Keep paused.
    let resumePanel = makePanel(clickable: true)
    let resumeView = StopView(frame: NSRect(x: 0, y: 0, width: 260, height: 30))
    var resumeState = ""
    var resumeDrawn = ""

    let cardPanel = makePanel(clickable: true)
    let cardView = CardView(frame: NSRect(x: 0, y: 0, width: 300, height: 60))
    var cardId = 0
    var cardUntil = Date.distantPast

    init() {
        canvas.wantsLayer = true
        panel.contentView = canvas
        let root = canvas.layer!
        root.addSublayer(notesRoot)
        root.addSublayer(pointerRoot)
        for layer in [ripple, cursor] { pointerRoot.addSublayer(layer) }
        pointerRoot.addSublayer(pill)
        pill.addSublayer(pillText)
        pointerRoot.opacity = 0
        // The click ripple: a small circle at the tip that grows and fades in under 250 ms.
        ripple.bounds = CGRect(x: 0, y: 0, width: 32, height: 32)
        ripple.path = CGPath(ellipseIn: ripple.bounds.insetBy(dx: 1, dy: 1), transform: nil)
        ripple.lineWidth = 2
        ripple.opacity = 0
        // FriedLiver's cursor: a crisp arrow (vector, drawn at the screen's scale) about 24 points tall, in the accent
        // colour with a thin white outline and a soft shadow, its tip on the point (AppKit's y goes up).
        cursor.lineWidth = 1.5
        cursor.strokeColor = NSColor.white.cgColor
        cursor.lineJoin = .round
        cursor.shadowColor = NSColor.black.cgColor
        cursor.shadowOpacity = 0.4
        cursor.shadowRadius = 3
        cursor.shadowOffset = CGSize(width: 0, height: -1.5)
        let arrow = CGMutablePath()
        let points = cursorShape.map { CGPoint(x: $0.0, y: -$0.1) }
        arrow.move(to: points[0])
        for p in points.dropFirst() { arrow.addLine(to: p) }
        arrow.closeSubpath()
        cursor.path = arrow
        cursor.bounds = .zero
        cursor.opacity = 0
        pill.shadowColor = NSColor.black.cgColor
        pill.shadowOpacity = 0.25
        pill.shadowRadius = 4
        pill.shadowOffset = CGSize(width: 0, height: -1.5)

        stopView.wantsLayer = true
        stopPanel.contentView = stopView
        stopView.onStop = { [weak self] in
            reply(["event": "stop"])
            self?.halt()
        }
        cardView.wantsLayer = true
        cardPanel.contentView = cardView
        cardView.onClick = { [weak self] in
            guard let self = self else { return }
            reply(["event": "dismissed", "id": self.cardId])
            self.hideCard()
        }
        resumeView.wantsLayer = true
        resumePanel.contentView = resumeView
        resumeView.onStop = { [weak self] in
            reply(["event": "keep"])
            self?.resumeState = ""
            self?.tick()
        }
        closeView.wantsLayer = true
        closePanel.contentView = closeView
        closeView.onStop = { [weak self] in
            guard let self = self, let id = self.closeFor else { return }
            self.removeNote(id)
            reply(["event": "cleared", "id": id])
        }
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.tick() }
        // Where the pointer rests, often enough that a note's × shows as soon as it is over the note.
        Timer.scheduledTimer(withTimeInterval: 0.08, repeats: true) { [weak self] _ in self?.hover() }
    }

    // Top-left screen coordinates to the panel's own (its screen's).
    func local(_ p: CGPoint) -> CGPoint {
        let c = cocoa(p)
        return CGPoint(x: c.x - screenFrame.minX, y: c.y - screenFrame.minY)
    }

    func local(_ r: CGRect) -> CGRect {
        CGRect(origin: local(CGPoint(x: r.minX, y: r.maxY)), size: r.size)
    }

    /// The panel's own coordinates back to top-left screen coordinates.
    func global(_ r: CGRect) -> CGRect {
        CGRect(x: r.minX + screenFrame.minX, y: primaryHeight - (r.maxY + screenFrame.minY), width: r.width, height: r.height)
    }

    /// The panel on the screen that holds `p`; true when it moved there (nothing is animated across screens).
    @discardableResult
    func onScreen(_ p: CGPoint) -> Bool {
        guard let screen = screenFor(p) else { return false }
        let moved = screen.frame != screenFrame
        if moved {
            for (_, n) in notes { n.layer.removeFromSuperlayer() }
            notes.removeAll()
            screenFrame = screen.frame
            panel.setFrame(screen.frame, display: false)
            canvas.frame = NSRect(origin: .zero, size: screen.frame.size)
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            for layer in [pointerRoot, notesRoot] { layer.frame = canvas.bounds }
            CATransaction.commit()
        }
        panel.orderFrontRegardless()
        return moved
    }

    /// A pixel of the window's screenshot on screen, and how many pixels make a point there.
    func place(_ pid: Int, _ at: [CGFloat]) -> (point: CGPoint, scale: CGFloat)? {
        guard let w = windowOf(pid) else { return nil }
        return (CGPoint(x: w.frame.minX + at[0] / w.scale, y: w.frame.minY + at[1] / w.scale), w.scale)
    }

    func show(_ m: [String: Any]) {
        let id = int(m["id"])
        let pid = int(m["pid"])
        let kind = m["kind"] as? String ?? ""
        let label = m["label"] as? String ?? ""
        let color = hexColor(m["color"], accent)
        let ink = hexColor(m["ink"], .white)
        let moveMs = max(0, min(3000, (m["moveMs"] as? NSNumber)?.doubleValue ?? 260))
        let leadMs = max(0, min(3000, (m["leadMs"] as? NSNumber)?.doubleValue ?? 350))
        let click = (m["click"] as? Bool) == true
        // The tip: where the action lands (a control's middle, a text field's left edge, the exact point). `avoid` is
        // what the label must not cover: the control, or the cursor at a point.
        var tip: CGPoint? = nil
        var avoid: CGRect
        var dragTo: CGPoint? = nil
        switch kind {
        case "frame":
            guard let n = numbers(m["rect"], 4), n[2] > 0, n[3] > 0 else { return }
            avoid = CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
            tip = (m["aim"] as? String) == "left" ? CGPoint(x: avoid.minX + min(8, avoid.width / 2), y: avoid.midY) : CGPoint(x: avoid.midX, y: avoid.midY)
        case "point", "drag":
            guard let at = numbers(m["at"], 2), let p = place(pid, at) else { reply(["shown": id, "error": "nowindow"]); return }
            tip = p.point
            avoid = CGRect(x: p.point.x - 2, y: p.point.y - 2, width: 0, height: 0)
            if kind == "drag", let to = numbers(m["to"], 2), let q = place(pid, to) { dragTo = q.point }
        case "window":
            // No control to point at: only the label, inside the top of the app's window.
            guard let w = windowOf(pid) else { reply(["shown": id, "error": "nowindow"]); return }
            avoid = CGRect(x: w.frame.minX + 12, y: w.frame.minY + 34, width: 0, height: 0)
        default:
            return
        }
        if let t = tip { avoid = avoid.union(cursorBox(t)) }
        let center = tip ?? CGPoint(x: avoid.midX, y: avoid.midY)
        // The next action takes the notes away.
        clearNotes()
        mode = (m["mode"] as? String) == "pause" ? "pause" : "background"
        app = m["app"] as? String ?? ""
        stopUntil = Date().addingTimeInterval(20)
        shownId = id
        // In the background, nothing over the person's work: only where that app's window is the one on top.
        if mode == "background" && !onTop(pid, center) {
            hidePointer(after: 0)
            reply(["shown": id, "hidden": true])
            return
        }
        let moved = onScreen(center)
        let scale = screenFor(center)?.backingScaleFactor ?? 2
        // From where the last one was (still showing, or gone less than 3 s ago); else it appears in place.
        let animate = !moved && current != nil && cursor.opacity > 0 && (pointerVisible || Date().timeIntervalSince(lastShown) < 3)

        // The label: below what it names, else above it, else beside the cursor; never over the tip.
        let size = textSize(label, labelFont, width: 600)
        let pillSize = CGSize(width: min(size.width, 420) + 20, height: size.height + 8)
        let area = CGRect(x: screenFrame.minX, y: primaryHeight - screenFrame.maxY, width: screenFrame.width, height: screenFrame.height)
        var pillRect = CGRect(origin: CGPoint(x: (tip?.x ?? avoid.minX) + 4, y: avoid.maxY + 8), size: pillSize)
        if pillRect.maxY > area.maxY - 6 { pillRect.origin.y = avoid.minY - 8 - pillSize.height }
        if pillRect.minY < area.minY + 6, let t = tip { pillRect.origin = CGPoint(x: t.x + 22, y: t.y + 8) }
        // A tall control (a text area): beside the cursor, not far below it.
        if let t = tip, pillRect.minY - t.y > 64 || t.y - pillRect.maxY > 64 { pillRect.origin = CGPoint(x: t.x + 22, y: t.y + 8) }
        pillRect.origin.x = max(area.minX + 6, min(pillRect.minX, area.maxX - pillSize.width - 6))

        CATransaction.begin()
        CATransaction.setDisableActions(!animate)
        CATransaction.setAnimationDuration(moveMs / 1000)
        CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .easeInEaseOut))
        cursor.fillColor = color.cgColor
        cursor.contentsScale = scale
        cursor.opacity = tip != nil ? 1 : 0
        if let t = tip { cursor.position = local(t) }
        let localPill = local(pillRect)
        pill.bounds = CGRect(origin: .zero, size: pillSize)
        pill.position = CGPoint(x: localPill.midX, y: localPill.midY)
        pill.cornerRadius = pillSize.height / 2
        pill.backgroundColor = color.withAlphaComponent(0.97).cgColor
        pill.opacity = label.isEmpty ? 0 : 1
        CATransaction.commit()

        // Never popping up in place: the first time (or after a pause) the cursor glides in from a little up and to the left.
        if !animate, let t = tip {
            let glide = CABasicAnimation(keyPath: "position")
            glide.fromValue = NSValue(point: local(CGPoint(x: t.x - 70, y: t.y - 50)))
            glide.toValue = NSValue(point: local(t))
            glide.duration = max(0.12, moveMs / 1000)
            glide.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            cursor.add(glide, forKey: "glideIn")
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        pillText.removeFromSuperlayer()
        pillText = textLayer(label, labelFont, ink, scale: scale, wrap: false)
        pillText.frame = CGRect(x: 10, y: 4, width: pillSize.width - 20, height: size.height)
        pill.addSublayer(pillText)
        ripple.removeAllAnimations()
        ripple.opacity = 0
        ripple.strokeColor = color.cgColor
        ripple.fillColor = color.withAlphaComponent(0.22).cgColor
        ripple.contentsScale = scale
        CATransaction.commit()

        // A click: a small, brief ripple at the tip once the cursor is there, when the action happens.
        if click, let t = tip {
            DispatchQueue.main.asyncAfter(deadline: .now() + max(leadMs, moveMs) / 1000) { [weak self] in
                guard let self = self, self.shownId == id else { return }
                CATransaction.begin()
                CATransaction.setDisableActions(true)
                self.ripple.position = self.local(t)
                CATransaction.commit()
                let grow = CABasicAnimation(keyPath: "transform.scale")
                grow.fromValue = 0.4
                grow.toValue = 1
                let fade = CABasicAnimation(keyPath: "opacity")
                fade.fromValue = 0.9
                fade.toValue = 0
                let group = CAAnimationGroup()
                group.animations = [grow, fade]
                group.duration = 0.22
                group.timingFunction = CAMediaTimingFunction(name: .easeOut)
                self.ripple.add(group, forKey: "ripple")
            }
        }
        // A drag: the cursor travels the path to where it lets go while the drag happens.
        if let to = dragTo {
            DispatchQueue.main.asyncAfter(deadline: .now() + leadMs / 1000) { [weak self] in
                guard let self = self, self.shownId == id else { return }
                CATransaction.begin()
                CATransaction.setAnimationDuration(0.6)
                CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .easeInEaseOut))
                self.cursor.position = self.local(to)
                CATransaction.commit()
            }
        }

        CATransaction.begin()
        CATransaction.setAnimationDuration(0.12)
        pointerRoot.opacity = 1
        CATransaction.commit()
        current = tip.map { cursorBox($0) } ?? avoid
        target = avoid
        lastShown = Date()
        pointerVisible = true
        // Answered once it is on screen: where the tip is and where the label went (top-left screen points).
        var answer: [String: Any] = ["shown": id]
        if let t = tip { answer["tip"] = [Double(t.x), Double(t.y)] }
        if !label.isEmpty { answer["label"] = [Double(pillRect.minX), Double(pillRect.minY), Double(pillRect.width), Double(pillRect.height)] }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { reply(answer) }
        tick()
    }

    func done(_ m: [String: Any]) {
        let id = int(m["id"])
        let hold = max(0, min(5000, (m["holdMs"] as? NSNumber)?.doubleValue ?? 600))
        stopUntil = Date().addingTimeInterval(20)
        guard id == shownId else { return }
        hidePointer(after: hold / 1000)
    }

    func hidePointer(after seconds: TimeInterval) {
        let id = shownId
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
            guard let self = self, self.shownId == id else { return }
            CATransaction.begin()
            CATransaction.setAnimationDuration(0.3)
            self.pointerRoot.opacity = 0
            CATransaction.commit()
            self.pointerVisible = false
            self.lastShown = Date()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                guard let self = self, !self.pointerVisible, self.notes.isEmpty else { return }
                self.ripple.removeAllAnimations()
                self.panel.orderOut(nil)
            }
        }
    }

    // ---- Replies on screen (system_ui_say) ----

    /// A short reply in a card by the corner pill (top right), clear of what the pointer last pointed at; it goes after
    /// a click on it or `seconds`. Runs: {"text", "bold"?, "code"?} or {"br"}.
    func say(_ m: [String: Any]) {
        let id = int(m["id"])
        let color = hexColor(m["color"], accent)
        let seconds = max(1, min(600, (m["seconds"] as? NSNumber)?.doubleValue ?? 12))
        mode = (m["mode"] as? String) == "pause" ? "pause" : "background"
        // The person's card style (friedliver.system.cardStyle): background, text colour (4.5:1, checked by the host), size.
        let back = hexColor(m["back"], NSColor(srgbRed: 0.09, green: 0.1, blue: 0.12, alpha: 1))
        let fore = hexColor(m["fore"], .white)
        let points = textPoints(m["size"], 13)
        let light = isLight(back)
        let font = NSFont.systemFont(ofSize: points)
        let bold = NSFont.systemFont(ofSize: points, weight: .semibold)
        let mono = NSFont.monospacedSystemFont(ofSize: points - 1, weight: .regular)
        let para = NSMutableParagraphStyle()
        para.lineSpacing = 2
        let body = NSMutableAttributedString()
        for run in m["runs"] as? [[String: Any]] ?? [] {
            if (run["br"] as? Bool) == true {
                body.append(NSAttributedString(string: "\n", attributes: [.font: font, .paragraphStyle: para]))
                continue
            }
            guard let t = run["text"] as? String, !t.isEmpty else { continue }
            let code = (run["code"] as? Bool) == true
            var attrs: [NSAttributedString.Key: Any] = [.font: code ? mono : (run["bold"] as? Bool) == true ? bold : font, .foregroundColor: fore, .paragraphStyle: para]
            if code { attrs[.backgroundColor] = light ? NSColor(white: 0, alpha: 0.1) : NSColor(white: 1, alpha: 0.16) }
            body.append(NSAttributedString(string: t, attributes: attrs))
        }
        guard body.length > 0 else { reply(["said": id, "error": "empty"]); return }
        let text = body.boundingRect(with: CGSize(width: 300 * points / 13, height: 2000), options: [.usesLineFragmentOrigin, .usesFontLeading])
        let fit = CGSize(width: ceil(text.width) + 6, height: ceil(text.height) + 4)
        let size = CGSize(width: fit.width + 34, height: fit.height + 22)

        cardView.subviews.forEach { $0.removeFromSuperview() }
        let layer = cardView.layer!
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        layer.backgroundColor = back.withAlphaComponent(0.96).cgColor
        layer.cornerRadius = 10
        layer.masksToBounds = true
        layer.borderWidth = 1
        layer.borderColor = (light ? NSColor(white: 0, alpha: 0.18) : NSColor(white: 1, alpha: 0.18)).cgColor
        let stripe = CALayer()
        stripe.backgroundColor = color.cgColor
        stripe.frame = CGRect(x: 0, y: 0, width: 4, height: size.height)
        layer.addSublayer(stripe)
        CATransaction.commit()
        let label = NSTextField(labelWithAttributedString: body)
        label.lineBreakMode = .byWordWrapping
        label.maximumNumberOfLines = 0
        label.preferredMaxLayoutWidth = fit.width
        label.frame = NSRect(x: 18, y: 11, width: fit.width, height: fit.height)
        cardView.addSubview(label)

        // By the corner pill (top right, under the menu bar); below the pill's place. If what the pointer last
        // pointed at is there, at the bottom right instead: never over the target.
        let screen = current.flatMap { screenFor(CGPoint(x: $0.midX, y: $0.midY)) } ?? NSScreen.screens.first
        guard let area = screen?.visibleFrame else { reply(["said": id, "error": "noscreen"]); return }
        var frame = NSRect(x: area.maxX - size.width - 12, y: area.maxY - 8 - 30 - 10 - size.height, width: size.width, height: size.height)
        let topLeft = { (f: NSRect) in CGRect(x: f.minX, y: primaryHeight - f.maxY, width: f.width, height: f.height) }
        if let t = target, pointerVisible || Date().timeIntervalSince(lastShown) < 3, topLeft(frame).intersects(t.insetBy(dx: -8, dy: -8)) {
            frame.origin.y = area.minY + (mode == "pause" ? 18 + 30 + 10 : 18)
        }
        cardPanel.setFrame(frame, display: true)
        cardView.frame = NSRect(origin: .zero, size: size)
        cardPanel.orderFrontRegardless()
        cardId = id
        cardUntil = Date().addingTimeInterval(seconds)
        let tl = topLeft(frame)
        reply(["said": id, "card": [Double(tl.minX), Double(tl.minY), Double(tl.width), Double(tl.height)]])
    }

    func hideCard() {
        cardPanel.orderOut(nil)
        cardUntil = .distantPast
    }

    /// Stopped (the Stop pill, or the host): everything goes away at once.
    func halt() {
        hideCard()
        shownId += 1_000_000
        pointerVisible = false
        pointerRoot.opacity = 0
        clearNotes()
        panel.orderOut(nil)
        stopForced = false
        stopUntil = .distantPast
        resumeState = ""
        tick()
    }

    // ---- Notes (system_ui_annotate) ----

    /// One end of a note on screen (top-left coordinates): a control's frame, or a pixel (and size) of the window's screenshot.
    func anchor(_ m: [String: Any], _ prefix: String, _ pid: Int) -> CGRect? {
        if let n = numbers(m["\(prefix)Rect"], 4), n[2] > 0, n[3] > 0 { return CGRect(x: n[0], y: n[1], width: n[2], height: n[3]) }
        guard let at = numbers(m["\(prefix)At"], 2), let p = place(pid, at) else { return nil }
        let size = numbers(m["\(prefix)Size"], 2) ?? [0, 0]
        return CGRect(x: p.point.x, y: p.point.y, width: size[0] / p.scale, height: size[1] / p.scale)
    }

    func note(_ m: [String: Any]) {
        let id = int(m["id"])
        let pid = int(m["pid"])
        let shape = m["shape"] as? String ?? ""
        let text = m["text"] as? String ?? ""
        let color = hexColor(m["color"], accent)
        // The bubble in the person's card style when they set one (the host keeps its text at 4.5:1 on it).
        let bubbleBack = hexColor(m["back"], color)
        let ink = hexColor(m["fore"], hexColor(m["ink"], .white))
        let font = NSFont.systemFont(ofSize: textPoints(m["size"], noteFont.pointSize), weight: .medium)
        let seconds = max(1, min(600, (m["seconds"] as? NSNumber)?.doubleValue ?? 20))
        var a = anchor(m, "from", pid)
        let b = anchor(m, "to", pid)
        if a == nil && shape == "text" {
            guard let w = windowOf(pid) else { reply(["noted": id, "error": "nowindow"]); return }
            // A note with nowhere to point: at the top of the app's window.
            a = CGRect(x: w.frame.midX, y: w.frame.minY + 48, width: 0, height: 0)
        }
        guard let from = a, shape != "arrow" || b != nil else { reply(["noted": id, "error": "nowhere"]); return }
        mode = (m["mode"] as? String) == "pause" ? "pause" : "background"
        app = m["app"] as? String ?? ""
        let center = CGPoint(x: from.midX, y: from.midY)
        if mode == "background" && !onTop(pid, center) { reply(["noted": id, "hidden": true]); return }
        if !pointerVisible && notes.isEmpty { pointerRoot.opacity = 0 }
        onScreen(center)
        let scale = screenFor(center)?.backingScaleFactor ?? 2
        let group = CALayer()
        group.frame = canvas.bounds
        let stroke = CAShapeLayer()
        stroke.strokeColor = color.cgColor
        stroke.fillColor = nil
        stroke.lineWidth = 3.5
        stroke.lineCap = .round
        stroke.lineJoin = .round
        stroke.shadowColor = color.cgColor
        stroke.shadowOpacity = 0.6
        stroke.shadowRadius = 6
        stroke.shadowOffset = .zero
        let here = local(from)
        var under = CGPoint(x: here.midX, y: here.minY - 6)
        // What the note covers (the panel's coordinates): a pointer resting there shows its × (hover()).
        var covers = CGRect.null
        switch shape {
        case "circle":
            let r = from.width > 0 ? here.insetBy(dx: -10, dy: -10) : CGRect(x: here.minX - 26, y: here.minY - 26, width: 52, height: 52)
            stroke.path = CGPath(ellipseIn: r, transform: nil)
            under = CGPoint(x: r.midX, y: r.minY - 8)
            covers = r
        case "highlight":
            let r = here.insetBy(dx: -3, dy: -3)
            stroke.path = roundedPath(r, 6)
            stroke.fillColor = color.withAlphaComponent(0.18).cgColor
            stroke.lineWidth = 2
            under = CGPoint(x: r.midX, y: r.minY - 8)
            covers = r
        case "arrow":
            let start = from.width > 0 ? CGPoint(x: here.midX, y: here.midY) : here.origin
            let endRect = local(b!)
            let end = CGPoint(x: endRect.midX, y: endRect.midY)
            covers = CGRect(x: min(start.x, end.x), y: min(start.y, end.y), width: abs(end.x - start.x), height: abs(end.y - start.y)).insetBy(dx: -8, dy: -8)
            let path = CGMutablePath()
            path.move(to: start)
            path.addLine(to: end)
            let angle = atan2(end.y - start.y, end.x - start.x)
            for side in [CGFloat.pi * 0.82, -CGFloat.pi * 0.82] {
                path.move(to: end)
                path.addLine(to: CGPoint(x: end.x + 14 * cos(angle + side), y: end.y + 14 * sin(angle + side)))
            }
            stroke.path = path
            under = CGPoint(x: start.x, y: start.y - 10)
        case "text":
            stroke.path = nil
            under = CGPoint(x: here.minX, y: here.minY)
        default:
            reply(["noted": id, "error": "nowhere"])
            return
        }
        group.addSublayer(stroke)
        if !text.isEmpty {
            let size = textSize(text, font, width: 280 * font.pointSize / 13)
            let bubble = CALayer()
            let bubbleSize = CGSize(width: size.width + 24, height: size.height + 16)
            var origin = CGPoint(x: under.x - bubbleSize.width / 2, y: under.y - bubbleSize.height)
            origin.x = max(6, min(origin.x, canvas.bounds.width - bubbleSize.width - 6))
            if origin.y < 6 { origin.y = here.maxY + 12 }
            bubble.frame = CGRect(origin: origin, size: bubbleSize)
            bubble.cornerRadius = 10
            bubble.backgroundColor = bubbleBack.withAlphaComponent(0.97).cgColor
            bubble.shadowColor = NSColor.black.cgColor
            bubble.shadowOpacity = 0.28
            bubble.shadowRadius = 6
            bubble.shadowOffset = CGSize(width: 0, height: -2)
            let words = textLayer(text, font, ink, scale: scale, wrap: true)
            words.frame = CGRect(x: 12, y: 8, width: size.width + 2, height: size.height)
            bubble.addSublayer(words)
            group.addSublayer(bubble)
            covers = covers.union(bubble.frame)
        }
        group.opacity = 0
        notesRoot.addSublayer(group)
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.18)
        group.opacity = 1
        CATransaction.commit()
        notes[id]?.layer.removeFromSuperlayer()
        notes[id] = (group, Date().addingTimeInterval(seconds), covers.isNull ? global(here) : global(covers))
        stopUntil = Date().addingTimeInterval(20)
        reply(["noted": id])
        tick()
    }

    func clearNotes() {
        for (_, n) in notes { n.layer.removeFromSuperlayer() }
        notes.removeAll()
        hideCloser()
        if !pointerVisible { panel.orderOut(nil) }
    }

    /// One note goes (its × was clicked); the others stay.
    func removeNote(_ id: Int) {
        notes[id]?.layer.removeFromSuperlayer()
        notes[id] = nil
        hideCloser()
        if notes.isEmpty && !pointerVisible { panel.orderOut(nil) }
    }

    // ---- A note's ×: shown while the pointer rests on the note, at its upper-left corner ----

    func hover() {
        guard !notes.isEmpty else {
            if closeFor != nil { hideCloser() }
            return
        }
        let m = NSEvent.mouseLocation
        // On the × itself: it stays.
        if closeFor != nil, closePanel.isVisible, closePanel.frame.insetBy(dx: -2, dy: -2).contains(m) { return }
        let p = CGPoint(x: m.x, y: primaryHeight - m.y)
        // The newest note under the pointer (drawn last, so on top).
        let hit = notes.filter { $0.value.box.insetBy(dx: -6, dy: -6).contains(p) }.map { $0.key }.max()
        if hit == closeFor { return }
        if let id = hit, let n = notes[id] { showCloser(id, n.box) } else { hideCloser() }
    }

    func showCloser(_ id: Int, _ box: CGRect) {
        let size: CGFloat = 22
        // Centred on the note's upper-left corner, a little inside it, kept on its screen.
        var tl = CGPoint(x: box.minX - size / 2 + 4, y: box.minY - size / 2 + 4)
        if let screen = screenFor(CGPoint(x: box.minX, y: box.minY)) {
            let top = primaryHeight - screen.frame.maxY
            tl.x = max(screen.frame.minX + 2, min(tl.x, screen.frame.maxX - size - 2))
            tl.y = max(top + 2, tl.y)
        }
        let layer = closeView.layer!
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        layer.backgroundColor = NSColor(srgbRed: 0.09, green: 0.1, blue: 0.12, alpha: 0.95).cgColor
        layer.cornerRadius = size / 2
        layer.borderWidth = 1.5
        layer.borderColor = NSColor.white.cgColor
        let cross = CAShapeLayer()
        let path = CGMutablePath()
        path.move(to: CGPoint(x: 7, y: 7))
        path.addLine(to: CGPoint(x: size - 7, y: size - 7))
        path.move(to: CGPoint(x: size - 7, y: 7))
        path.addLine(to: CGPoint(x: 7, y: size - 7))
        cross.path = path
        cross.strokeColor = NSColor.white.cgColor
        cross.lineWidth = 2
        cross.lineCap = .round
        cross.contentsScale = screenFor(tl)?.backingScaleFactor ?? 2
        layer.addSublayer(cross)
        CATransaction.commit()
        closePanel.setFrame(NSRect(x: tl.x, y: primaryHeight - tl.y - size, width: size, height: size), display: true)
        closeView.frame = NSRect(x: 0, y: 0, width: size, height: size)
        closePanel.orderFrontRegardless()
        closeFor = id
        reply(["closer": [Double(tl.x), Double(tl.y), Double(size), Double(size)], "id": id])
    }

    func hideCloser() {
        closeFor = nil
        closePanel.orderOut(nil)
    }

    // ---- The Stop pill ----

    /// Working in the background: in the corner under the menu bar, "FriedLiver · working in Mail  ■ Stop". Paused
    /// for the person: at the bottom of the screen, "■ Stop  Esc Esc" (Esc twice stops only in that mode).
    func drawStop(_ what: String) {
        let background = mode == "background"
        let font = NSFont.systemFont(ofSize: 12, weight: .semibold)
        let scale = NSScreen.screens.first?.backingScaleFactor ?? 2
        let lead = background ? "FriedLiver · working in \(app.isEmpty ? "an app" : app)" : ""
        let tail = background ? "Stop" : "Stop    Esc Esc"
        let leadSize = lead.isEmpty ? CGSize.zero : textSize(lead, font, width: 600)
        let tailSize = textSize(tail, font, width: 300)
        let leadWidth = lead.isEmpty ? 0 : min(leadSize.width, 320) + 10
        let size = CGSize(width: 14 + leadWidth + 18 + tailSize.width + 14, height: 30)
        let layer = stopView.layer!
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        layer.backgroundColor = NSColor(srgbRed: 0.09, green: 0.1, blue: 0.12, alpha: 0.95).cgColor
        layer.cornerRadius = 15
        layer.borderWidth = 1
        layer.borderColor = NSColor(white: 1, alpha: 0.18).cgColor
        var x: CGFloat = 14
        if !lead.isEmpty {
            let words = textLayer(lead, font, NSColor(white: 1, alpha: 0.88), scale: scale, wrap: false)
            words.frame = CGRect(x: x, y: (30 - leadSize.height) / 2, width: leadWidth - 10, height: leadSize.height)
            layer.addSublayer(words)
            x += leadWidth
        }
        let square = CALayer()
        square.backgroundColor = NSColor(srgbRed: 0.93, green: 0.27, blue: 0.27, alpha: 1).cgColor
        square.cornerRadius = 2
        square.frame = CGRect(x: x, y: 10, width: 10, height: 10)
        layer.addSublayer(square)
        let stop = textLayer(tail, font, .white, scale: scale, wrap: false)
        stop.frame = CGRect(x: x + 16, y: (30 - tailSize.height) / 2, width: tailSize.width + 2, height: tailSize.height)
        layer.addSublayer(stop)
        CATransaction.commit()
        let screen = current.flatMap { screenFor(CGPoint(x: $0.midX, y: $0.midY)) } ?? NSScreen.screens.first
        guard let area = screen?.visibleFrame else { return }
        let frame = background
            ? NSRect(x: area.maxX - size.width - 12, y: area.maxY - size.height - 8, width: size.width, height: size.height)
            : NSRect(x: area.midX - size.width / 2, y: area.minY + 18, width: size.width, height: size.height)
        stopPanel.setFrame(frame, display: true)
        stopView.frame = NSRect(origin: .zero, size: size)
        stopPanel.orderFrontRegardless()
        reply(["stop": [Double(frame.minX), Double(primaryHeight - frame.maxY), Double(frame.width), Double(frame.height)]])
    }

    // ---- The resume pill (after a take-over that resumes by itself) ----

    /// Above the Stop pill: "Paused · resumes when you stop  Keep paused", then "Resuming…  Keep paused". A click keeps it paused.
    func drawResume() {
        let font = NSFont.systemFont(ofSize: 12, weight: .semibold)
        let scale = NSScreen.screens.first?.backingScaleFactor ?? 2
        let lead = resumeState == "resuming" ? "Resuming…" : "Paused · resumes when you stop"
        let tail = "Keep paused"
        let leadSize = textSize(lead, font, width: 600)
        let tailSize = textSize(tail, font, width: 300)
        let size = CGSize(width: 14 + leadSize.width + 14 + tailSize.width + 18, height: 30)
        let layer = resumeView.layer!
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        layer.backgroundColor = NSColor(srgbRed: 0.09, green: 0.1, blue: 0.12, alpha: 0.95).cgColor
        layer.cornerRadius = 15
        layer.borderWidth = 1
        layer.borderColor = (resumeState == "resuming" ? accent : NSColor(white: 1, alpha: 0.18)).cgColor
        let words = textLayer(lead, font, NSColor(white: 1, alpha: 0.92), scale: scale, wrap: false)
        words.frame = CGRect(x: 14, y: (30 - leadSize.height) / 2, width: leadSize.width + 2, height: leadSize.height)
        layer.addSublayer(words)
        let button = CALayer()
        button.backgroundColor = accent.cgColor
        button.cornerRadius = 10
        button.frame = CGRect(x: 14 + leadSize.width + 8, y: 5, width: tailSize.width + 16, height: 20)
        layer.addSublayer(button)
        let keep = textLayer(tail, font, .white, scale: scale, wrap: false)
        keep.frame = CGRect(x: button.frame.minX + 8, y: (30 - tailSize.height) / 2, width: tailSize.width + 2, height: tailSize.height)
        layer.addSublayer(keep)
        CATransaction.commit()
        let screen = current.flatMap { screenFor(CGPoint(x: $0.midX, y: $0.midY)) } ?? NSScreen.screens.first
        guard let area = screen?.visibleFrame else { return }
        // Above the Stop pill, which sits at the bottom middle while paused for the person.
        let frame = NSRect(x: area.midX - size.width / 2, y: area.minY + 18 + 30 + 10, width: size.width, height: size.height)
        resumePanel.setFrame(frame, display: true)
        resumeView.frame = NSRect(origin: .zero, size: size)
        resumePanel.orderFrontRegardless()
        reply(["resume": [Double(frame.minX), Double(primaryHeight - frame.maxY), Double(frame.width), Double(frame.height)], "state": resumeState])
    }

    func tick() {
        let now = Date()
        for (id, n) in notes where n.until <= now {
            n.layer.removeFromSuperlayer()
            notes[id] = nil
            if closeFor == id { hideCloser() }
        }
        if resumeState != resumeDrawn {
            resumeDrawn = resumeState
            if resumeState.isEmpty { resumePanel.orderOut(nil) } else { drawResume() }
        }
        if notes.isEmpty && !pointerVisible && now.timeIntervalSince(lastShown) > 1 { panel.orderOut(nil) }
        let want = stopForced || now < stopUntil || !resumeState.isEmpty ? (mode == "pause" || !resumeState.isEmpty ? "pause" : "background:\(app)") : ""
        if want != stopDrawn {
            stopDrawn = want
            if want.isEmpty { stopPanel.orderOut(nil) } else { drawStop(want) }
        }
        if cardUntil <= now && cardPanel.isVisible { hideCard() }
        if now.timeIntervalSince(lastMessage) > idleSeconds && notes.isEmpty && !stopForced && cardUntil <= now && resumeState.isEmpty { exit(0) }
    }

    func handle(_ line: String) {
        guard let data = line.data(using: .utf8), let m = (try? JSONSerialization.jsonObject(with: data, options: [])) as? [String: Any] else { return }
        lastMessage = Date()
        switch m["op"] as? String ?? "" {
        case "show": show(m)
        case "done": done(m)
        case "note": note(m)
        case "say": say(m)
        case "clear": clearNotes()
        case "halt": halt()
        case "resume":
            let state = m["state"] as? String ?? ""
            resumeState = state == "waiting" || state == "resuming" ? state : ""
            if !resumeState.isEmpty { mode = "pause" }
            tick()
        case "run":
            stopForced = (m["on"] as? Bool) == true
            if !stopForced { stopUntil = .distantPast }
            tick()
        case "quit": exit(0)
        default: break
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let overlay = Overlay()

Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        DispatchQueue.main.async { overlay.handle(line) }
    }
    DispatchQueue.main.async { exit(0) }
}

reply(["ready": true])
app.run()
