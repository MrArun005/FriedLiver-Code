import AppKit
import CompanionCore

/// The voice's one colour: the blue the rest of FriedLiver uses for what is live.
extension NSColor {
    static let voiceAccent = NSColor.systemBlue
}

/// Bars that move with the voice's loudness.
final class LevelBars: NSView {
    private static let shape: [CGFloat] = [0.55, 0.85, 1, 0.8, 0.5]
    private var shown: CGFloat = 0
    private var target: CGFloat = 0
    private var timer: Timer?
    private var phase: CGFloat = 0

    var level: Float = 0 { didSet { target = CGFloat(level) } }
    var running = false {
        didSet {
            guard running != oldValue else { return }
            timer?.invalidate()
            timer = nil
            if running {
                timer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30, repeats: true) { [weak self] _ in self?.step() }
            } else {
                shown = 0
                needsDisplay = true
            }
        }
    }

    private func step() {
        shown += (target - shown) * (target > shown ? 0.5 : 0.15)
        target *= 0.92 // falls back when no level comes
        phase += 0.2
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        let count = LevelBars.shape.count
        let width: CGFloat = 3, gap: CGFloat = 2.5
        let total = CGFloat(count) * width + CGFloat(count - 1) * gap
        var x = (bounds.width - total) / 2
        NSColor.voiceAccent.setFill()
        for (i, s) in LevelBars.shape.enumerated() {
            let wobble = 0.85 + 0.15 * sin(phase + CGFloat(i) * 1.7)
            let h = max(3, bounds.height * min(1, 0.18 + 0.82 * shown * s * wobble))
            NSBezierPath(roundedRect: NSRect(x: x, y: (bounds.height - h) / 2, width: width, height: h), xRadius: 1.5, yRadius: 1.5).fill()
            x += width + gap
        }
    }
}

/// A panel that can take the keyboard for its typing field without bringing Companion forward.
private final class VoiceKeyPanel: NSPanel {
    var onEscape: () -> Void = {}
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { onEscape() }
}

/// What shows over the character while you talk to FriedLiver: the words as they are heard, live; what the
/// editor did with them; and a field to type into the same request.
final class VoicePanelController: NSObject, NSTextFieldDelegate {
    static let width: CGFloat = 340

    var onClose: () -> Void = {}
    var onType: (String) -> Void = { _ in }

    private let panel: VoiceKeyPanel
    private let background = NSVisualEffectView()
    private let badge = NSView()
    private let title = NSTextField(labelWithString: "Listening…")
    private let bars = LevelBars()
    private let close = NSButton()
    private let transcript = NSTextField(wrappingLabelWithString: "")
    private let status = NSTextField(labelWithString: "")
    private let field = NSTextField()
    private var place: (frame: NSRect, screen: NSRect)?
    private(set) var isVisible = false

    override init() {
        panel = VoiceKeyPanel(contentRect: NSRect(x: 0, y: 0, width: VoicePanelController.width, height: 150), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .companion
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.onEscape = { [weak self] in self?.onClose() }

        background.material = .popover
        background.state = .active
        background.blendingMode = .behindWindow
        background.wantsLayer = true
        background.layer?.cornerRadius = 16
        background.layer?.masksToBounds = true
        background.layer?.borderWidth = 1
        background.layer?.borderColor = NSColor.voiceAccent.withAlphaComponent(0.35).cgColor
        panel.contentView = background

        // The mic on a blue disc: the one coloured thing, the state at a glance.
        badge.wantsLayer = true
        badge.layer?.cornerRadius = 13
        badge.layer?.backgroundColor = NSColor.voiceAccent.cgColor
        let mic = NSImageView(image: NSImage(systemSymbolName: "mic.fill", accessibilityDescription: "Listening")?.withSymbolConfiguration(.init(pointSize: 12, weight: .semibold)) ?? NSImage())
        mic.contentTintColor = .white
        mic.frame = NSRect(x: 0, y: 0, width: 26, height: 26)
        mic.imageAlignment = .alignCenter
        badge.addSubview(mic)

        title.font = .systemFont(ofSize: 13, weight: .semibold)
        title.textColor = .labelColor

        close.image = NSImage(systemSymbolName: "xmark.circle.fill", accessibilityDescription: "Stop listening")
        close.isBordered = false
        close.imagePosition = .imageOnly
        close.contentTintColor = .tertiaryLabelColor
        close.target = self
        close.action = #selector(closeClicked)
        close.toolTip = "Stop listening (Esc)"

        transcript.font = .systemFont(ofSize: 15)
        transcript.textColor = .labelColor
        transcript.maximumNumberOfLines = 4
        transcript.lineBreakMode = .byWordWrapping
        transcript.isSelectable = false

        status.font = .systemFont(ofSize: 11.5)
        status.textColor = .secondaryLabelColor
        status.lineBreakMode = .byTruncatingTail

        field.font = .systemFont(ofSize: 13)
        field.placeholderString = "Type to add to it — Return sends"
        field.bezelStyle = .roundedBezel
        field.focusRingType = .none
        field.delegate = self
        field.target = self
        field.action = #selector(typed)

        for view in [badge, title, bars, close, transcript, status, field] as [NSView] { background.addSubview(view) }
    }

    /// Over the character, kept on the screen.
    func show(over frame: NSRect, on screen: NSRect) {
        place = (frame, screen)
        layout()
        panel.orderFrontRegardless() // without taking the keyboard from what you are doing
        isVisible = true
    }

    func hide() {
        guard isVisible else { return }
        bars.running = false
        panel.orderOut(nil)
        isVisible = false
        field.stringValue = ""
    }

    /// Follows the character when it moves.
    func follow(over frame: NSRect, on screen: NSRect) {
        guard isVisible else { return }
        place = (frame, screen)
        layout()
    }

    func setListening(_ on: Bool) {
        title.stringValue = on ? "Listening…" : "FriedLiver"
        bars.running = on
        badge.layer?.backgroundColor = (on ? NSColor.voiceAccent : NSColor.secondaryLabelColor).cgColor
        pulse(on)
        layout()
    }

    func setLevel(_ level: Float) { bars.level = level }

    func setTranscript(_ text: String) {
        let line = TranscriptLine.tail(text)
        transcript.stringValue = line.isEmpty ? "Say what to do…" : line
        transcript.textColor = line.isEmpty ? .tertiaryLabelColor : .labelColor
        layout()
    }

    func setStatus(_ text: String) {
        status.stringValue = text
        layout()
    }

    /// What is typed in the field and not sent yet: kept when switching to voice (⌃⌥T).
    var draft: String { field.stringValue }

    /// The field set from voice (what was heard and not sent), and, with `focus`, the keyboard to type on it. The panel
    /// takes the keyboard without bringing the Companion forward (a non-activating panel).
    func setDraft(_ text: String, focus: Bool) {
        field.stringValue = text
        guard focus, isVisible else { return }
        panel.makeKey()
        panel.makeFirstResponder(field)
        field.currentEditor()?.selectedRange = NSRange(location: (text as NSString).length, length: 0)
    }

    private func pulse(_ on: Bool) {
        guard let layer = badge.layer else { return }
        layer.removeAnimation(forKey: "pulse")
        guard on, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
        let glow = CABasicAnimation(keyPath: "shadowOpacity")
        glow.fromValue = 0.15
        glow.toValue = 0.7
        glow.duration = 0.8
        glow.autoreverses = true
        glow.repeatCount = .infinity
        layer.shadowColor = NSColor.voiceAccent.cgColor
        layer.shadowRadius = 6
        layer.shadowOffset = .zero
        layer.add(glow, forKey: "pulse")
    }

    private func layout() {
        let w = VoicePanelController.width
        let inner = w - 32
        let textHeight = ceil(transcript.sizeThatFits(NSSize(width: inner, height: 200)).height)
        let hasStatus = !status.stringValue.isEmpty
        let height: CGFloat = 14 + 26 + 10 + textHeight + (hasStatus ? 8 + 15 : 0) + 12 + 28 + 14
        var y = height - 14 - 26
        badge.frame = NSRect(x: 16, y: y, width: 26, height: 26)
        title.frame = NSRect(x: 50, y: y + 4, width: 150, height: 18)
        bars.frame = NSRect(x: w - 16 - 22 - 8 - 44, y: y + 3, width: 44, height: 20)
        close.frame = NSRect(x: w - 16 - 22, y: y + 2, width: 22, height: 22)
        y -= 10 + textHeight
        transcript.frame = NSRect(x: 16, y: y, width: inner, height: textHeight)
        if hasStatus {
            y -= 8 + 15
            status.frame = NSRect(x: 16, y: y, width: inner, height: 15)
        }
        status.isHidden = !hasStatus
        field.frame = NSRect(x: 14, y: 14, width: w - 28, height: 28)

        guard let place else { return }
        var x = place.frame.midX - w / 2
        x = min(max(x, place.screen.minX + 6), place.screen.maxX - w - 6)
        var top = place.frame.maxY + 8 + height
        if top > place.screen.maxY { top = place.frame.minY - 8 }
        panel.setFrame(NSRect(x: x, y: top - height, width: w, height: height), display: true)
    }

    @objc private func closeClicked() { onClose() }

    @objc private func typed() {
        let text = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        field.stringValue = ""
        onType(text)
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        if selector == #selector(NSResponder.cancelOperation(_:)) {
            onClose()
            return true
        }
        return false
    }
}
