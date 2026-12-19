import Foundation

// One session by voice or by typing (Skydive parity; docs/VOICE.md, "One session, by voice or typing"), and Send
// Feedback. Pure: the app (VoiceController, AppDelegate) and the tests agree on what each shortcut does, what is kept
// when switching, and what goes into a feedback issue.

/// The session shortcut (⌃⌥F) and the switch shortcut (⌃⌥T).
public enum VoiceSession {
    public enum Action: Equatable { case start, finish, stop }

    /// The session shortcut: start listening; while it listens, that's all (send it); while the request runs, stop it.
    public static func action(listening: Bool, running: Bool) -> Action {
        if listening { return .finish }
        return running ? .stop : .start
    }

    /// Whether a request runs after this reply: started or sent until stopped, done or an error.
    public static func running(_ running: Bool, after reply: VoiceReply) -> Bool {
        switch reply {
        case .started, .sent: return true
        case .stopped, .done, .error: return false
        default: return running
        }
    }

    static func letters(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).lowercased().filter { $0.isLetter || $0.isNumber }
    }

    /// What of the words heard is not sent yet: the editor took `sent` (its started/sent replies, in order) from the start
    /// of the utterance. When they do not line up, nothing (never the same words twice).
    public static func draft(heard: String, sent: [String]) -> String {
        let text = VoiceWire.clean(heard)
        let want = sent.map(letters).joined()
        guard !want.isEmpty else { return text }
        var got = ""
        var index = text.startIndex
        while index < text.endIndex {
            got += letters(String(text[index]))
            index = text.index(after: index)
            if got.count < want.count { continue }
            guard got.hasPrefix(want) else { return "" }
            let rest = text[index...].drop(while: { $0 == " " || $0 == "," || $0 == ";" || $0 == ":" || $0 == "." || $0 == "!" || $0 == "?" })
            return String(rest).trimmingCharacters(in: .whitespaces)
        }
        return ""
    }

    /// The words of an utterance that began with a typed draft: the draft, then what was heard.
    public static func withDraft(_ draft: String, _ heard: String) -> String {
        let d = VoiceWire.clean(draft), h = VoiceWire.clean(heard)
        return d.isEmpty ? h : h.isEmpty ? d : "\(d) \(h)"
    }
}

/// Send Feedback: a GitHub issue for FriedLiver's repository with the Companion's version, the system, and its last
/// actions by fixed name only ("voice: listening"), never what was said or typed, pictures or audio. The person reads it
/// first; GitHub's own form opens with it, and nothing is sent unless they submit it there.
public enum Feedback {
    public static let repo = "MrArun005/FriedLiver-Code"
    public static let urlMax = 7000
    public static let keep = 15

    public struct Action: Equatable {
        public let at: Date
        public let name: String
        public let ok: Bool
        public init(at: Date, name: String, ok: Bool) {
            self.at = at
            self.name = name
            self.ok = ok
        }
    }

    /// A fixed name: "voice: listening", "notes: started".
    public static func isName(_ name: String) -> Bool {
        name.range(of: "^[a-z]{1,16}: [a-z][a-z ⇄-]{0,30}$", options: .regularExpression) != nil
    }

    /// The last actions, newest last, at most `keep`; anything that is not a fixed name is left out.
    public struct Recent {
        public private(set) var items: [Action] = []
        public init() {}
        public mutating func add(_ name: String, ok: Bool = true, at: Date = Date()) {
            guard Feedback.isName(name) else { return }
            items.append(Action(at: at, name: name, ok: ok))
            if items.count > Feedback.keep { items.removeFirst(items.count - Feedback.keep) }
        }
    }

    static func plain(_ s: String, _ max: Int) -> String {
        let t = VoiceWire.clean(s).replacingOccurrences(of: "`", with: " ")
        return t.count > max ? String(t.prefix(max - 1)) + "…" : t
    }

    /// The issue's title and body, for the person to read before anything opens.
    public static func report(product: String, version: String, os: String, arch: String, actions: [Action]) -> (title: String, body: String) {
        let time = ISO8601DateFormatter()
        time.formatOptions = [.withTime, .withColonSeparatorInTime]
        time.timeZone = TimeZone(identifier: "UTC")
        let recent = actions.filter { isName($0.name) }.sorted { $0.at > $1.at }.prefix(keep)
        let lines = recent.map { "- \(time.string(from: $0.at).prefix(8)) \($0.name)\($0.ok ? "" : " (failed)")" }
        let body = [
            "**What happened, and what you expected:**",
            "",
            "<!-- Write here. -->",
            "",
            "---",
            "- \(plain(product, 40)): \(plain(version, 40))",
            "- System: \(plain(os, 80)) (\(plain(arch, 20)))",
            "",
            "**Last actions** (newest first; names only, never what was said or typed, pictures or audio):",
            "",
        ] + (lines.isEmpty ? ["- none"] : lines)
        return ("Feedback: \(plain(product, 40)) \(plain(version, 40))", body.joined(separator: "\n"))
    }

    /// GitHub's new-issue form with the title and body filled in; older actions are dropped while it is too long.
    public static func issueURL(product: String, version: String, os: String, arch: String, actions: [Action]) -> (url: URL, body: String) {
        var kept = Array(actions.sorted { $0.at > $1.at }.prefix(keep))
        while true {
            let (title, body) = report(product: product, version: version, os: os, arch: arch, actions: kept)
            // Every character but letters, digits and -._~ is percent-encoded: "&", "=", "+" and "#" in the text stay text.
            let safe = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
            let encode = { (s: String) in s.addingPercentEncoding(withAllowedCharacters: safe) ?? "" }
            let url = URL(string: "https://github.com/\(repo)/issues/new?title=\(encode(title))&body=\(encode(body))")!
            if url.absoluteString.count <= urlMax || kept.isEmpty { return (url, body) }
            kept.removeLast()
        }
    }
}
