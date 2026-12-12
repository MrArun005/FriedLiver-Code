import AppKit
import CompanionCore

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let clipboard = ClipboardWatcher()
    private let apps = RecentAppsWatcher()
    private let shortcuts = Shortcuts()
    private var statusItem: NSStatusItem?
    private var character: CharacterWindowController?

    func applicationDidFinishLaunching(_ notification: Notification) {
        clipboard.start()
        apps.start()
        shortcuts.refresh()

        let controller = CharacterWindowController(menu: { [weak self] in self?.buildMenu() ?? NSMenu() })
        controller.show()
        character = controller

        // The same menu from the menu bar: the way back to a character you tucked away or lost behind a window.
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "figure.wave", accessibilityDescription: "Companion")
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        statusItem = item
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        for item in buildMenu().items {
            item.menu?.removeItem(item)
            menu.addItem(item)
        }
    }

    // MARK: - The menu

    func buildMenu() -> NSMenu {
        shortcuts.refresh() // for the next time it opens; this one shows the names read last
        let menu = NSMenu()
        menu.autoenablesItems = false

        menu.addItem(submenu("Shortcuts", symbol: "bolt.fill", items: shortcutItems()))
        menu.addItem(submenu("Clipboard", symbol: "doc.on.clipboard", items: clipboardItems()))
        menu.addItem(submenu("Recent Apps", symbol: "clock.arrow.circlepath", items: recentAppItems()))
        menu.addItem(.separator())
        menu.addItem(submenu("Character", symbol: "person.crop.circle", items: characterItems()))
        if character?.isPlaced == true {
            menu.addItem(action("Tuck Away at the Bottom", symbol: "arrow.down.to.line") { [weak self] in self?.character?.tuckAway() })
        } else {
            menu.addItem(action("Bring Out", symbol: "arrow.up.to.line") { [weak self] in self?.character?.bringOut() })
        }
        menu.addItem(.separator())
        menu.addItem(action("Quit Companion", symbol: "power") { NSApp.terminate(nil) })
        return menu
    }

    private func shortcutItems() -> [NSMenuItem] {
        let names = shortcuts.names
        guard !names.isEmpty else { return [note(shortcuts.loaded ? "No shortcuts in the Shortcuts app" : "Reading your shortcuts…")] }
        return names.map { name in action(name) { [weak self] in self?.shortcuts.run(name) } }
    }

    private func clipboardItems() -> [NSMenuItem] {
        let texts = clipboard.history.items
        guard !texts.isEmpty else { return [note("Nothing copied yet"), note("Kept in memory only, until you quit")] }
        var items = texts.map { text in
            let item = action(ClipboardHistory.label(for: text)) { [weak self] in self?.clipboard.copyBack(text) }
            item.toolTip = String(text.prefix(600))
            return item
        }
        items.append(.separator())
        items.append(action("Clear History") { [weak self] in self?.clipboard.clear() })
        return items
    }

    private func recentAppItems() -> [NSMenuItem] {
        let recent = apps.recent.items
        guard !recent.isEmpty else { return [note("Apps you switch to show here")] }
        return recent.map { app in
            let item = action(app.name) {
                NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: app.path), configuration: NSWorkspace.OpenConfiguration())
            }
            let icon = NSWorkspace.shared.icon(forFile: app.path)
            icon.size = NSSize(width: 16, height: 16)
            item.image = icon
            return item
        }
    }

    private func characterItems() -> [NSMenuItem] {
        let current = character?.characterName ?? Cast.fallback
        return Cast.names.map { name in
            let item = action(name.capitalized) { [weak self] in self?.character?.setCharacter(name) }
            item.state = name == current ? .on : .off
            return item
        }
    }

    // MARK: - Menu pieces

    private func submenu(_ title: String, symbol: String, items: [NSMenuItem]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
        let sub = NSMenu(title: title)
        sub.autoenablesItems = false
        items.forEach(sub.addItem)
        item.submenu = sub
        return item
    }

    private func action(_ title: String, symbol: String? = nil, _ run: @escaping () -> Void) -> NSMenuItem {
        let item = ClosureMenuItem(title: title, run: run)
        if let symbol { item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
        return item
    }

    private func note(_ title: String) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.isEnabled = false
        return item
    }
}

/// A menu item that runs a closure: the menu is rebuilt every time it opens, so each item carries its own action.
final class ClosureMenuItem: NSMenuItem {
    private let run: () -> Void

    init(title: String, run: @escaping () -> Void) {
        self.run = run
        super.init(title: title, action: #selector(fire), keyEquivalent: "")
        target = self
    }

    @available(*, unavailable)
    required init(coder: NSCoder) {
        fatalError("not used")
    }

    @objc private func fire() {
        run()
    }
}
