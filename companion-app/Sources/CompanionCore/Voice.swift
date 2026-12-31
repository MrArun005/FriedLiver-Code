import Foundation

// Voice: what the Companion says to FriedLiver when you talk to it, and how it finds the editor window to
// say it to. The words are turned into text on this Mac (Speech, on-device only); the audio is never kept
// or sent anywhere. Only the text goes to the editor, over a local socket only you can open, one JSON object
// per line (the same protocol as extensions/friedliver-agents/src/shared/voice.ts; see docs/VOICE.md).

/// An editor window that listens for voice, as its link file (~/.friedliver/companion/voice-<pid>.json) says.
public struct VoiceLinkInfo: Equatable {
    public let pid: Int
    public let address: String
    public let token: String
    public let focusedAt: Double
    public let workspace: String
    /// The window's named agents (docs/WORKFORCE.md): their names wake the Companion too ("Hey Pilot").
    public let agents: [String]

    public init(pid: Int, address: String, token: String, focusedAt: Double, workspace: String, agents: [String] = []) {
        self.pid = pid
        self.address = address
        self.token = token
        self.focusedAt = focusedAt
        self.workspace = workspace
        self.agents = agents
    }

    /// Only short names: letters, digits, an apostrophe, hyphen or space, 2–30 characters, at most twelve.
    static func agentNames(_ value: Any?) -> [String] {
        guard let list = value as? [Any] else { return [] }
        return Array(list.compactMap { $0 as? String }.filter { $0.range(of: "^[\\p{L}\\p{N}' -]{2,30}$", options: .regularExpression) != nil }.prefix(12))
    }

    /// The window to talk to: of the live ones, the one most recently in front.
    public static func pick(texts: [String], target: String = "", alive: (Int) -> Bool) -> VoiceLinkInfo? {
        var best: VoiceLinkInfo?
        for text in texts.prefix(20) {
            guard let o = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
                  o["version"] as? Int == 1,
                  let pid = o["pid"] as? Int, pid > 0, alive(pid),
                  let address = o["address"] as? String, !address.isEmpty, address.utf8.count < 104,
                  let token = o["token"] as? String, token.range(of: "^[0-9a-f]{32,128}$", options: .regularExpression) != nil
            else { continue }
            let focused = (o["focusedAt"] as? NSNumber)?.doubleValue ?? 0
            let workspace = ClipboardHistory.label(for: o["workspace"] as? String ?? "", max: 40)
            let link = VoiceLinkInfo(pid: pid, address: address, token: token, focusedAt: focused, workspace: workspace, agents: agentNames(o["agents"]))
            if !target.isEmpty {
                guard workspace.caseInsensitiveCompare(target) == .orderedSame else { continue }
                if best != nil { return nil }
            }
            if best == nil || link.focusedAt > best!.focusedAt || (link.focusedAt == best!.focusedAt && link.pid > best!.pid) { best = link }
        }
        return best
    }
}

/// What the editor says back.
public enum VoiceReply: Equatable {
    case ready(workspace: String)
    case started(agent: String, text: String)
    /// `into`: "turn" (into the running request), "queue" (right after it) or "next" (the chat's next turn).
    case sent(text: String, into: String)
    case stopped
    /// Work waits for the person's "go on" (`on`; `running`: a step had begun and still ends), or goes on. Not `on`: `nothing`
    /// ran to be held, or what was held is `over`.
    case held(on: Bool, running: Bool = false, nothing: Bool = false, over: Bool = false)
    /// The voice chat's turn ended and nothing more runs: the session shortcut starts a new request again.
    case done
    /// An answer in words from a named agent ("Hey Scout, how's it going?"), or who just stopped.
    case said(agent: String, text: String)
    case error(String)
    /// Meeting notes: an agent is on them; here they are (Markdown); or why not.
    case notesWorking(id: String, agent: String)
    case notes(id: String, partial: Bool, markdown: String)
    case notesError(id: String, message: String)
}

/// What a line from the editor says beside the reply itself (its shared/voice.ts VoiceOut).
public struct VoiceExtra: Equatable {
    /// Other work voice started goes on after this `stopped` or `error`; on `ready`: some runs.
    public var working = false
    /// On `ready`: this editor knows `hold` and `go`, and whether a "wait" holds its work now.
    public var holds = false
    public var held = false
    /// On `stopped`: what was already done comes next, as `said`.
    public var telling = false
    /// On `ready`: the FriedLiver before this one crashed at work; what was done is said next, by it.
    public var recovered = false
    /// On `held`: the answer to a quiet one.
    public var quiet = false
    /// On `said` and the `done` after it: the answer says that something was not done, or asks: no "Done" of ours for it.
    public var undone = false
    public init() {}
}

public enum VoiceWire {
    public static let maxText = 4000

    /// One line, no control characters, cut to `maxText`.
    public static func clean(_ text: String) -> String {
        let flat = text.unicodeScalars.map { $0.value < 32 || $0.value == 127 || $0.value == 0x2028 || $0.value == 0x2029 ? " " : String($0) }.joined()
        let words = flat.split(whereSeparator: { $0 == " " || $0 == "\u{00a0}" }).joined(separator: " ")
        return String(words.prefix(maxText))
    }

    private static func line(_ object: [String: Any]) -> String {
        var all = object
        all["v"] = 1
        guard let data = try? JSONSerialization.data(withJSONObject: all, options: [.sortedKeys]), let text = String(data: data, encoding: .utf8) else { return "" }
        return text + "\n"
    }

    public static func hello(token: String) -> String { line(["type": "hello", "token": token, "client": "companion-mac"]) }
    /// `to`: the named agent the wake word heard ("Hey Pilot"), when it was not the Companion's own name.
    public static func partial(utterance: String, seq: Int, text: String, to: String? = nil) -> String { line(spoken("partial", utterance, seq, text, to)) }
    /// `front`: the app that was in front when the person spoke, by the name macOS shows for it (its localizedName, as the
    /// editor's own list of running apps on a Mac has it), for the editor's instant commands ("scroll down" there). Only on
    /// the final, as the Windows Companion sends it; left out when the name is not one the editor takes (frontApp).
    public static func ended(utterance: String, seq: Int, text: String, to: String? = nil, front: String? = nil) -> String {
        var o = spoken("final", utterance, seq, text, to)
        if let app = frontApp(front) { o["front"] = app }
        return line(o)
    }
    /// An app's name as the editor takes it for `front` (its shared/voice.ts parser: letters, digits, dot, underscore,
    /// space or hyphen, 1–60 characters), or nil: anything else is left out, as the Windows Companion's voice.js does.
    public static func frontApp(_ name: String?) -> String? {
        guard let name, name.range(of: "^[\\p{L}\\p{N}._ -]{1,60}\\z", options: .regularExpression) != nil else { return nil }
        return name
    }
    private static func spoken(_ type: String, _ utterance: String, _ seq: Int, _ text: String, _ to: String?) -> [String: Any] {
        var o: [String: Any] = ["type": type, "utterance": utterance, "seq": seq, "text": clean(text)]
        if let to, !to.isEmpty { o["to"] = String(clean(to).prefix(30)) }
        return o
    }
    public static func cancel(utterance: String) -> String { line(["type": "cancel", "utterance": utterance]) }
    public static func assistant(_ text: String, front: String? = nil) -> String {
        var o: [String: Any] = ["type": "assistant", "text": clean(text)]
        if let app = frontApp(front) { o["front"] = app }
        return line(o)
    }
    public static func project(action: String, target: String) -> String {
        line(["type": "project", "action": action, "target": target])
    }
    public static func typed(_ text: String) -> String { line(["type": "typed", "text": clean(text)]) }
    /// The session shortcut pressed again while the request runs: stop it, as a spoken "stop" does.
    public static func stop() -> String { line(["type": "stop"]) }
    /// "Wait" and "go on": no new step begins until then. Neither starts, answers or allows anything.
    /// `quiet`: a voice came and it is not known yet what it said; such a hold and its end are told to nobody.
    public static func hold(quiet: Bool = false) -> String { line(quiet ? ["type": "hold", "quiet": true] : ["type": "hold"]) }
    public static func go(quiet: Bool = false) -> String { line(quiet ? ["type": "go", "quiet": true] : ["type": "go"]) }
    /// A call's transcript (text only), for the editor's agent to make notes of.
    public static func notes(id: String, partial: Bool, started: Date, ended: Date, segments: [NotesSegment]) -> String {
        let ms = { (d: Date) in Int((d.timeIntervalSince1970 * 1000).rounded()) }
        return line(["type": "notes", "id": id, "partial": partial, "started": ms(started), "ended": ms(ended),
                     "segments": segments.map { ["who": $0.who.rawValue, "at": $0.at, "text": clean($0.text)] as [String: Any] }])
    }

    /// Notes may be long Markdown; everything else is short.
    public static let maxNotes = 1024 * 1024

    /// A line from the editor, or nil for anything else.
    public static func reply(_ line: String) -> VoiceReply? {
        guard line.utf8.count <= maxNotes,
              let o = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any],
              o["v"] as? Int == 1, let type = o["type"] as? String,
              line.utf8.count <= 16 * 1024 || type == "notes"
        else { return nil }
        let text = { (key: String) in clean(o[key] as? String ?? "") }
        let id = (o["id"] as? String).flatMap { $0.range(of: "^[A-Za-z0-9_-]{1,40}$", options: .regularExpression) != nil ? $0 : nil }
        switch type {
        case "notes-working": return id.map { VoiceReply.notesWorking(id: $0, agent: text("agent")) }
        case "notes-error": return id.map { VoiceReply.notesError(id: $0, message: String(text("message").prefix(300))) }
        case "notes":
            guard let id, let markdown = o["markdown"] as? String else { return nil }
            // The Markdown keeps its lines; other control characters go.
            let kept = markdown.replacingOccurrences(of: "\r\n", with: "\n").unicodeScalars.filter { $0 == "\n" || $0 == "\t" || ($0.value >= 32 && $0.value != 127) }
            return .notes(id: id, partial: o["partial"] as? Bool == true, markdown: String(String.UnicodeScalarView(kept)))
        case "ready": return .ready(workspace: text("workspace"))
        case "started": return .started(agent: text("agent"), text: text("text"))
        case "sent":
            let into = o["into"] as? String ?? ""
            return ["turn", "queue", "next"].contains(into) ? .sent(text: text("text"), into: into) : nil
        case "stopped": return .stopped
        case "held": return .held(on: o["on"] as? Bool == true, running: o["running"] as? Bool == true, nothing: o["nothing"] as? Bool == true, over: o["over"] as? Bool == true)
        case "done": return .done
        case "said": return .said(agent: String(text("agent").prefix(30)), text: String(text("text").prefix(300)))
        case "error": return .error(String(text("message").prefix(300)))
        default: return nil
        }
    }

    public static func extra(_ line: String) -> VoiceExtra {
        var e = VoiceExtra()
        guard line.utf8.count <= 16 * 1024, let o = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] else { return e }
        e.working = o["working"] as? Bool == true
        e.holds = o["holds"] as? Bool == true
        e.held = o["held"] as? Bool == true
        e.telling = o["telling"] as? Bool == true
        e.quiet = o["quiet"] as? Bool == true
        e.recovered = o["recovered"] as? Bool == true
        e.undone = o["undone"] as? Bool == true
        return e
    }

    /// The line the bubble shows for a reply.
    public static func say(_ reply: VoiceReply) -> String {
        switch reply {
        case .ready(let workspace): return workspace.isEmpty ? "Talking to FriedLiver" : "Talking to FriedLiver · \(workspace)"
        case .started(let agent, let text): return "\(agent.isEmpty ? "The agent" : agent) is on it: \(ClipboardHistory.label(for: text, max: 60))"
        case .sent(_, let into): return into == "turn" ? "Added to the running request" : into == "queue" ? "Comes right after this step" : "Sent"
        case .stopped: return "Stopped"
        case .held(let on, let running, let nothing, let over):
            return on ? (running ? "Waiting after this step: say “go on”, or “stop”" : "Waiting: say “go on”, or “stop”") : nothing ? "Nothing is running" : over ? "It ended while waiting" : "Going on"
        case .done: return "Done"
        case .said(_, let text): return text
        case .error(let message): return message.isEmpty ? "FriedLiver could not take that" : message
        case .notesWorking(_, let agent): return "\(agent.isEmpty ? "The agent" : agent) is making the notes…"
        case .notes(_, let partial, _): return partial ? "Notes so far ready" : "Notes ready"
        case .notesError(_, let message): return "No notes: \(message)"
        }
    }

    /// What the Companion says aloud for a reply (Speak Replies), or nil: short, and never the request read back.
    /// Where the words went ("Added to the running request") and that it is ready stay on the panel only.
    public static func spoken(_ reply: VoiceReply) -> String? {
        switch reply {
        case .started(let agent, _): return "\(agent.isEmpty ? "On it" : "\(agent) is on it")."
        case .stopped: return "Stopped."
        case .held(let on, let running, let nothing, let over): return on ? (running ? "Waiting, once this step has ended." : "Waiting.") : nothing ? "Nothing is running." : over ? nil : "Going on."
        case .said(_, let text): return text.isEmpty ? nil : String(clean(text).prefix(300))
        case .error: return say(reply)
        case .notes(_, let partial, _): return partial ? nil : "Notes ready."
        case .notesError: return say(reply)
        case .ready, .sent, .notesWorking, .done: return nil
        }
    }
}

/// A short id for each press of the mic, unique enough within a session.
public struct UtteranceIDs {
    private var next = 0
    private let prefix: String

    public init(prefix: String = String(UInt32.random(in: 0...UInt32.max), radix: 36)) {
        self.prefix = String(prefix.filter { $0.isLetter || $0.isNumber }.prefix(16))
    }

    public mutating func make() -> String {
        next += 1
        return "m\(prefix)-\(String(next, radix: 36))"
    }
}

/// The global hold-to-talk shortcut, as Carbon key code and modifiers (Space, with ⌥ by default).
public struct VoiceShortcut: Equatable {
    public let id: String
    public let title: String
    public let keyCode: UInt32
    public let modifiers: UInt32

    // Carbon's values (HIToolbox): kVK_Space, optionKey, controlKey, shiftKey, cmdKey.
    static let space: UInt32 = 49
    static let option: UInt32 = 0x0800, control: UInt32 = 0x1000, shift: UInt32 = 0x0200

    public static let all = [
        VoiceShortcut(id: "option-space", title: "Hold ⌥Space", keyCode: space, modifiers: option),
        VoiceShortcut(id: "control-option-space", title: "Hold ⌃⌥Space", keyCode: space, modifiers: control | option),
        VoiceShortcut(id: "shift-option-space", title: "Hold ⇧⌥Space", keyCode: space, modifiers: shift | option),
    ]
    public static let standard = all[0]

    /// The saved choice: nil when voice's shortcut is off, the default when nothing (or something unknown) is saved.
    public static func named(_ id: String?) -> VoiceShortcut? {
        guard let id else { return standard }
        if id == "off" { return nil }
        return all.first { $0.id == id } ?? standard
    }
}

/// What the listening bubble shows of a long transcript: its end, from a word boundary.
public enum TranscriptLine {
    public static func tail(_ text: String, max: Int = 160) -> String {
        let flat = VoiceWire.clean(text)
        guard flat.count > max else { return flat }
        let end = String(flat.suffix(max - 1))
        if let space = end.firstIndex(of: " "), end.distance(from: end.startIndex, to: space) < 20 {
            return "…" + String(end[end.index(after: space)...])
        }
        return "…" + end
    }
}

/// CI's check of the recognizer: did it hear what was said, give or take the recognizer's spelling?
public enum VoiceCheck {
    private static func letters(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).filter { $0.isLetter || $0.isNumber }
    }

    /// Whether at least `share` of the expected words show in the transcript ("TextEdit" matches "text edit").
    public static func heard(_ transcript: String, expecting: String, share: Double = 0.75) -> Bool {
        let heard = letters(transcript)
        let words = expecting.split(separator: " ").map { letters(String($0)) }.filter { !$0.isEmpty }
        guard !words.isEmpty, !heard.isEmpty else { return false }
        let found = words.filter { heard.contains($0) }.count
        return Double(found) / Double(words.count) >= share
    }

    /// Whether the app's name came back as one word spelled as it is ("TextEdit", not "text edit" or "text added").
    public static func named(_ transcript: String, app: String) -> Bool {
        transcript.split(whereSeparator: { $0 == " " }).contains { $0.trimmingCharacters(in: .punctuationCharacters) == app }
    }
}

/// A conversation: after the name it keeps listening, with no name and no click, as soon as a request is sent and
/// after each answer is said, until the person is quiet this long or says "that's all". As companion-cross/src/voice.js
/// and the editor's shared/voice.ts endsTalk, which keeps those words from ever being sent as a request.
public enum Talk {
    /// The choices on the menu, in seconds of quiet; 0 is off (the name each time).
    public static let windows = [0, 10, 30, 60, 120]
    /// 30 s unless changed (it was 120), as the Windows Companion: a follow-up waits this long for the first words
    /// (VoiceController.watchSilence), and each answer said aloud opens it again (VoiceController.spoke).
    public static let defaultSeconds = 30

    /// Seconds it keeps listening after the last words. The old Keep Listening switch turned off stays off.
    public static func seconds(saved: Int?, keepListening: Bool) -> Int {
        guard keepListening else { return 0 }
        guard let saved, windows.contains(saved) else { return defaultSeconds }
        return saved
    }

    private static let around: Set<String> = ["um", "umm", "uh", "uhh", "erm", "er", "hmm", "hm", "mm", "mmm", "ah", "eh", "oh", "okay", "ok", "no", "nope", "wait", "please", "now", "hey", "actually", "just", "right", "oops", "thanks", "thank", "you", "cheers", "great", "perfect", "cool", "alright", "good", "so", "for"]
    private static let polite: Set<String> = ["thanks", "thank", "you", "okay", "ok"]
    private static let endings = "^(that'?s|that is|that'?ll be|that will be) (all|it)( for (now|today))?$|^(good ?)?bye( bye)?$|^(stop|quit) listening$|^go to sleep$|^(i'?m|i am|we'?re|we are|all) done$|^nothing (else|more)$"

    /// "That's all", "thanks, bye", "stop listening" said on its own: done talking. "Thanks" alone ends it too.
    public static func ends(_ text: String) -> Bool {
        let flat = text.replacingOccurrences(of: "\u{2019}", with: "'").replacingOccurrences(of: "\u{2018}", with: "'")
            .lowercased().folding(options: .diacriticInsensitive, locale: nil)
        let all = flat.split { !$0.isLetter && !$0.isNumber && $0 != "'" }
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "'")) }.filter { !$0.isEmpty }
        if !all.isEmpty, all.count <= 3, all.allSatisfy(polite.contains) { return all.contains("thanks") || all.contains("thank") }
        var w = all
        while let first = w.first, around.contains(first) { w.removeFirst() }
        while let last = w.last, around.contains(last) { w.removeLast() }
        guard !w.isEmpty, w.count <= 6 else { return false }
        return w.joined(separator: " ").range(of: endings, options: .regularExpression) != nil
    }
}

/// What the recognizer is told to expect (`contextualStrings`): app names, so "open TextEdit" is not heard as
/// "open text edit" or "text added", and the command words people say to FriedLiver. All of it stays on the Mac.
public enum VoiceVocabulary {
    /// Apple suggests keeping contextual strings to about a hundred.
    public static let limit = 100
    public static let commands = ["open", "launch", "switch to", "close", "quit", "type", "write", "reply", "send", "save",
                                  "stop", "cancel", "click", "search", "find", "email", "copy", "paste"]
    /// Apps people name often (instructions get written for Mac and Windows alike).
    public static let commonApps = ["TextEdit", "Finder", "Safari", "Notes", "Mail", "Messages", "Calendar", "Reminders",
                                    "Preview", "Terminal", "System Settings", "Pages", "Numbers", "Keynote", "Music", "Photos",
                                    "Outlook", "Teams", "Word", "Excel", "PowerPoint", "Chrome", "Google Chrome", "Firefox",
                                    "Edge", "Slack", "Zoom", "Spotify", "Notion", "Figma", "VS Code", "Visual Studio Code",
                                    "FriedLiver", "Notepad"]

    /// App names from bundle file names ("TextEdit.app"): no helpers or uninstallers, no duplicates.
    public static func appNames(fromBundles files: [String]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for file in files {
            guard file.lowercased().hasSuffix(".app") else { continue }
            let name = String(file.dropLast(4)).trimmingCharacters(in: .whitespaces)
            let lower = name.lowercased()
            guard name.count >= 2, name.count <= 40, name.contains(where: { $0.isLetter }),
                  !lower.contains("uninstall"), !lower.contains("helper"), !seen.contains(lower) else { continue }
            seen.insert(lower)
            out.append(name)
        }
        return out
    }

    /// The strings for a request: the common apps, the command words, then the installed apps, at most `limit`.
    public static func contextualStrings(installed: [String]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for s in commonApps + commands + installed.sorted() where out.count < limit {
            if seen.insert(s.lowercased()).inserted { out.append(s) }
        }
        return out
    }
}
