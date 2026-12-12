import AppKit

/// Takes a click anywhere on it, without the app coming forward.
private final class BubbleView: NSVisualEffectView {
    var onClick: () -> Void = {}

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { onClick() }
}

/// What the character says: a small rounded note over its head. It goes by itself after long enough to
/// read it; a line that matters (a timer, the battery) waits for a click, a minute at most.
final class BubbleController {
    private static let maxWidth: CGFloat = 260

    private let panel: NSPanel
    private let background = BubbleView()
    private let label = NSTextField(wrappingLabelWithString: "")
    private var hide: DispatchWorkItem?
    private var onClick: (() -> Void)?
    private(set) var isVisible = false

    init() {
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 120, height: 34), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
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
        background.layer?.cornerRadius = 14
        background.layer?.masksToBounds = true
        background.onClick = { [weak self] in
            let lead = self?.onClick
            self?.dismiss()
            lead?()
        }

        label.font = .systemFont(ofSize: 13)
        label.textColor = .labelColor
        label.isSelectable = false
        label.maximumNumberOfLines = 4
        label.lineBreakMode = .byTruncatingTail
        background.addSubview(label)
        panel.contentView = background
    }

    /// Shows `text` centred over `character`, kept on `screen`. `lift` is room to leave for the toolbar.
    /// `onClick` is where a click on it leads (to the editor, for an agent that waits); a click always dismisses it.
    func say(_ text: String, over character: NSRect, on screen: NSRect, lift: CGFloat = 0, sticky: Bool = false, onClick: (() -> Void)? = nil) {
        self.onClick = onClick
        label.stringValue = text
        let inner = BubbleController.maxWidth - 24
        let fit = label.sizeThatFits(NSSize(width: inner, height: 200))
        let size = NSSize(width: min(BubbleController.maxWidth, ceil(fit.width) + 24), height: ceil(fit.height) + 16)
        label.frame = NSRect(x: 12, y: 8, width: size.width - 24, height: size.height - 16)
        var x = character.midX - size.width / 2
        x = min(max(x, screen.minX + 6), screen.maxX - size.width - 6)
        var y = character.maxY + 6 + lift
        if y + size.height > screen.maxY { y = max(screen.minY + 6, character.minY - size.height - 6) }
        panel.setFrame(NSRect(x: x, y: y, width: size.width, height: size.height), display: true)
        panel.orderFrontRegardless()
        isVisible = true

        hide?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.dismiss() }
        hide = work
        DispatchQueue.main.asyncAfter(deadline: .now() + (sticky ? 60 : min(9, 2.2 + Double(text.count) * 0.055)), execute: work)
    }

    func dismiss() {
        hide?.cancel()
        guard isVisible else { return }
        panel.orderOut(nil)
        isVisible = false
    }
}
