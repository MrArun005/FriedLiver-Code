import AVFoundation
import Speech

/// What the mic hears goes straight to the recogniser on this Mac, from the sound's own thread. Nothing of it is kept.
private final class Feed: @unchecked Sendable {
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?

    func give(to r: SFSpeechAudioBufferRecognitionRequest?) {
        lock.lock()
        defer { lock.unlock() }
        request?.endAudio()
        request = r
    }

    /// With echo removal on, the mic can have several channels: the first is the cleaned voice.
    private func heard(_ b: AVAudioPCMBuffer) -> Double {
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
        request?.append(one)
        lock.unlock()
        return min(1, Double((sum / Float(n)).squareRoot()) * 8)
    }

    func listen(on node: AVAudioInputNode, level: @escaping @Sendable (Double) -> Void) {
        node.installTap(onBus: 0, bufferSize: 2048, format: node.outputFormat(forBus: 0)) { [self] b, _ in level(heard(b)) }
    }
}

private func recognise(_ r: SFSpeechRecognizer, _ request: SFSpeechAudioBufferRecognitionRequest, _ told: @escaping @Sendable (String?, Bool) -> Void) -> SFSpeechRecognitionTask {
    r.recognitionTask(with: request) { result, error in told(result?.bestTranscription.formattedString, error != nil || result?.isFinal == true) }
}

/// Talking with her, both ways at once: she listens while she works and while she speaks, and is silent when you speak.
@MainActor
final class Talk: NSObject, ObservableObject {
    @Published var on = false
    @Published var level: Double = 0
    @Published var words = ""
    @Published var trouble = ""
    /// A whole request, said.
    var said: (String) -> Void = { _ in }
    /// Words begin: what can be made ready, is.
    var begun: () -> Void = {}

    private let engine = AVAudioEngine()
    private let feed = Feed()
    private let voice = AVSpeechSynthesizer()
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

    func toggle() {
        if on { return stop() }
        guard !starting else { return }
        starting = true
        trouble = ""
        Task {
            if let no = await Self.allowed() { trouble = no } else { start() }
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

    /// She says it, while the mic is on: who does not talk to her reads it.
    func say(_ text: String) {
        guard on else { return }
        let line = Self.spoken(text)
        guard !line.isEmpty else { return }
        let u = AVSpeechUtterance(string: line)
        u.voice = Self.best
        hers.formUnion(Self.bare(line))
        hersUntil = .distantFuture
        voice.delegate = self
        voice.speak(u)
    }

    private func hush() {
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
        feed.listen(on: mic) { l in Task { @MainActor [weak self] in if let self, self.on { self.level = l } } }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            mic.removeTap(onBus: 0)
            trouble = "The microphone did not start: \(error.localizedDescription)"
            return
        }
        on = true
        next()
    }

    /// Listens for the next request. The mic itself stays open.
    private func next() {
        guard on, let r = recogniser else { return }
        turn += 1
        let now = turn
        words = ""
        pause?.cancel()
        task?.cancel()
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = true
        request.taskHint = .dictation
        request.contextualStrings = ["Maya"]
        feed.give(to: request)
        task = recognise(r, request) { text, over in Task { @MainActor [weak self] in self?.hears(text, over, now) } }
    }

    private func hears(_ text: String?, _ over: Bool, _ of: Int) {
        guard on, of == turn else { return }
        if let text, !text.isEmpty, text != words {
            // Only words of her own, while she speaks or just after: her voice, not the person's.
            if Date() < hersUntil, Self.bare(text).isSubset(of: hers) { return again(over) }
            if voice.isSpeaking { hush() }
            if words.isEmpty { begun() }
            words = text
            // "Stop" waits for no quiet.
            if Self.stops.contains(Self.bare(text).subtracting(["maya", "hey"])) { return finish() }
            pause?.cancel()
            pause = Task { [quiet] in
                try? await Task.sleep(for: .seconds(quiet))
                if !Task.isCancelled { self.finish() }
            }
        }
        again(over)
    }

    private func again(_ over: Bool) {
        guard over else { return }
        if !words.isEmpty { return finish() }
        let now = turn
        // The recogniser gives up after a long quiet: a moment's wait, so one that cannot work is not asked without end.
        Task {
            try? await Task.sleep(for: .seconds(0.3))
            if now == self.turn { self.next() }
        }
    }

    private func finish() {
        let all = words.trimmingCharacters(in: .whitespacesAndNewlines)
        next()
        if !all.isEmpty { said(all) }
    }

    private static let stops: [Set<String>] = [["stop"], ["stop", "it"], ["stop", "now"]]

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
    private static func spoken(_ text: String) -> String {
        let plain = ((try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))).map { String($0.characters) } ?? text)
            .replacingOccurrences(of: "\n", with: " ")
        guard plain.count > 280 else { return plain }
        let head = plain.prefix(280)
        return head.lastIndex(where: { ".!?".contains($0) }).map { String(head[...$0]) } ?? String(head)
    }
}

extension Talk: AVSpeechSynthesizerDelegate {
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        Task { @MainActor in
            guard !self.voice.isSpeaking else { return }
            self.hersUntil = Date().addingTimeInterval(0.6)
            // What was heard of her so far is not the start of what the person says next.
            if self.words.isEmpty { self.next() }
            try? await Task.sleep(for: .seconds(0.7))
            if Date() > self.hersUntil { self.hers = [] }
        }
    }
}
