import AppKit

/// Beside the character while it takes notes of a call: a red dot, "Taking notes · 12:34", and Stop. It stays on
/// top of everything, on every Space, and is not tucked away with the character; one click anywhere on it stops.
final class NotesBadgeController {
    var onStop: () -> Void = {}
    private let panel: NSPanel
    private let label = NSTextField(labelWithString: "Taking notes · 00:00")
    private let dot = NSView()
    private let stop = NSButton(title: "Stop", target: nil, action: nil)
    private(set) var isVisible = false
    static let size = NSSize(width: 232, height: 38)

    init() {
        panel = NSPanel(contentRect: NSRect(origin: .zero, size: NotesBadgeController.size), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.isMovable = false
        panel.setAccessibilityLabel("Companion is taking notes")

        let pill = ClickView(frame: NSRect(origin: .zero, size: NotesBadgeController.size))
        pill.wantsLayer = true
        pill.layer?.backgroundColor = NSColor(calibratedWhite: 0.11, alpha: 0.96).cgColor
        pill.layer?.cornerRadius = NotesBadgeController.size.height / 2
        pill.layer?.borderWidth = 1.5
        pill.layer?.borderColor = NSColor.systemRed.cgColor
        pill.onClick = { [weak self] in self?.onStop() }
        pill.toolTip = "Click to stop taking notes"

        dot.wantsLayer = true
        dot.layer?.backgroundColor = NSColor.systemRed.cgColor
        dot.layer?.cornerRadius = 6
        dot.frame = NSRect(x: 14, y: (NotesBadgeController.size.height - 12) / 2, width: 12, height: 12)
        let pulse = CABasicAnimation(keyPath: "opacity")
        pulse.fromValue = 1
        pulse.toValue = 0.45
        pulse.duration = 0.8
        pulse.autoreverses = true
        pulse.repeatCount = .infinity
        if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { dot.layer?.add(pulse, forKey: "pulse") }
        pill.addSubview(dot)

        label.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        label.textColor = .white
        label.frame = NSRect(x: 34, y: (NotesBadgeController.size.height - 17) / 2, width: 130, height: 17)
        pill.addSubview(label)

        // Solid red, white words: a panel that never becomes key would draw a system button greyed.
        stop.isBordered = false
        stop.wantsLayer = true
        stop.layer?.backgroundColor = NSColor.systemRed.cgColor
        stop.layer?.cornerRadius = 12
        stop.attributedTitle = NSAttributedString(string: "Stop", attributes: [.foregroundColor: NSColor.white, .font: NSFont.systemFont(ofSize: 12, weight: .semibold)])
        stop.target = self
        stop.action = #selector(stopIt)
        stop.frame = NSRect(x: NotesBadgeController.size.width - 56 - 7, y: (NotesBadgeController.size.height - 24) / 2, width: 56, height: 24)
        stop.setAccessibilityLabel("Stop taking notes")
        pill.addSubview(stop)
        panel.contentView = pill
    }

    @objc private func stopIt() { onStop() }

    func set(_ text: String, stopping: Bool) {
        label.stringValue = stopping ? "Stopping…" : text
        stop.isEnabled = !stopping
        stop.alphaValue = stopping ? 0.5 : 1
        panel.setAccessibilityValue(label.stringValue)
    }

    /// Left of the character, at its middle; right of it when there is no room. Kept on the screen.
    func show(beside character: NSRect, on screen: NSRect) {
        let size = NotesBadgeController.size
        var x = character.minX - size.width - 6
        if x < screen.minX + 4 { x = character.maxX + 6 }
        x = min(max(x, screen.minX + 4), screen.maxX - size.width - 4)
        let y = min(max(character.midY - size.height / 2, screen.minY + 4), screen.maxY - size.height - 4)
        panel.setFrame(NSRect(x: x, y: y, width: size.width, height: size.height), display: true)
        panel.orderFrontRegardless() // again each time: nothing may cover it while it listens
        isVisible = true
    }

    func hide() {
        panel.orderOut(nil)
        isVisible = false
    }
}

/// A view that takes a click anywhere on it.
private final class ClickView: NSView {
    var onClick: () -> Void = {}
    override func mouseDown(with event: NSEvent) { onClick() }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}
