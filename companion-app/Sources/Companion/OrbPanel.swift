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

/// The orb itself: play, or a stop square while she hears or works. A press that moves drags the whole panel; one that
/// does not is a click. A right click (or Control-click) opens the menu bar's menu.
private final class OrbButton: NSView {
    static let size: CGFloat = 32

    var onClick: () -> Void = {}
    var onDragStart: () -> Void = {}
    var onDrag: (_ from: NSPoint, _ to: NSPoint) -> Void = { _, _ in }
    var onDragEnd: () -> Void = {}
    var onMenu: (NSEvent) -> Void = { _ in }

    /// Real blur under the orb, masked round.
    private let glass = NSVisualEffectView()
    /// The orb's face: the shading and the glyphs, swelling a little with the voice.
    private let faceView = NSView()
    private let body = CALayer()
    private let shade = CAGradientLayer()
    private let play = CAShapeLayer()
    private let square = CALayer()
    private var bars: [CALayer] = []
    private var pressAt: NSPoint?
    private var dragging = false

    override init(frame: NSRect) {
        super.init(frame: frame)
        let size = OrbButton.size
        glass.frame = bounds
        glass.autoresizingMask = [.width, .height]
        glass.material = .hudWindow
        glass.appearance = NSAppearance(named: .darkAqua)
        glass.blendingMode = .behindWindow
        glass.state = .active
        glass.wantsLayer = true
        glass.layer?.cornerRadius = size / 2
        glass.layer?.masksToBounds = true
        addSubview(glass)

        faceView.frame = bounds
        faceView.autoresizingMask = [.width, .height]
        faceView.wantsLayer = true
        addSubview(faceView, positioned: .above, relativeTo: glass)

        body.frame = CGRect(x: 0, y: 0, width: size, height: size)
        body.cornerRadius = size / 2
        body.masksToBounds = true
        body.borderWidth = 1
        body.borderColor = NSColor(white: 1, alpha: 0.10).cgColor
        // A frosted dark glass, lit from the top (island.html #orb).
        shade.type = .radial
        shade.frame = body.bounds
        shade.colors = [NSColor(rgb: 0x5C5F68, alpha: 0.92).cgColor, NSColor(rgb: 0x1E1F24, alpha: 0.94).cgColor, NSColor(rgb: 0x101114, alpha: 0.96).cgColor]
        shade.locations = [0, 0.62, 1]
        shade.startPoint = CGPoint(x: 0.5, y: 0.78)
        shade.endPoint = CGPoint(x: 1.15, y: -0.1)
        body.addSublayer(shade)

        // The play triangle (a 13-point glyph drawn on a 24-unit grid, as island.html's).
        let unit: CGFloat = 13 / 24
        let path = CGMutablePath()
        path.move(to: CGPoint(x: 8 * unit, y: 5.5 * unit))
        path.addLine(to: CGPoint(x: 8 * unit, y: 18.5 * unit))
        path.addLine(to: CGPoint(x: 18.5 * unit, y: 12 * unit))
        path.closeSubpath()
        play.path = path
        play.frame = CGRect(x: (size - 13) / 2, y: (size - 13) / 2, width: 13, height: 13)
        play.fillColor = NSColor(rgb: 0xF4F4F5).cgColor
        body.addSublayer(play)

        square.frame = CGRect(x: (size - 8) / 2, y: (size - 8) / 2, width: 8, height: 8)
        square.cornerRadius = 2
        square.backgroundColor = NSColor(rgb: 0xF4F4F5).cgColor
        body.addSublayer(square)

        // Three bars each side of the square while she listens.
        let heights: [CGFloat] = [5, 9, 6, 6, 9, 5]
        var x = (size - 25) / 2
        for (i, h) in heights.enumerated() {
            if i == 3 { x += 2 + 8 + 2 - 1 } // past the square
            let bar = CALayer()
            bar.frame = CGRect(x: x, y: (size - h) / 2, width: 1.5, height: h)
            bar.cornerRadius = 0.75
            bar.backgroundColor = NSColor(rgb: 0x93C5FD).cgColor
            body.addSublayer(bar)
            bars.append(bar)
            x += 1.5 + 1
        }
        faceView.layer?.addSublayer(body)

        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("Start Maya")
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    /// Listening: bars and the square; busy otherwise: the square; else play (grey while the type box is open).
    func show(listen: Bool, busy: Bool, typing: Bool, dim: Bool, level: Double, label: String) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        play.isHidden = busy
        play.fillColor = NSColor(rgb: typing ? 0x8B8D93 : 0xF4F4F5).cgColor
        square.isHidden = !busy
        let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        for (i, bar) in bars.enumerated() {
            bar.isHidden = !listen
            if listen, !still, bar.animation(forKey: "bar") == nil {
                let beat = CABasicAnimation(keyPath: "transform.scale.y")
                beat.fromValue = 1
                beat.toValue = 0.35
                beat.duration = 0.35
                beat.autoreverses = true
                beat.repeatCount = .infinity
                beat.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
                beat.beginTime = CACurrentMediaTime() + [0, 0.12, 0.24, 0.3, 0.18, 0.06][i]
                bar.add(beat, forKey: "bar")
            } else if !listen {
                bar.removeAnimation(forKey: "bar")
            }
        }
        CATransaction.commit()
        // It swells a little with the voice (island.html --s).
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.09)
        let s = still ? 1 : 1 + 0.1 * CGFloat(level)
        body.transform = CATransform3DMakeScale(s, s, 1)
        CATransaction.commit()
        faceView.alphaValue = dim ? 0.7 : 1
        setAccessibilityLabel(label)
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        !isHidden && frame.contains(point) ? self : nil
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        if event.modifierFlags.contains(.control) { return onMenu(event) }
        pressAt = NSEvent.mouseLocation
        dragging = false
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

/// The chip under the orb: a dot in the state's colour and what she is doing. A click opens what it points to.
private final class OrbChip: NSVisualEffectView {
    static let height: CGFloat = 19
    static let maxWidth: CGFloat = 280

    var onClick: () -> Void = {}
    let dot = NSView()
    let label = NSTextField(labelWithString: "Maya")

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

    /// Sets its words and dot; returns the width it wants.
    func apply(_ chip: Orb.Chip) -> CGFloat {
        label.stringValue = chip.text
        dot.layer?.backgroundColor = NSColor(rgb: chip.dot).cgColor
        setAccessibilityLabel(chip.text)
        let fit = ceil(label.sizeThatFits(NSSize(width: 1000, height: OrbChip.height)).width)
        return min(OrbChip.maxWidth, 9 + 5 + 5 + fit + 9)
    }

    /// Its dot and words, inside its frame as it is now.
    func arrange() {
        dot.frame = NSRect(x: 9, y: (bounds.height - 5) / 2, width: 5, height: 5)
        let h = ceil(label.sizeThatFits(NSSize(width: 1000, height: bounds.height)).height)
        label.frame = NSRect(x: 19, y: (bounds.height - h) / 2, width: max(0, bounds.width - 19 - 9), height: h)
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        !isHidden && frame.contains(point) ? self : nil
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { onClick() }
}

/// Maya at the top (CompanionCore/Orb.swift): a small dark glass orb at the top centre of the main screen, on every
/// Space and over full-screen apps, floating over the windows you work in without ever taking the keyboard from them.
/// Play starts listening (no name needed); while she hears, talks or works it is a stop square, which stops her and
/// opens a small type box beside it; the × at its top left stops her at once. The chip under it says what she is doing,
/// and, with the character hidden (Only Maya), what the character would have said. Drag it anywhere: the spot is kept
/// until the menu's Put Maya Back at the Top. Outside its shapes, clicks go through to the app below.
final class OrbController: NSObject, NSTextFieldDelegate {
    /// What the Companion knows now, asked a few times a second.
    var state: () -> Orb.Input = { Orb.Input() }
    /// The words heard so far while she listens.
    var words: () -> String = { "" }
    /// Play: start listening; while she listens, send what was said.
    var onListen: () -> Void = {}
    /// The stop square and the ×.
    var onStop: () -> Void = {}
    /// Sent from the type box.
    var onSend: (String) -> Void = { _ in }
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
    private let capsule = NSVisualEffectView()
    private let orb = OrbButton(frame: NSRect(x: 0, y: 0, width: OrbButton.size, height: OrbButton.size))
    private let ring = CALayer()
    private let arcs = [CAShapeLayer(), CAShapeLayer()]
    private let close = OrbClose(frame: NSRect(x: 0, y: 0, width: 15, height: 15))
    private let box = NSView()
    private let field = NSTextField()
    private let send = NSButton()
    private let chip = OrbChip(frame: NSRect(x: 0, y: 0, width: 60, height: OrbChip.height))
    private var timer: Timer?
    private var ticks = 0
    private var shown: (view: Orb.View, chip: Orb.Chip, typing: Bool, over: Bool)?
    private var view = Orb.view(Orb.Input())
    private var typing = false
    private var over = false
    private var note: (text: String, until: Date, onClick: (() -> Void)?)?
    private var dragFrom: NSPoint?
    private var dragging = false
    private var chipWidth: CGFloat = 60

    private static let placedKey = "orbPlaced", xKey = "orbX", yKey = "orbY"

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
        panel.onEscape = { [weak self] in self?.setTyping(false) }

        content.frame = NSRect(x: 0, y: 0, width: Orb.width, height: Orb.height)
        content.wantsLayer = true
        panel.contentView = content

        // The capsule round the orb and the type box after a stop: the same frosted glass.
        capsule.material = .hudWindow
        capsule.blendingMode = .behindWindow
        capsule.state = .active
        capsule.wantsLayer = true
        capsule.layer?.cornerRadius = 19
        capsule.layer?.masksToBounds = true
        capsule.layer?.borderWidth = 1
        capsule.layer?.borderColor = NSColor(white: 1, alpha: 0.10).cgColor
        capsule.isHidden = true
        content.addSubview(capsule)

        // The ring round the orb: a blue glow while she listens, a turning arc while she works.
        ring.frame = CGRect(x: 0, y: 0, width: OrbButton.size + 6, height: OrbButton.size + 6)
        ring.cornerRadius = (OrbButton.size + 6) / 2
        ring.opacity = 0
        for (i, arc) in arcs.enumerated() {
            let from: CGFloat = i == 0 ? 0 : 0.25
            let colour = i == 0 ? NSColor(rgb: 0xE4E4E7) : NSColor(rgb: 0x93C5FD)
            arc.frame = ring.bounds
            arc.path = CGPath(ellipseIn: ring.bounds.insetBy(dx: 0.75, dy: 0.75), transform: nil)
            arc.fillColor = nil
            arc.strokeColor = colour.cgColor
            arc.lineWidth = 1.5
            arc.lineCap = .round
            arc.strokeStart = from
            arc.strokeEnd = from + 0.25
            arc.isHidden = true
            ring.addSublayer(arc)
        }
        content.layer?.addSublayer(ring)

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

        // The type box, slid out of the orb after a stop.
        box.wantsLayer = true
        box.layer?.backgroundColor = NSColor(rgb: 0x0C0D10, alpha: 0.55).cgColor
        box.layer?.cornerRadius = 14
        box.layer?.borderWidth = 1
        box.layer?.borderColor = NSColor(white: 1, alpha: 0.10).cgColor
        box.isHidden = true
        field.isBordered = false
        field.drawsBackground = false
        field.focusRingType = .none
        field.font = .systemFont(ofSize: 12)
        field.textColor = NSColor(rgb: 0xF1F1F3)
        field.placeholderAttributedString = NSAttributedString(string: "Type a follow-up…", attributes: [.foregroundColor: NSColor(rgb: 0x8B8D93), .font: NSFont.systemFont(ofSize: 12)])
        field.cell?.usesSingleLineMode = true
        field.cell?.wraps = false
        field.cell?.isScrollable = true
        field.delegate = self
        field.target = self
        field.action = #selector(typed)
        field.setAccessibilityLabel("Type to Maya")
        send.image = NSImage(systemSymbolName: "arrow.up", accessibilityDescription: "Send")?.withSymbolConfiguration(.init(pointSize: 11, weight: .bold))
        send.isBordered = false
        send.imagePosition = .imageOnly
        send.wantsLayer = true
        send.layer?.backgroundColor = NSColor(rgb: 0xF4F4F5).cgColor
        send.layer?.cornerRadius = 12
        send.contentTintColor = NSColor(rgb: 0x18181B)
        send.target = self
        send.action = #selector(typed)
        send.setAccessibilityLabel("Send")
        box.addSubview(field)
        box.addSubview(send)
        content.addSubview(box)

        close.onClick = { [weak self] in
            self?.onStop()
            if self?.typing == true { self?.setTyping(false) }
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
    }

    private func tick() {
        trackPointer()
        ticks += 1
        if ticks % 5 == 0 { refresh() } // about six times a second, as the Windows orb looks
    }

    /// Over the orb, the box or the chip, its clicks are its own; anywhere else they go through to the app below.
    private func trackPointer() {
        let at = panel.convertPoint(fromScreen: NSEvent.mouseLocation)
        var shapes = [typing ? capsule.frame : orb.frame]
        if !close.isHidden { shapes.append(close.frame) }
        if chip.alphaValue > 0.5 { shapes.append(chip.frame) }
        let inside = shapes.contains { $0.insetBy(dx: -1, dy: -1).contains(at) }
        let take = inside || dragging || typing || NSEvent.pressedMouseButtons != 0 && !panel.ignoresMouseEvents
        if panel.ignoresMouseEvents == take { panel.ignoresMouseEvents = !take }
        let isOver = inside || dragging
        if isOver != over {
            over = isOver
            refresh()
        }
    }

    private func refresh() {
        view = Orb.view(state())
        // A request that starts (spoken, or this box's) closes the box: the orb shows what she does now.
        if view.busy, typing { setTyping(false) }
        if let n = note, n.until < Date() { note = nil }
        let c = Orb.chip(view, words: TranscriptLine.tail(words(), max: 90), note: note?.text ?? "", typing: typing, over: over)
        if let shown, shown.view == view, shown.chip == c, shown.typing == typing, shown.over == over { return }
        shown = (view, c, typing, over)
        render(c)
    }

    private func render(_ c: Orb.Chip) {
        let listen = view.mode == .hearing || view.mode == .speaking
        let busy = view.busy
        orb.show(listen: listen, busy: busy, typing: typing, dim: view.mode == .muted || view.mode == .off, level: view.level,
                 label: busy ? "Stop Maya" : typing ? "Talk instead" : view.micLabel)
        close.isHidden = !(over || busy || typing)
        chipWidth = chip.apply(c)
        NSAnimationContext.runAnimationGroup { context in
            context.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.2
            chip.animator().alphaValue = c.shown ? 1 : 0
        }
        ringFor(listen: listen, work: view.mode == .working)
        layout()
    }

    /// The glow while she listens; the turning arc while she works.
    private func ringFor(listen: Bool, work: Bool) {
        let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        ring.opacity = listen || work ? 1 : 0
        ring.borderWidth = listen ? 1.5 : 0
        ring.borderColor = NSColor(rgb: 0x3B82F6).cgColor
        ring.shadowColor = NSColor(rgb: 0x3B82F6).cgColor
        ring.shadowOffset = .zero
        ring.shadowRadius = 5
        ring.shadowOpacity = listen ? 0.45 : 0
        arcs.forEach { $0.isHidden = !work }
        CATransaction.commit()
        if listen, !still, ring.animation(forKey: "glow") == nil {
            let glow = CABasicAnimation(keyPath: "shadowOpacity")
            glow.fromValue = 0.45
            glow.toValue = 0.8
            glow.duration = 0.8
            glow.autoreverses = true
            glow.repeatCount = .infinity
            ring.add(glow, forKey: "glow")
        } else if !listen {
            ring.removeAnimation(forKey: "glow")
        }
        if work, !still, ring.animation(forKey: "spin") == nil {
            let spin = CABasicAnimation(keyPath: "transform.rotation.z")
            spin.fromValue = 0
            spin.toValue = -2 * CGFloat.pi
            spin.duration = 1.1
            spin.repeatCount = .infinity
            ring.add(spin, forKey: "spin")
        } else if !work {
            ring.removeAnimation(forKey: "spin")
        }
    }

    private func layout() {
        let size = OrbButton.size
        let top = Orb.height - 6
        let capWidth: CGFloat = typing ? 3 + size + 4 + 220 + 4 : size
        let capHeight: CGFloat = typing ? size + 6 : size
        let capX = ((Orb.width - capWidth) / 2).rounded()
        let capY = top - capHeight
        capsule.isHidden = !typing
        capsule.frame = NSRect(x: capX, y: capY, width: capWidth, height: capHeight)
        orb.frame = NSRect(x: typing ? capX + 3 : capX, y: typing ? capY + 3 : capY, width: size, height: size)
        box.isHidden = !typing
        box.frame = NSRect(x: orb.frame.maxX + 4, y: capY + (capHeight - 28) / 2, width: 220, height: 28)
        send.frame = NSRect(x: 220 - 2 - 24, y: 2, width: 24, height: 24)
        let fieldHeight = ceil(field.sizeThatFits(NSSize(width: 160, height: 28)).height)
        field.frame = NSRect(x: 10, y: (28 - fieldHeight) / 2, width: 220 - 10 - 4 - 24 - 4, height: fieldHeight)
        close.frame = NSRect(x: capX - 4, y: top + 4 - 15, width: 15, height: 15)
        chip.frame = NSRect(x: ((Orb.width - chipWidth) / 2).rounded(), y: capY - 6 - OrbChip.height, width: chipWidth, height: OrbChip.height)
        chip.arrange()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        ring.position = CGPoint(x: orb.frame.midX, y: orb.frame.midY)
        CATransaction.commit()
    }

    // MARK: - Clicks

    /// Play starts her; the stop square stops her and leaves the type box; from the box, the orb talks again.
    private func clicked() {
        if view.busy {
            onStop()
            setTyping(true)
        } else if view.mode == .off {
            onSetUp()
        } else {
            if typing { setTyping(false) }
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

    /// Only while the type box is open does the panel take the keyboard (and every click in it); closed, it goes back to
    /// never taking focus, and clicks outside its shapes go through again.
    private func setTyping(_ on: Bool) {
        guard on != typing else { return }
        typing = on
        panel.typing = on
        field.stringValue = ""
        if on {
            panel.ignoresMouseEvents = false
            layout()
            panel.makeKey()
            panel.makeFirstResponder(field)
        } else if panel.isKeyWindow {
            // The keyboard goes back to the app you were in: out and in again, the panel is no longer key.
            panel.orderOut(nil)
            panel.orderFrontRegardless()
        }
        shown = nil
        refresh()
    }

    @objc private func typed() {
        let text = String(field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !text.isEmpty else { return }
        onSend(text)
        setTyping(false)
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        if selector == #selector(NSResponder.cancelOperation(_:)) {
            setTyping(false)
            return true
        }
        return false
    }
}
