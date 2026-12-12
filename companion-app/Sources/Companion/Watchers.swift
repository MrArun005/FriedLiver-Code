import AppKit
import CompanionCore

/// Keeps the text you copy. macOS has no "something was copied" event, so the pasteboard's change count is
/// read twice a second; the text itself is read only when that count moved.
final class ClipboardWatcher {
    private(set) var history = ClipboardHistory()
    private var timer: Timer?
    private var seen = NSPasteboard.general.changeCount

    func start() {
        timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in self?.check() }
        timer?.tolerance = 0.2
    }

    private func check() {
        let board = NSPasteboard.general
        guard board.changeCount != seen else { return }
        seen = board.changeCount
        let types = (board.types ?? []).map(\.rawValue)
        // A password manager's copy, a one-time code: marked by the app that copied it, and never kept.
        guard !PasteboardMarks.shouldSkip(types: types), let text = board.string(forType: .string) else { return }
        history.add(text)
    }

    /// Puts an earlier copy back on the pasteboard, and at the top of the history.
    func copyBack(_ text: String) {
        let board = NSPasteboard.general
        board.clearContents()
        board.setString(text, forType: .string)
        seen = board.changeCount
        history.add(text)
    }

    func clear() {
        history.clear()
    }
}

/// Notes each app you switch to, for the Recent Apps menu.
final class RecentAppsWatcher {
    private(set) var recent = RecentApps(ignoring: Bundle.main.bundleIdentifier ?? "dev.friedliver.companion")
    private var observer: NSObjectProtocol?

    func start() {
        observer = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] note in
            guard let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
                  app.activationPolicy == .regular,
                  let id = app.bundleIdentifier,
                  let url = app.bundleURL
            else { return }
            self?.recent.note(RecentApp(name: app.localizedName ?? url.deletingPathExtension().lastPathComponent, bundleID: id, path: url.path))
        }
    }
}

/// Your Apple Shortcuts, by the system's own `shortcuts` tool: listed off the main thread, run by exact name.
final class Shortcuts {
    private(set) var names: [String] = []
    private(set) var loaded = false
    private var reading = false
    private static let tool = URL(fileURLWithPath: "/usr/bin/shortcuts")

    func refresh() {
        guard !reading else { return }
        reading = true
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let output = Shortcuts.capture(["list"]) ?? ""
            let names = ShortcutList.parse(output)
            DispatchQueue.main.async {
                self?.names = names
                self?.loaded = true
                self?.reading = false
            }
        }
    }

    /// Runs one shortcut. The name is an argument after `--`, never part of a command line.
    func run(_ name: String) {
        let process = Process()
        process.executableURL = Shortcuts.tool
        process.arguments = ["run", "--", name]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try? process.run()
    }

    private static func capture(_ arguments: [String]) -> String? {
        let process = Process()
        let pipe = Pipe()
        process.executableURL = tool
        process.arguments = arguments
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        do { try process.run() } catch { return nil }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return String(data: data, encoding: .utf8)
    }
}
