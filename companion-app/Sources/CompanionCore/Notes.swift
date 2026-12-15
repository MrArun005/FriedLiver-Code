import Foundation

// Meeting notes: "Take notes" listens to both sides of a call on this Mac — the microphone ("You") and what the
// Mac plays ("Others", through ScreenCaptureKit's system audio) — turns each into text here, and when you stop,
// sends the text to FriedLiver, whose agent makes the notes; they are saved as Markdown with the transcript
// folded under them. The audio is never written anywhere and never leaves the Mac: only text does.
// Everything here needs no window or microphone, so it is tested on its own. See docs/VOICE.md, "Meeting notes".

/// Who said it, by where it was heard.
public enum NotesSpeaker: String, Codable, Equatable {
    case you, others
    public var label: String { self == .you ? "You" : "Others" }
}

/// A finished piece of what was said: who, when (milliseconds from the start), and the words.
public struct NotesSegment: Codable, Equatable {
    public let who: NotesSpeaker
    public let at: Int
    public let text: String

    public init(who: NotesSpeaker, at: Int, text: String) {
        self.who = who
        self.at = at
        self.text = text
    }
}

/// The call so far, as text, each piece labelled by the side it was heard on.
public struct NotesTranscript {
    public let started: Date
    public private(set) var segments: [NotesSegment] = []
    /// Words still being heard on each side.
    public private(set) var live: [NotesSpeaker: String] = [:]
    /// How far apart a piece and its echo may be.
    public static let echoMillis = 6000

    public init(started: Date) {
        self.started = started
    }

    /// A finished piece from one side. Empty and repeated pieces are not kept. Without headphones the microphone
    /// hears the speakers too: words on "you" that match what "others" said moments before or after are that
    /// echo, and only the "others" piece is kept. True when it was kept.
    @discardableResult
    public mutating func add(_ who: NotesSpeaker, _ text: String, at: Date) -> Bool {
        let words = VoiceWire.clean(text)
        live[who] = ""
        guard !words.isEmpty else { return false }
        let when = max(0, Int((at.timeIntervalSince(started) * 1000).rounded()))
        if let last = segments.last(where: { $0.who == who }), last.text == words, when - last.at < 3000 { return false }
        let near = { (g: NotesSegment) in abs(g.at - when) <= NotesTranscript.echoMillis && NotesTranscript.similar(g.text, words) }
        if who == .you, segments.contains(where: { $0.who == .others && near($0) }) { return false }
        if who == .others { segments.removeAll { $0.who == .you && near($0) } }
        segments.append(NotesSegment(who: who, at: when, text: words))
        if segments.count > 20000 { segments.removeFirst() }
        return true
    }

    public mutating func hear(_ who: NotesSpeaker, _ text: String) {
        live[who] = VoiceWire.clean(text)
    }

    public var ordered: [NotesSegment] { segments.enumerated().sorted { ($0.element.at, $0.offset) < ($1.element.at, $1.offset) }.map(\.element) }
    public var isEmpty: Bool { segments.isEmpty }

    static func wordSet(_ text: String) -> Set<String> {
        Set(text.lowercased().folding(options: .diacriticInsensitive, locale: nil).split { !$0.isLetter && !$0.isNumber && $0 != "'" }.map(String.init))
    }

    /// Mostly the same words (an echo is heard a little differently).
    public static func similar(_ a: String, _ b: String) -> Bool {
        let x = wordSet(a), y = wordSet(b)
        guard !x.isEmpty, !y.isEmpty else { return false }
        return Double(x.intersection(y).count) / Double(max(x.count, y.count)) >= 0.6
    }
}

/// When a recognition request is ended and a new one started. Apple's recognizer takes about a minute of audio
/// per request; a call is longer, so each side rolls to a new request — at a pause once it has run a while, and
/// before the limit whatever is being said. The audio goes on into the new request without a gap.
public struct RollingPolicy {
    /// Never longer than this.
    public var hardLimit: TimeInterval = 50
    /// From here on, a pause is a good place to roll.
    public var softLimit: TimeInterval = 25
    /// This quiet counts as a pause.
    public var pause: TimeInterval = 0.8

    public init() {}

    public func shouldRoll(age: TimeInterval, quietFor: TimeInterval, hasWords: Bool) -> Bool {
        age >= hardLimit || (age >= softLimit && hasWords && quietFor >= pause)
    }
}

/// "Take notes", "stop taking notes", "notes so far": the Companion's own, said on their own; never sent as a request.
public enum NotesCommand: Equatable {
    case start, stop, soFar

    private static let around: Set<String> = ["um", "uh", "okay", "ok", "please", "now", "hey", "just", "right"]

    public init?(_ text: String) {
        var w = text.lowercased().folding(options: .diacriticInsensitive, locale: nil).split { !$0.isLetter && !$0.isNumber && $0 != "'" }.map(String.init)
        while let first = w.first, NotesCommand.around.contains(first) { w.removeFirst() }
        while let last = w.last, NotesCommand.around.contains(last) { w.removeLast() }
        let said = w.joined(separator: " ")
        func match(_ pattern: String) -> Bool { said.range(of: pattern, options: .regularExpression) != nil }
        if match("^(start )?(taking|take|make) (meeting |the |some )?notes( of (this|the) (call|meeting))?$") { self = .start }
        else if match("^(stop|end|finish) (taking |making )?(the )?(meeting )?notes$") { self = .stop }
        else if match("^(show |make |give me )?(the )?notes so far$") { self = .soFar }
        else { return nil }
    }
}

extension NotesCommand {
    /// The command said as the last clause of words still being heard ("…by Friday. Stop taking notes"), or nil.
    public static func lastClause(of text: String) -> NotesCommand? {
        let clauses = text.split(whereSeparator: { ".!?;".contains($0) }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        return clauses.last.flatMap { NotesCommand($0) }
    }
}

/// The one-time sheet before the first notes.
public enum NotesConsent {
    public static let version = 1
    public static let title = "Before you take notes of a call"
    public static let text = "Others in the call can't see FriedLiver is listening. Many places require you to tell them. Tell them before you start."
    public static let ok = "I'll tell them"
    public static let cancel = "Cancel"
    /// Why macOS will ask about Screen Recording, in plain words.
    public static let screenRecording = "To hear the others in the call, Companion listens to the sound your Mac plays. macOS calls this \"Screen & System Audio Recording\": Companion asks for it only to hear that sound. It doesn't look at or keep your screen, and the sound is turned into text on this Mac and never kept."

    public static func needed(agreed: Int) -> Bool { agreed != version }

    /// Nothing starts before this says yes. `ask` shows the sheet; `agree` keeps the answer.
    public static func gate(agreed: Int, ask: () -> Bool, agree: (Int) -> Void) -> Bool {
        guard needed(agreed: agreed) else { return true }
        guard ask() else { return false }
        agree(version)
        return true
    }
}

public enum NotesClock {
    /// "12:34", or "1:02:05".
    public static func text(_ seconds: TimeInterval) -> String {
        let s = max(0, Int(seconds))
        let two = { (n: Int) in String(format: "%02d", n) }
        return s >= 3600 ? "\(s / 3600):\(two(s % 3600 / 60)):\(two(s % 60))" : "\(two(s / 60)):\(two(s % 60))"
    }

    public static func indicator(_ seconds: TimeInterval) -> String { "Taking notes · \(text(seconds))" }
}

/// The notes file: its name, its words, and where it goes.
public enum NotesFile {
    /// "2026-12-15 14.05" — a colon shows as a slash in Finder and is not allowed on Windows.
    public static func stamp(_ date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        return String(format: "%04d-%02d-%02d %02d.%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0)
    }

    /// `Meeting notes – 2026-12-15 14.05.md`
    public static func name(_ date: Date, calendar: Calendar = .current) -> String { "Meeting notes – \(stamp(date, calendar: calendar)).md" }

    /// That name, or "… (2).md" and on when it is taken.
    public static func freeName(_ name: String, exists: (String) -> Bool) -> String {
        guard exists(name) else { return name }
        let base = name.hasSuffix(".md") ? String(name.dropLast(3)) : name
        for i in 2..<1000 where !exists("\(base) (\(i)).md") { return "\(base) (\(i)).md" }
        return "\(base) \(Int(Date().timeIntervalSince1970)).md"
    }

    /// ~/Documents/FriedLiver Notes
    public static func defaultFolder(home: URL = FileManager.default.homeDirectoryForCurrentUser) -> URL {
        home.appendingPathComponent("Documents/FriedLiver Notes", isDirectory: true)
    }

    public static func lines(_ segments: [NotesSegment]) -> [String] {
        segments.enumerated().sorted { ($0.element.at, $0.offset) < ($1.element.at, $1.offset) }.map {
            "[\(NotesClock.text(Double($0.element.at) / 1000))] \($0.element.who.label): \($0.element.text)"
        }
    }

    /// The agent's notes (or, while they are not made, why not), then the transcript folded away under them.
    public static func markdown(notes: String?, segments: [NotesSegment], started: Date, ended: Date, waiting: String? = nil) -> String {
        let safe = { (t: String) in t.replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;") }
        let body = notes.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) } ?? "_\(waiting ?? "The notes are not made yet.")_"
        let all = lines(segments)
        var out = ["# Meeting notes – \(stamp(started))", "", "_\(NotesClock.text(ended.timeIntervalSince(started))) long · made on this computer by FriedLiver; the audio was not kept._", "", body, "",
                   "<details>", "<summary>Transcript (\(all.count) \(all.count == 1 ? "piece" : "pieces"))</summary>", ""]
        out += all.isEmpty ? ["_Nothing was heard._"] : all.map { "\(safe($0))  " }
        out += ["", "</details>", ""]
        return out.joined(separator: "\n")
    }

    /// Audio file kinds: CI checks none appear while notes are taken.
    public static func isAudio(_ name: String) -> Bool {
        ["wav", "wave", "aif", "aiff", "aifc", "caf", "m4a", "mp3", "flac", "ogg", "opus", "pcm", "raw", "wma", "webm"].contains((name as NSString).pathExtension.lowercased())
    }
}

/// A call whose notes are not made yet (FriedLiver was not open): its text, kept until the editor answers.
public struct PendingCall: Codable, Equatable {
    public let id: String
    public let started: Date
    public let ended: Date
    public let segments: [NotesSegment]
    public let path: String

    public init(id: String, started: Date, ended: Date, segments: [NotesSegment], path: String) {
        self.id = id
        self.started = started
        self.ended = ended
        self.segments = segments
        self.path = path
    }

    /// An id that fits the editor's protocol.
    public static func makeID(_ date: Date = Date()) -> String {
        "m" + String(Int(date.timeIntervalSince1970 * 1000), radix: 36) + String(UInt16.random(in: 0...UInt16.max), radix: 36)
    }
}

/// The calls waiting for their notes, one small JSON file each (text only: there is no audio to keep).
public struct PendingNotes {
    public let folder: URL

    public init(folder: URL) {
        self.folder = folder
    }

    private func file(_ id: String) -> URL { folder.appendingPathComponent(id.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" } + ".json") }

    public func save(_ call: PendingCall) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let data = try JSONEncoder().encode(call)
        try data.write(to: file(call.id), options: .atomic)
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file(call.id).path)
    }

    public func all() -> [PendingCall] {
        let files = ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "json" }.prefix(50)
        return files.compactMap { (try? Data(contentsOf: $0)).flatMap { try? JSONDecoder().decode(PendingCall.self, from: $0) } }.sorted { $0.started < $1.started }
    }

    public func done(_ id: String) { try? FileManager.default.removeItem(at: file(id)) }
}
