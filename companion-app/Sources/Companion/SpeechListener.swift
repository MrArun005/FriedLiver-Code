import AVFoundation
import Foundation
import Speech

/// On-device voice listener using `AVAudioEngine` + `SFSpeechRecognizer` with silence auto-finish.
final class SpeechListener {
    private let recognizer = SFSpeechRecognizer()
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private static let silenceDelay: TimeInterval = 1.6
    private var silenceTimer: DispatchWorkItem?
    private var lastTranscript = ""
    private var didFinish = false

    private(set) var isListening = false

    func start(
        onText: @escaping @MainActor (String) -> Void,
        onFinish: @escaping @MainActor (String) -> Void,
        onError: @escaping @MainActor (String) -> Void
    ) {
        guard !isListening else { return }
        SFSpeechRecognizer.requestAuthorization { [weak self] authStatus in
            guard authStatus == .authorized else {
                Task { @MainActor in onError("Allow Speech Recognition in System Settings › Privacy & Security") }
                return
            }
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] micGranted in
                guard micGranted else {
                    Task { @MainActor in onError("Allow Microphone in System Settings › Privacy & Security") }
                    return
                }
                Task { @MainActor in
                    self?.beginCapture(onText: onText, onFinish: onFinish, onError: onError)
                }
            }
        }
    }

    @MainActor
    private func beginCapture(
        onText: @escaping @MainActor (String) -> Void,
        onFinish: @escaping @MainActor (String) -> Void,
        onError: @escaping @MainActor (String) -> Void
    ) {
        guard let recognizer, recognizer.isAvailable else {
            onError("Speech recognizer is not available right now")
            return
        }
        // Never Apple's servers: without an on-device model for this language nothing is listened to (docs/VOICE.md, Privacy).
        guard recognizer.supportsOnDeviceRecognition else {
            onError("This Mac can't recognize speech on its own for your language yet: turn on Dictation once in System Settings › Keyboard")
            return
        }
        stop()
        lastTranscript = ""
        didFinish = false
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.requiresOnDeviceRecognition = true
        request = req

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak req] buffer, _ in
            req?.append(buffer)
        }

        do {
            engine.prepare()
            try engine.start()
            isListening = true
        } catch {
            stop()
            onError("Could not start microphone: \(error.localizedDescription)")
            return
        }

        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            Task { @MainActor in
                guard let self, self.isListening else { return }
                if let result {
                    let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !text.isEmpty {
                        self.lastTranscript = text
                        onText(text)
                        self.scheduleSilenceFinish(onFinish: onFinish)
                    }
                    if result.isFinal {
                        self.finish(with: self.lastTranscript, onFinish: onFinish)
                    }
                }
                if let error, self.isListening {
                    let text = self.lastTranscript
                    if !text.isEmpty {
                        self.finish(with: text, onFinish: onFinish)
                    } else {
                        self.stop()
                        onError("Voice error: \(error.localizedDescription)")
                    }
                }
            }
        }
    }

    @MainActor
    private func finish(with text: String, onFinish: @escaping @MainActor (String) -> Void) {
        guard !didFinish else { return }
        didFinish = true
        let final = text.trimmingCharacters(in: .whitespacesAndNewlines)
        stop()
        if !final.isEmpty { onFinish(final) }
    }

    @MainActor
    private func scheduleSilenceFinish(onFinish: @escaping @MainActor (String) -> Void) {
        silenceTimer?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.isListening else { return }
            self.finish(with: self.lastTranscript, onFinish: onFinish)
        }
        silenceTimer = work
        DispatchQueue.main.asyncAfter(deadline: .now() + SpeechListener.silenceDelay, execute: work)
    }

    func stop() {
        silenceTimer?.cancel()
        silenceTimer = nil
        if engine.isRunning {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        request?.endAudio()
        request = nil
        task?.cancel()
        task = nil
        isListening = false
    }
}
