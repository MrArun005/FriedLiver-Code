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
        image = NSImage(systemSymbolName: action.symbol, accessibilityDescription: action.label)
        imagePosition = .imageOnly
        isBordered = false
        bezelStyle = .regularSquare
        contentTintColor = .labelColor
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
