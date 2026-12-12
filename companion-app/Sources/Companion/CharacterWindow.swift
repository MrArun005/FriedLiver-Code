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

/// Sits over the picture and takes the pointer: hover shows the toolbar, a drag moves the character, a click brings it out.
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
    /// The pointer rests this long on the character before the toolbar shows, so passing over it shows nothing.
    private static let hoverDelay: TimeInterval = 0.3
    /// And the toolbar stays this long after the pointer leaves, time enough to reach it.
    private static let leaveDelay: TimeInterval = 0.5

    private let panel = CharacterPanel(size: CharacterWindowController.size)
    private let web: WKWebView
    private let pointer = PointerView()
    private let actions: () -> [ToolbarAction]
    private let toolbar = ToolbarController()
    private let store: CharacterStore
    private let defaults = UserDefaults.standard

    private var placement: Placement = .peek
    private var hover: DispatchWorkItem?
    private var leave: DispatchWorkItem?
    private var quietUntil = Date.distantPast
    private var onCharacter = false
    private var onToolbar = false
    /// A list opened from a toolbar button is showing: the toolbar stays until it closes.
    var listOpen = false { didSet { if !listOpen { scheduleHide() } } }
    private var pressAt: NSPoint?
    private var originAtPress = NSPoint.zero
    private var dragging = false

    var isPlaced: Bool { placement != .peek }

    init(store: CharacterStore, actions: @escaping () -> [ToolbarAction]) {
        self.store = store
        self.actions = actions

        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false // a picture is shown, nothing runs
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

        pointer.onEnter = { [weak self] in self?.onCharacter = true; self?.scheduleToolbar() }
        pointer.onExit = { [weak self] in self?.onCharacter = false; self?.hover?.cancel(); self?.scheduleHide() }
        toolbar.onPointerInside = { [weak self] inside in self?.onToolbar = inside; if !inside { self?.scheduleHide() } }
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
        toolbar.hide()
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
        toolbar.hide()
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
            quietUntil = Date().addingTimeInterval(0.6) // dropped under the pointer: no toolbar until it leaves and returns
            return
        }
        // A click: out it comes if it was peeking, and the toolbar shows at once.
        if placement == .peek { bringOut() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in self?.showToolbar() }
    }

    private func scheduleToolbar() {
        hover?.cancel()
        leave?.cancel()
        guard pressAt == nil, Date() >= quietUntil, !toolbar.isVisible else { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.pressAt == nil, NSEvent.pressedMouseButtons == 0 else { return }
            self.showToolbar()
        }
        hover = work
        DispatchQueue.main.asyncAfter(deadline: .now() + CharacterWindowController.hoverDelay, execute: work)
    }

    /// The toolbar, beside the character where it rests now.
    func showToolbar() {
        hover?.cancel()
        leave?.cancel()
        let center = NSPoint(x: panel.frame.midX, y: max(panel.frame.midY, screenFrame.minY + 1))
        // While it peeks, only its top shows: the toolbar sits over what is seen, not over the hidden part.
        var seen = panel.frame
        let bottom = screenFrame(containing: center).minY
        if seen.minY < bottom { seen = NSRect(x: seen.minX, y: bottom, width: seen.width, height: max(1, seen.maxY - bottom)) }
        toolbar.show(actions(), beside: seen, on: screenFrame(containing: center))
    }

    /// The toolbar goes when the pointer has left the character and the toolbar, and no list is open.
    private func scheduleHide() {
        leave?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.onCharacter, !self.onToolbar, !self.listOpen else { return }
            self.toolbar.hide()
        }
        leave = work
        DispatchQueue.main.asyncAfter(deadline: .now() + CharacterWindowController.leaveDelay, execute: work)
    }

    // MARK: - The picture

    func setCharacter(_ choice: CharacterChoice) {
        store.choice = choice
        loadPicture()
    }

    func loadPicture() {
        web.loadHTMLString(store.html(for: store.choice), baseURL: nil)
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
