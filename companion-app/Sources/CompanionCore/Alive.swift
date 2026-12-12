import Foundation

/// One thing on the shelf: a file, by its path, or a piece of text.
public struct ShelfItem: Equatable {
    public enum Kind: Equatable {
        case file(path: String)
        case text(String)
    }

    public let id: Int
    public let kind: Kind

    /// What the shelf shows for it: the file's name, or the start of the text on one line.
    public var name: String {
        switch kind {
        case .file(let path): return (path as NSString).lastPathComponent
        case .text(let text): return ClipboardHistory.label(for: text, max: 28)
        }
    }

    public var path: String? {
        if case .file(let path) = kind { return path }
        return nil
    }
}

/// Things dropped on the character: a few now, a few later, carried out together. Files are kept by path
/// (nothing is copied or moved); text is kept in memory only, like the clipboard.
public struct Shelf {
    public static let limit = 40

    public private(set) var items: [ShelfItem] = []
    private var next = 1

    public init(paths: [String] = []) {
        add(files: paths)
    }

    /// Adds files by path. One already there is not added twice. Returns how many were new.
    @discardableResult
    public mutating func add(files paths: [String]) -> Int {
        var added = 0
        for path in paths where path.hasPrefix("/") && !items.contains(where: { $0.path == path }) {
            guard items.count < Shelf.limit else { break }
            items.append(ShelfItem(id: next, kind: .file(path: path)))
            next += 1
            added += 1
        }
        return added
    }

    /// Adds a piece of text. Returns whether it was new.
    @discardableResult
    public mutating func add(text: String) -> Bool {
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              text.utf8.count <= ClipboardHistory.maxBytes,
              items.count < Shelf.limit,
              !items.contains(where: { $0.kind == .text(text) })
        else { return false }
        items.append(ShelfItem(id: next, kind: .text(text)))
        next += 1
        return true
    }

    public mutating func remove(_ id: Int) {
        items.removeAll { $0.id == id }
    }

    public mutating func clear() {
        items.removeAll()
    }

    /// The files, in the order they came.
    public var files: [String] {
        items.compactMap(\.path)
    }

    /// Forgets files that are gone from the disk.
    public mutating func prune(exists: (String) -> Bool) {
        items.removeAll { item in
            guard let path = item.path else { return false }
            return !exists(path)
        }
    }
}

public enum Countdown {
    /// The timers offered, in minutes.
    public static let presets = [1, 5, 15, 25, 45, 60]

    /// "24:59", or "1:02:03" past the hour; never negative.
    public static func remaining(_ seconds: TimeInterval) -> String {
        let whole = max(0, Int(seconds.rounded(.up)))
        let hours = whole / 3600, minutes = (whole % 3600) / 60, rest = whole % 60
        let two = { (value: Int) in value < 10 ? "0\(value)" : "\(value)" }
        return hours > 0 ? "\(hours):\(two(minutes)):\(two(rest))" : "\(minutes):\(two(rest))"
    }

    public static func label(minutes: Int) -> String {
        minutes == 1 ? "1 minute" : minutes == 60 ? "1 hour" : "\(minutes) minutes"
    }
}

/// What the character says.
public enum Lines {
    public static func greeting(hour: Int) -> String {
        switch hour {
        case ..<5: return "Still up?"
        case ..<12: return "Good morning"
        case ..<17: return "Good afternoon"
        case ..<22: return "Good evening"
        default: return "Up late"
        }
    }

    /// The battery, as a share from 0 to 1, and whether it is charging.
    public struct Battery: Equatable {
        public let level: Double
        public let charging: Bool

        public init(level: Double, charging: Bool) {
            self.level = level
            self.charging = charging
        }
    }

    /// Speaks once when the battery drops to 20% and once at 10%, on battery only.
    public static func battery(before: Battery?, now: Battery) -> String? {
        guard !now.charging else { return nil }
        let was = before.map { $0.charging ? 1 : $0.level } ?? 1
        for mark in [0.1, 0.2] where now.level <= mark && was > mark {
            return "Battery at \(Int((now.level * 100).rounded()))% — plug me in"
        }
        return nil
    }
}

/// A song a player reports.
public struct Track: Equatable {
    public let title: String
    public let artist: String
    public let playing: Bool

    public init(title: String, artist: String, playing: Bool) {
        self.title = title
        self.artist = artist
        self.playing = playing
    }

    /// "Title — Artist", or the title alone.
    public var line: String {
        artist.isEmpty ? title : "\(title) — \(artist)"
    }

    /// From the three lines the player script prints: title, artist, and "playing" or "paused".
    public init?(scriptOutput: String) {
        let lines = scriptOutput.split(separator: "\n", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
        guard lines.count >= 3, !lines[0].isEmpty else { return nil }
        self.init(title: lines[0], artist: lines[1], playing: lines[2] == "playing")
    }
}
