import AVFoundation
import CompanionCore
import Foundation
import Speech

/// The microphone for "stop", "wait" and "go on" without her name (CompanionCore's ControlEars), open only while Maya
/// speaks or a task runs. A microphone of its own, with macOS's voice processing on, which takes what the Mac plays (her
/// voice) out of the sound. On this Mac only and in memory only: nothing is written, nothing is sent. Main thread, but
/// for the sound itself, which has a queue of its own.
final class ControlListener {
    enum Event {
        case control(ControlEars.Taken)
        /// The work waits: a voice began over hers (`hushed`: she is paused), or a word may be one of these.
        case pause(hushed: Bool)
        case resume(hushed: Bool)
        case unsure
        /// Other words over her.
        case words(String)
        case failed(String)
    }

    var onEvent: (Event) -> Void = { _ in }
    /// Said by the debug log and CI's check: whether macOS took her voice out of the microphone.
    private(set) var echoCancelled = false
    private(set) var isOpen = false
    /// How much sound came since it opened, at 16 kHz (CI's check).
    private(set) var samplesHeard = 0

    private let queue = DispatchQueue(label: "dev.friedliver.companion.stop-words", qos: .userInitiated)
    private var engine: AVAudioEngine?
    private var ears: ControlEars?
    private var spotter: KeywordSpotter?
    private var loading = false
    private var heardElsewhere = false // on the queue
    private var refusedAt: Date?
    private var opening = 0

    static func nowMs() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }

    /// Where the small recognizer is: beside the app's other resources (scripts/bundle.sh).
    static var folder: URL? {
        guard let f = Bundle.main.resourceURL?.appendingPathComponent("keywords", isDirectory: true), FileManager.default.fileExists(atPath: f.appendingPathComponent("keywords.txt").path) else { return nil }
        return f
    }

    /// Loads the small recognizer once, off the main thread; without it the whole is heard by the Mac's own recognizer only.
    func prepare(_ done: @escaping (String?) -> Void = { _ in }) {
        guard ears == nil, !loading else { return }
        loading = true
        queue.async {
            var why: String?
            if let folder = ControlListener.folder {
                do { self.spotter = try KeywordSpotter(libraries: folder, model: folder) } catch { why = error.localizedDescription }
            } else { why = "the small recognizer is not in this build" }
            let ears = ControlEars(spotter: self.spotter, now: ControlListener.nowMs)
            ears.allowed = { [weak self] in self?.heardElsewhere == false }
            ears.transcribe = { [weak self] samples, plain, done in self?.transcribe(samples, plain: plain, done: done) }
            let tell = { [weak self] (e: Event) in DispatchQueue.main.async { self?.onEvent(e) } }
            ears.onControl = { tell(.control($0)) }
            ears.onPause = { tell(.pause(hushed: false)) }
            ears.onResume = { tell(.resume(hushed: false)) }
            ears.onUnsure = { _ in tell(.unsure) }
            ears.onHush = { tell(.pause(hushed: true)) }
            ears.onGoOn = { tell(.resume(hushed: true)) }
            ears.onWords = { tell(.words($0)) }
            self.ears = ears
            DispatchQueue.main.async {
                self.loading = false
                done(why)
            }
        }
    }

    /// Whether something else hears the person now (a request of their own): these ears then leave it to that.
    func setHeardElsewhere(_ on: Bool) { queue.async { self.heardElsewhere = on } }

    // MARK: - What she says

    func sheBegins() { queue.async { self.ears?.her.next(now: ControlListener.nowMs()) } }
    /// A piece of hers goes to the loudspeaker. `samples` empty: the Mac's voice, whose sound is not known here.
    func sheSays(_ text: String, samples: [Float], rate: Int) {
        queue.async {
            guard let ears = self.ears else { return }
            var phrases: [SpottedPhrase] = []
            if !samples.isEmpty, HerVoice.holdsOne(text), let spotter = self.spotter {
                phrases = spotter.hear(ControlListener.at16k(samples, from: rate))
            }
            ears.her.said(text, samples: samples, rate: rate, phrases: phrases, now: ControlListener.nowMs())
        }
    }
    func sheStops() { queue.async { self.ears?.her.cut(now: ControlListener.nowMs()) } }

    static func at16k(_ samples: [Float], from rate: Int) -> [Float] {
        let n = samples.count * 16_000 / rate
        return (0..<n).map { i in
            let x = Double(i) * Double(rate) / 16_000, j = Int(x), f = Float(x - Double(j))
            return samples[j] * (1 - f) + (j + 1 < samples.count ? samples[j + 1] : 0) * f
        }
    }

    // MARK: - A folder instead of a microphone, for CI (scripts/ears-check.sh)

    /// COMPANION_EARS_FEED: a folder; `clip.wav` put there is heard in place of a microphone, a file `mute` presses the
    /// mute control. What it hears goes the way the microphone's does; every event is written to `log` there.
    private var feed: URL?
    private var feedWatch: Timer?
    private var feeding: [Float] = []
    func feedFromEnvironment(connect: @escaping () -> Void, mute: @escaping () -> Void) {
        guard let path = ProcessInfo.processInfo.environment["COMPANION_EARS_FEED"], !path.isEmpty else { return }
        let folder = URL(fileURLWithPath: path, isDirectory: true)
        feed = folder
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { connect() }
        let tell = onEvent
        onEvent = { [weak self] event in
            self?.note("\(event)")
            tell(event)
        }
        var last = ControlListener.nowMs()
        var was = false
        feedWatch = Timer.scheduledTimer(withTimeInterval: 0.02, repeats: true) { [weak self] _ in
            guard let self else { return }
            let now = ControlListener.nowMs()
            let count = Int((now - last) * 16)
            last += Double(count) / 16
            let clip = folder.appendingPathComponent("clip.wav"), muted = folder.appendingPathComponent("mute")
            if FileManager.default.fileExists(atPath: clip.path), let samples = try? ClipReader.samples(clip) {
                try? FileManager.default.removeItem(at: clip)
                self.feeding = samples
                self.note("clip")
            }
            if FileManager.default.fileExists(atPath: muted.path) {
                try? FileManager.default.removeItem(at: muted)
                let began = ControlListener.nowMs()
                mute()
                self.note("mute: open \(self.isOpen) after \(Int(ControlListener.nowMs() - began)) ms")
            }
            if self.isOpen != was {
                was = self.isOpen
                self.note(was ? "open" : "closed")
            }
            // A little noise, as a quiet room has.
            var part = Array(self.feeding.prefix(count))
            self.feeding.removeFirst(part.count)
            part += (0..<max(0, count - part.count)).map { _ in Float.random(in: -0.0005...0.0005) }
            if self.isOpen { self.queue.async { self.ears?.push(part) } }
        }
    }
    private func note(_ line: String) {
        guard let feed else { return }
        let file = feed.appendingPathComponent("log")
        let data = Data("\(Int64(Date().timeIntervalSince1970 * 1000)) \(line)\n".utf8)
        if let h = try? FileHandle(forWritingTo: file) {
            h.seekToEndOfFile()
            h.write(data)
            try? h.close()
        } else { try? data.write(to: file) }
    }

    // MARK: - The microphone

    func open() {
        if feed != nil {
            guard !isOpen, ears != nil else { return prepare() }
            isOpen = true
            return queue.async { self.ears?.start() }
        }
        if let refusedAt, Date().timeIntervalSince(refusedAt) < 30 { return }
        guard !isOpen, ears != nil, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else { return prepare() }
        let engine = AVAudioEngine()
        let input = engine.inputNode
        do {
            try input.setVoiceProcessingEnabled(true)
            if #available(macOS 14.0, *) {
                // Her own voice and the person's music keep their loudness.
                input.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
            }
            echoCancelled = true
        } catch { echoCancelled = false }
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0,
              let one = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: format.sampleRate, channels: 1, interleaved: false),
              let target = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false),
              let converter = AVAudioConverter(from: one, to: target) else { return refused("there is no microphone") }
        opening += 1
        let mine = opening
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            // The first channel: with voice processing on, macOS may give the microphones it used beside it.
            guard let self, let from = buffer.floatChannelData?[0], buffer.frameLength > 0,
                  let mono = AVAudioPCMBuffer(pcmFormat: one, frameCapacity: buffer.frameLength),
                  let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: AVAudioFrameCount(Double(buffer.frameLength) * 16_000 / format.sampleRate + 32)) else { return }
            mono.frameLength = buffer.frameLength
            mono.floatChannelData![0].update(from: from, count: Int(buffer.frameLength))
            var given = false
            var error: NSError?
            converter.convert(to: out, error: &error) { _, status in
                if given { status.pointee = .noDataNow; return nil }
                given = true
                status.pointee = .haveData
                return mono
            }
            guard error == nil, out.frameLength > 0 else { return }
            let samples = Array(UnsafeBufferPointer(start: out.floatChannelData![0], count: Int(out.frameLength)))
            DispatchQueue.main.async { self.samplesHeard += samples.count }
            self.queue.async { self.ears?.push(samples) }
        }
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            return refused(error.localizedDescription)
        }
        guard mine == opening else { return }
        self.engine = engine
        isOpen = true
        queue.async { self.ears?.start() }
    }

    private func refused(_ why: String) {
        refusedAt = Date()
        onEvent(.failed(why))
    }

    /// At once: the microphone is let go, and what was being looked at is dropped.
    func close() {
        opening += 1
        guard isOpen else { return }
        isOpen = false
        engine?.inputNode.removeTap(onBus: 0)
        engine?.stop()
        engine = nil
        queue.async { self.ears?.stop() }
    }

    // MARK: - The whole of what was said, as words

    /// whisper.cpp when it is here (Accurate Speech), else the Mac's own recognizer, on this Mac only. On the queue; `done` too.
    private func transcribe(_ samples: [Float], plain: Bool, done: @escaping (String?) -> Void) {
        let back = { [queue] (text: String?) in queue.async { done(text) } }
        if WhisperRunner.shared.isReady {
            let pcm = samples.withUnsafeBufferPointer { p in p.map { Int16(max(-1, min(1, $0)) * 32767).littleEndian } }.withUnsafeBytes { Data($0) }
            return DispatchQueue.main.async { WhisperRunner.shared.transcribe(pcm, names: []) { text, _ in back(text) } }
        }
        guard SFSpeechRecognizer.authorizationStatus() == .authorized, let recognizer = VoiceListener.recognizer(), recognizer.supportsOnDeviceRecognition, recognizer.isAvailable,
              let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)) else { return back(nil) }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer { buffer.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true // never Apple's servers
        request.shouldReportPartialResults = false
        request.taskHint = .confirmation
        if !plain { request.contextualStrings = ["Stop", "Cancel that", "Wait", "Hold on", "Go on", "Maya, stop"] }
        var told = false
        let tell = { (text: String?) in DispatchQueue.main.async { if !told { told = true; back(text) } } }
        let task = recognizer.recognitionTask(with: request) { result, error in
            if let result, result.isFinal { tell(result.bestTranscription.formattedString) } else if error != nil { tell("") }
        }
        request.append(buffer)
        request.endAudio()
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { if !told { task.cancel(); tell(nil) } }
    }
}
