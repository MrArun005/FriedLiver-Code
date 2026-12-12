import AppKit
import CompanionCore
import WebKit

/// A borderless, see-through panel that floats over every app and Space without taking the keyboard.
final class CharacterPanel: NSPanel {
    init(size: NSSize) {
        super.init(contentRect: NSRect(origin: .zero, size: size), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        hidesOnDeactivate = false
        isMovable = false // moved by the character's own drag, so a click and a drag can be told apart
        becomesKeyOnlyIfNeeded = true
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    /// Peeking means partly below the screen's edge: the system's "keep windows on screen" must not undo it.
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        frameRect
    }
}

/// Sits over the picture and takes the pointer: hover opens the menu, a drag moves the character, a click brings it out.
final class PointerView: NSView {
    var onEnter: () -> Void = {}
    var onExit: () -> Void = {}
    var onDown: (NSPoint) -> Void = { _ in }
    var onDrag: (NSPoint) -> Void = { _ in }
    var onUp: (NSPoint) -> Void = { _ in }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseEntered(with event: NSEvent) { onEnter() }
    override func mouseExited(with event: NSEvent) { onExit() }
    override func mouseDown(with event: NSEvent) { onDown(NSEvent.mouseLocation) }
    override func mouseDragged(with event: NSEvent) { onDrag(NSEvent.mouseLocation) }
    override func mouseUp(with event: NSEvent) { onUp(NSEvent.mouseLocation) }
}

final class CharacterWindowController {
    private static let size = NSSize(width: 160, height: 160)
    /// The pointer rests this long on the character before the menu opens, so passing over it opens nothing.
    private static let hoverDelay: TimeInterval = 0.35

    private let panel = CharacterPanel(size: CharacterWindowController.size)
    private let web: WKWebView
    private let pointer = PointerView()
    private let menu: () -> NSMenu
    private let defaults = UserDefaults.standard

    private var placement: Placement = .peek
    private(set) var characterName: String
    private var hover: DispatchWorkItem?
    private var quietUntil = Date.distantPast
    private var pressAt: NSPoint?
    private var originAtPress = NSPoint.zero
    private var dragging = false

    var isPlaced: Bool { placement != .peek }

    init(menu: @escaping () -> NSMenu) {
        self.menu = menu
        characterName = Cast.valid(defaults.string(forKey: "character"))

        let configuration = WKWebViewConfiguration()
        web = WKWebView(frame: NSRect(origin: .zero, size: CharacterWindowController.size), configuration: configuration)
        web.setValue(false, forKey: "drawsBackground") // the picture alone, on nothing

        let content = NSView(frame: NSRect(origin: .zero, size: CharacterWindowController.size))
        web.autoresizingMask = [.width, .height]
        pointer.frame = content.bounds
        pointer.autoresizingMask = [.width, .height]
        content.addSubview(web)
        content.addSubview(pointer, positioned: .above, relativeTo: web)
        panel.contentView = content

        if defaults.bool(forKey: "placed") {
            placement = .placed(NSPoint(x: defaults.double(forKey: "placedX"), y: defaults.double(forKey: "placedY")))
        }

        pointer.onEnter = { [weak self] in self?.scheduleMenu() }
        pointer.onExit = { [weak self] in self?.hover?.cancel() }
        pointer.onDown = { [weak self] at in self?.press(at) }
        pointer.onDrag = { [weak self] at in self?.drag(at) }
        pointer.onUp = { [weak self] at in self?.release(at) }

        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            self?.settle(animated: false)
        }
    }

    func show() {
        loadPicture()
        settle(animated: false)
        panel.orderFrontRegardless()
    }

    // MARK: - Where it is

    private var screenFrame: NSRect {
        (panel.screen ?? NSScreen.main ?? NSScreen.screens.first)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    }

    /// The screen under a point, for a character dropped on another display.
    private func screenFrame(containing point: NSPoint) -> NSRect {
        NSScreen.screens.first { $0.frame.contains(point) }?.visibleFrame ?? screenFrame
    }

    private func settle(animated: Bool) {
        let origin: NSPoint
        switch placement {
        case .peek:
            origin = Geometry.peekOrigin(screen: (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame ?? screenFrame, size: panel.frame.size)
        case .placed(let point):
            let center = NSPoint(x: point.x + panel.frame.width / 2, y: point.y + panel.frame.height / 2)
            origin = Geometry.clamp(point, size: panel.frame.size, to: screenFrame(containing: center))
        }
        move(to: origin, animated: animated)
    }

    private func move(to origin: NSPoint, animated: Bool) {
        let frame = NSRect(origin: origin, size: panel.frame.size)
        guard animated, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            panel.setFrame(frame, display: true)
            return
        }
        NSAnimationContext.runAnimationGroup { context in
            context.duration = 0.22
            context.timingFunction = CAMediaTimingFunction(name: .easeOut)
            panel.animator().setFrame(frame, display: true)
        }
    }

    private func place(at origin: NSPoint, animated: Bool) {
        let center = NSPoint(x: origin.x + panel.frame.width / 2, y: origin.y + panel.frame.height / 2)
        let kept = Geometry.clamp(origin, size: panel.frame.size, to: screenFrame(containing: center))
        placement = .placed(kept)
        defaults.set(true, forKey: "placed")
        defaults.set(Double(kept.x), forKey: "placedX")
        defaults.set(Double(kept.y), forKey: "placedY")
        move(to: kept, animated: animated)
    }

    /// Back to peeking from the bottom edge, as if untouched.
    func tuckAway() {
        placement = .peek
        defaults.set(false, forKey: "placed")
        settle(animated: true)
    }

    /// Out whole, straight above where it peeks.
    func bringOut() {
        let screen = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame ?? screenFrame
        place(at: Geometry.risenOrigin(screen: screen, size: panel.frame.size), animated: true)
    }

    // MARK: - The pointer

    private func press(_ at: NSPoint) {
        hover?.cancel()
        pressAt = at
        originAtPress = panel.frame.origin
        dragging = false
    }

    private func drag(_ at: NSPoint) {
        guard let start = pressAt else { return }
        if !dragging, Geometry.isDrag(from: start, to: at) { dragging = true }
        guard dragging else { return }
        // It follows the pointer anywhere; where it may rest is decided on release.
        panel.setFrameOrigin(NSPoint(x: originAtPress.x + at.x - start.x, y: originAtPress.y + at.y - start.y))
    }

    private func release(_ at: NSPoint) {
        defer { pressAt = nil; dragging = false }
        if dragging {
            place(at: panel.frame.origin, animated: true)
            quietUntil = Date().addingTimeInterval(0.6) // dropped under the pointer: no menu until it leaves and returns
            return
        }
        // A click: out it comes if it was peeking, and the menu opens.
        if placement == .peek { bringOut() }
        openMenu()
    }

    private func scheduleMenu() {
        hover?.cancel()
        guard pressAt == nil, Date() >= quietUntil else { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.pressAt == nil, NSEvent.pressedMouseButtons == 0 else { return }
            self.openMenu()
        }
        hover = work
        DispatchQueue.main.asyncAfter(deadline: .now() + CharacterWindowController.hoverDelay, execute: work)
    }

    private func openMenu() {
        hover?.cancel()
        // Beside the character, on the side with more room.
        let onRight = panel.frame.midX < screenFrame.midX
        let at = NSPoint(x: onRight ? pointer.bounds.maxX - 8 : pointer.bounds.minX - 4, y: pointer.bounds.midY + 20)
        menu().popUp(positioning: nil, at: at, in: pointer)
        quietUntil = Date().addingTimeInterval(0.6)
    }

    // MARK: - The picture

    func setCharacter(_ name: String) {
        characterName = Cast.valid(name)
        defaults.set(characterName, forKey: "character")
        loadPicture()
    }

    private func loadPicture() {
        let svg = CharacterArt.svg(named: characterName) ?? CharacterArt.placeholder
        let html = """
        <!doctype html><meta charset="utf-8">
        <style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}svg{display:block;width:100%;height:100%}</style>
        \(svg)
        """
        web.loadHTMLString(html, baseURL: nil)
    }
}

enum CharacterArt {
    /// The app's own Resources/characters; beside the sources when run with `swift run`.
    static func svg(named name: String) -> String? {
        let file = "\(Cast.valid(name)).svg"
        let places = [
            Bundle.main.resourceURL?.appendingPathComponent("characters"),
            URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Resources/characters"),
        ]
        for case let folder? in places {
            if let text = try? String(contentsOf: folder.appendingPathComponent(file), encoding: .utf8) { return text }
        }
        return nil
    }

    /// Drawn when the art is missing, so the app is still there to click.
    static let placeholder = """
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><circle cx="120" cy="120" r="84" fill="#d97757"/><circle cx="92" cy="104" r="11" fill="#fff"/><circle cx="148" cy="104" r="11" fill="#fff"/><path d="M86 146q34 30 68 0" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/></svg>
    """
}
