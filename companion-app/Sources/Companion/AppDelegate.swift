import AppKit
import CompanionCore

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let clipboard = ClipboardWatcher()
    private let apps = RecentAppsWatcher()
    private let shortcuts = Shortcuts()
    private let store = CharacterStore()
    private let stage = StageController()
    private let updater = Updater()
    private var statusItem: NSStatusItem?
    private var character: CharacterWindowController?

    func applicationDidFinishLaunching(_ notification: Notification) {
        clipboard.start()
        apps.start()
        shortcuts.refresh()
        updater.start()

        stage.load(store.moves())
        let controller = CharacterWindowController(store: store, stage: stage, actions: { [weak self] in self?.toolbarActions() ?? [] })
        controller.menu = { [weak self] in
            let menu = NSMenu()
            menu.delegate = self // filled as it opens, the same as the menu bar's
            return menu
        }
        controller.show()
        character = controller

        // The menu bar has the same things as a menu: the way back to a character tucked away or behind a window.
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "figure.wave", accessibilityDescription: "Companion")
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        statusItem = item
    }

    // MARK: - The toolbar beside the character

    /// One button per thing it does; each opens one flat list under itself.
    private func toolbarActions() -> [ToolbarAction] {
        shortcuts.refresh() // for the next time; this one shows the names read last
        var actions = [
            ToolbarAction(symbol: "bolt.fill", label: "Shortcuts") { [weak self] view in self?.open(self?.shortcutItems() ?? [], under: view) },
            ToolbarAction(symbol: "doc.on.clipboard", label: "Clipboard history") { [weak self] view in self?.open(self?.clipboardItems() ?? [], under: view) },
            ToolbarAction(symbol: "clock.arrow.circlepath", label: "Recent apps") { [weak self] view in self?.open(self?.recentAppItems() ?? [], under: view) },
            ToolbarAction(symbol: "person.crop.circle", label: "Character") { [weak self] view in self?.open(self?.characterItems() ?? [], under: view) },
        ]
        if character?.hasMove == true {
            actions.append(ToolbarAction(symbol: "sparkles", label: "Do its move") { [weak self] _ in self?.character?.showMove() })
        }
        if let update = updater.available {
            actions.append(ToolbarAction(symbol: "arrow.down.circle.fill", label: "Update to \(update.version)") { [weak self] view in self?.open(self?.updateItems() ?? [], under: view) })
        }
        if character?.isPlaced == true {
            actions.append(ToolbarAction(symbol: "arrow.down.to.line", label: "Tuck away at the bottom") { [weak self] _ in self?.character?.tuckAway() })
        }
        // Quit is here too: the menu bar's icon can be out of sight behind the notch.
        actions.append(ToolbarAction(symbol: "ellipsis.circle", label: "Updates and Quit") { [weak self] view in self?.open(self?.appItems() ?? [], under: view) })
        return actions
    }

    private func open(_ items: [NSMenuItem], under view: NSView) {
        let menu = NSMenu()
        menu.autoenablesItems = false
        items.forEach(menu.addItem)
        character?.listOpen = true
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: -6), in: view)
        character?.listOpen = false
    }

    // MARK: - The menu bar

    func menuNeedsUpdate(_ menu: NSMenu) {
        shortcuts.refresh()
        menu.removeAllItems()
        menu.autoenablesItems = false
        menu.addItem(submenu("Shortcuts", symbol: "bolt.fill", items: shortcutItems()))
        menu.addItem(submenu("Clipboard", symbol: "doc.on.clipboard", items: clipboardItems()))
        menu.addItem(submenu("Recent Apps", symbol: "clock.arrow.circlepath", items: recentAppItems()))
        menu.addItem(.separator())
        menu.addItem(submenu("Character", symbol: "person.crop.circle", items: characterItems()))
        if character?.hasMove == true {
            menu.addItem(action("Do Its Move", symbol: "sparkles") { [weak self] in self?.character?.showMove() })
        }
        if character?.isPlaced == true {
            menu.addItem(action("Tuck Away at the Bottom", symbol: "arrow.down.to.line") { [weak self] in self?.character?.tuckAway() })
        } else {
            menu.addItem(action("Bring Out", symbol: "arrow.up.to.line") { [weak self] in self?.character?.bringOut() })
        }
        menu.addItem(.separator())
        appItems().forEach(menu.addItem)
    }

    private func appItems() -> [NSMenuItem] {
        updateItems() + [action("Quit Companion", symbol: "power") { NSApp.terminate(nil) }]
    }

    // MARK: - What the lists hold

    private func shortcutItems() -> [NSMenuItem] {
        let names = shortcuts.names
        guard !names.isEmpty else { return [note(shortcuts.loaded ? "No shortcuts in the Shortcuts app" : "Reading your shortcuts…")] }
        return names.map { name in action(name) { [weak self] in self?.shortcuts.run(name) } }
    }

    private func clipboardItems() -> [NSMenuItem] {
        let texts = clipboard.history.items
        let pictures = clipboard.pictures.items
        guard !texts.isEmpty || !pictures.isEmpty else { return [note("Nothing copied yet"), note("Kept in memory only, until you quit")] }
        var items: [NSMenuItem] = pictures.map { picture in
            let still = clipboard.still(of: picture)
            let item = action("Picture  \(still?.size ?? "")") { [weak self] in self?.clipboard.copyBack(picture: picture) }
            item.image = still?.image
            return item
        }
        if !pictures.isEmpty, !texts.isEmpty { items.append(.separator()) }
        items += texts.map { text in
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

    /// The characters as pictures: the eight that come with it, then yours, a set to each folder.
    private func characterItems() -> [NSMenuItem] {
        let current = store.choice
        var sets = [(title: "Comes with Companion", tiles: Cast.names.map { name in
            PickerTile(name: name.capitalized, image: store.still(ofBuiltIn: name), chosen: current == .builtIn(name)) { [weak self] in
                self?.character?.setCharacter(.builtIn(name))
            }
        })]
        let own = store.own().filter { !$0.isRun || current == .file($0.file) }
        for (group, characters) in Dictionary(grouping: own, by: \.group).sorted(by: { $0.key < $1.key }) {
            sets.append((title: group.isEmpty ? "Yours" : CharacterLibrary.displayName(ofFile: group), tiles: characters.map { character in
                PickerTile(name: character.name, image: store.still(of: character), chosen: current == .file(character.file)) { [weak self] in
                    self?.character?.setCharacter(.file(character.file))
                }
            }))
        }
        var items: [NSMenuItem] = []
        for set in sets {
            items.append(note(set.title))
            let pictures = NSMenuItem()
            pictures.view = CharacterPicker(set.tiles)
            items.append(pictures)
        }
        if own.isEmpty { items.append(note("None of your own yet")) }
        items.append(.separator())
        items.append(action("Choose Characters Folder…") { [weak self] in
            guard let self, self.store.chooseFolder() else { return }
            self.character?.loadPicture()
            self.stage.load(self.store.moves())
        })
        items.append(action("Open Characters Folder") { [weak self] in
            guard let self else { return }
            NSWorkspace.shared.open(self.store.chosenFolder ?? self.store.editorFolder ?? self.store.ownFolder)
        })
        return items
    }

    private func updateItems() -> [NSMenuItem] {
        var items: [NSMenuItem] = []
        if let update = updater.available {
            items.append(action("Update to \(update.version) and Restart", symbol: "arrow.down.circle") { [weak self] in self?.updater.install() })
            items.append(action("What's New") { NSWorkspace.shared.open(update.page) })
        } else {
            items.append(action("Check for Updates") { [weak self] in self?.updater.check(userAsked: true) })
        }
        items.append(note(updater.status ?? "Version \(updater.current)"))
        items.append(.separator())
        return items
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

/// A menu item that runs a closure: the lists are rebuilt every time they open, so each item carries its own action.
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
