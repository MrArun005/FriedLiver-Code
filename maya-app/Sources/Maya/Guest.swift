import AVFoundation
import CompanionCore
import Foundation

/// The Mac's own small brain (native/friedliver-brain.swift), here as the guest: what he says between his requests.
private final class Wit {
    private let process = Process()
    private let input = Pipe()
    private let lock = NSLock()
    private var said: [Int: String] = [:]
    private var buffer = Data()
    private var id = 0

    init?(_ file: URL) {
        guard FileManager.default.isExecutableFile(atPath: file.path) else { return nil }
        let out = Pipe()
        process.executableURL = file
        process.arguments = ["--guest"]
        process.standardInput = input
        process.standardOutput = out
        process.standardError = FileHandle.nullDevice
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil } else { self?.take(d) }
        }
        do { try process.run() } catch { return nil }
    }

    deinit { if process.isRunning { process.terminate() } }

    private func take(_ d: Data) {
        lock.lock()
        defer { lock.unlock() }
        buffer.append(d)
        while let at = buffer.firstIndex(of: 10) {
            if let o = try? JSONSerialization.jsonObject(with: buffer[buffer.startIndex..<at]) as? [String: Any], let id = o["id"] as? Int, let s = o["said"] as? String { said[id] = s }
            buffer.removeSubrange(buffer.startIndex...at)
        }
    }

    private func answer(_ id: Int) -> String? {
        lock.lock()
        defer { lock.unlock() }
        return said.removeValue(forKey: id)
    }

    /// What he says to that, or nothing where this Mac has no such brain or it takes too long.
    func say(_ text: String) async -> String? {
        guard process.isRunning, let d = try? JSONSerialization.data(withJSONObject: ["id": id + 1, "text": String(text.prefix(600))]) else { return nil }
        id += 1
        guard (try? input.fileHandleForWriting.write(contentsOf: d + Data([10]))) != nil else { return nil }
        for _ in 0..<60 {
            if let s = answer(id) { return s }
            try? await Task.sleep(for: .seconds(0.05))
        }
        return nil
    }
}

/// A demo by itself: somebody at this Mac talks with Maya, aloud, in a voice of his own, and she hears, does and answers
/// as she does for anybody. His jobs are these and no others: nothing is sent, bought, deleted or changed in settings.
/// What the small brain makes up is said to the room, and one question, which only asks.
@MainActor
final class Guest {
    private struct Scene {
        var ask: String
        /// Said while she is at it.
        var beside: String?
        /// The brain's own question to her last answer, and `ask` where there is none.
        var wonders = false
    }
    /// Nothing here needs a model: for a Mac without one (maya-video.yml).
    private let quick = [
        Scene(ask: "Open Calculator."),
        Scene(ask: "Set my Mac to dark mode."),
        Scene(ask: "Open TextEdit."),
        Scene(ask: "Type hello, I am Maya and I heard every word."),
        Scene(ask: "Put this window on the left."),
        Scene(ask: "Open YouTube."),
        Scene(ask: "Scroll down."),
        Scene(ask: "Open a new tab."),
        Scene(ask: "Quit Calculator."),
    ]
    private let scenes = [
        Scene(ask: "Hi Maya. In one sentence, what can you do for me?"),
        Scene(ask: "How do you know which button to press?", wonders: true),
        Scene(ask: "Open Calculator and work out eighteen percent of two thousand four hundred and fifty."),
        Scene(ask: "Open TextEdit and write a four line poem about the rain in Bengaluru.", beside: "How many grams are in an ounce?"),
        Scene(ask: "Open YouTube in Chrome and play the most viewed Sidemen video."),
    ]
    private let plain = ["Nice.", "Oh, that was quick.", "Lovely.", "Look at that."]

    private let maya: Maya
    private let mic: Talk
    private let voice = MayaSpeaker()
    private var seated = false
    private var work: Task<Void, Never>?
    /// What to tell the person under her button.
    var tell: (String) -> Void = { _ in }

    init(maya: Maya, mic: Talk) {
        self.maya = maya
        self.mic = mic
    }

    var on: Bool { work != nil }

    func toggle() { on ? stop() : start() }

    var short = false

    func stop() {
        work?.cancel()
        work = nil
        voice.stop()
    }

    private func start() {
        work = Task { [weak self] in
            let why = await self?.show()
            guard let self, !Task.isCancelled else { return }
            self.work = nil
            if let why { self.tell(why) }
        }
    }

    /// Nil when it ran to its end, else why it did not.
    private func show() async -> String? {
        if !mic.on { mic.toggle() }
        guard await until(60, { self.mic.on || !self.mic.trouble.isEmpty }), mic.on else { return "The demo needs the microphone and speech. Allow them, then start it again." }
        tell("Getting the second voice ready…")
        if let why = await seat() { return "The demo could not start: \(why)." }
        let wit = Bundle.main.resourceURL.flatMap { Wit($0.appendingPathComponent("engine/bin/friedliver-brain")) }
        for (at, scene) in (short ? quick : scenes).enumerated() {
            var ask = scene.ask
            if at > 0 {
                let about = "Asked: \(maya.request)\nMaya said: \(maya.answer)"
                if scene.wonders, let q = await wit?.say("QUESTION\n\(about)"), let own = Self.question(q) {
                    ask = own
                } else {
                    let w = await wit?.say("REACTION\n\(about)")
                    await mic.guest(w.flatMap(Self.reaction) ?? plain[at % plain.count], toHer: false, by: voice)
                }
            }
            guard !Task.isCancelled else { return nil }
            // In the short one each stands alone: the next is asked all the same.
            guard await give(ask, scene.beside) || (short && !Task.isCancelled) else { return Task.isCancelled ? nil : "The demo stopped there." }
        }
        await mic.guest("And that is Maya. Thank you.", toHer: false, by: voice)
        mic.stop()
        return nil
    }

    /// Asked, and waited for until she is done and has said so.
    private func give(_ ask: String, _ beside: String?) async -> Bool {
        for _ in 0..<2 {
            let before = maya.request + maya.answer
            await mic.guest(ask, toHer: true, by: voice)
            // A word of it was not made out at all: once more.
            guard await until(8, { self.maya.busy || !self.maya.trouble.isEmpty || self.maya.request + self.maya.answer != before }) else { continue }
            // Her window has the request a moment before it has her at work on it.
            try? await Task.sleep(for: .seconds(0.6))
            if let beside {
                try? await Task.sleep(for: .seconds(3))
                if maya.busy, maya.cards.isEmpty, await until(10, { !self.mic.speaking }) { await mic.guest(beside, toHer: true, by: voice) }
            }
            // A card waits for the person, and so does he.
            guard await until(240, { !self.maya.busy && self.maya.cards.isEmpty && self.maya.held.isEmpty && !self.mic.speaking }) else { return false }
            try? await Task.sleep(for: .seconds(0.8))
            _ = await until(30) { !self.mic.speaking }
            return maya.trouble.isEmpty
        }
        return false
    }

    private func until(_ seconds: Double, _ so: @MainActor () -> Bool) async -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while !so() {
            if Date() > end || Task.isCancelled { return false }
            try? await Task.sleep(for: .seconds(0.1))
        }
        return !Task.isCancelled
    }

    /// His voice, fetched once (half a megabyte) and checked, then loaded with her model.
    func seat() async -> String? {
        guard !seated else { return nil }
        if let why = await mic.seat(voice, voice: { try await Self.file() }) { return why }
        seated = true
        return nil
    }

    private static func file() async throws -> URL {
        let f = MayaFiles.guest
        let to = MayaInstaller.shared.local(f)
        if MayaInstaller.matches(to, bytes: f.bytes, sha256: f.sha256) { return to }
        let (data, _) = try await URLSession(configuration: .ephemeral).data(from: f.url)
        try data.write(to: to, options: .atomic)
        guard MayaInstaller.matches(to, bytes: f.bytes, sha256: f.sha256) else {
            try? FileManager.default.removeItem(at: to)
            throw OnnxMaya.Failure("the second voice did not match its checksum")
        }
        return to
    }

    /// For the checks (scripts/check.sh): his voice makes sound, and whether this Mac has the small brain.
    func check() {
        Task {
            var why = await seat()
            if why == nil { do { try voice.warmUp() } catch { why = error.localizedDescription } }
            let wit = Bundle.main.resourceURL.flatMap { Wit($0.appendingPathComponent("engine/bin/friedliver-brain")) }
            let said = await wit?.say("REACTION\nAsked: open Calculator\nMaya said: Calculator is open.")
            print("guest: \(why ?? "ok"), small brain: \(said ?? "not on this Mac")")
            exit(why == nil ? 0 : 1)
        }
    }

    /// One short line for the room.
    static func reaction(_ s: String) -> String? {
        guard let line = first(s), line.split(separator: " ").count <= 14, !line.hasSuffix("?") else { return nil }
        return line
    }

    /// The one thing of the brain's own that she hears: a question, of the kind that only asks.
    static func question(_ s: String) -> String? {
        guard let line = first(s), line.hasSuffix("?"), line.split(separator: " ").count <= 14,
              line.range(of: "^(what|why|how|when|where|who|which)\\b(?!.*\\b(open|send|delete|buy|order|pay|post|install|turn|play|write|call|message|email)\\b)", options: [.regularExpression, .caseInsensitive]) != nil
        else { return nil }
        return line
    }

    private static func first(_ s: String) -> String? {
        let t = s.replacingOccurrences(of: "\"", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, t.lowercased() != "none" else { return nil }
        return t.firstIndex(where: { ".!?\n".contains($0) }).map { String(t[...$0]).trimmingCharacters(in: .newlines) } ?? t
    }
}
