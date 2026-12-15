import Foundation

/// Characters of your own: pictures or short clips you drop into the Characters folder.
public enum CharacterKind: Equatable {
    case svg
    case image(mime: String)
    case video(mime: String)
}

public enum CharacterLibrary {
    /// Bigger files are not shown: the picture is handed to the window whole.
    public static let maxBytes = 20_000_000

    private static let kinds: [String: CharacterKind] = [
        "svg": .svg,
        "png": .image(mime: "image/png"), "jpg": .image(mime: "image/jpeg"), "jpeg": .image(mime: "image/jpeg"),
        "gif": .image(mime: "image/gif"), "webp": .image(mime: "image/webp"),
        "mp4": .video(mime: "video/mp4"), "m4v": .video(mime: "video/mp4"), "mov": .video(mime: "video/quicktime"), "webm": .video(mime: "video/webm"),
    ]

    public static func kind(ofFile name: String) -> CharacterKind? {
        guard !name.hasPrefix("."), let dot = name.lastIndex(of: ".") else { return nil }
        return kinds[name[name.index(after: dot)...].lowercased()]
    }

    /// "spider-man_2.png" → "Spider Man 2".
    public static func displayName(ofFile name: String) -> String {
        let base = name.lastIndex(of: ".").map { String(name[..<$0]) } ?? name
        let words = base.split(whereSeparator: { $0 == "-" || $0 == "_" || $0 == " " })
        return words.map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: " ")
    }

    /// The files in a folder listing that are characters, by name.
    public static func characters(in files: [String]) -> [String] {
        files.filter { kind(ofFile: $0) != nil }.sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
    }

    /// `thor-run.svg` beside `thor.svg` is Thor's run-in picture: it is not listed as a character of its own.
    public static func isRunPicture(_ file: String, in files: [String]) -> Bool {
        let name = id(ofFile: file)
        guard name.hasSuffix("-run"), kind(ofFile: file) != nil else { return false }
        return files.contains { $0 != file && kind(ofFile: $0) != nil && id(ofFile: $0) == name.dropLast(4) }
    }

    /// "Thor.svg" → "thor": what a character's move is filed under.
    public static func id(ofFile name: String) -> String {
        (name.lastIndex(of: ".").map { String(name[..<$0]) } ?? name).lowercased()
    }

    /// The run-in picture of `file` in the same listing: `<name>-run.<any picture>`. Clips have none.
    public static func runFile(for file: String, in files: [String]) -> String? {
        let run = id(ofFile: file) + "-run"
        return files.first { name in
            guard id(ofFile: name) == run, let kind = kind(ofFile: name) else { return false }
            if case .video = kind { return false }
            return true
        }
    }

    /// A moves file is run, so it is small and named on purpose.
    public static let maxMovesBytes = 1_000_000

    /// The moves files in a folder listing: `moves.js` first (the others build on it), then `moves-*.js` by name.
    public static func moves(in files: [String]) -> [String] {
        files.filter { $0 == "moves.js" || ($0.hasPrefix("moves-") && $0.hasSuffix(".js")) }
            .sorted { ($0 == "moves.js" ? 0 : 1, $0) < ($1 == "moves.js" ? 0 : 1, $1) }
    }
}

/// Which character is showing: one that came with the app, or a file of yours.
public enum CharacterChoice: Equatable {
    case builtIn(String)
    case file(String)

    public init(saved: String?) {
        if let saved, saved.hasPrefix("file:"), CharacterLibrary.kind(ofFile: String(saved.dropFirst(5))) != nil, !saved.contains("/") {
            self = .file(String(saved.dropFirst(5)))
        } else {
            self = .builtIn(Cast.valid(saved))
        }
    }

    /// What the character is called ("Thor" for thor.svg or the built-in thor): the wake word's name by default.
    public var displayName: String {
        switch self {
        case .builtIn(let name), .file(let name): return CharacterLibrary.displayName(ofFile: name)
        }
    }

    public var saved: String {
        switch self {
        case .builtIn(let name): return name
        case .file(let name): return "file:\(name)"
        }
    }
}

/// The characters folder the editor's Companion already uses, read from FriedLiver's own settings file
/// (`friedliver.companion.folder`), so the characters you set up there show here without setting them up again.
public enum FriedLiverSettings {
    public static let relativePath = "Library/Application Support/FriedLiver/User/settings.json"

    /// The folder named in the settings text, with `~` put back as `home`. The file allows comments, so the
    /// one value is picked out rather than the whole file parsed.
    public static func companionFolder(inSettings text: String, home: String) -> String? {
        guard let key = text.range(of: "\"friedliver.companion.folder\"") else { return nil }
        let rest = text[key.upperBound...]
        guard let colon = rest.firstIndex(of: ":") else { return nil }
        let afterColon = rest[rest.index(after: colon)...].drop(while: { $0 == " " || $0 == "\t" || $0 == "\n" || $0 == "\r" })
        guard afterColon.first == "\"" else { return nil }
        var value = ""
        var escaped = false
        for ch in afterColon.dropFirst() {
            if escaped { value.append(ch); escaped = false; continue }
            if ch == "\\" { escaped = true; continue }
            if ch == "\"" { return expand(value, home: home) }
            value.append(ch)
        }
        return nil
    }

    static func expand(_ path: String, home: String) -> String? {
        let p = path.trimmingCharacters(in: .whitespaces)
        if p.isEmpty { return nil }
        if p == "~" { return home }
        if p.hasPrefix("~/") { return home + String(p.dropFirst(1)) }
        return p.hasPrefix("/") ? p : nil
    }
}
