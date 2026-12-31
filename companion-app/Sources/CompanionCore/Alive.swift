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

/// A character's power goes with its name: Thor's lightning, Spider-Man's web, sparks for one without.
public enum Powers {
    private static let names: [(power: String, words: [String])] = [
        ("lightning", ["thor", "thunder", "storm", "zeus", "shazam", "flash"]),
        ("web", ["spider", "spidey", "venom", "web", "miles", "gwen"]),
        ("smash", ["hulk", "smash", "thing", "groot", "kong", "juggernaut"]),
        ("beam", ["iron", "bolt", "robot", "vision", "ultron", "machine", "cyclops", "laser", "super"]),
        ("shield", ["captain", "shield", "skip", "panther", "wonder"]),
    ]

    /// The power of a character, from its file name without the ending ("iron-man_2" → beam).
    public static func kind(for id: String) -> String {
        let name = id.lowercased()
        for entry in names where entry.words.contains(where: { name.contains($0) }) { return entry.power }
        // "cap" alone is the Captain; inside another word ("escape") it is not.
        let parts = name.split(whereSeparator: { !$0.isLetter }).map(String.init)
        return parts.contains("cap") ? "shield" : "sparkle"
    }
}

public enum Stroll {
    /// Where a stroll goes next along the floor: somewhere else, not a shuffle on the spot. `rand` gives 0..<1.
    public static func target(from x: Double, max: Double, rand: () -> Double) -> Double {
        guard max > 0 else { return 0 }
        for _ in 0..<6 {
            let to = (rand() * max).rounded()
            if abs(to - x) >= Swift.min(120, max / 3) { return to }
        }
        return x > max / 2 ? 0 : max
    }
}

/// One of the editor's chats, as its feed tells it.
public struct AgentChat: Equatable {
    public let id: String
    public let title: String
    public let agent: String
    /// "working", "needs-you", "done" or "error".
    public let status: String
    public let ask: String
    /// Finer than status (the editor's taskState): queued, working, paused, waiting, done, failed or stopped. From an
    /// editor that does not write it, or one it does not know, it is said by the status.
    public let state: String
    /// A working task voice started like a person: what it is doing on screen, one short line ("Looking it up in
    /// docs.python.org…", "Back to Set the column width"), from the editor's feed (companionFeed.ts `doing`); else empty.
    /// The orb's chip shows it instead of "Working on it" while it is the only task working (Orb.view).
    public let doing: String
    /// Done, and its answer says that something was not done, or asks (the editor's `undone`).
    public let undone: Bool

    public static let states: Set<String> = ["queued", "working", "paused", "waiting", "done", "failed", "stopped"]

    public init(id: String, title: String, agent: String, status: String, ask: String = "", state: String? = nil, doing: String = "", undone: Bool = false) {
        self.id = id
        self.title = title
        self.agent = agent
        self.status = status
        self.ask = ask
        self.doing = doing
        self.undone = undone
        if let state, AgentChat.states.contains(state) {
            self.state = state
        } else {
            self.state = ["working": "working", "needs-you": "waiting", "done": "done", "error": "failed"][status] ?? "done"
        }
    }

    /// A line for a menu.
    public var mark: String {
        switch state {
        case "queued": return "… Queued"
        case "paused": return "Ⅱ Paused"
        case "stopped": return "■ Stopped"
        default: break
        }
        switch status {
        case "needs-you": return "● Needs you"
        case "working": return "◌ Working"
        case "done": return undone ? "· Answered" : "✓ Done"
        default: return "! Problem"
        }
    }
}

/// What FriedLiver's feed files say (one to each editor window), and what in them is news. The Companion is
/// told; nothing it does goes back, and it approves nothing.
public enum AgentFeed {
    public struct News: Equatable {
        public let kind: String
        public let text: String
    }

    private static let statuses: Set<String> = ["working", "needs-you", "done", "error"]

    private static func flat(_ value: Any?, max: Int) -> String {
        let text = (value as? String ?? "").unicodeScalars.map { $0.value < 32 || $0.value == 127 ? " " : String($0) }.joined()
        return ClipboardHistory.label(for: text, max: max)
    }

    /// The chats of every live editor window. `alive` says whether a process still runs.
    public static func read(texts: [String], alive: (Int) -> Bool) -> [AgentChat] {
        var chats: [AgentChat] = []
        for text in texts {
            guard let feed = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
                  feed["version"] as? Int == 1,
                  let pid = feed["pid"] as? Int, alive(pid),
                  let list = feed["chats"] as? [Any]
            else { continue }
            for case let chat as [String: Any] in list.prefix(30) {
                guard let id = chat["id"] as? String, let status = chat["status"] as? String, statuses.contains(status) else { continue }
                let title = flat(chat["title"], max: 60), agent = flat(chat["agent"], max: 30)
                chats.append(AgentChat(id: "\(pid):\(id)", title: title.isEmpty ? "A chat" : title, agent: agent.isEmpty ? "An agent" : agent, status: status, ask: flat(chat["ask"], max: 90), state: chat["state"] as? String,
                                       doing: flat(chat["doing"], max: 90), undone: chat["undone"] as? Bool == true))
            }
        }
        return chats
    }

    /// What to say when the chats changed: one that now waits for you, has finished, or hit a problem.
    public static func news(before: [AgentChat], after: [AgentChat]) -> [News] {
        let was = Dictionary(before.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var news: [News] = []
        for chat in after {
            let old = was[chat.id]
            if let old, old.status == chat.status, old.ask == chat.ask { continue }
            // Stopped by the person: they know; finishing is not news.
            if chat.state == "stopped" { continue }
            switch chat.status {
            case "needs-you": news.append(News(kind: "needs-you", text: "\(chat.agent) needs you: \(chat.ask.isEmpty ? chat.title : chat.ask)"))
            case "done" where old != nil && old?.status != "done": news.append(chat.undone ? News(kind: "answered", text: "\(chat.agent) answered: \(chat.title)") : News(kind: "done", text: "\(chat.agent) finished: \(chat.title)"))
            case "error" where old != nil: news.append(News(kind: "error", text: "\(chat.agent) hit a problem: \(chat.title)"))
            default: break
            }
        }
        return news
    }
}
