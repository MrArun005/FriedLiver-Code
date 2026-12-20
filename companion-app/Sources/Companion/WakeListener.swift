import AVFoundation
import CompanionCore
import Foundation
import Speech

/// Listens for "Hey <name>" on this Mac only, while the wake word is on (Character › Wake Word; off by default).
///
/// macOS has no public keyword-spotting API, so this is Apple's Speech framework with on-device recognition
/// required, in rolling short requests: the microphone's level is watched all the time (cheap: a loudness sum per
/// buffer), and a recognition request runs only while someone is speaking, from a second of audio before the voice
/// began until 2.5 s of quiet or 12 s at most, then a fresh one; once a result holds the name with words after it, until
/// those words are over (Endpointer.wakeRequestOver: 1.5 s of quiet, 3 s for an unfinished thought). In a quiet room
/// nothing is recognized at all. While people talk the Neural Engine runs the on-device model, which costs battery like
/// dictation does (a few percent of a core); that is why it is off unless turned on, and why the Companion shows it is listening. The audio goes to the
/// recognizer in memory and is never written anywhere.
final class WakeListener {
    var name = Wake.defaultName
    /// The named agents of the FriedLiver window voice goes to (docs/WORKFORCE.md): "Hey Pilot" wakes it too.
    var agents: [String] = []
    /// How readily it wakes (Wake Word › Sensitivity): the recognizer's confidence it must reach (WakeGate).
    var sensitivity = WakeSensitivity.default
    /// The name alone wakes it too, as the first words heard (Wake Word › Name Alone; Wake.match).
    var bare = false
    /// Heard: what came after the wake word in the same breath ("" when nothing yet), the named agent it was said to
    /// (nil for the Companion's own name), and when a voice was last loud in it (the quiet after those words counts from
    /// there: VoiceController.startFromWake). Listening has stopped.
    var onWake: (String, String?, Date) -> Void = { _, _, _ in }
    var onProblem: (VoiceListener.Problem) -> Void = { _ in }
    /// Listening started or stopped (for the menu-bar indicator).
    var onState: () -> Void = {}

    private let engine = AVAudioEngine()
    private let queue = DispatchQueue(label: "dev.friedliver.companion.wake")
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var preroll: [AVAudioPCMBuffer] = []
    private var prerollFrames: AVAudioFrameCount = 0
    private var lastLoud = Date.distantPast
    private var startedAt = Date.distantPast
    private var fired = false
    private(set) var isOn = false
    /// On the queue: the end of the request's speech by the sound (CompanionCore's Endpointer), fed as VoiceListener feeds
    /// its own, at 16 kHz mono 16-bit. It keeps no audio.
    private var endpointer = Endpointer()
    private var converter: AVAudioConverter?
    private var target: AVAudioFormat?
    /// On the queue: what came after the name in the request's latest result, while a result holds the name and the wake
    /// has not been taken yet (Low waits for the final result, Normal for a second one); nil otherwise.
    private var afterName: String?
    /// On the queue: which request a recognition result belongs to (a request ended for quiet still delivers its final).
    private var requestID = 0

    /// Louder than this (RMS, about -42 dBFS) is someone talking.
    static let speaking: Float = 0.008

    func start() {
        guard !isOn else { return }
        VoiceListener.authorize { [weak self] problem in
            guard let self else { return }
            if let problem { return self.onProblem(problem) }
            self.begin()
        }
    }

    func stop() {
        guard isOn else { return }
        isOn = false
        onState()
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        queue.async { self.endRequest() }
    }

    private func begin() {
        guard let recognizer = VoiceListener.recognizer() else { return onProblem(.unavailable("Speech recognition isn't available on this Mac.")) }
        guard recognizer.supportsOnDeviceRecognition else { return onProblem(.notOnDevice(recognizer.locale.identifier)) }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return onProblem(.audio("there is no microphone")) }
        input.removeTap(onBus: 0)
        let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(Endpointer.rate), channels: 1, interleaved: true)
        let converter = target.flatMap { AVAudioConverter(from: format, to: $0) }
        // Used on the queue only, so set there, before the first buffer.
        queue.async {
            self.target = target
            self.converter = converter
        }
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
            self?.queue.async { self?.take(buffer, sampleRate: format.sampleRate) }
        }
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            return onProblem(.audio(error.localizedDescription))
        }
        fired = false
        isOn = true
        onState()
    }

    /// On the queue: keeps a second of audio, and feeds a request while someone talks.
    private func take(_ buffer: AVAudioPCMBuffer, sampleRate: Double) {
        guard isOn, !fired else { return }
        let now = Date()
        if WakeListener.rms(buffer) > WakeListener.speaking { lastLoud = now }
        if let request {
            request.append(buffer)
            feed(buffer)
            // Ended for quiet, it finishes rather than is cancelled: Low sensitivity waits for that final result. Before
            // the name, after 2.5 s without a loud buffer, as always; with words after the name, as a request ends (1.5 s
            // of quiet by the sound, 3 s while they are an unfinished thought).
            let soundQuiet = endpointer.quietMs.map { Double($0) / 1000 }
            if Endpointer.wakeRequestOver(afterName: afterName, soundQuiet: soundQuiet, loudQuiet: now.timeIntervalSince(lastLoud), elapsed: now.timeIntervalSince(startedAt)) {
                endRequest(finish: true)
            }
            return
        }
        preroll.append(buffer)
        prerollFrames += buffer.frameLength
        while prerollFrames > AVAudioFrameCount(sampleRate), let first = preroll.first {
            prerollFrames -= first.frameLength
            preroll.removeFirst()
        }
        if now.timeIntervalSince(lastLoud) < 0.1 { startRequest() }
    }

    private func startRequest() {
        guard let recognizer = VoiceListener.recognizer() else { return }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true // never Apple's servers
        request.shouldReportPartialResults = true
        request.taskHint = .search
        let names = [name] + agents
        request.contextualStrings = Array((names.map { Wake.phrase($0) } + names.flatMap { Wake.nameForms($0) }).prefix(100))
        endpointer = Endpointer()
        afterName = nil
        requestID += 1
        let id = requestID
        converter?.reset()
        for b in preroll {
            request.append(b)
            feed(b)
        }
        preroll.removeAll()
        prerollFrames = 0
        self.request = request
        startedAt = Date()
        let own = Wake.cleanName(name)
        let bare = self.bare
        // One gate per request, kept with its task: a request ended for quiet still delivers its final result to it.
        var gate = WakeGate(sensitivity)
        task = recognizer.recognitionTask(with: request) { [weak self] result, _ in
            guard let self, let result else { return }
            let text = result.bestTranscription.formattedString
            let heard = Wake.matchAny(text, names: names, bare: bare)
            let rest = heard?.rest
            let confidences = result.bestTranscription.segments.map { $0.confidence }
            self.queue.async {
                // The words after the name decide only when this request ends (take); the gate below decides the wake, as before.
                if !self.fired, self.requestID == id, self.request != nil { self.afterName = rest }
                guard !self.fired, gate.heard(matched: rest != nil, isFinal: result.isFinal, confidences: confidences), let rest else { return }
                self.fired = true
                self.endRequest()
                let voiceAt = self.lastLoud
                DispatchQueue.main.async {
                    self.stop()
                    self.onWake(rest, heard.map { $0.name == own ? nil : $0.name } ?? nil, voiceAt)
                }
            }
        }
    }

    /// On the queue: the request's sound into its endpointer, at 16 kHz mono 16-bit (as VoiceListener converts it).
    private func feed(_ buffer: AVAudioPCMBuffer) {
        guard let converter, let target else { return }
        let cap = AVAudioFrameCount(Double(buffer.frameLength) * target.sampleRate / buffer.format.sampleRate + 32)
        guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: cap) else { return }
        var given = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if given { status.pointee = .noDataNow; return nil }
            given = true
            status.pointee = .haveData
            return buffer
        }
        guard error == nil, let ch = out.int16ChannelData, out.frameLength > 0 else { return }
        endpointer.push(UnsafeBufferPointer(start: ch[0], count: Int(out.frameLength)))
    }

    private func endRequest(finish: Bool = false) {
        request?.endAudio()
        if finish { task?.finish() } else { task?.cancel() }
        request = nil
        task = nil
        afterName = nil
    }

    private static func rms(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += data[i] * data[i] }
        return (sum / Float(buffer.frameLength)).squareRoot()
    }
}
