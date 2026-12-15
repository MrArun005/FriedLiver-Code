import AVFoundation
import CompanionCore
import CoreMedia
import Foundation
import ScreenCaptureKit
import Speech

/// One side of a call turned into text on this Mac: on-device recognition only, in requests that roll over
/// before Apple's limit of about a minute each (RollingPolicy), so a long call is heard without a gap. What it
/// hears goes to the recognizer and nowhere else; nothing is written.
final class ChannelRecognizer {
    let who: NotesSpeaker
    /// A finished piece, and when its request began.
    var onSaid: (String, Date) -> Void = { _, _ in }
    /// The words still being heard.
    var onHearing: (String) -> Void = { _ in }
    var onProblem: (String) -> Void = { _ in }

    private let recognizer: SFSpeechRecognizer
    private let policy = RollingPolicy()
    private let feed = DispatchQueue(label: "dev.friedliver.companion.notes-feed")
    // Touched on `feed` only.
    private var request: SFSpeechAudioBufferRecognitionRequest?
    // Touched on the main thread only.
    private var task: SFSpeechRecognitionTask?
    private var requestStarted = Date()
    private var lastChange = Date()
    private var latest = ""
    private var roller: Timer?
    private var open = 0
    private var ending: (() -> Void)?

    init?(who: NotesSpeaker) {
        guard let recognizer = VoiceListener.recognizer(), recognizer.supportsOnDeviceRecognition else { return nil }
        self.who = who
        self.recognizer = recognizer
    }

    func start() {
        begin()
        roller = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            guard let self else { return }
            let now = Date()
            if self.policy.shouldRoll(age: now.timeIntervalSince(self.requestStarted), quietFor: now.timeIntervalSince(self.lastChange), hasWords: !self.latest.isEmpty) { self.roll() }
        }
    }

    /// Audio from ScreenCaptureKit, as PCM (the recognizer takes ScreenCaptureKit's own buffers less reliably).
    func append(_ sample: CMSampleBuffer) {
        guard let pcm = ChannelRecognizer.pcm(sample) else { return }
        append(pcm)
    }

    /// The audio of a sample buffer, copied in memory into a PCM buffer of its own format.
    static func pcm(_ sample: CMSampleBuffer) -> AVAudioPCMBuffer? {
        guard let description = CMSampleBufferGetFormatDescription(sample),
              let stream = CMAudioFormatDescriptionGetStreamBasicDescription(description),
              let format = AVAudioFormat(streamDescription: stream) else { return nil }
        let frames = AVAudioFrameCount(CMSampleBufferGetNumSamples(sample))
        guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else { return nil }
        buffer.frameLength = frames
        guard CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(frames), into: buffer.mutableAudioBufferList) == noErr else { return nil }
        return buffer
    }

    /// What the recognizer heard while a request was open (for CI's report).
    private(set) var partials = 0
    /// Audio from the microphone.
    func append(_ buffer: AVAudioPCMBuffer) { feed.async { [weak self] in self?.request?.append(buffer) } }

    /// That's all: the last words come through `onSaid`, then `done`.
    func stop(_ done: @escaping () -> Void) {
        roller?.invalidate()
        roller = nil
        ending = done
        feed.sync {
            request?.endAudio()
            request = nil
        }
        if open == 0 { finishEnding() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self] in self?.finishEnding() }
    }

    private func finishEnding() {
        guard let done = ending else { return }
        ending = nil
        task = nil
        done()
    }

    /// A new request; the old one is ended and gives its last words on its own.
    private func roll() {
        let old = feed.sync { () -> SFSpeechAudioBufferRecognitionRequest? in
            let old = request
            request = nil
            return old
        }
        begin()
        old?.endAudio()
    }

    private func begin() {
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true // never Apple's servers
        request.shouldReportPartialResults = true
        request.taskHint = .dictation
        request.addsPunctuation = true
        request.contextualStrings = VoiceListener.vocabulary
        let began = Date()
        requestStarted = began
        lastChange = began
        latest = ""
        feed.sync { self.request = request }
        open += 1
        var said = false
        var heard = ""
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, !said else { return }
                if let result {
                    let now = result.bestTranscription.formattedString
                    if !now.isEmpty || result.isFinal == false { heard = now.isEmpty ? heard : now } // an empty last result keeps the words before it
                    if result.isFinal {
                        said = true
                        self.closed(heard, began)
                        return
                    }
                    self.partials += 1
                    if self.requestStarted == began {
                        if heard != self.latest { self.lastChange = Date() }
                        self.latest = heard
                        self.onHearing(heard)
                    }
                } else if let error {
                    said = true
                    let code = (error as NSError).code
                    // "No speech detected" (1110) and a cancelled task are not problems: a quiet side, or the end.
                    if ![1110, 216, 301, 203].contains(code), heard.isEmpty { self.onProblem(error.localizedDescription) }
                    self.closed(heard, began)
                }
            }
        }
    }

    private func closed(_ text: String, _ began: Date) {
        open -= 1
        if !text.isEmpty { onSaid(text, began) }
        if requestStarted == began { latest = "" }
        if open <= 0, ending != nil { finishEnding() }
    }
}

/// What the Mac plays — the other side of a call — through ScreenCaptureKit's system audio. Companion's own
/// sounds are left out. Needs Screen & System Audio Recording; nothing of the screen is used.
final class SystemAudioCapture: NSObject, SCStreamOutput, SCStreamDelegate {
    var onAudio: (CMSampleBuffer) -> Void = { _ in }
    var onLevel: (Float) -> Void = { _ in }
    var onStopped: (String) -> Void = { _ in }
    private var stream: SCStream?
    private let queue = DispatchQueue(label: "dev.friedliver.companion.system-audio")
    private var lastLevel = Date.distantPast

    /// Starts; `done` gets nil when it runs, else why not (the words to show).
    func start(_ done: @escaping (String?) -> Void) {
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { [weak self] content, error in
            guard let self else { return }
            guard let display = content?.displays.first else {
                let why = error?.localizedDescription ?? "no display to capture the sound of"
                return DispatchQueue.main.async { done(SystemAudioCapture.permission(why)) }
            }
            let filter = SCContentFilter(display: display, excludingWindows: [])
            let config = SCStreamConfiguration()
            config.capturesAudio = true
            config.excludesCurrentProcessAudio = true
            config.sampleRate = 48000
            config.channelCount = 1
            // The smallest picture, as seldom as allowed: only the sound is wanted.
            config.width = 2
            config.height = 2
            config.minimumFrameInterval = CMTime(value: 1, timescale: 1)
            config.queueDepth = 3
            let stream = SCStream(filter: filter, configuration: config, delegate: self)
            do {
                try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: self.queue)
                try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: self.queue)
            } catch {
                return DispatchQueue.main.async { done(error.localizedDescription) }
            }
            stream.startCapture { error in
                DispatchQueue.main.async {
                    if let error { return done(SystemAudioCapture.permission(error.localizedDescription)) }
                    self.stream = stream
                    done(nil)
                }
            }
        }
    }

    func stop() {
        stream?.stopCapture { _ in }
        stream = nil
    }

    private static func permission(_ why: String) -> String {
        why.localizedCaseInsensitiveContains("declined") || why.localizedCaseInsensitiveContains("permission") || why.localizedCaseInsensitiveContains("not authorized")
            ? "Allow Companion under Screen & System Audio Recording in System Settings › Privacy & Security, so it can hear the others in the call (\(why))"
            : why
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, sample.isValid, CMSampleBufferGetNumSamples(sample) > 0 else { return }
        onAudio(sample)
        if Date().timeIntervalSince(lastLevel) > 0.08 {
            lastLevel = Date()
            let level = SystemAudioCapture.level(sample)
            DispatchQueue.main.async { self.onLevel(level) }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        DispatchQueue.main.async { self.onStopped(error.localizedDescription) }
    }

    private static func level(_ sample: CMSampleBuffer) -> Float {
        guard let block = CMSampleBufferGetDataBuffer(sample) else { return 0 }
        var length = 0
        var pointer: UnsafeMutablePointer<Int8>?
        guard CMBlockBufferGetDataPointer(block, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &length, dataPointerOut: &pointer) == noErr, let pointer, length >= 4 else { return 0 }
        let count = length / 4
        return pointer.withMemoryRebound(to: Float.self, capacity: count) { floats in
            var sum: Float = 0
            for i in stride(from: 0, to: count, by: 4) { sum += floats[i] * floats[i] }
            return min(1, (sum / Float(max(1, count / 4))).squareRoot() * 4)
        }
    }
}

/// Both sides of a call: the microphone ("You") and the Mac's sound ("Others"), each into its own recognizer.
final class NotesRecorder {
    var onSaid: (NotesSpeaker, String, Date) -> Void = { _, _, _ in }
    var onHearing: (NotesSpeaker, String) -> Void = { _, _ in }
    var onLevel: (NotesSpeaker, Float) -> Void = { _, _ in }
    var onProblem: (String) -> Void = { _ in }

    private let system = SystemAudioCapture()
    private let engine = AVAudioEngine()
    private var you: ChannelRecognizer?
    private var others: ChannelRecognizer?
    private(set) var hearsYou = false
    private(set) var hearsOthers = false

    /// Starts both sides it can. `done` gets what runs, and why a side does not.
    func start(microphone: Bool = true, _ done: @escaping (_ you: Bool, _ others: Bool, _ problems: [String]) -> Void) {
        guard let others = ChannelRecognizer(who: .others), let you = ChannelRecognizer(who: .you) else {
            return done(false, false, ["This Mac has no on-device speech model for \(VoiceListener.recognizer()?.locale.identifier ?? "your language"). Turn on Dictation once in System Settings › Keyboard to get it."])
        }
        for channel in [others, you] {
            channel.onSaid = { [weak self] text, at in self?.onSaid(channel.who, text, at) }
            channel.onHearing = { [weak self] text in self?.onHearing(channel.who, text) }
            channel.onProblem = { [weak self] why in self?.onProblem(why) }
        }
        self.others = others
        self.you = you
        var problems: [String] = []
        // Your side: the microphone.
        if microphone {
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            if format.sampleRate > 0, format.channelCount > 0 {
                input.removeTap(onBus: 0)
                input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
                    you.append(buffer) // to the recognizer only: nothing is kept
                    let level = NotesRecorder.level(buffer)
                    DispatchQueue.main.async { self?.onLevel(.you, level) }
                }
                engine.prepare()
                do {
                    try engine.start()
                    you.start()
                    hearsYou = true
                } catch {
                    input.removeTap(onBus: 0)
                    problems.append("The microphone didn't start: \(error.localizedDescription)")
                }
            } else {
                problems.append("There is no microphone, so only the others' side is in the notes")
            }
        }
        // The others: what the Mac plays.
        system.onAudio = { sample in others.append(sample) }
        system.onLevel = { [weak self] level in self?.onLevel(.others, level) }
        system.onStopped = { [weak self] why in self?.onProblem("Stopped hearing the others: \(why)") }
        system.start { [weak self] why in
            guard let self else { return }
            if let why {
                problems.append(why)
            } else {
                others.start()
                self.hearsOthers = true
            }
            done(self.hearsYou, self.hearsOthers, problems)
        }
    }

    /// Stops listening; the last words of each side come first, then `done`.
    func stop(_ done: @escaping () -> Void) {
        system.stop()
        if hearsYou {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
        }
        let group = DispatchGroup()
        for channel in [you, others].compactMap({ $0 }) where (channel.who == .you ? hearsYou : hearsOthers) {
            group.enter()
            channel.stop { group.leave() }
        }
        hearsYou = false
        hearsOthers = false
        group.notify(queue: .main, execute: done)
    }

    private static func level(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += data[i] * data[i] }
        return min(1, (sum / Float(buffer.frameLength)).squareRoot() * 6)
    }
}
