import AppKit
import ApplicationServices
import CompanionCore

/// Reaches into the apps you connected: lists their windows, brings one forward, and puts a prompt into it —
/// pasted, then sent with the key you chose. Only ever on your word: a prompt you typed, to a window you picked.
/// It needs the Accessibility permission (System Settings → Privacy & Security → Accessibility); macOS asks once.
final class Reacher {
    private let defaults = UserDefaults.standard
    private(set) var connections: Connections

    init() {
        connections = Connections(saved: defaults.data(forKey: "connections"))
    }

    private func save() {
        defaults.set(connections.saved, forKey: "connections")
    }

    // MARK: - The connections

    /// The apps that are open and could be connected: ordinary apps, not this one, not ones connected already.
    func connectable() -> [NSRunningApplication] {
        NSWorkspace.shared.runningApplications
            .filter { $0.activationPolicy == .regular && $0.bundleIdentifier != nil && $0.bundleIdentifier != Bundle.main.bundleIdentifier }
            .filter { app in connections.connection(bundleID: app.bundleIdentifier ?? "") == nil }
            .sorted { ($0.localizedName ?? "") < ($1.localizedName ?? "") }
    }

    @discardableResult
    func connect(_ app: NSRunningApplication) -> Bool {
        guard let id = app.bundleIdentifier else { return false }
        let added = connections.add(Connection(name: app.localizedName ?? id, bundleID: id))
        save()
        return added
    }

    func disconnect(_ bundleID: String) {
        connections.remove(bundleID: bundleID)
        save()
    }

    func update(_ bundleID: String, _ change: (inout Connection) -> Void) {
        connections.update(bundleID: bundleID, change)
        save()
    }

    // MARK: - Permission

    /// Whether macOS lets Companion reach into other apps; with `ask`, macOS shows its prompt if not.
    func allowed(ask: Bool) -> Bool {
        AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: ask] as CFDictionary)
    }

    // MARK: - Windows

    private func running(_ bundleID: String) -> NSRunningApplication? {
        NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).first
    }

    private func axWindows(of app: NSRunningApplication) -> [AXUIElement] {
        let element = AXUIElementCreateApplication(app.processIdentifier)
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXWindowsAttribute as CFString, &value) == .success, let list = value as? [AXUIElement] else { return [] }
        return list
    }

    private func title(of window: AXUIElement) -> String {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &value) == .success else { return "" }
        return value as? String ?? ""
    }

    /// The open windows of a connected app, front first. Empty when it is not open, or permission is missing.
    func windows(of bundleID: String) -> [ReachWindow] {
        guard let app = running(bundleID) else { return [] }
        return axWindows(of: app).enumerated().map { ReachWindow(bundleID: bundleID, index: $0.offset, title: title(of: $0.element)) }
    }

    func isOpen(_ bundleID: String) -> Bool {
        running(bundleID) != nil
    }

    /// Brings one window of an app forward (its front window when `index` is nil). Returns whether the app is open.
    @discardableResult
    func bringForward(_ bundleID: String, window index: Int?) -> Bool {
        guard let app = running(bundleID) else { return false }
        if let index {
            let all = axWindows(of: app)
            if all.indices.contains(index) {
                AXUIElementPerformAction(all[index], kAXRaiseAction as CFString)
                AXUIElementSetAttributeValue(all[index], kAXMainAttribute as CFString, kCFBooleanTrue)
            }
        }
        app.activate(options: [.activateIgnoringOtherApps])
        return true
    }

    /// The window that shows a project — its folder's name in the title — among every open app's windows,
    /// those of apps you connected first. Nil when none does, or the Accessibility permission is missing.
    func window(showing project: String) -> (app: NSRunningApplication, index: Int)? {
        let open = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && $0.bundleIdentifier != nil && $0.bundleIdentifier != Bundle.main.bundleIdentifier }
        let connected = open.filter { connections.connection(bundleID: $0.bundleIdentifier ?? "") != nil }
        let others = open.filter { connections.connection(bundleID: $0.bundleIdentifier ?? "") == nil }
        for app in connected + others {
            if let index = ClaudeHooks.window(for: project, titles: axWindows(of: app).map(title)) { return (app, index) }
        }
        return nil
    }

    // MARK: - Sending a prompt

    private func press(_ combo: KeyCombo) {
        let source = CGEventSource(stateID: .combinedSessionState)
        var flags = CGEventFlags()
        if combo.command { flags.insert(.maskCommand) }
        if combo.shift { flags.insert(.maskShift) }
        if combo.option { flags.insert(.maskAlternate) }
        if combo.control { flags.insert(.maskControl) }
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(combo.keyCode), keyDown: down)
            event?.flags = flags
            event?.post(tap: .cghidEventTap)
        }
    }

    /// Puts `prompt` into windows of a connected app, one after the other: brings each forward, presses the
    /// app's focus shortcut if it has one, pastes, and presses its send key. What was on the clipboard is put
    /// back afterwards. `willPaste` is called just before the clipboard is borrowed, and `done` with how many
    /// windows it reached.
    func send(_ prompt: String, to bundleID: String, windows indexes: [Int?], willPaste: @escaping () -> Void, done: @escaping (Int) -> Void) {
        guard let connection = connections.connection(bundleID: bundleID), isOpen(bundleID), !indexes.isEmpty else { done(0); return }
        let board = NSPasteboard.general
        let kept = board.string(forType: .string)
        willPaste()
        board.clearContents()
        board.setString(prompt, forType: .string)

        var left = indexes
        var reached = 0
        func next() {
            guard !left.isEmpty else {
                // After the last paste has been taken: your own clipboard back.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                    willPaste()
                    board.clearContents()
                    if let kept { board.setString(kept, forType: .string) }
                    done(reached)
                }
                return
            }
            let index = left.removeFirst()
            guard bringForward(bundleID, window: index) else { next(); return }
            reached += 1
            var wait = 0.45 // the window is in front and takes keys
            if let focus = KeyCombo.parse(connection.focusKeys) {
                DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.press(focus) }
                wait += 0.25
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.press(.paste) }
            wait += 0.3
            if let submit = connection.submit.keys {
                DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.press(submit) }
                wait += 0.2
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) { next() }
        }
        next()
    }
}
