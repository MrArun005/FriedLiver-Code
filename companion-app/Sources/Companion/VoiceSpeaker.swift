import AVFoundation
import CompanionCore
import Foundation

/// Speaks the editor's answers and Apple Intelligence's replies aloud: Maya, Personal Voices or a clean system voice.
/// Used on the main thread.
final class VoiceSpeaker: NSObject, AVSpeechSynthesizerDelegate {
    enum Choice: String {
        case jarvis
        case arun
        case system
        /// Maya's own voice, the same as on Windows and Linux; the Mac's voice speaks until she is ready on this Mac.
        case maya
    }

    private let synthesizer = AVSpeechSynthesizer()
    private var finishCallback: (() -> Void)?
    /// What the synthesizer says now: a callback about an older one is not taken for it.
    private var utterance: AVSpeechUtterance?
    /// Bumped by every stop: a reply that waited for Personal Voice's permission is not said after one.
    private var turn = 0
    let maya = MayaSpeaker()
    /// What is said, for the ears that listen for "stop" meanwhile: an answer begins, a piece of it goes out (no samples:
    /// the Mac's voice), she is silenced.
    var onBegin: () -> Void = {}
    var onPiece: (String, [Float], Int) -> Void = { _, _, _ in } { didSet { maya.onPiece = onPiece } }
    var onSilenced: () -> Void = {}

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    var enabled: Bool {
        get { UserDefaults.standard.object(forKey: "speakReplies") as? Bool ?? true }
        set {
            UserDefaults.standard.set(newValue, forKey: "speakReplies")
            if !newValue { stop() }
        }
    }

    var continuousVoice: Bool {
        get { UserDefaults.standard.object(forKey: "continuousVoice") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "continuousVoice") }
    }

    /// What the person picked in Voice; with nothing picked, Maya once her own voice is loaded on this Mac, else Jarvis
    /// (VoiceDefault). Only a pick in the menu stores a choice.
    var choice: Choice {
        get { Choice(rawValue: VoiceDefault.choice(stored: UserDefaults.standard.string(forKey: "voiceChoice"), mayaReady: maya.ready)) ?? .jarvis }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: "voiceChoice") }
    }

    /// Either voice is talking.
    var isSpeaking: Bool { maya.isSpeaking || synthesizer.isSpeaking }

    /// Somebody speaks over her: silent for a moment, then on where she was.
    func hold(_ on: Bool) {
        maya.hold(on)
        if on { synthesizer.pauseSpeaking(at: .immediate) } else { synthesizer.continueSpeaking() }
    }

    func stop() {
        onSilenced()
        turn += 1
        finishCallback = nil
        utterance = nil
        maya.stop()
        synthesizer.stopSpeaking(at: .immediate)
    }

    /// `mayAsk`: macOS may ask to allow Personal Voice first. `onFinish` runs on the main thread once it is said, not
    /// after a stop.
    func speak(_ text: String, mayAsk: Bool = true, onFinish: (() -> Void)? = nil) {
        guard enabled else {
            if let onFinish { DispatchQueue.main.async(execute: onFinish) }
            return
        }
        let cleaned = refineForSpeech(text)
        guard !cleaned.isEmpty else {
            if let onFinish { DispatchQueue.main.async(execute: onFinish) }
            return
        }

        stop()
        onBegin()
        if choice == .maya {
            // The text as it came: her normalizer drops code blocks and reads lines itself. The Mac's voice says it when
            // nothing of hers was heard.
            let failed: () -> Void = { [weak self] in self?.enqueueUtterance(cleaned, onFinish: onFinish) }
            if maya.speak(text, onFinish: onFinish, onFailed: failed) { return }
        }
        if #available(macOS 14.0, *), mayAsk, choice != .system, choice != .maya {
            let status = AVSpeechSynthesizer.personalVoiceAuthorizationStatus
            if status == .notDetermined {
                let asked = turn
                AVSpeechSynthesizer.requestPersonalVoiceAuthorization { [weak self] _ in
                    DispatchQueue.main.async {
                        guard let self, self.turn == asked else { return }
                        self.enqueueUtterance(cleaned, onFinish: onFinish)
                    }
                }
                return
            }
        }
        enqueueUtterance(cleaned, onFinish: onFinish)
    }

    private func enqueueUtterance(_ text: String, onFinish: (() -> Void)? = nil) {
        stop()
        finishCallback = onFinish
        let utterance = AVSpeechUtterance(string: text)
        // Keep pitchMultiplier at 1.0 and default rate to avoid neural vocoder warble on Personal Voices.
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        utterance.pitchMultiplier = 1.0
        utterance.volume = 1.0

        if choice == .system || choice == .maya {
            // Prefer an enhanced British/English system voice (e.g. Daniel) if installed, else system default.
            let all = AVSpeechSynthesisVoice.speechVoices()
            utterance.voice = all.first(where: { $0.name == "Daniel" && $0.quality == .enhanced })
                ?? all.first(where: { $0.name == "Daniel" })
                ?? AVSpeechSynthesisVoice(language: nil)
        } else if #available(macOS 14.0, *),
                  AVSpeechSynthesizer.personalVoiceAuthorizationStatus == .authorized {
            let personalVoices = AVSpeechSynthesisVoice.speechVoices().filter {
                $0.voiceTraits.contains(.isPersonalVoice)
            }
            let target = choice == .jarvis ? "jarvis" : "arun"
            if let picked = personalVoices.first(where: { $0.name.localizedCaseInsensitiveContains(target) }) ?? personalVoices.first {
                utterance.voice = picked
            }
        }
        self.utterance = utterance
        onPiece(text, [], 0)
        synthesizer.speak(utterance)
    }

    /// Cleans markdown, symbols, and long paths so speech sounds natural.
    private func refineForSpeech(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        for token in ["**", "__", "`", "###", "##", "#"] {
            s = s.replacingOccurrences(of: token, with: "")
        }
        s = s.replacingOccurrences(of: "…", with: ".")
        s = s.replacingOccurrences(of: "\n", with: ". ")
        while s.contains("  ") {
            s = s.replacingOccurrences(of: "  ", with: " ")
        }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.utterance === utterance else { return }
            let done = self.finishCallback
            self.finishCallback = nil
            self.utterance = nil
            done?()
        }
    }
}
