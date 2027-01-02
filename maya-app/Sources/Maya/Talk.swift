import AVFoundation
import CompanionCore
import Speech

/// What the mic hears goes straight to the recogniser on this Mac, from the sound's own thread. Only what is said while
/// that one starts again is kept, until it has it.
private final class Feed: @unchecked Sendable {
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    /// Whose sound she hears now: the mic's; the guest's of a demo; or nobody's, while he speaks to the room.
    enum From { case mic, guest, nobody }
    private var from = From.mic
    private var kept: [AVAudioPCMBuffer] = []
    /// The guest has said all of it.
    private var ended = false

    func hear(_ f: From) {
        lock.lock()
        defer { lock.unlock() }
        if f != from || f == .guest { kept = [] }
        ended = false
        from = f
    }

    /// The guest has said it: what is still being made out of it comes now.
    func over() {
        lock.lock()
        defer { lock.unlock() }
        from = .nobody
        ended = true
        request?.endAudio()
    }

    func give(to r: SFSpeechAudioBufferRecognitionRequest?) {
        lock.lock()
        defer { lock.unlock() }
        request?.endAudio()
        request = r
        for b in kept { r?.append(b) }
        if ended { r?.endAudio() }
        if from == .mic || r == nil { kept = [] }
    }

    /// The recogniser gave up: what is said until the next one listens is kept for it.
    func lost() {
        lock.lock()
        defer { lock.unlock() }
        request = nil
    }

    /// With echo removal on, the mic can have several channels: the first is the cleaned voice.
    private func heard(_ b: AVAudioPCMBuffer, _ of: From) -> Double {
        guard let from = b.floatChannelData?[0], b.frameLength > 0,
              let format = AVAudioFormat(standardFormatWithSampleRate: b.format.sampleRate, channels: 1),
              let one = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: b.frameLength), let to = one.floatChannelData?[0]
        else { return 0 }
        let n = Int(b.frameLength)
        var sum: Float = 0
        for i in 0..<n {
            to[i] = from[i * b.stride]
            sum += to[i] * to[i]
        }
        one.frameLength = b.frameLength
        lock.lock()
        let hers = self.from == of
        if hers {
            request?.append(one)
            if of == .guest || request == nil { kept.append(one) }
            if of == .mic, kept.count > 30 { kept.removeFirst() }
        }
        lock.unlock()
        guard hers else { return 0 }
        return min(1, Double((sum / Float(n)).squareRoot()) * 8)
    }

    func listen(on node: AVAudioInputNode, level: @escaping @Sendable (Double) -> Void) {
        node.installTap(onBus: 0, bufferSize: 2048, format: node.outputFormat(forBus: 0)) { [self] b, _ in level(heard(b, .mic)) }
    }

    func listen(to guest: MayaSpeaker, level: @escaping @Sendable (Double) -> Void) {
        guest.overhear { [self] b in level(heard(b, .guest)) }
    }
}

private func recognise(_ r: SFSpeechRecognizer, _ request: SFSpeechAudioBufferRecognitionRequest, _ told: @escaping @Sendable (String?, Bool, Bool) -> Void) -> SFSpeechRecognitionTask {
    r.recognitionTask(with: request) { result, error in told(result?.bestTranscription.formattedString, error != nil || result?.isFinal == true, result?.speechRecognitionMetadata != nil) }
}

/// Talking with her, both ways at once: she listens while she works and while she speaks, and is silent when you speak.
@MainActor
final class Talk: NSObject, ObservableObject {
    @Published var on = false
    @Published var level: Double = 0
    @Published var words = ""
    @Published var trouble = ""
    /// How far her voice is, while it is fetched.
    @Published var note = ""
    /// A whole request, said.
    var said: (String) -> Void = { _ in }
    /// Words begin: what can be made ready, is.
    var begun: () -> Void = {}
    /// Moments for the log.
    var mark: (String) -> Void = { _ in }

    private let engine = AVAudioEngine()
    private let feed = Feed()
    /// Her own voice, and the Mac's until hers is ready.
    private let speaker = MayaSpeaker()
    private let voice = AVSpeechSynthesizer()
    /// What she still has to say, one after the other.
    private var lines: [String] = []
    private(set) var speaking = false
    private var recogniser: SFSpeechRecognizer?
    private var task: SFSpeechRecognitionTask?
    private var pause: Task<Void, Never>?
    /// Which stretch of listening words belong to: late words of one that is over count for nothing.
    private var turn = 0
    private var starting = false
    /// What she says now, or said a moment ago: the mic may hear that too.
    private var hers: Set<String> = []
    private var hersUntil = Date.distantPast
    /// This much quiet after the last word ends a request.
    private let quiet = 0.8
    /// Nobody talks and nothing runs for this long: the mic closes, so a talk in the room is not taken for a request.
    private let closes: TimeInterval = 30
    private var lastUsed = Date()
    /// Whether a job of hers runs: she listens all that time.
    var working: () -> Bool = { false }

    func toggle() {
        if on { return stop() }
        guard !starting else { return }
        starting = true
        trouble = ""
        Task {
            if let no = await Self.allowed() { trouble = no } else { start(); if on { own() } }
            starting = false
        }
    }

    func stop() {
        on = false
        turn += 1
        pause?.cancel()
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        feed.give(to: nil)
        task?.cancel()
        task = nil
        words = ""
        level = 0
        hush()
    }

    private func rest() {
        if speaking || !words.isEmpty || working() { lastUsed = Date() } else if Date().timeIntervalSince(lastUsed) > closes { stop() }
    }

    /// She says no more of it; the mic stays as it is.
    func quieten() { hush() }

    /// She says it, while the mic is on: who does not talk to her reads it.
    func say(_ text: String) {
        guard on else { return }
        let line = Self.spoken(text)
        guard !line.isEmpty else { return }
        lines.append(line)
        if !speaking { speak() }
    }

    private func speak() {
        guard !lines.isEmpty else { return }
        let line = lines.removeFirst()
        speaking = true
        mark("begins to speak")
        hers.formUnion(Self.bare(line))
        hersUntil = .distantFuture
        let mac = { [weak self] in
            guard let self else { return }
            let u = AVSpeechUtterance(string: line)
            u.voice = Self.best
            self.voice.delegate = self
            self.voice.speak(u)
        }
        // Both are called on the main thread.
        let own = speaker.speak(line, onFinish: { [weak self] in MainActor.assumeIsolated { self?.spoke() } }, onFailed: { MainActor.assumeIsolated { mac() } })
        if !own { mac() }
    }

    /// A line is over: the next, or the mic's words are the person's again.
    private func spoke() {
        guard speaking else { return }
        speaking = false
        if !lines.isEmpty { return speak() }
        hersUntil = Date().addingTimeInterval(0.6)
        // What was heard of her so far is not the start of what the person says next.
        if words.isEmpty { next() }
        Task {
            try? await Task.sleep(for: .seconds(0.7))
            if Date() > self.hersUntil { self.hers = [] }
        }
    }

    /// Her voice made ready: fetched once (209 MB), or used from the Companion where that has it.
    private func own(_ done: @escaping (String?) -> Void = { _ in }) {
        guard !speaker.ready else { return done(nil) }
        let files = MayaInstaller.shared
        if !FileManager.default.fileExists(atPath: files.library.path) {
            files.dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Maya/voice", isDirectory: true)
        }
        files.prepare(speaker, download: true, progress: { [weak self] p in
            MainActor.assumeIsolated { self?.note = "Fetching my voice: \(p)%" }
        }, done: { [weak self] why in
            MainActor.assumeIsolated {
                self?.note = why.map { "I speak with the Mac’s voice for now: \($0)." } ?? ""
                done(why)
            }
        })
    }

    // MARK: the guest of a demo (Guest.swift)

    /// He is speaking: his words are one request, whole when he is done, however he pauses.
    private var visited = false
    /// His request is over, heard or not.
    private var whole = false
    /// He is in the middle of it.
    private var midway = false

    /// Her own voice first, then his, with the same model.
    func seat(_ guest: MayaSpeaker, voice: () async throws -> URL) async -> String? {
        if let why = await withCheckedContinuation({ (c: CheckedContinuation<String?, Never>) in
            var told = false
            own { if !told { told = true; c.resume(returning: $0) } }
        }) { return why }
        guard let model = speaker.model else { return "her voice is not loaded" }
        let files = MayaInstaller.shared
        do { try guest.load(model: model, voiceFile: await voice(), gold: files.local(MayaFiles.gold), silver: files.local(MayaFiles.silver)) } catch { return error.localizedDescription }
        feed.listen(to: guest) { l in Task { @MainActor [weak self] in if let self, self.on, self.visited { self.level = l } } }
        return nil
    }

    /// Said aloud by the guest. `toHer`: she hears it as she hears anybody, from the sound itself; else only the room does.
    func guest(_ line: String, toHer: Bool, by guest: MayaSpeaker) async {
        guard on, !Task.isCancelled else { return }
        next()
        visited = true
        feed.hear(toHer ? .guest : .nobody)
        whole = false
        midway = toHer
        if guest.speak(line, onFinish: nil, onFailed: {}) {
            while guest.isSpeaking, on, !Task.isCancelled { try? await Task.sleep(for: .seconds(0.05)) }
        }
        midway = false
        guard on else { return }
        if toHer, !Task.isCancelled {
            feed.over()
            for _ in 0..<40 where !whole { try? await Task.sleep(for: .seconds(0.05)) }
            visited = false
            if !whole { finish() }
        } else {
            visited = false
            next()
        }
    }

    /// For the checks (scripts/check.sh): her voice fetched, loaded and heard to make sound, with how long it took.
    func check() {
        let from = Date()
        own { [speaker] why in
            let ready = Date()
            var said = why
            if why == nil { do { try speaker.warmUp() } catch { said = error.localizedDescription } }
            print("voice: \(said ?? "ok"), ready in \(Int(ready.timeIntervalSince(from) * 1000)) ms, a word in \(Int(Date().timeIntervalSince(ready) * 1000)) ms")
            exit(said == nil ? 0 : 1)
        }
    }

    private func hush() {
        lines = []
        speaking = false
        speaker.stop()
        voice.stopSpeaking(at: .immediate)
        hersUntil = Date().addingTimeInterval(0.6)
    }

    nonisolated private static func allowed() async -> String? {
        guard await AVCaptureDevice.requestAccess(for: .audio) else { return "Maya may not use the microphone. Allow it in System Settings, Privacy & Security, Microphone." }
        let speech = await withCheckedContinuation { (c: CheckedContinuation<SFSpeechRecognizerAuthorizationStatus, Never>) in
            SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) }
        }
        return speech == .authorized ? nil : "Maya may not turn speech into text. Allow it in System Settings, Privacy & Security, Speech Recognition."
    }

    private func start() {
        guard let r = SFSpeechRecognizer(locale: .current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")), r.supportsOnDeviceRecognition else {
            trouble = "Speech is not on this Mac yet. Turn on Dictation once in System Settings, Keyboard, and it is downloaded."
            return
        }
        recogniser = r
        let mic = engine.inputNode
        // Takes her own voice out of what the mic hears. Without it the words she says are passed over (hears).
        if (try? mic.setVoiceProcessingEnabled(true)) != nil {
            mic.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
        }
        feed.listen(on: mic) { l in Task { @MainActor [weak self] in if let self, self.on { self.level = l; self.rest() } } }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            mic.removeTap(onBus: 0)
            trouble = "The microphone did not start: \(error.localizedDescription)"
            return
        }
        on = true
        lastUsed = Date()
        next()
    }

    /// Listens for the next request. The mic itself stays open.
    /// `still`: the guest of a demo is in the middle of his words, and goes on being heard.
    private func next(still: Bool = false) {
        guard on, let r = recogniser else { return }
        turn += 1
        let now = turn
        words = ""
        before = ""
        part = ""
        partClosed = false
        pause?.cancel()
        task?.cancel()
        if !still {
            visited = false
            feed.hear(.mic)
        }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = true
        request.taskHint = .dictation
        request.contextualStrings = ["Maya"]
        feed.give(to: request)
        task = recognise(r, request) { text, over, closed in Task { @MainActor [weak self] in self?.hears(text, over, closed, now) } }
    }

    /// After a pause the recogniser begins anew and tells only what came after it: what came before is kept here.
    private var before = ""
    /// What it told last, and whether it was done with that.
    private var part = ""
    private var partClosed = false

    private func hears(_ text: String?, _ over: Bool, _ closed: Bool, _ of: Int) {
        guard on, of == turn else { return }
        defer { if closed { partClosed = true } }
        if let text, !text.isEmpty, text != part {
            if Self.anew(text, after: part, closed: partClosed) { before = before.isEmpty ? part : "\(before) \(part)" }
            part = text
            partClosed = false
            let text = before.isEmpty ? text : "\(before) \(text)"
            // Only words of her own, while she speaks or just after: her voice, not the person's.
            if !visited, Date() < hersUntil, Self.bare(text).isSubset(of: hers) { return again(over) }
            if speaking { hush() }
            if words.isEmpty {
                begun()
                mark("first word heard")
            }
            words = text
            // "Stop" waits for no quiet.
            if Self.stops.contains(Self.bare(text).subtracting(["maya", "hey"])) { return finish() }
            pause?.cancel()
            if visited { return again(over) }
            pause = Task { [quiet] in
                try? await Task.sleep(for: .seconds(quiet))
                if !Task.isCancelled { self.finish() }
            }
        }
        again(over)
    }

    private func again(_ over: Bool) {
        guard over else { return }
        // Given up in the middle of the guest's words: all of them again, from the start.
        if !words.isEmpty, !midway { return finish() }
        let now = turn
        feed.lost()
        // The recogniser gives up after a long quiet: a moment's wait, so one that cannot work is not asked without end.
        Task {
            try? await Task.sleep(for: .seconds(0.3))
            if now == self.turn { self.next(still: self.visited) }
        }
    }

    private func finish() {
        whole = true
        let all = words.trimmingCharacters(in: .whitespacesAndNewlines)
        next()
        if !all.isEmpty { said(all) }
    }

    private static let stops: [Set<String>] = [["stop"], ["stop", "it"], ["stop", "now"]]

    /// Whether `text` begins after `old` instead of being more of it: another first word, and it was done with that or is far shorter.
    static func anew(_ text: String, after old: String, closed: Bool) -> Bool {
        let a = old.lowercased().split(separator: " "), b = text.lowercased().split(separator: " ")
        guard let first = a.first, let now = b.first, first != now else { return false }
        return closed || (a.count > 1 && b.count * 2 <= a.count)
    }

    private static func bare(_ s: String) -> Set<String> {
        Set(s.lowercased().components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty })
    }

    /// The best voice this Mac has for its language.
    private static let best: AVSpeechSynthesisVoice? = {
        let mine = AVSpeechSynthesisVoice(language: nil)
        let language = mine?.language ?? "en-US"
        return AVSpeechSynthesisVoice.speechVoices().filter { $0.language == language && $0.quality != .default }.max { $0.quality.rawValue < $1.quality.rawValue } ?? mine
    }()

    /// The first sentences of an answer, without its marks: the rest is read on screen.
    static func spoken(_ text: String) -> String {
        let plain = ((try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))).map { String($0.characters) } ?? text)
            .replacingOccurrences(of: "\n", with: " ")
        guard plain.count > 280 else { return plain }
        let head = plain.prefix(280)
        return head.lastIndex(where: { ".!?".contains($0) }).map { String(head[...$0]) } ?? String(head)
    }
}

extension Talk: AVSpeechSynthesizerDelegate {
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        Task { @MainActor in self.spoke() }
    }
}
