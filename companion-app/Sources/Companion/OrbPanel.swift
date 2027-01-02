import AppKit
import Carbon.HIToolbox
import CompanionCore

extension NSColor {
    /// A colour given as 0xRRGGBB (Orb.dot).
    convenience init(rgb: UInt32, alpha: CGFloat = 1) {
        self.init(srgbRed: CGFloat((rgb >> 16) & 0xFF) / 255, green: CGFloat((rgb >> 8) & 0xFF) / 255, blue: CGFloat(rgb & 0xFF) / 255, alpha: alpha)
    }
}

/// The orb's panel: it takes the keyboard only while you type in its box (and keeps it Orb.escapeSeconds after an Escape
/// there, `holding`, for a second Escape), and never brings the Companion forward.
private final class OrbKeyPanel: NSPanel {
    var typing = false
    var holding = false
    var onEscape: () -> Void = {}
    override var canBecomeKey: Bool { typing || holding }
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
    static let heights: [CGFloat] = [5, 10, 14, 9, 5]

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
    /// Each bar in its own slot: the slot follows the microphone (Orb.barScales), the bar beats inside it.
    private var slots: [CALayer] = []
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

        // Five voice bars, 2 points wide, 2.5 apart; each slot the bars' full height, so it scales about their middle.
        let heights = OrbButton.heights
        barsLayer.frame = CGRect(x: (w - 20) / 2, y: (h - 14) / 2, width: 20, height: 14)
        for (i, bh) in heights.enumerated() {
            let slot = CALayer()
            slot.frame = CGRect(x: CGFloat(i) * 4.5, y: 0, width: 2, height: 14)
            let bar = CALayer()
            bar.frame = CGRect(x: 0, y: (14 - bh) / 2, width: 2, height: bh)
            bar.cornerRadius = 1
            slot.addSublayer(bar)
            barsLayer.addSublayer(slot)
            slots.append(slot)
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

    /// Its face (Orb.button); `hot`: under the pointer, a little lighter; `scales`: each bar's height with your voice
    /// (Orb.barScales).
    func show(_ button: Orb.Button, hot: Bool, scales: [Double], label: String) {
        let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let icon = NSColor(rgb: button.amber ? OrbButton.amber : OrbButton.ink)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        shade.colors = [NSColor(rgb: hot ? 0x303339 : 0x292C31).cgColor, NSColor(rgb: hot ? 0x303339 : 0x141518).cgColor]
        body.borderColor = button.amber ? icon.cgColor : NSColor(white: 1, alpha: 0x30 / 255).cgColor
        // With Maya's sign on it (maya-app), that stays while she works, too: what a click does shows under the pointer.
        let sign = OrbController.signed && !hot && (button.face == .stop || button.face == .hollowStop)
        barsLayer.isHidden = button.face != .bars && !sign
        if OrbController.signed {
            barsLayer.frame.origin.y = (OrbButton.height - 14) / 2 + (button.progress ? 1 : 0)
            for (i, bar) in bars.enumerated() {
                // Her voice's bars while she hears or talks; at rest they stand as the M.
                let m = Orb.mark[i], h = OrbButton.heights[i]
                bar.frame = button.live ? CGRect(x: 0, y: (14 - h) / 2, width: 2, height: h) : CGRect(x: 0, y: 14 * (1 - m.bottom), width: 2, height: 14 * (m.bottom - m.top))
            }
        }
        play.isHidden = button.face != .play
        play.opacity = button.dim ? 0.65 : 1
        let hollow = button.face == .hollowStop
        square.isHidden = button.face != .stop && !hollow || sign
        square.backgroundColor = hollow ? NSColor.clear.cgColor : icon.cgColor
        square.borderWidth = hollow ? 1.5 : 0
        // Working: the square sits a point higher, clear of the line under it.
        square.frame.origin.y = (OrbButton.height - 10) / 2 + (button.progress ? 1 : 0)
        track.isHidden = !button.progress
        for (i, bar) in bars.enumerated() {
            // Mint while she listens or talks, and still mint a moment after a request ends ("Done").
            bar.backgroundColor = NSColor(rgb: button.amber ? OrbButton.amber : button.live || button.done ? OrbButton.mint : OrbButton.ink).cgColor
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
        // Each bar follows the microphone's level on top of its beat, easing over 0.1 s; with Reduce Motion, at once
        // (island.html .hearing .bars i: scale with a .1s linear transition, none with reduced motion).
        CATransaction.begin()
        if still {
            CATransaction.setDisableActions(true)
        } else {
            CATransaction.setAnimationDuration(0.1)
            CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .linear))
        }
        for (slot, scale) in zip(slots, scales) {
            slot.transform = CATransform3DMakeScale(1, CGFloat(max(0, scale)), 1)
        }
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
/// The microphone at the orb's top right, always there: green while anything of hers hears, struck through on red while
/// muted. A click mutes every microphone at once, or lets her hear again (AppDelegate.toggleWakeMute).
private final class OrbMic: NSView {
    var onClick: () -> Void = {}
    var sound = OrbController.Sound.none {
        didSet {
            guard sound != oldValue else { return }
            isHidden = sound == .none
            needsDisplay = true
            let says = OrbController.micSays(sound)
            toolTip = says
            setAccessibilityLabel(says)
        }
    }

    override init(frame: NSRect) {
        super.init(frame: frame)
        isHidden = true
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { onClick() }
    override func accessibilityPerformPress() -> Bool {
        onClick()
        return true
    }

    override func draw(_ dirtyRect: NSRect) {
        let disc = NSBezierPath(ovalIn: bounds.insetBy(dx: 0.5, dy: 0.5))
        (sound == .muted ? NSColor(rgb: 0xE5484D) : NSColor(rgb: 0x28292E, alpha: 0.95)).setFill()
        disc.fill()
        let ink = sound == .muted ? NSColor.white : sound == .open ? NSColor(rgb: OrbButton.mint) : NSColor(rgb: 0xB4B4BB)
        ink.setStroke()
        let x = bounds.midX, y = bounds.midY
        let mic = NSBezierPath(roundedRect: NSRect(x: x - 1.6, y: y - 1, width: 3.2, height: 5.4), xRadius: 1.6, yRadius: 1.6)
        mic.move(to: NSPoint(x: x - 3.2, y: y + 0.4))
        mic.curve(to: NSPoint(x: x + 3.2, y: y + 0.4), controlPoint1: NSPoint(x: x - 3, y: y - 3.4), controlPoint2: NSPoint(x: x + 3, y: y - 3.4))
        mic.move(to: NSPoint(x: x, y: y - 2.6))
        mic.line(to: NSPoint(x: x, y: y - 4.6))
        if sound == .muted {
            mic.move(to: NSPoint(x: x - 4.4, y: y + 4.6))
            mic.line(to: NSPoint(x: x + 4.4, y: y - 4.6))
        }
        mic.lineWidth = 1.2
        mic.lineCapStyle = .round
        mic.stroke()
    }
}

private final class OrbField: NSTextField {
    var onPress: () -> Void = {}

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        onPress()
        super.mouseDown(with: event)
    }
}

/// The chip under the orb: a dot in the state's colour, what she is doing, and what a click does when it does something
/// ("Answer", "Resume": island.html #act, mint, amber while a task needs you, outlined in its own colour). A click opens
/// what it points to. Words wider than it can be (a note) wrap onto a second line rather than being cut off, except
/// under the open type box, where there is room for one.
private final class OrbChip: NSVisualEffectView {
    static let height: CGFloat = 19
    static let maxWidth: CGFloat = 280

    var onClick: () -> Void = {}
    /// It leads somewhere (Orb.Chip.opens, or a note with a link): a button for VoiceOver.
    var leads = false
    let dot = NSView()
    let label = NSTextField(wrappingLabelWithString: "Maya")
    private let act = NSTextField(labelWithString: "")
    private var actWidth: CGFloat = 0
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
        act.font = .systemFont(ofSize: 11, weight: .semibold)
        act.alignment = .center
        act.wantsLayer = true
        act.layer?.borderWidth = 1
        act.isHidden = true
        act.setAccessibilityElement(false)
        addSubview(dot)
        addSubview(label)
        addSubview(act)
        setAccessibilityElement(true)
        setAccessibilityRole(.staticText)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    /// Sets its words, dot and action word (`amber`: a task needs you); returns the size it wants: one line, or two at its
    /// widest when the words need them and `oneLine` does not hold it to one (under the open type box).
    func apply(_ chip: Orb.Chip, amber: Bool, oneLine: Bool) -> NSSize {
        label.stringValue = chip.text
        dot.layer?.backgroundColor = NSColor(rgb: chip.dot).cgColor
        setAccessibilityLabel(chip.spokenLabel)
        setAccessibilityRole(leads ? .button : .staticText)
        // The action word: 1 point after the gap, 6 points either side of it, in a pill outlined at 45% of its colour.
        act.isHidden = chip.act.isEmpty
        act.stringValue = chip.act
        let actFont = act.font ?? .systemFont(ofSize: 11, weight: .semibold)
        actWidth = chip.act.isEmpty ? 0 : ceil((chip.act as NSString).size(withAttributes: [.font: actFont]).width) + 12
        let actColour = amber ? OrbButton.amber : OrbButton.mint
        act.textColor = NSColor(rgb: actColour)
        act.layer?.borderColor = NSColor(rgb: actColour, alpha: 0.45).cgColor
        let extra = actWidth > 0 ? 5 + 1 + actWidth : 0
        let font = label.font ?? .systemFont(ofSize: 11, weight: .medium)
        // A text field keeps 2 points free at either side of its words.
        let fit = ceil((chip.text as NSString).size(withAttributes: [.font: font]).width) + 4
        if oneLine || 9 + 5 + 5 + fit + extra + 9 <= OrbChip.maxWidth {
            lines = 1
            label.maximumNumberOfLines = 1
            label.cell?.wraps = false
            label.lineBreakMode = .byTruncatingTail
            layer?.cornerRadius = OrbChip.height / 2
            return NSSize(width: min(OrbChip.maxWidth, 9 + 5 + 5 + fit + extra + 9), height: OrbChip.height)
        }
        lines = 2
        label.maximumNumberOfLines = 2
        label.cell?.wraps = true
        label.lineBreakMode = .byWordWrapping
        label.cell?.truncatesLastVisibleLine = true
        layer?.cornerRadius = 10
        label.cell?.usesSingleLineMode = false
        // As high as the two lines need in the field: a point less, and it shows one.
        let room = NSRect(x: 0, y: 0, width: OrbChip.maxWidth - 19 - 9 - extra, height: 200)
        let line = ceil(NSLayoutManager().defaultLineHeight(for: font))
        let needs = ceil(label.cell?.cellSize(forBounds: room).height ?? 2 * line)
        return NSSize(width: OrbChip.maxWidth, height: min(needs, 2 * line + 6) + 8)
    }

    /// Its dot, words and action word, inside its frame as it is now.
    func arrange() {
        let extra = actWidth > 0 ? 5 + 1 + actWidth : 0
        let width = max(0, bounds.width - 19 - 9 - extra)
        if actWidth > 0 {
            let font = act.font ?? .systemFont(ofSize: 11, weight: .semibold)
            let h = ceil(NSLayoutManager().defaultLineHeight(for: font)) + 2
            act.frame = NSRect(x: bounds.width - 9 - actWidth, y: ((bounds.height - h) / 2).rounded(), width: actWidth, height: h)
            act.layer?.cornerRadius = h / 2
        }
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

    override func accessibilityPerformPress() -> Bool {
        guard leads else { return false }
        onClick()
        return true
    }
}

/// Maya at the top (CompanionCore/Orb.swift): a compact voice button at the top centre of the main screen, on every
/// Space and over full-screen apps, floating over the windows you work in without ever taking the keyboard from them
/// unless you type to her. Its five bars give way under the pointer to play, which starts listening (no name needed);
/// while she hears, talks or works it is a stop square, which stops her and opens the type box under it; the × at its
/// top left stops her at once. Idle with nothing to say it is only the bars. Under the pointer the type box fades in
/// under the button ("Ask Maya…"; while she works, "Add to it or correct it…", for a correction or a follow-up), and
/// stays while the pointer crosses the gap. The chip says what she is doing when there is something to say (under the
/// box while that is open): what she hears or does, with Answer or Resume when a task needs you or is paused, "Done" a
/// moment after a request, muted, and, with the character hidden (Only Maya), what the character would have said. Drag
/// it anywhere on a screen: the spot is kept until the menu's Put Maya Back at the Top. Outside its shapes, clicks go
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
    /// The microphone, all of it: what its button shows, and a click on it.
    enum Sound { case none, open, closed, muted }
    var sound: () -> Sound = { .none }
    /// Her bars stand as her own sign, an M, where the app is hers alone (maya-app).
    static var signed = false
    /// What its button says it does (Maya's own app has no mute, and says it its own way).
    static var micSays: (Sound) -> String = { sound in
        sound == .muted ? "Microphone muted. Click to hear again (⌃⌥M)" : "\(sound == .open ? "Microphone on" : "Microphone closed until she needs it"). Click to mute (⌃⌥M)"
    }
    var onMute: () -> Void = {}
    /// Sent from the type box; `done(true)` once FriedLiver has the line, `done(false)` when it could not take it (the
    /// words then stay in the box).
    var onSend: (String, @escaping (Bool) -> Void) -> Void = { _, done in done(false) }
    /// The chip of a task (working, queued, paused, or one that needs you: Answer, Resume): the editor comes forward.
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
    private let mic = OrbMic(frame: NSRect(x: 0, y: 0, width: 17, height: 17))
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
    /// The pointer over the button, its ×, its type box or the chip while that leads somewhere (not while the box is
    /// shut), or it left them less than Orb.leaveSeconds ago; over the button itself.
    private var over = false
    private var onButton = false
    /// The last time the pointer was on her with the box not shut (Orb.stillOver).
    private var lastOn: Date?
    /// Escape, the × or a line sent closed the box: it stays shut while the pointer stays, until it moves on the button
    /// again or leaves (Orb.stillShut).
    private var shut = false
    /// Where the pointer was at the last look, to tell a fresh move from a pointer at rest.
    private var pointerAt: NSPoint?
    /// A line typed here is on its way: sent once, and the words stay until FriedLiver has it; meanwhile they cannot be
    /// changed and the chip says "Sending…".
    private var sending = false
    /// The first Escape in the box: a second within Orb.escapeSeconds stops her (Orb.secondEscape). Meanwhile the panel
    /// keeps the keyboard, and only keys sent to it are looked at (escapeMonitor), until escapeRelease gives it back.
    private var escapedAt: Date?
    private var escapeMonitor: Any?
    private var escapeRelease: DispatchWorkItem?
    /// The chip takes clicks only while it leads somewhere: a task in the editor (Orb.Chip.opens), a note with a link.
    private var chipTakes = false
    private var note: (text: String, until: Date, onClick: (() -> Void)?)?
    /// "Done" after a request ran (Orb.ackAfter, Orb.ackNow).
    private var ack: Orb.Ack?
    /// What VoiceOver was last told (Orb.spoken).
    private var announced = ""
    /// The type box's hint now (Orb.placeholder).
    private var hint = ""
    private var dragFrom: NSPoint?
    private var dragging = false
    private var chipSize = NSSize(width: 60, height: OrbChip.height)

    private static let placedKey = "orbPlaced", xKey = "orbX", yKey = "orbY"
    private static let boxWidth: CGFloat = Orb.box, boxHeight: CGFloat = 34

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
            // Kept on the screen it is dragged over, with room under the button for the box and the chip (Orb.dragged).
            let want = NSPoint(x: origin.x + to.x - from.x, y: origin.y + to.y - from.y)
            let screens = NSScreen.screens.map { (frame: $0.frame, visible: $0.visibleFrame) }
            let main = NSScreen.screens.first?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
            self.panel.setFrameOrigin(Orb.dragged(to: want, screens: screens, main: main))
            self.moved()
        }
        orb.onDragEnd = { [weak self] in self?.dropped() }
        orb.onMenu = { [weak self] event in
            guard let self, let menu = self.menu() else { return }
            NSMenu.popUpContextMenu(menu, with: event, for: self.orb)
        }

        // The type box under the button (island.html #box): under the pointer (not while she hears you), and while you
        // type. It fades in (Orb.revealSeconds) and closes at once.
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
        box.alphaValue = 0
        field.isBordered = false
        field.drawsBackground = false
        field.focusRingType = .none
        field.font = .systemFont(ofSize: 12)
        field.textColor = .white
        setHint(Orb.placeholder(.ready))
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

        // ×: she stops at once, and the draft goes with the box (island.html #x); a "Done" waiting to show goes too.
        close.onClick = { [weak self] in self?.stopNow() }
        close.isHidden = true
        content.addSubview(close)
        mic.onClick = { [weak self] in self?.onMute() }
        content.addSubview(mic)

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

    /// A reply from the editor (VoiceController.onReplied); `wasWorking`: a request voice started ran before it. A request
    /// answered or done is acknowledged with "Done" once she is idle; a new one, a stop or an error drop that (Orb.ackAfter).
    func replied(_ reply: VoiceReply, wasWorking: Bool, undone: Bool = false) {
        ack = Orb.ackAfter(ack, wasWorking: wasWorking, reply: reply, undone: undone, now: Date())
        refresh()
    }

    /// A task in the editor finished ("Claude finished: …"): said a moment under the orb once she is idle, as a
    /// request's "Done" (Windows main.js: the done news sets the orb's acknowledgement).
    func acknowledge(_ text: String) {
        let line = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !line.isEmpty else { return }
        ack = Orb.Ack(text: line, at: Date())
        refresh()
    }

    private func tick() {
        trackPointer()
        ticks += 1
        if ticks % 5 == 0 { refresh() } // about six times a second, as the Windows orb looks
    }

    /// Over the button, its ×, its type box (with the gap up to the button, so moving into the box keeps it open) or the
    /// chip while it leads somewhere, the pointer is over her; their clicks are hers; anywhere else they go through to
    /// the app below. Off them, the box stays Orb.leaveSeconds more (crossing a gap), then closes. After Escape, the × or
    /// a send the box stays shut under a pointer at rest; a fresh move on the button, or leaving, opens it to the pointer
    /// again (Orb.stillShut); onto the chip alone it stays shut, so a request that needs you stays where it is.
    private func trackPointer() {
        let at = panel.convertPoint(fromScreen: NSEvent.mouseLocation)
        var hover = [orb.frame]
        if !close.isHidden { hover.append(close.frame) }
        if !mic.isHidden { hover.append(mic.frame) }
        if !box.isHidden { hover.append(NSRect(x: box.frame.minX, y: box.frame.minY, width: box.frame.width, height: orb.frame.minY - box.frame.minY)) }
        let onChip = chipTakes && chip.alphaValue > 0.5 && chip.frame.insetBy(dx: -1, dy: -1).contains(at)
        let onHer = hover.contains { $0.insetBy(dx: -1, dy: -1).contains(at) } || onChip || dragging
        let onIt = orb.frame.insetBy(dx: -1, dy: -1).contains(at) || dragging
        let moved = pointerAt.map { $0 != at } ?? false
        pointerAt = at
        shut = Orb.stillShut(shut, over: onHer, onButton: onIt, moved: moved)
        let now = Date()
        if onHer, !shut { lastOn = now }
        let isOver = !shut && Orb.stillOver(on: onHer, lastOn: lastOn, now: now)
        // Shut, its clicks are still hers (the button under the pointer is still a button).
        let take = onHer || typing || NSEvent.pressedMouseButtons != 0 && !panel.ignoresMouseEvents
        if panel.ignoresMouseEvents == take { panel.ignoresMouseEvents = !take }
        if isOver != over || onIt != onButton {
            over = isOver
            onButton = onIt
            refresh()
        }
    }

    private func refresh() {
        mic.sound = sound()
        // "Done" shows once she is idle again, for a moment (Orb.ackNow).
        var input = state()
        let acked = Orb.ackNow(ack, busy: Orb.view(input).busy, now: Date())
        ack = acked.ack
        input.ack = acked.text
        let now = Orb.view(input)
        // A task that newly needs you, her hearing you, or a request that starts closes the box and keeps it shut under
        // the pointer: the chip shows it, and the draft waits in the box. Late progress and a stop's own ending leave
        // it, so the box a stop opens stays (Orb.closesTypeBox).
        let closes = Orb.closesTypeBox(before: view, now: now)
        view = now
        if typing, closes { return dismiss(discard: false) }
        if let n = note, n.until < Date() { note = nil }
        let c = Orb.chip(view, words: TranscriptLine.tail(words(), max: 90), note: note?.text ?? "", sending: sending)
        let b = Orb.button(view, typing: typing, onButton: onButton)
        if let shown, shown.view == view, shown.chip == c, shown.button == b, shown.typing == typing, shown.over == over,
           shown.onButton == onButton { return }
        shown = (view, c, b, typing, over, onButton)
        render(c, b)
    }

    private func render(_ c: Orb.Chip, _ b: Orb.Button) {
        let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let boxed = Orb.typeBox(view, typing: typing, over: over)
        orb.show(b, hot: onButton, scales: Orb.barScales(view), label: Orb.buttonLabel(view, typing: typing))
        close.isHidden = !Orb.closeShown(view, typing: typing, over: over)
        reveal(boxed, still: still)
        setHint(Orb.placeholder(view.mode))
        box.layer?.borderColor = typing ? NSColor(rgb: OrbButton.mint, alpha: 0.6).cgColor : NSColor(white: 1, alpha: 0x30 / 255).cgColor
        // A note's link only while the note shows (never while she is busy).
        chipTakes = c.opens || !view.busy && c.shown && c.text == note?.text && note?.onClick != nil
        chip.leads = chipTakes
        chipSize = chip.apply(c, amber: view.mode == .waiting, oneLine: boxed)
        NSAnimationContext.runAnimationGroup { context in
            context.duration = still ? 0 : 0.2
            chip.animator().alphaValue = c.shown ? 1 : 0
        }
        layout()
        announce(Orb.spoken(view, chip: c))
    }

    /// The type box fades in (Orb.revealSeconds; at once with Reduce Motion) and closes at once (island.html #box).
    private func reveal(_ on: Bool, still: Bool) {
        guard on == box.isHidden else { return }
        guard on else {
            box.isHidden = true
            box.alphaValue = 0
            return
        }
        box.alphaValue = still ? 1 : 0
        box.isHidden = false
        guard !still else { return }
        NSAnimationContext.runAnimationGroup { context in
            context.duration = Orb.revealSeconds
            context.timingFunction = CAMediaTimingFunction(name: .easeOut)
            box.animator().alphaValue = 1
        }
    }

    /// The type box's hint, set only when it changes (Orb.placeholder).
    private func setHint(_ text: String) {
        guard text != hint else { return }
        hint = text
        field.placeholderAttributedString = NSAttributedString(string: text, attributes: [.foregroundColor: NSColor(rgb: 0xBEC2CA), .font: NSFont.systemFont(ofSize: 12)])
    }

    /// VoiceOver hears what she is doing as it changes: a new state, a new line, never each word heard (Orb.spoken).
    private func announce(_ line: String) {
        guard line != announced else { return }
        announced = line
        guard !line.isEmpty else { return }
        NSAccessibility.post(element: panel, notification: .announcementRequested,
                             userInfo: [.announcement: line, .priority: NSAccessibilityPriorityLevel.medium.rawValue])
    }

    /// The button at the top, the type box under it, the chip under the button, or under the box while it is open.
    private func layout() {
        let top = Orb.height - 6
        orb.frame = NSRect(x: ((Orb.width - OrbButton.width) / 2).rounded(), y: top - OrbButton.height, width: OrbButton.width, height: OrbButton.height)
        box.setFrameOrigin(NSPoint(x: ((Orb.width - OrbController.boxWidth) / 2).rounded(), y: orb.frame.minY - 6 - OrbController.boxHeight))
        close.frame = NSRect(x: orb.frame.minX - 4, y: orb.frame.maxY + 4 - 15, width: 15, height: 15)
        mic.frame = NSRect(x: orb.frame.maxX - 12, y: orb.frame.maxY + 5 - 17, width: 17, height: 17)
        let above = box.isHidden ? orb.frame.minY : box.frame.minY
        chip.frame = NSRect(x: ((Orb.width - chipSize.width) / 2).rounded(), y: above - 6 - chipSize.height, width: chipSize.width, height: chipSize.height)
        chip.arrange()
    }

    // MARK: - Clicks

    /// From the type box, the button talks again; the stop square stops her (and drops a "Done" not shown yet) and leaves
    /// the type box, for a follow-up; else play starts her.
    private func clicked() {
        if typing {
            setTyping(false)
            onListen()
        } else if view.busy {
            ack = nil
            onStop()
            setTyping(true)
        } else if view.mode == .off {
            onSetUp()
        } else {
            onListen()
        }
        refresh()
    }

    /// A task's chip (Answer, Resume, or the work going on) brings the editor forward, where it is answered or resumed:
    /// the Companion approves nothing. A note's chip follows its link.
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
            releaseKeys() // typing again within the Escape window: the keyboard stays, for the box
            panel.ignoresMouseEvents = false
            panel.makeKey()
            panel.makeFirstResponder(field)
            (field.currentEditor() as? NSTextView)?.insertionPointColor = NSColor(rgb: OrbButton.mint)
            lockField(sending)
        } else if panel.isKeyWindow {
            if panel.holding {
                // After an Escape: the panel keeps the keyboard a moment (holdKeys), but nothing in it takes the keys.
                panel.makeFirstResponder(nil)
            } else {
                // The keyboard goes back to the app you were in: out and in again, the panel is no longer key.
                panel.orderOut(nil)
                panel.orderFrontRegardless()
            }
        }
        shown = nil
        refresh()
    }

    /// Escape: the words go and the box closes, even under the pointer (island.html Escape). Escape again within
    /// Orb.escapeSeconds stops her, as the × does (island.html ESC_MS).
    private func cancelTyping() {
        if Orb.secondEscape(firstAt: escapedAt, now: Date()) { return stopNow() }
        if typing { holdKeys() }
        dismiss(discard: true)
    }

    /// The × or Escape twice: she stops at once, and the draft goes with the box; a "Done" waiting to show goes too.
    private func stopNow() {
        releaseKeys()
        ack = nil
        onStop()
        dismiss(discard: true)
    }

    /// After the first Escape in the box, the panel keeps the keyboard for Orb.escapeSeconds, so a second Escape reaches
    /// it (as Windows keeps it on the orb for ESC_MS); then it goes back to the app you were in. The panel had the
    /// keyboard already (you were typing in it), so no other app loses a key it would have had; clicking another app
    /// takes the keyboard back at once, as ever. Only keys sent to this panel are looked at: a local monitor, which
    /// never sees another app's keys (a global one would, and would need Input Monitoring).
    private func holdKeys() {
        escapedAt = Date()
        panel.holding = true
        if escapeMonitor == nil {
            escapeMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self else { return event }
                return self.heldKey(event)
            }
        }
        escapeRelease?.cancel()
        let release = DispatchWorkItem { [weak self] in self?.releaseKeys() }
        escapeRelease = release
        DispatchQueue.main.asyncAfter(deadline: .now() + Orb.escapeSeconds, execute: release)
    }

    /// A key while the panel holds the keyboard after an Escape: Escape again in time stops her (Orb.secondEscape); any
    /// other key gives the keyboard back at once. Neither goes into the closed box. A key held down (its repeats) is not
    /// a second Escape. Keys for another window go on as they came.
    private func heldKey(_ event: NSEvent) -> NSEvent? {
        guard panel.holding, !typing, event.window === panel else { return event }
        if event.keyCode == UInt16(kVK_Escape) {
            if event.isARepeat { return nil }
            if Orb.secondEscape(firstAt: escapedAt, now: Date()) { stopNow() } else { releaseKeys() }
            return nil
        }
        releaseKeys()
        return nil
    }

    /// The Escape window ends (Orb.escapeSeconds, another key, the ×, typing again): the monitor goes, and the keyboard
    /// goes back to the app you were in unless you type in the box again.
    private func releaseKeys() {
        escapeRelease?.cancel()
        escapeRelease = nil
        if let monitor = escapeMonitor { NSEvent.removeMonitor(monitor) }
        escapeMonitor = nil
        escapedAt = nil
        guard panel.holding else { return }
        panel.holding = false
        if !typing, panel.isKeyWindow {
            panel.orderOut(nil)
            panel.orderFrontRegardless()
        }
    }

    /// The box closes and stays shut while the pointer stays over her, until it moves on the button again or leaves
    /// (Orb.stillShut); `discard`: the words in it go too (Escape, the ×). No leave grace: it closes now.
    private func dismiss(discard: Bool) {
        if discard {
            field.stringValue = ""
            sendLooks()
        }
        shut = true
        over = false
        lastOn = nil
        shown = nil
        if typing { setTyping(false) } else { refresh() }
    }

    /// Enter or send: the line goes once; the words stay in the box, unchangeable, and the chip says "Sending…" until
    /// FriedLiver answers (VoiceController.type; island.html `readOnly` while sending).
    @objc private func typed() {
        let draft = field.stringValue
        let text = String(draft.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !text.isEmpty, !sending else { return }
        sending = true
        lockField(true)
        sendLooks()
        refresh()
        onSend(text) { [weak self] ok in self?.sent(draft, ok: ok) }
    }

    /// FriedLiver's answer to a send. Taken: the words go and the box closes, shut under the pointer. Not taken: the
    /// words stay for another try and the box closes, shut, so the chip can say why ("Not sent…"); a fresh move on the
    /// button opens it again with them. Words changed since (more typed, or the × or Escape threw them away) are left
    /// as they are, and so is the box.
    private func sent(_ draft: String, ok: Bool) {
        sending = false
        lockField(false)
        sendLooks()
        guard let words = Orb.afterSend(field.stringValue, sent: draft, ok: ok) else { return refresh() }
        field.stringValue = words
        sendLooks()
        dismiss(discard: false)
    }

    /// While a line is on its way the box's words cannot be changed (the field and, while you type in it, its editor),
    /// and send says "Sending…" to VoiceOver (island.html `readOnly`, sendLabel).
    private func lockField(_ locked: Bool) {
        field.isEditable = !locked
        (field.currentEditor() as? NSTextView)?.isEditable = !locked
        send.setAccessibilityLabel(locked ? Orb.sendingLine : "Send")
    }

    /// Send is mint with something to send, grey while the box is empty or a line is on its way (island.html .sending).
    private func sendLooks() {
        let grey = field.stringValue.isEmpty || sending
        send.layer?.backgroundColor = NSColor(rgb: grey ? 0x383B42 : OrbButton.mint).cgColor
        send.contentTintColor = NSColor(rgb: grey ? 0xB1B5BD : 0x132C24)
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
