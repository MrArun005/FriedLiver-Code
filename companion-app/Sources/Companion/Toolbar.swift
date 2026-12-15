import AppKit

/// One button of the character's toolbar: a symbol, its name for the tooltip, and what a click does.
/// The button itself is handed over so a list can open right under it.
struct ToolbarAction {
    let symbol: String
    let label: String
    let run: (NSView) -> Void
}

final class ToolbarButton: NSButton {
    private var run: (NSView) -> Void = { _ in }

    convenience init(_ action: ToolbarAction) {
        self.init(frame: NSRect(x: 0, y: 0, width: 32, height: 30))
        run = action.run
        image = ToolbarButton.tile(action.symbol, label: action.label)
        imagePosition = .imageOnly
        imageScaling = .scaleNone
        isBordered = false
        bezelStyle = .regularSquare
        toolTip = action.label
        setAccessibilityLabel(action.label)
        target = self
        self.action = #selector(fire)
        translatesAutoresizingMaskIntoConstraints = false
        widthAnchor.constraint(equalToConstant: 32).isActive = true
        heightAnchor.constraint(equalToConstant: 30).isActive = true
    }

    @objc private func fire() {
        run(self)
    }

    /// Each thing's own colour, the same as its mark in the menu on Windows and Linux.
    private static func tint(_ symbol: String) -> NSColor {
        switch symbol {
        case "mic.fill": return .voiceAccent
        case "record.circle", "stop.circle.fill": return .systemRed
        case "bolt.fill": return .systemYellow
        case "doc.on.clipboard": return .systemTeal
        case "tray", "tray.full": return .systemGreen
        case "camera.viewfinder": return .systemOrange
        case "timer": return .systemPink
        case "music.note": return .systemPurple
        case "clock.arrow.circlepath": return .systemBrown
        case "person.crop.circle": return .systemRed
        case "sparkles": return .systemMint
        case "wand.and.stars": return NSColor(calibratedRed: 0.96, green: 0.65, blue: 0, alpha: 1)
        case "paperplane": return .systemBlue
        case "person.2", "person.crop.circle.badge.exclamationmark": return .systemIndigo
        case "arrow.down.circle.fill": return .systemGreen
        case "arrow.down.to.line": return .systemGray
        default: return NSColor(calibratedWhite: 0.3, alpha: 1)
        }
    }

    /// The symbol in white on a rounded tile of its colour.
    private static func tile(_ symbol: String, label: String) -> NSImage {
        let side: CGFloat = 26
        let config = NSImage.SymbolConfiguration(pointSize: 13, weight: .semibold)
        let glyph = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)?.withSymbolConfiguration(config)
        let white = glyph.map { glyph in
            NSImage(size: glyph.size, flipped: false) { rect in
                glyph.draw(in: rect)
                NSColor.white.set()
                rect.fill(using: .sourceAtop)
                return true
            }
        }
        let image = NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
            let shape = NSBezierPath(roundedRect: rect.insetBy(dx: 0.5, dy: 0.5), xRadius: 7.5, yRadius: 7.5)
            NSGradient(starting: tint(symbol).blended(withFraction: 0.14, of: .white) ?? tint(symbol), ending: tint(symbol).blended(withFraction: 0.08, of: .black) ?? tint(symbol))?.draw(in: shape, angle: -90)
            if let white {
                white.draw(in: NSRect(x: (side - white.size.width) / 2, y: (side - white.size.height) / 2, width: white.size.width, height: white.size.height))
            }
            return true
        }
        image.accessibilityDescription = label
        return image
    }
}

/// Reports the pointer coming over the toolbar and leaving it, so it stays while you are on it.
final class HoverView: NSVisualEffectView {
    var onInside: (Bool) -> Void = { _ in }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
    }

    override func mouseEntered(with event: NSEvent) { onInside(true) }
    override func mouseExited(with event: NSEvent) { onInside(false) }
}

/// The row of buttons that shows beside the character while the pointer is on it: a small floating strip,
/// not a menu. Each button opens one flat list.
final class ToolbarController {
    private let panel: NSPanel
    private let background = HoverView()
    private let stack = NSStackView()
    var onPointerInside: (Bool) -> Void = { _ in }
    /// It came up, or went: what stands over the character makes room.
    var onChange: () -> Void = {}
    private(set) var isVisible = false

    init() {
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 200, height: 42), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .companion
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true

        background.material = .popover
        background.state = .active
        background.blendingMode = .behindWindow
        background.wantsLayer = true
        background.layer?.cornerRadius = 12
        background.layer?.masksToBounds = true
        background.onInside = { [weak self] inside in self?.onPointerInside(inside) }

        stack.orientation = .horizontal
        stack.spacing = 2
        stack.edgeInsets = NSEdgeInsets(top: 6, left: 8, bottom: 6, right: 8)
        stack.translatesAutoresizingMaskIntoConstraints = false
        background.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: background.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: background.trailingAnchor),
            stack.topAnchor.constraint(equalTo: background.topAnchor),
            stack.bottomAnchor.constraint(equalTo: background.bottomAnchor),
        ])
        panel.contentView = background
    }

    /// Above the character, centred on it; under it when there is no room above. Kept on the screen.
    func show(_ actions: [ToolbarAction], beside character: NSRect, on screen: NSRect) {
        stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        actions.forEach { stack.addArrangedSubview(ToolbarButton($0)) }
        let size = NSSize(width: CGFloat(actions.count) * 34 + 14, height: 42)
        var x = character.midX - size.width / 2
        x = min(max(x, screen.minX + 6), screen.maxX - size.width - 6)
        var y = character.maxY + 4
        if y + size.height > screen.maxY { y = max(screen.minY + 6, character.minY - size.height - 4) }
        panel.setFrame(NSRect(x: x, y: y, width: size.width, height: size.height), display: true)
        panel.orderFrontRegardless()
        let was = isVisible
        isVisible = true
        if !was { onChange() }
    }

    func hide() {
        guard isVisible else { return }
        panel.orderOut(nil)
        isVisible = false
        onChange()
    }
}
