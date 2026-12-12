import AppKit

/// One character in the picker: its picture, its name, and what choosing it does.
struct PickerTile {
    let name: String
    let image: NSImage?
    let chosen: Bool
    let pick: () -> Void
}

/// A set of characters as pictures, six to a row: one item of the Character list.
// ponytail: a set is one menu item, so a folder of hundreds makes an item taller than the screen; a scroll view then
final class CharacterPicker: NSView {
    private static let cell = NSSize(width: 62, height: 66)
    private static let columns = 6

    init(_ tiles: [PickerTile]) {
        let cell = CharacterPicker.cell, columns = CharacterPicker.columns
        let rows = (tiles.count + columns - 1) / columns
        super.init(frame: NSRect(x: 0, y: 0, width: CGFloat(columns) * cell.width + 20, height: CGFloat(rows) * cell.height + 4))
        for (index, tile) in tiles.enumerated() {
            let x = 10 + CGFloat(index % columns) * cell.width
            let y = frame.height - 2 - CGFloat(index / columns + 1) * cell.height
            addSubview(TileButton(tile, frame: NSRect(x: x + 2, y: y + 2, width: cell.width - 4, height: cell.height - 4)))
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }
}

/// A picture with its name under it; the chosen one is marked, the one under the pointer lit.
final class TileButton: NSButton {
    private let chosen: Bool
    private let pick: () -> Void

    init(_ tile: PickerTile, frame: NSRect) {
        chosen = tile.chosen
        pick = tile.pick
        super.init(frame: frame)
        title = tile.name
        image = tile.image ?? NSImage(systemSymbolName: "film", accessibilityDescription: nil)
        imagePosition = .imageAbove
        imageScaling = .scaleProportionallyDown
        font = .systemFont(ofSize: 10)
        lineBreakMode = .byTruncatingTail
        isBordered = false
        wantsLayer = true
        layer?.cornerRadius = 8
        toolTip = tile.name
        setAccessibilityLabel(tile.chosen ? "\(tile.name), chosen" : tile.name)
        target = self
        action = #selector(fire)
        light(false)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used")
    }

    private func light(_ on: Bool) {
        let color: NSColor = chosen ? .controlAccentColor.withAlphaComponent(0.3) : (on ? .labelColor.withAlphaComponent(0.1) : .clear)
        layer?.backgroundColor = color.cgColor
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways], owner: self, userInfo: nil))
    }

    override func mouseEntered(with event: NSEvent) { light(true) }
    override func mouseExited(with event: NSEvent) { light(false) }

    @objc private func fire() {
        // The list closes, whichever menu it is part of, then the character changes.
        var menu = enclosingMenuItem?.menu
        while let above = menu?.supermenu { menu = above }
        menu?.cancelTracking()
        pick()
    }
}
