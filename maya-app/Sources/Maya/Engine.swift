import AppKit
import SwiftUI

// Her engine: the Node script beside this app, spoken to in JSON lines over its own input and output
// (extensions/friedliver-agents/src/standalone/wire.ts).

struct Card: Codable, Identifiable, Equatable {
    struct Option: Codable, Equatable {
        var value: String
        var title: String
        var description: String?
    }
    struct Field: Codable, Equatable {
        var key: String
        var title: String
        var description: String?
        var type: String
        var options: [Option]?
        var required: Bool?
    }
    var id: String
    var kind: String
    var title: String
    var detail: String
    var hold: Bool
    var money: Bool
    var fields: [Field]?
}

struct Step: Codable, Identifiable, Equatable {
    var id: String
    var title: String
    var state: String
}

struct Settings: Codable, Equatable {
    struct Own: Codable, Equatable {
        var url: String
        var model: String
    }
    var agent = "claude"
    /// The model of the person's choice, for `own`. Its key is in the keychain, never here.
    var own: Own?
    var asks = "steps"
    var works = "front"
    var small = true
}

/// A job that waits for the one at work.
struct Later: Decodable, Identifiable, Equatable {
    var id: String
    var text: String
}

private struct Line: Decodable {
    struct Said: Decodable {
        var type: String
        var text: String?
        var message: String?
        var aside: Bool?
    }
    struct Found: Decodable {
        var name: String
        var url: String
        var models: [String]
    }
    enum Key: String, CodingKey { case type, busy, cards, steps, answer, settings, message, found, places, url, trouble, asked, next }
    var type: String
    var busy: Bool?
    var cards: [Card]?
    var steps: [Step]?
    var answer: String?
    var settings: Settings?
    var found: [String]?
    var places: [Found]?
    var url: String?
    var trouble: String?
    var said: Said?
    var asked: String?
    var next: [Later]?
    var failure: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        type = try c.decode(String.self, forKey: .type)
        busy = try c.decodeIfPresent(Bool.self, forKey: .busy)
        cards = try c.decodeIfPresent([Card].self, forKey: .cards)
        steps = try c.decodeIfPresent([Step].self, forKey: .steps)
        answer = try c.decodeIfPresent(String.self, forKey: .answer)
        settings = try c.decodeIfPresent(Settings.self, forKey: .settings)
        found = try c.decodeIfPresent([String].self, forKey: .found)
        places = try c.decodeIfPresent([Found].self, forKey: .places)
        url = try c.decodeIfPresent(String.self, forKey: .url)
        trouble = try c.decodeIfPresent(String.self, forKey: .trouble)
        asked = try c.decodeIfPresent(String.self, forKey: .asked)
        next = try c.decodeIfPresent([Later].self, forKey: .next)
        if type == "failed" {
            failure = try c.decodeIfPresent(String.self, forKey: .message)
        } else {
            said = try c.decodeIfPresent(Said.self, forKey: .message)
        }
    }
}

@MainActor
final class Maya: ObservableObject {
    enum Page { case talk, settings, models, welcome }
    struct Offer: Equatable {
        var name = ""
        var url: String
        var models: [String] = []
        var trouble: String?
    }

    @Published var page = Page.talk
    @Published var ready = false
    @Published var busy = false
    @Published var request = ""
    @Published var cards: [Card] = []
    @Published var steps: [Step] = []
    @Published var answer = ""
    /// What waits for the job at work, and what she said beside it (an answer, the list).
    @Published var next: [Later] = []
    @Published var note = ""
    @Published var trouble = ""
    /// Asked while macOS does not let her use apps yet: done once it does.
    @Published var held = ""
    @Published var settings = Settings()
    /// The agents this Mac has.
    @Published var found: [String] = []
    /// Models that run on this Mac now, and those of the address asked last.
    @Published var here: [Offer] = []
    @Published var online: Offer?
    private var process: Process?
    private var input: FileHandle?
    private var buffer = Data()
    private var starts = 0
    private var quitting = false
    /// A job ended: done, stopped or failed.
    var over: () -> Void = {}
    /// A job began: also one from the list.
    var began: () -> Void = {}
    /// What she says aloud, when she is talked with.
    var aloud: (String) -> Void = { _ in }

    var step: Step? { steps.last { $0.state == "running" } ?? steps.last }

    func start() {
        guard let inside = Bundle.main.resourceURL else { return }
        let engine = inside.appendingPathComponent("engine")
        let script = engine.appendingPathComponent("dist/maya.js")
        let node = engine.appendingPathComponent("node")
        guard FileManager.default.isExecutableFile(atPath: node.path), FileManager.default.fileExists(atPath: script.path),
              let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        else {
            trouble = "This copy of Maya is not complete. Install it again."
            return
        }
        let p = Process()
        p.executableURL = node
        p.arguments = [script.path, "--root", engine.path, "--data", support.appendingPathComponent("Maya").path]
        let into = Pipe(), out = Pipe()
        p.standardInput = into
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil }
            Task { @MainActor in self?.take(d) }
        }
        p.terminationHandler = { [weak self] _ in Task { @MainActor in self?.ended() } }
        buffer = Data()
        do { try p.run() } catch {
            trouble = "Maya could not start: \(error.localizedDescription)"
            return
        }
        process = p
        input = into.fileHandleForWriting
        starts += 1
    }

    func quit() {
        quitting = true
        try? input?.close()
    }

    private func ended() {
        process = nil
        input = nil
        ready = false
        busy = false
        cards = []
        guard !quitting else { return }
        if starts < 4 {
            start()
            trouble = request.isEmpty ? "" : "Maya stopped and started again. Look at what was done before you ask again."
        } else if trouble.isEmpty {
            trouble = "Maya keeps stopping. Quit her and open her again."
        }
    }

    private func take(_ d: Data) {
        buffer.append(d)
        while let at = buffer.firstIndex(of: 10) {
            let line = buffer.subdata(in: buffer.startIndex..<at)
            buffer.removeSubrange(buffer.startIndex...at)
            if let l = try? JSONDecoder().decode(Line.self, from: line) { heard(l) }
        }
    }

    private func heard(_ l: Line) {
        if let s = l.settings { settings = s }
        if let f = l.found { found = f }
        switch l.type {
        case "ready":
            // Its key before anything is asked of it.
            if let own = settings.own { giveKey(own.url) }
            ready = true
            lookForModels()
        case "models":
            let places = (l.places ?? []).map { Offer(name: $0.name, url: $0.url, models: $0.models) }
            if let url = l.url { online = Offer(url: url, models: places.first?.models ?? [], trouble: l.trouble) } else { here = places }
        case "failed":
            trouble = l.failure ?? "Maya could not start."
        case "view":
            let waited = cards.map(\.id)
            cards = l.cards ?? []
            steps = l.steps ?? []
            answer = l.answer ?? ""
            busy = l.busy ?? false
            next = l.next ?? []
            if let a = l.asked, !a.isEmpty { request = a }
            if let card = cards.first(where: { !waited.contains($0.id) }) {
                aloud(card.kind == "question" ? card.title : "I need your OK. \(card.title)")
            }
        case "said":
            told(l.said)
        default:
            break
        }
    }

    private func told(_ said: Line.Said?) {
        guard let said else { return }
        switch said.type {
        case "started", "sent":
            if !busy { began() }
            busy = true
        case "said":
            // An instant thing ("Volume down.") has no chat of its own to show.
            guard let t = said.text else { return }
            if said.aside == true { note = t } else if answer.isEmpty { answer = t }
            aloud(t)
        case "error":
            trouble = said.message ?? "That did not work."
            busy = false
            over()
        case "done", "stopped":
            busy = false
            over()
        default:
            break
        }
    }

    private func tell(_ o: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: o) else { return }
        try? input?.write(contentsOf: d + Data([10]))
    }

    func ask(_ words: String, front: String?, how: String) {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, ready else { return }
        trouble = ""
        note = ""
        if !busy {
            request = text
            answer = ""
            steps = []
        }
        var o: [String: Any] = ["type": "ask", "text": text, "how": how]
        if let front { o["front"] = front }
        tell(o)
    }

    /// A moment for the log: the first word heard, she begins to speak.
    func mark(_ what: String) { if ready { tell(["type": "mark", "what": what]) } }

    /// Her window opened: what can be made ready before the words, is.
    func near() { if ready { tell(["type": "near"]) } }

    func stop() { tell(["type": "stop"]) }

    func drop(_ job: Later) { tell(["type": "drop", "id": job.id]) }

    func fresh() {
        held = ""
        tell(["type": "new"])
        request = ""
        answer = ""
        steps = []
        trouble = ""
        note = ""
    }

    func answer(_ card: Card, allow: Bool, values: [String: Any] = [:]) {
        tell(["type": "answer", "id": card.id, "allow": allow, "values": values])
    }

    func lookForModels() { tell(["type": "models"]) }

    func models(at url: String) {
        giveKey(url)
        online = nil
        tell(["type": "models", "url": url])
    }

    private func giveKey(_ url: String) {
        if let key = Keys.get(url) { tell(["type": "key", "url": url, "key": key]) }
    }

    func choose(_ change: (inout Settings) -> Void) {
        var s = settings
        change(&s)
        settings = s
        var set: [String: Any] = ["agent": s.agent, "asks": s.asks, "works": s.works, "small": s.small]
        if let own = s.own {
            set["own"] = ["url": own.url, "model": own.model]
            giveKey(own.url)
        }
        tell(["type": "settings", "set": set])
    }
}
