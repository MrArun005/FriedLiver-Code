import AppKit
import CompanionCore

/// One row of the shelf: a file that drags out (or every file, for the last row), or a piece of text that
/// a click copies.
private final class ShelfRow: NSView, NSDraggingSource {
    private let paths: [String]
    private let onClick: (() -> Void)?
    private var pressAt: NSPoint?
    private var dragging = false

    init(title: String, icon: NSImage?, paths: [String], strong: Bool = false, onClick: (() -> Void)? = nil, onRemove: (() -> Void)? = nil) {
        self.paths = paths
        self.onClick = onClick
        super.init(frame: NSRect(x: 0, y: 0, width: ShelfController.width, height: 30))
        wantsLayer = true
        layer?.cornerRadius = 7
        if strong { layer?.backgroundColor = NSColor.labelColor.withAlphaComponent(0.12).cgColor }
        toolTip = paths.isEmpty ? "Click to copy" : (paths.count > 1 ? "Drag them all out" : "Drag it out")

        var left: CGFloat = 6
        if let icon {
            let picture = NSImageView(frame: NSRect(x: left, y: 3, width: 24, height: 24))
            picture.image = icon
            picture.imageScaling = .scaleProportionallyUpOrDown
            picture.unregisterDraggedTypes() // the row drags, not the picture in it
            addSubview(picture)
            left += 30
        }
        let right: CGFloat = onRemove == nil ? 6 : 28
        let label = NSTextField(labelWithString: title)
        label.font = strong ? .systemFont(ofSize: 12, weight: .semibold) : .systemFont(ofSize: 13)
        label.lineBreakMode = .byTruncatingMiddle
        label.alignment = strong ? .center : .natural
        label.frame = NSRect(x: left, y: 6, width: ShelfController.width - left - right, height: 18)
        addSubview(label)

        if let onRemove {
            let remove = ClosureButton(symbol: "xmark.circle.fill", label: "Take off the shelf", run: onRemove)
            remove.frame = NSRect(x: ShelfController.width - 26, y: 5, width: 20, height: 20)
            addSubview(remove)
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        pressAt = event.locationInWindow
        dragging = false
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start = pressAt, !dragging, !paths.isEmpty else { return }
        let at = event.locationInWindow
        guard abs(at.x - start.x) + abs(at.y - start.y) > 4 else { return }
        dragging = true
        // Each file is its own item, so a folder or an upload box receives them all.
        let items: [NSDraggingItem] = paths.enumerated().map { index, path in
            let item = NSDraggingItem(pasteboardWriter: URL(fileURLWithPath: path) as NSURL)
            let icon = NSWorkspace.shared.icon(forFile: path)
            let spot = convert(at, from: nil)
            item.setDraggingFrame(NSRect(x: spot.x - 16 + CGFloat(index) * 4, y: spot.y - 16 - CGFloat(index) * 4, width: 32, height: 32), contents: icon)
            return item
        }
        beginDraggingSession(with: items, event: event, source: self)
    }

    override func mouseUp(with event: NSEvent) {
        if !dragging { onClick?() }
        pressAt = nil
        dragging = false
    }

    func draggingSession(_ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext) -> NSDragOperation {
        [.copy, .generic]
    }
}

/// A small borderless button that runs a closure.
final class ClosureButton: NSButton {
    private var run: () -> Void = {}

    convenience init(symbol: String, label: String, run: @escaping () -> Void) {
        self.init(frame: .zero)
        self.run = run
        image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)
        imagePosition = .imageOnly
        isBordered = false
        contentTintColor = .secondaryLabelColor
        toolTip = label
        setAccessibilityLabel(label)
        target = self
        action = #selector(fire)
    }

    @objc private func fire() {
        run()
    }
}

/// The shelf, beside the character: what was dropped on it, each row ready to be dragged out again.
final class ShelfController {
    static let width: CGFloat = 190

    private let panel: NSPanel
    private let background = NSVisualEffectView()
    private(set) var isVisible = false

    init() {
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: ShelfController.width + 12, height: 42), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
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
        panel.contentView = background
    }

    /// Shows the items beside `character`, on the side with more room. Hides itself when there are none.
    func show(_ items: [ShelfItem], beside character: NSRect, on screen: NSRect, copy: @escaping (String) -> Void, remove: @escaping (Int) -> Void) {
        background.subviews.forEach { $0.removeFromSuperview() }
        guard !items.isEmpty else { hide(); return }

        var rows: [ShelfRow] = []
        let files = items.compactMap(\.path)
        if files.count > 1 {
            rows.append(ShelfRow(title: "Drag all \(files.count) files", icon: nil, paths: files, strong: true))
        }
        // Newest at the top; the "all" row at the bottom, nearest the hand.
        for item in items {
            switch item.kind {
            case .file(let path):
                let icon = NSWorkspace.shared.icon(forFile: path)
                rows.append(ShelfRow(title: item.name, icon: icon, paths: [path], onRemove: { remove(item.id) }))
            case .text(let text):
                let icon = NSImage(systemSymbolName: "text.alignleft", accessibilityDescription: nil)
                rows.append(ShelfRow(title: item.name, icon: icon, paths: [], onClick: { copy(text) }, onRemove: { remove(item.id) }))
            }
        }
        let height = min(CGFloat(rows.count) * 34 + 8, screen.height - 40)
        var y: CGFloat = 6
        for row in rows where y + 30 <= height {
            row.frame.origin = NSPoint(x: 6, y: y)
            background.addSubview(row)
            y += 34
        }

        let size = NSSize(width: ShelfController.width + 12, height: height)
        var x = character.maxX + 6
        if x + size.width > screen.maxX - 6 { x = character.minX - size.width - 6 }
        x = min(max(x, screen.minX + 6), screen.maxX - size.width - 6)
        let bottom = min(max(character.minY, screen.minY + 6), screen.maxY - size.height - 6)
        panel.setFrame(NSRect(x: x, y: bottom, width: size.width, height: size.height), display: true)
        panel.orderFrontRegardless()
        isVisible = true
    }

    func hide() {
        guard isVisible else { return }
        panel.orderOut(nil)
        isVisible = false
    }
}
