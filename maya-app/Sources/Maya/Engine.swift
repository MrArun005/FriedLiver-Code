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
    var agent = "claude"
    var asks = "steps"
    var works = "front"
    var small = true
}

private struct Line: Decodable {
    struct Said: Decodable {
        var type: String
        var text: String?
        var message: String?
    }
    struct Found: Decodable {
        var claude: Bool
        var codex: Bool
    }
    enum Key: String, CodingKey { case type, busy, cards, steps, answer, settings, message, found }
    var type: String
    var busy: Bool?
    var cards: [Card]?
    var steps: [Step]?
    var answer: String?
    var settings: Settings?
    var found: Found?
    var said: Said?
    var failure: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        type = try c.decode(String.self, forKey: .type)
        busy = try c.decodeIfPresent(Bool.self, forKey: .busy)
        cards = try c.decodeIfPresent([Card].self, forKey: .cards)
        steps = try c.decodeIfPresent([Step].self, forKey: .steps)
        answer = try c.decodeIfPresent(String.self, forKey: .answer)
        settings = try c.decodeIfPresent(Settings.self, forKey: .settings)
        found = try c.decodeIfPresent(Found.self, forKey: .found)
        if type == "failed" {
            failure = try c.decodeIfPresent(String.self, forKey: .message)
        } else {
            said = try c.decodeIfPresent(Said.self, forKey: .message)
        }
    }
}

@MainActor
final class Maya: ObservableObject {
    enum Page { case talk, settings, welcome }

    @Published var page = Page.talk
    @Published var ready = false
    @Published var busy = false
    @Published var request = ""
    @Published var cards: [Card] = []
    @Published var steps: [Step] = []
    @Published var answer = ""
    @Published var trouble = ""
    @Published var settings = Settings()
    @Published var found: [String: Bool] = [:]
    /// Something was asked of this request's engine, and it has not said that it is over.
    private var process: Process?
    private var input: FileHandle?
    private var buffer = Data()
    private var starts = 0
    private var quitting = false
    /// Called when something changed that the window should come forward for.
    var needsYou: () -> Void = {}
    var over: () -> Void = {}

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
        if let f = l.found { found = ["claude": f.claude, "codex": f.codex] }
        switch l.type {
        case "ready":
            ready = true
        case "failed":
            trouble = l.failure ?? "Maya could not start."
        case "view":
            let waited = cards.map(\.id)
            cards = l.cards ?? []
            steps = l.steps ?? []
            answer = l.answer ?? ""
            busy = l.busy ?? false
            if cards.contains(where: { !waited.contains($0.id) }) { needsYou() }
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
            busy = true
        case "said":
            // An instant thing ("Volume down.") has no chat of its own to show.
            if answer.isEmpty, let t = said.text { answer = t }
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

    func ask(_ words: String, front: String?) {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, ready else { return }
        request = text
        trouble = ""
        if !busy {
            answer = ""
            steps = []
        }
        var o: [String: Any] = ["type": "ask", "text": text]
        if let front { o["front"] = front }
        tell(o)
    }

    func stop() { tell(["type": "stop"]) }

    func fresh() {
        tell(["type": "new"])
        request = ""
        answer = ""
        steps = []
        trouble = ""
    }

    func answer(_ card: Card, allow: Bool, values: [String: Any] = [:]) {
        tell(["type": "answer", "id": card.id, "allow": allow, "values": values])
    }

    func choose(_ change: (inout Settings) -> Void) {
        var s = settings
        change(&s)
        settings = s
        tell(["type": "settings", "set": ["agent": s.agent, "asks": s.asks, "works": s.works, "small": s.small]])
    }
}
