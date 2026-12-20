import AppKit
import CompanionCore
import WebKit

extension NSWindow.Level {
    /// Just in front of the Dock: the character peeks from the screen's own bottom edge, where the Dock
    /// would otherwise cover it. Menus still open over it.
    static let companion = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.dockWindow)) + 1)
}

extension NSWindow {
    /// Shown on the Space you are in, and on every other. A panel for every Space that was hidden while a
    /// full-screen Space opened is never added to that Space, and ordering it front does not add it either:
    /// it "shows" where you are not. Only then is it taken off "every Space" and put back, which adds it.
    func showOnEverySpace() {
        orderFrontRegardless()
        guard !isOnActiveSpace else { return } // the usual case: ordered front, and nothing else is touched
        let all = collectionBehavior.union(.canJoinAllSpaces)
        collectionBehavior = all.subtracting(.canJoinAllSpaces)
        // ponytail: put back on the next turn; undone at once, macOS skips it. "Move to the active Space" is
        // not needed for this, and is left alone: a window moved between Spaces is a risk to a full-screen app.
        DispatchQueue.main.async { [weak self] in self?.collectionBehavior = all }
    }
}

/// A borderless, see-through panel that floats over every app and Space without taking the keyboard.
final class CharacterPanel: NSPanel {
    init(size: NSSize) {
        super.init(contentRect: NSRect(origin: .zero, size: size), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        level = .companion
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

/// Sits over the picture and takes the pointer: a drag moves the character, a click
/// brings it out, a right click (or Control-click) opens the app's menu, not the web view's picture menu.
final class PointerView: NSView {
    var onEnter: () -> Void = {}
    var onExit: () -> Void = {}
    var onDown: (NSPoint) -> Void = { _ in }
    var onDrag: (NSPoint) -> Void = { _ in }
    var onUp: (NSPoint) -> Void = { _ in }
    var onMenu: (NSEvent) -> Void = { _ in }
    /// Something is being dragged over it (or has left), and what was dropped: files, or a piece of text.
    var onDragOver: (Bool) -> Void = { _ in }
    var onDrop: ([URL], String?) -> Void = { _, _ in }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        registerForDraggedTypes([.fileURL, .string])
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        onDragOver(true)
        return .copy
    }

    override func draggingExited(_ sender: NSDraggingInfo?) { onDragOver(false) }
    override func draggingEnded(_ sender: NSDraggingInfo) { onDragOver(false) }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let board = sender.draggingPasteboard
        let files = (board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
        let text = files.isEmpty ? board.string(forType: .string) : nil
        guard !files.isEmpty || text != nil else { return false }
        onDrop(files, text)
        return true
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseEntered(with event: NSEvent) { onEnter() }
    override func mouseExited(with event: NSEvent) { onExit() }
    override func mouseDown(with event: NSEvent) {
        if event.modifierFlags.contains(.control) { onMenu(event) } else { onDown(NSEvent.mouseLocation) }
    }
    override func rightMouseDown(with event: NSEvent) { onMenu(event) }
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
    /// What it wears: its headphones while music plays, z's over its head while it sleeps.
    private let phones = NSView()
    private var phonesFit: String?
    private let progress = NSProgressIndicator()
    /// A blue ring behind the character while it listens to you.
    private let ring = CAShapeLayer()
    /// A red dot on the character while it takes notes of a call: always there until it stops.
    private let recordDot = CALayer()
    private let actions: () -> [ToolbarAction]
    private let toolbar = ToolbarController()
    private let bubble = BubbleController()
    private let shelfPanel = ShelfController()
    private let store: CharacterStore
    private let stage: StageController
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
    /// Its move is on the stage: the window here is out of sight and takes nothing from the pointer.
    private(set) var performing = false
    /// It has made its entrance. A move is for once: seen each time it comes out, it would be noise.
    private var entered = false

    var isPlaced: Bool { placement != .peek }
    /// The app's menu, the menu bar's, for a right click on the character.
    var menu: () -> NSMenu? = { nil }
    /// Files or text dropped on the character.
    var dropped: ([URL], String?) -> Void = { _, _ in }
    /// Its bar of buttons is up.
    var barShowing: Bool { toolbar.isVisible }
    /// It moved (dragged, brought out, tucked away): what stands on its head follows, and so does the toolbar.
    var moved: () -> Void = {}
    /// Called when it is dragged somewhere and let go.
    var placedByHand: () -> Void = {}
    /// Something is held over its head (Claude's notifications): it does not stroll off with it.
    var holdStill = false { didSet { if holdStill { stopStroll(); hover?.cancel(); toolbar.hide() } } } // and no bar of buttons: the notification has the place to itself
    /// It came out for the first time since the app started.
    var cameOut: () -> Void = {}
    private var greeted = false
    /// The helper hidden (on unless Show the Helper is ticked): the character never shows, nor its bubble, bar, shelf, moves
    /// or powers; what it would say goes to `sayInstead` (the orb's chip), and what is placed over it goes over `standIn`
    /// (the orb). Everything else it keeps (its choice, its place), for when it is shown again.
    var hidden = false {
        didSet {
            guard hidden != oldValue else { return }
            if hidden {
                hover?.cancel()
                toolbar.hide()
                bubble.dismiss()
                shelfPanel.hide()
                panel.orderOut(nil)
                life?.invalidate() // no strolling out of sight
                life = nil
            } else {
                show()
            }
        }
    }
    /// What it would have said in its bubble while hidden: the line, whether it matters (stays longer), and where a click leads.
    var sayInstead: (String, Bool, (() -> Void)?) -> Void = { _, _, _ in }
    /// Where things placed over it go while it is hidden.
    var standIn: () -> (frame: NSRect, screen: NSRect)? = { nil }

    init(store: CharacterStore, stage: StageController, actions: @escaping () -> [ToolbarAction]) {
        self.store = store
        self.stage = stage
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
        phones.frame = content.bounds
        phones.autoresizingMask = [.width, .height]
        phones.wantsLayer = true
        phones.isHidden = true
        content.addSubview(phones, positioned: .above, relativeTo: web) // over the picture, under the pointer
        // A thin line across the top while an update downloads; hidden otherwise.
        progress.frame = NSRect(x: 24, y: CharacterWindowController.size.height - 8, width: CharacterWindowController.size.width - 48, height: 4)
        progress.style = .bar
        progress.isIndeterminate = true
        progress.controlSize = .small
        progress.isHidden = true
        progress.autoresizingMask = [.width, .minYMargin]
        content.addSubview(progress, positioned: .above, relativeTo: pointer)
        panel.contentView = content
        content.wantsLayer = true
        let size = CharacterWindowController.size
        ring.frame = NSRect(origin: .zero, size: size)
        ring.path = CGPath(ellipseIn: CGRect(x: 12, y: 6, width: size.width - 24, height: size.width - 24), transform: nil)
        ring.fillColor = NSColor.voiceAccent.withAlphaComponent(0.12).cgColor
        ring.strokeColor = NSColor.voiceAccent.withAlphaComponent(0.85).cgColor
        ring.lineWidth = 3
        ring.opacity = 0
        content.layer?.insertSublayer(ring, at: 0)
        recordDot.frame = CGRect(x: size.width - 30, y: size.height - 34, width: 14, height: 14)
        recordDot.cornerRadius = 7
        recordDot.backgroundColor = NSColor.systemRed.cgColor
        recordDot.borderColor = NSColor.white.cgColor
        recordDot.borderWidth = 2.5
        recordDot.opacity = 0
        recordDot.zPosition = 10
        content.layer?.addSublayer(recordDot)

        if defaults.bool(forKey: "placed") {
            placement = .placed(NSPoint(x: defaults.double(forKey: "placedX"), y: defaults.double(forKey: "placedY")))
        }

        pointer.onEnter = { [weak self] in self?.onCharacter = true; self?.scheduleToolbar() }
        pointer.onExit = { [weak self] in self?.onCharacter = false; self?.hover?.cancel(); self?.scheduleHide() }
        toolbar.onChange = { [weak self] in self?.moved() }
        toolbar.onPointerInside = { [weak self] inside in self?.onToolbar = inside; if !inside { self?.scheduleHide() } }
        pointer.onDown = { [weak self] at in self?.press(at) }
        pointer.onDrag = { [weak self] at in self?.drag(at) }
        pointer.onUp = { [weak self] at in self?.release(at) }
        pointer.onDrop = { [weak self] files, text in self?.dropped(files, text) }
        pointer.onDragOver = { [weak self] over in
            guard let self, over, !self.performing, self.placement == .peek else { return }
            self.bringOut() // it comes out to take what is being carried to it
        }
        pointer.onMenu = { [weak self] event in
            guard let self, !self.performing, let menu = self.menu() else { return }
            self.hover?.cancel()
            self.toolbar.hide()
            NSMenu.popUpContextMenu(menu, with: event, for: self.pointer)
        }

        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            self?.settle(animated: false)
        }
    }

    func show() {
        loadPicture()
        settle(animated: false)
        guard !hidden else { return }
        panel.orderFrontRegardless()
        live()
    }

    // MARK: - Where it is

    private var screenFrame: NSRect {
        (panel.screen ?? NSScreen.main ?? NSScreen.screens.first)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    }

    /// The screen it peeks from: where it stands when it is out, clear of the Dock.
    private var peekScreen: NSRect {
        (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame ?? screenFrame
    }

    /// That screen to its very edges. It peeks from the bottom one: the Dock's strip is not an edge, and
    /// beside a Dock that does not reach the corner the whole character would show.
    private var peekEdge: NSRect {
        (NSScreen.main ?? NSScreen.screens.first)?.frame ?? screenFrame
    }

    /// The screen under a point, for a character dropped on another display.
    private func screenFrame(containing point: NSPoint) -> NSRect {
        NSScreen.screens.first { $0.frame.contains(point) }?.visibleFrame ?? screenFrame
    }

    private func settle(animated: Bool) {
        let origin: NSPoint
        switch placement {
        case .peek:
            origin = Geometry.peekOrigin(screen: peekEdge, size: panel.frame.size)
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
            moved()
            followToolbar()
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.26) { [weak self] in self?.moved(); self?.followToolbar() } // once it has arrived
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
        guard !performing, !hidden else { return }
        toolbar.hide()
        bubble.dismiss()
        shelfPanel.hide()
        placement = .peek
        defaults.set(false, forKey: "placed")
        settle(animated: true)
    }

    /// Out whole, straight above where it peeks. The first time, a character with a move arrives by it.
    func bringOut() {
        guard !performing, !hidden else { return }
        let origin = Geometry.risenOrigin(screen: peekScreen, size: panel.frame.size)
        if !entered, let art = act { enter(art, at: origin) } else { place(at: origin, animated: true) }
        if !greeted {
            greeted = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in self?.cameOut() }
        }
    }

    // MARK: - What it says, and what it holds

    /// The part of it that shows, and the screen that part is on.
    private var seen: (frame: NSRect, screen: NSRect) {
        let center = NSPoint(x: panel.frame.midX, y: max(panel.frame.midY, screenFrame.minY + 1))
        var frame = panel.frame
        let bottom = placement == .peek ? peekEdge.minY : screenFrame(containing: center).minY
        if frame.minY < bottom { frame = NSRect(x: frame.minX, y: bottom, width: frame.width, height: max(1, frame.maxY - bottom)) }
        return (frame, screenFrame(containing: center))
    }

    /// A line in a bubble over its head; with `hop`, it hops as it says it.
    func say(_ text: String, sticky: Bool = false, hop: Bool = false, onClick: (() -> Void)? = nil) {
        if hidden { return sayInstead(text, sticky, onClick) }
        guard !performing else { return }
        stopStroll()
        let place = seen
        bubble.say(text, over: place.frame, on: place.screen, lift: toolbar.isVisible ? 46 : 0, sticky: sticky, onClick: onClick)
        if hop { self.hop() }
    }

    /// A small hop where it stands.
    func hop() {
        guard isPlaced, !performing, !hidden, pressAt == nil, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
        let rest = panel.frame
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = 0.14
            context.timingFunction = CAMediaTimingFunction(name: .easeOut)
            panel.animator().setFrame(rest.offsetBy(dx: 0, dy: 16), display: true)
        }, completionHandler: { [weak self] in
            guard let self, self.pressAt == nil, !self.performing else { return }
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.18
                context.timingFunction = CAMediaTimingFunction(name: .easeIn)
                self.panel.animator().setFrame(rest, display: true)
            }
        })
    }

    /// The shelf beside it; with nothing on it, the shelf goes.
    func showShelf(_ items: [ShelfItem], copy: @escaping (String) -> Void, remove: @escaping (Int) -> Void) {
        guard !performing, !hidden else { return }
        let place = seen
        shelfPanel.show(items, beside: place.frame, on: place.screen, copy: copy, remove: remove)
    }

    func hideShelf() { shelfPanel.hide() }

    /// Where the character shows, for something to be placed over it (the prompt box).
    var whereItShows: (frame: NSRect, screen: NSRect) { hidden ? standIn() ?? seen : seen }
    var shelfShowing: Bool { shelfPanel.isVisible }

    /// A thin line across the character while an update downloads. Out it comes, so the line is on screen.
    func showUpdating(_ on: Bool) {
        if on, !isPlaced, !performing { bringOut() }
        progress.isHidden = !on
        if on { progress.startAnimation(nil) } else { progress.stopAnimation(nil) }
    }

    // MARK: - Listening

    /// The ring that says it is listening; it breathes with your voice.
    private(set) var listening = false
    /// Clicked while it listens.
    var clickedWhileListening: () -> Void = {}

    func setListening(_ on: Bool) {
        listening = on
        if on {
            hover?.cancel()
            toolbar.hide()
            stopStroll()
            if !isPlaced { bringOut() }
        }
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.2)
        ring.opacity = on ? 1 : 0
        CATransaction.commit()
        if !on { setVoiceLevel(0) }
    }

    /// Taking notes: the red dot, and the character out where it can be seen.
    private(set) var recording = false

    func setRecording(_ on: Bool) {
        recording = on
        if on, !isPlaced { bringOut() }
        recordDot.removeAllAnimations()
        recordDot.opacity = on ? 1 : 0
        if on, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            let pulse = CABasicAnimation(keyPath: "opacity")
            pulse.fromValue = 1
            pulse.toValue = 0.5
            pulse.duration = 0.8
            pulse.autoreverses = true
            pulse.repeatCount = .infinity
            recordDot.add(pulse, forKey: "pulse")
        }
    }

    func setVoiceLevel(_ level: Float) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        ring.lineWidth = 3 + CGFloat(level) * 5
        ring.fillColor = NSColor.voiceAccent.withAlphaComponent(0.12 + CGFloat(level) * 0.16).cgColor
        CATransaction.commit()
    }

    // MARK: - Its power

    /// Its power, drawn around it where it stands: lightning for a Thor, a web for a Spider-Man, sparks for one without.
    func usePower() {
        guard isPlaced, !performing, !hidden, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
        stopStroll()
        stage.power(Powers.kind(for: store.choiceID), rest: panel.frame, on: screenFrame(containing: NSPoint(x: panel.frame.midX, y: panel.frame.midY)))
        hop()
    }

    // MARK: - Left alone: it strolls, sleeps when you are away, sways to music

    /// Whether it may stroll at all (the menu's Wander About).
    var wanders = true { didSet { if !wanders { stopStroll() } } }
    /// You have been away a while: it dims and stays put.
    var asleep = false {
        didSet {
            guard asleep != oldValue else { return }
            if asleep { stopStroll() }
            panel.animator().alphaValue = performing ? panel.alphaValue : (asleep ? 0.6 : 1)
            if !asleep { hop() }
            pose()
        }
    }
    /// Music is playing: it sways and nods where it stands, with its headphones on.
    var dancing = false {
        didSet {
            guard dancing != oldValue else { return }
            if dancing { stopStroll() }
            pose()
            if dancing, !asleep, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { phones.layer?.sublayers?.first.map(Headphones.pop) }
        }
    }

    private var life: Timer?
    private var quietSince = Date()
    private var strollAfter = TimeInterval.random(in: 9...20)
    private var strollTo: CGFloat?
    private var facingLeft = false
    private var sway = 0.0

    /// Thirty times a second: a stroll moves on, a dance sways; once a second's worth of nothing has added up, a stroll starts.
    private func live() {
        life?.invalidate() // shown again after being hidden: one clock, not two
        life = Timer.scheduledTimer(withTimeInterval: 1.0 / 30, repeats: true) { [weak self] _ in self?.tick() }
        life?.tolerance = 0.01
    }

    /// It stands on the floor, where it came out: only there does it stroll. Put anywhere else, it stays put.
    private var onFloor: Bool {
        isPlaced && abs(panel.frame.minY - Geometry.risenOrigin(screen: peekScreen, size: panel.frame.size).y) < 12
    }

    private var undisturbed: Bool {
        !performing && pressAt == nil && !onCharacter && !toolbar.isVisible && !bubble.isVisible && !shelfPanel.isVisible && !listOpen && !holdStill && !listening
    }

    private func tick() {
        if dancing, !asleep, isPlaced, undisturbed, strollTo == nil {
            sway += 1.0 / 30
            pose()
        }
        guard wanders, !asleep, !dancing, onFloor, undisturbed, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            if strollTo != nil { stopStroll() }
            quietSince = Date()
            return
        }
        if let to = strollTo {
            var origin = panel.frame.origin
            let step: CGFloat = 70.0 / 30
            if abs(to - origin.x) <= step {
                origin.x = to
                panel.setFrameOrigin(origin)
                stopStroll()
            } else {
                origin.x += to > origin.x ? step : -step
                panel.setFrameOrigin(origin)
            }
        } else if Date().timeIntervalSince(quietSince) > strollAfter {
            let floor = peekScreen
            let to = Stroll.target(from: Double(panel.frame.minX - floor.minX), max: Double(floor.width - panel.frame.width)) { Double.random(in: 0..<1) }
            strollTo = floor.minX + CGFloat(to)
            facingLeft = (strollTo ?? 0) < panel.frame.minX
            pose()
        }
    }

    /// The stroll ends where it is; where it stands now is where it will be found next time.
    private func stopStroll() {
        guard strollTo != nil else { return }
        strollTo = nil
        quietSince = Date()
        strollAfter = TimeInterval.random(in: 9...20)
        if isPlaced, !performing, pressAt == nil { place(at: panel.frame.origin, animated: false) }
        pose()
    }

    /// The picture's pose: turned the way it walks, tilted as it sways. Turned about the middle of its feet.
    private func pose() {
        web.wantsLayer = true
        guard let layer = web.layer else { return }
        let width = web.bounds.width
        // Eight beats swaying, eight nodding, and round again. Both are at rest where one hands over to the other.
        let beat = 0.9
        let moving = dancing && !asleep && strollTo == nil
        let nodding = moving && Int(sway / (beat * 8)) % 2 == 1
        let tilt = moving && !nodding ? sin(sway * 2 * .pi / beat) * 0.11 : 0
        let dip = nodding ? (1 - cos(sway * 4 * .pi / beat)) / 2 : 0 // down and up on each half beat
        var transform = CATransform3DMakeTranslation(width / 2, 0, 0)
        transform = CATransform3DRotate(transform, tilt, 0, 0, 1)
        transform = CATransform3DScale(transform, (strollTo != nil && facingLeft ? -1 : 1) * (1 + 0.035 * dip), 1 - 0.07 * dip, 1)
        transform = CATransform3DTranslate(transform, -width / 2, 0, 0)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.transform = transform
        // The headphones go on with the music, the z's rise while it sleeps; both sit as the picture sits.
        let wears = asleep ? "zzz" : (dancing ? "phones" : nil)
        phones.isHidden = wears == nil
        if let wears {
            let fit = "\(wears) \(store.choiceID)"
            if phonesFit != fit {
                phonesFit = fit
                let head = store.head(for: store.choice), size = phones.bounds.size
                phones.layer?.sublayers = asleep
                    ? [Headphones.snore(over: head, in: size, still: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)]
                    : head.map { [Headphones.layer(for: $0, in: size)] }
            }
            phones.layer?.transform = transform
        }
        CATransaction.commit()
    }

    // MARK: - Its move

    /// The chosen character has a move and stands where it can show it.
    var hasMove: Bool { isPlaced && !performing && stage.moves.contains(store.choiceID) }

    /// The chosen character's pictures for the stage, when it has a move and may play it now.
    private var act: StageArt? {
        guard !performing, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion, stage.moves.contains(store.choiceID) else { return nil }
        return store.stageArt()
    }

    /// Summoned by the global shortcut: out it comes if it is peeking (with its entrance the first time),
    /// and if it is already out it does its move.
    func summon() {
        guard !performing, !hidden else { return }
        if isPlaced { showMove() } else { bringOut() }
    }

    /// Whether the chosen character's move entry defines an in-place `act`.
    var hasAct: Bool { stage.acts.contains(store.choiceID) }

    /// Plays the character's action in place without leaving the stage.
    func showAct() {
        guard isPlaced, !performing, !hidden, stage.acts.contains(store.choiceID), let art = act else { return }
        performing = true
        toolbar.hide()
        bubble.dismiss()
        shelfPanel.hide()
        // The window goes once the stage's copy is drawn over it, so the character is never missing for a frame.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
            if self?.performing == true { self?.panel.alphaValue = 0 }
        }
        let screen = screenFrame(containing: NSPoint(x: panel.frame.midX, y: panel.frame.midY))
        stage.perform("act", art: art, rest: panel.frame, on: screen) { [weak self] in
            guard let self else { return }
            self.panel.alphaValue = 1
            self.stage.leave()
            self.performing = false
        }
    }

    /// Its whole move where it stands: off the way it leaves, and back the way it comes.
    func showMove() {
        guard isPlaced, !hidden, let art = act else { return }
        let origin = panel.frame.origin
        exit(art) { [weak self] in self?.enter(art, at: origin) }
    }

    /// The stage plays its entrance to `origin`; the window waits there unseen and is shown when it has landed.
    private func enter(_ art: StageArt, at origin: NSPoint) {
        performing = true
        entered = true
        toolbar.hide()
        bubble.dismiss()
        shelfPanel.hide()
        panel.alphaValue = 0
        place(at: origin, animated: false)
        let screen = screenFrame(containing: NSPoint(x: panel.frame.midX, y: panel.frame.midY))
        stage.perform("enter", art: art, rest: panel.frame, on: screen) { [weak self] in
            guard let self else { return }
            self.loadPicture() // from the top, as the stage's copy was just now: its wave is the hello
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                self.panel.alphaValue = 1
                self.stage.leave()
                self.performing = false
            }
        }
    }

    /// The stage plays its way out from where it stands; `then` runs when it is gone.
    private func exit(_ art: StageArt, then: @escaping () -> Void) {
        performing = true
        toolbar.hide()
        bubble.dismiss()
        shelfPanel.hide()
        // The window goes once the stage's copy is drawn over it, so the character is never missing for a frame.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
            if self?.performing == true { self?.panel.alphaValue = 0 }
        }
        stage.perform("exit", art: art, rest: panel.frame, on: screenFrame(containing: NSPoint(x: panel.frame.midX, y: panel.frame.midY)), done: then)
    }

    // MARK: - The pointer

    private func press(_ at: NSPoint) {
        guard !performing else { return }
        stopStroll()
        hover?.cancel()
        toolbar.hide()
        pressAt = at
        originAtPress = panel.frame.origin
        dragging = false
    }

    private func drag(_ at: NSPoint) {
        guard let start = pressAt else { return }
        if !dragging, Geometry.isDrag(from: start, to: at) {
            dragging = true
            bubble.dismiss() // they stay where it was; it says and shows them again where it lands
            shelfPanel.hide()
        }
        guard dragging else { return }
        // It follows the pointer anywhere; where it may rest is decided on release.
        panel.setFrameOrigin(NSPoint(x: originAtPress.x + at.x - start.x, y: originAtPress.y + at.y - start.y))
        moved()
    }

    private func release(_ at: NSPoint) {
        guard pressAt != nil else { return }
        defer { pressAt = nil; dragging = false }
        if dragging {
            place(at: panel.frame.origin, animated: true)
            placedByHand()
            quietUntil = Date().addingTimeInterval(0.6) // dropped under the pointer: no toolbar until it leaves and returns
            return
        }
        // While it listens, a click on it means "that's all": what you said goes.
        if listening { return clickedWhileListening() }
        // A click: out it comes if it was peeking, and the toolbar shows at once.
        if placement == .peek { bringOut() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in self?.showToolbar() }
    }

    private func scheduleToolbar() {
        hover?.cancel()
        leave?.cancel()
        guard !performing, pressAt == nil, Date() >= quietUntil, !toolbar.isVisible, !holdStill, !listening else { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.pressAt == nil, NSEvent.pressedMouseButtons == 0 else { return }
            self.showToolbar()
        }
        hover = work
        DispatchQueue.main.asyncAfter(deadline: .now() + CharacterWindowController.hoverDelay, execute: work)
    }

    /// The toolbar, beside the character where it rests now.
    func showToolbar() {
        guard !performing, !holdStill, !listening, !hidden else { return }
        hover?.cancel()
        leave?.cancel()
        toolbar.show(actions(), beside: toolbarAnchor.frame, on: toolbarAnchor.screen)
    }

    /// Keep the toolbar beside the character when the character moves, so it is never left stranded.
    private func followToolbar() {
        guard toolbar.isVisible else { return }
        toolbar.show(actions(), beside: toolbarAnchor.frame, on: toolbarAnchor.screen)
    }

    /// Where the toolbar sits: over what is seen of the character, never over the part hidden below a peek.
    private var toolbarAnchor: (frame: NSRect, screen: NSRect) {
        let center = NSPoint(x: panel.frame.midX, y: max(panel.frame.midY, screenFrame.minY + 1))
        let screen = screenFrame(containing: center)
        var seen = panel.frame
        let bottom = placement == .peek ? peekEdge.minY : screen.minY
        if seen.minY < bottom { seen = NSRect(x: seen.minX, y: bottom, width: seen.width, height: max(1, seen.maxY - bottom)) }
        return (seen, screen)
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

    /// Another character was chosen (the wake word follows its name).
    var characterChanged: () -> Void = {}

    func setCharacter(_ choice: CharacterChoice) {
        store.choice = choice
        characterChanged()
        loadPicture()
        entered = false
        if isPlaced, !hidden, let art = act { enter(art, at: panel.frame.origin) } // the new one makes its entrance, here or when it comes out
    }

    func loadPicture() {
        phonesFit = nil // a new or changed picture: the headphones and z's fit its head afresh
        web.loadHTMLString(store.html(for: store.choice), baseURL: nil)
    }
}

enum CharacterArt {
    /// The app's own Resources/characters; beside the sources when run with `swift run`.
    static func svg(named name: String, run: Bool = false) -> String? {
        let file = "\(Cast.valid(name))\(run ? "-run" : "").svg"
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
