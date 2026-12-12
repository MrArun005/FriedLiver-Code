import AppKit
import CompanionCore

/// Keeps the text and the pictures you copy. macOS has no "something was copied" event, so the pasteboard's change count is
/// read twice a second; the text itself is read only when that count moved.
final class ClipboardWatcher {
    private(set) var history = ClipboardHistory()
    private(set) var pictures = PictureHistory()
    /// A small still and the size of each picture kept, for the list: made once, not each time it opens.
    private var stills: [Data: (image: NSImage, size: String)] = [:]
    private var timer: Timer?
    private var seen = NSPasteboard.general.changeCount
    /// Something you copied was kept: `true` for a picture.
    var onCopy: (Bool) -> Void = { _ in }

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
        guard !PasteboardMarks.shouldSkip(types: types) else { return }
        var kept = false
        if let text = board.string(forType: .string) { kept = history.add(text) }
        // A file copied in Finder carries its icon as a picture: that is a file, not a picture you copied.
        if !types.contains(NSPasteboard.PasteboardType.fileURL.rawValue), let picture = ClipboardWatcher.png(on: board) {
            keep(picture)
            onCopy(true)
        } else if kept {
            onCopy(false)
        }
    }

    /// The picture on the pasteboard as PNG: as it is, or made from the TIFF most apps copy.
    // ponytail: read and encoded on the main thread, a blink for a full-screen picture; a background queue if it is ever felt
    static func png(on board: NSPasteboard) -> Data? {
        if let png = board.data(forType: .png) { return png }
        guard let tiff = board.data(forType: .tiff), tiff.count <= 10 * PictureHistory.maxBytes else { return nil }
        return NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:])
    }

    private func keep(_ picture: Data) {
        guard pictures.add(picture) else { return }
        stills = stills.filter { pictures.items.contains($0.key) }
    }

    /// A still of a kept picture, 44 points high at most, and its size in pixels.
    func still(of picture: Data) -> (image: NSImage, size: String)? {
        if let made = stills[picture] { return made }
        guard let rep = NSBitmapImageRep(data: picture), rep.pixelsWide > 0, rep.pixelsHigh > 0 else { return nil }
        let scale = min(44.0 / Double(rep.pixelsHigh), 110.0 / Double(rep.pixelsWide), 1)
        let size = NSSize(width: max(1, Double(rep.pixelsWide) * scale), height: max(1, Double(rep.pixelsHigh) * scale))
        let small = NSImage(size: size)
        small.lockFocus()
        rep.draw(in: NSRect(origin: .zero, size: size))
        small.unlockFocus()
        let made = (image: small, size: "\(rep.pixelsWide) × \(rep.pixelsHigh)")
        stills[picture] = made
        return made
    }

    /// The clipboard is about to be borrowed (to paste a prompt into an app) or handed back: that is not you copying.
    func overlook() {
        DispatchQueue.main.async { [weak self] in self?.seen = NSPasteboard.general.changeCount }
    }

    /// Puts an earlier picture back on the pasteboard, and at the top of the pictures.
    func copyBack(picture: Data) {
        let board = NSPasteboard.general
        board.clearContents()
        board.setData(picture, forType: .png)
        seen = board.changeCount
        keep(picture)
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
        pictures.clear()
        stills.removeAll()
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
