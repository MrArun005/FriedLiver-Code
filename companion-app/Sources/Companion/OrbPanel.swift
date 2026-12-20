import AppKit
import CompanionCore

extension NSColor {
    /// A colour given as 0xRRGGBB (Orb.dot).
    convenience init(rgb: UInt32, alpha: CGFloat = 1) {
        self.init(srgbRed: CGFloat((rgb >> 16) & 0xFF) / 255, green: CGFloat((rgb >> 8) & 0xFF) / 255, blue: CGFloat(rgb & 0xFF) / 255, alpha: alpha)
    }
}

/// The orb's panel: it takes the keyboard only while its type box is open, and never brings the Companion forward.
private final class OrbKeyPanel: NSPanel {
    var typing = false
    var onEscape: () -> Void = {}
    override var canBecomeKey: Bool { typing }
    override var canBecomeMain: Bool { false }
    override func cancelOperation(_ sender: Any?) { onEscape() }
}

/// The voice button (island.html #orb): a small dark rounded rectangle with five voice bars, which give way under the
/// pointer to what a click does (Orb.button): play, or the stop square. A press that moves drags the whole panel; one
/// that does not is a click. A right click (or Control-click) opens the menu bar's menu.
private final class OrbButton: NSView {
    static let width: CGFloat = 54
    static let height: CGFloat = 26
    /// Listening's bars and the working line; a task that needs you; the icons.
    static let mint: UInt32 = 0x89EFCF
    static let amber: UInt32 = 0xFFCA75
    static let ink: UInt32 = 0xF5F7F8

    var onClick: () -> Void = {}
    var onDragStart: () -> Void = {}
    var onDrag: (_ from: NSPoint, _ to: NSPoint) -> Void = { _, _ in }
    var onDragEnd: () -> Void = {}
    var onMenu: (NSEvent) -> Void = { _ in }

    /// The button's face: its body and the glyphs on it.
    private let faceView = NSView()
    private let body = CALayer()
    private let shade = CAGradientLayer()
    private let barsLayer = CALayer()
    private var bars: [CALayer] = []
    private let play = CAShapeLayer()
    private let square = CALayer()
    /// The working line's track along the bottom, and the short line that travels along it.
    private let track = CALayer()
    private let runner = CALayer()
    private var pressAt: NSPoint?
    private var dragging = false

    override init(frame: NSRect) {
        super.init(frame: frame)
        let w = OrbButton.width, h = OrbButton.height
        faceView.frame = bounds
        faceView.autoresizingMask = [.width, .height]
        faceView.wantsLayer = true
        addSubview(faceView)

        body.frame = CGRect(x: 0, y: 0, width: w, height: h)
        body.cornerRadius = 10
        body.borderWidth = 1
        body.borderColor = NSColor(white: 1, alpha: 0x30 / 255).cgColor
        // A small shadow under it (island.html: 0 1px 2px #0004, 0 3px 7px #0002).
        body.shadowColor = NSColor.black.cgColor
        body.shadowOpacity = 0.3
        body.shadowRadius = 2.5
        body.shadowOffset = CGSize(width: 0, height: -2)
        // Lit from the top: #292c31 down to #141518.
        shade.frame = body.bounds
        shade.cornerRadius = 10
        shade.masksToBounds = true
        shade.startPoint = CGPoint(x: 0.5, y: 1)
        shade.endPoint = CGPoint(x: 0.5, y: 0)
        shade.colors = [NSColor(rgb: 0x292C31).cgColor, NSColor(rgb: 0x141518).cgColor]
        body.addSublayer(shade)

        // Five voice bars, 2 points wide, 2.5 apart.
        let heights: [CGFloat] = [5, 10, 14, 9, 5]
        barsLayer.frame = CGRect(x: (w - 20) / 2, y: (h - 14) / 2, width: 20, height: 14)
        for (i, bh) in heights.enumerated() {
            let bar = CALayer()
            bar.frame = CGRect(x: CGFloat(i) * 4.5, y: (14 - bh) / 2, width: 2, height: bh)
            bar.cornerRadius = 1
            barsLayer.addSublayer(bar)
            bars.append(bar)
        }
        body.addSublayer(barsLayer)

        // Play: a triangle with rounded corners, 16 points (drawn on a 24-unit grid, as island.html's).
        let unit: CGFloat = 16 / 24
        let a = CGPoint(x: 6.5 * unit, y: 3.9 * unit), b = CGPoint(x: 20.5 * unit, y: 12 * unit), c = CGPoint(x: 6.5 * unit, y: 20.1 * unit)
        let path = CGMutablePath()
        path.move(to: CGPoint(x: a.x, y: 12 * unit))
        path.addArc(tangent1End: a, tangent2End: b, radius: 1.6 * unit)
        path.addArc(tangent1End: b, tangent2End: c, radius: 1.6 * unit)
        path.addArc(tangent1End: c, tangent2End: a, radius: 1.6 * unit)
        path.closeSubpath()
        play.path = path
        play.frame = CGRect(x: (w - 16) / 2, y: (h - 16) / 2, width: 16, height: 16)
        play.fillColor = NSColor(rgb: 0xF4F4F5).cgColor
        body.addSublayer(play)

        square.frame = CGRect(x: (w - 10) / 2, y: (h - 10) / 2, width: 10, height: 10)
        square.cornerRadius = 2.5
        square.borderColor = NSColor(rgb: 0xC4C6CA).cgColor
        body.addSublayer(square)

        track.frame = CGRect(x: 12, y: 3, width: w - 24, height: 2)
        track.cornerRadius = 1
        track.masksToBounds = true
        track.backgroundColor = NSColor(white: 1, alpha: 0x20 / 255).cgColor
        runner.frame = CGRect(x: 0, y: 0, width: (w - 24) * 0.4, height: 2)
        runner.cornerRadius = 1
        runner.backgroundColor = NSColor(rgb: OrbButton.mint).cgColor
        track.addSublayer(runner)
        body.addSublayer(track)
        faceView.layer?.addSublayer(body)

        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("Start Maya")
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    /// Its face (Orb.button); `hot`: under the pointer, a little lighter; `level`: the voice, which swells the bars.
    func show(_ button: Orb.Button, hot: Bool, level: Double, label: String) {
        let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let icon = NSColor(rgb: button.amber ? OrbButton.amber : OrbButton.ink)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        shade.colors = [NSColor(rgb: hot ? 0x303339 : 0x292C31).cgColor, NSColor(rgb: hot ? 0x303339 : 0x141518).cgColor]
        body.borderColor = button.amber ? icon.cgColor : NSColor(white: 1, alpha: 0x30 / 255).cgColor
        barsLayer.isHidden = button.face != .bars
        play.isHidden = button.face != .play
        play.opacity = button.dim ? 0.65 : 1
        let hollow = button.face == .hollowStop
        square.isHidden = button.face != .stop && !hollow
        square.backgroundColor = hollow ? NSColor.clear.cgColor : icon.cgColor
        square.borderWidth = hollow ? 1.5 : 0
        // Working: the square sits a point higher, clear of the line under it.
        square.frame.origin.y = (OrbButton.height - 10) / 2 + (button.progress ? 1 : 0)
        track.isHidden = !button.progress
        for (i, bar) in bars.enumerated() {
            bar.backgroundColor = NSColor(rgb: button.live ? OrbButton.mint : OrbButton.ink).cgColor
            if button.live, !still, bar.animation(forKey: "voice") == nil {
                let beat = CABasicAnimation(keyPath: "transform.scale.y")
                beat.fromValue = 1
                beat.toValue = 0.45
                beat.duration = 0.34
                beat.autoreverses = true
                beat.repeatCount = .infinity
                beat.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
                beat.timeOffset = [0, 0.28, 0.12, 0.36, 0.18][i]
                bar.add(beat, forKey: "voice")
            } else if !button.live || still {
                bar.removeAnimation(forKey: "voice")
            }
        }
        if button.progress, !still, runner.animation(forKey: "travel") == nil {
            let travel = CABasicAnimation(keyPath: "position.x")
            travel.fromValue = runner.frame.width / 2
            travel.toValue = runner.frame.width / 2 + runner.frame.width * 1.5
            travel.duration = 1.1
            travel.autoreverses = true
            travel.repeatCount = .infinity
            travel.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            runner.add(travel, forKey: "travel")
        } else if !button.progress || still {
            runner.removeAnimation(forKey: "travel")
        }
        CATransaction.commit()
        // The bars swell a little with the voice (island.html --s).
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.09)
        let s = button.live && !still ? 1 + 0.1 * CGFloat(level) : 1
        barsLayer.transform = CATransform3DMakeScale(s, s, 1)
        CATransaction.commit()
        setAccessibilityLabel(label)
    }

    /// Pressed, it gives a little (island.html #orb:active).
    private func pressed(_ down: Bool) {
        CATransaction.begin()
        CATransaction.setAnimationDuration(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.12)
        body.transform = down ? CATransform3DMakeScale(0.94, 0.94, 1) : CATransform3DIdentity
        CATransaction.commit()
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        !isHidden && frame.contains(point) ? self : nil
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        if event.modifierFlags.contains(.control) { return onMenu(event) }
        pressAt = NSEvent.mouseLocation
        dragging = false
        pressed(true)
        onDragStart()
    }

    override func mouseDragged(with event: NSEvent) {
        guard let from = pressAt else { return }
        let at = NSEvent.mouseLocation
        if !dragging, Geometry.isDrag(from: from, to: at) { dragging = true }
        if dragging { onDrag(from, at) }
    }

    override func mouseUp(with event: NSEvent) {
        guard pressAt != nil else { return }
        defer { pressAt = nil; dragging = false }
        pressed(false)
        if dragging { onDragEnd() } else { onClick() }
    }

    override func rightMouseDown(with event: NSEvent) { onMenu(event) }

    override func accessibilityPerformPress() -> Bool {
        onClick()
        return true
    }
}

/// The small × at the orb's top left: stops her at once. Red under the pointer.
private final class OrbClose: NSView {
    var onClick: () -> Void = {}
    private var hot = false { didSet { needsDisplay = true } }

    override init(frame: NSRect) {
        super.init(frame: frame)
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("Close: stop Maya now")
        toolTip = "Stop Maya now"
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
    }

    override func mouseEntered(with event: NSEvent) { hot = true }
    override func mouseExited(with event: NSEvent) { hot = false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { onClick() }

    override func accessibilityPerformPress() -> Bool {
        onClick()
        return true
    }

    override func draw(_ dirtyRect: NSRect) {
        let disc = NSBezierPath(ovalIn: bounds.insetBy(dx: 0.5, dy: 0.5))
        (hot ? NSColor(rgb: 0xE5484D) : NSColor(rgb: 0x28292E, alpha: 0.92)).setFill()
        disc.fill()
        (hot ? NSColor(rgb: 0xE5484D) : NSColor(white: 1, alpha: 0.10)).setStroke()
        disc.lineWidth = 1
        disc.stroke()
        let c = NSPoint(x: bounds.midX, y: bounds.midY), r: CGFloat = 2.4
        let cross = NSBezierPath()
        cross.move(to: NSPoint(x: c.x - r, y: c.y - r))
        cross.line(to: NSPoint(x: c.x + r, y: c.y + r))
        cross.move(to: NSPoint(x: c.x + r, y: c.y - r))
        cross.line(to: NSPoint(x: c.x - r, y: c.y + r))
        cross.lineWidth = 1.6
        cross.lineCapStyle = .round
        (hot ? NSColor.white : NSColor(rgb: 0xE4E4E7)).setStroke()
        cross.stroke()
    }
}

/// The type box's field: a press in it starts typing, the only time the panel takes the keyboard.
private final class OrbField: NSTextField {
    var onPress: () -> Void = {}

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        onPress()
        super.mouseDown(with: event)
    }
}

/// The chip under the orb: a dot in the state's colour and what she is doing. A click opens what it points to. Words
/// wider than it can be (a note) wrap onto a second line rather than being cut off.
private final class OrbChip: NSVisualEffectView {
    static let height: CGFloat = 19
    static let maxWidth: CGFloat = 280

    var onClick: () -> Void = {}
    let dot = NSView()
    let label = NSTextField(wrappingLabelWithString: "Maya")
    private var lines = 1

    override init(frame: NSRect) {
        super.init(frame: frame)
        material = .hudWindow
        appearance = NSAppearance(named: .darkAqua)
        blendingMode = .behindWindow
        state = .active
        wantsLayer = true
        layer?.cornerRadius = OrbChip.height / 2
        layer?.masksToBounds = true
        layer?.borderWidth = 1
        layer?.borderColor = NSColor(white: 1, alpha: 0.10).cgColor
        dot.wantsLayer = true
        dot.layer?.cornerRadius = 2.5
        label.font = .systemFont(ofSize: 11, weight: .medium)
        label.textColor = NSColor(rgb: 0xF1F1F3)
        label.cell?.wraps = false
        label.lineBreakMode = .byTruncatingTail
        label.maximumNumberOfLines = 1
        addSubview(dot)
        addSubview(label)
        setAccessibilityElement(true)
        setAccessibilityRole(.staticText)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    /// Sets its words and dot; returns the size it wants: one line, or two at its widest when the words need them.
    func apply(_ chip: Orb.Chip) -> NSSize {
        label.stringValue = chip.text
        dot.layer?.backgroundColor = NSColor(rgb: chip.dot).cgColor
        setAccessibilityLabel(chip.text)
        let font = label.font ?? .systemFont(ofSize: 11, weight: .medium)
        let fit = ceil((chip.text as NSString).size(withAttributes: [.font: font]).width)
        if 9 + 5 + 5 + fit + 9 <= OrbChip.maxWidth {
            lines = 1
            label.maximumNumberOfLines = 1
            label.cell?.wraps = false
            label.lineBreakMode = .byTruncatingTail
            layer?.cornerRadius = OrbChip.height / 2
            return NSSize(width: 9 + 5 + 5 + fit + 9, height: OrbChip.height)
        }
        lines = 2
        label.maximumNumberOfLines = 2
        label.cell?.wraps = true
        label.lineBreakMode = .byWordWrapping
        label.cell?.truncatesLastVisibleLine = true
        layer?.cornerRadius = 10
        return NSSize(width: OrbChip.maxWidth, height: 2 * ceil(NSLayoutManager().defaultLineHeight(for: font)) + 8)
    }

    /// Its dot and words, inside its frame as it is now.
    func arrange() {
        let width = max(0, bounds.width - 19 - 9)
        if lines == 2 {
            dot.frame = NSRect(x: 9, y: bounds.height - 4 - 9, width: 5, height: 5)
            label.frame = NSRect(x: 19, y: 4, width: width, height: bounds.height - 8)
            return
        }
        dot.frame = NSRect(x: 9, y: (bounds.height - 5) / 2, width: 5, height: 5)
        let h = ceil(label.sizeThatFits(NSSize(width: 1000, height: bounds.height)).height)
        label.frame = NSRect(x: 19, y: (bounds.height - h) / 2, width: width, height: h)
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        !isHidden && frame.contains(point) ? self : nil
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { onClick() }
}

/// Maya at the top (CompanionCore/Orb.swift): a compact voice button at the top centre of the main screen, on every
/// Space and over full-screen apps, floating over the windows you work in without ever taking the keyboard from them
/// unless you type to her. Its five bars give way under the pointer to play, which starts listening (no name needed);
/// while she hears, talks or works it is a stop square, which stops her and opens the type box under it; the × at its
/// top left stops her at once. The chip under it says what she is doing, and, with the character hidden (Only Maya),
/// what the character would have said; under the pointer, while she is idle, the type box ("Ask Maya…") takes its
/// place. Drag it anywhere: the spot is kept until the menu's Put Maya Back at the Top. Outside its shapes, clicks go
/// through to the app below.
final class OrbController: NSObject, NSTextFieldDelegate {
    /// What the Companion knows now, asked a few times a second.
    var state: () -> Orb.Input = { Orb.Input() }
    /// The words heard so far while she listens.
    var words: () -> String = { "" }
    /// Play: start listening; while she listens, send what was said.
    var onListen: () -> Void = {}
    /// The stop square and the ×.
    var onStop: () -> Void = {}
    /// Sent from the type box; `done(true)` once FriedLiver has the line, `done(false)` when it could not take it (the
    /// words then stay in the box).
    var onSend: (String, @escaping (Bool) -> Void) -> Void = { _, done in done(false) }
    /// The chip of a task that needs you: the editor comes forward.
    var onOpen: () -> Void = {}
    /// The orb while voice is off: the setup.
    var onSetUp: () -> Void = {}
    /// The menu bar's menu, for a right click on the orb.
    var menu: () -> NSMenu? = { nil }
    /// It moved (dragged, put back): what stands on it follows.
    var moved: () -> Void = {}

    private let panel: OrbKeyPanel
    private let content = NSView()
    private let orb = OrbButton(frame: NSRect(x: 0, y: 0, width: OrbButton.width, height: OrbButton.height))
    private let close = OrbClose(frame: NSRect(x: 0, y: 0, width: 15, height: 15))
    private let box = NSView()
    private let field = OrbField()
    private let send = NSButton()
    private let chip = OrbChip(frame: NSRect(x: 0, y: 0, width: 60, height: OrbChip.height))
    private var timer: Timer?
    private var ticks = 0
    private var shown: (view: Orb.View, chip: Orb.Chip, button: Orb.Button, typing: Bool, over: Bool, onButton: Bool)?
    private var view = Orb.view(Orb.Input())
    private var typing = false
    /// The pointer over the button, its × or its type box (not while the box is shut); over the button itself.
    private var over = false
    private var onButton = false
    /// Escape, the × or a line sent closed the box: it stays shut while the pointer stays, until it moves on the button
    /// again or leaves (Orb.stillShut).
    private var shut = false
    /// Where the pointer was at the last look, to tell a fresh move from a pointer at rest.
    private var pointerAt: NSPoint?
    /// A line typed here is on its way: sent once, and the words stay until FriedLiver has it.
    private var sending = false
    /// The chip takes clicks only while it leads somewhere: a task that needs you, she is busy, a note with a link.
    private var chipTakes = false
    private var note: (text: String, until: Date, onClick: (() -> Void)?)?
    private var dragFrom: NSPoint?
    private var dragging = false
    private var chipSize = NSSize(width: 60, height: OrbChip.height)

    private static let placedKey = "orbPlaced", xKey = "orbX", yKey = "orbY"
    private static let boxWidth: CGFloat = 244, boxHeight: CGFloat = 34

    override init() {
        panel = OrbKeyPanel(contentRect: NSRect(x: 0, y: 0, width: Orb.width, height: Orb.height), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .companion
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.isMovable = false // moved by the orb's own drag, so a click and a drag can be told apart
        panel.ignoresMouseEvents = true
        panel.appearance = NSAppearance(named: .darkAqua)
        panel.title = "Maya"
        panel.onEscape = { [weak self] in self?.cancelTyping() }

        content.frame = NSRect(x: 0, y: 0, width: Orb.width, height: Orb.height)
        content.wantsLayer = true
        panel.contentView = content

        content.addSubview(orb)
        orb.onClick = { [weak self] in self?.clicked() }
        orb.onDragStart = { [weak self] in
            self?.dragFrom = self?.panel.frame.origin
            self?.dragging = false
        }
        orb.onDrag = { [weak self] from, to in
            guard let self, let origin = self.dragFrom else { return }
            self.dragging = true
            self.panel.setFrameOrigin(NSPoint(x: origin.x + to.x - from.x, y: origin.y + to.y - from.y))
            self.moved()
        }
        orb.onDragEnd = { [weak self] in self?.dropped() }
        orb.onMenu = { [weak self] event in
            guard let self, let menu = self.menu() else { return }
            NSMenu.popUpContextMenu(menu, with: event, for: self.orb)
        }

        // The type box under the button (island.html #box): under the pointer while she is idle, and while you type.
        let w = OrbController.boxWidth, h = OrbController.boxHeight
        box.wantsLayer = true
        box.layer?.backgroundColor = NSColor(rgb: 0x1C1E23).cgColor
        box.layer?.cornerRadius = h / 2
        box.layer?.borderWidth = 1
        box.layer?.borderColor = NSColor(white: 1, alpha: 0x30 / 255).cgColor
        box.layer?.shadowColor = NSColor.black.cgColor
        box.layer?.shadowOpacity = 0.2
        box.layer?.shadowRadius = 3
        box.layer?.shadowOffset = CGSize(width: 0, height: -2)
        box.isHidden = true
        field.isBordered = false
        field.drawsBackground = false
        field.focusRingType = .none
        field.font = .systemFont(ofSize: 12)
        field.textColor = .white
        field.placeholderAttributedString = NSAttributedString(string: "Ask Maya…", attributes: [.foregroundColor: NSColor(rgb: 0xBEC2CA), .font: NSFont.systemFont(ofSize: 12)])
        field.cell?.usesSingleLineMode = true
        field.cell?.wraps = false
        field.cell?.isScrollable = true
        field.delegate = self
        field.target = self
        field.action = #selector(typed)
        field.onPress = { [weak self] in self?.setTyping(true) }
        field.setAccessibilityLabel("Type to Maya")
        send.image = NSImage(systemSymbolName: "arrow.up", accessibilityDescription: "Send")?.withSymbolConfiguration(.init(pointSize: 11, weight: .bold))
        send.isBordered = false
        send.imagePosition = .imageOnly
        send.wantsLayer = true
        send.layer?.cornerRadius = 12
        send.target = self
        send.action = #selector(typed)
        send.setAccessibilityLabel("Send")
        box.addSubview(field)
        box.addSubview(send)
        content.addSubview(box)
        box.frame = NSRect(x: 0, y: 0, width: w, height: h)
        send.frame = NSRect(x: w - 5 - 24, y: (h - 24) / 2, width: 24, height: 24)
        let fieldHeight = ceil(field.sizeThatFits(NSSize(width: 180, height: h)).height)
        field.frame = NSRect(x: 9 + 5, y: (h - fieldHeight) / 2, width: send.frame.minX - 4 - 5 - (9 + 5), height: fieldHeight)
        sendLooks()

        // ×: she stops at once, and the draft goes with the box (island.html #x).
        close.onClick = { [weak self] in
            self?.onStop()
            self?.dismiss(discard: true)
        }
        close.isHidden = true
        content.addSubview(close)

        chip.alphaValue = 0
        chip.onClick = { [weak self] in self?.chipClicked() }
        content.addSubview(chip)

        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            self?.place()
        }
    }

    // MARK: - Showing it

    func show() {
        place()
        layout()
        panel.orderFrontRegardless()
        timer?.invalidate()
        // The pointer, often (clicks outside its shapes go through); what she is doing, a few times a second.
        timer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30, repeats: true) { [weak self] _ in self?.tick() }
        timer?.tolerance = 0.01
        refresh()
    }

    /// The panel's frame and the screen it is on, for what is placed over it (the prompt box, the notes badge).
    var whereItShows: (frame: NSRect, screen: NSRect) {
        let screen = (panel.screen ?? NSScreen.screens.first)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        return (panel.frame, screen)
    }

    /// Dragged somewhere by hand (Put Maya Back at the Top undoes it).
    var placedByHand: Bool { UserDefaults.standard.bool(forKey: OrbController.placedKey) }

    /// Back to the top centre of the main screen.
    func toTop() {
        UserDefaults.standard.set(false, forKey: OrbController.placedKey)
        place()
    }

    private func place() {
        let saved = placedByHand ? NSPoint(x: UserDefaults.standard.double(forKey: OrbController.xKey), y: UserDefaults.standard.double(forKey: OrbController.yKey)) : nil
        let screens = NSScreen.screens.map { (frame: $0.frame, visible: $0.visibleFrame) }
        let main = NSScreen.screens.first?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        panel.setFrameOrigin(Orb.origin(saved: saved, screens: screens, main: main))
        moved()
    }

    /// Let go after a drag: the spot is kept, whole on the screen it is over.
    private func dropped() {
        dragFrom = nil
        dragging = false
        let at = panel.frame.origin
        UserDefaults.standard.set(true, forKey: OrbController.placedKey)
        UserDefaults.standard.set(Double(at.x), forKey: OrbController.xKey)
        UserDefaults.standard.set(Double(at.y), forKey: OrbController.yKey)
        place()
        if placedByHand {
            let kept = panel.frame.origin
            UserDefaults.standard.set(Double(kept.x), forKey: OrbController.xKey)
            UserDefaults.standard.set(Double(kept.y), forKey: OrbController.yKey)
        }
    }

    // MARK: - What it says

    /// What the character would have said in its bubble: shown in the chip for a moment (longer when it matters).
    func note(_ text: String, sticky: Bool, onClick: (() -> Void)? = nil) {
        let line = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(160))
        guard !line.isEmpty else { return }
        note = (line, Date().addingTimeInterval(sticky ? 9 : 5), onClick)
        refresh()
    }

    /// The type box, open with this text (⌃⌥T from listening, with the character hidden).
    func openTypeBox(_ draft: String) {
        setTyping(true)
        field.stringValue = draft
        field.currentEditor()?.selectedRange = NSRange(location: (draft as NSString).length, length: 0)
        sendLooks()
    }

    private func tick() {
        trackPointer()
        ticks += 1
        if ticks % 5 == 0 { refresh() } // about six times a second, as the Windows orb looks
    }

    /// Over the button, its × or its type box (with the gap up to the button, so moving into the box keeps it open), the
    /// pointer is over her; their clicks, and the chip's while it leads somewhere, are hers; anywhere else they go
    /// through to the app below. After Escape, the × or a send the box stays shut under a pointer at rest; a fresh move
    /// on the button, or leaving, opens it to the pointer again (Orb.stillShut).
    private func trackPointer() {
        let at = panel.convertPoint(fromScreen: NSEvent.mouseLocation)
        var hover = [orb.frame]
        if !close.isHidden { hover.append(close.frame) }
        if !box.isHidden { hover.append(NSRect(x: box.frame.minX, y: box.frame.minY, width: box.frame.width, height: orb.frame.minY - box.frame.minY)) }
        let onHer = hover.contains { $0.insetBy(dx: -1, dy: -1).contains(at) } || dragging
        let onIt = orb.frame.insetBy(dx: -1, dy: -1).contains(at) || dragging
        let moved = pointerAt.map { $0 != at } ?? false
        pointerAt = at
        shut = Orb.stillShut(shut, over: onHer, onButton: onIt, moved: moved)
        let isOver = onHer && !shut
        let onChip = chipTakes && chip.alphaValue > 0.5 && chip.frame.insetBy(dx: -1, dy: -1).contains(at)
        // Shut, its clicks are still hers (the button under the pointer is still a button).
        let take = onHer || onChip || typing || NSEvent.pressedMouseButtons != 0 && !panel.ignoresMouseEvents
        if panel.ignoresMouseEvents == take { panel.ignoresMouseEvents = !take }
        if isOver != over || onIt != onButton {
            over = isOver
            onButton = onIt
            refresh()
        }
    }

    private func refresh() {
        let now = Orb.view(state())
        // A task that newly needs you, her hearing you, or a request that starts closes the box: the button and the chip
        // show it, and the draft waits in the box. Late progress and a stop's own ending leave it, so the box a stop
        // opens stays (Orb.closesTypeBox).
        let closes = Orb.closesTypeBox(before: view, now: now)
        view = now
        if typing, closes { return setTyping(false) }
        if let n = note, n.until < Date() { note = nil }
        let c = Orb.chip(view, words: TranscriptLine.tail(words(), max: 90), note: note?.text ?? "", typing: typing, over: over)
        let b = Orb.button(view, typing: typing, onButton: onButton)
        if let shown, shown.view == view, shown.chip == c, shown.button == b, shown.typing == typing, shown.over == over,
           shown.onButton == onButton { return }
        shown = (view, c, b, typing, over, onButton)
        render(c, b)
    }

    private func render(_ c: Orb.Chip, _ b: Orb.Button) {
        let busy = view.busy
        orb.show(b, hot: onButton, level: view.level, label: Orb.buttonLabel(view, typing: typing))
        close.isHidden = !Orb.closeShown(view, typing: typing, over: over)
        box.isHidden = !Orb.typeBox(view, typing: typing, over: over)
        box.layer?.borderColor = typing ? NSColor(rgb: OrbButton.mint, alpha: 0.6).cgColor : NSColor(white: 1, alpha: 0x30 / 255).cgColor
        chipTakes = busy || view.open || note?.onClick != nil
        chipSize = chip.apply(c)
        NSAnimationContext.runAnimationGroup { context in
            context.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.2
            chip.animator().alphaValue = c.shown && box.isHidden ? 1 : 0
        }
        layout()
    }

    private func layout() {
        let top = Orb.height - 6
        orb.frame = NSRect(x: ((Orb.width - OrbButton.width) / 2).rounded(), y: top - OrbButton.height, width: OrbButton.width, height: OrbButton.height)
        box.setFrameOrigin(NSPoint(x: ((Orb.width - OrbController.boxWidth) / 2).rounded(), y: orb.frame.minY - 6 - OrbController.boxHeight))
        close.frame = NSRect(x: orb.frame.minX - 4, y: orb.frame.maxY + 4 - 15, width: 15, height: 15)
        chip.frame = NSRect(x: ((Orb.width - chipSize.width) / 2).rounded(), y: orb.frame.minY - 6 - chipSize.height, width: chipSize.width, height: chipSize.height)
        chip.arrange()
    }

    // MARK: - Clicks

    /// From the type box, the button talks again; the stop square stops her and leaves the type box; else play starts her.
    private func clicked() {
        if typing {
            setTyping(false)
            onListen()
        } else if view.busy {
            onStop()
            setTyping(true)
        } else if view.mode == .off {
            onSetUp()
        } else {
            onListen()
        }
        refresh()
    }

    private func chipClicked() {
        if view.open { return onOpen() }
        if let lead = note?.onClick {
            note = nil
            lead()
            refresh()
        }
    }

    /// Only while you type does the panel take the keyboard (and every click in it); after, it goes back to never taking
    /// focus, and clicks outside its shapes go through again.
    private func setTyping(_ on: Bool) {
        guard on != typing else { return }
        typing = on
        panel.typing = on
        if on {
            shut = false
            panel.ignoresMouseEvents = false
            panel.makeKey()
            panel.makeFirstResponder(field)
            (field.currentEditor() as? NSTextView)?.insertionPointColor = NSColor(rgb: OrbButton.mint)
        } else if panel.isKeyWindow {
            // The keyboard goes back to the app you were in: out and in again, the panel is no longer key.
            panel.orderOut(nil)
            panel.orderFrontRegardless()
        }
        shown = nil
        refresh()
    }

    /// Escape: the words go and the box closes, even under the pointer (island.html Escape).
    private func cancelTyping() {
        dismiss(discard: true)
    }

    /// The box closes and stays shut while the pointer stays over her, until it moves on the button again or leaves
    /// (Orb.stillShut); `discard`: the words in it go too (Escape, the ×).
    private func dismiss(discard: Bool) {
        if discard {
            field.stringValue = ""
            sendLooks()
        }
        shut = true
        over = false
        shown = nil
        if typing { setTyping(false) } else { refresh() }
    }

    /// Enter or send: the line goes once; the words stay in the box until FriedLiver has it (VoiceController.type).
    @objc private func typed() {
        let draft = field.stringValue
        let text = String(draft.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !text.isEmpty, !sending else { return }
        sending = true
        onSend(text) { [weak self] ok in self?.sent(draft, ok: ok) }
    }

    /// FriedLiver's answer to a send. Taken: the words go and the box closes, shut under the pointer. Not taken: the
    /// words stay for another try and the box closes, shut, so the chip can say why ("Not sent…"); a fresh move on the
    /// button opens it again with them. Words changed since (more typed, or the × or Escape threw them away) are left
    /// as they are, and so is the box.
    private func sent(_ draft: String, ok: Bool) {
        sending = false
        guard let words = Orb.afterSend(field.stringValue, sent: draft, ok: ok) else { return }
        field.stringValue = words
        sendLooks()
        dismiss(discard: false)
    }

    /// Send is mint with something to send, grey while the box is empty.
    private func sendLooks() {
        let empty = field.stringValue.isEmpty
        send.layer?.backgroundColor = NSColor(rgb: empty ? 0x383B42 : OrbButton.mint).cgColor
        send.contentTintColor = NSColor(rgb: empty ? 0xB1B5BD : 0x132C24)
    }

    func controlTextDidChange(_ obj: Notification) {
        sendLooks()
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        if selector == #selector(NSResponder.cancelOperation(_:)) {
            cancelTyping()
            return true
        }
        return false
    }
}
