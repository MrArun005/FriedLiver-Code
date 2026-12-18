import AppKit
import CompanionCore

/// Listens for Claude Code: turned on, it adds the Companion's hooks to Claude Code's own settings (and takes
/// exactly those out again when turned off), then reads what Claude Code drops in the Companion's folder.
final class ClaudeCodeListener {
    private static let home = FileManager.default.homeDirectoryForCurrentUser
    /// Claude Code's settings folder: its own override if set, else ~/.claude.
    private static let claudeFolder: URL = {
        if let custom = ProcessInfo.processInfo.environment["CLAUDE_CONFIG_DIR"], !custom.isEmpty { return URL(fileURLWithPath: custom) }
        return home.appendingPathComponent(".claude")
    }()
    private static let settingsFile = claudeFolder.appendingPathComponent("settings.json")
    private static let folder = home.appendingPathComponent(".friedliver/companion")
    private static let eventsFolder = folder.appendingPathComponent("events")
    private static let scriptFile = folder.appendingPathComponent("\(ClaudeHooks.marker).sh")

    var onEvent: (ClaudeEvent) -> Void = { _ in }
    private var timer: Timer?
    /// The events folder, watched: a card the moment Claude Code drops a file, not at the next second.
    private var folderWatch: DispatchSourceFileSystemObject?

    /// Claude Code's settings as they are; nil when the file is there but cannot be read as settings (then it is left alone).
    private func settings() -> [String: Any]? {
        guard let data = try? Data(contentsOf: ClaudeCodeListener.settingsFile) else {
            return FileManager.default.fileExists(atPath: ClaudeCodeListener.settingsFile.path) ? nil : [:]
        }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    var isOn: Bool {
        settings().map(ClaudeHooks.hasHooks) ?? false
    }

    /// Turns the listening on or off. Returns what to tell you.
    func set(on: Bool) -> String {
        guard let now = settings() else { return "I could not read Claude Code's settings, so I left them alone" }
        let files = FileManager.default
        do {
            if on {
                try files.createDirectory(at: ClaudeCodeListener.eventsFolder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
                try ClaudeHooks.script(folder: ClaudeCodeListener.eventsFolder.path).write(to: ClaudeCodeListener.scriptFile, atomically: true, encoding: .utf8)
                try files.setAttributes([.posixPermissions: 0o700], ofItemAtPath: ClaudeCodeListener.scriptFile.path)
            }
            let next = on ? ClaudeHooks.addHooks(now, command: ClaudeHooks.command(script: ClaudeCodeListener.scriptFile.path)) : ClaudeHooks.removeHooks(now)
            try files.createDirectory(at: ClaudeCodeListener.claudeFolder, withIntermediateDirectories: true)
            let data = try JSONSerialization.data(withJSONObject: next, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
            try data.write(to: ClaudeCodeListener.settingsFile, options: .atomic) // whole or not at all
            return on ? "Claude notifications are on. Chats already open need a restart to start telling me." : "Claude notifications are off"
        } catch {
            return "I could not change Claude Code's settings"
        }
    }

    func start() {
        // Still looked at every second, in case the folder is made or replaced after the watch began.
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            self?.watchFolder()
            self?.read()
        }
        timer?.tolerance = 0.2
        watchFolder()
    }

    /// A file renamed into the folder (the hook writes <name>.part, then moves it) is a write to the folder.
    private func watchFolder() {
        guard folderWatch == nil else { return }
        let fd = open(ClaudeCodeListener.eventsFolder.path, O_EVTONLY)
        guard fd >= 0 else { return } // not made yet: the timer tries again
        let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: [.write, .delete, .rename], queue: .main)
        source.setEventHandler { [weak self] in
            guard let self else { return }
            if source.data.contains(.delete) || source.data.contains(.rename) {
                source.cancel() // the folder itself went: watched again once it is back
                self.folderWatch = nil
                return
            }
            self.read()
        }
        source.setCancelHandler { close(fd) }
        folderWatch = source
        source.resume()
    }

    private func read() {
        let files = FileManager.default
        guard let found = try? files.contentsOfDirectory(at: ClaudeCodeListener.eventsFolder, includingPropertiesForKeys: [.contentModificationDateKey, .fileSizeKey]) else { return }
        for file in found.filter({ $0.pathExtension == "json" }).sorted(by: { $0.lastPathComponent < $1.lastPathComponent }).prefix(50) {
            defer { try? files.removeItem(at: file) }
            guard let values = try? file.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey]),
                  let size = values.fileSize, size <= 400_000,
                  let changed = values.contentModificationDate, Date().timeIntervalSince(changed) < 120, // one from long ago is not news
                  let text = try? String(contentsOf: file, encoding: .utf8),
                  let event = ClaudeEvent(hookFile: text)
            else { continue }
            onEvent(event)
        }
    }
}
