import Foundation

public enum ShortcutList {
    /// The names `shortcuts list` prints, one a line, in its order, each once.
    public static func parse(_ output: String) -> [String] {
        var seen = Set<String>()
        var names: [String] = []
        for line in output.split(whereSeparator: \.isNewline) {
            let name = line.trimmingCharacters(in: .whitespaces)
            if !name.isEmpty, seen.insert(name).inserted { names.append(name) }
        }
        return names
    }
}

public struct RecentApp: Equatable {
    public let name: String
    public let bundleID: String
    public let path: String

    public init(name: String, bundleID: String, path: String) {
        self.name = name
        self.bundleID = bundleID
        self.path = path
    }
}

/// The apps you switched to lately, newest first, each once.
public struct RecentApps {
    public private(set) var items: [RecentApp] = []
    public let limit: Int
    /// Never listed: the Companion itself.
    public let ignoring: String

    public init(limit: Int = 8, ignoring: String = "") {
        self.limit = max(1, limit)
        self.ignoring = ignoring
    }

    public mutating func note(_ app: RecentApp) {
        guard !app.bundleID.isEmpty, app.bundleID != ignoring else { return }
        items.removeAll { $0.bundleID == app.bundleID }
        items.insert(app, at: 0)
        if items.count > limit { items.removeLast(items.count - limit) }
    }
}

public enum Cast {
    /// The characters in Resources/characters, each `<name>.svg`.
    public static let names = ["bolt", "jas", "thunder", "smash", "skip", "fox", "owl", "panda"]
    public static let fallback = "bolt"

    public static func valid(_ name: String?) -> String {
        guard let name, names.contains(name) else { return fallback }
        return name
    }
}
