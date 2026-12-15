// friedliver-pointer: the FriedLiver pointer on macOS (src/host/pointerOverlay.ts; docs/SYSTEM-CONTROL.md, "Seeing
// what it does"). While app control acts, a soft ring around the control (or a pointer and a ring at a point), with a
// label naming the action; the notes an agent draws to explain (system_ui_annotate); and a small Stop pill.
//
//   friedliver-pointer <idle ms>
//
// Reads one JSON message a line on standard input (the host's data, nothing else) and answers one JSON line each on
// standard output: {"ready":true}, {"shown":id[,"hidden"|"error"]}, {"noted":id[,"hidden"|"error"]}, {"stop":[x,y,w,h]}
// when the Stop pill shows, {"event":"stop"} when it is clicked. Coordinates: `rect` in screen points from the top-left
// of the main display (as CGEvent and the Accessibility API use them); `at`, `to` and sizes in pixels of a screenshot
// of the app's front window (`pid`), placed on screen here as friedliver-ui places them. Quits when standard input
// closes, or after <idle ms> with nothing to show.
//
// What it draws never takes the focus or a click: borderless non-activating panels that ignore the mouse, above other
// windows, on every Space, not in the Dock, the app switcher or Mission Control (an accessory app). Only the Stop pill
// takes a click, without activating anything. They show in screen recordings, but a window screenshot (screencapture
// -l, system_screenshot_window) is of that window alone, so the agent sees the real app. While the person works
// ("background"), the ring shows only where the app's window is the one on top; the corner pill says the rest.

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

final class Overlay {
    let panel = makePanel(clickable: false)
    let canvas = Canvas(frame: NSRect(x: 0, y: 0, width: 10, height: 10))
    let pointerRoot = CALayer()
    let notesRoot = CALayer()
    let ring = CAShapeLayer()
    let pulse = CAShapeLayer()
    let line = CAShapeLayer()
    let endRing = CAShapeLayer()
    let cursor = CAShapeLayer()
    let pill = CALayer()
    var pillText = CATextLayer()
    let labelFont = NSFont.systemFont(ofSize: 12, weight: .semibold)
    let noteFont = NSFont.systemFont(ofSize: 13, weight: .medium)

    var screenFrame = CGRect.zero // the panel's screen, AppKit coordinates
    var current: CGRect? // where the pointer last was, top-left coordinates
    var lastShown = Date.distantPast
    var shownId = 0
    var pointerVisible = false
    var notes: [Int: (layer: CALayer, until: Date)] = [:]

    let stopPanel = makePanel(clickable: true)
    let stopView = StopView(frame: NSRect(x: 0, y: 0, width: 160, height: 30))
    var stopUntil = Date.distantPast
    var stopForced = false
    var stopDrawn = ""
    var mode = "background"
    var app = ""
    var lastMessage = Date()

    init() {
        canvas.wantsLayer = true
        panel.contentView = canvas
        let root = canvas.layer!
        root.addSublayer(notesRoot)
        root.addSublayer(pointerRoot)
        for layer in [pulse, line, endRing, ring, cursor] { pointerRoot.addSublayer(layer) }
        pointerRoot.addSublayer(pill)
        pill.addSublayer(pillText)
        pointerRoot.opacity = 0
        line.fillColor = nil
        line.lineWidth = 3
        line.lineDashPattern = [7, 5]
        line.lineCap = .round
        endRing.fillColor = nil
        endRing.lineWidth = 3
        ring.lineWidth = 3
        ring.shadowRadius = 9
        ring.shadowOpacity = 0.75
        ring.shadowOffset = .zero
        pulse.fillColor = nil
        pulse.lineWidth = 2
        cursor.lineWidth = 1.5
        cursor.strokeColor = NSColor.white.cgColor
        cursor.lineJoin = .round
        cursor.shadowColor = NSColor.black.cgColor
        cursor.shadowOpacity = 0.35
        cursor.shadowRadius = 2
        cursor.shadowOffset = CGSize(width: 0, height: -1)
        // FriedLiver's pointer: an arrow with its tip on the point (AppKit's y goes up).
        let arrow = CGMutablePath()
        let points: [(CGFloat, CGFloat)] = [(0, 0), (0, -17), (4.5, -13), (7.5, -20), (10, -19), (7, -12.5), (12.5, -12.5)]
        arrow.move(to: CGPoint(x: points[0].0, y: points[0].1))
        for p in points.dropFirst() { arrow.addLine(to: CGPoint(x: p.0, y: p.1)) }
        arrow.closeSubpath()
        cursor.path = arrow
        cursor.bounds = .zero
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
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.tick() }
    }

    // Top-left screen coordinates to the panel's own (its screen's).
    func local(_ p: CGPoint) -> CGPoint {
        let c = cocoa(p)
        return CGPoint(x: c.x - screenFrame.minX, y: c.y - screenFrame.minY)
    }

    func local(_ r: CGRect) -> CGRect {
        CGRect(origin: local(CGPoint(x: r.minX, y: r.maxY)), size: r.size)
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
        var target: CGRect
        var point: CGPoint? = nil
        var dragTo: CGPoint? = nil
        switch kind {
        case "frame":
            guard let n = numbers(m["rect"], 4), n[2] > 0, n[3] > 0 else { return }
            target = CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
        case "point", "drag":
            guard let at = numbers(m["at"], 2), let p = place(pid, at) else { reply(["shown": id, "error": "nowindow"]); return }
            point = p.point
            target = CGRect(x: p.point.x - 18, y: p.point.y - 18, width: 36, height: 36)
            if kind == "drag", let to = numbers(m["to"], 2), let q = place(pid, to) { dragTo = q.point }
        case "window":
            guard let w = windowOf(pid) else { reply(["shown": id, "error": "nowindow"]); return }
            target = w.frame
        default:
            return
        }
        // The next action takes the notes away.
        clearNotes()
        mode = (m["mode"] as? String) == "pause" ? "pause" : "background"
        app = m["app"] as? String ?? ""
        stopUntil = Date().addingTimeInterval(20)
        shownId = id
        // In the background, nothing over the person's work: only where that app's window is the one on top.
        if mode == "background" && !onTop(pid, CGPoint(x: target.midX, y: target.midY)) {
            hidePointer(after: 0)
            reply(["shown": id, "hidden": true])
            return
        }
        let moved = onScreen(CGPoint(x: target.midX, y: target.midY))
        let scale = screenFor(CGPoint(x: target.midX, y: target.midY))?.backingScaleFactor ?? 2
        // From where the last one was (still showing, or gone less than 3 s ago); else it appears in place.
        let animate = !moved && current != nil && (pointerVisible || Date().timeIntervalSince(lastShown) < 3)
        let ringRect = local(point != nil ? target : target.insetBy(dx: -4, dy: -4))
        let radius: CGFloat = point != nil ? 18 : 8

        CATransaction.begin()
        CATransaction.setDisableActions(!animate)
        CATransaction.setAnimationDuration(moveMs / 1000)
        CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .easeOut))
        ring.path = roundedPath(ringRect, radius)
        ring.strokeColor = color.cgColor
        ring.fillColor = color.withAlphaComponent(point != nil ? 0.16 : 0.1).cgColor
        ring.shadowColor = color.cgColor
        cursor.fillColor = color.cgColor
        cursor.opacity = point != nil ? 1 : 0
        if let p = point { cursor.position = local(p) }
        line.strokeColor = color.withAlphaComponent(0.7).cgColor
        endRing.strokeColor = color.cgColor
        if let p = point, let to = dragTo {
            let path = CGMutablePath()
            path.move(to: local(p))
            path.addLine(to: local(to))
            line.path = path
            endRing.path = CGPath(ellipseIn: CGRect(x: local(to).x - 10, y: local(to).y - 10, width: 20, height: 20), transform: nil)
        } else {
            line.path = nil
            endRing.path = nil
        }
        // The label: under the target, or above it near the bottom of the screen.
        let size = textSize(label, labelFont, width: 600)
        let pillSize = CGSize(width: min(size.width, 420) + 20, height: size.height + 8)
        var origin = point != nil ? CGPoint(x: ringRect.midX + 14, y: ringRect.minY - 14 - pillSize.height) : CGPoint(x: ringRect.minX, y: ringRect.minY - 8 - pillSize.height)
        if origin.y < 6 { origin.y = ringRect.maxY + 8 }
        origin.x = max(6, min(origin.x, canvas.bounds.width - pillSize.width - 6))
        pill.bounds = CGRect(origin: .zero, size: pillSize)
        pill.position = CGPoint(x: origin.x + pillSize.width / 2, y: origin.y + pillSize.height / 2)
        pill.cornerRadius = pillSize.height / 2
        pill.backgroundColor = color.withAlphaComponent(0.97).cgColor
        pill.opacity = label.isEmpty ? 0 : 1
        CATransaction.commit()

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        pillText.removeFromSuperlayer()
        pillText = textLayer(label, labelFont, ink, scale: scale, wrap: false)
        pillText.frame = CGRect(x: 10, y: 4, width: pillSize.width - 20, height: size.height)
        pill.addSublayer(pillText)
        pulse.removeAllAnimations()
        if point != nil {
            pulse.frame = ringRect
            pulse.path = CGPath(ellipseIn: CGRect(origin: .zero, size: ringRect.size), transform: nil)
            pulse.strokeColor = color.cgColor
            let grow = CABasicAnimation(keyPath: "transform.scale")
            grow.fromValue = 1
            grow.toValue = 1.7
            let fade = CABasicAnimation(keyPath: "opacity")
            fade.fromValue = 0.7
            fade.toValue = 0
            let group = CAAnimationGroup()
            group.animations = [grow, fade]
            group.duration = 1.1
            group.repeatCount = .infinity
            pulse.add(group, forKey: "pulse")
            pulse.opacity = 0
        } else {
            pulse.path = nil
        }
        CATransaction.commit()

        // A drag: the pointer travels to where it lets go while the drag happens.
        if let to = dragTo {
            DispatchQueue.main.asyncAfter(deadline: .now() + leadMs / 1000) { [weak self] in
                guard let self = self, self.shownId == id else { return }
                CATransaction.begin()
                CATransaction.setAnimationDuration(0.6)
                self.cursor.position = self.local(to)
                CATransaction.commit()
            }
        }

        CATransaction.begin()
        CATransaction.setAnimationDuration(0.12)
        pointerRoot.opacity = 1
        CATransaction.commit()
        current = target
        lastShown = Date()
        pointerVisible = true
        // Answered once it is on screen.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { reply(["shown": id]) }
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
                self.pulse.removeAllAnimations()
                self.panel.orderOut(nil)
            }
        }
    }

    /// Stopped (the Stop pill, or the host): everything goes away at once.
    func halt() {
        shownId += 1_000_000
        pointerVisible = false
        pointerRoot.opacity = 0
        clearNotes()
        panel.orderOut(nil)
        stopForced = false
        stopUntil = .distantPast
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
        let ink = hexColor(m["ink"], .white)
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
        switch shape {
        case "circle":
            let r = from.width > 0 ? here.insetBy(dx: -10, dy: -10) : CGRect(x: here.minX - 26, y: here.minY - 26, width: 52, height: 52)
            stroke.path = CGPath(ellipseIn: r, transform: nil)
            under = CGPoint(x: r.midX, y: r.minY - 8)
        case "highlight":
            let r = here.insetBy(dx: -3, dy: -3)
            stroke.path = roundedPath(r, 6)
            stroke.fillColor = color.withAlphaComponent(0.18).cgColor
            stroke.lineWidth = 2
            under = CGPoint(x: r.midX, y: r.minY - 8)
        case "arrow":
            let start = from.width > 0 ? CGPoint(x: here.midX, y: here.midY) : here.origin
            let endRect = local(b!)
            let end = CGPoint(x: endRect.midX, y: endRect.midY)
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
            let size = textSize(text, noteFont, width: 280)
            let bubble = CALayer()
            let bubbleSize = CGSize(width: size.width + 24, height: size.height + 16)
            var origin = CGPoint(x: under.x - bubbleSize.width / 2, y: under.y - bubbleSize.height)
            origin.x = max(6, min(origin.x, canvas.bounds.width - bubbleSize.width - 6))
            if origin.y < 6 { origin.y = here.maxY + 12 }
            bubble.frame = CGRect(origin: origin, size: bubbleSize)
            bubble.cornerRadius = 10
            bubble.backgroundColor = color.withAlphaComponent(0.97).cgColor
            bubble.shadowColor = NSColor.black.cgColor
            bubble.shadowOpacity = 0.28
            bubble.shadowRadius = 6
            bubble.shadowOffset = CGSize(width: 0, height: -2)
            let words = textLayer(text, noteFont, ink, scale: scale, wrap: true)
            words.frame = CGRect(x: 12, y: 8, width: size.width + 2, height: size.height)
            bubble.addSublayer(words)
            group.addSublayer(bubble)
        }
        group.opacity = 0
        notesRoot.addSublayer(group)
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.18)
        group.opacity = 1
        CATransaction.commit()
        notes[id]?.layer.removeFromSuperlayer()
        notes[id] = (group, Date().addingTimeInterval(seconds))
        stopUntil = Date().addingTimeInterval(20)
        reply(["noted": id])
        tick()
    }

    func clearNotes() {
        for (_, n) in notes { n.layer.removeFromSuperlayer() }
        notes.removeAll()
        if !pointerVisible { panel.orderOut(nil) }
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

    func tick() {
        let now = Date()
        for (id, n) in notes where n.until <= now {
            n.layer.removeFromSuperlayer()
            notes[id] = nil
        }
        if notes.isEmpty && !pointerVisible && now.timeIntervalSince(lastShown) > 1 { panel.orderOut(nil) }
        let want = stopForced || now < stopUntil ? (mode == "pause" ? "pause" : "background:\(app)") : ""
        if want != stopDrawn {
            stopDrawn = want
            if want.isEmpty { stopPanel.orderOut(nil) } else { drawStop(want) }
        }
        if now.timeIntervalSince(lastMessage) > idleSeconds && notes.isEmpty && !stopForced { exit(0) }
    }

    func handle(_ line: String) {
        guard let data = line.data(using: .utf8), let m = (try? JSONSerialization.jsonObject(with: data, options: [])) as? [String: Any] else { return }
        lastMessage = Date()
        switch m["op"] as? String ?? "" {
        case "show": show(m)
        case "done": done(m)
        case "note": note(m)
        case "clear": clearNotes()
        case "halt": halt()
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
