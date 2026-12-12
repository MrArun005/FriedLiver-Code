import Foundation

/// An app the character is connected to: it can bring one of its windows forward and put a prompt into it
/// for you — paste what you typed and, if you want, press the key that sends it.
public struct Connection: Codable, Equatable {
    /// What is pressed after the prompt is pasted.
    public enum Submit: String, Codable, CaseIterable {
        case returnKey = "return"
        case commandReturn = "cmd+return"
        /// Nothing: the prompt is left in the box for you to look over and send yourself.
        case none

        public var label: String {
            switch self {
            case .returnKey: return "Return"
            case .commandReturn: return "⌘Return"
            case .none: return "Nothing (I send it myself)"
            }
        }

        public var keys: KeyCombo? {
            switch self {
            case .returnKey: return KeyCombo.parse("return")
            case .commandReturn: return KeyCombo.parse("cmd+return")
            case .none: return nil
            }
        }
    }

    public var name: String
    public var bundleID: String
    /// A shortcut that puts the cursor in the app's prompt box first ("cmd+l"), for an app that needs one. Empty for none.
    public var focusKeys: String
    public var submit: Submit

    public init(name: String, bundleID: String, focusKeys: String = "", submit: Submit = .returnKey) {
        self.name = name
        self.bundleID = bundleID
        self.focusKeys = focusKeys
        self.submit = submit
    }
}

/// The connections you have made, in the order you made them; saved as JSON.
public struct Connections: Equatable {
    public static let limit = 12
    public private(set) var all: [Connection] = []

    public init(saved: Data? = nil) {
        if let saved, let list = try? JSONDecoder().decode([Connection].self, from: saved) {
            for connection in list { add(connection) }
        }
    }

    public var saved: Data {
        (try? JSONEncoder().encode(all)) ?? Data("[]".utf8)
    }

    /// Adds a connection; an app already connected is not added twice. Returns whether it was added.
    @discardableResult
    public mutating func add(_ connection: Connection) -> Bool {
        guard !connection.bundleID.isEmpty, all.count < Connections.limit, !all.contains(where: { $0.bundleID == connection.bundleID }) else { return false }
        all.append(connection)
        return true
    }

    public mutating func remove(bundleID: String) {
        all.removeAll { $0.bundleID == bundleID }
    }

    public mutating func update(bundleID: String, _ change: (inout Connection) -> Void) {
        guard let index = all.firstIndex(where: { $0.bundleID == bundleID }) else { return }
        change(&all[index])
    }

    public func connection(bundleID: String) -> Connection? {
        all.first { $0.bundleID == bundleID }
    }
}

/// A key with its modifiers, as the keyboard sends it: "cmd+shift+l", "return", "ctrl+1".
public struct KeyCombo: Equatable {
    public let keyCode: UInt16
    public let command: Bool
    public let shift: Bool
    public let option: Bool
    public let control: Bool

    /// The virtual key codes of a US keyboard for the keys a shortcut is made of.
    private static let codes: [String: UInt16] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15,
        "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29,
        "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44,
        "n": 45, "m": 46, ".": 47, "`": 50,
        "return": 36, "enter": 36, "tab": 48, "space": 49, "escape": 53, "esc": 53,
    ]

    /// Reads a shortcut as you would write it; nil when it names no key, or one it does not know.
    public static func parse(_ text: String) -> KeyCombo? {
        var command = false, shift = false, option = false, control = false
        var code: UInt16?
        let parts = text.lowercased().split(whereSeparator: { $0 == "+" || $0 == " " }).map(String.init)
        guard !parts.isEmpty else { return nil }
        for part in parts {
            switch part {
            case "cmd", "command", "⌘": command = true
            case "shift", "⇧": shift = true
            case "opt", "option", "alt", "⌥": option = true
            case "ctrl", "control", "⌃": control = true
            default:
                guard code == nil, let found = codes[part] else { return nil } // two keys, or one it does not know
                code = found
            }
        }
        guard let code else { return nil }
        return KeyCombo(keyCode: code, command: command, shift: shift, option: option, control: control)
    }

    /// The paste shortcut, the same in every Mac app.
    public static let paste = KeyCombo(keyCode: 9, command: true, shift: false, option: false, control: false)
}

/// One open window of a connected app, as the character lists it.
public struct ReachWindow: Equatable {
    public let bundleID: String
    /// Its place among the app's windows, front first.
    public let index: Int
    public let title: String

    public init(bundleID: String, index: Int, title: String) {
        self.bundleID = bundleID
        self.index = index
        self.title = title
    }
}

public enum Reach {
    /// Names for a menu: each window by its title, cut short; untitled ones numbered; the same title twice told apart.
    public static func labels(for windows: [ReachWindow], max: Int = 46) -> [String] {
        var seen: [String: Int] = [:]
        return windows.map { window in
            let title = ClipboardHistory.label(for: window.title, max: max)
            let base = title.isEmpty ? "Window \(window.index + 1)" : title
            seen[base, default: 0] += 1
            return seen[base] == 1 ? base : "\(base) (\(seen[base] ?? 2))"
        }
    }

    /// A prompt as it is sent: its edges trimmed; nil when there is nothing to send, or it is too long to be a prompt.
    public static func prompt(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty || trimmed.utf8.count > 50_000 ? nil : trimmed
    }
}
