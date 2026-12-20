import CompanionCore
import AVFoundation
import Foundation
import Speech

/// Speech to text on this Mac, from the microphone: Apple's Speech framework with on-device recognition
/// required, so the audio never leaves the computer. The audio goes straight from the microphone to the
/// recognizer and is never written anywhere; only the words come out.
final class VoiceListener {
    enum Problem: Equatable {
        case micDenied
        case speechDenied
        /// No on-device model for the language (it can be downloaded: System Settings › Keyboard › Dictation).
        case notOnDevice(String)
        case unavailable(String)
        case audio(String)

        var line: String {
            switch self {
            case .micDenied: return "Companion isn't allowed to use the microphone. Allow it in System Settings › Privacy & Security › Microphone."
            case .speechDenied: return "Companion isn't allowed to use speech recognition. Allow it in System Settings › Privacy & Security › Speech Recognition."
            case .notOnDevice(let language): return "Speech for \(language) isn't on this Mac yet. Turn on Dictation once in System Settings › Keyboard to download it; Companion only listens on the Mac."
            case .unavailable(let why): return why
            case .audio(let why): return "The microphone didn't start: \(why)"
            }
        }
    }

    /// The whole transcript so far (each replaces the last).
    var onPartial: (String) -> Void = { _ in }
    /// The finished transcript; listening is over. `named`: whisper heard the name before these words and took it off
    /// (WhisperRunner.transcribe); Speech's words keep the name as heard, so for them it is false.
    var onFinal: (_ text: String, _ named: Bool) -> Void = { _, _ in }
    /// The input's loudness, 0…1, for the bars.
    var onLevel: (Float) -> Void = { _ in }
    var onProblem: (Problem) -> Void = { _ in }

    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var latest = ""
    private var finished = false
    private var finishTimer: DispatchWorkItem?
    private(set) var isListening = false
    /// Wake Word › Accurate Speech: the final words come from whisper.cpp (WhisperRunner) on the same audio, which is
    /// kept in memory for it (16 kHz mono) until then, and zeroed after. The partials still stream from Speech.
    var whisper: WhisperRunner?
    /// The wake word's names, for whisper's prompt and for taking "Hey Fox" off what it heard.
    var names: [String] = []
    private var samples = Data()
    private let samplesLock = NSLock()

    /// The recognizer for the system's language, or US English when Speech does not know it.
    /// The installed apps' names (the Applications folders, as `system_apps` lists them) and common ones, read once.
    static let vocabulary: [String] = {
        let fm = FileManager.default
        let dirs = ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities",
                    (NSHomeDirectory() as NSString).appendingPathComponent("Applications")]
        let files = dirs.flatMap { (try? fm.contentsOfDirectory(atPath: $0)) ?? [] }
        return VoiceVocabulary.contextualStrings(installed: VoiceVocabulary.appNames(fromBundles: files))
    }()

    static func recognizer() -> SFSpeechRecognizer? {
        SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    }

    /// Asks once for the microphone and speech recognition (macOS remembers the answers); `done` on the main thread.
    static func authorize(_ done: @escaping (Problem?) -> Void) {
        let speech: () -> Void = {
            switch SFSpeechRecognizer.authorizationStatus() {
            case .authorized: DispatchQueue.main.async { done(nil) }
            case .notDetermined:
                SFSpeechRecognizer.requestAuthorization { status in DispatchQueue.main.async { done(status == .authorized ? nil : .speechDenied) } }
            default: DispatchQueue.main.async { done(.speechDenied) }
            }
        }
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: speech()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .audio) { ok in
                if ok { speech() } else { DispatchQueue.main.async { done(.micDenied) } }
            }
        default: DispatchQueue.main.async { done(.micDenied) }
        }
    }

    /// Starts listening. Problems come through `onProblem`.
    func start() {
        guard !isListening else { return }
        guard let recognizer = VoiceListener.recognizer() else { return onProblem(.unavailable("Speech recognition isn't available on this Mac.")) }
        guard recognizer.supportsOnDeviceRecognition else { return onProblem(.notOnDevice(recognizer.locale.identifier)) }
        guard recognizer.isAvailable else { return onProblem(.unavailable("Speech recognition isn't available right now.")) }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true // never Apple's servers
        request.shouldReportPartialResults = true
        request.taskHint = .dictation
        request.addsPunctuation = true // so a finished sentence can start the work while you go on talking
        request.contextualStrings = VoiceListener.vocabulary // app names and command words, heard as written
        self.request = request
        latest = ""
        finished = false

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return onProblem(.audio("there is no microphone")) }
        input.removeTap(onBus: 0)
        samplesLock.lock(); samples = Data(); samplesLock.unlock()
        let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(WhisperModel.rate), channels: 1, interleaved: true)
        let converter = whisper != nil && target != nil ? AVAudioConverter(from: format, to: target!) : nil
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            request.append(buffer) // to the recognizer only: nothing is kept
            if let converter, let target, let self {
                // For whisper: the same audio at 16 kHz, in memory only.
                let cap = AVAudioFrameCount(Double(buffer.frameLength) * target.sampleRate / format.sampleRate + 32)
                if let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: cap) {
                    var given = false
                    var error: NSError?
                    converter.convert(to: out, error: &error) { _, status in
                        if given { status.pointee = .noDataNow; return nil }
                        given = true
                        status.pointee = .haveData
                        return buffer
                    }
                    if error == nil, let ch = out.int16ChannelData, out.frameLength > 0 {
                        self.samplesLock.lock()
                        if self.samples.count < 120 * WhisperModel.rate * 2 { self.samples.append(Data(bytes: ch[0], count: Int(out.frameLength) * 2)) }
                        self.samplesLock.unlock()
                    }
                }
            }
            let level = VoiceListener.level(buffer)
            DispatchQueue.main.async { self?.onLevel(level) }
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            return onProblem(.audio(error.localizedDescription))
        }
        isListening = true
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let result {
                    self.latest = result.bestTranscription.formattedString
                    if result.isFinal { self.end() } else if !self.finished { self.onPartial(self.latest) }
                } else if error != nil {
                    self.end()
                }
            }
        }
    }

    /// Stops listening; the final words come through `onFinal` (what was heard so far, if the recognizer is slow).
    func finish() {
        guard isListening, !finished else { return }
        finished = true
        stopAudio()
        request?.endAudio()
        let work = DispatchWorkItem { [weak self] in self?.end() }
        finishTimer = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5, execute: work)
    }

    /// Stops at once; nothing more is said.
    func cancel() {
        guard isListening else { return }
        finished = true
        stopAudio()
        task?.cancel()
        reset()
        samplesLock.lock(); samples.resetBytes(in: 0..<samples.count); samples = Data(); samplesLock.unlock()
    }

    private func end() {
        guard isListening else { return }
        stopAudio()
        let words = latest
        task?.cancel()
        reset()
        samplesLock.lock()
        let audio = samples
        samples.resetBytes(in: 0..<samples.count)
        samples = Data()
        samplesLock.unlock()
        guard let whisper, audio.count > WhisperModel.rate / 2 else { return onFinal(words, false) }
        // whisper's words when it has them; Speech's when it failed.
        whisper.transcribe(audio, names: names) { [weak self] text, named in
            if let text, !text.isEmpty { self?.onFinal(text, named) } else { self?.onFinal(words, false) }
        }
    }

    private func stopAudio() {
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
    }

    private func reset() {
        finishTimer?.cancel()
        finishTimer = nil
        request = nil
        task = nil
        isListening = false
    }

    /// RMS loudness of a buffer, mapped to 0…1 for the bars.
    private static func level(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += data[i] * data[i] }
        let rms = (sum / Float(buffer.frameLength)).squareRoot()
        let db = 20 * log10(max(rms, 0.000_01))
        return min(1, max(0, (db + 50) / 45))
    }

    // MARK: - A file, for CI's check

    enum FileResult {
        case heard(String)
        case skipped(String)
        case failed(String)
    }

    /// The words in an audio file, recognized on this Mac only. Skips (with the reason) where the runner
    /// cannot: no on-device model, or speech recognition not allowed for this app.
    static func transcribe(file: URL, done: @escaping (FileResult) -> Void) {
        let run: () -> Void = {
            guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US")) else { return done(.skipped("Speech has no recognizer for en-US on this Mac")) }
            guard recognizer.supportsOnDeviceRecognition else { return done(.skipped("no on-device speech model for en-US on this Mac (supportsOnDeviceRecognition is false)")) }
            let request = SFSpeechURLRecognitionRequest(url: file)
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = false
            request.contextualStrings = VoiceListener.vocabulary
            var task: SFSpeechRecognitionTask?
            task = recognizer.recognitionTask(with: request) { result, error in
                if let result, result.isFinal {
                    done(.heard(result.bestTranscription.formattedString))
                    task = nil
                } else if let error {
                    let why = error.localizedDescription
                    // A Mac with Siri and Dictation turned off (as runner images ship) refuses before it listens.
                    if why.localizedCaseInsensitiveContains("disabled") {
                        done(.skipped("Speech refused on this Mac: \(why). Turning Dictation on needs System Settings, which a runner has no one to use."))
                    } else {
                        done(.failed("recognition failed: \(why)"))
                    }
                    task = nil
                }
            }
            _ = task
        }
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: run()
        case .notDetermined:
            SFSpeechRecognizer.requestAuthorization { status in
                if status == .authorized { run() } else { done(.skipped("speech recognition was not allowed for Companion on this runner (status \(status.rawValue))")) }
            }
        default: done(.skipped("speech recognition is not allowed for Companion on this runner (status \(SFSpeechRecognizer.authorizationStatus().rawValue))"))
        }
    }
}
